// Export-fidelity checks: whole-row pagination (cantSplit in the DOCX,
// break-inside: avoid in the HTML), heading keep-with-next carried from the
// source's keepNext/Heading styles, and A4 print rules in the HTML twin.
import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import { buildBilingualDoc } from '../../src/bilingual.ts'
import { buildBilingualHtml } from '../../src/bilingual-html.ts'
import { extractDocxBlocks } from '../../src/document-extract.ts'
import type { SourceBlock } from '../../src/document-extract.ts'

const xmlOf = async (blob: Blob) =>
  (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml')!.async('string')

const pair = { source: 'en', target: 'kr' } as const
const short = 'Article 1. Purpose.'
const long = 'The Buyer shall pay the Seller the total contract price in United States dollars within thirty (30) days after the Effective Date, and the Seller shall issue a commercial invoice for each shipment accordingly.'
const veryLong = `${long} ${long} ${long} ${long} ${long} ${long}`

// One <w:tr>…</w:tr> per row of the outer table, in order.
const rowsOf = (xml: string) => xml.split('<w:tr>').slice(1).map((row) => `<w:tr>${row.split('</w:tr>')[0]}`)

test('.docx: short rows keep the pair whole on one page, long rows may split', async () => {
  const blocks: SourceBlock[] = [
    { kind: 'paragraph', text: short },
    { kind: 'paragraph', text: veryLong },
  ]
  const translations: SourceBlock[] = [
    { kind: 'paragraph', text: '제1조 (목적)' },
    { kind: 'paragraph', text: '매수인은 매도인에게 계약총대를 지급한다.' },
  ]
  const rows = rowsOf(await xmlOf(await buildBilingualDoc(blocks, pair, translations)))
  // The short pair gets cantSplit; the long one stays splittable.
  assert.match(rows[0]!, /<w:cantSplit\/>/, 'short row is kept whole')
  assert.match(rows[1]!, /<w:cantSplit w:val="off"\/>/, 'long row may split')
})

test('.docx: a long translated side makes the row splittable', async () => {
  const blocks: SourceBlock[] = [{ kind: 'paragraph', text: short }]
  const translations: SourceBlock[] = [{ kind: 'paragraph', text: veryLong }]
  const rows = rowsOf(await xmlOf(await buildBilingualDoc(blocks, pair, translations)))
  assert.match(rows[0]!, /<w:cantSplit w:val="off"\/>/)
})

test('.docx: heading rows keep with the next row', async () => {
  const blocks: SourceBlock[] = [
    { kind: 'paragraph', text: 'Article 1. General', keepNext: true },
    { kind: 'paragraph', text: short },
  ]
  const translations: SourceBlock[] = [
    { kind: 'paragraph', text: '제1조 (일반)' },
    { kind: 'paragraph', text: '제1항.' },
  ]
  const rows = rowsOf(await xmlOf(await buildBilingualDoc(blocks, pair, translations)))
  // TableRow keepNext stamps <w:keepNext/> onto every paragraph of the row.
  assert.match(rows[0]!, /<w:keepNext\/>/)
  assert.ok(!rows[1]!.includes('<w:keepNext/>'), 'plain rows do not keep with the next')
})

test('DOCX import: keepNext toggles and Heading styles become keep-with-next', () => {
  const xml = `<?xml version="1.0"?>
<w:document><w:body>
  <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Article 1</w:t></w:r></w:p>
  <w:p><w:pPr><w:keepNext/></w:pPr><w:r><w:t>Stays with the next</w:t></w:r></w:p>
  <w:p><w:r><w:t>Just a paragraph</w:t></w:r></w:p>
</w:body></w:document>`
  const blocks = extractDocxBlocks(xml).filter((b): b is Extract<SourceBlock, { kind: 'paragraph' }> => b.kind === 'paragraph')
  const kept = blocks.filter((b) => b.keepNext === true)
  assert.equal(kept.length, 2)
  assert.deepEqual(kept.map((b) => b.text), ['Article 1', 'Stays with the next'])
})

test('.html: small rows get break-inside avoid and print sets an A4 page', () => {
  const blocks: SourceBlock[] = [{ kind: 'paragraph', text: short }]
  const translations: SourceBlock[] = [{ kind: 'paragraph', text: '제1조 (목적).' }]
  const html = buildBilingualHtml(blocks, pair, translations)
  assert.match(html, /<tr class="keep">/)
  assert.match(html, /@media print/)
  assert.match(html, /tr\.keep \{ break-inside: avoid; \}/)
  assert.match(html, /@page \{ size: A4; margin: 2cm; \}/)
})

test('.html: long rows and headings get the right print classes', () => {
  const blocks: SourceBlock[] = [
    { kind: 'paragraph', text: 'Article 1. General', keepNext: true },
    { kind: 'paragraph', text: `${long} ${long}` },
  ]
  const translations: SourceBlock[] = [
    { kind: 'paragraph', text: '제1조 (일반)' },
    { kind: 'paragraph', text: '제1항.' },
  ]
  const html = buildBilingualHtml(blocks, pair, translations)
  const rows = html.split('<tr').slice(1).map((row) => `<tr${row}`)
  assert.match(rows[0]!, /<tr class="keep keep-with-next">/, 'short heading row')
  // 4×209 chars ≈ 840 < the 1200 keep-whole threshold, so even this is kept;
  // push one row past it by repeating until over.
  const big = `${long} `.repeat(6).trim()
  const html2 = buildBilingualHtml(
    [{ kind: 'paragraph', text: big }],
    pair,
    [{ kind: 'paragraph', text: '제1항.' }],
  )
  assert.match(html2, /<tr><td class="src">/, 'row over the threshold carries no class')
  assert.ok(rows[1]!.startsWith('<tr class="keep">'), '419-char row stays whole')
})