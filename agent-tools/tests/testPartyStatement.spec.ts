/**
 * #45: a party's statement and ageing, and the overdue list (read-only).
 * Documents are posted through the models directly (no posting gate on
 * this test Fyo); the statement only reads the ledger. Synthetic US company.
 *
 * Customer Acme (fiscal year 2026):
 *   INV1 01-10  1000.00   paid 600 on 02-15, 400 on 04-10 (after `to`)
 *   INV2 01-31   500.00   credit note 100 on 02-20 → 400
 *   INV4 02-01   250.00   cancelled: gone
 *   INV5 02-28   150.00   31 days at 03-31 (the 31-day boundary)
 *   INV3 03-01   300.00   30 days at 03-31
 *   INV6 03-31    50.00   not yet due
 *   PAY2 03-05   200.00   received on account
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { ledgerDateToISO } from '../money';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const TOKEN = 'test-approver-token-party-statement-1';
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const day = (d: string) => new Date(`${d}T00:00:00`);
async function invoice(
  schemaName: string,
  party: string,
  date: string,
  qty: number,
  extra: Record<string, unknown> = {}
) {
  const doc = fyo.doc.getNewDoc(schemaName, {
    party,
    date: day(date),
    account: schemaName === 'SalesInvoice' ? 'Debtors' : 'Creditors',
    ...extra,
  }) as Invoice;
  await doc.append('items', {
    item: 'Widget',
    quantity: qty,
    rate: fyo.pesa(100),
  });
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}
async function payment(
  party: string,
  type: 'Receive' | 'Pay',
  date: string,
  amount: number,
  against?: Doc
) {
  const doc = fyo.doc.getNewDoc('Payment', {
    party,
    paymentType: type,
    date: day(date),
    account: type === 'Receive' ? 'Debtors' : 'Cash',
    paymentAccount: type === 'Receive' ? 'Cash' : 'Creditors',
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
  });
  if (against) {
    await doc.append('for', {
      referenceType: against.schemaName,
      referenceName: against.name,
      amount: fyo.pesa(amount),
    });
  }
  await doc.sync();
  await doc.submit();
  return doc;
}
/** The party's ledger balance on its control accounts as at `to`, independently. */
async function ledgerBalance(
  party: string,
  type: 'Receivable' | 'Payable',
  to: string
) {
  const accounts = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: type, isGroup: false },
    })) as Any[]
  ).map((a) => a.name);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: { party, reverted: false, account: ['in', accounts] },
  })) as Any[];
  return rows
    .filter((r) => (ledgerDateToISO(r.date) ?? '') <= to)
    .reduce(
      (a, r) =>
        type === 'Receivable'
          ? a.add(r.debit ?? 0).sub(r.credit ?? 0)
          : a.add(r.credit ?? 0).sub(r.debit ?? 0),
      fyo.pesa(0)
    );
}

const docs: Record<string, Doc> = {};

test('setup: a US company, Acme (customer), Parts Co (supplier), EuroCo (EUR customer)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Statement Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await fyo.singles.AccountingSettings?.setAndSync({
    enablePartialPayment: true,
  });
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Widget',
      rate: 100,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
    })
    .sync();
  await fyo.doc.getNewDoc('Party', { name: 'Acme', role: 'Customer' }).sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'Parts Co', role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc('Party', { name: 'EuroCo', role: 'Customer', currency: 'EUR' })
    .sync();
  await fyo.doc.getNewDoc('Party', { name: 'Both Ways', role: 'Both' }).sync();

  docs.INV1 = await invoice('SalesInvoice', 'Acme', '2026-01-10', 10);
  docs.INV2 = await invoice('SalesInvoice', 'Acme', '2026-01-31', 5);
  docs.INV4 = await invoice('SalesInvoice', 'Acme', '2026-02-01', 2.5);
  await (docs.INV4 as Any).cancel();
  docs.PAY1 = await payment('Acme', 'Receive', '2026-02-15', 600, docs.INV1);
  const ret = (withReturnReason(await (docs.INV2 as Invoice).getReturnDoc())) as Invoice;
  await ret.set('date', day('2026-02-20'));
  await (ret.items as Doc[])[0].set('quantity', -1);
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  docs.CN1 = ret;
  docs.INV5 = await invoice('SalesInvoice', 'Acme', '2026-02-28', 1.5);
  docs.INV3 = await invoice('SalesInvoice', 'Acme', '2026-03-01', 3);
  docs.PAY2 = await payment('Acme', 'Receive', '2026-03-05', 200);
  docs.INV6 = await invoice('SalesInvoice', 'Acme', '2026-03-31', 0.5);
  docs.PAY3 = await payment('Acme', 'Receive', '2026-04-10', 400, docs.INV1);

  docs.PINV = await invoice('PurchaseInvoice', 'Parts Co', '2026-02-05', 8);
  docs.PPAY = await payment('Parts Co', 'Pay', '2026-03-10', 300, docs.PINV);
  docs.EUR = await invoice('SalesInvoice', 'EuroCo', '2026-03-02', 1, {
    currency: 'EUR',
    exchangeRate: 1.1,
  });
  t.pass('posted');
});

test('statement: opening, each document with a running balance, closing = the ledger', async (t) => {
  const st = await read('get_party_statement', {
    party: 'Acme',
    fromDate: '2026-02-01',
    toDate: '2026-03-31',
  });
  t.equal(st.opening, '1500.00', 'opening at 01-31: INV1 1000 + INV2 500');
  t.deepEqual(
    st.lines.map((l: Any) => [l.date, l.kind, l.name, l.amount, l.balance]),
    [
      ['2026-02-15', 'Receive', docs.PAY1.name, '-600.00', '900.00'],
      ['2026-02-20', 'Credit note', docs.CN1.name, '-100.00', '800.00'],
      ['2026-02-28', 'Invoice', docs.INV5.name, '150.00', '950.00'],
      ['2026-03-01', 'Invoice', docs.INV3.name, '300.00', '1250.00'],
      ['2026-03-05', 'Receive', docs.PAY2.name, '-200.00', '1050.00'],
      ['2026-03-31', 'Invoice', docs.INV6.name, '50.00', '1100.00'],
    ],
    'the lines: the cancelled INV4 is not there, the 04-10 payment is after toDate'
  );
  t.equal(st.closing, '1100.00', 'closing at 03-31');
  t.ok(
    (await ledgerBalance('Acme', 'Receivable', '2026-03-31')).eq(
      fyo.pesa(st.closing)
    ),
    'closing = the ledger balance on the receivable accounts, exactly'
  );
});

test('ageing as at toDate: by days overdue, on account, adding up to the closing balance', async (t) => {
  const st = await read('get_party_statement', {
    party: 'Acme',
    fromDate: '2026-02-01',
    toDate: '2026-03-31',
  });
  const ag = st.ageing;
  t.deepEqual(
    ag.items.map((i: Any) => [i.name, i.daysOverdue, i.bucket, i.outstanding]),
    [
      [docs.INV1.name, 80, '61-90', '400.00'],
      [docs.INV2.name, 59, '31-60', '400.00'],
      [docs.INV5.name, 31, '31-60', '150.00'],
      [docs.INV3.name, 30, '1-30', '300.00'],
      [docs.PAY2.name, 0, 'onAccount', '-200.00'],
      [docs.INV6.name, 0, 'notDue', '50.00'],
    ],
    'INV1 400 (600 paid by 03-31; the 04-10 payment does not count), INV2 400 after the credit note, 02-28 is 31 days (31-60), 03-01 is 30 (1-30), the payment on account'
  );
  t.deepEqual(
    [ag.buckets, ag.onAccount, ag.total, ag.difference],
    [
      {
        notDue: '50.00',
        '1-30': '300.00',
        '31-60': '550.00',
        '61-90': '400.00',
        over90: '0.00',
      },
      '-200.00',
      '1100.00',
      '0.00',
    ],
    'buckets + on account = 1100.00 = the closing balance'
  );
  const later = await read('get_party_statement', {
    party: 'Acme',
    fromDate: '2026-04-01',
    toDate: '2026-04-30',
  });
  t.deepEqual(
    [
      later.closing,
      later.ageing.items.find((i: Any) => i.name === docs.INV1.name),
    ],
    ['700.00', undefined],
    'at 04-30 the second payment settles INV1'
  );
});

test('a supplier, a foreign invoice, a party in both roles', async (t) => {
  const sup = await read('get_party_statement', {
    party: 'Parts Co',
    fromDate: '2026-01-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    [
      sup.side,
      sup.lines.map((l: Any) => [l.kind, l.amount, l.balance]),
      sup.closing,
      sup.ageing.items.map((i: Any) => [i.bucket, i.outstanding]),
    ],
    [
      'payable',
      [
        ['Invoice', '800.00', '800.00'],
        ['Pay', '-300.00', '500.00'],
      ],
      '500.00',
      [['31-60', '500.00']],
    ],
    'payable: the bill raises what is owed, the payment lowers it; 500 left, 54 days'
  );
  t.ok(
    (await ledgerBalance('Parts Co', 'Payable', '2026-03-31')).eq(
      fyo.pesa(sup.closing)
    ),
    'closing = the payable ledger balance'
  );

  const eur = await read('get_party_statement', {
    party: 'EuroCo',
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    [eur.lines[0].amount, eur.lines[0].foreign, eur.closing],
    ['110.00', { currency: 'EUR', amount: '100.00' }, '110.00'],
    'a foreign invoice: 110.00 in USD, with its EUR 100.00 beside'
  );
  t.ok(
    (await ledgerBalance('EuroCo', 'Receivable', '2026-03-31')).eq(
      fyo.pesa(eur.closing)
    ),
    'closing = the ledger'
  );

  let err: Any = null;
  try {
    await read('get_party_statement', {
      party: 'Both Ways',
      fromDate: '2026-01-01',
      toDate: '2026-03-31',
    });
  } catch (e) {
    err = e;
  }
  t.ok(
    err && JSON.stringify(err.details).includes('side'),
    'a party in both roles needs side'
  );
});

test('list_overdue, the views and the CSV', async (t) => {
  const all = await read('list_overdue', { asOf: '2026-03-31' });
  const acme = all.parties.find((p: Any) => p.party === 'Acme');
  t.deepEqual(
    acme.items.map((i: Any) => [i.name, i.daysOverdue, i.outstanding]),
    [
      [docs.INV1.name, 80, '400.00'],
      [docs.INV2.name, 59, '400.00'],
      [docs.INV5.name, 31, '150.00'],
      [docs.INV3.name, 30, '300.00'],
    ],
    'Acme: four overdue (INV6 is not yet due), as at 03-31'
  );
  t.equal(acme.total, '1250.00', 'total overdue');
  const min31 = await read('list_overdue', {
    asOf: '2026-03-31',
    minDaysOverdue: 31,
  });
  t.deepEqual(
    min31.parties
      .find((p: Any) => p.party === 'Acme')
      .items.map((i: Any) => i.daysOverdue),
    [80, 59, 31],
    'minDaysOverdue 31: the 30-day one drops'
  );
  t.notOk(
    all.parties.some((p: Any) => p.party === 'Parts Co'),
    'suppliers only with side payable'
  );

  const view = (route: Any, query: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route,
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    );
  const vs = await view('party-statement', {
    party: 'Acme',
    from: '2026-02-01',
    to: '2026-03-31',
  });
  t.deepEqual(
    [vs.status, (vs.payload as Any).partyStatement.closing],
    [200, '1100.00'],
    'the statement view'
  );
  const csv = await view('party-statement', {
    party: 'Acme',
    from: '2026-02-01',
    to: '2026-03-31',
    format: 'csv',
  });
  const text = (csv.payload as Any).partyStatement.csv as string;
  t.ok(
    text.startsWith(
      'date,kind,document,against,amount,balance,currency,documentAmount\n2026-02-01,Opening balance,,,,1500.00,,'
    ) &&
      text.includes('2026-03-31,Closing balance,,,,1100.00,,') &&
      text.includes(
        '2026-03-31,50.00,300.00,550.00,400.00,0.00,-200.00,1100.00'
      ),
    'the CSV: opening, lines, closing, then the ageing'
  );
  const vo = await view('overdue', {
    asOf: '2026-03-31',
    minDaysOverdue: '31',
  });
  t.deepEqual(
    [vo.status, (vo.payload as Any).overdue.minDaysOverdue],
    [200, 31],
    'the overdue view'
  );
});

test('verifier-2 r57: a deposit before its invoice; one journal entry settling two; a revaluation moving a foreign invoice', async (t) => {
  // F2: paid on 03-22 for an invoice issued 03-25.
  await fyo.doc
    .getNewDoc('Party', { name: 'Deposit Co', role: 'Customer' })
    .sync();
  const invD = await invoice('SalesInvoice', 'Deposit Co', '2026-03-25', 0.7);
  const payD = await payment('Deposit Co', 'Receive', '2026-03-22', 70, invD);
  const items = async (party: string, toDate: string) =>
    (
      await read('get_party_statement', {
        party,
        fromDate: '2026-03-01',
        toDate,
      })
    ).ageing.items.map((i: Any) => [i.name, i.bucket, i.outstanding]);
  t.deepEqual(
    await items('Deposit Co', '2026-03-23'),
    [[payD.name, 'onAccount', '-70.00']],
    'before the invoice: the deposit is on account'
  );
  t.deepEqual(
    await items('Deposit Co', '2026-03-31'),
    [],
    'once the invoice is issued, the deposit settles it: nothing open'
  );
  const overdue = await read('list_overdue', { asOf: '2026-04-30' });
  t.notOk(
    overdue.parties.some((p: Any) => p.party === 'Deposit Co'),
    'not in the overdue list'
  );

  // verifier-2 r59: a settlement journal entry dated before the invoice
  // it names waits on account the same way.
  await fyo.doc
    .getNewDoc('Party', { name: 'Early JE Co', role: 'Customer' })
    .sync();
  const invE = await invoice('SalesInvoice', 'Early JE Co', '2026-03-26', 0.5);
  const jeE = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day('2026-03-24'),
  });
  await jeE.append('accounts', { account: 'Cash', debit: fyo.pesa(50) });
  await jeE.append('accounts', {
    account: 'Debtors',
    party: 'Early JE Co',
    credit: fyo.pesa(50),
    referenceType: 'SalesInvoice',
    referenceName: invE.name,
  });
  await jeE.sync();
  await jeE.submit();
  t.deepEqual(
    await items('Early JE Co', '2026-03-25'),
    [[jeE.name, 'onAccount', '-50.00']],
    'a JE dated before its invoice: on account until the invoice'
  );
  t.deepEqual(
    await items('Early JE Co', '2026-03-31'),
    [],
    'then it settles the invoice: nothing open'
  );

  // F3: one journal entry settling two invoices.
  await fyo.doc
    .getNewDoc('Party', { name: 'Two Bills Co', role: 'Customer' })
    .sync();
  const a = await invoice('SalesInvoice', 'Two Bills Co', '2026-03-01', 1.5);
  const b = await invoice('SalesInvoice', 'Two Bills Co', '2026-03-02', 3);
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: day('2026-03-28'),
  });
  await je.append('accounts', { account: 'Cash', debit: fyo.pesa(450) });
  for (const [inv, amount] of [
    [a, 150],
    [b, 300],
  ] as [Doc, number][]) {
    await je.append('accounts', {
      account: 'Debtors',
      party: 'Two Bills Co',
      credit: fyo.pesa(amount),
      referenceType: 'SalesInvoice',
      referenceName: inv.name,
    });
  }
  await je.sync();
  await je.submit();
  const two = await read('get_party_statement', {
    party: 'Two Bills Co',
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    [
      two.lines
        .filter((l: Any) => l.kind === 'Journal')
        .map((l: Any) => [l.name, l.against, l.amount]),
      two.ageing.items,
      two.closing,
    ],
    [
      [
        [je.name, a.name, '-150.00'],
        [je.name, b.name, '-300.00'],
      ],
      [],
      '0.00',
    ],
    'one line per invoice settled; both leave the ageing'
  );

  // A revaluation at 04-30: EuroCo's EUR 100 at 1.20 → 120.00.
  for (const [name, parent] of [
    ['Exchange Gain', 'Indirect Income'],
    ['Exchange Loss', 'Indirect Expenses'],
    ['Exchange Revaluation', 'Equity'],
  ]) {
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount: parent,
        rootType: await fyo.getValue('Account', parent, 'rootType'),
        isGroup: false,
      })
      .sync();
  }
  await fyo.singles.AccountingSettings!.setAndSync({
    exchangeGainAccount: 'Exchange Gain',
    exchangeLossAccount: 'Exchange Loss',
    exchangeRevaluationAccount: 'Exchange Revaluation',
  });
  const { revalueForeignCurrencyAccounts } = await import(
    'models/baseModels/JournalEntry/foreignCurrency'
  );
  const reval = await revalueForeignCurrencyAccounts(fyo, {
    date: '2026-04-30',
    rates: { EUR: '1.2' },
    invoices: true,
  });
  t.ok(reval.journalEntry, `drafted ${String(reval.journalEntry)}`);
  const rj = await fyo.doc.getDoc('JournalEntry', reval.journalEntry!);
  await rj.submit();
  const eur = await read('get_party_statement', {
    party: 'EuroCo',
    fromDate: '2026-03-01',
    toDate: '2026-04-30',
  });
  t.deepEqual(
    [
      eur.ageing.items.map((i: Any) => [i.name, i.outstanding]),
      eur.closing,
      eur.ageing.difference,
    ],
    [[[docs.EUR.name, '120.00']], '120.00', '0.00'],
    'the revaluation line moves the invoice to 120.00; nothing on account'
  );
  t.ok(
    (await ledgerBalance('EuroCo', 'Receivable', '2026-04-30')).eq(
      fyo.pesa(eur.closing)
    ),
    'closing = the ledger'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
