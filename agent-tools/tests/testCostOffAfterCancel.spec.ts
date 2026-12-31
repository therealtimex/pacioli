/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A document that took goods out is cancelled after later sales: the request,
 * the approver's page and the cancel's own answer say by how much each of
 * them is off, and in which direction. Where that can't be known they say so.
 * Amounts worked out by hand. Synthetic (shared rule 9).
 */
import { setupToday } from 'models/companyTimeZone';
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { decideApproval, getApproval } from '../approvals';
import { withKeepsCost } from '../keepsCost';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';
import { closeAll, TOKEN } from './vatCompany287';
import { goods } from './vatGoods287';

type Any = any;
const YES = {
  ...{ decision: 'approve', approverId: 'h', approverKind: 'human' },
  reason: 'ok',
} as Any;

/** A shop whose documents post without a request, but for `cancel`. */
async function shop(
  method: 'FIFO' | 'MovingAverage',
  kind: 'tt133' | 'household' = 'tt133'
) {
  let isOpen = true;
  const gate = {
    ...approvalsPostingGate,
    check: (request: Any, fyo: Any) =>
      isOpen
        ? Promise.resolve({ allow: true, ref: 'setup' })
        : approvalsPostingGate.check(request, fyo),
  };
  const g = (await goods(method, kind, gate as Any)) as Any;
  const item = (await g.item()) as string;
  const receive = (quantity: number, rate: number, date: string) =>
    g.receive([{ item, quantity, rate }], date) as Promise<Doc>;
  const movement = (movementType: string, date: string, rows: Any[]) =>
    g.post(
      'StockMovement',
      { movementType, date: new Date(`${date}T00:00:00`) },
      rows
    ) as Promise<Doc>;
  /** Cancels `doc`; what all three say, which has to be the same. */
  const cancel = async (t: test.Test, doc: Doc) => {
    isOpen = false;
    const of = { schemaName: doc.schemaName, name: doc.name! };
    const { approval } = await g.write('request_approval', {
      ...{ ...of, action: 'cancel' },
    });
    const record = (await getApproval(g.fyo, approval.id)) as Any;
    const page = await withKeepsCost(g.fyo, record);
    await decideApproval(g.fyo, approval.id, YES, TOKEN);
    const done = await g.write('cancel_document', of);
    isOpen = true;
    const data = (a: Any) => [a.keepsCost, a.keepsCostOff];
    t.deepEqual(data(page), data(approval), 'the page as the request');
    t.deepEqual(data(done), data(approval), 'the cancel as the request');
    const used1 = (await getApproval(g.fyo, approval.id)) as Any;
    const after = await withKeepsCost(g.fyo, used1);
    t.deepEqual(data(after), data(approval), 'and the page after it');
    t.equal(
      Boolean(after.keepsCostAt),
      Boolean(approval.keepsCost),
      'with when that was'
    );
    t.notOk('keepsCostAt' in page, 'which nothing says before');
    const { sold, used, earlier } = done.keepsCostOff ?? {};
    return {
      rows: (done.keepsCost ?? []).map((k: Any) => [
        ...[k.name, k.went, Number(k.cost)],
        ...(k.off === undefined
          ? ['?']
          : [Number(k.costWithout), Number(k.off)]),
      ]),
      sums: [sold, used].map((x) => (x === undefined ? null : Number(x))),
      earlier,
      note: String(done.keepsCostNote ?? '').replace(/\s/g, ' '),
    };
  };
  return { ...g, item, item2: g.item, receive, movement, cancel };
}

test('a goods return cancelled after a sale: how much too low, or too high', async (t) => {
  const avg = await shop('MovingAverage');
  await avg.receive(10, 100000, '2026-11-01');
  const dear = await avg.receive(10, 200000, '2026-11-02');
  const back = await avg.sendBack(dear, avg.item, '2026-11-03', 10, 200000);
  const sale = await avg.ship(avg.item, '2026-11-04', 5);
  const low = await avg.cancel(t, back);
  // 5 of 20 worth 3,000,000 in place of 5 of 10 worth 1,000,000.
  t.deepEqual(low.rows, [[sale.name, 'SOLD', 500000, 750000, -250000]]);
  t.deepEqual(low.sums, [-250000, null]);
  t.notOk(low.note.includes('If no goods are left'), 'some came back');
  t.ok(
    low.note.includes(
      'without it: 250,000 đồng too low, and needs nothing done again'
    ),
    low.note
  );
  t.ok(
    low.note.includes(
      "After the cancel, the cost of goods sold is about 250,000 đồng too low for now, and the profit as much too high. The stock left is too high by the same amount. Later sales can move the difference into the cost of goods sold, but they don't correct earlier periods."
    ),
    low.note
  );
  await closeAll();

  const fifo = await shop('FIFO');
  const cheap = await fifo.receive(10, 100000, '2026-11-01');
  await fifo.receive(10, 200000, '2026-11-02');
  const first = await fifo.sendBack(cheap, fifo.item, '2026-11-03', 10, 100000);
  const sold = await fifo.ship(fifo.item, '2026-11-04', 5);
  const high = await fifo.cancel(t, first);
  t.deepEqual(high.rows, [[sold.name, 'SOLD', 1000000, 500000, 500000]]);
  t.deepEqual(high.sums, [500000, null]);
  t.ok(
    high.note.includes(
      'about 500,000 đồng too high for now, and the profit as much too low. The stock left is too low by the same amount.'
    ),
    high.note
  );
  await closeAll();
});

/**
 * 5 of 10 at 100,000 were sold by mistake, then 10 came at 200,000. What
 * follows costs 166,666.67 each: without the mistake, 150,000.
 */
async function mistake(kind?: 'household', year = '2026') {
  const s = await shop('MovingAverage', kind);
  const cheap = await s.receive(10, 100000, `${year}-11-01`);
  const wrong = (await s.ship(s.item, `${year}-11-03`, 5)) as Doc;
  const dear = await s.receive(10, 200000, `${year}-11-04`);
  const ship = (n: number, date: string) =>
    s.ship(s.item, date, n) as Promise<Doc>;
  const comesBack = (sale: Doc, date: string) =>
    s.post(
      'Shipment',
      {
        ...{ party: 'KH', returnAgainst: sale.name },
        date: new Date(`${date}T00:00:00`),
      },
      [{ item: s.item, location: s.location, quantity: -1, rate: 150000 }]
    ) as Promise<Doc>;
  return { ...s, cheap, dear, wrong, ship, comesBack };
}
const HIGH = [500000, 450000, 50000];

test('sales and goods used: never one sum', async (t) => {
  const s = await mistake();
  const used = await s.issue(s.item, '2026-11-05', 3);
  const sale = await s.ship(3, '2026-11-06');
  const { rows, sums, note } = await s.cancel(t, s.wrong);
  t.deepEqual(rows, [
    [used.name, 'USED', ...HIGH],
    [sale.name, 'SOLD', ...HIGH],
  ]);
  t.deepEqual(sums, [50000, 50000]);
  t.ok(
    note.includes(
      'The cost of the goods used is about 50,000 đồng too high for now. Check the remaining stock value against the combined cost'
    ),
    note
  );
  t.notOk(/by the same amount\. Later/.test(note), 'of the stock: no amount');
  await closeAll();
});

test('goods moved or made into others: each its amount, and no sum', async (t) => {
  const s = await mistake();
  const product = (await s.item2()) as string;
  const from = { fromLocation: s.location, rate: 100000 };
  const moved = await s.move(s.item, '2026-11-05', 3);
  const made = await s.movement('Manufacture', '2026-11-06', [
    { ...from, item: s.item, quantity: 3 },
    { item: product, toLocation: s.location, quantity: 1, rate: 500000 },
  ]);
  const sale = await s.ship(3, '2026-11-07');
  const { rows, sums, note } = await s.cancel(t, s.wrong);
  t.deepEqual(rows, [
    [moved.name, 'MOVED', ...HIGH],
    [made.name, 'MADE', ...HIGH],
    [sale.name, 'SOLD', ...HIGH],
  ]);
  t.deepEqual(sums, [null, null], 'sales of what was moved aren’t named');
  for (const words of ['the other place count', 'the goods made from it'])
    t.ok(note.includes(words), note);
  await closeAll();
});

test('no amount where it can’t be known, and then no sum', async (t) => {
  type Case = Awaited<ReturnType<typeof mistake>>;
  const unsure: [string, 'household' | undefined, (s: Case) => Promise<Any>][] =
    [
      [
        'goods of a sale came back',
        undefined,
        async (s) => s.comesBack(await s.ship(3, '2026-11-05'), '2026-11-06'),
      ],
      [
        'goods went back to the supplier',
        undefined,
        (s) => s.sendBack(s.dear, s.item, '2026-11-06', 1, 200000),
      ],
      [
        'a bill put its VAT in the cost',
        'household',
        (s) => s.billOf(s.dear, '2026-11-06', { [s.item]: {} }),
      ],
      [
        'a sale from before it, entered later',
        undefined,
        (s) => s.ship(1, '2026-11-02'),
      ],
      [
        'goods came from another place',
        undefined,
        async (s) => {
          await s.move(s.item, '2026-11-05', 2);
          return s.movement('MaterialTransfer', '2026-11-06', [
            {
              ...{ item: s.item, quantity: 1, rate: 100000 },
              ...{ fromLocation: 'Kho 2', toLocation: s.location },
            },
          ]);
        },
      ],
    ];
  for (const [what, kind, before] of unsure) {
    const s = await mistake(kind);
    await before(s);
    const sale = await s.ship(3, '2026-11-07');
    const { rows, sums, note } = await s.cancel(t, s.wrong);
    const [name, went, , off] = rows[rows.length - 1];
    t.deepEqual([name, went, off], [sale.name, 'SOLD', '?'], what);
    t.deepEqual(sums, [null, null], `${what}: no sum`);
    t.ok(note.includes("by an amount Pacioli can't say"), note);
    await closeAll();
  }

  const last = await mistake();
  const sale = await last.ship(3, '2026-11-05');
  await last.comesBack(sale, '2026-11-06');
  const { sums } = await last.cancel(t, last.wrong);
  t.deepEqual(sums, [null, null], 'came back after the last sale: no sum');
  await closeAll();

  const other = await mistake();
  const [a, b] = [
    await other.ship(3, '2026-11-05'),
    await other.ship(3, '2026-11-06'),
  ];
  const costs = async (value: string) =>
    (await knexOf(other.fyo))('StockLedgerEntry')
      .where({ referenceName: b.name })
      .update({ value });
  await costs('-400000');
  const told = await other.cancel(t, other.wrong);
  t.deepEqual(
    told.rows.map((r: Any[]) => [r[0], r[r.length - 1]]),
    [
      [a.name, 50000],
      [b.name, '?'],
    ],
    'a cost that isn’t what the ledger gives'
  );
  await costs('-500000');
  await closeAll();
});

test('all of a receipt sent back by mistake, and billed since', async (t) => {
  for (const isAfter of [true, false]) {
    const s = await shop('MovingAverage', 'household');
    await s.receive(10, 100000, '2026-11-01');
    const dear = await s.receive(3, 230000, '2026-11-02');
    // With its VAT, a bill after it holds the cancel (testAllBackBill467).
    const bill = () =>
      s.billOf(dear, '2026-11-03', { [s.item]: isAfter ? { tax: null } : {} });
    if (!isAfter) await bill();
    const back = await s.sendBack(dear, s.item, '2026-11-04', 3, 230000);
    if (isAfter) await bill();
    const sale = await s.ship(s.item, '2026-11-05', 1);
    const { rows, sums } = await s.cancel(t, back);
    const what = isAfter ? 'after it' : 'before it';
    t.deepEqual([rows[0][0], rows.length], [sale.name, 1], what);
    t.equal(rows[0][3] === '?', isAfter, `${what}: known or not`);
    t.equal(sums[0] === null, isAfter, `${what}: the sum`);
    await closeAll();
  }
});

test('less than the smallest amount for each unit: about the same', async (t) => {
  const s = await shop('MovingAverage');
  await s.receive(100, 100000, '2026-11-01');
  const wrong = await s.ship(s.item, '2026-11-02', 50);
  await s.receive(100, 100001, '2026-11-03');
  await s.ship(s.item, '2026-11-04', 30);
  const { rows, sums, note } = await s.cancel(t, wrong);
  t.equal(rows.length, 1, 'named');
  t.equal(rows[0][4], 0, 'off by nothing');
  t.deepEqual(sums, [null, null]);
  t.ok(note.includes('would have cost about the same without it'), note);
  await closeAll();
});

test('a sale of a year that is over', async (t) => {
  // Over by the company's day, not the machine's.
  const year = String(Number(setupToday('Vietnam').slice(0, 4)) - 1);
  for (const isKnown of [true, false]) {
    const s = await mistake(undefined, year);
    const sale = await s.ship(3, `${year}-12-20`);
    if (!isKnown) await s.comesBack(sale, `${year}-12-21`);
    await s.ship(3, `${Number(year) + 1}-01-01`);
    const { sums, earlier, note } = await s.cancel(t, s.wrong);
    t.deepEqual(sums, isKnown ? [100000, null] : [null, null]);
    t.deepEqual(
      earlier.map((y: Any) => [y.year, Number(y.sold ?? 0)]),
      [[year, isKnown ? 50000 : 0]]
    );
    t.ok(
      note.includes(
        `${
          isKnown
            ? 'Of the cost of goods sold, about 50,000 đồng is'
            : 'Some of these documents are'
        } in ${year}, which is over`
      ),
      note
    );
    await closeAll();
  }
});
