import type { MtLang } from './mt-rules'

type Place = [kr: string, en: string, ru: string, jp: string]
const COLUMN: Record<MtLang, number> = { kr: 0, en: 1, ru: 2, jp: 3 }

/** Names that differ by a letter or sit side by side in contracts. Patterns; the English one is also the name shown. */
const CITIES: Place[] = [
  ['서울', 'Seoul', 'сеул', 'ソウル'],
  ['부산(?!물)', 'Busan|Pusan', 'пусан', '釜山|プサン'],
  ['인천', 'Incheon|Inchon', 'инчхон|инчон', '仁川|インチョン'],
  ['이천(?=시|에|의|\\s?(?:공장|물류|창고|지점|사업장|캠퍼스))', 'Icheon', '(?<!\\p{L})ичхон|(?<!\\p{L})ичон', '利川|イチョン'],
  ['대구', 'Daegu|Taegu', 'тэгу|дэгу', '大邱|テグ'],
  ['(?<!휴)대전(?!제|차|료|화)', 'Daejeon|Taejon', 'тэджон|дэджон', '大田|テジョン'],
  ['울산', 'Ulsan', 'ульсан', '蔚山|ウルサン'],
  ['수원(?!지|이)', 'Suwon', 'сувон', '水原|スウォン'],
  ['평택', 'Pyeongtaek', 'пхёнтхэк|пхентхэк|пёнтхэк', '平沢|ピョンテク'],
  ['도쿄|동경', 'Tokyo', 'токио', '東京'],
  ['오사카', 'Osaka', 'осак', '大阪'],
  ['요코하마', 'Yokohama', 'йокогам|иокогам', '横浜'],
  ['나고야', 'Nagoya', 'наго[ий]', '名古屋'],
  ['고베', 'Kobe', 'кобе', '神戸'],
  ['교토', 'Kyoto', 'киото', '京都'],
  ['후쿠오카', 'Fukuoka', 'фукуок', '福岡'],
  ['모스크바', 'Moscow', 'москв|московск', 'モスクワ'],
  ['상트페테르부르크', 'Petersburg', 'петербург', 'ペテルブルク'],
  ['블라디보스토크', 'Vladivostok', 'владивосток', 'ウラジオストク'],
  ['하바롭스크', 'Khabarovsk', 'хабаровск', 'ハバロフスク'],
  ['베이징|북경', 'Beijing|Peking', 'пекин', '北京'],
  ['상하이|상해(?=시|에서|항|\\s?(?:지점|공장|사무소))', 'Shanghai', 'шанха', '上海'],
  ['홍콩', 'Hong Kong', 'гонконг', '香港'],
  ['싱가포르', 'Singapore', 'сингапур', 'シンガポール'],
  ['런던', 'London', 'лондон', 'ロンドン'],
  ['파리(?=시|에서|협정|\\s?(?:지점|사무소))', 'Paris', 'париж', 'パリ'],
  ['뉴욕', 'New York', 'нью-йорк', 'ニューヨーク'],
]
const COUNTRIES: Place[] = [
  ['대한민국|한국|국문|국어|국내', 'Korea', '(?<!\\p{L})коре[йия]', '韓国|大韓民国|韓'],
  ['일본|일문|일어', 'Japan', '(?<!\\p{L})япон', '日本|和文|邦'],
  ['러시아|노문', 'Russia', '(?<!\\p{L})росси|(?<!\\p{L})русск', 'ロシア|露'],
  ['중국', 'China|Chinese|PRC', '(?<!\\p{L})кита[йея]|(?<!\\p{L})кнр', '中国|中華'],
  ['미국|미합중국', 'United States|U\\.?S\\.?(?:A\\b|\\b)|America', 'сша|соедин[её]нн\\p{L}+ штат|америк', '米国|アメリカ|合衆国|米'],
  ['영국|잉글랜드', 'England|English law|United Kingdom|\\bU\\.?K\\b|Britain', 'англи|великобритан|британ', '英国|イギリス|イングランド|英'],
]

const compile = (places: Place[]) => places.map((names) => ({
  name: names[1].split('|')[0]!.replace(/\\/g, ''),
  of: names.map((pattern, column) => new RegExp(column === 1 ? `\\b(?:${pattern})` : pattern, column === 1 ? 'u' : 'iu')),
}))
const cities = compile(CITIES)
const countries = compile(COUNTRIES)

/** A place that is another place, or no place, in the translation: a court, a port, a governing law. */
export function placeWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const split = (places: typeof cities) => {
    const was = places.filter(({ of }) => of[COLUMN[from]]!.test(source))
    const is = places.filter(({ of }) => of[COLUMN[to]]!.test(target))
    return { lost: was.filter((place) => !is.includes(place)), added: is.filter((place) => !was.includes(place)) }
  }
  const city = split(cities)
  const country = split(countries)
  return [
    ...city.lost.map(({ name }) => `Check the place: ${name} became ${city.added.map((place) => place.name).join(', ') || 'something else'}`),
    // "Domestic" or a language's name may stand for a country, so a country counts only when another took its place.
    ...(country.added.length ? country.lost.map(({ name }) => `Check the country: ${name} became ${country.added.map((place) => place.name).join(', ')}`) : []),
  ]
}
