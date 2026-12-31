// The logo and the colour of a course, from its own website. A web page may not
// read other websites, so free public services do that: one knows the icons of
// websites, one gives the source of a page, one the pictures on it. They learn
// the address of the course's website and nothing else. When nothing is found,
// the manager adds a file. The logo is stored with the course and not loaded again.
// @ts-check
import { logosIn, mainColor } from '../core/logo.js';
import { t } from './lang.js';

/** A logo that can be used as it is. `color` is null when it has none, `rough` means that it was made larger from a tiny icon. @typedef {{logo: string, color: string|null, wide: boolean, rough: boolean}} FoundLogo */

/** Open source, https://github.com/vemetric/favicon-api */
const ICONS = 'https://favicon.vemetric.com/';
/** https://jina.ai/reader, free without a key for a few pages a minute. */
const PAGES = 'https://r.jina.ai/';
/** Open source, https://images.weserv.nl */
const PICTURES = 'https://images.weserv.nl/';
/** Milliseconds to wait for the page and for a picture. Twelve websites of real courses answered within 0.5 to 2.6 seconds. */
const PAGE_WAIT = 12_000, PICTURE_WAIT = 10_000;
/** Milliseconds in which a service that has failed is left alone. */
const REST = 5 * 60_000;
/** Pixels of a side. */
const SIZE = 256, SMALLEST = 48;
/** The most logos to choose from. */
const MOST = 4;

/** Until when a service is left alone. @type {Map<string, number>} */
const resting = new Map();
const rests = (/** @type {string} */ service) => (resting.get(service) ?? 0) > Date.now();
/** Whether "nothing found" says something about the services and not about the website. */
export const logosUnavailable = () => rests(PAGES) || rests(PICTURES);

/**
 * An answer of a service, null when there is none. These services are free and
 * owe us nothing: one that refuses, fails or takes too long is not asked again for a while.
 * @template T @param {string} service @param {string} address @param {(res: Response) => Promise<T>} read @param {number} wait @param {AbortSignal} stop @param {Record<string, string>} [headers]
 * @returns {Promise<T|null>}
 */
async function ask(service, address, read, wait, stop, headers) {
  if (rests(service)) return null;
  try {
    const res = await fetch(address, { headers, signal: AbortSignal.any([stop, AbortSignal.timeout(wait)]) });
    if (res.ok) return await read(res);
    if (res.status < 500 && ![401, 403, 429].includes(res.status)) return null; // it works, and has nothing for this website
  } catch { if (stop.aborted || !navigator.onLine) return null; } // not the fault of the service
  resting.set(service, Date.now() + REST);
  return null;
}

/** A picture with what is needed to choose between several. @typedef {FoundLogo & {score: number, small: number[]}} Tile */

/**
 * Logos from a website, the best one first. An empty list when there is none.
 * @param {string} site  see siteOf() @param {string} name  of the course @param {AbortSignal} stop
 * @returns {Promise<FoundLogo[]>}
 */
export async function findLogos(site, name, stop) {
  const looks = (await Promise.all([fromIcons(site, stop), fromPage(site, name, stop)])).flat().sort((a, b) => b.score - a.score);
  /** @type {Tile[]} */
  const different = [];
  for (const l of looks) if (!different.some(d => l.small.reduce((s, v, i) => s + Math.abs(v - d.small[i]), 0) / l.small.length < 14)) different.push(l);
  return different.slice(0, MOST).map(({ logo, color, wide, rough }) => ({ logo, color, wide, rough }));
}

/** The icon that every new website has until somebody changes it. */
const NOBODYS = /w-logo-blue|wp-includes|parastorage|squarespace\.com\/universal/;

/** @param {string} site @param {AbortSignal} stop @returns {Promise<Tile[]>} */
async function fromIcons(site, stop) {
  const address = `${ICONS}${new URL(site).hostname}?size=256&format=png&default=none`;
  const known = await ask(ICONS, `${address}&response=json`, res => res.json(), PAGE_WAIT, stop);
  if (!known || NOBODYS.test(String(known.sourceUrl))) return [];
  const tile = await look(ICONS, address, stop);
  // A picture from the page is better when both are there.
  return tile ? [{ ...tile, score: tile.score - 12 }] : [];
}

/** @param {string} site @param {string} name @param {AbortSignal} stop @returns {Promise<Tile[]>} */
async function fromPage(site, name, stop) {
  const page = await ask(PAGES, PAGES + site, res => res.text(), PAGE_WAIT, stop, { 'x-return-format': 'html' });
  const links = page ? logosIn(page, site, name) : [];
  const tiles = await Promise.all(links.map(async ({ url, own }) => {
    const tile = await look(PICTURES, `${PICTURES}?${new URLSearchParams({ url, w: '512', h: '512', fit: 'inside', output: 'png' })}&we`, stop);
    return tile && { ...tile, own };
  }));
  const good = tiles.filter(tile => tile !== null);
  return good.some(tile => tile.own) ? good.filter(tile => tile.own) : good.slice(0, 1);
}

/** @param {string} service @param {string} address @param {AbortSignal} stop @returns {Promise<Tile|null>} */
async function look(service, address, stop) {
  const file = await ask(service, address, res => res.blob(), PICTURE_WAIT, stop);
  try {
    const picture = file && await createImageBitmap(file);
    return picture && makeTile(picture, picture.width, picture.height);
  } catch { return null; } // no picture
}

/** A logo from a file. Throws a sentence. @param {Blob} file @returns {Promise<FoundLogo>} */
export async function readLogo(file) {
  const address = URL.createObjectURL(file);
  try {
    const picture = new Image();
    picture.src = address;
    await picture.decode().catch(() => { throw new Error(t('This image format is not supported. Use PNG, JPEG, WebP or SVG.')); });
    // A drawing without a size of its own can be any size.
    const w = picture.naturalWidth || SIZE, h = picture.naturalHeight || SIZE, scale = file.type === 'image/svg+xml' ? (2 * SIZE) / Math.max(w, h) : Math.min(1, (2 * SIZE) / Math.max(w, h));
    const pen = canvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(picture, 0, 0, pen.canvas.width, pen.canvas.height);
    const tile = makeTile(pen.canvas, pen.canvas.width, pen.canvas.height);
    if (!tile) throw new Error(t('This image is too small. Use at least 48 by 48 pixels.'));
    return tile;
  } finally { URL.revokeObjectURL(address); }
}

/** The picture without its empty edge, on a ground that shows it well. @param {CanvasImageSource} picture @param {number} w @param {number} h @returns {Tile|null} */
function makeTile(picture, w, h) {
  const all = canvas(w, h);
  all.drawImage(picture, 0, 0);
  const { data } = all.getImageData(0, 0, w, h);
  let left = w, right = -1, top = h, bottom = -1, seen = 0, light = 0;
  /** How often each colour is there, in steps of 32. @type {Map<number, number>} */
  const paints = new Map();
  for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    if (data[i] < 40) continue;
    seen++;
    if (data[i - 3] * 0.3 + data[i - 2] * 0.59 + data[i - 1] * 0.11 > 190) light++;
    const paint = (data[i - 3] >> 5 << 6) | (data[i - 2] >> 5 << 3) | (data[i - 1] >> 5);
    paints.set(paint, (paints.get(paint) ?? 0) + 1);
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  const wide = right - left + 1, high = bottom - top + 1;
  if (!seen || Math.max(wide, high) < SMALLEST) return null;
  const full = seen > w * h * 0.97, shape = wide / high, color = mainColor(data);
  // A logo has a few colours, a photo has all of them.
  const photo = [...paints.values()].sort((a, b) => b - a).slice(0, 6).reduce((a, b) => a + b, 0) < seen * 0.55;
  // A square one stays as it is. Others get a ground: dark under a white logo, white under the rest.
  const long = Math.min(SIZE, Math.max(wide, high) * (full ? 1 : 1.18)), room = full ? 1 : 0.86;
  const across = shape > 1.9 ? long : full && Math.abs(shape - 1) < 0.2 ? long * Math.min(1, shape) : long, tall = shape > 1.9 ? long / Math.min(shape, 4) * 1.12 : full && Math.abs(shape - 1) < 0.2 ? long / Math.max(1, shape) : long;
  const tile = canvas(Math.round(across), Math.round(tall));
  tile.fillStyle = full ? `rgb(${data[0]} ${data[1]} ${data[2]})` : light > seen * 0.6 ? '#1c2b26' : '#ffffff';
  tile.fillRect(0, 0, across, tall);
  const scale = Math.min(across * room / wide, tall * room / high);
  tile.imageSmoothingQuality = 'high';
  tile.drawImage(picture, left, top, wide, high, (across - wide * scale) / 2, (tall - high * scale) / 2, wide * scale, high * scale);
  const logo = tile.canvas.toDataURL('image/webp', 0.92);
  // The same picture from two places is one logo.
  const mini = canvas(8, 8);
  mini.drawImage(tile.canvas, 0, 0, 8, 8);
  const small = [...mini.getImageData(0, 0, 8, 8).data].filter((_, i) => i % 4 < 3);
  // Square, large and sharp is best: it stands beside the name of the course.
  const rough = isRough(tile.canvas);
  const score = (shape > 1.9 || shape < 0.5 ? 0 : 40 - Math.abs(Math.log(shape)) * 20) + Math.min(Math.max(wide, high), 200) / 5 + (color ? 6 : 0) - (photo ? 25 : 0) - (rough ? 25 : 0);
  return { logo, color, wide: shape > 1.9, rough, score, small };
}

/** Many websites only have an icon of 32 pixels. Enlarged it has nothing to lose when it is made small again, a sharp picture has. @param {HTMLCanvasElement} tile */
function isRough(tile) {
  const all = canvas(SIZE, SIZE), pixels = (/** @type {CanvasRenderingContext2D} */ c) => c.getImageData(0, 0, SIZE, SIZE).data;
  all.drawImage(tile, 0, 0, SIZE, SIZE);
  const before = pixels(all);
  const [tiny, little] = [16, 48].map(size => {
    const reduced = canvas(size, size), back = canvas(SIZE, SIZE);
    reduced.imageSmoothingQuality = 'high';
    reduced.drawImage(all.canvas, 0, 0, size, size);
    back.drawImage(reduced.canvas, 0, 0, SIZE, SIZE);
    return pixels(back).reduce((sum, v, i) => sum + Math.abs(v - before[i]), 0);
  });
  // Measured with the icons of twenty courses: up to 0.28 when enlarged, from 0.34 on when sharp.
  return little < tiny * 0.31;
}

/** @param {number} w @param {number} h */
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return /** @type {CanvasRenderingContext2D} */ (c.getContext('2d', { willReadFrequently: true }));
}
