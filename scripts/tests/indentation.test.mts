import assert from 'node:assert/strict'
import test from 'node:test'
import { extractDocxBlocks, type SourceBlock } from '../../src/document-extract.ts'
import { paragraphIndentation, paragraphIndentCss } from '../../src/indentation.ts'
import { newRecoveryRecord } from '../../src/review-storage.ts'
import { cloneBlocks } from '../../src/review-model.ts'

const pair = { source: 'en', target: 'kr' } as const
const source: SourceBlock[] = [
  { kind: 'paragraph', text: 'Payment after delivery.', marker: '(a)', indent: 2, paragraphIndent: { left: 700, right: 80, hanging: 200 } },
  { kind: 'paragraph', text: 'Final paragraph.', paragraphIndent: { left: 300, firstLine: 140 } },
  { kind: 'table', rows: [['USD 12500', '30 days']] },
]
const target: SourceBlock[] = [{ kind: 'paragraph', text: '인도 후 지급.' }, { kind: 'paragraph', text: '마지막 문단.' }, { kind: 'table', rows: [['USD 12500', '30일']] }]

test('DOCX import keeps exact direct offsets rather than rounding them to outline depth', () => {
  const blocks = extractDocxBlocks('<w:document><w:body><w:p><w:pPr><w:ind w:start="700" w:end="80" w:hanging="200"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p></w:body></w:document>')
  assert.ok(blocks[0].kind === 'paragraph')
  assert.deepEqual(blocks[0].paragraphIndent, { left: 700, right: 80, hanging: 200 })
})

test('shared resolver caps direct formatting; flat mode never mutates source', () => {
  const before = structuredClone(source)
  assert.deepEqual(paragraphIndentation(source[0]), { left: 360, right: 80, hanging: 180 })
  assert.deepEqual(paragraphIndentation({ kind: 'paragraph', text: '• Nested', indent: 2 }), { left: 360, hanging: 180 })
  assert.equal(paragraphIndentation(source[0], 'none'), undefined)
  assert.equal(paragraphIndentCss(source[0]), 'margin-left:18pt;margin-right:4pt;text-indent:-9pt;')
  assert.equal(paragraphIndentCss(source[0], 'none'), '')
  assert.deepEqual(source, before)
})

test('review recovery retains indentation choice with a compatible default', () => {
  const input = { fileName: 'review.docx', outputBase: 'review', pair, sourceBlocks: source, draftBlocks: target, originalDraftBlocks: target, reviewed: [] }
  assert.equal(newRecoveryRecord({ ...input, indentation: 'none' }).indentation, 'none')
  assert.equal(newRecoveryRecord(input).indentation, 'original')
  const cloned = cloneBlocks(source)
  assert.ok(cloned[0].kind === 'paragraph')
  cloned[0].paragraphIndent!.left = 0
  assert.ok(source[0].kind === 'paragraph')
  assert.equal(source[0].paragraphIndent!.left, 700)
})

test('explicit zero overrides inferred bullets; invalid direct offsets are ignored', () => {
  const doc = '<w:document><w:body><w:p><w:pPr><w:ind w:left="0" w:firstLine="120" w:hanging="80"/></w:pPr><w:r><w:t>• Item</w:t></w:r></w:p><w:p><w:pPr><w:ind w:left="999999999999999999" w:hanging="-20"/></w:pPr><w:r><w:t>Text</w:t></w:r></w:p></w:body></w:document>'
  const blocks = extractDocxBlocks(doc)
  assert.deepEqual(paragraphIndentation(blocks[0]), { left: 0, hanging: 0 })
  assert.ok(blocks[1].kind === 'paragraph')
  assert.equal(blocks[1].paragraphIndent, undefined)
})
