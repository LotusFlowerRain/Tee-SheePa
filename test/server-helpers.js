// A server in memory with a clock that stands still, for the tests of its parts.
// @ts-check
import assert from 'node:assert/strict';
import { planAround } from '../core/geo.js';
import { handle } from '../server/app.js';
import { open } from '../server/node.js';
import { DAY, at, course } from './helpers.js';

export const PLAN = planAround([-122.18, 37.42]);
/** Eighteen holes of 350 m side by side, up and down, 60 m apart. @type {any} */
export const mapped = { ...course, holes: course.holes.map((h, i) => ({ ...h, line: [[i * 60, i % 2 ? 350 : 0], [i * 60, i % 2 ? 0 : 350]].map(p => PLAN.lonLat(/** @type {[number, number]} */ (p))) })) };
/** A spot on a hole, counted from 0. @param {number} i @param {number} part */
export const spot = (i, part) => PLAN.lonLat([i * 60 + 5, (i % 2 ? 1 - part : part) * 350]);

/** @param {string} id @param {string} tee @param {object} [more] */
export const booking = (id, tee, more = {}) => ({ id: `add-${id}`, at: at('6:00'), type: 'group.add', group: id, tee: at(tee), name: `Party ${id}`, size: 4, mode: 'cart', route: 'ab', ...more });
let count = 0;
/** @param {string} type @param {string} time @param {object} [more] */
export const event = (type, time, more = {}) => ({ id: `e${++count}`, at: at(time), type, ...more });

/** A server with a clock that stands still, in memory unless it gets a file. @param {string} [time] @param {string} [file] */
export function server(time = '10:00', file = ':memory:') {
  let { db, data } = open(file);
  const it = {
    now: at(time), data, address: '10.0.0.1',
    /** @param {string} method @param {string} path @param {{key?: string, body?: unknown, headers?: Record<string, string>}} [o] */
    async send(method, path, { key, body, headers = {} } = {}) {
      const request = new Request(`http://course.test${path}`, {
        method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...headers },
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      });
      const response = await handle(request, { data, now: () => it.now, version: '1.2.3', address: it.address });
      const text = await response.text();
      return { status: response.status, headers: response.headers, text, body: text ? JSON.parse(text) : null };
    },
    close: () => db.close(),
    /** Off and on again, with the same file. */
    restart() { db.close(); ({ db, data } = open(file)); it.data = data; },
    /** Everything in the database, but not the course with its map. */
    stored: () => JSON.stringify(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map(({ name }) => db.prepare(`SELECT * FROM ${name}${name === 'meta' ? " WHERE name <> 'course'" : ''}`).all())),
  };
  return it;
}
/** The same with a manager and a course. @param {{time?: string, course?: any, file?: string}} [o] */
export async function claimed(o = {}) {
  const it = server(o.time, o.file);
  const { body: { key } } = await it.send('POST', '/api/claim', { body: { name: 'Alex' } });
  if (o.course) assert.equal((await it.send('PUT', '/api/course', { key, body: { course: o.course, rev: 0 } })).status, 200);
  return Object.assign(it, {
    key,
    /** @param {string} role @param {string} name @returns {Promise<string>} */
    link: async (role, name) => (await it.send('POST', '/api/links', { key, body: { role, name } })).body.key,
    /** @param {any[]} events @param {string} [as] @param {string} [day] */
    post: (events, as = key, day = DAY) => it.send('POST', '/api/events', { key: as, body: { day, events } }),
    /** @param {string} [query] @param {string} [as] */
    sync: async (query = `day=${DAY}`, as = key) => (await it.send('GET', `/api/sync?${query}`, { key: as })).body,
  });
}
