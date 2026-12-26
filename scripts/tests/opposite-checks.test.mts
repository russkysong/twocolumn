import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MtLang } from '../../functions/lib/mt-rules.ts'
import { reviewIssues } from '../../src/review-checks.ts'
import { firstCases, secondCases } from './fixtures/opposite-cases.mjs'

const LANGS: MtLang[] = ['kr', 'en', 'ru', 'jp']
const block = (text: string) => [{ kind: 'paragraph' as const, text }]
const hard = (source: string, target: string, from: MtLang, to: MtLang) =>
  reviewIssues(block(source), block(target), { source: from, target: to }).filter(issue => issue.hard).map(issue => issue.message)

for (const { what, ok, bad } of [...firstCases, ...secondCases] as { what: string; ok: string[]; bad: string[] }[]) {
  test(`${what}: marked in every direction, and the correct translation is not`, () => {
    for (const [i, from] of LANGS.entries()) for (const [j, to] of LANGS.entries()) {
      if (i === j) continue
      assert.deepEqual(hard(ok[i]!, ok[j]!, from, to), [], `${from}-${to} correct`)
      assert.notEqual(hard(ok[i]!, bad[j]!, from, to).length, 0, `${from}-${to} wrong`)
    }
  })
}

test('the same amount in other number units is not a missing number', () => {
  const same: [MtLang, MtLang, string, string][] = [
    ['kr', 'en', '계약금은 1억 5천만 원이다.', 'The deposit is KRW 150 million.'],
    ['kr', 'ru', '대금은 3억 2,000만 원이다.', 'Цена составляет 320 000 000 вон.'],
    ['ru', 'kr', 'Цена составляет 1,5 млрд вон.', '대금은 15억 원이다.'],
    ['en', 'jp', 'The price is 3 million yen.', '代金は300万円とする。'],
  ]
  for (const [from, to, source, target] of same) assert.deepEqual(hard(source, target, from, to), [], source)
  assert.notEqual(hard('계약금은 1억 5천만 원이다.', 'The deposit is KRW 15 million.', 'kr', 'en').length, 0)
})

test('a relative date the source does not have is marked, a plain date is not', () => {
  const relative = (source: string, target: string, from: 'kr' | 'en' | 'ru' | 'jp', to: 'kr' | 'en' | 'ru' | 'jp') => hard(source, target, from, to).filter(message => /(?:last|next|yesterday)/.test(message))
  assert.deepEqual(relative('지난 3월 11일 발생한 사고를 보고하였다.', 'The accident of March 11 last month was reported.', 'kr', 'en'), ['Check “last month”: it is not in the source'])
  assert.deepEqual(relative('지난 3월 11일 발생한 사고를 보고하였다.', 'The accident of March 11 was reported.', 'kr', 'en'), [])
  assert.deepEqual(relative('대금은 다음 달 10일까지 지급한다.', '代金は前月10日までに支払う。', 'kr', 'jp'), ['Check “last month”: it is not in the source', 'Check “next month”: it is not in the translation'])
  assert.deepEqual(relative('대금은 익월 10일까지 지급한다.', 'Оплата производится до 10-го числа следующего месяца.', 'kr', 'ru'), [])
  assert.deepEqual(relative('The term starts on the day following delivery.', '기간은 인도일 다음 날부터 시작한다.', 'en', 'kr'), [])
  assert.deepEqual(relative('30 days after delivery', 'в течение 30 дней после поставки', 'en', 'ru'), [])
  assert.deepEqual(relative('Notices are given upon delivery by overnight courier.', '통지는 익일 배송의 경우 전달의 시점에 이루어진다.', 'en', 'kr'), [])
  assert.deepEqual(relative('This Agreement supersedes all prior statements.', 'Договор заменяет все предшествующие заявления.', 'en', 'ru'), [])
})

test('a deadline counted from another event is marked', () => {
  const delivery = { kr: '대금은 인도일부터 30일 이내에 지급한다.', en: 'The price is payable within 30 days of delivery.', ru: 'Цена уплачивается в течение 30 дней со дня поставки.', jp: '代金は引渡日から30日以内に支払う。' }
  const order = { kr: '대금은 주문일부터 30일 이내에 지급한다.', en: 'The price is payable within 30 days of the order.', ru: 'Цена уплачивается в течение 30 дней со дня заказа.', jp: '代金は注文日から30日以内に支払う。' }
  const langs = ['kr', 'en', 'ru', 'jp'] as const
  for (const from of langs) for (const to of langs) if (from !== to) {
    assert.deepEqual(hard(delivery[from], order[to], from, to), ['Check what the time is counted from: delivery became order'], `${from}-${to}`)
    assert.deepEqual(hard(delivery[from], delivery[to], from, to), [], `${from}-${to}`)
  }
  assert.deepEqual(hard('Поставщик обязан ответить в течение 5 дней.', 'The Supplier shall reply within 5 days.', 'ru', 'en'), [])
})

test('renewal, votes, drafts, shared debts, condition and attendance are not reversed', () => {
  const reversed = (source: string, target: string, from: 'kr' | 'en' | 'ru' | 'jp', to: 'kr' | 'en' | 'ru' | 'jp') => hard(source, target, from, to).length > 0
  assert.ok(reversed('임대차 기간이 끝나면 계약은 갱신된다.', 'At the end of the lease term the agreement terminates.', 'kr', 'en'))
  assert.ok(reversed('Motions are passed by a majority of the members present.', '議案は出席委員全員の賛成で決する。', 'en', 'jp'))
  assert.ok(reversed('委員会は予算の草案を検討した。', '위원회는 확정된 예산을 검토하였다.', 'jp', 'kr'))
  assert.ok(reversed('Продавцы несут солидарную ответственность.', 'Each Seller is liable only for its own share.', 'ru', 'en'))
  assert.ok(reversed('공급자는 신품만 납품한다.', 'Поставщик поставляет только бывший в употреблении товар.', 'kr', 'ru'))
  assert.ok(reversed('Two directors were absent from the meeting.', '取締役2名が会議に出席した。', 'en', 'jp'))
  assert.ok(reversed('The Lessee submits a report every month.', '임차인은 분기마다 보고서를 제출한다.', 'en', 'kr'))
  assert.deepEqual(hard('Комитет рассмотрел проект строительства.', 'The committee reviewed the construction project.', 'ru', 'en'), [])
  assert.deepEqual(hard('이사 두 명이 회의에 불참하였다.', 'Two directors did not attend the meeting.', 'kr', 'en'), [])
})

test('an approval that is a condition, and lost qualifiers', () => {
  assert.deepEqual(hard('임대인의 승인을 받은 경우 내부를 변경할 수 있다.', 'With the Landlord’s written approval, the interior may be altered.', 'kr', 'en'), [])
  assert.deepEqual(hard('Не вправе, если нет согласия.', 'May not be done without consent.', 'ru', 'en'), [])
  assert.deepEqual(hard('매도인은 자신이 아는 한 소송이 없음을 보증한다.', 'The Seller warrants that there is no litigation.', 'kr', 'en'), ['Check “to its knowledge”: it is not in the translation'])
  assert.deepEqual(hard('5日間連続して欠勤した。', 'Absent for 5 days in total.', 'jp', 'en'), ['Check “consecutive”: it is not in the translation'])
  assert.deepEqual(hard('회의는 격주로 개최한다.', 'Meetings are held every week.', 'kr', 'en'), ['Check how often: every two weeks became every week'])
})

test('a dropped "night" or "draft" is marked', () => {
  assert.deepEqual(hard('2番ホームの夜間作業は中断する。', 'Работы на втором перроне приостановлены.', 'jp', 'ru'), ['Check “night”: it is not in the translation'])
  assert.deepEqual(hard('к проекту протокола не поступит возражений', '회의록에 이의가 없다', 'ru', 'kr'), ['Check “draft”: it is not in the translation'])
  assert.deepEqual(hard('2番ホームの夜間作業は中断する。', 'Ночные работы на втором перроне приостановлены.', 'jp', 'ru'), [])
})

test('a lost "at any time" is marked', () => {
  const source = '구매자는 90일 전에 통지하고 언제든지 용역을 해지할 수 있다.'
  assert.deepEqual(hard(source, 'Покупатель может расторгнуть услуги, уведомив за 90 дней.', 'kr', 'ru'), ['Check “at any time”: it is not in the translation'])
  assert.deepEqual(hard(source, 'Покупатель может в любое время расторгнуть услуги, уведомив за 90 дней.', 'kr', 'ru'), [])
})

test('an "only" the source does not have is marked; a quoted label is not', () => {
  const source = 'The Buyer may terminate the maintenance services only, at any time, on 90 days’ prior written notice.'
  const mark = 'Check “only”: the translation says it more often than the source'
  assert.ok(hard(source, '購入者は、いつでも前もって書面で90日間の通知を行うことによりのみ、保守サービスのみを解約することができる。', 'en', 'jp').includes(mark))
  assert.deepEqual(hard(source, '購入者は、いつでも90日前に書面で通知することにより、保守サービスのみを解約することができる。', 'en', 'jp'), [])
  assert.ok(!hard('비밀 표시가 없어도 비밀로 관리된다.', 'Data is managed as confidential even without the label "For Official Use Only".', 'kr', 'en').includes(mark))
})

test('a liability cap that reads as the party\'s own losses is marked', () => {
  const source = '供給者の損害賠償の総額は、96,000,000ウォンを超えないものとする。'
  assert.equal(hard(source, 'Общая сумма возмещения убытков Поставщика не должна превышать 96 000 000 вон.', 'jp', 'ru').length, 1)
  assert.deepEqual(hard(source, 'Общая сумма ответственности Поставщика за убытки не должна превышать 96 000 000 вон.', 'jp', 'ru'), [])
})
