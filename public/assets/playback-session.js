const controllers = new Map();
const states = new Map();
const session = navigator.mediaSession;
const ownerKey = 'das.playback-owner';
const dockControls = 'a, button, input, select, textarea, label, summary, [contenteditable], [role="button"], .dock-volume, .radio-seek';
const sender = crypto.randomUUID?.() ?? String(Math.random());
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(ownerKey) : null;
let lastClaim;
let pausedBySession = [];
let focused = '';
let lastPosition;
let registeredCapabilities;
let pageTitle = document.title;

function activeNames() {
  return [...states].filter(([, state]) => state.active).map(([name]) => name);
}

function preferredPlayer(active = activeNames()) {
  return active.includes('radio') ? 'radio'
    : active[0] ?? (states.get(focused)?.title ? focused : [...states].find(([, state]) => state.title)?.[0]);
}

function pauseOthers(claim) {
  if (!claim || claim.sender === sender || claim.id === lastClaim?.id) return;
  if (lastClaim && (claim.time < lastClaim.time || (claim.time === lastClaim.time && claim.id < lastClaim.id))) return;
  lastClaim = claim;
  pausedBySession = [];
  for (const name of activeNames()) controllers.get(name)?.pause();
}

channel?.addEventListener('message', event => pauseOthers(event.data));
window.addEventListener('storage', event => {
  if (event.key === ownerKey && event.newValue) {
    try { pauseOthers(JSON.parse(event.newValue)); } catch {}
  }
});

export function claimPlayback(name) {
  if (!activeNames().includes(name)) {
    const claim = { sender, time: Date.now(), id: sender + ':' + performance.now() };
    lastClaim = claim;
    channel?.postMessage(claim);
    try { localStorage.setItem(ownerKey, JSON.stringify(claim)); } catch {}
  }
  focused = name;
  if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
    try { navigator.audioSession.type = 'playback'; } catch {}
  }
}

export function registerPlayback(name, actions) {
  controllers.set(name, actions);
}

function updateMediaSession() {
  const active = activeNames();
  const preferred = preferredPlayer(active);
  const state = states.get(preferred);
  const title = state?.pageTitle ?? pageTitle;
  if (document.title !== title) document.title = title;
  if (!session) return;
  if (!state?.title) {
    session.metadata = null;
    seekActions(false, false);
    if (lastPosition) {
      try { session.setPositionState(); } catch {}
      lastPosition = false;
    }
    if (session.playbackState !== 'none') session.playbackState = 'none';
    return;
  }
  let artwork = [];
  try {
    const src = new URL(state.artwork, location.href);
    if (state.artwork && ['https:', 'http:'].includes(src.protocol)) artwork = [{ src: src.href }];
  } catch {}
  if (typeof MediaMetadata === 'function') {
    const previous = session.metadata;
    if (previous?.title !== state.title || previous.artist !== (state.artist ?? '') ||
        previous.album !== (state.album ?? '') || previous.artwork[0]?.src !== artwork[0]?.src) {
      session.metadata = new MediaMetadata({ title: state.title, artist: state.artist, album: state.album, artwork });
    }
  }
  seekActions(preferred === 'radio' && state.canSeek, preferred === 'radio' && state.canSkip);
  const position = state.position;
  if (position?.duration > 0 && Number.isFinite(position.duration) && Number.isFinite(position.elapsed)) {
    const elapsed = Math.max(0, Math.min(position.duration, position.elapsed));
    try {
      session.setPositionState({ duration: position.duration, position: elapsed, playbackRate: 1 });
      lastPosition = true;
    } catch {}
  } else if (lastPosition) {
    try { session.setPositionState(); } catch {}
    lastPosition = false;
  }
  const playing = active.some(name => states.get(name).playing !== false);
  const playbackState = playing ? 'playing' : 'paused';
  if (session.playbackState !== playbackState) session.playbackState = playbackState;
}

export function refreshMediaSession() {
  registeredCapabilities = undefined;
  updateMediaSession();
}

export function setPlaybackPageTitle(title) {
  pageTitle = title;
  updateMediaSession();
}

export function reportPlayback(name, state) {
  states.set(name, state);
  if (!focused && state.title) focused = name;
  updateMediaSession();
}

export function clearPlayback(name) {
  states.delete(name);
  pausedBySession = pausedBySession.filter(item => item !== name);
  if (focused === name) {
    focused = activeNames()[0] ?? [...states].find(([, state]) => state.title)?.[0] ?? '';
  }
  updateMediaSession();
}

function action(name, handler) {
  try { session?.setActionHandler(name, handler); } catch {}
}

function seekActions(seekable, canSkip) {
  const capabilities = Number(Boolean(seekable)) + 2 * Number(Boolean(canSkip));
  if (registeredCapabilities === capabilities) return;
  registeredCapabilities = capabilities;
  action('previoustrack', canSkip ? () => controllers.get('radio')?.skip(-1) : null);
  action('nexttrack', canSkip ? () => controllers.get('radio')?.skip(1) : null);
  action('seekbackward', seekable ? event => controllers.get('radio')?.seekBy(-(event.seekOffset ?? 10)) : null);
  action('seekforward', seekable ? event => controllers.get('radio')?.seekBy(event.seekOffset ?? 10) : null);
  action('seekto', seekable ? event => controllers.get('radio')?.seekTo(event.seekTime) : null);
}

function playSession() {
  const names = pausedBySession.length ? pausedBySession : [preferredPlayer()];
  pausedBySession = [];
  for (const name of names) controllers.get(name)?.play();
}
function pauseSession() {
  const active = activeNames();
  if (!active.length) return;
  pausedBySession = active;
  for (const name of active) controllers.get(name)?.pause();
}
action('play', playSession);
action('pause', pauseSession);
action('stop', pauseSession);

// An embedded browser may deliver a keyboard event even without Media Session.
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const name = preferredPlayer();
  const state = states.get(name);
  const control = controllers.get(name);
  if (!state || !control) return;
  switch (event.key) {
    case 'MediaTrackPrevious':
    case 'MediaTrackNext':
      if (!state.canSkip || !control.skip) return;
      control.skip(event.key === 'MediaTrackPrevious' ? -1 : 1);
      break;
    case 'MediaRewind':
    case 'MediaFastForward':
      if (!state.canSeek || !control.seekBy) return;
      control.seekBy(event.key === 'MediaRewind' ? -10 : 10);
      break;
    case 'MediaPlayPause':
      if (activeNames().length) pauseSession();
      else playSession();
      break;
    case 'MediaPlay':
      playSession();
      break;
    case 'MediaPause':
    case 'MediaStop':
      pauseSession();
      break;
    default:
      return;
  }
  event.preventDefault();
});

window.addEventListener('pageshow', refreshMediaSession);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshMediaSession();
});

const dock = document.createElement('aside');
dock.id = 'playback-dock';
dock.setAttribute('aria-label', '常驻播放器');
dock.hidden = true;
document.body.append(dock);
const media = document.createElement('div');
media.className = 'playback-media';
document.body.append(media);

const resize = new ResizeObserver(() => updateDock());
resize.observe(dock);
function updateDock() {
  const show = [...dock.children].some(element => !element.hidden);
  dock.hidden = !show;
  document.body.style.setProperty('--dock-height', show ? dock.getBoundingClientRect().height + 'px' : '0px');
}

export function attachPlayer(element, togglePlayback) {
  if (element.id === 'radio-player') dock.prepend(element);
  else dock.append(element);
  element.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || event.composedPath().some(node => node instanceof Element && node.matches(dockControls))
      || window.getSelection()?.toString()) return;
    togglePlayback();
  });
  new MutationObserver(updateDock).observe(element, { attributes: true, attributeFilter: ['hidden'] });
  updateDock();
}

export function attachAudio(element) {
  media.append(element);
  return element;
}
