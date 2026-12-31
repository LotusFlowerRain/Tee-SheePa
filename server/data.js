// What the server stores, as tables and queries. It speaks SQL through three
// small functions, so the same code runs on node:sqlite and in a Cloudflare
// Durable Object. Every written row and every index counts against the free
// quota there: tables have no hidden row number, and there is one index.
// @ts-check
import { eraseNames } from '../core/day.js';

/** @typedef {import('../core/types.d.ts').Course} Course */
/** @typedef {import('../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {import('../core/types.d.ts').LiveFix} LiveFix */
/** @typedef {import('../core/types.d.ts').LonLat} LonLat */

/**
 * The database as this file sees it.
 * @typedef {{
 *   all(sql: string, ...values: (string|number|null)[]): any[],
 *   run(sql: string, ...values: (string|number|null)[]): void,
 *   transaction<T>(fn: () => T): T,
 * }} Sql
 */

/** @typedef {'manager'|'shop'|'marshal'|'display'} Role */
/** @typedef {{id: string, role: Role, name: string, createdAt: number, usedAt: number|null}} Link */
/** `seq` counts the events of the day, `gen` counts how often its log was replaced. @typedef {{gen: number, seq: number, groups: number, named: boolean}} DayInfo */
/** What following a group needs between two positions, see server/follow.js. @typedef {import('./follow.js').Job} Job */
/**
 * The phone of a golfer for one round. Only the hash of its key is kept. `number` is what the phone shows until
 * the pro shop has said whose it is, and `group` is null until then. The last four never get into the
 * database: when it was heard, where it is, since when it has been about there, and whether it belongs to
 * the first phone of its group: the pro shop has said so, or they were seen together. Neither do `denied`, when the
 * golfer has not allowed the location, and `from`, the address it checked in from, against jokes with the public code.
 * @typedef {{hash: string, id: string, number: number, name: string, group: string|null, joined: number, start: number, until: number, at: number|null, point: LonLat|null, still: {at: number, point: LonLat}|null, known: boolean, denied?: boolean, from?: string}} Phone
 */
/** What the phones of one group say together. `lead` is the one that is followed, `due` when their round should be over, and `wrote` what each of them has put into the log. @typedef {{group: string, lead: string|null, heardAt: number|null, due: number, fix: LiveFix|null, job: Job|null, wrote: {event: string, phone: string|null}[]}} Party */

const TABLES = [
  'CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS link (hash TEXT PRIMARY KEY, id TEXT, role TEXT, name TEXT, created_at INTEGER, used_at INTEGER) WITHOUT ROWID',
  'CREATE TABLE IF NOT EXISTS day (day TEXT PRIMARY KEY, gen INTEGER, seq INTEGER, groups INTEGER, named INTEGER) WITHOUT ROWID',
  // `link` says who wrote the event. A marshal may only undo their own.
  'CREATE TABLE IF NOT EXISTS event (day TEXT, seq INTEGER, id TEXT, link TEXT, body TEXT, PRIMARY KEY (day, seq)) WITHOUT ROWID',
  'CREATE UNIQUE INDEX IF NOT EXISTS event_id ON event (day, id)',
  'CREATE TABLE IF NOT EXISTS golfer (hash TEXT PRIMARY KEY, id TEXT, number INTEGER, name TEXT, grp TEXT, joined INTEGER, start INTEGER, until INTEGER) WITHOUT ROWID',
  // From version 1.0. What was in them lasted for a round at most.
  'DROP TABLE IF EXISTS tracker',
  'DROP TABLE IF EXISTS phone',
];

const parsed = (/** @type {string|null} */ text) => (text === null ? null : JSON.parse(text));
const written = (/** @type {unknown} */ value) => (value === null ? null : JSON.stringify(value));

export class Data {
  #sql;
  /** The course is on the shared server, see server/host.js. */
  hosted = false;
  /** Where phones are is only known since then. */
  startedAt = 0;
  /** The course is large and rarely changes, so it is read once. @type {{course: Course|null, rev: number}|null} */
  #course = null;
  /** By the hash of their key. Every question from a screen and every position needs all of them, and Cloudflare counts the rows. So they are read once as well. @type {Map<string, Phone>|null} */
  #phones = null;
  /** What the phones of a group say together, by group. @type {Map<string, Party>} */
  #parties = new Map();
  /** When play was stopped on a day. Every position needs it, see stopsOf() in server/follow.js. @type {{day: string, list: import('../core/types.d.ts').Hold[]}|null} */
  stops = null;

  /** @param {Sql} sql */
  constructor(sql) {
    this.#sql = sql;
    for (const table of TABLES) sql.run(table);
  }

  /** All of it happens or none. @template T @param {() => T} fn @returns {T} */
  transaction(fn) {
    const phones = this.#phones && new Map(this.#phones), parties = new Map(this.#parties);
    try { return this.#sql.transaction(fn); } catch (error) {
      this.#course = this.stops = null;
      this.#phones = phones;
      this.#parties = parties;
      throw error;
    }
  }

  /** @param {string} name @returns {string|number|null} */
  meta(name) { return this.#sql.all('SELECT value FROM meta WHERE name = ?', name)[0]?.value ?? null; }
  /** @param {string} name @param {string|number|null} value */
  setMeta(name, value) { this.#sql.run('INSERT INTO meta VALUES (?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', name, value); }

  // The course

  /** `rev` is 0 until there is a course. */
  course() {
    this.#course ??= { course: parsed(/** @type {string|null} */ (this.meta('course'))), rev: Number(this.meta('rev') ?? 0) };
    return this.#course;
  }
  /** @param {Course} course */
  saveCourse(course) {
    const rev = this.course().rev + 1;
    this.setMeta('course', written(course));
    this.setMeta('rev', rev);
    this.#course = { course, rev };
    return rev;
  }

  // Links

  /** @param {any} r @returns {Link} */
  #link = r => ({ id: r.id, role: r.role, name: r.name, createdAt: r.created_at, usedAt: r.used_at });
  links() { return this.#sql.all('SELECT * FROM link ORDER BY created_at, id').map(this.#link); }
  /** @param {string} hash */
  linkByHash(hash) { return this.#sql.all('SELECT * FROM link WHERE hash = ?', hash).map(this.#link)[0] ?? null; }
  /** @param {string} hash @param {Link} l */
  addLink(hash, l) { this.#sql.run('INSERT INTO link VALUES (?, ?, ?, ?, ?, ?)', hash, l.id, l.role, l.name, l.createdAt, l.usedAt); }
  /** @param {string} hash @param {number} at */
  useLink(hash, at) { this.#sql.run('UPDATE link SET used_at = ? WHERE hash = ?', at, hash); }
  /** @param {string} id */
  deleteLink(id) { this.#sql.run('DELETE FROM link WHERE id = ?', id); }

  // Days and their events

  /** @param {string} day @returns {DayInfo} */
  day(day) {
    const r = this.#sql.all('SELECT * FROM day WHERE day = ?', day)[0];
    return r ? { gen: r.gen, seq: r.seq, groups: r.groups, named: r.named === 1 } : { gen: 1, seq: 0, groups: 0, named: false };
  }
  /** @param {string} day @param {DayInfo} d */
  #saveDay(day, d) {
    this.#sql.run(
      'INSERT INTO day VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET gen = excluded.gen, seq = excluded.seq, groups = excluded.groups, named = excluded.named',
      day, d.gen, d.seq, d.groups, d.named ? 1 : 0,
    );
  }
  /** Days with something in the log, newest first. @returns {{day: string, groups: number}[]} */
  days() { return this.#sql.all('SELECT day, groups FROM day WHERE seq > 0 ORDER BY day DESC').map(r => ({ day: r.day, groups: r.groups })); }
  /** Days that may still hold names, older than the given one. @param {string} before @returns {string[]} */
  namedDays(before) { return this.#sql.all('SELECT day FROM day WHERE named = 1 AND day < ?', before).map(r => r.day); }

  /** In the order they arrived. @param {string} day @param {number} [since] @returns {DayEvent[]} */
  events(day, since = 0) {
    return this.#sql.all('SELECT id, body FROM event WHERE day = ? AND seq > ? ORDER BY seq', day, since).map(r => ({ id: r.id, ...JSON.parse(r.body) }));
  }
  /** Who wrote an event: the id of a link, null for the server itself, undefined when there is no such event. @param {string} day @param {string} id @returns {string|null|undefined} */
  author(day, id) { return this.#sql.all('SELECT link FROM event WHERE day = ? AND id = ?', day, id)[0]?.link; }

  /**
   * Add events to the end of a day. Returns the new `seq`.
   * @param {string} day @param {DayEvent[]} events @param {string|null} link @param {number} [groups] how many groups the day has now, when that changed
   */
  append(day, events, link, groups) {
    const d = this.day(day);
    if (events.some(e => /^(hold|undo)/.test(e.type))) this.stops = null;
    for (const { id, ...body } of events) this.#sql.run('INSERT INTO event VALUES (?, ?, ?, ?, ?)', day, ++d.seq, id, link, JSON.stringify(body));
    this.#saveDay(day, { ...d, groups: groups ?? d.groups, named: d.named || events.some(hasName) });
    return d.seq;
  }
  /** Take the names out of a day. @param {string} day */
  eraseNames(day) {
    const d = this.day(day);
    // Only bookings hold names, so only those rows are written again.
    for (const { id, ...body } of eraseNames(this.events(day).filter(hasName))) {
      this.#sql.run('UPDATE event SET body = ? WHERE day = ? AND id = ?', JSON.stringify(body), day, id);
    }
    this.#saveDay(day, { ...d, gen: d.gen + 1, named: false });
  }
  /** The row of the day stays, so that every device hears that its copy is out of date. @param {string} day */
  clearDay(day) {
    const d = this.day(day);
    if (!d.seq) return;
    this.stops = null;
    this.#sql.run('DELETE FROM event WHERE day = ?', day);
    this.#saveDay(day, { gen: d.gen + 1, seq: 0, groups: 0, named: false });
  }

  // Phones of golfers. The database knows whose phone it is, its group, and until
  // when. Where a phone is stays in memory: a position gets onto no disk, into no daily
  // copy and into no history of the host. After a restart the phones simply say it again.

  /** @returns {Map<string, Phone>} */
  #allPhones() {
    return this.#phones ??= new Map(this.#sql.all('SELECT * FROM golfer').map(r => [r.hash, { hash: r.hash, id: r.id, number: r.number, name: r.name, group: r.grp, joined: r.joined, start: r.start, until: r.until, at: null, point: null, still: null, known: false }]));
  }
  phones() { return [...this.#allPhones().values()].sort((a, b) => order(a.id, b.id)); }
  /** @param {string} hash */
  phoneByHash(hash) { return this.#allPhones().get(hash) ?? null; }
  /** @param {Phone} p */
  savePhone(p) {
    const old = this.phoneByHash(p.hash);
    if (old?.until !== p.until || old.start !== p.start || old.group !== p.group || old.name !== p.name) {
      this.#sql.run('INSERT INTO golfer VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET name = excluded.name, grp = excluded.grp, start = excluded.start, until = excluded.until', p.hash, p.id, p.number, p.name, p.group, p.joined, p.start, p.until);
    }
    this.#allPhones().set(p.hash, p);
  }
  /** @param {string} hash */
  deletePhone(hash) {
    this.#sql.run('DELETE FROM golfer WHERE hash = ?', hash);
    this.#allPhones().delete(hash);
  }

  /** Groups whose phones have said something since the server started. */
  parties() { return [...this.#parties.values()]; }
  /** @param {string} group */
  party(group) { return this.#parties.get(group) ?? null; }
  /** @param {Party} p */
  saveParty(p) { this.#parties.set(p.group, p); }
  /** The group and all its phones. @param {string} group */
  deleteParty(group) {
    this.#parties.delete(group);
    for (const p of this.phones()) if (p.group === group) this.deletePhone(p.hash);
  }

  /** All of them, with their names. */
  forgetPhones() {
    this.#sql.run('DELETE FROM golfer');
    this.#phones = null;
    this.#parties.clear();
  }

  // The pro shop wants to hear at once that somebody has checked in. Its screen leaves a
  // question open, and gets the answer as soon as the bell rings.

  /** Counts on from the start of the server, so that a screen notices when there was a new one. */
  rung = Date.now();
  /** @type {Set<() => void>} */
  #ears = new Set();
  ring() { this.rung++; for (const ear of this.#ears) ear(); }
  /** Until the bell rings, or for so many milliseconds. @param {number} most @returns {Promise<void>} */
  listen(most) {
    return new Promise(done => {
      const end = () => { clearTimeout(timer); this.#ears.delete(end); done(); };
      const timer = setTimeout(end, most);
      this.#ears.add(end);
    });
  }
}

/** @param {string} a @param {string} b */
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** @param {DayEvent} e */
function hasName(e) {
  const booking = e.type === 'group.add' ? e : e.type === 'group.edit' ? e.patch : null;
  return Boolean(booking?.name || booking?.note || booking?.players);
}
