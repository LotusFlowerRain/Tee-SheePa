// Everything about the course, the people who see it, and this device. Changes
// wait in a draft until they are saved, also while another section is open.
// @ts-check
import { makeBackup } from '../../core/backup.js';
import { checkCourse, gapFor, isMapped, shareGoal } from '../../core/course.js';
import { dayKey } from '../../core/time.js';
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
import { ServerOffer } from './online.js';
import { VERSION } from '../app.js';
import { GoalFields, RestoreForm, intervalNote } from './start.js';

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

const PROJECT = 'https://github.com/LotusFlowerRain/Tee-SheePa';

const SECTIONS = /** @type {[string, () => string, (p: ViewProps & Editing) => any][]} */ ([
  ['course', () => t('Course'), CourseSection], ['holes', () => t('Holes and time par'), HolesSection], ['map', () => t('Map'), MapSection],
  ['people', () => t('Users and devices'), PeopleSection],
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
      toast(store.kind === 'demo' ? t('Updated in the demo. Changes are not saved.') : t('Saved'));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); }
    setBusy(false);
  };
  const dirty = id in drafts;
  const bar = ({ label = t('Save changes'), problem = '' } = {}) => html`<div class=${cx('settings-bar', dirty && 'on')}>
    <button class="btn main" type="button" disabled=${!dirty || busy || !!problem} onClick=${save}>${label}</button>
    ${dirty && html`<button class="btn quiet" type="button" onClick=${() => { setError(''); keep(null); }}>${t('Discard')}</button>`}
    <p class=${error || problem ? 'error' : 'muted small'} role="status">${error || problem || (dirty ? t('You have unsaved changes.') : store.kind === 'demo' ? t('The demo does not save changes.') : '')}</p></div>`;

  return html`<div class="settings">
    <nav class="settings-nav" aria-label=${t('Settings')}>${list.map(([key, name]) => html`<a href=${`#/settings/${key}`} aria-current=${key === id ? 'page' : undefined}>${name()}${key in drafts && html`<i title=${t('You have unsaved changes.')}><span class="sr">${t('You have unsaved changes.')}</span></i>`}</a>`)}</nav>
    <label class="settings-pick"><span class="sr">${t('Section')}</span><select value=${id} onChange=${(/** @type {any} */ e) => app.go(`settings/${e.target.value}`)}>${list.map(([key, name]) => html`<option value=${key}>${name()}${key in drafts ? ` (${t('unsaved')})` : ''}</option>`)}</select></label>
    <div class=${`settings-page settings-of-${id}`} key=${id}>
      ${store.role !== 'manager' && html`<p class="note small">${t('Only a manager can change course settings. The settings below apply to this device.')}</p>`}
      <h2 class="settings-title">${title()}</h2>
      <${Section} ...${p} draft=${{ ...course, ...drafts[id] }} change=${change} bar=${bar} />
    </div></div>`;
}

// Course

/** @param {ViewProps & Editing} p */
function CourseSection({ store, draft, change, bar }) {
  const brand = draft.brand ?? BRAND, set = (/** @type {typeof BRAND} */ b) => change({ brand: b });
  const [search, look, keep] = useLogos(best => set({ logo: best.logo, color: best.color ?? brand.color }));
  return html`<${Panel} title=${t('Course details')}>
      <${Field} label=${t('Course name')}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="80" autocomplete="off" value=${draft.name} onInput=${(/** @type {any} */ e) => change({ name: e.target.value })} />`}<//>
      <${ZoneField} value=${draft.tz} now=${store.now()} onChange=${(/** @type {string} */ tz) => change({ tz })} />
      <div class="field"><span class="label">${t('Yardage units')}</span><div><${Choice} label=${t('Yardage units')} value=${draft.units} options=${[['yd', t('Yards')], ['m', t('Meters')]]} onChange=${(/** @type {'yd'|'m'} */ units) => change({ units })} /></div>
        <span class="hint">${t('Hole lengths are converted when you save.')}</span></div><//>
    <${Panel} title=${t('Branding')}><${BrandFields} name=${draft.name} value=${brand} search=${search} look=${look} onChange=${(/** @type {typeof BRAND} */ b) => { keep(); set(b); }} /><//>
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
  return html`<${Panel} title=${t('Tee times and time par')}>
      <div class="settings-two">
        <${Field} label=${t('Tee time interval, minutes')} hint=${t('7.5 alternates 7 and 8 minutes.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${draft.interval} onChange=${(/** @type {any} */ interval) => change({ interval })} /></div>`}<//>
        <${GoalFields} count=${main.length} cart=${goal.cart} walk=${goal.walk} onChange=${setGoal} />
      </div>
      ${note && html`<p class=${cx('note', note.tone)}>${note.text}</p>`}<//>
    <${Panel} title=${t('Holes')} flush text=${t('Time par: minutes allotted to a foursome, including the transfer to the next tee. Minimum gap: minutes before the next group can tee off on the hole.')}>
      <${Scorecard} rows=${holes} units=${units} columns=${['par', 'length', 'mins', 'gap']} titles=${nines} onChange=${setRows} />
      ${sum !== goal.cart && Number.isFinite(goal.cart) && html`<div class="settings-sum"><p>${t('Hole times total {sum}. Time par for the round is {goal}.', { sum: span(sum), goal: span(goal.cart) })}</p>
        <button class="btn small" type="button" onClick=${() => change({ goal: { cart: sum, walk: Math.max(10, Math.round(goal.walk + sum - goal.cart)) } })}>${t('Use {sum} as time par', { sum: span(sum) })}</button><button class="btn small" type="button" onClick=${share}>${t('Distribute time par across holes')}</button></div>`}<//>
    <${Panel} title=${t('Alert thresholds')}>
      <div class="settings-two">
        <${Field} label=${t('Watch, minutes over time par')} hint=${t('The group is shown in amber.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${limits.watch} onChange=${(/** @type {any} */ watch) => change({ limits: { ...limits, watch } })} /></div>`}<//>
        <${Field} label=${t('Out of position, minutes of slow play')} hint=${t('The board recommends dispatching a marshal.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} value=${limits.act} onChange=${(/** @type {any} */ act) => change({ limits: { ...limits, act } })} /></div>`}<//>
      </div>
      <label class="check"><input type="checkbox" checked=${draft.assumeOnTime} onChange=${(/** @type {any} */ e) => change({ assumeOnTime: e.target.checked })} /><span>${t('Assume on-time starts')}<br /><span class="muted small">${t('Groups are recorded as teed off at their tee time unless changed. Turn this off if a starter records each group.')}</span></span></label><//>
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
    toast(t('Map removed'), () => { void store.saveCourse(course); });
  };
  if (map && found) {
    return html`<${Panel} title=${map.name} flush text=${found.place.where} end=${html`<button class="btn small" type="button" onClick=${() => { change({ found: undefined }); setOpen('find'); }}>${t('Choose another course')}</button>`}>
        <div class="panel-body stack">
          ${map.courses.length > 1 && html`<${Field} label=${t('Course at this facility')}>${(/** @type {string} */ id) => html`<select id=${id} value=${map.name} onChange=${(/** @type {any} */ e) => change({ found: { ...found, course: found.pick(e.target.value) } })}>${map.courses.map(c => html`<option value=${c.name}>${t('{name}, {n} holes', { name: c.name, n: c.holes })}</option>`)}</select>`}<//>`}
          ${!fits ? html`<p class="note warn">${map.lines.length !== course.holes.length ? t('This map has {a} holes and your course has {b}. They do not match.', { a: map.lines.length, b: course.holes.length }) : t('This map is missing holes and cannot be used.')}</p>`
            : pars.length ? html`<p class="note warn">${t('Par on the map differs on these holes: {holes}. Check the hole numbers on the map. Your pars are not changed.', { holes: pars.join(', ') })}</p>`
            : html`<p>${t('Confirm that hole numbers on the map are correct. Your pars, lengths and time par are not changed.')}</p>`}</div>
        ${preview && html`<div class="settings-map"><${EmptyMap} course=${preview} now=${store.now()} /></div>`}<//>
      ${bar({ label: t('Use this map'), problem: fits ? '' : t('Choose another map.') })}`;
  }
  return html`<${Panel} title=${mapped ? t('Your course map') : t('No course map')} flush text=${mapped ? t('Used to show group positions and to match golfer phones to holes.') : t('The board works without a map. Adding one shows group positions and enables golfer check-in by phone.')}
      end=${mapped && open !== 'find' && html`<div class="row"><button class="btn small" type="button" onClick=${() => setOpen('find')}>${t('Replace')}</button><button class="btn small danger" type="button" onClick=${() => setOpen('remove')}>${t('Remove')}</button></div>`}>
      ${mapped ? html`<div class="settings-map"><${EmptyMap} course=${course} now=${store.now()} /></div>` : open !== 'find' && html`<div class="panel-body"><button class="btn main" type="button" onClick=${() => setOpen('find')}>${t('Find the course on OpenStreetMap')}</button></div>`}<//>
    ${open === 'find' && html`<${Panel} title=${t('Find the course')} end=${html`<button class="btn small quiet" type="button" onClick=${() => setOpen('')}>${t('Cancel')}</button>`}><${FindCourse} start=${course.name} onFound=${(/** @type {Found} */ f) => { setOpen(''); change({ found: f }); }} /><//>`}
    <p class="muted small">${t('Map data comes from OpenStreetMap and is maintained by volunteers. Correct errors there, then reload the map here.')}</p>
    ${open === 'remove' && html`<${Confirm} title=${t('Remove course map?')} text=${t('The board continues without a map. Golfer check-in by phone will be unavailable.')} action=${t('Remove map')} onClose=${() => setOpen('')} onYes=${remove} />`}`;
}

// People and screens

const ROLES = /** @type {[Role, () => string, () => string][]} */ ([
  ['marshal', () => t('Marshal|role'), () => t('View the board, record group positions and log contacts. For phones on the course.')],
  ['shop', () => t('Golf shop'), () => t('Marshal access, plus tee sheet and golfer check-in.')],
  ['display', () => t('Display only'), () => t('View only. For a TV in the grill or starter hut.')],
  ['manager', () => t('Manager'), () => t('Full access, including settings and access links.')],
]);
/** @param {Role} role */
const roleName = role => ROLES.find(r => r[0] === role)?.[1]() ?? role;

const TvPanel = () => html`<${Panel} title=${t('TV displays')} text=${t('Large-format, view only. Screens on this computer can open these addresses directly. Other devices need an access link with the Display only role.')}>
  ${/** @type {const} */ ([['#/tv', t('For guests'), t('Map, upcoming tee times and current round time. No names and no pace status by group.')], ['#/tv/staff', t('For the staff'), t('Full board with names, for a screen behind the counter.')]]).map(([hash, name, hint]) => html`<div class="settings-tv">
    <${CopyField} label=${name} value=${`${location.origin}${location.pathname}${hash}`} hint=${hint} /><a class="btn" href=${hash} target="_blank"><${Icon} name="tv" size=${16} />${t('Open')}</a></div>`)}<//>`;

/** @param {ViewProps & Editing} p */
function PeopleSection(p) {
  const { store } = p;
  return html`${store instanceof ServerStore ? html`<${Links} ...${p} store=${store} />` : html`<${ServerOffer} ...${p} after="settings/people" title=${t('Share across devices')} intro=${html`<p>${flow([t('Data is currently stored in this browser only.'), t('Going online adds marshal phones, golfer check-in and additional screens.')])}</p>`} />`}
    <${TvPanel} />`;
}

/** @param {ViewProps & {store: ServerStore}} p */
function Links({ store, course }) {
  const [links, error, reload] = useLoaded(() => store.links());
  const [adding, setAdding] = useState(false);
  const [gone, setGone] = useState(/** @type {Link|null} */ (null));
  const when = (/** @type {number|null} */ at) => (at === null ? t('Not opened yet') : dayKey(at, course.tz) === store.today ? t('Today, {time}', { time: clock(at, course.tz, true) }) : t('{date}, {time}', { date: longDate(at, course.tz), time: clock(at, course.tz, true) }));
  return html`<${Panel} title=${t('Access links')} flush text=${t('Each person or device has its own link. Deleting a link revokes access.')}
      end=${html`<button class="btn main small" type="button" onClick=${() => setAdding(true)}><${Icon} name="plus" size=${15} />${t('Add user or device')}</button>`}>
      ${error ? html`<p class="panel-body error">${error}</p>` : !links ? html`<p class="panel-body muted">${t('Loading.')}</p>`
        : html`<div class="scroll-x"><table class="table"><thead><tr><th scope="col">${t('Name')}</th><th scope="col">${t('Role')}</th><th scope="col">${t('Last used')}</th><th scope="col"><span class="sr">${t('Actions')}</span></th></tr></thead>
          <tbody>${links.map(l => html`<tr key=${l.id}><td class="strong">${l.name || t('No name')} ${l.me && html`<${Chip} tone="plain">${t('This device')}<//>`}</td><td>${roleName(l.role)}</td><td>${when(l.usedAt)}</td>
            <td class="num"><button class="btn icon small quiet" type="button" aria-label=${t('Revoke access for {name}', { name: l.name || roleName(l.role) })} title=${t('Revoke access')} onClick=${() => setGone(l)}><${Icon} name="trash" size=${16} /></button></td></tr>`)}</tbody></table></div>`}<//>
    ${adding && html`<${AddLink} store=${store} onClose=${() => { setAdding(false); void reload(); }} />`}
    ${gone && html`<${Confirm} title=${t('Revoke access for {name}?', { name: gone.name || roleName(gone.role) })} text=${gone.me ? t('This is the link for this device. You will need another link to sign back in.') : t('The device loses access immediately. Its past entries are kept.')} action=${t('Revoke access')}
      onClose=${() => setGone(null)} onYes=${async () => { await store.removeLink(gone.id); toast(t('Access revoked')); await reload(); }} />`}`;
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
    return html`<${Dialog} title=${t('Access link for {name}', { name: link.name || roleName(link.role) })} onClose=${onClose}>
      <p class="note warn">${t('This link is shown once. Scan or send it now. If it is lost, revoke it and create a new one.')}</p>
      ${/^http:\/\/(localhost|127\.|\[::1\])/.test(link.url) && html`<p class="note bad">${t('This link works on this computer only. For other devices, open the board through its https address and create the link there.')}</p>`}
      <div class="settings-link"><${QrCode} text=${link.url} label=${t('QR code with the link')} /><div class="stack"><p>${link.role === 'display' ? t('Open this link in the TV browser.') : t('Scan with the phone camera and open the page. It can be added to the home screen.')}</p>
        <${CopyField} label=${t('Link')} value=${link.url} /></div></div>
      <div><button class="btn main" type="button" onClick=${onClose}>${t('Done')}</button></div><//>`;
  }
  return html`<${Dialog} title=${t('Add user or device')} onClose=${onClose}><form class="stack settings-add" onSubmit=${add}>
    <${Field} label=${t('Name')} hint=${t('A first name or location, for example Sam or Clubhouse TV.')} error=${error}>${(/** @type {string} */ id) => html`<input id=${id} maxlength="40" autocomplete="off" value=${name} onInput=${(/** @type {any} */ e) => setName(e.target.value)} />`}<//>
    <fieldset class="settings-roles"><legend class="label">${t('Role')}</legend>${ROLES.map(([key, title, text]) => html`<label class="check"><input type="radio" name="role" checked=${role === key} onChange=${() => setRole(key)} /><span><b>${title()}</b><small>${text()}</small></span></label>`)}</fieldset>
    <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn main" type="submit" disabled=${busy || !name.trim()}>${t('Create link')}</button></div></form><//>`;
}

// Privacy

/** @param {ViewProps & Editing} p */
function PrivacySection({ store, draft, change, bar }) {
  const days = draft.keepNamesDays;
  const problem = Number.isInteger(days) && days >= 0 && days <= 30 ? '' : t('Choose a whole number from 0 to 30.');
  const lists = [
    [t('Data collected'), [t('The tee sheet: names, group sizes and cart numbers'), t('When a group started, was seen and finished'), t('Marshal entries with first name, until you delete the day'), t('Name and latest position of golfers who check in by phone, until the round ends')]],
    [t('Data not collected'), [t('Phone numbers, email addresses or anything else about players'), t('Location history. Each position replaces the previous one'), t('Advertising or third-party analytics data')]],
  ];
  return html`<${Panel} title=${t('Name retention')}>
      <${Field} label=${t('Days to keep names')} hint=${days === 0 ? t('Names and notes are deleted the night after the round.') : problem ? t('From 0 to 30.') : n(days, 'Names and notes are deleted one day after the round.', 'Names and notes are deleted {n} days after the round.')}>${(/** @type {string} */ id) => html`<div class="start-short"><${NumberInput} id=${id} inputmode="numeric" value=${days} onChange=${(/** @type {any} */ keepNamesDays) => change({ keepNamesDays })} /></div>`}<//>
      <p class="muted">${t('Hole times are kept so reports stay complete. Names in downloaded backup files are not deleted.')}</p>
      ${bar({ problem })}<//>
    <div class="settings-two wide">${lists.map(([title, list]) => html`<${Panel} title=${title}><ul class="settings-list">${/** @type {string[]} */ (list).map(x => html`<li>${x}</li>`)}</ul><//>`)}</div>
    <p class="muted small">${flow([store instanceof ServerStore && store.hosted ? t('Data is stored on the Tee-SheePa server, operated by the Tee-SheePa maintainer on Cloudflare, and on devices with a link. Other courses cannot see it. Cloudflare keeps recovery history, so deleted names can remain there for up to 30 days.') : store.kind === 'server' ? t('Data is stored on your course\'s server and on devices with a link. It is not shared with anyone else.') : t('Data is stored in this browser on this computer. It is not shared with anyone else.'), t('Aerial imagery is loaded from the US Geological Survey, which receives only the area shown.')])}</p>
    <${DeleteDay} store=${store} />`;
}

/** @param {{store: ViewProps['store']}} p */
function DeleteDay({ store }) {
  const [days, error, reload] = useLoaded(() => store.days());
  const [day, setDay] = useState('');
  const [asking, setAsking] = useState(false);
  const name = (/** @type {string} */ d) => d && dayText(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const remove = async () => {
    if (store instanceof ServerStore || store instanceof LocalStore) { await store.deleteDay(day); toast(t('{day} is deleted', { day: name(day) })); } else toast(t('Demo days cannot be deleted.'));
    setDay('');
    await reload();
  };
  return html`<${Panel} title=${t('Delete a day of records')} text=${t('Deletes the tee sheet, times and notes for that day, including from reports.')}>
      ${error ? html`<p class="error">${error}</p>` : days && !days.length ? html`<p class="muted">${t('No days recorded yet.')}</p>` : html`<div class="settings-delete"><${Field} label=${t('Day')}>${(/** @type {string} */ id) => html`<select id=${id} value=${day} onChange=${(/** @type {any} */ e) => setDay(e.target.value)}><option value="">${t('Select a day')}</option>${days?.map(d => html`<option value=${d}>${alone(name(d))}</option>`)}</select>`}<//>
        <button class="btn danger" type="button" disabled=${!day} onClick=${() => setAsking(true)}>${t('Delete this day')}</button></div>`}<//>
    ${asking && html`<${Confirm} title=${t('Delete {day}?', { day: name(day) })} text=${t('This cannot be undone. Earlier backups still contain this day.')} action=${t('Delete this day')} onClose=${() => setAsking(false)} onYes=${remove} />`}`;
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
  const [erasing, setErasing] = useState(false);
  const file = local?.backupFile ?? null;
  const last = local?.lastBackup ? t('{date}, {time}', { date: longDate(local.lastBackup, course.tz), time: clock(local.lastBackup, course.tz, true) }) : t('Never');
  return html`<${Panel} title=${t('Back up now')} text=${server ? t('Data is stored on the server. We recommend downloading a backup monthly for your records.') : t('Data is stored in this browser only. If browser data is cleared or the computer fails, only a backup file can restore it.')}>
      ${local && html`<dl class="settings-facts"><div><dt>${t('Last backup')}</dt><dd>${local.lastBackup ? last : html`<${Chip} tone="warn">${last}<//>`}</dd></div>
        ${canPickFile() && html`<div><dt>${t('Automatic backup file')}</dt><dd>${file ? html`${file.name} <${Chip} tone=${file.state === 'ok' ? 'ok' : 'warn'}>${file.state === 'ok' ? t('Up to date') : file.state === 'ask' ? t('Needs your permission') : t('Cannot be written')}<//>` : t('None')}</dd></div>`}</dl>
        ${file?.state === 'ask' && html`<p class="note warn">${t('The browser asks for permission after each restart. Once allowed, the file is updated hourly.')}</p>`}
        ${file?.state === 'failed' && html`<p class="note warn">${t('The file could not be written. It may have been moved, or be open in another program. Choose it again.')}</p>`}`}
      ${error && html`<p class="note bad" role="alert">${error}</p>`}
      <div class="row">
        ${local && file?.state === 'ask' && html`<button class="btn main" type="button" onClick=${run(() => local.allowBackupFile(), t('The backup file is up to date'))}>${t('Allow access to file')}</button>`}
        ${local && canPickFile() && html`<button class=${cx('btn', !file && 'main')} type="button" disabled=${busy} onClick=${run(() => local.chooseBackupFile(), t('Automatic hourly backup is on'))}>${file ? t('Choose another file') : t('Set up automatic backup')}</button>`}
        <button class=${cx('btn', !(local && canPickFile()) && 'main')} type="button" disabled=${busy} onClick=${run(save, t('Backup saved to your downloads'))}><${Icon} name="download" size=${16} />${t('Download a backup')}</button></div>
      ${local && canPickFile() && html`<p class="muted small">${t('We recommend a location outside this computer, such as a synced folder or USB drive.')}</p>`}<//>
    <${Panel} title=${t('Restore a backup')}>${store.kind === 'demo' ? html`<p>${t('The demo is not affected. To use your own backup, restore it from course setup.')}</p><div><a class="btn" href="#/start">${t('Set up your course')}</a></div>`
      : html`<${RestoreForm} current=${course.name} onRestore=${async (/** @type {any} */ b) => { await /** @type {LocalStore|ServerStore} */ (store).restore(b); toast(t('{name} restored', { name: b.course.name })); app.go('live'); }} />`}<//>
    ${server?.hosted && html`<${Panel} title=${t('Delete course from server')} text=${t('Deletes the course, all records, all access links and the check-in code from the Tee-SheePa server.')} end=${html`<button class="btn small danger" type="button" onClick=${() => setErasing(true)}>${t('Delete all data')}</button>`} flush />`}
    ${erasing && server && html`<${Confirm} title=${t('Delete all data on the server?')} text=${t('This cannot be undone. The board, all links and the printed code stop working for all users. Download a backup first if you may return. Cloudflare keeps recovery history for up to 30 days.')} action=${t('Delete all data')} onClose=${() => setErasing(false)} onYes=${async () => { await server.erase(); await disconnect(); await app.reopen('live'); toast(t('All data on the server deleted')); }} />`}`;
}

// This device

/** @param {ViewProps & Editing} p */
function DeviceSection({ app, store }) {
  const [leaving, setLeaving] = useState(false);
  const server = store instanceof ServerStore ? store : null;
  // Whatever this browser belongs to, and the set up when that is nothing.
  const own = async () => { await app.reopen('live'); if (app.store.kind === 'demo') app.go('start'); };
  return html`<${Panel} title=${t('Language and appearance')}>
      <${Field} label=${t('Language')}>${(/** @type {string} */ id) => html`<div class="settings-narrow"><select id=${id} value=${app.language} onChange=${(/** @type {any} */ e) => app.setLanguage(e.target.value)}>${Object.entries(LANGUAGES).map(([code, name]) => html`<option value=${code}>${name}</option>`)}</select></div>`}<//>
      <div class="field"><span class="label">${t('Theme')}</span><div><${Choice} label=${t('Theme')} value=${app.theme} options=${[['auto', t('Same as the device')], ['light', t('Light')], ['dark', t('Dark')]]} onChange=${(/** @type {'auto'} */ v) => app.setTheme(v)} /></div></div><//>
    ${server && html`<${Panel} title=${t('Server')} text=${server.address || location.origin} end=${html`<button class="btn small danger" type="button" onClick=${() => setLeaving(true)}>${t('Disconnect')}</button>`}>
      <${CopyField} label=${t('Your link')} value=${server.link()} hint=${t('Opens the board as {role} on another device. Do not share this link.', { role: roleName(server.role) })} /><//>`}
    <${Panel} title=${t('Demo')} text=${store.kind === 'demo' ? t('A simulated Saturday at Stanford Golf Course. Changes are not saved.') : t('Train staff on a simulated Saturday. Your course is not affected.')}
      end=${store.kind === 'demo' ? html`<button class="btn small" type="button" onClick=${own}>${t('Open your course')}</button>` : html`<button class="btn small" type="button" onClick=${() => app.reopen('demo')}>${t('Open the demo')}</button>`} flush />
    ${store.kind !== 'demo' && store.role === 'manager' && html`<${Panel} title=${t('Change course')} text=${t('Run setup again. Your current course is replaced only when you finish.')} end=${html`<a class="btn small" href="#/start">${t('Set up another course')}</a>`} flush />`}
    <p class="muted small">${t('Tee-SheePa {version}, open source under the MIT license.', { version: VERSION })} <a href=${PROJECT} target="_blank" rel="noopener">${t('Source code and support')}</a></p>
    ${leaving && server && html`<${Confirm} title=${t('Disconnect this device?')} text=${t('This browser will no longer be connected. The course and records stay on the server. Copy your link first. You need it to reconnect.')} action=${t('Disconnect')} onClose=${() => setLeaving(false)} onYes=${async () => { await disconnect(); await app.reopen('live'); }}>
      <${CopyField} label=${t('Your link')} value=${server.link()} /><//>`}`;
}
