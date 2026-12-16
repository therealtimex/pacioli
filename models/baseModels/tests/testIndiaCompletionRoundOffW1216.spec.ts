/**
 * Task w1216 item 3 (ld1 follow-up 1): an India sale with its discount
 * after tax, 5.00 off each of 3 units at 43.70 and 2 units with none,
 * returned in two notes: the 3 units, then the rest. The sale and its
 * notes net to 0 on every account.
 *
 * The first note rounds its CGST and SGST up (10.66 each, 21.32 where the
 * sale's share is 21.31), so its discount row takes 12.72 where the sale
 * posted 12.70: it credited 0.02 too much. What is left of the discount is
 * then −0.02, and the completing note must debit it back. It credited it
 * instead, and Rounded Off took the 0.04 (fail-before at 6e34c4d6:
 * Discounts −0.04, Rounded Off +0.04): getCarvedTotalDiscount read a
 * stored note's discount through postedDiscount, a magnitude, and
 * buildPosting dropped a discount that came out the other way. Not
 * India's rounded total: the round-off row only took up the difference.
 *
 * The same with a purchase and its debit notes. An ordinary note (the
 * remainder the usual way round) posts as before.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
const CUSTOMER = 'Sample Buyer (synthetic)';
const SUPPLIER = 'Sample Supplier (synthetic)';
const A = 'Sample Item A (synthetic)';
const DATE = parseCalendarDate('2026-09-15');

const ledger = async (name: string) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Record<string, string>[];
  const out: Record<string, string> = {};
  for (const r of rows)
    out[r.account] = fyo
      .pesa(out[r.account] ?? 0)
      .add(fyo.pesa(r.debit).sub(r.credit))
      .float.toFixed(2);
  return out;
};

const stored = async (schema: string, name: string) =>
  (await fyo.doc.getDoc(schema, name, {
    skipDocumentCache: true,
  })) as Invoice;

test('India: setup, discounting on', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Co (synthetic)',
      country: 'India',
      currency: 'INR',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-04-01',
      fiscalYearEnd: '2027-03-31',
    } as Any,
    fyo
  );
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: A,
      rate: fyo.pesa(43.7),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ enableDiscounting: true } as DocValueMap);
  t.equal(s.discountAccount, 'Discounts', 'the discount account');
  t.end();
});

/**
 * The sale (or bill), a note for line 1's 3 units (or, `line2First`, line
 * 2's 2), then the rest.
 */
async function probeQ(schema: string, party: string, line2First = false) {
  const doc = fyo.doc.getNewDoc(schema, {
    party,
    date: DATE,
    discountAfterTax: true,
    items: [
      {
        item: A,
        rate: fyo.pesa(43.7),
        quantity: 3,
        tax: 'GST-18',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(5),
      },
      { item: A, rate: fyo.pesa(43.7), quantity: 2, tax: 'GST-18' },
    ],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  const names = [doc.name!];
  for (const first of [true, false]) {
    const n = withReturnReason(
      (await (await stored(schema, doc.name!)).getReturnDoc())!
    );
    n.date = DATE;
    if (first) {
      n.items = [n.items![line2First ? 1 : 0]];
      n.items[0].quantity = line2First ? -2 : -3;
    }
    await n.runFormulas();
    await n.sync();
    await n.submit();
    names.push(n.name!);
  }
  const net: Record<string, number> = {};
  const each: Record<string, string>[] = [];
  for (const name of names) {
    const rows = await ledger(name);
    each.push(rows);
    for (const [k, v] of Object.entries(rows))
      net[k] = fyo.pesa(net[k] ?? 0).add(v).float;
  }
  return {
    names,
    each,
    open: Object.entries(net)
      .filter(([, v]) => v !== 0)
      .map(([k, v]) => `${k} ${v.toFixed(2)}`),
  };
}

test('India, a sale after tax: the completing note debits back the 0.02 the first note over-credited; all net to 0 (fail-before: Discounts −0.04, Rounded Off +0.04)', async (t) => {
  const q = await probeQ(ModelNameEnum.SalesInvoice, CUSTOMER);
  t.deepEqual(
    q.each[1],
    {
      CGST: '10.66',
      Debtors: '-139.70',
      Discounts: '-12.72',
      SGST: '10.66',
      Sales: '131.10',
    },
    'the first note credits Discounts 12.72, as before (the sale debited 12.70)'
  );
  t.deepEqual(
    q.each[2],
    {
      CGST: '7.86',
      Debtors: '-103.14',
      Discounts: '0.02',
      SGST: '7.86',
      Sales: '87.40',
    },
    'the rest note debits Discounts 0.02 and posts no round-off'
  );
  t.deepEqual(q.open, [], 'the sale and its notes net to 0 on every account');
  const rest = await stored(ModelNameEnum.SalesInvoice, q.names[2]);
  t.equal(
    rest.getCarvedTotalDiscount().float,
    0.02,
    'the stored rest note reads its discount the way it posted it (signed)'
  );
  t.end();
});

test('India, a bill after tax: the same with its debit notes', async (t) => {
  const q = await probeQ(ModelNameEnum.PurchaseInvoice, SUPPLIER);
  t.deepEqual(
    q.open,
    [],
    'the bill and its debit notes net to 0 on every account'
  );
  t.notOk(
    Object.keys(q.each[2]).some((k) => /round/i.test(k)),
    'the rest note posts no round-off'
  );
  t.end();
});

test('India: an ordinary completion (the undiscounted line first) posts as before', async (t) => {
  const q = await probeQ(ModelNameEnum.SalesInvoice, CUSTOMER, true);
  t.deepEqual(q.open, [], 'nets to 0');
  t.ok(
    Number(q.each[2].Discounts) < 0,
    `the rest note credits Discounts (${q.each[2].Discounts}), the usual way`
  );
  t.end();
});

closeTestFyo(fyo, __filename);
