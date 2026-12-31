// For the person in the cart, on a phone in the sun: where to go, what to say,
// and one tap for every group they pass. On a phone the first thing fills the screen, and the second is below it.
// @ts-check
import { isMapped } from '../../core/course.js';
import { nearestHole } from '../../core/geo.js';
import { flow, listed, said, t } from '../lang.js';
import { Chip, DESK, Icon, Logo, cx, html, toast, useEffect, useLayoutEffect, useMedia, useNextFocus, useRef, useState } from '../ui.js';
import { advice, afterVisit, callFacts, callTitle, cartText, nameOf, onTheWay, party, signed, span, stateOf } from '../words.js';
import { CalmHero, Hero, OtherCalls, calmFact, useTop, wayTo } from './hero.js';
import { VisitMenu } from './live.js';

/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('./live.js').ViewProps} ViewProps */

/** The hole the marshal is at. Phones throw a page away while it is in the pocket, so it is kept on the phone for the day. */
const HOLE = 'tee-sheepa:hole';
/** @param {string} day @param {number} holes */
function lastHole(day, holes) {
  try { const [d, h] = (localStorage.getItem(HOLE) ?? '').split(' '); return d === day && Number(h) < holes ? Number(h) : 0; } catch { return 0; }
}

/** @param {ViewProps} p */
export function MarshalView(p) {
  const { board, course, store } = p;
  const [hole, set] = useState(() => lastHole(store.today, course.holes.length));
  const go = (/** @type {number} */ h) => {
    const next = (h + course.holes.length) % course.holes.length;
    set(next);
    try { localStorage.setItem(HOLE, `${store.today} ${next}`); } catch { /* private window: it lasts as long as the page */ }
  };
  // The course is out there now, whatever day somebody looked at before.
  useEffect(() => { if (!store.isToday) void store.openDay(store.today); }, []);
  const calls = board.hold ? [] : board.calls.filter(c => c.stage !== 'snoozed');
  const top = useSteady(calls.filter(c => c.stage === 'new').map(c => ({ key: c.group, text: t('Hole {hole}: {what}', { hole: course.holes[c.hole].label, what: callTitle(c, board) }) })));
  const desk = useMedia(DESK);
  return html`
    <div class="marshal">
      ${!desk ? html`<div ref=${top}><${GoFirst} ...${p} calls=${calls} hole=${hole} onHole=${go} /></div>` : html`<section ref=${top} class="panel" aria-labelledby="go-title"><div class="panel-head"><h2 id="go-title">${t('Pace alerts')}</h2></div>
        ${board.hold ? html`<div class="marshal-go"><div class="spot warn"><${Icon} name="stop" size=${20} /></div><div><h3>${t('Play is suspended')}</h3><p class="muted">${said(board.hold.reason) || t('Wait for play to resume.')}</p></div></div>`
          : calls.length ? calls.map(c => html`<${GoCard} key=${c.group} call=${c} ...${p} onHole=${go} />`)
          : html`<div class="marshal-go"><div class="spot ok"><${Icon} name="check" size=${20} /></div><div><h3>${t('No action needed')}</h3><p class="muted">${t('Continue your route and record each group you pass.')}</p></div></div>`}
      </section>`}
      <section class="panel" aria-labelledby="here-title">
        <div class="stepper"><button class="btn icon" type="button" aria-label=${t('Previous hole')} onClick=${() => go(hole - 1)}><${Icon} name="left" size=${20} /></button>
          <div><h2 id="here-title">${t('I am at hole {hole}', { hole: course.holes[hole].label })}</h2><p class="muted small">${t('Par {par}, time par {m} min', { par: course.holes[hole].par, m: Math.round(course.holes[hole].mins) })}</p></div>
          <button class="btn icon" type="button" aria-label=${t('Next hole')} onClick=${() => go(hole + 1)}><${Icon} name="right" size=${20} /></button></div>
        ${isMapped(course) && html`<div class="find-me"><button class="btn small quiet" type="button" onClick=${() => findMe(course, go)}><${Icon} name="locate" size=${17} />${t('Locate me')}</button></div>`}
        <${Passing} key=${hole} ...${p} hole=${hole} />
      </section>
    </div>`;
}

/**
 * A new call pushes everything below it down, at any moment. The page follows, so
 * that the button under the thumb stays where it is, and a message says what is new.
 * @param {{key: string, text: string}[]} calls
 */
function useSteady(calls) {
  const top = useRef(/** @type {HTMLElement|null} */ (null)), before = useRef(/** @type {{height: number, keys: string[]}|null} */ (null));
  useLayoutEffect(() => {
    const height = top.current?.offsetHeight ?? 0, old = before.current;
    before.current = { height, keys: calls.map(c => c.key) };
    if (!old) return;
    const fresh = calls.find(c => !old.keys.includes(c.key));
    if (scrollY > 40 && height !== old.height) scrollBy({ top: height - old.height, behavior: 'instant' });
    if (fresh && scrollY > 40) toast(fresh.text, () => scrollTo({ top: 0 }), t('Show'));
  });
  return top;
}

/** Where to go now, how far it is, and one button for a thumb in a glove. What to say is wanted on arrival. @param {ViewProps & {calls: import('../../core/types.d.ts').Call[], hole: number, onHole: (h: number) => void}} p */
function GoFirst({ calls, board, course, store, act, onPick, onHole, hole, readOnly }) {
  const { top, others, bring } = useTop(calls), v = top && board.byId[top.group], isNew = top?.stage === 'new';
  const [box, press] = useNextFocus(`${top?.group} ${top?.stage}`);
  return html`<section class="calls" aria-labelledby="go-title"><h2 id="go-title" class="sr">${t('Pace alerts')}</h2>
    ${board.hold ? html`<${CalmHero} tone="warn" big=${html`<span class="hero-sign"><${Icon} name="stop" size=${64} /></span><p class="hero-hole"><small>${t('Suspended for')}</small><b class="long">${span((board.now - board.hold.from) / 60000)}</b></p>`} title=${t('Play is suspended')} text=${said(board.hold.reason) || t('Wait for play to resume.')} />`
      : top && v ? html`<${Hero} call=${top} board=${board} course=${course} live=${store.live} title=${nameOf(v)} far=${wayTo(v, course, store.live, hole)} onPick=${onPick} onHole=${onHole} doing=${box}
          actions=${!readOnly && top.stage !== 'visited' && html`${isNew ? html`<button class="btn main" type="button" onClick=${() => { press(); bring(v.id); act.send(v); }}>${t('Respond')}</button>` : html`<${VisitMenu} v=${v} act=${act} main />`}
            <div class="hero-less">${isNew && html`<${VisitMenu} v=${v} act=${act} quiet />`}</div>`}>
          ${!isNew && html`<p class="strong">${top.stage === 'sent' ? onTheWay(top, board) : afterVisit(top, board)}</p>`}
          ${top.stage !== 'sent' && html`<p>${flow(callFacts(top, board, course))}</p>`}
          ${top.stage !== 'visited' && html`<details class="hero-talk" key=${top.stage} open=${!isNew}><summary>${t('Suggested approach')}<${Icon} name="down" size=${18} /></summary><p>${top.kind === 'slow' ? advice(top.visits) : t('Ask the group on the green to wave up the group behind.')}</p></details>`}<//>`
      : html`<${CalmHero} big=${html`<${Logo} size=${84} />`} title=${t('No action needed')} text=${board.onCourse ? calmFact(board, course) : t('Continue your route and record each group you pass.')} />`}
    <${OtherCalls} calls=${others} board=${board} course=${course} bring=${bring} />
  </section>`;
}

/** @param {ViewProps & {call: import('../../core/types.d.ts').Call, onHole: (h: number) => void}} p */
function GoCard({ call, board, course, act, onPick, onHole, readOnly }) {
  const v = board.byId[call.group], busy = call.stage !== 'new';
  return html`<article class="marshal-go">
    <button type="button" class=${cx('spot', call.kind === 'slow' ? 'bad' : 'warn')} onClick=${() => onHole(call.hole)} aria-label=${t('Go to hole {hole}', { hole: course.holes[call.hole].label })}><small>${t('Hole')}</small>${course.holes[call.hole].label}</button>
    <div><h3><button type="button" class="link" onClick=${() => onPick(v.id)}>${nameOf(v)}</button></h3><p class="strong">${party(v)}</p>
      ${busy && html`<p class="note row done-note"><${Icon} name="marshal" size=${17} />${call.stage === 'sent' ? onTheWay(call, board) : afterVisit(call, board)}</p>`}
      <p>${flow(callFacts(call, board, course))}</p>
      ${call.stage !== 'visited' && html`<p class="note small">${call.kind === 'slow' ? advice(call.visits) : t('Ask the group on the green to wave up the group behind.')}</p>`}
      ${!readOnly && call.stage !== 'visited' && html`<div class="row">${call.stage === 'new' && html`<button class="btn main" type="button" onClick=${() => act.send(v)}>${t('Respond')}</button>`}<${VisitMenu} v=${v} act=${act} main=${call.stage === 'sent'} /></div>`}
    </div></article>`;
}

/** The next time this group plays or played the hole, as a step on its path. @param {GroupView} v @param {number} hole */
const stepOf = (v, hole) => v.path.reduce((best, h, i) => (h === hole && (best < 0 || Math.abs(i - v.pos) < Math.abs(best - v.pos)) ? i : best), -1);

/** @param {ViewProps & {hole: number}} p */
function Passing({ board, act, onPick, hole, readOnly }) {
  const [all, showAll] = useState(false);
  const out = board.groups.filter(v => v.hole !== null && stepOf(v, hole) >= 0);
  const near = out.filter(v => Math.abs(stepOf(v, hole) + 0.5 - v.pos) < 1.3).sort((a, b) => b.pos - a.pos);
  // Noting a group moves it. The rows stay in their places as long as the marshal
  // is at this hole, or the next tap on the same spot would note somebody else.
  const rows = useRef(/** @type {string[]} */ ([]));
  rows.current = [...rows.current.filter(id => out.some(v => v.id === id)), ...near.map(v => v.id).filter(id => !rows.current.includes(id))];
  const list = all ? out : rows.current.map(id => board.byId[id]);
  return html`
    ${list.length ? html`<ul class="passing">${list.map(v => {
      const i = stepOf(v, hole), { tone, text } = stateOf(v, board);
      return html`<li key=${v.id}>
        <button type="button" class="link who" onClick=${() => onPick(v.id)}><b>${nameOf(v)}</b><small>${listed([v.group.size, v.group.carts ? cartText(v).toLowerCase() : v.group.mode === 'walk' && t('walking')])}</small></button>
        <span class="how"><${Chip} tone=${tone}>${text}<//><small>${signed(v.over)} ${t('min')}</small></span>
        ${!readOnly && html`<div class="spots">${/** @type {[string, number][]} */ ([[t('Tee'), 0.05], [t('Fairway'), 0.5], [t('Green'), 0.9]]).map(([word, part]) => html`<button class="btn" type="button" onClick=${() => act.see(v, i, part)}>${word}</button>`)}</div>`}</li>`;
    })}</ul>` : html`<p class="muted panel-body">${t('No groups expected here right now.')}</p>`}
    ${out.length > list.length || all ? html`<div class="more-groups"><button class="btn small quiet" type="button" onClick=${() => showAll(!all)}>${all ? t('Show nearby groups only') : t('Record another group here')}</button></div>` : null}`;
}

/** One look at the position of this phone. It is not kept and not sent anywhere. @param {import('../../core/types.d.ts').Course} course @param {(hole: number) => void} go */
function findMe(course, go) {
  if (!navigator.geolocation) { toast(t('This phone is not sharing its location.')); return; }
  navigator.geolocation.getCurrentPosition(p => {
    const hit = nearestHole(course.holes, [p.coords.longitude, p.coords.latitude]);
    if (hit && hit.metres < 400) go(hit.hole); else toast(t('You are not on the course.'));
  }, () => toast(t('Location is unavailable. Select the hole with the arrows.')), { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
}
