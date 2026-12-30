// Everything about one group, in a drawer: how they are doing and why, hole by
// hole, what was seen and said, and what can be done.
// @ts-check
import { clock, n, said, t } from '../lang.js';
import { Chip, Dialog, Icon, Menu, cx, html, useEffect, useRef } from '../ui.js';
import { nameOf, roundTime, signed, span, standing, stateOf, trustText } from '../words.js';
import { VisitMenu } from './live.js';
import { GroupPhones } from './checkin.js';

/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('./live.js').ViewProps} ViewProps */

/** The place of the list beside the large map, which stays alive next to it. @param {{title: any, onClose: () => void, children?: any}} p */
function Beside({ title, onClose, children }) {
  const back = useRef(/** @type {HTMLButtonElement|null} */ (null));
  useEffect(() => {
    back.current?.focus({ preventScroll: true });
    const key = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== 'Escape' || /** @type {Element} */ (e.target).closest('input, textarea, select') || document.querySelector('dialog[open], [popover]:popover-open')) return;
      onClose();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  return html`<section class="beside"><div class="dialog-head"><button ref=${back} class="btn icon small quiet" type="button" aria-label=${t('Back to the list')} title=${t('Back to the list')} onClick=${onClose}><${Icon} name="left" /></button><h2>${title}</h2></div>
    <div class="dialog-body">${children}</div></section>`;
}

/** @param {ViewProps & {v: GroupView, onClose: () => void, beside?: boolean}} p */
export function GroupDrawer(p) {
  const { v, board, course, act, store, onClose, onEdit, onPick, readOnly, beside = false } = p;
  const { tone, text } = stateOf(v, board);
  const out = v.hole !== null, before = v.state === 'booked' || v.state === 'late', done = ['finished', 'left', 'noshow'].includes(v.state);
  const front = v.ahead ? board.byId[v.ahead] : null;
  // One filled button, and only when something is due.
  const call = board.hold ? null : board.calls.find(c => c.group === v.id && c.kind === 'slow' && c.stage !== 'snoozed'), near = v.pos >= v.path.length - 1.5;
  const facts = [
    [t('Tee time'), clock(v.group.tee, course.tz)],
    [before ? t('Projected start') : t('Teed off'), clock(v.startAt, course.tz)],
    [done ? t('Finished') : t('Projected finish'), v.state === 'noshow' ? '' : clock(v.finishAt, course.tz)],
    [t('Round|time'), v.state === 'noshow' ? '' : done ? roundTime(v) : span((v.finishAt - v.startAt) / 60000)],
    [t('Players|number'), `${v.group.size}`],
    [t('Carts'), v.group.carts || (v.group.mode === 'walk' ? t('Walking') : t('Not recorded'))],
    ...(front && out ? [[t('Group ahead'), html`<button class="link" type="button" onClick=${() => onPick(front.id)}>${nameOf(front)}</button>`], [t('Gap ahead'), span(v.gapAhead ?? 0)]] : []),
  ];
  return html`
    <${beside ? Beside : Dialog} side title=${html`<span class="row">${nameOf(v)} <${Chip} tone=${tone}>${text}<//></span>`} onClose=${onClose}>
      <div class="stack">
        <p class="lead">${standing(v, board)}</p>
        ${out && html`<div class="tally"><div><b>${out ? course.holes[/** @type {number} */ (v.hole)].label : ''}</b>${t('Hole')}</div><div><b>${signed(v.over)}</b>${t('min over time par')}</div>
          <div class=${cx(Math.round(v.own) > 0 && 'own')}><b>${Math.max(0, Math.round(v.own))}</b>${t('min out of position')}</div><div class=${cx(Math.round(v.held) > 0 && 'wait')}><b>${Math.round(v.held)}</b>${t('min held up')}</div></div>
          <p class="muted small">${trustText(v)}</p>`}
        ${v.doubt && html`<p class="note warn small">${t('No recent sighting of {name}. They may be the cause of the delay.', { name: nameOf(board.byId[v.doubt]) })}</p>`}
      </div>
      ${!readOnly && html`<div class="row group-act">
        ${out && call?.stage === 'new' && html`<button class="btn main" type="button" onClick=${() => act.send(v)}>${t('Dispatch marshal')}</button>`}
        ${out && html`<${VisitMenu} v=${v} act=${act} main=${call?.stage === 'sent'} /><${SeenMenu} v=${v} course=${course} act=${act} />
          ${near && html`<button class="btn" type="button" onClick=${() => act.finish(v)}>${t('Mark finished')}</button>`}`}
        ${before && html`<button class="btn main" type="button" onClick=${() => act.start(v)}>${t('Tee off')}</button><button class="btn" type="button" onClick=${() => act.noshow(v)}>${t('No show')}</button>`}
        ${done && html`<button class="btn" type="button" onClick=${() => act.reopen(v)}>${t('Return to board')}</button>`}
        <${Menu} className="btn icon" label=${html`<${Icon} name="more" />`} title=${t('More')} items=${[
          { text: t('Edit booking details'), icon: 'edit', onClick: onEdit },
          out && !near && { text: t('Mark finished'), icon: 'flag', onClick: () => act.finish(v) },
          out && { text: t('Left early'), icon: 'close', onClick: () => act.leave(v) },
          before && { text: t('Remove from the tee sheet'), icon: 'trash', onClick: () => { act.remove(v); onClose(); } },
        ]} /></div>`}
      <dl class="facts">${facts.map(([k, x]) => html`<div><dt>${k}</dt><dd>${x}</dd></div>`)}</dl>
      <${GroupPhones} ...${p} />
      ${v.group.note && html`<p class="note small">${v.group.note}</p>`}
      ${v.times.length > 0 && html`<${HoleBars} v=${v} course=${course} />`}
      <${Story} v=${v} course=${course} store=${store} readOnly=${readOnly} />
    <//>`;
}

/** Say where a group was seen: the hole they are on or one of the next. @param {{v: GroupView, course: import('../../core/types.d.ts').Course, act: import('../actions.js').Actions}} p */
function SeenMenu({ v, course, act }) {
  const i = Math.floor(v.pos);
  const near = [i - 1, i, i + 1, i + 2].filter(k => k >= 0 && k < v.path.length);
  const spots = /** @type {[string, number][]} */ ([[t('tee'), 0.05], [t('fairway'), 0.5], [t('green'), 0.9]]);
  return html`<${Menu} className="btn" label=${html`${t('Record position')}<${Icon} name="down" size=${14} />`} title=${t('Where was the group seen?')}
    items=${near.flatMap(k => spots.map(([word, part]) => ({ text: t('Hole {hole}, {spot}', { hole: course.holes[v.path[k]].label, spot: word }), onClick: () => act.see(v, k, part) })))} />`;
}

/** Minutes over the goal per hole, split into slow play and waiting. @param {{v: GroupView, course: import('../../core/types.d.ts').Course}} p */
function HoleBars({ v, course }) {
  const top = Math.max(8, ...v.times.map(h => h.over));
  return html`<section class="stack"><h3>${t('Minutes over time par, by hole')}</h3>
    <div class="bars" style=${{ gridTemplateColumns: `repeat(${v.path.length}, 1fr)` }}>${v.path.map((hole, i) => {
      const h = v.times[i];
      const held = h ? Math.max(0, Math.min(h.held, h.over)) : 0, own = h ? Math.max(0, h.over - held) : 0;
      return html`<div class="bar-col" title=${h ? t('Hole {hole}: {own} min slow play, {held} min held up', { hole: course.holes[hole].label, own: Math.round(own), held: Math.round(held) }) : ''}>
        <span>${h && h.over >= 1 ? Math.round(h.over) : ''}</span>
        <i class="wait" style=${{ height: `${(held / top) * 74}px` }}></i><i class="own" style=${{ height: `${(own / top) * 74}px` }}></i><b>${course.holes[hole].label}</b></div>`;
    })}</div>
    <p class="muted small row"><span class="dot own"></span>${t('Slow play')} <span class="dot wait"></span>${t('Held up by the group ahead')}</p></section>`;
}

/** What people have noted, newest first. @param {{v: GroupView, course: import('../../core/types.d.ts').Course, store: import('../stores/base.js').Store, readOnly: boolean}} p */
function Story({ v, course, store, readOnly }) {
  const gone = new Set(store.events.flatMap(e => (e.type === 'undo' ? [e.ref] : [])));
  const words = /** @type {Record<string, string>} */ ({ talked: t('warned about pace'), helped: t('assisted'), reason: t('delay excused'), waved: t('let the group behind play through'), skipped: t('moved up one hole'), missed: t('not located') });
  const rows = store.events.filter(e => 'group' in e && e.group === v.id && !gone.has(e.id) && !(e.type === 'seen' && e.src === 'phone')).map(e => ({ e, text:
    e.type === 'group.start' ? t('Teed off') : e.type === 'group.finish' ? t('Finished') : e.type === 'group.leave' ? t('Left the course') : e.type === 'group.noshow' ? t('No show')
    : e.type === 'seen' ? t('Seen on hole {hole}', { hole: course.holes[v.path[e.i]]?.label ?? '' }) : e.type === 'call.sent' ? t('Marshal dispatched') : e.type === 'call.visit' ? t('Contact: {what}', { what: words[e.outcome] })
    : e.type === 'call.snooze' ? t('Alert snoozed') : e.type === 'group.edit' ? t('Booking updated') : '' })).filter(r => r.text).reverse();
  if (!rows.length) return null;
  return html`<section class="stack"><h3>${t('Activity')}</h3><ul class="story">${rows.slice(0, 14).map(({ e, text }) => html`<li key=${e.id}>
      <time>${clock(e.at, course.tz)}</time><span>${text}${e.by ? html`<small class="muted"> ${said(e.by)}</small>` : ''}</span>
      ${!readOnly && html`<button class="btn small quiet" type="button" onClick=${() => store.undo(e.id)} aria-label=${t('Undo: {what}', { what: text })}><${Icon} name="undo" size=${15} /></button>`}</li>`)}</ul>
    ${rows.length > 14 && html`<p class="muted small">${n(rows.length - 14, '1 more entry', '{n} more entries')}</p>`}</section>`;
}
