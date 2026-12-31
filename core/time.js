// Clock helpers. Everything in the app is stored as milliseconds since 1970;
// the course's own time zone is only applied when reading or showing a time.
// @ts-check

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Milliseconds for which play was stopped between two moments. @param {{from: number, to: number|null}[]} holds @param {number} from @param {number} to */
export const stoppedBetween = (holds, from, to) => holds.reduce((sum, h) => sum + Math.max(0, Math.min(to, h.to ?? to) - Math.max(from, h.from)), 0);

/** @type {Map<string, Intl.DateTimeFormat>} */
const formatters = new Map();

/** @param {string} tz */
function partsFormatter(tz) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatters.set(tz, f);
  }
  return f;
}

/**
 * Wall-clock fields of a moment in a time zone.
 * @param {number} ms
 * @param {string} tz
 */
export function wallClock(ms, tz) {
  /** @type {Record<string, number>} */
  const o = {};
  for (const p of partsFormatter(tz).formatToParts(ms)) {
    if (p.type !== 'literal') o[p.type] = Number(p.value);
  }
  return { year: o.year, month: o.month, day: o.day, hour: o.hour, minute: o.minute, second: o.second };
}

/** Milliseconds the zone is ahead of UTC at a moment. @param {number} ms @param {string} tz */
function zoneOffset(ms, tz) {
  const w = wallClock(ms, tz);
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-22" for a moment, on the course's calendar. @param {number} ms @param {string} tz */
export function dayKey(ms, tz) {
  const w = wallClock(ms, tz);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

/** Minutes since midnight at the course. @param {number} ms @param {string} tz */
export function minuteOfDay(ms, tz) {
  const w = wallClock(ms, tz);
  return w.hour * 60 + w.minute;
}

/**
 * The moment when a clock at the course shows a given time.
 * Correct across daylight saving changes: the offset is looked up twice because
 * the first guess can land on the wrong side of the switch.
 * @param {string} day  "2026-12-22"
 * @param {number} minutes  minutes since midnight
 * @param {string} tz
 */
export function atTime(day, minutes, tz) {
  const [y, m, d] = day.split('-').map(Number);
  const naive = Date.UTC(y, m - 1, d, 0, minutes);
  const first = naive - zoneOffset(naive, tz);
  return naive - zoneOffset(first, tz);
}

/** Move a day key by whole days. @param {string} day @param {number} n */
export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** True when the browser or server knows the zone. @param {string} tz */
export function isZone(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

/** @param {number} n */
export const pad = n => String(n).padStart(2, '0');

/**
 * Read a time of day the way people type it: "7:30", "7:30 AM", "0730", "7.30p", "19:05", "7am".
 * Returns minutes since midnight, or null.
 * @param {string} text
 */
export function parseClock(text) {
  const s = String(text).trim().toLowerCase().replaceAll('.', ':').replace(/\s+/g, '');
  const m = /^(\d{1,2})(?::?(\d{2}))?(?::\d{2})?(?::)?(a|p|am|pm|a:m:|p:m:|a:m|p:m)?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  const half = m[3]?.[0];
  if (m[2] === undefined && !half) return null; // a bare "7" is not a time
  if (min > 59) return null;
  if (half) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (half === 'p' ? 12 : 0);
  } else if (h > 23) return null;
  return h * 60 + min;
}
