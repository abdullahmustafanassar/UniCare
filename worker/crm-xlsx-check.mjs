import assert from 'node:assert/strict';
import { buildWorkbook } from '../public/crm-xlsx.mjs';

const bytes = buildWorkbook({
  sheet: "'Visits: 2026/12'",
  headers: ['National ID', 'Notes', 'Price', 'Active'],
  rows: [
    ['00123', '=HYPERLINK("https://example.com","x")', 9.5, true],
    ['+20 11', 'عربي & <note>\u0000\r\n_x0041_', null, false],
    ['-1', '@SUM(A1:A2)', '  text  ', null],
  ],
});
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const u16 = (i) => view.getUint16(i, true);
const u32 = (i) => view.getUint32(i, true);
const decode = (start, end) => new TextDecoder(undefined, { fatal: true }).decode(bytes.subarray(start, end));

function crc32(data) {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (~crc) >>> 0;
}

const end = bytes.length - 22;
assert.equal(u32(end), 0x06054b50);
assert.equal(u16(end + 10), 5);
const central = u32(end + 16);
assert.equal(central + u32(end + 12), end);
const parts = new Map();
let cursor = central;
for (let i = 0; i < u16(end + 10); i++) {
  assert.equal(u32(cursor), 0x02014b50);
  assert.equal(u16(cursor + 10), 0, 'stored ZIP');
  const length = u16(cursor + 28);
  const offset = u32(cursor + 42);
  const size = u32(cursor + 20);
  const name = decode(cursor + 46, cursor + 46 + length);
  assert.equal(u32(offset), 0x04034b50);
  assert.equal(u32(offset + 18), size);
  const start = offset + 30 + u16(offset + 26) + u16(offset + 28);
  assert.equal(decode(offset + 30, offset + 30 + length), name);
  assert.ok(start + size <= central);
  assert.equal(u32(offset + 14), crc32(bytes.subarray(start, start + size)));
  assert.equal(u32(offset + 14), u32(cursor + 16));
  parts.set(name, decode(start, start + size));
  cursor += 46 + length + u16(cursor + 30) + u16(cursor + 32);
}
assert.equal(cursor, end);
assert.deepEqual([...parts.keys()], [
  '[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels',
  'xl/worksheets/sheet1.xml',
]);
assert.match(parts.get('[Content_Types].xml'), /spreadsheetml\.sheet\.main\+xml/);
assert.match(parts.get('_rels/.rels'), /Target="xl\/workbook\.xml"/);
assert.match(parts.get('xl/workbook.xml'), /name="Visits  2026 12" sheetId="1" r:id="rId1"/);
assert.match(parts.get('xl/_rels/workbook.xml.rels'), /Id="rId1".*Target="worksheets\/sheet1\.xml"/);
const xml = parts.get('xl/worksheets/sheet1.xml');
assert.match(xml, /autoFilter ref="A1:D4"/);
assert.match(xml, /t="inlineStr"><is><t xml:space="preserve">00123<\/t>/);
assert.match(xml, /t="inlineStr"><is><t xml:space="preserve">=HYPERLINK\(&quot;https:\/\/example\.com&quot;,&quot;x&quot;\)<\/t>/);
assert.match(xml, /t="inlineStr"><is><t xml:space="preserve">\+20 11<\/t>/);
assert.match(xml, /t="inlineStr"><is><t xml:space="preserve">-1<\/t>/);
assert.match(xml, /t="inlineStr"><is><t xml:space="preserve">@SUM\(A1:A2\)<\/t>/);
assert.doesNotMatch(xml, /<f[\s>]|\u0000/);
assert.match(xml, /عربي &amp; &lt;note&gt;&#13;\n_x005F_x0041_/);
assert.match(xml, /<c r="C2"><v>9\.5<\/v><\/c>/);
assert.match(xml, /<c r="D2" t="b"><v>1<\/v><\/c>/);
assert.throws(() => buildWorkbook({ headers: ['Only one'], rows: [[1, 2]] }), RangeError);
assert.doesNotThrow(() => buildWorkbook({ headers: ['Title'], rows: [] }));
console.log('CRM XLSX ZIP, OPC relationships, typed cells, and XML/formula-safety checks passed.');
