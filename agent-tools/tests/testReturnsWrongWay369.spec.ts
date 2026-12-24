/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 369: goods for free go back, of a receipt billed in parts with a
 * discount. Version 0.4.54 took more off the goods than they had, at average
 * cost, and posted the goods return the wrong way round: stock in hand went
 * down by what the stock ledger rose. What it posted stays; Month end names it
 * with both ways out. Synthetic (shared rule 9), in thousands.
 */
import test from 'tape';
import { periodCloseCheck } from 'agent-tools/tools/periodClose';
import { setPeriodLock } from 'models/closing/periodLock';
import { PriceStory } from 'models/inventory/linePrices';
import { raisedByReturn } from 'models/inventory/raisedByReturn';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { stockValueTie } from 'models/inventory/stockReads';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { closeAll } from './vatCompany287';
import { delivery, METHODS } from './billPrices355';
import type { Line, Method } from './billPrices355';

type Any = any;
const LAST = '2026-12-31';
const CAME: Line[] = [
  [2, 0],
  [5, 100],
];

/** A receipt of 2 for free and 5 at 100, each with its bill, 8% off. */
async function billed(
  method: Method,
  { came = CAME, off = 8, freeFirst = true } = {}
) {
  const c = await delivery(method, came, 'tt133');
  const [[free], [paid, price]] = came;
  const discounted = () =>
    c.bill(
      [],
      [
        {
          item: c.item,
          account: c.g.acc('3389'),
          quantity: paid,
          rate: price * 1000,
          tax: 'VAT-10-IN',
          setItemDiscountAmount: false,
          itemDiscountPercent: off,
        },
      ]
    );
  if (!freeFirst) await discounted();
  await c.run(['bill', [[free, 0]]]);
  if (freeFirst) await discounted();
  const send = async (units: number) =>
    (await c.g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: c.date(), returnAgainst: c.receipt.name },
      [{ item: c.item, location: c.g.location, quantity: -units, rate: 0 }]
    )) as Any;
  const entryOf = async () => {
    const [x] = await raisedByReturn(c.fyo, LAST);
    const entry = c.fyo.doc.getNewDoc('JournalEntry', {
      date: c.date(),
      entryType: 'Journal Entry',
      userRemark: x.receipt,
    }) as Any;
    for (const { account, amount } of x.entry)
      await entry.append('accounts', {
        account,
        ...(amount.isNegative() ? { credit: amount.neg() } : { debit: amount }),
      });
    await entry.sync();
    await entry.submit();
  };
  const tie = async () => (await stockValueTie(c.fyo, LAST)).difference.float;
  const named = async () =>
    (await raisedByReturn(c.fyo, LAST)).map((x) => [
      x.returns.length,
      x.amount.float / 1000,
      x.entry.map((e) => [e.account.slice(0, 4), e.amount.float / 1000]),
      x.hasEntry,
    ]);
  return { ...c, send, entryOf, tie, named };
}

for (const method of METHODS)
  for (const bills of ['two bills', 'one bill'])
    test(`${method}, ${bills}: a goods return is cancelled and entered again`, async (t) => {
      const c =
        bills === 'two bills'
          ? await billed(method)
          : await delivery(method, CAME, 'tt133');
      const line = { item: c.item, account: c.g.acc('3389') };
      if (bills === 'one bill')
        await c.bill(
          [[2, 0]],
          [
            {
              ...line,
              quantity: 5,
              rate: 100000,
              tax: 'VAT-10-IN',
              setItemDiscountAmount: false,
              itemDiscountPercent: 8,
            },
          ]
        );
      const send = async (units: number, rate: number) =>
        (await c.g.post(
          'PurchaseReceipt',
          { party: 'NCC', date: c.date(), returnAgainst: c.receipt.name },
          [{ item: c.item, location: c.g.location, quantity: -units, rate }]
        )) as Any;
      const free = await send(2, 0);
      const paid = await send(1, 100000);
      t.deepEqual(await c.now(), [368, 0, 92]);
      await free.cancel();
      t.deepEqual(await c.now(), [368, 0, 92]);
      const again = await send(2, 0);
      t.deepEqual(await c.now(), [368, 0, 92], 'free as before');
      // The later one was told by what was there without this one.
      let why = '';
      await paid.cancel().catch((e: Error) => (why = e.message));
      t.ok(
        why.startsWith(`First cancel goods return ${again.name}, then`),
        why
      );
      t.deepEqual(await c.now(), [368, 0, 92], 'nothing was cancelled');
      await again.cancel();
      await paid.cancel();
      t.deepEqual(await c.now(), [460, 0, 0]);
      await send(1, 100000);
      await send(1, 0);
      await send(1, 0);
      t.deepEqual(await c.now(), [368, 0, 92]);
      await closeAll();
    });

/** `more` too much goes back on the goods kept, as version 0.4.54 had it. */
async function tooMuch<T>(
  more: number,
  isOld: boolean,
  post: () => Promise<T>
) {
  const undo: (() => void)[] = [];
  const patch = (its: Any, name: string, to: unknown) => {
    const was = its[name];
    its[name] = to;
    undo.push(() => (its[name] = was));
  };
  const { send } = PriceStory.prototype as Any;
  patch(PriceStory.prototype, 'send', async function (this: Any, ...x: Any[]) {
    const sent = await send.apply(this, x);
    const [first, ...rest] = sent.swaps;
    const add = (m: Any) => m.add(more * 1000);
    const less = (m: Any) => m.sub(more * 1000);
    const [part, ...parts] = first.parts;
    const [at, ...others] = part.placed;
    const placed = [{ ...at, amount: less(at.amount) }, ...others];
    const swap = {
      ...first,
      amount: add(first.amount),
      inStock: add(first.inStock),
      parts: [{ ...part, inStock: less(part.inStock), placed }, ...parts],
    };
    return { ...sent, swaps: [swap, ...rest] };
  });
  if (isOld) {
    const { getPostingAmount } = StockTransfer.prototype;
    patch(
      StockTransfer.prototype,
      'getPostingAmount',
      async function (this: StockTransfer, values: Any) {
        return (await getPostingAmount.call(this, values)).abs();
      }
    );
    patch(LedgerPosting.prototype, 'moveNegativesToOtherSide', () =>
      Promise.resolve()
    );
  }
  try {
    return await post();
  } finally {
    undo.forEach((f) => f());
  }
}

for (const method of METHODS)
  for (const freeFirst of [true, false])
    test(`${method}: the free goods go back, ${
      freeFirst ? 'their bill first' : 'their bill last'
    }`, async (t) => {
      const c = await billed(method, { freeFirst });
      t.deepEqual(await c.now(), [460, 0, 0]);
      const first = await c.send(1);
      t.deepEqual(await c.now(), [460, 0, 0], 'they cost nothing');
      await c.send(1);
      t.deepEqual(await c.now(), [460, 0, 0]);
      t.equal(await c.tie(), 0, 'as the stock ledger has it');
      t.deepEqual(await c.named(), []);
      t.ok(first.name);
      await c.run(['sell', 5]);
      t.deepEqual(await c.now(), [0, 460, 0]);
      await closeAll();
    });

for (const method of METHODS)
  test(`${method}: some free goods back before the only bill, one after`, async (t) => {
    const c = await delivery(
      method,
      [
        [4, 0],
        [3, 100],
      ],
      'tt133'
    );
    await c.run(['send', [[2, 0]]]);
    await c.bill(
      [[2, 0]],
      [
        {
          item: c.item,
          account: c.g.acc('3389'),
          quantity: 3,
          rate: 100000,
          tax: 'VAT-10-IN',
          setItemDiscountAmount: false,
          itemDiscountPercent: 10,
        },
      ]
    );
    t.deepEqual(await c.now(), [270, 0, 0]);
    await c.run(['send', [[1, 0]]]);
    t.deepEqual(await c.now(), [270, 0, 0]);
    t.ok((await stockValueTie(c.fyo, LAST)).ties);
    await closeAll();
  });

const NAMED = [
  [
    1,
    32,
    [
      ['1561', 32],
      ['3389', -16],
      ['632 ', -16],
    ],
    false,
  ],
];
const old = async () => {
  const c = await billed('MovingAverage');
  const sent = await tooMuch(16, true, () => c.send(2));
  return { ...c, sent };
};

test('a file of 0.4.54: Month end names it, and changes nothing', async (t) => {
  const c = await old();
  t.deepEqual(await c.now(), [444, 0, 16], 'as version 0.4.54 left it');
  t.equal(await c.tie(), 32000);
  const rows = async () =>
    JSON.stringify([
      await c.fyo.db.getAllRaw('AccountingLedgerEntry', { fields: ['*'] }),
      await c.fyo.db.getAllRaw('StockLedgerEntry', { fields: ['*'] }),
    ]);
  const before = await rows();
  t.deepEqual(await c.named(), NAMED);
  t.deepEqual(await raisedByReturn(c.fyo, '2026-12-03'), [], 'not that day');
  const check = (await periodCloseCheck({ fyo: c.fyo } as Any, {
    fromDate: '2026-12-01',
    toDate: LAST,
  })) as Any;
  t.equal(await rows(), before, 'posted rows stay as they are');
  t.equal(check.raisedByReturn.count, 1);
  t.deepEqual(check.raisedByReturn.receipts[0].entry[1], {
    account: c.g.acc('3389'),
    side: 'credit',
    amount: '16000.00',
  });
  const others = [check.openAfterReturns, check.openAfterBills];
  t.deepEqual(others, [undefined, undefined], 'one answer for the receipt');
  t.notOk(check.wrongAmounts, 'nor there as one it can’t check');

  await c.sent.cancel();
  t.deepEqual([await c.now(), await c.tie()], [[460, 0, 0], 0]);
  await c.send(2);
  t.deepEqual([await c.now(), await c.tie()], [[460, 0, 0], 0], 'and again');
  t.deepEqual(await c.named(), []);
  await c.run(['sell', 5]);
  t.deepEqual(await c.now(), [0, 460, 0]);
  await closeAll();
});

test('a file of 0.4.54: a paid unit goes back too', async (t) => {
  const c = await old();
  await c.run(['send', [[1, 100]]]);
  t.deepEqual(await c.now(), [352, 0, 108], 'at its price less the discount');
  t.deepEqual(await c.named(), NAMED);
  await c.entryOf();
  t.deepEqual([await c.now(), await c.tie()], [[384, -16, 92], 0]);
  await closeAll();
});

test('the entry instead: before and after the goods are sold', async (t) => {
  const c = await old();
  await c.entryOf();
  t.deepEqual([await c.now(), await c.tie()], [[476, -16, 0], 0]);
  t.deepEqual(await c.named(), [], 'not asked for twice');
  await c.run(['sell', 5]);
  t.deepEqual([await c.now(), await c.tie()], [[0, 460, 0], 0]);
  await closeAll();

  const sold = await old();
  await sold.run(['sell', 5]);
  t.deepEqual(await sold.now(), [-32, 476, 16]);
  try {
    await sold.sent.cancel();
    t.fail('cancelled');
  } catch (e) {
    t.ok(/less than nothing/.test((e as Error).message), 'refused in words');
  }
  t.deepEqual(await sold.named(), NAMED);
  await sold.entryOf();
  t.deepEqual([await sold.now(), await sold.tie()], [[0, 460, 0], 0]);
  t.deepEqual(await sold.named(), []);
  await closeAll();
});

test('part of the entry is in: only the rest; a closed period', async (t) => {
  const c = await old();
  // What version 0.4.54 asked for: 3389 to the cost of the goods.
  const entry = c.fyo.doc.getNewDoc('JournalEntry', {
    date: c.date(),
    entryType: 'Journal Entry',
    userRemark: c.receipt.name,
  }) as Any;
  await entry.append('accounts', { account: c.g.acc('632'), debit: 16000 });
  await entry.append('accounts', { account: c.g.acc('3389'), credit: 16000 });
  await entry.sync();
  await entry.submit();
  t.deepEqual(await c.named(), [
    [
      1,
      32,
      [
        ['1561', 32],
        ['632 ', -32],
      ],
      true,
    ],
  ]);
  await setPeriodLock(c.fyo, {
    lockDate: '2026-12-04',
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'a test',
  });
  try {
    await c.sent.cancel();
    t.fail('cancelled in a closed period');
  } catch {
    t.pass('refused in a closed period');
  }
  await c.entryOf();
  t.deepEqual([await c.now(), await c.tie()], [[476, -16, 0], 0]);
  t.deepEqual(await c.named(), []);
  await closeAll();
});

test('a goods return that would raise the stock posts so', async (t) => {
  const c = await billed('MovingAverage');
  await tooMuch(16, false, () => c.send(2));
  t.deepEqual(await c.now(), [476, 0, -16]);
  t.equal(await c.tie(), 0, 'the stock account goes with the stock');
  t.deepEqual(await c.named(), [], 'and it isn’t one the wrong way round');
  await closeAll();
});
