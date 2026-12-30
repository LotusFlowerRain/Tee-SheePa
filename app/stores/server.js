// A server shared with other devices, see docs/api.md. What somebody records is
// on the screen at once and in an outbox on this device until the server has it,
// so a phone without a signal loses nothing.
// @ts-check
import { makeBackup } from '../../core/backup.js';
import { checkCourse } from '../../core/course.js';
import { checkEvent, inOrder } from '../../core/day.js';
import { courseIdOf } from '../host.js';
import { clock, flow, n, said, t } from '../lang.js';
import { Store } from './base.js';
import { openDb } from './db.js';

/** @typedef {import('./base.js').Course} Course */
/** @typedef {import('./base.js').DayEvent} DayEvent */
/** @typedef {import('./base.js').Role} Role */
/** @typedef {import('./db.js').Db} Db */
/** @typedef {import('./db.js').Parcel} Parcel */
/** The key and the url are only there right after the link was made. @typedef {{id: string, role: Role, name: string, createdAt: number, usedAt: number|null, me: boolean, key?: string, url?: string}} Link */

/** Pauses in milliseconds: between two questions, after somebody recorded something, and the longest one while the server does not answer. */
const EVERY = 15_000, SOON = 300, LONGEST = 60_000;
/** How long to wait for an answer. A whole backup takes longer than a few taps. */
const PATIENCE = 20_000, PATIENCE_BACKUP = 180_000, PATIENCE_BELL = 40_000;
/** The most events the server takes at once. */
const BATCH = 500;

/** The server said no, or could not be reached (status 0). The message is a sentence for people. */
export class ServerError extends Error {
  /** @param {number} status @param {string} message @param {boolean} [spoken] the sentence is the server's own, so it did look at the request */
  constructor(status, message, spoken = false) {
    super(message);
    this.status = status;
    this.spoken = spoken;
  }
}
const noConnection = () => new ServerError(0, t('The server cannot be reached. Try again in a moment.'));

/**
 * One request to a server.
 * @param {string} address '' when the page came from the server @param {string} key @param {string} method @param {string} path
 * @param {unknown} [body] @param {number} [patience] @param {Record<string, string>} [more] headers
 * @returns {Promise<any>}
 */
export async function request(address, key, method, path, body, patience = PATIENCE, more = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), patience);
  const json = body === undefined ? undefined : JSON.stringify(body);
  let status = 0, text = '';
  try {
    const res = await fetch(`${address}/api/${path}`, {
      method, body: json, signal: stop.signal, cache: 'no-store',
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}), ...more },
      // Lets the last tap get through when the phone goes into a pocket. Browsers allow this for small bodies only.
      keepalive: json !== undefined && json.length < 20_000,
    });
    status = res.status;
    text = await res.text();
  } catch { throw noConnection(); } finally { clearTimeout(timer); }
  let answer = null;
  try { answer = text ? JSON.parse(text) : {}; } catch { /* the sign-in page of a guest network, not our server */ }
  if (status >= 200 && status < 300) {
    if (!answer) throw noConnection();
    return answer;
  }
  if (status === 401) throw new ServerError(401, t('This link is no longer valid. Ask your manager for a new one.'));
  if (typeof answer?.error === 'string') throw new ServerError(status, answer.error, true);
  throw new ServerError(status, t('Server error ({status}).', { status }));
}

/** The server looked at the entry and does not want it, so sending it again is of no use. @param {unknown} e */
const isRefusal = e => e instanceof ServerError && e.spoken && [400, 403, 413, 422].includes(e.status);

export class ServerStore extends Store {
  kind = /** @type {const} */ ('server');
  /** The least there is, until the server says more. @type {Role} */
  role = 'display';
  /** Entries the server did not accept, with its reason. They stay until forgetRefused(). @type {{event: DayEvent, day: string, why: string}[]} */
  refused = [];
  /** The server answered at least once and knows this key. */
  joined = false;
  /** The server said that it does not know this key. */
  expired = false;
  /** There is no server at this address, only a website. */
  absent = false;

  #opening;
  /** @type {Db} */
  #db = /** @type {any} */ (null);
  /** What the server has for the day on screen. @type {Map<string, DayEvent>} */
  #known = new Map();
  /** @type {Parcel[]} */
  #outbox = [];
  /** Where we are in the server's log. gen is null until the whole day was loaded. @type {{gen: number|null, seq: number}} */
  #place = { gen: null, seq: 0 };
  #rev = 0;
  /** Counts the days that were opened, to recognise an answer that comes too late. */
  #turn = 0;
  /** What to add to the clock of this device. */
  #offset = 0;
  #today = '';
  /** @type {number|null} */
  #heardAt = null;
  /** @type {unknown} */
  #trouble = null;
  #failures = 0;
  /** The outbox could not be written to the disk. */
  #memoryOnly = false;
  /** Entries are on their way to the disk. */
  #writing = 0;
  /** @type {Promise<void>} */
  #round = Promise.resolve();
  /** @type {Promise<void>|null} */
  #next = null;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  #timer;
  #closed = false;
  /** The question that stays open until a golfer checks in. */
  #listening = false;
  #onVisibility = () => { if (!document.hidden || this.#unsent.length) void this.sync(); };
  /** The first request after this event often fails, because the phone is still connecting. Then the next one comes soon, and not after the long pause of before. */
  #onOnline = () => { this.#failures = 0; void this.sync(); };

  /** @param {{address: string, key: string, db?: Db}} options address is '' when the page came from the server itself */
  constructor({ address, key, db }) {
    super();
    this.address = address;
    this.key = key;
    this.#opening = db;
  }

  /** Show what this device remembers, and ask the server. Waits for the answer only when nothing is remembered. */
  async open() {
    this.#db = this.#opening ?? await openDb();
    this.#memoryOnly = this.#db.problem !== '';
    this.#outbox = await this.#db.outbox(this.address);
    const memory = await this.#db.get('server');
    if (memory?.address === this.address && memory.key === this.key) {
      ({ course: this.course, rev: this.#rev, role: this.role, me: this.me, offset: this.#offset } = memory);
    }
    this.day = this.#today = this.today;
    const saved = this.course && await this.#db.get('serverDay');
    // Another window may be open on another server.
    if (saved?.address === this.address && saved.day === this.day) {
      this.#place = saved.place;
      this.#heardAt = saved.heardAt;
      this.#known = new Map(saved.events.map((/** @type {DayEvent} */ e) => [e.id, e]));
    }
    this.#show();
    document.addEventListener('visibilitychange', this.#onVisibility);
    addEventListener('online', this.#onOnline);
    const first = this.sync();
    if (!this.course) await first;
    return this;
  }
  close() {
    this.#closed = true;
    clearTimeout(this.#timer);
    document.removeEventListener('visibilitychange', this.#onVisibility);
    removeEventListener('online', this.#onOnline);
  }

  /** The server's clock: a phone that is an hour off would put everybody on the wrong hole. */
  now() { return Date.now() + this.#offset; }

  /** @param {DayEvent[]} events */
  async keep(events) {
    const parcels = events.map(event => ({ id: event.id, address: this.address, key: this.key, day: this.day, event, why: '' }));
    this.#outbox.push(...parcels);
    this.#show();
    this.#plan(SOON);
    this.#writing++;
    try { await this.#db.putOutbox(parcels); } catch { this.#memoryOnly = true; this.#report(); }
    this.#writing--;
  }
  get atRisk() { return this.#unsent.length > 0 && (this.#memoryOnly || this.#writing > 0); }
  /** Change the course for everybody. Throws a sentence when somebody else was faster or there is no connection. @param {Course} course */
  async saveCourse(course) {
    const clean = checkCourse(course);
    try {
      this.#rev = (await this.#call('PUT', 'course', { course: clean, rev: this.#rev })).rev;
    } catch (e) {
      if (/** @type {ServerError} */ (e).status === 409) await this.sync();
      throw e;
    }
    this.course = clean;
    const moved = this.#followDay(); // another time zone can mean another day
    this.changed();
    await this.#remember();
    if (moved) await this.sync();
  }
  /** @param {string} day */
  async openDay(day) {
    this.#goTo(day);
    await this.sync();
  }
  /** @returns {Promise<string[]>} */
  async days() { return (await this.#call('GET', 'days')).days.map((/** @type {{day: string}} */ d) => d.day); }
  /** @param {string} day */
  async read(day) {
    if (day === this.day && this.#place.gen !== null) return this.events;
    const known = readEvents((await this.#call('GET', `sync?${new URLSearchParams({ day, rev: String(this.#rev) })}`)).events);
    return this.#withOutbox(day, new Map(known.map(e => [e.id, e])));
  }
  /** @param {string} day */
  async deleteDay(day) {
    await this.#call('DELETE', `days/${day}`);
    if (day === this.day) await this.openDay(day);
  }

  /** The person has read which entries were refused. */
  async forgetRefused() {
    const ids = this.#outbox.filter(p => p.why).map(p => p.id);
    this.#outbox = this.#outbox.filter(p => !p.why);
    this.#show();
    await this.#db.clearOutbox(ids);
  }

  /** @returns {Promise<Link[]>} */
  async links() { return (await this.#call('GET', 'links')).links; }
  /** The answer has the address to send to that person. It cannot be shown again later. @param {Role} role @param {string} name @returns {Promise<Link>} */
  async addLink(role, name) {
    const link = await this.#call('POST', 'links', { role, name });
    return { ...link, url: this.link(link.key) };
  }
  /** @param {string} id */
  async removeLink(id) { await this.#call('DELETE', `links/${encodeURIComponent(id)}`); }
  /** The link that opens this course with a key. @param {string} [key] its own when there is none */
  link(key = this.key) { return `${this.#site}#k=${this.#id}${key}`; }
  /** The page that golfers open. With a group, they do not have to choose their tee time. @param {string} code @param {string} [group] */
  roundLink(code, group) { return `${this.#site}round.html#${this.#id}${code}${group ? `.${group}` : ''}`; }
  /** The code on the poster, null while sharing is switched off. @returns {Promise<string|null>} */
  async phoneCode() { return (await this.#call('GET', 'phones')).code; }
  /** Switch sharing on, or replace the code. @returns {Promise<string>} */
  async newPhoneCode() { const { code } = await this.#call('POST', 'phones'); await this.sync(); return code; }
  /** Switch sharing off. Every phone is disconnected. */
  async closePhones() { await this.#call('DELETE', 'phones'); await this.sync(); }
  /** Disconnect the phones of one group. @param {string} group */
  async dropPhones(group) { await this.#call('DELETE', `phones/${encodeURIComponent(group)}`); await this.sync(); }
  /** @param {string} id @param {{group: string, name: string}} to */
  async placePhone(id, to) {
    // The group may have been added a moment ago. Then the server has to hear of it first.
    if (this.#unsent.length) await this.sync();
    await this.#call('PUT', `phones/${encodeURIComponent(id)}`, to);
    await this.sync();
  }
  /** @param {string} id */
  async dropPhone(id) { return this.dropPhones(id); }
  /** On the shared server, and not on one of the course's own. */
  get hosted() { return courseIdOf(this.address) !== ''; }
  /** Take the course off the shared server, with everything about it. */
  async erase() { await this.#call('DELETE', 'course'); }
  /** Disconnect all phones that nobody has given a name. */
  async dropWaiting() { await this.dropPhones('waiting'); }
  /** Everything on the server, in the format of core/backup.js. @returns {Promise<import('../../core/backup.js').Backup>} */
  async backup() { return this.#call('GET', 'backup', undefined, PATIENCE_BACKUP); }
  /** Replace the course and all days on the server. @param {{course: Course, days: Record<string, DayEvent[]>, savedAt: number|null}} backup what readBackup() returned */
  async restore({ course, days, savedAt }) {
    await this.#call('POST', 'restore', makeBackup({ course, days, savedAt: savedAt ?? undefined }), PATIENCE_BACKUP);
    await this.openDay(this.today);
  }

  /** Send what is waiting, then ask what is new. During a round, a second wish means one more round after it. @returns {Promise<void>} */
  sync() {
    clearTimeout(this.#timer);
    if (this.#closed) return Promise.resolve();
    // A round that broke must not stop the ones after it.
    this.#next ??= this.#round = this.#round.catch(() => {}).then(() => { this.#next = null; return this.#run(); });
    return this.#next;
  }

  /** The folder with the pages. The shared server has the same pages for all courses, and golfers get those of this site. */
  get #site() { return this.hosted ? new URL('./', document.baseURI).href : `${this.address || location.origin}/`; }
  get #id() { return this.hosted ? `${courseIdOf(this.address)}/` : ''; }
  get #unsent() { return this.#outbox.filter(p => !p.why); }
  /** @param {string} method @param {string} path @param {unknown} [body] @param {number} [patience] */
  #call(method, path, body, patience) { return request(this.address, this.key, method, path, body, patience); }

  /** @param {number} pause */
  #plan(pause) {
    clearTimeout(this.#timer);
    if (!this.#closed) this.#timer = setTimeout(() => { void this.sync(); }, pause);
  }

  async #run() {
    if (this.#closed) return;
    this.#followDay();
    try {
      // A server that chokes on an entry can still tell what the others did.
      const unsent = await this.#send(this.#unsent).then(() => null, e => { if (!e.status || e.status === 401) throw e; return e; });
      await this.#ask();
      if (this.#followDay()) await this.#ask(); // the first answer brought the time zone and the right time
      if (unsent) throw unsent;
      this.#failures = 0;
      this.#trouble = null;
    } catch (e) {
      if (!(e instanceof ServerError)) console.error(e);
      this.#failures++;
      this.#trouble = e;
      this.absent = !this.joined && e instanceof ServerError && e.status === 404;
      if (e instanceof ServerError && e.status === 401) await this.#forget();
    }
    const waiting = this.#unsent.length > 0;
    // When nobody is looking and nothing is waiting, the page asks again when it is opened.
    if (waiting || !document.hidden) this.#plan(this.#failures ? Math.min(LONGEST, 1000 * 2 ** this.#failures) : waiting ? SOON : EVERY);
    this.#report(); // last, so that a screen that breaks does not stop the questions
  }

  /** @param {Parcel[]} parcels */
  async #send(parcels) {
    for (const day of new Set(parcels.map(p => p.day))) {
      const list = parcels.filter(p => p.day === day);
      for (let i = 0; i < list.length; i += BATCH) await this.#deliver(day, list.slice(i, i + BATCH));
    }
  }
  /** The server takes all or nothing. When it refuses, halves are tried until the bad entries stand alone. @param {string} day @param {Parcel[]} parcels @returns {Promise<void>} */
  async #deliver(day, parcels) {
    try {
      const answer = await this.#call('POST', 'events', { day, events: parcels.map(p => p.event) });
      if (typeof answer.seq !== 'number') throw noConnection(); // not our server, so nothing is stored
    } catch (e) {
      if (!isRefusal(e)) throw e;
      if (parcels.length > 1) {
        const half = Math.ceil(parcels.length / 2);
        await this.#deliver(day, parcels.slice(0, half));
        return this.#deliver(day, parcels.slice(half));
      }
      const [parcel] = parcels;
      if (parcel.key !== this.key && /** @type {ServerError} */ (e).status === 403) {
        // Written with another link that may do more. It stays on the disk until that one is opened again.
        this.#outbox = this.#outbox.filter(p => p !== parcel);
        this.#show();
        return;
      }
      parcel.why = /** @type {ServerError} */ (e).message;
      this.#show();
      await this.#db.putOutbox(parcels).catch(() => {});
      return;
    }
    if (day === this.day) for (const p of parcels) if (!this.#known.has(p.id)) this.#known.set(p.id, p.event);
    this.#outbox = this.#outbox.filter(p => !parcels.includes(p));
    // When this fails they are sent again next time, which does no harm.
    await this.#db.clearOutbox(parcels.map(p => p.id)).catch(() => {});
  }

  async #ask() {
    const { day } = this, turn = this.#turn, { gen, seq } = this.#place;
    const question = new URLSearchParams({ day, rev: String(this.#rev), ...(gen === null ? {} : { since: String(seq), gen: String(gen) }) });
    const sentAt = Date.now();
    // From another site the browser would ask for permission first, once for each new address. So the address stays the same there.
    const a = this.address ? await request(this.address, this.key, 'GET', 'sync', undefined, PATIENCE, { 'x-ask': String(question) }) : await this.#call('GET', `sync?${question}`);
    if (typeof a.now !== 'number' || !Array.isArray(a.events)) throw noConnection();
    if (this.#closed) return; // the server may have been forgotten in the meantime, so nothing is remembered any more
    this.#offset = Math.round(a.now - (sentAt + Date.now()) / 2);
    this.#heardAt = a.now;
    // Also once per visit, because the clock of this device may have been changed since the last one.
    const isNew = !this.joined || a.course || a.rev !== this.#rev || a.me.role !== this.role || a.me.name !== this.me;
    if (a.course) this.course = checkCourse(a.course);
    else if (a.rev === 0) this.course = null;
    this.#rev = a.rev;
    this.role = a.me.role;
    this.me = a.me.name;
    this.joined = true;
    this.expired = false;
    void this.#listen();
    if (isNew) await this.#remember();

    this.phones = a.phones ?? []; // those of today, whatever day is on the screen
    this.code = a.code;
    if (turn !== this.#turn) return; // somebody opened another day in the meantime
    this.live = a.live;
    if (!a.full && !a.events.length) return;
    if (a.full) this.#known.clear();
    for (const e of readEvents(a.events)) this.#known.set(e.id, e);
    this.#place = { gen: a.gen, seq: a.seq };
    this.#show();
    if (this.isToday) await this.#db.set('serverDay', { address: this.address, day, place: this.#place, heardAt: this.#heardAt, events: [...this.#known.values()] }).catch(() => {});
  }

  /**
   * Hear at once that somebody has checked in, also while the window is behind others. The
   * usual questions go on beside it. So when this one fails, everything comes a few seconds later.
   */
  async #listen() {
    if (this.#listening || !['manager', 'shop'].includes(this.role)) return;
    this.#listening = true;
    let rung = '';
    while (!this.#closed && this.joined) {
      const before = Date.now();
      try {
        const answer = await request(this.address, this.key, 'GET', `bell?${new URLSearchParams({ since: rung })}`, undefined, PATIENCE_BELL);
        if (typeof answer.rung !== 'number') break; // an older server
        if (rung !== '' && String(answer.rung) !== rung) await this.sync();
        rung = String(answer.rung);
        // The shared server says itself when it wants to be asked again, see bell() in server/app.js.
        if (typeof answer.pause === 'number') { await new Promise(done => { setTimeout(done, answer.pause); }); continue; }
        if (Date.now() - before > 1000) continue;
      } catch (e) { if (e instanceof ServerError && [401, 403, 404].includes(e.status)) break; }
      await new Promise(done => { setTimeout(done, rung === '' ? 200 : 2000); });
    }
    this.#listening = false;
  }

  /** What a phone needs to start without a signal. */
  async #remember() {
    const { address, key, course, role, me } = this;
    await this.#db.set('server', { address, key, course, role, me, rev: this.#rev, offset: this.#offset }).catch(() => {});
  }
  /** This device may not see the day any more. The outbox stays, a new link can still deliver it. */
  async #forget() {
    this.joined = false;
    this.expired = true;
    this.#place = { gen: null, seq: 0 }; // if it was a mistake, the whole day is loaded and kept again
    await this.#db.remove('server').catch(() => {});
    await this.#db.remove('serverDay').catch(() => {});
  }

  /** @param {string} day */
  #goTo(day) {
    this.#turn++;
    this.day = day;
    this.#place = { gen: null, seq: 0 };
    this.#known = new Map();
    this.#show();
  }
  /** After midnight the board moves on by itself, unless somebody is looking at another day. Returns whether it did. */
  #followDay() {
    const { today } = this;
    if (today === this.#today) return false;
    const follow = this.day === this.#today;
    this.#today = today;
    if (follow) this.#goTo(today);
    return follow;
  }

  /** @param {string} day @param {Map<string, DayEvent>} known */
  #withOutbox(day, known) {
    return inOrder([...known.values(), ...this.#unsent.filter(p => p.day === day && !known.has(p.id)).map(p => p.event)]);
  }
  #show() {
    this.events = this.#withOutbox(this.day, this.#known);
    this.refused = this.#outbox.filter(p => p.why);
    this.#report();
  }

  #report() {
    this.health = this.#describe();
    this.changed();
  }
  /** @returns {Store['health']} */
  #describe() {
    const trouble = this.#trouble, waiting = this.#unsent.length;
    const entries = waiting ? n(waiting, '1 entry is pending sync.', '{n} entries are pending sync.') : '';
    const say = (/** @type {string[]} */ ...text) => flow(text.filter(Boolean));
    if (trouble instanceof ServerError && trouble.status === 401) return { state: 'problem', text: say(said(trouble.message), entries) };
    if (this.refused.length) {
      const { why } = this.refused[this.refused.length - 1];
      return { state: 'problem', text: say(n(this.refused.length, '1 entry was rejected: {why}', '{n} entries were rejected. Most recent: {why}', { why: said(why) })) };
    }
    if (!trouble && !waiting) return { state: 'ok', text: t('Saved on the server.') };
    const stay = waiting && this.#memoryOnly ? t('Keep this page open until they are synced.') : '';
    const short = trouble ? (waiting ? t('Offline, {n} pending', { n: waiting }) : t('Offline')) : t('{n} pending', { n: waiting });
    if (!trouble) return { state: 'waiting', short, text: say(entries, stay) };
    const what = trouble instanceof ServerError && !trouble.status ? t('No connection.') : said(/** @type {Error} */ (trouble).message);
    const since = this.#heardAt && this.course ? t('Last update at {time}.', { time: clock(this.#heardAt, this.course.tz) }) : '';
    return { state: 'waiting', short, text: say(what, entries, stay, since) };
  }
}

/** One event from a newer server that this app does not know must not hide the rest. @param {unknown[]} list */
function readEvents(list) {
  return list.flatMap(raw => { try { return [checkEvent(raw)]; } catch { return []; } });
}
