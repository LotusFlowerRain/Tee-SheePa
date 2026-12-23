// Takes the pictures of the documents again, from the demo. After a change of the
// screens: node scripts/pictures.js
// It needs Chrome, and "npm install" for the program that steers it. The moving
// picture send-a-marshal.webp is not made here, it was put together by hand.
// @ts-check
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openChrome, startApp } from '../test/browser/helpers.js';

/** @typedef {import('playwright-core').Page} Page */

const OUT = fileURLToPath(new URL('../docs/images/', import.meta.url));
const DESK = { width: 1440, height: 900 }, PHONE = { width: 390, height: 780 };
const pause = (/** @type {Page} */ p) => p.getByRole('button', { name: 'Pause' }).click();

/** Name, address, size and what to do before the picture. @type {[string, string, {width: number, height: number}, ((p: Page) => Promise<unknown>)?, string?][]} */
const PICTURES = [
  ['live-board', '#/live', DESK, pause],
  ['course-map', '#/map', DESK, async p => { await pause(p); await p.locator('[data-group]').first().click(); }],
  ['tee-sheet', '#/sheet', DESK, pause],
  ['reports', '#/reports', DESK, p => p.getByText('What to change').waitFor()],
  ['television', '#/tv', { width: 1920, height: 1080 }],
  ['pace-table', '#/live', DESK, pause, '.groups'],
  ['preview', '#/live', { width: 1200, height: 630 }, pause], // what chat programs show next to a link
  ['marshal', '#/marshal', PHONE, pause],
  ['golfer-1', 'round.html#demo', PHONE, p => p.locator('.times button').first().click()],
  ['golfer-2', 'round.html#demo', PHONE, async p => { await p.locator('.times button').first().click(); await p.locator('.btn.main').click(); await p.locator('.far b').waitFor(); }],
];

mkdirSync(OUT, { recursive: true });
const [app, chrome] = await Promise.all([startApp(), openChrome()]);
const only = process.argv.slice(2);
await Promise.all(PICTURES.filter(([name]) => !only.length || only.includes(name)).map(async ([name, path, viewport, act, part]) => {
  const page = await (await chrome.person({ viewport, deviceScaleFactor: viewport.width > 1500 ? 1 : 1.5, bypassCSP: true })).newPage();
  await page.goto(`${app.url}/${path}`);
  await page.locator('.mark, .sheet-row, .panel, .card').first().waitFor();
  await act?.(page);
  await page.waitForTimeout(700);
  const shot = part ? await page.locator(part).screenshot() : await page.screenshot();
  // Chrome also writes WebP, which is a quarter of the size. Not every chat program can read it.
  const type = name === 'preview' ? 'jpeg' : 'webp';
  const address = await page.evaluate(async ([png, kind]) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), canvas = document.createElement('canvas');
    canvas.width = picture.width; canvas.height = picture.height;
    canvas.getContext('2d')?.drawImage(picture, 0, 0);
    return canvas.toDataURL(`image/${kind}`, 0.86);
  }, [shot.toString('base64'), type]);
  writeFileSync(`${OUT}${name}.${type === 'jpeg' ? 'jpg' : type}`, Buffer.from(address.split(',')[1], 'base64'));
  console.log(name);
}));
await chrome.close();
await app.stop();
