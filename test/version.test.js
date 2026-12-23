// @ts-check
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the version is the same everywhere', () => {
  const { version } = JSON.parse(read('package.json'));
  assert.match(read('app/app.js'), new RegExp(`VERSION = '${version}'`));
  assert.match(read('docs/CHANGELOG.md'), new RegExp(`^## ${version}$`, 'm'));
});

test('the page for golfers names all its files, so that a phone with a weak signal loads them together', () => {
  /** @type {string[]} */
  const files = [];
  const follow = (/** @type {string} */ f) => {
    if (files.includes(f)) return;
    files.push(f);
    for (const [, next] of read(f).matchAll(/^(?:import|export)\b[^;]*?\bfrom '(\.[^']+)'/gm)) follow(new URL(next, `http://x/${f}`).pathname.slice(1));
  };
  follow('app/round.js');
  assert.deepEqual([...read('round.html').matchAll(/rel="modulepreload" href="([^"]+)"/g)].map(m => m[1]).sort(), files.slice(1).sort());
});

test('texts keep to the rules: no long dashes, no exclamation marks', async () => {
  const { sentences } = await import('../scripts/words.js');
  assert.deepEqual(sentences().filter(s => /[\u2013\u2014!]/.test(s)), []);
  for (const f of ['README.md', 'docs/ARCHITECTURE.md', '.github/CONTRIBUTING.md', 'docs/guide.md', 'docs/hosting.md', 'docs/trackers.md', 'docs/privacy.md', 'docs/pace-model.md', 'docs/api.md']) assert.doesNotMatch(read(f), /[\u2013\u2014]/, f);
});

test('links between the documents lead somewhere', () => {
  for (const f of ['README.md', 'docs/ARCHITECTURE.md', '.github/CONTRIBUTING.md', 'docs/guide.md', 'docs/hosting.md', 'docs/trackers.md', 'docs/privacy.md', 'docs/pace-model.md', 'docs/api.md', 'demo/README.md', 'courses/README.md']) {
    for (const [, link] of read(f).matchAll(/\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)/g)) assert.ok(readFileSync(new URL(link, new URL(`../${f}`, import.meta.url))).length >= 0, `${f}: ${link}`);
  }
});
