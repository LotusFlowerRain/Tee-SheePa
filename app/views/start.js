// From the name of a course to a working board, in three steps. Also the other
// ways in: a backup, a link to a server, and a server that belongs to nobody yet.
// @ts-check
import { readBackup } from '../../core/backup.js';
import { centreOf, checkCourse, defaultGoal, isMapped, makeCourse, narrowest, parOf } from '../../core/course.js';
import { MINUTE } from '../../core/time.js';
import { askServer } from '../app.js';
import { clock, locale, longDate, n, said, t } from '../lang.js';
import { openDb } from '../stores/db.js';
import { LocalStore } from '../stores/local.js';
import { claim, connect, disconnect, startLocal } from '../stores/open.js';
import { ServerStore, request } from '../stores/server.js';
import { Choice, Dialog, Field, Icon, Logo, cx, html, toast, useEffect, useMemo, useRef, useState } from '../ui.js';
import { span } from '../words.js';
import { BRAND, BrandFields, spoken, useLogos } from './brand.js';
import { CopyField, EmptyMap, NumberInput, Scorecard, ZoneField, fitMins, inUnits, isFarZone, readPars, readSpan, rowProblem, showSpan, zoneHere } from './course-form.js';
import { FindCourse } from './find-course.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../stores/base.js').Store} Store */
/** @typedef {import('../app.js').AppControl} AppControl */
/** @typedef {import('./course-form.js').Row} Row */
/** @typedef {import('./find-course.js').Found} Found */
/** @typedef {ReturnType<typeof readBackup>} Backup */
/**
 * What is known so far. The goals are null until somebody changes the suggestion, walking follows riding.
 * @typedef {{found: Found|null, name: string, units: 'yd'|'m', rows: Row[], loops: string[]|undefined, interval: number|null, cart: number|null, walk: number|null, tz: string, brand: {color: string, logo: string|null}}} Draft
 */

const STEPS = /** @type {const} */ (['', 'holes', 'pace']);
const SIZES = [9, 18, 27, 36];

/** Countries that print yards on the scorecard. */
const unitsHere = () => (/-(US|CA|GB|IE|JP)\b/i.test(navigator.language) ? 'yd' : 'm');
/** Three or four nines have a name each, one or two are simply counted on. @param {number} count */
const loopsFor = count => (count === 27 || count === 36 ? [...'ABCD'].slice(0, count / 9) : undefined);

/** @param {number} count @param {string[]} [loops] @param {(k: number) => Pick<Row, 'par'|'length'>} [row] @returns {Row[]} */
const makeRows = (count, loops, row = () => ({ par: null, length: null })) => Array.from({ length: count }, (_, k) => ({ label: labelOf(k, loops), ...row(k) }));
/** The label makeCourse() is going to give a hole. @param {number} k @param {string[]} [loops] */
const labelOf = (k, loops) => (loops && loops.length > 2 ? `${(loops[Math.floor(k / 9)].trim()[0] ?? '').toUpperCase()}${(k % 9) + 1}` : String(k + 1));

/** @param {string} name @param {'yd'|'m'} units @returns {Draft} */
const emptyDraft = (name, units) => ({ found: null, name, units, rows: makeRows(18), loops: undefined, interval: 10, cart: null, walk: null, tz: zoneHere(), brand: BRAND });

/** @param {Found} found @param {Draft|null} before @returns {Draft} */
function draftFrom(found, before) {
  const { course } = found, bare = { ...emptyDraft(course.name, course.units), ...(before && { interval: before.interval, tz: before.tz, brand: before.brand }) };
  if (!course.pars.length) return { ...bare, found };
  return { ...bare, found, loops: course.loops, rows: makeRows(course.pars.length, course.loops, k => ({ par: course.pars[k], length: course.lengths[k] })) };
}

/** What is wrong with the holes, in a sentence. @param {Draft} d */
function holesProblem({ name, rows, loops }) {
  if (!name.trim()) return t('Type the name of the course.');
  if (loops && loops.length > 2) {
    const first = loops.map(l => l.trim()[0]?.toUpperCase());
    if (first.some(x => !x)) return t('Give every nine a name.');
    if (new Set(first).size < first.length) return t('The names of the nines need different first letters, because the holes are labeled with them.');
  }
  return rowProblem(rows, ['par', 'length']);
}

/** The course as it is going to be saved. Throws a sentence. @param {Draft} d @returns {Course} */
function courseFrom({ found, name, units, rows, loops, interval, cart, walk, tz, brand }) {
  const map = found?.course.lines.length ? found.course : null;
  const goal = cart === null ? undefined : { cart, walk: walk ?? cart };
  const course = makeCourse({
    name: name.trim(), tz, units, pars: rows.map(r => Number(r.par)), lengths: rows.map(r => r.length),
    loops: loops?.map(l => l.trim()), goal, interval: interval ?? NaN, lines: map?.lines, map: map?.map,
  });
  // With a third nine, rounding can put the main eighteen a minute or two off its goal.
  return checkCourse({ ...course, holes: fitMins(course, course.goal.cart), brand });
}

/** @param {{app: AppControl, store: Store, sub: string}} p */
export function StartView({ app, store, sub }) {
  const [draft, setDraft] = useState(/** @type {Draft|null} */ (null));
  const [hello, setHello] = useState(/** @type {{claimed: boolean, course: string|null}|null} */ (null));
  const server = store instanceof ServerStore ? store : null;
  const step = draft ? Math.max(0, STEPS.indexOf(/** @type {''} */ (sub))) : 0;

  // Does this page come from a server? A static host answers with 404 or with a page.
  useEffect(() => {
    if (server) return;
    void askServer().then(a => { if (a) setHello(a); });
  }, [server]);

  const go = (/** @type {number} */ k) => app.go(['start', STEPS[k]].filter(Boolean).join('/'));
  const byHand = (/** @type {string} */ name) => { setDraft(d => ({ ...emptyDraft(name, unitsHere()), ...(d && { interval: d.interval, tz: d.tz, brand: d.brand }) })); go(1); };
  const change = (/** @type {Partial<Draft>} */ patch) => setDraft(d => d && { ...d, ...patch });
  // The logo is looked for while the manager checks the holes.
  const [search, look, keep, later] = useLogos(best => change({ brand: { logo: best.logo, color: best.color ?? BRAND.color } }));
  const found = (/** @type {Found} */ f) => { setDraft(d => ({ ...draftFrom(f, d), brand: BRAND })); look(f.site, f.course.name); go(1); };

  const blocked = server && server.role !== 'manager';
  const unclaimed = !server && hello && !hello.claimed;
  return html`
    <div class="start">
      <header class="start-head">
        <span class="start-name"><${Logo} size=${26} /><b>Tee-SheePa</b></span>
        ${!blocked && !unclaimed && html`<${Steps} step=${step} ready=${!!draft} go=${go} />`}
        <${WayBack} app=${app} store=${store} />
      </header>
      <main class="start-main">
        ${blocked ? html`<${NotYet} app=${app} store=${server} />`
          : unclaimed ? html`<${Unclaimed} app=${app} />`
          : !draft || step === 0 ? html`<${FindStep} app=${app} store=${store} hello=${hello} onFound=${found} onByHand=${byHand} />`
          : step === 1 ? html`<${HolesStep} draft=${draft} change=${change} setDraft=${setDraft} now=${store.now()} back=${() => go(0)} next=${() => go(2)} />`
          : html`<${PaceStep} app=${app} store=${store} draft=${draft} change=${change} search=${search} look=${look} keep=${keep} later=${later} back=${() => go(1)} />`}
      </main>
    </div>`;
}

/** @param {{step: number, ready: boolean, go: (k: number) => void}} p */
const Steps = ({ step, ready, go }) => html`
  <ol class="start-steps" aria-label=${t('Steps')}>${[t('Find your course'), t('Check the holes'), t('Set the pace')].map((name, k) => html`
    <li class=${cx(k === step && 'on', k < step && 'done')} aria-current=${k === step ? 'step' : undefined}>
      <button type="button" class="link" disabled=${!ready || k >= step} onClick=${() => go(k)}><i>${k < step ? html`<${Icon} name="check" size=${14} />` : k + 1}</i><span>${name}</span></button></li>`)}</ol>`;

/** @param {{app: AppControl, store: Store}} p */
const WayBack = ({ app, store }) => (store.kind !== 'demo' && store.course
  ? html`<button class="btn quiet" type="button" onClick=${() => app.go('live')}>${t('Back to the board')}</button>`
  : html`<button class="btn quiet" type="button" onClick=${() => (store.kind === 'demo' ? app.go('live') : app.reopen('demo'))}>${t('Back to the demo')}</button>`);

// Step 1

/** @param {{app: AppControl, store: Store, hello: {claimed: boolean, course: string|null}|null, onFound: (f: Found) => void, onByHand: (name: string) => void}} p */
function FindStep({ app, store, hello, onFound, onByHand }) {
  const [open, setOpen] = useState(/** @type {''|'backup'|'link'} */ (''));
  const ways = /** @type {const} */ ([
    ['edit', t('Enter the holes by hand'), t('Type the pars from the scorecard. The board works without a map.'), () => onByHand('')],
    ['upload', t('Restore a backup'), t('Continue with a backup file from another computer.'), () => setOpen('backup')],
    ['link', t('I have a link from my course'), t('Connect this device to the server of your course.'), () => setOpen('link')],
  ]);
  const entered = (/** @type {Store} */ s) => { setOpen(''); app.use(s, 'live'); };
  return html`
    <div class="start-title"><h1>${t('Set up your course')}</h1><p>${t('This takes about three minutes. There is no account, nothing to pay, and no hardware to buy.')}</p></div>
    ${hello?.claimed && html`<p class="note start-note">${hello.course ? t('This page comes from the server of {course}. To see its board, open the link that the manager gave you.', { course: hello.course }) : t('This page comes from a server that already has a manager. Open the link that the manager gave you.')}</p>`}
    ${store.kind === 'server' && html`<p class="note start-note">${store.course ? t('The new course replaces {name} on your server, for everybody.', { name: store.course.name }) : t('You are the manager of this server. The course you set up here is saved on it, for everybody with a link.')}</p>`}
    <div class="start-find-cols">
      <section class="panel" aria-labelledby="start-find"><div class="panel-head"><h2 id="start-find">${t('Find your course')}</h2></div>
        <div class="panel-body"><${FindCourse} onFound=${onFound} onByHand=${onByHand} /></div></section>
      <section class="panel" aria-labelledby="start-other"><div class="panel-head"><h2 id="start-other">${t('Other ways to start')}</h2></div>
        <ul class="start-ways">${ways.map(([icon, name, text, run]) => html`<li><button type="button" onClick=${run}><${Icon} name=${icon} size=${20} /><span><b>${name}</b><small>${text}</small></span><${Icon} name="right" size=${16} /></button></li>`)}</ul></section>
    </div>
    ${open === 'backup' && html`<${Dialog} title=${t('Restore a backup')} onClose=${() => setOpen('')}><${RestoreForm} current=${store.kind === 'demo' ? null : store.course?.name ?? null} onRestore=${async (/** @type {Backup} */ b) => {
      if (store instanceof ServerStore) { await store.restore(b); setOpen(''); app.go('live'); } else entered(await restoreHere(b));
      toast(t('{name} is restored', { name: b.course.name }));
    }} /><//>`}
    ${open === 'link' && html`<${Dialog} title=${t('Connect to your course')} onClose=${() => setOpen('')}><${ConnectForm} onDone=${entered} /><//>`}`;
}

/** Into this browser, which from then on works without a server. @param {Backup} backup */
async function restoreHere(backup) {
  const store = await new LocalStore().open();
  try { await store.restore(backup); } catch (e) { store.close(); throw e; }
  await disconnect();
  return store;
}

/** The course this browser already has, when the demo or a server is open. */
function useCourseHere() {
  const [name, setName] = useState('');
  useEffect(() => { openDb().then(db => db.get('course')).then(c => setName(c?.name ?? '')); }, []);
  return name;
}

/**
 * Pick a backup file, see what is in it, then replace everything.
 * @param {{current: string|null, onRestore: (b: Backup) => Promise<void>}} p
 */
export function RestoreForm({ current, onRestore }) {
  const [backup, setBackup] = useState(/** @type {Backup|null} */ (null));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef(/** @type {HTMLInputElement|null} */ (null));
  const here = useCourseHere(), replaced = current ?? here;
  const read = async (/** @type {any} */ e) => {
    const [picked] = e.target.files;
    e.target.value = '';
    if (!picked) return;
    setError('');
    setBackup(null);
    try { setBackup(readBackup(await picked.text())); } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
  };
  const restore = async () => {
    if (!backup) return;
    setBusy(true);
    try { await onRestore(backup); } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
    setBusy(false);
  };
  const days = backup ? Object.keys(backup.days).length : 0;
  return html`<div class="stack">
    <p>${t('A backup is a file with a name such as tee-sheepa-backup-2026-06-13.json. It holds the course and the log of every day.')}</p>
    <input ref=${file} type="file" accept=".json,application/json" hidden aria-label=${t('Backup file')} onChange=${read} />
    ${backup && html`<dl class="settings-facts"><div><dt>${t('Course')}</dt><dd>${backup.course.name}</dd></div>
      <div><dt>${t('Saved')}</dt><dd>${backup.savedAt ? t('{date}, {time}', { date: longDate(backup.savedAt, backup.course.tz), time: clock(backup.savedAt, backup.course.tz, true) }) : t('Not known')}</dd></div>
      <div><dt>${t('Days')}</dt><dd>${days}</dd></div></dl>
      ${backup.skipped > 0 && html`<p class="note warn">${n(backup.skipped, '1 entry could not be read and is left out.', '{n} entries could not be read and are left out.')}</p>`}
      ${replaced && html`<p class="note bad">${t('This replaces {name} and every day in its log. It cannot be undone.', { name: replaced })}</p>`}`}
    ${error && html`<p class="note bad" role="alert">${error}</p>`}
    <div class="row">
      ${backup && html`<button class=${cx('btn', replaced ? 'danger' : 'main')} type="button" disabled=${busy} onClick=${restore}>${replaced ? t('Replace everything with this backup') : t('Restore this backup')}</button>`}
      <button class=${cx('btn', !backup && 'main')} type="button" onClick=${() => file.current?.click()}>${backup ? t('Choose another file') : t('Choose the backup file')}</button></div>
  </div>`;
}

// Servers

/** Connect to a server with the link somebody was given, or claim a new one by its address. @param {{onDone: (s: ServerStore) => void}} p */
export function ConnectForm({ onDone }) {
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState('');
  const join = async (/** @type {Event} */ e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // The browser only lets this page talk to https, see the policy in index.html.
      if (/^http:/i.test(link.trim()) && !link.trim().startsWith(location.origin)) throw new Error(t('This page can only reach a server with https. Open the link in a new tab instead, the server shows the board itself.'));
      // A new server has no links yet, so its address alone is enough.
      if (!link.includes('#') && await isUnclaimed(link)) setFresh(link);
      else onDone(await connect(link));
    } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
    setBusy(false);
  };
  if (fresh) return html`<${ClaimForm} address=${fresh} onDone=${onDone} />`;
  return html`<form class="stack" onSubmit=${join}>
    <${Field} label=${t('Link or address')} error=${error} hint=${t('Paste the whole link the manager gave you. For a new server, its address is enough.')}>
      ${(/** @type {string} */ id) => html`<input id=${id} type="text" inputmode="url" autocomplete="off" spellcheck=${false} placeholder="https://golf.example.com/#k=..." value=${link} onInput=${(/** @type {any} */ e) => setLink(e.target.value)} />`}<//>
    <div><button class="btn main" type="submit" disabled=${busy || !link.trim()}>${busy ? t('Connecting') : t('Connect')}</button></div></form>`;
}

/** @param {string} text */
async function isUnclaimed(text) {
  let address;
  try { address = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`); } catch { return false; } // connect() says what is wrong with it
  const hello = await request(address.origin + address.pathname.replace(/\/+$/, ''), '', 'GET', 'hello');
  if (hello.app !== 'tee-sheepa') throw new Error(t('There is no Tee-SheePa server at this address.'));
  return !hello.claimed;
}

/** Become the manager of a new server, and keep the key. @param {{address: string, onDone: (s: ServerStore) => void}} p */
function ClaimForm({ address, onDone }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [store, setStore] = useState(/** @type {ServerStore|null} */ (null));
  const take = async (/** @type {Event} */ e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { setStore(await claim(address, name.trim())); } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
    setBusy(false);
  };
  if (store) {
    return html`<div class="stack"><p><b>${t('The server is yours.')}</b> ${t('Keep this link in a safe place, for example in your password manager. It brings you back in on another computer, or when this browser forgets you. It works like a key, so do not pass it on.')}</p>
      <${CopyField} label=${t('Your link')} value=${ownLink(store)} />
      <div><button class="btn main" type="button" onClick=${() => onDone(store)}>${t('Continue')}</button></div></div>`;
  }
  return html`<form class="stack" onSubmit=${take}>
    <p>${t('This server has no manager yet. The first person who claims it becomes the manager, sets up the course, and gives a link to everybody else.')}</p>
    <${Field} label=${t('Your name')} error=${error} hint=${t('Shown next to what you enter, so that others know who it was. You can leave it empty.')}>
      ${(/** @type {string} */ id) => html`<input id=${id} maxlength="40" autocomplete="off" value=${name} onInput=${(/** @type {any} */ e) => setName(e.target.value)} />`}<//>
    <div><button class="btn main" type="submit" disabled=${busy}>${t('Become the manager')}</button></div></form>`;
}

/** The link that opens this server as the same person. @param {ServerStore} store */
export const ownLink = store => `${store.address || location.origin}/#k=${store.key}`;

/** @param {{app: AppControl}} p */
const Unclaimed = ({ app }) => html`<section class="panel start-single"><div class="panel-head"><h1>${t('Make this server yours')}</h1></div>
  <div class="panel-body"><${ClaimForm} address="" onDone=${(/** @type {ServerStore} */ s) => app.use(s, 'start')} /></div></section>`;

/** On a device that may not set up anything. @param {{app: AppControl, store: ServerStore}} p */
function NotYet({ app, store }) {
  const lost = store.health.state !== 'ok';
  const leave = async () => { store.close(); await disconnect(); await app.reopen('start'); };
  return html`<section class="panel start-single"><div class="panel-head"><h1>${lost ? t('There is no answer from the server') : store.course ? t('This device belongs to {name}', { name: store.course.name }) : t('The course is not set up yet')}</h1></div>
    <div class="panel-body stack">
      <p>${lost ? store.health.text : store.course ? t('Only the manager can set up a course on this server.') : t('The manager has to set it up first. The board opens here by itself as soon as it is ready.')}</p>
      <div class="row">${store.course && html`<button class="btn main" type="button" onClick=${() => app.go('live')}>${t('Back to the board')}</button>`}
        ${lost && html`<button class="btn main" type="button" onClick=${() => store.sync()}>${t('Try again')}</button>`}
        <button class="btn" type="button" onClick=${leave}>${t('Disconnect this device')}</button></div>
      <p class="muted small">${t('After disconnecting you need a link to come back.')}</p></div></section>`;
}

// Step 2

/** @param {{draft: Draft, change: (p: Partial<Draft>) => void, setDraft: (d: Draft) => void, now: number, back: () => void, next: () => void}} p */
function HolesStep({ draft, change, setDraft, now, back, next }) {
  const [tried, setTried] = useState(false);
  const { found, rows, units, loops } = draft;
  const osm = found?.course;
  const problem = holesProblem(draft);
  const mapped = !!osm?.lines.length && osm.lines.every(Boolean);
  // The map only needs the lines, so typing in the table does not draw it again.
  const course = useMemo(() => (osm && mapped ? makeCourse({ name: osm.name, tz: 'UTC', pars: osm.pars, units: osm.units, loops: osm.loops, lines: osm.lines, map: osm.map }) : null), [osm, mapped]);
  const par = rows.reduce((s, r) => s + (Number(r.par) || 0), 0), length = rows.reduce((s, r) => s + (Number(r.length) || 0), 0), long = { length: length.toLocaleString(locale()) };
  return html`
    <div class="start-title"><h1>${t('Check the holes')}</h1><p>${course ? t('Compare the pars and lengths with your scorecard. The pars matter most, they decide how long each hole should take.') : t('Type the pars from your scorecard. The lengths are optional, they make the goal for each hole more exact.')}</p></div>
    <div class=${cx('start-holes', !course && 'by-hand')}>
      <div class="stack">
        <section class="panel panel-body start-fields">
          <${Field} label=${t('Name of the course')} error=${tried && !draft.name.trim() ? t('Type the name of the course.') : ''}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="80" autocomplete="off" value=${draft.name} aria-invalid=${tried && !draft.name.trim()} onInput=${(/** @type {any} */ e) => change({ name: e.target.value })} />`}<//>
          ${osm && osm.courses.length > 1 && html`<${Field} label=${t('Course on this site')} hint=${t('Choose the one you want on the board.')}>${(/** @type {string} */ id) => html`<select id=${id} value=${osm.courses.find(c => osm.name === c.name)?.name ?? osm.courses[0].name}
            onChange=${(/** @type {any} */ e) => setDraft(draftFrom({ .../** @type {Found} */ (found), course: /** @type {Found} */ (found).pick(e.target.value) }, draft))}>${osm.courses.map(c => html`<option value=${c.name}>${t('{name}, {n} holes', { name: c.name, n: c.holes })}</option>`)}</select>`}<//>`}
          ${!course && html`<${ByHand} draft=${draft} change=${change} />`}
          <div class="field"><span class="label">${t('Lengths in')}</span><div><${Choice} label=${t('Unit')} value=${units} options=${[['yd', t('Yards')], ['m', t('Meters')]]} onChange=${(/** @type {'yd'|'m'} */ u) => { if (u !== units) change({ units: u, rows: inUnits(rows, u) }); }} /></div></div>
          ${loops && loops.length > 1 && html`<fieldset class="start-loops"><legend class="label">${t('Names of the nines, in the order they are played')}</legend><div>${loops.map((l, k) => html`<input maxlength="20" aria-label=${t('Name of nine {n}', { n: k + 1 })} value=${l}
            onInput=${(/** @type {any} */ e) => { const all = loops.map((x, i) => (i === k ? e.target.value : x)); change({ loops: all, rows: rows.map((r, i) => ({ ...r, label: labelOf(i, all) })) }); }} />`)}</div></fieldset>`}
        </section>
        ${osm && osm.warnings.length > 0 && html`<div class="note warn start-check"><b>${t('Please check')}</b><ul>${osm.warnings.map(w => html`<li>${said(w)}</li>`)}${osm.lines.length > 0 && !mapped && html`<li>${t('The map needs every hole, so the board starts without it. You can add the map later in the settings.')}</li>`}</ul></div>`}
        ${course && html`<section class="panel start-map" aria-label=${t('Course map')}><${EmptyMap} course=${course} now=${now} /></section>`}
      </div>
      <section class="panel" aria-labelledby="start-card"><div class="panel-head"><h2 id="start-card">${t('Scorecard')}</h2><p class="start-totals">${par > 0 && html`<b>${t('Par {par}', { par })}</b>`}${length > 0 && html`<span class="muted">${units === 'yd' ? t('{length} yards', long) : t('{length} meters', long)}</span>`}</p></div>
        <${Scorecard} rows=${rows} units=${units} columns=${['par', 'length']} titles=${loops ?? null} quiet=${!tried} onChange=${(/** @type {Row[]} */ r) => change({ rows: r })} /></section>
    </div>
    <${Foot} back=${back} error=${tried ? problem : ''} label=${t('Continue')} onNext=${() => { if (problem) { setTried(true); setTimeout(() => /** @type {HTMLElement|null} */ (document.querySelector('.start-main [aria-invalid="true"]'))?.focus()); } else next(); }} />`;
}

/** The number of holes, and all pars in one field. @param {{draft: Draft, change: (p: Partial<Draft>) => void}} p */
function ByHand({ draft, change }) {
  const { rows } = draft;
  const [line, setLine] = useState('');
  const [other, setOther] = useState(!SIZES.includes(rows.length));
  const resize = (/** @type {number} */ count, old = rows) => { const loops = loopsFor(count); change({ loops, rows: makeRows(count, loops, k => ({ par: old[k]?.par ?? null, length: old[k]?.length ?? null })) }); };
  const pars = readPars(line);
  const type = (/** @type {string} */ text) => {
    setLine(text);
    const list = readPars(text)?.slice(0, 36);
    if (!list) return;
    const count = other || list.length <= rows.length ? rows.length : SIZES.find(s => s >= list.length) ?? 36;
    const before = (pars ?? []).length;
    resize(count, Array.from({ length: count }, (_, k) => ({ label: '', length: rows[k]?.length ?? null, par: list[k] ?? (k < before ? null : rows[k]?.par ?? null) })));
  };
  return html`
    <div class="field"><span class="label">${t('Number of holes')}</span><div class="row"><${Choice} label=${t('Number of holes')} value=${other ? 0 : rows.length} options=${[...SIZES.map(s => [s, String(s)]), [0, t('Other')]]}
        onChange=${(/** @type {number} */ s) => { setOther(!s); if (s) resize(s); }} />
      ${other && html`<div class="start-count"><${NumberInput} aria-label=${t('Number of holes')} value=${rows.length} onChange=${(/** @type {number|null} */ v) => { if (v && v >= 1 && v <= 36 && Number.isInteger(v)) resize(v); }} /></div>`}</div></div>
    <${Field} label=${t('All pars in one go')} error=${pars ? '' : t('Only pars from 3 to 7 belong here.')} hint=${line && pars ? n(pars.length, '1 par typed, for hole 1.', '{n} pars typed, for holes 1 to {n}.') : t('Type them one after the other, for example 4 4 3 5. Or fill in the scorecard, it moves on by itself.')}>
      ${(/** @type {string} */ id) => html`<input id=${id} inputmode="numeric" autocomplete="off" value=${line} onInput=${(/** @type {any} */ e) => type(e.target.value)} />`}<//>`;
}

// Step 3

/** Some websites are slower than the manager. Then the logo comes a moment later, as if they had waited for it. @param {AppControl} app @param {string} name @param {import('../logo.js').FoundLogo} best @param {string} site */
async function addLogo({ store }, name, { logo, color }, site) {
  const { course } = store, before = course?.brand;
  if (!course || course.name !== name || before?.logo) return; // they have gone on to something else
  try { await store.saveCourse({ ...course, brand: { logo, color: color ?? before?.color ?? BRAND.color } }); } catch { return; } // it can still be found in the settings
  toast(t('Your logo was found on {site}.', { site }), () => { if (store.course) void store.saveCourse({ ...store.course, brand: before ?? BRAND }); });
}

/** @param {{app: AppControl, store: Store, draft: Draft, change: (p: Partial<Draft>) => void, search: import('./brand.js').Search, look: (site: string, name: string) => void, keep: () => void, later: () => Promise<import('../logo.js').FoundLogo[]>|null, back: () => void}} p */
function PaceStep({ app, store, draft, change, search, look, keep, later, back }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const here = useCourseHere();
  const { units, rows } = draft, now = Date.now();
  /** @type {Course|null} */
  let course = null;
  let problem = '';
  try { course = courseFrom(draft); } catch (e) { problem = said(/** @type {Error} */ (e).message); }
  // What the app suggests, also while a field is empty.
  const main = useMemo(() => makeCourse({ name: 'x', tz: 'UTC', units, pars: rows.map(r => Number(r.par)), lengths: rows.map(r => r.length), loops: draft.loops }), [rows, units, draft.loops]);
  const holes = main.routes[0].holes, advice = defaultGoal(holes.map(i => main.holes[i]), units);
  const goal = { cart: draft.cart ?? advice.cart, walk: draft.walk ?? draft.cart ?? advice.walk };
  const centre = course && centreOf(course);
  const tight = intervalNote(main, draft.interval);

  const save = async () => {
    if (!course) { setError(problem); return; }
    setBusy(true);
    setError('');
    try {
      const { name } = course, logos = later();
      if (store instanceof ServerStore) { await store.saveCourse(course); app.go('sheet'); } else app.use(await startLocal(course), 'sheet');
      toast(t('{name} is ready. Add the groups of today to the tee sheet.', { name }));
      void logos?.then(([best]) => best && addLogo(app, name, best, spoken(search.site)));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); setBusy(false); }
  };
  const keepOld = async () => { const s = await new LocalStore().open(); await s.downloadBackup(); s.close(); };
  return html`
    <div class="start-title"><h1>${t('Set the pace')}</h1><p>${t('These are good starting values. You can change all of them later in the settings.')}</p></div>
    <div class="start-pace">
      <section class="panel" aria-labelledby="start-pace"><div class="panel-head"><h2 id="start-pace">${t('Tee times and goal')}</h2></div><div class="panel-body stack">
        <${Field} label=${t('Minutes between tee times')} hint=${tight?.tone === 'warn' ? '' : tight?.text ?? t('7.5 means 7 and 8 minutes in turn.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${draft.interval} onChange=${(/** @type {number|null} */ v) => change({ interval: v })} /></div>`}<//>
        ${tight?.tone === 'warn' && html`<p class="note warn" role="status">${tight.text}</p>`}
        <${GoalFields} count=${holes.length} cart=${goal.cart} walk=${goal.walk} advice=${advice.cart} onChange=${(/** @type {{cart: number|null, walk: number|null}} */ g) => change({ cart: g.cart ?? NaN, ...(Object.is(g.walk, goal.walk) ? {} : { walk: g.walk ?? NaN }) })} />
        <${ZoneField} value=${draft.tz} now=${now} onChange=${(/** @type {string} */ tz) => change({ tz })} warning=${centre && isFarZone(draft.tz, centre[0], now) ? t('This zone does not seem to fit the place of the course. Choose the zone the course is in.') : ''} />
      </div></section>
      <div class="stack">
        <section class="panel" aria-labelledby="start-brand"><div class="panel-head"><h2 id="start-brand">${t('Logo and color')}</h2></div>
          <div class="panel-body stack"><${BrandFields} name=${draft.name} value=${draft.brand} search=${search} look=${look} onChange=${(/** @type {Draft['brand']} */ brand) => { keep(); change({ brand }); }} /></div></section>
        ${course && html`<section class="panel" aria-labelledby="start-sum"><div class="panel-head"><h2 id="start-sum">${t('What this means')}</h2></div><${Outcome} course=${course} /></section>`}
      </div>
    </div>
    ${here && store.kind !== 'server' && html`<div class="note warn start-note row spread"><p>${t('This browser already has the course {name}. The new course takes its place. The days in the log stay.', { name: here })}</p><button class="btn small" type="button" onClick=${keepOld}>${t('Download a backup first')}</button></div>`}
    <${Foot} back=${back} error=${error || (draft.interval === null || !course ? problem : '')} label=${busy ? t('Saving') : t('Save and open the tee sheet')} busy=${busy} onNext=${save} />`;
}

/**
 * Whether the narrowest hole can take the groups as fast as they start.
 * @param {Course} course @param {number|null} interval @returns {{tone: 'warn'|'', text: string}|null}
 */
export function intervalNote(course, interval) {
  if (!interval) return null;
  const { hole, gap, interval: enough } = narrowest(course), values = { hole: course.holes[hole].label, gap, enough };
  if (interval < gap) return { tone: 'warn', text: t('Hole {hole} can take a new group only every {gap} minutes, so with this interval everybody waits a little longer than the group before. {enough} minutes would leave some room.', values) };
  if (interval < enough) return { tone: '', text: t('Just enough for hole {hole}, which takes a new group every {gap} minutes. {enough} minutes would leave some room.', values) };
  return null;
}

/** @param {{count: number, cart: number|null, walk: number|null, advice?: number, onChange: (g: {cart: number|null, walk: number|null}) => void}} p */
export const GoalFields = ({ count, cart, walk, advice, onChange }) => html`<fieldset class="start-goal"><legend class="label">${n(count, 'Goal for the round, in hours and minutes', 'Goal for {n} holes, in hours and minutes')}</legend>
  <div>${/** @type {const} */ ([['cart', t('Riding'), cart], ['walk', t('Walking'), walk]]).map(([key, name, value]) => html`<${Field} label=${name}>${(/** @type {string} */ id) => html`<${NumberInput} id=${id} inputmode="text" read=${readSpan} show=${showSpan} value=${value} onChange=${(/** @type {number|null} */ v) => onChange({ cart, walk, [key]: v })} />`}<//>`)}</div>
  ${advice !== undefined && html`<p class="hint">${t('Suggested from the holes: {time}. It should be a time people can meet on a busy day.', { time: span(advice) })}</p>`}</fieldset>`;

/** @param {{course: Course}} p */
function Outcome({ course }) {
  const { hole, gap } = narrowest(course), first = Date.UTC(2026, 5, 13, 7);
  return html`<dl class="settings-facts in-panel">
    <div><dt>${t('Course')}</dt><dd>${t('{n} holes, par {par}', { n: course.routes[0].holes.length, par: parOf(course) })}</dd></div>
    <div><dt>${t('Groups an hour')}</dt><dd>${(60 / course.interval).toFixed(1).replace('.0', '')}</dd></div>
    <div><dt>${t('Start at {time}, finish by', { time: clock(first, 'UTC') })}</dt><dd>${clock(first + course.goal.cart * MINUTE, 'UTC')}</dd></div>
    <div><dt>${t('Narrowest hole')}</dt><dd>${t('Hole {hole}, a group every {gap} min', { hole: course.holes[hole].label, gap })}</dd></div>
    <div><dt>${t('Map')}</dt><dd>${isMapped(course) ? t('Included') : t('None, can be added later')}</dd></div></dl>`;
}

/** @param {{back: () => void, onNext: () => void, label: string, error?: string, busy?: boolean}} p */
const Foot = ({ back, onNext, label, error = '', busy = false }) => html`<footer class="start-foot"><div>
  <button class="btn" type="button" onClick=${back}>${t('Back')}</button><p class="error" role="alert">${error}</p>
  <button class="btn main" type="button" disabled=${busy} onClick=${onNext}>${label}</button></div></footer>`;
