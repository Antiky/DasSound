const cookiePrefix = 'das-';
const cookieScope = '; Path=/sound; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
const pending = new Map();

function formerKey(key) {
  if (key === 'das.theme') return 'sound-box.v1.theme';
  if (key.startsWith('das.sound.')) return 'sound-box.v1.' + key.slice(10);
  if (key.startsWith('das.radio.')) return 'dasradio.' + key.slice(10);
  return key;
}

function readRaw(key) {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return JSON.parse(value);
  } catch {}
  try {
    const name = cookiePrefix + key + '=';
    const cookie = document.cookie.split('; ').find(entry => entry.startsWith(name));
    if (cookie) return JSON.parse(decodeURIComponent(cookie.slice(name.length)));
  } catch {}
}

export function readPreference(key, fallback = null) {
  if (pending.has(key)) return pending.get(key).value ?? fallback;
  const value = readRaw(key);
  if (value !== undefined) return value ?? fallback;
  const oldKey = formerKey(key);
  const previous = oldKey === key ? undefined : readRaw(oldKey);
  if (previous !== undefined) writePreference(key, previous);
  return previous ?? fallback;
}

export function writePreference(key, value) {
  clearTimeout(pending.get(key)?.timer);
  pending.delete(key);
  const json = JSON.stringify(value);
  try {
    localStorage.setItem(key, json);
    return true;
  } catch {}
  try {
    const name = cookiePrefix + key + '=';
    const entries = document.cookie.split('; ').filter(entry => entry.startsWith(cookiePrefix) && !entry.startsWith(name));
    const entry = name + encodeURIComponent(json);
    if (entries.join('; ').length + entry.length + 2 > 3500) return false;
    document.cookie = entry + '; Max-Age=31536000' + cookieScope;
    return document.cookie.split('; ').includes(entry);
  } catch {
    return false;
  }
}

export function queuePreference(key, value) {
  clearTimeout(pending.get(key)?.timer);
  const timer = setTimeout(() => writePreference(key, value), 180);
  pending.set(key, { timer, value });
}

window.addEventListener('pagehide', () => {
  for (const [key, { value }] of pending) writePreference(key, value);
});
