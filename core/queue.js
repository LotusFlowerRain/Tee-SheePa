// The course as a line of narrow points.
//
// A golf course behaves like a one-lane road. A hole can only be started when
// the group in front is out of range, so a group's position is never
// independent of its neighbours. This file plays all groups forward together:
// what was seen is taken as fact, what was not seen is worked out from it, and
// nobody ever drives through the group in front.
//
// All times are minutes on the play clock. No wall clock, no names, no UI.
// @ts-check

/**
 * @typedef {Object} Runner
 * @property {string} id
 * @property {number[]} path      holes in the order this group plays them
 * @property {number[]} par       time par in minutes for each step of the path
 * @property {number} tee         minute they are due on the first tee
 * @property {number|null} start  minute they were seen to tee off
 * @property {Point[]} seen       observed positions, oldest first, never going backwards
 * @property {number|null} end    minute they finished
 * @property {number|null} left   minute they walked off the course
 * @property {number} speed       expected playing speed before anything is known, 1 is time par
 */

/** @typedef {{t: number, x: number}} Point  x is a position on the path: 6.4 is 40% down their seventh hole */

/**
 * How one group got round. Arrays are indexed by step on its path.
 * @typedef {Object} Track
 * @property {number[]} enter     minute they started the step; enter[n] is the finish
 * @property {boolean[]} known    that minute follows from an observation
 * @property {number[]} blur      minutes the room in front may be off, because a time lies between two observations or after the last one
 * @property {number[]} ready     minute they were at the tee, ready to play it
 * @property {({id: string, i: number}|null)[]} front  who started the same hole just before them, and at which step
 * @property {number[]} room      minutes since that group started the hole
 * @property {number[]} gap       fewest minutes that had to pass, given how long that group took
 * @property {number[]} held      minutes lost on the step because the group in front was in the way
 * @property {number} speed       own playing speed, from holes where they had room
 * @property {number[]} cum       time par used up on reaching the step
 */

/** A group this many minutes above the smallest possible gap is still counted as waiting. */
export const SLACK = 2.5;
/** How quickly older holes stop saying something about the current speed (half-life in minutes). */
const MEMORY = 100;
/** How fast an estimate drifts away from the truth: this many minutes after one minute, twice as many after four. */
const DRIFT = 0.7;
/** Nobody plays faster than this share of time par. */
const SPRINT = 0.6;
/** A time that is off by less than this many minutes counts as seen. */
const EXACT = 1;
/** Minutes a tee off may differ from the tee time when nobody noted it. */
const LOOSE_START = 3;
/** Minutes of evidence the first assumption about speed is worth. Keeps one lost ball from looking like a slow group. */
const DOUBT = 12;
const EPS = 1e-6;

/**
 * How much of a delay was waiting and not slow play, judged by the distance to
 * the group in front. 1 when they were right behind it, 0 when there was room.
 * When the times are blurred, the benefit of the doubt goes to the group.
 * @param {number} room  minutes since the group in front started the hole
 * @param {number} gap   fewest minutes possible
 * @param {number} [blur]  minutes the room may be off
 */
export const waitingShare = (room, gap, blur = 0) => Math.min(1, Math.max(0, (gap + SLACK + blur + 1 - room) / 2));

/** Minutes an estimate may be off, some time after the last observation and, if there is one, before the next. @param {number} after @param {number} [before] */
export const blurOf = (after, before = Infinity) => DRIFT * Math.sqrt(Math.max(0, before === Infinity ? after : (after * before) / Math.max(EPS, after + before)));

/**
 * The next group can play once the one in front is out of range. That takes a
 * fixed share of the hole, so a slow group on it keeps the next one waiting longer.
 * @param {{gap: number, mins: number}} hole
 * @param {number} took  minutes the group in front needs for the hole
 */
const clearAfter = (hole, took) => hole.gap * Math.min(3, Math.max(0.7, took / hole.mins));

/**
 * Play everyone forward from what is known.
 * @param {{gap: number, mins: number}[]} holes
 * @param {Runner[]} runners
 * @param {number} now
 * @param {Record<string, number>} [speeds]  replaces a group's speed from here on, for what-if questions
 * @returns {Map<string, Track>}
 */
export function playForward(holes, runners, now, speeds = {}) {
  /** @type {Map<string, Track>} */
  const tracks = new Map();
  /** @type {Map<string, {r: Runner, used: number, par: number, gone: boolean}>} */
  const state = new Map();
  /** Who started each hole last, and who before them. @type {(Turn|null)[]} */
  const last = holes.map(() => null);
  /** Minutes the group behind has to leave free. @param {number} hole @param {Turn|null} front */
  const gapBehind = (hole, front) => {
    const next = front && tracks.get(front.id)?.ready[front.i + 1];
    return front && next != null ? clearAfter(holes[hole], next - front.at) : holes[hole].gap;
  };
  /** Groups standing on a tee until this group has started that hole. @type {Map<string, Step[]>} */
  const behind = new Map();
  const nextGroup = startsBehind(holes, runners);
  const dueBefore = firstTee(runners);
  /** Minutes each group's own times may be off. @type {Map<string, number[]>} */
  const off = new Map(runners.map(r => [r.id, []]));
  const queue = new Heap();
  const release = (/** @type {string} */ id) => {
    behind.get(id)?.forEach(step => queue.push(step));
    behind.delete(id);
  };

  for (const r of runners) {
    const cum = [0];
    for (const p of r.par) cum.push(cum[cum.length - 1] + p);
    tracks.set(r.id, { enter: [], known: [], blur: [], ready: [], front: [], room: [], gap: [], held: [], speed: speeds[r.id] ?? r.speed, cum });
    state.set(r.id, { r, used: r.speed * DOUBT, par: DOUBT, gone: false });
    queue.push({ t: r.start ?? unrecordedStart(r, cum), id: r.id, i: 0, known: r.start !== null, blur: r.start === null ? LOOSE_START : 0, by: Infinity });
  }

  for (let step = queue.pop(); step; step = queue.pop()) {
    const { id, i, t } = step;
    let { known } = step;
    const track = /** @type {Track} */ (tracks.get(id));
    const s = /** @type {{r: Runner, used: number, par: number, gone: boolean}} */ (state.get(id));
    const { r } = s;

    // Nobody overtakes: if the group in front has not started this hole yet, stand behind them.
    const f = known && step.blur < EXACT ? null : i > 0 ? track.front[i - 1] : dueBefore.get(id);
    if (f) {
      const o = /** @type {{r: Runner, gone: boolean}} */ (state.get(f.id));
      const theirs = f.i + 1;
      if (!o.gone && o.r.path[theirs] === r.path[i] && tracks.get(f.id)?.enter[theirs] === undefined) {
        const line = behind.get(f.id);
        if (line) line.push(step); else behind.set(f.id, [step]);
        continue;
      }
    }

    // Take the hole, or wait on the tee until the group in front is out of range.
    let at = t;
    let front = null;
    let gap = 0;
    if (i < r.path.length) {
      const hole = r.path[i];
      front = last[hole];
      gap = gapBehind(hole, front);
      if (front && !known) at = Math.max(t, front.at + gap);
      else if (front && step.blur >= EXACT) at = Math.max(t, Math.min(front.at + gap, step.by)); // read off a line, so the line may bend
      // Nobody noted when they teed off, but they were seen soon after.
      const latest = i === 0 && !known && r.seen.length ? Math.max(t, r.seen[0].t - parAt(track.cum, r.seen[0].x) / 2) : Infinity;
      if (at > latest) { at = latest; known = true; }
      // They were here before the estimate for another group, so they stand in front of it.
      /** @type {Turn|null} */
      let later = null;
      while (front && at < front.at) { later = front; front = front.prev; }
      const turn = { id, i, at, prev: front };
      if (later) { later.prev = turn; gap = gapBehind(hole, front); } else last[hole] = turn;
    }
    track.enter[i] = at;
    track.known[i] = known;
    off.get(id)?.push(step.blur);
    track.blur[i] = Math.hypot(step.blur, front ? off.get(front.id)?.[front.i] ?? 0 : 0);
    track.ready[i] = Math.min(t, at);
    track.front[i] = front && { id: front.id, i: front.i };
    track.room[i] = front ? at - front.at : Infinity;
    track.gap[i] = gap;

    // Now the previous hole is complete: split its delay into waiting and slow play.
    if (i > 0) {
      const took = at - track.enter[i - 1];
      const par = r.par[i - 1];
      const share = known ? waitingShare(track.room[i], gap, track.blur[i]) : 1;
      const own = s.used / s.par;
      const waited = known ? share * Math.max(0, took - par * own) : at - track.ready[i];
      track.held[i - 1] = Math.min(waited, Math.max(0, took - par));
      if (known) {
        const weight = 0.5 ** (Math.max(0, now - at) / MEMORY);
        s.used += (took - waited) * weight;
        s.par += par * weight;
      }
    }
    const next = i < r.path.length ? nextStep(r, track, i, s, speeds[id], nextGroup.get(id) ?? [], holes) : null;
    if (next && (r.left === null || next.t < r.left)) {
      track.ready[i + 1] = next.t;
      queue.push({ ...next, id });
    } else s.gone = true;
    release(id);
  }
  return tracks;
}

/**
 * When does this group start step i + 1?
 * @param {Runner} r @param {Track} track @param {number} i
 * @param {{used: number, par: number}} evidence
 * @param {number|undefined} forced
 * @param {number[]} behind  when the next group started each step
 * @param {{gap: number}[]} holes
 */
function nextStep(r, track, i, evidence, forced, behind, holes) {
  const { cum, enter } = track;
  const n = r.path.length;

  // The last thing known about them before step i + 1.
  let from = { t: enter[0], x: 0 };
  for (const p of r.seen) if (p.x < i + 1 - EPS && p.t > from.t) from = p;
  // The first thing known at or after it.
  const to = r.seen.find(p => p.t > from.t && p.x >= i + 1 - EPS) ?? (r.end !== null && r.end > from.t ? { t: r.end, x: n } : null);
  const start = parAt(cum, from.x);
  if (to) {
    // Read the time off the straight line between the two sightings, or from where the group in front let them go.
    const a = enter[i] > from.t ? { t: enter[i], par: cum[i] } : { t: from.t, par: start };
    const end = parAt(cum, to.x);
    const t = a.t + ((cum[i + 1] - a.par) / Math.max(EPS, end - a.par)) * (to.t - a.t);
    return { t: Math.max(enter[i], t), i: i + 1, known: true, blur: blurOf(t - from.t, to.t - t), by: to.t - (end - cum[i + 1]) * SPRINT };
  }

  // Nobody saw them further on: they play on at their own speed.
  const onHole = from.x >= i;
  const since = onHole ? from.t : enter[i];
  const done = onHole ? start : cum[i];
  let { used, par } = evidence;
  if (onHole && from.x > i) {
    // What they have done of the current hole counts too, unless they were right behind somebody.
    const took = from.t - enter[i];
    const share = waitingShare(track.room[i], track.gap[i], track.blur[i]);
    used += took - share * Math.max(0, took - (start - cum[i]));
    par += start - cum[i];
  }
  let speed = forced ?? Math.min(2.5, Math.max(0.5, used / par));
  track.speed = speed;

  // A group that started behind them was seen further on, so they got there sooner than assumed.
  for (let k = i + 1; k < n; k++) {
    if (!(behind[k] > from.t)) continue; // the other group went by before this one was last seen
    const by = behind[k] - Math.min(holes[r.path[k]].gap, (behind[k] - from.t) / 2);
    speed = Math.min(speed, Math.max(0.1, (by - since) / (cum[k] - done)));
  }
  const t = since + (cum[i + 1] - done) * speed;
  return { t, i: i + 1, known: false, blur: blurOf(t - from.t), by: Infinity };
}

/** Time par used up at a position. @param {number[]} cum @param {number} x */
export function parAt(cum, x) {
  const i = Math.min(cum.length - 2, Math.max(0, Math.floor(x)));
  return cum[i] + (x - i) * (cum[i + 1] - cum[i]);
}

/**
 * Position at a moment. Between holes they stand on the next tee, so the last
 * stretch of a hole can be flat.
 * @param {Runner} r @param {Track} track @param {number} t
 */
export function positionAt(r, track, t) {
  const { enter, ready } = track;
  const last = enter.length - 1;
  if (t < enter[0]) return 0;
  let i = 0;
  while (i < last && enter[i + 1] <= t) i++;
  if (i >= r.path.length) return r.path.length;
  /** @type {Point} */
  let a = { t: enter[i], x: i };
  /** @type {Point|null} */
  let b = null;
  for (const p of r.seen) {
    if (p.x <= i || p.x >= i + 1) continue;
    if (p.t <= t) { if (p.t > a.t) a = p; } else { b = p; break; }
  }
  if (!b) {
    if (i === last) return a.x; // they left from here
    b = { t: ready[i + 1], x: i + 1 };
  }
  if (b.t <= a.t) return Math.min(b.x, i + 1 - 1e-3);
  return Math.min(i + 1 - 1e-3, a.x + Math.min(1, (t - a.t) / (b.t - a.t)) * (b.x - a.x));
}

/** Minute at which a group reached a position. The other way round from positionAt. @param {Runner} r @param {Track} track @param {number} x */
export function timeAt(r, track, x) {
  const { enter, ready } = track;
  const i = Math.floor(x);
  if (enter[i] === undefined) return Infinity;
  if (enter[i + 1] === undefined) return enter[i];
  let a = { t: enter[i], x: i };
  let b = { t: ready[i + 1], x: i + 1 };
  for (const p of r.seen) {
    if (p.x > a.x && p.x <= x && p.t > a.t) a = p;
    if (p.x > x && p.x < b.x && p.t < b.t) b = p;
  }
  return a.t + ((x - a.x) / Math.max(EPS, b.x - a.x)) * Math.max(0, b.t - a.t);
}

/**
 * If a group is seen on hole 6, the group that started before it is on hole 6 or
 * beyond. This gives, for every group, the minute at which the next one started
 * each step. Only used between groups playing the same holes in the same order.
 * @param {{gap: number}[]} holes @param {Runner[]} runners
 */
function startsBehind(holes, runners) {
  /** @type {Map<string, Runner[]>} */
  const lines = new Map();
  for (const r of runners) {
    const key = r.path.join();
    const line = lines.get(key);
    if (line) line.push(r); else lines.set(key, [r]);
  }
  /** @type {Map<string, number[]>} */
  const out = new Map();
  for (const line of lines.values()) {
    line.sort((a, b) => (a.start ?? a.tee) - (b.start ?? b.tee) || (a.id < b.id ? -1 : 1));
    let next = /** @type {number[]} */ (Array(line[0].path.length).fill(Infinity));
    for (const r of line.reverse()) {
      out.set(r.id, next);
      const start = r.start ?? r.tee;
      next = next.map((t, i) => {
        const p = i > 0 && r.seen.find(s => s.x >= i);
        const mine = Math.min(t - holes[r.path[i]].gap, p ? p.t : Infinity);
        return mine > start ? mine : Infinity; // impossible means they were let through
      });
    }
  }
  return out;
}

/** Who is due on the same tee just before each group. @param {Runner[]} runners */
function firstTee(runners) {
  /** @type {Map<string, {id: string, i: number}>} */
  const out = new Map();
  /** @type {Map<number, string>} */
  const lastOn = new Map();
  for (const r of [...runners].sort((a, b) => a.tee - b.tee || (a.id < b.id ? -1 : 1))) {
    const before = lastOn.get(r.path[0]);
    if (before !== undefined) out.set(r.id, { id: before, i: -1 });
    lastOn.set(r.path[0], r.id);
  }
  return out;
}

/**
 * Start time when nobody recorded it. An early sighting means they went off
 * early. When they are first seen on one of the first two holes and late, they
 * started late: a delay on the tee is not slow play.
 * @param {Runner} r @param {number[]} cum
 */
function unrecordedStart(r, cum) {
  const p = r.seen[0];
  if (!p) return r.tee;
  const early = Math.min(r.tee, p.t - parAt(cum, p.x) * 0.75);
  return p.x < 2 ? Math.max(early, p.t - parAt(cum, p.x)) : early;
}

/** @typedef {{t: number, id: string, i: number, known: boolean, blur: number, by: number}} Step */
/** A group on its hole `i`, at the moment it started there. @typedef {{id: string, i: number, at: number, prev: Turn|null}} Turn */

/** On a tie the group further round goes first, then a fixed order, so input order never matters. @param {Step} p @param {Step} q */
const less = (p, q) => (p.t !== q.t ? p.t < q.t : p.i !== q.i ? p.i > q.i : p.id < q.id);

/** Smallest first. */
class Heap {
  /** @type {Step[]} */
  a = [];
  /** @param {Step} v */
  push(v) {
    const { a } = this;
    let k = a.push(v) - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (!less(a[k], a[up])) break;
      [a[k], a[up]] = [a[up], a[k]];
      k = up;
    }
  }
  pop() {
    const { a } = this;
    const top = a[0];
    const end = a.pop();
    if (a.length && end) {
      a[0] = end;
      for (let k = 0; ;) {
        const l = 2 * k + 1;
        let m = k;
        if (l < a.length && less(a[l], a[m])) m = l;
        if (l + 1 < a.length && less(a[l + 1], a[m])) m = l + 1;
        if (m === k) break;
        [a[k], a[m]] = [a[m], a[k]];
        k = m;
      }
    }
    return top;
  }
}
