import { stations, sources, trackList, loadTracks } from './radio-library.js?v=1';
import { setupDetails } from './radio-details.js?v=11';
import { setupDirectory } from './radio-directory.js?v=17';
import { PlaybackMetrics, formatElapsed, formatTraffic } from './radio-metrics.js?v=6';
import { setupPlaybackControls } from './radio-controls.js?v=4';
import { setupQueue } from './radio-queue.js?v=5';
import { get, icon, makeTags } from './radio-view.js?v=5';
import { readPreference, writePreference, queuePreference } from './preferences.js?v=2';
import { attachAudio, attachPlayer, claimPlayback, clearPlayback, refreshMediaSession, registerPlayback, reportPlayback } from './playback-session.js?v=5';
import { fetchNowPlaying } from './radio-now-playing.js?v=5';
import { currentTrack, setupPlaybarTrack } from './radio-playbar-track.js?v=2';
import { codecLabel, displayAudioFormat, sourceAudioFormat } from './radio-format.js?v=1';
import { setupRadioVolume } from './radio-volume.js?v=1';
import { setupMute } from './volume.js?v=2';

const player = get('radio-player');
attachPlayer(player, togglePlayback);
const toggle = get('radio-toggle');
const volumeInput = get('radio-volume');
const volumeNote = get('radio-volume-note');
const progressInput = get('radio-progress');
const seekableModes = new Set(['loop', 'playlist', 'track']);
const resumeKey = 'das.radio.playback';

let current = null;
let hlsLibrary;
let editingProgress = false;
let lastSavedPlayback;
let liveTrackPoll;
const radioVolume = setupRadioVolume(updateVolume);

function getCurrent() {
  return current;
}

const { setStationPlaying, adjacentStation } = setupDirectory(station => {
  if (current?.station === station) togglePlayback();
  else startStation(station);
});
const renderQueue = setupQueue({ getCurrent, startStation, togglePlayback, skipRadio, canSkipRadio, ensureTracks });
const details = setupDetails({ getCurrent, renderMetrics, updateLiveTrack });
const playbarTrack = setupPlaybarTrack();

function showPlayer(state) {
  editingProgress = false;
  const stationName = get('radio-details-open');
  stationName.textContent = state.station.name;
  stationName.title = state.station.name;
  get('radio-summary').textContent = state.station.description;
  playbarTrack.render(state);
  get('radio-current-tags').replaceChildren(makeTags(state.station));
  renderAudioFormat(state);
  renderQueue(state);
  player.hidden = false;
  renderMetrics();
  renderProgress(state);
  details.render();
}

function renderAudioFormat(state) {
  const format = displayAudioFormat(state.audioFormat ?? sourceAudioFormat(state.station.url, state.station));
  const output = get('radio-format');
  output.textContent = format.text;
  output.title = format.title;
}

function loadHls() {
  if (!hlsLibrary) {
    hlsLibrary = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/sound/assets/hls-light-1.7.4.js';
      script.onload = () => window.Hls ? resolve(window.Hls) : reject(new Error('HLS unavailable'));
      script.onerror = () => { script.remove(); reject(new Error('HLS script failed')); };
      document.head.append(script);
    }).catch((error) => {
      hlsLibrary = null;
      throw error;
    });
  }
  return hlsLibrary;
}

const playingStates = new Set(['正在加载曲库', '连接中', '缓冲中', '正在播放']);
const startupTimeoutMs = 60_000;
const bufferTimeoutMs = 20_000;
const warmLivePauseMs = 30_000;
const resumeIndicatorDelayMs = 200;
const warmLiveRetryMs = 2_000;

function trackKey(track) {
  return typeof track === 'string' ? track : track?.id ?? track?.url ?? track?.title ?? null;
}

function savePlayback() {
  if (!current) return;
  const { station, index, audio, pendingSeek, position, seek } = current;
  const saved = { id: station.id };
  if (seekableModes.has(station.mode)) {
    saved.position = Math.floor(pendingSeek ?? audio?.currentTime ?? position);
    if (seek) saved.seek = seek;
    if (station.mode === 'playlist') {
      saved.index = index;
      saved.track = trackKey(trackList(station)?.[index]) ?? current.savedTrack ?? null;
    }
  }
  const json = JSON.stringify(saved);
  if (json !== lastSavedPlayback && writePreference(resumeKey, saved)) lastSavedPlayback = json;
}

function createMetrics(station) {
  return new PlaybackMetrics(station.bitrate ?? 128);
}

function restorePlayback() {
  const saved = readPreference(resumeKey);
  if (!saved) return;
  const station = stations.find(item => item.id === saved.id);
  if (!station) return;
  const index = Number.isInteger(saved.index) && saved.index >= 0 && saved.index < station.trackCount ? saved.index : 0;
  const position = Number.isFinite(saved.position) ? Math.max(0, saved.position) : 0;
  const range = saved.seek;
  const seek = seekableModes.has(station.mode)
    && Number.isFinite(range?.start) && Number.isFinite(range.end) && Number.isFinite(range.duration)
    && range.start >= 0 && range.end > range.start && range.duration >= range.end ? range : null;
  current = { station, index, position, seek, savedTrack: saved.track, audio: null, metrics: createMetrics(station), pendingSeek: null };
  showPlayer(current);
  status(current, '已暂停');
}

async function ensureTracks(state) {
  const tracks = await loadTracks(state.station);
  if (current !== state || !tracks?.length) return;
  if (state.savedTrack != null) {
    const index = tracks.findIndex(track => trackKey(track) === state.savedTrack);
    if (index < 0) {
      Object.assign(state, { position: 0, pendingSeek: null, seek: null });
    } else {
      state.index = index;
    }
    state.savedTrack = null;
    renderProgress(state);
  }
  renderQueue(state);
  playbarTrack.render(state);
  return tracks;
}

function stationWebsite(station) {
  const source = sources[station.source];
  for (const url of [station.origin, source.url]) {
    try {
      const { protocol, hostname } = new URL(url);
      if (protocol === 'https:' || protocol === 'http:') return hostname.replace(/^www\./, '');
    } catch {}
  }
  return source.name;
}

function reportRadio(state) {
  const track = currentTrack(state);
  const title = state.station.name;
  const website = state.website ??= stationWebsite(state.station);
  const duration = seekableModes.has(state.station.mode) ? state.audio?.duration || state.seek?.duration : undefined;
  const elapsed = state.pendingSeek ?? state.audio?.currentTime ?? state.position;
  reportPlayback('radio', {
    title,
    artist: website,
    album: track?.title && track.title !== title ? track.title : sources[state.station.source].name,
    pageTitle: title + ' · ' + website,
    artwork: state.station.cover128 || '/sound/assets/favicon.png',
    active: state.resuming || playingStates.has(state.status),
    playing: state.status === '正在播放' && !state.resuming && Boolean(state.audio && !state.audio.paused),
    canSkip: canSkipRadio(state.station),
    canSeek: Boolean(state.seek),
    position: Number.isFinite(duration) && duration > 0 ? { duration, elapsed } : undefined,
  });
}

async function updateLiveTrack(state, { whilePaused = false } = {}) {
  if (current !== state || !state.station.nowPlaying || state.trackRequest) return;
  if (whilePaused ? playingStates.has(state.status) || state.liveTrack : !playingStates.has(state.status)) return;
  const controller = new AbortController();
  state.trackRequest = controller;
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const track = await fetchNowPlaying(state.station.nowPlaying, controller.signal, state.station.fallback ?? state.station.url);
    if (current === state && track && !controller.signal.aborted) {
      state.liveTrack = track;
      playbarTrack.render(state);
      reportRadio(state);
      details.renderTrackInfo();
    }
  } catch {
    // Stream playback is independent of the station's track endpoint.
  } finally {
    clearTimeout(timer);
    state.trackRequest = null;
  }
}

function seekWindow(audio, position = audio.currentTime) {
  if (!Number.isFinite(audio.duration) || audio.duration <= 0) return null;
  // Some browsers expose a buffered range before they populate seekable.
  for (const ranges of [audio.seekable, audio.buffered]) {
    let nearest = null;
    let distance = Infinity;
    for (let i = 0; i < ranges.length; i += 1) {
      const start = ranges.start(i);
      const end = Math.min(audio.duration, ranges.end(i));
      if (end <= start) continue;
      const range = { start, end, duration: audio.duration };
      if (position >= start && position <= end) return range;
      const gap = Math.min(Math.abs(position - start), Math.abs(position - end));
      if (gap < distance) {
        nearest = range;
        distance = gap;
      }
    }
    if (nearest) return nearest;
  }
  return null;
}

function displayProgress(position, range) {
  progressInput.value = position;
  progressInput.style.setProperty('--fill', (100 * (position - range.start) / (range.end - range.start)) + '%');
  const elapsed = formatElapsed(position);
  const duration = formatElapsed(range.duration);
  get('radio-position').textContent = elapsed;
  get('radio-duration').textContent = duration;
  progressInput.setAttribute('aria-valuetext', elapsed + ' / ' + duration);
}

function renderProgress(state) {
  const range = seekableModes.has(state.station.mode) ? state.seek : null;
  get('radio-seek').hidden = !range;
  if (!range || editingProgress) return;
  const position = state.pendingSeek ?? state.audio?.currentTime ?? state.position;
  progressInput.min = range.start;
  progressInput.max = range.end;
  displayProgress(Math.max(range.start, Math.min(range.end, Math.floor(position))), range);
}

function seekTo(state, position) {
  if (!Number.isFinite(position)) return;
  const available = state.audio ? seekWindow(state.audio, position) : null;
  const range = available ?? state.seek;
  if (!range) return;
  const target = Math.max(range.start, Math.min(range.end, position));
  if (available) {
    state.seek = available;
    state.metrics.beforeSeek(target);
    state.audio.currentTime = target;
    state.pendingSeek = null;
  } else if (state.audio) {
    state.pendingSeek = target;
  } else {
    state.pendingSeek = null;
  }
  state.position = target;
  savePlayback();
  reportRadio(state);
}

progressInput.addEventListener('input', () => {
  if (!current?.seek) return;
  editingProgress = true;
  displayProgress(progressInput.valueAsNumber, current.seek);
});
progressInput.addEventListener('change', () => {
  editingProgress = false;
  if (!current?.seek) return;
  seekTo(current, progressInput.valueAsNumber);
  renderProgress(current);
});
progressInput.addEventListener('pointercancel', () => {
  editingProgress = false;
  if (current) renderProgress(current);
});

function renderMetrics() {
  if (!current) return;
  const sample = current.metrics.sample();
  get('radio-elapsed').textContent = formatElapsed(sample.seconds);
  get('radio-rate-label').textContent = sample.speedApproximate ? '串流网速约' : '串流网速';
  get('radio-bytes-label').textContent = sample.bytesApproximate ? '累计流量约' : '累计流量';
  get('radio-rate').textContent = Math.round(sample.speed) + ' kb/s';
  get('radio-bytes').textContent = formatTraffic(sample.bytes);
  playbarTrack.tick(current);
  details.updateMetrics(sample);
  reportRadio(current);
}

setInterval(renderMetrics, 1000);
function status(state, label) {
  if (state.status !== label) {
    if (label === '正在播放' && state.station.nowPlaying) {
      clearInterval(liveTrackPoll);
      liveTrackPoll = setInterval(() => void updateLiveTrack(state), 30_000);
      if (!state.liveTrack || state.status === '已暂停') queueMicrotask(() => void updateLiveTrack(state));
    } else if (label === '连接中' && !state.liveTrack && state.station.nowPlaying) {
      queueMicrotask(() => void updateLiveTrack(state));
    } else if (!playingStates.has(label)) {
      clearInterval(liveTrackPoll);
      state.trackRequest?.abort();
    }
  }
  state.status = label;
  playbarTrack.tick(state);
  const playing = state.resuming || playingStates.has(label);
  const action = playing ? 'pause' : 'play';
  get('radio-status').textContent = label;
  toggle.replaceChildren(icon('player-' + action));
  toggle.setAttribute('aria-label', playing ? '暂停电台' : '播放电台');
  setStationPlaying(state.station.id, playing);
  reportRadio(state);
}

function clearPlaybackTimers(state) {
  clearTimeout(state.timeout);
  clearTimeout(state.resumeIndicator);
}

function release(state) {
  clearPlaybackTimers(state);
  state.resuming = false;
  const audio = state.audio;
  state.audio = null;
  state.metrics?.detach();
  state.hls?.destroy();
  state.hls = null;
  if (audio) {
    audio.pause();
    radioVolume.release(audio);
    audio.removeAttribute('src');
    audio.load();
    audio.remove();
  }
}

function closePlayer() {
  if (!current) return;
  const state = current;
  current = null;
  clearInterval(liveTrackPoll);
  state.trackRequest?.abort();
  release(state);
  setStationPlaying(state.station.id, false);
  writePreference(resumeKey, null);
  lastSavedPlayback = undefined;
  player.hidden = true;
  playbarTrack.render(null);
  for (const id of ['radio-details', 'radio-queue-dialog']) {
    const dialog = get(id);
    if (dialog.open) dialog.close();
  }
  clearPlayback('radio');
  document.querySelector('.module-nav [aria-current="page"]')?.focus({ preventScroll: true });
}

function suspend(state, label) {
  if (state.audio && seekableModes.has(state.station.mode)) {
    state.seek = seekWindow(state.audio) ?? state.seek;
    state.position = state.pendingSeek ?? state.audio.currentTime;
  }
  release(state);
  status(state, label);
  savePlayback();
  renderMetrics();
  renderProgress(state);
}

function pausePlayback(state) {
  if (!state.hasPlayed) {
    suspend(state, '已暂停');
    return;
  }
  clearPlaybackTimers(state);
  state.resuming = false;
  state.audio.pause();
  state.metrics.wait();
  status(state, '已暂停');
  savePlayback();
  renderMetrics();
  renderProgress(state);
  // Bound how long a paused live station holds its connection and forward buffer.
  if (!seekableModes.has(state.station.mode)) {
    state.timeout = setTimeout(() => suspend(state, '已暂停'), warmLivePauseMs);
  }
}

function resumePlayback(state) {
  claimPlayback('radio');
  radioVolume.prepare();
  updateVolume();
  const { audio } = state;
  if (audio.ended && !seekableModes.has(state.station.mode)) {
    startStation(state.station, state);
    return;
  }
  clearPlaybackTimers(state);
  state.resuming = true;
  const ready = audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA && !audio.seeking;
  status(state, ready ? '正在播放' : '已暂停');
  const timeout = seekableModes.has(state.station.mode) ? bufferTimeoutMs : warmLiveRetryMs;
  state.resumeIndicator = setTimeout(() => waitForAudio(state, '缓冲中', timeout), resumeIndicatorDelayMs);
  requestPlayback(state, audio);
}

function waitForAudio(state, label, timeout = startupTimeoutMs) {
  clearPlaybackTimers(state);
  state.metrics?.wait();
  status(state, label);
  state.timeout = setTimeout(() => unavailable(state, '连接超时，可重试或打开来源'), timeout);
}

function blockedHttpAddress(source) {
  if (!source || window.location.protocol !== 'https:') return false;
  try {
    const { protocol, hostname } = new URL(source, window.location.href);
    const ipLiteral = /^\d+\.\d+\.\d+\.\d+$/.test(hostname) || hostname.startsWith('[');
    return protocol === 'http:' && ipLiteral && hostname !== '[::1]' && !hostname.startsWith('127.');
  } catch {
    return false;
  }
}

function unavailable(state, label) {
  const { station, index } = state;
  if (state.resuming && !seekableModes.has(station.mode)) {
    startStation(station, state);
  } else if (state.status === '已暂停') {
    suspend(state, '已暂停');
  } else if (station.mode === 'hls' && !state.useNative && !state.useFallback
      && state.audio?.canPlayType('application/vnd.apple.mpegurl')) {
    startStation(station, { index, useNative: true });
  } else if (station.fallback && !state.useFallback) {
    startStation(station, { index, useFallback: true });
  } else {
    suspend(state, label);
  }
}

async function playHls(state, audio) {
  const Hls = await loadHls();
  if (current !== state || state.audio !== audio) return;
  if (!Hls.isSupported()) throw new Error('HLS playback unavailable');
  const hls = new Hls({ maxBufferLength: 20, maxMaxBufferLength: 20, startLevel: state.station.id === 'work-relax' ? 1 : -1 });
  state.hls = hls;
  audio.preload = 'auto';
  state.metrics.useSegmentBytes();
  let level;
  let decodedCodec;
  let decodedHasVideo = false;
  const sourceFormat = state.audioFormat;
  function updateFormat() {
    if (current !== state || state.audio !== audio) return;
    const codec = codecLabel(level?.audioCodec) || decodedCodec || sourceFormat.codec;
    const audioOnly = (decodedCodec || level?.audioCodec) && !decodedHasVideo
      && !level?.videoCodec && !level?.width && !level?.height;
    const bitrate = audioOnly && level ? (level.averageBitrate || level.bitrate || 0) / 1000 : 0;
    state.audioFormat = { codec, bitrate: bitrate || sourceFormat.bitrate };
    renderAudioFormat(state);
  }
  hls.on(Hls.Events.LEVEL_SWITCHED, (_event, detail) => {
    level = hls.levels[detail.level];
    updateFormat();
  });
  hls.on(Hls.Events.BUFFER_CODECS, (_event, tracks) => {
    decodedCodec = codecLabel(tracks.audio?.codec) || decodedCodec;
    decodedHasVideo ||= Boolean(tracks.video || tracks.audiovideo);
    updateFormat();
  });
  hls.on(Hls.Events.FRAG_LOADED, (_event, detail) => {
    if (current === state && state.audio === audio) {
      const loaded = detail.part?.stats?.loaded ?? detail.frag?.stats?.loaded;
      state.metrics.received(loaded || detail.payload?.byteLength);
    }
  });
  hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
    if (current === state && state.audio === audio) {
      if (data?.levels?.length === 1) {
        [level] = data.levels;
        updateFormat();
      }
      waitForAudio(state, '连接中');
      requestPlayback(state, audio);
    }
  });
  hls.on(Hls.Events.ERROR, (_event, detail) => {
    if (detail.fatal && current === state && state.audio === audio) unavailable(state, '音源暂不可用，可打开来源');
  });
  hls.loadSource(state.station.url);
  hls.attachMedia(audio);
}

function requestPlayback(state, audio) {
  audio.play().catch((error) => {
    if (current === state && state.audio === audio && (state.resuming || state.status !== '已暂停')
        && error.name === 'NotAllowedError') {
      suspend(state, '未能播放，点击重试');
    }
  });
}

function startStation(station, { index = 0, position = 0, seek = null, savedTrack, failedTracks = 0, useFallback = false, useNative = false } = {}) {
  claimPlayback('radio');
  const broadcast = station.mode === 'live' || station.mode === 'hls';
  if (!useFallback && broadcast && blockedHttpAddress(station.url) && station.fallback) useFallback = true;
  const canUseGain = radioVolume.prepare();
  const metrics = current?.station === station && current.metrics
    ? current.metrics
    : createMetrics(station);
  if (current) suspend(current, '已暂停');
  const tracks = station.mode === 'playlist' ? trackList(station) : null;
  if (station.mode === 'playlist' && !tracks) {
    const state = { station, index, position, seek, savedTrack, metrics, audio: null };
    current = state;
    showPlayer(state);
    status(state, '正在加载曲库');
    void ensureTracks(state).then(() => {
      if (current === state && state.status === '正在加载曲库') startStation(station, state);
    }).catch(() => {
      if (current === state && state.status === '正在加载曲库') status(state, '曲库暂不可用，点击重试');
    });
    return;
  }
  if (tracks && savedTrack != null) {
    const restored = tracks.findIndex(track => trackKey(track) === savedTrack);
    if (restored >= 0) index = restored;
    else { position = 0; seek = null; }
  }
  const audio = attachAudio(document.createElement('audio'));
  const state = { station, index, position, seek, audio, metrics, useFallback, useNative, pendingSeek: position > 0 ? position : null };
  const track = tracks?.[index];
  const url = tracks
    ? (track.url ?? 'https://media.flowtunes.app/track-audio-v3/mds/' + encodeURIComponent(track) + '.m4a')
    : (useFallback ? station.fallback : station.url);
  state.audioFormat = sourceAudioFormat(url, useFallback ? undefined : tracks ? track : station);
  const nativeHls = audio.canPlayType('application/vnd.apple.mpegurl');
  const useHls = station.mode === 'hls' && !useFallback && !useNative && (window.MediaSource || window.ManagedMediaSource || !nativeHls);
  state.allowGain = canUseGain;
  state.tryCors = canUseGain && !useHls;
  if (state.tryCors) audio.crossOrigin = 'anonymous';
  current = state;
  metrics.attach(audio, position);
  audio.preload = 'auto';
  audio.loop = station.mode === 'loop';
  updateVolume();

  showPlayer(state);
  savePlayback();
  if (broadcast && blockedHttpAddress(url)) {
    suspend(state, '音源仅支持 HTTP，无法在此播放，可打开来源');
    return;
  }
  waitForAudio(state, '连接中');

  const isCurrent = () => current === state && state.audio === audio;
  audio.addEventListener('loadedmetadata', () => {
    if (!isCurrent()) return;
    state.tryCors = false;
    updateVolume();
  });
  if (seekableModes.has(station.mode)) {
    const syncProgress = (event) => {
      if (!isCurrent()) return;
      const couldSeek = Boolean(state.seek);
      const range = seekWindow(audio, state.pendingSeek ?? audio.currentTime);
      if (range && !editingProgress) {
        state.seek = range;
        if (state.pendingSeek !== null && (state.pendingSeek <= range.end || range.end >= range.duration - .25)) {
          seekTo(state, state.pendingSeek);
        }
      } else if (!range && !editingProgress && state.pendingSeek === null) {
        state.seek = null;
      }
      renderProgress(state);
      if (Boolean(state.seek) !== couldSeek || ['loadedmetadata', 'durationchange', 'seeked'].includes(event.type)) {
        reportRadio(state);
      }
    };
    for (const event of ['loadedmetadata', 'durationchange', 'progress', 'timeupdate', 'seeked']) {
      audio.addEventListener(event, syncProgress);
    }
  }
  audio.addEventListener('playing', () => {
    if (!isCurrent() || audio.paused) return;
    const firstPlay = !state.hasPlayed;
    clearPlaybackTimers(state);
    state.resuming = false;
    state.hasPlayed = true;
    updateVolume();
    metrics.play();
    status(state, '正在播放');
    if (firstPlay) refreshMediaSession();
  });
  audio.addEventListener('waiting', () => {
    if (isCurrent() && !state.resuming && state.status === '正在播放') waitForAudio(state, '缓冲中', bufferTimeoutMs);
  });
  audio.addEventListener('pause', () => {
    if (isCurrent() && audio.paused && !audio.ended && (state.resuming || state.status !== '已暂停')) pausePlayback(state);
  });
  audio.addEventListener('error', () => {
    if (!isCurrent()) return;
    if (state.status === '已暂停' && !state.resuming) {
      suspend(state, '已暂停');
      return;
    }
    if (state.tryCors) {
      state.tryCors = false;
      state.allowGain = false;
      audio.removeAttribute('crossorigin');
      audio.load();
      waitForAudio(state, '连接中');
      updateVolume();
      requestPlayback(state, audio);
      return;
    }
    if (tracks && failedTracks < 2) startStation(station, { index: (index + 1) % tracks.length, failedTracks: failedTracks + 1 });
    else unavailable(state, '音源暂不可用，可打开来源');
  });
  if (tracks) {
    audio.addEventListener('ended', () => {
      if (isCurrent() && state.status !== '已暂停') startStation(station, { index: (index + 1) % tracks.length });
    });
  } else if (station.mode === 'track') {
    audio.addEventListener('ended', () => {
      if (!isCurrent()) return;
      suspend(state, '已播完');
      state.position = 0;
      state.pendingSeek = null;
      savePlayback();
      renderProgress(state);
    });
  } else if (!seekableModes.has(station.mode)) {
    audio.addEventListener('ended', () => {
      if (isCurrent() && state.resuming) startStation(station, state);
    });
  }

  if (useHls) {
    if (nativeHls) waitForAudio(state, '连接中', 5500);
    playHls(state, audio).catch(() => {
      if (!isCurrent()) return;
      if (nativeHls && !state.hls) startStation(station, { useNative: true });
      else unavailable(state, '音源暂不可用，可打开来源');
    });
  } else {
    if (station.mode === 'hls' && !useFallback) state.useNative = true;
    audio.src = url;
    requestPlayback(state, audio);
  }
}

function togglePlayback() {
  if (!current) return;
  if (current.status === '正在加载曲库') {
    status(current, '已暂停');
  } else if (!current.audio) {
    startStation(current.station, current);
  } else if (current.resuming) {
    pausePlayback(current);
  } else if (current.status === '已暂停') {
    resumePlayback(current);
  } else {
    pausePlayback(current);
  }
}

function skipTrack(direction) {
  const count = current?.station.trackCount;
  if (!(count > 1)) return false;
  startStation(current.station, { index: (current.index + direction + count) % count });
  return true;
}

function canSkipRadio(station) {
  return station.mode === 'playlist' ? station.trackCount > 1 : stations.length > 1;
}

function skipRadio(direction) {
  if (!current) return false;
  if (current.station.mode === 'playlist') return skipTrack(direction);
  const station = adjacentStation(current.station.id, direction);
  if (!station) return false;
  startStation(station);
  return true;
}

function seekBy(seconds) {
  if (!current?.seek) return false;
  const position = current.pendingSeek ?? current.audio?.currentTime ?? current.position;
  seekTo(current, position + seconds);
  renderProgress(current);
  return true;
}

toggle.addEventListener('click', togglePlayback);
get('radio-close').addEventListener('click', closePlayer);
get('radio-seek-back').addEventListener('click', () => seekBy(-10));
get('radio-seek-forward').addEventListener('click', () => seekBy(10));
const mute = setupMute(get('radio-mute'), 'das.radio.muted', updateVolume);
setupPlaybackControls({ getCurrent, togglePlayback, skipRadio, seekBy, volumeInput, toggleMute: mute.toggle });
function updateVolume() {
  const value = Number(volumeInput.value);
  volumeInput.style.setProperty('--fill', value + '%');
  const state = current;
  const available = !state?.audio || radioVolume.apply(state.audio, state.allowGain, value / 100, mute.muted);
  const useDeviceVolume = !available && (!state.allowGain || state.hasPlayed);
  volumeInput.disabled = volumeInput.hidden = useDeviceVolume;
  volumeNote.hidden = !useDeviceVolume;
}

const storedVolume = readPreference('das.radio.volume', 70);
if (Number.isFinite(storedVolume)) volumeInput.value = storedVolume;
updateVolume();
volumeInput.addEventListener('input', () => {
  if (current?.audio && current.allowGain) radioVolume.prepare();
  if (volumeInput.valueAsNumber > 0) mute.set(false);
  updateVolume();
  queuePreference('das.radio.volume', volumeInput.valueAsNumber);
});
registerPlayback('radio', {
  play() {
    if (current && !current.resuming && !playingStates.has(current.status)) togglePlayback();
  },
  pause() {
    if (current?.status === '正在加载曲库') status(current, '已暂停');
    else if (current?.audio && (current.resuming || playingStates.has(current.status))) pausePlayback(current);
  },
  skip: skipRadio,
  seekBy,
  seekTo(position) {
    if (current && Number.isFinite(position)) {
      seekTo(current, position);
      renderProgress(current);
    }
  },
});
let activated = false;
export function onRoute() {
  if (activated) return;
  activated = true;
  restorePlayback();
}
setInterval(() => {
  if (current?.audio) savePlayback();
}, 5000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) savePlayback();
  else if (current?.allowGain && current.audio && !current.audio.paused) radioVolume.prepare();
});
window.addEventListener('pagehide', () => {
  if (current?.audio) suspend(current, '已暂停');
});
