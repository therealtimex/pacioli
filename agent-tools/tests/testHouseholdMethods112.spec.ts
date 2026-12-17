/**
 * Task vn12 (#112): a Vietnamese household's income tax by each of its two
 * methods, side by side (agent-tools/householdTaxMethods.ts), on synthetic
 * households. Every expected figure is worked out by hand in the comment
 * beside it:
 * - both methods from the same books, and equal to what the tax card and the
 *   settlement already show for the method in force;
 * - the income method by both readings of the 1 billion (VN-Q2a);
 * - no figure, with the reason, where one can't be given;
 * - what the owner may choose, and when; never a recommendation.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from 'agent-tools/approverHttp';
import { householdIncomeSettlement } from 'agent-tools/householdIncomeTax';
import { householdTax } from 'agent-tools/householdTax';
import {
  householdTaxMethods,
  householdTaxMethodsView,
} from 'agent-tools/householdTaxMethods';
import { invokeAgentTool } from 'agent-tools/invoke';
import { handleViewRequest } from 'agent-tools/viewHttp';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';

// Last year is 2026, whole; this year's first return isn't due yet.
pinClock('2027-01-15T10:00:00+07:00');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-household-methods-9876501234';
process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;

/** Millions of đồng as the tools give money. */
const M = (n: number) => `${Math.round(n * 1_000_000)}.00`;
const CUSTOMER = 'Khách Thử 112';
const TODAY = '2027-01-15';
const opened: Fyo[] = [];

async function company(name: string): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: name,
    bankName: 'NH Thử',
    country: 'Vietnam',
    currency: 'VND',
    organizationType: 'household',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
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
    quantity: 1,
    rate: fyo.pesa(millions * 1_000_000),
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

type Entry = [date: string, millions: number];

/** A household selling goods, its sales and its costs (642 paid in cash). */
async function shop(
  name: string,
  opts: {
    sales: Entry[];
    costs?: Entry[];
    status?: string;
    group?: string | null;
    food?: Entry[];
  }
): Promise<Fyo> {
  const fyo = await company(name);
  await item(fyo, 'Hàng Thử', 'Bán hàng', '5111');
  await item(fyo, 'Món Thử', 'Quán ăn', '5113');
  await status(fyo, opts.status ?? 'revenuePercent', '2026-01-01');
  if (opts.group !== null)
    for (const year of [2026, 2027])
      await groups(
        fyo,
        [
          ['Bán hàng', opts.group ?? 'goods'],
          ['Quán ăn', 'production'],
        ],
        year
      );
  for (const [d, v] of opts.sales) await sale(fyo, d, 'Hàng Thử', v);
  for (const [d, v] of opts.food ?? []) await sale(fyo, d, 'Món Thử', v);
  for (const [d, v] of opts.costs ?? [])
    await journal(fyo, d, 'Chi phí (thử)', [
      ['6422', v],
      ['1111', -v],
    ]);
  return fyo;
}

const at = (fyo: Fyo, year = 2026, today = TODAY) =>
  householdTaxMethods(fyo, year, today) as Promise<Any>;
const results = (m: Any) => [
  m.onRevenue.figures?.result ?? m.onRevenue.missing,
  m.onIncome.readings?.map((r: Any) => r.result) ?? m.onIncome.missing,
];

let A: Fyo;

test('goods, 2 billion sold and 1.7 billion of costs: both methods, the income one by both readings', async (t) => {
  A = await shop('Hộ Hai Cách', {
    sales: [
      ['2026-02-10', 1200],
      ['2026-08-10', 800],
    ],
    costs: [
      ['2026-02-20', 1000],
      ['2026-08-20', 700],
    ],
  });
  const m = await at(A);
  t.deepEqual(
    [m.year, m.asOf, m.inProgress, m.revenue, m.under, m.vat],
    // VAT 1 % × 2,000 m = 20 m, the same by both.
    [2026, '2026-12-31', false, M(2000), false, M(20)],
    'the whole of last year; VAT said once'
  );
  // (2,000 − 1,000) × 0.5 % = 5 m; − 30 % = 3.5 m.
  t.deepEqual(
    m.onRevenue.figures,
    {
      takenOff: M(1000),
      taxed: M(1000),
      groups: [
        {
          group: 'goods',
          words: m.onRevenue.figures.groups[0].words,
          percent: '0.5',
          revenue: M(2000),
          takenOff: M(1000),
          pit: M(5),
        },
      ],
      pit: M(5),
      reduction: M(1.5),
      result: M(3.5),
    },
    'on revenue, step by step'
  );
  // 2,000 − 1,700 = 300 m × 15 % = 45 m; − 30 % = 31.5 m.
  // With the 1 billion off: 300 − 1,000 < 0, no tax.
  t.deepEqual(
    m.onIncome.readings,
    [
      {
        id: 'noAllowance',
        takenOff: M(0),
        income: M(300),
        percent: '15',
        pit: M(45),
        reduction: M(13.5),
        result: M(31.5),
      },
      {
        id: 'allowance',
        takenOff: M(1000),
        income: M(-700),
        percent: '15',
        pit: M(0),
        reduction: M(0),
        result: M(0),
      },
    ],
    'on income, by each reading'
  );
  t.deepEqual(
    [m.onIncome.costs, m.onIncome.same, m.onIncome.missing],
    [M(1700), false, null],
    'the costs in the books; the readings differ'
  );
  t.deepEqual(
    m.onIncome.monthsWithoutCosts,
    [3, 4, 5, 6, 7, 9, 10, 11, 12].map(
      (n) => `2026-${String(n).padStart(2, '0')}`
    ),
    'the months with none, from the first month with an entry'
  );
  t.equal(m.reductionPercent, '30', 'the 30 % applies');
  t.notOk(
    /cheaper|saves|better|recommended/i.test(
      JSON.stringify({ ...m, note: '', sources: '' })
    ),
    'nothing compares the two'
  );
  t.end();
});

test('the method in force gives the tax card’s and the settlement’s figures', async (t) => {
  const card = (await householdTax(A, '2026-01-01', '2026-12-31')) as Any;
  const m = await at(A);
  t.deepEqual(
    [m.onRevenue.figures.pit, m.onRevenue.figures.result, m.vat],
    [card.totals.pit, card.reduction.net, card.totals.vat],
    'on revenue: the tax card’s year'
  );
  const I = await shop('Hộ Theo Thu Nhập', {
    status: 'taxableIncome',
    sales: [['2026-02-10', 2000]],
    food: [['2026-05-10', 500]],
    costs: [['2026-03-20', 1300]],
  });
  const s = (await householdIncomeSettlement(I, 2026, TODAY)) as Any;
  const i = await at(I);
  const line = (code: string) =>
    s.lines.find((l: Any) => l.code === code).amount;
  // 2,500 − 1,300 = 1,200 m × 15 % = 180 m; − 30 % = 126 m.
  t.deepEqual(
    [line('13'), s.reduction.net],
    [M(180), M(126)],
    'the settlement, by hand'
  );
  t.deepEqual(
    [i.revenue, i.onIncome.costs, i.onIncome.readings[0].pit],
    [line('09'), line('10'), line('13')],
    'on income: the settlement’s [09], [10] and [13]'
  );
  t.equal(
    i.onIncome.readings[0].result,
    s.reduction.net,
    'and its tax after the 30 %'
  );
  // The 1 billion off too: 200 m × 15 % = 30 m; − 30 % = 21 m.
  t.equal(i.onIncome.readings[1].result, M(21), 'the other reading');
  // On revenue, highest rate first: food 500 (1.5 %) covered whole, then
  // goods 2,000 − 500 = 1,500 × 0.5 % = 7.5 m; − 30 % = 5.25 m.
  t.equal(
    i.onRevenue.figures.result,
    M(5.25),
    'on revenue too, though the status is PIT on income'
  );
  t.equal(i.status, 'taxableIncome', 'the status is said, not changed');
  t.end();
});

test('bands and the 30 %: over 3 billion 17 %, over 10 billion no reduction', async (t) => {
  const four = await at(
    await shop('Hộ Bốn Tỷ', {
      sales: [['2026-02-10', 4000]],
      costs: [['2026-02-20', 2000]],
    })
  );
  // Revenue: 3,000 × 0.5 % = 15 → 10.5. Income: 2,000 × 17 % = 340 → 238;
  // the 1 billion off: 1,000 × 17 % = 170 → 119.
  t.deepEqual(results(four), [M(10.5), [M(238), M(119)]], '4 billion');
  const twelve = await at(
    await shop('Hộ Mười Hai Tỷ', {
      sales: [['2026-02-10', 12000]],
      costs: [['2026-02-20', 10000]],
    })
  );
  // Revenue: 11,000 × 0.5 % = 55. Income: 2,000 × 17 % = 340; 1,000 → 170.
  t.deepEqual(results(twelve), [M(55), [M(340), M(170)]], '12 billion');
  t.equal(twelve.reductionPercent, null, 'no 30 % over 10 billion');
  t.deepEqual(
    [four.choice, twelve.choice],
    [
      {
        year: 2027,
        madeThrough: 2026,
        holdsYears: 2,
        revenueBefore: M(4000),
        revenueSoFar: false,
        firstReturnDue: '2027-04-30',
        rule: 'unsure',
      },
      {
        year: 2027,
        madeThrough: 2026,
        holdsYears: 2,
        revenueBefore: M(12000),
        revenueSoFar: false,
        firstReturnDue: '2027-04-30',
        rule: 'incomeOnly',
        limit: '10000000000',
      },
    ],
    '2027: 3 to 10 billion isn’t confirmed; over 10, on income only'
  );
  t.end();
});

test('no figure, and why: no group, no costs; a loss and 1 billion or less are none by either', async (t) => {
  const none = await at(
    await shop('Hộ Chưa Nhóm', {
      group: null,
      sales: [['2026-02-10', 2000]],
      costs: [['2026-02-20', 1700]],
    })
  );
  t.deepEqual(results(none), ['noGroup', [M(31.5), M(0)]], 'no sector group');
  t.deepEqual(
    [none.onRevenue.noGroup, none.onRevenue.figures, none.vat],
    [['Bán hàng'], null, null],
    'its line named; no VAT either'
  );
  // Every line has its group; only revenue in no business line is left.
  const loose = await shop('Hộ Ngoài Ngành', {
    sales: [['2026-02-10', 2000]],
    costs: [['2026-02-20', 1700]],
  });
  await journal(loose, '2026-03-05', 'Bán lẻ không ghi ngành (thử)', [
    ['1111', 5],
    ['5111', -5],
  ]);
  const noLine = await at(loose);
  t.deepEqual(
    [
      noLine.onRevenue.missing,
      noLine.onRevenue.noGroup,
      noLine.onRevenue.figures,
    ],
    ['noGroup', [], null],
    'revenue with no business line alone: no figure either'
  );
  const bare = await at(
    await shop('Hộ Không Chi Phí', { sales: [['2026-02-10', 2000]] })
  );
  t.deepEqual(results(bare), [M(3.5), 'noCosts'], 'no costs in the books');
  t.equal(bare.onIncome.readings, null, 'not tax on all the revenue');
  const loss = await at(
    await shop('Hộ Lỗ', {
      sales: [['2026-02-10', 2000]],
      costs: [['2026-02-20', 2100]],
    })
  );
  t.deepEqual(
    [results(loss), loss.onIncome.same],
    [[M(3.5), [M(0), M(0)]], true],
    'a loss: none by both readings, so one figure'
  );
  const small = await at(
    await shop('Hộ Nhỏ', { group: null, sales: [['2026-02-10', 1000]] })
  );
  t.deepEqual(
    [small.under, small.onRevenue.missing, small.onIncome.missing],
    [true, null, null],
    'exactly 1 billion: no tax by either, nothing asked for'
  );
  t.end();
});

test('this year: to today, so far; the running month isn’t missing costs', async (t) => {
  const N = await shop('Hộ Đầu Năm', {
    sales: [
      ['2026-12-10', 1500],
      ['2027-01-10', 400],
    ],
    costs: [['2026-12-20', 900]],
  });
  const m = await at(N, 2027);
  t.deepEqual(
    [m.asOf, m.inProgress, m.under, m.revenue, m.onIncome.monthsWithoutCosts],
    [TODAY, true, true, M(400), []],
    'January 2027: 1 billion or less so far'
  );
  const spring = await at(N, 2027, '2027-03-10');
  t.deepEqual(
    spring.onIncome.monthsWithoutCosts,
    ['2027-01', '2027-02'],
    'in March: January and February, not March'
  );
  // Every cost account has a kind (811's is "e", the rest), so a month with
  // only such a cost isn't missing costs; none falls outside the six kinds.
  await journal(N, '2027-02-15', 'Chi khác (thử)', [
    ['811', 1],
    ['1111', -1],
  ]);
  const paid = await at(N, 2027, '2027-03-10');
  t.deepEqual(
    paid.onIncome.monthsWithoutCosts,
    ['2027-01'],
    'a cost of the last kind counts'
  );
  t.end();
});

test('the choice: this year until its first return is due, then the next; 2 years in a row; what can be taken back', async (t) => {
  const c = async (fyo: Fyo, today: string) =>
    ((await at(fyo, 2026, today)) as Any).choice;
  const pick = (x: Any) => [x.year, x.rule, x.freeFrom ?? null];
  t.deepEqual(
    [
      pick(await c(A, '2027-04-30')),
      pick(await c(A, '2027-05-01')),
      pick(await c(A, '2026-12-14')),
    ],
    [
      [2027, 'choice', null],
      [2028, 'notInTable', null],
      [2027, 'choice', null],
    ],
    '30/04/2027 is the last day for 2027; 2028 has no rules yet'
  );
  t.equal(
    (await c(A, '2026-12-14')).revenueSoFar,
    true,
    'in December the limit is on the revenue so far'
  );
  // The verifier's: 2,900 m by 17 December; one more sale changes it.
  const late = await shop('Hộ Cuối Năm', { sales: [['2026-02-10', 2900]] });
  const rule = (x: Any) => [x.rule, x.revenueSoFar, x.revenueBefore];
  const seen = [rule(await c(late, '2026-12-17'))];
  await sale(late, '2026-12-28', 'Hàng Thử', 200);
  seen.push(rule(await c(late, '2026-12-28')));
  await sale(late, '2026-12-30', 'Hàng Thử', 8000);
  seen.push(
    rule(await c(late, '2026-12-31')),
    rule(await c(late, '2027-01-01'))
  );
  t.deepEqual(
    seen,
    [
      ['choice', true, M(2900)],
      ['unsure', true, M(3100)],
      ['incomeOnly', true, M(11100)],
      ['incomeOnly', false, M(11100)],
    ],
    'the rule moves until 31 December, and says it is on the revenue so far'
  );
  const L = await shop('Hộ Đã Chọn 2026', {
    status: 'taxableIncome',
    sales: [['2026-02-10', 2000]],
  });
  t.deepEqual(
    pick(await c(L, TODAY)),
    [2027, 'locked', '2028-01-01'],
    'on income since 2026: until 2028'
  );
  const back = await shop('Hộ Đổi Đầu 2027', {
    sales: [['2026-02-10', 2000]],
  });
  await status(back, 'taxableIncome', '2027-01-01');
  t.deepEqual(
    pick(await c(back, TODAY)),
    [2027, 'choice', null],
    'changed from 01/01/2027 and still able to take it back: not locked'
  );
  const big = await shop('Hộ Sáu Mươi Tỷ', {
    sales: [['2026-02-10', 60000]],
  });
  t.equal(
    (await c(big, TODAY)).firstReturnDue,
    '2027-02-20',
    'over 50 billion: by the month, so 20 February'
  );
  t.end();
});

test('the tool, the page’s read and their refusals', async (t) => {
  const tool = await read(A, 'get_household_tax_methods', { year: 2026 });
  t.deepEqual(tool, await at(A), 'the tool gives the same');
  t.equal(
    (await read(A, 'get_household_tax_methods', {})).year,
    2027,
    'by default this year'
  );
  const view = async (query: Record<string, string>) =>
    (
      (await handleViewRequest(
        {
          method: 'GET',
          route: 'household-methods',
          params: {},
          query,
          headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
        },
        { getFyo: () => A }
      )) as { payload: Any }
    ).payload.householdMethods;
  const page = await view({});
  t.deepEqual(
    [page.years, page.methods.year],
    [[2026, 2027], 2026],
    'the page opens on last year, whole'
  );
  t.deepEqual(
    [
      (await view({ year: '2027' })).methods.year,
      (await view({ year: '2025' })).methods.year,
      (await view({ year: 'x' })).methods.year,
    ],
    [2027, 2026, 2026],
    'the year asked for; another falls back'
  );
  const first = await shop('Hộ Mới 2027', { sales: [['2027-01-10', 100]] });
  const fresh = (await householdTaxMethodsView(first, null, TODAY)) as Any;
  t.deepEqual(
    [fresh.years, fresh.methods.year],
    [[2027], 2027],
    'no revenue last year: this year'
  );
  const later = (await householdTaxMethodsView(A, null, '2029-01-10')) as Any;
  t.deepEqual([later.years, later.methods], [[], null], '2029: no rates yet');
  const why = async (p: Promise<unknown>) =>
    p.then(
      () => 'not refused',
      (e: Any) => e.details?.reason ?? e.code
    );
  t.deepEqual(
    [await why(at(A, 2028)), await why(at(A, 2027, '2026-12-01'))],
    ['YEAR_NOT_IN_TABLE', 'VALIDATION_ERROR'],
    'a year outside the table, and one not started'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
