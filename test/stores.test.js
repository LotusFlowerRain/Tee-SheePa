// @ts-check
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { readBackup } from '../core/backup.js';
import { makeCourse } from '../core/course.js';
import { foldDay } from '../core/day.js';
import { atTime } from '../core/time.js';
import { memoryDb, openDb } from '../app/stores/db.js';
import { LocalStore, eraseLeftNames } from '../app/stores/local.js';
import { claim, connect, disconnect, openStore, startLocal } from '../app/stores/open.js';
import { ServerStore } from '../app/stores/server.js';
import { PARS } from './helpers.js';

const TZ = 'America/Los_Angeles', DAY = '2026-06-10', NEXT = '2026-06-11';
const course = makeCourse({ name: 'Test Links', tz: TZ, pars: PARS });
/** A clock time at the course. @param {number} hour @param {string} [day] */
const at = (hour, day = DAY) => atTime(day, hour * 60, TZ);
const booking = (/** @type {string} */ id, name = 'Miller') => /** @type {const} */ ({ type: 'group.add', group: id, tee: at(9), name, size: 4, mode: 'cart', route: 'ab' });
const seen = (/** @type {string} */ group, i = 3) => /** @type {const} */ ({ type: 'seen', group, i, part: null, src: 'marshal' });

// A page, as far as the stores look at it.
const page = Object.assign(new EventTarget(), { hidden: false });
/** @param {boolean} hidden */
const hide = hidden => { page.hidden = hidden; page.dispatchEvent(new Event('visibilitychange')); };
const win = new EventTarget();
/** @type {Map<string, string>} */
const drawer = new Map();
const storage = { getItem: (/** @type {string} */ k) => drawer.get(k) ?? null, setItem: (/** @type {string} */ k, /** @type {string} */ v) => { drawer.set(k, v); }, removeItem: (/** @type {string} */ k) => { drawer.delete(k); } };
/** @type {string[]} */
let addressBar = [];
Object.assign(globalThis, {
  document: page, location: { origin: 'https://golf.example' }, history: { replaceState: (/** @type {any} */ _s, /** @type {any} */ _t, /** @type {string} */ url) => { addressBar.push(url); } },
  addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win),
});

/** Wait until something is true, without moving the clock. @param {() => unknown} ready */
async function until(ready) {
  for (let i = 0; i < 3000; i++) { if (ready()) return; await turn(); }
  assert.fail(`This never happened: ${ready}`);
}
const settle = async () => { for (let i = 0; i < 40; i++) await turn(); };
/** Let time pass, second by second. @param {number} seconds */
async function pass(seconds) {
  for (let i = 0; i < seconds; i++) { mock.timers.tick(1000); for (let k = 0; k < 6; k++) await turn(); }
  await settle();
}

/** @type {{close(): void}[]} */
let open = [];
/** @template {{close(): void}} T @param {T} store @returns {T} */
const using = store => { open.push(store); return store; };

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: at(8) });
  page.hidden = false;
  drawer.clear();
  addressBar = [];
});
afterEach(() => {
  mock.timers.reset();
  open.forEach(s => s.close());
  open = [];
});

// This browser

/** @param {import('../app/stores/db.js').Db} db */
const local = async db => using(await new LocalStore({ db }).open());
async function localDb(c = course) {
  const db = memoryDb();
  await db.set('course', c);
  return db;
}

test('what was recorded is there after a reload, and can be undone', async () => {
  const db = await localDb();
  const store = await local(db);
  assert.equal(store.day, DAY);
  store.record(booking('a'));
  const id = store.record({ type: 'group.start', group: 'a' });
  await settle();
  assert.equal(store.health.state, 'ok');
  const again = await local(db);
  assert.equal(again.events.length, 2);
  again.undo(id);
  assert.equal(foldDay(again.events).groups.a.startedAt, null);
  assert.deepEqual(await again.days(), [DAY]);
});

test('two windows show the same day, the same course, and forget a day together', async () => {
  const db = await localDb();
  const [desk, tv] = [await local(db), await local(db)];
  desk.record(booking('a'));
  tv.record(booking('b'));
  await until(() => desk.events.length === 2 && tv.events.length === 2);
  assert.deepEqual(desk.events, tv.events);
  await desk.saveCourse({ ...course, name: 'New name' });
  await until(() => tv.course?.name === 'New name');
  await tv.deleteDay(DAY);
  await until(() => desk.events.length === 0);
});

test('a whole tee sheet is written in one step, so nobody finds half of it after closing the window', async () => {
  const db = await localDb();
  /** @type {number[]} */
  const writes = [];
  const { addEvents } = db;
  db.addEvents = async rows => { writes.push(rows.length); await turn(); return addEvents(rows); };
  const store = await local(db);
  const ids = store.recordAll(Array.from({ length: 200 }, (_, i) => booking(`g${i}`)));
  await settle();
  assert.deepEqual(writes, [200]);
  assert.deepEqual((await db.events(DAY)).map(e => e.id), ids);
  assert.deepEqual([new Set(ids).size, ids], [200, [...ids].sort()], 'in the order of the list');
});

test('the browser asks before the window is closed only when something would be lost', async () => {
  const db = await localDb(), { addEvents } = db;
  const store = await local(db);
  assert.equal(store.atRisk, false);
  store.record(booking('a'));
  assert.equal(store.atRisk, true, 'on its way to the disk');
  await settle();
  assert.equal(store.atRisk, false);
  db.addEvents = async () => { throw new DOMException('no room', 'QuotaExceededError'); };
  store.record(booking('b'));
  await settle();
  assert.equal(store.atRisk, true, 'the disk is full');
  db.addEvents = addEvents;
  await pass(20);
  assert.equal(store.atRisk, false);

  const nowhere = await local(memoryDb('Nothing is kept.'));
  assert.equal(nowhere.atRisk, false, 'nothing was entered');
  nowhere.record(booking('a'));
  await settle();
  assert.equal(nowhere.atRisk, true);

  const server = fakeServer();
  server.offline = true;
  const box = memoryDb(), phone = await remote('sam', box);
  phone.record(seen('a'));
  assert.equal(phone.atRisk, true);
  await settle();
  assert.equal(phone.atRisk, false, 'it waits on this phone and is sent the next time');
  box.putOutbox = async () => { throw new DOMException('no room', 'QuotaExceededError'); };
  phone.record(seen('b'));
  await settle();
  assert.equal(phone.atRisk, true);
  server.offline = false;
  await pass(70);
  assert.equal(phone.atRisk, false, 'the server has it');
});

test('a full disk is said in a sentence, and the entries are saved once there is room', async () => {
  const db = await localDb();
  const { addEvents } = db;
  db.addEvents = async () => { throw new DOMException('no room', 'QuotaExceededError'); };
  const store = await local(db);
  store.record(booking('a'));
  await settle();
  assert.equal(store.health.state, 'problem');
  assert.match(store.health.text, /disk of this computer is full/);
  assert.equal(store.events.length, 1, 'still on the screen');
  assert.equal((await store.backup()).days[DAY].length, 1, 'and in the backup');
  hide(false); // looking at the window again reads the disk, which must not take the entry away
  await settle();
  assert.equal(store.events.length, 1);
  db.addEvents = addEvents;
  await pass(20);
  assert.equal(store.health.state, 'ok');
  assert.equal((await db.events(DAY)).length, 1);
});

test('storage that goes away while the window is open is said, and nothing crashes', async () => {
  const db = await localDb();
  const store = await local(db);
  store.record(booking('a'));
  await settle();
  db.get = async () => { throw new DOMException('closed', 'InvalidStateError'); };
  hide(false);
  await settle();
  assert.equal(store.health.state, 'problem');
  assert.equal(store.events.length, 1);
});

test('without a database the app works and says that nothing is kept', async () => {
  const db = await openDb(); // Node has no IndexedDB, like a browser that blocks it
  assert.match(db.problem, /gone when you close it/);
  await db.set('course', course);
  const store = await local(db);
  store.record(booking('a'));
  await settle();
  assert.deepEqual(store.health, { state: 'problem', text: db.problem });
  assert.equal(store.events.length, 1);
  await db.deleteDay(DAY);
  await db.remove('course');
});

test('the board moves to the new day after midnight at the course', async () => {
  const store = await local(await localDb());
  store.record(booking('a'));
  mock.timers.setTime(at(0, NEXT) - 5000);
  await settle();
  assert.equal(store.day, DAY);
  await pass(25);
  assert.equal(store.day, NEXT);
  assert.equal(store.events.length, 0);
  assert.equal((await store.read(DAY)).length, 1);
});

test('somebody who reads an old day at midnight is left alone', async () => {
  const store = await local(await localDb());
  await store.openDay('2026-06-01');
  mock.timers.setTime(at(0, NEXT));
  await pass(25);
  assert.equal(store.day, '2026-06-01');
});

test('a computer that slept over night shows the new day as soon as it wakes up', async () => {
  const store = await local(await localDb());
  hide(true);
  mock.timers.setTime(at(6, NEXT));
  hide(false);
  await until(() => store.day === NEXT);
});

test('names are erased when they are older than the course wants, and times stay', async () => {
  const db = await localDb();
  const add = (/** @type {string} */ day) => db.addEvents([{ day, event: { id: `x${day}`, at: at(8, day), ...booking('a') } }]);
  await add('2026-06-08'); await add('2026-06-09');
  const store = await local(db);
  const name = async (/** @type {string} */ day) => foldDay(await store.read(day)).groups.a.name;
  assert.equal(await name('2026-06-08'), '');
  assert.equal(foldDay(await store.read('2026-06-08')).groups.a.tee, at(9));
  assert.equal(await name('2026-06-09'), 'Miller', 'yesterday is kept for a day');
  mock.timers.setTime(at(1, NEXT));
  await pass(25);
  assert.equal(await name('2026-06-09'), '');
  await store.openDay('2026-06-08');
  store.record({ type: 'group.edit', group: 'a', patch: { name: 'Late' } });
  await settle();
  assert.equal(await name('2026-06-08'), '', 'a name added to an old day is not kept either');
});

test('a clock that was wrong once does not stop the erasing for good', async () => {
  const db = await localDb();
  await db.set('namesErasedTo', '2036-01-01');
  await db.addEvents([{ day: '2026-06-01', event: { id: 'x', at: at(8), ...booking('a') } }]);
  const store = await local(db);
  assert.equal(foldDay(await store.read('2026-06-01')).groups.a.name, '');
});

test('a course that cannot be right is refused before it replaces the good one', async () => {
  const store = await local(await localDb());
  await assert.rejects(store.saveCourse({ ...course, tz: 'Moon' }), /not a time zone/);
  assert.equal(store.course?.tz, TZ);
});

test('restoring a backup replaces everything, in every window', async () => {
  const [from, db] = [await local(await localDb()), await localDb({ ...course, name: 'Old' })];
  from.record(booking('a'));
  await settle();
  const backup = readBackup(JSON.stringify(await from.backup()));
  from.close();
  const [desk, tv] = [await local(db), await local(db)];
  desk.record(booking('b'));
  await settle();
  await desk.restore(backup);
  await until(() => tv.course?.name === 'Test Links' && tv.events.length === 1);
  assert.deepEqual(desk.events, backup.days[DAY]);
  assert.equal(desk.lastBackup, backup.savedAt);
});

test('the browser is asked to keep the data after the first booking, once', async () => {
  let asked = 0;
  Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: async () => { asked++; return true; } } });
  const store = await local(await localDb());
  store.record({ type: 'paths', only: true });
  await settle();
  assert.equal(asked, 0);
  store.recordAll([booking('a'), booking('b')]);
  await settle();
  store.record(booking('c'));
  await settle();
  assert.equal(asked, 1);
  assert.equal(store.persisted, true);
});

test('the backup file is written once an hour when something changed', async () => {
  let content = '', writes = 0, permission = 'granted', broken = false;
  const handle = {
    name: 'golf.json', queryPermission: async () => permission, requestPermission: async () => (permission = 'granted'),
    createWritable: async () => {
      if (broken) throw new DOMException('gone', 'NotFoundError');
      let text = '';
      return { write: async (/** @type {string} */ s) => { text += s; }, close: async () => { content = text; writes++; }, abort: async () => {} };
    },
  };
  Object.assign(globalThis, { showSaveFilePicker: async () => handle });
  if (!navigator.locks) Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (/** @type {any} */ _n, /** @type {any} */ _o, /** @type {any} */ f) => f({}) } });
  const db = await localDb();
  const store = await local(db);
  assert.equal(await store.chooseBackupFile(), true);
  assert.deepEqual([writes, store.lastBackup, store.backupFile], [1, at(8), { name: 'golf.json', state: 'ok' }]);
  await pass(1);
  store.record(booking('a'));
  await pass(60);
  assert.equal(writes, 1, 'not every minute');
  mock.timers.setTime(at(9) + 1000);
  await pass(21);
  assert.equal(writes, 2);
  assert.equal(JSON.parse(content).days[DAY].length, 1);
  mock.timers.setTime(at(11));
  await pass(21);
  assert.equal(writes, 2, 'nothing changed');

  permission = 'prompt'; // as after a restart of the browser
  const again = await local(db);
  assert.equal(again.backupFile?.state, 'ask');
  await again.allowBackupFile();
  assert.deepEqual([writes, again.backupFile?.state], [3, 'ok']);
  broken = true;
  await again.allowBackupFile();
  assert.equal(again.backupFile?.state, 'failed');
  assert.equal(again.lastBackup, at(11) + 21000, 'the last good one');
});

// A server

/** A server that follows docs/api.md closely enough, with switches for what goes wrong. */
function fakeServer() {
  const server = {
    /** @type {Record<string, any[]>} */
    log: {},
    gen: 1, rev: 1, course: /** @type {any} */ (course), ahead: 0,
    /** @type {Record<string, {role: string, name: string}>} */
    keys: { boss: { role: 'manager', name: 'Alex' }, sam: { role: 'marshal', name: 'Sam' } },
    offline: false, loseAnswers: false, portal: false, broken: false,
    /** @type {string[]} */
    requests: [],
    posts: 0,
    now: () => Date.now() + server.ahead,
    /** @param {string} day @param {any[]} events @param {string} by */
    add(day, events, by) {
      const log = server.log[day] ??= [];
      for (const e of events) if (!log.some(x => x.id === e.id)) log.push({ ...e, at: Math.min(e.at, server.now()), by });
      return log.length;
    },
  };
  /** @param {any} body @param {number} [status] */
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  Object.assign(globalThis, {
    fetch: async (/** @type {string} */ url, /** @type {RequestInit} */ init) => {
      const { pathname, searchParams, origin } = new URL(url, 'https://golf.example');
      server.requests.push(`${init.method} ${origin === 'https://golf.example' ? '' : origin}${pathname}`);
      await turn();
      if (server.offline) throw new TypeError('Failed to fetch');
      if (server.portal) return new Response('<html>Welcome to the clubhouse network</html>');
      const body = init.body ? JSON.parse(String(init.body)) : {};
      if (pathname === '/api/claim') return Object.keys(server.keys).length ? json({ error: 'This server already belongs to somebody.' }, 409) : json({ key: 'new', ...(server.keys.new = { role: 'manager', name: body.name }) }, 201);
      const me = server.keys[/** @type {any} */ (init.headers).authorization?.slice(7)];
      if (!me) return json({ error: 'No.' }, 401);
      switch (`${init.method} ${pathname}`) {
        case 'GET /api/sync': {
          const day = String(searchParams.get('day')), log = server.log[day] ?? [], since = searchParams.get('since');
          const full = since === null || Number(searchParams.get('gen')) !== server.gen || Number(since) > log.length;
          return json({
            now: server.now(), day, gen: server.gen, seq: log.length, full, events: full ? log : log.slice(Number(since)),
            rev: server.rev, course: Number(searchParams.get('rev')) === server.rev ? null : server.course, live: {}, trackers: [], me,
          });
        }
        case 'POST /api/events': {
          server.posts++;
          if (server.broken) return json({ error: 'The server could not do this.' }, 500);
          if (me.role === 'marshal' && body.events.some((/** @type {any} */ e) => e.type === 'group.add')) return json({ error: 'A marshal cannot change this.' }, 403);
          if (body.events.some((/** @type {any} */ e) => e.i === 71)) return json({ error: 'There is no such hole.' }, 400);
          const seq = server.add(body.day, body.events, me.name);
          if (server.loseAnswers) return new Promise((_, fail) => { init.signal?.addEventListener('abort', () => fail(new DOMException('late', 'AbortError'))); });
          return json({ seq });
        }
        case 'PUT /api/course':
          if (body.rev !== server.rev) return json({ error: 'Somebody else changed the course.' }, 409);
          server.course = body.course;
          return json({ rev: ++server.rev });
        case 'GET /api/days': return json({ days: Object.keys(server.log).sort().reverse().map(day => ({ day, groups: 1 })) });
        case 'POST /api/links': return json({ id: '1', role: body.role, name: body.name, createdAt: 1, usedAt: null, me: false, key: 'fresh' }, 201);
        case 'GET /api/track-address': return json({ path: '/track/secret' });
        default: return json({ error: 'There is nothing at this address.' }, 404);
      }
    },
  });
  return server;
}
/** @param {string} key @param {import('../app/stores/db.js').Db} [db] */
const remote = async (key, db = memoryDb()) => using(await new ServerStore({ address: '', key, db }).open());

test('two phones see what the other one records', async () => {
  const server = fakeServer();
  const [boss, sam] = [await remote('boss'), await remote('sam')];
  assert.deepEqual([sam.role, sam.me, sam.course?.name, sam.day], ['marshal', 'Sam', 'Test Links', DAY]);
  boss.record(booking('a'));
  assert.equal(boss.events.length, 1, 'on the screen at once');
  assert.deepEqual([boss.health.state, boss.health.text], ['waiting', '1 entry is waiting to be sent.']);
  await pass(1);
  assert.equal(boss.health.state, 'ok');
  await pass(15);
  assert.equal(sam.events.length, 1);
  assert.equal(boss.events[0].by, 'Alex');
  assert.equal(server.posts, 1);
});

test('a page nobody looks at does not ask, and asks at once when it is opened', async () => {
  const server = fakeServer();
  await remote('sam');
  hide(true);
  await pass(20);
  const before = server.requests.length;
  await pass(60);
  assert.equal(server.requests.length, before);
  hide(false);
  await settle();
  assert.equal(server.requests.length, before + 1);
});

test('without a signal the entries wait, survive a restart, and arrive once', async () => {
  const server = fakeServer(), db = memoryDb();
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  const phone = await remote('sam', db);
  server.offline = true;
  phone.record({ type: 'group.start', group: 'a' });
  phone.record(seen('a'));
  await pass(10);
  assert.equal(phone.health.state, 'waiting');
  assert.match(phone.health.text, /^No connection. 2 entries are waiting to be sent. Last news at 0?8:00/);
  phone.close();

  const again = await remote('sam', db);
  assert.equal(again.events.length, 3, 'the board is there without a signal');
  assert.deepEqual([again.course?.name, again.role], ['Test Links', 'marshal']);
  await pass(2);
  server.offline = false;
  win.dispatchEvent(new Event('online'));
  await settle();
  assert.equal(again.health.state, 'ok');
  assert.deepEqual(server.log[DAY].map(e => e.type), ['group.add', 'group.start', 'seen']);
  assert.deepEqual(await db.outbox(''), []);
});

test('pauses grow to a minute while the server does not answer', async () => {
  const server = fakeServer();
  await remote('sam');
  server.offline = true;
  await pass(15);
  const before = server.requests.length;
  await pass(62); // 2, 4, 8, 16, 32
  assert.equal(server.requests.length - before, 5);
  await pass(600);
  assert.equal(server.requests.length - before, 15);
});

test('after a long time without a signal the notes go out within seconds, also when the first try fails', async () => {
  const server = fakeServer(), phone = await remote('sam');
  server.offline = true;
  phone.record(seen('a'));
  await pass(600);
  assert.equal(phone.health.state, 'waiting');
  // The phone says that it is online, but the first request still fails.
  win.dispatchEvent(new Event('online'));
  await settle();
  server.offline = false;
  await pass(3);
  assert.deepEqual([server.log[DAY]?.length, phone.health.state], [1, 'ok']);
});

test('an answer that never arrives does not lose or double an entry', async () => {
  const server = fakeServer(), db = memoryDb();
  const phone = await remote('sam', db);
  server.loseAnswers = true;
  phone.record(seen('a'));
  await pass(5);
  assert.equal(server.log[DAY].length, 1, 'the server has it');
  assert.equal((await db.outbox('')).length, 1, 'the phone does not know');
  assert.equal(phone.events.length, 1);
  await pass(20);
  server.loseAnswers = false;
  await pass(30);
  assert.equal(server.log[DAY].length, 1);
  assert.deepEqual([phone.events.length, phone.health.state, (await db.outbox('')).length], [1, 'ok', 0]);
});

test('the sign-in page of a guest network is not taken for the server', async () => {
  const server = fakeServer(), db = memoryDb();
  const phone = await remote('sam', db);
  server.portal = true;
  phone.record(seen('a'));
  await pass(5);
  assert.equal(phone.health.state, 'waiting');
  assert.equal((await db.outbox('')).length, 1);
});

test('one refused entry does not hold up the others, and the person hears about it', async () => {
  const server = fakeServer(), db = memoryDb();
  const phone = await remote('sam', db);
  phone.recordAll([seen('a', 1), seen('a', 2), seen('a', 71), booking('z'), seen('a', 4)]);
  await pass(2);
  assert.deepEqual(server.log[DAY].map(e => e.i), [1, 2, 4]);
  assert.equal(phone.events.length, 3, 'the screen shows what counts');
  assert.deepEqual(phone.refused.map(r => r.why), ['There is no such hole.', 'A marshal cannot change this.']);
  assert.deepEqual(phone.health, { state: 'problem', text: '2 entries were not accepted. The last one: A marshal cannot change this.' });
  const { posts } = server;
  await pass(30);
  assert.equal(server.posts, posts, 'not sent again');
  phone.close();
  const again = await remote('sam', db);
  assert.equal(again.refused.length, 2, 'also after a restart, until somebody has read it');
  await again.forgetRefused();
  await settle();
  assert.equal(again.health.state, 'ok');
  assert.deepEqual(await db.outbox(''), []);
});

test('a server in trouble keeps the entries waiting and the board going', async () => {
  const server = fakeServer();
  const phone = await remote('sam');
  server.broken = true;
  phone.record(seen('a'));
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  await pass(1);
  assert.equal(phone.events.length, 2);
  assert.match(phone.health.text, /could not do this. 1 entry is waiting/);
  server.broken = false;
  await pass(3);
  assert.equal(phone.health.state, 'ok');
});

test('an expired link is said in words and the entries wait for a new link', async () => {
  const server = fakeServer(), db = memoryDb();
  const phone = await remote('sam', db);
  delete server.keys.sam;
  phone.record(seen('a'));
  await pass(1);
  assert.deepEqual(phone.health, { state: 'problem', text: 'This link no longer works. Ask the manager for a new one. 1 entry is waiting to be sent.' });
  assert.equal(await db.get('serverDay'), undefined, 'names do not stay on the phone');
  phone.close();
  server.keys.sam2 = { role: 'marshal', name: 'Sam' };
  const again = await remote('sam2', db);
  assert.equal(server.log[DAY].length, 1);
  assert.equal(again.health.state, 'ok');
});

test('bookings the manager could not send yet are not lost when a link that may do less is opened', async () => {
  const server = fakeServer(), db = memoryDb();
  const desk = await remote('boss', db);
  server.offline = true;
  desk.record(booking('a'));
  desk.record(seen('a'));
  await settle();
  desk.close();
  server.offline = false;
  const sam = await remote('sam', db);
  await sam.sync();
  assert.deepEqual([server.log[DAY].map(e => e.type), sam.refused, sam.health.state], [['seen'], [], 'ok']);
  assert.deepEqual(sam.events.map(e => e.type), ['seen'], 'the screen shows what the server has');
  sam.close();
  const again = await remote('boss', db);
  await again.sync();
  assert.deepEqual(server.log[DAY].map(e => e.type), ['seen', 'group.add']);
  assert.deepEqual(await db.outbox(''), []);
});

test('the board is still there without a signal after a guest network said no once', async () => {
  const server = fakeServer(), db = memoryDb();
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  const phone = await remote('sam', db);
  const { sam } = server.keys;
  delete server.keys.sam;
  await phone.sync();
  assert.equal(phone.health.state, 'problem');
  server.keys.sam = sam;
  await phone.sync();
  phone.close();
  server.offline = true;
  const again = await remote('sam', db);
  await settle(); // a request still on its way would confuse the clock of the next test
  assert.equal(again.events.length, 1);
});

test('nothing comes back to the device when the answer arrives after the server was forgotten', async () => {
  const server = fakeServer(), db = memoryDb();
  const phone = await remote('sam', db);
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  const late = phone.sync();
  await turn();
  phone.close();
  await db.remove('server');
  await db.remove('serverDay');
  await late;
  assert.deepEqual([await db.get('server'), await db.get('serverDay')], [undefined, undefined]);
});

test('a window that is still open on another server does not mix its day into this one', async () => {
  const server = fakeServer(), db = memoryDb();
  const old = using(await new ServerStore({ address: 'https://old.example', key: 'sam', db }).open());
  (await remote('sam', db)).close();
  server.add(DAY, [{ id: 'old1', at: at(7), ...booking('a') }], 'Alex');
  await old.sync();
  old.close();
  server.log[DAY] = [{ id: 'new1', at: at(7), ...booking('b') }]; // the fake server stands in for both
  const desk = await remote('sam', db);
  await desk.sync();
  assert.deepEqual(desk.events.map(e => e.id), ['new1']);
});

test('a screen that breaks does not stop the questions to the server', async t => {
  const complaint = t.mock.method(console, 'error', () => {});
  const server = fakeServer();
  const tv = await remote('sam');
  const stop = tv.subscribe(() => { throw new Error('This screen is broken'); });
  await tv.sync();
  assert.match(String(complaint.mock.calls[0].arguments[0]), /broken/);
  tv.record({ type: 'hold.start', reason: 'Rain' });
  assert.equal(tv.events.length, 1, 'and what somebody enters is not lost');
  stop();
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  await pass(15);
  assert.equal(tv.events.length, 2);
});

test('a day that was rewritten on the server replaces the old one, but not what is still waiting', async () => {
  const server = fakeServer();
  const phone = await remote('sam');
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }, { id: 'b2', at: at(7), ...booking('b') }], 'Alex');
  await pass(15);
  assert.equal(phone.events.length, 2);
  server.log[DAY] = [{ id: 'b1', at: at(7), ...booking('a', '') }];
  server.gen = 2;
  server.broken = true;
  phone.record(seen('a'));
  await pass(1);
  assert.deepEqual(phone.events.map(e => e.type), ['group.add', 'seen']);
  assert.equal(foldDay(phone.events).groups.a.name, '');
});

test('a phone that is an hour off records the right time', async () => {
  for (const wrong of [-3600_000, 3600_000]) {
    const server = fakeServer();
    server.ahead = wrong;
    const phone = await remote('sam');
    assert.equal(phone.now(), Date.now() + wrong);
    phone.record(seen('a'));
    await pass(1);
    assert.ok(Math.abs(server.log[DAY][0].at - (at(8) + wrong)) < 2000);
    phone.close();
    mock.timers.setTime(at(8));
  }
});

test('the day follows the clock of the server and the calendar of the course', async () => {
  const server = fakeServer();
  mock.timers.setTime(at(20)); // already tomorrow in UTC
  const phone = await remote('sam');
  assert.equal(phone.day, DAY);
  phone.record(seen('a'));
  await pass(1);
  assert.equal(server.log[DAY].length, 1);
  mock.timers.setTime(at(0, NEXT));
  await pass(16);
  assert.equal(phone.day, NEXT);
  assert.equal(phone.events.length, 0);
});

test('a course that is set up in the evening gets its tee sheet for today, not for tomorrow', async () => {
  const server = fakeServer();
  Object.assign(server, { course: null, rev: 0 });
  mock.timers.setTime(at(20)); // already tomorrow in UTC, and without a course nobody knows the time zone
  const store = await remote('boss');
  assert.equal(store.day, NEXT);
  await store.saveCourse(course);
  assert.equal(store.day, DAY);
  store.record(booking('a'));
  await pass(1);
  assert.deepEqual(Object.keys(server.log), [DAY]);
});

test('entries of yesterday are sent to yesterday', async () => {
  const server = fakeServer();
  const phone = await remote('sam');
  server.offline = true;
  phone.record(seen('a'));
  await settle();
  mock.timers.setTime(at(6, NEXT));
  server.offline = false;
  await pass(1);
  phone.record(seen('b'));
  await pass(1);
  assert.deepEqual([server.log[DAY].length, server.log[NEXT].length], [1, 1]);
  assert.equal(phone.events.length, 1);
});

test('an answer for the day before does not end up on the day that was opened', async () => {
  const server = fakeServer();
  server.add(DAY, [{ id: 'b1', at: at(7), ...booking('a') }], 'Alex');
  server.add('2026-06-01', [{ id: 'c1', at: at(7), ...booking('c') }, { id: 'c2', at: at(7), ...booking('d') }], 'Alex');
  const phone = await remote('sam');
  void phone.sync();
  await turn();
  void phone.openDay('2026-06-01');
  void phone.openDay(DAY);
  await phone.openDay('2026-06-01');
  assert.deepEqual(phone.events.map(e => e.id), ['c1', 'c2']);
  assert.deepEqual((await phone.read(DAY)).map(e => e.id), ['b1']);
  assert.deepEqual(await phone.days(), [DAY, '2026-06-01']);
});

test('more than five hundred entries go in several requests', async () => {
  const server = fakeServer();
  const desk = await remote('boss');
  desk.recordAll(Array.from({ length: 1100 }, (_, i) => booking(`g${i}`)));
  await pass(2);
  assert.equal(server.log[DAY].length, 1100);
  assert.equal(server.posts, 3);
});

test('a course that somebody else changed first is not overwritten', async () => {
  const server = fakeServer();
  const boss = await remote('boss');
  server.course = { ...course, name: 'Theirs' };
  server.rev = 2;
  await assert.rejects(boss.saveCourse({ ...course, name: 'Mine' }), { message: 'Somebody else changed the course.' });
  assert.equal(boss.course?.name, 'Theirs');
  await boss.saveCourse({ ...course, name: 'Mine' });
  assert.deepEqual([server.course.name, server.rev], ['Mine', 3]);
  server.offline = true;
  await assert.rejects(boss.saveCourse(course), /no connection/);
  assert.equal(boss.course?.name, 'Mine');
});

test('links and the tracker address are complete addresses', async () => {
  fakeServer();
  const boss = await remote('boss');
  assert.equal((await boss.addLink('marshal', 'Sam')).url, 'https://golf.example/#k=fresh');
  assert.equal(await boss.trackAddress(), 'https://golf.example/track/secret');
});

// Which one to open

const at_ = (/** @type {string} */ hash) => ({ hash, pathname: '/app/', search: '' });
const start = async (hash = '') => using(await openStore(at_(hash), storage));
const saved = () => JSON.parse(drawer.get('tee-sheepa:server') ?? 'null');

test('a link is opened, taken out of the address bar and remembered', async () => {
  fakeServer();
  assert.equal((await start('#k=sam')).role, 'marshal');
  assert.deepEqual(addressBar, ['/app/']);
  const again = await start();
  assert.deepEqual([again.kind, again.role], ['server', 'marshal']);
  assert.equal((await start('#/demo')).kind, 'demo', 'the demo is always there');
  await disconnect(storage);
  assert.equal((await start()).kind, 'demo');
});

test('a manager who tries the link of a marshal stays the manager', async () => {
  fakeServer();
  await start('#k=boss');
  assert.equal((await start('#k=sam')).role, 'marshal');
  assert.equal(saved().key, 'boss');
  assert.equal((await start()).role, 'manager');
  await disconnect(storage);
});

test('a link that does not work does not replace one that does', async () => {
  fakeServer();
  await start('#k=sam');
  assert.equal((await start('#k=old')).health.state, 'problem');
  assert.equal(saved().key, 'sam');
  await start('#k=boss');
  assert.equal(saved().key, 'boss');
  await disconnect(storage);
});

test('a course in this browser is opened, and a server comes before it', async () => {
  fakeServer();
  using(await startLocal(course, storage));
  const store = await start();
  assert.deepEqual([store.kind, store.course?.name, store.day], ['local', 'Test Links', DAY]);
  using(await connect('golf.example/#k=boss', '', storage));
  assert.deepEqual(saved(), { address: '', key: 'boss', role: 'manager' });
  assert.equal((await start()).kind, 'server');
  await disconnect(storage);
  assert.equal((await start()).kind, 'local');
  await (await openDb()).remove('course');
});

test('a link that never worked does not hide the course in this browser', async () => {
  const server = fakeServer();
  using(await startLocal(course, storage));
  assert.equal((await start('#k=old')).health.state, 'problem');
  assert.equal((await start()).kind, 'local');
  server.offline = true;
  await start('#k=sam');
  assert.equal(saved().key, 'sam', 'without a signal nobody knows yet, so it is kept');
  await disconnect(storage);
  await (await openDb()).remove('course');
});

test('connecting to a wrong address or with a wrong key says why and changes nothing', async () => {
  const server = fakeServer();
  await assert.rejects(connect('http://', 'x', storage), /not an address/);
  await assert.rejects(connect('https://club.example', '', storage), /whole link/);
  await assert.rejects(connect('club.example/', 'nobody', storage), /no longer works/);
  assert.deepEqual(server.requests, ['GET https://club.example/api/sync']);
  server.offline = true;
  await assert.rejects(connect('', 'boss', storage), /no connection/);
  assert.equal(saved(), null);
});

test('a new server belongs to the first person, a second one is told', async () => {
  const server = fakeServer();
  server.keys = {};
  const store = using(await claim('', 'Alex', storage));
  assert.deepEqual([store.role, store.me, saved().key], ['manager', 'Alex', 'new']);
  await assert.rejects(claim('', 'Kim', storage), /already belongs/);
  assert.equal(saved().key, 'new');
  await disconnect(storage);
});

test('a browser that blocks its storage still opens the app', async () => {
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
  fakeServer();
  assert.equal(using(await openStore(at_('#k=sam'), blocked)).role, 'marshal');
  assert.equal(using(await openStore(at_(''), blocked)).kind, 'demo');
});

test('a link to a site without a server does not hide the course in this browser', async () => {
  using(await startLocal(course, storage));
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('Not found', { status: 404 });
  try { assert.equal((await start('#k=junk')).health.state, 'waiting'); } finally { globalThis.fetch = real; await turn(); }
  assert.equal(saved(), null);
  assert.equal((await start()).kind, 'local');
  await (await openDb()).remove('course');
});

test('names left behind in this browser are erased after the course has moved to a server', async () => {
  const db = memoryDb();
  await eraseLeftNames(db); // no course here, nothing to do
  await db.set('course', { ...course, keepNamesDays: 1 });
  const row = (/** @type {string} */ day, /** @type {string} */ name) => ({ day, event: { ...booking(`g-${day}`, name), id: `e-${day}`, at: at(8, day) } });
  await db.addEvents([row('2026-06-08', 'Alice'), row('2026-06-09', 'Boyd'), row(DAY, 'Clark')]);
  await eraseLeftNames(db);
  const names = async (/** @type {string} */ day) => (await db.events(day)).map(e => (e.type === 'group.add' ? e.name : ''));
  assert.deepEqual([await names('2026-06-08'), await names('2026-06-09'), await names(DAY)], [[''], ['Boyd'], ['Clark']]);
});
