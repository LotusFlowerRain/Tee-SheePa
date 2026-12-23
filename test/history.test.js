// Many days: the trend of the course, and a fair look at the booking names.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { eraseNames } from '../core/day.js';
import { players, trend } from '../core/history.js';
import { MINUTE, addDays, atTime } from '../core/time.js';
import { noise, runWorld } from '../core/world.js';
import { DAY, course } from './helpers.js';

const LATER = atTime(addDays(DAY, 90), 0, 'UTC');

/**
 * A simulated day in which the group in `slow` plays slowly from the second hole on.
 * @param {string} day @param {{names?: string[], slow?: number, groups?: number, extra?: any[]}} [o]
 */
function dayLog(day, { names = [], slow = -1, groups = 16, extra = [] } = {}) {
  /** @type {import('../core/world.js').Booking[]} */
  const bookings = Array.from({ length: groups }, (_, k) => ({
    id: `g${String(k).padStart(2, '0')}`, tee: atTime(day, 420 + k * 10, 'UTC'), name: names[k] ?? `Group ${k}`, size: 4, mode: 'cart', route: 'ab',
    speed: 0.92 + 0.06 * noise(day, k), ...(k === slow ? { slowdown: { from: 1, speed: 1.35 } } : {}),
  }));
  const truth = runWorld(course, bookings, { seed: day });
  /** @type {any[]} */
  const events = [];
  for (const b of bookings) {
    const { enter } = truth[b.id];
    events.push({ at: b.tee - 600 * MINUTE, type: 'group.add', group: b.id, tee: b.tee, name: b.name, size: 4, mode: 'cart', route: 'ab' });
    events.push({ at: enter[0], type: 'group.start', group: b.id }, { at: enter[18], type: 'group.finish', group: b.id });
    for (let i = 1; i < 18; i++) events.push({ at: enter[i], type: 'seen', group: b.id, i, part: 0, src: 'tracker' });
  }
  return { day, truth, events: [...events, ...extra].map((e, k) => ({ id: `e${k}`, ...e })) };
}

test('the trend has a row for each day, oldest first, and shows the bad one', () => {
  const days = [dayLog(addDays(DAY, 1), { slow: 4 }), dayLog(DAY)];
  const [good, bad] = trend(course, days, LATER);
  assert.deepEqual([good.day, bad.day], [DAY, addDays(DAY, 1)]);
  assert.deepEqual([good.groups, good.rounds, good.starts, good.onTime], [16, 16, 16, 1]);
  assert.ok(Number(bad.average) > Number(good.average) + 20);
  assert.ok(Number(bad.onGoal) < Number(good.onGoal));
  assert.ok(Number(bad.held) > Number(good.held) + 10);
  assert.ok(Number(bad.held) > 2 * Number(bad.own), 'most of the time was lost waiting');
});

test('a day without records has a row without numbers, never invented ones', () => {
  const log = dayLog(DAY);
  const [row] = trend(course, [{ day: DAY, events: log.events.filter(e => e.type === 'group.add') }], LATER);
  assert.deepEqual(row, { day: DAY, groups: 16, rounds: 0, average: null, onGoal: null, own: null, held: null, starts: 0, onTime: null });
  assert.deepEqual(trend(course, [{ day: DAY, events: [] }], LATER)[0].groups, 0);
  assert.deepEqual(trend(course, [], LATER), []);
});

test('today only counts what has happened so far', () => {
  const now = atTime(DAY, 9 * 60, 'UTC');
  const log = dayLog(DAY);
  const [row] = trend(course, [{ day: DAY, events: log.events.filter(e => e.at <= now) }], now);
  assert.equal(row.groups, 13);
  assert.equal(row.rounds, 0);
});

test('a group that was stuck behind others does not look slow', () => {
  const names = ['a', 'b', 'c', 'd', 'Slow', 'Stuck', 'Stuck too'];
  const days = Array.from({ length: 6 }, (_, k) => dayLog(addDays(DAY, k), { names, slow: 4 }));
  const rows = players(course, days, LATER);
  const row = (/** @type {string} */ name) => /** @type {import('../core/history.js').PlayerRow} */ (rows.find(r => r.name === name));
  assert.equal(rows[0].name, 'Slow');
  assert.ok(row('Slow').own > 40);
  assert.ok(row('Slow').held < 5);
  for (const name of ['Stuck', 'Stuck too']) {
    // Their rounds were as long as the slow one, that much is true.
    const long = days.map(d => (d.truth.g05.enter[18] - d.truth.g05.enter[0]) / MINUTE);
    assert.ok(Math.min(...long) > course.goal.cart + 30);
    assert.ok(row(name).held > 30, `${name} waited ${row(name).held}`);
    assert.ok(row(name).own < 5, `${name} is said to have lost ${row(name).own}`);
    assert.ok(Math.max(...row(name).values) < 10);
  }
});

test('one name in different spellings is one row, in the order of the days', () => {
  const visit = (/** @type {string} */ outcome) => ({ at: atTime(DAY, 9 * 60, 'UTC'), type: 'call.visit', group: 'g00', outcome });
  const days = [
    dayLog(addDays(DAY, 7), { names: [' JOSÉ  Pérez '], slow: 0, groups: 3 }),
    dayLog(DAY, { names: ['Jose Perez'], groups: 3, extra: [visit('talked'), visit('missed')] }),
  ];
  const row = players(course, days, LATER).find(r => /P/.test(r.name));
  assert.equal(row?.name, 'JOSÉ  Pérez');
  assert.equal(row?.rounds, 2);
  assert.equal(row?.last, addDays(DAY, 7));
  assert.equal(row?.visits, 1);
  assert.ok(row && row.values[0] < 5 && row.values[1] > 30);
  assert.ok(row && Math.abs(row.own - (row.values[0] + row.values[1]) / 2) < 0.001);
});

test('one booking is one row, however many others came along', () => {
  const days = ['Adams +3', 'Adams +1', 'ADAMS'].map((name, k) => dayLog(addDays(DAY, k), { names: [name], groups: 2 }));
  assert.deepEqual(players(course, days, LATER).filter(r => /adams/i.test(r.name)).map(r => [r.name, r.rounds]), [['ADAMS', 3]]);
  assert.equal(players(course, days.slice(0, 2), LATER).find(r => /adams/i.test(r.name))?.name, 'Adams');
});

test('a day whose names were erased is left out, and still counts for the trend', () => {
  const kept = dayLog(DAY, { groups: 4 }), old = dayLog(addDays(DAY, -30), { groups: 4 });
  const days = [kept, { day: old.day, events: eraseNames(old.events) }];
  assert.ok(players(course, days, LATER).every(r => r.rounds === 1 && r.name && r.last === DAY));
  assert.deepEqual(trend(course, days, LATER).map(r => r.rounds), [4, 4]);
});

test('a round that nobody saw to the end says nothing about a player', () => {
  const log = dayLog(DAY, { groups: 3 });
  const events = log.events.filter(e => !(e.group === 'g01' && (e.type === 'group.finish' || e.type === 'seen')));
  assert.deepEqual(players(course, [{ day: DAY, events }], LATER).map(r => r.name).sort(), ['Group 0', 'Group 2']);
});

test('a slow round behind a group that nobody saw is not held against anybody', () => {
  const log = dayLog(DAY, { groups: 3, slow: 1 });
  const unseen = log.events.filter(e => e.group !== 'g00' || e.type === 'group.add');
  const names = (/** @type {any[]} */ events) => players(course, [{ day: DAY, events }], LATER).map(r => r.name);
  assert.equal(names(log.events)[0], 'Group 1');
  assert.ok(!names(unseen).includes('Group 1'));
});

test('a month of busy days is read in clearly less than a second', () => {
  const days = Array.from({ length: 30 }, (_, k) => dayLog(addDays(DAY, k), { slow: k % 20, groups: 50 }));
  const before = performance.now();
  assert.equal(trend(course, days, LATER).length, 30);
  const between = performance.now();
  assert.equal(players(course, days, LATER).length, 50);
  const after = performance.now();
  // Usually a tenth of this. The room is for a busy computer.
  assert.ok(between - before < 1000 && after - between < 1000, `${between - before} and ${after - between} ms`);
});
