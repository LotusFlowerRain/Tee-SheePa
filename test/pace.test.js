// @ts-check
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeCourse } from '../core/course.js';
import { foldDay, inOrder } from '../core/day.js';
import { playClock, readBoard } from '../core/pace.js';
import { sunsetOn } from '../core/sun.js';
import { MINUTE } from '../core/time.js';
import { runWorld, whereIs } from '../core/world.js';
import { PARS, at, course, logbook } from './helpers.js';

const read = (/** @type {ReturnType<typeof logbook>} */ log, /** @type {string} */ now, live = {}, c = course) => readBoard(c, log.day(), live, at(now));

/** Six groups. The second one is slow from its third hole. A marshal passes everybody twice, at 8:40 and 9:20. */
function slowMorning() {
  const names = ['Ames', 'Boyd', 'Cruz', 'Diaz', 'Endo', 'Funk'];
  const bookings = names.map((id, k) => ({
    id, tee: at('7:00') + k * 10 * MINUTE, name: id, size: 4, mode: /** @type {const} */ ('cart'), route: 'ab', speed: 0.97,
    ...(id === 'Boyd' ? { slowdown: { from: 2, speed: 1.5 } } : {}),
  }));
  const world = runWorld(course, bookings, { seed: 'morning', spread: 0.04 });
  const log = logbook();
  for (const b of bookings) log.group(b.id, `7:${b.tee === at('7:00') ? '00' : (b.tee - at('7:00')) / MINUTE}`);
  for (const time of ['8:40', '9:20']) for (const id of names) {
    const x = /** @type {number} */ (whereIs(world[id], at(time)));
    log.seen(id, time, Math.floor(x) + 1, x % 1);
  }
  return log;
}

test('without any news everybody is taken to be on time and nobody is called', () => {
  const log = logbook();
  for (let k = 0; k < 12; k++) log.group(`G${k}`, `${7 + Math.floor(k / 6)}:${(k % 6) * 10 || '00'}`);
  const b = read(log, '10:30');
  assert.equal(b.calls.length, 0);
  assert.equal(b.onCourse, 12);
  assert.ok(b.groups.every(v => v.trust === 'guess' && v.state === 'ok'));
  assert.equal(b.lastSeenAt, null);
});

test('the slow group gets the call, the groups stuck behind it do not', () => {
  const b = read(slowMorning(), '9:28');
  assert.equal(b.calls.length, 1);
  const [call] = b.calls;
  assert.equal(call.group, 'Boyd');
  assert.equal(call.kind, 'slow');
  assert.deepEqual(call.waiting.slice(0, 2), ['Cruz', 'Diaz']);
  assert.ok(call.lost > 20);
  assert.ok(b.byId.Boyd.own > 20 && b.byId.Boyd.held < 5);
  assert.equal(b.byId.Cruz.state, 'held');
  assert.equal(b.byId.Cruz.heldBy, 'Boyd');
  assert.ok(b.byId.Cruz.held > b.byId.Cruz.own);
  assert.ok(b.byId.Boyd.open.length > 0, 'there is room in front of them');
});

test('own and waiting always add up to the total', () => {
  const b = read(slowMorning(), '9:28');
  for (const v of b.groups) {
    assert.ok(Math.abs(v.own + v.held - v.over) < 1e-6);
    for (const h of v.times) assert.ok(h.held <= Math.max(0, h.over) + 1e-6);
  }
});

test('a call goes quiet after a visit and comes back if nothing changes', () => {
  const log = slowMorning();
  log.add({ at: at('9:29'), type: 'call.sent', group: 'Boyd' });
  assert.equal(read(log, '9:30').calls[0].stage, 'sent');
  log.add({ at: at('9:34'), type: 'call.visit', group: 'Boyd', outcome: 'talked' });
  assert.equal(read(log, '9:40').calls[0].stage, 'visited');
  const later = read(log, '10:00').calls[0];
  assert.equal(later.stage, 'new');
  assert.equal(later.visits, 1);
});

test('snoozing hides a call until its time', () => {
  const log = slowMorning();
  log.add({ at: at('9:29'), type: 'call.snooze', group: 'Boyd', until: at('9:45') });
  assert.equal(read(log, '9:40').calls[0].stage, 'snoozed');
  assert.equal(read(log, '9:46').calls[0].stage, 'new');
});

test('a group that catches up after a visit is left alone, one that loses more is not', () => {
  const day = (/** @type {number} */ minutesAHole) => {
    const log = logbook();
    log.group('Ames', '7:00'); log.group('Boyd', '7:10'); log.group('Cole', '7:20'); log.group('Dunn', '7:30');
    for (let i = 1; i < 14; i++) log.add({ at: at('7:00') + i * 13 * MINUTE, type: 'seen', group: 'Ames', i, part: 0, src: 'tracker' });
    // Boyd needs 19 minutes a hole for six holes, then somebody speaks to them.
    for (let i = 1; i <= 6; i++) log.add({ at: at('7:10') + i * 19 * MINUTE, type: 'seen', group: 'Boyd', i, part: 0, src: 'tracker' });
    const visit = at('7:10') + 6 * 19 * MINUTE;
    log.add({ at: visit, type: 'call.visit', group: 'Boyd', outcome: 'talked' });
    for (let i = 7; i <= 10; i++) log.add({ at: visit + (i - 6) * minutesAHole * MINUTE, type: 'seen', group: 'Boyd', i, part: 0, src: 'tracker' });
    return readBoard(course, log.day(), {}, visit + 4 * minutesAHole * MINUTE + MINUTE).calls.find(c => c.group === 'Boyd');
  };
  const better = day(12), worse = day(18);
  assert.ok(!better || better.stage === 'visited', JSON.stringify(better));
  assert.ok(!better || Number(better.gained) > 0);
  assert.equal(worse?.stage, 'new');
  assert.ok(Number(worse?.gained) < -2);
});

test('a lightning stop makes nobody late', () => {
  const log = logbook();
  log.group('Ames', '7:00');
  log.seen('Ames', '7:28', 3, 0);
  log.add({ at: at('7:30'), type: 'hold.start', reason: 'Lightning' });
  const during = read(log, '8:15');
  assert.ok(during.hold);
  assert.ok(Math.abs(during.byId.Ames.over) < 2);
  log.add({ at: at('8:30'), type: 'hold.end' });
  log.seen('Ames', '9:10', 6, 0);
  const after = read(log, '9:10');
  assert.equal(after.hold, null);
  assert.ok(Math.abs(after.byId.Ames.over) < 3, `over ${after.byId.Ames.over}`);
  assert.ok(after.byId.Ames.finishAt > at('11:50'));
});

test('whose tee time falls into a stop waits in the clubhouse and goes out after it', () => {
  const log = logbook(), out = (/** @type {ReturnType<typeof read>} */ b) => b.groups.filter(v => v.hole !== null).map(v => v.id);
  for (const [id, tee] of [['Ames', '9:00'], ['Boyd', '9:10'], ['Cruz', '9:20'], ['Diaz', '9:30'], ['Endo', '10:30']]) log.group(id, tee);
  log.add({ at: at('9:18'), type: 'hold.start', reason: 'Lightning' });
  for (const time of ['9:19', '9:40', '10:25']) assert.deepEqual(out(read(log, time)), ['Ames', 'Boyd'], time);
  assert.equal(Math.round((read(log, '9:40').byId.Cruz.startAt - at('9:40')) / 1000), 1, 'not before now');
  log.add({ at: at('10:30'), type: 'hold.end' });
  const after = read(log, '11:00');
  assert.deepEqual(out(after), ['Ames', 'Boyd', 'Cruz', 'Diaz', 'Endo']);
  assert.ok(['Cruz', 'Diaz', 'Endo'].every(id => after.byId[id].startAt >= at('10:30')));
  assert.ok(after.byId.Diaz.startAt - after.byId.Cruz.startAt >= 5 * MINUTE, 'one after the other');
});

test('the play clock stands still during a stop and converts back', () => {
  const c = playClock([{ from: at('10:00'), to: at('10:40'), reason: '' }], at('9:00'), at('12:00'));
  assert.equal(c.minute(at('10:20')), 60);
  assert.equal(c.minute(at('11:00')), 80);
  assert.equal(c.wall(80), at('11:00'));
  assert.equal(c.wall(30), at('9:30'));
});

test('a late first tee is not the fault of the group', () => {
  const log = logbook();
  log.group('Ames', '7:00'); log.group('Boyd', '7:10');
  log.add({ at: at('7:12'), type: 'group.start', group: 'Ames' });
  const b = read(log, '7:16');
  assert.equal(b.byId.Boyd.state, 'booked');
  assert.ok(b.teeLate >= 9 && b.teeLate <= 13, `late ${b.teeLate}`);
  assert.ok(read(log, '9:00').byId.Ames.over <= 0, 'the clock starts when they tee off');
  log.add({ at: at('7:24'), type: 'group.start', group: 'Boyd' });
  assert.equal(Math.round(read(log, '7:30').teeLate), 14, 'after the last group its delay stays');
});

test('with a starter on duty, nobody is on the course until somebody says so', () => {
  const c = { ...course, assumeOnTime: false };
  const log = logbook();
  log.group('Ames', '7:00');
  assert.equal(read(log, '7:03', {}, c).byId.Ames.state, 'booked');
  assert.equal(read(log, '7:20', {}, c).byId.Ames.state, 'late');
  log.add({ at: at('7:21'), type: 'group.start', group: 'Ames' });
  assert.equal(read(log, '7:25', {}, c).byId.Ames.state, 'ok');
});

test('a tracker reading beats an older sighting, a newer sighting beats an old reading', () => {
  const log = logbook();
  log.group('Ames', '7:00');
  log.seen('Ames', '8:00', 4, 0.5);
  const live = { Ames: { at: at('8:20'), i: 5, part: 0.5 } };
  const b = read(log, '8:21', live);
  assert.equal(b.byId.Ames.trust, 'live');
  assert.ok(Math.abs(b.byId.Ames.pos - 5.57) < 0.1);
  log.seen('Ames', '8:40', 6, 0.9);
  assert.equal(read(log, '8:41', live).byId.Ames.trust, 'seen');
});

test('a vague report never raises an alarm by itself', () => {
  const log = logbook();
  log.group('Ames', '7:00'); log.group('Boyd', '7:10');
  log.seen('Ames', '8:25', 7); // time par has them near the start of 7 and "on 7" says no more
  assert.ok(Math.abs(read(log, '8:25').byId.Ames.over) < 3);
});

test('finished, left and no-show groups are out of the way', () => {
  const log = slowMorning();
  log.add({ at: at('9:30'), type: 'group.leave', group: 'Boyd' });
  const b = read(log, '9:31');
  assert.equal(b.byId.Boyd.state, 'left');
  assert.equal(b.byId.Boyd.hole, null);
  assert.ok(!b.calls.some(c => c.group === 'Boyd'));
  const log2 = logbook();
  log2.group('Ames', '7:00'); log2.group('Boyd', '7:10');
  log2.add({ at: at('7:05'), type: 'group.noshow', group: 'Ames' });
  assert.equal(read(log2, '7:15').byId.Ames.state, 'noshow');
  assert.equal(read(log2, '7:15').byId.Boyd.ahead, null);
});

test('when the whole field is slow, nobody gets the blame', () => {
  const names = Array.from({ length: 12 }, (_, k) => `G${k}`);
  const bookings = names.map((id, k) => ({ id, tee: at('7:00') + k * 12 * MINUTE, name: id, size: 4, mode: /** @type {const} */ ('cart'), route: 'ab', speed: k === 5 ? 1.45 : 1.12 }));
  const world = runWorld(course, bookings, { seed: 'wind', spread: 0.03 });
  const log = logbook();
  const now = at('9:50');
  for (const b of bookings) {
    log.add({ at: b.tee - MINUTE, type: 'group.add', group: b.id, tee: b.tee, name: b.id, size: 4, mode: 'cart', route: 'ab' });
    world[b.id].enter.forEach((t, i) => { if (t <= now) log.add(i ? { at: t, type: 'seen', group: b.id, i, part: 0, src: 'tracker' } : { at: t, type: 'group.start', group: b.id }); });
  }
  const b = readBoard(course, log.day(), {}, now);
  assert.ok(b.field > 1.05 && b.field < 1.2, `field ${b.field}`);
  assert.deepEqual(b.calls.filter(c => c.kind === 'slow').map(c => c.group), ['G5']);
});

test('on a day when carts stay on the paths, the clock allows for it', () => {
  const log = logbook();
  log.group('Ames', '7:00'); log.group('Boyd', '7:10', { mode: 'walk' });
  log.seen('Ames', '9:00', 9, 0.5); log.seen('Boyd', '9:10', 9, 0.5);
  const before = read(log, '9:11');
  log.add({ at: at('9:11'), type: 'paths', only: true });
  const after = read(log, '9:11');
  assert.ok(after.pathOnly);
  assert.ok(before.byId.Ames.over - after.byId.Ames.over > 6);
  assert.ok(Math.abs(before.byId.Boyd.over - after.byId.Boyd.over) < 0.1);
});

test('groups that will not beat the dark are named', () => {
  const c = makeCourse({ name: 'N', tz: 'UTC', pars: PARS, lines: PARS.map((_, i) => [[0, 51 + i / 1000], [0.003, 51 + i / 1000]]) });
  const sunset = /** @type {number} */ (sunsetOn('2026-06-10', 0, 51));
  assert.ok(Math.abs(sunset - at('20:15')) < 6 * MINUTE);
  const log = logbook();
  log.group('Early', '14:00'); log.group('Late', '17:30');
  assert.deepEqual(read(log, '18:00', {}, c).dark, ['Late']);
});

test('a shotgun start: everybody begins at once on their own hole', () => {
  const log = logbook();
  for (let k = 0; k < 18; k++) log.group(`T${k + 1}`, '9:00', { from: k });
  const b = read(log, '9:40');
  assert.equal(b.onCourse, 18);
  assert.equal(new Set(b.groups.map(v => v.hole)).size >= 13, true);
  assert.equal(b.calls.length, 0);
});

test('a full day of 60 groups is read in well under a tenth of a second', () => {
  const log = logbook();
  for (let k = 0; k < 60; k++) log.group(`G${k}`, `${7 + Math.floor(k / 6)}:${(k % 6) * 10 || '00'}`);
  for (let k = 0; k < 24; k++) for (let j = 1; j < 9; j++) log.add({ at: at('7:00') + (k * 10 + j * 15) * MINUTE, type: 'seen', group: `G${k}`, i: j, part: 0.2, src: 'marshal' });
  const day = log.day();
  readBoard(course, day, {}, at('12:00'));
  const t0 = performance.now();
  for (let k = 0; k < 5; k++) readBoard(course, day, {}, at('12:00'));
  assert.ok((performance.now() - t0) / 5 < 100);
});

test('nine holes played twice: who waits on the first tee for the second loop is waiting, not slow', () => {
  const nine = makeCourse({ name: 'Nine', tz: 'UTC', pars: PARS.slice(0, 9) });
  const turn = nine.holes.reduce((s, h) => s + h.mins, 0), back = Math.round(turn); // minutes until Ames is on the first tee again
  const log = logbook();
  log.group('Ames', '7:00', { route: 'aa' });
  log.add({ at: at('7:00'), type: 'group.start', group: 'Ames' });
  nine.holes.slice(0, 8).reduce((s, h, i) => { log.add({ at: at('7:00') + (s + h.mins) * MINUTE, type: 'seen', group: 'Ames', i: i + 1, part: 0, src: 'tracker' }); return s + h.mins; }, 0);
  // New groups every 8 minutes from two groups before Ames comes round, each of them 8 minutes late, and nobody notes that.
  for (let k = -2; k < 6; k++) {
    const tee = at('7:00') + (back + k * 8) * MINUTE;
    log.add({ at: at('6:00'), type: 'group.add', group: `N${k + 2}`, tee, name: `N${k + 2}`, size: 4, mode: 'cart', route: 'a' });
    if (k < 1) log.add({ at: tee + 8 * MINUTE, type: 'group.start', group: `N${k + 2}` });
  }
  for (let m = 1; m <= 20; m++) {
    const now = at('7:00') + (back + m) * MINUTE, events = inOrder(log.events.filter(e => e.at <= now));
    const v = readBoard(nine, foldDay(events), { Ames: { at: now, i: 9, part: 0, point: [0, 0] } }, now).byId.Ames;
    assert.notEqual(v.state, 'slow', `minute ${m}: own ${v.own}, waited ${v.held}`);
  }
});

test('a late start that nobody noted is not slow play', () => {
  const log = logbook();
  log.group('Ames', '8:10'); log.group('Boyd', '8:20'); log.group('Cole', '8:30');
  log.add({ at: at('8:36'), type: 'seen', group: 'Boyd', i: 0, part: 0.08, src: 'tracker' });
  const v = read(log, '8:37').byId.Boyd;
  assert.ok(v.own < 4, `own ${v.own}`);
  assert.equal(read(log, '8:37').calls.length, 0);
});

test('letting the carts off the paths does not change what was played before', () => {
  const log = logbook();
  log.group('Ames', '7:00');
  log.add({ at: at('6:50'), type: 'paths', only: true });
  log.seen('Ames', '9:20', 9, 0.5);
  const before = read(log, '9:29').byId.Ames.over;
  log.add({ at: at('9:30'), type: 'paths', only: false });
  const after = read(log, '9:31').byId.Ames.over;
  assert.ok(Math.abs(after - before) < 1.2, `${before} before, ${after} after`);
  // The carts have to go back onto the paths later: that is only for the holes from then on.
  log.add({ at: at('9:40'), type: 'paths', only: true });
  assert.ok(read(log, '9:41').pathOnly);
  assert.equal(log.day().paths.length, 2);
});

test('nobody runs out of time to catch up while play is stopped', () => {
  const log = slowMorning();
  log.add({ at: at('8:55'), type: 'call.visit', group: 'Boyd', outcome: 'talked' });
  assert.equal(read(log, '9:00').calls[0].stage, 'visited');
  log.add({ at: at('9:00'), type: 'hold.start', reason: 'Lightning' });
  assert.equal(read(log, '10:14').calls[0].stage, 'visited');
  log.add({ at: at('10:15'), type: 'hold.end' });
  assert.equal(read(log, '10:20').calls[0].stage, 'visited');
});

test('a slow group with open holes in front stays slow, wherever the unseen group ahead of it is', () => {
  const log = logbook();
  log.group('Abel', '7:00'); log.group('Bond', '7:10', { size: 1, mode: 'walk' }); log.group('Cole', '7:20'); log.group('Dunn', '7:30'); log.group('Eden', '7:40');
  log.seen('Cole', '8:10', 4, 0); log.seen('Cole', '8:30', 4, 0.9); log.seen('Cole', '8:45', 5, 0);
  for (const time of ['8:31', '8:46', '8:50', '8:55', '9:00']) assert.equal(read(log, time).byId.Cole.state, 'slow', time);
});
