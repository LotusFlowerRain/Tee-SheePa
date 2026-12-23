// Bookings by name, over many days: who loses time through their own play again
// and again, and who only ever waits. It shows minutes and leaves the judgement
// to people: no scores, no labels, and waiting is never held against anybody.
// @ts-check
import { foldDay, inOrder } from '../../core/day.js';
import { players, sameName } from '../../core/history.js';
import { dayReport } from '../../core/report.js';
import { addDays, atTime } from '../../core/time.js';
import { clock, flow, n, t } from '../lang.js';
import { Dialog, Icon, cx, html, useMemo, useState } from '../ui.js';
import { signed, span } from '../words.js';
import { Dots, SHORT, dayText } from './charts.js';
import { PrintHead, ReadError, useDays, useLogs } from './reports.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/history.js').PlayerRow} PlayerRow */
/** @typedef {import('../../core/history.js').DayLog} DayLog */
/** @typedef {import('./live.js').ViewProps} ViewProps */
/** @typedef {'name'|'rounds'|'own'|'held'|'visits'|'last'} Column */

const ENOUGH = 3, PAGE = 100;
const minutes = (/** @type {number} */ m) => t('{m} min', { m: signed(m) });

/** @param {Course} course */
const erased = course => (course.keepNamesDays ? n(course.keepNamesDays, 'Booking names are erased after 1 day.', 'Booking names are erased after {n} days.') : t('Booking names are erased overnight.'));

/** @param {ViewProps} p */
export function PlayersView({ store, course }) {
  const { days, failed, retry } = useDays(store);
  const { logs, done, failed: unread, retry: again } = useLogs(store, days ?? []);
  const all = useMemo(() => (done ? players(course, logs, store.now()) : []), [done, logs, course]);
  const [open, setOpen] = useState(/** @type {PlayerRow|null} */ (null));
  const close = () => setOpen(null);
  const list = useMemo(() => html`<${List} all=${all} course=${course} onOpen=${setOpen} />`, [all, course]);
  if (failed || unread) return html`<${ReadError} onRetry=${failed ? retry : again} />`;
  return html`
    <${PrintHead} course=${course} title=${t('Players')} />
    <p class="players-lead">${t('How bookings played over the last weeks. A row is the name on a booking, not a person. Waiting behind other groups is shown, but it is not counted against anybody.')}</p>
    ${!done || !days ? html`<div class="panel players-wait" aria-busy="true"><p class="muted" role="status">${days ? t('Reading {done} of {all} days.', { done: logs.length, all: days.length }) : t('Reading the records.')}</p></div>`
      : all.length ? list : html`<div class="panel"><${NoNames} course=${course} days=${days.length} /></div>`}
    ${open && html`<${Rounds} row=${open} logs=${logs} course=${course} now=${store.now()} onClose=${close} />`}`;
}

/** @param {{course: Course, days: number}} p */
const NoNames = ({ course, days }) => (days
  ? html`<div class="empty"><h2>${t('No names to show')}</h2><p>${course.keepNamesDays < 14
    ? flow([erased(course), t('Rounds cannot be put together over time without them. You can keep names longer in the settings.')])
    : t('A name shows up here after a round with a known finish. Write the name on the booking, and mark the group as finished when they come in.')}</p>
    ${course.keepNamesDays < 14 ? html`<a class="btn" href="#/settings/privacy">${t('Open the privacy settings')}</a>` : html`<a class="btn" href="#/sheet">${t('Open the tee sheet')}</a>`}</div>`
  : html`<div class="empty"><h2>${t('No rounds yet')}</h2><p>${t('Names show up here once groups have played. Add today’s bookings to the tee sheet to begin.')}</p><a class="btn main" href="#/sheet">${t('Open the tee sheet')}</a></div>`);

/** @param {{all: PlayerRow[], course: Course, onOpen: (r: PlayerRow) => void}} p */
function List({ all, course, onOpen }) {
  const often = all.filter(r => r.rounds >= ENOUGH).length;
  const [search, setSearch] = useState('');
  const [regular, setRegular] = useState(often > 0);
  const [sort, setSort] = useState({ by: /** @type {Column} */ ('own'), down: true });
  const [most, setMost] = useState(PAGE);
  const rows = useMemo(() => {
    const wanted = sameName(search);
    return all.filter(r => (!regular || r.rounds >= ENOUGH) && sameName(r.name).includes(wanted)).sort((a, b) => {
      const [x, y] = [a[sort.by], b[sort.by]];
      const way = typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
      return (sort.down ? -way : way) || a.name.localeCompare(b.name);
    });
  }, [all, search, regular, sort]);
  // One scale for every row.
  const range = useMemo(() => {
    const values = all.flatMap(r => r.values);
    return /** @type {[number, number]} */ ([Math.min(-10, ...values), Math.max(20, ...values)]);
  }, [all]);
  const zero = range[0] / (range[0] - range[1]);
  const head = (/** @type {Column} */ by, /** @type {any} */ text, /** @type {string} */ cls = '') => {
    const on = sort.by === by;
    return html`<th scope="col" class=${cls} aria-sort=${on ? (sort.down ? 'descending' : 'ascending') : 'none'}><button type="button" class="players-sort" onClick=${() => setSort({ by, down: on ? !sort.down : by !== 'name' })}>${text}
      <span class=${on ? (sort.down ? '' : 'up') : 'off'}><${Icon} name="down" size=${13} /></span></button></th>`;
  };
  const everybody = () => { setSearch(''); setRegular(false); };
  return html`
    <div class="toolbar players-tools">
      <div class="players-search"><${Icon} name="search" size=${16} /><input type="search" value=${search} placeholder=${t('Search a name')} aria-label=${t('Search a name')} onInput=${(/** @type {any} */ e) => { setSearch(e.target.value); setMost(PAGE); }} /></div>
      <label class="check"><input type="checkbox" checked=${regular} onChange=${(/** @type {any} */ e) => setRegular(e.target.checked)} /><span>${t('At least {n} rounds', { n: ENOUGH })}</span></label>
      <div class="end"><span class="muted small" role="status">${t('{a} of {b} names', { a: rows.length, b: all.length })}</span></div>
    </div>
    ${course.keepNamesDays < 14 && !often && html`<p class="note players-note">${flow([erased(course), t('This list does not go back further.')])} <a href="#/settings/privacy">${t('Change how long names are kept')}</a></p>`}
    <section class="panel" aria-label=${t('Bookings by name')}>
      ${rows.length ? html`
        <table class="table players"><thead><tr>${head('name', t('Name'))}${head('rounds', t('Rounds'), 'num')}${head('own', html`<span class="long">${t('Slow play per round')}</span><span class="short" aria-hidden="true">${t('Slow play')}</span>`, 'num')}
          <th scope="col" class="players-each"><div>${t('Each round')}${zero > 0.36 && html`<span style=${{ left: `${zero * 100}%` }}>${t('Goal')}</span>`}</div></th>${head('held', t('Waiting per round'), 'num wide')}${head('visits', t('Visits'), 'num wide')}${head('last', t('Last round'), 'num wide')}</tr></thead>
        <tbody>${rows.slice(0, most).map(r => html`<tr key=${r.name} class="players-row" onClick=${() => onOpen(r)}>
          <th scope="row"><button type="button" class="link" onClick=${(/** @type {Event} */ e) => { e.stopPropagation(); onOpen(r); }}>${r.name}</button></th><td class="num">${r.rounds}</td><td class=${cx('num', Math.round(r.own) > 0 ? 'strong' : 'muted')}>${minutes(r.own)}</td>
          <td class="players-each"><${Dots} values=${r.values} range=${range} label=${t('Slow play in each round, oldest first: {list} min', { list: r.values.map(signed).join(', ') })} /></td>
          <td class="num wide">${t('{m} min', { m: Math.round(r.held) })}</td><td class=${cx('num wide', !r.visits && 'muted')}>${r.visits}</td><td class="num wide">${dayText(r.last, SHORT)}</td></tr>`)}</tbody></table>
        ${rows.length > most && html`<p class="panel-body"><button class="btn" type="button" onClick=${() => setMost(most + PAGE)}>${t('Show more names')}</button></p>`}
        <p class="panel-body muted small players-how">${t('Slow play is time lost with room in front of the group. Below 0 means quicker than the goal. Each dot is one round, and the line marks the goal. Rounds without a known finish are left out, and so are rounds where nobody had seen the group in front.')}</p>`
        : html`<div class="empty"><h2>${search ? t('No name matches “{name}”', { name: search }) : t('Nobody has played {n} rounds yet', { n: ENOUGH })}</h2>
          <button class="btn" type="button" onClick=${everybody}>${t('Show all names')}</button></div>`}
    </section>`;
}

/** Every round of a booking name, newest first. @param {string} name @param {DayLog[]} logs @param {Course} course @param {number} now */
function roundsOf(name, logs, course, now) {
  const wanted = sameName(name);
  return logs.flatMap(({ day, events }) => {
    const folded = foldDay(inOrder(events));
    if (!Object.values(folded.groups).some(g => sameName(g.name) === wanted)) return [];
    return dayReport(course, folded, Math.min(now, atTime(addDays(day, 1), 0, course.tz))).rounds.groups.filter(r => sameName(folded.groups[r.id].name) === wanted)
      .map(r => ({ day, r, visits: folded.groups[r.id].calls.filter(c => c.kind === 'visit' && c.outcome !== 'missed').length }));
  }).sort((a, b) => b.r.tee - a.r.tee);
}

/** @param {{row: PlayerRow, logs: DayLog[], course: Course, now: number, onClose: () => void}} p */
function Rounds({ row, logs, course, now, onClose }) {
  const rounds = useMemo(() => roundsOf(row.name, logs, course, now), [row, logs, course]);
  const left = rounds.filter(x => !x.r.counted || x.r.doubt).length;
  return html`
    <${Dialog} side title=${row.name} onClose=${onClose}>
      <p class="lead">${flow([row.own >= 1 ? n(row.rounds, '{m} min lost through slow play in 1 round.', '{m} min lost through slow play per round, over {n} rounds.', { m: Math.round(row.own) })
        : n(row.rounds, 'No time lost through slow play in 1 round.', 'On average no time lost through slow play, over {n} rounds.'), t('They waited {m} min per round behind other groups.', { m: Math.round(row.held) })])}</p>
      <table class="table reports-tight players-rounds"><thead><tr><th scope="col">${t('Day')}</th><th scope="col" class="num">${t('Round|time')}</th><th scope="col" class="num">${t('Slow play')}</th><th scope="col" class="num">${t('Waiting|minutes')}</th><th scope="col" class="num">${t('Visits')}</th></tr></thead>
        <tbody>${rounds.map(({ day, r, visits }) => html`<tr key=${day + r.id}><th scope="row"><a href=${`#/reports/${day}`}>${dayText(day, SHORT)}</a> <small>${clock(r.tee, course.tz)}</small></th>
          <td class="num">${r.minutes === null ? html`<span class="muted">${r.state === 'left' ? t('Left early') : t('Still out')}</span>` : span(r.minutes)}</td>
          <td class="num strong">${!r.counted || r.doubt ? html`<span class="muted">${t('Left out')}</span>` : minutes(r.own)}</td><td class="num">${t('{m} min', { m: Math.round(r.held) })}</td><td class=${cx('num', !visits && 'muted')}>${visits}</td></tr>`)}</tbody></table>
      ${left > 0 && html`<p class="muted small">${n(left, '1 round is left out of the average: its finish is not known, or nobody had seen the group in front.', '{n} rounds are left out of the average: the finish is not known, or nobody had seen the group in front.')}</p>`}
      <p class="muted small">${t('Open a day to see the groups around them.')}</p>
    <//>`;
}
