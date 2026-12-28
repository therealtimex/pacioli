/**
 * The files for testOldFilesOpen.spec.ts. Made-up company. Not part of any run:
 * it is copied into a checkout of Frappe Books at the version wanted, with
 * stand-ins for electron and electron-store, and run there. That app writes its
 * version into the file at its start; here it is set afterwards.
 *
 * v70, v160 and v190: made by v0.7.0, v0.16.0 and v0.19.0. v201-east: by
 * v0.20.1 with TZ=Asia/Ho_Chi_Minh, where each ledger row got the day before. v042: v0.4.2 can't
 * be run any more, so its file is built: v0.4.2's own tables and columns
 * (models/doctype), with the rows of one made by v0.5.0-beta.0 under the names
 * they had then (customer, supplier, creation, owner, parenttype ...). With
 * India's columns of that version (RegionalChanges.js), an HSN
 * code, a GSTIN, an address and one line of tax.
 *
 * "cut-off": the same file after one start of Pacioli v0.4.74, which ended in
 * the middle of the update.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-var-requires, no-console -- it runs against older versions, whose types differ */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
type Any = any;
const say = (...x: Any[]) => console.log('error TS0', ...x);
async function main() {
  const file = process.argv[2];
  let setup: Any;
  try {
    setup = require('src/setup/setupInstance').default;
  } catch (e: Any) {
    say('SETUP FROM', String(e.message).slice(0, 160));
    setup = require('src/setup/setupInstance.ts').default;
  }
  const fyo: Any = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  } as Any);
  await setup(
    file,
    {
      logo: null,
      companyName: 'Older Files Co (synthetic)',
      country: 'India',
      fullname: 'Sample',
      email: 'sample@example.com',
      bankName: 'Sample Bank',
      currency: 'INR',
      fiscalYearStart: '2022-01-01',
      fiscalYearEnd: '2022-12-31',
      chartOfAccounts: 'India - Chart of Accounts',
    },
    fyo
  );
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
  })) as Any[];
  const named = (t: string) =>
    accounts.find((a) => !a.isGroup && a.accountType === t)?.name;
  const leaf = (r: string) =>
    accounts.find((a) => a.rootType === r && !a.isGroup).name;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Cloth',
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(33.33),
      incomeAccount: leaf('Income'),
      expenseAccount: leaf('Expense'),
    })
    .sync();
  let ok = 0;
  const errs: Record<string, number> = {};
  for (let i = 1; i <= 40; i++)
    for (const s of ['SalesInvoice', 'PurchaseInvoice'])
      try {
        const sale = s === 'SalesInvoice',
          party = `${sale ? 'C' : 'S'}${i}`,
          account = named(sale ? 'Receivable' : 'Payable'),
          cash = named('Cash');
        const date = new Date(
          Date.UTC(2022, i % 12, 1 + (i % 27), (i * 5) % 24, i % 60)
        );
        await fyo.doc
          .getNewDoc('Party', {
            name: party,
            role: sale ? 'Customer' : 'Supplier',
          })
          .sync();
        const doc: Any = fyo.doc.getNewDoc(s, { party, account, date });
        await doc.append('items', {});
        await doc.items[0].set('item', 'Cloth');
        await doc.items[0].set('quantity', i);
        await doc.items[0].set('rate', fyo.pesa(33.33));
        await doc.sync();
        await doc.submit();
        if (i % 3) {
          const n = i % 2 ? doc.baseGrandTotal : fyo.pesa(10);
          const p: Any = fyo.doc.getNewDoc('Payment', {
            party,
            date,
            paymentType: sale ? 'Receive' : 'Pay',
            account: sale ? account : cash,
            paymentAccount: sale ? cash : account,
            paymentMethod: 'Cash',
            amount: n,
            for: [{ referenceType: s, referenceName: doc.name, amount: n }],
          });
          await p.sync();
          await p.submit();
          if (i % 7 === 0) await p.cancel();
        }
        ok++;
      } catch (e: Any) {
        const m = String(e?.message ?? e).slice(0, 140);
        errs[m] = (errs[m] ?? 0) + 1;
      }
  try {
    const j: Any = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: new Date('2022-05-05T21:30:00Z'),
    });
    await j.append('accounts', {
      account: named('Cash'),
      debit: fyo.pesa(500),
      credit: fyo.pesa(0),
    });
    await j.append('accounts', {
      account: leaf('Income'),
      debit: fyo.pesa(0),
      credit: fyo.pesa(500),
    });
    await j.sync();
    await j.submit();
    ok++;
  } catch (e: Any) {
    errs['JE ' + String(e?.message).slice(0, 140)] = 1;
  }
  await fyo.doc.getDoc('SystemSettings').then((d: Any) => d);
  say('MADE', ok, 'of 81', JSON.stringify(errs));
  await fyo.close();
  say('FINISHED');
}
main().catch((e) => {
  say('FAILED', String(e?.stack ?? e).slice(0, 700));
  process.exit(1);
});
