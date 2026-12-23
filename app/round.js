// The page a golfer opens with the code from the pro shop: share the position of
// this phone for one round, and see how far it is to the green. No app, no
// account, no name. While the page is closed or the screen is off, nothing is sent.
// @ts-check
import { clock, flow, listed, n, said, t, useLanguage } from './lang.js';
import { Icon, cx, html, render, useEffect, useLayoutEffect, useMemo, useRef, useState } from './ui.js';
import { Walk } from './walk.js';

/** @typedef {import('../core/types.d.ts').OpenTime} OpenTime */
/** @typedef {import('../core/types.d.ts').Round} Round */
/** @typedef {{course: string, color: string|null, logo: string|null, tz: string}} Club */

/**
 * What stays when the page is closed, so that the round goes on: the key of this phone and the last place.
 * `stopped`: the golfer has stopped sharing, but the pro shop has not heard it yet.
 * @typedef {{key: string, until: number, mark: string, place: import('./walk.js').Place|null, stopped?: boolean}} Held
 */
const HELD = 'tee-sheepa:round';
/** After this long the server has forgotten every phone of that day. */
const DAY = 24 * 60 * 60_000;
/** Milliseconds between two tries to have the last position deleted. */
const TRY_AGAIN = 3000;
/** Milliseconds until the server is asked again whether the round is over, when the clock of the phone says so. */
const ASK_AGAIN = 10 * 60_000;
/** The same for a browser that keeps nothing, as long as the page is open. Without the key nobody could have the position deleted. @type {Held|null} */
let inPage = null;
const held = {
  /** @returns {Held|null} */
  read() {
    let h = inPage;
    try { h = JSON.parse(localStorage.getItem(HELD) ?? 'null') ?? inPage; } catch { /* blocked */ }
    return h && h.until + DAY > Date.now() ? h : null; // not only until the end: a storm moves it, and only the server knows
  },
  /** @param {Held|null} h */
  write(h) {
    inPage = h;
    try { if (h) localStorage.setItem(HELD, JSON.stringify(h)); else localStorage.removeItem(HELD); } catch { /* blocked or full */ }
  },
};

/** The server said no. `status` is 0 when it did not answer at all. */
class No extends Error {
  /** @param {number} status @param {string} text */
  constructor(status, text) { super(text); this.status = status; }
}

/** @param {string} method @param {string} path @param {{key?: string, body?: object}} [more] @returns {Promise<any>} */
async function ask(method, path, { key, body } = {}) {
  let res;
  try {
    res = await fetch(`api/${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(15_000) }); // iPhones know it from iOS 16 on
  } catch { throw new No(0, t('There is no connection. Try again in a moment.')); }
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new No(res.status, typeof answer?.error === 'string' ? said(answer.error) : t('The server has a problem (error {status}).', { status: res.status }));
  return answer;
}

/** The same questions for the demo, which has no server. @param {string} [wanted] */
async function demoApi(wanted) {
  const demo = (await import('../demo/round.js')).demoRound(wanted);
  const { course } = demo;
  return {
    times: async () => ({ course: course.name, color: course.brand?.color ?? null, logo: course.brand?.logo ?? null, tz: course.tz, times: demo.times }),
    join: async (/** @type {string} */ group) => ({ key: '', ...demo.round(group) }),
    resume: async () => null, here: async () => null, leave: async () => {}, watch: demo.watch, demo: true,
  };
}
/** @param {string} code */
const realApi = code => ({
  times: () => ask('POST', 'round', { body: { code } }),
  join: (/** @type {string} */ group) => ask('POST', 'round', { body: { code, group } }),
  resume: (/** @type {string} */ key) => ask('GET', 'round', { key }),
  here: (/** @type {string} */ key, /** @type {object[]} */ points) => ask('POST', 'round/here', { key, body: { points } }),
  leave: (/** @type {string} */ key) => ask('DELETE', 'round', { key }),
  watch: watchPhone, demo: false,
});
/** @typedef {ReturnType<typeof realApi>} Api */

/** The position of this phone, again and again, while the page is open. @param {Round} _round @param {(fix: import('./walk.js').Fix) => void} take @param {(why: 'denied'|'none') => void} [fail] */
function watchPhone(_round, take, fail) {
  if (!navigator.geolocation) { fail?.('none'); return () => {}; }
  const id = navigator.geolocation.watchPosition(
    p => take({ at: Date.now(), point: [p.coords.longitude, p.coords.latitude], accuracy: p.coords.accuracy }),
    e => fail?.(e.code === e.PERMISSION_DENIED ? 'denied' : 'none'), { enableHighAccuracy: true, maximumAge: 5000, timeout: 30_000 });
  return () => navigator.geolocation.clearWatch(id);
}

/** @param {{api: Api, wanted: string|undefined}} p */
function App({ api, wanted }) {
  const [club, setClub] = useState(/** @type {Club|null} */ (null));
  const [times, setTimes] = useState(/** @type {OpenTime[]|null} */ (null));
  const [picked, pick] = useState(/** @type {string|null} */ (wanted ?? null));
  const [play, setPlay] = useState(/** @type {{key: string, round: Round, place: import('./walk.js').Place|null}|null} */ (null));
  const [end, setEnd] = useState(/** @type {Why|''} */ (''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** The demo must not touch the round this phone may really be in. @param {Held|null} h */
  const keep = h => { if (!api.demo) held.write(h); };
  const load = async () => {
    setError('');
    const before = api.demo ? null : held.read();
    if (before?.stopped && !await leave(before.key)) { setEnd('stopping'); return; }
    if (before && !before.stopped) {
      try {
        const round = await api.resume(before.key);
        // The code of another group: they had chosen the wrong time.
        if (wanted && wanted !== round.id && await leave(before.key)) { void load(); return; }
        setClub(round);
        setPlay({ key: before.key, round, place: round.mark === before.mark ? before.place : null });
        return;
      } catch (e) {
        if (/** @type {No} */ (e).status !== 410) { setError(/** @type {No} */ (e).message); return; }
        keep(null);
      }
    }
    try { const a = await api.times(); setClub(a); setTimes(a.times); } catch (e) { setError(/** @type {No} */ (e).message); }
  };
  useEffect(() => { void load(); }, []);

  const group = times?.find(x => x.id === picked) ?? null;
  const join = async () => {
    if (!group) return;
    setBusy(true);
    setError('');
    try {
      const { key, ...round } = await api.join(group.id);
      keep({ key, until: round.until, mark: round.mark, place: null });
      setPlay({ key, round, place: null });
    } catch (e) { setError(/** @type {No} */ (e).message); }
    setBusy(false);
  };
  /** Tell the pro shop to forget this phone. False while there is no signal. @param {string} key */
  const leave = async key => {
    try { await api.leave(key); } catch (e) { if (/** @type {No} */ (e).status !== 410) return false; }
    keep(null);
    return true;
  };
  /** Stop sharing. The key is needed until the server has answered, or nobody could delete the position any more. True when it has. */
  const stop = async () => {
    const { key = '', round } = play ?? {};
    setPlay(null);
    if (round) keep({ key, until: round.until, mark: round.mark, place: null, stopped: true });
    return leave(key);
  };
  /** @param {'over'|'stopped'} why  over: the server has said so, and has deleted the position */
  const finish = async why => {
    if (why === 'over') { keep(null); setPlay(null); setEnd('over'); return; }
    setEnd('stopping');
    if (await stop()) setEnd('stopped');
  };
  /** Back to the list of tee times. */
  const change = async () => {
    pick(null);
    setTimes(null);
    if (await stop()) void load(); else setEnd('stopping');
  };
  useLayoutEffect(() => {
    if (end !== 'stopping') return;
    let busy = false;
    const again = async () => {
      if (busy) return;
      busy = true;
      const h = held.read();
      if (!h || await leave(h.key)) setEnd('stopped');
      busy = false;
    };
    // The first request after "online" often fails, because the phone is still connecting.
    const timer = setInterval(again, TRY_AGAIN);
    addEventListener('online', again);
    return () => { clearInterval(timer); removeEventListener('online', again); };
  }, [end]);
  /** The pro shop has changed the tee time or the holes of the group. */
  const renew = async () => {
    if (!play) return;
    try { const round = await api.resume(play.key); setPlay({ key: play.key, round, place: round.mark === play.round.mark ? held.read()?.place ?? null : null }); } catch { /* the next position asks again */ }
  };

  return html`<div class="round tint" style=${{ '--brand': club?.color ?? '' }}>
    <header>${club?.logo && html`<img src=${club.logo} alt="" />`}<strong>${club?.course ?? 'Tee-SheePa'}</strong>${api.demo && html`<span>${t('Demo')}</span>`}</header>
    <main>${end ? html`<${End} why=${end} />`
      : play ? html`<${Playing} key=${play.round.mark} api=${api} play=${play} onEnd=${finish} onChange=${renew} onWrong=${change} />`
      : error && !times ? html`<section class="card"><h1>${t('This did not work')}</h1><p>${error}</p><button class="btn main" type="button" onClick=${load}>${t('Try again')}</button></section>`
      : !times || !club ? html`<p class="opening" role="status"><i class="spin"></i>${t('One moment')}</p>`
      : group ? html`<${Consent} group=${group} tz=${club.tz} busy=${busy} error=${error} onYes=${join} onBack=${times.length > 1 ? () => pick(null) : null} />`
      : html`<${Times} times=${times} tz=${club.tz} onPick=${pick} />`}</main>
  </div>`;
}

/** Times only: nobody should read from this list who plays today. @param {{times: OpenTime[], tz: string, onPick: (id: string) => void}} p */
function Times({ times, tz, onPick }) {
  if (!times.length) return html`<section class="card"><h1>${t('No tee time right now')}</h1><p>${t('You can connect from two hours before your tee time. Ask in the pro shop if something is missing here.')}</p></section>`;
  const twoTees = new Set(times.map(x => x.hole)).size > 1;
  return html`<section class="card"><h1>${t('Which tee time is yours?')}</h1>
    <ul class="times">${times.map(x => html`<li key=${x.id}><button type="button" onClick=${() => onPick(x.id)}><b>${clock(x.tee, tz, true)}</b><span>${listed([n(x.size, '1 player', '{n} players'), twoTees && t('hole {hole}', { hole: x.hole })])}</span><${Icon} name="right" size=${18} /></button></li>`)}</ul></section>`;
}

/** What is shared, with whom, until when. Before the browser asks. @param {{group: OpenTime, tz: string, busy: boolean, error: string, onYes: () => void, onBack: (() => void)|null}} p */
const Consent = ({ group, tz, busy, error, onYes, onBack }) => html`
  <section class="card consent"><p class="mine"><b>${clock(group.tee, tz, true)}</b> ${n(group.size, '1 player', '{n} players')}${onBack && html`<button class="link" type="button" onClick=${onBack}>${t('Not yours?')}</button>`}</p>
    <h1>${t('Share your position for this round?')}</h1>
    <p>${t('The pro shop sees where your group is and can help when play is held up. You see how far it is to every green.')}</p>
    <ul class="promises">
      <li><${Icon} name="map" /><span><b>${t('Only on the course.')}</b> ${t('Away from it, your position does not leave this phone.')}</span></li>
      <li><${Icon} name="clock" /><span><b>${t('Only for this round.')}</b> ${t('It ends by itself after the last hole. You can stop it at any time.')}</span></li>
      <li><${Icon} name="trash" /><span><b>${t('No name, no exact trail.')}</b> ${t('Only your latest position is there, and it is deleted with the round. What stays is when your group was on which hole, and how far along it.')}</span></li></ul>
    ${error && html`<p class="note bad" role="alert">${error}</p>`}
    <button class="btn main big" type="button" disabled=${busy} onClick=${onYes}>${t('Share my position')}</button>
    <p class="small muted center">${t('You would rather not? Just close this page.')}</p></section>`;

/** @param {{api: Api, play: {key: string, round: Round, place: import('./walk.js').Place|null}, onEnd: (why: 'over'|'stopped') => void, onChange: () => void, onWrong: () => void}} p */
function Playing({ api, play, onEnd, onChange, onWrong }) {
  const { key, round } = play;
  const [, tick] = useState(0);
  const [trouble, setTrouble] = useState(/** @type {''|'denied'|'none'} */ (''));
  /** A hole the golfer chose, until they walk to another one. @type {[{i: number, from: number}|null, (v: {i: number, from: number}|null) => void]} */
  const [chosen, choose] = useState(/** @type {{i: number, from: number}|null} */ (null));
  const walk = useMemo(() => new Walk(round, async points => {
    const now = await api.here(key, points);
    if (now && now.mark !== round.mark) onChange();
    return now;
  }, play.place), []), kept = useRef(play.place);
  useEffect(() => {
    let stop = () => {}, open = true, asked = 0;
    const take = async (/** @type {import('./walk.js').Fix} */ fix) => {
      if (!api.demo && Date.now() > Math.max(walk.until, asked + ASK_AGAIN)) {
        // That was the latest end this page knows of. A storm may have moved it, so the server is asked before anything is sent.
        asked = Date.now();
        try { const now = await api.resume(key); if (now) walk.hear(now); } catch (e) { if (open) onEnd(/** @type {No} */ (e).status === 410 ? 'over' : 'stopped'); }
        return;
      }
      setTrouble('');
      let over = false;
      try { await walk.take(fix); } catch (e) { over = /** @type {No} */ (e).status === 410; }
      if (!open) return; // the golfer has stopped while this was on its way, and nothing may undo that
      if (over) { onEnd('over'); return; }
      if (!api.demo && walk.place !== kept.current) held.write({ key, until: walk.until, mark: round.mark, place: kept.current = walk.place });
      tick(x => x + 1);
    };
    // Some phones stop looking while the page is in the background, so it starts again when it is opened.
    const begin = () => { stop(); if (!document.hidden) { walk.wake(); tick(x => x + 1); } stop = document.hidden ? () => {} : api.watch(round, take, why => { setTrouble(why); tick(x => x + 1); }); };
    const online = () => { walk.deliver().catch(() => {}).then(() => tick(x => x + 1)); };
    begin();
    document.addEventListener('visibilitychange', begin);
    addEventListener('online', online);
    return () => { open = false; stop(); document.removeEventListener('visibilitychange', begin); removeEventListener('online', online); };
  }, []);

  const i = chosen && chosen.from === walk.hole ? chosen.i : walk.hole, hole = round.holes[i], far = walk.toGreen(i);
  const go = (/** @type {number} */ d) => choose({ i: (i + d + round.holes.length) % round.holes.length, from: walk.hole });
  const yards = round.units === 'yd', long = (/** @type {number} */ m) => Math.round(yards ? m / 0.9144 : m);
  const state = walk.lost ? t('No signal. Your position is sent when it is back.') : trouble === 'none' ? t('This phone does not know where it is right now.')
    : !walk.sentAt ? play.place ? t('Connected with the pro shop.') : t('Connected with the pro shop. Nothing is shared yet.') : walk.away ? t('You are not on the course, so nothing new is sent.')
    : t('The pro shop sees your group on hole {hole}.', { hole: round.holes[walk.hole].label });
  if (trouble === 'denied') return html`<${Denied} onStop=${() => onEnd('stopped')} />`;
  return html`
    ${walk.stop !== null && html`<p class="note warn stopped" role="alert"><b>${walk.stop ? t('{name}: {value}', { name: t('Play is stopped'), value: said(walk.stop) }) : t('Play is stopped')}</b></p>`}
    <section class="card green">
      <div class="hole"><button class="btn icon" type="button" aria-label=${t('The hole before')} onClick=${() => go(-1)}><${Icon} name="left" size=${22} /></button>
        <div><h1>${t('Hole {hole}', { hole: hole.label })}</h1><p>${!hole.length ? t('Par {par}', { par: hole.par }) : t(yards ? 'Par {par}, {length} yards' : 'Par {par}, {length} meters', { par: hole.par, length: hole.length })}</p></div>
        <button class="btn icon" type="button" aria-label=${t('The hole after')} onClick=${() => go(1)}><${Icon} name="right" size=${22} /></button></div>
      ${far ? html`<p class="far"><b>${long(far.middle)}</b><span>${yards ? t('yards to the middle of the green') : t('meters to the middle of the green')}</span></p>
          ${far.front !== null && far.back !== null && html`<dl><div><dt>${t('Front|of the green')}</dt><dd>${long(far.front)}</dd></div><div><dt>${t('Back|of the green')}</dt><dd>${long(far.back)}</dd></div></dl>`}`
        : html`<p class="far none"><span>${walk.vague && !walk.fix ? t('This phone only gives a rough position. Go outside, and allow the precise location for this page.') : !walk.fix ? t('Looking for your position. That can take a moment outdoors.') : walk.away ? t('You are not on the course. Nothing is shared until you are.') : t('You are not near this hole.')}</span></p>`}
    </section>
    <section class="card share">
      <p class="mine"><b>${clock(round.tee, round.tz, true)}</b> ${n(round.size, '1 player', '{n} players')}<button class="link" type="button" onClick=${onWrong}>${t('Not yours?')}</button></p>
      <p class=${cx('state', walk.lost && 'warn', !walk.sentAt && 'quiet')} role="status"><i></i><span>${state}</span></p>
      <${KeepOn} />
      <p class="small muted">${flow([t('Look at this page now and then. With the screen off the phone sends nothing.'), t('It ends at {time} at the latest.', { time: clock(walk.until, round.tz, true) })])}</p>
      <button class="btn" type="button" onClick=${() => onEnd('stopped')}>${t('Stop sharing')}</button>
    </section>`;
}

/** For a phone in the holder of a cart. */
function KeepOn() {
  const [on, set] = useState(false);
  const lock = useRef(/** @type {any} */ (null));
  const able = 'wakeLock' in navigator;
  useEffect(() => {
    if (!on) return;
    const take = async () => { try { if (!document.hidden) lock.current = await /** @type {any} */ (navigator).wakeLock.request('screen'); } catch { set(false); } };
    void take();
    document.addEventListener('visibilitychange', take);
    return () => { document.removeEventListener('visibilitychange', take); void lock.current?.release(); };
  }, [on]);
  return able ? html`<label class="check"><input type="checkbox" checked=${on} onChange=${(/** @type {any} */ e) => set(e.target.checked)} /><span>${t('Keep the screen on, for a phone in the cart holder')}</span></label>` : null;
}

/** @param {{onStop: () => void}} p */
const Denied = ({ onStop }) => html`<section class="card"><h1>${t('Your phone keeps its position to itself')}</h1>
  <p>${t('The browser was told not to share the position with this page. To change that, open the settings of the page (the symbol beside the address), allow the location, and load the page again.')}</p>
  <div class="row"><button class="btn main" type="button" onClick=${() => location.reload()}>${t('Load the page again')}</button><button class="btn" type="button" onClick=${onStop}>${t('No, thank you')}</button></div></section>`;

/** `stopping`: nothing is sent any more, but the pro shop has not heard yet that it has to forget the last position. @typedef {'over'|'stopped'|'stopping'} Why */
/** @param {{why: Why}} p */
const End = ({ why }) => html`<section class="card end" role="status">${why !== 'stopping' && html`<span class="done"><${Icon} name="check" size=${26} /></span>`}
  <h1>${why === 'over' ? t('Your round is over') : t('Sharing has stopped')}</h1>
  <p>${why === 'stopping' ? t('Nothing more is sent. Your last position is deleted as soon as there is a signal, so please leave this page open until then.') : t('Your position is deleted. Nothing more is sent from this phone.')}</p>
  ${why === 'over' && html`<p class="muted">${t('Thank you for helping to keep play moving.')}</p>`}
  ${why === 'stopped' && html`<button class="btn" type="button" onClick=${() => location.reload()}>${t('Share again')}</button>`}</section>`;

let own = '';
try { own = localStorage.getItem('tee-sheepa:language') ?? ''; } catch { /* the language of the phone */ }
await useLanguage(own || navigator.language.slice(0, 2));
document.title = t('Your round');
document.documentElement.dataset.theme = 'light'; // read in the sun
const [code, wanted] = decodeURIComponent(location.hash.slice(1)).split('.');
const api = code === 'demo' ? await demoApi(wanted) : realApi(code);
const page = /** @type {HTMLElement} */ (document.getElementById('round'));
page.replaceChildren(); // the turning circle of round.html
render(html`<${App} api=${api} wanted=${wanted} />`, page);
