// Real maps from OpenStreetMap: the questions to ask its Overpass service, and
// how to turn an answer into holes in playing order and shapes to draw. Volunteers
// map golf courses in many ways, so whatever had to be guessed is said in a
// warning that the manager can check. This file never goes to the network itself.
// @ts-check
import { planAround, pointAlong, toLine, toSegment } from './geo.js';

/** @typedef {import('./types.d.ts').CourseMap} CourseMap */
/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** @typedef {import('./types.d.ts').MapFeature} MapFeature */
/** @typedef {import('./geo.js').XY} XY */
/** @typedef {MapFeature['kind']} Kind */
/** @typedef {{lat: number, lon: number}} LatLon */
/** @typedef {{type: string, role?: string, geometry?: (LatLon|null)[]}} Member */
/** @typedef {{type: string, id: number, tags?: Record<string, string>, geometry?: (LatLon|null)[], members?: Member[], lat?: number, lon?: number, center?: LatLon}} Element */
/** Reads the points of something in metres on the plan. @typedef {(e: {geometry?: (LatLon|null)[]}) => XY[]} ToPlan */
/** A shape in metres on the plan. @typedef {{kind: Kind, points: XY[]}} Shape */
/** @typedef {{id: string, name: string, rings: XY[][], area: number, par: number|null}} Outline */
/** A length as it was written, the unit is null when nobody said. @typedef {{value: number, unit: 'yd'|'m'|null}} Written */
/** One line on the map with everything known about it. `n` is null without a number. @typedef {{n: number|null, key: string, line: XY[], par: number|null, written: Written|null, outline: Outline|null}} HoleLine */
/** Holes that belong together, by number. @typedef {{key: string, holes: Map<number, HoleLine>, total: number, guessed: number[], loops: string[]|null}} HoleSet */

export const CREDIT = '© OpenStreetMap contributors';

const UNNAMED = 'Unnamed course';
const YARD = 0.9144;
/** A hole up to this many metres is a par 3, and a par 4. */
const PAR_3_UP_TO = 235, PAR_4_UP_TO = 430;
/** Shapes further from the holes than this are left out. */
const NEARBY = 250;
/** How far a line may move when it is simplified. */
const TOLERANCE = 0.4;
/** No hole is longer, such a line is a mistake on the map. */
const LONGEST_HOLE = 1200;
/** Nobody walks further than this from a green to the next tee. */
const LONGEST_WALK = 800;
/** The limits of checkCourse(). */
const MAX_SHAPES = 4000, MAX_POINTS = 2000, MAX_LINE_POINTS = 200;

/** What is drawn for each kind of golf area. There is no kind for a driving range, it is mown grass off the course. @type {Record<string, Kind>} */
const GOLF_KIND = {
  fairway: 'fairway', green: 'green', tee: 'tee', bunker: 'bunker', rough: 'rough', driving_range: 'rough',
  water_hazard: 'water', lateral_water_hazard: 'water', cartpath: 'path', path: 'path', clubhouse: 'building',
};
/** @type {Record<string, Kind>} */
const NATURAL_KIND = { sand: 'bunker', water: 'water', wood: 'trees', tree_row: 'trees' };
/** Drawn in this order. @type {Kind[]} */
const ORDER = ['course', 'rough', 'trees', 'water', 'fairway', 'tee', 'green', 'bunker', 'building', 'path'];

// Questions

const num = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => {
  if (!Number.isFinite(v)) throw new Error('This place cannot be read, please choose it again.');
  return Number(Math.min(hi, Math.max(lo, v)).toFixed(6));
};

/**
 * Overpass query that finds golf courses by name or around a place.
 * @param {{name: string}|{around: LonLat, metres: number}} what
 */
export function coursesQuery(what) {
  let filter;
  if ('around' in what) {
    filter = `(around:${num(what.metres, 100, 50_000)},${num(what.around[1], -90, 90)},${num(what.around[0], -180, 180)})`;
  } else {
    // "Stanford Golf Course" has to find "Stanford University Golf Course", so
    // every word is looked for on its own, and words that all courses share do
    // not count. Anything but a letter or digit becomes "any character", which
    // leaves nothing that could end the string or change the query.
    const words = what.name.slice(0, 80).split(/\s+/).map(w => w.replace(/[^\p{L}\p{M}\p{N}]/gu, '.')).filter(w => /[^.]/.test(w)).slice(0, 8);
    const telling = words.filter(w => !/^(golf|course|club|links|country|the|of|and|at)$/i.test(w));
    const use = telling.length ? telling : words;
    if (!use.length) throw new Error('Type the name of the course.');
    filter = use.map(w => `["name"~"${w}",i]`).join('');
  }
  return `[out:json][timeout:25][maxsize:33554432];\nnwr["leisure"="golf_course"]${filter};\nout tags center 60;`;
}

/**
 * Overpass query that fetches one course with everything golf on it. The
 * outline of the course comes first in the answer, readCourse() relies on it.
 * @param {{type: string, id: number}} course
 */
export function courseQuery({ type, id }) {
  if (!['node', 'way', 'relation'].includes(type) || !Number.isSafeInteger(id) || id <= 0) throw new Error('This course cannot be looked up, please search for it again.');
  const golf = `["golf"~"^(hole|${Object.keys(GOLF_KIND).join('|')})$"]`;
  const natural = `["natural"~"^(${Object.keys(NATURAL_KIND).join('|')})$"]`;
  const both = (/** @type {string} */ filter) => `  way${filter};\n  relation${filter};\n`;
  // A course that is only a dot on the map has no inside. An outline has, and
  // holes that stick out of it are close to its edge.
  const around = type === 'node' ? '(around.course:1200)' : '(around.course:60)';
  return `[out:json][timeout:60][maxsize:67108864];
${type}(${id})->.course;
.course out geom;
.course map_to_area->.inside;
(
${both(`${golf}(area.inside)`)}${both(`${golf}${around}`)}${both(`${natural}(area.inside)`)}${both(`["leisure"="golf_course"]${around}`)});
out geom qt;`;
}

// Answers

/** The elements of an answer, each one once. @param {any} answer @returns {Element[]} */
function elementsOf(answer) {
  if (!Array.isArray(answer?.elements)) throw new Error('The map service did not send a map, please try again in a minute.');
  // An answer that was cut short says so in a remark and looks fine otherwise.
  if (typeof answer.remark === 'string' && /error|timed out/i.test(answer.remark)) throw new Error('The map service was too busy to send the whole map, please try again in a minute.');
  const seen = new Map();
  for (const e of answer.elements) if (e && typeof e === 'object' && !seen.has(`${e.type}${e.id}`)) seen.set(`${e.type}${e.id}`, e);
  return [...seen.values()];
}

const tag = (/** @type {Element} */ e, /** @type {string} */ key) => {
  const v = e.tags?.[key];
  return typeof v === 'string' ? v.trim() : '';
};
const isPoint = (/** @type {any} */ p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);
/** Points outside the area that was asked for come as null. @param {{geometry?: (LatLon|null)[]}} e */
const pointsOf = e => /** @type {LatLon[]} */ (Array.isArray(e.geometry) ? e.geometry.filter(isPoint) : []);
/** The ways that make up the outside of a relation. @param {Element} e */
const outerOf = e => (Array.isArray(e.members) ? e.members.filter(m => m?.type === 'way' && m.role !== 'inner') : []);

/**
 * The courses in the answer to coursesQuery().
 * @param {any} answer
 * @returns {{type: string, id: number, name: string, centre: LonLat}[]}
 */
export function listCourses(answer) {
  return elementsOf(answer).flatMap(e => {
    const at = e.center ?? e;
    if (tag(e, 'leisure') !== 'golf_course' || !isPoint(at)) return [];
    return [{ type: e.type, id: e.id, name: tag(e, 'name') || UNNAMED, centre: /** @type {LonLat} */ ([at.lon, at.lat]) }];
  });
}

/** The address of the course's website, when the map knows it. @param {any} answer @returns {string|null} */
export function siteIn(answer) {
  const { tags = {} } = elementsOf(answer).find(e => tag(e, 'leisure') === 'golf_course') ?? {};
  return tags.website ?? tags['contact:website'] ?? tags.url ?? null;
}

/**
 * Read the answer to courseQuery().
 *
 * A site can have several courses. The one that was asked for wins, then the one
 * with the most holes, then the longest. `courses` lists them all, and giving one
 * of those names as `wanted` picks it. Without holes on the map `pars` is empty.
 * An inner ring, such as an island, is not cut out of its shape.
 * @param {any} answer
 * @param {string} [wanted]
 */
export function readCourse(answer, wanted = '') {
  const elements = elementsOf(answer);
  const origin = elements.flatMap(e => [e, ...outerOf(e)]).flatMap(pointsOf)[0];
  if (!origin) throw new Error('There is no map of this course yet.');
  const plan = planAround([origin.lon, origin.lat]);
  /** @type {ToPlan} */
  const xy = e => pointsOf(e).map(p => plan.xy([p.lon, p.lat]));

  const outlines = outlinesOf(elements, xy);
  const shapes = elements.flatMap(e => shapesOf(e, xy));
  const holes = holeLines(elements, xy, shapes, outlines);
  const sets = holeSets(holes, shapes);

  const asked = elements[0].tags?.leisure === 'golf_course' ? outlines.find(o => o.id === elements[0].type + elements[0].id) : undefined;
  const names = setNames(sets, outlines);
  const nameOf = (/** @type {HoleSet} */ s) => /** @type {string} */ (names.get(s));
  const rank = (/** @type {HoleSet} */ s) => [
    Number(wanted !== '' && nameOf(s) === wanted), Number(asked !== undefined && isIn(s, asked)),
    // A gap counts double: seventeen holes of eighteen beat a complete nine, twelve do not.
    s.holes.size - 2 * (s.total - s.holes.size), metresOf(s),
  ];
  const ranked = sets.map(s => ({ s, r: rank(s) })).sort((a, b) => b.r.map((v, i) => v - a.r[i]).find(d => d !== 0) ?? 0).map(x => x.s);

  const set = ranked[0];
  const lines = set ? [...set.holes.values()].map(h => h.line) : [];
  const home = set ? new Set([...set.holes.values()].map(h => h.outline)) : asked ? [asked] : outlines;
  for (const o of home) for (const points of o?.rings ?? []) shapes.push({ kind: 'course', points });
  /** @type {CourseMap} */
  const map = { features: featuresOf(shapes, lines, plan), credit: CREDIT };
  if (!set) {
    return {
      name: (asked ?? outlines.find(o => o.name))?.name ?? '', pars: [], lengths: [], units: unitsAt([origin.lon, origin.lat]), lines: [], loops: undefined, map, courses: [],
      warnings: [`The map has ${holes.length ? 'too few' : 'no'} holes for this course, please type in the pars yourself.`],
    };
  }

  const round = (/** @type {XY[]} */ line) => rounded(limit(line, MAX_LINE_POINTS), plan);
  const { pars, lengths, units, warnings } = scorecard(set, unitsAt([origin.lon, origin.lat]));
  const others = ranked.slice(1).map(s => ({ name: nameOf(s), holes: s.holes.size }));
  const site = `${homeOf(set)?.name}, `;
  if (asked && !isIn(set, asked)) warnings.push(`The map has too few holes for ${asked.name || UNNAMED}, so this is ${nameOf(set)}.`);
  if (others.length) warnings.push(`The map also has ${listed(others.map(o => `${o.name.replace(site, '')} (${o.holes} holes)`))}. This is ${nameOf(set)}.`);
  return {
    name: nameOf(set), pars, lengths, units,
    lines: pars.map((_, i) => { const h = set.holes.get(i + 1); return h && round(h.line); }),
    loops: set.loops ?? undefined, map, courses: ranked.map(s => ({ name: nameOf(s), holes: s.holes.size })), warnings,
  };
}

// Shapes

/** @param {XY} a @param {XY} b */
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** @param {XY[]} line */
const metres = line => line.slice(1).reduce((s, p, k) => s + apart(line[k], p), 0);
/** @param {XY[]} line */
const isRing = line => line.length > 3 && apart(line[0], line[line.length - 1]) < 0.01;

/** Is a point inside a ring? @param {XY[]} ring @param {XY} p */
function inside(ring, [x, y]) {
  let is = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) is = !is;
  }
  return is;
}

/** An outline holds the middle of a line. @param {Outline} o @param {XY[]} line */
const covers = (o, line) => o.rings.some(r => inside(r, pointAlong(line, 0.5).point));

/** @param {XY[]} ring */
const areaOf = ring => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

/** Rings from ways that may each be only a part of one. @param {XY[][]} ways @returns {XY[][]} */
function stitch(ways) {
  const open = ways.filter(w => w.length > 1);
  const rings = [];
  while (open.length) {
    let line = /** @type {XY[]} */ (open.pop());
    while (!isRing(line)) {
      const end = line[line.length - 1];
      const k = open.findIndex(w => apart(w[0], end) < 0.01 || apart(w[w.length - 1], end) < 0.01);
      if (k < 0) break;
      const [next] = open.splice(k, 1);
      line = [...line, ...(apart(next[0], end) < 0.01 ? next : [...next].reverse()).slice(1)];
    }
    rings.push(line);
  }
  return rings;
}

/** The lines or outer rings of an element. @param {Element} e @param {ToPlan} xy */
const linesOf = (e, xy) => (e.type === 'relation' ? stitch(outerOf(e).map(xy)) : [xy(e)]);

/** A row of trees or a ditch is mapped as a line and drawn as a narrow strip. @param {XY[]} line @param {number} half @returns {XY[]} */
function strip(line, half) {
  const side = (/** @type {number} */ s) => line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], d = apart(a, b) || 1;
    return /** @type {XY} */ ([p[0] - (s * half * (b[1] - a[1])) / d, p[1] + (s * half * (b[0] - a[0])) / d]);
  });
  return [...side(1), ...side(-1).reverse()];
}

/** @param {Element} e @param {ToPlan} xy @returns {Shape[]} */
function shapesOf(e, xy) {
  const golf = tag(e, 'golf'), natural = tag(e, 'natural');
  const kind = Object.hasOwn(GOLF_KIND, golf) ? GOLF_KIND[golf] : Object.hasOwn(NATURAL_KIND, natural) ? NATURAL_KIND[natural] : null;
  if (!kind) return [];
  return linesOf(e, xy).filter(line => line.length > 1).map(points => {
    if (kind === 'path') return { kind, points };
    if ((kind === 'water' || kind === 'trees') && !isRing(points)) return { kind, points: strip(points, kind === 'trees' ? 4 : 1.5) };
    return { kind, points: isRing(points) ? points.slice(0, -1) : points };
  });
}

/** @param {Element[]} elements @param {ToPlan} xy @returns {Outline[]} */
function outlinesOf(elements, xy) {
  return elements.filter(e => tag(e, 'leisure') === 'golf_course' && e.type !== 'node').map(e => {
    const rings = linesOf(e, xy).filter(isRing).map(r => r.slice(0, -1));
    const par = /^\d\d$/.test(tag(e, 'golf:par')) ? Number(tag(e, 'golf:par')) : null;
    return { id: e.type + e.id, name: tag(e, 'name'), rings, area: rings.reduce((s, r) => s + areaOf(r), 0), par };
  });
}

/** Leave out points that do not change the look of a line (Douglas and Peucker). @param {XY[]} line @param {number} tolerance @returns {XY[]} */
function simplify(line, tolerance) {
  const keep = new Set([0, line.length - 1]);
  const spans = [[0, line.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [a, b] = span;
    let far = tolerance, at = 0;
    for (let i = a + 1; i < b; i++) {
      const { d } = toSegment(line[i], line[a], line[b]);
      if (d > far) { far = d; at = i; }
    }
    if (at) { keep.add(at); spans.push([a, at], [at, b]); }
  }
  return line.filter((_, i) => keep.has(i));
}

/** Simplify until a line has few enough points. @param {XY[]} line @param {number} max */
function limit(line, max) {
  let out = simplify(line, TOLERANCE);
  for (let t = TOLERANCE * 2; out.length > max; t *= 2) out = simplify(line, t);
  return out;
}

/** Six decimals are eleven centimetres. @param {XY[]} line @param {ReturnType<typeof planAround>} plan @returns {LonLat[]} */
function rounded(line, plan) {
  const six = (/** @type {number} */ v) => Number(v.toFixed(6));
  return line.map(p => /** @type {LonLat} */ (plan.lonLat(p).map(six))).filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
}

/** Metres from a shape to the nearest hole, or Infinity when that is too far to matter. @param {XY[]} points @param {XY[][]} lines */
function awayFrom(points, lines) {
  let best = Infinity;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  for (const line of lines) {
    if (line.every(p => p[0] < box[0] - NEARBY) || line.every(p => p[0] > box[2] + NEARBY) || line.every(p => p[1] < box[1] - NEARBY) || line.every(p => p[1] > box[3] + NEARBY)) continue;
    // A large wood or the outline can surround a hole and have all its corners far away.
    if (inside(points, line[0])) return 0;
    for (const p of points) best = Math.min(best, toLine(line, p).d);
  }
  return best <= NEARBY ? best : Infinity;
}

/** The shapes worth drawing, in drawing order. Without any holes all of them are. @param {Shape[]} shapes @param {XY[][]} lines @param {ReturnType<typeof planAround>} plan @returns {MapFeature[]} */
function featuresOf(shapes, lines, plan) {
  const near = shapes
    .map(s => ({ ...s, away: lines.length ? awayFrom(s.points, lines) : 0 }))
    .filter(s => s.away < Infinity)
    .sort((a, b) => a.away - b.away)
    .map(({ kind, points }) => {
      if (kind === 'path') return { kind, points: rounded(limit(points, MAX_POINTS), plan) };
      const ring = rounded(limit([...points, points[0]], MAX_POINTS), plan);
      return { kind, points: ring.slice(0, -1) };
    })
    .filter(f => f.points.length >= (f.kind === 'path' ? 2 : 3));
  return near.slice(0, MAX_SHAPES).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

// Holes

/**
 * The number of a hole and the name of its course, from "7", "Black - 1", "A3",
 * "1 South", "West Hole 2" or "L'Albatros, Trou n°4".
 * @param {Element} e
 * @param {boolean} twice  "3/12" means the same hole is the third and the twelfth
 */
function numberOf(e, twice) {
  const said = tag(e, 'golf:course:name') || tag(e, 'course:name');
  const ref = tag(e, 'ref'), name = tag(e, 'name');
  const words = (/** @type {string} */ s) => s.replace(/\b(hole|trou|loch|hoyo|buca|no|nr)\b|n°|[^\p{L}\p{M}\p{N}' ]/giu, ' ').replace(/\s+/g, ' ').trim();
  const pair = /^(\d{1,2})\s*\/\s*(\d{1,2})$/.exec(ref);
  if (pair && !twice) return { n: Number(pair[1]), key: said || `${pair[2]} holes` };
  const inRef = /\d{1,2}/.exec(ref), inName = /^(\D*)(\d{1,2})(?!\d)/.exec(name);
  const n = inRef ? Number(inRef[0]) : inName ? Number(inName[2]) : null;
  const fromRef = inRef ? words(ref.replace(/[\d/]+/g, ' ')) : words(ref);
  const fromName = inName && Number(inName[2]) === n ? words(inName[1]) : '';
  return { n: n !== null && twice ? ((n - 1) % 9) + 1 : n, key: said || fromRef || fromName };
}

/** The longest tee among the length tags, or the length in the description. @param {Element} e @returns {Written|null} */
function writtenLength(e) {
  /** @type {Written[]} */
  const all = [];
  const read = (/** @type {string} */ text, /** @type {RegExp} */ form) => {
    for (const m of text.matchAll(form)) {
      const value = Number(m[1]);
      if (value >= 30 && value <= 900) all.push({ value, unit: !m[2] ? null : /^y/i.test(m[2]) ? 'yd' : 'm' });
    }
  };
  for (const key of Object.keys(e.tags ?? {})) if (/^(dist|distance|length)(:|$)/.test(key)) read(tag(e, key), /(\d+(?:\.\d+)?)\s*(yd|yard|m)?/gi);
  if (!all.length) read(tag(e, 'description'), /\b(\d{2,3})\s*(yd|yard|m\b|met)/gi);
  const inMetres = (/** @type {Written} */ w) => w.value * (w.unit === 'yd' ? YARD : 1);
  return all.sort((a, b) => inMetres(b) - inMetres(a))[0] ?? null;
}

/**
 * All hole lines from tee to green, each hole once.
 * @param {Element[]} elements @param {ToPlan} xy @param {Shape[]} shapes @param {Outline[]} outlines
 */
function holeLines(elements, xy, shapes, outlines) {
  const mapped = elements.filter(e => tag(e, 'golf') === 'hole' && e.type === 'way');
  // "3/18" is hole 3 of 18 on some maps, "3/12" a nine that is played twice on others.
  const twice = mapped.filter(e => { const m = /^(\d+)\s*\/\s*(\d+)$/.exec(tag(e, 'ref')); return m && Number(m[2]) - Number(m[1]) === 9; }).length > mapped.length / 2;
  const greens = shapes.filter(s => s.kind === 'green'), tees = shapes.filter(s => s.kind === 'tee');
  /** @type {HoleLine[]} */
  const holes = [];
  for (const e of mapped) {
    const line = xy(e);
    // A ring is the ground a hole covers, it does not say where the tee is.
    if (line.length < 2 || metres(line) < 20 || isRing(line)) continue;
    const par = Number(/^\d(?!\d)/.exec(tag(e, 'par'))?.[0]);
    const outline = outlines.filter(o => covers(o, line)).sort((a, b) => a.area - b.area)[0] ?? null;
    holes.push({ ...numberOf(e, twice), line: fromTee(line, tees, greens), par: par >= 3 && par <= 7 ? par : null, written: writtenLength(e), outline });
  }
  return onlyOnce(joinParts(holes)).filter(h => metres(h.line) <= LONGEST_HOLE);
}

/**
 * Turn a line round that was drawn from the green to the tee. A tee is often
 * next to the green of the hole before and many greens are not mapped, so only
 * an end that lies on a green or a tee counts, not one that is close.
 * @param {XY[]} line @param {Shape[]} tees @param {Shape[]} greens
 */
function fromTee(line, tees, greens) {
  const start = line[0], end = line[line.length - 1];
  const on = (/** @type {XY} */ p, /** @type {Shape[]} */ list) => list.some(s => inside(s.points, p) || toLine([...s.points, s.points[0]], p).d < 5);
  if (on(end, greens)) return line;
  return on(start, greens) || (on(end, tees) && !on(start, tees)) ? [...line].reverse() : line;
}

/** @param {HoleLine} h */
const teeOf = h => h.line[0];
/** @param {HoleLine} h */
const greenOf = h => h.line[h.line.length - 1];
/** @param {HoleLine} a @param {HoleLine} b */
const sameNumber = (a, b) => a !== b && a.n !== null && a.n === b.n && a.key === b.key;
/** What two lines of one hole say together. @param {HoleLine} a @param {HoleLine} b @param {XY[]} line @returns {HoleLine} */
const together = (a, b, line) => ({ ...a, line, par: a.par ?? b.par, written: (a.written?.value ?? 0) >= (b.written?.value ?? 0) ? a.written : b.written });

/** Put a hole together that was drawn in two parts, from the tee and on to the green. @param {HoleLine[]} holes */
function joinParts(holes) {
  const used = new Set();
  const joined = holes.map(a => {
    const b = holes.find(x => sameNumber(a, x) && apart(greenOf(a), teeOf(x)) < 15);
    if (!b) return a;
    used.add(b);
    return together(a, b, [...a.line, ...b.line.slice(1)]);
  });
  return joined.filter(h => !used.has(h));
}

/** Drop the second line of a hole that was mapped twice, and keep the longer one. @param {HoleLine[]} holes */
function onlyOnce(holes) {
  /** @type {HoleLine[]} */
  const kept = [];
  for (const h of [...holes].sort((a, b) => metres(b.line) - metres(a.line))) {
    // Two courses can end on the same green, so the tee has to lie on the line as well.
    const k = kept.findIndex(x => sameNumber(x, h) && apart(greenOf(x), greenOf(h)) < 30 && toLine(x.line, teeOf(h)).d < 40);
    if (k < 0) kept.push(h);
    else kept[k] = together(kept[k], h, kept[k].line);
  }
  return kept;
}

/** Walk from one hole to a later one. Crossing into another course counts as a detour. @param {HoleLine} a @param {HoleLine} b */
const walk = (a, b) => apart(greenOf(a), teeOf(b)) + (a.outline === b.outline ? 0 : 300);

/** @template T @param {T[]} list @param {(t: T) => unknown} by */
const mostCommon = (list, by) => [...Map.groupBy(list, by)].sort((a, b) => b[1].length - a[1].length)[0]?.[0];
/** The outline most holes of a set lie in. @param {HoleSet} s @returns {Outline|null} */
const homeOf = s => /** @type {Outline|null} */ (mostCommon([...s.holes.values()], h => h.outline));
/** Most holes of a set lie inside an outline, which can be larger than their own. @param {HoleSet} s @param {Outline} o */
const isIn = (s, o) => [...s.holes.values()].filter(h => covers(o, h.line)).length * 2 > s.holes.size;
/** @param {HoleSet} s */
const metresOf = s => [...s.holes.values()].reduce((t, h) => t + metres(h.line), 0);

/** @param {HoleSet} s @param {Outline[]} outlines */
function setName(s, outlines) {
  const site = homeOf(s)?.name || (outlines.length === 1 ? outlines[0].name : '');
  // "18 holes" tells two sets apart on the map, nobody calls the course that.
  const key = /^\d/.test(s.key) && site ? '' : s.key;
  if (!key || !site) return key || site || UNNAMED;
  return ` ${site} `.toLowerCase().includes(` ${key} `.toLowerCase()) ? site : `${site}, ${key}`;
}

/** A name of its own for each set, so that a manager can choose. @param {HoleSet[]} sets @param {Outline[]} outlines */
function setNames(sets, outlines) {
  /** @type {Map<HoleSet, string>} */
  const names = new Map();
  for (const s of [...sets].sort((a, b) => b.holes.size - a.holes.size || metresOf(b) - metresOf(a))) {
    const taken = [...names.values()], name = setName(s, outlines);
    let own = name;
    for (let k = 2; taken.includes(own); k++) own = `${name}, course ${k}`;
    names.set(s, own);
  }
  return names;
}

/**
 * Sort the holes into courses.
 * @param {HoleLine[]} holes @param {Shape[]} shapes
 */
function holeSets(holes, shapes) {
  const numbered = holes.filter(h => h.n !== null && h.n >= 1 && h.n <= 36);
  const loose = holes.filter(h => !numbered.includes(h));
  let sets = mergeSets([...Map.groupBy(numbered, h => h.key.toLowerCase()).values()].flatMap(chains));
  for (const s of sets) s.total = totalOf([...s.holes.keys()]);
  for (const s of sets) fillGaps(s, loose);
  for (const group of Map.groupBy(loose, h => `${h.key} ${h.outline?.id}`).values()) if (group.length >= 6 && group.length <= 36) sets.push(inWalkingOrder(group, shapes));
  sets = joinNines(sets);
  // With half of the holes or less there is no telling which course it is.
  return sets.filter(s => s.holes.size >= 6 && s.holes.size * 2 > s.total);
}

/**
 * Several courses can use the same numbers. Follow each from green to next tee.
 * @param {HoleLine[]} holes  all with a number and the same key
 */
function chains(holes) {
  /** @type {HoleLine[][]} */
  const all = [];
  for (let n = 1; n <= 36; n++) {
    const left = new Set(holes.filter(h => h.n === n)), grown = new Set();
    const steps = all.flatMap(chain => {
      const last = chain[chain.length - 1];
      return [...left].map(h => ({ chain, h, gap: n - Number(last.n), cost: walk(last, h) }));
    }).filter(s => s.cost < LONGEST_WALK * s.gap).sort((a, b) => a.gap - b.gap || a.cost - b.cost);
    for (const { chain, h } of steps) {
      if (!left.has(h) || grown.has(chain)) continue;
      chain.push(h);
      left.delete(h);
      grown.add(chain);
    }
    for (const h of left) all.push([h]);
  }
  return all.map(chain => /** @type {HoleSet} */ ({ key: chain[0].key, holes: new Map(chain.map(h => [Number(h.n), h])), total: 0, guessed: [], loops: null }));
}

/** Holes in a course whose highest number is known. @param {number[]} numbers */
function totalOf(numbers) {
  const highest = Math.max(...numbers);
  const whole = highest === numbers.length && [6, 12].includes(highest);
  return whole ? highest : [9, 18, 27, 36].find(t => t >= highest) ?? 36;
}

/** Sets that fill each other's gaps are one course, tagged in two ways or with a long walk in it. @param {HoleSet[]} sets */
function mergeSets(sets) {
  /** @type {HoleSet[]} */
  const out = [];
  for (const s of sets.sort((a, b) => b.holes.size - a.holes.size)) {
    const into = out.find(o => {
      if (homeOf(o) !== homeOf(s) || [...s.holes.keys()].some(n => o.holes.has(n))) return false;
      const size = o.holes.size + s.holes.size;
      return o.key === s.key || !o.key || !s.key || (size === 18 && Math.max(...o.holes.keys(), ...s.holes.keys()) === 18);
    });
    if (!into) { out.push(s); continue; }
    if (into.key !== s.key) into.key = into.key && s.key ? '' : into.key || s.key;
    into.holes = new Map([...into.holes, ...s.holes].sort((a, b) => a[0] - b[0]));
  }
  return out;
}

/** Give a missing number to a hole without one that lies on the way. @param {HoleSet} s @param {HoleLine[]} loose  loses the holes that were used */
function fillGaps(s, loose) {
  for (let n = 1; n <= s.total; n++) {
    if (s.holes.has(n)) continue;
    const before = s.holes.get(n - 1), after = s.holes.get(n + 1);
    if (!before && !after) continue;
    const cost = (/** @type {HoleLine} */ h) => Math.max(before ? walk(before, h) : 0, after ? walk(h, after) : 0);
    const best = loose.filter(h => cost(h) < LONGEST_WALK / 2).sort((a, b) => cost(a) - cost(b))[0];
    if (!best) continue;
    loose.splice(loose.indexOf(best), 1);
    s.holes.set(n, best);
    s.guessed.push(n);
  }
  s.holes = new Map([...s.holes].sort((a, b) => a[0] - b[0]));
}

/** An order for holes without any numbers: always on to the nearest tee, beginning at the clubhouse. @param {HoleLine[]} holes @param {Shape[]} shapes @returns {HoleSet} */
function inWalkingOrder(holes, shapes) {
  const from = (/** @type {HoleLine} */ first) => {
    const order = [first], left = new Set(holes);
    let total = 0;
    for (left.delete(first); left.size;) {
      const last = order[order.length - 1];
      const next = [...left].reduce((a, b) => (walk(last, b) < walk(last, a) ? b : a));
      total += walk(last, next);
      left.delete(next);
      order.push(next);
    }
    return { order, total };
  };
  const house = shapes.find(s => s.kind === 'building');
  const away = (/** @type {HoleLine} */ h) => (house ? toLine(house.points, teeOf(h)).d : 0);
  const { order } = house ? from(holes.reduce((a, b) => (away(b) < away(a) ? b : a))) : holes.map(from).reduce((a, b) => (b.total < a.total ? b : a));
  return { key: holes[0].key, holes: new Map(order.map((h, i) => [i + 1, h])), total: holes.length, guessed: order.map((_, i) => i + 1), loops: null };
}

/** Nines that are each numbered from 1 make up one facility, unless there is an eighteen. A short course stays on its own. @param {HoleSet[]} sets */
function joinNines(sets) {
  const isNine = (/** @type {HoleSet} */ s) => s.total === 9 && s.holes.size === 9 && [...s.holes.values()].some(h => metres(h.line) > PAR_3_UP_TO);
  for (const group of Map.groupBy(sets, homeOf).values()) {
    const nines = group.filter(isNine).slice(0, 4);
    if (nines.length < 2 || group.some(s => s.total > 9 && s.holes.size * 2 > s.total)) continue;
    const names = loopNames(nines.map(s => s.key));
    const loops = nines.map((s, i) => ({ s, name: names[i] })).sort((a, b) => a.name.localeCompare(b.name));
    const all = loops.flatMap(l => [...l.s.holes.values()]);
    sets = sets.filter(s => !nines.includes(s));
    sets.push({
      key: '', holes: new Map(all.map((h, i) => [i + 1, h])), total: all.length,
      guessed: loops.flatMap((l, i) => l.s.guessed.map(n => n + i * 9)), loops: loops.map(l => l.name),
    });
  }
  return sets;
}

/** Names for nines. makeCourse() labels a hole with the first letter, so no two may begin alike. @param {string[]} keys */
function loopNames(keys) {
  const first = (/** @type {string} */ k) => k[0]?.toUpperCase();
  const own = keys.map((k, i) => (k && keys.findIndex(o => first(o) === first(k)) === i ? k : ''));
  const free = [...'ABCDEFGH'].filter(l => !own.some(k => first(k) === l));
  return own.map(k => k || /** @type {string} */ (free.shift()));
}

// Scorecard

/** @param {string[]} list */
const listed = list => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]);

/** The first and last of each unbroken run. @param {number[]} at */
function runs(at) {
  /** @type {[number, number][]} */
  const out = [];
  for (const i of at) {
    const last = out[out.length - 1];
    if (last && last[1] === i - 1) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/** Courses in North America, the British Isles and Japan print yards. @param {LonLat} at @returns {'yd'|'m'} */
function unitsAt([lon, lat]) {
  const yards = (lon > -170 && lon < -50 && lat > 14) || (lon > -11 && lon < 2 && lat > 49.8 && lat < 61) || (lon > 129 && lon < 146 && lat > 30 && lat < 46);
  return yards ? 'yd' : 'm';
}

/**
 * Pars and lengths in playing order, and what the manager should check.
 * @param {HoleSet} set @param {'yd'|'m'} local  units used in this part of the world
 */
function scorecard(set, local) {
  const { total, loops } = set;
  const perLoop = loops ? 9 : total;
  const label = (/** @type {number} */ i) => (loops && loops.length > 2 ? `${loops[Math.floor(i / perLoop)][0].toUpperCase()}${(i % perLoop) + 1}` : String(i + 1));
  const which = (/** @type {number[]} */ at) => `${at.length > 1 ? 'Holes' : 'Hole'} ${listed(runs(at).flatMap(([a, b]) => (b - a > 1 ? [`${label(a)} to ${label(b)}`] : a === b ? [label(a)] : [label(a), label(b)])))}`;
  const them = (/** @type {number[]} */ at) => (at.length > 1 ? 'them' : 'it');
  const has = (/** @type {number[]} */ at) => (at.length > 1 ? 'have' : 'has');

  // A number without a unit is in yards when it is clearly longer than the line in metres.
  const bare = [...set.holes.values()].filter(h => h.written?.unit === null);
  const ratio = bare.reduce((s, h) => s + Number(h.written?.value), 0) / bare.reduce((s, h) => s + metres(h.line), 0);
  const bareUnit = ratio > 1.045 ? 'yd' : 'm';
  const written = [...set.holes.values()].flatMap(h => (h.written ? [h.written.unit ?? bareUnit] : []));
  const units = /** @type {'yd'|'m'} */ (mostCommon(written, u => u) ?? local);

  /** @type {number[]} */
  const pars = [];
  /** @type {(number|null)[]} */
  const lengths = [];
  /** @type {Record<'missing'|'noPar'|'measured'|'odd', number[]>} */
  const check = { missing: [], noPar: [], measured: [], odd: [] };
  for (let i = 0; i < total; i++) {
    const h = set.holes.get(i + 1);
    if (!h) {
      check.missing.push(i);
      pars.push(4);
      lengths.push(null);
      continue;
    }
    const drawn = metres(h.line);
    const long = h.written ? h.written.value * ((h.written.unit ?? bareUnit) === 'yd' ? YARD : 1) : drawn;
    if (!h.written) check.measured.push(i);
    else if (long / drawn > 1.5 || long / drawn < 0.65) check.odd.push(i);
    if (h.par === null) check.noPar.push(i);
    pars.push(h.par ?? (long <= PAR_3_UP_TO ? 3 : long <= PAR_4_UP_TO ? 4 : 5));
    lengths.push(Math.round(units === 'yd' ? long / YARD : long));
  }

  const warnings = [];
  const { missing, noPar, measured, odd } = check;
  const guessed = set.guessed.map(n => n - 1);
  if (missing.length) warnings.push(`${which(missing)} ${missing.length > 1 ? 'are' : 'is'} not on the map, please set the par and length yourself.`);
  if (guessed.length === total) warnings.push('The holes have no numbers on the map, so their order is a guess. Please check it.');
  else if (guessed.length) warnings.push(`${which(guessed)} ${has(guessed)} no number on the map and ${guessed.length > 1 ? 'were' : 'was'} placed by the way round, please check ${them(guessed)}.`);
  if (noPar.length === total - missing.length) warnings.push('The holes have no pars on the map. They were worked out from the lengths, please check them.');
  else if (noPar.length) warnings.push(`${which(noPar)} ${has(noPar)} no par on the map, please check ${them(noPar)}.`);
  if (measured.length === total - missing.length) warnings.push('The lengths were measured on the map, please compare them with the scorecard.');
  else if (measured.length) warnings.push(`The length of ${which(measured).toLowerCase()} was measured on the map, please check ${them(measured)}.`);
  if (odd.length) warnings.push(`The length of ${which(odd).toLowerCase()} does not fit the line on the map, please check ${them(odd)}.`);
  if (loops) warnings.push(`The map has ${loops.length} nines, called ${listed(loops)} here. Please check their names and order.`);
  const home = homeOf(set), sum = pars.reduce((a, b) => a + b, 0);
  if (home?.par && home.par !== sum && !missing.length) warnings.push(`The pars add up to ${sum}, but the map says par ${home.par}. Please check them.`);
  return { pars, lengths, units, warnings };
}
