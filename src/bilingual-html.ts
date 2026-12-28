/**
 * Example HTML twin of the two-column bilingual document.
 * The hosted app uses its own format.
 */
import { LANGS, type Lang, type LangPair } from './langs'
import type { Run, SourceBlock } from './document-extract'
import type { IndentationMode } from './indentation'

const COL_SOURCE_PCT = 49
const COL_SPACER_PCT = 2
const COL_TARGET_PCT = 49

/** Rows whose BOTH sides stay under this many characters are kept whole on one
 * page (`break-inside: avoid`), mirroring the DOCX builder's rule. */
const MAX_KEEP_WHOLE_CHARS = 1200

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function columnCss(lang: Lang): string {
  const { font, sizeHalfPoints } = LANGS[lang].docx
  const rem = (sizeHalfPoints / 22).toFixed(3)
  return `font-family: ${font}, serif; font-size: ${rem}rem;`
}

/** One side's text length — the rough size measure for row pagination. */
function sideChars(text: string, runs?: Run[]): number {
  return runs && runs.length ? runs.reduce((n, r) => n + r.text.length, 0) : text.length
}

function gridChars(rows: string[][]): number {
  return rows.reduce((n, row) => n + row.reduce((m, c) => m + c.length, 0), 0)
}

function nestedTable(rows: string[][]): string {
  const trs = rows
    .map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
    .join('')
  return `<table class="grid">${trs}</table>`
}

function cellContent(block: SourceBlock | undefined): string {
  if (!block) return ''
  if (block.kind === 'table') return nestedTable(block.rows)
  return esc(block.text)
}

function rowClass(block: SourceBlock | undefined, translation: SourceBlock | undefined): string {
  const side = (b: SourceBlock | undefined): number => {
    if (!b) return 0
    return b.kind === 'paragraph' ? sideChars(b.text, b.runs) : gridChars(b.rows)
  }
  const classes: string[] = []
  if (Math.max(side(block), side(translation)) <= MAX_KEEP_WHOLE_CHARS) classes.push('keep')
  if (block?.kind === 'paragraph' && block.keepNext) classes.push('keep-with-next')
  return classes.length ? ` class="${classes.join(' ')}"` : ''
}

// `_indentation` is accepted for call compatibility; this format ignores it.
export function buildBilingualHtml(blocks: SourceBlock[], pair: LangPair, translations?: SourceBlock[], _indentation: IndentationMode = 'original'): string {
  const rows = blocks
    .map((b, i) => {
      const t = translations?.[i]
      const tgt = t && t.kind === b.kind ? t : undefined
      return `<tr${rowClass(b, tgt)}><td class="src">${cellContent(b)}</td><td class="gap"></td><td class="tgt">${cellContent(tgt)}</td></tr>`
    })
    .join('\n')

  const title = `${LANGS[pair.source].label} → ${LANGS[pair.target].label}`

  return `<!doctype html>
<html lang="${pair.target}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 24px; background: #fff; color: #111; }
  @media (prefers-color-scheme: dark) { body { background: #1a1a1a; color: #e8e8e8; } }
  table.bilingual { width: 100%; max-width: 900px; margin: 0 auto; border-collapse: collapse; table-layout: fixed; }
  table.bilingual > tbody > tr > td { vertical-align: top; padding: 4px 8px; text-align: justify; line-height: 1.5; }
  td.src { width: ${COL_SOURCE_PCT}%; ${columnCss(pair.source)} }
  td.gap { width: ${COL_SPACER_PCT}%; }
  td.tgt { width: ${COL_TARGET_PCT}%; ${columnCss(pair.target)} }
  table.grid { width: 100%; border-collapse: collapse; margin: 4px 0; }
  table.grid td { border: 0.5px solid #808080; padding: 2px 4px; }
  /* Print: A4 page, and row pagination that mirrors the DOCX export — a small
     row stays whole on one page, and a heading row stays with the next. */
  @media print {
    body { padding: 0; }
    @page { size: A4; margin: 2cm; }
    table.bilingual > tbody > tr.keep { break-inside: avoid; }
    table.bilingual > tbody > tr.keep-with-next { break-inside: avoid; break-after: avoid; }
    table.bilingual { max-width: none; }
  }
</style>
</head>
<body>
<table class="bilingual"><tbody>
${rows}
</tbody></table>
</body>
</html>
`
}