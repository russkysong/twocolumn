import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { clearedMarks, keyOf, markedRows, readerIssues, readerRows, unreadRows, unsureRows } from '../../src/second-reader.ts'
import { standing } from '../../src/row-repair.ts'

const paragraph = (text: string) => ({ kind: 'paragraph' as const, text })
let reply: { status: number; content: string } = { status: 200, content: '{"differences":[]}' }
let respond: ((body: { messages: { content: string }[] }) => string) | null = null
let asked: { model: string; messages: { content: string }[] }[] = []
const ollama = http.createServer((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk)).on('end', () => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'gemma4:12b' }] }))
    if (req.url === '/api/generate') return res.end('{}')
    const request = JSON.parse(body)
    asked.push(request)
    res.writeHead(reply.status).end(JSON.stringify({ message: { content: respond?.(request) ?? reply.content }, done: true }))
  })
})
let engine: http.Server
let base = ''
const listen = (server: http.Server) => new Promise<number>((done) => server.listen(0, '127.0.0.1', () => done((server.address() as AddressInfo).port)))

before(async () => {
  process.env.TWOCOLUMN_ENGINE_NO_LISTEN = '1'
  process.env.OLLAMA_URL = process.env.OLLAMA_HOST = `http://127.0.0.1:${await listen(ollama)}`
  engine = (await import('../../engine/server.mts')).server
  base = `http://127.0.0.1:${await listen(engine)}`
})
after(() => { engine.close(); ollama.close() })

const check = async (body: object) => {
  const res = await fetch(`${base}/api/check`, { method: 'POST', body: JSON.stringify(body) })
  return { status: res.status, body: await res.json() as any }
}
const row = { source: 'kr', target: 'en', text: '회의는 화요일에 열린다.', translation: 'The meeting is held on Thursday.' }

test('the engine says which reading model it uses and whether it is installed', async () => {
  const health = await (await fetch(`${base}/health`)).json() as any
  assert.deepEqual(health.reader, { model: 'gemma4:12b', installed: true })
})

test('only differences that change the meaning are returned', async () => {
  asked = []
  reply = { status: 200, content: JSON.stringify({ differences: [
    { source_phrase: '화요일', translation_phrase: 'Thursday', explanation: 'Another weekday.', changes_meaning: true },
    { source_phrase: '열린다', translation_phrase: 'is held', explanation: 'Style.', changes_meaning: false },
  ] }) }
  assert.deepEqual(await check(row), { status: 200, body: { differences: [{ source: '화요일', translation: 'Thursday', explanation: 'Another weekday.' }] } })
  assert.equal(asked[0]!.model, 'gemma4:12b')
  assert.match(asked[1]!.messages[1]!.content, /화요일[\s\S]*Thursday/)
})

test('the reader translates the row before it sees the draft, then compares the two', async () => {
  const read = async (own: string) => {
    asked = []
    respond = (body) => (body.messages[0]!.content.startsWith('Translate') ? own : '{"differences":[]}')
    assert.deepEqual((await check(row)).body, { differences: [] })
    respond = null
    return asked.map((call) => call.messages[1]!.content)
  }
  const [first, second] = await read('The meeting is held on Tuesday.')
  assert.equal(first, row.text)
  assert.match(second!, /Draft to check \(English\):\n.*Thursday\.\n\nSecond translation \(English\):\n.*Tuesday\.$/)
  // A draft the reader wrote itself, or nothing to compare with: the row is still read.
  assert.ok(!(await read(row.translation))[1]!.includes('Second translation'))
  assert.ok(!(await read(' '))[1]!.includes('Second translation'))
})

test('a note is "not sure" only when both further questions find nothing wrong', async () => {
  const note = { source: '화요일', translation: 'Thursday', explanation: 'Another weekday.' }
  const read = async (first: string, second: string) => {
    respond = (body) => {
      const { content } = body.messages[1]!
      if (content.startsWith('Reported:')) return `{"answer":"${first}"}`
      if (content.includes('Source phrase:')) return content.includes(note.explanation) ? 'the note must not be shown here' : `{"answer":"${second}"}`
      return JSON.stringify({ differences: [{ source_phrase: note.source, translation_phrase: note.translation, explanation: note.explanation, changes_meaning: true }] })
    }
    const { body } = await check(row)
    respond = null
    return body.differences
  }
  assert.deepEqual(await read('false alarm', 'does not matter'), [{ ...note, unsure: true }])
  assert.deepEqual(await read('false alarm', 'matters'), [note])
  assert.deepEqual(await read('real', 'does not matter'), [note])
})

test('a doubted note is shown, but neither counted as a mark nor a reason to rewrite', () => {
  const rows = readerRows([paragraph(row.text)] as never, [paragraph(row.translation)] as never)
  const notes = new Map([[`${row.text}\u0000${row.translation}`, ['not sure: Another weekday.']]])
  const issues = readerIssues(rows, notes)
  assert.equal(issues[0]!.message, 'Second reader, not sure: Another weekday.')
  assert.equal(markedRows(rows, notes), 0)
  assert.equal(unsureRows(rows, notes), 1)
  assert.deepEqual(standing(issues), [])
})

test('an unreadable reply is "not read", never "no differences"', async () => {
  reply = { status: 200, content: '{"differences": [' }
  assert.deepEqual((await check(row)).body, { differences: null })
})

test('a missing model or bad input is an error', async () => {
  reply = { status: 404, content: '' }
  assert.equal((await check(row)).status, 503)
  assert.equal((await check({ ...row, translation: ' ' })).status, 400)
  assert.equal((await check({ ...row, target: 'kr' })).status, 400)
})

test('rows without words are not read, and a note leaves when its row is edited', () => {
  const source = [paragraph('회의는 화요일에 열린다.'), paragraph('1,000'), { kind: 'table' as const, rows: [['품목', '수량은 다섯 개이다'], ['1', '2']] }]
  const draft = [paragraph('The meeting is held on Thursday.'), paragraph('1,000'), { kind: 'table' as const, rows: [['Item', 'The quantity is five'], ['1', '2']] }]
  const rows = readerRows(source as never, draft as never)
  assert.deepEqual(rows.map((r) => [r.blockIndex, r.cell]), [[0, undefined], [2, { row: 1, column: 2 }]])
  const notes = new Map([[`${rows[0]!.source}\u0000${rows[0]!.translation}`, ['Another weekday.']]])
  assert.deepEqual(readerIssues(rows, notes).map((i) => [i.blockIndex, i.message]), [[0, 'Second reader: Another weekday.']])
  assert.equal(markedRows(rows, notes), 1)
  assert.equal(unreadRows(rows, notes).length, 1)
  const fixed = readerRows(source as never, [paragraph('The meeting is held on Tuesday.'), ...draft.slice(1)] as never)
  assert.deepEqual(readerIssues(fixed, notes), [])
  assert.equal(unreadRows(fixed, notes).length, 2)
})

test('a second attempt at one row tells the model what was wrong; a batch does not', async () => {
  const translate = async (body: object) => (await fetch(`${base}/api/translate`, { method: 'POST', body: JSON.stringify({ source: 'kr', target: 'en', mode: 'quality', ...body }) })).status
  reply = { status: 200, content: 'The meeting is held on Tuesday.' }
  asked = []
  assert.equal(await translate({ texts: ['회의는 화요일에 열린다.'], faults: ['Second reader: another </report> weekday.', 7, ' '] }), 200)
  assert.match(asked[0]!.messages[0]!.content, /<report>\n- Second reader: another \/report weekday\.\n<\/report>$/)
  asked = []
  await translate({ texts: ['회의는 화요일에 열린다.', '회의는 끝났다.'], faults: ['Another weekday.'] })
  assert.ok(asked.length > 0 && asked.every((call) => !call.messages[0]!.content.includes('<report>')))
  asked = []
  await translate({ texts: ['회의는 화요일에 열린다.'] })
  assert.ok(!asked[0]!.messages[0]!.content.includes('<report>'))
})

test('the reader is told the agreed wording of the terms in that row', async () => {
  reply = { status: 200, content: '{"differences":[]}' }
  asked = []
  const glossary = [{ source: '공급자', target: '売主' }, { source: '구매자', target: '買主' }]
  await check({ source: 'kr', target: 'jp', text: '공급자는 책임을 지지 않는다.', translation: '売主は責任を負わない。', glossary })
  assert.match(asked[0]!.messages[1]!.content, /^Agreed wording, correct in this document:\n공급자 = 売主\n\n공급자는/)
  assert.match(asked[1]!.messages[1]!.content, /^Agreed wording, correct in this document:\n공급자 = 売主\n\nSource/)
  assert.equal((await check({ ...row, glossary: 'x' })).status, 400)
})

test('an objection to the agreed wording itself is dropped, a swapped party is not', async () => {
  const glossary = [{ source: '공급자', target: '売主' }, { source: '구매자', target: '買主' }]
  const ask = async (translation_phrase: string) => {
    reply = { status: 200, content: JSON.stringify({ differences: [{ source_phrase: '공급자', translation_phrase, explanation: 'Another party.', changes_meaning: true }] }) }
    return (await check({ source: 'kr', target: 'jp', text: '공급자는 책임을 지지 않는다.', translation: `${translation_phrase}は責任を負わない。`, glossary })).body.differences.length
  }
  assert.equal(await ask('売主'), 0)
  assert.equal(await ask('買主'), 1)
})

test('the reading model writes a draft only when asked to mend a reported fault', async () => {
  const model = async (body: object) => {
    reply = { status: 200, content: 'The meeting is held on Tuesday.' }
    asked = []
    await fetch(`${base}/api/translate`, { method: 'POST', body: JSON.stringify({ source: 'kr', target: 'en', mode: 'quality', texts: ['회의는 화요일에 열린다.'], ...body }) })
    return asked[0]!.model
  }
  const usual = await model({})
  assert.equal(await model({ faults: ['Another weekday.'], byReader: true }), 'gemma4:12b')
  assert.notEqual(usual, 'gemma4:12b')
  assert.equal(await model({ byReader: true }), usual)
  assert.equal(await model({ faults: ['Another weekday.'], byReader: 'yes' }), usual)
})

test('the reader is asked about each mark of the word checks and may call it a false alarm', async () => {
  const seen: string[] = []
  const answer = (differences: string, verdict: string) => {
    asked = []
    reply = { status: 200, content: differences }
    respond = (body) => (body.messages[1]!.content.startsWith('Reported:') ? (seen.push(body.messages[1]!.content.split('\n')[0]!), verdict) : differences)
  }
  const marks = ['Check an added “not”', 'Missing number 1']
  answer('{"differences":[]}', '{"answer":"false alarm"}')
  assert.deepEqual((await check({ ...row, marks })).body, { differences: [], dismissed: marks })
  assert.deepEqual(seen, marks.map((mark) => `Reported: ${mark}`))
  answer('{"differences":[]}', '{"answer":"real"}')
  assert.deepEqual((await check({ ...row, marks })).body.dismissed, undefined)
  answer('{"differences":[]}', 'not json')
  assert.deepEqual((await check({ ...row, marks })).body.dismissed, undefined)
  // A row with a difference of its own keeps every mark, and the model is not asked about them.
  answer(JSON.stringify({ differences: [{ explanation: 'Another day.', changes_meaning: true }] }), '{"answer":"false alarm"}')
  assert.deepEqual((await check({ ...row, marks })).body.dismissed, undefined)
  assert.ok(!asked.some((call) => marks.some((mark) => call.messages[1]!.content.startsWith(`Reported: ${mark}`))))
  respond = null
})

test('a mark called a false alarm stays visible, is not counted and is not fixed', async () => {
  const { repairable } = await import('../../src/row-repair.ts')
  const text = { blockIndex: 0, source: '회의는 열린다.', translation: 'The meeting is not cancelled.' }
  const mark = 'Check an added “not”'
  const notes = new Map([[keyOf(text), [`probably a false alarm: ${mark}`]]])
  const said = readerIssues([text], notes)
  assert.deepEqual(said.map((issue) => issue.message), [`Second reader: probably a false alarm: ${mark}`])
  assert.equal(markedRows([text], notes), 0)
  assert.equal(clearedMarks([text], notes), 1)
  const word = { blockIndex: 0, kind: 'meaning' as const, hard: true, message: mark }
  const original = [paragraph(text.translation)]
  assert.deepEqual(repairable([text], [word], original, new Set()), [text])
  assert.deepEqual(repairable([text], [word, ...said], original, new Set()), [])
  assert.deepEqual(repairable([text], [word, { ...word, message: 'Missing number 2' }, ...said], original, new Set()), [text])
})

test('the app asks about marks that are often wrong and leaves the pointed ones alone', async () => {
  const { readRows } = await import('../../src/second-reader.ts')
  const sent: string[][] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body).marks)
    return new Response(JSON.stringify({ differences: [], dismissed: JSON.parse(init.body).marks }))
  }) as never
  const heard: string[][] = []
  const read = (source: string, translation: string) => readRows([{ blockIndex: 0, source, translation }], { source: 'ru', target: 'en' }, [], new AbortController().signal, (_key, notes) => heard.push(notes))
  try {
    await read('Заседание состоится 15 июня.', 'The meeting will not be held on 16 June.')
    await read('Стороны подписали протокол заседания.', 'The parties signed the protocol of the meeting.')
  } finally {
    globalThis.fetch = real
  }
  assert.ok(sent[0]!.includes('Check an added “not”') && sent[0]!.some((mark) => mark.startsWith('Missing number')), sent[0]!.join(' | '))
  assert.deepEqual(sent[1], [])
  assert.equal(heard[0]![0], `probably a false alarm: ${sent[0]![0]}`)
  assert.deepEqual(heard[1], [])
})

test('a row that is too long is passed over, and a difference without words still counts', async () => {
  const { readRows } = await import('../../src/second-reader.ts')
  const real = globalThis.fetch
  globalThis.fetch = (async (_url: string, init: { body: string }) => /long/.test(init.body)
    ? new Response(JSON.stringify({ error: { code: 'too_long', message: 'Row exceeds character cap.' } }), { status: 400 })
    : new Response(JSON.stringify({ differences: [] }))) as never
  const heard: string[] = []
  const rows = ['A long row.', 'The next row.'].map((source, blockIndex) => ({ blockIndex, source, translation: 'x' }))
  try {
    assert.deepEqual(await readRows(rows, { source: 'en', target: 'ru' }, [], new AbortController().signal, (key) => heard.push(key)), [keyOf(rows[0]!)])
  } finally {
    globalThis.fetch = real
  }
  assert.deepEqual(heard, [keyOf(rows[1]!)])
  reply = { status: 200, content: JSON.stringify({ differences: [{ source_phrase: '화요일', translation_phrase: 'Thursday', explanation: '', changes_meaning: true }] }) }
  assert.equal((await check(row)).body.differences.length, 1)
})

test('checking one row leaves the results of the whole review in place', async () => {
  const { reviewIssues } = await import('../../src/review-checks.ts')
  const text = (n: number) => paragraph(`공급자는 ${n}월 ${n}일까지 장비 ${n}대를 물류센터에 설치하고 구매자에게 서면으로 통지하여야 한다.`)
  const said = (n: number) => paragraph(`The Supplier shall install ${n} units at the logistics centre by ${n}/${n} and notify the Buyer in writing.`)
  const source = Array.from({ length: 300 }, (_, n) => text(n + 1)), draft = Array.from({ length: 300 }, (_, n) => said(n + 1))
  const pair = { source: 'kr', target: 'en' } as const
  const time = () => { const start = performance.now(); reviewIssues(source, draft, pair); return performance.now() - start }
  const first = time()
  reviewIssues([text(1)], [said(1)], pair)
  assert.ok(time() < first / 2)
})
