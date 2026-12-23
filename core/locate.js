// From GPS points to "on which hole is this group".
//
// The nearest fairway is the wrong answer for about one point in ten: holes lie
// side by side and golfers slice. So a group is followed along the course in
// the order it plays. The course becomes one long line cut into steps of about
// 20 m, and every step holds the probability that the group is there. A new
// point moves that probability forward and then favours the steps it fits.
//
// How far a group is from its line changes slowly: a cart on a path stays on
// one side, a ball in the trees stays there until it is found. So a point is
// compared with the one before it. A group that stands still proves nothing new,
// however many points it sends, and a group that moves shows its direction.
// @ts-check
import { isMapped } from './course.js';
import { planAround, pointAlong } from './geo.js';
import { HOUR, MINUTE } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** @typedef {import('./types.d.ts').Ms} Ms */
/** @typedef {import('./geo.js').XY} XY */

/**
 * One step of about 20 m. `spread` is how far from here a group on this step usually is.
 * @typedef {{x: number, y: number, i: number, part: number, spread: number}} Step
 */
/** @typedef {{steps: Step[], holes: number, xy: (p: LonLat) => XY}} Line */
/**
 * What is remembered between two points. `w` has a weight for each step, after
 * a weight for "not started yet" and before a weight for "finished and gone".
 * Weights are whole numbers that add up to about WHOLE, to keep the JSON short.
 * @typedef {{at: Ms, point: LonLat | null, w: number[]}} State
 */
/** @typedef {{at: Ms, point: LonLat, accuracy: number | null}} Fix */
/** @typedef {{state: State, i: number, part: number, sure: number, off: boolean, done: boolean}} Place */

const STEP = 20;
const WHOLE = 1e6;
/** Points less accurate than this say nothing about the hole. */
const VAGUE = 50;
/** Metres. Most phones and trackers are this good on an open fairway. */
const USUAL_ACCURACY = 8;
/** Metres from every line of play at which a group is not on the course. */
const FAR = 100;
/** Metres a group strays from the line: around tees and greens, on the way between, and before or after the round. */
const NEAR_ENDS = 14, BETWEEN = 28, ANYWHERE = 80;
/** Share of the time a cart stands still before and after the round. */
const PARKED = 0.8;
/** Metres from a tee or a green that count as near. */
const END = 40;
/** After this many metres on the move, the distance from the line has mostly changed. */
const MEMORY = 70;
/** Milliseconds. Some phones tell their place every second. Closer together than this, points only repeat the same error, and many tiny steps would add up to a wrong hole. */
const SOONEST = 15_000;
/** Seconds without a signal after which that is not worth working out. */
const FORGET = 180;
/** Metres a second: the fastest a group gets on, and the usual rate with all its stops. */
const FASTEST = 3.5, USUAL = 0.6;
/** Seconds after which they can be anywhere on the course. A clock that is years off must not count for more. */
const LONGEST_GAP = 6 * 3600;
/** Metres. A longer way round has a point on the map that is in the wrong place. */
const LONGEST_LINE = 100_000;
/** Share of the probability that is spread over the whole course: a skipped hole, a wrong first tee, a phone that was off. */
const JUMP = 1e-5;
/** Share of a hole after which a group is at the green. */
const GREEN = 0.85;
/** Milliseconds a group usually stands at a green, and between a green and the next tee. */
const ON_A_GREEN = 6 * MINUTE, ON_THE_WAY = MINUTE / 2;

/**
 * The course as one line, in the order a group plays it.
 * @param {Course} course
 * @param {number[]} path  indexes of holes, see pathOf(). A hole may be in it twice.
 * @returns {Line | null}  null when the course has no lines, or lines that cannot be right
 */
export function lineOf(course, path) {
  const first = course.holes[path[0]]?.line?.[0];
  if (!first || !isMapped(course)) return null;
  const { xy } = planAround(first);
  const lines = path.map(h => /** @type {LonLat[]} */ (course.holes[h].line).map(xy));
  if (!(metres(lines.flat()) < LONGEST_LINE)) return null;
  /** @type {Step[]} */
  const steps = [];
  lines.forEach((line, i) => {
    const length = metres(line), n = Math.max(1, Math.round(length / STEP));
    for (let k = 0; k < n; k++) {
      const part = (k + 0.5) / n, [x, y] = pointAlong(line, part).point;
      steps.push({ x, y, i, part, spread: Math.min(part, 1 - part) * length < END ? NEAR_ENDS : BETWEEN });
    }
    if (i + 1 === lines.length) return;
    // The way to the next tee belongs to the hole they have played, as it does in the time par.
    const way = [line[line.length - 1], lines[i + 1][0]], far = metres(way), m = Math.round(far / STEP);
    for (let k = 0; k < m; k++) {
      const [x, y] = pointAlong(way, (k + 0.5) / m).point;
      const there = far - ((k + 0.5) / m) * far < Math.min(STEP, far / 2);
      steps.push(there ? { x, y, i: i + 1, part: 0, spread: NEAR_ENDS } : { x, y, i, part: 1, spread: NEAR_ENDS });
    }
  });
  return { steps, holes: path.length, xy };
}

/** @param {XY[]} line */
const metres = line => line.slice(1).reduce((sum, p, k) => sum + Math.hypot(p[0] - line[k][0], p[1] - line[k][1]), 0);

/**
 * Take in the next point of a group and say where it is.
 * @param {Line} line
 * @param {State | null} state  null for the first point
 * @param {Fix} fix
 * @returns {Place}
 *   i: the hole, as a position on the path. part: share of it that is played.
 *   sure: probability of that hole. off: the point is no position on a hole (too vague, too old,
 *   away from the course, or they have not started), i and part are the last that is known.
 *   done: they have finished the last hole and left it. Look at this before `off`: the point
 *   that shows it may well be away from the course.
 */
export function follow(line, state, fix) {
  // A state from before the course was changed does not fit any more.
  const known = state?.w.length === line.steps.length + 2 ? state : null;
  const before = known ?? beginning(line, fix.at);
  const accuracy = Math.max(3, fix.accuracy ?? USUAL_ACCURACY), at = line.xy(fix.point);
  // Written so that a value that is not a number fails as well. In the state it would stay for ever.
  const usable = accuracy <= VAGUE && fix.at >= before.at && Number.isFinite(at[0] + at[1]);
  if (!usable || (known && fix.at === before.at)) return place(line, before, true);
  if (known && fix.at - before.at < SOONEST) return place(line, before, false);

  if (line.steps.every(s => Math.hypot(s.x - at[0], s.y - at[1]) > FAR)) {
    return place(line, { ...before, w: away(line, before.w) }, true);
  }
  const last = before.point && line.xy(before.point);
  const gap = fix.at - before.at;
  // The point they stand on is kept, so that slow progress adds up and is noticed.
  if (last && metres([last, at]) < Math.max(12, 1.5 * accuracy)) {
    return place(line, { ...before, at: fix.at, w: standing(line, before.w, gap) }, false);
  }
  const [lon, lat] = fix.point;
  const point = /** @type {LonLat} */ ([Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
  return place(line, { at: fix.at, point, w: moving(line, before.w, gap / 1000, at, last, accuracy) }, false);
}

/**
 * Begin again where a marshal has seen them.
 * @param {Line} line @param {Ms} at
 * @param {number} i  position on the path
 * @param {number | null} part  null when nobody said how far they are
 * @returns {State}
 */
export function restart(line, at, i, part) {
  const hole = Math.min(line.holes - 1, Math.max(0, i));
  // People say "about halfway". Within a quarter of the hole is as good as it gets.
  const w = line.steps.map(s => (s.i !== hole ? 0 : part === null ? 1 : Math.exp(-(((s.part - part) / 0.25) ** 2))));
  return { at, point: null, w: whole([0, ...w, 0]) };
}

/**
 * Somebody joins in the middle of a round. All that is known is how far they should be by now.
 * @param {Line} line @param {Ms} at @param {number} holes  played by now, 4.5 is the middle of the fifth
 * @returns {State}
 */
export function around(line, at, holes) {
  // A moment ago, so that the first position counts.
  return { at: at - SOONEST, point: null, w: whole([0, ...line.steps.map(s => Math.exp(-(((s.i + s.part - holes) / 3) ** 2)) + 1e-3), 0]) };
}

/** Before the first point: near the first tee, or not there yet. They may also have been handed the tracker on the way. @param {Line} line @param {Ms} at @returns {State} */
function beginning(line, at) {
  const first = line.steps.filter(s => s.i === 0).length;
  return { at, point: null, w: whole([1, ...line.steps.map(s => (s.i === 0 ? 1 / first : 1e-4)), 0]) };
}

/** Steps where a round ends. @param {Line} line @param {Step} s */
const isEnd = (line, s) => s.i === line.holes - 1 && s.part > GREEN;

/** They are nowhere near a hole. @param {Line} line @param {number[]} w */
function away(line, w) {
  const out = w.map((v, k) => (k === 0 || k === w.length - 1 ? v : v * (w[0] ? 0.05 : 1)));
  line.steps.forEach((s, k) => {
    if (s.i !== line.holes - 1) return;
    const gone = out[k + 1] * (isEnd(line, s) ? 0.9 : 0.02);
    out[k + 1] -= gone;
    out[out.length - 1] += gone;
  });
  return whole(out);
}

/**
 * They have not moved. Nobody stays for long on a green, or on the way to the
 * next tee: those steps lose weight to others that fit as well, such as a tee
 * close by. After the last hole there is no tee, there they have finished.
 * @param {Line} line @param {number[]} w @param {number} gap
 */
function standing(line, w, gap) {
  // An hour says it all, and longer would leave nothing to compare.
  const time = Math.min(gap, HOUR), out = [...w], end = w.length - 1;
  line.steps.forEach((s, k) => {
    if (s.part < GREEN) return;
    out[k + 1] *= Math.exp(-time / (s.part === 1 ? ON_THE_WAY : ON_A_GREEN));
    if (s.i === line.holes - 1) out[end] += w[k + 1] - out[k + 1];
  });
  return whole(out);
}

/**
 * They have moved: carry the weights along the line and favour the steps that fit.
 * @param {Line} line @param {number[]} w
 * @param {number} gap  seconds since the point before
 * @param {XY} at @param {XY | null} last  this point and the one before
 * @param {number} accuracy
 */
function moving(line, w, gap, at, last, accuracy) {
  const { steps } = line, n = steps.length, end = n + 1;
  const total = w.reduce((a, b) => a + b, 0);
  const moved = last ? metres([last, at]) : Infinity;
  const kept = gap > FORGET ? 0 : Math.exp(-moved / MEMORY);
  const noise = accuracy * accuracy;
  const alone = steps.map(s => near(at[0] - s.x, at[1] - s.y, s.spread * s.spread + noise));

  /** How well this point fits step b when they were on step a before. @param {Step} a @param {number} b */
  const fit = (a, b) => {
    if (!last || !kept) return alone[b];
    const s = steps[b], same = kept * (s.spread / a.spread);
    return near(
      at[0] - s.x - same * (last[0] - a.x), at[1] - s.y - same * (last[1] - a.y),
      s.spread * s.spread * (1 - kept * kept) + noise * (1 + kept * kept),
    );
  };
  // Before and after the round a cart is parked and only seems to move, or it is driven anywhere.
  const parked = last ? PARKED : 0;
  // Devices are usually better than they say. Without this, somebody who walks slowly and steadily looks parked after a while.
  const wobble = 1.3 * noise;
  const free = (parked * Math.exp(-(moved * moved) / (2 * wobble))) / wobble
    + (1 - parked) / (ANYWHERE * ANYWHERE * (1 - kept * kept) + noise);

  const out = steps.map((_, k) => ((JUMP * total) / n) * alone[k]);
  out.unshift(w[0] * 0.5 * free);
  out.push(w[end] * free);
  const ahead = chances(gap), leave = Math.max(0.1, 1 - Math.exp((-gap * 1000) / ON_A_GREEN));
  steps.forEach((a, k) => {
    const v = w[k + 1];
    if (!v) return;
    for (let b = Math.max(0, k - BACK); b < n && b - k < ahead.length - BACK; b++) out[b + 1] += v * ahead[b - k + BACK] * fit(a, b);
    if (isEnd(line, a)) out[end] += v * leave * free;
  });
  if (w[0]) {
    // However long they were away, a round begins at the first tee.
    const start = chances(Math.min(gap, 30)).slice(BACK, BACK + n);
    start.forEach((c, b) => { out[b + 1] += w[0] * 0.5 * c * alone[b]; });
  }
  return whole(out);
}

/** Density of a point dx, dy metres from where it is expected. Never zero: a group can turn up behind a tree far from its line. @param {number} dx @param {number} dy @param {number} variance */
const near = (dx, dy, variance) => (Math.exp(-(dx * dx + dy * dy) / (2 * variance)) + 1e-4) / variance;

/** Steps a group may turn out to be further back: GPS errors, a forgotten club. */
const BACK = 3;

/** Probabilities of getting 3 steps back, 2 back, 1 back, 0, 1, 2 ... steps on. @param {number} gap seconds */
function chances(gap) {
  const time = Math.min(gap, LONGEST_GAP);
  const reach = Math.ceil((FASTEST * time + STEP) / STEP), usual = 1.5 * Math.max(1.5, (USUAL * time) / STEP);
  const list = Array.from({ length: BACK + reach + 1 }, (_, k) => (k < BACK ? 0.02 : Math.exp((BACK - k) / usual)));
  const sum = list.reduce((a, b) => a + b, 0);
  return list.map(v => v / sum);
}

/** Whole numbers with a fixed sum. @param {number[]} w */
function whole(w) {
  const sum = w.reduce((a, b) => a + b, 0);
  return w.map(v => Math.round((v / sum) * WHOLE));
}

/** Read the answer from the weights. @param {Line} line @param {State} state @param {boolean} unused @returns {Place} */
function place(line, state, unused) {
  const { w } = state, end = w.length - 1, total = w.reduce((a, b) => a + b, 0);
  const byHole = new Array(line.holes).fill(0);
  line.steps.forEach((s, k) => { byHole[s.i] += w[k + 1]; });
  byHole[0] += w[0];
  byHole[line.holes - 1] += w[end];
  const i = byHole.indexOf(Math.max(...byHole));
  let played = i === line.holes - 1 ? w[end] : 0;
  line.steps.forEach((s, k) => { if (s.i === i) played += w[k + 1] * s.part; });
  return {
    state, i, part: played / byHole[i], sure: byHole[i] / total,
    off: unused || w[0] > total / 2,
    done: w[end] > 0.9 * total,
  };
}
