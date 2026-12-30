// Parts that the set up and the settings share: the scorecard that can be
// edited, fields for a time, a time zone and a link, and the QR code.
// @ts-check
import { foldDay } from '../../core/day.js';
import { readBoard } from '../../core/pace.js';
import { qrCode, qrPath } from '../../core/qr.js';
import { isZone, pad, wallClock } from '../../core/time.js';
import { clock, locale, t } from '../lang.js';
import { Field, cx, html, toast, useMemo, useRef, useState } from '../ui.js';
import { CourseMap } from './map.js';

/** @typedef {import('../../core/types.d.ts').Course} Course */
/** @typedef {{label: string, par: number|null, length: number|null, mins?: number|null, gap?: number|null}} Row */
/** @typedef {'par'|'length'|'mins'|'gap'} Column */

// Reading what people type

/** A whole or a broken number, with a point or a comma. null when the field is empty, NaN when it cannot be read. @param {string} text */
export const readNumber = text => (text.trim() ? Number(text.trim().replace(',', '.')) : null);
/** @param {number|null} v */
export const showNumber = v => (v === null || Number.isNaN(v) ? '' : String(Math.round(v * 100) / 100));

/** "4:10", "4 h 10", "4" or "250" in minutes. @param {string} text */
export function readSpan(text) {
  const s = text.trim();
  if (!s) return null;
  const parts = /^(\d{1,2})\s*(?::|h|\.|,|\s)\s*(\d{1,2})?\s*(?:m|min)?$/i.exec(s);
  if (parts) return Number(parts[2] ?? 0) < 60 ? Number(parts[1]) * 60 + Number(parts[2] ?? 0) : NaN;
  if (!/^\d{1,3}$/.test(s)) return NaN;
  return Number(s) <= 9 ? Number(s) * 60 : Number(s);
}
/** @param {number|null} v */
export const showSpan = v => (v === null || Number.isNaN(v) ? '' : `${Math.floor(v / 60)}:${pad(Math.round(v % 60))}`);

/** Pars in a row: "4 4 3 5", "4,4,3,5" and "4435" are the same. null when something else is in between. @param {string} text */
export const readPars = text => (/^[\s,;/3-7]*$/.test(text) ? [...text.replace(/\D/g, '')].map(Number) : null);

/** The lengths in the other unit. @template {{length: number|null}} T @param {T[]} holes @param {'yd'|'m'} to @returns {T[]} */
export const inUnits = (holes, to) => holes.map(h => ({ ...h, length: h.length === null ? null : Math.round(h.length * (to === 'm' ? 0.9144 : 1 / 0.9144)) }));

// Fields

/**
 * An input that keeps what is being typed and hands on what it means.
 * @param {{value: number|null, onChange: (v: number|null) => void, read?: (s: string) => number|null, show?: (v: number|null) => string, onText?: (text: string) => boolean|void} & Record<string, any>} p
 */
export function NumberInput({ value, onChange, read = readNumber, show = showNumber, onText, ...rest }) {
  const [typing, setTyping] = useState(/** @type {{text: string, value: number|null}|null} */ (null));
  const text = typing && Object.is(typing.value, value) ? typing.text : show(value);
  return html`<input inputmode="decimal" autocomplete="off" ...${rest} value=${text}
    onInput=${(/** @type {any} */ e) => {
      const s = e.target.value;
      if (onText?.(s)) return;
      const v = read(s);
      setTyping({ text: s, value: v });
      onChange(v);
    }}
    onBlur=${() => setTyping(null)} />`;
}

const ZONES = [...new Set([...Intl.supportedValuesOf('timeZone'), 'UTC'])];
/** The zone of this computer. */
export const zoneHere = () => { const z = Intl.DateTimeFormat().resolvedOptions().timeZone; return isZone(z) ? z : 'UTC'; };

/** @param {{value: string, onChange: (tz: string) => void, now: number, warning?: string}} p */
export function ZoneField({ value, onChange, now, warning = '' }) {
  const groups = useMemo(() => Map.groupBy(ZONES.includes(value) ? ZONES : [...ZONES, value], z => (z.includes('/') ? z.split('/')[0] : t('Other'))), [value]);
  const minute = Math.floor(now / 60000) * 60000;
  // Hundreds of options that never change: the clock of the demo must not draw them four times a second.
  const options = useMemo(() => [...groups].map(([region, zones]) => html`<optgroup label=${region}>${zones.map(z => html`<option value=${z}>${z.includes('/') ? z.split('/').slice(1).reverse().join(', ').replaceAll('_', ' ') : z}</option>`)}</optgroup>`), [groups]);
  return html`<${Field} label=${t('Time zone')} hint=${t('It is {time} there now.', { time: clock(minute, value, true) })} error=${warning}>
    ${(/** @type {string} */ id) => html`<select id=${id} value=${value} onChange=${(/** @type {any} */ e) => onChange(e.target.value)}>${options}</select>`}<//>`;
}

/** Whether the clock of a zone is far from the sun at that place. @param {string} tz @param {number} lon @param {number} now */
export function isFarZone(tz, lon, now) {
  const w = wallClock(now, tz);
  const ahead = (Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute) - now) / 3_600_000;
  // Clocks are often far ahead of the sun, as in Spain, and hardly ever behind it.
  const off = ((ahead - lon / 15 + 36) % 24) - 12;
  return off < -1.3 || off > 2.7;
}

/** A link to hand on. @param {{label: string, value: string, hint?: string}} p */
export function CopyField({ label, value, hint }) {
  const input = useRef(/** @type {HTMLInputElement|null} */ (null));
  const copy = async () => {
    input.current?.select();
    try { await navigator.clipboard.writeText(value); } catch { document.execCommand('copy'); } // not every page is allowed to use the clipboard
    toast(t('Copied'));
  };
  return html`<${Field} label=${label} hint=${hint}>${(/** @type {string} */ id) => html`<div class="settings-copy">
    <input ref=${input} id=${id} readonly value=${value} onFocus=${() => input.current?.select()} /><button class="btn" type="button" onClick=${copy}>${t('Copy')}</button></div>`}<//>`;
}

/** Drawn on this device, so that a secret link is never sent anywhere. @param {{text: string, label: string}} p */
export function QrCode({ text, label }) {
  const code = useMemo(() => qrCode(text), [text]);
  const size = code.length + 8;
  return html`<svg class="settings-qr" viewBox=${`-4 -4 ${size} ${size}`} role="img" aria-label=${label} shape-rendering="crispEdges"><path d=${qrPath(code)} /></svg>`;
}

/** The map of a course with nobody on it. @param {{course: Course, now: number}} p */
export function EmptyMap({ course, now }) {
  const board = useMemo(() => readBoard(course, foldDay([]), {}, now), [course]);
  return html`<${CourseMap} board=${board} course=${course} live=${{}} onPick=${() => {}} photo=${false} />`;
}

// The scorecard

/** Minutes per hole for another goal, in the same proportions and in whole minutes that add up. @param {Course} course @param {number} goal */
export function fitMins({ holes, routes }, goal) {
  const main = new Set(routes[0].holes);
  const rate = goal / [...main].reduce((s, i) => s + holes[i].mins, 0);
  const exact = holes.map(h => h.mins * rate), mins = exact.map((x, i) => (main.has(i) ? Math.floor(x) : Math.round(x)));
  const order = [...main].sort((a, b) => exact[b] % 1 - exact[a] % 1);
  let left = goal - [...main].reduce((s, i) => s + mins[i], 0);
  for (let k = 0; left >= 1; k++, left--) mins[order[k % order.length]]++;
  return holes.map((h, i) => ({ ...h, mins: mins[i] }));
}

const LIMITS = /** @type {Record<Column, [number, number]>} */ ({ par: [3, 7], length: [1, 1500], mins: [3, 60], gap: [2, 30] });
/** Whether a cell can be saved. Only the length may be left empty. @param {Column} key @param {number|null|undefined} v */
const isFine = (key, v) => (v === null || v === undefined ? key === 'length' : v >= LIMITS[key][0] && v <= LIMITS[key][1]);

/** The first cell that cannot be saved, in words. @param {Row[]} rows @param {Column[]} columns */
export function rowProblem(rows, columns) {
  for (const row of rows) for (const key of columns) {
    if (isFine(key, row[key])) continue;
    const [low, high] = LIMITS[key], values = { hole: row.label, low, high };
    return key === 'par' ? t('Hole {hole} needs a par from {low} to {high}.', values)
      : key === 'length' ? t('Hole {hole} needs a length from {low} to {high}, or nothing.', values)
      : key === 'mins' ? t('Hole {hole} needs a time par from {low} to {high} minutes.', values)
      : t('Hole {hole} needs a minimum gap from {low} to {high} minutes.', values);
  }
  return '';
}

/** @param {Column} key @param {string} hole */
const cellName = (key, hole) => (key === 'par' ? t('Par of hole {hole}', { hole }) : key === 'length' ? t('Length of hole {hole}', { hole })
  : key === 'mins' ? t('Time par for hole {hole}, in minutes', { hole }) : t('Minimum gap on hole {hole}, in minutes', { hole }));

/**
 * A scorecard, nine holes to a table. One digit in a par moves on to the next
 * hole, and a row of pars can be pasted into any of them. quiet: cells that are
 * still empty are not marked yet.
 * @param {{rows: Row[], units: 'yd'|'m', columns: Column[], titles?: string[]|null, quiet?: boolean, onChange: (rows: Row[]) => void}} p
 */
export function Scorecard({ rows, units, columns, titles = null, quiet = false, onChange }) {
  const root = useRef(/** @type {HTMLDivElement|null} */ (null));
  const heads = { par: t('Par'), length: units === 'yd' ? t('Yards') : t('Meters'), mins: t('Time par, min'), gap: t('Min. gap, min') };
  const go = (/** @type {Column} */ key, /** @type {number} */ i) => {
    const next = /** @type {HTMLInputElement|null|undefined} */ (root.current?.querySelector(`[data-cell="${key}-${i}"]`));
    next?.focus();
    next?.select();
  };
  const set = (/** @type {number} */ i, /** @type {Column} */ key, /** @type {number|null} */ v) => onChange(rows.map((r, k) => (k === i ? { ...r, [key]: v } : r)));
  /** Several pars at once fill this hole and the next ones. @param {number} i @param {string} text */
  const fill = (i, text) => {
    const pars = text.trim().length > 1 ? readPars(text) : null;
    if (!pars || pars.length < 2) return false;
    onChange(rows.map((r, k) => (pars[k - i] ? { ...r, par: pars[k - i] } : r)));
    go('par', Math.min(rows.length - 1, i + pars.length));
    return true;
  };
  const sum = (/** @type {Row[]} */ list, /** @type {Column} */ key) => list.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const nines = Array.from({ length: Math.ceil(rows.length / 9) }, (_, k) => rows.slice(k * 9, k * 9 + 9));
  return html`<div class=${cx('settings-card', columns.length > 2 && 'wide')} ref=${root}>${nines.map((list, k) => html`
    <table key=${k}>
      ${titles?.[k] && html`<caption>${titles[k]}</caption>`}
      <thead><tr><th scope="col">${t('Hole')}</th>${columns.map(key => html`<th scope="col" class="num">${heads[key]}</th>`)}</tr></thead>
      <tbody>${list.map((row, r) => {
        const i = k * 9 + r;
        const wrong = (/** @type {Column} */ key) => !isFine(key, row[key]) && !(quiet && row[key] === null);
        return html`<tr key=${i}><th scope="row">${row.label}</th>${columns.map(key => html`<td><${NumberInput}
          class=${cx('settings-cell', wrong(key) && 'wrong')} data-cell=${`${key}-${i}`} inputmode=${key === 'par' || key === 'length' ? 'numeric' : 'decimal'}
          aria-label=${cellName(key, row.label)} aria-invalid=${wrong(key)}
          value=${row[key] ?? null} onText=${key === 'par' ? (/** @type {string} */ s) => fill(i, s) : undefined}
          onChange=${(/** @type {number|null} */ v) => { set(i, key, v); if (key === 'par' && isFine(key, v) && v !== null) go('par', i + 1); }}
          onFocus=${(/** @type {any} */ e) => e.target.select()}
          onKeyDown=${(/** @type {KeyboardEvent} */ e) => {
            const step = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
            if (step) { e.preventDefault(); go(key, i + step); }
          }} /></td>`)}</tr>`;
      })}</tbody>
      <tfoot><tr><th scope="row">${t('Total')}</th>${columns.map(key => html`<td class="num">${key === 'gap' || !sum(list, key) ? '' : key === 'length' ? sum(list, key).toLocaleString(locale()) : showNumber(sum(list, key))}</td>`)}</tr></tfoot>
    </table>`)}</div>`;
}
