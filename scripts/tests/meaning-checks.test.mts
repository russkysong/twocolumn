import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MtLang } from '../../functions/lib/mt-rules.ts'
import { meaningWarnings } from '../../functions/lib/meaning-checks.ts'
import { reviewIssues } from '../../src/review-checks.ts'

const LANGS: MtLang[] = ['kr', 'en', 'ru', 'jp']
type Texts = Record<MtLang, string>
const directions = LANGS.flatMap(from => LANGS.filter(to => to !== from).map(to => [from, to] as const))

const CASES: { name: string; expect: RegExp; right: Texts; wrong: Texts }[] = [
  { name: 'a prohibition that becomes a permission', expect: /missing “not”/,
    right: { kr: '임차인은 건물을 전대하여서는 아니 된다.', en: 'The Lessee shall not sublet the building.', ru: 'Арендатор не вправе сдавать здание в субаренду.', jp: '賃借人は、建物を転貸してはならない。' },
    wrong: { kr: '임차인은 건물을 전대할 수 있다.', en: 'The Lessee may sublet the building.', ru: 'Арендатор вправе сдавать здание в субаренду.', jp: '賃借人は、建物を転貸することができる。' } },
  { name: 'swapped parties', expect: /who acts/,
    right: { kr: '구매자는 대금을 공급자에게 지급한다.', en: 'The Buyer shall pay the price to the Supplier.', ru: 'Покупатель уплачивает цену Поставщику.', jp: '購入者は、代金を供給者に支払う。' },
    wrong: { kr: '공급자는 대금을 구매자에게 지급한다.', en: 'The Supplier shall pay the price to the Buyer.', ru: 'Поставщик уплачивает цену Покупателю.', jp: '供給者は、代金を購入者に支払う。' } },
  { name: 'hours that become days', expect: /time unit: 48 hours became 48 days/,
    right: { kr: '48시간 이내에 회신한다.', en: 'Reply within 48 hours.', ru: 'Ответить в течение 48 часов.', jp: '48時間以内に回答する。' },
    wrong: { kr: '48일 이내에 회신한다.', en: 'Reply within 48 days.', ru: 'Ответить в течение 48 дней.', jp: '48日以内に回答する。' } },
  { name: 'business days that become days', expect: /business days/,
    right: { kr: '7영업일 이내에 회신한다.', en: 'Reply within 7 business days.', ru: 'Ответить в течение 7 рабочих дней.', jp: '7営業日以内に回答する。' },
    wrong: { kr: '7일 이내에 회신한다.', en: 'Reply within 7 days.', ru: 'Ответить в течение 7 дней.', jp: '7日以内に回答する。' } },
  { name: 'another currency', expect: /currency: won became US dollars/,
    right: { kr: '대금은 5,000원이다.', en: 'The price is KRW 5,000.', ru: 'Цена составляет 5 000 вон.', jp: '代金は5,000ウォンとする。' },
    wrong: { kr: '대금은 5,000달러이다.', en: 'The price is USD 5,000.', ru: 'Цена составляет 5 000 долларов.', jp: '代金は5,000ドルとする。' } },
  { name: 'swapped percentages', expect: /order of the percentages/,
    right: { kr: '계약 시 30%, 인도 시 70%를 지급한다.', en: 'Pay 30% on signing and 70% on delivery.', ru: 'Уплатить 30% при подписании и 70% при поставке.', jp: '契約時に30%、引渡時に70%を支払う。' },
    wrong: { kr: '계약 시 70%, 인도 시 30%를 지급한다.', en: 'Pay 70% on signing and 30% on delivery.', ru: 'Уплатить 70% при подписании и 30% при поставке.', jp: '契約時に70%、引渡時に30%を支払う。' } },
  { name: 'VAT excluded that becomes included', expect: /“excluded”: the translation says “included”/,
    right: { kr: '대금은 5,000원(부가가치세 별도)이다.', en: 'The price is KRW 5,000, excluding VAT.', ru: 'Цена составляет 5 000 вон без учета НДС.', jp: '代金は5,000ウォン（付加価値税別）とする。' },
    wrong: { kr: '대금은 5,000원(부가가치세 포함)이다.', en: 'The price is KRW 5,000, including VAT.', ru: 'Цена составляет 5 000 вон, включая НДС.', jp: '代金は5,000ウォン（付加価値税込み）とする。' } },
  { name: 'more than that becomes at least', expect: /limit: “more than 10” became “at least 10”/,
    right: { kr: '지연이 10일을 초과한 경우', en: 'If the delay is more than 10 days', ru: 'Если задержка составляет более 10 дней', jp: '遅延が10日を超えた場合' },
    wrong: { kr: '지연이 10일 이상인 경우', en: 'If the delay is at least 10 days', ru: 'Если задержка составляет не менее 10 дней', jp: '遅延が10日以上の場合' } },
]

for (const { name, expect, right, wrong } of CASES) {
  test(`review flags ${name} in all 12 directions, and only then`, () => {
    for (const [from, to] of directions) {
      assert.deepEqual(meaningWarnings(right[from], right[to], from, to), [], `${from}-${to} correct`)
      assert.ok(meaningWarnings(right[from], wrong[to], from, to).some(message => expect.test(message)), `${from}-${to} wrong`)
    }
  })
}

test('phrasings that differ only in form stay quiet', () => {
  const quiet: [string, string, MtLang, MtLang][] = [
    ['The total shall not exceed KRW 5,000.', '총액은 5,000원을 초과할 수 없다.', 'en', 'kr'],
    ['2番ホームで事故が発生した。', 'An accident occurred at Platform No. 2.', 'jp', 'en'],
    ['시정하지 아니한 경우 해지할 수 있다.', 'It may be terminated if the breach continues or a party fails to cure it.', 'kr', 'en'],
    ['서류를 제출하여야 한다.', '書類を提出しなければならない。', 'kr', 'jp'],
    ['설치비 불포함', '設置費は含まれません', 'kr', 'jp'],
  ]
  for (const [source, target, from, to] of quiet) assert.deepEqual(meaningWarnings(source, target, from, to), [], target)
})

test('a defined term keeps the wording of its definition, except in a heading', () => {
  const block = (text: string) => ({ kind: 'paragraph' as const, text })
  const source = ['Equipment Supply Agreement', '“Equipment” means the machine in Annex 1.', 'The Seller delivers the Equipment.', 'The Seller warrants the Equipment.'].map(block)
  const target = ['설비 공급 계약서', '“장비”란 부속서 1의 기계를 말한다.', '판매자는 장비를 인도한다.', '판매자는 제품을 보증한다.'].map(block)
  const found = reviewIssues(source, target, { source: 'en', target: 'kr' }).filter(issue => issue.message.startsWith('Defined term'))
  assert.deepEqual(found.map(issue => issue.blockIndex), [3])
})

test('an added sentence about a party the source never names is marked, however short', () => {
  const source = 'The Supplier warrants the Equipment free of charge for 24 months from the date of acceptance.'
  const good = '供給者は、検収合格日から24か月間、機器を無償で保証する。'
  assert.deepEqual(meaningWarnings(source, good, 'en', 'jp'), [])
  assert.deepEqual(meaningWarnings(source, `${good}購入者は運送費を負担する。`, 'en', 'jp'), ['Check for added text: the translation has an extra sentence'])
})

test('“제안하다” is not a negative, “하면 안 된다” is', () => {
  assert.deepEqual(meaningWarnings('위원회는 야간 작업의 중단을 제안하였다.', 'The committee proposed that night work be stopped.', 'kr', 'en'), [])
  assert.deepEqual(meaningWarnings('지게차를 운전하면안된다.', 'Forklifts may be driven.', 'kr', 'en').filter(message => /not/.test(message)), ['Check a missing “not”'])
  assert.deepEqual(meaningWarnings('지게차를 운전해서는 안 된다.', 'Forklifts must not be driven.', 'kr', 'en'), [])
})

test('the smallest and largest number are told apart in every language', () => {
  const least: Texts = { kr: '최소 3명을 배치한다.', en: 'A minimum of 3 officers are stationed.', ru: 'Дежурят минимум 3 сотрудника.', jp: '少なくとも3名を配置する。' }
  const most: Texts = { kr: '최대 3명을 배치한다.', en: 'A maximum of 3 officers are stationed.', ru: 'Дежурят максимум 3 сотрудника.', jp: '最大3名を配置する。' }
  for (const [from, to] of directions) {
    assert.ok(meaningWarnings(least[from], most[to], from, to).some(message => /limit/.test(message)), `${from}-${to}`)
    assert.ok(!meaningWarnings(least[from], least[to], from, to).some(message => /limit/.test(message)), `${from}-${to}`)
  }
})

test('a cap that lost the party it protects is marked, a dropped subject elsewhere is not', () => {
  const source = '1. 공급자의 손해배상 총액은 96,000,000원을 초과하지 아니한다. 다만, 공급자의 고의로 인한 손해에는 이 한도를 적용하지 아니한다.'
  const right = '1. 供給者の損害賠償総額は、96,000,000ウォンを超えない。ただし、供給者の故意による損害については、この限度を適用しない。'
  assert.deepEqual(meaningWarnings(source, right.replace('供給者の損害', '損害'), 'kr', 'jp'), ['Check the party: Supplier is missing from the first sentence'])
  assert.deepEqual(meaningWarnings(source, right, 'kr', 'jp'), [])
  assert.deepEqual(meaningWarnings('구매자는 대금을 지급한다. 구매자는 이를 상계할 수 없다.', '購入者は代金を支払う。これを相殺することはできない。', 'kr', 'jp'), [])
})

test('the date itself, a deadline, and "neither party" are kept', () => {
  const cases: [MtLang, MtLang, string, string, string, RegExp][] = [
    ['ru', 'jp', 'Условия действуют для туров, купленных на сайте после 1 января 2027 года.', '本条件は、2027年1月1日以降に購入された旅行に適用される。', '本条件は、2027年1月1日より後に購入された旅行に適用される。', /first or last day/],
    ['jp', 'ru', '8月10日以前の映像は消去されていた。', 'Записи, сделанные ранее 10 августа, были удалены в связи с истечением срока.', 'Записи по 10 августа включительно были удалены.', /first or last day/],
    ['jp', 'en', '8月10日以前の映像は消去されていた。', 'Recordings from before 10 August had been erased.', 'Recordings made on or before 10 August had been erased.', /first or last day/],
    ['en', 'ru', 'You may drink water until two hours before you arrive.', 'Воду можно пить за два часа до прибытия.', 'Воду можно пить не позднее чем за два часа до прибытия.', /deadline/],
    ['kr', 'jp', '어느 한쪽도 해지 의사를 밝히지 않으면 1년씩 연장된다.', 'いずれかの当事者が解約の意思を表明しない場合、1年間ずつ更新される。', 'いずれの当事者も解約の意思を表明しない場合、1年間ずつ更新される。', /neither party/],
  ]
  for (const [from, to, source, wrong, right, expect] of cases) {
    assert.match(meaningWarnings(source, wrong, from, to).join('\n'), expect, wrong)
    assert.doesNotMatch(meaningWarnings(source, right, from, to).join('\n'), expect, right)
  }
})

test('a polite "must not" counts as a "not", and p.m. is not "after"', () => {
  assert.deepEqual(meaningWarnings('He may not sell the van without the written consent of the Lender.', '대주의 서면 동의 없이 밴을 판매해서는 안 됩니다.', 'en', 'kr'), [])
  assert.match(meaningWarnings('He may sell the van.', '밴을 판매해서는 안 됩니다.', 'en', 'kr').join(), /added “not”/)
  assert.deepEqual(meaningWarnings('後任が決まらないまま、週に一度処理していた。', 'До назначения преемника обработку проводили раз в неделю.', 'jp', 'ru'), [])
  assert.doesNotMatch(meaningWarnings('午後3時に集合する。前もって連絡する。', 'Встреча в 15:00. Сообщите заранее.', 'jp', 'ru').join(), /before|after/)
})
