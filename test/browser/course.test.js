// A course on its first day: set up, tee sheet, no internet, and a marshal on a phone.
// @ts-check
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, afterEach, before, test } from 'node:test';
import { pointAlong, planAround } from '../../core/geo.js';
import { fileOf, readIndex, readSite } from '../../core/library.js';
import { NOON, openChrome, startApp, startServer, startShared } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
/** @type {Awaited<ReturnType<typeof startServer>>} */
let server;
/** @type {Awaited<ReturnType<typeof openChrome>>} */
let chrome;
before(async () => { [app, server, chrome] = await Promise.all([startApp(), startServer(), openChrome()]); });
after(async () => { await chrome?.close(); await Promise.all([app?.stop(), server?.stop()]); });
afterEach(() => assert.deepEqual(chrome.strangers.splice(0), [], 'nobody expected these requests'));

/** A person at a course where it is about noon. @param {import('playwright-core').BrowserContextOptions} [options] */
const person = options => chrome.person({ timezoneId: NOON, ...options });
/** A place on a hole of a real course. @param {string} name @param {number} hole @param {number} part */
async function onHole(name, hole, part) {
  const json = async (/** @type {string} */ f) => JSON.parse(await readFile(new URL(`../../courses/${f}`, import.meta.url), 'utf8'));
  const entry = readIndex(await json('index.json')).find(e => e.name === name);
  assert.ok(entry);
  const line = /** @type {[number, number][]} */ (readSite(await json(fileOf(entry)), entry.id)[0].lines[hole]), plan = planAround(line[0]);
  const [longitude, latitude] = plan.lonLat(pointAlong(line.map(plan.xy), part).point);
  return { latitude, longitude, accuracy: 6 };
}
/** Everything but the requests that were refused on purpose. */
const realErrors = () => chrome.errors.filter(e => !/ERR_FAILED|ERR_INTERNET_DISCONNECTED|Cross-Origin Request Blocked|^Fetch API cannot load https:/.test(e));

/** From the name of a course to the tee sheet. @param {import('playwright-core').Page} page @param {string} name */
async function setUp(page, name) {
  await page.getByLabel('Search for a course by name or town').fill(name);
  await page.locator('.start-places button').first().click();
  await page.getByRole('heading', { name: 'Confirm scorecard' }).waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Save and continue' }).click();
  await page.getByText('is ready.').waitFor();
}

/** A tee sheet around the present moment, as somebody would paste it. */
const sheet = () => {
  const clock = (/** @type {number} */ min) => new Date(Date.now() + min * 60000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: NOON });
  return ['Time\t#\tGolfer\tCart\tPhone', ...['Adams', 'Baker', 'Clark', 'Davis', 'Evans'].map((name, k) => `${clock(-50 + k * 10)}\t4\t${name}\t${k + 1}\t555-0100`)].join('\n');
};

/** @param {import('playwright-core').Page} page */
async function importSheet(page) {
  await page.getByRole('link', { name: 'Tee sheet' }).first().click();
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
  const context = await chrome.person({ serviceWorkers: 'block' }); // Safari hides from the test what goes through one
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
    return url.hostname === 'favicon.vemetric.com' ? route.fulfill({ status: 404, headers, body: '{}' }) : route.fallback();
  });
  await page.goto(`${app.url}/#/start`);
  await page.getByLabel('Search for a course by name or town').fill('torrey pines south');
  await page.locator('.start-places button').first().click();
  await page.getByRole('heading', { name: 'Confirm scorecard' }).waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Found on torreypines.com.').waitFor();
  // What the manager chooses while the search runs again stays.
  slow = 1500;
  await page.getByRole('button', { name: 'Find logo' }).click();
  await page.getByLabel('Color', { exact: true }).fill('#663399');
  await page.getByText('Found on torreypines.com.').waitFor();
  assert.equal(await page.getByLabel('Color', { exact: true }).inputValue(), '#663399');
  slow = 0;
  await page.locator('.brand-choice').first().click();
  assert.equal(await page.locator('.brand-choice[aria-pressed="true"]').count(), 1);
  assert.match(await page.getByLabel('Color', { exact: true }).inputValue(), /^#1[0-4]4[3-7]7[89abc]$/);
  await page.getByRole('button', { name: 'Save and continue' }).click();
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

test('a logo service that fails stops nobody, and is left alone for a while', async () => {
  const headers = { 'access-control-allow-origin': '*' };
  /** @typedef {import('playwright-core').Route} Route */
  const ways = /** @type {[string, (route: Route) => unknown, boolean][]} */ ([
    ...[401, 429, 500].map(status => [`${status}`, (/** @type {Route} */ route) => route.fulfill({ status, headers, body: 'no' }), true]),
    ['no answer', () => {}, true],
    ['blocked', (/** @type {Route} */ route) => route.abort('blockedbyclient'), true],
    ['nonsense', (/** @type {Route} */ route) => route.fulfill({ headers, contentType: 'text/html', body: '\u0000}{ <<< 42' }), false],
  ]);
  for (const [way, answer, fails] of ways) {
    const context = await chrome.person({ serviceWorkers: 'block' }), page = await context.newPage();
    /** @type {string[]} */
    const asked = [];
    await context.route(/^https:\/\/(r\.jina\.ai|favicon\.vemetric\.com|images\.weserv\.nl)\//, route => { asked.push(new URL(route.request().url()).hostname); return answer(route); });
    await page.goto(`${app.url}/#/start`);
    await page.getByLabel('Search for a course by name or town').fill('torrey pines south');
    await page.locator('.start-places button').first().click();
    await page.getByRole('heading', { name: 'Confirm scorecard' }).waitFor();
    await page.getByRole('button', { name: 'Continue' }).click();
    // The search that nobody asked for says nothing about its trouble.
    await page.getByText(fails ? 'We read the logo and color from your website.' : 'No logo found.').waitFor({ timeout: 20_000 });
    assert.equal((await page.locator('.start-main .error, [role=alert]').allInnerTexts()).join('').trim(), '', way);
    const before = asked.length;
    await page.getByRole('button', { name: 'Find logo' }).click();
    await page.getByText(fails ? 'The logo search is not available right now.' : 'No logo found.').waitFor();
    if (fails) assert.equal(asked.length, before, `${way}: nobody is asked again`);
    assert.equal(asked.filter(h => h === 'favicon.vemetric.com').length, 1, way);
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByText('is ready.').waitFor();
    assert.deepEqual(realErrors(), [], way);
    await context.close();
  }
});

test('the app opens and keeps working without any connection', async () => {
  const context = await chrome.person();
  const page = await context.newPage();
  await page.goto(`${server.url}/#/demo`);
  await page.getByText('Pace by hole').waitFor();
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated' && await caches.has('tee-sheepa-current'));
  await context.setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: 'Davis Corp is out of position' }).waitFor();
  await page.goto(`${server.url}/#/sheet`);
  await page.getByText('Martinez').first().waitFor();
  assert.deepEqual(realErrors(), []);
});

test('a manager, a marshal on a phone, and a television share one server', async () => {
  const desk = await (await person()).newPage();
  await desk.goto(server.url);
  await desk.getByRole('heading', { name: 'Claim this server' }).waitFor();
  await desk.getByLabel('Your name').fill('Alex');
  await desk.getByRole('button', { name: 'Become the manager' }).click();
  await desk.getByRole('button', { name: 'Continue' }).click();
  await setUp(desk, 'pebble beach');
  await importSheet(desk);

  await desk.goto(`${server.url}/#/settings/people`);
  /** @param {string} role @param {string} name */
  const linkFor = async (role, name) => {
    await desk.getByRole('button', { name: 'Add user or device' }).click();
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
  const tvLink = await linkFor('Display only', 'Bar');

  const phone = await (await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await phone.goto(marshalLink);
  await phone.getByRole('heading', { name: 'I am at hole 1' }).waitFor();
  assert.doesNotMatch(phone.url(), /k=/, 'the key is out of the address bar');
  await phone.getByRole('button', { name: 'Record another group here' }).click();
  const evans = phone.locator('.passing li', { hasText: 'Evans' });
  await Promise.all([phone.waitForResponse(r => r.url().endsWith('/api/events')), evans.getByRole('button', { name: 'Green' }).click()]);
  await phone.getByText(/^Evans.* seen on 1$/).waitFor();

  await desk.goto(`${server.url}/#/live`);
  await desk.reload();
  await desk.locator('.pace tr', { hasText: 'Evans' }).click();
  await desk.locator('dialog').getByText('Seen on hole 1').waitFor();
  await desk.locator('dialog').getByText('Sam').first().waitFor();

  // A golfer scans the code on the counter. A card comes up at the desk, without a new question to the server.
  await desk.goto(`${server.url}/#/checkin`);
  await desk.getByRole('button', { name: 'Turn on' }).click();
  const poster = await desk.getByLabel('Check-in page address').inputValue();
  assert.match(poster, /\/round\.html#[\w-]{16}$/);
  // Whoever plans tomorrow at the counter hears of it too.
  await desk.goto(`${server.url}/#/sheet`);
  await desk.getByRole('button', { name: 'Next day' }).click();
  const inHand = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['geolocation'], geolocation: await onHole('Pebble Beach Golf Course', 0, 0.4) };
  const golfer = await person(inHand);
  // A browser without a real screen refuses to keep it on.
  await golfer.addInitScript(() => { Object.defineProperty(navigator, 'wakeLock', { value: { request: async () => ({ release: async () => {} }) } }); });
  const own = await golfer.newPage();
  await own.goto(poster);
  await own.getByLabel('Your name').fill('Rosa');
  assert.doesNotMatch(await own.locator('body').innerText(), /Evans|Adams/);
  await own.getByRole('button', { name: 'Check in and share my location' }).click();
  await own.getByText('The golf shop can see your position on the course.').waitFor();
  await own.getByLabel('Keep screen on').check();
  const number = await own.locator('.number b').innerText(), card = desk.locator('.desk-card');
  await card.getByText('Rosa has checked in').waitFor();
  await card.getByRole('button', { name: 'Back to today' }).click();
  await desk.goto(`${server.url}/#/live`);
  assert.equal(await card.locator('.phone-number').innerText(), number, 'the same number on both screens');
  await card.getByLabel('Golfer name').fill('Rosa Evans');
  assert.match(await card.locator('.who-pick.on').innerText(), /Evans/, 'the name finds the booking');
  await card.getByRole('button', { name: 'Check in' }).click();
  await desk.getByText('Rosa Evans checked in for').waitFor();
  await own.getByText('The golf shop can see your group on hole 1.').waitFor();
  await own.getByText('Check-in complete, Rosa Evans.').waitFor();
  assert.equal(await own.getByLabel('Keep screen on').isChecked(), true, 'the pro shop typing a name does not switch the screen off');
  const far = Number(await own.locator('.far b').innerText());
  assert.ok(far > 150 && far < 290, `${far} yards from the first fairway to the green`);
  await desk.reload(); // sooner than the next question to the server
  await desk.locator('.phone-dot', { hasText: 'Rosa Evans' }).waitFor();
  await desk.locator('.pace tr', { hasText: 'Evans' }).click();
  await desk.locator('dialog .phones-list').getByText('Rosa Evans').waitFor();
  // The page can be closed and opened again.
  await own.reload();
  await own.getByText('The golf shop can see your group on hole 1.').waitFor();
  // Another one of the group has a browser that keeps nothing, and gets the code of the group.
  await desk.locator('dialog').getByRole('button', { name: 'Group check-in code' }).click();
  await desk.locator('dialog .phones-code').waitFor({ timeout: 1500 }).catch(() => {}); // on localhost there is only the reason why not
  const strict = await person(inHand);
  await strict.addInitScript(() => { Object.defineProperty(globalThis, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
  const second = await strict.newPage();
  await second.goto(poster);
  await second.getByRole('button', { name: 'Check in and share my location' }).click();
  await second.getByText('The golf shop can see your position on the course.').waitFor();
  await desk.keyboard.press('Escape');
  await desk.goto(`${server.url}/#/checkin`);
  await desk.locator('.checkin-waiting').getByRole('button', { name: 'Check in' }).click();
  await desk.getByText('Select a group or create a new one.').waitFor(); // nobody is put with strangers by pressing Enter
  await desk.locator('.checkin-waiting .who-pick', { hasText: 'Evans' }).click();
  await desk.locator('.checkin-waiting').getByRole('button', { name: 'Check in' }).click();
  await second.getByText('The golf shop can see your group on hole 1.').waitFor();
  // Golfers decide when it ends, also without a signal. Then the page says the truth and does it later.
  // The first request after the signal is back often fails, and must not cost the golfer a long wait.
  for (const [context, page] of /** @type {const} */ ([[golfer, own], [strict, second]])) {
    let fails = 0;
    await page.route('**/api/round', route => (route.request().method() === 'DELETE' && fails-- > 0 ? route.abort() : route.fallback()));
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Stop sharing' }).click();
    await page.getByRole('button', { name: 'Stop sharing now' }).click();
    await page.getByText('Sharing is off. Your last position will be deleted when service returns').waitFor();
    fails = 1;
    await context.setOffline(false);
    await page.getByText('Your position has been deleted.').waitFor();
  }
  await desk.reload();
  await desk.getByText('No phone check-ins today.').waitFor();

  const tv = await (await person()).newPage();
  await tv.goto(tvLink);
  await tv.locator('.tv').getByText('Next on the tee').waitFor();
  assert.doesNotMatch(await tv.locator('body').innerText(), /Evans|Adams/);
  assert.deepEqual(realErrors(), []);
});

test('without a server of its own, a course goes online with one press, and needs no tee sheet', async () => {
  const site = await startShared();
  try {
    const desk = await (await person()).newPage();
    await desk.goto(`${site.url}/#/start`);
    assert.equal(await desk.getByText('already has a manager').count(), 0, 'everybody is welcome here');
    const second = await desk.context().newPage();
    await setUp(desk, 'pebble beach');
    await second.goto(`${site.url}/#/live`);
    await desk.getByRole('button', { name: 'Go online and create the check-in code' }).click();
    const way = await desk.getByLabel('Your link').inputValue(), poster = await desk.getByLabel('Check-in page address').inputValue();
    assert.match(way, /\/#k=[a-z0-9]{10}\/[\w-]{27,}$/);
    assert.match(poster, /\/round\.html#[a-z0-9]{10}\/[\w-]{16}$/);
    await desk.getByRole('button', { name: 'I have saved it' }).click();

    // Another window of the same browser comes along, and does not make a second course.
    await second.goto(`${site.url}/#/checkin`);
    await second.getByText('Counter code').waitFor();
    assert.equal(await second.getByLabel('Check-in page address').inputValue(), poster);

    // Two friends without a booking. The first one makes the group, the second one joins it.
    const golfer = async (/** @type {string} */ name) => {
      const page = await (await person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['geolocation'], geolocation: await onHole('Pebble Beach Golf Course', 0, 0.05) })).newPage();
      await page.goto(poster);
      if (name) await page.getByLabel('Your name').fill(name);
      await page.getByRole('button', { name: 'Check in and share my location' }).click();
      await page.getByText('Your check-in number is').waitFor();
      return page;
    };
    const waiting = desk.locator('.checkin-waiting li');
    const first = await golfer('Ana Lopez');
    await waiting.getByText('New group').waitFor();
    assert.equal(await waiting.locator('.who-pick').count(), 1, 'there is nothing else to choose');
    await waiting.getByRole('button', { name: 'Check in' }).click();
    await first.getByText('Your check-in number is').waitFor({ state: 'detached' });
    const nameless = await golfer('');
    await waiting.getByLabel('Golfer name').fill('Ben Ito');
    assert.equal(await waiting.locator('.who-pick.on').count(), 0, 'nothing says that they play together');
    await waiting.locator('.who-pick', { hasText: 'Ana Lopez' }).click();
    await waiting.getByRole('button', { name: 'Check in' }).click();
    await desk.locator('.checkin-table tr', { hasText: 'Ben Ito' }).waitFor();
    await nameless.getByText('Check-in complete, Ben Ito.').waitFor();
    // The names are with the phones only, and nowhere in the tee sheet.
    const [, id, key] = /#k=([a-z0-9]{10})\/(.+)$/.exec(way) ?? [];
    const backup = await (await fetch(`${site.url}/c/${id}/api/backup`, { headers: { authorization: `Bearer ${key}` } })).text();
    assert.match(backup, /group\.add/);
    assert.doesNotMatch(backup, /Ana|Lopez|Ben|Ito/);
    // Before they tee off, everybody who has checked in is on the map already.
    await desk.goto(`${site.url}/#/map`);
    await desk.locator('.phone-dot.loose').nth(1).waitFor();

    // The link opens the same course on another computer, and the course can be taken off the server.
    const home = await (await person()).newPage();
    await home.goto(way);
    await home.getByText('Pebble Beach Golf Course').first().waitFor();
    assert.doesNotMatch(home.url(), /k=/);
    await desk.goto(`${site.url}/#/settings/backup`);
    await desk.getByRole('button', { name: 'Delete all data' }).click();
    await desk.locator('dialog').getByRole('button', { name: 'Delete all data' }).click();
    await desk.getByText('All data on the server deleted').waitFor();
    assert.equal((await fetch(`${site.url}/c/${id}/api/hello`)).status, 404);
  } finally { await site.stop(); }
});
