/**
 * Issue 239 round 2: explain_change, why a figure changed and what drove
 * it (spec 05, 4.1–4.3, 4.5, 4.7; acceptance checks 5, 7, 8, 9, 10 (by
 * party), 12, 13 and 14 on company B; checks 4 on A are in
 * testCashBridge239.spec.ts, beside A's books).
 *
 * Company B (United States, USD, calendar year), the spec's 6.2: opening
 * stock bought in September (beans 12.00 a bag, cold brew 18.00 a case,
 * gift boxes 27.00); sales to cafés P, Q, R, S and T in October (29,000)
 * and November (35,100), every one shipped by Shipment; operating expense
 * bills by cost centre (Roastery, Shop, Office), October 8,000 and
 * November 8,450; the budget "B 2026", set for 2026 and approved by a
 * person, with November's lines Roastery 4,500, Shop 2,500, Office 1,500.
 *
 * Beyond 6.2, and why it moves nothing the checks read: the stock is
 * received by purchase receipts in September (stock against goods received
 * not billed: no income or expense), and the opex bills' supplier is paid
 * nothing (no cash in the checks). Then, in order, on the same books (the
 * spec's copies B4 and B2, each read only after its own change):
 * B4's second budget "B 2026 alt", approved (check 8's refusal), and B2's
 * journal entry Dr Debtors (Q) 400 / Cr Sales 400 on 2026-11-20 (check 10).
 * Last, §10 item 3: a till sale in December (isPOS) ships by Shipment, so
 * its cost of sales comes from Shipment rows like any other sale.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { Fyo } from 'fyo';
import { DateTime } from 'luxon';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { parseUnits } from '../decimal';
import { openingExplains } from '../finance/bridge';
import {
  flagOf,
  Key,
  rankKeys,
  thresholdFrom,
  worthTests,
} from '../finance/drivers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-explain-change-239-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const NOV = { fromDate: '2026-11-01', toDate: '2026-11-30' };
const OPEX = 'Operating Expenses (synthetic)';
const STORE = 'B Store';
const PERSON = {
  decision: 'approve' as const,
  approverId: 'Owner B (synthetic)',
  approverKind: 'human' as const,
  reason: 'checked (synthetic)',
};

let fyo: Fyo;
let seq = 0;
const call = (tool: string, input: Record<string, unknown>) =>
  invokeAgentTool(fyo, tool, input);
const read = async (tool: string, input: Record<string, unknown>) =>
  (await call(tool, input)).result as Any;
/** The error of a refused call, or null when it answered. */
const refusal = async (tool: string, input: Record<string, unknown>) => {
  try {
    await call(tool, input);
    return null;
  } catch (e) {
    return e as Any;
  }
};
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `explain-239-${++seq}`,
    agentId: 'explain-239',
    reason: 'issue 239 test',
    ...input,
  });
async function post(schemaName: string, name: string) {
  const req = await write('request_batch_approval', {
    documents: [{ schemaName, name }],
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
  if (out.posted !== 1) throw new Error(JSON.stringify(out.stoppedAt ?? out));
}
const explain = (input: Record<string, unknown>) =>
  read('explain_change', { ...NOV, ...input });

/** Every table's row count (singles are values, not rows). */
async function rowCounts() {
  const out: Record<string, number> = {};
  for (const [name, schema] of Object.entries(fyo.schemaMap)) {
    if (!schema || schema.isSingle || schema.isChild) continue;
    out[name] = Number(
      ((await fyo.db.getAllRaw(name, { fields: ['name'] })) as unknown[]).length
    );
  }
  return out;
}

/**
 * Each figure an owner sentence says is an amount the answer gives as
 * typed (lead 12-19), the labels its parts give taken out first.
 */
function untypedFigures(b: Any): string[] {
  const typed = new Set<string>();
  const sentences: Any[] = [];
  const norm = (v: string) => {
    const [int, frac = ''] = v.replace(/^[-+−]/, '').split('.');
    const f = frac.replace(/0+$/, '');
    return `${int}${f ? `.${f}` : ''}`;
  };
  const number = /^-?\d+(\.\d+)?$/;
  const walk = (key: string, value: unknown) => {
    if (
      key === 'sentence' &&
      value &&
      typeof (value as Any).en === 'string' &&
      typeof (value as Any).vi === 'string'
    ) {
      sentences.push(value);
      walk('parts', (value as Any).parts);
      return;
    }
    if (typeof value === 'string' && number.test(value)) typed.add(norm(value));
    else if (value && typeof value === 'object')
      for (const [k, v] of Object.entries(value)) walk(k, v);
  };
  walk('', b);
  const out: string[] = [];
  for (const x of sentences) {
    const names: string[] = [];
    // v49 S4-2: only the names its parts give (label, party), never any
    // other text a part might hold.
    const collect = (v: unknown, key = '') => {
      if (typeof v === 'string') {
        if (key === 'label' || key === 'party') names.push(v);
      } else if (v && typeof v === 'object')
        for (const [k, x] of Object.entries(v)) collect(x, k);
    };
    collect(x.parts);
    const strip = (w: string) =>
      names
        .sort((p, q) => q.length - p.length)
        .reduce((a, n) => a.split(n).join(' '), w);
    for (const y of strip(x.en).match(/\d{1,3}(,\d{3})*(\.\d+)?/g) ?? [])
      if (!typed.has(norm(y.replace(/,/g, '')))) out.push(y);
    for (const y of strip(x.vi).match(/\d{1,3}(\.\d{3})*(,\d+)?/g) ?? [])
      if (!typed.has(norm(y.replace(/\./g, '').replace(',', '.')))) out.push(y);
  }
  return out;
}

/* ------------------------------------------------------------ company B */

const SALES: [string, string, [string, number, number][]][] = [
  // [party, date, [item, quantity, price]]
  ['P', '2026-10-06', [['Beans bag', 500, 20]]],
  [
    'Q',
    '2026-10-07',
    [
      ['Beans bag', 300, 20],
      ['Cold brew case', 100, 30],
    ],
  ],
  ['R', '2026-10-08', [['Cold brew case', 200, 30]]],
  ['S', '2026-10-09', [['Beans bag', 200, 20]]],
  ['P', '2026-11-06', [['Beans bag', 600, 21]]],
  [
    'Q',
    '2026-11-07',
    [
      ['Beans bag', 200, 21],
      ['Cold brew case', 50, 30],
    ],
  ],
  ['R', '2026-11-08', [['Cold brew case', 200, 30]]],
  ['S', '2026-11-09', [['Beans bag', 300, 21]]],
  ['T', '2026-11-10', [['Gift box', 100, 45]]],
];
const BILLS: [string, string, number][] = [
  ['2026-10-15', 'Roastery', 4000],
  ['2026-10-15', 'Shop', 2500],
  ['2026-10-15', 'Office', 1500],
  ['2026-11-15', 'Roastery', 4600],
  ['2026-11-15', 'Shop', 2300],
  ['2026-11-15', 'Office', 1550],
];

test('setup: company B (6.2), on the books through the tools', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Bean Wholesale B (synthetic)',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  const [group] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType: 'Expense' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  await fyo.doc
    .getNewDoc('Account', {
      name: OPEX,
      parentAccount: group.name,
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  for (const name of ['P', 'Q', 'R', 'S', 'T'])
    await write('create_party', { name, role: 'Customer' });
  for (const name of ['Roaster Supply B', 'Landlord B'])
    await write('create_party', { name, role: 'Supplier' });
  await write('create_location', { name: STORE });
  for (const name of ['Beans bag', 'Cold brew case', 'Gift box'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
    });
  await write('create_item', {
    name: 'Running costs',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: OPEX,
    tax: null,
  });
  for (const name of ['Roastery', 'Shop', 'Office'])
    await write('create_cost_center', { name });

  const stock = await write('create_draft_purchase_receipt', {
    party: 'Roaster Supply B',
    date: '2026-09-01',
    items: [
      ['Beans bag', 2110, 12],
      ['Cold brew case', 550, 18],
      ['Gift box', 100, 27],
    ].map(([item, quantity, rate]) => ({
      item,
      quantity,
      location: STORE,
      rate: `${rate}.00`,
    })),
  });
  await post('PurchaseReceipt', stock.name);

  for (const [party, date, lines] of SALES) {
    const sale = await write('create_draft_sales_invoice', {
      party,
      date,
      items: lines.map(([item, quantity, price]) => ({
        item,
        quantity,
        rate: `${price}.00`,
        tax: null,
      })),
    });
    await post('SalesInvoice', sale.name);
    const shipment = await write('create_draft_shipment', {
      party,
      date,
      items: lines.map(([item, quantity]) => ({
        item,
        quantity,
        location: STORE,
      })),
    });
    await post('Shipment', shipment.name);
  }
  for (const [date, costCenter, amount] of BILLS) {
    const bill = await write('create_draft_purchase_invoice', {
      party: 'Landlord B',
      date,
      items: [
        {
          item: 'Running costs',
          quantity: 1,
          rate: `${amount}.00`,
          tax: null,
          costCenter,
        },
      ],
    });
    await post('PurchaseInvoice', bill.name);
  }

  await write('set_budget', {
    name: 'B 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    lines: [
      ['Roastery', '4500'],
      ['Shop', '2500'],
      ['Office', '1500'],
    ].map(([costCenter, amount]) => ({
      account: OPEX,
      period: '2026-11',
      amount,
      costCenter,
    })),
  });
  const asked = await write('request_approval', {
    schemaName: 'Budget',
    name: 'B 2026',
  });
  await decideApproval(fyo, asked.approval.id, PERSON, APPROVER_TOKEN);

  const pl = await read('get_profit_and_loss', {
    fromDate: '2026-10-01',
    toDate: '2026-11-30',
  });
  t.deepEqual(
    pl.periods.length && [pl.income.total.amounts, pl.expense.total.amounts],
    [
      ['29000.00', '35100.00'],
      ['25400.00', '28850.00'],
    ],
    'revenue 29,000 and 35,100; expense 17,400 + 8,000 and 20,400 + 8,450'
  );
  t.end();
});

/* -------------------------------------------------------------- checks */

let before: Record<string, number>;

test('check 5: revenue by customer (B)', async (t) => {
  before = await rowCounts();
  const b = await explain({
    subject: 'totalIncome',
    dimension: 'party',
    top: 3,
  });
  t.deepEqual(
    [b.current, b.base, b.change, b.percent, b.favourable],
    ['35100.00', '29000.00', '6100.00', '21.0', true],
    'revenue 29,000 → 35,100: +6,100, 21.0%, favourable'
  );
  t.deepEqual(
    b.drivers.map((d: Any) => [
      d.key,
      d.current,
      d.base,
      d.change,
      d.percent,
      d.favourable,
      d.flag,
    ]),
    [
      ['T', '4500.00', '0.00', '4500.00', null, true, 'new'],
      ['Q', '5700.00', '9000.00', '-3300.00', '-36.7', false, null],
      ['P', '12600.00', '10000.00', '2600.00', '26.0', true, null],
    ],
    'T +4,500 (new), Q −3,300 (−36.7%), P +2,600 (26.0%)'
  );
  t.deepEqual(
    b.rest,
    { amount: '2300.00', count: 2, ups: '2300.00', downs: '0.00' },
    'the rest: S +2,300 and R 0 (count 2)'
  );
  t.deepEqual(
    [b.ups, b.downs, b.ties],
    ['9400.00', '-3300.00', { drivers: true, upsAndDowns: true }],
    'over all keys: ups 9,400, downs −3,300'
  );
  t.equal(
    b.sentence.en,
    'Revenue rose 6,100 (21.0%, favourable) on October: T (new) 4,500; Q −3,300; P +2,600; the rest +2,300.',
    'the sentence, as 6.2'
  );
  t.equal(
    b.sentence.vi,
    'Doanh thu tăng 6.100 (21,0%, thuận lợi) so với tháng trước: T (mới) 4.500; Q −3.300; P +2.600; phần còn lại +2.300.',
    'and in Vietnamese'
  );
  t.deepEqual(untypedFigures(b), [], 'each figure said is typed');
  const five = await explain({ subject: 'totalIncome', dimension: 'party' });
  t.deepEqual(
    [five.drivers.map((d: Any) => d.key), five.rest.count],
    [['T', 'Q', 'P', 'S', 'R'], 0],
    'top 5 by default: R last (0, then by label); the rest is empty'
  );
  t.equal(
    five.sentence.en,
    b.sentence.en,
    'the sentence names 3 either way, the rest summed'
  );
});

test('v49 S3: a party filter is said with the subject, on both ranges (B)', async (t) => {
  const q = await explain({
    subject: 'totalIncome',
    party: 'Q',
    dimension: 'document',
  });
  t.deepEqual(
    [q.current, q.base, q.change, q.percent, q.filters],
    ['5700.00', '9000.00', '-3300.00', '-36.7', { party: 'Q' }],
    "Q's revenue only, in both ranges: 9,000 in October, 5,700 in November"
  );
  const [gone, fresh] = q.drivers;
  t.deepEqual(
    q.drivers.map((d: Any) => [
      d.referenceType,
      d.flag,
      d.current,
      d.base,
      d.change,
    ]),
    [
      ['SalesInvoice', 'gone', '0.00', '9000.00', '-9000.00'],
      ['SalesInvoice', 'new', '5700.00', '0.00', '5700.00'],
    ],
    "its documents: October's invoice gone, November's new"
  );
  t.equal(
    q.sentence.en,
    `Revenue from Q fell 3,300 (36.7%, unfavourable) on October: ${gone.label} (gone) −9,000; ${fresh.label} (new) 5,700.`,
    'the sentence names the filter, and says the percent without a sign after "fell" (S4-1)'
  );
  t.equal(
    q.sentence.vi,
    `Doanh thu từ Q giảm 3.300 (36,7%, bất lợi) so với tháng trước: ${gone.label} (không còn) −9.000; ${fresh.label} (mới) 5.700.`,
    'and in Vietnamese'
  );
  t.deepEqual(q.sentence.parts[0].party, 'Q', 'the filter is in its parts');
  t.deepEqual(untypedFigures(q), [], 'each figure said is typed');
  const budget = await refusal('explain_change', {
    ...NOV,
    subject: OPEX,
    base: 'budget',
    dimension: 'costCenter',
    party: 'Landlord B',
  });
  t.deepEqual(
    [budget?.details?.reason, budget?.details?.field],
    ['BUDGET_HAS_NO_DIMENSION', 'party'],
    'the party filter with the budget: BUDGET_HAS_NO_DIMENSION on party'
  );
  const step = await refusal('explain_change', {
    ...NOV,
    subject: 'step:receivables',
    dimension: 'document',
    party: 'Q',
  });
  t.deepEqual(
    [step?.code, step?.details?.field],
    ['VALIDATION_ERROR', 'party'],
    "a step with the party filter: refused on party (its statementMoves are no party's)"
  );
});

test('check 7: worth explaining (B, November against October)', async (t) => {
  const revenue = await explain({ subject: 'totalIncome' });
  t.deepEqual(
    revenue.worthExplaining.thresholds,
    {
      percent: '10',
      share: '1',
      amount: '351.00',
      from: 'income',
      income: '35100.00',
      expense: '28850.00',
      floor: '100.00',
    },
    'the threshold: 1% of max(35,100 income, 28,850 expense) = 351.00'
  );
  t.equal(
    revenue.worthExplaining.sentence.en,
    "We explain a change when it is at least 10% and at least USD 351 (1% of this period's income).",
    'the rule in words, with its figures'
  );
  t.equal(
    revenue.worthExplaining.sentence.vi,
    'Chúng tôi giải thích một thay đổi khi nó từ 10% trở lên và từ 351 USD trở lên (1% thu nhập kỳ này).',
    'and in Vietnamese'
  );
  const cogs = await explain({ subject: 'Cost of Goods Sold' });
  const opex = await explain({ subject: OPEX });
  const profit = await explain({ subject: 'netProfit' });
  t.deepEqual(
    [revenue, cogs, opex, profit].map((x) => [
      x.change,
      x.percent,
      x.favourable,
      x.worthExplaining.value,
      x.worthExplaining.percentTest,
      x.worthExplaining.amountTest,
    ]),
    [
      ['6100.00', '21.0', true, true, true, true],
      ['3000.00', '17.2', false, true, true, true],
      ['450.00', '5.6', false, false, false, true],
      ['2650.00', '73.6', true, true, true, true],
    ],
    'revenue, cost of sales and net profit are worth explaining; operating expenses pass the amount test (450) but not the percent test'
  );
  t.equal(
    opex.sentence.en,
    `${OPEX} moved 450 (5.6%), under the 10% test, so it is not explained.`,
    'a line not worth explaining gets the rule instead'
  );
  t.equal(
    opex.sentence.vi,
    `${OPEX} thay đổi 450 (5,6%), dưới ngưỡng 10%, nên không cần giải thích.`,
    'and in Vietnamese'
  );
  t.deepEqual(
    opex.drivers.map((d: Any) => [d.key, d.change]),
    [[OPEX, '450.00']],
    'the drivers are still there'
  );
  const byCentre = await explain({ subject: OPEX, dimension: 'costCenter' });
  t.deepEqual(
    byCentre.drivers.map((d: Any) => [d.key, d.change, d.percent]),
    [
      ['Roastery', '600.00', '15.0'],
      ['Shop', '-200.00', '-8.0'],
      ['Office', '50.00', '3.3'],
    ],
    'against October by cost centre: Roastery +600 (15.0%), Shop −200 (−8.0%), Office +50 (3.3%)'
  );
  for (const x of [revenue, cogs, opex, profit, byCentre])
    t.deepEqual(
      untypedFigures(x),
      [],
      `${x.subject.key}: each figure said is typed`
    );
});

test('check 8: operating expenses against the budget, by cost centre (B)', async (t) => {
  const b = await explain({
    subject: OPEX,
    base: 'budget',
    dimension: 'costCenter',
  });
  t.deepEqual(
    b.against,
    {
      base: 'budget',
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      budget: 'B 2026',
      note: null,
    },
    'the budget in force for November, as get_budget_variance chooses it'
  );
  t.deepEqual(
    b.drivers.map((d: Any) => [
      d.key,
      d.base,
      d.current,
      d.change,
      d.percent,
      d.favourable,
    ]),
    [
      ['Shop', '2500.00', '2300.00', '-200.00', '-8.0', true],
      ['Roastery', '4500.00', '4600.00', '100.00', '2.2', false],
      ['Office', '1500.00', '1550.00', '50.00', '3.3', false],
    ],
    'Shop −200 (favourable), Roastery +100, Office +50'
  );
  t.deepEqual(
    [b.base, b.current, b.change, b.percent, b.favourable],
    ['8500.00', '8450.00', '-50.00', '-0.6', true],
    'total −50 (−0.6%, favourable)'
  );
  for (const d of b.drivers) {
    const v = await read('get_budget_variance', {
      budget: 'B 2026',
      fromPeriod: '2026-11',
      toPeriod: '2026-11',
      account: OPEX,
      costCenter: d.key,
    });
    const row = v.rows.find((r: Any) => r.account === OPEX).total;
    t.deepEqual(
      [d.base, d.current, d.change, d.percent, d.favourable],
      [row.budget, row.actual, row.variance, row.percent, row.favourable],
      `${d.key}: get_budget_variance's own figures`
    );
  }
  const whole = await read('get_budget_variance', {
    budget: 'B 2026',
    fromPeriod: '2026-11',
    toPeriod: '2026-11',
    account: OPEX,
  });
  const total = whole.rows.find((r: Any) => r.account === OPEX).total;
  t.deepEqual(
    [b.base, b.current, b.change, b.percent, b.favourable],
    [
      total.budget,
      total.actual,
      total.variance,
      total.percent,
      total.favourable,
    ],
    'the total: get_budget_variance for the account'
  );
  for (const dimension of ['party', 'document', 'item'])
    t.equal(
      (
        await refusal('explain_change', {
          ...NOV,
          subject: OPEX,
          base: 'budget',
          dimension,
        })
      )?.details?.reason,
      'BUDGET_HAS_NO_DIMENSION',
      `${dimension} with the budget: BUDGET_HAS_NO_DIMENSION, not any other code`
    );
  t.deepEqual(untypedFigures(b), [], 'each figure said is typed');
});

test('net profit against the budget: income less expense, by account (B)', async (t) => {
  const b = await explain({ subject: 'netProfit', base: 'budget', top: 20 });
  t.deepEqual(
    [b.base, b.current, b.change, b.favourable],
    ['-8500.00', '6250.00', '14750.00', true],
    'budget 0 − 8,500; actual 35,100 − 28,850 = 6,250; up is favourable'
  );
  t.deepEqual(
    b.drivers.map((d: Any) => [d.key, d.base, d.current, d.change]),
    [
      ['Sales', '0.00', '35100.00', '35100.00'],
      ['Cost of Goods Sold', '0.00', '-20400.00', '-20400.00'],
      [OPEX, '-8500.00', '-8450.00', '50.00'],
    ],
    "each account in net profit's direction: an expense counts negative"
  );
  t.deepEqual(b.ties, { drivers: true, upsAndDowns: true }, 'and they sum');
});

test('check 9: agreement with the P&L (B)', async (t) => {
  const pl = await read('get_profit_and_loss', {
    ...NOV,
    compare: 'previousPeriod',
  });
  const lineOf = (account: string) =>
    [...pl.income.accounts, ...pl.expense.accounts].find(
      (a: Any) => a.account === account
    );
  for (const account of ['Sales', 'Cost of Goods Sold', OPEX]) {
    const b = await explain({ subject: account });
    const l = lineOf(account);
    t.deepEqual(
      [b.current, b.base],
      [l.total, l.comparative.total],
      `${account}: current and base are get_profit_and_loss's amount and comparative`
    );
  }
  const year = await explain({
    subject: 'totalIncome',
    base: 'previousYear',
    dimension: 'party',
  });
  t.deepEqual(
    [year.against.fromDate, year.against.toDate, year.base, year.percent],
    ['2025-11-01', '2025-11-30', '0.00', null],
    'against November 2025, before B started: base 0, percent null'
  );
  t.ok(
    year.drivers.every((d: Any) => d.flag === 'new' && d.percent === null),
    'every key is new, its percent null'
  );
  t.deepEqual(
    [year.worthExplaining.percentTest, year.worthExplaining.amountTest],
    [true, true],
    'a base of 0 passes the percent test: the amount test decides'
  );
  t.equal(
    year.sentence.en,
    'Revenue rose 35,100 (new, favourable) on the same period last year: P (new) 12,600; S (new) 6,300; R (new) 6,000; the rest +10,200.',
    'new, and every key new'
  );
  const docs = await explain({
    subject: 'totalIncome',
    dimension: 'document',
    top: 20,
  });
  const flags = docs.drivers.map((d: Any) => [
    d.referenceType,
    d.flag,
    d.change,
  ]);
  t.deepEqual(
    [
      flags.filter((x: Any) => x[1] === 'new').length,
      flags.filter((x: Any) => x[1] === 'gone').length,
      flags.every((x: Any) => x[0] === 'SalesInvoice'),
    ],
    [5, 4, true],
    "revenue by document: November's 5 invoices new, October's 4 gone"
  );
  t.ok(
    docs.drivers
      .filter((d: Any) => d.flag === 'gone')
      .every((d: Any) => d.change.startsWith('-')),
    "October's count negative"
  );
  t.deepEqual(
    [docs.change, docs.ties, docs.rest.count],
    ['6100.00', { drivers: true, upsAndDowns: true }, 0],
    'summing to +6,100'
  );
  const cogsDocs = await explain({
    subject: 'Cost of Goods Sold',
    dimension: 'document',
    top: 20,
  });
  t.ok(
    cogsDocs.drivers.length === 9 &&
      cogsDocs.drivers.every((d: Any) => d.referenceType === 'Shipment'),
    'cost of sales comes from the Shipments, one key each (§10: Shipment-based)'
  );
});

test('check 12: the other refusals, in 4.5 order (B)', async (t) => {
  const reason = async (input: Record<string, unknown>) =>
    (await refusal('explain_change', { ...NOV, ...input }))?.details?.reason;
  t.equal(
    await reason({ subject: 'Debtors', dimension: 'costCenter' }),
    'DIMENSION_NOT_ON_BALANCE_SHEET',
    'costCenter on Debtors'
  );
  const [capital] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Equity' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.equal(
    await reason({ subject: capital.name, dimension: 'item' }),
    'NO_ITEM_SOURCE',
    `item on ${capital.name}`
  );
  const partial = await refusal('explain_change', {
    subject: OPEX,
    fromDate: '2026-11-05',
    toDate: '2026-11-30',
    base: 'budget',
  });
  t.deepEqual(
    [
      partial?.details?.reason,
      partial?.details?.field,
      partial?.details?.accepts,
    ],
    [
      'BUDGET_NEEDS_WHOLE_MONTHS',
      'fromDate',
      { fromDate: '2026-11-01', toDate: '2026-11-30' },
    ],
    'the budget over 2026-11-05..30: BUDGET_NEEDS_WHOLE_MONTHS, naming the nearest whole months'
  );
  t.ok(partial?.message.includes('2026-11-01..2026-11-30'), 'and saying them');
  const early = await refusal('explain_change', {
    subject: OPEX,
    fromDate: '2026-11-01',
    toDate: '2026-11-20',
    base: 'budget',
  });
  t.deepEqual(
    [early?.details?.reason, early?.details?.field, early?.details?.accepts],
    [
      'BUDGET_NEEDS_WHOLE_MONTHS',
      'toDate',
      { fromDate: '2026-11-01', toDate: '2026-11-30' },
    ],
    'ending inside a month: refused on toDate, the same whole month accepted'
  );
  t.deepEqual(
    [
      await reason({
        subject: OPEX,
        fromDate: '2026-11-05',
        base: 'budget',
        dimension: 'party',
      }),
      await reason({
        subject: 'step:receivables',
        base: 'budget',
        dimension: 'costCenter',
      }),
      await reason({
        subject: 'Debtors',
        base: 'budget',
        dimension: 'party',
      }),
      await reason({ subject: 'Debtors', dimension: 'item' }),
    ],
    [
      'BUDGET_NEEDS_WHOLE_MONTHS',
      'STEP_NEEDS_PREVIOUS_PERIOD',
      'BUDGET_HAS_NO_DIMENSION',
      'NO_ITEM_SOURCE',
    ],
    'two refusals at once: the first in 4.5 order (3 before 4; 2 before 3 and 5; 4 before 5)'
  );
  const overlap = await refusal('explain_change', {
    subject: 'step:receivables',
    fromDate: '2026-01-01',
    toDate: '2027-03-31',
    base: 'previousYear',
  });
  t.deepEqual(
    [overlap?.details?.field, overlap?.details?.reason],
    ['compare', undefined],
    'a range whose year before overlaps it: the overlap refusal comes first (1 before 2)'
  );
});

test('check 13: read-only, every table (B)', async (t) => {
  t.deepEqual(
    await rowCounts(),
    before,
    'no row added or removed by any read above'
  );
});

test('check 14: the same bytes in Ho Chi Minh City and Los Angeles (B)', async (t) => {
  const tz = process.env.TZ;
  const out: string[] = [];
  try {
    for (const zone of ['Asia/Ho_Chi_Minh', 'America/Los_Angeles']) {
      process.env.TZ = zone;
      out.push(
        JSON.stringify([
          await explain({ subject: 'totalIncome', dimension: 'party' }),
          await explain({ subject: 'totalIncome', dimension: 'document' }),
          await explain({
            subject: OPEX,
            base: 'budget',
            dimension: 'costCenter',
          }),
          await explain({ subject: 'netProfit', base: 'previousYear' }),
        ])
      );
    }
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
  t.equal(out[0], out[1], 'identical bytes');
});

/* ------------------------------------------- B4, then B2, then a till sale */

test('check 8 in B4: a second budget in force', async (t) => {
  await write('set_budget', {
    name: 'B 2026 alt',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    lines: [{ account: OPEX, period: '2026-11', amount: '9000' }],
  });
  const asked = await write('request_approval', {
    schemaName: 'Budget',
    name: 'B 2026 alt',
  });
  await decideApproval(fyo, asked.approval.id, PERSON, APPROVER_TOKEN);
  const several = await refusal('explain_change', {
    ...NOV,
    subject: OPEX,
    base: 'budget',
    dimension: 'costCenter',
  });
  t.equal(
    several?.details?.reason,
    'SEVERAL_BUDGETS_IN_FORCE',
    'no budget named: SEVERAL_BUDGETS_IN_FORCE'
  );
  const named = await explain({
    subject: OPEX,
    base: 'budget',
    budget: 'B 2026',
    dimension: 'costCenter',
  });
  t.deepEqual(
    [named.change, named.drivers.map((d: Any) => [d.key, d.change])],
    [
      '-50.00',
      [
        ['Shop', '-200.00'],
        ['Roastery', '100.00'],
        ['Office', '50.00'],
      ],
    ],
    '"B 2026" named: the same figures as in B'
  );
});

test('check 10 in B2: journal-entry income has no party', async (t) => {
  const je = await write('create_draft_journal_entry', {
    date: '2026-11-20',
    userRemark: 'October delivery billed late',
    lines: [
      { account: 'Debtors', debit: '400.00', party: 'Q' },
      { account: 'Sales', credit: '400.00' },
    ],
  });
  await post('JournalEntry', je.name);
  const b = await explain({
    subject: 'totalIncome',
    dimension: 'party',
    top: 3,
  });
  t.deepEqual(
    b.drivers.map((d: Any) => [d.key, d.change]),
    [
      ['T', '4500.00'],
      ['Q', '-3300.00'],
      ['P', '2600.00'],
    ],
    'T +4,500, Q −3,300, P +2,600: Q keeps its own'
  );
  t.deepEqual(
    b.rest,
    { amount: '2700.00', count: 3, ups: '2700.00', downs: '0.00' },
    'the rest +2,700 (count 3: S +2,300, "no party" +400, R 0)'
  );
  const all = await explain({
    subject: 'totalIncome',
    dimension: 'party',
    top: 20,
  });
  t.deepEqual(
    all.drivers.map((d: Any) => [d.key, d.label, d.change]),
    [
      ['T', 'T', '4500.00'],
      ['Q', 'Q', '-3300.00'],
      ['P', 'P', '2600.00'],
      ['S', 'S', '2300.00'],
      [null, 'no party', '400.00'],
      ['R', 'R', '0.00'],
    ],
    '"no party" is a key like any other'
  );
  t.deepEqual(
    [b.ups, b.downs, b.change],
    ['9800.00', '-3300.00', '6500.00'],
    'ups 9,800, downs −3,300; total 6,500'
  );
  t.ok(
    b.sentence.en.endsWith('the rest +2,700.'),
    'the sentence sums the rest'
  );
  t.deepEqual(untypedFigures(all), [], 'each figure said is typed');
});

test('§10 item 3: a till sale ships by Shipment, its cost of sales on the Shipment (December)', async (t) => {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'T',
    date: DateTime.fromISO('2026-12-05').toJSDate(),
    isPOS: true,
  });
  await inv.append('items', {
    item: 'Beans bag',
    quantity: 10,
    rate: fyo.pesa(21),
  });
  await inv.sync();
  await post('SalesInvoice', inv.name!);
  const shp = fyo.doc.getNewDoc('Shipment', {
    party: 'T',
    date: DateTime.fromISO('2026-12-05').toJSDate(),
    backReference: inv.name,
  });
  await shp.append('items', {
    item: 'Beans bag',
    location: STORE,
    quantity: 10,
  });
  await shp.sync();
  await post('Shipment', shp.name!);
  const cogs = await read('explain_change', {
    subject: 'Cost of Goods Sold',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    dimension: 'document',
    top: 20,
  });
  t.deepEqual(
    cogs.drivers
      .filter((d: Any) => d.flag !== 'gone')
      .map((d: Any) => [d.referenceType, d.referenceName, d.change, d.flag]),
    [['Shipment', shp.name, '120.00', 'new']],
    "the till sale's cost of sales (10 bags at 12.00) is its Shipment's, and nothing of the invoice"
  );
  t.ok(
    cogs.drivers.every((d: Any) => d.referenceType === 'Shipment'),
    "November's are Shipments too (gone): no invoice posts cost of sales"
  );
  t.deepEqual(
    [cogs.base, cogs.change],
    ['20400.00', '-20280.00'],
    'against November'
  );
  const before5 = await read('explain_change', {
    subject: 'Cost of Goods Sold',
    fromDate: '2026-12-01',
    toDate: '2026-12-04',
  });
  t.equal(
    before5.current,
    '0.00',
    'up to the day before the sale: nothing (toDate is the last day counted)'
  );
});

/* ---------------------------------------------- the parts, on their own */

test('4.3 on its own: the boundaries, expense larger, the floor, rounding', (t) => {
  const U = (v: string) => parseUnits(v)!;
  const w = (percent: string | null, change: string, threshold: string) =>
    worthTests({
      step: false,
      percent,
      baseIsZero: percent === null,
      change: U(change),
      threshold: U(threshold),
    });
  const yes = { percentTest: true, amountTest: true, worth: true };
  t.deepEqual(
    w('10.0', '351', '351'),
    yes,
    'exactly 10.0% and exactly the threshold: worth explaining'
  );
  t.deepEqual(w('-10.0', '-351', '351'), yes, 'downwards the same');
  t.deepEqual(
    w('9.9', '351', '351'),
    { percentTest: false, amountTest: true, worth: false },
    '9.9%: not'
  );
  t.deepEqual(
    w('10.0', '350.99', '351'),
    { percentTest: true, amountTest: false, worth: false },
    'a cent under the threshold: not'
  );
  t.deepEqual(
    w(null, '351', '351'),
    yes,
    'a base of 0 passes the percent test'
  );
  t.deepEqual(
    worthTests({
      step: true,
      percent: null,
      baseIsZero: false,
      change: U('-351'),
      threshold: U('351'),
    }),
    { percentTest: null, amountTest: true, worth: true },
    'a step: the amount test alone'
  );
  const th = thresholdFrom(U('20000'), U('30000'), 'USD', 2);
  t.deepEqual(
    [th.amount, th.from],
    [U('300'), 'expense'],
    'expense the larger: 1% of it'
  );
  t.deepEqual(
    [
      thresholdFrom(U('12345.5'), U('0'), 'USD', 2).amount,
      thresholdFrom(U('12345.5'), U('0'), 'USD', 0).amount,
    ],
    [U('123.46'), U('123')],
    "1% rounded half away from zero at the currency's decimals"
  );
  const vnd = thresholdFrom(U('50000000'), U('1000'), 'VND', 0);
  t.deepEqual(
    [vnd.amount, vnd.from],
    [U('1000000'), 'floor'],
    'VND: the floor of 1,000,000'
  );
  t.end();
});

test('4.5 ranking and flags on their own', (t) => {
  const k = (id: string, label: string, change: string): Key => ({
    id,
    key: id,
    label,
    current: parseUnits(change)!,
    base: 0n,
    change: parseUnits(change)!,
    inCurrent: true,
    inBase: false,
  });
  t.deepEqual(
    rankKeys([
      k('3', 'b', '5'),
      k('2', 'a', '-5'),
      k('1', 'a', '5'),
      k('4', 'Z', '5'),
      k('5', 'c', '9'),
    ]).map((x) => x.id),
    ['5', '4', '1', '2', '3'],
    'size first; then the label by code point ("Z" before "a"); then the key'
  );
  const both = {
    ...k('d', 'd', '3'),
    base: parseUnits('2')!,
    current: parseUnits('5')!,
    inBase: true,
  };
  t.deepEqual(
    [
      flagOf(both, 'document', false, 'pl'),
      flagOf({ ...both, inBase: false }, 'document', false, 'pl'),
      flagOf({ ...both, inCurrent: false }, 'document', false, 'pl'),
      flagOf(both, 'party', false, 'pl'),
      flagOf({ ...both, base: 0n }, 'party', false, 'pl'),
      flagOf({ ...both, current: 0n }, 'party', false, 'pl'),
    ],
    ['both', 'new', 'gone', null, 'new', 'gone'],
    'a document in both ranges is "both"; others new or gone by their figures'
  );
  t.end();
});

test('v48 S4-2 on its own: only the opening check, only by the cash brought in', (t) => {
  const c = (id: string, ties: boolean, difference: string) => ({
    id,
    ties,
    difference,
  });
  const in300 = parseUnits('300')!;
  t.equal(
    openingExplains(c('opening-cash-equals-b01a', false, '-300.00'), in300)
      ?.reason,
    'OPENING_INSIDE_RANGE',
    'off by the 300 brought in: explained'
  );
  t.equal(
    openingExplains(c('opening-cash-equals-b01', false, '300.00'), in300)
      ?.reason,
    'OPENING_INSIDE_RANGE',
    'either sign, Circular 99 too'
  );
  t.equal(
    openingExplains(c('opening-cash-equals-b01a', false, '299.00'), in300),
    null,
    'off by anything else: no words'
  );
  t.equal(
    openingExplains(c('closing-cash-equals-b01a', false, '300.00'), in300),
    null,
    'another check: no words'
  );
  t.equal(
    openingExplains(c('opening-cash-equals-b01a', false, '0.00'), 0n),
    null,
    'nothing brought in: no words'
  );
  t.equal(
    openingExplains(c('opening-cash-equals-b01a', true, '0.00'), in300),
    null,
    'a check that holds: no words'
  );
  t.end();
});

test('v49 S4-3: a closing entry counts in neither the subject nor the threshold (December)', async (t) => {
  const closing = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  for (const d of closing.drafts) await post('JournalEntry', d.name);
  const dec = await read('explain_change', {
    subject: 'totalIncome',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [
      dec.current,
      dec.worthExplaining.thresholds.income,
      dec.worthExplaining.thresholds.expense,
    ],
    ['210.00', '210.00', '120.00'],
    "December's revenue is the till sale's 210, the year's closing entry (64,710 out of Sales on 12-31) left out, in the subject and the threshold alike"
  );
});

test('cleanup', async () => {
  await fyo.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
