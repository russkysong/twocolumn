import type { MtLang } from './mt-rules'

type Words = Record<MtLang, RegExp>
export const words = (kr: string, en: string, ru: string, jp: string): Words => ({
  kr: new RegExp(kr, 'gu'),
  en: new RegExp(`\\b(?:${en})`, 'giu'),
  ru: new RegExp(`(?<!\\p{L})(?:${ru})`, 'giu'),
  jp: new RegExp(jp, 'gu'),
})

/** Pairs where one word in place of the other reverses the clause. */
const OPPOSITES: { a: string; b: string; selfNegated?: boolean; of: [Words, Words] }[] = [
  { a: 'must', b: 'may', of: [
    // Only finite forms: "that may arise" inside a duty is not a permission.
    words('(?:하여야|해야|[가-힣]어야|[가-힣]아야|여야|[꺼켜써]야)\\s?(?:한다|합니다|함|하며|하고|하나|할)|의무(?:를|가)? ?(?:진다|부담|있)', '(?:shall|must)\\b(?! not| have the right| be entitled)|(?:is|are) (?:required|obliged|obligated) to|undertakes? to', '(?<!не )(?:обязан\\p{L}*|должн[аоы]|должен|обязу[юе]тся|обязал\\p{L}*)', 'なければなら(?:ない|ず)|なければなりません|ものとする|義務(?:を負う|がある)'),
    words('수 있(?:다|습니다|음|으며|으나|고|지만)', '(?:may|can)\\b(?! not| be (?:deemed|found))|(?:is|are) entitled to|(?:has|have) the right to', '(?<!не )(?:вправе|мо(?:жет|гут)|име[юе]т право)', '(?:ことができる|ことができます|てもよい)(?=[。、が）]|$)'),
  ] },
  { a: 'before', b: 'after', of: [
    words('(?:이전|전)(?:에|까지|의)(?![가-힣])|[가-힣]기\\s?전(?![가-힣])', 'before\\b(?! (?:they|it|you|we|he|she)\\b| (?!signing|meeting|closing|opening|hearing|filing|beginning)\\w+ing\\b)|prior\\b|in advance', 'до (?:\\p{L}+ )?(?:истечени|начал|окончани|дат|момент|подписани|заключени|получени|вступлени|поставк|срок|вычет|уплат)|прежде|перед|предварительн|заранее|за \\d', '前(?:に|の|まで)|事前|あらかじめ'),
    words('(?:이후|후|뒤)(?:에|에도|에만|에야|부터|의)?(?![가-힣])|다음\\s', 'after\\b|following\\b|upon\\b|from\\b|since\\b|once\\b', 'после(?!\\p{L})|по (?:истечени|окончани|получени|завершени)|с(?:о)? (?:дня|даты|момента)|начиная', '(?:以後|以降|[^前午]後)(?:に|の|も|、|は)?'),
  ] },
  { a: 'exclusive', b: 'non-exclusive', selfNegated: true, of: [
    words('(?<!비)독점|전속', '(?<!non[- ]?)exclusive\\b(?! of)', 'исключительн(?:ая|ую|ой|ое|ые|ых|ого|ым|ыми)(?!\\p{L})', '(?<!非)独占'),
    words('비독점', 'non[- ]?exclusive', 'неисключительн|прост(?:ая|ую|ой) лиценз', '非独占'),
  ] },
  { a: 'approve', b: 'reject', of: [
    words('승인|가결|수락|동의', 'approv|accept|consent|adopt|agree[ds]?\\b', 'утверд|утвержд|одобр|соглас|принят|принял|принима', '承認|可決|同意|承諾|受諾'),
    words('부결|거부|거절|반려|기각', 'reject|refus|declin|den(?:y|ied|ies)\\b|dismiss', 'отклон|отказ|отверг', '否決|拒否|拒絶|却下|棄却'),
  ] },
  { a: 'propose', b: 'decide', of: [
    words('제안|건의|발의', 'propos|suggest|recommend', 'предлож|предлага|рекоменд', '提案|提言|建議'),
    words('결정|의결|결의', 'decid|decision|resol(?:ve|ution)', 'постанов|реши(?:л|т)|решени|единоглас', '決定|決議|議決'),
  ] },
  { a: 'consent', b: 'notice', of: [
    words('동의|승인|승낙|허락', 'consent|approv|permission|agree(?:s|d|ment of)\\b', 'соглас|одобр|разрешени|утвержд', '同意|承諾|承認|許可'),
    words('통지|통보|알리|알려', 'noti(?:ce|f)|inform', 'уведом|извещ|извест|сообщ', '通知|通告|知らせ|連絡'),
  ] },
  { a: 'increase', b: 'decrease', of: [
    words('증가|인상|증액|상승|상향', 'increas|rais(?:e|ed|ing)\\b|r[io]se\\b', 'увелич|повыш|повыс|рост(?!\\p{L})', '増加|引き?上げ|増額|上昇'),
    words('감소|인하|감액|하락|하향', 'decreas|reduc|lower(?:s|ed|ing)?\\b|f[ae]ll\\b|cut\\b', 'уменьш|сниж|сниз|сокращ|сократ', '減少|引き?下げ|減額|低下|下落'),
  ] },
  { a: 'begin', b: 'end', of: [
    words('시작|개시|착수', 'beg[iau]n|commenc|start', 'нача[лтв]|начин|приступ', '開始|着手'),
    words('종료|만료|완료|마감|중단', 'end(?:s|ed|ing)?\\b|expir|terminat|clos(?:e|ed|es|ing)\\b|complet|finish|ceas|suspend', 'оконч|законч|истек|истеч|заверш|прекра', '終了|満了|完了|締切|締め切|中断'),
  ] },
  { a: 'valid', b: 'void', selfNegated: true, of: [
    words('(?<!무)유효|효력이 (?:있|발생)', '(?:valid|enforceable|effective)\\b', '(?:действительн|действует|в силе|вступа)', '(?<!無)有効|効力を(?:生|有)'),
    words('무효|효력이 없|효력을 잃', 'void\\b|invalid|null\\b|unenforceable', 'недействительн|ничтожн|утра(?:чивает|тил)', '無効|効力を(?:失|有しない)'),
  ] },
  { a: 'lend', b: 'borrow', of: [
    words('대여|대출해|빌려주', '(?:lend|lent|loans? (?:to|the))', 'предостав\\p{L}+ (?:\\p{L}+ ){0,3}за[йе]м|займодав', '貸し?付|貸与|貸し出'),
    words('차용|빌리|빌린|대출받', 'borrow', 'получ\\p{L}+ (?:\\p{L}+ ){0,3}за[йе]м|заемщик|заимств', '借り?入|借用|借り受'),
  ] },
  { a: 'all', b: 'some', of: [
    words('모든|모두|전부|전체|전원|일체', 'all\\b|every\\b|each\\b|entire|any\\b|whole\\b', 'вс(?:е|ех|ем|еми|я|ю|ей|его|ему)(?!\\p{L})|кажд|люб|полност|цел(?:ый|ая|ое|ые|иком)', 'すべて|全て|全(?:員|部|額|体|社)|一切|各|いかなる'),
    words('(?<![가-힣])일부(?!터)', 'some\\b|partial|part of', 'некотор|част(?:ь|и|ичн)(?!\\p{L}*н)', '一部'),
  ] },
  { a: 'earlier', b: 'later', of: [
    words('(?:빠른|이른|먼저 도래하는)\\s?(?:날|시점|일자|때)', 'earlier (?:of|to)|whichever (?:is|comes|occurs) (?:first|earlier|sooner)|earliest', '(?:более ранн|наиболее ранн|раньше)', '早い(?:日|方|時)|早く到来'),
    words('(?:늦은|나중에 도래하는)\\s?(?:날|시점|일자|때)', 'later (?:of|to)|whichever (?:is|comes|occurs) (?:last|later)|latest', '(?:более поздн|наиболее поздн|позже)', '遅い(?:日|方|時)|遅く到来'),
  ] },
  { a: 'morning', b: 'afternoon', of: [
    words('오전', '(?<=\\d ?)a\\.?m\\b|morning', '(?:утр)', '午前'),
    words('오후', '(?<=\\d ?)p\\.?m\\b|afternoon|evening', '(?:вечер|дня(?= |\\.|,|$)(?<=\\d (?:час(?:а|ов) )?дня))', '午後'),
  ] },
  { a: 'and', b: 'or', of: [
    words('(?<=[가-힣]{2})(?:와|과)\\s(?=[가-힣]{2})|및|그리고', 'and\\b(?!/)', 'и(?!\\p{L})(?!/)(?! (?:более|менее|выше|ниже|ранее|позднее)(?!\\p{L}))', '及び|および|並びに|ならびに|かつ'),
    words('또는|혹은|이나\\s|거나', '(?<!/)or\\b(?! (?:more|less|fewer|earlier|later|over|under)\\b)|either\\b', '(?:или|либо)(?!\\p{L})', '又は|または|若しくは|もしくは|あるいは|いずれか'),
  ] },
  { a: 'direct', b: 'indirect', of: [
    words('직접', 'direct(?:ly)?\\b', 'прям(?:ой|ая|ую|ые|ых|ым|ого|о)(?!\\p{L})', '直接'),
    words('간접', 'indirect', 'косвенн', '間接'),
  ] },
  { a: 'written', b: 'oral', of: [
    words('서면', 'writ(?:ten|ing)', 'письмен', '書面|文書'),
    words('구두|구술', 'oral|verbal', 'устн', '口頭'),
  ] },
  { a: 'renew', b: 'terminate', of: [
    words('갱신|연장', 'renew|exten(?:d|sion)', 'продл|пролонг|возобнов', '更新|延長'),
    words('종료|해지|해제|소멸', 'terminat|expir|(?:ends|ended)\\b|cancel', 'прекра|расторг|расторж|истека|истеч|окончи|оканчив', '終了|解除|解約|消滅'),
  ] },
  { a: 'majority', b: 'unanimous', of: [
    words('과반수|다수결', 'majority', 'большинств', '過半数|多数決'),
    words('만장일치|전원의?\\s?(?:찬성|동의|합의)|전원\\s?일치', 'unanim|(?:all|each|every one) (?:of )?(?:the )?(?:members|directors|shareholders|partners)', 'единогласн|единодушн|всеми? (?:\\p{L}+ )?(?:член|участник|директор)', '全会一致|全員一致|全員の(?:賛成|同意|合意)'),
  ] },
  { a: 'draft', b: 'final', of: [
    words('초안|시안|잠정', 'draft|provisional|preliminary', 'черновик|предварительн|проект(?:а|у|ом|е)? (?:бюджет|протокол|договор|соглашени|решени|резолюци|отч[её]т)', '草案|素案|原案|暫定'),
    words('확정|최종', 'final(?!ly)', 'окончательн|утвержд[её]нн|итогов', '確定|最終'),
  ] },
  { a: 'jointly liable', b: 'liable for its own share', of: [
    words('연대', 'joint(?:ly)?\\b', 'солидарн', '連帯'),
    words('자기\\s?(?:몫|부담)|각자의?\\s?(?:몫|부담|지분)|지분\\s?비율|분할\\s?(?:책임|채무)', '(?:own|respective|pro[- ]rata) (?:share|part|portion)', '(?:сво|соответствующ)\\p{L}+ дол|долев', '負担部分|分割(?:責任|債務)|各自の(?:負担|持分)'),
  ] },
  { a: 'new', b: 'used', of: [
    words('신품|새\\s?(?:제품|물품|상품|장비|부품|기계)', '(?:brand[- ])?new (?:and unused )?(?:goods|products?|equipment|items?|parts?|machin|units?)', 'нов(?:ый|ые|ого|ых|ое|ую|ая) (?:товар|оборудовани|продукци|издели|детал|запчаст)', '新品'),
    words('중고', '(?<!not )(?:used|second-?hand|refurbished) (?:goods|products?|equipment|items?|parts?|machin|units?)', 'бывш\\p{L}+ в употреблени|б/у|подержанн', '中古'),
  ] },
  { a: 'absent', b: 'present', selfNegated: true, of: [
    words('불참|결석|(?:참석|출석)(?:하지|치) ', 'absent\\b|not (?:attend|present)', 'отсутствова|отсутствующ|не присутств', '欠席|不参加|(?:出席|参加)(?:しな|せず|しませ|できな)'),
    words('(?:참석|출석)(?!하지|치 )', '(?<!not )attend|(?:was|were) present|members present', '(?<!не )присутств', '(?:出席|参加)(?!しな|せず|しませ|できな)'),
  ] },
]

/** Small words that carry a limit. Dropping one widens the clause. */
const KEPT: { name: string; source: Words; target: Words }[] = [
  {
    name: 'only',
    source: words('(?<=[가-힣])(?<![다지미불그])만(?=\\s)(?<![\\d천백십]만)|에만|으로만|에 한하여|에 한한다|오직', '(?<!not )only\\b|solely\\b|exclusively\\b', '(?<!не )только|лишь(?!\\p{L})', 'のみ|(?<!いた)だけ|に限り|に限る'),
    target: words('만(?![약일료기족])|뿐|한하|한정|오직|제한|단독|유일|반드시|꼭', 'only|sole|exclusive|limited|restrict|unless|except|other than|until|just\\b|alone|always|be sure', 'только|лишь|исключительн|единствен|ограничен|кроме|не (?:ранее|иначе|более)|пока|обязательно', 'のみ|(?<!いた)だけ|限|でなければ|専ら|しか|まで|唯一|除|必ず'),
  },
  {
    name: 'at any time',
    source: words('언제든지|언제라도', '(?<!not )(?<!if )at any time\\b(?! (?:during|before|within|after|prior))', '(?<!не )в любо(?:е время|й момент)', 'いつでも'),
    target: words('언제|수시', 'any ?time|whenever|always', 'в любо|когда угодно|всегда', 'いつ|随時|何時'),
  },
  {
    name: 'night',
    source: words('야간', 'night(?!s?\\b (?:stay|accommodation))', 'ночн', '夜間|夜勤'),
    target: words('야간|밤|심야|철야', 'night|after hours|evening', 'ноч', '夜'),
  },
  {
    name: 'draft',
    source: words('초안', 'draft (?:minutes|agreement|contract|budget|report|resolution)', 'проект\\p{L}* (?:протокол|договор|бюджет|решени|соглашени|отч[её]т)', '草案|議事録案|素案'),
    target: words('초안|시안|잠정|안(?=[이가을를은는에의\\s])', 'draft|proposed|preliminary', 'проект|чернов|предварительн', '案|ドラフト|下書き'),
  },
  {
    name: 'to its knowledge',
    source: words('아는 (?:한|범위)|알고 있는 (?:한|범위)', '(?:to|of) (?:the best of )?(?:[\\w’\']+ ){1,3}knowledge\\b|(?:so|as) far as (?:[\\w’\']+ ){1,3}(?:is |are )?aware', 'насколько (?:\\p{L}+ ){1,2}известно', '知(?:る|り得る|っている)限り'),
    target: words('아는|알고|인지', 'knowledge|knows?\\b|aware', 'насколько|извест|знает|осведомл', '知'),
  },
  {
    name: 'consecutive',
    source: words('연속(?:하여|된|으로|해서|\\s?\\d)', 'consecutive', '(?<=(?:дн\\p{L}{1,3}|раза?|месяц\\p{L}*) )подряд', '連続し'),
    target: words('연속|연달아|계속|연이어|내리', 'consecutive|in a row|successive|continuous|running|straight', 'подряд|последовательн|непрерывн', '連続|継続|続けて'),
  },
  {
    name: 'percentage points',
    source: words('(?:퍼센트|%|％)\\s?(?:포인트|p(?![a-z]))', 'percentage points?', 'процентн\\p{L}+ пункт|п\\.\\s?п\\.', '(?:パーセント|%|％)ポイント'),
    target: words('포인트|[%％]\\s?p', 'points?\\b|pp\\b|p\\.p\\.', 'пункт|п\\.\\s?п\\.|пп(?!\\p{L})', 'ポイント'),
  },
  {
    name: 'in writing',
    source: words('서면', 'in writing\\b|written\\b(?! in)', 'письмен', '書面'),
    target: words('서면|문서|서류|기재|명시|기록', 'writ|document', 'письм|документ|запис', '書面|文書|書類|記載|書いた'),
  },
  {
    name: 'except',
    source: words('제외한|제외하고|외에는', 'except(?:ing)?\\b(?! as)|excluding\\b|other than\\b', '(?:кроме|за исключением)', '(?:を|は)除(?:く|き|いて)|(?<!それ)以外の'),
    target: words('제외|외에|외의|이외|별도|아닌|단,|다만|불포함|빼고|예외|그러하지|그\\s?(?:밖|외)의', 'except|exclu|other than|besides|apart from|unless|save for|not |outside|but|any other|net of|otherwise|without', '(?:кроме|исключ|помимо|не(?!\\p{L})|если|иной|ины|без)', '除|以外|別|抜き|のほか|ただし|但し|ない|含ま'),
  },
  {
    name: 'both parties',
    source: words('양\\s?당사자|쌍방|양측', 'both parties|the parties\\b|neither party|either party|each party', 'обе(?:их|им|ими)? сторон|ни одна из сторон|каждая (?:из )?сторон', '両当事者|双方|各当事者'),
    target: words('당사자|쌍방|양측|양사|서로|상호|상대방|각자', 'part(?:y|ies)\\b|both|each|mutual|either|neither|they\\b', 'сторон|оба(?!\\p{L})|обе|взаимн|кажд|друг друга', '当事者|双方|両者|両社|相互|互い|相手方|各'),
  },
]

/** Words that make a clause apply only in some case. */
const CONDITION: Words = words(
  '경우|때(?:에|는|까지)|[가-힣]면(?=[\\s,])|인한|인해|인하여|따른|한하여|조건으로|이상(?=\\s)|않는 한|시(?:에|에는)?(?=[\\s,])|[가-힣](?:어|아|셔|여|라)도(?=[\\s,])|만약|만일|(?:받아|얻어)(?=[\\s,])',
  'if|when|where|whenever|unless|provided|in (?:the )?(?:case|event)|upon|once|should\\b(?= \\p{L}+ \\p{L}+)|as long as|until|after|on condition|subject to|absent|without|during|while|except|any\\b|on \\w+ing\\b|otherwise|on (?:presentation|request|demand|delivery|receipt)\\b|with (?:[\\w’\']+ ){0,4}(?:approval|consent|permission|agreement)',
  'если|любо(?:е|й|му)|(?:^|[.!?]\\s)\\p{L}+(?:[аиеуя]в|вшись)\\s|при(?!\\p{L})|когда|в случа|пока|после|до(?!\\p{L})|по(?!\\p{L})|услови|без(?!\\p{L})|в отсутств|кроме|иначе|в противном|с (?:\\p{L}+ ){0,3}(?:согласи|разрешени|одобрени)',
  '場合|とき|(?:得|受け)て|時(?=[、にはの])|(?:れ|け|え|せ|て|め|べ|ね|げ)ば|たら|なら|限り|条件|際|後|以上|と、|においては|前|まで',
)
const IF: Words = words('(?:(?<!(?:이|그|이러한|그러한)\\s?)경우|만약|만일)|(?:으|하|되|좋)면(?=[\\s,])(?!\\s*안)', '(?:if|unless|in the event)\\b', '(?:если|(?<!(?:этом|таком|любом) )в случае)(?!\\p{L})', '(?<!この|その|かかる)場合|(?:れ|け|え|せ|め|べ|ね|げ)ば(?=、)|(?<=[いた])ときは')

const WEEKDAYS: Record<MtLang, string[]> = {
  kr: ['월', '화', '수', '목', '금', '토', '일'].map(d => `${d}요일`),
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  ru: ['понедельник', 'вторник', 'сред(?:а|у|е|ы)(?!\\p{L})', 'четверг', 'пятниц', 'суббот', 'воскресень'],
  jp: ['月', '火', '水', '木', '金', '土', '日'].map(d => `${d}曜`),
}
const weekdays = (text: string, lang: MtLang) => WEEKDAYS[lang].flatMap((name, i) => new RegExp(`(?<!\\p{Lu}|\\p{Ll})(?:${name})`, 'iu').test(text) ? [i] : [])

/** "2% per month": how often something recurs. */
const EVERY: [string, Words][] = [
  ['day', words('매일|일당|하루에?', '(?:per|a|each|every) day\\b|daily', 'в (?:день|сутки)|ежедневн|за каждый день', '毎日|1日(?:当|あ)たり|日額|日々')],
  ['two weeks', words('격주|2주(?:마다|에 한)', 'every (?:other|second|two) weeks?|bi-?weekly|fortnight', 'раз в две недели|через неделю|кажд\\p{L}+ две недели', '隔週|2週間(?:ごと|に[1一]回)')],
  ['week', words('매주|주당|주간', '(?:per|a|each|every) week\\b|weekly', 'в неделю|еженедельн|кажд\\p{L}+ недел', '毎週|週当たり|1週間')],
  ['month', words('매월|매달|월(?=\\s?\\d+(?:\\.\\d+)?\\s?%)|월별|월간|월정', '(?:per|a|each|every) month\\b|monthly', 'в месяц|ежемесячн|кажд\\p{L}+ месяц|месячн', '毎月|月(?=\\d+(?:\\.\\d+)?\\s?[%％])|月額|月々|月間')],
  ['quarter', words('매\\s?분기|분기(?:마다|별|당)', '(?:per|a|each|every) quarter\\b|quarterly', 'ежеквартальн|кажд\\p{L}+ квартал|раз в квартал|за квартал', '毎四半期|四半期(?:ごと|毎|別)')],
  ['year', words('매년|해마다|연간|연(?=\\s?\\d+(?:\\.\\d+)?\\s?%)|연\\s?이율', '(?:per|a|each|every) (?:year|annum)\\b|annual|yearly|p\\.a\\.', 'в год|годовых|ежегодн|кажд\\p{L}+ год', '毎年|年間|年(?=\\d+(?:\\.\\d+)?\\s?[%％])|年額|年率|年利')],
]

/** Days, months and years counted from another date. "지난 3월 11일" is "March 11", not "March 11 last month". */
const RELATIVE: [string, Words][] = [
  ['yesterday', words('어제|전일|전날|하루 전|직전\\s?(?:영업|근무)?일', 'yesterday|(?:previous|preceding|prior) (?:business |working )?day|(?<!every |each )(?:one )?day (?:before|prior|preceding)', '(?:вчера|накануне|предыдущ\\p{L}+ (?:\\p{L}+ )?д(?:ень|ня)|за (?:один |1 )?день до|предшеств\\p{L}+ (?:\\p{L}+ )?д(?:ень|ня))', '昨日|前日|前の?営業日|1日前')],
  ['the next day', words('내일|익일|이튿날|다음\\s?(?:날|영업일|근무일)|익영업일', 'tomorrow|overnight|next-day|(?:next|following|succeeding) (?:business |working |calendar )?day|day (?:after|following|next)', '(?:завтра|следующ\\p{L}+ (?:\\p{L}+ )?(?:день|дня|днем|днём)|(?:дня|день), следующ)', '明日|翌日|翌営業日|次の営業日')],
  ['last week', words('지난\\s?주|저번\\s?주|전주(?!시)', '(?:last|previous|preceding|prior) week\\b', '(?:прошл|предыдущ)\\p{L}+ недел', '先週|前週')],
  ['next week', words('다음\\s?주|차주(?=\\s?(?:[월화수목금토일]요일|중(?=\\s|에)|초|말(?=\\s|까지|에)))', '(?:next|following) week\\b', 'следующ\\p{L}+ недел', '来週|翌週')],
  ['last month', words('지난\\s?달|저번\\s?달|전월|직전\\s?월', '(?:last|previous|preceding|prior) (?:calendar )?month\\b', '(?:прошл|предыдущ|истекш|предшеств)\\p{L}+ (?:\\p{L}+ )?месяц|прошлого месяца', '先月|前月')],
  ['next month', words('다음\\s?달|익월|내달|차월', '(?:next|following|succeeding|subsequent) (?:calendar )?month\\b|month (?:after|following)', 'следующ\\p{L}+ (?:\\p{L}+ )?месяц|месяц\\p{L}*, следующ', '来月|翌月|次月')],
  ['last year', words('지난\\s?해|작년|전년|직전\\s?(?:1\\s?년|연도|년도|해|사업연도|회계연도)', '(?:last|previous|preceding|prior) (?:calendar |financial |fiscal |business )?year\\b', '(?:прошл|предыдущ|истекш|предшеств)\\p{L}+ (?:\\p{L}+ )?год', '昨年|去年|前年|前事業年度|直前の?1年')],
  ['next year', words('내년|다음\\s?해|이듬해|익년|차년도|다음\\s?(?:연도|년도)', '(?:next|following|succeeding|subsequent) (?:calendar |financial |fiscal |business )?year\\b|year (?:after|following)', 'следующ\\p{L}+ (?:\\p{L}+ )?год|год\\p{L}*, следующ', '来年|翌年|次年度|翌事業年度')],
]

/** What a deadline is counted from. Several names may fit one event, so a change is reported only when the old one is gone and a new one came. */
const EVENTS: [string, Words][] = [
  ['delivery', words('인도|납품|배송|공급(?![자사인업])|납입', 'deliver|suppl(?:y|ied)\\b|shipment|shipped|handover', '(?:постав(?!щик)|достав|переда|отгруз)', '引き?渡|納品|納入|配送|供給(?!者)')],
  ['order', words('주문|발주', '(?:purchase )?orders?\\b|ordered', 'заказ(?!чик)', '注文|発注')],
  ['signing', words('체결|서명|날인|계약일', 'sign|execut|conclu|date of (?:this|the) (?:agreement|contract)|enter(?:ed|ing) into', '(?:подпис|заключ)', '締結|署名|調印|契約日')],
  ['acceptance', words('검수|검사|인수|합격|승낙', 'accept|inspect', '(?:при[её]мк|принят|осмотр|инспекц|провер)', '検収|検査|受入|受け入れ|合格|受諾|承諾')],
  ['receipt', words('수령|접수|받은|받는|수신', 'recei', 'получ', '受領|受け取|受けた|受信|受理|到達')],
  ['invoice', words('청구서|송장|계산서|인보이스', 'invoice|\\bbill', '(?:сч[её]т(?:а|у|ом|е)?(?!\\p{L})|инвойс|накладн)', '請求書|インボイス|送り状')],
  ['end', words('종료|만료|해지|해제|끝난', 'terminat|expir|end\\b|ended|completion', '(?:прекращ|расторж|оконча|истеч|заверш)', '終了|満了|解除|解約')],
  ['payment', words('지급일|입금|송금|납부일', 'payment date|(?:date of|after|of|upon) (?:the )?payment|remit', '(?:дня|даты|после|момента) (?:оплаты|уплаты|платежа)|перечисл', '支払日|支払後|入金|振込|送金')],
  ['notice', words('통지|통보|고지', 'noti(?:ce|f)', '(?:уведом|извещ)', '通知|通告')],
]
const COUNTED_FROM = words('\\d+\\s?(?:영업)?(?:일|개월|주|시간|년)', '\\d+\\)? (?:business |working |calendar )?(?:day|month|week|hour|year)', '\\d+(?:\\)|-)? ?(?:\\([^)]*\\) )?(?:\\p{L}+ )?(?:дн|день|сут|месяц|недел|час|лет|год)', '\\d+\\s?(?:営業)?(?:日|か月|ヶ月|カ月|週|時間|年)')

function besideTime(text: string, lang: MtLang): string {
  const reach = Math.round(36 * LENGTH[lang])
  return [...text.matchAll(COUNTED_FROM[lang])].map((m) => text.slice(Math.max(0, m.index - reach), m.index + m[0].length + reach)).join(' | ')
}

/** Typical letters needed for the same content, relative to English. */
export const LENGTH: Record<MtLang, number> = { kr: 0.5, en: 1, ru: 1.08, jp: 0.5 }

const MONTHS: Record<'en' | 'ru', string[]> = {
  en: ['January', 'February', 'March', 'April', 'May(?=,? \\d)|(?<=\\d(?:st|nd|rd|th)?(?: of)? )May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  ru: ['январ', 'феврал', 'март', 'апрел', 'ма(?:й|я|е|ю)(?!\\p{L})', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'],
}
function months(text: string, lang: MtLang): Set<number> {
  if (lang === 'kr' || lang === 'jp') return new Set([...text.matchAll(/(?<![\d.])(1[0-2]|[1-9])\s*[월月](?![가-힣]*간|間)/gu)].map(m => Number(m[1])))
  return new Set(MONTHS[lang].flatMap((name, i) => new RegExp(`(?<!\\p{L})(?:${name})`, lang === 'ru' ? 'iu' : 'u').test(text) ? [i + 1] : []))
}

const EXCEPT = words('제외|외에|이외|없이', '(?:other than|except|exclud|without|unless)', '(?:кроме|за исключением|исключ|без)', '除|以外|なく')

const WHICHEVER = words('(?:빠른|이른|먼저|늦은|나중)', 'earlier of|later of|whichever', '(?:ранн|раньше|поздн|позже)', '早い|遅い')

/** "Before then" may become "until then". */
const UNTIL = words('까지', '(?:until|till|by|no later than)\\b', 'до(?!\\p{L})|не позднее', 'まで')

export const has = (text: string, re: RegExp) => text.search(re) >= 0

/** `negated` says that one side has more negatives, so "not approved" may stand for "rejected". */
const LIABLE = words('(?:자|인|사)의\\s?(?:총\\s?)?손해\\s?배상', '(?:er|or|ee|party)[’\']s (?:total |aggregate |maximum )?liability', 'ответственност\\p{L}* (?:Поставщик|Покупател|Исполнител|Заказчик|Продавц|Подрядчик|Арендатор|Арендодател)', '[者人主]の(?:損害)?賠償')
/** «возмещение убытков Поставщика» is money the Supplier receives. */
const OWN_LOSS = words('(?!)', '(?!)', '(?:компенсаци|возмещени)\\p{L}* (?:убытк|ущерб)\\p{L}* (?:Поставщик|Покупател|Исполнител|Заказчик|Продавц|Подрядчик|Арендатор|Арендодател)', '(?!)')

export function oppositeWarnings(source: string, target: string, from: MtLang, to: MtLang, negated: boolean, negative: boolean): string[] {
  const out: string[] = []
  // Long clauses use both words of a pair in many places.
  if (source.length / LENGTH[from] < 400) {
    const restricted = KEPT[0]!
    for (const { a, b, selfNegated, of: [first, second] } of OPPOSITES) {
      if (negated && !selfNegated) continue
      // "may only be made in writing" and "shall be made only in writing" agree.
      if (a === 'must' && has(source, restricted.source[from]) && has(target, restricted.target[to])) continue
      if (a === 'before' && has(source, first[from]) && has(target, UNTIL[to]) && !has(target, first[to])) continue
      // "Neither A nor B" and "other than A or B" are "A and B" in other languages.
      // "The later of A and B" is "A or B, whichever is later".
      if (a === 'and' && (has(source, WHICHEVER[from]) || has(target, WHICHEVER[to]))) continue
      if (a === 'and' && (negative || has(source, EXCEPT[from]) || has(target, EXCEPT[to]))) continue
      const was = [has(source, first[from]), has(source, second[from])]
      const is = [has(target, first[to]), has(target, second[to])]
      if (was[0] && !was[1] && is[1] && !is[0]) out.push(`Check “${a}”: the translation says “${b}”`)
      if (was[1] && !was[0] && is[0] && !is[1]) out.push(`Check “${b}”: the translation says “${a}”`)
    }
  }
  for (const { name, source: said, target: kept } of KEPT) {
    if (has(source, said[from]) && !has(target, kept[to])) out.push(`Check “${name}”: it is not in the translation`)
  }
  // "오직 사무실 용도로만" says it once.
  const onlyIn = (text: string, lang: MtLang, side: 'source' | 'target') => [...text.replace(/["“«「『][^"”»」』]{1,60}["”»」』]/gu, ' ').replace(/오직(?=[^.,]{0,40}만)|唯一(?=[^。、]{0,40}のみ)/gu, ' ').matchAll(new RegExp(KEPT[0]![side][lang].source, 'giu'))].length
  if (source.length / LENGTH[from] < 300 && onlyIn(source, from, 'source') && onlyIn(target, to, 'source') > onlyIn(source, from, 'target')) out.push('Check “only”: the translation says it more often than the source')
  if (has(source, LIABLE[from]) && has(target, OWN_LOSS[to])) out.push('Check whose losses: a party’s liability reads as compensation for its own losses')
  const every = (text: string, lang: MtLang) => EVERY.filter(([, re]) => has(text, re[lang])).map(([name]) => name)
  const was = every(source, from)
  const is = every(target, to)
  if (was.length && is.length && !was.some(name => is.includes(name))) out.push(`Check how often: every ${was.join(', ')} became every ${is.join(', ')}`)
  for (const [name, re] of RELATIVE) {
    if (has(target, re[to]) && !has(source, re[from])) out.push(`Check “${name}”: it is not in the source`)
    else if (has(source, re[from]) && !has(target, re[to]) && RELATIVE.some(([other, words]) => other !== name && has(target, words[to]) && !has(source, words[from]))) out.push(`Check “${name}”: it is not in the translation`)
  }
  if (source.length / LENGTH[from] < 300 && has(source, COUNTED_FROM[from]) && has(target, COUNTED_FROM[to])) {
    const [near, nearNow] = [besideTime(source, from), besideTime(target, to)]
    const lost = EVENTS.filter(([, re]) => has(near, re[from]) && !has(target, re[to]))
    const came = EVENTS.filter(([, re]) => has(nearNow, re[to]) && !has(source, re[from]))
    if (lost.length === 1 && came.length === 1) out.push(`Check what the time is counted from: ${lost[0]![0]} became ${came[0]![0]}`)
  }
  if (has(source, IF[from]) && !has(target, CONDITION[to])) out.push('Check “if”: the condition is not in the translation')
  const [days, newDays] = [weekdays(source, from), weekdays(target, to)]
  if (newDays.length) for (const day of days) if (!newDays.includes(day)) out.push(`Check the day: ${WEEKDAYS.en[day]} is not in the translation`)
  const [dated, redated] = [months(source, from), months(target, to)]
  if (redated.size) for (const month of dated) if (!redated.has(month)) out.push(`Check the month: month ${month} is not in the translation`)
  return out
}
