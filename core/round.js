// One round on a golfer's own phone. The phone gets the holes in the order the
// group plays them and the outlines of the greens. It gets no names and nothing
// about other groups.
// @ts-check
import { isMapped, minsPerHole, pathOf } from './course.js';
import { distance, nearestHole, planAround } from './geo.js';
import { HOUR, MINUTE, stoppedBetween } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').Day} Day */
/** @typedef {import('./types.d.ts').Group} Group */
/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** @typedef {import('./types.d.ts').OpenTime} OpenTime */
/** @typedef {import('./types.d.ts').Round} Round */

/** A phone can connect this long before the tee time. */
const SOON = 2 * HOUR;
/** The round is over for a phone after this share of the goal and a while for the last putt, whatever the log says. */
const LONGEST = 1.6, AFTER = 30 * MINUTE;
/** Metres from the end of a hole within which its green has to be. */
const GREEN_WITHIN = 45;
/** Metres from the nearest hole within which somebody is on the course. */
const ON_COURSE = 300;

/** @param {Pick<Group, 'startedAt'|'tee'>} g */
const beginOf = g => g.startedAt ?? g.tee;
/** Minutes the group should need. @param {Course} course @param {Group} g */
const goalOf = (course, g) => { const mins = minsPerHole(course, g.mode); return pathOf(course, g.route, g.from).reduce((s, h) => s + mins[h], 0); };

/** When a phone stops sharing at the latest. The time for which play was stopped is not in it, and comes on top. @param {Course} course @param {Group} g */
export const endOf = (course, g) => Math.round(beginOf(g) + goalOf(course, g) * LONGEST * MINUTE + AFTER);
/** When the round should be over. From then on a phone that stays where it is has stopped playing. @param {Course} course @param {Group} g */
export const dueOf = (course, g) => beginOf(g) + goalOf(course, g) * MINUTE;
/** The mark of a phone that belongs to no group yet. */
export const LOOSE = 'loose';
/** Until the pro shop has said who they play with, golfers get the main round from the first tee. People check in a while before they tee off. @param {Course} course @param {number} joined @returns {Group} */
export const looseGroup = (course, joined) => ({
  id: '', tee: joined + HOUR / 2, name: '', size: 1, mode: 'cart', route: course.routes[0].id, from: 0, carts: '', note: '', players: '', status: 'booked', startedAt: null, finishedAt: null, seen: [], calls: [],
});
/** Tells a phone that its tee time or its holes are others now. @param {Group} g */
export const markOf = g => `${g.tee}.${g.route}.${g.from}`;

/** The groups that are out or go out soon. @param {Course} course @param {Day} day @param {number} now @returns {OpenTime[]} */
export const openTimes = (course, day, now) => Object.values(day.groups)
  .filter(g => g.status === 'booked' && g.tee - SOON <= now && now < endOf(course, g) + stoppedBetween(day.holds, beginOf(g), now))
  .sort((a, b) => a.tee - b.tee || (a.id < b.id ? -1 : 1))
  .map(g => { const path = pathOf(course, g.route, g.from); return { id: g.id, tee: g.tee, size: g.size, hole: course.holes[path[0]].label, holes: path.length }; });

/** @param {Course} course @param {Group} g @param {import('./types.d.ts').Hold[]} holds  when play was stopped @param {number} now @returns {Round} */
export function roundFor(course, g, holds, now) {
  const stopped = stoppedBetween(holds, beginOf(g), now);
  const greens = course.map?.sketched ? [] : (course.map?.features ?? []).filter(f => f.kind === 'green').map(f => ({ points: f.points, middle: middleOf(f.points) }));
  return {
    id: g.id, course: course.name, color: course.brand?.color ?? '#175e54', logo: course.brand?.logo ?? null, units: course.units, tz: course.tz,
    tee: g.tee, size: g.size, start: beginOf(g), goal: goalOf(course, g), until: endOf(course, g) + stopped,
    stopped, stop: holds.find(h => h.to === null)?.reason ?? null, mark: g.id ? markOf(g) : LOOSE,
    holes: pathOf(course, g.route, g.from).map(h => {
      const { label, par, length, line } = course.holes[h], end = line?.at(-1);
      const near = end && greens.map(x => ({ ...x, far: distance(end, x.middle) })).sort((a, b) => a.far - b.far)[0];
      return { label, par, length, line, green: near && near.far < GREEN_WITHIN ? near.points : null };
    }),
  };
}

/** @param {LonLat[]} points @returns {LonLat} */
function middleOf(points) {
  const plan = planAround(points[0]), xy = points.map(plan.xy);
  return plan.lonLat([xy.reduce((s, p) => s + p[0], 0) / xy.length, xy.reduce((s, p) => s + p[1], 0) / xy.length]);
}

/** Away from the course a position is nobody's business: the phone does not send it, and the server would not take it. @param {{line?: LonLat[]}[]} holes @param {LonLat} at */
export const isOnCourse = (holes, at) => (nearestHole(holes, at)?.metres ?? Infinity) < ON_COURSE;

export { isMapped };
