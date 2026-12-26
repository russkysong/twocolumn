import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeTxt, extractDocxBlocks, extractHwpxBlocks, extractTxtBlocks, type SourceBlock } from '../../src/document-extract.ts'
import { extractMdBlocks } from '../../src/md-extract.ts'

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const show = (blocks: SourceBlock[]) => blocks.map(b => b.kind === 'table' ? b.rows : `${b.footnote ? `(${b.footnote}) ` : ''}${b.marker ? `${b.marker} ` : ''}${b.text}`)
const r = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
const docx = (body: string, footnotes?: string, numbering?: string, styles?: string) =>
  show(extractDocxBlocks(`<w:document><w:body>${body}</w:body></w:document>`, footnotes, numbering, undefined, styles))

test('Word: a text box does not cut its paragraph, and its old-version copy is not read twice', () => {
  const box = `<w:txbxContent><w:p>${r('in box')}</w:p></w:txbxContent>`
  const body = `<w:p>${r('before ')}<w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback><w:pict>${box}</w:pict></mc:Fallback></mc:AlternateContent></w:r>${r('after')}</w:p><w:p>${r('next')}</w:p>`
  assert.deepEqual(docx(body), ['before after', 'in box', 'next'])
  assert.deepEqual(docx(`<w:tbl><w:tr><w:tc>${body}</w:tc></w:tr></w:tbl>`), [[['before after\nin box\nnext']]])
})

test('Word: hyphens, moved text and self-closed paragraphs', () => {
  assert.deepEqual(docx(`<w:p>${r('02')}<w:r><w:noBreakHyphen/></w:r>${r('555')}</w:p>`), ['02-555'])
  assert.deepEqual(docx(`<w:p><w:moveFrom w:id="1">${r('gone')}</w:moveFrom>${r('kept')}</w:p>`), ['kept'])
  assert.deepEqual(docx(`<w:p>${r('one')}</w:p><w:p w:rsidR="1"/><w:p>${r('two')}</w:p>`), ['one', '', 'two'])
})

test('Word: footnotes and list numbers inside table cells', () => {
  const notes = '<w:footnotes><w:footnote w:id="1"><w:p><w:r><w:t>first</w:t></w:r></w:p></w:footnote><w:footnote w:id="2"><w:p><w:r><w:t>second</w:t></w:r></w:p></w:footnote></w:footnotes>'
  const ref = (id: number) => `<w:r><w:footnoteReference w:id="${id}"/></w:r>`
  const numbering = '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="1"/></w:num>'
  const item = (text: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="5"/></w:numPr></w:pPr>${r(text)}</w:p>`
  assert.deepEqual(docx(`<w:tbl><w:tr><w:tc><w:p>${r('price')}${ref(1)}</w:p></w:tc><w:tc>${item('a')}</w:tc></w:tr></w:tbl><w:p>${r('end')}${ref(2)}</w:p>${item('b')}`, notes, numbering),
    [[['price', '1. a']], '(1) first', 'end', '(2) second', '2. b'])
})

test('Word: a paragraph style brings its list, also through the style it is based on', () => {
  const numbering = '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="Article %1"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:isLgl/><w:lvlText w:val="%1.%2"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="1"/></w:num>'
  const styles = '<w:style w:type="paragraph" w:styleId="H1"><w:pPr><w:numPr><w:numId w:val="7"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="H2"><w:basedOn w:val="H1"/><w:pPr><w:numPr><w:ilvl w:val="1"/></w:numPr></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Loop"><w:basedOn w:val="Loop"/></w:style>'
  const p = (style: string, text: string, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${r(text)}</w:p>`
  assert.deepEqual(docx(p('H1', 'a') + p('H2', 'b') + p('H1', 'c') + p('H1', 'off', '<w:numPr><w:numId w:val="0"/></w:numPr>') + p('Loop', 'd'), undefined, numbering, styles),
    ['Article I a', '1.1 b', 'Article II c', 'off', 'd'])
})

test('HWPX: text after a footnote and around a table in the same paragraph', () => {
  const t = (text: string) => `<hp:run><hp:t>${text}</hp:t></hp:run>`
  const note = `<hp:run><hp:ctrl><hp:footNote><hp:subList><hp:p>${t('note')}</hp:p></hp:subList></hp:footNote></hp:ctrl></hp:run>`
  const table = `<hp:run><hp:tbl><hp:caption><hp:subList><hp:p>${t('caption')}</hp:p></hp:subList></hp:caption><hp:tr><hp:tc><hp:subList><hp:p>${t('cell')}${note}</hp:p></hp:subList></hp:tc></hp:tr></hp:tbl></hp:run>`
  const read = (body: string) => show(extractHwpxBlocks([`<hs:sec>${body}</hs:sec>`]))
  assert.deepEqual(read(`<hp:p>${t('a ')}${note}${t('b')}</hp:p>`), ['a b', 'note'])
  assert.deepEqual(read(`<hp:p>${t('lead')}${table}${t('tail')}</hp:p><hp:p>${t('next')}</hp:p>`), ['lead', [['cell\nnote']], 'tail', 'caption', 'next'])
})

test('Markdown: list numbers, footnotes, quotes and Korean dates', () => {
  assert.deepEqual(show(extractMdBlocks(bytes('1. one\n2) two\n- dot\n\n> quoted[^1]\n> line\n\n[^1]: note text\n\n2026. 3. 1. 서울'))),
    ['1. one', '2) two', 'dot', 'quoted line', '(1) note text', '2026. 3. 1. 서울'])
})

test('plain text: tables and list items keep their lines', () => {
  assert.deepEqual(show(extractTxtBlocks(bytes('조치 | 기한\n점검 | 5월 8일\n\n1. 첫째\n2. 둘째는\n이어진다\n\nwrapped\nline'))),
    [[['조치', '기한'], ['점검', '5월 8일']], '1. 첫째', '2. 둘째는 이어진다', 'wrapped line'])
})

test('text files from before UTF-8 are read in their own language', () => {
  const cases: [string, string][] = [
    ['공급자는 장비를 인도한다.', 'b0f8b1deC0dab4c220c0e5bAf1b8a620c0ceb5b5c7d1b4d92e'],
    ['会議は午後に開始された。', '89ef8b6382cd8cdf8ce382c98a4a8e6e82b382ea82bd8142'],
    ['会議は午後に開始された。', 'b2f1b5c4a4cfb8e1b8e5a4cbb3abbbcfa4b5a4eca4bfa1a3'],
    ['Стороны заключили договор.', 'd1f2eef0eeedfb20e7e0eaebfef7e8ebe820e4eee3eee2eef02e'],
    ['The “Buyer” pays.', '546865209342757965729420706179732e'],
  ]
  for (const [text, hex] of cases) assert.equal(decodeTxt(new Uint8Array(Buffer.from(hex, 'hex')).buffer as ArrayBuffer), text)
})
