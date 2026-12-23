// Distances and lines on a patch of ground small enough to be flat.
// @ts-check

/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** Metres east and north of the origin of a plan. @typedef {[number, number]} XY */

const RADIUS = 6_371_008.8;
const RAD = Math.PI / 180;

/** Degrees the short way round the globe, for courses in Fiji. @param {number} lon */
const shortWay = lon => (lon > 180 ? lon - 360 : lon < -180 ? lon + 360 : lon);

/**
 * A flat plan around a point: turns longitude and latitude into metres and back.
 * Good to a few centimetres across a golf course.
 * @param {LonLat} origin
 */
export function planAround([lon0, lat0]) {
  const kx = RADIUS * RAD * Math.cos(lat0 * RAD), ky = RADIUS * RAD;
  return {
    /** @param {LonLat} p @returns {XY} */
    xy: ([lon, lat]) => [shortWay(lon - lon0) * kx, (lat - lat0) * ky],
    /** @param {XY} p @returns {LonLat} */
    lonLat: ([x, y]) => [shortWay(lon0 + x / kx), lat0 + y / ky],
  };
}

/** Metres between two points. @param {LonLat} a @param {LonLat} b */
export function distance(a, b) {
  const [x, y] = planAround(a).xy(b);
  return Math.hypot(x, y);
}

/** Length of a line in metres. @param {LonLat[]} line */
export const lengthOf = line => line.slice(1).reduce((s, p, k) => s + distance(line[k], p), 0);

/** Distance from a point to a segment, and the share of the segment at the closest point. @param {XY} p @param {XY} a @param {XY} b */
export function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const s = len2 ? Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return { d: Math.hypot(p[0] - a[0] - s * dx, p[1] - a[1] - s * dy), s };
}

/**
 * Closest point on a line: metres away from it, and the share of its length before that point.
 * @param {XY[]} line @param {XY} p
 */
export function toLine(line, p) {
  let best = { d: Infinity, part: 0 }, before = 0;
  const parts = [];
  for (let k = 1; k < line.length; k++) {
    const len = Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
    const { d, s } = toSegment(p, line[k - 1], line[k]);
    if (d < best.d) best = { d, part: before + s * len };
    parts.push(len);
    before += len;
  }
  return { d: best.d, part: before ? best.part / before : 0 };
}

/** The point a share of the way along a line, and the direction of the line there (radians, 0 is east). @param {XY[]} line @param {number} part */
export function pointAlong(line, part) {
  const lens = line.slice(1).map((p, k) => Math.hypot(p[0] - line[k][0], p[1] - line[k][1]));
  let left = Math.min(1, Math.max(0, part)) * lens.reduce((a, b) => a + b, 0);
  let k = 0;
  while (k < lens.length - 1 && left > lens[k]) left -= lens[k++];
  const a = line[k], b = line[k + 1] ?? a, s = lens[k] ? Math.min(1, left / lens[k]) : 0;
  return { point: /** @type {XY} */ ([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s]), angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/**
 * Metres from a golfer to the green: to its front edge, its middle and its back edge.
 * @param {LonLat} from @param {LonLat[]} green  the outline
 */
export function toGreen(from, green) {
  const edge = green.map(planAround(from).xy);
  const middle = edge.reduce((s, p) => [s[0] + p[0] / edge.length, s[1] + p[1] / edge.length], [0, 0]);
  return {
    front: Math.min(...edge.map((p, k) => toSegment([0, 0], p, edge[(k + 1) % edge.length]).d)),
    middle: Math.hypot(middle[0], middle[1]),
    back: Math.max(...edge.map(p => Math.hypot(p[0], p[1]))),
  };
}

/**
 * The hole somebody is standing on, judging by the nearest line of play. Good enough
 * for a marshal who can correct it. Groups are followed with core/locate.js instead.
 * @param {{line?: LonLat[]}[]} holes @param {LonLat} at
 * @returns {{hole: number, metres: number, part: number}|null}
 */
export function nearestHole(holes, at) {
  const plan = planAround(at);
  /** @type {{hole: number, metres: number, part: number}|null} */
  let best = null;
  holes.forEach((h, hole) => {
    if (!h.line || h.line.length < 2) return;
    const { d, part } = toLine(h.line.map(plan.xy), [0, 0]);
    if (!best || d < best.metres) best = { hole, metres: d, part };
  });
  return best;
}
