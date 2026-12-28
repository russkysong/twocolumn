import {
  assertExtractParagraphBudget,
  assertHwpxSectionBudget,
  assertImportXmlBudget,
} from './import-limits'
import type { ParagraphIndent } from './indentation'

/** Character-run formatting carried verbatim from the source's `<w:rPr>` so the
 * left (source) column reproduces emphasis. */
export interface Run {
  text: string
  b?: true
  i?: true
  u?: true
  strike?: true
  highlight?: string // named Word highlight, e.g. "yellow"
  color?: string // hex, e.g. "FF0000"
  vert?: 'super' | 'sub'
  link?: string // external hyperlink target (resolved from document.xml.rels)
}

/** Paragraph alignment from `<w:jc>`. `both` = justified in the source. */
export type Align = 'left' | 'center' | 'right' | 'both'

export type SourceBlock =
  | { kind: 'paragraph'; text: string; runs?: Run[]; align?: Align; footnote?: number; marker?: string; indent?: number; paragraphIndent?: ParagraphIndent; keepNext?: true }
  | { kind: 'table'; rows: string[][] }

/** Outline nesting depth (0 = flush). Deeper levels indent further, on both columns. */
export const MAX_OUTLINE_DEPTH = 6
/** DXA per real-indent level when quantizing a source's `w:ind w:left` into a depth. */
const OUTLINE_STEP_DXA = 360

/** Depth inferred from a FLAT paragraph's leading **bullet**, used only when the source
 * carries no real indent (`w:ind`) or list level (`w:numPr`/`ilvl`). Deterministic and
 * identical every run.
 * fixed bullet→level table; assumes the conventional nesting (`•` 1, `o` 2,
 * `▪`/`◦`/`–` 3). A document that nests bullets differently would need relative-order
 * inference — not worth it until one shows up. Numbered/roman/lettered labels are
 * deliberately NOT ranked (e.g. `(c)` is ambiguous letter-vs-roman-100); their depth
 * comes from real indent/list level or defaults to flush. */
export function markerDepth(text: string): number {
  const t = text.replace(/^\s+/, '')
  if (/^[•●◉‣∙]/.test(t)) return 1
  if (/^o(?=\s)/.test(t)) return 2
  if (/^[▪◦▸–-](?=\s)/.test(t)) return 3
  return 0
}

export const MAX_DOCX_GRID_SPAN = 100
export const MAX_DOCX_TABLE_CELLS = 5_000

/** Extract body paragraphs from a .docx's word/document.xml. */
export function extractParagraphs(docXml: string): string[] {
  assertImportXmlBudget(docXml.length)
  const pBlocks = docXml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? []
  const out: string[] = []
  for (const block of pBlocks) {
    const pieces: string[] = []
    for (const token of block.matchAll(DOCX_TEXT_TOKEN_RE)) {
      if (token[1] !== undefined) {
        pieces.push(cleanXmlText(token[1]))
      } else if (/\btab\b/i.test(token[0])) {
        pieces.push('\t')
      } else {
        pieces.push('\n')
      }
    }
    const text = pieces.join('')
    const trimmed = text.trim()
    if (trimmed) out.push(trimmed)
    assertExtractParagraphBudget(out.length)
  }
  return out
}

const XML_ENTITY_RE = /&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g
const CDATA_RE = /<!\[CDATA\[([\s\S]*?)\]\]>/g
const XML_TAG_RE = /<[^>]+>/g
const DOCX_TEXT_TOKEN_RE = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(?:tab|br)\b[^>]*\/?>/g
const HWPX_PARAGRAPH_RE = /<(?:[A-Za-z_][\w.-]*:)?p\b[^>]*>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?p>/g
const HWPX_TEXT_TOKEN_RE =
  /<(?:[A-Za-z_][\w.-]*:)?t\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>|<(?:[A-Za-z_][\w.-]*:)?(?:lineBreak|br)\b[^>]*\/?>|<(?:[A-Za-z_][\w.-]*:)?tab\b[^>]*\/?>/g

/** Move containers that hold their own paragraphs (text boxes, notes) to just
 * after the paragraph they sit in, so that paragraph reads as one piece. */
function liftNested(xml: string, containers: string): string {
  const re = new RegExp(`<(/?)(?:[A-Za-z_][\\w.-]*:)?(?:(p)|${containers})(?=[\\s/>])[^>]*?(/?)>`, 'g')
  if (!new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?(?:${containers})[\\s/>]`).test(xml)) return xml
  const texts: string[][] = [[]]
  const lifted: string[][] = []
  let pos = 0
  for (const tag of xml.matchAll(re)) {
    const [whole, closing, paragraph, selfClosed] = tag
    const end = tag.index + whole.length
    if (selfClosed) continue
    if (paragraph) {
      texts.at(-1)!.push(xml.slice(pos, end))
      if (closing) texts.at(-1)!.push(...(lifted.pop() ?? []))
      else lifted.push([])
    } else if (closing) {
      if (texts.length === 1) continue
      const inner = [...texts.pop()!, xml.slice(pos, tag.index)].join('')
      ;(lifted.at(-1) ?? texts.at(-1)!).push(inner)
    } else {
      texts.at(-1)!.push(xml.slice(pos, tag.index))
      texts.push([])
    }
    pos = end
  }
  if (texts.length !== 1) return xml
  return [...texts[0]!, xml.slice(pos)].join('')
}

function decodeXmlText(text: string): string {
  return text.replace(XML_ENTITY_RE, (entity) => {
    switch (entity) {
      case '&amp;':
        return '&'
      case '&lt;':
        return '<'
      case '&gt;':
        return '>'
      case '&quot;':
        return '"'
      case '&apos;':
        return "'"
      default: {
        const isHex = entity.startsWith('&#x')
        const raw = entity.slice(isHex ? 3 : 2, -1)
        const codePoint = Number.parseInt(raw, isHex ? 16 : 10)
        if (!Number.isFinite(codePoint)) return entity
        try {
          return String.fromCodePoint(codePoint)
        } catch {
          return entity
        }
      }
    }
  })
}

function cleanXmlText(raw: string): string {
  return decodeXmlText(raw.replace(CDATA_RE, '$1').replace(XML_TAG_RE, ''))
}

function hwpxText(xml: string): string {
  const pieces: string[] = []
  for (const token of xml.matchAll(HWPX_TEXT_TOKEN_RE)) {
    if (token[1] !== undefined) {
      pieces.push(cleanXmlText(token[1]))
    } else if (/\btab\b/i.test(token[0])) {
      pieces.push('\t')
    } else {
      pieces.push('\n')
    }
  }
  return pieces.join('').trim()
}

function appendHwpxParagraphs(
  segment: string,
  out: SourceBlock[],
  ctx: { paragraphs: number },
): void {
  for (const block of segment.match(HWPX_PARAGRAPH_RE) ?? []) {
    const trimmed = hwpxText(block)
    if (!trimmed) continue
    out.push({ kind: 'paragraph', text: trimmed })
    ctx.paragraphs += 1
    assertExtractParagraphBudget(ctx.paragraphs)
  }
}

/** Extract body paragraphs from HWPX section XML files. Kept for older callers;
 * new import paths should use `extractHwpxBlocks()` so native tables survive. */
export function extractHwpxParagraphs(sectionXmls: string[]): string[] {
  return extractHwpxBlocks(sectionXmls).flatMap((b) =>
    b.kind === 'paragraph' ? [b.text] : b.rows.flat().filter(Boolean),
  )
}

/** Wrap each extracted string in a paragraph block. Kept for legacy/simple
 * callers; normal DOCX/HWPX/PDF import paths now emit mixed block streams. */
export function paragraphsToBlocks(paragraphs: string[]): SourceBlock[] {
  return paragraphs.map((text) => ({ kind: 'paragraph', text }))
}

const share = (text: string, wanted: RegExp, of: RegExp) => (text.match(wanted)?.length ?? 0) / (text.match(of)?.length || 1)
/** Letters in words cased like Russian. Read from another encoding, capitals land in mid-word. */
const russianShare = (text: string) => (text.match(/(?<!\p{L})(?:[А-ЯЁ]?[а-яё]{2,}|[А-ЯЁ]{3,}|[авикосуяАВИКОСУЯ])(?!\p{L})/gu) ?? [])
  .reduce((n, word) => n + word.length, 0) / (text.match(/[^\p{ASCII}\s]/gu)?.length || 1)
/** The 2,350 syllables of ordinary Korean text; other bytes also decode to a syllable, but a rare one. */
const usualKorean = (bytes: Uint8Array) => {
  let usual = 0
  let high = 0
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i]! < 0x80) continue
    high += 1
    const next = bytes[i + 1] ?? 0
    if (bytes[i]! >= 0xa1 && bytes[i]! <= 0xfd && next >= 0xa1) {
      if (bytes[i]! >= 0xb0 && bytes[i]! <= 0xc8) usual += 1
      else if (bytes[i]! >= 0xa1 && bytes[i]! <= 0xa3) high -= 1 // punctuation says nothing
      i += 1
    }
  }
  return usual / Math.max(1, high)
}

/** Text saved before UTF-8 names no encoding. Each candidate is judged by how much
 * it looks like its own language: Korean syllables, Japanese kana, Cyrillic words. */
function decodeLegacy(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  const read = (label: string) => {
    try { return new TextDecoder(label, { fatal: true }).decode(buf) } catch { return '' }
  }
  const candidates = [{ text: new TextDecoder('euc-kr').decode(buf), score: usualKorean(bytes) }]
  for (const label of ['shift_jis', 'euc-jp']) {
    const text = read(label)
    candidates.push({ text, score: 2.2 * share(text, /[ぁ-んァ-ヶ]/gu, /[^\p{ASCII}]/gu) })
  }
  const russian = read('windows-1251')
  candidates.push({ text: russian, score: russianShare(russian) })
  // A few single high bytes among Latin letters are curly quotes, dashes and accents.
  const pairs = bytes.reduce((n, byte, i) => n + (byte >= 0x80 && (bytes[i + 1] ?? 0) >= 0x80 ? 1 : 0), 0)
  const high = bytes.reduce((n, byte) => n + (byte >= 0x80 ? 1 : 0), 0)
  if (high < bytes.length * 0.3 && pairs < high * 0.2) return new TextDecoder('windows-1252').decode(buf)
  return candidates.reduce((best, next) => next.score > best.score ? next : best).text
}

/** Decode a plain-text buffer: honor a UTF-16 BOM (Windows Notepad "Unicode"),
 * then try strict UTF-8, then the older encodings. Strips a leading BOM and
 * normalizes newlines to `\n`. */
export function decodeTxt(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let text: string
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder('utf-16le').decode(buf)
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) text = new TextDecoder('utf-16be').decode(buf)
  else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf)
    } catch {
      text = decodeLegacy(buf)
    }
  }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
}

/** Extract paragraph blocks from a plain-text file. A file with blank lines
 * splits on them (hard-wrapped lines rejoin into one paragraph); a file
 * without blank lines treats each line as its own paragraph. Oversized
 * blank-line chunks are split so one article cannot become a 20k MT unit. */
export const MAX_TXT_PARAGRAPH_CHARS = 2_000

function splitOversizedTxtParagraph(text: string): string[] {
  if (text.length <= MAX_TXT_PARAGRAPH_CHARS) return [text]
  const out: string[] = []
  let rest = text
  while (rest.length > MAX_TXT_PARAGRAPH_CHARS) {
    const piece = rest.slice(0, MAX_TXT_PARAGRAPH_CHARS)
    const sentenceCut = Math.max(piece.lastIndexOf('. '), piece.lastIndexOf('? '), piece.lastIndexOf('! '))
    const minCut = Math.floor(MAX_TXT_PARAGRAPH_CHARS / 2)
    let cut = sentenceCut
    if (cut < minCut) cut = piece.lastIndexOf(' ')
    if (cut < minCut) cut = MAX_TXT_PARAGRAPH_CHARS - 1
    out.push(rest.slice(0, cut + 1).trim())
    rest = rest.slice(cut + 1).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** Lines cut into the same number of cells by "|" or a tab are a table. */
function txtTable(chunk: string): string[][] | undefined {
  const lines = chunk.split('\n').filter((line) => line.trim())
  if (lines.length < 2) return undefined
  for (const separator of ['|', '\t']) {
    const rows = lines
      .map((line) => line.trim().replace(separator === '|' ? /^\||\|$/g : /$^/, '').split(separator).map((cell) => cell.trim()))
      .filter((cells) => !cells.every((cell) => /^:?-+:?$/.test(cell)))
    if (rows.length >= 2 && rows[0]!.length >= 2 && rows.every((cells) => cells.length === rows[0]!.length)) return rows
  }
  return undefined
}

const TXT_ITEM_RE = /^\s*(?:\d{1,3}[.)．]|\(\d{1,3}\)|[①-⑳]|[가-하][.)]|제\s?\d+\s?조|第\s?\d+\s?条|Article \d+|Статья \d+|[-•*])(?=\s|[(（]|\D)/
/** List items on lines of their own stay apart; other wrapped lines are joined. */
function splitTxtItems(chunk: string): string[] {
  const lines = chunk.split('\n')
  if (lines.filter((line) => TXT_ITEM_RE.test(line)).length < 2) return [chunk]
  const parts: string[] = []
  for (const line of lines) {
    if (!parts.length || TXT_ITEM_RE.test(line)) parts.push(line)
    else parts[parts.length - 1] += `\n${line}`
  }
  return parts
}

export function extractTxtBlocks(buf: ArrayBuffer): SourceBlock[] {
  const text = decodeTxt(buf)
  const chunks = /\n\s*\n/.test(text) ? text.split(/\n\s*\n+/) : text.split('\n')
  const out: SourceBlock[] = []
  for (const chunk of chunks) {
    const table = txtTable(chunk)
    if (table) {
      out.push({ kind: 'table', rows: normalizeTableRows(table) })
      assertExtractParagraphBudget(out.length)
      continue
    }
    for (const part of splitTxtItems(chunk)) {
      const trimmed = part.replace(/\s+/g, ' ').trim()
      if (!trimmed) continue
      for (const piece of splitOversizedTxtParagraph(trimmed)) {
        out.push({ kind: 'paragraph', text: piece })
        assertExtractParagraphBudget(out.length)
      }
    }
  }
  return out
}

/** Elements that start a new paragraph. Everything else is part of the line. */
const HTML_BLOCK_TAGS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'BODY', 'CAPTION', 'CENTER', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION',
  'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LEGEND', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION',
  'SUMMARY', 'TABLE', 'UL',
])
/** Elements whose text is never content. */
const HTML_SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'HEAD', 'TEMPLATE'])

function listMarker(n: number, type: string | null): string {
  const format = { a: 'lowerLetter', A: 'upperLetter', i: 'lowerRoman', I: 'upperRoman' }[type ?? '']
  return `${formatNumber(n, format ?? 'decimal')}.`
}

/**
 * Extract paragraph + table blocks from an HTML document using the browser's
 * native DOMParser (client-side only). Text runs on until a block element or a
 * table begins or ends, so loose text and text around bold words is kept.
 * Numbers of ordered lists become the paragraph's marker, as in Word files.
 */
export function extractHtmlBlocks(html: string): SourceBlock[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const out: SourceBlock[] = []
  const norm = (s: string): string => s.replace(/[^\S\u0000]+/g, ' ').replace(/ ?\u0000 ?/g, '\n').trim()

  // Line breaks are held as NUL, which HTML text cannot contain, while spaces collapse.
  const cellText = (node: Node): string => Array.from(node.childNodes).map((child) => {
    if (child.nodeType === 3) return child.nodeValue ?? ''
    if (child.nodeType !== 1 || HTML_SKIP_TAGS.has((child as Element).tagName)) return ''
    const tag = (child as Element).tagName
    if (tag === 'BR') return '\0'
    const text = cellText(child)
    return HTML_BLOCK_TAGS.has(tag) || tag === 'TR' ? `\0${text}\0` : tag === 'TD' || tag === 'TH' ? `${text} ` : text
  }).join('')
  const tidy = (raw: string): string => norm(raw).replace(/\n{2,}/g, '\n')

  const emitTable = (table: Element): void => {
    const rows: string[][] = []
    /** Column → rows still covered by a cell that spans downwards. */
    const covered: number[] = []
    let total = 0
    for (const tr of Array.from(table.querySelectorAll('tr'))) {
      // Rows of a nested table are part of their own cell's text.
      if (tr.closest('table') !== table) continue
      const cells: string[] = []
      const skipCovered = () => {
        while ((covered[cells.length] ?? 0) > 0) {
          covered[cells.length]! -= 1
          cells.push('')
        }
      }
      for (const cell of Array.from(tr.children)) {
        if (cell.tagName !== 'TD' && cell.tagName !== 'TH') continue
        skipCovered()
        const span = (name: string) => Math.min(MAX_DOCX_GRID_SPAN, Math.max(1, Number.parseInt(cell.getAttribute(name) ?? '1', 10) || 1))
        const down = span('rowspan') - 1
        for (let k = 0; k < span('colspan'); k += 1) {
          covered[cells.length] = down
          cells.push(k === 0 ? tidy(cellText(cell)) : '')
        }
      }
      skipCovered()
      total += cells.length
      if (total > MAX_DOCX_TABLE_CELLS) throw new Error(`Table is too large (max ${MAX_DOCX_TABLE_CELLS} cells).`)
      if (cells.length) rows.push(cells)
    }
    if (rows.length) {
      out.push({ kind: 'table', rows: normalizeTableRows(rows) })
      assertExtractParagraphBudget(out.length)
    }
  }

  let line = ''
  let marker: string | undefined
  let depth = 0
  const flush = (): void => {
    const text = tidy(line)
    line = ''
    if (!text) return
    out.push({ kind: 'paragraph', text, ...(marker ? { marker } : {}), ...(depth > 1 ? { indent: Math.min(depth - 1, MAX_OUTLINE_DEPTH) } : {}) })
    marker = undefined
    assertExtractParagraphBudget(out.length)
  }

  const walk = (node: Node): void => {
    let next = Number.parseInt((node as Element).getAttribute?.('start') ?? '1', 10) || 1
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) { line += child.nodeValue ?? ''; continue }
      if (child.nodeType !== 1) continue
      const el = child as Element
      const tag = el.tagName
      if (HTML_SKIP_TAGS.has(tag)) continue
      if (tag === 'BR') { line += '\0'; continue }
      if (!HTML_BLOCK_TAGS.has(tag)) { walk(el); continue }
      flush()
      if (tag === 'TABLE') {
        const caption = Array.from(el.children).find((c) => c.tagName === 'CAPTION')
        if (caption) { line = cellText(caption); flush() }
        emitTable(el)
        continue
      }
      const list = tag === 'OL' || tag === 'UL'
      if (list) depth += 1
      if (tag === 'LI') {
        marker = undefined
        if ((node as Element).tagName === 'OL') {
          next = Number.parseInt(el.getAttribute('value') ?? '', 10) || next
          marker = listMarker(next, (node as Element).getAttribute('type'))
          next += 1
        }
      }
      walk(el)
      flush()
      if (tag === 'LI') marker = undefined
      if (list) depth -= 1
    }
  }

  walk(doc.body)
  flush()
  return out
}

// ---------- DOCX run + alignment capture (source-side fidelity) ----------

const DOCX_PARAGRAPH_RE = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g
const DOCX_RUN_RE = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g
const RUN_TOKEN_RE = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)\b[^>]*\/?>/g

function runText(inner: string): string {
  let text = ''
  for (const token of inner.matchAll(RUN_TOKEN_RE)) {
    if (token[1] !== undefined) text += cleanXmlText(token[1])
    else text += token[2] === 'tab' ? '\t' : token[2] === 'noBreakHyphen' ? '-' : '\n'
  }
  return text
}

/** A boolean toggle property (`<w:b/>`, `<w:i/>`, `<w:strike/>`): present with no
 * val, or val=true/1/on → on; val=false/0/none → off. The `\b` stops `<w:b>` from
 * matching `<w:bCs>` and `<w:strike>` from matching `<w:dstrike>`. */
function toggle(rpr: string, tag: string): true | undefined {
  const m = rpr.match(new RegExp(`<w:${tag}\\b([^>]*)/?>`))
  if (!m) return undefined
  const val = m[1].match(/w:val="([^"]*)"/)?.[1]
  if (val === undefined) return true
  return val === 'true' || val === '1' || val === 'on' ? true : undefined
}

function parseRpr(rpr: string): Omit<Run, 'text'> {
  const out: Omit<Run, 'text'> = {}
  if (toggle(rpr, 'b')) out.b = true
  if (toggle(rpr, 'i')) out.i = true
  if (toggle(rpr, 'strike')) out.strike = true
  const uVal = rpr.match(/<w:u\b[^>]*\bw:val="([^"]*)"/)?.[1]
  if (uVal && uVal !== 'none') out.u = true
  const hl = rpr.match(/<w:highlight\b[^>]*\bw:val="(\w+)"/)?.[1]
  if (hl && hl !== 'none') out.highlight = hl
  const color = rpr.match(/<w:color\b[^>]*\bw:val="([0-9A-Fa-f]{6})"/)?.[1]
  if (color && color.toLowerCase() !== 'auto') out.color = color
  const vert = rpr.match(/<w:vertAlign\b[^>]*\bw:val="(superscript|subscript)"/)?.[1]
  if (vert === 'superscript') out.vert = 'super'
  else if (vert === 'subscript') out.vert = 'sub'
  return out
}

function parseRuns(pBody: string): Run[] {
  const runs: Run[] = []
  for (const rm of pBody.matchAll(DOCX_RUN_RE)) {
    const text = runText(rm[1])
    if (!text) continue
    const rpr = rm[1].match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? ''
    runs.push({ text, ...parseRpr(rpr) })
  }
  return runs
}

function parseAlign(p: string): Align | undefined {
  const v = p.match(/<w:jc\b[^>]*\bw:val="(\w+)"/)?.[1]
  if (v === 'center' || v === 'right' || v === 'left' || v === 'both') return v
  if (v === 'distribute') return 'both'
  return undefined
}

// ---------- numbering: compute auto-numbers as literal labels ----------
// Word auto-numbering (w:numPr → numbering.xml) is generated at render time, so
// the label (제1조, (1), 가.) is NOT in the run text and is lost by text-only
// extraction. We compute it here and prepend it as a verbatim label — sidestepping
// every live-numbering OOXML pitfall (nsid/abstractNum/counter restarts), and per-
// script sizing then renders 제1조 as 제(Batang)/1(TNR)/조(Batang) for free.

interface NumLevel {
  numFmt: string
  lvlText: string
  start: number
  /** Show the numbers of the levels above as 1, 2, 3 ("IV" → "4.1"). */
  legal: boolean
}
interface Numbering {
  numIdToAbs: Map<string, string>
  /** numId → level → value that `w:startOverride` restarts it at. */
  restarts: Map<string, Map<number, number>>
  abs: Map<string, Map<number, NumLevel>>
  /** Paragraph style → the list and level it carries. */
  styles: Map<string, { numId: string; ilvl: number }>
}

function parseNumbering(xml: string): Numbering {
  const numIdToAbs = new Map<string, string>()
  const restarts = new Map<string, Map<number, number>>()
  for (const m of xml.matchAll(/<w:num\b[^>]*\bw:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const abs = m[2].match(/<w:abstractNumId\b[^>]*\bw:val="(\d+)"/)?.[1]
    if (abs) numIdToAbs.set(m[1], abs)
    for (const o of m[2].matchAll(/<w:lvlOverride\b[^>]*\bw:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvlOverride>/g)) {
      const start = o[2].match(/<w:startOverride\b[^>]*\bw:val="(\d+)"/)?.[1]
      if (start === undefined) continue
      const levels = restarts.get(m[1]) ?? new Map<number, number>()
      restarts.set(m[1], levels.set(Number(o[1]), Number(start)))
    }
  }
  const abs = new Map<string, Map<number, NumLevel>>()
  for (const am of xml.matchAll(/<w:abstractNum\b[^>]*\bw:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g)) {
    const levels = new Map<number, NumLevel>()
    for (const lm of am[2].matchAll(/<w:lvl\b[^>]*\bw:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      levels.set(Number(lm[1]), {
        numFmt: lm[2].match(/<w:numFmt\b[^>]*\bw:val="(\w+)"/)?.[1] ?? 'decimal',
        lvlText: lm[2].match(/<w:lvlText\b[^>]*\bw:val="([^"]*)"/)?.[1] ?? `%${Number(lm[1]) + 1}`,
        start: Number(lm[2].match(/<w:start\b[^>]*\bw:val="(\d+)"/)?.[1] ?? '1'),
        legal: /<w:isLgl\b(?![^>]*w:val="(?:0|false)")/.test(lm[2]),
      })
    }
    abs.set(am[1], levels)
  }
  return { numIdToAbs, abs, restarts, styles: new Map() }
}

/** Lists that come with a paragraph style ("Heading 1" numbered 제1조). A style
 * inherits the list of the style it is based on; numId 0 turns it off. */
function parseStyleNumbering(stylesXml: string): Numbering['styles'] {
  const own = new Map<string, { basedOn?: string; numId?: string; ilvl?: number }>()
  for (const [, attributes, body] of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attributes.match(/\bw:styleId="([^"]*)"/)?.[1]
    if (id === undefined || !/\bw:type="paragraph"/.test(attributes)) continue
    const numPr = body.match(/<w:numPr>([\s\S]*?)<\/w:numPr>/)?.[1] ?? ''
    const ilvl = numPr.match(/<w:ilvl\b[^>]*\bw:val="(\d+)"/)?.[1]
    own.set(id, {
      basedOn: body.match(/<w:basedOn\b[^>]*\bw:val="([^"]*)"/)?.[1],
      numId: numPr.match(/<w:numId\b[^>]*\bw:val="(\d+)"/)?.[1],
      ...(ilvl === undefined ? {} : { ilvl: Number(ilvl) }),
    })
  }
  const out: Numbering['styles'] = new Map()
  for (const id of own.keys()) {
    let numId: string | undefined
    let ilvl: number | undefined
    const seen = new Set<string>()
    for (let at: string | undefined = id; at !== undefined && !seen.has(at); at = own.get(at)?.basedOn) {
      seen.add(at)
      numId ??= own.get(at)?.numId
      ilvl ??= own.get(at)?.ilvl
    }
    if (numId && numId !== '0') out.set(id, { numId, ilvl: ilvl ?? 0 })
  }
  return out
}

/** The label Word draws in front of a paragraph, from its own list or its style's. */
function paragraphLabel(pPr: string, ctx: DocxContext): string | undefined {
  if (!ctx.numbering) return undefined
  const own = pPr.match(/<w:numId\b[^>]*\bw:val="(\d+)"/)?.[1]
  const ownLevel = pPr.match(/<w:ilvl\b[^>]*\bw:val="(\d+)"/)?.[1]
  const style = ctx.numbering.styles.get(pPr.match(/<w:pStyle\b[^>]*\bw:val="([^"]*)"/)?.[1] ?? '')
  const numId = own ?? style?.numId
  if (!numId || numId === '0') return undefined
  return computeLabel(ctx.numbering, ctx.counts, numId, Number(ownLevel ?? style?.ilvl ?? 0))
}

const GANADA = '가나다라마바사아자차카타파하'
function alpha(n: number): string {
  let s = ''
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s
  return s || 'A'
}
function roman(n: number): string {
  const map: Array<[number, string]> = [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]
  let s = ''
  let x = n
  for (const [v, sym] of map) while (x >= v) { s += sym; x -= v }
  return s || String(n)
}
function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'decimalZero': return n < 10 ? `0${n}` : String(n)
    case 'lowerLetter': return alpha(n).toLowerCase()
    case 'upperLetter': return alpha(n)
    case 'lowerRoman': return roman(n).toLowerCase()
    case 'upperRoman': return roman(n)
    case 'ganada': return GANADA[(n - 1) % GANADA.length] ?? String(n)
    default: return String(n) // decimal + unsupported CJK formats fall back to digits
  }
}

/** Compute the label for a numbered paragraph, advancing the per-abstractNum
 * outline counters (increment this level, reset deeper). Returns undefined when
 * the numId/level isn't defined. */
function computeLabel(num: Numbering, counts: Map<string, number[]>, numId: string, ilvl: number): string | undefined {
  const absId = num.numIdToAbs.get(numId)
  const levels = absId ? num.abs.get(absId) : undefined
  const level = levels?.get(ilvl)
  if (!absId || !levels || !level) return undefined
  let arr = counts.get(absId)
  if (!arr) counts.set(absId, (arr = []))
  // Word applies a start override once, where that list instance first appears.
  const restart = num.restarts.get(numId)?.get(ilvl)
  const applied = `restart:${numId}:${ilvl}`
  if (restart !== undefined && !counts.has(applied)) {
    counts.set(applied, [])
    arr[ilvl] = restart - 1
  }
  arr[ilvl] = (arr[ilvl] ?? level.start - 1) + 1
  arr.length = ilvl + 1 // reset deeper levels
  if (level.numFmt === 'bullet') return level.lvlText
  return level.lvlText.replace(/%(\d)/g, (_, k) => {
    const li = Number(k) - 1
    const lv = levels.get(li)
    return formatNumber(arr![li] ?? lv?.start ?? 1, level.legal ? 'decimal' : lv?.numFmt ?? 'decimal')
  })
}

/** Parse `word/_rels/document.xml.rels` → relationship id → external hyperlink
 * target. Non-hyperlink relationships (styles, fonts, …) are ignored. */
function parseRels(xml: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const m of xml.matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*>/g)) {
    if (!/hyperlink/i.test(m[0])) continue
    const target = m[0].match(/\bTarget="([^"]+)"/)?.[1]
    // Only safe web/mail schemes survive into generated hyperlinks; drop
    // javascript:, file:, and custom protocols (phishing / active content).
    if (target && /^(https?:|mailto:)/i.test(target)) map.set(m[1], target.replace(/&amp;/g, '&'))
  }
  return map
}

/** In-run footnote citation: `<w:footnoteReference w:id="N"/>`. */
const FOOTNOTE_REF_RE = /<w:footnoteReference\b[^>]*\bw:id="(-?\d+)"/

/** Parse `word/footnotes.xml` → id → footnote content. Ids -1/0 are Word's
 * separator / continuation-separator pseudo-footnotes and are skipped. */
function parseFootnotes(xml: string): Map<string, { text: string; runs: Run[] }> {
  const map = new Map<string, { text: string; runs: Run[] }>()
  for (const fm of xml.matchAll(/<w:footnote\b[^>]*\bw:id="(-?\d+)"[^>]*>([\s\S]*?)<\/w:footnote>/g)) {
    if (fm[1] === '-1' || fm[1] === '0') continue
    const runs: Run[] = []
    for (const pm of fm[2].match(DOCX_PARAGRAPH_RE) ?? []) {
      runs.push(...parseRuns(pm.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '')))
    }
    const text = runs.map((r) => r.text).join('').trim()
    if (text) map.set(fm[1], { text, runs })
  }
  return map
}

/** Depth-0 spans of `<w:TAG>…</w:TAG>` (handles nesting + self-close). Ported from
 * merge-safe-bilingual.py `balanced_spans` — lets us find TOP-LEVEL tables without
 * descending into the paragraphs nested in their cells. */
function balancedSpans(xml: string, tag: string): Array<[number, number]> {
  const spans: Array<[number, number]> = []
  const name = `(?:[A-Za-z_][\\w.-]*:)?${tag}`
  const re = new RegExp(`<${name}\\b[^>]*?(/?)>|</${name}>`, 'g')
  let depth = 0
  let start = -1
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    if (m[0].startsWith('</')) {
      if (--depth === 0) {
        spans.push([start, m.index + m[0].length])
        start = -1
      }
    } else if (m[1] === '/') {
      if (depth === 0) spans.push([m.index, m.index + m[0].length])
    } else {
      if (depth === 0) start = m.index
      depth++
    }
  }
  return spans
}

function withoutElement(xml: string, tag: string): string {
  if (!xml.includes(`${tag}`)) return xml
  let out = ''
  let pos = 0
  for (const [s, e] of balancedSpans(xml, tag)) {
    out += xml.slice(pos, s)
    pos = e
  }
  return out + xml.slice(pos)
}

/** Parse one table, or degrade to a visible placeholder row if it blows an
 * import budget — one pathological table must not kill a 200-page import.
 * Safe to catch: every size guard throws before the expansion it caps, so the
 * work done up to the throw is already bounded. */
function pushTableOrPlaceholder(parse: () => string[][], out: SourceBlock[]): void {
  try {
    const rows = parse()
    if (rows.length) out.push({ kind: 'table', rows })
  } catch (e) {
    out.push({ kind: 'paragraph', text: `[Table skipped — ${(e as Error).message}]` })
  }
}

function normalizeTableRows(rows: string[][]): string[][] {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
  if (rows.length * width > MAX_DOCX_TABLE_CELLS) {
    throw new Error(`Table is too large (max ${MAX_DOCX_TABLE_CELLS} cells).`)
  }
  return rows.map((row) => (row.length === width ? row : [...row, ...Array(width - row.length).fill('')]))
}

/** Text of a `<w:tc>` cell, with list numbers. Its footnotes go to `notes`. */
function cellText(c: string, ctx: DocxContext, notes: SourceBlock[]): string {
  return (c.match(DOCX_PARAGRAPH_RE) ?? [])
    .map((p) => {
      const pPr = p.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/)?.[1] ?? ''
      const body = p.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '')
      const label = paragraphLabel(pPr, ctx)
      for (const [, id] of body.matchAll(new RegExp(FOOTNOTE_REF_RE, 'g'))) pushFootnote(id, ctx, notes)
      const text = parseRuns(body).map((r) => r.text).join('')
      return label && /[\p{L}\p{N}]/u.test(label) && text.trim() ? `${label} ${text}` : text
    })
    .join('\n')
    .trim()
}

/** Number a footnote reference and queue its text as a row of its own. */
function pushFootnote(id: string, ctx: DocxContext, rows: SourceBlock[]): void {
  ctx.fnNum += 1
  const note = ctx.footnotes.get(id)
  if (note) rows.push({ kind: 'paragraph', text: note.text, runs: note.runs, footnote: ctx.fnNum })
}

/** Parse a `<w:tbl>` into a rectangular grid of cell texts. Horizontal merges
 * (`gridSpan`) pad with empty cells so columns stay aligned; vertical-merge
 * continuation cells render empty (content stays in the merge's first row). Full
 * visual merging is beyond the string[][] model — structure + content survive,
 * which is what the reviewer needs. */
function parseDocxTable(tbl: string, ctx: DocxContext, notes: SourceBlock[]): string[][] {
  const rows: string[][] = []
  let totalCells = 0
  for (const [rs, re] of balancedSpans(tbl, 'tr')) {
    const rowXml = tbl.slice(rs, re)
    const cells: string[] = []
    for (const [cs, ce] of balancedSpans(rowXml, 'tc')) {
      const c = rowXml.slice(cs, ce)
      const tcPr = c.match(/<w:tcPr>[\s\S]*?<\/w:tcPr>/)?.[0] ?? ''
      const cont = /<w:vMerge\b(?![^>]*w:val="restart")[^>]*\/?>/.test(tcPr)
      cells.push(cont ? '' : cellText(c, ctx, notes))
      const rawSpan = Number(tcPr.match(/<w:gridSpan\b[^>]*\bw:val="(\d+)"/)?.[1] ?? '1')
      const span = Number.isSafeInteger(rawSpan) && rawSpan > 0 ? rawSpan : 1
      if (span > MAX_DOCX_GRID_SPAN) throw new Error(`DOCX gridSpan is too large (max ${MAX_DOCX_GRID_SPAN}).`)
      totalCells += span
      if (totalCells > MAX_DOCX_TABLE_CELLS) {
        throw new Error(`DOCX table is too large (max ${MAX_DOCX_TABLE_CELLS} cells).`)
      }
      for (let k = 1; k < span; k++) cells.push('')
    }
    if (cells.length) rows.push(cells)
  }
  return normalizeTableRows(rows)
}

function xmlAttrInt(xml: string, name: string, fallback = 1): number {
  const raw = xml.match(new RegExp(`\\b(?:[A-Za-z_][\\w.-]*:)?${name}="(\\d+)"`, 'i'))?.[1]
  if (!raw) return fallback
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function hwpxCellText(c: string): string {
  const paragraphs = (c.match(HWPX_PARAGRAPH_RE) ?? []).map(hwpxText).filter(Boolean)
  return (paragraphs.length ? paragraphs.join('\n') : hwpxText(c)).trim()
}

function parseHwpxTable(tbl: string): string[][] {
  const rows: string[][] = []
  let totalCells = 0
  for (const [rs, re] of balancedSpans(tbl, 'tr')) {
    const rowXml = tbl.slice(rs, re)
    const cells: string[] = []
    for (const [cs, ce] of balancedSpans(rowXml, 'tc')) {
      const c = rowXml.slice(cs, ce)
      cells.push(hwpxCellText(c))
      const span = xmlAttrInt(c.match(/<[^>]+>/)?.[0] ?? '', 'colSpan')
      if (span > MAX_DOCX_GRID_SPAN) throw new Error(`HWPX colSpan is too large (max ${MAX_DOCX_GRID_SPAN}).`)
      totalCells += span
      if (totalCells > MAX_DOCX_TABLE_CELLS) {
        throw new Error(`HWPX table is too large (max ${MAX_DOCX_TABLE_CELLS} cells).`)
      }
      for (let k = 1; k < span; k++) cells.push('')
    }
    if (cells.length) rows.push(cells)
  }
  return normalizeTableRows(rows)
}

/** Extract HWPX section XML into the same mixed block stream as DOCX/PDF:
 * paragraphs in document order, and native tables as rectangular grids. */
export function extractHwpxBlocks(sectionXmls: string[]): SourceBlock[] {
  assertHwpxSectionBudget(sectionXmls.length)
  let xmlChars = 0
  const out: SourceBlock[] = []
  const ctx = { paragraphs: 0 }
  for (const sectionXml of sectionXmls) {
    xmlChars += sectionXml.length
    assertImportXmlBudget(xmlChars)
    const xml = liftNested(sectionXml, 'footNote|endNote|drawText|header|footer|caption')
    let pos = 0
    // A table sits inside a paragraph: close that paragraph before it and reopen it after.
    let reopened = ''
    for (const [s, e] of balancedSpans(xml, 'tbl')) {
      const before = reopened + xml.slice(pos, s)
      const last = [...before.matchAll(/<(\/?)(?:[A-Za-z_][\w.-]*:)?p(?:\s[^>]*)?>/g)].at(-1)
      const inside = last !== undefined && !last[1] && !last[0].endsWith('/>')
      appendHwpxParagraphs(inside ? `${before}</p>` : before, out, ctx)
      pushTableOrPlaceholder(() => parseHwpxTable(xml.slice(s, e)), out)
      reopened = inside ? '<p>' : ''
      pos = e
    }
    appendHwpxParagraphs(reopened + xml.slice(pos), out, ctx)
  }
  return out
}

interface DocxContext {
  fnNum: number
  footnotes: Map<string, { text: string; runs: Run[] }>
  numbering: Numbering | null
  counts: Map<string, number[]>
  rels: Map<string, string>
}

/** Process a run of top-level paragraphs (no tables) into blocks, keeping the
 * shared footnote counter so display numbers stay sequential across the doc. */
function processParagraphs(
  segment: string,
  ctx: DocxContext,
  out: SourceBlock[],
): void {
  for (const block of segment.match(DOCX_PARAGRAPH_RE) ?? []) {
    // Read pPr once (auto-number label + outline depth both live here) before it is
    // dropped for run parsing.
    const pPr = block.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/)?.[1] ?? ''
    // Compute the auto-number label first (advances the outline counter for every
    // numbered paragraph, matching Word).
    const marker = paragraphLabel(pPr, ctx)
    // Outline depth signals from this paragraph's own formatting (used after the text
    // is known, so the bullet fallback can read it). Real list level or left indent
    // wins; a flat source falls back to leading-bullet inference.
    const listLevel = pPr.match(/<w:ilvl\b[^>]*\bw:val="(\d+)"/)?.[1]
    // Heading signals for keep-with-next: a direct <w:keepNext/> toggle, or a
    // Heading/Title paragraph style (styleIds stay English in localized Word).
    // Style-level keepNext from Word's built-in headings is not in pPr, so the
    // styleId check covers the common case.
    const pStyle = pPr.match(/<w:pStyle\b[^>]*\bw:val="([^"]*)"/)?.[1] ?? ''
    const keepNext = toggle(pPr, 'keepNext') !== undefined || /^(?:Heading|Title)\d*/i.test(pStyle)
    const leftIndent = pPr.match(/<w:ind\b[^>]*\bw:left="(\d+)"/)?.[1]
    const indTag = pPr.match(/<w:ind\b[^>]*>/)?.[0] ?? ''
    const paragraphIndent: ParagraphIndent = {}
    for (const [key, attributes] of [['left', ['start', 'left']], ['right', ['end', 'right']], ['firstLine', ['firstLine']], ['hanging', ['hanging']]] as const) {
      for (const attribute of attributes) {
        const raw = indTag.match(new RegExp(`\\bw:${attribute}="(-?\\d+)"`))?.[1]
        if (raw === undefined) continue
        const value = Number(raw)
        if (Number.isSafeInteger(value) && Math.abs(value) <= 31680 && (key === 'left' || key === 'right' || value >= 0)) paragraphIndent[key] = value
        break
      }
    }
    if (paragraphIndent.hanging !== undefined) delete paragraphIndent.firstLine
    // pPr's own rPr is paragraph-mark formatting, not body text — drop it first.
    const body = block.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, '')
    const runs: Run[] = []
    const footnoteRows: SourceBlock[] = []
    let text = ''
    // Spans of external hyperlinks, so a run's position tells us its link target.
    const links = ctx.rels.size
      ? [...body.matchAll(/<w:hyperlink\b[^>]*\br:id="(\w+)"[^>]*>[\s\S]*?<\/w:hyperlink>/g)]
          .map((hm) => ({ s: hm.index ?? 0, e: (hm.index ?? 0) + hm[0].length, url: ctx.rels.get(hm[1]) ?? '' }))
          .filter((h) => h.url)
      : []
    for (const rm of body.matchAll(DOCX_RUN_RE)) {
      const inner = rm[1]
      const ref = inner.match(FOOTNOTE_REF_RE)
      if (ref) {
        pushFootnote(ref[1], ctx, footnoteRows)
        runs.push({ text: String(ctx.fnNum), vert: 'super' }) // in-text mark (source side; not in `text`)
        continue
      }
      const words = runText(inner)
      if (!words) continue
      const rpr = inner.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/)?.[1] ?? ''
      const at = rm.index ?? 0
      const link = links.find((h) => at >= h.s && at < h.e)?.url
      runs.push({ text: words, ...parseRpr(rpr), ...(link ? { link } : {}) })
      text += words
    }
    text = text.trim()
    if (text) {
      const align = parseAlign(block)
      const depth =
        listLevel != null
          ? Math.min(Number(listLevel), MAX_OUTLINE_DEPTH)
          : leftIndent != null
            ? Math.min(Math.round(Number(leftIndent) / OUTLINE_STEP_DXA), MAX_OUTLINE_DEPTH)
            : markerDepth(text)
      out.push({
        kind: 'paragraph',
        text,
        ...(runs.length ? { runs } : {}),
        ...(align ? { align } : {}),
        ...(marker ? { marker } : {}),
        ...(keepNext ? { keepNext: true as const } : {}),
        ...(depth > 0 ? { indent: depth } : {}),
        ...(Object.keys(paragraphIndent).length ? { paragraphIndent } : {}),
      })
    } else if (out.length && !marker) {
      // Intentional blank line → one spacer row, following the source's spacing.
      // Collapse consecutive blanks so the gap stays consistent (no runaway rows).
      const last = out[out.length - 1]
      const lastIsSpacer =
        last.kind === 'paragraph' && !last.text && !last.marker && !last.runs && last.footnote === undefined
      if (!lastIsSpacer) out.push({ kind: 'paragraph', text: '' })
    }
    for (const row of footnoteRows) out.push(row)
  }
}

/** DOCX extraction preserving run formatting + alignment, footnotes, and native
 * tables in document order: a `<w:tbl>` becomes a `table` block for the nested
 * mirrored grid path. */
export function extractDocxBlocks(
  docXml: string,
  footnotesXml?: string,
  numberingXml?: string,
  relsXml?: string,
  stylesXml?: string,
): SourceBlock[] {
  let xmlChars = docXml.length
  if (footnotesXml) xmlChars += footnotesXml.length
  if (numberingXml) xmlChars += numberingXml.length
  if (relsXml) xmlChars += relsXml.length
  if (stylesXml) xmlChars += stylesXml.length
  assertImportXmlBudget(xmlChars)
  const out: SourceBlock[] = []
  const numbering = numberingXml ? parseNumbering(numberingXml) : null
  if (numbering && stylesXml) numbering.styles = parseStyleNumbering(stylesXml)
  const ctx: DocxContext = {
    fnNum: 0,
    footnotes: footnotesXml ? parseFootnotes(footnotesXml) : new Map(),
    numbering,
    counts: new Map<string, number[]>(),
    rels: relsXml ? parseRels(relsXml) : new Map<string, string>(),
  }
  const whole = docXml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/)?.[1] ?? docXml
  // Word stores a drawing twice (Fallback is for old versions) and keeps text that
  // tracked changes moved elsewhere. A self-closed paragraph is an empty line.
  const body = liftNested(
    withoutElement(withoutElement(whole, 'Fallback'), 'moveFrom').replace(/<w:p(?:\s[^>]*)?\/>/g, '<w:p></w:p>'),
    'txbxContent',
  )
  let pos = 0
  for (const [s, e] of balancedSpans(body, 'tbl')) {
    processParagraphs(body.slice(pos, s), ctx, out) // paragraphs before this table
    const notes: SourceBlock[] = []
    pushTableOrPlaceholder(() => parseDocxTable(body.slice(s, e), ctx, notes), out)
    out.push(...notes)
    pos = e
  }
  processParagraphs(body.slice(pos), ctx, out) // trailing paragraphs
  assertExtractParagraphBudget(out.filter((b) => b.kind === 'paragraph').length)
  return out
}
