/**
 * Issue 201: a return of a sale partly paid with loyalty points gives back
 * its share of the points, and the rest in money. Synthetic books.
 */
import * as zone from 'models/companyTimeZone';
import {
  clearPostedReadingCaches,
  Invoice,
} from 'models/baseModels/Invoice/Invoice';
import * as returnedPoints from 'models/baseModels/Invoice/returnedPoints';
import { restorePostedPrograms } from 'models/baseModels/Invoice/postedProgram';
import { adjustingEInvoiceOf } from 'models/einvoice/einvoiceBlock';
import { redeemableLoyaltyPoints, returnedPointsSpent } from 'models/helpers';
import Database from 'better-sqlite3';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { postedLoyaltyValueOnOpen } from 'server/postedLoyaltyValueOnOpen';
import {
  closeCore,
  getFyo,
  initCore,
  resolveSetupWizardOptions,
} from 'server/core';
import { outstandingProblems } from 'scripts/books/invoiceOutstanding';
import setupInstance from 'setup/setupInstance';
import { allowAllPostingGateForTests, getTestFyo } from 'tests/helpers';
import {
  decideApproval,
  describeApproval,
  documentContentOf,
  getApproval,
  requestApproval,
} from '../approvals';
import { postUiBatch } from '../approverPost';
import { decideBatch, getBatchItems, requestBatchApproval } from '../batches';
import { sweep } from '../einvoice/issues';
import { invokeAgentTool } from '../invoke';
import { withPointsBack } from '../approvalPointsBack';
import { pointsBackOf } from '../pointsBack';
import { getPdfEngine } from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import { approvalsPostingGate } from '../postingGate';
import {
  closedAtEnd,
  closingTest as test,
  sharedAsBefore,
} from './returnsWithin';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

let seq = 0;

/** The company's today, for what is only said (pointsBack.ts). */
const realToday = zone.companyToday;
const itIs = (day: string | null) =>
  Object.assign(zone, {
    companyToday: day ? () => Promise.resolve(day) : realToday,
  });

/** Open for the set-up; `gated` on, it posts only what was approved. */
let gated = false;
const gateOfTests = {
  ...approvalsPostingGate,
  check: (...a: Any[]) =>
    ((gated ? approvalsPostingGate : allowAllPostingGateForTests) as Any).check(
      ...a
    ),
  confirmed: (...a: Any[]) =>
    gated ? (approvalsPostingGate as Any).confirmed(...a) : Promise.resolve(),
} as typeof approvalsPostingGate;

async function books(country: string, dbPath = ':memory:') {
  const us = country !== 'Vietnam';
  const k = us ? 1 : 1000;
  const fyo = closedAtEnd(getTestFyo({ postingGate: gateOfTests }));
  await setupInstance(
    dbPath,
    await resolveSetupWizardOptions(fyo, {
      country,
      companyName: 'Points Co',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const account = async (name: string, like: string, rootType: string) => {
    const [found] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, name: ['like', like] },
    })) as Any[];
    if (found) return found.name as string;
    const [parent] = (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, rootType },
    })) as Any[];
    const doc = fyo.doc.getNewDoc('Account', {
      name,
      rootType,
      parentAccount: parent.name,
    } as Any);
    await doc.sync();
    return doc.name as string;
  };
  const income = await account('Sales', us ? 'Sales' : '5111%', 'Income');
  const debtors = us ? 'Debtors' : '131 - Phải thu của khách hàng';
  const expense = await account(
    'Points given',
    us ? 'Points given' : '6421%',
    'Expense'
  );
  const other = await account(
    'Other cost',
    us ? 'Other cost' : '6422%',
    'Expense'
  );
  const tax = await account(
    'Tax owed',
    us ? 'Tax owed' : '33311%',
    'Liability'
  );
  const discount = await account(
    'Discounts',
    us ? 'Discounts' : '521%',
    'Income'
  );
  for (const rate of [10, 5, 7.25])
    await fyo.doc
      .getNewDoc('Tax', {
        name: `T${rate}`,
        details: [{ account: tax, rate }],
      } as Any)
      .sync();
  await fyo.singles.AccountingSettings!.setAndSync({
    enableDiscounting: true,
    discountAccount: discount,
  } as Any);
  for (const name of ['A', 'B', 'C', 'D'])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100 * k),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: income,
      } as Any)
      .sync();
  const write = async (tool: string, input: Any) =>
    (
      (await invokeAgentTool(fyo, tool, {
        idempotencyKey: `points-return-${++seq}`,
        agentId: 'p',
        reason: 'test',
        ...input,
      })) as Any
    ).result;
  const club = async (name: string, extra: Any = {}) =>
    await write('create_loyalty_program', {
      name,
      fromDate: '2020-01-01',
      toDate: '2099-12-31',
      tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
      pointValue: k,
      expiryDays: 30,
      expenseAccount: expense,
      ...extra,
    });
  await club('Club');

  const make = async (party: string, extra: Any, date: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      party,
      account: debtors,
      date: new Date(date),
      ...extra,
    } as Any) as Any;
    await doc.sync();
    return doc;
  };
  let customers = 0;
  /** A customer who earned `earned` points (000s in VND) on 1 March. */
  const customer = async (earned: number, program = 'Club') => {
    const name = `Customer ${++customers}`;
    await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Customer',
        loyaltyProgram: program,
        defaultAccount: debtors,
      } as Any)
      .sync();
    const sale = await make(
      name,
      {
        loyaltyProgram: program,
        items: [
          { item: 'A', quantity: 1, rate: fyo.pesa(earned), account: income },
        ],
      },
      '2026-03-01'
    );
    await sale.submit();
    return name;
  };
  const line = (quantity: number, extra: Any = {}) => ({
    item: 'A',
    quantity,
    rate: fyo.pesa(100 * k),
    account: income,
    ...extra,
  });
  const draftSale = async (
    party: string,
    points: number,
    items: Any[] = [line(2, { tax: 'T10' })],
    { date = '2026-03-10', program = 'Club', ...extra }: Any = {}
  ) => {
    return await make(
      party,
      {
        loyaltyProgram: program,
        redeemLoyaltyPoints: true,
        loyaltyPoints: points,
        items,
        ...extra,
      },
      date
    );
  };
  const sell = async (...of: Parameters<typeof draftSale>) => {
    const sale = await draftSale(...of);
    await sale.submit();
    return sale;
  };
  /** A draft return of `quantities`, by line (0 leaves it out). */
  const draft = async (
    sale: Any,
    quantities?: number[],
    date = '2026-03-20'
  ) => {
    const ret = (await sale.getReturnDoc())!;
    ret.date = new Date(date);
    ret.returnReason = 'test';
    if (quantities) {
      const by = new Map<string, number>(
        sale.items.map((row: Any, i: number) => [row.item, quantities[i] ?? 0])
      );
      ret.items = ret.items.filter((row: Any) => by.get(row.item));
      for (const row of ret.items)
        await row.set('quantity', -by.get(row.item)!);
      await ret.runFormulas();
    }
    await ret.sync();
    return ret;
  };
  const ledger = async (names: string[]) => {
    const net = new Map<string, number>();
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names] },
    })) as Any[])
      net.set(
        r.account,
        Math.round(
          ((net.get(r.account) ?? 0) + Number(r.debit) - Number(r.credit)) * 100
        ) / 100
      );
    return net;
  };
  const program = async (name = 'Club') => {
    const doc = (await fyo.doc.getDoc('LoyaltyProgram', name)) as Any;
    await doc.load();
    return doc;
  };
  const can = async (party: string, on: string) =>
    await redeemableLoyaltyPoints(fyo, party, on);
  return {
    fyo,
    write,
    k,
    us,
    accounts: { income, debtors, expense, other, tax, discount },
    customer,
    club,
    line,
    sell,
    draftSale,
    draft,
    ledger,
    program,
    can,
  };
}
type Books = Awaited<ReturnType<typeof books>>;

const why = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return '';
  } catch (err) {
    return (err as Error).message;
  }
};

type Case = [
  what: string,
  points: number,
  items: (b: Books) => Any[],
  extra: (b: Books) => Any,
  /** Quantities, then money, points and their value, in US dollars. */
  returns: [number[], number, number, number][]
];
const taxed = { tax: 'T10' };
const two = (b: Books) => [b.line(2, taxed)];
const three = (b: Books) => [b.line(3, taxed)];
const mixed = (b: Books) => [
  b.line(1, taxed),
  b.line(3, { item: 'B', tax: 'T5' }),
];
const centsOver = (b: Books) => [
  b.line(2, { ...taxed, rate: b.fyo.pesa(10.05 * b.k) }),
  b.line(1, { item: 'B', rate: b.fyo.pesa(50 * b.k) }),
];
const none = () => ({});
const CASES: Case[] = [
  ['all at once', 10, two, none, [[[2], 210, 10, 10]]],
  [
    'one, then one',
    10,
    two,
    none,
    [
      [[1], 105, 5, 5],
      [[1], 105, 5, 5],
    ],
  ],
  [
    '1 point over 3 items',
    1,
    three,
    none,
    [
      [[1], 109.67, 0, 0.33],
      [[1], 109.66, 1, 0.34],
      [[1], 109.67, 0, 0.33],
    ],
  ],
  [
    'two tax rates',
    7,
    mixed,
    none,
    [
      [[0, 1], 103.27, 2, 1.73],
      [[1, 1], 211.46, 3, 3.54],
      [[0, 1], 103.27, 2, 1.73],
    ],
  ],
  [
    '10% off a line',
    7,
    (b) => [b.line(3, { ...taxed, itemDiscountPercent: 10 })],
    none,
    [
      [[1], 96.67, 2, 2.33],
      [[2], 193.33, 5, 4.67],
    ],
  ],
  [
    '10% off the sale',
    7,
    mixed,
    () => ({ discountPercent: 10 }),
    [
      [[1, 1], 189.96, 4, 3.54],
      [[0, 2], 185.54, 3, 3.46],
    ],
  ],
  [
    '10% off after tax',
    7,
    three,
    () => ({ discountPercent: 10, discountAfterTax: true }),
    [
      [[1], 96.67, 2, 2.33],
      [[2], 193.33, 5, 4.67],
    ],
  ],
  [
    'wholly in points',
    200,
    (b) => [b.line(2)],
    none,
    [
      [[1], 0, 100, 100],
      [[1], 0, 100, 100],
    ],
  ],
  [
    'no tax',
    7,
    (b) => [b.line(3)],
    none,
    [
      [[1], 97.67, 2, 2.33],
      [[1], 97.66, 3, 2.34],
      [[1], 97.67, 2, 2.33],
    ],
  ],
  // Goods 11.06, 11.06 and 50.00 of a sale of 72.11. The returns of A round the tax in
  // their points up, so B, which has no tax, puts 0.02 of it back: its points
  // post 2.10, not 2.08. Were that 0.02 taken off, 0.04 would stay.
  [
    'a cent of tax put back',
    3,
    centsOver,
    none,
    [
      [[1, 0], 10.6, 0, 0.46],
      [[1, 0], 10.6, 1, 0.46],
      [[0, 1], 47.91, 2, 2.08],
    ],
  ],
  // The same with 5% off, after tax: there it would stay on the discounts.
  [
    'a cent of tax put back, discount after tax',
    3,
    centsOver,
    () => ({ discountAfterTax: true, discountPercent: 5 }),
    [
      [[1, 0], 10.05, 0, 0.46],
      [[1, 0], 10.05, 1, 0.46],
      [[0, 1], 45.4, 2, 2.08],
    ],
  ],
];

for (const country of ['United States', 'Vietnam'])
  test(`issue 201: ${country}, the money, the points and the ledger`, async (t) => {
    const b = await books(country);
    for (const [what, points, items, extra, returns] of CASES) {
      const party = await b.customer(300);
      const sale = await b.sell(party, points, items(b), extra(b));
      const names = [sale.name];
      const got: Any[] = [];
      for (const [quantities] of returns) {
        const ret = await b.draft(sale, quantities);
        const asked = [
          Math.abs(ret.grandTotal.float),
          ret.loyaltyPoints,
          Number(ret.postedLoyaltyValue),
        ];
        await ret.submit();
        t.deepEqual(
          [
            Math.abs(ret.grandTotal.float),
            ret.loyaltyPoints,
            Number(ret.postedLoyaltyValue),
          ],
          asked,
          `${what}: it posts what its draft said`
        );
        names.push(ret.name);
        const row = (await b.ledger([ret.name])).get(b.accounts.debtors) ?? 0;
        t.equal(Math.abs(row), asked[0], `${what}: and owes the customer that`);
        got.push([quantities, ...asked]);
      }
      if (b.us) t.deepEqual(got, returns, what);
      else
        t.ok(
          got.every(([, money, , value], i) => {
            const [, usMoney, , usValue] = returns[i];
            return (
              Math.abs(value - usValue * 1000) <= 10 &&
              Math.abs(money - usMoney * 1000) <= 2000
            );
          }) && got.every(([, money]) => Number.isInteger(money)),
          `${what}: whole dong, the same shares: ${JSON.stringify(got)}`
        );
      t.deepEqual(
        [
          [...(await b.ledger(names))].filter(([, net]) => net),
          got.reduce((sum, [, money]) => sum + money * 100, 0).toFixed(0),
          got.reduce((sum, [, , given]) => sum + given, 0),
          await b.can(party, '2026-04-10'),
          await b.can(party, '2026-04-19'),
        ],
        [[], (sale.grandTotal.float * 100).toFixed(0), points, points, 0],
        `${what}: nothing is left on any account; the points last 30 days from the return`
      );
    }
    await b.fyo.close();
    t.end();
  });

/** The ledger owes or is owed what the sale and its returns have open. */
async function openAgrees(b: Books, names: string[]) {
  const rows = (await b.fyo.db.getAllRaw('SalesInvoice', {
    fields: ['outstandingAmount'],
    filters: { name: ['in', names], cancelled: false },
  })) as Any[];
  const open = rows.reduce((sum, r) => sum + Number(r.outstandingAmount), 0);
  const owed = (await b.ledger(names)).get(b.accounts.debtors) ?? 0;
  return Math.abs(open - owed) < 0.001;
}

/**
 * Sales paid almost wholly in points, a percentage off the whole after tax,
 * and uneven discounts by line. By hand, a line's goods are its price with
 * tax, less its own percentage, less its part of what the sale's percentage
 * comes to, by what the lines come to after their own (issue 196).
 */
const UNEVEN: [
  what: string,
  points: number,
  pointValue: number,
  discountPercent: number,
  items: (b: Books) => Any[],
  money: number,
  returns: [number[], number, number, number][]
][] = [
  [
    // With tax 501.20, 511.37 and 906.44; 3% of them all is 57.57, shared over
    // 501.20, 340.93 and 906.44.
    // Goods 329.70, 484.70 and 876.60 of 1,691.00, paid 1,685.00 in points.
    '337 points of 5.00 and 6.00 of money',
    337,
    5,
    3,
    (b) => [
      b.line(2, { rate: 233.66, tax: 'T7.25' }),
      b.line(4, {
        item: 'B',
        rate: 119.2,
        tax: 'T7.25',
        itemDiscountPercent: 33.33,
      }),
      b.line(4, { item: 'C', rate: 226.61 }),
    ],
    6,
    [
      [[0, 4, 0], 1.17, 66, 328.53],
      [[2, 0, 0], 1.72, 96, 482.98],
      [[0, 0, 4], 3.11, 175, 873.49],
    ],
  ],
  [
    // Goods 68.76, 364.25 and 6.99 of 440.00, paid 439.00 in points.
    '439 points of 1.00 and 1.00 of money',
    439,
    1,
    10,
    (b) => [
      b.line(5, { rate: 6.7, tax: 'T5' }),
      b.line(5, { item: 'B', rate: 75.56, tax: 'T7.25' }),
      b.line(0.5, { item: 'C', rate: 4.61, tax: 'T7.25' }),
      b.line(6, {
        item: 'D',
        rate: 8.05,
        tax: 'T7.25',
        itemDiscountPercent: 10,
      }),
    ],
    1,
    [
      [[5, 0, 0.5, 5], 0.16, 69, 68.6],
      [[0, 5, 0, 0], 0.82, 363, 363.43],
      [[0, 0, 0, 1], 0.02, 7, 6.97],
    ],
  ],
];

test('issue 201: a return never charges the customer', async (t) => {
  for (const country of ['Poland', 'India']) {
    const b = await books(country);
    const [what, points, pointValue, discountPercent, items, money, returns] =
      UNEVEN[country === 'Poland' ? 0 : 1];
    await b.club('Uneven', { pointValue });
    for (const cancelled of [false, true]) {
      const party = await b.customer(2000, 'Uneven');
      const rows = items(b).map((row) => ({
        ...row,
        rate: b.fyo.pesa(row.rate),
      }));
      const sale = await b.sell(party, points, rows, {
        program: 'Uneven',
        discountAfterTax: true,
        discountPercent,
      });
      t.equal(sale.grandTotal.float, money, `${country}: ${what}`);
      const names = [sale.name];
      const got: Any[] = [];
      for (const [i, [quantities]] of returns.entries()) {
        let ret = await b.draft(sale, quantities);
        await ret.submit();
        names.push(ret.name);
        if (cancelled && i === 1) {
          await ret.cancel();
          t.ok(await openAgrees(b, names), 'cancelled: the ledger agrees');
          ret = await b.draft(sale, quantities);
          await ret.submit();
          names.push(ret.name);
        }
        got.push([
          quantities,
          -ret.grandTotal.float,
          ret.loyaltyPoints,
          Number(ret.postedLoyaltyValue),
        ]);
        t.ok(await openAgrees(b, names), 'what is open is in the ledger');
        const print = await printModel(b.fyo, 'SalesInvoice', ret.name);
        const back = await pointsBackOf(b.fyo, ret);
        t.deepEqual(
          [
            Number(print.totals!.loyalty!.points),
            Number(
              print.totals!.loyalty!.worth ?? print.totals!.loyalty!.amount
            ),
            back!.points,
            Number(back!.value),
            back!.stays,
          ],
          [...got[i].slice(2), ...got[i].slice(2), undefined],
          'the print and the page say the same'
        );
      }
      t.deepEqual(got, returns, `${country}: each gives back its goods’ share`);
      t.deepEqual(
        [...(await b.ledger(names))].filter(([, net]) => net),
        [],
        `${country}: nothing is left on any account`
      );
    }
    await b.fyo.close();
  }
  t.end();
});

test('issue 201: a rounding after a cancel never charges a cent', async (t) => {
  const b = await books('United States');
  await b.club('Cents', { pointValue: 0.01 });
  // 10 at 10.00: 99.99 in points, a cent of money.
  const sale = await b.sell(
    await b.customer(20000, 'Cents'),
    9999,
    [b.line(10, { rate: b.fyo.pesa(10) })],
    { program: 'Cents' }
  );
  const back = async (quantity: number) => {
    const ret = await b.draft(sale, [quantity]);
    await ret.submit();
    return ret;
  };
  const says = (ret: Any) => [
    Math.abs(ret.grandTotal.float),
    ret.loyaltyPoints,
    Number(ret.postedLoyaltyValue),
  ];
  const first = await back(4);
  t.deepEqual(says(first), [0, 4000, 40], '4: the cent isn’t due yet');
  const second = await back(4);
  t.deepEqual(says(second), [0.01, 3999, 39.99], '4 more: it is');
  await first.cancel();
  // 5 of the 10 are back, worth 50.00, and 39.99 was given: 10.01 is left for
  // goods of 10.00.
  const third = await back(1);
  t.deepEqual(says(third), [0, 1001, 10], '1: no more than its goods');
  const last = await back(5);
  t.deepEqual(says(last), [0, 4999, 50], 'the rest: what is left');
  t.deepEqual(
    [
      ...(await b.ledger(
        [sale, first, second, third, last].map((d) => d.name)
      )),
    ].filter(([, net]) => net),
    [],
    'nothing is left on any account'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: returns at random give back exactly the sale', async (t) => {
  let seed = 201;
  const below = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  const pick = <T>(of: T[]) => of[below(of.length)];
  const b = await books('United States');
  const worth = [1, 5, 0.37];
  for (const pointValue of worth)
    await b.club(`P${pointValue}`, { pointValue });
  const wrong: string[] = [];
  let returned = 0;
  for (let n = 0; n < 6; n++) {
    const flag = (what: string) => wrong.push(`sale ${n}: ${what}`);
    const pointValue = pick(worth);
    const program = `P${pointValue}`;
    const party = await b.customer(12000, program);
    const items = ['A', 'B', 'C'].map((item) =>
      b.line(1 + below(4), {
        item,
        rate: b.fyo.pesa((500 + below(25000)) / 100),
        tax: pick(['T10', 'T5', 'T7.25', null]),
        itemDiscountPercent: pick([0, 0, 10, 33.33]),
      })
    );
    const terms = {
      discountAfterTax: n % 3 !== 0,
      discountPercent: pick([0, 3, 10, 12.5]),
    };
    // As many points as it takes, but for the last of them; or one point. The
    // most a sale accepts is a little under that where tax rates differ.
    let sale: Any;
    let goods = 0;
    let points = 0;
    for (const part of n % 4 === 3 ? [0] : [1, 0.99, 0.97, 0.9]) {
      sale = await b.draftSale(
        party,
        0,
        items.map((row) => ({ ...row })),
        { ...terms, redeemLoyaltyPoints: false, program }
      );
      goods = sale.grandTotal.float;
      points = Math.max(1, Math.ceil((goods * part) / pointValue) - 1);
      const refused = await why(async () => {
        await sale.set('redeemLoyaltyPoints', true);
        await sale.set('loyaltyPoints', points);
        await sale.sync();
        await sale.submit();
      });
      if (!refused) break;
      if (!/no need/.test(refused)) flag(refused);
    }
    const value = Number(sale.postedLoyaltyValue);
    const names = [sale.name];
    const left = items.map((row) => row.quantity);
    const standing: Any[] = [];
    let cancels = 1;
    while (left.some((q) => q)) {
      const take = left.map((q) => below(q + 1));
      if (!take.some((q) => q)) continue;
      const ret = await b.draft(sale, take);
      await ret.submit();
      names.push(ret.name);
      returned++;
      take.forEach((q, i) => (left[i] -= q));
      const money = -ret.grandTotal.float;
      const gave = Number(ret.postedLoyaltyValue);
      const share = (points * (money + gave)) / goods;
      if (money < 0) flag(`charges ${-money}`);
      if (gave < 0 || ret.loyaltyPoints < 0) flag('takes points');
      // Two roundings, and another after a cancel in the middle.
      if (Math.abs(ret.loyaltyPoints - share) > 2)
        flag(`${ret.loyaltyPoints} points for a share of ${share}`);
      if (Math.abs(gave - (share * value) / points) > 0.02 + 1e-9)
        flag(`worth ${gave} for a share of ${(share * value) / points}`);
      standing.push({ ret, take, money, gave });
      if (!(await openAgrees(b, names))) flag('the ledger parts');
      if (cancels && standing.length === 2) {
        cancels--;
        const [gone] = standing.splice(below(2), 1);
        await (
          (await b.fyo.doc.getDoc('SalesInvoice', gone.ret.name)) as Any
        ).cancel();
        gone.take.forEach((q: number, i: number) => (left[i] += q));
        if (!(await openAgrees(b, names))) flag('a cancel: the ledger parts');
      }
    }
    const sum = (of: (x: Any) => number) =>
      Math.round(standing.reduce((a, x) => a + of(x), 0) * 100) / 100;
    if (
      sum((x) => x.money) !== sale.grandTotal.float ||
      sum((x) => x.gave) !== value ||
      sum((x) => x.ret.loyaltyPoints) !== points
    )
      flag('its returns don’t come to the sale');
    const rest = [...(await b.ledger(names))].filter(([, net]) => net);
    if (rest.length) flag(`left: ${JSON.stringify(rest)}`);
  }
  t.deepEqual(wrong, [], `${returned} returns of 6 sales`);
  await b.fyo.close();
  t.end();
});

test('issue 201: the last goods at other terms, and what stays', async (t) => {
  const b = await books('United States');
  const sale = await b.sell(await b.customer(30), 10);
  const first = await b.draft(sale, [1]);
  await first.submit();
  t.equal(
    (await pointsBackOf(b.fyo, first))!.stays,
    undefined,
    'goods are out'
  );
  // Half of it off: 55.00 of goods, not 110.00.
  const last = await b.draft(sale, [1]);
  await last.items[0].set('itemDiscountPercent', 50);
  await last.runFormulas();
  await last.sync();
  const says = async () => [
    -last.grandTotal.float,
    last.loyaltyPoints,
    (await pointsBackOf(b.fyo, last))!.stays,
    (await printModel(b.fyo, 'SalesInvoice', last.name)).totals!.loyalty!.stays,
  ];
  const want = [
    52.5,
    3,
    { points: 2, value: '2.50' },
    { points: '2', worth: '2.50', sale: sale.name },
  ];
  t.deepEqual(await says(), want, 'its draft says what stays');
  await last.submit();
  t.deepEqual(await says(), want, 'and so does the posted note');
  t.equal(
    (await pointsBackOf(b.fyo, first))!.stays,
    undefined,
    'the first one, still not'
  );
  await b.fyo.close();
  t.end();
});

test('issue 210: a credit note without points never charges the customer', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-charges-'));
  const dbPath = path.join(dir, 'charges.books.db');
  const b = await books('United States', dbPath);
  const sale = await b.sell(
    await b.customer(30),
    0,
    [b.line(1, { itemDiscountPercent: 60 }), b.line(1, { item: 'B' })],
    { redeemLoyaltyPoints: false, discountAfterTax: true, discountPercent: 50 }
  );
  t.equal(sale.grandTotal.float, 40, 'A for 11.43, B for 28.57');
  // Shared by prices, as before issue 196: A for -10.00, B for 50.00.
  const words = await why(() => sharedAsBefore(() => b.draft(sale, [1, 0])));
  t.ok(
    /would charge .* 10\.00 instead/.test(words) && words.includes(sale.name),
    `A alone is refused: ${words}`
  );

  await b.fyo.doc
    .getNewDoc('Party', { name: 'Supplier', role: 'Supplier' } as Any)
    .sync();
  const bill = b.fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'Supplier',
    account: 'Creditors',
    date: new Date('2026-03-10'),
    discountAfterTax: true,
    discountPercent: 50,
    items: [
      b.line(1, { itemDiscountPercent: 60, account: b.accounts.other }),
      b.line(1, { item: 'B', account: b.accounts.other }),
    ],
  } as Any) as Any;
  await bill.sync();
  await bill.submit();
  const owed = await why(() => sharedAsBefore(() => b.draft(bill, [1, 0])));
  t.ok(
    /would add .* 10\.00 to what you owe Supplier instead of taking it off/.test(
      owed
    ),
    `a purchase return, in its own words: ${owed}`
  );

  // Issue 213: a line added with a positive quantity counts as a negative one,
  // also where points were used: 110.00 of goods gives back 110.00.
  for (const points of [0, 30]) {
    const made = async (quantity: number) => {
      const other = await b.sell(
        await b.customer(points || 30),
        points,
        [b.line(2, { tax: 'T10' })],
        points ? {} : { redeemLoyaltyPoints: false }
      );
      const ret = (await other.getReturnDoc())! as Any;
      ret.returnReason = 'test';
      ret.date = new Date('2026-03-20');
      ret.items = [];
      await ret.append('items', b.line(quantity, { tax: 'T10' }));
      await ret.runFormulas();
      await ret.sync();
      await ret.submit();
      return {
        open: await openAgrees(b, [other.name, ret.name]),
        charging: outstandingProblems(dbPath).charging,
        total: ret.grandTotal.float as number,
        points: (ret.loyaltyPoints as number) || 0,
        taxes: ret.taxes.map((x: Any) => x.amount.float),
        ledger: await b.ledger([ret.name]),
      };
    };
    const right = await made(-1);
    t.deepEqual(await made(1), right, `${points} points: as entered negative`);
    t.deepEqual(
      [right.open, right.charging, right.total + right.points < -109],
      [true, [], points === 0],
      `gives back ${-right.total} and ${right.points} points`
    );
  }

  // One an earlier version posted.
  const { validateReturnGivesBack } = Invoice.prototype;
  Invoice.prototype.validateReturnGivesBack = () => undefined;
  let old: Any;
  try {
    await sharedAsBefore(async () => {
      old = await b.draft(sale, [1, 0]);
      await old.submit();
    });
  } finally {
    Invoice.prototype.validateReturnGivesBack = validateReturnGivesBack;
  }
  t.equal(old.grandTotal.float, 10, 'one posted before this charges 10.00');
  t.notOk(await openAgrees(b, [sale.name, old.name]), 'and the ledger parts');
  const found = outstandingProblems(dbPath);
  t.deepEqual(
    [found.problems, found.charging],
    [
      [],
      [{ schemaName: 'SalesInvoice', name: sale.name, note: old.name, by: 10 }],
    ],
    'books:outstanding names the sale and the note'
  );
  for (const fix of [[], ['--fix', '--by', 'tester', '--yes']]) {
    const run = spawnSync(
      './scripts/runner.sh',
      ['scripts/books/outstanding.ts', '--db', dbPath, ...fix],
      { encoding: 'utf8', env: { ...process.env } }
    );
    t.ok(
      run.status === 1 &&
        run.stdout.includes(`Cancel ${old.name as string}, then return`),
      `${fix[0] ?? 'read'}: exit ${String(run.status)}, and what to do`
    );
  }
  t.deepEqual(
    outstandingProblems(dbPath),
    found,
    'and --fix leaves the figures alone'
  );
  await (
    (await b.fyo.doc.getDoc('SalesInvoice', old.name, {
      skipDocumentCache: true,
    })) as Any
  ).cancel();
  const [again] = (await b.fyo.db.getAllRaw('SalesInvoice', {
    fields: ['outstandingAmount'],
    filters: { name: sale.name },
  })) as Any[];
  t.deepEqual(
    [
      Number(again.outstandingAmount),
      (await b.ledger([sale.name, old.name])).get(b.accounts.debtors),
      outstandingProblems(dbPath).charging,
    ],
    [40, 40, []],
    'cancelled: both are the sale’s 40.00 again'
  );

  const both = await b.draft(
    (await b.fyo.doc.getDoc('SalesInvoice', sale.name)) as Any
  );
  await both.submit();
  t.equal(both.grandTotal.float, -40, 'both together give back what was paid');
  t.ok(
    await openAgrees(b, [sale.name, old.name, both.name]),
    'and the ledger agrees'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: returns cancelled, made again, and drafted together', async (t) => {
  const b = await books('United States');
  const party = await b.customer(300);
  const sale = await b.sell(party, 1, three(b));
  const first = await b.draft(sale, [1]);
  await first.submit();
  const second = await b.draft(sale, [1]);
  await second.submit();
  await first.cancel();
  const again = await b.draft(sale, [2]);
  await again.submit();
  t.deepEqual(
    [second, again].map((r) => [
      -r.grandTotal.float,
      r.loyaltyPoints,
      Number(r.postedLoyaltyValue),
    ]),
    [
      [109.66, 1, 0.34],
      [219.34, 0, 0.66],
    ],
    'what is left, after the cancelled one'
  );
  t.deepEqual(
    [
      ...(await b.ledger([sale.name, first.name, second.name, again.name])),
    ].filter(([, net]) => net),
    [],
    'nothing left'
  );

  // A draft changed by hand, and saved more than once.
  const whole = await b.draft(await b.sell(await b.customer(300), 10, two(b)));
  await whole.sync();
  await whole.items[0].set('quantity', -1);
  await whole.sync();
  b.fyo.doc.removeFromCache('SalesInvoice', whole.name);
  const half = (await b.fyo.doc.getDoc('SalesInvoice', whole.name)) as Any;
  t.deepEqual(
    [half.grandTotal.float, half.loyaltyPoints, half.postedLoyaltyValue],
    [-105, 5, whole.postedLoyaltyValue],
    'a draft saved again has its new share'
  );
  t.equal(Number(half.postedLoyaltyValue), 5, 'and its value');
  t.equal(await why(() => half.submit()), '', 'and posts');

  const both = await b.sell(await b.customer(300), 1, two(b));
  const a = await b.draft(both, [1]);
  const c = await b.draft(both, [1]);
  t.deepEqual([a.loyaltyPoints, c.loyaltyPoints], [1, 1], 'each on its own');
  await a.submit();
  await c.submit();
  t.deepEqual(
    [a.loyaltyPoints, c.loyaltyPoints],
    [1, 0],
    'together no more than the sale took'
  );
  await b.fyo.close();
  t.end();
});

test('issue 222: two returns of one points sale in one till session: the second gives back what is left', async (t) => {
  // Task vn10 for lp1 (team/task/vn10/ANSWER-lp1-222-helper.md): the till
  // refuses such returns today, so these are its drafts as the till would
  // make them, one session apart from the posted returns.
  const b = await books('United States');
  const sale = await b.sell(await b.customer(300), 1, two(b));
  const [cash] = (await b.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, accountType: 'Cash' },
  })) as Any[];
  const session = b.fyo.doc.getNewDoc('TillSession', {
    cashier: 'Mai',
    status: 'open',
    cashAccount: cash.name,
    openedAt: new Date(),
  });
  await session.sync();
  const inSession = async () => {
    const ret = (await b.draft(sale, [1])) as Any;
    await ret.set('tillSession', session.name);
    await ret.sync();
    return ret;
  };
  const first = await inSession();
  const second = await inSession();
  const share = async (ret: Any) => {
    const r = (await returnedPoints.returnedPointsOf(ret))!;
    return [r.points, r.value.float];
  };
  const [one, two_] = [await share(first), await share(second)];
  t.deepEqual(
    [one[0] + two_[0], Math.round((one[1] + two_[1]) * 100) / 100],
    [sale.loyaltyPoints, Math.abs(sale.keptLoyaltyValue()!.float)],
    'together they give back the sale’s points and their value'
  );
  t.deepEqual(
    two_,
    [
      (sale.loyaltyPoints ?? 0) - one[0],
      Math.round((Math.abs(sale.keptLoyaltyValue()!.float) - one[1]) * 100) /
        100,
    ],
    'the second, the last, what is left'
  );
  await b.fyo.close();
  t.end();
});

test('issue 222: one return posted, then two of the same points sale in one till session: the last gives back what is left', async (t) => {
  // Task vn10 for lp1 (team/task/vn10/ANSWER-lp1-222-helper.md): the till
  // refuses such returns today, so these are its drafts as the till would
  // make them, one session apart from the posted returns.
  const b = await books('United States');
  const sale = await b.sell(await b.customer(300), 2, three(b));
  const posted = await b.draft(sale, [1]);
  await posted.submit();
  const [cash] = (await b.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, accountType: 'Cash' },
  })) as Any[];
  const session = b.fyo.doc.getNewDoc('TillSession', {
    cashier: 'Mai',
    status: 'open',
    cashAccount: cash.name,
    openedAt: new Date(),
  });
  await session.sync();
  const inSession = async () => {
    const ret = (await b.draft(sale, [1])) as Any;
    await ret.set('tillSession', session.name);
    await ret.sync();
    return ret;
  };
  const first = await inSession();
  const second = await inSession();
  const share = async (ret: Any) => {
    const r = (await returnedPoints.returnedPointsOf(ret))!;
    return [r.points, r.value.float];
  };
  const [one, two_] = [await share(first), await share(second)];
  const before = [posted.loyaltyPoints, Number(posted.postedLoyaltyValue)];
  const value = Math.abs(sale.keptLoyaltyValue()!.float);
  const sum = (a: number, b_: number, c: number) =>
    Math.round((a + b_ + c) * 100) / 100;
  t.deepEqual(
    [before[0] + one[0] + two_[0], sum(before[1], one[1], two_[1])],
    [sale.loyaltyPoints, value],
    'the three give back the sale’s points and their value'
  );
  t.deepEqual(
    two_,
    [
      (sale.loyaltyPoints ?? 0) - before[0] - one[0],
      Math.round((value - before[1] - one[1]) * 100) / 100,
    ],
    'the last, what is left after the posted one and the session’s first'
  );
  t.notDeepEqual(two_, one, 'which here is not a part like the first');
  await b.fyo.close();
  t.end();
});

test('issue 201: the value is the sale’s, and so is the account', async (t) => {
  const b = await books('United States');
  const sale = await b.sell(await b.customer(300), 10);
  const club = await b.program();
  await b.fyo.db.update('LoyaltyProgram', {
    name: club.name,
    conversionFactor: 5,
    expenseAccount: b.accounts.other,
  });
  b.fyo.doc.removeFromCache('LoyaltyProgram', club.name);
  const ret = await b.draft(sale, [1]);
  await ret.submit();
  const rows = await b.ledger([ret.name]);
  t.deepEqual(
    [
      Number(ret.postedLoyaltyValue),
      ret.loyaltyExpenseAccount,
      rows.get(b.accounts.expense),
      rows.get(b.accounts.other),
    ],
    [5, b.accounts.expense, -4.55, undefined],
    'a point’s value and the program’s account changed since: no difference'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: a return dated before its sale, and a program that ended', async (t) => {
  const b = await books('United States');
  const party = await b.customer(10);
  const sale = await b.sell(party, 10);
  const ret = await b.draft(sale, undefined, '2026-03-05');
  await ret.submit();
  t.deepEqual(
    [
      await b.can(party, '2026-03-09'),
      await b.can(party, '2026-03-10'),
      await b.can(party, '2026-04-08'),
      await b.can(party, '2026-04-09'),
    ],
    [10, 10, 10, 0],
    'the points last from the sale’s date, and are there once'
  );
  await b.club('Ended', { name: 'Ended' });
  const late = await b.sell(await b.customer(50, 'Ended'), 10, undefined, {
    program: 'Ended',
  });
  const ended = await b.program('Ended');
  await ended.setAndSync({ isEnabled: false });
  await b.fyo.db.update('LoyaltyProgram', {
    name: 'Ended',
    toDate: '2026-03-15',
  });
  b.fyo.doc.removeFromCache('LoyaltyProgram', 'Ended');
  const back = await b.draft(late);
  t.equal(await why(() => back.submit()), '', 'it still posts');
  t.notOk((await b.program('Ended')).isEnabled, 'and doesn’t switch it on');
  await b.fyo.close();
  t.end();
});

test('issue 201: the program’s uses', async (t) => {
  const b = await books('United States');
  await b.club('Twice', { name: 'Twice' });
  await b.fyo.db.update('LoyaltyProgram', { name: 'Twice', maximumUse: 2 });
  b.fyo.doc.removeFromCache('LoyaltyProgram', 'Twice');
  const at = async () => {
    const p = await b.program('Twice');
    return [p.used ?? 0, !!p.isEnabled];
  };
  const party = await b.customer(300, 'Twice');
  const of = { program: 'Twice' };
  const one = await b.sell(party, 10, undefined, of);
  const two2 = await b.sell(party, 10, undefined, of);
  t.deepEqual(await at(), [2, false], 'used up, so it switched itself off');
  const half = await b.draft(one, [1]);
  await half.submit();
  t.deepEqual(await at(), [2, false], 'part of a sale back: still a use');
  const rest = await b.draft(one, [1]);
  await rest.submit();
  t.deepEqual(await at(), [1, true], 'all of it back: one use less, and on');
  await half.cancel();
  t.deepEqual(await at(), [2, false], 'no longer whole: a use again');
  await rest.cancel();
  t.deepEqual(await at(), [2, false], 'counted once');
  const whole = await b.draft(two2);
  await (await b.program('Twice')).setAndSync({ isEnabled: true });
  await (await b.program('Twice')).setAndSync({ isEnabled: false });
  await whole.submit();
  t.deepEqual(await at(), [1, false], 'switched off by hand: it stays off');
  await b.fyo.close();
  t.end();
});

test('issue 201: cancelling a return whose points were used', async (t) => {
  const b = await books('United States');
  const spend = (party: string, date = '2026-03-25') =>
    b.sell(party, 10, [b.line(1)], { date });

  const party = await b.customer(10);
  const ret = await b.draft(await b.sell(party, 10));
  await ret.submit();
  const used = await spend(party);
  t.deepEqual(
    await returnedPointsSpent(ret),
    { points: 10, usedOn: [used.name] },
    'what it would take, and from which sale'
  );
  t.equal(
    await why(() => ret.cancel()),
    `Can't cancel ${ret.name}: 10 of the points it gave back were used on ${used.name}. Cancel ${used.name} first, or leave this return and invoice the goods again.`,
    'refused, with both ways out'
  );
  t.notOk(ret.cancelled, 'nothing was cancelled');
  await used.cancel();
  t.equal(await why(() => ret.cancel()), '', 'once that sale is cancelled');
  t.equal(await b.can(party, '2026-03-26'), 0, 'and the points are gone');

  const rich = await b.customer(50);
  const covered = await b.draft(await b.sell(rich, 10));
  await covered.submit();
  await spend(rich);
  t.equal(
    await why(() => covered.cancel()),
    '',
    'other points cover that sale: it can be cancelled'
  );

  // Its other points had expired (31 March) by the later sale's day.
  const stale = await b.customer(50);
  const late = await b.draft(await b.sell(stale, 10));
  await late.submit();
  const after = await spend(stale, '2026-04-05');
  t.ok(
    (await why(() => late.cancel())).includes(after.name),
    'points that had expired by then don’t cover it'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: what stays refused', async (t) => {
  const b = await books('United States');
  const sale = await b.sell(await b.customer(300), 10);
  const ret = await b.draft(sale, [1]);
  const reread = async () => {
    b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
    b.fyo.doc.removeFromCache('SalesInvoice', sale.name);
    return (await b.fyo.doc.getDoc('SalesInvoice', ret.name)) as Any;
  };
  const set = (name: string, value: string | null) =>
    b.fyo.db.update('SalesInvoice', { name, postedLoyaltyValue: value });

  await set(ret.name, null);
  t.ok(
    (await why(async () => (await reread()).submit())).includes(
      'Delete this draft and make the return again'
    ),
    'a draft from before: it has no value'
  );
  await postedLoyaltyValueOnOpen(b.fyo, ':memory:');
  t.equal(
    (await reread()).postedLoyaltyValue ?? null,
    null,
    'and opening the company doesn’t give it one'
  );

  const old = await reread();
  await old.sync();
  t.ok(old.redeemedReturnRefusal(), 'nor does saving it again');

  await set(ret.name, '5');
  await set(sale.name, 'Unknown');
  const unknown = await reread();
  await unknown.sync();
  t.equal(unknown.postedLoyaltyValue, 'Unknown', 'the sale’s isn’t known');
  t.ok(
    (await why(() => unknown.submit())).includes('Ask your accountant'),
    'so its return is refused, with who to ask'
  );

  await set(sale.name, '10');
  const fine = await reread();
  await fine.sync();
  fine.tillSession = 'TILL-0001';
  t.equal(
    fine.redeemedReturnRefusal(),
    null,
    'at a till too, since part 2 (testTillPointsReturn201)'
  );
  fine.tillSession = null;
  t.equal(fine.redeemedReturnRefusal(), null, 'not otherwise');
  const country = b.fyo.singles.SystemSettings!.countryCode;
  b.fyo.singles.SystemSettings!.countryCode = 'sg';
  t.ok(fine.redeemedReturnRefusal(), 'in Singapore');
  b.fyo.singles.SystemSettings!.countryCode = country;

  const posted = await b.draft(sale, [1]);
  await posted.submit();
  await set(posted.name, null);
  b.fyo.doc.removeFromCache('SalesInvoice', posted.name);
  await postedLoyaltyValueOnOpen(b.fyo, ':memory:');
  b.fyo.doc.removeFromCache('SalesInvoice', posted.name);
  const next = await b.draft(sale, [1]);
  t.equal(
    next.postedLoyaltyValue,
    'Unknown',
    'nor after a posted return with no known value (Frappe Books)'
  );

  const bought = b.fyo.doc.getNewDoc('PurchaseInvoice', {
    redeemLoyaltyPoints: true,
    isReturn: true,
  } as Any) as Any;
  t.equal(bought.redeemsPoints, false, 'a purchase never has points');
  await b.fyo.close();
  t.end();
});

const TOKEN = 'synthetic-approver-token-201';

test('issue 201: an agent drafts it, a person approves it, and the cancel', async (t) => {
  itIs('2026-04-10');
  const b = await books('United States');
  const party = await b.customer(10);
  const sale = await b.sell(party, 10);
  const note = await b.write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: sale.name,
    date: '2026-03-20',
    returnReason: 'damaged',
    lines: [{ item: 'A', quantity: 1 }],
  });
  t.deepEqual(
    [note.grandTotal, note.loyaltyReturned, note.loyaltyRedemption],
    [
      '-105.00',
      {
        sale: sale.name,
        program: 'Club',
        points: 5,
        value: '5.00',
        lastDay: '2026-04-18',
        today: { program: 'Club', use: 'ok', worth: null },
        expenseAccount: b.accounts.expense,
      },
      undefined,
    ],
    'the draft says the money, the points, their value and their last day'
  );
  const ask = async (name: string, action: 'submit' | 'cancel') =>
    (await requestApproval(b.fyo, {
      schemaName: 'SalesInvoice',
      name,
      action,
      agentId: 'p',
      reason: 'test',
    } as Any)) as Any;
  const decide = (id: string) =>
    decideApproval(
      b.fyo,
      id,
      {
        decision: 'approve',
        approverId: 'Owner',
        approverKind: 'human',
        reason: 'ok',
      } as Any,
      TOKEN
    );
  /** With the gate on, as an agent posts: only what was approved. */
  const post = async (name: string) => {
    const was = process.env.PACIOLI_APPROVER_TOKEN;
    gated = true;
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    try {
      await b.write('submit_document', { schemaName: 'SalesInvoice', name });
    } finally {
      gated = false;
      if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
      else process.env.PACIOLI_APPROVER_TOKEN = was;
    }
  };

  t.ok((await why(() => post(note.name))).length, 'not without an approval');
  const asked = await ask(note.name, 'submit');
  const id = (asked.record ?? asked).id as string;
  const [row] = (await b.fyo.db.getAllRaw('AgentApproval', {
    fields: ['snapshot'],
    filters: { name: id },
  })) as Any[];
  t.ok(
    /"returnedPointsValue":"5(\.0+)?"/.test(row.snapshot),
    'the approval signs what the points are worth'
  );
  const facts = async (approval: string) =>
    (await withPointsBack(b.fyo, (await getApproval(b.fyo, approval)) as Any))
      .pointsBack;
  t.deepEqual(
    await facts(id),
    {
      sale: sale.name,
      program: 'Club',
      points: 5,
      value: '5.00',
      lastDay: '2026-04-18',
      today: { program: 'Club', use: 'ok', worth: null },
    },
    'its page says what the customer gets'
  );
  t.equal(
    (await describeApproval(b.fyo, (await getApproval(b.fyo, id))!))
      .effectiveStatus,
    'pending',
    'and isn’t stale, though the customer has no points left to spend'
  );
  await decide(id);
  await post(note.name);
  b.fyo.doc.removeFromCache('SalesInvoice', note.name);
  const posted = (await b.fyo.doc.getDoc('SalesInvoice', note.name)) as Any;
  t.ok(posted.submitted, 'and it posts');

  const cancel = await ask(note.name, 'cancel');
  const cancelId = (cancel.record ?? cancel).id as string;
  t.equal(
    (await facts(cancelId))?.points,
    5,
    'the cancel says it takes 5 back'
  );
  const later = await b.sell(party, 5, [b.line(1)], { date: '2026-03-25' });
  t.ok(
    (await why(() => decide(cancelId))).includes(
      `5 of the points it gave back were used on ${later.name}`
    ),
    'used since the request: the cancel can’t be approved'
  );
  t.ok(
    (await why(() => ask(note.name, 'cancel'))).includes(
      'No approval was requested'
    ),
    'nor asked for again'
  );

  t.ok(
    (
      await why(() =>
        b.write('create_draft_credit_note', {
          invoiceType: 'SalesInvoice',
          invoice: 'SINV-9999',
          date: '2026-03-20',
          returnReason: 'x',
        })
      )
    ).length,
    'a sale that isn’t there'
  );
  const waiting = b.fyo.doc.getNewDoc('SalesInvoice', {
    party,
    account: b.accounts.debtors,
    date: new Date('2026-03-26'),
    items: [b.line(1)],
  } as Any) as Any;
  await waiting.sync();
  t.ok(
    (
      await why(() =>
        b.write('create_draft_credit_note', {
          invoiceType: 'SalesInvoice',
          invoice: waiting.name,
          date: '2026-03-27',
          returnReason: 'x',
        })
      )
    ).includes('only a submitted invoice can be returned'),
    'a return needs a posted sale, so the two never share a batch'
  );
  itIs(null);
  await b.fyo.close();
  t.end();
});

/** Through the real gate: asked for, decided and posted. */
function gate(b: Books) {
  const withGate = async <T>(fn: () => Promise<T>) => {
    const was = process.env.PACIOLI_APPROVER_TOKEN;
    gated = true;
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    try {
      return await fn();
    } finally {
      gated = false;
      if (was === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
      else process.env.PACIOLI_APPROVER_TOKEN = was;
    }
  };
  const decision = (verb: 'approve' | 'reject') =>
    ({
      decision: verb,
      approverId: 'Owner',
      approverKind: 'human',
      reason: 'read',
    } as Any);
  return {
    withGate,
    ask: async (name: string, action: 'submit' | 'cancel' = 'submit') => {
      const r = (await requestApproval(b.fyo, {
        schemaName: 'SalesInvoice',
        name,
        action,
        agentId: 'p',
        reason: 'test',
      } as Any)) as Any;
      return (r.record ?? r).id as string;
    },
    askBatch: async (names: string[]) =>
      (
        await requestBatchApproval(b.fyo, {
          documents: names.map((name) => ({
            schemaName: 'SalesInvoice',
            name,
          })) as Any,
          agentId: 'p',
          reason: 'test',
          key: `points-batch-${++seq}`,
          draftedBy: 'Dee',
        })
      ).batch.id,
    decide: (id: string, verb: 'approve' | 'reject' = 'approve') =>
      withGate(() => decideApproval(b.fyo, id, decision(verb), TOKEN)),
    decideBatch: (id: string) =>
      withGate(() => decideBatch(b.fyo, id, decision('approve'), TOKEN)),
    post: (name: string) =>
      withGate(() =>
        b.write('submit_document', { schemaName: 'SalesInvoice', name })
      ),
    postBatch: (id: string) =>
      withGate(() => postUiBatch(b.fyo, id, 'Dee')) as Promise<Any>,
    /** [money, points, value], as stored; and whether it has posted. */
    figures: async (name: string) => {
      const doc = (await b.fyo.doc.getDoc('SalesInvoice', name, {
        skipDocumentCache: true,
      })) as Any;
      return {
        posted: !!doc.submitted,
        of: [
          doc.grandTotal.float,
          Number(doc.loyaltyPoints),
          Number(doc.postedLoyaltyValue),
        ],
      };
    },
  };
}
const signed = (snapshot: Any) => {
  const of = documentContentOf(snapshot) as Any;
  return [
    Number(of.grandTotal),
    Number(of.loyaltyPoints),
    Number(of.returnedPointsValue),
  ];
};

test('issue 201: two returns of one sale, approved together or one by one', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const pair = async (points: number, items = two(b)) => {
    const sale = await b.sell(await b.customer(300), points, items);
    return [await b.draft(sale, [1]), await b.draft(sale, [1])].map(
      (r) => r.name as string
    );
  };
  const together = async (points: number, lines?: Any[]) => {
    const names = await pair(points, lines);
    const batch = await g.askBatch(names);
    const items = await getBatchItems(b.fyo, batch);
    await g.decideBatch(batch);
    const { result } = await g.postBatch(batch);
    const now = [];
    for (const i of items)
      now.push({
        name: i.name,
        signed: signed(i.snapshot),
        ...(await g.figures(i.name)),
      });
    return { stopped: result.stoppedAt, now };
  };

  // No tax, so no odd cent of it either.
  const even = await together(10, [b.line(2)]);
  t.equal(even.stopped ?? null, null, 'one batch, 5 points each: both post');
  for (const { name, posted, of, signed: was } of even.now)
    t.deepEqual([posted, of], [true, was], `${name} posts what was signed`);

  // 1 point over two items: each draft alone would give it back.
  const odd = await together(1);
  const [first, second] = odd.now;
  t.deepEqual(
    [first.posted, first.of],
    [true, first.signed],
    'one point between them: the first posts what was signed'
  );
  t.deepEqual(
    [odd.stopped?.name, odd.stopped?.code, second.posted],
    [second.name, 'APPROVAL_STALE', false],
    'and the batch stops at the second, which gives none now'
  );
  const again = await g.ask(second.name);
  await g.decide(again);
  await g.post(second.name);
  t.deepEqual(
    await g.figures(second.name),
    {
      posted: true,
      of: signed((await getApproval(b.fyo, again))!.snapshot),
    },
    'asked for again, it posts with what is left'
  );
  t.equal((await g.figures(second.name)).of[1], 0, 'no point');

  const [one, other] = await pair(1);
  const ids = [await g.ask(one), await g.ask(other)];
  await g.decide(ids[0]);
  await g.post(one);
  t.deepEqual(
    (await g.figures(one)).of,
    signed((await getApproval(b.fyo, ids[0]))!.snapshot),
    'one by one: the first posts what was signed'
  );
  t.ok(
    (await why(() => g.decide(ids[1]))).length,
    'the second changed with it: it can’t be approved as it was asked'
  );
  t.ok((await why(() => g.post(other))).length, 'and doesn’t post');
  t.notOk((await g.figures(other)).posted, 'nothing posted');

  // Both approved before either posts.
  const [left, right] = await pair(1);
  for (const n of [left, right]) await g.decide(await g.ask(n));
  await g.post(left);
  t.ok(
    (await why(() => g.post(right))).length,
    'approved before the first posted: refused at its posting'
  );
  t.notOk((await g.figures(right)).posted, 'nothing posted');
  await b.fyo.close();
  t.end();
});

test('issue 201: the customer has left the program, or moved to another', async (t) => {
  itIs('2026-04-10');
  const b = await books('United States');
  const g = gate(b);
  await b.club('Gold', { pointValue: 2, expenseAccount: b.accounts.other });
  for (const now of [null, 'Gold']) {
    const said = now ?? 'no program';
    const party = await b.customer(30);
    const sale = await b.sell(party, 10);
    const uses = async () => [
      (await b.program()).used,
      (await b.program('Gold')).used ?? 0,
    ];
    const [club, gold] = await uses();
    await ((await b.fyo.doc.getDoc('Party', party)) as Any).setAndSync({
      loyaltyProgram: now,
    });
    const part = await b.draft(sale, [1]);
    await part.submit();
    const [row] = (await b.fyo.db.getAllRaw('SalesInvoice', {
      fields: ['loyaltyProgram'],
      filters: { name: sale.name },
    })) as Any[];
    t.equal(
      row.loyaltyProgram,
      'Club',
      `${said}: the posted sale keeps its own`
    );
    const ret = await b.draft(sale, [1]);
    t.equal(ret.loyaltyProgram, 'Club', `${said}: and so does its return`);
    const id = await g.ask(ret.name);
    const { pointsBack } = await withPointsBack(
      b.fyo,
      (await getApproval(b.fyo, id)) as Any
    );
    t.deepEqual(
      [pointsBack?.program, pointsBack?.points, pointsBack?.today],
      [
        'Club',
        5,
        now
          ? { program: 'Gold', use: 'ok', worth: '10.00' }
          : { program: null, use: 'none', worth: null },
      ],
      `${said}: its approval says so`
    );
    await g.decide(id);
    await g.post(ret.name);
    t.deepEqual(
      await g.figures(ret.name),
      { posted: true, of: [-105, 5, 5] },
      `${said}: it posts`
    );
    t.deepEqual(
      [...(await b.ledger([sale.name, part.name, ret.name]))].filter(
        ([, net]) => net
      ),
      [],
      `${said}: on the sale’s accounts`
    );
    t.deepEqual(await uses(), [club - 1, gold], `${said}: a use less of Club`);
  }
  itIs(null);
  await b.fyo.close();
  t.end();
});

test('issue 201: cancelling a sale after the customer left, or moved', async (t) => {
  const b = await books('United States');
  await b.club('Gold', { pointValue: 2, expenseAccount: b.accounts.other });
  // `old`: an earlier version saved the customer's later program over it.
  for (const now of ['Gold', null])
    for (const kind of ['used', 'earned'])
      for (const old of [false, true]) {
        const said = `${kind}, now in ${now ?? 'none'}${
          old ? ', old file' : ''
        }`;
        const party = await b.customer(30);
        const sale =
          kind === 'used'
            ? await b.sell(party, 10)
            : await b.draftSale(party, 0, [b.line(1)], {
                redeemLoyaltyPoints: false,
              });
        if (kind === 'earned') await sale.submit();
        await ((await b.fyo.doc.getDoc('Party', party)) as Any).setAndSync({
          loyaltyProgram: now,
        });
        if (old) {
          await b.fyo.db.update('SalesInvoice', {
            name: sale.name,
            loyaltyProgram: now,
            postedLoyaltyValue: null,
          });
          await restorePostedPrograms(b.fyo, () => undefined);
          await postedLoyaltyValueOnOpen(b.fyo, ':memory:');
        }
        b.fyo.doc.removeFromCache('SalesInvoice', sale.name);
        const posted = (await b.fyo.doc.getDoc(
          'SalesInvoice',
          sale.name
        )) as Any;
        t.equal(posted.loyaltyProgram, 'Club', `${said}: the sale’s program`);
        if (kind === 'used')
          t.equal(
            Number(posted.postedLoyaltyValue),
            10,
            `${said}: what its points were worth`
          );
        // A use of the other program, which a wrong count would take.
        await (await b.program('Gold')).setAndSync({ used: 3 });
        const { used } = await b.program();
        t.equal(await why(() => posted.cancel()), '', `${said}: it cancels`);
        t.deepEqual(
          [(await b.program()).used, (await b.program('Gold')).used],
          [used - (kind === 'used' ? 1 : 0), 3],
          `${said}: the use comes off the sale’s program`
        );
        const points = (await b.fyo.db.getAllRaw('LoyaltyPointEntry', {
          fields: ['loyaltyProgram', 'loyaltyPoints'],
          filters: { invoice: sale.name },
        })) as Any[];
        t.deepEqual(
          [
            [...new Set(points.map((p) => p.loyaltyProgram))],
            points.reduce((sum, p) => sum + Number(p.loyaltyPoints), 0),
            [...(await b.ledger([sale.name]))].filter(([, net]) => net),
          ],
          [['Club'], 0, []],
          `${said}: points and accounts reversed, all the sale’s`
        );
      }
  await b.fyo.close();
  t.end();
});

test('issue 201: a cancel asked for before its sale got its program back', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  await b.club('Gold', { pointValue: 2 });
  // Saved by an earlier version with the program the customer moved to.
  const overwritten = async () => {
    const party = await b.customer(30);
    const { name } = await b.sell(party, 10);
    await ((await b.fyo.doc.getDoc('Party', party)) as Any).setAndSync({
      loyaltyProgram: 'Gold',
    });
    await b.fyo.db.update('SalesInvoice', { name, loyaltyProgram: 'Gold' });
    b.fyo.doc.removeFromCache('SalesInvoice', name);
    return name as string;
  };
  const cancel = (name: string) =>
    g.withGate(() =>
      b.write('cancel_document', { schemaName: 'SalesInvoice', name })
    );
  const cancelled = async (name: string) =>
    !!(
      (await b.fyo.doc.getDoc('SalesInvoice', name, {
        skipDocumentCache: true,
      })) as Any
    ).cancelled;

  const [waiting, approved] = [await overwritten(), await overwritten()];
  const asked = await g.ask(waiting, 'cancel');
  const given = await g.ask(approved, 'cancel');
  await g.decide(given);
  t.equal(
    (await restorePostedPrograms(b.fyo, () => undefined)).length,
    2,
    'the update opens the company'
  );

  const words = await why(() => g.decide(asked));
  t.ok(/changed/.test(words), `waiting: it can’t be approved: ${words}`);
  const refused = await why(() => cancel(approved));
  t.ok(/changed|approv/i.test(refused), `approved: not cancelled: ${refused}`);
  t.deepEqual(
    [await cancelled(waiting), await cancelled(approved)],
    [false, false],
    'nothing was cancelled on the old requests'
  );
  for (const name of [waiting, approved]) {
    const { used } = await b.program();
    await g.decide(await g.ask(name, 'cancel'));
    await cancel(name);
    t.ok(await cancelled(name), `${name}: asked again, it is cancelled`);
    t.equal((await b.program()).used, used - 1, `${name}: a use less of Club`);
  }
  await b.fyo.close();
  t.end();
});

test('issue 201: opening a company an earlier version overwrote', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-program-'));
  const dbPath = path.join(dir, 'old.books.db');
  const b = await books('United States', dbPath);
  const { name } = await b.sell(await b.customer(30), 10);
  await b.fyo.db.update('SalesInvoice', { name, loyaltyProgram: null });
  await b.fyo.close();

  const folder = path.join(dir, 'backups');
  const backups = () =>
    fs.existsSync(folder)
      ? fs
          .readdirSync(folder)
          .filter((f) => f.includes('_before-loyalty-program-repair_'))
      : [];
  const program = async () =>
    (
      (await getFyo().db.getAllRaw('SalesInvoice', {
        fields: ['loyaltyProgram'],
        filters: { name },
      })) as Any[]
    )[0].loyaltyProgram;

  // No backup, no write: the folder's place is taken by a file.
  if (fs.existsSync(folder)) fs.renameSync(folder, `${folder}-earlier`);
  fs.writeFileSync(folder, '');
  await initCore({ dbPath });
  t.equal(await program(), null, 'a backup that fails: opened, not repaired');
  await closeCore();
  fs.renameSync(folder, `${folder}-file`);

  await initCore({ dbPath });
  t.equal(await program(), 'Club', 'the next open gives it back');
  await closeCore();
  t.equal(backups().length, 1, 'after a backup');
  fs.copyFileSync(path.join(folder, backups()[0]), path.join(dir, 'b.db'));
  const copy = getTestFyo();
  await copy.db.connectToDatabase(path.join(dir, 'b.db'));
  const [kept] = (await copy.db.getAllRaw('SalesInvoice', {
    fields: ['loyaltyProgram'],
    filters: { name },
  })) as Any[];
  t.equal(kept.loyaltyProgram, null, 'of the file as it was');
  await copy.close();

  // All but SingleValue: each open counts itself there (Misc.openCount).
  const rows = () => {
    const db = new Database(dbPath, { readonly: true });
    const tables = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name <> 'SingleValue'"
      )
      .all() as { name: string }[];
    const all = tables.map(({ name: table }) => [
      table,
      db.prepare(`select * from "${table}"`).all(),
    ]);
    db.close();
    return JSON.stringify(all);
  };
  const before = rows();
  await initCore({ dbPath });
  await closeCore();
  t.ok(before.includes(name), 'the sale is among what is compared');
  t.equal(rows() === before, true, 'the next open writes nothing');
  t.equal(backups().length, 1, 'and makes no backup');
  t.end();
});

test('issue 201: many returns of one sale don’t slow each other down', async (t) => {
  const b = await books('United States');
  const sale = await b.sell(await b.customer(900), 7, [
    b.line(8, { ...taxed, itemDiscountPercent: 5 }),
  ]);
  const { computeTaxBase } = Invoice.prototype;
  let worked = 0;
  Invoice.prototype.computeTaxBase = function (this: Invoice, ...a) {
    worked++;
    return computeTaxBase.apply(this, a);
  };
  const counts: number[] = [];
  try {
    for (let n = 1; n <= 7; n++) {
      worked = 0;
      // The last as after a restart: nothing kept.
      if (n === 7) clearPostedReadingCaches();
      await (await b.draft(sale, [1])).submit();
      counts.push(worked);
    }
  } finally {
    Invoice.prototype.computeTaxBase = computeTaxBase;
  }
  // Each return adds a few, not a multiple of all those before it.
  t.ok(
    counts[5] < counts[1] * 3 && counts[6] < counts[1] * 4,
    `tax bases worked out, by return: ${counts.join(', ')}`
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: never more points than the sale took', async (t) => {
  const b = await books('United States');
  const sale = await b.sell(await b.customer(300), 10);
  const first = await b.draft(sale, [1]);
  await first.submit();
  const second = await b.draft(sale, [1]);
  // Whatever the share comes to, the posting has its own check.
  const { returnedPointsOf } = returnedPoints;
  Object.assign(returnedPoints, {
    returnedPointsOf: async (ret: Any) => {
      const share = await returnedPointsOf(ret);
      return share && { ...share, points: 6 };
    },
  });
  try {
    t.ok(
      (await why(() => second.submit())).includes(
        'gives back 6 points, but only 5 of the 10'
      ),
      'refused, with what is left'
    );
  } finally {
    Object.assign(returnedPoints, { returnedPointsOf });
  }
  await b.fyo.close();
  t.end();
});

test('issue 201: which posted sales get their program back', async (t) => {
  const b = await books('United States');
  await b.club('Gold', { pointValue: 2 });
  const stored = async (name: string) =>
    (
      (await b.fyo.db.getAllRaw('SalesInvoice', {
        fields: ['loyaltyProgram'],
        filters: { name },
      })) as Any[]
    )[0].loyaltyProgram;
  const over = async (name: string) =>
    await b.fyo.db.update('SalesInvoice', { name, loyaltyProgram: 'Gold' });
  const earned = async () => {
    const sale = await b.draftSale(await b.customer(30), 0, [b.line(1)], {
      redeemLoyaltyPoints: false,
    });
    await sale.submit();
    return sale;
  };

  const plain = await earned();
  const ret = await b.draft(await earned());
  await ret.submit();
  const mixed = await earned();
  const [entry] = (await b.fyo.db.getAllRaw('LoyaltyPointEntry', {
    fields: ['*'],
    filters: { invoice: mixed.name },
  })) as Any[];
  await b.fyo.doc
    .getNewDoc('LoyaltyPointEntry', {
      loyaltyProgram: 'Gold',
      customer: entry.customer,
      invoice: mixed.name,
      postingDate: new Date('2026-03-10'),
      expiryDate: new Date('2026-04-10'),
      loyaltyPoints: 1,
    } as Any)
    .sync();
  for (const { name } of [plain, ret]) await over(name);
  // None, so that either of the two would be a change.
  await b.fyo.db.update('SalesInvoice', {
    name: mixed.name,
    loyaltyProgram: null,
  });
  t.deepEqual(
    await restorePostedPrograms(b.fyo, () => undefined),
    [{ name: plain.name, was: 'Gold', program: 'Club' }],
    'only a sale whose entries name one program, another than its own'
  );
  t.deepEqual(
    [
      await stored(plain.name),
      await stored(ret.name),
      await stored(mixed.name),
    ],
    ['Club', 'Gold', null],
    'a return, and a sale with entries in two, stay as they are'
  );
  t.deepEqual(
    await restorePostedPrograms(b.fyo, () => undefined),
    [],
    'and once only'
  );
  await b.fyo.close();
  t.end();
});

test('issue 201: points used, or taken back, while an approval waits', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(10);
  const ret = await b.draft(await b.sell(party, 10));
  await ret.submit();
  const cancel = await g.ask(ret.name, 'cancel');
  const used = await b.sell(party, 10, [b.line(1)], { date: '2026-03-25' });
  t.ok(
    (await why(() => g.decide(cancel))).includes(`were used on ${used.name}`),
    'the cancel can’t be approved, and it names the sale'
  );
  t.notOk(
    ((await b.fyo.doc.getDoc('SalesInvoice', ret.name)) as Any).cancelled,
    'nothing was cancelled'
  );
  await g.decide(cancel, 'reject');
  t.equal(
    (await getApproval(b.fyo, cancel))!.status,
    'rejected',
    'it can be rejected'
  );

  await used.cancel();
  const waiting = await b.draftSale(party, 10, [b.line(1)], {
    date: '2026-03-26',
  });
  const asked = await g.ask(waiting.name);
  await ret.cancel();
  const words = await why(() => g.decide(asked));
  t.ok(
    /points/i.test(words),
    `a waiting sale that counted on them is refused: ${words}`
  );
  t.ok((await why(() => g.post(waiting.name))).length, 'and doesn’t post');
  t.notOk((await g.figures(waiting.name)).posted, 'nothing posted');
  await b.fyo.close();
  t.end();
});

test('issue 200: Vietnam, no e-invoice for a points sale or its return', async (t) => {
  const b = await books('Vietnam');
  await b.fyo.singles.AccountingSettings!.setAndSync({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceTemplate: '1',
    einvoiceSeries: '1C26TAD',
    einvoiceFrom: '2026-01-01',
  } as Any);
  const party = await b.customer(300);
  await sweep(b.fyo);
  const sale = await b.sell(party, 10);
  t.equal(sale.einvoiceSnapshot ?? null, null, 'its approval signs none');
  const ret = await b.draft(sale, [1]);
  t.equal(await why(() => ret.submit()), '', 'the return itself posts');
  t.deepEqual(await sweep(b.fyo), [], 'neither is queued');
  const adjusting = await adjustingEInvoiceOf(b.fyo, ret);
  t.equal(
    !adjusting.issues && adjusting.reason,
    'paid-in-points',
    'the return would adjust none'
  );
  for (const name of [sale.name, ret.name]) {
    const got = (
      (await invokeAgentTool(b.fyo, 'get_einvoice_status', {
        invoice: name,
      })) as Any
    ).result;
    const entry = got.invoice?.state ? got.invoice : got;
    t.deepEqual(
      [entry.state, entry.reason, /accountant/.test(entry.reasonText)],
      ['not-issued', 'paid-in-points', true],
      `${name}: and it says why`
    );
  }
  const plain = await b.sell(party, 0, undefined, {
    redeemLoyaltyPoints: false,
  });
  t.deepEqual(await sweep(b.fyo), [plain.name], 'a sale without points is');
  await b.fyo.close();
  t.end();
});

test('issue 201: whether the customer can use the points now', async (t) => {
  itIs('2026-04-10');
  const b = await books('United States');
  const party = await b.customer(30);
  const sale = await b.sell(party, 10);
  const half = await b.draft(sale, [1]);
  const today = async (ret: Any) => (await pointsBackOf(b.fyo, ret))?.today;
  const set = async (program: string, values: Any) =>
    await (await b.program(program)).setAndSync(values);
  const customer = async (program: string | null) => {
    const doc = (await b.fyo.doc.getDoc('Party', party)) as Any;
    await doc.setAndSync({ loyaltyProgram: program });
  };
  const ok = { program: 'Club', use: 'ok', worth: null };
  t.deepEqual(await today(half), ok, 'they can');

  await set('Club', { conversionFactor: 5 });
  t.deepEqual(
    await today(half),
    { ...ok, worth: '25.00' },
    'a point is worth more now: both figures'
  );
  await set('Club', { conversionFactor: 1 });
  await b.club('Gold', { pointValue: 2 });
  await customer('Gold');
  t.deepEqual(
    await today(half),
    { program: 'Gold', use: 'ok', worth: '10.00' },
    'moved to another program: what they are worth there'
  );
  await customer(null);
  t.equal((await today(half))?.use, 'none', 'in no program');
  await customer('Club');

  // Their last day is 18 April.
  for (const [day, use] of [
    ['2026-04-17', 'ok'],
    ['2026-04-18', 'ok'],
    ['2026-04-19', 'expired'],
  ] as const) {
    itIs(day);
    t.equal((await today(half))?.use, use, `on ${day}: ${use}`);
  }
  for (const now of ['Gold', null]) {
    await customer(now);
    t.deepEqual(
      await today(half),
      { program: now, use: 'expired', worth: null },
      `expired, and in ${now ?? 'no program'}: only that they expired`
    );
  }
  await customer('Club');
  itIs('2026-04-10');

  await set('Club', { toDate: new Date('2026-04-01') });
  t.equal((await today(half))?.use, 'ended', 'the program has ended');
  await set('Club', { toDate: new Date('2099-12-31') });
  await set('Club', { isEnabled: false });
  t.equal((await today(half))?.use, 'off', 'switched off by hand');
  await set('Club', { isEnabled: true });

  await set('Club', { maximumUse: 1 });
  t.equal((await today(half))?.use, 'usedUp', 'used up');
  const whole = await b.draft(sale);
  t.equal(
    (await today(whole))?.use,
    'ok',
    'but not once the whole sale is back'
  );
  await whole.submit();
  t.equal((await today(whole))?.use, 'ok', 'and so it is once posted');
  itIs(null);
  await b.fyo.close();
  t.end();
});

for (const country of ['United States', 'Vietnam'])
  test(`issue 201: the printed credit note, ${country}`, async (t) => {
    const b = await books(country);
    const { k } = b;
    const party = await b.customer(30 * k);
    const print = async (name: string) => {
      const m = (await printModel(
        b.fyo,
        'SalesInvoice',
        name,
        'name',
        'en'
      )) as Any;
      const { texts } = await getPdfEngine().render(m, { fontDirs: [] });
      return { m, texts: texts.join(' ') };
    };
    /** A note prints net and tax with a minus, what came off them without. */
    const ties = (m: Any) =>
      Math.round(
        (Number(m.totals.netTotal) +
          m.taxes.reduce((n: number, x: Any) => n + Number(x.amount), 0) +
          Number(m.totals.discount ?? 0) +
          Number(m.totals.loyalty?.amount ?? 0)) *
          100
      ) / 100;

    const half = await b.draft(await b.sell(party, 10), [1]);
    await half.submit();
    const one = await print(half.name);
    t.deepEqual(
      [one.m.totals.loyalty?.points, one.m.totals.loyalty?.back],
      ['5', true],
      'the points row'
    );
    t.equal(
      ties(one.m),
      Number(one.m.totals.grandTotal),
      'net, tax and points add up to the total'
    );
    t.ok(one.texts.includes('Loyalty points given back (5'), 'in words');

    const third = await b.draft(
      await b.sell(party, 1, [b.line(3, { tax: 'T10' })]),
      [1]
    );
    const none = await print(third.name);
    t.equal(none.m.totals.loyalty?.points, '0', 'no whole point');
    t.equal(ties(none.m), Number(none.m.totals.grandTotal), 'it adds up too');
    t.ok(
      none.texts.includes('Paid with loyalty points') &&
        none.texts.includes('No points are given back'),
      'and it says why'
    );
    t.notOk(one.texts.includes('No points are given back'), 'only then');
    await b.fyo.close();
    t.end();
  });

test('issue 201: Vietnam, the VAT list has the goods’ full net', async (t) => {
  const b = await books('Vietnam');
  const party = await b.customer(30000);
  const net = async (name: string) => {
    const { result } = (await invokeAgentTool(b.fyo, 'get_vat_invoice_list', {
      kind: 'sales',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })) as Any;
    const row = result.rows.find((r: Any) => r.invoice === name);
    return [Number(row?.net), Number(row?.vat)];
  };
  // Also where one account takes both the points and the discounts.
  for (const same of [false, true]) {
    if (same)
      await b.fyo.singles.AccountingSettings!.setAndSync({
        discountAccount: b.accounts.expense,
      } as Any);
    const sale = await b.sell(party, 10, undefined, {
      discountAfterTax: true,
      discountPercent: same ? 10 : 0,
    });
    const ret = await b.draft(sale);
    await ret.submit();
    const [net1, vat1] = await net(sale.name);
    t.ok(net1 > 0 && vat1 > 0, `the sale: ${net1}, ${vat1}`);
    t.deepEqual(await net(ret.name), [-net1, -vat1], 'its return: the same');
  }
  await b.fyo.close();
  t.end();
});

for (const [country, report] of [
  ['United States', 'get_sales_tax_liability'],
  ['India', 'get_gst_register'],
] as const)
  test(`issue 201: ${country}, the tax report follows the return`, async (t) => {
    const b = await books(country);
    const party = await b.customer(10);
    const sale = await b.sell(party, 10);
    const ret = await b.draft(sale);
    await ret.submit();
    const read = async (fromDate: string, toDate: string) =>
      (
        (await invokeAgentTool(b.fyo, report, {
          fromDate,
          toDate,
          ...(country === 'India' ? { kind: 'sales' } : {}),
        })) as Any
      ).result;
    /** What the sale's day and the return's day each report. */
    const figures = async (day: string) => {
      const out = await read(day, day);
      const sum = (rows: Any[], field: string) =>
        Math.round(rows.reduce((n, x) => n + Number(x[field] ?? 0), 0) * 100) /
        100;
      if (country === 'India')
        return [
          'taxableValue',
          'igst',
          'cgst',
          'sgst',
          'cess',
          'afterTaxAdjustment',
        ].map((f) => sum(out.rows, f));
      t.ok(out.ties, `${day}: the report ties to the ledger`);
      return [
        sum(out.accounts, 'invoiceTax'),
        sum(out.jurisdictions, 'taxable'),
        sum(out.jurisdictions, 'tax'),
      ];
    };
    const sold = await figures('2026-03-10');
    const back = await figures('2026-03-20');
    t.ok(
      sold.some((n) => n > 0),
      `the sale reports ${JSON.stringify(sold)}`
    );
    t.deepEqual(
      back,
      sold.map((n) => (n ? -n : 0)),
      'and its whole return exactly the opposite'
    );
    await b.fyo.close();
    t.end();
  });

test('issue 201: the customer’s points, and a cancel’s answer', async (t) => {
  const b = await books('United States');
  const party = await b.customer(30);
  const sale = await b.sell(party, 10);
  const ret = await b.draft(sale);
  await ret.submit();
  t.equal((await b.program()).used, 0, 'a whole return takes the use off');
  const entries = async () =>
    (
      (await invokeAgentTool(b.fyo, 'get_customer_loyalty', { party })) as Any
    ).result.entries
      .filter((e: Any) => e.invoice === ret.name)
      .map((e: Any) => [e.points, e.returnOf, e.redeemedValue]);
  t.deepEqual(
    await entries(),
    [[10, sale.name, '-10.00']],
    'given back, for which sale, and what they were worth'
  );
  const out = await b.write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: ret.name,
  });
  t.ok(
    /taken from the customer\. Its sale counts as a use again/.test(
      out.loyaltyProgram.message
    ),
    out.loyaltyProgram.message
  );
  t.equal((await b.program()).used, 1, 'and it does');
  t.deepEqual(
    await entries(),
    [
      [10, sale.name, '-10.00'],
      [-10, sale.name, '10.00'],
    ],
    'the page has both'
  );
  await b.fyo.close();
  t.end();
});
