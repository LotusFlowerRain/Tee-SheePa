// The backup file: the course and the log of every day in one JSON file. The
// app and the server write the same file, so a course can move between them.
// @ts-check
import { checkCourse } from './course.js';
import { checkEvent, inOrder } from './day.js';
import { addDays } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').DayEvent} DayEvent */
/** @typedef {{app: 'tee-sheepa', version: 1, savedAt: number, course: Course|null, days: Record<string, DayEvent[]>}} Backup */

/** @param {{course: Course|null, days: Record<string, DayEvent[]>, savedAt?: number}} from @returns {Backup} */
export const makeBackup = ({ course, days, savedAt = Date.now() }) => ({ app: 'tee-sheepa', version: 1, savedAt, course, days });

/**
 * Check an event from outside. On top of checkEvent(): a group with the name of something
 * every object has, such as "constructor", would break the board of the day for everybody.
 * @param {unknown} raw @returns {DayEvent}
 */
export function checkForeignEvent(raw) {
  const event = checkEvent(raw);
  if ('group' in event && event.group in {}) throw new Error('Event rejected: group is not valid');
  return event;
}

/**
 * Check a backup before it replaces anything. Entries that cannot be read are
 * left out and counted, one bad line should not cost a season.
 * Throws an Error with a sentence a manager can act on.
 * @param {unknown} input  the text of the file, or what was parsed from it
 * @returns {{course: Course, days: Record<string, DayEvent[]>, savedAt: number|null, skipped: number}}
 */
export function readBackup(input) {
  const raw = typeof input === 'string' ? parse(input) : /** @type {any} */ (input);
  if (raw?.app !== 'tee-sheepa' || !Number.isInteger(raw.version) || raw.version < 1) throw new Error('This file is not a Tee-SheePa backup.');
  if (raw.version > 1) throw new Error('This backup comes from a newer version of Tee-SheePa. Update the app, then try again.');
  if (!raw.course) throw new Error('This backup has no course in it.');
  if (!raw.days || typeof raw.days !== 'object') throw new Error('This backup is damaged: the days are missing.');
  const course = checkCourse(raw.course);

  let skipped = 0;
  /** @type {Record<string, DayEvent[]>} */
  const days = {};
  for (const [day, list] of Object.entries(raw.days)) {
    if (!Array.isArray(list)) { skipped++; continue; }
    if (!isDay(day)) { skipped += list.length; continue; }
    /** @type {Map<string, DayEvent>} */
    const events = new Map();
    for (const item of list) {
      try {
        const event = checkForeignEvent(item);
        events.set(event.id, event);
      } catch { skipped++; }
    }
    if (events.size) days[day] = inOrder([...events.values()]);
  }
  return { course, days, savedAt: Number.isFinite(raw.savedAt) ? raw.savedAt : null, skipped };
}

/** @param {string} text */
function parse(text) {
  // Some editors put a byte order mark in front, which JSON does not allow.
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
}

/** A day that exists: 2026-02-30 does not. @param {string} day */
function isDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  try { return addDays(day, 0) === day; } catch { return false; }
}
