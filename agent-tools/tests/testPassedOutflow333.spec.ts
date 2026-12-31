/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 333: a draft dated after a supplier's bill, but before goods that had
 * left when the bill was entered. The note says so before it posts, with the
 * amount where it is sure; its steps are followed to the end and give the
 * books of the right order. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { setPeriodLock } from 'models/closing/periodLock';
import { standsBeforeCounted, wentLater } from 'models/inventory/passedOutflow';
import { handleApprovalsRequest } from '../approverHttp';
import { beforeItsBillIn } from '../beforeItsBill';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { Goods, goods, METHODS } from './vatGoods287';

const RECEIVED = '2026-12-01';
const BILLED = '2026-12-05';
const AFTER = '2026-12-20';
const PASSED = '2026-12-10';

const fresh = async (g: Goods, schemaName: string, name: string) =>
  (await g.fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  })) as Any;
const again = async (g: Goods, r: Doc) =>
  await fresh(g, 'PurchaseReceipt', r.name!);
const receive = async (g: Goods, item: string, date = RECEIVED) =>
  await g.receive([{ item, quantity: 10, rate: 100000 }], date);
const saleDraft = async (g: Goods, item: string, date: string, n: number) =>
  (await g.write('create_draft_shipment', {
    party: 'KH',
    date,
    items: [{ item, location: g.location, quantity: n, rate: '150000' }],
  })) as Any;
const said = (d: Any) =>
  ((d.beforeItsBill ?? []) as Any[]).map((b) => [
    b.bill,
    b.passed ?? false,
    b.amount === null ? null : Number(b.amount),
    b.again ?? b.why ?? null,
  ]);
async function books(g: Goods): Promise<Record<string, number>> {
  const { fyo } = g;
  const names = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as Any[]
    ).map((r) => [r.name, String(r.accountNumber ?? '')])
  );
  const out: Record<string, number> = { '1561': 0, '632': 0 };
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Any[]) {
    const k = names.get(r.account)!;
    if (k in out) out[k] += Number(r.debit) - Number(r.credit);
  }
  return out;
}
async function invoiced(g: Goods, sale: Doc, date: string) {
  const d = await draftInvoiceFromStockTransfer(g.fyo, {
    transferType: 'Shipment',
    transfer: sale.name!,
    date,
  });
  await (await fresh(g, 'SalesInvoice', d.name)).submit();
}

test('average cost: the amount is what its cost lacks, and the steps put it right', async (t) => {
  for (const tax of ['VAT-10-IN', 'VAT-8-IN']) {
    const g = await goods('MovingAverage', 'household');
    const a = await g.item();
    const r = await receive(g, a);
    await g.ship(a, AFTER, 4);
    const bill = await g.billOf(r, BILLED, { [a]: { tax } });
    const d = await saleDraft(g, a, PASSED, 3);
    const each = tax === 'VAT-10-IN' ? 110000 : 108000;
    const lacks = tax === 'VAT-10-IN' ? 12000 : 9600;
    t.deepEqual(said(d), [[bill.name, true, lacks, true]], tax);
    t.deepEqual(
      d.beforeItsBill[0].accounts.map((x: Any) => Number(x.amount)),
      [lacks]
    );
    for (const lang of ['en', 'vi', 'pl'])
      t.notOk(/[{}]/.test(d.beforeItsBill[0].words[lang]), `${lang}: filled`);

    // Its steps: the bill's cancel, the draft, the bill again.
    await (await fresh(g, 'PurchaseInvoice', bill.name!)).cancel();
    await (await fresh(g, 'Shipment', d.name)).submit();
    await g.billOf(await again(g, r), BILLED, { [a]: { tax } });
    t.deepEqual(await books(g), { '1561': 3 * each, '632': 7 * each }, 'right');
    t.ok((await g.tie()).ties, 'it ties');

    // Posted all the same, the books are off by the amount said.
    const h = await goods('MovingAverage', 'household');
    const b = await h.item();
    const s = await receive(h, b);
    await h.ship(b, AFTER, 4);
    await h.billOf(s, BILLED, { [b]: { tax } });
    await h.ship(b, PASSED, 3);
    t.deepEqual(
      await books(h),
      { '1561': 3 * each + lacks, '632': 7 * each - lacks },
      'as said'
    );
  }
});

test('in a batch: one line for each, with its document', async (t) => {
  for (const m of METHODS) {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    await g.ship(a, AFTER, 4);
    const bill = await g.billOf(r, BILLED, { [a]: {} });
    const docs: { schemaName: string; name: string }[] = [];
    for (const [date, n] of [
      [PASSED, 3],
      ['2026-12-12', 2],
      ['2026-12-22', 1],
    ] as const)
      docs.push({
        schemaName: 'Shipment',
        name: (await saleDraft(g, a, date, n)).name,
      });
    const { batch } = await g.write('request_batch_approval', {
      documents: docs,
    });
    const out = (await handleApprovalsRequest(
      {
        method: 'GET',
        id: batch.id,
        headers: { authorization: `Bearer ${TOKEN}` },
        query: { items: '1', snapshots: '1' },
      } as Any,
      { getFyo: () => g.fyo }
    )) as Any;
    t.deepEqual(
      ((out.payload.batch.beforeItsBill ?? []) as Any[]).map((b) => [
        b.bill,
        b.passed,
        b.amount === null ? null : Number(b.amount),
        b.documents.map((d: Any) => d.name),
      ]),
      m === 'FIFO'
        ? // The first of them goes out right; it isn't posted yet.
          [[bill.name, true, null, [docs[1].name]]]
        : // One line: the bill is cancelled once, for both.
          [[bill.name, true, 20000, [docs[0].name, docs[1].name]]],
      m
    );
    const { en, vi, pl } = out.payload.batch.beforeItsBill[0].words;
    for (const w of [en, vi, pl]) t.notOk(/[{}]/.test(w), w);
    if (m === 'MovingAverage')
      t.ok(/^2 documents of this batch.*post them, and then/.test(en), en);
  }
});

test('first in, first out: a sale dated before the bill is no first one', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const r = await receive(g, a);
  await g.ship(a, AFTER, 1);
  await g.billOf(r, BILLED, { [a]: {} });
  await g.ship(a, '2026-12-03', 4);
  const before = (await books(g))['632'];
  const d = await saleDraft(g, a, PASSED, 3);
  t.deepEqual(said(d), []);
  await (await fresh(g, 'Shipment', d.name)).submit();
  t.equal((await books(g))['632'] - before, 330000, 'it goes out right');
});

test('average cost: with other goods there, no amount', async (t) => {
  const g = await goods('MovingAverage', 'household');
  const a = await g.item();
  const r = await receive(g, a);
  await receive(g, a, '2026-12-02');
  await g.ship(a, AFTER, 4);
  const bill = await g.billOf(r, BILLED, { [a]: {} });
  const d = await saleDraft(g, a, PASSED, 3);
  // The bill entered again would make it worse: finance-architect ran it.
  t.deepEqual(said(d), [[bill.name, true, null, false]]);
  const { en } = d.beforeItsBill[0].words;
  t.ok(en.endsWith("Pacioli can't work out the amount. Ask your accountant."));
  t.notOk(en.includes('cancel the bill'), 'no steps');
});

test('no steps where the goods were moved, or another receipt came later', async (t) => {
  for (const m of METHODS)
    for (const what of ['moved', 'later receipt'] as const) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await receive(g, a);
      await g.ship(a, AFTER, 4);
      const bill = await g.billOf(r, BILLED, { [a]: {} });
      if (what === 'moved') await g.move(a, '2026-12-09', 1);
      else {
        await g.ship(a, '2026-12-09', 1);
        await receive(g, a, '2026-12-21');
      }
      const d = await saleDraft(g, a, PASSED, 2);
      t.deepEqual(said(d), [[bill.name, true, null, false]], `${m}: ${what}`);
    }
});

test('average cost: a bill that has to stay says why', async (t) => {
  const g = await goods('MovingAverage', 'household');
  const a = await g.item();
  const r = await receive(g, a);
  await g.ship(a, AFTER, 4);
  const bill = await g.billOf(r, BILLED, { [a]: {} });
  await invoiced(g, await g.ship(a, '2026-12-21', 1), '2026-12-21');
  const d = await saleDraft(g, a, PASSED, 3);
  t.deepEqual(said(d), [[bill.name, true, 12000, false]]);
  t.equal(d.beforeItsBill[0].why, 'COUNTED');
  const { en } = d.beforeItsBill[0].words;
  t.ok(
    /You can post this document\. Don't cancel the bill for it/.test(en),
    en
  );
});

test('first in, first out: the second in between, with the steps but no amount', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const r = await receive(g, a);
  await g.ship(a, AFTER, 4);
  const bill = await g.billOf(r, BILLED, { [a]: {} });
  t.deepEqual(said(await saleDraft(g, a, PASSED, 3)), [], 'the first');
  await g.ship(a, PASSED, 3);
  t.deepEqual(await books(g), { '1561': 330000, '632': 770000 }, 'is right');
  t.deepEqual(said(await saleDraft(g, a, '2026-12-22', 2)), [], 'after all');
  t.deepEqual(said(await saleDraft(g, a, '2026-12-09', 2)), [], 'before it');
  const d = await saleDraft(g, a, '2026-12-12', 2);
  t.deepEqual(said(d), [[bill.name, true, null, true]], 'the second');
  const { en } = d.beforeItsBill[0].words;
  t.ok(
    /its cost, or the cost of later sales.*Don't approve or post it yet\. Apart from this document, .*sold or used since it was posted\? If so, .* If not, have your agent cancel/.test(
      en
    ),
    en
  );

  // Its steps. The bill's cancel names what counted it, which goes first.
  const steps = async (name: string): Promise<void> => {
    try {
      await (await fresh(g, 'PurchaseInvoice', name)).cancel();
    } catch (e) {
      const { cancelFirst } = e as Any;
      if (!cancelFirst?.length) throw e;
      for (const s of cancelFirst)
        await (await fresh(g, s.referenceType, s.referenceName)).cancel();
      await steps(name);
      for (const s of [...cancelFirst].reverse())
        await g.ship(a, String(s.date).slice(0, 10), 3);
    }
  };
  await steps(bill.name!);
  await (await fresh(g, 'Shipment', d.name)).submit();
  await g.billOf(await again(g, r), BILLED, { [a]: {} });
  t.deepEqual(await books(g), { '1561': 110000, '632': 990000 }, 'right');
  t.ok((await g.tie()).ties, 'it ties');
});

for (const m of METHODS)
  test(`${m}: a note without steps where another receipt's goods are there`, async (t) => {
    // Of finance-architect's: 2,316 too low as posted, 17,761 too high with
    // the steps, first in, first out.
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 20, rate: 100000 }],
      RECEIVED
    );
    const other = await g.receive(
      [{ item: a, quantity: 10, rate: 130000 }],
      '2026-12-02'
    );
    await g.billOf(other, '2026-12-03', { [a]: { rate: g.fyo.pesa(130000) } });
    await g.ship(a, '2026-12-14', 3);
    const bill = await g.billOf(r, BILLED, { [a]: {} });
    await g.ship(a, '2026-12-07', 2);
    const d = await saleDraft(g, a, PASSED, 3);
    const mine = said(d).filter((x) => x[0] === bill.name);
    t.deepEqual(mine, [[bill.name, true, null, false]]);
    t.ok(d.beforeItsBill[0].words.en.endsWith('Ask your accountant.'));
  });

for (const m of METHODS)
  test(`${m}: no note in any usual order`, async (t) => {
    const g = await goods(m, 'household');
    const a = await g.item();
    const r = await receive(g, a);
    await g.ship(a, PASSED, 2);
    await g.billOf(r, BILLED, { [a]: {} });
    t.deepEqual(said(await saleDraft(g, a, AFTER, 3)), [], 'the bill late');
    await g.ship(a, AFTER, 1);
    t.deepEqual(said(await saleDraft(g, a, AFTER, 3)), [], 'one more');
    const b = await g.item();
    const s = await receive(g, b);
    await g.ship(b, AFTER, 4);
    await g.billOf(s, BILLED, { [b]: { tax: null } });
    t.deepEqual(said(await saleDraft(g, b, PASSED, 3)), [], 'no VAT');
  });

/** Steps in the order of entry; `said` is on the draft of the last. */
type Do = (g: Goods, a: string) => Promise<unknown>;
const ship =
  (day: number, n: number): Do =>
  (g, a) =>
    g.ship(a, `2026-12-${String(day).padStart(2, '0')}`, n);
async function saidAfter(
  m: typeof METHODS[number],
  opts: {
    rate?: number;
    billed?: Record<string, unknown>;
    before: Do[];
    after?: Do[];
    draft?: (g: Goods, a: string, r: Doc) => Promise<Any>;
  }
) {
  const g = await goods(m, 'household');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: opts.rate ?? 100000 }],
    RECEIVED
  );
  for (const step of opts.before) await step(g, a);
  const lines = { [a]: opts.billed ?? {} } as Any;
  const bill = await g.billOf(await again(g, r), BILLED, lines);
  for (const step of opts.after ?? []) await step(g, a);
  const d = await (opts.draft
    ? opts.draft(g, a, r)
    : saleDraft(g, a, PASSED, 1));
  return { g, a, r, bill, d, mine: said(d).map((x) => x.slice(1)) };
}
/** Brings back `n` of the first goods sold. */
const back =
  (day: string, n: number): Do =>
  async (g, a) => {
    const sold = (await g.fyo.db.getAllRaw('Shipment', {
      fields: ['name'],
      orderBy: 'created',
      order: 'asc',
    })) as Any[];
    await g.post(
      'Shipment',
      {
        party: 'KH',
        date: new Date(`${day}T00:00:00`),
        returnAgainst: sold[0].name,
      },
      [{ item: a, location: g.location, quantity: -n, rate: 150000 }]
    );
  };

test('goods a customer had brought back on a later day', async (t) => {
  // The verifier's: 112,727 a unit for 110,000 at average cost; first in,
  // first out, the sales after it are off.
  for (const m of METHODS) {
    const x = await saidAfter(m, {
      before: [ship(8, 4), back('2026-12-21', 3)],
    });
    t.deepEqual(x.mine, [[true, null, true]], m);
    const { en } = x.d.beforeItsBill[0].words;
    t.ok(/before goods that had already gone out or come back/.test(en), en);
    t.ok(/or the cost of later sales of these goods, can be wrong/.test(en));
    // The steps put it right.
    await (await fresh(x.g, 'PurchaseInvoice', x.bill.name!)).cancel();
    await (await fresh(x.g, 'Shipment', x.d.name)).submit();
    await x.g.billOf(await again(x.g, x.r), BILLED, { [x.a]: {} });
    const right = { '1561': 880000, '632': 220000 };
    t.deepEqual(await books(x.g), right, `${m}: the steps`);
  }
  for (const m of METHODS) {
    const x = await saidAfter(m, {
      before: [ship(8, 4)],
      after: [back('2026-12-21', 3)],
    });
    t.deepEqual(x.mine, [], `${m}: brought back after the bill`);
    const y = await saidAfter(m, {
      before: [ship(8, 4), back('2026-12-09', 3)],
      after: [ship(25, 1)],
    });
    t.deepEqual(y.mine, [], `${m}: brought back before the draft's day`);
  }
});

test('the bill waits earlier in the batch', async (t) => {
  for (const m of METHODS)
    for (const billFirst of [true, false]) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await receive(g, a);
      await g.ship(a, AFTER, 4);
      const b = await draftInvoiceFromStockTransfer(g.fyo, {
        transferType: 'PurchaseReceipt',
        transfer: r.name!,
        date: BILLED,
      });
      const doc = await fresh(g, 'PurchaseInvoice', b.name);
      for (const l of doc.items) await l.set('tax', 'VAT-10-IN');
      await doc.sync();
      const [one, two] = [
        await saleDraft(g, a, PASSED, 3),
        await saleDraft(g, a, '2026-12-12', 2),
      ];
      const sales = [one, two].map((x) => ({
        schemaName: 'Shipment',
        name: x.name,
      }));
      const itsBill = { schemaName: 'PurchaseInvoice', name: b.name };
      const { batch } = await g.write('request_batch_approval', {
        documents: billFirst ? [itsBill, ...sales] : [...sales, itsBill],
      });
      const out = (await handleApprovalsRequest(
        {
          method: 'GET',
          id: batch.id,
          headers: { authorization: `Bearer ${TOKEN}` },
          query: { items: '1', snapshots: '1' },
        } as Any,
        { getFyo: () => g.fyo }
      )) as Any;
      const rows = (out.payload.batch.beforeItsBill ?? []) as Any[];
      // First in, first out, the first of them goes out right.
      const its = m === 'FIFO' ? [two.name] : [one.name, two.name];
      t.deepEqual(
        rows.map((x) => [
          x.bill,
          x.passed,
          x.waits,
          x.documents.map((d: Any) => d.name),
        ]),
        billFirst ? [[b.name, true, true, its]] : [],
        `${m}: ${billFirst ? 'the bill first' : 'the bill last'}`
      );
      for (const x of rows)
        t.ok(/request the batch again/.test(x.words.en), x.words.en);
    }
});

test('a discount, a bill for some of the goods, VAT kept from before: no amount', async (t) => {
  const m = 'MovingAverage';
  // At 5% the bill still adds to the goods: 104,500 a unit.
  const off = { setItemDiscountAmount: false, itemDiscountPercent: 5 };
  for (const billed of [off, { ...off, tax: null }]) {
    const x = await saidAfter(m, { before: [ship(20, 4)], billed });
    t.deepEqual(x.mine, [[true, null, false]], JSON.stringify(billed));
    t.equal(x.d.beforeItsBill[0].why, 'DISCOUNT');
    t.notOk(x.d.beforeItsBill[0].words.en.includes('VAT'), 'none is named');
  }
  const some = await saidAfter(m, {
    before: [ship(20, 7)],
    billed: { quantity: 6 },
  });
  t.deepEqual(some.mine, [[true, null, true]], 'a bill for 6 of 10');
});

test('VAT that an invoiced sale kept from a cancelled bill (issue 330)', async (t) => {
  // Alone, it is back on the goods, and the draft goes out right. With two
  // more sold before the bill was entered again, at 97,500 each, it lacks a
  // part.
  for (const between of [0, 2]) {
    const g = await goods('MovingAverage', 'household');
    const a = await g.item();
    const r = await receive(g, a);
    const first = await g.billOf(r, BILLED, { [a]: {} });
    await invoiced(g, await g.ship(a, AFTER, 2), AFTER);
    await (await fresh(g, 'PurchaseInvoice', first.name!)).cancel();
    if (between) await g.ship(a, '2026-12-21', between);
    const bill = await g.billOf(await again(g, r), BILLED, { [a]: {} });
    const d = await saleDraft(g, a, PASSED, 3);
    const lacks = between ? 7500 : 0;
    t.deepEqual(
      said(d).map((x) => x.slice(0, 3)),
      lacks ? [[bill.name, true, lacks]] : []
    );
    const before = (await books(g))['632'];
    await (await fresh(g, 'Shipment', d.name)).submit();
    t.equal((await books(g))['632'] - before, 330000 - lacks, 'as said');
  }
});

test('what gives no note', async (t) => {
  const none = async (name: string, m: Any, opts: Any) =>
    t.deepEqual((await saidAfter(m, opts)).mine, [], `${m}: ${name}`);
  await none('the first sale was there before the bill', 'FIFO', {
    before: [ship(8, 2), ship(20, 4)],
  });
  await none('the first sale took another receipt', 'FIFO', {
    before: [ship(20, 4)],
    after: [
      (g: Goods, a: string) =>
        g.receive([{ item: a, quantity: 2, rate: 100000 }], '2026-11-30'),
      ship(8, 2),
    ],
  });
  await none('what left was sold on a day before it', 'FIFO', {
    before: [ship(7, 4)],
    after: [ship(8, 1), ship(25, 1)],
  });
  // 32 for 33: the VAT of 3 a unit rounds.
  await none('one đồng', 'MovingAverage', {
    rate: 30,
    before: [ship(20, 4)],
  });
  await none('a closed day', 'MovingAverage', {
    before: [ship(20, 4)],
    draft: async (g: Goods, a: string) => {
      const { name } = await saleDraft(g, a, PASSED, 1);
      await setPeriodLock(g.fyo, {
        lockDate: '2026-12-15',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'a test of the note',
      });
      return await beforeItsBillIn(await fresh(g, 'Shipment', name));
    },
  });
  // They go out at the receipt's price, not at the average.
  const note = async (g: Goods, a: string) => {
    const [b] = (await g.fyo.db.getAllRaw('PurchaseInvoice', {
      fields: ['name'],
    })) as Any[];
    const bill = await fresh(g, 'PurchaseInvoice', b.name);
    await g.noteOf(bill, '2026-12-08', { [a]: 2 });
  };
  const draft = async (g: Goods, a: string, r: Doc) => {
    const d = g.fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC',
      date: new Date(`${PASSED}T00:00:00`),
      returnAgainst: r.name,
    });
    const line = { item: a, location: g.location, quantity: -2 };
    await d.append('items', { ...line, rate: 100000 });
    await d.sync();
    return await beforeItsBillIn(await fresh(g, 'PurchaseReceipt', d.name!));
  };
  const before = [ship(20, 4)];
  await none('back to the supplier, after its debit note', 'MovingAverage', {
    before,
    after: [note],
    draft,
  });
  await none('back to the supplier, its debit note later', 'MovingAverage', {
    before,
    draft,
  });
  await none("another receipt's goods brought back", 'FIFO', {
    before: [
      (g: Goods, a: string) =>
        g.receive([{ item: a, quantity: 4, rate: 100000 }], '2026-11-30'),
      ship(8, 4),
      back('2026-12-21', 3),
    ],
  });
});

test('goods that went out on the same day are not later', async (t) => {
  const g = await goods('MovingAverage', 'household');
  const a = await g.item();
  await receive(g, a);
  await g.ship(a, PASSED, 2);
  t.equal(await wentLater(g.fyo, [a], '2026-12-09'), true);
  t.equal(await wentLater(g.fyo, [a], PASSED), false);
  t.equal(await wentLater(g.fyo, ['Hàng khác'], '2026-12-09'), false);
});

test('a bill that waits: which of the goods that are there count', (t) => {
  const own = 'PurchaseReceipt/1';
  const row = (date: string, quantity: number, x: Any = {}): Any => ({
    item: 'A',
    location: 'L',
    batch: '',
    lot: '',
    date,
    quantity,
    referenceType: 'Shipment',
    lots: [{ source: x.source ?? own, quantity: Math.abs(quantity), ...x.lot }],
  });
  const bill = { billDate: BILLED, source: own };
  const stands = (d: Any, before: Any[], since: Any[], average = false) =>
    standsBeforeCounted([d], bill, before, since, average);
  const other = { source: 'PurchaseReceipt/2' };
  const [draft, sold] = [row(PASSED, -1), row(AFTER, -4)];
  const first = row('2026-12-08', -1);
  t.equal(stands(draft, [sold], [], true), true, 'average cost');
  t.equal(stands(draft, [row(AFTER, -4, other)], [], true), false);
  t.equal(stands(draft, [sold], []), false, 'the first of them goes out right');
  t.equal(stands(draft, [sold], [first]), true, 'a second one of the batch');
  t.equal(stands(draft, [sold], [row('2026-12-12', -1)]), false, 'a later one');
  t.equal(stands(draft, [sold], [row('2026-12-08', -1, other)]), false);
  t.equal(stands(row(PASSED, -1, other), [sold], [first]), false);
  t.equal(stands(draft, [sold, row(AFTER, 3)], []), true, 'some came back');
  const noted = row(PASSED, -1, { lot: { noted: 1 } });
  for (const average of [true, false])
    t.equal(stands(noted, [sold], [first], average), false, 'a debit note');
  const sentBack = { ...draft, lot: own };
  t.equal(stands(sentBack, [sold], [first], true), false, 'its own price');
  t.equal(stands(sentBack, [sold], [first]), true, 'first in, first out');
  t.end();
});

test('the bill waits, and nothing stands after the draft', async (t) => {
  for (const m of METHODS)
    for (const [sold, on, billed, want] of [
      ['2026-12-08', PASSED, BILLED, []],
      // Before the bill's own day: issue 326's words only.
      [AFTER, PASSED, '2026-12-14', [[true, false]]],
    ] as [string, string, string, boolean[][]][]) {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await receive(g, a);
      await g.ship(a, sold, 2);
      const b = await draftInvoiceFromStockTransfer(g.fyo, {
        transferType: 'PurchaseReceipt',
        transfer: r.name!,
        date: billed,
      });
      const doc = await fresh(g, 'PurchaseInvoice', b.name);
      for (const l of doc.items) await l.set('tax', 'VAT-10-IN');
      await doc.sync();
      const documents = [{ schemaName: 'PurchaseInvoice', name: b.name }];
      for (const date of [on, '2026-12-12'])
        documents.push({
          schemaName: 'Shipment',
          name: (await saleDraft(g, a, date, 1)).name,
        });
      const { batch } = await g.write('request_batch_approval', { documents });
      const out = (await handleApprovalsRequest(
        {
          method: 'GET',
          id: batch.id,
          headers: { authorization: `Bearer ${TOKEN}` },
          query: { items: '1', snapshots: '1' },
        } as Any,
        { getFyo: () => g.fyo }
      )) as Any;
      t.deepEqual(
        ((out.payload.batch.beforeItsBill ?? []) as Any[]).map((x) => [
          x.waits,
          x.passed ?? false,
        ]),
        want,
        `${m}: sold ${sold}, billed ${billed}`
      );
    }
});

test('a company that deducts its VAT: a discount on goods', async (t) => {
  const g = await goods('MovingAverage', 3);
  const a = await g.item();
  const r = await receive(g, a);
  await g.ship(a, AFTER, 4);
  const bill = await g.billOf(r, BILLED, {
    [a]: { setItemDiscountAmount: false, itemDiscountPercent: 10 },
  });
  t.notEqual(bill.vatPostedTo, 'Cost', 'its VAT is deducted');
  const d = await saleDraft(g, a, PASSED, 3);
  t.deepEqual(said(d), [[bill.name, true, null, false]]);
});

test('a debit note is no bill, and goods moved get no steps', async (t) => {
  const x = await saidAfter('MovingAverage', {
    before: [ship(20, 9)],
    after: [
      async (g, a) => {
        const [b] = (await g.fyo.db.getAllRaw('PurchaseInvoice', {
          fields: ['name'],
        })) as Any[];
        const bill = await fresh(g, 'PurchaseInvoice', b.name);
        await g.noteOf(bill, '2026-12-08', { [a]: 2 });
      },
    ],
  });
  t.deepEqual(
    said(x.d).map((y) => y[0]),
    [x.bill.name],
    'the bill only'
  );
  const y = await saidAfter('MovingAverage', {
    before: [ship(20, 4)],
    draft: async (g, a) => {
      const d = g.fyo.doc.getNewDoc('StockMovement', {
        movementType: 'MaterialTransfer',
        date: new Date(`${PASSED}T00:00:00`),
      });
      await d.append('items', {
        item: a,
        fromLocation: g.location,
        toLocation: 'Kho 2',
        quantity: 3,
        rate: 100000,
      });
      await d.sync();
      return await beforeItsBillIn(await fresh(g, 'StockMovement', d.name!));
    },
  });
  t.deepEqual(y.mine, [[true, null, false]], 'to another place');
});

test("a bill of a year that is over: the owner's return first", async (t) => {
  const g = await goods('MovingAverage', 'household');
  const a = await g.item();
  const r = await receive(g, a, '2025-12-01');
  await g.ship(a, '2025-12-20', 4);
  await g.billOf(r, '2025-12-05', { [a]: {} });
  const d = await saleDraft(g, a, '2025-12-10', 3);
  const { en } = d.beforeItsBill[0].words;
  const filed =
    /If a return for 2025 is filed already, ask your accountant first\.$/;
  t.ok(filed.test(en), en);
});

test('close', closeAll);
