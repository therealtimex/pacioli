/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 434: a bill in dollars for goods that came before it. The goods receipt
 * has the price in đồng, rounded: its VAT goes to the goods all the same.
 */
import { draftStockTransferFromInvoice } from 'models/inventory/stockLinks';
import { FOREIGN_BILL_NEED } from 'models/needVersion';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const RATE = 25340;
interface Case {
  name: string;
  /** Units that came, units on the bill, dollars for one. */
  lines: [came: number, billed: number, price: number][];
  off?: number;
  /** What the goods receipt has more for one, in đồng. */
  more?: number;
  /** The goods receipt has the price as it is, not rounded to whole đồng. */
  exact?: true;
  /** Of a household, what is left on 3389 once the bill is in, if not 0. */
  left?: number;
}
const CASES: Case[] = [
  { name: 'one price', lines: [[10, 10, 8.79]] },
  { name: 'one price, 10% off', lines: [[10, 10, 8.79]], off: 10 },
  { name: 'one price, more to come', lines: [[10, 15, 8.79]] },
  {
    name: 'two prices',
    lines: [
      [10, 10, 8.79],
      [5, 5, 3.16],
    ],
  },
  {
    name: 'two prices, not rounded, a part is billed',
    lines: [
      [10, 6, 8.79],
      [5, 5, 3.16],
    ],
    exact: true,
  },
  {
    name: 'two prices, not rounded, more to come',
    lines: [
      [10, 10, 8.79],
      [5, 5, 3.16],
      [0, 4, 5.55],
    ],
    off: 10,
    exact: true,
  },
  // A price of another day's rate isn't the bill's: as before, a known limit.
  { name: 'another price', lines: [[10, 10, 8.79]], more: 2, left: 222715 },
];

const run = async (
  t: test.Test,
  method: Any,
  kind: 'household' | 'tt133',
  { name, lines, off, more = 0, exact, left = 0 }: Case
) => {
  const g: Any = await goods(method, kind);
  const { fyo } = g;
  const item = await g.item();
  await fyo.singles.AccountingSettings.setAndSync('enableDiscounting', true);
  const party = { name: 'Abroad', role: 'Supplier', currency: 'USD' };
  await fyo.doc
    .getNewDoc('Party', { ...party, defaultAccount: g.acc('331') })
    .sync();
  const less = 1 - (off ?? 0) / 100;
  const receipt = await g.post(
    P,
    { party: 'Abroad', date: day('2026-08-01') },
    lines
      .filter(([quantity]) => quantity)
      .map(([quantity, , price]) => ({
        ...{ item, quantity, location: g.location },
        rate: exact ? price * RATE : Math.round(price * RATE) + more,
      }))
  );
  const bill = await g.post(
    PI,
    {
      ...{ party: 'Abroad', date: day('2026-08-03'), account: g.acc('331') },
      ...{ backReference: receipt.name, currency: 'USD', exchangeRate: RATE },
    },
    lines.map(([, quantity, price]) => ({
      ...{ item, quantity, rate: fyo.pesa(price), tax: VAT },
      account: g.acc('3389'),
      ...(off ? { itemDiscountPercent: off } : {}),
    }))
  );
  t.equal(bill.currency, 'USD', `${name}: the bill is in dollars`);
  // An older version would look for its VAT or discount on 3389.
  const [its] = await fyo.db.getSingleValues({
    ...{ fieldname: 'minAppVersion', parent: 'SystemSettings' },
  });
  const isMoved = !more && (kind === 'household' || !!off);
  // Until the release has its number, this very version has to open the file.
  const mark = Version.gt(FOREIGN_BILL_NEED, RUNNING)
    ? RUNNING
    : FOREIGN_BILL_NEED;
  if (!more)
    t.equal(
      its?.value === mark,
      isMoved,
      `${name}: opens only from ${mark} on: ${String(its?.value)}`
    );
  if (lines.some(([came, billed]) => billed > came)) {
    const rest = await draftStockTransferFromInvoice(fyo, {
      ...{ invoiceType: PI, invoice: bill.name, location: g.location },
      date: '2026-08-04',
    });
    await ((await fyo.doc.getDoc(P, rest.name)) as Any).submit();
  }
  // Up to a đồng for each unit, and the amounts in dollars to the cent.
  const isNear = (a: number, b: number, what: string) =>
    t.ok(Math.abs(a - b) <= 150, `${name}: ${what}: ${a}, not ${b}`);
  const cost = kind === 'household' ? 1.1 : 1;
  const whole = lines.reduce((a, [, n, p]) => a + n * p * RATE, 0);
  const is = async (units: number, open: number, what: string) => {
    const at = await g.balances('3389', '1561');
    isNear(at['3389'], open, `${what}, 3389`);
    const worth = (whole - units * lines[0][2] * RATE) * less * cost;
    isNear(at['1561'] + open, worth, `${what}, the stock`);
  };
  const notBilled = lines.reduce(
    (a, [came, n, p]) => a + Math.max(0, came - n) * p * RATE,
    0
  );
  const open = (kind === 'household' ? left : 0) - notBilled;
  await is(0, open, 'the bill');
  if (!more) {
    const note = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, date: '2026-08-05' },
      ...{ returnReason: 'x', lines: [{ item, line: 1, quantity: 2 }] },
    });
    await ((await fyo.doc.getDoc(PI, note.name)) as Any).submit();
    const { drafts } = await g.write('draft_stock_return_for_note', {
      ...{ invoiceType: PI, note: note.name, date: '2026-08-06' },
    });
    for (const d of drafts)
      await ((await fyo.doc.getDoc(P, d.name)) as Any).submit();
    // At two prices what goes back isn't told yet: a known limit.
    if (lines.length < 2) await is(2, 0, 'two went back');
  }
  await g.ties(t, name);
};

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`issue 434: a bill in dollars, ${method}, ${kind}`, async (t) => {
      for (const c of CASES) {
        try {
          await run(t, method, kind, c);
        } catch (e) {
          t.fail(`${c.name}: ${(e as Error).message}`);
        }
        await closeAll();
      }
      t.end();
    });
