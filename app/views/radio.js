// One line for what comes in over the radio: "14 on 7 green". Enter writes it
// into the log. The answer below shows how it was understood before that.
// @ts-check
import { readCall } from '../../core/radio.js';
import { lang, said, t } from '../lang.js';
import { Icon, cx, html, useEffect, useRef, useState } from '../ui.js';
import { cartText, nameOf } from '../words.js';

/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */

/** @param {import('./live.js').ViewProps} p */
export function RadioBox({ board, course, act }) {
  const [text, setText] = useState('');
  const box = useRef(/** @type {HTMLInputElement|null} */ (null));
  // "/" jumps here from anywhere, as in most office software.
  useEffect(() => {
    const key = (/** @type {KeyboardEvent} */ e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || /** @type {Element} */ (e.target).closest('input, textarea, select, dialog')) return;
      e.preventDefault();
      box.current?.focus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const call = text.trim() ? readCall(text, board, course, lang) : null;
  const hole = (/** @type {GroupView} */ v, /** @type {number} */ i) => course.holes[v.path[i]].label;
  const spot = (/** @type {number|null} */ part) => (part === null ? '' : part < 0.3 ? t(', tee') : part < 0.75 ? t(', fairway') : t(', green'));
  const save = () => {
    if (!call || 'problem' in call) return;
    const { group: v, what, i, part } = call;
    if (what === 'start') act.start(v); else if (what === 'finish') act.finish(v); else if (what === 'leave') act.leave(v); else act.see(v, i ?? 0, part);
    setText('');
  };
  return html`
    <form class="radio" onSubmit=${(/** @type {Event} */ e) => { e.preventDefault(); save(); }}>
      <${Icon} name="radio" size=${17} />
      <input ref=${box} value=${text} onInput=${(/** @type {any} */ e) => setText(e.target.value)} onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { setText(''); box.current?.blur(); } }}
        placeholder=${t('Radio entry: 14 on 7')} aria-label=${t('Radio entry, for example "14 on 7 green"')} autocomplete="off" enterkeyhint="done" />
      ${call ? html`<div class=${cx('answer', 'problem' in call && 'unclear')} role="status">${'problem' in call
        ? html`<p>${said(call.problem)}</p>${call.groups.length > 0 && html`<ul>${call.groups.slice(0, 5).map(v => html`<li><button type="button" class="link" onClick=${() => { setText(`${v.group.carts ? v.group.carts.split(/[^\d]+/)[0] : nameOf(v)} `); box.current?.focus(); }}>${nameOf(v)}<small class="muted"> ${cartText(v)}</small></button></li>`)}</ul>`}`
        : html`<p class="row heard"><${Icon} name="check" size=${16} /><span><b>${nameOf(call.group)}</b> ${call.what === 'start' ? t('teed off') : call.what === 'finish' ? t('finished') : call.what === 'leave' ? t('left the course') : t('is on hole {hole}{spot}', { hole: hole(call.group, call.i ?? 0), spot: spot(call.part) })}</span></p><p class="muted small">${t('Press Enter to save.')}</p>`}</div>` : null}
    </form>`;
}
