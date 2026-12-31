// Runs the server on Cloudflare. One Durable Object holds a whole course: a small
// SQLite database that lives next to the code that uses it. The pages of the app are
// static files, they never reach this code. With wrangler.jsonc there is one course,
// and it belongs to whoever deployed it. With wrangler.host.jsonc it is the shared
// server for many courses, see server/host.js.
// @ts-check
import pkg from '../package.json' with { type: 'json' };
import { handle, tidy } from './app.js';
import { Data } from './data.js';
import { NEVER_USED, NEW, UNUSED, gone, oneMore, route } from './host.js';
import { HOUR, MINUTE } from '../core/time.js';

/**
 * The parts of Cloudflare's interface that are used here.
 * @typedef {{
 *   sql: {exec(sql: string, ...values: (string|number|null)[]): {toArray(): any[]}},
 *   transactionSync<T>(fn: () => T): T,
 *   get(name: string): Promise<any>, put(name: string, value: unknown): Promise<void>,
 *   getAlarm(): Promise<number|null>, setAlarm(at: number): Promise<void>, deleteAlarm(): Promise<void>, deleteAll(): Promise<void>,
 * }} Storage
 */
/** @typedef {{getByName(name: string): {fetch(request: Request): Promise<Response>}}} Objects */
/** @typedef {{COURSE: Objects, DESK?: Objects}} Bindings  DESK is only there on the shared server */

/** The name is in wrangler.jsonc. Renaming or removing this class deletes the data of every course. */
export class CourseServer {
  /** The alarm is looked up once, when the object wakes. @type {Promise<void>|undefined} */
  #awake;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  #stay;
  /** @type {Data|null} */
  #data = null;
  #shared;

  /** @param {{storage: Storage}} ctx @param {Bindings} env */
  constructor({ storage }, env) {
    this.storage = storage;
    this.#shared = Boolean(env.DESK);
    // On the shared server anybody can ask for a course that does not exist. That must not make one.
    if (!this.#shared || this.#isThere()) this.#open();
  }
  #isThere() { return this.storage.sql.exec("SELECT name FROM sqlite_master WHERE name = 'meta'").toArray().length > 0; }
  #open() {
    const { storage } = this;
    this.#data = new Data({
      all: (sql, ...values) => storage.sql.exec(sql, ...values).toArray(),
      run: (sql, ...values) => { storage.sql.exec(sql, ...values); },
      transaction: fn => storage.transactionSync(fn),
    });
    this.#data.hosted = this.#shared;
    return this.#data;
  }

  /** @param {Request} request */
  async fetch(request) {
    const data = this.#data ?? (request.headers.has(NEW) ? this.#open() : null);
    if (!data) return gone(request);
    await (this.#awake ??= this.#keepAlarm());
    const answer = await handle(request, {
      data, now: Date.now, version: pkg.version,
      address: request.headers.get('cf-connecting-ip') ?? '',
      ...(this.#shared ? { erase: () => this.#erase() } : {}),
    });
    // Where golfers' phones are is only in memory, and Cloudflare empties that after ten
    // quiet seconds unless a timer is waiting. The phones speak once a minute.
    clearTimeout(this.#stay);
    if (data.phones().some(p => p.point)) this.#stay = setTimeout(() => {}, 5 * MINUTE);
    return answer;
  }

  async #erase() {
    this.#data = null;
    this.#awake = undefined;
    await this.storage.deleteAlarm();
    await this.storage.deleteAll();
  }

  async #keepAlarm() {
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(Date.now() + HOUR);
  }

  /** Names are erased at night even when nobody opens the app. */
  async alarm() {
    const data = this.#data, now = Date.now();
    if (!data) return;
    const patience = data.course().course ? UNUSED : NEVER_USED;
    if (this.#shared && data.links().every(l => (l.usedAt ?? l.createdAt) < now - patience)) { await this.#erase(); return; }
    tidy(data, now);
    await this.storage.setAlarm(now + 6 * HOUR);
  }
}

/** Counts how many courses are opened on the shared server. */
export class Desk {
  /** @param {{storage: Pick<Storage, 'get'|'put'|'setAlarm'|'deleteAll'>}} ctx */
  constructor({ storage }) { this.storage = storage; }
  /** @param {Request} request */
  async fetch(request) {
    const next = oneMore(await this.storage.get('desk'), request.headers.get('x-address') ?? '', Date.now());
    if (next) {
      await this.storage.put('desk', next);
      await this.storage.setAlarm(next.until);
    }
    return new Response(null, { status: next ? 204 : 429 });
  }
  /** After an hour nobody needs to know who has opened a course. */
  async alarm() { await this.storage.deleteAll(); }
}

export default {
  /** @param {Request} request @param {Bindings} env */
  async fetch(request, env) {
    const { DESK } = env, { pathname } = new URL(request.url);
    if (!DESK && !pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try {
      if (!DESK) return await env.COURSE.getByName('course').fetch(request);
      return await route(request, {
        version: pkg.version, course: id => inner => env.COURSE.getByName(id).fetch(inner),
        mayOpen: async () => (await DESK.getByName('desk').fetch(new Request('http://desk/', { headers: { 'x-address': request.headers.get('cf-connecting-ip') ?? '' } }))).ok,
      });
    } catch (error) {
      // Mostly the daily limit of the free plan. Not 200: the position is not lost, the phone sends it again.
      console.error(error);
      return Response.json(
        { error: 'The server cannot be reached, or its free plan has run out for today. Go on working, this device sends your changes later.' },
        { status: 503, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } },
      );
    }
  },
};
