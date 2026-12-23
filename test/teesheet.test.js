// Tee sheets as people paste them. All names and numbers are invented.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCourse, pathOf } from '../core/course.js';
import { checkEvent, foldDay } from '../core/day.js';
import { MINUTE, minuteOfDay } from '../core/time.js';
import { compareSheet, readSheet, teeTimes, toEvents } from '../core/teesheet.js';
import { DAY, PARS, at, course, logbook } from './helpers.js';

/** @param {string} hm */
const min = hm => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
/** The groups in short: "6:10 One (4)". @param {string} text */
const brief = text => readSheet(text).groups.map(g =>
  `${Math.floor(g.minute / 60)}:${String(g.minute % 60).padStart(2, '0')} ${g.hole === null ? '' : `#${g.hole}${'ABCDEF'[g.order]} `}${g.name} (${g.size})`);
/** @param {Partial<import('../core/teesheet.js').SheetGroup>} g @returns {import('../core/teesheet.js').SheetGroup} */
const group = g => ({ minute: min('8:00'), hole: null, order: 0, name: 'Adams', size: 4, carts: '', mode: null, holes: null, note: '', ...g });

test('sample A: cells copied from Excel, with titles, blank rows and a blocked time', () => {
  const s = readSheet([
    'Course Name : Demo GC - Main 18\t\t\t\t\t\t\t', 'Date : 06/13/2026\t\t\t\t\t\t\t', 'Generated at : 06/13/2026 06:02 AM\t\t\t\t\t\t\t', 'NORTH\t\t\t\t\t\t\t',
    'Time\t#\tGolfer\tGolfer\tGolfer\tGolfer\tCart\tNotes', '\t\t\t\t\t\t\t',
    '6:00 AM\t\tNo Tee Time Blocks Before Sunrise\t\t\t\t\t', '\t\t\t\t\t\t\t',
    '6:10 AM\t4\tPAT ONE\tRack Rate 18\tRack Rate 18\tRack Rate 18\t12, 14\t', '\t\t\t\t\t\t\t',
    '6:20 AM\t\t\t\t\t\t\t', '\t\t\t\t\t\t\t', '6:30 AM\t2\tLEE TWO\tANN THREE\t\t\t7\tjoins at turn',
  ].join('\r\n'));
  assert.equal(s.date, '2026-06-13');
  assert.equal(s.course, 'Demo GC - Main 18, NORTH');
  assert.deepEqual([s.blocked, s.open, s.questions], [1, 1, []]);
  assert.deepEqual(s.groups, [
    { minute: 370, hole: null, order: 0, name: 'One', size: 4, carts: '12, 14', mode: 'cart', holes: null, note: '' },
    { minute: 390, hole: null, order: 0, name: 'Two / Three', size: 2, carts: '7', mode: 'cart', holes: null, note: 'joins at turn' },
  ]);
  assert.deepEqual(s.skipped.map(x => [x.line, x.why]), [[3, 'This line only says when the sheet was printed.']]);
});

test('sample B: one row per player, not in order, with a phone number that is left out', () => {
  const s = readSheet(`CourseName,TeeDate,TeeTime,Last Name,First Name,Number of Holes,Golf Cart Assigned,Cell Phone
Main 18,6/13/2026,10:50,Four,Kim,18,21,555-0100
Main 18,6/13/2026,07:30,Five,Sam,18,3,555-0101
Main 18,6/13/2026,10:50,Six,Jo,18,21,555-0102
Main 18,6/13/2026,07:30,Seven,Max,9,3,555-0103`);
  assert.deepEqual(s.groups, [
    { minute: 450, hole: null, order: 0, name: 'Five / Seven', size: 2, carts: '3', mode: 'cart', holes: 18, note: '1 plays 9 holes' },
    { minute: 650, hole: null, order: 0, name: 'Four / Six', size: 2, carts: '21', mode: 'cart', holes: 18, note: '' },
  ]);
  assert.deepEqual([s.date, s.course, s.dropped, s.questions, s.skipped], ['2026-06-13', 'Main 18', ['Cell Phone'], [], []]);
  assert.doesNotMatch(JSON.stringify(s), /555/);
});

test('sample C: one block per group in a shotgun', () => {
  const s = readSheet('Saturday Event\t\t\t\nTeam 1\tTee\tHole 1A\tIndex\nMens\tOne, Pat\t\t8.2\nMens\tTwo, Lee\t\t14.0\n\nTeam 2\t\tHole 1B\t\nMens\tThree, Ann\t\t20.1');
  assert.deepEqual(s.groups.map(g => [g.hole, g.order, g.name, g.size]), [[1, 0, 'One / Two', 2], [1, 1, 'Three', 1]]);
  assert.deepEqual(s.dropped, ['Index']);
  assert.match(s.questions.join(), /when they start/);
  assert.deepEqual(s.skipped.map(x => x.line), [1]);
});

test('sample D: an alphabetical list is put in order of time', () => {
  assert.deepEqual(brief('Last Name,First Name,Tee Time\nAdams,A,1:03 PM\nBaker,B,12:09 PM\nClark,C,1:03 PM\nDavis,D,12:09 PM'),
    ['12:09 Baker / Davis (2)', '13:03 Adams / Clark (2)']);
});

test('sample E: text out of a PDF has no columns', () => {
  const s = readSheet('Tee Sheet  May 9, 2026\n7:00am  Adams, A (18)  Baker, B (18)  Clark, C (18)\n7:08am  Davis, D (9)  Evans, E (9)\n7:16am\n7:24am  MAINTENANCE');
  assert.deepEqual(s.groups.map(g => [g.minute, g.name, g.size, g.holes]), [[420, 'Adams', 3, 18], [428, 'Davis / Evans', 2, 9]]);
  assert.deepEqual([s.open, s.blocked, s.date, s.skipped, s.questions], [1, 1, '2026-05-09', [], []]);
});

test('sample F: 1:00 after 12:08 is in the afternoon', () => {
  const s = readSheet('11:44 4\n11:52 3\n12:00 4\n12:08 4\n1:00 2\n1:08 4');
  assert.deepEqual(s.groups.map(g => [g.minute, g.size]), [[704, 4], [712, 3], [720, 4], [728, 4], [780, 2], [788, 4]]);
  assert.deepEqual(s.questions, []);
});

test('sample G: a shotgun list, and the list of teams a charity sends', () => {
  const s = readSheet('1A\tAdams / Baker / Clark / Davis\n1B\tEvans / Ford\n2A\tGreen / Hill / Irwin');
  assert.deepEqual(s.groups.map(g => [g.hole, g.order, g.name, g.size]), [[1, 0, 'Adams', 4], [1, 1, 'Evans / Ford', 2], [2, 0, 'Green', 3]]);
  assert.equal(s.questions.length, 1);

  const teams = readSheet('Hole #1\n1 A Adams #1\n1 B Adams #2\nHole #2\n2 A Blue Team\n2 B');
  assert.deepEqual(teams.groups.map(g => [g.hole, g.order, g.name, g.size]), [[1, 0, 'Adams #1', 4], [1, 1, 'Adams #2', 4], [2, 0, 'Blue Team', 4]]);
  assert.equal(teams.open, 1);
  assert.match(teams.questions.join(), /how many play in 3 groups/);
});

test('an outing with headings but no times keeps the names of its teams', () => {
  const s = readSheet('Shotgun start 1:00\nStarting Hole\tTeam\tCart #\n1A\tAcme Corp\t12\n1B\tBlue Birds\t13\n2\tJohn Smith\t14');
  assert.deepEqual(s.groups.map(g => [g.minute, g.hole, g.order, g.name, g.carts]), [[780, 1, 0, 'Acme Corp', '12'], [780, 1, 1, 'Blue Birds', '13'], [780, 2, 0, 'John Smith', '14']]);
  assert.equal(s.questions.length, 1);
});

test('sample H: two columns of times are noticed and asked about', () => {
  const s = readSheet('Time\tGolfer\tGolfer\tTime\tGolfer\tGolfer\n7:00 AM\tAdams, A\tBaker, B\t7:00 AM\tClark, C\tDavis, D\n7:08 AM\tEvans, E\tFord, F\t7:08 AM\t\t');
  assert.match(s.questions.join(), /two columns of times. Which tee is each one\?/);
  assert.deepEqual(s.groups.map(g => [g.minute, g.hole, g.name]), [[420, 1, 'Adams / Baker'], [420, 10, 'Clark / Davis'], [428, 1, 'Evans / Ford']]);
  assert.equal(s.open, 1);
  const titled = readSheet('Back\t\tFront\t\nTime\tGolfer\tTime\tGolfer\n7:00 AM\tAdams, A\t7:00 AM\tClark, C');
  assert.deepEqual(titled.groups.map(g => [g.hole, g.name]), [[1, 'Clark'], [10, 'Adams']]);
  assert.doesNotMatch(titled.questions.join(), /columns/);
});

test('two nines on one line of a PDF are taken apart and asked about', () => {
  const text = '7:00 AM Adams, A Baker, B 7:00 AM Clark, C\n7:08 AM Evans, E 7:08 AM Ford, F';
  assert.deepEqual(brief(text), ['7:00 #1A Adams / Baker (2)', '7:00 #10A Clark (1)', '7:08 #1A Evans (1)', '7:08 #10A Ford (1)']);
  assert.match(readSheet(text).questions.join(), /Which tee is each one/);
});

test('sample I: every way of writing a time', () => {
  /** @type {[string, string][]} */
  const times = [['6:00 AM', '6:00'], ['06:00 AM', '6:00'], ['7:00 am', '7:00'], ['7:00am', '7:00'], ['10:56am', '10:56'], ['06:30a', '6:30'], ['06:33p', '18:33'],
    ['07:30', '7:30'], ['13:10', '13:10'], ['14.00', '14:00'], ['7.28', '7:28'], ['2017-01-09T06:07:00-0700', '6:07'], ['6/13/2026 7:30 AM', '7:30'], ['0.298611111', '7:10']];
  for (const [text, hm] of times) {
    assert.equal(readSheet(`Tee Time\tPlayers\tHoles\n${text}\t4\t18`).groups[0]?.minute, min(hm), text);
    if (!text.startsWith('0.2')) assert.equal(readSheet(`${text} Smith 4`).groups[0]?.minute, min(hm), `${text} without headings`);
  }
  assert.equal(readSheet('Generated at : 09/26/2025 09:22 AM\n7:00 Smith 4').groups.length, 1);
  assert.equal(readSheet('Tee Time\tPlayers\n2017-01-09T06:07:00-0700\t4').date, '2017-01-09');
});

test('names are short enough for the radio', () => {
  /** @type {[string, string][]} */
  const names = [['SMITH, JOHN', 'Smith'], ['John Smith', 'Smith'], ["O'BRIEN, PAT", "O'Brien"], ['MCDONALD, R', 'McDonald'], ['DE LA CRUZ, ANA', 'De La Cruz'], ['de la Cruz', 'de la Cruz'], ['Van Morrison', 'Morrison'], ['Harris guests', 'Harris guests'], ['Smith Foursome', 'Smith Foursome'],
    ['Maria de la Cruz', 'de la Cruz'], ['Smith-Jones, A', 'Smith-Jones'], ['John Smith Jr.', 'Smith'], ['Smith, John, Jr.', 'Smith'], ['Adams A.', 'Adams'], ['Müller, Jörg', 'Müller'],
    ['Adams, A Wht', 'Adams'], ['Pat', 'Pat'], ['Mr. Lee', 'Lee'], ['Davis Corp', 'Davis Corp'], ['Walker, Jo', 'Walker'], ['GUEST', '']];
  for (const [cell, name] of names) assert.equal(readSheet(`Time\t#\tName\n8:00 AM\t1\t${cell}`).groups[0]?.name, name, cell);
  assert.deepEqual(brief('Time\tPlayers\tNotes\n8:00 AM\tJohnson/Smith/Peters/Long\t\n8:10 AM\tSmith, Jones, Brown\t\n8:20 AM\t"Smith, John\nDoe, Jane"\t'),
    ['8:00 Johnson (4)', '8:10 Smith (3)', '8:20 Smith / Doe (2)']);
  assert.deepEqual(brief('Time\t#\tName\n8:00 AM\t2\tSmith, John; Smith, Ann'), ['8:00 Smith (2)']);
});

test('lines typed by hand may say more than a name', () => {
  const s = readSheet('7:40 Smith 4 walking\n7:50 Davis Corp x4 carts 12, 14\n8:00 4 Jones 9 holes\n8:10a Lee +1 cart 7\n8:20 Adams, A Baker, B\n8:30 party of 3\n8:40 4 C. Brown');
  assert.deepEqual(s.groups.map(g => [g.name, g.size, g.mode, g.carts, g.holes]), [
    ['Smith', 4, 'walk', '', null], ['Davis Corp', 4, 'cart', '12, 14', null], ['Jones', 4, null, '', 9], ['Lee', 2, 'cart', '7', null],
    ['Adams / Baker', 2, null, '', null], ['', 3, null, '', null], ['Brown', 4, null, '', null]]);
});

test('a printed table that lost its columns still gives the size, the first name and the carts', () => {
  const s = readSheet('Time Count Golfer Golfer Cart Notes\n06:10 AM 4 PAT ONE Rack Rate 18 Rack Rate 18 Rack Rate 18 12, 14');
  assert.deepEqual(s.groups.map(g => [g.minute, g.name, g.size, g.carts]), [[370, 'One', 4, '12, 14']]);
  assert.equal(s.skipped.length, 1);
});

test('when only one name is known the size is assumed and asked about', () => {
  const s = readSheet('7:40 Smith\n7:50 Jones');
  assert.deepEqual(s.groups.map(g => [g.name, g.size]), [['Smith', 4], ['Jones', 4]]);
  assert.match(s.questions[0], /how many play in 2 groups. Is 4 right\?/);
});

test('times without players are open, and the sheet asks what they are', () => {
  const s = readSheet('7:00\n7:10\n7:20');
  assert.deepEqual([s.groups.length, s.open], [0, 3]);
  assert.match(s.questions[0], /no players/);
});

test('# means players in one system and holes in another', () => {
  assert.deepEqual(readSheet('Time\t#\tRes. Name\n8:00 AM\t18\tSmith\n8:10 AM\t9\tJones').groups.map(g => [g.holes, g.size]), [[18, 4], [9, 4]]);
  assert.deepEqual(readSheet('Time\t#\tRes. Name\n8:00 AM\t3\tSmith\n8:10 AM\t2\tJones').groups.map(g => [g.holes, g.size]), [[null, 3], [null, 2]]);
});

test('a tee is a starting hole or a colour, and carts are numbers or a count', () => {
  const s = readSheet('Tee Time\tTee\t# of Players\tName\tCarts\n8:00 AM\tBlue\t4\tSmith\t2\n8:10 AM\tWht\t2\tJones\t1\n8:20 AM\tBlue\t4\tBrown\t2\n8:30 AM\tBlue\t2\tGreen\t0');
  assert.deepEqual(s.groups.map(g => [g.hole, g.carts, g.mode]), [[null, '', 'cart'], [null, '', 'cart'], [null, '', 'cart'], [null, '', 'walk']]);
  assert.deepEqual(readSheet('Tee Time\tTee\tPlayers\n8:00 AM\t1\tSmith\n8:00 AM\t10\tJones').groups.map(g => g.hole), [1, 10]);
});

test('a column with 9/18 says what can be booked, and 3/1 that one player stayed away', () => {
  const s = readSheet('Time\t18 Hole Pricing\t#\tCarts\tFront\t\t\t\tSummary\tType\tHoles\tIn/NS\n11:15 am\t\t4\t"1\n3"\tGolfer, Al\tGuest\tGuest\tGuest\t\tAll\t9/18\t3/1\n11:23 am\t\t\t\t\t\t\t\t\tAll\t9/18\t');
  assert.deepEqual(s.groups, [{ minute: 675, hole: 1, order: 0, name: 'Golfer', size: 3, carts: '1, 3', mode: 'cart', holes: null, note: '' }]);
  assert.equal(s.open, 1);
});

test('a column called Players holds numbers, also with a total, a remark or a printed rule in it', () => {
  const sizes = (/** @type {string[]} */ ...lines) => readSheet(`Time\tName\tPlayers\n${lines.join('\n')}`).groups.map(g => `${g.name} (${g.size})`);
  assert.deepEqual(sizes('7:00 AM\tAdams\t4', '7:10 AM\tBaker\t2', '\tTotal\t142'), ['Adams (4)', 'Baker (2)']);
  assert.deepEqual(sizes('7:00 AM\tAdams\t1', '7:10 AM\tBaker\t8', '7:20 AM\tClark\t12'), ['Adams (1)', 'Baker (8)', 'Clark (12)']);
  assert.deepEqual(sizes('7:00 AM\tAdams\t3/4', '7:10 AM\tBaker\t2 of 4', '7:20 AM\tClark\t1 player', '7:30 AM\t\t0/4'), ['Adams (3)', 'Baker (2)', 'Clark (1)']);
  assert.deepEqual(brief('| Time | Name | Players |\n|---|---|---|\n| 7:00 AM | Adams | 4 |\n| 7:10 AM | Baker | 2 |'), ['7:00 Adams (4)', '7:10 Baker (2)']);
});

test('a total and a page number are not players, and not the name of a nine', () => {
  const s = readSheet('Page 1 of 2\nTime\tName\t# of Players\n7:00 AM\tAdams\t4\nPage 2 of 2\nTime\tName\t# of Players\n7:10 AM\tBaker\t2\n\tTotal\t6');
  assert.deepEqual(s.groups.map(g => [g.name, g.size, g.note]), [['Adams', 4, ''], ['Baker', 2, '']]);
  assert.deepEqual([s.course, s.questions, s.skipped.map(x => x.line)], [null, [], [1, 4, 7]]);
});

test('a name with 0 players is reported and not counted as an open time', () => {
  const s = readSheet('Time\t#\tName\n7:00 AM\t4\tAdams\n7:10 AM\t0\tBaker\n7:20 AM\t0\t');
  assert.deepEqual([s.groups.length, s.open, s.skipped.map(x => x.line)], [1, 1, [3]]);
});

test('teams that share a hole stay apart, also when the hole is one merged cell', () => {
  for (const text of ['Hole\tTeam\n1\tAcme Corp\n1\tBlue Birds\n2\tRed Socks', 'Hole\tTeam\n1\tAcme Corp\n\tBlue Birds\n2\tRed Socks']) {
    const s = readSheet(`Shotgun start 8:30 AM\n${text}`);
    assert.deepEqual(s.groups.map(g => [g.minute, g.hole, g.order, g.name, g.size]), [[510, 1, 0, 'Acme Corp', 4], [510, 1, 1, 'Blue Birds', 4], [510, 2, 0, 'Red Socks', 4]]);
  }
  assert.deepEqual(brief('Shotgun start 8:30 AM\nHole\tTeam\tPlayers\n1\tAcme Corp\t2\n1\tBlue Birds\t3'), ['8:30 #1A Acme Corp (2)', '8:30 #1B Blue Birds (3)']);
  assert.deepEqual(brief('Shotgun start 8:30 AM\nHole\tPlayer\n1A\tAdams\n\tBaker\n1B\tClark'), ['8:30 #1A Adams / Baker (2)', '8:30 #1B Clark (1)']);
});

test('a team without its players is not one person, also when another team is listed by name', () => {
  const s = readSheet('Shotgun start 8:30 AM\nHole\tTeam\n1A\tAcme Corp\n1B\tAdams / Baker / Clark');
  assert.deepEqual(s.groups.map(g => [g.name, g.size]), [['Acme Corp', 4], ['Adams', 3]]);
  assert.match(s.questions.join(), /how many play in one group/);
});

test('columns that are lined up with spaces are told apart', () => {
  const s = readSheet('Time      Name            Players  Carts\n7:00 AM   Smith, John     4        12,14\n7:10 AM   JONES,  ANN     2        7\n7:20 AM   Brown, Bo    Green, Cy    White, Di');
  assert.deepEqual(s.groups.map(g => [g.name, g.size, g.carts]), [['Smith', 4, '12, 14'], ['Jones', 2, '7'], ['Brown', 3, '']]);
});

test('text from Word and from web pages has long dashes and invisible marks', () => {
  assert.deepEqual(brief('7:00 \u2013 Smith \u2013 4\n7:10 \u2014 Jones \u2014 2'), ['7:00 Smith (4)', '7:10 Jones (2)']);
  assert.deepEqual(brief('Time\tName\t#\u2028\u200e7:00 AM\u200f\t\u200bSmith\t4'), ['7:00 Smith (4)']);
});

test('a column called Tee can hold the times', () => {
  assert.deepEqual(brief('Tee\tName\tPlayers\n7:00 AM\tSmith\t4\n7:10 AM\tJones\t2'), ['7:00 Smith (4)', '7:10 Jones (2)']);
});

test('a list without headings can say the hole after the time', () => {
  assert.deepEqual(brief('8:30 AM\tHole 1\tSmith\tJones\n8:30 AM\tHole 12\tBrown\tWhite'), ['8:30 #1A Smith / Jones (2)', '8:30 #12A Brown / White (2)']);
  assert.deepEqual(brief('8:30 Hole 2: Smith 4'), ['8:30 #2A Smith (4)']);
});

test('front and back share one column of times', () => {
  assert.deepEqual(brief('Time\tFront\tBack\n06:30a\tAdams, A / Baker, B\tClark, C / Davis, D\n06:38a\t\tEvans, E'),
    ['6:30 #1A Adams / Baker (2)', '6:30 #10A Clark / Davis (2)', '6:38 #10A Evans (1)']);
});

test('nines printed one after the other keep their starting hole', () => {
  const page = (/** @type {string} */ nine, /** @type {string} */ name) => `${nine}\t\t\nTime\t#\tGolfer\n7:00 AM\t4\t${name}\n7:10 AM\t4\t${name}s`;
  assert.deepEqual(brief(`${page('FRONT', 'Adam')}\n\n${page('BACK', 'Clark')}`), ['7:00 #1A Adam (4)', '7:00 #10A Clark (4)', '7:10 #1A Adams (4)', '7:10 #10A Clarks (4)']);
  const s = readSheet(`${page('NORTH', 'Adam')}\n${page('SOUTH', 'Clark')}`);
  assert.equal(s.groups.length, 4);
  assert.match(s.questions.join(), /NORTH and SOUTH/);
  assert.deepEqual(s.groups.slice(0, 2).map(g => g.note), ['NORTH', 'SOUTH']);
});

test('the same group on the sheet again for its back nine is one group', () => {
  const s = readSheet('Tee Time,Course,Golfer 1,Golfer 2\n7:00 AM,Golf Club,"Adams, Al","Baker, Bo"\n7:10 AM,Golf Club,"Clark, Cy","Davis, Di"\n9:10 AM,Golf Club (10th Tee),"Adams, Al","Baker, Bo"');
  assert.deepEqual(s.groups.map(g => [g.name, g.holes]), [['Adams / Baker', 18], ['Clark / Davis', null]]);
  assert.match(s.skipped[0].why, /7:00 AM group again/);
  assert.equal(readSheet('7:00 AM Smith 4\n9:10 AM Smith 4').groups.length, 2, 'two families called Smith');
});

test('players below each other belong to the time above them', () => {
  assert.deepEqual(brief('Time\tPlayer\tCart\n7:00 AM\tAdams\t1\n\tBaker\t1\n\tClark\t2\n7:10 AM\tDavis\t3\n\tEvans\t3'), ['7:00 Adams (3)', '7:10 Davis / Evans (2)']);
});

test('two groups at one time are not mixed, a crowd at one time is asked about', () => {
  const two = readSheet('Time\t#\tName\n7:00 AM\t4\tAdams\n7:00 AM\t4\tBaker');
  assert.equal(two.groups.length, 2);
  assert.match(two.questions.join(), /More than one group starts at 7:00 AM/);
  assert.deepEqual(brief('Time\t#\tName\n7:00 AM\t2\tAdams\n7:00 AM\t2\tBaker'), ['7:00 Adams (4)']);
  assert.deepEqual(brief('Time\tPlayer Count\tName\n7:00 AM\t2\tAdams\n7:00 AM\t2\tBaker\n7:10 AM\t1\tClark'), ['7:00 Adams / Baker (2)', '7:10 Clark (1)']);
  const crowd = readSheet(`Name\tTee Time\n${'ABCDEFGH'.split('').map(c => `${c}${c}, X\t8:00 AM`).join('\n')}`);
  assert.match(crowd.questions.join(), /8 players are down for 8:00 AM/);
});

test('nothing disappears silently', () => {
  const s = readSheet('Time\t#\tName\tReservation Status\n7:00 AM\t4\tAdams\tBooked\n7:10 AM\t4\tBaker\tCancelled\n7:20 AM\t\tKeep free for Bob\t\nTotal\t8\t\t\nPage 1 of 2');
  assert.deepEqual([s.groups.length, s.open, s.blocked], [1, 0, 0]);
  assert.deepEqual(s.skipped.map(x => x.line), [3, 4, 5, 6]);
  assert.ok(s.skipped.every(x => x.why.endsWith('.')));
});

test('wrong halves of the day and times out of order are asked about', () => {
  assert.match(readSheet('Time\t#\n10:50 AM\t4\n11:14 PM\t4').questions.join(), /11:14 PM is an unusual tee time/);
  const lines = ['7:00', '7:10', '1:20 PM', '7:30', '7:40', '7:50'].map(t => `${t.includes('M') ? t : `${t} AM`}\t4`);
  assert.match(readSheet(`Time\t#\n${lines.join('\n')}`).questions.join(), /7:30 AM comes after 1:20 PM/);
});

test('only one day is read from a sheet with several', () => {
  const s = readSheet('Tee Time,Date,Players\n7:00 AM,6/13/2026,4\n7:00 AM,6/14/2026,3');
  assert.deepEqual([s.date, s.groups.length, s.skipped.length], ['2026-06-13', 1, 1]);
  assert.match(s.questions[0], /2 days/);
});

test('dates in other ways of writing', () => {
  for (const d of ['2026-06-13', '13.06.2026', '13/06/2026', 'June 13, 2026', 'Saturday, 13 June 2026', 'Sat Jun 13th 2026', '6/13/26']) assert.equal(readSheet(`${d}\n7:00 Smith 4`).date, '2026-06-13', d);
  assert.equal(readSheet('Date,Tee Time,Players\n20260613,7:00 AM,4').date, '2026-06-13');
});

test('personal details never leave the sheet, not even in notes', () => {
  const s = readSheet('Tee Time\tName\tMember Number\tE-Mail Address\tHandicap Index\tNotes\tPlayers\n7:00 AM\tAdams\t8812\tal@example.com\t12.4\tcall 555-201-0100 or al@example.com, late\t4');
  assert.deepEqual(s.dropped, ['Member Number', 'E-Mail Address', 'Handicap Index']);
  assert.doesNotMatch(JSON.stringify(s), /8812|example|12\.4|0100/);
  assert.match(s.groups[0].note, /late/);
});

test('phone numbers from other countries are left out as well, carts are not taken for one', () => {
  const s = readSheet('7:00 Adams +44 7700 900123 4\n7:10 Baker +49 (0)170 1234567 (2)\n7:20 Clark 020 7946 0958\n7:30 Davis +3 carts 12, 14\n7:40 Evans 2015550100 2');
  assert.deepEqual(s.groups.map(g => [g.name, g.size, g.carts]), [['Adams', 4, ''], ['Baker', 2, ''], ['Clark', 4, ''], ['Davis', 4, '12, 14'], ['Evans', 2, '']]);
  for (const phone of ['07700 900123', '06 12 34 56 78', '0049 170 1234567', '+33 6 12 34 56 78', '13800138000', '(201) 555-0100']) {
    assert.equal(readSheet(`Time\t#\tName\tNotes\n7:00 AM\t4\tAdams\tcall ${phone}, late`).groups[0].note, 'call , late', phone);
  }
});

test('odd input gives an empty sheet and no error', () => {
  for (const text of ['', '\n\n', 'hello', '"', 'Time\tName', '\t\t\t', '99:99 Smith', '5\' 10" tall, 7:00']) assert.deepEqual(readSheet(text).groups, [], text);
  assert.throws(() => readSheet('x'.repeat(4_000_000)), /too long/);
});

test('a semicolon file, a lonely quote mark and Windows line ends are read', () => {
  assert.deepEqual(brief('\uFEFFTime;Players;Name\r\n07:30;4;"Smith; John"\r\n07:40;2;Jones "JJ"\r\n'), ['7:30 Smith (4)', '7:40 Jones (2)']);
  assert.equal(readSheet('Time\t#\tName\n7:00 AM\t4\t"Smith\n7:10 AM\t4\tJones').groups.length, 2);
});

test('a long sheet is read quickly', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => `${7 + (i % 9)}:${String(i % 60).padStart(2, '0')}\tAdams, A\tBaker, B\tClark, C\t\t12, 14\tnote ${i}`);
  const from = performance.now();
  readSheet(`Time\tGolfer\tGolfer\tGolfer\tGolfer\tCart\tNotes\n${rows.join('\n')}`);
  readSheet(`7:00 ${'a, b '.repeat(20000)}`);
  readSheet(`7:00 ${' '.repeat(50000)}x`);
  readSheet(`7:00 ${'1'.repeat(50000)}x`);
  assert.ok(performance.now() - from < 3000);
});

/* ---------- Into the day ---------- */

/** @param {ReturnType<typeof toEvents>} events */
const stored = events => foldDay(events.map((e, i) => checkEvent({ ...e, id: `e${i}`, at: 1 })));

test('groups become events that the log accepts, on the route they play', () => {
  const list = [group({}), group({ minute: 490, hole: 10 }), group({ minute: 500, holes: 9 }), group({ minute: 510, holes: 9, hole: 10 }), group({ minute: 520, hole: 5, size: 12, mode: 'walk' })];
  const events = toEvents(list, course, DAY, at('6:00'));
  assert.deepEqual(events.map(e => [e.route, e.from]), [['ab', 0], ['ba', 0], ['a', 0], ['b', 0], ['ab', 4]]);
  assert.deepEqual(events.map(e => minuteOfDay(e.tee, course.tz)), list.map(g => g.minute));
  assert.deepEqual([events[0].mode, events[4].mode, events[4].size], ['cart', 'walk', 8]);
  assert.equal(Object.keys(stored(events).groups).length, 5);
});

test('groups of a shotgun keep their order on a shared tee', () => {
  const events = toEvents(Array.from({ length: 30 }, (_, k) => group({ hole: 1 + (k >> 1), order: k % 2 })), course, DAY, at('6:00'));
  const ids = events.map(e => e.group);
  assert.deepEqual([...ids].sort(), ids);
  assert.equal(new Set(ids).size, 30);
});

test('a nine hole course plays twice round, and its tenth hole is the first', () => {
  const nine = makeCourse({ name: 'Nine', tz: 'UTC', pars: PARS.slice(0, 9) });
  assert.deepEqual(toEvents([group({}), group({ holes: 18 }), group({ hole: 10 })], nine, DAY, 0).map(e => [e.route, e.from]), [['a', 0], ['aa', 0], ['a', 0]]);
  const three = makeCourse({ name: 'Three', tz: 'UTC', pars: [...PARS, ...PARS.slice(0, 9)], loops: ['Red', 'Blue', 'White'] });
  const [e] = toEvents([group({ hole: 19 })], three, DAY, 0);
  assert.equal(pathOf(three, e.route, e.from)[0], 18);
});

test('importing the same sheet again changes nothing', () => {
  const sheet = [group({}), group({ minute: 490, name: '', hole: 10 }), group({ minute: 500, name: 'Baker / Clark', size: 2, holes: 9 })];
  const day = stored(toEvents(sheet, course, DAY, 0));
  assert.deepEqual(compareSheet(sheet, day, course, DAY), { add: [], change: [], same: 3, missing: [] });
});

test('a later sheet adds, changes and points at what is missing', () => {
  const day = stored(toEvents([group({ name: 'Adams', size: 2 }), group({ minute: 490, name: 'Baker' }), group({ minute: 500, name: 'Clark' })], course, DAY, 0));
  const id = (/** @type {string} */ name) => Object.values(day.groups).find(g => g.name === name)?.id;
  const walkOn = group({ minute: 510, name: 'Evans' });
  const r = compareSheet([group({ name: 'Adams', size: 4, carts: '12, 14' }), group({ minute: 490, name: 'BAKER', holes: 9 }), walkOn], day, course, DAY);
  assert.deepEqual(r.add, [walkOn]);
  assert.deepEqual(r.change, [{ id: id('Adams'), patch: { size: 4, carts: '12, 14' } }, { id: id('Baker'), patch: { route: 'a', from: 0 } }]);
  assert.deepEqual([r.same, r.missing], [0, [id('Clark')]]);
});

test('a group that has started is never changed and never missing', () => {
  const log = logbook();
  for (const [id, tee] of [['Adams', '8:00'], ['Baker', '8:10'], ['Clark', '8:20'], ['Davis', '8:30']]) log.group(id, tee);
  log.add({ at: at('8:01'), type: 'group.start', group: 'Adams' });
  log.seen('Baker', '8:20', 1);
  log.add({ at: at('8:20'), type: 'group.noshow', group: 'Clark' });
  const sheet = [group({ name: 'Adams', size: 2 })];
  assert.deepEqual(compareSheet(sheet, log.day(), course, DAY), { add: [], change: [], same: 1, missing: ['Davis'] });
  assert.deepEqual(compareSheet(sheet, log.day(), course, DAY, at('8:45')).missing, []);
});

test('a different name at the same time is a new group, a missing name is not', () => {
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams' });
  log.group('g2', '8:10', { name: '' });
  const r = compareSheet([group({ name: 'Baker' }), group({ minute: 490, name: 'Clark' })], log.day(), course, DAY);
  assert.deepEqual([r.add.map(g => g.name), r.change, r.missing], [['Baker'], [{ id: 'g2', patch: { name: 'Clark' } }], ['g1']]);
});

test('a sheet that does not say the hole agrees with the hole that staff have set', () => {
  const log = logbook();
  log.group('g1', '8:00', { name: 'Adams' });
  log.group('g2', '8:00', { name: 'Baker', route: 'ba' });
  assert.deepEqual(compareSheet([group({}), group({ name: 'Baker' })], log.day(), course, DAY), { add: [], change: [], same: 2, missing: [] });
  const nine = compareSheet([group({}), group({ name: 'Baker', holes: 9 })], log.day(), course, DAY);
  assert.deepEqual(nine.change, [{ id: 'g2', patch: { route: 'b', from: 0 } }]);
});

test('the front and the back at one time are different groups', () => {
  const day = stored(toEvents([group({ hole: 1 }), group({ hole: 10 })], course, DAY, 0));
  assert.deepEqual(compareSheet([group({ hole: 10 })], day, course, DAY).missing, [Object.keys(day.groups)[0]]);
});

test('tee times at 7.5 minutes are 7 and 8 minutes apart in turn', () => {
  assert.deepEqual(teeTimes(480, 511, 7.5), [480, 487, 495, 502, 510]);
  assert.deepEqual(teeTimes(480, 500, 10), [480, 490, 500]);
  assert.deepEqual([teeTimes(480, 470, 10), teeTimes(480, 500, 0), teeTimes(480, 500, NaN)], [[], [], []]);
  assert.equal(teeTimes(420, 420 + 10 * 60, 8).length * MINUTE, 76 * MINUTE);
});

test('a report of bookings with its filters on top and the word teetime in every row', () => {
  const sheet = readSheet(`Tee Times Booked
Date Range: 2026-06-13 - 2026-06-13

Type,TTID,Start,Price Class,End,Title,Details,Status,Booking Source,Player Count,Paid Player Count,Tee Sheet,Course
teetime,TTID_1,2026-06-13 07:00:00,Weekend,2026-06-13 07:10:00,"Adams, Pat",,booked,online,4,0,Main 18,Demo GC
teetime,TTID_2,2026-06-13 07:10:00,Weekend,2026-06-13 07:20:00,Baker,joins at turn,checked in,phone,2,2,Main 18,Demo GC
closed,TTID_3,2026-06-13 07:20:00,,2026-06-13 07:30:00,Maintenance,,,,0,0,Main 18,Demo GC
teetime,TTID_4,2026-06-13 13:30:00,Twilight,2026-06-13 13:40:00,Clark,,booked,online,3,0,Main 18,Demo GC`);
  assert.equal(sheet.date, '2026-06-13');
  assert.equal(sheet.blocked, 1);
  assert.deepEqual(sheet.groups.map(g => [g.minute, g.size]), [[420, 4], [430, 2], [810, 3]]);
  assert.match(sheet.groups[0].name, /^Adams/);
  assert.equal(sheet.groups[1].note, 'joins at turn');
});

test('names in one cell under Player Names, and columns split by bars', () => {
  const one = readSheet('Date,Time,Player Names,Players,Holes,Rate\n6/13/2026,7:00 AM,"Adams, Baker, Clark",3,18,45.00\n6/13/2026,7:08 AM,Davis,1,9,25.00');
  assert.deepEqual(one.groups.map(g => [g.size, g.holes]), [[3, 18], [1, 9]]);
  assert.ok(one.groups.every(g => g.name));
  const bars = readSheet('Date|Time|Player Name|Players\n06/13/2026|7:00 AM|Adams, Pat|4\n06/13/2026|7:08 AM|Baker, Lee|2');
  assert.deepEqual(bars.groups.map(g => [g.minute, g.size]), [[420, 4], [428, 2]]);
});

test('headings in Spanish and Chinese', () => {
  const es = readSheet('Fecha;Hora;Jugadores;Nombre;Teléfono;Carrito;Hoyos;Observaciones\n13/06/2026;08:00;4;García Pérez;600 123 456;12;18;Cumpleaños\n13/06/2026;08:10;2;Iñigo López;600 654 321;;9;');
  assert.deepEqual(es.groups.map(g => [g.minute, g.size, g.carts, g.holes, g.note]), [[480, 4, '12', 18, 'Cumpleaños'], [490, 2, '', 9, '']]);
  assert.deepEqual([es.date, es.dropped], ['2026-06-13', ['Teléfono']]);
  const zh = readSheet('日期\t开球时间\t人数\t姓名\t手机\t球车号\t备注\n2026-06-13\t08:00\t4\t王小明\t13800138000\t12\t生日\n2026-06-13\t08:10\t3\t李雷\t13900139000\t14\t');
  assert.deepEqual(zh.groups.map(g => [g.minute, g.size, g.name, g.carts, g.note]), [[480, 4, '王小明', '12', '生日'], [490, 3, '李雷', '14', '']]);
  assert.deepEqual([zh.date, zh.dropped], ['2026-06-13', ['手机']]);
  // "Salida" and "Start" can be the time or the tee. The cells say which.
  for (const [time, tee] of [['Hora', 'Salida'], ['Time', 'Start']]) {
    const two = readSheet(`${time}\t${tee}\tNombre\tJugadores\n8:00\t1\tGarcía\t2\n8:00\t10\tLópez\t2\n8:10\t1\tPérez\t2\n8:10\t10\tRuiz\t2`);
    assert.deepEqual(two.groups.map(g => [g.minute, g.name, g.size, g.hole]), [[480, 'García', 2, 1], [480, 'López', 2, 10], [490, 'Pérez', 2, 1], [490, 'Ruiz', 2, 10]]);
  }
  // When it was booked and when they tee off are not two tees.
  const both = readSheet('预订时间\t开球时间\t姓名\t人数\n8:00\t8:10\t张三\t4\n8:10\t8:20\t李四\t3\n8:20\t8:30\t王五\t4');
  assert.deepEqual([both.groups.map(g => [g.minute, g.name, g.hole]), both.questions], [[[490, '张三', null], [500, '李四', null], [510, '王五', null]], []]);
});

test('bookings that will not play, and times that nobody booked, are not groups, in three languages', () => {
  const counts = (/** @type {string} */ text) => { const s = readSheet(text); return [s.groups.map(g => `${g.name} (${g.size})`), s.open, s.blocked, s.skipped.map(x => x.why), s.questions]; };
  const [cancelled, absent] = ['This booking was cancelled.', 'This group did not show up.'];
  assert.deepEqual(counts('Hora;Nombre;Jugadores;Estado\n09:00;García;4;Confirmada\n09:10;Ortega;4;Anulada\n09:20;Ruiz;3;No presentado\n09:30;Libre;4;Libre\n09:40;;4;Disponible\n09:50;Mantenimiento;4;Bloqueado'),
    [['García (4)'], 2, 1, [cancelled, absent], []]);
  assert.deepEqual(counts('时间\t姓名\t人数\t状态\n8:00\t张先生\t4\t已取消\n8:10\t李娜\t2\t未到\n8:20\t王伟\t4\t已确认\n8:30\t\t4\t可预订\n8:40\t养护\t4\t关闭'),
    [['王伟 (4)'], 1, 1, [cancelled, absent], []]);
  // The number beside a free time is the number of places.
  assert.deepEqual(counts('Time\tName\tPlayers\tStatus\n7:00 AM\tAdams\t4\tBooked\n7:10 AM\t\t4\tAvailable\n7:20 AM\t\t4\tOpen\n7:30 AM\t\t4\tBlocked\n7:40 AM\tBaker\t2\tOpen'),
    [['Adams (4)', 'Baker (2)'], 2, 1, [], []]);
  assert.deepEqual(counts('Hora;Jugador 1;Jugador 2;Jugador 3;Jugador 4\n8:00;Bloqueado;Mantenimiento;;\n8:10;Libre;Libre;Libre;Libre\n8:20;García;Invitado;Libre;Libre'), [['García (2)'], 1, 1, [], []]);
});

test('a PDF that lost its columns gives players, holes and carts, or asks', () => {
  const read = (/** @type {string} */ text) => readSheet(text).groups.map(g => [g.name, g.size, g.holes, g.carts]);
  assert.deepEqual(read('Time Name Players Holes Carts\n7:00 AM Pat Adams 4 18 12,13\n7:10 AM Lee Baker 2 18 14\n7:20 AM Kim Clark 4 9 15'), [['Adams', 4, 18, '12, 13'], ['Baker', 2, 18, '14'], ['Clark', 4, 9, '15']]);
  assert.deepEqual(read("7:00 AM ADAMS, PAT 4 18 12,13\n7:10 AM O'NEIL, LEE 3 9\n7:20 AM CLARK, KIM 18 4 12 13\n7:30 AM 4 DAVIS, JO 18 7\n7:40 AM Evans Corp 4 12, 14"),
    [['Adams', 4, 18, '12, 13'], ["O'Neil", 3, 9, ''], ['Clark', 4, 18, '12, 13'], ['Davis', 4, 18, '7'], ['Evans Corp', 4, null, '12, 14']]);
  assert.match(readSheet('7:00 Adams 101 45 60').questions.join(), /numbers after a name: Adams 101 45 60\. Are they players, holes or carts\?/);
});

test('who booked is one of the players in the columns beside it, and not one more', () => {
  const s = readSheet('Time\tBooking name\tPlayers\tPlayer 1\tPlayer 2\tPlayer 3\tPlayer 4\n7:00 AM\tPat Adams\t4\tPat Adams\tLee Adams\tGuest\tGuest\n7:10 AM\tJo Baker\t2\tJo Baker\tGuest\n7:20 AM\tClark Corp\t4\tGuest\tGuest\tGuest\tGuest\n7:30 AM\tClark Corp\t2\tKim Davis\tAl Evans\n7:40 AM\tFox\t3');
  assert.deepEqual(s.groups.map(g => [g.name, g.size, g.note]), [['Adams', 4, ''], ['Baker', 2, ''], ['Clark Corp', 4, ''], ['Davis / Evans', 2, 'Clark Corp'], ['Fox', 3, '']]);
  // Without a first column of players, the name is the first player.
  assert.deepEqual(brief('Time\tName\tPlayer 2\tPlayer 3\n7:00 AM\tPat Adams\tLee Adams\tGuest'), ['7:00 Adams (3)']);
});

test('names and times the way people write them in Spanish and Chinese', () => {
  assert.deepEqual(brief('时间\t姓名\n8：00\t张伟、李娜、王芳\n8：10\t欧阳 修\n8：20\t张伟 李娜\n下午1:30\t访客'), ['8:00 张伟 (3)', '8:10 欧阳修 (1)', '8:20 张伟 / 李娜 (2)', '13:30  (1)']);
  assert.deepEqual(brief('Hora\tNombre\n8:00 a. m.\tGarcía y López\n1:30 p. m.\tJohn Y Lee\n1:40 p. m.\tInvitado 1'), ['8:00 García / López (2)', '13:30 Lee (1)', '13:40  (1)']);
});
