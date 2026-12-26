import type { SourceBlock } from './document-extract'
import type { GlossaryEntry } from './glossary'
import type { LangPair } from './langs'
import { reviewIssues, type ReviewIssue } from './review-checks'
import { cloneBlocks } from './review-model'
import { clearedMark, isUnsure, keyOf, messageOf, readerIssues, type ReaderNotes, type ReaderRow } from './second-reader'

const textAt = (blocks: readonly SourceBlock[], row: ReaderRow): string | undefined => {
  const block = blocks[row.blockIndex]
  if (block?.kind === 'paragraph') return block.text
  return row.cell && block?.kind === 'table' ? block.rows[row.cell.row - 1]?.[row.cell.column - 1] : undefined
}

function withTexts(blocks: readonly SourceBlock[], fresh: ReadonlyMap<ReaderRow, string>): SourceBlock[] {
  const next = cloneBlocks([...blocks])
  for (const [row, text] of fresh) {
    const block = next[row.blockIndex]
    if (block?.kind === 'paragraph') block.text = text
    else if (row.cell && block?.kind === 'table') block.rows[row.cell.row - 1]![row.cell.column - 1] = text
  }
  return next
}

const isAt = (issue: ReviewIssue, row: ReaderRow) => issue.kind !== 'inconsistency' && issue.blockIndex === row.blockIndex
  && issue.cell?.row === row.cell?.row && issue.cell?.column === row.cell?.column

/** Leaves out the marks the reader holds to be false alarms, and its own notes that it doubts. */
export function standing(issues: readonly ReviewIssue[]): ReviewIssue[] {
  const cleared = new Set(issues.map((issue) => clearedMark(issue.message)))
  return issues.filter((issue) => !clearedMark(issue.message) && !isUnsure(issue.message) && !cleared.has(issue.message))
}

/** Rows marked by the word checks or the reader that still hold the machine's own words. */
export function repairable(rows: readonly ReaderRow[], issues: readonly ReviewIssue[], original: readonly SourceBlock[], tried: ReadonlySet<string>): ReaderRow[] {
  const byBlock = new Map<number, ReviewIssue[]>()
  for (const issue of issues) byBlock.set(issue.blockIndex, [...(byBlock.get(issue.blockIndex) ?? []), issue])
  return rows.filter((row) => standing(byBlock.get(row.blockIndex)?.filter((issue) => isAt(issue, row)) ?? []).length > 0 && !tried.has(keyOf(row)) && textAt(original, row) === row.translation)
}

/**
 * A second draft of each marked row, told what was wrong with the first. Only
 * drafts that neither the word checks nor the reader object to are returned.
 * Rows still open after that get one draft from the reading model. When the
 * work is stopped or fails, the drafts already accepted come back with the error.
 */
export async function repairRows({ source, draft, rows, notes, pair, terms, translate, read, onProgress }: {
  source: readonly SourceBlock[]
  draft: readonly SourceBlock[]
  rows: readonly ReaderRow[]
  notes: ReaderNotes
  pair: LangPair
  terms: readonly GlossaryEntry[]
  /** Null when the engine has no acceptable draft for the row. */
  translate: (row: ReaderRow, faults: string[], byReader: boolean) => Promise<string | null>
  /** Calls back with the reader's notes for each row it could read. */
  read: (rows: ReaderRow[], onRow: (key: string, notes: string[]) => void) => Promise<unknown>
  onProgress: (done: number, total: number) => void
}): Promise<{ repairs: Map<ReaderRow, string>; error?: unknown }> {
  const before = reviewIssues([...source], [...draft], pair, [...terms])
  const kept = new Map<ReaderRow, string>()
  let total = rows.length * 2
  let done = 0
  // All drafts, then all readings: changing models takes longer than a row.
  const attempt = async (open: readonly ReaderRow[], byReader: boolean) => {
    const fresh = new Map<ReaderRow, string>()
    for (const row of open) {
      const faults = standing([...readerIssues([row], notes), ...before.filter((issue) => isAt(issue, row))]).map((issue) => issue.message)
      const text = await translate(row, faults, byReader)
      if (text?.trim() && text !== row.translation) fresh.set(row, text)
      onProgress(++done, total)
    }
    const after = reviewIssues([...source], withTexts(draft, fresh), pair, [...terms])
    // An agreed term that the old draft kept is a fault of the new one, though a term used in two ways is not a fault of one row.
    const known = new Set(before.map((issue) => `${issue.blockIndex} ${issue.cell?.row} ${issue.cell?.column} ${issue.message}`))
    const breaksTerm = (issue: ReviewIssue, row: ReaderRow) => issue.hard && issue.kind === 'inconsistency' && issue.blockIndex === row.blockIndex
      && issue.cell?.row === row.cell?.row && issue.cell?.column === row.cell?.column && !known.has(`${issue.blockIndex} ${issue.cell?.row} ${issue.cell?.column} ${issue.message}`)
    const candidates = [...fresh.keys()].filter((row) => !after.some((issue) => isAt(issue, row) || breaksTerm(issue, row)))
    done += open.length - candidates.length
    onProgress(done, total)
    const renewed = (row: ReaderRow): ReaderRow => ({ ...row, translation: fresh.get(row)! })
    const byKey = new Map<string, ReaderRow[]>()
    for (const row of candidates) byKey.set(keyOf(renewed(row)), [...(byKey.get(keyOf(renewed(row))) ?? []), row])
    await read(candidates.map(renewed), (key, found) => {
      if (found.map(messageOf).every((message) => clearedMark(message) || isUnsure(message))) for (const row of byKey.get(key) ?? []) kept.set(row, fresh.get(row)!)
      onProgress(++done, total)
    })
  }
  try {
    await attempt(rows, false)
    const left = rows.filter((row) => !kept.has(row))
    total += left.length * 2
    if (left.length) await attempt(left, true)
  } catch (error) {
    return { repairs: kept, error }
  }
  return { repairs: kept }
}

/** Puts the new drafts in, except where the row was edited in the meantime. */
export function applyRepairs(draft: readonly SourceBlock[], original: readonly SourceBlock[], repairs: ReadonlyMap<ReaderRow, string>) {
  const still = new Map([...repairs].filter(([row]) => textAt(draft, row) === row.translation))
  return { draft: withTexts(draft, still), original: withTexts(original, still), blocks: new Set([...still.keys()].map((row) => row.blockIndex)), rows: new Set([...still.keys()].map(keyOf)) }
}
