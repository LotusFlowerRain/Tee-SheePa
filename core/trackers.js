// Reads what phones and GPS trackers send, whatever format it comes in, and makes
// the links that set up a phone. Only the device, the time, the position and the
// battery are taken over. Everything else in a message (phone numbers, contacts,
// push tokens, speed) is left behind here and never reaches the rest of the app.
// @ts-check
import { MINUTE } from './time.js';

/** @typedef {import('./types.d.ts').LonLat} LonLat */
/** @typedef {import('./types.d.ts').Reading} Reading */
/**
 * What a format says about one position, before anything is checked. Times are in order of preference.
 * @typedef {{device: unknown, times: unknown[], lat?: unknown, lon?: unknown, accuracy?: unknown, battery?: unknown, charging?: unknown}} Message
 */

/** A device clock may be this much ahead before it counts as wrong. */
const AHEAD = 10 * MINUTE;
/** No device has positions from before this app existed. A clock that says so was never set. */
const TOO_OLD = Date.UTC(2020, 0, 1);

/**
 * Read one request from a tracker. Never throws. Returns nothing when it cannot be used.
 * @param {{method: string, query: URLSearchParams, type: string, body: string}} request
 * @param {number} now  time of arrival
 * @returns {Reading[]}
 */
export function readTracker({ query, body }, now) {
  // The body is recognised by how it looks and not by its declared type, which is often wrong.
  const text = body.trim();
  const message = text.startsWith('{') ? fromJson(parse(text), query) : fromFields(query, new URLSearchParams(text));
  const device = message ? trackerId(message.device) : '';
  if (!message || !device) return [];
  return [{
    device,
    at: timeOf(message.times, now),
    point: pointOf(message.lat, message.lon),
    accuracy: number(message.accuracy, 0.001), // 0 means that the device does not know
    battery: percent(message.battery),
    charging: yesNo(message.charging),
  }];
}

/**
 * A device name as an id that is allowed in the log (see checkEvent in core/day.js).
 * Spaces and punctuation become "-", so "Cart 7" and "Cart-7" are the same device.
 * When more than that is lost, a short code made from the full name keeps two devices apart.
 * @param {unknown} name
 */
export function trackerId(name) {
  if (typeof name !== 'string' && typeof name !== 'number') return '';
  const plain = String(name).normalize('NFKD').replace(/\p{M}/gu, '').trim();
  const id = plain.replace(/[^A-Za-z0-9_]+/g, '-').replace(/^-+|-+$/g, '');
  const lost = /[^\p{ASCII}\p{P}\p{Z}]/u.test(plain);
  if (!lost && id.length <= 40) return id;
  const start = id.slice(0, 32).replace(/-$/, '');
  return (start && `${start}-`) + shortCode(String(name).normalize('NFKC').trim());
}

/**
 * Links that set up the Traccar Client app on a phone.
 * @param {string} address  where trackers send to, https://host/track/secret
 * @param {string} device  name for the phone, for example "Cart 7"
 * @returns {{scan: string, open: string}} scan: for the scanner inside the app. open: for the phone's camera or a web page.
 */
export function clientLinks(address, device) {
  const settings = new URLSearchParams({
    id: trackerId(device),
    // Only "highest" with no distance keeps reporting while a group waits on a tee, on every phone.
    // Once a minute finds the hole as well as twice a minute, and saves battery, data and requests.
    accuracy: 'highest',
    interval: '60',
    distance: '0',
    heartbeat: '0',
    stop_detection: 'false',
  });
  // Without a name the phone keeps the number it came with.
  if (!settings.get('id')) settings.delete('id');
  return {
    scan: `${address}?${settings}`,
    open: `org.traccar.client://config?url=${encodeURIComponent(address)}&${settings}`,
  };
}

/** Traccar Client 10 (form), the older apps (query), and anything made by hand. @param {URLSearchParams} query @param {URLSearchParams} form @returns {Message|null} */
function fromFields(query, form) {
  // The form wins: somebody may have typed the whole set-up link as the address of the server.
  const get = (/** @type {string} */ key) => form.get(key) ?? query.get(key);
  // A name alone is a set-up link opened in a web browser, or the app handing in its push token.
  if (get('timestamp') === null && get('lat') === null) return null;
  const fix = get('valid') !== 'false';
  return {
    device: get('id') ?? get('deviceid'),
    times: [get('timestamp')],
    lat: fix ? get('lat') : null, lon: fix ? get('lon') : null,
    accuracy: get('accuracy'), battery: get('batt'), charging: get('charge'),
  };
}

/** @param {any} raw @param {URLSearchParams} query @returns {Message|null} */
function fromJson(raw, query) {
  if (raw.position && raw.device) return fromTraccarServer(raw.position, raw.device);
  if (raw.location && raw.device_id) return fromClient9(raw);
  if (raw._type) return raw._type === 'location' ? fromOwnTracks(raw) : null;
  if (raw.end_device_ids) return raw.uplink_message ? fromThingsStack(raw) : null;
  if (raw.deviceInfo) return query.get('event') === 'up' ? fromChirpStack(raw) : null;
  return null;
}

/** A Traccar server that forwards positions. @param {any} position @param {any} device @returns {Message} */
function fromTraccarServer(position, device) {
  // Without a fix the server repeats the last position with its old fixTime. It has to look old here too.
  const fix = position.valid !== false && pointOf(position.latitude, position.longitude) !== null;
  return {
    device: device.uniqueId,
    times: fix ? [position.fixTime, position.deviceTime] : [position.deviceTime, position.serverTime],
    lat: fix ? position.latitude : null, lon: fix ? position.longitude : null,
    accuracy: position.accuracy,
    battery: position.attributes?.batteryLevel, // attributes.battery is in volts
    charging: position.attributes?.charge,
  };
}

/** Traccar Client 9. @param {any} raw @returns {Message} */
function fromClient9({ location, device_id }) {
  const { coords, battery } = location;
  const level = number(battery?.level); // 0 to 1, or -1 when unknown
  return {
    device: device_id,
    times: [location.timestamp],
    lat: coords?.latitude, lon: coords?.longitude, accuracy: coords?.accuracy,
    battery: level === null ? null : level * 100,
    charging: battery?.is_charging,
  };
}

/** @param {any} raw @returns {Message} */
function fromOwnTracks(raw) {
  // The topic is "owntracks/user/device". Phones of the same model share the last part, so both are used.
  const topic = typeof raw.topic === 'string' ? raw.topic.split('/').filter(Boolean).slice(-2).join('-') : '';
  return {
    device: topic || raw.tid,
    times: [raw.tst],
    lat: raw.lat, lon: raw.lon, accuracy: raw.acc, battery: raw.batt,
    charging: raw.bs === 1 ? false : raw.bs === 2 || raw.bs === 3 ? true : null, // 1 unplugged, 2 charging, 3 full
  };
}

/** LoRaWAN over The Things Stack. @param {any} raw @returns {Message} */
function fromThingsStack(raw) {
  const uplink = raw.uplink_message, found = decoded(uplink.decoded_payload);
  // Other entries in "locations" are where the device was registered, or a guess from the gateways.
  const place = uplink.locations?.['frm-payload'];
  return {
    ...found,
    device: raw.end_device_ids.device_id ?? raw.end_device_ids.dev_eui,
    times: [uplink.received_at, raw.received_at],
    lat: place?.latitude ?? found.lat, lon: place?.longitude ?? found.lon,
  };
}

/** LoRaWAN over ChirpStack v4. @param {any} raw @returns {Message} */
function fromChirpStack(raw) {
  return { ...decoded(raw.object), device: raw.deviceInfo.deviceName || raw.deviceInfo.devEui, times: [raw.time] };
}

/**
 * LoRaWAN trackers have no common shape. Two are read: plain fields, and the lists
 * of {type: "Latitude", measurementValue: 37.42} that SenseCAP trackers send.
 * @param {unknown} payload
 */
function decoded(payload) {
  /** @type {Map<string, unknown>} */
  const fields = new Map();
  const look = (/** @type {any} */ value, /** @type {number} */ depth) => {
    if (!value || typeof value !== 'object' || depth > 4) return;
    if (typeof value.type === 'string' && 'measurementValue' in value) {
      const key = value.type.toLowerCase();
      // Their battery is in percent. In plain fields "battery" is mostly in volts.
      fields.set(key === 'battery' ? 'batterylevel' : key, value.measurementValue);
      return;
    }
    for (const [key, inner] of Object.entries(value)) {
      if (inner && typeof inner === 'object') look(inner, depth + 1);
      else fields.set(key.toLowerCase().replace(/_/g, ''), inner);
    }
  };
  look(payload, 0);
  const first = (/** @type {string[]} */ ...keys) => keys.map(k => fields.get(k)).find(v => v !== undefined);
  return { lat: first('latitude', 'lat'), lon: first('longitude', 'lon', 'lng'), battery: first('batterylevel', 'batterypercent') };
}

/** @param {string} text @returns {any} */
function parse(text) {
  try { return JSON.parse(text); } catch { return {}; }
}

/** A number, also from text, unless it is out of range. @param {unknown} v @param {number} [least] @param {number} [most] */
function number(v, least = -Infinity, most = Infinity) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= least && n <= most ? n : null;
}

/** @param {unknown} v */
function percent(v) {
  const n = number(v, 0, 100);
  return n === null ? null : Math.round(n);
}

/** @param {unknown} v */
const yesNo = v => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : null);

/** Trackers that never had a fix send 0/0, a place in the sea off Africa. @param {unknown} lat @param {unknown} lon @returns {LonLat|null} */
function pointOf(lat, lon) {
  const x = number(lon, -180, 180), y = number(lat, -90, 90);
  return x === null || y === null || (x === 0 && y === 0) ? null : [x, y];
}

/** The first time that makes sense, or the time of arrival. @param {unknown[]} times @param {number} now */
function timeOf(times, now) {
  const at = times.map(milliseconds).find(t => t !== null && t >= TOO_OLD);
  return at && at <= now + AHEAD ? at : now;
}

/** Seconds, milliseconds or ISO 8601. A time without a zone is UTC, as in Traccar. @param {unknown} v */
function milliseconds(v) {
  const n = number(v);
  if (n !== null) return Math.round(n < 1e11 ? n * 1000 : n);
  if (typeof v !== 'string') return null;
  // A "+" in an address arrives as a space.
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?)\d*(?:Z|([+ -])(\d\d):?(\d\d))?$/i.exec(v.trim());
  if (!m) return null;
  const [, day, clock, sign, hours, minutes] = m;
  const ms = Date.parse(`${day}T${clock}${sign ? `${sign === '-' ? '-' : '+'}${hours}:${minutes}` : 'Z'}`);
  return Number.isNaN(ms) ? null : ms;
}

/** Seven letters and digits that depend on the whole text (FNV-1a). @param {string} text */
function shortCode(text) {
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 0x01000193);
  return (h >>> 0).toString(36).padStart(7, '0');
}
