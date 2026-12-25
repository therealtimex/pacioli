/**
 * Issue 298, second head: the return with the contractors as they were on its
 * last day to file, beside the one with today's; the bank list by the return
 * that counted a bill; and suppliers marked as foreign contractors while none
 * is chosen. Synthetic companies; a day ends in the company's time zone.
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { taxCalendar } from '../finance/taxCalendar';
import { setFctTermsByOwner } from '../fctTermsOwner';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { bankListWithout } from '../vatContractorBills';
import { deduction } from './notByBankKit';
import { Any, closeAll, make } from './vatCompany287';
import { at } from './vatReturnMoment';

/** July's last day to file is Thursday 20 August; it ends at 17:00 UTC. */
const ON_THE_DAY = '2026-08-20T16:59:59.000Z';
const AFTER = '2026-08-20T17:00:00.000Z';
const BEFORE = '2026-08-10T03:00:00.000Z';
/** August's is Monday 21 September. */
const BETWEEN = '2026-09-10T03:00:00.000Z';
const LATER = '2026-11-02T03:00:00.000Z';
/** When everything is read, whatever day the specs run on. */
const NOW = '2026-12-10T03:00:00.000Z';

const company = async () => {
  const c = await make('tt133', deduction, false);
  const { fyo } = c;
  const party = async (name: string, more: Any = {}) =>
    void (await fyo.doc
      .getNewDoc('Party', {
        name,
        role: 'Supplier',
        defaultAccount: c.acc('331'),
        foreignContractor: true,
        fctVatGroup: 'services',
        fctCitLine: 'services',
        fctPriceIncludesTax: 'includes',
        ...more,
      } as Any)
      .sync());
  await party('A');
  await party('B');
  await party('Office here', { fctVatGroup: 'notSubject' });
  /** The owner saves the list of the VAT return page at that moment. */
  const save = (value: string[], moment: string, year = '2026') =>
    at(moment, async () => {
      await fyo.doc
        .getNewDoc('FctReturnChoice', {
          year,
          choice: 'fctContractors',
          value: JSON.stringify(value),
          approverId: 'Owner',
          reason: 'test',
          actionId: 'x',
        } as Any)
        .sync();
    });
  /** Another term, by the agent's tool or on the owner's page. */
  const terms = (
    name: string,
    change: Any,
    moment: string,
    by: 'agent' | 'owner' = 'agent'
  ) =>
    at(moment, async () => {
      if (by === 'agent')
        await c.write('set_party_foreign_contractor', {
          party: name,
          ...change,
        });
      else
        await setFctTermsByOwner(
          fyo,
          { party: name, ...change },
          { approverId: 'Owner', approverKind: 'human', reason: 'test' }
        );
    });
  const buy = async (
    name: string,
    date: string,
    rate: number,
    more: Any = {}
  ) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: name,
      account: c.acc('331'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: fyo.pesa(rate),
          tax: 'VAT-10-IN',
          account: c.acc('6422'),
        },
      ],
      ...more,
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** Paid from the bank, with 5% VAT and 5% CIT withheld. */
  const pay = async (name: string, date: string, amount: number) => {
    const entry = fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: [
        { account: c.acc('331'), party: name, debit: fyo.pesa(amount) },
        { account: c.acc('33311'), credit: fyo.pesa(amount / 20) },
        { account: c.acc('3334'), credit: fyo.pesa(amount / 20) },
        { account: c.acc('1121'), credit: fyo.pesa(amount * 0.9) },
      ],
    } as Any) as Any;
    await entry.sync();
    await entry.submit();
  };
  const read = (period: string, more: Any = {}) =>
    at(
      NOW,
      async () =>
        (
          await invokeAgentTool(fyo, 'get_vat_return', {
            period,
            carriedForwardIn: '0',
            ...more,
          })
        ).result as Any
    );
  return { ...c, party, save, terms, buy, pay, read };
};
type Books = Awaited<ReturnType<typeof company>>;
/** What changed, and [24] before and now. */
const changed = (r: Any) => {
  const { contractorChanges: c } = r;
  if (!c) return null;
  const v24 = c.lines.find((l: Any) => l.id === '24');
  return [
    ...(c.added.length ? [`added ${c.added.join(' ')}`] : []),
    ...(c.takenOff.length ? [`off ${c.takenOff.join(' ')}`] : []),
    ...(c.otherTerms.length ? [`terms ${c.otherTerms.join(' ')}`] : []),
    ...(v24 ? [Number(v24.before), Number(v24.now)] : []),
  ];
};
/** July: a bill with 300,000 of VAT, and 100,000 withheld. */
const july = async (posted = '2026-07-31T03:00:00.000Z') => {
  const c = await company();
  await at(posted, async () => {
    await c.buy('A', '2026-07-05', 3000000);
    await c.pay('A', '2026-07-20', 2000000);
  });
  return c;
};

test('298: contractors named after the last day to file', async (t) => {
  const c = await july();
  await c.save(['A'], ON_THE_DAY);
  t.equal(changed(await c.read('2026-07')), null, 'named on the day itself');

  const late = await july();
  await late.save(['A'], AFTER);
  const r = await late.read('2026-07');
  t.deepEqual(
    changed(r),
    ['added A B Office here', 300000, 100000],
    'a second later: with every marked party'
  );
  t.equal(r.contractorChanges.day, '2026-08-20');
  const { message } = r.contractorChanges;
  t.ok(
    message.includes('(2026-08-20): added: A, B, Office here. With'),
    message
  );
  t.ok(message.includes('[24] 300000.00 then, 100000.00 now'), message);
  t.deepEqual(
    changed(await late.read('2026-Q3')),
    null,
    'a quarter has until the end of October'
  );
  t.equal(
    changed(await late.read('2026-07', { fctContractors: [{ party: 'A' }] })),
    null,
    'contractors passed in the call are compared with nothing'
  );
  t.equal(changed(await late.read('2026-08')), null, 'a month without them');
});

test('298: contractors taken off, and a list for another year', async (t) => {
  const c = await july();
  await c.save(['A'], BEFORE);
  await c.save([], AFTER);
  t.deepEqual(
    changed(await c.read('2026-07')),
    ['off A B Office here', 100000, 300000],
    'the list was emptied'
  );
  await c.save(['A'], LATER);
  t.equal(changed(await c.read('2026-07')), null, 'and saved as it was');
  await c.save([], LATER, '2027');
  t.equal(changed(await c.read('2026-07')), null, 'next year’s list');
});

test('298: other terms, by the agent and by the owner', async (t) => {
  for (const by of ['agent', 'owner'] as const) {
    const c = await july();
    await c.save(['A'], BEFORE);
    await c.terms('A', { vatGroup: 'goods' }, BEFORE, by);
    await c.terms('A', { vatGroup: 'services' }, ON_THE_DAY, by);
    t.equal(
      changed(await c.read('2026-07')),
      null,
      `${by}: before the day ends`
    );
    // Only the VAT's group, first; what follows isn't what it was that day.
    await c.terms('A', { vatGroup: 'notSubject' }, AFTER, by);
    await c.terms('A', { treatyCitReliefPercent: 10 }, LATER, by);
    t.deepEqual(
      changed(await c.read('2026-07')),
      ['terms A', 100000, 300000],
      `${by}: no VAT withheld any more`
    );
    await c.terms('A', { vatGroup: 'services' }, LATER, by);
    t.equal(
      changed(await c.read('2026-07')),
      null,
      `${by}: the VAT as it was, whatever the CIT`
    );
  }
  const c = await july();
  await c.save(['A'], BEFORE);
  await c.terms('B', { foreignContractor: false }, AFTER, 'owner');
  t.equal(
    changed(await c.read('2026-07')),
    null,
    'taken off, but no line differs'
  );
});

test('298: a party made after that day, with the mark', async (t) => {
  const c = await july();
  await c.save(['A'], BEFORE);
  await c.party('New');
  await c.buy('New', '2026-07-06', 1000000);
  t.equal(changed(await c.read('2026-07')), null, 'not added by its mark');
  await c.terms('New', { citLine: 'goods' }, LATER);
  t.equal(changed(await c.read('2026-07')), null, 'nor by a later change');
});

test('298: when there is nothing to compare with', async (t) => {
  const began = await july(AFTER);
  await began.save(['A'], LATER);
  t.equal(
    changed(await began.read('2026-07')),
    null,
    'the books had no entry that day'
  );
  const just = await july(ON_THE_DAY);
  await just.save(['A'], LATER);
  t.ok(changed(await just.read('2026-07')), 'an entry on that day');

  const ahead = await company();
  await at(BEFORE, () => ahead.buy('A', '2098-07-05', 3000000));
  // Saved while the computer's clock was wrong.
  await ahead.save(['A'], '2098-09-01T00:00:00.000Z');
  t.equal(changed(await ahead.read('2098-07')), null, 'the day hasn’t passed');
});

/** July's bill, 1,000,000 of VAT, due in August and unpaid. */
const pastDue = async (
  c: Books,
  more: Any = {},
  posted = '2026-07-31T03:00:00.000Z'
) => {
  const bill = await at(posted, () =>
    c.buy('A', '2026-07-05', 10000000, {
      dueDate: dateFromISO('2026-08-15'),
      ...more,
    })
  );
  return bill.name as string;
};
const bank = (r: Any) =>
  (['off', 'back', 'toCheck'] as const).flatMap((k) =>
    (k === 'toCheck' ? r.notByBank[k] : r.notByBank[k].rows).map((x: Any) =>
      [k, x.reason, Number(x.vat), x.deductedIn ?? ''].join(' ').trim()
    )
  );

test('298: a bill past due whose contractor was named late, by month', async (t) => {
  const c = await company();
  const bill = await pastDue(c);
  const months = async () => [
    bank(await c.read('2026-07')),
    bank(await c.read('2026-08')),
    bank(await c.read('2026-09')),
    bank(await c.read('2026-10')),
  ];
  // The tax is withheld with it, so it is an entry and no payment.
  const paid = await c.write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: bill,
    amount: '11000000',
    date: '2026-10-12',
    cashAccount: c.acc('1121'),
    paymentMethod: 'Bank',
    referenceId: 'CK1',
    clearanceDate: '2026-10-12',
  });
  t.equal(paid.fct.drafted, true);
  await (await c.doc('JournalEntry', paid.journalEntry.name)).submit();
  t.deepEqual(
    await months(),
    [[], ['off pastDue 1000000'], [], ['toCheck otherAccount 1000000']],
    'no contractor named'
  );
  await c.save(['A'], BETWEEN);
  t.deepEqual(
    await months(),
    [[], ['off pastDue 1000000 2026-07'], [], []],
    'July deducted it, so August takes it off; the payment gives nothing back'
  );
  const august = await c.read('2026-08');
  t.equal(Number(august.notByBank.off.total), 1000000);
  const quarter = async () => bank(await c.read('2026-Q3'));
  t.deepEqual(await quarter(), [], 'asked by quarter: named in time for that');
  // The tax calendar has the same.
  await c.fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatFrequency',
      value: JSON.stringify([{ from: '2026-07', months: 1 }]),
      approverId: 'Owner',
    } as Any)
    .sync();
  const calendar = async (asOf: string) => {
    const { notByBank } = await at(
      NOW,
      () =>
        taxCalendar(
          { fyo: c.fyo } as Any,
          { horizon: '13weeks', asOf } as Any
        ) as Promise<Any>
    );
    return (notByBank?.periods ?? [])
      .filter((x: Any) => x.period === '2026-08')
      .map((x: Any) => Number(x.off));
  };
  t.deepEqual(await calendar('2026-10-05'), [1000000], 'the calendar too');
  t.deepEqual(
    await quarter(),
    ['off pastDue 1000000 2026-07'],
    'asked by quarter, but filed by month'
  );
  t.deepEqual(
    bank(await c.read('2026-08', { fctContractors: [{ party: 'A' }] })),
    [],
    'contractors passed in the call: as if it was always so'
  );
});

test('298: rows to check, by what they ask', async (t) => {
  const pays = async (c: Books, bill: string, date: string, from: string) => {
    const { name } = await c.write('create_draft_journal_entry', {
      date,
      lines: [
        {
          account: c.acc('331'),
          party: 'A',
          debit: '11000000',
          against: { schemaName: 'PurchaseInvoice', name: bill },
        },
        { account: c.acc(from), credit: '11000000' },
      ],
    });
    await (await c.doc('JournalEntry', name)).submit();
  };
  const inTime = await company();
  await pays(inTime, await pastDue(inTime), '2026-08-12', '3388');
  await inTime.save(['A'], BETWEEN);
  t.deepEqual(
    bank(await inTime.read('2026-08')),
    ['toCheck otherAccount 1000000 2026-07'],
    'paid in the period it was due: its VAT may come off'
  );

  const back = await company();
  await pays(back, await pastDue(back), '2026-09-12', '1121');
  t.deepEqual(bank(await back.read('2026-09')), [
    'back paidByBankLater 1000000',
  ]);
  await back.save(['A'], BETWEEN);
  t.deepEqual(bank(await back.read('2026-09')), [], 'back: never');

  const noted = await company();
  const bill = await pastDue(noted);
  const note = withReturnReason(
    await ((await noted.doc('PurchaseInvoice', bill)) as Any).getReturnDoc()
  ) as Any;
  note.date = dateFromISO('2026-09-05');
  await note.sync();
  await note.submit();
  t.deepEqual(
    bank(await noted.read('2026-09')),
    ['toCheck offTwicePastDue 1000000'],
    'a debit note for VAT that was off already'
  );
  await noted.save(['A'], BETWEEN);
  t.deepEqual(bank(await noted.read('2026-09')), [], 'nor this way back');

  // A file from before due dates were checked can have one before the bill's
  // own day: it comes off with the bill's own return.
  const row = { bill: 'X', party: 'A', dueDate: '2026-07-15', vat: '10' };
  const part = { rows: [], total: '0' };
  const list = async (own: string, reason = 'otherAccount') =>
    (await bankListWithout(
      {
        from: '2026-08-01',
        off: { rows: [{ ...row, reason: 'pastDue' }], total: '10' },
        back: part,
        toCheck: [{ ...row, reason }],
      } as Any,
      { parties: new Set(['A']), noVat: new Set() },
      { deductedThen: async () => new Map([['X', own]]) } as Any,
      'month'
    )) as Any;
  const rows = (v: Any) => [v.off.rows.length, v.toCheck.length];
  row.dueDate = '2026-08-20';
  t.deepEqual(rows(await list('2026-07', 'debitNote')), [1, 1]);
  t.deepEqual(
    rows(await list('2026-07', 'offTwiceCash')),
    [1, 0],
    'a debit note for VAT that came off with the cash, before it was due'
  );
  row.dueDate = '2026-07-15';
  t.deepEqual(rows(await list('2026-08')), [1, 1], 'its own period');
  t.deepEqual(rows(await list('2026-07')), [0, 0], 'a later one');
});

test('298: the bank list by the return that counted the bill', async (t) => {
  const inTime = await company();
  await pastDue(inTime);
  await inTime.save(['A'], ON_THE_DAY);
  t.deepEqual(
    bank(await inTime.read('2026-08')),
    [],
    'named when July was due'
  );

  const counted = await company();
  await at('2026-08-03T03:00:00.000Z', () =>
    counted.buy('A', '2026-08-03', 10000000, {
      invoiceDate: dateFromISO('2026-07-05'),
      dueDate: dateFromISO('2026-08-15'),
    })
  );
  await counted.save(['A'], BETWEEN);
  t.deepEqual(
    bank(await counted.read('2026-08')),
    [],
    'a July invoice counted in August: named before that return was due'
  );

  const quarterly = await company();
  await pastDue(quarterly);
  await quarterly.save(['A'], BETWEEN);
  await quarterly.fyo.doc
    .getNewDoc('TaxFilingChoice', {
      choice: 'vatFrequency',
      value: JSON.stringify([{ from: '2026-07', months: 3 }]),
      approverId: 'Owner',
    } as Any)
    .sync();
  t.deepEqual(
    bank(await quarterly.read('2026-Q3')),
    [],
    'by the quarter: named before the end of October'
  );
  await quarterly.save([], '2026-09-11T03:00:00.000Z');
  // 31 October 2026 is a Saturday: until Monday 2 November.
  await quarterly.save(['A'], LATER);
  t.deepEqual(bank(await quarterly.read('2026-Q3')), [], 'on its last day');
  await quarterly.save([], LATER);
  await quarterly.save(['A'], '2026-11-02T17:00:00.000Z');
  t.deepEqual(
    bank(await quarterly.read('2026-Q3')),
    ['off pastDue 1000000 2026-Q3'],
    'and after it'
  );

  const undated = await company();
  await pastDue(undated, { dueDate: null });
  await undated.save(['A'], BETWEEN);
  t.deepEqual(
    bank(await undated.read('2026-07')).filter((x: string) => x),
    ['toCheck noDueDate 1000000 2026-07'],
    'a bill to check'
  );

  const off = await company();
  await pastDue(off);
  await off.save(['A'], BEFORE);
  t.deepEqual(bank(await off.read('2026-08')), []);
  await off.save([], AFTER);
  t.deepEqual(
    bank(await off.read('2026-08')),
    ['off pastDue 1000000'],
    'a contractor taken off: their VAT is deducted again'
  );

  const office = await company();
  await pastDue(office);
  await office.save(['A'], BEFORE);
  await office.terms('A', { vatGroup: 'notSubject' }, BEFORE);
  await office.terms('A', { vatGroup: 'services' }, AFTER);
  t.deepEqual(
    bank(await office.read('2026-08')),
    ['off pastDue 1000000 2026-07'],
    'in use then too, but with their VAT deducted'
  );

  const began = await company();
  await pastDue(began, {}, AFTER);
  await began.save(['A'], BETWEEN);
  t.deepEqual(
    bank(await began.read('2026-08')),
    [],
    'books that began after July’s last day'
  );
});

test('298: marked, but no contractor on the return', async (t) => {
  const c = await company();
  const said = async (more: Any = {}) => {
    const i = (await c.read('2026-07', more)).issues.find(
      (x: Any) => x.code === 'CONTRACTOR_NOT_NAMED'
    );
    return i ? [i.documents, Number(i.vat)] : null;
  };
  const giveBack = async (bill: Any, quantity: number) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO('2026-07-20');
    note.items[0].quantity = -quantity;
    await note.sync();
    await note.submit();
  };
  t.equal(await said(), null, 'no bill');
  await c.buy('Office here', '2026-07-03', 5000000);
  await c.buy('NCC', '2026-07-03', 5000000);
  const earlier = await c.buy('A', '2026-06-20', 1000000);
  await giveBack(earlier, 1);
  t.equal(
    await said(),
    null,
    'no VAT withheld, no contractor, or a debit note alone'
  );
  const whole = await c.buy('A', '2026-07-05', 3000000);
  const five = {
    items: [
      {
        item: 'Dịch vụ',
        quantity: 5,
        rate: c.fyo.pesa(1000000),
        tax: 'VAT-10-IN',
        account: c.acc('6422'),
      },
    ],
  };
  const part = await c.buy('B', '2026-07-06', 0, five);
  const all = await c.buy('B', '2026-07-07', 2000000);
  await giveBack(part, 2);
  await giveBack(all, 1);
  const bills = [[whole.name, part.name], 600000];
  t.deepEqual(await said(), bills, 'less their debit notes');
  await c.save([], BEFORE);
  t.deepEqual(await said(), bills, 'the owner said "none", the mark otherwise');
  t.equal(await said({ fctContractors: [] }), null, 'none, said in the call');
  await c.save(['A'], BEFORE);
  t.equal(await said(), null, 'named');
});

test('298: closes the companies', async (t) => {
  await closeAll();
  t.pass('closed');
});
