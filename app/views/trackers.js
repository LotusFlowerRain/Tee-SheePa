// The devices the course owns: which one is out and with whom, which one is
// ready to hand out, and which one needs somebody to look after it.
// @ts-check
import { MINUTE } from '../../core/time.js';
import { clock, locale, n, said, t } from '../lang.js';
import { Chip, Dialog, Field, Icon, Menu, cx, html, toast, useState } from '../ui.js';
import { nameOf, span } from '../words.js';
import { PrintHead } from './reports.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('../../core/types.d.ts').TrackerInfo} TrackerInfo */
/** @typedef {import('../stores/server.js').ServerStore} ServerStore */
/** @typedef {import('./live.js').ViewProps} ViewProps */
/**
 * @typedef {Object} TrackerState
 * @property {'missing'|'silent'|'out'|'given'|'back'|'charging'|'ready'} key
 * @property {boolean} low           the battery needs a charger soon
 * @property {GroupView|null} carrier the group that has it
 */

/** Minutes after the round in which a tracker is still on its way back to the shop. */
const RETURN = 20;
/** Minutes without news from a tracker on the course. */
const SILENT = 10;
/** Percent. */
const LOW = 20;
/** How many groups to offer when a tracker is handed out. */
const OFFER = 8;

/**
 * Who has a tracker and how it is doing. The log decides who has it. After the
 * round the group no longer counts once the store says that it is back.
 * @param {TrackerInfo} x @param {Board} board @param {boolean} [today] the board shows today
 * @returns {TrackerState}
 */
export function trackerState(x, board, today = true) {
  const low = x.battery !== null && x.battery < LOW && !x.charging;
  const holder = today ? board.groups.find(v => v.group.tracker === x.id) ?? null : null;
  const done = holder !== null && holder.hole === null && holder.state !== 'booked' && holder.state !== 'late';
  if (!holder || (done && x.group !== holder.id)) return { key: x.charging ? 'charging' : 'ready', low, carrier: null };
  if (done) return { key: board.now - holder.finishAt > RETURN * MINUTE ? 'missing' : 'back', low, carrier: holder };
  if (holder.hole === null) return { key: 'given', low, carrier: holder };
  return { key: x.heardAt === null || board.now - x.heardAt > SILENT * MINUTE ? 'silent' : 'out', low, carrier: holder };
}

/** Trackers that can be handed out now, the fullest battery first. @param {TrackerInfo[]} trackers @param {Board} board */
export const freeTrackers = (trackers, board) => trackers.filter(x => trackerState(x, board).carrier === null).sort((a, b) => Number((a.battery ?? 100) < LOW) - Number((b.battery ?? 100) < LOW) || (b.battery ?? 0) - (a.battery ?? 0));

/** @param {ViewProps} p */
export function TrackersView(p) {
  const { store, board } = p;
  const [dialog, setDialog] = useState(/** @type {{what: 'name'|'forget', tracker: TrackerInfo}|null} */ (null));
  if (!store.trackers.length) return html`<${NoTrackers} store=${store} />`;

  const all = store.trackers.map(x => ({ x, s: trackerState(x, board, store.isToday) }));
  const count = (/** @type {TrackerState['key'][]} */ ...keys) => all.filter(({ s }) => keys.includes(s.key)).length;
  const low = all.filter(({ s }) => s.low).length, missing = count('missing'), silent = count('silent');
  const problem = (/** @type {TrackerState} */ s) => (s.key === 'missing' ? 0 : s.key === 'silent' ? 1 : s.low ? 2 : 3);
  const tee = (/** @type {TrackerState} */ s) => s.carrier?.group.tee ?? 0;
  const parts = [
    { title: t('Needs attention'), list: all.filter(({ s }) => problem(s) < 3).sort((a, b) => problem(a.s) - problem(b.s)) },
    { title: t('With a group'), list: all.filter(({ s }) => problem(s) === 3 && s.carrier).sort((a, b) => tee(a.s) - tee(b.s)) },
    { title: t('In the shop'), list: all.filter(({ s }) => problem(s) === 3 && !s.carrier).sort((a, b) => Number(a.s.key === 'charging') - Number(b.s.key === 'charging')) },
  ].filter(part => part.list.length);
  return html`
    <${PrintHead} course=${p.course} title=${t('Trackers')} />
    <dl class="stats panel tracker-stats">
      <div><dt>${t('Out on the course')}</dt><dd>${count('out', 'silent')}<small>${t('of {n}', { n: all.length })}</small></dd><p>${silent ? n(silent, '1 of them is silent', '{n} of them are silent') : count('given') ? n(count('given'), '1 handed out, not teed off', '{n} handed out, not teed off') : count('out') ? t('All of them can be heard') : t('No group carries one')}</p></div>
      <div><dt>${t('Ready')}</dt><dd>${all.filter(({ s }) => s.key === 'ready' && !s.low).length}</dd><p>${t('In the shop')}</p></div>
      <div><dt>${t('Charging')}</dt><dd>${count('charging')}</dd><p>${t('In the shop')}</p></div>
      <div class=${cx(missing > 0 && 'alarm')}><dt>${t('Not returned')}</dt><dd>${missing}</dd><p>${n(count('back'), '1 on its way back', '{n} on their way back')}</p></div>
      <div class=${cx(low > 0 && 'alarm')}><dt>${t('Low battery')}</dt><dd>${low}</dd><p>${t('Below {p} percent', { p: LOW })}</p></div>
    </dl>
    ${!store.isToday && html`<p class="note tracker-note">${t('This screen shows the trackers as they are now. Go back to today to see who has them.')}</p>`}
    ${parts.map(part => html`
      <section class="tracker-part" key=${part.title}>
        <h2>${part.title} <span class="muted">${part.list.length}</span></h2>
        <ul class="tracker-grid">${part.list.map(({ x, s }) => html`<${Tile} key=${x.id} ...${p} x=${x} s=${s} onDialog=${setDialog} />`)}</ul>
      </section>`)}
    ${dialog?.what === 'name' && html`<${NameDialog} store=${store} tracker=${dialog.tracker} onClose=${() => setDialog(null)} />`}
    ${dialog?.what === 'forget' && html`<${ForgetDialog} store=${store} tracker=${dialog.tracker} onClose=${() => setDialog(null)} />`}`;
}

/** @param {TrackerState} s @returns {{tone: 'ok'|'warn'|'bad'|'', text: string}} */
function wordsFor({ key, low }) {
  switch (key) {
    case 'missing': return { tone: 'bad', text: t('Not returned') };
    case 'silent': return { tone: 'bad', text: t('Silent') };
    case 'out': return low ? { tone: 'bad', text: t('Battery low') } : { tone: 'ok', text: t('On the course') };
    case 'given': return low ? { tone: 'bad', text: t('Battery low') } : { tone: '', text: t('Handed out') };
    case 'back': return { tone: '', text: t('Coming back') };
    case 'charging': return { tone: '', text: t('Charging') };
    default: return low ? { tone: 'bad', text: t('Needs a charger') } : { tone: '', text: t('Ready') };
  }
}

/** @param {ViewProps & {x: TrackerInfo, s: TrackerState, onDialog: (d: {what: 'name'|'forget', tracker: TrackerInfo}) => void}} p */
function Tile({ x, s, board, course, store, readOnly, onPick, onDialog }) {
  const { tone, text } = wordsFor(s), v = s.carrier;
  const ago = x.heardAt === null ? null : (board.now - x.heardAt) / MINUTE;
  const detail = !v ? '' : s.key === 'missing' || s.key === 'back'
    ? (v.state === 'finished' ? (board.now - v.finishAt < MINUTE ? t('finished just now') : t('finished {time} ago', { time: span((board.now - v.finishAt) / MINUTE) })) : v.state === 'left' ? t('left {time} ago', { time: span((board.now - v.finishAt) / MINUTE) }) : t('did not turn up'))
    : v.hole === null ? t('tee time {time}', { time: clock(v.group.tee, course.tz) }) : t('hole {hole}', { hole: course.holes[v.hole].label });
  const write = store.isToday && !readOnly;
  // Out with a group, heard lately, battery fine: two lines are enough.
  const calm = v !== null && (s.key === 'out' || s.key === 'given') && !s.low && store.kind !== 'server', news = ago === null || ago > 5;
  const takeBack = write && html`<button class=${cx('btn small', s.key !== 'missing' && s.key !== 'back' && 'quiet')} type="button" onClick=${() => take(x, store)}>${t('Take back')}</button>`;
  return html`
    <li class=${cx('tracker-tile panel', tone === 'bad' && 'bad')}>
      <div class="tracker-top"><h3>${x.label}</h3><${Battery} level=${x.battery} low=${s.low} charging=${!!x.charging} /></div>
      ${s.key !== 'out' || s.low ? html`<div><${Chip} tone=${tone}>${text}<//></div>` : ''}
      ${v && html`<p class="tracker-who"><button type="button" class="link" onClick=${() => onPick(v.id)}>${nameOf(v)}</button><small>${detail}</small>${calm && takeBack}</p>`}
      ${(news || !calm) && html`<div class="tracker-end"><small>${!news ? '' : ago === null ? t('Never heard from') : ago < 1.5 ? t('Heard just now') : ago < 60 ? t('Heard {time} ago', { time: span(ago) }) : ago < 720 ? t('Heard at {time}', { time: clock(/** @type {number} */ (x.heardAt), course.tz) }) : t('Heard {date}', { date: shortDay(/** @type {number} */ (x.heardAt), course.tz) })}</small>
        <span>${write && !calm && (v ? takeBack : s.low ? html`<small>${t('Put it on the charger')}</small>` : html`<${GiveMenu} x=${x} board=${board} course=${course} store=${store} />`)}
        ${write && store.kind === 'server' && html`<${Menu} className="btn icon small quiet" label=${html`<${Icon} name="more" />`} title=${t('More for {name}', { name: x.label })} items=${[
          { text: t('Rename'), icon: 'edit', onClick: () => onDialog({ what: 'name', tracker: x }) },
          { text: t('Forget this tracker'), icon: 'trash', onClick: () => onDialog({ what: 'forget', tracker: x }) },
        ]} />`}</span></div>`}
    </li>`;
}

/** "Jun 13" @param {number} ms @param {string} tz */
const shortDay = (ms, tz) => new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', timeZone: tz }).format(ms);

/** @param {{level: number|null, low: boolean, charging: boolean}} p */
const Battery = ({ level, low, charging }) => (level === null ? html`<span class="muted small">${t('Battery not known')}</span>` : html`
  <span class=${cx('tracker-battery', low && 'low')} title=${charging ? t('{p} percent, charging', { p: level }) : t('{p} percent', { p: level })}><i aria-hidden="true"><b style=${{ width: `${level}%` }}></b></i>${level}%</span>`);

/** Groups that are about to start and have nothing yet. @param {{x: TrackerInfo, board: Board, course: import('../../core/types.d.ts').Course, store: ViewProps['store']}} p */
function GiveMenu({ x, board, course, store }) {
  const soon = board.groups.filter(v => !v.group.tracker && (v.state === 'booked' || v.state === 'late' || (v.hole !== null && v.pos < 1))).sort((a, b) => a.group.tee - b.group.tee).slice(0, OFFER);
  if (!soon.length) return null;
  return html`<${Menu} className="btn small" label=${html`${t('Give to')}<${Icon} name="down" size=${13} />`} title=${t('Give {name} to a group', { name: x.label })}
    items=${soon.map(v => ({ text: t('{time} {name}', { time: clock(v.group.tee, course.tz), name: nameOf(v) }), onClick: () => {
      const id = store.record({ type: 'tracker.give', group: v.id, tracker: x.id });
      toast(t('{name} has {tracker}', { name: nameOf(v), tracker: x.label }), () => store.undo(id));
    } }))} />`;
}

/** @param {TrackerInfo} x @param {ViewProps['store']} store */
function take(x, store) {
  const id = store.record({ type: 'tracker.take', tracker: x.id });
  toast(t('{tracker} is back in the shop', { tracker: x.label }), () => store.undo(id));
}

/** Ask the server and stay open with a sentence when it says no. @param {() => void} onClose */
function useRequest(onClose) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (/** @type {() => Promise<void>} */ job, /** @type {string} */ done) => {
    setBusy(true);
    try { await job(); toast(done); onClose(); } catch (e) { setError(e instanceof Error ? said(e.message) : String(e)); setBusy(false); }
  };
  return { busy, error, setError, send };
}

/** @param {{store: ViewProps['store'], tracker: TrackerInfo, onClose: () => void}} p */
function NameDialog({ store, tracker, onClose }) {
  const [label, setLabel] = useState(tracker.label);
  const { busy, error, setError, send } = useRequest(onClose);
  const save = (/** @type {Event} */ e) => {
    e.preventDefault();
    if (!label.trim()) { setError(t('Type a name, for example Clip 7.')); return; }
    void send(() => /** @type {ServerStore} */ (store).labelTracker(tracker.id, label.trim()), t('Renamed to {name}', { name: label.trim() }));
  };
  return html`<${Dialog} narrow title=${t('Rename {name}', { name: tracker.label })} onClose=${onClose}>
    <form class="stack" onSubmit=${save}>
      <${Field} label=${t('Name')} error=${error} hint=${t('Write the same name on the device. It sends its position as {id}.', { id: tracker.id })}>${(/** @type {string} */ id) => html`<input id=${id} value=${label} maxlength="40" autofocus autocomplete="off" onInput=${(/** @type {any} */ e) => setLabel(e.target.value)} />`}<//>
      <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn main" type="submit" disabled=${busy}>${t('Save the name')}</button></div>
    </form><//>`;
}

/** @param {{store: ViewProps['store'], tracker: TrackerInfo, onClose: () => void}} p */
function ForgetDialog({ store, tracker, onClose }) {
  const { busy, error, send } = useRequest(onClose);
  return html`<${Dialog} narrow title=${t('Forget {name}?', { name: tracker.label })} onClose=${onClose}>
    <p>${t('It disappears from this list. If the device sends a position again, it comes back under the name {id}.', { id: tracker.id })}</p>
    ${error && html`<p class="error" role="alert">${error}</p>`}
    <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Keep it')}</button>
      <button class="btn danger main" type="button" disabled=${busy} onClick=${() => send(() => /** @type {ServerStore} */ (store).forgetTracker(tracker.id), t('{name} is forgotten', { name: tracker.label }))}>${t('Forget this tracker')}</button></div><//>`;
}

/** What live positions are, and what they take. @param {{store: ViewProps['store']}} p */
const NoTrackers = ({ store }) => html`
  <section class="panel tracker-intro">
    <h2>${t('See where groups are without driving there')}</h2>
    <p>${t('A tracker rides along with a group and sends its position about once a minute. The board then knows the hole for certain, and falls back on what your staff note when a tracker is silent. Trackers are optional: everything else works without them.')}</p>
    <h3>${t('What a course needs')}</h3>
    <ul>
      <li><${Icon} name="phone" size=${20} /><div><b>${t('A device for each group')}</b><p>${t('An old phone with the free Traccar Client app, or a GPS tracker from a shop. The devices belong to the course. Golfers install nothing.')}</p></div></li>
      <li><${Icon} name="link" size=${20} /><div><b>${t('The free server')}</b><p>${store.kind === 'server' ? t('You already have it.') : t('It receives the positions and shares the board between the shop and the marshals. Right now everything stays in this browser, where a tracker cannot send to.')}</p></div></li>
      <li><${Icon} name="map" size=${20} /><div><b>${t('A map of the holes')}</b><p>${t('It turns a position into a hole. You can take it from OpenStreetMap.')}</p></div></li>
    </ul>
    <a class="btn main" href="#/settings/trackers">${t('Set up trackers')}</a>
  </section>`;
