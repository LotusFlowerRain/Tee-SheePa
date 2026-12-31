// What belongs to this device and not to the course: the language, the look,
// and which store is open.
// @ts-check
import { lang, useLanguage } from './lang.js';
import { onMoved, openStore } from './stores/open.js';
import { request } from './stores/server.js';

/** @typedef {import('./stores/base.js').Store} Store */

/** The same as in package.json, a test looks after that. */
export const VERSION = '1.0.0';

const read = (/** @type {string} */ k) => { try { return localStorage.getItem(`tee-sheepa:${k}`) ?? ''; } catch { return ''; } };
const write = (/** @type {string} */ k, /** @type {string} */ v) => { try { localStorage.setItem(`tee-sheepa:${k}`, v); } catch { /* private window: the choice lasts until it is closed */ } };

/**
 * What the server behind this page says about itself, null when there is none.
 * GitHub Pages never has one, so it is not even asked.
 * @returns {Promise<{claimed: boolean, hosted?: boolean, course: string|null}|null>}
 */
export async function askServer() {
  if (location.hostname.endsWith('.github.io')) return null;
  try { const a = await request('', '', 'GET', 'hello', undefined, 4000); return a.app === 'tee-sheepa' ? a : null; } catch { return null; }
}

export class AppControl {
  /** @type {Store} */
  store = /** @type {any} */ (null);
  /** @type {'auto'|'light'|'dark'} */
  theme = /** @type {any} */ (read('theme') || 'auto');
  /** @type {() => void} */
  onChange = () => {};
  #dark = matchMedia('(prefers-color-scheme: dark)');

  async start() {
    await useLanguage(read('language') || navigator.language.slice(0, 2));
    this.#paint();
    this.#dark.addEventListener('change', () => this.#paint());
    this.store = await openStore();
    // The course went online in another window. What is entered here from now on belongs there as well.
    onMoved(() => { if (this.store.kind === 'local') void this.reopen('live'); });
    // The address of somebody's server shows how to get in, not the demo.
    if (this.store.kind === 'demo' && !/^#\/(demo|start)\b/.test(location.hash) && (await askServer())?.hosted === false) location.hash = '#/start';
  }
  get language() { return lang; }
  /** @param {string} code */
  async setLanguage(code) { write('language', code); await useLanguage(code); this.onChange(); }
  /** @param {'auto'|'light'|'dark'} theme */
  setTheme(theme) { this.theme = theme; write('theme', theme); this.#paint(); this.onChange(); }
  #paint() { document.documentElement.dataset.theme = this.theme === 'auto' ? (this.#dark.matches ? 'dark' : 'light') : this.theme; }

  /** Go on with another store, for example after the first course was set up. @param {Store} store @param {string} [screen] */
  use(store, screen = 'live') {
    this.store?.close();
    this.store = store;
    this.go(screen);
    this.onChange();
  }
  /** Look again what this browser belongs to, and open that. @param {string} [screen] */
  async reopen(screen = 'live') { location.hash = `#/${screen}`; this.use(await openStore(), screen); }
  /** @param {string} screen "live", "settings/map" */
  go(screen) { location.hash = `#/${screen}`; }
}
