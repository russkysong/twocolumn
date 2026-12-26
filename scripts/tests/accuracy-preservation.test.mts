import assert from 'node:assert/strict'
import test from 'node:test'
import { looksLikeCriticalFailure } from '../../functions/lib/mt-rules.ts'
import { translateParagraphs, setMtEngineRoute } from '../../src/engine.ts'
import { normalizeProtectedPlaceholders, translationFidelityFailures } from '../../functions/lib/translation-review.ts'

test('valid spelled numbers, month names and currency grouping remain accepted', () => {
  for (const [source,target,from,to] of [
    ['5일 또는 10일 중 더 늦은 날이다.','It is the later of five or ten days.','kr','en'],
    ['2027년 3월 4일에 지급한다.','Pay on March 4, 2027.','kr','en'],
    ['금액은 15000000원이다.', 'Сумма составляет 15 000 000 вон.', 'kr', 'ru'],
    ['금액은 15000000원이다.', 'Сумма составляет 15 млн вон.', 'kr', 'ru'],
    ['A fee applies after more than 18 days. The notice period must be at least 18 days.', '18일 초과 시 수수료가 적용된다. 통지 기간은 최소 18일 이상이어야 한다.', 'en', 'kr'],
    ['Notice is due within 3 Business Days and payment within 10 Business Days.', '통지와 지급의 기한은 각각 3일과 10일이며, 모두 영업일 기준이다.', 'en', 'kr'],
    ['The consultant provides aeronautical engineering services.', '컨설턴트는 항공공학 서비스를 제공한다.', 'en', 'kr'],
    ['승인 후 20일째에 지급한다.', 'Pay on the twentieth day after approval.', 'kr', 'en'],
    ['승인 후 21일째에 지급한다.', 'Pay on the twenty-first day after approval.', 'kr', 'en'],
    ['Pay all undisputed invoices.', '이견이 없는 모든 청구서의 대금을 지급한다.', 'en', 'kr'],
    ['영업일 기준으로 승인 후 3영업일과 통지 후 10영업일 이내에 처리한다.', 'Handle within three days after approval and ten days after notice, both measured in business days.', 'kr', 'en'],
    ['Notice is due within 3 Calendar Days and payment within 10 Calendar Days.', '통지와 지급의 기한은 각각 3일과 10일이며, 모두 역일 기준이다.', 'en', 'kr'],
    ['회의는 다음 주까지 보류할 수 있다.', 'The meeting may be postponed until next week.', 'kr', 'en'],
    ['서류 제출은 보류할 수 없다.', 'Submission cannot be postponed.', 'kr', 'en'],
    ['Pay USD 25,000.','미화 25000달러를 지급한다.','en','kr'],
    ['지체 시 1일당 계약금액의 0.1%를 지체상금으로 지급한다.','Upon delay, liquidated damages of 0.1% of the contract amount per day shall be paid.','kr','en'],
    ['임대료는 1개월당 50만원이다.','Rent is KRW 500,000 a month.','kr','en'],
    ['Delta Airlines must send notice.','델타항공은 통지를 보내야 한다.','en','kr'],
    ['More than 20 days for payment; at least 30 days for notice.','지급은 20일 초과, 통지는 30일 이상이다.','en','kr'],
  ] as const) assert.equal(looksLikeCriticalFailure(target,source,from,to),false)
})

test('invalid protected labels are rejected before publication callbacks', async () => {
  const fetchBefore=globalThis.fetch
  const emitted:string[]=[]
  setMtEngineRoute('hosted')
  globalThis.fetch=async()=>new Response(JSON.stringify({translations:['The copy goes to Party B.'],engine:'workers-ai'}),{status:200})
  try {
    await assert.rejects(translateParagraphs(['[Person 1] sends a copy to [Person 2].'],{pair:{source:'kr',target:'en'},onItem:row=>emitted.push(row.translation)}),/preserv|fidelity/i)
    assert.deepEqual(emitted,[])
  } finally {globalThis.fetch=fetchBefore}
})

test('a failed fallback cannot publish untranslated source as a completed row', async () => {
  const before=globalThis.fetch
  globalThis.fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body))
    return new Response(JSON.stringify({translations:body.texts,engine:'local',quality:{degraded:true,routes:{primary:0,secondary:0,floor:1}}}),{status:200})
  }
  try {await assert.rejects(translateParagraphs(['서명된 사본을 보내야 한다.'],{pair:{source:'kr',target:'en'}}),/preserv|fidelity/i)}
  finally {globalThis.fetch=before}
})

test('cosmetic placeholder brackets restore exact labels, but competing brackets stay ambiguous', async () => {
  const before=globalThis.fetch
  globalThis.fetch=async()=>new Response(JSON.stringify({translations:['[０] shall send a signed copy to [1] within seven days.'],engine:'local'}),{status:200})
  try {
    assert.deepEqual(await translateParagraphs(['(b) [Person 1]은 7일 이내에 서명된 사본을 [Person 2]에게 보내야 한다.'],{pair:{source:'kr',target:'en'}}),['(b) [Person 1] shall send a signed copy to [Person 2] within seven days.'])
    const source='⟦0⟧ refers to footnote [0].'
    assert.equal(normalizeProtectedPlaceholders('[0] refers to footnote [0].',source),'[0] refers to footnote [0].')
    assert.ok(translationFidelityFailures(source,'[0] refers to footnote [0].','en','kr').length)
  } finally {globalThis.fetch=before}
})

test('aggregate degradation allows a citation already written in the target language', async () => {
  const before=globalThis.fetch
  globalThis.fetch=async(_url,init)=>{
    const body=JSON.parse(String(init?.body))
    return new Response(JSON.stringify({translations:body.texts.map((text:string)=>text.includes('지급')?'Payment is required.':text),engine:'local',quality:{degraded:true,routes:{primary:1,secondary:0,floor:1}}}),{status:200})
  }
  try {
    assert.deepEqual(await translateParagraphs(['This clause remains in English.','지급 의무가 있다.'],{pair:{source:'kr',target:'en'}}),['This clause remains in English.','Payment is required.'])
  } finally {globalThis.fetch=before}
})

test('short degraded source echoes cannot publish unchanged', async () => {
  const before=globalThis.fetch
  globalThis.fetch=async(_url,init)=>new Response(JSON.stringify({translations:JSON.parse(String(init?.body)).texts,engine:'local',quality:{degraded:true,routes:{primary:0,secondary:0,floor:1}}}),{status:200})
  try {await assert.rejects(translateParagraphs(['검사가 끝났다.'],{pair:{source:'kr',target:'en'}}),/preserv|fidelity/i)}
  finally {globalThis.fetch=before}
})
