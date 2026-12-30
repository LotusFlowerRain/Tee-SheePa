// The pages behind the drawn pictures of the README: the opening picture, the three
// phones, and the figure that explains the engine. The figure is not a sketch. Its
// lines and bars are what the engine says about the demo at 10:18.
// scripts/pictures.js opens these pages in Chrome and takes a picture of each.
// @ts-check
import { foldDay } from '../core/day.js';
import { readBoard } from '../core/pace.js';
import { planAround } from '../core/geo.js';
import { atTime } from '../core/time.js';
import { DEMO_DAY, DEMO_START, makeDemo } from '../demo/day.js';

const page = (/** @type {string} */ css, /** @type {string} */ body) => `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: "Source Sans 3"; src: url("assets/fonts/source-sans-3.woff2") format("woff2"); font-weight: 200 900; }
* { box-sizing: border-box; margin: 0; } html, body { background: transparent; } body { font-family: "Source Sans 3"; }
${css}</style>${body}`;

const demo = makeDemo();
const now = atTime(DEMO_DAY, DEMO_START, demo.course.tz);
const { events, live } = demo.at(now, []);
const board = readBoard(demo.course, foldDay(events), live, now);

/** The holes of the demo course as thin lines, for the background. */
function courseLines() {
  const plan = planAround(/** @type {[number, number]} */ (demo.course.holes[0].line?.[0]));
  const lines = demo.course.holes.map(h => (h.line ?? []).map(p => { const [x, y] = plan.xy(p); return [y, x]; }));
  const xs = lines.flat().map(p => p[0]), ys = lines.flat().map(p => p[1]);
  const box = [Math.min(...xs) - 60, Math.min(...ys) - 60, Math.max(...xs) - Math.min(...xs) + 120, Math.max(...ys) - Math.min(...ys) + 120];
  return `<svg class="holes" viewBox="${box.map(Math.round).join(' ')}" preserveAspectRatio="xMidYMid slice">${lines.map(l => {
    const d = `M${l.map(p => p.map(Math.round).join(' ')).join('L')}`, [x, y] = l[l.length - 1].map(Math.round);
    return `<path d="${d}" class="fairway"/><path d="${d}" class="line"/><circle cx="${x}" cy="${y}" r="15" class="green"/>`;
  }).join('')}</svg>`;
}

const GROUND = `.ground { position: relative; overflow: hidden; background: #1b4a3b; }
.holes { position: absolute; inset: 0; width: 100%; height: 100%; }
.fairway { fill: none; stroke: #23594a; stroke-width: 46; stroke-linecap: round; stroke-linejoin: round; }
.line { fill: none; stroke: #4c8672; stroke-width: 2.5; stroke-dasharray: 2 9; stroke-linecap: round; }
.green { fill: #3a7a64; }
.window { position: absolute; border-radius: 12px; overflow: hidden; box-shadow: 0 30px 70px rgb(4 20 14 / .5), 0 2px 8px rgb(4 20 14 / .35); }
.window img, .phone img { display: block; width: 100%; }`;
/** The strips above and below the page are where a real phone has its clock and its bar. @param {string} address @param {string} [below] */
const phone = (address, below = '#f3f5f4') => `<div class="phone"><div class="glass" style="background: linear-gradient(#451715 50%, ${below} 50%)"><img src="${address}"></div></div>`;
const PHONE = `.phone { padding: 9px; border-radius: 42px; background: #10201a; box-shadow: 0 18px 44px rgb(4 20 14 / .42), inset 0 0 0 1.5px #44574f; }
.glass { border-radius: 33px; overflow: hidden; padding: 26px 0 16px; }`;

/** The opening picture. @param {(name: string) => string} shot  a picture as an address */
export const hero = shot => page(`${GROUND}${PHONE} .photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.ground { width: 1280px; height: 900px; } .window { left: 44px; top: 112px; width: 1050px; } .phone { position: absolute; right: 32px; top: 292px; width: 268px; }`,
`<div class="ground"><img class="photo" src="${shot('photo-green')}"><div class="window"><img src="${shot('live-board')}"></div>${phone(shot('golfer-2'))}</div>`);

/** What chat programs show next to a link. @param {(name: string) => string} shot @param {string} icon */
export const preview = (shot, icon) => page(`${GROUND}
.ground { width: 1280px; height: 640px; } .window { left: 560px; top: 84px; width: 1010px; }
.words { position: absolute; left: 64px; top: 128px; width: 440px; color: #fff; } .words svg { width: 92px; height: 92px; }
h1 { font-size: 66px; font-weight: 700; letter-spacing: -.02em; margin: 22px 0 14px; } p { font-size: 31px; line-height: 1.32; color: #d9e8e1; text-wrap: balance; }`,
`<div class="ground">${courseLines()}<div class="window"><img src="${shot('live-board')}"></div><div class="words">${icon}<h1>Tee-SheePa</h1><p>Pace of play management for golf operations.</p></div></div>`);

const PHOTO = `.ground { position: relative; overflow: hidden; background: #1b4a3b; } .photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.window { position: absolute; border-radius: 12px; overflow: hidden; box-shadow: 0 34px 90px rgb(4 20 14 / .55), 0 2px 8px rgb(4 20 14 / .35); } .window img, .phone img { display: block; width: 100%; }
.phone { position: absolute; }`;

/** The screens for people on the course. The words under them are in the README. @param {(name: string) => string} shot */
export const phones = shot => page(`${PHOTO}${PHONE} .phone { position: relative; width: 330px; } .ground { width: 1280px; height: 790px; } .row { position: relative; height: 100%; display: flex; justify-content: center; align-items: center; gap: 60px; }`,
`<div class="ground"><img class="photo" src="${shot('photo-fairway')}" style="object-position: 0 70%"><div class="row">${phone(shot('marshal'), '#fff')}${phone(shot('golfer-1'))}${phone(shot('golfer-2'))}</div></div>`);

/** The card on the counter and the phone that scanned it. @param {(name: string) => string} shot */
export const counter = shot => page(`${PHOTO}${PHONE} .ground { width: 1280px; height: 790px; } .paper { position: absolute; left: 250px; top: 62px; width: 430px; background: #fff; border-radius: 4px; box-shadow: 0 34px 80px rgb(4 20 14 / .5); padding: 14px; } .paper img { display: block; width: 100%; } .phone { left: 772px; top: 78px; width: 316px; }`,
`<div class="ground"><img class="photo" src="${shot('photo-path')}"><div class="paper"><img src="${shot('counter-card')}"></div>${phone(shot('golfer-1'))}</div>`);

/** The first picture of the film, also for an email, where a film cannot play. @param {(name: string) => string} shot */
export const poster = shot => page(`${PHOTO} .ground { width: 1920px; height: 1080px; color: #fff; } .shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgb(8 28 21 / .88), rgb(8 28 21 / .6) 45%, rgb(8 28 21 / .1)); }
.words { position: absolute; left: 90px; top: 210px; width: 700px; } h1 { font-size: 88px; line-height: 1.02; letter-spacing: -.025em; } p { font-size: 38px; line-height: 1.3; margin-top: 28px; color: #dce9e3; }
.window { left: 850px; top: 150px; width: 1240px; } .play { display: flex; align-items: center; gap: 26px; margin-top: 56px; font-size: 38px; font-weight: 650; } .play svg { width: 124px; filter: drop-shadow(0 8px 24px rgb(4 20 14 / .5)); }`,
`<div class="ground"><img class="photo" src="${shot('photo-green')}"><div class="shade"></div><div class="window"><img src="${shot('live-board')}"></div>
<div class="words"><h1>Know which group is out of position.</h1><p>Pace of play management for golf operations.</p><div class="play"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="49" fill="#fff"/><path d="M40 30v40l33-20z" fill="#1b6b50"/></svg>Watch the 1 minute demo</div></div></div>`);

/** Why late is not the same as slow. @param {boolean} dark */
export function figure(dark) {
  const c = dark
    ? { card: '#17221e', ink: '#e9efec', ink2: '#aab8b1', line: '#2b3a34', other: '#5d6f67', slow: '#e2574b', slowInk: '#ffa49b', wait: '#5c9ade', waitInk: '#a3ccf6' }
    : { card: '#ffffff', ink: '#18211d', ink2: '#51605a', line: '#e1e6e3', other: '#a9b5af', slow: '#c2281c', slowInk: '#a11b11', wait: '#2563a8', waitInk: '#1a4f8b' };
  const MIN = 60_000, from = atTime(DEMO_DAY, 7 * 60 + 40, demo.course.tz), HOLES = 14;
  const W = 640, H = 416, x = (/** @type {number} */ t) => ((t - from) / (now - from)) * W, y = (/** @type {number} */ pos) => (pos / HOLES) * H;
  const call = board.calls[0], waiting = board.groups.filter(v => v.state === 'held' && v.heldBy === call.group);
  const playing = board.groups.filter(v => v.hole !== null);
  const kind = (/** @type {string} */ id) => id === call.group ? 'slow' : waiting.some(v => v.id === id) ? 'wait' : 'other';
  const path = (/** @type {typeof playing[number]} */ v) => {
    let t = v.startAt; const pts = [[x(t), 0]];
    v.times.forEach((h, k) => { t += h.mins * MIN; pts.push([x(t), y(k + 1)]); });
    pts.push([W, y(v.pos)]);
    return `M${pts.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L')}`;
  };
  const order = { other: 0, wait: 1, slow: 2 };
  const lines = [...playing].sort((a, b) => order[kind(a.id)] - order[kind(b.id)]).map(v => `<path d="${path(v)}" class="${kind(v.id)}"/>`).join('');
  const slow = board.byId[call.group], late = [slow, ...waiting];
  if (late.length !== 4) throw new Error('The words of the figure say four groups, the engine does not');
  const dots = [...late].reverse().map(v => `<circle cx="${W}" cy="${y(v.pos).toFixed(1)}" r="5" class="dot ${kind(v.id)}"/>`).join('');
  // The names stand beside the ends of the lines. The slow group has the right place, the others make room upwards.
  let next = Infinity;
  const names = [...late].sort((a, b) => b.pos - a.pos).map(v => {
    const at = y(v.pos), text = next = Math.min(at, next - 26);
    return `<path d="M${W + 8} ${at.toFixed(1)}L${W + 26} ${text.toFixed(1)}" class="lead"/><text x="${W + 32}" y="${(text + 6).toFixed(1)}" class="name ${kind(v.id)}">${v.group.name}</text>`;
  }).join('');
  const ahead = /** @type {typeof slow} */ (playing.filter(v => v.pos > slow.pos + .5).sort((a, b) => a.pos - b.pos)[0]);
  const most = Math.max(...late.map(v => v.over));
  const hours = [8, 9, 10].map(h => atTime(DEMO_DAY, h * 60, demo.course.tz));
  const bars = late.map(v => {
    const own = Math.max(0, Math.round(v.own)), held = Math.max(0, Math.round(v.over) - own);
    return `<div class="row"><b>${v.group.name}</b><div class="bar">${own ? `<i class="slow" style="width:${(own / most) * 70}%"></i>` : ''}${held ? `<i class="wait" style="width:${(held / most) * 70}%"></i>` : ''}<span class="${own ? 'slow' : 'wait'}">${own ? `${own} min slow play` : `${held} min held up`}</span></div></div>`;
  }).join('');
  return page(`.fig { width: 1280px; padding: 34px 38px 32px; background: ${c.card}; border: 1px solid ${c.line}; border-radius: 14px; color: ${c.ink}; display: grid; grid-template-columns: 800px 1fr; gap: 44px; }
h2 { font-size: 24px; font-weight: 650; letter-spacing: -.005em; } p { font-size: 18px; line-height: 1.4; color: ${c.ink2}; margin-top: 4px; }
svg { display: block; margin-top: 22px; overflow: visible; } path { fill: none; stroke-width: 1.6; stroke-linejoin: round; } path.other { stroke: ${c.other}; } path.wait { stroke: ${c.wait}; stroke-width: 2.6; } path.slow { stroke: ${c.slow}; stroke-width: 4; }
.dot { stroke: ${c.card}; stroke-width: 2; } .dot.slow { fill: ${c.slow}; } .dot.wait { fill: ${c.wait}; }
.grid { stroke: ${c.line}; } text { font-size: 16px; fill: ${c.ink2}; } text.name { font-size: 18px; font-weight: 600; } .name.slow, span.slow { fill: ${c.slowInk}; color: ${c.slowInk}; } .name.wait, span.wait { fill: ${c.waitInk}; color: ${c.waitInk}; }
.room, .lead { stroke: ${c.ink2}; stroke-width: 1.4; } .lead { stroke: ${c.other}; }
.rows { margin-top: 26px; display: grid; gap: 24px; } .row b { font-size: 19px; font-weight: 600; } .bar { display: flex; align-items: center; gap: 2px; margin-top: 6px; } .bar i { height: 22px; border-radius: 0 4px 4px 0; } i.slow { background: ${c.slow}; } i.wait { background: ${c.wait}; } .bar span { font-size: 18px; font-weight: 600; margin-left: 9px; white-space: nowrap; }
.end { margin-top: 28px; padding-top: 20px; border-top: 1px solid ${c.line}; color: ${c.ink}; font-size: 19px; }`,
`<div class="fig"><div><h2>One group out of position delays every group behind it</h2><p>Each line is one group's progress down the course, from hole 1 at the top.</p>
<svg width="800" height="${H + 34}" viewBox="-34 0 800 ${H + 34}"><defs><clipPath id="k"><rect width="${W + 1}" height="${H}"/></clipPath></defs>
${Array.from({ length: HOLES + 1 }, (_, k) => `<line x1="0" x2="${W}" y1="${y(k)}" y2="${y(k)}" class="grid"/>${k < HOLES ? `<text x="-14" y="${y(k + .5) + 5}" text-anchor="end">${k + 1}</text>` : ''}`).join('')}
${hours.map((t, k) => `<line x1="${x(t)}" x2="${x(t)}" y1="0" y2="${H}" class="grid"/><text x="${x(t)}" y="${H + 24}" text-anchor="middle">${8 + k} AM</text>`).join('')}<text x="${W}" y="${H + 24}" text-anchor="middle">10:18</text>
<g clip-path="url(#k)">${lines}</g>${dots}${names}
<path class="room" d="M${W + 8} ${y(slow.pos) + 20}h7V${y(ahead.pos) - 3}h-7"/><text x="${W + 32}" y="${(y(slow.pos) + y(ahead.pos)) / 2 + 14}">open holes ahead</text></svg></div>
<div><h2>Four groups over time par. One out of position.</h2><p>At 10:18 AM, 5 minutes or more over time par</p><div class="rows">${bars}</div><p class="end">Dispatching a marshal to ${slow.group.name} recovers time for every group behind. Contacting the others does not.</p></div></div>`);
}
