// Draws a course from the lines of its holes alone: a tee, a fairway and a green
// where they must be. For courses whose real shapes nobody has mapped yet. It
// invents nothing that a golfer would look for in vain, so no bunkers and no water.
// @ts-check
import { planAround } from './geo.js';

/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** @typedef {import('./types.d.ts').MapFeature} MapFeature */
/** @typedef {import('./geo.js').XY} XY */

const GREEN = 12, FAIRWAY = 15, ROUGH = 31;

/**
 * @param {{par: number, line?: LonLat[]}[]} holes
 * @returns {MapFeature[]}
 */
export function sketchMap(holes) {
  const first = holes.find(h => h.line)?.line?.[0];
  if (!first) return [];
  const plan = planAround(first);
  /** @type {{kind: MapFeature['kind'], points: XY[]}[]} */
  const shapes = [];
  holes.forEach((h, k) => {
    if (!h.line || h.line.length < 2) return;
    const line = evenly(rounded(h.line.map(plan.xy)));
    const n = line.length - 1, end = line[n];
    const wave = (/** @type {number} */ i, /** @type {number} */ side) => 1 + 0.16 * Math.sin(i * 0.9 + k * 2.1 + side * 1.7) + 0.08 * Math.sin(i * 0.37 + k + side);
    shapes.push({ kind: 'rough', points: band(line, 0, n, (i, s) => ROUGH * wave(i, s)) });
    if (h.par > 3) {
      const from = Math.round(n * (h.par > 4 ? 0.2 : 0.26)), to = Math.max(from + 2, n - 1);
      shapes.push({ kind: 'fairway', points: band(line, from, to, (i, s) => FAIRWAY * wave(i, s)) });
    }
    shapes.push({ kind: 'tee', points: box(line[0], line[1], 5, 11) });
    shapes.push({ kind: 'green', points: Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * 2 * Math.PI, r = GREEN * (1 + 0.14 * Math.sin(2 * a + k) + 0.07 * Math.sin(3 * a + k * 2));
      return /** @type {XY} */ ([end[0] + r * Math.cos(a), end[1] + r * Math.sin(a)]);
    }) });
  });
  const order = ['rough', 'fairway', 'tee', 'green'];
  return shapes.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .map(({ kind, points }) => ({ kind, points: points.map(p => /** @type {LonLat} */ (plan.lonLat(p).map(v => Number(v.toFixed(6))))) }));
}

/** Take the edge off the corners of a dogleg (Chaikin). @param {XY[]} line @returns {XY[]} */
function rounded(line) {
  for (let round = 0; round < 3 && line.length > 2; round++) {
    line = [line[0], ...line.slice(0, -1).flatMap((a, i) => {
      const b = line[i + 1], at = (/** @type {number} */ s) => /** @type {XY} */ ([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
      return i === 0 ? [at(0.75)] : i === line.length - 2 ? [at(0.25)] : [at(0.25), at(0.75)];
    }), line[line.length - 1]];
  }
  return line;
}

/** The same line with a point every twenty metres or so. @param {XY[]} line @returns {XY[]} */
function evenly(line) {
  const lens = line.slice(1).map((p, i) => Math.hypot(p[0] - line[i][0], p[1] - line[i][1]));
  const total = lens.reduce((a, b) => a + b, 0), n = Math.max(4, Math.round(total / 20));
  /** @type {XY[]} */
  const out = [];
  for (let k = 0, i = 0, before = 0; k <= n; k++) {
    const at = (total * k) / n;
    while (i < lens.length - 1 && before + lens[i] < at) before += lens[i++];
    const s = lens[i] ? Math.min(1, (at - before) / lens[i]) : 0, a = line[i], b = line[i + 1];
    out.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]);
  }
  return out;
}

/** A band along a part of a line, with round ends. @param {XY[]} line @param {number} from @param {number} to @param {(i: number, side: number) => number} half @returns {XY[]} */
function band(line, from, to, half) {
  const normal = (/** @type {number} */ i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  };
  const side = (/** @type {number} */ s) => Array.from({ length: to - from + 1 }, (_, k) => {
    const i = from + k, [nx, ny] = normal(i), taper = k === 0 || k === to - from ? 0.55 : 1, w = half(i, s) * taper * s;
    return /** @type {XY} */ ([line[i][0] + nx * w, line[i][1] + ny * w]);
  });
  return [...side(1), ...side(-1).reverse()];
}

/** @param {XY} at @param {XY} towards @param {number} half @param {number} long @returns {XY[]} */
function box(at, towards, half, long) {
  const d = Math.hypot(towards[0] - at[0], towards[1] - at[1]) || 1, u = [(towards[0] - at[0]) / d, (towards[1] - at[1]) / d];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => /** @type {XY} */ ([at[0] + (u[0] * a * long) / 2 - u[1] * b * half, at[1] + (u[1] * a * long) / 2 + u[0] * b * half]));
}
