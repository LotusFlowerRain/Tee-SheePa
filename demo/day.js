// The demo: a made-up Saturday on the real Stanford Golf Course. The groups are
// invented. They play in the simulated world of core/world.js and are seen the
// way real groups are: some carry a tracker, the others are noticed by a
// marshal who rides round the course.
// @ts-check
import { makeCourse } from '../core/course.js';
import { planAround, pointAlong } from '../core/geo.js';
import { playClock } from '../core/pace.js';
import { MINUTE, atTime } from '../core/time.js';
import { bell, noise, runWorld, whereIs } from '../core/world.js';
import stanford from './course.js';

/** @typedef {import('../core/types.d.ts').Course} Course */
/** @typedef {import('../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {import('../core/types.d.ts').LiveFix} LiveFix */
/** @typedef {import('../core/types.d.ts').PhoneDot} PhoneDot */
/** @typedef {import('../core/types.d.ts').TrackerInfo} TrackerInfo */
/** @typedef {import('../core/world.js').Booking} Booking */
/** @typedef {import('../core/world.js').Nudge} Nudge */

export const DEMO_DAY = '2026-06-13';
/** The demo opens at this minute of the day, with one slow group already on the course. */
export const DEMO_START = 10 * 60 + 18;

/** Name, players, and what is special about them. `at` is a tee time out of the row, in minutes. @type {[string, number, {walk?: boolean, nine?: boolean, slow?: boolean, ball?: number, at?: number, clip?: string}?][]} */
const GROUPS = [
  ['Jankowski', 2], ['Mahoney', 4], ['Reyes', 3], ['Henderson', 4], ['Park / Lee', 2], ['Sullivan', 4, { walk: true }],
  ['Davis Corp', 4, { slow: true }], ['Johnson', 4], ['Park family', 3], ['Williams', 4], ['Chen duo', 2, { nine: true }], ['McKee / Russell', 4, { walk: true }],
  ['Okafor', 4], ['Rossi', 3], ['Nguyen', 2], ['Andersson', 4, { walk: true }], ['Brennan', 4], ['Castillo', 3, { ball: 4 }], ['Delgado', 4], ['Hoffman', 2],
  ['Martinez', 4], ['Iqbal', 3], ['Tanaka guests', 4], ['Kim / Patel', 2, { walk: true }], ['Moreau', 4], ['Lindqvist', 4], ['Vasquez', 3], ['Yamamoto', 4], ['Fitzgerald', 2, { walk: true }],
  ['Ibrahim', 4], ['Grigoryan', 4], ['Petrov', 3], ['Zimmerman', 4], ['Bhatt', 2], ['Larsson', 4, { walk: true }], ['Goldberg', 4], ['Tremblay', 4], ['Wong', 3], ['Underwood', 4], ['Oakley', 2],
  ['Ellsworth', 2, { nine: true, at: 6 * 60 + 50, clip: 'CLIP24' }],
];
/** More made-up names for the days before, with how fast they usually play: 1.2 is 20 percent slower than most. @type {[string, number][]} */
const REGULARS = [
  ['Quinn', 0.97], ['Hashimoto', 0.96], ['Kowalski', 1.3], ['Schneider', 1.22], ['Ramirez', 0.98], ['Ellsworth', 1.04], ['Pereira', 1.03], ['Vogel', 1.24], ['Cavanaugh', 1], ['Dubois', 1.18],
  ['Farrell', 1.05], ['Lombardi', 0.94], ['Nakamura', 1.16], ['Ortega', 1.1], ['Prasad', 0.95], ['Radcliffe', 1.06], ['Sorensen', 1.02], ['Takahashi', 1], ['Ulrich', 1.08], ['Voss', 1.07],
  ['Wexler', 1.19], ['Yates', 1.05], ['Aldridge', 1.12], ['Colton', 0.93], ['Duarte', 1.21], ['Forsythe', 0.97], ['Jimenez', 0.95], ['Kaplan', 1.23], ['Leclerc', 1.01], ['Montoya', 1.08],
];
const SPEED = [0.95, 0.73, 0.8, 0.88, 0.95];
const FIRST_TEE = 7 * 60;
const CLIPS = 24, IN_USE = 20;
const NO_CLIP = 1;
/** Clips that need somebody: this one did not come back, and these are in the shop with this much battery. */
const LOST = 'CLIP24', IN_SHOP = /** @type {Record<string, {battery: number, charging: boolean}>} */ ({ CLIP21: { battery: 14, charging: false }, CLIP22: { battery: 38, charging: true }, CLIP23: { battery: 96, charging: true } });

/** Minutes until a marshal who was sent has reached the group. */
const RIDE = 5;

export const demoCourse = () => ({ ...makeCourse({ ...stanford, interval: 10 }), brand: stanford.brand, keepNamesDays: 30, demo: true });

/** @param {Course} course @param {string} day @param {string} seed @returns {Booking[]} */
function bookings(course, day, seed) {
  return GROUPS.map(([name, size, more = {}], k) => {
    /** @type {Booking} */
    const b = {
      id: `g${String(k + 1).padStart(2, '0')}`, name, size, tee: atTime(day, more.at ?? FIRST_TEE + k * course.interval, course.tz),
      mode: more.walk ? 'walk' : 'cart', route: more.nine ? 'a' : course.routes[0].id,
      speed: SPEED[size] * Math.exp(0.035 * bell(seed, 'speed', k)), late: Math.max(0, bell(seed, 'late', k)),
    };
    if (more.slow) b.slowdown = { from: 2, speed: 1.34 };
    if (more.ball) b.trouble = [{ hole: more.ball, minutes: 7 }];
    return b;
  });
}

/**
 * An earlier day, from the first tee time to the last putt. Some of the names of
 * the demo day come back, so that there is something to see in the history.
 * @param {string} day
 * @returns {DayEvent[]}
 */
export function pastDay(day) {
  const course = demoCourse();
  const n = 34 + Math.floor(12 * noise(day, 'groups'));
  const pool = [...GROUPS.map(([name, size, more]) => /** @type {[string, number, number]} */ ([name, size, more?.slow ? 1.27 : 1])), ...REGULARS.map(([name, speed], k) => /** @type {[string, number, number]} */ ([name, 2 + Math.floor(3 * noise('size', k)), speed]))]
    .map((x, k) => ({ x, r: noise(day, 'pick', k) })).sort((a, b) => a.r - b.r).slice(0, n).map(p => p.x);
  /** @type {Booking[]} */
  const groups = pool.map(([name, size, speed], k) => ({
    id: `p${String(k + 1).padStart(2, '0')}`, name, size, tee: atTime(day, FIRST_TEE + k * course.interval, course.tz), mode: noise(day, 'mode', k) < 0.75 ? 'cart' : 'walk', route: course.routes[0].id,
    speed: SPEED[size] * (1 + (speed - 1) * 0.7) * Math.exp(0.04 * bell(day, 'speed', k)), late: Math.max(0, 2 * bell(day, 'late', k)),
    ...(noise(day, 'ball', k) < 0.2 ? { trouble: [{ hole: Math.floor(18 * noise(day, 'hole', k)), minutes: 5 }] } : {}),
  }));
  // Ray visits the slow ones that others really had to wait for, and they pick up the pace.
  const alone = runWorld(course, groups, { seed: day, spread: 0.07 });
  const visits = new Map(groups.flatMap((b, k) => {
    const at = alone[b.id].enter[7] + 4 * MINUTE, next = groups[k + 1] && alone[groups[k + 1].id];
    const waited = (next?.waits ?? []).reduce((s, w) => s + Math.max(0, Math.min(w.to, at) - w.from), 0);
    return b.speed > SPEED[b.size] * 1.14 && waited >= 4 * MINUTE ? [/** @type {[string, number]} */ ([b.id, at])] : [];
  }));
  const world = runWorld(course, groups, { seed: day, spread: 0.07, nudges: [...visits].map(([group, at]) => ({ group, at, speed: 0.9 })) });
  /** @type {any[]} */
  const list = [];
  groups.forEach((b, k) => {
    const { enter } = world[b.id], base = { group: b.id }, visit = visits.get(b.id);
    list.push({ ...base, id: `${day}-${b.id}-add`, at: groups[0].tee - 600 * MINUTE + k, type: 'group.add', tee: b.tee, name: b.name, size: b.size, mode: b.mode, route: b.route, carts: b.mode === 'walk' ? '' : String(1 + ((k * 2) % 60)) });
    enter.forEach((t, i) => list.push(i === 0 ? { ...base, id: `${day}-${b.id}-start`, at: t, type: 'group.start', by: 'Starter' } : i === enter.length - 1 ? { ...base, id: `${day}-${b.id}-finish`, at: t, type: 'group.finish', by: 'Shop' }
      : { ...base, id: `${day}-${b.id}-${i}`, at: t, type: 'seen', i, part: 0, src: 'tracker' }));
    if (visit) list.push({ ...base, id: `${day}-${b.id}-visit`, at: visit, type: 'call.visit', outcome: 'talked', by: 'Ray' });
  });
  return list.sort((a, b) => a.at - b.at);
}

/** Three groups in four carry a clip. @param {number} k */
const clipOf = k => GROUPS[k][2]?.clip ?? (k % 4 === NO_CLIP ? null : `CLIP${String(((k - Math.ceil((k - NO_CLIP) / 4)) % IN_USE) + 1).padStart(2, '0')}`);
/** Carts are numbered in the order they leave the shed. @param {number} k */
const cartsOf = k => GROUPS[k][2]?.walk ? '' : GROUPS[k][1] > 2 ? `${1 + ((k * 2) % 60)}, ${2 + ((k * 2) % 60)}` : String(1 + ((k * 2) % 60));

/**
 * The demo day. Asking for the log at a later moment gives a longer log with the
 * same beginning, and what the visitor does changes only what comes after it.
 */
export function makeDemo(seed = 'oval') {
  const course = demoCourse();
  const groups = bookings(course, DEMO_DAY, seed);
  const base = groups[0].tee;
  const plan = planAround(/** @type {[number, number]} */ (course.holes[0].line?.[0] ?? [0, 0]));
  const lines = course.holes.map(h => (h.line ?? []).map(plan.xy));
  /** @type {DayEvent[]} */
  let script = [];
  /** @type {ReturnType<typeof runWorld>} */
  let world = {};
  let key = '';

  /** Play the day with everything the visitor has done to it. @param {Nudge[]} nudges */
  const play = nudges => {
    if (key === JSON.stringify(nudges)) return;
    key = JSON.stringify(nudges);
    world = runWorld(course, groups, { seed, nudges, spread: 0.07 });
    /** @type {any[]} */
    const list = [];
    groups.forEach((b, k) => {
      const { enter } = world[b.id], clip = clipOf(k);
      list.push({ id: `${b.id}-add`, at: base - 10 * 60 * MINUTE + k, type: 'group.add', group: b.id, tee: b.tee, name: b.name, size: b.size, mode: b.mode, route: b.route, carts: cartsOf(k) });
      if (clip) list.push({ id: `${b.id}-give`, at: b.tee - 8 * MINUTE, type: 'tracker.give', group: b.id, tracker: clip });
      enter.forEach((t, i) => {
        if (i === 0) list.push({ id: `${b.id}-start`, at: t, type: 'group.start', group: b.id, by: 'Starter' });
        else if (i === enter.length - 1) list.push({ id: `${b.id}-finish`, at: t, type: 'group.finish', group: b.id, by: 'Shop' });
        else if (clip) list.push({ id: `${b.id}-${i}`, at: t, type: 'seen', group: b.id, i, part: 0, src: 'tracker' });
      });
    });
    // The marshal rides against the direction of play, three minutes a hole.
    const holes = course.holes.length;
    for (let k = 0, t = base + 25 * MINUTE; k < 230; k++, t += 3 * MINUTE) {
      const hole = holes - 1 - (k % holes);
      groups.forEach((b, g) => {
        const x = clipOf(g) ? null : whereIs(world[b.id], t);
        if (x === null || Math.floor(x) !== hole) return;
        list.push({ id: `${b.id}-m${k}`, at: t, type: 'seen', group: b.id, i: hole, part: x % 1 < 0.3 ? 0.1 : x % 1 < 0.75 ? 0.5 : 0.9, src: 'marshal', by: 'Ray' });
      });
    }
    script = list.sort((a, b) => a.at - b.at);
  };

  /** Where a group stands on the ground. Nobody walks the middle of the fairway. @param {number} g @param {number} x @returns {[number, number]} */
  const onGround = (g, x) => {
    const hole = Math.floor(x), part = x % 1, line = lines[hole];
    const { point, angle } = pointAlong(line, part / 0.93);
    const off = 16 * Math.sin(Math.PI * Math.min(1, part)) * bell('side', g, hole);
    return plan.lonLat([point[0] - Math.sin(angle) * off, point[1] + Math.cos(angle) * off]);
  };

  /** Golfers who share the position of their phone. They spread over the hole, each on the way to their own ball. @param {number} g @param {number} x @param {number} now @returns {PhoneDot[]} */
  const phonesOf = (g, x, now) => {
    const hole = Math.floor(x), part = x % 1, line = lines[hole], { id, size } = groups[g];
    const sharing = GROUPS[g][2]?.slow ? 3 : noise('shares', g) < 0.62 ? 1 + Math.floor(size * noise('phones', g)) : 0;
    return Array.from({ length: sharing }, (_, j) => {
      const { point, angle } = pointAlong(line, Math.min(1, Math.max(0, part / 0.93 + 0.05 * bell('along', g, j, hole)))), off = (6 + 24 * Math.sin(Math.PI * Math.min(1, part))) * bell('beside', g, j, hole) * 0.8;
      return { id: `${id}-${j}`, group: id, at: now - Math.round(50_000 * noise('told', g, j)), point: plan.lonLat([point[0] - Math.sin(angle) * off, point[1] + Math.cos(angle) * off]) };
    });
  };

  return {
    course,
    /**
     * @param {number} now  demo time, ms
     * @param {DayEvent[]} own  what the visitor has recorded so far
     * @returns {{events: DayEvent[], live: Record<string, LiveFix>, trackers: TrackerInfo[], phones: PhoneDot[]}}
     */
    at(now, own) {
      const undone = new Set(own.map(e => e.type === 'undo' ? e.ref : ''));
      const valid = own.filter(e => !undone.has(e.id));
      // Who is sent arrives and asks the group to catch up, unless the visitor has written down a visit by then.
      const visits = valid.flatMap(/** @returns {DayEvent[]} */ e => {
        const at = e.at + RIDE * MINUTE;
        if (e.type !== 'call.sent' || at > now || valid.some(v => v.type === 'call.visit' && v.group === e.group && v.at >= e.at && v.at <= at)) return [];
        return [{ id: `${e.id}-visit`, at, type: 'call.visit', group: e.group, outcome: 'talked', by: 'Ray' }];
      });
      const ends = valid.filter(e => e.type === 'hold.end');
      const holds = valid.filter(e => e.type === 'hold.start').map((e, k) => ({ from: e.at, to: ends[k]?.at ?? null, reason: '' }));
      const clock = playClock(holds, base, now);
      const inWorld = (/** @type {number} */ ms) => base + clock.minute(ms) * MINUTE;
      play([...valid, ...visits].sort((a, b) => a.at - b.at).flatMap(/** @returns {Nudge[]} */ e => {
        if (e.type === 'group.leave') return [{ at: inWorld(e.at), group: e.group, gone: true }];
        if (e.type !== 'call.visit' || e.outcome === 'missed') return [];
        return [{ at: inWorld(e.at), group: e.group, speed: e.outcome === 'skipped' ? 0.8 : 0.86 }];
      }));
      const t = inWorld(now);
      /** @type {DayEvent[]} */
      const past = [];
      for (const e of script) { if (e.at > t) break; past.push({ ...e, at: clock.wall((e.at - base) / MINUTE) }); }
      /** @type {Record<string, LiveFix>} */
      const live = {};
      /** @type {PhoneDot[]} */
      const phones = [];
      groups.forEach((b, k) => {
        const x = clipOf(k) ? whereIs(world[b.id], t) : null;
        if (x !== null) phones.push(...phonesOf(k, x, now));
        if (x !== null) live[b.id] = { at: now - Math.round(25 * noise('ago', k) * 1000), i: Math.floor(x), part: x % 1, point: onGround(k, x) };
      });
      return { events: [...past, ...own, ...visits].sort((a, b) => a.at - b.at), live, trackers: clips(now, t), phones };
    },
  };

  /** The course's clips: most are out, some charge, and one was not handed back. @param {number} now @param {number} t @returns {TrackerInfo[]} */
  function clips(now, t) {
    return Array.from({ length: CLIPS }, (_, c) => {
      const id = `CLIP${String(c + 1).padStart(2, '0')}`;
      const k = groups.findLastIndex((b, g) => clipOf(g) === id && b.tee - 8 * MINUTE <= t);
      const enter = k < 0 ? null : world[groups[k].id].enter;
      const out = enter !== null && t < enter[enter.length - 1] + 12 * MINUTE;
      const lost = id === LOST && enter !== null && !out;
      const since = enter ? (t - (out ? enter[0] : enter[enter.length - 1])) / MINUTE : 0;
      const full = 92 - Math.round(20 * noise('battery', c));
      return {
        id, label: `Clip ${String(c + 1).padStart(2, '0')}`, group: out || lost ? groups[k].id : null,
        heardAt: lost ? now - Math.max(0, since - 20) * MINUTE : now - Math.round(40 * noise('heard', c)) * 1000,
        ...(enter === null && IN_SHOP[id] ? IN_SHOP[id] : { battery: Math.round(out || lost ? full - Math.max(0, since) * 0.12 : Math.min(100, full - 25 + since * 0.4)), charging: !out && !lost && enter !== null }),
      };
    });
  }
}
