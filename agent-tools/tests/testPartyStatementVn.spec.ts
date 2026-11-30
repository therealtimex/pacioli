/**
 * #45 on a Vietnam company (TT133, VND, no minor unit): a customer's
 * statement closing balance equals its ledger balance on 131 exactly, and
 * the ageing adds up to it. Odd amounts, so a rounding slip would show.
 * Synthetic VND company (vnFixture); documents posted through the models.
 */
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { dateFromISO, ledgerDateToISO } from '../money';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const docs: Record<string, Doc> = {};

async function sale(date: string, rate: number) {
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Hàng Mẫu',
    date: dateFromISO(date),
    account: accountName('131'),
  }) as Invoice;
  await doc.append('items', {
    item: 'Dịch Vụ Mẫu',
    quantity: 1,
    rate: fyo.pesa(rate),
  });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

test('Vietnam: invoices and a partial payment', async (t) => {
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePartialPayment: true,
  });
  await fyo.doc
    .getNewDoc('Party', { name: 'Khách Hàng Mẫu', role: 'Customer' })
    .sync();
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  const expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch Vụ Mẫu',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
    })
    .sync();
  docs.A = await sale('2026-04-03', 1234567);
  docs.B = await sale('2026-05-17', 765433);
  const pay = fyo.doc.getNewDoc('Payment', {
    party: 'Khách Hàng Mẫu',
    paymentType: 'Receive',
    date: dateFromISO('2026-05-20'),
    account: accountName('131'),
    paymentAccount: accountName('1111'),
    paymentMethod: 'Cash',
    amount: fyo.pesa(987654),
  });
  await pay.append('for', {
    referenceType: 'SalesInvoice',
    referenceName: docs.A.name,
    amount: fyo.pesa(987654),
  });
  await pay.sync();
  await pay.submit();
  t.pass('posted');
});

test('the closing balance is the 131 ledger balance, to the đồng; the ageing adds up', async (t) => {
  const st = await read('get_party_statement', {
    party: 'Khách Hàng Mẫu',
    fromDate: '2026-05-01',
    toDate: '2026-06-30',
  });
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: {
      party: 'Khách Hàng Mẫu',
      reverted: false,
      account: accountName('131'),
    },
  })) as Any[];
  const ledger = rows
    .filter((r) => (ledgerDateToISO(r.date) ?? '') <= '2026-06-30')
    .reduce((a, r) => a.add(r.debit ?? 0).sub(r.credit ?? 0), fyo.pesa(0));
  t.deepEqual(
    [st.opening, st.closing],
    ['1234567.00', '1012346.00'],
    'opening 1 234 567; closing 1 234 567 + 765 433 − 987 654 = 1 012 346'
  );
  t.ok(
    ledger.eq(fyo.pesa(st.closing)),
    `= the ledger balance on 131 (${ledger.float})`
  );
  t.deepEqual(
    [
      st.ageing.items.map((i: Any) => [
        i.name,
        i.daysOverdue,
        i.bucket,
        i.outstanding,
      ]),
      st.ageing.total,
      st.ageing.difference,
    ],
    [
      [
        [docs.A.name, 88, '61-90', '246913.00'],
        [docs.B.name, 44, '31-60', '765433.00'],
      ],
      '1012346.00',
      '0.00',
    ],
    'A: 246 913 left, 88 days; B: 44 days; the total is the closing balance'
  );
});

closeTestFyo(fyo, __filename);
