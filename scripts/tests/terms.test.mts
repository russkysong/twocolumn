import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentTerms, filledTerms, settleParties, settleCurrency } from '../../src/terms.ts'
import { setMtEngineRoute, setMtModeRoute, translateParagraphs } from '../../src/engine.ts'
import { glossaryFor } from '../../src/glossary.ts'
import { reviewIssues } from '../../src/review-checks.ts'

const contract = [
  '한빛 주식회사(이하 “공급자”)와 북성 주식회사(이하 “구매자”)는 계약을 체결한다.',
  '“중대한 하자”란 처리량이 떨어지는 하자를 말한다.',
  '구매자는 공급자에게 대금을 지급한다.',
  '공급자는 중대한 하자를 수리한다.',
]

test('parties get a standard wording and other defined terms wait for their definition', () => {
  assert.deepEqual(documentTerms(contract, { source: 'kr', target: 'jp' }), [
    { source: '공급자', target: '供給者' }, { source: '구매자', target: '購入者' }, { source: '중대한 하자', target: '' }])
  assert.deepEqual(documentTerms(['Employees wear helmets.', 'Customers wait.', 'Customers pay.', 'Customers leave.'], { source: 'en', target: 'kr' }), [])
  const sale = ['The Seller sells.', 'The Seller ships.', 'The Seller and the Buyer agree.', 'The Buyer pays.', 'The Buyer inspects.']
  assert.deepEqual(documentTerms(sale, { source: 'en', target: 'jp' }).map(term => term.target), ['売主', '買主'])
})

test('a synonym for the same party becomes the agreed name, with its particle or case ending', () => {
  const kr = [{ source: 'Buyer', target: '구매자' }, { source: 'Supplier', target: '공급자' }]
  assert.equal(settleParties('The Buyer shall notify the Supplier.', '매수인은 매도인으로부터 통지를 받는다.', kr, { source: 'en', target: 'kr' }), '구매자는 공급자로부터 통지를 받는다.')
  assert.equal(settleParties('The Buyer pays.', '구매자가 지급한다.', [{ source: 'Buyer', target: '매수인' }], { source: 'en', target: 'kr' }), '매수인이 지급한다.')
  const jp = [{ source: '공급자', target: '供給者' }]
  assert.equal(settleParties('공급자는 인도한다.', 'サプライヤーは引き渡す。', jp, { source: 'kr', target: 'jp' }), '供給者は引き渡す。')
  const ru = [{ source: 'Supplier', target: 'Поставщик' }, { source: 'Buyer', target: 'Покупатель' }]
  assert.equal(settleParties('The Buyer notifies the Supplier.', 'Покупатель уведомляет Продавца.', ru, { source: 'en', target: 'ru' }), 'Покупатель уведомляет Поставщика.')
  assert.equal(settleParties('Interest is paid to the Supplier.', '延滞利息をSupplierに支払う。', [{ source: 'Supplier', target: '供給者' }], { source: 'en', target: 'jp' }), '延滞利息を供給者に支払う。')
})

test('the other party, a third party and two separate parties are left for the reader', () => {
  const pair = { source: 'en', target: 'kr' } as const
  const both = [{ source: 'Buyer', target: '구매자' }, { source: 'Supplier', target: '공급자' }]
  assert.equal(settleParties('The Buyer may terminate.', '매도인은 해지할 수 있다.', both, pair), '매도인은 해지할 수 있다.')
  assert.equal(settleParties('공급자는 외부 업체를 쓴다.', 'The Supplier uses an outside vendor.', [{ source: '공급자', target: 'Supplier' }], { source: 'kr', target: 'en' }), 'The Supplier uses an outside vendor.')
  const three = [{ source: 'Supplier', target: '공급자' }, { source: 'Seller', target: '매도인' }]
  assert.equal(settleParties('The Supplier assists.', '판매자는 지원한다.', three, pair), '판매자는 지원한다.')
})

test('an inflected Russian term still brings its wording along', () => {
  const list = new Map([['Покупатель', 'Buyer']])
  assert.equal(glossaryFor(['Уведомить Покупателя.'], list).length, 1)
  assert.equal(glossaryFor(['Уведомить Поставщика.'], list).length, 0)
  assert.equal(glossaryFor(['В течение 7 рабочих дней.'], new Map([['Рабочий день', 'Business Day']])).length, 1)
})

for (const route of ['hosted', 'local'] as const) {
  test(`${route}: definitions finish first, and every later request carries the wording`, async () => {
    const before = globalThis.fetch
    const requests: { texts: string[]; glossary?: { source: string; target: string }[] }[] = []
    let definitionDone = false
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body))
      const defines = body.texts.some((text: string) => text.startsWith('“중대한'))
      if (!defines) assert.ok(definitionDone)
      requests.push(body)
      await new Promise(done => setTimeout(done, defines ? 30 : 1))
      if (defines) definitionDone = true
      return Response.json({ engine: route === 'local' ? 'local' : 'workers-ai', translations: body.texts.map((text: string) => text.startsWith('“중대한') ? '“Material Defect” means a drop in output.' : text.includes('수리') ? 'The Seller repairs a Material Defect.' : 'The Purchaser pays the Supplier.') })
    }
    setMtEngineRoute(route)
    setMtModeRoute('quality')
    try {
      const rows = [...Array.from({ length: 20 }, () => contract[2]!), contract[3]!, contract[1]!]
      const out = await translateParagraphs(rows, { pair: { source: 'kr', target: 'en' }, terms: [{ source: '공급자', target: 'Supplier' }, { source: '구매자', target: 'Buyer' }, { source: '중대한 하자', target: '' }] })
      assert.equal(out[0], 'The Buyer pays the Supplier.')
      assert.equal(out[20], 'The Supplier repairs a Material Defect.')
      const repair = requests.find(request => request.texts.includes(contract[3]!))!
      assert.ok(repair.glossary!.some(term => term.source === '중대한 하자' && term.target === 'Material Defect'))
    } finally {
      globalThis.fetch = before
      setMtEngineRoute('hosted')
    }
  })
}

test('a resumed run reads wordings from the rows already done', async () => {
  const before = globalThis.fetch
  let sent: { glossary?: { source: string; target: string }[] } = {}
  globalThis.fetch = async (_url, init) => {
    sent = JSON.parse(String(init?.body))
    return Response.json({ engine: 'workers-ai', translations: ['The Supplier repairs a Material Defect.'] })
  }
  setMtEngineRoute('hosted')
  try {
    await translateParagraphs([contract[1]!, contract[3]!], { pair: { source: 'kr', target: 'en' }, terms: [{ source: '중대한 하자', target: '' }] }, new Map([[0, '“Material Defect” means a drop in output.']]))
  } finally { globalThis.fetch = before }
  assert.deepEqual(sent.glossary, [{ source: '중대한 하자', target: 'Material Defect' }])
})

test('review compares rows with the agreed wording', () => {
  const block = (text: string) => ({ kind: 'paragraph' as const, text })
  const found = (target: string) => reviewIssues([block('The Buyer pays.')], [block(target)], { source: 'en', target: 'kr' }, [{ source: 'Buyer', target: '매수인' }]).filter(issue => issue.message.startsWith('Defined term'))
  assert.equal(found('매수인은 지급한다.').length, 0)
  assert.equal(found('구매자는 지급한다.').length, 1)
  assert.deepEqual(reviewIssues([block('Reply within 7 Business Days.')], [block('Ответить в течение 7 рабочих дней.')], { source: 'en', target: 'ru' }, [{ source: 'Business Day', target: 'Рабочий день' }]), [])
  assert.deepEqual(filledTerms([{ source: 'Goods', target: '' }], ['“Goods” means items.'], ['“물품”이란 품목을 말한다.']), [{ source: 'Goods', target: '물품' }])
})

test('particles after quote marks, look-alike words and articles', () => {
  const ek = { source: 'en', target: 'kr' } as const
  const settle = (source: string, target: string, term: string, wording: string) => settleParties(source, target, [{ source: term, target: wording }], ek)
  assert.equal(settle('(the “Supplier”)', '(이하 “매도인”이라 한다)', 'Supplier', '공급자'), '(이하 “공급자”라 한다)')
  assert.equal(settle('the “Buyer” pays', '“매수인”은 지급한다', 'Buyer', '구매자'), '“구매자”는 지급한다')
  assert.equal(settle('It is the Buyer', '갑은 매수인이고 을은', 'Buyer', '구매자'), '갑은 구매자이고 을은')
  assert.equal(settleParties('매도인', 'a Vendor signs', [{ source: '매도인', target: 'Assignor' }], { source: 'kr', target: 'en' }), 'an Assignor signs')
  for (const rows of [['대주주가 동의한다.', '대주주는 투표한다.', '대주주의 권리.'], ['구매자재를 검사한다.', '구매자재 목록.', '구매자재 창고.']]) {
    assert.deepEqual(documentTerms(rows, { source: 'kr', target: 'en' }), [])
  }
})

test('Customer and Provider are parties when capitalised inside sentences', () => {
  const rows = ['Fees: the Customer pays.', 'If the Customer is late, interest runs.', 'When the Customer asks, the Provider answers.', 'Here the Provider and the Customer agree.', 'Then the Provider stops.']
  assert.deepEqual(documentTerms(rows, { source: 'en', target: 'ru' }).map(term => term.target), ['Заказчик', 'Поставщик'])
})

test('"원" left after an amount gets the target language\'s word', () => {
  assert.equal(settleCurrency('대금은 480,000,000원으로 한다.', '代金は480,000,000 원とする。', 'jp'), '代金は480,000,000ウォンとする。')
  assert.equal(settleCurrency('Цена составляет 96 000 000 вон.', '上限は 96,000,000 원です。', 'jp'), '上限は 96,000,000ウォンです。')
  assert.equal(settleCurrency('대금은 5원이다.', 'Цена 5원.', 'ru'), 'Цена 5 вон.')
  assert.equal(settleCurrency('5원고', '5원고', 'en'), '5원고')
  assert.equal(settleCurrency('대금은 5원이다.', '대금은 5원이다.', 'kr'), '대금은 5원이다.')
})

test('acceptance of goods has one wording; acceptance of an offer is left alone', () => {
  const terms = (texts: string[], source: 'en' | 'ru' | 'kr' | 'jp', target: 'kr' | 'jp' | 'en') => documentTerms(texts, { source, target })
  const clause = 'The balance is due within 30 days of acceptance.'
  assert.deepEqual(terms([clause], 'en', 'jp'), [{ source: 'acceptance', target: '検収' }])
  assert.deepEqual(terms(['Article 5 (Acceptance)'], 'en', 'kr'), [{ source: 'acceptance', target: '검수' }])
  assert.deepEqual(terms(['Остаток уплачивается в течение 30 дней со дня приёмки.'], 'ru', 'kr'), [{ source: 'приёмка', target: '검수' }])
  assert.deepEqual(terms([clause, 'Acceptance of this offer must be in writing.'], 'en', 'jp'), [])
  assert.deepEqual(terms(['Public acceptance of the plan is growing.'], 'en', 'jp'), [])
  assert.deepEqual(terms(['“Acceptance” means written approval of the goods.', clause], 'en', 'jp').length, 1)
  assert.deepEqual(terms(['第5条（検収）'], 'jp', 'kr'), [{ source: '検収', target: '검수' }])
  assert.deepEqual(terms(['검수 합격일부터 30일 이내에 지급한다.'], 'kr', 'en'), [])
})
