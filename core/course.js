// The course: its holes, the orders they are played in, and how long each should take.
// @ts-check
import { isZone } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').Hole} Hole */
/** @typedef {import('./types.d.ts').Route} Route */
/** @typedef {import('./types.d.ts').Mode} Mode */
/** @typedef {import('./types.d.ts').LonLat} LonLat */

/**
 * Fewest minutes between two groups of four starting the same hole, for a par 3 of 140 yards.
 * On a par 3 the green has to be clear before the next group can play. On a
 * longer hole only the landing area does. That makes par 3s the narrow points.
 * Sources and doubts: docs/pace-model.md
 */
export const GAP_BY_PAR = { 3: 8.5, 4: 7.5, 5: 7 };

/** Minutes a group of four needs with nobody in the way, on a hole of average length. */
const PLAY_BY_PAR = { 3: 10, 4: 13, 5: 16 };
/** A goal people can meet on a busy day. */
const BUSY_DAY = 1.05;
/** Extra minutes when carts have to stay on the paths. */
export const PATH_ONLY_BY_PAR = { 3: 0.5, 4: 1, 5: 1.5 };

const asPar = (/** @type {number} */ par) => /** @type {3|4|5} */ (Math.min(5, Math.max(3, par)));

/** Minutes to play a hole. The length says more than the par, when it is known. @param {{par: number, length?: number|null}} hole @param {'yd'|'m'} units */
export function playMinutes(hole, units) {
  if (hole.length) return (hole.length * (units === 'm' ? 1.0936 : 1)) / 48 + 5.5;
  return PLAY_BY_PAR[asPar(hole.par)] + Math.max(0, hole.par - 5) * 3;
}

/**
 * Fewest minutes between two groups on a hole. On a par 3 it grows with the
 * length, because everybody has to walk to the green before the next can play.
 * @param {{par: number, length?: number|null}} hole @param {'yd'|'m'} units
 */
export function gapFor({ par, length }, units) {
  const gap = GAP_BY_PAR[asPar(par)];
  if (par > 3 || !length) return gap;
  const yards = length * (units === 'm' ? 1.0936 : 1);
  return Math.round(Math.min(10.5, Math.max(7.5, gap + (yards - 140) * 0.018)) * 2) / 2;
}
/** @param {number} par */
export const pathOnlyExtra = par => PATH_ONLY_BY_PAR[asPar(par)];

/**
 * Share a goal for the whole round among the holes, in whole minutes that add up exactly.
 * @param {{par: number, length?: number|null}[]} holes
 * @param {number} goal
 * @param {'yd'|'m'} [units]
 * @returns {number[]}
 */
export function shareGoal(holes, goal, units = 'yd') {
  const weight = holes.map(h => playMinutes(h, units));
  const total = weight.reduce((a, b) => a + b, 0);
  const exact = weight.map(w => (w / total) * goal);
  const mins = exact.map(Math.floor);
  let left = Math.round(goal) - mins.reduce((a, b) => a + b, 0);
  const byRemainder = exact.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; left > 0; k++, left--) mins[byRemainder[k % byRemainder.length][1]]++;
  return mins;
}

/**
 * Orders of play for a set of loops (usually nines).
 * @param {{name: string, holes: number[]}[]} loops
 * @returns {Route[]}
 */
export function routesFor(loops) {
  const count = (/** @type {number[]} */ h) => `${h.length} holes`;
  if (loops.length === 1) {
    const { holes } = loops[0];
    const once = { id: 'a', name: count(holes), holes };
    if (holes.length > 12) return [once];
    const twice = [...holes, ...holes];
    return [once, { id: 'aa', name: `${twice.length} holes, twice round`, holes: twice }];
  }
  const id = (/** @type {number} */ i) => String.fromCharCode(97 + i);
  /** @type {Route[]} */
  const pairs = [];
  const join = (/** @type {number} */ a, /** @type {number} */ b, /** @type {string} */ name) =>
    pairs.push({ id: id(a) + id(b), name, holes: [...loops[a].holes, ...loops[b].holes] });

  if (loops.length === 2) {
    const n = loops[0].holes.length + loops[1].holes.length;
    join(0, 1, `${n} holes`);
    join(1, 0, `${n} holes from ${loops[0].holes.length + 1}`);
  } else {
    // Three nines are played A+B, B+C, C+A. Four are two courses of two.
    const step = loops.length === 3 ? [[0, 1], [1, 2], [2, 0]] : [[0, 1], [2, 3], [1, 0], [3, 2]];
    for (const [a, b] of step) if (loops[a] && loops[b]) join(a, b, `${loops[a].name} and ${loops[b].name}`);
  }
  const singles = loops.map((l, i) => ({ id: id(i), name: `${l.name}, ${count(l.holes)}`, holes: l.holes }));
  return [...pairs, ...singles];
}

/**
 * Build a course from the few things a manager has to know.
 * @param {{
 *   name: string, tz: string, pars: number[], lengths?: (number|null)[], units?: 'yd'|'m',
 *   loops?: string[], goal?: {cart: number, walk: number}, interval?: number,
 *   lines?: (LonLat[]|undefined)[], map?: Course['map'],
 * }} o
 * @returns {Course}
 */
export function makeCourse(o) {
  const n = o.pars.length;
  const loopNames = o.loops ?? (n === 18 ? ['Front', 'Back'] : [n === 9 ? 'Nine' : 'Course']);
  const per = n / loopNames.length;
  if (!Number.isInteger(per)) throw new Error('Holes do not divide evenly into the loops.');
  const loops = loopNames.map((name, k) => ({ name, holes: Array.from({ length: per }, (_, i) => k * per + i) }));
  const routes = routesFor(loops);
  const many = loopNames.length > 2;
  const units = o.units ?? 'yd';
  const plain = o.pars.map((par, i) => ({ par, length: o.lengths?.[i] ?? null }));
  const goal = o.goal ?? defaultGoal(routes[0].holes.map(i => plain[i]), units);
  // The goal is for the main route. Holes outside it (a third nine) get the same rate.
  const sum = (/** @type {typeof plain} */ list) => list.reduce((t, h) => t + playMinutes(h, units), 0);
  const mins = shareGoal(plain, goal.cart * (sum(plain) / sum(routes[0].holes.map(i => plain[i]))), units);
  /** @type {Hole[]} */
  const holes = o.pars.map((par, i) => {
    return {
      label: many ? `${loopNames[Math.floor(i / per)][0].toUpperCase()}${(i % per) + 1}` : String(i + 1),
      par,
      length: o.lengths?.[i] ?? null,
      mins: mins[i],
      gap: gapFor(plain[i], units),
      ...(o.lines?.[i] ? { line: o.lines[i] } : {}),
    };
  });
  return {
    name: o.name, tz: o.tz, units,
    interval: o.interval ?? 10, goal, holes, routes,
    limits: { watch: 5, act: 10 }, assumeOnTime: true, keepNamesDays: 1, map: o.map ?? null,
  };
}

/**
 * A starting goal for a round, to the nearest five minutes. Walking and riding
 * take about the same time as long as carts may leave the path.
 * @param {{par: number, length?: number|null}[]} holes @param {'yd'|'m'} units
 */
export function defaultGoal(holes, units) {
  const goal = Math.round((holes.reduce((t, h) => t + playMinutes(h, units), 0) * BUSY_DAY) / 5) * 5;
  return { cart: goal, walk: goal };
}

/** Time par for every hole, for a way of getting round. @param {Course} c @param {Mode} mode @param {boolean} [pathOnly] carts have to stay on the paths */
export function minsPerHole(c, mode, pathOnly = false) {
  if (mode === 'walk') return c.holes.map(h => h.mins * (c.goal.walk / c.goal.cart));
  return c.holes.map(h => h.mins + (pathOnly ? pathOnlyExtra(h.par) : 0));
}

/**
 * The hole that decides how many groups an hour the course can take, and the
 * tee time interval it needs. Starting groups faster than this makes every
 * group a little later than the one before.
 * @param {Course} c
 */
export function narrowest(c) {
  const holes = [...new Set(c.routes[0].holes)];
  const hole = holes.reduce((a, b) => (c.holes[b].gap > c.holes[a].gap ? b : a));
  return { hole, gap: c.holes[hole].gap, interval: Math.ceil(c.holes[hole].gap + 1) };
}

/** @param {Course} c @param {string} id */
export const routeOf = (c, id) => c.routes.find(r => r.id === id) ?? c.routes[0];

/**
 * The holes a group plays, in order, beginning where they begin.
 * @param {Course} c @param {string} routeId @param {number} [from]
 */
export function pathOf(c, routeId, from = 0) {
  const { holes } = routeOf(c, routeId);
  return from ? [...holes.slice(from), ...holes.slice(0, from)] : holes;
}

/** @param {Course} c */
export const parOf = c => routeOf(c, '').holes.reduce((s, i) => s + c.holes[i].par, 0);

/** Middle of the course, for sunset and for the map. @param {Course} c @returns {LonLat|null} */
export function centreOf(c) {
  const pts = c.holes.flatMap(h => h.line ?? []);
  if (!pts.length) return null;
  const sum = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1]], [0, 0]);
  return [sum[0] / pts.length, sum[1] / pts.length];
}

/** Every hole has a line, so positions can be placed on it. @param {Course} c */
export const isMapped = c => c.holes.length > 0 && c.holes.every(h => (h.line?.length ?? 0) >= 2);

const str = (/** @type {unknown} */ v, /** @type {number} */ max, /** @type {string} */ what) => {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${what} is missing.`);
  return v.trim().slice(0, max);
};
const num = (/** @type {unknown} */ v, /** @type {number} */ lo, /** @type {number} */ hi, /** @type {string} */ what) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Error(`${what} must be between ${lo} and ${hi}.`);
  return v;
};
/** A colour and a picture that may be shown as they are. @param {any} raw */
function checkBrand(raw) {
  const color = /^#[0-9a-f]{6}$/i.test(raw?.color) ? raw.color.toLowerCase() : '#175e54';
  const logo = typeof raw?.logo === 'string' && raw.logo.length < 300_000 && (/^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(raw.logo) || isOwnFile(raw.logo)) ? raw.logo : null;
  return { color, logo };
}
/** A file that comes with the app, never another address. @param {unknown} v */
const isOwnFile = v => typeof v === 'string' && /^(assets|demo)\/[\w./-]+$/.test(v) && !v.includes('..');

const FEATURE_KINDS = ['course', 'fairway', 'green', 'tee', 'bunker', 'water', 'rough', 'trees', 'path', 'building'];

/** @param {unknown} v @param {number} max @returns {LonLat[]} */
function points(v, max) {
  if (!Array.isArray(v) || v.length > max) throw new Error('The map has a shape that cannot be read.');
  return v.map(p => {
    if (!Array.isArray(p) || p.length < 2) throw new Error('The map has a point that cannot be read.');
    return [num(p[0], -180, 180, 'Longitude'), num(p[1], -90, 90, 'Latitude')];
  });
}

/**
 * Check a course that came from a file or over the network and return a clean copy.
 * Throws an Error with a sentence a manager can act on.
 * @param {any} raw
 * @returns {Course}
 */
export function checkCourse(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('This is not a course file.');
  if (!Array.isArray(raw.holes) || raw.holes.length < 1 || raw.holes.length > 72) throw new Error('A course needs between 1 and 72 holes.');
  const holes = raw.holes.map((/** @type {any} */ h, /** @type {number} */ i) => {
    const n = `Hole ${i + 1}`;
    /** @type {Hole} */
    const hole = {
      label: str(h?.label, 6, `${n}: the label`),
      par: Math.round(num(h.par, 3, 7, `${n}: par`)),
      length: h.length == null ? null : num(h.length, 1, 1500, `${n}: length`),
      mins: num(h.mins, 3, 60, `${n}: minutes`),
      gap: num(h.gap ?? gapFor(h, raw.units === 'm' ? 'm' : 'yd'), 2, 30, `${n}: minutes between groups`),
    };
    if (h.line) hole.line = points(h.line, 200);
    return hole;
  });
  if (!Array.isArray(raw.routes) || !raw.routes.length || raw.routes.length > 24) throw new Error('A course needs at least one route.');
  const routes = raw.routes.map((/** @type {any} */ r) => {
    if (!Array.isArray(r?.holes) || !r.holes.length || r.holes.length > 72) throw new Error('A route needs holes.');
    return {
      id: str(r.id, 24, 'Route id'),
      name: str(r.name, 60, 'Route name'),
      holes: r.holes.map((/** @type {unknown} */ i) => {
        const k = num(i, 0, holes.length - 1, 'A hole on a route');
        if (!Number.isInteger(k)) throw new Error('A route points at a hole that does not exist.');
        return k;
      }),
    };
  });
  const tz = str(raw.tz, 60, 'Time zone');
  if (!isZone(tz)) throw new Error(`"${tz}" is not a time zone.`);
  const watch = num(raw.limits?.watch ?? 5, 1, 60, 'Minutes before a group is watched');
  /** @type {Course} */
  const course = {
    name: str(raw.name, 80, 'The course name'), tz,
    units: raw.units === 'm' ? 'm' : 'yd',
    interval: num(raw.interval ?? 10, 4, 30, 'Minutes between tee times'),
    goal: {
      cart: num(raw.goal?.cart, 10, 900, 'The goal with carts'),
      walk: num(raw.goal?.walk, 10, 900, 'The goal for walkers'),
    },
    holes, routes,
    limits: { watch, act: num(raw.limits?.act ?? 10, watch, 90, 'Minutes before a visit') },
    assumeOnTime: raw.assumeOnTime !== false,
    keepNamesDays: Math.round(num(raw.keepNamesDays ?? 1, 0, 365, 'Days to keep names')),
    map: null,
  };
  if (raw.map) {
    if (!Array.isArray(raw.map.features) || raw.map.features.length > 4000) throw new Error('The map is too large.');
    course.map = {
      credit: typeof raw.map.credit === 'string' ? raw.map.credit.slice(0, 200) : '',
      features: raw.map.features.map((/** @type {any} */ f) => {
        if (!FEATURE_KINDS.includes(f?.kind)) throw new Error('The map has a shape of an unknown kind.');
        return { kind: f.kind, points: points(f.points, 2000) };
      }),
      ...(raw.map.sketched ? { sketched: true } : {}),
    };
    const { photo } = raw.map;
    if (photo && isOwnFile(photo.src)) {
      const [sw, ne] = points([photo.sw, photo.ne], 2);
      course.map.photo = { src: photo.src, sw, ne, credit: String(photo.credit ?? '').slice(0, 200) };
    }
  }
  if (raw.brand) course.brand = checkBrand(raw.brand);
  if (raw.demo) course.demo = true;
  return course;
}
