// Pieces that several sections of the settings are made of.
// @ts-check
import { said, t } from '../lang.js';
import { Dialog, html, useCallback, useEffect, useState } from '../ui.js';

/** @param {{title: string, text?: any, end?: any, children?: any, flush?: boolean}} p */
export const Panel = ({ title, text, end, children, flush = false }) => html`<section class="panel"><div class="panel-head settings-head"><div><h3>${title}</h3>${text && html`<p>${text}</p>`}</div>${end}</div>
  ${flush ? children : html`<div class="panel-body stack settings-body">${children}</div>`}</section>`;

/** Asks before something that cannot be taken back. @param {{title: string, text: string, action: string, onClose: () => void, onYes: () => Promise<void>|void, children?: any}} p */
export function Confirm({ title, text, action, onClose, onYes, children }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const yes = async () => {
    setBusy(true);
    try { await onYes(); onClose(); } catch (e) { setError(said(/** @type {Error} */ (e).message)); setBusy(false); }
  };
  return html`<${Dialog} narrow title=${title} onClose=${onClose}><p>${text}</p>${children}${error && html`<p class="note bad" role="alert">${error}</p>`}
    <div class="dialog-foot"><button class="btn" type="button" onClick=${onClose}>${t('Cancel')}</button><button class="btn danger main" type="button" disabled=${busy} onClick=${yes}>${action}</button></div><//>`;
}

/**
 * Something from the server that a section shows. Gives the value, a sentence when it did not work, and a way to ask again.
 * @template T @param {() => Promise<T>} load @returns {[T|undefined, string, () => Promise<void>]}
 */
export function useLoaded(load) {
  const [value, setValue] = useState(/** @type {any} */ (undefined));
  const [error, setError] = useState('');
  const again = useCallback(() => load().then(v => { setValue(v); setError(''); }, e => setError(said(e.message))), []);
  useEffect(() => { void again(); }, []);
  return [value, error, again];
}
