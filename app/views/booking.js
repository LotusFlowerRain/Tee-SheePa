// Add a group, or change a booking. A change writes only what is different, so
// that two people can work on the same sheet.
// @ts-check
import { pathOf, routeOf } from '../../core/course.js';
import { newId } from '../../core/day.js';
import { atTime, minuteOfDay, pad } from '../../core/time.js';
import { clock, t } from '../lang.js';
import { Choice, Dialog, Field, html, toast, useState } from '../ui.js';
import { nameOf, roundName } from '../words.js';
import { freeTrackers } from './trackers.js';

/** @typedef {import('../../core/types.d.ts').Board} Board */
/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {import('../../core/types.d.ts').Group} Group */
/** @typedef {import('../stores/base.js').Store} Store */
/** @typedef {Pick<Group, 'tee'|'name'|'size'|'mode'|'route'|'from'|'carts'|'note'>} Booking */

/** Minutes since midnight for the first group, when a day is empty. */
const MORNING = 7 * 60;
const LAST = 24 * 60 - 1;

/** "07:30", the way a time field wants it. @param {number} minute */
export const forField = minute => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
/** Minutes since midnight, null while the field is not filled in. @param {string} value */
export const fromField = value => (/^\d\d:\d\d/.test(value) ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5)) : null);

/**
 * The next tee time that nobody has, in step with the sheet of the day.
 * @param {Board} board @param {Course} course @param {boolean} isToday
 */
export function nextFree(board, course, isToday) {
  const taken = board.groups.filter(v => v.state !== 'noshow').map(v => minuteOfDay(v.group.tee, course.tz));
  const now = isToday ? minuteOfDay(board.now, course.tz) : 0;
  if (!taken.length) return isToday ? Math.min(LAST, Math.ceil(now / 10) * 10) : MORNING;
  const first = Math.min(...taken);
  for (let k = 0; ; k++) {
    const minute = first + Math.floor(k * course.interval);
    if (minute > LAST) return LAST;
    if (minute >= now && taken.every(m => Math.abs(m - minute) >= course.interval * 0.6)) return minute;
  }
}

/** @param {import('./live.js').ViewProps & {id: string|null, more?: boolean, onClose: () => void}} p  id is null for a new group, more shows the starting hole at once */
export function BookingDialog({ id, more = false, store, board, course, onClose }) {
  // As it was when the dialog opened: what somebody else changes in the meantime stays.
  const [old] = useState(() => (id ? board.byId[id]?.group ?? null : null));
  const [form, setForm] = useState(() => ({
    time: forField(old ? minuteOfDay(old.tee, course.tz) : nextFree(board, course, store.isToday)),
    name: old?.name ?? '', size: old?.size ?? 4, mode: old?.mode ?? 'cart', carts: old?.carts ?? '', note: old?.note ?? '',
    route: routeOf(course, old?.route ?? '').id, from: old?.from ?? 0, tracker: old?.tracker ?? '',
  }));
  const [large, setLarge] = useState(form.size > 5);
  const [open, setOpen] = useState(more || form.from > 0);
  const [error, setError] = useState('');
  const set = (/** @type {Partial<typeof form>} */ patch) => setForm({ ...form, ...patch });
  const typed = (/** @type {'name'|'carts'|'note'} */ key) => (/** @type {any} */ e) => set({ [key]: e.target.value });

  const minute = fromField(form.time);
  const tee = minute === null ? null : atTime(store.day, minute, course.tz);
  const path = routeOf(course, form.route).holes;
  const begins = pathOf(course, form.route, form.from)[0];
  const same = board.groups.find(v => v.id !== id && v.group.tee === tee && v.path[0] === begins && v.state !== 'noshow');
  const free = freeTrackers(store.trackers, board);
  const own = store.trackers.find(x => x.id === old?.tracker);

  const save = (/** @type {Event} */ e) => {
    e.preventDefault();
    if (tee === null) { setError(t('Enter a tee time, for example 7:30 AM.')); return; }
    write(store, course, old, { tee, name: form.name.trim(), size: form.size, mode: form.mode, route: form.route, from: form.from, carts: form.mode === 'cart' ? form.carts.trim() : '', note: form.note.trim() }, form.tracker);
    onClose();
  };
  return html`
    <${Dialog} title=${old ? t('Change the booking') : t('Add a group')} onClose=${onClose}>
      <form class="sheet-form" onSubmit=${save}>
        <div class="sheet-pair time"><${Field} label=${t('Tee time')} error=${error}>${(/** @type {string} */ f) => html`<input id=${f} type="time" value=${form.time} aria-invalid=${!!error} onInput=${(/** @type {any} */ e) => { set({ time: e.target.value }); setError(''); }} />`}<//>
          <${Field} label=${t('Name of the group')}>${(/** @type {string} */ f) => html`<input id=${f} value=${form.name} maxlength="80" autocomplete="off" autofocus placeholder=${t('Can stay empty')} onInput=${typed('name')} />`}<//></div>
        ${same && html`<p class="note small">${t('{name} is down for the same time and hole.', { name: nameOf(same) })}</p>`}
        <div class="sheet-pair">
          <div class="field"><span class="label">${t('Players|number')}</span><div class="row">
            <${Choice} label=${t('Players|number')} value=${form.size} onChange=${(/** @type {number} */ size) => (size ? set({ size }) : setLarge(true))} options=${[1, 2, 3, 4, 5, ...(large ? [6, 7, 8] : [0])].map(k => [k, k ? String(k) : t('More')])} /></div></div>
          <div class="field"><span class="label">${t('Riding or walking')}</span><div class="row">
            <${Choice} label=${t('Riding or walking')} value=${form.mode} onChange=${(/** @type {Group['mode']} */ mode) => set({ mode })} options=${[['cart', t('Riding')], ['walk', t('Walking')]]} /></div></div></div>
        <div class="sheet-pair">
          ${course.routes.length > 1 && html`<${Field} label=${t('Round')}>${(/** @type {string} */ f) => html`<select id=${f} value=${form.route} onChange=${(/** @type {any} */ e) => set({ route: e.target.value, from: 0 })}>${course.routes.map(r => html`<option value=${r.id} selected=${r.id === form.route}>${roundName(r.name)}</option>`)}</select>`}<//>`}
          ${form.mode === 'cart' && html`<${Field} label=${t('Carts')} hint=${t('The numbers on the carts, for example 12, 14')}>${(/** @type {string} */ f) => html`<input id=${f} value=${form.carts} maxlength="24" autocomplete="off" onInput=${typed('carts')} />`}<//>`}</div>
        ${store.trackers.length > 0 && html`<${Field} label=${t('Tracker')} hint=${free.length ? '' : t('All trackers are out.')}>${(/** @type {string} */ f) => html`<select id=${f} value=${form.tracker} onChange=${(/** @type {any} */ e) => set({ tracker: e.target.value })}>
          <option value="" selected=${!form.tracker}>${t('None')}</option>${[...(own ? [own] : []), ...free.filter(x => x !== own)].map(x => html`<option value=${x.id} selected=${x.id === form.tracker}>${x.battery === null ? x.label : t('{name}, battery {p} percent', { name: x.label, p: x.battery })}</option>`)}</select>`}<//>`}
        <${Field} label=${t('Note')}>${(/** @type {string} */ f) => html`<input id=${f} value=${form.note} maxlength="200" autocomplete="off" placeholder=${t('What the starter or a marshal should know')} onInput=${typed('note')} />`}<//>
        ${open ? html`<${Field} label=${t('Starts on hole')} hint=${t('For a shotgun start, or a group that is sent out from another tee. They play the holes in order from there.')}>${(/** @type {string} */ f) => html`<select id=${f} value=${String(form.from)} onChange=${(/** @type {any} */ e) => set({ from: Number(e.target.value) })}>${path.map((h, k) => html`<option value=${String(k)} selected=${k === form.from}>${course.holes[h].label}</option>`)}</select>`}<//>`
          : html`<div><button class="btn small quiet sheet-more" type="button" onClick=${() => setOpen(true)}>${t('Start on another hole')}</button></div>`}
        <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn main" type="submit">${old ? t('Save the booking') : t('Add the group')}</button></div>
      </form>
    <//>`;
}

/**
 * Put a booking into the log.
 * @param {Store} store @param {Course} course @param {Group|null} old @param {Booking} booking @param {string} tracker '' for none
 */
function write(store, course, old, booking, tracker) {
  const group = old?.id ?? newId(store.now());
  /** @type {import('../stores/base.js').NewEvent[]} */
  const events = [];
  if (old) {
    const keys = /** @type {(keyof Booking)[]} */ (Object.keys(booking));
    const patch = Object.fromEntries(keys.filter(k => booking[k] !== old[k]).map(k => [k, booking[k]]));
    if (Object.keys(patch).length) events.push({ type: 'group.edit', group, patch });
  } else events.push({ type: 'group.add', group, ...booking });
  const had = old?.tracker ?? '';
  if (had && had !== tracker) events.push({ type: 'tracker.take', tracker: had });
  if (tracker && tracker !== had) events.push({ type: 'tracker.give', group, tracker });
  if (!events.length) return;
  const ids = store.recordAll(events);
  const values = { name: booking.name, time: clock(booking.tee, course.tz, true) };
  toast(old ? (booking.name ? t('Booking of {name} changed', values) : t('The {time} booking is changed', values)) : (booking.name ? t('{name} added at {time}', values) : t('Group added at {time}', values)),
    () => { store.recordAll(ids.map(ref => ({ type: 'undo', ref }))); });
}
