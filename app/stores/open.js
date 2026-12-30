// Decides where the data of this window comes from: a server, this browser, or
// the demo. The set up screen changes that with the functions below.
// @ts-check
import { courseAddress, courseIdOf, hostAddress, readKey } from '../host.js';
import { makeBackup } from '../../core/backup.js';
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
    const store = await new ServerStore(readKey(key)).open();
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
  // Without an account the link is all a manager has, so the television of the neighbours must not take its place either.
  return store.joined && (known.role !== 'manager' || store.role === 'manager');
}

/**
 * Connect this browser to a server. Throws a sentence when that does not work.
 * @param {string} address  as people type it, a whole link is fine too @param {string} [key] @param {Drawer|null} [storage]
 */
export async function connect(address, key = '', storage = drawer()) {
  const place = readAddress(address);
  const used = key.trim() || place.key;
  if (!used) throw new Error(t('Paste the complete link, including everything after #.'));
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

/** A course that was made on the shared server while the connection broke. It is used the next time, or nobody could delete it. */
const HALF = 'tee-sheepa:half';
/** Bytes, a little less than the shared server takes at once, see HOSTED_RESTORE in server/app.js. */
const MOST = 5_800_000;

/**
 * Put the course of this browser on the shared server, with every day in its log. From then on golfers can check
 * in, and other devices can open the board. Throws a sentence when that does not work. Then this browser goes on as before.
 * `left`: older days that did not fit.
 * @param {LocalStore} local @param {Drawer|null} [storage]
 */
export async function goOnline(local, storage = drawer()) {
  // Another window may have done it already.
  const known = recall(storage);
  if (known && courseIdOf(known.address)) return Object.assign(await new ServerStore(known).open(), { left: 0 });
  const { course, days, savedAt } = await local.backup();
  if (!course) throw new Error(t('Set up your course first.'));
  /** @type {{address: string, key: string}|null} */
  let place = null;
  try { place = JSON.parse(storage?.getItem(HALF) ?? 'null'); } catch { /* there was none */ }
  if (!place) {
    const { id, key } = await request(hostAddress(), '', 'POST', 'courses', { name: '' });
    place = { address: courseAddress(id), key };
    try { storage?.setItem(HALF, JSON.stringify(place)); } catch { /* then it is only not used again */ }
  }
  // The shared server takes the newest days up to a size. The others stay here, and in a backup.
  const kept = Object.entries(days).sort(([a], [b]) => (a < b ? 1 : -1));
  const size = (/** @type {unknown} */ x) => new TextEncoder().encode(JSON.stringify(x)).length;
  let room = MOST - size(course);
  const fits = kept.filter(([, events]) => (room -= size(events) + 20) > 0), left = kept.length - fits.length;
  try { await request(place.address, place.key, 'POST', 'restore', makeBackup({ course, days: Object.fromEntries(fits), savedAt: savedAt ?? undefined }), 180_000); } catch (e) {
    if ([401, 404].includes(/** @type {any} */ (e).status)) try { storage?.removeItem(HALF); } catch { /* nothing to forget */ }
    throw e;
  }
  const store = new ServerStore(place);
  remember(storage, Object.assign(store, { role: 'manager' }));
  try { storage?.removeItem(HALF); } catch { /* it is the same course */ }
  return Object.assign(await store.open(), { left });
}

/** Tells when another window of this browser has connected to a server. @param {() => void} fn */
export const onMoved = fn => addEventListener('storage', e => { if (e.key === PLACE && e.newValue) fn(); });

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
  } catch { throw new Error(t('Enter a valid address, for example https://golf.example.com')); }
  const address = url.origin + url.pathname.replace(/\/+$/, ''), typedKey = /^#k=([^&]+)/.exec(url.hash)?.[1] ?? '', shared = readKey(typedKey);
  if (shared.address) return shared;
  return { address: address === globalThis.location?.origin ? '' : address, key: typedKey };
}
