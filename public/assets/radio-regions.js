const regions = {
  CN: ['中国', '中'], JP: ['日本', '日'], RU: ['俄罗斯', '俄'], KR: ['韩国', '韩'],
  HK: ['中国香港', '港'], TW: ['中国台湾', '台'],
  US: ['美国', '美'], CA: ['加拿大', '加'], GB: ['英国', '英'], FR: ['法国', '法'],
  DE: ['德国', '德'], IT: ['意大利', '意'], ES: ['西班牙', '西'], PT: ['葡萄牙', '葡'],
  AT: ['奥地利', '奥'], CH: ['瑞士', '瑞士'], BE: ['比利时', '比'], NL: ['荷兰', '荷'],
  SE: ['瑞典', '瑞典'], FI: ['芬兰', '芬'], NO: ['挪威', '挪'], PL: ['波兰', '波'], CZ: ['捷克', '捷'],
  GR: ['希腊', '希'], EE: ['爱沙尼亚', '爱沙'], HU: ['匈牙利', '匈'], RO: ['罗马尼亚', '罗'],
  MD: ['摩尔多瓦', '摩'], RS: ['塞尔维亚', '塞'], UA: ['乌克兰', '乌'], KZ: ['哈萨克斯坦', '哈'],
  TR: ['土耳其', '土'], AE: ['阿联酋', '阿联酋'],
  AU: ['澳大利亚', '澳'], NZ: ['新西兰', '新西兰'], PG: ['巴布亚新几内亚', '巴新'],
  NC: ['新喀里多尼亚', '新喀'], GH: ['加纳', '加纳'],
  IN: ['印度', '印'], ID: ['印度尼西亚', '印尼'], BR: ['巴西', '巴西'], AR: ['阿根廷', '阿根廷'], CL: ['智利', '智'],
  MX: ['墨西哥', '墨'], JM: ['牙买加', '牙买加'],
  CO: ['哥伦比亚', '哥伦比亚'], PE: ['秘鲁', '秘鲁'], CU: ['古巴', '古巴'], PR: ['波多黎各', '波多黎各'],
  DO: ['多米尼加', '多米尼加'], HT: ['海地', '海地'], IE: ['爱尔兰', '爱尔兰'], NG: ['尼日利亚', '尼日利亚'],
  MO: ['中国澳门', '澳'], ARAB: ['阿拉伯地区', '阿语区'],
  EAF: ['东非', '东非'],
  AW: ['阿鲁巴', '阿鲁巴'], BN: ['文莱', '文莱'],
  LATAM: ['拉丁美洲', '拉美'], CELTIC: ['凯尔特地区', '凯尔特'],
  MEDITERRANEAN: ['地中海地区', '地中海'], WORLD: ['国际 / 多地区', '国际'],
  // No programming tie to a country and an operator whose location could not be verified.
  OTHER: ['其他', ''],
};

const displayNames = new Intl.DisplayNames('zh-CN', { type: 'region' });
for (const code of ('AD AF AG AI AL AO AM AS AZ BA BB BG BH BO BT BY CD CI CM CR CW CY DK DZ EC EG ET FJ FO GD GE GP GT GY HN HR IL IQ IR IS JO KE KG KI KP KW KY LB LC LI LK LT LU LV LY MA MC ME MG MH MK MQ MT MU MW MY MZ NA NI NP OM PA PH PK PS PY RE RW SA SG SI SK SN SR SV SX TH TN TT TZ UG UY UZ VA VC VE VI VN ZA ZW').split(' ')) {
  const name = displayNames.of(code);
  regions[code] = [name, name];
}

export const radioRegions = Object.fromEntries(Object.entries(regions).map(([code, [name, label]]) => [code, { name, label }]));

export function stationRegion(station) {
  return radioRegions[station.regionCode] ?? radioRegions.OTHER;
}

// Match clearly described programming before any operator location: music themed on a place
// (a Tokyo night walk → JP), single-national traditions and genres bound to one country
// (Bristol trip-hop → GB). Not the language of the vocals or the stream host.
const programmingRegions = [
  ['JP', /日系|日式|日本(?:爵士|歌单|流行|城市流行)|昭和|京都|东京|\bJ[- ]?(?:Pop|Rock)\b|\b(?:Japan City Pop|Anime Radio|Anime Music|Anime Lofi|Enka|Doujinstyle|Touhou|Vocaloid|Nihon no Oto)\b|东方(?:同人|音乐电台)|世嘉|\bSEGA\b|城市流行|\bCity Pop\b|演歌|\bOtaku\b|日本动画/i],
  ['KR', /韩系|韩国国乐|\bK[- ]?(?:Pop|Rock)\b|\bGugak\b/i],
  ['HK', /香港[電电][台臺]|粤语|\bCantonese\b/i],
  ['CN', /中国古典音乐|河南天籁|国风|西藏音景|\bChina National Radio\b|普通话|\bMandarin\b|古琴|\bGuqin\b/i],
  ['RU', /俄式|俄系|俄区|俄语区|俄罗斯交响/],
  ['IN', /宝莱坞|\b(?:Bollywood|Hindustani|Carnatic|Classical Raag)\b|曼特拉|曼特罗|\bMantra\b|哈瑞奎师那|Hare Krishna|阿育吠陀|\bAyurveda\b|南亚|South Asian/i],
  ['ID', /\bGamelan\b|甘美兰/i],
  ['BR', /巴西(?:音乐|流行|桑巴|爵士)|波萨诺瓦|巴萨(?:诺瓦|之声)|\b(?:Bossa|Samba|Sertanejo|Forr[oó]|M[úu]sica Brasileira|MPB)\b/i],
  ['AR', /阿根廷|探戈|\bTango\b/i],
  ['MX', /墨西哥(?:地方|传统|乡村|民谣|音乐)|\b(?:Mariachi|Rancheras?|Corridos?|Regional Mexicano|Grupera|Narcocorridos?|Banda (?:Sinaloense|Norteña))\b/i],
  ['CO', /哥伦比亚(?:传统|民谣|音乐)|\b(?:Vallenato|Cumbia Colombiana)\b/i],
  ['CU', /古巴(?:传统|民谣|音乐|萨尔萨)|\b(?:Son Cubano|Timba Cubana)\b/i],
  ['DO', /\b(?:Bachata|Merengue)\b|巴恰塔|梅伦格/i],
  ['LATAM', /拉丁|雷鬼顿|\bLatin (?:Jazz|Pop)\b/i],
  ['JM', /雷鬼(?!顿)|\b(?:Reggae|Jamaican Dancehall|Roots Reggae)\b/i],
  ['CELTIC', /凯尔特|\bCeltic\b/i],
  ['MEDITERRANEAN', /地中海|巴利阿里|\bIbiza\b|\bBalearic/i],
  ['WORLD', /世界音乐环游|世界传统音乐|环球旅行/],
  ['FR', /法式|法国古典|巴黎(?:手风琴|咖啡馆)|\b(?:French Chanson|Chanson Fran[çc]aise)\b/i],
  ['GB', /英伦|布里斯托|神游|\b(?:Britpop|British Invasion|Trip[- ]?hop)\b|鼓打贝斯|Drum (?:&|and|n|') ?Bass|\bDnB\b|Dubstep|UK Garage/i],
  ['DE', /德系|德国(?:民谣|流行|古典)|\b(?:Neue Deutsche Welle|NDW|Deutschrock|Deutschrap|Deutschpop)\b/i],
  ['IT', /意式|意大利(?:歌曲|流行|古典)|\b(?:Italo Disco|Bar Italia|Musica Italiana)\b/i],
  ['ES', /弗拉明戈|\b(?:Flamenco|Sevillanas)\b/i],
  ['PT', /法朵|\bFado\b/i],
  ['GR', /希腊(?:民谣|传统|流行)|\b(?:Rebetiko|Rembetiko|La[ïi]k[óo])\b/i],
  ['RO', /\bManele\b/i],
  ['PL', /\bDisco Polo\b/i],
  ['NG', /\bNaija\b|尼日利亚(?:音乐|流行)/i],
  ['PH', /\b(?:Pinoy|Original Pilipino Music)\b|菲律宾(?:流行|民谣|音乐)/i],
  ['BG', /\bBulgarian (?:Pop[- ]Folk|Folk Music)\b|保加利亚民谣/i],
  ['IR', /\b(?:Iranian|Persian) (?:Music|Folk|Classical|Pop)\b|波斯(?:传统|古典|民谣)音乐/i],
  ['ARAB', /阿拉伯(?:音乐|流行|传统)|\bArabic (?:Music|Pop|Classics|Hits)\b|\b(?:Quran|Qur['’]an|Koran|Tarab)\b|古兰经/i],
  ['US', /美式(?:乡村|蓝调|古典|爵士)|\b(?:Heartland|Bluegrass|Americana|Dixieland|Doo[- ]Wop|Be ?Bop|Big Bands?|Motown)\b|夏威夷|\b(?:Aloha|Hawaiian|Country (?:Music|Classics|Rock|Now))\b|布鲁斯|\bBlues\b|American Classical/i],
];

// A channel given over to one composer follows that composer's nationality. Matched against the
// channel name only, so mixed classical channels that merely sample a composer stay unlabelled by style.
const composerRegions = [
  ['DE', /\b(?:Bach|Beethoven|Brahms|Handel|Telemann|Mendelssohn|Wagner)\b|巴赫/],
  ['DE', /\bRichard Strauss\b/],
  ['AT', /\b(?:Mozart|Haydn|Strauss|Schubert|Mahler)\b|莫扎特/],
  ['PL', /\bChopin\b|肖邦/],
  ['IT', /\bVivaldi\b|维瓦尔第/],
  ['FR', /\b(?:Debussy|Ravel|Satie|Poulenc)\b|德彪西/],
  ['RU', /\b(?:Stravinsky|Tchaikovsky|Rachmaninoff)\b/],
  ['GB', /\b(?:Elgar|Britten|Holst|Max Richter)\b/],
  ['NO', /\bGrieg\b|格里格/], ['FI', /\bSibelius\b/], ['CZ', /\bDvořák\b/], ['HU', /\bLiszt\b/],
  ['US', /\b(?:Gershwin|Copland)\b/],
];

// Outlets whose locations are documented in the station profiles or verified from the
// operator's own about, imprint or privacy pages (2026-12 audit).
const sourceRegions = {
  '181fm': 'US',
  '101-smooth-jazz': 'US',
  code: 'US',
  paradise: 'US',
  ucla: 'US',
  toronto: 'CA',
  hotmix: 'FR',
  lautfm: 'DE',
  onefm: 'CH',
  mynoise: 'BE',
  nature247: 'GB',
  costadelmar: 'ES',
  'splash-radio': 'ES',
  mahakatha: 'IN',
  'directory-lizeradio-com': 'TW',
  'directory-littlive-com': 'US',
  'directory-solopianoradio-com': 'US',
  'directory-smoothjazz247-com': 'US',
  'directory-sundaybaroque-org': 'US',
  'directory-4drivejazz-wixsite-com': 'US',
  'directory-magiccity-radio': 'US',
  'directory-247lofiradio-com': 'GB',
  'directory-globalplayer-com': 'GB',
  'directory-sndwvr-site': 'AT',
  'directory-modstation-scandinavianretro-eu': 'SE',
  'directory-gameover-radio-com': 'ES',
  'directory-soundtrackfm-eu': 'BE',
  'directory-play-tavr-media': 'UA',
  flow: 'CA', moosti: 'PT', loficafe: 'TR', cliamp: 'NO', 'directory-cliamp-stream': 'NO',
  work: 'RU', emergent: 'US', positivity: 'AE', musicradio: 'FR', 'directory-musicradio-ai': 'FR',
  rainwave: 'DE', 'nightride-fm': 'AU', 'atomic-radio': 'DE',
};

const verifiedOperators = [
  ['CA', /(?:^|\.)uturnradio\.com$/i, 'https://www.uturnradio.com/'],
  // Where the programming itself has no geographic theme, use the operator's published location.
  ['CY', /(?:^|\.)radioart\.com$/i, 'https://www.radioart.com/tos'],
  ['ES', /(?:^|\.)(?:costadelmar-radio|costadelmarradio|cdm-radio)\.com$/i, 'https://www.costadelmar-radio.com/about/'],
  ['DE', /(?:^|\.)jam\.fm$/i, 'https://www.jam.fm/'],
  ['AE', /(?:^|\.)big1062\.com$/i, 'https://big1062.com/'],
];

const verifiedRegionalProgramming = new Map([
  ['dir-radcap-ru-353fc7', ['LATAM', '安第斯与南美民间音乐专题（https://radcap.ru/index-db.html）']],
  ['dir-radcap-ru-d44b6c', ['US', '美国路易斯安那的 Zydeco 与卡津音乐专题（https://radcap.ru/zydeco.html）']],
  ['dir-radcap-ru-7dbf8f', ['FR', '法国香颂与新香颂专题（https://radcap.ru/frchanson.html）']],
  ['dir-helpmechill-com-644d1589', ['WORLD', '官方播放列表收录来自多个国家的艺人（https://www.smoothradio.com/chill/radio/playlist/）']],
  ['dir-virtualdjradio-com-685cd291', ['WORLD', '节目由来自多个国家的 DJ 提供现场混音（https://www.virtualdjradio.com/）']],
  ['dir-yumifm-net-7de435', ['PG', '巴布亚新几内亚音乐榜与托克皮辛语节目（https://yumifm.net/）']],
  ['dir-37-247-98-8-0c2277', ['TR', 'RadyoHome 频道，直连和代理的音源均自报 TURKULERLE TURKIYE（https://radyohome.com/radyolar/tezene）']],
  ['dir-wvik-org-02d24b9b', ['US', '伊利诺伊州及艾奥瓦州四城地区的新闻节目（https://www.wvik.org/about-us）']],
  ['dir-wfmu-org-0dc54c', ['US', '节目表列有新泽西地方节目以及美国摇滚、灵魂乐栏目（https://freeform.wfmu.org/rocknsoulradio）']],
  ['dir-www-48fm-com-284055', ['BE', '列日大学及当地社区的音乐和资讯节目（https://48fm.com/presentation/）']],
  ['dir-latina104-net-392eda', ['DO', '圣多明各 Latina 104 的多米尼加城市音乐频道（https://latina104.net/emisoras-dominicanas/top-urbano/）']],
  ['dir-tipiti-biz-17306517', ['HT', '为海地侨民策划的海地及安的列斯音乐与文化（https://tipiti.biz/a-propos/）']],
  ['dir-news-bomboradyo-com-99c1aa', ['PH', '马尼拉 Star FM 102.7（DWSM）音乐节目（https://www.bomboradyo.com/rate-card）']],
  ['dir-fbiradio-com-c09558', ['AU', '悉尼本地音乐与文化（https://www.fbi.radio/about-us）']],
  ['dir-polskieradio-com-9d84fd', ['PL', '波兰音乐、文化及艺术家访谈（https://polskieradio.com/poranek-z-1030/）']],
  ['dir-ripolletradio-cat-e9aa7ef3', ['ES', '里波列特新闻与加泰罗尼亚文化节目（https://ripolletradio.cat/graella/）']],
  ['dir-www-tripleu-org-au-d09eaf', ['AU', '肖尔黑文本地社区资讯与跨曲风音乐节目（https://www.tripleu.org.au/guide/）']],
  ['directory-sunnah-global', ['ARAB', '阿拉伯圣训与典籍（https://sunnah.global/about/?lang=en）']],
  ['directory-eastafricaradio-com', ['EAF', '坦桑尼亚、肯尼亚和乌干达的东非节目网（https://www.eastafricaradio.com/home）']],
  ['directory-albaciudad-org', ['VE', '委内瑞拉文化部文化新闻（https://albaciudad.org/）']],
]);
const verifiedLocalStations = new Map([
  ['dir-worldradiomap-com-782c7ca1', ['AW', 'https://worldradiomap.com/aw/oranjestad']],
  ['dir-worldradiomap-com-ae51cafb', ['BN', 'https://worldradiomap.com/bn/bandar-seri-begawan']],
]);

const stationLocalities = [
  ['PH', /\b(?:Star FM (?:95\.5 )?(?:Cebu|Baguio|Manila)|Heart FM .*(?:Cagayan de Oro|CDO City)|(?:Dream Radio Tacloban|Gold FM Kidapawan|Kiss FM Bohol))\b/i],
  ['MK', /\bSkopje,\s*Macedonia\b/i],
  ['VE', /\b(?:La Mega .+Venezuela|Éxitos .+Puerto Ordaz)\b/i],
  ['MU', /\bRadio Plus Mauritius\b/i],
  ['GD', /\b(?:Hot Shotz Radio|Star FM .+)\s*-?\s*Grenada\b/i],
  ['GB', /\bSoho Radio London\b/i],
  ['US', /\bColorado Public Radio\b/i],
  ['TW', /幸福廣播電台TR Radio/i],
  ['KP', /^평양FM[\d.]+/],
  ['ZW', /\bPower FM Zimbabwe\b/i],
];

// Channels that share a source with other operators, or are the only verified channel of
// theirs. Also programming ties that only the channel profile or the operator's own tracklist
// documents (country music, west-coast cool jazz, Bristol trip-hop on a US outlet, Ibiza lounge,
// Nintendo/SEGA themes on a lofi channel) and outlets verified through the Hong Kong proxy pass.
const stationsByRegion = {
  GH: ['lofi-box', 'jazz-box', 'chill-wave', 'rain-sounds', 'rap'],
  TR: ['lofi-cafe-studying', 'lofi-cafe-chilling', 'lofi-cafe-sleeping', 'lofi-cafe-gaming'],
  US: [
    'paradise', 'asp', 'jazz-groove', 'jazz-smooth', 'ambientfm-live', 'lofifm-main',
    'dir-etx-fm-electronic-listening-music-67398d3', 'dir-nightgrid-fm-df62fea', 'dir-chilltrax-301f3c5',
    'dir-a-m-ambient-a9901f0', 'dir-ambient-modern-0d36012', 'dir-the-indie-beat-radio-ambient-fb5cbb0',
    'dir-classical-king-fm-evergreen-channel-af6a037', 'dir-radio-acid-f226464', 'dir-cvgm-net-5cdb473',
    'dir-gamesboro-radio-b0a1067', 'dir-nostalgia-ost-20275de', 'dinamo-discotheque',
    'dir-ella-radio-cool-jazz-2f9e257', 'dir-calm-radio-calm-country-54d0bd',
    'dir-calm-radio-country-classics-372672', 'dir-calm-radio-country-rock-042538', 'dir-calm-radio-country-now-f812d4',
    'dir-lofi-24-7-f9f8520', 'dir-rvgm-7d1d675', 'lofiai-daily-station-2026-07-10',
  ],
  CA: ['dir-meiji-sampler-drums-d6eb00e', 'dir-hamnava-records-lofi-b18a884'],
  GB: ['dir-neon-drive-fm-90bd45c', 'dir-moon-phase-radio-ambient-d7270b9', '181fm-chilled', 'dir-somafm-underground-80s-a97a712'],
  MEDITERRANEAN: ['nts-poolside', 'dir-monte-carlo-chill-lounge-74864d9'],
  FR: [
    'isekoi-ambient', 'dir-kalizo-radio-lo-fi-ex-chillofi-radio-8f9e6a5', 'dir-cpc-scene-radio-639d237',
    'dir-nolife-radio-debcd9b',
  ],
  DE: ['dir-synthwaveradio-eu-6c73abd', 'dir-chillhouse-live-12bcbea', 'dir-nfs-onl-radio-489e319',
    'dir-night-drive-radio-50d6528', 'dir-game-music-adventures-radio-listed-as-retro-lofi-chiptune-radio-f11b697'],
  CH: ['ambinature-live', 'symphoniya-wave', 'dir-mutable-dreams-fm-abb3b69',
    'dir-1337-4m813n7-radio-maschinengeist-org-deep-field-transmissions-cbc1ef0'],
  AU: ['dir-rekt-network-7ea02dc', 'dir-8-bit-remix-radio-cde6b61'],
  IT: ['nature-sleep-sleep', 'dir-il-camillofono-celodex-radio-a2c901d'],
  GR: ['dir-psyndora-chillout-f4c4346', 'dir-pueblo-vista-fm-a55e0ad'],
  JP: [
    'dir-nightwave-plaza-9ba3f99', 'dir-nonstop-casiopea-fusion-radio-f7305a4', 'dir-mugen-radio-bd05bd1', 'lofi24-gaming-lofi',
  ],
  NL: ['dir-soundtrack-radio-station-f8cfc70', 'dir-synthwave-city-fm-693db39'],
  SE: ['dir-scenesat-7949330'],
  CZ: ['dir-phonk-nation-radio-b069473'],
  HU: ['dir-frekvenci-chill-8462254'],
  KZ: ['dir-palmera-blanca-radio-daystream-ab5bccd'],
  MX: ['dir-mdk-space-radio-f5799b7'],
  CL: ['dir-save-room-fm-77d9a1f'],
  AT: ['dir-ambiland-6f4a746'],
  FI: ['dir-kohina-ab8b1ce'],
  RU: ['dir-sonnov-radio-af1b17b'],
  LATAM: ['dir-gbr-gamebytesradio-1ec81a3'],
};
const stationRegions = Object.fromEntries(
  Object.entries(stationsByRegion).flatMap(([code, ids]) => ids.map((id) => [id, code])),
);

// Only use geographic domains on the broadcaster's own site (the channel page, then the source).
// Generic domains and country domains routinely marketed globally (such as .fm or .io) carry no signal.
const geographicDomains = {
  cn: 'CN', hk: 'HK', tw: 'TW', jp: 'JP', tokyo: 'JP', kr: 'KR', ru: 'RU', su: 'RU', uk: 'GB',
  de: 'DE', fr: 'FR', it: 'IT', es: 'ES', pt: 'PT', at: 'AT', ch: 'CH', nl: 'NL', be: 'BE',
  se: 'SE', fi: 'FI', no: 'NO', pl: 'PL', cz: 'CZ', gr: 'GR', ee: 'EE', hu: 'HU', ro: 'RO', md: 'MD',
  rs: 'RS', ua: 'UA', kz: 'KZ', tr: 'TR', ae: 'AE', ca: 'CA', au: 'AU', nz: 'NZ', nc: 'NC', gh: 'GH',
  in: 'IN', id: 'ID', br: 'BR', ar: 'AR', cl: 'CL', mx: 'MX', us: 'US',
};

const countryAliases = {
  '波黑': 'BA', 'Afghanistan': 'AF', 'Coted Ivoire': 'CI', 'Honduras': 'HN', 'Kyrgyzstan': 'KG',
  'Namibia': 'NA', 'Suriname': 'SR', 'State Of Palestine': 'PS', 'Saint Lucia': 'LC',
  'The Marshall Islands': 'MH', 'Cameroon': 'CM', 'Madagascar': 'MG', 'Saint Vincent And Th': 'VC',
  'Andorra': 'AD', 'The Faroe Islands': 'FO', 'American Samoa': 'AS', 'The Holy See': 'VA',
  'Liechtenstein': 'LI', 'El Salvador': 'SV', 'Anguilla': 'AI', 'Reunion': 'RE', '多米尼加共和国': 'DO',
};
const countryCodes = new Map(Object.entries(regions).map(([code, [name]]) => [name, code]));

function programmedRegion(text, rules, kind) {
  for (const [code, pattern] of rules) {
    const match = text.match(pattern);
    if (match) return { code, kind, evidence: match[0] };
  }
  return null;
}

export function regionEvidence(station, source, directory) {
  if (Object.hasOwn(regions, station.regionCode)) return { code: station.regionCode, kind: '频道级人工核查' };
  const verified = verifiedRegionalProgramming.get(station.id) ?? verifiedRegionalProgramming.get(station.source);
  if (verified) return { code: verified[0], kind: '节目官网资料', evidence: verified[1] };
  if (station.source === 'directory-fallout-fm' && /\bDiamond City Radio\b/i.test(station.name)) {
    return { code: 'US', kind: '节目曲目资料', evidence: 'Bethesda《辐射》电台曲目（https://fallout.bethesda.net/en-US/news/fallout-25-celebrating-fallouts-songs）' };
  }
  const title = station.name ?? '';
  const titleRegion = programmedRegion(title, programmingRegions, '频道名中的曲风或主题');
  if (titleRegion && titleRegion.code !== 'LATAM') return titleRegion;
  if (station.genres?.includes('classical') || station.genre === 'classical') {
    const composer = programmedRegion(title, composerRegions, '频道名中的作曲家');
    if (composer) return composer;
  }
  const descriptionRegion = programmedRegion(station.description ?? '', programmingRegions, '节目简介中的曲风或主题');
  if (descriptionRegion && descriptionRegion.code !== 'LATAM') return descriptionRegion;
  const mexicanGenre = directory?.tags?.find(tag => /^(?:regional mexic(?:an[oa]?)|música (?:regional|tradicional) mexicana|traditional mexican music|banda (?:norteña|sinaloense)|norteño|gruper[ao])$/i.test(tag));
  if (mexicanGenre) return { code: 'MX', kind: '音源与台名匹配的节目曲种', evidence: mexicanGenre };
  if (titleRegion || descriptionRegion) return titleRegion ?? descriptionRegion;
  if (Object.hasOwn(stationRegions, station.id)) return { code: stationRegions[station.id], kind: '历史单台审计' };
  const local = verifiedLocalStations.get(station.id);
  if (local) return { code: local[0], kind: '覆盖地与发射地点目录', evidence: local[1] };
  for (const page of [station.origin, source?.url]) {
    if (!URL.canParse(page)) continue;
    const host = new URL(page).hostname;
    const operator = verifiedOperators.find(([, pattern]) => pattern.test(host));
    if (operator) return { code: operator[0], kind: '运营方官网登记所在地', evidence: operator[2] };
  }
  const recorded = countryCodes.get(station.country) ?? (Object.hasOwn(countryAliases, station.country) ? countryAliases[station.country] : null);
  if (recorded) return { code: recorded, kind: '目录登记国家或地区', evidence: station.country };
  if (Object.hasOwn(regions, station.directoryRegion)) return { code: station.directoryRegion, kind: '按音源和台名匹配的 Radio Browser 记录' };
  if (Object.hasOwn(sourceRegions, station.source)) return { code: sourceRegions[station.source], kind: '来源运营地', evidence: station.source };
  for (const page of [station.origin, source?.url]) {
    if (!URL.canParse(page)) continue;
    const domain = new URL(page).hostname.split('.').at(-1);
    const code = geographicDomains[domain] ?? (Object.hasOwn(regions, domain.toUpperCase()) ? domain.toUpperCase() : null);
    if (code) return { code, kind: '官网国家域名', evidence: domain };
  }
  const locality = programmedRegion(title, stationLocalities, '频道名称中的城市或地区');
  if (locality) return locality;
  return { code: 'OTHER', kind: '缺少可用地区证据' };
}

export function resolveRegion(station, source, directory) {
  return regionEvidence(station, source, directory).code;
}
