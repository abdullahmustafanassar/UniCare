const utf8 = new TextEncoder();
const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const SHEET = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RELS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const clean = (value) => Array.from(String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''), (char) => {
  const point = char.codePointAt(0);
  return point >= 0xd800 && point <= 0xdfff ? '\uFFFD' : char;
}).join('');
const xml = (value) => value.replace(/[&<>"'\r]/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;', '\r': '&#13;',
})[char]);
const xlText = (value) => xml(clean(value).slice(0, 32767).replace(/[\uD800-\uDBFF]$/, '')
  .replace(/_x[0-9a-f]{4}_/gi, (token) => '_x005F_' + token.slice(1)));
const sheetName = (value) => {
  const name = clean(value).replace(/[\\/?*\[\]:\r\n\t]/g, ' ').trim().slice(0, 31)
    .replace(/[\uD800-\uDBFF]$/, '').replace(/^'+|'+$/g, '').trim();
  return !name || /^history$/i.test(name) ? 'CRM' : name;
};
const fileName = (value) => {
  const name = clean(value).replace(/[\x00-\x1F\x7F<>:"/\\|?*]/g, '-')
    .replace(/\.xlsx$/i, '').slice(0, 120).replace(/[\uD800-\uDBFF]$/, '')
    .replace(/^[. ]+|[. ]+$/g, '');
  return (name && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) ? name : 'unicare-crm') + '.xlsx';
};

function columnName(index) {
  let result = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    result = String.fromCharCode(65 + (n - 1) % 26) + result;
  }
  return result;
}

function rowXml(values, number, columns, header = false) {
  return '<row r="' + number + '">' + columns.map((column, index) => {
    const value = values[index];
    const ref = column + number;
    if (!header && typeof value === 'number' && Number.isFinite(value)) {
      return '<c r="' + ref + '"><v>' + value + '</v></c>';
    }
    if (!header && typeof value === 'boolean') {
      return '<c r="' + ref + '" t="b"><v>' + Number(value) + '</v></c>';
    }
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xlText(value) + '</t></is></c>';
  }).join('') + '</row>';
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n >>> 0;
});
function crc32(bytes) {
  let n = 0xffffffff;
  for (const byte of bytes) n = (n >>> 8) ^ crcTable[(n ^ byte) & 0xff];
  return (n ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  let cursor = 0;
  let centralLength = 0;
  const files = entries.map(([name, data]) => {
    const path = utf8.encode(name);
    const bytes = utf8.encode(data);
    const offset = cursor;
    cursor += 30 + path.length + bytes.length;
    centralLength += 46 + path.length;
    return { path, bytes, offset, crc: crc32(bytes) };
  });
  if (cursor + centralLength + 22 > 0xffffffff) throw new RangeError('Excel export exceeds ZIP size limit.');
  const out = new Uint8Array(cursor + centralLength + 22);
  const view = new DataView(out.buffer);
  const u16 = (offset, value) => view.setUint16(offset, value, true);
  const u32 = (offset, value) => view.setUint32(offset, value, true);
  const central = cursor;
  for (const { path, bytes, offset, crc } of files) {
    u32(offset, 0x04034b50);
    u16(offset + 4, 20);
    u16(offset + 6, 0x800);
    u16(offset + 12, 33);
    u32(offset + 14, crc);
    u32(offset + 18, bytes.length);
    u32(offset + 22, bytes.length);
    u16(offset + 26, path.length);
    out.set(path, offset + 30);
    out.set(bytes, offset + 30 + path.length);
    u32(cursor, 0x02014b50);
    u16(cursor + 4, 20);
    u16(cursor + 6, 20);
    u16(cursor + 8, 0x800);
    u16(cursor + 14, 33);
    u32(cursor + 16, crc);
    u32(cursor + 20, bytes.length);
    u32(cursor + 24, bytes.length);
    u16(cursor + 28, path.length);
    u32(cursor + 42, offset);
    out.set(path, cursor + 46);
    cursor += 46 + path.length;
  }
  u32(cursor, 0x06054b50);
  u16(cursor + 8, files.length);
  u16(cursor + 10, files.length);
  u32(cursor + 12, centralLength);
  u32(cursor + 16, central);
  return out;
}

export function buildWorkbook({ sheet, headers, rows }) {
  if (!Array.isArray(headers) || !headers.length || headers.length > 16384
    || !Array.isArray(rows) || rows.length > 1048575
    || rows.some((row) => !Array.isArray(row) || row.length > headers.length)) {
    throw new RangeError('Invalid Excel table dimensions.');
  }
  const columns = Array.from(headers, (_, index) => columnName(index));
  const end = columns.at(-1) + (rows.length + 1);
  return zip([
    ['[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + MIME + '.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', XML + '<Relationships xmlns="' + RELS + '"><Relationship Id="rId1" Type="' + OFFICE + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', XML + '<workbook xmlns="' + SHEET + '" xmlns:r="' + OFFICE + '"><sheets><sheet name="' + xlText(sheetName(sheet)) + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', XML + '<Relationships xmlns="' + RELS + '"><Relationship Id="rId1" Type="' + OFFICE + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', XML + '<worksheet xmlns="' + SHEET + '"><dimension ref="A1:' + end + '"/><sheetData>' + rowXml(headers, 1, columns, true) + rows.map((row, index) => rowXml(row, index + 2, columns)).join('') + '</sheetData><autoFilter ref="A1:' + end + '"/></worksheet>'],
  ]);
}

export function downloadWorkbook({ filename, sheet, headers, rows }) {
  const url = URL.createObjectURL(new Blob([buildWorkbook({ sheet, headers, rows })], { type: MIME }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName(filename);
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
