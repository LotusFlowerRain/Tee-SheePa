// Compares the translations with the sentences in the app.
//
//   node scripts/words.js        what is missing or no longer used, for each language
//   node scripts/words.js es     the missing sentences of one language, ready to fill in
//
// @ts-check
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANGUAGES } from '../app/lang.js';
import said from '../app/lang/said.js';

const APP = new URL('../app/', import.meta.url);

/** All sentences that go through t() or n(), in the order of the files, and those of the core and the server. */
export function sentences() {
  const files = readdirSync(APP, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.js') && !/^(vendor|lang)[\\/]/.test(f)).sort();
  const text = /'((?:[^'\\\n]|\\.)*)'/.source;
  /** @type {Set<string>} */
  const found = new Set();
  for (const f of files) {
    const code = readFileSync(new URL(f.replaceAll('\\', '/'), APP), 'utf8');
    for (const m of code.matchAll(new RegExp(`\\bt\\(\\s*${text}`, 'g'))) found.add(plain(m[1]));
    // t(condition ? 'one sentence' : 'another')
    for (const m of code.matchAll(new RegExp(`\\bt\\([^'()]*\\?\\s*${text}\\s*:\\s*${text}`, 'g'))) { found.add(plain(m[1])); found.add(plain(m[2])); }
    // n(count, 'one', 'many'), where the count can be a small calculation
    for (const m of code.matchAll(new RegExp(`\\bn\\((?:[^'()\\n]|\\([^()\\n]*\\))*,\\s*${text},\\s*${text}`, 'g'))) { found.add(plain(m[1])); found.add(plain(m[2])); }
  }
  for (const s of said) found.add(s);
  return [...found];
}
const plain = (/** @type {string} */ s) => s.replace(/\\(.)/g, '$1');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = sentences(), only = process.argv[2];
  for (const code of only ? [only] : Object.keys(LANGUAGES).filter(c => c !== 'en')) {
    const file = new URL(`lang/${code}.js`, APP);
    if (!existsSync(file)) { console.error(`There is no app/lang/${code}.js yet. Begin with a copy of app/lang/es.js.`); process.exit(1); }
    if (!(code in LANGUAGES)) console.error(`The app does not offer "${code}" yet. Add it to LANGUAGES and FILES in app/lang.js.`);
    const words = (await import(file.href)).default;
    const missing = all.filter(s => !(s in words)), old = Object.keys(words).filter(s => !all.includes(s));
    if (only && !missing.length) console.error('Nothing is missing.');
    else if (only) console.log(missing.map(s => `  ${JSON.stringify(s)}: '',`).join('\n'));
    else console.log(`${LANGUAGES[code]}: ${all.length - missing.length} of ${all.length} sentences${old.length ? `, ${old.length} no longer used: ${JSON.stringify(old.slice(0, 5))}` : ''}`);
  }
  if (!only) console.log(`${all.length} sentences in the app`);
}
