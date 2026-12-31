// The demo, the way a visitor meets it.
// @ts-check
import assert from 'node:assert/strict';
import { after, afterEach, before, test } from 'node:test';
import { openChrome, startApp } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
/** @type {Awaited<ReturnType<typeof openChrome>>} */
let chrome;
before(async () => { [app, chrome] = await Promise.all([startApp(), openChrome()]); });
after(async () => { await chrome?.close(); await app?.stop(); });
afterEach(() => assert.deepEqual(chrome.strangers.splice(0), [], 'nobody expected these requests'));

test('the board says who holds everybody up, and a visit clears the line', async () => {
  const page = await (await chrome.person()).newPage();
  await page.clock.install();
  await page.goto(app.url);
  const call = page.locator('.calls .call').first();
  await call.getByText('Davis Corp is out of position').waitFor();
  await page.getByRole('button', { name: 'Dispatch marshal' }).click();
  await call.getByText('Marshal dispatched').waitFor();

  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Dispatch marshal' }).waitFor();

  await call.getByRole('button', { name: 'Contact outcome' }).click();
  await page.getByRole('menuitem', { name: 'Pace warning given' }).click();
  await call.getByText('Two holes to regain position').waitFor();
  await page.getByRole('button', { name: '90x' }).click();
  await page.clock.runFor(20_000); // half an hour on the course
  await call.getByText(/Recovered \d+ min/).waitFor();
  await page.clock.runFor(40_000);
  await page.getByText('No action needed').waitFor();
  assert.deepEqual(chrome.errors, []);
});

test('a radio call is understood and written down', async () => {
  const page = await (await chrome.person()).newPage();
  await page.goto(app.url);
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.keyboard.press('/');
  await page.keyboard.type('14 on 10 tee');
  await page.getByText('is on hole 10, tee').waitFor();
  await page.keyboard.press('Enter');
  await page.getByText('Davis Corp seen on 10').waitFor();
  assert.equal(await page.locator('.pace tr.slow .here').count(), 1);
  assert.deepEqual(chrome.errors, []);
});

test('every screen opens on a computer and on a phone, in both themes', async () => {
  for (const [viewport, theme] of /** @type {const} */ ([[{ width: 1440, height: 900 }, 'light'], [{ width: 390, height: 844 }, 'dark']])) {
    const page = await (await chrome.person({ viewport, colorScheme: theme })).newPage();
    for (const [screen, words] of [['live', 'Pace by hole'], ['map', 'On the course'], ['marshal', 'I am at hole'], ['sheet', 'Import'], ['checkin', 'Check in here'], ['reports', 'Recommendations'], ['players', 'Slow play per round'], ['settings', 'Course name'], ['tv', 'Next on the tee'], ['tv/staff', 'Davis Corp'], ['start', 'Find your course']]) {
      await page.goto(`${app.url}/#/${screen}`);
      await page.getByText(words).filter({ visible: true }).first().waitFor();
      assert.equal(await page.locator('.opening').count(), 0, `${screen}: nothing is left of what stood there before`);
      const wider = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wider <= 0, `${screen} is ${wider} px wider than the window at ${viewport.width} px`);
    }
  }
  assert.deepEqual(chrome.errors, []);
});

test('guests see no names on the television', async () => {
  const page = await (await chrome.person()).newPage();
  await page.goto(`${app.url}/#/tv`);
  await page.getByText('Next on the tee').waitFor();
  const text = await page.locator('body').innerText();
  assert.doesNotMatch(text, /Davis|Johnson|Martinez/);
  assert.doesNotMatch(text, /Holding others up|Behind/);
});

test('the board for the staff fills a television of any size, with whole rows', async () => {
  for (const [width, height, least] of [[1280, 720, 4], [1920, 1080, 7], [3840, 2160, 7]]) {
    const page = await (await chrome.person({ viewport: { width, height } })).newPage();
    await page.goto(`${app.url}/#/tv/staff`);
    await page.locator('.tv-table > p').waitFor();
    const { rows, below } = await page.evaluate(() => {
      const box = /** @type {Element} */ (document.querySelector('.tv-table')), last = /** @type {Element} */ (box.lastElementChild);
      return { rows: box.querySelectorAll('tbody tr').length, below: box.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom };
    });
    assert.ok(rows >= least && below >= 0, `${width} px: ${rows} rows, ${below} px below them`);
  }
});

test('on a phone no message covers the button that stops play', async () => {
  const page = await (await chrome.person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto(`${app.url}/#/marshal`);
  await page.getByRole('button', { name: 'Next hole' }).click();
  await page.locator('.passing .spots button').first().click();
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Suspend play' }).evaluate(b => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
});

test('a phone shows one group to visit, and its button stays where it is', async () => {
  const page = await (await chrome.person({ viewport: { width: 466, height: 678 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto(app.url);
  const top = page.locator('.calls .hero'), main = top.locator('.btn.main');
  await top.getByText('Davis Corp is out of position').waitFor();
  await page.getByRole('button', { name: 'Pause' }).click();
  assert.equal(await page.locator('.btn.main:visible').filter({ hasNotText: 'Set up' }).count(), 1);
  const before = await main.boundingBox(), menu = await page.locator('.rail').boundingBox();
  assert.ok(before && menu && before.y + before.height < menu.y, 'above the menu, without scrolling');
  await main.click();
  await top.getByText('Marshal dispatched').waitFor();
  assert.equal(await main.getAttribute('title'), 'Contact outcome');
  assert.deepEqual(await main.boundingBox(), before);

  // Two at once: the one that is dealt with stays on top until somebody chooses the other one.
  await page.goto(`${app.url}/#/marshal`);
  await page.getByRole('button', { name: 'Next hole' }).click();
  await page.locator('.passing li', { hasText: 'Castillo' }).getByRole('button', { name: 'Tee', exact: true }).click();
  await top.getByRole('button', { name: 'Castillo' }).waitFor();
  await page.locator('.hero-others').getByText('Davis Corp is out of position').click();
  await top.getByRole('button', { name: 'Davis Corp' }).waitFor();
  assert.deepEqual(chrome.errors, []);
});

test('on a phone the list lies over the map, follows a finger, and opens a group half way', async () => {
  const page = await (await chrome.person({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  await page.goto(`${app.url}/#/map`);
  await page.locator('.map-sheet.ready').waitFor();
  const top = () => page.locator('.map-sheet').evaluate(e => new DOMMatrix(getComputedStyle(e).transform).m42);
  /** Waits until the sheet has begun to move, when `moved` tells how to see that, and then until it rests. A slow browser needs much longer than the movement should take. */
  const still = async (/** @type {(at: number) => boolean} */ moved = () => true) => {
    for (let i = 0, rests = 0, before = NaN; i < 100 && rests < 3; i++) {
      const at = await top();
      rests = moved(at) && at === before ? rests + 1 : 0;
      before = at;
      await page.waitForTimeout(100);
    }
  };
  await still();
  const low = await top();
  await page.locator('[data-group]').first().click();
  await page.locator('.beside').getByRole('button', { name: 'Dispatch marshal' }).waitFor();
  await still(at => at < low);
  assert.ok(await top() < low, 'it has come up');
  assert.ok(await page.locator('.mark.picked').evaluate(m => m.getBoundingClientRect().bottom < /** @type {Element} */ (document.querySelector('.map-sheet')).getBoundingClientRect().top), 'the group can still be seen on the map');
  await page.mouse.move(60, await page.locator('.map-sheet').evaluate(e => e.getBoundingClientRect().top + 8));
  await page.mouse.down();
  await page.mouse.move(60, 780, { steps: 6 });
  await page.mouse.up();
  await still(at => at === low);
  assert.equal(await top(), low);
  assert.deepEqual(chrome.errors, []);
});

test('everything about sharing can be read before the golfer agrees', async () => {
  const page = await (await chrome.person({ viewport: { width: 375, height: 667 } })).newPage();
  await page.goto(`${app.url}/round.html#demo`);
  const button = page.getByRole('button', { name: 'Check in and share my location' }), box = await button.boundingBox();
  assert.ok(box && box.y + box.height <= 667, 'the button is in the first look');
  for (const line of ['The golf shop sees your position while this page is open.', 'Your name and position are deleted afterward', 'To decline, close this page.']) assert.ok(await page.getByText(line).first().isVisible(), line);
  await page.getByText('What is shared').click();
  for (const line of ['Away from the course, your position stays on this phone.', 'You can stop it at any time.', 'progress on each hole']) assert.ok(await page.getByText(line).isVisible(), line);
  assert.deepEqual(chrome.errors, []);
});

test('a golfer sees the distance to the green, and can stop', async () => {
  const page = await (await chrome.person({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto(`${app.url}/round.html#demo`);
  await page.getByLabel('Your name').fill('Ana Lopez');
  await page.getByRole('button', { name: 'Check in and share my location' }).click();
  await page.getByText('You are checked in. Your check-in number is').waitFor();
  await page.getByText('yards to center of green').waitFor();
  await page.getByText('Your check-in number is').waitFor({ state: 'detached', timeout: 20_000 }); // the made-up pro shop has typed the name
  await page.getByText('Check-in complete, Ana Lopez.').waitFor();
  assert.ok(Number(await page.locator('.far b').innerText()) > 20);
  await page.getByRole('button', { name: 'Next hole' }).click();
  await page.getByRole('heading', { name: 'Hole 2' }).waitFor();
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await page.getByRole('button', { name: 'Stop sharing now' }).click();
  await page.getByText('Your position has been deleted.').waitFor();
  assert.deepEqual(chrome.errors, []);
});

test('a golfer checks in, a card comes up at the desk, and the name finds its group', async () => {
  const page = await (await chrome.person()).newPage();
  await page.clock.install();
  await page.goto(app.url);
  await page.locator('.calls .call').first().waitFor();
  assert.equal(await page.locator('.desk-card').count(), 0, 'first there is time to look around');
  await page.clock.runFor(41_000);
  const card = page.locator('.desk-card');
  await card.getByText('Elena Martinez has checked in').waitFor();
  assert.match(await card.locator('.who-pick.on').innerText(), /Martinez/, 'the booking with that name is chosen already');
  await card.getByLabel('Golfer name').press('Enter');
  await page.getByText('Elena Martinez checked in for 10:20 AM').waitFor();
  await card.waitFor({ state: 'detached' });
  // An open group covers the card, and says so.
  await page.locator('.pace tbody tr').first().click();
  await page.clock.runFor(45_000);
  await page.locator('dialog .dialog-news', { hasText: 'Farah Iqbal has checked in' }).click();
  await card.getByText('Farah Iqbal has checked in').waitFor();
  await card.getByRole('button', { name: 'Later' }).click();
  await page.goto(`${app.url}/#/checkin`);
  await page.locator('.checkin-table tr', { hasText: 'Elena Martinez' }).waitFor();
  await page.locator('.checkin-waiting li', { hasText: '72' }).waitFor();
  assert.deepEqual(chrome.errors, []);
});

test('no number of a hole is hidden by a group', async () => {
  for (const [screen, width, height, most] of /** @type {const} */ ([['live', 1440, 900, 0], ['live', 1280, 720, 0], ['map', 1440, 900, 0], ['map', 1280, 720, 0], ['live', 390, 844, 0.15], ['map', 390, 844, 0.15]])) {
    const page = await (await chrome.person({ viewport: { width, height } })).newPage();
    await page.goto(`${app.url}/#/${screen}`);
    await page.locator('.mark').nth(10).waitFor();
    await page.getByRole('button', { name: 'Pause' }).click();
    const hidden = await page.evaluate(() => {
      const box = (/** @type {Element} */ e) => e.getBoundingClientRect(), groups = [...document.querySelectorAll('.mark > circle:not(.ring)')].map(box);
      return [...document.querySelectorAll('.hole')].flatMap(h => {
        const a = box(/** @type {Element} */ (h.querySelector('rect')));
        const share = groups.reduce((s, b) => s + Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)), 0) / (a.width * a.height);
        return share > 0.01 ? [{ hole: h.textContent, share }] : [];
      });
    });
    assert.ok(hidden.every(x => x.share <= most), `${screen} at ${width}: ${JSON.stringify(hidden)}`);
    await page.context().close();
  }
});

test('the page for course operators loads all its pictures, on a desk and on a phone', async () => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await (await chrome.person({ viewport })).newPage();
    await page.goto(`${app.url}/pilot.html`);
    const broken = await page.evaluate(async () => {
      const all = [...document.images];
      await Promise.all(all.map(i => { i.loading = 'eager'; return i.decode().catch(() => {}); }));
      return all.filter(i => !i.naturalWidth || Math.abs(i.naturalWidth / i.naturalHeight - Number(i.getAttribute('width')) / Number(i.getAttribute('height'))) > 0.02).map(i => i.src);
    });
    assert.deepEqual(broken, [], 'loaded, and with the size that the page says');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing sticks out');
    assert.equal((await page.request.head(/** @type {string} */ (await page.locator('video source').evaluate(s => /** @type {HTMLSourceElement} */ (s).src)))).status(), 200);
  }
  assert.deepEqual(chrome.errors, []);
});
