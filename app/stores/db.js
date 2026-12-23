// The browser's own database, IndexedDB, behind a few promises: the log of
// every day, a drawer of settings, and entries a server has not received yet.
// When the browser does not allow it (some private windows) the same functions
// work on memory, so the app still runs until the window is closed.
// @ts-check
import { t } from '../lang.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {{day: string, event: DayEvent}} Row */
/** An entry on its way to a server, and the key of the link it was written with. `why` is filled in when the server refused it. @typedef {{id: string, address: string, key: string, day: string, event: DayEvent, why: string}} Parcel */

/**
 * @typedef {object} Db
 * @property {string} problem  a sentence when nothing survives closing the window, otherwise empty
 * @property {(key: string) => Promise<any>} get  a setting, undefined when there is none
 * @property {(key: string, value: any) => Promise<void>} set
 * @property {(key: string) => Promise<void>} remove
 * @property {() => Promise<string[]>} days  days with something in the log, oldest first
 * @property {(day: string) => Promise<DayEvent[]>} events
 * @property {(rows: Row[]) => Promise<void>} addEvents  all or none
 * @property {(day: string, change: (events: DayEvent[]) => DayEvent[]) => Promise<void>} changeDay  change entries of a day while nobody else can write to it
 * @property {(day: string) => Promise<void>} deleteDay
 * @property {(course: Course, days: Record<string, DayEvent[]>) => Promise<void>} replaceAll  all or none
 * @property {(address: string) => Promise<Parcel[]>} outbox
 * @property {(parcels: Parcel[]) => Promise<void>} putOutbox
 * @property {(ids: string[]) => Promise<void>} clearOutbox
 */

/** @type {Promise<Db>|undefined} */
let opened;
/** One database for the whole window. Never fails: see `problem`. @returns {Promise<Db>} */
export const openDb = () => opened ??= connect().then(diskDb, () => memoryDb(t('This browser does not let the page save anything, perhaps because the window is private. Everything entered here is gone when you close it.')));

/** @returns {Promise<IDBDatabase>} */
function connect() {
  return new Promise((ok, fail) => {
    const request = indexedDB.open('tee-sheepa', 1);
    request.onupgradeneeded = () => {
      // Every entry is a record of its own, so two windows can write at the same moment.
      request.result.createObjectStore('events', { keyPath: ['day', 'event.id'] });
      request.result.createObjectStore('settings');
      request.result.createObjectStore('outbox', { keyPath: 'id' });
    };
    request.onerror = () => fail(request.error);
    request.onsuccess = () => ok(request.result);
  });
}

/** An array sorts after every string, so this covers all entries of a day. @param {string} day */
const wholeDay = day => IDBKeyRange.bound([day], [day, []]);

/** @param {IDBDatabase} idb @returns {Db} */
function diskDb(idb) {
  /**
   * One transaction: the promise resolves when it is on the disk, with the result of the request that `work` returned.
   * @param {string[]} names @param {IDBTransactionMode} mode @param {(...stores: IDBObjectStore[]) => IDBRequest|void} work
   * @param {boolean} [more]  `work` writes again when it has read something
   * @returns {Promise<any>}
   */
  const run = (names, mode, work, more = false) => new Promise((ok, fail) => {
    // Chrome otherwise reports success a few seconds before a power cut can no longer hurt.
    const tx = idb.transaction(names, mode, { durability: 'strict' });
    const request = work(...names.map(n => tx.objectStore(n)));
    // That was all. Safari otherwise waits for a quiet moment, and an entry is lost when the page is closed right after it.
    if (mode === 'readwrite' && !more) tx.commit?.();
    tx.oncomplete = () => ok(request?.result);
    tx.onabort = () => fail(tx.error);
  });
  /** @type {Db} */
  const db = {
    problem: '',
    get: key => run(['settings'], 'readonly', s => s.get(key)),
    set: (key, value) => run(['settings'], 'readwrite', s => { s.put(value, key); }),
    remove: key => run(['settings'], 'readwrite', s => { s.delete(key); }),
    async days() {
      /** @type {string[]} */
      const days = [];
      await run(['events'], 'readonly', s => {
        const request = s.openKeyCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const [day] = /** @type {string[]} */ (cursor.key);
          days.push(day);
          cursor.continue([day, []]);
        };
      });
      return days;
    },
    events: async day => (await run(['events'], 'readonly', s => s.getAll(wholeDay(day)))).map((/** @type {Row} */ r) => r.event),
    addEvents: rows => run(['events'], 'readwrite', s => rows.forEach(row => s.put(row))),
    changeDay: (day, change) => run(['events'], 'readwrite', s => {
      const request = s.getAll(wholeDay(day));
      request.onsuccess = () => {
        const before = request.result.map((/** @type {Row} */ r) => r.event);
        for (const event of change(before)) if (!before.includes(event)) s.put({ day, event });
      };
    }, true),
    deleteDay: day => run(['events'], 'readwrite', s => { s.delete(wholeDay(day)); }),
    replaceAll: (course, days) => run(['events', 'settings'], 'readwrite', (events, settings) => {
      events.clear();
      for (const [day, list] of Object.entries(days)) for (const event of list) events.put({ day, event });
      settings.put(course, 'course');
    }),
    outbox: async address => (await run(['outbox'], 'readonly', s => s.getAll())).filter((/** @type {Parcel} */ p) => p.address === address),
    putOutbox: parcels => run(['outbox'], 'readwrite', s => parcels.forEach(p => s.put(p))),
    clearOutbox: ids => run(['outbox'], 'readwrite', s => ids.forEach(id => s.delete(id))),
  };
  const closed = () => { db.problem = t('The browser closed the storage of this page, perhaps for an update in another window. Reload the page.'); };
  idb.onclose = closed;
  // A newer version of the app in another window must not have to wait for this one.
  idb.onversionchange = () => { idb.close(); closed(); };
  return db;
}

/** The same on memory. Also used by the tests. @param {string} [problem] @returns {Db} */
export function memoryDb(problem = '') {
  /** @type {Map<string, any>} */
  const settings = new Map();
  /** @type {Map<string, Map<string, DayEvent>>} */
  const log = new Map();
  /** @type {Map<string, Parcel>} */
  const outbox = new Map();
  /** @param {string} day @param {DayEvent} event */
  const put = (day, event) => { log.set(day, (log.get(day) ?? new Map()).set(event.id, event)); };
  return {
    problem,
    get: async key => settings.get(key),
    set: async (key, value) => { settings.set(key, value); },
    remove: async key => { settings.delete(key); },
    days: async () => [...log.keys()].sort(),
    events: async day => [...(log.get(day)?.values() ?? [])],
    addEvents: async rows => rows.forEach(r => put(r.day, r.event)),
    changeDay: async (day, change) => change([...(log.get(day)?.values() ?? [])]).forEach(event => put(day, event)),
    deleteDay: async day => { log.delete(day); },
    replaceAll: async (course, days) => {
      log.clear();
      for (const [day, list] of Object.entries(days)) for (const event of list) put(day, event);
      settings.set('course', course);
    },
    outbox: async address => [...outbox.values()].filter(p => p.address === address),
    putOutbox: async parcels => parcels.forEach(p => { outbox.set(p.id, p); }),
    clearOutbox: async ids => ids.forEach(id => { outbox.delete(id); }),
  };
}
