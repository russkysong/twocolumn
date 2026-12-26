import assert from 'node:assert/strict'
import test from 'node:test'
import { definedTerms, glossaryFor, learnRenderings, quotesTerm } from '../../src/glossary.ts'
import { setMtEngineRoute, setMtModeRoute, translateParagraphs } from '../../src/engine.ts'
import { glossaryUserData, parseGlossary, stripGlossaryEcho } from '../../functions/lib/glossary-data.ts'

test('recurring quoted terms are defined terms; one-off quotes and sentences are not', () => {
  const texts = [
    'Each Order Form is signed.', 'The Order Form governs.', '“Order Form” means the ordering document.',
    '“Customer” means you.', 'He said "the provider will respond within one business day".',
  ]
  assert.deepEqual(definedTerms(texts, 'en'), ['Order Form'])
  assert.equal(quotesTerm(texts[2]!, ['Order Form']), true)
  assert.equal(quotesTerm(texts[0]!, ['Order Form']), false)
})

test('a rendering is read from matching quotes and the first one wins', () => {
  const glossary = new Map<string, string>()
  learnRenderings('“Order Form” means the ordering document.', '«Форма заказа» означает документ заказа.', ['Order Form'], glossary)
  learnRenderings('“Order Form” is binding.', '«Заказная форма» обязательна.', ['Order Form'], glossary)
  // Unequal quote counts give no alignment, so nothing is learned.
  learnRenderings('“Customer” and “Provider”.', '«Заказчик» и Поставщик.', ['Customer'], glossary)
  assert.deepEqual([...glossary], [['Order Form', 'Форма заказа']])
  assert.deepEqual(glossaryFor(['The Order Form governs.'], glossary), [{ source: 'Order Form', target: 'Форма заказа' }])
  assert.deepEqual(glossaryFor(['Fees are due.'], glossary), [])
})

test('the definition is translated first and later batches carry only the terms they use', async () => {
  const before = globalThis.fetch
  const bodies: { texts: string[]; glossary?: unknown }[] = []
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body))
    bodies.push(body)
    const translations = body.texts.map((text: string) =>
      text.startsWith('“Order Form”') ? '«Форма заказа» означает документ заказа.' : 'Перевод абзаца.')
    return new Response(JSON.stringify({ translations, engine: 'workers-ai' }), { status: 200 })
  }
  setMtEngineRoute('hosted')
  setMtModeRoute('quality')
  try {
    const paragraphs = [
      ...Array.from({ length: 12 }, (_, i) => i % 2 ? `Fees are due in month ${i}.` : `The Order Form ${i} governs.`),
      'Notices are written.',
      '“Order Form” means the ordering document.',
    ]
    const out = await translateParagraphs(paragraphs, { pair: { source: 'en', target: 'ru' } })
    assert.equal(out.length, paragraphs.length)
    assert.equal(out[13], '«Форма заказа» означает документ заказа.')
    assert.ok(bodies[0]!.texts.includes('“Order Form” means the ordering document.'))
    assert.equal('glossary' in bodies[0]!, false)
    const later = bodies.slice(1)
    assert.ok(later.some(body => 'glossary' in body))
    for (const body of later) {
      const uses = body.texts.some(text => text.includes('Order Form'))
      if (uses) assert.deepEqual(body.glossary, [{ source: 'Order Form', target: 'Форма заказа' }])
      else assert.equal('glossary' in body, false)
    }
  } finally {
    globalThis.fetch = before
  }
})

test('the engine validates the glossary and rejects malformed entries', () => {
  assert.deepEqual(parseGlossary(undefined), [])
  assert.deepEqual(parseGlossary([{ source: 'Order\nForm', target: ' форма  заказа ' }]), [{ source: 'Order Form', target: 'форма заказа' }])
  assert.equal(parseGlossary('Order Form'), null)
  assert.equal(parseGlossary([{ source: 'Order Form' }]), null)
  assert.equal(parseGlossary([{ source: 'x'.repeat(81), target: 'y' }]), null)
  assert.equal(parseGlossary(Array.from({ length: 21 }, () => ({ source: 'a', target: 'b' }))), null)
})

test('only texts that use a term get glossary data', () => {
  const glossary = [{ source: 'Order Form', target: 'форма заказа' }, { source: 'Customer', target: 'Заказчик' }]
  assert.equal(glossaryUserData(glossary, 'Fees are due.'), '')
  assert.equal(glossaryUserData(glossary, 'The Order Form governs.'), '<glossary-data>\nOrder Form = форма заказа\n</glossary-data>\n\n')
})

test('an echoed glossary block is removed from model output', () => {
  assert.equal(stripGlossaryEcho('<glossary-data>\nOrder Form = форма заказа\n</glossary-data>\n\nФорма заказа действует.'), 'Форма заказа действует.')
  assert.equal(stripGlossaryEcho('Форма заказа действует.</glossary-data>'), 'Форма заказа действует.')
  assert.equal(stripGlossaryEcho('Форма заказа действует.'), 'Форма заказа действует.')
})
