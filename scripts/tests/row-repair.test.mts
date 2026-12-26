import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { SourceBlock } from '../../src/document-extract.ts'
import { applyRepairs, repairable, repairRows } from '../../src/row-repair.ts'
import { keyOf, readerIssues, readerRows } from '../../src/second-reader.ts'

const p = (text: string): SourceBlock => ({ kind: 'paragraph', text })
const pair = { source: 'kr', target: 'en' } as const
const source = [p('회의는 화요일에 열린다.'), p('창고는 닫혀 있다.'), p('조명을 5월에 교체한다.'), { kind: 'table', rows: [['비고', '예비 벨트']] } as SourceBlock]
const draft = [p('The meeting is held on Thursday.'), p('The warehouse is open.'), p('The lamps are replaced in May.'), { kind: 'table', rows: [['Notes', 'Belt device']] } as SourceBlock]
const rows = readerRows(source, draft)
const notes = new Map(rows.map((row) => [keyOf(row), row.source.includes('조명') ? [] : ['Another meaning.']]))
const issues = readerIssues(rows, notes)
const answers: Record<string, string | null> = {
  '회의는 화요일에 열린다.': 'The meeting is held on Friday.',
  '창고는 닫혀 있다.': 'The warehouse is closed.',
  '예비 벨트': 'Spare belt',
}

async function repair(objects: string[] = [], secondAnswers: Record<string, string> = {}, stopAt = '') {
  const asked: [string, string[]][] = [], second: string[] = [], read: string[] = [], progress: number[] = []
  const work = repairable(rows, issues, draft, new Set())
  const { repairs, error } = await repairRows({
    source, draft, rows: work, notes, pair, terms: [],
    translate: async (row, faults, byReader) => {
      if (byReader && row.source === stopAt) throw new DOMException('Aborted', 'AbortError')
      if (byReader) { second.push(row.source); return secondAnswers[row.source] ?? null }
      asked.push([row.source, faults])
      return answers[row.source] ?? null
    },
    read: async (again, onRow) => { for (const row of again) { read.push(row.translation); onRow(keyOf(row), objects.includes(row.translation) ? ['Still wrong.'] : []) } },
    onProgress: (done, total) => progress.push(done / total),
  })
  return { asked, second, error, read, progress, repairs, texts: [...repairs.values()] }
}

test('a marked row gets a new draft only when neither the word checks nor the reader object', async () => {
  const { asked, read, texts, progress } = await repair()
  assert.ok(asked.every(([, faults]) => faults[0] === 'Second reader: Another meaning.'))
  assert.ok(!asked.some(([text]) => text.includes('조명')))
  // "Friday" for Tuesday is caught by the word checks, so the reader is not asked.
  assert.deepEqual(read, ['The warehouse is closed.', 'Spare belt'])
  assert.deepEqual(texts, ['The warehouse is closed.', 'Spare belt'])
  assert.equal(progress.at(-1), 1)
  assert.deepEqual((await repair(['Spare belt'])).texts, ['The warehouse is closed.'])
})

test('rows the user edited are not offered, and an edit made meanwhile is kept', async () => {
  const mine = [draft[0]!, p('The warehouse is shut.'), draft[2]!, draft[3]!]
  assert.deepEqual(repairable(readerRows(source, mine), issues, draft, new Set()).map((row) => row.blockIndex), [0, 3])
  const { repairs } = await repair()
  const next = applyRepairs(mine, draft, repairs)
  assert.deepEqual(next.draft, [draft[0], mine[1], draft[2], { kind: 'table', rows: [['Notes', 'Spare belt']] }])
  assert.deepEqual(next.original[3], next.draft[3])
  assert.deepEqual([...next.blocks], [3])
  assert.deepEqual([...next.rows], [keyOf(rows.find((row) => row.source === '예비 벨트')!)])
})

test('a row that was tried is not offered again', () => {
  const work = repairable(rows, issues, draft, new Set())
  assert.deepEqual(repairable(rows, issues, draft, new Set(work.map(keyOf))), [])
})

test('a row marked only by the word checks is offered too', () => {
  const byWords = [{ blockIndex: 2, kind: 'meaning' as const, hard: true, message: 'Check the month' }, { blockIndex: 1, kind: 'inconsistency' as const, hard: false, message: 'Possible inconsistency' }]
  assert.deepEqual(repairable(rows, byWords, draft, new Set()).map((row) => row.blockIndex), [2])
})

test('the reading model gets one try at the rows that are still wrong', async () => {
  const { second, texts, progress } = await repair(['Spare belt'], { '회의는 화요일에 열린다.': 'The meeting is held on Tuesday.', '예비 벨트': 'Spare belt' })
  assert.deepEqual(second, ['회의는 화요일에 열린다.', '예비 벨트'])
  assert.deepEqual(texts, ['The warehouse is closed.', 'The meeting is held on Tuesday.'])
  assert.equal(progress.at(-1), 1)
  assert.ok(progress.every((share) => share <= 1))
})

test('drafts already accepted are kept when the rest is stopped', async () => {
  const { texts, error } = await repair([], {}, '회의는 화요일에 열린다.')
  assert.deepEqual(texts, ['The warehouse is closed.', 'Spare belt'])
  assert.equal((error as DOMException).name, 'AbortError')
})

test('a new draft that drops an agreed term is not used', async () => {
  const text = [p('공급자는 창고를 닫는다.')], first = [p('The Supplier opens the warehouse.')]
  const [row] = readerRows(text, first)
  const attempt = async (fresh: string) => (await repairRows({
    source: text, draft: first, rows: [row!], notes: new Map([[keyOf(row!), ['Opens, not closes.']]]), pair, terms: [{ source: '공급자', target: 'Supplier' }],
    translate: async () => fresh, read: async (again, onRow) => again.forEach((each) => onRow(keyOf(each), [])), onProgress: () => {},
  })).repairs.size
  assert.equal(await attempt('The Vendor closes the warehouse.'), 0)
  assert.equal(await attempt('The Supplier closes the warehouse.'), 1)
})
