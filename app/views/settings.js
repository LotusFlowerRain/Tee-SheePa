// Everything about the course, the people who see it, and this device. Changes
// wait in a draft until they are saved, also while another section is open.
// @ts-check
import { makeBackup } from '../../core/backup.js';
import { checkCourse, gapFor, isMapped, shareGoal } from '../../core/course.js';
import { dayKey } from '../../core/time.js';
import { clientLinks } from '../../core/trackers.js';
import { LANGUAGES, alone, clock, flow, longDate, n, said, t } from '../lang.js';
import { canPickFile, download } from '../stores/backup-file.js';
import { LocalStore } from '../stores/local.js';
import { disconnect } from '../stores/open.js';
import { ServerStore } from '../stores/server.js';
import { Chip, Choice, Dialog, Field, Icon, cx, html, toast, useEffect, useMemo, useState } from '../ui.js';
import { span } from '../words.js';
import { BRAND, BrandFields, useLogos } from './brand.js';
import { dayText } from './charts.js';
import { CopyField, EmptyMap, NumberInput, QrCode, Scorecard, ZoneField, fitMins, inUnits, rowProblem } from './course-form.js';
import { FindCourse } from './find-course.js';
import { Confirm, Panel, useLoaded } from './panel.js';
import { PhoneSetup } from './phones.js';
import { VERSION } from '../app.js';
import { ConnectForm, GoalFields, RestoreForm, intervalNote, ownLink } from './start.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../stores/base.js').Role} Role */
/** @typedef {import('../stores/server.js').Link} Link */
/** @typedef {import('./course-form.js').Row} Row */
/** @typedef {import('./find-course.js').Found} Found */
/** @typedef {import('./live.js').ViewProps} ViewProps */
/** What was changed in one section. A map that was found is only taken over when it is saved. @typedef {Partial<Course> & {found?: Found}} Draft */
/**
 * What a section with a draft gets on top.
 * @typedef {{draft: Course & Draft, change: (d: Draft) => void, bar: (p?: {label?: string, problem?: string}) => any}} Editing
 */

const GUIDE = 'https://github.com/LotusFlowerRain/Tee-SheePa/blob/main/docs/hosting.md';
const PROJECT = 'https://github.com/LotusFlowerRain/Tee-SheePa';

const SECTIONS = /** @type {[string, () => string, (p: ViewProps & Editing) => any][]} */ ([
  ['course', () => t('Course'), CourseSection], ['holes', () => t('Holes and pace'), HolesSection], ['map', () => t('Map'), MapSection],
  ['people', () => t('People and screens'), PeopleSection], ['phones', () => t('Golfers\' phones'), PhonesSection], ['trackers', () => t('Trackers'), TrackersSection],
  ['privacy', () => t('Privacy'), PrivacySection], ['backup', () => t('Backup'), BackupSection], ['device', () => t('This device'), DeviceSection],
]);

/** Drafts outlive the screen, so a look at the board in between loses nothing. @type {WeakMap<object, Record<string, Draft>>} */
const kept = new WeakMap();
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => JSON.stringify(a) === JSON.stringify(b);

/** The course with the draft of a section in it. Other sections may have been saved since the draft was begun. @param {Course} course @param {Draft} draft @returns {Course} */
function applied(course, { found, ...draft }) {
  const next = { ...course, ...draft };
  if (found) {
    next.map = found.course.map;
    next.holes = course.holes.map((h, i) => ({ ...h, line: found.course.lines[i] }));
  } else if (draft.holes) next.holes = draft.holes.map((h, i) => ({ ...h, line: course.holes[i].line }));
  else if (next.units !== course.units) next.holes = inUnits(course.holes, next.units);
  return next;
}

/** @param {ViewProps} p */
export function SettingsView(p) {
  const { store, course, sub, app } = p;
  const [, tick] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const drafts = kept.get(store) ?? {};
  const list = store.role === 'manager' ? SECTIONS : SECTIONS.filter(s => s[0] === 'device');
  const [id, title, Section] = list.find(s => s[0] === sub) ?? list[0];
  const waiting = Object.keys(drafts).length > 0;

  useEffect(() => setError(''), [id]);
  useEffect(() => {
    if (!waiting) return;
    const ask = (/** @type {BeforeUnloadEvent} */ e) => e.preventDefault();
    addEventListener('beforeunload', ask);
    return () => removeEventListener('beforeunload', ask);
  }, [waiting]);

  const keep = (/** @type {Draft|null} */ draft) => {
    const { [id]: _, ...others } = kept.get(store) ?? {};
    kept.set(store, draft && Object.keys(draft).length ? { ...others, [id]: draft } : others);
    tick(k => k + 1);
  };
  const change = (/** @type {Draft} */ d) => {
    setError('');
    const all = Object.entries({ ...kept.get(store)?.[id], ...d });
    keep(Object.fromEntries(all.filter(([k, v]) => v !== undefined && !same(v, /** @type {any} */ (course)[k]))));
  };
  const save = async () => {
    setBusy(true);
    try {
      const next = checkCourse(applied(course, drafts[id])), { holes } = drafts;
      await store.saveCourse(next);
      keep(null);
      // A scorecard that is still being edited has its lengths in the old unit.
      if (holes?.holes && next.units !== course.units) kept.set(store, { ...kept.get(store), holes: { ...holes, holes: inUnits(holes.holes, next.units) } });
      toast(store.kind === 'demo' ? t('Changed in the demo. Nothing is saved.') : t('Saved'));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); }
    setBusy(false);
  };
  const dirty = id in drafts;
  const bar = ({ label = t('Save changes'), problem = '' } = {}) => html`<div class=${cx('settings-bar', dirty && 'on')}>
    <button class="btn main" type="button" disabled=${!dirty || busy || !!problem} onClick=${save}>${label}</button>
    ${dirty && html`<button class="btn quiet" type="button" onClick=${() => { setError(''); keep(null); }}>${t('Discard')}</button>`}
    <p class=${error || problem ? 'error' : 'muted small'} role="status">${error || problem || (dirty ? t('Changes are not saved yet.') : store.kind === 'demo' ? t('In the demo nothing is saved.') : '')}</p></div>`;

  return html`<div class="settings">
    <nav class="settings-nav" aria-label=${t('Settings')}>${list.map(([key, name]) => html`<a href=${`#/settings/${key}`} aria-current=${key === id ? 'page' : undefined}>${name()}${key in drafts && html`<i title=${t('Changes are not saved yet.')}><span class="sr">${t('Changes are not saved yet.')}</span></i>`}</a>`)}</nav>
    <label class="settings-pick"><span class="sr">${t('Section')}</span><select value=${id} onChange=${(/** @type {any} */ e) => app.go(`settings/${e.target.value}`)}>${list.map(([key, name]) => html`<option value=${key}>${name()}${key in drafts ? ` (${t('not saved')})` : ''}</option>`)}</select></label>
    <div class=${`settings-page settings-of-${id}`} key=${id}>
      ${store.role !== 'manager' && html`<p class="note small">${t('Only the manager can change the course. These settings are for this device.')}</p>`}
      <h2 class="settings-title">${title()}</h2>
      <${Section} ...${p} draft=${{ ...course, ...drafts[id] }} change=${change} bar=${bar} />
    </div></div>`;
}

// Course

/** @param {ViewProps & Editing} p */
function CourseSection({ store, draft, change, bar }) {
  const brand = draft.brand ?? BRAND, set = (/** @type {typeof BRAND} */ b) => change({ brand: b });
  const [search, look, keep] = useLogos(best => set({ logo: best.logo, color: best.color ?? brand.color }));
  return html`<${Panel} title=${t('Name and time')}>
      <${Field} label=${t('Name of the course')}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="80" autocomplete="off" value=${draft.name} onInput=${(/** @type {any} */ e) => change({ name: e.target.value })} />`}<//>
      <${ZoneField} value=${draft.tz} now=${store.now()} onChange=${(/** @type {string} */ tz) => change({ tz })} />
      <div class="field"><span class="label">${t('Lengths in')}</span><div><${Choice} label=${t('Lengths in')} value=${draft.units} options=${[['yd', t('Yards')], ['m', t('Meters')]]} onChange=${(/** @type {'yd'|'m'} */ units) => change({ units })} /></div>
        <span class="hint">${t('The lengths of the holes are converted when you save.')}</span></div><//>
    <${Panel} title=${t('Logo and color')}><${BrandFields} name=${draft.name} value=${brand} search=${search} look=${look} onChange=${(/** @type {typeof BRAND} */ b) => { keep(); set(b); }} /><//>
    ${bar({ problem: draft.name.trim() ? '' : t('Type the name of the course.') })}`;
}

// Holes and pace

/** @param {ViewProps & Editing} p */
function HolesSection({ course, draft, change, bar }) {
  const { holes, goal, limits, units } = draft;
  const main = draft.routes[0].holes;
  const sum = Math.round(main.reduce((s, i) => s + (Number(holes[i].mins) || 0), 0) * 10) / 10;
  const setGoal = (/** @type {{cart: number|null, walk: number|null}} */ g) => {
    const next = /** @type {Course['goal']} */ (g), moved = next.cart !== goal.cart && next.cart >= 30 && next.cart <= 900;
    change({ goal: next, ...(moved ? { holes: fitMins(course, next.cart) } : {}) });
  };
  const setRows = (/** @type {Row[]} */ rows) => change({ holes: holes.map((h, i) => {
    const row = /** @type {Course['holes'][number]} */ ({ ...h, ...rows[i] });
    // The gap follows the par, unless somebody chose another one.
    const usual = (/** @type {Row} */ r) => gapFor({ par: r.par ?? 4, length: r.length }, course.units);
    return (row.par !== h.par || row.length !== h.length) && h.gap === usual(h) && row.par ? { ...row, gap: usual(row) } : row;
  }) });
  const share = () => {
    const mins = shareGoal(holes, goal.cart * (holes.length / main.length), units);
    change({ holes: fitMins({ ...draft, holes: holes.map((h, i) => ({ ...h, mins: mins[i] })) }, goal.cart) });
  };
  // Named nines are recognised by their labels: R1 to R9.
  const nines = holes.length > 18 ? holes.filter((_, i) => i % 9 === 0).map((h, k) => t('Nine {name}', { name: /^\D/.test(h.label) ? h.label[0] : k + 1 })) : null;
  const note = intervalNote(draft, draft.interval);
  const problem = rowProblem(holes, ['par', 'length', 'mins', 'gap']);
  return html`<${Panel} title=${t('Tee times and goal')}>
      <div class="settings-two">
        <${Field} label=${t('Minutes between tee times')} hint=${t('7.5 means 7 and 8 minutes in turn.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${draft.interval} onChange=${(/** @type {any} */ interval) => change({ interval })} /></div>`}<//>
        <${GoalFields} count=${main.length} cart=${goal.cart} walk=${goal.walk} onChange=${setGoal} />
      </div>
      ${note && html`<p class=${cx('note', note.tone)}>${note.text}</p>`}<//>
    <${Panel} title=${t('Holes')} flush text=${t('Goal: minutes a group of four should need, with the way to the next tee. Gap: minutes before the next group can start the hole.')}>
      <${Scorecard} rows=${holes} units=${units} columns=${['par', 'length', 'mins', 'gap']} titles=${nines} onChange=${setRows} />
      ${sum !== goal.cart && Number.isFinite(goal.cart) && html`<div class="settings-sum"><p>${t('The holes add up to {sum}, the goal is {goal}.', { sum: span(sum), goal: span(goal.cart) })}</p>
        <button class="btn small" type="button" onClick=${() => change({ goal: { cart: sum, walk: Math.max(10, Math.round(goal.walk + sum - goal.cart)) } })}>${t('Use {sum} as the goal', { sum: span(sum) })}</button><button class="btn small" type="button" onClick=${share}>${t('Share the goal among the holes')}</button></div>`}<//>
    <${Panel} title=${t('When the board speaks up')}>
      <div class="settings-two">
        <${Field} label=${t('Falling behind, minutes over the goal')} hint=${t('From here on a group is shown in amber.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${limits.watch} onChange=${(/** @type {any} */ watch) => change({ limits: { ...limits, watch } })} /></div>`}<//>
        <${Field} label=${t('Needs a visit, minutes lost by slow play')} hint=${t('From here on the board suggests to send a marshal.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${limits.act} onChange=${(/** @type {any} */ act) => change({ limits: { ...limits, act } })} /></div>`}<//>
      </div>
      <label class="check"><input type="checkbox" checked=${draft.assumeOnTime} onChange=${(/** @type {any} */ e) => change({ assumeOnTime: e.target.checked })} /><span>${t('Assume that groups start on time')}<br /><span class="muted small">${t('A group counts as teed off at its tee time until somebody says otherwise. Turn this off when a starter taps every group.')}</span></span></label><//>
    ${bar({ problem })}`;
}

// Map

/** @param {ViewProps & Editing} p */
function MapSection({ course, draft, change, bar, store }) {
  const [open, setOpen] = useState(/** @type {''|'find'|'remove'} */ (''));
  const { found } = draft;
  const mapped = isMapped(course), map = found?.course;
  const fits = !!map && map.lines.length === course.holes.length && map.lines.every(Boolean);
  const preview = useMemo(() => (map && fits ? applied(course, { found }) : null), [map, fits, course]);
  const pars = map && fits ? map.pars.flatMap((par, i) => (par === course.holes[i].par ? [] : [course.holes[i].label])) : [];
  const remove = async () => {
    await store.saveCourse({ ...course, map: null, holes: course.holes.map(({ line: _, ...h }) => h) });
    toast(t('The map is removed'), () => { void store.saveCourse(course); });
  };
  if (map && found) {
    return html`<${Panel} title=${map.name} flush text=${found.place.where} end=${html`<button class="btn small" type="button" onClick=${() => { change({ found: undefined }); setOpen('find'); }}>${t('Choose another course')}</button>`}>
        <div class="panel-body stack">
          ${map.courses.length > 1 && html`<${Field} label=${t('Course on this site')}>${(/** @type {string} */ id) => html`<select id=${id} value=${map.name} onChange=${(/** @type {any} */ e) => change({ found: { ...found, course: found.pick(e.target.value) } })}>${map.courses.map(c => html`<option value=${c.name}>${t('{name}, {n} holes', { name: c.name, n: c.holes })}</option>`)}</select>`}<//>`}
          ${!fits ? html`<p class="note warn">${map.lines.length !== course.holes.length ? t('This map has {a} holes and your course has {b}, so they do not fit together.', { a: map.lines.length, b: course.holes.length }) : t('This map does not have all holes yet, so it cannot be used.')}</p>`
            : pars.length ? html`<p class="note warn">${t('The par on the map differs on these holes: {holes}. Check the numbers on the map. Your own pars stay as they are.', { holes: pars.join(', ') })}</p>`
            : html`<p>${t('Check that the numbers on the map are where they belong. Your pars, lengths and goals stay as they are.')}</p>`}</div>
        ${preview && html`<div class="settings-map"><${EmptyMap} course=${preview} now=${store.now()} /></div>`}<//>
      ${bar({ label: t('Use this map'), problem: fits ? '' : t('Choose another map.') })}`;
  }
  return html`<${Panel} title=${mapped ? t('The map of your course') : t('There is no map yet')} flush text=${mapped ? t('The board shows every group on it, and trackers need it to tell the holes apart.') : t('The board works without one. With a map it shows where every group is, and you can use trackers.')}
      end=${mapped && open !== 'find' && html`<div class="row"><button class="btn small" type="button" onClick=${() => setOpen('find')}>${t('Replace')}</button><button class="btn small danger" type="button" onClick=${() => setOpen('remove')}>${t('Remove')}</button></div>`}>
      ${mapped ? html`<div class="settings-map"><${EmptyMap} course=${course} now=${store.now()} /></div>` : open !== 'find' && html`<div class="panel-body"><button class="btn main" type="button" onClick=${() => setOpen('find')}>${t('Find the course on OpenStreetMap')}</button></div>`}<//>
    ${open === 'find' && html`<${Panel} title=${t('Find the course')} end=${html`<button class="btn small quiet" type="button" onClick=${() => setOpen('')}>${t('Cancel')}</button>`}><${FindCourse} start=${course.name} onFound=${(/** @type {Found} */ f) => { setOpen(''); change({ found: f }); }} /><//>`}
    <p class="muted small">${t('The map comes from OpenStreetMap, which volunteers keep up. A mistake there can be corrected by anybody, then load the map again here.')}</p>
    ${open === 'remove' && html`<${Confirm} title=${t('Remove the map?')} text=${t('The board goes on without a map, and trackers can no longer tell which hole a group is on.')} action=${t('Remove the map')} onClose=${() => setOpen('')} onYes=${remove} />`}`;
}

// People and screens

const ROLES = /** @type {[Role, () => string, () => string][]} */ ([
  ['marshal', () => t('Marshal|role'), () => t('Sees the board, notes where groups are and what was said. For phones on the course.')],
  ['shop', () => t('Pro shop'), () => t('Also changes the tee sheet and hands out trackers.')],
  ['display', () => t('Display'), () => t('Only shows the board. For a television in the bar or the starter hut.')],
  ['manager', () => t('Manager'), () => t('Can change everything, also the settings and the links.')],
]);
/** @param {Role} role */
const roleName = role => ROLES.find(r => r[0] === role)?.[1]() ?? role;

/** What a server is good for, and the way to one. @param {ViewProps & {title: string, intro: any}} p */
function ServerOffer({ app, store, title, intro }) {
  const [fresh, setFresh] = useState(/** @type {ServerStore|null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const enter = (/** @type {ServerStore} */ s) => {
    if (store instanceof LocalStore && store.course && s.role === 'manager' && !s.course) setFresh(s);
    else app.use(s, 'live');
  };
  const copy = async () => {
    if (!fresh || !(store instanceof LocalStore)) return;
    setBusy(true);
    try {
      const { course, days, savedAt } = await store.backup();
      if (course) await fresh.restore({ course, days, savedAt });
      app.use(fresh, 'settings/people');
      toast(t('The course is on the server'));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); setBusy(false); }
  };
  return html`<${Panel} title=${title}>${intro}
      <p><a href=${GUIDE} target="_blank" rel="noopener">${t('How to get a server')}</a></p><//>
    <${Panel} title=${t('Connect to a server')}><${ConnectForm} onDone=${enter} /><//>
    ${fresh && html`<${Dialog} title=${t('The server has no course yet')} onClose=${() => app.use(fresh, 'start')}>
      <p>${t('Copy {name} and its log from this browser to the server, or set up a course from the beginning.', { name: store.course?.name ?? '' })}</p>${error && html`<p class="note bad" role="alert">${error}</p>`}
      <div class="dialog-foot"><button class="btn" type="button" disabled=${busy} onClick=${() => app.use(fresh, 'start')}>${t('Set up a new course')}</button><button class="btn main" type="button" disabled=${busy} onClick=${copy}>${busy ? t('Copying') : t('Copy it to the server')}</button></div><//>`}`;
}

const TvPanel = () => html`<${Panel} title=${t('Televisions')} text=${t('The board in large type and without buttons. A screen on this computer can open these addresses right away. Another device needs a link with the role Display first.')}>
  ${/** @type {const} */ ([['#/tv', t('For guests'), t('The map, the next tee times and how long a round takes. No names, and nobody is called slow.')], ['#/tv/staff', t('For the staff'), t('The whole board with names, for a screen behind the desk.')]]).map(([hash, name, hint]) => html`<div class="settings-tv">
    <${CopyField} label=${name} value=${`${location.origin}${location.pathname}${hash}`} hint=${hint} /><a class="btn" href=${hash} target="_blank"><${Icon} name="tv" size=${16} />${t('Open')}</a></div>`)}<//>`;

/** @param {ViewProps & Editing} p */
function PeopleSection(p) {
  const { store } = p;
  return html`${store instanceof ServerStore ? html`<${Links} ...${p} store=${store} />` : html`<${ServerOffer} ...${p} title=${t('Work together through a server')} intro=${html`<p>${flow([t('Right now everything stays in this browser, on this computer.'), t('A small server of your own lets marshals open the board on their phones, shows it on other screens, and takes positions from trackers.'), t('It is free, it belongs to the course, and setting it up takes about ten minutes.')])}</p>`} />`}
    <${TvPanel} />`;
}

/** @param {ViewProps & {store: ServerStore}} p */
function Links({ store, course }) {
  const [links, error, reload] = useLoaded(() => store.links());
  const [adding, setAdding] = useState(false);
  const [gone, setGone] = useState(/** @type {Link|null} */ (null));
  const when = (/** @type {number|null} */ at) => (at === null ? t('Not opened yet') : dayKey(at, course.tz) === store.today ? t('Today, {time}', { time: clock(at, course.tz, true) }) : t('{date}, {time}', { date: longDate(at, course.tz), time: clock(at, course.tz, true) }));
  return html`<${Panel} title=${t('People and screens with a link')} flush text=${t('Everybody opens the board with a link of their own. Delete a link, and that person or screen is out.')}
      end=${html`<button class="btn main small" type="button" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${15} />${t('Add a person or a screen')}</button>`}>
      ${error ? html`<p class="panel-body error">${error}</p>` : !links ? html`<p class="panel-body muted">${t('Loading.')}</p>`
        : html`<div class="scroll-x"><table class="table"><thead><tr><th scope="col">${t('Name')}</th><th scope="col">${t('Role')}</th><th scope="col">${t('Last used')}</th><th scope="col"><span class="sr">${t('Actions')}</span></th></tr></thead>
          <tbody>${links.map(l => html`<tr key=${l.id}><td class="strong">${l.name || t('No name')} ${l.me && html`<${Chip} tone="plain">${t('This device')}<//>`}</td><td>${roleName(l.role)}</td><td>${when(l.usedAt)}</td>
            <td class="num"><button class="btn icon small quiet" type="button" aria-label=${t('Delete the link of {name}', { name: l.name || roleName(l.role) })} title=${t('Delete the link')} onClick=${() => setGone(l)}><${Icon} name="trash" size=${16} /></button></td></tr>`)}</tbody></table></div>`}<//>
    ${adding && html`<${AddLink} store=${store} onClose=${() => { setAdding(false); void reload(); }} />`}
    ${gone && html`<${Confirm} title=${t('Delete the link of {name}?', { name: gone.name || roleName(gone.role) })} text=${gone.me ? t('This is the link of this device. You need another link to come back.') : t('The device that uses it can no longer read or write anything. What was entered with it stays in the log.')} action=${t('Delete the link')}
      onClose=${() => setGone(null)} onYes=${async () => { await store.removeLink(gone.id); toast(t('The link is deleted')); await reload(); }} />`}`;
}

/** @param {{store: ServerStore, onClose: () => void}} p */
function AddLink({ store, onClose }) {
  const [name, setName] = useState('');
  const [role, setRole] = useState(/** @type {Role} */ ('marshal'));
  const [link, setLink] = useState(/** @type {Link|null} */ (null));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (/** @type {Event} */ e) => {
    e.preventDefault();
    setBusy(true);
    try { setLink(await store.addLink(role, name.trim())); } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
    setBusy(false);
  };
  if (link?.url) {
    return html`<${Dialog} title=${t('The link for {name}', { name: link.name || roleName(link.role) })} onClose=${onClose}>
      <p class="note warn">${t('This link is shown only once. Scan it or send it now. If it gets lost, delete it and make a new one.')}</p>
      ${/^http:\/\/(localhost|127\.|\[::1\])/.test(link.url) && html`<p class="note bad">${t('This link only works on this computer. For other devices open the board through its https address first, and make the link there.')}</p>`}
      <div class="settings-link"><${QrCode} text=${link.url} label=${t('QR code with the link')} /><div class="stack"><p>${link.role === 'display' ? t('Open the link in the browser of the television.') : t('Point the camera of the phone at the code, then open the page. It can be added to the home screen like an app.')}</p>
        <${CopyField} label=${t('Link')} value=${link.url} /></div></div>
      <div><button class="btn main" type="button" onClick=${onClose}>${t('Done')}</button></div><//>`;
  }
  return html`<${Dialog} title=${t('Add a person or a screen')} onClose=${onClose}><form class="stack settings-add" onSubmit=${add}>
    <${Field} label=${t('Name')} hint=${t('A first name or a place is enough, for example Sam or Clubhouse TV.')} error=${error}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="40" autocomplete="off" value=${name} onInput=${(/** @type {any} */ e) => setName(e.target.value)} />`}<//>
    <fieldset class="settings-roles"><legend class="label">${t('Role')}</legend>${ROLES.map(([key, title, text]) => html`<label class="check"><input type="radio" name="role" checked=${role === key} onChange=${() => setRole(key)} /><span><b>${title()}</b><small>${text()}</small></span></label>`)}</fieldset>
    <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn main" type="submit" disabled=${busy || !name.trim()}>${t('Make the link')}</button></div></form><//>`;
}

// Phones

/** @param {ViewProps & Editing} p */
function PhonesSection(p) {
  const { store, course } = p;
  if (store.kind !== 'local') return html`<${PhoneSetup} ...${p} />`;
  return html`<${ServerOffer} ...${p} title=${t('Golfers share their own phone')} intro=${html`<p>${t('Golfers scan a code in the pro shop and choose their tee time. You see each of them on the map until the round is over, and they see how far it is to every green. No app, no account, no name.')} <a href="round.html#demo" target="_blank">${t('See the page for golfers')}</a></p>
    <ul class="settings-list"><li>${t('It needs a server of your own, which receives the positions. It is free.')}</li>
      <li>${isMapped(course) ? t('A map with every hole. Your course has one.') : html`${t('A map with every hole.')} <a href="#/settings/map">${t('Add the map')}</a>`}</li></ul>`} />`;
}

// Trackers

/** @param {ViewProps & Editing} p */
function TrackersSection(p) {
  const { store, course } = p;
  if (store instanceof ServerStore) return html`<${TrackerSetup} ...${p} store=${store} />`;
  return html`<${ServerOffer} ...${p} title=${t('What trackers need')} intro=${html`<p>${t('A tracker shows by itself which hole a group is on. It is optional, and the board is complete without any. You need:')}</p>
    <ul class="settings-list"><li>${t('A server of your own, which receives the positions. It is free.')}</li>
      <li>${isMapped(course) ? t('A map with every hole. Your course has one.') : html`${t('A map with every hole.')} <a href="#/settings/map">${t('Add the map')}</a>`}</li>
      <li>${t('Old phones with the free app Traccar Client, or GPS trackers that send to a web address. They belong to the course and stay in the cart or on the bag.')}</li></ul>`} />`;
}

const MOST_CODES = 60;
/** @param {ViewProps & {store: ServerStore}} p */
function TrackerSetup({ store, course }) {
  const [address, error] = useLoaded(() => store.trackAddress());
  const [renewed, setRenewed] = useState('');
  const [asking, setAsking] = useState(false);
  const [name, setName] = useState(t('Cart'));
  const [from, setFrom] = useState(/** @type {number|null} */ (1));
  const [to, setTo] = useState(/** @type {number|null} */ (6));
  const at = renewed || address;
  const count = (to ?? 0) - (from ?? 0) + 1, fine = Number.isInteger(count) && count >= 1 && count <= MOST_CODES && !!name.trim();
  const codes = useMemo(() => (at && fine ? Array.from({ length: count }, (_, k) => { const device = `${name.trim()} ${Number(from) + k}`; return { device, ...clientLinks(at, device) }; }) : []), [at, name, from, count, fine]);
  return html`${!isMapped(course) && html`<p class="note warn">${t('Trackers need a map with every hole.')} <a href="#/settings/map">${t('Add the map')}</a></p>`}
    <${Panel} title=${t('Phones with Traccar Client')} text=${t('One code for each phone. It fills in the address, the name and how often the phone reports.')} end=${codes.length > 0 && html`<button class="btn small" type="button" onClick=${() => print()}><${Icon} name="print" size=${16} />${t('Print')}</button>`}>
      <ol class="settings-list"><li>${t('Install the free app Traccar Client on the phone and allow the location always.')}</li><li>${t('In the app, open the settings, tap the QR symbol and scan the code of this phone.')}</li><li>${t('Go back and turn on tracking. The phone shows up under Trackers within a minute.')}</li></ol>
      <div class="settings-codes-form">
        <${Field} label=${t('Name')}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="24" autocomplete="off" value=${name} onInput=${(/** @type {any} */ e) => setName(e.target.value)} />`}<//>
        <${Field} label=${t('From')}>${(/** @type {string} */ id) => html`<${NumberInput} id=${id} inputmode="numeric" value=${from} onChange=${setFrom} />`}<//>
        <${Field} label=${t('To')}>${(/** @type {string} */ id) => html`<${NumberInput} id=${id} inputmode="numeric" value=${to} onChange=${setTo} />`}<//></div>
      <p class="muted small">${t('A phone reports once a minute, also with its screen off. Keep it on a charger and out of the sun.')}</p>
      ${!fine && html`<p class="error">${t('Type a name and two numbers, for {n} codes or fewer at a time.', { n: MOST_CODES })}</p>`}
      ${codes.length > 0 && html`<ul class="settings-codes">${codes.map(c => html`<li key=${c.device}><${QrCode} text=${c.scan} label=${t('QR code for {name}', { name: c.device })} /><b>${c.device}</b></li>`)}</ul>`}<//>
    <${Panel} title=${t('Other trackers')} text=${t('For GPS trackers, OwnTracks, a Traccar server or a LoRaWAN network.')}>
      ${error ? html`<p class="error">${error}</p>` : at && html`<${CopyField} label=${t('Address to send positions to')} value=${at} hint=${t('Works like a key: whoever knows it can send positions, but cannot read anything.')} />`}
      <div><button class="btn danger" type="button" onClick=${() => setAsking(true)}>${t('Make a new address')}</button></div><//>
    ${asking && html`<${Confirm} title=${t('Make a new address?')} text=${t('The old address stops working at once. Every phone and every tracker has to be set up again.')} action=${t('Make a new address')} onClose=${() => setAsking(false)} onYes=${async () => { setRenewed(await store.trackAddress(true)); toast(t('The address is new')); }} />`}`;
}

// Privacy

/** @param {ViewProps & Editing} p */
function PrivacySection({ store, draft, change, bar }) {
  const days = draft.keepNamesDays;
  const problem = Number.isInteger(days) && days >= 0 && days <= 30 ? '' : t('Choose a whole number from 0 to 30.');
  const lists = [
    [t('What is stored'), [t('The tee sheet: names, group sizes and cart numbers'), t('When a group started, was seen and finished'), t('What the marshals noted, with their first name, until you delete the day'), t('The latest position of each tracker'), t('The latest position of a golfer who shares their phone, until the round is over')]],
    [t('What is not stored'), [t('Phone numbers, email addresses or anything else about players'), t('Where a tracker has been. Each position replaces the last one'), t('Anything for advertising or statistics by others')]],
  ];
  return html`<${Panel} title=${t('Names of players')}>
      <${Field} label=${t('Days to keep names')} hint=${days === 0 ? t('Names and notes are erased the night after the round.') : problem ? t('From 0 to 30.') : n(days, 'Names and notes are erased one day after the round.', 'Names and notes are erased {n} days after the round.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} inputmode="numeric" value=${days} onChange=${(/** @type {any} */ keepNamesDays) => change({ keepNamesDays })} /></div>`}<//>
      <p class="muted">${t('Times stay, so the reports remain complete. Names in backup files that you downloaded are not erased.')}</p>
      ${bar({ problem })}<//>
    <div class="settings-two wide">${lists.map(([title, list]) => html`<${Panel} title=${title}><ul class="settings-list">${/** @type {string[]} */ (list).map(x => html`<li>${x}</li>`)}</ul><//>`)}</div>
    <p class="muted small">${flow([store.kind === 'server' ? t('Everything is on the server of your course and on the devices with a link. Nobody else receives it.') : t('Everything is in this browser on this computer. Nobody else receives it.'), t('When you switch a map to the aerial photo, it comes from the US Geological Survey, which only sees which piece of ground is shown.')])}</p>
    <${DeleteDay} store=${store} />`;
}

/** @param {{store: ViewProps['store']}} p */
function DeleteDay({ store }) {
  const [days, error, reload] = useLoaded(() => store.days());
  const [day, setDay] = useState('');
  const [asking, setAsking] = useState(false);
  const name = (/** @type {string} */ d) => d && dayText(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const remove = async () => {
    if (store instanceof ServerStore || store instanceof LocalStore) { await store.deleteDay(day); toast(t('{day} is deleted', { day: name(day) })); } else toast(t('The demo keeps its days.'));
    setDay('');
    await reload();
  };
  return html`<${Panel} title=${t('Delete a day')} text=${t('Erases the tee sheet, all times and all notes of that day, also from the reports.')}>
      ${error ? html`<p class="error">${error}</p>` : days && !days.length ? html`<p class="muted">${t('There is no day in the log yet.')}</p>` : html`<div class="settings-delete"><${Field} label=${t('Day')}>${(/** @type {string} */ id) => html`<select id=${id} value=${day} onChange=${(/** @type {any} */ e) => setDay(e.target.value)}><option value="">${t('Choose a day')}</option>${days?.map(d => html`<option value=${d}>${alone(name(d))}</option>`)}</select>`}<//>
        <button class="btn danger" type="button" disabled=${!day} onClick=${() => setAsking(true)}>${t('Delete this day')}</button></div>`}<//>
    ${asking && html`<${Confirm} title=${t('Delete {day}?', { day: name(day) })} text=${t('This cannot be undone. A backup from before still has the day in it.')} action=${t('Delete this day')} onClose=${() => setAsking(false)} onYes=${remove} />`}`;
}

// Backup

/** @param {ViewProps & Editing} p */
function BackupSection({ store, course, app }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const local = store instanceof LocalStore ? store : null, server = store instanceof ServerStore ? store : null;
  const run = (/** @type {() => Promise<any>} */ work, /** @type {string} */ done) => async () => {
    setBusy(true);
    setError('');
    try { if (await work() !== false) toast(done); } catch (e) { setError(said(/** @type {Error} */ (e).message)); }
    setBusy(false);
  };
  const save = async () => {
    if (local) return local.downloadBackup();
    const backup = server ? await server.backup() : makeBackup({ course, days: { [store.day]: store.events } });
    download(`tee-sheepa-backup-${store.today}.json`, JSON.stringify(backup));
  };
  const file = local?.backupFile ?? null;
  const last = local?.lastBackup ? t('{date}, {time}', { date: longDate(local.lastBackup, course.tz), time: clock(local.lastBackup, course.tz, true) }) : t('Never');
  return html`<${Panel} title=${t('Make a backup')} text=${server ? t('Everything is on the server. A backup file is your own copy, for example on the first day of each month.') : t('Everything is in this browser only. If somebody clears it or the computer breaks, a backup file is all that is left.')}>
      ${local && html`<dl class="settings-facts"><div><dt>${t('Last backup')}</dt><dd>${local.lastBackup ? last : html`<${Chip} tone="warn">${last}<//>`}</dd></div>
        ${canPickFile() && html`<div><dt>${t('File that is kept up to date')}</dt><dd>${file ? html`${file.name} <${Chip} tone=${file.state === 'ok' ? 'ok' : 'warn'}>${file.state === 'ok' ? t('Up to date') : file.state === 'ask' ? t('Needs your permission') : t('Cannot be written')}<//>` : t('None')}</dd></div>`}</dl>
        ${file?.state === 'ask' && html`<p class="note warn">${t('The browser asks again after every restart. Allow it, and the file is written once an hour.')}</p>`}
        ${file?.state === 'failed' && html`<p class="note warn">${t('The file could not be written. It may have been moved, or be open in another program. Choose it again.')}</p>`}`}
      ${error && html`<p class="note bad" role="alert">${error}</p>`}
      <div class="row">
        ${local && file?.state === 'ask' && html`<button class="btn main" type="button" onClick=${run(() => local.allowBackupFile(), t('The backup file is up to date'))}>${t('Allow writing to the file')}</button>`}
        ${local && canPickFile() && html`<button class=${cx('btn', !file && 'main')} type="button" disabled=${busy} onClick=${run(() => local.chooseBackupFile(), t('The backup is written once an hour from now on'))}>${file ? t('Choose another file') : t('Choose a file that is kept up to date')}</button>`}
        <button class=${cx('btn', !(local && canPickFile()) && 'main')} type="button" disabled=${busy} onClick=${run(save, t('The backup is in your downloads'))}><${Icon} name="download" size=${16} />${t('Download a backup')}</button></div>
      ${local && canPickFile() && html`<p class="muted small">${t('Pick a place outside this computer if you can, such as a folder that is synchronized or a USB stick.')}</p>`}<//>
    <${Panel} title=${t('Restore a backup')}>${store.kind === 'demo' ? html`<p>${t('The demo stays as it is. To continue with a backup of your own, restore it where you set up a course.')}</p><div><a class="btn" href="#/start">${t('Set up your course')}</a></div>`
      : html`<${RestoreForm} current=${course.name} onRestore=${async (/** @type {any} */ b) => { await /** @type {LocalStore|ServerStore} */ (store).restore(b); toast(t('{name} is restored', { name: b.course.name })); app.go('live'); }} />`}<//>`;
}

// This device

/** @param {ViewProps & Editing} p */
function DeviceSection({ app, store }) {
  const [leaving, setLeaving] = useState(false);
  const server = store instanceof ServerStore ? store : null;
  // Whatever this browser belongs to, and the set up when that is nothing.
  const own = async () => { await app.reopen('live'); if (app.store.kind === 'demo') app.go('start'); };
  return html`<${Panel} title=${t('Language and look')}>
      <${Field} label=${t('Language')}>${(/** @type {string} */ id) => html`<div class="settings-narrow"><select id=${id} value=${app.language} onChange=${(/** @type {any} */ e) => app.setLanguage(e.target.value)}>${Object.entries(LANGUAGES).map(([code, name]) => html`<option value=${code}>${name}</option>`)}</select></div>`}<//>
      <div class="field"><span class="label">${t('Theme')}</span><div><${Choice} label=${t('Theme')} value=${app.theme} options=${[['auto', t('Same as the device')], ['light', t('Light')], ['dark', t('Dark')]]} onChange=${(/** @type {'auto'} */ v) => app.setTheme(v)} /></div></div><//>
    ${server && html`<${Panel} title=${t('Server')} text=${server.address || location.origin} end=${html`<button class="btn small danger" type="button" onClick=${() => setLeaving(true)}>${t('Disconnect')}</button>`}>
      <${CopyField} label=${t('Your link')} value=${ownLink(server)} hint=${t('It opens the board as {role} on another device of yours. Keep it to yourself, it works like a key.', { role: roleName(server.role) })} /><//>`}
    <${Panel} title=${t('Demo')} text=${store.kind === 'demo' ? t('A made-up Saturday on the Stanford Golf Course. Nothing you do here is saved.') : t('Practice with a made-up Saturday. Your own course stays as it is.')}
      end=${store.kind === 'demo' ? html`<button class="btn small" type="button" onClick=${own}>${t('Open your own course')}</button>` : html`<button class="btn small" type="button" onClick=${() => app.reopen('demo')}>${t('Open the demo')}</button>`} flush />
    ${store.kind !== 'demo' && store.role === 'manager' && html`<${Panel} title=${t('Another course')} text=${t('Go through the set up again. The course you have now is replaced at the end, not before.')} end=${html`<a class="btn small" href="#/start">${t('Set up another course')}</a>`} flush />`}
    <p class="muted small">${t('Tee-SheePa {version}, free and open source under the MIT license.', { version: VERSION })} <a href=${PROJECT} target="_blank" rel="noopener">${t('Source code and help')}</a></p>
    ${leaving && server && html`<${Confirm} title=${t('Disconnect this device?')} text=${t('This browser forgets the server and the link. The course and the log stay on the server. Copy your link first, you need it to come back.')} action=${t('Disconnect')} onClose=${() => setLeaving(false)} onYes=${async () => { await disconnect(); await app.reopen('live'); }}>
      <${CopyField} label=${t('Your link')} value=${ownLink(server)} /><//>`}`;
}
