// Golfers who check in with their phone, for one round. They scan the code in the
// pro shop, which is the same for everybody and every day. The page in their browser
// shows a number and sends its position, and the pro shop says whose number that is.
// A phone gets a key of its own that can do nothing else. The server keeps the
// latest position of each phone in its memory and never on a disk, and no trail. It
// forgets the phone and its name when the round is over, when the golfer stops, or
// when the pro shop says so.
// @ts-check
import { newId } from '../core/day.js';
import { distance, nearestHole } from '../core/geo.js';
import { LOOSE, dueOf, endOf, isMapped, isOnCourse, looseGroup, openTimes, roundFor } from '../core/round.js';
import { HOUR, MINUTE, stoppedBetween } from '../core/time.js';
import { giveOut, logOf, moved, partyFor, stopsOf, todayAt } from './follow.js';
import { BODY, Refusal, TOO_MANY, hashOf, json, newKey, readText, tries, words } from './http.js';

/** @typedef {import('../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('./app.js').Call} Call */
/** @typedef {import('./data.js').Data} Data */
/** @typedef {import('./data.js').Phone} Phone */

/** Name of the setting with the code on the poster. Without one, sharing is switched off. */
const CODE = 'join';
/** Phones in one group. Eight is the largest group. */
const PER_GROUP = 8;
/** Phones that nobody has named yet. The code hangs on the wall, so somebody could play with it. */
const WAITING = 60;
/** Phones show a number of two digits, and it does not come back soon. */
const NUMBERS = 99, NUMBER = 'number';
/** Letters of a name. */
const NAME = 60;
/** A phone without a name that never said where it is, or has been silent for so long, was somebody who tried the code at home. */
const NOBODY = 3 * HOUR;
/** Positions in one message, for a phone that had no signal for a while. */
const MOST = 20;
/** Another phone of the group takes over when the leading one was silent this long. By then core/locate.js no longer cares how the last one moved. */
const SILENT = 3 * MINUTE;
/** The code is public, and golfers of one group are together. So a phone counts as theirs when it was within so many metres of the first one at about the same time, and no longer when it is that far away. */
const TOGETHER = 150, APART = 300, AT_ONCE = 2 * MINUTE;
/** A phone that never said anything this long after it connected, or nothing for so long, makes room for another when its group is full. */
const NEVER = 2 * MINUTE, FORGOTTEN = 20 * MINUTE;
/**
 * Golfers who look at the page once per hole are rarely seen on the last green. So once the round should be
 * over, a phone has stopped playing when it stays about where it is for ten minutes beside the course, as in
 * the clubhouse, or much longer on it, where groups can have to wait. The same when it says nothing any more.
 */
const STAYS = 40, BESIDE = 40, FAR = 100, STAYED = 10 * MINUTE, PARKED = 45 * MINUTE, GONE = HOUR;
const OVER = 'Your round is over. Your position is deleted.', OVER_GROUP = 'This group is not on the course today, or its round is over.';

// The pro shop

/** @param {{data: Data}} call */
export const readCode = ({ data }) => ({ code: data.meta(CODE) });

/** A new code. The one on the old poster stops working, phones that are connected stay. @param {Call} call */
export function renewCode({ data }) {
  const code = newKey().slice(0, 16);
  data.setMeta(CODE, code);
  data.ring();
  return { code };
}

/** @param {Call} call */
export function closeCode({ data }) {
  data.transaction(() => {
    data.setMeta(CODE, null);
    for (const phone of data.phones()) forget(data, phone);
  });
  data.ring();
  return { ok: true };
}

/** Disconnect one phone, all phones of a group, or with "waiting" all that have no name yet. @param {Call} call */
export function dropPhones({ data, id }) {
  data.transaction(() => {
    if (id === 'waiting') { for (const p of data.phones()) if (p.group === null) forget(data, p); return; }
    const phone = data.phones().find(p => p.id === id);
    if (phone) forget(data, phone); else data.deleteParty(id);
  });
  data.ring();
  return { ok: true };
}

/** Say whose phone it is, and which group they play in. Also to correct that later. @param {Call} call */
export async function placePhone(call) {
  const { data, now, id } = call, body = await readJson(call), { course } = data.course();
  const day = logOf(data, todayAt(data, now)), group = day.groups[body.group], name = words(body.name, NAME);
  // The staff may check somebody in hours before the tee time, but not for a round that is long over.
  if (!course || group?.status !== 'booked' || now > endOf(course, group) + stoppedBetween(day.holds, group.startedAt ?? group.tee, now)) throw new Refusal(409, OVER_GROUP);
  data.transaction(() => {
    const phone = data.phones().find(p => p.id === id);
    if (!phone) throw new Refusal(404, 'This phone is no longer connected.');
    if (phone.group === group.id) { data.savePhone({ ...phone, name }); return; }
    makeRoom(data, group.id, now);
    if (phone.group !== null) takeBack(data, phone, now);
    // The pro shop has said so. Nobody has to find out whether they are together.
    data.savePhone({ ...phone, name, group: group.id, start: group.startedAt ?? group.tee, until: endOf(course, group), still: null, known: true });
  });
  data.ring();
  return { ok: true };
}

// The golfer

/**
 * With the code: which course is this. With `join`: check in. The pro shop can also show a code
 * for one group, then the phone belongs to it at once.
 * @param {Call} call
 */
export async function openRound(call) {
  // Everything that takes time comes first. From the check of the code on, nobody else gets a turn.
  const { data, now } = call, body = await readJson(call), key = newKey(), hash = await hashOf(key), sent = await hashOf(String(body.code)), right = await hashOf(String(data.meta(CODE))), code = data.meta(CODE);
  if (code === null || typeof body.code !== 'string' || sent !== right) {
    throw tries(call) ? new Refusal(404, 'This code is no longer valid. Ask at the golf shop.') : new Refusal(429, TOO_MANY);
  }
  const { course } = data.course();
  if (!course || !isMapped(course)) throw new Refusal(409, 'This course does not have a map yet.');
  const day = logOf(data, todayAt(data, now)), own = body.group === undefined ? null : day.groups[body.group] ?? null;
  const time = body.group === undefined ? null : openTimes(course, day, now).find(t => t.id === body.group);
  if (time === undefined) throw new Refusal(409, OVER_GROUP);
  if (body.join !== true) return { course: course.name, color: course.brand?.color ?? null, logo: course.brand?.logo ?? null, tz: course.tz, time };

  const group = own ?? looseGroup(course, now), name = words(body.name, NAME);
  const number = data.transaction(() => {
    if (own) makeRoom(data, own.id, now); else clearWaiting(data);
    const used = new Set(data.phones().map(p => p.number));
    let next = Number(data.meta(NUMBER) ?? 0);
    do next = (next % NUMBERS) + 1; while (used.has(next) && used.size < NUMBERS);
    data.setMeta(NUMBER, next);
    data.savePhone({ hash, id: newId(now), number: next, name, group: own?.id ?? null, joined: now, start: group.startedAt ?? group.tee, until: endOf(course, group), at: null, point: null, still: null, known: false, from: call.address });
    return next;
  });
  data.ring();
  return json({ key, number, name, ...roundFor(course, group, day.holds, now) }, 201);
}

/** A group is full with eight phones. The code hangs on the wall, and phones that only take up the places must not keep golfers out. @param {Data} data @param {string} group @param {number} now */
function makeRoom(data, group, now) {
  const others = data.phones().filter(p => p.group === group);
  if (others.length < PER_GROUP) return;
  const idle = others.filter(p => now - (p.at ?? p.joined) > (p.at === null ? NEVER : FORGOTTEN)).sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.joined - b.joined)[0];
  if (!idle) throw new Refusal(409, 'All phones for this group are already connected.');
  forget(data, idle);
}

/** The same for phones that wait for a name: the oldest one from the address with the most of them goes, whether it is silent or not. @param {Data} data */
function clearWaiting(data) {
  const waiting = data.phones().filter(p => p.group === null);
  if (waiting.length < WAITING) return;
  const from = Map.groupBy(waiting, p => p.from ?? ''), most = [...from.values()].sort((a, b) => b.length - a.length)[0];
  forget(data, most.sort((a, b) => a.joined - b.joined || a.number - b.number)[0]);
}

/** The page was opened again. @param {Call} call */
export async function readRound(call) {
  const phone = await phoneOf(call), { course } = call.data.course();
  const day = logOf(call.data, todayAt(call.data, call.now));
  const group = !course ? null : phone.group === null ? looseGroup(course, phone.joined) : day.groups[phone.group];
  if (!course || !group) throw new Refusal(410, OVER);
  return { number: phone.number, name: phone.name, ...roundFor(course, group, day.holds, call.now) };
}

/** @param {Call} call */
export async function leaveRound(call) {
  const phone = await phoneOf(call);
  call.data.transaction(() => forget(call.data, phone));
  call.data.ring();
  return { ok: true };
}

/**
 * Where the phone is. Answers with the end of the round, whether play is stopped, and a mark that
 * changes with the tee time and the holes. It does not say where the group is: whoever has the
 * code could ask.
 * @param {Call} call
 */
export async function takeHere(call) {
  const { data, now } = call, body = await readJson(call), { hash } = await phoneOf(call), { course } = data.course();
  const points = (Array.isArray(body.points) ? body.points.slice(-MOST) : []).map(p => pointFrom(p, now)).filter(p => p !== null).sort((a, b) => a.at - b.at);
  const answer = data.transaction(() => {
    let phone = data.phoneByHash(hash);
    if (!course || !phone) return null;
    if ((phone.denied ?? false) !== (body.denied === true)) { data.savePhone(phone = { ...phone, denied: body.denied === true }); data.ring(); }
    const { group } = phone, stops = stopsOf(data, now), stopped = stoppedBetween(stops, phone.start, now);
    const tell = (/** @type {string} */ mark) => ({ until: /** @type {Phone} */ (phone).until + stopped, stopped, stop: stops.find(h => h.to === null)?.reason ?? null, mark });
    let party = group === null ? null : data.party(group) ?? begin(data, group, now);
    if (group !== null && !party?.job) return null;
    for (const { at, point, accuracy } of points) {
      // From before the phone was connected it is a made-up story, or none of our business.
      if (at < phone.joined || at <= (phone.at ?? 0) || !isOnCourse(course.holes, point)) continue;
      /** @type {boolean} */
      const stays = phone.still !== null && (distance(phone.still.point, point) < STAYS || (beside(course, point) > FAR && beside(course, phone.still.point) > FAR));
      phone = { ...phone, at, point, still: stays ? phone.still : { at, point } };
      data.savePhone(phone);
      if (group === null || !party) continue; // nobody has said yet whose phone this is. It is a dot on the map
      const lead = introduce(data, group, phone.hash, party.lead), mine = /** @type {Phone} */ (data.phoneByHash(hash));
      // One phone leads: the others stand somewhere else on the same hole, and in one line they would look like jumps.
      phone = mine;
      const patience = lead === null || lead.id === mine.id || (mine.known && !lead.known) ? 0 : mine.known ? SILENT : FORGOTTEN;
      if (!party.job || at - (party.heardAt ?? 0) < patience) continue;
      const next = moved(data, party, party.job, { at, point, accuracy }, now), { id } = phone;
      party = { ...next, wrote: next.wrote.map(w => (w.phone === null ? { ...w, phone: id } : w)), lead: id, heardAt: at };
    }
    if (group === null || !party) {
      // Nobody has said who this is, but the round of such a golfer ends as well.
      if (now > dueOf(course, looseGroup(course, phone.joined)) + stopped && hasStopped(course, phone, stops)) { forget(data, phone); return null; }
      return tell(LOOSE);
    }
    if (!party.job) { data.deleteParty(group); return null; } // that was the last putt
    data.savePhone(phone);
    data.saveParty(party);
    if (now > party.due + stopped && hasStopped(course, phone, stops)) { forget(data, phone); return null; }
    return tell(party.job.mark);
  });
  if (!answer) throw new Refusal(410, OVER);
  return answer;
}

/**
 * Finds out which phones of a group are together with its first one. Returns the one that leads.
 * @param {Data} data @param {string} group @param {string} hash  of the phone that has just spoken @param {string|null} lead
 */
function introduce(data, group, hash, lead) {
  const all = data.phones().filter(p => p.group === group), first = all.reduce((a, b) => (b.joined < a.joined ? b : a));
  if (!first.known) data.savePhone({ ...first, known: true });
  const me = /** @type {Phone} */ (data.phoneByHash(hash));
  for (const { hash: other } of all) {
    const it = /** @type {Phone} */ (data.phoneByHash(other)), now = /** @type {Phone} */ (data.phoneByHash(hash));
    if (other === hash || !it.point || !me.point || Math.abs((it.at ?? 0) - (me.at ?? 0)) > AT_ONCE) continue;
    const far = distance(it.point, me.point);
    if (it.known !== now.known && far < TOGETHER) data.savePhone({ ...(it.known ? now : it), known: true });
    if (it.known && now.known && far > APART && [it.id, now.id].includes(first.id)) data.savePhone({ ...(it.id === first.id ? now : it), known: false });
  }
  return data.phones().find(p => p.id === lead) ?? null;
}

/** Metres to the nearest line of play. @param {import('../core/types.d.ts').Course} course @param {LonLat} point */
const beside = (course, point) => nearestHole(course.holes, point)?.metres ?? 0;

/** @param {import('../core/types.d.ts').Course} course @param {Phone} phone @param {import('../core/types.d.ts').Hold[]} stops  waiting for the end of a storm does not count */
function hasStopped(course, { at, point, still }, stops) {
  if (!still || !point || !at) return false;
  const stays = at - still.at - stoppedBetween(stops, still.at, at);
  return stays >= PARKED || (stays >= STAYED && beside(course, still.point) > BESIDE && beside(course, point) > BESIDE);
}

/** The phones of a group say something for the first time, or for the first time since the server started. @param {Data} data @param {string} id @param {number} now */
function begin(data, id, now) {
  const { course } = data.course(), day = logOf(data, todayAt(data, now)), group = day.groups[id];
  return course && group?.status === 'booked' ? partyFor(course, group, day.holds) : null;
}

/** Forget one phone, and what the group's position owes to it. @param {Data} data @param {Phone} phone */
function forget(data, phone) {
  data.deletePhone(phone.hash);
  if (phone.group !== null) unlead(data, phone);
}

/** The group goes on without this phone. @param {Data} data @param {Phone} phone */
function unlead(data, { id, hash, group }) {
  if (group === null) return;
  const party = data.party(group);
  if (!data.phones().some(p => p.group === group && p.hash !== hash)) data.deleteParty(group);
  else if (party?.lead === id) data.saveParty({ ...party, lead: null, heardAt: null, fix: null });
}

/** The phone was in the wrong group. What it has said about that group was never true, so it leaves the log again. @param {Data} data @param {Phone} phone @param {number} now */
function takeBack(data, phone, now) {
  const today = todayAt(data, now), wrote = data.party(/** @type {string} */ (phone.group))?.wrote.filter(w => w.phone === phone.id) ?? [];
  unlead(data, phone);
  if (!wrote.length) return;
  data.append(today, wrote.map(w => ({ id: newId(now), at: now, type: 'undo', ref: w.event })), null);
  data.savePhone({ ...phone, group: null }); // or giveOut() would still count it there
  const party = data.party(/** @type {string} */ (phone.group));
  if (party?.job) data.saveParty({ ...party, job: { ...party.job, state: null, turn: null, doubt: null } }); // the others begin again where the log says
  giveOut(data, logOf(data, today));
}

/** Phones that were never told that the round is over, because they went dark or home. @param {Data} data @param {number} now */
export function endRounds(data, now) {
  const all = data.phones(), stops = all.length ? stopsOf(data, now) : [];
  const late = all.filter(p => {
    const stopped = stoppedBetween(stops, p.start, now), heard = p.at ?? p.joined;
    // After a restart it is not known when a phone was heard, so it gets the time once more.
    if (p.group === null && now - Math.max(heard, data.startedAt) - stoppedBetween(stops, heard, now) > NOBODY) return true;
    // A storm ends the day, everybody goes home, and nobody says that play goes on. Then the time of the stop counts as well, or this would never end.
    if (stops.some(h => h.to === null) && p.until < now && now - heard > GONE) return true;
    return p.until + stopped < now || (now > ((p.group === null ? null : data.party(p.group))?.due ?? Infinity) + stopped && now - heard - stoppedBetween(stops, heard, now) > GONE);
  });
  if (late.length) data.transaction(() => late.forEach(p => forget(data, p)));
}

/** `ago` and not a time, because the clocks of phones can be wrong. @param {any} p @param {number} now @returns {{at: number, point: LonLat, accuracy: number|null}|null} */
function pointFrom(p, now) {
  const { ago, lon, lat, accuracy } = p ?? {};
  const fine = [ago, lon, lat].every(Number.isFinite) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90 && ago >= 0 && ago < 6 * HOUR;
  return fine ? { at: Math.round(now - ago), point: [Number(lon.toFixed(6)), Number(lat.toFixed(6))], accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null } : null;
}

/** @param {Call} call @returns {Promise<Phone>} */
async function phoneOf(call) {
  const key = /^Bearer (\S+)$/i.exec(call.request.headers.get('authorization') ?? '')?.[1];
  const phone = key ? call.data.phoneByHash(await hashOf(key)) : null;
  // A phone whose round is over has no entry any more. Nobody can guess such a key, so there is no limit on
  // tries here: phones on the Wi-Fi of the club share one address, and would not hear that it is over.
  if (!phone) throw new Refusal(410, OVER);
  return phone;
}

/** @param {Call} call @returns {Promise<Record<string, any>>} */
async function readJson({ request }) {
  try { const body = JSON.parse(await readText(request, BODY / 16) || '{}'); return body && typeof body === 'object' ? body : {}; } catch (error) {
    if (error instanceof Refusal) throw error;
    throw new Refusal(400, 'The request could not be read. It has to be JSON.');
  }
}
