import assert from 'node:assert/strict'
import test from 'node:test'
import { segmentByScript } from '../../src/langs.ts'

const kinds = (s: string): string[] => segmentByScript(s).map((x) => (x.cjk ? 'C' : 'L') + ':' + x.text)

test('segmentByScript splits by script; whitespace attaches to its run', () => {
  assert.deepEqual(kinds('제1조'), ['C:제', 'L:1', 'C:조'])
  assert.deepEqual(kinds('2026년'), ['L:2026', 'C:년'])
  assert.deepEqual(kinds('Hello'), ['L:Hello'])
  assert.deepEqual(kinds('안녕 하세요'), ['C:안녕 하세요']) // space attaches → one CJK run
  assert.deepEqual(kinds('カナ123'), ['C:カナ', 'L:123']) // kana counts as CJK (Japanese)
})
