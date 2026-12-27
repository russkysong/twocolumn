/**
 * POST /api/translate — the hosted Workers translation engine.
 *
 * One request carries up to eight texts of at most 25,000 characters in
 * total, two distinct languages among kr/en/ru/jp, and an optional glossary
 * of at most twenty agreed term pairs. Every row comes back translated, in
 * input order, with the engine and quality block the client renders. A 400
 * carries an error code the client maps to a message; a 503 means the model
 * itself failed, and the client retries the whole batch.
 *
 * The deployed function answers from Workers AI: a gemma primary with a
 * mistral-small fallback. A stored X-DD-Unlock token selects DeepL instead;
 * without one every request uses Workers AI.
 *
 * Budget discipline (the free daily Workers AI allowance):
 * - one numbered-batch call serves up to eight rows; the system prompt is
 *   sent once per call, not once per row, and a row only splits into its own
 *   call when it alone would exceed the token ceiling;
 * - every call's max_tokens is the sum of its rows' budgets, each row's
 *   budget mirroring the local engine's localPredictBudget (engine/server.mts):
 *   ceil(len × 2), floored at 64, ceilinged at 1,024 — a translation is at
 *   most ~2× its source, so a wide ceiling only buys ramble;
 * - the secondary model answers only for rows the guards failed, and only in
 *   quality mode; fast mode takes the floor row instead of paying twice;
 * - when the day's budget runs out mid-job, the remaining rows take the
 *   floor (source passthrough) and the response says so via degraded, instead
 *   of failing completed rows or burning calls that can no longer succeed.
 */

import {
  buildSystemPrompt,
  finalizeModelOutput,
  looksLikeCriticalFailure,
  normalizeMtMode,
  protectRedactionMarkers,
  restoreRedactionMarkers,
  LANG_NAMES,
  type MtLang,
  type MtMode,
} from '../lib/mt-rules.ts'
import {
  GLOSSARY_SYSTEM_INSTRUCTION,
  MAX_GLOSSARY_ENTRIES,
  MAX_GLOSSARY_CHARS,
  parseGlossary,
  stripGlossaryEcho,
  glossaryUserData,
  type GlossaryEntry,
} from '../lib/glossary-data.ts'
import {
  accuracyInstructions,
  repairDeepLTerms,
  translationFidelityFailures,
} from '../lib/translation-review.ts'

/** The hosted model pair and their order, as reported in every quality block.
 * The primary translates; the secondary answers only for rows the primary's
 * output fails the guards, so the order is part of the contract. */
const MODELS = {
  primary: '@cf/google/gemma-4-26b-a4b-it',
  secondary: '@cf/mistralai/mistral-small-3.1-24b-instruct',
} as const

const MAX_TEXTS = 8
/** The deployed engine caps a whole request at 25,000 characters; a single
 * over-long row is rejected with the same cap (observed 2026-12-27: 2x15000
 * and 3x10001 both answer "At most 25000 characters per request."). */
const MAX_REQUEST_CHARS = 25_000

/** Per-row token ceiling, mirroring engine/server.mts localPredictBudget: a
 * translation is at most ~2× its source length. The 1,024 ceiling matches
 * the local engine's PREDICT_CEILING, so a hosted row never rambles past
 * what the local engine would have paid for. */
const TOKEN_CEILING = 1_024
const TOKEN_FLOOR = 64
/** Overhead for the numbered-row frame and row boundaries when several rows
 * share one call. */
const BATCH_OVERHEAD_TOKENS = 96

function tokenBudget(chars: number): number {
  return Math.min(TOKEN_CEILING, Math.max(TOKEN_FLOOR, Math.ceil(chars * 2)))
}

interface Env {
  AI?: {
    run(
      model: string,
      input: {
        messages: { role: string; content: string }[]
        max_tokens?: number
        temperature?: number
        presence_penalty?: number
        frequency_penalty?: number
        think?: boolean
      },
    ): Promise<{ response?: string; [key: string]: unknown }>
  }
  /** The owner's DeepL key; present only when DeepL was unlocked. */
  DEEPL_API_KEY?: string
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type, X-DD-Unlock',
  'access-control-max-age': '86400',
}

interface ErrorReply {
  error: { code: string; message: string }
}

interface RouteCount {
  primary: number
  secondary: number
  floor: number
}

interface SuccessBody {
  translations: string[]
  engine: 'workers-ai' | 'deepl'
  quality: {
    primaryModel: string
    secondaryModel: string
    routes: RouteCount
    degraded: boolean
  }
}

function json(body: ErrorReply | SuccessBody, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' },
  })
}

/** The DeepL route needs the owner's stored key; without one a request with
 * an unlock header still runs on Workers AI, so a token never breaks a call. */
function wantsDeepL(env: Env, request: Request): boolean {
  return Boolean(env.DEEPL_API_KEY) && request.headers.get('x-dd-unlock') !== null
}

interface Guarded {
  body: string
  markers: string[]
}

interface RowOutcome {
  text: string
  route: 'primary' | 'secondary' | 'floor'
}

const isBudgetError = (e: unknown): boolean => {
  const code = (e as { code?: string }).code ?? ''
  const msg = e instanceof Error ? e.message : String(e ?? '')
  return (
    code === 'workers_ai_budget' ||
    code === 'workers_ai_budget_unavailable' ||
    code === 'workers_ai_quota' ||
    /budget|daily limit|allowance/i.test(msg)
  )
}

/** Split a numbered reply into row number → row text. A row whose number is
 * missing simply stays missing; the caller floors that row, never the batch. */
function splitNumberedRows(raw: string): Map<number, string> {
  const map = new Map<number, string>()
  for (const part of raw.split(/\n(?=\s*\d+\.\s)/)) {
    const m = part.match(/^\s*(\d+)\.\s*/)
    if (!m) continue
    map.set(Number(m[1]), part.slice(m[0].length))
  }
  return map
}

/** Chunk an over-long row on sentence boundaries so each piece fits the
 * per-row token ceiling; hard slices are the fallback when it has no
 * sentence punctuation (CJK rows often do not). */
function chunkText(text: string, budget: number): string[] {
  const limit = Math.max(64, Math.floor(budget / 2))
  if (text.length <= limit) return [text]
  const parts = text.match(/[^.!?…\n]+[.!?…\n]*\s*/g)
  if (!parts || parts.length < 2) {
    const out: string[] = []
    for (let i = 0; i < text.length; i += limit) out.push(text.slice(i, i + limit))
    return out.length ? out : [text]
  }
  const chunks: string[] = []
  let current = ''
  for (const part of parts) {
    if (current && current.length + part.length > limit) {
      chunks.push(current)
      current = part
    } else {
      current += part
    }
  }
  if (current.trim()) chunks.push(current)
  return chunks.length ? chunks : [text]
}

interface BatchInput {
  env: Env
  request: Request
  source: MtLang
  target: MtLang
  guarded: Guarded[]
  mode: MtMode
  prompt: string
  glossary: GlossaryEntry[]
}

/** One numbered-batch call: every row shares one prompt and one reply, so a
 * batch bills like one translation, not eight. The secondary model retries
 * only the rows the guards failed, and only in quality mode. */
async function translateBatch(input: BatchInput): Promise<RowOutcome[]> {
  const { env, request, source, target, guarded, mode, prompt, glossary } = input
  const terms = mode === 'quality' ? glossaryUserData(glossary, guarded.map(g => g.body).join('\n')) : ''
  const system = prompt + (terms ? GLOSSARY_SYSTEM_INSTRUCTION : '')
  const accuracy = accuracyInstructions(source, target, guarded.map(g => g.body).join('\n'))

  const runModel = async (model: string, indices: number[]): Promise<Map<number, string>> => {
    if (wantsDeepL(env, request)) {
      // DeepL translates one text per call and needs no numbering prompt;
      // the numbering only exists so one reply can be split back apart.
      const replies = await Promise.all(
        indices.map(i => deeplTranslate(env, source, target, guarded[i]!.body)),
      )
      return new Map(indices.map((row, k) => [row, replies[k] ?? '']))
    }
    const budget = indices.reduce((n, i) => n + tokenBudget(guarded[i]!.body.length), 0)
    const res = await env.AI!.run(model, {
      messages: [
        {
          role: 'system',
          content: system + (accuracy.length ? `\n${accuracy.join('\n')}` : ''),
        },
        {
          role: 'user',
          content:
            terms +
            indices.map(i => `${i + 1}. ${guarded[i]!.body}`).join('\n') +
            `\n\nTranslate each numbered row into ${LANG_NAMES[target]}. Keep the numbering.`,
        },
      ],
      max_tokens: Math.min(budget, TOKEN_CEILING * indices.length) + BATCH_OVERHEAD_TOKENS,
      temperature: 0.1,
      presence_penalty: 0.6,
      frequency_penalty: 0.4,
      // Hidden reasoning burns thousands of tokens per row on the free tier.
      think: false,
    })
    return splitNumberedRows(String(res.response ?? ''))
  }

  const cleanRow = (raw: string, src: string): string => {
    const finalized = finalizeModelOutput(raw, src, source, target, mode)
    return terms ? stripGlossaryEcho(finalized) : finalized
  }

  const allIndices = guarded.map((_, i) => i)
  let reply = await runModel(MODELS.primary, allIndices)

  const outcomes: RowOutcome[] = guarded.map((g, i) => {
    const raw = reply.get(i)
    if (raw === undefined) return { text: restoreRedactionMarkers(g.body, g.markers), route: 'floor' as const }
    const cleaned = cleanRow(raw, g.body)
    if (translationFidelityFailures(g.body, cleaned, source, target).length) {
      return { text: restoreRedactionMarkers(g.body, g.markers), route: 'floor' as const }
    }
    const repaired = repairDeepLTerms(cleaned, g.body, source, target)
    if (!repaired.trim() || looksLikeCriticalFailure(repaired, g.body, source, target)) {
      return { text: restoreRedactionMarkers(g.body, g.markers), route: 'floor' as const }
    }
    return { text: restoreRedactionMarkers(repaired, g.markers), route: 'primary' as const }
  })

  // Quality mode pays the secondary only for the rows the primary failed.
  // Fast mode takes the floor row instead of doubling the bill.
  const failed = outcomes.flatMap((o, i) => (o.route === 'floor' ? [i] : []))
  if (mode === 'quality' && failed.length > 0 && !wantsDeepL(env, request)) {
    try {
      const second = await runModel(MODELS.secondary, failed)
      for (const i of failed) {
        const raw = second.get(i)
        if (raw === undefined) continue
        const g = guarded[i]!
        const cleaned = cleanRow(raw, g.body)
        if (translationFidelityFailures(g.body, cleaned, source, target).length) continue
        const repaired = repairDeepLTerms(cleaned, g.body, source, target)
        if (!repaired.trim() || looksLikeCriticalFailure(repaired, g.body, source, target)) continue
        outcomes[i] = { text: restoreRedactionMarkers(repaired, g.markers), route: 'secondary' }
      }
    } catch (e) {
      // A budget stop here leaves the failed rows on the floor; anything
      // else propagates so the client can retry the batch.
      if (!isBudgetError(e)) throw e
    }
  }

  return outcomes
}

async function deeplTranslate(env: Env, source: MtLang, target: MtLang, text: string): Promise<string> {
  const form = new URLSearchParams()
  form.set('auth_key', env.DEEPL_API_KEY ?? '')
  form.set('text', text)
  form.set('source_lang', source.toUpperCase())
  form.set('target_lang', target.toUpperCase())
  const res = await fetch('https://api-free.deepl.com/v2/translate', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form,
  })
  if (!res.ok) {
    // A quota answer carries its own meaning; anything else is an outage.
    const code = res.status === 403 || res.status === 429 ? 'deepl_quota' : 'deepl_unavailable'
    throw Object.assign(new Error(`DeepL ${res.status}`), { code })
  }
  const data = (await res.json()) as { translations?: { text?: string }[] }
  const out = data.translations?.[0]?.text ?? ''
  if (!out.trim()) throw Object.assign(new Error('DeepL returned nothing'), { code: 'deepl_unavailable' })
  return out
}

export const onRequestOptions: ExportedHandlerFetchHandler<Env> = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS })

export const onRequestPost: ExportedHandlerFetchHandler<Env> = async ({ request, env }) => {
  const raw = await request.text()
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return json({ error: { code: 'bad_request', message: 'Body must be JSON.' } }, 400)
  }

  const b = (body ?? {}) as Record<string, unknown>
  const texts = b.texts
  const source = b.source as string | undefined
  const target = b.target as string | undefined
  const mode = normalizeMtMode(b.mode)

  if (!Array.isArray(texts) || texts.some(t => typeof t !== 'string')) {
    return json({ error: { code: 'bad_request', message: '`texts` must be an array of strings.' } }, 400)
  }
  if (texts.length > MAX_TEXTS) {
    return json({ error: { code: 'too_many_texts', message: 'At most 8 texts per request.' } }, 400)
  }
  const totalChars = texts.reduce((n, t) => n + t.length, 0)
  if (totalChars > MAX_REQUEST_CHARS) {
    return json(
      { error: { code: 'too_many_chars', message: `At most ${MAX_REQUEST_CHARS.toLocaleString('en-US')} characters per request.` } },
      400,
    )
  }
  const isLang = (v: unknown): v is MtLang => v === 'kr' || v === 'en' || v === 'ru' || v === 'jp'
  if (!isLang(source) || !isLang(target) || source === target) {
    return json(
      { error: { code: 'unsupported_pair', message: `source/target must be distinct codes among ${Object.keys(LANG_NAMES).join(', ')}.` } },
      400,
    )
  }

  const glossary = parseGlossary(b.glossary)
  if (glossary === null) {
    return json(
      { error: { code: 'bad_request', message: `\`glossary\` must be at most ${MAX_GLOSSARY_ENTRIES} { source, target } strings of at most ${MAX_GLOSSARY_CHARS} characters.` } },
      400,
    )
  }

  const routes: RouteCount = { primary: 0, secondary: 0, floor: 0 }
  const translations: string[] = []

  if (texts.length === 0) {
    return json({
      translations,
      engine: 'workers-ai',
      quality: {
        primaryModel: MODELS.primary,
        secondaryModel: MODELS.secondary,
        routes,
        degraded: false,
      },
    })
  }

  const prompt = buildSystemPrompt(source, target, texts[0]!, mode)
  const guarded: Guarded[] = texts.map(t => protectRedactionMarkers(t))

  // A row longer than its own token ceiling is chunked on sentence
  // boundaries; every chunk becomes a unit that rides a numbered call.
  interface Unit {
    row: number
    body: string
    markers: string[]
  }
  const units: Unit[] = []
  guarded.forEach((g, row) => {
    const pieces = chunkText(g.body, tokenBudget(g.body.length))
    for (const piece of pieces) units.push({ row, body: piece, markers: g.markers })
  })

  // Group units into calls: up to eight rows per call, and a unit that would
  // run a call alone (over half the token ceiling) never joins one.
  const calls: Unit[][] = []
  let current: Unit[] = []
  let currentChars = 0
  for (const u of units) {
    const alone = u.body.length > TOKEN_CEILING / 4
    if (current.length > 0 && (current.length >= MAX_TEXTS || currentChars + u.body.length > MAX_REQUEST_CHARS || alone)) {
      calls.push(current)
      current = []
      currentChars = 0
    }
    current.push(u)
    currentChars += u.body.length
  }
  if (current.length) calls.push(current)

  let budgetSpent = false
  for (const call of calls) {
    if (budgetSpent) {
      // Today's allowance is gone: the rest of the job takes the floor
      // without spending another call on it.
      for (const u of call) {
        routes.floor += 1
        translations[u.row] =
          translations[u.row] === undefined
            ? restoreRedactionMarkers(u.body, u.markers)
            : translations[u.row]! + restoreRedactionMarkers(u.body, u.markers)
      }
      continue
    }
    let outcomes: RowOutcome[]
    try {
      outcomes = await translateBatch({
        env,
        request,
        source,
        target,
        guarded: call.map(u => ({ body: u.body, markers: u.markers })),
        mode,
        prompt,
        glossary,
      })
    } catch (e) {
      const code = (e as { code?: string }).code
      if (code === 'deepl_quota' || code === 'deepl_unavailable') {
        return json(
          { error: { code, message: 'DeepL is out of quota or unavailable. Unlock again, or continue on Workers AI.' } },
          503,
        )
      }
      if (isBudgetError(e)) {
        budgetSpent = true
        for (const u of call) {
          routes.floor += 1
          translations[u.row] =
            translations[u.row] === undefined
              ? restoreRedactionMarkers(u.body, u.markers)
              : translations[u.row]! + restoreRedactionMarkers(u.body, u.markers)
        }
        continue
      }
      // The model itself failed (capacity, network): the client retries the
      // whole batch; completed rows are re-sent, never double-billed here.
      return json(
        { error: { code: 'service_capacity', message: 'The translation engine is busy. It resets at 00:00 UTC (09:00 KST). Retry shortly.' } },
        503,
      )
    }
    call.forEach((u, i) => {
      const outcome = outcomes[i]!
      routes[outcome.route] += 1
      const piece = outcome.text
      translations[u.row] = translations[u.row] === undefined ? piece : translations[u.row]! + piece
    })
  }

  // A floor row is a row the guards rejected or the budget stopped: reported
  // through the quality block, not hidden.
  return json({
    translations,
    engine: wantsDeepL(env, request) ? 'deepl' : 'workers-ai',
    quality: {
      primaryModel: MODELS.primary,
      secondaryModel: MODELS.secondary,
      routes,
      degraded: routes.floor > 0,
    },
  })
}