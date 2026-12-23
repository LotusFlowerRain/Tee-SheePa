// Maps from OpenStreetMap, tested with invented courses near a made-up corner
// of a field. Holes run north and south, one beside the other.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkCourse, makeCourse } from '../core/course.js';
import { distance, lengthOf, planAround } from '../core/geo.js';
import { courseQuery, coursesQuery, listCourses, readCourse } from '../core/osm.js';
import demo from '../demo/course.js';

/** @typedef {[number, number]} XY */

const plan = planAround([10, 50]);
let nextId = 1;
/** Points in metres from the corner. @param {XY[]} points */
const geometry = points => points.map(p => { const [lon, lat] = plan.lonLat(p); return { lat, lon }; });
/** @param {object} tags @param {XY[]} points @returns {any} */
const way = (tags, points) => ({ type: 'way', id: nextId++, tags, geometry: geometry(points) });
/** @param {number} x @param {number} y @param {number} w @param {number} [h] @returns {XY[]} */
const box = (x, y, w, h = w) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
/** A square around a point. @param {number} x @param {number} y */
const spot = (x, y) => box(x - 8, y - 8, 16);

/**
 * Holes side by side, 60 metres apart, played up and down in turn.
 * @param {{n?: number, x?: number, y?: number, metres?: number, from?: number, tags?: (n: number) => object}} [o]
 * @returns {any[]}
 */
function holes({ n = 18, x = 0, y = 0, metres = 350, from = 1, tags = k => ({ ref: String(k), par: '4' }) } = {}) {
  return Array.from({ length: n }, (_, i) => {
    /** @type {XY[]} */
    const line = [[x + i * 60, y], [x + i * 60 + 5, y + metres / 2], [x + i * 60, y + metres]];
    return way({ golf: 'hole', ...tags(from + i) }, i % 2 ? line.reverse() : line);
  });
}
/** @param {string} name @param {XY[]} ring @param {object} [tags] */
const outline = (name, ring, tags = {}) => way({ leisure: 'golf_course', name, ...tags }, ring);
/** @param {any[]} elements @param {string} [wanted] */
const read = (elements, wanted) => readCourse({ elements }, wanted);
/** Every result with pars has to be good enough for the app. @param {ReturnType<typeof read>} r */
const passes = r => checkCourse(JSON.parse(JSON.stringify(makeCourse({ ...r, tz: 'UTC' }))));
/** @param {{warnings: string[]}} r @param {RegExp} what */
const warned = (r, what) => r.warnings.some(w => what.test(w));

test('a search by name cannot break out of the query', () => {
  const q = coursesQuery({ name: 'St. Andrew\'s "];out;way(1);//\\ Links' });
  const [, words] = /golf_course"\](.*);\nout/.exec(q) ?? [];
  assert.match(words, /^(\["name"~"[\p{L}\p{N}.]+",i\])+$/u);
  assert.match(q, /"Andrew\.s"/);
});

test('a search looks for the words that tell courses apart', () => {
  const q = coursesQuery({ name: 'Stanford Golf Course' });
  assert.match(q, /"Stanford"/);
  assert.doesNotMatch(q, /"Course"/);
  assert.match(coursesQuery({ name: 'The Golf Club' }), /"Golf"/);
  assert.throws(() => coursesQuery({ name: ' "" ' }), /Type the name/);
});

test('a search around a place puts latitude first', () => {
  assert.match(coursesQuery({ around: [10, 50], metres: 5000 }), /\(around:5000,50,10\)/);
  assert.throws(() => coursesQuery({ around: [NaN, 50], metres: 5000 }), /choose it again/);
});

test('one course is fetched with limits, its outline first, and only by a real id', () => {
  const q = courseQuery({ type: 'relation', id: 42 });
  assert.match(q, /^\[out:json\]\[timeout:\d+\]\[maxsize:\d+\];\nrelation\(42\)->\.course;\n\.course out geom;/);
  assert.throws(() => courseQuery({ type: 'way', id: /** @type {any} */ ('1);out;') }), /search for it again/);
  assert.throws(() => courseQuery({ type: 'area', id: 1 }), /search for it again/);
});

test('found courses have a name and a centre', () => {
  const tags = { leisure: 'golf_course', name: 'Lowfield' };
  assert.deepEqual(listCourses({ elements: [
    { type: 'way', id: 7, tags, center: { lat: 50, lon: 10 } },
    { type: 'node', id: 8, tags: { leisure: 'golf_course' }, lat: 51, lon: 11 },
    { type: 'way', id: 9, tags: { leisure: 'park' }, center: { lat: 50, lon: 10 } },
    { type: 'way', id: 10, tags },
  ] }), [
    { type: 'way', id: 7, name: 'Lowfield', centre: [10, 50] },
    { type: 'node', id: 8, name: 'Unnamed course', centre: [11, 51] },
  ]);
});

test('an answer that is not a map, or was cut short, is refused with a sentence', () => {
  for (const junk of [null, {}, 'busy', { elements: 'x' }]) assert.throws(() => readCourse(junk), /try again/);
  assert.throws(() => readCourse({ elements: holes(), remark: 'runtime error: Query timed out in "query"' }), /too busy/);
  assert.throws(() => read([]), /no map of this course/);
});

test('eighteen holes come out in playing order, whatever the order on the map', () => {
  const r = read([...holes({ tags: n => ({ ref: String(n), par: String(3 + (n % 3)) }) }).reverse(), outline('Lowfield', box(-50, -50, 1200, 500))]);
  assert.equal(r.name, 'Lowfield');
  assert.deepEqual(r.pars.slice(0, 4), [4, 5, 3, 4]);
  assert.equal(r.units, 'm');
  assert.ok(r.lengths.every(l => l === 350));
  assert.ok(r.lines[1] && r.lines[1][0][1] > r.lines[1][2][1], 'the second hole is played back');
  assert.equal(passes(r).holes.length, 18);
});

test('the longest tee counts, in the unit it was written in', () => {
  const r = read(holes({ n: 9, tags: n => ({ ref: String(n), par: '4', 'dist:red': '330 yd', 'dist:black': '390 yd', 'dist:white': '360 yd' }) }));
  assert.deepEqual([r.units, r.lengths[0]], ['yd', 390]);
  assert.deepEqual(r.warnings, []);
});

test('a length can be in the description', () => {
  const r = read(holes({ n: 9, tags: n => ({ ref: String(n), par: '4', description: 'Hole 4, 381 yds' }) }));
  assert.deepEqual([r.units, r.lengths[3]], ['yd', 381]);
});

test('a length without a unit is compared with the line', () => {
  const as = (/** @type {string} */ dist) => read(holes({ n: 9, tags: n => ({ ref: String(n), par: '4', dist }) })).units;
  assert.equal(as('352'), 'm');
  assert.equal(as('385'), 'yd');
});

test('a missing par comes from the length and is reported', () => {
  const lengths = [150, 400, 480];
  const r = read(lengths.flatMap((metres, i) => holes({ n: 3, from: i * 3 + 1, x: i * 180, metres, tags: n => ({ ref: String(n), ...(n === 9 ? { par: '5' } : {}) }) })));
  assert.deepEqual(r.pars, [3, 3, 3, 4, 4, 4, 5, 5, 5]);
  assert.ok(warned(r, /^Holes 1 to 8 have no par on the map/));
  const one = read(holes({ n: 9, tags: n => ({ ref: String(n), par: n === 7 ? 'four' : '4' }) }));
  assert.ok(one.warnings.includes('Hole 7 has no par on the map, please check it.'));
});

test('a par with two digits is the par of something else', () => {
  assert.equal(read(holes({ n: 9, tags: n => ({ ref: String(n), par: n === 7 ? '36' : '4' }) })).pars[6], 4);
});

test('a ring around a hole and a line across the whole site are no lines of play', () => {
  const all = holes({ n: 9 });
  const r = read([...all.slice(2), way({ golf: 'hole', ref: '1', par: '4' }, box(0, 0, 40, 350)), way({ golf: 'hole', ref: '2', par: '4' }, [[60, 0], [60, 3000]])]);
  assert.deepEqual([r.pars.length, r.lines[0], r.lines[1], r.lengths[0]], [9, undefined, undefined, null]);
  assert.ok(warned(r, /^Holes 1 and 2 are not on the map/));
  passes(r);
});

test('a line drawn from the green to the tee is turned round', () => {
  const all = holes({ n: 9 });
  all[0].geometry.reverse();
  const r = read([...all, way({ golf: 'green' }, spot(0, 350)), way({ golf: 'tee' }, spot(0, 0))]);
  assert.ok(r.lines[0] && r.lines[0][0][1] < r.lines[0][2][1]);
});

test('a tee beside the green of the hole before does not turn the line round', () => {
  // Only the green of hole 1 is mapped, close to the tee of hole 2.
  const r = read([...holes({ n: 9 }), way({ golf: 'green' }, spot(40, 350))]);
  assert.ok(r.lines[1] && r.lines[1][0][1] > r.lines[1][2][1]);
});

test('a hole that was mapped twice counts once', () => {
  const again = holes({ n: 1, x: 6, y: 20, metres: 325, tags: () => ({ ref: '1', 'dist:blue': '372 yd' }) });
  const r = read([...again, ...holes({ n: 9 })]);
  assert.equal(r.pars.length, 9);
  assert.deepEqual([r.pars[0], r.lengths[0]], [4, 372]);
  assert.equal(r.courses.length, 1);
});

test('a hole drawn in two parts is put together', () => {
  const [, ...rest] = holes({ n: 9 });
  const r = read([way({ golf: 'hole', ref: '1' }, [[0, 150], [0, 350]]), way({ golf: 'hole', ref: '1', par: '4' }, [[0, 0], [0, 150]]), ...rest]);
  assert.equal(r.lengths[0], 350);
});

test('courses on one site are told apart by their tags, and each can be chosen', () => {
  const forms = [
    (/** @type {string} */ c, /** @type {number} */ n) => ({ ref: `${c} - ${n}` }),
    (/** @type {string} */ c, /** @type {number} */ n) => ({ ref: `${n} ${c}` }),
    (/** @type {string} */ c, /** @type {number} */ n) => ({ ref: `${c[0]}${n}`, 'golf:course:name': c }),
    (/** @type {string} */ c, /** @type {number} */ n) => ({ name: `${c} Hole ${n}` }),
  ];
  for (const form of forms) {
    const site = [
      ...holes({ tags: n => ({ par: '4', ...form('East', n) }) }),
      ...holes({ y: 500, metres: 300, tags: n => ({ par: '3', ...form('West', n) }) }),
      outline('Lowfield', box(-50, -50, 1200, 1000)),
    ];
    const r = read(site);
    assert.equal(r.name, 'Lowfield, East');
    assert.ok(warned(r, /also has West \(18 holes\)/));
    assert.deepEqual(r.courses, [{ name: 'Lowfield, East', holes: 18 }, { name: 'Lowfield, West', holes: 18 }]);
    assert.equal(read(site, 'Lowfield, West').pars[0], 3);
  }
});

test('courses that use the same numbers without tags are told apart by the walk to the next tee', () => {
  const r = read([...holes({ y: 900, tags: n => ({ ref: String(n), par: '3' }) }), ...holes({ metres: 360 })].sort((a, b) => a.tags.ref - b.tags.ref));
  assert.deepEqual(new Set(r.pars), new Set([4]));
  assert.equal(r.courses.length, 2);
});

test('the course that was asked for wins over a larger neighbour', () => {
  const small = outline('Little Lowfield', box(-50, 850, 700, 600)), large = outline('Lowfield', box(-50, -50, 1200, 600));
  const all = [large, ...holes(), ...holes({ n: 9, y: 900 })];
  assert.equal(read([...all, small]).name, 'Lowfield');
  const r = read([small, ...all, small]);
  assert.deepEqual([r.name, r.pars.length], ['Little Lowfield', 9]);
});

test('a neighbour is never passed off as the course that was asked for', () => {
  const r = read([outline('Empty Lowfield', box(-50, 850, 700, 600)), ...holes(), outline('Lowfield', box(-50, -50, 1200, 600))]);
  assert.ok(warned(r, /too few holes for Empty Lowfield, so this is Lowfield/));
});

test('three nines become three loops with holes that can be told apart', () => {
  const nine = (/** @type {string} */ name, /** @type {number} */ y) => holes({ n: 9, y, tags: n => ({ ref: `${name} ${n}`, par: '4' }) });
  const r = read([...nine('River', 0), ...nine('Hill', 500), ...nine('Heath', 1000)]);
  assert.deepEqual(r.loops, ['A', 'Hill', 'River'].sort());
  assert.ok(warned(r, /3 nines/));
  const course = passes(r);
  assert.equal(new Set(course.holes.map(h => h.label)).size, 27);
});

test('two full nines make eighteen, a short course beside a nine stays apart', () => {
  const nine = holes({ n: 9 });
  assert.equal(read([...nine, ...holes({ n: 9, y: 500 })]).pars.length, 18);
  const r = read([...nine, ...holes({ n: 9, y: 500, metres: 80, tags: n => ({ ref: String(n), par: '3' }) })]);
  assert.equal(r.pars.length, 9);
  assert.equal(r.pars[0], 4);
});

test('"3/12" is one hole of a nine played twice, "3/18" is hole 3 of 18', () => {
  assert.equal(read(holes({ n: 9, tags: n => ({ ref: `${n}/${n + 9}`, par: '4' }) })).pars.length, 9);
  const r = read([...holes({ tags: n => ({ ref: `${n}/18`, par: '4' }) }), ...holes({ n: 9, y: 500, tags: n => ({ ref: `${n}/9`, par: '4' }) })]);
  assert.equal(r.pars.length, 18);
});

test('thirty-six holes in one run of numbers fit', () => {
  assert.equal(passes(read(holes({ n: 36 }))).holes.length, 36);
});

test('a hole without a number is placed between its neighbours', () => {
  const r = read(holes({ n: 9, tags: n => ({ par: n === 5 ? '3' : '4', ...(n === 5 ? {} : { ref: String(n) }) }) }));
  assert.equal(r.pars[4], 3);
  assert.ok(warned(r, /^Hole 5 has no number on the map/));
});

test('holes without any numbers are put in walking order from the clubhouse', () => {
  const all = holes({ n: 9, tags: () => ({ par: '4' }) });
  const r = read([...all.slice(4), ...all.slice(0, 4), way({ golf: 'clubhouse' }, spot(-40, 0))]);
  assert.equal(r.pars.length, 9);
  r.lines.forEach((line, i) => assert.ok(line && distance(line[0], plan.lonLat([i * 60, i % 2 ? 350 : 0])) < 1));
  assert.ok(warned(r, /order is a guess/));
});

test('a hole that is not on the map leaves a gap to fill in', () => {
  const r = read(holes().filter((_, i) => i !== 8));
  assert.deepEqual([r.pars.length, r.lines[8], r.lengths[8]], [18, undefined, null]);
  assert.ok(warned(r, /^Hole 9 is not on the map/));
  passes(r);
});

test('a site without holes gives a map and no pars', () => {
  const r = read([outline('Lowfield', box(0, 0, 900)), way({ golf: 'green' }, spot(800, 800)), ...holes({ n: 4 })]);
  assert.deepEqual([r.name, r.pars, r.lines], ['Lowfield', [], []]);
  assert.deepEqual(r.map.features.map(f => f.kind), ['course', 'green']);
  assert.ok(warned(r, /type in the pars/));
});

test('pars that do not add up to the par of the course are reported', () => {
  const r = read([...holes(), outline('Lowfield', box(-50, -50, 1200, 600), { 'golf:par': '70' })]);
  assert.ok(warned(r, /add up to 72, but the map says par 70/));
});

test('shapes are sorted for drawing, rings are not closed twice and paths stay open', () => {
  const r = read([
    way({ golf: 'cartpath' }, [[0, 0], [20, 100], [0, 200]]), way({ golf: 'bunker' }, spot(20, 300)), way({ natural: 'sand' }, spot(30, 300)),
    way({ golf: 'green' }, spot(0, 350)), way({ golf: 'fairway' }, box(-20, 50, 40, 280)), way({ golf: 'lateral_water_hazard' }, spot(40, 40)),
    way({ natural: 'tree_row' }, [[30, 0], [30, 300]]), way({ golf: 'rough' }, box(-40, 0, 80, 350)), way({ building: 'yes' }, spot(0, 0)),
    ...holes(), outline('Lowfield', box(-50, -50, 1200, 600)),
  ]);
  assert.deepEqual(r.map.features.map(f => f.kind), ['course', 'rough', 'trees', 'water', 'fairway', 'green', 'bunker', 'bunker', 'path']);
  assert.deepEqual(r.map.features.map(f => f.points.length), [4, 4, 4, 4, 4, 4, 4, 4, 3]);
  assert.equal(r.map.credit, '© OpenStreetMap contributors');
});

test('a relation with several outer rings becomes several shapes, also when a ring is in pieces', () => {
  const [a, b, c, d] = box(0, 100, 40);
  /** @param {string} role @param {XY[]} points */
  const member = (role, points) => ({ type: 'way', ref: nextId++, role, geometry: geometry(points) });
  const r = read([...holes(), {
    type: 'relation', id: 1, tags: { golf: 'fairway', type: 'multipolygon' },
    members: [member('outer', [a, b, c]), member('inner', spot(20, 120)), member('outer', box(60, 100, 40)), member('outer', [a, d, c])],
  }]);
  assert.deepEqual(r.map.features.map(f => [f.kind, f.points.length]), [['fairway', 4], ['fairway', 4]]);
});

test('shapes far from every hole are dropped, a large one around them stays', () => {
  const r = read([...holes(), way({ golf: 'green' }, spot(-200, 0)), way({ golf: 'green' }, spot(-300, 0)), way({ natural: 'wood' }, box(-3000, -3000, 9000))]);
  assert.deepEqual(r.map.features.map(f => f.kind), ['trees', 'green']);
});

test('lines lose points that nobody would miss and keep to the limits of the app', () => {
  /** @type {XY[]} */
  const lake = Array.from({ length: 9000 }, (_, i) => { const a = (i / 4500) * Math.PI, r = i % 2 ? 300 : 280; return [500 + r * Math.cos(a), 175 + r * Math.sin(a)]; });
  const straight = way({ golf: 'cartpath' }, Array.from({ length: 50 }, (_, i) => /** @type {XY} */ ([i * 10, (i % 2) / 10])));
  const many = Array.from({ length: 4100 }, (_, i) => way({ golf: 'bunker' }, spot((i % 100) * 10, Math.floor(i / 100) * 8)));
  const r = read([...holes(), way({ natural: 'water' }, lake), straight, ...many]);
  assert.equal(r.map.features.length, 4000);
  assert.ok(r.map.features.every(f => f.points.length <= 2000));
  assert.equal(r.map.features.find(f => f.kind === 'path')?.points.length, 2);
  passes(r);
});

test('broken elements are skipped', () => {
  const r = read([
    { type: 'way', id: 900001 }, null, { type: 'way', id: 900002, tags: { golf: 'hole', ref: '1' }, geometry: 'x' },
    { type: 'relation', id: 900003, tags: { golf: 'green' }, members: [null, { type: 'way', role: 'outer', geometry: [null, null] }] },
    { type: 'way', id: 900004, tags: { golf: 'constructor' }, geometry: geometry(spot(0, 0)) }, { type: 'way', id: 900005, tags: { golf: 5, natural: null }, geometry: geometry(spot(0, 0)) },
    ...holes(),
  ]);
  assert.equal(r.pars.length, 18);
  assert.deepEqual(r.map.features, []);
});

test('the course of the demo is complete and credits its sources', () => {
  const course = checkCourse(JSON.parse(JSON.stringify(makeCourse(demo))));
  assert.equal(course.holes.length, 18);
  assert.equal(course.holes.reduce((s, h) => s + h.par, 0), 70);
  assert.match(course.map?.credit ?? '', /OpenStreetMap/);
  assert.equal(course.map?.photo?.src, 'demo/stanford-photo.webp');
  // Lengths are for the back tees, lines may begin at a tee further forward.
  for (const h of course.holes) assert.ok(h.line && Math.abs(lengthOf(h.line) / (Number(h.length) * 0.9144) - 1) < 0.15);
});
