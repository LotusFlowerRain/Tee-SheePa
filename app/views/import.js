// Bring in the tee sheet of another system: paste it or drop a file, look at how
// it was read, and add the groups with one button. Importing again only brings in
// what is different. Courses without a system make their tee times here.
// @ts-check
import { foldDay } from '../../core/day.js';
import { compareSheet, readSheet, teeTimes, toEvents } from '../../core/teesheet.js';
import { MINUTE, atTime } from '../../core/time.js';
import { cellsToText, readXlsx } from '../../core/xlsx.js';
import { clock, listed, longDate, n, said, strung, t } from '../lang.js';
import { Choice, Dialog, Field, Icon, cx, html, toast, useMemo, useRef, useState } from '../ui.js';
import { nameOf } from '../words.js';
import { forField, fromField } from './booking.js';

/** @typedef {import('../../core/teesheet.js').Sheet} Sheet */
/** @typedef {import('../../core/teesheet.js').SheetGroup} SheetGroup */
/** @typedef {import('../../core/types.d.ts').Group} Group */
/** @typedef {import('./live.js').ViewProps} ViewProps */
/** @typedef {ReturnType<typeof compareSheet>} Changes */

/** @param {ViewProps & {times: boolean, onClose: () => void}} p  times: begin with the tab that makes tee times */
export function ImportDialog(p) {
  const [tab, setTab] = useState(p.times ? 'times' : 'paste');
  return html`<${Dialog} wide title=${tab === 'times' ? t('Make tee times') : t('Import a tee sheet')} onClose=${p.onClose}>
    <div class="sheet-import">
      <${Choice} label=${t('Where the groups come from')} value=${tab} onChange=${setTab} options=${[['paste', t('Paste or open a file')], ['times', t('Make tee times')]]} />
      ${tab === 'paste' ? html`<${PasteTab} ...${p} onTimes=${() => setTab('times')} />` : html`<${TimesTab} ...${p} />`}
    </div><//>`;
}

/**
 * Write everything at once, with one way back for all of it.
 * @param {ViewProps} p @param {SheetGroup[]} add @param {Changes['change']} change @param {string[]} remove @param {string} done
 */
function write({ store, course }, add, change, remove, done) {
  const ids = store.recordAll([
    ...toEvents(add, course, store.day, store.now()),
    ...change.map(({ id, patch }) => ({ type: /** @type {const} */ ('group.edit'), group: id, patch })),
    ...remove.map(id => ({ type: /** @type {const} */ ('group.remove'), group: id })),
  ]);
  toast(done, () => { store.recordAll(ids.map(ref => ({ type: 'undo', ref }))); });
}

/* ---------- A sheet from somewhere else ---------- */

/** What was read from a file. `tabs` are those of an Excel file, and `tab` the one the text is from. @typedef {{text: string, file?: File, tab?: string, tabs?: string[]}} Opened */

/** The text in a file, whatever kind it is. Throws a sentence for people. @param {File} file @param {string} [tab] of an Excel file, otherwise the first one with tee times @returns {Promise<Opened>} */
async function textOf(file, tab) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = String.fromCharCode(...bytes.subarray(0, 5));
  if (starts.startsWith('%PDF') || /\.pdf$/i.test(file.name)) throw new Error(t('A PDF cannot be read directly. Open it, select all, copy, and paste it here.'));
  if (starts.startsWith('PK') || starts.startsWith('\u00d0\u00cf') || /\.xlsx?$/i.test(file.name)) {
    const book = await readXlsx(bytes, { tab, fits: cells => !!readText(cellsToText(cells)).sheet?.groups.length });
    return { text: cellsToText(book.cells), file, tab: book.tab, tabs: book.tabs };
  }
  // Excel on Windows still saves CSV files in the old encoding.
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }; } catch { return { text: new TextDecoder('windows-1252').decode(bytes) }; }
}

/** @param {string} text @returns {{sheet: Sheet|null, problem: string}} */
function readText(text) {
  if (!text.trim()) return { sheet: null, problem: '' };
  try { return { sheet: readSheet(text), problem: '' }; } catch (e) { return { sheet: null, problem: said(/** @type {Error} */ (e).message) }; }
}

/** In a shotgun start everybody begins at the same time, often one the sheet does not say. @param {SheetGroup[]} groups */
const isShotgun = groups => groups.length > 1 && groups.every(g => g.hole !== null && g.minute === groups[0].minute);

/** @param {ViewProps & {onClose: () => void, onTimes: () => void}} p */
function PasteTab(p) {
  const { store, board, course, onClose, onTimes } = p;
  const [text, setText] = useState('');
  const [book, setBook] = useState(/** @type {Opened|null} */ (null));
  const [small, setSmall] = useState(false);
  const [over, setOver] = useState(false);
  const [trouble, setTrouble] = useState('');
  const [gun, setGun] = useState('');
  const [remove, setRemove] = useState(false);
  const picker = useRef(/** @type {HTMLInputElement|null} */ (null));

  const { sheet, problem } = useMemo(() => readText(text), [text]);
  const shotgun = !!sheet && isShotgun(sheet.groups), start = fromField(gun);
  const groups = useMemo(() => (sheet?.groups ?? []).map(g => (shotgun && start !== null ? { ...g, minute: start } : g)), [sheet, start]);
  // Compared again only when somebody has written something, not with every tick of the clock.
  const booked = board.groups.length > 0;
  const { add, change, same, missing: absent } = useMemo(() => compareSheet(groups, foldDay(store.events), course, store.day, board.now), [groups, store.events.length, store.day]);

  /** @param {File|undefined} file @param {string} [tab] */
  const open = async (file, tab) => {
    if (!file) return;
    try {
      const opened = await textOf(file, tab);
      setBook(opened); setText(opened.text); setSmall(true); setGun(''); setRemove(false); setTrouble('');
    } catch (e) { setTrouble(said(/** @type {Error} */ (e).message)); }
  };
  // A text without any groups says nothing about the ones on the sheet.
  const missing = groups.length ? [...absent].sort((a, b) => (board.byId[a]?.group.tee ?? 0) - (board.byId[b]?.group.tee ?? 0)) : [];
  const gone = remove ? missing : [];
  const work = add.length + change.length + gone.length;
  const save = () => {
    write(p, add, change, gone, change.length || gone.length ? t('The tee sheet is up to date') : n(add.length, '1 group added', '{n} groups added'));
    onClose();
  };
  const error = trouble || problem;
  return html`
    <div class=${cx('sheet-drop', over && 'over')} onDragOver=${(/** @type {DragEvent} */ e) => { e.preventDefault(); setOver(true); }} onDragLeave=${() => setOver(false)}
      onDrop=${(/** @type {DragEvent} */ e) => { e.preventDefault(); setOver(false); void open(e.dataTransfer?.files[0]); }}>
      <label for="sheet-text" class="label">${t('Tee sheet of {date}', { date: longDate(atTime(store.day, 720, course.tz), course.tz) })}</label>
      <textarea id="sheet-text" class=${cx(small && !!text && 'small')} value=${text} autofocus spellcheck=${false} wrap="off"
        placeholder=${t('Copy the rows of the day from your booking system, a spreadsheet, a web page or an email, and paste them here.')}
        onPaste=${() => { setSmall(true); setGun(''); setRemove(false); setBook(null); }} onInput=${(/** @type {any} */ e) => { setText(e.target.value); setTrouble(''); if (!e.target.value) { setSmall(false); setBook(null); } }}></textarea>
      <div class="row spread"><p class="muted small">${t('Or drop a file here: Excel (.xlsx), CSV or text. For a PDF, open it, select all, copy, and paste it here.')}</p>
        <button class="btn small" type="button" onClick=${() => picker.current?.click()}><${Icon} name="upload" size=${15} />${t('Choose a file')}</button>
        <input ref=${picker} type="file" hidden accept=".csv,.txt,.tsv,.xlsx,.xls,.pdf" aria-label=${t('Tee sheet file')} onChange=${(/** @type {any} */ e) => { void open(e.target.files[0]); e.target.value = ''; }} /></div>
    </div>
    ${error && html`<p class="note bad" role="alert">${error}</p>`}
    ${book?.tabs && book.tabs.length > 1 && html`<div class="sheet-tab"><${Field} label=${t('Tab of the Excel file')}>${(/** @type {string} */ id) => html`<select id=${id} value=${book.tab} onChange=${(/** @type {any} */ e) => { void open(book.file, e.target.value); }}>${book.tabs?.map(x => html`<option value=${x}>${x}</option>`)}</select>`}<//></div>`}
    ${sheet && html`
      <div class="sheet-result" aria-live="polite"><h3>${summary(sheet, groups, store.day, course.tz)}</h3>
        ${booked && groups.length > 0 && html`<p class="muted">${compared(add.length, change.length, same)}</p>`}</div>
      ${sheet.date && sheet.date !== store.day && html`<div class="note warn row spread"><span>${t('This sheet says {date}. The groups go into {day}.', { date: longDate(atTime(sheet.date, 720, course.tz), course.tz), day: longDate(atTime(store.day, 720, course.tz), course.tz) })}</span>
        ${store.kind !== 'demo' && html`<button class="btn small" type="button" onClick=${() => { void store.openDay(/** @type {string} */ (sheet.date)); }}>${t('Open {date}', { date: longDate(atTime(sheet.date, 720, course.tz), course.tz) })}</button>`}</div>`}
      ${sheet.questions.length > 0 && html`<div class="note sheet-asks"><b>${t('Please check')}</b><ul>${sheet.questions.map(q => html`<li>${said(q)}</li>`)}</ul>
        ${!groups.length && sheet.open > 0 && html`<button class="btn small" type="button" onClick=${onTimes}>${t('Make tee times instead')}</button>`}
        ${groups.length > 0 && !shotgun && html`<p class="small muted">${t('Correct the text above, or change a group after you have added it.')}</p>`}</div>`}
      ${shotgun && html`<div class="sheet-gun"><${Field} label=${t('Everybody starts at')}>${(/** @type {string} */ id) => html`<input id=${id} type="time" value=${gun || forField(sheet.groups[0].minute)} onInput=${(/** @type {any} */ e) => setGun(e.target.value)} />`}<//></div>`}
      ${groups.length > 0 && html`<${Preview} ...${p} add=${add} change=${change} booked=${booked} />`}
      ${missing.length > 0 && html`<label class="check"><input type="checkbox" checked=${remove} onChange=${(/** @type {any} */ e) => setRemove(e.target.checked)} />
        <span>${n(missing.length, 'Remove 1 group that is no longer on the sheet', 'Remove {n} groups that are no longer on the sheet')}
          <span class="muted small sheet-gone">${listed(missing.map(id => t('{time} {name}', { time: clock(board.byId[id]?.group.tee ?? 0, course.tz), name: board.byId[id] ? nameOf(board.byId[id]) : '' })))}</span></span></label>`}
      ${sheet.dropped.length > 0 && html`<p class="muted small">${n(sheet.dropped.length, 'Left out because it is personal: the column {names}.', 'Left out because they are personal: the columns {names}.', { names: listed(sheet.dropped) })}</p>`}
      ${sheet.skipped.length > 0 && html`<details class="sheet-skipped" open=${sheet.skipped.length <= 6}><summary>${n(sheet.skipped.length, '1 line was skipped', '{n} lines were skipped')}</summary>
        <div class="scroll-x"><table class="table"><thead><tr><th scope="col" class="num">${t('Line')}</th><th scope="col">${t('Text')}</th><th scope="col">${t('Reason')}</th></tr></thead>
          <tbody>${sheet.skipped.map(s => html`<tr><td class="num">${s.line}</td><td>${s.text}</td><td>${said(s.why)}</td></tr>`)}</tbody></table></div></details>`}`}
    <div class="dialog-foot">${booked && groups.length > 0 && html`<p class="muted small grow">${t('Groups that have started stay as they are.')}</p>`}
      <button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button>
      <button class="btn main" type="button" disabled=${!work} onClick=${save}>${buttonText(groups.length, add.length, work)}</button></div>`;
}

/** @param {number} read @param {number} add @param {number} work */
const buttonText = (read, add, work) => (!read && !work ? t('Add the groups') : !work ? t('Nothing to change') : add === work ? n(add, 'Add 1 group', 'Add {n} groups') : n(work, 'Make 1 change', 'Make {n} changes'));

/** "52 groups from 6:30 AM to 3:40 PM, 6 open times, 3 lines skipped" @param {Sheet} sheet @param {SheetGroup[]} groups @param {string} day @param {string} tz */
function summary(sheet, groups, day, tz) {
  const time = (/** @type {number} */ m) => clock(atTime(day, m, tz), tz, true);
  if (!groups.length) return sheet.open ? n(sheet.open, 'No groups, only 1 open time', 'No groups, only {n} open times') : t('No groups found in this text');
  const from = groups[0].minute, to = groups[groups.length - 1].minute;
  return listed([
    from === to ? n(groups.length, '1 group at {from}', '{n} groups at {from}', { from: time(from) }) : t('{n} groups from {from} to {to}', { n: groups.length, from: time(from), to: time(to) }),
    sheet.open > 0 && n(sheet.open, '1 open time', '{n} open times'),
    sheet.blocked > 0 && n(sheet.blocked, '1 blocked time', '{n} blocked times'),
    sheet.skipped.length > 0 && n(sheet.skipped.length, '1 line skipped', '{n} lines skipped'),
  ]);
}

/** @param {number} add @param {number} change @param {number} same */
const compared = (add, change, same) => (add + change === 0 ? t('All of them are on the tee sheet already.')
  : t('Compared with the tee sheet: {add} new, {change} changed, {same} the same.', { add, change, same }));

/** What a change does, "Players 4, was 3". @param {Partial<Group>} patch @param {Group} old @param {import('../../core/types.d.ts').Course} course */
function patchText(patch, old, course) {
  const holes = (/** @type {string|undefined} */ id) => course.routes.find(r => r.id === id)?.holes.length ?? 0;
  return strung([
    patch.name !== undefined && (old.name ? t('Name was {old}', { old: old.name }) : t('Name is new')),
    patch.size !== undefined && t('{n} players, was {old}', { n: patch.size, old: old.size }),
    patch.carts !== undefined && (old.carts ? t('Carts {carts}, was {old}', { carts: patch.carts, old: old.carts }) : t('Carts {carts}', { carts: patch.carts })),
    patch.mode !== undefined && (patch.mode === 'walk' ? t('Walking, was riding') : t('Riding, was walking')),
    patch.route !== undefined && t('{n} holes, was {old}', { n: holes(patch.route), old: holes(old.route) }),
    patch.note !== undefined && t('Note: {note}', { note: patch.note }),
  ]);
}

/** What the button will do, group by group. @param {ViewProps & {add: SheetGroup[], change: Changes['change'], booked: boolean}} p */
function Preview({ store, board, course, add, change, booked }) {
  const time = (/** @type {number} */ ms) => clock(ms, course.tz);
  const letters = add.some(g => g.order > 0);
  const rows = [
    ...add.map(g => ({ tee: atTime(store.day, g.minute, course.tz), hole: g.hole === null ? '' : `${g.hole}${letters ? 'ABCDEF'[g.order] ?? '' : ''}`, name: g.name, size: g.size, carts: g.carts || (g.mode === 'walk' ? t('Walking') : ''), holes: g.holes, what: t('New'), detail: g.note })),
    ...change.flatMap(({ id, patch }) => { const v = board.byId[id]; return v ? [{ tee: v.group.tee, hole: '', name: patch.name ?? v.group.name, size: patch.size ?? v.group.size, carts: patch.carts ?? v.group.carts, holes: null, what: t('Changed'), detail: patchText(patch, v.group, course) }] : []; }),
  ].sort((a, b) => a.tee - b.tee);
  if (!rows.length) return null;
  const has = { hole: rows.some(r => r.hole), carts: rows.some(r => r.carts), holes: rows.some(r => r.holes), detail: rows.some(r => r.detail) };
  return html`<div class="sheet-preview" tabindex="0" role="region" aria-label=${t('Preview')}><table class="table">
    <thead><tr><th scope="col">${t('Time')}</th>${has.hole && html`<th scope="col">${t('Hole')}</th>`}<th scope="col">${t('Group')}</th><th scope="col" class="num">${t('Players|number')}</th>${has.carts && html`<th scope="col">${t('Carts')}</th>`}${has.holes && html`<th scope="col" class="num">${t('Holes|number')}</th>`}
      ${booked && html`<th scope="col">${t('Change')}</th>`}${has.detail && html`<th scope="col" class="detail">${booked ? t('Details') : t('Note')}</th>`}</tr></thead>
    <tbody>${rows.map(r => html`<tr><td class="strong">${time(r.tee)}</td>${has.hole && html`<td>${r.hole}</td>`}<td>${r.name || html`<span class="muted">${t('No name')}</span>`}</td><td class="num">${r.size}</td>${has.carts && html`<td>${r.carts}</td>`}${has.holes && html`<td class="num">${r.holes ?? ''}</td>`}
      ${booked && html`<td>${r.what}</td>`}${has.detail && html`<td class="detail">${r.detail}</td>`}</tr>`)}</tbody></table></div>`;
}

/* ---------- Tee times without a sheet ---------- */

/** @param {ViewProps & {onClose: () => void}} p */
function TimesTab(p) {
  const { store, board, course, onClose } = p;
  const [form, setForm] = useState({ first: '07:00', last: '15:00', every: String(course.interval), size: 4 });
  const typed = (/** @type {'first'|'last'|'every'} */ key) => (/** @type {any} */ e) => setForm({ ...form, [key]: e.target.value });
  const first = fromField(form.first), last = fromField(form.last), every = Number(form.every.replace(',', '.'));
  const wrong = {
    first: first === null ? t('Enter a time.') : '',
    last: last === null ? t('Enter a time.') : first !== null && last < first ? t('This is before the first tee time.') : '',
    every: every >= 4 && every <= 60 ? '' : t('Enter a number from 4 to 60, for example 10 or 7.5.'),
  };
  const ok = !wrong.first && !wrong.last && !wrong.every;
  const minutes = ok ? teeTimes(Number(first), Number(last), every) : [];
  const groups = minutes.map(minute => /** @type {SheetGroup} */ ({ minute, hole: null, order: 0, name: '', size: form.size, carts: '', mode: null, holes: null, note: '' }));
  // A time that is close to a group on the sheet is not free, even when it is a minute off.
  const booked = board.groups.map(v => v.group.tee);
  const add = groups.filter(g => { const tee = atTime(store.day, g.minute, course.tz); return booked.every(b => Math.abs(b - tee) >= every * 0.6 * MINUTE); });
  const taken = groups.length - add.length;
  const time = (/** @type {number} */ m) => clock(atTime(store.day, m, course.tz), course.tz);
  const save = (/** @type {Event} */ e) => {
    e.preventDefault();
    if (!add.length) return;
    write(p, add, [], [], n(add.length, '1 tee time added', '{n} tee times added'));
    onClose();
  };
  return html`<form class="sheet-form" onSubmit=${save}>
    <p class="muted">${t('For a course without booking software. Every time becomes a group without a name. Add names and carts when people arrive, and remove the times that stay empty.')}</p>
    <div class="sheet-times">
      <${Field} label=${t('First tee time')} error=${wrong.first}>${(/** @type {string} */ id) => html`<input id=${id} type="time" value=${form.first} onInput=${typed('first')} />`}<//>
      <${Field} label=${t('Last tee time')} error=${wrong.last}>${(/** @type {string} */ id) => html`<input id=${id} type="time" value=${form.last} onInput=${typed('last')} />`}<//>
      <${Field} label=${t('Minutes apart')} error=${wrong.every} hint=${every % 1 === 0.5 ? t('{a} and {b} in turn', { a: Math.floor(every), b: Math.ceil(every) }) : t('7.5 means 7 and 8 in turn')}>${(/** @type {string} */ id) => html`<input id=${id} inputmode="decimal" value=${form.every} autocomplete="off" onInput=${typed('every')} />`}<//>
      <div class="field"><span class="label">${t('Players in a group')}</span><div class="row"><${Choice} label=${t('Players in a group')} value=${form.size} onChange=${(/** @type {number} */ size) => setForm({ ...form, size })} options=${[1, 2, 3, 4, 5].map(k => [k, String(k)])} /></div></div>
    </div>
    ${ok && html`<div class="sheet-result"><h3>${add.length ? n(add.length, '1 tee time to add, {from}', '{n} tee times to add, {from} to {to}', { from: time(add[0].minute), to: time(add[add.length - 1].minute) }) : t('Every one of these times has a group already.')}</h3>
      ${taken > 0 && add.length > 0 && html`<p class="muted">${n(taken, '1 more time has a group already.', '{n} more times have a group already.')}</p>`}
      <p class="muted small">${add.length > 9 ? t('{times} and {n} more', { times: listed(add.slice(0, 8).map(g => time(g.minute))), n: add.length - 8 }) : listed(add.map(g => time(g.minute)))}</p></div>`}
    <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn main" type="submit" disabled=${!add.length}>${add.length ? n(add.length, 'Add 1 tee time', 'Add {n} tee times') : t('Add the tee times')}</button></div>
  </form>`;
}
