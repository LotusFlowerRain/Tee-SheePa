// The server behind docs/api.md: links with keys, the shared log of the day, the
// course, and the phones of golfers. A plain function from a request to an
// answer, with nothing in it that only runs on Node or only on Cloudflare.
// @ts-check
import { checkForeignEvent, makeBackup, readBackup } from '../core/backup.js';
import { checkCourse } from '../core/course.js';
import { eraseNames, foldDay, newId } from '../core/day.js';
import { HOUR, MINUTE, addDays, minuteOfDay } from '../core/time.js';
import { EVENTS_PER_DAY, giveOut, logOf, todayAt } from './follow.js';
import { closeCode, dropPhones, endRounds, leaveRound, openRound, placePhone, readCode, readRound, renewCode, takeHere } from './phones.js';
import { BODY, MB, NO_KEY, Refusal, TOO_MANY, hashOf, json, newKey, readText, tries, words } from './http.js';

/** @typedef {import('../core/types.d.ts').DayEvent} DayEvent */
/** @typedef {import('./data.js').Data} Data */
/** @typedef {import('./data.js').Link} Link */
/** @typedef {import('./data.js').Role} Role */

/** What the platform provides. `address` is the client's, for the limit on wrong keys. `erase` deletes a course from the shared server. @typedef {{data: Data, now: () => number, version: string, address: string, erase?: () => Promise<void>}} Env */
/** One request on its way through. @typedef {{request: Request, url: URL, data: Data, now: number, version: string, address: string, erase?: () => Promise<void>, link: Link, id: string}} Call */

const RESTORE = 20 * MB;
/** On the shared server, where one course must not take the room of the others. In days, and in bytes for a whole backup. */
const HOSTED_BACK = 14, HOSTED_AHEAD = 60, HOSTED_RESTORE = 6 * MB;
const EVENTS_PER_REQUEST = 500;
/** Milliseconds a question may stay open until somebody checks in. Networks cut a silent connection after half a minute or more. */
const OPEN_FOR = 25_000;
/** @type {Record<string, Role[]>} */
const ROLES = { manager: ['manager'], shop: ['manager', 'shop'], writers: ['manager', 'shop', 'marshal'], all: ['manager', 'shop', 'marshal', 'display'] };
const MARSHAL_MAY = /^(seen|group\.(start|finish|leave|noshow|reopen)|call\..+|hold\..+|undo)$/;

/** Who may send what. A path may end in the id of what it is about. null: no key needed. @type {[string, RegExp, Role[]|null, (call: Call) => unknown][]} */
const ROUTES = [
  ['GET', /^\/api\/hello$/, null, hello],
  ['POST', /^\/api\/claim$/, null, claim],
  ['GET', /^\/api\/sync$/, ROLES.all, sync],
  ['POST', /^\/api\/events$/, ROLES.writers, postEvents],
  ['PUT', /^\/api\/course$/, ROLES.manager, putCourse],
  ['DELETE', /^\/api\/course$/, ROLES.manager, eraseCourse],
  ['GET', /^\/api\/days$/, ROLES.all, call => ({ days: call.data.days() })],
  ['DELETE', /^\/api\/days\/([^/]+)$/, ROLES.manager, deleteDay],
  ['GET', /^\/api\/links$/, ROLES.manager, call => ({ links: call.data.links().map(l => shown(l, call.link)) })],
  ['POST', /^\/api\/links$/, ROLES.manager, postLink],
  ['DELETE', /^\/api\/links\/([^/]+)$/, ROLES.manager, deleteLink],
  // Golfers' phones, see server/phones.js. The first four check a code or a key of their own.
  ['POST', /^\/api\/round$/, null, openRound],
  ['GET', /^\/api\/round$/, null, readRound],
  ['DELETE', /^\/api\/round$/, null, leaveRound],
  ['POST', /^\/api\/round\/here$/, null, takeHere],
  ['GET', /^\/api\/phones$/, ROLES.writers, readCode],
  ['POST', /^\/api\/phones$/, ROLES.manager, renewCode],
  ['DELETE', /^\/api\/phones$/, ROLES.manager, closeCode],
  ['PUT', /^\/api\/phones\/([^/]+)$/, ROLES.shop, placePhone],
  ['DELETE', /^\/api\/phones\/([^/]+)$/, ROLES.shop, dropPhones],
  ['GET', /^\/api\/bell$/, ROLES.shop, bell],
  ['GET', /^\/api\/backup$/, ROLES.manager, backup],
  ['POST', /^\/api\/restore$/, ROLES.manager, restore],
];

/**
 * Answer one request.
 * @param {Request} request @param {Env} env
 * @returns {Promise<Response>}
 */
export async function handle(request, env) {
  const response = await respond(request, env);
  // Read what was sent even when it was refused: a browser takes the answer only after it has sent everything.
  if (request.body && !request.bodyUsed) await readText(request, 0).catch(() => {});
  return response;
}

/** @param {Request} request @param {Env} env @returns {Promise<Response>} */
async function respond(request, env) {
  const url = new URL(request.url);
  try {
    if (request.method === 'OPTIONS') return preflight();
    return await answer(request, url, env);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: 'The server could not do this. Try again in a minute.' }, 500);
  }
}

/** A browser asks first when the page comes from another address. */
function preflight() {
  return new Response(null, {
    status: 204,
    headers: {
      'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, DELETE',
      'access-control-allow-headers': 'authorization, content-type, x-ask', 'access-control-max-age': '7200',
    },
  });
}

/** @param {Request} request @param {URL} url @param {Env} env */
async function answer(request, url, env) {
  const here = ROUTES.filter(([, path]) => path.test(url.pathname));
  const route = here.find(([method]) => method === request.method);
  if (!route) throw here.length ? new Refusal(405, 'This address does not take that kind of request.') : new Refusal(404, 'There is nothing at this address.');
  const [, path, roles, run] = route;
  const now = env.now();
  optional(() => tidy(env.data, now));
  /** @type {Call} */
  const call = { ...env, now, request, url, link: NOBODY, id: decoded(path.exec(url.pathname)?.[1] ?? '') };
  if (roles) {
    call.link = await identify(call);
    if (!roles.includes(call.link.role)) throw new Refusal(403, 'Your access link does not permit this. Ask your manager.');
  }
  const body = await run(call);
  return body instanceof Response ? body : json(body);
}

/** Housekeeping that must not stop the board: with a full disk or a used up quota people can still read. @param {() => void} fn */
function optional(fn) {
  try { fn(); } catch (error) { console.error(error); }
}

/** @param {string} part */
function decoded(part) {
  try { return decodeURIComponent(part); } catch { throw new Refusal(400, 'This address cannot be read.'); }
}

// Keys

/** Stands in where no key is needed. @type {Link} */
const NOBODY = { id: '', role: 'display', name: '', createdAt: 0, usedAt: null };

/** Find out whose link this is. @param {Call} call @returns {Promise<Link>} */
async function identify(call) {
  const { data, now, request } = call;
  const key = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!key) throw new Refusal(401, NO_KEY);
  const hash = await hashOf(key), link = data.linkByHash(hash);
  // A right key always works: the phones of a course share one address, and one old link must not lock out the others.
  if (!link) throw tries(call) ? new Refusal(401, NO_KEY) : new Refusal(429, TOO_MANY);
  // To the hour is enough for "last used", and saves a write per request.
  if (link.usedAt === null || now - link.usedAt > HOUR) optional(() => data.useLink(hash, now));
  return link;
}

// Reading what was sent

/** The body of a request with a key. The key is looked up again: its link may have been deleted while a slow body arrived. @param {Call} call @param {number} limit */
async function readSent(call, limit) {
  const text = await readText(call.request, limit);
  if (call.link !== NOBODY) await identify(call);
  return text;
}

/** @param {Call} call @returns {Promise<Record<string, any>>} */
async function readBody(call) {
  const text = await readSent(call, BODY);
  let body;
  try { body = JSON.parse(text || '{}'); } catch { /* answered below */ }
  if (!body || typeof body !== 'object') throw new Refusal(400, 'The request could not be read. It has to be JSON.');
  return body;
}

/** Let a check from core speak for itself. @template T @param {() => T} check @returns {T} */
function checked(check) {
  try { return check(); } catch (error) { throw new Refusal(400, error instanceof Error ? error.message : 'This could not be read.'); }
}

/** The years 2020 to 2099. */
const DAYS = /^20[2-9]\d-\d\d-\d\d$/;
/** @param {unknown} day */
function checkDay(day) {
  if (typeof day === 'string' && DAYS.test(day)) {
    const real = new Date(`${day}T00:00:00Z`);
    if (!Number.isNaN(real.getTime()) && real.toISOString().startsWith(day)) return day;
  }
  throw new Refusal(400, 'The day has to be a date such as 2026-12-22.');
}

// Requests

/** @param {Call} call */
function hello({ data, version }) {
  return { app: 'tee-sheepa', version, hosted: data.hosted, claimed: data.links().length > 0, course: data.course().course?.name ?? null };
}

/** @param {Call} call */
async function claim(call) {
  const { data, now } = call;
  if (!tries(call)) throw new Refusal(429, TOO_MANY);
  const name = words((await readBody(call)).name, 40), key = newKey(), hash = await hashOf(key);
  data.transaction(() => {
    if (data.links().length) throw new Refusal(409, 'This server already has a manager. Ask for an access link.');
    data.addLink(hash, { id: newId(now), role: 'manager', name, createdAt: now, usedAt: now });
    // Whoever comes to the shared server comes for this, so the code for golfers is there from the start.
    if (data.hosted) renewCode(call);
  });
  return json({ key, role: 'manager', name }, 201);
}

/** @param {Call} call */
function sync({ request, data, now, url, link }) {
  // A browser asks for permission again for every new address, so an app from another site puts its question into a header.
  const asked = new URLSearchParams(request.headers.get('x-ask') ?? url.search), today = todayAt(data, now);
  // A device that has no course yet does not know what day it is there.
  const day = asked.get('day') === null ? today : checkDay(asked.get('day'));
  const { gen, seq } = data.day(day), { course, rev } = data.course();
  const since = Number(asked.get('since') ?? NaN);
  const full = asked.get('gen') !== String(gen) || !(Number.isInteger(since) && since >= 0 && since <= seq);
  return {
    now, day, gen, seq, full,
    events: full || since < seq ? data.events(day, full ? 0 : since) : [],
    rev,
    course: asked.get('rev') === String(rev) ? null : course,
    live: day === today ? liveOf(data, link.role === 'display') : {},
    phones: link.role !== 'display' ? data.phones().map(({ id, number, name, group, joined, at, point, denied }) => ({ id, number, name, group, joined, at, point, ...(denied ? { denied } : {}) })) : [],
    // The shop shows it as a picture to scan, and has to notice when somebody has made a new one.
    ...(ROLES.shop.includes(link.role) ? readCode({ data }) : {}),
    me: { role: link.role, name: link.name, hosted: data.hosted },
  };
}

/**
 * Where each group is by its phones. Golfers show their position to the pro shop
 * and not to the bar, so a television only gets the hole.
 * @param {Data} data @param {boolean} isPublic
 */
function liveOf(data, isPublic) {
  /** @type {Record<string, import('../core/types.d.ts').LiveFix>} */
  const live = Object.create(null);
  for (const { group, fix } of data.parties()) if (fix) live[group] = isPublic ? { ...fix, point: undefined } : fix;
  return live;
}

/**
 * Answers when somebody has checked in, or after a while. `since` is what the last answer said. A question
 * that stays open keeps a course on the shared server awake, and that is what costs there. So while nobody
 * is out with a phone it is answered at once, and `pause` says when to ask again.
 * @param {Call} call
 */
async function bell({ data, url, now }) {
  if (url.searchParams.get('since') === String(data.rung)) {
    if (data.hosted && !data.phones().length) return { rung: data.rung, pause: pauseAt(data, now) };
    await data.listen(OPEN_FOR);
  }
  return { rung: data.rung };
}

/** Milliseconds: short while a pro shop is open, long at night. @param {Data} data @param {number} now */
function pauseAt(data, now) {
  const hour = Math.floor(minuteOfDay(now, data.course().course?.tz ?? 'UTC') / 60);
  return hour >= 5 && hour < 20 ? 4000 : MINUTE;
}

/** @param {Call} call */
async function postEvents(call) {
  const { data, now, link } = call;
  const body = await readBody(call), day = checkDay(body.day);
  if (data.hosted && (day < addDays(todayAt(data, now), -HOSTED_BACK) || day > addDays(todayAt(data, now), HOSTED_AHEAD))) throw new Refusal(400, 'This day is too far away.');
  if (!Array.isArray(body.events) || body.events.length > EVENTS_PER_REQUEST) throw new Refusal(400, `Send a list of events, ${EVENTS_PER_REQUEST} at most.`);
  const sent = checked(() => body.events.map(checkForeignEvent)).map((/** @type {DayEvent} */ e) => {
    const { by, ...rest } = { ...e, at: Math.min(e.at, now) };
    return /** @type {DayEvent} */ (link.name ? { ...rest, by: link.name } : rest);
  });
  const ids = new Set(sent.map((/** @type {DayEvent} */ e) => e.id));

  return data.transaction(() => {
    /** @type {Map<string, DayEvent>} */
    const fresh = new Map();
    for (const e of sent) {
      if (fresh.has(e.id) || data.author(day, e.id) !== undefined) continue;
      if (link.role === 'marshal') {
        if (!MARSHAL_MAY.test(e.type)) throw new Refusal(403, 'Marshals cannot change this. Contact the golf shop.');
        if (e.type === 'undo') {
          // What is new in this request is their own as well, and may come after its undo.
          const author = data.author(day, e.ref), own = author === link.id || (author === undefined && ids.has(e.ref));
          if (!own) throw new Refusal(403, 'Only the golf shop can undo entries made by others.');
        }
      }
      fresh.set(e.id, e);
    }
    const events = [...fresh.values()], { seq } = data.day(day);
    if (!events.length) return { seq };
    if (seq + events.length > EVENTS_PER_DAY) throw new Refusal(413, 'The log of this day is full.');
    write(data, day, events, link.id, now);
    return { seq: seq + events.length };
  });
}

/** Add what a person wrote, and tell the phones about it. @param {Data} data @param {string} day @param {DayEvent[]} events @param {string} link @param {number} now */
function write(data, day, events, link, now) {
  const today = todayAt(data, now);
  // A phone that was off for days may bring names that should be gone by now.
  data.append(day, day < namesSince(data, today) ? eraseNames(events) : events, link);
  // The log is only read again when it can change the number of groups or what a phone does.
  const tracked = new Set(day === today ? data.parties().map(p => p.group) : []);
  if (events.every(e => /^(call|paths)/.test(e.type) || (e.type === 'seen' && !tracked.has(e.group)))) return;
  const state = logOf(data, day);
  data.append(day, [], null, Object.keys(state.groups).length);
  if (day === today) giveOut(data, state);
}

/** @param {Call} call */
async function putCourse(call) {
  const { data, now } = call;
  const body = await readBody(call), course = checked(() => checkCourse(body.course));
  if (!Number.isInteger(body.rev)) throw new Refusal(400, 'Say which revision of the course was changed.');
  return data.transaction(() => {
    if (body.rev !== data.course().rev) throw new Refusal(409, 'The course was changed by another user. Review the current version and try again.');
    const rev = data.saveCourse(course);
    beginDay(data, now);
    return { rev };
  });
}

/** Take a course off the shared server, with everything that is stored about it. @param {Call} call */
async function eraseCourse({ erase }) {
  if (!erase) throw new Refusal(409, 'This server belongs to the course. Delete it where it runs.');
  await erase();
  return { ok: true };
}

/** @param {Call} call */
function deleteDay({ data, now, id }) {
  const day = checkDay(id);
  data.transaction(() => {
    data.clearDay(day);
    if (day === todayAt(data, now)) giveOut(data, foldDay([]));
  });
  return { ok: true };
}

/** @param {Link} l @param {Link} mine */
const shown = (l, mine) => ({ ...l, me: l.id === mine.id });

/** @param {Call} call */
async function postLink(call) {
  const { data, now } = call, body = await readBody(call);
  if (!ROLES.all.includes(body.role)) throw new Refusal(400, 'Choose what the link is for: manager, shop, marshal or display.');
  const key = newKey(), hash = await hashOf(key);
  /** @type {Link} */
  const link = { id: newId(now), role: body.role, name: words(body.name, 40), createdAt: now, usedAt: null };
  data.addLink(hash, link);
  return json({ ...shown(link, call.link), key }, 201);
}

/** @param {Call} call */
function deleteLink({ data, id }) {
  data.transaction(() => {
    const links = data.links(), link = links.find(l => l.id === id);
    if (!link) throw new Refusal(404, 'This link was already deleted.');
    if (link.role === 'manager' && links.filter(l => l.role === 'manager').length === 1) throw new Refusal(409, 'This is the last manager link. Create another one first.');
    data.deleteLink(id);
  });
  return { ok: true };
}

/** @param {Call} call */
function backup({ data, now }) {
  const { course } = data.course();
  if (!course) throw new Refusal(409, 'There is nothing to back up yet. Set up the course first.');
  return makeBackup({ course, days: Object.fromEntries(data.days().map(({ day }) => [day, data.events(day)])), savedAt: now });
}

/** @param {Call} call */
async function restore(call) {
  const { data, now } = call, text = await readSent(call, data.hosted ? HOSTED_RESTORE : RESTORE);
  const { course, days, skipped: unreadable } = checked(() => readBackup(text));
  let skipped = unreadable;
  data.transaction(() => {
    for (const { day } of data.days()) data.clearDay(day);
    for (const [day, events] of Object.entries(days)) {
      // From a computer with a wrong clock. Nobody could open or delete such a day here.
      if (!DAYS.test(day)) { skipped += events.length; continue; }
      data.append(day, events, null, Object.keys(foldDay(events).groups).length);
    }
    data.saveCourse(course);
    beginDay(data, now);
  });
  return { ok: true, skipped };
}

// Once a day

/** The first day that keeps its names. @param {Data} data @param {string} today */
export const namesSince = (data, today) => addDays(today, -(data.course().course?.keepNamesDays ?? 1));

/** When the phones were last looked through. @type {WeakMap<Data, number>} */
const ended = new WeakMap();

/**
 * What a new day begins with: old names are erased, and the phones of yesterday go. Runs with the first request of a day, and from a
 * timer for the nights when nobody asks.
 * @param {Data} data @param {number} now
 */
export function tidy(data, now) {
  data.startedAt ||= now;
  // The position of a golfer goes with the round, also when their phone is off by then.
  if (now - (ended.get(data) ?? 0) > MINUTE) { ended.set(data, now); endRounds(data, now); }
  if (data.meta('tidied') !== todayAt(data, now)) data.transaction(() => beginDay(data, now));
}

/** Inside a transaction. Also after changes that may move the day or the names. @param {Data} data @param {number} now */
function beginDay(data, now) {
  const today = todayAt(data, now);
  for (const day of data.namedDays(namesSince(data, today))) data.eraseNames(day);
  giveOut(data, logOf(data, today));
  data.setMeta('tidied', today);
}
