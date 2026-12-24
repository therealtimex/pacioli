/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 337, first in, first out: one receipt with the same goods on several
 * lines, whose goods were sold, used, brought back or sent back to the supplier
 * before the bill came. Checked unit by unit. Synthetic (shared rule 9).
 * HISTORIES=from-to runs other random histories.
 */
import { placesByLine } from '../../models/inventory/noteLines';
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { Any, closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

const FIFO = METHODS.find((m) => m === 'FIFO')!;
interface Line {
  quantity: number;
  rate: number;
  vat?: 8 | 10;
  location?: string;
}
const ACCOUNTS = ['632', '6422', '1561', '3389'];
const sum = (list: number[]) => list.reduce((a, n) => a + n, 0);

const start = async (lines: Line[]) => {
  const g = (await goods(FIFO, 'household')) as Any;
  const a = (await g.item()) as string;
  let n = 0;
  const next = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const r = (await g.receive(
    lines.map(({ quantity, rate, location }) => ({
      item: a,
      quantity,
      rate,
      ...(location ? { location } : {}),
    })),
    next()
  )) as Doc;
  const bill = (billed: Line[] = lines) =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(next()),
        account: g.acc('331'),
        backReference: r.name,
      },
      billed.map((l) => ({
        item: a,
        account: g.acc('3389'),
        rate: l.rate,
        quantity: l.quantity,
        ...(l.vat ? { tax: `VAT-${l.vat}-IN` } : {}),
      }))
    ) as Promise<Doc>;
  const now = async () => {
    const b = await g.balances(...ACCOUNTS);
    return ACCOUNTS.map((k) => Math.round((b[k] ?? 0) as number));
  };
  const back = (sale: Doc, quantity: number) =>
    g.post(
      'Shipment',
      { party: 'KH', date: day(next()), returnAgainst: sale.name },
      [{ item: a, location: g.location, quantity: -quantity, rate: 150000 }]
    );
  /** A debit note for these units of each line. */
  const credit = async (of: Doc, units: number[]) => {
    const note = (await (of as Invoice).getReturnDoc()) as Any;
    await note.set('date', day(next()));
    await note.set('returnReason', 'Trả lại hàng');
    for (let i = units.length - 1; i >= 0; i--)
      if (units[i]) await note.items[i].set('quantity', -units[i]);
      else await note.remove('items', i);
    await note.sync();
    await note.submit();
  };
  const named = async () =>
    (await wrongAmounts(g.fyo)).map((w) => w.cant ?? 'amounts');
  const ship = (units: number, at = g.location) =>
    g.ship(a, next(), units, at) as Promise<Doc>;
  const use = (units: number) => g.issue(a, next(), units);
  const send = (units: number) => g.sendBack(r, a, next(), units);
  const move = (units: number) => g.move(a, next(), units);
  return { g, a, bill, now, back, credit, named, ship, use, send, move };
};

const PAID: Line = { quantity: 5, rate: 100000, vat: 10 };
const PLAIN: Line = { quantity: 5, rate: 100000 };
test('goods sent back before the bill take their own line’s VAT', async (t) => {
  // The receipt's lines, then what is right for 632 and 3389 with 0 and 3 sold.
  for (const [name, lines, none, three] of [
    [
      'free goods',
      [
        { ...PAID, quantity: 10 },
        { quantity: 2, rate: 0 },
      ],
      [0, 220000],
      [330000, 220000],
    ],
    ['without VAT', [PAID, PLAIN], [0, 220000], [330000, 220000]],
    ['10% and 8%', [PAID, { ...PAID, vat: 8 }], [0, 220000], [330000, 220000]],
    [
      'two prices',
      [PAID, { ...PAID, rate: 120000 }],
      [0, 220000],
      [330000, 220000],
    ],
  ] as [string, Line[], number[], number[]][])
    for (const [sold, [cost, open]] of [
      [0, none],
      [3, three],
    ] as [number, number[]][])
      for (const early of [true, false]) {
        const x = await start(lines);
        if (sold) await x.ship(sold);
        const its = early ? await x.bill() : null;
        await x.send(2);
        const bill = its ?? (await x.bill());
        const label = `${name}, ${sold} sold, bill ${
          early ? 'before' : 'after'
        }`;
        const got = await x.now();
        t.comment(`${label}: ${got.join('/')}`);
        t.equal(got[0], cost, `${label}: 632`);
        // Goods without a bill go back at the price of their line (issue 358).
        t.equal(got[3], early ? 220000 : open, `${label}: 3389`);
        // Issue 358: told by its price when the bill comes later, so it is right.
        const isTold = !early && ['free goods', 'two prices'].includes(name);
        t.deepEqual(
          await x.named(),
          isTold ? [] : ['lines'],
          `${label}: Month end ${isTold ? 'has nothing' : 'says so'}`
        );
        await x.credit(bill, [2, 0]);
        const [after, , , left] = await x.now();
        t.comment(`${label}: note ${(await x.now()).join('/')}`);
        t.equal(after, cost, `${label}: the note leaves 632`);
        if (early || lines.every((l) => l.rate === 100000))
          t.equal(left, 0, `${label}: nothing on 3389 after the note`);
      }
});

test('sent back over the end of a line', async (t) => {
  // 4 of the 5 with VAT sold; the last of them goes back with one without.
  const x = await start([PAID, PLAIN]);
  await x.ship(4);
  await x.send(2);
  await x.use(1);
  await x.bill();
  t.deepEqual(await x.now(), [440000, 100000, 300000, 210000]);
  t.deepEqual(await x.named(), ['lines']);
});

test('a sold unit brought back after others were used is its own line’s', async (t) => {
  const x = await start([
    { ...PAID, quantity: 2 },
    { ...PLAIN, quantity: 5 },
  ]);
  const sale = await x.ship(2);
  await x.use(3);
  await x.back(sale, 1);
  await x.bill();
  t.deepEqual(await x.now(), [110000, 300000, 310000, 0]);
  t.deepEqual(await x.named(), []);
  await x.ship(3);
  t.deepEqual(await x.now(), [420000, 300000, 0, 0], 'all sold');
});

test('a sale over two lines: its last unit comes back first', async (t) => {
  const x = await start([
    { ...PAID, quantity: 3, vat: 8 },
    { ...PAID, quantity: 5 },
  ]);
  const sale = await x.ship(4);
  await x.ship(4);
  await x.back(sale, 1);
  await x.use(1);
  await x.bill();
  t.deepEqual(await x.now(), [764000, 110000, 0, 0]);
  t.deepEqual(await x.named(), [], 'Month end has the same unit');
});

test('a whole sale over two lines comes back in its order', async (t) => {
  const x = await start([
    { ...PAID, quantity: 3 },
    { ...PAID, quantity: 3, vat: undefined },
  ]);
  const sale = await x.ship(5);
  await x.back(sale, 5);
  // The unit that was never sold goes first, then the first with VAT.
  await x.ship(2);
  await x.bill();
  t.deepEqual(await x.now(), [210000, 0, 420000, 0]);
  t.deepEqual(await x.named(), [], 'Month end has the same units');
});

test('two lines in two places, then a second bill: it isn’t refused', async (t) => {
  const place = 'Kho 2';
  const lines: Line[] = [PAID, { ...PLAIN, location: place }];
  const x = await start(lines);
  await x.use(2);
  await x.ship(1);
  await x.ship(2, place);
  await x.bill([PAID, { ...PLAIN, quantity: 3 }]);
  await x.bill([{ ...PLAIN, quantity: 2 }]);
  t.deepEqual(await x.now(), [310000, 220000, 520000, 0]);
  t.deepEqual(await x.named(), ['lines'], 'Month end can’t tell the lines');
});

test('goods sent back, some without a bill yet', async (t) => {
  const x = await start([PAID, PLAIN]);
  // For the last 8: the 5 with VAT are the third to the seventh.
  await x.bill([PAID, { ...PLAIN, quantity: 3 }]);
  await x.send(4);
  t.deepEqual(await x.now(), [0, 0, 630000, 220000], 'two of each kind');
  await x.ship(3);
  t.deepEqual((await x.now())[0], 330000, 'the next have VAT');
});

test('goods sent back before the bill and after it', async (t) => {
  const x = await start([PAID, PLAIN]);
  await x.send(2);
  const bill = await x.bill();
  await x.send(4);
  // 3 with VAT and one without.
  t.deepEqual(await x.now(), [0, 0, 400000, 650000]);
  await x.credit(bill, [5, 1]);
  t.deepEqual(await x.now(), [0, 0, 400000, 0]);
});

test('a debit note at a line’s VAT for more units than it has left', async (t) => {
  // 3 sold and 4 sent back of the 6 at 10%: one of those sold was one at 8%.
  const x = await start([
    { ...PAID, quantity: 6 },
    { ...PAID, quantity: 6, vat: 8 },
  ]);
  await x.ship(3);
  await x.send(2);
  const bill = await x.bill();
  await x.credit(bill, [2, 0]);
  await x.send(2);
  await x.credit(bill, [2, 0]);
  t.deepEqual(await x.now(), [328000, 0, 540000, 0]);
  t.deepEqual(await x.named(), [], 'right, so Month end has nothing');
});

test('units that came back from a sale nobody names aren’t guessed', (t) => {
  const bill = {
    stock: new Map([['A', { units: 4, runs: [{ behind: 0, units: 4 }] }]]),
    gone: new Map(),
  } as unknown as Parameters<typeof placesByLine>[1];
  const events = (by?: string): Parameters<typeof placesByLine>[0] => [
    { kind: 'in', place: 'A', units: 4 },
    { kind: 'out', place: 'A', units: 2, to: 'C', by: 'S1' },
    { kind: 'back', place: 'A', units: 2, from: 'C', by, with: 'R1' },
  ];
  t.equal(placesByLine(events(), bill, [{ units: 2 }, { units: 2 }], 1), null);
  t.equal(
    placesByLine(events('S2'), bill, [{ units: 2 }, { units: 2 }], 1),
    null
  );
  t.ok(
    placesByLine(events('S1'), bill, [{ units: 2 }, { units: 2 }], 1),
    'told: read by line'
  );
  t.end();
});

test('goods moved to another place, then the bill', async (t) => {
  const x = await start([PAID, PLAIN]);
  await x.move(6);
  await x.ship(4, 'Kho 2');
  await x.bill();
  // Left there: the last with VAT and one without.
  t.deepEqual(await x.now(), [440000, 0, 610000, 0]);
  t.deepEqual(await x.named(), []);
  await x.ship(1, 'Kho 2');
  t.deepEqual((await x.now())[0], 550000);
  await x.ship(1, 'Kho 2');
  t.deepEqual((await x.now())[0], 650000);
});

const [from, to] = (process.env.HISTORIES ?? '1-15').split('-').map(Number);
test('random histories before the bill, unit by unit', async (t) => {
  for (let seed = from; seed <= to; seed++) {
    let s = seed * 7919 + 11;
    const random = (n: number) => {
      s = (s * 1103515245 + 12345) % 2147483648;
      return Math.floor((s / 2147483648) * n);
    };
    const lines: Line[] = Array.from({ length: 2 + random(2) }, () => {
      const vat = ([10, 8, undefined] as const)[random(3)];
      return { quantity: 2 + random(4), rate: 100000, ...(vat ? { vat } : {}) };
    });
    lines[random(lines.length)].vat = 10;
    const x = await start(lines);
    const told = lines.map((l) => `${l.quantity}+${l.vat ?? 0}`);
    // Each unit by its cost, the first to leave first.
    const here = lines.flatMap((l) =>
      Array<number>(l.quantity).fill(l.rate * (1 + (l.vat ?? 0) / 100))
    );
    const all = sum(here);
    const used: number[] = [];
    const sent: number[] = [];
    const sales: { doc: Doc; its: number[] }[] = [];
    for (let i = 0; i < 6; i++) {
      const kind = random(6);
      const n = Math.min(here.length, 1 + random(4));
      const open = sales.filter((y) => y.its.length);
      if (kind === 5 && open.length) {
        const y = open[random(open.length)];
        const k = 1 + random(y.its.length);
        await x.back(y.doc, k);
        told.push(`back${k}/${sales.indexOf(y) + 1}`);
        here.push(...y.its.splice(y.its.length - k));
      } else if (n && kind === 4) {
        // A receipt's lot gives what is left in it.
        await x.send(n);
        sent.push(...here.splice(0, n));
        told.push(`send${n}`);
      } else if (n && kind === 3) {
        await x.use(n);
        used.push(...here.splice(0, n));
        told.push(`use${n}`);
      } else if (n) {
        sales.push({ doc: await x.ship(n), its: here.splice(0, n) });
        told.push(`sell${n}`);
      }
    }
    await x.bill();
    told.push('BILL');
    const label = `${seed}: ${told.join(' ')}`;
    const right = [sales.flatMap((y) => y.its), used, here, sent].map((l) =>
      Math.round(sum(l))
    );
    t.deepEqual(await x.now(), right, label);
    if (!sent.length)
      t.deepEqual(await x.named(), [], `${label}: Month end is quiet`);
    // Then on, one document at a time, each unit at what it cost.
    let [cost, , , open] = right;
    for (let i = 0; here.length; i++) {
      const n = Math.min(here.length, 1 + random(3));
      const its = sum(here.splice(0, n));
      // Units of customers' returns are in the lot for the supplier too.
      if (i === 1 && random(2)) {
        await x.send(n);
        open += its;
        told.push(`send${n}`);
      } else {
        await x.ship(n);
        cost += its;
        told.push(`sell${n}`);
      }
      const [sold, , , left] = await x.now();
      t.deepEqual(
        [sold, left],
        [Math.round(cost), Math.round(open)],
        `${seed}: ${told.join(' ')} (${all})`
      );
    }
  }
});

test('close', closeAll);
