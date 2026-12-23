// A course on its first day: set up, tee sheet, no internet, and a marshal on a phone.
// @ts-check
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { pointAlong, planAround } from '../../core/geo.js';
import { fileOf, readIndex, readSite } from '../../core/library.js';
import { NOON, openChrome, startApp, startServer } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof openChrome>>} */
let chrome;
before(async () => { [app, server, chrome] = await Promise.all([startApp(), startServer(), openChrome()]); });
after(async () => { await chrome?.close(); await Promise.all([app?.stop(), server?.stop()]); });

/** A person without any other website: maps and photos from outside must not be needed. @param {import('playwright-core').BrowserContextOptions} [options] */
async function person(options) {
  const context = await chrome.person({ timezoneId: NOON, ...options });
  await context.route(url => url.hostname !== 'localhost', route => route.abort());
  return context;
}
/** A place on a hole of a real course. @param {string} name @param {number} hole @param {number} part */
async function onHole(name, hole, part) {
  const json = async (/** @type {string} */ f) => JSON.parse(await readFile(new URL(`../../courses/${f}`, import.meta.url), 'utf8'));
  const entry = readIndex(await json('index.json')).find(e => e.name === name);
  assert.ok(entry);
  const line = /** @type {[number, number][]} */ (readSite(await json(fileOf(entry)), entry.id)[0].lines[hole]), plan = planAround(line[0]);
  const [longitude, latitude] = plan.lonLat(pointAlong(line.map(plan.xy), part).point);
  return { latitude, longitude, accuracy: 6 };
}
/** Everything but the requests that were refused on purpose, and the service that has no icon. */
const realErrors = () => chrome.errors.filter(e => !/^404 https:\/\/favicon\.vemetric\.com|ERR_FAILED|ERR_INTERNET_DISCONNECTED|Cross-Origin Request Blocked/.test(e));

/** From the name of a course to the tee sheet. @param {import('playwright-core').Page} page @param {string} name */
async function setUp(page, name) {
  await page.getByLabel('Search for a course by name or town').fill(name);
  await page.locator('.start-places button').first().click();
  await page.getByRole('heading', { name: 'Check the holes' }).waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Save and open the tee sheet' }).click();
  await page.getByRole('heading', { name: 'Tee sheet' }).waitFor();
}

/** A tee sheet around the present moment, as somebody would paste it. */
const sheet = () => {
  const clock = (/** @type {number} */ min) => new Date(Date.now() + min * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: NOON });
  return ['Time\t#\tGolfer\tCart\tPhone', ...['Adams', 'Baker', 'Clark', 'Davis', 'Evans'].map((name, k) => `${clock(-50 + k * 10)}\t4\t${name}\t${k + 1}\t555-0100`)].join('\n');
};

/** @param {import('playwright-core').Page} page */
async function importSheet(page) {
  await page.getByRole('button', { name: 'Import' }).first().click();
  await page.locator('dialog textarea').fill(sheet());
  await page.locator('dialog').getByText('Phone').waitFor(); // says what it leaves out
  await page.getByRole('button', { name: 'Add 5 groups' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
}

test('a course finds itself, imports its tee sheet, and is still there the next time', async () => {
  const page = await (await person()).newPage();
  await page.goto(`${app.url}/#/start`);
  await setUp(page, 'stanford');
  await importSheet(page);
  await page.goto(`${app.url}/#/live`);
  await page.locator('.pace tbody tr').first().waitFor();
  assert.equal(await page.locator('.pace tbody tr').count(), 5);
  await page.getByText('Stanford University Golf Course').first().waitFor();

  await page.reload();
  await page.locator('.pace tbody tr').first().waitFor();
  assert.match(await page.locator('.pace').innerText(), /Adams/);
  assert.doesNotMatch(await page.locator('body').innerText(), /555/);
  await page.locator('.mark').nth(4).waitFor(); // everybody is on the map
  assert.deepEqual(realErrors(), []);
});

test('the logo comes from the website of the course, and colors the sidebar', async () => {
  const context = await chrome.person();
  // A blue square with a white ring stands for the logo. No request leaves this computer.
  const logo = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#12457a"/><circle cx="100" cy="100" r="60" fill="none" stroke="#fff" stroke-width="16"/></svg>';
  const page = await context.newPage();
  const png = await page.evaluate(async svg => { const i = new Image(); i.src = `data:image/svg+xml,${encodeURIComponent(svg)}`; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 200; c.getContext('2d')?.drawImage(i, 0, 0); return c.toDataURL().split(',')[1]; }, logo);
  let slow = 0;
  /** @type {string[]} */
  const asked = [];
  await context.route(url => url.hostname !== 'localhost', route => {
    const url = new URL(route.request().url()), headers = { 'access-control-allow-origin': '*' };
    asked.push(url.hostname);
    if (url.hostname === 'r.jina.ai') return new Promise(r => { setTimeout(r, slow); }).then(() => route.fulfill({ headers, contentType: 'text/html', body: '<link rel="apple-touch-icon" href="/touch.png">' }));
    if (url.hostname === 'images.weserv.nl') return route.fulfill({ headers, contentType: 'image/png', body: Buffer.from(png, 'base64') });
    return url.hostname === 'favicon.vemetric.com' ? route.fulfill({ status: 404, headers, body: '{}' }) : route.abort();
  });
  await page.goto(`${app.url}/#/start`);
  await page.getByLabel('Search for a course by name or town').fill('torrey pines south');
  await page.locator('.start-places button').first().click();
  await page.getByRole('heading', { name: 'Check the holes' }).waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Found on torreypines.com.').waitFor();
  // What the manager chooses while the search runs again stays.
  slow = 1500;
  await page.getByRole('button', { name: 'Find the logo' }).click();
  await page.getByLabel('Color', { exact: true }).fill('#663399');
  await page.getByText('Found on torreypines.com.').waitFor();
  assert.equal(await page.getByLabel('Color', { exact: true }).inputValue(), '#663399');
  slow = 0;
  await page.locator('.brand-choice').first().click();
  assert.equal(await page.locator('.brand-choice[aria-pressed="true"]').count(), 1);
  assert.match(await page.getByLabel('Color', { exact: true }).inputValue(), /^#1[0-4]4[3-7]7[89abc]$/);
  await page.getByRole('button', { name: 'Save and open the tee sheet' }).click();
  await page.locator('.rail .course img').waitFor();
  assert.match(await page.locator('.rail .course img').getAttribute('src') ?? '', /^data:image\/(webp|png);base64,/);
  // It is stored with the course: nobody is asked again.
  const before = asked.length;
  await page.reload();
  await page.locator('.rail .course img').waitFor();
  assert.deepEqual([asked.length, new Set(asked).has('photon.komoot.io')], [before, false]);

  // Somebody who saves at once gets the logo as soon as it is there, and can take it back.
  slow = 2500;
  await page.goto(`${app.url}/#/start`);
  await setUp(page, 'torrey pines south');
  assert.equal(await page.locator('.rail .course img').count(), 0);
  await page.getByText('Your logo was found on torreypines.com.').waitFor();
  await page.locator('.rail .course img').waitFor();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator('.rail .course img').waitFor({ state: 'detached' });
});

test('the app opens and keeps working without any connection', async () => {
  const context = await chrome.person();
  const page = await context.newPage();
  await page.goto(`${server.url}/#/demo`);
  await page.getByText('Pace by hole').waitFor();
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated' && await caches.has('tee-sheepa-current'));
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Davis Corp is holding up play' }).waitFor();
  await page.goto(`${server.url}/#/sheet`);
  await page.getByText('Martinez').first().waitFor();
  assert.deepEqual(realErrors(), []);
});

test('a manager, a marshal on a phone, and a television share one server', async () => {
  const desk = await (await person()).newPage();
  await desk.goto(server.url);
  await desk.getByRole('heading', { name: 'Make this server yours' }).waitFor();
  await desk.getByLabel('Your name').fill('Alex');
  await desk.getByRole('button', { name: 'Become the manager' }).click();
  await desk.getByRole('button', { name: 'Continue' }).click();
  await setUp(desk, 'pebble beach');
  await importSheet(desk);

  await desk.goto(`${server.url}/#/settings/people`);
  /** @param {string} role @param {string} name */
  const linkFor = async (role, name) => {
    await desk.getByRole('button', { name: 'Add a person or a screen' }).click();
    const box = desk.locator('dialog');
    await box.getByLabel('Name').fill(name);
    await box.getByText(role, { exact: true }).first().click();
    await box.getByRole('button', { name: /^(Make|Create)/ }).click();
    const link = await box.locator('input[readonly]').inputValue();
    assert.match(link, /#k=/);
    await desk.keyboard.press('Escape');
    return link;
  };
  const marshalLink = await linkFor('Marshal', 'Sam');
  const tvLink = await linkFor('Display', 'Bar');

  const phone = await (await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await phone.goto(marshalLink);
  await phone.getByRole('heading', { name: 'I am at hole 1' }).waitFor();
  assert.doesNotMatch(phone.url(), /k=/, 'the key is out of the address bar');
  await phone.getByRole('button', { name: 'Somebody else is here' }).click();
  const evans = phone.locator('.passing li', { hasText: 'Evans' });
  await Promise.all([phone.waitForResponse(r => r.url().endsWith('/api/events')), evans.getByRole('button', { name: 'Green' }).click()]);
  await phone.getByText(/^Evans.* seen on 1$/).waitFor();

  await desk.goto(`${server.url}/#/live`);
  await desk.reload();
  await desk.locator('.pace tr', { hasText: 'Evans' }).click();
  await desk.locator('dialog').getByText('Seen on hole 1').waitFor();
  await desk.locator('dialog').getByText('Sam').first().waitFor();

  // A golfer stands on the first fairway and scans the poster.
  await desk.goto(`${server.url}/#/settings/phones`);
  await desk.getByRole('button', { name: 'Turn it on' }).click();
  const poster = await desk.getByLabel('Address of the page').inputValue();
  assert.match(poster, /\/round\.html#[\w-]{16}$/);
  const inHand = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['geolocation'], geolocation: await onHole('Pebble Beach Golf Course', 0, 0.4) };
  const golfer = await person(inHand);
  const own = await golfer.newPage();
  await own.goto(poster);
  await own.locator('.times button').last().click();
  assert.doesNotMatch(await own.locator('body').innerText(), /Evans|Adams/);
  await own.getByRole('button', { name: 'Share my position' }).click();
  await own.getByText('The pro shop sees your group on hole 1.').waitFor();
  const far = Number(await own.locator('.far b').innerText());
  assert.ok(far > 150 && far < 290, `${far} yards from the first fairway to the green`);
  await desk.goto(`${server.url}/#/live`);
  await desk.reload(); // sooner than the next question to the server
  await desk.locator('.phone-dot').waitFor();
  await desk.locator('.pace tr', { hasText: 'Evans' }).click();
  await desk.locator('dialog').getByText('1 connected').waitFor();
  // The page can be closed and opened again.
  await own.reload();
  await own.getByText('The pro shop sees your group on hole 1.').waitFor();
  // Another one of the group has a browser that keeps nothing.
  const strict = await person(inHand);
  await strict.addInitScript(() => { Object.defineProperty(globalThis, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  const second = await strict.newPage();
  await second.goto(poster);
  await second.locator('.times button').last().click();
  await second.getByRole('button', { name: 'Share my position' }).click();
  await second.getByText('The pro shop sees your group on hole 1.').waitFor();
  // Golfers decide when it ends, also without a signal. Then the page says the truth and does it later.
  // The first request after the signal is back often fails, and must not cost the golfer a long wait.
  for (const [context, page] of /** @type {const} */ ([[golfer, own], [strict, second]])) {
    let fails = 0;
    await page.route('**/api/round', route => (route.request().method() === 'DELETE' && fails-- > 0 ? route.abort() : route.fallback()));
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Stop sharing' }).click();
    await page.getByText('Nothing more is sent. Your last position is deleted as soon as there is a signal').waitFor();
    fails = 1;
    await context.setOffline(false);
    await page.getByText('Your position is deleted.').waitFor();
  }
  await desk.reload();
  await desk.locator('.pace tr', { hasText: 'Evans' }).click();
  await desk.locator('dialog').getByText('None connected').waitFor();

  const tv = await (await person()).newPage();
  await tv.goto(tvLink);
  await tv.locator('.tv').getByText('Next on the tee').waitFor();
  assert.doesNotMatch(await tv.locator('body').innerText(), /Evans|Adams/);
  assert.deepEqual(realErrors(), []);
});
