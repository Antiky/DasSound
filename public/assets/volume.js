import { readPreference, writePreference } from './preferences.js?v=2';

export function setupMute(button, key, onChange) {
  let muted = readPreference(key, false) === true;

  function render() {
    button.setAttribute('aria-pressed', String(muted));
    button.title = muted ? '取消静音' : '静音';
  }

  function set(value) {
    if (muted === value) return;
    muted = value;
    render();
    writePreference(key, muted);
    onChange();
  }

  function toggle() {
    set(!muted);
  }

  render();
  button.addEventListener('click', toggle);
  return {
    get muted() { return muted; },
    set,
    toggle,
  };
}
