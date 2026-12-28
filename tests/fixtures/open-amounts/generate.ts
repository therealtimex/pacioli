/* eslint-disable */
/**
 * Made-up companies (rule 9) by old versions of Frappe Books, for issue 416:
 * invoices that show another amount open than is owed. v120, v212, v310 and
 * v370 were made by v0.12.0, v0.21.2, v0.31.0 and v0.37.0: this script, run in
 * a checkout of that version as ../old-files/generate.ts says.
 *
 *   node -r ts-node/register -r tsconfig-paths/register generate.ts <file>
 *
 * v310-held is by v0.31.0 with `held` after <file>, for issue 420: its tax waits
 * on CGST and SGST for the payment, which moves it to IGST. v310-together is by
 * v0.31.0 too, with `together` instead: payments for several invoices at once.
 *
 * Each case has a customer or supplier of its own, named after it. It is paid
 * in the same session, as the wrong amount was only in memory.
 */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';

type Any = any;
const DATE = new Date('2026-10-05T12:00:00');
const BEFORE = { discountAfterTax: false, discountPercent: 7.5 };
const AFTER = { discountAfterTax: true, discountPercent: 7.5 };
const LINE = { itemDiscountPercent: 12.5 };

async function main(file: string, held: boolean, together: boolean) {
  const fyo: Any = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  } as Any);
  await require('src/setup/setupInstance').default(
    file,
    {
      logo: null,
      companyName: 'Open Amounts Co (synthetic)',
      country: 'India',
      fullname: 'Sample',
      email: 'sample@example.com',
      bankName: 'Sample Bank',
      currency: 'INR',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'India - Chart of Accounts',
    },
    fyo
  );
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType', 'parentAccount'],
  })) as Any[];
  const of = (type: string) =>
    accounts.find((a) => !a.isGroup && a.accountType === type).name;
  const under = (root: string, group = false) =>
    accounts.find(
      (a) =>
        a.rootType === root &&
        Boolean(a.isGroup) === group &&
        !(group && a.parentAccount)
    ).name;
  const make = (schema: string, values: object) =>
    fyo.doc.getNewDoc(schema, values).sync();
  await make('Account', {
    name: 'Sample Discounts',
    rootType: 'Income',
    parentAccount: under('Income', true),
  });
  await make('Tax', {
    name: 'GST X',
    details: ['CGST', 'SGST'].map((account) => ({
      account,
      rate: 5,
      ...(held ? { payment_account: 'IGST' } : {}),
    })),
  });
  for (const [name, rate, tax] of [
    ['Cloth', 33.33, 'GST X'],
    ['Cloth USD', 2773.3893, 'GST X'],
    ['Cloth untaxed', 33.33, undefined],
  ] as const)
    await make('Item', {
      name,
      tax,
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(rate),
      incomeAccount: under('Income'),
      expenseAccount: under('Expense'),
    });
  const settings = fyo.singles.AccountingSettings;
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: 'Sample Discounts',
  });
  if (settings.schema.fields.some((f: Any) => f.fieldname.includes('Partial')))
    await settings.setAndSync('enablePartialPayment', true);

  const quotes = Boolean(fyo.schemaMap.SalesQuote);
  const fill = async (doc: Any, values: Record<string, unknown>) => {
    for (const [field, value] of Object.entries(values))
      await doc.set(field, value);
  };
  const entered = async (
    schema: string,
    party: string,
    head: object,
    line: object,
    item: string
  ) => {
    const doc: Any = fyo.doc.getNewDoc(schema);
    await fill(doc, { party, date: DATE });
    if (item === 'Cloth USD')
      await fill(doc, { currency: 'USD', exchangeRate: 83.21 });
    await fill(doc, { ...head });
    await doc.append('items', {});
    await fill(doc.items[0], { item, quantity: 7, ...line });
    await doc.sync();
    return doc;
  };
  /**
   * Invoices of one party, each payment for all of them, for sales and bills
   * alike. `Cloth Y` has a tax on accounts of its own.
   */
  const several = async () => {
    const { parentAccount } = accounts.find((a) => a.name === 'CGST');
    for (const name of ['Held Y', 'Due Y'])
      await make('Account', {
        name,
        rootType: 'Liability',
        accountType: 'Tax',
        parentAccount,
      });
    await make('Tax', {
      name: 'GST Y',
      details: [{ account: 'Held Y', rate: 8, payment_account: 'Due Y' }],
    });
    await make('Item', {
      name: 'Cloth Y',
      tax: 'GST Y',
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(33.33),
      incomeAccount: under('Income'),
      expenseAccount: under('Expense'),
    });
    const two = ['Cloth', 'Cloth'];
    for (const bill of [false, true])
      for (const [what, items, payments] of [
        ['two', two, [[1000, 1000]]],
        ['three', [...two, 'Cloth'], [[500, 700, 900]]],
        ['mixed', ['Cloth', 'Cloth untaxed', 'Cloth Y'], [[1000, 1000, 1000]]],
        [
          'twice',
          two,
          [
            [1000, 1000],
            [500, 500],
          ],
        ],
        [
          'twice more',
          two,
          [
            [1000, 1000],
            [500, 500],
          ],
        ],
        ['returned', two, [[1000, 1000]]],
        ['cancelled', two, [[1000, 1000]]],
        ['shares', two, [[1000, 1000]]],
        ['corrected', two, [[1000, 1000]]],
        [
          'dollars',
          ['Cloth USD', 'Cloth USD'],
          [
            [4321.09, 4321.09],
            [100, 100],
          ],
        ],
      ] as [string, string[], number[][]][]) {
        const schema = bill ? 'PurchaseInvoice' : 'SalesInvoice';
        const party = `${bill ? 'bills' : 'sales'} ${what}`;
        await make('Party', {
          name: party,
          role: bill ? 'Supplier' : 'Customer',
          ...(what === 'dollars' ? { currency: 'USD' } : {}),
        });
        const docs: Any[] = [];
        for (const item of items) {
          const quantity = item === 'Cloth USD' ? 7 : 100;
          const doc = await entered(schema, party, {}, { quantity }, item);
          await doc.submit();
          docs.push(doc);
        }
        const [account, cash] = [
          of(bill ? 'Payable' : 'Receivable'),
          of('Cash'),
        ];
        for (const sums of payments) {
          const payment: Any = fyo.doc.getNewDoc('Payment', {
            party,
            date: DATE,
            paymentType: bill ? 'Pay' : 'Receive',
            account: bill ? cash : account,
            paymentAccount: bill ? account : cash,
            amount: fyo.pesa(sums.reduce((a, b) => a + b)),
            for: docs.map((doc, i) => ({
              referenceType: schema,
              referenceName: doc.name,
              amount: fyo.pesa(sums[i]),
            })),
          });
          await payment.set('paymentMethod', 'Cash');
          await payment.sync();
          await payment.submit();
        }
      }
  };
  const parties = new Set<string>();

  /** One invoice, from a quote where there are quotes, else a copy. */
  const invoice = async (
    party: string,
    head: object,
    paid: number[],
    more: {
      bill?: boolean;
      line?: object;
      item?: string;
      typed?: boolean;
      cancel?: boolean;
    } = {}
  ) => {
    const { bill = false, line = {}, item = 'Cloth', typed = false } = more;
    const schema = bill ? 'PurchaseInvoice' : 'SalesInvoice';
    if (!parties.has(party))
      await make('Party', {
        name: party,
        role: bill ? 'Supplier' : 'Customer',
      });
    parties.add(party);
    const quote = quotes && !bill && !typed;
    let doc = await entered(
      quote ? 'SalesQuote' : schema,
      party,
      head,
      line,
      item
    );
    if (quote) {
      await doc.submit();
      doc = await doc.getInvoice();
      await doc.sync();
    } else if (!typed) {
      doc = doc.duplicate();
      await doc.sync();
    }
    await doc.submit();
    const [account, cash] = [of(bill ? 'Payable' : 'Receivable'), of('Cash')];
    for (const sum of paid) {
      // 0: all that Frappe Books proposes.
      const amount = sum ? fyo.pesa(sum) : doc.outstandingAmount;
      const payment: Any = fyo.doc.getNewDoc('Payment', {
        party,
        date: DATE,
        paymentType: bill ? 'Pay' : 'Receive',
        account: bill ? cash : account,
        paymentAccount: bill ? account : cash,
        amount,
        for: [{ referenceType: schema, referenceName: doc.name, amount }],
      });
      await payment.set('paymentMethod', 'Cash');
      await payment.sync();
      await payment.submit();
      if (more.cancel) await payment.cancel();
    }
  };

  if (together) {
    await several();
    return await fyo.close();
  }
  // Several alike: each is used for something else in Pacioli afterwards.
  for (const n of [1, 2, 3, 4, 5, 6])
    await invoice(`part ${n}`, BEFORE, [61.27]);
  await invoice('paid as proposed', BEFORE, [0]);
  await invoice('cancelled payment', BEFORE, [61.27], { cancel: true });
  await invoice('two payments', AFTER, [61.27, 20.03]);
  await invoice('line and after tax', AFTER, [61.27], { line: LINE });
  await invoice('line', { discountAfterTax: false }, [61.27], { line: LINE });
  await invoice('no discount', {}, [61.27]);
  await invoice('no discount, as proposed', {}, [0]);
  await invoice('untaxed', BEFORE, [61.27], { item: 'Cloth untaxed' });
  await invoice('dollars', BEFORE, [4321.09], { item: 'Cloth USD' });
  await invoice('typed', BEFORE, [61.27], { typed: true });
  await invoice('bill', BEFORE, [61.27], { bill: true });
  await invoice('bill after tax', AFTER, [61.27], { bill: true });
  await invoice('bill typed', BEFORE, [61.27], { bill: true, typed: true });
  // One party with two of them.
  await invoice('two invoices', {}, [61.27]);
  await invoice('two invoices', AFTER, [61.27]);
  await fyo.close();
}

const kind = process.argv[3];
main(process.argv[2], !!kind, kind === 'together').then(
  () => console.log('error TS0 FINISHED'),
  (error) => {
    console.log('error TS0 FAILED', String(error?.stack ?? error));
    process.exit(1);
  }
);
