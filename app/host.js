// The shared server for many courses, see server/host.js. A course there has the
// address <server>/c/<id>. Links and codes only carry "<id>/<key>", so they open the
// same pages as always and stay short.
// @ts-check

/** Written into index.html and round.html by whoever runs a shared server for this site. Empty when there is none. */
const told = () => document.querySelector('meta[name="tee-sheepa-host"]')?.getAttribute('content')?.replace(/\/+$/, '') ?? '';

/** Where courses with an id live: at the told address, or where this page comes from. */
export const hostAddress = () => told() || location.origin;
/** @param {string} id */
export const courseAddress = id => `${hostAddress()}/c/${id}`;
/** Take "<id>/<key>" apart. The address is '' for a server that belongs to one course. @param {string} text */
export function readKey(text) {
  const [, id, key] = /^([a-z0-9]{10})\/(.+)$/.exec(text) ?? [];
  return id ? { address: courseAddress(id), key } : { address: '', key: text };
}
/** The id of a course on a shared server, '' for any other server. @param {string} address */
export const courseIdOf = address => /\/c\/([a-z0-9]{10})$/.exec(address)?.[1] ?? '';

/** @type {Promise<boolean>|undefined} */
let asked;
/** Whether a course can be put online from here with one press. */
export function canHost() {
  if (told()) return Promise.resolve(true);
  if (location.hostname.endsWith('.github.io')) return Promise.resolve(false); // never has a server, so it is not even asked
  return (asked ??= fetch('api/hello', { cache: 'no-store', signal: AbortSignal.timeout?.(4000) }).then(async r => r.ok && (await r.json()).hosted === true).catch(() => false));
}
