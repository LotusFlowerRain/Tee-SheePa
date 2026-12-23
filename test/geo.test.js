// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance, lengthOf, nearestHole, planAround, pointAlong, toLine } from '../core/geo.js';

/** @typedef {import('../core/types.d.ts').LonLat} LonLat */
const near = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ by) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`);

test('distances match known ones', () => {
  near(distance([0, 51], [0, 51.001]), 111.2, 0.1);
  near(distance([-121.95, 36.57], [-121.951, 36.57]), 89.3, 0.2);
  near(lengthOf([[0, 51], [0, 51.001], [0, 51.002]]), 222.4, 0.2);
});

test('a plan turns points into metres and back', () => {
  const plan = planAround([-121.95, 36.57]);
  const p = /** @type {LonLat} */ ([-121.9432, 36.5751]);
  const back = plan.lonLat(plan.xy(p));
  near(back[0], p[0], 1e-9); near(back[1], p[1], 1e-9);
});

test('a course on both sides of the date line is one course', () => {
  near(distance([179.9995, -17], [-179.9995, -17]), 106.3, 0.5);
  const plan = planAround([179.9995, -17]), [lon] = plan.lonLat([200, 0]);
  near(lon, -179.9986, 0.0003);
});

test('closest point on a line, and a point along it', () => {
  const line = /** @type {[number, number][]} */ ([[0, 0], [100, 0], [100, 100]]);
  assert.deepEqual(toLine(line, [50, 20]), { d: 20, part: 0.25 });
  assert.deepEqual(pointAlong(line, 0.75).point, [100, 50]);
  near(pointAlong(line, 0.75).angle, Math.PI / 2, 1e-9);
  assert.deepEqual(pointAlong(line, 2).point, [100, 100]);
});

test('the hole somebody stands on', () => {
  const holes = [{ line: /** @type {LonLat[]} */ ([[0, 51], [0, 51.003]]) }, {}, { line: /** @type {LonLat[]} */ ([[0.001, 51.003], [0.001, 51]]) }];
  const hit = nearestHole(holes, [0.0009, 51.001]);
  assert.equal(hit?.hole, 2);
  near(hit?.part ?? 0, 2 / 3, 0.01);
  assert.equal(nearestHole([{}], [0, 51]), null);
});
