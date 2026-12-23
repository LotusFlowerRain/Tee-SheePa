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
export const startNotNoted = (v, now, within) => v.group.startedAt === null && !v.group.seen.length && now - v.group.tee < within * 60000;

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
    case 'late': return { text: t('Late to the tee'), tone: 'warn' };
    case 'finished': return { text: t('Finished'), tone: '' };
    case 'left': return { text: t('Left early'), tone: '' };
    case 'noshow': return { text: t('No show'), tone: '' };
    case 'slow': { const call = b.calls.find(c => c.group === v.id); return { text: call?.stage === 'sent' ? t('Marshal on the way') : call ? t('Holding others up') : t('Behind'), tone: 'bad' }; }
    case 'held': return { text: t('Waiting'), tone: 'info' };
    case 'watch': return { text: t('Falling behind'), tone: 'warn' };
    default: return { text: t('On pace'), tone: 'ok' };
  }
}

/** One sentence about how a group is doing. @param {GroupView} v @param {Board} b */
export function standing(v, b) {
  const over = Math.round(v.over), own = Math.round(v.own), held = Math.round(v.held);
  switch (v.state) {
    case 'booked': return t('Not on the course yet.');
    case 'late': return t('Should have teed off by now.');
    case 'noshow': return t('Did not turn up.');
    case 'left': return t('Left the course early.');
    case 'finished': return t('Finished in {time}.', { time: roundTime(v) });
    case 'slow': return t('{own} min behind through slow play, with room in front of them.', { own });
    case 'held': {
      const by = v.heldBy ? b.byId[v.heldBy] : null;
      return by ? t('{over} min over, and they cannot go faster: they are waiting behind {name}.', { over, name: nameOf(by) })
        : t('{over} min over, waiting behind the group in front.', { over });
    }
    case 'watch': return t('{own} min over. Worth an eye.', { own: Math.max(own, over) });
    default:
      if (over <= -5) return t('{m} min quicker than the goal.', { m: -over });
      if (over >= 5 && held >= over / 2) return t('{over} min over. {held} min of it were lost waiting.', { over, held: Math.min(held, over) });
      if (over >= 5) return b.field > 1.04 ? t('{over} min over, about the same as everybody today.', { over }) : t('{over} min over by estimate.', { over });
      if (held >= 5) return t('Close to the goal, with {held} min lost waiting.', { held });
      return t('Close to the goal.');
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
    ? t('{name} is holding up play', { name: nameOf(v) })
    : t('{count} groups are waiting in line', { count: waiting < 2 ? call.waiting.length : waiting });
}

/** What is known about a call, one fact per sentence. @param {Call} call @param {Board} b @param {Course} c @returns {string[]} */
export function callFacts(call, b, c) {
  const v = b.byId[call.group];
  /** @type {string[]} */
  const out = [];
  if (call.kind === 'slow') {
    out.push(t('{own} min behind through slow play.', { own: Math.round(v.own) }));
    if (v.open.length) out.push(n(v.open.length, 'Hole {holes} is open in front of them.', 'Holes {holes} are open in front of them.', { holes: holeList(c, v.open) }));
    const waiting = waitingBehind(call, b);
    if (waiting) out.push(n(waiting, '1 group is waiting behind.', '{n} groups are waiting behind.'));
  } else if (v.own >= c.limits.watch) {
    out.push(t('{name} at the front may be losing time, about {own} min. It is not certain.', { name: nameOf(v), own: Math.round(v.own) }));
  } else {
    out.push(t('Nobody in this line is playing slowly.'));
    if (c.holes[call.hole].par <= 3) out.push(t('A par 3 is the narrow point: ask the group on the green to wave the next one up.'));
  }
  if (v.doubt) out.push(t('Check {name} first: they are in front, and nobody has seen them lately.', { name: nameOf(b.byId[v.doubt]) }));
  return out;
}

/** "just now", "6 min ago". @param {Call} call @param {Board} b */
function ago(call, b) {
  const min = call.since === null ? 0 : (b.now - call.since) / 60000;
  return min < 1 ? t('just now') : t('{time} ago', { time: span(min) });
}

/** Somebody was sent. @param {Call} call @param {Board} b */
export const onTheWay = (call, b) => t('Somebody is on the way, sent {time}.', { time: ago(call, b) });

/** What came of a visit so far. @param {Call} call @param {Board} b */
export function afterVisit(call, b) {
  const time = ago(call, b), m = Math.round(call.gained ?? 0);
  if (m >= 1) return t('Spoken to {time}. They have won back {m} min since then.', { time, m });
  return call.gained === null ? t('Spoken to {time}. They have two holes to catch up.', { time }) : t('Spoken to {time}. They keep up since then.', { time });
}

/** What it costs to do nothing. @param {Call} call */
export function callCost(call) {
  if (call.affected.length < 2 || call.lost < 10) return '';
  const each = Math.round(call.lost / call.affected.length);
  return t('If nothing changes, {count} groups finish about {each} min later.', { count: call.affected.length, each });
}

/** How a marshal can open the conversation, a little firmer each time. The first steps follow the R&A Pace of Play manual, the last one the rules of many courses. @param {number} visits */
export function advice(visits) {
  if (visits === 0) return t('Say hello and ask if everything is all right. Help with a lost ball. Then ask them to catch up over the next two holes, and leave.');
  if (visits === 1) return t('They have been asked once. Suggest something practical: pick up at double par, or play from the forward tees.');
  return t('They have been asked {n} times. The next step is letting the group behind through, or moving up a hole.', { n: visits });
}

/** How sure the position is. @param {GroupView} v */
export function trustText(v) {
  if (v.seenAgo === null) return t('Nobody has seen them yet. Position worked out from the tee time.');
  const m = Math.round(v.seenAgo);
  // A golfer can stop at any moment, so only a fresh position is called live.
  if (v.trust === 'live' && !(v.phone && m >= 1)) return v.phone ? t('Live from a phone in the group.') : t('Live from the tracker.');
  return m < 1 ? t('Seen just now.') : v.trust !== 'guess' ? t('Seen {m} min ago.', { m }) : t('Last seen {m} min ago. Position is an estimate.', { m });
}
