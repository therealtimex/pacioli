/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
// Issue 379, at average cost: goods sent back in parts, each rounded. The last
// ones take what is left, when only rounding is missing. Synthetic.
import { AverageRests } from 'models/inventory/averageRest';
import { stockValueTie } from 'models/inventory/stockReads';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { handleApprovalsRequest } from '../approverHttp';
import { goodsBackNote } from '../goodsBackNote';
import { approvalsPostingGate } from '../postingGate';
import { updated } from './averageRest404';
import { company } from './linePrices358';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

const { PurchaseReceipt: P, PurchaseInvoice: PI } = ModelNameEnum;
const OTHER = 'Kho 2';

const start = async (kind: 'household' | 'tt133' = 'household') => {
  const g: Any = await goods('MovingAverage', kind);
  const item = await g.item();
  const receive = (
    quantity: number,
    rate: number,
    date: string,
    location = g.location
  ) => g.receive([{ item, quantity, rate, location }], date);
  const bill = (receipt: Any, quantity: number, rate: number, off?: number) =>
    g.post(
      PI,
      {
        party: 'NCC',
        date: day('2026-08-03'),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      [
        {
          item,
          account: g.acc('3389'),
          tax: VAT,
          quantity,
          rate,
          ...(off ? { itemDiscountPercent: off } : {}),
        },
      ]
    );
  /** What stops it; '' when it posts. */
  const back = async (receipt: Any, quantity: number, rate: number) => {
    try {
      await g.post(
        P,
        {
          party: 'NCC',
          date: day('2026-08-10'),
          returnAgainst: receipt.name,
        },
        [{ item, location: g.location, quantity: -quantity, rate }]
      );
      return '';
    } catch (error) {
      return String((error as Error).message);
    }
  };
  const open = async () => {
    const b = await g.balances('1561', '3389');
    return [Math.round(b['1561'] ?? 0), Math.round(b['3389'] ?? 0)];
  };
  return { g, item, receive, bill, back, open };
};

test('issue 379: the last units go back though a dong is missing', async (t) => {
  // Units and a price whose VAT or discount makes each of them round up.
  for (const [kind, units, rate, off] of [
    ['household', 3, 33335, undefined],
    ['household', 16, 33335, undefined],
    ['tt133', 5, 33334, 10],
    // Each rounded down: some would stay without goods.
    ['household', 16, 33333, undefined],
    ['tt133', 5, 33330, 15],
  ] as const) {
    const at = `${kind}, ${units} one by one`;
    const c = await start(kind);
    const receipt = await c.receive(units, rate, '2026-08-01');
    const bill = await c.bill(receipt, units, rate, off);
    for (let i = 1; i <= units; i++)
      t.equal(await c.back(receipt, 1, rate), '', `${at}: number ${i} posts`);
    t.equal(await c.g.worth(c.item), 0, `${at}: nothing is left of the value`);
    await c.g.noteOf(bill, '2026-08-12', { [c.item]: units });
    // In many parts, a debit note after them all rounds their VAT once more, by
    // half a dong for each: some of that stays on 3389, as in v0.4.77.
    const [stock, open] = await c.open();
    t.equal(stock, 0, `${at}: the stock is even`);
    t.ok(Math.abs(open) <= (units > 5 ? units / 2 : 0), `${at}: so is 3389`);
    await c.g.ties(t, at);
    await closeAll();
  }
  t.end();
});

test('issue 379: also beside other goods of the item', async (t) => {
  for (const [what, location, date] of [
    ['in another place', OTHER, '2026-08-01'],
    ['that come later', undefined, '2026-08-20'],
  ] as const) {
    const c = await start();
    const receipt = await c.receive(3, 33335, '2026-08-01');
    await c.bill(receipt, 3, 33335);
    await c.receive(2, 50000, date, location);
    for (let i = 0; i < 2; i++) await c.back(receipt, 1, 33335);
    t.equal(await c.back(receipt, 1, 33335), '', `goods ${what}: it posts`);
    t.equal((await c.open())[0], 100000, `goods ${what}: their value stays`);
    await c.g.ties(t, what);
    await closeAll();
  }
  t.end();
});

test('issue 379: more than rounding is missing: refused', async (t) => {
  // One of each is there at 10,002 on average, and one is sold: the other goes
  // back at 10,004. Its price and the average differ by 2 dong.
  for (const [what, before] of [
    ['2 dong', 0],
    ['2 dong, after 10 sales that emptied the place', 10],
  ] as const) {
    const c = await start('tt133');
    if (before) {
      await c.receive(before, 7000, '2026-07-01');
      for (let i = 0; i < before; i++) await c.g.ship(c.item, '2026-07-02', 1);
    }
    await c.receive(1, 10000, '2026-08-01');
    const receipt = await c.receive(1, 10004, '2026-08-01');
    await c.receive(2, 50000, '2026-08-01', OTHER);
    await c.g.ship(c.item, '2026-08-02', 1);
    const was = await c.open();
    const why = await c.back(receipt, 1, 10004);
    t.match(
      why,
      /Check where the goods actually went back/,
      `${what}: refused`
    );
    t.notOk(/[Mm]ove it|move back/.test(why), 'and no transfer is asked for');
    t.deepEqual(await c.open(), was, `${what}: nothing was posted`);
    await closeAll();
  }
  t.end();
});

test('issue 379: a unit that stays keeps no value below zero', async (t) => {
  const c = await start();
  const receipt = await c.receive(3, 33335, '2026-08-01');
  await c.bill(receipt, 3, 33335);
  await c.receive(1, 0, '2026-08-01');
  for (let i = 0; i < 2; i++) await c.back(receipt, 1, 33335);
  const why = await c.back(receipt, 1, 33335);
  t.match(why, /more than the/, 'beside a free one: refused as before');
  t.equal(await c.g.worth(c.item), 36668, 'nothing was posted');
  await closeAll();
  t.end();
});

test('issue 379: the approval page says what rounding does', async (t) => {
  for (const [rate, credit, books, diff] of [
    [33333, 36666, 36671, 5],
    [33335, 36669, 36661, -8],
  ]) {
    const c = await start();
    const receipt = await c.receive(16, rate, '2026-08-01');
    await c.bill(receipt, 16, rate);
    for (let i = 0; i < 15; i++) await c.back(receipt, 1, rate);
    const draft: Any = c.g.fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: day('2026-08-10'),
      returnAgainst: receipt.name,
    });
    await draft.append('items', {
      item: c.item,
      location: c.g.location,
      quantity: -1,
      rate,
    });
    await draft.sync();
    const { averageRest } = await withReceiptDiscount(c.g.fyo, {
      schemaName: P,
      name: draft.name,
    } as Any);
    const [rest, ...more]: Any[] = averageRest ?? [];
    t.deepEqual(
      [rest?.credit, rest?.books, rest?.diff].map(Number),
      [credit, books, diff],
      `${rate}: at its price, what it posts, and the difference`
    );
    t.ok(rest?.isRounding && !more.length, `${rate}: only by rounding`);
    t.match(String(rest?.account), /3389/, `${rate}: which account takes it`);
    await draft.submit();
    t.equal(await c.g.worth(c.item), 0, `${rate}: nothing is left`);
    t.ok(
      (
        await c.g.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['debit'],
          filters: { referenceName: draft.name, account: c.g.acc('3389') },
        })
      ).some((r: Any) => Number(r.debit) === books),
      `${rate}: and it posts just that`
    );
    await closeAll();
  }
  t.end();
});

/** What an earlier version did with the last units: it left 5 there. */
async function byEarlier<T>(run: () => Promise<T>): Promise<T> {
  const { isRounding } = AverageRests;
  AverageRests.isRounding = () => false;
  try {
    return await run();
  } finally {
    AverageRests.isRounding = isRounding;
  }
}
/** 15 of 16 went back, and the last one is a draft. */
async function lastDraft() {
  const c = await start();
  const receipt = await c.receive(16, 33333, '2026-08-01');
  await c.bill(receipt, 16, 33333);
  for (let i = 0; i < 15; i++) await c.back(receipt, 1, 33333);
  const { fyo } = c.g;
  const draft = async (): Promise<Any> => {
    const doc: Any = fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: day('2026-08-10'),
      returnAgainst: receipt.name,
    });
    await doc.append('items', {
      item: c.item,
      location: c.g.location,
      quantity: -1,
      rate: 33333,
    });
    return await doc.sync();
  };
  return { ...c, fyo, draft };
}

test('issue 379: approved on an earlier version: refused, never other amounts', async (t) => {
  for (const [what, change, says] of [
    ['nothing else', updated, /Nobody edited the document.*earlier version/s],
    ['not updated since', async () => {}, /master data such as a Tax template/],
    [
      'a tax was saved since',
      async (fyo: Any) => {
        await updated(fyo);
        const tax = await fyo.doc.getDoc('Tax', VAT);
        await tax.set('details', tax.details);
        await tax.sync();
      },
      /master data such as a Tax template/,
    ],
  ] as [string, (fyo: Any) => Promise<void>, RegExp][]) {
    const c = await lastDraft();
    const { fyo } = c;
    const http = async (more: Any): Promise<Any> =>
      handleApprovalsRequest(
        { headers: { authorization: `Bearer ${TOKEN}` }, ...more },
        { getFyo: () => fyo }
      );
    const draft = await c.draft();
    const id = await byEarlier(async () => {
      const { approval } = await c.g.write('request_approval', {
        schemaName: P,
        name: draft.name,
      });
      const { status } = await http({
        method: 'POST',
        id: approval.id,
        action: 'decide',
        body: {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'made up',
        },
      });
      t.equal(status, 200, `${what}: approved`);
      return approval.id as string;
    });
    await new Promise((r) => setTimeout(r, 5));
    await change(fyo);
    const { approval } = (await http({ method: 'GET', id })).payload;
    t.deepEqual(
      [approval.effectiveStatus, approval.staleCause ?? null],
      ['stale', change === updated ? 'RETURN_VALUE_NEW' : null],
      `${what}: the page`
    );
    const gate = allowAllPostingGateForTests;
    const { check } = gate;
    gate.check = (...args) => approvalsPostingGate.check(...args);
    const post = async () =>
      (
        await fyo.doc.getDoc(P, draft.name, { skipDocumentCache: true })
      ).submit();
    const before = await c.g.balances('1561', '3389');
    try {
      const error = await post().then(
        () => null,
        (e: Any) => e
      );
      t.equal(error?.code, 'APPROVAL_STALE', `${what}: refused`);
      t.match(String(error?.message), says, `${what}: and says why`);
      t.deepEqual(await c.g.balances('1561', '3389'), before, 'nothing posted');
    } finally {
      gate.check = check;
    }
    await closeAll();
  }
  t.end();
});

test('issue 379: one that an earlier version posted keeps its amounts', async (t) => {
  const c = await lastDraft();
  const open = () => c.g.balances('1561', '3389');
  const before = await open();
  const draft = await c.draft();
  await byEarlier(() => draft.submit());
  const posted = await open();
  t.equal(await c.g.worth(c.item), 5, 'it left 5 there');
  t.equal(before['1561'] - posted['1561'], 36666, 'its amount');
  await draft.cancel();
  t.deepEqual(await open(), before, 'cancelled: just that comes back');
  await (await c.draft()).submit();
  t.equal(await c.g.worth(c.item), 0, 'entered again: a new one takes it all');
  t.equal(before['1561'] - (await open())['1561'], 36671);
  await closeAll();
  t.end();
});

test('issue 379: more than rounding would stay: it stays, and is named', async (t) => {
  // As above, but the dearer one is sold: 2 dong too much stay.
  const c = await start('tt133');
  const receipt = await c.receive(1, 10000, '2026-08-01');
  await c.receive(1, 10004, '2026-08-01');
  await c.receive(2, 50000, '2026-08-01', OTHER);
  await c.g.ship(c.item, '2026-08-02', 1);
  const draft: Any = c.g.fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day('2026-08-10'),
    returnAgainst: receipt.name,
  });
  await draft.append('items', {
    item: c.item,
    location: c.g.location,
    quantity: -1,
    rate: 10000,
  });
  await draft.sync();
  const stays: Any[] = ((await goodsBackNote(draft)) as Any)?.stays ?? [];
  t.deepEqual(
    stays.map((x) => [x.kind, x.location, Number(x.amount)]),
    [['stock', c.g.location, 2]],
    'the page names it'
  );
  await draft.submit();
  t.equal(await c.g.worth(c.item), 2, 'and it stays');
  await closeAll();
  t.end();
});

test('issue 379: the same in dollars, by a cent', async (t) => {
  const c = await company('United States', 'MovingAverage');
  await c.receive([[3, 33.335]]);
  for (let i = 0; i < 3; i++) await c.send([[1, 33.335]]);
  t.equal((await c.now())[0], 0, 'nothing is left of the value');
  t.ok((await stockValueTie(c.fyo, '2026-12-31')).ties, 'the ledger agrees');
  await c.close();
  t.end();
});
