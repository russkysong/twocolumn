import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reviewIssues } from '../../src/review-checks.ts'
import type { Lang } from '../../src/langs.ts'

const marks = (source: string, target: string, from: Lang, to: Lang) =>
  reviewIssues([{ kind: 'paragraph', text: source }], [{ kind: 'paragraph', text: target }], { source: from, target: to }).map((issue) => issue.message)

// Correct translations that were once marked. Each shows one way two languages say the same thing.
const CORRECT: [string, Lang, string, Lang, string][] = [
  ['일부 inside 명도일부터 is not "some"', 'kr', '명도일부터 14일 이내에 미납금을 공제한 잔액을 반환한다.', 'en', 'The balance, less any unpaid sums, is returned within 14 days of the date the premises are vacated.'],
  ['だけ inside いただけます is not "only"', 'jp', '南側エレベーターは通常どおりご利用いただけます。', 'en', 'The south lift remains available as usual.'],
  ['이틀 is two days', 'jp', '新しい日程を遅くとも2日前までにお知らせします。', 'kr', '새 일정은 늦어도 이틀 전에 안내합니다.'],
  ['the remaining key is one key', 'kr', '나머지 1개는 8월 28일까지 전달한다.', 'en', 'The remaining key is to be handed over by August 28.'],
  ['아님 is a "not"', 'en', 'Both parties confirmed that the Lessee is not responsible for it.', 'kr', '이는 임차인의 책임이 아님을 양 당사자가 확인하였다.'],
  ['stopped is not running', 'kr', '10월 12일 엘리베이터 2대의 운행이 중지됩니다.', 'ru', '12 октября два лифта работать не будут.'],
  ['後でなければ…できない is "only after"', 'jp', '賃貸人は、24時間前に通知した後でなければ事務所に立ち入ることができない。', 'en', 'The Lessor may enter the office only after giving 24 hours’ notice.'],
  ['"notice alone" is not "sole"', 'kr', '임차인은 계열회사와의 공동 사용은 통지만으로 가능하다.', 'en', 'The Lessee may share them with an affiliate by giving notice alone.'],
  ['"two or more" is no choice', 'en', 'If two or more months’ rent is overdue, the Lessor may terminate the lease.', 'ru', 'Если просрочена арендная плата за два и более месяца, Арендодатель вправе расторгнуть договор.'],
  ['a date with a comma is one item', 'en', 'The term is three years from September 1, 2026, and is extended for one year.', 'ru', 'Срок составляет три года с 1 сентября 2026 года и продлевается на один год.'],
  ['지 마십시오 is a "not"', 'kr', '젖은 손으로 플러그를 만지지 마십시오.', 'en', 'Do not touch the plug with wet hands.'],
  ['대전 inside 휴대전화 is not Daejeon', 'kr', '회사는 휴대전화 번호를 수집합니다.', 'en', 'We collect your mobile phone number.'],
  ['4.8 is 4,8 in Russian', 'en', 'The interest rate is no higher than 4.8 percent a year.', 'ru', 'Процентная ставка — не выше 4,8 % годовых.'],
  ['8割 is 80%', 'jp', '出勤率が8割以上の従業員に休暇を付与する。', 'kr', '출근율이 80% 이상인 직원에게 휴가를 부여한다.'],
  ['10시 5분 is 10:05', 'kr', '의장은 오전 10시 5분에 개회를 선언하였다.', 'en', 'The Chair declared the meeting open at 10:05 a.m.'],
  ['120만 is 1 200 000', 'kr', '주식 총수는 120만 주이다.', 'ru', 'Общее число акций — 1 200 000.'],
  ['"no. HB-2291" is no "not"', 'en', 'Please pay invoice no. HB-2291 by 20 November.', 'kr', '청구서 HB-2291호의 대금을 11월 20일까지 지급하여 주십시오.'],
  ['"no choice but" is no "not"', 'kr', '부득이하게 7월 1일부터 가격을 인상합니다.', 'en', 'We have no choice but to raise our prices from 1 July.'],
  ['a different colour is "not the colour"', 'kr', '컵 12개는 주문한 색상과 달랐습니다.', 'en', 'Of the cups, 12 were not the colour we ordered.'],
  ['a share of working days is no deadline', 'en', 'Employees who attended at least 80 percent of working days are granted leave.', 'kr', '80% 이상 출근한 직원에게 휴가를 부여한다.'],
  ['"for each breach" is 1건당', 'kr', '위반 1건당 500만 원을 지급한다.', 'ru', 'За каждое нарушение уплачивается 5 млн вон.'],
]
for (const [name, from, source, to, target] of CORRECT) test(name, () => {
  assert.deepEqual(marks(source, target, from, to), [])
  assert.deepEqual(marks(target, source, to, from), [])
})

test('a real error in the same sentences is still marked', () => {
  assert.notDeepEqual(marks('Both parties confirmed that the Lessee is not responsible for it.', '이는 임차인의 책임임을 양 당사자가 확인하였다.', 'en', 'kr'), [])
  assert.notDeepEqual(marks('新しい日程を遅くとも2日前までにお知らせします。', '새 일정은 늦어도 사흘 전에 안내합니다.', 'jp', 'kr'), [])
  assert.notDeepEqual(marks('The Lessee shall pay some of the costs.', '임차인은 모든 비용을 부담한다.', 'en', 'kr'), [])
})
