// From this browser to a server, so that golfers can check in and other devices can
// open the board. With one press where this site has a shared server, and with a
// server of the course's own where it has not.
// @ts-check
import { canHost } from '../host.js';
import { n, said, t } from '../lang.js';
import { LocalStore } from '../stores/local.js';
import { goOnline } from '../stores/open.js';
import { ServerStore } from '../stores/server.js';
import { Dialog, Icon, html, toast, useState } from '../ui.js';
import { CopyField } from './course-form.js';
import { Panel, useLoaded } from './panel.js';
import { ConnectForm } from './start.js';

/** @typedef {import('./live.js').ViewProps} ViewProps */

const PRIVACY = 'https://github.com/LotusFlowerRain/Tee-SheePa/blob/main/docs/privacy.md';
const GUIDE = 'https://github.com/LotusFlowerRain/Tee-SheePa/blob/main/docs/hosting.md';

/** @param {ViewProps & {title: string, intro: any, after?: string}} p  after: the screen to open when it worked */
export function ServerOffer(p) {
  const [shared] = useLoaded(canHost);
  if (shared === undefined) return null;
  return shared && p.store instanceof LocalStore ? html`<${OnePress} ...${p} store=${p.store} />` : html`<${OwnServer} ...${p} />`;
}

/** @param {ViewProps & {store: LocalStore, title: string, intro: any, after?: string}} p */
function OnePress({ app, store, title, intro, after = 'checkin' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      const online = await goOnline(store);
      app.use(online, after);
      toast(online.left ? n(online.left, 'Your board is online. The oldest day remains in this browser only.', 'Your board is online. The {n} oldest days remain in this browser only.') : t('Your board is online'));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); setBusy(false); }
  };
  return html`<${Panel} title=${title}>${intro}
      <div><button class="btn main" type="button" disabled=${busy} onClick=${go}>${busy ? t('Please wait') : t('Go online and create the check-in code')}</button></div>
      ${error && html`<p class="note bad" role="alert">${error}</p>`}
      <p class="muted small">${t('Your course and its records are copied from this browser to the Tee-SheePa server, operated by the Tee-SheePa maintainer on Cloudflare. Other courses cannot see them, and only people with a link from you can open the board. You can delete everything at any time.')} <a href=${PRIVACY} target="_blank" rel="noopener">${t('Privacy')}</a></p><//>`;
}

/** The link is the only way back into the course from another computer, so it is offered once, right after going online. @param {{store: ServerStore}} p */
export function KeepLink({ store }) {
  const KEPT = 'tee-sheepa:kept';
  const [kept, setKept] = useState(() => { try { return localStorage.getItem(KEPT) === store.address; } catch { return false; } });
  if (kept || !store.hosted || store.role !== 'manager') return null;
  const done = () => { try { localStorage.setItem(KEPT, store.address); } catch { /* it is offered again next time */ } setKept(true); };
  return html`<${Panel} title=${t('Save your access link')} text=${t('This link is your manager access. Use it to open the board on another computer or if this browser is cleared. Email it to yourself and do not share it. Courses not opened for 400 days are deleted.')}>
    <${CopyField} label=${t('Your link')} value=${store.link()} />
    <div class="row"><a class="btn main" href=${`mailto:?subject=${encodeURIComponent(t('My link to {name}', { name: store.course?.name ?? 'Tee-SheePa' }))}&body=${encodeURIComponent(store.link())}`}>${t('Email to myself')}</a><button class="btn" type="button" onClick=${done}><${Icon} name="check" size=${16} />${t('I have saved it')}</button></div><//>`;
}

/** For a site without a shared server: what one of your own is good for, and the way to it. @param {ViewProps & {title: string, intro: any, after?: string}} p */
function OwnServer({ app, store, title, intro, after = 'checkin' }) {
  const [fresh, setFresh] = useState(/** @type {ServerStore|null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const enter = (/** @type {ServerStore} */ s) => {
    if (store instanceof LocalStore && store.course && s.role === 'manager' && !s.course) setFresh(s);
    else app.use(s, 'live');
  };
  const copy = async () => {
    if (!fresh || !(store instanceof LocalStore)) return;
    setBusy(true);
    try {
      const { course, days, savedAt } = await store.backup();
      if (course) await fresh.restore({ course, days, savedAt });
      app.use(fresh, after);
      toast(t('The course is on the server'));
    } catch (e) { setError(said(/** @type {Error} */ (e).message)); setBusy(false); }
  };
  return html`<${Panel} title=${title}>${intro}
      <p>${t('This requires a server for your course. Setup takes about ten minutes.')} <a href=${GUIDE} target="_blank" rel="noopener">${t('Server setup guide')}</a></p><//>
    <${Panel} title=${t('Connect to a server')}><${ConnectForm} onDone=${enter} /><//>
    ${fresh && html`<${Dialog} title=${t('No course on this server')} onClose=${() => app.use(fresh, 'start')}>
      <p>${t('Copy {name} and its records from this browser to the server, or set up a new course.', { name: store.course?.name ?? '' })}</p>${error && html`<p class="note bad" role="alert">${error}</p>`}
      <div class="dialog-foot"><button class="btn" type="button" disabled=${busy} onClick=${() => app.use(fresh, 'start')}>${t('Set up a new course')}</button><button class="btn main" type="button" disabled=${busy} onClick=${copy}>${busy ? t('Copying') : t('Copy to server')}</button></div><//>`}`;
}
