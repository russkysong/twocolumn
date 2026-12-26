import type { SourceBlock } from './document-extract'
import { apiBase } from './engine'
import { glossaryFor, type GlossaryEntry } from './glossary'
import type { LangPair } from './langs'
import { reviewIssues, type ReviewIssue } from './review-checks'

export interface ReaderRow {
  blockIndex: number
  cell?: ReviewIssue['cell']
  source: string
  translation: string
}

/** What the reader said about one exact pair of texts. An edited row has no entry, so its note goes away. */
export type ReaderNotes = ReadonlyMap<string, readonly string[]>

export const keyOf = (row: Pick<ReaderRow, 'source' | 'translation'>) => `${row.source}\u0000${row.translation}`

/** Rows with words on both sides. A row of numbers or a name kept as written has nothing to compare. */
export function readerRows(source: readonly SourceBlock[], draft: readonly SourceBlock[]): ReaderRow[] {
  const out: ReaderRow[] = []
  const add = (row: ReaderRow) => {
    const words = row.source.match(/\p{L}+/gu)?.join('') ?? ''
    if (words.length >= 4 && row.translation.trim() && row.source.trim() !== row.translation.trim()) out.push(row)
  }
  source.forEach((block, blockIndex) => {
    const other = draft[blockIndex]
    if (block.kind === 'paragraph' && other?.kind === 'paragraph') add({ blockIndex, source: block.text, translation: other.text })
    if (block.kind === 'table' && other?.kind === 'table') {
      block.rows.forEach((cells, r) => cells.forEach((cell, c) =>
        add({ blockIndex, cell: { row: r + 1, column: c + 1 }, source: cell, translation: other.rows[r]?.[c] ?? '' })))
    }
  })
  return out
}

/** The reader's word on a mark of the word checks. The mark itself stays. */
const CLEARED = 'probably a false alarm: '
export const clearedMark = (message: string) => message.match(/^Second reader: probably a false alarm: (.*)$/s)?.[1]

/** A note the reader itself doubts when asked again. It stays visible, but is no reason to rewrite the row. */
const UNSURE = 'not sure: '
export const isUnsure = (message: string) => message.startsWith(`Second reader, ${UNSURE}`)
/** A note as the review shows it. */
export const messageOf = (note: string) => `Second reader${note.startsWith(UNSURE) ? ',' : ':'} ${note}`
const isFirm = (note: string) => !note.startsWith(CLEARED) && !note.startsWith(UNSURE)

/** Kinds of mark that are often false alarms and that the reader judges well. It is not asked about the
 *  others: it takes "minutes" and "protocol", or "terminate" and "refuse", for the same thing. */
export const WEAK = /^(?:Check (?:an added|a missing) “not”|Check the (?:added|missing) “business days”|Check the list: \d|Check “if”: the condition is not|Check “[^”]+”: it is not in the source|Check for added text|Missing number |Number not in the source)/

function weakMarks(row: ReaderRow, pair: LangPair, terms: readonly GlossaryEntry[]): string[] {
  const block = (text: string): SourceBlock[] => [{ kind: 'paragraph', text }]
  return [...new Set(reviewIssues(block(row.source), block(row.translation), pair, [...terms]).map((issue) => issue.message).filter((message) => WEAK.test(message)))]
}

export function readerIssues(rows: readonly ReaderRow[], notes: ReaderNotes): ReviewIssue[] {
  return rows.flatMap((row) => (notes.get(keyOf(row)) ?? []).map((note) => ({
    blockIndex: row.blockIndex,
    ...(row.cell ? { cell: row.cell } : {}),
    kind: 'meaning' as const,
    hard: false,
    message: messageOf(note),
  })))
}

export const unreadRows = (rows: readonly ReaderRow[], notes: ReaderNotes) => rows.filter((row) => !notes.has(keyOf(row)))

export const markedRows = (rows: readonly ReaderRow[], notes: ReaderNotes) => rows.filter((row) => notes.get(keyOf(row))?.some(isFirm)).length

/** Rows where every note is one the reader doubts itself. */
export const unsureRows = (rows: readonly ReaderRow[], notes: ReaderNotes) => rows.filter((row) => {
  const said = notes.get(keyOf(row)) ?? []
  return !said.some(isFirm) && said.some((note) => note.startsWith(UNSURE))
}).length

/** Marks of the word checks that the reader holds to be false alarms. */
export const clearedMarks = (rows: readonly ReaderRow[], notes: ReaderNotes) => rows.reduce((sum, row) => sum + (notes.get(keyOf(row)) ?? []).filter((note) => note.startsWith(CLEARED)).length, 0)

/** Null when the engine is not running or is older than this feature. */
export async function readerStatus(): Promise<{ model: string; installed: boolean } | null> {
  try {
    const res = await fetch(`${apiBase('local')}/health`, { signal: AbortSignal.timeout(6_000) })
    return ((await res.json()) as { reader?: { model: string; installed: boolean } }).reader ?? null
  } catch {
    return null
  }
}

/** Reads the rows one by one on this computer. Returns the keys of rows that could not be read. */
export async function readRows(
  rows: readonly ReaderRow[],
  pair: LangPair,
  terms: readonly GlossaryEntry[],
  signal: AbortSignal,
  onRow: (key: string, notes: string[]) => void,
): Promise<string[]> {
  const skipped: string[] = []
  const agreed = new Map(terms.filter((term) => term.target.trim()).map((term) => [term.source, term.target.trim()]))
  for (const row of rows) {
    if (signal.aborted) break
    const res = await fetch(`${apiBase('local')}/api/check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal,
      body: JSON.stringify({ source: pair.source, target: pair.target, text: row.source, translation: row.translation, marks: weakMarks(row, pair, terms), glossary: glossaryFor([row.source], agreed) }),
    })
    const body = (await res.json()) as { differences?: { explanation: string; unsure?: boolean }[] | null; dismissed?: string[]; error?: { code?: string; message: string } }
    if (body.error?.code === 'too_long') {
      skipped.push(keyOf(row))
      continue
    }
    if (!res.ok) throw new Error(body.error?.message ?? 'The second reader did not answer.')
    if (body.differences) onRow(keyOf(row), [...body.differences.map((d) => (d.unsure ? UNSURE : '') + d.explanation), ...(body.dismissed ?? []).map((mark) => CLEARED + mark)])
    else skipped.push(keyOf(row))
  }
  return skipped
}
