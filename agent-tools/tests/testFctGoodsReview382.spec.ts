/**
 * Issue 382, after review: a part that names no bill, a VAT return whose
 * filing day has passed, what the approver of a waiting payment is told, and
 * bills in dollars whose đồng aren't round. In đồng unless it says dollars.
 */
import test from 'tape';
import { formatUnits, parseUnits, Units } from '../decimal';
import { goodsOfLines } from '../fct/goodsPaid';
import { dateFromISO } from '../money';
import { codes, drafting, MIXED, returns, row, vnd } from './fctGoods382Kit';
import { Any, closeAll } from './vatCompany287';
import { at } from './vatReturnMoment';

const d = (n: number) => parseUnits(String(n))!;
const n = (v: Units) => Number(formatUnits(v, 0));
const YES = { party: 'Contractor', bill: null, apart: true };
const NO = { ...YES, apart: false };

test('382: a part of an entry that names no bill', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const bill = await c.bill(MIXED);
  const both = await c.entry('2026-08-20', [
    ['331', 4_000_000, bill.name],
    ['331', 1_000_000],
    ['1121', -5_000_000],
  ]);
  const r = await c.month();
  const [x] = r.contractors;
  t.deepEqual(
    [row(x)[1], row(x.goods)[1]],
    [2_000_000, 3_000_000],
    'it is taxed in full, beside the bill’s goods'
  );
  t.deepEqual(codes(r), ['FCT_GOODS_NO_BILL'], 'and said');
  const issue = r.issues.find((i: Any) => i.code === 'FCT_GOODS_NO_BILL');
  t.deepEqual(issue.entries, [both.name], 'which entry');
  await closeAll();
});

test('382: bills in two currencies in one entry', (t) => {
  // $100 at 25,000 with $75 of goods; 1,000,000 with 400,000; the rest none.
  const lines = [
    { debit: d(2_500_000), foreign: d(100) },
    { debit: d(1_000_000), foreign: d(0) },
  ];
  const paid = {
    own: { goods: d(400_000), named: d(1_000_000) },
    foreign: { goods: d(75), named: d(100) },
    bills: ['A', 'B'],
  };
  const all = goodsOfLines(paid, lines, d(3_500_000));
  t.deepEqual([n(all.goods), all.rest], [2_275_000, false], 'each by its own');
  t.equal(
    n(goodsOfLines(paid, lines, d(1_750_000)).goods),
    1_137_500,
    'half of the amount has half of them'
  );
  const more = [...lines, { debit: d(500_000), foreign: d(0) }];
  const loose = goodsOfLines(paid, more, d(4_000_000));
  t.deepEqual([n(loose.goods), loose.rest], [2_275_000, true], 'đồng, no bill');
  const dollars = [...lines, { debit: d(250_000), foreign: d(10) }];
  const other = goodsOfLines(paid, dollars, d(3_750_000));
  t.equal(n(other.goods), 2_275_000, 'dollars that name no bill');
  t.equal(other.rest, true, 'are said too');
  t.end();
});

const usd = async (c: Any, lines: [string | null, number][], rate: number) => {
  const party = (await c.fyo.doc.getDoc('Party', 'Contractor')) as Any;
  await party.setAndSync('currency', 'USD');
  const bill = await c.bill(lines, { currency: 'USD', exchangeRate: rate });
  const pay = async (
    date: string,
    rows: [string, number, boolean?][],
    paidAt = rate
  ) => {
    const doc = await c.add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([code, amount, named]) =>
        code === '331'
          ? {
              account: c.acc(code),
              party: 'Contractor',
              foreignDebit: amount,
              exchangeRate: paidAt,
              ...(named
                ? {
                    referenceType: 'PurchaseInvoice',
                    referenceName: bill.name,
                  }
                : {}),
            }
          : { account: c.acc(code), credit: c.fyo.pesa(-amount) }
      ),
    });
    await doc.submit();
    return doc;
  };
  return { bill, pay };
};

test('382: a part that names no bill, beside a bill in dollars', async (t) => {
  for (const [rate, goods] of [
    [25_000, [['Import', 100]]],
    [26_000, [['Import', 100]]],
    [
      26_000,
      [
        ['Import', 75],
        [null, 25],
      ],
    ],
  ] as [number, [string | null, number][]][]) {
    const c = await returns();
    await c.answer(YES);
    const { bill, pay } = await usd(c, goods, 25_000);
    // $100 on the bill, and 10,000,000 đồng that names none.
    const doc = await c.add('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO('2026-08-20'),
      accounts: [
        {
          account: c.acc('331'),
          party: 'Contractor',
          foreignDebit: 100,
          exchangeRate: rate,
          referenceType: 'PurchaseInvoice',
          referenceName: bill.name,
        },
        {
          account: c.acc('331'),
          party: 'Contractor',
          debit: c.fyo.pesa(10_000_000),
        },
        {
          account: c.acc('1121'),
          credit: c.fyo.pesa(100 * rate + 10_000_000),
        },
      ],
    });
    await doc.submit();
    const r = await c.month();
    const [x] = r.contractors;
    const part = goods[0][1] * rate;
    t.deepEqual(
      [row(x.goods)[1], row(x)[1]],
      [part, 100 * rate + 10_000_000 - part],
      `at ${rate}, $${goods[0][1]} of goods: the rest is taxed in full`
    );
    t.deepEqual(codes(r), ['FCT_GOODS_NO_BILL'], 'and said');
    t.deepEqual(
      r.issues.find((i: Any) => i.code === 'FCT_GOODS_NO_BILL').entries,
      [doc.name]
    );
    await doc.cancel();
    await pay(
      '2026-08-21',
      [
        ['331', 100, true],
        ['1121', -100 * rate],
      ],
      rate
    );
    t.deepEqual(codes(await c.month()), [], 'the bill alone: nothing to say');
    await closeAll();
  }
});

test('382: such an entry that pays another supplier too', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const { bill } = await usd(c, [['Import', 100]], 25_000);
  await c.add('Party', {
    name: 'Other',
    role: 'Supplier',
    defaultAccount: c.acc('331'),
  });
  const doc = await c.add('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-20'),
    accounts: [
      {
        account: c.acc('331'),
        party: 'Contractor',
        foreignDebit: 100,
        exchangeRate: 26_000,
        referenceType: 'PurchaseInvoice',
        referenceName: bill.name,
      },
      ...(
        [
          ['Contractor', 10_000_000],
          ['Other', 1_000_000],
        ] as const
      ).map(([party, debit]) => ({
        account: c.acc('331'),
        party,
        debit: c.fyo.pesa(debit),
      })),
      { account: c.acc('1121'), credit: c.fyo.pesa(13_600_000) },
    ],
  });
  await doc.submit();
  const r = await c.month();
  const [pays] = r.contractors.find(
    (x: Any) => x.party === 'Contractor'
  ).payments;
  // Each has its payable; the exchange difference is nobody's then.
  t.deepEqual(
    [pays.settled, pays.goods.settled].map(vnd),
    [12_500_000, 2_500_000],
    'the bill’s own value is for goods'
  );
  await closeAll();
});

test('382: a line of theirs that is no payable has no part', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const party = (await c.fyo.doc.getDoc('Party', 'Contractor')) as Any;
  await party.setAndSync('role', 'Both');
  const { bill } = await usd(c, [['Import', 100]], 25_000);
  const doc = await c.add('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-20'),
    accounts: [
      {
        account: c.acc('331'),
        party: 'Contractor',
        foreignDebit: 100,
        exchangeRate: 25_000,
        referenceType: 'PurchaseInvoice',
        referenceName: bill.name,
      },
      {
        account: c.acc('131'),
        party: 'Contractor',
        debit: c.fyo.pesa(1_000_000),
      },
      { account: c.acc('1121'), credit: c.fyo.pesa(3_500_000) },
    ],
  });
  await doc.submit();
  const r = await c.month();
  const [pays] = r.contractors[0].payments;
  t.deepEqual(
    [pays.settled, pays.goods.settled].map(vnd),
    [2_500_000, 2_500_000],
    'the whole of the bill'
  );
  t.deepEqual(codes(r), [], 'and nothing without a bill');
  await closeAll();
});

test('382: services without tax, and goods that owe their 1%', async (t) => {
  const c = await returns({
    fctVatGroup: 'notSubject',
    fctCitLine: 'notSubject',
  });
  await c.answer(YES);
  const bill = await c.bill([['Import', 1_000_000]]);
  await c.entry('2026-08-20', [
    ['331', 1_000_000, bill.name],
    ['1121', -1_000_000],
  ]);
  const r = await c.month();
  t.equal(row(r.contractors[0].goods)[4], 10_000, '1% of the goods');
  t.ok(
    r.issues.some((i: Any) => i.code === 'FCT_TAX_NOT_RECORDED'),
    'nothing was withheld, and that is said'
  );
  await closeAll();
});

test('382: goods in dollars are whole đồng on the return', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const { pay } = await usd(
    c,
    [
      ['Import', 33.33],
      [null, 66.67],
    ],
    25_431
  );
  await pay('2026-08-20', [
    ['331', 100, true],
    ['1121', -2_543_100],
  ]);
  const r = await c.month();
  const [x] = r.contractors;
  // 33.33 × 25,431 = 847,615.23.
  t.deepEqual(
    [x.goods.columns['7'], x.columns['7']].map(vnd),
    [847_615, 1_695_485],
    'rounded down, and the rest is services'
  );
  t.deepEqual(codes(r), [], 'nothing without a bill');
  await closeAll();
});

test('382: a dollar payment’s tax in an entry of its own', async (t) => {
  for (const rate of [25_000, 26_000]) {
    const c = await returns();
    await c.answer(YES);
    const { pay } = await usd(
      c,
      [
        ['Import', 300],
        [null, 100],
      ],
      25_000
    );
    // $13 of tax: 5% and 5% of $100, 1% of $300.
    const paid = await pay(
      '2026-08-20',
      [
        ['331', 387, true],
        ['1121', -387 * rate],
      ],
      rate
    );
    // Its line names no bill, so Pacioli takes it in đồng only.
    const tax = await c.entry('2026-08-22', [
      ['331', 13 * rate],
      ['33311', -5 * rate],
      ['3334', -8 * rate],
    ]);
    await c.link(tax, paid);
    const parts = async () => {
      const r = await c.month();
      const [x] = r.contractors;
      return [row(x)[1], row(x.goods)[1], codes(r)];
    };
    t.deepEqual(
      await parts(),
      [100 * rate, 300 * rate, []],
      `at ${rate}: as one entry of $400`
    );
    await tax.cancel();
    t.deepEqual(
      await parts(),
      [96.75 * rate, 290.25 * rate, []],
      `at ${rate}, cancelled: the payment alone`
    );
    await closeAll();
  }
});

test('382: linked tax goes right after its payment', async (t) => {
  const c = await returns();
  await c.answer(YES);
  // 1 of goods in 3: the đồng left over show the order.
  const bill = await c.bill([
    ['Import', 100],
    [null, 200],
  ]);
  const first = await c.entry('2026-08-10', [
    ['331', 100, bill.name],
    ['1121', -100],
  ]);
  await c.entry('2026-08-11', [
    ['331', 100, bill.name],
    ['1121', -100],
  ]);
  const tax = await c.entry('2026-08-25', [
    ['331', 100],
    ['33311', -100],
  ]);
  await c.link(tax, first);
  const goods = (await c.month()).contractors[0].payments.map((p: Any) =>
    vnd(p.goods.settled)
  );
  // 33 at 100, 66 at 200, 100 at 300: the tax takes the second part.
  t.deepEqual(goods, [33, 34], 'the second payment has the third part');
  await closeAll();
});

test('382: linked tax that was cancelled pays nothing', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const bill = await c.bill(MIXED);
  const first = await c.entry('2026-08-10', [
    ['331', 3_600_000, bill.name],
    ['1121', -3_600_000],
  ]);
  const tax = await c.entry('2026-08-10', [
    ['331', 400_000],
    ['33311', -400_000],
  ]);
  await c.link(tax, first);
  await tax.cancel();
  await c.entry('2026-09-10', [
    ['331', 400_000, bill.name],
    ['1121', -400_000],
  ]);
  const [x] = (await c.month('2026-09')).contractors;
  t.deepEqual(
    [vnd(x.columns['7']), vnd(x.goods.columns['7'])],
    [100_000, 300_000],
    'the last payment has the last part of the goods'
  );
  await closeAll();
});

test('382: a draft for goods alone, also in dollars', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const pay = drafting(c);
  const bill = await c.bill([['Import', 4_000_000]]);
  const out = await pay(bill, '2026-08-20', 4_000_000);
  t.deepEqual(
    [out.fct.vat, out.fct.cit, out.fct.paid].map(vnd),
    [0, 40_000, 3_960_000],
    'no VAT, and the 1% is withheld'
  );
  const dollars = await usd(c, [['Import', 100.5]], 25_000);
  const half = await pay(dollars.bill, '2026-08-21', 50.25, {
    exchangeRate: '25000',
  });
  t.deepEqual(
    [half.fct.vat, half.fct.cit, half.fct.goods.settled].map(vnd),
    [0, 12_563, 1_256_250],
    '$50.25 of a bill of $100.50: no services in it'
  );
  // 33.33 × 25,431 = 847,615.23.
  const odd = await usd(
    c,
    [
      ['Import', 33.33],
      [null, 66.67],
    ],
    25_431
  );
  const all = await pay(odd.bill, '2026-08-22', 100, { exchangeRate: '25431' });
  t.equal(vnd(all.fct.goods.settled), 847_615, 'whole đồng, as on the return');
  await closeAll();
});

test('403: a yes, and no line marked as imported goods', async (t) => {
  const c = await returns();
  await c.answer(YES);
  const pay = drafting(c);
  const words = /no line of this bill is marked as imported goods/;
  const none = await c.bill([[null, 4_000_000]]);
  t.match(
    JSON.stringify(await pay(none, '2026-08-20', 4_000_000)),
    words,
    'the draft says that all of it is taxed as services'
  );
  const some = await c.bill([['Import', 4_000_000]]);
  t.doesNotMatch(
    JSON.stringify(await pay(some, '2026-08-20', 4_000_000)),
    words,
    'not where one is'
  );
  await closeAll();
});

test('382: an answer after the VAT return was due', async (t) => {
  const c = await returns();
  const bill = await c.bill(MIXED);
  // August's last day to file is Monday 21 September.
  await at('2026-08-20T03:00:00.000Z', async () => {
    await c.choose();
    await c.entry('2026-08-20', [
      ['331', 4_000_000, bill.name],
      ['33311', -200_000],
      ['3334', -200_000],
      ['1121', -3_600_000],
    ]);
  });
  const said = () =>
    at('2026-12-10T03:00:00.000Z', async () => {
      const { contractorChanges: x } = await c.read('get_vat_return', {
        period: '2026-08',
        carriedForwardIn: '0',
      });
      return (
        x && [
          x.otherTerms,
          ...x.lines
            .filter((l: Any) => ['23', '24'].includes(l.id))
            .map((l: Any) => [l.id, vnd(l.before), vnd(l.now)]),
        ]
      );
    });
  t.notOk(await said(), 'nobody has said');
  const on = (moment: string, value: Any) =>
    at(moment, () => c.answer(value) as Promise<unknown>);
  await on('2026-09-25T03:00:00.000Z', NO);
  t.notOk(await said(), 'a no changes nothing');
  await on('2026-09-26T03:00:00.000Z', YES);
  t.deepEqual(
    await said(),
    [['Contractor'], ['23', 8_000_000, 5_000_000], ['24', 500_000, 350_000]],
    'a yes after that day: both returns, and whose'
  );
  await on('2026-09-27T03:00:00.000Z', {
    ...YES,
    bill: bill.name,
    apart: false,
  });
  t.notOk(await said(), 'this bill isn’t: as on the day again');
  await closeAll();
  const early = await returns();
  const its = await early.bill(MIXED);
  await at('2026-09-21T16:00:00.000Z', async () => {
    await early.choose();
    await early.entry('2026-08-20', [
      ['331', 4_000_000, its.name],
      ['1121', -4_000_000],
    ]);
    await early.answer(YES);
  });
  t.notOk(
    await at(
      '2026-12-10T03:00:00.000Z',
      async () =>
        (
          await early.read('get_vat_return', {
            period: '2026-08',
            carriedForwardIn: '0',
          })
        ).contractorChanges
    ),
    'a yes on the day itself'
  );
  await closeAll();
});

test('382: what the approver of a waiting payment is told', async (t) => {
  const c = await returns({}, true);
  const pay = drafting(c);
  const bill = await c.bill(MIXED);
  const waiting = async (out: Any) => {
    const [{ schemaName, name }] = out.drafts;
    const { approval } = await c.write('request_approval', {
      schemaName,
      name,
    });
    return approval.id as string;
  };
  const told = async (id: string) => {
    const a = await c.read('get_approval', { id });
    const x = (a.approval ?? a).fctGoods;
    if (x?.kind === 'unticked') return [x.kind, x.bill, vnd(x.drafted)];
    return x
      ? [x.kind, x.bill, vnd(x.drafted), vnd(x.kind === 'ask' ? x.less : x.now)]
      : null;
  };
  const whole = await waiting(await pay(bill, '2026-08-20', 4_000_000));
  t.deepEqual(
    await told(whole),
    ['ask', bill.name, 400_000, 270_000],
    'nobody has said: what a yes is worth'
  );
  await c.answer(YES);
  t.deepEqual(
    await told(whole),
    ['changed', bill.name, 400_000, 130_000],
    'a yes while it waits: what it withholds, and what it would'
  );
  await c.answer(NO);
  t.equal(await told(whole), null, 'a no: the draft is right');
  await c.answer(YES);
  const other = await c.bill(MIXED);
  const right = await waiting(await pay(other, '2026-08-21', 4_000_000));
  t.equal(await told(right), null, 'drafted after the answer: nothing');
  await c.answer(NO);
  t.deepEqual(
    await told(right),
    ['changed', other.name, 130_000, 400_000],
    'the answer taken back: too little'
  );
  const plain = await c.bill([[null, 4_000_000]]);
  const none = await waiting(await pay(plain, '2026-08-22', 4_000_000));
  t.equal(await told(none), null, 'a no: nothing to tick');
  await c.answer(YES);
  t.deepEqual(
    await told(none),
    ['unticked', plain.name, 400_000],
    'a yes, and no line is ticked: all of it is taxed as services'
  );
  const before = await c.read('get_approval', { id: none });
  const [line] = plain.items as Any[];
  await c.answer({ ...YES, bill: plain.name, goods: [line.name] });
  t.deepEqual(
    await told(none),
    ['changed', plain.name, 400_000, 40_000],
    'ticked while it waits'
  );
  const after = await c.read('get_approval', { id: none });
  t.deepEqual(
    [after, before].map((a: Any) => {
      const x = a.approval ?? a;
      return [x.contentHash, x.effectiveStatus];
    }),
    [before, before].map((a: Any) => {
      const x = a.approval ?? a;
      return [x.contentHash, 'pending'];
    }),
    'display only: the same content, still waiting'
  );
  await c.answer({ ...NO, bill: plain.name });
  t.equal(await told(none), null, 'a no for this bill alone');
  // Somebody's own entry: what it withholds is theirs to say.
  const mine = await c.add('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-23'),
    accounts: [
      {
        account: c.acc('331'),
        party: 'Contractor',
        debit: c.fyo.pesa(100_000),
        referenceType: 'PurchaseInvoice',
        referenceName: other.name,
      },
      { account: c.acc('33311'), credit: c.fyo.pesa(100_000) },
    ],
  });
  const own = await waiting({
    drafts: [{ schemaName: 'JournalEntry', name: mine.name }],
  });
  t.equal(await told(own), null, 'an entry with only the tax');
  const batch = await c.write('request_batch_approval', {
    documents: [
      (await pay(await c.bill(MIXED), '2026-08-24', 4_000_000)).drafts[0],
    ],
  });
  const alone = await c.bill([[null, 1_000_000]], {});
  const two = await c.write('request_batch_approval', {
    documents: [(await pay(alone, '2026-08-25', 1_000_000)).drafts[0]],
  });
  const their = await c.read('get_batch_approval', { id: two.batch.id });
  const [row1] = (their.batch ?? their).fctGoods ?? [];
  t.deepEqual([row1?.kind, row1?.bill], ['unticked', alone.name], 'a batch');
  t.ok(/reject the batch/.test(row1?.message), 'and what goes back');
  await c.answer(NO);
  const view = await c.read('get_batch_approval', { id: batch.batch.id });
  t.deepEqual(
    (view.batch ?? view).fctGoods?.map((x: Any) => [x.kind, vnd(x.now)]),
    [['changed', 400_000]],
    'and in a batch'
  );
  t.ok(
    /reject the batch \(all of it goes back\)/.test(
      (view.batch ?? view).fctGoods[0].message
    ),
    'the agent reads what a rejection takes back'
  );
  await closeAll();
});
