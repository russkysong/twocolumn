import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('pdf.ts requests packed Adobe CMaps (CID Korean/Japanese)', async () => {
  const src = await readFile(new URL('../../src/pdf.ts', import.meta.url), 'utf8')
  assert.match(src, /cMapPacked:\s*true/)
  assert.match(src, /cMapUrl/)
  assert.match(src, /\/cmaps\//)
  assert.match(src, /getOrInsertComputed/)
  assert.match(src, /sumPrecise/)
})

test('the dev server exposes /cmaps for the browser PDF path', async () => {
  const vite = await readFile(new URL('../../vite.config.ts', import.meta.url), 'utf8')
  assert.match(vite, /\/cmaps/)
  assert.match(vite, /pdfjs-dist/)
})
