/**
 * Issue 293, part 2: purchases of 5 million đồng or more a bank payment can
 * still save: due soon, or past due in the running period. Synthetic (shared
 * rule 9). `today` is given, never the clock.
 */
import test from 'tape';
import { payByBankNow, vatNotByBank } from '../notByBank';
import { VIEW_ROUTES } from '../viewHttp';
import { deduction, kit } from './notByBankKit';
import { Any, closeAll, LINE, make, TOKEN } from './vatCompany287';
import { handleApprovalsRequest } from '../approverHttp';

const TODAY = '2026-09-15';

async function company() {
  const c = await make(null, deduction, false);
  await c.fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  const k = kit(c);
  /** A bill of 5.5 million of its own supplier, due that day. */
  const due = async (dueDate?: string, date = '2026-08-05', net = 5e6) =>
    k.bill(await k.supplier(), net, date, dueDate ? { dueDate } : {});
  /** `2026-09-30 5500000 500000` by bill, and what is in time. */
  const soon = async (bills: string[], today = TODAY, period = '2026-09') => {
    const v = (await vatNotByBank(c.fyo, period, today))!;
    return bills.map((b) => {
      const mine = (rows: Any[] = []) => rows.filter((r) => r.bill === b);
      const say = (g: string) => (r: Any) =>
        [
          g,
          Number(r.amount),
          Number(r.vat),
          r.payBy ?? 'too late',
          ...(r.maybePaid ? ['maybe paid'] : []),
          ...(r.drafts ?? []).map((d: Any) =>
            [
              `+ ${d.schemaName} ${d.kind}`,
              ...(d.part ? [`only ${Number(d.amount)}`] : []),
              ...(d.posted ? ['posted'] : []),
              ...(d.late ? [`late ${d.date}`] : []),
            ].join(' ')
          ),
          ...(r.drafted ? ['= all by bank in time'] : []),
        ].join(' ');
      return [
        ...mine(v.inTime?.rows).map((r) =>
          say(r.reason === 'pastDue' ? 'late' : 'soon')(r)
        ),
        ...mine(v.off.rows).map(say('off')),
        ...mine(v.toCheck).map(say('check')),
      ].join('; ');
    });
  };
  const inTime = async (today = TODAY, period = '2026-09') => {
    const v = (await vatNotByBank(c.fyo, period, today))!.inTime;
    return v && [v.late, v.soon, Number(v.total), v.payBy];
  };
  return { c, k, due, soon, inTime };
}

test('293: due soon, or past due and still in time', async (t) => {
  const { c, due, soon, inTime } = await company();
  t.equal(await inTime(), undefined, 'nothing without a bill');
  const bills = [
    await due('2026-08-31'),
    await due('2026-09-14'),
    await due('2026-09-15'),
    await due('2026-09-30'),
    await due('2026-10-01'),
    await due(),
    await due('2026-09-20', '2026-08-05', 4e6),
  ];
  t.same(
    await soon(bills),
    [
      '',
      'late 5500000 500000 2026-09-30',
      'soon 5500000 500000 2026-09-15',
      'soon 5500000 500000 2026-09-30',
      '',
      '',
      '',
    ],
    'yesterday, today and the last day; not last month’s, next month’s, undated or small'
  );
  t.same(await inTime(), [1, 2, 1500000, '2026-09-15'], 'counted apart');
  t.same(
    (await soon(bills, '2026-09-17')).slice(3, 5),
    ['soon 5500000 500000 2026-09-30', 'soon 5500000 500000 2026-10-01'],
    'and within 14 days, though the period ends before'
  );
  t.same(
    (await soon(bills, '2026-09-16')).slice(3, 5),
    ['soon 5500000 500000 2026-09-30', ''],
    'not within 15'
  );
  t.same(
    (await soon(bills, '2026-09-30')).slice(1, 4),
    [
      'late 5500000 500000 2026-09-30',
      'late 5500000 500000 2026-09-30',
      'soon 5500000 500000 2026-09-30',
    ],
    'on the period’s last day: that day'
  );
  t.same(
    (await soon(bills, '2026-10-01')).slice(1, 5),
    [
      'off 5500000 500000 too late',
      'off 5500000 500000 too late',
      'off 5500000 500000 too late',
      '',
    ],
    'the period is over: as part 1 says it, no day to pay by'
  );
  t.equal(await inTime('2026-10-01'), undefined, 'and nothing in time');
  t.same(
    await soon(bills, TODAY, '2026-Q3'),
    [
      'late 5500000 500000 2026-09-30',
      'late 5500000 500000 2026-09-30',
      'soon 5500000 500000 2026-09-15',
      'soon 5500000 500000 2026-09-30',
      '',
      'check 5500000 500000 too late',
      '',
    ],
    'by quarter: until the quarter ends'
  );
  const v = (await vatNotByBank(c.fyo, '2026-09', TODAY))!;
  t.same(
    [
      v.inTime!.rows.map((r) => r.reason),
      Number(v.inTime!.total),
      Number(v.off.total),
    ],
    [['pastDue', 'dueSoon', 'dueSoon'], 1500000, 0],
    'past due first; its VAT hasn’t come off yet'
  );
  t.end();
});

test('293: what is paid, sent back or drafted', async (t) => {
  const { c, k, due, soon, inTime } = await company();
  const part = await due('2026-09-25', '2026-08-05', 10e6);
  await k.pay(part, 3.3e6, '2026-09-01', '1121');
  await k.pay(part, 2.2e6, '2026-09-02');
  t.same(
    await soon([part]),
    ['soon 5500000 500000 2026-09-25; off 2200000 200000 too late'],
    'only the part not paid; the cash is lost already'
  );
  await k.pay(part, 5.5e6, '2026-09-10', '1121');
  t.same(
    await soon([part]),
    ['off 2200000 200000 too late'],
    'paid by bank: no reminder'
  );
  t.equal(await inTime(), undefined, 'nor a count');

  const party = await k.supplier();
  const back = await k.bill(party, 0, '2026-08-05', {
    ...k.five(1.2e6),
    dueDate: '2026-09-25',
  });
  await k.note(back, '2026-09-05');
  t.same(
    await soon([back]),
    ['soon 5280000 480000 2026-09-25'],
    'less what was sent back'
  );
  await k.note(back, '2026-09-06');
  t.same(
    await soon([back]),
    ['soon 3960000 360000 2026-09-25'],
    'still named when only a debit note brings it under 5 million'
  );

  const other = await k.supplier();
  const loose = await k.bill(other, 5e6, '2026-08-05', {
    dueDate: '2026-09-25',
  });
  const before = await inTime();
  await k.entry('2026-09-03', [
    { account: c.acc('331'), party: other, debit: '1000000' },
    { account: c.acc('1121'), credit: '1000000' },
  ]);
  t.same(
    await soon([loose]),
    ['soon 5500000 500000 2026-09-25 maybe paid'],
    'a payment that names no bill may be for it'
  );
  t.same(
    [before, await inTime()],
    [
      [0, 2, 860000, '2026-09-25'],
      [0, 1, 360000, '2026-09-25'],
    ],
    'so it isn’t counted'
  );

  const drafted = await due('2026-09-25');
  await k.pays(drafted, 5.5e6, '2026-09-16', '1121');
  t.same(
    await soon([drafted]),
    ['soon 5500000 500000 2026-09-25 + Payment bank = all by bank in time'],
    'a draft that pays it'
  );
  const late = await due('2026-09-10');
  await k.pays(late, 5.5e6, '2026-09-16');
  await c.write('create_draft_journal_entry', {
    date: '2026-09-16',
    lines: [
      {
        account: c.acc('331'),
        party: (await c.doc('PurchaseInvoice', late)).party,
        debit: '1000000',
        against: k.against(late),
      },
      { account: c.acc('1121'), credit: '1000000' },
    ],
  });
  t.same(
    await soon([late]),
    [
      'late 5500000 500000 2026-09-30 + Payment cash + JournalEntry bank only 1000000',
    ],
    'in cash, or as an entry of a part; past due too'
  );
  t.end();
});

test('293: drafts of a part or too late, and payments dated later', async (t) => {
  const { c, k, due, soon } = await company();
  const home = async () => (await payByBankNow(c.fyo, TODAY))!.drafted;
  const row = 'late 5500000 500000 2026-09-30';
  const entry = async (bill: string, lines: [string, number][]) =>
    c.write('create_draft_journal_entry', {
      date: '2026-09-16',
      lines: [
        {
          account: c.acc('331'),
          party: (await c.doc('PurchaseInvoice', bill)).party,
          debit: String(lines.reduce((a, [, x]) => a + x, 0)),
          against: k.against(bill),
        },
        ...lines.map(([from, x]) => ({
          account: c.acc(from),
          credit: String(x),
        })),
      ],
    });
  const part = await due('2026-09-10');
  await k.pays(part, 1e6, '2026-09-16', '1121');
  t.same(
    [await soon([part]), await home()],
    [[`${row} + Payment bank only 1000000`], 0],
    'a part: how much, and Home doesn’t call it entered'
  );
  await entry(part, [['1121', 4.5e6]]);
  t.same(
    [await soon([part]), await home()],
    [
      [
        `${row} + Payment bank only 1000000 + JournalEntry bank only 4500000 = all by bank in time`,
      ],
      1,
    ],
    'two that pay all of it'
  );
  const late = await due('2026-09-10');
  await k.pays(late, 5.5e6, '2026-10-01', '1121');
  t.same(
    [await soon([late]), await home()],
    [[`${row} + Payment bank late 2026-10-01`], 1],
    'dated after the last day'
  );
  const last = await due('2026-09-10');
  await k.pays(last, 5.5e6, '2026-09-30', '1121');
  t.same(
    [await soon([last]), await home()],
    [[`${row} + Payment bank = all by bank in time`], 2],
    'on the last day: in time'
  );
  const mixed = await due('2026-09-10');
  await entry(mixed, [
    ['1121', 3e6],
    ['1111', 2.5e6],
  ]);
  t.same(
    await soon([mixed]),
    [`${row} + JournalEntry unknown`],
    'an entry from cash and bank together: it doesn’t say'
  );
  const posted = await due('2026-09-10');
  await k.pay(posted, 5.5e6, '2026-09-25', '1121');
  t.same(
    [await soon([posted]), await home()],
    [[`${row} + Payment bank posted = all by bank in time`], 3],
    'posted with a later date: named, so that it isn’t paid twice'
  );
  t.same(
    await soon([posted], '2026-09-25'),
    [''],
    'and from that day it is paid'
  );
  const today = await due('2026-09-10');
  await k.pay(today, 1e6, TODAY, '1121');
  t.same(
    await soon([today]),
    ['late 4500000 409091 2026-09-30'],
    'a part posted for today: only the rest is open, and nothing to come'
  );
  const letGo = await due('2026-09-10');
  const less = await k.pays(letGo, 5.5e6, '2026-09-16', '1121');
  await c.fyo.db.update('Payment', { name: less, writeoff: '500000' });
  t.same(
    await soon([letGo]),
    [`${row} + Payment bank only 5000000`],
    'what a draft writes off isn’t paid by bank'
  );
  const back = await due('2026-09-10');
  const refund = await k.pays(back, 1e6, '2026-09-16', '1121');
  await c.fyo.db.update('Payment', { name: refund, paymentType: 'Receive' });
  t.same(
    await soon([back]),
    [row],
    'money the supplier gives back pays nothing'
  );
  t.end();
});

test('293: who isn’t reminded, and the tax calendar', async (t) => {
  for (const [type, settings] of [
    [null, { vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' } }],
    ['household', undefined],
  ] as const) {
    const c = await make(type, settings, false);
    const k = kit(c);
    const b = await k.bill(await k.supplier(), 6e6, '2026-08-05', {
      dueDate: '2026-09-25',
    });
    const v = (await vatNotByBank(c.fyo, '2026-09', TODAY))!;
    t.same(
      [v.inTime, v.off.rows.length],
      [undefined, 0],
      `${type ?? 'direct method'}: ${b}`
    );
  }
  const c = await make(null, deduction);
  const { name } = await c.bill({
    items: [{ ...LINE, rate: '5000000' }],
    dueDate: '2026-09-25',
  });
  await c.post('PurchaseInvoice', name);
  const calendar = await c.read('get_tax_calendar', {
    asOf: TODAY,
    horizon: '12months',
    vatFrequency: 'monthly',
  });
  t.same(
    calendar.notByBank?.periods,
    [
      {
        period: '2026-09',
        bills: 1,
        off: '0',
        back: '0',
        toCheck: 0,
        inTime: { late: 0, soon: 1, total: '500000', payBy: '2026-09-25' },
      },
    ],
    'for the running period'
  );
  t.end();
});

test('293: a debit note after the VAT came off', async (t) => {
  const { c, k } = await company();
  const five = async (more: Any) =>
    k.bill(await k.supplier(), 0, '2026-08-05', { ...k.five(2e6), ...more });
  const months = ['2026-08', '2026-09', '2026-10', '2026-11'];
  const all = async (bill: string) => {
    const out = [];
    for (const m of months)
      out.push(
        ...(await k.vat(m, [bill], '2026-12-31')).map(
          (r) => `${m.slice(5)} ${r}`
        )
      );
    return out;
  };
  const due = { dueDate: '2026-09-10' };

  const one = await five(due);
  const note = await k.note(one, '2026-10-06');
  await k.pay(one, 8.8e6, '2026-11-05', '1121');
  t.same(
    await all(one),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 check 2200000 200000 offTwicePastDue 2026-10-06',
      '11 back 8800000 800000 paidByBankLater 2026-11-05',
    ],
    'past due, then sent back, then the rest by bank: 200,000 twice'
  );
  const row = (await vatNotByBank(c.fyo, '2026-10', '2026-12-31'))!.toCheck;
  t.same(
    row.map((r) => r.paidBy),
    [[{ schemaName: 'PurchaseInvoice', name: note }]],
    'with the debit note'
  );

  const same = await five(due);
  await k.note(same, '2026-09-20');
  t.same(
    await all(same),
    ['09 off 8800000 800000 pastDue 2026-09-10'],
    'in the month it was due: nothing twice'
  );

  const paid = await five(due);
  await k.pay(paid, 11e6, '2026-10-05', '1121');
  await k.note(paid, '2026-11-06');
  t.same(
    await all(paid),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 back 11000000 1000000 paidByBankLater 2026-10-05',
    ],
    'after it came back: nothing twice'
  );

  const both = await five(due);
  await k.pay(both, 8.8e6, '2026-10-05', '1121');
  await k.note(both, '2026-10-06');
  t.same(
    await all(both),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 back 8800000 800000 paidByBankLater 2026-10-05',
      '10 check 2200000 200000 offTwicePastDue 2026-10-06',
    ],
    'the rest by bank in the same month'
  );

  const full = await five(due);
  await k.pay(full, 11e6, '2026-10-05', '1121');
  await k.note(full, '2026-10-06');
  t.same(
    await all(full),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 back 8800000 800000 paidByBankLater 2026-10-05',
      '10 check 2200000 200000 offTwicePastDue 2026-10-06',
    ],
    'all by bank first: only the goods kept come back'
  );
  const most = await five(due);
  await k.pay(most, 9.9e6, '2026-09-05', '1121');
  await k.note(most, '2026-10-06');
  t.same(
    await all(most),
    [
      '09 off 1100000 100000 pastDue 2026-09-10',
      '10 check 1100000 100000 offTwicePastDue 2026-10-06',
    ],
    'most by bank in time: no more goes twice than came off'
  );

  const two = await five(due);
  const first = await k.note(two, '2026-10-06');
  const second = await k.note(two, '2026-11-06');
  const notes = [];
  for (const m of ['2026-10', '2026-11', '2026-12'])
    for (const r of (await vatNotByBank(c.fyo, m, '2026-12-31'))!.toCheck)
      if (r.bill === two)
        notes.push([m, Number(r.vat), r.paidBy.map((p) => p.name)]);
  t.same(
    notes,
    [
      ['2026-10', 200000, [first]],
      ['2026-11', 200000, [second]],
    ],
    'two debit notes: each on its own return'
  );

  for (const [more, what] of [
    [{ dueDate: '2026-12-10' }, 'due later'],
    [{}, 'no due date'],
  ] as const) {
    const cash = await five(more);
    await k.pay(cash, 11e6, '2026-08-05');
    await k.note(cash, '2026-10-06');
    t.same(
      await all(cash),
      [
        '08 off 11000000 1000000 paidInCash 2026-08-05',
        '10 check 2200000 200000 offTwiceCash 2026-10-06',
      ],
      `paid in cash, ${what}: the same`
    );
  }

  const open = await five({ dueDate: '2026-12-10' });
  await k.pay(open, 5.5e6, '2026-08-05');
  await k.note(open, '2026-10-06');
  t.same(
    await all(open),
    ['08 off 5500000 500000 paidInCash 2026-08-05'],
    'half in cash, the rest not due: the note is of the rest'
  );

  // Dated before 1 July 2025: whether anything came off isn't sure.
  const free = 'Không thuế';
  await c.write('create_item', {
    name: free,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: c.acc('5113'),
    expenseAccount: c.acc('6422'),
    tax: null,
  });
  const half = async () =>
    k.bill(await k.supplier(), 0, '2026-08-05', {
      items: [
        { ...LINE, rate: '5000000' },
        { ...LINE, item: free, rate: '5000000', tax: null },
      ],
      ...due,
    });
  const off = '09 off 10500000 500000 pastDue 2026-09-10';
  const without = await half();
  await k.note(without, '2026-10-06', 1, free);
  t.same(
    await all(without),
    [off],
    'goods without VAT sent back: nothing twice'
  );
  const withVat = await half();
  await k.note(withVat, '2026-10-06', 1);
  t.same(
    await all(withVat),
    [off, '10 check 5500000 500000 offTwicePastDue 2026-10-06'],
    'the goods with all the VAT: all of it'
  );
  await k.pay(withVat, 5e6, '2026-11-05', '1121');
  t.equal((await all(withVat)).length, 2, 'the rest has no VAT to bring back');
  // 16 million, VAT 1 million; 8 million by bank in time, so 500,000 came off.
  // Of the 10.5 million kept, 2.5 aren't paid: 119,048 of 500,000 stays off.
  const some = await k.bill(await k.supplier(), 0, '2026-08-05', {
    items: [
      { ...LINE, quantity: 2, rate: '5000000' },
      { ...LINE, item: free, rate: '5000000', tax: null },
    ],
    ...due,
  });
  await k.pay(some, 8e6, '2026-09-05', '1121');
  await k.note(some, '2026-10-06', 1);
  t.same(
    await all(some),
    [
      '09 off 8000000 500000 pastDue 2026-09-10',
      '10 check 5500000 380952 offTwicePastDue 2026-10-06',
    ],
    'of the VAT that came off, less what stays off for the goods kept'
  );

  // Nothing left of the bill.
  const gone = await five(due);
  await k.note(gone, '2026-10-06', 5);
  t.same(
    await all(gone),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 check 11000000 1000000 offTwicePastDue 2026-10-06',
    ],
    'all sent back, unpaid'
  );
  const goneCash = await five({ dueDate: '2026-12-10' });
  await k.pay(goneCash, 11e6, '2026-08-20');
  await k.note(goneCash, '2026-10-06', 5);
  t.same(
    await all(goneCash),
    [
      '08 off 11000000 1000000 paidInCash 2026-08-20',
      '10 check 11000000 1000000 offTwiceCash 2026-10-06',
    ],
    'all sent back, paid in cash'
  );
  const slowly = await five(due);
  await k.note(slowly, '2026-10-06', 2);
  await k.note(slowly, '2026-11-06', 3);
  t.same(
    await all(slowly),
    [
      '09 off 11000000 1000000 pastDue 2026-09-10',
      '10 check 4400000 400000 offTwicePastDue 2026-10-06',
      '11 check 6600000 600000 offTwicePastDue 2026-11-06',
    ],
    'in two goes'
  );
  const unsure = await five(due);
  await k.entry('2026-09-05', [
    {
      account: c.acc('331'),
      party: (await c.doc('PurchaseInvoice', unsure)).party,
      debit: '11000000',
      against: k.against(unsure),
    },
    { account: c.acc('3388'), credit: '11000000' },
  ]);
  await k.note(unsure, '2026-10-06');
  t.same(
    (await all(unsure)).filter((r) => r.includes('offTwice')),
    [],
    'paid from an account that doesn’t say: it didn’t surely come off'
  );
  const nearly = await five(due);
  await k.entry('2026-09-05', [
    {
      account: c.acc('331'),
      party: (await c.doc('PurchaseInvoice', nearly)).party,
      debit: '9900000',
      against: k.against(nearly),
    },
    { account: c.acc('3388'), credit: '9900000' },
  ]);
  await k.note(nearly, '2026-10-06');
  t.same(
    (await all(nearly)).filter((r) => r.includes('offTwice')),
    ['10 check 1100000 100000 offTwicePastDue 2026-10-06'],
    'most of it from there: the rest did'
  );

  const older = await k.bill(await k.supplier(), 0, '2025-06-15', {
    ...k.five(2e6),
    dueDate: '2025-06-30',
  });
  await k.note(older, '2026-10-06');
  t.same(await all(older), [], 'a bill under the older rule: not named');
  t.end();
});

/** What Home reads of one table, and its card. */
function readingOf(c: Any) {
  const db = c.fyo.db as Any;
  const read = db.getAllRaw.bind(db);
  return async (schemaName: string) => {
    const asked: Any[] = [];
    db.getAllRaw = (s: string, options: Any) => {
      if (s === schemaName) asked.push(options);
      return read(s, options);
    };
    const card = await payByBankNow(c.fyo, TODAY);
    db.getAllRaw = read;
    return { asked, card };
  };
}

test('293: for Home, the books are read only when a bill is due', async (t) => {
  const { c, k, due, soon } = await company();
  await due('2026-08-31');
  await due();
  await due('2026-10-20');
  const idle = await readingOf(c)('Payment');
  t.same([idle.asked.length, idle.card], [0, null], 'none due: no books read');
  // Its due date is last month's, but it came into the books in this one.
  const entered = await k.bill(await k.supplier(), 5e6, '2026-09-08', {
    invoiceDate: '2026-08-05',
    dueDate: '2026-09-30',
  });
  // As older books have it; the tools refuse a due date before the entry.
  await c.fyo.db.update('PurchaseInvoice', {
    name: entered,
    dueDate: '2026-08-31',
  });
  t.same(
    [(await payByBankNow(c.fyo, TODAY))?.late, (await soon([entered]))[0]],
    [1, 'late 5500000 500000 2026-09-30'],
    'entered after its due date: past due from then'
  );
  await k.pay(entered, 5.5e6, '2026-09-20', '1121');
  const later = (await payByBankNow(c.fyo, TODAY))!;
  t.same(
    [later.late, later.drafted],
    [1, 1],
    'a payment dated after today: still there, and entered'
  );
  t.equal(await payByBankNow(c.fyo, '2026-09-21'), null, 'from that day: paid');
  t.end();
});

test('293: for Home, each bill alone in the books', async (t) => {
  for (const [what, date, more, today, want] of [
    [
      'the invoice’s day after the entry and the due date',
      '2026-08-28',
      { invoiceDate: '2026-09-05', dueDate: '2026-08-28' },
      TODAY,
      [1, 0, '2026-09-30'],
    ],
    [
      'the same, its day still to come',
      '2026-08-28',
      { invoiceDate: '2026-09-20', dueDate: '2026-08-30' },
      TODAY,
      [0, 1, '2026-09-20'],
    ],
    [
      'due on the last of the 14 days',
      '2026-08-05',
      { dueDate: '2026-10-04' },
      '2026-09-20',
      [0, 1, '2026-10-04'],
    ],
    [
      'and a day later',
      '2026-08-05',
      { dueDate: '2026-10-05' },
      '2026-09-20',
      null,
    ],
    [
      'due before 20 June 2026',
      '2026-06-01',
      { dueDate: '2026-06-19' },
      '2026-06-25',
      null,
    ],
    [
      'due on 20 June 2026',
      '2026-06-01',
      { dueDate: '2026-06-20' },
      '2026-06-25',
      [1, 0, '2026-06-30'],
    ],
    [
      'a bill of before 1 July 2025',
      '2025-06-30',
      { dueDate: '2026-09-20' },
      TODAY,
      null,
    ],
  ] as [string, string, Any, string, Any][]) {
    const { c, k } = await company();
    await k.bill(await k.supplier(), 5e6, date, more);
    const card = await payByBankNow(c.fyo, today);
    const list = (await vatNotByBank(c.fyo, today.slice(0, 7), today))!.inTime;
    const short = (v: Any) => (v ? [v.late, v.soon, v.payBy] : null);
    t.same([short(card), short(list)], [want, want], what);
  }
  const { c, k } = await company();
  const party = await k.supplier();
  const bill = await k.bill(party, 5e6, '2026-08-05', {
    dueDate: '2026-09-25',
  });
  await k.entry('2026-09-03', [
    { account: c.acc('331'), party, debit: '1000000' },
    { account: c.acc('1121'), credit: '1000000' },
  ]);
  await k.pays(bill, 5.5e6, '2026-09-16', '1121');
  await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-25',
  });
  const card = (await payByBankNow(c.fyo, TODAY))!;
  t.same(
    [card.soon, card.drafted],
    [1, 0],
    'one that may be paid already isn’t counted as entered either'
  );
  t.end();
});

test('293: for Home, the running period', async (t) => {
  const { c, k, due } = await company();
  const reading = readingOf(c);
  t.equal(await payByBankNow(c.fyo, TODAY), null, 'nothing to pay: null');
  const late = await due('2026-09-10');
  const soon = await due('2026-09-25');
  await due('2026-11-20');
  t.same(
    await payByBankNow(c.fyo, TODAY),
    {
      period: '2026-09',
      late: 1,
      soon: 1,
      total: '1000000',
      payBy: '2026-09-25',
      drafted: 0,
    },
    'by month until a frequency is saved'
  );
  await k.pays(late, 5.5e6, '2026-09-16', '1121');
  await k.pays(soon, 5.5e6, '2026-09-16');
  t.equal(
    (await payByBankNow(c.fyo, TODAY))!.drafted,
    1,
    'drafts by bank only, not in cash'
  );
  const lines = (await reading('PaymentFor')).asked.filter((o) => {
    const [op, names] = o.filters?.parent ?? [];
    return op === 'in' && names.length === 2;
  });
  t.equal(lines.length, 1, 'the lines of the two drafts alone are read');
  const saved = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'mẫu',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => c.fyo } as Any
  )) as Any;
  t.equal(saved.status, 200, 'filed by quarter');
  const q3 = (await payByBankNow(c.fyo, TODAY))!;
  const q4 = (await payByBankNow(c.fyo, '2026-10-15'))!;
  t.same(
    [q3.period, q3.payBy, q4.period, q4.late, q4.soon, q4.payBy],
    ['2026-Q3', '2026-09-25', '2026-Q4', 0, 1, '2026-11-20'],
    'then by quarter, and what was due in the last one is over'
  );
  t.ok((VIEW_ROUTES as readonly string[]).includes('pay-by-bank'), 'a view');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
