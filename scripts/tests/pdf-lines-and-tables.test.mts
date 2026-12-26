import assert from 'node:assert/strict'
import test from 'node:test'
import { joinLinesIntoParagraphs, type PdfLine } from '../../src/pdf-paragraphs.ts'
import { blocksFromPdfPages, blocksFromPdfItems, lettersUnreadable } from '../../src/pdf.ts'

/** Evenly spaced lines from x = 60; `ends` gives each right edge. */
const lines = (rows: [string, number][]): PdfLine[] => rows.map(([text, xEnd], i) => ({ text, y: 700 - i * 14, height: 11, x: 60, xEnd }))
const long = 'The Supplier shall deliver the goods to the Buyer at the address given in the order'

test('a line that stops with room left ends its paragraph', () => {
  assert.deepEqual(joinLinesIntoParagraphs(lines([
    ['Supply Agreement', 160], [long, 520], [long, 525], ['and pay', 100], ['Article 1 (Purpose)', 165], [long, 522], ['without delay', 130], ['Name: Kim', 110], ['Date: today', 118],
  ])), ['Supply Agreement', `${long} ${long} and pay`, 'Article 1 (Purpose)', `${long} without delay`, 'Name: Kim', 'Date: today'])
})

test('without lines that reach a margin, short lines are joined as before', () => {
  assert.deepEqual(joinLinesIntoParagraphs(lines([['The Buyer pays the', 160], ['price within ten', 150], ['days of delivery.', 155]])), ['The Buyer pays the price within ten days of delivery.'])
})

test('Japanese lines join without a space, Korean ones where a word was cut', () => {
  const joined = (...texts: string[]) => joinLinesIntoParagraphs(texts.map((text, i) => ({ text, y: 700 - i * 14, height: 11 })))
  assert.deepEqual(joined('供給者は機器を引き', '渡さなければならない。'), ['供給者は機器を引き渡さなければならない。'])
  assert.deepEqual(joined('처리량이 떨어지는 하자', '를 말한다.'), ['처리량이 떨어지는 하자를 말한다.'])
  assert.deepEqual(joined('구매자는 시정하지 않은 경우 시', '정하지 못한 날부터 장비를', '반환한다.'), ['구매자는 시정하지 않은 경우 시정하지 못한 날부터 장비를 반환한다.'])
})

const item = (text: string, x: number, y: number, width: number) => ({ text, x, y, width, height: 11, hasEOL: false })

test('cells that PDF.js returns as one run are cut at the columns', () => {
  const rows = [
    [item('품목', 64, 252, 26), item('수량 단가(원)', 179, 252, 84), item('비고', 303, 252, 26)],
    [item('자동분류기 SX-40 4', 64, 230, 123), item('105,000,000 설치비 포함', 212, 230, 160)],
    [item('예비 벨트', 64, 207, 55), item('12', 179, 207, 14), item('2,500,000', 212, 207, 68), item('설치비 불포함', 303, 207, 80)],
    [item('교육', 64, 184, 26), item('3일', 179, 184, 20), item('10,000,000', 212, 184, 75), item('부담 없음', 303, 184, 55)],
  ]
  assert.deepEqual(blocksFromPdfItems(rows.flat()), [{ kind: 'table', rows: [
    ['품목', '수량', '단가(원)', '비고'], ['자동분류기 SX-40', '4', '105,000,000', '설치비 포함'], ['예비 벨트', '12', '2,500,000', '설치비 불포함'], ['교육', '3일', '10,000,000', '부담 없음'],
  ] }])
})

test('the second line of a wrapped cell stays in its cell', () => {
  const row = (y: number, ...cells: string[]) => cells.map((text, i) => item(text, 78 + i * 120, y, 60))
  assert.deepEqual(blocksFromPdfItems([...row(200, 'Item', 'Quantity'), ...row(186, 'Automatic sorting', '4'), item('machine SX-40', 78, 173, 66), ...row(160, 'Belt', '12'), ...row(146, 'Training', '3')]),
    [{ kind: 'table', rows: [['Item', 'Quantity'], ['Automatic sorting machine SX-40', '4'], ['Belt', '12'], ['Training', '3']] }])
})

test('a PDF whose letters all come out the same is refused', () => {
  assert.equal(lettersUnreadable([{ kind: 'paragraph', text: '설설 설설설 '.repeat(30) }]), true)
  assert.equal(lettersUnreadable([{ kind: 'paragraph', text: `${long}. `.repeat(3) }]), false)
})

const at = (text: string, x: number, y: number, width: number, height = 11) => ({ text, x, y, width, height, hasEOL: false })
const tableRow = (y: number, ...texts: string[]) => texts.flatMap((text, i) => {
  const x = [78, 190, 303][i]!
  const next = [190, 303, 303][i]!
  // A wide space fills the gap, as LibreOffice writes it.
  return [at(text, x, y, text.length * 4.5), ...(i < 2 ? [at(' ', x + text.length * 4.5, y, next - x - text.length * 4.5, 0)] : [])]
})

test('a table cut by a page end is one table, with the note after it', () => {
  const blocks = blocksFromPdfPages([
    [at('Annex 1. Prices', 202, 160, 90, 14), at('1', 292, 164, 3, 6), ...tableRow(147, 'Item', 'Quantity', 'Price'), ...tableRow(134, 'Sorting', '4', '105,000,000'), at('machine', 78, 122, 40),
      at('1', 72, 91, 3, 6), at('Prices do not include tax.', 75, 87, 110)],
    [...tableRow(760, 'Item', 'Quantity', 'Price'), ...tableRow(747, 'Spare belt', '12', '2,500,000'), at('Supplier: Hanbit', 72, 700, 80), at('Date: March 2', 72, 688, 70)],
  ])
  assert.deepEqual(blocks.map((block) => block.kind === 'table' ? block.rows : block.text), [
    'Annex 1. Prices¹',
    [['Item', 'Quantity', 'Price'], ['Sorting machine', '4', '105,000,000'], ['Spare belt', '12', '2,500,000']],
    '1 Prices do not include tax.',
    'Supplier: Hanbit',
    'Date: March 2',
  ])
})

test('two pages of ordinary text do not become a table', () => {
  const blocks = blocksFromPdfPages([
    [at('The Buyer shall pay the price', 72, 100, 140), at('within 14 days.', 72, 88, 70)],
    [at('Left column', 72, 760, 50), at('Right column', 300, 760, 55), at('The Supplier shall deliver.', 72, 748, 120)],
  ])
  assert.ok(blocks.every((block) => block.kind === 'paragraph'))
})

test('a title in larger type stays apart from the first sentence', () => {
  assert.deepEqual(joinLinesIntoParagraphs([
    { text: 'Supply Agreement', y: 757, height: 14, x: 200, xEnd: 390 },
    { text: 'Hanbit Co., Ltd. and Bukseong Co., Ltd. enter into', y: 744, height: 11, x: 72, xEnd: 517 },
    { text: 'this Agreement as follows.', y: 732, height: 11, x: 72, xEnd: 200 },
  ]), ['Supply Agreement', 'Hanbit Co., Ltd. and Bukseong Co., Ltd. enter into this Agreement as follows.'])
})
