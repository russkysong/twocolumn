import type { SourceBlock } from './document-extract'
import type { Lang, LangPair } from './langs'
import { definedTerms, type GlossaryEntry, learnRenderings } from './glossary'
import { findNames } from './name-guard'
import { LEADING_STRUCTURAL_MARKER, REDACTION_LABEL } from './markers'
import { looksLikeWrongLanguage, normalizeNumberGrouping, numberInWords, numberKeptAsDigits, strayWords, translationReviewWarnings, withoutKeptTimes } from '../functions/lib/translation-review'
import { meaningWarnings } from '../functions/lib/meaning-checks'

export type ReviewIssueKind =
  | 'empty'
  | 'unchanged'
  | 'number'
  | 'marker'
  | 'redaction'
  | 'inconsistency'
  | 'meaning'
  | 'script'
  | 'letters'

export interface ReviewIssue {
  blockIndex: number
  cell?: { row: number; column: number }
  kind: ReviewIssueKind
  /** False for a possible term split. Row warnings are hard. */
  hard: boolean
  message: string
}

const STOPWORDS: Record<Lang, ReadonlySet<string>> = {
  kr: new Set(['및', '또는', '그', '이', '수', '등', '의', '을', '를', '은', '는', '가', '에', '와', '과', '에서', '하다', '있다', '한다', '위한']),
  en: new Set(['the', 'a', 'an', 'of', 'and', 'or', 'to', 'in', 'on', 'for', 'with', 'by', 'as', 'at', 'from', 'that', 'this', 'is', 'are', 'be', 'was', 'were']),
  ru: new Set(['и', 'в', 'во', 'на', 'с', 'со', 'к', 'по', 'о', 'об', 'для', 'не', 'что', 'это', 'как', 'из', 'от', 'за', 'или', 'а', 'но']),
  jp: new Set(['の', 'に', 'は', 'を', 'が', 'と', 'で', 'も', 'へ', 'や', 'から', 'まで', 'より', 'こと', 'ため']),
}

/** Verbs of duty and permission: "Buyer may" is not a term, so a phrase ends here. */
const PHRASE_BREAKS: Partial<Record<Lang, ReadonlySet<string>>> = {
  en: new Set(['shall', 'may', 'must', 'will', 'can', 'cannot', 'not', 'if', 'within', 'any', 'has', 'have', 'been',
    'each', 'either', 'neither', 'other', 'its', 'their', 'no', 'more', 'less', 'than', 'all', 'such', 'into', 'about']),
  ru: new Set(['вправе', 'обязан', 'обязана', 'обязаны', 'может', 'могут', 'должен', 'должна', 'должны', 'если', 'течение']),
}
const LANG_NAME: Record<Lang, string> = { kr: 'Korean', en: 'English', ru: 'Russian', jp: 'Japanese' }
const QUOTE_MARKS = /["'“”„«»「」『』‘’]/g

const TOKEN_RE = /[\p{L}\p{N}]+/gu
const NUMBER_RE = /\d+(?:[.,]\d+)*/g
const QUOTE_RE = /["“«「『]([^"”»」』]{1,80})["”»」』]|[(\[（]([^)\]）]{1,80})[)\]）]/g

interface Unit {
  blockIndex: number
  cell?: ReviewIssue['cell']
  source: string
  target: string
}

interface TermHit {
  display: string
  key: string
  tokenCount: number
  units: number[]
}

function unitsOf(source: SourceBlock[], draft: SourceBlock[]): Unit[] {
  const out: Unit[] = []
  const count = Math.min(source.length, draft.length)
  for (let i = 0; i < count; i += 1) {
    const sourceBlock = source[i]
    const draftBlock = draft[i]
    if (!sourceBlock || !draftBlock || sourceBlock.kind !== draftBlock.kind) continue
    if (sourceBlock.kind === 'paragraph' && draftBlock.kind === 'paragraph') {
      out.push({ blockIndex: i, source: sourceBlock.text, target: draftBlock.text })
    } else if (sourceBlock.kind === 'table' && draftBlock.kind === 'table') {
      sourceBlock.rows.forEach((row, rowIndex) => {
        row.forEach((cell, cellIndex) => {
          out.push({
            blockIndex: i,
            cell: { row: rowIndex + 1, column: cellIndex + 1 },
            source: cell,
            target: draftBlock.rows[rowIndex]?.[cellIndex] ?? '',
          })
        })
      })
    }
  }
  return out
}

function tokensOf(text: string): string[] {
  return text.match(TOKEN_RE) ?? []
}

function contentTokens(text: string, lang: Lang): string[] {
  const stop = STOPWORDS[lang]
  return tokensOf(text).filter((token) => token.length >= 2 && !stop.has(token.toLocaleLowerCase()))
}

function leadingMarker(text: string): string | null {
  const match = text.match(LEADING_STRUCTURAL_MARKER)
  return match ? match[0].trim() : null
}

function withoutMarker(text: string): string {
  return text.replace(LEADING_STRUCTURAL_MARKER, '')
}

const MONTH_NAMES: Partial<Record<Lang, readonly RegExp[]>> = {
  en: ['Jan(?:uary)?', 'Feb(?:ruary)?', 'Mar(?:ch)?', 'Apr(?:il)?', 'May', 'June?', 'July?', 'Aug(?:ust)?', 'Sept?(?:ember)?', 'Oct(?:ober)?', 'Nov(?:ember)?', 'Dec(?:ember)?']
    .map((name) => new RegExp(`\\b${name}\\b`)),
  ru: ['январ[ьяюе]', 'феврал[ьяюе]', 'март[ауе]?', 'апрел[ьяюе]', 'ма[йяюе]', 'июн[ьяюе]', 'июл[ьяюе]', 'август[ауе]?', 'сентябр[ьяюе]', 'октябр[ьяюе]', 'ноябр[ьяюе]', 'декабр[ьяюе]']
    .map((name) => new RegExp(`(?<!\\p{L})${name}(?!\\p{L})`, 'iu')),
}

/** 1월 or 1月 written out as "January" or «января». */
function monthSpelledOut(number: string, after: string, target: string, lang: Lang): boolean {
  return /^\s*[월月]/.test(after) && (MONTH_NAMES[lang]?.[Number(number) - 1]?.test(target) ?? false)
}

const SCALE: Record<string, number> = { 천: 1e3, 만: 1e4, 백만: 1e6, 천만: 1e7, 억: 1e8, 조: 1e12, 千: 1e3, 万: 1e4, 百万: 1e6, 千万: 1e7, 億: 1e8, 兆: 1e12, thousand: 1e3, million: 1e6, billion: 1e9, тыс: 1e3, млн: 1e6, миллион: 1e6, млрд: 1e9, миллиард: 1e9 }
const SCALED = /\d[\d,]*(?:\.\d+)?\s*(?:[백천]?만|억|조|천(?![가-힣])|[百千]?万|億|兆|千(?=円|ウォン))(?:\s*\d[\d,]*\s*(?:[백천]?만|억|천|[百千]?万|億|千)?)*|\d[\d.,]*\s*(?:(?:thousand|million|billion)\b|(?:тыс|млн|млрд|миллион|миллиард)(?:[а-яё]*))/giu

/** "1억 5천만", "150 million" and «150 млн» with their full value. */
function scaledAmounts(text: string): { start: number; end: number; value: number }[] {
  return [...text.matchAll(SCALED)].map((m) => {
    let value = 0
    for (const part of m[0].matchAll(/(\d[\d.,]*)\s*([^\d\s]*)/gu)) {
      const digits = /^(?:тыс|м)/iu.test(part[2]!) ? part[1]!.replace(',', '.') : part[1]!.replace(/,/g, '')
      const unit = part[2]!.toLowerCase()
      value += Number(digits) * (SCALE[unit] ?? SCALE[Object.keys(SCALE).find(key => /^[а-я]/.test(key) && unit.startsWith(key)) ?? ''] ?? 1)
    }
    return { start: m.index, end: m.index + m[0].length, value: Math.round(value * 100) / 100 }
  })
}

/** The number at `index` belongs to an amount the other side gives in full or in its own units. */
function amountKept(text: string, index: number, other: string): boolean {
  const values = new Set([...scaledAmounts(other).map(amount => amount.value), ...[...normalizeNumberGrouping(other).matchAll(/\d+(?:\.\d+)?/g)].map(m => Number(m[0]))])
  const whole = scaledAmounts(text).find(amount => index >= amount.start && index < amount.end)
  if (whole) return values.has(whole.value)
  const grouped = [...text.matchAll(/(?<!\d)\d[\d,]*(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:\.\d+)?/g)].find(m => index >= m.index && index < m.index + m[0].length)
  const plain = grouped?.[0].replace(/[,\s]/g, '')
  return !!plain && scaledAmounts(other).some(amount => amount.value === Number(plain))
}

/** 4,8 % and 1 200 000 in Russian, 8割 in Japanese and 10시 5분 for 10:05, as the other languages write them. */
function sameNotation(text: string, lang: Lang): string {
  let out = text.replace(/(\d\s*[시時]\s*)(\d)(?=\s*[분分])/gu, '$10$2')
  if (lang === 'ru') out = out.replace(/(?<![\d,.])(\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?!\d)/g, digits => digits.replace(/\D/g, '')).replace(/(?<![\d,])(\d+),(\d{1,2})(?![\d,])/g, '$1.$2')
  if (lang === 'jp') out = out.normalize('NFKC').replace(/(\d)割/g, '$10%')
  return out
}

function wholeNumberMissing(source: string, target: string): boolean {
  const pattern = new RegExp(`(?<!\\d)${source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`)
  return !pattern.test(target)
}

function redactionLabels(text: string): string[] {
  return text.match(new RegExp(REDACTION_LABEL.source, 'g')) ?? []
}

function pushIssue(issues: ReviewIssue[], issue: ReviewIssue) {
  if (!issue.cell) delete issue.cell
  if (issues.some((existing) => existing.blockIndex === issue.blockIndex
    && existing.cell?.row === issue.cell?.row && existing.cell?.column === issue.cell?.column
    && existing.message === issue.message)) return
  issues.push(issue)
}

/** Words that mix Latin and Cyrillic letters: a look-alike letter typed in
 * the wrong keyboard layout ("Тermination" with a Cyrillic Т, "СОК" with a
 * Latin C) or two words run together. Spellcheck reads these as correct. */
const LETTERS_RE = /[\p{L}\p{M}]+/gu
const LATIN_RE = /\p{Script=Latin}/u
const CYRILLIC_RE = /\p{Script=Cyrillic}/u

export function mixedScriptWords(text: string): string[] {
  const words = (text.match(LETTERS_RE) ?? []).filter(word => LATIN_RE.test(word) && CYRILLIC_RE.test(word))
  return [...new Set(words)]
}

function scriptIssues(unit: Unit): ReviewIssue[] {
  const issues: ReviewIssue[] = []
  for (const [side, text] of [['source', unit.source], ['translation', unit.target]] as const) {
    const words = mixedScriptWords(text)
    if (!words.length) continue
    issues.push({
      blockIndex: unit.blockIndex,
      ...(unit.cell ? { cell: unit.cell } : {}),
      kind: 'script',
      hard: true,
      message: `Latin and Cyrillic letters mixed in the ${side}: ${words.slice(0, 3).map(word => `“${word}”`).join(', ')}`,
    })
  }
  return issues
}

/** Names kept as written say nothing about the language of the rest. */
function inWrongLanguage(target: string, source: string, pair: LangPair): boolean {
  if (!looksLikeWrongLanguage(target, source, pair.source, pair.target)) return false
  // The quotation marks around a name follow the target language.
  const plain = (text: string) => text.replace(/["“”„«»「」『』]/gu, '')
  const rest = findNames([source], pair.source).reduce((text, name) => text.replaceAll(plain(name), ' '), plain(target))
  return looksLikeWrongLanguage(rest, source, pair.source, pair.target)
}

/** Row results of the last call. The review runs again on every edit, and an edit changes one row. */
let lastChecked = new Map<string, ReviewIssue[]>()

const OWN_LETTERS: Record<Lang, RegExp> = { kr: /\p{Script=Hangul}/u, jp: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, ru: /\p{Script=Cyrillic}/u, en: /\p{Script=Latin}/u }

function rowIssues(unit: Unit, pair: LangPair): ReviewIssue[] {
  const source = unit.source.trim()
  const target = unit.target.trim()
  if (!source) return []
  const at = (kind: ReviewIssueKind, message: string): ReviewIssue => ({
    blockIndex: unit.blockIndex,
    ...(unit.cell ? { cell: unit.cell } : {}),
    kind,
    hard: true,
    message,
  })
  if (!target) return [at('empty', 'Empty translation')]
  if (source.replace(QUOTE_MARKS, '') === target.replace(QUOTE_MARKS, '')) {
    // "No." or a product code in a Korean table was never Korean to begin with.
    return OWN_LETTERS[pair.source].test(source) ? [at('unchanged', 'Translation matches the source')] : []
  }

  const issues: ReviewIssue[] = []
  if (inWrongLanguage(target, source, pair)) {
    issues.push(at('script', `Translation is not in ${LANG_NAME[pair.target]}`))
  } else {
    const names = findNames([source], pair.source).join(' ')
    const stray = strayWords(source, target, pair.source, pair.target).filter((word) => !names.includes(word))
    if (stray.length) issues.push(at('letters', `Not in ${LANG_NAME[pair.target]}: ${stray.slice(0, 3).map(word => `“${word}”`).join(', ')}`))
  }
  const marker = leadingMarker(unit.source)
  if (marker && !target.startsWith(marker)) issues.push(at('marker', `Missing marker ${marker}`))
  const body = withoutMarker(unit.source)
  // "Article 3" becomes 제3조, which reads as a marker: strip only the source's own.
  const translated = marker && target.startsWith(marker) ? withoutMarker(unit.target) : unit.target
  const said = sameNotation(body, pair.source)
  const now = sameNotation(translated, pair.target)
  for (const match of withoutKeptTimes(said, now).matchAll(NUMBER_RE)) {
    const number = match[0]
    const after = match.input.slice(match.index + number.length)
    const plain = number.replace(/,(?=\d{3})/g, '')
    if (wholeNumberMissing(number, now) && !amountKept(match.input, match.index, now) && !numberKeptAsDigits(plain, now) && !numberInWords(plain, said, now, pair.target) && !monthSpelledOut(number, after, now, pair.target)) {
      issues.push(at('number', `Missing number ${number}`))
    }
  }
  // Small numbers are often spelled out on one side only, so start above 12.
  const added = normalizeNumberGrouping(withoutKeptTimes(now, said))
  for (const match of added.matchAll(/(?<![\d.,])\d+(?:\.\d+)?/g)) {
    const number = match[0]
    if (Number(number) <= 12 || !wholeNumberMissing(number, said) || numberKeptAsDigits(number, said) || numberInWords(number, now, said, pair.source) || amountKept(added, match.index, said)) continue
    if (/^\s*[만억億万]/.test(added.slice(match.index + number.length))) continue
    issues.push(at('number', `Number not in the source: ${number}`))
  }
  for (const label of redactionLabels(unit.source)) {
    if (!unit.target.includes(label)) issues.push(at('redaction', `Missing redaction label ${label}`))
  }
  for (const message of translationReviewWarnings(unit.source, unit.target, pair.source, pair.target)) {
    issues.push(at('meaning', message))
  }
  // A row in the wrong language or left empty already says so.
  if (!issues.some(issue => issue.kind === 'script')) {
    for (const message of meaningWarnings(body, translated, pair.source, pair.target)) issues.push(at('meaning', message))
  }
  return issues
}

function quotedTerms(text: string, lang: Lang): string[] {
  const stop = STOPWORDS[lang]
  const out: string[] = []
  QUOTE_RE.lastIndex = 0
  for (const match of text.matchAll(QUOTE_RE)) {
    const inner = (match[1] ?? match[2] ?? '').trim()
    const parts = contentTokens(inner, lang)
    if (parts.length === 0 || parts.every((part) => stop.has(part.toLocaleLowerCase()))) continue
    out.push(inner)
  }
  return out
}

function addTerm(terms: Map<string, TermHit>, display: string, unitIndex: number, lang: Lang) {
  const parts = contentTokens(display, lang)
  if (parts.length === 0 || parts.length > 4) return
  const key = parts.map((part) => part.toLocaleLowerCase()).join(' ')
  const existing = terms.get(key)
  if (existing) {
    if (existing.units.at(-1) !== unitIndex) existing.units.push(unitIndex)
    return
  }
  terms.set(key, { display, key, tokenCount: parts.length, units: [unitIndex] })
}

/** Ends like a Korean word in use ("원사업자는", "비밀로"), not like part of a name. */
const KOREAN_INFLECTED = /(?:은|는|을|를|이|가|의|에|에게|로|와|과|도|만|한|할|된|될|는|있는|없는|하는|되는|하여|위하여|따라)$/u
/** A phrase worth holding to one wording stands together in the text. "Provider
 * ... Customer" with words between them is not a term. */
function standsTogether(phrase: string[], text: string, lang: Lang): boolean {
  if (!text.includes(phrase.join(' '))) return false
  return lang !== 'kr' || !phrase.some(word => KOREAN_INFLECTED.test(word))
}

function collectTerms(units: Unit[], lang: Lang): TermHit[] {
  const terms = new Map<string, TermHit>()
  units.forEach((unit, unitIndex) => {
    for (const quoted of quotedTerms(unit.source, lang)) addTerm(terms, quoted, unitIndex, lang)
    const stop = STOPWORDS[lang]
    const phrases: string[][] = [[]]
    for (const token of tokensOf(unit.source)) {
      const word = token.toLocaleLowerCase()
      if (PHRASE_BREAKS[lang]?.has(word) || !/\p{L}/u.test(token)) phrases.push([])
      else if (token.length >= 2 && !stop.has(word)) phrases.at(-1)!.push(token)
    }
    for (const parts of phrases) {
      for (let size = 2; size <= 4; size += 1) {
        for (let start = 0; start <= parts.length - size; start += 1) {
          const phrase = parts.slice(start, start + size)
          if (standsTogether(phrase, unit.source, lang)) addTerm(terms, phrase.join(' '), unitIndex, lang)
        }
      }
    }
  })
  const repeated = [...terms.values()].filter((term) => term.units.length >= 2)
  repeated.sort((left, right) => right.tokenCount - left.tokenCount || left.key.localeCompare(right.key))
  const kept: TermHit[] = []
  for (const term of repeated) {
    const covered = kept.some((longer) => (
      term.tokenCount < longer.tokenCount
      && term.key.split(' ').every((part) => longer.key.split(' ').includes(part))
      && term.units.every((unit) => longer.units.includes(unit))
    ))
    if (!covered) kept.push(term)
  }
  const byUnits = new Map<string, TermHit>()
  for (const term of kept) {
    const signature = term.units.join(',')
    const current = byUnits.get(signature)
    if (!current || term.tokenCount > current.tokenCount) byUnits.set(signature, term)
  }
  return [...byUnits.values()]
}

/**
 * A target token is distinctive when it shows up in no more rows than the
 * term does. Those tokens are the candidates for its rendering. Sharing one
 * means the rows still agree; a paraphrase that keeps it is not a warning.
 */
/** One key for the forms of a word: Период, Периода; 유효기간, 유효기간은. */
function wordKey(token: string, lang: Lang): string {
  const word = token.toLocaleLowerCase()
  if (lang === 'ru') return word.length > 4 ? word.slice(0, Math.max(4, word.length - 3)) : word
  if (lang === 'kr') return word.length > 2 ? word.replace(/(?:으로|에서|에게|은|는|을|를|이|가|의|에|로|와|과|도|만)$/u, '') : word
  return lang === 'en' ? word.replace(/s$/, '') : word
}

/** Japanese has no spaces, so pairs of characters stand in for words. */
function targetWords(text: string, lang: Lang): string[] {
  if (lang !== 'jp') return contentTokens(text, lang).map(token => wordKey(token, lang))
  return (text.match(/\p{Script=Han}{2,}|[\p{Script=Katakana}ー]{2,}|\p{Script=Latin}{2,}/gu) ?? [])
    .flatMap(run => /\p{Script=Latin}/u.test(run) ? [run.toLowerCase()] : Array.from({ length: run.length - 1 }, (_, i) => run.slice(i, i + 2)))
}

/**
 * Rows where a term is not worded as it usually is. The usual wording is the
 * target word found in most rows with the term and seldom elsewhere. With no
 * majority the term has no settled wording, so every row with it is returned.
 */
function oddRows(term: TermHit, keys: string[][], words: Set<string>[], freq: ReadonlyMap<string, number>): number[] {
  const rows = term.units
  const usualOf = (candidates: (row: number) => Iterable<string>) => {
    const counts = new Map<string, number>()
    for (const row of rows) for (const word of new Set(candidates(row))) counts.set(word, (counts.get(word) ?? 0) + 1)
    let usual = { word: '', count: 0 }
    for (const [word, count] of counts) {
      const elsewhere = ((freq.get(word) ?? 0) - count) / Math.max(1, words.length - rows.length)
      if (elsewhere <= 0.5 * count / rows.length && count > usual.count) usual = { word, count }
    }
    return usual
  }
  let usual = usualOf(row => words[row]!)
  if (usual.count === rows.length) {
    if (term.tokenCount < 2) return []
    // "Service Credit": one word is always there, so the word beside it decides.
    const anchor = usual.word
    usual = usualOf(row => keys[row]!.flatMap((word, i, all) => word === anchor ? [all[i - 1], all[i + 1]].filter(near => near !== undefined && near !== anchor) as string[] : []))
    return usual.count >= 3 && usual.count < rows.length && usual.count >= rows.length * 0.6 ? rows.filter(row => !words[row]!.has(usual.word)) : []
  }
  if (rows.length >= 3 && usual.count >= rows.length * 0.6) return rows.filter(row => !words[row]!.has(usual.word))
  return usual.count >= 2 && rows.length < 4 ? [] : rows
}

function termIssues(units: Unit[], pair: LangPair, settled: ReadonlySet<string>): ReviewIssue[] {
  const keys = units.map(unit => targetWords(unit.target, pair.target))
  const words = keys.map(row => new Set(row))
  const freq = new Map<string, number>()
  for (const row of words) for (const word of row) freq.set(word, (freq.get(word) ?? 0) + 1)
  const issues: ReviewIssue[] = []
  for (const term of collectTerms(units, pair.source)) {
    if (settled.has(term.display.toLocaleLowerCase())) continue
    const copied = term.units.filter((index) => (
      units[index].target.toLocaleLowerCase().includes(term.display.toLocaleLowerCase())
    ))
    const copiedSome = copied.length > 0 && copied.length < term.units.length
    // Either some rows keep the source word and others translate it, or the wording varies.
    const odd = copiedSome ? term.units : copied.length ? [] : oddRows(term, keys, words, freq)
    for (const index of odd) {
      pushIssue(issues, {
        blockIndex: units[index].blockIndex,
        kind: 'inconsistency',
        hard: false,
        message: `Possible inconsistency: ${term.display}`,
      })
    }
  }
  return issues
}

/** Letters that survive inflection: «Оборудование» → «оборудовани». A short
 * Russian word beside a longer one is dropped: "день" turns into "дней". */
function stems(phrase: string, lang: Lang): string[] {
  const words = tokensOf(phrase).map(word => word.toLocaleLowerCase())
  const long = lang === 'ru' ? words.filter(word => word.length > 4) : []
  return (long.length ? long : words).map(word => (
    lang === 'ru' && word.length > 4 ? word.slice(0, Math.max(4, word.length - 3)) : lang === 'en' ? word.replace(/s$/, '') : word
  ))
}

/** In a heading, "Equipment" may be capitalized without being the term. */
const isTitleCase = (text: string) => /[A-Z]/.test(text) && !/[.;:]\s*$/.test(text) && !/(?<![\p{L}’'])[a-z]{4,}/u.test(text)

/** Wording per term: agreed, or else read from the row that defines it. */
function termRenderings(units: Unit[], pair: LangPair, agreed?: readonly GlossaryEntry[]): Map<string, string> {
  const terms = agreed?.map(term => term.source) ?? definedTerms(units.map(unit => unit.source), pair.source)
  const renderings = new Map((agreed ?? []).filter(term => term.target.trim()).map(term => [term.source, term.target.trim()]))
  for (const unit of units) learnRenderings(unit.source, unit.target, terms, renderings)
  return renderings
}

/** Rows that use a defined term but not its agreed wording, or without one, not
 * the wording its definition was given. */
/** Names the term itself, not a longer name that starts with it ("Cloud Service Agreement"). */
function namesTerm(text: string, term: string, lang: Lang): boolean {
  if (lang === 'kr' || lang === 'jp') return text.includes(term)
  for (let at = text.indexOf(term); at >= 0; at = text.indexOf(term, at + term.length)) {
    // «Агентский договор» is not the term «Агент».
    if (!/^(?:\s\p{Lu}|ск\p{L})/u.test(text.slice(at + term.length))) return true
  }
  return false
}

function definedTermIssues(units: Unit[], pair: LangPair, renderings: ReadonlyMap<string, string>): ReviewIssue[] {
  const issues: ReviewIssue[] = []
  // Korean spacing varies: 비밀정보 and 비밀 정보 are one wording.
  const spaced = pair.target === 'kr' || pair.target === 'jp'
  const rows = units
    .filter(unit => unit.target.trim() && !isTitleCase(unit.source) && !inWrongLanguage(unit.target, unit.source, pair))
    .map(unit => ({ unit, target: spaced ? unit.target.replace(/\s/g, '') : unit.target.toLocaleLowerCase() }))
  for (const [term, rendering] of renderings) {
    const parts = spaced ? [rendering.replace(/\s/g, '')] : stems(rendering, pair.target)
    const used = rows.filter(row => namesTerm(row.unit.source, term, pair.source))
    const differ = used.filter(row => !parts.every(part => row.target.includes(part)))
    const definition = used.find(row => !differ.includes(row) && quotedTerms(row.unit.source, pair.source).includes(term))
    // When most rows disagree with the definition, the definition is the row to look at.
    const odd = definition && differ.length >= 3 && differ.length > used.length / 2
    for (const { unit } of odd ? [definition] : differ) {
      issues.push({
        blockIndex: unit.blockIndex,
        ...(unit.cell ? { cell: unit.cell } : {}),
        kind: 'inconsistency',
        hard: true,
        message: odd
          ? `Defined term “${term}” is “${rendering}” here but not in ${differ.length} other rows`
          : `Defined term “${term}” is not “${rendering}” here`,
      })
    }
  }
  return issues
}

export function reviewIssues(source: SourceBlock[], draft: SourceBlock[], pair: LangPair, terms?: readonly GlossaryEntry[]): ReviewIssue[] {
  const units = unitsOf(source, draft)
  const renderings = termRenderings(units, pair, terms)
  const issues: ReviewIssue[] = []
  const checked: typeof lastChecked = new Map()
  for (const unit of units) {
    const key = JSON.stringify([pair.source, pair.target, unit.source, unit.target])
    const found = checked.get(key) ?? lastChecked.get(key) ?? rowIssues(unit, pair)
    checked.set(key, found)
    for (const issue of found) pushIssue(issues, { ...issue, blockIndex: unit.blockIndex, cell: unit.cell })
  }
  // The second reader asks about single rows in between; they must not push the document out.
  if (units.length > 1) lastChecked = checked
  const same = issues.filter(issue => issue.kind === 'unchanged')
  if (same.length) {
    // "Keep names as written" leaves a name row as it is; the same name then stands inside other translated rows too.
    const names = new Set(findNames(units.map(unit => unit.source), pair.source))
    const kept = new Set(units.filter(unit => names.has(unit.source.trim()) && units.some(other => other.source !== unit.source && other.source.trim() !== other.target.trim() && other.target.includes(unit.source.trim())))
      .map(unit => `${unit.blockIndex} ${unit.cell?.row} ${unit.cell?.column}`))
    for (const issue of same) if (kept.has(`${issue.blockIndex} ${issue.cell?.row} ${issue.cell?.column}`)) issues.splice(issues.indexOf(issue), 1)
  }
  for (const unit of units) for (const issue of scriptIssues(unit)) pushIssue(issues, issue)
  for (const issue of definedTermIssues(units, pair, renderings)) pushIssue(issues, issue)
  const settled = new Set([...renderings.keys()].map(term => term.toLocaleLowerCase()))
  for (const issue of termIssues(units, pair, settled)) pushIssue(issues, issue)
  return issues
}
