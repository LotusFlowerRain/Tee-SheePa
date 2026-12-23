// The view from above under the map. The demo brings its own photo. For other
// courses in the United States there is a free photo service of the US
// Geological Survey, in the public domain. It is asked only when somebody
// switches to the photo, and learns nothing but which piece of ground to show.
// @ts-check
import { centreOf } from '../core/course.js';
import { useState } from './ui.js';

/** @typedef {import('../core/types.d.ts').Course} Course */
/** @typedef {import('../core/types.d.ts').LonLat} LonLat */
/** A picture and its south west and north east corner. @typedef {{src: string, sw: LonLat, ne: LonLat}} Picture */

const TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile';
const CREDIT = 'Photo: USGS The National Map';
/** The closest level the service has for the whole country, about two metres to a pixel. */
const LEVEL = 16;
/** Metres around the holes. */
const MARGIN = 420;
/** Mainland, Alaska, Hawaii, Puerto Rico and the Virgin Islands: west, south, east, north. */
const COVERED = [[-125, 24.3, -66.5, 49.5], [-170, 54, -129, 71.5], [-161, 18.5, -154.5, 22.5], [-67.5, 17.5, -64.3, 18.7]];

/** @param {Course} course @returns {{pictures: Picture[], credit: string}|null} */
export function aerialOf(course) {
  const photo = course.map?.photo;
  if (photo) return { pictures: [photo], credit: photo.credit };
  const at = centreOf(course);
  if (!at || !COVERED.some(([w, s, e, n]) => at[0] > w && at[0] < e && at[1] > s && at[1] < n)) return null;
  const all = course.holes.flatMap(h => h.line ?? []), n = 2 ** LEVEL;
  const dy = MARGIN / 110_990, dx = dy / Math.cos((at[1] * Math.PI) / 180);
  const col = (/** @type {number} */ lon) => Math.floor(((lon + 180) / 360) * n);
  const row = (/** @type {number} */ lat) => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n);
  const lon = (/** @type {number} */ x) => (x / n) * 360 - 180, lat = (/** @type {number} */ y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const lons = all.map(p => p[0]), lats = all.map(p => p[1]);
  /** @type {Picture[]} */
  const pictures = [];
  for (let x = col(Math.min(...lons) - dx); x <= col(Math.max(...lons) + dx); x++) {
    for (let y = row(Math.max(...lats) + dy); y <= row(Math.min(...lats) - dy); y++) pictures.push({ src: `${TILES}/${LEVEL}/${y}/${x}`, sw: [lon(x), lat(y + 1)], ne: [lon(x + 1), lat(y)] });
  }
  return { pictures, credit: CREDIT };
}

const PLACE = 'tee-sheepa:aerial';
/** Whether the photo is on, for all maps of this device. The demo starts with it. @param {Course} course @returns {[boolean, (on: boolean) => void, boolean]} */
export function useAerial(course) {
  const there = aerialOf(course) !== null;
  const [on, set] = useState(() => { try { return (localStorage.getItem(PLACE) ?? (course.map?.photo ? '1' : '0')) === '1'; } catch { return !!course.map?.photo; } });
  return [there && on, v => { set(v); try { localStorage.setItem(PLACE, v ? '1' : '0'); } catch { /* private window */ } }, there];
}
