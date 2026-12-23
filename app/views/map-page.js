// The map on the whole screen, with the list of groups beside it.
// @ts-check
import { isMapped } from '../../core/course.js';
import { useAerial } from '../aerial.js';
import { clock, listed, t } from '../lang.js';
import { Chip, Choice, cx, html, useMedia } from '../ui.js';
import { cartText, nameOf, signed, stateOf } from '../words.js';
import { GroupDrawer } from './group.js';
import { CourseMap } from './map.js';

/** Wide enough for the map and a list beside it. */
export const DESK = '(min-width: 761px)';

/** @param {import('./live.js').ViewProps} p */
export function MapView(p) {
  const { board, course, store, onPick, picked } = p, desk = useMedia(DESK);
  const v = desk && picked ? board.byId[picked] : null;
  const back = () => { const id = picked; onPick(null); setTimeout(() => /** @type {HTMLElement|null} */ (document.querySelector(`[data-group="${id}"]`))?.focus()); };
  const [photo, setPhoto, there] = useAerial(course);
  const out = board.groups.filter(v => v.hole !== null);
  const rank = { slow: 0, watch: 1 };
  const list = [...out].sort((a, b) => (rank[/** @type {'slow'} */ (a.state)] ?? 2) - (rank[/** @type {'slow'} */ (b.state)] ?? 2) || b.pos - a.pos);
  if (!isMapped(course)) return html`<div class="empty"><h2>${t('There is no map yet')}</h2><p>${t('The board works without one. With a map you see where everybody is, and trackers can find their hole.')}</p><a class="btn main" href="#/settings/map">${t('Add the map')}</a></div>`;
  return html`
    <div class="map-page">
      <div class="map-stage"><${CourseMap} board=${board} course=${course} live=${store.live} phones=${store.phones} onPick=${onPick} picked=${picked} photo=${photo} wheel />
        ${there && html`<div class="map-switch"><${Choice} label=${t('Background')} value=${photo} onChange=${setPhoto} options=${[[false, t('Map')], [true, t('Aerial')]]} /></div>`}
        <ul class="map-key">${[['ok', t('On pace')], ['info', t('Waiting')], ['warn', t('Falling behind')], ['bad', t('Behind')], ['open', t('Open hole in front of them')]].map(([tone, text]) => html`<li><i class=${tone}></i>${text}</li>`)}<li><i class="guess"></i>${t('Estimated')}</li>${store.phones.length > 0 && html`<li><i class="phone"></i>${t('Phone of a golfer')}</li>`}</ul></div>
      <aside class="map-list" aria-label=${t('Groups on the course')}>${v ? html`<${GroupDrawer} key=${v.id} ...${p} v=${v} beside onClose=${back} />` : html`<div class="map-rows">
        <h2>${t('On the course')} <span class="muted">${out.length}</span></h2>
        <ul>${list.map(v => { const { tone, text } = stateOf(v, board); return html`<li key=${v.id}><button type="button" data-group=${v.id} class=${cx(v.id === picked && 'picked')} onClick=${() => onPick(v.id)}>
          <span class="hole-no">${course.holes[/** @type {number} */ (v.hole)].label}</span>
          <span class="grow"><b>${nameOf(v)}</b><small>${listed([clock(v.group.tee, course.tz), v.group.carts ? cartText(v).toLowerCase() : t('walking')])}</small></span>
          <span class="end"><${Chip} tone=${tone}>${text}<//><small>${signed(v.over)} ${t('min')}</small></span></button></li>`; })}</ul></div>`}
      </aside>
    </div>`;
}
