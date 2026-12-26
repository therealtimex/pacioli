/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 319: cases of income in advance that the other specs left open, found
 * by the verifier's planted faults. Every figure is worked by hand: an invoice
 * is 12,000,000 on 3387 with 1,200,000 VAT, unless it says otherwise.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { deferredLineProblem, deferredLinesNote } from '../deferredLine';
import { deferredTaxNote } from '../deferredTax';
import { microRevenueTax } from '../microRevenueTax';
import { closingTest, returnsCompany } from './returnsWithin';
import { Any, closeAll, Company, group, make } from './vatCompany287';

const SI = 'SalesInvoice';
const JE = 'JournalEntry';
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const line = (more: Any = {}) => ({
  item: 'Dịch vụ',
  quantity: 1,
  rate: '12000000',
  tax: 'VAT-10-OUT',
  account: '3387',
  ...more,
});
const otherItem = (c: Company) =>
  c.write('create_item', {
    name: 'Khác',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
const draft = (c: Company, items: Any[], more: Any = {}) =>
  c.write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    items,
    ...more,
  });
const codeOf = (e: Any): string => e.details?.reason ?? e.message;
/** What the list at the end of August says is unpaid: [invoice, amount]. */
const unpaid = async (c: Company) =>
  (
    ((await c.read('get_allocation_schedules', { asOf: '2026-08-31' }))
      .unpaidDeferred ?? []) as Any[]
  ).map((x) => [x.invoice as string, Number(x.amount)] as const);
/** A company whose documents post without an approval. */
const free = async (settings: Any) => {
  const c = await make('tt133', DEDUCTS, false);
  await otherItem(c);
  const its = await c.fyo.doc.getDoc('AccountingSettings');
  await its.setAndSync(settings);
  return c;
};
const submit = async (c: Company, schemaName: string, name: string) => {
  await ((await c.doc(schemaName, name)) as Any).submit();
  return name;
};

test('319: a credit note isn’t income in advance; an update asks again', async (t) => {
  const c = await make('tt133', DEDUCTS);
  const sale = await draft(c, [line()]);
  await c.post(SI, sale.name);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: sale.name,
    date: '2026-08-20',
    returnReason: 'came back',
  });
  t.equal(await deferredLinesNote(await c.doc(SI, note.name)), null);

  const { name } = await draft(c, [line({ account: undefined })]);
  const onto3387 = () =>
    c
      .write('update_draft_invoice', {
        schemaName: SI,
        name,
        party: 'KH',
        date: '2026-08-05',
        items: [line()],
      })
      .then(() => 'taken', codeOf);
  t.equal(await onto3387(), 'taken', 'an update may name 3387');
  await c.set({
    vatMethod: { method: 'direct', effectiveFrom: '2026-08-01' },
  });
  t.equal(
    await onto3387(),
    'LINE_ACCOUNT_TAX_ON_REVENUE',
    'not once tax goes by revenue'
  );
});

test('319: a part is rounded down, and money that is gone pays nothing', async (t) => {
  const c = await free({ enablePartialPayment: true });
  let n = 0;
  const customer = async () => {
    const name = `K${++n}`;
    await c.write('create_party', { name, role: 'Customer' });
    return name;
  };
  const sell = async (party: string, date: string) =>
    submit(c, SI, (await draft(c, [line()], { party, date })).name);
  const pay = async (
    party: string,
    amount: number,
    invoice?: string,
    refund = false
  ) => {
    const p = c.fyo.doc.getNewDoc('Payment', {
      party,
      date: '2026-08-06',
      paymentType: refund ? 'Pay' : 'Receive',
      paymentMethod: 'Cash',
      account: c.acc(refund ? '1111' : '131'),
      paymentAccount: c.acc(refund ? '131' : '1111'),
      amount: c.fyo.pesa(amount),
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
    await p.submit();
    return p;
  };
  const left = async (...invoices: string[]) => {
    const all = new Map(await unpaid(c));
    return invoices.map((name) => all.get(name) ?? 0);
  };

  // 12,000,000 x (13,200,000 - paid) / 13,200,000
  for (const [paid, of] of [
    [4000000, 8363636], // .36
    [1600000, 10545454], // .55
  ]) {
    const party = await customer();
    const sale = await sell(party, '2026-08-01');
    await pay(party, paid, sale);
    t.deepEqual(await left(sale), [of], `${paid} paid: ${of} left`);
  }

  let party = await customer();
  const again = await sell(party, '2026-08-01');
  const payment = await pay(party, 13200000, again);
  t.deepEqual(await left(again), [0], 'paid');
  await payment.cancel();
  t.deepEqual(await left(again), [12000000], 'the payment cancelled: owed');

  party = await customer();
  const first = await sell(party, '2026-08-01');
  const second = await sell(party, '2026-08-03');
  await pay(party, 13200000, first);
  t.deepEqual(await left(first, second), [0, 12000000]);
  const note = await c.write('create_draft_credit_note', {
    invoiceType: SI,
    invoice: first,
    date: '2026-08-05',
    returnReason: 'came back',
  });
  await submit(c, SI, note.name);
  t.deepEqual(
    await left(first, second),
    [0, 0],
    'the first one came back: its money pays the second'
  );
  await pay(party, 13200000, note.name, true);
  t.deepEqual(
    await left(first, second),
    [0, 12000000],
    'refunded: the second is owed again'
  );

  party = await customer();
  const sale = await sell(party, '2026-08-01');
  await pay(party, 13200000);
  t.deepEqual(await left(sale), [0], 'paid, without naming the invoice');
  await pay(party, 13200000, undefined, true);
  t.deepEqual(await left(sale), [12000000], 'refunded the same way: owed');
});

test('319: an entry that was cancelled, or is on another account, pays nothing', async (t) => {
  const c = await free({});
  const sale = await submit(c, SI, (await draft(c, [line()])).name);
  const amount = c.fyo.pesa(13200000);
  const entry = c.fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: '2026-08-06',
    accounts: [
      { account: c.acc('1111'), debit: amount },
      {
        account: c.acc('131'),
        credit: amount,
        party: 'KH',
        referenceType: SI,
        referenceName: sale,
      },
    ],
  }) as Any;
  await entry.sync();
  await entry.submit();
  t.deepEqual(await unpaid(c), [], 'paid by an entry');
  await entry.cancel();
  t.deepEqual(await unpaid(c), [[sale, 12000000]], 'cancelled: owed');

  const other = c.fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: '2026-08-07',
    accounts: [
      { account: c.acc('1111'), debit: amount },
      { account: c.acc('141'), credit: amount, party: 'KH' },
    ],
  }) as Any;
  await other.sync();
  await other.submit();
  t.deepEqual(
    await unpaid(c),
    [[sale, 12000000]],
    'money on 141 that names the customer pays no invoice'
  );
});

test('319: a schedule for a part, two accounts, a discount on the whole', async (t) => {
  const c = await free({ enableDiscounting: true });
  const part = await submit(c, SI, (await draft(c, [line()])).name);
  await c.write('create_allocation_schedule', {
    code: 'PART',
    kind: 'Deferred Revenue',
    sourceType: SI,
    sourceName: part,
    balanceAccount: '3387',
    targetAccount: '5113',
    months: 6,
    total: '6000000',
  });
  const month = await c.write('create_draft_allocations', { month: '2026-08' });
  await submit(c, JE, month.journalEntry.name);
  t.deepEqual(
    await unpaid(c),
    [[part, 11000000]],
    'the 6,000,000 without a schedule, and 5,000,000 of the schedule'
  );

  const like = await c.doc('Account', c.acc('3387'));
  const second = '33879 - Trả trước khác';
  await c.fyo.doc
    .getNewDoc('Account', {
      name: second,
      accountNumber: '33879',
      rootType: like.rootType,
      parentAccount: like.parentAccount,
    } as Any)
    .sync();
  const two = await draft(c, [
    line({ rate: '7000000' }),
    line({ item: 'Khác', rate: '2000000', account: '33879' }),
  ]);
  const said = async (name: string) =>
    ((await deferredLinesNote(await c.doc(SI, name))) as Any[]).map((x) => [
      x.account.split(' ')[0],
      Number(x.amount),
      Number(x.unpaid.amount),
    ]);
  t.deepEqual(
    await said(two.name),
    [
      ['3387', 7000000, 7000000],
      ['33879', 2000000, 2000000],
    ],
    'each account has its own amount'
  );

  const less = await draft(c, [line()], { discountPercent: '10' });
  t.deepEqual(
    await said(less.name),
    [['3387', 10800000, 10800000]],
    '10 % off the whole invoice, off this line too'
  );
});

test('319: a line without VAT isn’t said to have had it', async (t) => {
  const c = await free({});
  const mixed = await submit(
    c,
    SI,
    (
      await draft(c, [
        line(),
        line({ item: 'Khác', tax: null, rate: '1000000' }),
      ])
    ).name
  );
  const all = await submit(c, SI, (await draft(c, [line()])).name);
  await c.set({
    vatMethod: { method: 'direct', effectiveFrom: '2027-01-01' },
  });
  const later = async (sourceName: string) =>
    (
      (await deferredTaxNote(
        c.fyo,
        {
          kind: 'Deferred Revenue',
          sourceType: SI,
          sourceName,
          sourceDate: '2026-08-05',
          openingDate: null,
          balanceAccount: c.acc('3387'),
        } as Any,
        '2027-01-31',
        c.fyo.pesa(1000000)
      )) as Any[]
    )
      .map((w) => w.en)
      .join(' ');
  t.match(await later(mixed), /sees no VAT/);
  t.match(await later(all), /with its VAT/);
});

test('319: two entries spread in one quarter are two rows to sort', async (t) => {
  const c = await make('micro', group(1));
  for (const [i, v] of [3000000, 6000000].entries()) {
    const entry = c.fyo.doc.getNewDoc(JE, {
      entryType: 'Journal Entry',
      date: '2026-07-01',
      accounts: [
        { account: c.acc('1111'), debit: c.fyo.pesa(v) },
        { account: c.acc('3387'), credit: c.fyo.pesa(v) },
      ],
    });
    await entry.sync();
    await c.post(JE, entry.name!);
    await c.write('create_allocation_schedule', {
      code: `M${i}`,
      kind: 'Deferred Revenue',
      sourceType: JE,
      sourceName: entry.name,
      balanceAccount: '3387',
      targetAccount: '5113',
      months: 3,
    });
  }
  for (const month of ['2026-07', '2026-08']) {
    const { journalEntry } = await c.write('create_draft_allocations', {
      month,
    });
    await c.post(JE, journalEntry.name);
  }
  const { toSort } = await microRevenueTax(c.fyo, '2026-07-01', '2026-09-30');
  t.deepEqual(
    (toSort as Any[]).map((x) => [!!x.spread, Number(x.revenue)]),
    [
      [true, 3000000],
      [true, 3000000],
    ],
    '1,000,000 and 2,000,000 in each of two months'
  );
  t.equal(new Set((toSort as Any[]).map((x) => x.spread.entry)).size, 2);
});

closingTest(
  '319: elsewhere, no discount that posts to an account of its own',
  async (t) => {
    for (const country of ['Singapore', 'United States'] as const) {
      const { fyo } = await returnsCompany(country);
      const payable = (
        await fyo.db.getAllRaw('Account', {
          fields: ['parentAccount'],
          filters: { accountType: 'Payable', isGroup: false },
        })
      )[0].parentAccount;
      const account = 'Deferred Revenue';
      if (!(await fyo.db.exists('Account', account)))
        await fyo.doc
          .getNewDoc('Account', {
            name: account,
            rootType: 'Liability',
            parentAccount: payable,
          } as Any)
          .sync();
      const problem = async (whole: number, own: number) => {
        const sale = fyo.doc.getNewDoc(SI, {
          party: 'Buyer',
          date: new Date('2026-08-05'),
          items: [{ item: 'One', quantity: 1, rate: fyo.pesa(1200) }],
        }) as Any;
        await sale.items[0].set('account', account);
        if (whole) await sale.set('discountPercent', whole);
        if (own) await sale.items[0].set('itemDiscountPercent', own);
        await sale.runFormulas();
        await sale.sync();
        return (await deferredLineProblem(sale))?.code ?? null;
      };
      t.equal(await problem(0, 0), null, `${country}: no discount`);
      for (const [whole, own] of [
        [10, 0],
        [0, 10],
      ])
        t.equal(
          await problem(whole, own),
          'DEFERRED_LINE_DISCOUNT',
          `${country}: ${whole} % off the whole, ${own} % off the line`
        );
    }
  }
);

test('close', closeAll);
