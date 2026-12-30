// Keeps the whole app on the device, so that it opens without the internet.
//
// The app has no build step and no list of files. This worker finds the files
// itself, by following the imports from index.html. It always serves one
// complete set. When a page opens it looks for changes in the background, loads
// a new complete set, and only then switches, so old and new files never mix.
//
// It does not touch the server's data (/api, /c) or anything on another site.
const NAME = 'tee-sheepa';
const POINTER = `${NAME}-current`, DATA = `${NAME}-data`;
const ROOT = new URL('./', self.location.href).href;
/** Milliseconds between two looks for a new version. */
const PAUSE = 10 * 60_000;
let lookedAt = 0;

self.addEventListener('install', event => event.waitUntil(update().then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(ROOT)) return;
  const path = url.pathname.slice(new URL(ROOT).pathname.length);
  if (/^(api|c)\//.test(path) || /^pilot(\.html)?$/.test(path)) return; // the page about the pilot is not part of the app
  // Some hosts redirect round.html to round.
  if (/^round(\.html)?$/.test(path)) event.respondWith(fromSet(`${ROOT}round.html`, request));
  else if (request.mode === 'navigate') {
    if (Date.now() - lookedAt > PAUSE) event.waitUntil(update().catch(() => {}));
    event.respondWith(fromSet(ROOT, request));
  } else if (path.startsWith('courses/')) event.respondWith(whenNeeded(request));
  else event.respondWith(fromSet(url.origin + url.pathname, request));
});

/** From the current set, or from the network when it is not in there. */
async function fromSet(address, request) {
  const set = await current();
  return (set && await set.match(address)) || fetch(request);
}

/** The course library is large, so its files are loaded when they are needed, and kept. */
async function whenNeeded(request) {
  const cache = await caches.open(DATA), known = await cache.match(request);
  const fresh = fetch(request).then(res => { if (res.ok) void cache.put(request, res.clone()); return res; });
  if (!known) return fresh;
  fresh.catch(() => {});
  return known;
}

/** The complete set in use, null before the first one. */
async function current() {
  const name = await (await (await caches.open(POINTER)).match(ROOT))?.text();
  return name && await caches.has(name) ? caches.open(name) : null;
}

/** Load a complete new set, and use it when something is different. */
async function update() {
  lookedAt = Date.now();
  const files = await crawl();
  const old = await current();
  const same = old && (await old.keys()).length === files.size && (await Promise.all([...files].map(async ([address, { text }]) => (await (await old.match(address))?.text()) === text))).every(Boolean);
  if (same) return;
  const name = `${NAME}-set-${lookedAt}`, set = await caches.open(name);
  // A browser does not open a page from a stored answer that was redirected, so the text goes into a clean one.
  for (const [address, { response, text }] of files) await set.put(address, response.redirected ? new Response(text, { headers: { 'content-type': response.headers.get('content-type') ?? 'text/html' } }) : response);
  await (await caches.open(POINTER)).put(ROOT, new Response(name));
  // Only our own: other projects of the same account share this storage on GitHub Pages.
  for (const key of await caches.keys()) if (key.startsWith(`${NAME}-set-`) && key !== name) await caches.delete(key);
  if (old) for (const client of await self.clients.matchAll()) client.postMessage('new version');
}

/** Every file the app needs, by following links from the page. Fails when one of them does not load. */
async function crawl() {
  /** @type {Map<string, {response: Response, text: string}>} */
  const files = new Map();
  let next = [ROOT, `${ROOT}round.html`];
  while (next.length) {
    const found = await Promise.all(next.map(async address => {
      const response = await fetch(address, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`${response.status} ${address}`);
      const text = await response.clone().text();
      files.set(address, { response, text });
      return linksIn(address, response.headers.get('content-type') ?? '', text);
    }));
    next = [...new Set(found.flat())].filter(a => a.startsWith(ROOT) && !files.has(a));
  }
  return files;
}

/** What a file loads. Comments do not count. */
function linksIn(address, type, text) {
  const forms = /html/.test(type) ? [/<(?:link|script)[^>]+(?:href|src)="([^":]+)"/g]
    : /javascript/.test(type) ? [/^\s*(?:import|export)\b[^;'"]*?\bfrom '(\.[^']+)'/gm, /^import '(\.[^']+)'/gm, /[^\w(]import\('(\.[^']+)'\)/g]
    : /css/.test(type) ? [/url\("([^":]+)"\)/g]
    : /manifest/.test(type) ? [/"src": "([^"]+)"/g] : [];
  const links = forms.flatMap(form => [...text.matchAll(form)].map(m => new URL(m[1], address).href));
  // The pictures of the demo are named in its data, from the root.
  const pictures = /javascript/.test(type) ? [...text.matchAll(/"(demo\/[\w-]+\.(?:webp|png))"/g)].map(m => new URL(m[1], ROOT).href) : [];
  return [...links, ...pictures];
}
