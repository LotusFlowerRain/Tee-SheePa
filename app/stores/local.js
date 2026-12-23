// Everything in this browser, without a server. All windows of the browser show
// the same board: the television in the bar follows the computer at the desk.
// @ts-check
import { makeBackup } from '../../core/backup.js';
import { checkCourse } from '../../core/course.js';
import { eraseNames, inOrder } from '../../core/day.js';
import { HOUR, addDays, dayKey } from '../../core/time.js';
import { t } from '../lang.js';
import { download, mayWrite, pickFile, writeFile } from './backup-file.js';
import { Store } from './base.js';
import { openDb } from './db.js';

/** @typedef {import('./base.js').Course} Course */
/** @typedef {import('./base.js').DayEvent} DayEvent */
/** @typedef {import('./db.js').Db} Db */
/** @typedef {import('./db.js').Row} Row */

/** How often to look at the calendar, at entries that could not be saved, and at the backup. */
const TICK = 20_000;

/**
 * Erase the names that are due, in a browser that no longer works with its own
 * copy: the course has moved to a server and the last days were left behind.
 * @param {import('./db.js').Db} db
 */
export async function eraseLeftNames(db) {
  const course = await db.get('course');
  if (!course) return;
  const limit = addDays(dayKey(Date.now(), course.tz), -(course.keepNamesDays ?? 0));
  for (const day of await db.days()) if (day < limit) await db.changeDay(day, eraseNames);
}

export class LocalStore extends Store {
  kind = /** @type {const} */ ('local');
  /** When everything was last copied to a file. @type {number|null} */
  lastBackup = null;
  /** The file that is kept up to date. ask: the browser wants a click before it writes again. failed: the file cannot be written. @type {{name: string, state: 'ok'|'ask'|'failed'}|null} */
  backupFile = null;
  /** Whether the browser promised not to clear the data when the disk gets full. null: not asked yet. @type {boolean|null} */
  persisted = null;

  #opening;
  /** @type {Db} */
  #db = /** @type {any} */ (null);
  /** On the screen, but not on the disk yet. @type {Row[]} */
  #unsaved = [];
  /** @type {Course|null} */
  #unsavedCourse = null;
  /** @type {Promise<void>|null} */
  #saving = null;
  #trouble = '';
  /** The browser keeps nothing at all. */
  #memoryOnly = false;
  /** Today when it was last looked at, to notice midnight. */
  #today = '';
  #turn = 0;
  /** @type {BroadcastChannel|null} */
  #others = null;
  /** @type {ReturnType<typeof setInterval>|undefined} */
  #timer;
  #onVisible = () => { if (!document.hidden) this.#inBackground(async () => { await this.#tick(); await this.#load(); }); };

  /** @param {{db?: Db}} [options] */
  constructor({ db } = {}) {
    super();
    this.#opening = db;
  }

  /** Read what is saved. Call it once, before anything else. */
  async open() {
    this.#db = this.#opening ?? await openDb();
    this.#memoryOnly = this.#db.problem !== '';
    this.course = await this.#db.get('course') ?? null;
    this.day = this.#today = this.today;
    // Before the first look, so that no erased name is ever on the screen.
    await this.#eraseOldNames();
    await this.#load();
    this.#others = new BroadcastChannel('tee-sheepa');
    this.#others.onmessage = () => this.#inBackground(() => this.#load());
    this.#timer = setInterval(() => this.#inBackground(() => this.#tick()), TICK);
    document.addEventListener('visibilitychange', this.#onVisible);
    return this;
  }
  close() {
    clearInterval(this.#timer);
    this.#others?.close();
    this.#others = null;
    document.removeEventListener('visibilitychange', this.#onVisible);
  }

  /** @param {DayEvent[]} events */
  async keep(events) {
    this.#unsaved.push(...events.map(event => ({ day: this.day, event })));
    this.events = inOrder(this.events);
    await this.#save();
    if (this.persisted === null && events.some(e => e.type === 'group.add')) await this.#askToStay();
  }
  /** @param {Course} course */
  async saveCourse(course) {
    this.course = this.#unsavedCourse = checkCourse(course);
    this.changed();
    await this.#save();
    await this.#followDay(); // another time zone can mean another day
  }
  /** @param {string} day */
  async openDay(day) {
    this.day = day;
    await this.#load();
  }
  async days() {
    return [...new Set([...await this.#db.days(), ...this.#unsaved.map(r => r.day)])].sort().reverse();
  }
  /** @param {string} day */
  async read(day) {
    const saved = await this.#db.events(day);
    const known = new Set(saved.map(e => e.id));
    return inOrder([...saved, ...this.#unsaved.filter(r => r.day === day && !known.has(r.event.id)).map(r => r.event)]);
  }
  /** Erase the log of a day. @param {string} day */
  async deleteDay(day) {
    await this.#db.deleteDay(day);
    this.#unsaved = this.#unsaved.filter(r => r.day !== day);
    await this.#touched();
    await this.#load();
  }

  /** Everything in this browser. */
  async backup() {
    const savedAt = Date.now();
    /** @type {Record<string, DayEvent[]>} */
    const days = {};
    for (const day of await this.days()) days[day] = await this.read(day);
    return makeBackup({ course: this.course, days, savedAt });
  }
  /** Replace the course and all days. Nothing is lost when this fails. @param {{course: Course, days: Record<string, DayEvent[]>, savedAt: number|null}} backup what readBackup() returned */
  async restore({ course, days, savedAt }) {
    try { await this.#db.replaceAll(course, days); } catch { throw new Error(t('The backup could not be saved in this browser, perhaps because the disk is full. Nothing was changed.')); }
    this.#unsaved = [];
    this.#unsavedCourse = null;
    this.course = course;
    await this.#db.remove('namesErasedTo');
    await this.#db.set('lastBackup', savedAt);
    await this.#eraseOldNames();
    this.day = this.#today = this.today;
    await this.#load();
    this.#others?.postMessage('changed');
  }
  /** Save a backup into the downloads folder. */
  async downloadBackup() {
    const backup = await this.backup();
    download(this.#backupName(), JSON.stringify(backup));
    await this.#backedUp(backup.savedAt);
  }
  /** Pick a file that is kept up to date from now on. Call it from a click. @returns {Promise<boolean>} false when the person changed their mind */
  async chooseBackupFile() {
    const handle = await pickFile(this.#backupName());
    if (!handle) return false;
    await this.#db.set('backupFile', handle);
    await this.#writeBackup(handle);
    return true;
  }
  /** Let the browser write to the backup file again. Call it from a click. */
  async allowBackupFile() {
    const handle = await this.#db.get('backupFile');
    if (handle && await mayWrite(handle, true)) await this.#writeBackup(handle);
  }

  // The date keeps a new backup from replacing an old one that may still be needed.
  #backupName() { return `tee-sheepa-backup-${this.today}.json`; }

  /** Nobody waits for the result, so a failure goes into the header. @param {() => Promise<void>} work */
  #inBackground(work) {
    work().catch(e => { this.#trouble = reason(e); this.#report(); });
  }

  /** Read the day on screen again. The database is right, other windows write to it too. */
  async #load() {
    const turn = ++this.#turn;
    const course = await this.#db.get('course');
    const lastBackup = await this.#db.get('lastBackup');
    const handle = await this.#db.get('backupFile');
    const allowed = handle && await mayWrite(handle);
    const events = await this.read(this.day); // last: nothing may happen between reading and showing
    if (turn !== this.#turn) return;
    this.course = this.#unsavedCourse ?? course ?? null;
    this.lastBackup = lastBackup ?? null;
    if (!allowed) this.backupFile = handle ? { name: handle.name, state: 'ask' } : null;
    else if (this.backupFile?.state !== 'failed') this.backupFile = { name: handle.name, state: 'ok' };
    this.events = events;
    this.#report();
  }

  get atRisk() { return this.#unsaved.length > 0 || this.#unsavedCourse !== null || (this.#memoryOnly && this.events.length > 0); }
  /** Write what is waiting, one write at a time. */
  #save() {
    this.#saving ??= this.#saveAll().finally(() => { this.#saving = null; });
    return this.#saving;
  }
  async #saveAll() {
    try {
      while (this.#unsaved.length || this.#unsavedCourse) {
        const course = this.#unsavedCourse, rows = [...this.#unsaved];
        if (course) await this.#db.set('course', course);
        if (course === this.#unsavedCourse) this.#unsavedCourse = null;
        if (rows.length) await this.#db.addEvents(rows.map(r => (this.#isOld(r.day) ? { ...r, event: eraseNames([r.event])[0] } : r)));
        this.#unsaved = this.#unsaved.filter(r => !rows.includes(r));
        await this.#touched();
      }
      this.#trouble = '';
    } catch (e) {
      this.#trouble = reason(e); // the entries stay in #unsaved, every tick tries again
    }
    this.#report();
  }
  /** Something was saved: the other windows want to know, and the backup file is out of date. */
  async #touched() {
    this.#others?.postMessage('changed');
    await this.#db.set('changedAt', Date.now());
  }

  #report() {
    const problem = this.#db.problem || this.#trouble;
    /** @type {Store['health']} */
    this.health = { state: problem ? 'problem' : 'ok', text: problem || t('Saved in this browser.') };
    this.changed();
  }

  async #tick() {
    await this.#followDay();
    if (this.#unsaved.length || this.#unsavedCourse || this.#trouble) await this.#save();
    await this.#keepBackup();
  }
  /** After midnight the board moves on by itself, unless somebody is looking at another day. */
  async #followDay() {
    const { today } = this;
    if (today === this.#today) return;
    const follow = this.day === this.#today;
    this.#today = today;
    await this.#eraseOldNames();
    if (follow) await this.openDay(today);
  }

  #namesFrom() { return addDays(this.today, -(this.course?.keepNamesDays ?? 0)); }
  /** @param {string} day */
  #isOld(day) { return day < this.#namesFrom(); }
  async #eraseOldNames() {
    if (!this.course) return;
    const limit = this.#namesFrom(), done = await this.#db.get('namesErasedTo') ?? '';
    if (limit === done) return;
    // Days before `done` were erased earlier. A mark in the future comes from a clock that was wrong.
    const from = done < limit ? done : '';
    try {
      for (const day of await this.#db.days()) if (day >= from && day < limit) await this.#db.changeDay(day, eraseNames);
      await this.#db.set('namesErasedTo', limit);
    } catch (e) { this.#trouble = reason(e); }
  }

  /** Browsers may clear the data of a page when the disk gets full, unless they were asked not to. */
  async #askToStay() {
    this.persisted = false;
    try { this.persisted = await navigator.storage.persist(); } catch { /* an old browser, or no HTTPS */ }
    this.changed();
  }

  /** Once an hour, when something changed. */
  async #keepBackup() {
    const handle = await this.#db.get('backupFile');
    if (!handle) return;
    const last = await this.#db.get('lastBackup') ?? 0;
    if (Date.now() - last < HOUR || (await this.#db.get('changedAt') ?? 0) <= last) return;
    // Another window may be writing at this moment. One is enough.
    await navigator.locks.request('tee-sheepa-backup', { ifAvailable: true }, async lock => { if (lock) await this.#writeBackup(handle); });
  }
  /** @param {import('./backup-file.js').Handle} handle */
  async #writeBackup(handle) {
    /** @type {'ok'|'ask'|'failed'} */
    let state = 'ask';
    try {
      if (await mayWrite(handle)) {
        let savedAt = 0;
        await writeFile(handle, async () => {
          const backup = await this.backup();
          savedAt = backup.savedAt;
          return JSON.stringify(backup);
        });
        state = 'ok';
        await this.#backedUp(savedAt);
      }
    } catch { state = 'failed'; }
    this.backupFile = { name: handle.name, state };
    this.changed();
  }
  /** @param {number} at */
  async #backedUp(at) {
    this.lastBackup = at;
    await this.#db.set('lastBackup', at);
    this.#others?.postMessage('changed');
    this.changed();
  }
}

/** @param {unknown} e */
const reason = e => (/** @type {Error|null} */ (e)?.name === 'QuotaExceededError'
  ? t('The disk of this computer is full, so new entries are only on this screen. Make a backup, then free some space.')
  : t('New entries could not be saved in this browser. Make a backup before you close this window.'));
