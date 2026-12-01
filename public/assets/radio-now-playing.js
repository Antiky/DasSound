// Normalised now-playing readers. `azura` and `laut` are the built-in providers;
// `other` endpoints discovered by the 2026-11 channel audit are auto-detected here.
const splitArtistTitle = (text) => {
  const value = String(text || '');
  const cut = value.indexOf(' - ');
  return cut > 0 ? [value.slice(0, cut), value.slice(cut + 3)] : ['', value];
};

function trackTiming(start, length) {
  const duration = Number(length);
  const timestamp = Number(start) || Date.parse(start) / 1000;
  const started = timestamp > 1e12 ? timestamp / 1000 : timestamp;
  if (!Number.isFinite(duration) || duration <= 0) return {};
  return { duration, clock: Number.isFinite(started) && started > 0 ? { started, duration } : undefined };
}

function readIcecast(data, search, streamUrl) {
  const sources = data?.icestats?.source ?? (data?.source?.listenurl ? data.source : undefined);
  const list = Array.isArray(sources) ? sources : sources ? [sources] : [];
  let wanted = search?.get('m');
  if (!wanted && streamUrl) {
    try { wanted = new URL(streamUrl).pathname.replace(/^\/m\//, '/').replace(/_(\d+)$/, '/$1'); } catch {}
  }
  const matches = wanted && wanted !== '/'
    ? list.filter(source => String(source?.listenurl ?? source?.listen_url ?? '').endsWith(wanted)) : [];
  for (const source of matches.length ? matches : list) {
    // walmradio-family titles append " - <station> on walmradio.com"; keep the
    // song part and split its "Song by Artist" wording.
    const raw = source?.['display-title'] || source?.title || source?.yp_currently_playing;
    if (typeof raw !== 'string' || !raw) continue;
    if (source.artist) return { title: raw, artist: source.artist };
    const title = raw.replace(/\s+-\s+\S[^\n]*?\s+on\s+[\w.-]+\.[a-z]{2,}$/i, '');
    if (title.includes(' - ')) {
      const [artist, track] = splitArtistTitle(title);
      return { title: track || title, artist };
    }
    const cut = title.lastIndexOf(' by ');
    return cut > 0 ? { title: title.slice(0, cut), artist: title.slice(cut + 4) } : { title, artist: '' };
  }
}

function readShoutcast(data) {
  // Plain stats JSON, or the ASP statistics variant carrying a streams[] array.
  const title = data?.songtitle || [data?.streams ?? []].flat().map(s => s?.songtitle).find(Boolean);
  if (!title) return;
  const [artist, track] = splitArtistTitle(title);
  return { title: track || title, artist };
}

function readAnimaAmoris(text) {
  // stats.json answers with JSONP: metadata.ambient({...}) and appends
  // " * anima.sknt.ru" style host suffixes to the song title.
  const match = text.match(/^[\w.]+\((\{.*\})\);?$/s);
  if (!match) return;
  const [artist, track] = splitArtistTitle(
    String(JSON.parse(match[1]).songtitle || '').replace(/\s*\*\s*[\w.-]+\.[a-z]{2,}\s*$/i, ''));
  return track ? { title: track, artist } : undefined;
}

function readSaveRoom(data) {
  if (!data?.file && !data?.composer && !data?.developer) return;
  // file looks like "Title - Game (Year).mp3"; prefer the explicit title field.
  const title = data.title || String(data.file ?? '').replace(/\.mp3$/i, '');
  if (!title) return;
  return { title, artist: [data.composer, data.developer].filter(Boolean).join(' · ') };
}

function read181fm(data) {
  // get.php answers with a newest-first array of {time, song, artist, title}.
  const song = Array.isArray(data) ? data[0] : undefined;
  if (!song?.title) return;
  return { title: song.title, artist: song.artist };
}

function readSomaFM(data) {
  const song = data?.songs?.[0];
  if (!song) return;
  return { title: song.title, artist: song.artist, album: song.album, cover: song.albumArt || song.album_art };
}

function readRainwave(data, search) {
  const station = data?.all_stations_info;
  if (!station) return;
  const schedule = data.sched_current;
  const sid = search?.get('sid') ?? schedule?.sid;
  const current = schedule?.sid == null || String(schedule.sid) === String(sid) ? schedule : undefined;
  const info = station[sid] ?? Object.values(station)[0];
  const song = current?.songs?.[0] ?? info;
  if (!song?.title) return;
  const album = song.albums?.[0];
  const art = album?.art ?? song.art ?? info?.art;
  const cover = typeof art === 'string' && art.startsWith('/') && !art.startsWith('//')
    ? 'https://rainwave.cc' + art + (/\.[a-z]+$/i.test(art) ? '' : '_320.jpg')
    : undefined;
  return {
    title: song.title,
    artist: [].concat(song.artists || []).map(a => a?.name || a).filter(Boolean).join(', '),
    album: album?.name ?? info?.album,
    cover,
    ...trackTiming(current?.start_actual || current?.start, song.length || current?.length),
  };
}

function readSong(data) {
  const song = data?.song;
  if (song?.title) {
    return { title: song.title, artist: song.artist, album: song.album, cover: song.artwork_src, ...trackTiming(song.started_at, song.length) };
  }
  if (typeof song !== 'string' || !song) return;
  const fromElapsed = Number.isFinite(data.elapsed) && data.elapsed >= 0 ? Date.now() / 1000 - data.elapsed : undefined;
  const [artist, title] = data.artist ? [data.artist, song] : splitArtistTitle(song);
  return {
    title, artist, album: data.album, cover: data.cover || data.artwork,
    ...trackTiming(data.start_timestamp ?? fromElapsed, data.duration),
  };
}

function readHistoryTrack(data) {
  const track = data?.results?.[0];
  if (!track?.title && !track?.metadata) return;
  const [artist, title] = splitArtistTitle(track.metadata);
  return {
    title: track.title || title, artist: track.author || artist, album: track.album, cover: track.img_url,
    ...trackTiming(track.ts, Number(track.length) / 1000),
  };
}

function readStationTrack(data) {
  const track = Array.isArray(data) ? data.find(station => station?.id === 'touhou')?.current : undefined;
  if (track?.title) {
    return { title: track.title, artist: track.artist, cover: track.coverUrl, ...trackTiming(track.startedAtMs, track.durationSec) };
  }
  const song = data?.SONGINFO;
  if (song?.TITLE) {
    const times = data?.SONGTIMES;
    const elapsed = Number(times?.PLAYED);
    const start = Number.isFinite(elapsed) && elapsed >= 0 ? Date.now() / 1000 - elapsed : undefined;
    const art = data?.MISC?.ALBUMART;
    const cover = typeof art === 'string' && art.startsWith('/') ? 'https://gensokyoradio.net' + art : art;
    return { title: song.TITLE, artist: song.ARTIST, album: song.ALBUM, cover, ...trackTiming(start, times?.DURATION) };
  }
}

function readWinampHotmix(data) {
  const title = data?.SONG || data?.TITLE;
  if (!title) return;
  return { title, artist: data?.ARTIST || data?.artist };
}

function readPlayerInfo(data) {
  // Plain-string fields only (e.g. One Long Signal's now_playing); object shapes
  // belong to the dedicated readers.
  const text = [data?.nowplaying, data?.currenttrack, data?.now_playing, data?.now]
    .find(value => typeof value === 'string' && value);
  if (!text) return;
  const [artist, track] = splitArtistTitle(text.replace(' · ', ' - '));
  return { title: track || text, artist };
}

function readCalm(data) {
  const song = data?.now_playing;
  // Calm's free tier inserts "Advert:" entries; show the latest real track.
  const real = song && !/^Advert/i.test(song.title) ? song
    : (data?.recently_played ?? []).find(item => item?.title && !/^Advert/i.test(item.title));
  if (!real?.title) return;
  const art = typeof real.album_art === 'string' && real.album_art !== '/v2/default.jpg'
    ? (real.album_art.startsWith('/') ? 'https://arts.calmradio.com' + real.album_art : real.album_art) : undefined;
  return { title: real.title, artist: real.artist, cover: art };
}

function read1fm(data) {
  const song = data?.now_playing;
  if (!song?.title) return;
  return { title: song.title, artist: song.artist };
}

function readFlatTrack(data) {
  if (!data?.title) return;
  const cover = data.cover_med || data.coverUrlM || data.coverUrlL || data.coverUrlS
    || (data.source === 'logo_fallback' ? undefined : data.cover);
  return {
    title: data.title, artist: data.artist, album: data.album, cover,
    ...trackTiming(undefined, data.duration_secs ?? data.current?.duration ?? data.duration),
  };
}

function readOther(data, search, streamUrl) {
  // Icecast status-json.xsl (most common), then Shoutcast stats, then the
  // station-specific players found during the audit, then any obvious
  // now_playing-ish field on a plain object.
  const calm = data?.now_playing?.album_art || Array.isArray(data?.recently_played);
  return readIcecast(data, search, streamUrl) || readShoutcast(data) || readSomaFM(data) || readRainwave(data, search)
    || readSong(data) || readHistoryTrack(data) || readStationTrack(data) || readWinampHotmix(data) || readPlayerInfo(data)
    || (calm ? readCalm(data) : undefined)
    || read181fm(data) || readAzuraStyle(data) || read1fm(data) || readSaveRoom(data) || readFlatTrack(data);
}

function readAzuraStyle(data) {
  const song = data?.now_playing?.song;
  if (!song) return;
  return {
    title: song.title || song.text,
    artist: song.artist,
    album: song.album,
    cover: song.art,
    ...trackTiming(data.now_playing.played_at, data.now_playing.duration),
    history: Array.isArray(data.song_history) ? data.song_history : [],
  };
}

export async function fetchNowPlaying({ url, type }, signal, streamUrl) {
  const response = await fetch(url, { credentials: 'omit', signal });
  if (!response.ok) return;
  const raw = await response.text();
  // Proxied anima sknt answers JSONP; try strict JSON first.
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    if (type === 'other') return readAnimaAmoris(raw);
    return; // some providers answer with HTML to unfamiliar user agents
  }
  if (type === 'calm') return readCalm(data);
  if (type === 'laut') {
    const started = Date.parse(data.started_at) / 1000;
    return {
      title: data.title,
      artist: data.artist?.name,
      album: data.album,
      ...trackTiming(started, data.length),
    };
  }
  if (type === 'other') return readOther(data, new URL(url, location.href).searchParams, streamUrl);
  return readAzuraStyle(data);
}
