// Finds a golf course by its name or its town. The list comes with the app, so
// it answers at once and nobody else learns what was typed. Only the shapes of
// the greens and fairways are fetched from a public OpenStreetMap server. For a
// course that is missing in the list there is a second search on the internet.
// @ts-check
import { courseQuery, readCourse, siteIn } from '../../core/osm.js';
import { listed, n, said, t } from '../lang.js';
import { CREDIT, askMaps, loadIndex, loadShapes, loadSite, search } from '../library.js';
import { Icon, html, useEffect, useId, useRef, useState } from '../ui.js';

/** @typedef {import('../../core/types.d.ts').CourseMap} CourseMap */
/** @typedef {import('../../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('../../core/library.js').Entry} Entry */
/** One line in the list, from the library or from the internet. @typedef {{key: string, name: string, where: string, holes: string, entry?: Entry, type?: string, id?: number, at?: LonLat}} Place */
/** A course with its holes in playing order. `courses` are all on this site. @typedef {{name: string, pars: number[], lengths: (number|null)[], units: 'yd'|'m', lines: (LonLat[]|undefined)[], loops: string[]|undefined, map: CourseMap, courses: {name: string, holes: number}[], warnings: string[]}} FoundCourse */
/** `pick` gives another course at the same place, `site` is the address of its website. @typedef {{place: Place, site: string|null, course: FoundCourse, pick: (name: string) => FoundCourse}} Found */

const PHOTON = 'https://photon.komoot.io/api/';
const TYPES = /** @type {Record<string, string>} */ ({ N: 'node', W: 'way', R: 'relation' });

/** "18+9" in words. @param {string} holes */
const holesText = holes => { const all = holes.split('+'); return all.length > 1 ? t('{n} courses, {holes} holes', { n: all.length, holes: all.join(' + ') }) : t('{n} holes', { n: holes }); };

/** The second search, for what is not in the library. @param {string} text @param {AbortSignal} signal @returns {Promise<Place[]>} */
async function searchOnline(text, signal) {
  const answer = await fetch(`${PHOTON}?${new URLSearchParams({ q: text, limit: '8', osm_tag: 'leisure:golf_course' })}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(12_000)]) });
  if (!answer.ok) throw new Error(`Photon ${answer.status}`);
  const { features } = await answer.json();
  return features.flatMap((/** @type {any} */ { properties: p, geometry }) => (p.name && TYPES[p.osm_type] ? [{
    key: p.osm_type + p.osm_id, type: TYPES[p.osm_type], id: p.osm_id, name: p.name, holes: '', at: geometry.coordinates,
    where: [...new Set([p.city ?? p.county, p.state, p.country])].filter(Boolean).join(', '),
  }] : []));
}

/** A course from the library, with the real shapes when a server has them in time. @param {Place & {entry: Entry}} place @param {AbortSignal} signal @param {AbortSignal} enough stops waiting for the shapes @returns {Promise<Found>} */
async function fromLibrary(place, signal, enough) {
  const site = await loadSite(place.entry);
  const shapes = await loadShapes(site, AbortSignal.any([signal, enough])).catch(e => { if (signal.aborted) throw e; return null; });
  const courses = site.map(c => ({ name: c.name, holes: c.pars.length }));
  const pick = (/** @type {string} */ name) => {
    const c = site.find(x => x.name === name) ?? site[0], map = shapes?.(c);
    return { ...c, map: map ?? c.map, courses, warnings: map ? [] : [t('The greens and fairways are drawn from the lines of the holes. You can load the real shapes later in the settings.')] };
  };
  return { place, site: site[0].site, course: pick(''), pick };
}

/** A course that only the internet knows. @param {Place} place @param {AbortSignal} signal @returns {Promise<Found>} */
async function fromInternet(place, signal) {
  const [lon, lat] = place.at ?? [0, 0];
  const answer = await askMaps(courseQuery({ type: String(place.type), id: Number(place.id) }), lat, lon, signal);
  if (!answer) throw new Error(t('The map did not arrive. The map servers are busy, or this computer is offline. Try again in a minute, or enter the holes by hand.'));
  const pick = (/** @type {string} */ name) => { const c = readCourse(answer, name); return { ...c, name: c.name || place.name }; };
  return { place, site: siteIn(answer), course: pick(''), pick };
}

/**
 * The search field with its results, and the wait for the map.
 * @param {{start?: string, onFound: (found: Found) => void, onByHand?: (name: string) => void}} p
 */
export function FindCourse({ start = '', onFound, onByHand }) {
  const [text, setText] = useState(start);
  const [places, setPlaces] = useState(/** @type {Place[]} */ ([]));
  /** none: only the library so far. */
  const [online, setOnline] = useState(/** @type {'none'|'busy'|'done'|'failed'} */ ('none'));
  const [load, setLoad] = useState(/** @type {{place: Place, error: string}|null} */ (null));
  const stop = useRef(new AbortController()), enough = useRef(new AbortController());
  const field = useRef(/** @type {HTMLInputElement|null} */ (null));
  const id = useId(), words = text.trim();

  useEffect(() => { loadIndex().catch(() => {}); return () => stop.current.abort(); }, []);
  useEffect(() => {
    let old = false;
    setOnline('none');
    search(words).then(list => { if (!old) setPlaces(list.map(entry => ({ key: entry.id, name: entry.name, where: entry.where, holes: entry.holes, entry }))); }, () => { if (!old) setPlaces([]); });
    return () => { old = true; };
  }, [words]);

  const askOnline = async () => {
    stop.current.abort();
    const { signal } = stop.current = new AbortController();
    setOnline('busy');
    try { const list = await searchOnline(words, signal); setPlaces(list); setOnline('done'); } catch { if (!signal.aborted) setOnline('failed'); }
  };
  const choose = async (/** @type {Place} */ place) => {
    stop.current.abort();
    const { signal } = stop.current = new AbortController();
    enough.current = new AbortController();
    setLoad({ place, error: '' });
    try {
      const found = place.entry ? await fromLibrary({ ...place, entry: place.entry }, signal, enough.current.signal) : await fromInternet(place, signal);
      if (!signal.aborted) onFound(found);
    } catch (e) {
      if (!signal.aborted) setLoad({ place, error: said(/** @type {Error} */ (e).message) });
    }
  };
  const back = () => { stop.current.abort(); setLoad(null); setTimeout(() => field.current?.focus()); };

  if (load) {
    return html`<div class="start-load" role="status">
      <div><h3>${load.place.name}</h3><p class="muted small">${load.place.where}</p></div>
      ${load.error ? html`<p class="note warn">${load.error}</p>` : html`<div class="start-bar"><i></i></div>
        <p>${load.place.entry ? t('The holes are there. Loading the shapes of the greens, fairways and bunkers, this takes a few seconds.') : t('Loading the holes, fairways and greens. This takes 5 to 30 seconds.')}</p>`}
      <div class="row">
        ${load.error ? html`<button class="btn main" type="button" onClick=${() => choose(load.place)}>${t('Try again')}</button>`
          : load.place.entry && html`<button class="btn" type="button" onClick=${() => enough.current.abort()}>${t('Go on without the shapes')}</button>`}
        <button class="btn quiet" type="button" onClick=${back}>${t('Choose another course')}</button>
        ${load.error && onByHand && html`<button class="btn quiet" type="button" onClick=${() => { stop.current.abort(); onByHand(load.place.name); }}>${t('Enter the holes by hand')}</button>`}
      </div></div>`;
  }
  const typed = words.length > 1;
  return html`<div class="start-find">
    <label class="sr" for=${id}>${t('Search for a course by name or town')}</label>
    <div class="start-search"><${Icon} name="search" size=${20} />
      <input ref=${field} id=${id} type="search" autocomplete="off" spellcheck=${false} placeholder=${t('Name of the course or the town')} value=${text} onInput=${(/** @type {any} */ e) => setText(e.target.value)}
        onKeyDown=${(/** @type {KeyboardEvent} */ e) => { if (e.key === 'ArrowDown') { e.preventDefault(); /** @type {HTMLElement|null|undefined} */ (field.current?.closest('.start-find')?.querySelector('li button'))?.focus(); } }} /></div>
    <p class="sr" role="status">${typed ? n(places.length, '1 course found', '{n} courses found') : ''}</p>
    ${places.length > 0 && html`<ul class="start-places">${places.map(p => html`<li key=${p.key}><button type="button" onClick=${() => choose(p)}>
      <${Icon} name="flag" /><span><b>${p.name}</b><small>${listed([p.where, p.holes && holesText(p.holes)])}</small></span><${Icon} name="right" size=${16} /></button></li>`)}</ul>`}
    ${!typed ? html`<p class="start-hint">${t('More than 15,000 courses are built in, with their holes, pars and lengths.')}</p>`
      : html`<p class="start-hint">${online === 'busy' ? t('Searching the newest map.')
        : online === 'failed' ? t('The search on the internet does not answer. Try again in a minute, or enter the holes by hand.')
        : online === 'done' ? (places.length ? t('These are from the newest map.') : t('Nobody has put a course with this name on the map yet. Enter the holes by hand, the board works without a map.'))
        : html`${places.length ? t('Your course is not in the list?') : t('No course with this name is built in.')} <button class="link start-online" type="button" onClick=${askOnline}>${t('Search the newest map on the internet')}</button>`}</p>`}
    <p class="start-credit">${t('What you type stays on this computer, unless you search on the internet (photon.komoot.io). The shapes of the course come from a public map server, and its logo from its website.')}${' '}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">${CREDIT}</a></p>
  </div>`;
}
