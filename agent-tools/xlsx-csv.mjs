#!/usr/bin/env node
/**
 * yarn xlsx:csv — one sheet of an .xlsx or .xls workbook as CSV, for the
 * import tools (import_journal, import_bank_statement, …), which take CSV
 * text.
 *
 *   yarn xlsx:csv <file.xlsx|file.xls> [--sheet <name|index>] [--out <file.csv>] [--list]
 *
 * - Cached cell values are written (formulas are not evaluated).
 * - Cells with a date number format are written as YYYY-MM-DD (or
 *   YYYY-MM-DD hh:mm:ss when they carry a time).
 * - Numbers are written in JavaScript's shortest round-trip form, so a
 *   spreadsheet value such as 31415.300000000003 is kept exactly. "." is
 *   always their decimal sign, and they never end in 0 after it. A cell that
 *   holds text is kept as typed: 500.000 or 12.500 in the CSV comes from such
 *   a cell, never from a number (issue 471).
 * - .xls (Excel 97–2003, BIFF8, e.g. Vietcombank DigiBiz exports) gives the
 *   same cells as the same sheet saved as .xlsx (Spike 05). The file type is
 *   read from its first bytes, not its name.
 * - No dependencies: a small ZIP reader (node:zlib) and XML scanning; for
 *   .xls a small compound-file and BIFF8 record reader.
 *
 * Also importable: `readXlsxSheet(path, sheet)` returns rows of strings.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

/* ---------------- ZIP ---------------- */

function readZip(buffer) {
  // End of central directory: last occurrence of 0x06054b50.
  let eocd = -1;
  for (
    let i = buffer.length - 22;
    i >= Math.max(0, buffer.length - 65557);
    i--
  ) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a ZIP file (no end of central directory)');
  const count = buffer.readUInt16LE(eocd + 10);
  let p = buffer.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(p) !== 0x02014b50)
      throw new Error('bad ZIP central directory');
    const method = buffer.readUInt16LE(p + 10);
    const compressed = buffer.readUInt32LE(p + 20);
    const nameLen = buffer.readUInt16LE(p + 28);
    const extraLen = buffer.readUInt16LE(p + 30);
    const commentLen = buffer.readUInt16LE(p + 32);
    const local = buffer.readUInt32LE(p + 42);
    const name = buffer.toString('utf8', p + 46, p + 46 + nameLen);
    entries.set(name, { method, compressed, local });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      const lp = e.local;
      if (buffer.readUInt32LE(lp) !== 0x04034b50)
        throw new Error(`bad ZIP local header for ${name}`);
      const start =
        lp + 30 + buffer.readUInt16LE(lp + 26) + buffer.readUInt16LE(lp + 28);
      const data = buffer.subarray(start, start + e.compressed);
      if (e.method === 0) return data.toString('utf8');
      if (e.method === 8) return zlib.inflateRawSync(data).toString('utf8');
      throw new Error(`unsupported ZIP compression ${e.method} for ${name}`);
    },
  };
}

/* ---------------- XML helpers ---------------- */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescapeXml(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        )
      : ENTITIES[e]
  );
}
function attr(tag, name) {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? unescapeXml(m[1]) : null;
}
/** Text of every <t> in a fragment (rich text runs joined), phonetic runs dropped. */
function textOf(fragment) {
  const noPhonetic = fragment.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let out = '';
  for (const m of noPhonetic.matchAll(
    /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g
  ))
    out += unescapeXml(m[1] ?? '');
  return out;
}

/* ---------------- workbook ---------------- */

const BUILTIN_DATE_FORMATS = new Set([
  14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47,
]);

function isDateFormat(code) {
  // Strip quoted text, escapes and colour/condition brackets, then look for d/m/y/h/s.
  const bare = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[[^\]]*\]/g, '');
  return /[dmyhs]/i.test(bare) && !/^[#0.,%\s]*$/.test(bare);
}

function excelDate(serial, date1904) {
  // Days since 1899-12-30 (1900 system, Lotus leap-year bug included).
  const ms = Math.round((serial + (date1904 ? 1462 : 0)) * 86400000);
  const d = new Date(Date.UTC(1899, 11, 30) + ms);
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(
    d.getUTCDate()
  )}`;
  const secs =
    d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds();
  return secs
    ? `${day} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(
        d.getUTCSeconds()
      )}`
    : day;
}

// ISO cells already carry a calendar date. Keep the workbook's day and
// clock time independent of the time zone of the computer doing the import.
function isoDateCell(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.\d+)?Z?$/.exec(
    value
  );
  if (!match) return value;
  const [, day, time] = match;
  return time === '00:00:00' ? day : `${day} ${time}`;
}

function colIndex(ref) {
  const letters = /^([A-Z]+)/.exec(ref)[1];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function openWorkbook(path) {
  const buffer = fs.readFileSync(path);
  if (isCompoundFile(buffer)) {
    // A truncated or damaged file reads past its end: say so.
    const damaged = (f) => {
      try {
        return f();
      } catch (e) {
        if (e instanceof RangeError)
          throw new Error(
            'not a readable .xls (the file is truncated or damaged)'
          );
        throw e;
      }
    };
    const wb = damaged(() => openXlsWorkbook(buffer));
    return { sheets: wb.sheets, read: (w) => damaged(() => wb.read(w)) };
  }
  if (buffer.subarray(0, 2).toString('latin1') !== 'PK')
    throw new Error(
      'not an .xlsx or .xls workbook (an .xlsx is a ZIP file, an .xls a compound file; this is neither, e.g. a web page or CSV saved under that name)'
    );
  const zip = readZip(buffer);
  const workbook = zip.read('xl/workbook.xml') ?? '';
  const rels = zip.read('xl/_rels/workbook.xml.rels') ?? '';
  const date1904 = /<workbookPr\b[^>]*\sdate1904="(1|true)"/.test(workbook);
  const relTargets = new Map();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g))
    relTargets.set(attr(m[0], 'Id'), attr(m[0], 'Target'));
  const sheets = [];
  for (const m of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const target = relTargets.get(attr(m[0], 'r:id'));
    if (!target) continue;
    const file = target.startsWith('/')
      ? target.slice(1)
      : `xl/${target.replace(/^\.\//, '')}`;
    sheets.push({ name: attr(m[0], 'name'), file });
  }

  const shared = [];
  const sst = zip.read('xl/sharedStrings.xml');
  if (sst)
    for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g))
      shared.push(textOf(m[1] ?? ''));

  const dateStyles = new Set();
  const styles = zip.read('xl/styles.xml');
  if (styles) {
    const custom = new Map();
    for (const m of styles.matchAll(/<numFmt\b[^>]*>/g))
      custom.set(
        Number(attr(m[0], 'numFmtId')),
        attr(m[0], 'formatCode') ?? ''
      );
    const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1] ?? '';
    let i = 0;
    for (const m of xfs.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)) {
      const id = Number(attr(m[0], 'numFmtId') ?? 0);
      if (
        BUILTIN_DATE_FORMATS.has(id) ||
        (custom.has(id) && isDateFormat(custom.get(id)))
      )
        dateStyles.add(i);
      i++;
    }
  }

  return {
    sheets: sheets.map((s) => s.name),
    read(which = 0) {
      const sheet =
        typeof which === 'number' || /^\d+$/.test(String(which))
          ? sheets[Number(which)]
          : sheets.find((s) => s.name === which);
      if (!sheet)
        throw new Error(
          `no sheet ${which} (sheets: ${sheets.map((s) => s.name).join(', ')})`
        );
      const xml = zip.read(sheet.file);
      if (xml === null) throw new Error(`sheet file ${sheet.file} missing`);
      const rows = [];
      for (const rm of xml.matchAll(
        /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g
      )) {
        // A row can omit its number. Only the opening tag supplies it,
        // never a cell reference such as r="A17" in the body.
        const number = attr(rm[1], 'r');
        const r = number === null ? rows.length : Number(number) - 1;
        const cells = [];
        for (const cm of (rm[2] ?? '').matchAll(
          /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
        )) {
          const head = `<c${cm[1]}>`;
          const ref = attr(head, 'r');
          const type = attr(head, 't') ?? 'n';
          const style = Number(attr(head, 's') ?? 0);
          const body = cm[2] ?? '';
          // An empty formula cache is absent. Number('') would invent a
          // zero, a date in 1899 or a reference to the first shared string.
          const raw = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
          const v = type === 'str' ? raw : raw?.trim() || undefined;
          let value = '';
          if (type === 's')
            value = v !== undefined ? shared[Number(v)] ?? '' : '';
          else if (type === 'inlineStr')
            value = textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
          else if (type === 'str' || type === 'e')
            value = v !== undefined ? unescapeXml(v) : '';
          else if (type === 'd') value = isoDateCell(v ?? '');
          else if (type === 'b')
            value = v === '1' ? 'TRUE' : v === '0' ? 'FALSE' : '';
          else if (v !== undefined) {
            const num = Number(v);
            value =
              dateStyles.has(style) && Number.isFinite(num)
                ? excelDate(num, date1904)
                : String(num);
          }
          cells[ref ? colIndex(ref) : cells.length] = value;
        }
        rows[r] = Array.from(cells, (c) => c ?? '');
      }
      return Array.from(rows, (r) => r ?? []);
    },
  };
}

/* ---------------- XLS: Excel 97–2003 (BIFF8) ---------------- */

/*
 * An .xls file is a compound file (OLE2: a small FAT file system in 512- or
 * 4096-byte sectors) holding a `Workbook` stream of BIFF8 records. Read:
 * the shared strings (SST, run over CONTINUE records), text (LABELSST,
 * LABEL), numbers (NUMBER, RK, MULRK), formulas' cached values (FORMULA,
 * STRING), booleans and errors (BOOLERR), and each cell's number format
 * (XF, FORMAT) to write dates as dates. Excel 5.0/95 (BIFF5) is refused.
 */

const CFB_SIGNATURE = 'd0cf11e0a1b11ae1';
const ENDOFCHAIN = 0xfffffffe;

export function isCompoundFile(buffer) {
  return (
    buffer.length >= 512 &&
    buffer.subarray(0, 8).toString('hex') === CFB_SIGNATURE
  );
}

/** The named stream of a compound file (e.g. `Workbook`), or null. */
function readCompoundStream(buffer, wanted) {
  const u32 = (p) => buffer.readUInt32LE(p);
  const sectorSize = 1 << buffer.readUInt16LE(0x1e);
  const miniSize = 1 << buffer.readUInt16LE(0x20);
  const cutoff = u32(0x38);
  const offset = (id) => (id + 1) * sectorSize;
  if (sectorSize !== 512 && sectorSize !== 4096)
    throw new Error(`not a readable .xls (sector size ${sectorSize})`);

  // The FAT's own sectors: 109 in the header, the rest in the DIFAT chain.
  const fatSectors = [];
  for (let i = 0; i < 109; i++) fatSectors.push(u32(0x4c + i * 4));
  const perSector = sectorSize / 4;
  for (
    let d = u32(0x44), n = 0;
    d !== ENDOFCHAIN && d < 0xfffffffa && n < u32(0x48);
    n++
  ) {
    for (let i = 0; i < perSector - 1; i++)
      fatSectors.push(u32(offset(d) + i * 4));
    d = u32(offset(d) + (perSector - 1) * 4);
  }
  const fat = [];
  for (const s of fatSectors.slice(0, u32(0x2c)))
    for (let i = 0; i < perSector; i++) fat.push(u32(offset(s) + i * 4));

  const chain = (start, table) => {
    const ids = [];
    const seen = new Set();
    for (let id = start; id !== ENDOFCHAIN; id = table[id]) {
      if (id === undefined || id >= 0xfffffffa || seen.has(id))
        throw new Error('not a readable .xls (broken sector chain)');
      seen.add(id);
      ids.push(id);
    }
    return ids;
  };
  const readChain = (start) =>
    Buffer.concat(
      chain(start, fat).map((id) =>
        buffer.subarray(offset(id), offset(id) + sectorSize)
      )
    );

  const dir = readChain(u32(0x30));
  let root = null;
  let entry = null;
  for (let p = 0; p + 128 <= dir.length; p += 128) {
    const nameLen = dir.readUInt16LE(p + 0x40);
    const type = dir[p + 0x42];
    if (!type || nameLen < 2) continue;
    const name = dir.toString('utf16le', p, p + nameLen - 2);
    const e = {
      start: dir.readUInt32LE(p + 0x74),
      size: dir.readUInt32LE(p + 0x78),
    };
    if (type === 5) root = e;
    else if (type === 2 && name === wanted) entry = e;
  }
  if (!entry) return null;
  if (entry.size >= cutoff || !root)
    return readChain(entry.start).subarray(0, entry.size);
  // A small stream lives in the mini stream (the root entry's data).
  const miniStream = readChain(root.start);
  const miniFat = [];
  if (u32(0x3c) !== ENDOFCHAIN) {
    const table = readChain(u32(0x3c));
    for (let i = 0; i + 4 <= table.length; i += 4)
      miniFat.push(table.readUInt32LE(i));
  }
  return Buffer.concat(
    chain(entry.start, miniFat).map((id) =>
      miniStream.subarray(id * miniSize, (id + 1) * miniSize)
    )
  ).subarray(0, entry.size);
}

/** BIFF records: { op, data, at } (at: the record's offset in the stream). */
function* biffRecords(stream, from = 0) {
  for (let p = from; p + 4 <= stream.length; ) {
    const op = stream.readUInt16LE(p);
    const len = stream.readUInt16LE(p + 2);
    yield { op, data: stream.subarray(p + 4, p + 4 + len), at: p };
    p += 4 + len;
  }
}

/**
 * A reader over one record and its CONTINUE records. Where characters of a
 * string run into the next record, that record starts with a flags byte
 * again (compressed or not).
 */
function continuedReader(parts) {
  const data = Buffer.concat(parts);
  const bounds = [];
  let at = 0;
  for (const p of parts.slice(0, -1)) bounds.push((at += p.length));
  let pos = 0;
  return {
    get pos() {
      return pos;
    },
    u8: () => data[pos++],
    u16() {
      const v = data.readUInt16LE(pos);
      pos += 2;
      return v;
    },
    u32() {
      const v = data.readUInt32LE(pos);
      pos += 4;
      return v;
    },
    skip(n) {
      pos += n;
    },
    chars(count, high) {
      let out = '';
      let wide = high;
      for (let i = 0; i < count; i++) {
        if (bounds.includes(pos)) wide = (data[pos++] & 1) === 1;
        if (wide) {
          out += String.fromCharCode(data.readUInt16LE(pos));
          pos += 2;
        } else out += String.fromCharCode(data[pos++]);
      }
      return out;
    },
    get done() {
      return pos >= data.length;
    },
  };
}

/** XLUnicodeRichExtendedString (SST) at the reader's position. */
function sstString(r) {
  const count = r.u16();
  const flags = r.u8();
  const runs = flags & 0x08 ? r.u16() : 0;
  const ext = flags & 0x04 ? r.u32() : 0;
  const text = r.chars(count, (flags & 1) === 1);
  r.skip(runs * 4 + ext);
  return text;
}

/** XLUnicodeString (LABEL, STRING, FORMAT): u16 length, flags, characters. */
function xlString(data, at = 0, lengthBytes = 2) {
  const count = lengthBytes === 2 ? data.readUInt16LE(at) : data[at];
  const flags = data[at + lengthBytes];
  const start = at + lengthBytes + 1;
  return flags & 1
    ? data.toString('utf16le', start, start + count * 2)
    : data.toString('latin1', start, start + count);
}

function rkNumber(rk) {
  let v;
  if (rk & 2) v = rk >> 2;
  else {
    const b = Buffer.alloc(8);
    b.writeUInt32LE((rk & 0xfffffffc) >>> 0, 4);
    v = b.readDoubleLE(0);
  }
  return rk & 1 ? v / 100 : v;
}

const BIFF_ERRORS = {
  0x00: '#NULL!',
  0x07: '#DIV/0!',
  0x0f: '#VALUE!',
  0x17: '#REF!',
  0x1d: '#NAME?',
  0x24: '#NUM!',
  0x2a: '#N/A',
};

export function openXlsWorkbook(buffer) {
  const stream =
    readCompoundStream(buffer, 'Workbook') ??
    readCompoundStream(buffer, 'Book');
  if (!stream) throw new Error('not an Excel workbook (no Workbook stream)');
  const records = biffRecords(stream);
  const first = records.next().value;
  if (!first || first.op !== 0x0809 || first.data.readUInt16LE(0) !== 0x0600)
    throw new Error(
      'an Excel 5.0/95 or older workbook: only Excel 97–2003 (BIFF8) .xls is read; save it as .xlsx'
    );

  let date1904 = false;
  const formats = new Map();
  const xfFormats = [];
  const sheets = [];
  const shared = [];
  let sstParts = null;
  const flushSst = () => {
    if (!sstParts) return;
    const r = continuedReader(sstParts);
    r.skip(4);
    const unique = r.u32();
    for (let i = 0; i < unique && !r.done; i++) shared.push(sstString(r));
    sstParts = null;
  };
  for (const { op, data } of records) {
    if (sstParts && op === 0x003c) {
      sstParts.push(data);
      continue;
    }
    flushSst();
    if (op === 0x000a) break;
    else if (op === 0x0022) date1904 = data.readUInt16LE(0) === 1;
    else if (op === 0x041e)
      formats.set(data.readUInt16LE(0), xlString(data, 2));
    else if (op === 0x00e0) xfFormats.push(data.readUInt16LE(2));
    else if (op === 0x0085)
      sheets.push({
        name: xlString(data, 6, 1),
        at: data.readUInt32LE(0),
        kind: data[5],
      });
    else if (op === 0x00fc) sstParts = [data];
  }
  flushSst();
  const isDateXf = (xf) => {
    const id = xfFormats[xf];
    return (
      id !== undefined &&
      (BUILTIN_DATE_FORMATS.has(id) ||
        (formats.has(id) && isDateFormat(formats.get(id))))
    );
  };
  const worksheets = sheets.filter((s) => s.kind === 0);

  return {
    sheets: worksheets.map((s) => s.name),
    read(which = 0) {
      const sheet =
        typeof which === 'number' || /^\d+$/.test(String(which))
          ? worksheets[Number(which)]
          : worksheets.find((s) => s.name === which);
      if (!sheet)
        throw new Error(
          `no sheet ${which} (sheets: ${worksheets
            .map((s) => s.name)
            .join(', ')})`
        );
      const rows = [];
      const put = (r, c, value) => {
        (rows[r] ??= [])[c] = value;
      };
      const number = (r, c, xf, v) =>
        put(r, c, isDateXf(xf) ? excelDate(v, date1904) : String(v));
      let pendingString = null;
      for (const { op, data } of biffRecords(stream, sheet.at)) {
        if (op === 0x000a) break;
        const r = data.length >= 4 ? data.readUInt16LE(0) : 0;
        const c = data.length >= 4 ? data.readUInt16LE(2) : 0;
        if (op === 0x00fd) put(r, c, shared[data.readUInt32LE(6)] ?? '');
        else if (op === 0x0204) put(r, c, xlString(data, 6));
        else if (op === 0x0203)
          number(r, c, data.readUInt16LE(4), data.readDoubleLE(6));
        else if (op === 0x027e)
          number(r, c, data.readUInt16LE(4), rkNumber(data.readUInt32LE(6)));
        else if (op === 0x00bd) {
          const last = data.readUInt16LE(data.length - 2);
          for (let col = c, p = 4; col <= last; col++, p += 6)
            number(
              r,
              col,
              data.readUInt16LE(p),
              rkNumber(data.readUInt32LE(p + 2))
            );
        } else if (op === 0x0205) {
          const v = data[6];
          put(r, c, data[7] ? BIFF_ERRORS[v] ?? '#ERR' : v ? 'TRUE' : 'FALSE');
        } else if (op === 0x0006) {
          const xf = data.readUInt16LE(4);
          if (data.readUInt16LE(12) !== 0xffff)
            number(r, c, xf, data.readDoubleLE(6));
          else if (data[6] === 0) pendingString = [r, c];
          else if (data[6] === 1) put(r, c, data[8] ? 'TRUE' : 'FALSE');
          else if (data[6] === 2) put(r, c, BIFF_ERRORS[data[8]] ?? '#ERR');
          else put(r, c, '');
        } else if (op === 0x0207 && pendingString) {
          put(pendingString[0], pendingString[1], xlString(data, 0));
          pendingString = null;
        } else if (op === 0x0201 || op === 0x00be) {
          // Blank cells: nothing to write.
        }
      }
      return Array.from(rows, (row) => Array.from(row ?? [], (v) => v ?? ''));
    },
  };
}

export function readXlsxSheet(path, sheet = 0) {
  return openWorkbook(path).read(sheet);
}

export function toCsv(rows) {
  const esc = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  return rows
    .map((r) => {
      const cells = Array.from({ length: width }, (_, i) => r[i] ?? '');
      // Trim empty cells at the end of each row, keep at least one.
      while (cells.length > 1 && cells[cells.length - 1] === '') cells.pop();
      return cells.map(esc).join(',');
    })
    .join('\n');
}

/* ---------------- CLI ---------------- */

const isMain =
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith('xlsx-csv.mjs');
if (isMain) {
  const args = process.argv.slice(2);
  const flags = {};
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--list') flags.list = true;
    else if (args[i].startsWith('--')) flags[args[i].slice(2)] = args[++i];
    else positional.push(args[i]);
  }
  if (!positional[0]) {
    process.stderr.write(
      'usage: yarn xlsx:csv <file.xlsx|file.xls> [--sheet <name|index>] [--out <file.csv>] [--list]\n'
    );
    process.exit(1);
  }
  const wb = openWorkbook(positional[0]);
  if (flags.list) {
    wb.sheets.forEach((s, i) => console.log(`${i}\t${s}`));
  } else {
    const csv = toCsv(wb.read(flags.sheet ?? 0));
    if (flags.out) fs.writeFileSync(flags.out, `${csv}\n`, { mode: 0o600 });
    else process.stdout.write(`${csv}\n`);
  }
}
