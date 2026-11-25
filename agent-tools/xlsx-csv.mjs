#!/usr/bin/env node
/**
 * yarn xlsx:csv — one sheet of an .xlsx workbook as CSV, for the import
 * tools (import_journal, import_opening_balances, …), which take CSV text.
 *
 *   yarn xlsx:csv <file.xlsx> [--sheet <name|index>] [--out <file.csv>] [--list]
 *
 * - Cached cell values are written (formulas are not evaluated).
 * - Cells with a date number format are written as YYYY-MM-DD (or
 *   YYYY-MM-DD hh:mm:ss when they carry a time).
 * - Numbers are written in JavaScript's shortest round-trip form, so a
 *   spreadsheet value such as 31415.300000000003 is kept exactly.
 * - No dependencies: a small ZIP reader (node:zlib) and XML scanning.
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

function colIndex(ref) {
  const letters = /^([A-Z]+)/.exec(ref)[1];
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function openWorkbook(path) {
  const zip = readZip(fs.readFileSync(path));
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
        /<row\b([^>]*)>([\s\S]*?)<\/row>|<row\b([^>]*)\/>/g
      )) {
        const r = Number(attr(rm[0], 'r')) - 1;
        const cells = [];
        for (const cm of (rm[2] ?? '').matchAll(
          /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
        )) {
          const head = `<c${cm[1]}>`;
          const ref = attr(head, 'r');
          const type = attr(head, 't') ?? 'n';
          const style = Number(attr(head, 's') ?? 0);
          const body = cm[2] ?? '';
          const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
          let value = '';
          if (type === 's')
            value = v !== undefined ? shared[Number(v)] ?? '' : '';
          else if (type === 'inlineStr')
            value = textOf(/<is>([\s\S]*?)<\/is>/.exec(body)?.[1] ?? '');
          else if (type === 'str' || type === 'e')
            value = v !== undefined ? unescapeXml(v) : '';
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
      'usage: yarn xlsx:csv <file.xlsx> [--sheet <name|index>] [--out <file.csv>] [--list]\n'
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
