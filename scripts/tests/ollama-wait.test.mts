import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

process.env.TWOCOLUMN_MODEL_WAIT_MS = '4000'
process.env.TWOCOLUMN_ENGINE_NO_LISTEN = '1'
const { chat, OllamaError } = await import('../../engine/ollama.mts')

let answer: (res: http.ServerResponse) => void = () => {}
const sentAway: string[] = []
const server = http.createServer(async (req, res) => {
  if (req.url !== '/api/generate') return answer(res)
  const { model, keep_alive } = JSON.parse(Buffer.concat(await Array.fromAsync(req)).toString())
  if (keep_alive === 0) sentAway.push(model)
  res.end('{"done":true}')
})
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
process.env.OLLAMA_URL = url
const { server: engine } = await import('../../engine/server.mts')
after(() => { engine.close(); server.closeAllConnections(); server.close() })
const part = (content: string, done = false) => `${JSON.stringify({ message: { content }, done })}\n`
const status = (code: number, error: string) => (res: http.ServerResponse) => res.writeHead(code).end(JSON.stringify({ error }))
const later = (ms: number, act: () => void) => { setTimeout(act, ms) }

test('waiting for the model does not use up the time for writing', async () => {
  answer = (res) => later(1500, () => { res.write(part('회의는 ')); later(20, () => res.end(part('화요일이다.', true))) })
  assert.equal(await chat(url, {}, 1000), '회의는 화요일이다.')
})

test('a character split between two packets is read whole', async () => {
  const bytes = Buffer.from(part('승강장', true))
  answer = (res) => { res.write(bytes.subarray(0, 25)); later(20, () => res.end(bytes.subarray(25))) }
  assert.equal(await chat(url, {}, 1000), '승강장')
})

test('a model that never starts, or never stops, is given up', async () => {
  answer = () => {}
  await assert.rejects(chat(url, {}, 1000), /did not start/)
  answer = (res) => { res.write(part('a')) }
  const start = Date.now()
  await assert.rejects(chat(url, {}, 1000), { name: 'AbortError' })
  assert.ok(Date.now() - start < 3500)
})

test('an answer cut off halfway is an error, not a short translation', async () => {
  answer = (res) => { res.end(part('The Buyer shall')) }
  await assert.rejects(chat(url, {}, 1000), OllamaError)
  answer = (res) => { res.end(`${JSON.stringify({ error: 'out of memory' })}\n`) }
  await assert.rejects(chat(url, {}, 1000), /out of memory/)
})

test('pressing Stop ends the work, not only the waiting', async () => {
  await new Promise<void>((done) => engine.listen(0, '127.0.0.1', done))
  let asked = 0
  let dropped = false
  answer = (res) => { asked++; res.write(part('구매')); res.on('close', () => { dropped = !res.writableEnded }) }
  const stop = new AbortController()
  const texts = Array.from({ length: 8 }, (_, i) => `The Buyer pays part ${i + 1}.`)
  const request = fetch(`http://127.0.0.1:${(engine.address() as AddressInfo).port}/api/translate`, { method: 'POST', signal: stop.signal, body: JSON.stringify({ texts, source: 'en', target: 'kr', mode: 'light' }) })
  later(500, () => stop.abort())
  await assert.rejects(request, { name: 'AbortError' })
  await new Promise((done) => setTimeout(done, 500))
  assert.deepEqual({ asked, dropped }, { asked: 1, dropped: true })
})

test('a model that gets no turn is reported as busy, not as missing', async () => {
  answer = () => {}
  const post = (path: string, body: object) => fetch(`http://127.0.0.1:${(engine.address() as AddressInfo).port}${path}`, { method: 'POST', body: JSON.stringify({ source: 'en', target: 'kr', ...body }) })
  const [translated, checked] = await Promise.all([
    post('/api/translate', { texts: ['The Buyer pays.'], mode: 'light' }),
    post('/api/check', { text: 'The Buyer pays.', translation: '구매자는 지급한다.' }),
  ])
  for (const res of [translated, checked]) {
    assert.equal(res.status, 503)
    assert.equal(((await res.json()) as { error: { code: string } }).error.code, 'local_engine_busy')
  }
})

const post = async (path: string, body: object) => {
  const res = await fetch(`http://127.0.0.1:${(engine.address() as AddressInfo).port}${path}`, { method: 'POST', body: JSON.stringify({ source: 'en', target: 'kr', ...body }) })
  return { status: res.status, body: await res.json() as { error?: { code: string; message: string }; differences?: unknown; dismissed?: unknown; translations?: unknown } }
}
const row = { text: 'The Buyer pays.', translation: '구매자는 지급한다.' }

test('a full queue is busy, and a model that is not there is named', async () => {
  for (const [code, said, expected] of [[503, 'server busy, please try again', 'local_engine_busy'], [404, 'model not found', 'local_model_missing']] as const) {
    answer = status(code, said)
    for (const reply of [await post('/api/translate', { texts: ['The Buyer pays.'] }), await post('/api/check', row)]) {
      assert.equal(reply.status, 503)
      assert.equal(reply.body.error!.code, expected)
    }
  }
  assert.match((await post('/api/translate', { texts: ['The Buyer pays.'] })).body.error!.message, /twocolumn-mt/)
  assert.match((await post('/api/check', row)).body.error!.message, /gemma4:12b/)
})

test('an answer that reached its length limit is refused', async () => {
  answer = (res) => { res.end(`${JSON.stringify({ message: { content: '구매자는 지급하고 공급자는' }, done: true, done_reason: 'length' })}\n`) }
  assert.equal((await post('/api/translate', { texts: ['The Buyer pays and the Supplier shall deliver.'] })).body.error!.code, 'local_fidelity_failed')
  assert.equal((await post('/api/check', row)).body.differences, null)
})

test('one app request has one waiting time, however many answers it needs', async () => {
  let asked = 0
  // The first answer comes late and does not fit, so the engine asks again for each row; those never start.
  answer = (res) => { if (asked++ === 0) later(2500, () => res.end(part('[1] 구매자', true))) }
  const start = Date.now()
  assert.equal((await post('/api/translate', { texts: ['The Buyer pays.', 'The Supplier delivers.'] })).body.error!.code, 'local_engine_busy')
  assert.ok(Date.now() - start < 6000, `${Date.now() - start} ms`)
})

test('a question about a mark that fails leaves the finished reading and the mark', async () => {
  let asked = 0
  // The reading is two questions: the reader's own translation, then the comparison.
  answer = (res) => (asked++ < 2 ? res.end(part('{"differences":[]}', true)) : status(500, 'out of memory')(res))
  assert.deepEqual(await post('/api/check', { ...row, marks: ['Missing number 1'] }), { status: 200, body: { differences: [] } })
})

test('changing models sends away the one this engine used before', async () => {
  answer = (res) => { res.end(part('{"differences":[]}', true)) }
  await post('/api/check', row)
  sentAway.length = 0
  await post('/api/check', row)
  assert.deepEqual(sentAway, [])
  answer = (res) => { res.end(part('구매자가 지급한다.', true)) }
  await post('/api/translate', { texts: ['The Buyer pays.'] })
  assert.deepEqual(sentAway, ['gemma4:12b'])
  answer = (res) => { res.end(part('{"differences":[]}', true)) }
  await post('/api/check', row)
  assert.deepEqual(sentAway, ['gemma4:12b', 'twocolumn-mt'])
})

test('a draft with a word left in English is written once more', async () => {
  const say = (...drafts: string[]) => { let n = 0; answer = (res) => { res.end(part(drafts[Math.min(n++, drafts.length - 1)]!, true)) }; return () => n }
  const texts = ['The Lessee leaves the premises.']
  let asked = say('임차인은 premises 를 떠난다.', '임차인은 건물을 떠난다.')
  assert.deepEqual((await post('/api/translate', { texts })).body.translations, ['임차인은 건물을 떠난다.'])
  assert.equal(asked(), 2)
  asked = say('임차인은 premises 를 떠난다.')
  assert.deepEqual((await post('/api/translate', { texts })).body.translations, ['임차인은 premises 를 떠난다.'])
  assert.equal(asked(), 2)
  asked = say('임차인은 건물을 떠난다.')
  await post('/api/translate', { texts })
  assert.equal(asked(), 1)
})
