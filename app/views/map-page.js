// The map on the whole screen, with the list of groups beside it. On a phone the list
// is a sheet over the lower edge of the map, and a group that is picked opens in it.
// @ts-check
import { isMapped } from '../../core/course.js';
import { useAerial } from '../aerial.js';
import { clock, listed, t } from '../lang.js';
import { Chip, Choice, DESK, cx, followFinger, html, useEffect, useLayoutEffect, useMedia, useRef, useState } from '../ui.js';
import { cartText, nameOf, signed, stateOf } from '../words.js';
import { GroupDrawer } from './group.js';
import { CourseMap } from './map.js';

/** Who has checked in, so that everybody can be found by name. @param {import('../../core/types.d.ts').GroupView} v */
const golfersIn = v => v.group.golfers?.length ? html`<small class="in">${v.group.golfers.join(', ')}</small>` : null;

/** How much of the sheet of a phone is in sight: its head with the first group, half of the screen, or nearly all of it. */
const LOW = 146, HALF = 0.6;
/**
 * The sheet over the map. It follows a finger on its head, and rests at one of three heights.
 * @param {{label: string, picked: string|null, head: any, onLift: (px: number) => void, children?: any}} p  onLift: how much of the map lies under it
 */
function MapSheet({ label, picked, head, onLift, children }) {
  const box = useRef(/** @type {HTMLElement|null} */ (null)), grip = useRef(/** @type {HTMLElement|null} */ (null)), list = useRef(/** @type {HTMLElement|null} */ (null));
  const [rest, setRest] = useState(picked ? 1 : 0), [high, setHigh] = useState(0);
  /** Pixels below its highest place, for each of the three. */
  const stops = [Math.max(0, high - LOW), Math.round(high * (1 - HALF)), 0], now = useRef(stops);
  now.current = stops;
  /** @param {number} k */
  const go = k => { setRest(k); if (box.current) box.current.style.transform = `translateY(${now.current[k]}px)`; };
  useLayoutEffect(() => {
    const el = /** @type {HTMLElement} */ (box.current), watch = new ResizeObserver(() => setHigh(el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => { if (high) go(rest); }, [high]);
  useEffect(() => { if (high) onLift(rest === 1 ? now.current[0] - now.current[1] : 0); }, [rest, high]);
  // A group that was picked on the map opens half way, so that it can still be seen. Back in the list everything is as it was.
  const before = useRef(picked);
  useEffect(() => { if (before.current !== picked) { before.current = picked; if (list.current) list.current.scrollTop = 0; if (picked) go(Math.max(1, rest)); } }, [picked]);
  useEffect(() => followFinger(/** @type {HTMLElement} */ (box.current), /** @type {HTMLElement} */ (grip.current), at => {
    const near = now.current.map(s => Math.abs(s - at));
    go(near.indexOf(Math.min(...near)));
  }), []);
  return html`<aside ref=${box} class=${cx('map-sheet', high > 0 && 'ready')} aria-label=${label} style=${{ '--under': `${stops[rest]}px` }}>
    <div ref=${grip} class="map-grip"><button type="button" class="map-lift" aria-expanded=${rest > 0} aria-label=${rest > 0 ? t('Expand map') : t('Expand list')} onClick=${() => go(rest > 0 ? 0 : 1)}></button>${head}</div>
    <div ref=${list} class="map-list">${children}</div></aside>`;
}

/** @param {import('./live.js').ViewProps} p */
export function MapView(p) {
  const { board, course, store, onPick, picked } = p, desk = useMedia(DESK), [lift, setLift] = useState(0);
  const v = picked ? board.byId[picked] : null;
  const back = () => { const id = picked; onPick(null); setTimeout(() => /** @type {HTMLElement|null} */ (document.querySelector(`[data-group="${id}"]`))?.focus()); };
  const [photo, setPhoto, there] = useAerial(course);
  const out = board.groups.filter(v => v.hole !== null);
  const soon = board.groups.filter(v => (v.state === 'booked' || v.state === 'late') && v.group.golfers?.length);
  const rank = { slow: 0, watch: 1 };
  const list = [...out].sort((a, b) => (rank[/** @type {'slow'} */ (a.state)] ?? 2) - (rank[/** @type {'slow'} */ (b.state)] ?? 2) || b.pos - a.pos);
  if (!isMapped(course)) return html`<div class="empty"><h2>${t('No course map')}</h2><p>${t('The board works without a map. Adding one shows group positions and enables phone check-in.')}</p><a class="btn main" href="#/settings/map">${t('Add course map')}</a></div>`;
  const map = html`<${CourseMap} board=${board} course=${course} live=${store.live} phones=${store.isToday ? store.phones : []} onPick=${onPick} picked=${picked} photo=${photo} under=${desk ? 0 : lift} wheel />`;
  const ground = there && html`<${Choice} label=${t('Background')} value=${photo} onChange=${setPhoto} options=${[[false, t('Map')], [true, t('Aerial')]]} />`;
  const key = html`<ul class="map-key">${[['ok', t('On pace')], ['info', t('Held up')], ['warn', t('Watch')], ['bad', t('Out of position')], ['open', t('Open hole ahead')]].map(([tone, text]) => html`<li><i class=${tone}></i>${text}</li>`)}<li><i class="guess"></i>${t('Estimated')}</li>${store.phones.length > 0 && html`<li><i class="phone"></i>${t('Golfer phone')}</li>`}</ul>`;
  const title = html`<h2>${t('On the course')} <span class="muted">${out.length}</span></h2>`;
  const groups = v ? html`<${GroupDrawer} key=${v.id} ...${p} v=${v} beside onClose=${back} />` : html`<div class="map-rows">
        ${desk && title}
        <ul>${list.map(v => { const { tone, text } = stateOf(v, board); return html`<li key=${v.id}><button type="button" data-group=${v.id} class=${cx(v.id === picked && 'picked')} onClick=${() => onPick(v.id)}>
          <span class="hole-no">${course.holes[/** @type {number} */ (v.hole)].label}</span>
          <span class="grow"><b>${nameOf(v)}</b><small>${listed([clock(v.group.tee, course.tz), v.group.carts ? cartText(v).toLowerCase() : v.group.mode === 'walk' && t('walking')])}</small>${golfersIn(v)}</span>
          <span class="end"><${Chip} tone=${tone}>${text}<//><small>${signed(v.over)} ${t('min')}</small></span></button></li>`; })}</ul>
        ${soon.length > 0 && html`<h2>${t('Checked in, not teed off')} <span class="muted">${soon.length}</span></h2>
        <ul>${soon.map(v => html`<li key=${v.id}><button type="button" data-group=${v.id} onClick=${() => onPick(v.id)}><span class="grow"><b>${nameOf(v)}</b><small>${clock(v.group.tee, course.tz)}</small>${golfersIn(v)}</span></button></li>`)}</ul>`}${!desk && key}</div>`;
  return desk ? html`<div class="map-page">
      <div class="map-stage">${map}${there && html`<div class="map-switch">${ground}</div>`}${key}</div>
      <aside class="map-list" aria-label=${t('Groups on the course')}>${groups}</aside></div>`
    : html`<div class="map-page"><div class="map-stage">${map}</div>
      <${MapSheet} label=${t('Groups on the course')} picked=${v ? v.id : null} onLift=${setLift} head=${!v && html`${title}${ground}`}>${groups}<//></div>`;
}
