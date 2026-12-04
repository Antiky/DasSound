// Match programme wording first. Imported descriptions often repeat their assigned scene,
// so scene evidence comes from the programme title and independently described content only.
const sceneRules = [
  ['meditation', /助眠|睡眠|冥想|瑜伽|白噪[音声]|诵经|古兰经|\b(?:guided meditation|meditation|mindfulness|yoga|hypnosis|sleep(?:ing)?|lullab(?:y|ies)|white noise|pink noise|brown noise|binaural|quran|qur['’']an|sleepscapes)\b/i],
  ['gaming', /游戏(?:原声|音乐|配乐)|动漫(?:原声|歌曲|音乐)|像素(?:音乐|配乐)|合成器浪潮|蒸汽波|\b(?:video ?games?|game music|gaming|chiptune|anime(?: music| lo-fi)?|vgm|synthwave|darksynth|vaporwave|retrowave)\b/i],
  ['sport', /健身|跑步|训练(?:音乐|歌单)|动感舞曲|高能舞曲|\b(?:workout|fitness|cardio|running (?:mix|beats|music)|gym (?:mix|beats|music)|dancefloor|dance floor|hardstyle|power metal|thrash metal|heavy metal|death metal|black metal)\b/i],
  ['focus', /专注|学习背景|自习|备考|阅读背景|编程(?:音乐|电台)|\b(?:deep focus|focus (?:music|radio|beats)|study(?: music| beats)|studying|reading(?: music| beats)|coding(?: radio| music| beats)?|coderadio)\b/i],
  ['work', /办公|办公室|工作背景|\b(?:office(?: mix| music| radio)?|workday|music for work|work from home|at work)\b/i],
  ['relax', /舒缓|松弛|休闲|放松|水疗|(?:弛|驰)放|\b(?:relax(?:ing|ation)?|chillout|chill out|soft jazz|spa music|easy listening|smooth jazz|downtempo)\b/i],
];

const genreRules = [
  ['lofi', /\blo[ -]?fi\b|\b(?:chillhop|jazzhop)\b|低保真|洛菲/i],
  ['noise', /\b(?:white|brown|pink) noise\b|白噪[音声]|粉红噪音|棕噪音/i],
  ['meditation', /\b(?:guided meditation|mindfulness|hypnosis|binaural|solfeggio|mantras?|yoga music|qur['’]?an(?:ic)? recitation)\b|冥想(?:引导|音乐)|引导冥想|颂钵|双耳节拍|曼特拉|古兰(?:经)?诵/i],
  ['nature', /\b(?:rain(?:fall| sounds?)|nature sounds?|ocean waves?|forest sounds?|birdsong)\b|雨声|自然音景|森林声音|海浪声|鸟鸣/i],
  ['soundtrack', /\b(?:soundtracks?|chiptune|vgm|game music|movie scores?|film scores?|video game music)\b|原声配乐|游戏配乐|游戏原声|电影配乐|影视原声|芯片音乐/i],
  ['reggae', /\b(?:reggae|ska music|jamaican dancehall)\b|雷鬼(?!顿)/i],
  ['latin', /\b(?:reggaet[oó]n|salsa|bossa nova|bachata|merengue|mariachi|rancheras?|corridos?|grupera|banda (?:norteña|sinaloense)|regional mexicano|vallenato|samba|forr[oó]|sertanejo|latin(?: jazz| pop| dance| music)|tango)\b|波萨诺瓦|雷鬼顿|拉丁(?:舞曲|音乐|爵士|流行)|巴恰塔|探戈|梅伦格|萨尔萨/i],
  ['country', /\b(?:bluegrass|americana|country (?:music|classics|rock|now|hits)|classic country|modern country|new country)\b|蓝草民谣|乡村(?:音乐|摇滚|流行|歌曲)/i],
  ['soul', /\b(?:rhythm (?:and|&) blues|r\s*&\s*b|rnb)\b|节奏布鲁斯/i],
  ['blues', /\bblues\b|布鲁斯|蓝调/i],
  ['jazz', /\b(?:jazz|bebop|bop jazz|big band|dixieland)\b|爵士/i],
  ['soul', /\b(?:motown|soul music|soul classics|acid funk|funk(?: music)?|rhythm (?:and|&) blues|r\s*&\s*b|rnb)\b|灵魂乐|放克|节奏布鲁斯/i],
  ['gospel', /\b(?:gospel(?: music)?|worship(?: music| songs| ballads)?|praise and worship|spirituals)\b|福音(?:歌曲|音乐)|敬拜歌曲|赞美诗/i],
  ['hiphop', /\b(?:hip[ -]?hop|rap music|old school rap|trap music|gangsta rap|deutschrap)\b|嘻哈|说唱/i],
  ['electronic', /\b(?:synthwave|retrowave|darksynth|vaporwave|chillsynth|idm|dark ambient|trip[ -]?hop)\b|蒸汽波|合成器浪潮|神游电子/i],
  ['chill', /\b(?:chillout|chill out|downtempo|lounge music|easy listening)\b|慢拍休闲|驰放|慢速休闲电子/i],
  ['ambient', /\b(?:ambient|soundscapes?)\b|氛围(?:音乐|电子)|纯氛围/i],
  ['pop', /\bDisco Polo\b/i],
  ['edm', /\b(?:edm|hardstyle|trance|techno|electro house|tech house|progressive house|dancefloor|dance floor|dubstep|drum (?:and|&|n) bass|eurodance|disco)\b|舞曲|鼓打贝斯|迪斯科|浩室|出神音乐/i],
  ['rock', /\b(?:hard rock|classic rock|indie rock|alt(?:ernative)? rock|punk rock|progressive rock|rockabilly|grunt metal|heavy metal|death metal|black metal|thrash metal|power metal|rock\s*(?:and|&|['’]n['’])\s*roll)\b|摇滚|重金属|死亡金属/i],
  ['classical', /\b(?:classical|baroque|symphon(?:y|ies|ic)|renaissance music|chamber music|opera)\b|古典(?:音乐|交响)|巴洛克|交响(?:曲|音乐)|室内乐|歌剧/i],
  ['folk', /\b(?:folk(?: music| songs)?|world music|flamenco|fado|celtic|highlife|gugak|gamelan)\b|民谣|民族音乐|世界音乐|凯尔特|弗拉明戈|法朵/i],
  ['pop', /\b(?:schlager|j[ -]?pop|k[ -]?pop|city pop|britpop|pop hits|popular hits)\b|昭和流行|流行(?:热歌|歌曲)|城市流行/i],
  ['instrumental', /\b(?:solo piano|solo guitar|instrumental music|piano solo|guitar solo)\b|钢琴独奏|吉他独奏|轻器乐|纯器乐/i],
];

const broadcastGenres = new Map(Object.entries({
  alternative: 'rock', classical: 'classical', country: 'country', dance: 'edm', disco: 'edm',
  electronic: 'electronic', folk: 'folk', house: 'edm', instrumental: 'instrumental', latin: 'latin',
  lounge: 'chill', oldies: 'pop', pop: 'pop', rock: 'rock', soul: 'soul', 'top 40': 'pop',
  world: 'folk', news: 'spoken', talk: 'spoken', 'talk radio': 'spoken', quran: 'meditation',
  eclectic: 'variety', varied: 'variety', variado: 'variety', atmospheres: 'ambient',
  'música y noticias': 'variety', 'musica y noticias': 'variety',
  'top40': 'pop', chr: 'pop', 'slow pop': 'pop', 'adult contemporary': 'pop',
  baladas: 'pop', 'baladas en español': 'pop', 'romántica': 'pop', manele: 'folk',
  'quran recitations': 'meditation',
}));

const directoryGenres = new Map(Object.entries({
  'banda norteña': 'latin', 'banda sinaloense': 'latin', bolero: 'latin', cumbia: 'latin', grupera: 'latin',
  'balada en español': 'pop', 'pop en español': 'pop', 'música romántica': 'pop',
  'pop en inglés': 'pop', 'pop en español e inglés': 'pop', 'música pop': 'pop', 'pop music': 'pop',
  'pop clásico': 'pop', 'balada pop': 'pop', 'balada romántica': 'pop',
  noticias: 'spoken', 'noticias locales': 'spoken', 'local news': 'spoken',
  'noticias regionales': 'spoken', 'radio hablada': 'spoken', 'sports talk': 'spoken',
  'música variada': 'variety', 'musica variada': 'variety', variety: 'variety',
  'nueva ola': 'pop', ranchera: 'latin', 'regional mexicano': 'latin', reggaeton: 'latin',
  ...Object.fromEntries(broadcastGenres),
}));

const preciseBroadcastGenres = new Map(Object.entries({
  'ac chr': 'pop', 'adult contemporaneo': 'pop', 'pop ac': 'pop', 'pop en español': 'pop',
  'pop español - ingles': 'pop', 'pop, juvenil': 'pop', '90 00 pop': 'pop',
  'space age pop': 'pop', 'top 40 dutch': 'pop', 'pop music': 'pop',
  'space electronica': 'electronic', 'space synth': 'electronic',
  'big room': 'edm', 'dance house hits': 'edm', 'dance spain': 'edm',
  'deep house': 'edm', 'melodic house': 'edm',
  'gothic rock': 'rock', videogames: 'soundtrack', 'trippy lounge grooves': 'chill',
  'psalms and hymns': 'gospel', 'greek talk': 'spoken', educational: 'spoken',
  'symphonic rock': 'rock', 'italo disco': 'edm', 'pop-rock': 'rock', 'pop rock': 'rock',
  'pop,italian,french': 'pop', 'pop, love songs, opm, news': 'pop',
  'old time radio': 'spoken', 'old time radio, science fiction, horror, suspense': 'spoken',
  'comedy, old time radio, otr': 'spoken',
  'rock/pop': 'variety', '80s, oldies, pop, rock': 'variety',
  'rock, pop, alternative, electronic music': 'variety',
  'clasicos, rock, pop, 70, 80, 90, 00': 'variety',
  'rock/pop/electrónica/alternativo/urbano': 'variety',
  'talk and music': 'variety', 'pop / variety': 'variety', variety: 'variety', variété: 'variety',
}));

const regionalMexicanTags = new Set([
  'regional mexican', 'regional mexicana', 'regional mexicano', 'música regional mexicana',
  'música tradicional mexicana', 'traditional mexican music', 'banda norteña', 'banda sinaloense',
  'norteño', 'grupera', 'grupero', 'narcocorridos',
]);

const verifiedProgramming = new Map([
  ['dir-www-reyfm-de-808613', {
    scene: 'gaming', genre: 'edm',
    description: 'REYFM 游戏场景电子舞曲频道',
    cue: '新音源的直连与代理均自报 gaming，节目为游戏背景电子舞曲',
  }],
  ['dir-sverigesradio-se-edd1ca', {
    scene: 'work', genre: 'spoken',
    description: '瑞典公共广播 P1，主要播出新闻、时事和谈话节目',
    cue: '瑞典广播公司明确将 P1 描述为以口语节目为主的频道（https://vanliga-fragor-svar.sverigesradio.se/guide/musiken-i-sveriges-radio）',
  }],
  ['dir-sverigesradio-se-c06c01', {
    scene: 'work', genre: 'variety', languageCode: 'mul',
    description: '瑞典广播公司 P6 多语种音乐和节目频道',
    cue: '官网说明 P6 播出多种语言的音乐及节目（https://www.sverigesradio.se/kanaler/p6）',
  }],
  ['dir-sverigesradio-se-144117', {
    scene: 'work', genre: 'variety', languageCode: 'mul',
    description: '瑞典芬兰语公共电台，播出地方新闻、音乐、文化和体育',
    cue: '官方频道资料列有芬兰语及托尔讷河谷芬兰语的音乐、新闻与文化节目（https://www.sverigesradio.se/kanaler）',
  }],
  ...['dir-sverigesradio-se-8e4dad', 'dir-sverigesradio-se-a5e464'].map(id => [id, {
    scene: 'work', genre: 'variety',
    description: '瑞典公共广播 P4 地方频道，播出当地资讯和音乐',
    cue: '瑞典广播公司说明 P4 的音乐选择反映各地音乐生活（https://www.sverigesradio.se/musiken-i-p4）',
  }]),
  ['dir-rtve-es-b56728bd', {
    scene: 'work', genre: 'spoken', languageCode: 'es',
    description: '西班牙国家广播 Radio 5 加那利群岛资讯服务',
    cue: 'RTVE 官网说明 Radio 5 为连续资讯频道，并播出地方新闻（https://www.rtve.es/rtve/20260211/preguntas-frecuentes-sobre-rne/16930309.shtml）',
  }],
  ['dir-rtve-es-e00a1e3e', {
    scene: 'work', genre: 'variety', languageCode: 'es',
    description: '西班牙国家广播综合频道的拉里奥哈地方版本',
    cue: 'RTVE 官网将 Radio Nacional 列为含地方节目的综合频道（https://www.rtve.es/rtve/20260211/preguntas-frecuentes-sobre-rne/16930309.shtml）',
  }],
  ['dir-radcap-ru-17adfa', {
    scene: 'work', genre: 'folk',
    description: 'Radio Caprice 的犹太传统音乐与克莱兹默专题频道',
    cue: '官方节目目录将 Klezmer 列入传统民间音乐（https://radcap.ru/index-db.html）',
  }],
  ['dir-radcap-ru-353fc7', {
    scene: 'work', genre: 'folk',
    description: 'Radio Caprice 的安第斯与南美民间音乐频道',
    cue: '官方节目目录列为 Andean / South American Music（https://radcap.ru/index-db.html）',
  }],
  ['dir-radcap-ru-d44b6c', {
    scene: 'work', genre: 'folk',
    description: 'Radio Caprice 的 Zydeco、卡津与克里奥尔民间音乐频道',
    cue: '官方节目目录列为 Zydeco / Cajun / Creole Music（https://radcap.ru/index-db.html）',
  }],
  ['dir-radcap-ru-7dbf8f', {
    scene: 'work', genre: 'pop',
    description: 'Radio Caprice 的法国香颂与新香颂频道',
    cue: '官方节目目录在流行音乐栏目收录 Chanson（https://radcap.ru/index-db.html）',
  }],
  ...['dir-happyfm-hr-3cb956', 'dir-happyfm-hr-fd80f6'].map(id => [id, {
    scene: 'work', genre: 'pop',
    description: '克罗地亚 Happy FM 主频道，主打本国流行歌曲',
    cue: '官网说明主频道专播克罗地亚本国流行娱乐音乐（https://happyfm.hr/pokrenut-happy-fm-hrvatska-dobila-novi-radio/）',
  }]),
  ['dir-happyfm-hr-b8da55', {
    scene: 'relax', genre: 'folk',
    description: '克罗地亚达尔马提亚 Klapa 传统多声部歌唱频道',
    cue: 'Happy FM 官网列出的 Klape 专题频道（https://happyfm.hr/kanali/）',
  }],
  ['dir-happyfm-hr-979001', {
    scene: 'relax', genre: 'folk',
    description: 'Happy FM 的 Tambura 民间弹拨乐专题频道',
    cue: 'Happy FM 官网列出的 Tambura 专题频道（https://happyfm.hr/kanali/）',
  }],
  ...[
    'dir-canalsurmas-es-18d093c9', 'dir-canalsurmas-es-2a9c8e75', 'dir-canalsurmas-es-54f9d1e6',
    'dir-canalsurmas-es-7cdc4521', 'dir-canalsurmas-es-98c77c69', 'dir-canalsurmas-es-a60579c1',
    'dir-canalsurmas-es-e622abc9', 'dir-canalsurmas-es-e85d7fa4',
  ].map(id => [id, {
    scene: 'work', genre: 'variety', languageCode: 'es',
    description: '安达卢西亚公共广播地方台，播出本地新闻、体育、文化和综合节目',
    cue: 'Canal Sur 节目表及年度报告说明综合节目纳入各地新闻时段（https://www.canalsur.es/radio/）',
  }]),
  ['dir-canalsurmas-es-dc5e47ef', {
    scene: 'work', genre: 'spoken', languageCode: 'es',
    description: '安达卢西亚公共广播的新闻和时事专题频道',
    cue: 'Canal Sur 官方节目安排列出 Radio Andalucía Información 资讯服务（https://www.canalsur.es/radio/）',
  }],
  ['dir-qmusic-nl-43ddf2', {
    scene: 'work', genre: 'pop',
    description: 'Qmusic 连续播放复古流行金曲的专题频道',
    cue: '官方歌单包括多年代流行及舞曲热歌（https://qmusic.nl/luister-non-stop-naar-het-foute-uur）',
  }],
  ...['dir-mdtradio-com-0265bbae', 'dir-mdtradio-com-6a6f01a6', 'dir-mdtradio-com-a65eaa27', 'dir-mdtradio-com-d29036e6'].map(id => [id, {
    scene: 'sport', genre: 'edm',
    description: 'MDT Radio 经典舞曲频道',
    cue: '官网列出主频道和按年代划分的经典舞曲频道（https://mdtradio.com/canales-tematicos/）',
  }]),
  ['dir-mdtradio-com-0e18bee9', {
    scene: 'work', genre: 'pop',
    description: 'MDT Radio 的西班牙及国际流行音乐频道',
    cue: '官网节目表列为西班牙国内及国际流行音乐专台（https://mdtradio.com/schedule/）',
  }],
  ['dir-locafm-com-3d1f54ea', {
    scene: 'sport', genre: 'edm',
    description: 'Loca FM 的经典电子舞曲频道，由 DJ Neil 选曲',
    cue: 'Loca FM 官方 Remember 电子音乐频道（https://www.locafm.com/remember/player.html）',
  }],
  ...['dir-somafm-deep-space-one-2735d80', 'dir-ice2-somafm-com-bc889036', 'dir-ice4-somafm-com-41c670fa', 'dir-ice4-somafm-com-a157ea48'].map(id => [id, {
    scene: 'meditation', genre: 'ambient', languageCode: 'zxx',
    description: 'SomaFM 的慢速太空氛围电子与实验音乐频道',
    cue: '官网说明频道播出较慢的太空氛围电子与实验音乐（https://somafm.com/deepspaceone/）',
  }]),
  ...['dir-somafm-space-station-soma-8620765', 'dir-ice2-somafm-com-cfbb086e', 'dir-ice4-somafm-com-540db69d', 'dir-ice6-somafm-com-d30817e6'].map(id => [id, {
    scene: 'relax', genre: 'electronic', languageCode: 'zxx',
    description: 'SomaFM 的中慢拍电子与太空氛围音乐频道',
    cue: '官网说明以模拟合成器风格的中慢拍电子音乐为主（https://somafm.com/spacestation/）',
  }]),
  ...['dir-somafm-mission-control-068ad9c', 'dir-ice4-somafm-com-7f8defc9', 'dir-ice5-somafm-com-e572eeab'].map(id => [id, {
    scene: 'relax', genre: 'ambient', languageCode: 'en',
    description: 'SomaFM 的太空氛围实验音乐频道，混入 NASA 阿波罗任务英语录音',
    cue: '官网说明氛围与实验音乐混有历史航天任务录音（https://somafm.com/missioncontrol/）',
  }]),
  ...['dir-reformatorischeomroep-nl-510113', 'dir-reformatorischeomroep-nl-892ece'].map(id => [id, {
    scene: 'work', genre: 'gospel',
    description: '荷兰 Reformatorische Omroep 主频道，播出圣乐及主持节目',
    cue: '运营方活动报告列有圣乐和主持栏目（https://beheer.reformatorischeomroep.nl/files/2677/RO-Beleidsplan-2023.pdf）',
  }]),
  ['dir-reformatorischeomroep-nl-c3ace1', {
    scene: 'work', genre: 'gospel',
    description: '荷兰 Reformatorische Omroep 第 2 台，播出诗篇和赞美诗',
    cue: '运营方节目计划说明第 2 台专播诗篇及赞美诗（https://beheer.reformatorischeomroep.nl/files/2677/RO-Beleidsplan-2023.pdf）',
  }],
  ['dir-reformatorischeomroep-nl-ce2759', {
    scene: 'work', genre: 'classical',
    description: '荷兰 Reformatorische Omroep 第 3 台，播出轻古典和器乐',
    cue: '运营方节目计划说明第 3 台播出轻古典与器乐（https://beheer.reformatorischeomroep.nl/files/2677/RO-Beleidsplan-2023.pdf）',
  }],
  ['dir-reformatorischeomroep-nl-79d534', {
    scene: 'work', genre: 'classical',
    description: '荷兰 Reformatorische Omroep 第 5 台，播出管风琴曲目及即兴演奏',
    cue: '官网说明第 5 台专播管风琴音乐（https://reformatorischeomroep.nl/nieuws/ro-zomerradio-2025）',
  }],
  ['dir-www-wbez-org-4a53bb', {
    scene: 'work', genre: 'spoken', languageCode: 'en',
    description: '芝加哥公共广播电台，播出地方新闻、NPR 新闻与访谈节目',
    cue: '官网确认 91.5 FM 播出芝加哥本地新闻与全国公共广播谈话节目（https://www.wbez.org/about）',
  }],
  ['directory-www-radiodrei-de', {
    scene: 'work', genre: 'classical', languageCode: 'de',
    description: '德国 rbb 文化广播，以古典音乐为主，也播出爵士、文学和文化访谈',
    cue: '官网说明古典音乐是白天与晚间的主力节目，节目表也列有爵士及文化栏目（https://www.radiodrei.de/programm/sendeschema.html）',
  }],
  ['dir-www-sverigesradio-9575ed', {
    scene: 'work', genre: 'variety',
    description: '瑞典哥德堡公共电台，播出地方新闻、交通、体育和音乐',
    cue: '瑞典广播公司列明哥德堡地方新闻、天气、交通、体育与音乐（https://www.sverigesradio.se/nyheter/p4-goteborg?playchannel=212）',
  }],
  ['dir-wxdu-org-4dba6d', {
    scene: 'work', genre: 'variety',
    description: '杜克大学和达勒姆社区电台，播出独立音乐、地方音乐及谈话节目',
    cue: '官网节目表涵盖乡村、灵魂乐、本地音乐和资讯（https://www.wxdu.org/schedule/）',
  }],
  ['dir-cism893-ca-9a4224', {
    scene: 'work', genre: 'variety', languageCode: 'fr',
    description: '蒙特利尔大学法语校园电台，播出本地新音乐、文化及新闻节目',
    cue: '官网列明专业音乐、文化和新闻节目，并优先选播本地音乐（https://cism893.ca/faq/）',
  }],
  ['directory-gtfm-co-uk', {
    scene: 'work', genre: 'variety',
    description: '威尔士社区电台，播出多种音乐、地方新闻及专题节目',
    cue: '官网说明节目包含多种音乐、地方新闻和社区议题（https://gtfm.co.uk/about/）',
  }],
  ['directory-ckut-ca', {
    scene: 'work', genre: 'variety', languageCode: 'mul',
    description: '蒙特利尔麦吉尔大学社区电台，播出独立音乐、新闻及多语种谈话节目',
    cue: '官网列有独立音乐、地方新闻和多语种谈话节目（https://ckut.ca/about/）',
  }],
  ['dir-chsrfm-ca-73fee1', {
    scene: 'work', genre: 'variety',
    description: '加拿大弗雷德里克顿校园与社区电台，播出音乐及访谈节目',
    cue: '节目表列有不同曲风及地方访谈栏目（https://chsrfm.ca/blog/schedule）',
  }],
  ['dir-ckxu-com-702323', {
    scene: 'work', genre: 'variety',
    description: '加拿大莱斯布里奇大学社区电台，播出精选音乐、社区访谈和原住民节目',
    cue: '官网节目表列有精选音乐、访谈和原住民社区节目（https://www.ckxu.com/）',
  }],
  ['dir-cadenarasa-com-0ef24672', {
    scene: 'work', genre: 'latin', languageCode: 'es',
    description: '墨西哥萨莫拉电台，主打 Grupera、Banda 和 Norteña 等地方音乐',
    cue: 'Cadena RASA 官网列明 XHQL 的墨西哥地方音乐格式（https://cadenarasa.com/marca/catedral-de-la-musica）',
  }],
  ['dir-cadenarasa-com-d9f903', {
    scene: 'work', genre: 'variety', languageCode: 'es',
    description: '墨西哥萨莫拉地方电台，安排新闻、访谈和器乐节目',
    cue: '官网节目表列有早晚新闻、访谈和器乐（https://cadenarasa.com/michoacan/zamora/la-zamorana/programas-y-locutores）',
  }],
  ['dir-vidaromanticaenlinea-com-b6f5d330', {
    scene: 'work', genre: 'variety', languageCode: 'es',
    description: '墨西哥杜兰戈电台，播出音乐、故事和新闻',
    cue: '杜兰戈官方节目表列有音乐、《传说》和新闻栏目（https://vidaromanticaenlinea.com/Durango/horarios）',
  }],
  ['dir-bonn-fm-f070e3', {
    scene: 'work', genre: 'variety', languageCode: 'de',
    description: '德国波恩校园电台，播出音乐、校园新闻和城市文化节目',
    cue: '官网介绍列有音乐编辑部、波恩地方新闻和校园文化节目（https://bonn.fm/ueber-uns/）',
  }],
  ['dir-helpmechill-com-644d1589', {
    scene: 'relax', genre: 'chill', name: 'Smooth Chill', origin: 'https://www.smoothradio.com/chill/',
    description: '播放慢拍电子、氛围音乐与经典舒缓曲目的电台',
    cue: '官网确认 Chill 已更名为 Smooth Chill，节目以慢拍电子和氛围音乐为主（https://www.smoothradio.com/news/chill/smooth-chill-chillout-classics-how-to-listen/）',
  }],
  ['dir-radiomap-eu-654894bc', {
    scene: 'work', genre: 'spoken', languageCode: 'de',
    description: '德国全国公共广播，播出新闻、时事分析与访谈',
    cue: '官网确认全国性资讯服务，所测音源台名为 Deutschlandfunk，自报 Information（https://www.deutschlandradio.de/auftrag-und-programmangebot-100.html）',
  }],
  ['dir-radiomap-eu-50c09d1d', {
    scene: 'work', genre: 'variety', languageCode: 'de',
    description: '德国全国公共文化广播，播出访谈、广播剧和音乐会',
    cue: '官网列有文化资讯、访谈、广播剧和音乐会（https://www.deutschlandradio.de/deutschlandfunk-kultur-104.html）',
  }],
  ['dir-www-yourclassical-org-7183cc', {
    scene: 'focus', genre: 'classical',
    description: 'YourClassical 古典管乐专台',
    cue: '官网的 Concert Band 古典管乐频道与目录的 concertband.aac 音源一致（https://www.yourclassical.org/listen/streams）',
  }],
  ['dir-laut-fm-6f31ecd2', {
    scene: 'relax', genre: 'rock',
    description: '以交响摇滚为主的 Smokespace 电台',
    cue: '本机拉流的 ICY 台名为 Smokespace，曲风为 Symphonic Rock',
  }],
  ['dir-yumifm-net-7de435', {
    scene: 'work', genre: 'pop', languageCode: 'tpi',
    description: '巴布亚新几内亚托克皮辛语电台，播出本地流行音乐榜和主持节目',
    cue: '官网列有巴布亚新几内亚音乐榜、当地新歌和托克皮辛语节目（https://yumifm.net/）',
  }],
  ['dir-wvik-org-02d24b9b', {
    scene: 'work', genre: 'spoken', name: 'WVIK News 90.3 FM', languageCode: 'en',
    description: '美国四城地区公共电台，播出地方新闻与 NPR 节目',
    cue: '官网确认 live.mp3 为新闻主频，古典音乐使用 hd2.mp3（https://www.wvik.org/connecting-to-live-streams）',
  }],
  ['dir-www-48fm-com-284055', {
    scene: 'work', genre: 'variety', languageCode: 'fr', origin: 'https://48fm.com/',
    description: '比利时列日大学与社区电台，播出爵士、金属、雷鬼、嘻哈及地方资讯',
    cue: '官网介绍列出多种风格及列日大学、社区节目（https://48fm.com/presentation/）',
  }],
  ['dir-tipiti-biz-17306517', {
    scene: 'relax', genre: 'folk',
    description: '海地及安的列斯音乐与文化电台，播出面向侨民的传统文化节目',
    cue: '节目以海地和安的列斯音乐、故事与传统为主（https://tipiti.biz/a-propos/）',
  }],
  ['dir-fbiradio-com-c09558', {
    scene: 'work', genre: 'variety', origin: 'https://www.fbi.radio/about-us',
    description: '悉尼社区电台，聚焦当地新音乐与文化',
    cue: '独立社区广播，播出悉尼新音乐和本地文化节目（https://www.fbi.radio/about-us）',
  }],
  ['dir-polskieradio-com-9d84fd', {
    scene: 'work', genre: 'variety', languageCode: 'pl',
    description: '芝加哥波兰语电台，播出波兰音乐、文化访谈和社区新闻',
    cue: '节目表列有波兰音乐、文化、新闻与访谈（https://polskieradio.com/ramowka/）',
  }],
  ['dir-ripolletradio-cat-e9aa7ef3', {
    scene: 'work', genre: 'variety', languageCode: 'mul',
    description: '里波列特社区电台，播出本地新闻、流行摇滚、爵士及文化节目',
    cue: '节目表列有地方资讯、爵士、流行摇滚、电影和文化栏目（https://ripolletradio.cat/graella/）',
  }],
  ['dir-www-tripleu-org-au-d09eaf', {
    scene: 'work', genre: 'variety',
    description: '澳大利亚肖尔黑文社区电台，播出乡村音乐、摇滚、雷鬼及社区访谈',
    cue: '节目表列有乡村、摇滚、雷鬼和社区访谈栏目（https://www.tripleu.org.au/guide/）',
  }],
  ['dir-i-ibb-co-bdf6b5ff', {
    scene: 'work', genre: 'latin', name: 'La Calurosa 100.3 FM（Ensenada）',
    description: '墨西哥恩塞纳达地方流行音乐电台',
    origin: 'https://lacalurosa.mx/',
    cue: '官网确认 XHDX-FM 100.3 和墨西哥地方音乐格式（https://lacalurosa.mx/）',
  }],
  ['directory-sunnah-global', {
    scene: 'focus', genre: 'spoken', description: '伊斯兰圣训及典籍讲读',
    cue: '圣训与典籍音频课程（https://sunnah.global/about/?lang=en）',
  }],
  ['directory-fallout-fm', {
    scene: 'gaming', genre: 'soundtrack',
    cue: '《辐射》游戏内电台原声（https://fallout.fm/）',
  }],
  ['directory-dancewave-online', {
    scene: 'sport', genre: 'edm',
    cue: '舞曲、House 与 Trance（https://dancewave.online/about/）',
  }],
  ['directory-albaciudad-org', {
    scene: 'work', genre: 'variety', name: 'Alba Ciudad 96.3 FM',
    description: '委内瑞拉公共文化与新闻广播',
    cue: '委内瑞拉文化部广播电台（https://albaciudad.org/）',
  }],
  ['directory-big1062-com', {
    scene: 'work', genre: 'variety',
    cue: '流行音乐与聊天节目混播（https://big1062.com/）',
  }],
]);

function matches(text, rules) {
  for (const [value, pattern] of rules) {
    const match = text.match(pattern);
    if (match) return { value, cue: match[0] };
  }
  return null;
}

export function reviewProgramming(station, broadcast, directory) {
  const verified = verifiedProgramming.get(station.id) ?? verifiedProgramming.get(station.source);
  if (verified) {
    return {
      scene: { value: verified.scene, cue: verified.cue },
      genre: { value: verified.genre, cue: verified.cue },
      spaTemplate: false,
      verified,
    };
  }
  const title = station.name ?? '';
  const description = station.description ?? '';
  const generated = /，全天候播放.+，适合.+收听。$/.test(station.details ?? '');
  const spaTemplate = generated && /水疗/.test(description) && !/\bspa\b|水疗/i.test(title);
  const text = generated ? '' : description;
  const titleScene = matches(title, sceneRules);
  const broadcastScene = matches(broadcast ?? '', sceneRules);
  const descriptionScene = matches(text, sceneRules);
  let scene = [titleScene, broadcastScene, descriptionScene].find(item => item?.value === 'meditation')
    ?? titleScene ?? broadcastScene ?? descriptionScene;
  const headerKey = broadcast?.toLowerCase();
  const headerGenre = broadcastGenres.has(headerKey) ? { value: broadcastGenres.get(headerKey), cue: broadcast }
    : matches(broadcast ?? '', genreRules);
  const preciseHeaderGenre = (spaTemplate || station.genre === 'variety') && preciseBroadcastGenres.get(headerKey);
  const titleGenre = matches(title, genreRules);
  const matchesInDirectory = (directory?.tags ?? []).flatMap(cue => {
    const value = regionalMexicanTags.has(cue) ? 'latin' : directoryGenres.get(cue) ?? matches(cue, genreRules)?.value;
    return value ? [{ value, cue }] : [];
  });
  const regionalMexican = matchesInDirectory.find(item => regionalMexicanTags.has(item.cue));
  const explicitMix = matchesInDirectory.find(item => item.value === 'variety');
  const music = matchesInDirectory.filter(item => item.value !== 'spoken' && item.value !== 'variety');
  const category = new Set((music.length ? music : matchesInDirectory).map(item => item.value));
  const directoryGenre = explicitMix ?? regionalMexican ?? (category.size === 1 ? (music[0] ?? matchesInDirectory[0]) : null);
  const genre = titleGenre ?? headerGenre ?? (preciseHeaderGenre ? { value: preciseHeaderGenre, cue: broadcast } : null)
    ?? (generated ? null : matches(text, genreRules))
    ?? (spaTemplate || station.genre === 'variety' ? directoryGenre : null);
  if (!scene && spaTemplate && (station.scene === 'meditation' || station.scene === 'sport')) {
    const regional = regionalMexican ?? [titleGenre, headerGenre, ...matchesInDirectory].find(item => item?.value === 'latin' &&
      /\b(?:grupera|rancheras?|corridos?|banda (?:norteña|sinaloense)|regional mexicano)\b/i.test(item.cue));
    if (regional) scene = { value: 'work', cue: regional.cue + '（墨西哥地方歌曲）' };
  }
  if (!scene && station.id === 'lofi24-jazzhop') {
    scene = { value: 'relax', cue: 'LoFiRadio24 官网收录于 Unwind（https://lofiradio24.com/）' };
  }
  return { scene, genre, spaTemplate };
}

export function applyProgrammingReview(station, broadcast, genreNames, directory) {
  const { scene, genre: programGenre, spaTemplate, verified } = reviewProgramming(station, broadcast, directory);
  const genre = (spaTemplate ? programGenre?.value ?? 'variety' : programGenre?.value ?? station.genre);
  const extras = station.genres.filter(tag => tag !== genre && tag !== station.genre && tag !== 'variety');
  if (programGenre && !spaTemplate && ['lofi', 'soundtrack'].includes(genre) && station.genre !== 'variety' && station.genre !== genre) {
    extras.unshift(station.genre);
  }
  const genres = genre === station.genre && !spaTemplate ? [...station.genres] : [genre, ...extras];
  if (station.source === 'directory-fallout-fm' && /\bClassical\b/i.test(station.name) && !genres.includes('classical')) {
    genres.push('classical');
  }
  const corrected = { ...station, scene: scene?.value ?? (spaTemplate && station.scene === 'meditation' ? 'work' : station.scene), genre, genres };
  if (verified?.name) corrected.name = verified.name;
  if (verified?.origin) corrected.origin = verified.origin;
  if (verified?.languageCode) corrected.languageCode = verified.languageCode;
  if (verified?.description) {
    corrected.description = verified.description;
    corrected.details = verified.description + '。' + verified.cue;
  }
  if (!spaTemplate) return corrected;
  const languageCode = ['zxx', 'und'].includes(station.languageCode) ? directory?.language ?? 'und' : station.languageCode;
  const neutral = genre === 'variety' ? '广播电台' : genreNames[genre] + '广播电台';
  return { ...corrected, description: neutral, details: undefined, languageCode };
}
