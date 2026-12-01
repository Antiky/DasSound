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
  AU: ['澳大利亚', '澳'], NZ: ['新西兰', '新西兰'], NC: ['新喀里多尼亚', '新喀'], GH: ['加纳', '加纳'],
  IN: ['印度', '印'], ID: ['印度尼西亚', '印尼'], BR: ['巴西', '巴西'], AR: ['阿根廷', '阿根廷'], CL: ['智利', '智'],
  MX: ['墨西哥', '墨'], JM: ['牙买加', '牙买加'],
  LATAM: ['拉丁美洲', '拉美'], CELTIC: ['凯尔特地区', '凯尔特'],
  MEDITERRANEAN: ['地中海地区', '地中海'], WORLD: ['国际 / 多地区', '国际'],
  // No programming tie to a country and an operator whose location could not be verified.
  OTHER: ['其他', ''],
};

export const radioRegions = Object.fromEntries(Object.entries(regions).map(([code, [name, label]]) => [code, { name, label }]));

export function stationRegion(station) {
  return radioRegions[station.regionCode] ?? radioRegions.OTHER;
}

// Match clearly described programming before any operator location: music themed on a place
// (a Tokyo night walk → JP), single-national traditions and genres bound to one country
// (Bristol trip-hop → GB). Not the language of the vocals or the stream host.
const programmingRegions = [
  ['JP', /日系|日式|日本(?:爵士|歌单|流行|城市流行)|昭和|京都|东京|\bJ[- ]?Pop\b|\b(?:Japan City Pop|Anime Lofi)\b|东方(?:同人|音乐电台)|世嘉|\bSEGA\b|城市流行|\bCity Pop\b|Future Funk|\bOtaku\b|动画/i],
  ['KR', /韩系|韩国国乐|\bK[- ]?Pop\b/i],
  ['HK', /香港[電电][台臺]|粤语|\bCantonese\b/i],
  ['CN', /中国古典音乐|河南天籁|国风|西藏音景|\bChina National Radio\b|普通话|\bMandarin\b|古琴|\bGuqin\b/i],
  ['RU', /俄式|俄系|俄区|俄语区|俄罗斯交响/],
  ['IN', /宝莱坞|\bBollywood\b|曼特拉|曼特罗|\bMantra\b|哈瑞奎师那|Hare Krishna|阿育吠陀|\bAyurveda\b|南亚|South Asian/i],
  ['ID', /\bGamelan\b|甘美兰/i],
  ['BR', /巴西|波萨诺瓦|巴萨(?:诺瓦|之声)|\bBossa\b|\bSamba Brazil\b/i],
  ['AR', /阿根廷|探戈|\bTango\b/i],
  ['LATAM', /拉丁|雷鬼顿|\bLatin (?:Jazz|Pop)\b/i],
  ['JM', /雷鬼|\bReggae\b/i],
  ['CELTIC', /凯尔特/],
  ['MEDITERRANEAN', /地中海|巴利阿里|\bIbiza\b|\bBalearic/i],
  ['WORLD', /世界音乐环游|世界传统音乐|环球旅行/],
  ['FR', /法式|法国国家|法国古典|巴黎|\bParis(?:ian)?\b/i],
  ['GB', /英伦|英国|布里斯托|不列颠|神游|\bTrip[- ]?hop\b|鼓打贝斯|Drum (?:&|and|n|') ?Bass|\bDnB\b|Dubstep|UK Garage/i],
  ['DE', /德国|德系|柏林|巴伐利亚/],
  ['IT', /意大利|\bBar Italia\b/i],
  ['ES', /西班牙|弗拉明戈/],
  ['AT', /奥地利|维也纳/],
  ['CH', /瑞士|日内瓦/],
  ['EE', /爱沙尼亚/],
  ['PL', /波兰/],
  ['AU', /澳洲|澳大利亚/],
  ['NZ', /新西兰/],
  ['GR', /希腊/],
  ['US', /美式|纽约|波士顿|Heartland|Bluegrass|Americana|夏威夷|\bAloha\b|Hawaii|Dixieland|Doo-Wop|Be Bop|Big Band|Motown|布鲁斯|\bBlues\b|American Classical/i],
];

// A channel given over to one composer follows that composer's nationality. Matched against the
// channel name only, so mixed classical channels that merely sample a composer stay unlabelled by style.
const composerRegions = [
  ['DE', /\b(?:Bach|Beethoven|Brahms|Handel|Telemann|Mendelssohn|Wagner)\b|巴赫/],
  ['AT', /\b(?:Mozart|Haydn|(?!Richard )Strauss|Schubert|Mahler)\b|莫扎特/],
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
  'radio-art': 'GR',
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

export function resolveRegion(station, source) {
  if (Object.hasOwn(regions, station.regionCode)) return station.regionCode;
  const text = station.name + ' ' + station.description;
  const style = programmingRegions.find(([, pattern]) => pattern.test(text));
  if (style) return style[0];
  const composer = composerRegions.find(([, pattern]) => pattern.test(station.name));
  if (composer) return composer[0];
  if (Object.hasOwn(stationRegions, station.id)) return stationRegions[station.id];
  const recorded = Object.entries(regions).find(([, [name]]) => name === station.country);
  if (recorded) return recorded[0];
  if (Object.hasOwn(sourceRegions, station.source)) return sourceRegions[station.source];
  for (const page of [station.origin, source.url]) {
    if (!URL.canParse(page)) continue;
    const domain = new URL(page).hostname.split('.').at(-1);
    if (Object.hasOwn(geographicDomains, domain)) return geographicDomains[domain];
  }
  return 'OTHER';
}
