// Every language says everything, with the same names and numbers in it.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUAGES, clock, flow, said, t, useLanguage } from '../app/lang.js';
import forms from '../app/lang/said.js';
import { sentences } from '../scripts/words.js';

const values = (/** @type {string} */ s) => [...s.matchAll(/\{\w+\}/g)].map(String).sort();
/** Languages the maintainers look after themselves. */
const COMPLETE = ['es', 'zh'];
const others = Object.keys(LANGUAGES).filter(c => c !== 'en');
/** @param {string} code @returns {Promise<Record<string, string>>} */
const wordsOf = async code => (await import(`../app/lang/${code}.js`)).default;

for (const code of others) {
  test(`${LANGUAGES[code]} is complete and fits the sentences`, async () => {
    const words = await wordsOf(code), all = sentences();
    // A language somebody has begun is welcome too: what is missing stays English.
    if (COMPLETE.includes(code)) assert.deepEqual(all.filter(s => !words[s]), [], 'not translated');
    assert.deepEqual(Object.keys(words).filter(s => !all.includes(s)), [], 'no longer used');
    for (const s of all.filter(x => words[x])) assert.deepEqual([...new Set(values(words[s]))], [...new Set(values(s))], `the values in braces: ${s}`);
    assert.deepEqual(Object.values(words).filter(s => /[\u2013\u2014!！]/.test(s)), [], 'no long dashes, no exclamation marks');
    assert.deepEqual(Object.values(words).filter(s => s.includes('|')), [], 'the hint after the line is not translated');
    // A space at the edge belongs to the sentence around it.
    for (const s of all.filter(x => words[x])) assert.equal(/^\s/.test(words[s]) || code === 'zh', /^\s/.test(s) || code === 'zh', `space at the start: "${s}"`);
  });
}

test('the sentences of the core and the server are found again', async () => {
  const code = ['core/radio.js', 'core/teesheet.js', 'core/xlsx.js', 'core/backup.js', 'core/course.js', 'core/osm.js', 'server/app.js', 'server/http.js', 'server/host.js', 'server/phones.js', 'demo/day.js', 'app/main.js'].map(f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  // The longest piece without a value has to be in the code, or the sentence was changed there.
  const gone = forms.filter(s => {
    const piece = s.split(/\{\w+\}/).flatMap(p => p.split(/[:,.?] /)).sort((a, b) => b.length - a.length)[0].replace(/[.?]$/, '').trim();
    // Some are put together from two halves.
    const half = piece.replace(/^(this group|none of these groups) (?=does|plays)/, '').replace(/^plays /, 'does not play ').replace(/ one group$/, '');
    return !code.includes(piece) && !code.includes(half) && !/^(Holes?|The length of holes?|The map has (no|too few) holes|This sheet has two|none of these groups plays|cart|Cart|The tee time|The name)\b/.test(s);
  });
  assert.deepEqual(gone, []);
});

test('sentences with names in them are translated, unknown ones stay as they are', async () => {
  await useLanguage('es');
  try {
    const es = await wordsOf('es');
    assert.equal(said('There is no hole 19 on this course.'), t('There is no hole {hole} on this course.', { hole: 19 }));
    assert.equal(said('Cart 14: this group has finished.'), es['{who}: this group has finished.'].replace('{who}', es['Cart {cart}'].replace('{cart}', '14')));
    assert.equal(said('Something nobody wrote down.'), 'Something nobody wrote down.');
    assert.equal(flow(['A.', 'B.']), 'A. B.');
    await useLanguage('zh');
    assert.equal(flow(['A。', 'B。']), 'A。B。');
    assert.equal(clock(Date.UTC(2026, 5, 13, 20, 5), 'America/Los_Angeles'), '13:05');
  } finally { await useLanguage('en'); }
  assert.equal(said('There is no hole 19 on this course.'), 'There is no hole 19 on this course.');
  assert.match(clock(Date.UTC(2026, 5, 13, 20, 5), 'America/Los_Angeles'), /^(1:05p|13:05)$/);
});
