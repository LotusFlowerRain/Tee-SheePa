// The frame: which screen is open, and what sits around it.
// @ts-check
import { isMapped } from '../core/course.js';
import { foldDay } from '../core/day.js';
import { readBoard } from '../core/pace.js';
import { addDays, atTime } from '../core/time.js';
import { actionsFor } from './actions.js';
import { AppControl } from './app.js';
import { alone, clock, listed, longDate, n, said, t } from './lang.js';
import { DemoStore } from './stores/demo.js';
import { LocalStore } from './stores/local.js';
import { ServerStore } from './stores/server.js';
import { Choice, Dialog, Icon, Logo, Menu, Toasts, clearToasts, cx, html, render, toast, useEffect, useErrorBoundary, useLayoutEffect, useMemo, useNextFocus, useState } from './ui.js';
import { knowCourse, withGolfers } from './words.js';
import { BookingDialog } from './views/booking.js';
import { CourseHead } from './views/brand.js';
import { CheckInView, DeskCard } from './views/checkin.js';
import { GroupDrawer } from './views/group.js';
import { LiveView } from './views/live.js';
import { MapView } from './views/map-page.js';
import { MarshalView } from './views/marshal.js';
import { PlayersView } from './views/players.js';
import { RadioBox } from './views/radio.js';
import { ReportsView } from './views/reports.js';
import { SettingsView } from './views/settings.js';
import { SheetView } from './views/sheet.js';
import { StartView } from './views/start.js';
import { TvView } from './views/tv.js';

/** @typedef {import('./stores/base.js').Store} Store */
/** @typedef {import('../core/types.d.ts').Board} Board */
/** @typedef {import('../core/types.d.ts').Course} Course */

/** Screens in the sidebar. On a phone the first four are at the bottom, the rest is behind "More". */
const SCREENS = /** @type {const} */ ([
  ['live', () => t('Live board'), 'board', LiveView], ['map', () => t('Course map'), 'map', MapView], ['marshal', () => t('Marshal'), 'marshal', MarshalView], ['sheet', () => t('Tee sheet'), 'sheet', SheetView],
  ['checkin', () => t('Check-in'), 'phone', CheckInView], ['reports', () => t('Reports'), 'report', ReportsView], ['players', () => t('Players'), 'people', PlayersView], ['settings', () => t('Settings'), 'setup', SettingsView],
]);
/** Shorter names for the narrow menu of a phone, where a language needs them. @type {Record<string, (() => string)|undefined>} */
const BRIEF = { map: () => t('Course map|on a phone'), sheet: () => t('Tee sheet|on a phone') };
/** Screens a marshal or a display does not need. */
const HIDDEN = /** @type {Record<string, string[]>} */ ({ marshal: ['checkin', 'reports', 'players', 'settings'], display: ['marshal', 'sheet', 'checkin', 'reports', 'players', 'settings'] });
const PHONE = 4;
/** Screens that choose their own days, or have nothing to do with a day. */
const OWN_DAY = ['marshal', 'checkin', 'reports', 'players', 'settings'];

const route = () => { const [screen, ...sub] = location.hash.replace(/^#\/?/, '').split('/'); return { screen: screen === 'demo' ? 'live' : screen, sub: sub.join('/') }; };

/** @param {{app: AppControl}} p */
function App({ app }) {
  const [, tick] = useState(0);
  const [at, setAt] = useState(route());
  const [picked, pick] = useState(/** @type {string|null} */ (null));
  const [booking, setBooking] = useState(/** @type {{id: string|null}|null} */ (null));
  const { store } = app;
  // These listen from the first moment. An ordinary effect starts a little later, and what happens in between would be missed.
  useLayoutEffect(() => { app.onChange = () => tick(k => k + 1); }, [app]);
  useLayoutEffect(() => store.subscribe(() => tick(k => k + 1)), [store]);
  useLayoutEffect(() => {
    const ask = (/** @type {BeforeUnloadEvent} */ e) => { if (store.atRisk) e.preventDefault(); };
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [store]);
  useLayoutEffect(() => {
    const later = setInterval(() => tick(k => k + 1), 10000);
    const go = () => {
      // A link with a key, or the way to the demo, opens another store.
      if (/^#(k=|\/demo\b)/.test(location.hash)) { location.reload(); return; }
      setAt(route());
      pick(null);
      scrollTo(0, 0);
    };
    addEventListener('hashchange', go);
    return () => { clearInterval(later); removeEventListener('hashchange', go); };
  }, []);

  const { course } = store;
  if (course) knowCourse(course);
  // "Undo" writes into the day on screen, so it goes when the day does.
  useEffect(clearToasts, [store, store.day]);
  // A day that is over is shown as it was at its end, a day to come as it will begin.
  const now = useMoment(store);
  const log = useMemo(() => foldDay(store.events), [store.events]);
  const day = useMemo(() => (store.isToday ? withGolfers(log, store.phones) : log), [log, store.phones, store.isToday]);
  const board = useMemo(() => course && readBoard(course, day, store.live, now), [course, day, store.live, now]);
  const act = useMemo(() => actionsFor(store), [store]);
  // The way from a golfer in a list to the place on the map.
  useEffect(() => { if (at.screen === 'map' && at.sub) pick(at.sub); }, [at]);
  const heading = SCREENS.find(s => s[0] === at.screen)?.[1]() ?? '';
  const name = !course || at.screen === 'start' ? 'Tee-SheePa' : [heading, course.name].filter(Boolean).join(', ');
  useEffect(() => { document.title = name; }, [name]);

  if (!course || !board || at.screen === 'start') return html`<${StartView} app=${app} store=${store} sub=${at.sub} /><${Toasts} />`;
  const readOnly = store.role === 'display';
  const hidden = HIDDEN[store.role] ?? [];
  const first = store.role === 'marshal' ? 'marshal' : 'live';
  const known = SCREENS.find(s => s[0] === at.screen && !hidden.includes(s[0])) ?? SCREENS.find(s => s[0] === first) ?? SCREENS[0];
  const view = { store, board, course, act, picked, onPick: pick, onAdd: () => setBooking({ id: null }), onEdit: () => setBooking({ id: picked }), readOnly, sub: at.sub, app };
  // A television that was just connected opens its own board.
  if (at.screen === 'tv' || (readOnly && location.hash.length < 3)) return html`<${TvView} ...${view} />`;

  const [screen, title, , View] = known;
  const v = picked ? board.byId[picked] : null;
  return html`
    <a class="skip" href="#main" onClick=${(/** @type {Event} */ e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>${t('Skip to content')}</a>
    <div class="frame tint" style=${{ '--brand': course.brand?.color ?? '' }}>
      <${Sidebar} store=${store} course=${course} screen=${screen} hidden=${hidden} calls=${board.hold ? 0 : board.calls.filter(c => c.kind === 'slow' && c.stage === 'new').length} />
      <div class="work">
        ${store instanceof DemoStore && html`<${DemoBar} store=${store} />`}
        <header class="bar">
          <h1>${title()}</h1>${!OWN_DAY.includes(screen) && html`<${DaySwitch} store=${store} course=${course} />`}
          <div class="bar-end">
            ${!readOnly && store.isToday && html`<${RadioBox} ...${view} /><${DayMenu} board=${board} act=${act} />`}
            <${Status} store=${store} />
            <time class="clock">${clock(store.now(), course.tz, true)}</time>
          </div>
        </header>
        ${!store.isToday && store.kind !== 'demo' && !OWN_DAY.includes(screen) && html`<div class="day-other"><b>${alone(longDate(atTime(store.day, 720, course.tz), course.tz))}</b>
          <button class="btn small" type="button" onClick=${() => store.openDay(store.today)}>${t('Back to today')}</button></div>`}
        <${Banner} store=${store} />
        <main id="main" tabindex="-1" class=${cx('page', `page-${screen}`)}><${Safe} key=${screen} View=${View} view=${view} />${store.kind === 'demo' && html`<p class="demo-note">${t('Simulated groups on a map of Stanford Golf Course. Not affiliated with Stanford University.')}</p>`}</main>
      </div>
    </div>
    ${v && !(screen === 'map' && isMapped(course)) && html`<${GroupDrawer} key=${v.id} v=${v} ...${view} onClose=${() => pick(null)} />`}
    ${['manager', 'shop'].includes(store.role) && html`<${DeskCard} ...${view} quiet=${screen === 'checkin' || booking !== null} />`}
    ${booking && html`<${BookingDialog} ...${view} id=${booking.id} onClose=${() => setBooking(null)} />`}
    <${Toasts} />`;
}

/** A mistake in one screen leaves the others alone. @param {{View: any, view: object}} p */
function Safe({ View, view }) {
  const [error] = useErrorBoundary(e => console.error(e));
  return error ? html`<div class="empty"><h2>${t('This screen could not be loaded')}</h2><p>${t('Other screens are not affected.')}</p><button class="btn main" type="button" onClick=${() => location.reload()}>${t('Reload screen')}</button></div>` : html`<${View} ...${view} />`;
}

/** The moment the board shows. @param {Store} store */
function useMoment(store) {
  const { course, day, today } = store, now = store.now();
  if (!course || day === today) return now;
  return day < today ? atTime(addDays(day, 1), 0, course.tz) - 1000 : atTime(day, 0, course.tz);
}

/** @param {{store: Store, course: Course}} p */
function DaySwitch({ store, course }) {
  const go = (/** @type {number} */ n) => { void store.openDay(addDays(store.day, n)); };
  if (store.kind === 'demo') return html`<span class="date">${alone(longDate(store.now(), course.tz))}</span>`;
  return html`<div class="day-switch"><button class="btn icon small quiet" type="button" aria-label=${t('Previous day')} onClick=${() => go(-1)}><${Icon} name="left" size=${16} /></button>
    <label class="date"><span>${store.isToday ? t('Today, {date}', { date: longDate(store.now(), course.tz) }) : alone(longDate(atTime(store.day, 720, course.tz), course.tz))}</span>
      <input type="date" value=${store.day} aria-label=${t('Date shown')} onChange=${(/** @type {any} */ e) => { if (e.target.value) void store.openDay(e.target.value); }} /></label>
    <button class="btn icon small quiet" type="button" aria-label=${t('Next day')} onClick=${() => go(1)}><${Icon} name="right" size=${16} /></button>
    ${!store.isToday && html`<button class="btn small" type="button" onClick=${() => store.openDay(store.today)}>${t('Back to today')}</button>`}</div>`;
}

/** @param {{store: Store, course: Course, screen: string, hidden: string[], calls: number}} p */
function Sidebar({ store, course, screen, hidden, calls }) {
  const { brand } = course;
  const list = SCREENS.filter(s => !hidden.includes(s[0]));
  const [before, after] = t('Powered by {name}').split('{name}');
  const roles = { manager: store.kind === 'server' ? t('Manager') : t('Golf shop'), shop: t('Golf shop'), marshal: t('Marshal|role'), display: t('Display only') };
  const link = (/** @type {typeof SCREENS[number]} */ [id, name, icon], /** @type {string} */ cls = '') => html`
    <a href=${`#/${id}`} class=${cls} aria-current=${screen === id ? 'page' : undefined} title=${name()}><${Icon} name=${icon} size=${19} /><span>${name()}</span>${BRIEF[id] && html`<span class="brief">${BRIEF[id]?.()}</span>`}
      ${id === 'checkin' && store.waiting.length > 0 && html`<span class="count" aria-label=${t('{n} awaiting check-in', { n: store.waiting.length })}>${store.waiting.length}</span>`}
      ${id === 'live' && calls > 0 && html`<span class="count" aria-label=${t('{n} need action', { n: calls })}>${calls}</span>`}</a>`;
  return html`
    <aside class="rail">
      <${CourseHead} name=${course.name} brand=${brand} under=${store.me && store.kind === 'server' ? listed([store.me, roles[store.role].toLowerCase()]) : roles[store.role]} />
      <nav aria-label=${t('Screens')}>
        ${list.map((s, k) => html`${s[0] === 'reports' && html`<h2>${t('Management')}</h2>`}${link(s, k >= PHONE ? 'wide' : '')}`)}
        ${list.length > PHONE && html`<div class="more"><${Menu} className=${cx('more-btn', list.findIndex(s => s[0] === screen) >= PHONE && 'on')} label=${html`<${Icon} name="more" size=${19} /><span>${t('More')}</span>`} title=${t('All screens')}
          items=${list.slice(PHONE).map(([id, name, icon]) => ({ text: name(), icon, onClick: () => { location.hash = `#/${id}`; } }))} /></div>`}</nav>
      <div class="rail-end">
        <a class="powered" href="https://github.com/LotusFlowerRain/Tee-SheePa" target="_blank" rel="noopener"><${Logo} size=${22} /><span>${before}<b>Tee-SheePa</b>${after}</span></a>
      </div>
    </aside>`;
}

/** Days without a backup after which the app asks for one. */
const BACKUP_AFTER = 7;

/** Whether everything is safe, in the words of the store. @param {{store: Store}} p */
const Status = ({ store }) => {
  const { state, text, short = text } = store.health;
  if (store.kind === 'demo') return null;
  if (state === 'ok' && store instanceof LocalStore && store.events.length > 0) {
    const days = store.lastBackup === null ? Infinity : (store.now() - store.lastBackup) / 86_400_000;
    if (days > BACKUP_AFTER) return html`<a class="health waiting" href="#/settings/backup"><i></i><span>${days === Infinity ? t('No backup yet') : t('Last backup {n} days ago', { n: Math.floor(days) })}</span></a>`;
  }
  if (state === 'problem') return null; // see Banner
  if (state === 'waiting') return html`<span class="health waiting" title=${text}><i></i><span class="long">${text}</span><span class="short">${short}</span></span>`;
  return html`<span class="health ok" title=${text}><i></i><span>${store.kind === 'server' ? t('Live') : t('Saved')}</span></span>`;
};

/** What somebody has to know now, below the header. @param {{store: Store}} p */
function Banner({ store }) {
  const [open, setOpen] = useState(false);
  const refused = store instanceof ServerStore ? store.refused : [];
  const { state, text } = store.health;
  return html`
    ${state === 'waiting' && html`<p class="news">${text}</p>`}
    ${state === 'problem' && html`<div class="banner" role="alert"><p>${text}</p>${store.kind === 'server' ? html`<a class="btn small" href="#/start">${t('Reconnect')}</a>` : html`<a class="btn small" href="#/settings/backup">${t('Back up now')}</a>`}</div>`}
    ${refused.length > 0 && html`<div class="banner" role="alert"><p>${n(refused.length, 'The server rejected 1 entry from this device.', 'The server rejected {n} entries from this device.')}</p><button class="btn small" type="button" onClick=${() => setOpen(true)}>${t('View details')}</button></div>`}
    ${open && refused.length > 0 && store instanceof ServerStore && html`<${Dialog} title=${t('Rejected by the server')} onClose=${() => setOpen(false)}>
      <ul class="stack">${refused.slice(0, 20).map(r => html`<li><b>${clock(r.event.at, store.course?.tz ?? 'UTC', true)}</b> ${said(r.why)}</li>`)}</ul>
      <div><button class="btn main" type="button" onClick=${() => { setOpen(false); void store.forgetRefused(); }}>${t('Remove from this device')}</button></div><//>`}`;
}

/** @param {{board: Board, act: import('./actions.js').Actions}} p */
function DayMenu({ board, act }) {
  const [box, press] = useNextFocus(board.hold === null);
  return html`<span class="day-menu" ref=${box} onClick=${press}>${board.hold
    ? html`<button class="btn main" type="button" aria-label=${t('Resume play')} title=${t('Resume play')} onClick=${() => act.resume()}><${Icon} name="play" size=${16} /><span>${t('Resume play')}</span></button>`
    : html`<${Menu} className="btn" label=${html`<${Icon} name="stop" size=${16} /><span>${t('Suspend play')}</span>`} title=${t('Suspend play')} items=${[
      { text: t('Lightning'), icon: 'stop', onClick: () => act.hold('Lightning') }, { text: t('Heavy rain'), icon: 'stop', onClick: () => act.hold('Heavy rain') },
      { text: t('Other reason'), icon: 'stop', onClick: () => act.hold('') },
      { text: board.pathOnly ? t('Cart path only is off') : t('Cart path only'), icon: 'cart', onClick: () => act.paths(!board.pathOnly) }]} />`}</span>`;
}

/** @param {{store: DemoStore}} p */
const DemoBar = ({ store }) => html`
  <div class="demo"><p><b>${t('Demo.')}</b> <span>${t('Simulated Saturday. One group is out of position on hole 9 with three held up behind it. Dispatch a marshal, then run the clock forward.')}</span></p>
    <div class="tools"><button class="btn icon small" type="button" aria-label=${store.speed ? t('Pause') : t('Play')} onClick=${() => store.setSpeed(store.speed ? 0 : 20)}><${Icon} name=${store.speed ? 'pause' : 'play'} size=${16} /></button>
      <${Choice} label=${t('Speed')} value=${store.speed} onChange=${(/** @type {number} */ s) => store.setSpeed(s)} options=${[[1, '1x'], [20, '20x'], [90, '90x']]} />
      <a class="btn demo-about" href="https://lotusflowerrain.github.io/Tee-SheePa/pilot.html">${t('About the pilot')}</a><a class="btn main" href="#/start">${t('Set up your course')}</a></div></div>`;

const app = new AppControl();
await app.start();
const page = /** @type {HTMLElement} */ (document.getElementById('app'));
page.replaceChildren(); // the turning circle of index.html
render(html`<${App} app=${app} />`, page);

// Keeps the app on the device, see sw.js. Not while somebody works on the code, where a stored file is in the way.
if ('serviceWorker' in navigator && !('dev' in document.documentElement.dataset)) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* private window, or an address without HTTPS: the app works, but only online */ });
  navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'new version') toast(t('An update is available.'), () => location.reload(), t('Reload')); });
}
