/**
 * Builds tests/fixtures/legacy-returns/legacy-returns.books.db: a USD company
 * file with returns posted the pre-Spike-03 way (Frappe Books v0.37.0
 * behaviour: negative amounts in the reversed direction, discounts of
 * returns to Round Off).
 *
 * It must run against the models of commit 6624e829 (Spike 02 milestone; its
 * return posting is upstream v0.37.0's), not the current tree:
 *
 *   git archive 6624e829 | tar -x -C /tmp/legacy-src
 *   ln -s "$PWD/node_modules" /tmp/legacy-src/node_modules
 *   cp tests/fixtures/legacy-returns/generate.ts /tmp/legacy-src/
 *   (cd /tmp/legacy-src && IS_TEST=true ./scripts/runner.sh generate.ts <out.books.db>)
 *
 * Contents (all dated 2026-06-15):
 * - SINV Acme: 2 x 100 + 10% tax; full credit note (plain).
 * - SINV Beta: 4 x 100 + 2 x 50, 10% tax; credit note for 1 x 100 (partial).
 * - SINV Gamma: 2 x 100 + 10% tax; paid 100; full credit note; refund 100
 *   (partly paid).
 * - SINV Epsilon: 2 x 100, 10% item discount, 5.00 invoice discount, 10% tax;
 *   full credit note (discounted).
 * - SINV Zeta: 2 x 100 + 10% tax; full credit note, then cancelled.
 * - PINV Delta: 2 x 100 + 10% tax; full debit note (purchase).
 * - SINV Eta: 1 x 100, no tax, no return (control: must not change).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { parseCalendarDate } from 'utils/dates';

const DATE = parseCalendarDate('2026-06-15');

type Line = {
  item?: string;
  rate: number;
  quantity: number;
  tax?: string;
  itemDiscountPercent?: number;
};

export const LEGACY_COMPANY = {
  logo: null,
  companyName: 'Legacy Returns Co',
  country: 'United States',
  fullname: 'Legacy Tester',
  email: 'legacy@example.com',
  bankName: 'Legacy Bank',
  currency: 'USD',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
  chartOfAccounts: 'Standard Chart of Accounts',
};

async function main() {
  const out = process.argv[2];
  if (!out) {
    throw new Error('usage: generate.ts <out.books.db>');
  }
  if (fs.existsSync(out)) {
    throw new Error(`${out} exists`);
  }

  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  // As the v0.37.0 app does (src/initFyo / server/core): stored as the
  // file's SystemSettings.version, which decides which patches run.
  fyo.store.appVersion = '0.37.0';

  await setupInstance(out, LEGACY_COMPANY, fyo);
  await buildLegacyReturns(fyo);

  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'account', 'debit', 'credit', 'reverted'],
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  for (const r of rows) {
    console.log(
      `${String(r.referenceName)}\t${String(r.account)}\tDr ${fyo
        .pesa(r.debit as string)
        .round(2)}\tCr ${fyo.pesa(r.credit as string).round(2)}${
        r.reverted ? '\treverted' : ''
      }`
    );
  }

  await fyo.close();
}

/**
 * The documents of the fixture, in order. The repair test
 * (backend/patches/tests) builds them again with the current models and
 * compares the two files.
 */
export async function buildLegacyReturns(fyo: Fyo) {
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
  for (const name of ['Widget', 'Gadget']) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        rate: fyo.pesa(100),
        unit: 'Unit',
        for: 'Both',
      })
      .sync();
  }
  for (const name of [
    'Acme',
    'Beta',
    'Gamma',
    'Delta',
    'Epsilon',
    'Zeta',
    'Eta',
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  }
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('enableDiscounting', true);
  await settings.setAndSync('enablePartialPayment', true);

  const invoice = async (
    schemaName: ModelNameEnum.SalesInvoice | ModelNameEnum.PurchaseInvoice,
    party: string,
    lines: Line[],
    extra: Record<string, unknown> = {}
  ) => {
    const isSales = schemaName === ModelNameEnum.SalesInvoice;
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      account: isSales ? 'Debtors' : 'Creditors',
      date: DATE,
      ...extra,
      items: lines.map((l) => ({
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
  };

  const returnOf = async (
    inv: Invoice,
    quantities?: Record<string, number>
  ) => {
    const ret = (await inv.getReturnDoc()) as Invoice;
    ret.date = DATE;
    // task rsn: today's core refuses a new note without a reason (buildFresh
    // runs this on the current tree); 6624e829's models have no such field
    // and ignore it, so the committed fixture is unchanged.
    (ret as unknown as Record<string, unknown>).returnReason =
      'Goods returned (test)';
    if (quantities) {
      for (const row of ret.items ?? []) {
        await row.set('quantity', -quantities[row.item as string]);
      }
    }
    await ret.runFormulas();
    await ret.sync();
    await ret.submit();
    return ret;
  };

  const tax = 'GST 10';
  const s1 = await invoice(ModelNameEnum.SalesInvoice, 'Acme', [
    { rate: 100, quantity: 2, tax },
  ]);
  await returnOf(s1);

  const s2 = await invoice(ModelNameEnum.SalesInvoice, 'Beta', [
    { item: 'Widget', rate: 100, quantity: 4, tax },
    { item: 'Gadget', rate: 50, quantity: 2, tax },
  ]);
  await returnOf(s2, { Widget: 1, Gadget: 0 });

  const s3 = await invoice(ModelNameEnum.SalesInvoice, 'Gamma', [
    { rate: 100, quantity: 2, tax },
  ]);
  const pay = (await s3.getPayment()) as Payment;
  pay.date = DATE;
  await pay.set('paymentAccount', 'Cash');
  await pay.set('amount', fyo.pesa(100));
  await (pay.for as Doc[])[0].set('amount', fyo.pesa(100));
  await pay.sync();
  await pay.submit();
  const cn3 = await returnOf(s3);
  const refund = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: 'Gamma',
    paymentType: 'Pay',
    date: DATE,
    account: 'Cash',
    paymentAccount: 'Debtors',
    paymentMethod: 'Cash',
    amount: fyo.pesa(100),
    referenceType: ModelNameEnum.SalesInvoice,
    for: [
      {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: cn3.name,
        amount: fyo.pesa(100),
      },
    ],
  }) as Payment;
  await refund.sync();
  await refund.submit();

  const s4 = await invoice(
    ModelNameEnum.SalesInvoice,
    'Epsilon',
    [{ rate: 100, quantity: 2, tax, itemDiscountPercent: 10 }],
    { setDiscountAmount: true, discountAmount: fyo.pesa(5) }
  );
  await returnOf(s4);

  const s5 = await invoice(ModelNameEnum.SalesInvoice, 'Zeta', [
    { rate: 100, quantity: 2, tax },
  ]);
  const cn5 = await returnOf(s5);
  await cn5.cancel();

  const p1 = await invoice(ModelNameEnum.PurchaseInvoice, 'Delta', [
    { rate: 100, quantity: 2, tax },
  ]);
  await returnOf(p1);

  await invoice(ModelNameEnum.SalesInvoice, 'Eta', [
    { rate: 100, quantity: 1 },
  ]);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
