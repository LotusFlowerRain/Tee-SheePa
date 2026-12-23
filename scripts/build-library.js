// Builds the course library in courses/: the name, the place and the hole lines
// of every golf course in the world that has at least nine holes on
// OpenStreetMap. A manager finds their own course in it without asking any
// server. A job for the maintainer, a few times a year:
//
//   node scripts/build-library.js <folder for the downloads>
//
// The data comes from the public QLever copies of OpenStreetMap and Wikidata at
// the University of Freiburg, in about fifteen questions. Files that are in the
// folder already are used again.
// @ts-check
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteOf } from '../core/logo.js';
import { readCourse } from '../core/osm.js';

const SOURCE = 'https://qlever.dev/api/osm-planet', WIKIDATA = 'https://qlever.dev/api/wikidata';
const OUT = fileURLToPath(new URL('../courses/', import.meta.url));
/** Degrees of one file. Small enough for a phone, large enough to keep the folder tidy. */
const CELL = 4;
const FEWEST_HOLES = 9;
/** A town further away than this says nothing about a course. */
const TOWN_WITHIN = 30_000;

const key = (/** @type {string} */ k) => `<https://www.openstreetmap.org/wiki/Key:${k}>`;
const COURSE = `?c ${key('leisure')} "golf_course" ; geo:hasGeometry/geo:asWKT ?g .`;
const maybe = (/** @type {string} */ who, /** @type {string} */ k, /** @type {string} */ as) => `OPTIONAL { ${who} ${key(k)} ?${as} }`;
const middle = (/** @type {string} */ g) => `BIND(geof:latitude(geof:centroid(${g})) AS ?lat) BIND(geof:longitude(geof:centroid(${g})) AS ?lon)`;

const QUESTIONS = {
  courses: `SELECT ?c ?name ?en ?city ?lat ?lon WHERE { ${COURSE} ${maybe('?c', 'name', 'name')} ${maybe('?c', 'name:en', 'en')} ${maybe('?c', 'addr:city', 'city')} ${middle('?g')} }`,
  countries: `SELECT DISTINCT ?c ?code WHERE { ?a ${key('boundary')} "administrative" ; ${key('ISO3166-1:alpha2')} ?code ; geo:hasGeometry/geo:asWKT ?ag . ${COURSE} FILTER geof:sfIntersects(?ag, ?g) }`,
  states: `SELECT DISTINCT ?c ?code ?state WHERE { ?a ${key('boundary')} "administrative" ; ${key('ISO3166-2')} ?code ; ${key('name')} ?state ; geo:hasGeometry/geo:asWKT ?ag . FILTER(REGEX(?code, "^(US|CA|AU)-")) ${COURSE} FILTER geof:sfIntersects(?ag, ?g) }`,
  websites: `SELECT ?c ?w ?w2 ?w3 ?wd WHERE { ?c ${key('leisure')} "golf_course" . ${maybe('?c', 'website', 'w')} ${maybe('?c', 'contact:website', 'w2')} ${maybe('?c', 'url', 'w3')} ${maybe('?c', 'wikidata', 'wd')} }`,
  official: 'PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/> SELECT ?item ?site WHERE { ?item wdt:P31/wdt:P279* wd:Q1048525 ; wdt:P856 ?site }',
  towns: `SELECT ?t ?kind ?name ?en ?lat ?lon WHERE { VALUES ?kind { "city" "town" } ?t ${key('place')} ?kind ; ${key('name')} ?name ; geo:hasGeometry/geo:asWKT ?tg . ${maybe('?t', 'name:en', 'en')} ${middle('?tg')} }`,
  ...Object.fromEntries([...'0123456789'].map(d => [`holes${d}`, `SELECT DISTINCT ?c ?h ?line ?ref ?par ?name ?cn ?cn2 WHERE { ?h ${key('golf')} "hole" ; geo:hasGeometry/geo:asWKT ?line . FILTER(REGEX(STR(?h), "way/.*${d}$")) ${COURSE} FILTER geof:sfIntersects(?g, ?line) ${maybe('?h', 'ref', 'ref')} ${maybe('?h', 'par', 'par')} ${maybe('?h', 'name', 'name')} ${maybe('?h', 'golf:course:name', 'cn')} ${maybe('?h', 'course:name', 'cn2')} }`])),
};

/** Ask one question, or read the answer from the folder. @param {string} folder @param {keyof typeof QUESTIONS} name @returns {Promise<Record<string, string>[]>} */
async function ask(folder, name) {
  const file = join(folder, `${name}.tsv`);
  if (!existsSync(file)) {
    const query = `PREFIX geo: <http://www.opengis.net/ont/geosparql#> PREFIX geof: <http://www.opengis.net/def/function/geosparql/> ${QUESTIONS[name]}`;
    const res = await fetch(name === 'official' ? WIKIDATA : SOURCE, { method: 'POST', headers: { accept: 'text/tab-separated-values', 'user-agent': 'tee-sheepa-course-library/1.0' }, body: new URLSearchParams({ query }) });
    if (!res.ok) throw new Error(`${name}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    writeFileSync(file, await res.text());
  }
  const [head, ...rows] = readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const names = head.split('\t').map(h => h.slice(1));
  return rows.map(r => Object.fromEntries(r.split('\t').map((v, i) => [names[i], plain(v)])));
}
/** <https://…/way/12> becomes way/12, "Black \"1\"" loses its quotes. @param {string} v */
const plain = v => (v.startsWith('<') ? v.slice(1, -1).replace('https://www.openstreetmap.org/', '') : v.startsWith('"') ? v.slice(1, v.lastIndexOf('"')).replace(/\\(.)/g, (_, c) => (c === 'n' ? ' ' : c)) : v);

/** "STANFORD" is written Stanford. @param {string} s */
const calm = s => (s && s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase()) : s);
/** @param {string} wkt */
const pointsOf = wkt => (/^LINESTRING/i.test(wkt) ? wkt.slice(wkt.indexOf('(') + 1, -1).split(',').map(p => { const [lon, lat] = p.trim().split(' ').map(Number); return { lon, lat }; }) : []);

const folder = process.argv[2];
if (!folder) throw new Error('Say where the downloads go: node scripts/build-library.js <folder>');
mkdirSync(folder, { recursive: true });

const places = new Map((await ask(folder, 'courses')).map(c => [c.c, c]));
const country = new Map((await ask(folder, 'countries')).map(r => [r.c, r.code]));
const state = new Map((await ask(folder, 'states')).map(r => [r.c, r.state]));
const official = new Map((await ask(folder, 'official')).map(r => [r.item.split('/').pop(), r.site]));
/** The website of a course without the part that is always the same. @type {Map<string, string>} */
const website = new Map();
for (const r of await ask(folder, 'websites')) {
  const site = [r.w, r.w2, r.w3, official.get(r.wd)].map(w => siteOf(w ?? '')).find(Boolean);
  if (site && !website.has(r.c)) website.set(r.c, site.replace(/^https:\/\//, '').replace(/\/$/, ''));
}
/** @type {Map<string, Record<string, string>[]>} */
const towns = Map.groupBy(await ask(folder, 'towns'), t => `${Math.round(Number(t.lat) * 2)}_${Math.round(Number(t.lon) * 2)}`);
/** @type {Map<string, Map<string, Record<string, string>>>} */
const holesOf = new Map();
for (const d of '0123456789') for (const h of await ask(folder, /** @type {keyof typeof QUESTIONS} */ (`holes${d}`))) {
  let own = holesOf.get(h.c);
  if (!own) holesOf.set(h.c, own = new Map());
  own.set(h.h, h);
}
console.log(`${places.size} courses on the map, ${[...holesOf.values()].reduce((s, m) => s + m.size, 0)} holes in ${holesOf.size} of them`);

// A course inside the outline of a larger site: each hole belongs to the smaller one.
const bySize = [...holesOf].sort((a, b) => a[1].size - b[1].size || (places.get(a[0])?.name ? -1 : 1));
/** @type {Map<string, string>} */
const owner = new Map();
for (const [c, holes] of bySize) {
  const free = [...holes.keys()].filter(h => !owner.has(h));
  if (free.length < FEWEST_HOLES) { holesOf.delete(c); continue; }
  for (const h of holes.keys()) if (owner.has(h)) holes.delete(h); else owner.set(h, c);
}

/** Town and state or country, the way people write it, and the city nearby when it is another one. @param {string} c */
function whereIs(c) {
  const p = places.get(c), lat = Number(p?.lat), lon = Number(p?.lon);
  const nearest = (/** @type {(kind: string) => boolean} */ fits) => {
    let best = '', near = TOWN_WITHIN;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of towns.get(`${Math.round(lat * 2) + a}_${Math.round(lon * 2) + b}`) ?? []) {
      const d = Math.hypot((Number(t.lon) - lon) * 111_320 * Math.cos((lat * Math.PI) / 180), (Number(t.lat) - lat) * 110_990);
      if (d < near && fits(t.kind)) { near = d; best = t.en || t.name; }
    }
    return best;
  };
  const code = country.get(c) ?? '';
  const land = code ? new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code : '';
  const town = calm(p?.city ?? '') || nearest(() => true), city = nearest(kind => kind === 'city');
  return [[town, state.get(c) ?? '', state.has(c) && code === 'US' ? '' : land].filter(Boolean).join(', '), city === town ? '' : city];
}

/** One hole in whole numbers: par, length, first point, then the steps to the next points. A step of 1 is about a metre. */
const pack = (/** @type {number} */ par, /** @type {number|null} */ length, /** @type {[number, number][]} */ line) => {
  const whole = line.map(p => p.map(v => Math.round(v * 1e5)));
  return [par, length ?? 0, ...whole.flatMap((p, i) => (i ? [p[0] - whole[i - 1][0], p[1] - whole[i - 1][1]] : p))];
};

/** @type {Map<string, Record<string, any>>} */
const cells = new Map();
/** @type {any[]} */
const index = [];
let sites = 0, failed = 0;
for (const [c, holes] of holesOf) {
  const p = places.get(c);
  const elements = [...holes.values()].map(h => ({ type: 'way', id: Number(h.h.split('/')[1]), geometry: pointsOf(h.line),
    tags: { golf: 'hole', ref: h.ref, par: h.par, name: h.name, 'golf:course:name': h.cn, 'course:name': h.cn2 } })).filter(e => e.geometry.length > 1);
  if (elements.length < FEWEST_HOLES || !p) continue;
  const lons = elements.flatMap(e => e.geometry.map(g => g.lon)), lats = elements.flatMap(e => e.geometry.map(g => g.lat));
  const [w, e, s, n] = [Math.min(...lons), Math.max(...lons), Math.min(...lats), Math.max(...lats)];
  const outline = { type: 'way', id: 0, tags: { leisure: 'golf_course', name: p.en || p.name }, geometry: [[w, s], [e, s], [e, n], [w, n], [w, s]].map(([lon, lat]) => ({ lon, lat })) };
  const answer = { elements: [outline, ...elements] };
  /** @type {any[]} */
  const sets = [];
  try {
    for (const { name } of readCourse(answer).courses) {
      const r = readCourse(answer, name);
      const known = r.lines.filter(Boolean).length;
      if (known < 6 || known < r.pars.length * 0.75) continue;
      sets.push({ n: name, u: r.units, ...(r.loops ? { l: r.loops } : {}), h: r.pars.map((par, i) => (r.lines[i] ? pack(par, r.lengths[i], /** @type {[number, number][]} */ (r.lines[i])) : [par, 0])) });
    }
  } catch { failed++; }
  if (!sets.some(x => x.h.length >= 9)) continue;
  const name = p.en || p.name || sets[0].n, [where, city] = whereIs(c);
  const cell = `${Math.floor(Number(p.lat) / CELL)}_${Math.floor(Number(p.lon) / CELL)}`;
  let file = cells.get(cell);
  if (!file) cells.set(cell, file = {});
  if (website.has(c)) sets[0].w = website.get(c);
  file[c] = sets;
  index.push([name, where, c, Math.round(Number(p.lat) * 100) / 100, Math.round(Number(p.lon) * 100) / 100, sets.map(x => x.h.length).join('+'), ...(city ? [city] : [])]);
  sites++;
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
index.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
writeFileSync(join(OUT, 'index.json'), `[\n${index.map(r => JSON.stringify(r)).join(',\n')}\n]\n`);
for (const [cell, file] of cells) writeFileSync(join(OUT, `${cell}.json`), `{\n${Object.entries(file).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n')}\n}\n`);
writeFileSync(join(OUT, 'README.md'), `# Course library

The name, the place, the website and the lines of the holes of ${sites.toLocaleString('en')} golf courses, so that a manager finds their own course at the first start. Made on ${new Date().toISOString().slice(0, 10)} by [scripts/build-library.js](../scripts/build-library.js).

Contains information from [OpenStreetMap](https://www.openstreetmap.org/copyright), which is made available here under the [Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/). The MIT licence of the program does not cover the files in this folder.

A mistake on the map is best corrected at the source: [openstreetmap.org/fixthemap](https://www.openstreetmap.org/fixthemap).

* \`index.json\` has one row per site: name, place, id on OpenStreetMap, latitude, longitude, holes of each course on the site, and the city nearby when it is not in the place.
* The other files hold the courses of ${CELL} by ${CELL} degrees. \`w\` is the website, for some courses from [Wikidata](https://www.wikidata.org) (CC0). \`h\` is one list per hole: par, length in \`u\`, then longitude and latitude of the tee times 100,000, then the steps to the next points up to the green.
`);
console.log(`${sites} sites in ${cells.size} files, ${failed} could not be read`);
