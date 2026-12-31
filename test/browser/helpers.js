// Starts a server and a real Chrome for the tests in this folder.
// @ts-check
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

const toNoon = 12 - new Date().getUTCHours();
/** A time zone where it is about noon now. The groups of these tests are on the course at this moment, and just after midnight that would be yesterday. */
export const NOON = toNoon ? `Etc/GMT${toNoon > 0 ? '-' : '+'}${Math.abs(toNoon)}` : 'UTC';

/** @returns {Promise<number>} */
const freePort = () => new Promise(resolve => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = /** @type {import('node:net').AddressInfo} */ (s.address()); s.close(() => resolve(port)); }); });

/** Start a script of this repository and wait until it answers. @param {string} script @param {(port: number) => {args?: string[], env?: Record<string, string>}} options */
async function start(script, options) {
  const port = await freePort(), { args = [], env = {} } = options(port);
  const child = spawn(process.execPath, [script, ...args], { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'ignore' });
  const url = `http://localhost:${port}`;
  for (let k = 0; k < 100; k++) {
    try { if ((await fetch(`${url}/index.html`)).status < 500) break; } catch { await new Promise(r => setTimeout(r, 50)); }
  }
  return { url, stop: () => new Promise(done => { child.once('exit', done); child.kill(); }) };
}

/** The app alone, the way GitHub Pages serves it. */
export const startApp = () => start('scripts/serve.js', port => ({ args: [String(port)] }));

/** The address of the public site. */
export const SITE = 'https://lotusflowerrain.github.io/Tee-SheePa';
/** Shows this app under the address of the public site, so that a code in a picture leads to a page that exists. @param {import('playwright-core').Page} page @param {string} url */
export const asSite = (page, url) => page.route(`${SITE}/**`, async r => { await r.fulfill({ response: await r.fetch({ url: r.request().url().replace(SITE, url) }) }); });

/** The app on a site with a shared server for many courses. */
export const startShared = () => start('scripts/serve.js', port => ({ args: [String(port), '--shared'] }));

/** The app with its server and an empty database. */
export async function startServer() {
  const folder = mkdtempSync(join(tmpdir(), 'tee-sheepa-'));
  const { url, stop } = await start('server/node.js', port => ({ env: { PORT: String(port), HOST: '127.0.0.1', DATA_DIR: folder } }));
  return { url, stop: async () => { await stop(); rmSync(folder, { recursive: true, force: true }); } };
}

/**
 * A browser whose pages fail the test when something goes wrong in them. It is
 * the Chrome of this computer, unless BROWSER says "webkit" or "firefox". Those
 * two have to be fetched once: npx playwright-core install webkit firefox
 */
export async function openChrome() {
  const { BROWSER } = process.env;
  const browser = BROWSER === 'webkit' ? await webkit.launch() : BROWSER === 'firefox' ? await firefox.launch() : await chromium.launch({ channel: 'chrome' });
  /** @type {string[]} */
  const errors = [];
  return {
    errors,
    /** @param {import('playwright-core').BrowserContextOptions} [options] */
    async person(options) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'America/Los_Angeles', locale: 'en-US', ...options, ...(BROWSER === 'firefox' && { isMobile: undefined }) });
      context.setDefaultTimeout(BROWSER ? 25_000 : 8000); // the others are slower to start
      context.on('page', page => {
        page.on('pageerror', e => errors.push(e.message));
        page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/api/hello')) errors.push(`${r.status()} ${r.url()}`); }); // the app asks whether there is a server
        page.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) errors.push(m.text()); });
      });
      return context;
    },
    close: () => browser.close(),
  };
}
