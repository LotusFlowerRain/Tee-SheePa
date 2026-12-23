// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEvent, eraseNames, foldDay, inOrder, newId } from '../core/day.js';

/** @typedef {import('../core/types.d.ts').DayEvent} DayEvent */

const add = /** @type {DayEvent} */ ({ id: 'a', at: 1, type: 'group.add', group: 'g', tee: 1000, name: 'Boyd', size: 4, mode: 'cart', route: 'ab', note: 'call 555 0100' });
const start = /** @type {DayEvent} */ ({ id: 'b', at: 2, type: 'group.start', group: 'g' });
const undo = (/** @type {string} */ id, /** @type {string} */ ref) => /** @type {DayEvent} */ ({ id, at: 9, type: 'undo', ref });

test('an action can be undone, and the undo as well', () => {
  assert.equal(foldDay([add, start]).groups.g.startedAt, 2);
  assert.equal(foldDay([add, start, undo('u', 'b')]).groups.g.startedAt, null);
  assert.equal(foldDay([add, start, undo('u', 'b'), undo('v', 'u')]).groups.g.startedAt, 2);
  assert.equal(foldDay([undo('v', 'u'), undo('u', 'b'), add, start]).groups.g.startedAt, 2, 'whatever order they arrive in');
});

test('undos that point at each other or at nothing do no harm', () => {
  assert.equal(foldDay([add, start, undo('u', 'v'), undo('v', 'u'), undo('w', 'nobody')]).groups.g.startedAt, 2);
});

test('the same log in a different order gives the same day', () => {
  const log = [add, start, undo('u', 'b')];
  assert.deepEqual(foldDay(inOrder([...log].reverse())), foldDay(inOrder(log)));
});

test('events from outside are cleaned, and bad ones are refused', () => {
  assert.deepEqual(checkEvent({ ...start, extra: '<script>' }), start);
  for (const bad of [null, {}, { ...start, id: '../x' }, { ...start, at: -1 }, { ...start, type: 'drop' }, { ...add, size: 99 }, { ...add, mode: 'bus' }]) assert.throws(() => checkEvent(bad));
});

test('erasing names keeps the times', () => {
  const old = foldDay(eraseNames([add, start])).groups.g;
  assert.deepEqual([old.name, old.note, old.tee, old.startedAt], ['', '', 1000, 2]);
});

test('a group may have a strange id', () => {
  const day = foldDay(/** @type {DayEvent[]} */ ([{ ...start, group: 'constructor' }, { ...add, group: 'toString' }]));
  assert.deepEqual(Object.keys(day.groups), ['toString']);
});

test('ids sort by the time they were made, also within a millisecond', () => {
  assert.ok(newId(1000) < newId(2000));
  const many = Array.from({ length: 2000 }, () => newId(5000));
  assert.deepEqual([...many].sort(), many);
  assert.equal(new Set(many).size, 2000);
});

test('five thousand undos of undos are read without trouble', () => {
  const chain = Array.from({ length: 5000 }, (_, k) => undo(`u${k}`, k ? `u${k - 1}` : 'b'));
  assert.equal(foldDay([add, start, ...chain]).groups.g.startedAt, 2); // undone and brought back, an even number of times
  assert.equal(foldDay([add, start, ...chain, undo('last', 'u4999')]).groups.g.startedAt, null);
});

test('a tee sheet that comes late still gets the starts and sightings from before', () => {
  const late = /** @type {DayEvent[]} */ ([{ ...start, at: 5 }, { id: 'c', at: 6, type: 'seen', group: 'g', i: 0, part: null, src: 'shop' }, { ...add, at: 9 }]);
  const { g } = foldDay(late).groups;
  assert.deepEqual([g.startedAt, g.seen.length], [5, 1]);
  assert.equal(foldDay([...late, undo('d', start.id)]).groups.g.startedAt, null);
  assert.deepEqual(Object.keys(foldDay([...late, { id: 'e', at: 10, type: 'group.remove', group: 'g' }, { ...start, id: 'f', at: 11 }]).groups), []);
});
