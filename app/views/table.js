// The pace table: a scorecard for time. One row per group, one column per hole,
// minutes where the strokes would be. Amber and red minutes were lost through
// slow play, blue ones by waiting for the group in front.
// @ts-check
import { clock, t } from '../lang.js';
import { Chip, Icon, cx, html } from '../ui.js';
import { cartText, nameOf, party, signed, stateOf, trustText } from '../words.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {{key: number, hole: number}} Column */

/**
 * Columns are the holes of the course. When somebody plays the same holes
 * twice, columns are the holes in the order they are played.
 * @param {Course} course @param {GroupView[]} groups
 */
export function tableColumns(course, groups) {
  const twice = groups.filter(v => new Set(v.path).size < v.path.length).sort((a, b) => b.path.length - a.path.length)[0];
  /** @type {Column[]} */
  const columns = twice ? twice.path.map((hole, key) => ({ key, hole })) : course.holes.map((_, hole) => ({ key: hole, hole }));
  return { columns, keyOf: (/** @type {GroupView} */ v, /** @type {number} */ i) => (twice ? i : v.path[i]) };
}

/** @param {import('../../core/types.d.ts').HoleTime} h */
const lossOf = h => (h.over < 3 ? '' : h.held >= h.over / 2 ? 'wait' : h.over >= 7 ? 'own2' : 'own1');

/** @param {{board: Board, course: Course, groups: GroupView[], onPick: (id: string) => void, names?: boolean}} p */
export function PaceTable({ board, course, groups, onPick, names = true }) {
  const { columns, keyOf } = tableColumns(course, board.groups);
  const calls = new Set(board.calls.filter(c => c.kind === 'slow' && c.stage !== 'snoozed').map(c => c.hole));
  return html`
    <div class="scroll-x" tabindex="0" role="region" aria-label=${t('Pace table')}>
    <table class="pace">
      <thead><tr>
        <th class="tee" scope="col">${t('Tee|time')}</th><th class="who" scope="col">${t('Group')}</th><th class="carts" scope="col">${t('Carts')}</th><th class="state" scope="col">${t('Status')}</th>
        ${columns.map((c, k) => html`<th scope="col" class=${cx('h', k > 0 && k % 9 === 0 && 'turn', calls.has(c.hole) && 'hot')} title=${t('Hole {hole}, par {par}, goal {m} minutes', { hole: course.holes[c.hole].label, par: course.holes[c.hole].par, m: Math.round(course.holes[c.hole].mins) })}>
          <b>${course.holes[c.hole].label}</b><i>${Math.round(course.holes[c.hole].mins)}</i></th>`)}
        <th scope="col" class="num">${t('Over')}</th><th scope="col" class="num end">${t('Finish|time')}</th>
      </tr></thead>
      <tbody>${groups.map(v => html`<${Row} key=${v.id} ...${{ v, board, columns, keyOf, course, onPick, names }} />`)}</tbody>
    </table></div>`;
}

/** @param {{v: GroupView, board: Board, columns: Column[], keyOf: (v: GroupView, i: number) => number, course: Course, onPick: (id: string) => void, names: boolean}} p */
function Row({ v, board, columns, keyOf, course, onPick, names }) {
  /** @type {Map<number, number>} */
  const stepAt = new Map();
  v.path.forEach((_, i) => stepAt.set(keyOf(v, i), i));
  const here = v.hole === null ? -1 : Math.floor(v.pos);
  const openTo = v.state === 'slow' || v.state === 'watch' ? here + v.open.length : -1;
  const { tone, text } = stateOf(v, board);
  const cells = columns.map((c, k) => {
    const i = stepAt.get(c.key), turn = k > 0 && k % 9 === 0 && 'turn';
    if (i === undefined) return html`<td class=${cx('h', 'none', turn)}></td>`;
    if (i === here) return html`<td class=${cx('h', turn)} title=${t('On this hole for {m} minutes. {trust}', { m: Math.round(v.onHole), trust: trustText(v) })}><span class=${cx('here', tone, v.trust === 'guess' && 'guess')}>${Math.round(v.onHole)}</span></td>`;
    const h = v.times[i];
    if (!h) return html`<td class=${cx('h', turn, i > here && i <= openTo && 'open')}></td>`;
    const title = t('Hole {hole}: {mins} minutes, {over} against the goal', { hole: course.holes[c.hole].label, mins: Math.round(h.mins), over: signed(h.over) })
      + (h.held >= 2 ? t(', {held} of it waiting', { held: Math.round(h.held) }) : '') + (h.known ? '' : t(', estimated'));
    return html`<td class=${cx('h', turn)} title=${title}><span class=${cx('m', lossOf(h), !h.known && 'est')}>${Math.round(h.mins)}</span></td>`;
  });
  return html`
    <tr class=${v.state} onClick=${() => onPick(v.id)}>
      <td class="tee">${clock(v.group.tee, course.tz)}</td>
      <th class="who" scope="row"><button type="button" class="link" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); onPick(v.id); }} title=${party(v)}>
        <span>${names ? nameOf(v) : t('{n} players', { n: v.group.size })}</span>${names && html`<small>${v.group.size}</small>`}</button></th>
      <td class="carts" title=${cartText(v)}>${v.group.carts || html`<${Icon} name="walk" size=${15} />`}</td>
      <td class="state"><${Chip} tone=${tone}>${text}<//></td>
      ${cells}
      <td class="num diff">${v.state === 'booked' || v.state === 'noshow' ? '' : signed(v.over)}</td>
      <td class="num end">${v.state === 'noshow' ? '' : clock(v.finishAt, course.tz)}</td>
    </tr>`;
}

export const TableKey = () => html`
  <ul class="pace-key" aria-label=${t('What the colours mean')}>
    <li><span class="m own1">16</span>${t('Slow play, 3 minutes or more')}</li>
    <li><span class="m own2">22</span>${t('7 or more')}</li>
    <li><span class="m wait">19</span>${t('Waited for the group in front')}</li>
    <li><span class="here ok">4</span>${t('On this hole now, minutes so far')}</li>
    <li><span class="here ok guess">4</span>${t('Estimated position')}</li>
    <li><span class="open-key"></span>${t('Open hole in front of them')}</li>
  </ul>`;
