// Golfers who check in with their own phone for one round.
// @ts-check
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { toGreen } from '../core/geo.js';
import { foldDay } from '../core/day.js';
import { MINUTE } from '../core/time.js';
import { Data } from '../server/data.js';
import { Database } from '../server/node.js';
import { DAY, at } from './helpers.js';
import { PLAN, booking, claimed, event, mapped, spot } from './server-helpers.js';

/** A course that lets golfers check in. @param {any[]} [groups] @param {string} [file] */
async function sharing(groups = [booking('g1', '10:00')], file) {
  const it = await claimed({ course: mapped, file });
  await it.post(groups);
  const { code } = (await it.send('POST', '/api/phones', { key: it.key })).body;
  return Object.assign(it, {
    code,
    /** With the code of a group, which the pro shop can show. @param {string} [group] */
    join: async (group = 'g1') => (await it.send('POST', '/api/round', { body: { code, group, join: true } })).body,
    /** With the code on the counter. @param {string} [name] */
    scan: async name => (await it.send('POST', '/api/round', { body: { code, name, join: true } })).body,
    /** What the pro shop does with the card on its screen. @param {number} number @param {string} group @param {string} [name] @param {string} [as] */
    place: async (number, group, name = '', as = it.key) => it.send('PUT', `/api/phones/${it.data.phones().find(p => p.number === number)?.id ?? 'none'}`, { key: as, body: { group, name } }),
    /** @param {string} key @param {string} time @param {[number, number]} point @param {object} [more] */
    here: async (key, time, [lon, lat], more = {}) => {
      it.now = Math.max(it.now, at(time));
      return it.send('POST', '/api/round/here', { key, body: { points: [{ ago: it.now - at(time), lon, lat, accuracy: 6, ...more }] } });
    },
  });
}
/** A phone that is open the whole time, a position every minute. @param {Awaited<ReturnType<typeof sharing>>} it @param {string} key @param {number} from hole @param {number} to @param {string} start @param {number} [each] minutes a hole */
async function walk(it, key, from, to, start, each = 14) {
  let last;
  for (let i = from, t = at(start); i <= to; i++) for (let m = 0; m < each; m++, t += MINUTE) {
    it.now = t;
    const [lon, lat] = spot(i, Math.min(0.97, m / (each - 1)));
    last = await it.send('POST', '/api/round/here', { key, body: { points: [{ ago: 0, lon, lat, accuracy: 6 }] } });
    if (last.status !== 200) return last;
  }
  return last;
}

test('a golfer scans the code on the counter, and learns nothing about who plays today', async () => {
  const it = await sharing([booking('g1', '10:00', { name: 'Adams' }), booking('g2', '10:10', { name: 'Boyd', size: 2 })]);
  const club = await it.send('POST', '/api/round', { body: { code: it.code } });
  assert.deepEqual(club.body, { course: 'Test Links', color: null, logo: null, tz: it.data.course().course?.tz, time: null });
  assert.deepEqual(it.data.phones(), [], 'looking is not checking in');
  const round = await it.scan('  Ana Boyd ');
  assert.match(round.key, /^[\w-]{27,}$/);
  assert.deepEqual([round.number, round.name, round.id, round.holes.length], [1, 'Ana Boyd', '', 18]);
  assert.deepEqual(Object.keys(round.holes[0]).sort(), ['green', 'label', 'length', 'line', 'par']);
  assert.doesNotMatch(club.text + JSON.stringify({ ...round, name: '' }), /Adams|Boyd|Party/);
  assert.equal(JSON.stringify((await it.send('GET', '/api/round', { key: round.key })).body), JSON.stringify((({ key, ...rest }) => rest)(round)), 'the same after the page was opened again');
  assert.equal((await it.scan()).number, 2, 'the same code works for everybody, each phone has a number of its own');
});

test('the pro shop types a name, and the phone belongs to that golfer and that group', async () => {
  const it = await sharing([booking('g1', '10:00'), booking('g2', '10:10')]), shop = await it.link('shop', 'Jo'), marshal = await it.link('marshal', 'Sam');
  const { key, number, mark } = await it.scan();
  // On the map at once, also before anybody has typed a name. No group moves because of it.
  assert.equal((await it.here(key, '10:02', spot(0, 0.1))).body.mark, mark);
  const before = await it.sync(`day=${DAY}`, shop);
  assert.deepEqual([before.phones[0].number, before.phones[0].name, before.phones[0].group, before.phones[0].point !== null, before.live], [number, '', null, true, {}]);
  assert.equal((await it.place(number, 'g2', 'Ana Boyd', marshal)).status, 403);
  assert.equal((await it.place(number, 'g9', 'Ana Boyd', shop)).status, 409);
  assert.equal((await it.place(77, 'g2', 'Ana Boyd', shop)).status, 404);
  assert.equal((await it.place(number, 'g2', ' Ana Boyd ', shop)).status, 200);
  // The phone hears of it with its next position, or when it asks.
  const told = (await it.here(key, '10:12', spot(0, 0.3))).body;
  assert.notEqual(told.mark, mark);
  const round = (await it.send('GET', '/api/round', { key })).body;
  assert.deepEqual([round.id, round.name, round.tee], ['g2', 'Ana Boyd', at('10:10')]);
  assert.equal((await it.sync()).live.g2.i, 0);
  // A mistake is corrected in the same way, and the wrong group forgets the phone.
  assert.equal((await it.place(number, 'g1', 'Ana Adams', shop)).status, 200);
  await it.here(key, '10:20', spot(1, 0.3));
  const { live, phones } = await it.sync();
  assert.deepEqual([Object.keys(live), phones[0].name, phones[0].group], [['g1'], 'Ana Adams', 'g1']);
});

test('a name goes with the round, and is in no copy of a restart that came too late', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tee-sheepa-')), it = await sharing([booking('g1', '10:00')], join(folder, 'test.db'));
  try {
    const { key, number } = await it.scan('Zebedee');
    await it.place(number, 'g1', 'Zebedee');
    it.restart();
    assert.deepEqual((await it.sync()).phones.map((/** @type {any} */ p) => [p.number, p.name, p.group]), [[number, 'Zebedee', 'g1']], 'still checked in');
    await it.post([event('group.finish', '10:30', { group: 'g1' })]);
    assert.doesNotMatch(it.stored(), /Zebedee/);
    assert.equal((await it.send('GET', '/api/round', { key })).status, 410);
  } finally {
    it.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('the desk hears at once that somebody has checked in', async () => {
  const it = await sharing(), marshal = await it.link('marshal', 'Sam');
  assert.equal((await it.send('GET', '/api/bell', { key: marshal })).status, 403);
  const { rung } = (await it.send('GET', '/api/bell?since=', { key: it.key })).body;
  let answered = false;
  const waiting = it.send('GET', `/api/bell?since=${rung}`, { key: it.key }).then(a => { answered = true; return a; });
  await new Promise(done => { setTimeout(done, 30); });
  assert.equal(answered, false, 'the question stays open');
  await it.scan();
  assert.equal((await waiting).body.rung, rung + 1);
});

test('somebody who plays with the code at home cannot keep golfers out', async () => {
  const it = await sharing();
  it.address = '9.9.9.9';
  for (let k = 0; k < 70; k++) assert.ok((await it.scan()).key);
  assert.equal(it.data.phones().length, 60, 'the oldest ones from there make room');
  it.address = '10.0.0.1';
  const golfer = await it.scan('Ana');
  it.address = '9.9.9.9';
  for (let k = 0; k < 70; k++) await it.scan();
  assert.equal((await it.here(golfer.key, '10:05', spot(0, 0.1))).status, 200, 'a golfer from another address stays');
  await it.send('DELETE', '/api/phones/waiting', { key: it.key });
  assert.deepEqual(it.data.phones(), [], 'one press removes all of them');
  await it.scan();
  it.now += 4 * 60 * MINUTE;
  await it.sync();
  assert.deepEqual(it.data.phones(), [], 'a phone that never said anything is forgotten');
});

test('a golfer without a name is not lost in a restart or a storm, and the round ends for them too', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tee-sheepa-')), it = await sharing([booking('g1', '10:00')], join(folder, 'test.db'));
  try {
    const { key } = await it.scan();
    await it.here(key, '11:30', spot(5, 0.2));
    await it.here(key, '13:20', spot(8, 0.2));
    it.restart();
    assert.equal((await it.here(key, '13:21', spot(8, 0.3))).status, 200);
    it.now = at('13:25');
    await it.post([event('hold.start', '13:25', { reason: 'Lightning' })]);
    it.now = at('16:50');
    await it.post([event('hold.end', '16:50')]);
    assert.equal((await it.here(key, '16:55', spot(8, 0.4))).status, 200);
    let min = 0;
    for (; min < 400; min++) if ((await it.here(key, new Date(at('18:50') + min * MINUTE).toISOString().slice(11, 16), PLAN.lonLat([17 * 60 + 150, 150]))).status === 410) break;
    assert.ok(min < 120, `in the clubhouse it ended after ${min} minutes`);
  } finally {
    it.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a phone that was put into the wrong group leaves nothing behind there', async () => {
  const it = await sharing([booking('g1', '10:00'), booking('g2', '10:10')]), { key, number } = await it.scan();
  await it.place(number, 'g1');
  await walk(it, key, 0, 3, '10:00');
  const seenBy = async () => { const day = foldDay((await it.sync()).events); return [day.groups.g1.seen.length, day.groups.g2.seen.length]; };
  assert.deepEqual(await seenBy(), [3, 0]);
  await it.place(number, 'g2');
  assert.deepEqual(await seenBy(), [0, 0]);
  await walk(it, key, 4, 5, '10:56');
  assert.ok((await seenBy())[1] > 0);
  // The staff may check in somebody hours ahead.
  const soon = await sharing([booking('g1', '15:00')]);
  assert.equal((await soon.place((await soon.scan()).number, 'g1')).status, 200);
  // An old group that nobody has marked as finished takes nobody any more.
  const late = await sharing([booking('g1', '7:00')]), phone = await late.scan();
  late.now = at('17:00');
  assert.equal((await late.place((await late.scan()).number, 'g1')).status, 409);
  assert.ok(phone.key);
});

test('the desk is told when a golfer has not allowed the location', async () => {
  const it = await sharing(), { key } = await it.scan('Ana'), { rung } = it.data;
  await it.send('POST', '/api/round/here', { key, body: { points: [], denied: true } });
  assert.deepEqual([(await it.sync()).phones[0].denied, it.data.rung], [true, rung + 1]);
  await it.here(key, '10:02', spot(0, 0.2));
  assert.equal('denied' in (await it.sync()).phones[0], false);
});

test('the pro shop sees every phone, and the board follows the group', async () => {
  const it = await sharing();
  const a = await it.join(), b = await it.join();
  assert.deepEqual((await walk(it, a.key, 0, 2, '10:00'))?.body, { until: a.until, stopped: 0, stop: null, mark: a.mark }, 'nothing about the group');
  await it.here(b.key, '10:42', spot(2, 0.3));
  const { live, phones, events } = await it.sync();
  assert.equal(phones.length, 2);
  assert.ok(phones.every((/** @type {any} */ p) => p.group === 'g1' && p.point.length === 2));
  assert.deepEqual([live.g1.i, live.g1.point.length], [2, 2]);
  assert.deepEqual(events.filter((/** @type {any} */ e) => e.type === 'seen').map((/** @type {any} */ e) => [e.i, e.src]), [[1, 'phone'], [2, 'phone']]);
  const tv = await it.sync(`day=${DAY}`, await it.link('display', 'Bar'));
  assert.deepEqual([tv.phones, tv.live.g1.i, tv.live.g1.point], [[], 2, undefined], 'the television only gets the hole');
});

test('only the latest position is kept, and it goes with the round', async () => {
  const it = await sharing();
  const { key } = await it.join();
  await walk(it, key, 0, 17, '10:00', 12);
  const left = await it.here(key, '13:45', PLAN.lonLat([17 * 60 + 5, 600]));
  const done = left.status === 410 ? left : await it.here(key, '13:50', PLAN.lonLat([17 * 60 + 5, 620]));
  assert.equal(done.status, 410);
  assert.match(done.body.error, /round is over.*deleted/i);
  assert.deepEqual([it.data.phones(), it.data.parties()], [[], []]);
  assert.equal((await it.sync()).events.at(-1).type, 'group.finish');
});

test('a position never gets into the database, and after a restart the phone goes on', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'tee-sheepa-')), it = await sharing([booking('g1', '10:00')], join(folder, 'test.db'));
  try {
    const { key } = await it.join();
    await walk(it, key, 0, 1, '10:00');
    assert.match(JSON.stringify([it.data.phones(), it.data.parties()]), /-122\.17/, 'it is in memory');
    assert.doesNotMatch(it.stored(), /-122\./);
    const [lon] = spot(1, 0.5);
    for (const file of readdirSync(folder)) assert.ok(!readFileSync(join(folder, file)).includes(String(lon.toFixed(6))), `${file} holds a position`);

    it.restart();
    assert.equal((await it.sync()).phones[0].point, null);
    assert.equal((await walk(it, key, 2, 3, '10:28'))?.status, 200, 'still connected');
    const { events, phones } = await it.sync();
    assert.equal(phones.length, 1);
    assert.deepEqual(events.filter((/** @type {any} */ e) => e.type === 'seen').map((/** @type {any} */ e) => e.i), [1, 2, 3]);
  } finally {
    it.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

test('a golfer can stop at any time, and then nothing of the phone is left', async () => {
  const it = await sharing();
  const a = await it.join(), b = await it.join();
  await it.here(a.key, '10:05', spot(0, 0.4));
  assert.equal((await it.send('DELETE', '/api/round', { key: a.key })).status, 200);
  const { phones, live } = await it.sync();
  assert.deepEqual([phones.map((/** @type {any} */ p) => p.point), live], [[null], {}], 'the group was only known through this phone');
  assert.equal(it.data.phones().length, 1);
  assert.equal((await it.here(a.key, '10:06', spot(0, 0.5))).status, 410);
  await it.send('DELETE', '/api/round', { key: b.key });
  assert.deepEqual(it.data.parties(), []);
});

test('the pro shop can end it too, by finishing the group, by hand, and for everybody', async () => {
  const it = await sharing([booking('g1', '10:00'), booking('g2', '10:10'), booking('g3', '10:20')]);
  const keys = [await it.join('g1'), await it.join('g2'), await it.join('g3')].map(r => r.key);
  await it.post([event('group.finish', '10:30', { group: 'g1' })]);
  const shop = await it.link('shop', 'Jo'), marshal = await it.link('marshal', 'Sam');
  assert.equal((await it.send('DELETE', '/api/phones/g2', { key: marshal })).status, 403);
  assert.equal((await it.send('DELETE', '/api/phones/g2', { key: shop })).status, 200);
  for (const [k, status] of [[0, 410], [1, 410], [2, 200]]) assert.equal((await it.here(keys[k], '10:31', spot(0, 0.5))).status, status, `phone ${k}`);
  assert.equal((await it.send('GET', '/api/phones', { key: marshal })).body.code, it.code);
  assert.equal((await it.send('DELETE', '/api/phones', { key: shop })).status, 403);
  await it.send('DELETE', '/api/phones', { key: it.key });
  assert.equal((await it.here(keys[2], '10:32', spot(0, 0.6))).status, 410);
  assert.equal((await it.send('POST', '/api/round', { body: { code: it.code } })).status, 404);
});

test('a phone that went dark is forgotten when its round must be over', async () => {
  const it = await sharing();
  const { key, until } = await it.join();
  await it.here(key, '10:05', spot(0, 0.4));
  assert.ok(until > at('15:00') && until < at('19:00'));
  it.now = until + 2 * MINUTE;
  await it.sync();
  assert.deepEqual([it.data.phones(), it.data.parties()], [[], []]);
});

test('away from the course a position is not taken', async () => {
  const it = await sharing();
  const { key } = await it.join();
  for (const point of [PLAN.lonLat([5000, 0]), PLAN.lonLat([0, -900])]) assert.equal((await it.here(key, '10:05', point)).status, 200);
  assert.equal(it.data.phones()[0].point, null);
  for (const points of [[{ ago: 'x' }], [{ ago: 0, lon: 999, lat: 1 }], [{ ago: -5, lon: spot(0, 0.5)[0], lat: spot(0, 0.5)[1] }], 'no', [null]]) assert.equal((await it.send('POST', '/api/round/here', { key, body: { points } })).status, 200);
  assert.equal(it.data.phones()[0].point, null);
});

test('a wrong code, a group that is not there and too many phones are refused', async () => {
  const it = await sharing([booking('g1', '10:00'), booking('g2', '16:00')]);
  assert.equal((await it.send('POST', '/api/round', { body: { code: 'nope', group: 'g1' } })).status, 404);
  assert.equal((await it.send('POST', '/api/round', { body: {} })).status, 404);
  for (const group of ['g2', 'g9', 7]) assert.equal((await it.send('POST', '/api/round', { body: { code: it.code, group, join: true } })).status, 409, String(group));
  const old = it.code, { code } = (await it.send('POST', '/api/phones', { key: it.key })).body;
  assert.notEqual(code, old);
  assert.equal((await it.send('POST', '/api/round', { body: { code: old } })).status, 404);
  for (let k = 0; k < 40; k++) await it.send('POST', '/api/round', { body: { code: 'guess' } });
  assert.equal((await it.send('POST', '/api/round', { body: { code: 'guess' } })).status, 429);
});

test('the key of a phone opens nothing else', async () => {
  const it = await sharing();
  const { key } = await it.join();
  for (const [method, path] of [['GET', '/api/sync'], ['POST', '/api/events'], ['GET', '/api/links'], ['GET', '/api/phones'], ['GET', '/api/backup'], ['PUT', '/api/course']]) assert.equal((await it.send(method, path, { key, ...(method === 'GET' ? {} : { body: {} }) })).status, 401, path);
  assert.ok(!JSON.stringify(it.data.phones()).includes(key), 'only the hash is stored');
});

test('a phone that is only looked at now and then still gives the right holes', async () => {
  const it = await sharing();
  const { key } = await it.join();
  // 14 minutes a hole. The golfer looks at the page in the middle of every second fairway.
  for (let i = 0; i <= 8; i += 2) assert.equal((await it.here(key, `${10 + Math.floor((i * 14 + 7) / 60)}:${String((i * 14 + 7) % 60).padStart(2, '0')}`, spot(i, 0.5))).status, 200);
  const seen = (await it.sync()).events.filter((/** @type {any} */ e) => e.type === 'seen');
  assert.ok(seen.length >= 3);
  for (const e of seen) assert.ok(Math.abs(e.at - (at('10:00') + (e.i + e.part) * 14 * MINUTE)) < 3 * MINUTE, `hole ${e.i + 1}, part ${e.part}`);
});

test('the distances to a green', () => {
  const green = [[-10, 90], [10, 90], [10, 120], [-10, 120]].map(p => PLAN.lonLat(/** @type {[number, number]} */ (p)));
  const { front, middle, back } = toGreen(PLAN.lonLat([0, 0]), green);
  assert.deepEqual([front, middle, back].map(Math.round), [90, 105, 120]);
});

test('silent phones that take every place of a group give way, active ones do not', async () => {
  const it = await sharing(), golfer = await it.join();
  for (let k = 0; k < 7; k++) assert.ok((await it.join()).key);
  assert.match((await it.join()).error, /already connected/);
  assert.equal((await it.sync()).phones.length, 8, 'the pro shop sees them, also without a position');
  await it.here(golfer.key, '10:03', spot(0, 0.3));
  for (let k = 0; k < 7; k++) assert.ok((await it.join()).key, `phone ${k}`);
  assert.equal((await it.here(golfer.key, '10:04', spot(0, 0.35))).status, 200);
  assert.equal(it.data.phones().length, 8);
});

test('with the code of the poster nobody can make up a round from before', async () => {
  const it = await sharing([booking('g1', '8:00')]);
  const { key } = await it.join();
  // Every hole at the right time, but all of it before the phone was connected.
  const points = Array.from({ length: 18 }, (_, i) => { const [lon, lat] = spot(i, 0.5); return { ago: (126 - i * 7) * MINUTE, lon, lat, accuracy: 5 }; });
  await it.send('POST', '/api/round/here', { key, body: { points } });
  const { events, live } = await it.sync();
  assert.deepEqual([events.filter((/** @type {any} */ e) => e.type !== 'group.add'), live], [[], {}]);
});

test('a round ends by itself for golfers who look at the page once per hole', async () => {
  const time = (/** @type {number} */ min) => `${10 + Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
  for (const [last, away, along] of [[14, 60, 60], [17, 60, 60], [17, 40, 500]]) {
    const it = await sharing(), { key, start, goal } = await it.join();
    for (let i = 0; i <= last; i++) assert.equal((await it.here(key, time(i * 14 + 7), spot(i, 0.5))).status, 200, `hole ${i + 1}`);
    // In the clubhouse, sixty metres from the last hole, or 150 metres behind its green. The page is open.
    let min = last * 14 + 20;
    for (; min < 420; min++) if ((await it.here(key, time(min), PLAN.lonLat([17 * 60 + away, along]))).status === 410) break;
    const over = Math.max(goal, last * 14 + 20);
    assert.ok(min >= over && min <= over + 20, `ended after ${min} minutes, the goal was ${goal}`);
    assert.equal(start, at('10:00'));
    assert.deepEqual([it.data.phones(), (await it.sync()).live], [[], {}]);
  }
  // On the course they may stand for a while: the group in front has to finish first.
  const slow = await sharing(), again = await slow.join();
  for (let min = 245; min < 275; min++) assert.equal((await slow.here(again.key, time(min), spot(16, 0.01))).status, 200, `on the tee for ${min - 245} minutes`);
  // Home, with the page closed.
  const it = await sharing(), { key, goal } = await it.join();
  await it.here(key, time(240), spot(16, 0.5));
  it.now = at('10:00') + (Math.max(goal, 240) + 62) * MINUTE;
  await it.sync();
  assert.deepEqual(it.data.phones(), []);
});

test('another tee time and other holes reach a phone that is connected', async () => {
  const it = await sharing([booking('g1', '12:00')]);
  const { key, until, mark } = await it.join();
  await it.post([event('group.edit', '10:01', { group: 'g1', patch: { tee: at('14:15') } })]);
  const moved = (await it.here(key, '10:02', spot(0, 0.1))).body;
  assert.equal(moved.until - until, 135 * MINUTE);
  assert.notEqual(moved.mark, mark);
  const again = (await it.send('GET', '/api/round', { key })).body;
  assert.deepEqual([again.until, again.mark, again.tee], [moved.until, moved.mark, at('14:15')]);
  const route = /** @type {any} */ (it.data.course().course).routes.find((/** @type {any} */ r) => r.id !== 'ab').id;
  await it.post([event('group.edit', '10:03', { group: 'g1', patch: { route } })]);
  assert.notEqual((await it.here(key, '10:04', spot(0, 0.2))).body.mark, moved.mark);
});

test('phones hear that their round is over, also on the Wi-Fi of the club', async () => {
  const it = await sharing(), { key } = await it.join();
  for (let k = 0; k < 40; k++) await it.send('POST', '/api/round', { body: { code: 'an old poster' } });
  await it.post([event('group.finish', '10:30', { group: 'g1' })]);
  assert.equal((await it.here(key, '10:31', spot(0, 0.5))).status, 410);
});

test('golfers who connect early and wait on the first tee have not teed off', async () => {
  const it = await sharing([booking('g1', '8:10')]);
  it.now = at('7:50');
  const { key } = await it.join();
  for (let m = 58; m < 65; m++) await it.here(key, `${m < 60 ? 7 : 8}:${String(m % 60).padStart(2, '0')}`, PLAN.lonLat([8, m % 3]));
  const early = await it.sync();
  assert.deepEqual([early.live, early.events.length, early.phones[0].point !== null], [{}, 1, true], 'the dot is on the map, the group is still to come');
  await it.here(key, '8:13', spot(0, 0.3));
  assert.equal((await it.sync()).live.g1.i, 0);
  // Really off before their time.
  const other = await sharing([booking('g1', '8:10')]);
  other.now = at('7:50');
  await other.here((await other.join()).key, '8:06', spot(0, 0.5));
  assert.equal((await other.sync()).live.g1.i, 0);
});

test('a group that connects on the fifth hole is seen there soon', async () => {
  const it = await sharing();
  it.now = at('10:58');
  const { key } = await it.join();
  // Half a minute of looking at the page on each hole.
  for (let i = 4; i < 7; i++) for (let s = 0; s < 40; s += 20) {
    it.now = at('10:00') + (i * 14 + 6) * MINUTE + s * 1000;
    const [lon, lat] = spot(i, 0.45 + s / 700);
    await it.send('POST', '/api/round/here', { key, body: { points: [{ ago: 0, lon, lat, accuracy: 6 }] } });
    if (i === 4 && s) assert.equal((await it.sync()).live.g1?.i, 4);
  }
  const { live, events } = await it.sync();
  assert.equal(live.g1.i, 6);
  assert.deepEqual(events.filter((/** @type {any} */ e) => e.type === 'seen' && Math.abs(e.i + e.part - (e.at - at('10:00')) / (14 * MINUTE)) > 0.6), [], 'nothing in the log is a hole off');
});

test('one bad position does not send a group back', async () => {
  const it = await sharing(), { key } = await it.join();
  await walk(it, key, 0, 3, '10:00');
  await it.here(key, '10:56', spot(4, 0.2));
  const before = (await it.sync()).events.length;
  await it.here(key, '10:57', spot(3, 0.6));
  const { live, events } = await it.sync();
  assert.deepEqual([live.g1.i, events.length], [4, before]);
});

test('a stranger with the code cannot take a group away from the golfers, a second golfer can help', async () => {
  const time = (/** @type {number} */ min) => `${10 + Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
  const it = await sharing(), golfer = await it.join(), stranger = await it.join();
  // The golfer looks every five minutes. The stranger says hole 12 all the time.
  for (let min = 0; min < 110; min++) {
    if (min % 5 === 0) await it.here(golfer.key, time(min), spot(Math.floor(min / 14), (min % 14) / 14));
    if (min > 30) await it.here(stranger.key, time(min), spot(11, 0.5 + (min % 3) / 50));
    if (min > 40 && min % 10 === 9) assert.ok(Math.abs((await it.sync()).live.g1.i - min / 14) < 1.5, `minute ${min}`);
  }
  // Two golfers in one cart. The phone of the first goes dark after half an hour.
  const pair = await sharing(), first = await pair.join(), second = await pair.join();
  for (let min = 0; min < 90; min++) {
    if (min < 30) await pair.here(first.key, time(min), spot(Math.floor(min / 14), (min % 14) / 14));
    if (min > 20) await pair.here(second.key, time(min), spot(Math.floor(min / 14), (min % 14) / 14));
  }
  assert.equal((await pair.sync()).live.g1.i, 6);
});

test('lightning: everybody waits in the clubhouse and goes on where they stopped', async () => {
  const time = (/** @type {number} */ min) => new Date(at('10:00') + min * MINUTE).toISOString().slice(11, 16);
  for (const stopped of [11, 16]) {
    const it = await sharing(), phone = await it.join();
    /** @type {any} */
    let answer = null;
    const say = async (/** @type {number} */ min, /** @type {[number, number]} */ [lon, lat]) => {
      it.now = at('10:00') + min * MINUTE;
      const r = await it.here(phone.key, time(min), [lon, lat]);
      assert.equal(r.status, 200, `hole ${stopped + 1}, minute ${min}: ${r.text}`);
      answer = r.body;
    };
    const live = async () => (await it.sync()).live.g1;
    const STOP = stopped * 14 + 6, there = spot(stopped, 0.4), club = PLAN.lonLat([17 * 60 + 60, 60]);
    const between = (/** @type {number} */ share) => /** @type {[number, number]} */ ([there[0] + (club[0] - there[0]) * share, there[1] + (club[1] - there[1]) * share]);
    for (let min = 0; min < STOP; min++) await say(min, spot(Math.floor(min / 14), Math.min(0.97, (min % 14) / 13)));
    it.now = at('10:00') + STOP * MINUTE;
    await it.post([event('hold.start', time(STOP), { reason: 'Lightning' })]);
    // Five minutes there, an hour in the clubhouse, eight minutes back.
    for (let m = 0; m < 65; m++) {
      await say(STOP + m, between(Math.min(1, m / 5)));
      if (m % 10 === 5) assert.equal((await live()).i, stopped, `minute ${m} of the stop`);
    }
    assert.deepEqual([answer.stop, answer.stopped, answer.until - phone.until], ['Lightning', 64 * MINUTE, 64 * MINUTE]);
    it.now = at('10:00') + (STOP + 65) * MINUTE;
    await it.post([event('hold.end', time(STOP + 65))]);
    for (let m = 0; m < 8; m++) await say(STOP + 65 + m, between(1 - m / 8));
    assert.equal((await live()).i, stopped);
    for (let m = 0; m < 9; m++) await say(STOP + 73 + m, spot(stopped, Math.min(0.97, 0.4 + m / 14)));
    if (stopped < 16) for (let m = 0; m < 25; m++) await say(STOP + 82 + m, spot(stopped + 1 + Math.floor(m / 14), Math.min(0.97, (m % 14) / 13)));
    assert.equal(answer.stop, null);
    const { events } = await it.sync();
    assert.ok(!events.some((/** @type {any} */ e) => e.type === 'group.finish'), 'nobody has finished');
    const seen = events.filter((/** @type {any} */ e) => e.type === 'seen');
    assert.deepEqual(seen.map((/** @type {any} */ e) => e.i), Array.from({ length: stopped < 16 ? stopped + 2 : stopped }, (_, k) => k + 1), `every hole once, none from the way to the clubhouse`);
  }
});

test('a false alarm holds nobody up: who plays on is followed again as soon as play goes on', async () => {
  for (const undone of [false, true]) {
    const it = await sharing(), phone = await it.join();
    let stopped = 0;
    /** Fourteen minutes a hole, whatever the pro shop does. @param {number} from @param {number} to */
    const play = async (from, to) => {
      for (let min = from; min < to; min++) {
        const played = min - stopped, [lon, lat] = spot(Math.floor(played / 14), Math.min(0.97, (played % 14) / 13));
        it.now = at('10:00') + min * MINUTE;
        await it.send('POST', '/api/round/here', { key: phone.key, body: { points: [{ ago: 0, lon, lat, accuracy: 6 }] } });
      }
    };
    const place = async () => { const { i, part } = (await it.sync()).live.g1; return i + part; };
    const press = (/** @type {string} */ type, /** @type {string} */ time, more = {}) => { it.now = at(time); const e = event(type, time, more); return it.post([e]).then(() => e.id); };
    const name = undone ? 'taken back' : 'ended';
    await play(0, 32);
    const alarm = await press('hold.start', '10:32', { reason: 'Lightning' });
    await play(32, 35);
    await (undone ? press('undo', '10:35', { ref: alarm }) : press('hold.end', '10:35'));
    await play(35, 43);
    assert.ok(Math.abs(await place() - 42 / 14) < 0.35, `${name}: ${await place()} eight minutes later`);
    await play(43, 90);
    assert.ok(Math.abs(await place() - 89 / 14) < 0.35, `${name}: ${await place()} later`);
    // The real storm starts from where they are then, and not from the place of the false alarm.
    await press('hold.start', '11:30', { reason: 'Lightning' });
    stopped = 40;
    await press('hold.end', '12:10');
    await play(130, 142);
    assert.ok(Math.abs(await place() - 101 / 14) < 0.35, `${name}: ${await place()} after the storm`);
  }
});

test('when a storm ends the day and nobody says so, the last positions are deleted all the same', async () => {
  const it = await sharing();
  const { key, until } = await it.join();
  await walk(it, key, 0, 4, '10:00');
  it.now = at('11:12');
  await it.post([event('hold.start', '11:12', { reason: 'Lightning' })]);
  await it.here(key, '11:14', spot(5, 0.2));
  it.now = until - MINUTE;
  assert.equal((await it.sync()).phones.length, 1, 'play could still go on');
  it.now = until + MINUTE;
  assert.deepEqual([(await it.sync()).phones, it.data.phones(), it.data.parties()], [[], [], []]);
  assert.equal((await it.send('GET', '/api/round', { key })).status, 410);
});

test('a phone that was off during a storm goes on after it, also beyond the end it knew before', async () => {
  const it = await sharing();
  const { key, until } = await it.join();
  await walk(it, key, 0, 4, '10:00');
  for (const [type, time] of [['hold.start', '11:20'], ['hold.end', '16:40']]) { it.now = at(time); await it.post([event(type, time)]); }
  it.now = until + 20 * MINUTE;
  await it.sync();
  const round = await it.send('GET', '/api/round', { key });
  assert.deepEqual([round.status, round.body.until - until], [200, 320 * MINUTE]);
});

test('the way back can take longer than the stop, and does not count as holes that were played', async () => {
  const it = await sharing(), { key } = await it.join();
  const say = async (/** @type {number} */ min, /** @type {[number, number]} */ [lon, lat]) => { it.now = at('10:00') + min * MINUTE; await it.send('POST', '/api/round/here', { key, body: { points: [{ ago: 0, lon, lat, accuracy: 6 }] } }); };
  await walk(it, key, 0, 5, '10:00');
  // Stopped on the sixth hole for ten minutes. They were on the way in, over holes 7 to 10, and need a quarter of an hour back.
  it.now = at('11:24');
  await it.post([event('hold.start', '11:24', { reason: 'Lightning' })]);
  for (let m = 0; m < 10; m++) await say(84 + m, spot(5 + Math.floor(m / 2), 0.5));
  it.now = at('11:34');
  await it.post([event('hold.end', '11:34')]);
  for (let m = 0; m < 15; m++) await say(94 + m, spot(9 - Math.floor(m / 3.75), 0.5));
  for (let m = 0; m < 16; m++) await say(109 + m, spot(m < 3 ? 5 : 6, m < 3 ? 0.97 : (m - 3) / 13));
  assert.deepEqual((await it.sync()).events.filter((/** @type {any} */ e) => e.type === 'seen').map((/** @type {any} */ e) => e.i), [1, 2, 3, 4, 5, 6]);
});

test('when the disk is full, what the server remembers and what is written stay the same', async () => {
  /** @type {RegExp|null} */
  let full = null;
  const db = new Database(':memory:'), data = new Data({
    all: (sql, ...values) => db.prepare(sql).all(...values),
    run: (sql, ...values) => { if (full?.test(sql)) throw new Error('disk full'); db.prepare(sql).run(...values); },
    transaction: fn => { db.exec('BEGIN'); try { const x = fn(); db.exec('COMMIT'); return x; } catch (e) { db.exec('ROLLBACK'); throw e; } },
  });
  const phone = { hash: 'h', id: 'p1', number: 7, name: 'Ana', group: 'g1', joined: 1, start: 2, until: 3, at: 4, point: /** @type {[number, number]} */ ([1, 2]), still: null, known: false };
  data.savePhone(phone);
  full = /golfer/;
  for (const change of [() => data.savePhone({ ...phone, until: 9 }), () => data.deletePhone('h'), () => data.transaction(() => data.deleteParty('g1'))]) assert.throws(change, /disk full/);
  assert.deepEqual(data.phones(), [phone]);
  assert.equal(db.prepare('SELECT until FROM golfer').all().length, 1);
});
