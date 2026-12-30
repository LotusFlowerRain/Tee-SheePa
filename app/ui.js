// The small kit every screen is built from.
// @ts-check
import { h } from './vendor/preact.js';
import { useEffect, useId, useRef, useState } from './vendor/hooks.js';
import htm from './vendor/htm.js';
import { t } from './lang.js';

export { Fragment, render } from './vendor/preact.js';
export { useCallback, useEffect, useErrorBoundary, useId, useLayoutEffect, useMemo, useRef, useState } from './vendor/hooks.js';
export const html = htm.bind(h);
/** Joins class names, leaving out the falsy ones. @param {...(string|false|null|undefined)} names */
export const cx = (...names) => names.filter(Boolean).join(' ');

/** Drawn for this project on a 20 grid, one stroke weight. */
const ICONS = {
  board: 'M3 4.5h14M3 10h14M3 15.5h14M8 4.5v11',
  map: 'M7.5 4 3 5.800v10.700l4.500-1.800 5 1.800 4.500-1.800V4l-4.500 1.800-5-1.800Zm0 0v10.700m5-8.900v10.700',
  sheet: 'M5 2.800h10v14.400H5zM8 7h4M8 10h4M8 13h2.500',
  marshal: 'M3.200 14.500h1.300m5 0h3m3.500 0h1V11l-2.500-1.200L12.800 5H4.500v6.500H3.200v3M9.500 5v5.200h5M7 16.300a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Zm7.200 0a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Z',
  report: 'M3 3v14h14M6 13.500l3.500-4 3 2L17 6',
  setup: 'M3 6h8m4 0h2M3 14h2m4 0h8M13 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM7 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  clock: 'M10 17.200a7.200 7.200 0 1 0 0-14.400 7.200 7.200 0 0 0 0 14.400ZM10 6v4.300l2.700 1.700',
  undo: 'M7 4 3.500 7.500 7 11M3.800 7.500h8a4.500 4.500 0 0 1 0 9H8',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
  close: 'M5 5l10 10M15 5 5 15',
  check: 'M4 10.500 8.300 15 16 5.500',
  left: 'M12 4.500 6.500 10l5.500 5.500',
  right: 'M8 4.500 13.500 10 8 15.500',
  down: 'M4.500 8 10 13.500 15.500 8',
  phone: 'M6.500 2.500h7a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-13a1 1 0 0 1 1-1ZM9 15h2',
  pin: 'M10 17.500s5.500-5 5.500-9a5.500 5.500 0 0 0-11 0c0 4 5.500 9 5.500 9ZM10 10.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  play: 'M6 4.200v11.600L15.500 10 6 4.200Z',
  pause: 'M6.500 4.500v11M13.500 4.500v11',
  download: 'M10 3v9m-3.800-3.500L10 12.300l3.800-3.800M3.500 13.500v3h13v-3',
  upload: 'M10 12.500v-9M6.200 7 10 3.200 13.800 7M3.500 13.500v3h13v-3',
  tv: 'M2.800 4.500h14.400v9.500H2.800zM7 17h6',
  offline: 'M3 3l14 14M5 9.500a7.500 7.500 0 0 1 2.600-1.600M10.500 7.200A7.500 7.500 0 0 1 15 9.500M7.500 12.500a4 4 0 0 1 3.300-1M10 15.500v.1',
  link: 'M8.500 11.500a3 3 0 0 0 4.300 0l2.700-2.700a3 3 0 0 0-4.300-4.300L10 5.700M11.500 8.500a3 3 0 0 0-4.300 0l-2.700 2.700a3 3 0 0 0 4.300 4.300L10 14.300',
  trash: 'M4 5.500h12M8 5.500V3.500h4v2M5.500 5.500l.7 11h7.600l.7-11',
  edit: 'M4 16l.7-3.200L13.200 4.300a1.300 1.300 0 0 1 1.800 0l.7.700a1.300 1.300 0 0 1 0 1.800L7.200 15.300 4 16Z',
  search: 'M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12Zm4.300-1.700L17 17',
  locate: 'M10 14.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9ZM10 2v3M10 15v3M2 10h3M15 10h3',
  cart: 'M3 13V5h7.500l2.500 4.500 3.500 1V13M3 13h1.500m4 0h4M6.500 14.800a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Zm8 0a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Z',
  walk: 'M11 5a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3ZM7 17l2-4.500-1.300-1.800L8.800 6.500l2.200.5 1 2.500 2.300.8M9.800 12.300l2 1.700.7 3M8.700 6.700 6 8.300v2.500',
  people: 'M7.200 9.500a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 16.500c0-3 2.300-5 5.200-5s5.200 2 5.200 5M13 3.900a3 3 0 0 1 0 5.200M14.600 11.900c2 .6 3.400 2.300 3.400 4.600',
  radio: 'M6 8.500h8a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM7 8.500V2.500M8 11.500h4M8 14h.1M10 14h.1M12 14h.1',
  photo: 'M3 4.500h14v11H3zM3 13l4-4 3.500 3.500L13 10l4 4M13.200 7.500v.1',
  expand: 'M12 3.500h4.500V8M16.300 3.700 11.500 8.500M8 16.500H3.500V12M3.700 16.300l4.800-4.800',
  battery: 'M3 7h12v6.500H3zM17 9.200v2.100',
  stop: 'M7 2.800h6L17.200 7v6L13 17.200H7L2.800 13V7L7 2.800ZM10 6.500v4M10 13.300v.1',
  print: 'M6 7V3h8v4M5.500 14H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1.500M6 11.500h8V17H6z',
  more: 'M4.500 10h.1M10 10h.1M15.500 10h.1',
  flag: 'M5 17.500v-15M5 3.500c4-1.500 6 1.500 10.500 0-.8 2.500-.8 4 0 6.500C11 11.500 9 8.500 5 10',
};

/** @param {{name: keyof typeof ICONS, size?: number}} p */
export const Icon = ({ name, size = 18 }) => html`
  <svg width=${size} height=${size} viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width=${name === 'more' ? 2.8 : 1.6}
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;

/** A state in words with its colour. @param {{tone?: 'ok'|'warn'|'bad'|'info'|''|'plain', children?: any, title?: string}} p */
export const Chip = ({ tone = '', children, title }) => html`<span class=${cx('chip', tone)} title=${title}>${children}</span>`;

/** The sheep of Tee-SheePa. Its body is a golf ball. @param {{size?: number}} p */
export const Logo = ({ size = 30 }) => html`
  <svg width=${size} height=${(size * 56) / 64} viewBox="0 0 64 56" aria-hidden="true">
    <path d="M27 42v11M42.500 42v11" stroke="#15231b" stroke-width="5.400" stroke-linecap="round" />
    <circle cx="36" cy="25" r="22.500" fill="#fff" stroke="#15231b" stroke-width="3" />
    <g fill="#15231b" opacity=".2">${[[36, 13], [44.5, 12], [31.8, 20], [40.2, 19.6], [48.6, 19.6], [36, 27], [44.4, 27], [52.4, 27], [32, 34.4], [40.2, 34.6], [48.6, 34.6], [36.4, 42], [44.5, 41.6]].map(([x, y]) => html`<circle cx=${x} cy=${y} r="2" />`)}</g>
    <path d="M13.500 13.200c5.600-1.200 11 2 12.600 7.400 1.700 5.900-1.200 12.400-7.300 14.400-5.700 1.900-12.200-.6-14.300-6.200C2 22.500 6.300 14.700 13.500 13.200Z" fill="#15231b" />
    <path d="M20.500 15.500c1.800-4.600 6-7 9.600-5.800 1 .3 1.300 1.500.7 2.500-1.900 3.300-5.300 5.900-9.200 6.200Z" fill="#15231b" />
    <circle cx="13" cy="22.500" r="1.900" fill="#fff" />
  </svg>`;

/** Whether the window fits a media query, also after it was resized. @param {string} query */
export function useMedia(query) {
  const [fits, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query), look = () => set(m.matches);
    look();
    m.addEventListener('change', look);
    return () => m.removeEventListener('change', look);
  }, [query]);
  return fits;
}

/** Wide enough for the desk layout: a map and a list beside it. Below it, everything is made for one thumb. */
export const DESK = '(min-width: 761px)';
/** iPhones show what is pressed only on pages that listen for a touch. */
if (typeof document !== 'undefined') document.addEventListener('touchstart', () => {}, { passive: true });

/** How far down something is drawn at this moment, also in the middle of a movement. @param {HTMLElement} el */
const downOf = el => new DOMMatrix(getComputedStyle(el).transform).m42;
/**
 * A sheet that goes with the finger on its head, and is let go where the finger was heading.
 * @param {HTMLElement} el what moves @param {HTMLElement} grip what is held @param {(at: number) => void} end  pixels below its highest place
 */
export function followFinger(el, grip, end) {
  /** @type {{id: number, y: number, from: number, last: number, time: number, speed: number, moved: boolean}|null} */
  let held = null;
  const down = (/** @type {PointerEvent} */ e) => { if (!e.button) held = { id: e.pointerId, y: e.clientY, from: downOf(el), last: e.clientY, time: e.timeStamp, speed: 0, moved: false }; };
  const move = (/** @type {PointerEvent} */ e) => {
    if (held?.id !== e.pointerId) return;
    if (!held.moved) {
      if (Math.abs(e.clientY - held.y) < 6) return; // a tap on a button in the head
      held.moved = true;
      grip.setPointerCapture(held.id);
      el.style.transition = el.style.animation = 'none';
    }
    const ms = Math.max(1, e.timeStamp - held.time);
    held.speed = held.speed * 0.4 + ((e.clientY - held.last) / ms) * 0.6;
    held.last = e.clientY;
    held.time = e.timeStamp;
    el.style.transform = `translateY(${Math.max(0, held.from + e.clientY - held.y)}px)`;
  };
  const up = (/** @type {PointerEvent} */ e) => {
    if (held?.id !== e.pointerId) return;
    const { moved, from, y, last, speed, time } = held;
    held = null;
    if (!moved) return;
    el.style.transition = '';
    end(Math.max(0, from + last - y + (e.timeStamp - time < 80 ? speed * 150 : 0)));
  };
  // On the window: a quick mouse is off the head before the first movement is told.
  /** @type {[EventTarget, string, (e: any) => void][]} */
  const all = [[grip, 'pointerdown', down], [globalThis, 'pointermove', move], [globalThis, 'pointerup', up], [globalThis, 'pointercancel', up]];
  for (const [on, name, f] of all) on.addEventListener(name, f);
  return () => { for (const [on, name, f] of all) on.removeEventListener(name, f); };
}

/** What somebody should know who has a dialog open, because it covers the rest of the page. @type {string} */
let news = '';
/** @type {Set<(text: string) => void>} */
const newsListeners = new Set();
/** @param {string} text  empty when there is nothing */
export function setNews(text) { if (text !== news) { news = text; newsListeners.forEach(f => f(text)); } }

/**
 * A dialog in the middle, or sliding in from the side. On a phone it is a sheet that comes up from below, over the
 * screen it belongs to. Escape and a click outside close it, and on a phone a pull on its head.
 * @param {{title: any, onClose: () => void, side?: boolean, wide?: boolean, narrow?: boolean, children?: any}} p
 */
export function Dialog({ title, onClose, side = false, wide = false, narrow = false, children }) {
  const ref = useRef(/** @type {HTMLDialogElement|null} */ (null));
  const id = useId(), [said, setSaid] = useState(news);
  const close = useRef(onClose), leaving = useRef(false);
  close.current = onClose;
  /** On a phone it goes the way it came. */
  const leave = () => {
    const el = ref.current;
    if (!el || matchMedia(`${DESK}, (prefers-reduced-motion: reduce)`).matches) { close.current(); return; }
    if (leaving.current) return;
    leaving.current = true;
    el.style.animation = 'none';
    el.style.transform = `translateY(${downOf(el)}px)`;
    void el.offsetHeight; // from here on, and not from where it began
    el.classList.add('leaving');
    el.style.transform = 'translateY(100%)';
    setTimeout(() => close.current(), 200);
  };
  useEffect(() => { newsListeners.add(setSaid); return () => { newsListeners.delete(setSaid); }; }, []);
  useEffect(() => {
    const el = ref.current, before = /** @type {HTMLElement|null} */ (document.activeElement);
    if (el && !el.open) el.showModal();
    // The dialog is gone from the page by now, so the browser does not know where the person was.
    const free = el && !matchMedia(DESK).matches && followFinger(el, /** @type {HTMLElement} */ (el.firstElementChild), at => { if (at > el.offsetHeight / 3) leave(); else el.style.transform = ''; });
    return () => { if (free) free(); el?.close(); if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);
  return html`
    <dialog ref=${ref} class=${side ? 'side' : cx('box', wide && 'wide', narrow && 'narrow')} aria-labelledby=${id} onCancel=${(/** @type {Event} */ e) => { e.preventDefault(); leave(); }}
      onPointerDown=${(/** @type {PointerEvent} */ e) => {
        if (!ref.current || e.target !== ref.current) return;
        const b = ref.current.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) leave();
      }}>
      <div class="dialog-head"><h2 id=${id}>${title}</h2>
        <button class="btn icon small quiet" type="button" onClick=${leave} aria-label=${t('Close')}><${Icon} name="close" /></button></div>
      ${said && html`<button class="dialog-news" type="button" onClick=${leave}><${Icon} name="phone" size=${16} /><span>${said}</span></button>`}
      <div class="dialog-body">${children}</div>
      <${Toasts} />
    </dialog>`;
}

/**
 * A button that opens a small menu.
 * @param {{label: any, title?: string, className?: string, items: ({text: string, icon?: any, onClick: () => void}|null|false)[]}} p
 */
export function Menu({ label, title, className = 'btn', items }) {
  const id = useId();
  const button = useRef(/** @type {HTMLButtonElement|null} */ (null));
  const menu = useRef(/** @type {HTMLElement|null} */ (null));
  const place = () => {
    const b = button.current?.getBoundingClientRect(), m = menu.current;
    if (!b || !m) return;
    const { offsetWidth: w, offsetHeight: hh } = m;
    m.style.position = 'fixed';
    m.style.left = `${Math.max(8, Math.min(b.left, innerWidth - w - 8))}px`;
    m.style.top = `${b.bottom + 6 + hh > innerHeight ? Math.max(8, b.top - hh - 6) : b.bottom + 6}px`;
    m.style.right = m.style.bottom = 'auto';
  };
  return html`
    <button ref=${button} class=${className} type="button" popovertarget=${id} title=${title} aria-label=${title} aria-haspopup="menu">${label}</button>
    <div ref=${menu} id=${id} popover class="menu" role="menu" onToggle=${(/** @type {ToggleEvent} */ e) => { if (e.newState === 'open') { place(); menu.current?.querySelector('button')?.focus(); } }}
      onKeyDown=${(/** @type {KeyboardEvent} */ e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        e.preventDefault();
        const all = [.../** @type {HTMLElement} */ (menu.current).querySelectorAll('button')];
        const k = all.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
        all[(k + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
      }}>
      ${items.filter(Boolean).map(i => i && html`<button type="button" role="menuitem" onClick=${() => { menu.current?.hidePopover(); i.onClick(); }}>${i.icon && html`<${Icon} name=${i.icon} />`}${i.text}</button>`)}
    </div>`;
}

/**
 * A button that is pressed can go away with the change it makes. Then the focus goes to what stands
 * in `box`, or it would fall back to the start of the page.
 * @param {unknown} change @returns {[{current: any}, () => void]} the ref of the box, and what to call when something in it is pressed
 */
export function useNextFocus(change) {
  const box = useRef(/** @type {HTMLElement|null} */ (null)), pressed = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (pressed.current && document.activeElement === document.body) /** @type {HTMLElement|null} */ (el?.matches('button') ? el : el?.querySelector('button'))?.focus({ preventScroll: true });
    pressed.current = false;
  }, [change]);
  return [box, () => { pressed.current = true; }];
}

/**
 * One of a few options.
 * @param {{value: any, options: [any, string][], onChange: (v: any) => void, label: string}} p
 */
export const Choice = ({ value, options, onChange, label }) => html`
  <div class="choice" role="group" aria-label=${label}>
    ${options.map(([v, text]) => html`<button type="button" aria-pressed=${v === value} onClick=${() => onChange(v)}>${text}</button>`)}
  </div>`;

/**
 * A labelled form field. The control is passed as a function that receives its id.
 * @param {{label: any, hint?: any, error?: any, children: (id: string) => any}} p
 */
export function Field({ label, hint, error, children }) {
  const id = useId();
  return html`<div class="field"><label for=${id}>${label}</label>${children(id)}
    ${error ? html`<span class="error" role="alert">${error}</span>` : hint && html`<span class="hint">${hint}</span>`}</div>`;
}

/** @type {Set<(list: Toast[]) => void>} */
const toastListeners = new Set();
/** @typedef {{id: number, text: string, act?: () => void, word: string}} Toast */
/** @type {Toast[]} */
let toasts = [];
let toastId = 0;
const setToasts = (/** @type {Toast[]} */ list) => { toasts = list; toastListeners.forEach(f => f(list)); };

/** Says what just happened, with a way back or another next step. @param {string} text @param {() => void} [act] @param {string} [word] on the button, "Undo" when nothing is given */
export function toast(text, act, word = t('Undo')) {
  const id = ++toastId;
  setToasts([...toasts.slice(-1), { id, text, act, word }]);
  setTimeout(() => setToasts(toasts.filter(x => x.id !== id)), act ? 8000 : 4500);
}

/** "Undo" writes into the day on screen, so it goes when the day does. What only says something may stay. */
export const clearToasts = () => { if (toasts.some(x => x.act)) setToasts(toasts.filter(x => !x.act)); };

export function Toasts() {
  const [list, set] = useState(toasts);
  useEffect(() => { toastListeners.add(set); return () => { toastListeners.delete(set); }; }, []);
  return html`<div class="toasts" role="status" aria-live="polite">
    ${list.map(x => html`<div class="toast" key=${x.id}><span>${x.text}</span>
      ${x.act && html`<button type="button" onClick=${() => { x.act?.(); setToasts(toasts.filter(y => y.id !== x.id)); }}>${x.word}</button>`}</div>`)}
  </div>`;
}
