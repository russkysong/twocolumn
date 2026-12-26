import assert from 'node:assert/strict'
import test from 'node:test'
import type { SourceBlock } from '../../src/document-extract.ts'
import type { LangPair } from '../../src/langs.ts'
import { reviewIssues } from '../../src/review-checks.ts'

const pair: LangPair = { source: 'en', target: 'kr' }

function paragraph(text: string): SourceBlock {
  return { kind: 'paragraph', text }
}

test('an empty target is a hard warning and not also a missing-number warning', () => {
  const issues = reviewIssues(
    [paragraph('The deposit is 100 won.')],
    [paragraph('')],
    pair,
  )
  assert.deepEqual(issues.map((issue) => issue.message), ['Empty translation'])
  assert.equal(issues[0].hard, true)
})

test('a missing redaction label is a hard warning', () => {
  const issues = reviewIssues(
    [paragraph('[Person 1] signed the note.')],
    [paragraph('Someone signed the note.')],
    pair,
  )
  assert.equal(issues.some((issue) => issue.message === 'Missing redaction label [Person 1]'), true)
})

test('table warnings identify each affected cell even when their messages match', () => {
  const source: SourceBlock[] = [{ kind: 'table', rows: [['First clause', 'Second clause']] }]
  const draft: SourceBlock[] = [{ kind: 'table', rows: [['', '']] }]
  const issues = reviewIssues(source, draft, pair)
  assert.deepEqual(issues.filter(issue => issue.kind === 'empty'), [
    { blockIndex: 0, cell: { row: 1, column: 1 }, kind: 'empty', hard: true, message: 'Empty translation' },
    { blockIndex: 0, cell: { row: 1, column: 2 }, kind: 'empty', hard: true, message: 'Empty translation' },
  ])
})

test('the same missing number is reported once per location', () => {
  const issues = reviewIssues(
    [paragraph('Pay 100 now and 100 later.')],
    [paragraph('지금 지급하고 나중에 지급한다.')], pair,
  )
  assert.equal(issues.filter(issue => issue.message === 'Missing number 100').length, 1)
})

test('identical repeated rows with the same rendering are clean', () => {
  const source = [paragraph('force majeure clause'), paragraph('force majeure clause')]
  const draft = [paragraph('불가항력 조항'), paragraph('불가항력 조항')]
  assert.deepEqual(reviewIssues(source, draft, pair), [])
})

test('the same term rendered two ways is a possible inconsistency, not a hard error', () => {
  const source = [
    paragraph('The force majeure clause applies today.'),
    paragraph('The force majeure clause applies tomorrow.'),
  ]
  const draft = [
    paragraph('불가항력으로 처리한다.'),
    paragraph('포스마쥬어로 본다.'),
  ]
  const issues = reviewIssues(source, draft, pair)
  assert.equal(issues.length > 0, true)
  assert.equal(issues.every((issue) => issue.hard === false), true)
  assert.match(issues[0].message, /^Possible inconsistency: /)
})

test('a paraphrase that keeps one rendering is not a hard error', () => {
  const source = [
    paragraph('The force majeure clause applies today.'),
    paragraph('The force majeure clause applies tomorrow.'),
  ]
  const draft = [
    paragraph('불가항력으로 처리한다.'),
    paragraph('불가항력으로 인정한다.'),
  ]
  const issues = reviewIssues(source, draft, pair)
  assert.equal(issues.some((issue) => issue.hard), false)
  assert.equal(issues.some((issue) => issue.kind === 'inconsistency'), false)
})

test('a month written as a word is not a missing number, but the wrong month is', () => {
  const numbers = (source: string, target: string, lang: 'en' | 'ru', from: 'kr' | 'jp' = 'kr') =>
    reviewIssues([paragraph(source)], [paragraph(target)], { source: from, target: lang })
      .filter((issue) => issue.kind === 'number').map((issue) => issue.message)
  assert.deepEqual(numbers('2026년 1월 5일', 'January 5, 2026', 'en'), [])
  assert.deepEqual(numbers('2026년 12월 5일', '5 декабря 2026 г.', 'ru'), [])
  assert.deepEqual(numbers('2026年5月7日', '7 мая 2026 г.', 'ru', 'jp'), [])
  assert.deepEqual(numbers('2026년 3월 5일', 'May 5, 2026', 'en'), ['Missing number 3'])
  assert.deepEqual(numbers('2026년 5월 7일', 'The Buyer may pay on day 7 of 2026', 'en'), ['Missing number 5'])
  assert.deepEqual(numbers('2026년 1월 1일', 'January 2026', 'en'), ['Missing number 1'])
  assert.deepEqual(numbers('1개월 이내', 'within January', 'en'), ['Missing number 1'])
})

const lines = (...texts: string[]) => texts.map(paragraph)
const credit = lines('The Service Credit is paid monthly.', 'Buyer may claim a Service Credit in writing.', 'A Service Credit has no cash value.',
  'Each Service Credit expires after one year.', 'Supplier shall send the invoice by post.', 'The goods are stored in Busan.')

test('only the row with the unusual wording is marked', () => {
  const ru = lines('Сервисный кредит выплачивается ежемесячно.', 'Покупатель вправе письменно потребовать Сервисный кредит.', 'Сервисная скидка не имеет денежной стоимости.',
    'Каждый Сервисный кредит истекает через год.', 'Поставщик направляет счет почтой.', 'Товар хранится в Пусане.')
  const marked = (draft: typeof ru) => reviewIssues(credit, draft, { source: 'en', target: 'ru' }).map(issue => issue.blockIndex)
  assert.deepEqual(marked(ru), [2])
  assert.deepEqual(marked(ru.map((row, i) => i === 2 ? paragraph('Сервисный кредит не имеет денежной стоимости.') : row)), [])
})

test('a definition that most rows disagree with is marked once, at the definition', () => {
  const source = lines('“Affiliate” means a controlled company.', 'An Affiliate may order.', 'Each Affiliate pays.', 'No Affiliate is bound.')
  const draft = lines('“계열회사”란 지배를 받는 회사를 말한다.', '계열사는 주문할 수 있다.', '각 계열사는 지급한다.', '계열사는 구속되지 않는다.')
  assert.deepEqual(reviewIssues(source, draft, { source: 'en', target: 'kr' }).filter(issue => issue.hard).map(issue => [issue.blockIndex, issue.message]),
    [[0, 'Defined term “Affiliate” is “계열회사” here but not in 3 other rows']])
})

test('text that was never in the source language may stay as it is', () => {
  assert.deepEqual(reviewIssues(lines('No.'), lines('No.'), { source: 'kr', target: 'en' }), [])
})

test('a name kept as written is not an untranslated row, but a lone copied name is', () => {
  const source = lines('한빛샘플정밀 주식회사(이하 “공급자”)는 장비를 보관한다.', '한빛샘플정밀 주식회사', '장비의 보관')
  const draft = lines('한빛샘플정밀 주식회사 (hereinafter “Supplier”) shall store the equipment.', '한빛샘플정밀 주식회사', '장비의 보관')
  const same = (text: typeof draft) => reviewIssues(source, text, { source: 'kr', target: 'en' }).filter(issue => issue.kind === 'unchanged').map(issue => issue.blockIndex)
  assert.deepEqual(same(draft), [2])
  assert.deepEqual(same([paragraph('Hanbit Sample Precision Co., Ltd. (hereinafter “Supplier”) shall store the equipment.'), ...draft.slice(1)]), [1, 2])
})

test('"unless otherwise agreed" is not a missing "not"', () => {
  const source = lines('본 확약서는 별도의 합의가 없는 한 보관 기간 동안 유효하다.')
  assert.deepEqual(reviewIssues(source, lines('This letter remains valid during the storage period unless otherwise agreed.'), { source: 'kr', target: 'en' }), [])
})

test('letters left in another language are marked; labels, kept names and quoted originals are not', () => {
  const check = (source: string, target: string, from: 'kr' | 'en' | 'ru' | 'jp', to: 'kr' | 'en' | 'ru' | 'jp') =>
    reviewIssues(lines(source), lines(target), { source: from, target: to }).filter(issue => issue.kind === 'letters').map(issue => issue.message)
  assert.deepEqual(check('대금은 480,000,000원으로 한다.', '代金は480,000,000원とする。', 'kr', 'jp'), ['Not in Japanese: “원”'])
  assert.deepEqual(check('The machines and their accessories', '기계 및 그 phụ속품', 'en', 'kr'), ['Not in Korean: “phụ”'])
  assert.deepEqual(check('제1조 (목적)', '제1조 (Purpose)', 'kr', 'en'), [])
  assert.deepEqual(check('а) два экземпляра', 'а) two copies', 'ru', 'en'), [])
  assert.deepEqual(check('한빛샘플정밀 주식회사는 장비를 인도한다.', '한빛샘플정밀 주식회사 shall deliver the equipment.', 'kr', 'en'), [])
  assert.deepEqual(check('“갑”(甲)은 지급한다.', '“갑” (甲) shall pay.', 'kr', 'en'), [])
  assert.deepEqual(check('SX-40을 인도한다.', 'SX-40を引き渡す。', 'kr', 'jp'), [])
})

test('names kept as written do not make a good row look untranslated', () => {
  const messages = (source: string, target: string, from: 'en' | 'ru', to: 'jp' | 'kr') =>
    reviewIssues([{ kind: 'paragraph', text: source }], [{ kind: 'paragraph', text: target }], { source: from, target: to }).filter((issue) => issue.kind === 'script').length
  const en = 'Hanbit Sample Precision Co., Ltd. (the “Supplier”) and Bukseong Mock Logistics Co., Ltd. (the “Buyer”) enter into this Agreement as follows.'
  assert.equal(messages(en, 'Hanbit Sample Precision Co., Ltd.（「供給者」）と Bukseong Mock Logistics Co., Ltd.（「購入者」）は、本契約を締結する。', 'en', 'jp'), 0)
  assert.equal(messages(en, 'Hanbit Sample Precision Co., Ltd. (the “Supplier”) and Bukseong Mock Logistics Co., Ltd. (the “Buyer”) enter into the contract as follows.', 'en', 'jp'), 1)
  const ru = 'ООО «Ханбит Сэмпл Присижн» (далее — «Поставщик») и ООО «Буксон Мок Логистикс» (далее — «Покупатель») заключили настоящий Договор.'
  assert.equal(messages(ru, 'ООО “Ханбит Сэмпл Присижн”(이하 “공급자”)와 ООО “Буксон Мок Логистикс”(이하 “구매자”)는 본 계약을 체결한다.', 'ru', 'kr'), 0)
})

test('an English word left in the translation is marked; codes, addresses and quoted originals are not', () => {
  const marks = (source: string, target: string) => reviewIssues([{ kind: 'paragraph', text: source }], [{ kind: 'paragraph', text: target }], { source: 'en', target: 'kr' }).map((issue) => issue.message)
  assert.deepEqual(marks('The Lessee leaves the premises.', '임차인은 premises 를 떠난다.'), ['Not in Korean: “premises”'])
  assert.deepEqual(marks('The Lessee leaves the premises.', '임차인은 건물(premises)을 떠난다.'), [])
  assert.deepEqual(marks('Send the signed copy of the lease to office@example.com or see example.com/office/plans.', '서명한 임대차 계약서 사본을 office@example.com 으로 보내거나 example.com/office/plans 페이지의 안내를 참조한다.'), [])
})

test('a number may stand as a Russian word in any case', () => {
  const source = [{ kind: 'paragraph' as const, text: '会議室の窓1か所にひびがある。' }]
  assert.deepEqual(reviewIssues(source, [{ kind: 'paragraph', text: 'В одном из окон переговорной комнаты есть трещина.' }], { source: 'jp', target: 'ru' }), [])
  assert.equal(reviewIssues(source, [{ kind: 'paragraph', text: 'В окне переговорной комнаты есть трещина.' }], { source: 'jp', target: 'ru' }).length, 1)
})

test('a term is compared even when one side says "cannot be used" and the other "unusable"; a stray Vietnamese word is marked', () => {
  const marks = (source: string, target: string, from: 'kr' | 'en', to: 'kr' | 'en') => reviewIssues([{ kind: 'paragraph', text: source }], [{ kind: 'paragraph', text: target }], { source: from, target: to }).map((issue) => issue.message)
  assert.deepEqual(marks('사무실의 절반 이상을 사용할 수 없게 되면 계약을 종료할 수 있다.', 'If more than half of the office becomes unusable, the contract may be ended.', 'kr', 'en'), ['Check “at least half”: the translation says “more than half”'])
  assert.deepEqual(marks('“Equipment” means the machines and their accessories.', '"장비"란 기계 및 그 phụ 를 의미합니다.', 'en', 'kr'), ['Not in Korean: “phụ”'])
  assert.deepEqual(marks('The café opens in May.', 'café 는 5월에 문을 연다.', 'en', 'kr'), [])
})

test('an adjective made from a Russian term is not the term', () => {
  const block = (text: string) => ({ kind: 'paragraph' as const, text })
  const issues = reviewIssues([block('Компания «Лотос» (далее — «Агент») оказывает услуги.'), block('Агентский договор № 27/03')], [block('Lotos LLC (hereinafter the “Agent”) provides the services.'), block('Agency Agreement No. 27/03')], { source: 'ru', target: 'en' })
  assert.deepEqual(issues.filter(issue => /Defined term/.test(issue.message)), [])
})
