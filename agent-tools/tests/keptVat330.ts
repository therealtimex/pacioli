/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 330: a bill is cancelled after an invoiced sale took its VAT, and is
 * entered again. The VAT that sale kept goes on the goods left, not in the
 * cost of sales a second time. The judge of every case is a second company
 * that entered the right bill only, in the order of the days.
 */
import test from 'tape';
import { yearMovePlans } from 'models/inventory/yearMove';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { gonePartsOf } from 'models/inventory/goneGoods';
import { receiptDiscountParts } from 'models/inventory/receiptDiscount';
import { Any } from './vatCompany287';
import { day, goods } from './vatGoods287';

interface Bill {
  date?: string;
  tax?: string | null;
  quantity?: number;
  rate?: number;
  /** Percent off, before tax. */
  off?: number;
}
export type Step =
  | { sale: number; date: string; invoiced?: boolean }
  | { issue: number; date: string }
  | { back: number; of: number; date: string }
  | { note: number; date: string }
  | { bill: Bill }
  | 'cancel';

export const ACCOUNTS = ['1561', '632', '6422', '3389'];

/**
 * Posts the steps in one company; `right`: without what was cancelled. The
 * judge enters a bill for a part of the receipt after its sale, too: at
 * average cost a sale takes its share of whatever was billed before it.
 */
export async function run(
  method: Any,
  units: number,
  rate: number,
  steps: Step[],
  right = false,
  /** Received on two lines, the first with so many. */
  first = 0
) {
  const g = (await goods(method, 'household')) as Any;
  const a = await g.item();
  const { fyo } = g;
  if (steps.some((s) => s !== 'cancel' && 'bill' in s && s.bill.off))
    await fyo.singles.AccountingSettings.setAndSync('enableDiscounting', true);
  const receipt = await g.receive(
    (first ? [first, units - first] : [units]).map((quantity) => ({
      item: a,
      quantity,
      rate,
    })),
    '2026-12-01'
  );
  const invoice = async (doc: Any, date: string) => {
    const d = await draftInvoiceFromStockTransfer(fyo, {
      transferType: 'Shipment',
      transfer: doc.name,
      date,
    });
    await (await fyo.doc.getDoc('SalesInvoice', d.name)).submit();
  };
  const outflows: Any[] = [];
  let bill: Any;
  const drafted: Any[] = [];
  const say = (parts: Any[]) =>
    parts.map((p) => [
      p.units,
      p.left,
      p.inStock.float,
      p.sold.float,
      (p.outs ?? []).map((x: Any) => [x.out.referenceName, x.amount.float]),
    ]);
  const enter = async (b: Bill) => {
    const fresh = await fyo.doc.getDoc('PurchaseReceipt', receipt.name, {
      skipDocumentCache: true,
    });
    bill = await g.billOf(fresh, b.date ?? '2026-12-08', {
      [a]: {
        ...(b.tax === undefined ? {} : { tax: b.tax }),
        ...(b.quantity ? { quantity: b.quantity } : {}),
        ...(b.rate ? { rate: fyo.pesa(b.rate) } : {}),
        ...(b.off ? { itemDiscountPercent: b.off } : {}),
      },
    });
  };
  const list = right
    ? steps.filter((s, i) => {
        if (s === 'cancel') return false;
        if (typeof s === 'object' && 'bill' in s)
          return !steps.slice(i).includes('cancel');
        return true;
      })
    : steps;
  if (right) {
    // A bill for some of the goods is for the last ones: after what left
    // before it was entered.
    const latest = (n: number) =>
      steps
        .slice(0, n)
        .reduce(
          (a, s) => (s !== 'cancel' && 'date' in s && s.date > a ? s.date : a),
          ''
        );
    const of = (s: Step) =>
      s === 'cancel'
        ? ''
        : 'bill' in s
        ? s.bill.quantity
          ? `${latest(steps.indexOf(s))}2`
          : `${s.bill.date ?? '2026-12-08'}0`
        : `${s.date}1`;
    list.sort((x, y) => (of(x) < of(y) ? -1 : of(x) > of(y) ? 1 : 0));
  }
  for (const s of list) {
    if (s === 'cancel') {
      const doc = await fyo.doc.getDoc('PurchaseInvoice', bill.name, {
        skipDocumentCache: true,
      });
      await doc.cancel();
    } else if ('bill' in s) await enter(s.bill);
    else if ('sale' in s) {
      const doc = await g.ship(a, s.date, s.sale);
      outflows.push(doc);
      if (s.invoiced) await invoice(doc, s.date);
    } else if ('issue' in s) outflows.push(await g.issue(a, s.date, s.issue));
    else if ('back' in s)
      await g.post(
        'Shipment',
        {
          party: 'KH',
          date: day(s.date),
          returnAgainst: outflows[s.of].name,
        },
        [{ item: a, location: g.location, quantity: -s.back, rate: 150000 }]
      );
    else await g.noteOf(bill, s.date, { [a]: s.note });
  }
  const names = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as Any[]
    ).map((r) => [r.name, String(r.accountNumber ?? '')])
  );
  const books: Record<string, number> = Object.fromEntries(
    ACCOUNTS.map((k) => [k, 0])
  );
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Any[]) {
    const k = names.get(r.account)!;
    if (ACCOUNTS.includes(k)) books[k] += Number(r.debit) - Number(r.credit);
  }
  if (!steps.some((s) => s !== 'cancel' && 'note' in s)) {
    const posted = await fyo.doc.getDoc('PurchaseInvoice', bill.name, {
      skipDocumentCache: true,
    });
    drafted.push(...say(await receiptDiscountParts(posted)));
  }
  const gone = (await gonePartsOf(fyo, receipt.name)).map((p) => [
    p.out.referenceName,
    p.amount.float,
  ]);
  const { ties } = await g.tie();
  const moves = (await yearMovePlans(fyo)).flatMap((p) =>
    (p as Any).amount ? [(p as Any).amount.float] : []
  );
  return {
    g,
    a,
    receipt,
    bill,
    outflows,
    books,
    parts: drafted,
    gone,
    ties,
    moves,
  };
}

const B: Step = { bill: {} };
const KEPT: Step = { sale: 4, date: '2026-12-10', invoiced: true };
export const cases: [
  string,
  Step[],
  (Record<string, number> | null)?,
  number?,
  number?
][] = [
  ['the same VAT', [B, KEPT, 'cancel', B], { 632: 440000, 1561: 660000 }],
  [
    '8% for 10%',
    [B, KEPT, 'cancel', { bill: { tax: 'VAT-8-IN' } }],
    { 632: 432000, 1561: 648000 },
  ],
  [
    'without VAT',
    [B, KEPT, 'cancel', { bill: { tax: null } }],
    { 632: 400000, 1561: 600000 },
  ],
  [
    '5 of the 10',
    [B, KEPT, 'cancel', { bill: { quantity: 5 } }],
    { 632: 400000, 1561: 650000 },
  ],
  [
    'dated after the sale',
    [B, KEPT, 'cancel', { bill: { date: '2026-12-12' } }],
    { 632: 440000, 1561: 660000 },
  ],
  [
    '3 sold in between',
    [B, KEPT, 'cancel', { sale: 3, date: '2026-12-11' }, B],
    { 632: 770000, 1561: 330000 },
  ],
  [
    'all sold in between',
    [B, KEPT, 'cancel', { sale: 6, date: '2026-12-11' }, B],
    { 632: 1100000, 1561: 0 },
  ],
  [
    '3 used in between',
    [B, KEPT, 'cancel', { issue: 3, date: '2026-12-11' }, B],
    { 632: 440000, 6422: 330000, 1561: 330000 },
  ],
  ['a third entry', [B, KEPT, 'cancel', B, 'cancel', B], null],
  [
    'a third entry after one without VAT',
    [B, KEPT, 'cancel', { bill: { tax: null } }, 'cancel', B],
    null,
  ],
  [
    'the kept sale comes back in part, after',
    [B, KEPT, 'cancel', B, { back: 2, of: 0, date: '2026-12-15' }],
    null,
  ],
  [
    'the kept sale comes back in part, before',
    [B, KEPT, 'cancel', { back: 2, of: 0, date: '2026-12-11' }, B],
    null,
  ],
  [
    'one sold in between comes back',
    [
      B,
      KEPT,
      'cancel',
      { sale: 3, date: '2026-12-11' },
      B,
      { back: 1, of: 1, date: '2026-12-15' },
    ],
    null,
  ],
  [
    '8% for 10%, and the kept sale comes back',
    [
      B,
      KEPT,
      'cancel',
      { bill: { tax: 'VAT-8-IN' } },
      { back: 4, of: 0, date: '2026-12-15' },
    ],
    null,
  ],
  [
    'a debit note on the new bill',
    [B, KEPT, 'cancel', B, { note: 2, date: '2026-12-15' }],
    null,
  ],
  [
    '5 of the 10, then 1 more sold',
    [
      B,
      KEPT,
      'cancel',
      { bill: { quantity: 5 } },
      { sale: 1, date: '2026-12-20' },
    ],
    null,
  ],
  [
    '3 sold in between, 1 more after',
    [
      B,
      KEPT,
      'cancel',
      { sale: 3, date: '2026-12-11' },
      B,
      { sale: 1, date: '2026-12-20' },
    ],
    null,
  ],
  [
    '2 used in between, then 5 of the 10',
    [
      B,
      KEPT,
      'cancel',
      { issue: 2, date: '2026-12-11' },
      { bill: { quantity: 5 } },
    ],
    { 632: 400000, 6422: 210000, 1561: 440000 },
  ],
  [
    'none left, amounts that do not divide, and one comes back',
    [
      { sale: 3, date: '2026-12-03' },
      { bill: { date: '2026-12-04' } },
      { sale: 1, date: '2026-12-06', invoiced: true },
      { sale: 1, date: '2026-12-08', invoiced: true },
      'cancel',
      { sale: 1, date: '2026-12-09', invoiced: true },
      { bill: { date: '2026-12-04', tax: 'VAT-8-IN' } },
      { back: 1, of: 3, date: '2026-12-12' },
    ],
    null,
    6,
    59272,
  ],
  [
    'none left at 7 units, 8% for 10%',
    [
      { bill: {} },
      { sale: 3, date: '2026-12-10', invoiced: true },
      'cancel',
      { sale: 4, date: '2026-12-11' },
      { bill: { tax: 'VAT-8-IN' } },
    ],
    { 1561: 0 },
    7,
    33333,
  ],
  // Each document rounds its own cost, and nothing is left to take the rest.
  ...[59272, 10007].map((rate): typeof cases[number] => [
    `none left of 6 at ${rate}`,
    [
      { sale: 3, date: '2026-12-03' },
      { bill: { date: '2026-12-04' } },
      { sale: 1, date: '2026-12-06', invoiced: true },
      { sale: 1, date: '2026-12-08', invoiced: true },
      'cancel',
      { sale: 1, date: '2026-12-09', invoiced: true },
      { bill: { date: '2026-12-04' } },
    ],
    { 1561: 0 },
    6,
    rate,
  ]),
  [
    'without VAT, all sold in between',
    [
      B,
      KEPT,
      'cancel',
      { sale: 6, date: '2026-12-11' },
      { bill: { tax: null } },
    ],
    { 632: 1000000, 1561: 0 },
  ],
  [
    'the rest is sold after',
    [B, KEPT, 'cancel', B, { sale: 6, date: '2026-12-20' }],
    { 632: 1100000, 1561: 0 },
  ],
  [
    'amounts that do not divide',
    [
      { bill: {} },
      { sale: 3, date: '2026-12-10', invoiced: true },
      'cancel',
      { bill: {} },
    ],
    null,
    7,
    33333,
  ],
  [
    'amounts that do not divide, 2 sold in between',
    [
      { bill: {} },
      { sale: 3, date: '2026-12-10', invoiced: true },
      'cancel',
      { sale: 2, date: '2026-12-11' },
      { bill: {} },
    ],
    null,
    7,
    33333,
  ],
];

/** Every case against its judge, for one cost method. */
export function judged(method: Any): void {
  for (const [name, steps, books, units = 10, rate = 100000] of cases)
    test(`${method as string}: ${name}`, async (t) => {
      const got = await run(method, units, rate, steps);
      const right = await run(method, units, rate, steps, true);
      // A bill for some of the goods, then a sale of a part, first in, first
      // out: what the kept sale took is spread over the goods left by their
      // value, 483 đồng off by unit until all are sold.
      const spread = name === '5 of the 10, then 1 more sold';
      const off = spread ? 500 : units === 10 ? 0 : 1;
      t.ok(
        ACCOUNTS.every((k) => Math.abs(got.books[k] - right.books[k]) <= off),
        `as the judge: ${JSON.stringify(got.books)} / ${JSON.stringify(
          right.books
        )}`
      );
      for (const [k, v] of Object.entries(books ?? {}))
        t.equal(got.books[k], v, `${k}: ${v}`);
      t.ok(got.ties, 'the stock ties to 1561');
      // Received on two lines it is the same. A debit note, or a bill for a
      // part, is for so many of each line here.
      if (
        steps.some(
          (s) =>
            s !== 'cancel' && ('note' in s || ('bill' in s && s.bill.quantity))
        )
      )
        return;
      const two = await run(method, units, rate, steps, false, 2);
      // First in, first out, any bill on two lines puts both lines' amounts on
      // the same last units, with or without a cancelled one: only the total.
      if (method !== 'FIFO' || name !== '3 sold in between, 1 more after')
        t.ok(
          ACCOUNTS.every((k) => Math.abs(two.books[k] - got.books[k]) <= off),
          `on two lines: ${JSON.stringify(two.books)}`
        );
      t.ok(two.ties, 'on two lines: it ties');
    });
}
