/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 464, a verifier's finding: an invoice with one item in two batches,
 * returned at the till. Each row of the shipment got the item's whole
 * quantity: one piece of L1 back put one of L2 into stock too, and all back
 * was more than had been sent, so the session couldn't close. Now the goods go
 * back into the batch that the invoice's line names, and where another was
 * sent, a part is refused. A made-up shop.
 */
import { companyTodayDate } from 'models/companyTimeZone';
import test from 'tape';
import { tillReturnSourceView } from '../till/tillViews';
import { accountName } from './vnFixture';
import { CUSTOMER, shop } from './tillPrices325';
import type { Any } from './tillPrices325';

const c = shop(__filename);
const { fyo } = c;
const DRUG = 'Thuốc';
const PHONE = 'Máy';
let seq = 0;
type Line = [string, number, number?];

const rows = async (schema: string, fields: string[], filters: Any) =>
  (await fyo.db.getAllRaw(schema, {
    fields,
    filters,
    orderBy: 'idx',
    order: 'asc',
  })) as Any[];
/** What the stock ledger has of an item, by batch or serial number. */
const stock = async (item: string, by = 'batch') => {
  const out: Record<string, number> = {};
  const all = (await fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['quantity', by],
    filters: { item },
  })) as Any[];
  for (const r of all) {
    const k = String(r[by]);
    out[k] = (out[k] ?? 0) + Number(r.quantity);
  }
  return out;
};
const more = (now: Any, then: Any) =>
  Object.fromEntries(
    Object.keys(now)
      .filter((k) => now[k] !== (then[k] ?? 0))
      .map((k) => [k, now[k] - (then[k] ?? 0)])
  );
/** An invoice from the desk; its goods leave as `sent`, else as it says. */
async function sale(lines: Line[], sent: Line[] = lines, item = DRUG) {
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: CUSTOMER,
    account: accountName('131'),
    date: companyTodayDate(fyo),
  }) as Any;
  for (const [batch, quantity, off] of lines) {
    await inv.append('items', {});
    const row = inv.items.at(-1);
    await row.set('item', item);
    if (batch && item === DRUG) await row.set('batch', batch);
    await row.set('quantity', quantity);
    if (off) await row.set('itemDiscountPercent', off);
  }
  await inv.sync();
  await c.approved('SalesInvoice', inv.name);
  const ship = fyo.doc.getNewDoc('Shipment', {
    party: CUSTOMER,
    date: companyTodayDate(fyo),
    backReference: inv.name,
  }) as Any;
  for (const [mark, quantity] of sent)
    await ship.append('items', {
      item,
      location: 'Kho Giá',
      quantity,
      rate: fyo.pesa(60000),
      [item === DRUG ? 'batch' : 'serialNumber']: mark,
    });
  await ship.sync();
  await c.approved('Shipment', ship.name);
  return inv.name as string;
}
const back = (
  session: string,
  returnAgainst: string,
  lines: [number, number][],
  item = DRUG,
  check = false
) =>
  c.till([session, check ? 'return-preview' : 'returns'], {
    ...(check ? {} : { idempotencyKey: `till-lots-464-${++seq}-abcdefgh` }),
    draftedBy: 'Mai',
    returnAgainst,
    lines: lines.map(([line, quantity]) => ({ item, line, quantity })),
    refundMethod: 'Cash',
  });
const goods = async (r: Any, by = 'batch') =>
  r.status === 200
    ? (
        await rows('ShipmentItem', ['quantity', by], {
          parent: r.payload.sale.shipment,
        })
      ).map((x) => [x[by], Number(x.quantity)])
    : [r.status, r.payload.code, r.payload.error];
const posts = async (session: string) => {
  const batch = await c.close(session);
  await c.decide(batch);
  const done = await c.post(batch);
  if (!done?.complete) throw new Error(JSON.stringify(done));
};
const both: Line[] = [
  ['L1', 4],
  ['L2', 5],
];

test('a shop with goods in batches and with serial numbers', async (t) => {
  await c.setup();
  await fyo.singles.InventorySettings!.setAndSync({
    enableBatches: true,
    enableSerialNumber: true,
  } as Any);
  for (const [name, has] of [
    [DRUG, 'hasBatch'],
    [PHONE, 'hasSerialNumber'],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(100000),
        for: 'Both',
        trackItem: true,
        [has]: true,
        incomeAccount: accountName('5111'),
      })
      .sync();
  for (const name of ['L1', 'L2', 'L3'])
    await fyo.doc.getNewDoc('Batch', { name, item: DRUG } as Any).sync();
  const come = fyo.doc.getNewDoc('StockMovement', {
    movementType: 'MaterialReceipt',
    date: companyTodayDate(fyo),
  }) as Any;
  for (const row of [
    { item: DRUG, batch: 'L1', quantity: 500 },
    { item: DRUG, batch: 'L2', quantity: 500 },
    { item: DRUG, batch: 'L3', quantity: 500 },
    { item: PHONE, serialNumber: 'A1\nA2\nA3', quantity: 3 },
  ])
    await come.append('items', {
      ...row,
      toLocation: 'Kho Giá',
      rate: fyo.pesa(60000),
    });
  await come.sync();
  await c.approved('StockMovement', come.name);
  t.deepEqual(await stock(DRUG), { L1: 500, L2: 500, L3: 500 });
  t.end();
});

test('each batch gets back its own goods, and the session closes', async (t) => {
  for (const [what, lines, returned, want] of [
    ['one of the first', both, [[1, 1]], [['L1', -1]]],
    ['one of the second', both, [[2, 1]], [['L2', -1]]],
    [
      'one of each',
      both,
      [
        [1, 1],
        [2, 1],
      ],
      [
        ['L1', -1],
        ['L2', -1],
      ],
    ],
    [
      'all',
      both,
      [
        [1, 4],
        [2, 5],
      ],
      [
        ['L1', -4],
        ['L2', -5],
      ],
    ],
    [
      'one batch on two lines',
      [
        ['L1', 4],
        ['L1', 5, 10],
      ],
      [[2, 1]],
      [['L1', -1]],
    ],
    [
      'the same, more than the first row sent',
      [
        ['L1', 1],
        ['L1', 5, 10],
      ],
      [[2, 3]],
      [
        ['L1', -1],
        ['L1', -2],
      ],
    ],
  ] as [string, Line[], [number, number][], Any][]) {
    const name = await sale(lines);
    const before = await stock(DRUG);
    const session = await c.open();
    t.deepEqual(await goods(await back(session, name, returned)), want, what);
    await posts(session);
    const sum: Record<string, number> = {};
    for (const [b, q] of want) sum[b] = (sum[b] ?? 0) - q;
    t.deepEqual(more(await stock(DRUG), before), sum, 'and so in stock');
  }
  t.end();
});

test('in parts: in one session, and after it is posted', async (t) => {
  const before = await stock(DRUG);
  const name = await sale(both);
  const first = await c.open();
  const got: Any[] = [];
  for (const lines of [[[1, 1]], [[2, 2]], [[1, 2]]] as [number, number][][])
    got.push(await goods(await back(first, name, lines)));
  await posts(first);
  const second = await c.open();
  got.push(await goods(await back(second, name, [[2, 1]])));
  got.push(
    await goods(
      await back(second, name, [
        [1, 1],
        [2, 2],
      ])
    )
  );
  const none = await back(second, name, [[1, 1]]);
  await posts(second);
  t.deepEqual(got, [
    [['L1', -1]],
    [['L2', -2]],
    [['L1', -2]],
    [['L2', -1]],
    [
      ['L1', -1],
      ['L2', -2],
    ],
  ]);
  t.equal(none.payload.code, 'RETURN_EXCEEDS_SOLD', 'then nothing is left');
  t.deepEqual(await stock(DRUG), before, 'all of it is in stock again');
  t.end();
});

test('two returns in one session: the second takes what the first left', async (t) => {
  const name = await sale([
    ['L1', 1],
    ['L1', 5, 10],
  ]);
  const session = await c.open();
  t.deepEqual(await goods(await back(session, name, [[1, 1]])), [['L1', -1]]);
  t.deepEqual(await goods(await back(session, name, [[2, 5]])), [['L1', -5]]);
  await posts(session);
  t.end();
});

test('another batch was sent than the invoice names: not guessed', async (t) => {
  const session = await c.open();
  const drafts = async () =>
    (
      await fyo.db.getAllRaw('Shipment', {
        fields: ['name'],
        filters: { submitted: false },
      })
    ).length;
  const name = await sale([['L1', 9]], both);
  for (const check of [true, false]) {
    const r = await back(session, name, [[1, 1]], DRUG, check);
    t.deepEqual(
      [r.status, r.payload.code, r.payload.details?.item],
      [409, 'RETURN_BATCH_UNKNOWN', DRUG],
      check ? 'when it is checked' : 'and when it is sent'
    );
  }
  t.equal(await drafts(), 0, 'nothing is recorded');
  t.deepEqual(
    await goods(await back(session, name, [[1, 9]])),
    [
      ['L1', -4],
      ['L2', -5],
    ],
    'all of it can come back'
  );
  const one = await sale([['L1', 4]], [['L2', 4]]);
  t.deepEqual(
    await goods(await back(session, one, [[1, 1]])),
    [['L2', -1]],
    'one batch was sent: that one'
  );
  const half = await sale(both, [
    ['L1', 4],
    ['L3', 5],
  ]);
  t.deepEqual(
    [
      await goods(await back(session, half, [[2, 1]])),
      await goods(await back(session, half, [[1, 1]])),
    ],
    [[['L3', -1]], [['L1', -1]]],
    'only the second line has another batch'
  );
  await posts(session);
  t.end();
});

test('a batch that was never sent puts nothing into stock', async (t) => {
  const name = await sale(both, [['L1', 4]]);
  const before = await stock(DRUG);
  const session = await c.open();
  const r = await back(session, name, [[2, 5]]);
  t.deepEqual([r.status, r.payload.sale?.shipment ?? null], [200, null]);
  t.deepEqual(await goods(await back(session, name, [[1, 1]])), [['L1', -1]]);
  await posts(session);
  t.deepEqual(more(await stock(DRUG), before), { L1: 1 });
  t.end();
});

test('serial numbers: all that are left come back, or none here', async (t) => {
  const before = await stock(PHONE, 'serialNumber');
  const name = await sale(
    [
      ['', 2],
      ['', 1, 10],
    ],
    [
      ['A1\nA2', 2],
      ['A3', 1],
    ],
    PHONE
  );
  const session = await c.open();
  for (const part of [
    [1, 1],
    [1, 2],
    [2, 1],
  ] as [number, number][]) {
    const r = await back(session, name, [part], PHONE);
    t.equal(r.payload.code, 'RETURN_BATCH_UNKNOWN', `not ${part.join(': ')}`);
  }
  t.deepEqual(
    await goods(
      await back(
        session,
        name,
        [
          [1, 2],
          [2, 1],
        ],
        PHONE
      ),
      'serialNumber'
    ),
    [
      ['A1\nA2', -2],
      ['A3', -1],
    ]
  );
  await posts(session);
  t.deepEqual(await stock(PHONE, 'serialNumber'), before);

  // One of them came back at the desk before: not once more.
  const again = await sale([['', 3]], [['A1\nA2\nA3', 3]], PHONE);
  const [out] = (await fyo.db.getAllRaw('Shipment', {
    fields: ['name'],
    filters: { backReference: again },
  })) as Any[];
  const note = await c.write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: again,
    returnReason: 'Trả hàng',
    date: c.today,
    lines: [{ item: PHONE, quantity: 1 }],
  });
  await c.approved('SalesInvoice', note.name);
  const desk = fyo.doc.getNewDoc('Shipment', {
    party: CUSTOMER,
    date: companyTodayDate(fyo),
    returnAgainst: out.name,
    backReference: note.name,
  }) as Any;
  await desk.append('items', {
    item: PHONE,
    location: 'Kho Giá',
    quantity: -1,
    rate: fyo.pesa(60000),
    serialNumber: 'A2',
  });
  await desk.sync();
  await c.approved('Shipment', desk.name);
  const last = await c.open();
  t.deepEqual(
    await goods(await back(last, again, [[1, 2]], PHONE), 'serialNumber'),
    [['A1\nA3', -2]],
    'only the two that are left'
  );
  await posts(last);
  t.deepEqual(await stock(PHONE, 'serialNumber'), before);
  t.end();
});

test('the batch that the form names is the one that gets the goods, or none', async (t) => {
  for (const [what, lines, sent, want] of [
    ['as named', both, both, ['L1', 'L2']],
    [
      'another for one',
      both,
      [
        ['L1', 4],
        ['L3', 5],
      ],
      ['L1', 'L3'],
    ],
    [
      'a part from another',
      both,
      [
        ['L1', 4],
        ['L2', 2],
        ['L3', 3],
      ],
      ['L1', null],
    ],
    ['the second never sent', both, [['L1', 4]], ['L1', 'L2']],
  ] as [string, Line[], Line[], (string | null)[]][]) {
    const name = await sale(lines, sent);
    const session = await c.open();
    const { source } = await tillReturnSourceView(fyo, {
      session,
      invoice: name,
    });
    t.deepEqual(
      source.lines.map((l: Any) => l.batch ?? null),
      want,
      what
    );
    for (const [i, batch] of want.entries()) {
      const r = await back(session, name, [[i + 1, 1]]);
      const got = r.payload.sale?.shipment ? await goods(r) : null;
      if (batch && got) t.deepEqual(got, [[batch, -1]], `line ${i + 1}`);
      if (!batch) t.equal(r.payload.code, 'RETURN_BATCH_UNKNOWN', 'not a part');
    }
    await posts(session);
  }
  t.end();
});

test('cleanup', async (t) => {
  await c.cleanup();
  t.end();
});
