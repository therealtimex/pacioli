/**
 * issue 120 SG7: Singapore's GST F5 return page (pages/GstF5Return.vue,
 * components/GstF5Sheet.vue), on the view `GET /api/view/gst-f5`, the
 * server mocked, on synthetic returns only (ui/gallery/sample/gstF5.ts;
 * shared rule 9). Product/UX's sketch (PRODUCTUX-sg7-sketch) and the lead's
 * decisions:
 * - the period: the financial year's quarters, labelled by their dates
 *   (never "Q1"), its months and other dates; by default the last quarter
 *   that has ended; in the address; one read on opening, one per change;
 * - the state line, the first that applies: no GST registration number (no
 *   boxes, no tie, no Print or CSV, a link to the field in Settings), a
 *   period before 2024 (the refusal), a period not ended, uncoded lines;
 * - the 21 boxes in IRAS's order, the books' exact amount under the
 *   whole-dollar ones, Box 8's direction in words, the boxes not from the
 *   books muted;
 * - the tie, the uncoded lines (draft and posted, each with its way out),
 *   the other issues in the page's words;
 * - Print and the CSV; Reports for a Singapore company only; a viewer.
 * SG7b, Product/UX's as-built notes: Boxes 18 to 21 each their own label
 * (S3-1); Box 4 its figure only (S3-2); a period not ended and uncoded
 * lines both said (S4-1); a viewer's draft says the fact (S4-2); Print
 * lists the uncoded lines (S4-3) and keeps the tie together (S4-4); the
 * CSV's Box 8 says its direction (S4-5).
 * Issue 120 SG9a part 2 (Product/UX on the F5 page ask and the InvoiceNow
 * note): Box 9 in whole dollars, the books' cents under it; Box 17 "Yes ·
 * {value}" or "No", printed and in the CSV (its answer in the label); the
 * notes' and the tie's words; the customer-accounting issues' words, never
 * the fallback; the issues counted at the top, the button focusing "To look
 * at"; the InvoiceNow note above the muted note, only with a GST number.
 * Issue 120 SG9b: Box 14 as Box 17 when the view fills it (a company with
 * a TXRC-TS template): "Yes · {value}" with the books line, or "No"; not
 * from the books otherwise; in the CSV its answer in the label and its
 * value in the figure cell; the muted note without Box 14 when it is
 * filled; the words in en, vi, pl. The tie (Product/UX on SG9b): its
 * header names TXCA and TXRC-TS only where the company has the template
 * (S4-1 A), each code its own unbreakable span joined by ", " and the
 * account unbreakable, so at 390 px it wraps only after a comma (S3-1);
 * the intro adds a sentence naming the codes the company has, or none.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import type { GstF5Return } from '../src/lib/gstF5';
import {
  GST_F5_BOX_LABELS,
  GST_F5_CLAIMABLE,
  GST_F5_FROM_BOOKS,
  GST_F5_ISSUES,
  GST_F5_MANY,
  GST_F5_NIL,
  GST_F5_OPEN,
  GST_F5_PREVIEW,
  GST_F5_QUARTER,
  GST_F5_REFUSAL_2024,
  GST_F5_SG9A,
  GST_F5_SG9B,
  GST_F5_UNREGISTERED,
} from '../gallery/sample/gstF5';
import { amt, dateRange, day } from '../src/lib/format';
import { formatAmount } from '../src/lib/money';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/GstF5Return.vue');
const SHEET = path.join(src, 'components/GstF5Sheet.vue');
const TOOL = path.resolve(__dirname, '../../agent-tools/tools/sgGstF5.ts');
const OWNER_TOKEN = 'synthetic-owner-key';
/** A 31 January year end: the quarters run February to April, and so on. */
const FY_START = '2026-02-01';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
function signedIn(
  role: 'owner' | 'viewer',
  lang: Lang = 'en',
  country = 'Singapore',
  fiscalYearStart = FY_START
) {
  const s = ses();
  if (role === 'owner')
    s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else
    s.signIn(
      'synthetic-viewer-key',
      'Sample Viewer',
      'viewer',
      null,
      'APC-0001'
    );
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-sg',
      name: 'Sample SG (sample)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
    },
    companyView: {
      companyName: 'Sample SG',
      currency: 'SGD',
      currencyDecimals: 2,
      country,
      fiscalYearStart,
      fiscalYearEnd: '2027-01-31',
    },
  });
}
const asOwner = (lang: Lang = 'en', country = 'Singapore', fy = FY_START) =>
  signedIn('owner', lang, country, fy);

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
/** Its child elements' texts, one by one: block and flex items read apart. */
const parts = (n: TestNode | null | undefined) =>
  n
    ? n.children
        .filter((c) => c.kind === 'element')
        .map((c) => flat(c))
        .join(' ')
    : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
/** English words with their {placeholders} filled, as the page writes them. */
const fill = (s: string, p: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m));

/** The view, mocked: what each read asked for, and what it answers. */
let reads: { name: string; query: Record<string, unknown> }[] = [];
let filingReads = 0;
/** issue 235 round 4: the saved frequency the page reads; none by default. */
let filing: () => unknown = () => ({
  choice: 'gstPeriod',
  stretches: [],
  savedOn: null,
  actionId: null,
  fyEndMonth: null,
  today: '2026-12-02',
});
/** The files the page saved (its CSV), as it gave them. */
let saved: { text: string; fileName: string }[] = [];
function mocks(answer: (query: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      // issue 235 round 4: how often the tax is filed, read on opening
      // (its own list: the return's reads are pinned below).
      if (name === 'tax-filing') {
        filingReads++;
        return { taxFiling: filing() };
      }
      reads.push({ name, query });
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
    'lib/download': {
      ...download,
      downloadText: (text: string, fileName: string) =>
        void saved.push({ text, fileName }),
    },
    // Issue 120: the real focusAfter, on every mount. The harness keeps one
    // stand-in object per mocked module for the whole process, and an
    // import made while a page is mounted gets it (sfc.ts installPageMocks).
    // testDonors leaves its focusAfter there (it looks the target up among
    // the mounted nodes and never calls the element's focus), so a sheet
    // first compiled after it bound that one, and "scrolled to and focused"
    // failed whenever testDonors ran earlier in the same shard. Passing the
    // real module refills the object each mount.
    'lib/focusHeading': { ...focusHeading },
  };
}
const refusal = () =>
  new ApiError(
    GST_F5_REFUSAL_2024.status,
    GST_F5_REFUSAL_2024.code,
    GST_F5_REFUSAL_2024.message,
    GST_F5_REFUSAL_2024.details
  );
/** The asked period's return (the sample's figures), or the 2024 refusal. */
const answerWith =
  (ret: GstF5Return = GST_F5_QUARTER) =>
  (q: Record<string, unknown>) =>
    String(q.fromDate) < '2024-01-01'
      ? refusal()
      : {
          gstF5Return: {
            ...ret,
            period: {
              fromDate: String(q.fromDate),
              toDate: String(q.toDate),
              ended: ret.period.ended,
            },
          },
        };

async function sheet(ret: GstF5Return = GST_F5_QUARTER, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(SHEET, { props: { ret }, mocks: mocks(() => ({})) });
}
const rows = (root: TestNode) =>
  allNodes(root).filter(
    (n) => n.tag === 'tr' && n.props['data-box'] !== undefined
  );
const row = (root: TestNode, box: number) =>
  rows(root).find((n) => n.props['data-box'] === box);
const cell = (root: TestNode, box: number, test: string) =>
  flat(allNodes(row(root, box)!).find((n) => n.props['data-test'] === test));
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  await settle(4);
}
const optionsOf = (root: TestNode, id: string) => {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  return sel
    ? allNodes(sel)
        .filter((n) => n.tag === 'option')
        .map((n) => ({ value: String(n.props.value), text: flat(n) }))
    : [];
};

test('issue 120 SG7 1: the periods: the financial year’s quarters by its start, its months, the last quarter ended by default', async (t) => {
  const g = await import('../src/lib/gstF5');
  t.deepEqual(
    [
      g.fiscalStartOf('2026-02-01'),
      g.fiscalStartOf(undefined),
      g.fiscalStartOf('x'),
    ],
    ['02-01', '01-01', '01-01'],
    'the year’s first day from the company view, else 1 January'
  );
  t.deepEqual(
    [
      g.financialYearOf('2026-12-12', '02-01'),
      g.financialYearOf('2026-01-31', '02-01'),
      g.financialYearOf('2026-12-12', '01-01'),
    ],
    [
      { from: '2026-02-01', to: '2027-01-31' },
      { from: '2025-02-01', to: '2026-01-31' },
      { from: '2026-01-01', to: '2026-12-31' },
    ],
    'the financial year a day is in'
  );
  t.deepEqual(
    g.fiscalQuarters({ from: '2026-02-01', to: '2027-01-31' }),
    [
      { from: '2026-02-01', to: '2026-04-30' },
      { from: '2026-05-01', to: '2026-07-31' },
      { from: '2026-08-01', to: '2026-10-31' },
      { from: '2026-11-01', to: '2027-01-31' },
    ],
    'a 31 January year end: February to April first (the sketch’s “1 Feb 2026 – 30 Apr 2026”)'
  );
  t.deepEqual(
    g
      .fiscalQuarters(g.financialYearOf('2026-05-01', '04-01'))
      .map((q) => `${q.from}..${q.to}`),
    [
      '2026-04-01..2026-06-30',
      '2026-07-01..2026-09-30',
      '2026-10-01..2026-12-31',
      '2027-01-01..2027-03-31',
    ],
    'a 31 March year end: April to June first'
  );
  t.deepEqual(
    g.fiscalQuarters(g.financialYearOf('2026-05-01', '01-01')).map((q) => q.to),
    ['2026-03-31', '2026-06-30', '2026-09-30', '2026-12-31'],
    'a calendar year: the calendar quarters'
  );
  const months = g.fiscalMonths({ from: '2026-02-01', to: '2027-01-31' });
  t.deepEqual(
    [months.length, months[0], months[1], months[11]],
    [
      12,
      { from: '2026-02-01', to: '2026-02-28' },
      { from: '2026-03-01', to: '2026-03-31' },
      { from: '2027-01-01', to: '2027-01-31' },
    ],
    'its twelve months, each the whole calendar month'
  );
  t.deepEqual(
    [
      g.lastEndedQuarter('2026-12-12', '02-01'),
      g.lastEndedQuarter('2026-10-31', '02-01'),
      g.lastEndedQuarter('2026-11-01', '02-01'),
      g.lastEndedQuarter('2026-02-10', '02-01'),
      g.lastEndedQuarter('2026-12-12', '01-01'),
    ],
    [
      { from: '2026-08-01', to: '2026-10-31' },
      { from: '2026-05-01', to: '2026-07-31' },
      { from: '2026-08-01', to: '2026-10-31' },
      { from: '2025-11-01', to: '2026-01-31' },
      { from: '2026-07-01', to: '2026-09-30' },
    ],
    'the last quarter that has ended: not the one in progress, nor one ending today; across the year start too'
  );
  t.deepEqual(
    g
      .financialYears('2026-12-12', '02-01', {
        from: '2026-08-01',
        to: '2026-10-31',
      })
      .map((y) => y.from),
    ['2026-02-01', '2025-02-01', '2024-02-01', '2023-02-01'],
    'the years offered, the latest first, back to the one 1 January 2024 is in'
  );
  t.deepEqual(
    g
      .financialYears('2026-12-12', '02-01', {
        from: '2021-03-01',
        to: '2021-03-31',
      })
      .map((y) => y.from)
      .slice(-1),
    ['2021-02-01'],
    'and back to an earlier period the address asks for'
  );
  t.deepEqual(
    [
      g.gstF5PeriodOf({ from: '2026-02-01', to: '2026-04-30' }),
      g.gstF5PeriodOf({ from: '2026-04-30', to: '2026-02-01' }),
      g.gstF5PeriodOf({ from: '2026-02-30', to: '2026-04-30' }),
      g.gstF5PeriodOf({ from: ['2026-02-01'], to: '2026-04-30' }),
      g.gstF5PeriodOf({}),
    ],
    [{ from: '2026-02-01', to: '2026-04-30' }, null, null, null, null],
    'the address’s period, or none (backwards, not a date, repeated)'
  );
  t.deepEqual(
    [
      g.addMonths('2026-01-31', 1),
      g.addMonths('2024-01-31', 1),
      g.addMonths('2026-11-15', 3),
    ],
    ['2026-02-28', '2024-02-29', '2027-02-15'],
    'months added, the day kept or the month’s last'
  );
  t.deepEqual(
    [
      g.gstF5RefusalKey(refusal()),
      g.gstF5RefusalKey(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
          reason: 'GST_F5_NOT_SINGAPORE',
        })
      ),
      g.gstF5RefusalKey(new ApiError(500, 'INTERNAL', 'x', null)),
    ],
    ['gstF5.refused.before2024', 'gstF5.refused.notSingapore', null],
    'the view’s refusals, by details.reason, in words; another error is an error'
  );
  t.end();
});

/** RFC 4180, enough for these: quoted cells, "" inside, CRLF rows. */
const parseCsv = (csv: string) =>
  csv
    .trimEnd()
    .split('\r\n')
    .map((line) => {
      const cells: string[] = [];
      let c = '';
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted && ch === '"' && line[i + 1] === '"') {
          c += '"';
          i++;
        } else if (ch === '"') quoted = !quoted;
        else if (ch === ',' && !quoted) {
          cells.push(c);
          c = '';
        } else c += ch;
      }
      return [...cells, c];
    });

test('issue 120 SG7 2: the CSV: the incomplete-lines sentence first, then box, label, figure to enter and the books’ amount, plain', async (t) => {
  asOwner('en');
  const g = await import('../src/lib/gstF5');
  const s = ses();
  const csvWords = (r: GstF5Return) => ({
    incomplete: r.uncodedLines.length
      ? s.tn('gstF5.state.uncoded', r.uncodedLines.length)
      : null,
    box: s.t('gstF5.col.box'),
    label: s.t('gstF5.csv.label'),
    toEnter: s.t('gstF5.col.toEnter'),
    inBooks: s.t('gstF5.csv.inBooks'),
    notFromBooks: s.t('gstF5.notFromBooks'),
    labelOf: (b: Any) => g.boxLabel(b, s.session.lang, s.t),
    box8Direction: s.t(`gstF5.box8.${r.box8Direction}`),
    box17Answer: { yes: s.t('gstF5.box17.yes'), no: s.t('gstF5.box17.no') },
  });
  const q = parseCsv(g.gstF5Csv(GST_F5_QUARTER, csvWords(GST_F5_QUARTER)));
  t.deepEqual(
    q[0],
    [fill(en()['gstF5.state.uncoded.other'], { count: 2 })],
    'first: “2 lines have no GST code, so the boxes may be incomplete.”'
  );
  t.deepEqual(q[1], [''], 'then a blank line');
  t.deepEqual(
    q[2],
    ['Box', 'Label', 'To enter', 'Amount in the books'],
    'then the columns, as the table'
  );
  const body = q.slice(3);
  t.deepEqual(
    body.map((r) => r[0]),
    Array.from({ length: 21 }, (_, i) => String(i + 1)),
    'every box, 1 to 21, in IRAS’s order'
  );
  t.deepEqual(
    body.slice(0, 8).concat([body[12]]),
    [
      ['1', GST_F5_BOX_LABELS[1], '12345', '12345.67'],
      ['2', GST_F5_BOX_LABELS[2], '800', '800.00'],
      ['3', GST_F5_BOX_LABELS[3], '250', '250.40'],
      ['4', GST_F5_BOX_LABELS[4], '13395', ''],
      ['5', GST_F5_BOX_LABELS[5], '5002', '5002.30'],
      ['6', GST_F5_BOX_LABELS[6], '1111.11', '1111.11'],
      ['7', GST_F5_BOX_LABELS[7], '450.20', '450.20'],
      [
        '8',
        `${GST_F5_BOX_LABELS[8]} (${en()['gstF5.box8.payable']})`,
        '660.91',
        '660.91',
      ],
      ['13', GST_F5_BOX_LABELS[13], '13500', '13500.95'],
    ],
    'the view’s figures as given: whole dollars and the exact amount, cents for 6 to 8; Box 4 its figure only (S3-2); Box 8’s direction in its label (S4-5)'
  );
  t.deepEqual(
    body.find((r) => r[0] === '10'),
    ['10', GST_F5_BOX_LABELS[10], 'Not from the books', ''],
    'a box not from the books says so where the figure would be'
  );
  t.deepEqual(
    [body.find((r) => r[0] === '9'), body.find((r) => r[0] === '17')],
    [
      ['9', GST_F5_BOX_LABELS[9], '0', '0.00'],
      ['17', `${GST_F5_BOX_LABELS[17]} (No)`, '', ''],
    ],
    'issue 120 SG9a part 2: Box 9 from the books; Box 17 “No” in its label, no figure (S4-2)'
  );
  const claim = parseCsv(
    g.gstF5Csv(GST_F5_CLAIMABLE, csvWords(GST_F5_CLAIMABLE))
  );
  t.deepEqual(
    claim[0],
    ['Box', 'Label', 'To enter', 'Amount in the books'],
    'every line coded: no sentence, the columns first'
  );
  t.deepEqual(
    claim.find((r) => r[0] === '8')?.slice(2),
    ['-330.20', '-330.20'],
    'Box 8 claimable: the plain value, “-”, as the view gives it'
  );
  t.notOk(
    /−/.test(g.gstF5Csv(GST_F5_CLAIMABLE, csvWords(GST_F5_CLAIMABLE))),
    'never the screen’s true minus'
  );
  const quoted = {
    ...GST_F5_CLAIMABLE,
    boxes: GST_F5_CLAIMABLE.boxes.map((b) =>
      b.box === 3 ? { ...b, label: 'Exempt, "sample"' } : b
    ),
  };
  t.ok(
    g
      .gstF5Csv(quoted, csvWords(quoted))
      .includes('\r\n3,"Exempt, ""sample""",'),
    'a label with a comma or a quote is quoted'
  );
  asOwner('pl');
  const pl = parseCsv(g.gstF5Csv(GST_F5_QUARTER, csvWords(GST_F5_QUARTER)));
  t.deepEqual(
    [pl[0][0], pl[2], pl[3][1]],
    [
      fill(words('pl')['gstF5.state.uncoded.few'], { count: 2 }),
      ['Pole', 'Treść', 'Do wpisania', 'Kwota w księgach'],
      words('pl')['gstF5.box.1'],
    ],
    'pl: the sentence, the columns and the labels in the page’s words'
  );
  t.equal(
    g.gstF5FileName(GST_F5_QUARTER),
    'GST-F5-2026-02-01-2026-04-30.csv',
    'its file name, by the period’s dates'
  );
  t.end();
});

test('issue 120 SG7 3: the boxes: 21 rows in IRAS’s order, the books’ amount under the whole dollars, Box 8 in words, the rest muted', async (t) => {
  const s = await sheet();
  t.deepEqual(
    rows(s.root).map((n) => n.props['data-box']),
    Array.from({ length: 21 }, (_, i) => i + 1),
    'one table, every box 1 to 21 in its row'
  );
  t.deepEqual(
    rows(s.root).map((n) => [
      cell(s.root, Number(n.props['data-box']), 'box-number'),
      cell(s.root, Number(n.props['data-box']), 'box-label'),
    ]),
    Array.from({ length: 21 }, (_, i) => [
      String(i + 1),
      GST_F5_BOX_LABELS[i + 1],
    ]),
    'each with its number and IRAS’s label (en: the view’s)'
  );
  t.deepEqual(
    [1, 2, 3, 4, 5, 13].map((b) => [
      cell(s.root, b, 'figure'),
      cell(s.root, b, 'in-books'),
    ]),
    [
      ['12,345', 'from 12,345.67 in the books'],
      ['800', 'from 800.00 in the books'],
      ['250', 'from 250.40 in the books'],
      ['13,395', ''],
      ['5,002', 'from 5,002.30 in the books'],
      ['13,500', 'from 13,500.95 in the books'],
    ],
    'Boxes 1 to 5 and 13: the whole dollars to type, the books’ exact amount under it; Box 4 (the sum of 1 to 3) its figure only (S3-2)'
  );
  t.deepEqual(
    [6, 7, 8].map((b) => [
      cell(s.root, b, 'figure'),
      cell(s.root, b, 'in-books'),
    ]),
    [
      ['1,111.11', ''],
      ['450.20', ''],
      ['660.91', ''],
    ],
    'Boxes 6 to 8: to the cent, one line'
  );
  t.deepEqual(
    rows(s.root)
      .filter((n) =>
        allNodes(n).some((x) => x.props['data-test'] === 'box-caveat')
      )
      .map((n) => [n.props['data-box'], cell(s.root, 13, 'box-caveat')]),
    [[13, en()['gstF5.box13Caveat']]],
    'Box 13, where the view flags it: every income account; IRAS wants the main revenue, the accountant takes the rest out'
  );
  t.equal(
    cell(s.root, 8, 'box8-direction'),
    en()['gstF5.box8.payable'],
    'Box 8 says its direction: payable to IRAS'
  );
  const muted = rows(s.root).filter(
    (n) => n.props['data-from-books'] === 'false'
  );
  t.deepEqual(
    muted.map((n) => n.props['data-box']),
    [10, 11, 12, 14, 15, 16, 18, 19, 20, 21],
    'the boxes not from the books stay in their rows (issue 120 SG9a part 2: Boxes 9 and 17 from the books)'
  );
  t.ok(
    muted.every(
      (n) =>
        n.props.class === 'text-text-muted' &&
        cell(s.root, Number(n.props['data-box']), 'figure') ===
          en()['gstF5.notFromBooks'] &&
        cell(s.root, Number(n.props['data-box']), 'in-books') === ''
    ),
    'muted, “Not from the books” where the figure would be'
  );
  t.deepEqual(
    GST_F5_FROM_BOOKS.filter(
      (b) => row(s.root, b)!.props['data-from-books'] !== 'true'
    ),
    [],
    'the boxes from the books are not muted'
  );
  t.ok(
    s.before('gst-f5-not-from-books', 'box-number') &&
      s.byTest('gst-f5-not-from-books').length === 1,
    'one note above the table explains them, once'
  );
  const table = allNodes(s.one('gst-f5-boxes')!).find((n) => n.tag === 'table');
  t.ok(
    String(table?.props.class).split(' ').includes('tbl-cards'),
    '390: the table becomes one card per box (styles.css .tbl-cards, below 480 px): number and label above the figure, nothing sideways'
  );
  t.ok(
    /@media \(max-width: 479px\) \{\s*\.gst-f5-sheet \.gst-f5-boxes td\.gst-f5-figure \{\s*white-space: normal;/.test(
      fs.readFileSync(SHEET, 'utf8')
    ),
    'and the figure’s words wrap there instead of widening the card'
  );
  s.unmount();

  const claim = await sheet(GST_F5_CLAIMABLE);
  t.deepEqual(
    [cell(claim.root, 8, 'figure'), cell(claim.root, 8, 'box8-direction')],
    ['330.20', en()['gstF5.box8.claimable']],
    'claimable: the figure without its sign, “claimable from IRAS” in words'
  );
  t.notOk(
    /[−-]330/.test(flat(row(claim.root, 8))),
    'no minus anywhere on the row'
  );
  claim.unmount();
  const nil = await sheet(GST_F5_NIL);
  t.deepEqual(
    [cell(nil.root, 8, 'figure'), cell(nil.root, 8, 'box8-direction')],
    ['0.00', en()['gstF5.box8.nil']],
    'nil: nothing to pay or claim'
  );
  nil.unmount();

  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    const l = await sheet(GST_F5_CLAIMABLE, lang);
    t.deepEqual(
      [
        cell(l.root, 1, 'box-number'),
        cell(l.root, 1, 'box-label'),
        cell(l.root, 8, 'box8-direction'),
        cell(l.root, 10, 'figure'),
      ],
      [
        '1',
        w['gstF5.box.1'],
        w['gstF5.box8.claimable'],
        w['gstF5.notFromBooks'],
      ],
      `${lang}: the box number kept, the label in ${lang}, Box 8’s direction in words`
    );
    l.unmount();
  }
  t.end();
});

test('issue 120 SG7 4: the state line, the first that applies', async (t) => {
  // No GST registration number: one sentence, nothing under it.
  const none = await sheet(GST_F5_UNREGISTERED);
  t.ok(
    none
      .text('gst-f5-not-registered')
      .startsWith(en()['gstF5.state.notRegistered']),
    'no GST number: the sentence'
  );
  const link = none.one('gst-f5-settings');
  t.deepEqual(
    [link?.props.href, flat(link)],
    ['/settings?focus=gst-number', en()['gstF5.state.addNumber']],
    'its link goes straight to the GST number field in Settings (?focus=)'
  );
  t.deepEqual(
    [
      rows(none.root).length,
      none.one('gst-f5-boxes'),
      none.one('gst-f5-tie'),
      none.one('gst-f5-uncoded'),
      none.one('gst-f5-uncoded-warning'),
    ],
    [0, null, null, null, null],
    'no boxes, no tie, no uncoded lines, no other state line'
  );
  none.unmount();

  // A period not ended, with uncoded lines too: the period comes first,
  // the uncoded warning under it (Product/UX S4-1 on SG7).
  const open = await sheet(GST_F5_OPEN);
  t.equal(
    open.text('gst-f5-not-ended'),
    fill(en()['gstF5.state.notEnded'], { date: '2027-01-31' }),
    'not ended: an info line, with its last day'
  );
  t.equal(
    open.one('gst-f5-not-ended')?.props['data-tone'],
    'info',
    'an info line'
  );
  t.deepEqual(
    [
      open.before('gst-f5-not-ended', 'gst-f5-uncoded-warning'),
      open.text('gst-f5-uncoded-warning'),
      typeof open.one('gst-f5-to-uncoded')?.props.onClick,
    ],
    [
      true,
      `${fill(en()['gstF5.state.uncoded.other'], { count: 2 })} ${
        en()['gstF5.state.seeLines']
      }`,
      'function',
    ],
    'S4-1: and the uncoded warning, its jump to the lines, both said, the period first'
  );
  t.ok(
    open.before('gst-f5-uncoded-warning', 'gst-f5-boxes'),
    'both above the boxes'
  );
  t.equal(rows(open.root).length, 21, 'the boxes shown under it');
  t.ok(open.one('gst-f5-uncoded'), 'the uncoded lines are still listed');
  open.unmount();
  const openCoded = await sheet({ ...GST_F5_OPEN, uncodedLines: [] });
  t.deepEqual(
    [
      !!openCoded.one('gst-f5-not-ended'),
      openCoded.one('gst-f5-uncoded-warning'),
    ],
    [true, null],
    'not ended, every line coded: the period line alone'
  );
  openCoded.unmount();

  // Uncoded lines: a warning with the count, a jump to the list.
  const q = await sheet(GST_F5_QUARTER);
  const warning = q.one('gst-f5-uncoded-warning');
  t.deepEqual(
    [warning?.props['data-tone'], q.text('gst-f5-uncoded-warning')],
    [
      'warn',
      `${fill(en()['gstF5.state.uncoded.other'], { count: 2 })} ${
        en()['gstF5.state.seeLines']
      }`,
    ],
    'lines with no GST code: a warning with the count'
  );
  t.ok(
    q.before('gst-f5-uncoded-warning', 'gst-f5-boxes') &&
      rows(q.root).length === 21,
    'between the picker and the boxes, the boxes shown'
  );
  t.ok(
    /<h2 id="gst-f5-uncoded"/.test(fs.readFileSync(SHEET, 'utf8')) &&
      typeof q.one('gst-f5-to-uncoded')?.props.onClick === 'function',
    'its button jumps down to the list’s heading'
  );
  q.unmount();
  const one = await sheet({
    ...GST_F5_QUARTER,
    uncodedLines: GST_F5_QUARTER.uncodedLines.slice(0, 1),
  });
  t.ok(
    one
      .text('gst-f5-uncoded-warning')
      .startsWith(fill(en()['gstF5.state.uncoded.one'], { count: 1 })),
    'one line: “1 line has …”'
  );
  one.unmount();

  // Nothing applies: no state line.
  const claim = await sheet(GST_F5_CLAIMABLE);
  t.deepEqual(
    [
      claim.one('gst-f5-not-registered'),
      claim.one('gst-f5-not-ended'),
      claim.one('gst-f5-uncoded-warning'),
      claim.one('gst-f5-uncoded'),
    ],
    [null, null, null, null],
    'an ended quarter, every line coded: no state line, no uncoded list'
  );
  claim.unmount();
  t.end();
});

test('issue 120 SG7 5: under the boxes: the tie, the uncoded lines (draft and posted, each its way out), the other issues', async (t) => {
  const s = await sheet();
  // The tie.
  t.equal(
    s.text('gst-f5-tie').startsWith(en()['gstF5.tieTitle']),
    true,
    '“How boxes 6 and 7 tie to the books”'
  );
  const tieHeads = allNodes(s.one('gst-f5-tie-table')!)
    .filter((n) => n.tag === 'th' && n.props.scope === 'col')
    .slice(1)
    .map((n) => parts(n));
  t.deepEqual(
    tieHeads,
    ['GST-Output Box 6 · SR, SRLVG, TXCA', 'GST-Input Box 7 · TX, TXCA'],
    'per account: its box and the codes its lines are checked against (issue 120 SG9a: joined by ", ", the same in every period; SG9b: TXCA, which this company has)'
  );
  const tieRow = (r: string) =>
    allNodes(s.one('gst-f5-tie-table')!)
      .find((n) => n.tag === 'tr' && n.props['data-row'] === r)!
      .children.filter((n) => n.tag === 'td')
      .map((n) => flat(n));
  t.deepEqual(
    [tieRow('books'), tieRow('lines'), tieRow('difference')],
    [
      ['1,111.11', '450.20'],
      ['1,098.77', '450.20'],
      ['12.34', '0.00'],
    ],
    'the books, the invoice lines and the difference, as the view gives them'
  );
  t.deepEqual(
    [s.one('gst-f5-ties')?.props['data-variant'], flat(s.one('gst-f5-ties'))],
    ['warning', en()['gstF5.differs']],
    'it differs (the view’s GST_LEDGER_DIFFERS)'
  );
  const entries = s.byTest('gst-f5-entry');
  t.deepEqual(
    entries.map((n) => [n.props.href, flat(n)]),
    [
      [
        '/doc/JournalEntry/JV-2026-0007',
        'JV-2026-0007 (GST on a bank charge, sample)',
      ],
      ['/doc/JournalEntry/JV-2026-0003', 'JV-2026-0003'],
    ],
    'each difference’s label shown and linked to its entry; the settlement too'
  );
  t.deepEqual(
    allNodes(s.one('gst-f5-tie')!).filter((n) => n.props.title !== undefined),
    [],
    'nothing said on hover only'
  );
  t.ok(
    s.text('gst-f5-differences').includes(
      fill(en()['gstF5.difference'], {
        date: '2026-03-15',
        account: 'GST-Output',
        amount: '12.34',
      })
    ),
    'its date, account and amount'
  );
  t.ok(
    s.text('gst-f5-settlements').includes(
      fill(en()['gstF5.settlement.payment'], {
        date: '2026-02-27',
        amount: '980.00',
      })
    ),
    'the payment to IRAS, left out of Box 6'
  );

  // The uncoded lines.
  t.equal(
    flat(allNodes(s.one('gst-f5-uncoded')!).find((n) => n.tag === 'h2')),
    fill(en()['gstF5.uncodedTitle'], { count: 2 }),
    '“Lines with no GST code (2)”'
  );
  const lines = s.byTest('gst-f5-uncoded-line');
  const lineText = (n: TestNode) => flat(n);
  const of = (n: TestNode, test: string) =>
    allNodes(n).find((x) => x.props['data-test'] === test);
  t.deepEqual(
    lines.map((n) => [
      n.props['data-status'],
      of(n, 'gst-f5-invoice')?.props.href,
      flat(of(n, 'gst-f5-status')),
      of(n, 'gst-f5-status')?.props['data-variant'],
    ]),
    [
      ['posted', '/doc/PurchaseInvoice/PINV-2026-0017', 'Posted', 'warning'],
      ['draft', '/doc/SalesInvoice/SINV-2026-0042', 'Draft', 'outline'],
    ],
    'each line: its invoice linked, and whether it’s a draft or posted'
  );
  t.ok(
    [
      'PINV-2026-0017',
      '2026-03-03',
      'Harbour Supplies (sample)',
      'line 1',
      '75.50',
    ].every((x) => lineText(lines[0]).includes(x)),
    'the number, the date, the party, the line and the amount'
  );
  t.equal(
    flat(of(lines[0], 'gst-f5-way-out')),
    `${en()['gstF5.uncoded.leftOutPurchase']} ${
      en()['gstF5.uncoded.postedWay']
    }`,
    'posted: left out of Box 5; can’t be edited: a credit note and a new invoice, for the owner to approve'
  );
  t.ok(
    lineText(lines[0]).includes(
      fill(en()['gstF5.uncoded.otherTemplate'], { tax: 'Own 0% (sample)' })
    ),
    'a template that isn’t an IRAS code is named'
  );
  t.equal(
    flat(of(lines[1], 'gst-f5-way-out')),
    en()['gstF5.uncoded.draftWay'],
    'draft: give the line its code before posting it'
  );
  const sale = await sheet({
    ...GST_F5_QUARTER,
    uncodedLines: [{ ...GST_F5_QUARTER.uncodedLines[1], status: 'posted' }],
  });
  t.equal(
    flat(of(sale.byTest('gst-f5-uncoded-line')[0], 'gst-f5-way-out')),
    `${en()['gstF5.uncoded.leftOutSale']} ${en()['gstF5.uncoded.postedWay']}`,
    'a posted sale: left out of Boxes 1 to 4, Box 13 still counts it'
  );
  sale.unmount();

  // The other issues, in the page's words.
  const issues = allNodes(s.one('gst-f5-issues')!).filter(
    (n) => n.tag === 'li'
  );
  t.deepEqual(
    issues.map((n) => n.props['data-code']),
    ['INVOICE_DISCOUNT_GST', 'GST_LEDGER_DIFFERS'],
    'the uncoded lines aren’t repeated here'
  );
  t.equal(
    flat(of(issues[0], 'gst-f5-issue-words')),
    `${fill(en()['gstF5.issue.discount'], { amount: '50.00' })} ${
      en()['gstF5.issue.discountWhy']
    } ${fill(en()['gstF5.issue.boxes'], { boxes: '1, 4, 6, and 8' })}`,
    'an invoice-level discount, why it matters, the boxes it touches'
  );
  t.ok(
    parts(of(issues[0], 'gst-f5-issue-doc')).startsWith(
      'SINV-2026-0031 2026-03-20 Tan Bakery (sample)'
    ),
    'its invoice linked, with its date and party'
  );
  t.equal(
    flat(of(issues[1], 'gst-f5-issue-words')),
    en()['gstF5.issue.ledgerDiffers'],
    'the ledger differs'
  );
  s.unmount();

  const more = await sheet(GST_F5_ISSUES);
  const said = Object.fromEntries(
    allNodes(more.one('gst-f5-issues')!)
      .filter((n) => n.tag === 'li')
      .map((n) => [
        n.props['data-code'],
        flat(
          allNodes(n).find((x) => x.props['data-test'] === 'gst-f5-issue-words')
        ),
      ])
  );
  t.deepEqual(
    said,
    {
      INVOICE_DISCOUNT_GST: `${fill(en()['gstF5.issue.discountAfterTax'], {
        amount: '20.00',
      })} ${en()['gstF5.issue.noBox']}`, // no box: no "adjust them" (S4-2)
      TAXABLE_AMOUNT_READ: en()['gstF5.issue.taxableRead'],
      TAXABLE_AMOUNT_NO_TAX: en()['gstF5.issue.taxableNoTax'],
      INVOICE_LOYALTY_GST: `${fill(en()['gstF5.issue.loyalty'], {
        points: '200 loyalty points',
        value: '20.00',
      })} ${en()['gstF5.issue.loyaltyWhy']} ${fill(en()['gstF5.issue.boxes'], {
        boxes: '1, 4, 6, and 8',
      })}`,
      BOX_13_NEGATIVE: fill(en()['gstF5.issue.box13Negative'], {
        value: '−100',
      }),
      GST_ACCOUNT_MISSING: fill(en()['gstF5.issue.accountMissing'], {
        account: 'GST-Input',
        box: 7,
      }),
      SOMETHING_NEW: 'A new issue the page doesn’t know yet (sample).',
    },
    'each issue in the page’s words, not the tool’s English (a new one: as given)'
  );
  t.equal(
    flat(
      allNodes(more.one('gst-f5-issues')!).find(
        (n) => n.props['data-code'] === 'BOX_13_NEGATIVE'
      )
    ).includes('(sample)'),
    false,
    'never the tool’s message for one the page knows'
  );
  t.deepEqual(
    [
      more.one('gst-f5-ties')?.props['data-variant'],
      more.one('gst-f5-differences'),
      more.one('gst-f5-settlements'),
    ],
    ['success', null, null],
    'a tie with no difference: it ties; nothing listed'
  );
  more.unmount();

  const untaxed = await sheet({
    ...GST_F5_ISSUES,
    issues: [{ ...GST_F5_ISSUES.issues[0], noTax: true, boxes: [1] }],
  });
  t.ok(
    flat(untaxed.one('gst-f5-issue-words')).includes(
      en()['gstF5.issue.discountWhyNoTax']
    ),
    'issue 133: no GST was posted, so none was computed'
  );
  untaxed.unmount();

  // Issue 133 (Product/UX): many of a kind say it once, and are folded.
  const many = await sheet(GST_F5_MANY);
  const shape = () => [
    many.byTest('invoice-name').length,
    many.byTest('invoice-names-row').length,
    many.byTest('gst-f5-issue-doc').length,
    flat(many.one('invoice-names-toggle')),
    flat(many.one('gst-f5-discounts-toggle')),
  ];
  const all = fill(en()['invoiceNames.showAll'], { count: '54' });
  const hide = en()['invoiceNames.hide'];
  t.deepEqual(shape(), [5, 0, 5, all, all], 'five of each');
  t.equal(
    flat(many.one('gst-f5-issues')).split(en()['gstF5.issue.taxableRead'])
      .length,
    2,
    'its words once, also when folded'
  );
  t.ok(
    flat(many.one('gst-f5-issues-warning')).includes('108'),
    'the count is of all'
  );
  const press = async (id: string) => {
    (many.one(id)!.props.onClick as () => void)();
    await settle(2);
  };
  await press('invoice-names-toggle');
  t.deepEqual(shape(), [0, 54, 5, hide, all], 'the first kind shown');
  t.ok(
    flat(many.byTest('invoice-names-row')[53]).includes('Tan Bakery (sample)'),
    'with its party'
  );
  await press('gst-f5-discounts-toggle');
  t.deepEqual(shape(), [0, 54, 54, hide, hide], 'both shown');
  await press('invoice-names-toggle');
  await press('gst-f5-discounts-toggle');
  t.deepEqual(shape(), [5, 0, 5, all, all], 'and folded again');
  many.unmount();

  for (const lang of ['vi', 'pl'] as const) {
    const l = await sheet(GST_F5_ISSUES, lang);
    const loyalty = flat(
      allNodes(l.one('gst-f5-issues')!).find(
        (n) => n.props['data-code'] === 'INVOICE_LOYALTY_GST'
      )
    );
    t.ok(
      loyalty.includes(
        fill(words(lang)['gstF5.issue.boxes'], {
          boxes: lang === 'vi' ? '1, 4, 6 và 8' : '1, 4, 6 i 8',
        })
      ) && loyalty.includes(words(lang)['gstF5.issue.loyaltyWhy']),
      `${lang}: the loyalty issue in ${lang}, its boxes listed the ${lang} way`
    );
    l.unmount();
  }

  // S4-2 (the SG7 verifier): an issue that touches no box never asks to
  // adjust the boxes, in any language.
  const noBox = {
    ...GST_F5_ISSUES,
    issues: GST_F5_ISSUES.issues.map((i) =>
      i.code === 'INVOICE_LOYALTY_GST' || i.code === 'INVOICE_DISCOUNT_GST'
        ? { ...i, boxes: [] }
        : i
    ),
  };
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const l = await sheet(noBox, lang);
    const w = words(lang);
    const said = (code: string) =>
      flat(
        of(
          allNodes(l.one('gst-f5-issues')!).find(
            (n) => n.props['data-code'] === code
          )!,
          'gst-f5-issue-words'
        )
      );
    const loyalty = said('INVOICE_LOYALTY_GST');
    const discount = said('INVOICE_DISCOUNT_GST');
    t.deepEqual(
      [
        loyalty.endsWith(w['gstF5.issue.noBox']),
        loyalty.includes(w['gstF5.issue.loyaltyWhy']),
        discount.endsWith(w['gstF5.issue.noBox']),
        discount.includes(w['gstF5.issue.discountWhy']),
      ],
      [true, false, true, false],
      `${lang}: no box: “no box changes”, without the why that asks to adjust them`
    );
    l.unmount();
  }
  t.end();
});

test('issue 120 SG7 6: the page: the default period, the picker by dates, the address, one read per change, the refusal', async (t) => {
  const fmt = await import('../src/lib/format');
  const g = await import('../src/lib/gstF5');
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/gst-f5-return',
    mocks: mocks(answerWith()),
  });
  const def = g.lastEndedQuarter(fmt.today(), '02-01');
  t.deepEqual(
    reads,
    [{ name: 'gst-f5', query: { fromDate: def.from, toDate: def.to } }],
    'one read on opening: the last quarter that has ended, by the company’s financial year'
  );
  t.ok(def.to < fmt.today(), 'it has ended');
  t.equal(
    page.text('gst-f5-preview'),
    en()['gstF5.preview'],
    'the preview sentence'
  );
  t.ok(page.before('gst-f5-preview', 'gst-f5-sheet'), 'on top');
  t.equal(
    page.text('gst-f5-dates'),
    `${def.from} – ${def.to}`,
    'the page’s title carries the period’s dates'
  );
  t.ok(
    String((globalThis as Any).document?.title ?? '').startsWith(
      fill(en()['gstF5.tabTitle'], { from: def.from, to: def.to })
    ),
    'and so does the browser tab'
  );
  const opts = optionsOf(page.root, 'gst-f5-period');
  const year = g.financialYearOf(def.from, '02-01');
  t.deepEqual(
    opts.slice(0, 4),
    g.fiscalQuarters(year).map((q) => ({
      value: `${q.from}..${q.to}`,
      text: `${q.from} – ${q.to}`,
    })),
    'the financial year’s quarters, each by its dates'
  );
  t.notOk(
    opts.some((o) => /\bQ[1-4]\b/.test(o.text)),
    'never “Q1”'
  );
  t.deepEqual(
    [opts.length, opts[4].text, opts[16]],
    [
      17,
      new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(Date.parse(`${year.from}T00:00:00Z`)),
      { value: 'other', text: en()['gstF5.otherDates'] },
    ],
    'its twelve months by name, then other dates'
  );
  const sel = allNodes(page.root).find(
    (n) => n.tag === 'select' && n.props.id === 'gst-f5-period'
  );
  t.equal(sel?.props.value, `${def.from}..${def.to}`, 'the default chosen');
  t.ok(page.one('csv') && page.one('gst-f5-print'), 'CSV and Print');

  // #152: each pick below is made against what the page has chosen, not by
  // a fixed index. A fixed one becomes the page's own choice on some dates
  // (the first quarter once it is the last one ended; the list's second year
  // from the financial year's turn), and choosing it changes nothing.
  const chosen = (id: string) =>
    String(
      allNodes(page.root).find((n) => n.tag === 'select' && n.props.id === id)
        ?.props.value
    );
  const asPeriod = (value: string) => {
    const [from, to] = value.split('..');
    return { from, to };
  };
  // A quarter other than the one chosen: the address, one read.
  const quarter = asPeriod(
    opts.slice(0, 4).find((o) => o.value !== chosen('gst-f5-period'))!.value
  );
  reads = [];
  await choose(page.root, 'gst-f5-period', `${quarter.from}..${quarter.to}`);
  t.deepEqual(
    [page.route().query.from, page.route().query.to],
    [quarter.from, quarter.to],
    'the address keeps the period'
  );
  t.deepEqual(
    reads,
    [
      {
        name: 'gst-f5',
        query: { fromDate: quarter.from, toDate: quarter.to },
      },
    ],
    'one read for it'
  );
  // A month: the third of the year shown, not the first, so the year check
  // below tells the same month from the year's first. A fixed one is safe
  // here: the period chosen is always a quarter, and no month is one.
  const m = asPeriod(
    optionsOf(page.root, 'gst-f5-period').slice(4, 16)[2].value
  );
  reads = [];
  await choose(page.root, 'gst-f5-period', `${m.from}..${m.to}`);
  t.deepEqual(
    [page.route().query.from, page.route().query.to, reads.length],
    [m.from, m.to, 1],
    'a month: the address and one read'
  );
  // Another financial year: the same month in it.
  const years = optionsOf(page.root, 'gst-f5-year');
  t.ok(
    years.every((y) => / – /.test(y.text)) &&
      years[years.length - 1].value <= '2024-01-01',
    'the years by their dates, back to the one 2024 starts in'
  );
  // The year before the one chosen (the list runs newest first), and the
  // same month in it as the month chosen above.
  const shownYear = chosen('gst-f5-year');
  const before = years.find((y) => y.value < shownYear)!.value;
  const at = g
    .fiscalMonths(g.financialYearOf(shownYear, '02-01'))
    .findIndex((p) => p.from === m.from && p.to === m.to);
  reads = [];
  await choose(page.root, 'gst-f5-year', before);
  const sameMonth = g.fiscalMonths(g.financialYearOf(before, '02-01'))[at];
  t.deepEqual(
    [page.route().query.from, page.route().query.to, reads.length],
    [sameMonth.from, sameMonth.to, 1],
    'the year before: the same month in it, one read'
  );
  // Other dates: the fields, no read until a date changes.
  reads = [];
  await choose(page.root, 'gst-f5-period', 'other');
  t.ok(
    page.one('period') && page.one('from') && page.one('to'),
    'other dates: a from and a to date'
  );
  t.notOk(page.one('gst-f5-year'), 'the year doesn’t apply to them');
  t.equal(reads.length, 0, 'choosing it reads nothing');
  await page.push('/gst-f5-return?from=2026-03-10&to=2026-05-20');
  t.deepEqual(
    reads,
    [
      {
        name: 'gst-f5',
        query: { fromDate: '2026-03-10', toDate: '2026-05-20' },
      },
    ],
    'the dates given: one read'
  );
  t.equal(
    allNodes(page.root).find(
      (n) => n.tag === 'select' && n.props.id === 'gst-f5-period'
    )?.props.value,
    'other',
    'dates that are no quarter or month: “Other dates”'
  );

  // Before 2024: the refusal in words, no boxes, nothing to print.
  reads = [];
  await page.push('/gst-f5-return?from=2023-11-01&to=2024-01-31');
  t.equal(
    page.text('gst-f5-refused'),
    en()['gstF5.refused.before2024'],
    'a period before 2024: its sentence'
  );
  t.notOk(page.text('gst-f5-refused').includes('GST_F5'), 'no code in it');
  t.notOk(page.one('gst-f5-sheet'), 'no boxes');
  t.notOk(page.one('csv') || page.one('gst-f5-print'), 'nothing to print');
  t.equal(
    page.text('gst-f5-preview'),
    en()['gstF5.preview'],
    'the preview sentence still on top'
  );
  page.unmount();

  // No GST registration number: no Print or CSV.
  reads = [];
  const none = await mountPage(PAGE, {
    route: `/gst-f5-return?from=${quarter.from}&to=${quarter.to}`,
    mocks: mocks(answerWith(GST_F5_UNREGISTERED)),
  });
  t.ok(none.one('gst-f5-not-registered'), 'the sentence');
  t.notOk(none.one('csv') || none.one('gst-f5-print'), 'no Print or CSV');
  none.unmount();

  // Another error: an error, not a refusal.
  const failing = await mountPage(PAGE, {
    route: '/gst-f5-return',
    mocks: mocks(
      () => new ApiError(500, 'INTERNAL', 'synthetic failure', null)
    ),
  });
  t.ok(
    // Task ga9: StateBlock's error, in words, without the server's code.
    flat(failing.root).includes('synthetic failure') &&
      !flat(failing.root).includes('INTERNAL') &&
      !failing.one('gst-f5-refused'),
    'another error shows as one'
  );
  failing.unmount();

  // A calendar financial year: its quarters are the calendar's.
  asOwner('en', 'Singapore', '2026-01-01');
  reads = [];
  const cal = await mountPage(PAGE, {
    route: '/gst-f5-return',
    mocks: mocks(answerWith()),
  });
  const calDef = g.lastEndedQuarter(fmt.today(), '01-01');
  t.deepEqual(
    reads.map((r) => r.query),
    [{ fromDate: calDef.from, toDate: calDef.to }],
    'a calendar year: the last calendar quarter ended'
  );
  cal.unmount();
  asOwner();

  // issue 235 round 4 (Product/UX r4 S3-1): a saved six-month period (a
  // February year end): its last ended period, and the six-month choices.
  asOwner('en', 'Singapore', '2026-03-01');
  const tf = await import('../src/lib/taxFiling');
  const stretches = [{ from: '2025-03', months: 6 as const }];
  filing = () => ({
    choice: 'gstPeriod',
    stretches,
    savedOn: '2026-01-05',
    actionId: 'APA-1',
    fyEndMonth: 2,
    today: fmt.today(),
  });
  reads = [];
  const six = await mountPage(PAGE, {
    route: '/gst-f5-return',
    mocks: mocks(answerWith()),
  });
  const half = tf.periodDays(tf.lastEndedPeriod(stretches, fmt.today())!);
  t.deepEqual(
    reads.map((r) => r.query),
    [{ fromDate: half.from, toDate: half.to }],
    'issue 235 r4: the saved six months’ last ended period, one read'
  );
  t.ok(six.one('tax-filing'), 'the card under the return');
  t.ok(
    allNodes(six.root).some(
      (n) => n.tag === 'optgroup' && n.props.label === 'Six-month periods'
    ),
    'six-month periods offered'
  );
  six.unmount();
  filing = () => ({
    choice: 'gstPeriod',
    stretches: [],
    savedOn: null,
    actionId: null,
    fyEndMonth: null,
    today: '2026-12-02',
  });
  asOwner();

  // pl: the dates the language's way.
  asOwner('pl');
  const pl = await mountPage(PAGE, {
    route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
    mocks: mocks(answerWith()),
  });
  t.deepEqual(
    [
      pl.text('gst-f5-dates'),
      optionsOf(pl.root, 'gst-f5-period')[0].text,
      optionsOf(pl.root, 'gst-f5-period')[4].text,
    ],
    ['01.02.2026 – 30.04.2026', '01.02.2026 – 30.04.2026', 'luty 2026'],
    'pl: the dates and months the Polish way'
  );
  pl.unmount();
  asOwner();
  t.end();
});

test('issue 120 SG7 7: Print is the browser’s, of the return only; the CSV from its button', async (t) => {
  asOwner();
  const g = globalThis as Any;
  let printed = 0;
  const ownWindow = !g.window;
  if (ownWindow) g.window = { addEventListener() {}, removeEventListener() {} };
  const was = g.window.print;
  g.window.print = () => {
    printed++;
  };
  const page = await mountPage(PAGE, {
    route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
    mocks: mocks(answerWith()),
  });
  const added: string[] = [];
  const classList = g.document.body.classList;
  g.document.body.classList = {
    ...classList,
    add: (c: string) => added.push(c),
    remove() {},
  };
  await page.click('gst-f5-print');
  t.deepEqual(
    [printed, added],
    [1, ['gst-f5-printing']],
    'the print dialog, with the page marked for the print sheet'
  );
  g.document.body.classList = classList;
  g.window.print = was;
  if (ownWindow) delete g.window;
  page.unmount();
  const css = fs.readFileSync(SHEET, 'utf8');
  t.ok(
    /@media print \{[^]*body\.gst-f5-printing \* \{\s*visibility: hidden;[^]*body\.gst-f5-printing \.gst-f5-sheet \*/.test(
      css
    ),
    'the print sheet keeps only the return: no menu, no controls'
  );
  t.ok(
    /gst-f5-print-only[^]*t\('gstF5\.preview'\)[^]*\{\{ dates \}\}/.test(css) &&
      /body\.gst-f5-printing \.gst-f5-print-only \{\s*display: block;/.test(
        css
      ),
    'headed by the preview line and the period’s dates'
  );
  t.ok(
    /body\.gst-f5-printing \.gst-f5-sheet \.gst-f5-no-print \{\s*display: none;/.test(
      css
    ),
    'without the issues, the jump button or the uncoded lines’ way out'
  );
  const s = await sheet();
  t.deepEqual(
    [
      s.one('gst-f5-issues')?.props.class,
      String(s.one('gst-f5-to-uncoded')?.props.class),
    ],
    ['gst-f5-no-print space-y-1', 'link gst-f5-no-print'],
    'those are marked; the state line, the boxes, the tie and the uncoded lines print'
  );
  t.notOk(
    /no-print/.test(String(s.one('gst-f5-uncoded-warning')?.props.class)) ||
      /no-print/.test(String(s.one('gst-f5-boxes')?.props.class)) ||
      /no-print/.test(String(s.one('gst-f5-tie')?.props.class)) ||
      /no-print/.test(String(s.one('gst-f5-uncoded')?.props.class)),
    'the state line, the boxes, the tie and the uncoded lines (S4-3) are on paper'
  );
  s.unmount();

  // The CSV, from its button: the file as the helper writes it.
  const dl = await import('../src/lib/download');
  void dl;
  t.ok(
    /gstF5Csv\(r, \{[^]*incomplete: r\.uncodedLines\.length[^]*tn\('gstF5\.state\.uncoded'/.test(
      fs.readFileSync(PAGE, 'utf8')
    ),
    'the page’s CSV starts with the incomplete-lines sentence when there are uncoded lines'
  );
  t.end();
});

test('issue 120 SG7 8: Reports → the GST F5 return, for a Singapore company only; a viewer reads it', async (t) => {
  const navFor = async (country: string) => {
    asOwner('en', country);
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page.
      route: '/reports',
      props: { section: 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const hrefs = allNodes(n.root)
      .filter((x) => x.tag === 'a')
      .map((x) => String(x.props.href));
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/gst-f5-return'
    );
    // G3 S6: the link's name; its line on what the page shows follows it.
    const nameOf = (a: TestNode) =>
      allNodes(a).find((x) =>
        String(x.props.class ?? '').includes('section-link-name')
      );
    const out = {
      text: link ? flat(nameOf(link)) : null,
      afterVat:
        hrefs.indexOf('/vat') >= 0 &&
        hrefs.indexOf('/gst-f5-return') === hrefs.indexOf('/vat') + 1,
    };
    n.unmount();
    return out;
  };
  const sg = await navFor('Singapore');
  t.deepEqual(
    [
      sg.text,
      (await navFor('Vietnam')).text,
      (await navFor('United States')).text,
      (await navFor('India')).text,
    ],
    [en()['nav.gstF5'], null, null, null],
    'in Reports for a Singapore company only'
  );
  t.ok(
    sg.afterVat,
    'right after the VAT report (where Vietnam has its VAT return)'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [
      cred.viewerMayOpen('gst-f5-return'),
      cred.redirectFor('viewer', false, 'gst-f5-return'),
      cred.OWNER_PAGES.has('gst-f5-return'),
      nav.ROUTE_TITLES['gst-f5-return'],
      nav.PAGE_WIDTHS['gst-f5-return'],
    ],
    [true, null, false, 'gstF5.title', 'full'],
    'a viewer opens it; the tab says its title; the page’s full width, as Vietnam’s'
  );
  const m = en();
  const tr = (k: string, p: Record<string, string | number> = {}) =>
    fill(m[k] ?? k, p);
  t.equal(
    cred.readText(tr, {
      route: 'gst-f5',
      path: '/api/view/gst-f5',
      query: { fromDate: '2026-02-01', toDate: '2026-04-30' },
    } as Any),
    `${m['nav.gstF5']}, 2026-02-01 – 2026-04-30`,
    'the owner’s read log names it, with its dates'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /path: '\/gst-f5-return', name: 'gst-f5-return', component: GstF5Return/.test(
      router
    ),
    'routed'
  );
  t.ok(
    fs.existsSync(path.resolve(src, '../gallery/entries/GstF5Sheet.ts')),
    'a gallery entry'
  );
  // Issue 247: Settings' company rows are CompanySettings.vue's.
  const settings = fs.readFileSync(
    path.join(src, 'components/CompanySettings.vue'),
    'utf8'
  );
  t.ok(
    /key === 'gst-number'\) await focusGstNumber\(\)/.test(settings) &&
      /focusAfter\('#sg-ids-gst'\)/.test(settings),
    'Settings: ?focus=gst-number puts focus on the GST number field'
  );

  // The viewer: reads it, prints and downloads; no Settings link.
  signedIn('viewer');
  reads = [];
  const viewer = await mountPage(PAGE, {
    route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
    mocks: mocks(answerWith()),
  });
  t.deepEqual(
    [
      reads.length,
      rows(viewer.root).length,
      !!viewer.one('csv'),
      !!viewer.one('gst-f5-print'),
    ],
    [1, 21, true, true],
    'a viewer reads the return, with Print and CSV'
  );
  viewer.unmount();
  const viewerNone = await mountPage(PAGE, {
    route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
    mocks: mocks(answerWith(GST_F5_UNREGISTERED)),
  });
  t.deepEqual(
    [
      viewerNone.one('gst-f5-settings'),
      viewerNone
        .text('gst-f5-not-registered')
        .endsWith(en()['gstF5.state.ownerAdds']),
    ],
    [null, true],
    'no GST number, as a viewer: no link to Settings (not theirs), the owner adds it'
  );
  viewerNone.unmount();
  asOwner();
  t.end();
});

test('issue 120 SG7 9: the words, in en, vi and pl; the labels are the tool’s', (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('gstF5.') || k === 'nav.gstF5'
  );
  const params = (s: string) =>
    [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
  const plural = /\.(one|few|many|other)$/;
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => !plural.test(k) && w[k] === undefined),
      [],
      `${lang}: every word of the page`
    );
    t.deepEqual(
      keys.filter(
        (k) => w[k] && params(w[k]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
    t.deepEqual(
      Array.from({ length: 21 }, (_, i) => `gstF5.box.${i + 1}`).filter(
        (k) => !w[k] || w[k] === en()[k]
      ),
      [],
      `${lang}: every box label in ${lang}`
    );
  }
  const tool = fs.readFileSync(TOOL, 'utf8');
  const labels = tool.slice(
    tool.indexOf('export const GST_F5_LABELS'),
    tool.indexOf('};', tool.indexOf('export const GST_F5_LABELS'))
  );
  const fromTool = Object.fromEntries(
    [...labels.matchAll(/^\s*(\d+): '([^']*)',$/gm)].map((m) => [
      Number(m[1]),
      m[2],
    ])
  );
  t.equal(Object.keys(fromTool).length, 21, 'the tool’s 21 labels read');
  t.deepEqual(
    GST_F5_BOX_LABELS,
    fromTool,
    'the samples’ labels are the tool’s'
  );
  t.deepEqual(
    Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [i + 1, en()[`gstF5.box.${i + 1}`]])
    ),
    fromTool,
    'en: IRAS’s English labels, as the tool gives them'
  );
  const note = /GST_F5_PREVIEW_NOTE =\s*'([^']+)'/.exec(tool)?.[1];
  t.deepEqual(
    [en()['gstF5.preview'], GST_F5_PREVIEW],
    [note, note],
    'en: the preview sentence is the tool’s own'
  );
  t.ok(
    words('vi')['gstF5.preview'] && words('pl')['gstF5.preview'],
    'and it is said in vi and pl'
  );
  const sources = [
    PAGE,
    SHEET,
    path.join(src, 'lib/gstF5.ts'),
    path.resolve(src, '../gallery/sample/gstF5.ts'),
    path.resolve(src, '../gallery/entries/GstF5Sheet.ts'),
  ].map((f) => fs.readFileSync(f, 'utf8'));
  t.notOk(
    sources.some((s) => /#\d/.test(s)) ||
      keys.some((k) => /#\d/.test(en()[k] + words('vi')[k] + words('pl')[k])),
    'no “#” before a number in the page’s sources or words (the theme check reads it as a colour)'
  );
  t.end();
});

/** The text the print sheet puts on paper: without what it hides (.gst-f5-no-print). */
const onPaper = (n: TestNode | null | undefined): string =>
  !n
    ? ''
    : n.kind === 'text'
    ? n.text
    : String(n.props.class ?? '')
        .split(/\s+/)
        .includes('gst-f5-no-print')
    ? ''
    : n.children
        .map((c) => onPaper(c))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

test('issue 120 SG7b 10: Product/UX’s as-built notes: Boxes 18 to 21, Box 4, both state lines, a viewer’s draft, Print, the CSV’s Box 8', async (t) => {
  // S3-1: Boxes 18 to 21 each their own label, in every language.
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const labels = [18, 19, 20, 21].map((b) => words(lang)[`gstF5.box.${b}`]);
    const l = await sheet(GST_F5_CLAIMABLE, lang);
    t.deepEqual(
      [
        new Set(labels).size,
        [18, 19, 20, 21].map((b) => cell(l.root, b, 'box-label')),
      ],
      [4, labels],
      `S3-1 ${lang}: Boxes 18 to 21 each their own label, on the page too`
    );
    l.unmount();
  }

  // S3-2: Box 4 its figure only; the other whole-dollar boxes keep the books'.
  const s = await sheet();
  t.deepEqual(
    [
      cell(s.root, 4, 'figure'),
      allNodes(row(s.root, 4)!).some(
        (n) => n.props['data-test'] === 'in-books'
      ),
      [1, 2, 3, 5, 13].map((b) => cell(s.root, b, 'in-books') !== ''),
    ],
    ['13,395', false, [true, true, true, true, true]],
    'S3-2: Box 4 (the sum of 1 to 3) shows its figure, no “from … in the books” under it'
  );

  // S4-3: on paper, the uncoded lines without their way out.
  const paper = onPaper(s.one('gst-f5-uncoded'));
  t.deepEqual(
    [
      fill(en()['gstF5.uncodedTitle'], { count: 2 }),
      'PINV-2026-0017',
      '2026-03-03',
      'Harbour Supplies (sample)',
      'line 1',
      '75.50',
      en()['gstF5.uncoded.posted'],
      'SINV-2026-0042',
      '2026-04-20',
      'Tan Bakery (sample)',
      'line 2',
      '120.00',
      en()['gstF5.uncoded.draft'],
    ].filter((x) => !paper.includes(x)),
    [],
    'S4-3: on paper, the heading and each line’s invoice, date, party, line, amount and Draft or Posted'
  );
  const leftOff = [
    en()['gstF5.uncoded.draftWay'],
    en()['gstF5.uncoded.leftOutPurchase'],
    en()['gstF5.uncoded.postedWay'],
    fill(en()['gstF5.uncoded.otherTemplate'], { tax: 'Own 0% (sample)' }),
  ];
  t.deepEqual(
    leftOff.filter((x) => paper.includes(x)),
    [],
    'without the way-out sentences or the tax template’s'
  );
  t.ok(
    s
      .byTest('gst-f5-way-out')
      .concat(s.byTest('gst-f5-other-template'))
      .every((n) =>
        String(n.props.class).split(' ').includes('gst-f5-no-print')
      ) &&
      s.byTest('gst-f5-way-out').length === 2 &&
      s.byTest('gst-f5-other-template').length === 1,
    'those are marked for the print sheet to hide (.gst-f5-no-print)'
  );
  t.ok(
    leftOff.every((x) => flat(s.one('gst-f5-uncoded')).includes(x)),
    'on screen they are still said'
  );
  t.equal(onPaper(s.one('gst-f5-issues')), '', '“To look at” stays off paper');

  // S4-4: on paper, the tie together.
  const tie = s.one('gst-f5-tie')!;
  const badge = s.one('gst-f5-ties')!;
  const print = fs
    .readFileSync(SHEET, 'utf8')
    .split('@media print')[1]
    .replace(/\/\*[^]*?\*\//g, '');
  t.ok(
    String(tie.props.class).split(' ').includes('gst-f5-tie') &&
      tie.children.some((n) => n.tag === 'h2') &&
      badge.parent?.tag === 'p' &&
      badge.parent?.parent === tie,
    'S4-4: the tie marked (.gst-f5-tie), its heading and its badge’s line in it'
  );
  t.ok(
    /body\.gst-f5-printing \.gst-f5-sheet \.gst-f5-tie \{\s*break-inside: avoid;\s*\}/.test(
      print
    ) &&
      /body\.gst-f5-printing \.gst-f5-sheet \.gst-f5-tie > h2,\s*body\.gst-f5-printing \.gst-f5-sheet \.gst-f5-tie > p,[^{]*\{\s*break-after: avoid;\s*\}/.test(
        print
      ),
    'on paper: no break inside the tie, none after its heading or its badge'
  );
  s.unmount();

  // S4-1: no GST number still alone, the period not ended or not.
  const openNone = await sheet({ ...GST_F5_OPEN, registered: false });
  t.deepEqual(
    [
      !!openNone.one('gst-f5-not-registered'),
      openNone.one('gst-f5-not-ended'),
      openNone.one('gst-f5-uncoded-warning'),
    ],
    [true, null, null],
    'S4-1: no GST number: its sentence alone, even in a period not ended with uncoded lines'
  );
  openNone.unmount();

  // S4-2: a viewer's draft says the fact; the owner's, the step to take.
  const wayOf = (m: { byTest: (id: string) => TestNode[] }, status: string) =>
    flat(
      allNodes(
        m
          .byTest('gst-f5-uncoded-line')
          .find((n) => n.props['data-status'] === status)!
      ).find((x) => x.props['data-test'] === 'gst-f5-way-out')
    );
  for (const lang of ['en', 'vi'] as const) {
    const w = words(lang);
    const posted = `${w['gstF5.uncoded.leftOutPurchase']} ${w['gstF5.uncoded.postedWay']}`;
    signedIn('viewer', lang);
    const v = await mountPage(SHEET, {
      props: { ret: GST_F5_QUARTER },
      mocks: mocks(() => ({})),
    });
    t.deepEqual(
      [wayOf(v, 'draft'), wayOf(v, 'posted')],
      [w['gstF5.uncoded.draftFact'], posted],
      `S4-2 ${lang}: a viewer’s draft: the fact, not a step they can’t take; a posted line as before`
    );
    v.unmount();
    const o = await sheet(GST_F5_QUARTER, lang);
    t.deepEqual(
      [wayOf(o, 'draft'), wayOf(o, 'posted')],
      [w['gstF5.uncoded.draftWay'], posted],
      `${lang}: the owner’s draft: give the line its code before posting it`
    );
    o.unmount();
  }
  t.ok(
    (['en', 'vi', 'pl'] as const).every(
      (lang) =>
        words(lang)['gstF5.uncoded.draftFact'] &&
        words(lang)['gstF5.uncoded.draftFact'] !==
          words(lang)['gstF5.uncoded.draftWay']
    ),
    'the fact said in en, vi and pl'
  );

  // S4-5 (and S3-2): the CSV from the page's button: Box 8's label with its
  // direction in the page's words, the figure its sign; Box 4 no books cell.
  const cases = [
    ['en', GST_F5_QUARTER, 'payable', '660.91'],
    ['en', GST_F5_CLAIMABLE, 'claimable', '-330.20'],
    ['pl', GST_F5_CLAIMABLE, 'claimable', '-330.20'],
    ['vi', GST_F5_NIL, 'nil', '0.00'],
  ] as const;
  for (const [lang, ret, dir, figure] of cases) {
    asOwner(lang);
    saved = [];
    const page = await mountPage(PAGE, {
      route: '/gst-f5-return?from=2026-02-01&to=2026-04-30',
      mocks: mocks(answerWith(ret)),
    });
    await page.click('csv');
    const csv = parseCsv(saved[0]?.text ?? '');
    const box = (n: number) => csv.find((r) => r[0] === String(n));
    const w = words(lang);
    t.deepEqual(
      [saved.length, box(8)?.slice(1, 3), box(4)?.[3], box(1)?.[3]],
      [
        1,
        [
          `${lang === 'en' ? GST_F5_BOX_LABELS[8] : w['gstF5.box.8']} (${
            w[`gstF5.box8.${dir}`]
          })`,
          figure,
        ],
        '',
        ret.boxes[0].exact,
      ],
      `S4-5 ${lang}, ${dir}: Box 8’s label says its direction as the page does, the figure keeps its sign; Box 4’s books cell empty (S3-2)`
    );
    page.unmount();
  }
  saved = [];
  asOwner();
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 SG9a part 2: the F5 page (Product/UX on the page ask and  */
/* the InvoiceNow note)                                                */
/* ------------------------------------------------------------------ */

const LANGS3 = ['en', 'vi', 'pl'] as const;
/** The page's amounts in each language, as the sheet formats them. */
const NUM = {
  en: {
    b9: '5,000',
    b9Books: '5,000.50',
    b17: '100',
    b17Books: '100.75',
    ca: '8,000.00',
  },
  vi: {
    b9: '5.000',
    b9Books: '5.000,50',
    b17: '100',
    b17Books: '100,75',
    ca: '8.000,00',
  },
  pl: {
    b9: '5000',
    b9Books: '5000,50',
    b17: '100',
    b17Books: '100,75',
    ca: '8000,00',
  },
};

test('issue 120 SG9a part 2: Box 9 in whole dollars, the books’ cents under it; Box 17 “Yes · {value}” with the books line, or “No” alone; neither muted; on paper', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    const s = await sheet(GST_F5_SG9A, lang);
    t.deepEqual(
      [9, 17].map((b) => [
        row(s.root, b)!.props['data-from-books'],
        row(s.root, b)!.props.class || null,
        cell(s.root, b, 'figure'),
        cell(s.root, b, 'in-books'),
      ]),
      [
        [
          'true',
          null,
          NUM[lang].b9,
          fill(w['gstF5.fromBooks'], { amount: NUM[lang].b9Books }),
        ],
        [
          'true',
          null,
          fill(w['gstF5.box17.yesValue'], { value: NUM[lang].b17 }),
          fill(w['gstF5.fromBooks'], { amount: NUM[lang].b17Books }),
        ],
      ],
      `${lang}: Box 9 and Box 17 from the books, not muted, the books’ line under each`
    );
    t.ok(
      onPaper(row(s.root, 17)).includes(
        fill(w['gstF5.box17.yesValue'], { value: NUM[lang].b17 })
      ) && onPaper(row(s.root, 9)).includes(NUM[lang].b9),
      `${lang}: both on paper`
    );
    s.unmount();
    const no = await sheet(GST_F5_QUARTER, lang);
    t.deepEqual(
      [
        row(no.root, 17)!.props['data-from-books'],
        cell(no.root, 17, 'figure'),
        cell(no.root, 17, 'in-books'),
      ],
      ['true', w['gstF5.box17.no'], ''],
      `${lang}: no SRLVG line: “${w['gstF5.box17.no']}”, nothing under it`
    );
    no.unmount();
  }
  // A period with only an SRLVG credit note: yes, a negative value.
  const credit: GstF5Return = {
    ...GST_F5_SG9A,
    boxes: GST_F5_SG9A.boxes.map((b) =>
      b.box === 17 ? { ...b, toEnter: '-100', exact: '-100.75' } : b
    ),
  };
  const c = await sheet(credit);
  t.deepEqual(
    [cell(c.root, 17, 'figure'), cell(c.root, 17, 'in-books')],
    [
      `Yes · ${formatAmount('-100', 0, 'en')}`,
      `from ${amt('-100.75', 'SGD')} in the books`,
    ],
    'only a credit note: “Yes” with its negative value, as the view gives it'
  );
  c.unmount();
  t.end();
});

test('issue 120 SG9a part 2 (S4-2): the CSV: Box 9 its figure and cents; Box 17’s answer in words in its label, the figure its value alone, empty for No', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    const label17 = lang === 'en' ? GST_F5_BOX_LABELS[17] : w['gstF5.box.17'];
    const label9 = lang === 'en' ? GST_F5_BOX_LABELS[9] : w['gstF5.box.9'];
    for (const [ret, expected] of [
      [
        GST_F5_SG9A,
        [
          ['9', label9, '5000', '5000.50'],
          ['17', `${label17} (${w['gstF5.box17.yes']})`, '100', '100.75'],
        ],
      ],
      [
        GST_F5_QUARTER,
        [
          ['9', label9, '0', '0.00'],
          ['17', `${label17} (${w['gstF5.box17.no']})`, '', ''],
        ],
      ],
    ] as const) {
      asOwner(lang);
      saved = [];
      const page = await mountPage(PAGE, {
        route: '/gst-f5-return?from=2026-08-01&to=2026-10-31',
        mocks: mocks(answerWith(ret)),
      });
      await page.click('csv');
      const csv = parseCsv(saved[0]?.text ?? '');
      t.deepEqual(
        ['9', '17'].map((n) => csv.find((r) => r[0] === n)),
        expected,
        `${lang}, ${ret === GST_F5_SG9A ? 'yes' : 'no'}: Boxes 9 and 17`
      );
      page.unmount();
    }
  }
  asOwner();
  saved = [];
  t.end();
});

test('issue 120 SG9a part 2: above the boxes, the InvoiceNow note, then the muted note, then the table; only with a GST number, every period, owner and viewer; not printed, no link, not dismissible', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    const s = await sheet(GST_F5_SG9A, lang);
    const note = s.one('gst-f5-invoice-now')!;
    t.deepEqual(
      [
        note.tag,
        note.props['data-level'],
        String(note.props.class).split(/\s+/).includes('gst-f5-no-print'),
        s.text('gst-f5-invoice-now-title'),
        allNodes(note)
          .filter(
            (n) =>
              n.tag === 'span' &&
              String(n.props.class).split(/\s+/).includes('block')
          )
          .map((n) => flat(n)),
      ],
      [
        'p',
        'note',
        true,
        'InvoiceNow',
        [w['gstF5.invoiceNow.title'], w['gstF5.invoiceNow.body']],
      ],
      `${lang}: a note (the muted line), titled “InvoiceNow”, the two sentences as one paragraph, not printed`
    );
    t.notOk(
      allNodes(note).some((n) =>
        ['a', 'button', 'RouterLink', 'router-link'].includes(String(n.tag))
      ),
      `${lang}: no link, no dismiss`
    );
    t.ok(
      s.before('gst-f5-issues-warning', 'gst-f5-invoice-now') &&
        s.before('gst-f5-invoice-now', 'gst-f5-not-from-books') &&
        s.before('gst-f5-not-from-books', 'box-number'),
      `${lang}: the state lines, the InvoiceNow note, the muted note, the table`
    );
    t.equal(onPaper(note), '', `${lang}: not on paper`);
    s.unmount();
  }
  for (const [label, ret] of [
    ['a period not ended', GST_F5_OPEN],
    ['a quarter with nothing to look at', GST_F5_CLAIMABLE],
  ] as const) {
    const s = await sheet(ret);
    t.ok(s.one('gst-f5-invoice-now'), `${label}: shown`);
    s.unmount();
  }
  signedIn('viewer');
  const v = await mountPage(SHEET, {
    props: { ret: GST_F5_SG9A },
    mocks: mocks(() => ({})),
  });
  t.ok(v.one('gst-f5-invoice-now'), 'a viewer: shown');
  v.unmount();
  const none = await sheet(GST_F5_UNREGISTERED);
  t.equal(
    none.one('gst-f5-invoice-now'),
    null,
    'no GST registration number: no note'
  );
  none.unmount();
  t.end();
});

test('issue 120 SG9a part 2: the customer-accounting issues: a fact and a why in the page’s words, linked to the invoice; never the “no box changes” fallback (S3-1)', async (t) => {
  const withBoxes: GstF5Return = {
    ...GST_F5_SG9A,
    issues: [{ ...GST_F5_SG9A.issues[1], boxes: [1, 4] }],
  };
  for (const lang of LANGS3) {
    const w = words(lang);
    const s = await sheet(GST_F5_SG9A, lang);
    const items = allNodes(s.one('gst-f5-issues')!).filter(
      (n) => n.tag === 'li'
    );
    const wordsOf = (li: TestNode) =>
      flat(
        allNodes(li).find((x) => x.props['data-test'] === 'gst-f5-issue-words')
      );
    const docOf = (li: TestNode) =>
      parts(
        allNodes(li).find((x) => x.props['data-test'] === 'gst-f5-issue-doc')
      );
    t.deepEqual(
      items.map((li) => [li.props['data-code'], wordsOf(li)]),
      [
        [
          'SRCA_S_CUSTOMER_NOT_REGISTERED',
          `${fill(w['gstF5.issue.caNotRegistered'], {
            party: 'Sample Phone Retail Pte. Ltd.',
          })} ${w['gstF5.issue.caNotRegisteredWhy']}`,
        ],
        [
          'SRCA_S_NOT_OVER_THRESHOLD',
          `${fill(w['gstF5.issue.caThreshold'], { value: NUM[lang].ca })} ${
            w['gstF5.issue.caThresholdWhyOption']
          }`,
        ],
      ],
      `${lang}: the fact, then the why; {value} in the reader’s number format`
    );
    t.notOk(
      items.some((li) => wordsOf(li).includes(w['gstF5.issue.noBox'])),
      `${lang}: never “${w['gstF5.issue.noBox']}”`
    );
    t.deepEqual(
      items.map((li) => docOf(li).split(' ')[0]),
      ['SINV-2026-0061', 'SINV-2026-0064'],
      `${lang}: each linked to its invoice`
    );
    s.unmount();
    const b = await sheet(withBoxes, lang);
    t.equal(
      flat(
        allNodes(b.one('gst-f5-issues')!).find(
          (x) => x.props['data-test'] === 'gst-f5-issue-words'
        )
      ).endsWith(
        fill(w['gstF5.issue.boxes'], {
          boxes: lang === 'en' ? '1 and 4' : lang === 'vi' ? '1 và 4' : '1 i 4',
        })
      ),
      true,
      `${lang}: a boxes line only when the view names boxes`
    );
    b.unmount();
  }
  t.end();
});

test('issue 120 SG9a part 2 (S3-2): the things to look at, counted with the state lines; “See them” scrolls to “To look at” and focuses it; not on paper', async (t) => {
  const many = (n: number): GstF5Return => ({
    ...GST_F5_SG9A,
    issues: Array.from({ length: n }, (_, i) => ({
      ...GST_F5_SG9A.issues[1],
      name: `SINV-2026-01${String(i).padStart(2, '0')}`,
    })),
  });
  const zero = await sheet(GST_F5_CLAIMABLE);
  t.equal(zero.one('gst-f5-issues-warning'), null, 'no issues: no line');
  zero.unmount();
  const unregistered = await sheet({
    ...GST_F5_UNREGISTERED,
    issues: GST_F5_SG9A.issues,
  });
  t.equal(
    unregistered.one('gst-f5-issues-warning'),
    null,
    'no GST registration number: no line (no list either)'
  );
  unregistered.unmount();
  const expected: Record<string, [number, string, string][]> = {
    en: [
      [1, '1 thing to look at before you file', 'See it'],
      [2, '2 things to look at before you file', 'See them'],
      [5, '5 things to look at before you file', 'See them'],
    ],
    vi: [
      [1, '1 mục cần xem trước khi nộp tờ khai', 'Xem'],
      [2, '2 mục cần xem trước khi nộp tờ khai', 'Xem'],
      [5, '5 mục cần xem trước khi nộp tờ khai', 'Xem'],
    ],
    pl: [
      [1, '1 sprawa do sprawdzenia przed złożeniem deklaracji', 'Zobacz'],
      [2, '2 sprawy do sprawdzenia przed złożeniem deklaracji', 'Zobacz'],
      [5, '5 spraw do sprawdzenia przed złożeniem deklaracji', 'Zobacz'],
    ],
  };
  for (const lang of LANGS3)
    for (const [n, line, button] of expected[lang]) {
      const s = await sheet(many(n), lang);
      t.deepEqual(
        [
          flat(s.one('gst-f5-issues-warning')),
          s.text('gst-f5-to-issues'),
          onPaper(s.one('gst-f5-issues-warning')),
        ],
        [`${line} ${button}`, button, ''],
        `${lang}, ${n}: “${line}”, “${button}”; not on paper`
      );
      s.unmount();
    }
  const q = await sheet(GST_F5_QUARTER);
  t.equal(
    flat(q.one('gst-f5-issues-warning')),
    '2 things to look at before you file See them',
    'the lines with no GST code are not counted here (they have their own line): a discount and the ledger'
  );
  t.ok(
    q.before('gst-f5-uncoded-warning', 'gst-f5-issues-warning'),
    'after the uncoded line, with the state lines'
  );
  // The button: the heading scrolled to and focused, as toUncoded.
  const heading = allNodes(q.root).find(
    (n) => n.tag === 'h2' && n.props.id === 'gst-f5-issues-title'
  );
  t.equal(flat(heading), en()['gstF5.issuesTitle'], '“To look at” has the id');
  const g = globalThis as Any;
  const was = g.document;
  const calls: string[] = [];
  const attrs: Record<string, string> = {};
  const fake = {
    tagName: 'H2',
    hasAttribute: (k: string) => k in attrs,
    setAttribute: (k: string, v: string) => void (attrs[k] = v),
    focus: () => void calls.push('focus'),
    scrollIntoView: (o: Any) => void calls.push(`scroll ${o?.block}`),
  };
  g.document = {
    ...(was ?? {}),
    getElementById: (id: string) =>
      id === 'gst-f5-issues-title' ? fake : null,
    querySelector: (sel: string) =>
      sel === '#gst-f5-issues-title' ? fake : null,
  };
  try {
    await (q.one('gst-f5-to-issues')!.props.onClick as () => Promise<void>)();
    await new Promise((r) => setTimeout(r, 5));
  } finally {
    g.document = was;
  }
  t.deepEqual(
    [calls, attrs.tabindex],
    [['scroll start', 'focus'], '-1'],
    'scrolled to and focused (tabindex -1)'
  );
  t.ok(
    String(q.one('gst-f5-to-issues')?.props.class)
      .split(/\s+/)
      .includes('gst-f5-no-print'),
    'the button is not printed'
  );
  q.unmount();
  t.end();
});

test('issue 120 SG9a part 2: the F5 page’s new words in en, vi and pl, as the ask, the InvoiceNow note and Product/UX give them', (t) => {
  const table: Record<string, [string, string, string]> = {
    'gstF5.notFromBooksNote': [
      'Pacioli fills Boxes 1 to 9, 13 and 17 from the books. Boxes 10 to 12, 14 to 16 and 18 to 21 aren’t in the books, so they are muted: answer them yourself, or ask your accountant.',
      'Pacioli điền ô 1 đến 9, ô 13 và ô 17 từ sổ sách. Ô 10 đến 12, 14 đến 16 và 18 đến 21 không có trong sổ sách nên được làm mờ: bạn tự trả lời, hoặc hỏi kế toán.',
      'Pacioli wypełnia z ksiąg pola od 1 do 9, pole 13 i pole 17. Pól od 10 do 12, od 14 do 16 i od 18 do 21 nie ma w księgach, więc są wyszarzone: odpowiedz na nie sam albo zapytaj księgowego.',
    ],
    'gstF5.tieIntro': [
      'Boxes 6 and 7 are the GST accounts’ movements in the period. Each is checked against the GST on the invoice lines that charge it: SR or SRLVG on sales, TX on purchases.',
      'Ô 6 và 7 là số phát sinh của các tài khoản GST trong kỳ. Mỗi ô được đối chiếu với GST trên các dòng hóa đơn có tính GST: SR hoặc SRLVG khi bán, TX khi mua.',
      'Pola 6 i 7 to obroty kont GST w okresie. Każde porównano z GST na wierszach faktur naliczających GST: SR lub SRLVG przy sprzedaży, TX przy zakupie.',
    ],
    'gstF5.tie.boxCode': [
      'Box {box} · {code}',
      'Ô {box} · {code}',
      'Pole {box} · {code}',
    ],
    'gstF5.box17.yesValue': ['Yes · {value}', 'Có · {value}', 'Tak · {value}'],
    'gstF5.box17.no': ['No', 'Không', 'Nie'],
    'gstF5.issue.caNotRegistered': [
      'Coded SRCA-S (customer accounting), but the customer {party} has no GST registration number.',
      'Mã SRCA-S (bên mua kê khai), nhưng khách hàng {party} chưa có mã số đăng ký GST.',
      'Kod SRCA-S (rozliczenie przez nabywcę), ale klient {party} nie ma numeru rejestracyjnego GST.',
    ],
    'gstF5.issue.caNotRegisteredWhy': [
      'IRAS applies customer accounting only to a GST-registered customer; a sale to anyone else is standard-rated (SR). Check the customer’s number, or ask your accountant about the code.',
      'IRAS chỉ áp dụng cơ chế bên mua kê khai khi khách hàng đã đăng ký GST; bán cho người khác thì chịu thuế suất tiêu chuẩn (SR). Hãy kiểm tra mã số của khách hàng, hoặc hỏi kế toán về mã thuế.',
      'IRAS stosuje rozliczenie przez nabywcę tylko wobec klienta zarejestrowanego jako podatnik GST; sprzedaż komukolwiek innemu podlega stawce podstawowej (SR). Sprawdź numer klienta albo zapytaj księgowego o kod.',
    ],
    'gstF5.issue.caThreshold': [
      'Its customer-accounting lines come to {value} before GST: S$10,000 or less.',
      'Các dòng theo cơ chế bên mua kê khai có tổng {value} trước GST: không quá 10.000 SGD.',
      'Wiersze objęte rozliczeniem przez nabywcę wynoszą {value} przed GST: nie więcej niż 10 000 SGD.',
    ],
    // Sweep 4b (the lead's L25): IRAS's §9.3.3 option in full, as the agent's words.
    'gstF5.issue.caThresholdWhyOption': [
      'IRAS applies customer accounting above S$10,000, unless the supplier applies it to that customer regardless of value under IRAS’s option, with a written agreement jointly notified to the Comptroller and the yearly conditions met. Check the code with your accountant.',
      'IRAS áp dụng cơ chế bên mua kê khai khi giá trị trên 10.000 SGD, trừ khi bên bán chọn áp dụng cho khách hàng đó bất kể giá trị theo phương án IRAS cho phép, có thỏa thuận bằng văn bản được hai bên cùng thông báo cho Comptroller of GST của IRAS và đáp ứng các điều kiện hằng năm. Hãy kiểm tra mã thuế với kế toán.',
      'IRAS stosuje rozliczenie przez nabywcę powyżej 10 000 SGD, chyba że sprzedawca obejmuje nim tego klienta bez względu na wartość w ramach opcji IRAS, na podstawie pisemnej umowy, którą strony wspólnie zgłosiły Comptrollerowi GST w IRAS, i przy spełnieniu corocznych warunków. Sprawdź kod z księgowym.',
    ],
    'gstF5.invoiceNow.title': ['InvoiceNow', 'InvoiceNow', 'InvoiceNow'],
    'gstF5.invoiceNow.body': [
      'A company that registered for GST voluntarily on or after 1 April 2026 (a newly incorporated company: on or after 1 November 2025) must send its invoice data to IRAS through InvoiceNow. Pacioli doesn’t send invoice data, so such a company needs an InvoiceNow-Ready Solution beside Pacioli. Other GST-registered businesses join from 1 April 2028 or later, by size.',
      'Công ty đăng ký GST tự nguyện từ ngày 1/4/2026 (công ty mới thành lập: từ ngày 1/11/2025) phải gửi dữ liệu hóa đơn cho IRAS qua InvoiceNow. Pacioli không gửi dữ liệu hóa đơn, nên công ty đó cần dùng một InvoiceNow-Ready Solution bên cạnh Pacioli. Các doanh nghiệp đã đăng ký GST khác sẽ áp dụng từ ngày 1/4/2028 trở đi, tùy theo quy mô.',
      'Firma, która dobrowolnie zarejestrowała się jako podatnik GST od 1 kwietnia 2026 r. (nowo założona spółka: od 1 listopada 2025 r.), musi przesyłać dane faktur do IRAS przez InvoiceNow. Pacioli nie wysyła danych faktur, więc taka firma potrzebuje rozwiązania InvoiceNow-Ready obok Pacioli. Pozostali podatnicy GST dołączą od 1 kwietnia 2028 r. lub później, zależnie od wielkości.',
    ],
  };
  for (const [i, lang] of LANGS3.entries())
    t.deepEqual(
      Object.keys(table).map((k) => words(lang)[k]),
      Object.values(table).map((v) => v[i]),
      `${lang}: the words as given`
    );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 SG9b: Box 14 (reverse charge), as Box 17                  */
/* ------------------------------------------------------------------ */

/** Box 14's value in each language, as the sheet formats it. */
const NUM14 = {
  en: { b14: '2,000' },
  vi: { b14: '2.000' },
  pl: { b14: '2000' },
};
/** GST_F5_SG9B with Box 14 "no": the template, no TXRC-TS line. */
const SG9B_NO: GstF5Return = {
  ...GST_F5_SG9B,
  boxes: GST_F5_SG9B.boxes.map((b) =>
    b.box === 14 ? { ...b, answer: 'no', toEnter: null, exact: null } : b
  ),
};

test('issue 120 SG9b: Box 14 “Yes · {value}” with the books line, “No” alone, or not from the books; in en, vi and pl; on paper', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    const s = await sheet(GST_F5_SG9B, lang);
    const books = fill(w['gstF5.fromBooks'], {
      amount: amt('2000.00', 'SGD'),
    });
    t.deepEqual(
      [
        row(s.root, 14)!.props['data-from-books'],
        row(s.root, 14)!.props.class || null,
        cell(s.root, 14, 'figure'),
        cell(s.root, 14, 'in-books'),
      ],
      [
        'true',
        null,
        fill(w['gstF5.box17.yesValue'], { value: NUM14[lang].b14 }),
        books,
      ],
      `${lang}: a TXRC-TS line: Box 14 “${fill(w['gstF5.box17.yesValue'], {
        value: NUM14[lang].b14,
      })}”, the books’ line under it, not muted`
    );
    t.ok(
      onPaper(row(s.root, 14)).includes(
        fill(w['gstF5.box17.yesValue'], { value: NUM14[lang].b14 })
      ),
      `${lang}: on paper`
    );
    s.unmount();
    const no = await sheet(SG9B_NO, lang);
    t.deepEqual(
      [
        row(no.root, 14)!.props['data-from-books'],
        cell(no.root, 14, 'figure'),
        cell(no.root, 14, 'in-books'),
      ],
      ['true', w['gstF5.box17.no'], ''],
      `${lang}: the template, no TXRC-TS line: “${w['gstF5.box17.no']}”, nothing under it`
    );
    no.unmount();
    const none = await sheet(GST_F5_QUARTER, lang);
    t.deepEqual(
      [
        row(none.root, 14)!.props['data-from-books'],
        row(none.root, 14)!.props.class,
        cell(none.root, 14, 'figure'),
      ],
      ['false', 'text-text-muted', w['gstF5.notFromBooks']],
      `${lang}: no TXRC-TS template: Box 14 not from the books, muted`
    );
    none.unmount();
  }
  // Only a debit note: yes, a negative value, as the view gives it.
  const debit: GstF5Return = {
    ...GST_F5_SG9B,
    boxes: GST_F5_SG9B.boxes.map((b) =>
      b.box === 14 ? { ...b, toEnter: '-2000', exact: '-2000.00' } : b
    ),
  };
  const d = await sheet(debit);
  t.deepEqual(
    [cell(d.root, 14, 'figure'), cell(d.root, 14, 'in-books')],
    [
      `Yes · ${formatAmount('-2000', 0, 'en')}`,
      `from ${amt('-2000.00', 'SGD')} in the books`,
    ],
    'only a debit note: “Yes” with its negative value'
  );
  d.unmount();
  t.end();
});

test('issue 120 SG9b: the muted note leaves Box 14 out when the view fills it, in en, vi and pl; the muted rows the same', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    for (const [ret, key, muted] of [
      [
        GST_F5_SG9B,
        'gstF5.notFromBooksNote14',
        [10, 11, 12, 15, 16, 18, 19, 20, 21],
      ],
      [
        SG9B_NO,
        'gstF5.notFromBooksNote14',
        [10, 11, 12, 15, 16, 18, 19, 20, 21],
      ],
      [
        GST_F5_QUARTER,
        'gstF5.notFromBooksNote',
        [10, 11, 12, 14, 15, 16, 18, 19, 20, 21],
      ],
    ] as const) {
      const s = await sheet(ret, lang);
      t.deepEqual(
        [
          s.text('gst-f5-not-from-books'),
          rows(s.root)
            .filter((n) => n.props['data-from-books'] === 'false')
            .map((n) => n.props['data-box']),
        ],
        [w[key], [...muted]],
        `${lang}, ${
          ret === GST_F5_QUARTER
            ? 'no TXRC-TS template'
            : `Box 14 ${ret === SG9B_NO ? 'no' : 'yes'}`
        }: ${key}`
      );
      s.unmount();
    }
  }
  t.end();
});

test('issue 120 SG9b: the CSV: Box 14’s answer in words in its label, its value in the figure cell (empty for No); not from the books without the template', async (t) => {
  for (const lang of LANGS3) {
    const w = words(lang);
    const label14 = lang === 'en' ? GST_F5_BOX_LABELS[14] : w['gstF5.box.14'];
    for (const [ret, expected, what] of [
      [
        GST_F5_SG9B,
        ['14', `${label14} (${w['gstF5.box17.yes']})`, '2000', '2000.00'],
        'yes',
      ],
      [SG9B_NO, ['14', `${label14} (${w['gstF5.box17.no']})`, '', ''], 'no'],
      [GST_F5_QUARTER, ['14', label14, w['gstF5.notFromBooks'], ''], 'none'],
    ] as const) {
      asOwner(lang);
      saved = [];
      const page = await mountPage(PAGE, {
        route: '/gst-f5-return?from=2026-08-01&to=2026-10-31',
        mocks: mocks(answerWith(ret)),
      });
      await page.click('csv');
      const csv = parseCsv(saved[0]?.text ?? '');
      t.deepEqual(
        [csv.find((r) => r[0] === '14'), csv.find((r) => r[0] === '1')],
        [
          [...expected],
          [
            '1',
            lang === 'en' ? GST_F5_BOX_LABELS[1] : w['gstF5.box.1'],
            ret.boxes[0].toEnter,
            ret.boxes[0].exact,
          ],
        ],
        `${lang}, ${what}: Box 14 (Box 1 beside it, as the view gives it)`
      );
      page.unmount();
    }
  }
  asOwner();
  saved = [];
  t.end();
});

test('issue 120 SG9b (Product/UX S3-1): the tie header wraps only after a comma: each code its own unbreakable span, the box before the first, joined by ", "; the account on one line', async (t) => {
  for (const [ret, heads] of [
    [
      GST_F5_SG9B,
      [
        ['GST-Output', ['Box 6 · SR', 'SRLVG', 'TXCA', 'TXRC-TS']],
        ['GST-Input', ['Box 7 · TX', 'TXCA', 'TXRC-TS']],
      ],
    ],
    [
      GST_F5_SG9A,
      [
        ['GST-Output', ['Box 6 · SR', 'SRLVG']],
        ['GST-Input', ['Box 7 · TX']],
      ],
    ],
  ] as const) {
    const s = await sheet(ret);
    const ths = allNodes(s.one('gst-f5-tie-table')!)
      .filter((n) => n.tag === 'th' && n.props.scope === 'col')
      .slice(1);
    for (const [i, th] of ths.entries()) {
      const [account, codes] = heads[i];
      const byTest = (id: string) =>
        allNodes(th).filter((n) => n.props['data-test'] === id);
      const [acc] = byTest('tie-account');
      const [line] = byTest('tie-codes');
      const spans = byTest('tie-code');
      const classes = (n: TestNode) => String(n.props.class).split(/\s+/);
      t.deepEqual(
        [
          textOf(acc),
          classes(acc).includes('whitespace-nowrap'),
          classes(line).includes('whitespace-normal'),
          spans.map((n) => textOf(n)),
          spans.every((n) => classes(n).includes('whitespace-nowrap')),
          line.children
            .filter((n) => n.kind === 'text' && n.text !== '')
            .map((n) => n.text),
          textOf(line),
        ],
        [
          account,
          true,
          true,
          [...codes],
          true,
          codes.slice(1).map(() => ', '),
          codes.join(', '),
        ],
        `${account}, ${codes.length} codes: the account unbreakable; the line may wrap (th.num is nowrap), each code not; ", " between`
      );
    }
    s.unmount();
  }
  t.end();
});

test('issue 120 SG9b (Product/UX S4-1 A): the tie names TXCA and TXRC-TS only as the view does; the intro adds their sentence, naming the codes the company has, in en, vi and pl, or nothing', async (t) => {
  const BOTH = {
    en: 'TXCA and TXRC-TS',
    vi: 'TXCA và TXRC-TS',
    pl: 'TXCA i TXRC-TS',
  };
  for (const lang of LANGS3) {
    const w = words(lang);
    for (const [ret, codes, what] of [
      [GST_F5_SG9B, BOTH[lang], 'both templates'],
      [GST_F5_QUARTER, 'TXCA', 'TXCA only (set up since SG9b)'],
      [GST_F5_SG9A, null, 'neither (set up before SG9b)'],
    ] as const) {
      const s = await sheet(ret, lang);
      t.deepEqual(
        [
          s.text('gst-f5-tie-intro'),
          s.byTest('gst-f5-tie-intro-two-sided').length,
        ],
        codes
          ? [
              `${w['gstF5.tieIntro']} ${fill(w['gstF5.tieIntroTwoSided'], {
                codes,
              })}`,
              1,
            ]
          : [w['gstF5.tieIntro'], 0],
        `${lang}, ${what}`
      );
      s.unmount();
    }
  }
  t.end();
});

test('issue 120 SG9b: the F5 page’s new words in en, vi and pl', (t) => {
  const table: Record<string, [string, string, string]> = {
    'gstF5.notFromBooksNote14': [
      'Pacioli fills Boxes 1 to 9, 13, 14 and 17 from the books. Boxes 10 to 12, 15, 16 and 18 to 21 aren’t in the books, so they are muted: answer them yourself, or ask your accountant.',
      'Pacioli điền ô 1 đến 9, ô 13, ô 14 và ô 17 từ sổ sách. Ô 10 đến 12, 15, 16 và 18 đến 21 không có trong sổ sách nên được làm mờ: bạn tự trả lời, hoặc hỏi kế toán.',
      'Pacioli wypełnia z ksiąg pola od 1 do 9, pole 13, pole 14 i pole 17. Pól od 10 do 12, pól 15 i 16 oraz od 18 do 21 nie ma w księgach, więc są wyszarzone: odpowiedz na nie sam albo zapytaj księgowego.',
    ],
    'gstF5.tieIntroTwoSided': [
      '{codes} purchases are in both: the GST to pay in Box 6, the same GST to claim in Box 7.',
      'Dòng mua {codes} có ở cả hai: GST phải nộp ở ô 6, cùng số GST được khấu trừ ở ô 7.',
      'Zakupy na {codes} są w obu: GST do zapłaty w polu 6, ten sam GST do odliczenia w polu 7.',
    ],
  };
  for (const [i, lang] of LANGS3.entries())
    t.deepEqual(
      Object.keys(table).map((k) => words(lang)[k]),
      Object.values(table).map((v) => v[i]),
      `${lang}: the words as given`
    );
  t.end();
});

test('issue 120 sweep-3a2 (the verifier’s S3-3): an own TXCA of another shape: its line says the template has an IRAS code’s name but not its rates and accounts; another template keeps its line; en, vi and pl', async (t) => {
  const [other, ...rest] = GST_F5_QUARTER.uncodedLines;
  const ret: GstF5Return = {
    ...GST_F5_QUARTER,
    uncodedLines: [
      other,
      { ...other, name: 'PINV-2026-0018', tax: 'TXCA', namedAsCode: true },
      ...rest,
    ],
  };
  const said: string[][] = [];
  for (const lang of LANGS3) {
    const root = await sheet(ret, lang);
    said.push(
      allNodes(root.root)
        .filter((n) => n.props['data-test'] === 'gst-f5-other-template')
        .map(flat)
    );
    root.unmount();
  }
  t.deepEqual(
    said,
    LANGS3.map((lang) => [
      fill(words(lang)['gstF5.uncoded.otherTemplate'], {
        tax: 'Own 0% (sample)',
      }),
      fill(words(lang)['gstF5.uncoded.namedAsCode'], { tax: 'TXCA' }),
    ]),
    'the own TXCA its own line, the other template as before, in each language'
  );
  t.deepEqual(
    LANGS3.map((lang) => words(lang)['gstF5.uncoded.namedAsCode']),
    [
      'Its tax template, {tax}, has an IRAS code’s name but isn’t set up as that code.',
      'Mẫu thuế của dòng này, {tax}, mang tên một mã của IRAS nhưng không được thiết lập như mã đó.',
      'Jego szablon podatkowy, {tax}, ma nazwę kodu IRAS, ale nie jest ustawiony jak ten kod.',
    ],
    'the words as given'
  );
  t.end();
});

/*
 * Task ga9 (issue 169; Product/UX ga9 answer 1 §1–§3; lead's controls 5
 * and 6): GST F5 on the Report template.
 */
const Q = '/gst-f5-return?from=2026-08-01&to=2026-10-31';
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
const nowrap = (n: TestNode | null | undefined) =>
  n
    ? allNodes(n)
        .filter((x) => /\bwhitespace-nowrap\b/.test(String(x.props.class)))
        .map(flat)
    : [];
const drainGa9 = async () => {
  for (let i = 0; i < 8; i++) await settle(2);
};

test('task ga9 GST F5: PageHeader (the title, its dates the second line, Back), the controls, the preview, StateBlock, the filing card after it', async (t) => {
  asOwner('en');
  reads = [];
  const page = await mountPage(PAGE, { route: Q, mocks: mocks(answerWith()) });
  try {
    await drainGa9();
    const h1s = allNodes(page.root).filter((n) => n.tag === 'h1');
    t.equal(h1s.length, 1, 'one h1');
    t.ok(
      allNodes(page.root).some(
        (n) =>
          n.props.class === 'ui-page-header' && allNodes(n).includes(h1s[0])
      ),
      'PageHeader’s'
    );
    t.equal(
      parts(h1s[0]),
      `${en()['gstF5.title']} ${dateRange('2026-08-01', '2026-10-31')}`,
      'the title, then the period’s dates'
    );
    t.ok(
      allNodes(h1s[0]).includes(page.one('gst-f5-dates')!),
      'the dates in the h1: heard on arrival'
    );
    t.deepEqual(
      nowrap(page.one('gst-f5-dates')),
      [day('2026-08-01'), `– ${day('2026-10-31')}`],
      'each date whole: a break only between them'
    );
    t.equal(page.one('page-back')?.props.href, '/reports', 'Back to Reports');
    t.ok(page.before('page-back', 'gst-f5-controls'), 'the header first');
    t.ok(
      page.before('gst-f5-controls', 'gst-f5-preview') &&
        page.before('gst-f5-preview', 'gst-f5-state'),
      'the controls, the preview, then StateBlock'
    );
    t.equal(
      page.one('gst-f5-preview')?.props['data-level'],
      'attention',
      'the preview an attention Notice'
    );
    t.deepEqual(stateOf(page.root), ['ready'], 'ready');
    t.ok(
      allNodes(page.one('gst-f5-state')!).includes(page.one('gst-f5-sheet')!),
      'the sheet in StateBlock'
    );
    t.ok(page.one('tax-filing'), 'the filing card');
    t.notOk(
      allNodes(page.one('gst-f5-state')!).includes(page.one('tax-filing')!),
      'outside StateBlock, after it'
    );
    t.ok(page.before('gst-f5-state', 'tax-filing'), 'under the return');
    t.notOk(
      /\bmax-w-5xl\b/.test(String(page.one('gst-f5-return')?.props.class)),
      'its width the shell’s (full)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('task ga9 GST F5 (§1): Print, then Download CSV, in the header’s actions, only for a registered return', async (t) => {
  asOwner('en');
  const page = await mountPage(PAGE, { route: Q, mocks: mocks(answerWith()) });
  try {
    await drainGa9();
    const actions = allNodes(page.root).find(
      (n) => n.props.class === 'ui-page-header-actions'
    );
    const inActions = (id: string) =>
      !!actions && allNodes(actions).some((n) => n.props['data-test'] === id);
    t.ok(inActions('gst-f5-print') && inActions('csv'), 'both in the actions');
    t.ok(page.before('gst-f5-print', 'csv'), 'Print first, then the CSV');
    t.notOk(
      allNodes(page.one('gst-f5-controls')!).some((n) =>
        ['gst-f5-print', 'csv'].includes(String(n.props['data-test']))
      ),
      'not in the controls row'
    );
  } finally {
    page.unmount();
  }
  for (const [what, answer] of [
    ['not registered', answerWith(GST_F5_UNREGISTERED)],
    ['before 2024', () => refusal()],
    ['a failed read', () => new ApiError(500, 'INTERNAL', 'synthetic', null)],
  ] as [string, (q: Record<string, unknown>) => unknown][]) {
    const p = await mountPage(PAGE, { route: Q, mocks: mocks(answer) });
    try {
      await drainGa9();
      t.notOk(
        p.one('gst-f5-print') || p.one('csv'),
        `${what}: no Print or CSV`
      );
      t.notOk(
        allNodes(p.root).some(
          (n) => n.props.class === 'ui-page-header-actions'
        ),
        `${what}: no empty actions`
      );
    } finally {
      p.unmount();
    }
  }
  t.end();
});

test('task ga9 GST F5 (§3): the refusals are StateBlock’s empty state without Try again; a failed read its error with Try again', async (t) => {
  asOwner('en');
  for (const [key, err] of [
    ['gstF5.refused.before2024', refusal()],
    [
      'gstF5.refused.notSingapore',
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
        reason: 'GST_F5_NOT_SINGAPORE',
      }),
    ],
  ] as [string, ApiError][]) {
    const p = await mountPage(PAGE, { route: Q, mocks: mocks(() => err) });
    try {
      await drainGa9();
      t.deepEqual(stateOf(p.root), ['empty'], `${key}: empty`);
      t.equal(p.text('gst-f5-refused'), en()[key], `${key}: its sentence`);
      t.notOk(p.one('state-retry'), `${key}: no Try again`);
      t.ok(p.one('gst-f5-controls'), `${key}: the controls stay above`);
      t.ok(p.one('tax-filing'), `${key}: the filing card stays`);
    } finally {
      p.unmount();
    }
  }
  let fail = true;
  reads = [];
  const p = await mountPage(PAGE, {
    route: Q,
    mocks: mocks((q) =>
      fail
        ? new ApiError(500, 'INTERNAL', 'synthetic failure', null)
        : answerWith()(q)
    ),
  });
  try {
    await drainGa9();
    t.deepEqual(stateOf(p.root), ['error'], 'a failed read: the error');
    t.ok(p.one('tax-filing'), 'the filing card stays: not the return’s');
    fail = false;
    await p.click('state-retry');
    await drainGa9();
    t.equal(reads.length, 2, 'Try again reads again');
    t.deepEqual(stateOf(p.root), ['ready'], 'and the return is there');
  } finally {
    p.unmount();
  }
  t.end();
});

test('task ga9 GST F5 (§2): a new period: its dates and the sheet change together; an old answer is never drawn under new dates', async (t) => {
  asOwner('en');
  reads = [];
  let hold: ((v: unknown) => void) | null = null;
  const page = await mountPage(PAGE, {
    route: Q,
    mocks: mocks((q) =>
      String(q.fromDate) === '2026-08-01'
        ? answerWith()(q)
        : new Promise((r) => {
            hold = () => r(answerWith()(q));
          })
    ),
  });
  try {
    await drainGa9();
    t.deepEqual(stateOf(page.root), ['ready'], 'Aug–Oct shown');
    await page.push('/gst-f5-return?from=2026-11-01&to=2027-01-31');
    await drainGa9();
    t.equal(
      flat(page.one('gst-f5-dates')),
      dateRange('2026-11-01', '2027-01-31'),
      'the new dates'
    );
    t.notOk(page.one('gst-f5-sheet'), 'no sheet under them while it reads');
    t.deepEqual(stateOf(page.root), ['loading'], 'loading');
    t.notOk(page.one('gst-f5-print'), 'nothing to print meanwhile');
    (hold as unknown as () => void)();
    await drainGa9();
    t.deepEqual(stateOf(page.root), ['ready'], 'read: ready');
    t.ok(page.one('gst-f5-sheet'), 'the new period’s sheet');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 120 SG7: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
