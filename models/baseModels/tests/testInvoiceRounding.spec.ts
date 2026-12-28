/**
 * Pacioli, Spike 02 / WP1.1: invoice amounts are rounded to the minor unit of
 * the document currency (ISO 4217 exponent), half away from zero.
 *
 * For each company currency (USD 2 dp, JPY 0 dp, KWD 3 dp) every submitted
 * invoice must have:
 * - whole minor units in line amounts, tax rows, discounts, totals,
 *   outstanding and ledger entries;
 * - grand total = net total − discounts + Σ tax rows, exactly;
 * - a balanced ledger with no Round Off entry.
 */
import { Fyo } from 'fyo';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import { ModelNameEnum } from 'models/types';
import { getMoneyMaker, Money } from 'pesa';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import {
  getTestFyo,
  getTestSetupWizardOptions,
  withReturnReason,
} from 'tests/helpers';
import {
  getCurrencyMinorUnit,
  isWholeMinorUnits,
  roundHalfAwayFromZero,
} from 'utils/currency';
import { rateString } from '../Invoice/foreignInvoice';
import { Invoice } from '../Invoice/Invoice';

type Line = {
  item?: string;
  rate: string;
  quantity: number;
  tax?: string;
  itemDiscountPercent?: number;
};

type InvoiceInput = {
  lines: Line[];
  discountAmount?: string;
  discountPercent?: number;
  currency?: string;
  exchangeRate?: number;
  party?: string;
};

const DATE = '2026-11-20';

test('minor units: ISO 4217 table, not the countryInfo fixture', (t) => {
  t.equal(getCurrencyMinorUnit('JPY')?.decimals, 0, 'JPY 0 (fixture says 100)');
  t.equal(getCurrencyMinorUnit('USD')?.decimals, 2, 'USD 2');
  t.equal(getCurrencyMinorUnit('KWD')?.decimals, 3, 'KWD 3');
  t.equal(getCurrencyMinorUnit('BHD')?.decimals, 3, 'BHD 3');
  t.equal(getCurrencyMinorUnit('IDR')?.decimals, 2, 'IDR 2 (ICU says 0)');
  t.equal(getCurrencyMinorUnit('HUF')?.decimals, 2, 'HUF 2 (ICU says 0)');
  t.equal(getCurrencyMinorUnit('JPY')?.source, 'iso4217');
  t.equal(
    getCurrencyMinorUnit('BGN')?.source,
    'countryInfo',
    'BGN is not in the current ISO list: fixture fallback'
  );
  t.equal(getCurrencyMinorUnit('BGN')?.decimals, 2);
  t.equal(getCurrencyMinorUnit('MRO'), undefined, 'MRO 5 is not decimal');
  t.equal(getCurrencyMinorUnit('XYZ'), undefined, 'unknown currency');
  t.end();
});

test('roundHalfAwayFromZero', (t) => {
  const pesa = getMoneyMaker({ currency: 'USD', precision: 11, display: 2 });
  const r = (v: string, d: number) => roundHalfAwayFromZero(pesa(v), d);
  t.equal(r('1.025', 2).round(2), '1.03', '1.025 → 1.03 (banker’s: 1.02)');
  t.equal(r('-1.025', 2).round(2), '-1.03', '-1.025 → -1.03');
  t.equal(r('2.5', 0).round(0), '3', '2.5 → 3');
  t.equal(r('-2.5', 0).round(0), '-3', '-2.5 → -3 (pesa: -2)');
  t.equal(r('0.5005', 3).round(3), '0.501', '0.5005 → 0.501');
  t.equal(r('1.0249999', 2).round(2), '1.02', 'below half rounds down');
  t.ok(isWholeMinorUnits(pesa('1.20'), 2));
  t.notOk(isWholeMinorUnits(pesa('1.205'), 2));
  t.end();
});

function companyTests(
  country: string,
  currency: string,
  decimals: number,
  cases: (ctx: Ctx) => void
) {
  const fyo = getTestFyo();

  const ctx = new Ctx(fyo, currency, decimals);

  test(`setup: ${currency} company`, async (t) => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        companyName: `${currency} Co`,
        country,
        currency,
        chartOfAccounts: 'Standard Chart of Accounts',
        fiscalYearStart: '2026-01-01',
        fiscalYearEnd: '2026-12-31',
      },
      fyo
    );
    await ctx.createMasters();
    t.equal(fyo.singles.SystemSettings?.currency, currency);
  });

  cases(ctx);

  test(`cleanup: ${currency} company`, async () => {
    await fyo.close();
  });
}

class Ctx {
  constructor(
    public fyo: Fyo,
    public currency: string,
    public decimals: number
  ) {}

  async createMasters() {
    const { fyo } = this;
    for (const name of ['Tax A', 'Tax B']) {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Account, {
          name,
          rootType: 'Liability',
          parentAccount: 'Duties and Taxes',
          accountType: 'Tax',
          isGroup: false,
        })
        .sync();
    }

    const taxes: Record<string, [string, number][]> = {
      'GST 10': [['Tax A', 10]],
      'VAT 5': [['Tax A', 5]],
      'Two rows': [
        ['Tax A', 7.5],
        ['Tax B', 2.25],
      ],
    };
    for (const [name, details] of Object.entries(taxes)) {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Tax, {
          name,
          details: details.map(([account, rate]) => ({ account, rate })),
        })
        .sync();
    }

    // Distinct items per line: getReturnDoc groups return quantities by item,
    // so the same item on two lines would double each returned line.
    for (const name of ['Widget', 'Gadget']) {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Item, {
          name,
          rate: fyo.pesa(1),
          unit: 'Unit',
          for: 'Both',
        })
        .sync();
    }

    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: 'Acme', role: 'Both' })
      .sync();

    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    await settings.setAndSync('enableDiscounting', true);
  }

  async submit(
    schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
    input: InvoiceInput
  ): Promise<Invoice> {
    const { fyo } = this;
    const isSales = schemaName === ModelNameEnum.SalesInvoice;
    const doc = fyo.doc.getNewDoc(schemaName, {
      party: input.party ?? 'Acme',
      account: isSales ? 'Debtors' : 'Creditors',
      date: DATE,
      ...(input.currency ? { currency: input.currency } : {}),
      ...(input.exchangeRate ? { exchangeRate: input.exchangeRate } : {}),
      ...(input.discountAmount
        ? {
            setDiscountAmount: true,
            discountAmount: fyo.pesa(input.discountAmount),
          }
        : {}),
      ...(input.discountPercent
        ? { discountPercent: input.discountPercent }
        : {}),
      items: input.lines.map((l) => ({
        item: l.item ?? 'Widget',
        rate: fyo.pesa(l.rate),
        quantity: l.quantity,
        tax: l.tax ?? null,
        itemDiscountPercent: l.itemDiscountPercent ?? 0,
      })),
    }) as Invoice;

    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  }

  async returnOf(invoice: Invoice): Promise<Invoice> {
    const ret = withReturnReason(await invoice.getReturnDoc()) as Invoice;
    await ret.runFormulas();
    await ret.sync();
    await ret.submit();
    return ret;
  }

  async ledger(doc: Invoice) {
    return (await this.fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: doc.name!, reverted: false },
    })) as { account: string; debit: string; credit: string }[];
  }

  /** The WP3-6 invariant, per document. Returns the grand total string. */
  async check(t: Test, doc: Invoice, label: string) {
    const { fyo, decimals } = this;
    const whole = (m: Money | undefined, what: string) =>
      t.ok(
        m !== undefined && isWholeMinorUnits(m, decimals),
        `${label}: ${what} ${m?.round(decimals + 4) ?? 'undefined'} is whole`
      );

    for (const item of doc.items ?? []) {
      whole(item.amount, `line ${item.idx ?? ''}`);
    }
    let taxSum = fyo.pesa(0);
    for (const tax of doc.taxes ?? []) {
      whole(tax.amount, `tax ${tax.account ?? ''}`);
      taxSum = taxSum.add(tax.amount!);
    }
    const discount = doc.getTotalDiscount();
    whole(discount, 'discount');
    const storedDiscount = (await fyo.getValue(
      doc.schemaName,
      doc.name!,
      'discountAmount'
    )) as Money | undefined;
    if (storedDiscount) {
      whole(storedDiscount, 'stored discountAmount');
    }
    whole(doc.netTotal, 'net total');
    whole(doc.grandTotal, 'grand total');
    whole(doc.baseGrandTotal, 'base grand total');

    const outstanding = (await fyo.getValue(
      doc.schemaName,
      doc.name!,
      'outstandingAmount'
    )) as Money;
    whole(outstanding, 'outstanding');

    t.ok(
      doc.grandTotal!.eq(doc.netTotal!.sub(discount).add(taxSum)),
      `${label}: grand ${doc.grandTotal!.round(
        decimals
      )} = net ${doc.netTotal!.round(decimals)} − discount ${discount.round(
        decimals
      )} + taxes ${taxSum.round(decimals)}`
    );

    const entries = await this.ledger(doc);
    let debit = fyo.pesa(0);
    let credit = fyo.pesa(0);
    for (const e of entries) {
      whole(fyo.pesa(e.debit), `ledger debit ${e.account}`);
      whole(fyo.pesa(e.credit), `ledger credit ${e.account}`);
      debit = debit.add(e.debit);
      credit = credit.add(e.credit);
    }
    t.ok(
      debit.eq(credit),
      `${label}: ledger balances (${debit.round(decimals)})`
    );
    t.notOk(
      entries.some((e) => e.account === 'Round Off'),
      `${label}: no Round Off entry`
    );

    return doc.grandTotal!.round(decimals);
  }
}

const S = ModelNameEnum.SalesInvoice;
const P = ModelNameEnum.PurchaseInvoice;

companyTests('United States', 'USD', 2, (ctx) => {
  let halfInvoice: Invoice;

  test('USD: tax of .5 cent rounds away from zero', async (t) => {
    // 10.25 × 10% = 1.025 → 1.03 (banker's rounding would give 1.02)
    halfInvoice = await ctx.submit(S, {
      lines: [{ rate: '10.25', quantity: 1, tax: 'GST 10' }],
    });
    t.equal(halfInvoice.taxes![0].amount!.round(2), '1.03');
    t.equal(await ctx.check(t, halfInvoice, 'USD .5'), '11.28');
  });

  test('USD: line amount and several tax rows', async (t) => {
    // 0.333 × 7 = 2.331 → 2.33; 33.33 × 3 = 99.99
    // Tax A 7.5% of 102.32 = 7.674 → 7.67; Tax B 2.25% = 2.3022 → 2.30
    const doc = await ctx.submit(S, {
      lines: [
        { rate: '0.333', quantity: 7, tax: 'Two rows' },
        { item: 'Gadget', rate: '33.33', quantity: 3, tax: 'Two rows' },
      ],
    });
    t.equal(doc.items![0].amount!.round(4), '2.3300');
    t.equal(doc.taxes!.length, 2, 'two tax rows');
    t.equal(doc.taxes![0].amount!.round(4), '7.6700');
    t.equal(doc.taxes![1].amount!.round(4), '2.3000');
    t.equal(await ctx.check(t, doc, 'USD rows'), '112.29');
  });

  test('USD: item and invoice discounts', async (t) => {
    // 10.25 − 12.5% (1.28125 → 1.28) = 8.97; invoice discount 3.335 → 3.34
    // #122: tax 10% of 8.97 − 3.34 = 5.63 → 0.563 → 0.56 (was 0.90 on 8.97)
    const doc = await ctx.submit(S, {
      lines: [
        {
          rate: '10.25',
          quantity: 1,
          tax: 'GST 10',
          itemDiscountPercent: 12.5,
        },
      ],
      discountAmount: '3.335',
    });
    t.equal(doc.getItemDiscountAmount().round(4), '1.2800');
    t.equal(doc.getInvoiceDiscountAmount().round(4), '3.3400');
    t.equal(
      ((await ctx.fyo.getValue(S, doc.name!, 'discountAmount')) as Money).round(
        4
      ),
      '3.3400',
      'stored discountAmount 3.335 → 3.34 (stored == posted)'
    );
    t.equal(doc.taxes![0].amount!.round(4), '0.5600');
    t.equal(await ctx.check(t, doc, 'USD discount'), '6.19');
  });

  test('USD: credit note mirrors the invoice', async (t) => {
    const ret = await ctx.returnOf(halfInvoice);
    t.equal(ret.taxes![0].amount!.round(2), '-1.03', '-1.025 → -1.03');
    t.equal(await ctx.check(t, ret, 'USD return'), '-11.28');
  });

  test('USD: purchase invoice', async (t) => {
    const doc = await ctx.submit(P, {
      lines: [{ rate: '10.25', quantity: 1, tax: 'GST 10' }],
    });
    t.equal(await ctx.check(t, doc, 'USD purchase'), '11.28');
    const ret = await ctx.returnOf(doc);
    t.equal(await ctx.check(t, ret, 'USD purchase return'), '-11.28');
  });

  // Pacioli (#5): a foreign-currency invoice is rounded in its own currency
  // (it was not: "multi-currency keeps the old behaviour"), and each ledger
  // row in the company currency is round(amount × rate), their sum the
  // receivable (models/baseModels/Invoice/foreignInvoice.ts).
  test('USD: a foreign-currency invoice is rounded in its currency and per row', async (t) => {
    await ctx.fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Euro GmbH',
        role: 'Both',
        currency: 'EUR',
      })
      .sync();
    const doc = await ctx.submit(S, {
      party: 'Euro GmbH',
      exchangeRate: 1.1,
      lines: [{ rate: '10.255', quantity: 1, tax: 'GST 10' }],
    });
    t.equal(doc.currency, 'EUR');
    t.equal(doc.minorUnitDecimals, 2, 'EUR cents');
    t.equal(doc.items![0].amount!.round(4), '10.2600', 'line rounded: 10.26');
    t.equal(
      doc.taxes![0].amount!.round(4),
      '1.0300',
      'tax rounded: 1.026 → 1.03'
    );
    // round(10.26 × 1.1) = 11.29, round(1.03 × 1.1) = 1.13
    t.equal(doc.baseGrandTotal!.round(4), '12.4200', 'base = Σ rounded rows');
    const rows = (await ctx.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: doc.name!, reverted: false },
    })) as { account: string; debit: string; credit: string }[];
    t.deepEqual(
      rows
        .map((r) => [
          r.account,
          ctx.fyo.pesa(r.debit).sub(ctx.fyo.pesa(r.credit)).round(2),
        ])
        .sort(),
      [
        [doc.account, '12.42'],
        [doc.items![0].account, '-11.29'],
        [doc.taxes![0].account, '-1.13'],
      ].sort(),
      'ledger rows at round(amount × rate); no round-off row'
    );
  });
});

/**
 * Turn a submitted invoice into one as stored before rounding (or by Frappe
 * Books): unrounded line, tax row, discount and totals, with matching
 * unrounded ledger rows. Then drop it from the doc cache.
 *
 * line 10.255, tax 10% 1.0255, invoice discount 0.505,
 * grand = 10.255 + 1.0255 - 0.505 = 10.7755
 */
async function makeLegacy(ctx: Ctx, doc: Invoice) {
  const { fyo } = ctx;
  const name = doc.name!;
  const schema = doc.schemaName;
  const itemSchema = `${schema}Item`;
  const legacy = {
    line: '10.255',
    tax: '1.0255',
    discount: '0.505',
    grand: '10.7755',
  };

  await fyo.db.update(schema, {
    name,
    netTotal: fyo.pesa(legacy.line),
    discountAmount: fyo.pesa(legacy.discount),
    grandTotal: fyo.pesa(legacy.grand),
    baseGrandTotal: fyo.pesa(legacy.grand),
    outstandingAmount: fyo.pesa(legacy.grand),
  });

  const children = async (schemaName: string) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { parent: name },
    })) as { name: string }[];
  for (const { name: item } of await children(itemSchema)) {
    await fyo.db.update(itemSchema, {
      name: item,
      amount: fyo.pesa(legacy.line),
    });
  }
  for (const { name: tax } of await children(ModelNameEnum.TaxSummary)) {
    await fyo.db.update(ModelNameEnum.TaxSummary, {
      name: tax,
      amount: fyo.pesa(legacy.tax),
    });
  }

  const ledger = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'account', 'debit', 'credit'],
    filters: { referenceName: name },
  })) as { name: string; account: string; debit: string; credit: string }[];
  const amountFor: Record<string, string> = {
    Debtors: legacy.grand,
    Sales: legacy.line,
    'Tax A': legacy.tax,
    Discounts: legacy.discount,
  };
  // Ledger rows are written only through a posting or an audited ledger
  // migration (Spike 04 / WP1.6); this test fixture uses the latter.
  await runLedgerMigration(
    fyo,
    {
      name: 'test-legacy-invoice',
      reason: 'build a pre-rounding invoice',
      by: 'test',
    },
    async (writer) => {
      for (const e of ledger) {
        const amount = fyo.pesa(amountFor[e.account]);
        const isDebit = fyo.pesa(e.debit).isPositive();
        await writer.update({
          name: e.name,
          debit: isDebit ? amount : fyo.pesa(0),
          credit: isDebit ? fyo.pesa(0) : amount,
        });
      }
    }
  );

  fyo.doc.removeFromCache(schema, name);
  return legacy;
}

/** The stored money fields of an invoice, as raw strings. */
async function storedAmounts(ctx: Ctx, doc: Invoice) {
  const { fyo } = ctx;
  const filters = { parent: doc.name! };
  const [row] = (await fyo.db.getAllRaw(doc.schemaName, {
    fields: ['netTotal', 'discountAmount', 'grandTotal', 'baseGrandTotal'],
    filters: { name: doc.name! },
  })) as Record<string, string>[];
  const lines = await fyo.db.getAllRaw(`${doc.schemaName}Item`, {
    fields: ['amount'],
    filters,
  });
  const taxes = await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['account', 'amount'],
    filters,
  });
  const ledger = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: doc.name!, reverted: false },
    orderBy: 'account',
  });
  return JSON.stringify({ row, lines, taxes, ledger });
}

companyTests('United States', 'USD', 2, (ctx) => {
  const legacyInput: InvoiceInput = {
    lines: [{ rate: '10.255', quantity: 1, tax: 'GST 10' }],
    discountAmount: '0.505',
  };

  test('legacy: a payment does not rewrite a submitted unrounded invoice', async (t) => {
    const submitted = await ctx.submit(S, legacyInput);
    const legacy = await makeLegacy(ctx, submitted);
    const before = await storedAmounts(ctx, submitted);
    t.ok(before.includes('10.77550000000'), 'legacy grand total stored');

    const invoice = (await ctx.fyo.doc.getDoc(S, submitted.name!)) as Invoice;
    t.ok(
      invoice.keepsStoredAmounts,
      'loaded submitted invoice keeps its amounts'
    );
    const payment = invoice.getPayment()!;
    // Issue 420: no bank moves 10.7755, so the nearest whole cent pays it.
    t.equal(payment.amount!.round(4), '10.7800', 'proposes the nearest cent');
    await payment.sync();
    t.equal(
      payment.for![0].amount!.round(4),
      legacy.grand,
      'settles the stored outstanding'
    );
    await payment.submit();
    const posted = (await ctx.fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: payment.name!, reverted: false },
      }
    )) as { account: string; debit: string; credit: string }[];
    const moved = (account: unknown) =>
      posted
        .filter((e) => e.account === account)
        .reduce((sum, e) => sum.add(e.debit).sub(e.credit), ctx.fyo.pesa(0))
        .round(4);
    const roundOff = ctx.fyo.singles.AccountingSettings!
      .roundOffAccount as string;
    t.equal(moved(payment.paymentAccount!), '10.7800', 'the bank: what it got');
    t.equal(moved(payment.account!), '-10.7755', 'the customer: what was open');
    t.equal(moved(roundOff), '-0.0045', 'the rest: the round-off account');
    t.equal(posted.length, 3, 'and nothing else');

    t.equal(
      await storedAmounts(ctx, submitted),
      before,
      'lines, taxes, discount, totals, ledger unchanged'
    );
    const outstanding = (await ctx.fyo.getValue(
      S,
      submitted.name!,
      'outstandingAmount'
    )) as Money;
    t.ok(outstanding.isZero(), 'outstanding updated by the payment');
  });

  test('legacy: a return of all of an unrounded invoice gives back all that was charged', async (t) => {
    const submitted = await ctx.submit(S, legacyInput);
    await makeLegacy(ctx, submitted);
    const before = await storedAmounts(ctx, submitted);

    const invoice = (await ctx.fyo.doc.getDoc(S, submitted.name!)) as Invoice;
    // Issue 133: up to v0.4.71 it gave back 10.73, with 0.98 of the 1.0255 tax.
    const ret = await ctx.returnOf(invoice);
    t.equal(ret.grandTotal!.round(4), '-10.7755');
    t.equal(ret.taxes![0].amount!.round(4), '-1.0255');
    t.equal(
      await storedAmounts(ctx, submitted),
      before,
      'original invoice unchanged'
    );
  });

  test('legacy: an invoice submitted after the change re-syncs unchanged', async (t) => {
    const doc = await ctx.submit(S, legacyInput);
    const before = await storedAmounts(ctx, doc);
    t.ok(
      before.includes('10.73000000000'),
      'rounded at submit: 10.26 + 0.98 - 0.51 (#122: tax 10% of 9.75 = 0.975 → 0.98)'
    );
    const payment = doc.getPayment()!;
    await payment.sync();
    await payment.submit();
    t.equal(await storedAmounts(ctx, doc), before, 'unchanged after payment');
  });
});

companyTests('Japan', 'JPY', 0, (ctx) => {
  let halfInvoice: Invoice;

  test('JPY: 0 dp, .5 yen rounds away from zero', async (t) => {
    // 333.5 × 1 → 334; 1005 × 10% = 100.5 → 101
    halfInvoice = await ctx.submit(S, {
      lines: [
        { rate: '333.5', quantity: 1, tax: 'VAT 5' },
        { item: 'Gadget', rate: '1005', quantity: 1, tax: 'GST 10' },
      ],
    });
    t.equal(halfInvoice.items![0].amount!.round(2), '334.00');
    // VAT 5 on 334 = 16.7 and GST 10 on 1005 = 100.5 both go to Tax A
    t.equal(halfInvoice.taxes![0].amount!.round(2), '117.00', '117.2 → 117');
    t.equal(await ctx.check(t, halfInvoice, 'JPY'), '1456');
  });

  test('JPY: several tax rows and discounts', async (t) => {
    // 1234 − 12.5% (154.25 → 154) = 1080; less 3.3% (35.64 → 36) = 1044
    // (#122: the invoice discount comes off the tax base too):
    // A 7.5% = 78.3 → 78; B 2.25% = 23.49 → 23
    const doc = await ctx.submit(S, {
      lines: [
        {
          rate: '1234',
          quantity: 1,
          tax: 'Two rows',
          itemDiscountPercent: 12.5,
        },
      ],
      discountPercent: 3.3,
    });
    t.equal(doc.getItemDiscountAmount().round(2), '154.00');
    t.equal(doc.netTotal!.round(2), '1234.00');
    t.equal(doc.taxes![0].amount!.round(2), '78.00', 'Tax A 7.5% of 1044 = 78');
    t.equal(
      doc.taxes![1].amount!.round(2),
      '23.00',
      'Tax B 2.25% of 1044 = 23.49 → 23'
    );
    // The invoice-level 3.3% is taken on InvoiceItem.itemDiscountedTotal,
    // which upstream sets to the item's discount (154.25), not its discounted
    // total: an upstream discount rule, see notes.md finding 5. Only its
    // rounding and the grand-total identity are asserted here.
    t.ok(
      isWholeMinorUnits(doc.getInvoiceDiscountAmount(), 0),
      'invoice discount whole'
    );
    const grand = await ctx.check(t, doc, 'JPY rows');
    t.equal(
      grand,
      ctx.fyo
        .pesa(1234 + 78 + 23 - 154)
        .sub(doc.getInvoiceDiscountAmount())
        .round(0),
      'grand = 1234 + 78 + 23 − 154 − invoice discount'
    );
  });

  test('JPY: stored invoice discount amount is whole yen', async (t) => {
    // 0.70 typed → ¥1 stored, applied and posted
    const doc = await ctx.submit(S, {
      lines: [{ item: 'Gadget', rate: '9', quantity: 1 }],
      discountAmount: '0.70',
    });
    const stored = (await ctx.fyo.getValue(
      S,
      doc.name!,
      'discountAmount'
    )) as Money;
    t.equal(stored.round(2), '1.00', 'stored discountAmount 0.70 → 1');
    t.ok(stored.eq(doc.getInvoiceDiscountAmount()), 'stored == applied');
    const discountRow = (await ctx.ledger(doc)).find(
      (e) => e.account === 'Discounts'
    );
    t.equal(
      ctx.fyo.pesa(discountRow!.debit).round(2),
      '1.00',
      'posted discount 1'
    );
    t.equal(await ctx.check(t, doc, 'JPY stored discount'), '8');
  });

  test('JPY: credit note', async (t) => {
    const ret = await ctx.returnOf(halfInvoice);
    t.equal(await ctx.check(t, ret, 'JPY return'), '-1456');
  });

  test('JPY: purchase invoice', async (t) => {
    const doc = await ctx.submit(P, {
      lines: [{ rate: '1005', quantity: 1, tax: 'GST 10' }],
    });
    t.equal(await ctx.check(t, doc, 'JPY purchase'), '1106');
  });
});

companyTests('Kuwait', 'KWD', 3, (ctx) => {
  test('KWD: 3 dp', async (t) => {
    // 1.2345 → 1.235; 10.01 × 5% = 0.5005 → 0.501
    const doc = await ctx.submit(S, {
      lines: [
        { rate: '1.2345', quantity: 1 },
        { item: 'Gadget', rate: '10.01', quantity: 1, tax: 'VAT 5' },
      ],
    });
    t.equal(doc.items![0].amount!.round(4), '1.2350');
    t.equal(doc.taxes![0].amount!.round(4), '0.5010');
    t.equal(await ctx.check(t, doc, 'KWD'), '11.746');
    const ret = await ctx.returnOf(doc);
    t.equal(await ctx.check(t, ret, 'KWD return'), '-11.746');
  });

  test('KWD: purchase with several tax rows and a discount', async (t) => {
    const doc = await ctx.submit(P, {
      lines: [
        {
          rate: '7.777',
          quantity: 3,
          tax: 'Two rows',
          itemDiscountPercent: 2.5,
        },
      ],
      discountAmount: '0.1234',
    });
    t.equal(await ctx.check(t, doc, 'KWD purchase'), doc.grandTotal!.round(3));
  });
});

test('foreign invoices (#5): a rate is written as a plain decimal for pesa', (t) => {
  const pesa = getMoneyMaker({ currency: 'USD', precision: 12 });
  const cases: [unknown, string][] = [
    [1e-7, '0.0000001'],
    [1.23e-7, '0.000000123'],
    [-2e-8, '-0.00000002'],
    [0.000001, '0.000001'],
    [1.1, '1.1'],
    [25432.5, '25432.5'],
    ['1.0875', '1.0875'],
    [1.5e21, '1500000000000000000000'],
    [undefined, '0'],
  ];
  for (const [rate, expected] of cases) {
    t.equal(rateString(rate), expected, `${String(rate)} → ${expected}`);
  }
  t.equal(
    pesa('1000000').mul(rateString(1.23e-7)).round(2),
    '0.12',
    'pesa takes it: 1,000,000 × 1.23e-7 = 0.123'
  );
  t.end();
});
