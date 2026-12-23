// What phones and trackers really send, and what is kept of it.
// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkEvent } from '../core/day.js';
import { clientLinks, readTracker, trackerId } from '../core/trackers.js';

const NOW = Date.parse('2026-12-22T12:35:00Z');
const FIXED = Date.parse('2026-12-22T12:34:56Z');
const FORM = 'application/x-www-form-urlencoded; charset=UTF-8';
const JSON_TYPE = 'application/json';

/** A request as the server hands it over. */
const send = (/** @type {{query?: string, type?: string, body?: string|object}} */ { query = '', type = '', body = '' }) => readTracker({
  method: body ? 'POST' : 'GET', query: new URLSearchParams(query), type, body: typeof body === 'string' ? body : JSON.stringify(body),
}, NOW);
const form = (/** @type {string} */ body) => send({ type: FORM, body });
const json = (/** @type {object} */ body, query = '') => send({ type: JSON_TYPE, body, query });

const client9 = () => ({
  location: {
    timestamp: '2026-12-22T12:34:56.000Z',
    coords: { latitude: 37.42, longitude: -122.18, accuracy: 5, speed: 1.5, heading: 181, altitude: 41 },
    is_moving: true, odometer: 0, event: 'motionchange',
    battery: { level: 0.87, is_charging: true }, activity: { type: 'still' }, extras: {},
  },
  device_id: 'CART07',
});
const forwarded = (position = {}, device = {}) => ({
  position: {
    id: 0, deviceId: 12, protocol: 'teltonika',
    serverTime: '2026-12-22T12:34:57.000+00:00', deviceTime: '2026-12-22T12:34:56.000+00:00', fixTime: '2026-12-22T12:34:56.000+00:00',
    valid: true, latitude: 37.42, longitude: -122.18, altitude: 41, speed: 3.4, course: 181, accuracy: 0, address: null,
    attributes: { batteryLevel: 87, battery: 4.1, motion: true, ignition: true, sat: 11 }, ...position,
  },
  device: { id: 12, name: 'Cart 7', uniqueId: '356938035643809', status: 'online', phone: '+15550100', contact: 'Someone', attributes: {}, ...device },
});
const thingsStack = (uplink = {}) => ({
  end_device_ids: { device_id: 'cart-07', dev_eui: '0004A30B001C0530' }, received_at: '2026-12-22T12:34:56.123456789Z',
  uplink_message: { f_cnt: 42, f_port: 5, frm_payload: 'AA==', ...uplink },
});
const chirpStack = (more = {}) => ({
  time: '2026-12-22T12:34:56.123456+00:00', deviceInfo: { deviceName: 'Cart 7', devEui: '0004a30b001c0530' }, fPort: 5, data: 'AA==', ...more,
});

test('Traccar Client 10 sends a form', () => {
  assert.deepEqual(form('id=CART07&lat=37.421234&lon=-122.187654&timestamp=1766400000&accuracy=4.7&altitude=41.3&speed=3.42&bearing=181.3&batt=87&charge=true'), [
    { device: 'CART07', at: 1766400000000, point: [-122.187654, 37.421234], accuracy: 4.7, battery: 87, charging: true },
  ]);
});

test('Traccar Client 9 sends JSON with the battery from 0 to 1', () => {
  assert.deepEqual(json(client9()), [{ device: 'CART07', at: FIXED, point: [-122.18, 37.42], accuracy: 5, battery: 87, charging: true }]);
  const unknown = client9();
  unknown.location.battery.level = -1;
  assert.equal(json(unknown)[0].battery, null);
});

test('the older apps put everything in the address and send an empty body', () => {
  const query = 'id=CART07&timestamp=1766400000&lat=37.42&lon=-122.18&speed=0&bearing=0&altitude=0&accuracy=12&batt=54.6';
  const expected = [{ device: 'CART07', at: 1766400000000, point: [-122.18, 37.42], accuracy: 12, battery: 55, charging: null }];
  assert.deepEqual(send({ query, type: FORM }), expected);
  assert.deepEqual(send({ query }), expected);
});

test('a Traccar server forwards positions, and personal fields are left behind', () => {
  const [reading, ...rest] = json(forwarded());
  assert.deepEqual(rest, []);
  assert.deepEqual(reading, { device: '356938035643809', at: FIXED, point: [-122.18, 37.42], accuracy: null, battery: 87, charging: null });
});

test('a forwarded position that is only repeated keeps its old time', () => {
  const [reading] = json(forwarded({ fixTime: '2026-12-22T11:00:00.000+00:00' }));
  assert.equal(reading.at, Date.parse('2026-12-22T11:00:00Z'));
});

test('a forwarded tracker without a fix is alive but has no position', () => {
  for (const position of [{ latitude: 0, longitude: 0, fixTime: '1970-01-01T00:00:00.000+00:00' }, { valid: false }]) {
    const [reading] = json(forwarded(position));
    assert.equal(reading.point, null);
    assert.equal(reading.at, FIXED);
    assert.equal(reading.battery, 87);
  }
});

test('OwnTracks sends its location, everything else it sends is ignored', () => {
  const location = { _type: 'location', lat: 37.42, lon: -122.18, tst: FIXED / 1000, acc: 8, batt: 61, bs: 2, vel: 4, tid: '07', topic: 'owntracks/cart07/phone' };
  assert.deepEqual(json(location), [{ device: 'cart07-phone', at: FIXED, point: [-122.18, 37.42], accuracy: 8, battery: 61, charging: true }]);
  assert.equal(json({ ...location, topic: undefined })[0].device, '07');
  assert.equal(json({ ...location, bs: 1 })[0].charging, false);
  assert.equal(json({ ...location, bs: 0 })[0].charging, null);
  assert.deepEqual(json({ ...location, _type: 'transition' }), []);
  assert.deepEqual(json({ _type: 'lwt', tst: 1 }), []);
});

test('two OwnTracks phones of the same model stay apart', () => {
  const from = (/** @type {string} */ topic) => json({ _type: 'location', lat: 1, lon: 1, tst: FIXED / 1000, tid: 'l8', topic })[0].device;
  assert.notEqual(from('owntracks/cart07/pixel8'), from('owntracks/cart08/pixel8'));
});

test('The Things Stack: the position from the tracker counts, not the place where it was registered', () => {
  const home = { latitude: 1, longitude: 2, source: 'SOURCE_REGISTRY' };
  const [reading] = json(thingsStack({ locations: { user: home, 'frm-payload': { latitude: 37.42, longitude: -122.18, source: 'SOURCE_GPS' } } }));
  assert.deepEqual(reading, { device: 'cart-07', at: FIXED + 123, point: [-122.18, 37.42], accuracy: null, battery: null, charging: null });
  assert.equal(json(thingsStack({ locations: { user: home } }))[0].point, null);
  assert.deepEqual(json({ ...thingsStack(), uplink_message: undefined, join_accept: {} }), []);
});

test('LoRaWAN payloads are read as plain fields or as SenseCAP lists', () => {
  assert.deepEqual(json(thingsStack({ decoded_payload: { latitude: 37.42, longitude: -122.18, battery: 3.9 } }))[0],
    { device: 'cart-07', at: FIXED + 123, point: [-122.18, 37.42], accuracy: null, battery: null, charging: null });
  const messages = [[
    { measurementId: '4197', type: 'Longitude', measurementValue: -122.18 },
    { measurementId: '4198', type: 'Latitude', measurementValue: 37.42 },
    { measurementId: '3000', type: 'Battery', measurementValue: 90 },
  ]];
  const [reading] = json(thingsStack({ decoded_payload: { valid: true, err: 0, messages } }));
  assert.deepEqual([reading.point, reading.battery], [[-122.18, 37.42], 90]);
});

test('ChirpStack: only the event "up" is a position', () => {
  const body = chirpStack({ object: { gps: { lat: 37.42, lng: -122.18 }, battery_level: 71 } });
  assert.deepEqual(json(body, 'event=up'), [{ device: 'Cart-7', at: FIXED + 123, point: [-122.18, 37.42], accuracy: null, battery: 71, charging: null }]);
  for (const query of ['event=status', 'event=join', '']) assert.deepEqual(json(body, query), []);
  assert.equal(json(chirpStack({ deviceInfo: { devEui: '0004a30b001c0530' } }), 'event=up')[0].device, '0004a30b001c0530');
});

test('a time may be seconds, milliseconds or ISO 8601', () => {
  const at = (/** @type {string} */ time) => send({ query: `id=a&lat=1&lon=1&timestamp=${time}` })[0].at;
  for (const time of [
    `${FIXED / 1000}`, `${FIXED}`, '2026-12-22T12:34:56Z', '2026-12-22T12:34:56.000Z', '2026-12-22 12:34:56', '2026-12-22T12:34:56',
    '2026-12-22T14:34:56%2B02:00', '2026-12-22T14:34:56+02:00', '2026-12-22T14:34:56+0200', '2026-12-22T04:34:56-08:00',
  ]) assert.equal(at(time), FIXED, time);
});

test('a device clock that runs a little ahead is believed, a wrong one is not', () => {
  const at = (/** @type {string|number} */ time) => form(`id=a&lat=1&lon=1&timestamp=${time}`)[0].at;
  assert.equal(at(NOW + 9 * 60_000), NOW + 9 * 60_000);
  assert.equal(at(NOW + 11 * 60_000), NOW);
  for (const time of ['0', '-5', '315964800', 'soon', '', '2026-13-45T99:00:00Z']) assert.equal(at(time), NOW, time);
  assert.equal(form('id=a&lat=1&lon=1')[0].at, NOW);
});

test('positions kept on the phone while there was no signal keep their own times', () => {
  assert.equal(form(`id=a&lat=1&lon=1&timestamp=${NOW / 1000 - 5400}`)[0].at, NOW - 5400_000);
});

test('a heartbeat without coordinates says that the device is alive', () => {
  assert.deepEqual(form(`id=CART07&timestamp=${FIXED / 1000}&batt=12&charge=false`),
    [{ device: 'CART07', at: FIXED, point: null, accuracy: null, battery: 12, charging: false }]);
  const { coords: _, ...location } = client9().location;
  assert.equal(json({ device_id: 'CART07', location })[0].point, null);
});

test('coordinates that cannot be right are dropped', () => {
  for (const [lat, lon] of [['91', '0'], ['-90.1', '1'], ['1', '180.5'], ['0', '0'], ['0.0', '-0.0'], ['', '5'], ['NaN', '5'], ['1', 'Infinity'], ['37,4', '5']]) {
    assert.equal(form(`id=a&timestamp=1766400000&lat=${lat}&lon=${lon}`)[0].point, null, `${lat} ${lon}`);
  }
  assert.deepEqual(form('id=a&timestamp=1766400000&lat=0&lon=5')[0].point, [5, 0]);
});

test('battery levels that cannot be right are unknown', () => {
  for (const batt of ['-1', '101', 'full', '']) assert.equal(form(`id=a&lat=1&lon=1&batt=${batt}`)[0].battery, null, batt);
  assert.equal(form('id=a&lat=1&lon=1&batt=0')[0].battery, 0);
});

test('a push token and a set-up link opened in a web browser do not count as a sign of life', () => {
  assert.deepEqual(form('id=CART07&notificationToken=abc'), []);
  assert.deepEqual(send({ query: clientLinks('https://host.test/track/s', 'Cart 7').scan.split('?')[1] }), []);
});

test('a phone whose server address holds the whole set-up link still gets through', () => {
  const [reading] = send({ query: 'id=CART07&accuracy=highest&interval=30', type: FORM, body: 'id=12345678&lat=1&lon=2&timestamp=1766400000&accuracy=6' });
  assert.deepEqual([reading.device, reading.accuracy], ['12345678', 6]);
});

test('nonsense gives nothing and never an error', () => {
  const nasty = { toString: 1, valueOf: 1 };
  const bodies = [
    '{', '{}', '[]', 'null', '[[[', 'x'.repeat(5000), '%E0%A4%A&id=%', '{"a":'.repeat(20000), '\u0000', '{"__proto__":{"id":"a"}}',
    { position: 1, device: 1 }, { position: {}, device: {} }, { location: 1, device_id: 1 }, { location: [], device_id: [] }, { _type: 'location' },
    { _type: 'location', tid: nasty, topic: nasty, bs: nasty }, { end_device_ids: 1, uplink_message: 1 }, { deviceInfo: 1, object: 1 },
    { end_device_ids: {}, uplink_message: { locations: 5, decoded_payload: [null, [1]] } },
    { location: { timestamp: nasty, coords: { latitude: nasty, longitude: nasty }, battery: nasty }, device_id: 'a' },
    { deviceInfo: { deviceName: nasty }, object: { type: 'x', measurementValue: nasty }, time: nasty },
  ];
  for (const body of bodies) {
    for (const reading of json(/** @type {object} */ (body), 'event=up')) {
      assert.match(reading.device, /^[A-Za-z0-9_-]{1,40}$/);
      assert.equal(reading.point, null);
    }
  }
  for (const query of ['', 'id=', 'lat=1&lon=1', 'id=%20&lat=1&lon=1', 'id=...&lat=1&lon=1']) assert.deepEqual(send({ query }), [], query);
});

test('every device name fits the log and stays the same when cleaned again', () => {
  const names = ['CART07', '356938035643809', 'Cart 7', ' Cart #7 ', 'a:b:c', '7', 'Caf\u00e9 7', '\u7403\u8f66 7', '\u{1f411}', 'x'.repeat(41), `${'x'.repeat(31)} ${'y'.repeat(60)}`, 7];
  for (const name of names) {
    const id = trackerId(name);
    assert.equal(/** @type {any} */ (checkEvent({ id: 'e', at: 1, type: 'tracker.take', tracker: id })).tracker, id, `${name}`);
    assert.equal(trackerId(id), id, `${name}`);
    assert.equal(trackerId(name), id);
  }
  assert.equal(trackerId('CART07'), 'CART07');
  assert.equal(trackerId('Cart 7'), trackerId('Cart-7'));
});

test('different devices keep different names', () => {
  const names = [
    'Cart 7', 'Cart 17', 'Cart 1 7', 'Cart 70', 'cart 7', '\u7403\u8f66 7', '\u8f66 7', '\u7403\u8f66 17', '\u041a\u0430\u0440\u0442 7', '\u{1f411}', '\u{1f410}',
    `${'Golf club cart number '.repeat(3)}7`, `${'Golf club cart number '.repeat(3)}17`,
  ];
  assert.equal(new Set(names.map(trackerId)).size, names.length);
});

test('the links set up a phone for golf', () => {
  const address = 'https://pace.example.org/track/s3cret_-A';
  const cart = clientLinks(address, 'Cart 7');
  assert.equal(cart.scan, `${address}?id=Cart-7&accuracy=highest&interval=60&distance=0&heartbeat=0&stop_detection=false`);
  assert.equal(cart.open, 'org.traccar.client://config?url=https%3A%2F%2Fpace.example.org%2Ftrack%2Fs3cret_-A&id=Cart-7&accuracy=highest&interval=60&distance=0&heartbeat=0&stop_detection=false');
  assert.equal(new URL(cart.open).searchParams.get('url'), address);
  assert.doesNotMatch(clientLinks(address, ' ').scan, /[?&]id=/);
});

test('a phone set up with a link reports under the name that the link gave it', () => {
  const id = new URL(clientLinks('https://host.test/track/s', 'Cart 7').scan).searchParams.get('id') ?? '';
  assert.equal(form(`id=${id}&lat=1&lon=1`)[0].device, trackerId('Cart 7'));
});
