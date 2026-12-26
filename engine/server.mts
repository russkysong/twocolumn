/**
 * Two Column local translation engine: Ollama behind POST /api/translate and
 * POST /api/check, on 127.0.0.1 only. It never calls a cloud service; if Ollama
 * is down it answers local_engine_unavailable.
 *
 * Usage: npm run engine:local
 */
import { writeFileSync } from 'node:fs'
import http from 'node:http'
import { looksLikeWrongLanguage, normalizeProtectedPlaceholders, strayWords, translationFidelityFailures } from '../functions/lib/translation-review.ts'
import {
  type MtLang,
  type MtMode,
  normalizeMtMode,
  buildLocalSystemPrompt,
  finalizeModelOutput,
  looksLikeRefusal,
  looksLikeCriticalFailure,
  normalizeNumberGrouping,
} from '../functions/lib/mt-rules.ts'
import { type GlossaryEntry, GLOSSARY_SYSTEM_INSTRUCTION, glossaryUserData, parseGlossary, stripGlossaryEcho } from '../functions/lib/glossary-data.ts'
import { isDoubtful, isFalseAlarm, READER_MODEL, readDifferences, readerInstalled } from './second-reader.mts'
import { chat, isBusy, newWaiting, OllamaError, type Waiting } from './ollama.mts'

/** Preferred listen port. IANA 23054–23271 is unassigned; stay under 32768. */
const PREFERRED_PORT = Number(process.env.TWOCOLUMN_ENGINE_PORT || 23173)
const OLLAMA_URL = (process.env.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/$/, '')
const OLLAMA_MODEL = process.env.TWOCOLUMN_OLLAMA_MODEL || 'twocolumn-mt'
const MAX_TEXTS = 8
const MAX_TOTAL_CHARS = 25_000
/** Same pre-parse byte cap as the hosted proxy: widest UTF-8 expansion plus
 * JSON overhead. Larger bodies are refused before they are buffered. */
export const MAX_BODY_BYTES = MAX_TOTAL_CHARS * 4 + 16_384
/** A short clause finishes in a few dozen tokens. Two tokens per source
 * character covers a denser translation; the ceiling stops a ramble well
 * inside the per-paragraph abort. */
const PREDICT_FLOOR = 64
const PREDICT_CEILING = 1024
/** num_predict bounds a ramble; 90s covers a ceiling-length reply at local 9B speed. */
const PARAGRAPH_ABORT_MS = 90_000

export function localPredictBudget(text: string): number {
  return Math.min(PREDICT_CEILING, Math.max(PREDICT_FLOOR, Math.ceil(text.length * 2)))
}

/** Several paragraphs share one Ollama call. A paragraph already at the
 * token ceiling stays alone so the reply is not cut off. */
export const LOCAL_GROUP_LIMIT = 4

export function groupLocalWork(texts: string[]): number[][] {
  const groups: number[][] = []
  let current: number[] = []
  const flush = () => {
    if (current.length === 0) return
    groups.push(current)
    current = []
  }
  const combinedLength = (indices: number[]) => indices.reduce((sum, index) => sum + texts[index].length, 0)
  for (let i = 0; i < texts.length; i++) {
    if (!texts[i].trim()) continue
    const aloneAtCap = localPredictBudget(texts[i]) >= PREDICT_CEILING
    if (current.length > 0) {
      const combinedAtCap = localPredictBudget('x'.repeat(combinedLength(current) + texts[i].length)) >= PREDICT_CEILING
      if (current.length >= LOCAL_GROUP_LIMIT || aloneAtCap || combinedAtCap) flush()
    }
    current.push(i)
    if (aloneAtCap) flush()
  }
  flush()
  return groups
}

/** Numbered paragraphs in, numbered translations out. A bad split returns null
 * so the caller can translate those paragraphs one by one. */
export function splitLocalParagraphs(raw: string, count: number): string[] | null {
  const found = [...raw.matchAll(/\[(\d+)\]\s*([\s\S]*?)(?=\n?\[\d+\]\s|$)/g)]
  if (found.length !== count) return null
  const parts = Array<string>(count).fill('')
  for (const match of found) {
    const index = Number(match[1]) - 1
    if (index < 0 || index >= count || parts[index]) return null
    parts[index] = match[2].trim()
  }
  if (parts.some((part) => !part)) return null
  return parts
}

interface ErrorReply { error: { code: string; message: string } }

/** Ollama itself is unreachable or returned 5xx. This is the only local
 * failure that becomes 502 local_engine_unavailable. */
export class LocalEngineDown extends Error {
  /** Set when Ollama answers but this model cannot: what to tell the app. */
  readonly reply?: ErrorReply
  constructor(message: string, reply?: ErrorReply) {
    super(message)
    this.name = 'LocalEngineDown'
    this.reply = reply
  }
}

/** The model answered, but the text was refused, empty, or cut off by the
 * abort. The paragraph stays as source text and the batch still returns 200. */
export class LocalTranslateMiss extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocalTranslateMiss'
  }
}

export async function settleLocalTranslations(
  texts: string[],
  translate: (text: string) => Promise<string>,
): Promise<
  | { status: 200; translations: string[]; floor: number; work: number }
  | { status: 502 }
> {
  const translations: string[] = []
  let floor = 0
  for (const text of texts) {
    if (!text.trim()) {
      translations.push(text)
      continue
    }
    try {
      translations.push(await translate(text))
    } catch (e) {
      if (e instanceof LocalEngineDown) return { status: 502 }
      translations.push(text)
      floor++
    }
  }
  const work = texts.filter((text) => text.trim()).length
  return { status: 200, translations, floor, work }
}

/** One Ollama call per group. A group that does not come back aligned falls
 * back to one paragraph at a time. Ollama being down still stops the batch. */
export async function settleLocalGroups(
  texts: string[],
  translateGroup: (parts: string[]) => Promise<string[]>,
): Promise<
  | { status: 200; translations: string[]; floor: number; work: number }
  | { status: 502 }
> {
  const translations = texts.slice()
  let floor = 0
  for (const indexes of groupLocalWork(texts)) {
    const parts = indexes.map((index) => texts[index])
    const placed = await placeLocalGroup(parts, translateGroup)
    if (placed === 'down') return { status: 502 }
    indexes.forEach((index, offset) => {
      translations[index] = placed.texts[offset]
      if (placed.floors[offset]) floor++
    })
  }
  const work = texts.filter((text) => text.trim()).length
  return { status: 200, translations, floor, work }
}

async function placeLocalGroup(
  parts: string[],
  translateGroup: (parts: string[]) => Promise<string[]>,
): Promise<'down' | { texts: string[]; floors: boolean[] }> {
  try {
    const out = await translateGroup(parts)
    if (out.length !== parts.length || out.some((text) => !text.trim())) throw new LocalTranslateMiss('split')
    return { texts: out, floors: parts.map(() => false) }
  } catch (error) {
    if (error instanceof LocalEngineDown) return 'down'
    if (parts.length === 1) return { texts: [parts[0]], floors: [true] }
    const texts: string[] = []
    const floors: boolean[] = []
    for (const part of parts) {
      try {
        const one = await translateGroup([part])
        if (one.length !== 1 || !one[0].trim()) throw new LocalTranslateMiss('split')
        texts.push(one[0])
        floors.push(false)
      } catch (nested) {
        if (nested instanceof LocalEngineDown) return 'down'
        texts.push(part)
        floors.push(true)
      }
    }
    return { texts, floors }
  }
}

/** Browser origins allowed to call this engine: the downloaded file:// app
 * (`Origin: null`) and loopback pages — the only places the app offers Local
 * (see `allowsLocalEngine` in src/app-environment.ts). A request with no
 * Origin header is a non-browser client on this machine. Any other website
 * is refused, so a page the user happens to have open cannot drive the model. */
export function isAllowedOrigin(origin: string | undefined): boolean {
  if (origin === undefined || origin === 'null') return true
  try {
    const u = new URL(origin)
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    )
  } catch {
    return false
  }
}

const CORS = {
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
}

function json(res: http.ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    ...CORS,
  })
  res.end(payload)
}

function isLang(v: unknown): v is MtLang {
  return v === 'kr' || v === 'en' || v === 'ru' || v === 'jp'
}

async function ollamaChat(system: string, user: string, predict: number, model = OLLAMA_MODEL, signal?: AbortSignal, waiting?: Waiting): Promise<string> {
  try {
    return await chat(OLLAMA_URL, {
      model,
      // Qwen3.5 burns thousands of tokens on hidden CoT unless think=false
      // (top-level; options.think is ignored).
      think: false,
      keep_alive: '20m',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      options: { temperature: 0.1, num_predict: predict },
    }, PARAGRAPH_ABORT_MS, signal, waiting)
  } catch (e) {
    // The reader pressed Stop or closed the page: leave the rest of the batch.
    if (signal?.aborted) throw new LocalEngineDown('client_gone')
    if (e instanceof OllamaError && e.status === 404) throw new LocalEngineDown(e.message, missing(model))
    if (e instanceof OllamaError && e.status < 500) throw new LocalTranslateMiss(e.message)
    if ((e as Error)?.name === 'AbortError') throw new LocalTranslateMiss('aborted')
    throw new LocalEngineDown(e instanceof Error ? e.message : 'ollama_unreachable', isBusy(e) ? BUSY : undefined)
  }
}

function acceptTranslation(raw: string, text: string, source: MtLang, target: MtLang, mode: MtMode): string {
  const normalized = normalizeProtectedPlaceholders(raw, text)
  if (translationFidelityFailures(text, normalized, source, target).length) throw new LocalTranslateMiss('ollama_preservation_reject')
  const out = finalizeModelOutput(normalized, text, source, target, mode)
  if (looksLikeWrongLanguage(out, text, source, target)) {
    if (mode === 'fast') return text
    throw new LocalTranslateMiss('ollama_wrong_language')
  }
  if (!out.trim() || looksLikeRefusal(out, text)) {
    // Fast: passthrough source on miss (same contract as hosted Fast).
    if (mode === 'fast') return text
    throw new LocalTranslateMiss('ollama_guard_reject')
  }
  return out
}

/** What was wrong with the row's last draft, for a second attempt at it. */
function faultReport(faults: readonly string[]): string {
  if (!faults.length) return ''
  return `\n- A checker compared an earlier translation of this text with its source and reported the faults below. Translate the source again and avoid every reported fault that the source confirms. Output only the translation.\n<report>\n${faults.join('\n')}\n</report>`
}

const MAX_FAULTS = 6
const MAX_FAULT_CHARS = 500

function parseFaults(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((fault): fault is string => typeof fault === 'string' && !!fault.trim())
    .slice(0, MAX_FAULTS).map((fault) => `- ${fault.replace(/[<>\s]+/g, ' ').trim().slice(0, MAX_FAULT_CHARS)}`)
}

const BUSY: ErrorReply = { error: { code: 'local_engine_busy', message: 'Ollama is busy with another program or model on this computer. Continue when that work is finished. Completed rows are kept.' } }

const missing = (model: string): ErrorReply => ({ error: { code: 'local_model_missing', message: `Ollama does not have the model ${model}. ${model === READER_MODEL ? `Run \`ollama pull ${model}\`` : 'Run `npm run engine:setup`'}, then continue. Completed rows are kept.` } })

const parseMarks = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((mark): mark is string => typeof mark === 'string' && !!mark.trim() && mark.length <= MAX_FAULT_CHARS).slice(0, MAX_FAULTS)
  : []

/** A draft with words of another language in it gets one more attempt. The first stays if the second is no better. */
async function withoutStrayWords(drafts: string[], parts: string[], source: MtLang, target: MtLang, again: (part: string, fault: string) => Promise<string>): Promise<string[]> {
  const out = drafts.slice()
  for (const [index, draft] of drafts.entries()) {
    const stray = strayWords(parts[index]!, draft, source, target)
    if (!stray.length) continue
    const next = await again(parts[index]!, `- These words were left in another language. Translate them: ${stray.slice(0, 5).join(', ')}`).catch((e) => {
      if (e instanceof LocalTranslateMiss) return draft
      throw e
    })
    if (strayWords(parts[index]!, next, source, target).length < stray.length) out[index] = next
  }
  return out
}

async function ollamaTranslateGroup(
  parts: string[],
  source: MtLang,
  target: MtLang,
  mode: MtMode,
  glossary: readonly GlossaryEntry[],
  faults: readonly string[] = [],
  model = OLLAMA_MODEL,
  signal?: AbortSignal,
  waiting?: Waiting,
): Promise<string[]> {
  const terms = mode === 'quality' ? glossaryUserData(glossary, parts.join('\n')) : ''
  const withTerms = terms ? GLOSSARY_SYSTEM_INSTRUCTION : ''
  const clean = (raw: string) => terms ? stripGlossaryEcho(raw) : raw
  const translateOne = async (part: string, report: readonly string[]) => acceptTranslation(clean(await ollamaChat(
    buildLocalSystemPrompt(source, target, part, mode) + withTerms + faultReport(report),
    terms + part,
    localPredictBudget(part),
    model,
    signal,
    waiting,
  )), part, source, target, mode)
  const finish = (drafts: string[]) => mode === 'quality'
    ? withoutStrayWords(drafts, parts, source, target, (part, fault) => translateOne(part, [...faults, fault]))
    : drafts
  if (parts.length === 1) return finish([await translateOne(parts[0], faults)])
  const listed = parts.map((part, index) => `[${index + 1}] ${part}`).join('\n')
  const system = [
    buildLocalSystemPrompt(source, target, parts[0], mode),
    `- The user message lists ${parts.length} paragraphs as [1], [2], and so on. Return those same labels, in order, each followed by that paragraph's translation. Do not add a preamble.`,
  ].join('\n') + withTerms
  const raw = await ollamaChat(system, terms + listed, localPredictBudget(parts.join('')), model, signal, waiting)
  const split = splitLocalParagraphs(clean(raw), parts.length)
  if (!split) throw new LocalTranslateMiss('split')
  return finish(split.map((piece, index) => acceptTranslation(piece, parts[index], source, target, mode)))
}

class BodyTooLarge extends Error {}

async function readBody(req: http.IncomingMessage): Promise<string> {
  if (Number(req.headers['content-length']) > MAX_BODY_BYTES) throw new BodyTooLarge()
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += buf.length
    if (bytes > MAX_BODY_BYTES) throw new BodyTooLarge()
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** One row per request, so the review can show progress and stop at once. */
async function answerCheck(req: http.IncomingMessage, res: http.ServerResponse, body: unknown) {
  const { source, target, text, translation } = (body ?? {}) as Record<string, unknown>
  if (!isLang(source) || !isLang(target) || source === target) {
    json(res, 400, { error: { code: 'invalid_langs', message: 'source/target must be distinct kr|en|ru|jp.' } })
    return
  }
  if (typeof text !== 'string' || typeof translation !== 'string' || !text.trim() || !translation.trim()) {
    json(res, 400, { error: { code: 'invalid_texts', message: 'text and translation must be non-empty strings.' } })
    return
  }
  if (text.length + translation.length > MAX_TOTAL_CHARS) {
    json(res, 400, { error: { code: 'too_long', message: 'Row exceeds character cap.' } })
    return
  }
  const terms = parseGlossary((body as { glossary?: unknown }).glossary)
  if (!terms) {
    json(res, 400, { error: { code: 'bad_request', message: 'glossary must be a short list of { source, target } strings.' } })
    return
  }
  const marks = parseMarks((body as { marks?: unknown }).marks)
  const gone = new AbortController()
  res.once('close', () => gone.abort())
  try {
    const differences = await readDifferences(OLLAMA_URL, text, translation, source, target, gone.signal, terms)
    const dismissed: string[] = []
    // A question that fails leaves the note or mark standing; the reading itself is done.
    for (const note of differences ?? []) {
      if (await isDoubtful(OLLAMA_URL, note, text, translation, source, target, gone.signal).catch(() => false)) note.unsure = true
      if (gone.signal.aborted) return
    }
    // A row with a real difference is wrong either way, so its marks stay.
    if (differences?.every((note) => note.unsure)) for (const mark of marks) {
      const falseAlarm = await isFalseAlarm(OLLAMA_URL, mark, text, translation, source, target, gone.signal).catch(() => false)
      if (gone.signal.aborted) return
      if (falseAlarm) dismissed.push(mark)
    }
    json(res, 200, { differences, ...(dismissed.length ? { dismissed } : {}) })
  } catch (e) {
    if (gone.signal.aborted) return
    if ((e as Error).name === 'AbortError' || (e instanceof OllamaError && e.status === 422)) {
      json(res, 200, { differences: null })
      return
    }
    if (isBusy(e) || (e instanceof OllamaError && e.status === 404)) {
      json(res, 503, isBusy(e) ? BUSY : missing(READER_MODEL))
      return
    }
    json(res, 502, { error: { code: 'local_engine_unavailable', message: `The second reader (${READER_MODEL}) is not available. Check that Ollama is running and the model is installed.` } })
  }
}

export const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin
  if (!isAllowedOrigin(origin)) {
    res.writeHead(403, { 'content-type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: { code: 'origin_not_allowed', message: 'This origin may not call the local engine.' } }))
    return
  }
  if (origin !== undefined) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'Origin')
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS)
    res.end()
    return
  }

  const url = new URL(req.url || '/', 'http://127.0.0.1')
  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
    json(res, 200, {
      ok: true,
      engine: 'local',
      model: OLLAMA_MODEL,
      ollama: {
        url: OLLAMA_URL,
        model: OLLAMA_MODEL,
      },
      reader: { model: READER_MODEL, installed: await readerInstalled(OLLAMA_URL) },
      note: 'Local mode never falls back to cloud.',
    })
    return
  }

  if (req.method !== 'POST' || !['/api/translate', '/api/check'].includes(url.pathname)) {
    json(res, 404, { error: { code: 'not_found', message: 'POST /api/translate or /api/check only.' } })
    return
  }

  let body: unknown
  try {
    body = JSON.parse(await readBody(req))
  } catch (err) {
    if (err instanceof BodyTooLarge) {
      // Stop reading: the rest of an oversized upload is never buffered.
      res.once('finish', () => req.destroy())
      res.setHeader('connection', 'close')
      json(res, 413, { error: { code: 'payload_too_large', message: 'Request body is too large.' } })
      return
    }
    json(res, 400, { error: { code: 'invalid_json', message: 'Request body must be JSON.' } })
    return
  }

  if (url.pathname === '/api/check') {
    await answerCheck(req, res, body)
    return
  }

  const texts = (body as { texts?: unknown }).texts
  const source = (body as { source?: unknown }).source
  const target = (body as { target?: unknown }).target
  const mode = normalizeMtMode((body as { mode?: unknown }).mode)
  if (!Array.isArray(texts) || !texts.every((t) => typeof t === 'string')) {
    json(res, 400, { error: { code: 'invalid_texts', message: 'texts must be a string array.' } })
    return
  }
  if (!isLang(source) || !isLang(target) || source === target) {
    json(res, 400, { error: { code: 'invalid_langs', message: 'source/target must be distinct kr|en|ru|jp.' } })
    return
  }
  if (texts.length === 0 || texts.length > MAX_TEXTS) {
    json(res, 400, { error: { code: 'too_many_texts', message: `At most ${MAX_TEXTS} texts per request.` } })
    return
  }
  const glossary = parseGlossary((body as { glossary?: unknown }).glossary)
  if (!glossary) {
    json(res, 400, { error: { code: 'bad_request', message: 'glossary must be a short list of { source, target } strings.' } })
    return
  }
  const faults = texts.length === 1 ? parseFaults((body as { faults?: unknown }).faults) : []
  const byReader = faults.length > 0 && (body as { byReader?: unknown }).byReader === true
  const totalChars = texts.reduce((n, t) => n + t.length, 0)
  if (totalChars > MAX_TOTAL_CHARS) {
    json(res, 400, { error: { code: 'too_long', message: 'Batch exceeds character cap.' } })
    return
  }

  try {
    const gone = new AbortController()
    res.once('close', () => gone.abort())
    const waiting = newWaiting()
    let reply: ErrorReply | undefined
    const settled = await settleLocalGroups(texts, (parts) =>
      ollamaTranslateGroup(parts, source, target, mode, glossary, faults, byReader ? READER_MODEL : OLLAMA_MODEL, gone.signal, waiting).catch((e) => {
        if (e instanceof LocalEngineDown) reply = e.reply
        throw e
      }),
    )
    if (gone.signal.aborted) return
    if (reply) {
      json(res, 503, reply)
      return
    }
    if (settled.status === 502) {
      json(res, 502, {
        error: {
          code: 'local_engine_unavailable',
          message:
            'Local Ollama engine is unavailable. Start Ollama and `npm run engine:local`. Local mode never falls back to cloud.',
        },
      })
      return
    }
    if (mode === 'quality' && settled.floor > 0) {
      json(res, 422, { error: { code: 'local_fidelity_failed', message: 'The local engine could not preserve this passage. Completed translations are kept. Review or retry the affected passage.' } })
      return
    }
    json(res, 200, {
      translations: settled.translations,
      engine: 'local',
      quality: {
        primaryModel: OLLAMA_MODEL,
        secondaryModel: OLLAMA_MODEL,
        routes: { primary: settled.work - settled.floor, secondary: 0, floor: settled.floor },
        degraded: settled.floor > 0,
      },
    })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    json(res, 502, {
      error: {
        code: 'local_engine_unavailable',
        message: 'Local Ollama engine is unavailable. Start Ollama and `npm run engine:local`. Local mode never falls back to cloud.',
        detail: msg.slice(0, 240),
      },
    })
  }
})

process.on('SIGTERM', () => {
  process.exit(0)
})
process.on('SIGINT', () => {
  process.exit(0)
})

function announceBound(port: number) {
  const file = process.env.TWOCOLUMN_ENGINE_PORT_FILE
  if (file) writeFileSync(file, String(port))
  console.error(
    `[twocolumn-local] http://127.0.0.1:${port}/api/translate model=${OLLAMA_MODEL}`,
  )
  if (PREFERRED_PORT !== 0 && port !== PREFERRED_PORT) {
    console.error(`[twocolumn-local] ${PREFERRED_PORT} was in use; open the app with #engine=${port}`)
  }
  console.error('[twocolumn-local] never falls back to a cloud service')
}

function listenLocal() {
  const onListening = () => {
    server.off('error', onBusy)
    const addr = server.address()
    announceBound(typeof addr === 'object' && addr ? addr.port : PREFERRED_PORT)
  }
  const onBusy = (err: NodeJS.ErrnoException) => {
    server.off('listening', onListening)
    if (err.code !== 'EADDRINUSE' || PREFERRED_PORT === 0) {
      console.error(`[twocolumn-local] listen_failed: ${err.message}`)
      process.exit(1)
    }
    console.error(`[twocolumn-local] ${PREFERRED_PORT} is in use; binding an OS-assigned port`)
    server.once('listening', onListening)
    server.listen(0, '127.0.0.1')
  }
  server.once('error', onBusy)
  server.once('listening', onListening)
  server.listen(PREFERRED_PORT, '127.0.0.1')
}

if (process.env.TWOCOLUMN_ENGINE_NO_LISTEN !== '1') listenLocal()
