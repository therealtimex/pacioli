/**
 * Pacioli (#188): a household's goods that come back after the period of
 * their sale (agent-tools/householdCutReturns.ts), by finance-architect's
 * reading: sold with the temporary VAT cut, only the reduced VAT comes off.
 *
 * Synthetic (shared rule 9), in millions. Goods: VAT 1 %, PIT 0.5 %; food:
 * VAT 3 %, PIT 1.5 %. The cut is a fifth of the VAT rate.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { householdReturn } from 'agent-tools/householdReturns';
import { setHouseholdVatCut } from 'agent-tools/householdVatCutOwner';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';

pinClock('2027-04-10T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-returns-188-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 2027';

const opened: Fyo[] = [];

async function company(
  name: string,
  from = '2026-01-01',
  to = '2026-12-31',
  file = ':memory:'
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'NH Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'household',
    fiscalYearStart: from,
    fiscalYearEnd: to,
  } as NewCompanyOptions);
  await setupInstance(file, options, fyo);
  opened.push(fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: CUSTOMER,
      role: 'Customer',
      defaultAccount: await leaf(fyo, '131'),
    })
    .sync();
  return fyo;
}

/** The posting account for a code: itself, or its first leaf. */
async function leaf(fyo: Fyo, code: string): Promise<string> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountNumber: code },
  })) as { name: string }[];
  if (!rows.length) throw new Error(`no account ${code}`);
  let name = rows[0].name;
  for (;;) {
    if (!(await fyo.getValue(ModelNameEnum.Account, name, 'isGroup')))
      return name;
    const kids = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { parentAccount: name },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[];
    name = kids[0].name;
  }
}

/** A posted journal entry; lines are [code, + debit / − credit, millions]. */
async function journal(
  fyo: Fyo,
  date: string,
  remark: string,
  lines: [string, number][]
) {
  const accounts = [];
  for (const [code, v] of lines)
    accounts.push({
      account: await leaf(fyo, code),
      debit: fyo.pesa(v > 0 ? v * 1_000_000 : 0),
      credit: fyo.pesa(v < 0 ? -v * 1_000_000 : 0),
    });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    userRemark: remark,
    accounts,
  });
  await je.sync();
  await je.submit();
}

async function item(fyo: Fyo, name: string, line: string, account: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name,
      rate: fyo.pesa(1),
      for: 'Sales',
      itemType: account === '5113' ? 'Service' : 'Product',
      incomeAccount: await leaf(fyo, account),
      businessLine: line,
    })
    .sync();
}

/** One posted invoice of one line, in millions. */
async function sale(fyo: Fyo, date: string, name: string, millions: number) {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: new Date(`${date}T10:00:00`),
  });
  await inv.append('items', {
    item: name,
    // A million each, so that a part can come back.
    quantity: Math.abs(millions),
    rate: fyo.pesa(millions < 0 ? -1_000_000 : 1_000_000),
  });
  await inv.sync();
  await inv.submit();
}

const approve = (fyo: Fyo, body: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'Chủ Hộ Thử',
        approverKind: 'human',
        reason: 'chủ hộ chọn (thử)',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

const status = (fyo: Fyo, s: string, effectiveFrom: string) =>
  approve(fyo, { householdTaxStatus: { status: s, effectiveFrom } });

const groups = (fyo: Fyo, lines: [string, string][], year = 2026) =>
  approve(fyo, {
    householdTaxSetup: {
      year,
      lines: lines.map(([businessLine, sectorGroup]) => ({
        businessLine,
        sectorGroup,
      })),
    },
  });

const read = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const TODAY = '2027-04-10';
/** The owner's save, as the page sends it (`seen`: the row it showed). */
const enter = (
  fyo: Fyo,
  period: string,
  lines: [string, number][],
  seen: string | null = null,
  today = TODAY
) =>
  setHouseholdVatCut(fyo, {
    period,
    seen,
    lines: lines.map(([sectorGroup, m]) => ({ sectorGroup, revenue: M(m) })),
    approverId: 'Chủ Hộ Thử',
    approverKind: 'human',
    reason: 'đã lập hóa đơn có giảm (thử)',
    today,
  });
const keys = (x: Any) => (x.notes as Any[]).map((n) => n.key);
const words = (x: Any, key: string) =>
  (x.notes as Any[]).find((n) => n.key === key)?.words;

async function household(
  name: string,
  sales: [string, string, number][],
  statuses: [string, string][] = [['revenuePercent', '2026-01-01']]
) {
  const fyo = await company(name);
  await item(fyo, 'Hàng', 'Bán hàng', '5111');
  await item(fyo, 'Ăn', 'Quán ăn', '5111');
  for (const [s, from] of statuses) await status(fyo, s, from);
  await groups(fyo, [
    ['Bán hàng', 'goods'],
    ['Quán ăn', 'production'],
  ]);
  for (const [day, what, m] of sales) await sale(fyo, day, what, m);
  return fyo;
}
const vatOf = (x: Any, group: string) =>
  (x.groups as Any[]).find((g) => g.group === group);

type Sale = [day: string, what: 'Hàng' | 'Ăn', millions: number];
const LINES: [string, string][] = [
  ['Bán hàng', 'goods'],
  ['Quán ăn', 'production'],
];
/** Sales, what the owner entered for 2026, and both years' groups. */
async function made(
  name: string,
  sales: Sale[],
  entered: [string, [string, number][]][] = []
) {
  const f = await household(name, sales);
  await groups(f, LINES, 2027);
  for (const [period, lines] of entered) await enter(f, period, lines);
  return f;
}
/** Goods back by a credit note for the invoice of that day, all or a part. */
async function back(f: Fyo, sold: string, date: string, millions?: number) {
  const rows = (await f.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'date', 'returnAgainst'],
  })) as Any[];
  const { name } = rows.find(
    (r) =>
      !r.returnAgainst && new Date(r.date).toISOString().slice(0, 10) === sold
  );
  const inv = (await f.doc.getDoc(ModelNameEnum.SalesInvoice, name)) as Any;
  const note = await inv.getReturnDoc();
  await note.set('date', new Date(`${date}T10:00:00`));
  await note.set('returnReason', 'Khách trả hàng (thử)');
  if (millions !== undefined) await note.items[0].set('quantity', -millions);
  await note.sync();
  await note.submit();
  return note.name as string;
}
const tax = (f: Fyo, quarter: string) =>
  read(f, 'get_household_tax', { quarter });
const RETURNS = [
  'cutReturned',
  'cutReturnMayBeLow',
  'cutReturnNoSale',
  'cutReturn2025',
  'returnOfYearWithoutVat',
  'returnsKeepUnder',
];
const told = (x: Any) => keys(x).filter((k: string) => RETURNS.includes(k));
const Q1 = '2027-Q1';
const ALL_Q4: [string, [string, number][]][] = [['2026-Q4', [['goods', 1200]]]];
const SOLD: Sale[] = [
  ['2026-11-10', 'Hàng', 100],
  ['2026-12-10', 'Hàng', 1100],
  ['2027-02-10', 'Hàng', 1500],
];

test('188: sold with the cut in 2026, back in 2027: only the reduced VAT comes off', async (t) => {
  const f = await made('Hộ Trả Hàng (thử)', SOLD, ALL_Q4);
  const none = await tax(f, Q1);
  t.deepEqual(
    [none.totals.vat, none.cutReturned, told(none)],
    [M(15), null, []]
  );
  const note = await back(f, '2026-11-10', '2027-03-10');
  const x = await tax(f, Q1);
  t.deepEqual(
    [x.totals.vat, x.cutReturned, told(x)],
    [M(14.2), { full: M(14), amount: M(0.2), net: M(14.2) }, ['cutReturned']],
    '15 − 0.8, not 15 − 1'
  );
  t.equal(
    x.totals.pit,
    M(2),
    'the income tax as before: 0.5 % × (1,400 − 1,000)'
  );
  const { en } = words(x, 'cutReturned');
  t.ok(
    en.includes(`came back: ${note}.`) &&
      (en.match(/200[,.]000/g) ?? []).length === 2,
    en
  );
  t.equal(vatOf(x, 'goods').vat, M(14.2));
  t.deepEqual(
    [vatOf(x, 'goods').vatFull, vatOf(x, 'goods').vatCutBack],
    [M(14), M(0.2)],
    'the group’s rows add up'
  );
  const form = (await householdReturn(f, { quarter: Q1 })) as Any;
  t.deepEqual(
    form.rows.map((r: Any) => [
      r.cells?.revenue ?? r.revenue,
      r.cells?.vat ?? r.vat,
    ]),
    [[M(1400), M(14.2)]],
    '01/CNKD: [11] less the return, [14] with what stays'
  );
  t.ok(
    ['cutReturned', 'cutReturnedColumn'].every((k) => keys(form).includes(k)),
    'and it says how'
  );
  t.ok(
    /In all, \[14\] is 14[,.]000[,.]000.* at the full rate, plus 200[,.]000/.test(
      words(form, 'cutReturnedColumn').en
    ),
    words(form, 'cutReturnedColumn').en
  );
  t.equal(form.vatCut, null, 'no Form 01 for it');
  const whole = await read(f, 'get_household_tax', {
    fromDate: '2027-01-01',
    toDate: '2027-03-09',
  });
  t.equal(whole.totals.vat, M(15), 'the day before: nothing yet');
  const days = await read(f, 'get_household_tax', {
    fromDate: '2027-03-05',
    toDate: '2027-03-20',
  });
  t.equal(days.totals.vat, M(-0.8), 'any dates: what the return takes off');
  t.end();
});

test('188: food, a part entered, two returns, nothing entered', async (t) => {
  const food = await made(
    'Hộ Trả Món (thử)',
    SOLD.map(([d, , n]) => [d, 'Ăn', n]),
    [['2026-Q4', [['production', 1200]]]]
  );
  await back(food, '2026-11-10', '2027-03-10');
  t.equal((await tax(food, Q1)).totals.vat, M(42.6), 'food: 45 − 2.4');

  const part = await made('Hộ Nhập Một Phần (thử)', SOLD, [
    ['2026-Q4', [['goods', 60]]],
  ]);
  await back(part, '2026-11-10', '2027-01-10', 40);
  t.equal((await tax(part, Q1)).totals.vat, M(14.68), '40 of 60: 15 − 0.32');
  await back(part, '2026-12-10', '2027-03-10', 40);
  t.equal(
    (await tax(part, Q1)).totals.vat,
    M(14.32),
    '80 back, 60 entered: 15 − 0.48 − 0.2'
  );
  const march = await read(part, 'get_household_tax', {
    fromDate: '2027-03-01',
    toDate: '2027-03-31',
  });
  t.equal(
    march.totals.vat,
    M(-0.36),
    'the second by itself: 20 left of the 60'
  );

  const plain = await made('Hộ Không Nhập (thử)', SOLD);
  await back(plain, '2026-11-10', '2027-03-10');
  const x = await tax(plain, Q1);
  t.deepEqual([x.totals.vat, told(x)], [M(14), []], 'the full rate was paid');
  t.end();
});

test('188: inside 2026', async (t) => {
  const sales: Sale[] = [
    ['2026-07-10', 'Hàng', 1200],
    ['2026-08-10', 'Hàng', 100],
    ['2026-11-10', 'Hàng', 300],
    ['2026-11-12', 'Ăn', 100],
  ];
  const f = await made('Hộ Trả Quý 4 (thử)', sales, [
    ['2026-Q3', [['goods', 1300]]],
  ]);
  const same = await tax(f, '2026-Q3');
  await back(f, '2026-08-10', '2026-12-10');
  t.deepEqual(await tax(f, '2026-Q3'), same, 'the quarter of the sale stays');
  let x = await tax(f, '2026-Q4');
  t.deepEqual(
    [vatOf(x, 'goods').vat, told(x)],
    [M(2.2), ['cutReturned']],
    'nothing entered for goods in Q4: 3 − 0.8'
  );
  await enter(f, '2026-Q4', [['production', 100]]);
  x = await tax(f, '2026-Q4');
  t.deepEqual(
    [x.totals.vat, x.vatCut.full, x.vatCut.cut, x.cutReturned.amount],
    [M(4.6), M(5), M(0.6), M(0.2)],
    'a cut and a return in two groups: 5 − 0.6 + 0.2'
  );
  t.ok(
    /5,000,000 at the full rate, less 600,000, plus 200,000 for goods/.test(
      words(x, 'vatCutEntered').en
    ),
    words(x, 'vatCutEntered').en
  );
  const form = (await householdReturn(f, { quarter: '2026-Q4' })) as Any;
  t.ok(
    /at the full rate, less the cut of 600[,.]000.*, plus 200[,.]000/.test(
      words(form, 'cutReturnedColumn').en
    ),
    words(form, 'cutReturnedColumn').en
  );
  const book = await read(f, 'get_accounting_book', {
    book: 'VN-S2a-HKD',
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
  });
  const amounts = Object.fromEntries(
    (book.sections as Any[])
      .flatMap((s) => s.rows)
      .filter((r: Any) => /^payableVat/.test(r.kind))
      .map((r: Any) => [
        r.kind,
        Number(String(r.cells.amount).replace(/[^\d-]/g, '')),
      ])
  );
  const n = (k: string) => amounts[k];
  t.equal(
    n('payableVatFull') - n('payableVatCutOff') + n('payableVatCutReturned'),
    n('payableVat'),
    'the book’s rows add up'
  );
  const row = (await f.db.getAllRaw('HouseholdVatCut', {
    fields: ['name', 'period'],
  })) as Any[];
  const seen = String(row.find((r) => r.period === '2026-Q4').name);
  await enter(f, '2026-Q4', [['goods', 200]], seen);
  x = await tax(f, '2026-Q4');
  t.deepEqual(
    [vatOf(x, 'goods').vat, told(x), x.cutReturned],
    [M(1.6), ['cutReturnMayBeLow'], null],
    'an amount for goods in Q4 may be less the return already: only said'
  );
  t.ok(/up to 200[,.]000/.test(words(x, 'cutReturnMayBeLow').en));
  t.end();
});

test('188: what an earlier return used up, and one inside its quarter', async (t) => {
  const f = await made(
    'Hộ Trả Dần (thử)',
    [
      ['2026-07-10', 'Hàng', 1200],
      ['2026-08-10', 'Hàng', 100],
      ['2026-09-01', 'Hàng', 50],
      ['2027-01-15', 'Hàng', 1200],
    ],
    [['2026-Q3', [['goods', 120]]]]
  );
  // Inside the quarter of its sale: the owner's 120 is less it already.
  await back(f, '2026-08-10', '2026-09-20');
  let x = await tax(f, '2026-Q3');
  t.deepEqual(
    [x.totals.vat, x.cutReturned, told(x)],
    [M(12.26), null, []],
    '1 % × 1,250 − 0.2 % × 120, and nothing said'
  );
  await back(f, '2026-09-01', '2026-12-10');
  x = await tax(f, '2026-Q4');
  t.equal(x.cutReturned?.amount, M(0.1), '50 of the 120: 0.2 % × 50');
  await back(f, '2026-07-10', '2027-02-10', 100);
  x = await tax(f, '2027-Q1');
  t.deepEqual(
    [x.totals.vat, x.cutReturned?.amount],
    [M(11.14), M(0.14)],
    '70 of the 120 are left: 1 % × 1,100 + 0.2 % × 70'
  );
  t.end();
});

test('188: it follows the year', async (t) => {
  const f = await made(
    'Hộ Qua Một Tỷ (thử)',
    [
      ['2026-11-10', 'Hàng', 100],
      ['2026-12-10', 'Hàng', 1100],
      ['2027-01-10', 'Hàng', 500],
      ['2027-04-05', 'Hàng', 800],
    ],
    ALL_Q4
  );
  await back(f, '2026-11-10', '2027-02-10');
  const [one, two] = [await tax(f, Q1), await tax(f, '2027-Q2')];
  t.deepEqual(
    [one.totals.vat, one.cutReturned, told(one)],
    [M(0), null, []],
    'at 1 billion or less: nothing'
  );
  t.deepEqual(
    [two.totals.vat, told(two)],
    [M(12.2), ['cutReturned']],
    'the quarter that passes it takes Q1’s return with it: 12 + 0.2'
  );
  t.end();
});

test('188: a year at 1 billion or less in these books', async (t) => {
  const sales: Sale[] = [
    ['2026-11-10', 'Hàng', 100],
    ['2026-12-10', 'Hàng', 700],
    ['2027-02-10', 'Hàng', 2000],
  ];
  const plain = await made('Hộ Dưới Một Tỷ (thử)', sales);
  await back(plain, '2026-11-10', '2027-03-10');
  let x = await tax(plain, Q1);
  t.deepEqual([x.totals.vat, told(x)], [M(19), ['returnOfYearWithoutVat']]);
  let en = words(x, 'returnOfYearWithoutVat').en as string;
  t.ok(
    /VAT by 1[,.]000[,.]000.* and its personal income tax by 500[,.]000/.test(
      en
    ),
    en
  );
  const late = await made('Hộ Vào Sổ Muộn (thử)', sales, [
    ['2026-Q4', [['goods', 800]]],
  ]);
  await back(late, '2026-11-10', '2027-03-10');
  x = await tax(late, Q1);
  t.deepEqual(
    [x.totals.vat, told(x)],
    [M(19.2), ['cutReturned', 'returnOfYearWithoutVat']],
    'an amount entered is a sign of VAT paid: both'
  );
  en = words(x, 'returnOfYearWithoutVat').en;
  t.ok(/VAT by 800[,.]000/.test(en), en);
  t.end();
});

test('188: last year’s goods take this year under 1 billion', async (t) => {
  const year = (n: number): Sale[] => [
    ['2026-11-10', 'Hàng', 100],
    ['2026-12-10', 'Hàng', 1100],
    ['2027-02-10', 'Hàng', n],
  ];
  const f = await made('Hộ Xuống Dưới (thử)', year(1050), ALL_Q4);
  const note = await back(f, '2026-11-10', '2027-03-10');
  let x = await tax(f, Q1);
  t.deepEqual(
    [x.totals.vat, x.totals.pit, told(x)],
    [M(0), M(0), ['returnsKeepUnder']]
  );
  const en = words(x, 'returnsKeepUnder').en as string;
  t.ok(
    en.includes(note) &&
      /revenue is 1[,.]050[,.]000[,.]000.* 10[,.]500[,.]000.* VAT and 250[,.]000/.test(
        en
      ),
    en
  );
  const form = (await householdReturn(f, { year: 2027 })) as Any;
  t.ok(form, 'the year’s return is made');
  const over = await made('Hộ Vẫn Trên (thử)', year(1150), ALL_Q4);
  await back(over, '2026-11-10', '2027-03-10');
  x = await tax(over, Q1);
  t.deepEqual([x.totals.vat, told(x)], [M(10.7), ['cutReturned']]);
  t.end();
});

test('188: a return that names no sale, and one of 2025', async (t) => {
  const f = await made(
    'Hộ Không Ghi (thử)',
    [['2025-08-10', 'Hàng', 50], ...SOLD],
    ALL_Q4
  );
  await sale(f, '2027-03-01', 'Hàng', -10);
  await back(f, '2025-08-10', '2027-03-02');
  const x = await tax(f, Q1);
  t.deepEqual(
    [x.totals.vat, told(x)],
    [M(14.4), ['cutReturnNoSale', 'cutReturn2025']],
    'the full rate, and said'
  );
  const plain = await made('Hộ Không Ghi 2 (thử)', SOLD);
  await sale(plain, '2027-03-01', 'Hàng', -10);
  t.deepEqual(
    told(await tax(plain, Q1)),
    [],
    'nothing entered: nothing to say'
  );
  t.end();
});

test('188: random households beside a plain calculation', async (t) => {
  // Its own arithmetic, in thousands of đồng: nothing of the module.
  let seed = 188;
  // The high bits: a generator like this repeats its low ones.
  const rnd = (n: number) => {
    seed = (seed * 1103515 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % n;
  };
  let differ = 0;
  let cases = 0;
  for (let i = 0; i < 24; i++) {
    const day = (m: number) =>
      `${m > 12 ? 2027 : 2026}-${String(((m - 1) % 12) + 1).padStart(2, '0')}`;
    const sales: Sale[] = [];
    for (let m = 1; m <= 15; m += 2)
      sales.push([
        `${day(m)}-${10 + rnd(9)}`,
        rnd(2) ? 'Hàng' : 'Ăn',
        100 + rnd(60) * 10,
      ]);
    const quarterOf = (d: string) =>
      `${d.slice(0, 4)}-Q${Math.ceil(Number(d.slice(5, 7)) / 3)}`;
    const groupOf = (w: string) => (w === 'Hàng' ? 'goods' : 'production');
    // Returns, each a part of an earlier sale.
    const returns: { of: Sale; on: string; n: number }[] = [];
    for (const of of sales)
      if (rnd(2)) {
        const m = Number(of[0].slice(0, 4)) * 12 + Number(of[0].slice(5, 7));
        const to = Math.min(m + 1 + rnd(6), 2027 * 12 + 3);
        if (to > m)
          returns.push({
            of,
            on: `${day(to - 2026 * 12)}-2${rnd(8)}`,
            n: (1 + rnd(10)) * 10,
          });
      }
    // Entered: a part of what is left of the quarter's own revenue.
    const net = (q: string, g: string) =>
      sales
        .filter((s) => quarterOf(s[0]) === q && groupOf(s[1]) === g)
        .reduce((a, s) => a + s[2], 0) -
      returns
        .filter((r) => quarterOf(r.on) === q && groupOf(r.of[1]) === g)
        .reduce((a, r) => a + r.n, 0);
    const entered = new Map<string, number>();
    for (const q of [1, 2, 3, 4].map((x) => `2026-Q${x}`))
      for (const g of ['goods', 'production'])
        if (net(q, g) > 0 && rnd(3))
          entered.set(`${q} ${g}`, Math.floor(net(q, g) / (1 + rnd(3))) || 1);
    const f = await made(`Hộ Ngẫu Nhiên ${i} (thử)`, sales);
    for (const r of returns) await back(f, r.of[0], r.on, r.n);
    for (const q of [1, 2, 3, 4].map((x) => `2026-Q${x}`)) {
      const lines = ['goods', 'production'].flatMap((g) =>
        entered.has(`${q} ${g}`)
          ? [[g, entered.get(`${q} ${g}`)!] as [string, number]]
          : []
      );
      if (lines.length) await enter(f, q, lines);
    }
    const pool = new Map(entered);
    const stays: { on: string; vat: number }[] = [];
    for (const r of [...returns].sort((a, b) => a.on.localeCompare(b.on))) {
      const g = groupOf(r.of[1]);
      const [from, on] = [quarterOf(r.of[0]), quarterOf(r.on)];
      if (from === on || !from.startsWith('2026')) continue;
      const has = pool.get(`${from} ${g}`) ?? 0;
      const n = Math.min(has, r.n);
      pool.set(`${from} ${g}`, has - n);
      if (!entered.has(`${on} ${g}`))
        stays.push({ on: r.on, vat: n * (g === 'goods' ? 0.002 : 0.006) });
    }
    // The year's VAT to a day: the rate on all of it once over 1 billion.
    const yearTo = (y: string, end: string) => {
      const within = (d: string) => d.startsWith(y) && d <= end;
      const of = (g: string) =>
        sales
          .filter((s) => within(s[0]) && groupOf(s[1]) === g)
          .reduce((a, s) => a + s[2], 0) -
        returns
          .filter((r) => within(r.on) && groupOf(r.of[1]) === g)
          .reduce((a, r) => a + r.n, 0);
      if (of('goods') + of('production') <= 1000) return 0;
      let vat = of('goods') * 0.01 + of('production') * 0.03;
      for (const [k, n] of entered) {
        const [q, g] = k.split(' ');
        const last = `${q.slice(0, 4)}-${String(Number(q[6]) * 3).padStart(
          2,
          '0'
        )}`;
        if (q.startsWith(y) && last <= end.slice(0, 7))
          vat -= n * (g === 'goods' ? 0.002 : 0.006);
      }
      for (const s of stays) if (within(s.on)) vat += s.vat;
      return vat;
    };
    for (const [q, end, was] of [
      ['2026-Q1', '2026-03-31', ''],
      ['2026-Q2', '2026-06-30', '2026-03-31'],
      ['2026-Q3', '2026-09-30', '2026-06-30'],
      ['2026-Q4', '2026-12-31', '2026-09-30'],
      ['2027-Q1', '2027-03-31', ''],
    ]) {
      const y = q.slice(0, 4);
      const want = yearTo(y, end) - (was ? yearTo(y, was) : 0);
      const x = await tax(f, q);
      cases++;
      if (x.cutReturned) differ++;
      if (Math.abs(Number(x.totals.vat) / 1e6 - want) > 0.000005)
        t.fail(
          `${i} ${q}: ${x.totals.vat}, by hand ${want} ${JSON.stringify({
            sales,
            returns,
            entered: [...entered],
          })}`
        );
    }
    await f.close();
    opened.splice(opened.indexOf(f), 1);
  }
  t.equal(cases, 120, 'every quarter read');
  t.ok(differ > 10, `${differ} of them with a return that counts`);
  t.end();
});

test('close', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
