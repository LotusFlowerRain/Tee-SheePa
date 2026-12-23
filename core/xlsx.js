// Reading an Excel file (.xlsx) without a library. The file is a ZIP archive with
// XML inside. Only what a tee sheet needs is read: the text of the cells of one
// tab, with dates and times the way Excel shows them. It runs in browsers and in
// Node, so there is no DOMParser. A file can be made to be huge once it is
// unpacked, so everything has a limit.
// @ts-check
import { pad } from './time.js';

const MOST_FILE = 5 * 1024 * 1024;
/** All parts that are read, unpacked. A busy month of tee times is below 5 MB. */
const MOST_UNPACKED = 40 * 1024 * 1024;
const MOST_ROWS = 20_000, MOST_COLUMNS = 300, MOST_TEXT = 5_000_000;

const BROKEN = 'This Excel file is damaged and cannot be read. Open it in Excel, copy the cells and paste them here.';
const TOO_BIG = 'This Excel file is too large for a tee sheet. Copy the rows of one day and paste them here.';

/**
 * The cells of one tab as text. Many workbooks have a tab for every day, or notes in front, so the
 * one that was open when the file was saved comes first, then the others until one fits. Hidden tabs come last.
 * @param {ArrayBuffer|Uint8Array} buffer
 * @param {{tab?: string, fits?: (cells: string[][]) => boolean}} [wish]  tab: only this one. fits: whether it holds what is looked for
 * @returns {Promise<{cells: string[][], tab: string, tabs: string[]}>} the name of the tab, and of all that can be seen
 */
export async function readXlsx(buffer, { tab, fits = () => true } = {}) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length > MOST_FILE) throw new Error('This file is larger than 5 MB. Copy the rows of one day and paste them here.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This Excel file is in the old format or has a password. Open it in Excel, copy the cells and paste them here.');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('This is not an Excel file (.xlsx). Open it, copy the cells and paste them here.');

  const read = openZip(bytes);
  const main = target(await read('_rels/.rels'), /\/officeDocument$/, '') ?? 'xl/workbook.xml';
  const folder = main.slice(0, main.lastIndexOf('/') + 1);
  const book = await read(main);
  if (!book) throw new Error(BROKEN);
  const links = await read(`${folder}_rels/${main.slice(folder.length)}.rels`);

  /** @type {{name: string, part: string|null, hidden: boolean}[]} */
  const sheets = [];
  let from1904 = false, active = 0;
  for (const tag of tags(book)) {
    if (tag.name === 'workbookPr') from1904 = /^(1|true)$/.test(attribute(tag, 'date1904'));
    if (tag.name === 'workbookView') active = Number(attribute(tag, 'activeTab')) || 0;
    if (tag.name === 'sheet' && !tag.end) sheets.push({ name: attribute(tag, 'name'), part: target(links, attribute(tag, 'id'), folder), hidden: /hidden/i.test(attribute(tag, 'state')) });
  }
  const words = readWords(await read(target(links, /\/sharedStrings$/, folder) ?? ''));
  const formats = readFormats(await read(target(links, /\/styles$/, folder) ?? ''));
  const seen = sheets.filter(s => !s.hidden), tabs = seen.map(s => s.name);
  const order = [...new Set([sheets[active], ...seen].filter(s => s && !s.hidden)), ...sheets.filter(s => s.hidden)];
  /** @type {{cells: string[][], tab: string, tabs: string[]}|null} */
  let first = null;
  for (const { name, part } of tab === undefined ? order : sheets.filter(s => s.name === tab)) {
    const cells = readCells(await read(part ?? ''), words, formats, from1904);
    if (!cells.length) continue;
    const found = { cells, tab: name, tabs: tabs.includes(name) ? tabs : [name, ...tabs] };
    if (fits(cells)) return found;
    first ??= found;
  }
  return first ?? { cells: [], tab: tab ?? '', tabs };
}

/**
 * Cells as tab separated text, the way Excel puts them on the clipboard.
 * @param {string[][]} cells
 */
export function cellsToText(cells) {
  return cells.map(row => row.map(c => (/[\t\n\r"]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join('\t')).join('\n');
}

/* ---------- ZIP ---------- */

/**
 * Read the list of files at the end of the archive. Returns a function that
 * unpacks one of them, '' when it is not there.
 * @param {Uint8Array} bytes
 */
function openZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && end > bytes.length - 65_600 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0 || view.getUint32(end, true) !== 0x06054b50) throw new Error(BROKEN);

  /** @type {Map<string, {at: number, packed: number, method: number, locked: boolean}>} */
  const files = new Map();
  try {
    let at = view.getUint32(end + 16, true);
    for (let k = view.getUint16(end + 10, true); k > 0; k--) {
      if (view.getUint32(at, true) !== 0x02014b50) throw new Error(BROKEN);
      const nameLength = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replaceAll('\\', '/').toLowerCase();
      files.set(name, {
        at: view.getUint32(at + 42, true), packed: view.getUint32(at + 20, true),
        method: view.getUint16(at + 10, true), locked: (view.getUint16(at + 8, true) & 1) === 1,
      });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
  } catch { throw new Error(BROKEN); }

  let room = MOST_UNPACKED;
  /** @param {string} name */
  return async name => {
    const file = files.get(name.toLowerCase());
    if (!file) return '';
    if (file.locked) throw new Error('This Excel file has a password. Open it in Excel, copy the cells and paste them here.');
    if (file.at + 30 > bytes.length || view.getUint32(file.at, true) !== 0x04034b50) throw new Error(BROKEN);
    const from = file.at + 30 + view.getUint16(file.at + 26, true) + view.getUint16(file.at + 28, true);
    const packed = bytes.subarray(from, from + file.packed);
    if (packed.length !== file.packed || (file.method !== 0 && file.method !== 8)) throw new Error(BROKEN);
    const content = file.method === 0 ? packed : await inflate(packed, room);
    room -= content.length;
    if (room < 0) throw new Error(TOO_BIG);
    return new TextDecoder().decode(content);
  };
}

/** Unpack, and stop as soon as it is more than allowed: the size in the archive can be a lie. @param {Uint8Array} packed @param {number} most */
async function inflate(packed, most) {
  const stream = new Blob([/** @type {Uint8Array<ArrayBuffer>} */ (packed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => { throw new Error(BROKEN); });
    if (done) break;
    size += value.length;
    if (size > most) {
      reader.cancel().catch(() => {});
      throw new Error(TOO_BIG);
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return all;
}

/* ---------- XML ---------- */

/** `text` is what stands between this tag and the one before. @typedef {{name: string, raw: string, end: boolean, empty: boolean, text: string}} Tag */

/** Every tag of a document in turn, names without their prefix. @param {string} xml @returns {Generator<Tag>} */
function* tags(xml) {
  let at = 0, text = '';
  for (;;) {
    const open = xml.indexOf('<', at);
    if (open < 0) return;
    text += decode(xml.slice(at, open));
    if (xml.startsWith('<!--', open) || xml.startsWith('<![CDATA[', open)) {
      const plain = xml[open + 2] === '[';
      const close = xml.indexOf(plain ? ']]>' : '-->', open);
      if (close < 0) return;
      if (plain) text += xml.slice(open + 9, close);
      at = close + 3;
      continue;
    }
    let close = open + 1, quote = '';
    while (close < xml.length && (quote || xml[close] !== '>')) {
      const c = xml[close++];
      if (quote ? c === quote : c === '"' || c === "'") quote = quote ? '' : c;
    }
    const raw = xml.slice(open + 1, close);
    const name = /^\/?(?:[\w.-]+:)?([\w.-]+)/.exec(raw)?.[1] ?? '';
    yield { name, raw, end: raw[0] === '/', empty: raw.endsWith('/'), text };
    at = close + 1;
    text = '';
  }
}

/** @param {Tag} tag @param {string} name */
function attribute(tag, name) {
  for (const m of tag.raw.matchAll(/\s(?:[\w.-]+:)?([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) if (m[1] === name) return decode(m[2] ?? m[3]);
  return '';
}

const NAMED = /** @type {Record<string, string>} */ ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" });
/** @param {string} s */
const decode = s => (s.includes('&') ? s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, number, name) => {
  if (name) return NAMED[name] ?? all;
  const code = hex ? parseInt(hex, 16) : Number(number);
  return code <= 0x10ffff ? String.fromCodePoint(code) : '';
}) : s);

/**
 * The part that a list of relations points at, by id or by the end of its type.
 * @param {string} links @param {string|RegExp} what @param {string} folder
 */
function target(links, what, folder) {
  for (const tag of tags(links)) {
    if (tag.name !== 'Relationship' || !(typeof what === 'string' ? attribute(tag, 'Id') === what : what.test(attribute(tag, 'Type')))) continue;
    const path = attribute(tag, 'Target');
    if (path[0] === '/') return path.slice(1);
    /** @type {string[]} */
    const steps = [];
    for (const s of (folder + path).split('/')) if (s === '..') steps.pop(); else if (s !== '.') steps.push(s);
    return steps.join('/');
  }
  return null;
}

/* ---------- Cells ---------- */

/** Texts are kept once and cells point at them by number. @param {string} xml */
function readWords(xml) {
  /** @type {string[]} */
  const words = [];
  let word = '', aside = false;
  for (const tag of tags(xml)) {
    if (tag.name === 'rPh') aside = !tag.end; // how to pronounce it, not part of the text
    else if (tag.name === 't' && tag.end && !aside) word += tag.text;
    else if (tag.name === 'si') {
      if (tag.end || tag.empty) words.push(word);
      word = '';
    }
  }
  return words;
}

/** @typedef {{date: boolean, time: boolean, half: boolean}} Format */

/** What each style of the workbook does with a number, null when it stays a number. @param {string} xml */
function readFormats(xml) {
  /** @type {Map<string, string>} */
  const codes = new Map();
  /** @type {(Format|null)[]} */
  const formats = [];
  let inside = false;
  for (const tag of tags(xml)) {
    if (tag.name === 'numFmt') codes.set(attribute(tag, 'numFmtId'), attribute(tag, 'formatCode'));
    else if (tag.name === 'cellXfs') inside = !tag.end;
    else if (tag.name === 'xf' && inside && !tag.end) {
      const id = attribute(tag, 'numFmtId');
      formats.push(formatOf(codes.get(id) ?? BUILT_IN[id] ?? ''));
    }
  }
  return formats;
}

/** Formats that every Excel knows by number and that are not written into the file. @type {Record<string, string>} */
const BUILT_IN = {
  14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yy h:mm',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0',
};

/** @param {string} code  such as "h:mm AM/PM" @returns {Format|null} */
function formatOf(code) {
  // Only the part for positive numbers, without fixed text, colours and languages.
  const s = code.replace(/"[^"]*"|\\.|[_*]./g, '').replace(/\[(?!(h+|m+|s+)\])[^\]]*\]/gi, '').split(';')[0].toLowerCase();
  const half = /am\/pm|a\/p/.test(s);
  const letters = s.replace(/am\/pm|a\/p|general/g, '');
  const time = /[hs]/.test(letters), date = /[yd]/.test(letters) || (!time && /m/.test(letters));
  return date || time ? { date, time, half } : null;
}

/** A number as Excel shows it: a day is 1, so 7:10 AM is 0.2986. @param {number} n @param {Format|null|undefined} format @param {boolean} from1904 */
function show(n, format, from1904) {
  if (!format || n < 0 || n > 2_958_466) return String(Number(n.toPrecision(15)));
  const seconds = Math.round(n * 86_400);
  const minutes = Math.floor((seconds % 86_400) / 60), hour = Math.floor(minutes / 60);
  const parts = [];
  if (format.date) parts.push(new Date(Date.UTC(1899, 11, from1904 ? 30 + 1462 : 30) + Math.floor(seconds / 86_400) * 86_400_000).toISOString().slice(0, 10));
  if (format.time) parts.push(format.half ? `${hour % 12 || 12}:${pad(minutes % 60)} ${hour < 12 ? 'AM' : 'PM'}` : `${hour}:${pad(minutes % 60)}`);
  return parts.join(' ');
}

/** "C7" to 2, -1 when it is not a place. @param {string} place */
function columnOf(place) {
  const letters = /^[A-Z]{1,3}(?=\d)/i.exec(place)?.[0].toUpperCase() ?? '';
  let n = 0;
  for (const c of letters) n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

/**
 * @param {string} xml @param {string[]} words @param {(Format|null)[]} formats @param {boolean} from1904
 * @returns {string[][]} rows of the same width, without empty rows at the end
 */
function readCells(xml, words, formats, from1904) {
  /** @type {string[][]} */
  const rows = [];
  let row = -1, column = -1, type = '', style = 0, value = '', width = 0, length = 0, aside = false;
  for (const tag of tags(xml)) {
    if (tag.name === 'row' && !tag.end) {
      const number = Number(attribute(tag, 'r'));
      row = number >= 1 ? number - 1 : row + 1; // some programs leave the numbers out
      column = -1;
    } else if (tag.name === 'c' && !tag.end) {
      const place = columnOf(attribute(tag, 'r'));
      column = place < 0 ? column + 1 : place;
      type = attribute(tag, 't');
      style = Number(attribute(tag, 's'));
      value = '';
    } else if (tag.name === 'rPh') aside = !tag.end;
    else if (tag.end && (tag.name === 'v' || (tag.name === 't' && !aside))) value += tag.text;
    else if (tag.name === 'c' && value !== '') {
      const text = type === 's' ? words[Number(value)] ?? ''
        : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE')
          : type === 'e' ? ''
            : type === '' || type === 'n' ? show(Number(value), formats[style], from1904) : value;
      if (!text.trim() || row < 0) continue;
      length += text.length; // thousands of cells can point at one long text
      if (row >= MOST_ROWS || column >= MOST_COLUMNS || length > MOST_TEXT) throw new Error(TOO_BIG);
      while (rows.length <= row) rows.push([]);
      while (rows[row].length < column) rows[row].push('');
      rows[row][column] = text;
      width = Math.max(width, column + 1);
    }
  }
  return rows.map(r => [...r, ...Array(width - r.length).fill('')]);
}
