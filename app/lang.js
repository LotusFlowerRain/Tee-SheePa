// Words. English is written in place, in the code: t('Dispatch marshal').
// A language file in app/lang/ maps those sentences to another language. What
// it does not contain stays English, so a half-finished translation is usable.
// @ts-check

/** Languages with a file in app/lang/. @type {Record<string, string>} */
export const LANGUAGES = { en: 'English', es: 'Español', zh: '中文' };
/** The addresses are written out because sw.js looks for them, to keep a copy for days without internet. @type {Record<string, () => Promise<{default: Record<string, string>}>>} */
const FILES = {
  es: () => import('./lang/es.js'),
  zh: () => import('./lang/zh.js'),
};

/** @type {Record<string, string>} */
let words = {};
/** How the sentences of the core and the server begin and end, see said(). @type {[string, RegExp][]} */
let forms = [];
export let lang = 'en';

/** @param {string} code */
export async function useLanguage(code) {
  const pick = code in LANGUAGES ? code : 'en';
  if (pick === 'en') words = {};
  else {
    const [own, core] = await Promise.all([FILES[pick](), import('./lang/said.js')]);
    words = own.default;
    forms = core.default.map(s => [s, new RegExp(`^${s.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, '(?<$1>.+?)')}$`, 'su')]);
  }
  lang = pick;
  if (typeof document !== 'undefined') document.documentElement.lang = pick === 'zh' ? 'zh-Hans' : pick;
}

/**
 * Translate a sentence. Names in braces are filled in: t("{name} is on {hole}", { name, hole }).
 * What follows a | is only a hint for the translator, for a word that means two things: "Back|of the green".
 * @param {string} text @param {Record<string, string|number>} [values]
 * @returns {string}
 */
export function t(text, values) {
  const s = words[text] ?? text.split('|')[0];
  return values ? s.replace(/\{(\w+)\}/g, (all, k) => String(values[k] ?? all)) : s;
}

/** Pick a sentence by number: n(3, '1 group', '{n} groups'). @param {number} count @param {string} one @param {string} many @param {Record<string, string|number>} [values] */
export const n = (count, one, many, values) => t(count === 1 ? one : many, { n: count, ...values });

/**
 * Translate a sentence from the core or the server. They write English, with the
 * names and numbers already in it, so its form is looked up in app/lang/said.js.
 * @param {string} text @returns {string}
 */
export function said(text) {
  if (lang === 'en') return text;
  for (const [form, shape] of forms) {
    const found = shape.exec(text);
    if (found) return t(form, Object.fromEntries(Object.entries(found.groups ?? {}).map(([k, v]) => [k, /\d (and|to) /.test(v) ? v.replaceAll(' and ', t(' and ')).replaceAll(' to ', t(' to ')) : said(v)])));
  }
  return text;
}

/** Sentences one after the other. Chinese has no space between them. @param {string[]} sentences */
export const flow = sentences => sentences.join(lang === 'zh' ? '' : ' ');

/** Short facts in one line: "4 players, hole 10". Empty ones are left out. @param {(string|number|boolean|null|undefined)[]} facts */
export const listed = facts => facts.filter(f => f || f === 0).join(lang === 'zh' ? '，' : ', ');
/** Facts without a full stop of their own: "Hole 9: waiting. Hole 12: slow". @param {(string|false)[]} facts */
export const strung = facts => facts.filter(Boolean).join(lang === 'zh' ? '。' : '. ');

/** The browser's own kind of the language when it has one: "en-GB", "es-MX". */
export const locale = () => globalThis.navigator?.languages?.find(l => l.slice(0, 2) === lang) ?? lang;
/** AM and PM, or 24 hours: as this device shows it, whatever the language is. */
const half = /^h1/.test(new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hourCycle ?? '');

/** Clock time at the course, "9:05a", or "9:05 AM" when there is room. @param {number} ms @param {string} tz @param {boolean} [long] */
export function clock(ms, tz, long = false) {
  const key = `${lang}|${tz}`;
  let f = formats.get(key);
  if (!f) formats.set(key, f = new Intl.DateTimeFormat(locale(), { hour: 'numeric', minute: '2-digit', hourCycle: half && lang !== 'zh' ? 'h12' : 'h23', timeZone: tz }));
  const s = f.format(ms);
  return long ? s : s.replace(/\s?([ap])\.?\s?m\.?$/i, (_, a) => a.toLowerCase());
}
/** @type {Map<string, Intl.DateTimeFormat>} */
const formats = new Map();

/** "Saturday, 13 June". @param {number} ms @param {string} tz */
export const longDate = (ms, tz) => new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(ms);
/** A date at the start of a line. Some languages write weekdays small, but not there. @param {string} date */
export const alone = date => date.charAt(0).toLocaleUpperCase(lang) + date.slice(1);
