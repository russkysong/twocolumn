import type { MtLang } from './mt-rules'
import { has, words } from './opposite-checks'

/** Terms that exclude each other. Each line: name, Korean, English, Russian, Japanese. */
type Term = [name: string, kr: string, en: string, ru: string, jp: string]
const GROUPS: Term[][] = [
  // money
  [['gross', '총(?:매출|이익|소득|수익|중량)', 'gross (?!neglig)', 'валов|брутто', '総(?:売上|利益|所得|収入|重量)|粗利'],
    ['net', '순(?:이익|매출|소득|수익|중량)', 'net (?:profit|income|sales|revenue|weight|price|amount|proceeds|earnings)', 'чист\\p{L}+ (?:приб|выруч|доход|вес)|нетто', '純(?:利益|売上|所得|収入|重量)']],
  [['free of charge', '무상|무료', 'free of charge|at no (?:additional |extra )?(?:cost|charge)|without charge|gratis|complimentary', 'бесплатн|безвозмездн', '無償|無料'],
    ['paid', '유상|유료', 'for a fee|for consideration|chargeable|against payment', 'за плату|платн|возмездн', '有償|有料']],
  [['advance payment', '선급|선불|선금|선납', 'advance payment|prepa(?:y|id)|down ?payment|paid in advance|payable in advance', 'аванс|предоплат|предварительно (?:оплач|внес)|заранее', '前払|前金|前渡'],
    ['balance', '잔금|잔액|후불', 'balance\\b|in arrears', 'остат|остав\\p{L}+ (?:сумм|част)|постоплат|по факту', '残金|残額|残代金|後払']],
  [['lump sum', '일시불|일시금', 'lump[- ]sum|single payment|one payment', 'единовременн', '一括払|一時払|一時金'],
    ['instalments', '분할\\s?(?:납부|지급|상환|불)|할부', 'instal?lments?', 'рассрочк|частями|по частям', '分割(?:払|支払|返済|納付)|割賦']],
  [['fixed', '고정', 'fixed\\b', 'фиксирован|тв[её]рд\\p{L}+ цен', '固定'],
    ['variable', '변동', 'variable|floating|fluctuat', 'переменн|плавающ|колебл', '変動']],
  [['principal', '원금', 'principal\\b', 'основн\\p{L}+ (?:сумм|долг)', '元本|元金'],
    ['interest', '이자', 'interest\\b', 'процент(?:ы|ов|ам|ами)(?!\\p{L})', '利息|利子']],
  [['profit', '이익|흑자', 'profit', 'прибыл|выгод', '利益|黒字'], ['loss', '손실|적자', 'loss(?:es)?\\b|deficit', 'убыт', '損失|赤字']],
  [['revenue', '매출|수익', 'revenue|income|sales\\b', 'выручк|доход', '売上|収入|収益'], ['expenses', '비용|경비|지출', 'expens|costs?\\b', 'расход|затрат|издерж', '費用|経費|支出']],
  [['deposit', '보증금', '(?:security )?deposit\\b', 'депозит|обеспечительн\\p{L}+ плат[её]ж|залог', '保証金|敷金'], ['rent', '임대료|차임|월세', 'rent\\b', 'арендн\\p{L}+ плат', '賃料|家賃']],
  [['cash', '현금', 'cash\\b(?! flow)', 'наличн', '現金'], ['bank transfer', '계좌\\s?이체|송금', 'bank transfer|wire transfer|remit', 'банковск\\p{L}+ перевод|безналичн', '振込|送金'],
    ['cheque', '수표|어음', 'cheques?\\b|promissory', 'чек(?:а|ом|и|ов)?(?!\\p{L})|вексел', '小切手|手形']],
  // remedies and disputes
  [['repair', '수리(?!적)|수선', 'repair', 'ремонт|почин', '修理|修繕'], ['replace', '교체|교환', 'replac', 'замен', '交換|取り?替'],
    ['refund', '환불|환급', 'refund', 'возврат\\p{L}* (?:денег|денежн|средств|оплат)', '返金|払い?戻']],
  [['arbitration', '중재', 'arbitra', 'арбитраж|третейск', '仲裁'], ['court', '소송|법원|재판', 'courts?\\b|litigat|lawsuit', 'суд(?:а|у|е|ом|ы|ах|ебн\\p{L}+)?(?!\\p{L})', '訴訟|裁判']],
  [['intent', '고의', 'wil+ful|intent(?:ion|ional|ionally)?\\b', 'умыш|умысл|намеренн|преднамеренн', '故意'], ['negligence', '과실', 'negligen', 'неосторожн|небрежн|халатн', '過失']],
  [['suspend', '정지', 'suspen', 'приостан', '停止'], ['terminate', '해지|해제', 'terminat|rescind|rescission', 'расторж|расторг', '解除|解約']],
  [['injury', '부상|상해', 'injur', 'травм|ранени|увечь', '負傷|傷害|けが|怪我'], ['death', '사망', 'death|died\\b|fatal', 'смерт|погиб|гибел', '死亡']],
  // who
  [['staff', '직원|근로자|종업원', 'employees?\\b|staff\\b|personnel|workers?\\b', 'работник|сотрудник|персонал', '従業員|社員|職員|労働者'],
    ['visitors', '방문객|방문자|내방객', 'visitor|guests?\\b', 'посетител|гост(?:ь|и|ей|ям|ями)(?!\\p{L})', '来訪者|訪問者|来客'],
    ['subcontractors', '하도급|하수급|협력업체', 'subcontract', 'субподряд', '下請|協力会社']],
  [['employer', '고용주|사용자', 'employer', 'работодател', '雇用主|雇い主|使用者'], ['employee', '근로자|피고용인|직원', 'employees?\\b|workers?\\b', 'работник|сотрудник', '労働者|従業員|被用者']],
  [['disclosing party', '공개\\s?당사자|정보\\s?(?:제공자|공개자)|제공\\s?당사자', 'disclosing party|discloser', 'раскрывающ', '開示(?:者|当事者)'],
    ['receiving party', '수령\\s?당사자|정보\\s?수령자|수령자|수신\\s?당사자', 'receiving party|recipient', 'получающ|принимающ', '受領(?:者|当事者)|被開示者']],
  [['licensor', '라이[선센]서|(?<!피)허락자', 'licensor', 'лицензиар', 'ライセンサー|(?<!被)許諾者'], ['licensee', '라이[선센]시|실시권자|피허락자', 'licensee', 'лицензиат', 'ライセンシー|被許諾者|実施権者']],
  [['insurer', '(?<!피)보험(?:자|사|회사)', 'insurers?\\b|insurance company|underwriter', 'страховщик|страхов\\p{L}+ компан', '(?<!被)保険者|保険会社'], ['insured', '피보험자', '(?:the |an )insured\\b|insured (?:party|person)', 'застрахованн\\p{L}+ лиц|страхователь', '被保険者']],
  [['transferor', '양도인', 'transferor|assignor', 'цедент|отчуждател', '譲渡人'], ['transferee', '양수인', 'transferee|assignee', 'цессионари|приобретател', '譲受人']],
  [['plaintiff', '원고', 'plaintiff|claimant', 'истец|истц', '原告'], ['defendant', '피고', 'defendant|respondent', 'ответчик', '被告']],
  [['parent company', '모회사|지배회사', 'parent company|holding company', 'материнск', '親会社'], ['subsidiary', '자회사|종속회사', 'subsidiar', 'дочерн', '子会社']],
  [['shareholder', '주주', 'shareholder|stockholder', 'акционер', '株主'], ['director', '(?<![가-힣])이사(?!회|\\s?(?:비용|짐))', 'directors?\\b', 'директор', '取締役'], ['auditor', '(?<![가-힣])감사(?!합|드|의)', 'auditor', 'ревизор|аудитор', '監査役|監査人']],
  [['chair', '위원장|의장', 'chair', 'председател', '委員長|議長'], ['secretary', '간사|서기', 'secretary', 'секретар', '幹事|書記']],
  [['adult', '성인|(?<!미)성년', 'adult', 'взросл|(?<!не)совершеннолетн', '成人|大人'], ['minor', '미성년|아동|어린이', 'minors\\b|child|under ?age', 'несовершеннолетн|дет(?:и|ей|ям|ьми)(?!\\p{L})|реб[её]н', '未成年|児童|子ども|子供']],
  [['male', '남성|남자', '(?:male|man|men)\\b', 'мужчин|мужск', '男性|男子'], ['female', '여성|여자', 'female|wom[ae]n', 'женщин|женск', '女性|女子']],
  // goods and work
  [['import', '수입(?!금|원)', 'import(?:s|ed|er|ers|ing|ation)?\\b', 'импорт|ввоз', '輸入'], ['export', '수출', 'export', 'экспорт|вывоз', '輸出']],
  [['weight', '중량|무게', 'weigh', 'вес(?:а|у|ом|е)?(?!\\p{L})|масс(?:а|ы|е|у|ой)(?!\\p{L})', '重量'], ['volume', '부피|용적|체적', 'volume|cubic', 'объ[её]м|кубич', '容積|体積']],
  [['quality', '품질', 'quality\\b', '(?<!в )качеств', '品質'], ['quantity', '수량', 'quantit', 'количеств', '数量']],
  [['spare parts', '예비\\s?(?:부품|품)', 'spares?\\b', 'запасн|запчаст', '予備(?:部)?品|スペア'], ['consumables', '소모품', 'consumable', 'расходн\\p{L}+ (?:материал|част)|расходник', '消耗品'], ['accessories', '부속품|액세서리', 'accessor', 'принадлежност|аксессуар', '付属品|アクセサリ']],
  [['install', '설치', 'install(?!ment)', 'установ(?:к|ит)|монтаж', '設置|据え?付'], ['remove', '철거|해체', 'dismantl|demoli|remov', 'демонт|снос(?!\\p{L})|разбор', '撤去|解体']],
  [['loading', '선적|상차|적재', 'load(?:s|ed|ing)?\\b|shipment', 'погруз|отгруз', '船積|積み?込|積載'], ['unloading', '하역|하차|양하', 'unload|discharg', 'разгруз|выгруз', '荷降|荷下|荷卸|陸揚|荷役']],
  [['departure', '출발', 'depart(?!ment)', 'отправлени|отбыти|вылет|выезд', '出発|出港'], ['arrival', '도착', 'arriv', 'прибыт|прибыва|прил[её]т|приезд', '到着|入港']],
  [['sea', '해상|선박', 'sea\\b|ocean|vessel|ships?\\b', 'морск|морем|судн', '海上|船舶'], ['air', '항공', 'air(?:craft| freight| transport|line|way)\\b|by air\\b', 'авиа|воздушн|самол[её]т', '航空'], ['rail', '철도', 'rail', 'железнодорож|ж/д', '鉄道'], ['road', '육상|도로', 'road|truck', 'автомоб|автотранспорт|автодорож', '陸上|陸送|道路']],
  [['original', '원본|정본', 'originals?\\b', 'оригинал|подлинник', '原本|正本'], ['copy', '사본|부본', 'cop(?:y|ies)\\b', 'копи(?:я|и|ю|ей|й|ями)(?!\\p{L})', '写し|コピー|副本|謄本']],
  [['copyright', '저작권', 'copyright', 'авторск', '著作権'], ['patent', '특허', 'patent', 'патент', '特許'], ['trademark', '상표', 'trade ?marks?|brand name', 'товарн\\p{L}+ знак', '商標']],
  [['confidential', '비밀|기밀|비공개', 'confidential|secret|non-public', 'конфиденциальн|секретн|тайн', '秘密|機密|非公開'], ['public', '(?<!비)공개(?!\\s?(?:당사자|자))', '(?<!non-)public', 'публичн|общедоступн|общеизвестн', '(?<!非)公開|公表|公知']],
  // when, where, how
  [['temporary', '임시|일시적', 'temporar|interim', 'временн', '一時的|臨時|仮の'], ['permanent', '영구|항구적', 'permanent|perpetual|in perpetuity', 'постоянн|навсегда|окончательн|бессрочн', '恒久|永久|永続']],
  [['planned', '예정|계획', 'plan(?:s|ned|ning)?\\b|scheduled|expected|will\\b', 'планир|план(?:а|у|ом|е)?(?!\\p{L})|намечен|будет|будут|предстоит', '予定|計画'], ['completed', '완료(?:하였|했|되었|됐)|마쳤', '(?:was|were|has been|have been) (?:completed|finished)', '(?:был\\p{L}? )(?:заверш[её]н|законч|выполнен)|заверши(?:л|лся|лась|лись)', '完了し(?:た|ました)|終了し(?:た|ました)']],
  [['first', '첫|최초', 'first\\b|initial', 'перв|начальн', '最初|初回|第一|第1'], ['last', '마지막', 'last\\b(?! (?:week|month|year))|final\\b', 'последн', '最後|最終']],
  [['daytime', '주간(?=\\s?(?:근무|작업|에))|낮(?=에|\\s)', 'daytime|day shift', 'дневн|дн[её]м(?!\\p{L})', '昼間|日勤|日中'], ['night', '야간|밤', 'night', 'ноч', '夜間|夜勤|深夜']],
  [['weekday', '평일', 'weekday', 'будн', '平日'], ['holiday', '공휴일|휴일|주말', 'holiday|weekend', 'выходн|праздн', '休日|祝日|週末']],
  [['left', '왼쪽|좌측', 'left(?:[- ]hand| side)|(?:to|on) the left', 'слева|налево|лев\\p{L}+ (?:сторон|част|кноп)', '左(?!記|右)'], ['right', '오른쪽|우측', 'right(?:[- ]hand| side)|(?:to|on) the right', 'справа|направо|прав\\p{L}+ (?:сторон|част|кноп)', '(?<!左)右(?!記)']],
  [['north', '북(?:쪽|측|부)', 'north(?:ern)?\\b(?! korea)', 'север(?:а|у|е|н\\p{L}+)?(?!\\p{L})', '北(?:側|部)'], ['south', '남(?:쪽|측|부)', 'south(?:ern)?\\b(?! korea)', 'юг(?:а|у|е)?(?!\\p{L})|южн', '南(?:側|部)'], ['east', '동(?:쪽|측|부)', 'east(?:ern)?\\b', 'восток|восточн', '東(?:側|部)'], ['west', '서(?:쪽|측|부)', 'west(?:ern)?\\b', 'запад', '西(?:側|部)']],
  [['inside', '실내|옥내|내부', 'indoor|interior|internal|inside', 'внутр|в помещени', '屋内|室内|内部'], ['outside', '실외|옥외|외부', 'outdoor|exterior|external|outside', 'наружн|внешн|снаружи|на улице', '屋外|室外|外部']],
  [['domestic', '국내', 'domestic', 'внутри страны|отечествен|внутренн', '国内'], ['foreign', '국외|해외|외국', 'foreign|overseas|abroad', 'иностран|зарубеж|за границ|за рубеж', '国外|海外|外国']],
  [['automatic', '자동(?!차)', 'automat', 'автоматич', '自動(?!車)'], ['manual', '수동', 'manual(?:ly)?\\b', 'вручную|ручн', '手動']],
  [['mandatory', '필수|의무적', 'mandatory|compulsory|required', 'обязательн', '必須'], ['optional', '선택\\s?(?:사항|적)|임의', 'optional|voluntar', 'по желанию|необязательн|добровольн|факультативн', '任意|選択']],
  [['sole', '단독', 'sole(?:ly)?\\b|acting alone|individually', 'единолич|самостоятельн', '単独'], ['joint', '공동', 'joint|co-|shared|sharing|share (?:them|it|the)\\b|together', 'совместн|общ(?:ий|ая|ее|ей|его)(?!\\p{L})', '共同']],
  [['electricity', '전기(?!차)|전력', 'electric|power\\b', 'электр', '電気|電力'], ['water', '수도|급수', 'water', 'вод(?:а|ы|у|ой|е|о\\p{L}+)(?!\\p{L})', '水道|給水'], ['gas', '가스', 'gas\\b', 'газ(?:а|у|ом|е|ов\\p{L}+)?(?!\\p{L})', 'ガス']],
  [['fire', '화재', 'fires?\\b', 'пожар', '火災'], ['flood', '홍수|침수', 'flood', 'наводн|затопл', '洪水|浸水'], ['earthquake', '지진', 'earthquake', 'землетряс', '地震']],
  [['recommended', '권장|권고|바람직', 'recommend|advis(?:ed|able)', 'рекоменд|желательн', '推奨|望ましい'], ['required', '반드시|하여야|해야', '(?:must|shall)\\b|required|mandatory', 'необходимо|обязан|должн|обязательн', '必ず|なければならない|必要']],
  [['presumed', '추정|추측|것으로 보인', 'believed|presum|assumed|likely|appears?\\b|suspected|probabl', 'предполож|предполага|вероятн|по-видимому|(?:как )?(?:считается|полага)', '推定|推測|とみられ|と思われ|と考えられ'], ['established', '밝혀|입증|확인되', '(?:was|were|been) (?:found|established|confirmed|proven|determined)', 'установлено|доказан|подтвержден|выяснил', '判明|立証|明らかにな']],
  [['waive', '포기', 'waiv|relinquish|forgo', 'отказ\\p{L}+ от', '放棄'], ['defer', '보류|유보|유예', 'defer|reserv\\w+ the right', 'отлож|отсроч', '留保|保留|猶予']],
  [['most', '대부분|대다수', 'most (?:of|\\w+s\\b)|the majority', 'большинств|больш\\p{L}+ част', '大半|大部分|ほとんど|多く'], ['some', '일부', 'some\\b|part of', 'некотор|част(?:ь|и)(?!\\p{L})', '一部'], ['all', '모든|모두|전원|전부', 'all\\b|every\\b', 'вс(?:е|ех|ем|еми)(?!\\p{L})', 'すべて|全て|全(?:員|部)']],
  [['survive', '존속|계속 유효', 'surviv|remains? in (?:force|effect)|continues? (?:in|to)', 'сохраня\\p{L}+ (?:свою )?силу|остаются в силе|продолжа', '存続|引き続き'], ['lapse', '소멸|실효', 'laps|ceases?\\b|expires?\\b', 'утрачива\\p{L}+ силу|прекраща', '消滅|失効']],
  [['postponed', '연기(?:되|하|한|된|를)|미루', 'postpon|defer|reschedul', 'отлож|перен[её]с|отсроч', '延期|先送り'], ['cancelled', '취소', 'cancel|called off', 'отмен', '取り?(?:消|やめ)|中止|キャンセル']],
  [['in addition to', '더하여|추가로|외에도|아울러', 'in addition|on top of|as well as|besides', 'в дополнение|помимо|дополнительно|сверх', '加えて|追加で|のほか'], ['instead of', '대신|갈음', 'in place of|instead|in lieu', 'вместо|взамен', '代わり|代えて|替えて']],
  [['received', '도달|수령|수신|접수', 'recei', 'получ', '到達|受領|受け取|受信'], ['sent', '발송|송부|발신', 'sent\\b|dispatch|mailed|posted', 'отправ|направл', '発送|送付|発信']],
  [['until', '\\d\\s?(?:일|월|년|시)\\s?까지', '(?:until|till|through|by|to|before|no later)\\b', '(?:до|по|не позднее|к) \\d', '\\d\\s?(?:日|月|年|時)まで'], ['from', '\\d\\s?(?:일|월|년|시)\\s?부터', '(?:commencing|starting|beginning|from|since|as of)\\b', '(?:с|со|начиная с) \\d', '\\d\\s?(?:日|月|年|時)から']],
  [['no later than', '늦어도|(?:전|(?:일|시|말|월)\\s?)까지(?!는)(?![^.]{0,60}(?:수 없|아니 된|안 된|아니한|않는|못한))', '(?:no|not) later than|at the latest|at least [^.;]{1,20} (?:before|prior)', 'не поз(?:днее|же)', '遅くとも|(?:前|日|月|時|末)までに(?![^。]{0,40}(?:できない|されない))'],
    ['not before', '(?:전|까지)(?:에)?는 [^.]{0,20}(?:수 없|못한|아니 된|안 된)|이후에(?:만|야)', '(?:no|not) (?:earlier|sooner) than|(?:cannot|can not|may not|must not|shall not)\\b[^.;]{0,60}\\b(?:until|before|earlier)\\b', 'не ран(?:ее|ьше)|не (?:может|могут|вправе|допуска\\p{L}+)(?!\\p{L})[^.;]{0,40} (?:до|ранее|раньше)(?!\\p{L})', 'まで(?!に)(?:は)?[^。]{0,15}(?:できない|てはならない|られない)|以降でなければ']],
  [['at least half', '(?:절반|반수|2분의 1) 이상', 'at least (?:one[- ])?half|half or more|(?:no|not) less than (?:one[- ])?half', 'не менее (?:чем )?половин|половин\\p{L}+ (?:и|или) более', '(?:半分|半数|2分の1)以上'],
    ['more than half', '과반|(?:절반|반수)(?:을|를)? (?:넘|초과)', '(?:more than|over|exceed\\w*) (?:one[- ])?half|majority', '(?:более|больше|свыше) (?:чем )?половин|большинств', '過半|(?:半分|半数)を(?:超|上回)']],
  [['vacating', '명도|퇴거', 'vacat|surrender|mov(?:e|es|ed|ing) out|hand(?:ed|s|ing)? ?(?:back|over)', 'освобо[жд]|выезд|съезд|сдач', '明け?渡|退去'], ['delivery of goods', '납품|배송', '(?:date of|after|of|upon) (?:the )?delivery|delivery date', 'постав|достав', '納品|配送']],
  [['before then', '그\\s?(?:이)?전에|그때까지', '(?:before|until) then', '(?:до|ранее|раньше) этого', 'それ(?:以前|まで)|その前'], ['after then', '그\\s?(?:이)?후', 'after that|thereafter|from then', 'после этого|затем', 'その後|それ以降']],
  // meetings and sites
  [['entrance', '(?<!층\\s?)(?:출입구|입구)|현관|라인', 'entrance|entryway', 'подъезд', '入口|入り口|玄関|エントランス'], ['floor', '\\d\\s?층|층별', 'floors?\\b|store?ys?\\b', 'этаж', '\\d\\s?階']],
  [['picking up', '하원|데리러|데려가|마중|픽업', 'pick(?:s|ed|ing)?[- ]?up|collect', 'забра(?:ть|л)|забира|забер|встре(?:ч|т)', 'お迎え(?![しすい])'], ['welcoming', '맞이|환영', 'welcom|greet', 'приветств', '歓迎|出迎え']],
  [['from the address', '주소(?:에서|로부터)', 'from (?:the |your |an? |that )?(?:e-?mail )?address', 'с (?:\\p{L}+ )?адреса', 'アドレスから'], ['to the address', '주소로(?!부터)', 'to (?:the |your |an? |that )?(?:e-?mail )?address', 'на (?:\\p{L}+ )?адрес(?!\\p{L})', 'アドレス(?:宛|へ)']],
  [['liability insurance', '배상\\s?책임', 'liability insurance', 'страховани\\p{L}+ (?:\\p{L}+ )?ответственн', '賠償責任'], ['a public body’s liability', '공적\\s?책임', 'governmental liability', 'государственн\\p{L}+ ответственн', '公的責任']],
  [['minutes', '회의록|의사록', '(?:draft|these|the|meeting) minutes|minutes of', '(?:проект\\p{L}* )протокол|протокол\\p{L}* (?:\\p{L}+ )?(?:заседани|собрани|сесси)', '議事録'], ['protocol', '의정서|의결록', 'protocol', '(?!)', '議定書']],
  [['resolution', '의결|결의|결정', 'resolutions?\\b|decisions?\\b|resolved', '(?<!принятия )решени|постановлен', '決議|議決|決定'], ['solution', '해결책|해결\\s?방안', 'solutions?\\b', '(?!)', '解決策'], ['matters to decide', '의결할|결정할 사항|심의\\s?사항', '(?:matters|items|questions) (?:to be decided|to decide|for decision)', '(?:вопрос|пункт)\\p{L}* (?:для|на) (?:принятия решени|рассмотрени)', '審議事項|検討事項']],
  [['terminate', '해지|해제', 'terminat|cancel|withdraw', 'расторж|расторг|отказ\\p{L}*(?: только)? от (?:услуг|договор|исполнен|настоящ)', '解除|解約'], ['refuse', '거부|거절', 'refus|reject', '(?!)', '拒否|拒絶|拒む']],
  [['platform', '승강장|플랫폼', 'docks?\\b|platforms?\\b', 'платформ', 'ホーム|ドック|プラットフォーム'], ['lift', '승강기|엘리베이터', 'elevator|lifts?\\b', 'лифт', '昇降機|エレベータ'], ['track', '선로', 'tracks?\\b', '(?:на|с) (?:\\p{L}+ )?пут(?:и|ях)(?!\\p{L})', '線路']],
  [['acceptance', '검수', 'acceptance|deemed accepted', 'при[её]мк|принятым(?!\\p{L})', '検収|検査|受入'], ['receipt', '수령', 'receipt|recei(?:ved|ving)', 'получен', '受領|受け取']],
  [['in parts', '분할|나누어', 'instal?lments|in (?:\\w+ )?(?:parts|batches)', 'по частям|частями', '分割|分けて'], ['part of', '(?<![가-힣])일부(?!터)', 'part of|partial', 'част(?:ь|и|ью)(?!\\p{L})|частичн', '一部']],
]
const TERMS = GROUPS.map((group) => group.map(([name, ...by]) => ({ name, re: words(...by) })))

export function contrastWarnings(source: string, target: string, from: MtLang, to: MtLang): string[] {
  const out: string[] = []
  for (const terms of TERMS) {
    const said = terms.filter(({ re }) => has(source, re[from]))
    if (!said.length || said.length === terms.length) continue
    const lost = said.filter(({ re }) => !has(target, re[to]))
    const came = lost.length ? terms.filter((term) => !said.includes(term) && has(target, term.re[to])) : []
    if (came.length) out.push(`Check “${lost[0]!.name}”: the translation says “${came[0]!.name}”`)
  }
  return out
}
