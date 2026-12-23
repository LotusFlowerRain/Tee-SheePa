// The page of a golfer: which hole, how far, and what the pro shop gets.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Walk } from '../app/walk.js';
import { foldDay } from '../core/day.js';
import { roundFor } from '../core/round.js';
import { MINUTE } from '../core/time.js';
import { at } from './helpers.js';
import { PLAN, booking, mapped, spot } from './server-helpers.js';

const round = roundFor(mapped, foldDay([/** @type {any} */ (booking('g1', '10:00'))]).groups.g1, [], at('10:00'));
const START = at('10:00');

/** A golfer from the middle of one hole to the middle of another, a position every few seconds, 14 minutes a hole. @param {Walk} walk @param {number} from @param {number} to @param {number} every seconds @param {number} [start] */
async function play(walk, from, to, every, start = START + from * 14 * MINUTE) {
  let right = 0, all = 0;
  for (let t = start; t < START + to * 14 * MINUTE; t += every * 1000) {
    const played = (t - START) / (14 * MINUTE), i = Math.floor(played), wobble = 5 * Math.sin(t / 7000);
    const [lon, lat] = PLAN.lonLat([i * 60 + 5 + wobble, PLAN.xy(spot(i, Math.min(0.98, (played % 1) * 1.05)))[1]]);
    await walk.take({ at: t, point: [lon, lat], accuracy: 6 }).catch(() => {});
    if (t - start > MINUTE) { all++; if (walk.hole === i || (played % 1 < 0.12 && walk.hole === i - 1)) right++; }
  }
  return right / all;
}

test('the hole is right for phones that say where they are every second, and for slow ones', async () => {
  for (const every of [1, 2, 5, 20, 60]) {
    const share = await play(new Walk(round, async () => {}, null, START), 0, every < 5 ? 6 : 18, every);
    assert.ok(share > 0.97, `every ${every} s: ${Math.round(share * 100)} percent of the time`);
  }
});

test('somebody who opens the page in the middle of a round sees the right hole at once', async () => {
  for (const i of [3, 8, 13, 16]) {
    const now = START + (i + 0.5) * 14 * MINUTE, walk = new Walk(round, async () => {}, null, now);
    for (let s = 0; s < 40; s += 2) await walk.take({ at: now + s * 1000, point: spot(i, 0.5), accuracy: 8 });
    assert.equal(walk.hole, i, 'standing still, by the time of day');
  }
  // They started two hours late and nobody wrote it down. A few positions put it right.
  const late = new Walk(round, async () => {}, null, at('12:20')), noon = at('12:20');
  for (let s = 0; s < 420; s += 5) await late.take({ at: noon + s * 1000, point: spot(1, 0.1 + s / 600), accuracy: 8 });
  assert.equal(late.hole, 1);
  // The page was closed for ten minutes. They are far behind their goal.
  const now = at('13:00'), again = new Walk(round, async () => {}, { at: now - 10 * MINUTE, hole: 4, part: 0.6 }, now);
  assert.equal(again.hole, 4);
  await again.take({ at: now, point: spot(5, 0.2), accuracy: 8 });
  assert.equal(again.hole, 5);
});

test('the pro shop gets one position a minute, in minutes ago, and none from inside or from far away', async () => {
  /** @type {any[][]} */
  const sent = [], walk = new Walk(round, async points => { sent.push(points); }, null, START);
  const now = Date.now();
  for (let s = 0; s < 150; s += 5) await walk.take({ at: now + s * 1000 - 150_000, point: spot(0, 0.1 + s / 1000), accuracy: 6 });
  assert.deepEqual(sent.map(p => Object.keys(p[0]).sort()), [1, 2, 3].map(() => ['accuracy', 'ago', 'lat', 'lon']));
  assert.ok(sent.every(([p]) => p.ago >= 0 && p.ago < 151_000));
  assert.ok(walk.sentAt);
  const inside = new Walk(round, async () => { throw new Error('must not be called'); }, null, START);
  await inside.take({ at: now, point: spot(0, 0.1), accuracy: 90 });
  assert.deepEqual([inside.fix, inside.vague, inside.toGreen(0), inside.sentAt], [null, true, null, null], 'and no distance from a rough position');
  await inside.take({ at: now, point: PLAN.lonLat([5000, 0]), accuracy: 6 });
  assert.deepEqual([inside.away, inside.sentAt], [true, null]);
});

test('without a signal the page knows that nothing arrives, and sends it later', async () => {
  /** @type {any[]} */
  const got = [];
  let signal = false;
  const now = Date.now() - 10 * MINUTE, walk = new Walk(round, async points => { if (!signal) throw new Error('offline'); got.push(...points); }, null, START);
  for (let m = 0; m < 4; m++) await walk.take({ at: now + m * MINUTE, point: spot(0, 0.2 + m / 10), accuracy: 6 }).catch(() => {});
  await walk.take({ at: now + 3 * MINUTE + 5000, point: spot(0, 0.55), accuracy: 6 });
  assert.deepEqual([walk.lost, walk.sentAt, got.length], [true, null, 0], 'a position that is not sent does not hide it');
  await assert.rejects(walk.take({ at: now + 3 * MINUTE + 15_000, point: spot(0, 0.56), accuracy: 6 }), 'tried again soon');
  signal = true;
  await walk.take({ at: now + 5 * MINUTE, point: spot(0, 0.7), accuracy: 6 });
  assert.deepEqual([walk.lost, got.length], [false, 5]);
});

test('one bad position does not turn the page to another hole, and an old one gives no distance', async () => {
  const walk = new Walk(round, async () => {}, null, START);
  await play(walk, 0, 2.5, 20);
  const now = START + 2.5 * 14 * MINUTE;
  assert.equal(walk.hole, 2);
  await walk.take({ at: now + 20_000, point: spot(1, 0.5), accuracy: 6 });
  assert.equal(walk.hole, 2);
  assert.ok(walk.toGreen(2));
  walk.wake(now + 25_000);
  assert.ok(walk.toGreen(2), 'five seconds ago is fine');
  walk.wake(now + 5 * MINUTE);
  assert.equal(walk.toGreen(2), null);
});

test('while play is stopped the page keeps the hole, and goes on from there afterwards', async () => {
  let stopped = 0, stop = /** @type {string|null} */ (null);
  const walk = new Walk(round, async () => ({ until: round.until + stopped, stopped, stop }), null, START);
  await play(walk, 0, 11.4, 20);
  const STOP = START + 11.4 * 14 * MINUTE, club = PLAN.lonLat([17 * 60 + 60, 60]);
  assert.equal(walk.hole, 11);
  stop = 'Lightning';
  for (let m = 1; m <= 60; m++) { stopped = m * MINUTE; await walk.take({ at: STOP + m * MINUTE, point: club, accuracy: 8 }); }
  assert.deepEqual([walk.hole, walk.stop, walk.until - round.until], [11, 'Lightning', 60 * MINUTE]);
  // Somebody closes the page in the clubhouse and opens it later. For the page no time has gone by.
  const later = new Walk({ ...round, stopped, stop: null, until: round.until + stopped }, async () => {}, walk.place, STOP + 65 * MINUTE);
  await later.take({ at: STOP + 66 * MINUTE, point: spot(11, 0.45), accuracy: 6 });
  assert.equal(later.hole, 11);
  // The first look after the storm is on the next hole. The answer says that play goes on.
  stop = null;
  await walk.take({ at: STOP + 72 * MINUTE, point: spot(12, 0.3), accuracy: 6 });
  assert.deepEqual([walk.hole, walk.stop], [12, null]);
});

test('who waits off the course for the end of a storm hears of it, without saying where they are', async () => {
  /** @type {any[][]} */
  const sent = [];
  let stop = /** @type {string|null} */ (null);
  const walk = new Walk(round, async points => { sent.push(points); return { until: round.until, stopped: 0, stop }; }, null, START);
  const parked = PLAN.lonLat([5000, 0]), wait = async (/** @type {number} */ from, /** @type {number} */ to) => { for (let s = from * 60; s < to * 60; s += 5) await walk.take({ at: START + s * 1000, point: parked, accuracy: 6 }); };
  await walk.take({ at: START, point: spot(0, 0.2), accuracy: 6 });
  await wait(1, 4);
  assert.equal(sent.length, 1, 'while play goes on, nothing at all');
  stop = 'Lightning';
  await walk.take({ at: START + 4 * MINUTE, point: spot(0, 0.3), accuracy: 6 });
  assert.equal(walk.stop, 'Lightning');
  await wait(4, 14);
  assert.deepEqual([sent.length, sent.slice(2).flat()], [2 + 9, []], 'once a minute, and no position');
  stop = null;
  await wait(14, 20);
  assert.deepEqual([walk.stop, walk.away, sent.length], [null, true, 12]);
});
