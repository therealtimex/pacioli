/**
 * #167 piece 2 (task tb1): the sg lane's Q4 verifier's findings on #167
 * (A, B) and on the posted reading (P1, c1R, P2). Synthetic Singapore company.
 *
 * - A: a credit note completing its sale, read after discounting was
 *   switched off, read its sale and the notes before it by today's setting:
 *   the quarter's F5 didn't net to nil (Box 1 -2.50 before tax, 2.30 after).
 * - B, P1, c1R: a draft completing its sale after tax read the old way, so
 *   it printed its whole lines (GST 9% on -150.00 where it posts -127.72),
 *   and read without its formulas (as a print loads it) its posting put the
 *   tax its discount carved on Round Off.
 * - P2: a draft printed as last saved: after discounting was switched off,
 *   "GST 9% on 200.00 = 16.20" for a draft that posts 18.00.
 */
import type { DocValueMap } from 'fyo/core/types';
import { postingOf } from 'agent-tools/postingPreview';
import { printModel } from 'agent-tools/print/printModel';
import { gstF5ReturnOf } from 'agent-tools/tools/sgGstF5';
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
const SI = ModelNameEnum.SalesInvoice;

const settings = async (values: DocValueMap) =>
  (await fyo.doc.getDoc(ModelNameEnum.AccountingSettings)).setAndSync(values);

const fresh = async (name: string) =>
  (await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })) as Invoice;

async function ledger(name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
  const out: Record<string, number> = {};
  for (const r of rows)
    out[r.account] = fyo
      .pesa(out[r.account] ?? 0)
      .add(fyo.pesa(r.debit).sub(r.credit)).float;
  return out;
}

/** What approving it shows: a draft's formulas run, as the projection's do. */
async function preview(name: string) {
  const doc = await fresh(name);
  if (!doc.submitted) await doc.runFormulas();
  const out: Record<string, number> = {};
  for (const l of await postingOf(doc))
    out[l.account] = fyo
      .pesa(out[l.account] ?? 0)
      .add(fyo.pesa(String(l.debit)).sub(fyo.pesa(String(l.credit)))).float;
  return out;
}

/** The draft as stored: its row and its lines' rows, every field. */
async function stored(name: string) {
  return {
    invoice: await fyo.db.getAllRaw(SI, { fields: ['*'], filters: { name } }),
    lines: await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['*'],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    }),
  };
}

async function printed(name: string) {
  const sg = (await printModel(fyo, SI, name)).sgTaxInvoice!;
  return { gst: sg.gst, totals: sg.totals };
}

async function box1(period: string) {
  const r = (await gstF5ReturnOf(
    { fyo } as Any,
    { period } as Any,
    { today: '2026-12-31' } as Any
  )) as Any;
  return (r.boxes ?? r).find((b: Any) => b.box === 1).exact;
}

async function sale(
  date: string,
  after: boolean,
  discount: number,
  lines: [string, number, number, number][]
) {
  const doc = fyo.doc.getNewDoc(SI, {
    party: 'Sample Buyer (synthetic)',
    date: parseCalendarDate(date),
    discountAfterTax: after,
    ...(discount
      ? { setDiscountAmount: true, discountAmount: fyo.pesa(discount) }
      : {}),
    items: lines.map(([item, quantity, rate, percent]) => ({
      item,
      quantity,
      rate: fyo.pesa(rate),
      tax: 'SR',
      itemDiscountPercent: percent,
    })),
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  return doc;
}

async function note(invoice: string, date: string, quantity?: number) {
  const doc = withReturnReason((await (await fresh(invoice)).getReturnDoc())!);
  doc.date = parseCalendarDate(date);
  if (quantity) for (const item of doc.items ?? []) item.quantity = -quantity;
  await doc.runFormulas();
  await doc.sync();
  return doc.name!;
}

const TWO_LINES: [string, number, number, number][] = [
  ['Sample Item A (synthetic)', 2, 100, 10],
  ['Sample Item B (synthetic)', 2, 50, 20],
];

test('setup', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Shop Pte. Ltd.',
      country: 'Singapore',
      currency: 'SGD',
      chartOfAccounts: 'Singapore - Chart of Accounts',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any,
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Sample Buyer (synthetic)',
      role: 'Customer',
    })
    .sync();
  for (const [name, rate] of [
    ['Sample Item A (synthetic)', 100],
    ['Sample Item B (synthetic)', 50],
  ] as const)
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(rate),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: 'Sales Income',
      })
      .sync();
  await settings({
    enableDiscounting: true,
    gstRegistrationNumber: 'M91234567X',
  } as DocValueMap);
  t.end();
});

for (const [after, period, month] of [
  [false, '2026-Q3', '08'],
  [true, '2026-Q4', '11'],
] as const) {
  const tax = after ? 'after tax' : 'before tax';
  test(`A, B (${tax}): half refunded, then the rest: the completing note's draft previews and prints what it posts, and the quarter nets to nil with discounting on or off (fail-before: ${
    after
      ? 'it printed GST 9% on -150.00, and Box 1 read 2.30 once switched off'
      : 'Box 1 read -2.50 once switched off'
  })`, async (t) => {
    await settings({ enableDiscounting: true } as DocValueMap);
    const s = await sale(`2026-${month}-10`, after, 5, TWO_LINES);
    await s.submit();
    await (await fresh(await note(s.name!, `2026-${month}-15`, 1))).submit();
    const rest = await note(s.name!, `2026-${month}-20`);
    const approved = await preview(rest);
    const saved = await stored(rest);
    const draft = await printed(rest);
    t.deepEqual(await stored(rest), saved, 'printing it saves nothing');
    await (await fresh(rest)).submit();
    t.deepEqual(approved, await ledger(rest), 'its approval: what it posts');
    t.notOk('Round Off' in approved, 'no Round Off row');
    t.deepEqual(draft, await printed(rest), 'its draft prints as it posts');
    t.equal(await box1(period), '0.00', 'Box 1 nets to nil');
    await settings({ enableDiscounting: false } as DocValueMap);
    t.equal(await box1(period), '0.00', 'switched off: still nil');
    t.deepEqual(
      await preview(rest),
      await ledger(rest),
      'switched off: it still rebuilds as its ledger'
    );
    await settings({ enableDiscounting: true } as DocValueMap);
    t.end();
  });
}

test('P1, c1R: a full refund after tax, drafted with discounting on: its approval and print are what it posts (fail-before: it printed GST 9% on -200.00, -214.70 in all, where it posts -178.00)', async (t) => {
  await settings({ enableDiscounting: true } as DocValueMap);
  const s = await sale('2026-05-10', true, 40, [
    ['Sample Item A (synthetic)', 2, 100, 0],
  ]);
  await s.submit();
  const refund = await note(s.name!, '2026-05-20');
  const approved = await preview(refund);
  const draft = await printed(refund);
  await (await fresh(refund)).submit();
  const posted = await ledger(refund);
  t.deepEqual(approved, posted, 'its approval: what it posts');
  t.equal(posted.Discounts, -36.7, 'the discount less the tax it carved');
  t.deepEqual(
    draft.gst,
    [{ rate: 9, base: '-163.30', amount: '-14.70' }],
    'GST 9% on what it posts, -163.30'
  );
  t.equal(draft.totals.includingGst, '-178.00', 'and it adds up to -178.00');
  t.equal(posted.Debtors, -178, 'its total, as posted');
  t.end();
});

test('P2: a draft printed after discounting was switched off prints what it will post (fail-before: GST 16.20 on 200.00, 216.20)', async (t) => {
  await settings({ enableDiscounting: true } as DocValueMap);
  const s = await sale('2026-06-10', false, 0, [
    ['Sample Item A (synthetic)', 2, 100, 10],
  ]);
  await settings({ enableDiscounting: false } as DocValueMap);
  const before = await stored(s.name!);
  const draft = await printed(s.name!);
  t.deepEqual(
    await stored(s.name!),
    before,
    'printing it saves nothing: its row and lines are as they were, modified too'
  );
  t.equal(
    fyo.pesa(before.invoice[0].grandTotal as string).float,
    196.2,
    'the draft still holds its saved total (so the print worked in memory)'
  );
  t.deepEqual(
    draft.gst,
    [{ rate: 9, base: '200.00', amount: '18.00' }],
    'GST 9% on 200.00 = 18.00'
  );
  t.equal(draft.totals.includingGst, '218.00', 'total 218.00');
  const doc = await fresh(s.name!);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  t.equal((await ledger(s.name!)).Debtors, 218, 'what it posts');
  await settings({ enableDiscounting: true } as DocValueMap);
  t.end();
});

closeTestFyo(fyo, __filename);
