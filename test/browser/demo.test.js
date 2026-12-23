// The demo, the way a visitor meets it.
// @ts-check
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { openChrome, startApp } from './helpers.js';

/** @type {Awaited<ReturnType<typeof startApp>>} */
let app;
/** @type {Awaited<ReturnType<typeof openChrome>>} */
let chrome;
before(async () => { [app, chrome] = await Promise.all([startApp(), openChrome()]); });
after(async () => { await chrome?.close(); await app?.stop(); });

test('the board says who holds everybody up, and a visit clears the line', async () => {
  const page = await (await chrome.person()).newPage();
  await page.clock.install();
  await page.goto(app.url);
  const call = page.locator('.calls .call').first();
  await call.getByText('Davis Corp is holding up play').waitFor();
  await page.getByRole('button', { name: 'Send a marshal' }).click();
  await call.getByText('Somebody is on the way').waitFor();

  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Send a marshal' }).waitFor();

  await call.getByRole('button', { name: 'Visited: what happened?' }).click();
  await page.getByRole('menuitem', { name: 'Asked them to catch up' }).click();
  await call.getByText('They have two holes to catch up').waitFor();
  await page.getByRole('button', { name: '90x' }).click();
  await page.clock.runFor(20_000); // half an hour on the course
  await call.getByText(/They have won back \d+ min/).waitFor();
  await page.clock.runFor(40_000);
  await page.getByText('Nobody needs a visit').waitFor();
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
    for (const [screen, words] of [['live', 'Pace by hole'], ['map', 'On the course'], ['marshal', 'I am at hole'], ['sheet', 'Import'], ['trackers', 'Clip 05'], ['reports', 'What to change'], ['players', 'Slow play per round'], ['settings', 'Name of the course'], ['tv', 'Next on the tee'], ['tv/staff', 'Davis Corp'], ['start', 'Find your course']]) {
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
  await page.getByRole('button', { name: 'The hole after' }).click();
  await page.locator('.passing .spots button').first().click();
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  assert.ok(await page.getByRole('button', { name: 'Stop play' }).evaluate(b => { const r = b.getBoundingClientRect(); return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }));
});

test('a golfer sees the distance to the green, and can stop', async () => {
  const page = await (await chrome.person({ viewport: { width: 390, height: 844 } })).newPage();
  await page.goto(`${app.url}/round.html#demo`);
  await page.locator('.times button').first().click();
  await page.getByRole('button', { name: 'Share my position' }).click();
  await page.getByText('yards to the middle of the green').waitFor();
  assert.ok(Number(await page.locator('.far b').innerText()) > 20);
  await page.getByRole('button', { name: 'The hole after' }).click();
  await page.getByRole('heading', { name: 'Hole 2' }).waitFor();
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await page.getByText('Your position is deleted.').waitFor();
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
