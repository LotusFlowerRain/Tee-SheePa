// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import { playForward, positionAt, timeAt, waitingShare } from '../core/queue.js';
import { noise } from '../core/world.js';
import { PARS } from './helpers.js';

const GAP = { 3: 9, 4: 8, 5: 7 };
const mins = PARS.map(p => ({ 3: 11, 4: 14, 5: 18 })[/** @type {3|4|5} */ (p)]);
const holes = PARS.map((p, i) => ({ gap: GAP[/** @type {3|4|5} */ (p)], mins: mins[i] }));
const round = PARS.map((_, i) => i);

/** @param {string} id @param {number} tee @param {Partial<import('../core/queue.js').Runner>} [more] @returns {import('../core/queue.js').Runner} */
const runner = (id, tee, more = {}) => {
  const path = more.path ?? round;
  return { id, path, par: path.map(h => mins[h]), tee, start: null, seen: [], end: null, left: null, speed: 1, ...more };
};
/** @param {string} id @param {ReturnType<typeof playForward>} tracks */
const trackOf = (id, tracks) => /** @type {import('../core/queue.js').Track} */ (tracks.get(id));

test('groups alone on the course play at time par', () => {
  const r = runner('a', 0);
  const t = trackOf('a', playForward(holes, [r], 0));
  assert.equal(t.enter.length, 19);
  assert.equal(t.enter[18], mins.reduce((a, b) => a + b, 0));
  assert.equal(positionAt(r, t, 7), 0.5);
  assert.equal(timeAt(r, t, 0.5), 7);
});

test('a group behind a slow group waits, and the wait is counted as waiting', () => {
  const slow = runner('slow', 0, { speed: 1.4 });
  const next = runner('next', 10);
  const tracks = playForward(holes, [slow, next], 0);
  const a = trackOf('slow', tracks), b = trackOf('next', tracks);
  for (let i = 0; i < 18; i++) assert.ok(b.enter[i] >= a.enter[i] + holes[i].gap - 1e-9, `hole ${i + 1}`);
  const over = b.enter[18] - b.enter[0] - mins.reduce((x, y) => x + y, 0);
  const held = b.held.reduce((x, y) => x + y, 0);
  assert.ok(over > 30);
  assert.ok(Math.abs(over - held) < 1e-6, 'all of the delay is waiting');
  assert.equal(a.held.reduce((x, y) => x + y, 0), 0);
});

test('a group nobody has seen does not drive through the group in front', () => {
  // The front group was seen on its 5th hole after 100 minutes. The one behind was last seen on its 2nd.
  const front = runner('front', 0, { start: 0, seen: [{ t: 30, x: 2 }, { t: 100, x: 4.5 }] });
  const back = runner('back', 10, { start: 10, seen: [{ t: 25, x: 1.1 }] });
  const tracks = playForward(holes, [front, back], 100);
  assert.ok(positionAt(back, trackOf('back', tracks), 100) < 4.5);
});

test('a group seen further on pushes the unseen group in front along', () => {
  const front = runner('front', 0, { start: 0, speed: 1.3 });
  const back = runner('back', 10, { start: 10, seen: [{ t: 100, x: 7 }] });
  const tracks = playForward(holes, [front, back], 100);
  assert.ok(positionAt(front, trackOf('front', tracks), 100) >= 7);
});

test('one lost ball does not make a slow group', () => {
  // On time for five holes, then nine minutes lost on one hole.
  let t = 0;
  const seen = [1, 2, 3, 4, 5, 6].map(x => { t += mins[x - 1] + (x === 6 ? 9 : 0); return { t, x }; });
  const { speed } = trackOf('a', playForward(holes, [runner('a', 0, { start: 0, seen })], t));
  assert.ok(speed > 1 && speed < 1.13, `speed ${speed}`);
});

test('waiting share runs from none to all around the smallest gap', () => {
  assert.equal(waitingShare(8, 8), 1);
  assert.equal(waitingShare(30, 8), 0);
  assert.ok(waitingShare(10.5, 8) > 0 && waitingShare(10.5, 8) < 1);
  assert.equal(waitingShare(14, 8), 0);
  assert.equal(waitingShare(14, 8, 5), 1, 'a blurred time gets the benefit of the doubt');
});

/** Random mornings. @param {number} seed @param {'one'|'two'|'shotgun'|'nine'|'three'} kind */
function morning(seed, kind) {
  const u = (/** @type {(string|number)[]} */ ...k) => noise(seed, ...k);
  const nine = round.slice(0, 9), back = round.slice(9);
  const count = kind === 'shotgun' ? 18 : 16;
  return Array.from({ length: count }, (_, k) => {
    const path = kind === 'two' && k % 2 ? [...back, ...nine]
      : kind === 'nine' ? [...nine, ...nine]
      : kind === 'three' ? (k % 3 ? [...nine, ...back] : back)
      : kind === 'shotgun' ? [...round.slice(k), ...round.slice(0, k)] : round;
    const tee = kind === 'shotgun' ? 0 : kind === 'two' ? Math.floor(k / 2) * 10 : k * 9;
    const speed = 0.8 + 0.6 * u('speed', k);
    const r = runner(`g${k}`, tee, { path, speed });
    if (u('start', k) < 0.7) r.start = tee + 4 * u('late', k);
    let t = r.start ?? tee, x = 0;
    for (let j = 0; j < 4 * u('n', k); j++) {
      const dx = 0.2 + 2.5 * u('dx', k, j);
      x += dx; t += dx * 14 * (0.8 + 0.7 * u('v', k, j));
      if (x < path.length && t < 150) r.seen.push({ t, x });
    }
    return r;
  });
}

for (const kind of /** @type {const} */ (['one', 'two', 'shotgun', 'nine', 'three'])) {
  test(`random mornings, ${kind}: everybody gets round, nobody overtakes unseen, sightings are kept`, () => {
    for (let seed = 0; seed < 120; seed++) {
      const runners = morning(seed, kind);
      const tracks = playForward(holes, runners, 150);
      const mixed = playForward(holes, [...runners].reverse(), 150);
      /** @type {{t: number, known: boolean, id: string}[][]} */
      const starts = holes.map(() => []);
      for (const r of runners) {
        const t = trackOf(r.id, tracks);
        assert.equal(t.enter.length, r.path.length + 1, `${r.id} got stuck, seed ${seed}`);
        assert.deepEqual(t.enter, trackOf(r.id, mixed).enter, 'the order of the input does not matter');
        t.enter.forEach((e, i) => {
          assert.ok(Number.isFinite(e) && (i === 0 || e >= t.enter[i - 1] - 1e-9), `time runs forward, seed ${seed} ${r.id}`);
          if (i < r.path.length) starts[r.path[i]].push({ t: e, known: t.known[i], id: r.id });
        });
        for (const p of r.seen) assert.ok(Math.abs(positionAt(r, t, p.t) - p.x) < 0.02, `sighting kept, seed ${seed} ${r.id}`);
        assert.ok(t.held.every(h => h >= 0));
      }
      starts.forEach((list, h) => {
        list.sort((a, b) => a.t - b.t);
        for (let k = 1; k < list.length; k++) {
          if (!list[k].known && !list[k - 1].known) assert.ok(list[k].t - list[k - 1].t >= holes[h].gap * 0.7 - 1e-6, `gap on hole ${h + 1}, seed ${seed}`);
        }
      });
    }
  });
}

test('a faster group in front never makes anybody later', () => {
  for (let seed = 0; seed < 60; seed++) {
    const runners = morning(seed, 'one').map(r => ({ ...r, seen: [] }));
    const base = playForward(holes, runners, 0);
    const better = playForward(holes, runners, 0, { g3: Math.min(0.9, runners[3].speed) });
    for (const r of runners) assert.ok(trackOf(r.id, better).enter[18] <= trackOf(r.id, base).enter[18] + 1e-6);
  }
});
