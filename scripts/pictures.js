// Takes the pictures of the documents again, from the demo. After a change of the
// screens: node scripts/pictures.js, or with names behind it for only some of them.
// It needs Chrome, and "npm install" for the program that steers it. The drawn ones
// (scripts/artwork.js) are put together from the others, so they come last. The moving
// picture send-a-marshal.webp is not made here, it was put together by hand.
// @ts-check
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SITE, asSite, openChrome, startApp } from '../test/browser/helpers.js';
import { counter, figure, hero, phones, poster, preview } from './artwork.js';

/** @typedef {import('playwright-core').Page} Page */

const OUT = fileURLToPath(new URL('../docs/images/', import.meta.url));
const DESK = { width: 1440, height: 900 }, PHONE = { width: 390, height: 780 };
/** The page for golfers, for the group Hoffman that is on the first hole when the demo begins. */
const ON_COURSE = 'round.html#demo.g20';
const pause = (/** @type {Page} */ p) => p.getByRole('button', { name: 'Pause' }).click();

/** Name, address, size and what to do before the picture. @type {[string, string, {width: number, height: number}, ((p: Page) => Promise<unknown>)?, string?][]} */
const PICTURES = [
  ['live-board', '#/live', { width: 1200, height: 840 }, pause],
  ['course-map', '#/map', { width: 1240, height: 775 }, async p => { await pause(p); await p.locator('[data-group]').first().click(); }],
  ['tee-sheet', '#/sheet', { width: 1120, height: 700 }, pause],
  ['reports', '#/reports', { width: 1240, height: 1290 }, async p => { await pause(p); await p.getByText('Recommendations').waitFor(); }],
  ['television', '#/tv', { width: 1920, height: 1080 }],
  ['pace-table', '#/live', DESK, pause, '.groups'],
  ['setup', '#/start', { width: 1200, height: 880 }, async p => { // a real course, with its shapes from the public map server
    await p.getByLabel('Search for a course by name or town').fill('pasatiempo');
    await p.locator('.start-places button').first().click();
    await p.getByRole('heading', { name: 'Confirm scorecard' }).waitFor({ timeout: 40_000 });
  }],
  ['marshal', '#/marshal', PHONE, pause],
  ['golfer-1', 'round.html#demo', PHONE, p => p.getByLabel('Your name').fill('Elena Martinez')],
  ['golfer-2', ON_COURSE, PHONE, async p => { await p.locator('.btn.main').click(); await p.locator('.far b').waitFor(); }],
  ['counter-card', '#/checkin', DESK, async p => { await pause(p); await p.locator('.poster').waitFor(); }, '.poster'],
  ['check-in', '#/live', { width: 1060, height: 690 }, async p => { await p.locator('.desk-card').waitFor({ timeout: 60_000 }); await pause(p); }], // the first golfer comes after some seconds
];

/** Pictures that are drawn, and the part of the page they fill. @type {[string, () => string, string][]} */
const DRAWN = [
  ['hero', () => hero(shot), '.ground'],
  ['phones', () => phones(shot), '.ground'],
  ['counter', () => counter(shot), '.ground'],
  ['video-poster', () => poster(shot), '.ground'],
  ['preview', () => preview(shot, readFileSync(new URL('../assets/icons/icon.svg', import.meta.url), 'utf8')), '.ground'],
  ['late-or-slow', () => figure(false), '.fig'],
  ['late-or-slow-dark', () => figure(true), '.fig'],
];

mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2), unknown = only.filter(x => ![...PICTURES, ...DRAWN].some(([name]) => name === x));
if (unknown.length) throw new Error(`There is no picture ${unknown.join(', ')}`);
const [app, chrome] = await Promise.all([startApp(), openChrome()]);
try {
  await Promise.all(PICTURES.filter(([name]) => !only.length || only.includes(name)).map(async ([name, path, viewport, act, part]) => {
    const page = await (await chrome.person({ viewport, deviceScaleFactor: viewport.width > 1500 ? 1 : name === 'live-board' || name === 'golfer-2' ? 2 : 1.5, bypassCSP: true })).newPage();
    if (name === 'counter-card') await asSite(page, app.url);
    await page.goto(`${name === 'counter-card' ? SITE : app.url}/${path}`);
    await page.locator('.mark, .sheet-row, .panel, .card, .consent').first().waitFor();
    await act?.(page);
    await page.addStyleTag({ content: '.demo { display: none !important; }' }); // the strip of the demo is not part of the product
    await page.waitForTimeout(700);
    await save(page, name, part ? await page.locator(part).screenshot() : await page.screenshot());
  }));

  await Promise.all(DRAWN.filter(([name]) => !only.length || only.includes(name)).map(async ([name, draw, part]) => {
    const page = await (await chrome.person({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: name === 'preview' || name === 'video-poster' ? 1 : name === 'hero' ? 2 : 1.5, bypassCSP: true })).newPage();
    await page.goto(`${app.url}/index.html`); // for the font
    await page.setContent(draw(), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await save(page, name, await page.locator(part).screenshot({ omitBackground: true }));
  }));
} finally {
  await chrome.close();
  await app.stop();
}

/** A picture that was taken before, as an address. @param {string} name */
function shot(name) { return `data:image/webp;base64,${readFileSync(`${OUT}${name}.webp`, 'base64')}`; }

/** Chrome also writes WebP, which is a quarter of the size. Not every chat program can read it. @param {Page} page @param {string} name @param {Buffer} png */
async function save(page, name, png) {
  const type = name === 'preview' || name === 'video-poster' ? 'jpeg' : 'webp';
  const address = await page.evaluate(async ([data, kind]) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), canvas = document.createElement('canvas');
    canvas.width = picture.width; canvas.height = picture.height;
    canvas.getContext('2d')?.drawImage(picture, 0, 0);
    return canvas.toDataURL(`image/${kind}`, 0.88);
  }, [png.toString('base64'), type]);
  writeFileSync(`${OUT}${name}.${type === 'jpeg' ? 'jpg' : type}`, Buffer.from(address.split(',')[1], 'base64'));
  console.log(name);
}
