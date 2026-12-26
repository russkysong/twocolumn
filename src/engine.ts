/**
 * Client side of the Two Column translation engine.
 *
 * Online translation goes through the Two Column service, which uses Cloudflare
 * Workers AI. Local translation goes to engine/server.mts on this computer. The
 * client just batches, reports progress, and protects outline markers.
 *
 * Hosted app: same-origin `/api/translate`. Downloaded single-file app
 * (file://): the same endpoint on the hosted origin (needs internet).
 *
 * Outline markers ("가.", "제1조", "①", "第1条", "а)") are positional
 * labels, not words — the bilingual layout needs them to track verbatim
 * across columns. MT engines translate them when they see them, so:
 *   - paragraphs that ARE just a marker pass through without a call
 *   - a leading marker is stripped before sending and re-attached verbatim
 * Word-based structural openers ("Article 1", "Статья 1") are ordinary
 * translatable text and travel with their paragraph untouched.
 */
import type { SourceBlock } from './document-extract'
import type { LangPair } from './langs'
import {
  OUTLINE_MARKER_ONLY,
  LEADING_STRUCTURAL_MARKER,
  REDACTION_LABEL,
  REDACTION_LABELS_ONLY,
} from './markers'
import { loadUnlock } from './storage'
import { findNames, protectNames } from './name-guard'
import { addRomanised, firstMentions } from './romanise'
import { glossaryFor, learnRenderings, quotesTerm, type GlossaryEntry } from './glossary'
import { documentTerms, settleCurrency, settleParties } from './terms'
import { localizeQuotes } from './quotes'
import { availableEngine } from './app-environment'
import { scriptShare, normalizeProtectedPlaceholders, translationFidelityFailures } from '../functions/lib/translation-review'

export function pendingIndices(total: number, done: ReadonlySet<number>): number[] {
  const out: number[] = []
  for (let i = 0; i < total; i++) if (!done.has(i)) out.push(i)
  return out
}

export class PausedOfflineError extends Error {
  constructor() {
    super('paused-offline')
    this.name = 'PausedOfflineError'
  }
}

export type ServiceFailureReason = 'rate_limited' | 'engine_unavailable' | 'service_capacity'

export class TranslationServiceError extends Error {
  constructor(public reason: ServiceFailureReason, message: string) {
    super(message)
    this.name = 'TranslationServiceError'
  }
}

/** Some rows had no acceptable draft. Every other row was delivered through
 * onItem; Resume retries these, or `withBlankRows` finishes without them. */
export class RowsRefusedError extends TranslationServiceError {
  constructor(message: string, public rows: number[]) {
    super('engine_unavailable', message)
    this.name = 'RowsRefusedError'
  }
}

/** The hosted service had no acceptable draft for any row of one request. */
class BatchRejectedError extends TranslationServiceError {}

class LocalFidelityError extends TranslationServiceError {
  constructor(message: string) {
    super('engine_unavailable', message)
  }
}

export type EngineId = 'deepl' | 'workers-ai' | 'local'

export interface EngineQuality {
  primaryModel: string
  secondaryModel: string
  routes: { primary: number; secondary: number; floor: number }
  degraded: boolean
  experiment?: string
  note?: string
}

export interface EngineOptions {
  pair: LangPair
  signal?: AbortSignal
  /** Per-request stall guard; a request that exceeds it is retried like any
   * transient network failure. Overridable for tests. */
  timeoutMs?: number
  /** Fires with running totals for units that need the engine (empty cells and
   * marker-only rows are excluded so the bar stays honest). Also fired once at
   * start with the true denominator so the UI does not invent a fake %. */
  onProgress?: (done: number, total: number) => void
  /** Fires once per completed *engine* unit (not empty/marker passthroughs). */
  onItem?: (info: { index: number; source: string; translation: string }) => void
  /** Fires after each batch with the engine that actually served it and the
   * Workers AI route totals. A DeepL failure is a typed error, never a
   * silent switch to another engine. */
  onEngine?: (engine: EngineId, quality?: EngineQuality) => void
  /** Keep personal and company names in their original script: found names
   * are sent as ⟦n⟧ placeholders and restored verbatim (see name-guard.ts). */
  keepNames?: boolean
  /** The whole document and where these paragraphs start in it, when only part
   * of it is sent. Names and their first mention depend on the rest. */
  document?: { texts: readonly string[]; at: number }
  /** Party names and defined terms with their agreed wording (see terms.ts).
   * An empty target is read from the row that defines the term. Found in the
   * document when left out. */
  terms?: readonly GlossaryEntry[]
  /** What the review says is wrong with a row's last draft. Only for one row, and only the local engine reads it. */
  faults?: readonly string[]
  /** The reading model writes the new draft, for rows the translation model could not mend. */
  byReader?: boolean
}

interface Mending { faults: readonly string[]; byReader?: boolean }

/** Where the proxy lives. Same-origin when served over http(s); the hosted
 * service when running from a downloaded file:// page.
 * Local mode always targets the loopback engine — never cloud.
 * 23173 sits in IANA's unassigned 23054–23271 block, below Linux ephemeral ports. */
const HOSTED_BASE = 'https://twocolumn.russkysong.com'
export const LOCAL_ENGINE_PORT = 23173

/** Loopback origin only. A page can name the bound port with `?engine=` or
 * `#engine=` (a port, or `http://127.0.0.1:<port>`). Anything else is ignored
 * so the query cannot point Local mode at another machine. */
export function localEngineBase(loc?: { search?: string; hash?: string }): string {
  const source = loc ?? (typeof window !== 'undefined' ? window.location : undefined)
  const chosen = source ? loopbackEngineOrigin(source.search ?? '', source.hash ?? '') : null
  return chosen ?? `http://127.0.0.1:${LOCAL_ENGINE_PORT}`
}

function loopbackEngineOrigin(search: string, hash: string): string | null {
  const raw =
    new URLSearchParams(search).get('engine') ??
    new URLSearchParams(hash.replace(/^#/, '')).get('engine')
  if (!raw) return null
  if (/^\d+$/.test(raw)) {
    const port = Number(raw)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null
    return `http://127.0.0.1:${port}`
  }
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' || !url.port) return null
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null
    return `http://127.0.0.1:${url.port}`
  } catch {
    return null
  }
}

export type MtEngineRoute = 'hosted' | 'local'
export type MtModeRoute = 'fast' | 'quality'

let mtEngineRoute: MtEngineRoute = 'hosted'
let mtModeRoute: MtModeRoute = 'quality'

/** Set by the UI when the user picks Hosted vs Local. */
export function setMtEngineRoute(route: MtEngineRoute): void {
  // Non-browser tools explicitly select their route; browser callers must
  // respect the same environment policy as the visible engine controls.
  mtEngineRoute = typeof window === 'undefined' ? route : availableEngine(route)
}

export function getMtEngineRoute(): MtEngineRoute {
  return mtEngineRoute
}

/** Set by the UI when the user picks Fast vs Quality. */
export function setMtModeRoute(mode: MtModeRoute): void {
  mtModeRoute = mode === 'fast' ? 'fast' : 'quality'
}

export function apiBase(route: MtEngineRoute = mtEngineRoute): string {
  if (route === 'local') return localEngineBase()
  return typeof window !== 'undefined' && window.location.protocol === 'file:' ? HOSTED_BASE : ''
}

/** True when a flat unit must hit the translation engine (not blank, not a
 * standalone outline marker that passes through unchanged). */
export function needsEngineTranslation(text: string): boolean {
  const trimmed = text.trim()
  return (
    trimmed.length > 0 &&
    !OUTLINE_MARKER_ONLY.test(trimmed) &&
    !REDACTION_LABELS_ONLY.test(trimmed)
  )
}

/** How many flat units the progress bar should count for a document. */
export function countTranslationWork(paragraphs: readonly string[]): number {
  let n = 0
  for (const p of paragraphs) if (needsEngineTranslation(p)) n++
  return n
}

/** How many work units are already finished (resume / seed). */
export function countCompletedTranslationWork(
  paragraphs: readonly string[],
  done: ReadonlyMap<number, string> | ReadonlySet<number>,
): number {
  let n = 0
  const indices = done instanceof Map ? [...done.keys()] : [...done]
  for (const i of indices) {
    if (needsEngineTranslation(paragraphs[i] ?? '')) n++
  }
  return n
}

/** Progress-granularity cap: progress is emitted per completed batch, so a
 * batch this size keeps the bar (and throughput/ETA) moving in small steps
 * instead of freezing until a huge batch resolves. The server's MAX_TEXTS=8
 * (functions/api/translate.ts) is the matching hard subrequest-budget ceiling
 * (worst case 1 + 8×3 = 25 « 50). The char cap stays under
 * the server's 25k validation line. */
const MAX_BATCH_TEXTS = 8
const MAX_BATCH_CHARS = 20_000
/** Slightly lower concurrency under the slower quality ladder so concurrent
 * long Gemma batches are less likely to trip platform limits together. */
const MAX_PROXY_BATCH_CONCURRENCY = 1

interface TranslateResponse {
  translations: string[]
  engine: EngineId
  quality?: EngineQuality
  /** Positions in `translations` whose draft failed the checks. */
  refused?: ReadonlySet<number>
}

/** A sub-unit sent to the proxy: one paragraph index plus a piece of its body.
 * Most paragraphs are a single piece; only an over-long body is split. */
interface Sub {
  idx: number
  part: number
  text: string
}

/** Split a body longer than `maxChars` into ≤maxChars pieces, preferring a
 * line, then sentence, then word boundary so the rejoined translation reads
 * naturally; a hard cut is the last resort for a giant unbroken token. This
 * keeps every send under the server's char cap, so one huge paragraph can no
 * longer fail the whole document. */
function splitLongText(text: string, maxChars: number): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > maxChars) {
    const w = rest.slice(0, maxChars)
    let cut = Math.max(w.lastIndexOf('\n'), w.lastIndexOf('. '))
    if (cut < maxChars * 0.5) cut = w.lastIndexOf(' ')
    if (cut < maxChars * 0.5) cut = maxChars - 1
    // Do not bisect a redaction placeholder ⟦n⟧.
    const phOpen = w.lastIndexOf('⟦', cut)
    const phClose = w.indexOf('⟧', phOpen >= 0 ? phOpen : cut)
    if (phOpen >= 0 && phClose > phOpen && phOpen <= cut && cut < phClose) {
      cut = phOpen > maxChars * 0.3 ? phOpen - 1 : phClose
    }
    out.push(rest.slice(0, cut + 1).trim())
    rest = rest.slice(cut + 1).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** Placeholder used while a Blackbar redaction label is out of the MT body.
 * Deliberately uncommon so m2m100 / LLMs are less likely to invent it. */
const REDACTION_PH = (n: number) => `⟦${n}⟧`

/** Tolerate cosmetic MT mangling of placeholders (spaces, full-width digits). */
const REDACTION_PH_RE = /⟦\s*([0-9０-９]{1,3})\s*⟧/g

function toAsciiDigits(s: string): string {
  return s.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xff10 + 0x30))
}

/** Replace each Blackbar label with ⟦n⟧; return body + index→label map. */
export function substituteRedactionLabels(body: string): {
  body: string
  labels: string[]
} {
  const labels: string[] = []
  const next = body.replace(REDACTION_LABEL, (m) => {
    const i = labels.length
    labels.push(m)
    return REDACTION_PH(i)
  })
  // Reset lastIndex — REDACTION_LABEL is /g.
  REDACTION_LABEL.lastIndex = 0
  return { body: next, labels }
}

/** Restore placeholders to original labels; leave unknown placeholders alone. */
export function restoreRedactionLabels(translated: string, labels: string[]): string {
  if (labels.length === 0) return translated
  return translated.replace(REDACTION_PH_RE, (m, digits: string) => {
    const i = Number(toAsciiDigits(digits))
    return Number.isInteger(i) && i >= 0 && i < labels.length ? labels[i]! : m
  })
}


/**
 * Translate an array of paragraphs. Returns translations in input order.
 * Proxy batches run with small bounded concurrency while each translated unit
 * is still written back by source index.
 * Publishes complete rows through onItem and returns only a complete document.
 * A local fidelity refusal leaves that row available for Resume.
 */
export async function translateParagraphs(
  paragraphs: string[],
  { pair, signal, timeoutMs, onProgress, onItem, onEngine, keepNames, document, terms: agreed, faults, byReader }: EngineOptions,
  alreadyDone?: ReadonlyMap<number, string>,
): Promise<string[]> {
  const route = mtEngineRoute
  const mode = mtModeRoute
  const results = new Array<string>(paragraphs.length)
  // Progress denominator = engine work only. Empty table cells and marker-only
  // rows settle instantly and must not inflate the bar (that used to open at
  // ~half done on table-heavy docs).
  const workTotal = countTranslationWork(paragraphs)
  let workDone = alreadyDone ? countCompletedTranslationWork(paragraphs, alreadyDone) : 0

  // Seed results from already-translated map (resume path).
  if (alreadyDone) {
    for (const [i, t] of alreadyDone) {
      results[i] = t
    }
  }

  /** Honest start: 0% (or resume %) of *engine* work, never "49 empty cells done". */
  onProgress?.(workDone, workTotal)

  const emitWork = (index: number, translation: string) => {
    results[index] = translation
    workDone++
    onItem?.({ index, source: paragraphs[index], translation })
    onProgress?.(workDone, workTotal)
  }

  const emitPassthrough = (index: number, translation: string) => {
    results[index] = translation
    // No onProgress / onItem — passthroughs are free and must not move the bar
    // or flood the live row sheet.
  }

  // Pre-pass: settle passthroughs immediately; for the rest, split off a
  // leading outline marker (sent text = body only) so the engine can't
  // translate the label. Re-attached verbatim after translation.
  const sendable: number[] = []
  const markerOf = new Array<string>(paragraphs.length).fill('')
  const bodyOf = new Array<string>(paragraphs.length).fill('')
  const redactionOf = new Array<string[]>(paragraphs.length)
  // Names are found across the whole input first, so one found in the party
  // clause is also kept wherever a later row repeats it.
  const whole = document ?? { texts: paragraphs, at: 0 }
  const names = keepNames ? findNames(whole.texts, pair.source) : []
  const introduced = names.length && pair.source === 'kr' && pair.target === 'en'
    ? firstMentions(whole.texts.map((t) => substituteRedactionLabels(t).body), names)
    : undefined
  for (let i = 0; i < paragraphs.length; i++) {
    if (alreadyDone?.has(i)) continue
    const trimmed = paragraphs[i].trim()
    if (!trimmed) {
      emitPassthrough(i, '')
      continue
    }
    if (OUTLINE_MARKER_ONLY.test(trimmed) || REDACTION_LABELS_ONLY.test(trimmed)) {
      emitPassthrough(i, trimmed)
      continue
    }
    const m = trimmed.match(LEADING_STRUCTURAL_MARKER)
    markerOf[i] = m ? m[0].trim() : ''
    const afterMarker = m ? trimmed.slice(m[0].length).trim() : trimmed
    // Blackbar labels: substitute before send; restore on emit. A body that
    // collapses to placeholders-only (e.g. table cell "[Person 1]") settles
    // without an engine call — same contract as OUTLINE_MARKER_ONLY.
    const { body: subBody, labels } = substituteRedactionLabels(afterMarker)
    const bodyNoPh = subBody.replace(REDACTION_PH_RE, '').trim()
    if (!bodyNoPh) {
      redactionOf[i] = labels
      emitPassthrough(i, trimmed)
      continue
    }
    // Kept names share the placeholder numbering after the redaction labels,
    // so restoreRedactionLabels puts both back.
    const { body: guarded, kept } = protectNames(subBody, names, labels.length)
    redactionOf[i] = kept.length ? [...labels, ...kept] : labels
    // A row that is only names and punctuation (a signature line) needs no call.
    if (kept.length && !/[\p{L}\p{N}]/u.test(guarded.replace(REDACTION_PH_RE, ''))) {
      const first = introduced?.get(whole.at + i)
      const row = first && restoreRedactionLabels(addRomanised(guarded, redactionOf[i]!, first), redactionOf[i]!)
      emitWork(i, row ? (markerOf[i] ? `${markerOf[i]} ${row}` : row) : trimmed)
      continue
    }
    bodyOf[i] = guarded
    sendable.push(i)
  }

  // Each sendable paragraph becomes one or more sub-units: a body longer than
  // the per-batch char cap is split so no single send (and no batch) trips the
  // server's char validator — a lone over-long paragraph used to 400 and kill
  // the whole job. A paragraph's sub-units are contiguous and in order, so
  // their translations rejoin into one string per index, preserving the
  // one-translation-per-row alignment contract.
  // Units that quote a term with no wording yet are translated before the rest,
  // so its rendering is read from the definition and sent with every later
  // batch that uses it. Browser memory only.
  // In a table the faults may belong to another cell.
  const mending: Mending | undefined = paragraphs.length === 1 && faults?.length ? { faults, ...(byReader ? { byReader } : {}) } : undefined
  const settled = agreed ?? documentTerms(whole.texts, pair, keepNames)
  const terms = settled.map(term => term.source)
  const glossary = new Map(settled.filter(term => term.target.trim()).map(term => [term.source, term.target.trim()]))
  for (const [i, done] of alreadyDone ?? []) learnRenderings(paragraphs[i] ?? '', done, terms, glossary)
  const open = terms.filter(term => !glossary.has(term))
  const defining = new Set(sendable.filter(i => quotesTerm(bodyOf[i], open)))
  const ordered = defining.size ? [...defining, ...sendable.filter(i => !defining.has(i))] : sendable
  const subs: Sub[] = []
  const partCount = new Map<number, number>()
  for (const i of ordered) {
    const pieces = bodyOf[i].length > MAX_BATCH_CHARS ? splitLongText(bodyOf[i], MAX_BATCH_CHARS) : [bodyOf[i]]
    partCount.set(i, pieces.length)
    for (let part = 0; part < pieces.length; part++) subs.push({ idx: i, part, text: pieces[part] })
  }

  // Chunk sub-units by count AND chars so no batch trips the server's validators.
  const batches: Sub[][] = []
  let batch: Sub[] = []
  let batchChars = 0
  let definingBatches = 0
  for (const s of subs) {
    const len = s.text.length
    const firstOfRest = defining.size > 0 && definingBatches === 0 && !defining.has(s.idx)
    if (batch.length > 0 && (firstOfRest || batch.length >= MAX_BATCH_TEXTS || batchChars + len > MAX_BATCH_CHARS)) {
      batches.push(batch)
      batch = []
      batchChars = 0
    }
    if (firstOfRest) definingBatches = batches.length
    batch.push(s)
    batchChars += len
  }
  if (batch.length > 0) batches.push(batch)

  // Collect each paragraph's translated sub-units by part number; concurrent
  // batches can finish out of order, but each paragraph must rejoin in order.
  const collected = new Map<number, string[]>()
  const collectedCount = new Map<number, number>()
  const batchAborter = new AbortController()
  const batchSignal = signal ? AbortSignal.any([signal, batchAborter.signal]) : batchAborter.signal
  const refused = new Set<number>()
  let firstRefusal: string | undefined
  let nextBatch = 0
  const publishPart = (idx: number, part: number, text: string) => {
    const arr = collected.get(idx) ?? []
    if (arr[part] === undefined) collectedCount.set(idx, (collectedCount.get(idx) ?? 0) + 1)
    arr[part] = text.trim()
    collected.set(idx, arr)
    if (collectedCount.get(idx) === partCount.get(idx)) {
      const kept = redactionOf[idx] ?? []
      const named = addRomanised(arr.join(' ').trim(), kept, introduced?.get(whole.at + idx))
      const parties = settleParties(bodyOf[idx], settleCurrency(bodyOf[idx], named, pair.target), [...glossary].map(([source, target]) => ({ source, target })), pair)
      const joined = localizeQuotes(restoreRedactionLabels(parties, kept), pair.target)
      emitWork(idx, markerOf[idx] ? `${markerOf[idx]} ${joined}` : joined)
    }
  }
  const runBatch = async (b: Sub[]): Promise<void> => {
    if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
    const texts = b.map((s) => s.text)
    let res: TranslateResponse
    try {
      res = await callProxyRetrying(texts, pair, batchSignal, timeoutMs, route, mode, glossaryFor(texts, glossary), mending)
    } catch (error) {
      if (!(error instanceof LocalFidelityError || error instanceof BatchRejectedError)) throw error
      if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
      // The hosted service already tried every row; splitting would only bill again.
      if (b.length === 1 || error instanceof BatchRejectedError) {
        for (const s of b) refused.add(s.idx)
        firstRefusal ??= error.message
        return
      }
      const mid = Math.floor(b.length / 2)
      await runBatch(b.slice(0, mid))
      await runBatch(b.slice(mid))
      return
    }
    // A response may arrive just as another worker fails or the user cancels.
    // Do not publish results from an aborted run even if fetch has completed.
    if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
    onEngine?.(res.engine, res.quality)
    for (let k = 0; k < b.length; k++) {
      if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
      const { idx, part, text } = b[k]
      if (res.refused?.has(k)) {
        refused.add(idx)
        firstRefusal ??= 'The translation could not preserve this passage. Completed rows are kept; review or retry this passage.'
        continue
      }
      if (terms.length) learnRenderings(text, res.translations[k] ?? '', terms, glossary)
      publishPart(idx, part, res.translations[k] ?? '')
    }
  }
  const worker = async (end: number) => {
    while (nextBatch < end) await runBatch(batches[nextBatch++]!)
  }
  let workers: Promise<void>[] = []
  try {
    for (const end of definingBatches ? [definingBatches, batches.length] : [batches.length]) {
      workers = Array.from({ length: Math.min(MAX_PROXY_BATCH_CONCURRENCY, end - nextBatch) }, () => worker(end))
      await Promise.all(workers)
    }
  } catch (error) {
    batchAborter.abort()
    // Return the original failure only after siblings stop. Otherwise their
    // callbacks can mutate the app's state after cleanup or during a new run.
    await Promise.allSettled(workers)
    throw error
  }

  if (batchSignal.aborted) throw new DOMException('Aborted', 'AbortError')
  if (firstRefusal !== undefined) {
    throw new RowsRefusedError(
      refused.size > 1
        ? `The ${route === 'local' ? 'local engine' : 'translation service'} could not preserve ${refused.size} passages. Completed rows are kept. Resume retries the unfinished rows.`
        : firstRefusal,
      [...refused].sort((a, b) => a - b),
    )
  }
  return results
}

/** Per-batch retry. Workers AI calls can transiently error, and the proxy
 * doesn't retry internally (subrequest budget). Each retry here is a fresh
 * request with its own budget, so transient blips are absorbed. Only retries
 * transient failures (network error / all_engines_failed); never 400s or
 * aborts.
 *
 * Hosted uses fewer retries so a hung free-tier batch fails in minutes, not
 * a silent multi-retry spin that looks like a stuck "translating" UI. */
const MAX_BATCH_RETRIES_HOSTED = 2
/** One retry for transient local errors. Fidelity refusals split separately. */
const MAX_BATCH_RETRIES_LOCAL = 2
const RETRY_DELAYS_MS = [600, 1500]

/** Abortable sleep — a Retry-After wait can run tens of seconds, and Cancel
 * must interrupt it rather than appear stuck until the timer fires. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'))
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(t)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

type RetryReason = ServiceFailureReason | 'offline'

/** Tag an error as a transient failure worth retrying. */
function retryable(err: Error, reason: RetryReason): Error {
  ;(err as Error & { retryable?: boolean; retryReason?: RetryReason }).retryable = true
  ;(err as Error & { retryReason?: RetryReason }).retryReason = reason
  return err
}

async function callProxyRetrying(
  texts: string[],
  pair: LangPair,
  signal: AbortSignal | undefined,
  timeoutMs: number | undefined,
  route: MtEngineRoute,
  mode: MtModeRoute,
  glossary: GlossaryEntry[] = [],
  mending?: Mending,
): Promise<TranslateResponse> {
  let lastErr: unknown
  const limit = timeoutMs ?? proxyTimeoutMs(texts.length, route)
  const retries = route === 'local' ? MAX_BATCH_RETRIES_LOCAL : MAX_BATCH_RETRIES_HOSTED
  for (let attempt = 0; attempt < retries; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      return await callProxy(texts, pair, signal, limit, route, mode, glossary, mending)
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') throw e
      if (!(e as { retryable?: boolean }).retryable) throw e
      lastErr = e
      if (attempt < retries - 1) {
        // A rate-limited response's Retry-After wins over the default backoff.
        const hinted = (e as { retryAfterMs?: number }).retryAfterMs
        await sleep(hinted ?? RETRY_DELAYS_MS[attempt] ?? 1500, signal)
      }
    }
  }
  const tagged = lastErr as Error & { retryReason?: RetryReason; stalled?: boolean }
  if (tagged?.retryReason === 'offline') throw new PausedOfflineError()
  if (tagged?.retryReason === 'rate_limited') {
    throw new TranslationServiceError('rate_limited', 'The translation service is still busy. Try again in a minute.')
  }
  if (tagged?.stalled) {
    throw new TranslationServiceError(
      'engine_unavailable',
      'The translation engine took too long on this batch. Try again shortly.',
    )
  }
  if (tagged?.retryReason === 'engine_unavailable') {
    throw new TranslationServiceError(
      'engine_unavailable',
      'The translation engine is unavailable right now. No document was generated; try again shortly.',
    )
  }
  if (tagged?.retryReason) throw new TranslationServiceError(tagged.retryReason, tagged.message)
  throw lastErr
}

/**
 * Per-batch stall guard. Server ladder bounds each ai.run, but the whole
 * proxy request still needs a client ceiling (network hang, worker freeze).
 * Scale with batch size; hard-cap so a hung request dies and is retried
 * (or surfaces engine_unavailable) instead of spinning forever.
 *
 * Hosted must cover primary+secondary+floor (~135s) but must not allow the
 * old 240s × 3 retry mute (~12 min). Cap at 150s with 2 retries (~5 min max
 * silent per batch). Local Ollama is sequential and slow — longer cap.
 */
export function proxyTimeoutMs(textCount: number, route: MtEngineRoute = mtEngineRoute): number {
  const n = Math.max(1, textCount)
  if (route === 'local') {
    // Longer than the engine's whole wait for a busy Ollama plus the writing, so the same rows are not asked for twice.
    const BASE_MS = 480_000
    const PER_TEXT_MS = 45_000
    const CAP_MS = 600_000
    return Math.min(CAP_MS, Math.max(BASE_MS, n * PER_TEXT_MS))
  }
  // Hosted: cover full ladder; fail fast beyond that.
  const BASE_MS = 140_000
  const PER_TEXT_MS = 15_000
  const CAP_MS = 150_000
  return Math.min(CAP_MS, Math.max(BASE_MS, n * PER_TEXT_MS))
}

async function callProxy(
  texts: string[],
  pair: LangPair,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  route: MtEngineRoute,
  mode: MtModeRoute,
  glossary: GlossaryEntry[] = [],
  mending?: Mending,
): Promise<TranslateResponse> {
  const base = apiBase(route)
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  // A stored unlock token selects DeepL on the hosted service; without one the
  // request uses Workers AI.
  const unlock = loadUnlock()
  if (unlock) headers['x-dd-unlock'] = unlock

  const timeout = AbortSignal.timeout(timeoutMs)
  let res: Response
  try {
    res = await fetch(`${base}/api/translate`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ texts, source: pair.source, target: pair.target, mode, ...(glossary.length ? { glossary } : {}), ...(route === 'local' && texts.length === 1 ? mending : {}) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
  } catch (e) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (timeout.aborted) {
      const err = retryable(
        new Error('The translation request is taking longer than expected. Retrying…'),
        'engine_unavailable',
      )
      ;(err as Error & { stalled?: boolean }).stalled = true
      throw err
    }
    if ((e as DOMException)?.name === 'AbortError') throw e
    if (route === 'local') {
      throw retryable(
        new Error(
          'Local engine is unavailable. Start the Local engine. Local mode never falls back to cloud.',
        ),
        'engine_unavailable',
      )
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw retryable(
        new Error("You're offline — translating needs internet. Skeleton mode works fully offline."),
        'offline',
      )
    }
    const where = base ? 'the Two Column server' : 'the translation service'
    throw retryable(new Error(`Can't reach ${where} — check your internet connection and try again.`), 'offline')
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as
      | { error?: { code?: string; message?: string } }
      | null
    const code = body?.error?.code ?? ''
    const message = body?.error?.message ?? `HTTP ${res.status}`
    if (code === 'local_fidelity_failed') {
      if (route === 'local' && res.status === 422) throw new LocalFidelityError(message)
      throw new TranslationServiceError('engine_unavailable', message)
    }
    // The engine has already waited for its turn; asking again at once would only queue behind the same work.
    if (code === 'local_engine_busy' || code === 'local_model_missing') throw new TranslationServiceError('engine_unavailable', message)
    if (code === 'local_engine_unavailable' || (route === 'local' && res.status >= 500)) {
      throw retryable(
        new Error(
          message ||
            'Local engine is unavailable. Start the Local engine. Local mode never falls back to cloud.',
        ),
        'engine_unavailable',
      )
    }
    if (res.status === 429) {
      // Rate-limited is transient by definition — honor Retry-After (the proxy
      // sends it) instead of failing the whole job.
      const retryAfterS = Number(res.headers.get('retry-after'))
      const err = retryable(new Error('The translation service is busy — retrying shortly.'), 'rate_limited')
      if (Number.isFinite(retryAfterS) && retryAfterS > 0) {
        ;(err as Error & { retryAfterMs?: number }).retryAfterMs = Math.min(retryAfterS, 30) * 1000
      }
      throw err
    }
    // workers_ai_budget carries the reset time; retrying before it cannot succeed.
    if (code === 'service_capacity' || code === 'workers_ai_budget' || code === 'workers_ai_budget_unavailable' || code === 'workers_ai_quota' || code === 'deepl_quota' || code === 'deepl_unavailable') {
      throw new TranslationServiceError('service_capacity', message)
    }
    // Neither is retried (engine_degraded, translation_rejected): the server already paid for every row in the batch before
    // rejecting it, and a seeded, temperature-0 retry usually lands on the same
    // floor rows, so a retry re-bills the whole batch for nothing. Completed
    // rows are kept; Resume sends only the unfinished ones.
    if (code === 'translation_rejected') throw new BatchRejectedError('engine_unavailable', message)
    if (code === 'engine_degraded') {
      throw new TranslationServiceError('engine_unavailable', message)
    }
    if (code === 'all_engines_failed' || res.status >= 500) {
      throw retryable(new Error('The translation engine had a hiccup. Retrying…'), 'engine_unavailable')
    }
    throw new Error(`Translation request failed: ${message}`)
  }

  const data = (await res.json().catch(() => null)) as TranslateResponse | null
  if (!data || !Array.isArray(data.translations) || data.translations.length !== texts.length) {
    throw retryable(new Error('The translation service returned an unexpected response.'), 'engine_unavailable')
  }
  const refused = new Set<number>()
  data.translations = data.translations.map((text, index) => {
    if (typeof text !== 'string') throw new TranslationServiceError('engine_unavailable', 'The translation response could not preserve this passage.')
    const normalized = normalizeProtectedPlaceholders(text, texts[index]!)
    const source = texts[index]!
    const echoed = normalized.trim() === source.trim()
      && scriptShare(normalized, pair.target, 1) < 0.5 && scriptShare(source, pair.source, 1) >= 0.5
      && (data.quality?.degraded || (mode === 'quality' && !looksLikeCode(source)))
    if (echoed || translationFidelityFailures(source, normalized, pair.source, pair.target).length) refused.add(index)
    return normalized
  })
  if (refused.size) data.refused = refused
  return data
}

/** "SX-40", "DHL Express": a product or brand that reads the same in any
 * language. Scripts without capital letters cannot be told apart this way. */
function looksLikeCode(text: string): boolean {
  return text.length <= 60 && /[A-ZА-ЯЁ\d]/.test(text) && !/(?<!\p{L})\p{Ll}/u.test(text) && !/[\p{Lo}]/u.test(text)
}

/** A complete draft with the rows that have no accepted translation left
 * blank, so review shows "Empty translation" instead of source text. */
export function withBlankRows(blocks: SourceBlock[], done: ReadonlyMap<number, string>): { blocks: SourceBlock[]; blank: number } {
  let blank = 0
  const flat = collectBlockTranslatables(blocks).map((text, index) => {
    const translation = done.get(index)
    if (translation !== undefined) return translation
    if (!needsEngineTranslation(text)) return text.trim()
    blank++
    return ''
  })
  return { blocks: applyBlockTranslations(blocks, flat), blank }
}

/**
 * Flatten a mixed block stream into one translatable string per unit:
 * paragraph → 1 entry; table → one entry per cell in row-major order.
 * Empty cells still consume a slot so `applyBlockTranslations` can zip
 * the translation array back against the original structure.
 */
export function collectBlockTranslatables(blocks: SourceBlock[]): string[] {
  const out: string[] = []
  for (const b of blocks) {
    if (b.kind === 'paragraph') out.push(b.text)
    else for (const row of b.rows) for (const cell of row) out.push(cell)
  }
  return out
}

/** One row in its document, for `EngineOptions.document`: names are recognised from the other rows too. */
export function placeInDocument(blocks: SourceBlock[], blockIndex: number, cell?: { row: number; column: number }): { texts: string[]; at: number } {
  const block = blocks[blockIndex]
  const before = cell && block?.kind === 'table' ? block.rows.slice(0, cell.row - 1).flat().length + cell.column - 1 : 0
  return { texts: collectBlockTranslatables(blocks), at: collectBlockTranslatables(blocks.slice(0, blockIndex)).length + before }
}

/** Rebuild a translated block stream from a parallel translations array
 * that was produced by translating the output of `collectBlockTranslatables`. */
export function applyBlockTranslations(
  blocks: SourceBlock[],
  translations: string[],
): SourceBlock[] {
  const out: SourceBlock[] = []
  let i = 0
  for (const b of blocks) {
    if (b.kind === 'paragraph') {
      out.push({ kind: 'paragraph', text: translations[i++] ?? '' })
    } else {
      const newRows: string[][] = b.rows.map((row) => row.map(() => translations[i++] ?? ''))
      out.push({ kind: 'table', rows: newRows })
    }
  }
  if (i !== translations.length) {
    throw new Error(
      `applyBlockTranslations: got ${translations.length} translations but consumed ${i} — shape mismatch`,
    )
  }
  return out
}

/** Translate a mixed block stream (paragraphs + tables). Table cells ride
 * in the same batches as paragraphs — short cells pack tightly, so a table
 * costs little extra. */
export async function translateBlocks(
  blocks: SourceBlock[],
  opts: EngineOptions,
  done?: ReadonlyMap<number, string>,
): Promise<SourceBlock[]> {
  const flat = collectBlockTranslatables(blocks)
  const translations = await translateParagraphs(flat, opts, done)
  return applyBlockTranslations(blocks, translations)
}
