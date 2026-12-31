// The live board: where to send somebody, who tees off next, the map, the numbers
// of the moment, and the pace table. On a phone the group to visit fills the screen.
// @ts-check
import { isMapped } from '../../core/course.js';
import { useAerial } from '../aerial.js';
import { clock, flow, listed, n, said, strung, t } from '../lang.js';
import { Choice, DESK, Icon, Logo, Menu, cx, html, useMedia, useNextFocus, useState } from '../ui.js';
import { advice, afterVisit, callCost, callFacts, callTitle, cartText, nameOf, onTheWay, party, span, startNotNoted } from '../words.js';
import { CalmHero, Hero, OtherCalls, calmFact, useTop } from './hero.js';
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
  const mapped = isMapped(course), desk = useMedia(DESK);
  return html`
    <div class=${cx('live', !mapped && 'no-map')}>
      <div class="live-side">${desk ? html`<${Calls} ...${p} />` : html`<${OneCall} ...${p} /><${Facts} board=${board} course=${course} />`}<${NextUp} ...${p} /></div>
      ${mapped && html`<${MapPanel} ...${p} />`}
      ${desk && html`<${Stats} board=${board} course=${course} />`}
      <${Groups} ...${p} />
    </div>`;
}

/** The moment in numbers. @param {Board} board @param {Course} course */
function countUp(board, course) {
  const out = board.groups.filter(v => v.hole !== null);
  const count = (/** @type {string} */ s) => out.filter(v => v.state === s).length;
  const slow = count('slow'), watch = count('watch'), held = count('held'), ok = out.length - slow - watch - held;
  const waited = out.reduce((s, v) => s + v.held, 0);
  const full = out.filter(v => v.path.length === course.routes[0].holes.length);
  const round = full.reduce((s, v) => s + (v.finishAt - v.startAt) / 60000, 0) / (full.length || 1);
  return { out, slow, watch, held, ok, waited, round: full.length ? round : null };
}

/** @param {ReturnType<typeof countUp>} p */
const Split = ({ ok, held, watch, slow }) => html`<div class="split" role="img" aria-label=${t('{ok} on pace, {held} held up, {watch} to watch, {slow} out of position', { ok, held, watch, slow })}>
  ${[['ok', ok], ['info', held], ['warn', watch], ['bad', slow]].map(([tone, k]) => Number(k) > 0 && html`<i class=${tone} style=${{ flexGrow: k }}></i>`)}</div>`;

/** Two facts for a phone. The other numbers are one tap away. @param {{board: Board, course: Course}} p */
function Facts({ board, course }) {
  const now = countUp(board, course), { out, ok, round } = now;
  if (!out.length) return null;
  return html`<details class="panel facts-now"><summary><div class="grow"><p class="strong">${t('{ok} of {n} groups on pace', { ok, n: out.length })}</p><${Split} ...${now} />
      ${round !== null && html`<p class="muted small">${t('Projected round {time}, time par {goal}', { time: span(round), goal: span(course.goal.cart) })}</p>`}</div><${Icon} name="down" size=${18} /></summary>
    <${Stats} board=${board} course=${course} rest /></details>`;
}

/** @param {{board: Board, course: Course, rest?: boolean}} p  rest: without what Facts says already */
function Stats({ board, course, rest = false }) {
  const now = countUp(board, course), { out, ok, held, waited, round } = now;
  const next = board.groups.find(v => v.state === 'booked' || v.state === 'late');
  const calls = board.hold ? [] : board.calls.filter(c => c.kind === 'slow'), open = calls.filter(c => c.stage === 'new').length, sent = calls.filter(c => c.stage === 'sent').length;
  const started = board.groups.some(v => v.group.startedAt !== null);
  return html`
    <dl class=${cx('stats', !rest && 'panel')}>
      <div><dt>${t('On the course')}</dt><dd>${out.length}</dd><p>${n(out.reduce((s, v) => s + v.group.size, 0), '1 player', '{n} players')}</p></div>
      ${!rest && html`<div class="wide"><dt>${t('On pace')}</dt><dd>${ok}<small>${t('of {n}', { n: out.length })}</small></dd><${Split} ...${now} /></div>`}
      <div class=${cx(open > 0 && 'alarm')}><dt>${t('Action needed')}</dt><dd>${open}</dd><p>${board.hold ? t('Play is suspended') : sent ? n(sent, '1 marshal dispatched', '{n} marshals dispatched') : n(held, '1 group held up', '{n} groups held up')}</p></div>
      <div><dt>${t('Total wait time')}</dt><dd>${Math.round(waited)}<small>${t('min')}</small></dd><p>${t('{m} min per group', { m: out.length ? (waited / out.length).toFixed(1) : 0 })}</p></div>
      ${!rest && html`<div><dt>${t('Projected round time')}</dt><dd>${round !== null ? span(round) : '0'}</dd><p>${t('Time par {time}', { time: span(course.goal.cart) })}</p></div>`}
      <div><dt>${t('First tee')}</dt><dd>${board.teeLate >= 3 ? html`${Math.round(board.teeLate)}<small>${t('min late')}</small>` : started ? t('On time') : t('Not known')}</dd><p>${!started && next ? t('Record each tee off to track starts') : next ? t('Next at {time}', { time: clock(next.group.tee, course.tz) }) : t('No groups remaining')}</p></div>
    </dl>`;
}

/** @param {ViewProps} p */
function MapPanel({ board, course, store, onPick, picked }) {
  const [photo, setPhoto, there] = useAerial(course);
  return html`
    <section class="panel map-panel" aria-labelledby="map-title">
      <div class="panel-head"><h2 id="map-title">${t('Course map')}</h2>
        <div class="row">${there && html`<${Choice} label=${t('Background')} value=${photo} onChange=${setPhoto} options=${[[false, t('Map')], [true, t('Aerial')]]} />`}
          <a class="btn icon small quiet" href="#/map" aria-label=${t('Open full map')} title=${t('Open full map')}><${Icon} name="expand" size=${17} /></a></div></div>
      <${CourseMap} board=${board} course=${course} live=${store.live} phones=${store.isToday ? store.phones : []} onPick=${onPick} picked=${picked} photo=${photo} />
    </section>`;
}

/** For who cannot see the screen. @param {Board} board @param {Course} course @param {Call[]} open */
const aloud = (board, course, open) => (board.hold ? t('Play is suspended') : strung(open.map(c => t('Hole {hole}: {what}', { hole: course.holes[c.hole].label, what: callTitle(c, board) }))));

/** What the whole field has to know, below the calls. @param {{board: Board, course: Course}} p */
const Remarks = ({ board, course }) => html`
  ${board.field > 1.04 && html`<p class="note small">${t('The field is running about {p} percent over time par today. Alert thresholds have been raised to match.', { p: Math.round((board.field - 1) * 100) })}</p>`}
  ${board.dark.length > 0 && board.sunset && html`<p class="note warn small">${n(board.dark.length, '{name} is not projected to finish before dark. Sunset is at {time}.', '{n} groups are not projected to finish before dark, starting with {name}. Sunset is at {time}.', { name: nameOf(board.byId[board.dark[0]]), time: clock(board.sunset, course.tz) })}</p>`}`;

/** The same on a phone: one group, as large as the screen allows. @param {ViewProps} p */
function OneCall(p) {
  const { board, course, store, act, onPick, readOnly } = p;
  const open = board.hold ? [] : board.calls.filter(c => c.stage !== 'snoozed'), quiet = board.calls.length - open.length;
  const { top, others, bring } = useTop(open), [box, press] = useNextFocus(`${top?.group} ${top?.stage}`);
  const v = top && board.byId[top.group], cost = top && callCost(top);
  return html`<section class="calls" aria-labelledby="calls-title"><h2 id="calls-title" class="sr">${t('Pace alerts')}</h2>
    <p class="sr" role="status">${aloud(board, course, open)}</p>
    ${board.hold ? html`<${CalmHero} tone="warn" big=${html`<span class="hero-sign"><${Icon} name="stop" size=${64} /></span><p class="hero-hole"><small>${t('Suspended for')}</small><b class="long">${span((board.now - board.hold.from) / 60000)}</b></p>`} title=${t('Play is suspended')} text=${said(board.hold.reason)}
        actions=${!readOnly && html`<button class="btn main" type="button" onClick=${() => act.resume()}>${t('Resume play')}</button>`} />`
      : top && v ? html`<${Hero} call=${top} board=${board} course=${course} live=${store.live} title=${callTitle(top, board)} onPick=${onPick} doing=${box}
          actions=${!readOnly && top.stage !== 'visited' && html`${top.stage === 'new' ? html`<button class="btn main" type="button" onClick=${() => { press(); bring(v.id); act.send(v); }}>${t('Dispatch marshal')}</button>` : html`<${VisitMenu} v=${v} act=${act} main />`}
            <div class="hero-less">${top.stage === 'new' && html`<${VisitMenu} v=${v} act=${act} quiet /><${LaterMenu} v=${v} act=${act} quiet />`}</div>`}>
          ${top.stage !== 'new' && html`<p class="strong">${top.stage === 'sent' ? onTheWay(top, board) : afterVisit(top, board)}</p>`}
          ${callFacts(top, board, course).map(text => html`<p>${text}</p>`)}
          ${cost && top.stage === 'new' && html`<p class="muted">${cost}</p>`}
          ${top.visits > 0 && top.stage === 'new' && html`<p class="muted">${advice(top.visits)}</p>`}<//>`
      : quiet > 0 ? html`<${CalmHero} big=${html`<${Icon} name="clock" size=${40} />`} title=${n(quiet, '1 snoozed', '{n} snoozed')} text=${t('{name} is still out of position.', { name: nameOf(board.byId[board.calls[0].group]) })} />`
      : html`<${CalmHero} big=${html`<${Logo} size=${84} />`} title=${t('No action needed')} text=${calmFact(board, course)} />`}
    <${OtherCalls} calls=${others} board=${board} course=${course} bring=${bring} />
    ${quiet > 0 && open.length > 0 && html`<p class="note small">${n(quiet, '1 snoozed', '{n} snoozed')}</p>`}<${Remarks} board=${board} course=${course} />
  </section>`;
}

/** @param {ViewProps} p */
export function Calls(p) {
  const { board, course } = p;
  const open = board.calls.filter(c => c.stage !== 'snoozed'), first = open.find(c => c.stage === 'new') ?? open.find(c => c.stage === 'sent');
  const quiet = board.calls.length - open.length;
  return html`
    <section class="panel calls" aria-labelledby="calls-title">
      <div class="panel-head"><h2 id="calls-title">${t('Pace alerts')}</h2>${quiet > 0 && open.length > 0 && html`<span class="muted small">${n(quiet, '1 snoozed', '{n} snoozed')}</span>`}</div>
      <p class="sr" role="status">${aloud(board, course, open)}</p>
      <div class="call-list">
      ${board.hold && html`<div class="call hold"><div class="spot warn"><${Icon} name="stop" size=${20} /></div><div><h3>${t('Play is suspended')}</h3>
        <p>${strung([said(board.hold.reason), t('Pace clocks paused for {time}.', { time: span((board.now - board.hold.from) / 60000) })])}</p>
        ${!p.readOnly && html`<div class="row"><button class="btn main" type="button" onClick=${() => p.act.resume()}>${t('Resume play')}</button></div>`}</div></div>`}
      ${!board.hold && open.map(c => html`<${CallCard} key=${c.group} call=${c} first=${c === first} ...${p} />`)}
      ${!open.length && !board.hold && (quiet > 0 ? html`<div class="call calm"><div class="spot quiet"><${Icon} name="clock" size=${20} /></div><div><h3>${n(quiet, '1 snoozed', '{n} snoozed')}</h3>
        <p class="muted">${t('{name} is still out of position.', { name: nameOf(board.byId[board.calls[0].group]) })}</p></div></div>`
        : html`<div class="call calm"><div class="spot ok"><${Icon} name="check" size=${20} /></div><div><h3>${t('No action needed')}</h3>
        <p class="muted">${calmFact(board, course)}</p></div></div>`)}
      </div>
      <${Remarks} board=${board} course=${course} />
    </section>`;
}

/** Only the first one has a filled button. @param {ViewProps & {call: Call, first: boolean}} p */
function CallCard({ call, first, board, course, act, onPick, readOnly }) {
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
          ${call.stage === 'new' && html`<button class=${cx('btn', first && 'main')} type="button" onClick=${() => act.send(v)}>${t('Dispatch marshal')}</button>`}
          ${call.stage !== 'visited' && html`<${VisitMenu} v=${v} act=${act} main=${first && call.stage === 'sent'} />`}
          ${call.stage === 'new' && html`<${LaterMenu} v=${v} act=${act} />`}
        </div>`}
      </div>
    </article>`;
}

/** No call for a while. @param {{v: import('../../core/types.d.ts').GroupView, act: Actions, quiet?: boolean}} p */
const LaterMenu = ({ v, act, quiet = false }) => html`
  <${Menu} className=${cx('btn', quiet && 'quiet')} label=${t('Snooze')} title=${t('Snooze')} items=${[15, 30, 60].map(m => ({ text: t('Alert snoozed for {m} minutes', { m }), icon: 'clock', onClick: () => act.snooze(v, m) }))} />`;

/** What came of a visit. @param {{v: import('../../core/types.d.ts').GroupView, act: Actions, main?: boolean, quiet?: boolean}} p */
export const VisitMenu = ({ v, act, main = false, quiet = false }) => html`
  <${Menu} className=${cx('btn', main && 'main', quiet && 'quiet')} label=${html`${t('Log contact')}<${Icon} name="down" size=${14} />`} title=${t('Contact outcome')} items=${/** @type {const} */ ([
    ['talked', t('Pace warning given')], ['helped', t('Assisted the group')], ['reason', t('Delay excused')],
    ['waved', t('Group behind played through')], ['skipped', t('Moved up one hole')], ['missed', t('Group not located')],
  ]).map(([outcome, text]) => ({ text, onClick: () => act.visit(v, outcome) }))} />`;

/** @param {ViewProps} p */
export function NextUp({ store, board, course, act, onPick, onAdd, readOnly }) {
  // A group stays here for a while after its tee time, or the button would go away just when it is needed.
  const due = readOnly ? [] : board.groups.filter(v => v.hole !== null && startNotNoted(v, board.now, 15));
  const next = [...due, ...board.groups.filter(v => v.state === 'booked' || v.state === 'late')].slice(0, 4);
  return html`
    <section class="panel next" aria-labelledby="next-title">
      <div class="panel-head"><h2 id="next-title">${t('Next on the tee')}</h2>
        ${!readOnly && html`<button class="btn small quiet" type="button" onClick=${onAdd}><${Icon} name="plus" size=${15} />${t('Add group')}</button>`}</div>
      ${next.length ? html`<ul>${next.map(v => html`<li key=${v.id}>
          <span class="time">${clock(v.group.tee, course.tz)}${due.includes(v) && html`<small class="due">${t('due')}</small>`}</span>
          <button type="button" class="link" onClick=${() => onPick(v.id)}><span class="strong">${nameOf(v)}</span><small>${listed([v.group.size, v.group.carts && cartText(v).toLowerCase()])}</small></button>
          ${!readOnly && html`<${Menu} className="btn small" label=${html`${t('Tee off')}<${Icon} name="down" size=${13} />`} title=${t('Tee off status for {name}', { name: nameOf(v) })} items=${[
            { text: t('Teed off just now'), icon: 'check', onClick: () => act.start(v) },
            due.includes(v) && { text: t('Teed off on time'), icon: 'clock', onClick: () => act.start(v, v.group.tee) },
            { text: t('No show'), icon: 'close', onClick: () => act.noshow(v) },
          ]} />`}</li>`)}</ul>`
        : html`<p class="muted panel-body">${store.isToday || store.kind === 'demo' ? t('No further bookings today.') : t('No groups remaining on this day.')}</p>`}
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
  const names = { out: t('On the course'), visit: t('Out of position|groups'), waiting: t('Held up|groups'), done: t('Finished|groups') };
  return html`
    <section class="panel groups" aria-labelledby="groups-title">
      <div class="panel-head"><h2 id="groups-title">${t('Pace by hole')}</h2>
        <${Choice} label=${t('Show')} value=${filter} onChange=${setFilter} options=${FILTERS.map(f => [f, `${names[f]} ${sets[f].length}`])} /></div>
      ${sets[filter].length ? html`<${PaceTable} board=${board} course=${course} groups=${sets[filter]} onPick=${onPick} /><${TableKey} />`
        : html`<p class="muted panel-body">${filter === 'out' ? t('No groups on the course. Groups appear here after they tee off.') : t('No groups in this view.')}</p>`}
    </section>`;
}
