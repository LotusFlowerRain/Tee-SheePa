// The page a golfer opens with the code from the pro shop: check in, share the
// position of this phone for one round, and see how far it is to the green. No app
// and no account. While the page is closed or the screen is off, nothing is sent,
// because no browser lets a page know where a phone in a pocket is.
// @ts-check
import { readKey } from './host.js';
import { clock, flow, n, said, t, useLanguage } from './lang.js';
import { Dialog, Icon, cx, html, render, useEffect, useLayoutEffect, useMemo, useRef, useState } from './ui.js';
import { Walk } from './walk.js';

/** @typedef {import('../core/types.d.ts').OpenTime} OpenTime */
/** @typedef {import('../core/types.d.ts').Round} Round */
/** @typedef {{course: string, color: string|null, logo: string|null, tz: string, time?: OpenTime|null}} Club */
/** What the pro shop calls this phone. @typedef {{number: number, name: string}} Tag */

/**
 * What stays when the page is closed, so that the round goes on: the key of this phone and the last place.
 * `stopped`: the golfer has stopped sharing, but the pro shop has not heard it yet. `wanted`: the code of one group that this phone has used.
 * @typedef {{key: string, until: number, mark: string, place: import('./walk.js').Place|null, stopped?: boolean, wanted?: string}} Held
 */
const HELD = 'tee-sheepa:round';
/** After this long the server has forgotten every phone of that day. */
const DAY = 24 * 60 * 60_000;
/** Milliseconds between two tries to have the last position deleted. */
const TRY_AGAIN = 3000;
/** Milliseconds after the start in which no round is over. */
const EARLY = 60 * 60_000;
/** Milliseconds for which the page says that the pro shop has entered the name, and after which it no longer asks in large letters for that. */
const WELCOME = 3 * 60_000, ASKED = 20 * 60_000;
/** Milliseconds until the server is asked again whether the round is over, when the clock of the phone says so. */
const ASK_AGAIN = 10 * 60_000;
/** The name a golfer typed the last time, so that they do not have to type it again. It never leaves the phone before they press the button. */
const NAME = 'tee-sheepa:name';
const myName = {
  read() { try { return localStorage.getItem(NAME) ?? ''; } catch { return ''; } },
  /** @param {string} name */
  write(name) { try { if (name) localStorage.setItem(NAME, name); else localStorage.removeItem(NAME); } catch { /* blocked or full */ } },
};
/** Milliseconds between two looks whether the pro shop has said who this is: often while they stand at the counter, then now and then. */
const LOOK = 4000, LOOK_LATER = 30_000, AT_COUNTER = 5 * 60_000;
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
    res = await fetch(`${server}api/${path}`, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout?.(15_000) }); // iPhones know it from iOS 16 on
  } catch { throw new No(0, t('No connection. Try again in a moment.')); }
  const answer = await res.json().catch(() => null);
  if (!res.ok) throw new No(res.status, typeof answer?.error === 'string' ? said(answer.error) : t('Server error ({status}).', { status: res.status }));
  return answer;
}

/** The same questions for the demo, which has no server. @param {string} [wanted] */
async function demoApi(wanted) {
  const demo = (await import('../demo/round.js')).demoRound(wanted);
  const { course } = demo;
  let joined = 0, called = '';
  return {
    club: async () => ({ course: course.name, color: course.brand?.color ?? null, logo: course.brand?.logo ?? null, tz: course.tz, time: demo.time }),
    join: async (/** @type {string} */ name) => { joined = Date.now(); called = name; return { key: '', ...demo.round(name, demo.time !== null) }; },
    resume: async () => demo.round(called, demo.time !== null || Date.now() - joined > 9000), here: async () => null, leave: async () => {}, watch: demo.watch, demo: true,
  };
}
/** @param {string} code */
const realApi = code => ({
  club: () => ask('POST', 'round', { body: { code, group: wanted } }),
  join: (/** @type {string} */ name) => ask('POST', 'round', { body: { code, group: wanted, name, join: true } }),
  resume: (/** @type {string} */ key) => ask('GET', 'round', { key }),
  here: (/** @type {string} */ key, /** @type {object[]} */ points, denied = false) => ask('POST', 'round/here', { key, body: { points, ...(denied ? { denied } : {}) } }),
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
  const [play, setPlay] = useState(/** @type {{key: string, tag: Tag, round: Round, place: import('./walk.js').Place|null, named?: number}|null} */ (null));
  const [end, setEnd] = useState(/** @type {Why|''} */ (''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const awake = useAwake(play !== null && end === '');

  /** The demo must not touch the round this phone may really be in. @param {Held} h */
  const keep = h => { if (!api.demo) held.write({ ...h, wanted: held.read()?.wanted }); };
  /** Yesterday's page may still be open beside today's. It must not take away the key of today. @param {string} key */
  const drop = key => { if (!api.demo && held.read()?.key === key) held.write(null); };
  const load = async () => {
    setError('');
    const before = api.demo ? null : held.read();
    if (before?.stopped && !await leave(before.key)) { setEnd('stopping'); return; }
    if (before && !before.stopped) {
      try {
        const round = await api.resume(before.key);
        // They have scanned the code of another group. The one they came with does not count: the pro shop may have moved them since.
        if (wanted && wanted !== round.id && wanted !== before.wanted && await leave(before.key)) { void load(); return; }
        setClub(round);
        setPlay({ key: before.key, tag: round, round, place: round.mark === before.mark ? before.place : null });
        return;
      } catch (e) {
        if (/** @type {No} */ (e).status !== 410) { setError(/** @type {No} */ (e).message); return; }
        drop(before.key);
      }
    }
    try { setClub(await api.club()); } catch (e) { setError(/** @type {No} */ (e).message); }
  };
  useEffect(() => { void load(); }, []);

  const join = async (/** @type {string} */ name) => {
    setBusy(true);
    setError('');
    try {
      const { key, ...round } = await api.join(name);
      if (!api.demo) myName.write(name);
      if (!api.demo) held.write({ key, until: round.until, mark: round.mark, place: null, wanted });
      setPlay({ key, tag: round, round, place: null });
    } catch (e) { setError(/** @type {No} */ (e).message); }
    setBusy(false);
  };
  /** Tell the pro shop to forget this phone. False while there is no signal. @param {string} key */
  const leave = async key => {
    try { await api.leave(key); } catch (e) { if (/** @type {No} */ (e).status !== 410) return false; }
    drop(key);
    return true;
  };
  const leaving = useRef('');
  /** Stop sharing. The key is needed until the server has answered, or nobody could delete the position any more. True when it has. */
  const stop = async () => {
    const { key = '', round } = play ?? {};
    setPlay(null);
    leaving.current = key;
    // Beside today's page yesterday's may be open. It must not take the place of today's key.
    if (round && (held.read()?.key ?? key) === key) keep({ key, until: round.until, mark: round.mark, place: null, stopped: true });
    return leave(key);
  };
  /** @param {'over'|'stopped'} why  over: the server has said so, and has deleted the position */
  const finish = async why => {
    if (why === 'over') {
      // Long before the round can be over, it was the pro shop that has disconnected this phone.
      const early = play !== null && Date.now() < play.round.start + EARLY;
      if (play) drop(play.key);
      setPlay(null);
      setEnd(early ? 'removed' : 'over');
      return;
    }
    setEnd('stopping');
    if (await stop()) setEnd('stopped');
  };
  useLayoutEffect(() => {
    if (end !== 'stopping') return;
    let busy = false;
    const again = async () => {
      if (busy) return;
      busy = true;
      const key = leaving.current || held.read()?.key;
      if (!key || await leave(key)) setEnd('stopped');
      busy = false;
    };
    // The first request after "online" often fails, because the phone is still connecting.
    const timer = setInterval(again, TRY_AGAIN);
    addEventListener('online', again);
    return () => { clearInterval(timer); removeEventListener('online', again); };
  }, [end]);
  /** The pro shop has said who this is, or has changed the tee time or the holes of the group. */
  const renew = async () => {
    if (!play) return;
    try {
      const round = await api.resume(play.key), same = round.mark === play.round.mark;
      if (same && round.name === play.tag.name) return;
      setPlay({ key: play.key, tag: round, round: same ? play.round : round, place: same ? play.place : null, named: play.round.id ? play.named : Date.now() });
    } catch (e) { if (/** @type {No} */ (e).status === 410) void finish('over'); /* anything else: the next look asks again */ }
  };

  return html`<div class=${cx('round tint', !end && !play && club && 'welcome')} style=${{ '--brand': club?.color ?? '' }}>
    <header>${club?.logo && html`<img src=${club.logo} alt="" />`}<strong>${club?.course ?? 'Tee-SheePa'}</strong>${api.demo && html`<span>${t('Demo')}</span>`}</header>
    <main>${end ? html`<${End} why=${end} />`
      : play ? html`<${Playing} key=${play.round.mark} api=${api} play=${play} onEnd=${finish} onChange=${renew} awake=${awake} />`
      : error && !club ? html`<section class="card"><h1>${t('Something went wrong')}</h1><p>${error}</p><button class="btn main" type="button" onClick=${load}>${t('Try again')}</button></section>`
      : !club ? html`<p class="opening" role="status"><i class="spin"></i>${t('Please wait')}</p>`
      : html`<${Consent} time=${club.time ?? null} tz=${club.tz} busy=${busy} error=${error} onYes=${join} />`}</main>
  </div>`;
}

/** What is shared, with whom, until when: in three lines above the button, and every word of it one tap away. Before the browser asks. @param {{time: OpenTime|null, tz: string, busy: boolean, error: string, onYes: (name: string) => void}} p */
function Consent({ time, tz, busy, error, onYes }) {
  const [name, setName] = useState(myName.read);
  return html`<form class="consent" onSubmit=${(/** @type {Event} */ e) => { e.preventDefault(); onYes(name.trim()); }}>
    ${time && html`<p class="mine"><b>${clock(time.tee, tz, true)}</b> ${n(time.size, '1 player', '{n} players')}</p>`}
    <h1>${t('Check in for your round')}</h1>
    <label class="field"><span class="label">${t('Your name')}</span><input value=${name} maxlength="60" autocomplete="name" enterkeyhint="done" placeholder=${t('Optional')} onInput=${(/** @type {any} */ e) => setName(e.target.value)} /></label>
    <ul class="promises">
      <li><${Icon} name="flag" />${t('Yardages to every green.')}</li>
      <li><${Icon} name="pin" />${t('The golf shop sees your position while this page is open.')}</li>
      <li><${Icon} name="trash" />${t('For this round only. Your name and position are deleted afterward.')}</li></ul>
    <details class="fine"><summary>${t('What is shared')}<${Icon} name="down" /></summary>
      <p>${t('Your phone will ask for your location. Tap Allow. You get yardages to every green, and the golf shop sees your position whenever this page is open.')}</p>
      <p><b>${t('Only on and around the course.')}</b> ${t('Away from the course, your position stays on this phone.')}</p>
      <p><b>${t('For this round only.')}</b> ${t('Location sharing ends automatically after the round. You can stop it at any time.')}</p>
      <p><b>${t('Deleted after the round.')}</b> ${t('Only course staff can see your name and latest position. Both are deleted when the round ends. The course keeps your group\'s hole times and progress on each hole.')}</p></details>
    <div class="send">${error && html`<p class="note bad" role="alert">${error}</p>`}
      <button class="btn main big" type="submit" disabled=${busy}>${t('Check in and share my location')}</button>
      <p class="small muted center">${flow([t('Your phone will ask for your location. Tap Allow.'), t('To decline, close this page.')])}</p></div></form>`;
}

/** @param {{api: Api, play: {key: string, tag: Tag, round: Round, place: import('./walk.js').Place|null, named?: number}, onEnd: (why: 'over'|'stopped') => void, onChange: () => void, awake: Awake}} p */
function Playing({ api, play, onEnd, onChange, awake }) {
  const { key, round, tag } = play, waits = round.id === '';
  const [, tick] = useState(0);
  const [trouble, setTrouble] = useState(/** @type {''|'denied'|'none'} */ (''));
  const [asking, setAsking] = useState(false), [opened] = useState(Date.now);
  /** A hole the golfer chose, until they walk to another one. @type {[{i: number, from: number}|null, (v: {i: number, from: number}|null) => void]} */
  const [chosen, choose] = useState(/** @type {{i: number, from: number}|null} */ (null));
  const walk = useMemo(() => new Walk(round, async points => {
    const now = await api.here(key, points);
    if (now && now.mark !== round.mark) onChange();
    return now;
  }, play.place), []), kept = useRef(play.place);
  useEffect(() => {
    let stop = () => {}, open = true, asked = 0, allowed = false;
    const take = async (/** @type {import('./walk.js').Fix} */ fix) => {
      if (!api.demo && Date.now() > Math.max(walk.until, asked + ASK_AGAIN)) {
        // That was the latest end this page knows of. A storm may have moved it, so the server is asked before anything is sent.
        asked = Date.now();
        try { const now = await api.resume(key); if (now) walk.hear(now); } catch (e) { if (open) onEnd(/** @type {No} */ (e).status === 410 ? 'over' : 'stopped'); }
        return;
      }
      setTrouble('');
      // After a refusal the pro shop hears that the location works now, also indoors, where the position is too rough to be sent.
      if (!allowed) { allowed = true; void api.here(key, []).catch(() => {}); }
      let over = false;
      try { await walk.take(fix); } catch (e) { over = /** @type {No} */ (e).status === 410; }
      if (!open) return; // the golfer has stopped while this was on its way, and nothing may undo that
      if (over) { onEnd('over'); return; }
      if (!api.demo && walk.place !== kept.current && held.read()?.key === key) held.write({ ...held.read(), key, until: walk.until, mark: round.mark, place: kept.current = walk.place });
      tick(x => x + 1);
    };
    // Some phones stop looking while the page is in the background, so it starts again when it is opened.
    const begin = () => { stop(); if (!document.hidden) { walk.wake(); choose(null); tick(x => x + 1); } stop = document.hidden ? () => {} : api.watch(round, take, why => { if (why === 'denied') void api.here(key, [], true).catch(() => {}); setTrouble(why); tick(x => x + 1); }); };
    const online = () => { walk.deliver().catch(() => {}).then(() => tick(x => x + 1)); };
    begin();
    document.addEventListener('visibilitychange', begin);
    addEventListener('online', online);
    return () => { open = false; stop(); document.removeEventListener('visibilitychange', begin); removeEventListener('online', online); };
  }, []);

  // The counter is often in a building and not on the course, so no position is sent that could bring an answer.
  useEffect(() => {
    if (!waits) return;
    const since = Date.now();
    let last = 0;
    const timer = setInterval(() => { const now = Date.now(); if (!document.hidden && now - last >= (now - since < AT_COUNTER ? LOOK : LOOK_LATER)) { last = now; onChange(); } }, 1000);
    return () => clearInterval(timer);
  }, [waits]);

  const i = chosen && chosen.from === walk.hole ? chosen.i : walk.hole, hole = round.holes[i], far = walk.toGreen(i);
  const go = (/** @type {number} */ d) => choose({ i: (i + d + round.holes.length) % round.holes.length, from: walk.hole });
  const yards = round.units === 'yd', long = (/** @type {number} */ m) => Math.round(yards ? m / 0.9144 : m);
  const state = walk.lost ? t('No signal. Your position will be sent when service returns.') : trouble === 'none' ? t('Location is currently unavailable.')
    : !walk.sentAt ? play.place ? t('Connected to the golf shop.') : t('Connected to the golf shop. Nothing is shared yet.') : walk.away ? t('You are away from the course. Location sharing is paused.')
    : waits ? t('The golf shop can see your position on the course.') : t('The golf shop can see your group on hole {hole}.', { hole: round.holes[walk.hole].label });
  if (trouble === 'denied') return html`<${Denied} number=${waits ? tag.number : 0} onStop=${() => onEnd('stopped')} />`;
  // Nobody has to stand at the counter for ever: who is on the way sees the distance first.
  const early = Date.now() - opened < ASKED && walk.hole === 0;
  return html`
    ${walk.stop !== null && html`<p class="note warn stopped" role="alert"><b>${walk.stop ? t('{name}: {value}', { name: t('Play is suspended'), value: said(walk.stop) }) : t('Play is suspended')}</b><br />${t('Stop play and follow course signals and staff instructions. This page will show when play resumes.')}</p>`}
    <div class=${cx('now', waits && early && 'counter')}>${waits ? early ? html`<${ShowNumber} tag=${tag} />` : html`<p class="note">${t('Check-in number {n}. The golf shop has not confirmed your name yet.', { n: tag.number })}</p>`
      : play.named && Date.now() - play.named < WELCOME && html`<p class="note ready" role="status"><b>${tag.name ? t('Check-in complete, {name}.', { name: tag.name }) : t('Check-in complete.')}</b> ${t('Your tee time is {time}. Enjoy the round.', { time: clock(round.tee, round.tz, true) })}</p>`}
    <section class="card green" hidden=${walk.stop !== null}>
      <div class="hole"><button class="btn icon" type="button" aria-label=${t('Previous hole')} onClick=${() => go(-1)}><${Icon} name="left" size=${22} /></button>
        <div><h1>${t('Hole {hole}', { hole: hole.label })}</h1><p>${!hole.length ? t('Par {par}', { par: hole.par }) : t(yards ? 'Par {par}, {length} yards' : 'Par {par}, {length} meters', { par: hole.par, length: hole.length })}</p></div>
        <button class="btn icon" type="button" aria-label=${t('Next hole')} onClick=${() => go(1)}><${Icon} name="right" size=${22} /></button></div>
      ${i !== walk.hole && walk.fix && !walk.away && html`<p class="elsewhere"><button class="link" type="button" onClick=${() => choose(null)}>${t('Return to hole {hole}, your current hole', { hole: round.holes[walk.hole].label })}</button></p>`}
      ${far ? html`<p class="far"><b>${long(far.middle)}</b><span>${yards ? t('yards to center of green') : t('meters to center of green')}</span></p>
          ${far.front !== null && far.back !== null && html`<dl><div><dt>${t('Front|of the green')}</dt><dd>${long(far.front)}</dd></div><div><dt>${t('Back|of the green')}</dt><dd>${long(far.back)}</dd></div></dl>`}`
        : html`<p class="far none"><span>${walk.vague && !walk.fix ? t('Location accuracy is low. Move outdoors and allow precise location for this page.') : !walk.fix ? t('Finding your location. This can take a moment.') : walk.away ? t('Yardages start when you reach the course. Nothing is shared until then.') : t('You are not on this hole.')}</span></p>`}
    </section>
    <div class="line"><p class=${cx('state', walk.lost && 'warn', !walk.sentAt && 'quiet')} role="status"><i></i><span>${state}</span></p><button class="btn" type="button" onClick=${() => setAsking(true)}>${t('Stop sharing')}</button></div></div>
    <section class="share">
      ${waits ? '' : html`<p class="mine"><b>${tag.name || t('Phone {n}', { n: tag.number })}</b> ${t('{time}, {players}', { time: clock(round.tee, round.tz, true), players: n(round.size, '1 player', '{n} players') })}</p>`}
      ${awake.able && html`<label class="check"><input type="checkbox" checked=${awake.on} onChange=${(/** @type {any} */ e) => awake.set(e.target.checked)} /><span>${t('Keep screen on (for a cart phone mount)')}</span></label>`}
      <p class="small muted">${flow([t('You can put your phone away between shots. Your position updates each time you open this page. It does not update while the screen is off.'), t('Sharing ends no later than {time}.', { time: clock(walk.until, round.tz, true) })])}</p>
    </section>
    ${asking && html`<${Dialog} narrow title=${t('Stop sharing for this round?')} onClose=${() => setAsking(false)}><p>${t('To resume, check in again at the golf shop.')}</p>
      <div class="ask"><button class="btn main big" type="button" onClick=${() => setAsking(false)}>${t('Keep sharing')}</button><button class="btn quiet" type="button" onClick=${() => onEnd('stopped')}>${t('Stop sharing now')}</button></div><//>`}`;
}

/** What a golfer says at the counter. @param {{tag: Tag}} p */
const ShowNumber = ({ tag }) => html`<section class="card number" role="status"><p>${t('You are checked in. Your check-in number is')}</p><b>${tag.number}</b><p>${t('Give this number to the golf shop.')}</p></section>`;

/** @typedef {{able: boolean, on: boolean, set: (on: boolean) => void}} Awake */
/** Keeps the screen on, for a phone in the holder of a cart. The choice lasts when the pro shop changes something, and when the page is loaded again. @param {boolean} playing @returns {Awake} */
function useAwake(playing) {
  const AWAKE = 'tee-sheepa:awake';
  const [on, turn] = useState(() => { try { return sessionStorage.getItem(AWAKE) === 'on'; } catch { return false; } });
  const lock = useRef(/** @type {any} */ (null));
  const set = (/** @type {boolean} */ x) => { turn(x); try { sessionStorage.setItem(AWAKE, x ? 'on' : 'off'); } catch { /* until the page is closed */ } };
  useEffect(() => {
    if (!on || !playing) return;
    const take = async () => { try { if (!document.hidden) lock.current = await /** @type {any} */ (navigator).wakeLock.request('screen'); } catch { turn(false); } };
    void take();
    document.addEventListener('visibilitychange', take);
    return () => { document.removeEventListener('visibilitychange', take); void lock.current?.release(); };
  }, [on, playing]);
  return { able: 'wakeLock' in navigator, on, set };
}

/** While they stand at the counter this can still be put right. @param {{number: number, onStop: () => void}} p  number: 0 when the pro shop knows who it is */
const Denied = ({ number, onStop }) => html`<section class="card"><h1>${t('Location is off')}</h1>
  <p>${t('This page does not have access to your location. Yardages are unavailable and the golf shop cannot see your position.')}</p>
  <ol class="todo"><li>${t('Tap the icon in or next to the address bar, open the settings for this page, and allow location.')}</li><li>${t('In your phone settings, confirm that the browser is allowed to use location.')}</li><li>${t('Reload the page.')}</li></ol>
  <div class="row"><button class="btn main" type="button" onClick=${() => location.reload()}>${t('Reload the page')}</button><button class="btn" type="button" onClick=${onStop}>${t('Decline')}</button></div>
  ${number > 0 && html`<p class="muted">${t('Your check-in number is {n}. The golf shop can help.', { n: number })}</p>`}</section>`;

/** `stopping`: nothing is sent any more, but the pro shop has not heard yet that it has to forget the last position. `removed`: by the pro shop, before the round can be over. @typedef {'over'|'removed'|'stopped'|'stopping'} Why */
/** @param {{why: Why}} p */
const End = ({ why }) => html`<section class="card end" role="status">${(why === 'over' || why === 'stopped') && html`<span class="done"><${Icon} name="check" size=${26} /></span>`}
  <h1>${why === 'over' ? t('Your round is complete') : why === 'removed' ? t('This phone is no longer checked in') : t('Sharing has stopped')}</h1>
  <p>${why === 'stopping' ? t('Sharing is off. Your last position will be deleted when service returns. Please keep this page open until then.') : why === 'removed' ? t('The golf shop disconnected this phone. Check in again or ask at the counter.') : t('Your position has been deleted. This phone is no longer sharing.')}</p>
  ${why === 'over' && html`<p class="muted">${t('Thank you for helping us keep pace.')}</p>`}
  ${why !== 'stopping' && html`<button class="btn" type="button" onClick=${() => location.reload()}>${t('Check in again')}</button>`}</section>`;

let own = '';
try { own = localStorage.getItem('tee-sheepa:language') ?? ''; } catch { /* the language of the phone */ }
await useLanguage(own || navigator.language.slice(0, 2));
document.title = t('Your round');
document.documentElement.dataset.theme = 'light'; // read in the sun
const { address, key: told } = readKey(decodeURIComponent(location.hash.slice(1)));
/** Where the questions go: to the shared server, or to where this page comes from. */
const server = address && `${address}/`;
const [code, wanted] = told.split('.');
const api = code === 'demo' ? await demoApi(wanted) : realApi(code);
const page = /** @type {HTMLElement} */ (document.getElementById('round'));
page.replaceChildren(); // the turning circle of round.html
render(html`<${App} api=${api} wanted=${wanted} />`, page);
