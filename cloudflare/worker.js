// DasSound on Cloudflare Workers. Files under /sound/assets/ and /sound/audio/
// are answered by Static Assets before this script runs (cloudflare/_headers
// carries their cache policy). What reaches this script reproduces the Nginx
// rules in deploy/nginx-sound.conf and the now-playing proxy in
// deploy/nginx-sound-np.conf.

const PAGES = {
  '/sound': '/sound/index.html',
  '/sound/mixer': '/sound/mixer.html',
};
const SOUND_PAGE = /^\/sound\/sounds\/[a-z0-9-]+\/?$/;
const NOW_PLAYING = /^\/sound\/np\/([a-z0-9]+)\/(.+)$/;

// /sound/np/<key>/<path> -> <upstream><path>; each key is a fixed upstream.
const UPSTREAMS = {
  calm: 'https://api.calmradio.com/',
  '181fm': 'https://www.181.fm/',
  '1fm': 'https://www.1.fm/',
  paradise: 'https://api.radioparadise.com/',
  ella: 'https://stream.ella-radio.de/',
  r2chill: 'https://icecast.err.ee/',
  sprawl: 'https://sprawlfm.com/',
  // Nginx dials the IP with proxy_ssl_name; the hostname gives Workers the same
  // SNI and Host. Station data carries the anima mount prefix in its path.
  adroit: 'https://icecast.walmradio.com:8443/',
  asp: 'https://radio.stereoscenic.com/',
  onelong: 'https://onelongsignal.com/',
  saveroom: 'https://saveroomfm.duckdns.org/',
  anima: 'https://amoris.sknt.ru/',
};
const NO_USER_AGENT = new Set(['adroit']);
const REQUEST_HEADERS = ['accept', 'accept-language'];
const RESPONSE_HEADERS = ['access-control-allow-origin', 'set-cookie', 'upgrade', 'connection'];
const UPSTREAM_TIMEOUT_MS = 15_000;

function text(status, message, headers = {}) {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', ...headers } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    // The domain is dedicated to this app, so its root leads to the radio page.
    if (pathname === '/') return new Response(null, { status: 302, headers: { Location: '/sound' + url.search } });
    // Trailing-slash variants redirect like Nginx; the query string is kept.
    if (pathname === '/sound/' || pathname === '/sound/mixer/') {
      return new Response(null, { status: 308, headers: { Location: pathname.slice(0, -1) + url.search } });
    }
    const page = PAGES[pathname] ?? (SOUND_PAGE.test(pathname) ? PAGES['/sound/mixer'] : undefined);
    if (page) return servePage(env, request, url, page);
    const proxy = NOW_PLAYING.exec(pathname);
    if (proxy) return serveNowPlaying(request, url, proxy[1], proxy[2]);
    return text(404, 'Not Found');
  },
};

async function servePage(env, request, url, page) {
  const response = await env.ASSETS.fetch(new Request(new URL(page, url.origin), request));
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function serveNowPlaying(request, url, key, path) {
  const upstream = UPSTREAMS[key];
  if (!upstream) return text(404, 'Not Found');
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const userAgent = NO_USER_AGENT.has(key) ? '' : request.headers.get('User-Agent');
  if (userAgent !== null) headers.set('User-Agent', userAgent);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(upstream + path + url.search, { headers, signal: controller.signal });
  } catch (error) {
    console.error('now-playing proxy failed for', key, error?.message);
    return text(error?.name === 'AbortError' ? 504 : 502, 'Bad Gateway');
  } finally {
    clearTimeout(timer);
  }
  const outgoing = new Headers(response.headers);
  for (const name of RESPONSE_HEADERS) outgoing.delete(name);
  // Same-origin only, matching the Nginx header pinned to the site.
  if (request.headers.get('Origin') === url.origin) outgoing.set('Access-Control-Allow-Origin', url.origin);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: outgoing });
}
