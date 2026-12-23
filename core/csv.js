// Tables for a spreadsheet. A booking name comes from outside, and a cell that
// starts with "=" would be run as a formula on the computer of whoever opens
// the file, so such texts get an apostrophe in front.
// @ts-check

const FORMULA = /^[=+\-@\t\r]/;

/** @param {string|number|null} v */
function cell(v) {
  if (v === null || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return String(v);
  const text = FORMULA.test(v) ? `'${v}` : v;
  return /[",;\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Rows as a CSV file. It begins with a byte order mark, without it Excel spoils accents.
 * @param {(string|number|null)[][]} rows
 */
export const toCsv = rows => '\uFEFF' + rows.map(r => `${r.map(cell).join(',')}\r\n`).join('');
