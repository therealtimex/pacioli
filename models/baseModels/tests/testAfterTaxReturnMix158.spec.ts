/**
 * Pacioli (#158): a credit or debit note after tax, against an invoice with
 * an amount discount on one line and a % discount on another, over-credited.
 * The after-tax % branch of a return's line discount had the opposite sign
 * from the amount branch, so the two netted (−10 + 11) instead of adding:
 * returning 1 of 2 units of each line posted Cr Debtors 219.00, not 199.00,
 * with a Round Off row. Synthetic US company, 10% tax, items at 100.00.
 */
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

const DATE = parseCalendarDate('2026-06-15');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;
const ITEMS = ['Widget', 'Gadget'];

/** Net debit (+) or credit (−) per account of one document's live rows. */
async function ledger(name: string): Promise<Record<string, number>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: unknown; credit: unknown }[];
  const out: Record<string, number> = {};
  for (const r of rows) {
    const net = fyo.pesa(r.debit as string).sub(fyo.pesa(r.credit as string));
    out[r.account] = (out[r.account] ?? 0) + net.float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

async function invoice(
  schemaName: Kind,
  lines: { amount?: number; percent?: number }[],
  discountAfterTax = true
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Acme',
    account: schemaName === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    discountAfterTax,
    items: lines.map((l, i) => ({
      item: ITEMS[i],
      rate: fyo.pesa(100),
      quantity: 2,
      tax: 'GST 10',
      ...(l.amount !== undefined
        ? {
            setItemDiscountAmount: true,
            itemDiscountAmount: fyo.pesa(l.amount),
          }
        : { itemDiscountPercent: l.percent ?? 0 }),
    })),
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function note(inv: Invoice, quantity?: number) {
  const doc = withReturnReason(await inv.getReturnDoc())!;
  if (quantity !== undefined) {
    for (const item of doc.items ?? []) {
      await item.set('quantity', -quantity);
    }
  }
  doc.date = DATE;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('setup: a US company, 10% tax, discounting on', async () => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
    },
    fyo
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Tax A',
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'GST 10',
      details: [{ account: 'Tax A', rate: 10 }],
    })
    .sync();
  for (const name of ITEMS)
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(100),
        unit: 'Unit',
        for: 'Both',
      })
      .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
});

/** The same, for what `doc` would post now (getPosting), not stored. */
async function postingOf(doc: Invoice): Promise<Record<string, number>> {
  const posting = await doc.getPosting();
  const out: Record<string, number> = {};
  for (const e of posting?.entries ?? []) {
    out[e.account!] = (out[e.account!] ?? 0) + e.debit!.sub(e.credit!).float;
  }
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
}

/** `l` scaled by `by` (−½ for half the invoice, reversed). */
const scaled = (l: Record<string, number>, by: number) =>
  Object.fromEntries(
    Object.entries(l).map(([k, v]) => [k, Math.round(v * by * 100) / 100])
  );

/** Σ per account of several ledgers, zeros left out. */
const summed = (...ls: Record<string, number>[]) => {
  const out: Record<string, number> = {};
  for (const l of ls)
    for (const [k, v] of Object.entries(l)) out[k] = (out[k] ?? 0) + v;
  for (const k of Object.keys(out)) {
    out[k] = Math.round(out[k] * 100) / 100;
    if (out[k] === 0) delete out[k];
  }
  return out;
};

const outstanding = async (schema: string, name: string) =>
  Number(
    (
      (await fyo.db.getAllRaw(schema, {
        fields: ['outstandingAmount'],
        filters: { name },
      })) as { outstandingAmount: unknown }[]
    )[0].outstandingAmount
  );

const party = (kind: Kind) => (kind === SI ? 'Debtors' : 'Creditors');
const MIX = [{ amount: 10 }, { percent: 10 }];

for (const kind of [SI, PI] as const) {
  const what = kind === SI ? 'credit note' : 'debit note';

  test(`#158 ${kind}: a partial ${what} after tax, an amount line and a % line`, async (t) => {
    const inv = await invoice(kind, MIX);
    t.equal(inv.grandTotal!.float, 398, 'the invoice: 200.00 + 198.00');
    const cn = await note(inv, 1);
    t.equal(
      cn.grandTotal!.float,
      -199,
      '1 of 2 of each line: -199.00 (was -219.00)'
    );
    const mine = await ledger(cn.name!);
    t.equal(
      Math.abs(mine[party(kind)]),
      199,
      `${party(kind)} 199.00 (was 219.00)`
    );
    t.notOk('Round Off' in mine, 'no Round Off row (was 1.82)');
    t.deepEqual(
      mine,
      scaled(await ledger(inv.name!), -0.5),
      'the note reverses exactly half of the invoice, account by account'
    );
    t.equal(await outstanding(kind, inv.name!), 199, 'the invoice owes 199.00');

    const rest = await note(inv, 1);
    t.equal(rest.grandTotal!.float, -199, 'the other half: -199.00');
    t.deepEqual(
      summed(await ledger(inv.name!), mine, await ledger(rest.name!)),
      {},
      'the two notes together reverse the invoice exactly'
    );
    t.equal(await outstanding(kind, inv.name!), 0, 'the invoice owes nothing');
  });

  test(`#158 ${kind}: a full ${what} after tax, an amount line and a % line`, async (t) => {
    const inv = await invoice(kind, MIX);
    const cn = await note(inv);
    t.equal(cn.grandTotal!.float, -398, 'the whole invoice: -398.00');
    t.deepEqual(
      await ledger(cn.name!),
      scaled(await ledger(inv.name!), -1),
      'the note reverses the invoice exactly'
    );
    t.equal(await outstanding(kind, inv.name!), 0, 'the invoice owes nothing');
  });
}

for (const [label, lines, afterTax, grand, back] of [
  [
    'an amount line alone, after tax',
    [{ amount: 10 }, { amount: 10 }],
    true,
    400,
    -200,
  ],
  [
    'a % line alone, after tax',
    [{ percent: 10 }, { percent: 10 }],
    true,
    396,
    -198,
  ],
  ['an amount line and a % line, before tax', MIX, false, 396, -198],
] as const) {
  test(`#158 unchanged: ${label}`, async (t) => {
    const inv = await invoice(SI, [...lines], afterTax);
    t.equal(inv.grandTotal!.float, grand, `the invoice: ${grand}`);
    const cn = await note(inv, 1);
    t.equal(cn.grandTotal!.float, back, `1 of 2 of each line: ${back}`);
    t.deepEqual(
      await ledger(cn.name!),
      scaled(await ledger(inv.name!), -0.5),
      'the note reverses exactly half of the invoice'
    );
  });
}

/**
 * The line discounts as a return added them before #158: the after-tax %
 * branch with the opposite sign. Used only to post a note as it posted
 * before the fix.
 */
function beforeTheFix(this: Invoice) {
  let sum = fyo.pesa(0);
  for (const item of this.items ?? []) {
    const pct = Math.abs(item.itemDiscountPercent ?? 0) / 100;
    const d = item.setItemDiscountAmount
      ? item.itemDiscountAmount!.mul(item.quantity!)
      : this.discountAfterTax
      ? item.itemTaxedTotal!.mul(-pct)
      : item.amount!.mul(pct);
    sum = sum.add(this.roundToMinorUnit(d));
  }
  return sum.neg();
}

/**
 * Task w1216 (lead, option a): the posting as it was before w1216, which
 * read a stored after-tax return's discount as a magnitude and dropped one
 * that came out the other way round, so Round Off took it twice. Used only
 * to post a note as it posted then.
 */
function postedTheOldWay(doc: Invoice) {
  const build = doc.buildPosting.bind(doc);
  doc.buildPosting = async () => {
    const carved = doc.getCarvedTotalDiscount;
    doc.getCarvedTotalDiscount = () => carved.call(doc).abs().neg();
    try {
      return await build();
    } finally {
      doc.getCarvedTotalDiscount = carved;
    }
  };
}

async function oldNote(inv: Invoice, w1216Before: boolean) {
  const before = withReturnReason(await inv.getReturnDoc())!;
  for (const item of before.items ?? []) await item.set('quantity', -1);
  // It gave back more than was paid: refused since issue 192.
  before.validateReturnLimit = async () => undefined;
  before.getItemDiscountAmount = beforeTheFix.bind(before);
  if (w1216Before) postedTheOldWay(before);
  before.date = DATE;
  await before.runFormulas();
  await before.sync();
  await before.submit();
  return before;
}

test('#158: a note posted before the fix keeps what it posted, and cancels', async (t) => {
  const inv = await invoice(SI, MIX);
  const before = await oldNote(inv, true);
  const posted = await ledger(before.name!);
  t.deepEqual(
    [before.grandTotal!.float, posted.Debtors, posted['Round Off']],
    [-219, -219, 1.82],
    'posted the old way: Cr Debtors 219.00, Dr Round Off 1.82'
  );
  t.equal(posted.Discounts, -0.91, 'and Cr Discounts 0.91');

  fyo.doc.removeFromCache(SI, before.name!);
  const stored = (await fyo.doc.getDoc(SI, before.name!)) as Invoice;
  t.equal(
    stored.grandTotal!.float,
    -219,
    'loaded fresh: its stored total stays'
  );
  // w1216 (lead, option a): its discount went the other way round (+0.91),
  // so read signed it rebuilds as it should have posted; its ledger keeps
  // what posted (was: it would post what it posted, Round Off included).
  const corrected: Record<string, number> = { ...posted, Discounts: 0.91 };
  delete corrected['Round Off'];
  t.deepEqual(
    await postingOf(stored),
    corrected,
    'its preview shows the corrected posting (Dr Discounts 0.91, no Round Off)'
  );
  await stored.runFormulas();
  t.deepEqual(
    [stored.netTotal!.float, stored.grandTotal!.float],
    [-200, -219],
    'its formulas keep its stored totals'
  );
  t.equal(await outstanding(SI, inv.name!), 179, 'the invoice owes 398 − 219');

  await stored.cancel();
  t.deepEqual(await ledger(before.name!), {}, 'cancelled: reversed as posted');
  t.equal(
    await outstanding(SI, inv.name!),
    398,
    'the invoice owes 398.00 again'
  );

  const now = await note(inv, 1);
  t.equal(now.grandTotal!.float, -199, 'returned again since the fix: -199.00');
});

test('#158 / w1216: such a note posted today takes its discount back the right way round, no Round Off', async (t) => {
  const inv = await invoice(SI, MIX);
  const before = await oldNote(inv, false);
  const posted = await ledger(before.name!);
  t.deepEqual(
    [before.grandTotal!.float, posted.Debtors, posted.Discounts],
    [-219, -219, 0.91],
    'Cr Debtors 219.00, Dr Discounts 0.91'
  );
  t.notOk('Round Off' in posted, 'no Round Off row');
  fyo.doc.removeFromCache(SI, before.name!);
  const stored = (await fyo.doc.getDoc(SI, before.name!)) as Invoice;
  t.deepEqual(await postingOf(stored), posted, 'it rebuilds as its ledger');
  await stored.cancel();
  t.deepEqual(await ledger(before.name!), {}, 'cancelled: reversed as posted');
});

/** A discount's magnitude, as getTotalDiscount gives it, its base loaded. */
async function totalDiscount(doc: Invoice) {
  await doc.loadTaxBase();
  return doc.getTotalDiscount().abs().float;
}

test('#158 (lead): an old-way note posted before the fix reads the discount it posted', async (t) => {
  // Posted as before #122 (its tax worked out before its discounts) and
  // before #158: the way is forced while they post, as testTaxBaseDiscount122.
  const inv = fyo.doc.getNewDoc(SI, {
    party: 'Acme',
    account: 'Debtors',
    date: DATE,
    discountAfterTax: true,
    items: [
      {
        item: 'Widget',
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'GST 10',
        setItemDiscountAmount: true,
        itemDiscountAmount: fyo.pesa(10),
      },
      {
        item: 'Gadget',
        rate: fyo.pesa(100),
        quantity: 2,
        tax: 'GST 10',
        itemDiscountPercent: 10,
      },
    ],
  }) as Invoice;
  inv.taxBaseWay = async () => 'old';
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();

  const old = withReturnReason(await inv.getReturnDoc())!;
  for (const item of old.items ?? []) await item.set('quantity', -1);
  // It gave back more than was paid: refused since issue 192.
  old.validateReturnLimit = async () => undefined;
  old.getItemDiscountAmount = beforeTheFix.bind(old);
  old.taxBaseWay = async () => 'old';
  old.date = DATE;
  await old.runFormulas();
  await old.sync();
  const asComputed = await totalDiscount(old);
  await old.submit();
  const posted = await ledger(old.name!);
  t.deepEqual(
    [asComputed, posted.Discounts],
    [1, -1],
    'posted the old way before the fix: a discount of 1.00 (−10 + 11)'
  );

  fyo.doc.removeFromCache(SI, old.name!);
  const stored = (await fyo.doc.getDoc(SI, old.name!)) as Invoice;
  t.equal((await stored.loadTaxBase()).way, 'old', 'read back the old way');
  t.equal(
    await totalDiscount(stored),
    1,
    'getTotalDiscount reads the 1.00 it posted, not 21.00 (GST F5, listings, tax invoice)'
  );
  t.deepEqual(await postingOf(stored), posted, 'it would post what it posted');
});

for (const [label, quantity] of [
  ['a partial', 1],
  ['a full', undefined],
] as const) {
  test(`#158 (lead): ${label} note since the fix: its stored discount equals the computed one`, async (t) => {
    const inv = await invoice(SI, MIX);
    const draft = withReturnReason(await inv.getReturnDoc())!;
    if (quantity !== undefined)
      for (const item of draft.items ?? [])
        await item.set('quantity', -quantity);
    draft.date = DATE;
    await draft.runFormulas();
    await draft.sync();
    await draft.submit();
    const posted = await ledger(draft.name!);

    fyo.doc.removeFromCache(SI, draft.name!);
    const stored = (await fyo.doc.getDoc(SI, draft.name!)) as Invoice;
    // Its tax base not loaded: getTotalDiscount computes from its lines.
    const computed = stored.getTotalDiscount().abs().float;
    t.equal(
      await totalDiscount(stored),
      computed,
      `stored: ${computed}, as its lines compute it`
    );
    t.equal(
      -stored.getCarvedTotalDiscount().abs().float,
      posted.Discounts,
      `less the tax it carves: the ${-posted.Discounts} its discount row posted`
    );
  });
}

test('cleanup', async () => {
  await fyo.close();
});
