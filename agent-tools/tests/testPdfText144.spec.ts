/**
 * Pacioli tools r144 (lead, the bookkeeper's v0.4.8 check: a form's PDF
 * copied "Tiền Việt Nam" as nonsense, so searching it failed too): a PDF's
 * text copies and searches as it was drawn.
 *
 * - A Vietnamese statutory form (F01-DNN, the trial balance: well over 100
 *   distinct glyphs), with a company name holding the dot-below letters
 *   (ẹ, ị, ọ, ụ, ỵ), printed by print_statutory_form: pdf.js reads every
 *   string the renderer drew back, letter for letter.
 * - Its fonts' ToUnicode maps keep to the PDF format: `bfchar` blocks of at
 *   most 100 entries (ISO 32000-1 §9.10.3), none empty.
 * - `toUnicodeInBlocks` itself; every renderer saves through `savePdf` and
 *   embeds through `embedPdfFont`.
 * - #120 print sweep 1: a GST-registered Singapore company's Receipt (A4)
 *   copies its From block's "UEN: …" and then "GST Reg. No.: …", in en, vi
 *   and pl, with no "Tax ID".
 *
 * Synthetic names only (rule 9).
 */
import fs from 'fs';
import path from 'path';
import {
  decodePDFRawStream,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { exportFileName, renderForm } from '../print/formPdf';
import {
  getPdfEngine,
  TO_UNICODE_BLOCK,
  toUnicodeInBlocks,
} from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const APPROVER_TOKEN = 'test-approver-token-pdftext144-0123456';
let seq = 0;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `pdf144-${tool}-${++seq}`,
    agentId: 'pdf-text-agent',
    reason: 'PDF text test',
    ...input,
  });
/** One posted journal entry, through a batch approval. */
async function post(date: string, ref: string, lines: Any[]) {
  const je = await write('create_draft_journal_entry', {
    date,
    referenceNumber: ref,
    userRemark: `synthetic ${ref}`,
    lines,
  });
  const req = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: je.name }],
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt));
}

const COMPANY = 'Công ty TNHH Mẹ Thịnh Vọng Phụ Kỵ Mẫu';

/** The PDF's text as pdf.js reads it: joined with and without spaces, NFC. */
async function pdfText(bytes: Buffer): Promise<string> {
  // ESM only: a real import(), not the require() ts-node would make of it.
  const pdfjs = (await (
    new Function('s', 'return import(s)') as (s: string) => Promise<unknown>
  )('pdfjs-dist/legacy/build/pdf.mjs')) as {
    getDocument: (o: Record<string, unknown>) => {
      promise: Promise<{
        numPages: number;
        getPage: (n: number) => Promise<{
          getTextContent: () => Promise<{ items: { str?: string }[] }>;
        }>;
      }>;
      destroy: () => Promise<void>;
    };
  };
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
  });
  const doc = await task.promise;
  const words: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const content = await (await doc.getPage(n)).getTextContent();
    words.push(...content.items.map((i) => i.str ?? ''));
  }
  await task.destroy();
  return `${norm(words.join(' '))}\n${norm(words.join(''))}`;
}
const norm = (x: string) => x.normalize('NFC').replace(/\s+/g, ' ').trim();

/** Each font's ToUnicode map: the sizes of its bfchar blocks, empty entries. */
async function toUnicodeMaps(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const maps: { blocks: number[]; empty: number }[] = [];
  for (const [, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict)) continue;
    const ref = obj.get(PDFName.of('ToUnicode'));
    if (!(ref instanceof PDFRef)) continue;
    const stream = pdf.context.lookup(ref) as PDFRawStream;
    const text = Buffer.from(decodePDFRawStream(stream).decode()).toString(
      'latin1'
    );
    maps.push({
      blocks: [...text.matchAll(/(\d+) beginbfchar/g)].map((m) => Number(m[1])),
      empty: (text.match(/<>/g) ?? []).length,
    });
  }
  return maps;
}

test('setup: a TT133 company whose name has the dot-below letters; a year of entries', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  // Accounts with Vietnamese names, so F01-DNN draws over 100 characters.
  await post('2026-01-05', 'VON', [
    { account: '1111', debit: '900000000' },
    { account: '4111', credit: '900000000' },
  ]);
  await post('2026-03-01', 'BH', [
    { account: '131', debit: '110000000' },
    { account: '5111', credit: '100000000' },
    { account: '33311', credit: '10000000' },
  ]);
  await post('2026-04-01', 'CP', [
    { account: '64227', debit: '20000000' },
    { account: '1331', debit: '2000000' },
    { account: '1111', credit: '22000000' },
  ]);
  await post('2026-05-01', 'TS', [
    { account: '2111', debit: '150000000' },
    { account: '1111', credit: '150000000' },
  ]);
  await post('2026-06-01', 'HH', [
    { account: '1561', debit: '40000000' },
    { account: '331', credit: '40000000' },
  ]);
  await post('2026-08-01', 'KH', [
    { account: '154', debit: '12000000' },
    { account: '2141', credit: '12000000' },
  ]);
  await post('2026-09-01', 'NK', [
    { account: '1561', debit: '8000000' },
    { account: '33312', credit: '800000' },
    { account: '1111', credit: '7200000' },
  ]);
  await post('2026-07-01', 'LG', [
    { account: '64227', debit: '15000000' },
    { account: '3341', credit: '15000000' },
  ]);
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  await s.setAndSync({ companyName: COMPANY } as never);
  t.equal(
    await fyo.getValue('AccountingSettings', 'companyName'),
    COMPANY,
    'named'
  );
});

test('a Vietnamese form’s PDF copies as drawn: every string, letter for letter (F01-DNN)', async (t) => {
  const pdf = await read('print_statutory_form', {
    form: 'VN-F01-DNN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const bytes = Buffer.from(pdf.pdfBase64, 'base64');
  const text = await pdfText(bytes);
  const drawn = (await renderForm(pdf.model)).texts.map(norm).filter((x) => x);
  const glyphs = new Set([...drawn.join('')].filter((c) => c.trim())).size;
  t.ok(glyphs > TO_UNICODE_BLOCK, `over 100 distinct characters (${glyphs})`);
  const missing = drawn.filter(
    (x) => !text.includes(x) && !text.includes(x.replace(/ /g, ''))
  );
  t.deepEqual(missing, [], 'every string drawn is in the text pdf.js reads');
  for (const words of [COMPANY, 'Đơn vị tính', 'Tiền mặt'])
    t.ok(text.includes(words), `"${words}" is found`);
  t.notOk(
    /[0-9]̀-ͯ|e8|ઈ/.test(text.split('\n')[0].slice(0, 80)),
    'no stray glyph numbers'
  );
});

test('its fonts’ ToUnicode maps: bfchar blocks of at most 100 entries, none empty', async (t) => {
  const pdf = await read('print_statutory_form', {
    form: 'VN-F01-DNN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const maps = await toUnicodeMaps(Buffer.from(pdf.pdfBase64, 'base64'));
  t.ok(maps.length >= 1, `${maps.length} font map(s)`);
  for (const m of maps) {
    t.ok(
      m.blocks.length > 0 && m.blocks.every((n) => n <= TO_UNICODE_BLOCK),
      `blocks ${m.blocks.join(', ')}: each at most 100`
    );
    t.equal(m.empty, 0, 'no empty entry');
  }
  t.ok(
    maps.some((m) => m.blocks.length > 1),
    'one map needs more than one block'
  );
});

test('one file name for a form’s or a book’s PDF and its CSV: the id and its dates joined by "_" (item 4)', async (t) => {
  const period = await read('print_statutory_form', {
    form: 'VN-F01-DNN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(
    period.fileName,
    'VN-F01-DNN_2026-01-01_2026-12-31.pdf',
    'a period form: as the page’s CSV, with .pdf'
  );
  const position = await read('print_statutory_form', {
    form: 'VN-B01a-DNN',
    asOf: '2026-12-31',
  });
  t.equal(position.fileName, 'VN-B01a-DNN_2026-12-31.pdf', 'an as-of form');
  const book = await read('print_accounting_book', {
    book: 'VN-S03a-DNN',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(
    book.fileName,
    'VN-S03a-DNN_2026-01-01_2026-12-31.pdf',
    'a book: the same rule'
  );
  t.deepEqual(
    [
      exportFileName('VN-F01-DNN', ['2026-01-01', '2026-12-31'], 'csv'),
      exportFileName('x/../y z', [null, '2026-12-31'], 'pdf'),
    ],
    ['VN-F01-DNN_2026-01-01_2026-12-31.csv', 'x-..-y-z_2026-12-31.pdf'],
    'the rule, with the parts kept to safe characters'
  );
});

test('toUnicodeInBlocks: 250 entries and an empty one → 100, 100, 50; a short map unchanged but its empty entry', (t) => {
  const rows = Array.from(
    { length: 250 },
    (_, i) =>
      `<${(i + 1).toString(16).padStart(4, '0')}> <${(0x41 + (i % 26))
        .toString(16)
        .padStart(4, '0')}>`
  );
  const cmap = (r: string[]) =>
    `begincmap\n${r.length} beginbfchar\n${r.join('\n')}\nendbfchar\nendcmap`;
  const out = toUnicodeInBlocks(cmap([...rows, '<00ff> <>']));
  t.deepEqual(
    [...out.matchAll(/(\d+) beginbfchar/g)].map((m) => Number(m[1])),
    [100, 100, 50],
    'three blocks'
  );
  t.notOk(out.includes('<>'), 'the empty entry left out');
  t.deepEqual(
    out.match(/<[0-9a-f]{4}> <[0-9a-f]{4}>/g),
    rows,
    'every entry kept, in order'
  );
  const short = cmap(rows.slice(0, 3));
  t.equal(toUnicodeInBlocks(short), short, 'three entries: unchanged');
  t.end();
});

test('every renderer embeds through embedPdfFont and saves through savePdf', (t) => {
  const dir = path.join(__dirname, '..', 'print');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const src = fs.readFileSync(path.join(dir, file), 'utf8');
    if (!/\bembedFont\(|\.save\(/.test(src)) continue;
    const own = file === 'pdfEngine.ts';
    const outside = own
      ? src.slice(0, src.indexOf('export function embedPdfFont')) +
        src.slice(src.indexOf('export type FontkitFont'))
      : src;
    t.notOk(
      /\bpdf\.embedFont\(|\bpdf\.save\(/.test(outside),
      `${file}: no direct embedFont or save`
    );
  }
  t.end();
});

/* #120 print sweep 1: a registered Singapore company's Receipt         */

const sgFyo = getTestFyo();
/** Made-up numbers in the UEN's and the GST registration number's shapes. */
const SG_UEN = '202611111A';
const SG_GST = 'M92222222B';

test('#120 print sweep 1: a registered Singapore company’s Receipt copies "UEN: …" then "GST Reg. No.: …" from its From block, in en, vi and pl; no "Tax ID"', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(sgFyo, {
      country: 'Singapore',
      companyName: 'Sample Receipts Pte. Ltd. (synthetic)',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    }),
    sgFyo
  );
  await (
    await sgFyo.doc.getDoc(ModelNameEnum.AccountingSettings)
  ).setAndSync({ taxId: SG_UEN, gstRegistrationNumber: SG_GST } as never);
  await sgFyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Sample Payer Pte. Ltd. (synthetic)',
      role: 'Customer',
    })
    .sync();
  const leaf = async (accountType: string) =>
    (
      (await sgFyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType, isGroup: false },
        orderBy: 'name',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  const receipt = sgFyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Sample Payer Pte. Ltd. (synthetic)',
    paymentType: 'Receive',
    date: parseCalendarDate('2026-09-25'),
    account: await leaf('Receivable'),
    paymentAccount: await leaf('Cash'),
    amount: sgFyo.pesa(150),
    paymentMethod: 'Cash',
  } as never);
  await receipt.sync();
  await receipt.submit();
  for (const language of ['en', 'vi', 'pl'] as const) {
    const model = await printModel(
      sgFyo,
      'Payment',
      receipt.name!,
      'name',
      language
    );
    const out = await getPdfEngine().render(model, { fontDirs: [] });
    const text = (await pdfText(Buffer.from(out.bytes))).split('\n')[0];
    const uen = text.indexOf(`UEN: ${SG_UEN}`);
    const gst = text.indexOf(`GST Reg. No.: ${SG_GST}`);
    t.ok(
      uen >= 0 && gst > uen,
      `${language}: the PDF’s text has "UEN: ${SG_UEN}" then "GST Reg. No.: ${SG_GST}"`
    );
    // Sweep 2 (print sweep 1's S4-5): vi labels a tax id "MST" and pl
    // "NIP" (pdfEngine's labels), so those are checked too.
    t.notOk(
      /Tax ID|Mã số thuế|Numer podatkowy|\bMST\b|\bNIP\b/.test(text),
      `${language}: no "Tax ID" (nor its vi or pl words, MST and NIP)`
    );
  }
  await sgFyo.close();
  t.end();
});

// Sweep 12-19 (sg sweep 2 (3)): the approver token the setup set goes,
// so a spec after this one in the same process doesn't inherit it.
test('cleanup: the approver token taken back', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.equal(
    process.env.PACIOLI_APPROVER_TOKEN,
    undefined,
    'no approver token left'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
