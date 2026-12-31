/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 488: of two debit notes for goods of one receipt, the second can count
 * on the first. The first isn't cancelled alone then: the steps are said, and
 * followed they give the books of a company that never had it. Where they
 * can't be followed, the approval says what stays off, and it isn't refused.
 */
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import { notesCountingOn, NotesSince } from 'models/inventory/notesSince';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { wholeBill } from 'tests/wholeBill';
import { invokeAgentTool } from '../invoke';
import { withRestStays } from '../restStays';
import { knexOf } from './dbFailures';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const [FIFO, AVERAGE] = METHODS as unknown as Any[];
const TWO = [
  [3, 50000],
  [4, 80000],
];
/**
 * A letter, and: `N3@50000` a note, `U2` an issue, `B1@80000` sent back; `N3#A`
 * and `U2#A` are of one batch. `P0` pays the bill, `F0` refunds the note K.
 */
type Step = [id: string, what: string, day: number];

const lock = (fyo: Any, lockDate: string) =>
  setPeriodLock(fyo, {
    ...{ lockDate, approverId: 'owner', approverKind: 'human' },
    reason: 'the month is finished',
  } as Any);

async function shop(
  method: Any,
  kind: Any,
  lines: (number | string)[][],
  steps: Step[],
  /** Off each line of the bill, in đồng. */
  amountOff = 0
) {
  const g = (await goods(method, kind)) as Any;
  const { fyo, location } = g;
  const item = await g.item();
  const batches = [...new Set(lines.flatMap((l) => l[2] ?? []))];
  if (batches.length) {
    await (await fyo.doc.getDoc('Item', item)).setAndSync({ hasBatch: true });
    for (const name of batches)
      await fyo.doc.getNewDoc('Batch', { name, item }).sync();
  }
  const docs: Record<string, Doc> = {};
  const apart = () => new Promise((done) => setTimeout(done, 3));
  const enter = async ([id, what, d]: Step) => {
    const [, k, q, p, batch] = /^(\w)(\d+)(?:@(\d+))?(?:#(\w))?$/.exec(what)!;
    const on = `2026-1${d > 30 ? 2 : 1}-${String(d % 30).padStart(2, '0')}`;
    if (k === 'N') {
      const note = withReturnReason(
        (await (docs.I as Any).getReturnDoc()) as Any
      );
      await note.set('date', day(on));
      for (const [i, row] of [...[...note.items].entries()].reverse())
        if (batch ? row.batch !== batch : Math.round(row.rate.float) !== +p)
          await note.remove('items', i);
      await note.items[0].set('quantity', -Number(q));
      await note.sync();
      await note.submit();
      docs[id] = note;
    } else if (k === 'P' || k === 'F') {
      // `P0`: the bill is paid. `F0`: the supplier refunds the note K.
      const isPaid = k === 'P';
      const pay = (await (docs[isPaid ? 'I' : 'K'] as Any).getPayment()) as Any;
      const [cash, supplier] = [g.acc('1111'), g.acc('331')];
      await pay.set('date', day(on));
      await pay.set('account', isPaid ? cash : supplier);
      await pay.set('paymentAccount', isPaid ? supplier : cash);
      await pay.sync();
      await pay.submit();
      docs[id] = pay;
    } else if (k === 'B')
      docs[id] = await g.sendBack(docs.R, item, on, Number(q), Number(p));
    else
      docs[id] = await g.post(
        'StockMovement',
        { movementType: 'MaterialIssue', date: day(on) },
        [
          {
            ...{ item, fromLocation: location, quantity: Number(q), rate: 1 },
            ...{ account: g.acc('6422'), ...(batch ? { batch } : {}) },
          },
        ]
      );
    await apart();
  };
  docs.R = await g.receive(
    lines.map(([quantity, rate, batch]) => ({
      ...{ item, quantity, rate },
      ...(batch ? { batch } : {}),
    })),
    '2026-11-01'
  );
  const discount = { setItemDiscountAmount: false, itemDiscountPercent: 10 };
  if (amountOff) {
    const bill = (await wholeBill(
      fyo,
      String(docs.R.name),
      day('2026-11-01')
    )) as Any;
    for (const l of bill.items) {
      const { rate } = l;
      await l.setMultiple({ tax: VAT, setItemDiscountAmount: true });
      await l.set('itemDiscountAmount', fyo.pesa(amountOff));
      // Setting an amount asks for the item's own price again.
      await l.set('rate', rate);
    }
    await bill.sync();
    await bill.submit();
    docs.I = bill;
  } else
    docs.I = await g.billOf(docs.R, '2026-11-01', {
      [item]: kind === 'tt133' ? discount : {},
    });
  await apart();
  for (const s of steps) await enter(s);
  const fresh = (id: string) =>
    fyo.doc.getDoc(docs[id].schemaName, docs[id].name, {
      skipDocumentCache: true,
    }) as Promise<Any>;
  const idOf = (name: string) =>
    Object.keys(docs).find((id) => docs[id].name === name) ?? name;
  return {
    ...{ fyo, enter, docs },
    cancel: async (id: string): Promise<string> => {
      try {
        await (await fresh(id)).cancel();
        return '';
      } catch (error) {
        return (error as Error).message;
      } finally {
        await apart();
      }
    },
    /** What counts on it: `K:8000`, or `K:?`. */
    counting: async (id: string): Promise<string> =>
      (await notesCountingOn(await fresh(id)))
        .map((c) => `${idOf(c.name)}:${c.off ? Math.abs(c.off.float) : '?'}`)
        .join(' '),
    asked: async (id: string) => {
      const { schemaName, name } = docs[id];
      const error = await invokeAgentTool(fyo, 'request_approval', {
        ...{ schemaName, name, action: 'cancel', agentId: 'agent' },
        ...{ idempotencyKey: `count-488-${id}`, reason: 'entered by mistake' },
      } as Any).then(
        () => null,
        (e: Any) => e
      );
      return {
        words: String(error?.message ?? ''),
        first: ((error?.details?.inTheWay ?? []) as Any[])
          .map((d) => idOf(d.name))
          .join(' '),
      };
    },
    notice: async (id: string) => {
      const { schemaName, name } = docs[id];
      const at = { schemaName, name: String(name), action: 'cancel' };
      return (await withRestStays(fyo, at)).restStays ?? null;
    },
    books: async () => {
      const all: Record<string, number> = {};
      const add = (key: string, n: number) => {
        all[key] = Math.round((all[key] ?? 0) + n);
        if (!all[key]) delete all[key];
      };
      for (const e of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
      })) as Any[])
        add(String(e.account).slice(0, 4), Number(e.debit) - Number(e.credit));
      for (const e of (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity', 'value'],
      })) as Any[]) {
        add('units', Number(e.quantity));
        add('value', Number(e.value));
      }
      return all;
    },
  };
}

const N: Step = ['N', 'N2@50000', 3];
const V: Step = ['V', 'U4', 4];
const K: Step = ['K', 'N3@80000', 5];

for (const method of [FIFO, AVERAGE])
  for (const kind of ['tt133', 'household'])
    test(`488: a later note goes first (${String(
      method
    )}, ${kind})`, async (t) => {
      const twin = await (await shop(method, kind, TWO, [V, K])).books();
      const s = await shop(method, kind, TWO, [N, V, K]);
      const before = await s.books();
      t.equal(await s.counting('N'), 'K:16000', 'two units, at 8,000 each');
      const { words, first } = await s.asked('N');
      const [n, k] = [s.docs.N.name, s.docs.K.name].map(String);
      t.equal(first, 'K', 'named as data');
      t.ok(words.includes(`calculates the amounts for ${k}.`), words);
      t.ok(words.includes(`If ${n} is correct, leave it in place.`));
      t.ok(words.includes(`cancel ${k} first, then ${n}`), 'the order');
      t.ok(words.includes(`Re-enter only ${k} in Pacioli against`), 'after it');
      t.ok(await s.cancel('N'), 'the cancel is refused as well');
      t.deepEqual(await s.books(), before, 'nothing changed');
      t.equal(await s.cancel('K'), '', 'the later one goes');
      t.equal(await s.cancel('N'), '', 'then this one');
      await s.enter(K);
      t.deepEqual(await s.books(), twin, 'as if it had never been there');
      await closeAll();
      t.end();
    });

test('488: without the check the books stay off by that amount', async (t) => {
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  try {
    const twin = await (await shop(FIFO, 'household', TWO, [V, K])).books();
    const s = await shop(FIFO, 'household', TWO, [N, V, K]);
    t.equal(await s.cancel('N'), '', 'goes through');
    const now = await s.books();
    t.equal(Math.abs(now['3389'] - twin['3389']), 16000, '3389');
  } finally {
    NotesSince.assertNone = assertNone;
  }
  await closeAll();
  t.end();
});

test('488: what may still go', async (t) => {
  const cases: [string, Step[]][] = [
    ['no later note', [N, V]],
    ['enough left for both', [N, ['V', 'U1', 4], K]],
    ['none left for the later one, with it or without', [N, ['V', 'U7', 4], K]],
    ['the goods of the first are not in stock', [['V', 'U7', 2], N, K]],
  ];
  for (const [name, steps] of cases) {
    const twin = await shop(
      ...([FIFO, 'household', TWO] as const),
      steps.filter(([id]) => id !== 'N')
    );
    const s = await shop(FIFO, 'household', TWO, steps);
    t.equal(await s.counting('N'), '', `${name}: none counts on it`);
    t.equal(await s.cancel('N'), '', `${name}: goes`);
    t.deepEqual(await s.books(), await twin.books(), `${name}: right`);
  }
  await closeAll();
  t.end();
});

test('488: only as many as were left', async (t) => {
  const steps: Step[] = [
    ['N', 'N3@50000', 3],
    ['V', 'U5', 4],
    ['K', 'N4@80000', 5],
  ];
  const s = await shop(FIFO, 'household', TWO, steps);
  t.equal(await s.counting('N'), 'K:16000', 'two were left, not three');
  await closeAll();
  t.end();
});

test('488: goods that went back first', async (t) => {
  // One price: the first note took one of the two that had gone back.
  const one: Step[] = [
    ['U', 'U3', 2],
    ['B', 'B2@50000', 3],
    ['N', 'N1@50000', 3],
    ['K', 'N2@50000', 4],
  ];
  const s = await shop(FIFO, 'household', [[5, 50000]], one);
  t.equal(await s.counting('N'), 'K:5000', 'one unit');
  t.match(await s.cancel('N'), /on its own/);
  // Several prices: it would have been told of other goods, so not by how much.
  const two = await shop(
    ...([FIFO, 'tt133'] as const),
    [
      [4, 80000],
      [4, 40000],
    ],
    [
      ['B', 'B2@80000', 2],
      ['N', 'N3@40000', 3],
      ['K', 'N3@80000', 4],
    ]
  );
  t.equal(await two.counting('N'), 'K:?', 'without an amount');
  t.match(await two.cancel('N'), /on its own/, 'refused');
  await closeAll();
  t.end();
});

test('488: a unit is given back to one note only', async (t) => {
  // The second would have had the first one's unit: nothing is left for a third.
  const steps: Step[] = [
    ['N', 'N1@50000', 3],
    ['V', 'U4', 4],
    ['K', 'N3@80000', 5],
    ['L', 'N1@80000', 6],
  ];
  const s = await shop(FIFO, 'household', TWO, steps);
  t.equal(await s.counting('N'), 'K:8000');
  await closeAll();
  t.end();
});

test('488: each batch for itself', async (t) => {
  const lines = [
    [4, 50000, 'A'],
    [4, 50000, 'C'],
  ];
  for (const [last, expected] of [
    ['N2#A', 'K:10000'],
    ['N2#C', ''],
  ]) {
    const steps: Step[] = [
      ['N', 'N2#A', 3],
      ['V', 'U2#A', 4],
      ['K', last, 5],
    ];
    const twin = await shop(FIFO, 'household', lines, steps.slice(1));
    const s = await shop(FIFO, 'household', lines, steps);
    t.equal(await s.counting('N'), expected, last);
    if (expected) t.equal(await s.cancel('K'), '', 'the later one first');
    t.equal(await s.cancel('N'), '', `${last}: goes`);
    if (expected) await s.enter(steps[2]);
    t.deepEqual(await s.books(), await twin.books(), `${last}: right`);
  }
  await closeAll();
  t.end();
});

test('488: three notes, the latest first', async (t) => {
  const steps: Step[] = [
    ['N', 'N3@50000', 3],
    ['V', 'U3', 4],
    ['K', 'N2@80000', 5],
    ['L', 'N2@80000', 6],
  ];
  const twin = await shop(FIFO, 'household', TWO, steps.slice(1));
  const s = await shop(FIFO, 'household', TWO, steps);
  t.equal(await s.counting('N'), 'K:8000 L:16000', 'each its own units');
  const { first, words } = await s.asked('N');
  t.equal(first, 'L K', 'the latest first');
  const [k, l] = [s.docs.K.name, s.docs.L.name].map(String);
  t.ok(words.includes(`calculates the amounts for ${k}, ${l}.`), words);
  t.ok(words.includes(`cancel ${l}, ${k} first, in the order shown`), 'steps');
  t.ok(words.includes(`Re-enter only ${k}, ${l} in Pacioli, in that order,`));
  for (const id of ['L', 'K', 'N']) t.equal(await s.cancel(id), '', id);
  await s.enter(steps[2]);
  await s.enter(steps[3]);
  t.deepEqual(await s.books(), await twin.books(), 'as if never there');
  await closeAll();
  t.end();
});

test('488: a reading that does not give what it posted', async (t) => {
  const s = await shop(FIFO, 'household', TWO, [N, V, K]);
  // As in a file where the times don't tell what was there: read again, the
  // later note finds all of the goods in stock, with the first one or not.
  const rows = (await s.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: String(s.docs.V.name) },
  })) as { name: string }[];
  for (const { name } of rows)
    await s.fyo.db.update('StockLedgerEntry', {
      ...{ name, created: new Date(Date.now() + 1000) },
    });
  t.equal(await s.counting('N'), 'K:?', 'counts, without an amount');
  t.match(await s.cancel('N'), /on its own/, 'and is refused');
  await closeAll();
  t.end();
});

test('488: where the later note has to stay', async (t) => {
  const steps: Step[] = [
    ['V', 'U4', 4],
    ['K', 'N3@80000', 5],
  ];
  const twin = await (await shop(FIFO, 'household', TWO, steps)).books();
  // The first one is of December, though it was entered before.
  const s = await shop(FIFO, 'household', TWO, [
    ['N', 'N2@50000', 31],
    ...steps,
  ]);
  t.equal(await s.notice('N'), null, 'steps: no notice, it is refused');
  await lock(s.fyo, '2026-11-30');
  t.equal(await s.counting('N'), 'K:16000');
  const notice = await s.notice('N');
  t.match(String(notice?.lines[0].en), /3389.* will be 16[,.]000/);
  t.ok(notice?.lines[0].en.includes(String(s.docs.K.name)), 'names it');
  t.match(String(notice?.words.en), /accountant/);
  const { words } = await s.asked('N');
  t.equal(words, '', 'it can be asked for');
  t.equal(await s.cancel('N'), '', 'and goes');
  const now = await s.books();
  t.equal(Math.abs(now['3389'] - twin['3389']), 16000, 'off by what it said');
  await closeAll();
  t.end();
});

test('488: the later note is refunded', async (t) => {
  const s = await shop(FIFO, 'household', TWO, [
    ...([['P', 'P0', 2], N, V, K] as Step[]),
    ['F', 'F0', 6],
  ]);
  t.ok((await s.asked('K')).words, 'the later one has to stay');
  const notice = await s.notice('N');
  t.match(String(notice?.lines[0].en), /3389.* will be 16[,.]000/, 'told');
  t.equal((await s.asked('N')).words, '', 'it can be asked for');
  t.equal(await s.cancel('N'), '', 'and goes');
  await closeAll();
  t.end();
});

test('488: two differences that even out are told one by one', async (t) => {
  // Each unit has 10,000 off: at 50,000 that is more than its VAT, at 170,000
  // as much less.
  const lines = [
    [4, 50000],
    [4, 170000],
    [4, 90000],
  ];
  const steps: Step[] = [
    ['V', 'U8', 4],
    ['K', 'N2@50000', 5],
    ['L', 'N2@170000', 6],
  ];
  const first: Step = ['N', 'N4@90000', 31];
  const off = 40000;
  const twin = await shop(FIFO, 'household', lines, steps, off);
  const s = await shop(FIFO, 'household', lines, [first, ...steps], off);
  await lock(s.fyo, '2026-11-30');
  t.equal(await s.counting('N'), 'K:12000 L:12000');
  const notice = await s.notice('N');
  t.equal(notice?.lines.length, 2, 'a line for each');
  for (const [i, id] of ['K', 'L'].entries()) {
    const { en } = notice!.lines[i];
    t.ok(en.includes(`difference for ${String(s.docs[id].name)} on`), en);
    t.match(en, /will be 12[,.]000/, 'its own amount');
  }
  t.equal(await s.cancel('N'), '', 'goes');
  const [now, right] = [await s.books(), await twin.books()];
  t.equal(now['3389'], right['3389'], 'together nothing on 3389');
  await closeAll();
  t.end();
});

test('488: a note of a closed month is refused by the lock alone', async (t) => {
  for (const [name, date] of [
    ['only the first one is closed', 33],
    ['both are', 5],
  ] as const) {
    const s = await shop(FIFO, 'household', TWO, [
      ...[N, V],
      ['K', 'N3@80000', date],
    ]);
    await lock(s.fyo, '2026-11-30');
    t.equal(await s.counting('N'), 'K:16000', name);
    t.equal(await s.notice('N'), null, `${name}: no notice`);
    const said = [await s.cancel('N'), (await s.asked('N')).words];
    for (const words of said) {
      t.match(words, /books are closed up to 2026-11-30/, `${name}: the lock`);
      t.notOk(/cancel PINV-\d+ first/.test(words), `${name}: no steps`);
    }
  }
  await closeAll();
  t.end();
});

test('488: the clock went back between the two', async (t) => {
  const s = await shop(FIFO, 'household', TWO, [N, V, K]);
  // The later one has an earlier time than the first, but later rows.
  const knex = (await knexOf(s.fyo)) as Any;
  for (const table of ['AccountingLedgerEntry', 'StockLedgerEntry'])
    await knex(table)
      .where({ referenceName: String(s.docs.K.name) })
      .update({ created: new Date(Date.now() - 3600000).toISOString() });
  t.equal(await s.counting('N'), 'K:?', 'depends, without an amount');
  t.equal(await s.counting('K'), '', 'and not the other way round');
  t.match(await s.cancel('N'), /on its own/, 'refused');
  t.equal(await s.cancel('K'), '', 'the later one goes');
  t.equal(await s.cancel('N'), '', 'then the first');
  await closeAll();
  t.end();
});

test('488: goods an older version sent back at the price of the receipt', async (t) => {
  const { assertNone } = NotesSince;
  const lines = [[6, 80000]];
  const old = async (steps: Step[]) => {
    const s = await shop(FIFO, 'household', lines, [['B', 'B2@80000', 2]]);
    // Before issue 346 it didn't say how many were billed, and their VAT
    // stayed in stock.
    for (const r of (await s.fyo.db.getAllRaw('StockLedgerEntry', {
      fields: ['name', 'lots', 'quantity'],
      filters: { referenceName: String(s.docs.B.name) },
    })) as Any[]) {
      if (!(Number(r.quantity) < 0)) continue;
      const lots = JSON.parse(String(r.lots ?? '[]')) as Any[];
      t.notOk(
        lots.some((l) => 'never' in l),
        'it says nothing'
      );
      await s.fyo.db.update('StockLedgerEntry', {
        ...{ name: r.name, value: -160000 },
      });
    }
    for (const step of steps) await s.enter(step);
    return s;
  };
  const later: Step = ['K', 'N2@80000', 4];
  const twin = await (await old([later])).books();
  const s = await old([['N', 'N2@80000', 3], later]);
  t.equal(await s.counting('N'), 'K:16000', 'it had none of those left');
  t.match(await s.cancel('N'), /on its own/, 'refused');
  NotesSince.assertNone = () => Promise.resolve();
  try {
    t.equal(await s.cancel('N'), '', 'without the check it goes');
  } finally {
    NotesSince.assertNone = assertNone;
  }
  const now = await s.books();
  t.equal(Math.abs(now['3389'] - twin['3389']), 16000, 'and 3389 is off');
  await closeAll();
  t.end();
});
