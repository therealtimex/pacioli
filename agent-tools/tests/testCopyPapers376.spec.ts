/**
 * Issue 376: what leaves a copy says so. Every page of every PDF has the
 * copy's line at its top, clear of what is under it, and the file's name
 * begins with which copy it is. In the books nothing of this is there.
 *
 * Synthetic names only (rule 9).
 */
import fontkit from '@pdf-lib/fontkit';
import fs from 'fs';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { LANGUAGES } from '../../ui/src/locales';
import { makeTheBooks, markCompanyCopy } from '../companyCopy';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  COPY_WORDS,
  copyFileName,
  PrintedCopy,
  printedCopy,
} from '../print/copyStamp';
import { savePdf } from '../print/pdfEngine';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
interface Word {
  text: string;
  x: number;
  y: number;
  width: number;
}
/** Each page's words where they stand, as pdf.js reads them. */
async function pagesOf(bytes: Uint8Array) {
  // ESM only: a real import(), not the require() ts-node would make of it.
  const pdfjs = (await (
    new Function('s', 'return import(s)') as (s: string) => Promise<Any>
  )('pdfjs-dist/legacy/build/pdf.mjs')) as Any;
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    isEvalSupported: false,
    useSystemFonts: false,
  });
  const doc = await task.promise;
  const out: { width: number; height: number; words: Word[] }[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    out.push({
      width: page.view[2],
      height: page.view[3],
      words: items
        .filter((i: Any) => i.str?.trim())
        .map((i: Any) => ({
          text: i.str.normalize('NFC'),
          x: i.transform[4],
          y: i.transform[5],
          width: i.width,
        })),
    });
  }
  await task.destroy();
  return out;
}
const plain = (words: Word[]) =>
  words
    .map((w) => w.text)
    .join(' ')
    .replace(/\s+/g, ' ');
const COPY: PrintedCopy = { id: '7bd2', name: 'Test copy', language: 'en' };

/** Pages of these sizes with a line at the top margin of each. */
async function made(
  sizes: [number, number][],
  copy: PrintedCopy | null,
  language?: 'en' | 'vi' | 'pl',
  top = 42
) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont('Helvetica');
  for (const size of sizes)
    pdf
      .addPage(size)
      .drawText('FIRST LINE', { x: 36, y: size[1] - top, size: 10, font });
  return pagesOf(await savePdf(pdf, copy, language));
}
const A4: [number, number] = [595.28, 841.89];
const WIDE: [number, number] = [841.89, 595.28];
const LETTER: [number, number] = [612, 792];
const RECEIPT: [number, number] = [226.77, 300];

test('376: the line is on every page, inside it, and over nothing', async (t) => {
  for (const [name, wide] of [
    ['a short name', 'Test copy'],
    ['the longest name', 'W'.repeat(60)],
  ])
    for (const lang of ['en', 'vi', 'pl'] as const) {
      const pages = await made(
        [A4, WIDE, LETTER, A4],
        { ...COPY, name: wide },
        lang,
        46
      );
      const words = COPY_WORDS[lang];
      for (const [i, p] of pages.entries()) {
        const at = `${name}, ${lang}, page ${i + 1}`;
        const line = p.words.filter((w) => w.y > p.height - 42);
        const said = plain(line);
        t.ok(
          said.startsWith(`${words.copy} 7bd2 · `) &&
            said.endsWith(` · ${words.not}`),
          `${at}: ${said.slice(0, 40)}`
        );
        t.ok(
          line.every((w) => w.x >= 30 && w.x + w.width <= p.width - 30),
          `${at}: inside the page`
        );
        const under = p.words.find((w) => w.text === 'FIRST LINE')!;
        t.ok(
          Math.min(...line.map((w) => w.y)) - under.y > 12,
          `${at}: clear of what is under it`
        );
        t.deepEqual(
          [p.width, p.height].map(Math.round),
          [A4, WIDE, LETTER, A4][i].map(Math.round),
          `${at}: the paper is as before`
        );
      }
    }
  t.end();
});

test('376: a till receipt gets longer for it', async (t) => {
  const [before] = await made([RECEIPT], null, 'en', 12);
  const [p] = await made(
    [RECEIPT],
    { ...COPY, name: 'W'.repeat(60) },
    'en',
    12
  );
  t.equal(plain(before.words), 'FIRST LINE', 'the books: nothing added');
  t.ok(p.height > before.height, 'longer');
  const under = p.words.find((w) => w.text === 'FIRST LINE')!;
  t.equal(under.y, before.words[0].y, 'what was there stays where it was');
  const line = p.words.filter((w) => w !== under);
  t.match(plain(line), /^COPY 7bd2 Not your books W+…$/, plain(line));
  t.ok(
    line.every(
      (w) => w.y > under.y + 10 && w.x >= 8 && w.x + w.width <= p.width - 8
    ),
    'above it, inside the paper'
  );
  t.end();
});

test('376: names that a font can’t write, and files nobody has decided on', async (t) => {
  const said = async (copy: PrintedCopy, lang?: 'vi') =>
    plain((await made([A4], copy, lang))[0].words).replace(' FIRST LINE', '');
  const line = async (copy: PrintedCopy, lang?: 'vi') =>
    (await said(copy, lang)).replace('FIRST LINE ', '');
  t.equal(
    await line({ ...COPY, name: '試算' }),
    'COPY 7bd2 · Not your books',
    'left out, and the paper isn’t refused'
  );
  t.equal(
    await line({ ...COPY, undecided: 'copyInBooksPlace' }),
    'COPY 7bd2 · Test copy · Not your books',
    'a marked one is a copy, wherever it is'
  );
  const none = { id: null, name: null, language: 'en' as const };
  t.equal(
    await line({ ...none, undecided: 'booksInCopyPlace' }),
    COPY_WORDS.en.open
  );
  t.equal(
    await line({ ...none, undecided: 'placeUnreadable' }),
    COPY_WORDS.en.unsure
  );
  t.equal(
    await line({ ...none, undecided: 'markUnreadable', language: 'vi' }),
    COPY_WORDS.vi.unsure,
    'without a language of its own, the company’s'
  );
  t.equal(copyFileName(COPY, 'x.pdf'), 'COPY-7bd2-x.pdf');
  t.equal(copyFileName(null, 'x.pdf'), 'x.pdf');
  t.equal(
    copyFileName({ ...none, undecided: 'booksInCopyPlace' }, 'x.pdf'),
    'x.pdf',
    'no id: the name stays'
  );
  t.end();
});

test('376: the papers and the pages say the same words', (t) => {
  for (const { code, messages } of LANGUAGES) {
    const m = messages as Any;
    t.deepEqual(
      COPY_WORDS[code as 'en'],
      {
        copy: m['copy.band.copy'].replace(' {id}', ''),
        not: m['copy.band.not'],
        open: m['copy.band.open'],
        unsure: m['copy.band.unsure'],
      },
      code
    );
  }
  t.end();
});

test('376: every PDF Pacioli makes goes through it', (t) => {
  const read = (d: string) =>
    fs
      .readdirSync(path.join(__dirname, '..', d))
      .filter((f) => f.endsWith('.ts'))
      .map((f) => ({
        f,
        text: fs.readFileSync(path.join(__dirname, '..', d, f), 'utf8'),
      }));
  const makers = read('print').filter((x) =>
    x.text.includes('PDFDocument.create()')
  );
  t.ok(makers.length >= 6, `${makers.length} files make PDFs`);
  for (const { f, text } of makers)
    t.ok(
      text.includes('savePdf(pdf, options.copy') &&
        !/pdf\.save\(/.test(
          text.replace(/return pdf\.save\(\{ useObjectStreams: false \}\);/, '')
        ),
      `${f} says which copy, and saves no other way`
    );
  const calls = read('tools').flatMap(({ f, text }) =>
    [
      ...text.matchAll(/(?:await render\w+|engine\.render)\((\w+), ([^)]*)\)/g),
    ].map((m) => `${f}: ${m[2]}`)
  );
  t.deepEqual(
    [...new Set(calls.map((c) => c.split(': ')[1]))],
    ['made'],
    `${calls.length} papers, each made with printOptions`
  );
  t.ok(calls.length >= 7, 'and none of them missed here');
  t.end();
});

/* ------------------------------------------------ through the tools */

const saved = process.env.PACIOLI_APPROVER_TOKEN;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Any): Promise<Any> =>
  (await invokeAgentTool(fyo, tool, input)).result;
const run = (tool: string, input: Any) =>
  read(tool, {
    idempotencyKey: `papers-${++seq}-abcdefgh`,
    agentId: 'sample-agent',
    reason: 'synthetic',
    ...input,
  });
const PARTY = 'Công ty Cổ phần Khách Mẫu';
const ITEM = 'Dịch vụ tư vấn mẫu';
const by = {
  approverId: 'Sample Owner',
  approverKind: 'human' as const,
  reason: 'synthetic test',
};
let invoice = '';
const papers = () =>
  [
    ['print_document', { schemaName: 'SalesInvoice', name: invoice }],
    [
      'print_document',
      { schemaName: 'SalesInvoice', name: invoice, language: 'en' },
    ],
    [
      'print_party_statement',
      { party: PARTY, fromDate: '2026-01-01', toDate: '2026-12-31' },
    ],
    [
      'print_accounting_book',
      { book: 'VN-S03a-DNN', fromDate: '2026-01-01', toDate: '2026-12-31' },
    ],
    ['print_pack', { pack: 'brief', asOf: '2026-06-30' }],
  ] as [string, Any][];

test('376: papers of the books, of a copy, and of the books again', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'test-approver-token-copy-papers-00001';
  await run('create_party', { name: PARTY, role: 'Customer' });
  await (
    await fyo.doc.getDoc('Party', PARTY)
  ).setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
  });
  const items = Array.from({ length: 45 }, (_, i) => `${ITEM} ${i + 1}`);
  for (const name of items)
    await run('create_item', {
      name,
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('64227'),
      tax: null,
      rate: '1500000',
    });
  invoice = (
    await run('create_draft_sales_invoice', {
      party: PARTY,
      date: '2026-05-04',
      items: items.map((item) => ({
        item,
        quantity: 1,
        rate: '1500000',
        tax: 'VAT-10-OUT',
      })),
    })
  ).name;
  const all = async () => {
    const out = [];
    for (const [tool, input] of papers()) {
      const r = await read(tool, input);
      const pages = await pagesOf(Buffer.from(r.pdfBase64, 'base64'));
      out.push({
        tool,
        lang: input.language ?? 'vi',
        fileName: r.fileName as string,
        pages: pages.map((p) => plain(p.words)),
      });
    }
    return out;
  };
  const books = await all();
  t.ok(books[0].pages.length >= 2, `${books[0].pages.length} pages of invoice`);
  t.notOk(
    books.some((b) =>
      b.pages.some((p) => /BẢN SAO|COPY|Not your books/.test(p))
    ),
    'the books’ papers don’t mention it'
  );

  const { mark } = await markCompanyCopy(
    fyo,
    { name: 'Bản thử', documents: 'read' },
    by
  );
  const id = mark!.id.slice(0, 4);
  t.deepEqual(await printedCopy(fyo), {
    id,
    name: 'Bản thử',
    language: 'vi',
  });
  const copies = await all();
  for (const [i, c] of copies.entries()) {
    const words = COPY_WORDS[c.lang as 'vi'];
    const line = `${words.copy} ${id} · Bản thử · ${words.not}`;
    t.equal(c.pages.length, books[i].pages.length, `${c.tool}: as many pages`);
    t.ok(
      c.pages.every((p) => p.split(line).length === 2),
      `${c.tool}, ${c.lang}: once on each of ${c.pages.length}: ${line}`
    );
    t.equal(c.fileName, `COPY-${id}-${books[i].fileName}`, c.fileName);
  }

  await makeTheBooks(
    fyo,
    by,
    () => Promise.resolve({}),
    () => t.fail('it has no keys of its own')
  );
  t.deepEqual(await all(), books, 'the mark off: as they were');
  t.end();
});

test('cleanup', (t) => {
  if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = saved;
  t.end();
});
closeTestFyo(fyo, __filename);
