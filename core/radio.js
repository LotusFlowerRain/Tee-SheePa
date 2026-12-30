// "Fourteen is on seven green." The shop hears it on the radio and types "14 7g".
// The first part names a group by its cart, tee time or name, the second says where
// they are or what they did. When two groups fit, the answer is a question: a
// sighting written down for the wrong group is worse than none.
// @ts-check
import { minuteOfDay, parseClock } from './time.js';

/** @typedef {import('./types.d.ts').Board} Board */
/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').GroupView} GroupView */
/** `i` is the step on the group's own path. @typedef {{group: GroupView, what: 'seen'|'start'|'finish'|'leave', i: number|null, part: number|null}} RadioCall */
/** A sentence for the person who typed, and the groups to choose from. @typedef {{problem: string, groups: GroupView[]}} RadioProblem */

/** A group may be named this many minutes before its tee time. */
const SOON = 30;
/** Minutes a group can still be called in after it should have finished, nobody may have seen it. */
const JUST_IN = 90;

/** What they did, at the end of the call. @type {[RegExp, 'start'|'finish'|'leave'][]} */
const ACTIONS = [
  [/\s(teed off|tee off|off|started|start|away)$/, 'start'],
  [/\s(finished|finish|done|in)$/, 'finish'],
  [/\s(left|leave|leaving|gone|quit)$/, 'leave'],
];
const TURN = /\s((at|made|making|on) )?(the )?turn$/;
/** Where on a hole, by the first letter of the word. */
const PARTS = /** @type {Record<string, number>} */ ({ t: 0.05, f: 0.5, g: 0.9 });
const PART = '(tee|t|fairway|fwy|f|green|g)';
const PLACE = new RegExp(`\\s(?:(?:on|at|hole|playing|the|#) ?)*(?:(tee|fairway|green) )?#?([a-z]?\\d{1,2})(?:st|nd|rd|th)?(?: ?(?:the )?${PART}(?: box)?)?$`);

/** Other languages, turned into the English words above. English is always understood as well. @type {Record<string, [RegExp, string][]>} */
const WORDS = {
  es: [
    [/^ (?:el|la|los|las) (?=\S)/, ' '], [/ (?:esta|estan|va|van) (?=(?:en|a|al|por) )/g, ' '],
    [/ (?:sali(?:o|eron)|en juego)$/, ' off'], [/ (?:termin(?:o|aron)|acab(?:o|aron)|listos?)$/, ' in'], [/ (?:se )?(?:fue|fueron)$/, ' left'],
    [/ (?:(?:en|a) )?(?:la vuelta|el giro|mitad)$/, ' turn'], [/ (?:carro|carrito|coche) /g, ' cart '], [/ grupo /g, ' group '],
    [/ (?:(?:en|a|al|el|la|del|de|hoyo) )+(?=(?:hoyo )?#?[a-z]?\d|tee|calle|green)/g, ' on '], [/ (?:calle|fairway)(?= |$)/g, ' fairway'],
    [/ (tee|fairway|green) on (?=\d)/g, ' $1 '],
  ],
  zh: [
    [/^ 第/, ' '], [/(?<=\d)(?=\p{Script=Han})|(?<=\p{Script=Han})(?=\d)/gu, ' '], [/(?:已经?)?(?:出发|开球)了?$/, ' off'], [/(?:已经?)?(?:打完|结束|完成|回来)了?$/, ' in'], [/(?:已经?)?(?:离开|走|退场)了?$/, ' left'],
    [/在?(?:转场|中场)$/, ' turn'], [/ (?:号?球?车|号)(?= |在|到|$)/g, ' '], [/在|到|第/g, ' on '], [/号?洞的?/g, ' '], [/果岭/g, ' green '], [/球道/g, ' fairway '], [/发球[台区]|梯台/g, ' tee '],
  ],
};

/**
 * Read a call such as "14 7", "8:30 on 7 green", "davis at the turn" or "14 in".
 * @param {string} text @param {Board} board @param {Course} course @param {string} [lang] "es" understands "14 en el green del 7", "zh" "14号车在7号洞果岭"
 * @returns {RadioCall|RadioProblem}
 */
export function readCall(text, board, course, lang = 'en') {
  const call = (WORDS[lang] ?? []).reduce((s, [words, english]) => s.replace(words, english), ` ${plain(text.slice(0, 200))}`).replace(/ {2,}/g, ' ').trimEnd();
  /** @type {RadioCall['what']} */
  let what = 'seen';
  let who = '', part = /** @type {number|null} */ (null);
  /** Does the group play there? Returns the step, null when it does not. @type {(v: GroupView) => number|null} */
  let step = () => null;
  let nowhere = '';

  const action = ACTIONS.find(([words]) => words.test(call));
  const place = PLACE.exec(call);
  if (action) {
    who = call.replace(action[0], '');
    what = action[1];
  } else if (TURN.test(call)) {
    who = call.replace(TURN, '');
    part = 0;
    step = v => nearest(v, i => i > 0 && v.path[i] % 9 === 0, 0);
    nowhere = 'does not play a second nine';
  } else if (place) {
    who = call.slice(0, place.index).trim() || (place[1] ?? ''); // "green 7" is the Green party on 7
    const word = place[3] ?? (who === place[1] ? null : place[1]);
    if (word) part = PARTS[word[0]];
    const said = place[2].replace(/^0+(?=\d)/, '');
    const holes = course.holes.flatMap((h, k) => (isHole(h.label, said) ? [k] : []));
    if (!holes.length) return { problem: `There is no hole ${said.toUpperCase()} on this course.`, groups: [] };
    step = v => nearest(v, i => holes.includes(v.path[i]), part ?? 0.5);
    nowhere = `does not play hole ${said.toUpperCase()}`;
  }
  who = ` ${who.trim()}`.replace(/\s(is|are|just|have|has|was)$/, '').replace(/^\s(the )*/, '').trim();
  if (!who) return { problem: 'Enter a cart, tee time or name, then the hole, for example "14 7 green".', groups: [] };

  const { named, by } = findGroups(who, board, course);
  if (!named.length) return { problem: `No group today has ${by}.`, groups: [] };
  const out = named.filter(v => canBe(v, what, board.now));
  if (!out.length) return { problem: `${sentence(by)}: ${whyNot(named, what, board.now)}`, groups: [] };

  const fits = what === 'seen' ? out.filter(v => step(v) !== null) : out;
  if (!fits.length) return { problem: `${sentence(by)}: ${out.length === 1 ? 'this group' : 'none of these groups'} ${out.length === 1 ? nowhere : nowhere.replace('does not play', 'plays')}.`, groups: out };
  // Before their tee time they can only be on their first hole.
  const likely = what === 'seen' ? fits.filter(v => step(v) === 0 || v.group.startedAt !== null || v.group.seen.length > 0 || v.group.tee <= board.now) : fits;
  if (!likely.length) return { problem: `${sentence(by)}: this group has not started yet.`, groups: fits };
  if (likely.length > 1) return { problem: `${likely.length} groups fit ${by}. Which one is it?`, groups: likely };
  return { group: likely[0], what, i: what === 'seen' ? step(likely[0]) : null, part };
}

/** Small letters without accents, and only signs that mean something. @param {string} s */
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\d:.#]+/gu, ' ').replace(/\.(?!\d)/g, ' ').replace(/ +/g, ' ').trim();

/** @param {string} s */
const sentence = s => s[0].toUpperCase() + s.slice(1);

/** "7" is also R7 on a course with named nines. @param {string} label @param {string} said */
const isHole = (label, said) => plain(label) === said || (/^\d+$/.test(said) && plain(label).replace(/^\D+/, '') === said);

/**
 * The step nearest to where the group should be now, for holes that are played twice.
 * @param {GroupView} v @param {(i: number) => boolean} fits @param {number} part
 */
function nearest(v, fits, part) {
  /** @type {number|null} */
  let best = null;
  v.path.forEach((_, i) => {
    if (fits(i) && (best === null || Math.abs(i + part - v.pos) < Math.abs(best + part - v.pos))) best = i;
  });
  return best;
}

/**
 * Everybody of the day that the first part of the call can mean. A number is a cart
 * before it is a time, "group 14" can be a name or a cart.
 * @param {string} who @param {Board} board @param {Course} course
 * @returns {{named: GroupView[], by: string}}
 */
function findGroups(who, board, course) {
  if (who.startsWith('group ')) {
    const called = byName(who, board);
    return called.length ? { named: called, by: `the name "${who}"` } : findGroups(who.slice(6), board, course);
  }
  const cart = /^(?:(?:carts?|c|buggy) ?)?#? ?0*(\d{1,3}[a-z]?)$/.exec(who);
  if (cart) {
    const named = board.groups.filter(v => v.group.carts.toLowerCase().split(/[^a-z\d]+/).some(c => c.replace(/^(?:cart|c)?0*(?=\d)/, '') === cart[1]));
    if (named.length || parseClock(who) === null) return { named, by: `cart ${cart[1].toUpperCase()}` };
  }
  const minute = parseClock(who);
  if (minute !== null) {
    const half = /[ap]/.test(who); // "1:10" can be in the afternoon
    const named = board.groups.filter(v => {
      const tee = minuteOfDay(v.group.tee, course.tz);
      return tee === minute || (!half && minute < 720 && tee === minute + 720);
    });
    return { named, by: `the tee time ${who}` };
  }
  return { named: byName(who, board), by: `the name "${who}"` };
}

/**
 * The start of any word counts: "corp" finds Davis Corp, "baker" finds Adams / Baker.
 * A number has to be whole, "team 1" is not Team 12.
 * @param {string} who @param {Board} board
 */
function byName(who, board) {
  const words = (/** @type {string} */ s) => s.replace(/[:.#]/g, ' ').replace(/ +/g, ' ').trim();
  const name = words(who);
  const start = new RegExp(` ${name}${/\d$/.test(name) ? '(?!\\d)' : ''}`, 'u');
  return board.groups.filter(v => name !== '' && [v.group.name, ...v.group.players.split(','), ...(v.group.golfers ?? [])].some(x => start.test(` ${words(plain(x))}`)));
}

/** Can this have happened to the group by now? @param {GroupView} v @param {RadioCall['what']} what @param {number} now */
function canBe(v, what, now) {
  if (v.group.status !== 'booked') return false;
  if (v.group.tee > now + SOON * 60_000) return false;
  if (what === 'start') return v.group.startedAt === null && !v.group.seen.length && v.state !== 'finished';
  if (v.state === 'finished') return v.finishAt > now - JUST_IN * 60_000; // only by the clock, nobody has seen them come in
  return what === 'seen' || v.hole !== null || v.group.tee <= now;
}

/** @param {GroupView[]} named @param {RadioCall['what']} what @param {number} now */
function whyNot(named, what, now) {
  const v = named[0];
  if (named.length > 1) return 'none of these groups is on the course now.';
  if (v.group.status === 'noshow') return 'this group is marked as a no show.';
  if (v.group.status === 'left') return 'this group has left the course.';
  if (v.group.status === 'finished' || v.state === 'finished') return 'this group has finished.';
  if (what === 'start' && v.group.tee <= now) return 'this group has already teed off.';
  return v.group.tee > now ? 'this group has not started yet.' : 'this group is not on the course now.';
}
