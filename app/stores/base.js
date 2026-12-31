// What every screen reads from and writes to. There are three kinds: the demo,
// this browser only, and a server shared with other devices.
// @ts-check
import { newId } from '../../core/day.js';
import { dayKey } from '../../core/time.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {import('../../core/types.d.ts').LiveFix} LiveFix */
/** @typedef {import('../../core/types.d.ts').PhoneDot} PhoneDot */
/** @typedef {'manager'|'shop'|'marshal'|'display'} Role */

/** An event as a screen writes it. The store adds the id, the time and the author. @typedef {{type: DayEvent['type'], at?: number} & Record<string, any>} NewEvent */

export class Store {
  /** @type {'demo'|'local'|'server'} */
  kind = 'local';
  /** @type {Role} */
  role = 'manager';
  /** Name of the person on this device, written into the log. */
  me = '';
  /** @type {Course|null} */
  course = null;
  /** The day on screen, "2026-12-22" at the course. */
  day = '';
  /** @type {DayEvent[]} */
  events = [];
  /** @type {Record<string, LiveFix>} */
  live = {};
  /** Golfers who have checked in with their own phone for this round. @type {PhoneDot[]} */
  phones = [];
  /** What the header says about saving: all is well, waiting for a connection, or a problem in words. `short` is for a phone. @type {{state: 'ok'|'waiting'|'problem', text: string, short?: string}} */
  health = { state: 'ok', text: '' };

  /** @type {Set<() => void>} */
  #listeners = new Set();
  /** @param {() => void} fn */
  subscribe(fn) { this.#listeners.add(fn); return () => { this.#listeners.delete(fn); }; }
  /** A mistake in a screen must not keep an entry from being saved. */
  changed() { for (const f of this.#listeners) try { f(); } catch (e) { console.error(e); } }

  now() { return Date.now(); }
  /** Today at the course. */
  get today() { return dayKey(this.now(), this.course?.tz ?? 'UTC'); }
  get isToday() { return this.day === this.today; }

  /** Write something into the log of the day on screen. Returns the id, so it can be undone. @param {NewEvent} e @returns {string} */
  record(e) { return this.recordAll([e])[0]; }
  /** The same for several entries that belong together, like a tee sheet: all of them are saved, or none. @param {NewEvent[]} list @returns {string[]} */
  recordAll(list) {
    const at = this.now();
    const events = list.map(e => /** @type {DayEvent} */ ({ id: newId(at), at, ...(this.me ? { by: this.me } : {}), ...e }));
    this.events = [...this.events, ...events];
    this.changed();
    void this.keep(events);
    return events.map(e => e.id);
  }
  /** @param {string} id */
  undo(id) { this.record({ type: 'undo', ref: id }); }

  /** What the code for the counter opens. Null while checking in is switched off, undefined while that is not known. @type {string|null|undefined} */
  code = undefined;
  /** Phones that have checked in and wait for a name, the first one first. */
  get waiting() { return this.phones.filter(p => p.group === null).sort((a, b) => a.joined - b.joined); }
  /** Say whose phone it is, and with which group they play. Throws a sentence when that does not work. @param {string} _id @param {{group: string, name: string}} _to @returns {Promise<void>} */
  async placePhone(_id, _to) {}
  /** Disconnect one phone. @param {string} _id @returns {Promise<void>} */
  async dropPhone(_id) {}

  /** Something would be lost if the window were closed now. */
  get atRisk() { return false; }
  /** Save new events. @param {DayEvent[]} _events @returns {Promise<void>} */
  async keep(_events) {}
  /** @param {Course} course @returns {Promise<void>} */
  async saveCourse(course) { this.course = course; this.changed(); }
  /** @param {string} day @returns {Promise<void>} */
  async openDay(day) { this.day = day; this.changed(); }
  /** Days with something in the log, newest first. @returns {Promise<string[]>} */
  async days() { return this.day ? [this.day] : []; }
  /** The log of another day, for reports. @param {string} day @returns {Promise<DayEvent[]>} */
  async read(day) { return day === this.day ? this.events : []; }
  close() {}
}
