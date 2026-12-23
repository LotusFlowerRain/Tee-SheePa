// From a day's log to the board: where everyone is, who is losing time, whose
// doing it is, and where sending somebody would help most.
// @ts-check
import { HOUR, MINUTE, dayKey } from './time.js';
import { centreOf, minsPerHole, pathOf, pathOnlyExtra } from './course.js';
import { blurOf, parAt, playForward, positionAt, timeAt, waitingShare } from './queue.js';
import { sunsetOn } from './sun.js';

/** @typedef {import('./types.d.ts').Board} Board */
/** @typedef {import('./types.d.ts').Call} Call */
/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').Day} Day */
/** @typedef {import('./types.d.ts').Group} Group */
/** @typedef {import('./types.d.ts').GroupView} GroupView */
/** @typedef {import('./types.d.ts').Hold} Hold */
/** @typedef {import('./types.d.ts').LiveFix} LiveFix */
/** @typedef {import('./queue.js').Runner} Runner */
/** @typedef {import('./queue.js').Track} Track */

/** Each golfer less saves about a minute a hole, when nobody is in the way. The goal has some room in it, so four play at 0.95. */
const SPEED_BY_SIZE = [0.95, 0.65, 0.8, 0.88, 0.95, 1.03, 1.1, 1.17, 1.25];
/** Speed of a group that has been asked to catch up. */
const CATCHING_UP = 0.88;
/** A group that has been spoken to gets about two holes to close the gap. */
const AFTER_VISIT = 25;
/** After that it is left alone as long as it does not lose more than this many minutes again. */
const STILL_TRYING = 2;
/** A line with nobody to blame is only worth a word when this many groups lose this many minutes. */
const LINE_GROUPS = 2, LINE_MINUTES = 10;
/** Minutes after sunset when it is too dark to play. */
const DUSK = 20;
/** Minutes of play before a group says something about the whole field, and how many such groups it takes. */
const FIELD_MINUTES = 40, FIELD_GROUPS = 5;

/** Minutes an unseen group has to lose on a hole to count as standing in a line. */
const IN_LINE = 1;

/** Minutes without news after which a tracker is not "live" and a sighting is only a guess. */
export const LIVE_FOR = 5;
export const SEEN_FOR = 20;

/**
 * A clock that stands still while play is stopped, so that a lightning delay
 * does not make every group look slow.
 * @param {Hold[]} holds @param {number} base @param {number} now
 */
export function playClock(holds, base, now) {
  const stops = holds.map(h => ({ from: h.from, to: h.to ?? Math.max(now, h.from) })).sort((a, b) => a.from - b.from);
  return {
    /** @param {number} ms */
    minute(ms) {
      let paused = 0;
      for (const s of stops) paused += Math.max(0, Math.min(ms, s.to) - s.from);
      return (ms - base - paused) / MINUTE;
    },
    /** @param {number} min */
    wall(min) {
      let ms = base + min * MINUTE;
      for (const s of stops) if (ms > s.from) ms += s.to - s.from;
      return ms;
    },
  };
}

/** Position reached from `x` after some minutes at time par. @param {number[]} cum @param {number} x @param {number} minutes */
function advance(cum, x, minutes) {
  const goal = parAt(cum, x) + Math.max(0, minutes);
  let i = Math.floor(x);
  while (i < cum.length - 2 && cum[i + 1] <= goal) i++;
  return Math.min(cum.length - 1, i + (goal - cum[i]) / (cum[i + 1] - cum[i]));
}

/**
 * Turn sightings into points on the path.
 * "They are on 7" leaves a whole hole of doubt. It is read as the spot on 7
 * closest to where time par would have them, so a vague report never raises an
 * alarm by itself. When reports contradict each other the latest one counts.
 * @param {{t: number, i: number, part: number|null}[]} sightings @param {number[]} cum @param {number} start
 */
export function placeSightings(sightings, cum, start) {
  /** @type {import('./queue.js').Point[]} */
  const points = [];
  for (const s of sightings) {
    while (points.length && points[points.length - 1].x > s.i + (s.part ?? 1)) points.pop();
    const from = points[points.length - 1] ?? { t: start, x: 0 };
    const x = s.part ?? Math.min(0.9, Math.max(0.1, advance(cum, from.x, s.t - from.t) - s.i));
    points.push({ t: s.t, x: Math.max(from.x, s.i + Math.min(x, 0.999)) });
  }
  return points;
}

/**
 * Minutes for each hole of a group. Holes that a cart played while carts had to
 * stay on the paths get more of them, and a forecast follows the rule of now.
 * @param {Course} course @param {Day} day @param {Group} g @param {number[]} path @param {number} now
 */
function parsOf(course, day, g, path, now) {
  const mins = minsPerHole(course, g.mode), par = path.map(h => mins[h]);
  if (g.mode === 'walk' || !day.paths.length) return par;
  let at = g.startedAt ?? g.tee;
  return par.map((m, i) => {
    at = g.seen.find(s => s.i === i)?.at ?? at;
    const t = Math.min(at, now), longer = day.paths.some(p => t >= p.from && (p.to === null || t < p.to)) ? m + pathOnlyExtra(course.holes[path[i]].par) : m;
    at += longer * MINUTE;
    return longer;
  });
}

/**
 * Prepare the groups of a day for the queue model.
 * @param {Course} course @param {Day} day @param {Record<string, LiveFix>} live
 * @param {ReturnType<typeof playClock>} clock @param {number} now
 */
function lineUp(course, day, live, clock, now) {
  /** @type {Runner[]} */
  const runners = [];
  for (const g of Object.values(day.groups)) {
    if (g.status === 'noshow') continue;
    const path = pathOf(course, g.route, g.from);
    const par = parsOf(course, day, g, path, now);
    const cum = [0];
    for (const p of par) cum.push(cum[cum.length - 1] + p);

    let tee = clock.minute(g.tee);
    const started = g.startedAt === null ? null : clock.minute(g.startedAt);
    // Without "assume on time" a group that nobody has seen start is still in the shop.
    if (started === null && !course.assumeOnTime && !g.seen.length && !live[g.id]) tee = Math.max(tee, clock.minute(now) + 1);
    // Whose time comes while play is stopped waits in the clubhouse. On a clock that stands still all of them have
    // the same minute as the stop, so they get a moment more each, and go out after it in the order of their times.
    const hold = started === null ? day.holds.find(h => g.tee >= h.from && (h.to === null || g.tee <= h.to)) : null;
    if (hold) tee += 0.01 + (g.tee - hold.from) / HOUR / 1000;

    const sightings = g.seen.map(s => ({ t: clock.minute(s.at), i: s.i, part: s.part }));
    const fix = live[g.id];
    if (fix && !(g.seen.length && g.seen[g.seen.length - 1].at > fix.at)) sightings.push({ t: clock.minute(fix.at), i: fix.i, part: fix.part });
    const usable = sightings.filter(s => s.i < path.length && (started === null || s.t > started));
    runners.push({
      id: g.id, path, par, tee, start: started,
      seen: placeSightings(usable, cum, started ?? tee),
      end: g.status === 'finished' && g.finishedAt !== null ? clock.minute(g.finishedAt) : null,
      left: g.status === 'left' && g.finishedAt !== null ? clock.minute(g.finishedAt) : null,
      speed: SPEED_BY_SIZE[Math.min(SPEED_BY_SIZE.length - 1, Math.max(1, g.size))],
    });
  }
  return runners;
}

/**
 * The state of the whole course at a moment.
 * @param {Course} course
 * @param {Day} day
 * @param {Record<string, LiveFix>} live  latest tracker reading per group
 * @param {number} now
 * @returns {Board}
 */
export function readBoard(course, day, live, now) {
  const all = Object.values(day.groups);
  const base = Math.min(now, ...all.map(g => g.tee));
  const clock = playClock(day.holds, base, now);
  const t = clock.minute(now);
  const runners = lineUp(course, day, live, clock, now);
  const tracks = playForward(course.holes, runners, t);
  const runnerOf = new Map(runners.map(r => [r.id, r]));

  /** @type {Record<string, GroupView>} */
  const byId = {};
  for (const g of all) byId[g.id] = viewOf(course, g, runnerOf.get(g.id), tracks, live[g.id], clock, t, now, runnerOf);

  // Which holes have somebody on them right now?
  const busy = new Set();
  for (const v of Object.values(byId)) if (v.hole !== null) busy.add(v.hole);
  for (const v of Object.values(byId)) {
    if (v.hole === null || !v.ahead) continue;
    const front = byId[v.ahead];
    for (let k = Math.floor(v.pos) + 1; k < v.path.length && v.open.length < 4; k++) {
      if (busy.has(v.path[k]) || v.path[k] === front.hole) break;
      v.open.push(v.path[k]);
    }
  }
  const field = fieldSpeed(byId);
  for (const v of Object.values(byId)) settleState(course, v, field, v.seenAgo === null ? 0 : t - clock.minute(now - v.seenAgo * MINUTE));
  for (const v of Object.values(byId)) {
    // Two groups in a row look slow, and nobody has seen the first one lately: one visit answers both.
    // Not when there are open holes between them: then this one is slow, whatever the first one does.
    const front = v.state === 'slow' && v.doubt && !v.open.length ? byId[v.doubt] : null;
    if (front && (front.state === 'slow' || front.stuck)) { v.stuck = true; v.state = 'held'; }
  }
  for (const v of Object.values(byId)) v.heldBy = headOfLine(v, byId);

  const groups = Object.values(byId).sort((a, b) => a.startAt - b.startAt || (a.id < b.id ? -1 : 1));
  const playing = groups.filter(v => v.hole !== null);
  // The next group on the tee says how late it runs, and after the last one that one.
  const next = groups.find(v => v.state === 'booked' || v.state === 'late'), onTee = next ?? groups.findLast(v => v.state !== 'noshow');
  const seenAt = playing.flatMap(v => (v.seenAgo === null ? [] : [now - v.seenAgo * MINUTE]));

  const centre = centreOf(course);
  const sunset = centre ? sunsetOn(dayKey(now, course.tz), centre[0], centre[1]) : null;

  return {
    now, groups, byId,
    calls: findCalls(course, groups, byId, runners, tracks, clock, now),
    onCourse: playing.length,
    finished: groups.filter(v => v.state === 'finished').length,
    teeLate: onTee ? Math.max(0, (onTee.startAt - onTee.group.tee) / MINUTE) : 0,
    lastSeenAt: seenAt.length ? Math.max(...seenAt) : null,
    hold: day.holds.find(h => h.to === null) ?? null,
    pathOnly: day.pathOnly,
    field,
    sunset,
    dark: sunset === null ? [] : groups
      .filter(v => (v.hole !== null || v.state === 'booked' || v.state === 'late') && v.finishAt > sunset + DUSK * MINUTE)
      .map(v => v.id),
  };
}

/**
 * @param {Course} course @param {Group} g @param {Runner|undefined} r @param {Map<string, Track>} tracks
 * @param {LiveFix|undefined} fix @param {ReturnType<typeof playClock>} clock
 * @param {number} t @param {number} now @param {Map<string, Runner>} runnerOf
 * @returns {GroupView}
 */
function viewOf(course, g, r, tracks, fix, clock, t, now, runnerOf) {
  /** @type {GroupView} */
  const v = {
    id: g.id, group: g, state: 'noshow', path: r?.path ?? pathOf(course, g.route, g.from),
    startAt: g.tee, finishAt: g.tee, pos: 0, hole: null, trust: 'guess', seenAgo: null,
    phone: false, due: 0, over: 0, own: 0, held: 0, speed: 1, times: [], onHole: 0,
    ahead: null, gapAhead: null, open: [], stuck: false, heldBy: null, doubt: null,
  };
  const track = tracks.get(g.id);
  if (!r || !track) return v;

  const n = r.path.length;
  const { enter } = track;
  const whole = enter.length > n;
  v.startAt = clock.wall(enter[0]);
  v.finishAt = whole ? clock.wall(enter[n]) : (g.finishedAt ?? clock.wall(enter[enter.length - 1]));
  v.speed = track.speed;

  const done = g.status === 'finished' || g.status === 'left' || (whole && enter[n] <= t);
  const here = done ? enter.length - 1 : t < enter[0] ? 0 : positionAt(r, track, t);
  const step = Math.floor(here);
  /** Minutes blamed on them while the group in front was out of sight. @type {Record<string, number>} */
  const unsure = {};
  // An unseen group that stood in a line itself was probably further back than
  // it is drawn, so the group behind it was waiting as well.
  const inLine = (/** @type {{id: string, i: number}|null} */ f) => {
    const other = f && tracks.get(f.id);
    return !!other && !other.known[f.i] && (other.held[f.i - 1] ?? 0) > IN_LINE;
  };
  for (let i = 0; i < (done ? enter.length - 1 : step); i++) {
    const mins = enter[i + 1] - enter[i];
    const front = track.front[i + 1];
    const rest = Math.max(0, mins - r.par[i] - track.held[i]);
    const blind = !!front && !tracks.get(front.id)?.known[front.i];
    const held = track.held[i] + (inLine(front) ? rest : 0);
    v.times.push({ mins, over: mins - r.par[i], held, known: track.known[i + 1] });
    v.held += held;
    if (front && blind && !inLine(front)) unsure[front.id] = (unsure[front.id] ?? 0) + rest;
  }

  if (done) {
    v.state = g.status === 'left' ? 'left' : 'finished';
    v.pos = g.status !== 'left' ? n : here;
    v.due = track.cum[enter.length - 1];
    v.over = enter[enter.length - 1] - enter[0] - v.due;
    v.own = v.over - v.held;
    return v;
  }
  if (t < enter[0]) {
    v.state = !course.assumeOnTime && now > g.tee + 5 * MINUTE ? 'late' : 'booked';
    return v;
  }

  v.pos = here;
  v.hole = r.path[step];
  v.onHole = t - enter[step];
  const ready = track.ready[step + 1];
  if (enter[step + 1] > ready && t > ready) v.held += t - ready;
  v.due = parAt(track.cum, here);
  v.over = t - enter[0] - v.due;
  v.own = v.over - v.held;

  const lastSeen = g.seen[g.seen.length - 1];
  const lastAt = Math.max(fix?.at ?? 0, lastSeen?.at ?? 0, g.startedAt ?? 0);
  if (lastAt) {
    v.seenAgo = Math.max(0, (now - lastAt) / MINUTE);
    const byTracker = fix ? fix.at >= lastAt : (lastSeen?.src === 'tracker' || lastSeen?.src === 'phone') && lastSeen.at >= lastAt;
    v.phone = byTracker && (fix && fix.at >= lastAt ? fix.phone === true : lastSeen?.src === 'phone');
    v.trust = byTracker && v.seenAgo <= LIVE_FOR ? 'live' : v.seenAgo <= SEEN_FOR ? 'seen' : 'guess';
  }

  const front = track.front[step];
  if (front) {
    const f = /** @type {Track} */ (tracks.get(front.id));
    v.ahead = front.id;
    v.gapAhead = t - timeAt(/** @type {Runner} */ (runnerOf.get(front.id)), f, front.i + here - step);
    const lastSaw = runnerOf.get(front.id)?.seen.at(-1)?.t ?? f.enter[0];
    const close = waitingShare(Math.min(v.gapAhead, track.room[step]), track.gap[step], Math.max(track.blur[step], blurOf(t - lastSaw))) >= 0.5;
    const onTee = enter[step + 1] - ready > 0.5 && t > ready - 1;
    v.stuck = onTee || ((close || inLine(front)) && v.over >= 3); // close behind is normal, close behind and late is a line
    const lost = unsure[front.id] ?? 0;
    if (lost > 3 && lost > v.own / 3) v.doubt = front.id;
  }
  return v;
}

/**
 * When everybody is slow, nobody is: the greens are fast, it blows, or the goal
 * is wrong. The middle group of the day sets the standard for the others.
 * @param {Record<string, GroupView>} byId
 */
function fieldSpeed(byId) {
  const speeds = Object.values(byId)
    .filter(v => v.trust !== 'guess' && v.over - v.held !== 0 && v.due > FIELD_MINUTES)
    .map(v => v.speed).sort((a, b) => a - b);
  return speeds.length < FIELD_GROUPS ? 1 : Math.min(1.3, Math.max(1, speeds[Math.floor((speeds.length - 1) / 2)]));
}

/** @param {Course} course @param {GroupView} v @param {number} field @param {number} unseenFor minutes of play since somebody saw them */
function settleState(course, v, field, unseenFor) {
  if (v.hole === null) return;
  const { watch, act } = course.limits;
  // The longer nobody has seen them, the more it takes to call them slow.
  const unseen = v.trust === 'live' ? 0 : Math.min(8, unseenFor * 0.15);
  const margin = unseen + (field - 1) * v.due;
  const own = v.own - margin;
  if (v.stuck) v.state = v.over >= watch ? 'held' : 'ok';
  else if (own >= act) v.state = 'slow';
  else if (own >= watch || (v.over - margin >= act && v.open.length > 0)) v.state = 'watch';
  else v.state = 'ok';
}

/** Follow the line of waiting groups to its head. @param {GroupView} v @param {Record<string, GroupView>} byId */
function headOfLine(v, byId) {
  let cur = v;
  const passed = new Set([v.id]);
  while (cur.stuck && cur.ahead && !passed.has(cur.ahead)) {
    const front = byId[cur.ahead];
    if (front.hole === null) break;
    passed.add(front.id);
    cur = front;
  }
  return cur === v ? null : cur.id;
}

/**
 * @param {Course} course @param {GroupView[]} groups @param {Record<string, GroupView>} byId
 * @param {Runner[]} runners @param {Map<string, Track>} tracks @param {ReturnType<typeof playClock>} clock @param {number} now
 * @returns {Call[]}
 */
function findCalls(course, groups, byId, runners, tracks, clock, now) {
  const t = clock.minute(now);
  /** @type {Map<string, string[]>} */
  const lines = new Map();
  for (const v of groups) if (v.heldBy) lines.set(v.heldBy, [...(lines.get(v.heldBy) ?? []), v.id]);

  /** @type {Call[]} */
  const calls = [];
  for (const v of groups) {
    if (v.hole === null) continue;
    const waiting = lines.get(v.id) ?? [];
    const line = waiting.filter(id => byId[id].held >= 5).length;
    const kind = v.state === 'slow' ? 'slow' : line >= 3 ? 'backup' : null;
    if (!kind) continue;

    // What if they picked up the pace now? Play the rest of the day both ways.
    const better = playForward(course.holes, runners, t, { [v.id]: Math.min(v.speed, CATCHING_UP) });
    let lost = 0, golferMinutes = 0;
    /** @type {string[]} */
    const affected = [];
    for (const [id, track] of tracks) {
      if (id === v.id) continue;
      const a = track.enter[track.enter.length - 1], b = better.get(id)?.enter.at(-1) ?? a;
      const diff = a - b;
      if (diff < 0.5) continue;
      lost += diff;
      golferMinutes += diff * byId[id].group.size;
      if (diff >= 3) affected.push(id);
    }
    // Nobody is behind them, or nobody would be faster: a visit would change nothing.
    if (kind === 'slow' ? !waiting.length && !affected.length : affected.length < LINE_GROUPS || lost < LINE_MINUTES) continue;
    calls.push({ kind, group: v.id, hole: v.hole, waiting, affected, lost, golferHours: golferMinutes / 60, ...stageOf(v, clock, now) });
  }
  const rank = (/** @type {Call} */ c) => (c.kind === 'slow' ? 1e6 : 0) + c.lost + c.waiting.length;
  return calls.sort((a, b) => rank(b) - rank(a));
}

/**
 * What was done about a group, and whether it helped. The clock stands still
 * while play is stopped, so nobody runs out of time to catch up in the shelter.
 * @param {GroupView} v @param {ReturnType<typeof playClock>} clock @param {number} now @returns {Pick<Call, 'stage'|'since'|'visits'|'gained'>}
 */
function stageOf(v, clock, now) {
  const { calls } = v.group;
  const visits = calls.filter(c => c.kind === 'visit').length;
  const c = calls[calls.length - 1];
  if (!c) return { stage: 'new', since: null, visits, gained: null };
  const gained = c.kind === 'visit' && c.outcome !== 'missed' ? gainedSince(v, clock, c) : null;
  const ago = clock.minute(now) - clock.minute(c.at);
  const call = { since: c.at, visits, gained };
  if (c.kind === 'snooze' && (c.until ?? 0) > now) return { stage: 'snoozed', ...call };
  // Somebody who is catching up is not told off again, however late they still are.
  if (c.kind === 'visit' && c.outcome !== 'missed' && (ago < AFTER_VISIT || (gained === null ? c.outcome === 'waved' : gained >= -STILL_TRYING))) return { stage: 'visited', ...call };
  if (c.kind === 'sent' && ago < 30) return { stage: 'sent', ...call };
  return { stage: 'new', ...call };
}

/** Minutes a group won back through its own play on the holes it started after a visit. @param {GroupView} v @param {ReturnType<typeof playClock>} clock @param {Group['calls'][number]} visit @returns {number|null} */
function gainedSince(v, clock, visit) {
  const at = clock.minute(visit.at);
  let t = clock.minute(v.startAt), gained = 0;
  // Who lets the next group through stands aside for one hole. That was asked of them.
  let holes = visit.outcome === 'waved' ? -1 : 0;
  for (const h of v.times) {
    if (t >= at && ++holes > 0) gained -= h.over - h.held;
    t += h.mins;
  }
  return holes > 0 ? gained : null;
}
