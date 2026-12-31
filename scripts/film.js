// Films the demo for docs/video: the real screens in frames on a stage, with captions and a camera.
//   FFMPEG=path/to/ffmpeg node scripts/film.js
// Chrome sends a picture whenever something changes. ffmpeg puts them together at 30 pictures a second.
// @ts-check
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE, asSite, openChrome, startApp } from '../test/browser/helpers.js';

const OUT = fileURLToPath(new URL('../docs/', import.meta.url)), FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
const folder = mkdtempSync(join(tmpdir(), 'tee-sheepa-film-'));
const wait = (/** @type {number} */ s) => new Promise(r => setTimeout(r, s * 1000));

const STAGE = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: "Source Sans 3"; src: url("assets/fonts/source-sans-3.woff2") format("woff2"); font-weight: 200 900; }
* { box-sizing: border-box; margin: 0; } body { width: 1920px; height: 1080px; overflow: hidden; background: #14322a; font-family: "Source Sans 3"; color: #fff; }
.scene { position: absolute; inset: 0 0 140px; overflow: hidden; opacity: 0; transition: opacity .45s; background: #1b4a3b; } .scene.on { opacity: 1; z-index: 1; } .scene.full { inset: 0; }
.world { position: absolute; inset: 0; transform-origin: 0 0; transition: transform 1.5s cubic-bezier(.45, 0, .15, 1); }
iframe { position: absolute; border: 0; transform-origin: 0 0; background: #f3f5f4; }
.desk iframe { width: 1440px; height: 705px; transform: scale(1.33334); }
.device { position: absolute; width: 428px; height: 872px; top: 34px; border-radius: 58px; background: #10201a; box-shadow: 0 30px 80px rgb(4 20 14 / .55), inset 0 0 0 2px #44574f; padding: 14px; overflow: hidden; transition: translate .9s cubic-bezier(.22, 1, .36, 1); }
.device > div { width: 400px; height: 844px; border-radius: 45px; overflow: hidden; background: linear-gradient(#451715 50%, #fff 50%); position: relative; } .device iframe { top: 30px; width: 390px; height: 776px; transform: scale(1.0257); }
.side { position: absolute; inset: 0 auto 0 0; width: 600px; background: #1b4a3b; } .out { translate: 700px 0; }
.photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; } .on .photo { animation: near 14s linear both; } @keyframes near { to { scale: 1.06; } }
.shade { position: absolute; inset: 0; background: linear-gradient(90deg, rgb(8 28 21 / .84), rgb(8 28 21 / .5) 50%, transparent 85%); }
.words { position: absolute; left: 120px; top: 50%; translate: 0 -50%; width: 1250px; } .words h1 { font-size: 104px; line-height: 1.04; letter-spacing: -.025em; font-weight: 700; } .words p { font-size: 46px; line-height: 1.3; margin-top: 30px; color: #dce9e3; } .words p b { color: #fff; }
.late { opacity: 0; transition: opacity .6s; } .late.on { opacity: 1; }
#caption { position: absolute; z-index: 3; left: 0; right: 0; bottom: 0; height: 140px; background: #14322a; display: flex; align-items: center; padding: 0 64px; font-size: 45px; font-weight: 600; letter-spacing: -.008em; transition: opacity .3s; } #caption span { transition: opacity .25s; } #caption i { margin-left: auto; font: 400 24px "Source Sans 3"; color: #a5bcb2; }
#caption.off { opacity: 0; } #cursor { position: absolute; z-index: 4; left: 0; top: 0; width: 44px; opacity: 0; transition: translate .9s cubic-bezier(.45, 0, .15, 1), opacity .3s, scale .12s; filter: drop-shadow(0 3px 5px rgb(0 0 0 / .4)); } #cursor.press { scale: .8; }
</style>
<div class="scene full" id="open"><img class="photo" src="docs/images/photo-fairway.webp"><div class="shade"></div><div class="words"><h1>Saturday, 10:18 AM.<br>19 groups on the course.</h1><p class="late">Four are well over time par.<br><b>Which one do you send the marshal to?</b></p></div></div>
<div class="scene desk" id="board"><div class="world"><iframe name="board" src="index.html#/live"></iframe></div><div class="device out" style="right: 90px"><div><iframe name="marshal" src="index.html#/marshal"></iframe></div></div></div>
<div class="scene desk" id="checkin"><div class="world"><iframe name="shop" src="about:blank"></iframe></div><div class="side"></div><div class="device" style="left: 86px"><div><iframe name="golfer" src="round.html#demo"></iframe></div></div></div>
<div class="scene desk" id="report"><div class="world"><iframe name="report" src="index.html#/reports"></iframe></div></div>
<div class="scene full" id="close"><img class="photo" src="docs/images/photo-green.webp"><div class="shade"></div><div class="words"><h1>Tee-SheePa</h1><p>Pace of play management for golf operations.</p><p><b>Now looking for pilot courses.</b><br>lotusflowerrain.github.io/Tee-SheePa/pilot.html</p></div></div>
<div id="caption" class="off"><span></span><i>Simulated tee sheet</i></div>
<svg id="cursor" viewBox="0 0 24 24"><path d="M5 2v17l4.6-4.2 2.9 6.6 2.8-1.2-2.9-6.5 6.3-.6z" fill="#fff" stroke="#18211d" stroke-width="1.3" stroke-linejoin="round"/></svg>`;

const [app, chrome] = await Promise.all([startApp(), openChrome()]);
try {
  const context = await chrome.person({ viewport: { width: 1920, height: 1080 }, bypassCSP: true });
  const page = await context.newPage();
  await asSite(page, app.url);
  const local = (/** @type {import('playwright-core').Route} */ r) => r.fetch({ url: r.request().url().replace(SITE, app.url) });
  // Nobody checks in on the first board. On the second one the golfer of the film does, with the number of the phone in the film.
  await page.route('**/app/stores/demo.js', async r => { const a = await local(r); await r.fulfill({ response: a, body: (await a.text()).replace('FIRST = 40_000, SOON = 6000', 'FIRST = 1e9, SOON = 1e9').replace('speed = 20;', 'speed = 1;').replace('constructor() {', 'constructor() { setTimeout(() => { /** @type {any} */ (window).arrive = () => this.arrive(); });') }); });
  await page.route('**/demo/round.js', async r => { const a = await local(r); await r.fulfill({ response: a, body: (await a.text()).replace('number: 23', 'number: 71') }); });
  await page.route('**/stage.html', r => r.fulfill({ contentType: 'text/html', body: STAGE }));
  await page.goto(`${SITE}/stage.html`);
  const frame = (/** @type {string} */ name) => /** @type {import('playwright-core').Frame} */ (page.frame({ name }));
  const quiet = async (/** @type {string} */ name) => { const f = frame(name); await f.locator('.stats, .hero, .consent, .panel').first().waitFor(); await f.addStyleTag({ content: '.demo, .demo-note, ::-webkit-scrollbar { display: none !important; } html { scrollbar-width: none; } button:focus-visible, a:focus-visible, .btn:focus-visible { outline: none !important; }' }); return f; };
  const board = await quiet('board'), golfer = await quiet('golfer'), report = await quiet('report');
  await quiet('marshal');
  await frame('shop').goto(`${SITE}/index.html#/checkin`);
  const shop = frame('shop'); await shop.locator('.poster').waitFor(); await quiet('shop');
  await report.getByText('Recommendations').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await wait(1.5); // the photo of the ground

  const show = (/** @type {string} */ id) => page.evaluate(x => document.querySelectorAll('.scene').forEach(s => s.classList.toggle('on', s.id === x)), id);
  const say = async (/** @type {string} */ text) => { await page.evaluate(async x => { const c = /** @type {any} */ (document.getElementById('caption')), s = c.firstChild; if (!x) { c.className = 'off'; return; } if (c.className) { s.textContent = x; c.className = ''; return; } s.style.opacity = 0; await new Promise(r => setTimeout(r, 230)); s.textContent = x; s.style.opacity = 1; }, text); };
  /** Looks at a part of the stage. x and y are the corner, in pixels of the whole picture. @param {string} id @param {number} zoom @param {number} [x] @param {number} [y] */
  const look = (id, zoom, x = 0, y = 0) => page.evaluate(([i, z, a, b]) => { /** @type {any} */ (document.querySelector(`#${i} .world`)).style.transform = `scale(${z}) translate(${-a}px, ${-b}px)`; }, /** @type {const} */ ([id, zoom, x, y]));
  /** Moves the arrow there and presses. @param {import('playwright-core').Locator} target */
  const press = async (target, rest = .5) => {
    const box = await target.boundingBox(); if (!box) throw new Error('Nothing to press');
    await page.evaluate(([x, y]) => { const c = /** @type {any} */ (document.getElementById('cursor')); c.style.opacity = 1; c.style.translate = `${x}px ${y}px`; }, [box.x + box.width * .55, box.y + box.height * .55]);
    await wait(1.05); await page.evaluate(() => document.getElementById('cursor')?.classList.add('press')); await wait(.13);
    await target.evaluate(e => /** @type {HTMLElement} */ (e).click()); await page.evaluate(() => document.getElementById('cursor')?.classList.remove('press')); await wait(rest);
  };
  const noArrow = () => page.evaluate(() => { /** @type {any} */ (document.getElementById('cursor')).style.opacity = 0; });

  /** @type {{file: string, at: number}[]} */
  const shots = [];
  /** Parts that run faster in the film. @type {{from: number, to: number, times: number}[]} */
  const fast = [];
  const cdp = await context.newCDPSession(page);
  cdp.on('Page.screencastFrame', e => {
    const file = join(folder, `${String(shots.length).padStart(5, '0')}.jpg`);
    shots.push({ file, at: /** @type {number} */ (e.metadata.timestamp) }); writeFileSync(file, Buffer.from(e.data, 'base64'));
    cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); // the last ones come after the end
  });
  await show('open'); await wait(.6);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1920, maxHeight: 1080 });

  await wait(1.7); await page.evaluate(() => document.querySelector('.late')?.classList.add('on')); await wait(3.2);

  await show('board'); await say('The live board shows every group on your course map.'); await wait(4);
  await look('board', 1.75, 820, 345); await say('Three groups are held up. They cannot play any faster.'); await wait(4.6);
  await look('board', 2.1, 300, 100); await say('Davis Corp is out of position, with open holes ahead.'); await wait(5);
  await press(board.getByRole('button', { name: 'Dispatch marshal' }), .8); await noArrow();
  await look('board', 1); await page.evaluate(() => document.querySelector('#board .device')?.classList.remove('out')); await say('Dispatch the marshal. The alert is on their phone.'); await wait(4.6);
  await page.evaluate(() => document.querySelector('#board .device')?.classList.add('out')); await wait(.5);
  await press(board.getByRole('button', { name: 'Contact outcome' }).or(board.getByRole('button', { name: 'Log contact' })).first(), .5);
  await press(board.getByRole('menuitem', { name: 'Pace warning given' }).or(board.getByRole('button', { name: 'Pace warning given' })).first(), .4); await noArrow();
  await look('board', 1.55, 681, 196); await say('As the group recovers, projected round time comes down.'); await wait(1.6);
  await board.evaluate(() => { /** @type {any} */ ([...document.querySelectorAll('.demo button')].find(b => b.textContent === '90x')).click(); });
  const from = Date.now() / 1000; await wait(24); fast.push({ from, to: Date.now() / 1000, times: 3.2 });
  await board.evaluate(() => { /** @type {any} */ ([...document.querySelectorAll('.demo button')].find(b => b.textContent === '1x')).click(); });
  await wait(1.5);

  await look('checkin', 1.4, 545, 0); await show('checkin'); await say('Golfers check in by scanning one printed code at the counter.'); await wait(4);
  const name = golfer.getByLabel('Your name'); await name.focus(); await name.pressSequentially('Elena Martinez', { delay: 65 }); await wait(.3);
  await press(golfer.getByRole('button', { name: 'Check in and share my location' }), .2); await noArrow();
  await shop.evaluate(() => { location.hash = '#/live'; }); await wait(.3); await shop.evaluate(() => /** @type {any} */ (window).arrive()); await look('checkin', 1);
  await say('Staff confirm the name and tee time. No app, no GPS units.'); await wait(3);
  await press(shop.locator('.desk-card').getByRole('button', { name: 'Check in', exact: true }), 1); await noArrow(); await wait(1);
  await golfer.locator('.far b').waitFor({ timeout: 20_000 });
  await say('Golfers get yardages. Your golf shop gets their position.'); await wait(4.6);

  await show('report'); await say('Daily reports show where time was lost, and why.'); await wait(2.4); await look('report', 1.18, 293, 90); await report.evaluate(() => scrollTo({ top: 300, behavior: 'smooth' })); await wait(4.4);
  await say(''); await show('close'); await wait(5);
  const end = Date.now() / 1000;
  for (let k = 0; k < 100 && shots[shots.length - 1].at < end; k++) await wait(.2); // Chrome can be some seconds behind
  await cdp.send('Page.stopScreencast');
  if (chrome.errors.length) console.log(chrome.errors);

  const map = (/** @type {number} */ t) => fast.reduce((s, f) => s - Math.max(0, Math.min(t, f.to) - f.from) * (1 - 1 / f.times), t);
  const list = shots.map((s, k) => `file '${s.file.replaceAll('\\', '/')}'\nduration ${Math.max(.001, map(shots[k + 1]?.at ?? s.at + .5) - map(s.at)).toFixed(4)}`).join('\n');
  writeFileSync(join(folder, 'list.txt'), `${list}\nfile '${shots[shots.length - 1].file.replaceAll('\\', '/')}'\n`);
  mkdirSync(`${OUT}video`, { recursive: true });
  const run = (/** @type {string[]} */ ...args) => { const r = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', ...args], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr || String(r.error)); };
  run('-f', 'concat', '-safe', '0', '-i', join(folder, 'list.txt'), '-vf', 'fps=30,scale=1920:1080:in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-movflags', '+faststart', `${OUT}video/tee-sheepa-demo.mp4`);
  console.log(shots.length, 'pictures,', (map(shots[shots.length - 1].at) - map(shots[0].at)).toFixed(1), 'seconds');
} finally {
  await chrome.close();
  await app.stop();
  rmSync(folder, { recursive: true, force: true });
}
