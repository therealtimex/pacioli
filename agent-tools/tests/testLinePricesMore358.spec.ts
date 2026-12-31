/**
 * Issue 358, further: goods sent back whose bill puts VAT or a discount on
 * them, customers' returns, the last units at average cost, and what the
 * approval page, the stock ledger and Month end say. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { draftStockReturnForInvoiceReturn } from 'models/inventory/invoiceReturnStock';
import { BillParts } from 'models/inventory/billParts';
import { LineStory, placesByLine } from 'models/inventory/noteLines';
import { openAfterReturns } from 'models/inventory/openAfterReturns';
import { lateOutflows } from 'models/inventory/lateOutflow';
import { stockLedger, stockValueTie } from 'models/inventory/stockReads';
import {
  pendingStockEntriesOf,
  splitLotsOverUnits,
} from 'models/inventory/valuation';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { asBefore, company, COUNTRIES, METHODS } from './linePrices358';
import type { Country, Line, Method } from './linePrices358';
import { closeAll } from './vatCompany287';
import { goods } from './vatGoods287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const LAST = '2026-12-31';
const TWO: Line[] = [
  [5, 100000],
  [5, 120000],
];

/** VAT in the cost of a household, or a discount for one that deducts VAT. */
const KINDS = {
  household: { tax: 'VAT-10-IN' },
  tt133: {
    tax: 'VAT-10-IN',
    setItemDiscountAmount: false,
    itemDiscountPercent: 10,
  },
} as const;
type Kind = keyof typeof KINDS;

/** `day`: the last one before the next document. */
async function start(kind: Kind, method: Method, day = 1) {
  const g = (await goods(method, kind)) as Any;
  const a = await g.item();
  let n = 0;
  const next = () => new Date(`2026-12-${String(++n).padStart(2, '0')}T00:00`);
  const at = { item: a, location: g.location };
  const rows = (lines: Line[], sign = 1) =>
    lines
      .filter(([units]) => units)
      .map(([units, rate]) => ({ ...at, quantity: sign * units, rate }));
  const receipt = await g.post(
    'PurchaseReceipt',
    { party: 'NCC', date: next() },
    rows(TWO)
  );
  n = day;
  return {
    fyo: g.fyo,
    item: a as string,
    location: g.location as string,
    /** `date`: another than the next day. */
    send: (lines: Line[], date = next()) =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date, returnAgainst: receipt.name },
        rows(lines, -1)
      ),
    sell: (units: number) =>
      g.post(
        'Shipment',
        { party: 'KH', date: next() },
        rows([[units, 200000]])
      ),
    back: (sale: Doc, units: number) =>
      g.post(
        'Shipment',
        { party: 'KH', date: next(), returnAgainst: sale.name },
        rows([[units, 200000]], -1)
      ),
    /** `alike`: the VAT or discount is on each line, not only on the first. */
    bill: (lines: Line[] = TWO, alike = true) =>
      g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: next(),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        lines.map(([quantity, rate], i) => ({
          item: a,
          account: g.acc('3389'),
          quantity,
          rate,
          ...(alike || !i ? KINDS[kind] : { tax: 'VAT-10-IN' }),
        }))
      ),
    credit: async (bill: Doc, units: number[]) => {
      const note = withReturnReason(await (bill as Any).getReturnDoc()) as Any;
      await note.set('date', next());
      for (const [i, l] of [...note.items].entries())
        if (units[i]) await l.set('quantity', -units[i]);
        else await note.remove('items', note.items.indexOf(l));
      await note.sync();
      await note.submit();
    },
    now: async () => {
      const b = await g.balances('1561', '632', '3389');
      return ['1561', '632', '3389'].map((k) => Number(b[k] ?? 0));
    },
    close: closeAll,
  };
}

/** 3 sold, 2 back: units of each line, then stock and cost at the end. */
const BILLED: [Kind, number[], Record<Method, number[]>][] = [
  [
    'household',
    [2, 0],
    { FIFO: [660000, 330000], MovingAverage: [618750, 371250] },
  ],
  [
    'household',
    [0, 2],
    { FIFO: [616000, 330000], MovingAverage: [591250, 354750] },
  ],
  [
    'tt133',
    [2, 0],
    { FIFO: [540000, 270000], MovingAverage: [506250, 303750] },
  ],
  [
    'tt133',
    [0, 2],
    { FIFO: [504000, 270000], MovingAverage: [483750, 290250] },
  ],
];
for (const method of METHODS)
  for (const [kind, back, right] of BILLED)
    test(`${kind}, ${method}: ${back.join(' and ')} go back`, async (t) => {
      // The goods return can say the other line's price: the note counts.
      for (const order of ['BRN', 'RBN', 'BNR'])
        for (const isOther of [false, true]) {
          const c = await start(kind, method);
          await c.sell(3);
          let bill: Doc | undefined;
          const sent = isOther ? [...back].reverse() : back;
          for (const step of order)
            if (step === 'B') bill = await c.bill();
            else if (step === 'R')
              await c.send(TWO.map(([, rate], i) => [sent[i], rate]));
            else await c.credit(bill!, back);
          const label = `${order}${isOther ? ', at the other price' : ''}`;
          t.deepEqual(await c.now(), [...right[method], 0], label);
          t.deepEqual(await wrongAmounts(c.fyo), [], `${label}: Month end`);
          t.deepEqual(await openAfterReturns(c.fyo, LAST), [], `${label}: too`);
          await c.sell(5);
          const [stock, cost] = right[method];
          t.deepEqual(
            await c.now(),
            [0, stock + cost, 0],
            `${label}: all sold`
          );
          await c.close();
        }
    });

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    test(`${country}, ${method}: a customer brings goods back`, async (t) => {
      const c = await company(country, method);
      await c.receive(TWO);
      const sale = await c.sell(3);
      const bill = await c.bill(TWO);
      await c.send([[2, 100000]]);
      await c.credit(bill, [0, 2]);
      const cost = method === 'FIFO' ? 300000 : 322500;
      t.deepEqual(await c.now(), [860000 - cost, cost, 0]);
      await c.back(sale, 1);
      t.deepEqual(await c.now(), [860000 - (cost * 2) / 3, (cost * 2) / 3, 0]);
      await c.back(sale, 2);
      t.deepEqual(await c.now(), [860000, 0, 0], 'all with what was moved');
      t.ok((await stockValueTie(c.fyo, LAST)).ties);
      await c.close();
    });

for (const method of METHODS)
  test(`${method}: both lines of one goods return, all that is left`, async (t) => {
    const c = await company('United States', method);
    await c.receive([
      [3, 100000],
      [4, 120000],
    ]);
    const bill = await c.bill([
      [3, 100000],
      [4, 120000],
    ]);
    // At average cost 780,000 for 7 is no whole number of cents each.
    await c.sell(1);
    await c.sell(1);
    await c.send([
      [2, 100000],
      [3, 120000],
    ]);
    t.equal((await c.now())[0], 0, 'nothing stays on no goods');
    await c.credit(bill, [2, 3]);
    t.deepEqual(await c.now(), [0, 220000, 0]);
    await c.close();
  });

for (const method of METHODS)
  test(`${method}: both lines of one goods return, some stay`, async (t) => {
    for (const order of ['BRN', 'RBN', 'BNR', 'RK']) {
      const c = await company('Singapore', method);
      await c.receive(TWO);
      await c.sell(2);
      let bill: Doc | undefined;
      for (const step of order)
        if (step === 'B') bill = await c.bill(TWO);
        else if (step === 'N') await c.credit(bill!, [2, 2]);
        else if (step === 'K')
          await c.bill([
            [3, 100000],
            [3, 120000],
          ]);
        else
          await c.send([
            [2, 100000],
            [2, 120000],
          ]);
      const now = await c.now();
      if (method === 'FIFO') t.deepEqual(now, [460000, 200000, 0], order);
      else {
        t.equal(now[2], 0, `${order}: nothing stays open`);
        t.equal(now[0] + now[1], 660000, `${order}: ${String(now)}`);
        t.ok(Math.abs(now[1] - 220000) < 0.02, `${order}: each the same`);
      }
      await c.close();
    }
  });

for (const method of METHODS)
  test(`${method}: a bill that leaves out others than went back`, async (t) => {
    const c = await company('United States', method);
    const { fyo } = c;
    await c.receive(TWO);
    await c.send([[2, 100000]]);
    const draft = await c.bill(
      [
        [5, 100000],
        [3, 120000],
      ],
      false
    );
    const said = async () =>
      (
        await withReceiptDiscount(fyo, {
          schemaName: 'PurchaseInvoice',
          name: draft.name!,
        })
      ).receiptDiscount;
    const before = await said();
    t.equal(Number(before?.otherLine), -40000, 'the page says so');
    t.deepEqual(before?.rows, [], 'and nothing of a discount');
    t.equal(before?.posted, false);
    await draft.submit();
    t.deepEqual(await c.now(), [860000, 0, 0]);
    t.deepEqual(await said(), { ...before, posted: true }, 'the same after');
    const rows = await stockLedger(fyo, { toDate: LAST });
    // At average cost the goods return moved an amount, too.
    const moved = rows.filter((r) => r.moved && r.referenceName === draft.name);
    t.ok(moved.length > 0, 'the stock ledger says which rows those are');
    t.equal(
      moved.reduce((a, r) => a + r.valueChange.float, 0),
      -40000
    );
    await c.close();
  });

for (const method of METHODS)
  test(`${method}: Month end, one line credited in full beside its twin`, async (t) => {
    const g = (await goods(method, 'household')) as Any;
    const a = await g.item();
    const at = { item: a, location: g.location };
    // The same price twice, with another VAT on each.
    const lines = [
      [2, 100000, 'VAT-10-IN'],
      [4, 120000, 'VAT-10-IN'],
      [3, 100000, undefined],
    ] as [number, number, string | undefined][];
    const day = (n: number) => new Date(`2026-12-0${n}T00:00`);
    const receipt = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(1) },
      lines.map(([quantity, rate]) => ({ ...at, quantity, rate }))
    );
    const bill = await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(2),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      lines.map(([quantity, rate, tax]) => ({
        item: a,
        account: g.acc('3389'),
        quantity,
        rate,
        tax,
      }))
    );
    await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(3), returnAgainst: receipt.name },
      [
        { ...at, quantity: -4, rate: 100000 },
        { ...at, quantity: -1, rate: 120000 },
      ]
    );
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    await note.set('date', day(4));
    const units = [2, 1, 2];
    for (const [i, l] of [...note.items].entries())
      await l.set('quantity', -units[i]);
    await note.sync();
    await note.submit();
    const b = await g.balances('1561', '3389');
    t.equal(Number(b['3389'] ?? 0), 0);
    t.equal(Number(b['1561']), 3 * 132000 + 100000, 'what was kept');
    t.deepEqual(await wrongAmounts(g.fyo), [], 'nothing is named');
    await closeAll();
  });

for (const country of ['United States', 'Vietnam'] as const)
  for (const method of METHODS)
    test(`${country}, ${method}: documents after a bill that moved an amount`, async (t) => {
      const c = await company(country, method);
      const was: number[][] = [];
      const docs: Doc[] = [];
      const add = async (doc: Promise<Doc>) => {
        was.push(await c.now());
        docs.push(await doc);
      };
      await c.receive(TWO);
      await add(c.send([[2, 100000]]));
      const kept: Line[] = [
        [5, 100000],
        [3, 120000],
      ];
      await add(c.bill(kept));
      t.deepEqual(await c.now(), [860000, 0, 0], 'the bill counts');
      await add(c.sell(2));
      await add(c.send([[1, 120000]]));
      await add(c.credit(docs[1], [0, 1]));
      const [stock, cost, open] = await c.now();
      t.equal(open, 0, 'the next return and its note clear each other');
      t.equal(stock + cost, 740000, 'and take their own price off');
      await add(c.back(docs[2], 1));
      const half = (await c.now())[0] - stock - cost / 2;
      t.ok(Math.abs(half) < 1, `half of the sale, off by ${half}`);
      t.ok((await stockValueTie(c.fyo, LAST)).ties);
      for (const doc of docs.reverse()) {
        const { schemaName, name } = doc;
        const its = await c.fyo.doc.getDoc(schemaName, name, {
          skipDocumentCache: true,
        });
        await its.cancel();
        t.deepEqual(await c.now(), was.pop(), `${String(doc.name)} is undone`);
      }
      await c.close();
    });

test('serial numbers: each row takes its own unit of those a return names', (t) => {
  const at = [
    { behind: 0, units: 1 },
    { behind: 2, units: 1 },
  ];
  const source = 'PurchaseReceipt:PREC-1';
  const taken = (lots: object) =>
    splitLotsOverUnits([{ source, ...lots } as Any], [1, 1, 1]).map((l) => {
      const [{ at, rest }] = l!;
      return [...(at ?? []), ...(rest ?? [])].map((r) => r.behind);
    });
  // Units 0, 2 and 1 from the end; each counted after the ones before it left.
  t.deepEqual(
    taken({ quantity: 3, noted: 2, at, rest: [{ behind: 1, units: 1 }] }),
    [[0], [1], [0]],
    'the noted ones, then one between them'
  );
  t.deepEqual(
    taken({ quantity: 3, rest: [...at, { behind: 5, units: 1 }] }),
    [[0], [1], [3]],
    'in rising order'
  );
  t.end();
});

/**
 * What a person can enter today: a bill for all, a debit note, and the goods
 * return that Pacioli drafts for that note.
 */
const FREE: Line[] = [
  [10, 100000],
  [2, 0],
];
/** Lines, sold before, the note's units; what goes back; stock and cost. */
const TOOLS: [
  string,
  Line[],
  number,
  number[],
  string,
  Record<Method, number[]>
][] = [
  [
    'the first line',
    TWO,
    0,
    [2, 0],
    '-2@100000',
    { FIFO: [900000, 0], MovingAverage: [900000, 0] },
  ],
  [
    'the second line',
    TWO,
    3,
    [0, 2],
    '-2@120000',
    { FIFO: [560000, 300000], MovingAverage: [537500, 322500] },
  ],
  [
    'one of each',
    TWO,
    0,
    [1, 1],
    '-1@100000 -1@120000',
    { FIFO: [880000, 0], MovingAverage: [880000, 0] },
  ],
  [
    'paid ones beside free ones, 9 sold',
    FREE,
    9,
    [2, 0],
    '-2@100000',
    { FIFO: [0, 800000], MovingAverage: [80000, 720000] },
  ],
];
for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    test(`${country}, ${method}: the goods return drafted for a note`, async (t) => {
      for (const [label, lines, sold, units, goes, right] of TOOLS) {
        const c = await company(country, method);
        await c.receive(lines);
        const bill = await c.bill(lines);
        if (sold) await c.sell(sold);
        const note = await c.credit(bill, units);
        const { drafts } = await draftStockReturnForInvoiceReturn(c.fyo, {
          invoiceType: 'PurchaseInvoice',
          creditNote: note.name!,
          date: '2026-03-20',
        });
        t.equal(drafts.length, 1, label);
        const back = await c.fyo.doc.getDoc('PurchaseReceipt', drafts[0].name);
        t.equal(
          back.items
            .map(
              (l: Any) => `${l.quantity as number}@${l.rate.float as number}`
            )
            .sort()
            .join(' '),
          goes,
          `${label}: at the note's price`
        );
        await back.submit();
        t.deepEqual(await c.now(), [...right[method], 0], label);
        await c.close();
      }
    });

test('a second note: what went back before was of its own line', async (t) => {
  const c = await company('Singapore', 'FIFO');
  await c.receive(TWO);
  const bill = await c.bill(TWO);
  const goes: string[] = [];
  for (const units of [
    [2, 0],
    [0, 5],
  ]) {
    const note = await c.credit(bill, units);
    const { drafts, notReturned } = await draftStockReturnForInvoiceReturn(
      c.fyo,
      {
        invoiceType: 'PurchaseInvoice',
        creditNote: note.name!,
        date: '2026-03-20',
      }
    );
    t.deepEqual(notReturned, []);
    const back = await c.fyo.doc.getDoc('PurchaseReceipt', drafts[0].name);
    for (const l of back.items)
      goes.push(`${l.quantity as number}@${l.rate.float as number}`);
    await back.submit();
  }
  t.deepEqual(goes, ['-2@100000', '-5@120000']);
  t.deepEqual(await c.now(), [300000, 0, 0]);
  await c.close();
});

test('average cost: what each line of a goods return is rounded by', async (t) => {
  const c = await company('United States', 'MovingAverage');
  const lines: Line[] = [
    [1, 10],
    [1, 10.23],
    [1, 10.5],
    [1, 10.04],
  ];
  await c.receive(lines);
  const bill = await c.bill(lines);
  // 10.1925 each: three lines of 10.19 are a cent less than three units.
  await c.send(lines.slice(0, 3));
  await c.credit(bill, [1, 1, 1, 0]);
  t.deepEqual(await c.now(), [10.04, 0, 0], 'the one kept, at its price');
  await c.close();
});

const cancel = async (fyo: Any, { schemaName, name }: Doc) => {
  const options = { skipDocumentCache: true };
  await (await fyo.doc.getDoc(schemaName, name, options)).cancel();
};

for (const method of METHODS) {
  const us = async () => {
    const c = await company('United States', method);
    const receipt = (await c.receive(TWO)) as Any;
    return { ...c, receipt };
  };

  test(`${method}: a bill for a part says nothing of the others`, async (t) => {
    const c = await us();
    await c.send([[2, 100000]]);
    const first = await c.bill([[3, 100000]]);
    await c.send([[1, 100000]]);
    t.deepEqual(await c.now(), [800000, 0, -500000], 'of its own line');
    await c.bill([[5, 120000]]);
    await c.credit(first, [1]);
    t.deepEqual(await c.now(), [800000, 0, 0]);
    await c.close();
  });

  test(`${method}: a bill with more of a line than came in moves nothing`, async (t) => {
    const c = await us();
    await c.send([[2, 100000]]);
    await c.bill([
      [6, 100000],
      [2, 120000],
    ]);
    t.deepEqual(await c.now(), [900000, 0, -60000]);
    await c.close();
  });

  test(`${method}: a note for both lines, then each goes back by itself`, async (t) => {
    const c = await us();
    await c.credit(await c.bill(TWO), [1, 1]);
    await c.send([[1, 120000]]);
    t.deepEqual(await c.now(), [980000, 0, -100000], 'the one that went');
    await c.send([[1, 100000]]);
    t.deepEqual(await c.now(), [880000, 0, 0]);
    await c.close();
  });

  test(`${method}: the receipt's next return has what is left at each price`, async (t) => {
    const c = await us();
    await c.send([[2, 120000]]);
    const { items } = await c.receipt.getReturnDoc();
    t.deepEqual(
      items.map((l: Any) => [l.quantity, l.rate.float]),
      [
        [-5, 100000],
        [-3, 120000],
      ]
    );
    await c.close();
  });

  test(`${method}: bills that a later document went by stay`, async (t) => {
    const refusal = async (c: Any, bill: Doc) =>
      await cancel(c.fyo, bill).then(
        () => 'cancelled',
        (e: Error) => e.message
      );
    let c = await us();
    await c.send([[2, 100000]]);
    const one = await c.bill([[5, 100000]]);
    const two = await c.bill([[3, 120000]]);
    t.deepEqual(await c.now(), [860000, 0, 0]);
    t.ok(
      (await refusal(c, one)).startsWith(
        `First cancel bill ${two.name!}, then`
      ),
      'the second said what went back, going by the first'
    );
    await c.close();
    c = await us();
    await c.send([[2, 100000]]);
    const all = await c.bill([
      [5, 100000],
      [3, 120000],
    ]);
    await c.send([[1, 120000]]);
    const said = await refusal(c, all);
    t.ok(said.includes('this invoice said which goods of'), said);
    t.ok(
      /sold or used since it was posted\? If so, ask your accountant before cancelling it\. Cancel the return first/.test(
        said
      ),
      'the question comes before the steps (issue 483)'
    );
    t.notOk(said.includes('discount'), 'it has none');
    await c.close();
  });
}

test('average cost: a return from before this version keeps its difference', async (t) => {
  const c = await company('United States', 'MovingAverage');
  await c.receive(TWO);
  const bill = await c.bill(TWO);
  await asBefore(() => c.send([[2, 100000]]));
  await c.credit(bill, [2, 0]);
  t.deepEqual(await c.now(), [880000, 0, 20000], 'as it was');
  await c.send([[2, 120000]]);
  t.deepEqual(
    await c.now(),
    [640000, 0, 260000],
    'the next is right by itself'
  );
  await c.credit(bill, [0, 2]);
  t.deepEqual(await c.now(), [640000, 0, 20000]);
  const [left] = await openAfterReturns(c.fyo, LAST);
  t.equal(left?.amount.float, 20000, 'and Month end names it');
  await c.close();
});

/** 5 sold, then 2 of line 1 go back: 3 of it and 2 of line 2 are sold. */
for (const [kind, sold, open] of [
  ['household', [396000, 594000], 220000],
  ['tt133', [324000, 486000], 180000],
] as [Kind, number[], number][])
  test(`${kind}, first in, first out: more go back than the line has left`, async (t) => {
    const c = await start(kind, 'FIFO');
    await c.sell(5);
    await c.send([[2, 100000]]);
    const bill = await c.bill();
    t.deepEqual(await c.now(), [...sold, open], 'the bill');
    await c.credit(bill, [2, 0]);
    t.deepEqual(await c.now(), [...sold, 0], 'the note');
    await c.close();
  });

test('first in, first out: a discount on one line, a bill for the goods kept', async (t) => {
  const c = await start('tt133', 'FIFO');
  await c.send([[2, 100000]]);
  const kept: Line[] = [
    [5, 100000],
    [3, 120000],
  ];
  const bill = await c.bill(kept, false);
  t.deepEqual(await c.now(), [810000, 0, 0]);
  await c.send([[1, 120000]]);
  await c.credit(bill, [0, 1]);
  t.deepEqual(await c.now(), [690000, 0, 0]);
  await c.sell(5);
  t.deepEqual(await c.now(), [240000, 450000, 0], 'line 1 is sold first');
  await c.close();
});

for (const [kind, stock] of [
  ['household', 990000],
  ['tt133', 810000],
] as [Kind, number][]) {
  test(`${kind}, average cost: a return dated before its bill, entered after`, async (t) => {
    const c = await start(kind, 'MovingAverage', 4);
    const bill = await c.bill();
    await c.send([[2, 100000]], new Date('2026-12-03T00:00'));
    await c.credit(bill, [2, 0]);
    t.deepEqual(await c.now(), [stock, 0, 0]);
    await c.close();
  });

  test(`${kind}, average cost: Month end names stock that is right, 3389 not`, async (t) => {
    const c = await start(kind, 'MovingAverage');
    const bill = await c.bill();
    await c.sell(8);
    await c.send([[2, 100000]]);
    // Before this version a note for the other line moved nothing.
    await asBefore(() => c.credit(bill, [0, 2]));
    const [has, , open] = await c.now();
    t.equal(has, 0);
    t.equal(open, kind === 'household' ? -44000 : -36000);
    t.equal((await wrongAmounts(c.fyo)).length, 1);
    await c.close();
  });
}

/** B: bill, x: cancelled, S: 3 sold, C: 1 of them comes back, R, N as above. */
const CANCELLED: [string, number, number][] = [
  ['BxBRN', 0, 0],
  ['BxBxBRN', 0, 0],
  ['BxRBN', 0, 0],
  ['SBxBRN', 3, 0],
  ['BxSBRN', 3, 0],
  ['SBxRBN', 3, 0],
  ['SCBxBRN', 3, 1],
  ['SBxCBRN', 3, 1],
  ['SBxBRNC', 3, 1],
];
for (const method of METHODS)
  for (const kind of Object.keys(KINDS) as Kind[])
    test(`${kind}, ${method}: a bill that was cancelled and entered again`, async (t) => {
      for (const [order, sold, came] of CANCELLED) {
        const c = await start(kind, method);
        let bill: Doc | undefined;
        let sale: Doc | undefined;
        for (const step of order)
          if (step === 'B') bill = await c.bill();
          else if (step === 'x') await cancel(c.fyo, bill!);
          else if (step === 'S') sale = await c.sell(3);
          else if (step === 'C') await c.back(sale!, 1);
          else if (step === 'R') await c.send([[2, 100000]]);
          else await c.credit(bill!, [2, 0]);
        const all = kind === 'household' ? 990000 : 810000;
        const first = kind === 'household' ? 110000 : 90000;
        const cost = (sold - came) * (method === 'FIFO' ? first : all / 8);
        t.deepEqual(await c.now(), [all - cost, cost, 0], order);
        t.deepEqual(await wrongAmounts(c.fyo), [], `${order}: Month end`);
        await c.close();
      }
    });

for (const kind of Object.keys(KINDS) as Kind[])
  test(`${kind}, average cost: a note from before this version stays as it is`, async (t) => {
    const c = await start(kind, 'MovingAverage');
    const bill = await c.bill();
    await c.send([[2, 100000]]);
    await asBefore(() => c.credit(bill, [0, 2]));
    const was = await c.now();
    t.equal(was[2], kind === 'household' ? -44000 : -36000);
    const amounts = async () =>
      (await wrongAmounts(c.fyo)).flatMap((w) =>
        w.open.map((x) => x.amount.float)
      );
    const named = await amounts();
    await c.send([[1, 100000]]);
    await c.credit(bill, [1, 0]);
    const each = kind === 'household' ? 110000 : 90000;
    t.deepEqual(await c.now(), [was[0] - each, 0, was[2]], 'the next pair');
    t.deepEqual(await amounts(), named, 'Month end names the same');
    await c.close();
  });

for (const method of METHODS)
  test(`${method}: a sale dated before a bill that moved an amount`, async (t) => {
    // The bill has no VAT or discount on the goods: none of it is the sale's.
    const plain = await company('Vietnam', method);
    await plain.receive(TWO);
    await plain.send([[2, 100000]]);
    const kept: Line[] = [
      [5, 100000],
      [3, 120000],
    ];
    await plain.bill(kept);
    const late = async (
      fyo: Any,
      date: string,
      location: string,
      item: string
    ) => {
      const sale = fyo.doc.getNewDoc('Shipment', {
        party: (
          await fyo.db.getAllRaw('Party', {
            fields: ['name'],
            filters: { role: 'Customer' },
          })
        )[0].name,
        date: new Date(date),
      });
      await sale.append('items', { item, location, quantity: 3, rate: 200000 });
      await sale.sync();
      return lateOutflows(fyo, await pendingStockEntriesOf(sale));
    };
    t.deepEqual(await late(plain.fyo, '2026-03-02T00:00', 'Yard', 'X'), []);
    await plain.close();
    const c = await start('tt133', method);
    await c.send([[2, 100000]]);
    await c.bill(kept);
    const parts = await late(c.fyo, '2026-12-02T00:00', c.location, c.item);
    t.deepEqual(
      parts.map((p) => [p.bill, p.units, p.amount]),
      [['PINV-1001', 3, null]],
      "with VAT: named, but its part can't be told beside what moved"
    );
    await c.close();
  });

for (const method of METHODS)
  test(`${method}: a bill for all is cancelled after a goods return`, async (t) => {
    const c = await company('United States', method);
    await c.receive(TWO);
    const bill = await c.bill(TWO);
    await c.send([[2, 100000]]);
    await cancel(c.fyo, bill);
    t.deepEqual(await c.now(), [900000, 0, -900000], 'it moved nothing');
    await c.close();
    const h = await start('household', method);
    const its = await h.bill();
    await h.send([[2, 100000]]);
    const said = await cancel(h.fyo, its).then(
      () => 'cancelled',
      (e: Error) => e.message
    );
    t.ok(said.includes("can't be cancelled while"), said);
    await h.close();
  });

test("the drafted goods return: the note's price before the cost centre", async (t) => {
  const c = await company('Singapore', 'FIFO');
  await c.fyo.doc.getNewDoc('CostCenter', { name: 'North' }).sync();
  const drafted = async (lines: Line[]) => {
    await c.receive(lines);
    // A bill's line on goods received has no cost centre, nor has its note's.
    const bill = await c.bill(lines.map(([u, price]) => [u, price]));
    const note = await c.credit(bill, [2, 0]);
    const { drafts } = await draftStockReturnForInvoiceReturn(c.fyo, {
      invoiceType: 'PurchaseInvoice',
      creditNote: note.name!,
      date: '2026-03-28',
    });
    const back = await c.fyo.doc.getDoc('PurchaseReceipt', drafts[0].name);
    return back.items.map((l: Any) => [l.quantity, l.rate.float]);
  };
  // A line's price is told by the line as a whole, as the rule does.
  t.deepEqual(
    await drafted([
      [5, 100.001],
      [5, 100.004],
    ]),
    [[-2, 100.001]]
  );
  t.deepEqual(
    await drafted([
      [5, 100, 'North'],
      [5, 120],
    ]),
    [[-2, 100]]
  );
  await c.close();
});

for (const method of METHODS)
  test(`${method}: one price on two lines is one price`, async (t) => {
    // 299.97 for 3 and 499.95 for 5: not quite the same for each unit.
    const twice: Line[] = [
      [3, 99.99],
      [5, 99.99],
    ];
    let c = await company('United States', method);
    await c.receive(twice);
    await c.send([[1, 99.99]]);
    const rows = (await c.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['quantity', 'lots'],
    })) as Any[];
    t.deepEqual(
      rows.filter((r) => r.quantity < 0).map((r) => r.lots),
      [null],
      'nothing new is stored'
    );
    await c.close();
    c = await company('United States', method);
    const three: Line[] = [...twice, [4, 120.55]];
    await c.receive(three);
    const bill = await c.bill(three);
    await c.send([[2, 99.99]]);
    await c.credit(bill, [2, 0, 0]);
    t.deepEqual(await c.now(), [1082.14, 0, 0], '6 at 99.99 and 4 at 120.55');
    await c.close();
  });

/** The bill's lines as the receipt has them, and the other way round. */
const ORDERS = [
  { name: 'in order', lines: TWO, of: (units: number[]) => units },
  {
    name: 'the other way round',
    lines: [...TWO].reverse(),
    of: (units: number[]) => [...units].reverse(),
  },
];
type Started = Awaited<ReturnType<typeof start>>;
type Order = typeof ORDERS[number];
/** What is posted, then stock, cost and goods received at the end. */
const STEPS: [
  string,
  (c: Started, o: Order) => Promise<unknown>,
  Record<Kind, number[]>
][] = [
  [
    'billed, 5 sold',
    async (c, o) => {
      await c.bill(o.lines);
      await c.sell(5);
    },
    { household: [660000, 550000, 0], tt133: [540000, 450000, 0] },
  ],
  [
    '7 sold, billed, 2 of the second line back',
    async (c, o) => {
      await c.sell(7);
      const bill = await c.bill(o.lines);
      await c.send([[2, 120000]]);
      await c.credit(bill, o.of([0, 2]));
    },
    { household: [132000, 814000, 0], tt133: [108000, 666000, 0] },
  ],
  [
    'billed, 2 of the first back, their note',
    async (c, o) => {
      const bill = await c.bill(o.lines);
      await c.send([[2, 100000]]);
      await c.credit(bill, o.of([2, 0]));
    },
    { household: [990000, 0, 0], tt133: [810000, 0, 0] },
  ],
  [
    '2 of the first back, billed, their note',
    async (c, o) => {
      await c.send([[2, 100000]]);
      await c.credit(await c.bill(o.lines), o.of([2, 0]));
    },
    { household: [990000, 0, 0], tt133: [810000, 0, 0] },
  ],
  [
    'billed, a note for 2 of the first, they go back',
    async (c, o) => {
      await c.credit(await c.bill(o.lines), o.of([2, 0]));
      await c.send([[2, 100000]]);
    },
    { household: [990000, 0, 0], tt133: [810000, 0, 0] },
  ],
  [
    'billed, 1 of the first back, a note for 1 of each, 1 of the second back',
    async (c, o) => {
      const bill = await c.bill(o.lines);
      await c.send([[1, 100000]]);
      await c.credit(bill, [1, 1]);
      await c.send([[1, 120000]]);
    },
    { household: [968000, 0, 0], tt133: [792000, 0, 0] },
  ],
  [
    '7 sold, billed, 2 of the second back, a note for 1 of each',
    async (c, o) => {
      await c.sell(7);
      const bill = await c.bill(o.lines);
      await c.send([[2, 120000]]);
      await c.credit(bill, [1, 1]);
    },
    { household: [132000, 836000, 0], tt133: [108000, 684000, 0] },
  ],
  [
    'the same, 1 of the second back first',
    async (c, o) => {
      const bill = await c.bill(o.lines);
      await c.send([[1, 120000]]);
      await c.credit(bill, [1, 1]);
      await c.send([[1, 100000]]);
    },
    { household: [968000, 0, 0], tt133: [792000, 0, 0] },
  ],
];

for (const kind of Object.keys(KINDS) as Kind[])
  for (const [name, run, right] of STEPS)
    test(`FIFO, ${kind}, ${name}: whatever the order of the bill's lines`, async (t) => {
      for (const order of ORDERS) {
        const c = await start(kind, 'FIFO');
        await run(c, order);
        t.deepEqual(await c.now(), right[kind], order.name);
        t.deepEqual(await wrongAmounts(c.fyo), [], 'Month end names nothing');
        await c.close();
      }
    });

/** Before this version a bill's lines had the units in the order written. */
async function billedInOrder<T>(post: () => Promise<T>): Promise<T> {
  const story = LineStory.prototype as Any;
  const { first } = story;
  story.first = function (this: Any, all: Any, lines: Any) {
    return first.call(this, all, lines, true);
  };
  try {
    return await post();
  } finally {
    story.first = first;
  }
}

for (const kind of Object.keys(KINDS) as Kind[])
  for (const sold of [0, 1])
    test(`FIFO, ${kind}: a bill from before this version is read as it posted, ${sold} sold`, async (t) => {
      const [, other] = ORDERS;
      const WAYS: ((c: Started, bill: Doc) => (() => Promise<unknown>)[])[] = [
        // Goods returns, notes and what they move.
        (c, bill) => [
          () => c.send([[2, 100000]]),
          () => c.credit(bill, other.of([2, 0])),
          () => c.sell(3),
          () => c.credit(bill, other.of([0, 1])),
          () => c.send([[1, 120000]]),
        ],
        // A new bill for goods a note took off the first; a return after it.
        (c, bill) => [
          () => c.sell(4),
          () => c.credit(bill, other.of([1, 1])),
          () => c.bill([[1, 100000]]),
          () => c.send([[1, 120000]]),
        ],
      ];
      const run = async (
        way: typeof WAYS[number],
        alike: boolean,
        after: (post: () => Promise<unknown>) => Promise<unknown>
      ) => {
        const c = await start(kind, 'FIFO');
        if (sold) await c.sell(sold);
        const bill = await billedInOrder<Doc>(() => c.bill(other.lines, alike));
        const all: unknown[] = [];
        for (const step of way(c, bill)) {
          const said = await after(step).then(
            () => '',
            (e: Error) => e.message
          );
          all.push([said, ...(await c.now())]);
        }
        await c.close();
        return all;
      };
      // Both lines with a discount, or only the first of them.
      for (const alike of kind === 'tt133' ? [true, false] : [true])
        for (const way of WAYS) {
          const was = await run(way, alike, billedInOrder);
          const now = await run(way, alike, (post) => post());
          t.deepEqual(now, was, JSON.stringify(was));
        }
    });

test('average cost: the last unit goes back when rounding left less than nothing', async (t) => {
  const g = (await goods('MovingAverage', 'household')) as Any;
  const a = await g.item();
  let n = 0;
  const post = (schema: string, more: Any, rows: number[][]) =>
    g.post(
      schema,
      { party: 'NCC', date: new Date(`2026-12-${10 + ++n}T00:00`), ...more },
      rows.map(([quantity, rate]) => ({
        item: a,
        location: g.location,
        quantity,
        rate,
      }))
    );
  const receipt = await post('PurchaseReceipt', {}, [
    [2, 100000],
    [5, 0],
  ]);
  const bill = await g.post(
    'PurchaseInvoice',
    {
      party: 'NCC',
      date: new Date(`2026-12-${10 + ++n}T00:00`),
      account: g.acc('331'),
      backReference: receipt.name,
    },
    [
      [2, 100000],
      [5, 0],
    ].map(([quantity, rate]) => ({
      item: a,
      account: g.acc('3389'),
      quantity,
      rate,
      ...(rate ? { tax: 'VAT-10-IN' } : {}),
    }))
  );
  const sale = await post('Shipment', { party: 'KH' }, [[3, 200000]]);
  const credit = async (line: number, units: number) => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    await note.set('date', new Date(`2026-12-${10 + ++n}T00:00`));
    for (const l of [...note.items])
      if (Boolean(l.rate.float) === !line) await l.set('quantity', -units);
      else await note.remove('items', note.items.indexOf(l));
    await note.sync();
    await note.submit();
  };
  const send = (rows: number[][]) =>
    post('PurchaseReceipt', { returnAgainst: receipt.name }, rows);
  await credit(1, 3);
  await credit(1, 2);
  await credit(0, 2);
  await send([
    [-2, 100000],
    [-1, 0],
  ]);
  await send([[-1, 100000]]);
  await post('Shipment', { party: 'KH', returnAgainst: sale.name }, [
    [-1, 200000],
  ]);
  await send([[-1, 100000]]);
  const { ties } = await stockValueTie(g.fyo, LAST);
  t.ok(ties, 'stock and its account agree');
  await closeAll();
});

for (const kind of Object.keys(KINDS) as Kind[])
  test(`FIFO, ${kind}: a bill for a part from before this version, then the rest`, async (t) => {
    const run = async (
      after: (post: () => Promise<unknown>) => Promise<unknown>
    ) => {
      const c = await start(kind, 'FIFO');
      await billedInOrder(() =>
        c.bill([
          [3, 120000],
          [4, 100000],
        ])
      );
      const all: unknown[] = [await c.now()];
      for (const step of [
        () => c.sell(4),
        () =>
          c.bill([
            [2, 120000],
            [1, 100000],
          ]),
        () => c.send([[1, 120000]]),
      ]) {
        const said = await after(step).then(
          () => '',
          (e: Error) => e.message
        );
        all.push([said, ...(await c.now())]);
      }
      await c.close();
      return all;
    };
    const was = await run(billedInOrder);
    t.deepEqual(await run((post) => post()), was, JSON.stringify(was));
  });

test("a bill's line has the units at its price, to the smallest amount", (t) => {
  const place = 'Yard';
  const events = [10, 10.4].map((price) => ({
    kind: 'in' as const,
    place,
    units: 1,
    price,
  }));
  const all = () =>
    BillParts.of('FIFO', events).parts.add({ kind: 'bill', units: 2 })!;
  const behind = (prices: number[], least: number) =>
    placesByLine(
      events,
      all(),
      prices.map((price) => ({ units: 1, price })),
      least
    )!.map((x) => x.stock.get(place)!.runs[0].behind);
  t.deepEqual(behind([10, 10.4], 0.01), [1, 0]);
  t.deepEqual(behind([10.4, 10], 0.01), [0, 1], 'the other way round');
  t.end();
});

test('average cost: the last unit goes back after an older note left the stock short', async (t) => {
  // 3 with 10% VAT and 3 with 8%. An older return and its note, for the other
  // VAT; then 3 more go back, 1 is sold, and the last one goes back.
  const run = async (
    after: (post: () => Promise<unknown>) => Promise<unknown>
  ) => {
    const g = (await goods('MovingAverage', 'household')) as Any;
    const a = await g.item();
    let n = 0;
    const date = () => new Date(`2026-12-${10 + ++n}T00:00`);
    const at = { item: a, location: g.location };
    const receipt = await g.post(
      'PurchaseReceipt',
      { party: 'NCC', date: date() },
      [3, 3].map((quantity) => ({ ...at, quantity, rate: 100000 }))
    );
    const bill = await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: date(),
        account: g.acc('331'),
        backReference: receipt.name,
      },
      ['VAT-10-IN', 'VAT-8-IN'].map((tax) => ({
        item: a,
        account: g.acc('3389'),
        quantity: 3,
        rate: 100000,
        tax,
      }))
    );
    const send = (units: number) =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: date(), returnAgainst: receipt.name },
        [{ ...at, quantity: -units, rate: 100000 }]
      );
    const credit = async (tax: string, units: number) => {
      const note = withReturnReason(await bill.getReturnDoc()) as Any;
      await note.set('date', date());
      for (const l of [...note.items])
        if (l.tax === tax) await l.set('quantity', -units);
        else await note.remove('items', note.items.indexOf(l));
      await note.sync();
      await note.submit();
    };
    await asBefore(async () => {
      await send(1);
      await credit('VAT-8-IN', 1);
    });
    await after(async () => {
      await send(3);
      await credit('VAT-8-IN', 2);
      await g.post('Shipment', { party: 'KH', date: date() }, [
        { ...at, quantity: 1, rate: 200000 },
      ]);
      await send(1);
    });
    const { ties } = await stockValueTie(g.fyo, LAST);
    const b = await g.balances('1561', '632', '3389');
    await closeAll();
    return [ties, ...['1561', '632', '3389'].map((k) => Number(b[k] ?? 0))];
  };
  const was = await run(asBefore);
  const now = await run((post) => post());
  t.equal(was[0], true);
  t.equal(now[0], true, `posted: before ${was.join()}, now ${now.join()}`);
});
