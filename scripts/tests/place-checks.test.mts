import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MtLang } from '../../functions/lib/mt-rules.ts'
import { placeWarnings } from '../../functions/lib/place-checks.ts'

const LANGS: MtLang[] = ['kr', 'en', 'ru', 'jp']
type Texts = Record<MtLang, string>
const CASES: { right: Texts; wrong: Texts; says: RegExp }[] = [
  { says: /^Check the place: Incheon became Icheon$/,
    right: { kr: '장비는 인천 창고에 인도한다.', en: 'The equipment is delivered to the Incheon warehouse.', ru: 'Оборудование поставляется на склад в Инчхоне.', jp: '設備は仁川倉庫に引き渡す。' },
    wrong: { kr: '장비는 이천 창고에 인도한다.', en: 'The equipment is delivered to the Icheon warehouse.', ru: 'Оборудование поставляется на склад в Ичхоне.', jp: '設備は利川倉庫に引き渡す。' } },
  { says: /^Check the country: Korea became Japan$/,
    right: { kr: '이 계약에는 대한민국 법을 적용한다.', en: 'This Agreement is governed by the laws of the Republic of Korea.', ru: 'Договор регулируется правом Республики Корея.', jp: '本契約には大韓民国法を適用する。' },
    wrong: { kr: '이 계약에는 일본 법을 적용한다.', en: 'This Agreement is governed by the laws of Japan.', ru: 'Договор регулируется правом Японии.', jp: '本契約には日本法を適用する。' } },
]

test('a place or country that changed is named in every direction, the right one is quiet', () => {
  for (const { right, wrong, says } of CASES) for (const from of LANGS) for (const to of LANGS) if (from !== to) {
    const said = placeWarnings(right[from], wrong[to], from, to)
    assert.ok(said.length === 1 && says.test(said[0]!), `${from}-${to}: ${said}`)
    assert.deepEqual(placeWarnings(right[from], right[to], from, to), [], `${from}-${to}`)
  }
})

test('words that only look like a place are left alone', () => {
  assert.deepEqual(placeWarnings('수량은 이천 개이다.', 'The quantity is two thousand.', 'kr', 'en'), [])
  assert.deepEqual(placeWarnings('국내 운송비를 포함한다.', 'Domestic freight is included.', 'kr', 'en'), [])
  assert.deepEqual(placeWarnings('계약서는 국문과 영문으로 작성한다.', 'The contract is made in Korean and English.', 'kr', 'en'), [])
})
