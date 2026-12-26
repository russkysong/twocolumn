import assert from 'node:assert/strict'
import test from 'node:test'
import { setMtModeRoute, translateParagraphs } from '../../src/engine.ts'
import { romaniseName, romaniseWord } from '../../src/romanise.ts'
import { reviewIssues } from '../../src/review-checks.ts'

test('Revised Romanization, with sound changes between syllables', () => {
  for (const [ko, en] of [
    ['한빛', 'hanbit'], ['신라', 'silla'], ['국민', 'gungmin'], ['종로', 'jongno'], ['독립', 'dongnip'], ['법인', 'beobin'],
    ['왕십리', 'wangsimni'], ['한일', 'hanil'], ['울릉', 'ulleung'], ['속리', 'songni'], ['낙동', 'nakdong'], ['강원', 'gangwon'], ['삼성', 'samseong'],
  ] as const) assert.equal(romaniseWord(ko), en, ko)
})

test('company names: form, English words and spelled-out letters', () => {
  for (const [ko, en] of [
    ['가상상사 주식회사', 'Gasang Sangsa Co., Ltd.'], ['주식회사 한빛솔루션', 'Hanbit Solution Co., Ltd.'], ['㈜미래데이터', 'Mirae Data Co., Ltd.'],
    ['주식회사 에이비씨', 'ABC Co., Ltd.'], ['에스케이텔레콤 주식회사', 'SK Telecom Co., Ltd.'], ['ABC코리아 유한회사', 'ABC Korea Ltd.'],
    ['상사 주식회사', 'Sangsa Co., Ltd.'], ['재단법인 한빛', 'Hanbit Foundation'],
  ] as const) assert.equal(romaniseName(ko), en, ko)
  assert.equal(romaniseName('Acme Widgets Ltd.'), null)
  assert.equal(romaniseName('주식회사 ABC'), null)
})

test('personal names: family name first, usual surname spelling', () => {
  for (const [ko, en] of [['홍길동', 'Hong Gil-dong'], ['김철수', 'Kim Cheol-su'], ['이민', 'Lee Min'], ['남궁민수', 'Namgung Min-su'], ['박국민', 'Park Guk-min']] as const) {
    assert.equal(romaniseName(ko), en, ko)
  }
})

async function translate(src: string[], answer: (t: string) => string, opts: Partial<Parameters<typeof translateParagraphs>[1]> = {}, done?: Map<number, string>) {
  const seen: string[] = []
  const prev = globalThis.fetch
  if (answer('검사') === '검사') setMtModeRoute('fast') // quality refuses a source echo
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const { texts } = JSON.parse(String(init?.body ?? '{}')) as { texts: string[] }
    seen.push(...texts)
    return new Response(JSON.stringify({ translations: texts.map(answer), engine: 'workers-ai' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  try {
    return { out: await translateParagraphs(src, { pair: { source: 'kr', target: 'en' }, keepNames: true, ...opts }, done), seen }
  } finally {
    setMtModeRoute('quality')
    globalThis.fetch = prev
  }
}

const DOC = [
  '가상상사 주식회사(이하 “갑”)와 홍길동(이하 “을”)은 계약을 체결한다.',
  '가상상사 주식회사는 홍길동에게 대금을 지급한다.',
  '가상상사 주식회사',
]
const answer = (t: string) => {
  const ids = t.match(/⟦\d+⟧/g) ?? []
  return t.includes('이하')
    ? `${ids[0]} (hereinafter “Party A”) and ${ids[1]} (“Party B”) enter into this Agreement.`
    : `${ids[0]} shall pay ${ids[1]}.`
}

test('only the first mention gets the romanised form, and no name is sent', async () => {
  const { out, seen } = await translate(DOC, answer)
  assert.equal(out[0], '가상상사 주식회사 (Gasang Sangsa Co., Ltd., hereinafter “Party A”) and 홍길동 (Hong Gil-dong, “Party B”) enter into this Agreement.')
  assert.equal(out[1], '가상상사 주식회사 shall pay 홍길동.')
  assert.equal(out[2], '가상상사 주식회사')
  assert.doesNotMatch(seen.join('\n'), /가상상사|홍길동|Gasang|Hong/)
})

test('first mention without a definition, or alone in a row', async () => {
  const pay = await translate(['가상상사 주식회사는 담당자 홍길동에게 지급한다.'], answer)
  assert.equal(pay.out[0], '가상상사 주식회사 (Gasang Sangsa Co., Ltd.) shall pay 홍길동 (Hong Gil-dong).')
  const alone = await translate(['1. 가상상사 주식회사'], answer)
  assert.equal(alone.out[0], '1. 가상상사 주식회사 (Gasang Sangsa Co., Ltd.)')
  assert.deepEqual(alone.seen, [])
})

test('re-translating one row, or resuming, does not move the first mention', async () => {
  const later = await translate([DOC[1]!], answer, { document: { texts: DOC, at: 1 } })
  assert.equal(later.out[0], '가상상사 주식회사 shall pay 홍길동.')
  const first = await translate([DOC[0]!], answer, { document: { texts: DOC, at: 0 } })
  assert.match(first.out[0]!, /Gasang Sangsa Co\., Ltd\., hereinafter/)
  const resumed = await translate(DOC, answer, {}, new Map([[0, 'done']]))
  assert.equal(resumed.out[1], '가상상사 주식회사 shall pay 홍길동.')
})

test('a Latin spelling given in the document is never second-guessed', async () => {
  for (const src of ['한빛 주식회사(Hanbit Inc.)는 대금을 지급한다.', 'Hanbit Inc.(한빛 주식회사)는 대금을 지급한다.', '한빛 주식회사(이하 “Hanbit”)는 대금을 지급한다.']) {
    const { out } = await translate([src], (t) => t)
    assert.doesNotMatch(out[0]!, /Co\., Ltd\./, src)
  }
})

test('other language pairs and the setting turned off are unchanged', async () => {
  for (const target of ['ru', 'jp'] as const) {
    const { out } = await translate([DOC[1]!], (t) => t, { pair: { source: 'kr', target } })
    assert.equal(out[0], DOC[1])
  }
  const off = await translate([DOC[1]!], (t) => t, { keepNames: false })
  assert.equal(off.out[0], DOC[1])
})

test('the romanised form raises no review warning', async () => {
  const { out } = await translate(DOC.slice(0, 2), answer)
  const paragraphs = (texts: string[]) => texts.map((text) => ({ kind: 'paragraph' as const, text }))
  const plain = out.map((t) => t.replace(/Gasang Sangsa Co\., Ltd\., |Hong Gil-dong, /g, ''))
  const pair = { source: 'kr', target: 'en' } as const
  assert.deepEqual(reviewIssues(paragraphs(DOC.slice(0, 2)), paragraphs(out), pair), reviewIssues(paragraphs(DOC.slice(0, 2)), paragraphs(plain), pair))
})
