import { trackList, trackTitle } from './radio-library.js?v=1';
import { get, makeTags, textElement } from './radio-view.js?v=4';

export function setupQueue({ getCurrent, startStation, togglePlayback, skipRadio, canSkipRadio, ensureTracks }) {
  const previous = get('radio-previous');
  const next = get('radio-next');
  const queueControls = get('radio-queue');
  const queueButton = get('radio-queue-open');
  const queueDialog = get('radio-queue-dialog');
  const queueList = get('radio-queue-list');

  function renderQueueList(state, tracks) {
    if (queueList.dataset.playlist !== state.station.id) {
      get('radio-queue-station').textContent = state.station.name + ' · ' + tracks.length + ' 首';
      const rows = tracks.map((track, index) => {
        const row = document.createElement('li');
        const button = document.createElement('button');
        button.className = 'queue-track';
        button.type = 'button';
        button.dataset.index = index;
        const content = textElement('span', '', trackTitle(track, index));
        if (track.description) content.append(textElement('span', 'queue-track-note', track.description));
        content.append(makeTags(state.station));
        button.append(
          textElement('span', 'queue-position', index + 1),
          content,
        );
        row.append(button);
        return row;
      });
      queueList.replaceChildren(...rows);
      queueList.dataset.playlist = state.station.id;
    }
    queueList.querySelector('[aria-current="true"]')?.removeAttribute('aria-current');
    const selected = queueList.children[state.index].firstElementChild;
    selected.setAttribute('aria-current', 'true');
    return selected;
  }

  function renderQueue(state) {
    const tracks = trackList(state.station);
    const count = state.station.trackCount;
    const canSkip = canSkipRadio(state.station);
    queueControls.hidden = !count && !canSkip;
    queueControls.setAttribute('aria-label', count ? '曲目控制' : '频道切换');
    queueButton.hidden = !count;
    previous.disabled = next.disabled = !canSkip;
    for (const [button, direction] of [[previous, '上'], [next, '下']]) {
      const label = direction + (count ? '一首' : '一台');
      button.setAttribute('aria-label', label);
      button.title = label;
    }
    if (!count) {
      if (queueDialog.open) queueDialog.close();
      return;
    }

    const title = trackTitle(tracks?.[state.index], state.index);
    const position = (state.index + 1) + ' / ' + count;
    get('radio-queue-position').textContent = position;
    get('radio-queue-title').textContent = title;
    queueButton.title = title;
    queueButton.setAttribute('aria-label', '打开播放列表，第 ' + (state.index + 1) + ' 首，共 ' + count + ' 首，' + title);
    if (queueDialog.open && tracks?.length) renderQueueList(state, tracks);
  }

  queueButton.addEventListener('click', async () => {
    const current = getCurrent();
    if (!current?.station.trackCount || queueDialog.open) return;
    queueList.replaceChildren();
    delete queueList.dataset.playlist;
    get('radio-queue-station').textContent = '正在加载曲库';
    queueDialog.showModal();
    try {
      const tracks = trackList(current.station) ?? await ensureTracks(current);
      if (!queueDialog.open || getCurrent() !== current || !tracks?.length) return;
      const selected = renderQueueList(current, tracks);
      selected.focus({ preventScroll: true });
      selected.scrollIntoView({ block: 'center' });
    } catch {
      if (queueDialog.open && getCurrent() === current) get('radio-queue-station').textContent = '曲库暂不可用，可关闭后重试';
    }
  });

  queueList.addEventListener('click', (event) => {
    const button = event.target.closest('.queue-track');
    const current = getCurrent();
    if (!button || queueList.dataset.playlist !== current?.station.id) return;
    const index = Number(button.dataset.index);
    queueDialog.close();
    if (index !== current.index) startStation(current.station, { index });
    else if (!current.audio || current.audio.paused) togglePlayback();
  });

  previous.addEventListener('click', () => skipRadio(-1));
  next.addEventListener('click', () => skipRadio(1));
  return renderQueue;
}
