/**
 * Pacioli (task rd1, #133 follow-up): a credit or debit note line takes a
 * discount given as an amount per unit. A return line's amount is negative
 * (two units back at 1,000 is −2,000), and the line's discount validator
 * compared the entered discount with that signed amount, so any positive
 * discount ("100 off each unit") was refused before saving: 100 > −2,000.
 * A note with a per-unit amount now saves and posts exactly as the same note
 * with the equivalent percentage; a discount larger than the rate (task bg1:
 * it is per unit; rd1 said the line) is still refused, on an invoice and on
 * a note, whichever sign it is entered with.
 * Synthetic US company.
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

const DATE = parseCalendarDate('2026-03-10');
const fyo = getTestFyo();
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;
type Kind = typeof SI | typeof PI;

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

const balanced = (l: Record<string, number>) =>
  Math.round(Object.values(l).reduce((a, b) => a + b, 0) * 100) === 0;

type Discount = { percent: number } | { perUnit: number };

async function invoice(
  schemaName: Kind,
  discount: Discount,
  opts: { tax?: string; quantity?: number } = {}
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: 'Sample Customer',
    account: schemaName === SI ? 'Debtors' : 'Creditors',
    date: DATE,
    items: [
      {
        item: 'Sample Service',
        rate: fyo.pesa(1000),
        quantity: opts.quantity ?? 2,
        tax: opts.tax ?? 'SR',
        ...('percent' in discount
          ? { itemDiscountPercent: discount.percent }
          : {
              setItemDiscountAmount: true,
              itemDiscountAmount: fyo.pesa(discount.perUnit),
            }),
      },
    ],
  }) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** The invoice's return, its line set to `discount`, saved and posted. */
async function note(
  inv: Invoice,
  discount?: Discount,
  quantity?: number
): Promise<Invoice> {
  const doc = withReturnReason(await inv.getReturnDoc())!;
  doc.date = DATE;
  const line = doc.items![0];
  if (quantity !== undefined) {
    await line.set('quantity', -quantity);
  }
  if (discount && 'perUnit' in discount) {
    await line.set('setItemDiscountAmount', true);
    await line.set('itemDiscountAmount', fyo.pesa(discount.perUnit));
  } else if (discount) {
    await line.set('setItemDiscountAmount', false);
    await line.set('itemDiscountPercent', discount.percent);
  }
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** What an owner and a tax return read off a posted note. */
async function figures(doc: Invoice) {
  const fresh = (await fyo.doc.getDoc(doc.schemaName, doc.name!)) as Invoice;
  const bases = fresh.basesOf(await fresh.loadTaxBase()).map((b) => b.float);
  return {
    netTotal: fresh.netTotal!.float,
    grandTotal: fresh.grandTotal!.float,
    taxes: (fresh.taxes ?? []).map((t) => t.amount!.float),
    taxBases: bases,
    lineDiscounted: fresh.items!.map((i) => i.itemDiscountedTotal!.float),
    discount: fresh.getTotalDiscount().float,
  };
}

test('setup: a US company, 9% tax, discounting on, Discounts account', async () => {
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
      name: 'SR',
      details: [{ account: 'Tax A', rate: 9 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Sample Service',
      rate: fyo.pesa(1000),
      unit: 'Unit',
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Sample Customer', role: 'Both' })
    .sync();
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('discountAccount', 'Discounts');
});

for (const [kind, party] of [
  [SI, 'Debtors'],
  [PI, 'Creditors'],
] as const) {
  const sign = kind === SI ? 1 : -1;
  const label = kind === SI ? 'credit note' : 'debit note';

  for (const tax of ['SR', ''] as const) {
    const row = tax || 'no tax';
    test(`rd1 ${label} (${row}): 10% edited to 100 per unit saves and posts as the percentage`, async (t) => {
      // The follow-up's repro: two units at 1,000, 10% off, returned; the
      // note's line edited to the equivalent amount of 100 per unit.
      const byPercent = await note(
        await invoice(kind, { percent: 10 }, { tax })
      );
      let byAmount: Invoice | undefined;
      try {
        byAmount = await note(await invoice(kind, { percent: 10 }, { tax }), {
          perUnit: 100,
        });
      } catch (e) {
        t.fail(`the per-unit amount was refused: ${(e as Error).message}`);
        return;
      }
      t.ok(byAmount.submitted, 'the note with 100 per unit is posted');
      t.deepEqual(
        await figures(byAmount),
        await figures(byPercent),
        'totals, tax and tax base equal the percentage note'
      );
      const income = byAmount.items![0].account!;
      const l = await ledger(byAmount.name!);
      t.deepEqual(l, await ledger(byPercent.name!), 'the same ledger');
      const expected: Record<string, number> = {
        [income]: 2000 * sign,
        Discounts: -200 * sign,
        [party]: -(tax ? 1962 : 1800) * sign,
      };
      if (tax) expected['Tax A'] = 162 * sign;
      t.deepEqual(l, expected, 'reverses 2,000 less 200 (+ tax on 1,800)');
      t.ok(balanced(l), 'the note balances');
    });
  }

  test(`rd1 ${label}: an invoice with 100 per unit returns as posted`, async (t) => {
    const inv = await invoice(kind, { perUnit: 100 });
    t.equal(inv.grandTotal!.float, 1962, 'the invoice: 1,800 + 162');
    let back: Invoice | undefined;
    try {
      back = await note(inv);
    } catch (e) {
      t.fail(`the copied per-unit amount was refused: ${(e as Error).message}`);
      return;
    }
    t.equal(back.items![0].itemDiscountAmount!.float, 100, 'copies 100/unit');
    t.equal(back.grandTotal!.float, -1962, 'note grand −1,962');
    const l = await ledger(back.name!);
    const inverse = Object.fromEntries(
      Object.entries(await ledger(inv.name!)).map(([k, v]) => [k, -v])
    );
    t.deepEqual(l, inverse, 'the note reverses the invoice exactly');
    t.deepEqual(
      await figures(back),
      await figures(await note(await invoice(kind, { percent: 10 }))),
      'and equals the percentage note'
    );
  });

  test(`rd1 ${label}: one of two units, 100 per unit, takes its share`, async (t) => {
    const inv = await invoice(kind, { perUnit: 100 });
    const back = await note(inv, undefined, 1);
    const income = back.items![0].account!;
    t.deepEqual(
      await ledger(back.name!),
      {
        [income]: 1000 * sign,
        Discounts: -100 * sign,
        'Tax A': 81 * sign,
        [party]: -981 * sign,
      },
      'one unit: 1,000 less 100, + 81'
    );
    t.deepEqual(
      await figures(back),
      await figures(
        await note(await invoice(kind, { percent: 10 }), undefined, 1)
      ),
      'equals the percentage note for one unit'
    );
  });
}

/** A draft return of two units at 1,000 (line amount −2,000). */
async function draftNote(kind: Kind) {
  const inv = await invoice(kind, { percent: 0 });
  const doc = withReturnReason(await inv.getReturnDoc())!;
  doc.date = DATE;
  await doc.runFormulas();
  await doc.items![0].set('setItemDiscountAmount', true);
  return doc;
}

const refusal = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return 'accepted';
  } catch (e) {
    return (e as Error).message;
  }
};

const refuses = async (
  t: test.Test,
  run: () => Promise<unknown>,
  what: string,
  message = /^Discount Amount \(.+\) is taken off each unit, so it cannot be greater than the rate \(.+\)\. Enter the discount for one unit, or use Discount Percent\.$/
) => {
  try {
    await run();
    t.fail(`${what}: accepted`);
  } catch (e) {
    t.match((e as Error).message, message, `${what}: refused`);
  }
};

for (const kind of [SI, PI] as const) {
  // Task bg1 (#133, rd2 follow-up 1): the amount is per unit, so its limit
  // is the rate (1,000), not the line (2,000), whichever sign the line has.
  test(`rd1 ${kind}: a note line refuses a discount larger than the rate`, async (t) => {
    const doc = await draftNote(kind);
    const line = doc.items![0];
    t.equal(line.amount!.float, -2000, 'the line is −2,000');
    await line.set('itemDiscountAmount', fyo.pesa(1000));
    t.equal(line.itemDiscountAmount!.float, 1000, 'exactly the rate: accepted');
    await refuses(
      t,
      () => line.set('itemDiscountAmount', fyo.pesa(1000.01)),
      '1,000.01 per unit on 2 × 1,000'
    );
    t.match(
      String(
        await refusal(() => line.set('itemDiscountAmount', fyo.pesa(2500)))
      ),
      /the rate \((\$ ?)?1,000\.00\)\./,
      'names the rate, 1,000.00'
    );
    // Upstream took a negative discount at least the line's size (−2,500 ≤
    // −2,000), which made the note larger than the invoice line.
    for (const v of [-2000.01, -100, -0.01]) {
      await refuses(
        t,
        () => line.set('itemDiscountAmount', fyo.pesa(v)),
        `${v} on −2,000`,
        /^Discount Amount \(.+\) cannot be less than zero\.$/
      );
    }
    await line.set('itemDiscountAmount', fyo.pesa(0));
    t.ok(line.itemDiscountAmount!.isZero(), 'zero: accepted');
    await line.set('itemDiscountAmount', fyo.pesa(100));
    t.equal(line.itemDiscountAmount!.float, 100, '100 per unit: accepted');
  });

  test(`rd1 ${kind}: an invoice line still refuses a discount larger than the rate`, async (t) => {
    const doc = fyo.doc.getNewDoc(kind, {
      party: 'Sample Customer',
      account: kind === SI ? 'Debtors' : 'Creditors',
      date: DATE,
      items: [
        {
          item: 'Sample Service',
          rate: fyo.pesa(1000),
          quantity: 2,
          setItemDiscountAmount: true,
        },
      ],
    }) as Invoice;
    await doc.runFormulas();
    const line = doc.items![0];
    t.equal(line.amount!.float, 2000, 'the line is 2,000');
    await line.set('itemDiscountAmount', fyo.pesa(1000));
    t.equal(line.itemDiscountAmount!.float, 1000, 'exactly the rate: accepted');
    await refuses(
      t,
      () => line.set('itemDiscountAmount', fyo.pesa(1000.01)),
      '1,000.01 per unit on 2 × 1,000'
    );
    // Task rd2 (lead): an invoice line refuses a negative amount too
    // (testInvoiceNegativeDiscount133.spec.ts covers saving and posting).
    await refuses(
      t,
      () => line.set('itemDiscountAmount', fyo.pesa(-100)),
      'invoice line: −100',
      /^Discount Amount \(\$ -100\.00\) cannot be less than zero\.$/
    );
  });
}

test('cleanup', async () => {
  await fyo.close();
});
