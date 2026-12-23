// Runs the server on Cloudflare's free plan. One Durable Object holds the whole
// course: a small SQLite database that lives next to the code that uses it.
// The pages of the app are static files, they never reach this code.
// @ts-check
import pkg from '../package.json' with { type: 'json' };
import { handle, tidy } from './app.js';
import { Data } from './data.js';
import { HOUR, MINUTE } from '../core/time.js';

/**
 * The parts of Cloudflare's interface that are used here.
 * @typedef {{
 *   sql: {exec(sql: string, ...values: (string|number|null)[]): {toArray(): any[]}},
 *   transactionSync<T>(fn: () => T): T,
 *   getAlarm(): Promise<number|null>, setAlarm(at: number): Promise<void>,
 * }} Storage
 */
/** @typedef {{COURSE: {getByName(name: string): {fetch(request: Request): Promise<Response>}}}} Bindings */

/** The name is in wrangler.jsonc. Renaming or removing this class deletes the data of every course. */
export class CourseServer {
  /** The alarm is looked up once, when the object wakes. @type {Promise<void>|undefined} */
  #awake;
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  #stay;

  /** @param {{storage: Storage}} ctx */
  constructor({ storage }) {
    this.storage = storage;
    this.data = new Data({
      all: (sql, ...values) => storage.sql.exec(sql, ...values).toArray(),
      run: (sql, ...values) => { storage.sql.exec(sql, ...values); },
      transaction: fn => storage.transactionSync(fn),
    });
  }

  /** @param {Request} request */
  async fetch(request) {
    await (this.#awake ??= this.#keepAlarm());
    const answer = await handle(request, {
      data: this.data, now: Date.now, version: pkg.version,
      address: request.headers.get('cf-connecting-ip') ?? '',
    });
    // Where golfers' phones are is only in memory, and Cloudflare empties that after ten
    // quiet seconds unless a timer is waiting. The phones speak once a minute.
    clearTimeout(this.#stay);
    if (this.data.parties().length) this.#stay = setTimeout(() => {}, 5 * MINUTE);
    return answer;
  }

  async #keepAlarm() {
    if (await this.storage.getAlarm() === null) await this.storage.setAlarm(Date.now() + HOUR);
  }

  /** Names are erased at night even when nobody opens the app. */
  async alarm() {
    tidy(this.data, Date.now());
    await this.storage.setAlarm(Date.now() + 6 * HOUR);
  }
}

export default {
  /** @param {Request} request @param {Bindings} env */
  async fetch(request, env) {
    if (!/^\/(api|track)\//.test(new URL(request.url).pathname)) return new Response('Not found', { status: 404 });
    try {
      return await env.COURSE.getByName('course').fetch(request);
    } catch (error) {
      // Mostly the daily limit of the free plan. Not 200, also for trackers: the position is not lost, the phone sends it again.
      console.error(error);
      return Response.json(
        { error: 'The server cannot be reached, or its free plan has run out for today. Go on working, this device sends your changes later.' },
        { status: 503, headers: { 'access-control-allow-origin': '*', 'cache-control': 'no-store' } },
      );
    }
  },
};
