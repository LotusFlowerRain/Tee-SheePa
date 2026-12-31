// Reading a tee sheet that somebody pasted: from Excel, a web page, a CSV file,
// a PDF or typed by hand. Every booking system writes it differently, so columns
// are found by their headings and their values, never by their place. Columns with
// personal details are left out. A line that was not understood is reported with a
// reason, and what is not certain becomes a question: a wrong sheet is worse than none.
// @ts-check
import { pathOf } from './course.js';
import { newId } from './day.js';
import { atTime, pad, parseClock } from './time.js';

/** @typedef {import('./types.d.ts').Course} Course */
/** @typedef {import('./types.d.ts').Day} Day */
/** @typedef {import('./types.d.ts').Group} Group */
/** @typedef {import('./types.d.ts').Mode} Mode */

/**
 * @typedef {object} SheetGroup
 * @property {number} minute        minutes since midnight
 * @property {number|null} hole     starting hole counted from 1, null when the sheet does not say
 * @property {number} order         0 for A, 1 for B when several groups start on one hole
 * @property {string} name          short enough to say on the radio, '' when the sheet has no name
 * @property {number} size
 * @property {string} carts
 * @property {Mode|null} mode
 * @property {9|18|null} holes
 * @property {string} note
 * @property {string} [players]  everybody, when the name leaves some of them out
 */
/**
 * @typedef {object} Sheet
 * @property {SheetGroup[]} groups  by time, then by starting hole
 * @property {number} open          times that nobody booked
 * @property {number} blocked       times that were taken out of the sheet on purpose
 * @property {{line: number, text: string, why: string}[]} skipped
 * @property {string[]} dropped     headings of columns with personal details
 * @property {string|null} date     "2026-06-13"
 * @property {string|null} course
 * @property {string[]} questions
 */
/** @typedef {{line: number, text: string, cells: string[]}} Line */
/** What the lines above say about the lines below. @typedef {{date: string|null, course: string|null, nine: string, hole: number|null, start: number|null, startSure: boolean}} Context */
/**
 * One line with a time or a starting hole, before lines are put together to groups.
 * @typedef {object} Row
 * @property {Line} line
 * @property {number|null} minute
 * @property {boolean} sure         AM or PM was written
 * @property {string|null} date
 * @property {string} nine          name of a nine or a course that does not say which hole it is
 * @property {number|null} hole
 * @property {number} order
 * @property {string} said          the words in the name columns, to recognise "MAINTENANCE"
 * @property {string[]} players
 * @property {number|null} count
 * @property {boolean} counted      the sheet has a column with the number of players
 * @property {boolean} noShows      somebody of the group stayed away, so the count beats the names
 * @property {string} carts
 * @property {Mode|null} mode
 * @property {number[]} holes
 * @property {string} note
 * @property {string} status
 * @property {boolean} team         one name stands for the whole team, "Blue Birds"
 * @property {boolean} apart        every line is a team of its own, also when two have the same start
 */

const MOST_TEXT = 3_000_000;
/** Longer cells and wider rows are not part of a tee sheet, and patterns get slow on them. */
const LONGEST_CELL = 500, MOST_CELLS = 200;
/** The start of a shotgun when the sheet does not say. */
const SHOTGUN = 8 * 60;
/** A group of which only one name is known. */
const USUAL_SIZE = 4;
/** Two of these and the mark between them fit into the 80 letters of a name in the log. */
const LONGEST_NAME = 38;
/** Larger parties are asked about. */
const LARGEST = 5;

/**
 * Read a pasted tee sheet.
 * @param {string} text
 * @returns {Sheet}
 */
export function readSheet(text) {
  if (text.length > MOST_TEXT) throw new Error('This text is too long for a tee sheet. Copy only the rows of one day.');
  const lines = toLines(tidyText(text));
  /** @type {Sheet} */
  const sheet = { groups: [], open: 0, blocked: 0, skipped: [], dropped: [], date: null, course: null, questions: [] };
  /** @type {Context} */
  const context = { date: null, course: null, nine: '', hole: null, start: null, startSure: false };

  const first = headerAt(lines, 0, 25);
  const blocks = first < 0 && isBlocks(lines);
  const rows = first >= 0 ? readTable(lines, sheet, context) : blocks ? readBlocks(lines, sheet, context) : readList(lines, sheet, context);

  settleDay(rows, sheet, context);
  settleTimes(rows, sheet, context);
  collect(rows, blocks, sheet);
  sheet.skipped.sort((a, b) => a.line - b.line);
  if (!sheet.groups.length && rows.length) sheet.questions.push('This sheet has times but no players. Should every time be a group of four?');
  return sheet;
}

/** @param {Sheet} sheet @param {Line} line @param {string} why */
const skip = (sheet, line, why) => { sheet.skipped.push({ line: line.line, text: oneSpace(scrub(line.text)).slice(0, 120), why }); };

const NO_TIME = 'This line has no tee time.';

/** One kind of line break, space, colon and dash, and no invisible marks: web pages and Word leave them in what is copied. @param {string} text */
const tidyText = text => text.replace(/[\u200b\u200e\u200f\u202a-\u202e\u2060\ufeff]/g, '')
  .replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n').replace(/[\u00a0\u3000]/g, ' ').replace(/[\u2013\u2014]/g, '-').replaceAll('：', ':')
  .replace(/(上|下)午 ?(\d{1,2}:\d\d(?::\d\d)?)/g, (_, half, time) => `${time} ${half === '上' ? 'AM' : 'PM'}`);

/* ---------- Lines and cells ---------- */

/** @param {string} text @returns {Line[]} */
function toLines(text) {
  if (text.includes('\t')) return split(text, '\t');
  // A comma also stands inside "Smith, John", so it only counts when the lines agree.
  for (const mark of [',', ';', '|']) {
    const lines = split(text, mark);
    if (headerAt(lines, 0, 25) >= 0) return lines;
    const timed = lines.filter(l => LEADING_TIME.test(l.text));
    if (timed.length && timed.every(l => l.cells.length > 1 && readTime(l.cells[0]))) return lines;
  }
  return text.split('\n').map((s, i) => tidy(i + 1, s, [s]));
}

/** @param {number} line @param {string} text @param {string[]} cells @returns {Line} */
const tidy = (line, text, cells) => ({
  line, text: text.slice(0, LONGEST_CELL).replace(/\s+/g, ' ').trim(), cells: cells.slice(0, MOST_CELLS).map(c => c.trim().slice(0, LONGEST_CELL)),
});

/** Split into cells. A cell in quotes may hold the mark and line breaks. @param {string} text @param {string} mark @returns {Line[]} */
function split(text, mark) {
  /** @type {Line[]} */
  const lines = [];
  let at = 0, number = 1, quotes = true;
  while (at < text.length) {
    const from = at, line = number;
    const cells = [];
    for (;;) {
      let cell = '';
      while (text[at] === ' ') at++;
      if (quotes && text[at] === '"') {
        let end = at + 1;
        while (end < text.length && (text[end] !== '"' || text[end + 1] === '"')) end += text[end] === '"' ? 2 : 1;
        if (end < text.length) {
          cell = text.slice(at + 1, end).replaceAll('""', '"');
          at = end + 1;
        } else quotes = false; // a lonely inch mark, not a quoted cell
      }
      while (at < text.length && text[at] !== mark && text[at] !== '\n') cell += text[at++];
      cells.push(cell);
      number += cell.split('\n').length - 1;
      if (text[at] !== mark) break;
      at++;
    }
    lines.push(tidy(line, text.slice(from, at), cells));
    at++;
    number++;
  }
  return lines;
}

/* ---------- Values ---------- */

/** @param {number} minute "8:10 AM" */
const clock = minute => `${Math.floor(minute / 60) % 12 || 12}:${pad(minute % 60)} ${minute % 1440 < 720 ? 'AM' : 'PM'}`;

/**
 * A time in a cell of its own, perhaps with the date in front of it.
 * @param {string} text @returns {{minute: number, sure: boolean, date: string|null}|null}
 */
function readTime(text) {
  const s = text.trim();
  const iso = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d)?(?:\.\d+)?(?:Z|[+-]\d\d:?\d\d)?$/.exec(s);
  if (iso) { // the clock at the course, so the offset does not matter
    const minute = parseClock(iso[2]);
    return minute === null ? null : { minute, sure: true, date: iso[1] };
  }
  if (/^0\.\d{3,}$/.test(s)) return { minute: Math.round(Number(s) * 1440), sure: true, date: null }; // Excel without the format
  const dated = /^(\S*\d[/-]\d+[/-]\d+)\s+(.+)$/.exec(s);
  const minute = parseClock(dated ? dated[2] : s);
  return minute === null ? null : { minute, sure: /[ap]\.?\s?(m\.?)?$/i.test(s), date: dated ? readDate(dated[1]) : null };
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The first date in a text. "06/07/2026" is read the American way. @param {string} text @returns {string|null} */
function readDate(text) {
  const month = (/** @type {string} */ s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  const names = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  let y = 0, m = 0, d = 0, x;
  if ((x = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text)) || (x = /^\s*(20\d\d)(\d\d)(\d\d)\s*$/.exec(text))) [y, m, d] = [+x[1], +x[2], +x[3]];
  else if ((x = /\b(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d\d)\b/.exec(text))) {
    [m, d, y] = [+x[1], +x[3], +x[4]];
    if (m > 12 || x[2] === '.') [m, d] = [d, m];
  } else if ((x = new RegExp(`\\b${names}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(text))) [y, m, d] = [+x[3], month(x[1]), +x[2]];
  else if ((x = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\.?\\s+${names}\\.?,?\\s+(\\d{4})\\b`, 'i').exec(text))) [y, m, d] = [+x[3], month(x[2]), +x[1]];
  if (y < 100) y += 2000;
  const real = new Date(Date.UTC(y, m - 1, d));
  return m && d && real.getUTCMonth() === m - 1 && real.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** "1A", "Hole 10", "Back nine", "Golf Club (10th Tee)". @param {string} text @returns {{hole: number, order: number}|null} */
function readStart(text) {
  const s = text.trim();
  const label = /^(?:(?:hole|tee)\s*)?#?\s*(\d{1,2})\s?-?([a-f])?$/i.exec(s);
  if (label) return startAt(Number(label[1]), label[2]);
  const tee = /\b(\d{1,2})(?:st|nd|rd|th)?\s+tee\b/i.exec(s);
  if (tee) return startAt(Number(tee[1]));
  if (/^front$|\bfront\s*(9|nine|side|tee)\b|\bfirst tee\b/i.test(s)) return startAt(1);
  return /^back$|\bback\s*(9|nine|side|tee)\b|\btenth tee\b/i.test(s) ? startAt(10) : null;
}
/** @param {number} hole @param {string} [letter] */
const startAt = (hole, letter) => (hole >= 1 && hole <= 72 ? { hole, order: letter ? letter.toUpperCase().charCodeAt(0) - 65 : 0 } : null);

const EMAIL = /[^\s,;<>()]+@[^\s,;<>()]+/g;
/** The American way, or in one piece. */
const PHONE = /(?:\+?\d{1,3}[ .-]?)?\(?\b\d{3}\)?[ .-]?\d{3}[ .-]\d{4}\b|\b\d{10,11}\b|\b\d{3}-\d{4}\b/g;
/** With a country code or a leading zero. With fewer than ten digits it can be "+3 12", three more players and their cart. */
const ABROAD = /(?:\+\d{1,3}(?: ?\(0\))?[ .-]?|\b0)\d{1,13}(?:[ .-]\d{2,8}){0,5}/g;
/** Take phone numbers and e-mail addresses out of a text. @param {string} s */
const scrub = s => s.replace(EMAIL, '').replace(ABROAD, m => (m.replace(/\D/g, '').length < 10 ? m : '')).replace(PHONE, '').trim();
/** @param {string} s */
const oneSpace = s => s.replace(/ {2,}/g, ' ');

// Each of these in English, Spanish and Chinese.
const CANCELLED = /cancel|deleted|void|anulad|取消|作废/i;
const NO_SHOW = /no.?show|no (se )?(present|asist)|未到|没到|缺席|爽约/i;
const BLOCKED = /\b(no tee times?|maintenance|closed|unavailable|not available|aerat\w*|aerif\w*|frost delay|starters? (time|gap)|do not book|blocked( off)?|bloquead[oa]s?|mantenimiento|cerrad[oa]s?|no disponible)\b|^block$|封场|维护|养护|保养|关闭|停用|不可预?[订约]/i;
/** Nobody is behind these words. */
const NOBODY = /^(open|available|empty|vacant|free|n\/a|none|libres?|disponibles?|vac[ií][oa]s?|空闲?|空位|可预?[订约]|未预?[订约]|无|[-_. ]+)$/i;
/** The status of a time that somebody could still book, "Available (4)". */
const FREE = /^(open|available|empty|vacant|free|libre|disponible|vac[ií][oa]|空|可预?[订约]|未预?[订约])/i;
/** A player whose name was not written down, often the name of the price. */
const UNNAMED = /^(guest|member|player|golfer|tba|tbd|x|single|walk[ -]?(in|on)|public|invitad[oa]|soci[oa]|jugadora?|acompañante|访客|客人|嘉宾|会员|散客|球员|球友)( ?(of|#)?.*\d)?$|\b(guest|rate)\b|\b(9|18)( holes?)?$|^#?\d+$/i;

/* ---------- Names ---------- */

/** Names that belong to a company or a team and make no sense in halves. */
const TOGETHER = /\b(team|group|league|corp|inc|llc|ltd|co|company|club|outing|party|family|school|college|university|association|assoc|society|bank|realty|church|foundation|seniors?|ladies|men'?s|women'?s|guests|twosome|threesome|foursome)\b|[#\d]/i;

/** "O'BRIEN" to "O'Brien". Names that are not all capitals stay as they are. @param {string} s */
function calm(s) {
  if (s !== s.toUpperCase() || !/\p{L}{2}/u.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase()).replace(/\bMc\p{L}/gu, m => `Mc${m[2].toUpperCase()}`);
}

/** What a marshal calls one player. @param {string} player */
function surname(player) {
  const s = player.replace(/\([^)]*\)|"[^"]*"|"/g, ' ').replace(/,?\s+(jr|sr|ii|iii|iv)\.?$/i, '').replace(/\s+/g, ' ').trim();
  if (TOGETHER.test(s)) return calm(s);
  if (/^[\p{Script=Han}\s·]+$/u.test(s)) return s.replace(/\s/g, ''); // the family name comes first, and all of it is short
  if (s.includes(',')) return calm(s.split(',')[0].trim());
  const words = s.split(' ').filter((w, i) => !(i === 0 && /^(mr|mrs|ms|dr)\.?$/i.test(w)));
  while (words.length > 1 && /^\p{L}\.?$/u.test(words[words.length - 1])) words.pop(); // "Adams A."
  const isSmall = (/** @type {string} */ w) => /^(de|del|la|le|di|da|dos|du|van|von|der|den|st\.?)$/i.test(w);
  // "Van Morrison" has a first name, "de la Cruz" and "van Dyke" have none.
  const small = words.findIndex((w, i) => i < words.length - 1 && isSmall(w) && (i > 0 || /^\p{Ll}/u.test(w) || isSmall(words[1])));
  return calm(words.slice(small >= 0 ? small : -1).join(' '));
}

/** @param {string[]} named */
const surnames = named => [...new Set(named.map(n => surname(n).slice(0, LONGEST_NAME).trim()))].filter(Boolean);
/** Everybody, when the name of the group leaves some of them out. A golfer who checks in is found by it. @param {string[]} players @param {string} label */
function everybody(players, label) {
  // Two of the same name are two people here.
  const all = players.filter(p => !UNNAMED.test(p)).map(p => surname(p).slice(0, LONGEST_NAME).trim()).filter(Boolean);
  return all.length > 1 && all.join(' / ') !== label ? all.join(', ').slice(0, 200) : '';
}

/** @param {string[]} players @param {number} size @param {boolean} known  the size stands in the sheet @param {Row} row  the first of the group */
function labelFor(players, size, known, { team, apart }) {
  const named = players.filter(p => !UNNAMED.test(p));
  if ((team && !known && named.length) || (apart && named.length === 1)) return calm(named[0]).slice(0, LONGEST_NAME).trim();
  const names = surnames(named);
  if (!names.length) return '';
  // Not "Smith +3" as on many tee sheets: on a board about minutes that looks like three minutes over.
  return names.length === 2 && size === 2 ? names.join(' / ') : names[0];
}

/**
 * The players in one cell. "Smith, John" is one person, "Smith, Jones, Brown" are three.
 * @param {string} cell @param {number|null} count
 */
function splitPlayers(cell, count) {
  /** @type {string[]} */
  const players = [];
  for (const part of cell.split(/\n|;|\||\/|[、，；]|\s[&+]\s|\s(?:and|And|AND|y)\s|\s{2,}/)) {
    const s = part.replace(/^[\s,:-]+|[\s,:-]+$/g, '').replace(/,\s*(jr|sr|ii|iii|iv)\b\.?/i, ' $1');
    if (!s || NOBODY.test(s)) continue;
    if (/^\p{Script=Han}{2,4}(\s\p{Script=Han}{2,4})+$/u.test(s)) { players.push(...s.split(/\s/)); continue; }
    const pairs = s.match(/[^\s,]+, [^\s,]+/g);
    const commas = s.split(/\s*,\s*/);
    if (pairs && pairs.length > 1 && pairs.join(' ') === s) players.push(...pairs); // "Adams, A Baker, B"
    else if (commas.length < 3) players.push(s);
    else if (count && commas.length === count * 2) for (let i = 0; i < commas.length; i += 2) players.push(`${commas[i]}, ${commas[i + 1]}`);
    else players.push(...commas.filter(Boolean));
  }
  return players;
}

/* ---------- Rows ---------- */

/** @param {Line} line @param {Context} context @returns {Row} */
const newRow = (line, context) => ({
  line, minute: null, sure: false, date: context.date, nine: context.nine, hole: context.hole, order: 0, said: '',
  players: [], count: null, counted: false, noShows: false, carts: '', mode: null, holes: [], note: '', status: '', team: false, apart: false,
});

/** Take what is not a name out of a text and note it. @param {string} text @param {Row} row @param {boolean} free  words as well, for lines without columns */
function takeHints(text, row, free) {
  let s = free ? scrub(text) : oneSpace(scrub(text)); // without columns, wide gaps are all that is left of them
  const take = (/** @type {RegExp} */ what, /** @type {(m: string[]) => void} */ use) => {
    s = s.replace(what, (...m) => { use(m); return '  '; });
  };
  take(/\((9|18)\)/g, m => row.holes.push(Number(m[1])));
  take(/\((?:walk\w*|w)\)/gi, () => { row.mode ??= 'walk'; });
  take(/\((?:rid\w+|cart|r)\)/gi, () => { row.mode = 'cart'; });
  take(/\s\+ ?(\d)\b/g, m => { row.count ??= Number(m[1]) + 1; });
  take(/\s(wht|blu|blk|grn|gld|slvr?|yel)\b\.?/gi, () => {}); // the tees they play from
  if (!free) return s.trim();
  s = s.replace(/\b(?:\w+ )?rate(?: (?:9|18))?\b/gi, ' ; Guest ; ');
  take(/\b(9|18)[ -]?holes?\b/gi, m => row.holes.push(Number(m[1])));
  take(/\b(?:walking|walkers|walk(?![ -]?(?:in|on)\b)|push ?carts?|trolley)\b/gi, () => { row.mode ??= 'walk'; });
  take(/\b(?:carts?|buggy|buggies)\s*#?\s*(\d+(?:\s*(?:,|&|\/|and)\s*\d+)*)/gi, m => takeCarts(m[1], row, false));
  take(/\b(?:riding|ride|carts?)\b/gi, () => { row.mode = 'cart'; });
  take(/\bparty of (\d)\b|\b(\d) ?(?:players?|golfers?|people|pax|ppl)\b|\bx ?(\d)\b|\((\d)\)/gi, m => { row.count ??= Number(m[1] ?? m[2] ?? m[3] ?? m[4]); });
  take(/\b(two|three|four|five)some\b/gi, m => { row.count ??= ['two', 'three', 'four', 'five'].indexOf(m[1].toLowerCase()) + 2; });
  return s.trim();
}

/** @param {string} text @param {Row} row @param {boolean} howMany  the column says how many carts, not which ones */
function takeCarts(text, row, howMany) {
  const s = text.trim();
  if (!s) return;
  if (/^(0|n|no|none|w|walk\w*|push.*|pull.*|trolley)$/i.test(s)) { row.mode ??= 'walk'; return; }
  row.mode = 'cart';
  if (howMany || /^(y|yes|x|r|rid\w+|carts?)$/i.test(s)) return;
  const numbers = s.match(/\b[a-z]{0,2}\d+[a-z]?\b/gi) ?? [s];
  row.carts = [...new Set([...row.carts.split(', '), ...numbers])].filter(Boolean).join(', ');
}

/** Lines that the printer added: they are never a player, a course or a nine. */
const PRINTED = /^(sep=|page\s*\d|(generated|printed|exported|created|updated|report(ed)?|(grand |sub ?)?totals?)\b)/i;

/**
 * Read a line that is not a booking: a date, the name of the course, a nine.
 * Returns false when it says nothing of use.
 * @param {Line} line @param {Context} context @param {boolean} [above]  it stands right above the headings
 */
function readTitle(line, context, above = false) {
  const cells = line.cells.filter(Boolean);
  const s = cells.join(' ').trim();
  if (PRINTED.test(s)) return false;
  let used = false;
  const date = readDate(s);
  if (date) { context.date = date; used = true; }
  const named = /^(?:golf )?course(?: name)?\s*:\s*(.+)$/i.exec(s);
  if (named) { context.course = named[1].trim(); return true; }
  const start = /shotgun|start|tee time/i.test(s) ? /\b(\d{1,2}[:.]\d\d\s*(?:[ap]\.?m\b)?|\d{1,2}\s*[ap]m\b)/i.exec(s) : null;
  const time = start && readTime(start[1]);
  if (time) { context.start = time.minute; context.startSure = time.sure; used = true; }
  if (used || cells.length !== 1) return used;
  const tee = readStart(s);
  if (tee) { context.hole = tee.hole; context.nine = ''; return true; }
  if (above && !/\b(tee|starter|marshal) ?(sheet|times?)\b/i.test(s)) { context.nine = s; context.hole = null; return true; }
  if (!context.course && s.length < 60 && /\b(golf (course|club|links)|country club|links|g\.?c|c\.?c)\b/i.test(s)) { context.course = s; return true; }
  return false;
}

/** @param {Sheet} sheet @param {Line} line @param {Context} context */
function titleOrSkip(sheet, line, context) {
  if (!readTitle(line, context)) skip(sheet, line, /^(generated|printed)\b/i.test(line.text) ? 'This line only says when the sheet was printed.' : NO_TIME);
}

/** @param {Line} line */
const isBlank = line => line.cells.every(c => !c);

/* ---------- Tables with headings ---------- */

/** @typedef {'time'|'actual'|'date'|'count'|'holes'|'cartCount'|'carts'|'ride'|'hole'|'front'|'back'|'course'|'status'|'notes'|'last'|'first'|'name'|'team'|'personal'} Field */

/** Headings in small letters without spaces and dots. The first match counts. @type {[Field, RegExp][]} */
const HEADINGS = [
  ['personal', /phone|mobile|^cell|mail|address|zip|postcode|^(member|membership|guest|pass|golf|player|customer|card)(#|no|num|number|id)$|handicap|^h(d)?cp|^index$|ghin|cdh|receipt|paid|payment|pric(e|ing)|fees?$|balance|birth|^dob$|^gender$|^sex$|chit|confirmation/],
  ['actual', /^(actual.*|turn(ed|time)?(at)?|(18)?finish(ed|time)?(at)?|end(ed|time)?(at)?|tee'?doff(at|time)?|off|in)$/],
  ['time', /^((scheduled|booking|reservation)?(tee|start|teeoff)?times?|start|teeoff|slot)$/],
  ['date', /^(tee|play|reservation|booking)?(date|day)$/],
  ['count', /^(#|count|((#|no|num|number)of)(players|golfers)|(player|golfer)count|party(size)?|groupsize|size|pax|qty)$/],
  ['holes', /^((#|no|num|number)of)?holes(played)?$|^9\/18$/],
  ['cartCount', /^(#|no|num|number)of(carts|buggies)$|^cartcount$/],
  ['carts', /^(golf)?(cart|buggy|buggie)s?(#|nos?|numbers?|assigned)?$/],
  ['ride', /^transport(ation)?$|^walk\/?rid(e|ing)$|^rid(e|ing)\/?walk$|^w\/r$|^walking$|^riding$/],
  ['hole', /^(start(ing)?)?(hole|nine|tee|teebox|side)(#|no|number|position)?$/],
  ['front', /^front(9|nine|side)?$/],
  ['back', /^back(9|nine|side)?$/],
  ['course', /^(golf)?course(name)?$|^facility$/],
  ['status', /^(reservation|booking)?(status|state)$|^in\/ns$/],
  ['notes', /^(reservation|booking)?(notes?|comments?|remarks?|details?)$/],
  ['last', /^(last|sur|family)name$|^last$/],
  ['first', /^(first|given)name$|^first$/],
  ['name', /^(golfer|player|member|guest|customer)s?#?\d*$|^p\d$|^(full|res|reservation|booking|player|golfer|customer|guest|member)?names?#?\d*$|^bookedby$/],
  ['team', /^(team|group)(name)?$|^title$/],
];

/** The same in Spanish and Chinese, without accents. @type {[Field, RegExp][]} */
const HEADINGS_ABROAD = [
  ['personal', /telefono|^tel$|movil|celular|correo|direccion|handicap|licencia|precio|pago|importe|saldo|dni|nacimiento|^sexo$|电话|手机|邮箱|地址|差点|会员[号卡]|身份证|价格|金额|费用|付款|生日|性别/],
  ['actual', /^(hora)?(real|fin|final|llegada|vuelta)$|^(实际|结束|完成|转场)(开球)?时间$/],
  ['time', /^(hora|horario|salida|hora(de)?(salida|inicio))$|^(预[订约]|开球|发球|出发)?时间$/],
  ['date', /^(fecha|dia)$|^(预[订约]|开球)?日期$/],
  ['count', /^(n[o]?|num|numero|cantidad)?(de)?(jugadores|personas|pax)$|^(打球)?人数$/],
  ['holes', /^(n[o]?|num|numero)?(de)?hoyos$|^洞数$/],
  ['carts', /^(carrito|carro|coche|buggy)s?(de?golf)?$|^(球车|车)(号|编号)?$/],
  ['ride', /^(transporte|apie)$|^(步行|乘车)$/],
  ['hole', /^(hoyo|tee)(de)?(salida|inicio)?$|^(起始|开球|出发)?(洞|洞号|球洞)$/],
  ['course', /^(campo|recorrido)$|^(球场|场地)$/],
  ['status', /^(estado|situacion)$|^(预[订约])?状态$/],
  ['notes', /^(nota|observacion|observaciones|comentario|comentarios|notas)$|^(备注|说明)$/],
  ['last', /^(primer)?apellidos?$/],
  ['name', /^(nombre|jugador|socio|cliente|invitado|reserva|titular)(completo|del?jugador)?\d*$|^(球员|球手|客人|会员|客户|预[订约]人|姓名|名字)(姓名)?\d*$/],
  ['team', /^(grupo|equipo)$|^(组别|球队|团队)(名称)?$/],
];

/** The number of players in a cell: "4", "3/4", "2 of 4", "4 players". */
const HOW_MANY = /^(\d{1,2})(\s*(\/|of)\s*\d{1,2})?(\s*(players?|golfers?))?$/i;

/** @param {string} heading @returns {Field|null} */
function fieldOf(heading) {
  const key = heading.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\d#/']/gu, '');
  return key ? [...HEADINGS, ...HEADINGS_ABROAD].find(([, words]) => words.test(key))?.[0] ?? null : null;
}

/** @param {Line} line */
function isHeader(line) {
  // Some programs write "teetime" into the first column of every row.
  if (line.cells.some(c => readTime(c))) return false;
  const fields = new Set(line.cells.map(fieldOf));
  fields.delete(null);
  if (fields.has('time')) return fields.size > 1 || line.cells.filter(c => fieldOf(c) === 'time').length > 1;
  return fields.has('hole') && (fields.has('name') || fields.has('last') || fields.has('team')); // a shotgun list
}

/** @param {Line[]} lines @param {number} from @param {number} count */
function headerAt(lines, from, count) {
  for (let i = from; i < Math.min(lines.length, from + count); i++) if (isHeader(lines[i])) return i;
  return -1;
}

/**
 * The columns that make one group: a sheet with two nines side by side has two of these.
 * @typedef {object} Layout
 * @property {number} time          column, -1 when the list only has starting holes
 * @property {number|null} hole     what the headings say about the start
 * @property {{at: number, hole: number|null, booker: boolean}[]} names  booker: the name of the booking, beside "Player 1" to "Player 4"
 * @property {boolean} team         the names are those of teams
 * @property {Partial<Record<Field, number>>} at
 */

/**
 * @param {Line[]} lines @param {number} head  index of the line with the headings
 * @param {Sheet} sheet
 * @returns {Layout[]}
 */
function readHeadings(lines, head, sheet) {
  const labels = lines[head].cells;
  const next = headerAt(lines, head + 1, Infinity);
  const rows = lines.slice(head + 1, next < 0 ? undefined : next);
  const values = (/** @type {number} */ i) => rows.map(l => l.cells[i] ?? '').filter(Boolean);
  const all = (/** @type {number} */ i, /** @type {RegExp} */ what) => values(i).length > 0 && values(i).every(v => what.test(v));

  const fields = labels.map((label, i) => {
    const field = fieldOf(label);
    if (field === 'personal' && !sheet.dropped.includes(label)) sheet.dropped.push(label);
    // The same heading means different things in different systems, the values decide.
    if (label.trim() === '#' && all(i, /^(9|18)$/)) return 'holes';
    // Not every value: there can be a total below them.
    if (field === 'name' && values(i).filter(v => HOW_MANY.test(v)).length * 2 > values(i).length) return 'count';
    if (field === 'hole' && !values(i).some(readStart) && !/nine/i.test(label)) return values(i).some(readTime) ? 'time' : null; // or the colour of the tee
    if (field === 'time' && !values(i).some(readTime) && values(i).some(readStart)) return 'hole'; // "Start" and "Salida" are also the tee
    if (field === 'carts' && values(i).length > 2 && all(i, /^[012]$/)) return 'cartCount';
    if (field === 'status' && /^in\/ns$/i.test(label) && !values(i).some(v => /^\d\/\d$/.test(v))) return null;
    return field;
  });
  const has = (/** @type {Field} */ f) => fields.includes(f);

  // "Front" and "Back" can head names, or times.
  let times = labels.flatMap((_, i) => (fields[i] === 'time' ? [i] : []));
  if (times.length) {
    const key = (/** @type {number} */ i) => labels[i].normalize('NFD').toLowerCase().replace(/[^\p{L}]/gu, '');
    const best = times.find(i => /tee|hora(de)?salida|[开发]球|出发/.test(key(i))) ?? times[0];
    times = times.filter(i => key(i) === key(best)); // the others say when they really started
  } else times = labels.flatMap((_, i) => ((fields[i] === 'front' || fields[i] === 'back') && values(i).some(readTime) ? [i] : []));

  const starts = times.map(i => {
    if (fields[i] === 'front') return 1;
    if (fields[i] === 'back') return 10;
    return times.length > 1 && head > 0 ? readStart(lines[head - 1].cells[i] ?? '')?.hole ?? null : null;
  });
  if (times.length > 1 && starts.includes(null)) {
    starts.forEach((_, k) => { starts[k] = k * 9 + 1; });
    sheet.questions.push(`This sheet has ${times.length === 2 ? 'two' : times.length} columns of times. Which tee is each one? From left to right they were read as hole ${starts.join(' and ')}.`);
  }

  const listed = labels.some((label, i) => fields[i] === 'name' && /(?<!\d)1\s*$/.test(label));
  return (times.length ? times : [-1]).map((time, k) => {
    /** @type {Layout} */
    const layout = { time, hole: starts[k] ?? null, names: [], team: !has('name') && !has('last') && has('team'), at: {} };
    /** @type {{hole: number|null, booker: boolean}|null} */
    let naming = null;
    labels.forEach((label, i) => {
      if (k > 0 && i >= times[0] && i < time) return;
      if (k < times.length - 1 && i >= times[k + 1]) return;
      const field = fields[i];
      if (field === 'name' || (field === 'team' && layout.team)) naming = { hole: null, booker: listed && !/\d\s*$/.test(label) };
      else if ((field === 'front' || field === 'back') && i !== time) naming = { hole: field === 'front' ? 1 : 10, booker: false };
      else if (label.trim()) naming = null; // columns without a heading carry on with the names
      if (naming) layout.names.push({ at: i, ...naming });
      else if (field) layout.at[field] ??= i;
    });
    return layout;
  });
}

/** @param {Line[]} lines @param {Sheet} sheet @param {Context} context @returns {Row[]} */
function readTable(lines, sheet, context) {
  /** @type {Row[]} */
  const rows = [];
  /** @type {Layout[]} */
  let layouts = [];
  /** The rows of the line before, for players listed below each other. @type {(Row|null)[]} */
  let open = [];
  lines.forEach((line, i) => {
    if (isBlank(line)) { open = []; return; }
    if (isHeader(line)) { layouts = readHeadings(lines, i, sheet); open = []; return; }
    let next = i + 1;
    while (next < lines.length && isBlank(lines[next])) next++;
    // The name of a nine, or of two nines side by side.
    if (next < lines.length && isHeader(lines[next]) && (readTitle(line, context, true) || line.cells.filter(Boolean).every(readStart))) return;
    const found = layouts.map((layout, k) => readTableRow(line, layout, context, open[k] ?? null));
    const fresh = found.flatMap(f => f ?? []);
    if (!fresh.length) { titleOrSkip(sheet, line, context); return; }
    rows.push(...fresh.filter(r => r.line === line)); // the others got one more player
    open = found.map(f => f?.[0] ?? null);
  });
  return rows;
}

/**
 * @param {Line} line @param {Layout} layout @param {Context} context @param {Row|null} before
 * @returns {Row[]|null} two rows when the front and the back share one column of times
 */
function readTableRow(line, layout, context, before) {
  const cell = (/** @type {Field} */ f) => line.cells[layout.at[f] ?? -1] ?? '';
  const names = layout.names.map(n => ({ ...n, text: line.cells[n.at] ?? '' })).filter(n => n.text).sort((a, b) => Number(a.booker) - Number(b.booker));
  if (cell('last') || cell('first')) names.push({ at: -1, hole: null, booker: false, text: [cell('last'), cell('first')].filter(Boolean).join(', ') });

  const time = layout.time < 0 ? null : readTime(line.cells[layout.time] ?? '');
  const start = readStart(cell('hole'));
  const below = !time && !(layout.time < 0 && start);
  if (below) {
    if (!before || !names.length || line.cells[layout.time] || PRINTED.test(names[0].text)) return null;
    if (!layout.team) {
      for (const n of names) addPlayers(before, n.text);
      takeCarts(cell('carts'), before, false);
      return [before];
    }
  }

  const sides = [...new Set(names.map(n => n.hole))];
  return (sides.length ? sides : [null]).map(side => {
    const row = newRow(line, context);
    if (time) Object.assign(row, { minute: time.minute, sure: time.sure });
    // One cell with the time or the hole can stand for several teams below each other.
    if (below && before) Object.assign(row, { minute: before.minute, sure: before.sure, hole: before.hole, order: before.order });
    row.date = time?.date ?? readDate(cell('date')) ?? context.date;
    const course = cell('course'), nine = start ? '' : cell('hole');
    row.nine = course && !readStart(course) ? course : nine || row.nine;
    row.hole = start?.hole ?? side ?? layout.hole ?? readStart(course)?.hole ?? row.hole;
    row.order = start?.order ?? row.order;
    row.team = layout.time < 0 || layout.team;
    row.apart = layout.team;
    row.counted = layout.at.count !== undefined;
    const count = HOW_MANY.exec(cell('count'));
    if (count) row.count = Number(count[1]);
    const inAndOut = /^(\d)\/([1-9])$/.exec(cell('status')); // three came, one did not
    if (inAndOut && inAndOut[1] !== '0') { row.count = Number(inAndOut[1]); row.noShows = true; }
    row.status = cell('status');
    if (/^(9|18)$/.test(cell('holes'))) row.holes.push(Number(cell('holes')));
    if (/^(w|walk\w*|push.*|pull.*|trolley)$/i.test(cell('ride'))) row.mode = 'walk';
    else if (/^(r|rid\w+|.*cart.*|buggy)$/i.test(cell('ride'))) row.mode = 'cart';
    takeCarts(cell('carts'), row, false);
    takeCarts(cell('cartCount'), row, true);
    row.note = oneSpace(scrub(cell('notes')));
    for (const n of names) if (n.hole === side) { if (n.booker && row.players.length) addBooker(row, n.text); else addPlayers(row, n.text); }
    return row;
  });
}

/** Who booked is one of the players that are listed, and not one more. @param {Row} row @param {string} text */
function addBooker(row, text) {
  const [booker] = splitPlayers(takeHints(text, row, false), null);
  if (!booker || row.players.some(p => surname(p).toLowerCase() === surname(booker).toLowerCase())) return;
  if (row.players.every(p => UNNAMED.test(p))) row.players[0] = booker;
  else row.note = [booker, row.note].filter(Boolean).join(', ');
}

/** @param {Row} row @param {string} text */
function addPlayers(row, text) {
  row.said = `${row.said} ${text}`.trim();
  row.players.push(...splitPlayers(takeHints(text, row, false), row.count));
}

/* ---------- Lists without headings ---------- */

const LEADING_TIME = /^\s*((?:\S*\d[/-]\d+[/-]\d+\s+)?\d{1,2}(?:[:.]\d\d){1,2}(?:[ap]|\s*[ap]\.?m\.?)?(?![\p{L}\d]|[.:]\d)|\d{1,2}\s*[ap]m\b|\d{4}-\d\d-\d\dT[\d:.+Z-]+)[\s,;:-]*(.*)$/isu;
const LEADING_HOLE = /^\s*(?:hole\s*)?#?(\d{1,2}\s?-?[a-f])\b[\s:.)-]*(.*)$/isu;
/** After a time the letter can be missing. */
const HOLE_WORD = /^\s*(?:hole|tee)\s*#?\s*(\d{1,2})\b[\s:.)-]*(.*)$/isu;

/** @param {Line[]} lines @param {Sheet} sheet @param {Context} context @returns {Row[]} */
function readList(lines, sheet, context) {
  /** @type {Row[]} */
  const rows = [];
  const timed = lines.some(l => LEADING_TIME.test(l.cells.find(Boolean) ?? ''));
  // Side by side nines lose their columns in a PDF, but the time is there twice.
  const twice = lines.filter(l => timesIn(l).length > 1).length > lines.filter(l => timesIn(l).length > 0).length / 2;
  for (const line of lines) {
    if (isBlank(line)) continue;
    const cells = line.cells.slice(line.cells.findIndex(Boolean));
    const time = LEADING_TIME.exec(cells[0]);
    if (time && twice) {
      timesIn(line).forEach((from, k, all) => {
        const half = LEADING_TIME.exec(line.cells.join('  ').slice(from, all[k + 1]));
        const row = half && readListRow(line, half[1], [half[2]], { ...context, hole: k * 9 + 1 });
        if (row) rows.push(row);
      });
      continue;
    }
    const row = time ? readListRow(line, time[1], [time[2], ...cells.slice(1)], context)
      : timed ? null : readListRow(line, '', cells, context);
    if (row) rows.push(row);
    else titleOrSkip(sheet, line, context);
  }
  if (twice) sheet.questions.push('This sheet has two times on a line. Which tee is each one? From left to right they were read as hole 1 and 10.');
  return rows;
}

/** Where the times on a line begin, when players may follow each of them. @param {Line} line */
const timesIn = line => [...line.cells.join('  ').matchAll(/(?<![\d:./-])\d{1,2}:\d\d(?![\d:])/g)].map(m => m.index);

/**
 * @param {Line} line @param {string} time  '' in a list of starting holes @param {string[]} cells  what follows it
 * @param {Context} context @returns {Row|null}
 */
function readListRow(line, time, cells, context) {
  const row = newRow(line, context);
  row.team = !time;
  const at = time ? readTime(time) : null;
  if (time) {
    if (!at) return null;
    Object.assign(row, { minute: at.minute, sure: at.sure, date: at.date ?? row.date });
  }
  const first = cells.findIndex(Boolean);
  const hole = LEADING_HOLE.exec(cells[first] ?? '') ?? (time ? HOLE_WORD.exec(cells[first] ?? '') : null);
  // After a time "4 C. Smith" is a group of four, and "4C Smith" starts on hole 4.
  if (hole && !(time && /^\s*\d+\s/.test(cells[first]))) {
    Object.assign(row, readStart(hole[1]));
    cells = cells.with(first, hole[2]);
  } else if (!time) return null;

  row.said = cells.filter(Boolean).join('  ');
  if (BLOCKED.test(row.said)) return row;
  for (const cell of cells) {
    for (const part of takeHints(cell, row, true).split(/(?<!,)\s{2,}/)) takeWords(part, row);
  }
  return row;
}

/** A piece of a line without headings: a number, or names with a number before or after them. @param {string} part @param {Row} row */
function takeWords(part, row) {
  const number = (/** @type {string} */ s) => {
    if (/^[1-5]$/.test(s) && row.count === null) row.count = Number(s);
    else if (/^(9|18)$/.test(s) && !row.holes.length && !row.players.length) row.holes.push(Number(s));
    else takeCarts(s, row, false);
  };
  let s = part.replace(/\s+/g, ' ').trim();
  if (/^\d+(\s*,\s*\d+)*$/.test(s)) { number(s); return; }
  const before = /^([1-5])\s+(?=\p{L})(.+)$/su.exec(s);
  if (before) { number(before[1]); s = before[2]; }
  // "Tony Alvarez 4 18 12, 13" was players, holes and carts before the columns were lost.
  const lost = /^(.*\p{L}[^\d#]*?)\s+(?:([1-5])\s+(9|18)|(9|18)\s+([1-5])|([1-5])|(9|18))(?:\s+(\d{1,3}(?:[\s,&]+\d{1,3})*))?$/su.exec(s);
  if (lost && /\d\s+\d/.test(s) && !/\b(team|group|flight|player)$/i.test(lost[1])) {
    s = lost[1];
    if (lost[2] ?? lost[5] ?? lost[6]) row.count ??= Number(lost[2] ?? lost[5] ?? lost[6]);
    if (lost[3] ?? lost[4] ?? lost[7]) row.holes.push(Number(lost[3] ?? lost[4] ?? lost[7]));
    takeCarts(lost[8] ?? '', row, false);
  }
  const after = /^(.*\p{L}[^\d#]*?)\s+(\d{1,3}(?:\s*,\s*\d{1,3})*)$/su.exec(s);
  if (after && !/\b(team|group|flight|player)$/i.test(after[1])) { s = after[1]; number(after[2]); }
  row.players.push(...splitPlayers(s, row.count));
}

/* ---------- One block of lines for each group ---------- */

const TEAM = /^team\s*#?\s*\d+$/i;

/** @param {Line} line */
const opensBlock = line => line.cells.some(c => TEAM.test(c) || /^(hole\s*#?\s*)?\d{1,2}\s?[a-f]$/i.test(c));

/** Every group is a heading such as "Team 1, Hole 1A" with its players below. @param {Line[]} lines */
function isBlocks(lines) {
  const list = lines.some(l => {
    const cells = l.cells.filter(Boolean);
    return LEADING_TIME.test(cells[0] ?? '') || (LEADING_HOLE.exec(cells[0] ?? '')?.[2] || (LEADING_HOLE.test(cells[0] ?? '') && cells.length > 1));
  });
  return !list && lines.some(opensBlock);
}

/** @param {Line[]} lines @param {Sheet} sheet @param {Context} context @returns {Row[]} */
function readBlocks(lines, sheet, context) {
  /** @type {Row[]} */
  const rows = [];
  /** @type {Row|null} */
  let row = null;
  for (const line of lines) {
    const cells = line.cells.filter(Boolean);
    if (!cells.length) { row = null; continue; }
    if (opensBlock(line)) {
      row = newRow(line, context);
      rows.push(row);
      for (const c of cells) {
        const time = readTime(c);
        if (time) Object.assign(row, { minute: time.minute, sure: time.sure });
        else if (!TEAM.test(c)) Object.assign(row, readStart(c));
        if (fieldOf(c) === 'personal' && !sheet.dropped.includes(c)) sheet.dropped.push(c);
      }
      continue;
    }
    // Beside the name there can be a flight and a handicap.
    const words = cells.filter(c => /\p{L}{2}/u.test(c));
    if (row && words.length) row.players.push(...splitPlayers(takeHints(words.find(c => c.includes(',')) ?? words[words.length - 1], row, false), null));
    else titleOrSkip(sheet, line, context);
  }
  return rows;
}

/* ---------- From rows to groups ---------- */

/** Keep one day and one name for the course. @param {Row[]} rows @param {Sheet} sheet @param {Context} context */
function settleDay(rows, sheet, context) {
  const dates = [...new Set(rows.map(r => r.date).filter(d => d !== null))];
  sheet.date = dates[0] ?? context.date;
  if (dates.length > 1) {
    sheet.questions.push(`This sheet has ${dates.length} days. Is ${sheet.date} the right one? The others were left out.`);
    const others = rows.filter(r => r.date !== null && r.date !== sheet.date);
    for (const line of new Set(others.map(r => r.line))) skip(sheet, line, 'This line is for another day.');
    for (const r of others) rows.splice(rows.indexOf(r), 1);
  }

  const nines = [...new Set(rows.map(r => r.nine).filter(Boolean))];
  sheet.course = [context.course, nines.length === 1 ? nines[0] : null].filter(Boolean).join(', ') || null;
  if (nines.length > 1) {
    sheet.questions.push(`This sheet has groups on ${nines.slice(0, 4).join(' and ')}. Which hole does each one start on?`);
    for (const r of rows) r.note = [r.nine, r.note].filter(Boolean).join(', '); // so that staff can still tell them apart
  } else for (const r of rows) r.nine = '';
}

/** Add what is missing in the times: AM or PM, and the start of a shotgun. @param {Row[]} rows @param {Sheet} sheet @param {Context} context */
function settleTimes(rows, sheet, context) {
  const shotgun = rows.filter(r => r.minute === null);
  for (const r of shotgun) Object.assign(r, { minute: context.start ?? SHOTGUN, sure: context.start === null || context.startSure });
  if (shotgun.length && context.start === null) sheet.questions.push(`The sheet does not say when they start. Is ${clock(SHOTGUN)} right?`);

  const by24 = rows.some(r => !r.sure && Number(r.minute) >= 780);
  let odd = 0, oddTime = 0, back = 0, backText = '';
  /** @type {Map<string, number>} */
  const last = new Map();
  for (const r of rows) {
    const side = `${r.nine} ${r.hole}`;
    const before = last.get(side) ?? 0;
    let m = Number(r.minute);
    // "1:08" after "12:00" is in the afternoon. Nobody tees off at 1:08 in the morning.
    if (!r.sure && !by24 && m < 720 && (m < 300 || (before >= 720 && m + 720 >= before && m + 720 - before <= 60))) m += 720;
    if (m < before) { back++; backText ||= `${clock(m)} comes after ${clock(before)} in the sheet. Is that time right?`; }
    if (m < 300 || m >= 1200) { odd++; oddTime ||= m; }
    last.set(side, m);
    r.minute = m;
  }
  if (odd) sheet.questions.push(`${clock(oddTime)} is an unusual tee time${odd > 1 ? `, and there are ${odd} like it` : ''}. Are AM and PM right?`);
  else if (back && back <= 2 && rows.length >= 6) sheet.questions.push(backText); // a list by name is never in order
}

/**
 * Put rows of the same start together and count what is left.
 * @param {Row[]} rows @param {boolean} blocks @param {Sheet} sheet
 */
function collect(rows, blocks, sheet) {
  const counting = rows.some(r => r.counted && r.count !== null);
  /** @type {Map<string, Row[]>} */
  const starts = new Map();
  for (const r of rows) {
    const nobody = !r.players.length;
    if (CANCELLED.test(r.status)) skip(sheet, r.line, 'This booking was cancelled.');
    else if (NO_SHOW.test(r.status)) skip(sheet, r.line, 'This group did not show up.');
    // Beside a time that is blocked or free, the number of players can be the number of places.
    else if ((!r.count || nobody) && BLOCKED.test(r.status)) sheet.blocked++;
    else if (!r.count && BLOCKED.test(r.said || r.note)) sheet.blocked++;
    else if (!nobody && r.players.every(p => BLOCKED.test(p))) sheet.blocked++;
    else if (nobody && (FREE.test(r.status) || r.count === 0 || (!r.count && !r.carts))) sheet.open++;
    else if (r.count === 0) skip(sheet, r.line, 'There is a name but the number of players is 0.');
    else if (counting && r.counted && r.count === null && r.players.length < 2) skip(sheet, r.line, 'There is a name but no number of players, so this looks like a time that is not for sale.');
    else {
      const key = [r.nine, r.hole, r.order, r.minute].join('|');
      starts.set(key, [...(starts.get(key) ?? []), r]);
    }
  }

  const all = [...starts.values()];
  // One line for each player, and every line repeats the size of the party.
  const repeated = all.length > 1 && all.some(s => s.length > 1) && all.every(s => s.every(r => r.count === s.length));
  /** @type {Row[][]} */
  const parties = [];
  let crowded = 0, crowdedAt = 0;
  for (const s of all) {
    if (s.length > 1 && s.every(r => r.apart)) { // A and B on the same tee
      parties.push(...s.map((r, k) => [{ ...r, order: r.order + k }]));
      if (s[0].hole === null) { crowded++; crowdedAt ||= Number(s[0].minute); }
      continue;
    }
    const total = s.reduce((n, r) => n + (r.count ?? r.players.length), 0);
    const single = s.every(r => r.players.length < 2 && r.count === null);
    if (s.length === 1 || repeated || single || total <= LARGEST) { parties.push(s); continue; }
    parties.push(...s.map(r => [r]));
    crowded++;
    crowdedAt ||= Number(s[0].minute);
  }
  if (crowded) sheet.questions.push(`More than one group starts at ${clock(crowdedAt)}${crowded > 1 ? ' and at other times' : ''}. Do they start on different holes?`);

  const named = parties.some(p => p.every(r => r.count === null) && p.flatMap(r => r.players).length > 1);
  let guessed = 0;
  const groups = parties.map(p => {
    const players = p.flatMap(r => r.players);
    const count = repeated ? p.length : p.every(r => r.count === null) ? null : p.reduce((n, r) => n + (r.count ?? r.players.length), 0);
    // A lonely name is one player where others are listed by name, but not below the heading "Team".
    const known = count !== null || blocks || players.length > 1 || (named && !p[0].apart);
    if (!known) guessed++;
    const size = !known ? USUAL_SIZE : p.some(r => r.noShows) ? Number(count) : Math.max(1, count ?? 0, players.length);
    const { minute, hole, order } = p[0];
    const nines = p.flatMap(r => r.holes);
    const short = nines.filter(n => n === 9).length;
    const notes = new Set(p.map(r => r.note).filter(Boolean));
    if (short && short < nines.length) notes.add(`${short} ${short === 1 ? 'plays' : 'play'} 9 holes`);
    const name = labelFor(players, size, known, p[0]), others = everybody(players, name);
    /** @type {SheetGroup} */
    const group = {
      minute: Number(minute), hole, order,
      name, size, ...(others ? { players: others } : {}),
      carts: [...new Set(p.flatMap(r => r.carts.split(', ')).filter(Boolean))].join(', ').slice(0, 24).replace(/[, ]+$/, ''),
      mode: p.some(r => r.mode === 'cart') ? 'cart' : p.some(r => r.mode === 'walk') ? 'walk' : null,
      holes: nines.length ? (nines.includes(18) ? 18 : 9) : null,
      note: [...notes].join(', '),
    };
    return { group, players: players.filter(n => !UNNAMED.test(n)).sort().join('|').toLowerCase(), line: p[0].line };
  }).sort((a, b) => a.group.minute - b.group.minute || (a.group.hole ?? 0) - (b.group.hole ?? 0) || a.group.order - b.group.order);

  // Some systems list a group again when it starts the back nine.
  /** @type {Map<string, SheetGroup[]>} */
  const met = new Map();
  for (const { group: g, players, line } of groups) {
    const before = met.get(players) ?? [];
    const earlier = before.find(f => g.minute - f.minute >= 90 && g.minute - f.minute <= 180
      && (g.hole === null ? players.includes('|') : f.hole !== g.hole)); // one name alone can be two families
    if (earlier) {
      earlier.holes = 18;
      skip(sheet, line, `This is the ${clock(earlier.minute)} group again, on its second nine.`);
      continue;
    }
    sheet.groups.push(g);
    if (players) met.set(players, [...before, g]);
  }

  const odd = rows.flatMap(r => r.players).find(p => /\p{L}.*\s\d+[\s,]+\d+$/u.test(p));
  if (odd) sheet.questions.push(`There are numbers after a name: ${odd.slice(0, 60)}. Are they players, holes or carts?`);
  if (guessed) sheet.questions.push(`The sheet does not say how many play in ${guessed === 1 ? 'one group' : `${guessed} groups`}. Is ${USUAL_SIZE} right?`);
  const large = sheet.groups.find(g => g.size > LARGEST);
  if (large) sheet.questions.push(`${large.size} players are down for ${clock(large.minute)}. Is that one group or more?`);
}

/* ---------- Into the day ---------- */

/**
 * The route and the starting point for a group. The one that begins where they
 * begin comes first, in a shotgun they join a route in the middle.
 * @param {SheetGroup} g @param {Course} course
 */
function routeFor(g, course) {
  const want = g.holes ?? course.routes[0].holes.length;
  const off = (/** @type {{holes: number[]}} */ r) => Math.abs(r.holes.length - want);
  const least = Math.min(...course.routes.map(off));
  const fit = course.routes.filter(r => off(r) === least);
  if (g.hole === null) return { route: fit[0].id, from: 0 };
  const hole = (g.hole - 1) % course.holes.length; // hole 10 of a nine hole course is its first
  const begins = fit.find(r => r.holes[0] === hole);
  if (begins) return { route: begins.id, from: 0 };
  const joins = fit.find(r => r.holes.includes(hole)) ?? course.routes.find(r => r.holes.includes(hole));
  return joins ? { route: joins.id, from: joins.holes.indexOf(hole) } : { route: fit[0].id, from: 0 };
}

/** The app keeps groups of up to eight. @param {number} size */
const fitSize = size => Math.min(8, Math.max(1, size));

/**
 * Events that put the groups into the day. The store adds `id` and `at`.
 * @param {SheetGroup[]} groups @param {Course} course @param {string} dayKey @param {number} now
 */
export function toEvents(groups, course, dayKey, now) {
  return groups.map((g, k) => ({
    type: /** @type {const} */ ('group.add'),
    group: newId(now + k), // ids sort in the order of the sheet, that decides who goes first on a shared tee
    tee: atTime(dayKey, g.minute, course.tz),
    name: g.name, size: fitSize(g.size), mode: g.mode ?? /** @type {Mode} */ ('cart'),
    ...routeFor(g, course),
    carts: g.carts, note: g.note.slice(0, 200), ...(g.players ? { players: g.players } : {}),
  }));
}

/** @param {string} name */
const plain = name => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
/** The names in "Adams / Baker" and "Adams +3". The number behind the name changes when somebody joins. @param {string} name */
const people = name => plain(name).replace(/\s*\+\d+$/, '').split(' / ');

/**
 * Compare a sheet with the day, for importing it again. Groups are the same when
 * time, starting hole and name agree. A sheet without starting holes agrees with
 * what staff have set since, and a name that is missing on one side agrees
 * with the only group there. Nothing is removed: `missing` lists groups that are no
 * longer on the sheet, for a person to decide. A group that has started is never
 * changed and never missing.
 * @param {SheetGroup[]} groups @param {Day} day @param {Course} course @param {string} dayKey
 * @param {number} [now]  when given, groups past their tee time count as started on a course that assumes so
 * @returns {{add: SheetGroup[], change: {id: string, patch: Partial<Group>}[], same: number, missing: string[]}}
 */
export function compareSheet(groups, day, course, dayKey, now = 0) {
  const left = new Set(Object.values(day.groups).sort((a, b) => (a.id < b.id ? -1 : 1)));
  const started = (/** @type {Group} */ g) => g.status !== 'booked' || g.startedAt !== null || g.seen.length > 0 || (course.assumeOnTime && g.tee <= now);
  const firstHole = (/** @type {{route: string, from: number}} */ g) => pathOf(course, g.route, g.from)[0];
  const place = (/** @type {SheetGroup} */ s) => {
    const tee = atTime(dayKey, s.minute, course.tz), hole = firstHole(routeFor(s, course));
    return [...left].filter(g => g.tee === tee && (s.hole === null || firstHole(g) === hole));
  };

  /** @type {Map<SheetGroup, Group>} */
  const pairs = new Map();
  /** @type {((s: SheetGroup, g: Group, here: Group[]) => boolean)[]} */
  const rules = [
    (s, g) => plain(s.name) === plain(g.name),
    (s, g) => people(s.name).some(p => p !== '' && people(g.name).includes(p)),
    (s, g, here) => (!s.name || !g.name) && here.length === 1,
  ];
  // The best matches first, so that a vague one never takes the place of a clear one.
  for (const rule of rules) {
    for (const s of groups) {
      if (pairs.has(s)) continue;
      const here = place(s);
      const g = here.find(one => rule(s, one, here));
      if (g) { pairs.set(s, g); left.delete(g); }
    }
  }

  /** @type {{id: string, patch: Partial<Group>}[]} */
  const change = [];
  for (const s of groups) {
    const g = pairs.get(s);
    if (!g || started(g)) continue;
    /** @type {Partial<Group>} */
    const patch = {};
    if (s.name && plain(s.name) !== plain(g.name)) patch.name = s.name;
    if (fitSize(s.size) !== g.size) patch.size = fitSize(s.size);
    if (s.name && (s.players ?? '') !== g.players) patch.players = s.players ?? '';
    if (s.carts && s.carts !== g.carts) patch.carts = s.carts;
    if (s.mode && s.mode !== g.mode) patch.mode = s.mode;
    if (s.note && !g.note) patch.note = s.note; // what staff wrote stays
    const way = routeFor({ ...s, hole: s.hole ?? firstHole(g) + 1 }, course);
    if (s.holes && pathOf(course, way.route, way.from).length !== pathOf(course, g.route, g.from).length) Object.assign(patch, way);
    if (Object.keys(patch).length) change.push({ id: g.id, patch });
  }
  return {
    add: groups.filter(s => !pairs.has(s)), change, same: pairs.size - change.length,
    missing: [...left].filter(g => !started(g)).map(g => g.id),
  };
}

/**
 * Tee times at a steady interval, for a course without a sheet to import.
 * @param {number} first @param {number} last  minutes since midnight, the last one counts
 * @param {number} interval  7.5 gives 7 and 8 minutes in turn
 * @returns {number[]}
 */
export function teeTimes(first, last, interval) {
  if (!(interval >= 1)) return [];
  return Array.from({ length: Math.max(0, Math.floor((last - first) / interval + 1e-9) + 1) }, (_, k) => first + Math.floor(k * interval + 1e-9));
}
