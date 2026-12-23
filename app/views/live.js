// The live board: the numbers of the moment, the map, where to send somebody,
// who tees off next, and the pace table.
// @ts-check
import { isMapped } from '../../core/course.js';
import { useAerial } from '../aerial.js';
import { clock, flow, listed, n, said, strung, t } from '../lang.js';
import { Choice, Icon, Menu, cx, html, useNextFocus, useState } from '../ui.js';
import { advice, afterVisit, callCost, callFacts, callTitle, cartText, nameOf, onTheWay, party, span, startNotNoted } from '../words.js';
import { CourseMap } from './map.js';
import { PaceTable, TableKey } from './table.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Call} Call */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../actions.js').Actions} Actions */
/** @typedef {import('../stores/base.js').Store} Store */
/**
 * What every screen gets.
 * @typedef {Object} ViewProps
 * @property {Store} store
 * @property {Board} board          the day on screen, worked out at `store.now()`
 * @property {Course} course
 * @property {Actions} act          things people do, each with its own confirmation and undo
 * @property {string|null} picked   the group in the drawer
 * @property {(id: string|null) => void} onPick   open the drawer of a group, null closes it
 * @property {() => void} onEdit    open the booking of the picked group
 * @property {() => void} onAdd     open the dialog for a new group
 * @property {boolean} readOnly     this device may only look
 * @property {string} sub           what follows the screen in the address, "map" in #/settings/map
 * @property {import('../app.js').AppControl} app
 */

/** @param {ViewProps} p */
export function LiveView(p) {
  const { board, course } = p;
  const mapped = isMapped(course);
  return html`
    <${Stats} board=${board} course=${course} />
    <div class=${cx('live', !mapped && 'no-map')}>
      ${mapped && html`<${MapPanel} ...${p} />`}
      <div class="live-side"><${Calls} ...${p} /><${NextUp} ...${p} /></div>
      <${Groups} ...${p} />
    </div>`;
}

/** @param {{board: Board, course: Course}} p */
function Stats({ board, course }) {
  const out = board.groups.filter(v => v.hole !== null);
  const count = (/** @type {string} */ s) => out.filter(v => v.state === s).length;
  const slow = count('slow'), watch = count('watch'), held = count('held'), ok = out.length - slow - watch - held;
  const waited = out.reduce((s, v) => s + v.held, 0);
  const full = out.filter(v => v.path.length === course.routes[0].holes.length);
  const round = full.reduce((s, v) => s + (v.finishAt - v.startAt) / 60000, 0) / (full.length || 1);
  const next = board.groups.find(v => v.state === 'booked' || v.state === 'late');
  const calls = board.hold ? [] : board.calls.filter(c => c.kind === 'slow'), open = calls.filter(c => c.stage === 'new').length, sent = calls.filter(c => c.stage === 'sent').length;
  const started = board.groups.some(v => v.group.startedAt !== null);
  return html`
    <dl class="stats panel">
      <div><dt>${t('On the course')}</dt><dd>${out.length}</dd><p>${n(out.reduce((s, v) => s + v.group.size, 0), '1 player', '{n} players')}</p></div>
      <div class="wide"><dt>${t('On pace')}</dt><dd>${ok}<small>${t('of {n}', { n: out.length })}</small></dd>
        <div class="split" role="img" aria-label=${t('{ok} on pace, {held} waiting, {watch} falling behind, {slow} behind', { ok, held, watch, slow })}>
          ${[['ok', ok], ['info', held], ['warn', watch], ['bad', slow]].map(([tone, k]) => Number(k) > 0 && html`<i class=${tone} style=${{ flexGrow: k }}></i>`)}</div></div>
      <div class=${cx(open > 0 && 'alarm')}><dt>${t('Need a visit')}</dt><dd>${open}</dd><p>${board.hold ? t('Play is stopped') : sent ? n(sent, '1 marshal on the way', '{n} marshals on the way') : n(held, '1 group is waiting', '{n} groups are waiting')}</p></div>
      <div><dt>${t('Time lost waiting')}</dt><dd>${Math.round(waited)}<small>${t('min')}</small></dd><p>${t('{m} min per group', { m: out.length ? (waited / out.length).toFixed(1) : 0 })}</p></div>
      <div><dt>${t('Round time, expected')}</dt><dd>${full.length ? span(round) : '0'}</dd><p>${t('Goal {time}', { time: span(course.goal.cart) })}</p></div>
      <div><dt>${t('First tee')}</dt><dd>${board.teeLate >= 3 ? html`${Math.round(board.teeLate)}<small>${t('min late')}</small>` : started ? t('On time') : t('Not known')}</dd><p>${!started && next ? t('Tap Tee off at each start') : next ? t('Next at {time}', { time: clock(next.group.tee, course.tz) }) : t('No more groups')}</p></div>
    </dl>`;
}

/** @param {ViewProps} p */
function MapPanel({ board, course, store, onPick, picked }) {
  const [photo, setPhoto, there] = useAerial(course);
  return html`
    <section class="panel map-panel" aria-labelledby="map-title">
      <div class="panel-head"><h2 id="map-title">${t('Course map')}</h2>
        <div class="row">${there && html`<${Choice} label=${t('Background')} value=${photo} onChange=${setPhoto} options=${[[false, t('Map')], [true, t('Aerial')]]} />`}
          <a class="btn icon small quiet" href="#/map" aria-label=${t('Open the large map')} title=${t('Open the large map')}><${Icon} name="expand" size=${17} /></a></div></div>
      <${CourseMap} board=${board} course=${course} live=${store.live} phones=${store.phones} onPick=${onPick} picked=${picked} photo=${photo} />
    </section>`;
}

/** @param {ViewProps} p */
export function Calls(p) {
  const { board, course } = p;
  const open = board.calls.filter(c => c.stage !== 'snoozed');
  const quiet = board.calls.length - open.length;
  return html`
    <section class="panel calls" aria-labelledby="calls-title">
      <div class="panel-head"><h2 id="calls-title">${t('Where to go')}</h2>${quiet > 0 && open.length > 0 && html`<span class="muted small">${n(quiet, '1 on quiet', '{n} on quiet')}</span>`}</div>
      <p class="sr" role="status">${board.hold ? t('Play is stopped') : strung(open.map(c => t('Hole {hole}: {what}', { hole: course.holes[c.hole].label, what: callTitle(c, board)})))}</p>
      <div class="call-list">
      ${board.hold && html`<div class="call hold"><div class="spot warn"><${Icon} name="stop" size=${20} /></div><div><h3>${t('Play is stopped')}</h3>
        <p>${strung([said(board.hold.reason), t('The clock has stood still for {time}.', { time: span((board.now - board.hold.from) / 60000) })])}</p>
        ${!p.readOnly && html`<div class="row"><button class="btn main" type="button" onClick=${() => p.act.resume()}>${t('Resume play')}</button></div>`}</div></div>`}
      ${!board.hold && open.map(c => html`<${CallCard} key=${c.group} call=${c} ...${p} />`)}
      ${!open.length && !board.hold && (quiet > 0 ? html`<div class="call calm"><div class="spot quiet"><${Icon} name="clock" size=${20} /></div><div><h3>${n(quiet, '1 on quiet', '{n} on quiet')}</h3>
        <p class="muted">${t('{name} is still holding up play.', { name: nameOf(board.byId[board.calls[0].group]) })}</p></div></div>`
        : html`<div class="call calm"><div class="spot ok"><${Icon} name="check" size=${20} /></div><div><h3>${t('Nobody needs a visit')}</h3>
        <p class="muted">${board.onCourse ? t('The groups on the course are moving.') : t('Nobody is out yet.')}</p></div></div>`)}
      </div>
      ${board.field > 1.04 && html`<p class="note small">${t('The whole field plays about {p} percent slower than your goal today, so the bar for a call is higher.', { p: Math.round((board.field - 1) * 100) })}</p>`}
      ${board.dark.length > 0 && board.sunset && html`<p class="note warn small">${n(board.dark.length, '{name} will not finish before dark. Sunset is at {time}.', '{n} groups will not finish before dark, starting with {name}. Sunset is at {time}.', { name: nameOf(board.byId[board.dark[0]]), time: clock(board.sunset, course.tz) })}</p>`}
    </section>`;
}

/** @param {ViewProps & {call: Call}} p */
function CallCard({ call, board, course, act, onPick, readOnly }) {
  const v = board.byId[call.group];
  const busy = call.stage === 'sent' || call.stage === 'visited';
  const cost = callCost(call);
  const [title, press] = useNextFocus(call.stage);
  return html`
    <article class="call">
      <div class=${cx('spot', call.kind === 'slow' ? 'bad' : 'warn')}><small>${t('Hole')}</small>${course.holes[call.hole].label}</div>
      <div>
        <h3><button ref=${title} type="button" class="link" onClick=${() => onPick(v.id)}>${callTitle(call, board)}</button></h3>
        <p class="muted small">${party(v)}</p>
        ${busy && html`<p class="note row done-note"><${Icon} name="marshal" size=${17} />${call.stage === 'sent' ? onTheWay(call, board) : afterVisit(call, board)}</p>`}
        <p>${flow(callFacts(call, board, course))}</p>
        ${cost && !busy && html`<p>${cost}</p>`}
        ${call.visits > 0 && call.stage === 'new' && html`<p class="note small">${advice(call.visits)}</p>`}
        ${!readOnly && html`<div class="row" onClick=${press}>
          ${call.stage === 'new' && html`<button class="btn main" type="button" onClick=${() => act.send(v)}>${t('Send a marshal')}</button>`}
          ${call.stage !== 'visited' && html`<${VisitMenu} v=${v} act=${act} main=${call.stage === 'sent'} />`}
          ${call.stage === 'new' && html`<${Menu} className="btn" label=${t('Later')} title=${t('Later')} items=${[15, 30, 60].map(m => ({ text: t('Quiet for {m} minutes', { m }), icon: 'clock', onClick: () => act.snooze(v, m) }))} />`}
        </div>`}
      </div>
    </article>`;
}

/** What came of a visit. @param {{v: import('../../core/types.d.ts').GroupView, act: Actions, main?: boolean}} p */
export const VisitMenu = ({ v, act, main = false }) => html`
  <${Menu} className=${cx('btn', main && 'main')} label=${html`${t('Visited')}<${Icon} name="down" size=${14} />`} title=${t('Visited: what happened?')} items=${/** @type {const} */ ([
    ['talked', t('Asked them to catch up')], ['helped', t('Helped them along')], ['reason', t('They had a good reason')],
    ['waved', t('They let the next group through')], ['skipped', t('They moved up a hole')], ['missed', t('Could not find them')],
  ]).map(([outcome, text]) => ({ text, onClick: () => act.visit(v, outcome) }))} />`;

/** @param {ViewProps} p */
export function NextUp({ store, board, course, act, onPick, onAdd, readOnly }) {
  // A group stays here for a while after its tee time, or the button would go away just when it is needed.
  const due = readOnly ? [] : board.groups.filter(v => v.hole !== null && startNotNoted(v, board.now, 15));
  const next = [...due, ...board.groups.filter(v => v.state === 'booked' || v.state === 'late')].slice(0, 4);
  return html`
    <section class="panel next" aria-labelledby="next-title">
      <div class="panel-head"><h2 id="next-title">${t('Next on the tee')}</h2>
        ${!readOnly && html`<button class="btn small quiet" type="button" onClick=${onAdd}><${Icon} name="plus" size=${15} />${t('Add a group')}</button>`}</div>
      ${next.length ? html`<ul>${next.map(v => html`<li key=${v.id}>
          <span class="time">${clock(v.group.tee, course.tz)}${due.includes(v) && html`<small class="due">${t('due now')}</small>`}</span>
          <button type="button" class="link" onClick=${() => onPick(v.id)}><span class="strong">${nameOf(v)}</span><small>${listed([v.group.size, v.group.carts && cartText(v).toLowerCase()])}</small></button>
          ${!readOnly && html`<${Menu} className="btn small" label=${html`${t('Tee off')}<${Icon} name="down" size=${13} />`} title=${t('Tee off: what happened to {name}?', { name: nameOf(v) })} items=${[
            { text: t('Teed off just now'), icon: 'check', onClick: () => act.start(v) },
            due.includes(v) && { text: t('Teed off on time'), icon: 'clock', onClick: () => act.start(v, v.group.tee) },
            { text: t('Did not turn up'), icon: 'close', onClick: () => act.noshow(v) },
          ]} />`}</li>`)}</ul>`
        : html`<p class="muted panel-body">${store.isToday || store.kind === 'demo' ? t('Nobody else is booked today.') : t('No groups to come on this day.')}</p>`}
    </section>`;
}

const FILTERS = /** @type {const} */ (['out', 'visit', 'waiting', 'done']);

/** @param {ViewProps} p */
function Groups({ board, course, onPick }) {
  const [filter, setFilter] = useState(/** @type {typeof FILTERS[number]} */ ('out'));
  const sets = {
    out: board.groups.filter(v => v.hole !== null),
    visit: board.groups.filter(v => v.state === 'slow' || v.state === 'watch'),
    waiting: board.groups.filter(v => v.state === 'held'),
    done: board.groups.filter(v => v.state === 'finished' || v.state === 'left'),
  };
  const names = { out: t('On the course'), visit: t('Behind|groups'), waiting: t('Waiting|groups'), done: t('Finished|groups') };
  return html`
    <section class="panel groups" aria-labelledby="groups-title">
      <div class="panel-head"><h2 id="groups-title">${t('Pace by hole')}</h2>
        <${Choice} label=${t('Show')} value=${filter} onChange=${setFilter} options=${FILTERS.map(f => [f, `${names[f]} ${sets[f].length}`])} /></div>
      ${sets[filter].length ? html`<${PaceTable} board=${board} course=${course} groups=${sets[filter]} onPick=${onPick} /><${TableKey} />`
        : html`<p class="muted panel-body">${filter === 'out' ? t('The course is empty. Groups show up here when they tee off.') : t('No groups here right now.')}</p>`}
    </section>`;
}
