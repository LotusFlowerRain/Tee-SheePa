// The course over many days: is it getting better, and which bookings lose
// time through their own play again and again. Waiting behind others is never
// held against anybody, and rounds where the blame is not certain are left out.
// @ts-check
import { foldDay, inOrder } from './day.js';
import { dayReport } from './report.js';
import { addDays, atTime } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').DayEvent} DayEvent */
/** @typedef {{day: string, events: DayEvent[]}} DayLog */

/**
 * One day. Minutes and shares only use rounds and starts that were recorded, see core/report.js.
 * @typedef {Object} TrendRow
 * @property {string} day
 * @property {number} groups          groups that played
 * @property {number} rounds          rounds with a known finish, behind the four numbers below
 * @property {number|null} average    minutes for a round
 * @property {number|null} onGoal     share that met the goal
 * @property {number|null} own        minutes a group lost through its own play, below 0 when faster than the goal
 * @property {number|null} held       minutes a group lost waiting
 * @property {number} starts          starts that were recorded
 * @property {number|null} onTime     share of them within 5 minutes of the booked time
 */

/**
 * One booking name over many days.
 * @typedef {Object} PlayerRow
 * @property {string} name            as it was written last, without the "+3" for the others
 * @property {number} rounds          rounds that say something about them
 * @property {number} own             average minutes lost through their own play, below 0 when faster than the goal
 * @property {number} held            average minutes lost waiting for others
 * @property {string} last            last day they played such a round
 * @property {number[]} values        `own` for each of these rounds, oldest first
 * @property {number} visits          times a marshal spoke to them, on all their rounds
 */

const mean = (/** @type {number[]} */ a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/** Days in order, each with its report at the end of the day, or now when it is not over yet. @param {Course} course @param {DayLog[]} days @param {number} now */
function* reports(course, days, now) {
  for (const { day, events } of [...days].sort((a, b) => (a.day < b.day ? -1 : 1))) {
    const folded = foldDay(inOrder(events));
    yield { day, groups: folded.groups, report: dayReport(course, folded, Math.min(now, atTime(addDays(day, 1), 0, course.tz))) };
  }
}

/**
 * One row per day, oldest first.
 * @param {Course} course @param {DayLog[]} days @param {number} [now]
 * @returns {TrendRow[]}
 */
export function trend(course, days, now = Date.now()) {
  return [...reports(course, days, now)].map(({ day, report: { counts, rounds, starts } }) => {
    const counted = rounds.groups.filter(r => r.counted);
    return {
      day, groups: counts.played,
      rounds: rounds.counted, average: rounds.average, onGoal: rounds.onGoal,
      own: mean(counted.map(r => r.own)), held: mean(counted.map(r => r.held)),
      starts: starts.recorded, onTime: starts.onTime,
    };
  });
}

/**
 * One row per booking name, those who lose most through their own play first.
 * @param {Course} course @param {DayLog[]} days @param {number} [now]
 * @returns {PlayerRow[]}
 */
export function players(course, days, now = Date.now()) {
  /** @type {Map<string, {name: string, last: string, own: number[], held: number[], visits: number}>} */
  const rows = new Map();
  for (const { day, groups, report } of reports(course, days, now)) {
    for (const r of report.rounds.groups) {
      const { name, calls } = groups[r.id];
      const key = sameName(name);
      if (!key) continue; // erased, or never written down
      const row = rows.get(key) ?? { name: '', last: '', own: [], held: [], visits: 0 };
      rows.set(key, row);
      row.name = name.trim().replace(OTHERS, '');
      row.visits += calls.filter(c => c.kind === 'visit' && c.outcome !== 'missed').length;
      if (!r.counted || r.doubt) continue;
      row.last = day;
      row.own.push(r.own);
      row.held.push(r.held);
    }
  }
  return [...rows.values()].filter(r => r.own.length).map(r => ({
    name: r.name, rounds: r.own.length, own: Number(mean(r.own)), held: Number(mean(r.held)),
    last: r.last, values: r.own, visits: r.visits,
  })).sort((a, b) => b.own - a.own || (a.name < b.name ? -1 : 1));
}

/** The end of "Adams +3". How many come along changes from one booking to the next. */
const OTHERS = /\s*\+\s*\d+$/;
/** "  José  PÉREZ +1" and "Jose Perez" are the same booking. @param {string} name */
export const sameName = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim().replace(OTHERS, '');
