// Excel files, built here with a small ZIP writer.
// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateRawSync } from 'node:zlib';
import { cellsToText, readXlsx } from '../core/xlsx.js';
import { readSheet } from '../core/teesheet.js';

/**
 * @param {Record<string, string|Buffer>} files
 * @param {{store?: boolean, lie?: number}} [how]  store: do not pack. lie: the size the archive claims.
 */
function zip(files, how = {}) {
  /** @type {Buffer[]} */
  const parts = [], list = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const plain = Buffer.from(content), packed = how.store ? plain : deflateRawSync(plain), label = Buffer.from(name);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(how.store ? 0 : 8, 4);
    head.writeUInt32LE(crc32(plain), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(how.lie ?? plain.length, 18);
    head.writeUInt16LE(label.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\0', 'latin1'), head, place, label);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, label, packed);
    at += 30 + label.length + packed.length;
  }
  const names = Buffer.concat(list), end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(names.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, names, end]);
}

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const link = (/** @type {string} */ id, /** @type {string} */ type, /** @type {string} */ to) => `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${to}"/>`;
const STYLES = `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="[$-409]h:mm\\ AM/PM;@"/><numFmt numFmtId="165" formatCode="0.0 &quot;yards&quot;"/></numFmts>
  <cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="18"/><xf numFmtId="164"/><xf numFmtId="20"/><xf numFmtId="14"/><xf numFmtId="22"/><xf numFmtId="165"/></cellXfs></styleSheet>`;

/** A workbook with these sheets, each given as the XML of its rows. @param {(string|{rows: string, state: string})[]} sheets @param {{words?: string, book?: string, }} [more] @returns {Record<string, string>} */
const parts = (sheets, more = {}) => ({
  '_rels/.rels': `<Relationships>${link('r1', 'officeDocument', 'xl/workbook.xml')}</Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns:r="${OFFICE}">${more.book ?? ''}<sheets>${sheets.map((s, i) => `<sheet name="S${i}" sheetId="${i}" ${typeof s === 'string' ? '' : `state="${s.state}"`} r:id="s${i}"/>`).join('')}</sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((_, i) => link(`s${i}`, 'worksheet', i ? `worksheets/sheet${i}.xml` : '/xl/worksheets/sheet0.xml')).join('')}${link('w', 'sharedStrings', 'sharedStrings.xml')}${link('f', 'styles', 'styles.xml')}</Relationships>`,
  'xl/sharedStrings.xml': `<sst>${more.words ?? ''}</sst>`,
  'xl/styles.xml': STYLES,
  ...Object.fromEntries(sheets.map((s, i) => [`xl/worksheets/sheet${i}.xml`, `<worksheet><sheetData>${typeof s === 'string' ? s : s.rows}</sheetData></worksheet>`])),
});
/** @param {Parameters<typeof parts>} args */
const book = (...args) => zip(parts(...args));
/** @param {Parameters<typeof readXlsx>} args */
const cellsOf = async (...args) => (await readXlsx(...args)).cells;

test('shared texts, inline texts, numbers and formulas become text in their place', async () => {
  const words = '<si><t>Tee &amp; Time</t></si><si><r><t>Ad</t></r><r><t xml:space="preserve">ams </t></r><rPh><t>no</t></rPh></si><si/><si><t>&#74;&#xF6;</t></si>';
  const rows = `<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="s"><v>2</v></c><c r="E1" t="s"><v>3</v></c></row>
    <row r="3"><c r="B3"><v>4</v></c><c r="C3" t="inlineStr"><is><t>a &lt; b</t></is></c><c r="D3" t="str"><f>A1&amp;"x>"</f><v>sum</v></c><c r="E3" t="b"><v>1</v></c><c r="F3" t="e"><v>#REF!</v></c></row>
    <row r="9"><c r="A9" s="1"/></row>`;
  assert.deepEqual(await cellsOf(book([rows], { words })), [['Tee & Time', '', 'Adams ', '', 'Jö'], ['', '', '', '', ''], ['', '4', 'a < b', 'sum', 'TRUE']]);
});

test('dates and times look the way the format of the cell shows them', async () => {
  const cell = (/** @type {number} */ style, /** @type {number} */ n) => `<c s="${style}"><v>${n}</v></c>`;
  const rows = `<row>${cell(1, 7 / 24 + 10 / 1440)}${cell(2, 0.29861111111111)}${cell(3, 13 / 24)}${cell(4, 46186)}${cell(5, 46186.3125)}${cell(6, 0.3)}${cell(0, 0.1 + 0.2)}${cell(1, 0)}${cell(1, 0.5)}${cell(1, 0.29166666666)}</row>`;
  assert.deepEqual(await cellsOf(book([rows])), [['7:10 AM', '7:10 AM', '13:00', '2026-06-13', '2026-06-13 7:30', '0.3', '0.3', '12:00 AM', '12:00 PM', '7:00 AM']]);
  const mac = await cellsOf(book([`<row>${cell(4, 46186 - 1462)}</row>`], { book: '<workbookPr date1904="1"/>' }));
  assert.deepEqual(mac, [['2026-06-13']]);
});

test('the tab that was open is read, then the others until one fits, hidden ones last', async () => {
  const cell = (/** @type {string} */ s) => `<row><c t="inlineStr"><is><t>${s}</t></is></c></row>`, hidden = { rows: cell('hidden'), state: 'hidden' };
  assert.deepEqual(await readXlsx(book(['', hidden, cell('seen'), cell('later')])), { cells: [['seen']], tab: 'S2', tabs: ['S0', 'S2', 'S3'] });
  assert.deepEqual(await cellsOf(book(['', { rows: cell('hidden'), state: 'veryHidden' }])), [['hidden']]);
  assert.deepEqual(await readXlsx(book([''])), { cells: [], tab: '', tabs: ['S0'] });

  const week = book([cell('notes'), cell('Mon'), hidden, cell('Tue'), cell('Wed')], { book: '<bookViews><workbookView activeTab="3"/></bookViews>' });
  assert.deepEqual(await cellsOf(week), [['Tue']]);
  assert.deepEqual(await cellsOf(week, { tab: 'S4' }), [['Wed']]);
  assert.deepEqual(await cellsOf(week, { fits: ([[word]]) => word !== 'Tue' && word !== 'notes' }), [['Mon']]);
  assert.deepEqual(await cellsOf(week, { fits: () => false }), [['Tue']], 'nothing fits: the one that was open');
  assert.deepEqual(await cellsOf(book([hidden, cell('seen')], { book: '<workbookView activeTab="0"/>' })), [['seen']]);
});

test('names with a prefix, comments and files that are not packed are read as well', async () => {
  const files = parts(['']);
  files['xl/worksheets/sheet0.xml'] = '<x:worksheet><!-- <x:c> --><x:sheetData><x:row r=\'2\'><x:c r="B2" t="str"><x:v><![CDATA[a<b]]></x:v></x:c></x:row></x:sheetData></x:worksheet>';
  assert.deepEqual(await cellsOf(zip(files, { store: true })), [['', ''], ['', 'a<b']]);
});

test('an ArrayBuffer and a part of a larger one both work', async () => {
  const file = book(['<row><c><v>7</v></c></row>']);
  const large = new Uint8Array(file.length + 20);
  large.set(file, 10);
  assert.deepEqual(await cellsOf(large.subarray(10, 10 + file.length)), [['7']]);
  assert.deepEqual(await cellsOf(large.slice(10, 10 + file.length).buffer), [['7']]);
});

test('files of another kind are refused with a sentence that helps', async () => {
  await assert.rejects(readXlsx(Buffer.from('Time,Name\n7:00,Adams')), /not an Excel file.*paste/);
  await assert.rejects(readXlsx(Buffer.alloc(0)), /not an Excel file/);
  await assert.rejects(readXlsx(Buffer.from('d0cf11e0a1b11ae1', 'hex')), /old format or has a password/);
  await assert.rejects(readXlsx(zip({ 'word/document.xml': '<w/>' })), /damaged/);
  await assert.rejects(readXlsx(new Uint8Array(6 * 1024 * 1024)), /larger than 5 MB/);
});

test('a damaged file gives a sentence and never hangs', async () => {
  const file = book(['<row><c><v>7</v></c></row>']);
  for (let cut = 0; cut < file.length; cut += 97) await assert.rejects(readXlsx(file.subarray(0, cut)), /\.$/);
  for (let k = 0; k < file.length; k += 13) {
    const bad = Buffer.from(file);
    bad[k] ^= 0xff;
    await readXlsx(bad).catch(e => assert.match(e.message, /Excel file/, `byte ${k}: ${e.stack}`));
  }
});

test('a file that unpacks to something huge is stopped, also when it lies about its size', async () => {
  const files = { ...parts(['']), 'xl/worksheets/sheet0.xml': Buffer.alloc(60 * 1024 * 1024, ' ') };
  for (const how of [{}, { lie: 100 }]) {
    const bomb = zip(files, how);
    assert.ok(bomb.length < 1024 * 1024);
    await assert.rejects(readXlsx(bomb), /too large/);
  }
  await assert.rejects(readXlsx(book(['<row r="1000000"><c r="A1000000"><v>1</v></c></row>'])), /too large/);
  await assert.rejects(readXlsx(book(['<row><c r="XFD1"><v>1</v></c></row>'])), /too large/);
  const words = `<si><t>${'x'.repeat(100_000)}</t></si>`;
  await assert.rejects(readXlsx(book([`<row>${'<c t="s"><v>0</v></c>'.repeat(200)}</row>`], { words })), /too large/);
});

test('cells become the text that a tee sheet is read from', async () => {
  assert.equal(cellsToText([['a', 'b\tc'], ['say "hi"', 'x\ny']]), 'a\t"b\tc"\n"say ""hi"""\t"x\ny"');
  const head = ['Time', '#', 'Golfer', 'Cart'].map(s => `<c t="inlineStr"><is><t>${s}</t></is></c>`).join('');
  const rows = `<row>${head}</row><row><c s="1"><v>0.298611111111</v></c><c><v>4</v></c><c t="str"><v>SMITH, JOHN</v></c><c t="str"><v>12\n14</v></c></row>`;
  const { groups } = readSheet(cellsToText(await cellsOf(book([rows]))));
  assert.deepEqual(groups.map(g => [g.minute, g.name, g.size, g.carts]), [[430, 'Smith', 4, '12, 14']]);
});
