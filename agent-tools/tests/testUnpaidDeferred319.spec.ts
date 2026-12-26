/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319, Vietnam: what an invoice has on 3387 though the customer hasn't
 * paid it. 12,000,000 with 1,200,000 VAT throughout; the expected figures are
 * worked by hand. Synthetic (shared rule 9).
 */
import test from 'tape';
import { deferredLinesNote } from '../deferredLine';
import { Any, closeAll, Company, make } from './vatCompany287';

const SI = 'SalesInvoice';
const JE = 'JournalEntry';
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const YEAR = {
  item: 'Dịch vụ',
  quantity: 1,
  rate: '12000000',
  tax: 'VAT-10-OUT',
};
const AHEAD = { ...YEAR, account: '3387' };
const sell = (c: Company, items: Any[], date = '2026-08-05', more: Any = {}) =>
  c.write('create_draft_sales_invoice', { party: 'KH', date, items, ...more });
const sold = async (c: Company, items: Any[], date?: string, more?: Any) => {
  const { name } = await sell(c, items, date, more);
  await c.post(SI, name);
  return name as string;
};
/** Cash from the customer, for an invoice or for none. */
const paid = async (
  c: Company,
  amount: number,
  date: string,
  invoice?: string,
  off = 0
) => {
  const p = c.fyo.doc.getNewDoc('Payment', {
    party: 'KH',
    date,
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    account: c.acc('131'),
    paymentAccount: c.acc('1111'),
    amount: c.fyo.pesa(amount),
    writeoff: c.fyo.pesa(off),
    ...(invoice
      ? {
          for: [
            {
              referenceType: SI,
              referenceName: invoice,
              amount: c.fyo.pesa(amount),
            },
          ],
        }
      : {}),
  }) as Any;
  await p.sync();
  await c.post('Payment', p.name);
  return p.name as string;
};
/** 6,600,000 off the invoice, against another account. */
const entry = async (
  c: Company,
  date: string,
  account: string,
  invoice: string,
  party?: string
) => {
  const amount = c.fyo.pesa(6600000);
  const e = c.fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date,
    accounts: [
      {
        account: c.acc(account),
        debit: amount,
        party: party ?? (account === '331' ? 'KH 331' : undefined),
      },
      {
        account: c.acc('131'),
        credit: amount,
        party: 'KH',
        referenceType: SI,
        referenceName: invoice,
      },
    ],
  });
  await e.sync();
  await c.post(JE, e.name!);
};
/** Its invoices may be paid in part. */
const company = async () => {
  const c = await make('tt133', DEDUCTS);
  const s = await c.fyo.doc.getDoc('AccountingSettings');
  await s.setAndSync({ enablePartialPayment: true });
  return c;
};
const view = (c: Company, asOf: string) =>
  c.read('get_allocation_schedules', { asOf });
const unpaid = async (c: Company, asOf: string) =>
  ((await view(c, asOf)).unpaidDeferred ?? []).map((x: Any) => [
    x.invoice,
    Number(x.amount),
  ]);
const asked = async (c: Company, name: string) => {
  const a = await c.write('request_approval', { schemaName: SI, name });
  const [line] = (await c.read('get_approval', { id: a.approval.id }))
    .deferredLines;
  return line;
};

test('319: the approval names what is unpaid, without VAT', async (t) => {
  const c = await company();
  const draft = await sell(c, [AHEAD]);
  t.match(
    draft.deferredLines.message,
    /hasn't paid 12000000(\.00)? VND of what this invoice puts on/
  );
  const line = await asked(c, draft.name);
  t.equal(Number(line.unpaid.amount), 12000000, 'not 13,200,000');
  for (const [l, amount] of [
    ['en', '12,000,000'],
    ['vi', '12.000.000'],
    ['pl', '12\u00a0000\u00a0000'],
  ]) {
    t.ok(line.unpaid.words[l].startsWith(amount), `${l}: the amount`);
    t.ok(line.unpaid.words[l].includes(c.acc('3387')), `${l}: the account`);
  }
  t.equal(line.taxOnRevenue, undefined);

  // Money received ahead, matched to nothing: half of the invoice's total.
  await paid(c, 6600000, '2026-08-01');
  const half = await asked(c, (await sell(c, [AHEAD])).name);
  t.equal(Number(half.unpaid.amount), 6000000, 'half paid ahead');
});

test('319: month end, by what was paid by that day', async (t) => {
  const c = await company();
  const name = await sold(c, [AHEAD]);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[name, 12000000]]);
  t.deepEqual(await unpaid(c, '2026-07-31'), [], 'not before its date');
  await paid(c, 6600000, '2026-09-10', name);
  t.deepEqual(
    await unpaid(c, '2026-08-31'),
    [[name, 12000000]],
    'August stays as it was'
  );
  t.deepEqual(await unpaid(c, '2026-09-30'), [[name, 6000000]]);
  const check = await c.read('get_period_close_check', {
    fromDate: '2026-09-01',
    toDate: '2026-09-30',
  });
  t.equal(Number(check.unpaidDeferred[0].amount), 6000000, 'the same there');
  t.deepEqual(
    check.invoicesWithoutSchedule.map((x: Any) => x.name),
    [name],
    'and no schedule yet'
  );

  // 12 months from August: by October 3 of them are income.
  await c.write('create_allocation_schedule', {
    code: 'S1',
    kind: 'Deferred Revenue',
    sourceType: SI,
    sourceName: name,
    balanceAccount: '3387',
    targetAccount: '5113',
    months: 12,
  });
  t.equal((await view(c, '2026-09-30')).invoicesWithoutSchedule, undefined);
  for (const month of ['2026-08', '2026-09', '2026-10']) {
    const d = await c.write('create_draft_allocations', { month });
    await c.post(JE, d.journalEntry.name);
  }
  t.deepEqual(await unpaid(c, '2026-10-31'), [[name, 6000000]], '9 are left');
  await paid(c, 6600000, '2026-11-05', name);
  t.deepEqual(await unpaid(c, '2026-11-30'), [], 'all paid');
});

test('319: at most what is still there', async (t) => {
  const c = await company();
  const name = await sold(c, [AHEAD]);
  await c.write('create_allocation_schedule', {
    code: 'S1',
    kind: 'Deferred Revenue',
    sourceType: SI,
    sourceName: name,
    balanceAccount: '3387',
    targetAccount: '5113',
    months: 3,
  });
  for (const month of ['2026-08', '2026-09']) {
    const d = await c.write('create_draft_allocations', { month });
    await c.post(JE, d.journalEntry.name);
  }
  t.deepEqual(await unpaid(c, '2026-09-30'), [[name, 4000000]]);
});

test('319: other lines, a write-off, an entry, older invoices first', async (t) => {
  const c = await company();
  await c.write('create_item', {
    name: 'Khác',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  // 26,400,000 with VAT, half of it on 511; 6,600,000 paid leaves 75 %.
  await c.write('create_party', { name: 'KH 331', role: 'Supplier' });
  const mixed = await sold(c, [AHEAD, { ...YEAR, item: 'Khác' }]);
  await entry(c, '2026-08-20', '1111', mixed);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[mixed, 9000000]]);
  // Set off against 331 or given up: the customer no longer owes it.
  await entry(c, '2026-08-21', '331', mixed);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[mixed, 6000000]]);
  await entry(c, '2026-08-22', '6422', mixed);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[mixed, 3000000]]);
  // Moved to another customer: still a debt, not paid by anybody.
  await c.write('create_party', { name: 'KH 2', role: 'Customer' });
  await entry(c, '2026-08-23', '131', mixed, 'KH 2');
  t.deepEqual(await unpaid(c, '2026-08-31'), [[mixed, 3000000]]);
  t.deepEqual(
    await unpaid(c, '2026-08-20'),
    [[mixed, 9000000]],
    'later entries don’t count yet'
  );

  const d = await company();
  const older = await sold(d, [YEAR], '2026-08-01');
  const ahead = await sold(d, [AHEAD], '2026-08-05');
  await paid(d, 13200000, '2026-08-10');
  t.deepEqual(
    await unpaid(d, '2026-08-31'),
    [[ahead, 12000000]],
    `${older} is older, and takes the money`
  );
  await paid(d, 6600000, '2026-08-11');
  t.deepEqual(await unpaid(d, '2026-08-31'), [[ahead, 6000000]]);
});

test('319: on one day, the lower number is paid first', async (t) => {
  const c = await company();
  await sold(c, [AHEAD]);
  const second = await sold(c, [AHEAD]);
  await paid(c, 13200000, '2026-08-10');
  t.deepEqual(await unpaid(c, '2026-08-31'), [[second, 12000000]]);
});

test('319: a credit note takes off both', async (t) => {
  const c = await company();
  const name = await sold(c, [{ ...AHEAD, quantity: 2, rate: '6000000' }]);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: name,
    date: '2026-08-20',
    returnReason: 'Trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  await c.post(SI, note.name);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[name, 6000000]]);
  t.deepEqual(await unpaid(c, '2026-08-15'), [[name, 12000000]]);
  await paid(c, 6600000, '2026-09-01', name);
  t.deepEqual(await unpaid(c, '2026-09-30'), []);
});

test('319: a credit note on the other lines leaves this one as it was', async (t) => {
  const c = await company();
  await c.write('create_item', {
    name: 'Khác',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  // 26,400,000 with VAT, half of it for 3387.
  const name = await sold(c, [
    { ...AHEAD, quantity: 2, rate: '6000000' },
    { ...YEAR, item: 'Khác' },
  ]);
  const back = async (item: string, date: string) => {
    const note = await c.write('create_draft_credit_note', {
      invoiceType: SI,
      invoice: name,
      date,
      returnReason: 'Trả lại',
      lines: [{ item, quantity: 1 }],
    });
    await c.post(SI, note.name);
  };
  await back('Khác', '2026-08-10');
  t.deepEqual(await unpaid(c, '2026-08-10'), [[name, 12000000]], 'all of it');
  await paid(c, 3300000, '2026-08-11', name);
  t.deepEqual(await unpaid(c, '2026-08-11'), [[name, 9000000]]);
  await back('Dịch vụ', '2026-08-12');
  // 6,600,000 is left of the invoice, 3,300,000 of it paid.
  t.deepEqual(await unpaid(c, '2026-08-12'), [[name, 3000000]]);
  t.deepEqual(await unpaid(c, '2026-08-05'), [[name, 12000000]], 'as it was');
});

test('319: money that came before its invoice', async (t) => {
  const c = await company();
  const first = await sold(c, [AHEAD], '2026-08-02');
  const later = await sold(c, [AHEAD], '2026-08-20');
  await paid(c, 13200000, '2026-08-10', later);
  t.deepEqual(
    await unpaid(c, '2026-08-15'),
    [],
    `on that day it was the customer's money, for ${first}`
  );
  t.deepEqual(await unpaid(c, '2026-08-31'), [[first, 12000000]]);
});

test('319: another country says nothing of it', async (t) => {
  const c = await company();
  const name = await sold(c, [AHEAD]);
  const draft = await sell(c, [AHEAD]);
  c.fyo.singles.SystemSettings!.countryCode = 'sg';
  t.deepEqual(await unpaid(c, '2026-08-31'), []);
  const [line] = (await deferredLinesNote(await c.doc(SI, draft.name)))!;
  t.equal(line.unpaid, undefined);
  t.deepEqual(
    (await view(c, '2026-08-31')).invoicesWithoutSchedule.map(
      (x: Any) => x.name
    ),
    [name],
    'the reminder is for every country'
  );
});

test('319: a bank fee taken off a payment isn’t owed', async (t) => {
  const c = await company();
  const name = await sold(c, [AHEAD]);
  await paid(c, 13200000, '2026-08-20', name, 11000);
  t.deepEqual(await unpaid(c, '2026-08-31'), []);
});

test('319: in dollars, by the share of the dollars', async (t) => {
  const c = await company();
  await c.write('create_party', {
    name: 'KH USD',
    role: 'Customer',
    currency: 'USD',
  });
  const usd = {
    party: 'KH USD',
    receivableAccount: c.acc('131'),
    exchangeRate: '25000',
  };
  const line = [{ ...AHEAD, rate: '1200.50' }];
  const draft = await sell(c, line, '2026-08-05', usd);
  const said = await asked(c, draft.name);
  t.deepEqual(
    [Number(said.unpaid.amount), said.currency],
    [1200.5, 'USD'],
    'the approval has the dollars'
  );
  t.ok(said.unpaid.words.en.startsWith('1,200.50 USD of this'));
  t.ok(said.unpaid.words.vi.startsWith('1.200,50 USD của'));
  const name = await sold(c, [{ ...AHEAD, rate: '1200' }], '2026-08-06', usd);
  t.deepEqual(await unpaid(c, '2026-08-31'), [[name, 30000000]]);
  // Half of its 1,320 dollars, at another rate.
  const e = await c
    .write('create_draft_journal_entry', {
      date: '2026-09-03',
      lines: [
        { account: '1111', debit: '17160000' },
        {
          account: '131',
          foreignCredit: '660',
          exchangeRate: '26000',
          party: 'KH USD',
          against: { schemaName: SI, name },
        },
      ],
    })
    .catch((x: Any) => x);
  t.ok(e.name && !e.details, String(e.message));
  if (e.details) return;
  await c.post(JE, e.name);
  t.deepEqual(await unpaid(c, '2026-09-30'), [[name, 15000000]]);
});

test('319: a batch says the same for each invoice', async (t) => {
  const c = await company();
  const names = [];
  for (const date of ['2026-08-05', '2026-08-06'])
    names.push((await sell(c, [AHEAD], date)).name as string);
  const b = await c.write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: SI, name })),
  });
  const read = await c.read('get_batch_approval', { id: b.batch.id });
  t.deepEqual(
    read.invoicesWithDeferredLines
      .map((x: Any) => [x.name, Number(x.unpaid.amount)])
      .sort(),
    names.map((name) => [name, 12000000])
  );
});

test('close', closeAll);
