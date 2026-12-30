/**
 * Issue 415: a goods receipt has an item at two prices, and its bill has the
 * same lines at other prices. Goods that go back for a debit note leave the
 * stock at what their own line came in at. A receipt whose goods returns an
 * earlier version posted at the average goes on as it did.
 */
import test from 'tape';
import * as noteSwaps from 'models/inventory/noteSwaps';
import * as ownLines from 'models/inventory/ownLines';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { knexOf } from './dbFailures';
import type { Any } from './vatCompany287';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const RECEIPT = 'PurchaseReceipt';
const BILL = 'PurchaseInvoice';
type Prices = number[];
type Kind = 'tt133' | 'household';
const KINDS = ['tt133', 'household'] as const;

const { goesByOwnLines } = ownLines;
/** From here on goods returns post as in v0.4.85, or as now. */
const asBefore = (isBefore: boolean) => {
  (ownLines as Any).goesByOwnLines = isBefore
    ? () => Promise.resolve(false)
    : goesByOwnLines;
};

/** Five units of each line, billed; `n1` a debit note for one of line 1. */
async function books(
  method: typeof METHODS[number],
  kind: Kind,
  came: Prices,
  billed: Prices,
  off = 0,
  { units = 5, currency = 'VND' } = {}
) {
  asBefore(false);
  const g = await goods(method, kind, false, { currency });
  const { fyo } = g;
  const item = await g.item();
  let d = 0;
  const at = () => `2026-11-${String(++d).padStart(2, '0')}`;
  const get = async (type: string, name: string) =>
    (await fyo.doc.getDoc(type, name, { skipDocumentCache: true })) as Any;
  const older = () =>
    g.receive([{ item, quantity: 5, rate: 200000 }], at()).then(() => 1000000);
  const receive = async () =>
    (await g.receive(
      came.map((rate) => ({ item, quantity: units, rate })),
      at()
    )) as Any;
  await fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'Abroad', role: 'Supplier', currency: 'USD' },
      defaultAccount: g.acc('331'),
    })
    .sync();
  const bill = async (
    backReference: string,
    lines: [number, number][],
    isDollar = false
  ) =>
    (
      await g.post(
        BILL,
        {
          ...{ date: day(at()), account: g.acc('331'), backReference },
          ...(isDollar
            ? { party: 'Abroad', currency: 'USD', exchangeRate: 25340 }
            : { party: 'NCC' }),
        },
        lines.map(([quantity, price]) => ({
          ...{ item, quantity, tax: VAT, account: g.acc('3389') },
          rate: fyo.pesa(price),
          ...(off ? { itemDiscountPercent: off } : {}),
        }))
      )
    ).name!;
  const note = async (invoice: string, lines: [number, number][]) => {
    const { name } = (await g.write('create_draft_credit_note', {
      ...{ invoiceType: BILL, invoice, date: at(), returnReason: 'Hàng lỗi' },
      lines: lines.map(([line, quantity]) => ({ item, line, quantity })),
    })) as { name: string };
    await (await get(BILL, name)).submit();
    return name;
  };
  /** The goods return that Pacioli drafts for the note; `back` posts it. */
  const draft = async (creditNote: string) => {
    const { drafts } = await draftStockReturnForInvoiceReturn(fyo, {
      ...{ invoiceType: BILL, creditNote, date: at() },
    });
    return await get(RECEIPT, drafts[0].name);
  };
  const back = async (creditNote: string) => {
    const doc = await draft(creditNote);
    await doc.submit();
    return doc;
  };
  /** One of the line sent back without a note. */
  const byHand = (returnAgainst: string, line: number) =>
    g.post(RECEIPT, { party: 'NCC', date: day(at()), returnAgainst }, [
      { item, quantity: -1, rate: came[line - 1], location: g.location },
    ]);
  const rows = async (name?: string): Promise<Any[]> => {
    const knex = await knexOf(fyo);
    const all: Any[] = await knex('StockLedgerEntry').where({ item });
    return all.filter((r) => !name || r.referenceName === name);
  };
  const inStock = async () =>
    Math.round((await rows()).reduce((a, r) => a + Number(r.value), 0));
  /** Every stock row, with the units it took and at whose price. */
  const allRows = async () =>
    (await rows()).map((r) => [
      ...[r.quantity, r.value, r.referenceName],
      // The id of a bill's row is another one in each company.
      String(r.lots).replace(/"line":"[^"]*"/g, ''),
    ]);
  const cancel = async (type: string, name: string) =>
    (await get(type, name)).cancel();
  const ship = (n: number) => g.ship(item, at(), n);
  /** What stands on goods received, not yet invoiced. */
  const open = async () => (await g.balances('3389'))['3389'];
  return {
    ...{ older, receive, bill, note, back, byHand, rows, allRows, inStock },
    ...{ cancel, ship, open, draft, zero: fyo.pesa(0) },
  };
}
const pricesOf = (doc: Any): string =>
  doc.items.map((l: Any) => `${-l.quantity}@${l.rate.float}`).join(' ');
const refusal = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    return 'none';
  } catch (e) {
    return (e as Error).message;
  }
};
const CAME: Prices = [100000, 120000];
/** One price changed, or both, or one line's is now the other's. */
const BILLED: Prices[] = [
  [110000, 130000],
  [100000, 130000],
  [110000, 120000],
  [120000, 140000],
  [80000, 100000],
];

for (const method of METHODS)
  for (const kind of KINDS)
    test(`415 ${method}, ${kind}: goods leave at their own line's price`, async (t) => {
      for (const billed of BILLED) {
        const b = await books(method, kind, CAME, billed);
        const receipt = (await b.receive()).name;
        const its = await b.bill(receipt, [
          [5, billed[0]],
          [5, billed[1]],
        ]);
        let left = await b.inStock();
        t.equal(left, 1100000, 'the goods came in');
        for (const [line, units] of [
          [1, 1],
          [2, 2],
          [1, 2],
        ]) {
          await b.back(await b.note(its, [[line, units]]));
          left -= units * CAME[line - 1];
          const what = `${units} of line ${line}, billed ${billed.join('/')}`;
          t.equal(await b.inStock(), left, what);
        }
        await closeAll();
      }
      t.end();
    });

for (const method of METHODS)
  for (const kind of KINDS)
    test(`415 ${method}, ${kind}: a receipt begun by an earlier version goes on as it did`, async (t) => {
      const play = async (since: number) => {
        const b = await books(method, kind, CAME, BILLED[0]);
        const receipt = (await b.receive()).name;
        const its = await b.bill(receipt, [
          [5, 110000],
          [5, 130000],
        ]);
        const seen: number[] = [];
        for (const [i, line] of [1, 2, 1].entries()) {
          asBefore(i < since);
          await b.back(await b.note(its, [[line, 1]]));
          seen.push(await b.inStock());
        }
        await closeAll();
        return seen;
      };
      const before = await play(3);
      t.notEqual(before[0], 1000000, 'control: it went at another price');
      t.deepEqual(await play(1), before, 'the first return posted before');
      t.deepEqual(await play(2), before, 'the first two posted before');
      t.deepEqual(await play(0), [1000000, 880000, 780000], 'none did');
      t.end();
    });

/**
 * What stays as it was. Steps: `n1` a debit note for one of line 1, `d` its
 * goods return, `z` it is cancelled, `h2` one of line 2 back by hand, `Q` a
 * second bill for one unit, `m` a debit note for that bill. What is before `|`
 * an earlier version posted.
 */
const AS_BEFORE: {
  what: string;
  came?: Prices;
  billed?: Prices;
  off?: number;
  bill?: 'dollars' | 'by line' | 'other units';
  steps?: string;
}[] = [
  { what: 'the prices of the receipt', billed: CAME },
  { what: 'the dearer line in the other place', billed: [130000, 110000] },
  { what: 'a discount', off: 10 },
  { what: 'a bill in dollars', billed: [4.34, 5.13], bill: 'dollars' },
  { what: 'a bill for each line', bill: 'by line' },
  { what: 'other units on the bill', bill: 'other units' },
  { what: 'both lines at one price on the bill', billed: [110000, 110000] },
  {
    what: 'two of three lines at one price',
    came: [100000, 100000, 120000],
    billed: [110000, 110000, 130000],
    steps: 'n1 d n2 d n3 d',
  },
  { what: 'by hand before the first note', steps: 'h2 n1 d n1 d' },
  { what: 'by hand after a cancelled note', steps: 'n1 z h2 n1 d' },
  { what: 'by hand alone', steps: 'h2 h1' },
  { what: 'a second bill before goods went back', steps: 'n1 Q n2 d n1 d' },
  { what: 'and a debit note for that one', steps: 'n1 Q m d' },
  {
    what: 'the same, the dearer line in the other place',
    billed: [130000, 110000],
    steps: 'n1 n2 Q m d',
  },
  {
    what: 'the same, begun by an earlier version',
    steps: 'n1 d | n1 n2 Q m d',
  },
];

for (const method of METHODS)
  for (const kind of KINDS)
    test(`415 ${method}, ${kind}: all else posts as before`, async (t) => {
      for (const x of AS_BEFORE) {
        const { what, came = CAME, billed = BILLED[0], off, bill, steps } = x;
        const play = async (isBefore: boolean) => {
          const b = await books(method, kind, came, billed, off);
          const receipt = (await b.receive()).name;
          asBefore(isBefore || !!steps?.includes('|'));
          const lines: [number, number][] = [
            [bill === 'other units' ? 4 : 5, billed[0]],
            [bill === 'other units' ? 6 : 5, billed[1]],
          ];
          if (billed[2]) lines.push([5, billed[2]]);
          if (bill === 'by line') await b.bill(receipt, [lines[1]]);
          const its = await b.bill(
            receipt,
            bill === 'by line' ? [lines[0]] : lines,
            bill === 'dollars'
          );
          const notes: string[] = [];
          let last = '';
          for (const s of (steps ?? 'n1 d n1 d').split(' ')) {
            const line = Number(s[1]);
            if (s === '|') asBefore(isBefore);
            if (s[0] === 'n') notes.push(await b.note(its, [[line, 1]]));
            if (s === 'd') await b.back(notes.pop()!);
            if (s === 'z') await b.cancel(BILL, notes.pop()!);
            if (s[0] === 'h') await b.byHand(receipt, line);
            if (s === 'Q') last = await b.bill(receipt, [[1, 125000]]);
            if (s === 'm') notes.push(await b.note(last, [[1, 1]]));
          }
          const all = await b.allRows();
          await closeAll();
          return all;
        };
        t.deepEqual(await play(false), await play(true), what);
      }
      t.end();
    });

for (const kind of KINDS)
  test(`415 FIFO, ${kind}: at its own price, and yet another line's units`, async (t) => {
    // A line's price on the bill is the other line's on the receipt: an earlier
    // version took the wrong units then, and evened it out on other goods.
    const play = async (since: number) => {
      const b = await books('FIFO', kind, CAME, [120000, 140000]);
      const its = await b.bill((await b.receive()).name, [
        [5, 120000],
        [5, 140000],
      ]);
      const seen: number[] = [];
      for (const [i, [line, units]] of [
        [1, 1],
        [1, 2],
        [2, 2],
        [1, 1],
      ].entries()) {
        asBefore(i < since);
        await b.back(await b.note(its, [[line, units]]));
        seen.push(await b.inStock());
      }
      await closeAll();
      return seen;
    };
    const right = [1000000, 800000, 560000, 460000];
    const before = await play(4);
    t.deepEqual(await play(0), right, 'all as now');
    t.deepEqual(before.slice(0, 3), right.slice(0, 3), 'three right before');
    t.equal(await play(3).then((x) => x[3]), right[3], 'and the fourth now');
    t.end();
  });

for (const method of METHODS)
  for (const kind of KINDS)
    test(`415 ${method}, ${kind}: a bill entered after a debit note`, async (t) => {
      for (const line of [1, 2]) {
        const b = await books(method, kind, CAME, BILLED[0]);
        const its = await b.bill((await b.receive()).name, [
          [5, 110000],
          [5, 130000],
        ]);
        const receipt = (await b.rows())[0].referenceName as string;
        await b.back(await b.note(its, [[1, 1]]));
        await b.note(its, [[line, 1]]);
        const again = await b.bill(receipt, [[1, 125000]]);
        const left = await b.inStock();
        const doc = await b.back(await b.note(again, [[1, 1]]));
        t.equal(pricesOf(doc), `1@${CAME[line - 1]}`, `line ${line} was freed`);
        t.equal(await b.inStock(), left - CAME[line - 1], 'and it posts so');
        await closeAll();
      }

      const b = await books(method, kind, CAME, BILLED[0]);
      const its = await b.bill((await b.receive()).name, [
        [5, 110000],
        [5, 130000],
      ]);
      const receipt = (await b.rows())[0].referenceName as string;
      const done = await b.note(its, [[1, 1]]);
      await b.back(done);
      const [first, second] = [
        await b.note(its, [[1, 1]]),
        await b.note(its, [[2, 1]]),
      ];
      const last = await b.note(await b.bill(receipt, [[1, 125000]]), [[1, 1]]);
      const said = await refusal(() => b.back(last));
      t.ok(said.includes(`not for ${last}: ${first} or ${second}.`), said);
      t.notOk(said.includes(done), 'not the one whose goods went back');
      const left = await b.inStock();
      await b.back(first);
      t.equal(await b.inStock(), left - CAME[0], 'the way on, for line 1');
      await b.back(second);
      t.equal(await b.inStock(), left - CAME[0] - CAME[1], 'and for line 2');
      const none = await refusal(() => b.back(last));
      t.ok(none.includes('went back already'), none);
      await closeAll();
      t.end();
    });

for (const method of METHODS)
  test(`415 ${method}: a third bill, after a debit note for the second`, async (t) => {
    const b = await books(method, 'tt133', CAME, BILLED[0]);
    const receipt = (await b.receive()).name;
    const its = await b.bill(receipt, [
      [5, 110000],
      [5, 130000],
    ]);
    await b.back(await b.note(its, [[1, 1]]));
    await b.note(its, [[1, 1]]);
    // For the unit of line 1, at what line 2 has on the first bill.
    await b.note(await b.bill(receipt, [[1, 130000]]), [[1, 1]]);
    const third = await b.bill(receipt, [[1, 125000]]);
    const doc = await b.back(await b.note(third, [[1, 1]]));
    t.equal(pricesOf(doc), '1@100000', 'still the unit of line 1');
    await closeAll();
    t.end();
  });

for (const method of METHODS)
  test(`415 ${method}: a second bill for more units than go back`, async (t) => {
    const b = await books(method, 'tt133', CAME, BILLED[0]);
    const receipt = (await b.receive()).name;
    const its = await b.bill(receipt, [
      [5, 110000],
      [5, 130000],
    ]);
    await b.back(await b.note(its, [[1, 1]]));
    const [first, second] = [
      await b.note(its, [[1, 2]]),
      await b.note(its, [[2, 1]]),
    ];
    // One of its two units stays: one of each line goes back.
    const last = await b.note(await b.bill(receipt, [[2, 125000]]), [[1, 1]]);
    const said = await refusal(() => b.back(last));
    t.ok(
      said.includes(
        'more units at a price than go back at that price, discard it'
      ),
      said
    );
    const draft = await b.draft(first);
    t.equal(pricesOf(draft), '2@100000', 'one too many');
    await draft.delete();
    t.equal(pricesOf(await b.back(second)), '1@120000', 'the other one first');
    t.equal(pricesOf(await b.back(first)), '1@100000', 'and then this one');
    t.equal(await b.inStock(), 1100000 - 320000, 'only what went back');
    await closeAll();
    t.end();
  });

test('415: all lines of one goods return go one way', async (t) => {
  const close: Prices = [100000, 100060];
  const b = await books('FIFO', 'tt133', close, [100030, 100090]);
  await b.older();
  const its = await b.bill((await b.receive()).name, [
    [5, 100030],
    [5, 100090],
  ]);
  // An earlier version's goods return, a sale, and both papers cancelled: the
  // unit is back at the average, a little off its line's price.
  asBefore(true);
  const note = await b.note(its, [[2, 1]]);
  const doc = await b.back(note);
  await b.ship(5);
  await b.cancel(RECEIPT, doc.name);
  await b.cancel(BILL, note);
  asBefore(false);
  const both = await b.back(
    await b.note(its, [
      [1, 1],
      [2, 4],
    ])
  );
  const out = (await b.rows(both.name)).filter((r) => r.quantity < 0);
  t.equal(out.length, 2, 'two lines');
  const own = out.map((r) => /"own"/.test(String(r.lots ?? '')));
  t.deepEqual(own, [false, false], 'neither at its own price');
  await closeAll();
  t.end();
});

for (const method of METHODS)
  test(`415 ${method}: cancelled from the newest on, all is as at first`, async (t) => {
    const b = await books(method, 'tt133', CAME, BILLED[0]);
    const its = await b.bill((await b.receive()).name, [
      [5, 110000],
      [5, 130000],
    ]);
    const done: [string, string][] = [];
    for (const line of [1, 2, 1]) {
      const note = await b.note(its, [[line, 1]]);
      done.push([BILL, note], [RECEIPT, (await b.back(note)).name]);
    }
    const said = await refusal(() => b.cancel(...done[1]));
    if (said !== 'none') t.ok(said.includes('First cancel'), said);
    if (said === 'none') done.splice(1, 1);
    for (const [type, name] of done.reverse())
      t.equal(await refusal(() => b.cancel(type, name)), 'none', name);
    t.equal(await b.inStock(), 1100000, 'the goods are back');
    await closeAll();
    t.end();
  });

test('415: put back', (t) => {
  asBefore(false);
  t.equal(ownLines.goesByOwnLines, goesByOwnLines);
  t.end();
});

for (const method of METHODS)
  test(`415 ${method}: a debit note that moved other goods, by an earlier version`, async (t) => {
    const play = async (isBefore: boolean, hasMoved: boolean) => {
      const b = await books(method, 'tt133', CAME, BILLED[0]);
      const its = await b.bill((await b.receive()).name, [
        [5, BILLED[0][0]],
        [5, BILLED[0][1]],
      ]);
      asBefore(isBefore);
      await b.back(await b.note(its, [[1, 1]]));
      const next = await b.note(its, [[2, 1]]);
      const { storedSwaps } = noteSwaps;
      // As if this note had a stock row of its own, of no amount.
      const row = {
        ...{ index: 0, units: 1, gone: [] },
        ...{ amount: b.zero, inStock: b.zero },
      };
      (noteSwaps as Any).storedSwaps = async (doc: Any) =>
        hasMoved && doc.name === next ? [row] : storedSwaps(doc);
      try {
        await b.back(next);
      } finally {
        (noteSwaps as Any).storedSwaps = storedSwaps;
      }
      const [left, all] = [await b.inStock(), await b.allRows()];
      await closeAll();
      return { left, all };
    };
    const [now, moved] = [await play(false, false), await play(false, true)];
    t.equal(now.left, 880000, 'without it, each at its own price');
    // First in, first out can come to the same value here, by other rows.
    t.notDeepEqual(moved.all, now.all, 'with it, not by the own lines');
    t.end();
  });

/**
 * The known limit: goods that an earlier version sent back at the average price,
 * all cancelled, with a sale between. Those left are worth a little else than
 * their line says, and at most 5 dong for a line of a goods return pass for
 * rounding (5 cents in books with cents). It adds up over several.
 */
const ONE_BY_ONE = [[1], [2]];
const TOGETHER = [[1, 2]];
const MANY = [...Array(8).keys()].map((i) => [(i % 2) + 1]);
const LEFT: {
  what: string;
  came: Prices;
  sent: number[][];
  is: 'there' | 'at most' | 'as before';
  currency?: string;
}[] = [
  { what: 'close', came: [100000, 100030], sent: ONE_BY_ONE, is: 'there' },
  { what: 'both in one', came: [100000, 100060], sent: TOGETHER, is: 'there' },
  { what: '8 returns', came: [100000, 100060], sent: MANY, is: 'there' },
  { what: 'dearer', came: [1000000, 1000030], sent: ONE_BY_ONE, is: 'at most' },
  { what: 'wider', came: [100000, 100400], sent: MANY, is: 'as before' },
  { what: 'far', came: [100000, 120000], sent: ONE_BY_ONE, is: 'as before' },
  {
    ...{ what: 'with cents', came: [1000, 1000.3], sent: ONE_BY_ONE },
    ...{ is: 'there', currency: 'USD' },
  },
];

for (const kind of KINDS)
  test(`415 FIFO, ${kind}: what cancelled returns leave is at most 5 a line`, async (t) => {
    // The amounts on this account don't depend on the VAT: two for a household.
    const cases = kind === 'household' ? LEFT.slice(0, 2) : LEFT;
    for (const { what, came, sent, is, currency = 'VND' } of cases) {
      const unit = currency === 'VND' ? 1 : 0.01;
      const billed = came.map((p) => p * 1.2) as Prices;
      const play = async (isBefore: boolean) => {
        const with20 = { units: 20, currency };
        const b = await books('FIFO', kind, came, billed, 0, with20);
        const its = await b.bill((await b.receive()).name, [
          [20, billed[0]],
          [20, billed[1]],
        ]);
        asBefore(true);
        const note = await b.note(its, [[1, 1]]);
        const back = await b.back(note);
        await b.ship(22);
        await b.cancel(RECEIPT, back.name);
        await b.cancel(BILL, note);
        asBefore(isBefore);
        const off: number[] = [];
        for (const lines of sent) {
          const next = await b.note(
            its,
            lines.map((line) => [line, 1])
          );
          const at = await b.open();
          await b.back(next);
          const own = lines.reduce((a, line) => a + came[line - 1], 0);
          off.push(Math.round(((await b.open()) - at - own) / unit));
        }
        await closeAll();
        return off;
      };
      const now = await play(false);
      const each = now.every((x, i) => Math.abs(x) <= 5 * sent[i].length);
      const said = `${what}: ${now.join(' ')}`;
      if (is === 'as before') t.deepEqual(now, await play(true), said);
      else t.ok(each, said);
      if (is === 'there') t.ok(now.some(Boolean), 'so the limit names it');
    }
    t.end();
  });
