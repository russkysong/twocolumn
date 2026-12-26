import { listWarnings } from './list-checks'
import { contrastWarnings } from './contrast-checks'
import { placeWarnings } from './place-checks'
import { LENGTH, oppositeWarnings } from './opposite-checks'
import type { MtLang } from './mt-rules'

/**
 * Review hints for meaning errors that keep every word plausible: a lost "not",
 * the wrong party, hours for days, another currency. They compare small closed
 * sets of words that exist in all four languages, so they work in every
 * direction. They never rewrite or refuse a translation.
 */
type Words = Record<MtLang, RegExp>
const all = (text: string, re: RegExp) => [...text.matchAll(re)]
const count = (text: string, re: RegExp) => all(text, re).length

// ---------- negation ----------

/** Obligations and limits built from a negative word ("must", "no later than"). */
const NOT_A_NEGATION: Words = {
  kr: /지\s*않으면\s*안\s*[된되됩돼]\S*|뿐(?:만)?\s*아니라|(?:이|가)\s?아니면[^.,]{0,60}?수\s?없\S*|(?:변함|끊임|틀림|아낌|어김|빠짐|관계|상관)\s?없/gu,
  en: /\bno (?:later|earlier) than\b|\bnot (?:later|earlier) than\b|\bnot only\b|\bwhether or not\b|\bor not\b|\bnos?\.\s*(?=[\dA-Z№#])|\bno (?:choice|option|alternative) but\b|\bno doubt\b/giu,
  ru: /(?<!\p{L})(?:не (?:только|позднее|ранее)|(?<=, )пока не)(?!\p{L})/giu,
  // 後でなければ…できない is "only after", without a negative in the other languages.
  jp: /でなければ[^。、]{0,60}?(?:できない|できません|てはならない|てはなりません|ことはない)|かかわらず|なければ(?:なりません|ならない|ならず|いけない)|だけで(?:は)?なく|のみならず|やむを得ず|必ず|(?<!含)まず|とは限らず|(?:変わら|絶え|限り|間違い)(?:ぬ|ない)/gu,
}
const NEGATION: Words = {
  kr: /지(?:는|도|를)?\s*(?:아니|않|못|말|마(?=십|세|시|라|\s))|아니\s*(?:된|되|됩|한|하|합|다)|(?:(?<![가-힣])|(?<=[는면도서]))안\s*(?:된|되|됩|돼|됨|함|한|하|합)|없(?!이)|아님|아닐|아니(?=며|고|다|나\s|지만|므로)|금지|금한다|불가(?!피|항력|분)|불포함|미포함/gu,
  en: /\b(?:not|cannot|neither|nor (?:shall|may|will|does|is)|never|no|none|prohibit\w*|forbid\w*)\b|n[’']t\b/giu,
  ru: /(?<!\p{L})(?:не|нет|нельзя|невозможн\p{L}*|недопуст\p{L}*|запрещ\p{L}*)(?!\p{L})/giu,
  jp: /な(?:い|かった|くて|ければ|く(?=[、。]))|ません|ず(?=[、。に]|$)|ぬ(?=[、。])|禁止|禁ずる|不可(?!欠|抗|分)/gu,
}
/** Words that carry a negative sense in one language and "not" in another. */
const NEGATIVE_SENSE: Words = {
  kr: /(?:않는|없는|아니하는)\s*한(?![가-힣])|아니라|그(?:러|렇)지\s*(?:않|아니)\S*|불가분|없이|미만|상한|불(?:이행|합격|일치|필요|가피|가능|문|구|참)|결석|휴(?:업|무|관)|폐쇄|무(?:효|관|상|단)|임의|비(?:독점|공개|배타)|미(?:이행|지급|납|달)|제외|별도(?!의|로)|아닌/gu,
  en: /\bno (?:later|more|less|fewer|earlier|higher|lower|greater|longer|shorter|larger) than\b|\bnot (?:later|more|less|fewer|earlier) than\b|\b(?:without|unless|otherwise|fail(?:s|ed|ing|ure\s+to)?|limited to|capped at|up to|undisputed|except\w*|exclu\w*|free of|lack\w*|absen\w*|closed|other than|only if|until|regardless|despite|harmless|non-?\p{L}+|un\p{L}{4,}|in(?:valid|ab(?:le|ility)|sufficient|effective|complete)\p{L}*|void|null|irrevoc\p{L}*|irrepar\p{L}*)\b/giu,
  ru: /(?<!\p{L})(?:без|не (?:более|менее|позднее|ранее|выше|ниже|свыше)|кроме|иначе|в противном случае|ограничива\p{L}*|неоспарив\p{L}*|неспорн\p{L}*|несомненн\p{L}*|бесспорн\p{L}*|исключ\p{L}*|отсутств\p{L}*|закрыт\p{L}*|отказ\p{L}*|независимо|не(?!обходим|которы|дел|посредств|медленн|скольк|котор)\p{L}{4,}|без\p{L}{4,})(?!\p{L})/giu,
  jp: /な(?:し|く(?![、。て]))|のない|ないまま|満たない|それ以外|さもな(?:ければ|いと)|怠|未(?:満|払|履行|了|包含|決|定|済)|不(?:可分|要|履行|合格|能|参加)|欠席|休(?:業|館|み)|閉鎖|除[くきい]|別途|上限|無(?:断|効|償|関係)|非(?:独占|公開|排他)/gu,
}

/** "The lift is stopped" is "the lift will not run". Such a word can explain a "not" on the other side; it is no sign of an error itself. */
const SAID_WITHOUT_NOT: Words = {
  kr: /중지|정지|중단|결근|거절|거부|(?:와|과)\s?(?:다르|다른|달라|달랐|달리)|상이|무시|빠뜨|누락|놓치/gu,
  en: /\b(?:suspen|halt|stop|ceas|discontinu|refus|declin|reject|disregard|ignor|differ|absen|miss(?:ed|es|ing)|avoid|prevent|keep|retain|omit)\w*|\bremains? to be\b|\bout of (?:service|order|use)\b|\b(?:under|below) (?=\d)/giu,
  ru: /(?<!\p{L})(?:приостан|останов|прекра|отказ|отлича|отклон|отсутств|избега|пропу|оста(?:ви|вля|[её]тся))\p{L}*/giu,
  jp: /停止|中止|中断|欠勤|拒(?:否|絶|む)|異な|違[っうい]|無視|漏れ|避け|防[ぐい止]/gu,
}

function negations(text: string, lang: MtLang): { strong: number; total: number; unsaid: number } {
  const plain = text.replace(NOT_A_NEGATION[lang], ' ')
  const weak = count(plain, NEGATIVE_SENSE[lang])
  const strong = count(plain.replace(NEGATIVE_SENSE[lang], ' '), NEGATION[lang])
  return { strong, total: strong + weak, unsaid: count(plain.replace(NEGATIVE_SENSE[lang], ' '), SAID_WITHOUT_NOT[lang]) }
}

// ---------- parties ----------

interface Role { name: string; words: Words }
const role = (name: string, kr: string, en: string, ru: string, jp: string): Role => ({ name, words: {
  kr: new RegExp(kr, 'gu'), en: new RegExp(`\\b(?:${en})s?\\b`, 'giu'), ru: new RegExp(`(?<!\\p{L})(?:${ru})(?!\\p{L})`, 'giu'), jp: new RegExp(jp, 'gu'),
} })
const ROLES: Role[] = [
  role('Supplier', '공급(?:자|사|인|업체|업자)|매도(?:인|자)|판매(?:자|인)|제공(?:자|사|업체|업자|인)', 'supplier|seller|vendor|provider', 'поставщик\\p{L}*|продав(?:ец|ц\\p{L}+)|провайдер\\p{L}*|исполнител\\p{L}*', '供給(?:者|業者|元)|供与者|売主|売り主|販売者|サプライヤー|提供(?:者|元|業者)|プロバイダー?|ベンダー'),
  role('Buyer', '구매(?:자|인|사)|매수(?:인|자)|고객|발주(?:자|사|처)', 'buyer|purchaser|customer|client', 'покупател\\p{L}*|заказчик\\p{L}*|клиент\\p{L}*', '購入者|購買者|買主|買い主|買付[者人]|買受人|バイヤー|顧客|カスタマー|クライアント|発注者'),
  role('Lessor', '임대(?:인|자)', 'lessor|landlord', 'арендодател\\p{L}*|наймодател\\p{L}*', '賃貸人|貸主|賃貸者'),
  role('Lessee', '임차(?:인|자)', 'lessee|tenant', 'арендатор\\p{L}*|нанимател\\p{L}*', '賃借人|借主|賃借者'),
  role('Creditor', '채권자', 'creditor|obligee', 'кредитор\\p{L}*', '債権者'),
  role('Debtor', '채무자', 'debtor|obligor', 'должник\\p{L}*', '債務者'),
]
const roleWords = (r: Role, lang: MtLang) => r.words[lang].source
/** The party that acts: subject particle, a verb after the English name, or the
 * Russian nominative (the declined forms end differently). */
function actors(text: string, lang: MtLang): Set<string> {
  const found = new Set<string>()
  for (const r of ROLES) {
    const words = roleWords(r, lang)
    const subject = lang === 'kr' ? new RegExp(`(?:${words})(?:은|는|이|가)(?![가-힣])`, 'u')
      : lang === 'jp' ? new RegExp(`(?:${words})(?:は|が)`, 'u')
        : lang === 'en' ? new RegExp(`(?<!\\b(?:to|by|of|with|from|for)\\s(?:the\\s)?)${words}\\s+(?:shall|may|must|will|can|cannot|is|has|does|agrees|warrants|pays|fails|delays|undertakes|guarantees|delivers|provides)\\b`, 'iu')
          : /./
    if (lang === 'ru' ? all(text, r.words.ru).some(m => /(?:щик|зчик|вец|тель|тор|ник)$/iu.test(m[0])) : subject.test(text)) found.add(r.name)
  }
  return found
}

/** A client may be the one who orders a service, 借主 may owe money or rent. Fine as a rendering, no proof of the party. */
const LOOSE: Partial<Words> = { en: /\bclients?\b/giu, ru: /клиент\p{L}*/giu, jp: /借主|貸主|クライアント/gu }

const CONTRACTOR: Words = { kr: /(?<!하)수급(?:인|자)|시공사|수주자/gu, en: /\bcontractors?\b/giu, ru: /(?<!\p{L})подрядчик\p{L}*/giu, jp: /請負(?:人|者|業者)|受注者/gu }

const splitSentences = (text: string) => text.trim().replace(/^\d+[.．]\s*/u, '').replace(/[.!?。]+$/u, '').split(/[.!?](?=\s+\p{Lu}|\s+[가-힣])|。/u)

function partyWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const mentioned = (text: string, lang: MtLang) => ROLES.filter(r => count(text, r.words[lang]) > 0).map(r => r.name)
  const told = new Set(mentioned(target, to))
  const asked = mentioned(source, from)
  const swapped = [...told].some(name => !asked.includes(name)) || (count(target, CONTRACTOR[to]) > 0 && !count(source, CONTRACTOR[from]))
  const missing = (swapped || !LOOSE[from] ? asked : mentioned(source.replace(LOOSE[from], ' '), from)).filter(name => !told.has(name))
  if (missing.length) return missing.map(name => `Check the party: ${name} is not named in the translation`)
  // Named only in the exception: "Total liability is capped. This does not apply to the Supplier's intent." caps everyone.
  const [opening, newOpening] = [splitSentences(source), splitSentences(target)]
  if (opening.length > 1 && opening.length === newOpening.length) {
    const named = new Set(mentioned(newOpening[0]!, to))
    const left = mentioned(opening[0]!, from).filter(name => !named.has(name))
    if (left.length) return left.map(name => `Check the party: ${name} is missing from the first sentence`)
  }
  const before = actors(source, from)
  const after = actors(target, to)
  if (before.size && after.size && ![...before].some(name => after.has(name))) {
    return [`Check who acts: ${[...before].join(', ')} in the source, ${[...after].join(', ')} in the translation`]
  }
  return []
}

// ---------- durations ----------

type Unit = 'hours' | 'days' | 'business days' | 'weeks' | 'months' | 'years'
const N = '(\\d{1,3})'
const DURATIONS: Record<MtLang, [Unit, RegExp][]> = {
  kr: [['hours', new RegExp(`${N}\\s*시간`, 'gu')], ['business days', new RegExp(`${N}\\s*(?:영업일|근무일|일\\s*\\(영업일)`, 'gu')],
    ['days', new RegExp(`(?<!월\\s*)${N}\\s*일(?!\\s*\\(영업일)(?![가-힣]*요일)`, 'gu')], ['weeks', new RegExp(`${N}\\s*주(?:일)?(?:간|\\s|이내)`, 'gu')],
    ['months', new RegExp(`${N}\\s*(?:개월|달)`, 'gu')], ['years', new RegExp(`(?<!\\d)${N}\\s*년`, 'gu')]],
  jp: [['hours', new RegExp(`${N}\\s*時間`, 'gu')], ['business days', new RegExp(`${N}\\s*(?:営業日|就業日)`, 'gu')],
    ['days', new RegExp(`(?<!月\\s*)${N}\\s*日`, 'gu')], ['weeks', new RegExp(`${N}\\s*週`, 'gu')],
    ['months', new RegExp(`${N}\\s*(?:[かカヶケヵ箇]月|ヵ月)`, 'gu')], ['years', new RegExp(`(?<!\\d)${N}\\s*年`, 'gu')]],
  en: [['hours', new RegExp(`\\b${N}\\)?[\\s-]*hours?\\b`, 'giu')], ['business days', new RegExp(`\\b${N}\\)?\\s*(?:business|working)\\s+days?\\b`, 'giu')],
    ['days', new RegExp(`\\b${N}\\)?[\\s-]*(?:calendar\\s+)?days?\\b`, 'giu')], ['weeks', new RegExp(`\\b${N}\\)?[\\s-]*weeks?\\b`, 'giu')],
    ['months', new RegExp(`\\b${N}\\)?[\\s-]*months?\\b`, 'giu')], ['years', new RegExp(`\\b${N}\\)?[\\s-]*years?\\b`, 'giu')]],
  ru: [['hours', new RegExp(`(?<!\\d)${N}\\)?[\\s-]*час\\p{L}*`, 'giu')], ['business days', new RegExp(`(?<!\\d)${N}\\)?\\s*рабоч\\p{L}+\\s+(?:дн|ден)\\p{L}*`, 'giu')],
    ['days', new RegExp(`(?<!\\d)${N}\\)?\\s*(?:календарн\\p{L}+\\s+)?(?:дн|день)\\p{L}*`, 'giu')], ['weeks', new RegExp(`(?<!\\d)${N}\\)?\\s*недел\\p{L}*`, 'giu')],
    ['months', new RegExp(`(?<!\\d)${N}\\)?\\s*месяц\\p{L}*`, 'giu')], ['years', new RegExp(`(?<!\\d)${N}\\)?\\s*(?:лет|год(?:а|ов)?)(?!\\p{L})`, 'giu')]],
}
/** "80% of working days" and "before the working day starts" are no deadlines. */
const BUSINESS_DAY: Words = { kr: /영업일|근무일/gu, en: /(?<!(?:percent|per cent|%) of (?:the |all )?)\b(?:business|working)\s+days?\b/giu, ru: /(?<!(?:%|процент\p{L}*|начал\p{L}*|конц\p{L}*|течение)\s)рабоч\p{L}+\s+(?:дн|ден)/giu, jp: /営業日|就業日/gu }
const NUMBER_WORDS: Partial<Record<MtLang, [string, number][]>> = {
  en: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'].map((w, i) => [w, i + 1]),
  ru: ['одного|один', 'двух|два', 'тр[её]х|три', 'четыр[её]х|четыре', 'пяти|пять', 'шести|шесть', 'семи|семь', 'восьми|восемь', 'девяти|девять', 'десяти|десять', 'одиннадцати', 'двенадцати'].map((w, i) => [w, i + 1]),
}
function withDigits(text: string, lang: MtLang): string {
  let out = text.normalize('NFKC')
  for (const [word, n] of NUMBER_WORDS[lang] ?? []) out = out.replace(new RegExp(`(?<!\\p{L})(?:${word})(?!\\p{L})`, 'giu'), String(n))
  return out
}
function durations(text: string, lang: MtLang): Map<string, Set<Unit>> {
  const out = new Map<string, Set<Unit>>()
  for (const [unit, re] of DURATIONS[lang]) for (const m of all(text, re)) out.set(m[1]!, (out.get(m[1]!) ?? new Set()).add(unit))
  return out
}

function durationWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const before = durations(withDigits(source, from), from)
  const after = durations(withDigits(target, to), to)
  const out: string[] = []
  for (const [n, units] of before) {
    const kept = after.get(n)
    if (kept && ![...units].some(unit => kept.has(unit))) out.push(`Check the time unit: ${n} ${[...units].join(' or ')} became ${n} ${[...kept].join(' or ')}`)
  }
  if (!out.length && count(source, BUSINESS_DAY[from]) && !count(target, BUSINESS_DAY[to])) out.push('Check the missing “business days”')
  if (!out.length && !count(source, BUSINESS_DAY[from]) && count(target, BUSINESS_DAY[to])) out.push('Check the added “business days”')
  return out
}

// ---------- money ----------

const CURRENCIES: [string, RegExp][] = [
  ['won', /KRW|₩|\bwon\b|\d\s*[십백천만억]*\s*원|\(원\)|(?<!\p{L})вон(?:а|ы)?(?!\p{L})|ウォン|韓元/giu],
  ['US dollars', /USD|US\$|(?<![A-Z])\$|달러|\bdollars?\b|доллар|ドル|美元/giu],
  ['yen', /JPY|¥|￥|\d\s*[천만억]*\s*엔|\byen\b|(?<!\p{L})(?:иен|йен)|\d\s*[千万億]*\s*円/giu],
  ['euros', /EUR|€|유로|\beuros?\b|(?<!\p{L})евро(?!\p{L})|ユーロ/giu],
  ['roubles', /RUB|₽|루블|\broubles?\b|\brubles?\b|(?<!\p{L})рубл|ルーブル/giu],
  ['yuan', /CNY|RMB|위안|\byuan\b|(?<!\p{L})юан|人民元|(?<!韓)\d\s*元/giu],
]
const PERCENT = /(\d+(?:[.,]\d+)?)\s*(?:%|％|퍼센트|per\s?cent\b|процент|パーセント)/giu

function moneyWarnings(source: string, target: string): string[] {
  const out: string[] = []
  const currencies = (text: string) => CURRENCIES.filter(([, re]) => count(text, re)).map(([name]) => name)
  const before = currencies(source)
  const after = currencies(target)
  const lost = before.filter(name => !after.includes(name))
  const added = after.filter(name => !before.includes(name))
  if (lost.length && added.length) out.push(`Check the currency: ${lost.join(', ')} became ${added.join(', ')}`)
  const shares = (text: string) => all(text.normalize('NFKC'), PERCENT).map(m => m[1]!.replace(',', '.'))
  const a = shares(source)
  const b = shares(target)
  if (a.length > 1 && a.join() !== b.join() && [...a].sort().join() === [...b].sort().join()) out.push(`Check the order of the percentages: ${a.join('%, ')}% became ${b.join('%, ')}%`)
  return out
}

// ---------- included or excluded ----------

const EXCLUDED: Words = {
  kr: /별도|제외|불포함|미포함|포함(?:하|되)?지\s*(?:아니|않)\p{L}*|포함\s*안\s*[됨함되하된한]\p{L}*/gu,
  en: /\bexclu(?:d|siv)\w*|\bnot\s+(?:be\s+)?includ\w*|\bnet of\b|\bplus (?:VAT|value)/giu,
  ru: /без учета|без уч[её]та|без НДС|(?<!\p{L})не включ\p{L}*|(?<!\p{L})не вход\p{L}*|не учитыва\p{L}*/giu,
  jp: /別途|税別|税抜|[(（]?付加価値税別|含まず|含まない|含みません|含まれ(?:て(?:い)?)?(?:ない|ません)|未包含|除く|除いた/gu,
}
const INCLUDED: Words = { kr: /포함/gu, en: /\binclu(?:d|siv)\w*/giu, ru: /(?<!\p{L})включ(?:ая|ен|ено|ена|ены|ает)(?!\p{L})|с уч[её]том/giu, jp: /込み?|含む|含み|含まれ/gu }

/** "Includes" is an everyday word; the check is about what a price covers. */
const PRICE = /세금?|비용|비(?=\s|$)|요금|대금|가격|단가|\b(?:VAT|tax\w*|price|fee|cost|installation|delivery)\b|НДС|налог|цен[аыеу]|стоимост|монтаж|税|費|料金|代金|価格/iu
function inclusionWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  if (source.length > 160 || !PRICE.test(source)) return []
  const side = (text: string, lang: MtLang) => {
    const excluded = count(text, EXCLUDED[lang])
    const included = count(text.replace(EXCLUDED[lang], ' '), INCLUDED[lang])
    return excluded && !included ? 'excluded' : included && !excluded ? 'included' : ''
  }
  const before = side(source, from)
  const after = side(target, to)
  return before && after && before !== after ? [`Check “${before}”: the translation says “${after}”`] : []
}

// ---------- limits ----------

type Limit = 'more than' | 'at least' | 'less than' | 'at most'
/** Limit words after the number (Korean, Japanese) or before it (English, Russian). */
const LIMITS: Record<MtLang, [Limit, string][]> = {
  kr: [['at most', '(?:을|를)?\\s*(?:(?:초과|넘)(?:하)?지\\s*(?:는\\s*)?(?:아니|않|못)|(?:초과할|넘을)\\s*수\\s*없)'], ['more than', '(?:을|를)?\\s*(?:초과|넘)'], ['at least', '이상'], ['less than', '미만'], ['at most', '이하']],
  jp: [['at most', '(?:を|の)?(?:超え|超過し)(?:な|ては?な|ることはで?き?な|ることができな)'], ['more than', '(?:を|の)?超'], ['at least', '以上'], ['less than', '未満'], ['at most', '以下']],
  en: [['at most', '(?:no|not)\\s+more\\s+than|not\\s+exceed(?:ing)?|up\\s+to|at\\s+most|maximum\\s+of'], ['at least', '(?:no|not)\\s+(?:less|fewer)\\s+than|at\\s+least|minimum\\s+of'], ['more than', 'more\\s+than|exceed\\w*|in\\s+excess\\s+of'], ['less than', '(?:less|fewer)\\s+than|below|under']],
  ru: [['at most', 'не\\s+(?:более(?:\\s+чем)?|свыше|(?:может\\s+|должн\\p{L}*\\s+)?превыша\\p{L}*)|максимум'], ['at least', 'не\\s+менее(?:\\s+чем)?|(?:как\\s+)?минимум'], ['more than', 'более(?:\\s+чем)?|свыше|превыша\\p{L}*|превыси\\p{L}*'], ['less than', 'менее(?:\\s+чем)?|ниже']],
}
const NUMBER = '(\\d[\\d,]*(?:\\.\\d+)?)'
function limits(text: string, lang: MtLang): Map<string, Set<Limit>> {
  // Digit groups are joined first: "1 200" and "1,200" are one number.
  let plain = withDigits(text, lang).replace(/(?<=\d)[ ,](?=\d{3}(?!\d))/g, '')
  const out = new Map<string, Set<Limit>>()
  for (const [limit, words] of LIMITS[lang]) {
    const re = lang === 'kr' || lang === 'jp'
      ? new RegExp(`${NUMBER}\\s*[^\\d\\s、。,.]{0,4}?\\s*(?:${words})`, 'giu')
      : new RegExp(`(?<!\\p{L})(?:${words})\\s+(?:на\\s+)?(?:[A-Z]{3}\\s*|[₩$€¥₽]\\s*)?(?:\\p{L}+\\s+)?\\(?${NUMBER}`, 'giu')
    plain = plain.replace(re, (whole, n: string) => {
      out.set(n, (out.get(n) ?? new Set()).add(limit))
      return ' '.repeat(whole.length)
    })
  }
  if (lang === 'kr' || lang === 'jp') for (const [limit, word] of [['at least', '(?:최소|少なくとも|最低(?:でも)?)'], ['at most', '(?:최대|多くとも|最大(?:で)?)']] as const) for (const m of all(plain, new RegExp(`${word}(?:한)?\\s*${NUMBER}`, 'gu'))) out.set(m[1]!, (out.get(m[1]!) ?? new Set()).add(limit))
  if (lang === 'en') for (const m of all(plain, new RegExp(`${NUMBER}\\)?\\s+\\p{L}+\\s+or\\s+(more|less|fewer)`, 'giu'))) out.set(m[1]!, (out.get(m[1]!) ?? new Set()).add(m[2]!.toLowerCase() === 'more' ? 'at least' : 'at most'))
  return out
}

function limitWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const before = limits(source, from)
  const after = limits(target, to)
  return [...before].flatMap(([n, kinds]) => {
    const kept = after.get(n)
    return kept && ![...kinds].some(kind => kept.has(kind)) ? [`Check the limit: “${[...kinds].join(', ')} ${n}” became “${[...kept].join(', ')} ${n}”`] : []
  })
}

// ---------- missing or added text ----------

/** A heading or list item often ends without a stop, so breaks are counted, not stops. */
const sentences = (text: string) => splitSentences(text).length

function lengthWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const expected = source.length / LENGTH[from] * LENGTH[to]
  if (source.length / LENGTH[from] < 50) return []
  // An extra sentence about a party the source never names was not in the source.
  const added = ROLES.some(r => count(target, r.words[to]) > 0 && count(source, r.words[from]) === 0)
  if (sentences(target) > sentences(source) && target.length > expected * (added ? 0.8 : 1.45)) return ['Check for added text: the translation has an extra sentence']
  if (sentences(target) < sentences(source) && target.length < expected * 0.55) return ['Check for missing text: the translation has fewer sentences']
  return []
}

// ---------- first or last day, deadlines, either or neither ----------

/** "After 1 January" leaves that day out, 1月1日以降 takes it in. */
const DAY_OUT: Partial<Words> = { en: /\b(?:after|before|prior to|earlier than) (?:the )?(?:\d{1,2}\b|(?:january|february|march|april|may|june|july|august|september|october|november|december) \d)/giu, ru: /(?<!\p{L})(?:после|до|ранее|раньше) \d{1,2} (?:январ|феврал|март|апрел|ма[яй]|июн|июл|август|сентябр|октябр|ноябр|декабр)/giu }
const DAY_IN = /\d\s?日以[降前]/gu
const DAY_IN_TOO: Partial<Words> = { en: /\bon or (?:after|before)\b|\b(?:from|since|starting|until|by|no later than|up to) (?:the )?(?:\d|(?:january|february|march|april|may|june|july|august|september|october|november|december)\b)|\binclu(?:sive|ding)\b/giu, ru: /(?<!\p{L})(?:с|со|начиная с|по|не позднее) \d|включительно/giu }
function dayWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const [other, lang, japanese] = from === 'jp' ? [target, to, source] : [source, from, target]
  const out = DAY_OUT[lang]
  if ((from !== 'jp' && to !== 'jp') || !out) return []
  return count(japanese, DAY_IN) && count(other, out) && !count(other, DAY_IN_TOO[lang]!) ? ['Check the first or last day: only one side counts the date itself'] : []
}

/** "Until two hours before" is a deadline, "two hours before" is a point in time. */
const UNTIL_BEFORE: Words = {
  kr: /\d\s?(?:시간|분|일|주|개월)\s?전까지|(?:최소|적어도)[^.,]{0,12}\d\s?(?:시간|분|일|주|개월)\s?(?:이상\s?)?전/gu,
  en: /\b(?:until|no later than|at least|not less than) (?:\p{L}+ )?\d+ (?:\p{L}+ )?(?:hours?|minutes?|days?|weeks?|months?) (?:before|prior)\b/giu,
  ru: /(?<!\p{L})(?:не поз(?:днее|же)(?: чем)?|не менее(?: чем)?|минимум|вплоть) (?:за )?\d+ (?:\p{L}+ )?(?:час|минут|дн|день|недел|месяц)\p{L}* до/giu,
  jp: /\d\s?(?:時間|分|日|週間|[かカヶ]月)前まで|(?:少なくとも|遅くとも)[^。、]{0,12}\d\s?(?:時間|分|日|週間|[かカヶ]月)(?:以上)?前/gu,
}
/** Only Russian has a form that is plainly a point in time and nothing else. */
const POINT_BEFORE = /(?<!(?:чем|позднее|позже|менее|минимум|крайней мере|вплоть|уже) )(?<!\p{L})за \d+ (?:\p{L}+ )?(?:час|минут|дн|день|недел|месяц)\p{L}* до/giu
function deadlineWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  if (to !== 'ru') return []
  const said = withDigits(target, 'ru')
  return count(withDigits(source, from), UNTIL_BEFORE[from]) && count(said, POINT_BEFORE) && !count(said, UNTIL_BEFORE.ru) ? ['Check the deadline: “until” or “at least” before is not in the translation'] : []
}

const NEITHER: Words = { kr: /(?:어느 (?:한쪽|일방|당사자)|양 당사자 모두|누구)도/gu, en: /\bneither (?:party|side|of the parties)\b|\bno party\b/giu, ru: /(?<!\p{L})ни одна из (?:сторон|\p{L}+ сторон)/giu, jp: /いずれの(?:当事者|側)も|双方(?:とも|が)|どちらの当事者も/gu }
const ONE_DOES_NOT: Words = { kr: /(?:어느 한쪽|어느 일방|한 당사자)(?:이|가)[^.]{0,40}(?:않|아니)/gu, en: /\b(?:either|one) (?:party|side|of the parties) (?:does|do|has|did|fails?|is)(?: not| to)\b/giu, ru: /(?<!\p{L})(?:одна|какая-либо|любая) из сторон не(?!\p{L})/giu, jp: /(?:いずれか(?:一方)?の|一方の)当事者が[^。]{0,40}(?:ない(?!限り)|なかった|なければ)/gu }
const neitherWarnings = (source: string, target: string, from: MtLang, to: MtLang) =>
  count(source, NEITHER[from]) && !count(target, NEITHER[to]) && count(target, ONE_DOES_NOT[to]) ? ['Check “neither party”: the translation says one of them'] : []

export function meaningWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const out: string[] = []
  const before = negations(source, from)
  const after = negations(target, to)
  // One word of difference says little in a clause full of negatives.
  const slack = Math.floor(Math.max(before.strong, after.strong) / 3)
  if (before.strong - after.strong > slack && before.total - after.total - Math.max(0, after.unsaid - before.unsaid) > slack) out.push('Check a missing “not”')
  if (after.strong - before.strong > slack && after.total - before.total - Math.max(0, before.unsaid - after.unsaid) > slack) out.push('Check an added “not”')
  return [
    ...out,
    ...partyWarnings(source, target, from, to),
    ...durationWarnings(source, target, from, to),
    ...moneyWarnings(source, target),
    ...inclusionWarnings(source, target, from, to),
    ...limitWarnings(source, target, from, to),
    ...dayWarnings(source, target, from, to),
    ...deadlineWarnings(source, target, from, to),
    ...neitherWarnings(source, target, from, to),
    ...lengthWarnings(source, target, from, to),
    ...oppositeWarnings(source, target, from, to, before.total !== after.total, before.total + after.total > 0),
    ...listWarnings(source, target, from, to),
    ...placeWarnings(source, target, from, to),
    // Long clauses use several terms of a group.
    ...(source.length / LENGTH[from] < 250 ? contrastWarnings(source, target, from, to) : []),
  ]
}
