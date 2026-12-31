/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 355, the tools: what the next bill of a receipt with several prices is
 * drafted for, what its draft says when its prices can be read two ways, and
 * what Month end names. Each piece of advice is tried. Synthetic (shared rule
 * 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { openAfterBills } from 'models/inventory/openAfterBills';
import {
  ownChangeWords,
  postingDifference,
  VAT_ON_GOODS,
} from '../postingPreview';
import { vatInCostNote } from '../vatInCost';
import { wrongAmountList } from '../wrongAmounts';
import { periodCloseCheck } from '../tools/periodClose';
import type { ToolContext } from '../types';
import { closeAll } from './vatCompany287';
import { delivery, METHODS } from './billPrices355';
import type { Line, Step } from './billPrices355';

type Any = any;
const VAT = 'VAT-10-IN';
const LAST = '2026-12-31';
const TWO: Line[] = [
  [5, 100],
  [5, 120],
];
/** 100 and 110, with 10% VAT in the receipt's prices. */
const WITH: Line[] = [
  [5, 110],
  [5, 121],
];
type Delivery = Awaited<ReturnType<typeof delivery>>;

const refused = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return '';
  } catch (e) {
    return (e as Error).message;
  }
};
const draft = (c: Delivery, taxes: number[], more: object = {}) =>
  c.g.write('draft_invoice_from_receipt', {
    receipt: c.receipt.name,
    date: '2026-12-20',
    lineTaxes: taxes.map((line) => ({ line, tax: VAT })),
    ...more,
  }) as Promise<Any>;
const linesOf = async (c: Delivery, name: string) => {
  const doc = (await c.fyo.doc.getDoc('PurchaseInvoice', name)) as Any;
  return doc.items.map((l: Any) => [l.quantity, l.rate.float / 1000]);
};
const submit = async (c: Delivery, name: string) => {
  const doc = await c.fyo.doc.getDoc('PurchaseInvoice', name, {
    skipDocumentCache: true,
  });
  await doc.submit();
  return doc as Doc;
};
/** What a draft for these lines says about the receipt's prices. */
const said = async (c: Delivery, lines: Line[]) => {
  const doc = c.fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'NCC',
    date: c.date(),
    account: c.g.acc('331'),
    backReference: c.receipt.name,
  });
  for (const [quantity, p] of lines)
    await doc.append('items', {
      item: c.item,
      account: c.g.acc('3389'),
      quantity,
      rate: p * 1000,
      tax: VAT,
    });
  await doc.sync();
  const vat = (await vatInCostNote(doc)) as Any;
  return { doc, left: (vat?.left ?? []) as Any[], message: vat?.message ?? '' };
};

for (const method of METHODS)
  test(`${method}: the next bill is drafted for what is left, at its price`, async (t) => {
    const c = await delivery(method, TWO);
    await c.run(['bill', [[4, 100]]]);
    const d = await draft(c, [1, 2]);
    t.deepEqual(await linesOf(c, d.name), [
      [1, 100],
      [5, 120],
    ]);
    t.equal(d.notBilled, undefined);
    await submit(c, d.name);
    t.deepEqual(await c.now(), [1210, 0, 0]);
    t.ok(/is invoiced already/.test(await refused(() => draft(c, [1]))));
    await closeAll();
  });

test('no new bill for goods that a debit note took off a bill', async (t) => {
  for (const method of METHODS) {
    const c = await delivery(method, TWO);
    await c.run(['bill', TWO]);
    await c.run([
      'note',
      0,
      [
        [2, 100],
        [1, 120],
      ],
    ]);
    const why = await refused(() => draft(c, [1, 2]));
    t.match(why, /took some of it off a bill/, method);
    t.match(why, /only be for goods that no bill was for yet/);
    await closeAll();
  }
});

/*
 * Credited in full while the goods stay, and billed again: as for goods at one
 * price (issue 348) the new bill is first for units without a bill. The other
 * price's bill puts it right.
 */
test('a bill credited in full and entered again, before the other bill', async (t) => {
  for (const method of METHODS) {
    const c = await delivery(method, TWO);
    await c.run(['bill', [[5, 100]]]);
    await c.run(['note', 0, [[5, 100]]]);
    await c.run(['bill', [[5, 100]]]);
    t.deepEqual(await c.now(), [1200, 0, -650], method);
    await c.run(['bill', [[5, 120]]]);
    t.deepEqual(await c.now(), [1210, 0, 0], method);
    await closeAll();
  }
});

for (const method of METHODS)
  test(`${method}: prices that can be read both ways: the draft asks, and what it says helps`, async (t) => {
    const c = await delivery(method, WITH);
    const first = await said(c, [[5, 110]]);
    t.deepEqual(
      first.left.map((l) => [l.kind, l.check, l.receipts, l.amount]),
      [['pricesAssumed', true, [c.receipt.name], null]]
    );
    t.ok(/the VAT is counted twice/.test(first.message), first.message);
    await first.doc.submit();
    t.deepEqual(await c.now(), [1210, 0, -605]);

    const second = await said(c, [[5, 100]]);
    t.deepEqual(
      second.left.map((l) => [l.kind, l.check, l.bills, Number(l.amount)]),
      [['pricesOther', false, [first.doc.name], 55000]],
      'the other bill tells'
    );
    t.ok(second.message.includes(`cancel ${String(first.doc.name)}`));
    t.ok(
      /sold or used since it was posted\? If so, the owner asks the accountant before it is cancelled\. If not, .*: cancel /.test(
        second.message
      ),
      'the question about a sale comes before the cancel (issue 330)'
    );
    // As it says: cancel the first, post this one, enter the first again.
    await first.doc.cancel();
    await second.doc.submit();
    const again = await said(c, [[5, 110]]);
    t.deepEqual(again.left, [], 'nothing to ask any more');
    await again.doc.submit();
    t.deepEqual(await c.now(), [1155, 0, 0], 'right');
    await closeAll();
  });

test('goods credited since are not counted twice', async (t) => {
  const c = await delivery('FIFO', WITH);
  await c.run(['bill', [[5, 110]]]);
  await c.run(['send', [[2, 110]]]);
  await c.run(['note', 0, [[2, 110]]]);
  const { left } = await said(c, [[3, 100]]);
  t.deepEqual(
    left.map((l) => [l.kind, Number(l.amount)]),
    [['pricesOther', 33000]]
  );
  await closeAll();
});

for (const method of METHODS)
  test(`${method}: goods that went back since, not credited: no amount is named`, async (t) => {
    const back: Step = ['send', [[2, 110]]];
    const cases: [string, Step[], Line[], number | null][] = [
      ['2 went back', [['bill', [[5, 110]]], back], [[3, 100]], null],
      [
        '2 sold, 1 went back',
        [
          ['bill', [[5, 110]]],
          ['sell', 2],
          ['send', [[1, 110]]],
        ],
        [[3, 100]],
        null,
      ],
      [
        '2 others before the bill',
        [
          ['send', [[2, 121]]],
          ['bill', [[3, 110]]],
        ],
        [[2, 100]],
        33000,
      ],
    ];
    for (const [name, steps, bill, amount] of cases) {
      const c = await delivery(method, WITH);
      for (const s of steps) await c.run(s);
      const { left, message } = await said(c, bill);
      t.deepEqual(
        left.map((l) => [l.kind, l.amount === null ? null : Number(l.amount)]),
        [['pricesOther', amount]],
        name
      );
      t.equal(/names no amount/.test(message), amount === null);
      t.ok(message.includes(`the number ${String(c.receipt.name)}`));
      await closeAll();
    }
  });

test("the bill's other goods tell whether the prices have the VAT", async (t) => {
  const c = await delivery('FIFO', WITH);
  const other = (await c.g.item()) as string;
  const at = { location: c.g.location, quantity: 5 };
  const receipt = await c.g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: c.date() },
    [
      ...[110, 121].map((p) => ({ item: c.item, ...at, rate: p * 1000 })),
      { item: other, ...at, rate: 110000 },
    ]
  );
  const [stock] = await c.now();
  const line = { account: c.g.acc('3389'), quantity: 5, rate: 100000 };
  const bill = await c.bill([[5, 110]], [{ item: other, ...line, tax: VAT }], {
    backReference: receipt.name,
  });
  t.equal((await c.now())[0], stock, 'nothing more on the goods');
  t.deepEqual(((await vatInCostNote(bill)) as Any)?.left ?? [], []);
  await closeAll();
});

test('a third bill, where the first two say different things', async (t) => {
  const c = await delivery('FIFO', WITH);
  await c.run(['bill', [[5, 110]]]);
  await c.run(['bill', [[3, 100]]]);
  // By the first bill's posting 5 are left at the other price; 2 have no bill.
  const why = await refused(() => draft(c, [1, 2]));
  t.ok(/don't say at which of them the rest is/.test(why), why);
  await closeAll();
});

test('the receipt entered again at prices without VAT', async (t) => {
  const c = await delivery('FIFO', WITH);
  const { doc } = await said(c, [[5, 110]]);
  await doc.delete();
  await c.receipt.cancel();
  const receipt = await c.g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: c.date() },
    [100, 110].map((p) => ({
      item: c.item,
      location: c.g.location,
      quantity: 5,
      rate: p * 1000,
    }))
  );
  for (const p of [110, 100])
    await c.bill([[5, p]], [], { backReference: receipt.name });
  t.deepEqual(await c.now(), [1155, 0, 0]);
  await closeAll();
});

test('a bill that fits one way only asks nothing', async (t) => {
  for (const [came, lines] of [
    [TWO, [[5, 100]]],
    [TWO, TWO],
    [WITH, [[5, 100]]],
  ] as [Line[], Line[]][]) {
    const c = await delivery('FIFO', came);
    t.deepEqual((await said(c, lines)).left, []);
    await closeAll();
  }
});

for (const method of METHODS)
  test(`${method}: Month end names what stays, until an entry clears it`, async (t) => {
    const c = await delivery(method, WITH);
    await c.run(['bill', [[5, 110]]]);
    t.deepEqual(await openAfterBills(c.fyo, LAST), [], 'a bill is to come');
    await c.run(['bill', [[5, 100]]]);
    const monthEnd = async () =>
      (await periodCloseCheck({ fyo: c.fyo } as ToolContext, {
        fromDate: '2026-12-01',
        toDate: LAST,
      })) as Any;
    const all = await monthEnd();
    const named = all.openAfterBills?.receipts ?? [];
    const others = [
      ...(all.openAfterReturns?.receipts ?? []),
      ...(all.wrongAmounts?.lines ?? []),
    ];
    t.deepEqual(
      [named.length, others.length],
      [1, 0],
      'one line for the receipt, with its amount'
    );
    const [x] = await openAfterBills(c.fyo, LAST);
    t.deepEqual(
      [x.receipt, x.items, x.documents.length, x.amount.float],
      [c.receipt.name, [c.item], 2, -55000]
    );
    t.deepEqual(
      await openAfterBills(c.fyo, '2026-12-02'),
      [],
      'not before the last bill'
    );
    const entry = c.fyo.doc.getNewDoc('JournalEntry', {
      date: new Date('2026-12-20T00:00:00'),
      entryType: 'Journal Entry',
      userRemark: `VAT counted twice, ${String(c.receipt.name)}`,
    }) as Any;
    await entry.append('accounts', { account: c.g.acc('3389'), debit: 55000 });
    await entry.append('accounts', { account: c.g.acc('632'), credit: 55000 });
    await entry.sync();
    await entry.submit();
    t.deepEqual(await openAfterBills(c.fyo, LAST), [], 'cleared');
    t.equal((await monthEnd()).openAfterBills, undefined);
    await closeAll();
  });

test('Month end: all bills again, first the one whose price the receipt lacks', async (t) => {
  for (const method of METHODS) {
    const c = await delivery(method, WITH);
    await c.run(['bill', [[5, 110]]]);
    await c.run(['bill', [[5, 100]]]);
    t.equal((await openAfterBills(c.fyo, LAST)).length, 1);
    await c.run(['cancel', 1]);
    await c.run(['cancel', 0]);
    await c.run(['bill', [[5, 100]]]);
    await c.run(['bill', [[5, 110]]]);
    t.deepEqual(await c.now(), [1155, 0, 0], method);
    t.deepEqual(await openAfterBills(c.fyo, LAST), []);
    // Nor in the list of those that Pacioli can't check.
    t.equal(await wrongAmountList(c.fyo, LAST), null);
    await closeAll();
  }
});

test('one receipt has one line, also when goods went back', async (t) => {
  const c = await delivery('FIFO', WITH);
  await c.run(['bill', [[5, 110]]]);
  await c.run(['bill', [[5, 100]]]);
  await c.run(['send', [[2, 121]]]);
  await c.run(['note', 0, [[2, 110]]]);
  const all = (await periodCloseCheck({ fyo: c.fyo } as ToolContext, {
    fromDate: '2026-12-01',
    toDate: LAST,
  })) as Any;
  const lines = [
    ...(all.openAfterBills?.receipts ?? []),
    ...(all.openAfterReturns?.receipts ?? []),
    ...(all.wrongAmounts?.lines ?? []),
  ];
  t.ok(lines.length <= 1, `${lines.length}`);
  await closeAll();
});

test('a request from before says what changed', (t) => {
  const line = (account: string, debit: string, credit = '0') => ({
    account,
    party: 'NCC',
    debit,
    credit,
  });
  const owed = line('331 - NCC', '0', '550000');
  const before = [line('3389 - Hàng', '550000'), owed];
  const now = [
    line('3389 - Hàng', '500000'),
    line('1561 - Hàng hóa', '30000'),
    line('632 - Giá vốn', '20000'),
    owed,
  ];
  const d = postingDifference(before, now)!;
  t.deepEqual(d.vatOnGoods, {
    account: '3389 - Hàng',
    amount: '50000.00',
    to: ['1561 - Hàng hóa', '632 - Giá vốn'],
  });
  const words = ownChangeWords('PurchaseInvoice', d, 'requested');
  t.ok(
    /50000\.00 more on 3389.*goes to 1561.* and 632/.test(words ?? ''),
    words!
  );
  t.equal(ownChangeWords('JournalEntry', d, 'requested'), null);
  t.ok(VAT_ON_GOODS);
  t.notOk(postingDifference(now, before)!.vatOnGoods, 'not the other way');
  const more = [...now.slice(0, 3), line('331 - NCC', '0', '560000')];
  t.notOk(postingDifference(before, more)!.vatOnGoods, 'nor with another line');
  t.end();
});

test('close', closeAll);
