// The fixed codes in this file were read back with an independent decoder
// (jsQR), together with 600 others from version 1 to 20. A change that alters
// them has to be checked that way again.
// @ts-check
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { qrCode, qrPath } from '../core/qr.js';

/** Most bytes that fit in versions 1 to 20 at level M, from the table in the standard. */
const CAPACITY = [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287, 331, 362, 412, 450, 504, 560, 624, 666];
/** The 15 format bits for level M and masks 0 to 7, from the table in the standard. */
const FORMATS = [
  '101010000010010', '101000100100101', '101111001111100', '101101101001011',
  '100010111111001', '100000011001110', '100111110010111', '100101010100000',
];
/** The 18 version bits of a few versions, from the same place. */
const VERSIONS = /** @type {const} */ ([[7, '000111110010010100'], [8, '001000010110111100'], [14, '001110011000001101'], [20, '010100100110100110']]);

const LINK = 'https://pace.example.org/track/Zk3vQ9sT1xYb7LmN2pRw8c?id=Cart-7&accuracy=highest&interval=30&distance=0&heartbeat=0&stop_detection=false&note=back+nine+01';

const hash = (/** @type {boolean[][]} */ code) => createHash('sha256').update(code.map(row => row.map(Number).join('')).join('\n')).digest('hex');
/** Dark is 1, for a list of [x, y]. */
const read = (/** @type {boolean[][]} */ code, /** @type {number[][]} */ places) => places.map(([x, y]) => Number(code[y][x])).join('');
const upTo = (/** @type {number} */ n) => Array.from({ length: n }, (_, k) => k);

test('a short text gives the code that a scanner has confirmed', () => {
  assert.equal(qrCode('tee').map(row => row.map(on => (on ? '#' : '.')).join('')).join('\n'), `
#######..##...#######
#.....#....##.#.....#
#.###.#.#..##.#.###.#
#.###.#.##.##.#.###.#
#.###.#.###.#.#.###.#
#.....#.#.##..#.....#
#######.#.#.#.#######
........###..........
#.#####..#.#..#####..
..#....########..##.#
.#.#..###...#.##.###.
######..#.#####..##..
.##..######.#..#...#.
........#.#.#..#.####
#######..###.#..####.
#.....#.##.....##.###
#.###.#.#..#.#..#.#..
#.###.#.#..####..#...
#.###.#.###.#.##.....
#.....#..######..#...
#######.###.#..#..##.`.trim());
});

test('longer texts, links and other alphabets give the codes that a scanner has confirmed', () => {
  for (const [text, size, expected] of /** @type {const} */ ([
    ['Loch 7, \u7403\u573a \u{1f411}', 25, '8eb57e97201d84538e8d9652864b10e98ef67970f26cdc27f57681f15f035d6f'],
    [LINK, 53, 'a232e57bf9d79d252eb60b34b34962eed112a80b6d414089e40e1842eed5917f'],
    ['a'.repeat(122), 45, 'e2c80e80b235a56bb02f503ebc95807d91ae2a2d08244b1eba15e14dd8f28df4'],
    ['b'.repeat(213), 57, '46d6fbbf45bceba18e5e6dfc973ad1ea5ea3601f1d09882b50e87c7ef1ec9734'],
    ['c'.repeat(666), 97, '6f0af942732f5255972fd6c6f78693f4189d4eda410189655d99a728bf45113e'],
  ])) {
    const code = qrCode(text);
    assert.equal(code.length, size);
    assert.equal(hash(code), expected, text.slice(0, 20));
  }
});

test('the smallest code that fits is used, counted in bytes and not in letters', () => {
  const version = (/** @type {string} */ text) => (qrCode(text).length - 17) / 4;
  CAPACITY.forEach((most, k) => {
    assert.equal(version('x'.repeat(most)), k + 1);
    if (k + 1 < CAPACITY.length) assert.equal(version('x'.repeat(most + 1)), k + 2);
  });
  assert.equal(version(''), 1);
  assert.equal(version('\u7403'.repeat(4)), 1);
  assert.equal(version('\u7403'.repeat(5)), 2);
});

test('a text that is too long is refused with a sentence that says what to do', () => {
  for (const text of ['x'.repeat(667), '\u7403'.repeat(223)]) assert.throws(() => qrCode(text), /too long for a QR code\. Shorten it to 666 plain letters or fewer\.$/);
});

test('every version has its three large squares, dotted lines, format and version bits', () => {
  const square = ['11111110', '10000010', '10111010', '10111010', '10111010', '10000010', '11111110', '00000000'];
  CAPACITY.forEach((most, k) => {
    const code = qrCode('x'.repeat(most)), size = code.length, v = k + 1;
    const corner = (/** @type {(x: number, y: number) => number[]} */ turn) => upTo(8).map(y => read(code, upTo(8).map(x => turn(x, y))));
    assert.equal(size, v * 4 + 17);
    assert.ok(code.every(row => row.length === size && row.every(on => typeof on === 'boolean')));
    assert.deepEqual(corner((x, y) => [x, y]), square, `top left ${v}`);
    assert.deepEqual(corner((x, y) => [size - 1 - x, y]), square, `top right ${v}`);
    assert.deepEqual(corner((x, y) => [x, size - 1 - y]), square, `bottom left ${v}`);

    const between = upTo(size - 16).map(n => n + 8), dots = between.map(n => (n % 2 ? '0' : '1')).join('');
    assert.equal(read(code, between.map(n => [n, 6])), dots);
    assert.equal(read(code, between.map(n => [6, n])), dots);

    const first = read(code, [[0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8], [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0]]);
    const second = read(code, [...upTo(7).map(n => [8, size - 1 - n]), ...upTo(8).map(n => [size - 8 + n, 8])]);
    assert.ok(FORMATS.includes(first), `format ${first} of version ${v}`);
    assert.equal(second, first);
    assert.equal(code[size - 8][8], true);
  });
  for (const [v, bits] of VERSIONS) {
    const code = qrCode('x'.repeat(CAPACITY[v - 1])), size = code.length;
    const places = upTo(18).reverse().map(n => [Math.floor(n / 3), size - 11 + n % 3]);
    assert.equal(read(code, places), bits);
    assert.equal(read(code, places.map(([x, y]) => [y, x])), bits);
  }
});

test('the pattern over the data is chosen for each text', () => {
  const used = new Set(upTo(60).map(n => read(qrCode(`Cart ${n}`), [[2, 8], [3, 8], [4, 8]])));
  assert.ok(used.size > 4, `${used.size} patterns`);
});

test('the path covers the dark modules and nothing else, without lines inside a dark area', () => {
  for (const text of ['tee', LINK]) {
    const code = qrCode(text), size = code.length;
    const drawn = Array.from({ length: size }, () => Array(size).fill(false));
    /** @type {Set<string>} */
    const lines = new Set();
    let x = 0, y = 0;
    for (const [, letter, a, b] of qrPath(code).matchAll(/([A-Za-z])(-?\d+)?(?: (\d+))?/g)) {
      const by = Number(a);
      if (letter === 'M') { x = by; y = Number(b); }
      if (letter === 'h') x += by;
      if (letter === 'v') {
        for (let row = Math.min(y, y + by); row < Math.max(y, y + by); row++) {
          assert.ok(!lines.has(`${x} ${row}`), 'no line is drawn twice');
          lines.add(`${x} ${row}`);
          for (let k = x; k < size; k++) drawn[row][k] = !drawn[row][k];
        }
        y += by;
      }
      assert.ok('Mhvz'.includes(letter), letter);
    }
    assert.deepEqual(drawn, code);
  }
});

test('small shapes give the shortest path', () => {
  assert.equal(qrPath([[true, true], [true, true]]), 'M0 0h2v2h-2v-2z');
  assert.equal(qrPath([[false]]), '');
  assert.equal(qrPath([]), '');
});
