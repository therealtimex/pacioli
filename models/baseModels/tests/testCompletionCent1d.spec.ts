/**
 * Pacioli (task w1215 item 1d, the sg lane's SINV-1027 cent): a Singapore
 * sale, 2 × 100.00 with 10.00 off each unit after tax, 9% GST: its GST
 * base is 200.00 less the discounts' 18.35 ex-GST, 181.65, and its GST
 * 16.35 (16.3485). Refunded in two credit notes of 1 each: the first
 * takes 90.83 (90.8257) and its GST 8.17; the second completes the sale
 * and takes back exactly the GST left, 8.18 (Spike 04 r2: a completing
 * return reverses the sale's tax exactly). 90.83 × 9% is 8.17: the cent is
 * the sale's own rounding (16.3485 → 16.35), split in two. No base gives
 * base × 9% = 8.18 while the bases still net to the sale's: the
 * leftover-tax rule stays, so GST and the ledger reverse exactly.
 *
 * The completing note's base was pinned at -90.83 (worked out for its own
 * unit, so the bases netted to -0.01), left for the lead's decision on
 * the remaining base (w1215 1d). #167 (task tb1, the lead's (A), 12-15):
 * a completing note reads what is left of the sale's base, -90.82, so the
 * bases net to 0 as the GST does.
 *
 * Synthetic figures (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const CUSTOMER = 'Sample Customer Pte. Ltd.';
const ITEM = 'Sample Consulting (synthetic)';
const DATE = parseCalendarDate('2026-03-10');

const f = (m: unknown) => Math.round(Number(String(m)) * 100) / 100;

/** GST rows, base per line (as loadTaxBase gives it), ledger, grand. */
async function figures(doc: Invoice) {
  const fresh = (await fyo.doc.getDoc(doc.schemaName, doc.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  await fresh.loadPostedDiscounting();
  const state = await fresh.loadTaxBase();
  const bases = fresh.basesOf(state).map(f);
  const gst = (fresh.taxes ?? []).map((r) => f(r.amount));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: doc.name!, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const ledger: Record<string, number> = {};
  for (const r of rows)
    ledger[r.account] =
      Math.round(((ledger[r.account] ?? 0) + f(r.debit) - f(r.credit)) * 100) /
      100;
  return { bases, gst, ledger, grand: f(fresh.grandTotal) };
}

test('setup: a Singapore company, discounting on', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Trading Pte. Ltd.',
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
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    enableDiscounting: true,
  } as DocValueMap);
  t.end();
});

test('1d: two partial credit notes of an after-tax discounted sale', async (t) => {
  const sale = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: DATE,
    discountAfterTax: true,
    items: [
      {
        item: ITEM,
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'SR',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      },
    ],
  } as DocValueMap) as Invoice;
  await sale.runFormulas();
  await sale.sync();
  await sale.submit();
  const s = await figures(sale);
  t.comment(`sale ${JSON.stringify(s)}`);

  const notes: Invoice[] = [];
  const out = [];
  for (let i = 0; i < 2; i++) {
    const loaded = (await fyo.doc.getDoc(sale.schemaName, sale.name!, {
      skipDocumentCache: true,
    })) as Invoice;
    const note = withReturnReason(await loaded.getReturnDoc())!;
    await note.items![0].set('quantity', -1);
    note.date = DATE;
    await note.runFormulas();
    await note.sync();
    await note.submit();
    notes.push(note);
    out.push(await figures(note));
    t.comment(`note ${i + 1} ${JSON.stringify(out[i])}`);
  }

  t.deepEqual(s.bases, [181.65], 'the sale: GST base 181.65');
  t.deepEqual(s.gst, [16.35], 'the sale: GST 16.35');
  t.deepEqual(
    [out[0].bases, out[0].gst],
    [[-90.83], [-8.17]],
    'the first note: -90.83, GST -8.17'
  );
  t.deepEqual(
    out[1].gst,
    [-8.18],
    'the completing note takes back the GST left: -8.18'
  );
  const net: Record<string, number> = {};
  for (const l of [s.ledger, out[0].ledger, out[1].ledger])
    for (const [k, v] of Object.entries(l))
      net[k] = Math.round(((net[k] ?? 0) + v) * 100) / 100;
  for (const k of Object.keys(net)) if (net[k] === 0) delete net[k];
  t.deepEqual(net, {}, 'the sale and its two notes net to zero, GST included');
  // #167 (the lead's (A), 12-15): was -90.83, pinned for the decision.
  t.deepEqual(
    out[1].bases,
    [-90.82],
    'its base, what is left of the sale’s: -90.82 (#167; was -90.83, so the bases netted to -0.01)'
  );
  t.equal(
    Math.round((s.bases[0] + out[0].bases[0] + out[1].bases[0]) * 100) / 100,
    0,
    'the sale’s base and its notes’ net to 0'
  );
  t.comment(
    `bases: sale ${s.bases} + notes ${out[0].bases} ${out[1].bases} = ${
      Math.round((s.bases[0] + out[0].bases[0] + out[1].bases[0]) * 100) / 100
    }`
  );
});

test('cleanup', async () => {
  await fyo.close();
});
