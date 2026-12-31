/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 467: a goods return was cancelled after its receipt's bill, in a
 * version that didn't refuse that, so the bill's discount or VAT isn't on the
 * goods. Month end names it, also for a bill without the marks that came with
 * v0.4.45, and no longer once the entry that corrects it is posted. 12 at
 * 120,000 are there, and 3 come at 100,000 with 30,000 off or 10% VAT a unit:
 * 1,650,000 or 1,770,000 is right for all 15. Synthetic.
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { billsWithGoodsAway } from 'models/inventory/billsWithGoodsAway';
import { withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
type Put = 'discount' | 'vat' | 'plain';

/** Documents that are posted one after the other have their own times. */
const apart = () => new Promise((done) => setTimeout(done, 3));

/** `isFirst`: the bill's goods came before the others; `more`: other goods.
 * `dearer`: 3 more of them, at this price. */
async function shop(
  method: Any,
  put: Put,
  isFirst = false,
  more = false,
  dearer = 0
) {
  const g = (await goods(method, put === 'vat' ? 'household' : 'tt133')) as Any;
  const { fyo } = g;
  const item = (await g.item()) as string;
  const other = more ? ((await g.item()) as string) : '';
  const twelve = [{ item, quantity: 12, rate: 120000 }];
  const three = [
    { item, quantity: 3, rate: 100000 },
    ...(more ? [{ item: other, quantity: 2, rate: 100000 }] : []),
    ...(dearer ? [{ item, quantity: 3, rate: dearer }] : []),
  ];
  if (!isFirst) await g.receive(twelve, '2026-11-01');
  const lot = (await g.receive(three, '2026-11-02')) as Doc;
  if (isFirst) await g.receive(twelve, '2026-11-02');
  const draft = async (date = '2026-11-05', quantity = 3) => {
    const receipt = lot.name;
    const { name } = await g.write('draft_invoice_from_receipt', {
      receipt,
      date,
    });
    const doc = await fyo.doc.getDoc('PurchaseInvoice', name);
    const itemDiscountAmount = fyo.pesa(30000);
    if (quantity < 3) await doc.items[0].set('quantity', quantity);
    if (put === 'discount')
      for (const line of more ? [doc.items[0]] : doc.items)
        await line.set({ setItemDiscountAmount: true, itemDiscountAmount });
    if (put === 'vat') await doc.items[0].set('tax', 'VAT-10-IN');
    await doc.sync();
    return name as string;
  };
  const post = async (name: string) => {
    await (await fyo.doc.getDoc('PurchaseInvoice', name)).submit();
    await apart();
  };
  const back = async (
    quantity: number,
    date = '2026-11-03',
    of = item
  ): Promise<Doc> => {
    const gone = await g.sendBack(lot, of, date, quantity, 100000);
    await apart();
    return gone;
  };
  /** As before it was refused: what checks the cancel doesn't see `bills`. */
  const cancelPast = async (gone: Doc, ...bills: string[]) => {
    const hide = async (cancelled: boolean) => {
      for (const name of bills)
        await fyo.db.update('PurchaseInvoice', { name, cancelled });
    };
    await hide(true);
    await (await fyo.doc.getDoc('PurchaseReceipt', gone.name)).cancel();
    await hide(false);
    await apart();
  };
  const correct = async (invoice: string, date = '2026-12-10') => {
    const tool = 'draft_receipt_discount_correction';
    const { journalEntry } = await g.write(tool, { invoice, date });
    const entry = await fyo.doc.getDoc('JournalEntry', journalEntry.name);
    await entry.submit();
    return entry as Doc;
  };
  /** The item's value in stock, and what is on 3389. */
  const books = async () => {
    const sum = (rows: Any[], of: (r: Any) => number) =>
      Math.round(rows.reduce((n: number, r: Any) => n + of(r), 0));
    const stock = (await fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['item', 'value'],
    })) as Any[];
    const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
    })) as Any[];
    return [
      sum(
        stock.filter((r) => r.item === item),
        (r) => Number(r.value)
      ),
      sum(
        ledger.filter((r) => String(r.account).startsWith('3389')),
        (r) => Number(r.debit) - Number(r.credit)
      ),
    ];
  };
  const listed = async (toDate: string) => {
    const fromDate = `${toDate.slice(0, 8)}01`;
    const tool = 'get_period_close_check';
    const out = (await invokeAgentTool(fyo, tool, { fromDate, toDate }))
      .result as Any;
    return (out.wrongAmounts?.lines ?? []) as Any[];
  };
  /** What Month end's list has up to `toDate`, in short. */
  const says = async (toDate: string) =>
    (await listed(toDate))
      .map((l) =>
        [
          l.state,
          ...l.cost.map((x: Any) => `cost ${Number(x.amount)}`),
          ...l.stock.map(
            (x: Any) => `stock ${Number(x.booked)} not ${Number(x.right)}`
          ),
          ...l.open.map((x: Any) => `3389 ${Number(x.amount)}`),
          ...l.entries.map((x: Any) => x.name),
        ].join(', ')
      )
      .join('; ');
  return {
    ...{
      g,
      fyo,
      lot,
      listed,
      item,
      other,
      draft,
      post,
      back,
      cancelPast,
      correct,
      books,
      says,
    },
  };
}

/** All 3 were away as the bill posted, and are here again. */
async function faulty(method: Any, put: Put, away = 3, isFirst = false) {
  const c = await shop(method, put, isFirst);
  const bill = await c.draft();
  const gone = await c.back(away);
  await c.post(bill);
  await c.cancelPast(gone, bill);
  return { ...c, bill };
}
const unmark = (c: Any) =>
  c.fyo.db.update('PurchaseInvoice', {
    ...{ name: c.bill, discountPostedTo: null, vatPostedTo: null },
  });

const [NOV, DEC, JAN] = ['2026-11-30', '2026-12-31', '2027-01-31'];
const WRONG = {
  discount: 'open, stock 1740000 not 1650000, 3389 -90000',
  vat: 'open, stock 1740000 not 1770000, 3389 30000',
};
const FAULTY = { discount: [1740000, -1530000], vat: [1740000, -1410000] };
const RIGHT = { discount: [1650000, -1440000], vat: [1770000, -1440000] };

/** An accountant's own entry on 3389, against the cost of goods sold. */
async function own(c: Any, amount: number, userRemark: string, date: string) {
  const head = { date: day(date), entryType: 'Journal Entry', userRemark };
  const e = c.fyo.doc.getNewDoc('JournalEntry', head);
  for (const [account, n] of [
    ['3389', amount],
    ['632', -amount],
  ] as const) {
    const side = n > 0 ? 'debit' : 'credit';
    const row = { account: c.g.acc(account), [side]: c.fyo.pesa(Math.abs(n)) };
    await e.append('accounts', row);
  }
  await e.sync();
  await e.submit();
  await apart();
}

/** What an accountant enters before and after the drafted entry. */
type Own = ((c: Any, n: number, entry?: string) => Promise<void>) | null;
const SECOND: Record<string, [Own, Own]> = {
  'twice, with the receipt': [
    null,
    (c, n) => own(c, n, `Sửa ${c.lot.name}`, '2026-12-12'),
  ],
  'twice, of another amount, with the bill': [
    null,
    (c, n) => own(c, n / 2, `Sửa ${c.bill}`, '2026-12-12'),
  ],
  'twice, of another amount, with the receipt': [
    null,
    (c, n) => own(c, n / 2, `Sửa ${c.lot.name}`, '2026-12-12'),
  ],
  'the accountant first': [
    (c, n) => own(c, n, `Sửa ${c.lot.name}`, '2026-12-08'),
    null,
  ],
  'twice, in January': [
    null,
    (c, n) => own(c, n, `Sửa ${c.lot.name}`, '2027-01-12'),
  ],
  'twice, without a number': [
    null,
    (c, n) => own(c, n, 'Sửa chiết khấu', '2026-12-12'),
  ],
  'taken back, with the entry': [
    null,
    (c, n, entry) => own(c, -n / 2, `Bỏ ${entry!}`, '2026-12-12'),
  ],
  'twice, of another amount, two numbers in one': [
    null,
    (c, n) => own(c, n / 2, `Sửa ${c.lot.name}/${c.bill}`, '2026-12-12'),
  ],
  'twice, of another amount, a number after a word': [
    null,
    (c, n) => own(c, n / 2, `Sửa giá_${c.lot.name}`, '2026-12-12'),
  ],
  'twice, of another amount, the supplier’s number': [
    null,
    async (c, n) => {
      const supplierReference = 'HD-7788';
      await c.fyo.db.update('PurchaseInvoice', {
        ...{ name: c.bill, supplierReference },
      });
      await own(c, n / 2, `Sửa ${supplierReference}`, '2026-12-12');
    },
  ],
  'taken back, two numbers in one': [
    null,
    (c, n, entry) => own(c, -n / 2, `Bỏ ${entry!}/${c.bill}`, '2026-12-12'),
  ],
  'taken back, without a number': [
    null,
    (c, n) => own(c, -n, 'Bỏ bút toán', '2026-12-12'),
  ],
};

for (const method of METHODS)
  for (const put of ['discount', 'vat'] as const) {
    test(`corrected, ${put}, ${method}`, async (t) => {
      const c = await faulty(method, put);
      t.deepEqual(await c.books(), FAULTY[put], 'not on the goods');
      t.equal(await c.says(DEC), WRONG[put], 'named');
      const entry = await c.correct(c.bill);
      t.deepEqual(await c.books(), RIGHT[put], 'the entry puts it right');
      t.equal(await c.says(DEC), '', 'nothing is left to say');
      t.equal(await c.says(JAN), '', 'nor later');
      t.equal(
        await c.says(NOV),
        `${WRONG[put]}, ${entry.name!}`,
        'the month before it still is wrong, with the entry'
      );
      await entry.cancel();
      t.deepEqual(await c.books(), FAULTY[put], 'its cancel takes it back');
      t.equal(await c.says(DEC), WRONG[put], 'named again');
      await closeAll();
    });

    test(`corrected next year, ${put}, ${method}`, async (t) => {
      const c = await faulty(method, put);
      const entry = await c.correct(c.bill, '2027-01-10');
      t.equal(
        await c.says(DEC),
        `${WRONG[put]}, ${entry.name!}`,
        'the year that ended stays wrong'
      );
      t.equal(await c.says(JAN), '', 'not the next one');
      await closeAll();
    });

    test(`some or all sold before it, ${put}, ${method}`, async (t) => {
      const c = await faulty(method, put);
      await c.g.ship(c.item, '2026-11-08', 4);
      await c.correct(c.bill);
      // At average cost, 4 of 15 went out at the wrong price: 6,000 or 2,000
      // a unit. The entry puts all on the 11 left.
      const average = {
        discount: 'open, cost 24000, stock 1186000 not 1210000',
        vat: 'open, cost -8000, stock 1306000 not 1298000',
      };
      t.equal(
        await c.says(DEC),
        method === METHODS[0] ? '' : average[put],
        'only what is still off, and nothing on 3389'
      );
      await closeAll();

      const d = await faulty(method, put);
      await d.g.ship(d.item, '2026-11-08', 15);
      const entry = await d.correct(d.bill);
      t.equal(
        await d.says(DEC),
        `corrected, ${entry.name!}`,
        'an entry on the cost alone is named as before'
      );
      await closeAll();
    });
  }

for (const method of METHODS) {
  for (const put of ['discount', 'vat'] as const)
    test(`a second entry, ${put}, ${method}`, async (t) => {
      const amount = put === 'vat' ? -30000 : 90000;
      const stock =
        put === 'vat' ? '1740000 not 1770000' : '1740000 not 1650000';
      for (const [what, [first, second]] of Object.entries(SECOND)) {
        const c = await faulty(method, put);
        await first?.(c, amount);
        const entry = await c.correct(c.bill);
        await second?.(c, amount, entry.name);
        // The stock as it was without the drafted entry, as any time before.
        for (const month of [DEC, JAN])
          t.ok(
            (await c.says(month)).startsWith(`open, stock ${stock}`),
            `${what}: still named`
          );
        await closeAll();
      }

      // Of another amount, and for something else: it isn't about this bill.
      const c = await faulty(method, put);
      // A longer number isn't the bill's.
      await own(c, 12345, `Tiền thuê kho ${c.bill}9`, '2026-12-08');
      await c.correct(c.bill);
      t.equal(await c.says(DEC), '', 'another entry on 3389 changes nothing');
      await closeAll();
    });

  test(`one of two bills corrected, ${method}`, async (t) => {
    const c = await shop(method, 'discount');
    const bills: string[] = [];
    for (const n of [1, 2]) {
      const bill = await c.draft(undefined, n);
      const gone = await c.back(3);
      await c.post(bill);
      bills.push(bill);
      await c.cancelPast(gone, ...bills);
    }
    t.equal(await c.says(DEC), WRONG.discount, 'both are off');
    await c.correct(bills[0]);
    t.equal(
      await c.says(DEC),
      'open, stock 1710000 not 1650000, 3389 -60000',
      'then only the other one, and the entry counts once'
    );
    t.notOk(
      /isn't off by this amount today/.test((await c.listed(DEC))[0].words.en),
      'today it is off by the same'
    );
    await c.correct(bills[1]);
    t.equal(await c.says(DEC), '', 'then neither');
    await closeAll();
  });

  test(`an entry on the stock and on the cost, ${method}`, async (t) => {
    // The bill's goods came first, and 2 of the 3 are sold: 60,000 is theirs.
    const c = await faulty(method, 'discount', 3, true);
    await c.g.ship(c.item, '2026-11-08', 2);
    await c.correct(c.bill);
    t.equal(
      await c.says(DEC),
      // At average cost 2 of 15 went out, with 12,000 of it.
      method === METHODS[0]
        ? ''
        : 'open, cost -48000, stock 1478000 not 1430000',
      'both parts of the entry count'
    );
    await closeAll();
  });

  test(`goods at two prices, noted after the entry, ${method}`, async (t) => {
    // Only the documents say then what is on 3389, and they don't have the
    // entry: it counts as it did before.
    const c = await shop(method, 'discount', false, false, 110000);
    const both = async (date: string) => {
      const gone = await c.g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: day(date), returnAgainst: c.lot.name },
        [100000, 110000].map((rate) => ({
          ...{ item: c.item, location: c.g.location, quantity: -3, rate },
        }))
      );
      await apart();
      return gone as Doc;
    };
    const bill = await c.draft();
    const gone = await both('2026-11-03');
    await c.post(bill);
    await c.cancelPast(gone, bill);
    await c.correct(bill);
    await both('2026-12-12');
    const its = await c.fyo.doc.getDoc('PurchaseInvoice', bill);
    const note = withReturnReason((await its.getReturnDoc()) as Any) as Any;
    await note.set('date', day('2026-12-13'));
    await note.sync();
    await note.submit();
    const [line, ...more] = await c.listed(DEC);
    t.deepEqual(
      [line?.state, line?.open, more],
      ['cantTell', [], []],
      '3389 is right with the entry, the rest can’t be told'
    );
    await closeAll();
  });

  test(`goods back again after the entry, ${method}`, async (t) => {
    for (const n of [1, 3]) {
      const c = await faulty(method, 'discount');
      await c.correct(c.bill);
      await c.back(n, '2026-12-12');
      t.deepEqual(
        await c.books(),
        [1650000 - n * 70000, -1440000 + n * 70000],
        `${n} at the price of the bill`
      );
      t.equal(await c.says(DEC), '', 'nothing is off');
      await closeAll();
    }
  });

  test(`a bill without marks, ${method}`, async (t) => {
    const c = await faulty(method, 'discount');
    await unmark(c);
    t.deepEqual(
      [...(await billsWithGoodsAway(c.fyo, DEC))],
      [c.bill],
      'found by its documents'
    );
    t.equal(await c.says(DEC), WRONG.discount, 'named');
    await c.correct(c.bill);
    t.equal(await c.says(DEC), '', 'and not once it is corrected');
    await closeAll();

    const part = await faulty(method, 'discount', 2);
    await unmark(part);
    t.equal(
      await part.says(DEC),
      'open, stock 1710000 not 1650000, 3389 -60000',
      'also where one had stayed: the two others are off'
    );
    await closeAll();
  });

  test(`a bill without marks that is right, ${method}`, async (t) => {
    const early = await shop(method, 'discount');
    const bill = await early.draft();
    await early.cancelPast(await early.back(3));
    await early.post(bill);
    await unmark({ ...early, bill });
    t.equal(
      (await billsWithGoodsAway(early.fyo, DEC)).size,
      0,
      'the goods were here again as the bill posted'
    );
    t.equal(await early.says(DEC), '', 'nothing to say');
    await closeAll();

    const plain = await faulty(method, 'plain');
    t.equal(
      (await billsWithGoodsAway(plain.fyo, DEC)).size,
      0,
      'no discount, and no VAT that stays'
    );
    await closeAll();

    const others = await shop(method, 'discount', false, true);
    const mine = await others.draft();
    const away = await others.back(2, undefined, others.other);
    await others.post(mine);
    await others.cancelPast(away, mine);
    t.equal(
      (await billsWithGoodsAway(others.fyo, DEC)).size,
      0,
      'only goods without a discount were away'
    );
    await closeAll();

    const gone = await shop(method, 'discount');
    const its = await gone.draft();
    await gone.back(3);
    await gone.post(its);
    t.equal(
      (await billsWithGoodsAway(gone.fyo, DEC)).size,
      0,
      'the goods return stands'
    );
    await closeAll();
  });

  test(`a bill after the period, ${method}`, async (t) => {
    const c = await shop(method, 'discount');
    const bill = await c.draft('2026-12-05');
    const gone = await c.back(3);
    await c.post(bill);
    await c.cancelPast(gone, bill);
    t.equal((await billsWithGoodsAway(c.fyo, NOV)).size, 0, 'not in November');
    t.equal((await billsWithGoodsAway(c.fyo, DEC)).size, 1, 'in December');
    await closeAll();
  });
}
