// The built-in library of courses, and the one question that goes outside: the
// real shapes of the greens and fairways, from a public OpenStreetMap server.
// @ts-check
import { fileOf, readIndex, readSite, searchCourses } from '../core/library.js';
import { readCourse } from '../core/osm.js';
import { sketchMap } from '../core/sketch.js';

/** @typedef {import('../core/library.js').Entry} Entry */
/** @typedef {import('../core/library.js').LibraryCourse} LibraryCourse */
/** @typedef {import('../core/types.d.ts').CourseMap} CourseMap */
/** @typedef {import('../core/types.d.ts').LonLat} LonLat */

const FOLDER = new URL('../courses/', import.meta.url);
export const CREDIT = '© OpenStreetMap contributors';

/** @param {string} name */
async function file(name) {
  const res = await fetch(new URL(name, FOLDER));
  if (!res.ok) throw new Error(`${res.status} ${name}`);
  return res.json();
}

/** @type {Promise<Entry[]>|null} */
let index = null;
/** Loads the list of courses. Call it early, so that it is there when somebody types. */
export const loadIndex = () => (index ??= file('index.json').then(readIndex).catch(e => { index = null; throw e; }));

/** @param {string} text @param {number} [limit] */
export const search = async (text, limit) => searchCourses(await loadIndex(), text, limit);

/** The courses of a site, each with a map drawn from the lines of its holes. @param {Entry} e @returns {Promise<(LibraryCourse & {map: CourseMap})[]>} */
export async function loadSite(e) {
  const site = readSite(await file(fileOf(e)), e.id);
  return site.map(c => ({ ...c, map: { features: sketchMap(c.pars.map((par, i) => ({ par, line: c.lines[i] }))), credit: CREDIT, sketched: true } }));
}

/**
 * Servers that allow this use, asked one after the other. The first has one
 * database for each part of the world. See https://ovp.dresel.systems and
 * https://overpass.private.coffee for their rules: once per course is fine.
 * @param {number} lat @param {number} lon
 */
const servers = (lat, lon) => {
  const part = lon < -30 ? (lat > 14 ? 'api-na' : lat > 7 && lon < -58 ? 'api-ca' : 'api-sa')
    : lat < 38 && lat > -36 && lon < 60 && !(lat > 34 && lon > 10) && !(lon > 34 && lat > 12) ? 'api-af' : lon > 110 && lat < -8 ? 'api-oc' : lon > 45 || (lon > 34 && lat < 42) ? 'api-as' : 'api';
  return [`https://ovp.dresel.systems/${part}/interpreter`, 'https://overpass.private.coffee/api/interpreter'];
};

const SHAPES = '^(green|fairway|tee|bunker|rough|water_hazard|lateral_water_hazard|cartpath)$';
/** Degrees around the holes, about 150 metres. */
const AROUND = 0.0014;

/**
 * The real shapes around the holes of a site: fairways, greens, bunkers, water.
 * Gives back a function that picks the ones near one course, or null when no
 * server answers in time, the drawing from the lines is good enough then. It
 * asks for a piece of ground and not for a course, which is much quicker.
 * @typedef {{pars: number[], lines: (LonLat[]|undefined)[]}} Holes
 * @param {Holes[]} courses @param {AbortSignal} stop
 * @returns {Promise<((course: Holes) => CourseMap|null)|null>}
 */
export async function loadShapes(courses, stop) {
  const all = courses.flatMap(c => c.lines.flatMap(l => l ?? []));
  if (!all.length) return null;
  const lons = all.map(p => p[0]), lats = all.map(p => p[1]);
  const box = [Math.min(...lats) - AROUND, Math.min(...lons) - AROUND, Math.max(...lats) + AROUND, Math.max(...lons) + AROUND].map(v => v.toFixed(5));
  const data = `[out:json][timeout:20][bbox:${box}];(way["golf"~"${SHAPES}"];rel["golf"~"${SHAPES}"];way["natural"~"^(water|sand)$"];);out geom;`;
  const answer = await askMaps(data, all[0][1], all[0][0], stop);
  return answer && (({ pars, lines }) => {
    // The holes go along, so that only the shapes near them are kept.
    const holes = lines.flatMap((l, i) => (l ? [{ type: 'way', id: -1 - i, tags: { golf: 'hole', ref: String(i + 1), par: String(pars[i]) }, geometry: l.map(([lon, lat]) => ({ lon, lat })) }] : []));
    const { map } = readCourse({ ...answer, elements: [...holes, ...answer.elements] });
    return map.features.some(f => f.kind === 'green' || f.kind === 'fairway') ? map : null;
  });
}

/**
 * One question to the map servers, one after the other. Null when none of them has an answer.
 * @param {string} data @param {number} lat @param {number} lon @param {AbortSignal} stop @returns {Promise<any>}
 */
export async function askMaps(data, lat, lon, stop) {
  for (const server of servers(lat, lon)) {
    try {
      const res = await fetch(server, { method: 'POST', body: new URLSearchParams({ data }), signal: AbortSignal.any([stop, AbortSignal.timeout(20_000)]) });
      const answer = res.ok ? await res.json() : null;
      // A busy server can answer with half a map and a remark.
      if (Array.isArray(answer?.elements) && !/error|timed out/i.test(answer.remark ?? '')) return answer;
    } catch (err) {
      if (stop.aborted) throw err; // the next server may do better, unless the person has left
    }
  }
  return null;
}
