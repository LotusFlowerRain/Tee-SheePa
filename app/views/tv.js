// The board on a television. #/tv is for guests: the map, the next tee times and
// how long a round takes, without names and without saying who is slow.
// #/tv/staff is the whole board in large letters, for a screen behind the desk.
// @ts-check
import { isMapped } from '../../core/course.js';
import { useAerial } from '../aerial.js';
import { clock, n, said, t } from '../lang.js';
import { Chip, cx, html, useEffect, useMedia, useRef, useState } from '../ui.js';
import { nameOf, span, stateOf } from '../words.js';
import { CourseMap } from './map.js';
import { PaceTable } from './table.js';

/** Minutes a group may be over the goal before guests are told that it takes longer today. */
const NOTICEABLE = 10;

/** @param {import('./live.js').ViewProps} p */
export function TvView({ board, course, store, sub, app }) {
  const staff = sub === 'staff', mapped = isMapped(course);
  const [photo] = useAerial(course);
  useAwake(() => app.go('live'));
  const out = board.groups.filter(v => v.hole !== null);
  const next = board.groups.filter(v => v.state === 'booked' || v.state === 'late').slice(0, staff ? 5 : 7);
  const full = out.filter(v => v.path.length === course.routes[0].holes.length);
  const round = full.reduce((s, v) => s + (v.finishAt - v.startAt) / 60000, 0) / (full.length || 1);
  const pace = staff && full.length ? t('A round takes about {time} right now', { time: span(round) }) : '';
  const started = board.groups.some(v => v.group.startedAt !== null);
  const wide = useMedia('(min-width: 1600px)');
  return html`
    <div class=${cx('tv', staff && 'staff', !mapped && 'no-map')}>
      <header>${course.brand?.logo && html`<img src=${course.brand.logo} alt="" />`}<h1>${course.name}</h1>
        <p>${board.hold ? html`<strong class="stop">${board.hold.reason ? t('{name}: {value}', { name: t('Play is stopped'), value: said(board.hold.reason) }) : t('Play is stopped')}</strong>` : pace}</p>
        <time>${clock(board.now, course.tz, true)}</time><button class="btn small quiet" type="button" onClick=${() => app.go('live')}>${t('Close')}</button></header>
      ${mapped && html`<section class="tv-map"><${CourseMap} board=${board} course=${course} live=${store.live} phones=${staff ? store.phones : []} onPick=${() => {}} photo=${photo} names=${staff} plain=${!staff} big=${wide ? (staff ? 1.35 : 1.7) : 1} /></section>`}
      <section class="tv-next">
        ${!staff && html`<dl class="tv-today">${full.length > 0 && html`<div><dt>${t('A round today')}</dt><dd>${span(Math.round(round / 5) * 5)}</dd>${round - course.goal.cart > NOTICEABLE && html`<p>${t('A little longer than usual')}</p>`}</div>`}
          ${next.length > 0 && (board.teeLate >= 3 || started) && html`<div class="less"><dt>${t('First tee')}</dt><dd>${board.teeLate >= 3 ? t('{m} min late', { m: Math.round(board.teeLate) }) : t('On time')}</dd></div>`}</dl>`}
        <h2>${t('Next on the tee')}</h2>
        ${next.length ? html`<ul>${next.map(v => html`<li key=${v.id}><time>${clock(v.group.tee, course.tz, !staff)}</time><span>${staff ? nameOf(v) : n(v.group.size, '1 player', '{n} players')}</span>${staff && v.state === 'late' && html`<${Chip} tone="warn">${stateOf(v, board).text}<//>`}</li>`)}</ul>` : html`<p>${t('Nobody else is booked today.')}</p>`}
      </section>
      ${staff && html`<${StaffTable} board=${board} course=${course} out=${out} />`}
    </div>`;
}

/** Height of the line below the table, for the groups that do not fit. */
const LAST_LINE = 44;

/** Those who need somebody first, and as many whole rows as fit. @param {{board: import('../../core/types.d.ts').Board, course: import('../../core/types.d.ts').Course, out: import('../../core/types.d.ts').GroupView[]}} p */
function StaffTable({ board, course, out }) {
  const box = useRef(/** @type {HTMLElement|null} */ (null));
  const [rows, setRows] = useState(99);
  useEffect(() => {
    const el = /** @type {HTMLElement} */ (box.current);
    const measure = () => {
      const [head, row] = ['thead', 'tbody tr'].map(s => /** @type {HTMLElement|null} */ (el.querySelector(s)));
      // Not getBoundingClientRect(): it counts the enlargement on a 4K screen, and clientHeight does not.
      if (row && head) setRows(Math.max(1, Math.floor((el.clientHeight - head.offsetHeight - LAST_LINE) / row.offsetHeight)));
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [out.length > 0]);
  const rank = /** @type {Record<string, number>} */ ({ slow: 0, watch: 1, held: 2 });
  const list = [...out].sort((a, b) => (rank[a.state] ?? 3) - (rank[b.state] ?? 3) || a.group.tee - b.group.tee), rest = list.slice(rows);
  return html`<section ref=${box} class="tv-table"><${PaceTable} board=${board} course=${course} groups=${list.slice(0, rows)} onPick=${() => {}} />
    ${rest.length > 0 && html`<p>${rest.every(v => v.state === 'ok') ? n(rest.length, '1 more group, on pace', '{n} more groups, all on pace') : n(rest.length, '1 more group', '{n} more groups')}</p>`}</section>`;
}

/** The screen must not go to sleep. Escape leaves. @param {() => void} leave */
function useAwake(leave) {
  useEffect(() => {
    /** @type {any} */
    let lock = null;
    const ask = async () => { try { lock = document.hidden ? null : await /** @type {any} */ (navigator).wakeLock?.request('screen'); } catch { /* the television decides itself */ } };
    const key = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') leave(); };
    void ask();
    document.addEventListener('visibilitychange', ask);
    addEventListener('keydown', key);
    return () => { document.removeEventListener('visibilitychange', ask); removeEventListener('keydown', key); void lock?.release(); };
  }, []);
}
