// What people do on the course, as entries in the log. Each one says what
// happened and can be taken back.
// @ts-check
import { t } from './lang.js';
import { toast } from './ui.js';
import { nameOf } from './words.js';

/** @typedef {import('./stores/base.js').Store} Store */
/** @typedef {import('../core/types.d.ts').GroupView} GroupView */
/** @typedef {import('../core/types.d.ts').VisitOutcome} VisitOutcome */
/** @typedef {import('../core/types.d.ts').Source} Source */

/** @param {Store} store @param {import('./stores/base.js').NewEvent} event @param {string} done */
function write(store, event, done) {
  const id = store.record(event);
  toast(done, () => store.undo(id));
}

/** @param {Store} store */
export const actionsFor = store => {
  const source = /** @type {Source} */ (store.role === 'marshal' ? 'marshal' : 'shop');
  return {
    /** @param {GroupView} v @param {number} [at] when somebody catches up on the taps */
    start: (v, at) => write(store, { type: 'group.start', group: v.id, ...(at ? { at } : {}) }, at ? t('{name} teed off on time', { name: nameOf(v) }) : t('{name} teed off', { name: nameOf(v) })),
    /** @param {GroupView} v */
    finish: v => write(store, { type: 'group.finish', group: v.id }, t('{name} finished', { name: nameOf(v) })),
    /** @param {GroupView} v */
    leave: v => write(store, { type: 'group.leave', group: v.id }, t('{name} left the course', { name: nameOf(v) })),
    /** @param {GroupView} v */
    noshow: v => write(store, { type: 'group.noshow', group: v.id }, t('{name} marked as a no show', { name: nameOf(v) })),
    /** @param {GroupView} v */
    reopen: v => write(store, { type: 'group.reopen', group: v.id }, t('{name} returned to the board', { name: nameOf(v) })),
    /** @param {GroupView} v */
    remove: v => write(store, { type: 'group.remove', group: v.id }, t('{name} removed from the tee sheet', { name: nameOf(v) })),
    /** Seen at a step of their own path. @param {GroupView} v @param {number} i @param {number|null} part */
    see: (v, i, part) => write(store, { type: 'seen', group: v.id, i, part, src: source }, t('{name} seen on {hole}', { name: nameOf(v), hole: store.course?.holes[v.path[i]].label ?? i + 1 })),
    /** @param {GroupView} v */
    send: v => write(store, { type: 'call.sent', group: v.id }, t('Marshal dispatched to {name}', { name: nameOf(v) })),
    /** @param {GroupView} v @param {VisitOutcome} outcome */
    visit: (v, outcome) => write(store, { type: 'call.visit', group: v.id, outcome }, outcome === 'missed' ? t('{name} not located', { name: nameOf(v) }) : t('Warning recorded. {name} has two holes to regain position.', { name: nameOf(v) })),
    /** @param {GroupView} v @param {number} minutes */
    snooze: (v, minutes) => write(store, { type: 'call.snooze', group: v.id, until: store.now() + minutes * 60000 }, t('Alert snoozed for {m} minutes', { m: minutes })),
    /** @param {string} reason */
    hold: reason => write(store, { type: 'hold.start', reason }, t('Play is suspended. Pace clocks are paused for all groups.')),
    resume: () => write(store, { type: 'hold.end' }, t('Play has resumed')),
    /** @param {boolean} only */
    paths: only => write(store, { type: 'paths', only }, only ? t('Cart path only is on. Time par is adjusted.') : t('Cart path only is off')),
  };
};
/** @typedef {ReturnType<typeof actionsFor>} Actions */
