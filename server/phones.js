// Golfers who let the pro shop see their phone, for one round. They scan a code,
// say which tee time is theirs, and the page in their browser sends its position.
// A phone gets a key of its own that can do nothing else. The server keeps the
// latest position of each phone in its memory and never on a disk, no trail and no
// name, and forgets it when the round is over, when the golfer stops, or when the
// pro shop says so.
// @ts-check
import { newId } from '../core/day.js';
import { distance, nearestHole } from '../core/geo.js';
import { isMapped, isOnCourse, endOf, openTimes, roundFor } from '../core/round.js';
import { HOUR, MINUTE, stoppedBetween } from '../core/time.js';
import { logOf, moved, partyFor, stopsOf, todayAt } from './follow.js';
import { BODY, Refusal, TOO_MANY, hashOf, json, newKey, readText, tries } from './http.js';

/** @typedef {import('../core/types.d.ts').LonLat} LonLat */
/** @typedef {import('./app.js').Call} Call */
/** @typedef {import('./data.js').Data} Data */
/** @typedef {import('./data.js').Phone} Phone */

/** Name of the setting with the code on the poster. Without one, sharing is switched off. */
const CODE = 'join';
/** Phones in one group. Eight is the largest group. */
const PER_GROUP = 8;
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
const OVER = 'Your round is over. Your position is deleted.';

// The pro shop

/** @param {Call} call */
export const readCode = ({ data }) => ({ code: data.meta(CODE) });

/** A new code. The one on the old poster stops working, phones that are connected stay. @param {Call} call */
export function renewCode({ data }) {
  const code = newKey().slice(0, 16);
  data.setMeta(CODE, code);
  return { code };
}

/** @param {Call} call */
export function closeCode({ data }) {
  data.transaction(() => {
    data.setMeta(CODE, null);
    for (const { group } of data.phones()) data.deleteParty(group);
  });
  return { ok: true };
}

/** Disconnect the phones of a group. @param {Call} call */
export function dropPhones({ data, id }) {
  data.transaction(() => data.deleteParty(id));
  return { ok: true };
}

// The golfer

/** With a code: which tee times are there. With a code and a group: connect. @param {Call} call */
export async function openRound(call) {
  const { data, now } = call, body = await readJson(call), code = data.meta(CODE);
  if (code === null || typeof body.code !== 'string' || await hashOf(body.code) !== await hashOf(String(code))) {
    throw tries(call) ? new Refusal(404, 'This code is not valid any more. Ask in the pro shop.') : new Refusal(429, TOO_MANY);
  }
  const { course } = data.course();
  if (!course || !isMapped(course)) throw new Refusal(409, 'The pro shop has no map of this course yet.');
  const day = logOf(data, todayAt(data, now)), times = openTimes(course, day, now);
  if (body.group === undefined) return { course: course.name, color: course.brand?.color ?? null, logo: course.brand?.logo ?? null, tz: course.tz, times };
  if (!times.some(t => t.id === body.group)) throw new Refusal(409, 'This group is not on the course today, or its round is over.');
  const group = day.groups[body.group], key = newKey(), hash = await hashOf(key);
  data.transaction(() => {
    const others = data.phones().filter(p => p.group === group.id);
    if (others.length >= PER_GROUP) {
      // The code is public. Phones that only take up the places must not keep golfers out.
      const idle = others.filter(p => now - (p.at ?? p.joined) > (p.at === null ? NEVER : FORGOTTEN)).sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.joined - b.joined)[0];
      if (!idle) throw new Refusal(409, 'All phones of this group are connected already.');
      forget(data, idle);
    }
    data.savePhone({ hash, id: newId(now), group: group.id, joined: now, start: group.startedAt ?? group.tee, until: endOf(course, group), at: null, point: null, still: null, known: false });
  });
  return json({ key, ...roundFor(course, group, day.holds, now) }, 201);
}

/** The page was opened again. @param {Call} call */
export async function readRound(call) {
  const phone = await phoneOf(call), { course } = call.data.course();
  const day = logOf(call.data, todayAt(call.data, call.now)), group = day.groups[phone.group];
  if (!course || !group) throw new Refusal(410, OVER);
  return roundFor(course, group, day.holds, call.now);
}

/** @param {Call} call */
export async function leaveRound(call) {
  const phone = await phoneOf(call);
  call.data.transaction(() => forget(call.data, phone));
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
    let phone = data.phoneByHash(hash), party = phone && (data.party(phone.group) ?? begin(data, phone.group, now));
    if (!course || !phone || !party?.job) return null;
    const { group } = phone, { mark } = party.job, stops = stopsOf(data, now);
    const tracked = data.trackers().some(t => t.group === group && t.fix && now - t.fix.at < SILENT);
    for (const { at, point, accuracy } of points) {
      // From before the phone was connected it is a made-up story, or none of our business.
      if (at < phone.joined || at <= (phone.at ?? 0) || !isOnCourse(course.holes, point)) continue;
      /** @type {boolean} */
      const stays = phone.still !== null && (distance(phone.still.point, point) < STAYS || (beside(course, point) > FAR && beside(course, phone.still.point) > FAR));
      phone = { ...phone, at, point, still: stays ? phone.still : { at, point } };
      data.savePhone(phone);
      const lead = introduce(data, group, phone.hash, party.lead), mine = /** @type {Phone} */ (data.phoneByHash(hash));
      // A tracker of the course goes first, while it knows where it is. Otherwise one phone leads: the
      // others stand somewhere else on the same hole, and in one line they would look like jumps.
      phone = mine;
      const patience = lead === null || lead.id === mine.id || (mine.known && !lead.known) ? 0 : mine.known ? SILENT : FORGOTTEN;
      if (tracked || !party.job || at - (party.heardAt ?? 0) < patience) continue;
      party = { ...moved(data, party, party.job, { at, point, accuracy }, now), lead: phone.id, heardAt: at };
    }
    if (!party.job) { data.deleteParty(group); return null; } // that was the last putt
    data.savePhone(phone);
    data.saveParty(party);
    const stopped = stoppedBetween(stops, phone.start, now);
    if (now > party.due + stopped && hasStopped(course, phone, stops)) { forget(data, phone); return null; }
    return { until: phone.until + stopped, stopped, stop: stops.find(h => h.to === null)?.reason ?? null, mark };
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
  const party = data.party(phone.group);
  if (!data.phones().some(p => p.group === phone.group)) data.deleteParty(phone.group);
  else if (party?.lead === phone.id) data.saveParty({ ...party, lead: null, heardAt: null, fix: null });
}

/** Phones that were never told that the round is over, because they went dark or home. @param {Data} data @param {number} now */
export function endRounds(data, now) {
  const all = data.phones(), stops = all.length ? stopsOf(data, now) : [];
  const late = all.filter(p => {
    const stopped = stoppedBetween(stops, p.start, now), heard = p.at ?? p.joined;
    // A storm ends the day, everybody goes home, and nobody says that play goes on. Then the time of the stop counts as well, or this would never end.
    if (stops.some(h => h.to === null) && p.until < now && now - heard > GONE) return true;
    return p.until + stopped < now || (now > (data.party(p.group)?.due ?? Infinity) + stopped && now - heard - stoppedBetween(stops, heard, now) > GONE);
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
