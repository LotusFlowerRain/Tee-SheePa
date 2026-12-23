// What happened today, in numbers: who started late, how long the rounds took,
// where the time went and who caused the waiting. Written for a manager who has
// to explain the day to somebody else, so nothing is claimed that nobody saw:
// worked out times are marked, and averages leave out rounds without a finish.
// Only data here, the words belong to the app.
//
// All minutes are on the play clock: a stop for lightning is nobody's fault.
// @ts-check
import { narrowest, routeOf } from './course.js';
import { playClock, readBoard } from './pace.js';
import { MINUTE } from './time.js';

/** @typedef {import('./types.d.ts').Board} Board */
/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').Day} Day */
/** @typedef {import('./types.d.ts').GroupState} GroupState */
/** @typedef {import('./types.d.ts').GroupView} GroupView */
/** @typedef {import('./types.d.ts').HoleTime} HoleTime */
/** @typedef {import('./types.d.ts').Mode} Mode */
/** @typedef {import('./types.d.ts').VisitOutcome} VisitOutcome */

/**
 * @typedef {Object} Start
 * @property {string} id
 * @property {number} tee            booked time, ms
 * @property {number|null} start     ms, null when nobody recorded it
 * @property {number|null} late      minutes after the booked time, below 0 when early
 */

/**
 * @typedef {Object} Starts
 * @property {Start[]} groups        in the order of the tee sheet
 * @property {number} recorded       starts that somebody recorded, the numbers below only use these
 * @property {number|null} onTime    share that started within 5 minutes of their time
 * @property {number|null} late      average minutes late
 * @property {number} planned        minutes between tee times
 * @property {number|null} real      median minutes between two starts that were booked one after the other
 */

/**
 * @typedef {Object} Round
 * @property {string} id
 * @property {GroupState} state
 * @property {number} tee            ms
 * @property {number} start          ms
 * @property {number|null} turn      ms, null on short rounds and before they got there
 * @property {number|null} finish    ms, null while they are out and when they left early
 * @property {{start: boolean, turn: boolean, finish: boolean}} observed  false: worked out, not seen
 * @property {number} holes          holes on their round
 * @property {number|null} minutes   for the whole round, without stops in play
 * @property {number} stopped        whole minutes play was stopped during the round
 * @property {number} goal           time par for what they have played, the whole round once finished
 * @property {number} over           minutes over the goal, always own + held
 * @property {number} own            lost through their own play
 * @property {number} held           lost waiting
 * @property {number} size
 * @property {Mode} mode
 * @property {string} carts
 * @property {boolean} counted       finished, and seen on the last hole or later: good enough for an average
 * @property {boolean} doubt         the group in front was out of sight while they lost time, so the blame is not certain
 */

/**
 * Rounds of the day. The averages and shares use the rounds that are `counted`.
 * @typedef {Object} Rounds
 * @property {Round[]} groups        everybody who started, in that order
 * @property {number} counted
 * @property {number|null} average   minutes
 * @property {number|null} median    minutes
 * @property {number|null} first     minutes the first group of the day took
 * @property {number|null} onGoal    share that met the goal
 * @property {number|null} long      share above 5 hours, or 2:30 for nine holes
 */

/**
 * A wait on the next tee belongs to the hole they have just played. Averages are per group.
 * @typedef {Object} HoleReport
 * @property {number} hole           index into Course.holes
 * @property {number} groups         how many times it was played and timed
 * @property {number} mins
 * @property {number} par            time par
 * @property {number} over           always own + held
 * @property {number} own
 * @property {number} held
 * @property {number} lost           minutes lost here by all groups together, time won back is not taken off
 */

/**
 * @typedef {Object} Cause
 * @property {string} id
 * @property {number} own            minutes lost through their own play on the whole round
 * @property {number} caused         minutes others waited because of them
 * @property {number} groups         how many groups lost a minute or more that way
 */

/**
 * @typedef {Object} Visit
 * @property {string} group
 * @property {number} at             ms
 * @property {number|null} hole      index into Course.holes, null when they were not on the course
 * @property {VisitOutcome} outcome
 * @property {number|null} over      minutes over at that moment
 * @property {{minutes: number, over: number}|null} later  minutes over at the first tee they were known to reach 30 to 60 minutes later
 */

/**
 * @typedef {{kind: 'interval', hole: number, gap: number, needs: number, planned: number}
 *   | {kind: 'starts', late: number}
 *   | {kind: 'hole', hole: number, minutes: number, held: number}
 *   | {kind: 'records', share: number}} Advice
 */

/**
 * @typedef {Object} Report
 * @property {{booked: number, played: number, players: number, noShows: number, leftEarly: number, stillOut: number, notStarted: number}} counts
 * @property {Starts} starts
 * @property {Rounds} rounds
 * @property {HoleReport[]} holes    holes on which nobody was timed are left out
 * @property {{groups: Cause[], waited: number, nobody: number}} causes  minutes waited in total where groups were followed, and the part that cannot be put down to a group: too many of them on the course, or too little was seen
 * @property {Visit[]} visits
 * @property {Advice[]} advice
 * @property {number|null} trust     share of hole times with a sighting on that hole
 */

/**
 * How a group got round, with the minute it started each hole.
 * @typedef {Object} Walk
 * @property {GroupView} v
 * @property {number[]} enter        play clock minutes, one more entry than `steps` while they are on a hole and after the finish
 * @property {HoleTime[]} steps      completed holes
 * @property {Set<number>} seen      steps on which somebody or something noticed them
 */

/** @typedef {{w: Walk, i: number}} Spot  a group on a step of its path */

const ON_TIME = 5;
const LONG_ROUND = 300;
/** Below these shares the day needs a remark. */
const FEW_ON_TIME = 0.75, FEW_SEEN = 0.25;
/** Fewer groups than this say nothing about the day. */
const ENOUGH = 5;

const sum = (/** @type {number[]} */ a) => a.reduce((s, x) => s + x, 0);
const mean = (/** @type {number[]} */ a) => (a.length ? sum(a) / a.length : null);
/** @param {number[]} a */
function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y), k = s.length >> 1;
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
}
/** @template T @param {T[]} list @param {(x: T) => boolean} test */
const shareOf = (list, test) => (list.length ? list.filter(test).length / list.length : null);
const hasStarted = (/** @type {GroupView} */ v) => v.hole !== null || v.state === 'finished' || v.state === 'left';

/**
 * The report of a day.
 * @param {Course} course @param {Day} day @param {number} now  the present, or the end of that day
 * @returns {Report}
 */
export function dayReport(course, day, now) {
  const { board, clock, walks } = readDay(course, day, now);
  const fronts = findFronts(walks);
  const starts = startsOf(course, board, clock);
  const holes = holesOf(course, walks);
  const completed = sum(walks.map(w => w.steps.length));
  const trust = completed ? sum(walks.map(w => w.steps.filter((_, i) => w.seen.has(i)).length)) / completed : null;
  const inState = (/** @type {GroupState} */ s) => board.groups.filter(v => v.state === s).length;
  return {
    counts: {
      booked: board.groups.length, played: walks.length, players: sum(walks.map(w => w.v.group.size)),
      noShows: inState('noshow'), leftEarly: inState('left'), stillOut: board.onCourse,
      notStarted: inState('booked') + inState('late'),
    },
    starts,
    rounds: roundsOf(walks, fronts, clock),
    holes,
    causes: causesOf(walks, fronts),
    visits: visitsOf(board, walks, clock),
    advice: adviceFor(course, starts, holes, walks.length, trust),
    trust,
  };
}

/**
 * Every group as a line of time against holes, for a chart. `hole` is the position on a
 * route of the course: 0 on its first tee, 18 at its finish. A group that began
 * on the tenth jumps from 18 to 0 in the middle, a chart lifts the pen there.
 * Holes that are not on the route are left out.
 * @param {Course} course @param {Day} day @param {number} now
 * @param {string} [routeId]  the main route when left out
 * @returns {{id: string, points: {t: number, hole: number, known: boolean}[], state: GroupState}[]}
 */
export function lines(course, day, now, routeId = '') {
  const { clock, walks } = readDay(course, day, now);
  const route = routeOf(course, routeId);
  return walks.map(({ v, enter, steps }) => {
    /** @type {{t: number, hole: number, known: boolean}[]} */
    const points = [];
    const add = (/** @type {number} */ t, /** @type {number} */ hole, /** @type {boolean} */ known) => {
      const last = points[points.length - 1];
      if (!last || last.t !== t || last.hole !== hole) points.push({ t, hole, known });
    };
    let at = v.group.route === route.id ? v.group.from : 0;
    v.path.forEach((hole, i) => {
      if (enter[i] === undefined) return;
      // A hole can be on a route twice: take the next time it comes up.
      const ahead = route.holes.indexOf(hole, at);
      const place = ahead >= 0 ? ahead : route.holes.indexOf(hole);
      if (place < 0) return;
      at = place + 1;
      add(clock.wall(enter[i]), place, i ? steps[i - 1].known : v.group.startedAt !== null);
      if (steps[i]) add(clock.wall(enter[i + 1]), place + 1, steps[i].known);
      else if (v.hole !== null) add(now, place + v.pos - i, v.trust !== 'guess');
    });
    return { id: v.id, points, state: v.state };
  }).filter(l => l.points.length);
}

/** @param {Course} course @param {Day} day @param {number} now */
function readDay(course, day, now) {
  const board = readBoard(course, day, {}, now);
  const clock = playClock(day.holds, Math.min(now, ...board.groups.map(v => v.group.tee)), now);
  /** @type {Walk[]} */
  const walks = board.groups.filter(hasStarted).map(v => {
    const { group: g, times: steps } = v;
    const enter = [clock.minute(v.startAt)];
    for (const s of steps) enter.push(enter[enter.length - 1] + s.mins);
    const seen = new Set(g.seen.map(s => s.i));
    if (g.startedAt !== null) seen.add(0);
    if (g.status === 'finished') seen.add(v.path.length - 1);
    return { v, enter, steps, seen };
  });
  return { board, clock, walks };
}

/**
 * Who started each hole just before each group. The board only knows this for the
 * present moment, so it is read off the start times again.
 * @param {Walk[]} walks
 * @returns {Map<Walk, (Spot|null)[]>}
 */
function findFronts(walks) {
  /** @type {Map<number, Spot[]>} */
  const onHole = new Map();
  for (const w of walks) w.v.path.forEach((hole, i) => {
    if (w.enter[i] === undefined) return;
    const list = onHole.get(hole);
    if (list) list.push({ w, i }); else onHole.set(hole, [{ w, i }]);
  });
  /** @type {Map<Walk, (Spot|null)[]>} */
  const fronts = new Map(walks.map(w => [w, []]));
  for (const list of onHole.values()) {
    list.sort((a, b) => a.w.enter[a.i] - b.w.enter[b.i]);
    list.forEach((s, k) => {
      const front = list[k - 1];
      /** @type {(Spot|null)[]} */ (fronts.get(s.w))[s.i] = front && front.w !== s.w ? front : null;
    });
  }
  return fronts;
}

/** @param {Course} course @param {Board} board @param {ReturnType<typeof playClock>} clock @returns {Starts} */
function startsOf(course, board, clock) {
  const sheet = board.groups.filter(v => v.state !== 'noshow').sort((a, b) => a.group.tee - b.group.tee);
  const groups = sheet.map(({ id, group: g }) => ({
    id, tee: g.tee, start: g.startedAt,
    late: g.startedAt === null ? null : clock.minute(g.startedAt) - clock.minute(g.tee),
  }));
  const late = groups.flatMap(s => (s.late === null ? [] : [s.late]));
  const { planned, real } = intervals(course, sheet, clock);
  return {
    groups, recorded: late.length,
    onTime: shareOf(late, m => Math.abs(Math.round(m)) <= ON_TIME),
    late: mean(late), planned, real,
  };
}

/**
 * Minutes between groups: as planned, and as it really was. Neighbours on the
 * sheet are compared tee by tee. Empty slots are left out, because a quiet hour
 * says nothing about the interval.
 * @param {Course} course @param {GroupView[]} sheet @param {ReturnType<typeof playClock>} clock
 */
function intervals(course, sheet, clock) {
  /** @type {Map<number, GroupView>} */
  const before = new Map();
  /** @type {{booked: number, real: number|null}[]} */
  const pairs = [];
  for (const v of sheet) {
    const front = before.get(v.path[0]);
    before.set(v.path[0], v);
    const booked = front ? (v.group.tee - front.group.tee) / MINUTE : 0;
    if (!front || booked <= 0) continue;
    const [a, b] = [front.group.startedAt, v.group.startedAt];
    pairs.push({ booked, real: a === null || b === null ? null : clock.minute(b) - clock.minute(a) });
  }
  const usual = pairs.filter(p => p.booked <= 1.5 * /** @type {number} */ (median(pairs.map(q => q.booked))));
  // The sheet of the day can be tighter than the setting. 7 and 8 in turn count as 7.5.
  const sheetSays = usual.length >= ENOUGH ? /** @type {number} */ (mean(usual.map(p => p.booked))) : Infinity;
  return {
    planned: Math.min(course.interval, sheetSays),
    real: median(usual.flatMap(p => (p.real === null || p.booked > 1.5 * course.interval ? [] : [p.real]))),
  };
}

/** @param {Walk[]} walks @param {Map<Walk, (Spot|null)[]>} fronts @param {ReturnType<typeof playClock>} clock @returns {Rounds} */
function roundsOf(walks, fronts, clock) {
  const groups = walks.map(w => roundOf(w, /** @type {(Spot|null)[]} */ (fronts.get(w)), clock));
  const counted = groups.filter(r => r.counted);
  const minutes = counted.map(r => /** @type {number} */ (r.minutes));
  return {
    groups, counted: counted.length,
    average: mean(minutes), median: median(minutes),
    first: groups[0]?.counted ? groups[0].minutes : null,
    onGoal: shareOf(counted, r => Math.round(r.over) <= 0),
    long: shareOf(counted, r => /** @type {number} */ (r.minutes) > (LONG_ROUND * r.holes) / 18),
  };
}

/** @param {Walk} w @param {(Spot|null)[]} fronts @param {ReturnType<typeof playClock>} clock @returns {Round} */
function roundOf({ v, enter, steps, seen }, fronts, clock) {
  const { group: g } = v;
  const n = v.path.length;
  const whole = v.state === 'finished';
  const minutes = whole ? v.due + v.over : null;
  const half = n > 12 ? n / 2 : null; // shorter rounds have no turn
  const turn = half === null || enter[half] === undefined ? null : clock.wall(enter[half]);
  const unsure = sum(steps.map((s, i) => {
    const front = fronts[i + 1];
    return front && !isKnown(front) ? s.over - s.held : 0;
  }));
  return {
    id: v.id, state: v.state, tee: g.tee, start: v.startAt, turn, finish: whole ? v.finishAt : null,
    observed: {
      start: g.startedAt !== null,
      turn: turn !== null && half !== null && (seen.has(half) || seen.has(half - 1)),
      finish: g.status === 'finished',
    },
    holes: n, minutes,
    stopped: minutes === null ? 0 : Math.round((v.finishAt - v.startAt) / MINUTE - minutes),
    goal: v.due, over: v.over, own: v.own, held: v.held,
    size: g.size, mode: g.mode, carts: g.carts,
    counted: whole && seen.has(n - 1),
    doubt: unsure > 3 && unsure > v.own / 3,
  };
}

/** Somebody saw enough of them to tell when they started this step. @param {Spot} spot */
const isKnown = ({ w, i }) => (i ? w.steps[i - 1].known : w.v.group.startedAt !== null);

/** @param {Course} course @param {Walk[]} walks @returns {HoleReport[]} */
function holesOf(course, walks) {
  /** @type {HoleTime[][]} */
  const times = course.holes.map(() => []);
  // A forecast would only repeat time par, so it says nothing about the hole.
  for (const { v, steps } of walks) steps.forEach((s, i) => { if (s.known) times[v.path[i]].push(s); });
  return times.flatMap((list, hole) => {
    if (!list.length) return [];
    const per = (/** @type {(s: HoleTime) => number} */ f) => sum(list.map(f)) / list.length;
    const mins = per(s => s.mins), over = per(s => s.over), held = per(s => s.held);
    return [{
      hole, groups: list.length, mins, par: mins - over, over, own: over - held, held,
      lost: sum(list.map(s => Math.max(0, s.over))),
    }];
  });
}

/**
 * Hand every minute of waiting to the group that caused it, once.
 *
 * A group waits for the one in front. If that group was slow around there, it
 * is the cause. If it was waiting itself, the minutes go on to the group it
 * waited for, and so on up the line. When it did both they are shared out, and
 * when it did neither no group is named: they started too close together, or too
 * little was seen to say more.
 * @param {Walk[]} walks @param {Map<Walk, (Spot|null)[]>} fronts @returns {Report['causes']}
 */
function causesOf(walks, fronts) {
  /** Shares of one wait by cause, the rest is nobody's. @type {Map<HoleTime, Map<Walk, number>>} */
  const answers = new Map();
  /** @param {Walk} w @param {number} i @returns {Map<Walk, number>} */
  const blame = (w, i) => {
    const wait = w.steps[i];
    const known = answers.get(wait);
    if (known) return known;
    /** @type {Map<Walk, number>} */
    const shares = new Map();
    answers.set(wait, shares); // a line that bites its own tail ends here
    const front = fronts.get(w)?.[i + 1];
    if (!front) return shares;
    // What kept that group: the hole it was on, and the two before, which made it start late.
    const near = [front.i - 2, front.i - 1, front.i].filter(k => front.w.steps[k]);
    const slow = Math.max(0, sum(near.map(k => front.w.steps[k].over - front.w.steps[k].held)));
    const lost = slow + sum(near.map(k => front.w.steps[k].held));
    if (lost <= 0) return shares;
    const per = Math.min(1, lost / wait.held) / lost;
    shares.set(front.w, slow * per);
    for (const k of near) {
      const { held } = front.w.steps[k];
      if (held > 0) for (const [cause, share] of blame(front.w, k)) shares.set(cause, (shares.get(cause) ?? 0) + held * per * share);
    }
    return shares;
  };

  /** Minutes by cause, and by the group that waited. @type {Map<Walk, Map<Walk, number>>} */
  const caused = new Map(walks.map(w => [w, new Map()]));
  let waited = 0, nobody = 0;
  for (const w of walks) w.steps.forEach(({ held, known }, i) => {
    if (held <= 0 || !known) return; // a forecast wait is not a wait
    waited += held;
    let left = held;
    for (const [cause, share] of blame(w, i)) {
      const by = /** @type {Map<Walk, number>} */ (caused.get(cause));
      by.set(w, (by.get(w) ?? 0) + held * share);
      left -= held * share;
    }
    nobody += Math.max(0, left);
  });
  const groups = walks.map(w => {
    const minutes = [.../** @type {Map<Walk, number>} */ (caused.get(w)).values()];
    return { id: w.v.id, own: w.v.own, caused: sum(minutes), groups: minutes.filter(m => m >= 1).length };
  });
  return { groups: groups.sort((a, b) => b.caused - a.caused), waited, nobody };
}

/** @param {Board} board @param {Walk[]} walks @param {ReturnType<typeof playClock>} clock @returns {Visit[]} */
function visitsOf(board, walks, clock) {
  const walkOf = new Map(walks.map(w => [w.v.id, w]));
  return board.groups.flatMap(v => v.group.calls.flatMap(c => {
    if (c.kind !== 'visit' || !c.outcome) return [];
    const w = walkOf.get(v.id);
    const t = clock.minute(c.at);
    const spot = w ? overAt(w, t) : null;
    return [{
      group: v.id, at: c.at, outcome: c.outcome, hole: spot && v.path[spot.i], over: spot && spot.over,
      later: w && spot ? laterThan(w, t) : null,
    }];
  })).sort((a, b) => a.at - b.at);
}

/** How they stood half an hour to an hour after a moment. Only from a time that is known, a guess would say what we hoped for. @param {Walk} w @param {number} t */
function laterThan({ enter, steps }, t) {
  const k = steps.findIndex((s, i) => s.known && enter[i + 1] >= t + 30 && enter[i + 1] <= t + 60);
  return k < 0 ? null : { minutes: enter[k + 1] - t, over: sum(steps.slice(0, k + 1).map(s => s.over)) };
}

/** Step and minutes over at a moment, or null when they were not on the course. @param {Walk} w @param {number} t */
function overAt({ v, enter, steps }, t) {
  if (t < enter[0]) return null;
  let i = 0, over = 0;
  while (i < steps.length && enter[i + 1] <= t) over += steps[i++].over;
  if (steps[i]) return { i, over: over + ((t - enter[i]) / steps[i].mins) * steps[i].over };
  if (v.hole === null) return null;
  return { i, over: over + (v.onHole > 0 ? Math.min(1, (t - enter[i]) / v.onHole) * (v.over - over) : 0) };
}

/**
 * @param {Course} course @param {Starts} starts @param {HoleReport[]} holes @param {number} played @param {number|null} trust
 * @returns {Advice[]}
 */
function adviceFor(course, starts, holes, played, trust) {
  /** @type {Advice[]} */
  const advice = [];
  if (played < ENOUGH) return advice;
  const { hole, gap, interval: needs } = narrowest(course);
  if (starts.planned < needs) advice.push({ kind: 'interval', hole, gap, needs, planned: starts.planned });
  if (starts.recorded >= ENOUGH && Number(starts.onTime) < FEW_ON_TIME && Number(starts.late) >= 3) advice.push({ kind: 'starts', late: Number(starts.late) });
  if (trust === null) return advice; // nobody has finished a hole yet
  if (trust < FEW_SEEN) return [...advice, { kind: 'records', share: trust }]; // too little to name a hole
  const worst = holes.filter(h => h.groups >= ENOUGH).sort((a, b) => b.lost - a.lost)[0];
  if (worst && worst.over >= 1) advice.push({ kind: 'hole', hole: worst.hole, minutes: worst.lost, held: worst.held * worst.groups });
  return advice;
}
