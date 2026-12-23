// Groups are followed over a made-up course with made-up rounds: golfers slice,
// GPS wanders, and the truth is known for every point.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCourse } from '../core/course.js';
import { nearestHole, planAround, pointAlong } from '../core/geo.js';
import { follow, lineOf, restart } from '../core/locate.js';
import { MINUTE } from '../core/time.js';

/** @typedef {import('../core/types.d.ts').Course} Course */
/** @typedef {import('../core/locate.js').State} State */
/** @typedef {import('../core/locate.js').Place} Place */
/** @typedef {[number, number]} XY */
/** Where somebody was, second by second, and the hole they were playing (null on the way to a tee). @typedef {{at: XY, hole: number|null}[]} Walk */

const NOON = Date.UTC(2026, 5, 10, 12);
const plan = planAround([-3.2, 55.9]);

/** @param {XY[][]} lines metres east and north */
const mapped = lines => makeCourse({
  name: 'Test Links', tz: 'UTC', loops: ['Course'], pars: lines.map(() => 4), lines: lines.map(l => l.map(plan.lonLat)),
});
/** Holes of 370 m side by side, up and down in turn. @param {number} n @param {number} apart */
const sideBySide = (n, apart) => mapped(Array.from({ length: n }, (_, i) => {
  /** @type {XY} */ const south = [i * apart, 0];
  /** @type {XY} */ const north = [i * apart, 370];
  return i % 2 ? [north, south] : [south, north];
}));
/** @param {Course} course */
const inOrder = course => course.holes.map((_, i) => i);

/** Chance that repeats itself. @param {number} seed */
function dice(seed) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  return { next, bell: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) };
}

/**
 * Play the holes of a path. Shots go up to 15 degrees to either side.
 * @param {Course} course @param {number[]} path @param {ReturnType<typeof dice>} luck
 * @param {{from?: XY, early?: number, wait?: {hole: number, minutes: number}, home?: XY}} [o]
 *   from: where they are before the round, for `early` minutes. home: where they park afterwards, for an hour
 */
function play(course, path, luck, o = {}) {
  /** @type {Walk} */
  const walk = [];
  /** @type {XY} */
  let here = o.from ?? plan.xy(/** @type {any} */ (course.holes[path[0]].line)[0]);
  /** @type {number|null} */
  let hole = null;
  const stay = (/** @type {number} */ seconds) => { for (let t = 0; t < seconds; t++) walk.push({ at: here, hole }); };
  const go = (/** @type {XY} */ to) => {
    const from = here, seconds = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 3.5);
    for (let t = 1; t <= seconds; t++) {
      here = [from[0] + ((to[0] - from[0]) * t) / seconds, from[1] + ((to[1] - from[1]) * t) / seconds];
      walk.push({ at: here, hole });
    }
  };
  const about = (/** @type {XY} */ p, /** @type {number} */ metres) => /** @type {XY} */ ([p[0] + luck.bell() * metres, p[1] + luck.bell() * metres]);
  stay((o.early ?? 0) * 60);
  path.forEach((h, i) => {
    const line = /** @type {any} */ (course.holes[h].line).map(plan.xy);
    const length = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]);
    go(about(line[0], 5));
    hole = i;
    stay(90 + luck.next() * 150 + (o.wait?.hole === i ? o.wait.minutes * 60 : 0));
    for (let done = 0; length - done > 30;) {
      const shot = Math.min(length - done, 150 + luck.next() * 60);
      const aside = Math.tan(Math.max(-15, Math.min(15, luck.bell() * 8.5)) * (Math.PI / 180)) * shot;
      done += shot;
      const { point: [x, y], angle } = pointAlong(line, done / length);
      go([x - Math.sin(angle) * aside, y + Math.cos(angle) * aside]);
      stay(40 + luck.next() * 90);
    }
    go(about(line[1], 9));
    stay(150 + luck.next() * 100);
    hole = null;
  });
  const end = walk.length;
  if (o.home) { go(o.home); stay(3600); }
  return { walk, end };
}

/** What a tracker makes of it. Its error wanders, it is not new for every point. @param {Walk} walk @param {ReturnType<typeof dice>} luck @param {number} every seconds @param {number} error metres */
function* points(walk, luck, every, error) {
  const keep = Math.exp(-every / 90), fresh = Math.sqrt(1 - keep * keep) * error;
  let x = luck.bell() * error, y = luck.bell() * error;
  for (let t = 0; t < walk.length; t += every) {
    x = x * keep + luck.bell() * fresh;
    y = y * keep + luck.bell() * fresh;
    const { at, hole } = walk[t];
    yield { t, hole, fix: { at: NOON + t * 1000, point: plan.lonLat([at[0] + x, at[1] + y]), accuracy: error } };
  }
}

/** Follow a group that is where it says, without any luck involved. @param {Course} course @param {number[]} path */
function group(course, path) {
  const line = /** @type {NonNullable<ReturnType<typeof lineOf>>} */ (lineOf(course, path));
  /** @type {State|null} */
  let state = null;
  let now = NOON;
  return {
    line,
    /** @param {number} minutes since the point before @param {XY} at @param {number|null} [accuracy] */
    seen(minutes, at, accuracy = 5) {
      now += minutes * MINUTE;
      const place = follow(line, state, { at: now, point: plan.lonLat(at), accuracy });
      state = place.state;
      return place;
    },
    /** Straight from a to b at 3 metres a second, a point every 30 seconds. @param {XY} a @param {XY} b */
    drive(a, b) {
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 90));
      /** @type {Place[]} */
      const places = [];
      for (let k = 1; k <= n; k++) places.push(this.seen(0.5, [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]));
      return places[n - 1];
    },
    /** @param {number} i @param {number|null} part */
    marshal(i, part) { state = restart(line, now, i, part); },
  };
}

/** @param {number[]} list @param {number} share */
const quantile = (list, share) => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)];

test('over whole rounds on holes 45 m apart it is right far more often than the nearest fairway', () => {
  const course = sideBySide(6, 45), path = inOrder(course);
  const line = group(course, path).line;
  for (const { every, error, wrongAtMost, lateAtMost } of [
    { every: 30, error: 5, wrongAtMost: 0.03, lateAtMost: 2 },
    { every: 60, error: 10, wrongAtMost: 0.06, lateAtMost: 4 },
  ]) {
    let all = 0, wrong = 0, wrongWhenSure = 0, nearest = 0;
    /** @type {number[]} */
    const late = [];
    for (let k = 0; k < 40; k++) {
      const luck = dice(k), { walk } = play(course, path, luck);
      /** @type {State|null} */
      let state = null;
      let reached = 0;
      for (const { t, hole, fix } of points(walk, luck, every, error)) {
        const place = follow(line, state, fix);
        state = place.state;
        while (place.sure >= 0.9 && reached < place.i) {
          reached++;
          late.push(Math.abs(t - walk.findIndex(s => s.hole === reached)) / 60);
        }
        if (hole === null) continue;
        all++;
        if (place.i !== hole) wrong++;
        if (place.i !== hole && place.sure >= 0.9) wrongWhenSure++;
        if (nearestHole(course.holes, fix.point)?.hole !== hole) nearest++;
      }
    }
    const what = `every ${every} s, error ${error} m`;
    assert.ok(wrong / all < wrongAtMost, `${what}: ${wrong / all} wrong`);
    assert.ok(wrongWhenSure / all < 0.005, `${what}: ${wrongWhenSure / all} wrong and sure of it`);
    assert.ok(nearest > wrong * 3, `${what}: the nearest fairway is wrong ${nearest} times, this ${wrong} times`);
    assert.ok(quantile(late, 0.5) < 1.2, `${what}: half of the hole changes are ${quantile(late, 0.5)} min off`);
    assert.ok(quantile(late, 0.9) < lateAtMost, `${what}: a tenth of the hole changes are ${quantile(late, 0.9)} min off`);
  }
});

test('a course without lines cannot be followed', () => {
  const course = makeCourse({ name: 'No map', tz: 'UTC', pars: [4, 3, 5] });
  assert.equal(lineOf(course, [0, 1, 2]), null);
  assert.equal(lineOf(sideBySide(3, 60), []), null);
});

test('a course with a point on the other side of the world is not followed', () => {
  const course = sideBySide(3, 60);
  course.holes[1].line = [plan.lonLat([60, 370]), [0, 0]];
  assert.equal(lineOf(course, [0, 1, 2]), null);
});

test('the state survives JSON, stays small and a call is fast', () => {
  const course = sideBySide(18, 60), path = [...inOrder(course), ...inOrder(course)];
  const line = group(course, path).line, luck = dice(3);
  /** @type {State|null} */
  let state = null;
  let largest = 0, calls = 0;
  const start = performance.now();
  for (const { fix } of points(play(course, path, luck).walk, luck, 60, 10)) {
    const text = JSON.stringify(follow(line, state, fix).state);
    largest = Math.max(largest, text.length);
    state = JSON.parse(text);
    calls++;
  }
  assert.ok(largest < 6000, `${largest} bytes`);
  // The promise is half a millisecond for 18 holes. This is 36, on a computer that may be busy.
  assert.ok((performance.now() - start) / calls < 2);
});

test('a shotgun group is on its own first hole, and a nine played twice counts on', () => {
  const course = sideBySide(6, 60);
  const shotgun = group(course, [3, 4, 5, 0, 1, 2]).seen(0, [180, 370]);
  assert.deepEqual([shotgun.i, shotgun.off], [0, false]);

  const path = [0, 1, 2, 3, 4, 5, 0, 1, 2, 3, 4, 5], luck = dice(5), { walk } = play(course, path, luck);
  const line = group(course, path).line;
  /** @type {State|null} */
  let state = null;
  let wrong = 0, all = 0;
  for (const { hole, fix } of points(walk, luck, 30, 5)) {
    const place = follow(line, state, fix);
    state = place.state;
    if (hole === null) continue;
    all++;
    if (place.i !== hole) wrong++;
  }
  assert.ok(wrong / all < 0.05, `${wrong} of ${all}`);
});

test('part grows from tee to green', () => {
  const g = group(sideBySide(3, 60), [0, 1, 2]);
  assert.ok(g.seen(0, [0, 0]).part < 0.1);
  const middle = g.drive([0, 0], [0, 185]);
  assert.ok(Math.abs(middle.part - 0.5) < 0.12, String(middle.part));
  assert.ok(g.drive([0, 185], [0, 370]).part > 0.85);
});

test('a vague point, an old point and a repeated point change nothing', () => {
  const g = group(sideBySide(3, 60), [0, 1, 2]);
  g.seen(0, [0, 0]);
  const { state, i, part } = g.drive([0, 0], [0, 185]);
  for (const fix of [
    { at: state.at + MINUTE, point: plan.lonLat([60, 100]), accuracy: 80 },
    { at: state.at - MINUTE, point: plan.lonLat([60, 100]), accuracy: 5 },
    { at: state.at, point: plan.lonLat([60, 100]), accuracy: 5 },
  ]) {
    const place = follow(g.line, state, fix);
    assert.deepEqual(place.state, state);
    assert.deepEqual([place.i, place.part, place.off], [i, part, true]);
  }
});

test('a point that is not a number changes nothing, now or later', () => {
  const g = group(sideBySide(3, 60), [0, 1, 2]);
  g.seen(0, [0, 0]);
  const { state, i } = g.drive([0, 0], [0, 185]);
  for (const odd of [{ at: NaN }, { point: /** @type {[number, number]} */ ([NaN, 55.9]) }, { accuracy: NaN }]) {
    const place = follow(g.line, state, { at: state.at + MINUTE, point: plan.lonLat([0, 200]), accuracy: 5, ...odd });
    assert.deepEqual([place.i, place.off, place.state], [i, true, state]);
  }
});

test('a phone with its clock in 1970 does not stop the server', () => {
  const g = group(sideBySide(18, 60), Array.from({ length: 18 }, (_, i) => i));
  const from = performance.now();
  const place = follow(g.line, restart(g.line, 1000, 2, 0.5), { at: NOON, point: plan.lonLat([180, 200]), accuracy: 5 });
  assert.equal(place.i, 3);
  assert.ok(performance.now() - from < 100);
});

test('it finds the group again after 15 minutes without a signal', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 300]);
  g.seen(15, [60, 150]);
  const place = g.drive([60, 150], [60, 0]);
  assert.equal(place.i, 1);
  assert.ok(place.sure > 0.9, String(place.sure));
});

test('a long wait on a tee stays on that tee, also when the other hole is close', () => {
  const g = group(sideBySide(4, 30), [0, 1, 2, 3]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 370]);
  g.seen(2, [2, 368]);
  // The cart stands between the green and the tee, 13 m from the tee. It takes
  // time to be sure, but nobody putts for a quarter of an hour.
  for (let k = 0; k < 40; k++) {
    const place = g.seen(0.5, [17 + (k % 3), 370 - (k % 2)]);
    if (k > 10) assert.deepEqual([place.i, place.part < 0.1], [1, true], `after ${k / 2} min`);
    if (k > 30) assert.ok(place.sure > 0.9, `${place.sure} after ${k / 2} min`);
  }
});

test('half an hour beside the next fairway does not move them onto it', () => {
  const g = group(sideBySide(4, 45), [0, 1, 2, 3]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [10, 180]);
  for (let k = 0; k < 60; k++) assert.equal(g.seen(0.5, [27 + (k % 4), 200 + (k % 3)]).i, 0);
});

test('on the walk to the next tee they are still on the hole they have played', () => {
  const g = group(mapped([[[0, 0], [0, 370]], [[250, 370], [250, 0]]]), [0, 1]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 370]);
  const way = g.drive([0, 370], [120, 370]);
  assert.equal(way.i, 0);
  assert.ok(way.part > 0.9);
  assert.equal(g.drive([120, 370], [250, 370]).i, 1);
});

test('two holes that share a fairway are told apart by the order of play', () => {
  // Out on the first, back on the third over the same grass.
  const g = group(mapped([[[0, 0], [0, 370]], [[60, 420], [300, 420]], [[60, 370], [5, 0]]]), [0, 1, 2]);
  g.seen(0, [0, 0]);
  assert.equal(g.drive([0, 0], [5, 200]).i, 0);
  g.drive([5, 200], [0, 370]);
  g.drive([0, 370], [60, 420]);
  assert.equal(g.drive([60, 420], [300, 420]).i, 1);
  g.drive([300, 420], [60, 370]);
  const back = g.drive([60, 370], [30, 185]);
  assert.deepEqual([back.i, back.sure > 0.9], [2, true]);
});

test('holes that run end to end change at the tee, not before', () => {
  const g = group(mapped([[[0, 0], [0, 370]], [[0, 390], [0, 760]]]), [0, 1]);
  g.seen(0, [0, 0]);
  assert.equal(g.drive([0, 0], [0, 300]).i, 0);
  g.drive([0, 300], [0, 370]);
  assert.equal(g.drive([0, 370], [0, 480]).i, 1);
});

test('a group that skips a hole is found on the one after it', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 370]);
  g.seen(3, [0, 370]);
  // From the first green to the third tee, past the second hole.
  g.drive([0, 370], [60, 180]);
  g.drive([60, 180], [120, 0]);
  g.seen(2, [120, 0]);
  const place = g.drive([120, 0], [120, 370]);
  assert.deepEqual([place.i, place.sure > 0.9], [2, true]);
});

test('a tracker that is handed out in the middle of a round finds its hole', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [180, 370]);
  g.drive([180, 370], [180, 0]);
  g.drive([180, 0], [240, 0]);
  const place = g.drive([240, 0], [240, 370]);
  assert.deepEqual([place.i, place.off, place.sure > 0.9], [4, false, true]);
});

test('a cart at the clubhouse has not started, wherever the clubhouse is', () => {
  const course = sideBySide(6, 60), path = inOrder(course), line = group(course, path).line;
  for (const from of /** @type {XY[]} */ ([[-300, 0], [-60, 0], [330, -50]])) {
    let waiting = 0, used = 0, wrong = 0, playing = 0;
    for (let k = 0; k < 10; k++) {
      const luck = dice(k), { walk } = play(course, path, luck, { from, early: 30 });
      /** @type {State|null} */
      let state = null;
      for (const { t, hole, fix } of points(walk, luck, 30, 7)) {
        const place = follow(line, state, fix);
        state = place.state;
        if (t < 30 * 60) { waiting++; if (!place.off) used++; }
        if (hole !== null) { playing++; if (place.i !== hole) wrong++; }
      }
    }
    assert.ok(used / waiting < 0.05, `clubhouse at ${from}: ${used} of ${waiting} points were used`);
    assert.ok(wrong / playing < 0.05, `clubhouse at ${from}: ${wrong} of ${playing} are wrong later`);
  }
});

test('after the last hole they are done, whether they drive away or park beside the green', () => {
  const course = sideBySide(6, 60), path = inOrder(course), line = group(course, path).line;
  for (const [home, minutes] of /** @type {[XY, number][]} */ ([[[600, 0], 3], [[360, 0], 10], [[315, 15], 20]])) {
    for (let k = 0; k < 10; k++) {
      const luck = dice(k), { walk, end } = play(course, path, luck, { home });
      /** @type {State|null} */
      let state = null;
      for (const { t, fix } of points(walk, luck, 30, 7)) {
        const place = follow(line, state, fix);
        state = place.state;
        if (t < end - 60) assert.equal(place.done, false, `round ${k}: done ${end - t} s before the end`);
        if (t > end + minutes * 60) assert.deepEqual([place.done, place.i], [true, 5], `round ${k}, parked at ${home}: not done after ${(t - end) / 60} min`);
      }
    }
  }
});

test('a visit to the clubhouse in the middle of the round is not the end of it', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 370]);
  g.drive([0, 370], [60, 370]);
  g.drive([60, 370], [60, 0]);
  for (let k = 0; k < 30; k++) {
    const place = g.seen(0.5, [60, -300]);
    assert.deepEqual([place.i, place.off, place.done], [1, true, false]);
  }
  g.seen(1, [120, 0]);
  const place = g.drive([120, 0], [120, 200]);
  assert.deepEqual([place.i, place.off, place.done], [2, false, false]);
});

test('what a marshal saw replaces what was believed', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 200]);
  g.marshal(3, 0.5);
  const place = g.seen(1, [180, 150]);
  assert.deepEqual([place.i, place.sure > 0.9], [3, true]);

  g.marshal(4, null);
  assert.equal(g.seen(1, [235, 300]).i, 4);
});

test('a marshal who names the wrong hole is corrected by the points', () => {
  const g = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]);
  g.seen(0, [0, 0]);
  g.marshal(4, 0.5);
  g.drive([0, 0], [0, 370]);
  g.drive([0, 370], [60, 370]);
  assert.equal(g.drive([60, 370], [60, 0]).i, 1);
});

test('a state from before the course was changed is started afresh', () => {
  const old = group(sideBySide(6, 60), [0, 1, 2, 3, 4, 5]).seen(0, [0, 0]).state;
  const g = group(sideBySide(4, 60), [0, 1, 2, 3]);
  const place = follow(g.line, old, { at: NOON + MINUTE, point: plan.lonLat([0, 0]), accuracy: 5 });
  assert.equal(place.i, 0);
  assert.equal(place.state.w.length, g.line.steps.length + 2);
});

test('a tracker left on overnight still gives an answer', () => {
  const g = group(mapped([[[0, 0], [0, 370]], [[250, 370], [250, 0]]]), [0, 1]);
  g.seen(0, [0, 0]);
  g.drive([0, 0], [0, 370]);
  g.drive([0, 370], [120, 370]);
  const place = g.seen(14 * 60, [120, 370]);
  assert.ok(place.sure > 0 && place.sure <= 1, String(place.sure));
});
