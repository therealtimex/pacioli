/**
 * #167 (task tb1): a credit note that completes a sale with an
 * invoice-level discount reads the GST base that is left of the sale's.
 *
 * The issue's example, on a fictional Singapore company: SINV 2 × 100.00
 * at SR (9%) and 2 × 100.00 at ZR with 10% off, and an invoice discount
 * of 10.00. Refunded half, then the rest.
 *
 * - Discount before tax: the sale's bases are 194.74 (SR) and 175.26
 *   (ZR), GST 17.53. The first note takes 97.37 and 87.63, GST 8.76; the
 *   second takes back the GST left, 8.77, on what is left: 97.37 and
 *   87.63. Fail-before (master 8c19970a): its rows round to neither way,
 *   so storedTaxBaseWay told the way by the totals, which can't tell
 *   before tax, and read "old": 100.00 and 90.00.
 * - Discount after tax: the sale's bases are 194.97 and 175.48, GST
 *   17.55; the first note 97.49 and 87.74, GST 8.77; the second 97.48
 *   and 87.74, GST 8.78. Fail-before: "old", 100.00 and 100.00 (and the
 *   spread on its own fields, which are the sale's whole discount, gave
 *   94.97, as the issue's receipt printed).
 * - The draft reads what its posted copy reads, and the sale's bases
 *   and its notes' net to 0 line by line, as its GST and ledger do.
 *
 * All names and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { printModel } from 'agent-tools/print/printModel';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const CUSTOMER = 'Sample Buyer Pte. Ltd.';
const SR_ITEM = 'Sample Advisory (synthetic)';
const ZR_ITEM = 'Sample Export Service (synthetic)';
const DATE = parseCalendarDate('2026-09-15');

const f = (m: unknown) => Math.round(Number(String(m)) * 100) / 100;

/** The bases a print reads (sgReceipt.ts), and the ones loadTaxBase gives. */
async function read(doc: Invoice) {
  await doc.loadPostedDiscounting();
  const way = await doc.storedTaxBaseWay();
  const printed = doc.basesOf(await doc.computeTaxBase(way)).map(f);
  const loaded = doc.keepsStoredAmounts
    ? doc.basesOf(await doc.loadTaxBase()).map(f)
    : printed;
  const gst = (doc.taxes ?? []).map((r) => f(r.amount));
  return { way, printed, loaded, gst };
}

async function stored(name: string) {
  return (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
    skipDocumentCache: true,
  })) as Invoice;
}

async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows)
    out[r.account] =
      Math.round(((out[r.account] ?? 0) + f(r.debit) - f(r.credit)) * 100) /
      100;
  return out;
}

test('setup: a Singapore company with a GST number, discounting on', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Shop Pte. Ltd.',
      country: 'Singapore',
      currency: 'SGD',
      bankName: 'Sample Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
    .sync();
  for (const name of [SR_ITEM, ZR_ITEM]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(100),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: 'Sales Income',
        expenseAccount: 'Legal and Professional Fees',
      })
      .sync();
  }
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    enableDiscounting: true,
  } as DocValueMap);
  t.equal(fyo.singles.SystemSettings?.countryCode, 'sg');
  t.end();
});

/** The issue's sale, posted. */
async function sale(discountAfterTax: boolean) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: DATE,
    discountAfterTax,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10),
    items: [
      { item: SR_ITEM, rate: fyo.pesa(100), quantity: 2, tax: 'SR' },
      {
        item: ZR_ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'ZR',
        itemDiscountPercent: 10,
      },
    ],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** A credit note of the sale: 1 of each line, or (null) all that's left. */
async function note(invoice: string, half: boolean) {
  const doc = withReturnReason((await (await stored(invoice)).getReturnDoc())!);
  doc.date = DATE;
  if (half) for (const item of doc.items ?? []) item.quantity = -1;
  await doc.runFormulas();
  return doc;
}

async function post(doc: Invoice) {
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/** The sale's and its notes' figures net to 0, line by line. */
async function netsToZero(t: Test, names: string[], msg: string) {
  const lines = [0, 0];
  const accounts: Record<string, number> = {};
  for (const name of names) {
    const { loaded } = await read(await stored(name));
    loaded.forEach(
      (b, i) => (lines[i] = Math.round((lines[i] + b) * 100) / 100)
    );
    for (const [k, v] of Object.entries(await ledger(name)))
      accounts[k] = Math.round(((accounts[k] ?? 0) + v) * 100) / 100;
  }
  t.deepEqual(lines, [0, 0], `${msg}: the bases net to 0 on each line`);
  t.deepEqual(
    Object.entries(accounts).filter(([, v]) => v !== 0),
    [],
    `${msg}: the ledger nets to 0 on every account`
  );
}

for (const [afterTax, want] of [
  [
    false,
    {
      sale: [194.74, 175.26],
      saleGst: [17.53],
      first: [-97.37, -87.63],
      firstGst: [-8.76],
      rest: [-97.37, -87.63],
      restGst: [-8.77],
    },
  ],
  [
    true,
    {
      sale: [194.97, 175.48],
      saleGst: [17.55],
      first: [-97.49, -87.74],
      firstGst: [-8.77],
      rest: [-97.48, -87.74],
      restGst: [-8.78],
    },
  ],
] as const) {
  const when = afterTax ? 'after tax' : 'before tax';
  test(`#167, the discount ${when}: the note that completes the sale reads the base left (fail-before: "old", the full lines)`, async (t) => {
    const name = await sale(afterTax);
    const s = await read(await stored(name));
    t.deepEqual(
      [s.loaded, s.gst],
      [want.sale, want.saleGst],
      `the sale: bases ${want.sale.join(' / ')}, GST ${want.saleGst}`
    );

    const first = await post(await note(name, true));
    const r1 = await read(await stored(first));
    t.deepEqual(
      [r1.printed, r1.loaded, r1.gst],
      [want.first, want.first, want.firstGst],
      `the first note: ${want.first.join(' / ')}, GST ${want.firstGst}`
    );

    const draft = await note(name, false);
    const d = await read(draft);
    t.deepEqual(
      [d.way, d.printed, d.gst],
      ['spread', want.rest, want.restGst],
      `the completing note, a draft: what is left, ${want.rest.join(
        ' / '
      )}, GST ${want.restGst}`
    );
    const rest = await post(draft);
    const r2 = await read(await stored(rest));
    t.deepEqual(
      [r2.way, r2.printed, r2.loaded, r2.gst],
      ['spread', want.rest, want.rest, want.restGst],
      'posted, it reads the same, printed and loaded'
    );
    await netsToZero(t, [name, first, rest], `the sale and its notes, ${when}`);
    if (afterTax) {
      // The tax its discount carries: the discount left, gross, less it, is
      // the discount the note posted (net + GST − grand).
      const docs = [
        await stored(name),
        await stored(first),
        await stored(rest),
      ];
      for (const doc of docs) await doc.loadPostedDiscounting();
      const state = await docs[2].loadTaxBase();
      const left = docs[0]
        .getTotalDiscount()
        .abs()
        .sub(docs[1].getTotalDiscount().abs());
      const posted = docs[2]
        .netTotal!.add(sum(docs[2].taxes ?? []))
        .sub(docs[2].grandTotal!)
        .abs();
      t.deepEqual(
        [f(left), f(state.carve.discount), f(posted)],
        [15, 0.22, 14.78],
        'its carve: 15.00 of discount left less 0.22 of GST is the 14.78 it posted'
      );
    }
    t.end();
  });
}

test('verifier v1, B: two notes drafted together, the later-named one submitted first: each reads as it was submitted (fail-before at 9f75539d: name order made the partial the remainder, -94.74 / -85.26)', async (t) => {
  const name = await sale(false);
  const x = await note(name, true);
  await x.sync();
  const y = await note(name, true);
  await y.sync();
  t.ok(x.name! < y.name!, `drafted ${x.name} then ${y.name}`);
  await y.submit();
  const x2 = await stored(x.name!);
  await x2.runFormulas();
  await x2.sync();
  await x2.submit();

  const ry = await read(await stored(y.name!));
  t.deepEqual(
    [ry.way, ry.printed, ry.loaded, ry.gst],
    ['spread', [-97.37, -87.63], [-97.37, -87.63], [-8.76]],
    `${y.name}, submitted first, a part: its own base, as it posted`
  );
  const rx = await read(await stored(x.name!));
  t.deepEqual(
    [rx.way, rx.printed, rx.loaded, rx.gst],
    ['spread', [-97.37, -87.63], [-97.37, -87.63], [-8.77]],
    `${x.name}, submitted second, completes the sale: what is left`
  );
  await netsToZero(t, [name, y.name!, x.name!], 'the sale and its notes');
  t.end();
});

for (const [afterTax, n2, n3] of [
  [false, [[-97.37, -87.63], [-8.77]], [[-97.37, -87.63], [-8.76]]],
  [true, [[-97.48, -87.74], [-8.78]], [[-97.49, -87.74], [-8.77]]],
] as const) {
  test(`verifier v2, G (${
    afterTax ? 'after' : 'before'
  } tax): the first note cancelled after the second completed the sale, then refunded again: each note reads as it posted (fail-before at 95f4e1cf: the third read the second on its own fields)`, async (t) => {
    const name = await sale(afterTax);
    const first = await post(await note(name, true));
    const second = await post(await note(name, false));
    await (await stored(first)).cancel();
    const third = await post(await note(name, true));

    for (const [who, want] of [
      [second, n2],
      [third, n3],
    ] as const) {
      const r = await read(await stored(who));
      t.deepEqual(
        [r.way, r.printed, r.loaded, r.gst],
        ['spread', want[0], want[0], want[1]],
        `${who}: what was left when it was submitted, as it posted`
      );
    }
    await netsToZero(
      t,
      [name, second, third],
      'the sale and its standing notes'
    );
    t.end();
  });
}

const sum = (rows: { amount?: unknown }[]) =>
  rows.reduce((a, r) => a.add(r.amount as never), fyo.pesa(0));

test('a completing note with the same item on two lines: the base left is split by quantity, the cent on the last line', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: DATE,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(0.33),
    items: [{ item: SR_ITEM, rate: fyo.pesa(50), quantity: 2, tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  t.deepEqual(
    (await read(await stored(doc.name!))).loaded,
    [99.67],
    'the sale: 99.67'
  );

  const back = withReturnReason(
    (await (await stored(doc.name!)).getReturnDoc())!
  );
  back.date = DATE;
  back.items![0].quantity = -1;
  await back.append('items', {
    item: SR_ITEM,
    rate: fyo.pesa(50),
    quantity: -1,
    tax: 'SR',
  });
  await back.runFormulas();
  const rest = await post(back);
  const r = await read(await stored(rest));
  t.deepEqual(
    [r.way, r.loaded],
    ['spread', [-49.84, -49.83]],
    '49.835 each: 49.84, and the last line the rest, 49.83'
  );
  t.equal(
    Math.round((99.67 + r.loaded[0] + r.loaded[1]) * 100) / 100,
    0,
    'the sale’s base and its note’s net to 0'
  );
  t.end();
});

test('a sale posted before #122 (its GST on the full lines): its completing note reads the old way, the full lines', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: DATE,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(1),
    items: [{ item: SR_ITEM, rate: fyo.pesa(10.05), quantity: 3, tax: 'SR' }],
  } as DocValueMap) as Invoice;
  doc.taxBaseWay = async () => 'old';
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  const s = await read(await stored(doc.name!));
  t.deepEqual([s.way, s.gst], ['old', [2.71]], 'the sale: GST 2.71 on 30.15');

  const names = [doc.name!];
  for (let i = 0; i < 2; i++)
    names.push(await post(await note(doc.name!, true)));
  const rest = await post(await note(doc.name!, false));
  names.push(rest);
  const r = await read(await stored(rest));
  t.deepEqual(
    [r.way, r.printed, r.loaded, r.gst],
    ['old', [-10.05], [-10.05], [-0.91]],
    'the third note takes back the 0.91 left, on the full line, as the sale was taxed'
  );
  await netsToZero(t, names, 'the sale and its notes');
  t.end();
});

test('the print of a completing note after tax: its discount as posted, so its totals add up (was the sale’s whole 10.00)', async (t) => {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: DATE,
    discountAfterTax: true,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10),
    items: [{ item: SR_ITEM, rate: fyo.pesa(100), quantity: 2, tax: 'SR' }],
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  await post(await note(doc.name!, true));
  const rest = await post(await note(doc.name!, false));
  const m = await printModel(fyo, 'SalesInvoice', rest);
  const tax = m.taxes.reduce((a, r) => a + Number(r.amount), 0);
  const totals = m.totals!;
  t.deepEqual(
    [totals.netTotal, tax, totals.discount, totals.grandTotal],
    ['-100.00', -8.58, '4.58', '-104.00'],
    'net 100.00 − discount 4.58 + GST 8.58 = 104.00 back (a note prints its discount as a positive figure, as before)'
  );
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
