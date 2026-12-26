import type { MtLang } from './mt-rules'

/** Cosmetic placeholder changes are safe only when the source has no competing numeric brackets. */
export function normalizeProtectedPlaceholders(output: string, source: string): string {
  if (!/⟦\d+⟧/.test(source) || /\[\s*\d+\s*\]/.test(source)) return output
  const ids = new Set([...source.matchAll(/⟦(\d+)⟧/g)].map(match => match[1]))
  return output.replace(/(?:⟦|\[)\s*([0-9０-９]+)\s*(?:⟧|\])/g, (whole, digits: string) => {
    const id = digits.normalize('NFKC')
    return ids.has(id) ? `⟦${id}⟧` : whole
  })
}

const SMALL_NUMBERS = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen']
const RUSSIAN_NUMBERS = ['од(?:ин|на|но|ного|ной|ному|ном|ним|ну)|перв\\p{L}+', 'дв(?:а|е|ух|ум|умя)|втор\\p{L}+', 'тр(?:и|[её]х|[её]м|емя)|трет\\p{L}+', 'четыр(?:е|[её]х|[её]м|ьмя)|четв[её]рт\\p{L}+', 'пят(?:ь|и|ью|\\p{L}{2,3})', 'шест(?:ь|и|ью|\\p{L}{2,3})', 'сем(?:ь|и|ью)|седьм\\p{L}+', 'вос(?:емь|ьми|емью|ьм\\p{L}+)', 'девят(?:ь|и|ью|\\p{L}{2,3})', 'десят(?:ь|и|ью|\\p{L}{2,3})', 'одиннадцат\\p{L}+', 'двенадцат\\p{L}+']
  .map(words => new RegExp(`(?<!\\p{L})(?:${words})(?!\\p{L})`, 'iu'))
/** «шестимесячный», «по двое». */
const RUSSIAN_PREFIXES = ['', 'одно', 'двух|дву', 'тр[её]х', 'четыр[её]х', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти']
  .map((start, n) => n ? new RegExp(`(?<!\\p{L})(?:(?:${start})(?:дневн|недельн|месячн|летн|часов|кратн|сторонн)${n === 2 ? '|двое|вдво[её]м|дважды' : n === 3 ? '|трое|втро[её]м|трижды' : ''})`, 'iu') : /(?!)/)
const KOREAN_NUMBERS = ['(?:한|첫)', '두', '(?:세|석)', '(?:네|넉)', '다섯', '여섯', '일곱', '여덟', '아홉', '열', '열한', '열두']
  .map(word => new RegExp(`(?<![가-힣])${word}\\s?(?:명|분(?!의)|사람|개|건|번|차례|달|해|시간|가지|대(?![가-힣])|곳|부(?![가-힣])|주(?![가-힣])|배(?![가-힣])|장(?![가-힣])|쪽|군데|마리|회|살|종|통|잔|벌|척|채)`, 'u'))
const KOREAN_DAYS: Record<number, RegExp> = { 1: /하루/u, 2: /이틀/u, 3: /사흘/u, 4: /나흘/u, 5: /닷새/u, 6: /엿새/u, 7: /이레|일주일/u, 10: /열흘/u, 15: /보름/u }
const TENS = ['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
const ORDINALS = ['zeroth','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth']
const TENS_ORDINALS = ['','','twentieth','thirtieth','fortieth','fiftieth','sixtieth','seventieth','eightieth','ninetieth']
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December']
export function normalizeNumberGrouping(text: string): string {
  return text.normalize('NFKC')
    .replace(/\d{1,3}(?:,\d{3})+/g, value => value.replace(/,/g, ''))
    .replace(/((?:\b(?:USD|KRW|JPY|RUB|EUR|GBP)|[$€£¥₩₽])\s*)(\d{1,3}(?: \d{3})+)/gi,
      (_, currency: string, value: string) => currency + value.replace(/ /g, ''))
    .replace(/\d{1,3}(?:[ \u00a0]\d{3})+(?=\s*(?:\([^()]{1,100}\)\s*)?(?:원|달러|엔|円|руб|вон|иен|доллар|грн|rou?bles?|dollars?|won|yen))/gi, value => value.replace(/[ \u00a0]/g, ''))
}
const asciiNumbers = (text: string) => normalizeNumberGrouping(text)
  .replace(/(\d+(?:[.,]\d+)?)\s*(млн|миллион[а-я]*|тыс\.?)(?![а-я])/gi,
    (_, amount: string, unit: string) => String(Number(amount.replace(',', '.')) * (/^тыс/i.test(unit) ? 1000 : 1_000_000)))
  .replace(/(\d+(?:\.\d+)?)\s*([만億억万])(?:\s*(\d{1,4})(?!\d))?/g,
    (_, amount: string, unit: string, tail: string) => String(Number(amount) * (/[억億]/.test(unit) ? 100_000_000 : 10_000) + Number(tail ?? 0)))
const occurrences = (text: string, expression: RegExp) => [...text.matchAll(expression)].length

/** The same number written with other separators: 1,200 / 1 200 / 1200. */
export function hasGroupedNumber(value: string, text: string): boolean {
  const digits = value.replace(/[, ]/g, '')
  if (!/^\d{4,}$/.test(digits)) return false
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '[, ]?')
  return new RegExp(`(?<!\\d)(?<!\\d[, ])${grouped}(?![, ]?\\d)`).test(text.normalize('NFKC'))
}

/** Minutes past midnight for each clock time, so 2:00 p.m., 14:00, 오후 2시
 * and 午後2時 compare equal. */
const CLOCK = /(오전|오후|午前|午後)?\s*(?<!\d)(\d{1,2})(?:\s*(?::|시|時)\s*(\d{2})(?!\d)\s*[분分]?|\s*(?:시|時)(?!\s*간|間)|(?=\s*[ap]\.?m\b))\s*([ap])?(?:\.?m\b\.?)?/giu
export function clockTimes(text: string): { minutes: number; text: string }[] {
  return [...text.normalize('NFKC').matchAll(CLOCK)].map(match => {
    const pm = /오후|午後/.test(match[1] ?? '') || /p/i.test(match[4] ?? '')
    const am = /오전|午前/.test(match[1] ?? '') || /a/i.test(match[4] ?? '')
    const hour = Number(match[2])
    return { minutes: (pm && hour < 12 ? hour + 12 : am && hour === 12 ? 0 : hour) * 60 + Number(match[3] ?? 0), text: match[0] }
  })
}

/** Source without the clock times the output keeps in another notation. */
export function withoutKeptTimes(source: string, output: string): string {
  const kept = new Set(clockTimes(output).map(time => time.minutes))
  return clockTimes(source).filter(time => kept.has(time.minutes))
    .reduce((text, time) => text.replace(time.text, ' '), source.normalize('NFKC'))
}

function preservesNumber(value: string, source: string, output: string, target: MtLang): boolean {
  if (numberKeptAsDigits(value, output)) return true
  if (numberInWords(value, source, output, target)) return true
  const n = Number(value)
  // Case matters: "may" is a verb, "May" and "MAY" are the month.
  return target === 'en' && n >= 1 && n <= 12 && new RegExp(`(?<!\\d)${value}\\s*[월月]`).test(source)
    && new RegExp(`\\b(?:${MONTHS[n - 1]}|${MONTHS[n - 1]!.toUpperCase()})\\b`).test(output)
}

export function numberKeptAsDigits(value: string, output: string): boolean {
  if (hasGroupedNumber(value, output)) return true
  const numbers = asciiNumbers(output).match(/\d+(?:\.\d+)?/g) ?? []
  return numbers.some(number => number === value || (!/^0\d/.test(value) && Number(number) === Number(value)))
}

/** "seven", "seventh", «семь», or "per day" for 1일당. Months are separate. */
export function numberInWords(value: string, source: string, output: string, target: MtLang): boolean {
  const n = Number(value)
  if (n === 1.5 && /полутор|one and a half|한 배 반/iu.test(output)) return true
  if (n === 1 && /(?<![\d.,])1\s*(?:\p{L}{1,3}?\s?(?:당(?![가-힣])|に?つき|当たり|あたり))/u.test(source) && /\b(?:per|each|every|an?)\b|кажд|за од[ин]|\sв (?:день|час|месяц|год|неделю)|당(?![가-힣])|마다|각|ごと|につき|当たり|あたり|毎/iu.test(output)) return true
  // "1년간" is "в течение года".
  if (n === 1 && /(?<![\d.,])1\s*(?:년|年|개월|か月|ヶ月|주|週)/u.test(source) && /\b(?:the|a|an|preceding|previous|following|next) (?:year|month|week)\b|(?<!\d\s?)(?<!\p{L})(?:года?|месяца?|недел[июья])(?!\p{L})/iu.test(output)) return true
  // "나머지 1개" is "the remaining key".
  if (n === 1 && /(?:나머지|남은|残り)\s*(?:の)?\s*1\s*[\p{L}]/u.test(source) && /\bremaining\b|\blast\b|оставш|последн/iu.test(output)) return true
  if (target === 'ru') return (RUSSIAN_NUMBERS[n - 1]?.test(output) ?? false) || (RUSSIAN_PREFIXES[n]?.test(output) ?? false)
  if (target === 'kr') return (KOREAN_NUMBERS[n - 1]?.test(output) ?? false) || (new RegExp(`(?<!\\d)${n}\\s*(?:日|days?\\b|дн)`, 'iu').test(source) && (KOREAN_DAYS[n]?.test(output) ?? false))
  if (target !== 'en') return false
  if (!Number.isInteger(n) || n < 0 || n > 99) return false
  const word = n < 20 ? SMALL_NUMBERS[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? `[ -]${SMALL_NUMBERS[n % 10]}` : ''}`
  const ordinal = n < 20 ? (ORDINALS[n] ?? `${word}th`) : n % 10 ? `${TENS[Math.floor(n / 10)]}[ -]${ORDINALS[n % 10]}` : TENS_ORDINALS[Math.floor(n / 10)]
  if (new RegExp(`\\b(?:${word}|${ordinal}${n === 1 ? '|once' : n === 2 ? '|twice|pairs?' : ''})\\b`, 'i').test(output)) return true
  // "1일당 0.1%" is "0.1% per day": the 1 of a per-unit rate has no English digit.
  if (n === 1 && /(?<![\d.])1\s*(?:일|개월|달|년|주|회|시간|인|명|건)\s*당/.test(source)
    && /\b(?:per|each|every|a|an)\s+(?:(?:calendar|business)\s+)?(?:day|month|year|week|time|occasion|hour|person|case)\b|\b(?:daily|monthly|annually|yearly|weekly|hourly)\b|\bper\s+(?:diem|annum|capita)\b/i.test(output)) return true
  return false
}

/** High-confidence losses only. These checks do not certify semantic equivalence. */
export function translationFidelityFailures(source: string, output: string, from: MtLang, to: MtLang): string[] {
  const failures: string[] = []
  const normalized = normalizeProtectedPlaceholders(output, source)
  const placeholders = (text: string) => (text.match(/⟦\d+⟧/g) ?? []).sort().join('|')
  if (placeholders(source) !== placeholders(normalized)) failures.push('protected identifiers changed')
  if (occurrences(source, /\.{3,}|…/g) !== occurrences(output, /\.{3,}|…/g)) failures.push('literal ellipsis changed')
  const numericSource = asciiNumbers(withoutKeptTimes(source.replace(/⟦\d+⟧/g, ''), normalized))
  // Short spelled-out numerals are parsed only for the evaluated Korean/English routes.
  const koreanEnglish = (from === 'en' && to === 'kr') || (from === 'kr' && to === 'en')
  if ((numericSource.match(/\d+(?:\.\d+)?/g) ?? []).some(value => (koreanEnglish || Number(value) >= 1000) && !preservesNumber(value, source, normalized.replace(/⟦\d+⟧/g, ''), to))) failures.push('number or reference missing')
  const contacts = source.match(/[A-Z0-9_.+-]+@[A-Z0-9.-]+\.[A-Z]+|\b\d{3}-\d{3}-\d{4}\b/gi) ?? []
  if (contacts.some(value => !output.includes(value))) failures.push('contact detail missing')
  if (from === 'en' && to === 'kr') {
    for (const match of source.matchAll(/more\s+than\s+(?:[a-z-]+\s+){0,5}(?:\((\d+)\)|(?<!\d)(\d+))(?:\s*\(\d+\))?\s+(?:calendar\s+)?days\b/gi)) {
      const days = match[1] ?? match[2]
      const inclusiveSource = new RegExp(`(?:at least|no fewer than)\\s+(?:[a-z-]+\\s+){0,5}\\(?${days}\\)?(?!\\d)|\\b${days}\\s+days?\\s+or more`, 'i').test(source)
      const strictTarget = new RegExp(`(?<!\\d)${days}\\s*일(?:을)?\\s*초과`).test(output)
      if (!inclusiveSource && !strictTarget && new RegExp(`(?<!\\d)${days}\\s*일\\s*(?:이상|이내|이하|미만)`).test(output)) failures.push('strict threshold changed')
    }
    if (/\buntil resolution\b/i.test(source) && !/해결|해소|종결|분쟁.{0,10}(?:끝|중|진행|동안)/.test(output)) failures.push('resolution endpoint missing')
    if (/%/.test(source) && /\binterest\b/i.test(source) && /\b(?:annual|annually|per year|per annum|yearly)\b/i.test(source) && !/연\s*(?:\d|이자|이율|금리)|연간|매년|매해|1년|연율|연이율|연리/.test(output)) failures.push('annual interest qualifier missing')
    if (/\bbefore renewal\b/i.test(source) && !/갱신|연장|재계약|새\s*계약/.test(output)) failures.push('renewal timing anchor missing')
    if (/\bprior\s+written\s+(?:consent|approval)\b/i.test(source) && !/사전|미리/.test(output)) failures.push('prior consent changed')
    if (/\bundisputed\b/i.test(source) && !/(?:다툼|분쟁|이의|이견|논란|논쟁|쟁점).{0,14}(?:없|않|아니)|미분쟁|비분쟁/.test(output)) failures.push('undisputed condition missing')
    if (/\binvoices?\b/i.test(source) && !/청구서|송장|인보이스/.test(output)) failures.push('invoice changed')
    if (occurrences(source, /\bbusiness\s+days?\b/gi) > occurrences(output, /영업일/g) && !/(?:모두|둘 다|각각|전부).{0,18}영업일\s*(?:기준|단위)/.test(output)) failures.push('business day qualifier missing')
    if (occurrences(source, /\bcalendar\s+days?\b/gi) > occurrences(output, /역일|달력\s*(?:일|날짜)|캘린더\s*데이/g) && !/(?:모두|둘 다|각각|전부).{0,18}(?:역일|달력일)\s*(?:기준|단위)/.test(output)) failures.push('calendar day qualifier missing')
    if (/\bwhichever\s+is\s+later\b/i.test(source) && (!/늦|나중/.test(output) || (/\bdue\b/i.test(source) && !/기한|제출|지급|납부/.test(output)))) failures.push('later deadline missing')
    if (/[가-힣]{2,}항공(?:은|는|이|가|의|에)|항공사/.test(output) && !/\bair(?:lines?|ways?|craft|ports?)?\b|aeronaut|aerospace|aviation|flight|carrier/i.test(source)) failures.push('airline identity invented')
  }
  if (from === 'kr' && to === 'en') {
    for (const match of source.matchAll(/(\d+)\s*일(?:을)?\s*초과/g)) {
      if (!new RegExp(`(?:최소\\s*${match[1]}\\s*일|(?<!\\d)${match[1]}\\s*일\\s*이상)`).test(source) && new RegExp(`\\b(?:at least|no fewer than)\\s+${match[1]}\\s+days?\\b|\\b${match[1]}\\s+days?\\s+or more\\b`, 'i').test(output)) failures.push('strict threshold changed')
    }
    if (occurrences(source, /영업일/g) > occurrences(output, /\bbusiness\s+days?\b/gi) && !/\b(?:both|all)\b.{0,35}\b(?:in|as) business days\b/i.test(output)) failures.push('business day qualifier missing')
    if (occurrences(source, /역일/g) > occurrences(output, /\bcalendar\s+days?\b/gi) && !/\b(?:both|all)\b.{0,35}\b(?:in|as) calendar days\b/i.test(output)) failures.push('calendar day changed')
    if (/(?:지급|지불|대금).{0,80}보류할\s*수\s*있/.test(source) && !/\b(?:may|can|permitted|entitled|allowed|right)\b.{0,90}\b(?:withhold|defer|delay|suspend|retain|postpone|put on hold)|\b(?:withheld|deferred|delayed|suspended|postponed|put on hold)\b|\bneed not pay\b/i.test(output)) failures.push('withholding permission missing')
    if (/연체료|지체료|지연료/.test(source) && !/청구서|송장|인보이스|전표|invoice/i.test(source) && /\b(?:shall|must)\b.{0,35}\bpay(?:ment)?\b.{0,80}\binvoice\b|\bpayment shall be made\b.{0,100}\binvoice\b/i.test(output)) failures.push('invoice payment obligation invented')
    if (/이자/.test(source) && /\blate(?:\s+payment)?\s+(?:fees?|charges?)\b/i.test(output) && !/\binterest\b/i.test(output)) failures.push('interest charge changed')
    if (/연체료|지체료|지연료/.test(source) && !/\blate(?:\s+payment)?\s+(?:fees?|charges?|penalt(?:y|ies))\b|\bpenalt(?:y|ies)\b/i.test(output)) failures.push('late fee consequence missing')
  }
  return failures
}

export function accuracyInstructions(source: MtLang, target: MtLang, text: string): string[] {
  const rules = ['- Copy protected identifiers such as ⟦0⟧ exactly once per source occurrence. Never rename, expand, omit or reorder who sends to whom.', '- Retain literal ellipses, every reference number and the final clause. Do not append a separate amount merely to repeat a number.']
  if (source === 'en' && target === 'kr') {
    if (/more than|at least|no more than/i.test(text)) rules.push('- Keep strict and inclusive boundaries distinct: more than N = N 초과, never N 이내; at least N = N 이상; no more than N = N 이하. Preserve exceptions at the exact boundary.')
    if (/undisputed|invoices?/i.test(text)) rules.push('- invoice = 청구서/송장, never 영수증; undisputed = 다툼이 없는, never 불합리한 or 불복종한. Preserve permission to withhold only the disputed portion.')
    if (/prior\s+written/i.test(text)) rules.push('- prior written consent/approval = 사전 서면 동의/승인; retain 사전 explicitly.')
    if (/business\s+day|calendar\s+day/i.test(text)) rules.push('- Business Day = 영업일; Calendar Day = 역일. Repeat the correct defined day type at every operative deadline.')
    if (/extent|whichever|negligence/i.test(text)) rules.push('- Preserve proportional scope (과실로 발생한 범위에서만), causation, and the later-of deadline (더 늦은 날까지 제출/지급). Do not weaken a due date into a description.')
    rules.push('- Transliterate fictional party names faithfully; do not invent an airline, industry or company identity. Preserve the explicit recipient with 에게/에.')
  }
  if (source === 'kr' && target === 'en') rules.push('- 영업일 = Business Day; 역일 = Calendar Day, never non-business day. 연체료 = late fee, not default status; 이자 = interest, not a late fee. 보류할 수 있다 = may withhold/defer: keep this permission and its entire sentence. Preserve every occurrence and its operative deadline.')
  return rules
}

/** Only normalize the recipient label when the source cannot mean licensor. */
export function repairDeepLTerms(text: string, source: string, from: MtLang, to: MtLang): string {
  if (from !== 'en' || to !== 'kr' || !/\blicensee\b/i.test(source) || /\b(?:licensors?|grantors?|licens(?:e|ing)[ -]+(?:givers?|issuers?|owners?))\b/i.test(source)) return text
  return text.replace(/라이[선센]스\s*(?:수여자|공여자|제공자|보유자|소지자|소유자|수취인|취득자)|라이센서|피면허인|면허\s*(?:소지자|보유자|취득자|수여자|수취인|권자)|허가권자/g, '라이선스 취득자')
    .replace(/라이선스 취득자(은|을|과|으로|이)(?=\s|$|[.,;:!?()])/g, (_, particle: string) => {
      const particles: Record<string, string> = { 은: '는', 을: '를', 과: '와', 으로: '로', 이: '가' }
      return '라이선스 취득자' + particles[particle]
    })
}

function koreanNumber(word: string): number | null {
  const native: Record<string, number> = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 }
  if (word in native) return native[word]!
  const digits: Record<string, number> = { 영: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 }
  const units: Record<string, number> = { 십: 10, 백: 100, 천: 1000, 만: 10000, 억: 100000000 }
  let total = 0, section = 0, digit: number | null = null
  for (const char of word) {
    if (char in digits) {
      if (digit !== null) return null
      digit = digits[char]!
    } else if (char in units) {
      const unit = units[char]!
      if (unit < 10000) section += (digit ?? 1) * unit
      else { total += (section + (digit ?? 0) || 1) * unit; section = 0 }
      digit = null
    } else return null
  }
  return total + section + (digit ?? 0)
}

/** Review hints, never permission to rewrite a contractual obligation. */
export function translationReviewWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const warnings: string[] = []
  const contacts = source.match(/[A-Z0-9_.+-]+@[A-Z0-9.-]+\.[A-Z]+|\b\d{3}-\d{3}-\d{4}\b/gi) ?? []
  if (contacts.some(value => !target.includes(value))) warnings.push('Check missing contact details')
  if (from !== 'en' || to !== 'kr') return warnings

  if (/\bowned\s+and\s+(?:\w+-)?maintained\b/i.test(source) && /소유(?:하)?거나|소유\s*또는/.test(target)) {
    warnings.push('Check the change from AND to OR')
  }
  for (const match of source.matchAll(/more\s+than\s+(?:[a-z-]+\s+){0,5}(?:\((\d+)\)|(\d+))(?:\s*\(\d+\))?\s+(?:calendar\s+)?days\b/gi)) {
    const days = match[1] ?? match[2]
    if (new RegExp(`(?<!\\d)${days}\\s*(?:\\([^)]*\\))?\\s*일\\s*이상`).test(target)) {
      warnings.push(`Check the strict deadline of more than ${days} days`)
    }
  }
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  months.forEach((month, index) => {
    if (new RegExp(`following\\s+${month}\\b`, 'i').test(source) && new RegExp(`(?:다음\\s*해|익년|이듬해)\\s*${index + 1}\\s*월`).test(target)) {
      warnings.push('Check whether the following month was moved to next year')
    }
  })
  if (/for\s+a\s+total|combined\s+total|in\s+total/i.test(source) && /각각\s*(?:총|합계)/.test(target)) {
    warnings.push('Check the combined total versus each individual payment')
  }
  if (/including[\s,]+but[\s,]+not[\s,]+limited[\s,]+to/i.test(source) && !/(?:한정|국한|제한)(?:되지|하지|받지)?\s*않|제한\s*없이/.test(target)) {
    warnings.push('Check the missing non-exhaustive conditions')
  }
  for (const match of target.matchAll(/([가-힣]+)\s*달러(?:\s*([가-힣]+)\s*센트)?\s*[（(]\s*\$([\d,.]+)\s*[)）]/g)) {
    const dollars = koreanNumber(match[1]!)
    const cents = match[2] ? koreanNumber(match[2]) : 0
    const figure = Number(match[3]!.replace(/,/g, ''))
    if (dollars === null || cents === null || Math.abs(dollars + cents / 100 - figure) > 0.005) {
      warnings.push('Check contradictory written and numeric amounts')
      break
    }
  }
  return [...new Set(warnings)]
}

/** Letters of each supported language's script. Every Two Column pair is
 * cross-script, so "is the output actually in the target language" reduces to
 * a script-share test — no language detector needed. */
export const SCRIPT_RE: Record<MtLang, RegExp> = {
  kr: /\p{Script=Hangul}/gu,
  en: /\p{Script=Latin}/gu,
  ru: /\p{Script=Cyrillic}/gu,
  jp: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/gu,
}

/** Share of a text's letters in `lang`'s script. Texts too short for a
 * script signal (bare numbers, citations) count as in-language. */
/** An address is the same in every language. */
const ADDRESS = /https?:\/\/\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\b(?:[a-z\d-]+\.)+[a-z]{2,}(?:\/[\w./?=&%#-]*)?/giu

export function scriptShare(whole: string, lang: MtLang, minimumLetters = 10): number {
  const text = whole.replace(ADDRESS, ' ')
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  if (letters < minimumLetters) return 1
  return (text.match(SCRIPT_RE[lang])?.length ?? 0) / letters
}

/** An output not predominantly in the target script is a source echo or a
 * wrong-language answer — but only when the source really was in the declared
 * source language. A fragment that was already foreign in the source (an
 * English citation inside a Korean document) legitimately passes through
 * unchanged, per the system prompt. */
export function looksLikeWrongLanguage(out: string, src: string, source: MtLang, target: MtLang): boolean {
  return scriptShare(out, target) < 0.5 && scriptShare(src, source) >= 0.5
}

/** Letters that do not belong in the target language. */
const FOREIGN_LETTERS: Record<MtLang, RegExp> = {
  kr: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Arabic}]+/gu,
  en: /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Arabic}]+/gu,
  ru: /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Arabic}]+/gu,
  jp: /[\p{Script=Hangul}\p{Script=Cyrillic}\p{Script=Thai}\p{Script=Arabic}]+/gu,
}
/** Part of a word in Latin letters, the rest in the target's own ("phụ속품"), with an accent no brand or code has. */
const ACCENTED_PIECE = /[a-z]*[\u00e0-\u024f\u1e00-\u1eff][a-z]*(?=[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Cyrillic}])/gu
/** A whole word with such an accent, Vietnamese as a rule ("그 phụ 를"). Names and loan words stand in the source too. */
const ACCENTED_WORD = /(?<!\p{L})\p{Script=Latin}*[\u00e0-\u024f\u1e00-\u1eff]\p{Script=Latin}*/gu
/** An everyday English word in small letters ("premises가"). Codes, addresses, file names and units have other signs around them or are shorter. */
const ENGLISH_WORD = /(?<![\p{Script=Latin}\d@/._\-+#])[a-z]{5,}(?![\p{Script=Latin}\d@/_\-+#]|\.[a-z])/gu

/** Words left in, or slipped into, another language. A quoted original is not one. */
export function strayWords(source: string, target: string, from: MtLang, to: MtLang): string[] {
  // The clause label (제1조, 가., а)) stays as it is in the source.
  const label = target.trim().split(/\s/)[0]!
  const text = source.trim().startsWith(label) ? target.trim().slice(label.length) : target
  const outside = text.replace(ADDRESS, ' ').replace(/[(（\[「“"][^)）\]」”"]*[)）\]」”"]/g, (part) => source.includes(part.slice(1, -1)) ? ' ' : part)
  const english = from === 'en' ? [...outside.matchAll(ENGLISH_WORD)].filter(([word]) => new RegExp(`\\b${word}\\b`).test(source)) : []
  const accented = to === 'en' ? [] : [...outside.matchAll(ACCENTED_WORD)].filter(([word]) => !source.includes(word))
  return [...new Set([...outside.matchAll(FOREIGN_LETTERS[to]), ...outside.matchAll(ACCENTED_PIECE), ...accented, ...english].map((m) => m[0]))]
}
