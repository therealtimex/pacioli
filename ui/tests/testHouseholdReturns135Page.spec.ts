/**
 * issue 135 (task hh3): the Household page's returns card, on synthetic
 * samples dumped from the server (ui/gallery/sample/householdReturns.ts;
 * shared rule 9: fake bank numbers), the server mocked. Product/UX hh3 ask 1:
 * - the list: one row per return, the opened one marked (aria-current),
 *   the next one due the only mark, nothing "late"; 01/BK-STK says when
 *   details are missing; the line for periods with no return of their own;
 * - the opened return: its heading, the header list (the tax code, or "Not
 *   set" with the owner's link), the box codes in the heads (wrapping), the
 *   row number in the group cell, the crossing note above the table, the
 *   leasing note under row 1.3, the agents' line under it, [12]/[13] as one
 *   line, the tie failing said with the figures kept, PIT "—" on taxable
 *   income, the "not worked out" disclosure (aria-expanded), the reading
 *   last;
 * - 01/TKN-CNKD: revenue only, agents on [10], the given-back block;
 * - the bank list: whole numbers for the owner, the last four for others,
 *   who entered each row; no Bank account: one line;
 * - the year shown after the table's last year (S2-2);
 * - the page: `?return=` in the address, read once more, F5 keeps it;
 * - the words in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { translate } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { amt, wholeParts } from '../src/lib/format';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import { TAX_CARD_CROSSING } from '../gallery/sample/householdTax';
import {
  RETURNS_AFTER_TABLE,
  RETURNS_BANK,
  RETURNS_BANK_VIEWER,
  RETURNS_BEFORE,
  RETURNS_CROSSING,
  RETURNS_INCOME_Q3,
  RETURNS_NEXT,
  RETURNS_NO_QTT,
  RETURNS_QTT,
  RETURNS_QTT_CASH,
  RETURNS_QTT_LOSS,
  RETURNS_REFUND,
  RETURNS_UNDER,
} from '../gallery/sample/householdReturns';
import {
  EXEMPT,
  QTT_EXEMPT,
  QTT_SMALL_20,
  QTT_SMALL_BLOCK,
  REFUND_SMALL_BOTH,
  REFUND_SMALL_PIT,
} from '../gallery/sample/householdReturnsVn8';
import type {
  CnkdReturn,
  HouseholdReturnsCard,
} from '../src/lib/householdReturns';
import {
  citedParts,
  citedSentence,
  openedTakesFocus,
} from '../src/lib/householdReturns';
import type { HouseholdView } from '../src/lib/household';
import { wordsIn } from '../src/lib/household';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const CARD = path.join(src, 'components/HouseholdReturnsCard.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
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
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-hkd', name: 'Quán Thử (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Quán Thử 135',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const fill = (s: string, v: Record<string, string>) =>
  Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(x), s);
/** task hh6: text without a book code's word joiners (U+2060). */
const plain = (s: string | null | undefined) =>
  (s ?? '').replace(/\u2060/g, '');
// task hh6: a book's code carries word joiners (U+2060); read without them.
const flat = (n: TestNode | null | undefined) =>
  n
    ? textOf(n)
        .replace(/\u2060/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
const money = (v: string) => amt(v, 'VND');
/**
 * Task ga8 (issue 169): a value kept whole by a nowrap span (WholeText),
 * with no word joiner left in what the node shows.
 */
const wholeIn = (n: TestNode | null | undefined, value: string) =>
  !!n &&
  !/\u2060/.test(textOf(n)) &&
  allNodes(n).some(
    (x) =>
      String(x.props.class ?? '')
        .split(/\s+/)
        .includes('whitespace-nowrap') && textOf(x) === value
  );
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
function mocks(answer: (q: Record<string, unknown>) => unknown = () => ({})) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      return answer(query);
    },
    setApprovalSettings: async () => ({ settings: {}, changed: true }),
    bookPdf: async () => ({ bytes: new Uint8Array(), fileName: 'x.pdf' }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}

const emitted: string[] = [];
async function card(
  c: HouseholdReturnsCard,
  more: { canEdit?: boolean; lang?: Lang } = {}
) {
  asOwner(more.lang ?? 'en');
  emitted.length = 0;
  return mountPage(CARD, {
    route: '/household',
    props: {
      card: c,
      canEdit: more.canEdit ?? true,
      onGroups: () => emitted.push('groups'),
      onOpen: (k: string) => emitted.push(`open:${k}`),
    },
    mocks: mocks(),
  });
}

test('issue 135 1: the list: the opened row marked, only the next one due marked, nothing late; missing bank details said', async (t) => {
  const c = await card(RETURNS_CROSSING);
  t.equal(
    c.text('household-returns-heading'),
    fill(en()['householdReturns.title'], { year: '2026' }),
    'the heading names the year and says preview'
  );
  const rows = c.byTest('household-returns-entry');
  t.deepEqual(
    rows.map((r) => [r.props['data-form'], r.props['data-when']]),
    [
      ['01/BK-STK', 'past'],
      ['01/CNKD', 'past'],
      ['01/CNKD', 'next'],
    ],
    'one row per return, in due order'
  );
  t.deepEqual(
    c
      .byTest('household-returns-open')
      .map((a) => a.props['aria-current'] ?? null),
    [null, 'true', null],
    'the opened return marked (aria-current)'
  );
  t.equal(
    c.byTest('household-returns-next').length,
    1,
    'only the next one due is marked'
  );
  t.notOk(
    /late|overdue|quá hạn/i.test(flat(c.one('household-returns-list'))),
    'nothing reads late'
  );
  t.equal(
    c.text('household-returns-bank-missing'),
    fill(en()['householdReturns.bankMissing'], { n: '2' }),
    'the 01/BK-STK row says details are missing'
  );
  t.equal(
    c.text('household-returns-no-early'),
    fill(en()['householdReturns.noEarlyReturn'], { period: 'Q3 2026' }),
    'the periods before the crossing: one muted line'
  );
  c.unmount();
  t.end();
});

test('issue 135 2: the crossing quarter opened: codes in the heads, row number in the group cell, notes where they apply, reading last', async (t) => {
  const c = await card(RETURNS_CROSSING);
  t.equal(
    c.text('household-returns-opened-heading'),
    '01/CNKD · Q3 2026',
    'its heading names form and period'
  );
  t.equal(
    c.one('household-returns-opened-heading')?.props.tabindex,
    '-1',
    'the heading can take focus'
  );
  t.ok(
    c.text('household-returns-tax-code').includes('0000000135'),
    'the tax code'
  );
  const table = flat(c.one('household-returns-cnkd'));
  for (const code of ['[11]', '[14]', '[15]', '[16]', '[17]'])
    t.ok(table.includes(code), `the head carries ${code}`);
  t.notOk(table.includes('[12]'), '[12] is not a column');
  t.deepEqual(
    c.byTest('household-returns-cnkd-row').map((r) => r.props['data-row']),
    ['1.1', '1.3', '1.4'],
    'rows 1.1, 1.3 and 1.4'
  );
  t.ok(
    flat(c.byTest('household-returns-cnkd-row')[0]).startsWith(
      '1.1 Selling goods (a)'
    ),
    'the row number in the group cell'
  );
  const row11 = flat(c.byTest('household-returns-cnkd-row')[0]);
  for (const v of ['800000000.00', '8000000.00', '630000000.00', '850000.00'])
    t.ok(row11.includes(money(v)), `row 1.1 shows ${money(v)}`);
  t.ok(
    c.before('household-returns-note', 'household-returns-cnkd') &&
      c.byTest('household-returns-note')[0].props['data-key'] ===
        'crossingSpan',
    'the crossing note directly above the table'
  );
  t.ok(
    c.before('household-returns-leasing', 'household-returns-cnkd-total'),
    'the leasing note under row 1.3, inside the table'
  );
  t.ok(
    c.text('household-returns-zeros').includes('[12]') &&
      c.text('household-returns-zeros').includes('[13]'),
    '[12] and [13] as one line'
  );
  const below = c
    .byTest('household-returns-note')
    .map((n) => n.props['data-key'])
    .slice(1);
  t.deepEqual(
    below,
    ['vatCut', 'agentsNoRow', 'allowanceLeft'],
    'under the table: agents (no row) and the allowance left'
  );
  t.ok(
    c.text('household-returns-no-group').length > 0,
    'revenue with no group: the attention'
  );
  await c.click('household-returns-groups');
  t.deepEqual(emitted, ['groups'], 'the owner is sent to the tax card');
  const toggle = c.one('household-returns-not-covered-toggle');
  t.equal(toggle?.props['aria-expanded'], 'false', 'the disclosure closed');
  await c.click('household-returns-not-covered-toggle');
  t.equal(
    c.one('household-returns-not-covered-toggle')?.props['aria-expanded'],
    'true',
    'opened, focus kept on its button'
  );
  t.ok(
    c.before('household-returns-opened', 'household-returns-reading'),
    'the reading last'
  );
  c.unmount();
  t.end();
});

test("issue 135 (hh6 item 7, Product/UX S2): 01/CNKD's group column keeps 7.5 rem from 768 px; cards below", async (t) => {
  const c = await card(RETURNS_CROSSING);
  const table = c.one('household-returns-cnkd')!;
  const cls = (n: TestNode) => String(n.props.class ?? '');
  t.ok(
    /\btbl-cards-md\b/.test(cls(table)) && !/tbl-cards-wide/.test(cls(table)),
    'cards up to 767 px (tbl-cards-md), not only up to 639'
  );
  const rows: TestNode[] = [];
  const walk = (n: TestNode) => {
    if (n.kind === 'element' && n.tag === 'tr') rows.push(n);
    n.children.forEach(walk);
  };
  walk(table);
  t.ok(rows.length >= 3, `rows: ${rows.length}`);
  // A note row spans the table (colspan): not a column.
  const firsts = rows
    .map((r) => r.children.find((x) => x.kind === 'element')!)
    .filter((cell) => cell.props.colspan === undefined);
  t.ok(
    firsts.length >= 3 &&
      firsts.every((cell) => /\bhh-ret-group\b/.test(cls(cell))),
    "every row's first cell (the head, each group, the totals) is the group column"
  );
  // The rule itself, so the crushed column can't come back unseen.
  const sfc = fs.readFileSync(CARD, 'utf8');
  t.ok(
    /@media \(min-width: 768px\) \{\s*\.hh-ret-group \{\s*min-width: 7\.5rem;/.test(
      sfc
    ),
    'from 768 px the group column is at least 7.5 rem (120 px)'
  );
  t.ok(
    /\.hh-ret-cnkd thead th \{\s*overflow-wrap: break-word;/.test(sfc) &&
      /\bhh-ret-cnkd\b/.test(cls(table)),
    'and the figure headings keep whole words (Product/UX hh6 ask 1 S3-1)'
  );
});

test('issue 135 3: a named approver or a viewer: the facts, no links; the tax code not set', async (t) => {
  const noCode: HouseholdReturnsCard = {
    ...RETURNS_CROSSING,
    opened: {
      ...(RETURNS_CROSSING.opened as CnkdReturn),
      header: {
        ...(RETURNS_CROSSING.opened as CnkdReturn).header,
        taxCode: null,
      },
    },
  };
  const o = await card(noCode);
  t.ok(
    o
      .text('household-returns-tax-code')
      .startsWith(en()['householdReturns.notSet']),
    '"Not set"'
  );
  t.equal(
    String(o.one('household-returns-tax-code-link')?.props.href ?? ''),
    '/settings?focus=company-tax',
    'the owner: a link to the tax-code row in Settings (set3 focus=company-tax)'
  );
  o.unmount();
  const v = await card(noCode, { canEdit: false });
  t.notOk(v.one('household-returns-tax-code-link'), 'others: no link');
  t.notOk(v.one('household-returns-groups'), 'others: no groups link');
  t.ok(v.one('household-returns-no-group'), 'the fact still said');
  v.unmount();
  t.end();
});

test('issue 135 4: the tie failing, figures kept; PIT on taxable income; before the crossing; after the table', async (t) => {
  const tie = await card({
    ...RETURNS_CROSSING,
    opened: {
      ...(RETURNS_CROSSING.opened as CnkdReturn),
      checks: [
        {
          id: 'revenue',
          ties: false,
          differences: ['rows 1205000000.00 ≠ revenue 1210000000.00'],
          items: [{ shown: '1205000000.00', worked: '1210000000.00' }],
        },
        {
          id: 'pitRate',
          ties: false,
          differences: ['1.1: PIT …'],
          items: [
            {
              row: '1.1',
              shown: '850000.00',
              worked: '900000.00',
              percent: '0.5',
            },
          ],
        },
      ],
    },
  });
  t.deepEqual(
    tie.byTest('household-returns-tie').map((n) => flat(n)),
    [
      fill(en()['householdReturns.tieRevenue'], {
        rows: money('1205000000.00'),
        revenue: money('1210000000.00'),
      }),
      fill(en()['householdReturns.tiePit'], {
        row: '1.1',
        shown: money('850000.00'),
        worked: money('900000.00'),
        percent: '0.5',
      }),
    ],
    'PUX ask 2 S3-2: each difference in the reader’s words and amounts, not the server’s English'
  );
  t.ok(
    tie.before('household-returns-attention', 'household-returns-cnkd'),
    'above the table, which is still shown'
  );
  tie.unmount();

  const next = RETURNS_NEXT.opened as CnkdReturn;
  const inc = await card({
    ...RETURNS_NEXT,
    opened: {
      ...next,
      header: { ...next.header, pitMethod: 'taxableIncome' },
      rows: next.rows.map((r) => ({
        ...r,
        cells: { ...r.cells, taxableRevenue: null, deducted: null, pit: null },
      })),
    },
  });
  const r = inc.byTest('household-returns-cnkd-row')[0];
  const pit = (r.children as TestNode[]).filter(
    (x) => x.props?.['data-col'] === 'pit'
  );
  t.equal(flat(pit[0]), '—', 'PIT: “—”, not 0');
  inc.unmount();

  const before = await card(RETURNS_BEFORE);
  t.ok(before.text('household-returns-none').length > 0, 'no return: one line');
  t.notOk(before.one('household-returns-cnkd'), 'no table');
  before.unmount();

  const after = await card(RETURNS_AFTER_TABLE);
  t.ok(after.one('household-returns-table-only'), 'the table-only line');
  t.equal(
    after.one('household-returns-card')?.props['data-year'],
    2027,
    '2027 stays'
  );
  t.equal(after.byTest('household-returns-next').length, 0, 'nothing next');
  after.unmount();
  t.end();
});

test('issue 135 5: 01/TKN-CNKD: revenue only, agents on [10]; the given-back block', async (t) => {
  const u = await card(RETURNS_UNDER);
  t.equal(
    u.text('household-returns-opened-heading'),
    '01/TKN-CNKD · 2026',
    'its heading'
  );
  t.deepEqual(
    u.byTest('household-returns-tkn-row').map((r) => r.props['data-line']),
    ['[08]', '[08]', '[10]'],
    'I.1 [08] per group, I.3 [10] agents'
  );
  t.ok(
    u.text('household-returns-tkn-total').includes(money('510000000.00')),
    '[13] 510 m'
  );
  t.notOk(u.one('household-returns-cnkd'), 'no tax columns');
  t.notOk(u.one('household-returns-given-back'), 'nothing given back');
  u.unmount();
  const b = await card(RETURNS_REFUND);
  const block = flat(b.one('household-returns-given-back'));
  t.ok(
    block.startsWith(
      fill(en()['householdReturns.givenBackTitle'], { period: 'Q4 2026' })
    ),
    'verdict-v1 S2-1: names the 01/CNKD that gives it back (Q4)'
  );
  t.ok(
    block.includes(money('11000000.00')) && block.includes(money('500000.00')),
    'what it gives back: VAT 11 m, PIT 500,000'
  );
  t.ok(b.one('household-returns-given-back-words'), 'with its words');
  t.deepEqual(
    b
      .byTest('household-returns-entry')
      .map((r) => r.props['data-form'])
      .filter((f) => f === '01/CNKD').length,
    3,
    'the year’s list keeps Q2–Q4’s 01/CNKD'
  );
  b.unmount();
  t.end();
});

test('issue 135 6: the bank list: whole numbers for the owner, the last four for others; who entered it; none in the chart', async (t) => {
  const o = await card(RETURNS_BANK);
  t.equal(
    o.text('household-returns-opened-heading'),
    '01/BK-STK · 2026',
    'its heading'
  );
  const num = o.byTest('household-returns-bank-number').map((n) => flat(n));
  t.ok(num[0].startsWith('000000000136'), 'the owner sees the whole number');
  t.ok(
    o.byTest('household-returns-bank-set').length >= 1,
    'who entered it, when'
  );
  t.ok(
    o.one('household-returns-bank-no-details'),
    'a row without details says so'
  );
  o.unmount();
  const v = await card(RETURNS_BANK_VIEWER, { canEdit: false });
  t.ok(
    flat(v.one('household-returns-bank-number')).startsWith('********0136'),
    'others see the last four'
  );
  v.unmount();
  const none = await card({
    ...RETURNS_BANK,
    bank: { ...RETURNS_BANK.bank, rows: [] },
  });
  t.ok(none.one('household-returns-bank-none'), 'no Bank account: one line');
  t.notOk(none.one('household-returns-bank-table'), 'no empty table');
  none.unmount();
  t.end();
});

test('issue 135 7: the page: the return in the address, read once more, the card kept; F5 keeps it', async (t) => {
  asOwner();
  reads = [];
  const view = (q: Record<string, unknown>): { household: HouseholdView } => ({
    household: {
      ...HOUSEHOLD_S2A,
      taxCard: TAX_CARD_CROSSING,
      returns: q.return === '2026-Q3' ? RETURNS_CROSSING : RETURNS_NEXT,
    },
  });
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31',
    mocks: mocks(view),
  });
  t.deepEqual(
    reads.map((r) => r.query),
    [{ from: '2026-10-01', to: '2026-12-31' }],
    'one read; no return in the address: the next due'
  );
  t.ok(
    page.before('household-tax-card', 'household-returns-card'),
    'under the tax card'
  );
  await page.push('/household?from=2026-10-01&to=2026-12-31&return=2026-Q3');
  for (let i = 0; i < 10; i++) await settle(2);
  t.deepEqual(
    reads.map((r) => r.query.return ?? null),
    [null, '2026-Q3'],
    'read once more, for the return'
  );
  t.equal(
    page.one('household-returns-opened')?.props['data-key'],
    '2026-Q3',
    'the card opens it'
  );
  page.unmount();
  reads = [];
  const again = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31&return=2026-Q3',
    mocks: mocks(view),
  });
  t.equal(reads[0]?.query.return, '2026-Q3', 'the address’s return read (F5)');
  again.unmount();
  // Sweep 12-19 (hh3 FU 15): a return longer than the server takes (40)
  // and a quarter longer than 7 are left out of the read: the defaults
  // open, no "must be at most 40 characters".
  reads = [];
  const long = await mountPage(PAGE, {
    route: `/household?from=2026-10-01&to=2026-12-31&return=${'2026-Q3'.repeat(
      9
    )}&quarter=2026-Q3x`,
    mocks: mocks(view),
  });
  t.deepEqual(
    reads.map((r) => r.query),
    [{ from: '2026-10-01', to: '2026-12-31' }],
    'a 63-character return and an 8-character quarter: not sent'
  );
  t.ok(
    long.one('household-returns-card'),
    'the card is there, its default open'
  );
  long.unmount();
  reads = [];
  const forty = await mountPage(PAGE, {
    route: `/household?from=2026-10-01&to=2026-12-31&return=${'x'.repeat(40)}`,
    mocks: mocks(view),
  });
  t.equal(reads[0]?.query.return, 'x'.repeat(40), 'one of 40 is still sent');
  forty.unmount();
  t.end();
});

test('vn12 follow-ups 3 and 6: the year’s choice on the card; a day in the words as the page writes days', async (t) => {
  const two = {
    ...RETURNS_CROSSING,
    years: [
      { year: 2026, key: '2026-Q4' },
      { year: 2027, key: '2027-Q1' },
    ],
  };
  const c = await card(two);
  const select = c.one('household-returns-year')!;
  t.deepEqual(
    [
      select.props.value,
      select.children.filter((x) => x.tag === 'option').map((x) => flat(x)),
    ],
    ['2026', ['2026', '2027']],
    'on the year shown'
  );
  for (const v of ['2026', '2027'])
    (select.props.onChange as (e: unknown) => void)({ target: { value: v } });
  await settle();
  t.deepEqual(emitted, ['open:2027-Q1'], 'the other year: what it opens on');
  c.unmount();
  for (const years of [undefined, [{ year: 2026, key: '2026-Q4' }]]) {
    const one = await card({ ...RETURNS_CROSSING, years });
    t.notOk(one.one('household-returns-year'), 'one year: no choice');
    one.unmount();
  }
  reads = [];
  asOwner();
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-01-01&to=2026-12-31',
    mocks: mocks(() => ({
      household: { ...HOUSEHOLD_S2A, returns: two },
    })),
  });
  (page.one('household-returns-year')!.props.onChange as (e: unknown) => void)({
    target: { value: '2027' },
  });
  for (let i = 0; i < 10; i++) await settle(2);
  t.equal(
    reads[reads.length - 1].query.return,
    '2027-Q1',
    'the page reads that return'
  );
  page.unmount();
  const day3 = {
    en: 'until 30/04/2027 (Decree 174/2025)',
    vi: 'đến 30/04/2027',
    pl: 'do 30/04/2027',
  };
  t.deepEqual(
    (['en', 'vi', 'pl'] as const).map((l) => wordsIn(day3, l)),
    ['until 2027-04-30 (Decree 174/2025)', 'đến 2027-04-30', 'do 30.04.2027'],
    'as the dates beside them; a decree’s number stays'
  );
  t.end();
});

test('vn12 (the verifier, v12): a return opened from the list takes focus; one opened by the year’s choice leaves it there', async (t) => {
  const c = await card({
    ...RETURNS_CROSSING,
    years: [
      { year: 2026, key: '2026-Q4' },
      { year: 2027, key: '2027-Q1' },
    ],
  });
  const year = c.one('household-returns-year')!.props.id as string;
  c.unmount();
  t.deepEqual(
    [
      openedTakesFocus('2026-Q3', '2026-Q4', 'a-row-in-the-list'),
      openedTakesFocus('2026-Q3', '2026-Q4', undefined),
      openedTakesFocus('2026-Q3', '2027-Q1', year),
      openedTakesFocus('2026-Q3', '2026-Q3', undefined),
      openedTakesFocus(undefined, '2026-Q3', undefined),
    ],
    [true, true, false, false, false],
    'from the list or anywhere else; not from the year, the same return or the first read'
  );
  t.end();
});

test('issue 135 8: the words in en, vi and pl; no plural-category key names', (t) => {
  const keys = Object.keys(en()).filter((k) =>
    k.startsWith('householdReturns.')
  );
  t.ok(keys.length >= 30, 'the card’s words');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const missing = keys.filter((k) => !words(lang)[k]);
    t.deepEqual(missing, [], `all in ${lang}`);
  }
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    [],
    'no key ends in a plural category'
  );
  t.end();
});

test('issue 136 (task hh4): 01/CNKD’s provisional PIT and 30% block; 02/CNKD-TNCN-QTT opened', async (t) => {
  const E = en();
  // 01/CNKD under the income method: [15]–[17] filled, the block under.
  const q3 = await card(RETURNS_INCOME_Q3);
  const pit = q3
    .byTest('household-returns-cnkd-row')
    .map((r) =>
      r.children
        .filter((c) => c.kind === 'element' && c.props['data-col'] === 'pit')
        .map((c) => flat(c))
    );
  t.deepEqual(pit, [[money('8000000.00')]], '[17] the provisional PIT');
  t.equal(
    q3.one('household-returns-reduction')?.props['data-kind'],
    'off',
    'the 30% block'
  );
  t.ok(
    q3.text('household-returns-reduction').includes(money('2400000.00')) &&
      q3.text('household-returns-reduction').includes(money('5600000.00')),
    'the reduction and the PIT to pay'
  );
  t.deepEqual(
    q3
      .byTest('household-returns-note')
      .map((n) => n.props['data-key'])
      .filter((k) => k === 'provisionalOnIncome' || k === 'reduction398'),
    ['provisionalOnIncome', 'reduction398'],
    'its notes under the table'
  );
  q3.unmount();

  // (e) PIT on revenue all year: no settlement row.
  const e = await card(RETURNS_NO_QTT);
  t.notOk(
    e
      .byTest('household-returns-entry')
      .some((x) => x.props['data-form'] === '02/CNKD-TNCN-QTT'),
    'no 02/CNKD-TNCN-QTT row'
  );
  e.unmount();

  // The settlement: Section A as one code list, then the muted lines, the
  // block, the notes, B and "not worked out" collapsed (Product/UX Q3).
  const m = await card(RETURNS_QTT);
  t.ok(
    m
      .byTest('household-returns-entry')
      .some((x) => x.props['data-form'] === '02/CNKD-TNCN-QTT'),
    'its row in the list'
  );
  const codes = m
    .byTest('household-returns-qtt-row')
    .map((r) => r.props['data-code']);
  t.equal(codes[0], '09', 'from [09]');
  t.equal(codes[codes.length - 1], '20', 'to [20]');
  const amount = (code: string) =>
    flat(
      m
        .byTest('household-returns-qtt-row')
        .find((r) => r.props['data-code'] === code)!
        .children.filter((c) => c.kind === 'element')[1]
    );
  t.deepEqual(
    ['11', '12', '13', '15', '17'].map(amount),
    [
      money('1720000000.00'),
      '15%',
      money('258000000.00'),
      money('14700000.00'),
      money('243300000.00'),
    ],
    'worked by hand (testHouseholdIncome136)'
  );
  t.ok(
    m
      .byTest('household-returns-qtt-row')
      .filter((r) => /^10[a-eđ]$/.test(String(r.props['data-code'])))
      .every((r) =>
        String(
          r.children.find((c) => c.kind === 'element')!.props.class
        ).includes('hh-qtt-sub')
      ),
    '[10a]–[10e] indented under [10]'
  );
  t.notOk(m.one('household-returns-qtt-line10'), 'no payment closed for less');
  // Issue 293: big purchases paid in cash, above the form, open.
  t.notOk(m.one('not-by-bank'), 'no big purchase in cash: no list');
  const inCash = await card(RETURNS_QTT_CASH);
  const list = flat(inCash.one('not-by-bank')!);
  t.ok(
    list.includes('Paid in cash in 2026, may not be deductible') &&
      list.includes('PINV-1051') &&
      !list.includes('VAT that can’t be deducted') &&
      !list.includes('disadvantaged') &&
      !list.includes('due date in the contract'),
    `the bills, and no word about VAT or due dates: ${list}`
  );
  t.ok(
    inCash.before('not-by-bank', 'household-returns-qtt'),
    'above the figures'
  );
  inCash.unmount();
  // Issue 272: what payments closed for less put in the costs, under [10e].
  const note = (key: string, en: string) => ({
    key,
    words: { en, vi: en, pl: en },
  });
  const less = await card({
    ...RETURNS_QTT,
    settlement: {
      ...RETURNS_QTT.settlement!,
      notes: [
        ...RETURNS_QTT.settlement!.notes,
        note('costsNotPaid', 'Sample not paid'),
        note('costsLetOff', 'Sample let off'),
        note('costsNotPaidBack', 'Sample not paid back'),
      ],
    },
  } as HouseholdReturnsCard);
  t.deepEqual(
    less.byTest('household-returns-qtt-line10').map((r) => flat(r).trim()),
    ['Sample not paid', 'Sample let off', 'Sample not paid back'],
    'each in a row of its own'
  );
  const order = less
    .byTest('household-returns-qtt')[0]
    .children.flatMap((c) => (c.kind === 'element' ? c.children : []))
    .flatMap((c) => (c.kind === 'element' ? [c] : []))
    .map((r) => String(r.props['data-code'] ?? r.props['data-key'] ?? ''));
  t.equal(
    order[order.indexOf('costsNotPaid') - 1],
    '10e',
    `directly under [10e] (${order.join(' ')})`
  );
  less.unmount();
  t.ok(
    m.before('household-returns-qtt', 'household-returns-qtt-after') &&
      m.before('household-returns-qtt-after', 'household-returns-qtt-refund') &&
      m.before(
        'household-returns-qtt-refund',
        'household-returns-qtt-reduction'
      ) &&
      m.before(
        'household-returns-qtt-reduction',
        'household-returns-qtt-b-toggle'
      ) &&
      m.before(
        'household-returns-qtt-b-toggle',
        'household-returns-not-covered-toggle'
      ),
    'the order: table, [15] line, [21]–[24] line, the block, B, not worked out'
  );
  t.ok(
    m.text('household-returns-qtt-reduction').includes(money('77400000.00')) &&
      m.text('household-returns-qtt-reduction').includes(money('165900000.00')),
    'the 30% of [13] and what is still due'
  );
  const b = m.one('household-returns-qtt-b-toggle')!;
  t.deepEqual(
    [b.props['aria-expanded'], b.props['aria-controls']],
    ['false', 'household-returns-qtt-b'],
    'B collapsed, a disclosure'
  );
  t.equal(
    flat(b),
    fill(E['householdReturns.qtt.sectionB'], { n: '0' }),
    'its count in the label'
  );
  t.deepEqual(
    [
      flat(m.one('household-returns-qtt-b-note')),
      flat(m.one('household-returns-qtt-b-none')),
    ],
    [
      RETURNS_QTT.settlement!.sectionB!.note!.en,
      E['householdReturns.qtt.noStock'],
    ],
    'task hh6 item 6: the stock-ledger note; no item, nothing held: no stock'
  );
  t.notOk(m.one('household-returns-attention'), 'every check ties: nothing');
  m.unmount();

  // Product/UX ask 2 S3-1: a failing tie in the reader's words and amounts.
  const set = RETURNS_QTT.settlement!;
  const nt = await card(
    {
      ...RETURNS_QTT,
      settlement: {
        ...set,
        checks: (set.checks ?? []).map((c) =>
          c.id === 'line4'
            ? {
                ...c,
                ties: false,
                differences: ['[13] 258000000.00, S2c-HKD line 4 257500000.00'],
                items: [{ shown: '258000000.00', worked: '257500000.00' }],
              }
            : c
        ),
      },
    },
    { lang: 'vi' }
  );
  t.equal(
    plain(nt.text('household-returns-tie')),
    fill(words('vi')['householdReturns.qtt.tieLine4'], {
      shown: amt('258000000.00', 'VND'),
      worked: amt('257500000.00', 'VND'),
    }),
    'the line-4 difference worded in vi, amounts formatted'
  );
  t.notOk(
    /258000000\.00|line 4/.test(nt.text('household-returns-tie')),
    'no raw figures, no English'
  );
  t.ok(
    // task ga8: by a span, not word joiners.
    wholeIn(nt.one('household-returns-tie'), 'S2c-HKD'),
    'task hh6 item 5: the book code reaches the page whole'
  );
  nt.unmount();

  // task hh6 item 6: no item, but the stock accounts hold 80 m.
  const lo = await card({
    ...RETURNS_QTT,
    settlement: {
      ...set,
      sectionB: {
        ...set.sectionB!,
        ledgerOnly: {
          asOf: '2026-12-31',
          stockAccounts: '80000000.00',
          words: { en: 'server en', vi: 'server vi', pl: 'server pl' },
        },
      },
    },
  });
  t.equal(
    flat(lo.one('household-returns-qtt-b-none')),
    translate('en', 'householdReturns.qtt.noStockLedger', {
      amount: money('80000000.00'),
      date: '2026-12-31',
    }),
    'what the stock accounts hold, in the page’s money and date'
  );
  t.ok(
    flat(lo.one('household-returns-qtt-b-none')).includes(money('80000000.00')),
    'the amount formatted'
  );
  lo.unmount();

  // (d) a mixed year with a loss: the note under [13]; [20] overpaid.
  const l = await card(RETURNS_QTT_LOSS);
  t.ok(
    l.before('household-returns-qtt-row', 'household-returns-qtt-line13'),
    'the loss note under [13]'
  );
  t.ok(
    l
      .byTest('household-returns-note')
      .some((n) => n.props['data-key'] === 'mixedYear'),
    'the mixed year said above'
  );
  t.notOk(l.one('household-returns-qtt-reduction'), 'no 30% on a 0');
  // task hh7 (Product/UX hh6 S4-3): the gallery's loss has Section B items,
  // so the note shows above a table.
  t.deepEqual(
    [
      l.byTest('household-returns-qtt-b-row').length,
      !!l.one('household-returns-qtt-b-none'),
      l.before('household-returns-qtt-b-note', 'household-returns-qtt-b-row'),
    ],
    [2, false, true],
    'two items, the note above them'
  );
  l.unmount();
  t.end();
});

/** Task vn8: every element under a node. */
const under = (n: TestNode | null): TestNode[] =>
  n ? n.children.flatMap((c) => [c, ...under(c)]) : [];
const nowraps = (n: TestNode | null) =>
  under(n)
    .filter((x) => x.tag === 'span' && x.props.class === 'whitespace-nowrap')
    .map(textOf);
const linkOf = (n: TestNode | null) =>
  under(n).find((x) => x.props['data-test'] === 'household-cited-link') ?? null;

test('task vn8: [18]’s basis when it isn’t 0; 50,000 or less overpaid under [20] or in the block; given back', async (t) => {
  // [18] 0 (the gallery's settlement): no basis line; [21]–[24] the owner's.
  const z = await card({
    ...RETURNS_QTT,
    settlement: { ...RETURNS_QTT.settlement!, exempt: EXEMPT, offset: null },
  });
  t.deepEqual(
    [
      !!z.one('household-returns-qtt-exempt'),
      !!z.one('household-returns-qtt-small'),
      !!z.one('household-returns-qtt-refund'),
    ],
    [false, false, true],
    '[18] 0: no basis line (Product/UX Q1 b); the [21]–[24] line'
  );
  z.unmount();

  const x = await card(QTT_EXEMPT);
  const row = x.one('household-returns-qtt-exempt');
  t.ok(
    x.before('household-returns-qtt-row', 'household-returns-qtt-exempt') &&
      x
        .byTest('household-returns-qtt-row')
        .findIndex((r) => r.props['data-code'] === '19') > -1 &&
      flat(row) === EXEMPT.words.en,
    '[18] 40,000: its basis under it, in the server’s words'
  );
  const a = linkOf(row);
  t.deepEqual(
    [a?.props.href, a?.props.target, a?.props.rel, a ? flat(a) : null],
    [EXEMPT.url, '_blank', 'noopener noreferrer', EXEMPT.basisWords.en],
    'the basis links the signed text, in a new tab'
  );
  t.deepEqual(
    nowraps(row),
    ['252/2026/NĐ-CP', '32(2)(b)'],
    'S3-1: the decree number and the article kept whole'
  );
  t.deepEqual(
    [
      !!x.one('household-returns-qtt-small'),
      !!x.one('household-returns-qtt-refund'),
    ],
    [false, true],
    'overpaid 260,000: no offset line; [21]–[24] the owner’s'
  );
  x.unmount();

  const u = await card(QTT_SMALL_20);
  const small = u.one('household-returns-qtt-small');
  t.deepEqual(
    [
      small?.tag,
      u.before('household-returns-qtt-small', 'household-returns-qtt-refund'),
      !!u.one('household-returns-qtt-refund'),
      !!u.one('household-returns-qtt-reduction'),
    ],
    ['tr', false, false, false],
    '[20] 35,000: offset, said in a row under [20]; no [21]–[24] line'
  );
  t.ok(
    flat(small).startsWith('The year is overpaid by 35,000 đồng.') &&
      nowraps(small).join('|') === '252/2026/NĐ-CP|29(4)(b)|[21]–[24]' &&
      linkOf(small)?.props.href === EXEMPT.url,
    'its words, the article linked, [21]–[24] whole'
  );
  u.unmount();
  const uvi = await card(QTT_SMALL_20, { lang: 'vi' });
  t.ok(
    flat(uvi.one('household-returns-qtt-small')).startsWith(
      'Số thuế nộp thừa của năm là 35.000 đồng.'
    ),
    'Product/UX ask 2 S3-1: the amount in the reader’s format (en 35,000, vi 35.000)'
  );
  uvi.unmount();

  const b = await card(QTT_SMALL_BLOCK);
  const block = b.one('household-returns-qtt-reduction');
  t.deepEqual(
    [
      under(block).filter(
        (n) => n.props['data-test'] === 'household-returns-qtt-small'
      ).length,
      b.byTest('household-returns-qtt-small').length,
      !!b.one('household-returns-qtt-refund'),
    ],
    [1, 1, false],
    'overpaid 30,000 after the 30%: said once, in the block'
  );
  b.unmount();

  const p = await card(REFUND_SMALL_PIT, { lang: 'vi' });
  const line = p.one('household-returns-given-back-small');
  t.ok(
    under(p.one('household-returns-given-back')).includes(line!) &&
      flat(line).startsWith('Thuế TNCN được giảm lại từ 50.000 đồng') &&
      flat(linkOf(line)) === 'Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b',
    'given back: the PIT offset, in the block, the decree linked (vi)'
  );
  p.unmount();
  const both = await card(REFUND_SMALL_BOTH, { lang: 'pl' });
  t.ok(
    flat(both.one('household-returns-given-back-small')).startsWith(
      'Oddany VAT i oddany PIT'
    ),
    'both taxes (pl)'
  );
  both.unmount();
  const none = await card(RETURNS_REFUND);
  t.notOk(
    none.one('household-returns-given-back-small'),
    'VAT 11 m and PIT 500,000 given back: no line'
  );
  none.unmount();
  t.end();
});

test('task vn8 pure: citedSentence splits around the basis; numbers kept whole', (t) => {
  const s = citedSentence(
    'Offset (Decree 252/2026/NĐ-CP Art. 29(4)(b)). Not in [21]–[24].',
    'Decree 252/2026/NĐ-CP Art. 29(4)(b)'
  );
  t.deepEqual(
    [
      s.before.map((x) => x.text).join(''),
      s.link?.map((x) => [x.text, x.nowrap]),
      s.after.filter((x) => x.nowrap).map((x) => x.text),
    ],
    [
      'Offset (',
      [
        ['Decree ', false],
        ['252/2026/NĐ-CP', true],
        [' Art. ', false],
        ['29(4)(b)', true],
      ],
      ['[21]–[24]'],
    ],
    'the link’s parts; [21]–[24] after it'
  );
  t.deepEqual(
    citedSentence('No basis here.', 'Decree 1').link,
    null,
    'no basis in the sentence: no link'
  );
  t.deepEqual(
    citedParts('35.000 đồng, 50,000 or less').filter((x) => x.nowrap),
    [],
    'amounts are left alone'
  );
  t.end();
});

test('issue 135: teardown', (t) => {
  const s = ses();
  s.signOut();
  Object.assign(s.session, { company: null, companyView: null, lang: 'en' });
  t.equal(s.session.companyView, null, 'no company view left behind');
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('task hh6 item 5 (hh4 follow-up 13), task ga8: a book code never splits at its hyphen; a span keeps it whole, the words carry no joiner', (t) => {
  const whole = (text: string) =>
    wholeParts(text)
      .filter((p) => p.whole)
      .map((p) => p.text);
  t.deepEqual(
    whole('S2c-HKD line 4, S2a-HKD; S1-DNSN and (S4d-DNSN).'),
    ['S2c-HKD', 'S2a-HKD', 'S1-DNSN', 'S4d-DNSN'],
    'every book code, with or without a letter, HKD and DNSN'
  );
  t.deepEqual(
    whole('VN-S2a-HKD /household?book=VN-S2c-HKD VN-B02-DNSN S2c-HKDX'),
    [],
    'book and form ids and longer words untouched'
  );
  // Task ga8 follow-up (Product/UX ga8 ask 5 S4-2): a statement's code in
  // words is kept whole too, as a book's.
  t.deepEqual(whole('B02-DNSN'), ['B02-DNSN'], 'a form code in words');
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const said = translate(lang, 'householdReturns.qtt.tieBook');
    t.ok(
      !/\u2060/.test(said) && whole(said).includes('S2c-HKD'),
      `${lang}: the locales' words carry no joiner; the code is a whole part`
    );
  }
  t.equal(
    wordsIn(
      { en: 'Open S2a-HKD.', vi: 'Mở S2a-HKD.', pl: 'Otwórz S2a-HKD.' },
      'vi'
    ),
    'Mở S2a-HKD.',
    "the server's words as they are (wordsIn)"
  );
  t.end();
});
