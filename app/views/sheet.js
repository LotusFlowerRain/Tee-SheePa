// The tee sheet of a day: who starts when, who is out, and what happens next at
// the first tee. For the starter and the person at the desk.
// @ts-check
import { minsPerHole } from '../../core/course.js';
import { foldDay } from '../../core/day.js';
import { dayReport } from '../../core/report.js';
import { MINUTE } from '../../core/time.js';
import { clock, listed, longDate, n, t } from '../lang.js';
import { Chip, Choice, Icon, Menu, cx, html, useEffect, useMemo, useNextFocus, useRef, useState } from '../ui.js';
import { nameOf, party, roundTime, span, startNotNoted, stateOf } from '../words.js';
import { BookingDialog } from './booking.js';
import { ImportDialog } from './import.js';
import { trackerState } from './trackers.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('./live.js').ViewProps} ViewProps */
/** @typedef {'all'|'next'|'out'|'done'} Filter */
/** @typedef {{edit: string, more: boolean}|'import'|'times'|null} Open  the dialog on top of the sheet */

/** Minutes after the tee time in which a start nobody noted can still be noted as "just now". */
const JUST_OFF = 30;
/** Minutes before the tee time from which the button to start a group stands out. */
const SOON = 15;

/** @param {ViewProps} p */
export function SheetView(p) {
  const { store, board, course, onAdd, readOnly, sub } = p;
  const [filter, setFilter] = useState(/** @type {Filter} */ ('all'));
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(/** @type {Open} */ (sub === 'import' ? 'import' : null));
  const canEdit = !readOnly && store.role !== 'marshal';

  const all = useMemo(() => inOrder(board.groups, course), [board]);
  const found = search.trim() ? all.filter(v => matches(v, search, course)) : all;
  const sets = {
    all: found, next: found.filter(isBefore), out: found.filter(v => v.hole !== null),
    done: found.filter(v => v.state === 'finished' || v.state === 'left'),
  };
  const names = { all: t('All'), next: t('To come'), out: t('On the course'), done: t('Finished|groups') };
  const dialogs = html`
    ${(open === 'import' || open === 'times') && html`<${ImportDialog} ...${p} times=${open === 'times'} onClose=${() => setOpen(null)} />`}
    ${open && typeof open === 'object' && html`<${BookingDialog} ...${p} id=${open.edit} more=${open.more} onClose=${() => setOpen(null)} />`}`;

  if (!all.length) {
    return html`<div class="empty sheet-empty"><h2>${t('No groups on this day yet')}</h2>
      ${canEdit ? html`<p>${t('Paste the tee sheet from your booking system, or make the tee times here.')}</p>
        <div class="row"><button class="btn main" type="button" onClick=${() => setOpen('import')}><${Icon} name="upload" size=${16} />${t('Import a tee sheet')}</button>
          <button class="btn" type="button" onClick=${() => setOpen('times')}>${t('Make tee times')}</button><button class="btn" type="button" onClick=${onAdd}>${t('Add a group')}</button></div>`
        : html`<p>${t('The pro shop has not added any groups.')}</p>`}</div>${dialogs}`;
  }
  return html`
    <${SheetStats} ...${p} all=${all} />
    <div class="toolbar sheet-tools">
      <div class="sheet-search"><${Icon} name="search" size=${16} /><input type="search" value=${search} onInput=${(/** @type {any} */ e) => setSearch(e.target.value)} placeholder=${t('Name or cart')} aria-label=${t('Search by name or cart')} autocomplete="off" /></div>
      <${Choice} label=${t('Show')} value=${filter} onChange=${setFilter} options=${/** @type {Filter[]} */ (['all', 'next', 'out', 'done']).map(f => [f, `${names[f]} ${sets[f].length}`])} />
      <div class="end">
        <button class="btn" type="button" onClick=${() => print()}><${Icon} name="print" size=${16} />${t('Print')}</button>
        ${canEdit && html`<button class="btn" type="button" onClick=${() => setOpen('import')}><${Icon} name="upload" size=${16} />${t('Import')}</button>
          <button class="btn main" type="button" onClick=${onAdd}><${Icon} name="plus" size=${16} />${t('Add a group')}</button>`}
      </div>
    </div>
    <${SheetTable} ...${p} rows=${sets[filter]} canEdit=${canEdit} onOpen=${setOpen} whole=${filter === 'all' && !search.trim()} onClear=${search.trim() ? () => { setSearch(''); setFilter('all'); } : undefined}
      nothing=${search.trim() ? t('No group here matches "{search}".', { search: search.trim() }) : filter === 'next' ? t('Everybody on the sheet has started.') : filter === 'out' ? t('The course is empty right now.') : t('Nobody has finished yet.')} />
    <${Paper} store=${store} board=${board} course=${course} all=${all} />
    ${dialogs}`;
}

/** The order of the tee times. In a shotgun start everybody has the same one, so the hole decides. @param {GroupView[]} groups @param {Course} course */
const inOrder = (groups, course) => {
  const first = course.routes[0].holes[0];
  const place = (/** @type {GroupView} */ v) => (v.path[0] - first + course.holes.length) % course.holes.length;
  return [...groups].sort((a, b) => a.group.tee - b.group.tee || place(a) - place(b) || (a.id < b.id ? -1 : 1));
};

/** @param {GroupView} v */
const isBefore = v => v.state === 'booked' || v.state === 'late';

/** "14" is a cart, "8:30" a tee time, anything else a part of a name. @param {GroupView} v @param {string} search @param {Course} course */
function matches(v, search, course) {
  const s = search.trim().toLowerCase();
  if (/^\d{1,3}$/.test(s) && v.group.carts.split(/\D+/).includes(String(Number(s)))) return true;
  return nameOf(v).toLowerCase().includes(s) || (/^\d{1,2}:/.test(s) && clock(v.group.tee, course.tz).startsWith(s));
}

/** @param {ViewProps & {all: GroupView[]}} p */
function SheetStats({ store, board, course, all }) {
  // The same numbers as in the report of the day. Once a minute is enough.
  const starts = useMemo(() => dayReport(course, foldDay(store.events), board.now).starts, [course, store.day, store.events.length, Math.floor(board.now / MINUTE)]);
  const playing = all.filter(v => v.state !== 'noshow'), stayed = all.length - playing.length;
  const next = all.filter(isBefore);
  const players = playing.reduce((s, v) => s + v.group.size, 0);
  const minutes = (/** @type {number} */ m) => String(Math.round(m * 10) / 10);
  const late = starts.late === null ? 0 : Math.round(starts.late * 10) / 10;
  const time = (/** @type {number} */ ms) => clock(ms, course.tz);
  return html`
    <dl class="stats panel sheet-stats">
      <div><dt>${t('Groups')}</dt><dd>${playing.length}</dd><p>${listed([n(players, '1 player', '{n} players'), stayed > 0 && n(stayed, '1 no show', '{n} no shows')])}</p></div>
      <div><dt>${t('To come')}</dt><dd>${next.length}</dd><p>${next.length ? t('Next at {time}', { time: time(next[0].group.tee) }) : t('No more groups')}</p></div>
      <div><dt>${t('First and last tee time')}</dt><dd>${t('{from} to {to}', { from: time(all[0].group.tee), to: time(all[all.length - 1].group.tee) })}</dd><p>${t('{time} of starts', { time: span((all[all.length - 1].group.tee - all[0].group.tee) / MINUTE) })}</p></div>
      ${starts.real === null
        ? html`<div><dt>${t('Planned interval')}</dt><dd>${minutes(starts.planned)}<small>${t('min')}</small></dd><p>${t('The real one is not known yet')}</p></div>`
        : html`<div><dt>${t('Real interval')}</dt><dd>${minutes(starts.real)}<small>${t('min')}</small></dd><p>${t('Planned {m} min', { m: minutes(starts.planned) })}</p></div>`}
      <div><dt>${t('Average start')}</dt><dd>${starts.late === null ? t('Not known') : Math.abs(late) < 0.5 ? t('On time') : html`${Math.abs(late)}<small>${late > 0 ? t('min late') : t('min early')}</small>`}</dd>
        <p>${starts.recorded ? t('{p}% of {n} on time', { p: Math.round((starts.onTime ?? 0) * 100), n: starts.recorded }) : t('Tap Tee off at each start')}</p></div>
    </dl>`;
}

/** @param {ViewProps & {rows: GroupView[], canEdit: boolean, whole: boolean, nothing: string, onClear?: () => void, onOpen: (o: Open) => void}} p */
function SheetTable(p) {
  const { board, course, store, rows, readOnly, whole, nothing, onClear } = p;
  const scroller = useRef(/** @type {HTMLElement|null} */ (null));
  const line = useRef(/** @type {HTMLElement|null} */ (null));
  const first = course.routes[0].holes[0];
  const columns = {
    start: board.groups.some(v => v.path[0] !== first),
    tracker: store.trackers.length > 0,
    act: !readOnly,
  };
  // Between the groups that should be out and the ones to come. Without a line everything is on one side.
  const cut = store.isToday && whole ? rows.filter(v => v.group.tee <= board.now).length : 0;

  useEffect(() => {
    const box = scroller.current, now = line.current;
    if (!box || !now) return;
    if (box.scrollHeight > box.clientHeight + 4) {
      // A few of the groups that are out stay in view, and the first of them is never cut in half.
      let top = now;
      while (top.previousElementSibling && now.offsetTop - top.offsetTop < box.clientHeight * 0.3) top = /** @type {HTMLElement} */ (top.previousElementSibling);
      box.scrollTop = top.offsetTop - /** @type {HTMLElement} */ (box.querySelector('thead')).offsetHeight;
    }
    else if (now.getBoundingClientRect().top > innerHeight * 0.6) scrollTo(0, now.getBoundingClientRect().top + scrollY - innerHeight * 0.35);
  }, [store.day]);

  if (!rows.length && onClear) return html`<section class="panel"><div class="empty"><h2>${nothing}</h2><button class="btn" type="button" onClick=${onClear}>${t('Clear the search')}</button></div></section>`;
  if (!rows.length) return html`<section class="panel"><p class="muted panel-body">${nothing}</p></section>`;
  const width = 6 + Number(columns.start) + Number(columns.tracker) + Number(columns.act);
  const marker = html`<tr class="sheet-now" ref=${line} key="now"><td colspan=${width}><span>${t('Now, {time}', { time: clock(board.now, course.tz) })}</span></td></tr>`;
  return html`
    <section class="panel sheet-panel" aria-label=${t('Tee sheet')}>
      <div class="sheet-scroll" ref=${scroller} tabindex="0" role="region" aria-label=${t('Groups by tee time')}>
        <table class="sheet-table">
          <thead><tr>
            <th scope="col" class="time">${t('Time')}</th><th scope="col" class="who">${t('Group')}</th><th scope="col" class="num">${t('Players|narrow')}</th><th scope="col" class="carts">${t('Carts')}</th>
            ${columns.start && html`<th scope="col" class="num first">${t('First hole')}</th>`}<th scope="col" class="state">${t('Status')}</th><th scope="col" class="off">${t('Teed off')}</th>
            ${columns.tracker && html`<th scope="col" class="clip">${t('Tracker|narrow')}</th>`}${columns.act && html`<th scope="col" class="act"><span class="sr">${t('Actions')}</span></th>`}
          </tr></thead>
          <tbody>${rows.flatMap((v, k) => [k === cut && k > 0 && marker, html`<${SheetRow} key=${v.id} ...${p} v=${v} columns=${columns} />`])}${cut > 0 && cut === rows.length && marker}</tbody>
        </table>
      </div>
    </section>`;
}

/** @param {ViewProps & {v: GroupView, columns: {start: boolean, tracker: boolean, act: boolean}, canEdit: boolean, onOpen: (o: Open) => void}} p */
function SheetRow(p) {
  const { v, board, course, store, columns, onPick } = p;
  const { tone, text } = stateOf(v, board);
  const pick = (/** @type {Event} */ e) => { if (!/** @type {Element} */ (e.target).closest('button, a, .menu')) onPick(v.id); };
  const where = v.hole !== null ? t('hole {hole}', { hole: course.holes[v.hole].label }) : v.state === 'finished' ? t('in {time}', { time: roundTime(v) }) : '';
  const clip = v.group.tracker ? store.trackers.find(x => x.id === v.group.tracker) : null;
  const clipState = clip && trackerState(clip, board, store.isToday);
  return html`
    <tr class=${cx('sheet-row', v.state === 'noshow' && 'gone')} onClick=${pick}>
      <td class="time">${clock(v.group.tee, course.tz)}</td>
      <th scope="row" class="who"><button type="button" class="link" onClick=${() => onPick(v.id)}>${v.group.name || html`<span class="sheet-noname">${t('No name')}</span>`}</button>${v.path.length !== 18 && html`<small class="sheet-holes">${t('{n} holes', { n: v.path.length })}</small>`}${v.group.note && html`<small class="sheet-note" title=${v.group.note}>${v.group.note}</small>`}
        <small class="sheet-party">${listed([party(v), v.path.length < 18 && t('{n} holes', { n: v.path.length })])}</small></th>
      <td class="num wide">${v.group.size}</td>
      <td class="carts wide">${v.group.carts || html`<span class="muted">${v.group.mode === 'walk' ? t('Walking') : t('Riding')}</span>`}</td>
      ${columns.start && html`<td class="num first wide">${course.holes[v.path[0]].label}</td>`}
      <td class="state"><${Chip} tone=${tone}>${text}<//>${where && html`<small>${where}</small>`}</td>
      <td class="off wide"><${Start} v=${v} tz=${course.tz} /></td>
      ${columns.tracker && html`<td class="clip wide">${clip && clipState?.carrier === v ? html`${clip.label}${clipState.key === 'missing' && html`<small class="bad">${t('not returned')}</small>`}` : ''}</td>`}
      ${columns.act && html`<td class="act"><${Next} ...${p} /></td>`}
    </tr>`;
}

/** When they really started, and how that compares with the sheet. @param {{v: GroupView, tz: string}} p */
function Start({ v, tz }) {
  if (v.group.startedAt === null) return v.hole !== null || v.state === 'finished' ? html`<span class="muted">${t('Not noted')}</span>` : null;
  // The clock shows whole minutes, so the difference between two clock times is one as well.
  const late = Math.floor(v.group.startedAt / MINUTE) - Math.floor(v.group.tee / MINUTE);
  return html`${clock(v.group.startedAt, tz)}<small class=${cx(late >= 5 && 'warn')}>${late === 0 ? t('on time') : late > 0 ? t('{m} min late', { m: late }) : t('{m} min early', { m: -late })}</small>`;
}

/** The step that comes next as a button, everything else in the menu. @param {ViewProps & {v: GroupView, canEdit: boolean, onOpen: (o: Open) => void}} p */
function Next({ v, board, act, store, canEdit, onOpen }) {
  const { isToday } = store, out = v.hole !== null, before = isBefore(v), done = !out && !before;
  const wait = (v.group.tee - board.now) / MINUTE;
  // On a course that counts everybody as started, a group can be "out" although nobody has seen it leave.
  const unseen = v.group.startedAt === null && !v.group.seen.length;
  const starts = isToday && (before || (out && startNotNoted(v, board.now, JUST_OFF)));
  const ends = isToday && out && !starts;
  const near = starts ? wait <= SOON : v.pos >= v.path.length - 1.5;
  const [box, press] = useNextFocus(v.state);
  const more = [
    isToday && !done && unseen && wait <= 0 && { text: t('Teed off on time'), icon: 'check', onClick: () => act.start(v, v.group.tee) },
    isToday && out && (starts || !near) && { text: t('Mark finished'), icon: 'flag', onClick: () => act.finish(v) },
    !done && unseen && { text: t('Did not turn up'), icon: 'close', onClick: () => act.noshow(v) },
    isToday && out && { text: t('Left early'), icon: 'close', onClick: () => act.leave(v) },
    done && { text: t('Put back on the board'), icon: 'undo', onClick: () => act.reopen(v) },
    canEdit && { text: t('Change the booking'), icon: 'edit', onClick: () => onOpen({ edit: v.id, more: false }) },
    canEdit && !done && unseen && { text: t('Start on another hole'), icon: 'flag', onClick: () => onOpen({ edit: v.id, more: true }) },
    canEdit && (unseen || v.state === 'noshow') && { text: t('Remove from the tee sheet'), icon: 'trash', onClick: () => act.remove(v) },
  ].filter(Boolean);
  return html`<div ref=${box} onClick=${press}>
    ${starts && html`<button class=${cx('btn small', !near && 'quiet')} type="button" onClick=${() => act.start(v)}>${t('Tee off')}</button>`}
    ${ends && near && html`<button class="btn small" type="button" onClick=${() => act.finish(v)}>${t('Finish')}</button>`}
    ${more.length > 0 && html`<${Menu} className="btn icon small quiet" label=${html`<${Icon} name="more" />`} title=${t('More for {name}', { name: nameOf(v) })} items=${more} />`}</div>`;
}

/* ---------- On paper ---------- */

/** Holes at which a marshal compares the clock, counted from 0. */
const CHECKS = [3, 8, 12, 17];

/** When a group should have finished the holes to check, from its tee time. @param {GroupView} v @param {Course} course @param {number[]} mins time par by hole */
function checkTimes(v, course, mins) {
  let at = v.group.tee;
  const after = v.path.map(h => (at += mins[h] * MINUTE));
  // On a course of 18 the numbers on the flags count, anywhere else how many holes they have played.
  return CHECKS.map(k => { const i = course.holes.length === 18 ? v.path.indexOf(k) : k; return i < 0 ? null : after[i] ?? null; });
}

/** The marshal's sheet. Only a printer shows it. @param {{store: ViewProps['store'], board: Board, course: Course, all: GroupView[]}} p */
function Paper({ store, board, course, all }) {
  const minute = Math.floor(store.now() / MINUTE);
  return useMemo(() => {
    const mins = { cart: minsPerHole(course, 'cart', board.pathOnly), walk: minsPerHole(course, 'walk') };
    const rows = all.filter(v => v.state !== 'noshow');
    const starts = rows.some(v => v.path[0] !== course.routes[0].holes[0]);
    const checks = CHECKS.filter((_, k) => rows.some(v => checkTimes(v, course, mins[v.group.mode])[k] !== null));
    const time = (/** @type {number} */ ms) => clock(ms, course.tz);
    return html`
      <section class="sheet-paper">
        <header>${course.brand?.logo && html`<img src=${course.brand.logo} alt="" />`}<div><h2>${course.name}</h2><p>${t('Marshal sheet for {date}', { date: longDate(all[0].group.tee, course.tz) })}</p></div>
          <div class="sheet-printed"><span>${store.isToday ? t('Printed at') : t('Printed on {date} at', { date: longDate(store.now(), course.tz) })}</span><b>${clock(store.now(), course.tz, true)}</b></div></header>
        <table>
          <thead><tr><th scope="col">${t('Time')}</th><th scope="col">${t('Group')}</th><th scope="col">${t('Carts')}</th><th scope="col">${t('Players')}</th>${starts && html`<th scope="col">${t('First hole')}</th>`}<th scope="col" class="sheet-write">${t('Teed off')}</th>
            ${checks.map(k => html`<th scope="col">${course.holes.length === 18 ? t('Past hole {hole}', { hole: course.holes[k].label }) : t('After {n} holes', { n: k + 1 })}</th>`)}<th scope="col" class="sheet-write">${t('Notes')}</th></tr></thead>
          <tbody>${rows.map(v => html`<tr><td><b>${time(v.group.tee)}</b></td><td class="sheet-name">${v.group.name}</td><td>${v.group.carts || (v.group.mode === 'walk' ? t('Walking') : '')}</td><td>${v.group.size}</td>${starts && html`<td>${course.holes[v.path[0]].label}</td>`}<td>${v.group.startedAt === null ? '' : time(v.group.startedAt)}</td>
            ${checkTimes(v, course, mins[v.group.mode]).filter((_, k) => checks.includes(CHECKS[k])).map(at => html`<td>${at === null ? '' : time(at)}</td>`)}<td>${v.group.note}</td></tr>`)}</tbody>
        </table>
        <footer>${t('The times by hole say when a group should have finished that hole if it started on time. The goal for the round is {time}. Print again when the tee sheet changes.', { time: span(course.goal.cart) })}</footer>
      </section>`;
  }, [course, store.day, store.events.length, minute]);
}
