const interactive = 'a, button, input, select, textarea, label, summary, [contenteditable], [role="button"]';
const dialogOrFilter = 'dialog[open], .radio-facet[open]';

export function setupPlaybackControls({ getCurrent, togglePlayback, skipRadio, seekBy, volumeInput, toggleMute }) {
  function setVolume(value) {
    volumeInput.value = Math.max(0, Math.min(100, value));
    volumeInput.dispatchEvent(new Event('input', { bubbles: true }));
  }

  document.addEventListener('click', (event) => {
    if (document.body.dataset.module !== 'radio' || !getCurrent() || event.defaultPrevented || event.button !== 0 || !event.detail
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || document.querySelector(dialogOrFilter) || window.getSelection()?.toString()) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest(interactive)
      || target.closest('#playback-dock, dialog, .radio-facet, .station-tile, .scene-filters, p, h1, h2, h3, dt, dd, .radio-tag')) return;
    togglePlayback();
  }, { capture: true });

  document.addEventListener('keydown', (event) => {
    if ((document.body.dataset.module !== 'radio' && !event.target.closest?.('#radio-player')) || !getCurrent() || event.defaultPrevented || event.isComposing
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
      || document.querySelector(dialogOrFilter)
      || event.target.closest?.('input, select, textarea, [contenteditable]')) return;

    switch (event.key.toLowerCase()) {
      case ' ':
        if (event.target.closest?.(interactive)) return;
        if (!event.repeat) togglePlayback();
        break;
      case 'k':
        if (!event.repeat) togglePlayback();
        break;
      case 'arrowleft':
      case 'arrowright':
        if (!seekBy(event.key === 'ArrowLeft' ? -5 : 5)) return;
        break;
      case 'arrowup':
      case 'arrowdown':
        if (volumeInput.disabled) return;
        setVolume(volumeInput.valueAsNumber + (event.key === 'ArrowUp' ? 5 : -5));
        break;
      case '[':
      case ']':
        if (!event.repeat && !skipRadio(event.key === '[' ? -1 : 1)) return;
        break;
      case 'm':
        if (!event.repeat) toggleMute();
        break;
      default:
        return;
    }
    event.preventDefault();
  });
}
