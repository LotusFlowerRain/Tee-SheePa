// The report of a day, and the file for a spreadsheet. Simulated days are used
// where it matters who caused what, because there the truth is known.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCourse } from '../core/course.js';
import { toCsv } from '../core/csv.js';
import { foldDay, inOrder } from '../core/day.js';
import { dayReport, lines } from '../core/report.js';
import { MINUTE, atTime } from '../core/time.js';
import { noise, runWorld } from '../core/world.js';
import { DAY, at, course, logbook } from './helpers.js';

/** @typedef {import('../core/world.js').Booking} Booking */

const MIDNIGHT = atTime(DAY, 24 * 60, 'UTC');
const near = (/** @type {number|null|undefined} */ a, /** @type {number} */ b, /** @type {number} */ within, what = '') =>
  assert.ok(typeof a === 'number' && Math.abs(a - b) <= within, `${what} ${a} is not within ${within} of ${b}`);
const total = (/** @type {number[]} */ a) => a.reduce((s, x) => s + x, 0);

/**
 * A simulated day with 20 groups, played to the end and written down.
 * @param {{slow?: number, interval?: number, seed?: string, seen?: 'every hole'|'turn', nudges?: import('../core/world.js').Nudge[], visits?: {group: string, at: number}[]}} o
 */
function simulate({ slow, interval = 10, seed = 'a', seen = 'every hole', nudges, visits = [] }) {
  /** @type {Booking[]} */
  const bookings = Array.from({ length: 20 }, (_, k) => ({
    id: `g${String(k).padStart(2, '0')}`, tee: at('7:00') + k * interval * MINUTE, name: `Group ${k}`, size: 4, mode: 'cart', route: 'ab',
    speed: 0.92 + 0.06 * noise(seed, 'speed', k), ...(k === slow ? { slowdown: { from: 1, speed: 1.35 } } : {}),
  }));
  const truth = runWorld(course, bookings, { seed, nudges });
  const book = logbook();
  for (const b of bookings) {
    const { enter } = truth[b.id];
    book.add({ at: b.tee - 600 * MINUTE, type: 'group.add', group: b.id, tee: b.tee, name: b.name, size: b.size, mode: b.mode, route: b.route });
    book.add({ at: enter[0], type: 'group.start', group: b.id });
    enter.slice(1, -1).forEach((t, k) => {
      if (seen === 'every hole' || k === 8) book.add({ at: t, type: 'seen', group: b.id, i: k + 1, part: 0, src: 'tracker' });
    });
    book.add({ at: enter[18], type: 'group.finish', group: b.id });
  }
  for (const v of visits) book.add({ at: v.at, type: 'call.visit', group: v.group, outcome: 'talked' });
  const log = (/** @type {number} */ now) => foldDay(inOrder(book.events).filter(e => e.at <= now));
  const waited = total(Object.values(truth).flatMap(t => t.waits.map(w => (w.to - w.from) / MINUTE)));
  return { truth, waited, log, report: dayReport(course, log(MIDNIGHT), MIDNIGHT) };
}

test('a day without groups gives an empty report', () => {
  const r = dayReport(course, foldDay([]), MIDNIGHT);
  assert.equal(r.counts.booked, 0);
  assert.equal(r.rounds.average, null);
  assert.equal(r.starts.onTime, null);
  assert.equal(r.trust, null);
  assert.deepEqual([r.holes, r.visits, r.advice, r.causes.groups], [[], [], [], []]);
  assert.deepEqual(lines(course, foldDay([]), MIDNIGHT), []);
});

test('groups are counted by what became of them', () => {
  const book = logbook();
  book.group('done', '7:00');
  book.group('gone', '7:10', { size: 2 });
  book.group('missing', '7:20');
  book.group('out', '9:00', { size: 3 });
  book.group('later', '14:00');
  book.add({ at: at('11:00'), type: 'group.finish', group: 'done' });
  book.add({ at: at('9:00'), type: 'group.leave', group: 'gone' });
  book.add({ at: at('7:30'), type: 'group.noshow', group: 'missing' });
  assert.deepEqual(dayReport(course, book.day(), at('11:30')).counts, {
    booked: 5, played: 3, players: 9, noShows: 1, leftEarly: 1, stillOut: 1, notStarted: 1,
  });
});

test('a day with nothing but the tee sheet claims nothing about holes, waiting or starts', () => {
  const book = logbook();
  for (let k = 0; k < 12; k++) book.group(`g${k}`, `7:${String(k * 5).padStart(2, '0')}`);
  const r = dayReport(course, book.day(), MIDNIGHT);
  assert.deepEqual([r.holes, r.causes.waited, r.trust, r.rounds.counted, r.starts.recorded], [[], 0, 0, 0, 0]);
  assert.deepEqual(r.advice, [{ kind: 'interval', hole: 2, gap: 8.5, needs: 10, planned: 5 }, { kind: 'records', share: 0 }]);
});

test('only starts that somebody recorded are judged', () => {
  const book = logbook();
  book.group('a', '7:00');
  book.group('b', '7:10');
  book.group('c', '7:20');
  book.group('d', '7:30');
  book.group('silent', '7:40');
  for (const [id, time] of [['a', '7:01'], ['b', '7:12'], ['c', '7:25'], ['d', '7:42']]) book.add({ at: at(time), type: 'group.start', group: id });
  const { starts } = dayReport(course, book.day(), MIDNIGHT);
  assert.equal(starts.recorded, 4);
  assert.equal(starts.onTime, 0.75);
  assert.equal(starts.late, 5);
  assert.equal(starts.planned, 10);
  assert.equal(starts.real, 13);
  assert.deepEqual(starts.groups[4], { id: 'silent', tee: at('7:40'), start: null, late: null });
});

test('an empty slot or an unrecorded start does not stretch the real interval', () => {
  const book = logbook();
  ['7:00', '7:10', '7:20', '8:20', '8:30', '8:40', '8:50'].forEach((tee, k) => {
    book.group(`g${k}`, tee);
    if (k !== 5) book.add({ at: at(tee), type: 'group.start', group: `g${k}` });
  });
  assert.equal(dayReport(course, book.day(), MIDNIGHT).starts.real, 10);
});

test('a round without a recorded finish is marked and stays out of the averages', () => {
  const book = logbook();
  for (const [id, tee] of [['seen', '7:00'], ['paper', '7:10'], ['left', '7:20']]) {
    book.group(id, tee);
    book.add({ at: at(tee), type: 'group.start', group: id });
  }
  book.seen('seen', '9:10', 10, 0);
  book.add({ at: at('11:20'), type: 'group.finish', group: 'seen' });
  book.add({ at: at('9:00'), type: 'group.leave', group: 'left' });
  const { rounds } = dayReport(course, book.day(), MIDNIGHT);
  const [seen, paper, left] = rounds.groups;
  assert.equal(rounds.counted, 1);
  near(rounds.average, 260, 0.01);
  near(rounds.median, 260, 0.01);
  near(rounds.first, 260, 0.01);
  near(seen.turn, at('9:10'), 1000);
  assert.deepEqual(seen.observed, { start: true, turn: true, finish: true });
  assert.deepEqual(paper.observed, { start: true, turn: false, finish: false });
  assert.equal(left.finish, null);
  assert.equal(left.minutes, null);
});

test('the first round is unknown when the first group was not followed, not the round of the second', () => {
  const book = logbook();
  book.group('a', '7:00');
  book.group('b', '7:10');
  book.add({ at: at('11:20'), type: 'group.finish', group: 'b' });
  assert.equal(dayReport(course, book.day(), MIDNIGHT).rounds.first, null);
});

test('a stop for lightning counts against nobody', () => {
  const book = logbook();
  book.group('a', '7:00');
  book.group('b', '9:40');
  book.add({ at: at('7:00'), type: 'group.start', group: 'a' });
  book.add({ at: at('9:30'), type: 'hold.start', reason: 'lightning' });
  book.add({ at: at('10:30'), type: 'hold.end' });
  book.add({ at: at('10:32'), type: 'group.start', group: 'b' });
  book.add({ at: at('12:00'), type: 'group.finish', group: 'a' });
  const { rounds, starts } = dayReport(course, book.day(), MIDNIGHT);
  near(rounds.groups[0].minutes, 240, 0.01);
  assert.equal(rounds.groups[0].stopped, 60);
  assert.equal(rounds.onGoal, 1);
  near(starts.groups[1].late, 2, 0.01);
});

test('nine holes in three hours is a long round, eighteen in under five is not', () => {
  const nine = makeCourse({ name: 'Nine', tz: 'UTC', pars: [4, 4, 3, 5, 4, 4, 3, 4, 5] });
  const book = logbook();
  book.group('short', '7:00', { route: 'a' });
  book.group('twice', '7:30', { route: 'aa' });
  book.add({ at: at('10:00'), type: 'group.finish', group: 'short' });
  book.add({ at: at('12:20'), type: 'group.finish', group: 'twice' });
  const { rounds } = dayReport(nine, book.day(), MIDNIGHT);
  assert.equal(rounds.long, 0.5);
  assert.equal(rounds.groups[0].turn, null);
  assert.ok(rounds.groups[1].turn);
});

test('minutes per hole agree with the simulated day, and always split into own and held', () => {
  const { truth, report } = simulate({ slow: 6 });
  assert.equal(report.holes.length, 18);
  for (const h of report.holes) {
    const real = Object.values(truth).map(t => (t.enter[h.hole + 1] - t.enter[h.hole]) / MINUTE);
    near(h.mins, total(real) / real.length, 0.01, `hole ${h.hole + 1}`);
    near(h.own + h.held, h.over, 0.001);
    near(h.par + h.over, h.mins, 0.001);
    assert.ok(h.lost >= h.over * h.groups - 0.001);
  }
  for (const r of report.rounds.groups) near(r.own + r.held, r.over, 0.001);
  assert.equal(report.trust, 1);
});

test('the slow group is named as the cause, not the groups stuck behind it', () => {
  for (let k = 0; k < 12; k++) {
    const slow = 3 + k % 9;
    const seen = k % 2 ? 'every hole' : 'turn';
    const { causes } = simulate({ slow, seed: `cause${k}`, seen }).report;
    const [first, second] = causes.groups;
    assert.equal(first.id, `g${String(slow).padStart(2, '0')}`, `day ${k}, seen at ${seen}`);
    assert.ok(first.caused > 4 * second.caused, `day ${k}: ${first.caused} against ${second.caused}`);
    assert.ok(first.groups >= 5);
  }
});

test('every minute of waiting is counted once', () => {
  for (const slow of [undefined, 5]) for (const interval of [7, 10]) {
    const { causes, rounds } = simulate({ slow, interval }).report;
    near(total(causes.groups.map(c => c.caused)) + causes.nobody, causes.waited, 0.001);
    near(total(rounds.groups.map(r => r.held)), causes.waited, 0.001);
  }
});

test('the minutes a slow group caused are close to what the day would have saved without it', () => {
  let said = 0, saved = 0;
  for (let k = 0; k < 10; k++) {
    const seed = `save${k}`;
    const day = simulate({ slow: 5, seed });
    said += day.report.causes.groups[0].caused;
    saved += day.waited - simulate({ seed }).waited;
  }
  // The report only counts waiting that put a group behind the goal, so it says a little less than the truth.
  assert.ok(said > 0.6 * saved && said < 1.1 * saved, `${said.toFixed(0)} said, ${saved.toFixed(0)} saved`);
});

test('a visit is judged by how far behind they are half an hour to an hour later', () => {
  const slow = 'g05', when = at('9:20');
  const visits = [{ group: slow, at: when }];
  const helped = simulate({ slow: 5, visits, nudges: [{ group: slow, at: when, speed: 0.85 }] }).report.visits;
  const ignored = simulate({ slow: 5, visits }).report.visits;
  assert.equal(helped.length, 1);
  assert.equal(helped[0].group, slow);
  assert.equal(helped[0].outcome, 'talked');
  assert.ok(Number(helped[0].hole) >= 4 && Number(helped[0].hole) <= 7);
  for (const [v] of [helped, ignored]) assert.ok(v.later && v.later.minutes >= 30 && v.later.minutes <= 60);
  assert.ok(Number(helped[0].later?.over) < Number(helped[0].over));
  assert.ok(Number(ignored[0].later?.over) > Number(ignored[0].over) + 5);
});

test('a visit is listed without a result when nobody saw the group again, or it was not out', () => {
  const book = logbook();
  book.group('a', '7:00');
  book.group('b', '12:00');
  book.seen('a', '8:00', 4, 0.5);
  book.add({ at: at('8:05'), type: 'call.visit', group: 'a', outcome: 'missed' });
  book.add({ at: at('8:10'), type: 'call.visit', group: 'b', outcome: 'talked' });
  book.add({ at: at('8:15'), type: 'call.sent', group: 'a' });
  const { visits } = dayReport(course, book.day(), at('9:30'));
  assert.deepEqual(visits.map(v => [v.group, v.outcome, v.later]), [['a', 'missed', null], ['b', 'talked', null]]);
  assert.equal(visits[0].hole, 3);
  assert.equal(visits[1].hole, null);
  assert.equal(visits[1].over, null);
});

test('tee times that are too close are named, with the hole that needs more', () => {
  const tight = simulate({ interval: 8 }).report.advice.find(a => a.kind === 'interval');
  assert.deepEqual(tight, { kind: 'interval', hole: 2, gap: 8.5, needs: 10, planned: 8 });
  assert.equal(simulate({ interval: 10 }).report.advice.some(a => a.kind === 'interval'), false);
});

test('starts that slip are named, and starts on time are not', () => {
  const kinds = (/** @type {number} */ slip) => {
    const book = logbook();
    for (let k = 0; k < 10; k++) {
      book.add({ at: at('6:00'), type: 'group.add', group: `g${k}`, tee: at('7:00') + k * 10 * MINUTE, name: '', size: 4, mode: 'cart', route: 'ab' });
      book.add({ at: at('7:00') + k * (10 + slip) * MINUTE, type: 'group.start', group: `g${k}` });
    }
    return dayReport(course, book.day(), at('10:00')).advice.find(a => a.kind === 'starts');
  };
  assert.deepEqual(kinds(2), { kind: 'starts', late: 9 });
  assert.equal(kinds(0.3), undefined);
});

test('the worst hole is only named when enough was seen', () => {
  const seen = simulate({ slow: 5 }).report;
  const hole = seen.advice.find(a => a.kind === 'hole');
  assert.ok(hole && hole.kind === 'hole');
  assert.equal(hole.minutes, Math.max(...seen.holes.map(h => h.lost)));
  assert.ok(hole.held > 0 && hole.held <= hole.minutes);
  assert.equal(seen.advice.some(a => a.kind === 'records'), false);

  const { advice, trust } = simulate({ slow: 5, seen: 'turn' }).report;
  near(trust, 3 / 18, 0.001);
  assert.deepEqual(advice.filter(a => a.kind === 'hole' || a.kind === 'records'), [{ kind: 'records', share: trust }]);
});

test('a finished group is a line from the first tee to the eighteenth green', () => {
  const { log, truth } = simulate({});
  const line = lines(course, log(MIDNIGHT), MIDNIGHT).find(l => l.id === 'g03');
  assert.equal(line?.state, 'finished');
  assert.deepEqual(line?.points.map(p => p.hole), Array.from({ length: 19 }, (_, i) => i));
  line?.points.forEach((p, i) => near(p.t, truth.g03.enter[i], 1000));
  assert.ok(line?.points.every(p => p.known));
});

test('the line of a group on the course ends where they are now', () => {
  const book = logbook();
  book.group('a', '7:00');
  book.group('b', '12:00');
  book.seen('a', '8:00', 4, 0.5);
  const all = lines(course, book.day(), at('8:00'));
  assert.equal(all.length, 1);
  const points = all[0].points;
  assert.deepEqual(points.slice(0, 4).map(p => [p.hole, p.known]), [[0, false], [1, true], [2, true], [3, true]]);
  assert.equal(points[4].t, at('8:00'));
  near(points[4].hole, 3.5, 0.01);
});

test('a group that starts on the tenth is drawn on the holes it plays', () => {
  const book = logbook();
  book.group('a', '7:00', { from: 9 });
  book.add({ at: at('11:00'), type: 'group.finish', group: 'a' });
  const [{ points }] = lines(course, book.day(), MIDNIGHT);
  assert.deepEqual(points.map(p => p.hole), [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(points[9].t, points[10].t);
});

test('lines follow the chosen route on a course with several nines', () => {
  const pars = [4, 4, 3, 5, 4, 4, 3, 4, 5];
  const three = makeCourse({ name: 'Three', tz: 'UTC', pars: [...pars, ...pars, ...pars], loops: ['Red', 'White', 'Blue'] });
  const book = logbook();
  book.group('bc', '7:00', { route: 'bc' });
  book.add({ at: at('11:00'), type: 'group.finish', group: 'bc' });
  const ends = (/** @type {string|undefined} */ route) => lines(three, book.day(), MIDNIGHT, route)[0].points.filter((_, i, all) => i === 0 || i === all.length - 1).map(p => p.hole);
  assert.deepEqual(ends(undefined), [9, 18]); // only the white nine is on the main route
  assert.deepEqual(ends('bc'), [0, 18]);

  const nine = makeCourse({ name: 'Nine', tz: 'UTC', pars });
  const twice = logbook();
  twice.group('a', '7:00', { route: 'aa' });
  twice.add({ at: at('11:00'), type: 'group.finish', group: 'a' });
  assert.equal(lines(nine, twice.day(), MIDNIGHT, 'aa')[0].points.at(-1)?.hole, 18);
  assert.deepEqual(lines(nine, twice.day(), MIDNIGHT)[0].points.slice(8, 12).map(p => p.hole), [8, 9, 0, 1]);
});

test('a table opens in a spreadsheet with its accents, commas and quotes', () => {
  assert.equal(toCsv([['Name', 'Minutes'], ['Pérez, José', 251.5], ['The "A" team', null], ['two\nlines', -3]]),
    '\uFEFFName,Minutes\r\n"Pérez, José",251.5\r\n"The ""A"" team",\r\n"two\nlines",-3\r\n');
  assert.equal(toCsv([]), '\uFEFF');
  assert.equal(toCsv([[NaN, Infinity, 0, '']]), '\uFEFF,,0,\r\n');
});

test('a name that is a formula stays a text', () => {
  const [row] = toCsv([['=1+1', '+1', '-1', '@SUM(A1)', '\tx', '\r=1', '=HYPERLINK("a","b")', -1, 'a=b']]).slice(1).split('\r\n');
  assert.equal(row, `'=1+1,'+1,'-1,'@SUM(A1),'\tx,"'\r=1","'=HYPERLINK(""a"",""b"")",-1,a=b`);
});
