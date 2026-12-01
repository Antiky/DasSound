import { trackList } from './radio-library.js?v=1';
import { formatElapsed } from './radio-metrics.js?v=6';
import { get } from './radio-view.js?v=5';

export function currentTrack(state) {
  if (state.liveTrack?.title) return state.liveTrack;
  const track = trackList(state.station)?.[state.index];
  if (track?.title) return track;
  const { trackTitle: title, trackArtist: artist } = state.station;
  return title ? { title, artist } : null;
}

export function setupPlaybarTrack() {
  const artwork = get('radio-artwork');
  const panel = get('radio-now-playing');
  const title = get('radio-now-playing-title');
  const artist = get('radio-now-playing-artist');
  const time = get('radio-now-playing-time');
  let failedArtwork;

  artwork.addEventListener('error', () => {
    failedArtwork = artwork.getAttribute('src');
    artwork.hidden = true;
    artwork.removeAttribute('src');
  });

  function tick(state, track = currentTrack(state)) {
    if (!track?.title) return;
    const clock = track.clock;
    const duration = clock?.duration ?? track.duration ?? state.seek?.duration ?? state.audio?.duration;
    let label = '';
    if (Number.isFinite(duration) && duration > 0) {
      const length = formatElapsed(duration);
      const elapsed = clock
        ? (state.status === '正在播放' ? Date.now() / 1000 - clock.started : undefined)
        : state.pendingSeek ?? (state.seek ? state.audio?.currentTime ?? state.position : undefined);
      label = Number.isFinite(elapsed)
        ? formatElapsed(Math.max(0, Math.min(duration, elapsed))) + ' / ' + length
        : length;
    }
    if (time.textContent !== label) time.textContent = label;
    time.hidden = !label;
  }

  function render(state) {
    const track = state ? currentTrack(state) : null;
    const source = state?.station.cover128;
    if (source !== failedArtwork) failedArtwork = undefined;
    artwork.hidden = !source || source === failedArtwork;
    if (artwork.hidden) {
      artwork.removeAttribute('src');
    } else if (artwork.getAttribute('src') !== source) {
      artwork.src = source;
    }
    const name = track?.title || '';
    const byline = [...new Set([track?.artist, track?.album].filter(Boolean))].join(' · ');
    if (title.textContent !== name) title.textContent = name;
    if (artist.textContent !== byline) artist.textContent = byline;
    title.title = name;
    artist.title = byline;
    artist.hidden = !byline;
    panel.hidden = !name;
    if (state) tick(state, track);
  }

  return { render, tick };
}
