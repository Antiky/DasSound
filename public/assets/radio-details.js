import { sources, sceneLabels, radioGenres, loadProfile, trackList } from './radio-library.js?v=1';
import { stationRegion } from './radio-regions.js?v=3';
import { formatElapsed } from './radio-metrics.js?v=6';
import { get, textElement } from './radio-view.js?v=5';

export function setupDetails({ getCurrent, renderMetrics, updateLiveTrack }) {
  const detailDialog = get('radio-details');

  function setImage(element, value) {
    const localCover = /^\/sound\/assets\/cover-originals\/[0-9a-f]{16}\.png$/;
    const url = typeof value === 'string' && (value.startsWith('https://') || localCover.test(value)) ? value : '';
    if (url === (element.getAttribute('src') ?? '')) return;
    element.hidden = !url;
    if (url) element.src = url;
    else element.removeAttribute('src');
  }

  for (const id of ['details-cover', 'track-cover']) {
    const element = get(id);
    element.addEventListener('error', () => {
      element.hidden = true;
      if (id === 'details-cover') get('cover-note').hidden = false;
    });
  }

  let trackClock;
  function renderTrack(title, artist = '', cover = '', clock) {
    get('details-track').hidden = !title;
    get('track-title').textContent = title || '';
    get('track-artist').textContent = artist || '';
    setImage(get('track-cover'), cover);
    trackClock = clock;
    renderTrackClock();
  }

  function renderTrackClock() {
    const clock = trackClock;
    const elapsed = clock ? Math.max(0, Math.min(clock.duration, Math.floor(Date.now() / 1000 - clock.started))) : 0;
    const state = getCurrent();
    const duration = state?.seek?.duration ?? state?.audio?.duration;
    const position = state?.pendingSeek ?? state?.audio?.currentTime ?? state?.position;
    const progress = Number.isFinite(duration) && Number.isFinite(position)
      ? formatElapsed(position) + ' / ' + formatElapsed(duration) : '';
    get('track-time').textContent = clock ? '上游进度 ' + formatElapsed(elapsed) + ' / ' + formatElapsed(clock.duration) : progress;
  }

  function renderHistory(items = []) {
    const rows = items.slice(0, 5).map(({ song }) => song?.text || [song?.artist, song?.title].filter(Boolean).join(' · ')).filter(Boolean);
    get('recent-tracks').hidden = rows.length === 0;
    get('recent-track-list').replaceChildren(...rows.map((line) => textElement('li', '', line)));
  }

  let profileVersion = 0;

  function renderTrackInfo() {
    const state = getCurrent();
    if (!detailDialog.open || !state?.liveTrack) return;
    const { title, artist, album, cover, clock, history } = state.liveTrack;
    renderTrack(title, [artist, album].filter(Boolean).join(' · '), cover, clock);
    renderHistory(history);
  }

  async function renderDetails() {
    const state = getCurrent();
    const version = ++profileVersion;
    const { station, index } = state;
    const source = sources[station.source];
    get('details-name').textContent = station.name;
    const description = get('details-description');
    const origin = get('radio-origin');
    description.textContent = station.description;
    origin.href = sources[station.source].url;
    setImage(get('details-cover'), station.cover);
    get('cover-note').hidden = !get('details-cover').hidden;

    const region = stationRegion(station).name;
    const facts = [
      ['来源', source.name],
      ['适用场景', sceneLabels[station.scene]],
      ['曲风', (station.genres ?? [station.genre]).map(genre => radioGenres[genre]).join(' + ')],
      ['国家 / 地区', region],
      ['播放类型', {live: '直播音频', hls: 'HLS 直播', loop: '循环音轨', track: '单首音轨', playlist: '连续曲库'}[state.useFallback ? 'live' : station.mode]],
    ];
    if (station.bitrate) facts.push(['参考音频码率', station.bitrate + ' kb/s']);
    const tracks = trackList(station);
    if (station.trackCount) facts.push(['曲库', station.trackCount + ' 首']);
    function showFacts() {
      get('station-facts').replaceChildren(...facts.map(([name, value, link]) => {
        const fact = document.createElement('div');
        const description = textElement('dd', '', value);
        if (link?.startsWith('https://')) {
          const source = textElement('a', '', value);
          source.href = link;
          source.target = '_blank';
          source.rel = 'noopener noreferrer';
          description.replaceChildren(source);
        }
        fact.append(textElement('dt', '', name), description);
        return fact;
      }));
    }
    showFacts();
    const selectedTrack = tracks?.[index];
    const position = tracks ? '曲库第 ' + (index + 1) + ' 首' : '';
    renderTrack(
      selectedTrack?.title || position || station.trackTitle || '',
      selectedTrack?.title ? [position, selectedTrack.description].filter(Boolean).join(' · ') : station.trackArtist,
      selectedTrack?.cover,
    );
    renderHistory();
    renderTrackInfo();
    void updateLiveTrack(state, { whilePaused: true });
    try {
      const profile = await loadProfile(station);
      if (getCurrent() !== state || !detailDialog.open || version !== profileVersion) return;
      description.textContent = profile.details || station.description;
      origin.href = profile.origin ?? sources[station.source].url;
      for (const [name, value] of [
        ['复测连通性', profile.retestAvailability], ['电台所在地', profile.country === region ? '' : profile.country],
      ]) {
        if (value) facts.push([name, value]);
      }
      if (profile.coverCredit) facts.push(['配图来源', profile.coverCredit, profile.coverSource]);
      showFacts();
    } catch {
      // Basic station information remains available.
    }
  }

  function openDetails() {
    if (!getCurrent() || detailDialog.open) return;
    detailDialog.showModal();
    void renderDetails();
    renderMetrics();
  }

  get('radio-info').addEventListener('click', openDetails);
  get('radio-details-open').addEventListener('click', openDetails);
  get('close-details').addEventListener('click', () => detailDialog.close());
  detailDialog.addEventListener('close', () => {
    profileVersion += 1;
  });

  function updateMetrics(sample) {
    if (!detailDialog.open) return;
    renderTrackClock();
    get('details-traffic').textContent = sample.speedApproximate || sample.bytesApproximate
      ? '标有「约」的统计按缓冲、播放进度和参考码率估算。'
      : '流量统计已接收的音频分片，网速按最近约 5 秒计算。';
  }

  return {
    render() {
      if (detailDialog.open) void renderDetails();
    },
    renderTrackInfo,
    updateMetrics,
  };
}
