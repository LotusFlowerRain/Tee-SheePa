// Golfers who share the position of their own phone: the poster for the pro
// shop, the code for one group, and who is connected.
// @ts-check
import { isMapped } from '../../core/course.js';
import { MINUTE } from '../../core/time.js';
import { n, said, t } from '../lang.js';
import { ServerStore } from '../stores/server.js';
import { Chip, Icon, html, toast, useState } from '../ui.js';
import { nameOf, span } from '../words.js';
import { CourseHead } from './brand.js';
import { CopyField, QrCode } from './course-form.js';
import { Confirm, Panel, useLoaded } from './panel.js';

/** @typedef {import('../../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('./live.js').ViewProps} ViewProps */

/** The demo has no server, so its code opens a made-up round. */
const DEMO = 'demo';
/** @param {import('../stores/base.js').Store} store @param {string} code @param {string} [group] */
const linkFor = (store, code, group) => (store instanceof ServerStore ? store.roundLink(code, group) : new URL(`round.html#${DEMO}${group ? `.${group}` : ''}`, document.baseURI).href);

/** A golfer's phone cannot open the address of this computer, and tells its position only to an https address. @param {import('../stores/base.js').Store} store @param {string} link @returns {''|'here'|'open'} */
const hindrance = (store, link) => (!(store instanceof ServerStore) || !link || /^https:/.test(link) ? '' : /^http:\/\/(localhost|127\.|\[::1\])/.test(link) ? 'here' : 'open');
/** @param {{why: string}} p */
const Hindrance = ({ why }) => why && html`<p class="note warn">${why === 'here' ? t('This address only works on this computer. Open the board through its https address first.')
  : t('Phones share their position only with an address that begins with https. Open the board through such an address first.')}</p>`;

/** For the counter, the first tee and the carts. @param {{course: import('../../core/types.d.ts').Course, link: string}} p */
const Poster = ({ course, link }) => html`<div class="poster">
  <div class="course-look tint" style=${{ '--brand': course.brand?.color ?? '' }}><${CourseHead} name=${course.name} brand=${course.brand} under="" /></div>
  <h3>${t('How far is it to the green?')}</h3>
  <${QrCode} text=${link} label=${t('QR code for golfers')} />
  <ol><li>${t('Scan the code.')}</li><li>${t('Choose your tee time.')}</li><li>${t('Tap "Share my position".')}</li></ol>
  <p>${t('Your phone shows the distance to every green, and the pro shop sees where your group is. Only on the course, only for this round, and deleted afterwards. No app, no name.')}</p></div>`;

/** The settings. @param {ViewProps} p */
export function PhoneSetup({ store, course }) {
  const server = store instanceof ServerStore ? store : null;
  const [code, error, reload] = useLoaded(async () => (server ? server.phoneCode() : DEMO));
  const [asking, setAsking] = useState(/** @type {''|'new'|'off'} */ (''));
  const [trouble, setTrouble] = useState('');
  const turnOn = async () => { try { await server?.newPhoneCode(); await reload(); } catch (e) { setTrouble(said(/** @type {Error} */ (e).message)); } };
  const groups = new Set(store.phones.map(p => p.group)).size, link = code ? linkFor(store, code) : '';
  const why = hindrance(store, link);
  return html`
    <${Panel} title=${t('Golfers share their own phone')} text=${t('Golfers scan a code in the pro shop and choose their tee time. You see each of them on the map until the round is over, and they see how far it is to every green. No app, no account, no name.')}
      end=${code !== undefined && html`<${Chip} tone=${code ? 'ok' : ''}>${code ? t('On') : t('Off')}<//>`}>
      ${error && html`<p class="note bad" role="alert">${error}</p>`}${trouble && html`<p class="note bad" role="alert">${trouble}</p>`}
      ${!isMapped(course) && html`<p class="note warn">${t('This needs a map with every hole.')} <a href="#/settings/map">${t('Add the map')}</a></p>`}
      <${Hindrance} why=${why} />
      <ul class="settings-list"><li>${t('Their position is only sent on the course, and only while the page is open. In between the board works with estimates.')}</li><li>${t('It ends by itself with the round. Until then only the latest position is kept. The log gets when the group was on which hole, and how far along it.')}</li><li>${t('For a phone that reports all the time, also in a pocket, use Traccar Client or a tracker.')} <a href="#/settings/trackers">${t('Trackers')}</a></li></ul>
      ${code === null && html`<div><button class="btn main" type="button" disabled=${!isMapped(course)} onClick=${turnOn}>${t('Turn it on')}</button></div>`}
      ${code && html`<p>${store.phones.length ? n(store.phones.length, '1 phone is connected right now.', '{n} phones in {groups} groups are connected right now.', { groups }) : t('No phone is connected right now.')}</p>`}<//>
    ${code && html`<${Panel} title=${t('The poster')} text=${t('For the counter, the first tee and the carts. One group can also scan its own code: open the group on the board and press Connect a phone.')}
        end=${html`<button class="btn small" type="button" disabled=${why !== ''} onClick=${() => print()}><${Icon} name="print" size=${16} />${t('Print')}</button>`}>
      <div class="poster-cols"><${Poster} course=${course} link=${link} />
        <div class="stack"><${CopyField} label=${t('Address of the page')} value=${link} hint=${t('Also for an NFC tag at the counter: golfers hold their phone to it, and the page opens.')} />
          <div class="row"><a class="btn" href=${server ? 'round.html#demo' : link} target="_blank"><${Icon} name="phone" size=${16} />${t('See the page for golfers')}</a></div>
          ${server && html`<div class="row"><button class="btn" type="button" onClick=${() => setAsking('new')}>${t('Make a new code')}</button><button class="btn danger" type="button" onClick=${() => setAsking('off')}>${t('Turn it off')}</button></div>`}</div></div><//>`}
    ${asking === 'new' && html`<${Confirm} title=${t('Make a new code?')} text=${t('The code on posters that are already printed stops working. Phones that are connected now stay connected.')} action=${t('Make a new code')} onClose=${() => setAsking('')} onYes=${async () => { await server?.newPhoneCode(); await reload(); toast(t('The code is new. Print the poster again.')); }} />`}
    ${asking === 'off' && html`<${Confirm} title=${t('Turn it off?')} text=${t('Every phone is disconnected and its position is deleted. The code stops working.')} action=${t('Turn it off')} onClose=${() => setAsking('')} onYes=${async () => { await server?.closePhones(); await reload(); }} />`}`;
}

/** In the panel of a group: who is connected, and the code for the others. @param {ViewProps & {v: GroupView}} p */
export function GroupPhones({ v, store, board, course, readOnly }) {
  const [code, setCode] = useState(/** @type {string|null|undefined} */ (undefined));
  const [trouble, setTrouble] = useState('');
  const mine = store.phones.filter(p => p.group === v.id), over = ['finished', 'left', 'noshow'].includes(v.state);
  if (store.kind === 'local' || !store.isToday || readOnly || !isMapped(course) || (over && !mine.length)) return null;
  const show = async () => {
    if (code !== undefined) { setCode(undefined); return; }
    try { setCode(store instanceof ServerStore ? await store.phoneCode() : DEMO); } catch (e) { setTrouble(said(/** @type {Error} */ (e).message)); }
  };
  const heard = Math.max(0, ...mine.map(p => p.at ?? 0)), last = (board.now - heard) / MINUTE;
  return html`<section class="phones"><h3>${t('Phones of the golfers')}</h3>
    <div class="row spread"><p>${mine.length ? html`<b>${n(mine.length, '1 connected', '{n} connected')}</b> <span class="muted">${!heard ? t('no position yet') : last < 1.5 ? t('heard just now') : t('heard {time} ago', { time: span(last) })}</span>` : html`<span class="muted">${t('None connected')}</span>`}</p>
      ${!over && html`<button class="btn small" type="button" aria-expanded=${code !== undefined} onClick=${show}><${Icon} name="phone" size=${16} />${code === undefined ? t('Connect a phone') : t('Hide the code')}</button>`}</div>
    ${trouble && html`<p class="note bad small" role="alert">${trouble}</p>`}
    ${code === null && html`<p class="note small">${t('Sharing is turned off. The manager can turn it on in the settings, under Golfers\' phones.')}</p>`}
    ${code && hindrance(store, linkFor(store, code)) && html`<${Hindrance} why=${hindrance(store, linkFor(store, code))} />`}
    ${code && !hindrance(store, linkFor(store, code)) && html`<div class="phones-code"><${QrCode} text=${linkFor(store, code, v.id)} label=${t('QR code for {name}', { name: nameOf(v) })} /><p class="small">${t('Golfers of this group scan the code with their camera and tap "Share my position".')}</p></div>`}
    ${mine.length > 0 && store instanceof ServerStore && store.role !== 'marshal' && html`<button class="link small" type="button" onClick=${() => store.dropPhones(v.id).then(() => toast(t('The phones of {name} are disconnected', { name: nameOf(v) })), e => setTrouble(said(e.message)))}>${t('Disconnect them')}</button>`}</section>`;
}
