/**
 * Pacioli (#135, task hh3): a Vietnamese household business's returns'
 * figures, a preview: 01/TKN-CNKD (the yearly revenue notice, 1 bn or
 * less), 01/CNKD (the quarterly return above 1 bn) and 01/BK-STK (the bank
 * and e-wallet notice), with their due dates, and the crossing quarter.
 *
 * Synthetic companies, all names and figures made up (shared rule 9):
 * - **Tạp Hóa Lại**: a shop that crosses 1 bn twice (hh2 FU 8). Goods
 *   600 m on 10/02 and 500 m on 10/05 (1.1 bn: over on 10/05, Q2); the May
 *   sale returned in full on 05/07 (0.6 bn: back under in Q3); goods 600 m
 *   on 10/11 (1.2 bn: over again on 10/11, Q4).
 * - **Quán Thử 135**: crosses once, in Q3. Goods ("Bán tạp hóa") 300 m on
 *   10/02 and 10/05, 200 m on 14/08, 100 m on 10/11; food ("Quán ăn") 100 m
 *   on 10/03, 10/06 and 20/08 (1.1 bn: over on 20/08); renting out a van
 *   ("Cho thuê xe", leasing) 50 m on 05/09; an insurance agency ("Đại lý
 *   bảo hiểm", agents) 20 m on 06/09; a repair ("Sửa xe", no group) 35 m on
 *   07/09. To 30/09: 1.205 bn; the year 1.305 bn.
 * - **Nhỏ Thử**: at 1 bn or less: goods 400 m, food 100 m, agency 10 m.
 * - **Hoàn Thử**: over in Q2 (600 m + 500 m), the May sale returned on
 *   10/11: the year ends at 0.6 bn (Q4 gives the tax back; the notice names it).
 *
 * Worked by hand (VN-1's reading; the owner's groups: goods → goods 1 %
 * / 0.5 %, food → production 3 % / 1.5 %, van → leasing 5 % / 5 %, agency
 * → agents (VAT unconfirmed) / 5 %; the spread Pacioli's default, highest
 * PIT rate first):
 * - Quán Thử Q3 (the crossing quarter, from 1 January, L-2): the allowance
 *   at 30/09 goes leasing 50 m, agents 20 m, production 300 m, goods 630 m.
 *   Row 1.1: [11] 800 m, [14] 8 m, [15] 800 m, [16] 630 m, [17] 0.5 % ×
 *   170 m = 850,000. Row 1.3: 50 m, 2.5 m, 50 m, 50 m, 0. Row 1.4: 300 m,
 *   9 m, 300 m, 300 m, 0. Agents no row (20 m); the repair unplaced (35 m).
 *   [18] VAT 19.5 m, PIT 850,000; nothing left of the allowance.
 * - Quán Thử Q4: row 1.1 [11] 100 m, [14] 1 m, [16] 0, [17] 500,000.
 * - Hoàn Thử: through Q3 the year was over: VAT 1 % × 1.1 bn = 11 m, PIT
 *   0.5 % × 0.1 bn = 500,000: what Q4's 01/CNKD gives back.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { companyToday } from 'models/companyTimeZone';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { VN_CHART } from 'tests/vietnam';
import { makeCredential } from 'server/credentials';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { handleViewRequest } from '../viewHttp';
import { decideBatch } from '../batches';
import {
  householdPaymentAccounts,
  householdReturn,
  householdReturnsCalendar,
  householdReturnsCard,
  paymentAccountStatus,
  smallTaxes,
} from '../householdReturns';
import { HOUSEHOLD_GAZETTE } from 'regional/vnHousehold';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// Written around 2026: the page's card shows the year of the company's today,
// which is 2027 from 2027-01-01 (task vn12).
pinClock('2026-12-14T10:00:00+07:00');

const APPROVER_TOKEN = 'test-approver-token-household-returns-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 135';
let seq = 0;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  code: (c: string) => Promise<string>;
  read: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  write: (tool: string, input: Record<string, unknown>) => Promise<Any>;
  refusal: (tool: string, input: Record<string, unknown>) => Promise<string>;
}

async function company(name: string, organizationType = 'household') {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: name,
      country: 'Vietnam',
      currency: 'VND',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
      organizationType,
    },
    fyo
  );
  const code = async (c: string) => {
    const a = await getAccountByCode(fyo, c);
    if (!a) throw new Error(`no account ${c}`);
    return typeof a === 'string' ? a : (a as Any).name;
  };
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `hh3-${tool}-${++seq}`,
      agentId: 'household-agent',
      reason: 'household returns test',
      ...input,
    });
  const refusal = async (tool: string, input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(fyo, tool, input);
    } catch (e) {
      const x = e as Any;
      return `${String(x.code ?? '')}${
        x.details?.reason ? `/${String(x.details.reason)}` : ''
      } ${String(x.message)}`;
    }
    return '(not refused)';
  };
  return { fyo, code, read, write, refusal } as Co;
}

async function items(co: Co, list: [string, string, '5111' | '5113'][]) {
  for (const [item, line, account] of list)
    await co.fyo.doc
      .getNewDoc('Item', {
        name: item,
        rate: co.fyo.pesa(1),
        for: 'Sales',
        itemType: account === '5113' ? 'Service' : 'Product',
        incomeAccount: await co.code(account),
        businessLine: line,
      })
      .sync();
  await co.fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await co.code('131'),
    })
    .sync();
}

/** Post a draft through an approved batch. */
async function post(co: Co, name: string) {
  const req = await co.write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name }],
  });
  await decideBatch(
    co.fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'Chủ Hộ',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await co.write('submit_batch', { batchId: req.batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
}

/** One invoice of one line; its name. */
async function sale(co: Co, date: string, item: string, millions: number) {
  const inv = await co.write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date,
    items: [{ item, quantity: 1, rate: M(millions), tax: null }],
  });
  await post(co, inv.name);
  return inv.name as string;
}

/** The whole invoice returned on a day. */
async function giveBack(co: Co, invoice: string, date: string) {
  const note = await co.write('create_draft_credit_note', {
    returnReason: 'Khách trả lại hàng (thử)',
    invoiceType: 'SalesInvoice',
    invoice,
    date,
  });
  await post(co, note.name);
}

const setup = (fyo: Fyo, householdTaxSetup: unknown) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        householdTaxSetup,
        approverId: 'Chủ Hộ',
        approverKind: 'human',
        reason: 'chủ hộ chọn nhóm',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const groups = (lines: [string, string][]) => ({
  year: 2026,
  lines: lines.map(([businessLine, sectorGroup]) => ({
    businessLine,
    sectorGroup,
  })),
});

/** A row's cells as [row, [11], [14], [15], [16], [17]]. */
const cells = (r: Any) => [
  r.row,
  r.cells.revenue,
  r.cells.vat,
  r.cells.taxableRevenue,
  r.cells.deducted,
  r.cells.pit,
];
const keys = (x: Any) => (x.notes as Any[]).map((n) => n.key);
const TODAY = '2026-12-14';

/* ------------------------------------------------------------------ */

let again: Co;

test('setup: a shop that crosses 1 bn, goes back under, and crosses again', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  again = await company('Tạp Hóa Lại');
  await items(again, [['Hàng Lại Thử', 'Bán tạp hóa', '5111']]);
  await sale(again, '2026-02-10', 'Hàng Lại Thử', 600);
  const may = await sale(again, '2026-05-10', 'Hàng Lại Thử', 500);
  await giveBack(again, may, '2026-07-05');
  await sale(again, '2026-11-10', 'Hàng Lại Thử', 600);
  const th = await again.read('get_household_threshold', {
    asOf: '2026-12-31',
  });
  t.equal(th.revenueToDate, M(1200), '1.2 bn for the year');
});

test('hh2 FU 8: the second crossing carries the year from 1 January again', async (t) => {
  const q = (quarter: string) =>
    again.read('get_household_tax', { quarter }) as Promise<Any>;
  const q2 = await q('2026-Q2');
  t.deepEqual(
    [q2.flags.catchUp, q2.yearToDate.crossedOn, q2.vatSpan.from],
    [true, '2026-05-10', '2026-01-01'],
    'Q2: over on 10/05, the VAT span from 1 January'
  );
  const q3 = await q('2026-Q3');
  t.deepEqual(
    [q3.flags.backUnder, q3.flags.catchUp, q3.vatSpan.from],
    [true, false, '2026-01-01'],
    'Q3: back under after the return; the year so far given back'
  );
  const q4 = await q('2026-Q4');
  t.deepEqual(
    [q4.flags.catchUp, q4.yearToDate.crossedOn, q4.vatSpan.from],
    [true, '2026-11-10', '2026-01-01'],
    'Q4: over again on 10/11, the catch-up said, the span from 1 January'
  );
  t.ok(
    (q4.notes as Any[]).some(
      (n) => n.key === 'catchUp' && n.words.vi.includes('10/11/2026')
    ),
    "Q4's catch-up note names 10/11/2026"
  );
});

/* ------------------------------------------------------------------ */
/* One crossing, in Q3                                                 */
/* ------------------------------------------------------------------ */

let quan: Co;

test('setup: Quán Thử 135, its groups and its year', async (t) => {
  quan = await company('Quán Thử 135');
  await items(quan, [
    ['Hàng Quán Thử', 'Bán tạp hóa', '5111'],
    ['Cơm Quán Thử', 'Quán ăn', '5113'],
    ['Xe Thuê Thử', 'Cho thuê xe', '5113'],
    ['Hoa Hồng Thử', 'Đại lý bảo hiểm', '5113'],
    ['Sửa Xe Quán Thử', 'Sửa xe', '5113'],
  ]);
  const r = await setup(
    quan.fyo,
    groups([
      ['Bán tạp hóa', 'goods'],
      ['Quán ăn', 'production'],
      ['Cho thuê xe', 'leasing'],
      ['Đại lý bảo hiểm', 'agents'],
    ])
  );
  t.equal(r.status, 200, 'the owner sets the groups');
  for (const [date, item, m] of [
    ['2026-02-10', 'Hàng Quán Thử', 300],
    ['2026-03-10', 'Cơm Quán Thử', 100],
    ['2026-05-10', 'Hàng Quán Thử', 300],
    ['2026-06-10', 'Cơm Quán Thử', 100],
    ['2026-08-14', 'Hàng Quán Thử', 200],
    ['2026-08-20', 'Cơm Quán Thử', 100],
    ['2026-09-05', 'Xe Thuê Thử', 50],
    ['2026-09-06', 'Hoa Hồng Thử', 20],
    ['2026-09-07', 'Sửa Xe Quán Thử', 35],
    ['2026-11-10', 'Hàng Quán Thử', 100],
  ] as const)
    await sale(quan, date, item, m);
  await quan.fyo.singles.AccountingSettings!.setAndSync('taxId', '0000000135');
  t.pass('the year posted; a made-up tax code');
});

test('the crossing quarter: 01/CNKD from 1 January, by form row; agents no row; the repair unplaced', async (t) => {
  const q3 = await householdReturn(quan.fyo, { quarter: '2026-Q3' }, TODAY);
  t.deepEqual(
    [q3.form, q3.reason, (q3 as Any).span],
    ['01/CNKD', null, { from: '2026-01-01', to: '2026-09-30' }],
    "Q3's return is 01/CNKD, its span from 1 January (L-2)"
  );
  t.deepEqual(
    ((q3 as Any).rows as Any[]).map(cells),
    [
      ['1.1', M(800), M(8), M(800), M(630), M(0.85)],
      ['1.3', M(50), M(2.5), M(50), M(50), M(0)],
      ['1.4', M(300), M(9), M(300), M(300), M(0)],
    ],
    'rows 1.1, 1.3 and 1.4 as worked by hand'
  );
  const tot = (q3 as Any).totals;
  t.deepEqual(
    [
      tot.total.code,
      tot.total.revenue,
      tot.total.vat,
      tot.total.pit,
      tot.exempted.vat,
      tot.due.vat,
      tot.due.pit,
    ],
    ['[18]', M(1150), M(19.5), M(0.85), M(0), M(19.5), M(0.85)],
    '[18] totals, [19] nothing exempted, [20] still due'
  );
  t.deepEqual(
    [
      (q3 as Any).agents.revenue,
      (q3 as Any).agents.row,
      (q3 as Any).unplaced.amount,
      (q3 as Any).complete,
    ],
    [M(20), null, M(35), false],
    'agents have no row (20 m); the repair is unplaced (35 m); incomplete'
  );
  t.equal((q3 as Any).allowanceLeft, M(0), 'nothing left of the allowance');
  t.ok(
    [
      'crossingSpan',
      'agentsNoRow',
      'leasingRealEstate',
      'noGroup',
      'allowanceLeft',
      'notCovered',
    ].every((k) => keys(q3).includes(k)),
    'notes: the crossing span, agents, leasing, no group, the allowance left, not covered'
  );
  t.ok(
    (q3 as Any).checks.every((c: Any) => c.ties),
    `checks tie (${JSON.stringify((q3 as Any).checks)})`
  );
  t.deepEqual(
    [
      q3.header.taxpayer,
      q3.header.taxCode,
      q3.header.pitMethod,
      (q3 as Any).due.date,
    ],
    ['Quán Thử 135', '0000000135', 'revenue', '2026-10-31'],
    'the header, and due by 31/10 (Decree 68 Art. 8(3)(a))'
  );
  t.ok(
    (q3 as Any).notes
      .find((n: Any) => n.key === 'crossingSpan')
      .words.vi.includes('20/08/2026'),
    'the crossing note names 20/08/2026'
  );
  t.deepEqual(
    [q3.preview, q3.filed, q3.sources.kind],
    [true, false, 'mixed'],
    'a preview, nothing filed, sources mixed (task hh6: 01/TKN-CNKD not on the Gazette)'
  );
});

test('Q4: its own quarter; the same figures as get_household_tax', async (t) => {
  const q4 = await quan.read('get_household_return', { quarter: '2026-Q4' });
  t.deepEqual(
    q4.rows.map(cells),
    [['1.1', M(100), M(1), M(100), M(0), M(0.5)]],
    'row 1.1: 100 m, VAT 1 m, nothing deducted, PIT 500,000'
  );
  const tax = await quan.read('get_household_tax', { quarter: '2026-Q4' });
  t.deepEqual(
    [q4.totals.total.vat, q4.totals.total.pit],
    [tax.totals.vat, tax.totals.pit],
    "[18] = the tax card's totals"
  );
  t.notOk(keys(q4).includes('crossingSpan'), 'no crossing note');
  t.equal(q4.span.from, '2026-10-01', 'its own days');
});

test('before the crossing, the year over: no return, said', async (t) => {
  const q1 = await quan.read('get_household_return', { quarter: '2026-Q1' });
  t.deepEqual(
    [q1.form, q1.reason, q1.crossing.key],
    [null, 'beforeCrossing', '2026-Q3'],
    'Q1: none, Q3 carries it'
  );
  t.ok(
    q1.notes
      .find((n: Any) => n.key === 'beforeCrossing')
      .words.vi.includes('quý 3/2026'),
    'said in vi'
  );
  const y = await quan.read('get_household_return', { year: 2026 });
  t.deepEqual(
    [y.form, y.reason, y.crossing.key],
    [null, 'over', '2026-Q3'],
    'the year: no notice'
  );
});

test("the year's returns: 01/CNKD from Q3, 01/BK-STK with the first; due dates only", async (t) => {
  const cal = await householdReturnsCalendar(quan.fyo, 2026, TODAY);
  t.deepEqual(
    cal.entries.map((e) => [e.form, e.period.key, e.due, e.when]),
    [
      ['01/BK-STK', '2026', '2026-07-31', 'past'],
      ['01/CNKD', '2026-Q3', '2026-10-31', 'past'],
      ['01/CNKD', '2026-Q4', '2027-01-31', 'next'],
    ],
    'Q3 and Q4; 01/BK-STK by 31/07/2026: still at 1 bn or less on that day (verdict-v1 S2-1)'
  );
  t.deepEqual(
    [cal.preview, cal.filed, cal.filing.kind],
    [true, false, 'quarter'],
    'quarterly, nothing filed'
  );
  t.notOk(
    JSON.stringify(cal.entries).match(/\blate\b|\bfiled\b/i),
    'never "late" or "filed"'
  );
});

test('the card: the year of the next return due (January 2027 stays on 2026); the bank list by its key', async (t) => {
  const jan = await householdReturnsCard(quan.fyo, '2027-01-10', undefined, false);
  t.deepEqual(
    [jan.year, jan.openedKey, jan.refused, !!jan.tableOnly],
    [2026, '2026-Q4', null, false],
    'January 2027: 2026, Q4 opened; 2027 is in the table, so no such line'
  );
  t.deepEqual(
    jan.calendar!.entries.filter((e) => e.when === 'next').map((e) => e.key),
    ['2026-Q4'],
    'Q4 is the next due'
  );
  const feb = await householdReturnsCard(quan.fyo, '2027-02-15', undefined, false);
  t.deepEqual(
    [feb.year, feb.openedKey, feb.calendar!.entries.some((e) => e.when === 'next')],
    [2027, '2027', true],
    'after 31/01/2027: 2027, whose notice comes next'
  );
  const late = await householdReturnsCard(quan.fyo, '2028-02-15', undefined, false);
  t.deepEqual(
    [late.year, late.openedKey, /2026, 2027/.test(late.tableOnly?.en ?? '')],
    [2027, '2027', true],
    'February 2028: 2027 stays, as 2028 is not in the table (task vn12)'
  );
  const older = await householdReturnsCard(quan.fyo, '2028-02-15', '2026-Q4', false);
  t.deepEqual(
    [older.year, older.openedKey, older.tableOnly],
    [2026, '2026-Q4', null],
    'an earlier year’s list: not said of it (the verifier, v12)'
  );
  const bk = await householdReturnsCard(quan.fyo, TODAY, '2026-bkstk', true);
  t.deepEqual([bk.openedKey, bk.opened, bk.askedIgnored], ['2026-bkstk', null, null], 'the bank list opened by its key');
  for (const asked of ['2025', '2025-bkstk', '2027-Q1', 'nonsense'])
    t.deepEqual(
      [(await householdReturnsCard(quan.fyo, TODAY, asked, false)).askedIgnored],
      [asked],
      `"${asked}": the default instead, named`
    );
  const cal = await householdReturnsCalendar(quan.fyo, 2026, TODAY);
  const bkEntry = cal.entries.find((e) => e.form === '01/BK-STK')!;
  t.deepEqual(
    [bkEntry.key, typeof bkEntry.accounts, bkEntry.missing! <= bkEntry.accounts!],
    ['2026-bkstk', 'number', true],
    'the 01/BK-STK entry: its key and how many accounts lack details'
  );
});

test('monthly (L-4): last year over 50 bn, 01/CNKD each month from the crossing', async (t) => {
  const big = await company('Bán Sỉ Thử');
  await items(big, [['Hàng Sỉ Thử', 'Bán sỉ', '5111']]);
  await setup(big.fyo, groups([['Bán sỉ', 'goods']]));
  let posted = true;
  try {
    await sale(big, '2025-12-10', 'Hàng Sỉ Thử', 51000);
  } catch {
    posted = false;
  }
  t.ok(posted, 'a 2025 sale of 51 bn posted');
  await sale(big, '2026-01-10', 'Hàng Sỉ Thử', 600);
  await sale(big, '2026-03-10', 'Hàng Sỉ Thử', 500);
  await sale(big, '2026-04-10', 'Hàng Sỉ Thử', 100);
  const cal = await householdReturnsCalendar(big.fyo, 2026, TODAY);
  t.equal(cal.filing.kind, 'month', 'monthly');
  const months = cal.entries.filter((e) => e.form === '01/CNKD');
  t.deepEqual(
    [months[0].key, months[0].due, months[1].key, months.length],
    ['2026-03', '2026-04-20', '2026-04', 10],
    'March (the crossing) to December, due the 20th'
  );
  const mar = await householdReturn(big.fyo, { month: '2026-03' }, TODAY);
  t.deepEqual(
    [mar.form, (mar as Any).due.date, (mar as Any).span.from],
    ['01/CNKD', '2026-04-20', '2026-01-01'],
    "March's return, from 1 January"
  );
  t.deepEqual(
    (mar as Any).rows.map(cells),
    [['1.1', M(1100), M(11), M(1100), M(1000), M(0.5)]],
    'row 1.1: the year to March, the allowance, PIT 0.5 % × 100 m'
  );
  t.ok(keys(mar).includes('monthly'), 'said');
  const q = await householdReturn(big.fyo, { quarter: '2026-Q2' }, TODAY);
  t.ok(keys(q).includes('monthly'), 'a quarter asked of a monthly filer: said');
});

/* ------------------------------------------------------------------ */
/* At 1 bn or less                                                     */
/* ------------------------------------------------------------------ */

let small: Co;

test('at 1 bn or less: 01/TKN-CNKD, revenue only; a quarter has none; BK-STK by 31/07/2026', async (t) => {
  small = await company('Nhỏ Thử');
  await items(small, [
    ['Hàng Nhỏ Thử', 'Bán tạp hóa', '5111'],
    ['Cơm Nhỏ Thử', 'Quán ăn', '5113'],
    ['Hoa Hồng Nhỏ', 'Đại lý bảo hiểm', '5113'],
  ]);
  await setup(
    small.fyo,
    groups([
      ['Bán tạp hóa', 'goods'],
      ['Quán ăn', 'production'],
      ['Đại lý bảo hiểm', 'agents'],
    ])
  );
  await sale(small, '2026-03-10', 'Hàng Nhỏ Thử', 400);
  await sale(small, '2026-04-10', 'Cơm Nhỏ Thử', 100);
  await sale(small, '2026-05-10', 'Hoa Hồng Nhỏ', 10);
  const y = await householdReturn(small.fyo, { year: 2026 }, TODAY);
  t.deepEqual(
    [y.form, (y as Any).due.date, (y as Any).due.basis],
    ['01/TKN-CNKD', '2027-01-31', 'Decree 68/2026 Art. 8(1)(a)'],
    'the yearly notice, due 31/01/2027'
  );
  t.deepEqual(
    (y as Any).lines.map((l: Any) => [
      l.line,
      l.group,
      l.cells.revenue,
      l.cells.notSubject,
    ]),
    [
      ['[08]', 1, M(400), M(0)],
      ['[08]', 4, M(100), M(0)],
    ],
    'I.1 [08]: groups (1) and (4)'
  );
  t.deepEqual(
    [
      (y as Any).agents.line,
      (y as Any).agents.cells.revenue,
      (y as Any).total.code,
      (y as Any).total.revenue,
    ],
    ['[10]', M(10), '[13]', M(510)],
    'agents on I.3 [10]; [13] 510 m'
  );
  t.ok(
    keys(y).includes('revenueOnly') &&
      !keys(y).includes('taxCodeMissing') === false,
    'revenue only; the tax code is missing, said'
  );
  t.equal((y as Any).givenBack, null, 'nothing given back');
  t.ok(
    (y as Any).checks.every((c: Any) => c.ties),
    'ties'
  );
  const q2 = await householdReturn(small.fyo, { quarter: '2026-Q2' }, TODAY);
  t.deepEqual(
    [q2.form, q2.reason, (q2 as Any).notice.due],
    [null, 'under', '2027-01-31'],
    'Q2: no return, the notice instead'
  );
  const cal = await householdReturnsCalendar(small.fyo, 2026, TODAY);
  t.deepEqual(
    cal.entries.map((e) => [e.form, e.due, e.dueBasis]),
    [
      ['01/BK-STK', '2026-07-31', 'Circular 50/2026 Art. 4(2)'],
      ['01/TKN-CNKD', '2027-01-31', 'Decree 68/2026 Art. 8(1)(a)'],
    ],
    'BK-STK by 31/07/2026; the notice by 31/01/2027'
  );
});

test('back under at year end (verdict-v1 S2-1): Q2–Q4 listed; Q4 gives it back once, the notice asks nothing again', async (t) => {
  const back = await company('Hoàn Thử');
  await items(back, [['Hàng Hoàn Thử', 'Bán tạp hóa', '5111']]);
  await setup(back.fyo, groups([['Bán tạp hóa', 'goods']]));
  await sale(back, '2026-02-10', 'Hàng Hoàn Thử', 600);
  const may = await sale(back, '2026-05-10', 'Hàng Hoàn Thử', 500);
  await giveBack(back, may, '2026-11-10');
  const cal = await householdReturnsCalendar(back.fyo, 2026, TODAY);
  t.deepEqual(
    cal.entries.map((e) => [e.key, e.form, e.due]),
    [
      ['2026-bkstk', '01/BK-STK', '2026-07-31'],
      ['2026-Q2', '01/CNKD', '2026-07-31'],
      ['2026-Q3', '01/CNKD', '2026-10-31'],
      ['2026-Q4', '01/CNKD', '2027-01-31'],
      ['2026', '01/TKN-CNKD', '2027-01-31'],
    ],
    "the year's 01/CNKD from the crossing (Q2–Q4), and the notice: the year ended at 1 bn or less"
  );
  t.equal(
    cal.entries.find((e) => e.form === '01/BK-STK')!.dueBasis,
    'Circular 18/2026 Art. 4(1)(d)',
    'over by 31/07: 01/BK-STK with the first return, not the "1 bn or less" basis'
  );
  const totals = [] as Any[];
  for (const q of ['2026-Q2', '2026-Q3', '2026-Q4']) {
    const r = (await householdReturn(back.fyo, { quarter: q }, TODAY)) as Any;
    t.equal(r.form, '01/CNKD', `${q}: a 01/CNKD`);
    totals.push(r.totals.due);
  }
  t.deepEqual(
    totals.map((d) => [d.vat, d.pit]),
    [
      [M(11), M(0.5)],
      [M(0), M(0)],
      [M(-11), M(-0.5)],
    ],
    'Q2 declares 11 m / 500,000, Q4 gives it back'
  );
  const y = (await householdReturn(back.fyo, { year: 2026 }, TODAY)) as Any;
  t.deepEqual(
    [y.form, y.total.revenue, 'refund' in y, y.givenBack],
    [
      '01/TKN-CNKD',
      M(600),
      false,
      {
        declaredThrough: '2026-Q3',
        by: '2026-Q4',
        vat: M(11),
        pit: M(0.5),
        offset: null,
      },
    ],
    'the notice: nothing to ask back again; it names the return that gave it back'
  );
  const net = (k: 'vat' | 'pit') =>
    totals.reduce((a, d) => a + Number(d[k]), 0) +
    Number(y.refund?.[k] ?? 0);
  t.deepEqual(
    [net('vat'), net('pit')],
    [0, 0],
    'the returns and the notice give back no more than was declared'
  );
  t.ok(keys(y).includes('givenBack'), 'said once, naming Q4');
  // Task vn12 (#188): what comes back is at the full rate, said its own way.
  const said = (x: Any, key: string) =>
    (x.notes as Any[]).find((n) => n.key === key)?.words.en ?? '';
  t.match(said(y, 'givenBack'), /less comes back/, 'on the notice');
  const gave = (y.notes as Any[]).find((n) => n.key === 'givenBack').words;
  t.deepEqual(
    [/accountant/gi, /kế toán/gi, /księgow/gi].map(
      (re, i) => [gave.en, gave.vi, gave.pl][i].match(re)?.length
    ),
    [1, 1, 1],
    'the accountant named once (vn12 follow-up 5)'
  );
  t.match(
    said(await householdReturn(back.fyo, { quarter: '2026-Q4' }, TODAY), 'vatCut'),
    /less comes back/,
    'on the 01/CNKD that gives it back'
  );
  t.match(
    said(await householdReturn(back.fyo, { quarter: '2026-Q2' }, TODAY), 'vatCut'),
    /up to a fifth/,
    'not on the one that declared it'
  );
  const book = (
    await invokeAgentTool(back.fyo, 'get_accounting_book', {
      book: 'VN-S2a-HKD',
      fromDate: '2026-10-01',
      toDate: '2026-12-31',
    })
  ).result as Any;
  t.deepEqual(
    (book.sections as Any[])
      .flatMap((x) => x.rows)
      .filter((r) => /^payableVatCut/.test(r.kind))
      .map((r) => [r.kind, r.cells.amount]),
    [['payableVatCutBack', '']],
    'and in S2a, with no amount'
  );
  const q4 = (await householdReturn(back.fyo, { quarter: '2026-Q4' }, TODAY)) as Any;
  t.ok(keys(q4).includes('backUnder'), "Q4's note");
});

test('vn8: a PIT of 20,000 given back is offset, the VAT of 10.04 m is not (each tax on its own)', async (t) => {
  const tiny = await company('Hoàn Nhỏ Thử');
  await items(tiny, [['Hàng Hoàn Nhỏ', 'Bán tạp hóa', '5111']]);
  await setup(tiny.fyo, groups([['Bán tạp hóa', 'goods']]));
  await sale(tiny, '2026-02-10', 'Hàng Hoàn Nhỏ', 600);
  const may = await sale(tiny, '2026-05-10', 'Hàng Hoàn Nhỏ', 404);
  await giveBack(tiny, may, '2026-11-10');
  const y = (await householdReturn(tiny.fyo, { year: 2026 }, TODAY)) as Any;
  t.deepEqual(
    [y.givenBack.vat, y.givenBack.pit, y.givenBack.offset?.taxes],
    [M(10.04), M(0.02), ['pit']],
    '1 % × 1.004 bn and 0.5 % × 4 m given back; only the PIT is 50,000 or less'
  );
  t.deepEqual(
    [y.givenBack.offset.upTo, y.givenBack.offset.basis, y.givenBack.offset.url],
    [
      '50000.00',
      'Decree 252/2026/NĐ-CP Art. 29(4)(b)',
      HOUSEHOLD_GAZETTE.nd252,
    ],
    'its basis, read on the signed text'
  );
  const w = (y.notes as Any[]).find((n) => n.key === 'givenBackSmall').words;
  t.ok(
    w.en.startsWith('The PIT given back is 50,000 đồng or less') &&
      w.vi.includes('Nghị định 252/2026/NĐ-CP Điều 29 khoản 4 điểm b') &&
      w.pl.includes('art. 29 ust. 4 lit. b') &&
      /Pacioli’s reading/.test(w.en),
    'said, citing the article, as Pacioli’s reading'
  );
});

test('vn8 pure: smallTaxes, each tax on its own, 50,000 offset and 50,001 not', (t) => {
  const fyo = getTestFyo();
  const P = (n: number) => fyo.pesa(n);
  const at = (vat: number, pit: number | null) =>
    smallTaxes(P(vat), pit === null ? null : P(pit), 50_000);
  t.deepEqual(at(50_000, null), ['vat'], 'VAT 50,000: offset');
  t.equal(at(50_001, null), null, 'VAT 50,001: refunded');
  t.deepEqual(at(0, 50_000), ['pit'], 'PIT 50,000, no VAT: the PIT');
  t.equal(at(0, 50_001), null, 'PIT 50,001: refunded');
  t.deepEqual(
    at(30_000, 30_000),
    ['vat', 'pit'],
    '30,000 each (60,000 together): both offset, each on its own'
  );
  t.equal(at(0, 0), null, 'nothing given back: nothing said');
  t.equal(at(-10, null), null, 'a negative is not given back');
  t.end();
});

test('the card at 1 bn or less in July: 01/BK-STK is next, the notice opens', async (t) => {
  const jul = await householdReturnsCard(small.fyo, '2026-07-01', undefined, false);
  t.deepEqual(
    jul.calendar!.entries.map((e) => [e.key, e.when]),
    [
      ['2026-bkstk', 'next'],
      ['2026', 'later'],
    ],
    'BK-STK by 31/07 is next'
  );
  t.deepEqual([jul.openedKey, jul.opened?.form], ['2026', '01/TKN-CNKD'], 'the notice opens, not the bank list');
  const cal = await householdReturnsCalendar(small.fyo, 2026, TODAY);
  t.deepEqual(
    [cal.entries[0].form, cal.entries[0].accounts, cal.entries[0].missing],
    ['01/BK-STK', cal.entries[0].accounts, cal.entries[0].accounts],
    'no details yet: every account missing'
  );
});

test('the re-crossing year: returns from the first crossing on', async (t) => {
  const cal = await householdReturnsCalendar(again.fyo, 2026, TODAY);
  t.deepEqual(
    cal.entries.filter((e) => e.form === '01/CNKD').map((e) => e.period.key),
    ['2026-Q2', '2026-Q3', '2026-Q4'],
    'Q2, Q3 and Q4'
  );
});

test('vn8 (#140): the re-crossing year names the first crossing; Q4 is not "the first return"', async (t) => {
  const r = (asked: Record<string, unknown>) =>
    householdReturn(again.fyo, asked, TODAY) as Promise<Any>;
  const q1 = await r({ quarter: '2026-Q1' });
  t.deepEqual(
    [q1.reason, q1.crossing?.key],
    ['beforeCrossing', '2026-Q2'],
    "Q1: no return of its own; Q2's 01/CNKD carries it (not Q4's)"
  );
  const y = await r({ year: 2026 });
  t.deepEqual(
    [y.reason, y.crossing?.key],
    ['over', '2026-Q2'],
    'the year: 01/CNKD for each period from Q2, as the calendar lists'
  );
  const q2 = await r({ quarter: '2026-Q2' });
  t.deepEqual(
    [keys(q2).includes('crossingSpan'), keys(q2).includes('crossingSpanAgain')],
    [true, false],
    "Q2: the year's first return"
  );
  const q4 = await r({ quarter: '2026-Q4' });
  t.deepEqual(
    [keys(q4).includes('crossingSpan'), keys(q4).includes('crossingSpanAgain')],
    [false, true],
    'Q4: over again, not the first return'
  );
  t.ok(
    (q4.notes as Any[]).some(
      (n) => n.key === 'crossingSpanAgain' && n.words.vi.includes('10/11/2026')
    ),
    'naming 10/11/2026'
  );
  t.equal(q4.span.from, '2026-01-01', 'its span still from 1 January');
});

test('vn8 (#140): over at Q1 end, back under in Q2, over and back within Q3: the notice names Q2', async (t) => {
  const twice = await company('Tạp Hóa Hai Lần');
  await items(twice, [['Hàng Hai Lần', 'Bán tạp hóa', '5111']]);
  await sale(twice, '2026-02-10', 'Hàng Hai Lần', 600);
  const mar = await sale(twice, '2026-03-10', 'Hàng Hai Lần', 500);
  await giveBack(twice, mar, '2026-05-05');
  const aug = await sale(twice, '2026-08-10', 'Hàng Hai Lần', 500);
  await giveBack(twice, aug, '2026-09-05');
  const y = (await householdReturn(twice.fyo, { year: 2026 }, TODAY)) as Any;
  t.deepEqual(
    [y.form, y.givenBack?.declaredThrough, y.givenBack?.by],
    ['01/TKN-CNKD', '2026-Q1', '2026-Q2'],
    'Q1 declared, Q2 gave it back (not lost to the later crossing in Q3)'
  );
  const q3 = (await householdReturn(
    twice.fyo,
    { quarter: '2026-Q3' },
    TODAY
  )) as Any;
  t.notOk(
    keys(q3).includes('crossingSpan') || keys(q3).includes('crossingSpanAgain'),
    'Q3 ends under: no crossing note'
  );
});

test('vn8 (#140): over and back within Q1, over for good in Q2: the first return is Q2', async (t) => {
  const q1 = await company('Tạp Hóa Quý Một');
  await items(q1, [['Hàng Quý Một', 'Bán tạp hóa', '5111']]);
  await sale(q1, '2026-02-10', 'Hàng Quý Một', 600);
  const mar = await sale(q1, '2026-03-10', 'Hàng Quý Một', 500);
  await giveBack(q1, mar, '2026-03-20');
  await sale(q1, '2026-05-10', 'Hàng Quý Một', 500);
  const r = (asked: Record<string, unknown>) =>
    householdReturn(q1.fyo, asked, TODAY) as Promise<Any>;
  const y = await r({ year: 2026 });
  t.deepEqual(
    [y.reason, y.crossing?.key],
    ['over', '2026-Q2'],
    'the year: from Q2 (Q1 ended under, no return of its own)'
  );
  const first = await r({ quarter: '2026-Q1' });
  t.deepEqual(
    [first.reason, first.crossing?.key],
    ['beforeCrossing', '2026-Q2'],
    "Q1: carried by Q2's 01/CNKD"
  );
  const q2 = await r({ quarter: '2026-Q2' });
  t.ok(
    keys(q2).includes('crossingSpan') &&
      !keys(q2).includes('crossingSpanAgain'),
    "Q2 is the year's first return"
  );
  const cal = await householdReturnsCalendar(q1.fyo, 2026, TODAY);
  t.deepEqual(
    cal.entries.filter((e) => e.form === '01/CNKD').map((e) => e.period.key),
    ['2026-Q2', '2026-Q3', '2026-Q4'],
    'the calendar agrees'
  );
});

test('vn8 (verifier F-1): over on Q2’s first day, back under within Q2, over in Q3: Q3 is the first return', async (t) => {
  const d1 = await company('Tạp Hóa Ngày Đầu');
  await items(d1, [['Hàng Ngày Đầu', 'Bán tạp hóa', '5111']]);
  await sale(d1, '2026-02-10', 'Hàng Ngày Đầu', 600);
  const apr = await sale(d1, '2026-04-01', 'Hàng Ngày Đầu', 500);
  await giveBack(d1, apr, '2026-05-05');
  await sale(d1, '2026-08-10', 'Hàng Ngày Đầu', 500);
  const q3 = (await householdReturn(
    d1.fyo,
    { quarter: '2026-Q3' },
    TODAY
  )) as Any;
  t.deepEqual(
    [keys(q3).includes('crossingSpan'), keys(q3).includes('crossingSpanAgain')],
    [true, false],
    'Q2 ended under (no return of its own): Q3 is the year’s first return'
  );
});

/* ------------------------------------------------------------------ */
/* Refusals and periods                                                */
/* ------------------------------------------------------------------ */

test('refused: other years, periods not started, a non-household; one period only', async (t) => {
  t.match(
    await quan.refusal('get_household_return', { year: 2025 }),
    /YEAR_NOT_IN_TABLE/,
    '2025 refused'
  );
  t.match(
    await quan.refusal('get_household_return', { quarter: '2028-Q1' }),
    /YEAR_NOT_IN_TABLE/,
    '2028 refused'
  );
  t.match(
    await quan.refusal('get_household_return', {
      quarter: '2026-Q1',
      year: 2026,
    }),
    /exactly one/,
    'two periods refused'
  );
  t.match(
    await quan.refusal('get_household_return', { quarter: '2026-Q5' }),
    /not a quarter/,
    'not a quarter'
  );
  t.match(
    await quan.refusal('get_household_return', { month: '2026-13' }),
    /not a month/,
    'not a month'
  );
  let started = '';
  try {
    await householdReturn(quan.fyo, { quarter: '2026-Q4' }, '2026-09-30');
  } catch (e) {
    started = String((e as Any).message);
  }
  t.match(started, /hasn't started/, 'a quarter not started');
  const firm = await company('Công Ty Thử 135', 'tt133');
  t.match(
    await firm.refusal('get_household_return', { year: 2026 }),
    /NOT_HOUSEHOLD/,
    'a company refused'
  );
  t.match(
    await firm.refusal('get_household_bank_accounts_notice', {}),
    /NOT_HOUSEHOLD/,
    'its bank list too'
  );
});

test('a month asked by a quarterly filer: its figures, with the note', async (t) => {
  const m = await quan.read('get_household_return', { month: '2026-11' });
  t.deepEqual(
    [m.form, m.period.kind, m.due.date, m.filing.kind],
    ['01/CNKD', 'month', '2026-12-20', 'quarter'],
    'a month: due the 20th of the next month; the filer is quarterly'
  );
  t.ok(keys(m).includes('quarterly'), 'said');
});

/* ------------------------------------------------------------------ */
/* 01/BK-STK                                                           */
/* ------------------------------------------------------------------ */

test('01/BK-STK: from the Bank accounts; the agent records details; statuses; the number masked', async (t) => {
  const before = await quan.read('get_household_bank_accounts_notice', {});
  t.ok(
    before.rows.length >= 1,
    `the chart's Bank accounts listed (${before.rows
      .map((r: Any) => r.account)
      .join(', ')})`
  );
  t.ok(
    before.rows.every((r: Any) => r.missing && r.status === 'first'),
    'none has details: missing, first notice'
  );
  t.equal(before.complete, false, 'incomplete');
  const bank = before.rows[0].account as string;
  const set = (extra: Record<string, unknown>) =>
    quan.write('set_household_payment_account', {
      account: bank,
      kind: 'bank',
      number: '0000 0000 0135',
      holder: 'Chủ Hộ Thử',
      institution: 'Ngân hàng Mẫu',
      ...extra,
    });
  const first = await set({});
  t.deepEqual(
    [first.account.status, first.account.details.number, first.account.setBy],
    ['first', '********0135', 'household-agent'],
    'first notice; the answer gives the last four; who set it'
  );
  const calls = (await quan.fyo.db.getAllRaw('AgentToolCall', {
    fields: ['request'],
    filters: { tool: 'set_household_payment_account' },
  })) as Any[];
  t.ok(
    calls.length &&
      calls.every(
        (c) =>
          !String(c.request).includes('000000000135') &&
          !String(c.request).includes('0000 0000 0135')
      ),
    'the tool-call log keeps the number masked'
  );
  const told = await set({ notifiedOn: '2026-07-20' });
  t.deepEqual(
    [told.account.status, told.account.notifiedOn],
    ['notified', '2026-07-20'],
    'notified, the owner says'
  );
  t.ok(told.account.statusWords.vi.includes('20/07/2026'), 'said with the day');
  const moved = await set({ number: '0000 0000 0136' });
  t.equal(moved.account.status, 'changed', 'a new number: details changed');
  const shut = await set({ number: '0000 0000 0136', closedOn: '2026-12-01' });
  t.equal(shut.account.status, 'closed', 'closed');
  // The tool stamps setAt with the real clock and keeps rows set on or
  // before the day read, so read on the company's real today, the day the
  // tool itself uses (a pinned TODAY drops them once that day has passed).
  const owner = await householdPaymentAccounts(
    quan.fyo,
    await companyToday(quan.fyo),
    true
  );
  const row = owner.rows.find((r) => r.account === bank)!;
  t.deepEqual(
    [row.details!.number, row.history, owner.numbers],
    ['000000000136', 4, 'whole'],
    "the owner's page: the whole number, four rows of history"
  );
  t.match(
    await quan.refusal('set_household_payment_account', {
      idempotencyKey: 'hh3-cash',
      agentId: 'a',
      reason: 'r',
      account: '1111',
      kind: 'bank',
      number: '0000',
      holder: 'x',
      institution: 'y',
    }),
    /NOT_BANK_ACCOUNT/,
    'a cash account refused'
  );
  t.match(
    await quan.refusal('set_household_payment_account', {
      idempotencyKey: 'hh3-empty',
      agentId: 'a',
      reason: 'r',
      account: bank,
      kind: 'bank',
      number: '0000',
      holder: '  ',
      institution: 'y',
    }),
    /VALIDATION_ERROR holder/,
    'an empty holder refused'
  );
  t.match(
    await quan.refusal('set_household_payment_account', {
      idempotencyKey: 'hh3-future',
      agentId: 'a',
      reason: 'r',
      account: bank,
      kind: 'bank',
      number: '0000',
      holder: 'x',
      institution: 'y',
      notifiedOn: '2099-01-01',
    }),
    /after today/,
    'a future day refused'
  );
});

test('the page: the returns card; the bank number whole for the owner only', async (t) => {
  const view = (token: string, query: Record<string, string> = {}) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'household',
        params: {},
        query: { from: '2026-01-01', to: '2026-12-31', ...query },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => quan.fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const ctx = {
    id: 'main',
    fyo: () => quan.fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => undefined,
  };
  await runInCompany(ctx, async () => {
    const owner = await view(APPROVER_TOKEN);
    t.equal(owner.status, 200, 'the owner reads the page');
    const card = owner.payload.household.returns;
    t.ok(card.calendar.entries.length >= 3, 'the year’s returns listed');
    t.equal(card.opened.form, '01/CNKD', 'a return opened by default');
    const row = (c: Any) => c.bank.rows.find((r: Any) => r.details);
    t.deepEqual(
      [card.bank.numbers, row(card).details.number],
      ['whole', '000000000136'],
      'the owner sees the whole number'
    );
    const asked = await view(APPROVER_TOKEN, { return: '2026-Q3' });
    t.deepEqual(
      [
        asked.payload.household.returns.openedKey,
        asked.payload.household.returns.opened.span.from,
      ],
      ['2026-Q3', '2026-01-01'],
      'the asked return opened'
    );
    // PUX hh3 ask 2 S1-1: the bank list's key and junk through the view.
    const bk = await view(APPROVER_TOKEN, { return: '2026-bkstk' });
    t.deepEqual(
      [bk.status, bk.payload.household?.returns?.openedKey, bk.payload.household?.returns?.askedIgnored],
      [200, '2026-bkstk', null],
      'the view opens the bank list by its key (10 characters)'
    );
    const junk = await view(APPROVER_TOKEN, { return: 'nonsense-in-the-address-99' });
    t.deepEqual(
      [junk.status, junk.payload.household?.returns?.askedIgnored],
      [200, 'nonsense-in-the-address-99'],
      'junk in the address: the default, named, not an error'
    );
    const odd = await view(APPROVER_TOKEN, { return: '2027-Q1' });
    t.equal(
      odd.payload.household.returns.askedIgnored,
      '2027-Q1',
      'a period not started: ignored, said'
    );
    for (const kind of ['viewer', 'approver'] as const) {
      const made = await makeCredential(
        quan.fyo,
        { kind, fullName: `Người ${kind} Thử` },
        { approverId: 'Chủ Hộ', approverKind: 'human', reason: 'hh3 test' }
      );
      const other = await view(made.token);
      t.equal(other.status, 200, `a ${kind} reads the page`);
      const c = other.payload.household.returns;
      t.deepEqual(
        [c.bank.numbers, row(c).details.number],
        ['lastFour', '********0136'],
        `a ${kind} sees the last four only`
      );
    }
  });
});

test('pure: [09] from the rows', (t) => {
  const r = (o: Record<string, unknown>) =>
    ({
      name: '1',
      account: 'a',
      kind: 'bank',
      number: '0001',
      holder: 'h',
      institution: 'i',
      notifiedOn: null,
      closedOn: null,
      setBy: 's',
      setAt: '2026-01-01',
      reason: null,
      toolCall: null,
      ...o,
    } as Any);
  t.equal(
    paymentAccountStatus([r({})], false, TODAY).status,
    'first',
    'never notified: first'
  );
  t.equal(
    paymentAccountStatus([r({ notifiedOn: '2026-02-01' })], false, TODAY)
      .status,
    'notified',
    'notified'
  );
  t.equal(
    paymentAccountStatus(
      [r({ notifiedOn: '2026-02-01' }), r({ holder: 'h2' })],
      false,
      TODAY
    ).status,
    'changed',
    'holder changed'
  );
  t.equal(
    paymentAccountStatus([r({ notifiedOn: '2026-02-01' }), r({})], false, TODAY)
      .status,
    'notified',
    'saved again, same details'
  );
  t.equal(
    paymentAccountStatus([r({ notifiedOn: '2026-02-01' })], true, TODAY).status,
    'closed',
    'ledger account disabled'
  );
  t.equal(
    paymentAccountStatus([r({ closedOn: '2026-12-31' })], false, TODAY).status,
    'first',
    'closed later than the day: not yet'
  );
  t.end();
});

test('cleanup', async (t) => {
  for (const fyo of opened) await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
