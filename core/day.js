// One day at the course as a log of events. The state of the day is always
// computed from the log, so every device that has the same log shows the same
// board, a phone that was out of reception can add its events later, and any
// action can be undone.
// @ts-check

/** @typedef {import('./types.d.ts').Day} Day */
/** @typedef {import('./types.d.ts').DayEvent} DayEvent */

let lastMade = '', count = 0;
/**
 * An id that sorts by creation time, also for several in the same millisecond.
 * Works without HTTPS, unlike crypto.randomUUID.
 */
export function newId(now = Date.now()) {
  const time = now.toString(36).padStart(9, '0');
  count = time === lastMade ? count + 1 : 0;
  lastMade = time;
  const r = crypto.getRandomValues(new Uint8Array(8));
  return time + count.toString(36).padStart(3, '0') + [...r].map(b => (b % 36).toString(36)).join('');
}

/**
 * Fold a log into the state of the day.
 * @param {DayEvent[]} events  in the order they happened, see inOrder()
 * @returns {Day}
 */
export function foldDay(events) {
  // An undo can be undone, and devices may hold the log in a different order.
  /** @type {Map<string, string[]>} */
  const undoneBy = new Map();
  for (const e of events) if (e.type === 'undo') undoneBy.set(e.ref, [...(undoneBy.get(e.ref) ?? []), e.id]);
  /** @type {Map<string, boolean>} */
  const answers = new Map();
  /** An entry is undone when one of its undos stands. The chain can be long, so it is walked and not called. @param {string} first @returns {boolean} */
  const undone = first => {
    const open = [first];
    while (open.length) {
      const id = open[open.length - 1], by = undoneBy.get(id) ?? [];
      if (!answers.has(id)) {
        answers.set(id, false); // two undos that point at each other cancel out
        const next = by.filter(u => !answers.has(u));
        if (next.length) { open.push(...next); continue; }
      }
      answers.set(id, by.some(u => !answers.get(u)));
      open.pop();
    }
    return answers.get(first) === true;
  };
  /** @type {Day} */
  // Without a prototype: a group may be called "constructor".
  const day = { groups: Object.create(null), holds: [], pathOnly: false, paths: [] };
  // A tee sheet often comes when groups are out already. What is then noted about the time before waits for its group.
  /** @type {Map<string, DayEvent[]>} */
  const early = new Map(), added = new Set();
  for (const e of events) {
    if (undone(e.id)) continue;
    if ((e.type === 'group.start' || e.type === 'seen') && !added.has(e.group)) early.set(e.group, [...(early.get(e.group) ?? []), e]);
    apply(day, e);
    if (e.type !== 'group.add') continue;
    added.add(e.group);
    for (const x of early.get(e.group) ?? []) apply(day, x);
    early.delete(e.group);
  }
  for (const g of Object.values(day.groups)) g.seen.sort((a, b) => a.at - b.at);
  return day;
}

/** The order everybody uses: by time, and by id when the times are equal. @param {DayEvent[]} events */
export const inOrder = events => [...events].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** @param {Day} day @param {DayEvent} e */
function apply(day, e) {
  if (e.type === 'group.add') {
    day.groups[e.group] = {
      id: e.group, tee: e.tee, name: e.name, size: e.size, mode: e.mode, route: e.route,
      from: e.from ?? 0, carts: e.carts ?? '', note: e.note ?? '', status: 'booked', startedAt: null, finishedAt: null,
      seen: [], calls: [], tracker: null,
    };
    return;
  }
  if (e.type === 'hold.start') {
    if (!day.holds.some(h => h.to === null)) day.holds.push({ from: e.at, to: null, reason: e.reason ?? '' });
    return;
  }
  if (e.type === 'hold.end') {
    const open = day.holds.find(h => h.to === null);
    if (open) open.to = Math.max(e.at, open.from);
    return;
  }
  if (e.type === 'tracker.take') {
    for (const g of Object.values(day.groups)) if (g.tracker === e.tracker) g.tracker = null;
    return;
  }
  if (e.type === 'paths') {
    const open = day.paths.find(p => p.to === null);
    if (open && !e.only) open.to = e.at;
    // Whoever presses it the first time means the whole day so far.
    if (!open && e.only) day.paths.push({ from: day.paths.length ? e.at : 0, to: null });
    day.pathOnly = e.only;
    return;
  }
  if (e.type === 'undo') return;

  const g = day.groups[e.group];
  if (!g) return; // the group was removed on another device
  switch (e.type) {
    case 'group.edit': Object.assign(g, e.patch); break;
    case 'group.remove': delete day.groups[e.group]; break;
    case 'group.start': g.startedAt = e.at; g.status = 'booked'; break;
    case 'group.finish': g.status = 'finished'; g.finishedAt = e.at; break;
    case 'group.leave': g.status = 'left'; g.finishedAt = e.at; break;
    case 'group.noshow': g.status = 'noshow'; break;
    case 'group.reopen': g.status = 'booked'; g.finishedAt = null; break;
    case 'seen': g.seen.push({ at: e.at, i: e.i, part: e.part ?? null, src: e.src }); break;
    case 'call.sent': g.calls.push({ at: e.at, kind: 'sent', by: e.by }); break;
    case 'call.visit': g.calls.push({ at: e.at, kind: 'visit', outcome: e.outcome, by: e.by }); break;
    case 'call.snooze': g.calls.push({ at: e.at, kind: 'snooze', until: e.until, by: e.by }); break;
    case 'tracker.give':
      for (const other of Object.values(day.groups)) if (other.tracker === e.tracker) other.tracker = null;
      g.tracker = e.tracker;
      break;
  }
}

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const OUTCOMES = ['talked', 'helped', 'reason', 'waved', 'skipped', 'missed'];
const SOURCES = ['tracker', 'phone', 'marshal', 'shop'];
const FAR = 4102444800000; // the year 2100

/**
 * Check an event that came from a file or over the network and return a clean copy.
 * Unknown fields are dropped. Throws when the event cannot be trusted.
 * @param {any} raw
 * @returns {DayEvent}
 */
export function checkEvent(raw) {
  const fail = (/** @type {string} */ why) => { throw new Error(`Event rejected: ${why}`); };
  const id = (/** @type {unknown} */ v, /** @type {string} */ what) => (typeof v === 'string' && ID.test(v) ? v : fail(`${what} is not valid`));
  const ms = (/** @type {unknown} */ v, /** @type {string} */ what) => (typeof v === 'number' && v > 0 && v < FAR ? Math.round(v) : fail(`${what} is not a time`));
  const int = (/** @type {unknown} */ v, /** @type {number} */ lo, /** @type {number} */ hi, /** @type {string} */ what) =>
    (Number.isInteger(v) && /** @type {number} */ (v) >= lo && /** @type {number} */ (v) <= hi ? /** @type {number} */ (v) : fail(`${what} is out of range`));
  const text = (/** @type {unknown} */ v, /** @type {number} */ max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
  const one = (/** @type {unknown} */ v, /** @type {string[]} */ list, /** @type {string} */ what) => (list.includes(/** @type {string} */ (v)) ? v : fail(`${what} is not known`));

  if (!raw || typeof raw !== 'object') fail('not an object');
  /** @type {any} */
  const e = { id: id(raw.id, 'id'), at: ms(raw.at, 'at'), type: raw.type };
  if (raw.by) e.by = text(raw.by, 40);

  const booking = (/** @type {any} */ from, /** @type {any} */ to, /** @type {boolean} */ partial) => {
    const has = (/** @type {string} */ k) => !partial || k in from;
    if (has('tee')) to.tee = ms(from.tee, 'tee');
    if (has('name')) to.name = text(from.name, 80);
    if (has('size')) to.size = int(from.size, 1, 8, 'size');
    if (has('mode')) to.mode = one(from.mode, ['cart', 'walk'], 'mode');
    if (has('route')) to.route = text(from.route, 24);
    if ('from' in from) to.from = int(from.from, 0, 71, 'from');
    if ('carts' in from) to.carts = text(from.carts, 24);
    if ('note' in from) to.note = text(from.note, 200);
  };

  switch (raw.type) {
    case 'group.add': e.group = id(raw.group, 'group'); booking(raw, e, false); break;
    case 'group.edit':
      e.group = id(raw.group, 'group');
      e.patch = {};
      if (raw.patch && typeof raw.patch === 'object') booking(raw.patch, e.patch, true);
      break;
    case 'group.remove': case 'group.start': case 'group.finish': case 'group.leave':
    case 'group.noshow': case 'group.reopen': case 'call.sent':
      e.group = id(raw.group, 'group'); break;
    case 'seen':
      e.group = id(raw.group, 'group');
      e.i = int(raw.i, 0, 71, 'hole');
      e.part = raw.part == null ? null : (typeof raw.part === 'number' && raw.part >= 0 && raw.part <= 1 ? raw.part : fail('part is out of range'));
      e.src = one(raw.src, SOURCES, 'source');
      break;
    case 'call.visit': e.group = id(raw.group, 'group'); e.outcome = one(raw.outcome, OUTCOMES, 'outcome'); break;
    case 'call.snooze': e.group = id(raw.group, 'group'); e.until = ms(raw.until, 'until'); break;
    case 'tracker.give': e.group = id(raw.group, 'group'); e.tracker = id(raw.tracker, 'tracker'); break;
    case 'tracker.take': e.tracker = id(raw.tracker, 'tracker'); break;
    case 'hold.start': e.reason = text(raw.reason, 60); break;
    case 'hold.end': break;
    case 'paths': e.only = raw.only === true; break;
    case 'undo': e.ref = id(raw.ref, 'ref'); break;
    default: fail('type is not known');
  }
  return e;
}

/**
 * Take booking names and notes out of a day that is old enough. Times stay, so reports still work.
 * @param {DayEvent[]} events
 * @returns {DayEvent[]}
 */
export function eraseNames(events) {
  return events.map(e => {
    if (e.type === 'group.add') return { ...e, name: '', note: '' };
    if (e.type === 'group.edit') {
      const patch = { ...e.patch };
      if ('name' in patch) patch.name = '';
      if ('note' in patch) patch.note = '';
      return { ...e, patch };
    }
    return e;
  });
}
