// What the shop types while the radio is still talking.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCourse } from '../core/course.js';
import { readBoard } from '../core/pace.js';
import { readCall } from '../core/radio.js';
import { PARS, at, course, logbook } from './helpers.js';

/** A morning with groups at 8:00 to 9:20. @param {(log: ReturnType<typeof logbook>) => void} [more] */
function morning(more) {
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams / Baker', carts: '7' });
  log.group('g2', '8:10', { name: 'Davis Corp', carts: '12, 14' });
  log.group('g3', '8:20', { name: 'Müller +3', carts: 'C21' });
  log.group('g4', '8:30', { name: "O'Brien", carts: '', mode: 'walk' });
  log.group('g5', '14:00', { name: 'Zimmer', carts: '30' });
  more?.(log);
  return log;
}
/** Who, what, step and part in one line, or the problem. @param {string} text @param {string} [now] @param {ReturnType<typeof logbook>} [log] @param {import('../core/types.d.ts').Course} [c] */
function hear(text, now = '9:40', log = morning(), c = course) {
  const r = readCall(text, readBoard(c, log.day(), {}, at(now)), c);
  return 'problem' in r ? `${r.problem} [${r.groups.map(v => v.id).join(' ')}]` : [r.group.id, r.what, r.i, r.part].join(' ').trim();
}

test('the short ways to say where a group is', () => {
  /** @type {[string, string][]} */
  const calls = [
    ['14 7', 'g2 seen 6 '], ['cart 14 hole 7', 'g2 seen 6 '], ['14 on 7 green', 'g2 seen 6 0.9'], ['14 7 tee', 'g2 seen 6 0.05'], ['c14 7f', 'g2 seen 6 0.5'],
    ['8:30 on 7', 'g4 seen 6 '], ['8:30a 7 green', 'g4 seen 6 0.9'], ['davis 7', 'g2 seen 6 '], ['davis corp at the turn', 'g2 seen 9 0'],
    ['14, 7', 'g2 seen 6 '], ['#14 is on the 7th green', 'g2 seen 6 0.9'], ['12 on green 7', 'g2 seen 6 0.9'], ['14 7 fwy', 'g2 seen 6 0.5'], ['014 07', 'g2 seen 6 '],
    ['21 7', 'g3 seen 6 '], ['8.30 7', 'g4 seen 6 '], ['830 7', 'g4 seen 6 '], ['8:30 am at 7 tee box', 'g4 seen 6 0.05'], ['DAVIS 7 GREEN', 'g2 seen 6 0.9'],
  ];
  for (const [text, answer] of calls) assert.equal(hear(text), answer.trim(), text);
});

test('names are found by the start of a word, without accents and capitals', () => {
  for (const [text, id] of [['muller 7', 'g3'], ['MÜLL 7', 'g3'], ['baker 7', 'g1'], ['corp 7', 'g2'], ["o'brien 7", 'g4'], ['obr 7', 'g4']]) assert.equal(hear(text), `${id} seen 6`, text);
  assert.match(hear('avis 7'), /No group today has the name "avis"/);
});

test('what a group did', () => {
  for (const text of ['14 off', '14 teed off', "14 tee'd off", 'cart 14 is off']) assert.equal(hear(text, '8:12'), 'g2 start', text);
  for (const text of ['14 in', '14 finished', '14 is in', 'davis in', '8:10 done']) assert.equal(hear(text), 'g2 finish', text);
  for (const text of ['14 left', 'davis corp have left']) assert.equal(hear(text), 'g2 leave', text);
});

test('the number of a team is a whole number, and "group 3" is a name before it is a cart', () => {
  const log = logbook();
  for (let k = 1; k <= 12; k++) log.group(`t${k}`, '8:00', { name: `Team ${k}`, from: k - 1 });
  assert.equal(hear('team 1 3', '8:20', log), 't1 seen 2');
  assert.equal(hear('team 12 14', '8:20', log), 't12 seen 2');
  const outing = morning(l => { l.group('g6', '8:40', { name: 'Group 7' }); });
  assert.equal(hear('group 7 on 5', '9:40', outing), 'g6 seen 4');
  assert.equal(hear('group 7 on 5'), 'g1 seen 4');
});

test('two groups that fit are never decided by a guess', () => {
  const log = morning(l => { l.group('g6', '8:40', { name: 'Davison', carts: '14' }); });
  assert.equal(hear('14 7', '9:40', log), '2 groups fit cart 14. Which one is it? [g2 g6]');
  assert.equal(hear('davis 7', '9:40', log), '2 groups fit the name "davis". Which one is it? [g2 g6]');
  assert.equal(hear('davison 7', '9:40', log), 'g6 seen 6');
  const sides = morning(l => { l.group('g6', '8:30', { name: 'Evans', route: 'ba' }); });
  assert.match(hear('8:30 7', '9:40', sides), /2 groups fit the tee time 8:30.*g4 g6/);
});

test('only one of the groups plays that hole, so it is that one', () => {
  const log = morning(l => { l.group('g6', '8:30', { name: 'Evans', route: 'b' }); });
  assert.equal(hear('8:30 7', '9:40', log), 'g4 seen 6');
  assert.equal(hear('8:30 at the turn', '9:40', log), 'g4 seen 9 0');
  assert.equal(hear('evans 7', '9:40', log), 'The name "evans": this group does not play hole 7. [g6]');
  assert.equal(hear('evans at the turn', '9:40', log), 'The name "evans": this group does not play a second nine. [g6]');
});

test('a cart that goes out twice belongs to the group that is out', () => {
  const log = morning(l => { l.group('g6', '12:50', { name: 'Evans', carts: '14' }); });
  assert.equal(hear('14 7', '10:00', log), 'g2 seen 6');
  log.add({ at: at('12:20'), type: 'group.finish', group: 'g2' });
  assert.equal(hear('14 off', '12:51', log), 'g6 start');
  assert.equal(hear('14 7', '14:00', log), 'g6 seen 6');
});

test('a group that is about to start can go early, but only to its first hole', () => {
  assert.equal(hear('zimmer off', '13:50'), 'g5 start');
  assert.equal(hear('2:00 1 tee', '13:50'), 'g5 seen 0 0.05');
  assert.match(hear('zimmer 7', '13:50'), /has not started yet/);
  assert.match(hear('zimmer 1', '9:40'), /has not started yet. \[\]/);
});

test('groups that are no longer out are named with the reason', () => {
  const log = morning(l => {
    l.add({ at: at('9:00'), type: 'group.leave', group: 'g1' });
    l.add({ at: at('9:00'), type: 'group.noshow', group: 'g3' });
    l.add({ at: at('8:11'), type: 'group.start', group: 'g2' });
  });
  assert.equal(hear('7 7', '9:40', log), 'Cart 7: this group has left the course. []');
  assert.match(hear('21 7', '9:40', log), /marked as a no show/);
  assert.match(hear('14 off', '9:40', log), /already teed off/);
});

test('a group that only the clock calls finished can still be seen and called in', () => {
  assert.equal(hear('14 18 green', '12:50'), 'g2 seen 17 0.9');
  assert.equal(hear('14 in', '12:50'), 'g2 finish');
});

test('a hole that is played twice is the one nearest to where they should be', () => {
  const nine = makeCourse({ name: 'Nine', tz: 'UTC', pars: PARS.slice(0, 9) });
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams', route: 'aa' });
  assert.equal(hear('adams 3', '8:30', log, nine), 'g1 seen 2');
  assert.equal(hear('adams 3', '10:40', log, nine), 'g1 seen 11');
  assert.equal(hear('adams at the turn', '10:00', log, nine), 'g1 seen 9 0');
});

test('a shotgun group is found on its own path', () => {
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams', from: 4 });
  assert.equal(hear('adams 5', '8:05', log), 'g1 seen 0');
  assert.equal(hear('adams 4', '11:50', log), 'g1 seen 17');
  assert.equal(hear('adams at the turn', '9:05', log), 'g1 seen 5 0');
});

test('holes on a course with named nines can be said with and without the letter', () => {
  const three = makeCourse({ name: 'Three', tz: 'UTC', pars: [...PARS, ...PARS.slice(0, 9)], loops: ['Red', 'Blue', 'White'] });
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams', carts: '5' });
  assert.equal(hear('5 b7', '10:50', log, three), 'g1 seen 15');
  assert.equal(hear('5 7', '9:20', log, three), 'g1 seen 6');
  assert.match(hear('5 w7', '9:20', log, three), /does not play hole W7/);
});

test('a player called Green is not a place', () => {
  const log = logbook();
  log.group('g1', '8:00', { name: 'Green' });
  assert.equal(hear('green 3', '8:30', log), 'g1 seen 2');
  assert.equal(hear('green 3 green', '8:30', log), 'g1 seen 2 0.9');
});

test('half a call gets a hint and nothing is written down', () => {
  for (const text of ['', '  ', '14', 'davis', '8:30', '7 green', '?', 'off', 'at the turn']) assert.match(hear(text), /for example "14 7 green"\. \[\]/, text);
  assert.equal(hear('99 7'), 'No group today has cart 99. []');
  assert.equal(hear('14 19'), 'There is no hole 19 on this course. []');
  assert.equal(hear('14 0'), 'There is no hole 0 on this course. []');
});

test('Spanish and Chinese calls, and English ones at the same time', () => {
  const say = (/** @type {string} */ lang, /** @type {string} */ text, now = '9:40') => {
    const r = readCall(text, readBoard(course, morning().day(), {}, at(now)), course, lang);
    return 'problem' in r ? r.problem : [r.group.id, r.what, r.i, r.part].join(' ').trim();
  };
  const seven = 'g2 seen 6', green = 'g2 seen 6 0.9';
  for (const [text, answer] of [
    ['14 7', seven], ['14 en 7', seven], ['14 en el 7', seven], ['14 hoyo 7', seven], ['carro 14 en el hoyo 7', seven], ['carrito 14 al 7', seven], ['14 en el green del 7', green], ['14 7 green', green],
    ['14 en la calle del 7', 'g2 seen 6 0.5'], ['14 en el tee del 7', 'g2 seen 6 0.05'], ['14 7 calle', 'g2 seen 6 0.5'], ['davis en el 7', seven], ['8:30 en el 7', 'g4 seen 6'], ['14 en la vuelta', 'g2 seen 9 0'],
    ['14 terminó', 'g2 finish'], ['14 terminaron', 'g2 finish'], ['14 se fue', 'g2 leave'], ['14 on 7 green', green],
    ['la 14 en el 7', seven], ['el 14 está en el green del 7', green], ['los Davis están en el 7', seven],
  ]) assert.equal(say('es', text), answer, text);
  assert.equal(say('es', '14 salió', '8:12'), 'g2 start');
  for (const [text, answer] of [
    ['14 7', seven], ['14在7', seven], ['14号车在7号洞', seven], ['14号车7号洞果岭', green], ['14 在第7洞果岭', green], ['14号车在7号洞球道', 'g2 seen 6 0.5'], ['14号车在7号洞发球台', 'g2 seen 6 0.05'], ['14 7果岭', green],
    ['14号车打完了', 'g2 finish'], ['14号车离开', 'g2 leave'], ['第14号车在第7洞果岭', green], ['Davis 在 7 号洞', seven], ['8:30在7号洞', 'g4 seen 6'], ['14 on 7 green', green],
  ]) assert.equal(say('zh', text), answer, text);
  assert.equal(say('zh', '14号车出发', '8:12'), 'g2 start');
  // A name of a person is not a word: "al" is only Spanish in Spanish.
  assert.match(say('en', 'al 7'), /No group today has the name "al"/);
});
