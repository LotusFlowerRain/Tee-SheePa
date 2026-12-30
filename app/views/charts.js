// The charts of the reports. Lines are drawn in an SVG that stretches with the
// page, words and bars are plain HTML placed in percent. So every chart fits a
// phone, a wide screen and a sheet of paper without measuring anything.
//
// Red is time lost through slow play, blue is waiting, the goal is a thin line.
// @ts-check
import { MINUTE, minuteOfDay } from '../../core/time.js';
import { clock, locale, strung, t } from '../lang.js';
import { cx, html, useState } from '../ui.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').Hold} Hold */
/** @typedef {ReturnType<typeof import('../../core/report.js').lines>[number]} Line */
/** @typedef {{key: string, label: string, text: string}} Reading  one line of a tooltip: the class of its colour, what it is, its value */

const pct = (/** @type {number} */ share) => `${(share * 100).toFixed(3)}%`;
const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => Math.min(hi, Math.max(lo, v));

/** Round numbers for an axis that begins at `from`. @param {number} from @param {number} to @param {number[]} steps @param {number} [most] */
export function ticks(from, to, steps, most = 5) {
  const step = steps.find(s => (to - from) / s <= most) ?? steps[steps.length - 1];
  const start = Math.floor(from / step) * step, end = Math.max(start + step, Math.ceil(to / step) * step);
  return Array.from({ length: Math.round((end - start) / step) + 1 }, (_, k) => start + k * step);
}

const MINUTE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** A day in words. Days are calendar days, so no time zone is applied. @param {string} day @param {Intl.DateTimeFormatOptions} [how] */
export const dayText = (day, how = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat(locale(), { ...how, timeZone: 'UTC' }).format(Date.parse(`${day}T12:00:00Z`));
export const SHORT = /** @type {const} */ ({ day: 'numeric', month: 'short' });

/** What the colours mean. @param {{items: [string, string][]}} p  class of the mark, words */
export const Legend = ({ items }) => html`<ul class="chart-legend">${items.map(([mark, text]) => html`<li><i class=${`chart-key ${mark}`}></i>${text}</li>`)}</ul>`;

/** Beside the point it belongs to, on the side with more room. @param {{at: number, title: string, rows: Reading[], note?: string, low?: boolean, above?: boolean}} p  `low` and `above` choose the side in advance */
const Tip = ({ at, title, rows, note, low = false, above = false }) => html`
  <div class=${cx('chart-tip', (low || (at > 0.55 && !above)) && 'left', low && 'low')} style=${{ left: pct(at) }}>
    <b>${title}</b>
    ${rows.length > 0 && html`<dl>${rows.map(r => html`<div><dt><i class=${`chart-key ${r.key}`}></i>${r.label}</dt><dd>${r.text}</dd></div>`)}</dl>`}
    ${note && html`<p>${note}</p>`}
  </div>`;

/**
 * Numbers on the left, faint lines across. `top` and `bottom` are the values at the edges.
 * @param {{values: number[], format: (v: number) => string}} p
 */
const Grid = ({ values, format }) => {
  const low = values[0], high = values[values.length - 1];
  return values.map(v => html`<div class=${cx('chart-grid', v === low && 'base')} style=${{ bottom: pct((v - low) / (high - low)) }}><span>${format(v)}</span></div>`);
};

/**
 * Lets a pointer and the arrow keys pick one of a row of places.
 * @param {{count: number, at: (k: number) => number, say: (k: number) => string, label: string}} p  `at` is the place of an entry, 0 to 1
 * @returns {[number|null, Record<string, any>]}
 */
function usePick({ count, at, say, label }) {
  const [k, set] = useState(/** @type {number|null} */ (null));
  const nearest = (/** @type {PointerEvent} */ e) => {
    const box = /** @type {HTMLElement} */ (e.currentTarget).getBoundingClientRect(), x = (e.clientX - box.left) / box.width;
    let best = 0;
    for (let i = 1; i < count; i++) if (Math.abs(at(i) - x) < Math.abs(at(best) - x)) best = i;
    set(best);
  };
  const now = k !== null && k < count ? k : null;
  return [now, {
    tabindex: 0, role: 'slider', 'aria-label': label, 'aria-orientation': 'horizontal',
    'aria-valuemin': 1, 'aria-valuemax': count, 'aria-valuenow': (now ?? 0) + 1, 'aria-valuetext': say(now ?? 0),
    onPointerMove: nearest, onPointerDown: nearest,
    onPointerLeave: (/** @type {PointerEvent} */ e) => { if (e.pointerType === 'mouse') set(null); },
    onFocus: (/** @type {FocusEvent} */ e) => { if (/** @type {HTMLElement} */ (e.currentTarget).matches(':focus-visible')) set(c => c ?? 0); },
    onBlur: () => set(null),
    onKeyDown: (/** @type {KeyboardEvent} */ e) => {
      const to = { ArrowRight: (now ?? -1) + 1, ArrowUp: (now ?? -1) + 1, ArrowLeft: (now ?? 1) - 1, ArrowDown: (now ?? 1) - 1, Home: 0, End: count - 1 }[e.key];
      if (e.key === 'Escape') set(null);
      if (to === undefined) return;
      e.preventDefault();
      set(clamp(to, 0, count - 1));
    },
  }];
}

const say = (/** @type {string} */ title, /** @type {Reading[]} */ rows) => strung([title, ...rows.map(r => t('{name}: {value}', { name: r.label, value: r.text }))]);

/**
 * @typedef {Object} DaySeries
 * @property {string} key            class of its colour: bad, info, ok, ink
 * @property {string} label
 * @property {(number|null)[]} values  one per day
 */

/**
 * One value or a stack per day. Days without play leave a gap on the axis.
 * @param {{days: string[], series: DaySeries[], label: string, format: (v: number) => string, axis?: (v: number) => string,
 *   bars?: boolean, goal?: {value: number, label: string}, steps?: number[], range?: [number, number], note?: (k: number) => string}} p
 */
export function DayChart({ days, series, label, format, axis = format, bars = false, goal, steps = MINUTE_STEPS, range, note }) {
  const stamp = (/** @type {string} */ d) => Date.parse(d) / 86_400_000;
  const first = stamp(days[0]), slots = stamp(days[days.length - 1]) - first + 1;
  const at = (/** @type {number} */ k) => (stamp(days[k]) - first + 0.5) / slots;
  const totals = bars ? days.map((_, k) => series.reduce((s, x) => s + (x.values[k] ?? 0), 0)) : series.flatMap(s => s.values.filter(v => v !== null));
  const known = [...totals, ...(goal ? [goal.value] : [])].map(Number);
  const values = ticks(range?.[0] ?? (bars ? 0 : Math.min(...known) - 1), range?.[1] ?? Math.max(...known), steps);
  const low = values[0], high = values[values.length - 1];
  const up = (/** @type {number} */ v) => (v - low) / (high - low);
  const readings = (/** @type {number} */ k) => [
    ...series.map(s => ({ key: `${s.key} ${bars ? '' : 'line'}`, label: s.label, text: s.values[k] === null ? t('Not known') : format(Number(s.values[k])) })),
    ...(goal ? [{ key: 'goal line', label: t('Time par'), text: format(goal.value) }] : []),
  ];
  const [k, handlers] = usePick({ count: days.length, at, label, say: i => say(dayText(days[i]), readings(i)) });
  const every = Math.ceil(slots / 7);
  const marks = Array.from({ length: Math.ceil(slots / every) }, (_, i) => i * every);
  return html`
    <div class="chart">
      <div class="chart-plot" ...${handlers}>
        <${Grid} values=${values} format=${axis} />
        ${bars && days.map((_, i) => totals[i] !== null && html`<div class=${cx('chart-stack', k === i && 'on')} style=${{ left: pct(at(i)), width: `min(24px, ${pct(0.64 / slots)})`, height: pct(up(Number(totals[i]))) }}>
          ${series.map(s => Number(s.values[i]) > 0 && html`<i class=${s.key} style=${{ flexGrow: s.values[i] }}></i>`)}</div>`)}
        ${goal && html`<div class="chart-goal" style=${{ bottom: pct(up(goal.value)) }}><span>${goal.label}</span></div>`}
        ${k !== null && html`<div class="chart-cross" style=${{ left: pct(at(k)) }}></div>`}
        ${!bars && html`<svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">${series.map(s => {
          const dots = s.values.flatMap((v, i) => (v === null ? [] : [`${(at(i) * 1000).toFixed(1)} ${(1000 - up(v) * 1000).toFixed(1)}`]));
          const spots = days.length > 20 ? '' : dots.map(d => `M${d}h0`).join('');
          return html`<g class=${`chart-series ${s.key}`}><path d=${dots.length ? `M${dots.join('L')}` : ''} /><path class="ring" d=${spots} /><path class="spot" d=${spots} /></g>`;
        })}</svg>`}
        ${k !== null && html`<${Tip} at=${at(k)} title=${dayText(days[k])} rows=${readings(k)} note=${note?.(k)} />`}
      </div>
      <div class="chart-x" aria-hidden="true">${marks.map(m => html`<span style=${{ left: pct((m + 0.5) / slots) }}>${dayText(new Date((first + m) * 86_400_000).toISOString().slice(0, 10), SHORT)}</span>`)}</div>
    </div>`;
}

/**
 * Minutes lost on each hole, slow play below and waiting on top.
 * @param {{holes: {label: string, par: number, own: number, held: number}[]}} p
 */
export function LostByHole({ holes }) {
  const values = ticks(0, Math.max(10, ...holes.map(h => h.own + h.held)), MINUTE_STEPS);
  const high = values[values.length - 1];
  const at = (/** @type {number} */ k) => (k + 0.5) / holes.length;
  const min = (/** @type {number} */ m) => t('{m} min', { m: Math.round(m) });
  const title = (/** @type {number} */ k) => t('Hole {hole}, par {par}', { hole: holes[k].label, par: holes[k].par });
  const readings = (/** @type {number} */ k) => [{ key: 'info', label: t('Held up|minutes'), text: min(holes[k].held) }, { key: 'bad', label: t('Slow play'), text: min(holes[k].own) }];
  const [k, handlers] = usePick({ count: holes.length, at, label: t('Minutes lost by hole'), say: i => say(title(i), readings(i)) });
  const cols = { gridTemplateColumns: `repeat(${holes.length}, minmax(0, 1fr))` };
  return html`
    <div class="chart">
      <div class="chart-plot" ...${handlers}>
        <${Grid} values=${values} format=${(/** @type {number} */ v) => String(v)} />
        ${holes.map((h, i) => html`<div class=${cx('chart-stack', k === i && 'on')} style=${{ left: pct(at(i)), width: `min(24px, ${pct(0.64 / holes.length)})`, height: pct((h.own + h.held) / high) }}>
          ${h.own > 0 && html`<i class="bad" style=${{ flexGrow: h.own }}></i>`}${h.held > 0 && html`<i class="info" style=${{ flexGrow: h.held }}></i>`}</div>`)}
        ${k !== null && html`<${Tip} at=${at(k)} title=${title(k)} rows=${readings(k)} />`}
      </div>
      <div class="chart-holes" style=${cols} aria-hidden="true">${holes.map(h => html`<b>${h.label}</b>`)}</div>
      <div class="chart-holes par" style=${cols} aria-hidden="true">${holes.map(h => html`<span>${h.par}</span>`)}</div>
    </div>`;
}

/** The pieces of a line that somebody saw, and those that were worked out. @param {Line} line @param {(p: Line['points'][number]) => string} place */
function strokes(line, place) {
  let seen = '', guess = '';
  line.points.forEach((p, i) => {
    const before = line.points[i - 1];
    if (!before || p.hole < before.hole) return; // the pen is lifted between the last hole and the first
    const piece = `M${place(before)}L${place(p)}`;
    if (p.known) seen += piece; else guess += piece;
  });
  return { seen, guess };
}

/** Distance from a point to a piece of line, in pixels. @param {number} x @param {number} y @param {number[]} a @param {number[]} b */
function distance(x, y, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const s = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - ax - s * dx, y - ay - s * dy);
}

/**
 * The whole day in one picture: time across, holes down, a line for every group.
 * @param {{lines: Line[], holes: string[], course: Course, holds: Hold[], red: Set<string>, nameOf: (id: string) => string, picked: string, onPick: (id: string) => void,
 *   tell: (id: string) => {title: string, rows: Reading[], note?: string}}} p
 */
export function StringLines({ lines, holes, course, holds, red, nameOf, picked, onPick, tell }) {
  const [hover, setHover] = useState('');
  const times = lines.flatMap(l => l.points.map(p => p.t));
  const begin = Math.min(...times), end = Math.max(...times);
  const from = begin - ((minuteOfDay(begin, course.tz) % 60) * MINUTE + (begin % MINUTE));
  const hours = Math.max(1, Math.ceil((end - from) / (60 * MINUTE)));
  const across = (/** @type {number} */ ms) => clamp((ms - from) / (hours * 60 * MINUTE), 0, 1);
  const place = (/** @type {Line['points'][number]} */ p) => `${(across(p.t) * 1000).toFixed(1)} ${((p.hole / holes.length) * 1000).toFixed(1)}`;
  const active = hover || picked;
  const rank = (/** @type {Line} */ l) => (l.id === active ? 2 : red.has(l.id) ? 1 : 0);
  const find = (/** @type {PointerEvent} */ e) => {
    const box = /** @type {HTMLElement} */ (e.currentTarget).getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    let best = '', near = 26;
    for (const l of lines) l.points.forEach((p, i) => {
      const q = l.points[i - 1];
      if (!q || p.hole < q.hole) return;
      const d = distance(x, y, [across(q.t) * box.width, (q.hole / holes.length) * box.height], [across(p.t) * box.width, (p.hole / holes.length) * box.height]);
      if (d < near) { near = d; best = l.id; }
    });
    return best;
  };
  const shown = lines.find(l => l.id === active);
  // The line runs from the top left to the bottom right, so there is room above it, and below it late in the day.
  const spot = (/** @type {number} */ share) => across((shown?.points.find(p => p.hole >= holes.length * share) ?? shown?.points[0])?.t ?? from);
  const low = spot(0.35) > 0.8;
  // The names of the red lines stand where they begin. Two that would touch stand on two rows.
  let edge = 0, row = 0;
  const names = lines.filter(l => red.has(l.id) && l.points.length).map(l => ({ id: l.id, x: across(l.points[0].t) })).sort((a, b) => a.x - b.x).map(l => {
    row = l.x - edge < 0.13 && edge ? 1 - row : 0;
    edge = l.x;
    return { ...l, row };
  });
  return html`
    <div class="strings">
      <div class="strings-holes" aria-hidden="true">${holes.map(h => html`<span>${h}</span>`)}</div>
      <div class=${cx('strings-plot', active && 'some')} role="img" aria-label=${t('Each line shows one group\'s progress by hole over time. The same times are in the table of all rounds.')}
        onPointerMove=${(/** @type {PointerEvent} */ e) => setHover(e.pointerType === 'mouse' ? find(e) : '')} onPointerLeave=${() => setHover('')}
        onClick=${(/** @type {PointerEvent} */ e) => { const id = find(e); onPick(id === picked ? '' : id); }}>
        ${holes.map((_, i) => i > 0 && html`<i class=${cx('strings-row', i === 9 && holes.length === 18 && 'turn')} style=${{ top: pct(i / holes.length) }}></i>`)}
        ${Array.from({ length: hours + 1 }, (_, h) => html`<i class="strings-hour" style=${{ left: pct(h / hours) }}></i>`)}
        ${holds.map(h => html`<div class="strings-hold" style=${{ left: pct(across(h.from)), width: pct(across(h.to ?? end) - across(h.from)) }}><span>${t('Play suspended')}</span></div>`)}
        ${names.map(l => html`<span class="strings-name" style=${{ left: pct(Math.max(l.x, 0.01)), top: `${-20 - l.row * 15}px` }}>${nameOf(l.id)}</span>`)}
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
          ${[...lines].sort((a, b) => rank(a) - rank(b)).map(l => {
            const { seen, guess } = strokes(l, place);
            return html`<g key=${l.id} class=${cx('strings-line', red.has(l.id) && 'red', l.id === active && 'on')}><path d=${seen} /><path class="guess" d=${guess} /></g>`;
          })}
        </svg>
        ${shown && html`<${Tip} at=${spot(low ? 0.65 : 0.35)} low=${low} above=${!low} ...${tell(shown.id)} />`}
      </div>
      <div class="strings-times" aria-hidden="true">${Array.from({ length: hours + 1 }, (_, h) => html`<span style=${{ left: pct(h / hours) }}>${clock(from + h * 60 * MINUTE, course.tz)}</span>`)}</div>
    </div>`;
}

/**
 * The same number for every round as a row of dots on one scale, with a mark at the goal.
 * @param {{values: number[], range: [number, number], label: string}} p
 */
export const Dots = ({ values, range: [low, high], label }) => {
  const x = (/** @type {number} */ v) => (clamp(v, low, high) - low) / (high - low);
  return html`<span class="chart-dots" role="img" aria-label=${label} title=${label}>
    <i class="zero" style=${{ left: pct(x(0)) }}></i>${values.map(v => html`<i style=${{ left: pct(x(v)) }}></i>`)}</span>`;
};

/** "4:20" for an axis. @param {number} min */
export const hoursText = min => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`;
