import type { MtLang } from './mt-rules'

const JOIN: Record<MtLang, string> = {
  kr: '\\s(?:및|또는|그리고)\\s|(?<=[가-힣]{2})(?:와|과)\\s',
  en: ',?\\s(?:and|or)\\s',
  ru: ',?\\s(?:и|или|либо|а также)\\s',
  jp: '、?(?:および|及び|または|又は|並びに|ならびに)',
}
const SEPARATOR: Record<MtLang, string> = { kr: ',\\s|·', en: ',\\s', ru: ',\\s', jp: '、|・' }
const ITEM: Record<MtLang, string> = {
  kr: '[가-힣A-Za-z\\d-]+(?:\\s[가-힣A-Za-z\\d-]+)?',
  en: "[\\p{L}\\d'’-]+(?:\\s[\\p{L}\\d'’-]+){0,2}",
  ru: '[\\p{L}\\d-]+(?:\\s[\\p{L}\\d-]+){0,2}',
  jp: '[\\p{Script=Han}\\p{Script=Katakana}ーA-Za-z\\d]+(?:の[\\p{Script=Han}\\p{Script=Katakana}ー]+)?',
}
/** A comma before these closes a clause; the list starts here. */
const STARTS_AT: Partial<Record<MtLang, RegExp>> = {
  en: /^(?:minus|including|except|excluding|such|in|by|if|with|without|as|at|on|for|to|the|which|that|other|unless|we|you|it|they)\s/iu,
  ru: /^(?:кроме|включая|если|за|в|во|не|что|как|при|на|по|с|со|для|а|но|без|мы|вы|он|она|они|это)\s|^\p{L}+[иеь]те(?!\p{L})|^(?:котор|как(?:ой|ие|ая|ую|им)|куда|когда|где|кто)|^\p{L}+(?:анн|енн|ющ|вш|ащ|ящ)\p{L}{2,3}(?!\p{L})/iu,
}
/** "However," or a whole clause in front of a list is not one of its items. */
const OPENERS: Partial<Record<MtLang, RegExp>> = { kr: /^(?:다만|단|또한|이 경우|특히|즉)$|(?:며|으나|지만|으면|므로|는데|[하되이]고)$/u, jp: /^(?:ただし|但し|なお|また)$/u }

const compiled = Object.fromEntries((Object.keys(ITEM) as MtLang[]).map((lang) => [lang, {
  list: new RegExp(`${ITEM[lang]}(?:(?:${SEPARATOR[lang]})${ITEM[lang]})*(?:${JOIN[lang]})${ITEM[lang]}`, 'gu'),
  between: new RegExp(`${JOIN[lang]}|${SEPARATOR[lang]}`, 'u'),
}])) as Record<MtLang, { list: RegExp; between: RegExp }>

const lastMatch = (items: string[], re?: RegExp) => items.reduce((last, item, i) => re?.test(item) ? i : last, -1)

function listLengths(text: string, lang: MtLang): number[] {
  // "September 1, 2026, and" is one date, not three items.
  const dated = lang === 'en' ? text.replace(/(\p{Lu}\p{L}+ \d{1,2}), (\d{4}),?/gu, '$1 $2') : text
  return [...dated.matchAll(compiled[lang].list)].map(([list]) => {
    const items = list.split(compiled[lang].between)
    const first = Math.max(0, lastMatch(items, STARTS_AT[lang]), lastMatch(items, OPENERS[lang]) + 1)
    return items.length - first
  })
}

/** "Installation, commissioning and training" that became "installation and training". Only where each side has a single list. */
export function listWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  // A long clause has several lists, and looking for them takes time.
  if (source.length > 1_000 || target.length > 1_000) return []
  // "To correct or delete it, or to suspend its use" joins actions; how they are grouped is style.
  const joins = (text: string, lang: MtLang) => [...text.matchAll(new RegExp(JOIN[lang], 'gu'))].length
  if (joins(source, from) > 1 || joins(target, to) > 1) return []
  const was = listLengths(source, from)
  if (was.length !== 1 || was[0]! < 3) return []
  const is = listLengths(target, to)
  return is.length === 1 && is[0]! >= 2 && is[0]! < was[0]! ? [`Check the list: ${was[0]} items became ${is[0]}`] : []
}
