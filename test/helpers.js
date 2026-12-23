// @ts-check
import { makeCourse } from '../core/course.js';
import { foldDay } from '../core/day.js';
import { MINUTE, atTime } from '../core/time.js';

export const DAY = '2026-06-10';
export const PARS = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 4, 5, 4, 4, 3, 4, 5];
export const course = makeCourse({ name: 'Test Links', tz: 'UTC', pars: PARS });
/** Clock time on the test day, "9:30" @param {string} hm */
export const at = hm => {
  const [h, m] = hm.split(':').map(Number);
  return atTime(DAY, h * 60 + m, 'UTC');
};

/** Collects events with ids, so tests read like a morning in the shop. */
export function logbook() {
  /** @type {any[]} */
  const events = [];
  const add = (/** @type {any} */ e) => { events.push({ id: `e${events.length}`, ...e }); return events[events.length - 1].id; };
  return {
    events, add,
    /** @param {string} id @param {string} tee @param {object} [more] */
    group: (id, tee, more = {}) => add({ at: at(tee) - 60 * MINUTE, type: 'group.add', group: id, tee: at(tee), name: id, size: 4, mode: 'cart', route: 'ab', ...more }),
    /** @param {string} id @param {string} time @param {number} hole number as played, 1 is their first @param {number|null} [part] */
    seen: (id, time, hole, part = null) => add({ at: at(time), type: 'seen', group: id, i: hole - 1, part, src: 'marshal' }),
    day: () => foldDay(events),
  };
}
