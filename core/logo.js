// Finds the logo of a golf course in the source of its own website. Only
// addresses come out of here. app/logo.js looks at the pictures themselves.
// @ts-check

/** `own` is true when it surely belongs to this course and not to a partner or a sponsor. @typedef {{url: string, own: boolean}} LogoLink */

/** Pages about a course that are not its own website. */
const NOT_THEIR_OWN = /(^|\.)(facebook|instagram|twitter|x|google|goo|youtube|yelp|tripadvisor|wikipedia|golfnow|golfpass|golflink|teeoff|golfadvisor|openstreetmap|foursquare|bookings?)\.[a-z.]{2,6}$/;

/**
 * The address of a website the way people write it: "www.club.com", "club.com/golf".
 * Null when it is no website, or not the website of one course.
 * @param {string} text
 */
export function siteOf(text) {
  const s = text.trim().split(/[\s;,]+/)[0];
  try {
    const url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname) || /^[\d.]+$|:|\.(local|internal|localhost)$/.test(url.hostname) || url.username || NOT_THEIR_OWN.test(url.hostname)) return null;
    return `${url.protocol}//${url.host}${url.pathname}`;
  } catch { return null; }
}

/** Marks of other companies that are often on the same page. */
const OTHERS = /facebook|instagram|twitter|tripadvisor|yelp|google|app-?store|ghin|usga|\bpga|golfnow|audubon|visa|mastercard|paypal|partner|sponsor|award|weather|golf-?digest|golfweek|cookie|banner|loading|spinner|placeholder|avatar/i;
/** The most links worth looking at. */
const MOST = 6;

/** @param {string} s */
const plain = s => s.replace(/&amp;/g, '&').replace(/&#0?38;/g, '&').replace(/&quot;/g, '"').trim();
/** @param {string} tag @returns {Record<string, string>} */
const partsOf = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map(m => [m[1].toLowerCase(), plain(m[2] ?? m[3] ?? m[4] ?? '')]));

/** Words that are in the names of many courses and tell nothing. */
const COMMON = /^(golf|club|course|links|country|resort|logo|home|park|green|hills?|the)$/;

/**
 * Where the logo can be, the most promising first: the icon for the home screen
 * of a phone, large icons, pictures called "logo" near the top, small icons.
 * @param {string} html @param {string} address  of the page @param {string} name  of the course
 * @returns {LogoLink[]}
 */
export function logosIn(html, address, name) {
  /** @type {(LogoLink & {score: number})[]} */
  const found = [];
  const host = new URL(address).hostname;
  const names = `${name} ${host.replace(/^www\./, '').replace(/\.\w+$/, '')}`.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\d]+/u).filter(w => w.length > 3 && !COMMON.test(w));
  const add = (/** @type {string|undefined} */ href, /** @type {number} */ score, own = true) => {
    if (!href || /^(data|blob|javascript):/i.test(href)) return;
    try {
      const url = new URL(href, address);
      if (/^https?:$/.test(url.protocol) && url.hostname.includes('.')) found.push({ url: url.href, own, score });
    } catch { /* not an address */ }
  };
  for (const [tag] of html.matchAll(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const { rel = '', href, sizes = '', type = '' } = partsOf(tag);
    if (!/\bicon\b|apple-touch-icon/i.test(rel) || /mask-icon/i.test(rel) || !href) continue;
    const said = Math.max(0, ...[...`${sizes} ${href}`.matchAll(/(\d{2,3})x\1/g)].map(m => Number(m[1])));
    if (/apple-touch/i.test(rel)) add(href, 100 + (said || 180) / 10);
    else { const size = /svg/i.test(type + href) ? 512 : said || 32; add(href, size >= 96 ? 95 : 20 + size / 10); }
  }
  let place = 0;
  for (const m of html.matchAll(/<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const p = partsOf(m[0]), about = [p.src, p['data-src'], p.class, p.id, p.alt, p.title].join(' ').replaceAll(host, '');
    const around = html.slice(Math.max(0, (m.index ?? 0) - 260), m.index).match(/(?:class|id)=["'][^"']*(logo|brand)[^"']*["'][^<]*>\s*(<(?!img|\/(?:a|div)\b)[^>]*>\s*)*$/i);
    if (!/logo|crest|emblem/i.test(about) && !around) continue;
    if (OTHERS.test(about)) continue;
    const largest = (p.srcset ?? p['data-srcset'] ?? '').split(/,\s+/).map(s => s.trim().split(/\s+/)).map(([url, w]) => ({ url, w: parseFloat(w) || 0 })).sort((a, b) => b.w - a.w)[0];
    const src = [p['data-src'], p['data-lazy-src'], p.src].find(s => s && !s.startsWith('data:'));
    const words = [p.alt, p.title, (src ?? '').split(/[?#]/)[0].split('/').pop()].join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    add(largest?.w > 1 ? largest.url : src, 80 - place * 6, names.some(w => words.includes(w)) || (!place && /^(\W*|.*\b(logo|home)\b.*)$/i.test(p.alt ?? '')));
    place++;
  }
  for (const m of html.matchAll(/"logo"\s*:\s*(?:"(https?:[^"]+)"|\{[^{}]*"url"\s*:\s*"(https?:[^"]+)")/g)) add((m[1] ?? m[2]).replace(/\\\//g, '/'), 70);
  // The same picture is often there in many sizes.
  const same = (/** @type {string} */ u) => u.replace(/[?#].*$/, '').replace(/[-_]?\d{2,4}x\d{2,4}(?=\.\w+$)/, '');
  /** @type {Map<string, LogoLink & {score: number}>} */
  const best = new Map();
  for (const f of found.sort((a, b) => b.score - a.score)) if (!best.has(same(f.url))) best.set(same(f.url), f);
  return [...best.values()].slice(0, MOST).map(({ url, own }) => ({ url, own }));
}

/**
 * The colour a logo is remembered by: the strongest one that is not white, grey
 * or black. Null for a logo without colours.
 * @param {ArrayLike<number>} pixels  red, green, blue and opacity of each pixel, 0 to 255
 */
export function mainColor(pixels) {
  // One box for every 15 degrees of hue. Strong colours count more than pale ones.
  const boxes = Array.from({ length: 24 }, () => [0, 0, 0, 0]);
  let seen = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;
    seen++;
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]], most = Math.max(r, g, b), least = Math.min(r, g, b), strength = most - least;
    if (strength < 28 || strength / most < 0.22 || (least > 200)) continue;
    const hue = most === r ? ((g - b) / strength + 6) % 6 : most === g ? (b - r) / strength + 2 : (r - g) / strength + 4;
    const box = boxes[Math.floor(hue * 4) % 24], weight = strength / 255;
    box[0] += r * weight; box[1] += g * weight; box[2] += b * weight; box[3] += weight;
  }
  const [r, g, b, weight] = boxes.reduce((a, c) => (c[3] > a[3] ? c : a));
  if (!seen || weight < seen * 0.012) return null;
  return `#${[r, g, b].map(v => Math.round(v / weight).toString(16).padStart(2, '0')).join('')}`;
}
