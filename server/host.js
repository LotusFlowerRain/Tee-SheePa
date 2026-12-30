// The shared server: many courses at one address, so that a manager who only has a
// browser can switch on what needs a server with one press. Each course is a server
// of its own behind /c/<id>/, with its own database, its own links and its own code.
// One course cannot see another. Whoever runs this server could look into all of them,
// like the operator of any server, and says so in docs/privacy.md.
// @ts-check
import { API_HEADERS, MB, Refusal, json, readText } from './http.js';
import { DAY, HOUR } from '../core/time.js';

/** New courses in an hour, from one address and from everybody. This is a limit on what a joke can cost. */
const PER_ADDRESS = 5, PER_HOUR = 100;
/** A course that nobody has opened for so long is deleted. Longer than a year, because many close for the winter. One that was never set up goes sooner. */
export const UNUSED = 400 * DAY, NEVER_USED = 7 * DAY;
/** Tells a course that this is its first request. It never comes from outside. */
export const NEW = 'x-new-course';

/** New courses of this hour, by address. @typedef {{until: number, count: number, from: Record<string, number>}} Desk */

/** One home has a whole block of the newer addresses, so only the first half of them counts. @param {string} address */
const homeOf = address => (address.includes(':') ? address.split(':').slice(0, 4).join(':') : address);

/** The desk after one more course, or null when there were too many. @param {Desk|null|undefined} desk @param {string} address @param {number} now @returns {Desk|null} */
export function oneMore(desk, address, now) {
  const { until, count, from } = desk && desk.until > now ? desk : { until: now + HOUR, count: 0, from: {} }, home = homeOf(address), mine = Object.hasOwn(from, home) ? from[home] : 0;
  return mine >= PER_ADDRESS || count >= PER_HOUR ? null : { until, count: count + 1, from: { ...from, [home]: mine + 1 } };
}

/** For a course that is not here, or not any more. A golfer's page takes 410 as the end of the round, and forgets its key. @param {Request} request */
export const gone = request => (/\/api\/round(\/here)?$/.test(new URL(request.url).pathname) && request.headers.has('authorization')
  ? json({ error: 'Your round is over. Your position is deleted.' }, 410) : json({ error: 'This course is not on the server any more.' }, 404));

/** Ten letters are short enough for a code that a phone reads from across the counter, and too many to guess. */
export function newCourseId() {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), b => letters[b % letters.length]).join('');
}

/**
 * Send a request to its course.
 * @param {Request} request
 * @param {{course: (id: string) => (request: Request) => Promise<Response>, mayOpen: () => Promise<boolean>, version: string}} env
 * @returns {Promise<Response>}
 */
export async function route(request, env) {
  const url = new URL(request.url);
  try {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      ...API_HEADERS, 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-allow-headers': 'authorization, content-type, x-ask', 'access-control-max-age': '7200' } });
    if (url.pathname === '/api/hello') return json({ app: 'tee-sheepa', version: env.version, hosted: true, claimed: true, course: null });
    if (url.pathname === '/api/courses' && request.method === 'POST') {
      const body = await readText(request, MB / 64);
      if (!await env.mayOpen()) throw new Refusal(429, 'Too many new courses at the moment. Try again in an hour.');
      const id = newCourseId();
      const answer = await env.course(id)(new Request(new URL('/api/claim', url), { method: 'POST', body, headers: { 'content-type': 'application/json', [NEW]: '1' } }));
      return answer.ok ? json({ id, ...await answer.json() }, 201) : answer;
    }
    const [, id, path] = /^\/c\/([a-z0-9]{10})(\/api\/.*)$/.exec(url.pathname) ?? [];
    if (!id) throw new Refusal(404, 'There is nothing at this address.');
    const inner = new Request(new URL(path + url.search, url), request);
    inner.headers.delete(NEW);
    return await env.course(id)(inner);
  } catch (error) {
    if (error instanceof Refusal) return json({ error: error.message }, error.status);
    throw error;
  }
}
