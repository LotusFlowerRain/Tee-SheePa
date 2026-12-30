// The one place to go, on the whole screen of a phone: the number of the hole, the
// hole itself with the group on it, and one button that stays under the thumb.
// The live board and the marshal's screen share it. A desk has the list of live.js.
// @ts-check
import { distance, planAround, pointAlong, toLine } from '../../core/geo.js';
import { n, t } from '../lang.js';
import { Icon, cx, html, useEffect, useRef, useState } from '../ui.js';
import { callTitle, nameOf, party } from '../words.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Call} Call */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('../../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('../../core/geo.js').XY} XY */

/**
 * The call on top, and the others. Nothing takes its place by itself while it is being dealt with, or the
 * next tap would send somebody to another group. Only a new call does, or a tap on one of the others.
 * @param {Call[]} calls @returns {{top: Call|undefined, others: Call[], bring: (group: string) => void}}
 */
export function useTop(calls) {
  const [chosen, bring] = useState(/** @type {string|null} */ (null));
  const fresh = calls.filter(c => c.stage === 'new').map(c => c.group), before = useRef(fresh);
  useEffect(() => {
    if (fresh.some(id => !before.current.includes(id)) && chosen !== null && !fresh.includes(chosen)) bring(null);
    before.current = fresh;
  }, [fresh.join()]);
  const top = calls.find(c => c.group === chosen) ?? calls.find(c => c.stage === 'new') ?? calls[0];
  return { top, others: calls.filter(c => c !== top), bring };
}

/** Where a group stands now. Null when the hole is not on the map. @param {GroupView} v @param {Course} course @param {Record<string, import('../../core/types.d.ts').LiveFix>} live @returns {LonLat|null} */
function placeOf(v, course, live) {
  const line = v.hole === null ? undefined : course.holes[v.hole].line;
  const seen = v.trust === 'live' ? live[v.id]?.point : undefined;
  if (seen) return seen;
  if (!line || line.length < 2) return null;
  const plan = planAround(line[0]);
  return plan.lonLat(pointAlong(line.map(plan.xy), v.pos % 1).point);
}

/** How far it is from the middle of a hole to a group, as the crow flies, to the next 50. @param {GroupView} v @param {Course} course @param {Record<string, import('../../core/types.d.ts').LiveFix>} live @param {number} hole where the marshal is */
export function wayTo(v, course, live, hole) {
  if (v.hole === hole) return t('You are on this hole.');
  const line = course.holes[hole].line, to = placeOf(v, course, live), yards = course.units === 'yd';
  if (!line || line.length < 2 || !to) return '';
  const plan = planAround(line[0]), from = plan.lonLat(pointAlong(line.map(plan.xy), 0.5).point), far = distance(from, to) / (yards ? 0.9144 : 1);
  return t(yards ? 'About {far} yards from hole {hole}' : 'About {far} meters from hole {hole}', { far: Math.max(1, Math.round(far / 50)) * 50, hole: course.holes[hole].label });
}

/** Metres between a shape and the line of play, up to which it belongs to the hole. */
const NEAR = 42;
/** The hole from above, tee below and green on top, with the group on it. @param {{v: GroupView, course: Course, live: Record<string, import('../../core/types.d.ts').LiveFix>}} p */
export function HoleSketch({ v, course, live }) {
  const line = v.hole === null ? undefined : course.holes[v.hole].line, at = placeOf(v, course, live);
  if (!line || line.length < 2 || !at) return null;
  const plan = planAround(line[0]), [ex, ey] = plan.xy(line[line.length - 1]), turn = Math.PI / 2 - Math.atan2(ey, ex), cos = Math.cos(turn), sin = Math.sin(turn);
  /** @param {LonLat} p @returns {XY} */
  const lay = p => { const [x, y] = plan.xy(p); return [x * cos - y * sin, -(x * sin + y * cos)]; };
  const spine = line.map(lay), long = Math.hypot(ex, ey), dot = lay(at);
  const shapes = (course.map?.features ?? []).filter(f => ['fairway', 'green', 'tee', 'bunker'].includes(f.kind)).map(f => ({ kind: f.kind, points: f.points.map(lay) }))
    .filter(({ points }) => toLine(spine, [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length]).d < NEAR);
  const all = [...spine, dot, ...shapes.flatMap(s => s.points)], xs = all.map(p => p[0]), ys = all.map(p => p[1]), edge = long * 0.05;
  const x = Math.min(...xs) - edge, y = Math.min(...ys) - edge, w = Math.max(...xs) - x + edge, h = Math.max(...ys) - y + edge;
  const path = (/** @type {XY[]} */ l) => `M${l.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`;
  return html`<svg class="hole-sketch" viewBox=${`${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`} aria-hidden="true">
    ${shapes.map(s => html`<path class=${s.kind} d=${`${path(s.points)}Z`} />`)}<path class="line" d=${path(spine)} />
    <circle class="ring" cx=${dot[0]} cy=${dot[1]} r=${long * 0.055} /><circle class="spot-now" cx=${dot[0]} cy=${dot[1]} r=${long * 0.03} /></svg>`;
}

/**
 * @param {{call: Call, board: Board, course: Course, live: Record<string, import('../../core/types.d.ts').LiveFix>, title: any, far?: string, onPick: (id: string) => void,
 *   onHole?: (hole: number) => void, doing?: {current: any}, children?: any, actions?: any}} p  title: the group, or what it does. far: from the marshal. actions: the main button, then the quiet ones. doing: the box around them
 */
export function Hero({ call, board, course, live, title, far, onPick, onHole, doing, children, actions }) {
  const v = board.byId[call.group], label = course.holes[call.hole].label;
  const number = html`<small>${t('Hole')}</small><b class=${cx(label.length > 2 && 'long')}>${label}</b>`;
  return html`<article class=${cx('call', 'hero', call.kind === 'slow' ? 'bad' : 'warn', call.stage)}>
    <div class="hero-place">
      ${onHole ? html`<button type="button" class="hero-hole" onClick=${() => onHole(call.hole)} aria-label=${t('Go to hole {hole}', { hole: label })}>${number}</button>` : html`<p class="hero-hole">${number}</p>`}
      <${HoleSketch} v=${v} course=${course} live=${live} />
      <div class="hero-who"><h3><button type="button" class="link" onClick=${() => onPick(v.id)}>${title}</button></h3><p>${party(v)}</p>${far && html`<p class="hero-far"><${Icon} name="marshal" size=${20} />${far}</p>`}</div>
    </div>
    <div class="hero-say">${children}</div>
    ${actions && html`<div class="hero-do" ref=${doing}>${actions}</div>`}
  </article>`;
}

/** The other calls, one line each. A tap puts one on top. @param {{calls: Call[], board: Board, course: Course, bring: (group: string) => void}} p */
export const OtherCalls = ({ calls, board, course, bring }) => calls.length ? html`<ul class="hero-others">${calls.map(c => html`<li key=${c.group}>
  <button type="button" onClick=${() => { bring(c.group); scrollTo({ top: 0, behavior: 'smooth' }); }}><span class=${cx('spot', c.kind === 'slow' ? 'bad' : 'warn', c.stage !== 'new' && 'soft')}>${course.holes[c.hole].label}</span>
    <span class="grow"><b>${callTitle(c, board)}</b><small>${c.stage === 'sent' ? t('Marshal dispatched to group') : c.stage === 'visited' ? t('Contacted') : party(board.byId[c.group])}</small></span><${Icon} name="right" size=${16} /></button></li>`)}</ul>` : null;

/** Nobody has to go anywhere, or nobody may play. @param {{tone?: 'warn'|'', big?: any, title: string, text?: any, actions?: any}} p */
export const CalmHero = ({ tone = '', big, title, text, actions }) => html`<div class=${cx('call', 'hero', 'calm', tone)}>
  <div class="hero-place">${big}<div class="hero-who"><h3>${title}</h3>${text && html`<p>${text}</p>`}</div></div>
  ${actions && html`<div class="hero-do">${actions}</div>`}</div>`;

/** Who comes closest to a visit, for a moment in which nobody needs one. @param {Board} board @param {Course} course */
export function calmFact(board, course) {
  const out = board.groups.filter(v => v.hole !== null), next = out.filter(v => v.state === 'watch' || v.state === 'slow').sort((a, b) => b.own - a.own)[0];
  if (next) return t('Watch {name}: {m} min over time par on hole {hole}.', { name: nameOf(next), m: Math.round(Math.max(next.own, next.over)), hole: course.holes[/** @type {number} */ (next.hole)].label });
  return out.length ? n(out.length, '1 group on the course, none causing a delay.', '{n} groups on the course, none causing a delay.') : t('No groups on the course yet.');
}
