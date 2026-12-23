// Decides where the data of this window comes from: a server, this browser, or
// the demo. The set up screen changes that with the functions below.
// @ts-check
import { t } from '../lang.js';
import { openDb } from './db.js';
import { DemoStore } from './demo.js';
import { LocalStore, eraseLeftNames } from './local.js';
import { ServerStore, request } from './server.js';

/** @typedef {import('./base.js').Store} Store */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** The server this browser belongs to. @typedef {{address: string, key: string, role: string}} Connection */
/** @typedef {Pick<globalThis.Storage, 'getItem'|'setItem'|'removeItem'>} Drawer */

/** Pages of other projects can share the same storage, so the name says whose it is. */
const PLACE = 'tee-sheepa:server';

/** Even looking at localStorage throws when the browser blocks it. @returns {Drawer|null} */
function drawer() {
  try { return localStorage; } catch { return null; }
}
/** @param {Drawer|null} storage @returns {Connection|null} */
function recall(storage) {
  try {
    const c = JSON.parse(storage?.getItem(PLACE) ?? 'null');
    return typeof c?.address === 'string' && typeof c.key === 'string' ? c : null;
  } catch { return null; }
}
/** @param {Drawer|null} storage @param {ServerStore} store */
function remember(storage, { address, key, role }) {
  try { storage?.setItem(PLACE, JSON.stringify({ address, key, role })); } catch { /* works until the window is closed */ }
}

/**
 * Open the right store for this window.
 * @param {{hash: string, pathname: string, search: string}} [location]
 * @param {Drawer|null} [storage]
 * @returns {Promise<Store>}
 */
export async function openStore(location = globalThis.location, storage = drawer()) {
  if (/^#\/demo\b/.test(location.hash)) return new DemoStore();
  const known = recall(storage);
  const key = /^#k=([^&]+)/.exec(location.hash)?.[1];
  if (key) {
    // Out of the address bar before anything else, so that it is not in a screenshot or a bookmark.
    history.replaceState(null, '', location.pathname + location.search);
    const store = await new ServerStore({ address: '', key }).open();
    if (shouldKeep(store, known)) remember(storage, store);
    return store;
  }
  if (known) {
    // A course that has moved to a server left its last days here. Their names go when they would have gone.
    void openDb().then(eraseLeftNames).catch(() => {});
    const store = await new ServerStore(known).open();
    if (store.joined) remember(storage, store); // the role, when the first visit had no signal
    return store;
  }
  if (await (await openDb()).get('course')) return new LocalStore().open();
  return new DemoStore();
}

/**
 * A key is shown only once, so one that works is not thrown away for one that
 * does not. A manager who tries a marshal's link stays the manager: the link
 * then counts for this window only.
 * @param {ServerStore} store @param {Connection|null} known
 */
function shouldKeep(store, known) {
  // One that never worked must not hide the course in this browser either. Without a signal nobody knows yet.
  if (!known) return !store.expired && !store.absent;
  if (known.key === store.key) return true;
  return store.joined && (known.role !== 'manager' || known.address !== store.address || store.role === 'manager');
}

/**
 * Connect this browser to a server. Throws a sentence when that does not work.
 * @param {string} address  as people type it, a whole link is fine too @param {string} [key] @param {Drawer|null} [storage]
 */
export async function connect(address, key = '', storage = drawer()) {
  const place = readAddress(address);
  const used = key.trim() || place.key;
  if (!used) throw new Error(t('Paste the whole link, the part after # belongs to it.'));
  // Asked for directly, so that a mistake has a reason and leaves everything as it was.
  await request(place.address, used, 'GET', `sync?${new URLSearchParams({ day: new Date().toISOString().slice(0, 10) })}`);
  const store = await new ServerStore({ address: place.address, key: used }).open();
  remember(storage, store);
  return store;
}

/** Become the manager of a new server. Throws a sentence when somebody was earlier. @param {string} address @param {string} name @param {Drawer|null} [storage] */
export async function claim(address, name, storage = drawer()) {
  const place = readAddress(address);
  const store = new ServerStore({ address: place.address, key: (await request(place.address, '', 'POST', 'claim', { name })).key });
  // Kept at once: the server does not give this key a second time.
  remember(storage, Object.assign(store, { role: 'manager' }));
  return store.open();
}

/** Forget the server and what it told this browser. Entries that were not sent stay, for the next time. @param {Drawer|null} [storage] */
export async function disconnect(storage = drawer()) {
  try { storage?.removeItem(PLACE); } catch { /* there was nothing to remember */ }
  const db = await openDb();
  await db.remove('server');
  await db.remove('serverDay');
}

/** Keep a course in this browser, without a server. @param {Course} course @param {Drawer|null} [storage] */
export async function startLocal(course, storage = drawer()) {
  const store = await new LocalStore().open();
  await store.saveCourse(course);
  await disconnect(storage);
  return store;
}

/** "golf.example", "https://golf.example/" or a link with a key. '' is the server this page came from. @param {string} text */
function readAddress(text) {
  const typed = text.trim();
  if (!typed) return { address: '', key: '' };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch { throw new Error(t('This is not an address. It looks like https://golf.example.com')); }
  const address = url.origin + url.pathname.replace(/\/+$/, '');
  return { address: address === globalThis.location?.origin ? '' : address, key: /^#k=([^&]+)/.exec(url.hash)?.[1] ?? '' };
}
