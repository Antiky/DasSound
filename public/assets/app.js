import './theme.js?v=7';
import { setPlaybackPageTitle } from './playback-session.js?v=5';

const routes = {
  radio: { path: '/sound', title: 'DasRadio', script: './radio.js?v=34', style: 'radio.css?v=20' },
  sound: { path: '/sound/mixer', title: 'DasSound', script: './sound.js?v=13' },
};
const prepared = new Map();
const pending = new Map();
const styles = new Map();
const preloads = new Set();
const nav = document.querySelector('.module-nav');
const footer = document.querySelector('.site-footer');
const links = [...nav.querySelectorAll('a')];
const loadingPage = document.createElement('main');
loadingPage.id = 'module-loading';
loadingPage.className = 'page-width';
loadingPage.hidden = true;
loadingPage.innerHTML = `<h1></h1><p role="status"></p><button type="button" class="text-button">重试</button>`;
footer.before(loadingPage);
const [loadingTitle, loadingMessage, retryButton] = loadingPage.children;

let currentPage = document.body.dataset.module;
let visible = document.querySelector('[data-view-page="' + currentPage + '"]');
let navigation = 0;
let activeLoadingUrl;

// Backdrop events are retargeted to the dialog, just like clicks on its padding.
function backdropDialog(event) {
  const dialog = event.target;
  if (!(dialog instanceof HTMLDialogElement) || !dialog.open) return;
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) return dialog;
}

let pressedBackdrop;
document.addEventListener('pointerdown', event => {
  if (event.isPrimary) pressedBackdrop = event.button === 0 ? backdropDialog(event) : undefined;
});
document.addEventListener('pointercancel', event => {
  if (event.isPrimary) pressedBackdrop = undefined;
});
document.addEventListener('click', event => {
  const dialog = pressedBackdrop;
  pressedBackdrop = undefined;
  if (dialog && event.detail > 0 && backdropDialog(event) === dialog) dialog.close();
});

function matchPage(path) {
  if (/^\/sound\/?$/.test(path)) return 'radio';
  if (/^\/sound\/(?:mixer\/?|sounds\/[a-z0-9-]+\/?)$/.test(path)) return 'sound';
}

function loadStyle(file) {
  if (!file) return;
  if (!styles.has(file)) {
    const href = '/sound/assets/' + file;
    const existing = document.querySelector('link[rel="stylesheet"][href="' + href + '"]');
    const link = existing ?? document.createElement('link');
    const loaded = link.sheet ? Promise.resolve() : new Promise((resolve, reject) => {
      link.addEventListener('load', resolve, { once: true });
      link.addEventListener('error', () => {
        styles.delete(file);
        link.remove();
        reject(new Error('Module stylesheet could not be loaded'));
      }, { once: true });
    });
    styles.set(file, loaded);
    if (!existing) {
      link.rel = 'stylesheet';
      link.href = href;
      document.head.append(link);
    }
  }
  return styles.get(file);
}

function preloadScript(script) {
  if (preloads.has(script)) return;
  const link = document.createElement('link');
  if (!link.relList.supports('modulepreload')) return;
  preloads.add(script);
  link.rel = 'modulepreload';
  link.href = new URL(script, import.meta.url).href;
  document.head.append(link);
}

async function loadMarkup(page) {
  const selector = '[data-view-page="' + page + '"]';
  const existing = document.querySelector(selector);
  if (existing) return existing;
  const response = await fetch(routes[page].path);
  if (!response.ok) throw new Error('Module page could not be loaded');
  const html = new DOMParser().parseFromString(await response.text(), 'text/html');
  const main = html.querySelector(selector);
  if (!main) throw new Error('Module page is missing its view');
  main.hidden = true;
  footer.before(main);
  for (const node of html.querySelectorAll('[data-view-extra="' + page + '"]')) document.body.append(node);
  return main;
}

function prepare(page) {
  if (prepared.has(page)) return Promise.resolve(prepared.get(page));
  if (!pending.has(page)) {
    const { script, style } = routes[page];
    if (page !== currentPage || visible === loadingPage) preloadScript(script);
    const request = Promise.all([
      loadStyle(style),
      loadMarkup(page).then(async main => ({ main, controller: await import(script) })),
    ]).then(([, view]) => {
      prepared.set(page, view);
      return view;
    }).finally(() => pending.delete(page));
    pending.set(page, request);
  }
  return pending.get(page);
}

function show(main) {
  if (visible === main) return;
  visible.hidden = true;
  main.hidden = false;
  visible = main;
}

async function navigate(url, historyMode) {
  const page = matchPage(url.pathname);
  if (!page) return;
  const version = ++navigation;
  const route = routes[page];
  const needsFocus = historyMode === 'pop' && visible.contains(document.activeElement);
  if (historyMode === 'push' && url.href !== location.href) {
    history.replaceState({ ...history.state, scroll: window.scrollY }, '');
    history.pushState({ scroll: 0 }, '', url);
  }
  if (page !== currentPage) {
    for (const dialog of document.querySelectorAll('[data-view-extra="' + currentPage + '"]:is(dialog[open])')) dialog.close();
    currentPage = page;
    document.body.dataset.module = page;
    document.body.classList.toggle('radio-page', page === 'radio');
    setPlaybackPageTitle(route.title);
    for (const link of links) {
      if (matchPage(new URL(link.href).pathname) === page) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  let view = prepared.get(page);
  if (!view && historyMode) {
    loadingTitle.textContent = route.title;
    loadingMessage.textContent = '正在加载…';
    loadingPage.setAttribute('aria-busy', 'true');
    retryButton.hidden = true;
    activeLoadingUrl = url;
    show(loadingPage);
    window.scrollTo(0, 0);
    document.dispatchEvent(new Event('modulechange'));
  }

  try {
    view ??= await prepare(page);
    if (version !== navigation) return;
    show(view.main);
    view.controller.onRoute?.(url, { historyMode });
    if (needsFocus) {
      const heading = view.main.querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    if (historyMode && historyMode !== 'retry') window.scrollTo(0, historyMode === 'pop' ? (history.state?.scroll ?? 0) : 0);
    document.dispatchEvent(new Event('modulechange'));
  } catch (error) {
    console.error(error);
    if (version !== navigation) return;
    loadingTitle.textContent = route.title;
    loadingPage.removeAttribute('aria-busy');
    loadingMessage.textContent = '暂时无法加载，稍后可以重试。';
    retryButton.hidden = false;
    activeLoadingUrl = url;
    show(loadingPage);
  }
}

function warm(page) {
  if (page !== currentPage) void prepare(page).catch(() => {});
}

history.scrollRestoration = 'manual';
for (const link of links) {
  const page = matchPage(new URL(link.href).pathname);
  for (const event of ['pointerenter', 'pointerdown', 'focusin']) {
    link.addEventListener(event, () => warm(page), { passive: true });
  }
}
nav.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || !matchPage(url.pathname)) return;
  event.preventDefault();
  if (url.href !== location.href || visible === loadingPage) void navigate(url, 'push');
});
retryButton.addEventListener('click', () => void navigate(activeLoadingUrl, 'retry'));
window.addEventListener('popstate', () => void navigate(new URL(location.href), 'pop'));

const initialPage = currentPage;
void navigate(new URL(location.href)).then(() => {
  const connection = navigator.connection;
  if (connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType)) return;
  const standby = initialPage === 'radio' ? 'sound' : 'radio';
  requestAnimationFrame(() => {
    if (window.requestIdleCallback) requestIdleCallback(() => warm(standby), { timeout: 700 });
    else setTimeout(() => warm(standby), 180);
  });
});
