// The optional server against docs/api.md: first the handler on a database in
// memory, then the real thing with files, a port and a crash.
// @ts-check
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEvent, foldDay, inOrder } from '../core/day.js';
import { HOUR, MINUTE } from '../core/time.js';
import { handle } from '../server/app.js';
import { Database, open, start } from '../server/node.js';
import worker, { CourseServer } from '../server/worker.js';
import { DAY, at, course } from './helpers.js';
import { PLAN, booking, claimed, event, mapped, server, spot } from './server-helpers.js';

test('a new server belongs to the first person who claims it', async () => {
  const it = server();
  assert.deepEqual((await it.send('GET', '/api/hello')).body, { app: 'tee-sheepa', version: '1.2.3', claimed: false, course: null });
  const both = await Promise.all([it.send('POST', '/api/claim', { body: { name: 'Alex' } }), it.send('POST', '/api/claim', { body: { name: 'Mallory' } })]);
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  const mine = both.find(r => r.status === 201)?.body;
  assert.equal(mine.role, 'manager');
  assert.match(mine.key, /^[\w-]{27,}$/, 'at least 160 bits');
  assert.equal((await it.send('GET', '/api/hello')).body.claimed, true);
});

test('a claim needs no name and no body', async () => {
  const it = server();
  const { status, body } = await it.send('POST', '/api/claim');
  assert.equal(status, 201);
  assert.equal(body.name, '');
});

test('the database never holds a key, only its hash', async () => {
  const it = await claimed();
  const { body } = await it.send('GET', '/api/links', { key: it.key });
  assert.equal(body.links[0].me, true);
  assert.ok(!JSON.stringify(body).includes(it.key));
  assert.equal(it.data.linkByHash(it.key), null);
});

test('two devices see what the other one wrote, in the order it arrived', async () => {
  const it = await claimed({ course });
  const shop = await it.link('shop', 'Jo'), marshal = await it.link('marshal', 'Sam');
  const first = await it.sync(`day=${DAY}`, marshal);
  assert.equal(first.full, true);
  assert.equal(first.rev, 1);
  assert.equal(first.course.name, 'Test Links');
  assert.deepEqual(first.me, { role: 'marshal', name: 'Sam' });

  assert.deepEqual((await it.post([booking('g1', '9:00')], shop)).body, { seq: 1 });
  assert.deepEqual((await it.post([event('seen', '9:30', { group: 'g1', i: 2, src: 'marshal' })], marshal)).body, { seq: 2 });
  const next = await it.sync(`day=${DAY}&since=1&gen=${first.gen}&rev=1`, shop);
  assert.equal(next.full, false);
  assert.equal(next.course, null, 'the course is not sent again');
  assert.deepEqual(next.events.map((/** @type {any} */ e) => [e.type, e.by]), [['seen', 'Sam']]);
  assert.equal(next.seq, 2);
  assert.deepEqual((await it.sync(`day=${DAY}&since=2&gen=1&rev=1`)).events, []);
});

test('a device that asks without a day gets today at the course', async () => {
  const it = await claimed({ course: { ...course, tz: 'Pacific/Auckland' }, time: '20:00' });
  assert.equal((await it.sync('')).day, '2026-06-11');
});

test('sending events twice does no harm, also inside one request', async () => {
  const it = await claimed({ course });
  const add = booking('g1', '9:00');
  assert.equal((await it.post([add, add])).body.seq, 1);
  assert.equal((await it.post([add])).body.seq, 1);
  assert.equal((await it.post([{ ...add, name: 'Somebody else' }, booking('g2', '9:10')])).body.seq, 2);
  const { events } = await it.sync();
  assert.deepEqual(events.map((/** @type {any} */ e) => e.name), ['Party g1', 'Party g2']);
});

test('all events of a request are stored, or none', async () => {
  const it = await claimed({ course });
  const { status, body } = await it.post([booking('g1', '9:00'), { ...booking('g2', '9:10'), size: 99 }]);
  assert.equal(status, 400);
  assert.match(body.error, /size/);
  const marshal = await it.link('marshal', 'Sam');
  assert.equal((await it.post([event('hold.start', '9:00'), booking('g3', '9:00')], marshal)).status, 403);
  assert.equal((await it.sync()).seq, 0);
});

test('the server writes the author, and pulls a time in the future back to now', async () => {
  const it = await claimed({ course });
  await it.post([{ ...event('hold.start', '23:00'), by: 'Somebody else', extra: 1 }, event('hold.end', '9:00')]);
  const { events } = await it.sync();
  assert.equal(events[0].at, it.now);
  assert.equal(events[0].by, 'Alex');
  assert.equal('extra' in events[0], false);
  assert.equal(events[1].at, at('9:00'));
  const nameless = await it.link('shop', '');
  await it.post([{ ...event('hold.start', '9:10'), by: 'Alex' }], nameless);
  assert.equal('by' in (await it.sync()).events[2], false);
});

test('each role may do what docs/api.md says and nothing else', async () => {
  const it = await claimed({ course });
  const keys = { manager: it.key, shop: await it.link('shop', 'Jo'), marshal: await it.link('marshal', 'Sam'), display: await it.link('display', 'TV') };
  /** @type {[string, string, any, string][]} */
  const requests = [
    ['GET', `/api/sync?day=${DAY}`, undefined, 'manager shop marshal display'],
    ['POST', '/api/events', () => ({ day: DAY, events: [event('hold.start', '9:00')] }), 'manager shop marshal'],
    ['POST', '/api/events', () => ({ day: DAY, events: [event('paths', '9:00', { only: true })] }), 'manager shop'],
    ['PUT', '/api/course', { course, rev: 99 }, 'manager'],
    ['DELETE', '/api/days/2026-01-01', undefined, 'manager'],
    ['GET', '/api/links', undefined, 'manager'],
    ['POST', '/api/links', { role: 'display' }, 'manager'],
    ['DELETE', '/api/links/none', undefined, 'manager'],
    ['PUT', '/api/trackers/CART07', { label: 'Cart 7' }, 'manager shop'],
    ['DELETE', '/api/trackers/CART07', undefined, 'manager shop'],
    ['GET', '/api/track-address', undefined, 'manager'],
    ['POST', '/api/track-address', undefined, 'manager'],
    ['GET', '/api/backup', undefined, 'manager'],
    ['POST', '/api/restore', {}, 'manager'],
  ];
  for (const [method, path, make, allowed] of requests) {
    for (const [role, key] of Object.entries(keys)) {
      const { status } = await it.send(method, path, { key, body: typeof make === 'function' ? make() : make });
      assert.equal(status !== 403, allowed.includes(role), `${role} ${method} ${path} got ${status}`);
    }
    assert.equal((await it.send(method, path)).status, 401, `nobody ${method} ${path}`);
  }
});

test('a marshal may undo their own events, also a repeated undo, but not those of others', async () => {
  const it = await claimed({ course });
  const sam = await it.link('marshal', 'Sam'), kim = await it.link('marshal', 'Kim'), shop = await it.link('shop', 'Jo');
  const start = event('hold.start', '9:00'), undo = event('undo', '9:01', { ref: start.id });
  assert.equal((await it.post([start], sam)).status, 200);
  const other = await it.post([event('undo', '9:01', { ref: start.id })], kim);
  assert.equal(other.status, 403);
  assert.match(other.body.error, /pro shop/);
  assert.equal((await it.post([undo], sam)).status, 200);
  assert.equal((await it.post([undo], sam)).status, 200, 'the answer to the first one was lost on the way');
  const hold = event('hold.start', '9:05');
  assert.equal((await it.post([hold, event('undo', '9:06', { ref: hold.id })], sam)).status, 200, 'both in one request');
  assert.equal((await it.post([event('undo', '9:07', { ref: 'nothing' })], sam)).status, 403);
  assert.equal((await it.post([event('undo', '9:08', { ref: hold.id })], shop)).status, 200, 'the shop may undo everything');
});

test('an undo may come before the entry it takes back, as long as both are from the same link', async () => {
  const it = await claimed({ course });
  const sam = await it.link('marshal', 'Sam');
  const hold = event('hold.start', '9:00');
  assert.equal((await it.post([event('undo', '9:01', { ref: hold.id }), hold], sam)).status, 200);
  const theirs = event('hold.start', '9:05');
  await it.post([theirs]);
  /** @type {any} */
  const tracked = event('seen', '9:05', { group: 'g1', i: 1, src: 'tracker' });
  it.data.append(DAY, [tracked], null);
  for (const other of [theirs, tracked]) {
    assert.equal((await it.post([event('undo', '9:06', { ref: other.id }), other], sam)).status, 403, 'sending a copy of it does not make it theirs');
  }
  assert.equal((await it.sync()).seq, 4);
});

test('a group with the name of something every object has is refused, or it would break the day for everybody', async () => {
  const it = await claimed({ course });
  const sam = await it.link('marshal', 'Sam');
  for (const group of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
    assert.equal((await it.post([event('seen', '9:00', { group, i: 1, src: 'marshal' })], sam)).status, 400, group);
    assert.equal((await it.post([event('group.edit', '9:00', { group, patch: { name: 'x' } })])).status, 400, group);
  }
  assert.equal('name' in {}, false);
  assert.equal((await it.post([booking('g1', '9:00')])).status, 200);
});

test('wrong keys have to wait after a while, right keys from the same address never do', async () => {
  const it = await claimed({ course });
  const statuses = [];
  for (let k = 0; k < 32; k++) statuses.push((await it.send('GET', `/api/sync?day=${DAY}`, { key: `wrong${k}` })).status);
  assert.equal(statuses[0], 401);
  assert.equal(statuses[31], 429);
  assert.equal((await it.send('POST', '/api/claim')).status, 429);
  assert.equal((await it.send('GET', `/api/sync?day=${DAY}`, { key: it.key })).status, 200);
  it.address = '10.0.0.2';
  assert.equal((await it.send('GET', '/api/sync', { key: 'wrong' })).status, 401);
  it.address = '10.0.0.1';
  it.now += 11 * MINUTE;
  assert.equal((await it.send('GET', '/api/sync', { key: 'wrong' })).status, 401);
});

test('a deleted link stops working, the last manager link stays', async () => {
  const it = await claimed({ course });
  const sam = await it.link('marshal', 'Sam');
  await it.sync(`day=${DAY}`, sam);
  const { links } = (await it.send('GET', '/api/links', { key: it.key })).body;
  const alex = links.find((/** @type {any} */ l) => l.me), marshal = links.find((/** @type {any} */ l) => !l.me);
  assert.deepEqual([marshal.role, marshal.name, marshal.usedAt, marshal.me], ['marshal', 'Sam', it.now, false]);
  assert.equal((await it.send('DELETE', `/api/links/${marshal.id}`, { key: it.key })).status, 200);
  assert.equal((await it.sync(`day=${DAY}`, sam)).error, 'This link no longer works. Ask the manager for a new one.');
  assert.equal((await it.send('DELETE', `/api/links/${alex.id}`, { key: it.key })).status, 409);
  const second = await it.link('manager', 'Robin');
  assert.equal((await it.send('DELETE', `/api/links/${alex.id}`, { key: second })).status, 200);
});

test('a request that was still being sent when its link was deleted does nothing any more', async () => {
  const it = await claimed({ course });
  const key = await it.link('manager', 'Robin'), { links } = (await it.send('GET', '/api/links', { key: it.key })).body;
  const slow = [['links', '{"role":"manager"}'], ['events', JSON.stringify({ day: DAY, events: [event('hold.start', '9:00')] })], ['restore', JSON.stringify({ app: 'tee-sheepa', version: 1, course, days: {} })]].map(([path, text]) => {
    /** @type {ReadableStreamDefaultController} */
    let sender = /** @type {any} */ (null);
    const body = new ReadableStream({ start: c => { sender = c; } });
    const init = /** @type {RequestInit} */ ({ method: 'POST', headers: { authorization: `Bearer ${key}` }, body, duplex: 'half' });
    const answer = handle(new Request(`http://course.test/api/${path}`, init), { data: it.data, now: () => it.now, version: '1', address: '10.0.0.3' });
    return { answer, finish: () => { sender.enqueue(new TextEncoder().encode(text)); sender.close(); } };
  });
  await new Promise(done => { setTimeout(done, 20); });
  await it.send('DELETE', `/api/links/${links.find((/** @type {any} */ l) => l.name === 'Robin').id}`, { key: it.key });
  slow.forEach(s => s.finish());
  for (const { answer } of slow) assert.equal((await answer).status, 401);
  assert.equal((await it.send('GET', '/api/links', { key: it.key })).body.links.length, 1);
  assert.equal((await it.sync()).seq, 0);
});

test('of two people who change the course at once the slower one is told', async () => {
  const it = await claimed({ course });
  assert.deepEqual((await it.send('PUT', '/api/course', { key: it.key, body: { course: { ...course, name: 'New Links' }, rev: 1 } })).body, { rev: 2 });
  assert.equal((await it.send('PUT', '/api/course', { key: it.key, body: { course, rev: 1 } })).status, 409);
  assert.equal((await it.sync(`day=${DAY}&rev=1`)).course.name, 'New Links');
  const broken = await it.send('PUT', '/api/course', { key: it.key, body: { course: { ...course, holes: [] }, rev: 2 } });
  assert.equal(broken.status, 400);
  assert.match(broken.body.error, /between 1 and 72 holes/);
});

test('days that do not exist, broken bodies and requests that are too large are refused in words', async () => {
  const it = await claimed({ course });
  for (const day of ['2026-02-30', '2019-12-31', '2100-01-01', 'today', '', '__proto__']) {
    assert.equal((await it.send('GET', `/api/sync?day=${day}`, { key: it.key })).status, 400, day);
    assert.equal((await it.post([], it.key, day)).status, 400, day);
  }
  for (const body of ['{', 'null', '"text"', '[]']) assert.equal((await it.send('POST', '/api/events', { key: it.key, body })).status, 400, body);
  assert.equal((await it.post(Array.from({ length: 501 }, (_, k) => booking(`g${k}`, '9:00')))).status, 400);
  assert.equal((await it.send('POST', '/api/events', { key: it.key, body: `"${'x'.repeat(1024 * 1024)}"` })).status, 413);
  assert.equal((await it.send('GET', '/api/nothing', { key: it.key })).status, 404);
  assert.equal((await it.send('DELETE', '/api/hello')).status, 405);
  assert.equal((await it.send('DELETE', '/api/days/%', { key: it.key })).status, 400);
});

test('a day takes 5,000 events and no more', async () => {
  const it = await claimed({ course });
  const many = Array.from({ length: 500 }, (_, k) => event('call.sent', '9:00', { group: `g${k}` }));
  for (let k = 0; k < 10; k++) assert.equal((await it.post(many.map(e => ({ ...e, id: `${e.id}-${k}` })))).status, 200);
  assert.equal((await it.post([event('hold.start', '9:00')])).status, 413);
});

test('any page may call the server, and the browser remembers that for two hours', async () => {
  const it = await claimed({ course });
  const asked = await it.send('OPTIONS', '/api/events', { headers: { origin: 'https://example.org' } });
  assert.equal(asked.status, 204);
  assert.equal(asked.headers.get('access-control-allow-origin'), '*');
  assert.equal(asked.headers.get('access-control-allow-headers'), 'authorization, content-type, x-ask');
  assert.equal(asked.headers.get('access-control-max-age'), '7200');
  await it.post([booking('g1', '9:00')]);
  const question = await it.send('GET', '/api/sync', { key: it.key, headers: { 'x-ask': `day=${DAY}&since=0&gen=99` } });
  assert.deepEqual([question.body.day, question.body.full, question.body.events.length], [DAY, true, 1], 'the question may be in a header');
  const refused = await it.send('GET', '/api/sync');
  assert.equal(refused.headers.get('access-control-allow-origin'), '*', 'or the app could not read the sentence');
});

test('the list of days counts groups and forgets removed ones', async () => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00'), booking('g2', '9:10')]);
  await it.post([event('group.remove', '8:00', { group: 'g2' })]);
  await it.post([booking('g1', '9:00')], it.key, '2026-06-09');
  assert.deepEqual((await it.send('GET', '/api/days', { key: it.key })).body, { days: [{ day: DAY, groups: 1 }, { day: '2026-06-09', groups: 1 }] });
});

test('after a day is deleted every device starts again with an empty one', async () => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00'), booking('g2', '9:10')]);
  assert.equal((await it.send('DELETE', `/api/days/${DAY}`, { key: it.key })).status, 200);
  await it.post([booking('g3', '9:00')]);
  const next = await it.sync(`day=${DAY}&since=2&gen=1`);
  assert.equal(next.full, true);
  assert.equal(next.gen, 2);
  assert.deepEqual(next.events.map((/** @type {any} */ e) => e.group), ['g3']);
});

test('names are erased with the first request of a new day, and devices are told', async () => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00', { note: 'Left-handed' }), event('group.edit', '9:00', { group: 'g1', patch: { name: 'Smith' } }), event('group.start', '9:02', { group: 'g1' })]);
  it.now += 24 * HOUR;
  assert.equal((await it.sync()).gen, 1, 'yesterday is kept, as the course wants');
  it.now += 24 * HOUR;
  await it.send('GET', '/api/hello');
  const { gen, full, events, seq } = await it.sync(`day=${DAY}&since=3&gen=1`);
  assert.deepEqual([gen, full, seq], [2, true, 3]);
  assert.equal(JSON.stringify(events).includes('Party') || JSON.stringify(events).includes('Smith') || JSON.stringify(events).includes('Left'), false);
  assert.equal(foldDay(events).groups.g1.startedAt, at('9:02'), 'times stay');

  await it.post([booking('late', '9:00')]);
  assert.equal((await it.sync()).events[3].name, '', 'a phone that comes back late brings no names back');
  it.now += 24 * HOUR;
  assert.equal((await it.sync()).gen, 2, 'a day is only rewritten once');
});

test('a shorter time for names works at once', async () => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00')], it.key, '2026-06-09');
  await it.send('PUT', '/api/course', { key: it.key, body: { course: { ...course, keepNamesDays: 0 }, rev: 1 } });
  assert.equal((await it.sync('day=2026-06-09')).events[0].name, '');
});

test('a backup can be restored on another server, and devices there start again', async () => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00'), event('seen', '9:20', { group: 'g1', i: 1, src: 'marshal' })]);
  const file = (await it.send('GET', '/api/backup', { key: it.key })).text;
  assert.ok(!file.includes(it.key));

  const other = await claimed({ course: { ...course, name: 'Old Links' } });
  await other.post([booking('x', '8:00')]);
  await other.post([booking('y', '8:00')], other.key, '2026-06-09');
  assert.equal((await other.send('POST', '/api/restore', { key: other.key, body: file })).status, 200);
  const there = await other.sync(`day=${DAY}&since=1&gen=1&rev=1`);
  assert.equal(there.full, true);
  assert.equal(there.course.name, 'Test Links');
  assert.deepEqual(there.events, (await it.sync()).events);
  assert.deepEqual((await other.sync('day=2026-06-09&since=1&gen=1')), { ...(await other.sync('day=2026-06-09')), full: true });
  assert.deepEqual((await other.send('GET', '/api/days', { key: other.key })).body.days, [{ day: DAY, groups: 1 }]);
  const bad = await other.send('POST', '/api/restore', { key: other.key, body: { app: 'something' } });
  assert.equal(bad.status, 400);
  assert.equal((await other.sync()).seq, 2, 'nothing was lost');
});

test('days that no request could open or delete are left out of a restore and counted', async () => {
  const it = await claimed({ course });
  const backup = { app: 'tee-sheepa', version: 1, course, days: { '1970-01-01': [booking('a', '9:00')], '2150-01-01': [booking('b', '9:00'), event('hold.end', '9:00')], [DAY]: [booking('c', '9:00')] } };
  assert.deepEqual((await it.send('POST', '/api/restore', { key: it.key, body: backup })).body, { ok: true, skipped: 3 });
  assert.deepEqual((await it.send('GET', '/api/days', { key: it.key })).body.days.map((/** @type {any} */ d) => d.day), [DAY]);
});

test('a server without a course has nothing to back up', async () => {
  const it = await claimed();
  assert.equal((await it.send('GET', '/api/backup', { key: it.key })).status, 409);
  assert.deepEqual([(await it.sync()).rev, (await it.sync()).course], [0, null]);
});

/** A server with a group and a cart, and a way to send positions. @param {{time?: string, course?: any}} [o] */
async function tracking(o = {}) {
  const it = await claimed({ course: mapped, ...o });
  const { path } = (await it.send('GET', '/api/track-address', { key: it.key })).body;
  await it.post([booking('g1', '10:00'), event('tracker.give', '9:50', { group: 'g1', tracker: 'CART07' })]);
  /** @param {string} time @param {[number, number]|null} point @param {object} [more] */
  const report = async (time, point, more = {}) => {
    const fields = { id: 'CART07', timestamp: String(at(time) / 1000), ...(point ? { lon: String(point[0]), lat: String(point[1]), accuracy: '5' } : {}), ...more };
    const answer = await it.send('POST', path, { body: new URLSearchParams(fields).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' } });
    assert.deepEqual([answer.status, answer.text], [200, '[]']);
  };
  return Object.assign(it, {
    path, report,
    /** Drive on from one spot to another, a position every 30 seconds. The clock runs along unless told otherwise. @param {string} from @param {number} minutes @param {number} a @param {number} b places on the path, 1.5 is halfway the second hole @param {boolean} [live] */
    drive: async (from, minutes, a, b, live = true) => {
      for (let k = 0; k <= minutes * 2; k++) {
        const ms = at(from) + (k * MINUTE) / 2, x = a + ((b - a) * k) / (minutes * 2), i = Math.min(17, Math.floor(x));
        if (live) it.now = ms;
        await report('0:00', spot(i, x - i), { timestamp: String(ms / 1000) });
      }
    },
    /** @param {string} type */
    logged: async type => (await it.sync()).events.filter((/** @type {any} */ e) => e.type === type),
  });
}

test('a device nobody knows is listed and does nothing until it is given to a group', async () => {
  const it = await tracking();
  await it.report('10:00', spot(3, 0.5), { id: 'NEW 1', batt: '55', charge: 'true' });
  const { trackers, live } = await it.sync();
  assert.deepEqual(trackers, [{ id: 'NEW-1', label: 'NEW-1', heardAt: it.now, battery: 55, charging: true, group: null }]);
  assert.deepEqual(live, {});
  await it.send('PUT', '/api/trackers/NEW-1', { key: it.key, body: { label: 'Cart 7' } });
  await it.post([event('tracker.give', '10:00', { group: 'g1', tracker: 'NEW-1' })]);
  assert.deepEqual((await it.sync()).trackers.map((/** @type {any} */ t) => [t.label, t.group]), [['Cart 7', 'g1']]);
  assert.deepEqual((await it.sync(`day=${DAY}`, await it.link('display', 'TV'))).trackers, []);
});

test('a group is followed from hole to hole, with the time of the first position on each', async () => {
  const it = await tracking();
  await it.drive('10:00', 45, 0, 3.5);
  const { live, trackers } = await it.sync();
  assert.equal(live.g1.i, 3);
  assert.equal(live.g1.at, at('10:45'));
  assert.deepEqual(live.g1.point, spot(3, 0.5));
  assert.equal(trackers[0].group, 'g1');
  const seen = await it.logged('seen');
  assert.deepEqual(seen.map((/** @type {any} */ e) => [e.i, e.part, e.src]), [[1, 0, 'tracker'], [2, 0, 'tracker'], [3, 0, 'tracker']]);
  seen.forEach((/** @type {any} */ e, /** @type {number} */ k) => {
    const real = at('10:00') + ((k + 1) * 45 * MINUTE) / 3.5;
    assert.ok(Math.abs(e.at - real) <= 2 * MINUTE, `hole ${k + 2} is off by ${(e.at - real) / MINUTE} minutes`);
  });
});

test('nothing but the latest position is stored', async () => {
  const it = await tracking();
  await it.drive('10:00', 20, 0, 1.5);
  const file = JSON.stringify([it.data.trackers(), it.data.events(DAY)]);
  assert.ok(!file.includes(String(spot(0, 0.3)[1])));
  assert.ok(file.length < 5000, `${file.length} characters`);
});

test('a backlog after a gap in the signal still gives hole times and never moves the group back', async () => {
  const it = await tracking();
  await it.drive('10:00', 10, 0, 0.8);
  it.now = at('10:40');
  await it.drive('10:10', 30, 0.8, 3.2, false);
  assert.deepEqual((await it.logged('seen')).map((/** @type {any} */ e) => e.i), [1, 2, 3]);
  const { live } = await it.sync();
  assert.equal(live.g1.at, at('10:40'));
  await it.report('10:12', spot(0, 0.9));
  await it.report('10:40', spot(3, 0.2));
  assert.deepEqual((await it.sync()).live, live);
  assert.equal((await it.logged('seen')).length, 3);
});

test('what a marshal says counts more than the tracker, and an undo takes it back', async () => {
  const it = await tracking();
  await it.drive('10:00', 20, 0, 1.5);
  const tap = event('seen', '10:20', { group: 'g1', i: 6, part: 0.5, src: 'marshal' });
  await it.post([tap]);
  await it.drive('10:21', 5, 6.6, 7.3);
  assert.equal((await it.sync()).live.g1.i, 7);
  assert.deepEqual((await it.logged('seen')).map((/** @type {any} */ e) => e.i), [1, 6, 7]);

  const wrong = event('seen', '10:26', { group: 'g1', i: 15, part: 0.5, src: 'marshal' });
  await it.post([wrong]);
  await it.post([event('undo', '10:26', { ref: wrong.id })]);
  await it.drive('10:27', 10, 7.4, 8.4);
  assert.equal((await it.sync()).live.g1.i, 8);
  assert.equal((await it.logged('seen')).at(-1).i, 8);
});

test('a group that leaves the last green is finished, and its tracker is left alone', async () => {
  const it = await tracking();
  await it.post([event('seen', '10:00', { group: 'g1', i: 16, part: 0.5, src: 'marshal' })]);
  await it.drive('10:01', 20, 16.6, 17.98);
  for (let k = 0; k < 12; k++) {
    it.now += MINUTE / 2;
    await it.report('0:00', PLAN.lonLat([1500, -300 - k * 10]), { timestamp: String(it.now / 1000) });
  }
  const finished = await it.logged('group.finish');
  assert.equal(finished.length, 1);
  assert.ok(Math.abs(finished[0].at - at('10:21')) <= MINUTE);
  assert.deepEqual((await it.sync()).live, {});
  await it.report('10:26', spot(3, 0.5));
  assert.equal((await it.logged('group.finish')).length, 1);
  assert.deepEqual((await it.sync()).live, {});
});

test('a cart that drives past the last green after two holes has not finished', async () => {
  const it = await tracking();
  await it.drive('10:00', 25, 0, 1.9);
  await it.drive('10:26', 1, 16.9, 17.98);
  for (let k = 0; k < 10; k++) {
    it.now += MINUTE / 2;
    await it.report('0:00', PLAN.lonLat([1500, -300]), { timestamp: String(it.now / 1000) });
  }
  await it.drive('10:33', 10, 2.1, 2.9);
  assert.deepEqual(await it.logged('group.finish'), []);
  assert.equal((await it.sync()).live.g1.i, 2);
});

test('positions before the round and away from the course do not show on the board', async () => {
  const it = await tracking({ time: '9:00' });
  await it.report('9:00', spot(17, 1));
  assert.deepEqual((await it.sync()).live, {});
  it.now = at('10:00');
  await it.report('10:00', spot(0, 0));
  await it.report('10:01', PLAN.lonLat([5000, 5000]));
  const { live, trackers } = await it.sync();
  assert.deepEqual(live.g1.point, spot(0, 0));
  assert.equal(trackers[0].heardAt, it.now);
  assert.equal(JSON.stringify(it.data.trackers()).includes(String(PLAN.lonLat([5000, 5000])[0]).slice(0, 8)), false);
});

test('a tracker that is taken away or given to others leaves the group', async () => {
  const it = await tracking();
  await it.report('10:00', spot(0, 0.1));
  assert.ok((await it.sync()).live.g1);
  await it.post([booking('g2', '10:00'), event('tracker.give', '10:00', { group: 'g2', tracker: 'CART07' })]);
  assert.deepEqual((await it.sync()).live, {});
  assert.equal((await it.sync()).trackers[0].group, 'g2');
  await it.post([event('tracker.take', '10:00', { tracker: 'CART07' })]);
  assert.equal((await it.sync()).trackers[0].group, null);
});

test('a tracker given out the evening before begins with the new day', async () => {
  const it = await tracking({ time: '20:00' });
  await it.report('20:00', null);
  const tomorrow = '2026-06-11', later = 24 * HOUR;
  await it.post([{ ...booking('g9', '10:00'), tee: at('10:00') + later }, event('tracker.give', '20:00', { group: 'g9', tracker: 'CART07' })], it.key, tomorrow);
  assert.equal((await it.sync()).trackers[0].group, 'g1');
  it.now = at('10:00') + later;
  await it.report('10:00', spot(0, 0.2), { timestamp: String(it.now / 1000) });
  const { trackers, live } = await it.sync(`day=${tomorrow}`);
  assert.equal(trackers[0].group, 'g9');
  assert.equal(live.g9.i, 0);
  assert.deepEqual((await it.sync()).live, {}, 'yesterday has no live positions');
});

test('a tracker always gets 200 and an empty list, only a wrong secret gets 404', async () => {
  const it = await tracking();
  const bad = ['', '{', '{"_type":"lwt"}', 'id=CART07', 'id=CART07&lat=abc&lon=1&timestamp=x', '{"location":{"coords":null},"device_id":"x"}', `id=${'x'.repeat(2 * 1024 * 1024)}`];
  for (const body of bad) {
    const answer = await it.send('POST', it.path, { body });
    assert.deepEqual([answer.status, answer.text], [200, '[]'], body.slice(0, 40));
  }
  assert.equal((await it.send('GET', `${it.path}?id=CART07&notificationToken=abc`)).status, 200);
  assert.equal((await it.send('GET', '/track/wrong')).status, 404);
  assert.equal((await it.send('POST', '/api/track-address', { key: it.key })).status, 200);
  assert.equal((await it.send('GET', it.path)).status, 404, 'the old address stops working');
});

test('a tracker gets 200 even when the database fails', async t => {
  const it = await tracking();
  t.mock.method(console, 'error', () => {});
  t.mock.method(it.data, 'saveTracker', () => { throw new Error('disk full'); });
  await it.report('10:00', spot(0, 0.1));
});

test('people can still read the board when nothing can be written any more', async t => {
  const it = await claimed({ course });
  await it.post([booking('g1', '9:00')]);
  it.now += 24 * HOUR;
  t.mock.method(console, 'error', () => {});
  t.mock.method(it.data, 'transaction', () => { throw new Error('quota'); });
  t.mock.method(it.data, 'useLink', () => { throw new Error('quota'); });
  assert.equal((await it.sync()).events.length, 1);
  const { status, body } = await it.post([booking('g2', '9:00')]);
  assert.equal(status, 500);
  assert.ok(!body.error.includes('quota'), 'details stay in the log of the server');
});

test('phones, OwnTracks, Traccar servers and LoRaWAN networks can all report', async () => {
  const it = await tracking();
  const [lon, lat] = spot(0, 0.3), time = new Date(at('10:00')).toISOString();
  /** @type {[string, unknown][]} */
  const messages = [
    [`?id=OLD&timestamp=${at('10:00') / 1000}&lat=${lat}&lon=${lon}&batt=80`, ''],
    ['', { location: { timestamp: time, coords: { latitude: lat, longitude: lon, accuracy: 5 }, battery: { level: 0.5, is_charging: false } }, device_id: 'NINE' }],
    ['', { _type: 'location', tid: 'OT', tst: at('10:00') / 1000, lat, lon, batt: 70 }],
    ['', { position: { fixTime: time, serverTime: time, valid: true, latitude: lat, longitude: lon, accuracy: 0, attributes: { batteryLevel: 60 } }, device: { uniqueId: '356938035643809', phone: '555 0100' } }],
    ['', { end_device_ids: { device_id: 'lora' }, received_at: time, uplink_message: { decoded_payload: { latitude: lat, longitude: lon } } }],
    ['?event=up', { time, deviceInfo: { deviceName: 'chirp' }, object: { latitude: lat, longitude: lon } }],
  ];
  for (const [query, body] of messages) assert.equal((await it.send('POST', it.path + query, { body })).text, '[]');
  const { trackers } = await it.sync();
  assert.deepEqual(trackers.map((/** @type {any} */ t) => t.id).sort(), ['356938035643809', 'NINE', 'OLD', 'OT', 'chirp', 'lora']);
});

test('a deleted tracker comes back with its group when it reports again', async () => {
  const it = await tracking();
  await it.report('10:00', null);
  await it.send('DELETE', '/api/trackers/CART07', { key: it.key });
  assert.deepEqual((await it.sync()).trackers, []);
  await it.report('10:00', null);
  assert.equal((await it.sync()).trackers[0].group, 'g1');
});

// On Cloudflare, with a stand-in for its storage

test('the Worker passes requests to one object, and an alarm erases names at night', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: at('10:00') });
  const { db } = open(':memory:');
  let alarm = /** @type {number|null} */ (null);
  const object = new CourseServer({ storage: {
    sql: { exec: (sql, ...values) => { const rows = db.prepare(sql).all(...values); return { toArray: () => rows }; } },
    transactionSync: fn => { db.exec('SAVEPOINT s'); const result = fn(); db.exec('RELEASE s'); return result; },
    getAlarm: async () => alarm, setAlarm: async at => { alarm = at; },
  } });
  const env = { COURSE: { getByName: () => object } };
  const ask = (/** @type {string} */ path, /** @type {RequestInit} */ o = {}) => worker.fetch(new Request(`https://course.test${path}`, o), env);
  const { key } = await (await ask('/api/claim', { method: 'POST' })).json(), headers = { authorization: `Bearer ${key}` };
  await ask('/api/events', { method: 'POST', headers, body: JSON.stringify({ day: DAY, events: [booking('g1', '9:00')] }) });
  assert.equal((await ask('/server/app.js')).status, 404);
  assert.equal(alarm, at('11:00'));

  t.mock.timers.setTime(at('10:00') + 48 * HOUR);
  await object.alarm();
  assert.ok(alarm > Date.now());
  assert.equal(JSON.stringify(object.data.events(DAY)).includes('Party'), false);

  t.mock.method(console, 'error', () => {});
  env.COURSE.getByName = () => { throw new Error('over the limit'); };
  const down = await ask('/api/hello');
  assert.equal(down.status, 503);
  assert.equal(down.headers.get('access-control-allow-origin'), '*');
});

// The real server

const folders = /** @type {string[]} */ ([]);
const newFolder = async () => { const f = await mkdtemp(join(tmpdir(), 'tee-sheepa-')); folders.push(f); return f; };
after(() => Promise.all(folders.map(f => rm(f, { recursive: true, force: true, maxRetries: 5 }))));

test('the Node server gives out the app and nothing else', async () => {
  const running = await start({ port: 0, host: '127.0.0.1', folder: await newFolder() });
  const home = `http://127.0.0.1:${running.port}`;
  const page = await fetch(`${home}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<title>Tee-SheePa/);
  assert.match(page.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('referrer-policy'), 'strict-origin');
  assert.equal(page.headers.get('keep-alive'), 'timeout=120');
  const again = await fetch(`${home}/index.html`, { headers: { 'if-none-match': page.headers.get('etag') ?? '' } });
  assert.equal(again.status, 304);
  const script = await fetch(`${home}/core/day.js`);
  assert.match(script.headers.get('content-type') ?? '', /javascript/);
  assert.equal(script.headers.get('content-encoding'), 'gzip');
  assert.match(await script.text(), /export function foldDay/);
  const picture = await fetch(`${home}/assets/icons/icon-192.png`);
  assert.deepEqual([picture.headers.get('content-encoding'), Number(picture.headers.get('content-length'))], [null, (await picture.arrayBuffer()).byteLength]);
  const library = await fetch(`${home}/courses/index.json`);
  assert.deepEqual([library.status, library.headers.get('content-type')], [200, 'application/json']);
  await library.text();
  assert.equal((await fetch(`${home}/api/hello`)).headers.get('content-type'), 'application/json');

  // fetch would tidy up these paths, a stranger would not.
  for (const path of ['/package.json', '/server/app.js', '/.git/config', '/data/tee-sheepa.db', '/core/../package.json', '/core/%2e%2e/package.json', '/core/..%2fpackage.json',
    '/core/..\\package.json', '/core/..%5cpackage.json', '/core//day.js', '/core/', '/core', '/core/day.js::$DATA', '/core/%00', '/node_modules/typescript/package.json', '//etc/passwd', '/app/.hidden', '*', '/%']) {
    const status = await raw(running.port, path);
    assert.ok(status === 404 || status === 400, `${path} got ${status}`);
  }
  await running.close();
});

/** Send a path as it is. @param {number} port @param {string} path @returns {Promise<number>} */
async function raw(port, path) {
  const socket = connect(port, '127.0.0.1');
  socket.end(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
  const [first] = await once(socket, 'data');
  socket.destroy();
  return Number(String(first).split(' ')[1]);
}

/** Start it the way people do. @param {string} folder @returns {Promise<{home: string, stop: () => Promise<unknown>}>} */
async function run(folder) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../server/node.js', import.meta.url))], {
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: folder }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const [line] = await once(child.stdout, 'data');
  const home = /http:\/\/\S+/.exec(String(line))?.[0] ?? '';
  return { home, stop: () => { const gone = once(child, 'exit'); child.kill('SIGKILL'); return gone; } };
}

test('what was answered with 200 survives a crash', async () => {
  const folder = await newFolder();
  const first = await run(folder);
  const { key } = await (await fetch(`${first.home}/api/claim`, { method: 'POST', body: '{"name":"Alex"}' })).json();
  const headers = { authorization: `Bearer ${key}` };
  const stored = await fetch(`${first.home}/api/events`, { method: 'POST', headers, body: JSON.stringify({ day: DAY, events: [booking('g1', '9:00')] }) });
  assert.equal(stored.status, 200);
  await first.stop();

  const second = await run(folder);
  const { events, me } = await (await fetch(`${second.home}/api/sync?day=${DAY}`, { headers })).json();
  assert.equal(events[0].group, 'g1');
  assert.equal(me.name, 'Alex');
  await second.stop();
});

test('the refusal of a large body arrives over a real connection', async () => {
  const running = await start({ port: 0, host: '127.0.0.1', folder: await newFolder() });
  for (const [path, status] of [['claim', 413], ['restore', 401]]) {
    const answer = await fetch(`http://127.0.0.1:${running.port}/api/${path}`, { method: 'POST', body: 'x'.repeat(3 * 1024 * 1024) });
    assert.equal(answer.status, status);
    assert.ok((await answer.json()).error);
  }
  await running.close();
});

test('an erased name is gone from every file while the server runs on', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const folder = await newFolder();
  let now = at('10:00');
  const running = await start({ port: 0, host: '127.0.0.1', folder, now: () => now }), home = `http://127.0.0.1:${running.port}`;
  t.after(() => running.close());
  const { key } = await (await fetch(`${home}/api/claim`, { method: 'POST' })).json();
  await fetch(`${home}/api/events`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ day: DAY, events: [booking('g1', '9:00')] }) });
  const found = async () => {
    const files = await Promise.all(['.db', '.db-wal'].map(end => readFile(join(folder, `tee-sheepa${end}`))));
    return files.some(f => f.includes('Party g1'));
  };
  assert.equal(await found(), true);
  now += 48 * HOUR;
  t.mock.timers.tick(HOUR);
  for (let k = 0; k < 100 && await found(); k++) await new Promise(done => { setTimeout(done, 20); });
  assert.equal(await found(), false);
});

test('seven daily copies are kept, and old names leave them too', async () => {
  const folder = await newFolder();
  for (let k = 0; k < 9; k++) {
    const now = () => at('10:00') + k * 24 * HOUR;
    const running = await start({ port: 0, host: '127.0.0.1', folder, now });
    if (k === 0) {
      const { key } = await (await fetch(`http://127.0.0.1:${running.port}/api/claim`, { method: 'POST' })).json();
      await fetch(`http://127.0.0.1:${running.port}/api/events`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ day: DAY, events: [booking('g1', '9:00')] }) });
    }
    await running.close();
    if (k === 1) assert.ok((await readFile(join(folder, 'copies', 'tee-sheepa-2026-06-11.db'))).includes('Party g1'));
    if (k === 2) assert.ok(!(await readFile(join(folder, 'copies', 'tee-sheepa-2026-06-11.db'))).includes('Party g1'));
  }
  const copies = await readdir(join(folder, 'copies'));
  assert.deepEqual(copies.sort(), Array.from({ length: 7 }, (_, k) => `tee-sheepa-2026-06-${12 + k}.db`));
  assert.ok(!(await readFile(join(folder, 'tee-sheepa.db'))).includes('Party g1'));
  const db = new Database(join(folder, 'copies', copies[0]), { readOnly: true });
  const rows = db.prepare('SELECT id, body FROM event').all();
  db.close();
  assert.equal(inOrder(rows.map(r => checkEvent({ id: r.id, ...JSON.parse(String(r.body)) })))[0].type, 'group.add');
});
