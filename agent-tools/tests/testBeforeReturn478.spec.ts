/**
 * Issue 478: a sale, use or move dated before goods went back to the supplier
 * with that return in the books can take the price of units that went back.
 * Its approval names the return where that can be, and nowhere else. What is
 * posted and signed stays as it was. Synthetic.
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { approvalRead } from '../approvalRead';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { getApproval } from '../approvals';
import { describeBatch, getBatch } from '../batches';
import { approvalMark } from '../notesShown';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';
import { day as dateOf, goods } from './vatGoods287';

const next = () => new Promise((done) => setTimeout(done, 4));
const on = (day: number) => `2026-11-${String(day).padStart(2, '0')}`;
type How = 'Shipment' | 'MaterialIssue' | 'MaterialTransfer';

async function shop(method: 'FIFO' | 'MovingAverage' = 'FIFO') {
  const g = await goods(method, 'tt133');
  const { fyo, location } = g;
  /** 2 at 80 and 2 at 120, on the 1st. */
  const receive = async (items: string[], dearFirst: string[] = []) => {
    const lot = await g.receive(
      items.flatMap((item) =>
        (dearFirst.includes(item) ? [120000, 80000] : [80000, 120000]).map(
          (rate) => ({ item, quantity: 2, rate })
        )
      ),
      on(1)
    );
    await next();
    return lot;
  };
  const back = async (lot: Doc, day: number, lines: [string, number][]) => {
    const doc = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: dateOf(on(day)), returnAgainst: lot.name },
      lines.map(([item, rate]) => ({ item, location, quantity: -2, rate }))
    );
    await next();
    return doc;
  };
  const draft = async (
    how: How,
    day: number,
    items: string[],
    from = location
  ) => {
    const isSale = how === 'Shipment';
    const doc = fyo.doc.getNewDoc(isSale ? how : 'StockMovement', {
      date: dateOf(on(day)),
      ...(isSale ? { party: 'KH' } : { movementType: how }),
    });
    for (const item of items)
      await doc.append('items', {
        item,
        quantity: 1,
        rate: 150000,
        ...(isSale ? { location: from } : { fromLocation: from }),
        ...(how === 'MaterialTransfer' ? { toLocation: 'Kho 2' } : {}),
        ...(how === 'MaterialIssue' ? { account: g.acc('6422') } : {}),
      });
    await doc.sync();
    return doc;
  };
  const says = async (doc: Doc) =>
    (
      await withReceiptDiscount(fyo, {
        schemaName: doc.schemaName,
        name: doc.name!,
      })
    ).beforeReturn;
  return { g, fyo, receive, back, draft, says };
}

test('issue 478: the return is named where the cost can be wrong', async (t) => {
  const c = await shop();
  for (const how of [
    'Shipment',
    'MaterialIssue',
    'MaterialTransfer',
  ] as const) {
    const item = await c.g.item();
    const lot = await c.receive([item]);
    const gone = await c.back(lot, 10, [[item, 120000]]);
    const late = await c.draft(how, 5, [item]);
    t.deepEqual(
      await c.says(late),
      [{ item, date: on(5), return: gone.name, returnDate: on(10) }],
      `${how}: before the return`
    );
    for (const day of [10, 12])
      t.equal(
        await c.says(await c.draft(how, day, [item])),
        undefined,
        `${how}: on the ${day}th`
      );
    await late.submit();
    const [entry] = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['value'],
      filters: { referenceName: late.name!, location: c.g.location },
    })) as Any[];
    t.equal(Number(entry.value), -120000, 'it posts as before: what went back');
    t.equal(await c.says(late), undefined, `${how}: once posted, nothing`);
    await next();
  }
  const item = await c.g.item();
  const lot = await c.receive([item]);
  const waits = await c.draft('Shipment', 5, [item]);
  t.equal(await c.says(waits), undefined, 'drafted first: no return yet');
  await next();
  const gone = await c.back(lot, 10, [[item, 120000]]);
  t.deepEqual(
    (await c.says(waits))?.map((r) => r.return),
    [gone.name],
    'and read once the return is in the books'
  );
  await closeAll();
  t.end();
});

test('issue 478: silent where the cost is right, or not known', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const lot = await c.receive([item]);
  const cheap = await c.back(lot, 10, [[item, 80000]]);
  const late = await c.draft('Shipment', 5, [item]);
  t.equal(
    await c.says(late),
    undefined,
    'those next in line went back: it takes what is left'
  );
  await cheap.cancel();
  await next();
  const dear = await c.back(lot, 10, [[item, 120000]]);
  t.ok(await c.says(late), 'the others went back: it can take their price');
  t.equal(
    await c.says(await c.draft('Shipment', 5, [item], 'Kho 2')),
    undefined,
    'another place'
  );
  await dear.cancel();
  await next();
  t.equal(await c.says(late), undefined, 'that return was cancelled');

  const sold = await c.g.item();
  const from = await c.receive([sold]);
  const sale = await c.g.ship(sold, on(3), 1);
  await next();
  const customer = withReturnReason(
    (await (sale as Any).getReturnDoc()) as Any
  ) as Any;
  await customer.set('date', dateOf(on(4)));
  await customer.sync();
  await customer.submit();
  await next();
  await c.back(from, 10, [[sold, 120000]]);
  t.equal(
    await c.says(await c.draft('Shipment', 5, [sold])),
    undefined,
    'a customer brought some back'
  );
  await closeAll();

  const average = await shop('MovingAverage');
  const mixed = await average.g.item();
  await average.back(await average.receive([mixed]), 10, [[mixed, 120000]]);
  t.equal(
    await average.says(await average.draft('Shipment', 5, [mixed])),
    undefined,
    'average cost'
  );
  await closeAll();
  t.end();
});

test('issue 478: by item, though the totals are the same', async (t) => {
  const c = await shop();
  const [low, high] = [await c.g.item(), await c.g.item()];
  const lot = await c.receive([low, high], [high]);
  await c.back(lot, 10, [
    [low, 120000],
    [high, 80000],
  ]);
  const late = await c.draft('Shipment', 5, [low, high]);
  t.deepEqual(
    (await c.says(late))?.map((r) => r.item),
    [low, high],
    'one too low, one too high'
  );
  await closeAll();
  t.end();
});

test('issue 478: beside the approval, outside what is signed', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const lot = await c.receive([item]);
  const gone = await c.back(lot, 10, [[item, 120000]]);
  const late = await c.draft('Shipment', 5, [item]);
  const { approval } = await c.g.write('request_approval', {
    schemaName: 'Shipment',
    name: late.name,
  });
  const record = (await getApproval(c.fyo, approval.id))!;
  const after = (await approvalRead(c.fyo, record)) as Any;
  t.equal(after.beforeReturn?.[0].return, gone.name, 'it is named');
  t.equal(after.contentHash, record.contentHash, 'the content is as signed');
  t.equal(after.effectiveStatus, 'pending', 'and it is open');
  t.notOk(
    JSON.stringify([record.snapshot, after.posting]).includes('beforeReturn'),
    'not in the content or the posting'
  );
  t.ok(
    approvalMark(after).fields?.includes('beforeReturn'),
    'an approval is given on it'
  );
  await closeAll();
  t.end();
});

test('issue 478: in a batch, after a return that waits in it', async (t) => {
  const c = await shop();
  const [early, item] = [await c.g.item(), await c.g.item()];
  const waits = async (name: string) => {
    const lot = await c.receive([name]);
    const doc = c.fyo.doc.getNewDoc('PurchaseReceipt', {
      party: 'NCC',
      date: dateOf(on(10)),
      returnAgainst: lot.name,
    });
    await doc.append('items', {
      item: name,
      location: c.g.location,
      quantity: -2,
      rate: 120000,
    });
    await doc.sync();
    return doc;
  };
  const gone = [await waits(early), await waits(item)];
  const sales = [
    await c.draft('Shipment', 5, [early]),
    await c.draft('Shipment', 5, [item]),
  ];
  const { batch } = await c.g.write('request_batch_approval', {
    documents: [sales[0], gone[0], gone[1], sales[1]].map(
      ({ schemaName, name }) => ({ schemaName, name })
    ),
  });
  const view = (await describeBatch(c.fyo, (await getBatch(c.fyo, batch.id))!, {
    items: true,
    checkCurrent: true,
    costsNothing: true,
  })) as Any;
  t.deepEqual(
    view.items.map((i: Any) => [
      i.name,
      i.beforeReturn?.map((r: Any) => r.return),
    ]),
    [
      [sales[0].name, undefined],
      [gone[0].name, undefined],
      [gone[1].name, undefined],
      [sales[1].name, [gone[1].name]],
    ],
    'only the sale that comes after its return'
  );
  await closeAll();
  t.end();
});
