// Following a group along the course, from one position to the next: which
// tracker belongs to whom today, and what it finds goes into the log.
// @ts-check
import { pathOf } from '../core/course.js';
import { foldDay, inOrder, newId } from '../core/day.js';
import { distance } from '../core/geo.js';
import { around, follow, lineOf, restart } from '../core/locate.js';
import { dueOf, endOf, markOf } from '../core/round.js';
import { MINUTE, dayKey, stoppedBetween } from '../core/time.js';

/** @typedef {import('../core/types.d.ts').Day} Day */
/** @typedef {import('../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {import('../core/types.d.ts').Group} Group */
/** @typedef {import('../core/types.d.ts').Hold} Hold */
/** @typedef {import('./data.js').Data} Data */
/** @typedef {import('./data.js').Party} Party */
/** @typedef {import('./data.js').Tracker} Tracker */
/**
 * What following a group needs from one position to the next.
 * `key` changes when a person says something new about the group, then the filter starts again
 * from `last`, the latest sighting in the log. `after` is the time from which positions count.
 * `start` is when they teed off, or should, and `started` says whether somebody wrote that down.
 * `turn` is the hole the tracker is on now, with the time of the first position there and of the last one on its tee.
 * `doubt` is an earlier hole that one position spoke for, `left` the place they left when play was stopped.
 * @typedef {{key: string, mark: string, left: import('../core/types.d.ts').LonLat|null, route: string, from: number, after: number, start: number, started: boolean, doubt: number|null, last: {at: number, i: number, part: number|null}|null, turn: {i: number, at: number, onTee: number|null}|null, state: import('../core/locate.js').State|null}} Job
 */

export const EVENTS_PER_DAY = 5000;
/** Carts are handed out early and wait beside the 18th green. Positions from before this do not count. */
const EARLY = 15 * MINUTE;
/** A tracker has to be this certain of a hole before it goes into the log, and before it shows on the board. */
const CERTAIN = 0.9, LIKELY = 0.5;
/** Share of a hole that still counts as its tee, and the time a group needs there to hit. */
const TEE = 0.06, TEE_SHOTS = 3 * MINUTE;
/** Before the tee time a group only counts as started when it is this far down the first hole. People come early and wait there. */
const AWAY_FROM_TEE = 0.2;
/** This long after the start nobody can take for granted that a device begins on the first tee. */
const LATE = 10 * MINUTE;
/** After a stop a device is on its way back until it is this many metres from where it was, or for this long. After a short stop, a false alarm, it is twice the time of the stop. */
const BACK = 80, WAY_BACK = 20 * MINUTE;

/** @param {Data} data @param {number} now */
export const todayAt = (data, now) => dayKey(now, data.course().course?.tz ?? 'UTC');

/** @param {Data} data @param {string} day */
export const logOf = (data, day) => foldDay(inOrder(data.events(day)));

/** When play was stopped today. Worked out from the log once, and again when something in it changes. @param {Data} data @param {number} now @returns {Hold[]} */
export function stopsOf(data, now) {
  const today = todayAt(data, now);
  if (data.stops?.day !== today) data.stops = { day: today, list: logOf(data, today).holds };
  return data.stops.list;
}

/** Tell every tracker which group it belongs to today, and the phones when their round is over. @param {Data} data @param {Day} day */
export function giveOut(data, day) {
  for (const t of data.trackers()) {
    const next = given(t, day);
    if (JSON.stringify(next) !== JSON.stringify(t)) data.saveTracker(next);
  }
  const { course } = data.course();
  for (const phone of data.phones()) {
    const group = day.groups[phone.group], party = data.party(phone.group);
    if (!course || group?.status !== 'booked') { data.deleteParty(phone.group); continue; }
    // Another tee time or other holes move the end as well.
    data.savePhone({ ...phone, start: group.startedAt ?? group.tee, until: endOf(course, group) });
    if (party) data.saveParty({ ...party, due: dueOf(course, group), job: jobFor(group, party.job, day.holds) });
  }
}

/** The phones of a group, before the first of them has said anything. @param {import('../core/types.d.ts').Course} course @param {Group} group @param {Hold[]} stops @returns {Party} */
export const partyFor = (course, group, stops) => ({ group: group.id, lead: null, heardAt: null, due: dueOf(course, group), fix: null, job: jobFor(group, null, stops) });

/** @param {Tracker} t @param {Day} day @returns {Tracker} */
function given(t, day) {
  const group = Object.values(day.groups).find(g => g.tracker === t.id);
  const job = group?.status === 'booked' ? jobFor(group, group.id === t.group ? t.job : null, day.holds) : null;
  return { ...t, group: group?.id ?? null, job, fix: job && group?.id === t.group ? t.fix : null };
}

/** @param {Group} group @param {Job|null} old @param {Hold[]} stops @returns {Job} */
function jobFor(group, old, stops) {
  const latest = group.seen[group.seen.length - 1], told = group.seen.findLast(s => s.src !== 'tracker' && s.src !== 'phone');
  const key = [group.id, group.route, group.from, group.startedAt, told?.at, told?.i, told?.part, ...stops.flatMap(h => [h.from, h.to])].join();
  const same = old?.key === key ? old : null;
  return {
    key, mark: markOf(group), left: old?.left ?? null, route: group.route, from: group.from, after: group.startedAt ?? group.tee - EARLY,
    start: group.startedAt ?? group.tee, started: group.startedAt !== null, doubt: null,
    last: latest ? { at: latest.at, i: latest.i, part: latest.part } : null,
    turn: same?.turn ?? null, state: same?.state ?? null,
  };
}

/** A device nobody knows yet. The log may already give it to a group. @param {Data} data @param {string} id @param {number} now @returns {Tracker} */
export const newTracker = (data, id, now) =>
  given({ id, label: id, heardAt: null, battery: null, charging: null, group: null, fix: null, job: null }, logOf(data, todayAt(data, now)));

/**
 * Follow a group one position further. After a gap in the signal old positions
 * arrive in one go: they are taken in order, so the log gets the holes in between.
 * @template {Tracker|Party} T  a tracker, or the phones of a group
 * @param {Data} data @param {T} t @param {Job} job
 * @param {import('../core/locate.js').Fix} fix @param {number} now @returns {T}
 */
export function moved(data, t, job, fix, now) {
  const { course } = data.course(), isPhone = 'lead' in t;
  if (!course || fix.at < job.after || (t.fix && fix.at <= t.fix.at)) return t;
  const path = pathOf(course, job.route, job.from), line = lineOf(course, path), { last } = job;
  if (!line) return t;

  const stops = stopsOf(data, now), stop = stops.findLast(h => h.from <= fix.at);
  /** The clock that stands still while play is stopped. @param {number} at */
  const played = at => at - stoppedBetween(stops, 0, at);
  // While play is stopped they sit in the clubhouse, and before and after that they drive through other
  // holes. Their place in the queue is the one they left, whatever the device says.
  if (stop) {
    const end = stop.to ?? Infinity, on = fix.at < end, left = job.left ?? (on ? t.fix?.point ?? null : null), far = left && distance(left, fix.point) > BACK;
    if (on || (far && fix.at - end < Math.min(WAY_BACK, 2 * (end - stop.from)))) return { ...t, job: { ...job, left }, fix: t.fix && { ...t.fix, at: Math.min(fix.at, end), point: fix.point } };
    if (left) job = { ...job, left: null, turn: null, state: t.fix && !far ? restart(line, played(fix.at) - MINUTE, t.fix.i, t.fix.part) : null };
  } else if (job.left) job = { ...job, left: null }; // the stop was a mistake and has been taken back

  const place = follow(line, job.state ?? beginning(course, path, line, job, fix.at, played), { ...fix, at: played(fix.at) });
  const { i, part, sure } = place, group = /** @type {string} */ (t.group);

  // Nobody plays the holes in between in half the time. A cart that drives past
  // the last green early is not finished, and a wrong entry in the log is worse than none.
  const between = path.slice((last?.i ?? 0) + 1, place.done ? path.length : i).reduce((sum, h) => sum + course.holes[h].mins, 0);
  if (played(fix.at) - played(last?.at ?? job.after) < (between * MINUTE) / 2) return { ...t, job: { ...job, turn: null, state: null } };

  if (place.done) {
    // Away from the last green they finished when they were last on it.
    log(data, now, { at: place.off && t.fix ? t.fix.at : fix.at, type: 'group.finish', group });
    for (const other of data.trackers()) if (other.group === group && other.job) data.saveTracker({ ...other, fix: null, job: null });
    data.deleteParty(group);
    return { ...t, fix: null, job: null };
  }
  if (place.off) return { ...t, job: { ...job, state: place.state } };
  // One bad position must not send a group back to an earlier hole. A second one has to agree.
  if (t.fix && i < t.fix.i && job.doubt !== i) return { ...t, job: { ...job, state: place.state, doubt: i } };
  if (!job.started && !last && !t.fix && fix.at < job.start && i === 0 && part < AWAY_FROM_TEE) return { ...t, job: { ...job, state: place.state } };
  // A phone that is only looked at now and then is never quite certain. But when it is
  // seen further on, the place before was right as well, and belongs into the log.
  const before = t.fix && t.fix.i > (last?.i ?? 0) && i > t.fix.i ? { at: t.fix.at, i: t.fix.i, part: t.fix.part } : null;
  if (before) { log(data, now, { ...before, type: 'seen', group, src: isPhone ? 'phone' : 'tracker' }); tellOthers(data, t, before); }
  const known = before ?? last;
  const arrived = job.turn?.i === i ? job.turn : { i, at: fix.at, onTee: null };
  const turn = part < TEE ? { ...arrived, onTee: fix.at } : arrived;
  // A hole begins with the first tee shot, not when the cart arrives. Otherwise a
  // group that waits on the tee for the one in front would look slow on this hole.
  const further = sure >= CERTAIN && part >= TEE && i > (known?.i ?? 0);
  const began = Math.max(turn.at, (turn.onTee ?? turn.at) - TEE_SHOTS), here = Math.round(part * 100) / 100;
  // After a silence nobody knows when they began. Then the log says where they were, and the engine works out the rest.
  const silent = turn.at === fix.at && turn.onTee === null && here > 0.2 && fix.at - (t.fix?.at ?? job.after) > TEE_SHOTS;
  const seen = further ? silent ? { at: fix.at, i, part: here } : { at: began, i, part: 0 } : null;
  if (seen) {
    log(data, now, { ...seen, type: 'seen', group, src: isPhone ? 'phone' : 'tracker' });
    tellOthers(data, t, seen);
  }
  return {
    ...t, job: { ...job, last: seen ?? known, turn, state: place.state, doubt: null },
    fix: sure >= LIKELY ? { at: fix.at, i, part: here, point: fix.point, ...(isPhone ? { phone: true } : {}) } : t.fix,
  };
}

/**
 * What is known before the first position: where the log says they were, or else how far they should be by now.
 * Golfers also connect on the fifth hole.
 * @param {import('../core/types.d.ts').Course} course @param {number[]} path @param {import('../core/locate.js').Line} line @param {Job} job @param {number} at
 * @param {(at: number) => number} played
 */
function beginning(course, path, line, { last, start }, at, played) {
  if (last) return restart(line, played(last.at), last.i, last.part);
  if (played(at) < played(start) + LATE) return null;
  return around(line, played(at), Math.min(1, (played(at) - played(start)) / (path.reduce((sum, h) => sum + course.holes[h].mins, 0) * MINUTE)) * path.length);
}

/** A tracker and the phones of a group can both follow it. What one of them wrote, the other does not write again. @param {Data} data @param {Tracker|Party} me @param {{at: number, i: number, part: number}} last */
function tellOthers(data, me, last) {
  for (const t of data.trackers()) if (t.group === me.group && t.job && !('id' in me && me.id === t.id) && (t.job.last?.i ?? 0) < last.i) data.saveTracker({ ...t, job: { ...t.job, last } });
  const p = 'lead' in me || !me.group ? null : data.party(me.group);
  if (p?.job && (p.job.last?.i ?? 0) < last.i) data.saveParty({ ...p, job: { ...p.job, last } });
}

/** Write what a tracker found into the log of today. @param {Data} data @param {number} now @param {Record<string, unknown> & {at: number, type: 'seen'|'group.finish'}} e */
function log(data, now, e) {
  const today = todayAt(data, now);
  if (data.day(today).seq < EVENTS_PER_DAY) data.append(today, [/** @type {DayEvent} */ ({ id: newId(now), ...e })], null);
}
