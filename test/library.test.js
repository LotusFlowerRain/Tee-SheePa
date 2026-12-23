// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkCourse, isMapped, makeCourse } from '../core/course.js';
import { fileOf, readIndex, readSite, searchCourses } from '../core/library.js';
import { sketchMap } from '../core/sketch.js';

const read = (/** @type {string} */ name) => JSON.parse(readFileSync(new URL(`../courses/${name}`, import.meta.url), 'utf8'));
const entries = readIndex(read('index.json'));
const first = (/** @type {string} */ text) => { const [e] = searchCourses(entries, text); return e && `${e.name}, ${e.where}`; };

test('courses are found the way people type them', () => {
  assert.match(first('stanford'), /^Stanford University Golf Course, Stanford, California/);
  assert.match(first('Stanford golf course'), /^Stanford University/);
  assert.match(first('pebble beach golf links'), /^Pebble Beach Golf Course/);
  assert.match(first('torrey pines san diego'), /^Torrey Pines/);
  assert.match(first('BETHPAGE'), /^Bethpage/i);
  assert.match(first('sweetens cove'), /^Sweetens Cove/);
  assert.match(first('kobenhavn golf') ?? '', /benhavn/);
});

test('nothing typed, or nothing that exists, finds nothing', () => {
  assert.deepEqual(searchCourses(entries, ''), []);
  assert.deepEqual(searchCourses(entries, 'x'), []);
  assert.deepEqual(searchCourses(entries, 'qqqq zzzz'), []);
});

test('a course from the library becomes a course that works', () => {
  const [e] = searchCourses(entries, 'stanford university');
  const [c] = readSite(read(fileOf(e)), e.id);
  assert.deepEqual(c.pars, [5, 4, 3, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 3, 4]);
  const course = checkCourse(makeCourse({ ...c, tz: 'America/Los_Angeles' }));
  assert.ok(isMapped(course));
  const shapes = sketchMap(course.holes);
  assert.equal(shapes.filter(s => s.kind === 'green').length, 18);
  assert.equal(shapes.filter(s => s.kind === 'fairway').length, 13, 'a par 3 has none');
  checkCourse({ ...course, map: { credit: 'x', features: shapes, sketched: true } });
});

test('every course in the library can be used', () => {
  // A hundred spread over the world, all of them would take too long here.
  for (let k = 7; k < entries.length; k += Math.floor(entries.length / 100)) {
    const e = entries[k], sites = readSite(read(fileOf(e)), e.id);
    assert.ok(sites.length > 0, e.name);
    for (const s of sites) if (s.pars.length % (s.loops?.length ?? 1) === 0) checkCourse(makeCourse({ ...s, tz: 'UTC' }));
  }
});

test('holes without a line are left out of the sketch', () => {
  assert.deepEqual(sketchMap([{ par: 4 }]), []);
  assert.equal(sketchMap([{ par: 4 }, { par: 3, line: [[0, 51], [0, 51.001]] }]).length, 3);
});
