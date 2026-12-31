// What every request has in common: answers, sentences that say no, keys, and
// reading a body without trusting its size.
// @ts-check
import { MINUTE } from '../core/time.js';

/** @typedef {import('./data.js').Data} Data */

export const MB = 1024 * 1024, BODY = MB;
/** Wrong keys and claims from one address before it has to wait, and how long that lasts. */
const TRIES = 30, TRIES_FOR = 10 * MINUTE;

/** An answer that says no, in a sentence for people. */
export class Refusal extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) { super(message); this.status = status; }
}
export const NO_KEY = 'This link is no longer valid. Ask your manager for a new one.';
export const TOO_MANY = 'Too many tries from this address. Wait ten minutes and try again.';

export const API_HEADERS = {
  'content-type': 'application/json', 'cache-control': 'no-store',
  'access-control-allow-origin': '*', // there are no cookies, so nothing is given away
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};
/** @param {unknown} body @param {number} [status] */
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: API_HEADERS });

// Keys

/** 192 random bits. */
export const newKey = () => base64url(crypto.getRandomValues(new Uint8Array(24)));
/** @param {Uint8Array} bytes */
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** @param {string} text */
export const hashOf = async text => base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));


/** Tries by address. In memory only: guessing 192 bits is hopeless anyway, this keeps the noise down. @type {WeakMap<Data, Map<string, {count: number, until: number}>>} */
const triesOf = new WeakMap();
/** Count a try. False when there were too many. @param {{data: Data, address: string, now: number}} call */
export function tries({ data, address, now }) {
  const all = triesOf.get(data) ?? new Map();
  triesOf.set(data, all);
  if (all.size > 1000) for (const [who, t] of all) if (t.until <= now) all.delete(who);
  const old = all.get(address);
  const mine = old && old.until > now ? old : { count: 0, until: now + TRIES_FOR };
  mine.count++;
  all.set(address, mine);
  return mine.count <= TRIES;
}

// Reading what was sent

/** Never keeps more than the limit in memory. @param {Request} request @param {number} limit bytes */
export async function readText(request, limit) {
  if (!request.body) return '';
  const decoder = new TextDecoder(), reader = request.body.getReader();
  let text = '', size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Refusal(400, 'The connection was lost. Try again.'); });
    if (done) break;
    size += value.length;
    if (size <= limit) text += decoder.decode(value, { stream: true });
  }
  if (size > limit) throw new Refusal(413, `This is too large. The limit is ${limit / MB} MB.`);
  return text + decoder.decode();
}

/** @param {unknown} v @param {number} max */
export const words = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
