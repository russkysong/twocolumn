import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contrastWarnings } from '../../functions/lib/contrast-checks.ts'

const LANGS = ['kr', 'en', 'ru', 'jp'] as const
const pairs = (visit: (from: typeof LANGS[number], to: typeof LANGS[number]) => void) => { for (const from of LANGS) for (const to of LANGS) if (from !== to) visit(from, to) }

test('a term replaced by one it excludes is marked in every direction', () => {
  const imports = { kr: '구매자는 수입 허가를 취득한다.', en: 'The Buyer obtains the import licence.', ru: 'Покупатель получает импортную лицензию.', jp: '購入者は輸入許可を取得する。' }
  const exports_ = { kr: '구매자는 수출 허가를 취득한다.', en: 'The Buyer obtains the export licence.', ru: 'Покупатель получает экспортную лицензию.', jp: '購入者は輸出許可を取得する。' }
  pairs((from, to) => {
    assert.deepEqual(contrastWarnings(imports[from], exports_[to], from, to), ['Check “import”: the translation says “export”'], `${from}-${to}`)
    assert.deepEqual(contrastWarnings(imports[from], imports[to], from, to), [], `${from}-${to}`)
  })
})

test('the other term alone is no reason for a mark', () => {
  // "Accessories" may be left out or worded freely; only a rival term is a fault.
  assert.deepEqual(contrastWarnings('장비와 그 부속품', 'the Equipment and what belongs to it', 'kr', 'en'), [])
  assert.deepEqual(contrastWarnings('부속품과 소모품', 'accessories and consumables', 'kr', 'en'), [])
  assert.deepEqual(contrastWarnings('принадлежности к ним', '이에 대한 소모품', 'ru', 'kr'), ['Check “accessories”: the translation says “consumables”'])
  // The insured is not the insurer, though the word contains it.
  assert.deepEqual(contrastWarnings('피보험자는 통지한다.', '被保険者は通知する。', 'kr', 'jp'), [])
  assert.deepEqual(contrastWarnings('피보험자는 통지한다.', '保険者は通知する。', 'kr', 'jp'), ['Check “insured”: the translation says “insurer”'])
  assert.deepEqual(contrastWarnings('손해에는 일실이익이 포함된다.', 'Damage includes lost profits and losses.', 'kr', 'en'), [])
})

test('acceptance is not receipt, and minutes are not a protocol', () => {
  assert.deepEqual(contrastWarnings('within 30 days of acceptance', '受領後30日以内', 'en', 'jp'), ['Check “acceptance”: the translation says “receipt”'])
  assert.deepEqual(contrastWarnings('within 30 days of acceptance', '検収後30日以内', 'en', 'jp'), [])
  assert.deepEqual(contrastWarnings('Протокол второго заседания комитета', '위원회 제2회 회의 의정서', 'ru', 'kr'), ['Check “minutes”: the translation says “protocol”'])
  assert.deepEqual(contrastWarnings('Протокол к Соглашению', '협정에 대한 의정서', 'ru', 'kr'), [])
  assert.deepEqual(contrastWarnings('Resolutions', '解決策', 'en', 'jp'), ['Check “resolution”: the translation says “solution”'])
})

test('ending a contract is not refusing it, and resolutions are not open questions', () => {
  const ru = 'Покупатель вправе отказаться от услуг, уведомив за 90 дней.'
  assert.deepEqual(contrastWarnings(ru, '구매자는 90일 전에 통지하고 서비스를 거부할 수 있다.', 'ru', 'kr'), ['Check “terminate”: the translation says “refuse”'])
  assert.deepEqual(contrastWarnings(ru, '구매자는 90일 전에 통지하고 서비스를 해지할 수 있다.', 'ru', 'kr'), [])
  assert.deepEqual(contrastWarnings('決議事項', 'Вопросы для принятия решения', 'jp', 'ru'), ['Check “resolution”: the translation says “matters to decide”'])
  assert.deepEqual(contrastWarnings('決議事項', 'Принятые решения', 'jp', 'ru'), [])
})

test('a deadline does not become the first day on which something is allowed', () => {
  const ok = { kr: '신청서는 행사 14일 전까지 제출하여야 한다.', en: 'Applications must be submitted no later than 14 days before the event.', ru: 'Заявки должны быть поданы не позднее чем за 14 дней до мероприятия.', jp: '申請書は、行事の14日前までに提出しなければならない。' }
  const bad = { kr: '신청서는 행사 14일 전이 되기 전에는 제출할 수 없다.', en: 'Applications may not be submitted until 14 days before the event.', ru: 'Заявки могут быть поданы не ранее чем за 14 дней до мероприятия.', jp: '申請書は、行事の14日前になるまで提出することができない。' }
  for (const from of ['kr', 'en', 'ru', 'jp'] as const) for (const to of ['kr', 'en', 'ru', 'jp'] as const) if (from !== to) {
    assert.deepEqual(contrastWarnings(ok[from], ok[to], from, to), [], `${from}-${to}`)
    assert.deepEqual(contrastWarnings(ok[from], bad[to], from, to), ['Check “no later than”: the translation says “not before”'], `${from}-${to}`)
    assert.deepEqual(contrastWarnings(bad[from], bad[to], from, to), [], `${from}-${to}`)
  }
})

test('a ban until a date, or a deadline that cannot be met, is worded either way', () => {
  const rows = [
    { kr: '대금 완납 시까지 물품의 소유권은 매수인에게 이전되지 아니한다.', en: 'Title to the goods shall not pass to the Buyer until the price is paid in full.', ru: 'Право собственности на товар не может перейти к Покупателю до полной оплаты цены.', jp: '代金が完済されるまで、商品の所有権は買主に移転しない。' },
    { kr: '을은 2027년 12월 31일까지 경쟁업체에 취업할 수 없다.', en: 'Party B may not work for a competitor until December 31, 2027.', ru: 'Сторона Б не вправе работать у конкурента до 31 декабря 2027 года.', jp: '乙は2027年12月31日まで競合他社に就職してはならない。' },
    { kr: '6월 30일까지 공사를 완료할 수 없는 경우, 수급인은 즉시 통지하여야 한다.', en: 'If the work cannot be completed by June 30, the Contractor shall notify immediately.', ru: 'Если работы не могут быть завершены до 30 июня, Подрядчик обязан немедленно уведомить об этом.', jp: '6月30日までに工事を完了できない場合、請負人は直ちに通知しなければならない。' },
    { kr: '늦어도 6월까지 공사를 완료할 수 없는 경우 계약을 해지한다.', en: 'If the work cannot be completed no later than June, the contract is terminated.', ru: 'Если работы не могут быть завершены не позднее июня, договор расторгается.', jp: '6月までに工事を完了できない場合は契約を解除する。' },
    { kr: '계약 만료 30일 전까지 서면으로 통지하지 않으면 계약을 해지할 수 없다.', en: 'A party may not terminate the contract without giving written notice 30 days before its expiry.', ru: 'Сторона не вправе расторгнуть договор без письменного уведомления за 30 дней до его истечения.', jp: '契約満了の30日前までに書面で通知しなければ、契約を解除することができない。' },
    { kr: '입찰 마감일 전까지 제출되지 않은 서류는 접수하지 않는다.', en: 'Documents may not be accepted unless submitted before the bid deadline.', ru: 'Документы не принимаются, если они не поданы до окончания срока подачи заявок.', jp: '入札締切日前までに提出されない書類は受理しない。' },
    { kr: '검수 완료 전에는 대금을 청구할 수 없다.', en: 'Payment may not be claimed before acceptance is completed.', ru: 'Оплата не может быть потребована до завершения приемки.', jp: '検収が完了するまでは代金を請求することができない。' },
    { kr: '대금은 매월 말일까지 지급한다.', en: 'The price shall be paid no later than the last day of each month.', ru: 'Цена уплачивается не позднее последнего дня каждого месяца.', jp: '代金は毎月末日までに支払う。' },
    { kr: '납품은 5월 1일 이후에 한다.', en: 'Delivery shall take place no earlier than May 1.', ru: 'Поставка производится не ранее 1 мая.', jp: '納品は5月1日以降に行う。' },
    { kr: '계약 종료 시까지 임차인은 제3자에게 전대할 수 없다.', en: 'The Tenant may not sublet to a third party before the end of the contract.', ru: 'Арендатор не вправе сдавать помещение в субаренду до окончания договора.', jp: '契約終了時まで、賃借人は第三者に転貸することができない。' },
    { kr: '비밀유지 의무는 계약 종료일까지 해제될 수 없다.', en: 'The confidentiality duty cannot be lifted until the end date of the contract.', ru: 'Обязанность конфиденциальности не может быть снята до даты окончания договора.', jp: '守秘義務は契約終了日まで解除することができない。' },
    { kr: '회의는 오전 10시 전에는 시작할 수 없다.', en: 'The meeting may not start before 10 a.m.', ru: 'Заседание не может начаться ранее 10 часов.', jp: '会議は午前10時まで開始できない。' },
    { kr: '통지는 늦어도 회의 7일 전까지 한다.', en: 'Notice shall be given at least seven days before the meeting.', ru: 'Уведомление направляется не позднее чем за семь дней до заседания.', jp: '通知は遅くとも会議の7日前までに行う。' },
    { kr: '5월 31일까지 대금을 지급할 수 없는 경우 연장을 요청할 수 있다.', en: 'If the price cannot be paid before May 31, an extension may be requested.', ru: 'Если цена не может быть уплачена до 31 мая, можно запросить отсрочку.', jp: '5月31日までに代金を支払うことができない場合、延長を求めることができる。' },
  ] as Partial<Record<'kr' | 'en' | 'ru' | 'jp', string>>[]
  for (const row of rows) for (const from of ['kr', 'en', 'ru', 'jp'] as const) for (const to of ['kr', 'en', 'ru', 'jp'] as const)
    if (from !== to && row[from] && row[to]) assert.deepEqual(contrastWarnings(row[from]!, row[to]!, from, to).filter((mark) => /no later than|not before/.test(mark)), [], `${from}-${to} ${row[from]}`)
})

test('half is part of "at least half" only, and premises are vacated, not delivered', () => {
  const kr = '사무실의 절반 이상을 사용할 수 없게 되면 계약을 종료할 수 있다.'
  assert.deepEqual(contrastWarnings(kr, 'If more than half of the office becomes unusable, the contract may be ended.', 'kr', 'en'), ['Check “at least half”: the translation says “more than half”'])
  assert.deepEqual(contrastWarnings(kr, 'If at least half of the office becomes unusable, the contract may be ended.', 'kr', 'en'), [])
  assert.deepEqual(contrastWarnings('過半数の賛成で可決する。', 'Решение принимается большинством голосов.', 'jp', 'ru'), [])
  const back = '임대인은 명도일부터 14일 이내에 보증금을 반환한다.'
  assert.deepEqual(contrastWarnings(back, 'The Lessor returns the deposit within 14 days from the date of delivery.', 'kr', 'en'), ['Check “vacating”: the translation says “delivery of goods”'])
  assert.deepEqual(contrastWarnings(back, 'The Lessor returns the deposit within 14 days after the premises are vacated.', 'kr', 'en'), [])
})

test('an entrance is no floor, a child is picked up, and a direction is kept', () => {
  const cases: [string, string, string, string, string][] = [
    ['ru', 'kr', 'Кровля над третьим подъездом протекает.', '3층 입구 위의 지붕이 샌다.', '3번 현관 위의 지붕이 샌다.'],
    ['jp', 'kr', '1時間以内にお迎えをお願いします。', '1시간 이내에 맞이해 주시기 바랍니다.', '1시간 이내에 데리러 와 주시기 바랍니다.'],
    ['ru', 'jp', 'Заявление отправляется с адреса, указанного при бронировании.', '申請は、予約時に記載したアドレス宛てに送る。', '申請は、予約時に記載したアドレスから送る。'],
    ['en', 'jp', 'Dismantling may not begin before then.', 'その後から解体を始めることはできません。', 'それまでは解体を始めることはできません。'],
  ]
  for (const [from, to, source, wrong, right] of cases) {
    assert.equal(contrastWarnings(source, wrong, from as 'ru', to as 'kr').length, 1, wrong)
    assert.deepEqual(contrastWarnings(source, right, from as 'ru', to as 'kr'), [], right)
  }
  assert.deepEqual(contrastWarnings('お客様をお迎えします。', '손님을 맞이합니다.', 'jp', 'kr'), [])
})
