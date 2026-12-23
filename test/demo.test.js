// The demo is the first thing everybody tries, so what it promises has to happen.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foldDay } from '../core/day.js';
import { readBoard } from '../core/pace.js';
import { MINUTE, atTime } from '../core/time.js';
import { DEMO_DAY, DEMO_START, makeDemo } from '../demo/day.js';

const demo = makeDemo(), opens = atTime(DEMO_DAY, DEMO_START, demo.course.tz);
/** Something the visitor does, some minutes after the demo has opened. @param {string} id @param {number} minutes @param {object} more @returns {any} */
const press = (id, minutes, more) => ({ id, at: opens + minutes * MINUTE, by: 'You', group: 'g07', ...more });
/** The board some minutes after the demo has opened. @param {number} minutes @param {any[]} [own] */
function board(minutes, own = []) {
  const now = opens + minutes * MINUTE, { events, live } = demo.at(now, own.filter(e => e.at <= now));
  return readBoard(demo.course, foldDay(events), live, now);
}
const waiting = (/** @type {ReturnType<typeof board>} */ b) => b.groups.filter(v => v.state === 'held').length;

test('the demo opens with one group to visit, and it gets worse when nobody goes', () => {
  const [now, later] = [board(0), board(120)];
  assert.deepEqual(now.calls.map(c => [c.group, c.kind, c.stage]), [['g07', 'slow', 'new']]);
  assert.equal(now.byId.g07.group.name, 'Davis Corp');
  assert.ok(later.byId.g07.over > now.byId.g07.over + 20);
  assert.ok(waiting(later) >= 2 * waiting(now));
});

test('sending a marshal is enough to clear the line', () => {
  const sent = [press('s', 1, { type: 'call.sent' })];
  assert.deepEqual([3, 8].map(m => board(m, sent).calls[0].stage), ['sent', 'visited']);
  assert.deepEqual([75, 90, 120, 150].map(m => board(m, sent).calls), [[], [], [], []]);
  assert.ok(board(120, sent).byId.g07.over < board(8, sent).byId.g07.over - 15, 'they have won back most of it');
  assert.ok(waiting(board(150, sent)) <= waiting(board(150)) / 2);
});

test('a marshal who was called back does not go, and a visit the visitor has written down counts instead', () => {
  const at30 = (/** @type {any[]} */ own) => { const { gained, stage } = board(30, own).calls[0]; return [stage, gained !== null && gained > 1]; };
  const sent = press('s', 1, { type: 'call.sent' });
  assert.deepEqual(at30([sent, press('u', 2, { type: 'undo', ref: 's' })]), ['new', false]);
  assert.deepEqual(at30([sent, press('v', 3, { type: 'call.visit', outcome: 'talked' })]), ['visited', true]);
  assert.equal(demo.at(opens + 30 * MINUTE, [sent, press('v', 3, { type: 'call.visit', outcome: 'missed' })]).events.filter(e => e.type === 'call.visit').length, 1);
  // The same for play that was stopped by mistake.
  const mistake = [press('h', 1, { type: 'hold.start', reason: '' }), press('u', 2, { type: 'undo', ref: 'h' })];
  assert.equal(board(30, mistake).byId.g07.over, board(30).byId.g07.over);
});
