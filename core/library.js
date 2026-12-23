// Finds a course among the fifteen thousand in courses/, without asking a
// server. See courses/README.md for the format of the files.
// @ts-check

/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** holes: "18", or "18+9" when a site has two courses. @typedef {{name: string, where: string, id: string, lat: number, lon: number, holes: string, words: string[], at: string[]}} Entry */
/** Ready for makeCourse(). `site` is the address of the website. @typedef {{name: string, site: string|null, units: 'yd'|'m', pars: number[], lengths: (number|null)[], lines: (LonLat[]|undefined)[], loops: string[]|undefined}} LibraryCourse */

/** Degrees of one file, the same number as in scripts/build-library.js. */
const CELL = 4;
/** Words that half of all courses have in their name. They count only when nothing else was typed. */
const COMMON = new Set(['golf', 'club', 'course', 'links', 'country', 'the', 'at', 'of', 'and', 'gc', 'cc', 'municipal', 'public', 'resort']);

/** Letters that are not an ordinary letter with an accent. */
const LETTERS = /** @type {Record<string, string>} */ ({ ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', ł: 'l', þ: 'th', ı: 'i' });
/** Small letters without accents, split into words. "St Andrews" and "St. Andrew's" are the same. @param {string} s */
const wordsOf = s => s.normalize('NFKD').toLowerCase().replace(/[\p{M}'’]/gu, '').replace(/[øæœßđðłþı]/g, c => LETTERS[c]).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** @param {[string, string, string, number, number, string, string?][]} rows  the content of courses/index.json @returns {Entry[]} */
export const readIndex = rows => rows.map(([name, where, id, lat, lon, holes, city = '']) => ({ name, where, id, lat, lon, holes, words: wordsOf(name), at: wordsOf(`${where} ${city}`) }));

/**
 * The best matches for what somebody typed: a name, a town, or both.
 * @param {Entry[]} entries @param {string} text @param {number} [limit]
 */
export function searchCourses(entries, text, limit = 8) {
  const typed = wordsOf(text);
  const said = typed.filter(w => !COMMON.has(w));
  const wanted = said.length ? said : typed;
  if (!wanted.length || wanted.join('').length < 2) return [];
  const found = entries.map(e => wanted.map(w => Math.max(best(e.words, w) * 3, best(e.at, w) * 2)));
  // A rare word says more than a common one: in "Bethpage Black" the first counts.
  const weight = wanted.map((_, k) => Math.log(entries.length / (1 + found.reduce((n, f) => n + (f[k] ? 1 : 0), 0))));
  /** @type {{e: Entry, score: number}[]} */
  const hits = [];
  entries.forEach((e, i) => {
    const missing = found[i].filter(f => !f).length;
    // Most people know their course by another name than the map, so a part of the words is enough.
    if (missing * 2 > wanted.length) return;
    const score = found[i].reduce((s, f, k) => s + (f - (f ? 0 : 2)) * weight[k], 0) / weight.reduce((a, b) => a + b, 1);
    // "Pebble Beach" should find Pebble Beach before Pebble Beach Executive Course.
    const own = e.words.filter(w => !COMMON.has(w)).length;
    hits.push({ e, score: score - Math.abs(own - wanted.length) * 0.2 + (/(^|\+)18/.test(e.holes) ? 0.3 : 0) + (best(e.words.slice(0, 1), wanted[0]) ? 0.6 : 0) });
  });
  return hits.sort((a, b) => b.score - a.score || (a.e.name < b.e.name ? -1 : 1)).slice(0, limit).map(h => h.e);
}
/** 2 for the whole word, 1 for its beginning. @param {string[]} words @param {string} w */
const best = (words, w) => (words.includes(w) ? 2 : words.some(x => x.startsWith(w)) ? 1 : 0);

/** The file a course is in. @param {Entry} e */
export const fileOf = e => `${Math.floor(e.lat / CELL)}_${Math.floor(e.lon / CELL)}.json`;

/**
 * The courses of a site, the largest first.
 * @param {Record<string, any>} file  the content of the file @param {string} id
 * @returns {LibraryCourse[]}
 */
export const readSite = (file, id) => (file[id] ?? []).map((/** @type {any} */ s) => ({
  name: s.n, site: file[id][0].w ?? null, units: s.u, loops: s.l,
  pars: s.h.map((/** @type {number[]} */ h) => h[0]),
  lengths: s.h.map((/** @type {number[]} */ h) => h[1] || null),
  lines: s.h.map((/** @type {number[]} */ h) => lineOf(h.slice(2))),
}));

/** @param {number[]} steps @returns {LonLat[]|undefined} */
function lineOf(steps) {
  if (steps.length < 4) return undefined;
  /** @type {LonLat[]} */
  const line = [];
  let x = 0, y = 0;
  for (let k = 0; k < steps.length; k += 2) { x += steps[k]; y += steps[k + 1]; line.push([x / 1e5, y / 1e5]); }
  return line;
}
