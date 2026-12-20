/**
 * #122 (task b122): an invoice's own discounts and redeemed points come off
 * its lines' tax base (models/baseModels/Invoice/taxBase.ts), here for a
 * Singapore company (GST 9%, SR).
 *
 * - #122's table: SGD 1,000, an invoice-level discount of 100 → GST 81,
 *   grand total 981; Dr receivables 981 and the discount account 100, Cr
 *   sales 1,000 and GST-Output 81. The line-10% row gives the same entry.
 *   Fail-before at a59632fc: row 1 is refused (SG_INVOICE_DISCOUNT_BEFORE_TAX),
 *   and with the refusal off it charged GST 90.
 * - The same by a percent, and after tax (10% of 1,090 = 109 off what the
 *   customer pays: GST 81, the discount row 100, grand total 981).
 * - Redeemed points (109 off a 1,090.00 sale): Singapore keeps GST 90 on
 *   the full lines (lead's L-1 amended, plan-120 Q10); in another country
 *   GST 81 on what's left, the loyalty row posts the rest (100), and the
 *   customer pays 981.00 either way.
 * - The shares: three lines of 100.00 less 10.00 → 3.34 / 3.33 / 3.33
 *   (largest remainder, the earlier line on a tie); an exempt line (ES33)
 *   takes its share too.
 * - Every posting balances, and net + tax − discount (− points) = grand.
 * - Stored invoices (lead's condition): one posted the old way keeps its
 *   GST and its base (GST 90 on 1,000) when read back; one posted spread
 *   reads 81 on 900; one with no discount reads the same either way (both
 *   match); one whose rows match neither way is told by its stored totals.
 *   Cancelling the old one reverses what it posted.
 * - Credit notes (after #125): one line of two back takes GST on its share
 *   (500 − 50 → 40.50); the rest completes the invoice, and the three net
 *   to 0 on every account.
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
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
const MEMBER = 'Sample Member (synthetic)';
const ITEM = 'Sample Advisory (synthetic)';
const EXPENSE = 'Legal and Professional Fees';
const PROGRAM = 'Sample Points';

type Row = Record<string, unknown>;
type Line = {
  rate: number;
  quantity?: number;
  tax?: string;
  itemDiscountPercent?: number;
};

function draft(lines: Line[], extra: Row = {}) {
  return fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: CUSTOMER,
    date: parseCalendarDate('2026-09-15'),
    ...extra,
    items: lines.map((l) => ({
      item: ITEM,
      rate: fyo.pesa(l.rate),
      quantity: l.quantity ?? 1,
      tax: l.tax ?? 'SR',
      itemDiscountPercent: l.itemDiscountPercent ?? 0,
    })),
  } as DocValueMap) as Invoice;
}

async function posted(doc: Invoice) {
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** The invoice's live ledger rows: account → debit − credit, 2 decimals. */
async function ledger(name: string): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(r.credit as string).float;
    out[r.account as string] = (out[r.account as string] ?? 0) + net;
  }
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => [k, v.toFixed(2)])
  );
}

function balances(t: Test, rows: Record<string, string>, msg: string) {
  const sum = Object.values(rows).reduce((a, v) => a.add(v), fyo.pesa(0));
  t.ok(sum.isZero(), `${msg}: the posting balances (${sum.float.toFixed(2)})`);
}

const tax = (doc: Invoice) =>
  ((doc.taxes ?? []) as { amount?: { float: number } }[])
    .reduce((a, r) => a + (r.amount?.float ?? 0), 0)
    .toFixed(2);

/** net + tax − discount (− points) = grand, on the stored figures. */
async function ties(t: Test, doc: Invoice, loyaltyPosted: number, msg: string) {
  const rows = await ledger(doc.name!);
  const discount = Number(rows[discountAccount()] ?? 0);
  const grand =
    doc.netTotal!.float + Number(tax(doc)) - discount - loyaltyPosted;
  t.equal(
    grand.toFixed(2),
    doc.grandTotal!.float.toFixed(2),
    `${msg}: net + tax − discount${
      loyaltyPosted ? ' − points' : ''
    } = grand total`
  );
}

const discountAccount = () =>
  fyo.singles.AccountingSettings!.discountAccount as string;
const debtors = (doc: Invoice) => doc.account as string;

test('setup: a Singapore company with a GST number, discounting on, a points program', async (t) => {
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
  for (const name of [CUSTOMER, MEMBER]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
      .sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(100),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: EXPENSE,
    })
    .sync();
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    enableDiscounting: true,
  } as DocValueMap);

  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: PROGRAM,
    isEnabled: true,
    fromDate: parseCalendarDate('2026-01-01'),
    toDate: parseCalendarDate('2026-12-31'),
    expiryDuration: 365,
    conversionFactor: 1,
    expenseAccount: EXPENSE,
  });
  await lp.append('collectionRules', {
    tierName: 'Member',
    collectionFactor: 1,
    minimumTotalSpent: 0,
  });
  await lp.sync();
  const member = await fyo.doc.getDoc(ModelNameEnum.Party, MEMBER);
  await member.setAndSync('loyaltyProgram', PROGRAM);

  t.equal(fyo.singles.SystemSettings?.countryCode, 'sg');
  t.ok(discountAccount(), 'setup names a discount account');
  t.end();
});

test('#122 row 1: an invoice discount of 100 on 1,000 → GST 81, grand 981 (fail-before: refused, then GST 90)', async (t) => {
  const doc = await posted(
    draft([{ rate: 1000 }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
    })
  );
  t.equal(tax(doc), '81.00', 'GST 9% of 900');
  t.equal(doc.grandTotal!.float.toFixed(2), '981.00', 'grand total 981');
  const rows = await ledger(doc.name!);
  t.deepEqual(
    rows,
    {
      [debtors(doc)]: '981.00',
      [discountAccount()]: '100.00',
      'GST-Output': '-81.00',
      'Sales Income': '-1000.00',
    },
    'Dr receivables 981, Dr discount 100; Cr sales 1,000, Cr GST-Output 81'
  );
  balances(t, rows, 'row 1');
  await ties(t, doc, 0, 'row 1');
  const [item] = await doc.getTaxItems();
  t.equal(item.fullAmount.float.toFixed(2), '900.00', 'the tax base is 900');
  t.end();
});

test('#122 row 2: a 10% line discount → the same GST and grand total', async (t) => {
  const doc = await posted(draft([{ rate: 1000, itemDiscountPercent: 10 }]));
  t.equal(tax(doc), '81.00', 'GST 81');
  t.equal(doc.grandTotal!.float.toFixed(2), '981.00', 'grand total 981');
  const rows = await ledger(doc.name!);
  t.deepEqual(
    rows,
    {
      [debtors(doc)]: '981.00',
      [discountAccount()]: '100.00',
      'GST-Output': '-81.00',
      'Sales Income': '-1000.00',
    },
    'the same entry as row 1'
  );
  t.end();
});

test('an invoice discount of 10% → the same', async (t) => {
  const doc = await posted(draft([{ rate: 1000 }], { discountPercent: 10 }));
  t.equal(tax(doc), '81.00', 'GST 81');
  t.equal(doc.grandTotal!.float.toFixed(2), '981.00', 'grand total 981');
  balances(t, await ledger(doc.name!), '10%');
  t.end();
});

test('a 10% discount after tax: the customer pays 981 as before, GST 81, the discount row 100', async (t) => {
  const doc = await posted(
    draft([{ rate: 1000 }], { discountAfterTax: true, discountPercent: 10 })
  );
  t.equal(tax(doc), '81.00', 'GST on 1,090 − 109 = 981, 9/109 of it');
  t.equal(
    doc.grandTotal!.float.toFixed(2),
    '981.00',
    'grand total 981 (as before #122)'
  );
  const rows = await ledger(doc.name!);
  t.deepEqual(
    rows,
    {
      [debtors(doc)]: '981.00',
      [discountAccount()]: '100.00',
      'GST-Output': '-81.00',
      'Sales Income': '-1000.00',
    },
    'the discount row posts 109 less the 9 of GST it carries'
  );
  balances(t, rows, 'after tax');
  await ties(t, doc, 0, 'after tax');

  const line = await posted(
    draft([{ rate: 1000, itemDiscountPercent: 10 }], { discountAfterTax: true })
  );
  t.equal(tax(line), '81.00', "a line's own 10% after tax: GST 81");
  t.equal(line.grandTotal!.float.toFixed(2), '981.00', 'grand total 981');
  balances(t, await ledger(line.name!), 'line after tax');
  t.end();
});

test('redeemed points: Singapore keeps GST on the full lines (lead L-1 amended, plan-120 Q10); elsewhere GST on what is left, the customer pays the same', async (t) => {
  // Earn: a sale of 1,000 earns 1,000 points (factor 1).
  const earn = draft([{ rate: 1000 }], { party: MEMBER });
  await earn.set('party', MEMBER);
  await posted(earn);

  const sale = async () => {
    const redeem = draft([{ rate: 1000 }], { party: MEMBER });
    await redeem.set('party', MEMBER);
    await redeem.set('redeemLoyaltyPoints', true);
    await redeem.set('loyaltyPoints', 109);
    return await posted(redeem);
  };

  // Singapore: the points stay a way of paying until Q10 is answered.
  const sg = await sale();
  t.equal(tax(sg), '90.00', 'Singapore: GST 90 on the full 1,000');
  const sgRows = await ledger(sg.name!);
  t.deepEqual(
    sgRows,
    {
      [debtors(sg)]: '981.00',
      [EXPENSE]: '109.00',
      'GST-Output': '-90.00',
      'Sales Income': '-1000.00',
    },
    'Singapore: the loyalty row posts the whole 109; the customer pays 981'
  );
  balances(t, sgRows, 'points, Singapore');
  await ties(t, sg, 109, 'points, Singapore');

  // Any other country (the country set aside, as in an older file):
  // the points' GST comes off the base.
  const settings = fyo.singles.SystemSettings!;
  const was = settings.countryCode;
  settings.countryCode = 'zz';
  let other: Invoice;
  try {
    other = await sale();
  } finally {
    settings.countryCode = was;
  }
  t.equal(tax(other), '81.00', 'elsewhere: 1,090 − 109 = 981 carries GST 81');
  t.equal(
    other.grandTotal!.float.toFixed(2),
    '981.00',
    'the customer pays 981, as before #122'
  );
  const rows = await ledger(other.name!);
  t.deepEqual(
    rows,
    {
      [debtors(other)]: '981.00',
      [EXPENSE]: '100.00',
      'GST-Output': '-81.00',
      'Sales Income': '-1000.00',
    },
    'elsewhere: the loyalty row posts 109 less the 9 of GST it carries'
  );
  balances(t, rows, 'points');
  await ties(t, other, 100, 'points');
  t.end();
});

test('largest remainder: 3 × 100.00 less 10.00 → 3.34 / 3.33 / 3.33; an exempt line takes its share', async (t) => {
  const doc = draft([{ rate: 100 }, { rate: 100 }, { rate: 100 }], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(10),
  });
  await doc.runFormulas();
  const bases = (await doc.getTaxItems()).map((i) =>
    i.fullAmount.float.toFixed(2)
  );
  t.deepEqual(
    bases,
    ['96.66', '96.67', '96.67'],
    'the first line takes the odd cent'
  );
  t.equal(tax(doc), '26.10', 'GST 9% of 290.00 (rows rounded once)');

  const mixed = draft([{ rate: 600 }, { rate: 400, tax: 'ES33' }], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(100),
  });
  await mixed.runFormulas();
  const state = await mixed.loadTaxBase();
  t.deepEqual(
    state.lines.map((l) => l.beforeTaxShare.float.toFixed(2)),
    ['60.00', '40.00'],
    'the exempt line takes 40 of the 100, so the SR line is taxed on 540'
  );
  t.equal(tax(mixed), '48.60', 'GST 9% of 540');
  await mixed.sync();
  await mixed.submit();
  balances(t, await ledger(mixed.name!), 'mixed');
  await ties(t, mixed, 0, 'mixed');
  t.end();
});

test('an invoice discount splits over a positive line and a negative line', async (t) => {
  const doc = draft(
    [{ rate: 600 }, { rate: 100, quantity: -1 }],
    { setDiscountAmount: true, discountAmount: fyo.pesa(50) }
  );
  await doc.runFormulas();
  const state = await doc.loadTaxBase();
  t.deepEqual(
    state.lines.map((l) => l.beforeTaxShare.float.toFixed(2)),
    ['60.00', '-10.00'],
    'the negative line takes a negative share; the shares total 50'
  );
  t.deepEqual(
    (await doc.getTaxItems()).map((i) => i.fullAmount.float.toFixed(2)),
    ['540.00', '-90.00'],
    'the taxable bases retain both signs and total 450'
  );
  t.equal(tax(doc), '40.50', 'GST is 9% of the signed 450 base');
  await doc.sync();
  await doc.submit();
  balances(t, await ledger(doc.name!), 'mixed-sign invoice');
  await ties(t, doc, 0, 'mixed-sign invoice');
  t.end();
});

test('stored invoices keep the base they were posted with', async (t) => {
  // One posted the old way (as before #122): the way is forced while it posts.
  const old = draft([{ rate: 1000 }], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(100),
  });
  old.taxBaseWay = async () => 'old';
  await posted(old);
  t.equal(tax(old), '90.00', 'the old way charged GST 90');
  const spread = await posted(
    draft([{ rate: 1000 }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
    })
  );
  const plain = await posted(draft([{ rate: 1000 }]));

  const fresh = async (name: string) => {
    fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, name);
    return (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name)) as Invoice;
  };
  const base = async (doc: Invoice) =>
    (await doc.getTaxItems()).map((i) => i.fullAmount.float.toFixed(2)).join();

  const o = await fresh(old.name!);
  t.equal(
    await o.storedTaxBaseWay(),
    'old',
    'old: only the old way gives its rows'
  );
  t.equal(
    await base(o),
    '1000.00',
    'old: read back on 1,000, as its ledger carries GST 90'
  );
  t.equal(tax(o), '90.00', 'old: its stored GST row is unchanged');

  const s = await fresh(spread.name!);
  t.equal(
    await s.storedTaxBaseWay(),
    'spread',
    'spread: only the spread way gives its rows'
  );
  t.equal(await base(s), '900.00', 'spread: read back on 900');

  const p = await fresh(plain.name!);
  t.equal(
    await base(p),
    '1000.00',
    'no discount: both ways match, the same base'
  );

  // Neither: rows that match no way (as a stated VAT amount can); the
  // stored totals tell.
  const neither = await fresh(old.name!);
  (neither.taxes![0] as { amount: unknown }).amount = fyo.pesa(89.5);
  (neither as { grandTotal: unknown }).grandTotal = fyo.pesa(989.5);
  t.equal(
    await neither.storedTaxBaseWay(),
    'old',
    'neither, totals tie the old way: old'
  );
  (neither as { grandTotal: unknown }).grandTotal = fyo.pesa(990.5);
  t.equal(
    await neither.storedTaxBaseWay(),
    'spread',
    "neither, totals don't: spread"
  );

  // Cancelling the old one reverses what it posted.
  const c = await fresh(old.name!);
  await c.cancel();
  t.deepEqual(await ledger(old.name!), {}, 'old: cancelled, nothing left live');
  t.end();
});

test('credit notes of a discounted invoice: GST on their share, and the invoice nets to 0', async (t) => {
  const inv = await posted(
    draft([{ rate: 500 }, { rate: 500 }], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
    })
  );
  t.equal(tax(inv), '81.00', 'the invoice: GST on 900');

  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    inv.name!
  )) as Invoice;
  const part = withReturnReason((await stored.getReturnDoc())!);
  part.items = [part.items![0]];
  await part.runFormulas();
  await part.sync();
  await part.submit();
  t.equal(tax(part), '-40.50', 'one line back: GST on 500 less its 50 share');
  const partRows = await ledger(part.name!);
  balances(t, partRows, 'part');
  t.equal(
    partRows['GST-Output'],
    '40.50',
    'the part credit note takes back 40.50 of GST'
  );

  const rest = withReturnReason((await stored.getReturnDoc())!);
  await rest.runFormulas();
  await rest.sync();
  await rest.submit();
  t.equal(tax(rest), '-40.50', 'the rest completes it: the other 40.50');

  const all = [inv.name!, part.name!, rest.name!];
  const sums: Record<string, number> = {};
  for (const name of all) {
    for (const [k, v] of Object.entries(await ledger(name))) {
      sums[k] = (sums[k] ?? 0) + Number(v);
    }
  }
  t.deepEqual(
    Object.fromEntries(
      Object.entries(sums).map(([k, v]) => [k, Math.abs(v).toFixed(2)])
    ),
    Object.fromEntries(Object.keys(sums).map((k) => [k, '0.00'])),
    'invoice and both credit notes net to 0 on every account'
  );
  t.end();
});

test('credit notes of an invoice posted before #122 reverse the GST it charged, not #122’s', async (t) => {
  const inv = draft([{ rate: 500 }, { rate: 500 }], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(100),
  });
  inv.taxBaseWay = async () => 'old';
  await posted(inv);
  t.equal(tax(inv), '90.00', 'the old way charged GST 90 on 1,000');

  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    inv.name!
  )) as Invoice;
  const part = withReturnReason((await stored.getReturnDoc())!);
  part.items = [part.items![0]];
  await part.runFormulas();
  await part.sync();
  await part.submit();
  t.equal(tax(part), '-45.00', 'one line back: the 45.00 it was charged');
  balances(t, await ledger(part.name!), 'part');

  const rest = withReturnReason((await stored.getReturnDoc())!);
  await rest.runFormulas();
  await rest.sync();
  await rest.submit();
  t.equal(tax(rest), '-45.00', 'the rest: the other 45.00');

  const sums: Record<string, number> = {};
  for (const name of [inv.name!, part.name!, rest.name!]) {
    for (const [k, v] of Object.entries(await ledger(name))) {
      sums[k] = (sums[k] ?? 0) + Number(v);
    }
  }
  t.deepEqual(
    Object.fromEntries(
      Object.entries(sums).map(([k, v]) => [k, Math.abs(v).toFixed(2)])
    ),
    Object.fromEntries(Object.keys(sums).map((k) => [k, '0.00'])),
    'invoice and both credit notes net to 0 on every account'
  );
  t.end();
});

test('#133: no-tax discounted invoice reads spread without changing its posting', async (t) => {
  const sale = await posted(
    draft(
      [
        { rate: 100, tax: 'ZR' },
        { rate: 50, tax: 'ZR' },
      ],
      {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(10),
        discountAfterTax: false,
      }
    )
  );
  const before = await ledger(sale.name!);
  const fresh = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    sale.name!
  )) as Invoice;
  t.equal(await fresh.storedTaxBaseWay(), 'spread', 'no-tax tie reads spread');
  t.equal(fresh.grandTotal!.float, 140, 'stored grand total unchanged');
  t.deepEqual(await ledger(sale.name!), before, 'ledger unchanged by reading');
  t.end();
});

test('cleanup', async () => {
  await fyo.close();
});
