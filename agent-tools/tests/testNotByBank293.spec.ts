/**
 * Issue 293, part 1: which purchases of 5 million đồng or more weren't paid
 * by bank, in which period, and what can't be told. Synthetic: names and
 * figures are made up (shared rule 9). `today` is given, never the clock.
 */
import test from 'tape';
import { costNotByBank, vatNotByBank, withCashCost } from '../notByBank';
import type { NotByBankView } from '../viewTypes';
import {
  Any,
  closeAll,
  Company,
  group,
  LINE,
  make,
  PI,
  status,
} from './vatCompany287';

const deduction = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
};
const YEAR = { fromDate: '2026-01-01', toDate: '2026-12-31' };
const NEXT = { fromDate: '2027-01-01', toDate: '2027-12-31' };
const TODAY = '2026-12-31';

function kit(c: Company) {
  let n = 0;
  const submit = async (schemaName: string, name: string) => {
    await (await c.doc(schemaName, name)).submit();
    return name;
  };
  const cancel = async (schemaName: string, name: string) =>
    void (await (await c.doc(schemaName, name)).cancel());
  const supplier = async (taxId?: string) => {
    const name = `NCC ${++n}`;
    await c.write('create_party', {
      name,
      role: 'Supplier',
      ...(taxId ? { taxId } : {}),
    });
    return name;
  };
  /** `net` before 10% VAT. */
  const draft = async (party: string, net: number, date: string, more = {}) =>
    (
      await c.bill({
        party,
        date,
        items: [{ ...LINE, rate: String(net) }],
        ...more,
      })
    ).name as string;
  const bill = async (party: string, net: number, date: string, more = {}) =>
    submit(PI, await draft(party, net, date, more));
  const pays = async (
    invoice: string,
    amount: number,
    date: string,
    from = '1111',
    more: Any = {}
  ) => {
    const r = await c.write('create_draft_payment', {
      invoiceType: PI,
      invoice,
      amount: String(amount),
      date,
      cashAccount: c.acc(from),
      paymentMethod: from.startsWith('111') ? 'Cash' : 'Bank',
      ...(from.startsWith('111')
        ? {}
        : { referenceId: `CK${++n}`, clearanceDate: date }),
      ...more,
    });
    return r.payment.name as string;
  };
  const pay = async (...a: Parameters<typeof pays>) =>
    submit('Payment', await pays(...a));
  /** A bill of five, and a note for one of them. */
  const five = (rate: number) => ({
    items: [{ ...LINE, quantity: 5, rate: String(rate) }],
  });
  const note = async (invoice: string, date: string) =>
    submit(
      PI,
      (
        await c.write('create_draft_credit_note', {
          invoiceType: PI,
          invoice,
          date,
          returnReason: 'mẫu',
          lines: [{ item: LINE.item, quantity: 1 }],
        })
      ).name
    );
  const entry = async (date: string, lines: Any[]) =>
    submit(
      'JournalEntry',
      (await c.write('create_draft_journal_entry', { date, lines })).name
    );
  const against = (name: string) => ({ schemaName: PI, name });
  const vat = async (period: string, bills: string[], today = TODAY) =>
    short(await vatNotByBank(c.fyo, period, today), bills, 'vat');
  const cost = async (year: Any, bills: string[], today = TODAY) =>
    short((await costNotByBank(c.fyo, [year], today))[0], bills, 'cost');
  return {
    submit,
    cancel,
    supplier,
    draft,
    bill,
    pays,
    pay,
    five,
    note,
    entry,
    against,
    vat,
    cost,
  };
}

/** `off 5500000 500000 paidInCash 2026-08-10`, of these bills only. */
function short(
  view: NotByBankView | null,
  bills: string[],
  of: 'vat' | 'cost'
) {
  const line = (g: string) => (r: Any) =>
    `${g} ${Number(r.amount)} ${Number(r[of])} ${r.reason} ${r.on}`;
  const mine = (rows: Any[]) => rows.filter((r) => bills.includes(r.bill));
  return [
    ...mine(view!.off.rows).map(line('off')),
    ...mine(view!.back.rows).map(line('back')),
    ...mine(view!.toCheck).map(line('check')),
  ];
}

test('293: the period, and each đồng once', async (t) => {
  const c = await make(null, deduction, false);
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const k = kit(c);

  const one = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-10-20',
  });
  await k.pay(one, 5.5e6, '2026-09-10');
  t.same(
    [
      await k.vat('2026-08', [one]),
      await k.vat('2026-09', [one]),
      await k.vat('2026-10', [one]),
    ],
    [[], ['off 5500000 500000 paidInCash 2026-09-10'], []],
    'cash before the due date: the payment’s month only'
  );
  t.same(
    await k.vat('2026-Q3', [one]),
    ['off 5500000 500000 paidInCash 2026-09-10'],
    'by quarter: the payment’s quarter'
  );

  const two = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-30',
  });
  t.same(
    await k.vat('2026-09', [two]),
    ['off 5500000 500000 pastDue 2026-09-30'],
    'due on the last day, unpaid: that month'
  );
  t.same(await k.vat('2026-10', [two]), [], 'and not the next');
  t.same(
    await k.vat('2026-09', [two], '2026-09-30'),
    [],
    'on the due date itself it isn’t past due'
  );
  await k.pay(two, 5.5e6, '2026-10-01', '1121');
  t.same(
    [await k.vat('2026-09', [two]), await k.vat('2026-10', [two])],
    [
      ['off 5500000 500000 pastDue 2026-09-30'],
      ['back 5500000 500000 paidByBankLater 2026-10-01'],
    ],
    'paid by bank the day after: off in September, back in October'
  );
  t.same(
    await k.vat('2026-Q3', [two]),
    ['off 5500000 500000 pastDue 2026-09-30'],
    'the same by quarter'
  );

  const three = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-15',
  });
  await k.pay(three, 5.5e6, '2026-10-05');
  t.same(
    [await k.vat('2026-09', [three]), await k.vat('2026-10', [three])],
    [['off 5500000 500000 pastDue 2026-09-15'], []],
    'past due in September, cash in October: its VAT once'
  );
  t.same(
    await k.cost(YEAR, [three]),
    ['off 5500000 5000000 paidInCash 2026-10-05'],
    'and its cost once, before VAT'
  );

  const four = await k.bill(await k.supplier(), 5e6, '2026-09-01', {
    dueDate: '2026-09-10',
  });
  await k.pay(four, 5.5e6, '2026-09-20', '1121');
  t.same(
    [
      await k.vat('2026-09', [four]),
      await k.vat('2026-10', [four]),
      await k.cost(YEAR, [four]),
    ],
    [[], [], []],
    'late, but paid by bank in the same month: nothing'
  );

  const five = await k.bill(await k.supplier(), 10e6, '2026-08-05', {
    dueDate: '2026-09-15',
  });
  await k.pay(five, 2.2e6, '2026-08-20');
  await k.pay(five, 3.3e6, '2026-09-05', '1121');
  await k.pay(five, 1.1e6, '2026-09-25');
  await k.pay(five, 4.4e6, '2026-10-05', '1121');
  t.same(
    [
      await k.vat('2026-08', [five]),
      await k.vat('2026-09', [five]),
      await k.vat('2026-10', [five]),
    ],
    [
      ['off 2200000 200000 paidInCash 2026-08-20'],
      [
        'off 4400000 400000 pastDue 2026-09-15',
        'off 1100000 100000 paidInCash 2026-09-25',
      ],
      ['back 4400000 400000 paidByBankLater 2026-10-05'],
    ],
    'in parts, in cash and by bank: each part where it belongs'
  );

  const open = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  t.same(
    [await k.vat('2026-08', [open]), await k.vat('2026-09', [open])],
    [['check 5500000 500000 noDueDate 2026-08-05'], []],
    'no due date, unpaid: to check, in the bill’s month only'
  );
  await k.pay(open, 5.5e6, '2026-10-05');
  t.same(
    [await k.vat('2026-08', [open]), await k.vat('2026-10', [open])],
    [
      ['check 5500000 500000 noDueDate 2026-08-05'],
      ['check 5500000 500000 noDueDate 2026-10-05'],
    ],
    'then cash in October: to check in both'
  );
  const sameMonth = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  await k.pay(sameMonth, 5.5e6, '2026-08-05');
  t.same(
    await k.vat('2026-08', [sameMonth]),
    ['off 5500000 500000 paidInCash 2026-08-05'],
    'no due date, cash in the bill’s own month: that month either way'
  );

  const gone = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-10-20',
  });
  const payment = await k.pay(gone, 5.5e6, '2026-09-10');
  await k.cancel('Payment', payment);
  t.same(
    [await k.vat('2026-09', [gone]), await k.cost(YEAR, [gone])],
    [[], []],
    'a cancelled payment is nothing'
  );
  t.same(
    await k.vat('2026-10', [gone]),
    ['off 5500000 500000 pastDue 2026-10-20'],
    'and the bill is unpaid again'
  );

  const all = (await vatNotByBank(c.fyo, '2026-09', TODAY))!;
  t.equal(
    Number(all.off.total),
    all.off.rows.reduce((a, r) => a + Number(r.vat), 0),
    'the total is the rows’ VAT'
  );
  t.ok(all.note.includes('As the books stand today'), 'as the books stand');
  t.end();
});

test('293: 5 million by taxpayer and day', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const cash = async (party: string, net: number, date: string, more = {}) => {
    const name = await k.bill(party, net, date, more);
    await k.pay(name, Math.round(net * 1.1), date);
    return name;
  };
  const a = await k.supplier();
  const pair = [
    await cash(a, 4e6, '2026-08-05'),
    await cash(a, 1e6, '2026-08-05'),
  ];
  t.same(
    await k.vat('2026-08', pair),
    [
      'off 4400000 400000 paidInCash 2026-08-05',
      'off 1100000 100000 paidInCash 2026-08-05',
    ],
    'two bills of one day are one purchase'
  );
  const b = await k.supplier();
  const apart = [
    await cash(b, 4e6, '2026-08-05'),
    await cash(b, 1e6, '2026-08-06'),
  ];
  t.same(await k.vat('2026-08', apart), [], 'of two days, two purchases');

  await c.write('create_item', {
    name: 'Khác',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  const least = async (gross: number) => {
    const name = await k.bill(await k.supplier(), 0, '2026-08-07', {
      items: [
        { ...LINE, rate: '4000000' },
        { ...LINE, item: 'Khác', rate: String(gross - 4.4e6), tax: null },
      ],
    });
    await k.pay(name, gross, '2026-08-07');
    return k.vat('2026-08', [name]);
  };
  t.same(await least(4999999), [], '4,999,999: under the limit');
  t.same(
    await least(5000000),
    ['off 5000000 400000 paidInCash 2026-08-07'],
    '5,000,000: reaches it'
  );

  const code = '0109990017';
  const twice = [
    await cash(await k.supplier(code), 3e6, '2026-08-05'),
    await cash(await k.supplier(code), 3e6, '2026-08-05'),
  ];
  t.equal(
    (await k.vat('2026-08', twice)).length,
    2,
    'two records with one tax code are one supplier'
  );

  const dated = await k.supplier();
  const days = [
    await cash(dated, 3e6, '2026-08-05', { invoiceDate: '2026-07-31' }),
    await cash(dated, 3e6, '2026-08-20', { invoiceDate: '2026-07-31' }),
  ];
  t.equal(
    (await k.vat('2026-08', days)).length,
    2,
    'the VAT invoice’s date counts, not the day in the books'
  );
  t.end();
});

test('293: debit notes', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const big = await k.bill(await k.supplier(), 10e6, '2026-08-05', {
    dueDate: '2026-09-15',
    ...k.five(2e6),
  });
  await k.note(big, '2026-08-10');
  t.same(
    await k.vat('2026-09', [big]),
    ['off 8800000 800000 pastDue 2026-09-15'],
    'still over the limit: what is left of it'
  );
  const small = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-15',
    ...k.five(1e6),
  });
  await k.note(small, '2026-10-02');
  t.same(
    await k.vat('2026-09', [small]),
    ['off 5500000 500000 pastDue 2026-09-15'],
    'a note of October doesn’t change September'
  );
  const under = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-15',
    ...k.five(1e6),
  });
  await k.note(under, '2026-09-02');
  t.same(
    await k.vat('2026-09', [under]),
    ['check 4400000 400000 debitNote 2026-09-15'],
    'under it only by the note: to check'
  );
  t.end();
});

test('293: what the account says', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const account = async (number: string, parent: string) => {
    const doc = c.fyo.doc.getNewDoc('Account', {
      name: `${number} mẫu`,
      label: `${number} mẫu`,
      rootType: 'Asset',
      parentAccount: parent,
      accountNumber: number,
    } as Any);
    await doc.sync();
    return doc.name!;
  };
  const parentOf = async (code: string) =>
    String(await c.fyo.getValue('Account', c.acc(code), 'parentAccount'));
  const till = await account('11119', await parentOf('1111'));
  const moving = await account('1131', await parentOf('1111'));
  const fund = await account('1289', await parentOf('1111'));
  const due = { dueDate: '2026-10-20' };
  const paidFrom = async (from: string, paymentMethod = 'Cash') => {
    const name = await k.bill(await k.supplier(), 5e6, '2026-08-05', due);
    await k.pay(name, 5.5e6, '2026-09-10', '1111', {
      cashAccount: from,
      paymentMethod,
      ...(paymentMethod === 'Cash'
        ? {}
        : { referenceId: `X${name}`, clearanceDate: '2026-09-10' }),
    });
    return name;
  };
  const bills = new Map<string, string>();
  for (const name of [till, moving, fund])
    bills.set(name, await paidFrom(name));
  // A new account takes its parent's type; an imported one may have none.
  for (const name of [till, moving, fund])
    await c.fyo.db.update('Account', { name, accountType: null });
  t.same(
    await k.vat('2026-09', [bills.get(till)!]),
    ['off 5500000 500000 paidInCash 2026-09-10'],
    'an account under 111 without a type is cash'
  );
  for (const [name, what] of [
    [moving, '113'],
    [fund, 'another account without a type'],
  ]) {
    const bill = bills.get(name)!;
    t.same(
      await k.vat('2026-09', [bill]),
      ['check 5500000 500000 otherAccount 2026-09-10'],
      `${what}: to check`
    );
    const row = (await vatNotByBank(c.fyo, '2026-09', TODAY))!.toCheck.find(
      (r) => r.bill === bill
    )!;
    t.equal(row.account, name, 'with the account');
  }
  const says = await paidFrom(c.acc('1111'), 'Bank');
  const row = (await vatNotByBank(c.fyo, '2026-09', TODAY))!.off.rows.find(
    (r) => r.bill === says
  )!;
  t.equal(row.reason, 'paidInCash', 'the account decides');
  t.equal(row.method, 'Bank', 'and a method that says otherwise is named');

  // Journal entries that name the bill.
  const byEntry = async (from: string) => {
    const party = await k.supplier();
    const name = await k.bill(party, 5e6, '2026-08-05', due);
    await k.entry('2026-09-10', [
      {
        account: c.acc('331'),
        debit: '5500000',
        party,
        against: k.against(name),
      },
      { account: c.acc('6422'), debit: '10000' },
      { account: c.acc(from), credit: '5510000' },
    ]);
    return k.vat('2026-09', [name]);
  };
  t.same(
    [await byEntry('1111'), await byEntry('1121'), await byEntry('3388')],
    [
      ['off 5500000 500000 paidInCash 2026-09-10'],
      [],
      ['check 5500000 500000 otherAccount 2026-09-10'],
    ],
    'an entry: cash, bank, or another account (a set-off, a third party)'
  );

  // Paid to the supplier, for no bill.
  const party = await k.supplier();
  const loose = await k.bill(party, 5e6, '2026-08-05', {
    dueDate: '2026-09-15',
  });
  await k.entry('2026-09-01', [
    { account: c.acc('331'), debit: '5500000', party },
    { account: c.acc('1121'), credit: '5500000' },
  ]);
  t.same(
    await k.vat('2026-09', [loose]),
    ['check 5500000 500000 paymentNamesNoBill 2026-09-15'],
    'a payment that names no bill may be this one’s'
  );
  t.end();
});

test('293: years, old bills, and who it is for', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const dec = await k.bill(await k.supplier(), 5e6, '2026-12-20');
  await k.pay(dec, 5.5e6, '2026-12-21');
  const now = '2027-02-01';
  t.same(
    [await k.cost(YEAR, [dec], now), await k.cost(NEXT, [dec], now)],
    [['off 5500000 5000000 paidInCash 2026-12-21'], []],
    'a cost is named by the day the cash was paid'
  );
  t.equal(
    await vatNotByBank(
      (
        await make('household', undefined, false)
      ).fyo,
      '2026-08',
      TODAY
    ).then((v) => v!.off.rows.length + v!.toCheck.length),
    0,
    'nothing for a household without bills'
  );

  for (const [type, settings, vat, cost] of [
    ['micro', group(1), false, false],
    ['household', status('taxableIncome'), false, true],
  ] as const) {
    const o = await make(type, settings, false);
    const ok = kit(o);
    const name = await ok.bill(await ok.supplier(), 5e6, '2026-08-05');
    const paid = await ok.pays(name, 5.5e6, '2026-08-06');
    const asked = (
      await withCashCost(o.fyo, { schemaName: 'Payment', name: paid })
    ).cashCost;
    t.equal(!!asked, cost, `${type}: a notice before the payment: ${cost}`);
    if (asked)
      t.same(
        [asked.vat, Number(asked.cost), asked.household],
        [null, 5500000, true],
        `${type}: the cost with VAT, and no word about VAT`
      );
    await ok.submit('Payment', paid);
    t.equal((await ok.vat('2026-08', [name])).length > 0, vat, `${type}: VAT`);
    t.same(
      await ok.cost(YEAR, [name]),
      cost ? ['off 5500000 5500000 paidInCash 2026-08-06'] : [],
      `${type}: cost`
    );
  }
  t.end();
});

test('293: before the payment', async (t) => {
  const c = await make(null, deduction, false);
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const k = kit(c);
  const ask = async (schemaName: string, name: string, more = {}) =>
    (await withCashCost(c.fyo, { schemaName, name, ...more })).cashCost;
  const party = await k.supplier();
  const bill = await k.bill(party, 4e6, '2026-08-05');
  const alone = await k.pays(bill, 4.4e6, '2026-08-06');
  t.notOk(await ask('Payment', alone), '4,400,000 alone: nothing');
  const other = await k.bill(party, 1e6, '2026-08-05');
  const view = (await ask('Payment', alone))!;
  t.same(
    [Number(view.vat), Number(view.cost), view.bills[0].sameDay],
    [400000, 4000000, [other]],
    'another bill of the day brings it to the limit, and is named'
  );
  t.ok(
    view.note.includes('VAT of 400000 đồng') &&
      view.note.includes('never refuses'),
    'the agent is told, and that nothing is refused'
  );
  t.notOk(
    await ask('Payment', alone, { status: 'rejected' }),
    'not on a rejected request'
  );
  t.notOk(await ask('Payment', alone, { action: 'cancel' }), 'not on a cancel');
  t.notOk(
    await ask('Payment', await k.pays(other, 1.1e6, '2026-08-06', '1121')),
    'not from a bank'
  );
  await k.submit('Payment', alone);
  t.notOk(await ask('Payment', alone), 'not once it is posted');

  const part = await k.bill(await k.supplier(), 10e6, '2026-08-05');
  await k.pay(part, 1.1e6, '2026-08-06');
  const rest = (await ask('Payment', await k.pays(part, 9.9e6, '2026-08-07')))!;
  t.ok(
    rest.paidBefore && rest.note.includes('Only the part paid by transfer'),
    'part of it was paid in cash before'
  );

  const own = await k.supplier();
  const entered = await k.bill(own, 5e6, '2026-08-05');
  const draft = await c.write('create_draft_journal_entry', {
    date: '2026-08-06',
    lines: [
      {
        account: c.acc('331'),
        debit: '5500000',
        party: own,
        against: k.against(entered),
      },
      { account: c.acc('1111'), credit: '5500000' },
    ],
  });
  t.equal(
    Number((await ask('JournalEntry', draft.name))?.vat),
    500000,
    'a journal entry that pays it in cash'
  );

  await c.fyo.singles.Defaults!.setAndSync(
    'purchasePaymentAccount',
    c.acc('1111')
  );
  const itself = await k.draft(await k.supplier(), 5e6, '2026-08-05');
  // Set in the app: an agent's draft never pays itself.
  await c.fyo.db.update(PI, { name: itself, makeAutoPayment: true });
  t.equal(
    Number((await ask(PI, itself))?.vat),
    500000,
    'a bill that pays itself in cash, on its own approval'
  );
  await c.fyo.singles.Defaults!.setAndSync(
    'purchasePaymentAccount',
    c.acc('1121')
  );
  t.notOk(await ask(PI, itself), 'and none when it pays itself by bank');
  t.end();
});

test('293: write-offs, refunds, old bills and a micro-enterprise', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const update = (schema: string, name: string, values: Any) =>
    c.fyo.db.update(schema, { name, ...values });
  const due = { dueDate: '2026-10-20' };

  const off = await k.bill(await k.supplier(), 5e6, '2026-08-05', due);
  const written = await k.pay(off, 5.5e6, '2026-09-10');
  await update('Payment', written, { writeoff: '550000' });
  t.same(
    await k.vat('2026-09', [off]),
    [
      'off 4950000 450000 paidInCash 2026-09-10',
      'check 550000 50000 writtenOff 2026-09-10',
    ],
    'a write-off is apart from the cash'
  );

  // Ten million paid in cash, a fifth sent back and refunded in cash.
  const back = await k.bill(await k.supplier(), 0, '2026-08-05', {
    ...due,
    ...k.five(2e6),
  });
  await k.pay(back, 11e6, '2026-09-10');
  const sent = await k.note(back, '2026-09-12');
  await k.pay(sent, 2.2e6, '2026-09-13');
  t.same(
    await k.vat('2026-09', [back]),
    ['off 8800000 800000 paidInCash 2026-09-13'],
    'cash given back for a debit note comes off the cash'
  );

  // Paid mostly by bank; the part in cash was given back in cash.
  const undone = await k.bill(await k.supplier(), 0, '2026-08-05', {
    ...due,
    ...k.five(2e6),
  });
  await k.pay(undone, 8.8e6, '2026-09-09', '1121');
  await k.pay(undone, 2.2e6, '2026-09-10');
  const undoing = await k.note(undone, '2026-09-12');
  await k.pay(undoing, 2.2e6, '2026-09-13');
  t.same(
    [await k.vat('2026-09', [undone]), await k.cost(YEAR, [undone])],
    [[], []],
    'all the cash given back: nothing was paid in cash'
  );

  // Past due in September, paid by bank in October, then a fifth sent back.
  const late = await k.bill(await k.supplier(), 0, '2026-08-05', {
    dueDate: '2026-09-15',
    ...k.five(2e6),
  });
  await k.pay(late, 11e6, '2026-10-05', '1121');
  const less = await k.note(late, '2026-10-06');
  await k.pay(less, 2.2e6, '2026-10-07', '1121');
  t.same(
    await k.vat('2026-10', [late]),
    ['back 8800000 800000 paidByBankLater 2026-10-05'],
    'no more comes back than the bill still is'
  );

  // One entry pays from the till and from the bank: which part is which?
  const payee = await k.supplier();
  const mixed = await k.bill(payee, 5e6, '2026-08-05', due);
  const entry = await k.entry('2026-09-10', [
    {
      account: c.acc('331'),
      party: payee,
      debit: '5500000',
      against: k.against(mixed),
    },
    { account: c.acc('1111'), credit: '3000000' },
    { account: c.acc('1121'), credit: '2500000' },
  ]);
  const toCheck = ['check 5500000 500000 otherAccount 2026-09-10'];
  t.same(
    await k.vat('2026-09', [mixed]),
    toCheck,
    'an entry with cash and bank on its other side: to check'
  );
  const lines = (await c.fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['name', 'account'],
    filters: { parent: entry },
  })) as Any[];
  const bank = lines.find((l) => l.account === c.acc('1121'));
  await update('JournalEntryAccount', bank.name, { account: c.acc('1111') });
  t.same(
    await k.vat('2026-09', [mixed]),
    ['off 5500000 500000 paidInCash 2026-09-10'],
    'only cash there: cash'
  );
  await update('JournalEntry', entry, { entryType: 'Opening Entry' });
  t.same(
    await k.vat('2026-09', [mixed]),
    toCheck,
    'an opening entry doesn’t say how it was paid'
  );

  // An advance used for the bill leaves nothing that names no bill.
  const party = await k.supplier();
  const used = await k.bill(party, 5e6, '2026-08-05', {
    dueDate: '2026-09-15',
  });
  const own = { account: c.acc('331'), party };
  await k.entry('2026-08-01', [
    { ...own, debit: '1000000' },
    { account: c.acc('1121'), credit: '1000000' },
  ]);
  await k.entry('2026-09-02', [
    { ...own, debit: '1000000', against: k.against(used) },
    { ...own, credit: '1000000' },
  ]);
  t.same(
    await k.vat('2026-09', [used]),
    [
      'off 4500000 409091 pastDue 2026-09-15',
      'check 1000000 90909 otherAccount 2026-09-02',
    ],
    'an advance used for the bill: that part to check, the rest past due'
  );

  const old = await k.bill(await k.supplier(), 5e6, '2026-08-05', due);
  const paid = await k.pay(old, 5.5e6, '2026-09-10');
  await update(PI, old, { invoiceDate: '2025-12-14' });
  t.same(
    [await k.vat('2026-09', [old]), await k.cost(YEAR, [old])],
    [
      ['off 5500000 500000 paidInCash 2026-09-10'],
      ['check 5500000 5000000 olderRule 2026-09-10'],
    ],
    'December 14, 2025: the VAT rule holds, the income tax one not yet'
  );
  await update(PI, old, { invoiceDate: '2025-06-30' });
  t.same(
    await k.vat('2026-09', [old]),
    ['check 5500000 500000 olderRule 2026-09-10'],
    'June 30, 2025: neither'
  );
  const early = await k.bill(await k.supplier(), 5e6, '2026-05-05', {
    dueDate: '2026-05-10',
  });
  await k.pay(early, 5.5e6, '2026-06-19', '1121');
  t.same(
    await k.vat('2026-06', [early]),
    ['check 5500000 500000 olderRule 2026-06-19'],
    'paid by bank before June 20, 2026: whether it comes back is to check'
  );
  t.ok(paid, 'posted');

  const micro = await make('micro', group(4), false);
  const m = kit(micro);
  const name = await m.bill(await m.supplier(), 5e6, '2026-08-05');
  await m.pay(name, 5.5e6, '2026-08-06');
  t.same(
    [await m.vat('2026-08', [name]), await m.cost(YEAR, [name])],
    [
      ['off 5500000 500000 paidInCash 2026-08-06'],
      ['off 5500000 5000000 paidInCash 2026-08-06'],
    ],
    'a micro-enterprise that deducts VAT and pays on income: both'
  );
  t.end();
});

test('293: cash that names no bill, and the day in the books', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const cash = (party: string, date: string, from = '1111', amount = 5500000) =>
    k.entry(date, [
      { account: c.acc('331'), party, debit: String(amount) },
      { account: c.acc(from), credit: String(amount) },
    ]);
  const unnamed = (v: NotByBankView | null, party: string) =>
    (v!.namesNoBill ?? [])
      .filter((r) => r.party === party)
      .map((r) => [Number(r.amount), r.on, r.paidBy.map((p) => p.name)]);
  const year = async (party: string, y: Any = YEAR) =>
    unnamed((await costNotByBank(c.fyo, [y], TODAY))[0], party);
  const month = async (party: string, period: string) =>
    unnamed(await vatNotByBank(c.fyo, period, TODAY), party);

  for (const [dueDate, what] of [
    ['2026-09-10', 'past due'],
    [undefined, 'no due date'],
    ['2027-01-20', 'due next year'],
  ]) {
    const party = await k.supplier();
    const bill = await k.bill(
      party,
      5e6,
      '2026-08-05',
      dueDate ? { dueDate } : {}
    );
    const entry = await cash(party, '2026-08-20');
    t.same(
      await year(party),
      [[5500000, '2026-08-20', [entry]]],
      `${what}: beside the costs, with its entry`
    );
    t.same(await k.cost(YEAR, [bill]), [], `${what}: called no bill’s`);
    const aug = await k.vat('2026-08', [bill]);
    t.equal(
      aug.length + (await month(party, '2026-08')).length,
      1,
      `${what}: once on August’s VAT return`
    );
  }

  const byBank = await k.supplier();
  await k.bill(byBank, 5e6, '2026-08-05');
  await cash(byBank, '2026-08-20', '1121');
  t.same(await year(byBank), [], 'from a bank account: no');

  const moving = await k.supplier();
  await k.bill(moving, 5e6, '2026-08-05');
  const transit = c.fyo.doc.getNewDoc('Account', {
    name: '1131 mẫu',
    label: '1131 mẫu',
    rootType: 'Asset',
    parentAccount: await c.fyo.getValue(
      'Account',
      c.acc('1111'),
      'parentAccount'
    ),
    accountNumber: '1131',
  } as Any);
  await transit.sync();
  await k.entry('2026-08-20', [
    { account: c.acc('331'), party: moving, debit: '5500000' },
    { account: transit.name!, credit: '5500000' },
  ]);
  t.equal((await year(moving)).length, 1, 'from 113, which doesn’t say: yes');

  const settled = await k.supplier();
  const done = await k.bill(settled, 5e6, '2026-08-05', {
    dueDate: '2026-10-20',
  });
  await k.pay(done, 5.5e6, '2026-08-10', '1121');
  await cash(settled, '2026-08-20', '1111', 300000);
  t.same(await year(settled), [], 'their large bill is paid by bank: no');

  const small = await k.supplier();
  await k.bill(small, 1e6, '2026-08-05');
  await cash(small, '2026-08-20', '1111', 1100000);
  t.same(await year(small), [], 'no purchase reaches the limit: no');

  const ahead = await k.supplier();
  await cash(ahead, '2026-07-20');
  const after = await k.bill(ahead, 5e6, '2026-08-05', {
    dueDate: '2026-08-31',
  });
  t.equal((await year(ahead)).length, 1, 'paid before the bill: yes');
  await k.entry('2026-08-06', [
    {
      account: c.acc('331'),
      party: ahead,
      debit: '5500000',
      against: k.against(after),
    },
    { account: c.acc('331'), party: ahead, credit: '5500000' },
  ]);
  t.same(await year(ahead), [], 'then used for the bill: the bill says it');

  // Invoice of August, in the books in October: its VAT is on October's.
  const late = await k.bill(await k.supplier(), 5e6, '2026-10-05', {
    invoiceDate: '2026-08-25',
  });
  t.same(
    [await k.vat('2026-08', [late]), await k.vat('2026-10', [late])],
    [[], ['check 5500000 500000 noDueDate 2026-10-05']],
    'no due date, unpaid: beside the return that has its VAT'
  );
  await k.pay(late, 5.5e6, '2026-10-06');
  t.same(
    [await k.vat('2026-08', [late]), await k.vat('2026-10', [late])],
    [[], ['off 5500000 500000 paidInCash 2026-10-06']],
    'and paid in cash in that month: certain, once'
  );

  // Two large bills; the cash is used for one, the other stays unpaid.
  const two = await k.supplier();
  const one = await k.bill(two, 5e6, '2026-08-05', { dueDate: '2027-01-20' });
  await k.bill(two, 5e6, '2026-08-05', { dueDate: '2027-01-20' });
  await cash(two, '2026-08-10');
  t.equal((await year(two)).length, 1, 'two bills, the cash names neither');
  await k.entry('2026-08-12', [
    {
      account: c.acc('331'),
      party: two,
      debit: '5500000',
      against: k.against(one),
    },
    { account: c.acc('331'), party: two, credit: '5500000' },
  ]);
  t.same(await year(two), [], 'used for one: nothing is left for the other');
  t.end();
});

test('293: paid or due before the bill is in the books', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  await c.write('update_accounting_settings', { enablePartialPayment: true });
  const months = ['2026-08', '2026-09', '2026-10', '2026-11'];
  const each = (bill: string) =>
    Promise.all(months.map((m) => k.vat(m, [bill])));
  /** Invoice of 25 August, in the books on 5 October. */
  const late = async (dueDate?: string) => {
    const name = await k.bill(await k.supplier(), 5e6, '2026-10-05', {
      invoiceDate: '2026-08-25',
      ...(dueDate && dueDate >= '2026-10-05' ? { dueDate } : {}),
    });
    // Pacioli refuses a due date before the day in the books; a file from
    // Frappe Books can have one.
    if (dueDate && dueDate < '2026-10-05')
      await c.fyo.db.update(PI, { name, dueDate });
    return name;
  };

  for (const dueDate of [undefined, '2026-10-20', '2026-09-20', '2026-12-31']) {
    const bill = await late(dueDate);
    await k.pay(bill, 5.5e6, '2026-08-26');
    t.same(
      await each(bill),
      [[], [], ['off 5500000 500000 paidInCash 2026-08-26'], []],
      `due ${
        dueDate ?? 'on no day'
      }: on October’s return, with the day it was paid`
    );
    t.equal(
      (await k.cost(YEAR, [bill])).length,
      1,
      `due ${dueDate ?? 'on no day'}: once beside the year’s costs`
    );
  }

  const half = await late();
  await k.pay(half, 2.75e6, '2026-08-26');
  await k.pay(half, 2.75e6, '2026-10-06');
  t.same(
    await each(half),
    [[], [], ['off 5500000 500000 paidInCash 2026-10-06'], []],
    'half before, half after: both, the last day named'
  );

  const unpaid = await late('2026-09-20');
  t.same(
    await each(unpaid),
    [[], [], ['off 5500000 500000 pastDue 2026-09-20'], []],
    'due before it was booked, unpaid: off on its first return'
  );
  await k.pay(unpaid, 5.5e6, '2026-11-10', '1121');
  t.same(
    (await each(unpaid)).slice(2),
    [
      ['off 5500000 500000 pastDue 2026-09-20'],
      ['back 5500000 500000 paidByBankLater 2026-11-10'],
    ],
    'then paid by bank: back in November'
  );

  const byBank = await late('2026-09-20');
  await k.pay(byBank, 5.5e6, '2026-09-25', '1121');
  t.same(
    await each(byBank),
    [[], [], [], []],
    'paid by bank before its first return: nothing to say'
  );
  t.end();
});

test('293: a bill in another currency, and books in one', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  const party = 'NCC USD';
  await c.write('create_party', {
    name: party,
    role: 'Supplier',
    currency: 'USD',
  });
  const name = await k.draft(party, 200, '2026-08-05', {
    exchangeRate: '25000',
    payableAccount: c.acc('331'),
    dueDate: '2026-10-20',
  });
  await k.submit(PI, name);
  const doc = (await c.doc(PI, name)) as Any;
  t.equal(doc.baseGrandTotal.round(0), '5500000', '220 USD are 5,500,000 đồng');
  t.same(
    await k.vat('2026-10', [name]),
    ['off 5500000 500000 pastDue 2026-10-20'],
    'the limit and the VAT are in đồng'
  );
  const saved = c.fyo.singles.SystemSettings!.currency;
  (c.fyo.singles.SystemSettings as Any).currency = 'USD';
  t.equal(
    (await vatNotByBank(c.fyo, '2026-10', TODAY))!.unread,
    'currency',
    'books not in đồng: it says it didn’t look'
  );
  (c.fyo.singles.SystemSettings as Any).currency = saved;
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
