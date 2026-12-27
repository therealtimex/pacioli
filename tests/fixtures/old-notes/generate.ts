/**
 * Builds the files of models/posting/tests/testNoteTotal413.spec.ts: a made-up
 * company in India whose credit and debit notes a released Frappe Books made,
 * with the totals that it worked out itself (issue 413).
 *
 * It must run against that program, not the current tree. For v0.31.0
 * (81333cd4) and v0.37.0 (8a4ae666):
 *
 *   git archive 81333cd4 | tar -x -C /tmp/old
 *   ln -s "$PWD/node_modules" /tmp/old/node_modules
 *   cp tests/fixtures/old-notes/generate.ts /tmp/old/
 *   (cd /tmp/old && IS_TEST=true TS_NODE_TRANSPILE_ONLY=1 \
 *     ./scripts/runner.sh generate.ts v031.books.db v031)
 *   gzip -9n v031.books.db
 *
 * Each case has a party of its own, named after it: an invoice for 4 pieces at
 * 100.00, and a note for one of them.
 */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-var-requires */
type Any = any;

const TEN = { setDiscountAmount: true, discountAmount: 10 };
const CASES: Record<string, Record<string, Any>> = {
  v031: {
    'two taxes': { tax: 'TWO' },
    'three taxes': { tax: 'THREE' },
    'two taxes, 10 off': { tax: 'TWO', whole: TEN },
    'one tax, 10 off': { tax: 'ONE', whole: TEN },
    'three taxes, 10 off': { tax: 'THREE', whole: TEN },
    'one tax': { tax: 'ONE' },
    'changed by hand': { tax: 'ONE' },
    dollars: { tax: 'TWO', rate: 83.21 },
    cancelled: { tax: 'TWO', cancel: true },
    'paid and refunded': { tax: 'TWO', paid: 472, refund: 100 },
    'paid the rest': { tax: 'TWO', paidAfter: 372 },
    supplier: { tax: 'TWO', schema: 'PurchaseInvoice' },
    'supplier, 10 off': { tax: 'ONE', whole: TEN, schema: 'PurchaseInvoice' },
  },
  // A file of its own, made as v031: v031-more.books.db.
  'v031-more': {
    'wrong way, too high': { tax: 'TWO', whole: { discountPercent: 20 } },
    'supplier, wrong way, too high': {
      tax: 'TWO',
      whole: { discountPercent: 20 },
      schema: 'PurchaseInvoice',
    },
    'wrong way, too high, paid': {
      tax: 'TWO',
      whole: { discountPercent: 20 },
      paidAfter: 272,
    },
    'dollars, wrong way, too high': {
      tax: 'TWO',
      whole: { discountPercent: 20 },
      rate: 83.21,
    },
    // 5% of 100.00 off the line, and as much off the whole.
    'discounts of the same cent': {
      tax: 'ONE',
      whole: { setDiscountAmount: true, discountAmount: 5 },
      line: { itemDiscountPercent: 5 },
    },
    'none on the invoice': { tax: 'ONE' },
  },
  v037: {
    'two taxes': { tax: 'TWO' },
    'two percentages': {
      tax: 'ONE',
      whole: { discountPercent: 5 },
      line: { itemDiscountPercent: 10 },
    },
    'fixed and a percentage': {
      tax: 'ONE',
      whole: { discountPercent: 5 },
      line: { setItemDiscountAmount: true, itemDiscountAmount: 2 },
    },
  },
};

async function main() {
  const [, , file, version] = process.argv;
  const setup = require('src/setup/setupInstance').default;
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  } as Any);
  const options = {
    logo: null,
    companyName: 'Old Notes Co (synthetic)',
    country: 'India',
    fullname: 'Test',
    email: 'test@example.com',
    bankName: 'Test Bank',
    currency: 'INR',
    fiscalYearStart: '2025-04-01',
    fiscalYearEnd: '2026-03-31',
    chartOfAccounts: 'India - Chart of Accounts',
  };
  await setup(file, options, fyo);

  const make = async (schemaName: string, values: Any) => {
    const doc: Any = fyo.doc.getNewDoc(schemaName, values);
    await doc.sync();
    return doc;
  };
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
  })) as Any[];
  const named = (test: (account: Any) => boolean) =>
    accounts.filter((a) => !a.isGroup && test(a)).map((a) => a.name as string);
  const income = named((a) => a.rootType === 'Income');
  const taxes = named((a) => a.accountType === 'Tax');
  const cash = named((a) => a.accountType === 'Cash')[0];
  const rates = { ONE: [7.25], TWO: [9, 9], THREE: [9, 9, 1] };
  for (const [name, of] of Object.entries(rates)) {
    const details = of.map((rate, i) => ({ account: taxes[i], rate }));
    await make('Tax', { name, details });
  }
  await make('Item', {
    name: 'Cloth',
    for: 'Both',
    itemType: 'Service',
    rate: fyo.pesa(100),
    incomeAccount: income[0],
    expenseAccount: named((a) => a.rootType === 'Expense')[0],
  });
  await (fyo.singles.AccountingSettings as Any).setAndSync({
    enableDiscounting: true,
    discountAccount: income[1],
    enableInvoiceReturns: true,
  });

  const money = (values: Any = {}) =>
    Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        key.endsWith('Amount') && typeof value === 'number'
          ? fyo.pesa(value)
          : value,
      ])
    );
  for (const [party, its] of Object.entries(CASES[version])) {
    const schemaName = its.schema ?? 'SalesInvoice';
    const sale = schemaName === 'SalesInvoice';
    const type = sale ? 'Receivable' : 'Payable';
    const account = named((a) => a.accountType === type)[0];
    const currency = its.rate ? { currency: 'USD' } : {};
    const role = sale ? 'Customer' : 'Supplier';
    await make('Party', { name: party, role, ...currency });
    const post = async (doc: Any) => {
      await doc.runFormulas();
      await doc.sync();
      await doc.submit();
      return doc;
    };
    const pay = (name: string, amount: number, into: boolean) =>
      post(
        fyo.doc.getNewDoc('Payment', {
          party,
          date: new Date('2025-12-05T00:00:00'),
          paymentType: into ? 'Receive' : 'Pay',
          paymentMethod: 'Cash',
          account: into ? account : cash,
          paymentAccount: into ? cash : account,
          amount: fyo.pesa(amount),
          for: [
            {
              referenceType: schemaName,
              referenceName: name,
              amount: fyo.pesa(amount),
            },
          ],
        })
      );
    const cloth = { item: 'Cloth', quantity: 4, rate: fyo.pesa(100) };
    const invoice = await post(
      fyo.doc.getNewDoc(schemaName, {
        party,
        account,
        date: new Date('2025-11-03T00:00:00'),
        ...currency,
        ...(its.rate ? { exchangeRate: its.rate } : {}),
        ...money(its.whole),
        items: [{ ...cloth, tax: its.tax, ...money(its.line) }],
      })
    );
    if (its.paid) await pay(invoice.name, its.paid, sale);
    const stored = (await fyo.doc.getDoc(schemaName, invoice.name)) as Any;
    const note = await stored.getReturnDoc();
    note.date = new Date('2025-12-01T00:00:00');
    await note.items[0].set('quantity', -1);
    await note.items[0].set('rate', fyo.pesa(100));
    await post(note);
    if (its.paidAfter) await pay(invoice.name, its.paidAfter, sale);
    if (its.refund) await pay(note.name, its.refund, !sale);
    if (its.cancel) {
      await ((await fyo.doc.getDoc(schemaName, note.name)) as Any).cancel();
    }
    // eslint-disable-next-line no-console
    console.log(party, invoice.grandTotal.float, note.grandTotal.float);
  }
  await fyo.close();
}

main().then(
  () => process.exit(0),
  (error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  }
);
