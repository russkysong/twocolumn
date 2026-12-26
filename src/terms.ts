import type { Lang, LangPair } from './langs'
import { definedTerms, learnRenderings, MAX_GLOSSARY_ENTRIES, type GlossaryEntry } from './glossary'
import { findNames, protectNames } from './name-guard'

/**
 * One wording per party and defined term, settled before translation starts.
 * A party gets a standard rendering; any other term has an empty target until
 * the row that defines it is translated. The user may change either.
 */

/** `said` is how a source names the party. `synonyms` are the words a model uses
 * for the same side of the deal; a word that can also mean somebody else
 * ("customer", "provider") is left out. */
interface Party {
  said: Record<Lang, string[]>
  render: Record<Lang, string>
  /** Source languages where the word is common outside contracts, so it counts
   * only where the document defines it: 차주 is also "next week". */
  everyday: readonly Lang[]
}
const party = (kr: string, en: string, ru: string, jp: string, everyday: readonly Lang[] = []): Party => {
  const said = { kr: kr.split('|'), en: en.split('|'), ru: ru.split('|'), jp: jp.split('|') }
  return { said, render: { kr: said.kr[0]!, en: said.en[0]!, ru: said.ru[0]!, jp: said.jp[0]! }, everyday }
}
const ANY: readonly Lang[] = ['kr', 'en', 'ru', 'jp']
const PARTIES: Party[] = [
  party('공급자|공급인|공급사', 'Supplier', 'Поставщик', '供給者|サプライヤー'),
  party('매도인|판매자|판매인', 'Seller|Vendor', 'Продавец', '売主|販売者'),
  party('구매자|구매인', 'Buyer|Purchaser', 'Покупатель', '購入者|購買者|バイヤー'),
  party('매수인', 'Buyer', 'Покупатель', '買主|買受人'),
  party('임대인', 'Lessor|Landlord', 'Арендодатель|Наймодатель', '賃貸人'),
  party('임차인', 'Lessee|Tenant', 'Арендатор|Наниматель', '賃借人'),
  party('대주', 'Lender', 'Займодавец|Заимодавец', '貸主', ['kr']),
  party('차주', 'Borrower', 'Заемщик|Заёмщик', '借主', ['kr']),
  party('채권자', 'Creditor', 'Кредитор', '債権者'),
  party('채무자', 'Debtor', 'Должник', '債務者'),
  party('보증인', 'Guarantor', 'Поручитель', '保証人'),
  party('양도인', 'Assignor', 'Цедент', '譲渡人'),
  party('양수인', 'Assignee', 'Цессионарий', '譲受人'),
  party('고객|고객사', 'Customer|Client', 'Заказчик', '顧客', ANY),
  party('제공자|제공사', 'Provider', 'Поставщик', '提供者', ANY),
  party('발주자|도급인', 'Customer', 'Заказчик', '発注者|注文者', ANY),
  party('수급인|수급자', 'Contractor', 'Подрядчик|Исполнитель', '請負人|受注者'),
  party('사용자', 'Employer', 'Работодатель', '使用者', ANY),
  party('근로자', 'Employee', 'Работник', '労働者', ANY),
]
const SYNONYMS: Record<Lang, string[]>[] = [
  { kr: ['공급자', '공급인', '공급사', '공급업자', '공급업체', '매도인', '매도자', '판매자', '판매인'], en: ['Supplier', 'Seller', 'Vendor'], ru: ['Поставщик', 'Продавец'], jp: ['供給者', '供給業者', '供給元', '供与者', '売主', '売り主', '販売者', 'サプライヤー'] },
  { kr: ['구매자', '구매인', '매수인', '매수자'], en: ['Buyer', 'Purchaser'], ru: ['Покупатель'], jp: ['購入者', '購買者', '買主', '買い主', '買付者', '買付人', '買受人', 'バイヤー'] },
  { kr: ['제공자', '제공사', '제공업체', '공급자'], en: ['Provider', 'Supplier'], ru: ['Поставщик', 'Провайдер', 'Исполнитель'], jp: ['提供者', '提供元', '供給者', 'プロバイダー', 'プロバイダ'] },
  { kr: ['고객', '고객사', '구매자'], en: ['Customer', 'Client'], ru: ['Заказчик', 'Клиент', 'Покупатель'], jp: ['顧客', 'お客様', '購入者', 'カスタマー'] },
  { kr: ['임대인', '임대자'], en: ['Lessor', 'Landlord'], ru: ['Арендодатель', 'Наймодатель'], jp: ['賃貸人', '賃貸者'] },
  { kr: ['임차인', '임차자'], en: ['Lessee', 'Tenant'], ru: ['Арендатор', 'Наниматель'], jp: ['賃借人', '賃借者'] },
]
/** Terms with one accepted legal rendering. */
const FIXED: Record<Lang, string>[] = [
  { kr: '영업일', en: 'Business Day', ru: 'Рабочий день', jp: '営業日' },
  { kr: '비밀정보', en: 'Confidential Information', ru: 'Конфиденциальная информация', jp: '秘密情報' },
]

/** Taking delivery after a check. Local models write "receipt" for it, which moves the payment and warranty dates. */
const ACCEPTANCE: Partial<Record<Lang, RegExp>> = {
  en: /(?:days?|months?|date|upon|after|following|certificate) (?:of |after |from |following )?(?:the )?(?:final )?acceptance\b|^(?:.*\()?acceptance\)?$/im,
  kr: /검수/u,
  jp: /検収/u,
  ru: /(?:дн\p{L}+|дат\p{L}+|после|акт\p{L}*) (?:окончательной )?(при[её]мки)|(?:^|\. )(При[её]мка)/iu,
}
const OFFER = /acceptance of (?:(?:this|the|an|any|these) )?(?:offer|terms|agreement|order|conditions)/i
const ACCEPTED: Partial<Record<Lang, string>> = { kr: '검수', jp: '検収' }
function acceptance(texts: readonly string[], { source, target }: LangPair): GlossaryEntry[] {
  const said = ACCEPTANCE[source]
  const wording = ACCEPTED[target]
  if (!said || !wording || texts.some(text => OFFER.test(text))) return []
  const found = texts.map(text => text.match(said)).find(Boolean)
  return found ? [{ source: ACCEPTED[source] ?? (source === 'en' ? 'acceptance' : /ё/iu.test(found[0]) ? 'приёмка' : 'приемка'), target: wording }] : []
}

const MIN_PARTY_ROWS = 3
/** "… the Customer pays": a capital inside an English or Russian sentence marks
 * a defined party even where the definition itself is missing. */
const capitalizedInside = (text: string, word: string) => new RegExp(`\\p{Ll}[,;)’']?\\s(?:the\\s)?${escape(word.slice(0, -1))}`, 'u').test(text)
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---------- Russian case endings ----------

/** Nominative, genitive/accusative, dative, instrumental, prepositional. */
function declined(noun: string): string[] | null {
  if (/\s/.test(noun)) return null
  if (/тель$/iu.test(noun)) { const s = noun.slice(0, -1); return [noun, `${s}я`, `${s}ю`, `${s}ем`, `${s}е`] }
  if (/(?:в)ец$/iu.test(noun)) { const s = noun.slice(0, -2); return [noun, `${s}ца`, `${s}цу`, noun === 'Продавец' ? `${s}цом` : `${s}цем`, `${s}це`] }
  if (/(?:к|ор|ер|ент)$/iu.test(noun)) return [noun, `${noun}а`, `${noun}у`, `${noun}ом`, `${noun}е`]
  return null
}

/** What may follow a Korean noun without making it another word: 구매자재 is
 * not a buyer and 대주주 is not a lender. */
const KOREAN_END = '(?![가-힣])|(?=은|는|이|가|을|를|의|에|께|와|과|로|으로|도|만|및|측|들|한테|부터|까지|나|라|란|며|인|임|별|간|또는|보다|마다|처럼)'
const finders = new Map<string, RegExp>()
/** Finds a party word as a whole word, in any case form it can take. */
function finder(word: string, lang: Lang): RegExp {
  const key = `${lang}:${word}`
  const found = finders.get(key) ?? buildFinder(word, lang)
  finders.set(key, found)
  return found
}
function buildFinder(word: string, lang: Lang): RegExp {
  if (lang === 'ru') return new RegExp(`(?<!\\p{L})(?:${(declined(word) ?? [word]).map(escape).join('|')})(?!\\p{L})`, 'giu')
  if (lang === 'en') return new RegExp(`\\b${escape(word)}(?=s?\\b)`, 'gi')
  if (lang === 'kr') return new RegExp(`(?<![가-힣])${escape(word)}(?:${KOREAN_END})`, 'gu')
  return new RegExp(`(?<!\\p{Script=Han})${escape(word)}`, 'gu')
}
const times = (text: string, word: string, lang: Lang) => [...text.matchAll(finder(word, lang))].length

// ---------- the list ----------

/** Parties and defined terms of one document. An empty target is learnt later. */
export function documentTerms(texts: readonly string[], pair: LangPair, keepNames = false): GlossaryEntry[] {
  const { source, target } = pair
  const names = keepNames ? findNames([...texts], source) : []
  // A kept name is never translated, so it is not a term.
  const plain = names.length ? texts.map(text => protectNames(text, names, 0).body) : [...texts]
  const quoted = definedTerms(plain, source).filter(term => !term.includes('⟦'))
  const parties: GlossaryEntry[] = []
  const sale = plain.some(text => ['Seller', 'Продавец'].some(word => times(text, word, source) > 0))
  for (const entry of PARTIES) {
    for (const word of entry.said[source]) {
      if (parties.some(p => p.source === word)) continue
      const isQuoted = quoted.includes(word)
      const rows = isQuoted ? 0 : plain.filter(text => (source === 'en' || source === 'ru' ? text.includes(word.slice(0, -2)) : true) && times(text, word, source) > 0).length
      const marked = !isQuoted && (source === 'en' || source === 'ru') && plain.filter(text => capitalizedInside(text, word) && times(text, word, source) > 0).length >= MIN_PARTY_ROWS
      if (!isQuoted && !marked && (entry.everyday.includes(source) || rows < MIN_PARTY_ROWS)) continue
      const isBuyer = word === 'Buyer' || word === 'Покупатель'
      // Korean and Japanese name the buyer differently opposite a seller.
      const rendering = isBuyer && sale && (target === 'kr' || target === 'jp') ? { kr: '매수인', jp: '買主' }[target] : entry.render[target]
      parties.push({ source: word, target: rendering })
    }
  }
  const taken = new Set(parties.map(p => p.source))
  const rest = quoted.filter(term => !taken.has(term) && !(source === 'en' && taken.has(term.replace(/s$/, '')))).map(term => ({
    source: term,
    target: FIXED.find(row => row[source].toLocaleLowerCase() === term.toLocaleLowerCase())?.[target] ?? '',
  }))
  const known = new Set(quoted.map(term => term.toLocaleLowerCase()))
  const fixed = acceptance(plain, pair).filter(term => !known.has(term.source))
  return [...parties, ...fixed, ...rest].slice(0, MAX_GLOSSARY_ENTRIES)
}

/** The list with its empty wordings read from rows already translated. */
export function filledTerms(terms: readonly GlossaryEntry[], sources: readonly string[], drafts: readonly string[]): GlossaryEntry[] {
  const known = new Map(terms.filter(term => term.target.trim()).map(term => [term.source, term.target.trim()]))
  sources.forEach((source, i) => learnRenderings(source, drafts[i] ?? '', terms.map(term => term.source), known))
  return terms.map(term => ({ source: term.source, target: known.get(term.source) ?? '' }))
}

// ---------- holding a row to the list ----------

const PARTICLES: [string, string][] = [['은', '는'], ['이', '가'], ['을', '를'], ['과', '와'], ['으로', '로'], ['이나', '나'], ['이며', '며'], ['이라', '라'], ['이란', '란']]
function withParticle(word: string, particle: string): string {
  const pair = PARTICLES.find(forms => forms.includes(particle))
  const last = word.codePointAt(word.length - 1)! - 0xac00
  if (!pair || last < 0 || last > 11171) return particle
  const final = last % 28
  return final && !(pair[0] === '으로' && final === 8) ? pair[0] : pair[1]
}

/**
 * Put the agreed party name where the translation used a synonym for the same
 * side. Never touches the other side's name: Buyer for Supplier is a wrong
 * translation for the reader to see, not a wording to tidy. It stops once the
 * translation names the party as often as the source does.
 */
export function settleParties(source: string, translation: string, terms: readonly GlossaryEntry[], pair: LangPair): string {
  const lang = pair.target
  let out = translation
  for (const term of terms) {
    const wording = term.target.trim()
    if (!wording || !PARTIES.some(p => p.said[pair.source].includes(term.source))) continue
    const side = SYNONYMS.find(words => words[pair.source].includes(term.source))
    // Two words for one side in the document ("Supplier" and "Seller") may be two parties.
    const alone = !side || terms.filter(other => side[pair.source].includes(other.source)).length === 1
    const own = finder(wording, lang)
    const exact = () => [...out.matchAll(own)].filter(m => m[0].charAt(0) === wording.charAt(0)).length
    let missing = times(source, term.source, pair.source) - exact()
    if (missing <= 0) continue
    const others = alone ? side?.[lang].filter(word => word !== wording && !terms.some(other => other.target === word)) ?? [] : []
    // The word may also have been left in the source language, or lost its capital.
    for (const word of [wording, term.source, ...others]) {
      const forms = lang === 'ru' ? declined(word) : null
      const agreed = lang === 'ru' ? declined(wording) : null
      const re = lang === 'kr'
        ? new RegExp(`${finder(word, lang).source}(?:([”"’'」』»]?)(은|는|이|가|을|를|과|와|으로|로|이나|나|이며|며|이라(?=고|는|[^가-힣]|$)|라(?=고|는|[^가-힣]|$)|이란|란)(?=부터|서|고(?<=라고)|는(?<=라는)|[^가-힣]|$))?`, 'gu')
        : finder(word, word === term.source ? pair.source : lang)
      out = out.replace(re, (found: string, ...rest: unknown[]) => {
        const [quote, particle] = lang === 'kr' && typeof rest[1] === 'string' ? [String(rest[0] ?? ''), rest[1]] : ['', '']
        const bare = found.slice(0, found.length - quote.length - particle.length)
        if (missing <= 0 || (word === wording && bare.charAt(0) === wording.charAt(0))) return found
        let next = wording
        if (lang === 'ru' && word !== term.source) {
          const at = forms?.findIndex(form => form.toLocaleLowerCase() === found.toLocaleLowerCase()) ?? -1
          if (at < 0 || !agreed) return found
          next = agreed[at]!
        }
        missing--
        if (bare.length > 1 && bare !== bare.toLocaleLowerCase() && bare === bare.toLocaleUpperCase()) next = next.toLocaleUpperCase()
        return next + quote + (particle && withParticle(next, particle))
      })
    }
  }
  // "a Vendor" may have become "a Assignor".
  return lang === 'en' && out !== translation ? out.replace(/\b([Aa])(n?) (?=[A-Z])(\p{L}+)/gu, (found, a: string, _n: string, word: string) => (
    terms.some(term => term.target.trim().startsWith(word)) ? `${a}${/^[AEIO]/.test(word) ? 'n' : ''} ${word}` : found
  )) : out
}

const WON = { en: 'won', ru: 'вон', jp: 'ウォン' }

/** "480,000,000 원" left in a Japanese, Russian or English draft gets that language's word. */
export function settleCurrency(source: string, translation: string, target: Lang): string {
  if (target === 'kr' || !/원|₩|KRW|\bwon\b|(?<!\p{L})вон(?!\p{L})|ウォン/iu.test(source)) return translation
  return translation.replace(/(\d)(\s*)원(?![가-힣])/gu, (_, digit: string) => `${digit}${target === 'jp' ? '' : ' '}${WON[target]}`)
}
