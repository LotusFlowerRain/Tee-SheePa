// QR codes for the links that staff and phones scan. Written out here so that a
// secret link is never sent to a website that draws codes.
// The numbers and rules are those of ISO/IEC 18004: byte mode, error correction
// level M (a code still works with about 15 percent of it dirty or torn).
// @ts-check

/** Versions 1 to 20: check bytes in each block, and the number of blocks, for level M. */
const CHECK_BYTES = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

/** The eight patterns that may be laid over the data, so that it has no large plain areas. @type {((x: number, y: number) => boolean)[]} */
const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0,
];

/** Rows of modules, true is dark. null is a place that is still free for data. @typedef {(boolean|null)[][]} Grid */

/**
 * The smallest QR code that holds a text, as rows of modules: true is dark.
 * Leave four modules of light space around it when drawing, scanners need that.
 * @param {string} text
 * @returns {boolean[][]}
 */
export function qrCode(text) {
  const bytes = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((_, k) => bytes.length <= capacity(k + 1)) + 1;
  if (!version) throw new Error(`This text is too long for a QR code. Shorten it to ${capacity(BLOCKS.length)} plain letters or fewer.`);

  const base = fixedPatterns(version);
  const cells = freeCells(base);
  const stream = withChecks(dataBytes(bytes, version), version);
  // A few cells can be left over at the end. They count as zero.
  const bits = cells.map((_, k) => ((stream[k >> 3] ?? 0) >> (7 - (k & 7)) & 1) === 1);

  let best = /** @type {boolean[][]} */ ([]), least = Infinity;
  MASKS.forEach((mask, number) => {
    const grid = base.map(row => [...row]);
    cells.forEach(([x, y], k) => { grid[y][x] = bits[k] !== mask(x, y); });
    drawFormat(grid, number);
    const full = /** @type {boolean[][]} */ (grid);
    const points = penalty(full);
    if (points < least) { least = points; best = full; }
  });
  return best;
}

/**
 * All dark modules as one SVG path, one unit per module. The path follows the
 * outline of each dark area. Drawn as separate squares, thin light lines would
 * show between them at most sizes.
 * @param {boolean[][]} matrix
 */
export function qrPath(matrix) {
  const width = (matrix[0]?.length ?? 0) + 1;
  const dark = (/** @type {number} */ x, /** @type {number} */ y) => matrix[y]?.[x] ?? false;
  // Edges between dark and light with the dark side on the right, listed by the
  // corner they start from. Directions: 0 right, 1 down, 2 left, 3 up.
  /** @type {Map<number, number[]>} */
  const edges = new Map();
  const edge = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ way) => {
    const corner = y * width + x, there = edges.get(corner);
    if (there) there.push(way); else edges.set(corner, [way]);
  };
  matrix.forEach((row, y) => row.forEach((on, x) => {
    if (!on) return;
    if (!dark(x, y - 1)) edge(x, y, 0);
    if (!dark(x + 1, y)) edge(x + 1, y, 1);
    if (!dark(x, y + 1)) edge(x + 1, y + 1, 2);
    if (!dark(x - 1, y)) edge(x, y + 1, 3);
  }));

  const step = [1, width, -1, -width];
  let path = '';
  for (const [start, ways] of edges) {
    while (ways.length) {
      path += `M${start % width} ${Math.floor(start / width)}`;
      let at = start, way = /** @type {number} */ (ways.pop()), length = 0;
      const draw = () => { path += `${way % 2 ? 'v' : 'h'}${way < 2 ? length : -length}`; };
      for (;;) {
        at += step[way];
        length++;
        if (at === start) break;
        const next = /** @type {number} */ (edges.get(at)?.pop());
        if (next !== way) { draw(); way = next; length = 0; }
      }
      draw();
      path += 'z';
    }
  }
  return path;
}

/** Bytes for data and checks together: all modules without the fixed patterns. @param {number} version */
function totalBytes(version) {
  const n = alignment(version).length;
  let modules = (16 * version + 128) * version + 64;
  if (n) modules -= (25 * n - 10) * n - 55;
  if (version >= 7) modules -= 36;
  return modules >> 3;
}

/** @param {number} version */
const dataSize = version => totalBytes(version) - CHECK_BYTES[version - 1] * BLOCKS[version - 1];
/** Bits that say how long the text is. @param {number} version */
const lengthBits = version => (version < 10 ? 8 : 16);
/** Bytes of text that fit. @param {number} version */
const capacity = version => Math.floor((dataSize(version) * 8 - 4 - lengthBits(version)) / 8);

/** Where the small squares sit, the same list for rows and columns. @param {number} version */
function alignment(version) {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2, last = version * 4 + 10;
  const step = Math.ceil((last - 6) / (count - 1) / 2) * 2;
  return [6, ...Array.from({ length: count - 1 }, (_, k) => last - (count - 2 - k) * step)];
}

/** The text with its header, filled up to the size of the code. @param {Uint8Array} bytes @param {number} version */
function dataBytes(bytes, version) {
  const size = dataSize(version);
  const digits = '0100' // byte mode
    + bytes.length.toString(2).padStart(lengthBits(version), '0')
    + Array.from(bytes, b => b.toString(2).padStart(8, '0')).join('');
  const closed = digits + '0'.repeat(Math.min(4, size * 8 - digits.length));
  const data = (closed.match(/.{1,8}/g) ?? []).map(b => parseInt(b.padEnd(8, '0'), 2));
  for (let filler = 0xec; data.length < size; filler ^= 0xec ^ 0x11) data.push(filler);
  return data;
}

/** Split the data into blocks, add check bytes to each, and shuffle them so that one stain hits all blocks a little. @param {number[]} data @param {number} version */
function withChecks(data, version) {
  const count = BLOCKS[version - 1], checks = CHECK_BYTES[version - 1];
  const short = Math.floor(data.length / count), longer = data.length % count; // the last blocks hold one byte more
  const divisor = checkDivisor(checks);
  /** @type {number[][]} */
  const blocks = [];
  for (let k = 0, from = 0; k < count; k++) {
    const to = from + short + (k >= count - longer ? 1 : 0);
    blocks.push(data.slice(from, to));
    from = to;
  }
  const ends = blocks.map(b => checkBytes(b, divisor));
  /** @type {number[]} */
  const out = [];
  for (let k = 0; k <= short; k++) for (const b of blocks) if (k < b.length) out.push(b[k]);
  for (let k = 0; k < checks; k++) for (const e of ends) out.push(e[k]);
  return out;
}

/** Multiply in the field of 256 elements that the check bytes are computed in. @param {number} a @param {number} b */
function times(a, b) {
  let product = 0;
  for (let k = 7; k >= 0; k--) product = (product << 1) ^ ((product >> 7) * 0x11d) ^ ((b >> k & 1) * a);
  return product;
}

/** Reed-Solomon divisor of a degree, without its leading 1. @param {number} degree */
function checkDivisor(degree) {
  const divisor = [...Array(degree - 1).fill(0), 1];
  for (let k = 0, root = 1; k < degree; k++, root = times(root, 2)) {
    for (let j = 0; j < degree; j++) divisor[j] = times(divisor[j], root) ^ (divisor[j + 1] ?? 0);
  }
  return divisor;
}

/** The remainder of the data divided by the divisor. @param {number[]} data @param {number[]} divisor */
function checkBytes(data, divisor) {
  const rest = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ /** @type {number} */ (rest.shift());
    rest.push(0);
    divisor.forEach((d, k) => { rest[k] ^= times(d, factor); });
  }
  return rest;
}

/** Everything that does not depend on the text. @param {number} version @returns {Grid} */
function fixedPatterns(version) {
  const size = version * 4 + 17;
  /** @type {Grid} */
  const grid = Array.from({ length: size }, () => Array(size).fill(null));

  for (let k = 0; k < size; k++) grid[6][k] = grid[k][6] = k % 2 === 0;

  // The three large squares with the light band around them.
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let y = cy - 4; y <= cy + 4; y++) {
      for (let x = cx - 4; x <= cx + 4; x++) {
        const ring = Math.max(Math.abs(x - cx), Math.abs(y - cy));
        if (grid[y]?.[x] !== undefined) grid[y][x] = ring !== 2 && ring !== 4;
      }
    }
  }

  const places = alignment(version), last = places.length - 1;
  places.forEach((cy, row) => places.forEach((cx, column) => {
    if ((row === 0 && (column === 0 || column === last)) || (row === last && column === 0)) return; // a large square is there
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) grid[cy + y][cx + x] = Math.max(Math.abs(x), Math.abs(y)) !== 1;
  }));

  if (version >= 7) {
    const bits = version << 12 | remainder(version, 12, 0x1f25);
    for (let k = 0; k < 18; k++) {
      const a = size - 11 + k % 3, b = Math.floor(k / 3);
      grid[a][b] = grid[b][a] = (bits >> k & 1) === 1;
    }
  }
  drawFormat(grid, 0); // keeps the places free, the right mask number follows later
  return grid;
}

/** Write which mask was used, twice, next to the large squares. @param {Grid} grid @param {number} mask */
function drawFormat(grid, mask) {
  const size = grid.length;
  const bits = (mask << 10 | remainder(mask, 10, 0x537)) ^ 0x5412; // level M is 00 in front of the mask
  for (let k = 0; k < 15; k++) {
    const on = (bits >> k & 1) === 1;
    if (k < 8) grid[k < 6 ? k : k + 1][8] = on; else grid[8][k === 8 ? 7 : 14 - k] = on;
    if (k < 8) grid[8][size - 1 - k] = on; else grid[size - 15 + k][8] = on;
  }
  grid[size - 8][8] = true;
}

/** Check bits of the version and of the mask number. @param {number} value @param {number} bits @param {number} divisor */
function remainder(value, bits, divisor) {
  let rest = value;
  for (let k = 0; k < bits; k++) rest = (rest << 1) ^ ((rest >> (bits - 1)) * divisor);
  return rest;
}

/** The free cells in the order data is written: up and down in columns two wide, from the right. @param {Grid} grid */
function freeCells(grid) {
  const size = grid.length;
  /** @type {[number, number][]} */
  const cells = [];
  let up = true;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right--; // the dotted line takes this column
    for (let k = 0; k < size; k++) {
      const y = up ? size - 1 - k : k;
      for (const x of [right, right - 1]) if (grid[y][x] === null) cells.push([x, y]);
    }
    up = !up;
  }
  return cells;
}

/** How hard a code is to scan, by the four rules of the standard. The mask with the fewest points is used. @param {boolean[][]} grid */
function penalty(grid) {
  const size = grid.length;
  let points = 0, dark = 0;
  const rows = grid.map(row => row.map(Number).join(''));
  const columns = grid.map((_, x) => grid.map(row => Number(row[x])).join(''));
  for (const line of [...rows, ...columns]) {
    // Long runs of one colour.
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) points += run.length - 2;
    // Anything that looks like a large square. The space around the code is light too.
    points += 40 * (`0000${line}0000`.match(/(?=00001011101|10111010000)/g) ?? []).length;
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const on = grid[y][x];
      if (on) dark++;
      // Blocks of two by two in one colour.
      if (y && x && on === grid[y - 1][x] && on === grid[y][x - 1] && on === grid[y - 1][x - 1]) points += 3;
    }
  }
  // Too dark or too light overall, in steps of 5 percent.
  return points + 10 * Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
}
