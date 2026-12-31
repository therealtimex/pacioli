/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: goods came before their bill, the bill also had goods that came
 * later, and some went back. Once nothing is to come, Month end gives the amount
 * that is left on goods received, not yet invoiced. It gives none while a paper
 * can still come, and none once an entry has it. Synthetic (shared rule 9).
 */
import test from 'tape';
import { ModelNameEnum } from 'models/types';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
const P = ModelNameEnum.PurchaseReceipt;
const PI = ModelNameEnum.PurchaseInvoice;
const PRICES = [90_000, 80_000];
const at = (d: number) => `2026-11-${String(d).padStart(2, '0')}`;

/**
 * Six at 90 and six at 80 come in. Their bill has two more at 80, which come
 * from it. Then one debit note for each of `notes`, and as many goods returns,
 * `from` 1: of the later delivery. `usd`: a bill in dollars at this rate.
 */
async function story(
  [method, kind, off]: [Any, Any, number],
  notes: number[],
  { rest = true, usd = 0, came = PRICES, from = 0 } = {}
) {
  const g: Any = await goods(method, kind);
  const { fyo, location } = g;
  const item = await g.item();
  const cost = (rate: number) =>
    rate * (1 - off / 100) * (kind === 'household' ? 1.1 : 1);
  const on = (d: number, more = {}) => ({
    ...{ party: 'NCC', date: day(at(d)) },
    ...more,
  });
  const row = (rate: number, quantity: number) => ({
    ...{ item, location, quantity, rate },
  });
  if (usd)
    await fyo.doc
      .getNewDoc('Party', { name: 'Abroad', role: 'Supplier', currency: 'USD' })
      .sync();
  const head = usd
    ? { party: 'Abroad', currency: 'USD', exchangeRate: usd }
    : {};
  const first = await g.post(
    P,
    on(1),
    came.map((rate) => row(rate, 6))
  );
  const lines = [...PRICES.map((rate) => [rate, 6]), [PRICES[1], 2]];
  const bill = await g.post(
    PI,
    on(2, { account: g.acc('331'), backReference: first.name, ...head }),
    lines.map(([rate, quantity]) => ({
      ...{ item, account: g.acc('3389'), quantity, rate: rate / (usd || 1) },
      tax: VAT,
      ...(off ? { itemDiscountPercent: off } : {}),
    }))
  );
  const later = () =>
    g.post(P, on(3, { backReference: bill.name }), [row(cost(PRICES[1]), 2)]);
  const second = rest ? await later() : null;
  let d = 4;
  const note = async (line: number, date = at(++d)) => {
    const { name } = await g.write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice: bill.name, returnReason: 'made up' },
      ...{ date, lines: [{ item, line: line + 1, quantity: 1 }] },
    });
    await (await fyo.doc.getDoc(PI, name)).submit();
  };
  const back = (date = at(++d), of = from) =>
    g.post(
      P,
      {
        ...on(1, head),
        ...{ date: day(date), returnAgainst: (of ? second : first).name },
      },
      [row(of ? cost(PRICES[1]) : came[0], -1)]
    );
  for (const line of notes) await note(line);
  const returns: Any[] = [];
  for (const _ of notes) returns.push(await back());

  /** What Month end names, over all its lists, and how its lines are. */
  const said = async (toDate = '2026-11-30') => {
    const its = await g.read('get_period_close_check', {
      ...{ fromDate: '2026-11-01', toDate },
    });
    const all = its.wrongAmounts?.lines ?? [];
    return {
      amounts: [
        ...all.flatMap((l: Any) => l.open),
        ...(its.openAfterReturns?.receipts ?? []),
        ...(its.openAfterBills?.receipts ?? []),
      ].map((x: Any) => [x.receipt, Math.round(Number(x.amount))]),
      states: all.map((l: Any) => l.state),
      words: all.map((l: Any) => l.words.en).join(' '),
      atOtherPrice: its.otherPrices,
    };
  };
  const left = async () => Math.round((await g.balances('3389'))['3389']);
  /** An accountant's entry of `amount` on 3389, against the cost. */
  const entry = async (amount: number, userRemark: string, date = at(20)) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: day(date), userRemark },
    });
    for (const [account, n] of [
      ['3389', amount],
      ['632', -amount],
    ] as [string, number][])
      await doc.append('accounts', {
        account: g.acc(account),
        debit: fyo.pesa(Math.max(n, 0)),
        credit: fyo.pesa(Math.max(-n, 0)),
      });
    await doc.sync();
    await doc.submit();
    return doc;
  };
  return {
    ...{ g, fyo, item, first, second, bill, returns, row, on },
    ...{ note, back, later, said, left, entry },
  };
}

const HOUSE: [string, string, number] = ['MovingAverage', 'household', 0];
const DISCOUNT: [string, string, number] = ['FIFO', 'tt133', 10];

test('it gives what is left, once', async (t) => {
  const cases: [[string, string, number], number[], number][] = [
    [HOUSE, [0], -500],
    [HOUSE, [0, 0], -1000],
    [HOUSE, [1, 1], 1000],
    [['MovingAverage', 'household', 10], [0, 1], -2042],
    [DISCOUNT, [0, 1], 9000],
    [DISCOUNT, [1, 1], 18000],
  ];
  for (const [company, notes, amount] of cases) {
    const s = await story(company, notes);
    const label = `${company.join(' ')}, notes ${notes.join(' ')}`;
    t.equal(await s.left(), amount, `${label}: left on 3389`);
    const its = await s.said();
    t.deepEqual(its.amounts, [[s.first.name, amount]], `${label}: named`);
    t.deepEqual(its.states, ['open'], `${label}: one line`);
    t.notOk(its.atOtherPrice, `${label}: and in no other list`);
  }
  const s = await story(HOUSE, [0, 1]);
  t.deepEqual([await s.left(), (await s.said()).amounts], [0, []], 'none left');

  // Goods of both deliveries went back: still one amount, for the bill.
  for (const company of [HOUSE, DISCOUNT]) {
    const both = await story(company, [0]);
    await both.note(0);
    await both.back(at(9), 1);
    const amount = await both.left();
    t.notEqual(amount, 0, `${company[0]}, both deliveries: left`);
    const { amounts } = await both.said();
    const sum = amounts.reduce((a: number, [, n]: Any) => a + n, 0);
    t.deepEqual([amounts.length, sum], [1, amount], 'one amount, all of it');
  }
  await closeAll();
  t.end();
});

test('two items on the debit note and on the goods return', async (t) => {
  const g: Any = await goods('MovingAverage', 'household');
  const [one, two] = [await g.item(), await g.item()];
  const on = (d: number, more = {}) => ({
    ...{ party: 'NCC', date: day(at(d)) },
    ...more,
  });
  const came = [
    ...[90_000, 80_000].map((rate) => ({ item: one, rate })),
    ...[60_000, 50_000].map((rate) => ({ item: two, rate })),
  ].map((l) => ({ ...l, location: g.location, quantity: 6 }));
  // A posted document writes into its rows: each one gets its own.
  const first = await g.post(
    P,
    on(1),
    came.map((l) => ({ ...l }))
  );
  const later = [came[1], came[3]].map((l) => ({ ...l, quantity: 2 }));
  const bill = await g.post(
    PI,
    on(2, { account: g.acc('331'), backReference: first.name }),
    [...came, ...later].map(({ item, rate, quantity }) => ({
      ...{ item, rate, quantity, account: g.acc('3389'), tax: VAT },
    }))
  );
  await g.post(
    P,
    on(3, { backReference: bill.name }),
    later.map((l) => ({ ...l, rate: l.rate * 1.1 }))
  );
  const { name } = await g.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: bill.name, returnReason: 'made up' },
    date: at(4),
    lines: [
      { item: one, line: 1, quantity: 1 },
      { item: two, line: 3, quantity: 1 },
    ],
  });
  await (await g.fyo.doc.getDoc(PI, name)).submit();
  await g.post(
    P,
    on(5, { returnAgainst: first.name }),
    [came[1], came[3]].map((l) => ({ ...l, quantity: -1 }))
  );
  const left = Math.round((await g.balances('3389'))['3389']);
  t.notEqual(left, 0, 'an amount is left');
  const its = await g.read('get_period_close_check', {
    ...{ fromDate: '2026-11-01', toDate: '2026-11-30' },
  });
  const named = (its.wrongAmounts?.lines ?? []).flatMap((l: Any) => l.open);
  t.deepEqual(
    named.map((x: Any) => [x.receipt, Math.round(Number(x.amount))]),
    [[first.name, left]],
    'one amount, for both items'
  );
  await closeAll();
  t.end();
});

test('an entry counts for the bill, whichever paper it names', async (t) => {
  for (const [company, notes, amount] of [
    [HOUSE, [0], -500],
    [DISCOUNT, [0, 1], 9000],
  ] as [[string, string, number], number[], number][]) {
    const s = await story(company, notes);
    const papers = {
      receipt: s.first.name,
      'other delivery': s.second.name,
      bill: s.bill.name,
      'goods return': s.returns[0].name,
    };
    for (const [what, name] of Object.entries(papers)) {
      const entry = await s.entry(-amount, `for ${name}`);
      t.equal(await s.left(), 0, `${what}: 3389 is at 0`);
      t.deepEqual((await s.said()).amounts, [], `${what}: named no more`);
      await entry.cancel();
      const again = (await s.said()).amounts;
      t.deepEqual(again, [[s.first.name, amount]], `${what}: cancelled`);
    }
    const later = await s.entry(-amount, `for ${s.first.name}`, '2026-12-03');
    t.deepEqual((await s.said()).amounts, [], 'one of the next month counts');
    await later.cancel();

    const half = await s.entry(-amount / 2, `for ${s.first.name}`);
    const { words } = await s.said();
    const rest = Math.abs(amount / 2).toLocaleString('en-US');
    t.ok(words.includes(`${rest} đồng too much`), `half: ${rest} is left`);
    await half.cancel();

    const bare = [
      await s.entry(-amount / 2, 'one'),
      await s.entry(-amount / 2, 'two'),
    ];
    t.deepEqual((await s.said()).amounts, [], 'two without a number: none');
    for (const doc of bare) await doc.cancel();
    const other = await s.entry(amount, 'the other way round');
    const still = (await s.said()).amounts.length;
    t.equal(still, 1, 'one that can’t be the correction changes nothing');
    await other.cancel();
  }
  await closeAll();
  t.end();
});

test('an entry with the number of the other delivery', async (t) => {
  const s = await story(['FIFO', 'tt133', 0], [0], { from: 1 });
  t.deepEqual((await s.said()).amounts, [[s.second.name, -10_000]], 'named');
  for (const doc of [s.first, s.second, s.bill]) {
    const entry = await s.entry(10_000, `for ${doc.name}`);
    t.deepEqual((await s.said()).amounts, [], `${doc.name}: named no more`);
    await entry.cancel();
  }
  await closeAll();
  t.end();
});

test('none where the amount can be something else', async (t) => {
  const none = async (label: string, s: Awaited<ReturnType<typeof story>>) => {
    t.notEqual(await s.left(), 0, `${label}: 3389 isn't at 0`);
    t.deepEqual((await s.said()).amounts, [], `${label}: none`);
  };
  await none('in dollars', await story(HOUSE, [0], { usd: 25_000 }));
  await none(
    'at another price than the bill',
    await story(HOUSE, [0], { came: [70_000, 80_000] })
  );
  const moved = await story(HOUSE, [0]);
  const { item, g } = moved;
  await g.post(
    'StockMovement',
    { movementType: 'MaterialIssue', date: day(at(15)) },
    [
      {
        ...{ item, fromLocation: g.location, quantity: 1, rate: 100_000 },
        account: g.acc('3389'),
      },
    ]
  );
  await none('a stock movement against 3389', moved);

  const two = await story(HOUSE, [0]);
  const other = await two.g.post(P, two.on(12), [
    { ...two.row(70_000, 4), item: await two.g.item() },
  ]);
  await two.entry(700, `for ${two.first.name} and ${other.name}`);
  await none('an entry for two bills', two);
  await closeAll();
  t.end();
});

test('none while a paper can still come', async (t) => {
  const has = async (
    label: string,
    act: (s: Awaited<ReturnType<typeof story>>) => Promise<unknown>,
    amounts: number,
    toDate?: string
  ) => {
    const s = await story(HOUSE, [0]);
    t.equal((await s.said(toDate)).amounts.length, 1, `${label}: named before`);
    await act(s);
    const now = (await s.said(toDate)).amounts;
    t.equal(now.length, amounts, `${label}: ${amounts ? 'still' : 'none'}`);
  };
  const other = (s: Any, item = s.item) =>
    s.g.post(P, s.on(12), [{ ...s.row(70_000, 4), item }]);
  await has('another receipt waits for its bill', (s) => other(s), 0);
  await has(
    'another receipt, billed',
    async (s) => {
      const doc = await other(s);
      await s.g.post(
        PI,
        s.on(13, { account: s.g.acc('331'), backReference: doc.name }),
        [
          {
            ...{ item: s.item, account: s.g.acc('3389'), tax: VAT },
            ...{ quantity: 4, rate: 70_000 },
          },
        ]
      );
    },
    1
  );
  await has(
    'a receipt of other goods',
    async (s) => other(s, await s.g.item()),
    1
  );
  await has(
    'a bill whose goods haven’t come',
    (s) =>
      s.g.post(PI, s.on(12, { account: s.g.acc('331') }), [
        {
          ...{ item: s.item, account: s.g.acc('3389'), tax: VAT },
          ...{ quantity: 1, rate: 70_000 },
        },
      ]),
    0
  );
  await has(
    'a drafted receipt',
    async (s) => {
      const doc = s.fyo.doc.getNewDoc(P, s.on(12));
      await doc.append('items', s.row(70_000, 1));
      await doc.sync();
    },
    0
  );
  await has('a debit note after the day', (s) => s.note(1, '2026-12-05'), 0);
  await has(
    'a debit note whose goods are still here',
    (s) => s.note(1, at(12)),
    0
  );
  await has('goods back after the day', (s) => s.back('2026-12-05'), 0);

  const s = await story(HOUSE, [0], { rest: false });
  t.deepEqual((await s.said()).amounts, [], 'billed goods still to come: none');
  await s.later();
  const amount = await s.left();
  const its = (await s.said()).amounts;
  t.deepEqual(its, [[s.first.name, amount]], 'they came: named');
  await closeAll();
  t.end();
});
