import { SoundEngine } from './engine.js?v=4';
import { createVisualizer } from './visualizer.js?v=4';
import { readPreference, writePreference, queuePreference } from './preferences.js?v=2';
import { attachAudio, attachPlayer, claimPlayback, clearPlayback, registerPlayback, reportPlayback } from './playback-session.js?v=5';
import { setupMute } from './volume.js?v=2';

const tracks = [
  { id: 'rain', name: '雨声', icon: 'cloud-rain' },
  { id: 'thunder', name: '雷声', icon: 'bolt' },
  { id: 'waves', name: '海浪', icon: 'ripple' },
  { id: 'wind', name: '风声', icon: 'wind' },
  { id: 'fire', name: '篝火', icon: 'flame' },
  { id: 'birds', name: '鸟鸣', icon: 'feather' },
  { id: 'crickets', name: '虫鸣', icon: 'leaf' },
  { id: 'coffee', name: '咖啡厅', icon: 'coffee' },
  { id: 'bowl', name: '颂钵', icon: 'bell' },
  { id: 'white', name: '白噪音', icon: 'wave-sine' },
];

const presets = [
  { name: '晨间冥想', icon: 'sunrise', mix: { wind: 10, birds: 100, crickets: 75, bowl: 50 } },
  { name: '雨天咖啡', icon: 'coffee', mix: { rain: 10, thunder: 50, coffee: 50 } },
  { name: '海边黄昏', icon: 'sunset', mix: { waves: 20, wind: 50, fire: 60 } },
  { name: '森林漫步', icon: 'trees', mix: { wind: 25, birds: 75, crickets: 75 } },
  { name: '城市白噪音', icon: 'building', mix: { rain: 5, coffee: 30 } },
  { name: '深度睡眠', icon: 'moon-stars', mix: { waves: 5, fire: 25, birds: 25, crickets: 25 } },
];

const get = (id) => document.getElementById(id);
const storageKey = 'das.sound.';
const soundPath = '/sound/mixer';
const validVolume = (value) => Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;
const normalizeMix = (mix = {}) => Object.fromEntries(tracks.map(({ id }) => [id, validVolume(mix?.[id])]));
const sameMix = (a, b) => tracks.every(({ id }) => (a[id] ?? 0) === (b[id] ?? 0));

function mixFromPath(path = location.pathname) {
  const match = path.match(/^\/sound\/sounds\/([a-z0-9-]+)\/?$/);
  if (!match) return null;
  const entries = match[1].split('-').map((part) => part.match(/^([a-z]+)(\d{1,3})$/));
  if (entries.some((part) => !part || !tracks.some(({ id }) => id === part[1]) || Number(part[2]) > 100)) return {};
  return Object.fromEntries(entries.map(([, id, volume]) => [id, Number(volume)]));
}

function mixPath(values) {
  const slug = tracks.filter(({ id }) => values[id]).map(({ id }) => id + values[id]).join('-');
  return slug ? '/sound/sounds/' + slug + '/' : soundPath;
}

function updateMixUrl() {
  const path = mixPath(mix);
  if (document.body.dataset.module === 'sound' && location.pathname !== path) history.replaceState(history.state, '', path);
}

function readSetting(key, fallback) {
  return readPreference(storageKey + key, fallback);
}

function writeSetting(key, value) {
  return writePreference(storageKey + key, value);
}

function icon(name) {
  const element = document.createElement('i');
  element.className = 'icon icon-' + name;
  element.setAttribute('aria-hidden', 'true');
  return element;
}

let saved = readSetting('presets', []);
if (!Array.isArray(saved)) saved = [];
saved = saved.filter((entry) => typeof entry?.name === 'string' && entry.mix);
const sharedMix = mixFromPath();
const savedMix = readSetting('mixState', null);
let mix = normalizeMix(sharedMix ?? savedMix?.mix ?? readSetting('mix', {}));
let mixName = sharedMix ? '' : savedMix?.name ?? readSetting('mixName', '');
if (!sharedMix && !mixName && !savedMix && readSetting('mixVersion', 1) === 1) {
  const previousPresets = [
    { wind: 14, birds: 55, crickets: 22, bowl: 36 },
    { rain: 65, thunder: 17, coffee: 30 },
    { waves: 65, wind: 24, fire: 24 },
    { wind: 28, birds: 42, crickets: 30 },
    { rain: 18, coffee: 38, white: 14 },
    { waves: 30, fire: 17, white: 25 },
  ];
  const index = previousPresets.findIndex((preset) => sameMix(preset, mix));
  if (index >= 0) mix = normalizeMix(presets[index].mix);
}
let master = validVolume(readSetting('master', 100));
let timerEnd = 0;
let timerFade = 0;
let timerInterval = 0;
let playing = false;
let playbackAttempt = 0;
let dockDismissed = readSetting('dockDismissed', false) === true;

const trackControls = new Map();
const presetControls = new Map();
const view = createVisualizer(get('visualizer'));
const outputAudio = attachAudio(document.createElement('audio'));
outputAudio.setAttribute('playsinline', '');
const strip = document.createElement('section');
strip.id = 'mix-dock';
strip.setAttribute('aria-label', '环境音播放器');
strip.hidden = true;
strip.innerHTML = `<div class="page-width mix-dock-row">
  <button type="button" class="icon-button dock-close" id="mix-dock-close" aria-label="关闭环境音播放器" title="关闭环境音播放器"><i class="icon icon-x" aria-hidden="true"></i></button>
  <button type="button" class="icon-button" id="mix-dock-toggle"><i class="icon icon-player-play" aria-hidden="true"></i></button>
  <div class="mix-dock-content">
    <strong class="mix-dock-name">环境音</strong>
    <p id="mix-dock-label" class="mix-dock-summary"></p>
  </div>
  <div class="dock-volume">
    <button type="button" class="icon-button mute-button" id="mix-dock-mute" aria-label="静音环境音"><i class="icon icon-volume" aria-hidden="true"></i></button>
    <input type="range" id="mix-dock-volume" min="0" max="100" aria-label="环境音音量">
  </div>
  <button type="button" class="text-button dock-action" id="mix-dock-tracks" aria-haspopup="dialog" aria-controls="mix-level-dialog">分轨</button>
</div>`;
attachPlayer(strip, toggleMixPlayback);
const dockLabel = get('mix-dock-label');
const dockInput = get('mix-dock-volume');
const dockToggle = get('mix-dock-toggle');
const dockMute = get('mix-dock-mute');
const dockTracks = get('mix-dock-tracks');
const levelDialog = document.createElement('dialog');
levelDialog.id = 'mix-level-dialog';
levelDialog.setAttribute('aria-labelledby', 'mix-level-heading');
levelDialog.innerHTML = `<div class="dialog-heading">
  <h2 id="mix-level-heading">环境音分轨</h2>
  <form method="dialog"><button type="submit" class="icon-button" aria-label="关闭分轨音量"><i class="icon icon-x" aria-hidden="true"></i></button></form>
</div>
<div class="mix-levels"></div>`;
document.body.append(levelDialog);
const levels = levelDialog.querySelector('.mix-levels');
const dockLevels = new Map();
const masterInput = get('master');
const masterOutput = get('master-value');
let mixTitle = '';
let mixCount = 0;
let mixSummary = '';
let activated = false;
const engine = new SoundEngine(() => renderPlayback(), (id) => {
  const name = tracks.find((track) => track.id === id)?.name ?? '';
  say(name + '加载失败，请暂停后重新播放。');
  renderPlayback();
}, outputAudio);
const mute = setupMute(get('master-mute'), storageKey + 'muted', updateMaster);

function updateMaster() {
  engine.setMaster(mute.muted ? 0 : master, timerEnd, timerFade);
  dockMute.setAttribute('aria-pressed', String(mute.muted));
  dockMute.setAttribute('aria-label', mute.muted ? '取消环境音静音' : '静音环境音');
  dockInput.value = master;
  dockInput.style.setProperty('--fill', master + '%');
}

function say(message = '') {
  get('player-message').textContent = message;
  get('player-message').hidden = !message;
}

function updateRange(input, output, value) {
  input.value = value;
  input.style.setProperty('--fill', value + '%');
  output.value = value + '%';
}

function syncMix(updateUrl = true, preset = false, persist = true) {
  const active = tracks.filter(({ id }) => mix[id] > 0);
  const selected = presets.find((preset) => sameMix(preset.mix, mix));
  for (const [preset, button] of presetControls) {
    button.setAttribute('aria-pressed', String(preset === selected));
  }
  for (const [id, { button, input, output, card }] of trackControls) {
    updateRange(input, output, mix[id]);
    button.setAttribute('aria-pressed', String(mix[id] > 0));
    card.dataset.active = String(mix[id] > 0);
  }
  for (const [id, { input, output }] of dockLevels) updateRange(input, output, mix[id]);
  mixCount = active.length;
  mixTitle = selected?.name ?? (mixName || (mixCount ? '自定义混音' : '暂无声音'));
  mixSummary = [mixTitle, mixCount + ' 路', active.map(({ id, name }) => name + mix[id] + '%').join('+')].join(' · ');
  get('mix-count').textContent = mixCount + ' 路声音';
  get('mix-name').textContent = mixTitle;
  get('play').disabled = !active.length;
  get('clear').disabled = !active.length;
  get('share').disabled = !active.length;
  get('export-mix').disabled = !active.length;
  if (persist) queuePreference(storageKey + 'mixState', { mix: { ...mix }, name: mixName });
  if (updateUrl) updateMixUrl();
  engine.setMix(mix, preset);
  if (!active.length) stop();
  renderPlayback();
}

function renderPlayback() {
  const audible = playing && engine.activeCount > 0 && engine.context?.state === 'running';
  const status = get('status');
  const label = audible ? '播放中' : playing ? (engine.loadingCount ? '正在加载' : '等待声音') : '已暂停';
  if (status.textContent !== label) status.textContent = label;
  get('visualizer').closest('.player').dataset.playing = String(audible);
  const play = get('play');
  const action = playing ? '暂停' : '播放';
  if (play.lastElementChild.textContent !== action) {
    play.firstElementChild.replaceWith(icon(playing ? 'player-pause' : 'player-play'));
    play.lastElementChild.textContent = action;
  }
  view.setAudio(audible && document.body.dataset.module === 'sound' && !document.hidden ? engine.analyser : null);
  dockToggle.firstElementChild.className = 'icon icon-player-' + (playing ? 'pause' : 'play');
  dockToggle.setAttribute('aria-label', action + '环境音');
  const summary = mixSummary + ' · ' + label;
  if (dockLabel.textContent !== summary) dockLabel.textContent = summary;
  strip.hidden = !activated || dockDismissed || !mixCount;
  if (!activated || dockDismissed) return;
  reportPlayback('sound', {
    title: mixCount ? mixTitle : '',
    artist: mixCount ? mixCount + ' 路环境音' : '',
    album: 'DasSound',
    artwork: '/sound/assets/favicon.png',
    active: playing,
  });
}

function stop() {
  playbackAttempt += 1;
  playing = false;
  engine.pause();
  renderPlayback();
}

async function start() {
  if (playing || !Object.values(mix).some(Boolean)) return;
  if (dockDismissed) {
    dockDismissed = false;
    writeSetting('dockDismissed', false);
  }
  claimPlayback('sound');
  const attempt = ++playbackAttempt;
  playing = true;
  say();
  renderPlayback();
  try {
    updateMaster();
    await engine.start();
    if (attempt === playbackAttempt) renderPlayback();
  } catch {
    if (attempt !== playbackAttempt) return;
    stop();
    say('无法启动音频，请再次点击播放。');
  }
}

function playPreset(nextMix, name = '') {
  mixName = name;
  mix = normalizeMix(nextMix);
  say();
  syncMix(true, true);
  void start();
}

for (const preset of presets) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'preset';
  button.append(icon(preset.icon), preset.name);
  button.addEventListener('click', () => playPreset(preset.mix));
  presetControls.set(preset, button);
  get('presets').append(button);
}

for (const { id, name, icon: iconName } of tracks) {
  const card = document.createElement('div');
  card.className = 'track';
  const top = document.createElement('div');
  top.className = 'track-top';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'track-toggle';
  button.append(icon(iconName), name);
  const input = document.createElement('input');
  input.type = 'range';
  input.id = 'track-' + id;
  input.min = 0;
  input.max = 100;
  input.setAttribute('aria-label', name + '音量');
  const output = document.createElement('output');
  output.htmlFor = input.id;
  output.setAttribute('aria-hidden', 'true');
  input.addEventListener('input', () => {
    mixName = '';
    mix[id] = input.valueAsNumber;
    syncMix(false);
  });
  input.addEventListener('change', updateMixUrl);
  button.addEventListener('click', () => {
    mixName = '';
    mix[id] = ({ 0: 25, 25: 50, 50: 75, 75: 100 })[mix[id]] ?? 0;
    syncMix();
  });
  top.append(button, output);
  card.append(top, input);
  get('tracks').append(card);
  trackControls.set(id, { button, input, output, card });
}

function toggleMixPlayback() {
  if (playing) stop();
  else void start();
}

get('play').addEventListener('click', toggleMixPlayback);
get('clear').addEventListener('click', () => {
  mixName = '';
  mix = normalizeMix();
  say();
  syncMix();
});

function setVolume(value) {
  master = value;
  updateRange(masterInput, masterOutput, master);
  queuePreference(storageKey + 'master', master);
  if (master > 0) mute.set(false);
  updateMaster();
}
masterInput.addEventListener('input', () => setVolume(masterInput.valueAsNumber));
dockInput.addEventListener('input', () => setVolume(dockInput.valueAsNumber));
get('mix-dock-close').addEventListener('click', () => {
  dockDismissed = true;
  writeSetting('dockDismissed', true);
  stop();
  if (timerEnd) setTimer(0);
  if (levelDialog.open) levelDialog.close();
  clearPlayback('sound');
  const focus = document.body.dataset.module === 'sound' ? get('play') : document.querySelector('.module-nav [aria-current="page"]');
  focus?.focus({ preventScroll: true });
});
dockToggle.addEventListener('click', toggleMixPlayback);
dockMute.addEventListener('click', mute.toggle);
dockTracks.addEventListener('click', () => {
  if (levelDialog.open) return;
  dockLevels.clear();
  levels.replaceChildren(...tracks.filter(({ id }) => mix[id] > 0).map(({ id, name }) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const output = document.createElement('output');
    input.type = 'range';
    input.min = 0;
    input.max = 100;
    input.setAttribute('aria-label', name + '音量');
    updateRange(input, output, mix[id]);
    dockLevels.set(id, { input, output });
    input.addEventListener('input', () => {
      mixName = '';
      mix[id] = input.valueAsNumber;
      syncMix(false);
    });
    input.addEventListener('change', updateMixUrl);
    label.append(document.createTextNode(name), input, output);
    return label;
  }));
  levelDialog.showModal();
});
registerPlayback('sound', { play: () => { if (!dockDismissed) void start(); }, pause: stop });
updateRange(masterInput, masterOutput, master);
updateMaster();
syncMix(false, false, false);

const viewButtons = document.querySelectorAll('[data-view]');
function selectView(mode) {
  view.setMode(mode);
  for (const button of viewButtons) button.setAttribute('aria-pressed', String(button.dataset.view === mode));
}
for (const button of viewButtons) {
  button.addEventListener('click', () => {
    selectView(button.dataset.view);
    writeSetting('view', button.dataset.view);
  });
}
const storedView = readSetting('view', 'bars');
selectView(['wave', 'bars', 'spectrum'].includes(storedView) ? storedView : 'wave');

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
const timer = get('timer');
const timerDialog = get('timer-dialog');
const minutes = get('minutes');
const fadeTimer = get('fade-timer');
const cancelTimer = get('cancel-timer');
const timerOptions = document.querySelectorAll('[data-minutes]');
fadeTimer.checked = readSetting('timerFade', false);
const savedMinutes = readSetting('timerMinutes', 30);
if (Number.isInteger(savedMinutes) && savedMinutes >= 1 && savedMinutes <= 1440) minutes.value = savedMinutes;

function renderTimer() {
  const seconds = Math.max(0, Math.ceil((timerEnd - Date.now()) / 1000));
  if (timerEnd && !seconds) {
    stop();
    setTimer(0);
    return;
  }
  const clock = String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  timer.dataset.active = String(Boolean(timerEnd));
  timer.lastElementChild.textContent = timerEnd ? clock : '定时停止';
  timer.setAttribute('aria-label', timerEnd ? '定时停止，剩余 ' + clock : '定时停止');
  cancelTimer.hidden = !timerEnd;
}

function setTimer(deadline, fadeDuration = 0) {
  clearInterval(timerInterval);
  timerEnd = deadline;
  timerFade = fadeDuration;
  updateMaster();
  writeSetting('timer', timerEnd ? { deadline: timerEnd, fade: timerFade } : null);
  if (timerEnd) timerInterval = setInterval(renderTimer, 250);
  renderTimer();
}

function selectMinutes() {
  for (const button of timerOptions) button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === minutes.valueAsNumber));
}
for (const button of timerOptions) {
  button.addEventListener('click', () => {
    minutes.value = button.dataset.minutes;
    selectMinutes();
  });
}
minutes.addEventListener('input', selectMinutes);
timer.addEventListener('click', () => timerDialog.showModal());
get('timer-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const duration = minutes.valueAsNumber * 60_000;
  setTimer(Date.now() + duration, fadeTimer.checked ? duration : 0);
  writeSetting('timerMinutes', minutes.valueAsNumber);
  writeSetting('timerFade', fadeTimer.checked);
  timerDialog.close();
});
cancelTimer.addEventListener('click', () => {
  setTimer(0);
  timerDialog.close();
});
document.addEventListener('visibilitychange', () => {
  renderTimer();
  if (!document.hidden && playing) void engine.recover().catch(() => {});
  renderPlayback();
});
document.addEventListener('modulechange', renderPlayback);
selectMinutes();
const presetsDialog = get('presets-dialog');
const nameInput = get('preset-name');
const presetMessage = get('preset-message');

function renderSavedPresets() {
  const list = get('saved-presets');
  list.replaceChildren();
  if (!saved.length) {
    const empty = document.createElement('p');
    empty.textContent = '暂无自定义预设';
    list.append(empty);
    return;
  }
  for (const entry of saved) {
    const row = document.createElement('div');
    row.className = 'saved-preset';
    const load = document.createElement('button');
    load.type = 'button';
    load.className = 'text-button';
    load.append(icon('player-play'), entry.name);
    load.addEventListener('click', () => {
      playPreset(entry.mix, entry.name);
      presetsDialog.close();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button';
    remove.setAttribute('aria-label', '删除预设 ' + entry.name);
    remove.title = '删除预设';
    remove.append(icon('trash'));
    remove.addEventListener('click', () => {
      savePresets(saved.filter((item) => item !== entry));
      nameInput.focus();
    });
    row.append(load, remove);
    list.append(row);
  }
}

function savePresets(next) {
  if (!writeSetting('presets', next)) {
    presetMessage.textContent = '浏览器无法保存预设。';
    return false;
  }
  saved = next;
  presetMessage.textContent = '';
  renderSavedPresets();
  return true;
}

get('manage').addEventListener('click', () => {
  presetMessage.textContent = '';
  renderSavedPresets();
  presetsDialog.showModal();
});
get('preset-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) {
    presetMessage.textContent = '请输入预设名称。';
    return;
  }
  if (!Object.values(mix).some(Boolean)) {
    presetMessage.textContent = '请先加入至少一种声音。';
    return;
  }
  if (saved.some((entry) => entry.name === name)) {
    presetMessage.textContent = '已有同名预设，请换一个名称。';
    return;
  }
  if (saved.length >= 15) {
    presetMessage.textContent = '最多保存 15 个预设。';
    return;
  }
  if (savePresets([...saved, { name, mix: { ...mix } }])) nameInput.value = '';
});

const presetFile = get('preset-file');
get('import-preset').addEventListener('click', () => presetFile.click());
presetFile.addEventListener('change', async () => {
  const file = presetFile.files[0];
  presetFile.value = '';
  if (!file) return;
  const name = file.name.replace(/\.json$/i, '').trim().slice(0, nameInput.maxLength);
  try {
    if (file.size > 65_536 || !name) throw new Error();
    const values = JSON.parse(await file.text());
    const volumes = tracks.filter(({ id }) => values?.[id] !== undefined).map(({ id }) => values[id]);
    if (!volumes.some((value) => value > 0) || volumes.some((value) => !Number.isInteger(value) || value < 0 || value > 100)) {
      throw new Error();
    }
    if (saved.some((entry) => entry.name === name)) {
      presetMessage.textContent = '已有同名预设，请修改文件名。';
      return;
    }
    if (saved.length >= 15) {
      presetMessage.textContent = '最多保存 15 个预设。';
      return;
    }
    savePresets([...saved, { name, mix: normalizeMix(values) }]);
  } catch {
    presetMessage.textContent = '无法导入，请选择有效的混音 JSON 文件。';
  }
});

get('export-mix').addEventListener('click', () => {
  const values = Object.fromEntries(Object.entries(mix).filter(([, volume]) => volume > 0));
  const link = document.createElement('a');
  link.href = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(values, null, 2));
  link.download = 'DasSound-' + mixPath(mix).split('/').at(-2) + '.json';
  link.click();
});

const shareDialog = get('share-dialog');
const shareUrl = get('share-url');
const shareMessage = get('share-message');
get('share').addEventListener('click', () => {
  shareUrl.value = new URL(mixPath(mix), location.origin).href;
  shareMessage.textContent = '';
  shareDialog.showModal();
});
get('copy-share').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(shareUrl.value);
    shareMessage.textContent = '链接已复制。';
  } catch {
    shareUrl.select();
    shareMessage.textContent = '请手动复制链接。';
  }
});

export function onRoute(url, { historyMode } = {}) {
  const firstVisit = !activated;
  activated = true;
  if (firstVisit) {
    const savedTimer = readSetting('timer', null);
    if (Number.isFinite(savedTimer?.deadline) && savedTimer.deadline > 0) {
      setTimer(savedTimer.deadline, Number.isFinite(savedTimer.fade) ? savedTimer.fade : 0);
    }
  }
  const incoming = mixFromPath(url.pathname);
  if (!firstVisit && historyMode === 'pop' && incoming) {
    updateMixUrl();
    return;
  }
  if (incoming && !sameMix(mix, incoming)) {
    mix = normalizeMix(incoming);
    mixName = '';
    say();
    syncMix(false, true);
  } else if (firstVisit) {
    if (incoming || !savedMix) queuePreference(storageKey + 'mixState', { mix: { ...mix }, name: mixName });
    renderPlayback();
  }
}
