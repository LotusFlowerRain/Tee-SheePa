// A pretend golf course with pretend golfers. It drives the demo, and it is the
// yardstick for the tests: because the true cause of every delay is known here,
// we can measure how often the pace engine points at the right group.
//
// On purpose it does not share any code with the engine. The engine thinks in
// "one group per hole every few minutes". This world is finer: each hole is cut
// into stretches, a stretch holds one group, and a group that has finished its
// stretch blocks it until the next one is free.
// @ts-check
import { pathOf, minsPerHole } from './course.js';
import { MINUTE } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */

/**
 * @typedef {Object} Booking
 * @property {string} id
 * @property {number} tee      ms
 * @property {string} name
 * @property {number} size
 * @property {'cart'|'walk'} mode
 * @property {string} route
 * @property {number} speed    how fast they play when nobody is in the way, 1 is time par
 * @property {{hole: number, minutes: number}[]} [trouble]   lost balls and the like, by step on their path
 * @property {{from: number, speed: number}} [slowdown]      from this step on they play at another speed
 * @property {number} [late]   minutes late to the tee
 */

/** @typedef {{at: number, group: string, speed?: number, gone?: boolean}} Nudge  from this moment the group plays at this speed, or walks off */

/**
 * @typedef {Object} Trace
 * @property {number[]} enter  ms at which each step of the path began; one more entry for the finish
 * @property {{t: number, x: number}[]} points  positions over time, for drawing
 * @property {{from: number, to: number}[]} waits  when they stood waiting for the group in front, ms
 * @property {number} own      minutes lost (or won) through their own play
 */

/**
 * Stretches of a hole: share of the playing time, and whether only one group fits.
 * Par 3: tee to green out, then to the next tee. Par 4: until the fairway is
 * clear, then the green. Par 5: the same with one more stretch in the middle.
 */
const STRETCHES = {
  3: [{ share: 0.85, single: true }, { share: 0.15, single: false }],
  4: [{ share: 0.577, single: true }, { share: 0.346, single: true }, { share: 0.077, single: false }],
  5: [{ share: 0.4375, single: true }, { share: 0.21875, single: true }, { share: 0.28125, single: true }, { share: 0.0625, single: false }],
};

/** Repeatable noise: the same inputs always give the same number in [0, 1). @param {(string|number)[]} key */
export function noise(...key) {
  let h = 2166136261;
  for (const c of key.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Bell-shaped noise around 0 with a spread of 1. @param {(string|number)[]} key */
export const bell = (...key) => Math.sqrt(-2 * Math.log(1 - noise(...key, 'a'))) * Math.cos(2 * Math.PI * noise(...key, 'b'));

/**
 * Let everybody play.
 * @param {Course} course @param {Booking[]} bookings
 * @param {{seed?: string, nudges?: Nudge[], spread?: number}} [opt]
 * @returns {Record<string, Trace>}
 */
export function runWorld(course, bookings, opt = {}) {
  const { seed = 'a', nudges = [], spread = 0.1 } = opt;
  const mins = { cart: minsPerHole(course, 'cart'), walk: minsPerHole(course, 'walk') };

  /** @typedef {{hole: number, step: number, from: number, to: number, minutes: number, par: number, single: boolean, key: string}} Leg */
  /** @type {Map<string, Leg[]>} */
  const legs = new Map();
  for (const b of bookings) {
    /** @type {Leg[]} */
    const list = [];
    pathOf(course, b.route).forEach((hole, step) => {
      const par = Math.min(5, Math.max(3, course.holes[hole].par));
      const base = mins[b.mode][hole];
      const speed = b.slowdown && step >= b.slowdown.from ? b.slowdown.speed : b.speed;
      const luck = Math.exp(bell(seed, b.id, step) * spread - (spread * spread) / 2);
      const extra = b.trouble?.filter(x => x.hole === step).reduce((s, x) => s + x.minutes, 0) ?? 0;
      let from = step;
      STRETCHES[/** @type {3|4|5} */ (par)].forEach((s, k) => {
        list.push({
          hole, step, from, to: from + s.share, single: s.single, key: `${hole}.${k}`,
          minutes: base * s.share * speed * luck + (k === 0 ? extra : 0), par: base * s.share,
        });
        from += s.share;
      });
    });
    legs.set(b.id, list);
  }

  /** @type {Record<string, Trace>} */
  const out = {};
  /** @type {Map<string, {holder: string|null, line: string[]}>} */
  const places = new Map();
  const place = (/** @type {string} */ key) => places.get(key) ?? /** @type {{holder: string|null, line: string[]}} */ (places.set(key, { holder: null, line: [] }).get(key));
  /** @type {Map<string, {leg: number, since: number}>} */
  const at = new Map();
  /** @type {{t: number, id: string}[]} */
  const events = bookings.map(b => ({ t: b.tee + (b.late ?? 0) * MINUTE, id: b.id }));
  for (const b of bookings) {
    out[b.id] = { enter: [], points: [], waits: [], own: 0 };
    at.set(b.id, { leg: -1, since: 0 });
  }
  const speedFrom = (/** @type {string} */ id, /** @type {number} */ t) => {
    return nudges.filter(k => k.group === id && k.at <= t && k.speed !== undefined).at(-1)?.speed ?? null;
  };
  const goneBy = (/** @type {string} */ id, /** @type {number} */ t) => nudges.some(k => k.gone && k.group === id && k.at <= t);

  /** Move a group onto its next stretch. @param {string} id @param {number} t */
  const advance = (id, t) => {
    const me = /** @type {{leg: number, since: number}} */ (at.get(id));
    const list = /** @type {Leg[]} */ (legs.get(id));
    const trace = out[id];
    const left = list[me.leg];
    me.leg = goneBy(id, t) ? list.length : me.leg + 1;
    const leg = list[me.leg];
    trace.points.push({ t, x: leg ? leg.from : list[list.length - 1].step + 1 });
    if (!leg || !left || leg.step !== left.step) trace.enter.push(t);
    if (leg) {
      if (leg.single) place(leg.key).holder = id;
      const forced = speedFrom(id, t);
      const minutes = forced === null ? leg.minutes : leg.par * forced;
      trace.own += minutes - leg.par;
      me.since = t + minutes * MINUTE;
      trace.points.push({ t: me.since, x: leg.to });
      events.push({ t: me.since, id });
    }
    if (left?.single) {
      const spot = place(left.key);
      spot.holder = null;
      const next = spot.line.shift();
      if (next !== undefined) {
        const { since } = /** @type {{since: number}} */ (at.get(next));
        if (t > since) out[next].waits.push({ from: since, to: t });
        advance(next, t);
      }
    }
  };

  while (events.length) {
    events.sort((a, b) => b.t - a.t || (a.id < b.id ? 1 : -1));
    const { t, id } = /** @type {{t: number, id: string}} */ (events.pop());
    const me = /** @type {{leg: number, since: number}} */ (at.get(id));
    if (me.leg < 0) me.since = t;
    const next = /** @type {Leg[]} */ (legs.get(id))[me.leg + 1];
    if (next?.single && !goneBy(id, t)) {
      const spot = place(next.key);
      if (spot.holder !== null || spot.line.length) { spot.line.push(id); continue; }
    }
    advance(id, t);
  }
  return out;
}

/** Where a group is at a moment, or null before the start and after the finish. @param {Trace} trace @param {number} t */
export function whereIs(trace, t) {
  const p = trace.points;
  if (!p.length || t < p[0].t || t >= p[p.length - 1].t) return null;
  let k = 0;
  while (k < p.length - 1 && p[k + 1].t <= t) k++;
  const a = p[k], b = p[k + 1];
  return b.t > a.t ? a.x + ((t - a.t) / (b.t - a.t)) * (b.x - a.x) : b.x;
}
