import test from 'node:test';
import assert from 'node:assert/strict';
import { atTime, dayKey, minuteOfDay, parseClock, addDays, isZone } from '../core/time.js';

test('a clock time at the course becomes the right moment', () => {
  assert.equal(new Date(atTime('2026-07-01', 7 * 60 + 30, 'America/Los_Angeles')).toISOString(), '2026-07-01T14:30:00.000Z');
  assert.equal(new Date(atTime('2026-12-22', 7 * 60 + 30, 'America/Los_Angeles')).toISOString(), '2026-12-22T15:30:00.000Z');
  assert.equal(new Date(atTime('2026-12-22', 7 * 60 + 30, 'Asia/Kolkata')).toISOString(), '2026-12-22T02:00:00.000Z');
});

test('tee times survive the days when the clocks change', () => {
  for (const [day, tz] of [['2026-03-08', 'America/New_York'], ['2026-11-01', 'America/New_York'], ['2026-03-29', 'Europe/London'], ['2026-10-25', 'Europe/London'], ['2026-10-04', 'Australia/Sydney']]) {
    for (const t of [6 * 60, 7 * 60 + 12, 13 * 60, 20 * 60 + 40]) {
      const ms = atTime(day, t, tz);
      assert.equal(minuteOfDay(ms, tz), t, `${day} ${tz} ${t}`);
      assert.equal(dayKey(ms, tz), day);
    }
  }
});

test('times are read the way people type them', () => {
  const cases = {
    '7:30': 450, '07:30': 450, '7:30 AM': 450, '7:30am': 450, '7:30 a': 450, '7:30p': 1170, '12:05 PM': 725, '12:05 AM': 5,
    '0730': 450, '730': 450, '1305': 785, '13:05': 785, '7.30': 450, '7am': 420, '7:30:00 AM': 450, '7:30 a.m.': 450, '19:05:00': 1145,
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(parseClock(text), want, text);
  for (const bad of ['', '7', 'noon', '25:00', '7:75', '13:00 PM', 'Hole 7', '4']) assert.equal(parseClock(bad), null, bad);
});

test('calendar arithmetic and zones', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.ok(isZone('Europe/London'));
  assert.ok(!isZone('Mars/Olympus'));
});
