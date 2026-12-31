// Golfers check in with their own phone: the code on the counter, the card that comes
// up at the desk when somebody has scanned it, and who is out with a phone.
// @ts-check
import { isMapped } from '../../core/course.js';
import { newId } from '../../core/day.js';
import { MINUTE, atTime } from '../../core/time.js';
import { clock, listed, n, said, t } from '../lang.js';
import { ServerStore } from '../stores/server.js';
import { Chip, Choice, Field, Icon, Menu, cx, html, setNews, toast, useEffect, useMemo, useRef, useState } from '../ui.js';
import { golferName, nameOf, span } from '../words.js';
import { forField, fromField, nextFree } from './booking.js';
import { CourseHead } from './brand.js';
import { CopyField, QrCode } from './course-form.js';
import { KeepLink, ServerOffer } from './online.js';
import { Confirm, Panel } from './panel.js';

/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('../../core/types.d.ts').PhoneDot} PhoneDot */
/** @typedef {import('../stores/base.js').Store} Store */
/** @typedef {import('./live.js').ViewProps} ViewProps */

/** The demo has no server, so its code opens a made-up round. */
const DEMO = 'demo';
/** @param {Store} store @param {string} code @param {string} [group] */
const linkFor = (store, code, group) => (store instanceof ServerStore ? store.roundLink(code, group) : new URL(`round.html#${DEMO}${group ? `.${group}` : ''}`, document.baseURI).href);

/** A golfer's phone cannot open the address of this computer, and tells its position only to an https address. @param {Store} store @param {string} link @returns {''|'here'|'open'} */
const hindrance = (store, link) => (!(store instanceof ServerStore) || !link || /^https:/.test(link) ? '' : /^http:\/\/(localhost|127\.|\[::1\])/.test(link) ? 'here' : 'open');
/** @param {{why: string}} p */
const Hindrance = ({ why }) => why && html`<p class="note warn">${why === 'here' ? t('This address works on this computer only. Open the board through its https address first.')
  : t('Phones share their position only with an address that begins with https. Open the board through such an address first.')}</p>`;

// Whose phone is this?

/** Groups to choose from at first sight. */
const OFFER = 4;
/** Minutes before and after now in which a tee time can be the one of somebody who checks in. Outside of it a name is a coincidence. */
const AHEAD = 90, STILL = 40;

/** @param {string} text */
const wordsOf = text => text.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 1);
/** Whether a golfer is in a booking. The last name counts: "John Baker" does not play with "John Davis". @param {import('../../core/types.d.ts').Group} group @param {string} name */
export function isNamed({ name: booked, players }, name) {
  const last = wordsOf(name).at(-1);
  return last !== undefined && wordsOf(`${booked} ${players}`).includes(last);
}

/** The booking in one line, and who of it is here already: "Davis, Laura Smith (here), Lee". @param {{v: GroupView}} p */
function Party({ v }) {
  const { name, players, golfers = [], size } = v.group, left = [...golfers];
  // A group without a booking name is called after its first golfer.
  const booked = players ? players.split(', ') : name && !golfers.includes(name) ? [name] : [];
  const rows = booked.map(b => { const k = left.findIndex(g => wordsOf(g).at(-1) === wordsOf(b).at(-1)); return k < 0 ? { b, here: false } : { b: left.splice(k, 1)[0], here: true }; });
  const all = [...rows, ...left.map(b => ({ b, here: true }))];
  if (!all.length) return n(size, '1 player', '{n} players');
  return html`${all.map(({ b, here }, k) => html`${k > 0 && ', '}${here ? html`<i title=${t('record here')}>${b} ✓</i>` : b}`)}`;
}

/**
 * The groups somebody who checks in now can belong to, the likely ones first: the name fits, then those who
 * tee off next and have room for one more phone. `sure`: nobody has to choose.
 * @param {import('../../core/types.d.ts').Board} board @param {PhoneDot[]} phones @param {string} name
 */
export function likely(board, phones, name) {
  return board.groups.filter(v => !['finished', 'left', 'noshow'].includes(v.state)).map(v => {
    const min = (v.group.tee - board.now) / MINUTE, named = isNamed(v.group, name), full = phones.filter(p => p.group === v.id).length >= v.group.size;
    // Most people check in before their time.
    return { v, sure: named && min > -STILL && min < AHEAD, far: (min >= -5 ? min : 60 - 4 * min) + (full ? 500 : 0) };
  }).sort((a, b) => Number(b.sure) - Number(a.sure) || a.far - b.far);
}

/** When the last golfer was checked in on this computer. */
let savedAt = 0;

/** @param {{id: string, row: string, picked: string, choose: (id: string) => void, children?: any}} p */
const Pick = ({ id, row, picked, choose, children }) => html`<label class=${cx('who-pick', picked === id && 'on')}><input type="radio" name=${row} checked=${picked === id} onChange=${() => choose(id)} />${children}</label>`;

/**
 * Give a phone a name and a group. Two fields and Enter, because somebody is standing at the counter.
 * A group is only chosen beforehand when the name says so. A wrong one would follow the wrong phone.
 * @param {ViewProps & {phone: PhoneDot, onDone?: () => void, children?: any}} p
 */
function WhoIsIt({ store, board, course, phone, onDone, children }) {
  const [name, setName] = useState(phone.name);
  const [choice, choose] = useState(/** @type {string|null} */ (phone.group));
  const [typed, setTime] = useState(/** @type {string|null} */ (null));
  const [size, setSize] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const all = likely(board, store.phones.filter(p => p.id !== phone.id), name), change = phone.group !== null;
  const twins = all.filter(x => x.sure).length > 1;
  const best = !all.length ? 'new' : all[0].sure && !twins ? all[0].v.id : '';
  // Somebody else may have removed the group in the meantime.
  const picked = choice !== null && (choice === 'new' || all.some(x => x.v.id === choice)) ? choice : best;
  const near = all.slice(0, OFFER), rest = all.slice(OFFER).sort((a, b) => a.v.group.tee - b.v.group.tee);
  const time = typed ?? forField(nextFree(board, course, true)); // the next free one changes while the card is open
  const who = (/** @type {GroupView} */ v) => v.group.players || v.group.name || n(v.group.size, '1 player', '{n} players');

  const save = async (/** @type {Event} */ e) => {
    e.preventDefault();
    // The second click of a double click would confirm the next golfer, whom nobody has looked at.
    if (Date.now() - savedAt < 700) return;
    const called = name.trim(), minute = fromField(time);
    if (!picked) { setError(t('Select a group or create a new one.')); return; }
    if (picked === 'new' && minute === null) { setError(t('Enter a tee time, for example 7:30 AM.')); return; }
    setBusy(true);
    setError('');
    let group = picked;
    const tee = picked === 'new' ? atTime(store.day, /** @type {number} */ (minute), course.tz) : board.byId[picked].group.tee;
    try {
      if (picked === 'new') {
        group = newId(store.now());
        // Without the name: it belongs to the phone, and goes with it.
        store.record({ type: 'group.add', group, tee, name: '', size: size || 1, mode: 'cart', route: course.routes[0].id, from: 0, carts: '', note: '' });
        choose(group); // it is there now, also when the next step does not work
      }
      await store.placePhone(phone.id, { group, name: called });
      savedAt = Date.now();
      const values = { name: called || golferName(phone), time: clock(tee, course.tz, true) };
      toast(change ? t('{name} updated', values) : t('{name} checked in for {time}', values));
      onDone?.();
    } catch (x) { setError(said(/** @type {Error} */ (x).message)); setBusy(false); }
  };
  const pick = { row: `who-${phone.id}`, picked, choose };
  return html`<form class="who-form" onSubmit=${save}>
    ${phone.denied && html`<p class="note warn"><b>${t('This phone is not sharing its location.')}</b> ${t('Ask the golfer to allow location access. Instructions are on their screen.')}</p>`}
    <${Field} label=${t('Golfer name')} error=${error}>${(/** @type {string} */ id) => html`<input id=${id} value=${name} maxlength="60" autocomplete="off" onInput=${(/** @type {any} */ e) => { setName(e.target.value); setError(''); }} />`}<//>
    <fieldset class="who-groups"><legend class="label">${t('Assign to group')}</legend>${twins && !choice && html`<p class="small muted">${t('This last name is on more than one booking. Confirm the tee time.')}</p>`}
      ${near.map(({ v }) => html`<${Pick} key=${v.id} id=${v.id} ...${pick}><b>${clock(v.group.tee, course.tz)}</b><span><${Party} v=${v} /></span><//>`)}
      ${rest.length > 0 && html`<label class="who-more"><span class="sr">${t('Other group')}</span><select value=${rest.some(x => x.v.id === picked) ? picked : ''} onChange=${(/** @type {any} */ e) => { if (e.target.value) choose(e.target.value); }}>
        <option value="" selected=${!rest.some(x => x.v.id === picked)}>${t('Other group')}</option>${rest.map(({ v }) => html`<option value=${v.id} selected=${v.id === picked}>${listed([clock(v.group.tee, course.tz), who(v)])}</option>`)}</select></label>`}
      <${Pick} id="new" ...${pick}><${Icon} name="plus" size=${15} /><span>${t('New group')}</span><//>
      ${picked === 'new' && html`<div class="who-new"><${Field} label=${t('Tee time')}>${(/** @type {string} */ id) => html`<input id=${id} type="time" value=${time} onInput=${(/** @type {any} */ e) => setTime(e.target.value)} />`}<//>
        <div class="field"><span class="label">${t('Group size')}</span><div><${Choice} label=${t('Group size')} value=${size || 1} onChange=${setSize} options=${[1, 2, 3, 4].map(k => [k, String(k)])} /></div></div></div>`}
    </fieldset>
    <div class="row"><button class="btn main" type="submit" disabled=${busy}>${change ? t('Save') : t('Check in')}</button>${children}</div></form>`;
}

// The card at the desk

/** Phones that were waiting when somebody has folded the card away. It unfolds when another one comes. @type {Set<string>} */
let folded = new Set();
/** A phone that checked in so many milliseconds ago is news. After opening the page older ones wait quietly in the list. */
const NEWS = 3 * MINUTE;
const SOUND = 'tee-sheepa:sound';
const wantsSound = () => { try { return localStorage.getItem(SOUND) !== 'off'; } catch { return true; } };

/** Two short notes. A browser only plays them after somebody has clicked on the page once. */
function chime() {
  try {
    const audio = new AudioContext(), at = audio.currentTime;
    [[660, 0], [880, 0.14]].forEach(([tone, when]) => {
      const wave = audio.createOscillator(), loud = audio.createGain();
      wave.frequency.value = tone;
      loud.gain.setValueAtTime(0.0001, at + when);
      loud.gain.exponentialRampToValueAtTime(0.18, at + when + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + when + 0.35);
      wave.connect(loud).connect(audio.destination);
      wave.start(at + when);
      wave.stop(at + when + 0.4);
    });
    setTimeout(() => { void audio.close(); }, 900);
  } catch { /* no sound on this device */ }
}

/** A message of the computer itself, for a board that is behind other windows. @param {PhoneDot} phone */
function notify(phone) {
  if (!document.hidden && document.hasFocus()) return;
  try {
    if (Notification.permission !== 'granted') return;
    const note = new Notification(t('{name} has checked in', { name: golferName(phone) }), { body: t('Enter the golfer name and assign a group.'), tag: phone.id, icon: 'assets/icons/icon-192.png' });
    note.onclick = () => { window.focus(); note.close(); };
  } catch { /* phones only allow this from a service worker */ }
}

/** Comes up on every screen of the pro shop as soon as a golfer has scanned the code. @param {ViewProps & {quiet: boolean}} p  quiet: the list with the same questions is on the screen */
export function DeskCard(p) {
  const { store, quiet } = p, waiting = store.waiting;
  const known = useRef(/** @type {Set<string>|null} */ (null));
  const [chosen, choose] = useState(''), [, tick] = useState(0), card = useRef(/** @type {HTMLElement|null} */ (null));
  useEffect(() => {
    const before = known.current;
    known.current = new Set([...(before ?? []), ...waiting.map(x => x.id)]);
    const fresh = waiting.filter(x => !before?.has(x.id) && store.now() - x.joined < NEWS);
    if (!fresh.length || store.kind === 'demo') return;
    if (wantsSound()) chime();
    fresh.forEach(notify);
  }, [waiting.map(x => x.id).join()]);
  const fold = waiting.length > 0 && waiting.every(x => folded.has(x.id)), phone = waiting.find(x => x.id === chosen) ?? waiting.find(x => !folded.has(x.id)) ?? waiting[0], others = waiting.filter(x => x !== phone);
  // Whoever has nothing else in hand can type at once. A field that somebody is in keeps the keyboard.
  useEffect(() => { if (document.activeElement === document.body && !document.querySelector('dialog[open]')) card.current?.querySelector('input')?.focus({ preventScroll: true }); }, [phone?.id, fold, quiet]);
  const text = !phone ? '' : phone.name ? t('{name} has checked in', { name: phone.name }) : t('New check-in');
  // An open dialog covers the card, so it says so itself, and closes on a tap.
  useEffect(() => { setNews(text); return () => setNews(''); }, [text]);
  if (quiet || !phone) return null;
  if (fold) return html`<button class="btn main desk-pill" type="button" onClick=${() => { folded = new Set(); tick(k => k + 1); }}><${Icon} name="phone" size=${16} />${n(waiting.length, '1 check-in to confirm', '{n} check-ins to confirm')}</button>`;
  // The groups of another day are of no use here.
  if (!store.isToday) return html`<section class="desk-card" role="dialog" aria-label=${t('New check-in')}><header><${Badge} phone=${phone} /><div role="status"><h2>${text}</h2></div></header>
    <div class="row"><button class="btn main" type="button" onClick=${() => store.openDay(store.today)}>${t('Back to today')}</button></div></section>`;
  return html`<section class="desk-card" ref=${card} key=${phone.id} role="dialog" aria-label=${t('New check-in')}>
    <header><${Badge} phone=${phone} /><div role="status"><h2>${text}</h2><p>${t('Check-in number {n}', { n: phone.number })}</p></div></header>
    <${WhoIsIt} ...${p} phone=${phone}><button class="btn quiet" type="button" onClick=${() => { folded = new Set(waiting.map(x => x.id)); tick(k => k + 1); }}>${t('Later')}</button><//>
    ${others.length > 0 && html`<div class="desk-others"><span class="muted small">${t('Also pending:')}</span>${others.slice(0, 6).map(x => html`<button key=${x.id} class="btn small" type="button" onClick=${() => choose(x.id)}>${listed([x.number, x.name])}</button>`)}</div>`}</section>`;
}

/** The number that the phone shows as well. @param {{phone: PhoneDot}} p */
const Badge = ({ phone }) => html`<span class="phone-number" aria-hidden="true">${phone.number}</span>`;

// The screen

/** @param {ViewProps} p */
export function CheckInView(p) {
  const { store, course } = p;
  if (!isMapped(course)) return html`<div class="empty"><h2>${t('Golfer check-in by phone')}</h2><p>${t('Phone check-in requires a course map. Add your map first.')}</p><a class="btn main" href="#/settings/map">${t('Add course map')}</a></div>`;
  if (store.kind === 'local') return html`<div class="checkin-offer"><${ServerOffer} ...${p} title=${t('Golfer check-in by phone')} intro=${html`<${HowItWorks} /><p><a href="round.html#demo" target="_blank">${t('Preview golfer page')}</a></p>`} /></div>`;
  if (!store.isToday) return html`<div class="empty"><h2>${t('Golfer check-in')}</h2><button class="btn main" type="button" onClick=${() => store.openDay(store.today)}>${t('Back to today')}</button></div>`;
  return html`<div class="checkin">
    <div class="checkin-main">${store instanceof ServerStore && html`<${KeepLink} store=${store} />`}<${Waiting} ...${p} /><${Out} ...${p} /></div>
    <${CodePanel} ...${p} /></div>`;
}

const HowItWorks = () => html`<ol class="checkin-steps">
  <li><b>${t('Print the code.')}</b> ${t('Post it at the counter. It stays valid every day.')}</li>
  <li><b>${t('Golfers scan with their phone camera.')}</b> ${t('A web page opens and requests location. No app or account.')}</li>
  <li><b>${t('Confirm the check-in on this screen.')}</b> ${t('Enter the name and assign the group. The golfer then appears on the course map.')}</li></ol>
  <${ScreenOff} />`;

/** Nobody should find this out on the first busy Saturday. */
const ScreenOff = () => html`<p class="note small">${t('Position updates only while the page is open on the golfer\'s phone. One look per hole by one golfer in the group is enough. Between updates, positions are estimated.')}</p>`;

/** @param {ViewProps} p */
function Waiting(p) {
  const { store } = p, { waiting } = store;
  const [error, setError] = useState('');
  const many = waiting.length > 5 && store instanceof ServerStore;
  const drop = (/** @type {PhoneDot} */ x) => { store.dropPhone(x.id).catch(e => setError(said(e.message))); };
  return html`<${Panel} title=${t('Awaiting confirmation')} end=${waiting.length > 0 && html`<span class="row">${many && html`<button class="btn small" type="button" onClick=${() => /** @type {ServerStore} */ (store).dropWaiting().catch(e => setError(said(e.message)))}>${t('Clear all')}</button>`}<${Chip} tone="warn">${waiting.length}<//></span>`}>
    ${error && html`<p class="note bad" role="alert">${error}</p>`}
    ${waiting.length ? html`<ul class="checkin-waiting">${waiting.map(x => html`<li key=${x.id}><${Badge} phone=${x} /><div><p class="muted small">${t('Check-in number {n}', { n: x.number })} ${t('Checked in at {time}', { time: clock(x.joined, p.course.tz, true) })}</p>
        <${WhoIsIt} ...${p} phone=${x}><button class="btn quiet" type="button" onClick=${() => drop(x)}>${t('Remove')}</button><//></div></li>`)}</ul>`
      : html`<p class="muted">${t('No pending check-ins. New check-ins appear here and as a card on every screen.')}</p>`}<//>`;
}

/** Golfers with a name, by tee time. @param {ViewProps} p */
function Out(p) {
  const { store, board, course, onPick } = p;
  const [change, setChange] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState('');
  const rows = store.phones.flatMap(x => { const v = x.group === null ? undefined : board.byId[x.group]; return v ? [{ x, v }] : []; }).sort((a, b) => a.v.group.tee - b.v.group.tee || a.x.joined - b.x.joined);
  return html`<${Panel} title=${t('Checked in')} flush end=${rows.length > 0 && html`<span class="muted small">${n(rows.length, '1 golfer', '{n} golfers')}</span>`}>
    ${error && html`<p class="note bad" role="alert">${error}</p>`}
    ${rows.length ? html`<table class="table checkin-table"><thead><tr><th scope="col">${t('Golfer')}</th><th scope="col">${t('Group')}</th><th scope="col">${t('Where')}</th><th scope="col"><span class="sr">${t('Actions')}</span></th></tr></thead>
      <tbody>${rows.map(({ x, v }) => (change === x.id ? html`<tr key=${x.id}><td colspan="4"><${WhoIsIt} ...${p} phone=${x} onDone=${() => setChange(null)}><button class="btn quiet" type="button" onClick=${() => setChange(null)}>${t('Cancel')}</button><//></td></tr>`
        : html`<tr key=${x.id}><td class="strong">${golferName(x)}</td><td><button class="link" type="button" onClick=${() => onPick(v.id)}>${v.group.name ? listed([clock(v.group.tee, course.tz), v.group.name]) : nameOf(v)}</button></td>
          <td><a href=${`#/map/${v.id}`}>${v.hole !== null ? t('hole {hole}', { hole: course.holes[v.hole].label }) : t('not teed off')}</a><small class=${x.denied ? 'bad' : 'muted'}> ${heard(x, board.now)}</small></td>
          <td class="num"><${Menu} className="btn icon small quiet" label=${html`<${Icon} name="more" />`} title=${t('More actions for {name}', { name: golferName(x) })} items=${[
            { text: t('Edit name or group'), icon: 'edit', onClick: () => setChange(x.id) },
            { text: t('Disconnect phone'), icon: 'trash', onClick: () => { store.dropPhone(x.id).then(() => toast(t('{name} disconnected', { name: golferName(x) })), e => setError(said(e.message))); } }]} /></td></tr>`))}</tbody></table><div class="panel-body"><${ScreenOff} /></div>`
      : html`<p class="muted panel-body">${t('No phone check-ins today.')}</p>`}<//>`;
}

/** When a phone last said where it is. @param {PhoneDot} x @param {number} now */
function heard(x, now) {
  if (x.denied) return t('location access denied');
  if (x.at === null) return t('no position reported');
  const m = (now - x.at) / MINUTE;
  return m < 1.5 ? t('updated just now') : t('updated {time} ago', { time: span(m) });
}

/** For the counter. @param {{course: import('../../core/types.d.ts').Course, link: string}} p */
const Poster = ({ course, link }) => html`<div class="poster">
  <div class="course-look tint" style=${{ '--brand': course.brand?.color ?? '' }}><${CourseHead} name=${course.name} brand=${course.brand} under="" /></div>
  <h3>${t('Check in here')}</h3>
  <${QrCode} text=${link} label=${t('QR code for golfers')} />
  <ol><li>${t('Scan the code with your camera.')}</li><li>${t('Tap Check in and allow location access.')}</li><li>${t('Give us the number on your screen.')}</li></ol>
  <p>${t('You get yardages to every green. We see your position while the page is open, on the course only, for this round only. It is deleted afterward. No app required.')}</p></div>`;

/** @param {ViewProps} p */
function CodePanel({ store, course }) {
  const server = store instanceof ServerStore ? store : null, manager = store.role === 'manager';
  // From the store and not asked once: somebody may make a new code on another computer.
  const code = server ? server.code : DEMO;
  const [asking, setAsking] = useState(/** @type {''|'new'|'off'} */ (''));
  const [trouble, setTrouble] = useState('');
  const turnOn = async () => { try { await server?.newPhoneCode(); } catch (e) { setTrouble(said(/** @type {Error} */ (e).message)); } };
  const link = code ? linkFor(store, code) : '', why = hindrance(store, link);
  return html`<div class="checkin-code">
    <${Panel} title=${t('Counter code')} end=${code && html`<button class="btn main small" type="button" disabled=${why !== ''} onClick=${() => print()}><${Icon} name="print" size=${16} />${t('Print')}</button>`}>
      ${trouble && html`<p class="note bad" role="alert">${trouble}</p>`}
      <${Hindrance} why=${why} />
      ${code === null && html`<${HowItWorks} /><div>${manager ? html`<button class="btn main" type="button" onClick=${turnOn}>${t('Turn on')}</button>` : html`<p class="muted">${t('A manager can turn this on.')}</p>`}</div>`}
      ${code && html`<${Poster} course=${course} link=${link} />
        <p class="muted small">${t('One code for all golfers. It does not change from day to day.')}</p>
        <${CopyField} label=${t('Check-in page address')} value=${link} hint=${t('Can also be written to an NFC tag at the counter.')} />
        <div class="row"><a class="btn small" href="round.html#demo" target="_blank"><${Icon} name="phone" size=${16} />${t('Preview golfer page')}</a></div>`}<//>
    ${code && server && html`<${Alerts} />`}
    ${code && server && manager && html`<div class="row"><button class="btn small" type="button" onClick=${() => setAsking('new')}>${t('Replace code')}</button><button class="btn small danger" type="button" onClick=${() => setAsking('off')}>${t('Turn off check-in')}</button></div>`}
    ${asking === 'new' && html`<${Confirm} title=${t('Replace the check-in code?')} text=${t('Printed copies of the current code will stop working. Phones already checked in stay connected.')} action=${t('Replace code')} onClose=${() => setAsking('')} onYes=${async () => { await server?.newPhoneCode(); toast(t('Code replaced. Print a new counter card.')); }} />`}
    ${asking === 'off' && html`<${Confirm} title=${t('Turn off golfer check-in?')} text=${t('All phones are disconnected and their positions deleted. The code stops working.')} action=${t('Turn off check-in')} onClose=${() => setAsking('')} onYes=${async () => { await server?.closePhones(); }} />`}</div>`;
}

/** How this computer says that somebody has checked in. */
function Alerts() {
  const [sound, setSound] = useState(wantsSound);
  const able = 'Notification' in globalThis, [allowed, setAllowed] = useState(able ? Notification.permission : 'denied');
  const turn = (/** @type {any} */ e) => { const on = e.target.checked; setSound(on); try { localStorage.setItem(SOUND, on ? 'on' : 'off'); } catch { /* until the page is closed */ } if (on) chime(); };
  return html`<${Panel} title=${t('Check-in alerts')}>
    <label class="check"><input type="checkbox" checked=${sound} onChange=${turn} /><span>${t('Play a sound')}</span></label>
    ${able && (allowed === 'granted' ? html`<p class="small muted">${t('Desktop notifications are on.')}</p>`
      : allowed === 'denied' ? html`<p class="small muted">${t('Desktop notifications are blocked in this browser. The on-screen card and sound still work.')}</p>`
      : html`<div><button class="btn small" type="button" onClick=${async () => setAllowed(await Notification.requestPermission())}>${t('Turn on desktop notifications')}</button></div>`)}<//>`;
}

/** In the panel of a group: who is connected, and a code only for them. @param {ViewProps & {v: GroupView}} p */
export function GroupPhones({ v, store, board, course, readOnly }) {
  const [code, setCode] = useState(/** @type {string|null|undefined} */ (undefined));
  const [trouble, setTrouble] = useState('');
  const mine = useMemo(() => store.phones.filter(p => p.group === v.id).sort((a, b) => a.joined - b.joined), [store.phones, v.id]), over = ['finished', 'left', 'noshow'].includes(v.state);
  if (store.kind === 'local' || !store.isToday || readOnly || !isMapped(course) || (over && !mine.length)) return null;
  const show = async () => {
    if (code !== undefined) { setCode(undefined); return; }
    try { setCode(store instanceof ServerStore ? await store.phoneCode() : DEMO); } catch (e) { setTrouble(said(/** @type {Error} */ (e).message)); }
  };
  const link = code ? linkFor(store, code, v.id) : '', why = hindrance(store, link);
  return html`<section class="phones"><h3>${t('Checked in')}</h3>
    ${mine.length > 0 && html`<ul class="phones-list">${mine.map(x => html`<li key=${x.id}><b>${golferName(x)}</b><span class="muted">${heard(x, board.now)}</span></li>`)}</ul>`}
    <div class="row spread"><p class="muted">${mine.length ? '' : t('No phones checked in for this group.')}</p>
      ${!over && html`<button class="btn small" type="button" aria-expanded=${code !== undefined} onClick=${show}><${Icon} name="phone" size=${16} />${code === undefined ? t('Group check-in code') : t('Hide code')}</button>`}</div>
    ${trouble && html`<p class="note bad small" role="alert">${trouble}</p>`}
    ${code === null && html`<p class="note small">${t('Phone check-in is off. A manager can turn it on under Check-in.')}</p>`}
    <${Hindrance} why=${why} />
    ${code && !why && html`<div class="phones-code"><${QrCode} text=${link} label=${t('QR code for {name}', { name: nameOf(v) })} /><p class="small">${t('Golfers who scan this code are added to this group automatically.')}</p></div>`}</section>`;
}
