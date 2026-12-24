/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 293, part 2: a person, or a Delegate, answers when a purchase bill
 * was due by contract, or how a payment was made that its account doesn't
 * tell. It moves a bill between the lists and changes nothing else.
 * Synthetic company (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import {
  answerPurchasePayment,
  PurchasePaymentAnswerInput,
} from '../answerPurchasePayment';
import { purchaseAnswers } from '../purchasePaymentAnswers';
import { costNotByBank, payByBankNow, vatNotByBank } from '../notByBank';
import { deduction, kit, YEAR } from './notByBankKit';
import { Any, closeAll, LINE, make, PI } from './vatCompany287';

pinClock('2026-12-31T09:00:00+07:00');
const owner = {
  approverId: 'Chủ Thử',
  approverKind: 'human' as const,
  credential: 'owner',
};
const delegate = {
  ...owner,
  approverId: 'Delegate Thử',
  approverKind: 'delegate' as const,
};

test('issue 293: answers about purchase bills', async (t) => {
  const c = await make(null, deduction, false);
  const k = kit(c);
  await c.write('update_accounting_settings', { enablePartialPayment: true });
  const papers = 'Hợp đồng 12/2026, điều 4';
  const give = (input: Partial<PurchasePaymentAnswerInput>) =>
    answerPurchasePayment(c.fyo, { ...owner, ...input } as Any);
  const about = (invoice: string, day: string, dueDate?: string) => ({
    bills: [{ invoice, day, ...(dueDate ? { dueDate } : {}) }],
  });
  const refused = async (input: Any, reason: string, says: string) => {
    const rows = await c.fyo.db.count('PurchasePaymentAnswer');
    const actions = await c.fyo.db.count('ApproverAction');
    try {
      await give(input);
      t.fail(says);
    } catch (e: Any) {
      t.equal(e.details?.reason ?? e.details?.field, reason, says);
    }
    t.same(
      [
        await c.fyo.db.count('PurchasePaymentAnswer'),
        await c.fyo.db.count('ApproverAction'),
      ],
      [rows, actions],
      'and nothing recorded'
    );
  };
  const months = async (b: string) =>
    (
      await Promise.all(
        ['2026-08', '2026-09', '2026-10', '2026-11'].map(async (p) =>
          (await k.vat(p, [b])).map((r) => `${p.slice(5)} ${r}`)
        )
      )
    ).flat();
  /** Paid from 3388, which says neither cash nor bank. */
  const other = async (b: string, date: string, amount: number) =>
    k.entry(date, [
      {
        account: c.acc('331'),
        party: (await c.doc(PI, b)).party,
        debit: String(amount),
        against: k.against(b),
      },
      { account: c.acc('3388'), credit: String(amount) },
    ]);
  /** What the lists say goes by an answer: `09 agreed 2026-09-10 Chủ Thử`. */
  const byAnswer = async (b: string) =>
    (
      await Promise.all(
        ['2026-08', '2026-09', '2026-10', '2026-11'].map(async (p) =>
          ((await vatNotByBank(c.fyo, p, '2026-12-31'))!.answered ?? [])
            .filter((r) => r.bill === b)
            .map((r) =>
              [
                p.slice(5),
                r.answer,
                r.dueDate ?? r.countsFrom ?? '-',
                r.by,
              ].join(' ')
            )
        )
      )
    ).flat();
  const entry = (name: string) => ({ schemaName: 'JournalEntry', name });

  // --- the due date
  const undated = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  await c.fyo.db.update(PI, { name: undated, dueDate: null });
  t.same(
    await months(undated),
    ['08 check 5500000 500000 noDueDate 2026-08-05'],
    'no due date: to check'
  );
  const agreed = {
    about: 'dueDate' as const,
    answer: 'agreed' as const,
    papers,
    inWriting: true,
  };
  await refused(
    {
      ...agreed,
      ...about(undated, '2026-08-05', '2026-09-10'),
      inWriting: false,
    },
    'NOT_IN_WRITING',
    'a date that isn’t in a contract'
  );
  await refused(
    { ...agreed, ...about(undated, '2026-08-05', '2026-08-04') },
    'dueDate',
    'due before the bill'
  );
  await refused(
    { ...agreed, ...about(undated, '2026-08-06', '2026-09-10') },
    'BILL_CHANGED',
    'another day than the page showed'
  );
  const first = await give({
    ...agreed,
    ...about(undated, '2026-08-05', '2026-09-10'),
  });
  t.same(
    await months(undated),
    ['09 off 5500000 500000 pastDue 2026-09-10'],
    'due in September by the contract'
  );
  t.same(
    await give({ ...agreed, ...about(undated, '2026-08-05', '2026-09-10') }),
    { changed: false, bills: [], actionId: null },
    'the same again: no row'
  );
  await give({
    ...delegate,
    ...agreed,
    ...about(undated, '2026-08-05', '2026-10-10'),
  });
  t.same(
    await months(undated),
    ['10 off 5500000 500000 pastDue 2026-10-10'],
    'the latest counts'
  );
  t.same(
    await byAnswer(undated),
    ['08 agreed 2026-10-10 Delegate Thử', '10 agreed 2026-10-10 Delegate Thử'],
    'named in the months of its day and its date, with who answered'
  );
  const rows = (await c.fyo.db.getAllRaw('PurchasePaymentAnswer', {
    fields: ['name', 'approverId', 'approverKind', 'credential', 'actionId'],
    filters: { invoice: undated },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  t.same(
    rows.map((r) => [r.name, r.approverId, r.approverKind, r.credential]),
    [
      [`${undated}-0001`, 'Chủ Thử', 'human', 'owner'],
      [`${undated}-0002`, 'Delegate Thử', 'delegate', 'owner'],
    ],
    'who answered, a Delegate as a Delegate'
  );
  t.equal(rows[0].actionId, first.actionId, 'with its approver action');

  // --- a payment its account doesn't tell
  const unclear = await k.bill(await k.supplier(), 5e6, '2026-08-05', {
    dueDate: '2026-09-10',
  });
  const by = await other(unclear, '2026-08-20', 5.5e6);
  const asked = ['08 check 5500000 500000 otherAccount 2026-08-20'];
  t.same(await months(unclear), asked, 'an account that doesn’t say');
  const pays = {
    about: 'payment' as const,
    payment: entry(by),
    ...about(unclear, '2026-08-05'),
  };
  for (const answer of [
    'setOffGoods',
    'setOffDebt',
    'thirdParty',
    'employee',
  ] as const) {
    await refused(
      { ...pays, ...delegate, answer, papers, day: '2026-08-25' },
      'NEEDS_PERSON',
      `${answer}: not a Delegate`
    );
    await refused({ ...pays, answer, papers }, 'day', `${answer}: its day`);
    await refused(
      { ...pays, answer, day: '2026-08-25' },
      'papers',
      `${answer}: its papers`
    );
    await give({ ...pays, answer, papers, day: '2026-08-25' });
    t.same(await months(unclear), [], `${answer}: without cash`);
  }
  await refused(
    { ...pays, ...delegate, answer: 'cash' },
    'NEEDS_PERSON',
    'a Delegate can’t replace a person’s'
  );
  await refused(
    { ...pays, ...delegate, answer: 'undone' },
    'NEEDS_PERSON',
    'nor take it back'
  );
  await refused(
    { ...pays, answer: 'thirdParty', papers, day: '2027-01-01' },
    'day',
    'not a day to come'
  );
  await give({ ...pays, answer: 'thirdParty', papers, day: '2026-07-20' });
  t.same(await months(unclear), [], 'paid in advance');
  t.same(
    await byAnswer(unclear),
    ['08 thirdParty 2026-07-20 Chủ Thử'],
    'from before the bill: it counts on the bill’s day, and its own is said'
  );
  await give({ ...pays, answer: 'setOffGoods', papers, day: '2026-10-05' });
  t.same(
    await months(unclear),
    [
      '09 off 5500000 500000 pastDue 2026-09-10',
      '10 back 5500000 500000 paidByBankLater 2026-10-05',
    ],
    'signed after the due date: off when due, back when signed'
  );
  t.same(
    await byAnswer(unclear),
    ['08', '09', '10'].map((m) => `${m} setOffGoods 2026-10-05 Chủ Thử`),
    'named in every month whose list it changes'
  );
  const [costs] = await costNotByBank(c.fyo, [YEAR], '2026-12-31');
  t.same(
    costs!.answered!.map((r) => [r.bill, r.about, r.amount, r.papers]),
    [[unclear, 'payment', '5500000', papers]],
    'beside the costs: payments only, a due date changes nothing there'
  );
  await give({ ...pays, answer: 'undone' });
  t.same(await months(unclear), asked, 'taken back: asked again');
  t.same(await byAnswer(unclear), [], 'and no longer named as answered');
  await refused(
    { ...pays, answer: 'undone' },
    'NOTHING_TO_UNDO',
    'nothing left to take back'
  );
  await give({ ...pays, ...delegate, answer: 'cash' });
  t.same(
    await months(unclear),
    ['08 off 5500000 500000 paidInCash 2026-08-20'],
    'in cash'
  );
  t.same(
    await k.cost(YEAR, [unclear]),
    ['off 5500000 5000000 paidInCash 2026-08-20'],
    'and beside the costs'
  );
  await give({ ...pays, ...delegate, answer: 'bank' });
  t.same([await months(unclear), await k.cost(YEAR, [unclear])], [[], []]);
  await give({
    ...agreed,
    ...about(unclear, '2026-08-05', '2026-11-10'),
  });
  await give({
    about: 'dueDate',
    answer: 'undone',
    ...about(unclear, '2026-08-05'),
  });
  t.same(
    await months(unclear),
    [],
    'one answer’s taking back leaves the other'
  );

  // --- a rest in cash after a set-off
  const some = await k.bill(await k.supplier(), 1e7, '2026-08-05', {
    dueDate: '2026-09-10',
  });
  const part = await other(some, '2026-08-20', 6.5e6);
  await k.pay(some, 4.5e6, '2026-08-21');
  t.equal((await months(some)).length, 2, 'cash, and one that doesn’t say');
  const settles = { about: 'payment' as const, payment: entry(part) };
  await give({
    ...settles,
    ...about(some, '2026-08-05'),
    answer: 'setOffDebt',
    papers,
    day: '2026-08-20',
  });
  t.same(await months(some), [], '4,500,000 may be in cash');
  await give({ ...settles, ...about(some, '2026-08-05'), answer: 'bank' });
  t.same(
    await months(some),
    ['08 off 4500000 409091 paidInCash 2026-08-21'],
    'not after a payment by bank'
  );

  // --- only what is asked, and only the very documents
  const cash = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  const inCash = await k.pay(cash, 5.5e6, '2026-08-20');
  await refused(
    {
      ...about(cash, '2026-08-05'),
      about: 'payment',
      answer: 'bank',
      payment: { schemaName: 'Payment', name: inCash },
    },
    'NOT_ASKED',
    'what the books show as cash stays cash'
  );
  const small = await k.bill(await k.supplier(), 1e6, '2026-08-05');
  await refused(
    { ...agreed, ...about(small, '2026-08-05', '2026-09-10') },
    'NOT_ASKED',
    'a bill under the limit'
  );
  await refused(
    { ...about(undated, '2026-08-05'), about: 'dueDate', answer: 'bank' },
    'answer',
    'an answer to the other question'
  );
  // An entry with a part in cash: the answer is for the other part only.
  const split = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  const both = await k.entry('2026-08-20', [
    {
      account: c.acc('331'),
      party: (await c.doc(PI, split)).party,
      debit: '5500000',
      against: k.against(split),
    },
    { account: c.acc('3388'), credit: '3300000' },
    { account: c.acc('1111'), credit: '2200000' },
  ]);
  await refused(
    {
      ...about(split, '2026-08-05'),
      about: 'payment',
      answer: 'bank',
      payment: entry(both),
    },
    'NOT_ASKED',
    'one answer for all of it would hide the cash the books show'
  );
  const row = (await vatNotByBank(c.fyo, '2026-08'))!.toCheck.find(
    (r) => r.bill === split
  );
  t.ok(row?.withCash, 'and the row says so');

  // Answers for documents of the same names that posted at another moment.
  const inForce = async (of: string) =>
    [...(await purchaseAnswers(c.fyo, of)).values()].map((a) => [
      !!a.dueDate,
      a.payments.size,
    ]);
  const twice = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  const paidBy = await other(twice, '2026-08-20', 5.5e6);
  await give({ ...agreed, ...about(twice, '2026-08-05', '2026-09-10') });
  await give({
    ...about(twice, '2026-08-05'),
    about: 'payment',
    answer: 'bank',
    payment: entry(paidBy),
  });
  t.same(await inForce(twice), [[true, 1]], 'both answers');
  const [ofDate, ofPayment] = (await c.fyo.db.getAllRaw(
    'PurchasePaymentAnswer',
    {
      fields: ['*'] as Any,
      filters: { invoice: twice },
      orderBy: 'name',
      order: 'asc',
    }
  )) as Any[];
  const then = '2026-01-01T00:00:00.000Z';
  const copy = async (row: Any, n: number, more: Any) => {
    const { created, modified, createdBy, modifiedBy, ...rest } = row;
    void [created, modified, createdBy, modifiedBy];
    const values = Object.fromEntries(
      Object.entries(rest).filter(([, v]) => v != null)
    );
    for (const f of ['dueDate', 'day'])
      if (values[f]) values[f] = new Date(String(values[f]));
    await c.fyo.doc
      .getNewDoc('PurchasePaymentAnswer', {
        ...values,
        name: `${twice}-000${n}`,
        ...more,
      } as Any)
      .sync();
  };
  await copy(ofPayment, 3, { referencePosted: then });
  t.same(await inForce(twice), [[true, 0]], 'another payment of that name');
  await copy(ofDate, 4, { invoicePosted: then });
  t.same(await inForce(twice), [], 'another bill of that name');

  await give({ ...pays, answer: 'bank' });
  t.same(await byAnswer(unclear), ['08 bank - Delegate Thử']);
  await k.cancel('JournalEntry', by);
  t.same(
    [await months(unclear), await byAnswer(unclear)],
    [['09 off 5500000 500000 pastDue 2026-09-10'], []],
    'the payment cancelled: its answer counts for nothing'
  );
  const again = await other(unclear, '2026-08-20', 5.5e6);
  t.same(
    await months(unclear),
    asked,
    'the payment entered again: asked again'
  );
  t.notEqual(again, by);

  // --- many bills of one supplier
  const party = await k.supplier();
  const many = [];
  for (const day of ['2026-08-01', '2026-08-15']) {
    const name = await k.bill(party, 5e6, day);
    many.push({ invoice: name, day });
  }
  const dated = [
    { ...many[0], dueDate: '2026-08-31' },
    { ...many[1], dueDate: '2026-09-14' },
  ];
  await refused(
    { ...agreed, bills: dated },
    'bills',
    'several without the rule'
  );
  await refused(
    {
      ...agreed,
      daysAfter: 30,
      bills: [dated[0], { ...dated[1], dueDate: '2026-09-15' }],
    },
    'dueDate',
    'one date that isn’t the rule’s: none'
  );
  await refused(
    {
      ...agreed,
      daysAfter: 30,
      bills: [
        dated[0],
        { invoice: undated, day: '2026-08-05', dueDate: '2026-09-04' },
      ],
    },
    'bills',
    'two suppliers'
  );
  const all = await give({ ...agreed, daysAfter: 30, bills: dated });
  t.same(all.bills, [many[0].invoice, many[1].invoice], 'both at once');
  const action = (await c.fyo.db.get('ApproverAction', all.actionId!)) as Any;
  t.same(
    JSON.parse(action.detail).bills,
    [
      {
        invoice: many[0].invoice,
        day: '2026-08-01',
        total: '5500000',
        dueDate: '2026-08-31',
      },
      {
        invoice: many[1].invoice,
        day: '2026-08-15',
        total: '5500000',
        dueDate: '2026-09-14',
      },
    ],
    'one action names every bill, with its date and amount'
  );
  t.equal(
    await c.fyo.db.count('PurchasePaymentAnswer', {
      filters: { actionId: all.actionId! },
    }),
    2,
    'and one row for each'
  );

  // --- insert only
  const name = `${undated}-0001`;
  for (const write of [
    () => c.fyo.db.update('PurchasePaymentAnswer', { name, answer: 'undone' }),
    () => c.fyo.db.delete('PurchasePaymentAnswer', name),
  ])
    try {
      await write();
      t.fail('an answer is never changed');
    } catch (e: Any) {
      t.equal(e.code, 'CONTROL_RECORD_IMMUTABLE', 'an answer is never changed');
    }

  // --- Home sees an agreed date too
  const later = await k.bill(await k.supplier(), 5e6, '2026-11-20', {
    items: [{ ...LINE, rate: '5000000' }],
    dueDate: '2026-11-30',
  });
  await give({ ...agreed, ...about(later, '2026-11-20', '2026-12-31') });
  t.ok(await payByBankNow(c.fyo), 'due today by the contract');
});

test('close', async () => await closeAll());
