/**
 * Romanised form of a Korean name, shown in brackets at its first mention in an
 * English draft. Works on names that name-guard.ts kept back, after the engine
 * has answered, so the names still never leave the browser.
 *
 * Revised Romanization, except where Koreans conventionally write something
 * else: common surnames (Kim, Lee, Park), letters spelled out in Hangul
 * (에스케이 → SK) and English words in company names (솔루션 → Solution).
 */
import { nameRe, protectNames } from './name-guard'

const INITIAL = ['g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's', 'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h']
const VOWEL = ['a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa', 'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i']
/** Sound at the end of a syllable, by final-consonant index. */
const FINAL = ['', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k', 'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't', 't', 'ng', 't', 't', 'k', 't', 'p', 't']
/** The same final before a vowel: what stays, then what moves to the next syllable. */
const LIAISON = ['', 'g', 'kk', 'ks', 'n', 'nj', 'n', 'd', 'r', 'lg', 'lm', 'lb', 'ls', 'lt', 'lp', 'r', 'm', 'b', 'ps', 's', 'ss', 'ng', 'j', 'ch', 'k', 't', 'p', '']
const R = 5
const SILENT = 11

/** Final sound + next initial, where the pair changes (신라 Silla, 국민 gungmin). */
function junction(final: string, initial: number): [string, string] {
  const next = INITIAL[initial]!
  if (initial === R) {
    if (final === 'l' || final === 'n') return ['l', 'l']
    if (final === 'k') return ['ng', 'n']
    if (final === 't') return ['n', 'n']
    if (final === 'p') return ['m', 'n']
    if (final === 'm' || final === 'ng') return [final, 'n']
  }
  if (next === 'n' && final === 'l') return ['l', 'l']
  if (next === 'n' || next === 'm') {
    if (final === 'k') return ['ng', next]
    if (final === 't') return ['n', next]
    if (final === 'p') return ['m', next]
  }
  return [final, next]
}

/** Revised Romanization of one word; anything that isn't Hangul passes through. */
export function romaniseWord(word: string): string {
  const syllables = [...word].map((ch) => {
    const s = ch.codePointAt(0)! - 0xac00
    return s >= 0 && s < 11172 ? { i: Math.floor(s / 588), v: Math.floor((s % 588) / 28), f: s % 28 } : ch
  })
  let out = ''
  let onset: string | undefined
  syllables.forEach((syl, k) => {
    if (typeof syl === 'string') {
      out += syl
      onset = undefined
      return
    }
    out += (onset ?? INITIAL[syl.i]!) + VOWEL[syl.v]!
    onset = undefined
    const next = syllables[k + 1]
    if (next === undefined || typeof next === 'string') out += FINAL[syl.f]!
    else if (next.i === SILENT) out += LIAISON[syl.f]!
    else {
      const [end, start] = junction(FINAL[syl.f]!, next.i)
      out += end
      onset = start
    }
  })
  return out
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const SURNAME: Record<string, string> = {
  김: 'Kim', 이: 'Lee', 박: 'Park', 최: 'Choi', 조: 'Cho', 윤: 'Yoon', 임: 'Lim', 신: 'Shin', 권: 'Kwon', 안: 'Ahn', 유: 'Yoo',
  고: 'Ko', 심: 'Shim', 노: 'Noh', 곽: 'Kwak', 우: 'Woo', 구: 'Koo', 공: 'Kong', 강: 'Kang',
}
const OTHER_SURNAMES = '정장한오서황송전홍류문양손배백허남하성차주나라민진지엄채원천방현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용봉경사부목태계피두감음빈동온호범좌팽승간'
const DOUBLE_SURNAMES = ['남궁', '황보', '제갈', '사공', '선우', '서문', '독고']

function romanisePerson(name: string): string | null {
  const double = name.length > 2 && DOUBLE_SURNAMES.find((s) => name.startsWith(s))
  const family = double || name[0]!
  if (!double && !SURNAME[family] && !OTHER_SURNAMES.includes(family)) return null
  // Syllables of a given name are romanised one by one, as the standard asks.
  const given = [...name.slice(family.length)].map(romaniseWord).join('-')
  return `${SURNAME[family] ?? title(romaniseWord(family))} ${title(given)}`
}

const LETTER: Record<string, string> = {
  에이치: 'H', 더블유: 'W', 에이: 'A', 에프: 'F', 제이: 'J', 케이: 'K', 에스: 'S', 브이: 'V', 엑스: 'X', 와이: 'Y', 아이: 'I', 제트: 'Z',
  비: 'B', 씨: 'C', 디: 'D', 이: 'E', 지: 'G', 엘: 'L', 엠: 'M', 엔: 'N', 오: 'O', 피: 'P', 큐: 'Q', 알: 'R', 티: 'T', 유: 'U',
}
const LETTERS = new RegExp(`^(?:${Object.keys(LETTER).join('|')}){2,}$`)
/** 이오 or 유지 may be ordinary syllables; one of these makes it an abbreviation. */
const SURE_LETTER = /에이|씨|에프|제이|케이|엘|엠|엔|큐|에스|브이|더블유|엑스/

const LOANWORD: Record<string, string> = {
  솔루션: 'Solution', 솔루션즈: 'Solutions', 데이터: 'Data', 소프트: 'Soft', 소프트웨어: 'Software', 테크: 'Tech', 테크놀로지: 'Technology',
  시스템: 'System', 시스템즈: 'Systems', 네트워크: 'Network', 네트웍스: 'Networks', 엔지니어링: 'Engineering', 엔터테인먼트: 'Entertainment',
  미디어: 'Media', 디자인: 'Design', 파트너스: 'Partners', 홀딩스: 'Holdings', 그룹: 'Group', 글로벌: 'Global', 인터내셔널: 'International',
  코리아: 'Korea', 서비스: 'Service', 로지스틱스: 'Logistics', 바이오: 'Bio', 텔레콤: 'Telecom', 커머스: 'Commerce', 컨설팅: 'Consulting',
  캐피탈: 'Capital', 인베스트먼트: 'Investment', 에너지: 'Energy', 랩스: 'Labs', 스튜디오: 'Studio', 푸드: 'Food', 모빌리티: 'Mobility',
  로보틱스: 'Robotics', 게임즈: 'Games', 플랫폼: 'Platform', 트레이딩: 'Trading', 케미칼: 'Chemical', 디지털: 'Digital', 클라우드: 'Cloud',
  헬스케어: 'Healthcare', 모터스: 'Motors',
}
const TRADE_WORD = ['중공업', '부동산', '상사', '물산', '전자', '건설', '산업', '은행', '보험', '증권', '화학', '제약', '식품', '통신']
const longestFirst = (words: string[]) => words.sort((a, b) => b.length - a.length)
const LOAN_LIST = longestFirst(Object.keys(LOANWORD))
const LAST_LIST = longestFirst([...LOAN_LIST, ...TRADE_WORD])

function romaniseStem(stem: string): string {
  const word = (w: string) => {
    if (LOANWORD[w]) return LOANWORD[w]!
    if (LETTERS.test(w) && SURE_LETTER.test(w)) return w.replace(new RegExp(Object.keys(LETTER).join('|'), 'g'), (l) => LETTER[l]!)
    return title(romaniseWord(w))
  }
  const split = (part: string): string[] => {
    if (LOANWORD[part] || !/[가-힣]/.test(part)) return [part]
    // A one-syllable remainder means the ending is probably part of the name.
    const fits = (w: string) => part.length - w.length >= 2
    const last = LAST_LIST.find((w) => part.endsWith(w) && fits(w))
    if (last) return [...split(part.slice(0, -last.length)), last]
    const first = LOAN_LIST.find((w) => part.startsWith(w) && fits(w))
    if (first) return [first, ...split(part.slice(first.length))]
    return part.match(/[가-힣]+|[^가-힣]+/g) ?? [part]
  }
  return stem.split(/\s+/).filter(Boolean).flatMap(split).map(word).join(' ')
}

const COMPANY_FORM: [RegExp, string][] = [
  [/주식회사|㈜|\(주\)|（주）/, 'Co., Ltd.'],
  [/유한책임회사/, 'LLC'],
  [/유한회사/, 'Ltd.'],
  [/합자회사/, 'Limited Partnership'],
  [/합명회사/, 'General Partnership'],
  [/사단법인/, 'Incorporated Association'],
  [/재단법인/, 'Foundation'],
]

/** Romanised form of a name kept in Hangul, or null if it has no Hangul. */
export function romaniseName(name: string, isCompany = false): string | null {
  for (const [form, english] of COMPANY_FORM) {
    if (!form.test(name)) continue
    const stem = name.replace(form, ' ').trim()
    return /[가-힣]/.test(stem) ? `${romaniseStem(stem)} ${english}` : null
  }
  if (!/[가-힣]/.test(name)) return null
  const abbreviation = LETTERS.test(name) && SURE_LETTER.test(name)
  return (!isCompany && !abbreviation && /^[가-힣]{2,4}$/.test(name) && romanisePerson(name)) || romaniseStem(name)
}

const sameName = (name: string) => name.replace(/\s+/g, ' ')

/** The document already gives a Latin spelling: 한빛 주식회사(Hanbit Inc.) or Hanbit Inc.(한빛 주식회사). */
function spelledOut(name: string, texts: readonly string[]): boolean {
  const body = nameRe(name).source
  const after = new RegExp(`${body}\\s*[(（]\\s*(?:이하\\s*)?["“'‘]?(?!(?:tel|fax|e-?mail|mobile|cell)\\b)\\p{sc=Latin}{2}`, 'iu')
  const before = new RegExp(`\\p{sc=Latin}{2}[.,]?\\s*[(（]\\s*${body}`, 'u')
  return texts.some((t) => after.test(t) || before.test(t))
}

/**
 * Row index → names first mentioned there → their romanised form. Decided from
 * the source, so it doesn't depend on the order in which rows come back.
 */
export function firstMentions(texts: readonly string[], names: readonly string[]): Map<number, Map<string, string>> {
  const out = new Map<number, Map<string, string>>()
  const waiting = new Map<string, string>()
  for (const name of names) {
    const company = names.some((n) => n !== name && n.includes(name) && COMPANY_FORM.some(([form]) => form.test(n)))
    const roman = romaniseName(name, company)
    if (roman && !spelledOut(name, texts)) waiting.set(sameName(name), roman)
  }
  for (let i = 0; i < texts.length && waiting.size; i++) {
    for (const hit of protectNames(texts[i]!, names).kept) {
      const key = sameName(hit)
      const roman = waiting.get(key)
      if (!roman) continue
      waiting.delete(key)
      if (!out.has(i)) out.set(i, new Map())
      out.get(i)!.set(key, roman)
    }
  }
  return out
}

/**
 * Add each romanised form after the first `⟦n⟧` standing for its name. A
 * definition that follows shares the bracket: (Hanbit Co., Ltd., hereinafter …).
 */
export function addRomanised(text: string, kept: readonly string[], first: ReadonlyMap<string, string> | undefined): string {
  if (!first) return text
  const waiting = new Map(first)
  return text.replace(/⟦\s*(\d{1,3})\s*⟧(\s*\((?=hereinafter|hereafter|the\s+["“]|collectively|["“'‘]))?/giu, (m, id: string, opening?: string) => {
    const key = sameName(kept[Number(id)] ?? '')
    const roman = waiting.get(key)
    if (!roman) return m
    waiting.delete(key)
    return opening ? `⟦${id}⟧ (${roman}, ` : `${m} (${roman})`
  })
}
