// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeBackup, readBackup } from '../core/backup.js';
import { DAY, course, logbook } from './helpers.js';

function sample() {
  const log = logbook();
  log.group('a', '8:00', { name: 'Miller', note: 'ä, "quotes"' });
  log.seen('a', '9:00', 5);
  return { log, backup: makeBackup({ course, days: { [DAY]: log.events }, savedAt: 1_780_000_000_000 }) };
}

test('a backup comes back as it was, through a file', () => {
  const { backup } = sample();
  const back = readBackup(JSON.stringify(backup));
  assert.deepEqual(back.course, course);
  assert.equal(back.savedAt, 1_780_000_000_000);
  assert.equal(back.skipped, 0);
  const first = back.days[DAY][0];
  assert.ok(first.type === 'group.add' && first.name === 'Miller' && first.note === 'ä, "quotes"');
  assert.deepEqual(readBackup(makeBackup({ ...back, savedAt: 1_780_000_000_000 })), back, 'and a second time');
});

test('a file saved by an editor with a byte order mark can be read', () => {
  assert.equal(readBackup(`\uFEFF${JSON.stringify(sample().backup)}`).course.name, 'Test Links');
});

test('other files are turned away in plain words', () => {
  for (const other of ['', 'Time,Name\n7:30,Miller', '[]', 'null', '"text"', '{"app":"other","version":1}', JSON.stringify(course), null, undefined, 7]) {
    assert.throws(() => readBackup(other), { message: 'This file is not a Tee-SheePa backup.' });
  }
  const { backup } = sample();
  assert.throws(() => readBackup({ ...backup, version: 2 }), /newer version/);
  assert.throws(() => readBackup({ ...backup, course: null }), /no course/);
  assert.throws(() => readBackup({ ...backup, days: undefined }), /days are missing/);
  assert.throws(() => readBackup({ ...backup, course: { ...course, tz: 'Moon/Base' } }), /not a time zone/);
});

test('entries that cannot be read are counted and the rest is kept', () => {
  const { log, backup } = sample();
  const events = [...log.events, { id: 'x1', at: 1, type: 'from.the.future' }, null, { ...log.events[1], id: 'x2', i: 400 }];
  const back = readBackup({ ...backup, days: { [DAY]: events, '2026-02-30': [log.events[0]], notes: [log.events[0]], '2026-06-11': 'gone', '2026-06-12': [] } });
  assert.deepEqual(back.days[DAY].map(e => e.id), ['e0', 'e1']);
  assert.deepEqual(Object.keys(back.days), [DAY]);
  assert.equal(back.skipped, 6);
});

test('entries come back once and in the order they happened', () => {
  const { log, backup } = sample();
  const back = readBackup({ ...backup, days: { [DAY]: [log.events[1], log.events[0], log.events[1]] } });
  assert.deepEqual(back.days[DAY].map(e => e.id), ['e0', 'e1']);
});

test('a group with the name of something every object has is left out, it would break the board', () => {
  const { log, backup } = sample();
  const events = [...log.events, { ...log.events[1], id: 'x1', group: '__proto__' }, { ...log.events[1], id: 'x2', group: 'constructor' }];
  const back = readBackup({ ...backup, days: { [DAY]: events } });
  assert.deepEqual([back.days[DAY].length, back.skipped], [2, 2]);
});

test('a file cannot smuggle in extra fields', () => {
  const { log, backup } = sample();
  const text = JSON.stringify({ ...backup, days: { [DAY]: [{ ...log.events[0], html: '<b>' }] } }).replace('"days":{', '"days":{"__proto__":[{"id":"p"}],');
  const back = readBackup(text);
  assert.ok(!('html' in back.days[DAY][0]));
  assert.equal(back.skipped, 1);
  assert.equal(Object.getPrototypeOf(back.days), Object.prototype);
});
