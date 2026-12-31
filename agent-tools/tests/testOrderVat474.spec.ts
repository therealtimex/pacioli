/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 474: a goods receipt and its bill, both made from the purchase order,
 * where the VAT can't be deducted. What the goods receipt's draft says before,
 * and what Month end finds after. By hand: 6 at 100,000 with 10% VAT, so
 * 10,000 for each unit that came in and was billed without a link.
 * Made up; the amounts are đồng.
 */
import test from 'tape';
import { leftAtOtherPrice, vatLeftByOrders } from 'models/inventory/otherPrice';
import { vatOfOrderBills } from 'models/inventory/orderVat';
import { Any, closeAll } from './vatCompany287';
import { goods, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const PR = 'PurchaseReceipt';

async function company(kind: string, method: Any = 'FIFO') {
  const c = (await goods(method, kind as Any)) as Any;
  const { fyo, write } = c;
  const item = await c.item();
  let n = 0;
  const day = () => `2026-08-${String(++n + 1).padStart(2, '0')}`;
  const lines = [{ item, quantity: 6, rate: '100000', tax: VAT }];
  const { name: order } = await write('create_draft_purchase_order', {
    ...{ party: 'NCC', date: '2026-08-01', items: lines },
  });
  await write('confirm_order', { order });
  const { orderItem } = (await c.read('get_order', { order })).order.lines[0];
  const named = (r: Any) => (r.draft ?? r).name as string;
  const submit = async (schemaName: string, name: string) =>
    (await fyo.doc.getDoc(schemaName, name)).submit();
  /** What each goods receipt's draft was told: units, VAT, part in. */
  const said: Any[] = [];
  const ask = async (name: string, before: string[] = []) =>
    (await vatOfOrderBills(await fyo.doc.getDoc(PR, name), before)).map((x) => [
      ...[x.units, x.amount && Number(x.amount.float), x.isPartIn],
    ]);
  const post = async (r: Any) => {
    said.push(await ask(named(r)));
    await submit(PR, named(r));
    return named(r);
  };
  const at = (quantity: number, date = day()) => ({
    ...{ order, date, lines: [{ orderItem, quantity }] },
  });
  const drafted = (quantity: number, date?: string) =>
    write('draft_receipt_from_order', {
      ...{ ...at(quantity, date), location: c.location },
    });
  const receive = async (quantity: number, date?: string) =>
    post(await drafted(quantity, date));
  const billDraft = async (quantity: number, date?: string) =>
    named(await write('draft_invoice_from_order', at(quantity, date)));
  const bill = async (quantity: number, date?: string) => {
    const name = await billDraft(quantity, date);
    await submit(PI, name);
    return name;
  };
  const receiveFrom = async (invoice: string, quantity?: number) => {
    const r = await write('draft_receipt_from_invoice', {
      ...{ invoice, date: day(), location: c.location },
    });
    if (quantity) {
      const doc = await fyo.doc.getDoc(PR, named(r));
      await doc.items[0].set('quantity', quantity);
      await doc.sync();
    }
    return post(r);
  };
  const billFrom = async (receipt: string) => {
    const name = named(
      await write('draft_invoice_from_receipt', {
        ...{ receipt, date: day(), lineTaxes: [{ line: 1, tax: VAT }] },
      })
    );
    await submit(PI, name);
    return name;
  };
  const noteFor = async (invoice: string, quantity: number) => {
    const { name } = await write('create_draft_credit_note', {
      ...{ invoiceType: PI, invoice, date: day(), returnReason: 'thừa' },
      lines: [{ item, quantity }],
    });
    await submit(PI, name);
  };
  const back = async (receipt: string, quantity: number) => {
    const doc = await (await fyo.doc.getDoc(PR, receipt)).getReturnDoc();
    await doc.set('date', new Date(`${day()}T00:00:00`));
    await doc.items[0].set('quantity', -quantity);
    await doc.sync();
    await doc.submit();
  };
  /** Month end: what is left, and the account itself. */
  const left = async (toDate = '2026-08-31') => {
    const all = await vatLeftByOrders(fyo, toDate);
    return all
      ? all.receipts.map((x) => Number(x.amount.float)).reduce((a, x) => a + x)
      : 0;
  };
  const open = async () => (await c.balances('3389'))['3389'];
  const entry = async (amount: number, userRemark: string) => {
    const doc = fyo.doc.getNewDoc('JournalEntry', {
      date: new Date('2026-08-30T00:00:00'),
      ...{ entryType: 'Journal Entry', userRemark },
    });
    await doc.append('accounts', { account: c.acc('632'), debit: amount });
    await doc.append('accounts', { account: c.acc('3389'), credit: amount });
    await doc.sync();
    await doc.submit();
  };
  return {
    ...{ c, said, ask, submit, drafted, named, receive, bill, billDraft },
    ...{ receiveFrom, billFrom, noteFor, back, left, open, entry },
  };
}
type H = Awaited<ReturnType<typeof company>>;

/** What the drafts are told, what Month end finds, and the account (debit). */
const CASES: [string, (h: H) => Promise<unknown>, Any[], number, number][] = [
  [
    'the bill first',
    async (h) => {
      await h.bill(6);
      await h.receive(6);
    },
    [[[6, 60000, false]]],
    -60000,
    60000,
  ],
  [
    'the goods first: the bill’s page says it',
    async (h) => {
      await h.receive(6);
      await h.bill(6);
    },
    [[]],
    -60000,
    60000,
  ],
  [
    'half, the whole bill, the other half',
    async (h) => {
      await h.receive(3);
      await h.bill(6);
      await h.receive(3);
    },
    [[], [[3, 30000, true]]],
    -60000,
    60000,
  ],
  [
    'half and the whole bill, the rest still to come',
    async (h) => {
      await h.receive(3);
      await h.bill(6);
    },
    [[]],
    -30000,
    360000,
  ],
  [
    'two bills, one goods receipt between them',
    async (h) => {
      await h.bill(2);
      await h.receive(6);
      await h.bill(4);
    },
    [[[2, 20000, false]]],
    -60000,
    60000,
  ],
  [
    'only a part of what is billed has come',
    async (h) => {
      await h.bill(6);
      await h.receive(2);
    },
    [[[2, 20000, false]]],
    -20000,
    460000,
  ],
  [
    'the goods received from the bill',
    async (h) => h.receiveFrom(await h.bill(6)),
    [[]],
    0,
    0,
  ],
  [
    'the bill made from the goods receipt',
    async (h) => h.billFrom(await h.receive(6)),
    [[]],
    0,
    0,
  ],
  [
    'a debit note for all of it, then the goods',
    async (h) => {
      await h.noteFor(await h.bill(6), 6);
      await h.receive(6);
    },
    [[]],
    0,
    -600000,
  ],
  [
    'a debit note for 2, then 4 come',
    async (h) => {
      await h.noteFor(await h.bill(6), 2);
      await h.receive(4);
    },
    [[[4, 40000, false]]],
    -40000,
    40000,
  ],
  [
    'half with its own bill, the other half both from the order',
    async (h) => {
      await h.billFrom(await h.receive(3));
      await h.bill(3);
      await h.receive(3);
    },
    [[], [[3, 30000, false]]],
    -30000,
    30000,
  ],
  [
    'half and its bill, then goods that no bill is for yet',
    async (h) => {
      await h.receive(3);
      await h.bill(3);
      await h.receive(3);
    },
    [[], []],
    -30000,
    -270000,
  ],
  [
    'all in, a debit note for 2, not sent back yet',
    async (h) => {
      const bill = await h.bill(6);
      await h.receive(6);
      await h.noteFor(bill, 2);
    },
    [[[6, 60000, false]]],
    -40000,
    -160000,
  ],
  [
    'and sent back',
    async (h) => {
      const bill = await h.bill(6);
      const receipt = await h.receive(6);
      await h.noteFor(bill, 2);
      await h.back(receipt, 2);
    },
    [[[6, 60000, false]]],
    -40000,
    40000,
  ],
  [
    // A known limit: the report has them on two lines, each 0 by itself.
    'half received from the bill, half from the order',
    async (h) => {
      await h.receiveFrom(await h.bill(6), 3);
      await h.receive(3);
    },
    [[], [[3, 30000, true]]],
    0,
    30000,
  ],
];

for (const kind of ['household', 'tt133'])
  for (const [name, papers, drafts, atMonthEnd, account] of CASES)
    test(`${kind}: ${name}`, async (t) => {
      const h = await company(kind);
      await papers(h);
      if (kind === 'household') {
        t.deepEqual(h.said, drafts, 'the goods receipts’ drafts');
        t.equal(await h.left(), atMonthEnd, 'Month end');
        t.equal(await h.open(), account, 'the account');
      } else {
        t.ok(
          h.said.every((x: Any[]) => !x.length),
          'the VAT is deducted: nothing on a draft'
        );
        t.equal(await h.left(), 0, 'nor at Month end');
      }
      await closeAll();
      t.end();
    });

test('another price, and goods of the next month', async (t) => {
  const [aug, sep] = ['2026-08-31', '2026-09-30'];
  const half: [string, number][] = [
    ['2026-08-10', 3],
    ['2026-09-03', 3],
  ];
  // 6 billed at 110,000 and ordered at 100,000; a household has its VAT too.
  for (const [kind, parts, inAugust, inSeptember] of [
    ['tt133', [['2026-09-03', 6]], 0, -60000],
    ['tt133', half, -30000, -60000],
    ['household', [['2026-09-03', 6]], 0, -126000],
    ['household', half, -63000, -126000],
  ] as [string, [string, number][], number, number][]) {
    const h = await company(kind);
    const name = await h.billDraft(6, '2026-08-20');
    const doc = await h.c.fyo.doc.getDoc(PI, name);
    await doc.items[0].set('rate', h.c.fyo.pesa(110000));
    await doc.sync();
    await h.submit(PI, name);
    for (const [date, n] of parts) await h.receive(n, date);
    for (const [date, amount] of [
      [aug, inAugust],
      [sep, inSeptember],
    ] as [string, number][]) {
      const all = await leftAtOtherPrice(h.c.fyo, date);
      t.equal(
        all ? Number(all.receipts[0].amount.float) : 0,
        amount,
        `${kind}, ${parts.length} goods receipts, ${date}`
      );
      t.equal(await h.left(date), 0, 'not named a second time as VAT');
    }
    await closeAll();
  }
  t.end();
});

test('put right: by an entry that names it, or by the bill made again', async (t) => {
  let h = await company('household');
  await h.bill(6);
  const receipt = await h.receive(6);
  await h.entry(20000, `VAT ${receipt}`);
  t.equal(await h.left(), -40000, 'an entry for a part of it');
  await h.entry(40000, `VAT ${receipt}`);
  t.equal(await h.left(), 0, 'the accountant’s entry');
  await closeAll();
  h = await company('household', 'MovingAverage');
  const bill = await h.bill(6);
  const again = await h.receive(6);
  t.equal(await h.left(), -60000, 'at average cost too');
  await (await h.c.fyo.doc.getDoc(PI, bill)).cancel();
  await h.billFrom(again);
  t.equal(await h.left(), 0);
  t.equal(await h.open(), 0, 'nothing is left');
  await closeAll();
  t.end();
});

test('across two months, and before the bill is posted', async (t) => {
  let h = await company('household');
  await h.bill(6, '2026-08-20');
  await h.receive(6, '2026-09-03');
  t.equal(await h.left('2026-08-31'), 0, 'August: the goods are on their way');
  t.equal(await h.left('2026-09-30'), -60000, 'September');
  await closeAll();
  h = await company('household');
  const receipt = h.named(await h.drafted(6));
  const bill = await h.billDraft(6);
  t.deepEqual(await h.ask(receipt), [], 'the bill is a draft');
  t.deepEqual(
    await h.ask(receipt, [bill]),
    [[6, 60000, false]],
    'which a batch posts before the goods'
  );
  await h.submit(PI, bill);
  t.deepEqual(await h.ask(receipt), [[6, 60000, false]], 'posted since');
  await closeAll();
  t.end();
});
