import assert from 'node:assert/strict'
import test from 'node:test'
import { translationFidelityFailures } from '../../functions/lib/translation-review.ts'
import { extractDocxBlocks, type SourceBlock } from '../../src/document-extract.ts'
import { RowsRefusedError, TranslationServiceError, setMtEngineRoute, translateParagraphs, withBlankRows } from '../../src/engine.ts'
import type { LangPair } from '../../src/langs.ts'
import { reviewIssues } from '../../src/review-checks.ts'
import { findSignatureBlocks } from '../../src/signature-block.ts'

const p = (text: string): SourceBlock => ({ kind: 'paragraph', text })
const messages = (source: string, target: string, from: LangPair['source'], to: LangPair['target']) =>
  reviewIssues([p(source)], [p(target)], { source: from, target: to }).map(issue => issue.message)

async function withAnswers(answer: (texts: string[]) => unknown, run: () => Promise<void>, status = 200) {
  const before = globalThis.fetch
  setMtEngineRoute('hosted')
  globalThis.fetch = async (_url, init) => Response.json(answer(JSON.parse(String(init?.body)).texts), { status })
  try { await run() } finally { globalThis.fetch = before }
}

test('short clauses above a signature block stay ordinary rows', () => {
  for (const [clauses, party] of [
    [['구매자는 장비를 양도할 수 없다', '구매자는 30일 이내에 480,000,000원을 지급한다.', '제5조 (기타)'], '한빛샘플정밀 주식회사'],
    [['購入者は、機器を譲渡してはならない。', '供給者は、遅延について責任を負わない。'], 'ハンビット見本精密株式会社'],
    [['1. The Buyer may not assign.', 'Payment is due in 30 days.'], 'Hanbit Sample Precision Co., Ltd.'],
  ] as const) {
    const blocks = [...clauses, party, '____________________', 'Name: A', 'Second Party Inc.', '____________________'].map(p)
    const [sig] = findSignatureBlocks(blocks)
    assert.equal(sig?.start, clauses.length)
    assert.equal(sig?.end, blocks.length)
    assert.equal(sig?.parties.length, 2)
  }
})

test('a clause between two signature lines is not absorbed', () => {
  const blocks = ['Alpha Co., Ltd.', '__________', '공급자는 책임을 지지 않는다', 'Beta Inc.', '__________'].map(p)
  const covered = new Set(findSignatureBlocks(blocks).flatMap(s => Array.from({ length: s.end - s.start }, (_, k) => s.start + k)))
  assert.deepEqual([...covered], [0, 1, 3, 4])
})

test('digit grouping and clock notation do not count as lost numbers', () => {
  assert.deepEqual(translationFidelityFailures('処理量が1,200個未満', 'менее 1 200 единиц', 'jp', 'ru'), [])
  assert.deepEqual(translationFidelityFailures('105,000,000', '105\u00a0000\u00a0000', 'kr', 'ru'), [])
  assert.deepEqual(translationFidelityFailures('The meeting began at 2:00 p.m. with 7 of 9 members.', '회의는 오후 2시에 9명 중 7명으로 시작했다.', 'en', 'kr'), [])
  assert.ok(translationFidelityFailures('480,000,000원', '48 000 000 вон', 'kr', 'ru').length)
  assert.ok(translationFidelityFailures('1,200개', '11 200 единиц', 'kr', 'ru').length)
  assert.ok(translationFidelityFailures('The meeting began at 2:00 p.m.', '회의는 오후 3시에 시작했다.', 'en', 'kr').length)
})

test('correct rows carry no number or unchanged warning', () => {
  assert.deepEqual(messages('Article 3 (Delivery)', '제3조 (인도)', 'en', 'kr'), [])
  assert.deepEqual(messages('Статья 3 (Поставка)', '第3条（納入）', 'ru', 'jp'), [])
  assert.deepEqual(messages('대금은 480,000,000원이다.', 'Цена составляет 480 000 000 вон.', 'kr', 'ru'), [])
  assert.deepEqual(messages('자동분류기 4대를 말한다.', 'Означает четыре автоматических сортировщика.', 'kr', 'ru'), [])
  assert.deepEqual(messages('회의는 14:00에 시작했다.', 'The meeting began at 2:00 p.m.', 'kr', 'en'), [])
  assert.deepEqual(messages('105,000,000', '105,000,000', 'kr', 'ru'), [])
})

test('invented numbers, wrong languages and quote-only echoes are flagged', () => {
  assert.ok(messages('by May 8, inspect all 23 forklifts', '2025年5月8日までに23台を検査する。', 'en', 'jp').includes('Number not in the source: 2025'))
  assert.ok(messages('구매자는 장비를 양도할 수 없다.', 'The Buyer may not assign the equipment.', 'kr', 'ru').includes('Translation is not in Russian'))
  assert.ok(messages('「設備」とは4台をいう。', '«設備»とは4台をいう。', 'jp', 'ru').includes('Translation matches the source'))
  assert.ok(messages('Pay within 48 hours.', '72시간 이내에 지급한다.', 'en', 'kr').includes('Missing number 48'))
})

test('ordinary duty phrases are not reported as inconsistent terms', () => {
  const issues = reviewIssues(
    [p('The Buyer may terminate.'), p('The Buyer may withhold.')],
    [p('구매자는 해지할 수 있다.'), p('매수인은 보류 가능하다.')],
    { source: 'en', target: 'kr' },
  )
  assert.deepEqual(issues.map(issue => issue.message), [])
})

test('a source echo is refused while the other rows are kept', async () => {
  const rows = ['구매자는 장비를 양도할 수 없다.', '공급자는 책임을 지지 않는다.']
  const done = new Map<number, string>()
  await withAnswers(texts => ({ translations: texts.map(t => t === rows[0] ? t : 'Поставщик не несет ответственности.'), engine: 'workers-ai' }), async () => {
    await assert.rejects(
      translateParagraphs(rows, { pair: { source: 'kr', target: 'ru' }, onItem: i => done.set(i.index, i.translation) }),
      (error: unknown) => error instanceof RowsRefusedError && error.rows.join() === '0',
    )
  })
  assert.deepEqual([...done.keys()], [1])
  const draft = withBlankRows(rows.map(p), done)
  assert.equal(draft.blank, 1)
  assert.deepEqual(draft.blocks.map(b => b.kind === 'paragraph' && b.text), ['', 'Поставщик не несет ответственности.'])
})

test('a product code may stay as written', async () => {
  await withAnswers(texts => ({ translations: texts, engine: 'workers-ai' }), async () => {
    assert.deepEqual(await translateParagraphs(['SX-40'], { pair: { source: 'en', target: 'kr' } }), ['SX-40'])
  })
})

test('a rejected hosted batch does not stop later batches', async () => {
  const before = globalThis.fetch
  let calls = 0
  globalThis.fetch = async (_url, init) => {
    const { texts } = JSON.parse(String(init?.body)) as { texts: string[] }
    return ++calls === 1
      ? Response.json({ error: { code: 'translation_rejected', message: 'No draft passed.' } }, { status: 502 })
      : Response.json({ translations: texts.map(() => '번역'), engine: 'workers-ai' })
  }
  const saved: number[] = []
  try {
    await assert.rejects(translateParagraphs(Array.from({ length: 10 }, () => 'Some clause here.'), { pair: { source: 'en', target: 'kr' }, onItem: i => saved.push(i.index) }),
      (error: unknown) => error instanceof RowsRefusedError && error.rows.length === 8)
  } finally { globalThis.fetch = before }
  assert.equal(calls, 2)
  assert.deepEqual(saved, [8, 9])
})

test('a used-up daily allowance shows the server message at once', async () => {
  let calls = 0
  const message = 'You have used your share of today\'s free translation. It resets at 00:00 UTC (09:00 KST).'
  await withAnswers(() => { calls++; return { error: { code: 'workers_ai_budget', message } } }, async () => {
    await assert.rejects(translateParagraphs(['Hello.'], { pair: { source: 'en', target: 'kr' } }),
      (error: unknown) => error instanceof TranslationServiceError && error.reason === 'service_capacity' && error.message === message)
  }, 503)
  assert.equal(calls, 1)
})

test('the verb "may" does not stand in for the month of May', () => {
  assert.ok(translationFidelityFailures('5월에 지급한다.', 'The Buyer may pay.', 'kr', 'en').length)
  assert.deepEqual(translationFidelityFailures('5월에 지급한다.', 'Payment is due in May.', 'kr', 'en'), [])
})

test('automatic Word numbering restarts where the list says so', () => {
  const list = (id: number, restart: boolean) => `<w:num w:numId="${id}"><w:abstractNumId w:val="0"/>${restart ? '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride>' : ''}</w:num>`
  const numbering = `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>${list(1, false)}${list(2, true)}${list(3, false)}</w:numbering>`
  const row = (id: number) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>Clause</w:t></w:r></w:p>`
  const blocks = extractDocxBlocks(`<w:document><w:body>${[1, 1, 2, 2, 2, 3].map(row).join('')}</w:body></w:document>`, undefined, numbering)
  assert.deepEqual(blocks.map(b => b.kind === 'paragraph' && b.marker), ['1.', '2.', '1.', '2.', '3.', '4.'])
})
