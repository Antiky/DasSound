export const radioGenres = {
  lofi: 'Lo-fi',
  chill: 'Chill',
  jazz: 'Jazz',
  classical: 'Classical',
  ambient: 'Ambient',
  hiphop: 'Hip-Hop Beats',
  noise: '白噪音 / 背景噪声',
  meditation: '冥想',
  pop: 'POP 流行',
  edm: 'EDM',
  electronic: '电子',
  nature: '自然音',
  instrumental: '轻器乐',
  soundtrack: '原声配乐',
  folk: '民谣 / 世界音乐',
  latin: '拉丁 / Bossa Nova',
  soul: 'Soul / Funk',
  rock: '摇滚 / 金属',
  variety: '综合曲风',
  reggae: 'Reggae 雷鬼',
  country: 'Country 乡村',
  blues: 'Blues 布鲁斯',
  gospel: 'Gospel 福音',
  spoken: '新闻 / 谈话 / 讲读',
};

// The primary genre follows the station or curated library’s programming.
const stationsByGenre = {
  lofi: [
    'lofi-box', 'lofi-cafe-studying', 'lofi-cafe-japanese', 'b3cks-radio', 'lofi-cafe-chilling',
    'freecodecamp-coderadio', 'lofi-cafe-sleeping', 'lofi-cafe-gaming', 'lofi24-lofi-hip-hop',
    'lofi24-chillhop', 'lofi24-study-beats', 'lofi24-reading-lofi', 'lofi24-sleep-lofi',
    'lofi24-relax-lofi', 'lofi24-rainy-lofi', 'lofi24-night-lofi', 'lofi24-cozy-lofi', 'lofi24-sad-lofi',
    'lofi24-morning-lofi', 'lofi24-focus-lofi', 'lofi24-anime-lofi', 'lofi24-japanese-lofi',
    'lofi24-work-lofi', 'lofi24-gaming-lofi', 'lofi24-dream-lofi', 'lofi24-winter-lofi',
    'lofi24-newyear-lofi', 'flow-chill-lo-fi-beats', 'flow-lo-fi-lounge', 'flow-cosmic-pulse',
    'flow-vintage-lo-fi-tapes', 'nts-100-percent-hip-hop', 'emergent-stream', 'emergent-chillhop',
    'loficafe-working', 'cliamp-lofi', 'musicradio-lofi', 'reyfm-lofi', 'record-lofi',
    'relaxmd-lofi', 'lautfm-lofi', 'hotmix-lofi', 'moosti-analog-memories', 'moosti-autumn-reading',
    'moosti-cloudy-afternoon', 'moosti-deep-focus-library', 'moosti-dream-journal',
    'moosti-exam-preparation', 'moosti-forest-cabin-beats', 'moosti-late-night-coding',
    'moosti-midnight-coffee-shop', 'moosti-moonlit-bedroom', 'moosti-ocean-view-desk',
    'moosti-old-bookstore', 'moosti-peaceful-workspace', 'moosti-quiet-train-ride',
    'moosti-rainy-window-study', 'moosti-slow-morning-routine', 'moosti-sunday-morning',
    'moosti-sunset-rooftop', 'moosti-tokyo-night-walk', 'moosti-winter-homework', 'lofifm-main',
    'lofiai-daily-station-2026-07-10',
  ],
  chill: [
    'chill-sky', 'chill-wave', 'work-chill', 'work-office', 'flow-downtempo-lounge', 'nts-poolside',
    'positivity-posisleepy', 'reyfm-chillout', '181fm-chilled', 'onefm-chill', 'musicradio-chillout',
    'flux-chillout',
  ],
  jazz: [
    'jazz-box', 'jazz-groove', 'jazz-smooth', 'work-nights', 'lofi24-jazzhop', 'lofi24-coffee-lofi',
    'lofi24-christmas-lofi', 'flow-jazz-whispers', 'flow-rainy-city-jazz', 'flow-velvet-jazz-session',
    'flow-brasshopper', 'flow-improvised-piano-solitude', 'nts-expansions', 'france-fipjazz',
    'france-francemusiquelajazz', 'relaxee-cafe', '181fm-xsmooth', 'dinamo-caffe',
  ],
  classical: [
    'swiss-classic', 'flow-pianissimo', 'flow-grand-symphony', 'flow-study-in-noire', 'nts-sheet-music',
    'yourclassical-favorites', 'yourclassical-guitar', 'france-francemusique',
    'france-francemusiqueeasyclassique', 'france-francemusiquepianozen', 'france-francemusiquebaroque',
    'france-francemusiquelacontemporaine', 'positivity-sleepclassical', 'positivity-maxrichter',
    '181fm-guitar', 'yourclassical-ycradio', 'yourclassical-relax', 'yourclassical-peacefulpiano',
    'yourclassical-chambermusic', 'yourclassical-choral', 'yourclassical-classicalkids',
    'yourclassical-concertband', 'yourclassical-lullabies', 'yourclassical-womenshistory',
  ],
  ambient: [
    'asp', 'work-cassiopeia', 'flow-sweet-dreams', 'flow-deep-sea-sleep', 'flow-signal-drift',
    'flow-celestial-flow', 'flow-electric-stringscape', 'nts-labyrinth', 'emergent-ambient',
    'sleepuk-soundscapes', 'positivity-sleeprelax', 'positivity-sleeptones', 'isekoi-ambient',
    'ambientfm-live', 'lautfm-chillharmonie', 'moosti-deep', 'moosti-frequency', 'dinamo-sleep',
  ],
  hiphop: [
    'rap', 'lofi24-oldschool-lofi', 'nts-rap-house', 'france-fiphiphop',
  ],
  noise: [
    'moosti-noise',
  ],
  meditation: [
    'lofi24-meditation-lofi', 'flow-calm-within', 'nts-slow-focus', 'symphoniya-wave',
    'montecarlo-meditation', 'moosti-anxiety', 'moosti-awakening', 'moosti-be-grateful',
    'moosti-breathe', 'moosti-dont-quit', 'moosti-going-to-make', 'moosti-last-day',
    'moosti-overcoming-problems', 'moosti-relaxing', 'moosti-self-love', 'moosti-sleep',
    'moosti-stop-excuses', 'moosti-stress', 'moosti-work', 'ucla-mandarin-1', 'ucla-mandarin-2',
    'ucla-mandarin-3', 'ucla-mandarin-4', 'ucla-mandarin-5', 'ucla-mandarin-6', 'ucla-cantonese',
    'nature247-meditation', 'positivity-uplifting', 'musicradio-zen', 'lautfm-ayurveda-lounge',
    'lautfm-7rays', 'costadelmar-zen', 'mahakatha-live', 'spa105-live', 'newage-greek',
    'mantraradio-live',
  ],
  pop: [
    'flow-mellow-pop-strings',
  ],
  edm: [
    'flow-organic-house', 'flow-bass-ignition', 'nts-4-to-the-floor', 'nts-sweat', 'dinamo-deep',
    'dinamo-fluent', 'dinamo-locodyno', 'dinamo-mmradyo',
  ],
  electronic: [
    'lofi24-vaporwave-lofi', 'lofi24-synthwave', 'flow-chill-synth-grooves', 'flow-aero-dreams',
    'nts-the-tube', 'emergent-chillstep', 'france-fipelectro', 'flux-electronic', 'dinamo-smog',
  ],
  nature: [
    'rain-sounds', 'work-nature', 'nts-field-recordings', 'nature247-nature', 'ambinature-live',
    'mynoise-nature', 'nature-sleep-sleep', 'toronto-rain', 'relaxmd-nature', 'moosti-highway',
    'moosti-lightrain', 'moosti-oceanwaves', 'moosti-rain',
  ],
  instrumental: [
    'work-relax', 'lofi24-piano-lofi', 'flow-spirits-of-the-wind', 'flow-solo-guitar-daydreams',
    'flow-acoustic-memories', 'emergent-piano', 'positivity-sleepkids',
  ],
  soundtrack: [
    'flow-cinematic-piano-sessions', 'flow-arcade-love-2', 'flow-epic-cinematic-soundtracks',
    'flow-arcade-love', 'nts-otaku', 'lautfm-cinema',
  ],
  folk: [
    'work-travel', 'flow-indie-meadow', 'flow-strings-of-kyoto', 'flow-acoustic-breeze',
    'flow-echoes-of-the-highlands', 'flow-bolly-beats', 'flow-heartland-harmonies', 'nts-memory-lane',
    'nts-island-time', 'france-francemusiqueocoramonde', 'paradise-global',
  ],
  latin: [
    'lofi24-bossa-lofi', 'flow-reggaeton-rhythms', 'montecarlo-bossa', 'ella-bossa', 'ella-smooth-bossa',
  ],
  soul: [
    'flow-haunted-soul', 'flow-grit-groove', 'nts-feelings', 'france-fipgroove', 'dinamo-discotheque',
  ],
  rock: [
    'flow-orchestra-of-fire', 'nts-the-pit', 'paradise-rock',
  ],
  variety: [
    'paradise', 'france-fip', 'paradise-rp', 'dinamo-legacy',
  ],
};

export const genreByStation = Object.fromEntries(
  Object.entries(stationsByGenre).flatMap(([genre, ids]) => ids.map((id) => [id, genre])),
);
