// Sentences that say what the numbers mean. The board, the marshal's phone and
// the group panel all use the same words.
// @ts-check
import { pathOf } from '../core/course.js';
import { clock, n, t } from './lang.js';

/** @typedef {import('../core/types.d.ts').Board} Board */
/** @typedef {import('../core/types.d.ts').Call} Call */
/** @typedef {import('../core/types.d.ts').Course} Course */
/** @typedef {import('../core/types.d.ts').GroupView} GroupView */

/** @type {Course|null} */
let place = null;
/** Tells the sentences which clock and which holes they are about. @param {Course} c */
export const knowCourse = c => { place = c; };

/** The name on the booking, or the tee time when there is none. @param {GroupView} v */
export const nameOf = v => bookingName(v.group, v.id);
/** The golfer, or the number on their phone while nobody has typed a name. @param {import('../core/types.d.ts').PhoneDot} p */
export const golferName = p => p.name || t('Phone {n}', { n: p.number });
/**
 * A group that was booked without a name is called after the golfers who have checked in. That name is
 * nowhere in the log: it goes with the phone when the round is over. And there are at least as many of them as phones.
 * @param {import('../core/types.d.ts').Day} day @param {import('../core/types.d.ts').PhoneDot[]} phones @returns {import('../core/types.d.ts').Day}
 */
export function withGolfers(day, phones) {
  const groups = { ...day.groups };
  for (const p of [...phones].sort((a, b) => a.joined - b.joined)) {
    const g = p.group === null ? undefined : groups[p.group];
    if (g) groups[g.id] = { ...g, name: g.name.trim() ? g.name : p.name, golfers: [...(g.golfers ?? []), golferName(p)], size: Math.max(g.size, phones.filter(x => x.group === g.id).length) };
  }
  return { ...day, groups };
}
/** The same for the log of a day, which may have lost a group. @param {import('../core/types.d.ts').Group|undefined} g @param {string} id */
export function bookingName(g, id) {
  if (!g) return t('Group {id}', { id: id.slice(-3) });
  if (g.name.trim()) return g.name.trim();
  const time = clock(g.tee, place?.tz ?? 'UTC', true), first = place && pathOf(place, g.route, g.from)[0];
  // With two tees or a shotgun start several groups have the same time.
  return !place || first === null || first === place.routes[0].holes[0] ? t('The {time} group', { time }) : t('The {time} group from hole {hole}', { time, hole: place.holes[first].label });
}

/** "7", "7 and 8", "7 to 10" @param {Course} c @param {number[]} holes */
export function holeList(c, holes) {
  const l = holes.map(h => c.holes[h].label);
  if (l.length <= 1) return l[0] ?? '';
  return l.length === 2 ? t('{a} and {b}', { a: l[0], b: l[1] }) : t('{a} to {b}', { a: l[0], b: l[l.length - 1] });
}

/** The names of rounds that core/course.js makes, "Front, 9 holes". Names that a course gave stay as they are. @param {string} name @returns {string} */
export function roundName(name) {
  const nine = (/** @type {string} */ s) => (s === 'Front' ? t('Front|nine') : s === 'Back' ? t('Back|nine') : s);
  const once = /^(\d+) holes$/.exec(name), twice = /^(\d+) holes, twice round$/.exec(name), from = /^(\d+) holes from (\w+)$/.exec(name), one = /^(.+), (\d+) holes$/.exec(name), pair = /^(.+) and (.+)$/.exec(name);
  if (once) return t('{n} holes', { n: once[1] });
  if (twice) return t('{n} holes, twice round', { n: twice[1] });
  if (from) return t('{n} holes from {hole}', { n: from[1], hole: from[2] });
  if (one) return t('{name}, {n} holes', { name: nine(one[1]), n: one[2] });
  return pair ? t('{a} and {b}', { a: nine(pair[1]), b: nine(pair[2]) }) : name;
}

/** Minutes with a sign, using the real minus sign. @param {number} m */
export const signed = m => { const r = Math.round(m); return r > 0 ? `+${r}` : r < 0 ? `−${-r}` : '0'; };

/** "1 h 20 min" @param {number} min */
export function span(min) {
  const m = Math.max(0, Math.round(min));
  return m < 60 ? t('{m} min', { m }) : m % 60 ? t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{h} h', { h: m / 60 });
}

/** How long a round took, without the time when play was stopped. "about" when nobody noted the finish. @param {GroupView} v */
export function roundTime(v) {
  const time = span(v.due + v.over);
  return v.group.finishedAt === null ? t('about {time}', { time }) : time;
}

/** Whether a group that should have started a short while ago still waits for somebody to note it. @param {GroupView} v @param {number} now @param {number} within minutes */
export const startNotNoted = (v, now, within) => v.group.startedAt === null && v.seenAgo === null && now - v.group.tee < within * 60000;

/** "4 players, carts 13, 14" @param {GroupView} v */
export const party = v => t('{players}, {ride}', { players: n(v.group.size, '1 player', '{n} players'), ride: v.group.mode === 'walk' ? t('walking') : v.group.carts ? cartText(v).toLowerCase() : t('riding') });

/** Two letters for a marker on the map: "Davis Corp" is DC. @param {GroupView} v */
export function initials(v) {
  const parts = v.group.name.split(/[^\p{L}\p{N}]+/u).filter(Boolean), words = parts.some(w => /\p{L}/u.test(w)) ? parts.filter(w => !/^\d+$/.test(w)) : parts;
  if (!words.length) return String(v.group.size);
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]).replace(/^./u, c => c.toUpperCase());
}

/** The state of a group in two or three words, and its colour. @param {GroupView} v @param {Board} b @returns {{text: string, tone: 'ok'|'warn'|'bad'|'info'|''}} */
export function stateOf(v, b) {
  switch (v.state) {
    case 'booked': return { text: t('Booked'), tone: '' };
    case 'late': return { text: t('Late to tee'), tone: 'warn' };
    case 'finished': return { text: t('Finished'), tone: '' };
    case 'left': return { text: t('Left early'), tone: '' };
    case 'noshow': return { text: t('No show'), tone: '' };
    case 'slow': { const call = b.calls.find(c => c.group === v.id); return { text: call?.stage === 'sent' ? t('Marshal dispatched to group') : call ? t('Causing delay') : t('Out of position'), tone: 'bad' }; }
    case 'held': return { text: t('Held up'), tone: 'info' };
    case 'watch': return { text: t('Watch'), tone: 'warn' };
    default: return { text: t('On pace'), tone: 'ok' };
  }
}

/** One sentence about how a group is doing. @param {GroupView} v @param {Board} b */
export function standing(v, b) {
  const over = Math.round(v.over), own = Math.round(v.own), held = Math.round(v.held);
  switch (v.state) {
    case 'booked': return t('Not on the course yet.');
    case 'late': return t('Past tee time.');
    case 'noshow': return t('Marked as a no show.');
    case 'left': return t('Left the course early.');
    case 'finished': return t('Finished in {time}.', { time: roundTime(v) });
    case 'slow': return t('{own} min out of position, with an open hole ahead.', { own });
    case 'held': {
      const by = v.heldBy ? b.byId[v.heldBy] : null;
      return by ? t('{over} min over time par, held up by {name}. No action needed.', { over, name: nameOf(by) })
        : t('{over} min over time par, held up by the group ahead.', { over });
    }
    case 'watch': return t('{own} min over time par. Watch.', { own: Math.max(own, over) });
    default:
      if (over <= -5) return t('{m} min under time par.', { m: -over });
      if (over >= 5 && held >= over / 2) return t('{over} min over time par, {held} min of it held up.', { over, held: Math.min(held, over) });
      if (over >= 5) return b.field > 1.04 ? t('{over} min over time par, in line with the field today.', { over }) : t('Estimated {over} min over time par.', { over });
      if (held >= 5) return t('Near time par, held up for {held} min.', { held });
      return t('Near time par.');
  }
}

/** "Carts 13, 14" @param {GroupView} v */
export const cartText = v => (v.group.carts ? n(v.group.carts.includes(',') ? 2 : 1, 'Cart {carts}', 'Carts {carts}', { carts: v.group.carts }) : t('Walking'));

/** The groups behind a call that lost enough time to be shown as waiting. The line can be longer. @param {Call} call @param {Board} b */
const waitingBehind = (call, b) => call.waiting.filter(id => b.byId[id].state === 'held').length;

/** The headline of a call. @param {Call} call @param {Board} b */
export function callTitle(call, b) {
  const v = b.byId[call.group], waiting = waitingBehind(call, b);
  return call.kind === 'slow'
    ? t('{name} is out of position', { name: nameOf(v) })
    : t('{count} groups are backed up', { count: waiting < 2 ? call.waiting.length : waiting });
}

/** What is known about a call, one fact per sentence. @param {Call} call @param {Board} b @param {Course} c @returns {string[]} */
export function callFacts(call, b, c) {
  const v = b.byId[call.group];
  /** @type {string[]} */
  const out = [];
  if (call.kind === 'slow') {
    out.push(t('{own} min of slow play.', { own: Math.round(v.own) }));
    if (v.open.length) out.push(n(v.open.length, 'Hole {holes} is open ahead.', 'Holes {holes} are open ahead.', { holes: holeList(c, v.open) }));
    const waiting = waitingBehind(call, b);
    if (waiting) out.push(n(waiting, '1 group held up behind.', '{n} groups held up behind.'));
  } else if (v.own >= c.limits.watch) {
    out.push(t('{name} at the front may be losing time, about {own} min. Unconfirmed.', { name: nameOf(v), own: Math.round(v.own) }));
  } else {
    out.push(t('No group in this backup is playing slowly.'));
    if (c.holes[call.hole].par <= 3) out.push(t('The bottleneck is a par 3. Ask the group on the green to wave up the group behind.'));
  }
  if (v.doubt) out.push(t('Check {name} first. They are directly ahead and have not been seen recently.', { name: nameOf(b.byId[v.doubt]) }));
  return out;
}

/** "just now", "6 min ago". @param {Call} call @param {Board} b */
function ago(call, b) {
  const min = call.since === null ? 0 : (b.now - call.since) / 60000;
  return min < 1 ? t('just now') : t('{time} ago', { time: span(min) });
}

/** Somebody was sent. @param {Call} call @param {Board} b */
export const onTheWay = (call, b) => t('Marshal dispatched {time}.', { time: ago(call, b) });

/** What came of a visit so far. @param {Call} call @param {Board} b */
export function afterVisit(call, b) {
  const time = ago(call, b), m = Math.round(call.gained ?? 0);
  if (m >= 1) return t('Contacted {time}. Recovered {m} min since.', { time, m });
  return call.gained === null ? t('Contacted {time}. Two holes to regain position.', { time }) : t('Contacted {time}. Keeping pace since.', { time });
}

/** What it costs to do nothing. @param {Call} call */
export function callCost(call) {
  if (call.affected.length < 2 || call.lost < 10) return '';
  const each = Math.round(call.lost / call.affected.length);
  return t('Projected impact: {count} groups finish about {each} min later.', { count: call.affected.length, each });
}

/** How a marshal can open the conversation, a little firmer each time. The first steps follow the R&A Pace of Play manual, the last one the rules of many courses. @param {number} visits */
export function advice(visits) {
  if (visits === 0) return t('Greet the group and offer help, for example with a lost ball. Ask them to regain position over the next two holes.');
  if (visits === 1) return t('Second contact. Suggest a practical step: pick up at double par, or play the forward tees.');
  return t('Contacted {n} times. Next step: have the group behind play through, or move the group up one hole.', { n: visits });
}

/** How sure the position is. @param {GroupView} v */
export function trustText(v) {
  if (v.seenAgo === null) return t('Not yet observed. Position estimated from tee time.');
  const m = Math.round(v.seenAgo);
  // A golfer can stop at any moment, so only a fresh position is called live.
  if (v.trust === 'live' && m < 1) return t('Live position from a golfer phone.');
  return m < 1 ? t('Seen just now.') : v.trust !== 'guess' ? t('Seen {m} min ago.', { m }) : t('Last seen {m} min ago. Position estimated.', { m });
}
