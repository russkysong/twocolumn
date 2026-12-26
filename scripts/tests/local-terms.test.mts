/** The local engine passes agreed wordings to the model. A stub stands in for Ollama. */
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, test } from 'node:test'

const seen: { system: string; user: string }[] = []
const ollama = http.createServer(async (req, res) => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  if (req.url === '/api/generate') return res.end('{}')
  const { messages } = JSON.parse(Buffer.concat(chunks).toString()) as { messages: { content: string }[] }
  seen.push({ system: messages[0]!.content, user: messages[1]!.content })
  const grouped = messages[1]!.content.includes('[2] ')
  const echo = messages[1]!.content.match(/<glossary-data>[\s\S]*<\/glossary-data>/)?.[0] ?? ''
  res.end(JSON.stringify({ message: { content: `${echo}\n${grouped ? '[1] 구매자는 지급한다.\n[2] 공급자는 인도한다.' : '구매자는 지급한다.'}` }, done: true }))
})
const listen = (server: http.Server) => new Promise<string>(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)))
let base = ''
let engine: http.Server
before(async () => {
  process.env.TWOCOLUMN_ENGINE_NO_LISTEN = '1'
  process.env.OLLAMA_URL = await listen(ollama)
  engine = (await import('../../engine/server.mts')).server
  base = await listen(engine)
})
after(() => { engine.close(); ollama.close() })

const translate = (body: object) => fetch(`${base}/api/translate`, { method: 'POST', body: JSON.stringify({ source: 'en', target: 'kr', mode: 'quality', ...body }) })
const glossary = [{ source: 'Buyer', target: '구매자' }, { source: 'Supplier', target: '공급자' }]

test('only the wordings a request uses reach the model, and an echoed list is removed', async () => {
  const one = await translate({ texts: ['The Buyer pays.'], glossary })
  assert.deepEqual((await one.json() as { translations: string[] }).translations, ['구매자는 지급한다.'])
  assert.match(seen.at(-1)!.user, /Buyer = 구매자/)
  assert.doesNotMatch(seen.at(-1)!.user, /Supplier = /)
  assert.match(seen.at(-1)!.system, /glossary-data/)
  const two = await translate({ texts: ['The Buyer pays.', 'The Supplier delivers.'], glossary })
  assert.deepEqual((await two.json() as { translations: string[] }).translations, ['구매자는 지급한다.', '공급자는 인도한다.'])
})

test('without a list the request is as before, and a malformed list is refused', async () => {
  await translate({ texts: ['The Buyer pays.'] })
  assert.equal(seen.at(-1)!.user, 'The Buyer pays.')
  assert.doesNotMatch(seen.at(-1)!.system, /glossary-data/)
  assert.equal((await translate({ texts: ['The Buyer pays.'], glossary: 'Buyer' })).status, 400)
})
