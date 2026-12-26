import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { MtLang } from '../../functions/lib/mt-rules.ts'
import { listWarnings } from '../../functions/lib/list-checks.ts'

const LANGS: MtLang[] = ['kr', 'en', 'ru', 'jp']
const three: Record<MtLang, string> = {
  kr: '다만, 공급자는 설치, 시운전 및 교육을 제공한다.', en: 'The Supplier provides installation, commissioning and training.',
  ru: 'Поставщик обеспечивает монтаж, пусконаладку и обучение.', jp: 'ただし、供給者は、設置、試運転および教育を提供する。',
}
const two: Record<MtLang, string> = {
  kr: '공급자는 설치 및 교육을 제공한다.', en: 'The Supplier provides installation and training.',
  ru: 'Поставщик обеспечивает монтаж и обучение.', jp: '供給者は、設置および教育を提供する。',
}

test('a list that lost an item is marked in every direction', () => {
  for (const from of LANGS) for (const to of LANGS) if (from !== to) {
    assert.deepEqual(listWarnings(three[from], two[to], from, to), ['Check the list: 3 items became 2'], `${from}-${to}`)
    assert.deepEqual(listWarnings(three[from], three[to], from, to), [], `${from}-${to}`)
    assert.deepEqual(listWarnings(two[from], three[to], from, to), [], `${from}-${to}`)
  }
})

test('a comma that closes a clause does not add an item', () => {
  assert.deepEqual(listWarnings('Рабочий день — любой день, кроме субботы, воскресенья и праздников.', '영업일이란 토요일, 일요일 및 공휴일을 제외한 날이다.', 'ru', 'kr'), [])
  assert.deepEqual(listWarnings('This is the number of minutes in a month, minus Excluded Minutes and Scheduled Downtime.', 'Это число минут в месяце за вычетом исключенных минут и планового простоя.', 'en', 'ru'), [])
})
