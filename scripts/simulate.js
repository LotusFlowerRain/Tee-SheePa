// How often does the board point at the right group?
//
// Nobody can answer that with real rounds, because on a real course nobody
// knows the true cause of a delay. Here the days are made up, with slow groups
// planted in them, so the answer is known. Run it with `npm run simulate`.
//
// The world (core/world.js) works differently from the engine on purpose, but
// it is still a simplified world. Read the result as "the logic does what it
// claims", not as a promise about your course.
// @ts-check
import { makeCourse, minsPerHole, pathOf } from '../core/course.js';
import { foldDay } from '../core/day.js';
import { readBoard } from '../core/pace.js';
import { MINUTE, atTime } from '../core/time.js';
import { bell, noise, runWorld, whereIs } from '../core/world.js';

const DAYS = Number(process.argv[2] ?? 140);
const DAY = '2026-06-10';
const course = makeCourse({ name: 'Test', tz: 'UTC', pars: [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5] });
const SPEED = [0, 0.65, 0.8, 0.88, 0.95];
/** Minutes. */
const TRACKER_ERROR = 1.2;

/** One made-up day. @param {number} d @param {number} interval */
function makeDay(d, interval) {
  const r = (/** @type {(string|number)[]} */ ...k) => noise('day', d, ...k);
  const n = 26;
  const slow = new Set([4 + Math.floor(r('slow') * 8)]);
  if (r('second') < 0.4) slow.add(15 + Math.floor(r('slow2') * 6));
  /** @type {import('../core/world.js').Booking[]} */
  const bookings = [];
  for (let k = 0; k < n; k++) {
    const u = r('size', k);
    const size = u < 0.62 ? 4 : u < 0.8 ? 3 : u < 0.97 ? 2 : 1;
    /** @type {import('../core/world.js').Booking} */
    const b = {
      id: `g${String(k).padStart(2, '0')}`, tee: atTime(DAY, 420 + k * interval, 'UTC'), name: `Group ${k + 1}`, size,
      mode: r('mode', k) < 0.75 ? 'cart' : 'walk', route: 'ab',
      speed: SPEED[size] * Math.exp(0.05 * bell('day', d, 'speed', k)), late: Math.max(0, bell('day', d, 'late', k)) * 1.5, trouble: [],
    };
    if (r('ball', k) < 0.35) b.trouble?.push({ hole: Math.floor(r('ballhole', k) * 18), minutes: 3 + 3 * r('ballmins', k) });
    if (slow.has(k)) b.slowdown = { from: Math.floor(r('from', k) * 6), speed: 1.25 + 0.2 * r('slowness', k) };
    bookings.push(b);
  }
  return { bookings, slow: new Set([...slow].map(k => bookings[k].id)), truth: runWorld(course, bookings, { seed: `d${d}` }) };
}

/**
 * Everybody carries a tracker, three groups in four do, in every second group one golfer looks at the
 * page on their phone once per hole, or nobody has anything. A marshal rides round in the last three.
 * @typedef {'trackers'|'mixed'|'phones'|'marshal'} Mode
 */

/** What has been written down by a moment. @param {ReturnType<typeof makeDay>} day @param {number} now @param {Mode} mode @param {number} d */
function logUntil(day, now, mode, d) {
  /** @type {any[]} */
  const log = [];
  let id = 0;
  const add = (/** @type {any} */ e) => log.push({ id: `e${id++}`, ...e });
  for (const b of day.bookings) add({ at: b.tee - 12 * 60 * MINUTE, type: 'group.add', group: b.id, tee: b.tee, name: b.name, size: b.size, mode: b.mode, route: b.route });
  /** @type {any[]} */
  const seen = [];
  const tracked = (/** @type {{id: string}} */ b) => mode === 'trackers' || (mode === 'mixed' && Number(b.id.slice(1)) % 4 !== d % 4);
  const shares = (/** @type {{id: string}} */ b) => mode === 'phones' && Number(b.id.slice(1)) % 2 === d % 2;
  /** The last look of a phone is where the group is, the ones before are in the log. @type {Record<string, any>} */
  const live = {};
  for (const b of day.bookings) {
    const { enter } = day.truth[b.id];
    if (shares(b)) {
      const looks = Array.from({ length: 18 }, (_, i) => enter[i] + (0.15 + 0.6 * noise(d, 'look', b.id, i)) * (enter[i + 1] - enter[i])).filter(at => at <= now).map((at, i) => {
        const x = /** @type {number} */ (whereIs(day.truth[b.id], at)), on = Math.min(17, Math.floor(x));
        return { at, i: on, part: Math.min(0.99, Math.max(0, x - on + 0.04 * bell(d, 'place', b.id, i))) };
      });
      for (const look of looks.slice(0, -1)) seen.push({ ...look, type: 'seen', group: b.id, src: 'phone' });
      if (looks.length && enter[18] > now) live[b.id] = { ...looks[looks.length - 1], phone: true };
    }
    if (enter[0] <= now) seen.push({ at: enter[0], type: 'group.start', group: b.id });
    if (enter[18] <= now) seen.push({ at: enter[18], type: 'group.finish', group: b.id });
    // A tracker only sees the cart leave the tee, so the first shot is known to a minute or so.
    if (tracked(b)) for (let i = 1; i < 18; i++) { const at = enter[i] + TRACKER_ERROR * bell(d, 'gps', b.id, i) * MINUTE; if (at <= now) seen.push({ at, type: 'seen', group: b.id, i, part: 0, src: 'tracker' }); }
  }
  if (mode !== 'trackers') {
    // One marshal rides the course against the direction of play, three minutes a hole, and taps every group they pass.
    for (let k = 0, t = atTime(DAY, 440, 'UTC'); t <= now; k++, t += 3 * MINUTE) {
      const hole = 17 - (k % 18);
      for (const b of day.bookings) {
        const x = whereIs(day.truth[b.id], t);
        if (x === null || tracked(b) || shares(b) || Math.floor(x) !== hole || noise('miss', d, k, b.id) < 0.1) continue;
        const part = x % 1 < 0.3 ? 0.1 : x % 1 < 0.75 ? 0.5 : 0.9;
        seen.push({ at: t, type: 'seen', group: b.id, i: hole, part, src: 'marshal' });
      }
    }
  }
  seen.sort((a, b) => a.at - b.at).forEach(add);
  for (const b of day.bookings.filter(tracked)) {
    const x = whereIs(day.truth[b.id], now);
    if (x !== null) live[b.id] = { at: now, i: Math.floor(x), part: x % 1 };
  }
  return { day: foldDay(log), live };
}

const par = { cart: minsPerHole(course, 'cart'), walk: minsPerHole(course, 'walk') };
/** Minutes a group has lost through its own play, and by waiting, as the simulated world knows it. */
function truthAt(/** @type {ReturnType<typeof makeDay>} */ day, /** @type {any} */ b, /** @type {number} */ now) {
  const x = whereIs(day.truth[b.id], now);
  if (x === null) return null;
  const path = pathOf(course, b.route);
  let due = 0;
  for (let i = 0; i < x; i++) due += par[/** @type {'cart'|'walk'} */ (b.mode)][path[i]] * Math.min(1, x - i);
  const over = (now - day.truth[b.id].enter[0]) / MINUTE - due;
  const waited = day.truth[b.id].waits.reduce((/** @type {number} */ s, /** @type {{from: number, to: number}} */ w) => s + Math.max(0, Math.min(now, w.to) - w.from) / MINUTE, 0);
  return { over, waited, own: over - waited };
}

/** @param {Mode} mode @param {number} interval */
function evaluate(mode, interval) {
  const rules = /** @type {const} */ (['ours', 'clock']);
  const total = {
    ours: { wrong: 0, unsure: 0, found: 0, after: /** @type {number[]} */ ([]) },
    clock: { wrong: 0, unsure: 0, found: 0, after: /** @type {number[]} */ ([]) },
  };
  const finish = /** @type {number[]} */ ([]);
  let planted = 0;
  for (let d = 0; d < DAYS; d++) {
    const day = makeDay(d, interval);
    planted += day.slow.size;
    const booking = new Map(day.bookings.map(b => [b.id, b]));
    /** @type {Record<string, Map<string, number>>} */
    const named = { ours: new Map(), clock: new Map() };
    const wrong = { ours: new Set(), clock: new Set() };
    const unsure = new Set();
    for (let m = 450; m <= 13.5 * 60; m += 10) {
      const now = atTime(DAY, m, 'UTC');
      const { day: log, live } = logUntil(day, now, mode, d);
      const board = readBoard(course, log, live, now);
      const onCourse = board.groups.filter(v => v.hole !== null);
      const names = {
        ours: board.calls.filter(c => c.kind === 'slow').map(c => c.group),
        clock: onCourse.filter(v => v.over >= course.limits.act).map(v => v.id),
      };
      for (const rule of rules) for (const id of names[rule]) {
        if (!named[rule].has(id)) named[rule].set(id, now);
        const t = truthAt(day, booking.get(id), now);
        if (!t || t.own >= t.waited) continue;
        if (rule === 'ours' && board.byId[id].doubt) unsure.add(id); else wrong[rule].add(id);
      }
      if (m % 60 === 0) for (const v of onCourse) finish.push((v.finishAt - day.truth[v.id].enter[18]) / MINUTE);
    }
    total.ours.unsure += [...unsure].filter(id => !wrong.ours.has(id)).length;
    for (const rule of rules) {
      total[rule].wrong += wrong[rule].size;
      for (const id of day.slow) {
        const at = named[rule].get(id);
        if (!at) continue;
        total[rule].found++;
        total[rule].after.push((at - day.truth[id].enter[/** @type {any} */ (booking.get(id)).slowdown.from]) / MINUTE);
      }
    }
  }
  const mid = (/** @type {number[]} */ a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`\n${TITLES[mode]}, groups start every ${interval} minutes`);
  for (const [rule, name] of /** @type {const} */ ([['clock', 'Everybody 10 minutes over'], ['ours', 'Tee-SheePa']])) {
    const s = total[rule];
    console.log(`  ${name.padEnd(26)} blames ${(s.wrong / DAYS).toFixed(1).padStart(4)} waiting groups a day${s.unsure ? ` (and is unsure about ${(s.unsure / DAYS).toFixed(1)})` : ''}, finds ${((100 * s.found) / planted).toFixed(0)}% of the slow ones, ${mid(s.after).toFixed(0)} min after they slow down`);
  }
  const err = finish.map(Math.abs).sort((a, b) => a - b);
  console.log(`  finish times: half are within ${mid(err).toFixed(0)} min, nine in ten within ${err[Math.floor(err.length * 0.9)].toFixed(0)}`);
}

const TITLES = { trackers: 'Every group has a tracker', mixed: 'Three groups in four have a tracker, one marshal', phones: 'In half of the groups a golfer looks at their phone once per hole, one marshal', marshal: 'No trackers, one marshal riding round' };
const only = process.argv[3];
console.log(`${DAYS} simulated days`);
for (const interval of [10, 8]) for (const mode of /** @type {Mode[]} */ (['trackers', 'mixed', 'phones', 'marshal'])) if (!only || only === `${mode}${interval}`) evaluate(mode, interval);
