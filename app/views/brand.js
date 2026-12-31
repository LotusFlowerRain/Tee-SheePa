// The logo and the colour of a course: found on its website, or added by hand.
// @ts-check
import { siteOf } from '../../core/logo.js';
import { n, said, t } from '../lang.js';
import { findLogos, logosUnavailable, readLogo } from '../logo.js';
import { Field, Icon, cx, html, useCallback, useEffect, useId, useRef, useState } from '../ui.js';

/** @typedef {import('../logo.js').FoundLogo} FoundLogo */
/** @typedef {{color: string, logo: string|null}} Brand */
/** What the search for logos has come to. @typedef {{state: 'idle'|'busy'|'done'|'down', site: string, list: FoundLogo[]}} Search */

/** @type {Brand} */
export const BRAND = { color: '#175e54', logo: null };

/**
 * Looks for the logo on a website. The start page calls it as soon as a course
 * is chosen, so that the logo is there when the last step opens. The best one is
 * only taken when the manager has not chosen something in the meantime, see `keep`.
 * @param {(best: FoundLogo) => void} onBest
 * @returns {[Search, (site: string|null|undefined, name: string, byHand?: boolean) => void, () => void, () => Promise<FoundLogo[]>|null]} the search,
 *   a way to start it, `keep`, and `later`: the logos of a search that goes on when the page closes, null when there is nothing to wait for
 */
export function useLogos(onBest) {
  const [search, setSearch] = useState(/** @type {Search} */ ({ state: 'idle', site: '', list: [] }));
  const stop = useRef(new AbortController()), best = useRef(onBest), chosen = useRef(false), running = useRef(/** @type {Promise<FoundLogo[]>|null} */ (null));
  best.current = onBest;
  useEffect(() => () => stop.current.abort(), []);
  const look = useCallback((/** @type {string|null|undefined} */ text, /** @type {string} */ name, byHand = false) => {
    stop.current.abort();
    const site = siteOf(text ?? '');
    if (!site) { setSearch({ state: text ? 'done' : 'idle', site: text ?? '', list: [] }); return; }
    const { signal } = stop.current = new AbortController();
    chosen.current = false;
    setSearch({ state: 'busy', site, list: [] });
    const work = running.current = findLogos(site, name, signal);
    void work.then(list => {
      if (signal.aborted) return;
      running.current = null;
      // Only who has asked for a logo needs to know that there is no way to find one now.
      setSearch({ state: list.length || !logosUnavailable() ? 'done' : byHand ? 'down' : 'idle', site, list });
      if (list.length && !chosen.current) best.current(list[0]);
    });
  }, []);
  const later = useCallback(() => { stop.current = new AbortController(); return chosen.current ? null : running.current; }, []);
  return [search, look, useCallback(() => { chosen.current = true; }, []), later];
}

/** "https://www.club.com/golf/" as people say it. @param {string} site */
export const spoken = site => site.replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');

/** The course at the top of the sidebar. A wide logo gets a line of its own. @param {{name: string, brand?: Brand|null, under: string}} p */
export function CourseHead({ name, brand, under }) {
  const [wide, setWide] = useState(false);
  return html`<div class=${cx('course', wide && brand?.logo && 'wide')}>
    ${brand?.logo ? html`<img src=${brand.logo} alt="" onLoad=${(/** @type {any} */ e) => setWide(e.target.naturalWidth > e.target.naturalHeight * 1.9)} />` : html`<span class="mark">${name.trim()[0] ?? 'T'}</span>`}
    <div><strong>${name.trim() || t('Course name')}</strong><span>${under}</span></div></div>`;
}

/**
 * @param {{name: string, value: Brand, search: Search, look: (site: string, name: string, byHand?: boolean) => void, onChange: (v: Brand) => void}} p
 */
export function BrandFields({ name, value, search, look, onChange }) {
  const [site, setSite] = useState(search.site && spoken(search.site));
  const [own, setOwn] = useState(value.logo);
  const [error, setError] = useState('');
  const file = useRef(/** @type {HTMLInputElement|null} */ (null));
  const group = useId();
  const { state, list } = search;
  const choices = [...list, ...(own && !list.some(l => l.logo === own) ? [{ logo: own, color: null, wide: false, rough: false }] : [])];
  const pick = (/** @type {{logo: string|null, color?: string|null}} */ l) => { setError(''); onChange({ logo: l.logo, color: l.color ?? value.color }); };
  const take = async (/** @type {any} */ e) => {
    const [picked] = e.target.files;
    e.target.value = '';
    if (!picked) return;
    try { const l = await readLogo(picked); setOwn(l.logo); pick(l); } catch (x) { setError(said(/** @type {Error} */ (x).message)); }
  };
  const words = state === 'busy' ? t('Looking for your logo on {site}.', { site: spoken(search.site) })
    : state === 'down' ? t('The logo search is not available right now. Try again in a few minutes, or upload a file.')
    : state === 'idle' ? t('We read the logo and color from your website. You can also upload a file.')
    : list.length === 1 && list[0].rough ? t('Only a small icon was found on {site}. Upload a logo file for better quality.', { site: spoken(search.site) })
    : list.length ? n(list.length, 'Found on {site}.', 'Found on {site}. Choose the one you use.', { site: spoken(search.site) })
    : t('No logo found. Check the address or upload a file.');
  return html`
    <div class="course-look tint" style=${{ '--brand': value.color }} aria-hidden="true"><${CourseHead} name=${name} brand=${value} under=${t('Preview of your branding')} /></div>
    <${Field} label=${t('Course website')}>${(/** @type {string} */ id) => html`<div class="settings-copy">
      <input id=${id} type="text" inputmode="url" autocomplete="off" spellcheck=${false} placeholder="www.example.com" value=${site} aria-describedby=${group} onInput=${(/** @type {any} */ e) => setSite(e.target.value)}
        onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === 'Enter' && site.trim()) { e.preventDefault(); look(site, name, true); } }} />
      <button class="btn" type="button" disabled=${!site.trim() || state === 'busy'} onClick=${() => look(site, name, true)}>${t('Find logo')}</button></div>`}<//>
    <p class="hint brand-said" id=${group} role="status">${state === 'busy' && html`<i class="spin"></i>`}${words}</p>
    <div class="brand-choices" role="group" aria-label=${t('Logo')}>
      ${choices.map((l, k) => html`<button key=${l.logo} type="button" class=${cx('brand-choice', l.wide && 'wide')} aria-pressed=${value.logo === l.logo} aria-label=${t('Logo {n}', { n: k + 1 })} onClick=${() => pick(l)}><img src=${l.logo} alt="" /></button>`)}
      <button type="button" class="btn" onClick=${() => file.current?.click()}><${Icon} name="upload" size=${16} />${t('Upload file')}</button>
      ${value.logo && html`<button type="button" class="btn quiet" onClick=${() => pick({ logo: null })}>${t('No logo')}</button>`}
      <input ref=${file} type="file" accept="image/*" hidden aria-label=${t('Logo file')} onChange=${take} /></div>
    ${error && html`<p class="error" role="alert">${error}</p>`}
    <${Field} label=${t('Color')} hint=${t('Used as a dark shade in the sidebar.')}>
      ${(/** @type {string} */ id) => html`<input id=${id} type="color" value=${value.color} onInput=${(/** @type {any} */ e) => onChange({ ...value, color: e.target.value })} />`}<//>`;
}
