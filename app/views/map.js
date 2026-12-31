// The course from above, with everybody on it. The shapes are metres on a flat
// plan. Markers and numbers are drawn on top in pixels, so they keep their size.
// @ts-check
import { centreOf, isMapped } from '../../core/course.js';
import { planAround, pointAlong } from '../../core/geo.js';
import { aerialOf } from '../aerial.js';
import { clock, listed, n, t } from '../lang.js';
import { Chip, Icon, cx, html, useEffect, useMemo, useRef, useState } from '../ui.js';
import { golferName, initials, nameOf, signed, stateOf, trustText } from '../words.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('../../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('../../core/geo.js').XY} XY */

/** Share of a hole after which a group is on its way to the next tee. */
const OFF_GREEN = 0.93;
const MARK = 26;
/** Milliseconds after which the dot of a phone is too old to be shown. */
const DOT_FOR = 12 * 60_000;

/**
 * The course laid out for the shape of the screen: a course that is long from
 * south to north is turned on a wide screen, with north to the left.
 * @param {Course} course @param {boolean} wide
 */
function layoutOf(course, wide) {
  const plan = planAround(/** @type {LonLat} */ (centreOf(course)));
  const raw = course.holes.map(h => (h.line ?? []).map(plan.xy));
  const span = (/** @type {0|1} */ k) => { const v = raw.flat().map(p => p[k]); return Math.max(...v) - Math.min(...v); };
  const turned = wide && span(1) > span(0) * 1.1;
  /** @param {XY} p @returns {XY} */
  const lay = ([x, y]) => (turned ? [-y, -x] : [x, -y]);
  const to = (/** @type {LonLat} */ p) => lay(plan.xy(p));
  const lines = raw.map(l => l.map(lay));
  const xs = lines.flat().map(p => p[0]), ys = lines.flat().map(p => p[1]);
  const edge = 60;
  return {
    to, lines, turned,
    box: { x: Math.min(...xs) - edge, y: Math.min(...ys) - edge, w: Math.max(...xs) - Math.min(...xs) + 2 * edge, h: Math.max(...ys) - Math.min(...ys) + 2 * edge },
    flat: plan.xy,
  };
}

/** The ground a photo covers, in metres on the layout. @param {import('../aerial.js').Picture[]} pictures @param {ReturnType<typeof layoutOf>} at */
function sheetOf(pictures, at) {
  const p = pictures.flatMap(({ sw, ne }) => [at.to(sw), at.to(ne)]), xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Where a group stands, in metres on the layout. @param {GroupView} v @param {ReturnType<typeof layoutOf>} at @param {LonLat|undefined} point @returns {XY} */
function spotOf(v, at, point) {
  if (point) return at.to(point);
  const i = Math.min(Math.floor(v.pos), v.path.length - 1), part = v.pos - i;
  const line = at.lines[v.path[i]], next = at.lines[v.path[i + 1]];
  if (part <= OFF_GREEN || !next) return pointAlong(line, part / OFF_GREEN).point;
  const a = line[line.length - 1], b = next[0], s = (part - OFF_GREEN) / (1 - OFF_GREEN);
  return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
}

/** Push markers apart until they can be read. @param {{x: number, y: number}[]} marks @param {number} apart */
function spread(marks, apart) {
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (let i = 0; i < marks.length; i++) for (let j = i + 1; j < marks.length; j++) {
      const a = marks[i], b = marks[j], dx = b.x - a.x || 0.1 * (j - i), dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d >= apart) continue;
      const push = (apart - d) / 2 / d;
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
      moved = true;
    }
    if (!moved) break;
  }
}

/** @typedef {{x: number, y: number, w: number, h: number, by?: number}} Box  the middle and the size, `by` says how much it counts */
/** Distances of a number from the end of its hole, and the directions to try, beginning behind the green. */
const REACH = [15, 22, 30, 40], TURNS = [0, 1, -1, 2, -2, 3, -3, 4];

/**
 * A place for the number of each hole: close to its green, and never under a
 * group. Staff talk in hole numbers, so they have to be readable at any moment.
 * A number stays where it is as long as nothing is in its way.
 * @param {{hole: number, x: number, y: number, angle: number}[]} ends  the most important first
 * @param {Box[]} things  groups, buttons and everything else on the map
 * @param {{w: number, h: number}} size  of the map @param {{w: number, h: number}} plate  of a number
 * @param {Map<number, number>} kept  the place each number has now, changed here
 */
export function placeNumbers(ends, things, size, plate, kept) {
  /** @type {Box[]} */
  const taken = [...things];
  const cost = (/** @type {number} */ x, /** @type {number} */ y) => taken.reduce((sum, b) => {
    const w = (b.w + plate.w) / 2 + 2 - Math.abs(b.x - x), h = (b.h + plate.h) / 2 + 2 - Math.abs(b.y - y);
    return w > 0 && h > 0 ? sum + w * h * (b.by ?? 1) : sum;
  }, Math.abs(x - size.w / 2) > (size.w - plate.w) / 2 || Math.abs(y - size.h / 2) > (size.h - plate.h) / 2 ? 900 : 0);
  /** @type {{x: number, y: number}[]} */
  const out = [];
  for (const { hole, x, y, angle } of ends) {
    const at = (/** @type {number} */ k) => { const a = angle + (TURNS[k % 8] * Math.PI) / 4, r = REACH[Math.floor(k / 8)]; return { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r }; };
    let best = kept.get(hole) ?? 0, least = cost(at(best).x, at(best).y);
    for (let k = 0; k < REACH.length * 8 && least > 0; k++) { const p = at(k), c = cost(p.x, p.y); if (c < least - 0.5) { best = k; least = c; } }
    kept.set(hole, best);
    out[hole] = at(best);
    taken.push({ ...at(best), ...plate });
  }
  return out;
}

const path = (/** @type {XY[]} */ pts, /** @type {boolean} */ closed) => `M${pts.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}${closed ? 'Z' : ''}`;

/**
 * @param {{
 *   board: Board, course: Course, live: Record<string, import('../../core/types.d.ts').LiveFix>, onPick: (id: string) => void,
 *   phones?: import('../../core/types.d.ts').PhoneDot[], photo?: boolean, wheel?: boolean, picked?: string|null, names?: boolean,
 *   plain?: boolean, big?: number, under?: number,
 * }} p  plain: all groups look the same, for guests. big: how much larger than usual, for a television. under: pixels at the lower edge that a sheet covers
 */
export function CourseMap({ board, course, live, phones = [], onPick, photo = false, wheel = false, picked = null, names = true, plain = false, big = 1, under = 0 }) {
  const box = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, z: 1 });
  const [over, setOver] = useState(/** @type {string|null} */ (null));
  const wide = size.w >= size.h;
  const at = useMemo(() => layoutOf(course, wide), [course.holes, course.map, wide]);

  useEffect(() => {
    const el = /** @type {HTMLDivElement} */ (box.current);
    const watch = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const aerial = useMemo(() => (photo ? aerialOf(course) : null), [course.holes, course.map, photo]);
  /** Holes with nobody on them in front of a slow group. @type {number[]} */
  const empty = plain ? [] : [...new Set(board.groups.filter(v => v.state === 'slow').flatMap(v => v.open))];
  const ground = useMemo(() => html`<${Ground} course=${course} at=${at} aerial=${aerial} empty=${empty} />`, [course.holes, course.map, at, aerial, empty.join()]);
  const sheet = useMemo(() => aerial && sheetOf(aerial.pictures, at), [aerial, at]);

  // On a small map the buttons get a strip of their own.
  const side = size.w < 560 ? 48 : 0;
  const whole = Math.min((size.w - side) / at.box.w, size.h / at.box.h) || 0.01;
  // A little closer when that hides the edge of the photo.
  const cover = sheet ? Math.max(size.w / sheet.w, size.h / sheet.h) : 0;
  const k = (cover > whole && cover < whole * 1.15 ? cover : whole) * view.z;
  /** Keep the photo over the whole screen where it is large enough. @param {number} d @param {number} from @param {number|undefined} long @param {number} room */
  const inside = (d, from, long, room) => (long && long * k >= room ? Math.min(-from * k, Math.max(room - (from + long) * k, d)) : d);
  const dx = inside((size.w - side) / 2 - (at.box.x + at.box.w / 2) * k + view.x, sheet?.x ?? 0, sheet?.w, size.w);
  const dy = inside(size.h / 2 - (at.box.y + at.box.h / 2) * k + view.y, sheet?.y ?? 0, sheet?.h, size.h);
  const px = (/** @type {XY} */ [x, y]) => /** @type {XY} */ ([x * k + dx, y * k + dy]);

  /** Zoom and keep the point under the pointer where it is. @param {number} by @param {number} [cx0] @param {number} [cy0] */
  const zoom = (by, cx0 = size.w / 2, cy0 = size.h / 2) => setView(v => {
    const z = Math.min(8, Math.max(1, v.z * by)), f = z / v.z;
    if (z === 1) return { x: 0, y: 0, z };
    const mx = cx0 - size.w / 2, my = cy0 - size.h / 2;
    return { z, x: mx - (mx - v.x) * f, y: my - (my - v.y) * f };
  });
  useGestures(box, setView, zoom, wheel);

  const calls = plain ? [] : board.calls.filter(c => c.kind === 'slow' && c.stage !== 'snoozed');
  const callAt = new Set(calls.map(c => c.hole)), callOf = new Map(calls.map(c => [c.group, c.stage]));

  const marks = board.groups.filter(v => v.hole !== null).map(v => {
    const [x, y] = px(spotOf(v, at, v.trust === 'live' ? live[v.id]?.point : undefined));
    return { v, x, y };
  });
  spread(marks, MARK * big);
  // The one that matters is drawn last, on top of the others. Not the one with the focus: the next Tab would leave the map.
  const weight = (/** @type {GroupView} */ v) => (v.id === picked ? 3 : v.state === 'slow' ? 2 : v.state === 'watch' ? 1 : 0);
  marks.sort((a, b) => weight(a.v) - weight(b.v));
  // Beside the large map the picked group is described already.
  const tip = plain || (wheel && over === picked) ? undefined : marks.find(m => m.v.id === over);
  /** Who has checked in is on the map from then on. Before the group has teed off, the dot is all there is of them. */
  const isOut = (/** @type {GroupView|null} */ v) => v !== null && v.hole !== null;
  const dots = phones.flatMap(p => {
    const v = p.group === null ? null : board.byId[p.group];
    if (v === undefined || (v && !isOut(v) && v.state !== 'booked' && v.state !== 'late') || !p.point || board.now - (p.at ?? 0) > DOT_FOR) return [];
    const [x, y] = px(at.to(p.point));
    return [{ p, v, x, y, said: false }];
  });
  // Around the clubhouse many stand close together. A name that would lie on another one is left out.
  for (const d of dots) d.said = (!isOut(d.v) || d.v?.id === picked) && !dots.some(o => o.said && Math.abs(o.y - d.y) < 14 && Math.abs(o.x - d.x) < 90);

  // A group that was picked in the list comes into sight.
  const target = wheel ? marks.find(m => m.v.id === picked) : undefined;
  useEffect(() => {
    if (target && (target.x < 20 || target.y < 20 || target.x > size.w - 20 || target.y > size.h - 20)) setView(v => ({ ...v, x: v.x + size.w / 2 - target.x, y: v.y + size.h / 2 - target.y }));
  }, [picked]);

  // The group in the sheet of a phone moves up from under it, together with the map.
  const lift = under && target ? Math.max(0, Math.min(under, target.y - (size.h - under) / 2)) : 0;

  // The round corners of that sheet lie over the last pixels.
  const foot = wheel && side ? 16 : 0, plate = { w: (size.w < 420 ? 18 : 20) * big, h: 17 * big };
  const kept = useRef({ key: '', at: /** @type {Map<number, number>} */ (new Map()) }), key = [size.w, size.h, view.z, wide].join();
  if (kept.current.key !== key) kept.current = { key, at: new Map() };
  const ends = size.w > 0 ? at.lines.map((line, hole) => { const [x, y] = px(line[line.length - 1]); return { hole, x, y, angle: pointAlong(line, 1).angle }; }) : [];
  const numbers = placeNumbers(ends.sort((a, b) => Number(callAt.has(b.hole)) - Number(callAt.has(a.hole)) || a.hole - b.hole), [
    ...marks.map(m => ({ x: m.x, y: m.y, w: MARK * big, h: MARK * big })), ...dots.map(d => ({ x: d.x, y: d.y, w: 12, h: 12, by: 0.5 })),
    ...(big === 1 ? [{ x: size.w - 25, y: 42, w: 34, h: 68 }] : []), { x: 66, y: size.h - foot - (size.w <= 560 ? 37 : 16), w: 132, h: 34 }, ...(wheel && innerWidth > 1180 ? [{ x: 74, y: 30, w: 132, h: 44 }] : []), { x: size.w - Math.min(180, size.w / 2), y: size.h - foot - 9, w: Math.min(360, size.w), h: 18 },
  ], size, plate, kept.current.at);

  return html`
    <div ref=${box} class=${cx('map', aerial && 'photo', wheel && 'free')}>
      <svg width=${size.w} height=${size.h} style=${{ transform: `translateY(${-lift}px)` }} role="group" aria-label=${t('Map of {name}', { name: course.name })}>
        <g transform=${`translate(${dx} ${dy}) scale(${k})`}>${ground}</g>
        ${size.w > 0 && course.holes.map((h, i) => html`<g class=${cx('hole', callAt.has(i) && 'call')} transform=${`translate(${numbers[i].x.toFixed(1)} ${numbers[i].y.toFixed(1)}) scale(${big})`}>
            <rect x=${-plate.w / big / 2} y="-8.500" width=${plate.w / big} height="17" rx="4" /><text y="4.300">${h.label}</text></g>`)}
        ${dots.map(({ p, v, x, y }) => html`<g key=${p.id} class=${cx('phone-dot', v && isOut(v) ? stateOf(v, board).tone : 'loose', v !== null && (v.id === picked || v.id === over) && 'on')} transform=${`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${big})`} onClick=${() => v && onPick(v.id)} onPointerEnter=${() => setOver(v?.id ?? null)} onPointerLeave=${() => setOver(null)}>
            <title>${golferName(p)}</title><circle r="10" class="reach" /><circle r="5" /></g>`)}
        ${side > 0 && !plain && marks.map(({ v, x, y }) => html`<circle key=${`near-${v.id}`} class="mark-near" cx=${x.toFixed(1)} cy=${y.toFixed(1)} r="22" onClick=${() => onPick(v.id)} />`)}
        ${marks.map(({ v, x, y }) => {
          const { tone, text } = plain ? { tone: 'ok', text: t('On the course') } : stateOf(v, board);
          return html`<g key=${v.id} class=${cx('mark', tone, v.trust === 'guess' && !plain && 'guess', v.id === picked && 'picked')} transform=${`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${big})`}
              role="button" tabindex="0" aria-label=${listed([names ? nameOf(v) : v.group.size, text, t('hole {hole}', { hole: course.holes[/** @type {number} */ (v.hole)].label })])}
              onClick=${() => onPick(v.id)} onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(v.id); } }}
              onPointerEnter=${() => setOver(v.id)} onPointerLeave=${() => setOver(null)} onFocus=${() => setOver(v.id)} onBlur=${() => setOver(null)}>
            ${callOf.get(v.id) === 'new' && html`<circle class="ring" r=${MARK / 2 + 5} />`}
            <circle r=${MARK / 2 - 1} />${!plain && html`<text y="4">${names ? initials(v) : v.group.size}</text>`}
            ${v.state === 'held' && !plain && html`<g class="sign" transform="translate(9.500 -9.500)"><circle r="6.500" /><path d="M-1.800-2.600v5.200M1.800-2.600v5.200" /></g>`}
            ${callOf.get(v.id) === 'sent' && html`<g class="sign bad" transform="translate(9.500 -9.500)"><circle r="6.500" /><path d="M-3 .200l2.100 2.200L3-2.200" /></g>`}</g>`;
        })}
        ${dots.filter(d => d.said).map(({ p, x, y }) => {
          // Beside the circle of a group, when one lies on the dot.
          const over = marks.find(m => Math.abs(m.x - x) < MARK * big && Math.abs(m.y - y) < MARK * big / 2 + 6);
          return html`<text key=${`name-${p.id}`} class="phone-name" x=${(over ? Math.max(x, over.x + (MARK / 2) * big) : x) + 9 * big} y=${y + 4 * big}>${golferName(p)}</text>`;
        })}
      </svg>
      ${tip && html`<${Tip} v=${tip.v} board=${board} course=${course} names=${names} x=${tip.x} y=${tip.y} width=${size.w} />`}
      <div class="map-tools">
        <button class="btn icon small" type="button" aria-label=${t('Zoom in')} onClick=${() => zoom(1.6)}><${Icon} name="plus" size=${16} /></button>
        <button class="btn icon small" type="button" aria-label=${t('Zoom out')} onClick=${() => zoom(1 / 1.6)}><${Icon} name="minus" size=${16} /></button>
      </div>
      <${Compass} turned=${at.turned} k=${k} units=${course.units} />
      <p class="credit">${aerial ? html`<span>${aerial.credit}</span>` : ''}
        ${course.map?.credit.includes('OpenStreetMap') ? html`<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${course.map.credit}</a>` : course.map?.credit}</p>
    </div>`;
}

/** Everything that does not move. @param {{course: Course, at: ReturnType<typeof layoutOf>, aerial: ReturnType<typeof aerialOf>, empty: number[]}} p */
function Ground({ course, at, aerial, empty }) {
  const pictures = (aerial?.pictures ?? []).map(({ src, sw, ne }) => { const a = at.flat(sw), b = at.flat(ne); return { src, x: a[0], y: -b[1], w: b[0] - a[0], h: b[1] - a[1] }; });
  return html`
    ${aerial && html`<g transform=${at.turned ? 'rotate(-90)' : ''}>${pictures.map(p => html`<image href=${p.src} x=${p.x} y=${p.y} width=${p.w + 0.6} height=${p.h + 0.6} preserveAspectRatio="none" />`)}<${Fade} pictures=${pictures} /></g>`}
    ${course.map?.features.map(f => html`<path class=${`f ${f.kind}`} d=${path(f.points.map(at.to), f.kind !== 'path')} />`)}
    ${at.lines.map((l, i) => html`<path class=${empty.includes(i) ? 'gap' : 'play'} d=${path(l, false)} />`)}`;
}

/** The photo ends somewhere. It fades into the background there, so that a wide screen shows no edge. @param {{pictures: {x: number, y: number, w: number, h: number}[]}} p */
function Fade({ pictures }) {
  const x = Math.min(...pictures.map(p => p.x)), y = Math.min(...pictures.map(p => p.y)), r = Math.max(...pictures.map(p => p.x + p.w)), b = Math.max(...pictures.map(p => p.y + p.h));
  const deep = 90, more = 3;
  /** @type {[string, number, number, number, number, number, number, number, number][]} */
  const sides = [['w', x - more, y, deep, b - y, 0, 0, 1, 0], ['e', r - deep + more, y, deep, b - y, 1, 0, 0, 0], ['n', x, y - more, r - x, deep, 0, 0, 0, 1], ['s', x, b - deep + more, r - x, deep, 0, 1, 0, 0]];
  return html`<defs>${sides.map(([id, , , , , x1, y1, x2, y2]) => html`<linearGradient id=${`fade-${id}`} x1=${x1} y1=${y1} x2=${x2} y2=${y2}><stop class="fade" offset="0" /><stop class="fade" offset="1" stop-opacity="0" /></linearGradient>`)}</defs>
    ${sides.map(([id, a, c, w, h]) => html`<rect x=${a} y=${c} width=${w} height=${h} fill=${`url(#fade-${id})`} />`)}`;
}

/** @param {{v: GroupView, board: Board, course: Course, names: boolean, x: number, y: number, width: number}} p */
function Tip({ v, board, course, names, x, y, width }) {
  const { tone, text } = stateOf(v, board);
  return html`<div class="tip" style=${{ left: `${Math.min(width - 232, Math.max(8, x - 112))}px`, top: `${y > 150 ? y - 20 : y + 22}px`, transform: y > 150 ? 'translateY(-100%)' : '' }}>
    <strong>${names ? nameOf(v) : n(v.group.size, '1 player', '{n} players')}</strong> <${Chip} tone=${tone}>${text}<//>
    <dl><dt>${t('Hole')}</dt><dd>${course.holes[/** @type {number} */ (v.hole)].label}</dd><dt>${t('Against time par')}</dt><dd>${signed(v.over)} ${t('min')}</dd><dt>${t('Finish|time')}</dt><dd>${clock(v.finishAt, course.tz)}</dd></dl>
    ${names && v.group.golfers?.length ? html`<p class="small">${v.group.golfers.join(', ')}</p>` : ''}<span class="muted small">${trustText(v)}</span></div>`;
}

/** @param {{turned: boolean, k: number, units: 'yd'|'m'}} p */
function Compass({ turned, k, units }) {
  const yards = units === 'yd', unit = yards ? 0.9144 : 1;
  const long = [50, 100, 200, 300, 500].findLast(d => d * unit * k < 110) ?? 25;
  return html`<div class="compass"><svg width="22" height="22" viewBox="0 0 22 22" style=${{ transform: `rotate(${turned ? -90 : 0}deg)` }} role="img" aria-label=${turned ? t('North is to the left') : t('North is up')}>
      <path d="M11 2 15 13l-4-2-4 2Z" /><text x="11" y="21" transform=${turned ? 'rotate(90 11 18)' : ''}>N</text></svg>
    <span style=${{ width: `${(long * unit * k).toFixed(0)}px` }}>${t(yards ? '{n} yd' : '{n} m', { n: long })}</span></div>`;
}

/**
 * Dragging, pinching and the wheel. On a page that scrolls, the wheel only
 * zooms together with Ctrl, so nobody gets stuck on the map.
 * @param {{current: HTMLDivElement|null}} box @param {(f: (v: {x: number, y: number, z: number}) => {x: number, y: number, z: number}) => void} setView
 * @param {(by: number, x?: number, y?: number) => void} zoom @param {boolean} wheel
 */
function useGestures(box, setView, zoom, wheel) {
  const now = useRef(zoom);
  now.current = zoom;
  useEffect(() => {
    const el = /** @type {HTMLDivElement} */ (box.current);
    /** @type {Map<number, {x: number, y: number}>} */
    const down = new Map();
    let gap = 0;
    const local = (/** @type {{clientX: number, clientY: number}} */ e) => { const b = el.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
    const start = (/** @type {PointerEvent} */ e) => { if (!(/** @type {Element} */ (e.target).closest('button, a'))) down.set(e.pointerId, local(e)); gap = 0; };
    const move = (/** @type {PointerEvent} */ e) => {
      const last = down.get(e.pointerId);
      if (!last) return;
      const p = local(e);
      down.set(e.pointerId, p);
      if (down.size === 2) {
        const [a, b] = [...down.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap) now.current(d / gap, (a.x + b.x) / 2, (a.y + b.y) / 2);
        gap = d;
      } else setView(v => (v.z === 1 ? v : { ...v, x: v.x + p.x - last.x, y: v.y + p.y - last.y }));
    };
    const end = (/** @type {PointerEvent} */ e) => { down.delete(e.pointerId); gap = 0; };
    const roll = (/** @type {WheelEvent} */ e) => {
      if (!wheel && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const p = local(e);
      now.current(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), p.x, p.y);
    };
    el.addEventListener('pointerdown', start);
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    el.addEventListener('wheel', roll, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', start); el.removeEventListener('wheel', roll);
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end);
    };
  }, [wheel]);
}

export { isMapped };
