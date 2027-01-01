/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 488: of two debit notes for goods of one receipt, the second can count
 * on the first. The first isn't cancelled alone then: the steps are said, and
 * followed they give the books of a company that never had it. Where they
 * can't be followed, the approval says what stays off, and it isn't refused.
 */
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import {
  notesCountingOn,
  NotesSince,
  returnStaysBetween,
} from 'models/inventory/notesSince';
import test from 'tape';
import { exemptBooksRule } from 'tests/booksSound';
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
  /** Off each unit of the bill, in đồng. */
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
        if (
          (batch && row.batch !== batch) ||
          (p && Math.round(row.rate.float) !== +p)
        )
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
      docs[id] = batch
        ? await g.post(
            'PurchaseReceipt',
            { party: 'NCC', date: day(on), returnAgainst: docs.R.name },
            [{ item, location, quantity: -Number(q), rate: Number(p), batch }]
          )
        : await g.sendBack(docs.R, item, on, Number(q), Number(p));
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
    ...{ fyo, enter, docs, acc: g.acc as (code: string) => string },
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
    /** A goods return between it and `steps` that isn't one of them. */
    between: async (id: string, steps: string) =>
      returnStaysBetween(
        await fresh(id),
        steps.split(' ').map((x) => ({
          ...{ schemaName: docs[x].schemaName, name: String(docs[x].name) },
        }))
      ),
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
        first: (
          (error?.details?.cancelFirst ??
            error?.details?.inTheWay ??
            []) as Any[]
        )
          .map((d) => idOf(d.name))
          .join(' '),
      };
    },
    notice: async (id: string) => {
      const { schemaName, name } = docs[id];
      const at = { schemaName, name: String(name), action: 'cancel' };
      return (await withRestStays(fyo, at)).restStays ?? null;
    },
    /** What Month end says of notes left off, at the end of a month. */
    monthEnd: async (toDate = '2026-11-30') =>
      (
        (
          await invokeAgentTool(fyo, 'get_period_close_check', {
            ...{ fromDate: `${toDate.slice(0, 7)}-01`, toDate },
          })
        ).result as Any
      ).notesAfterCancel ?? null,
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
      t.equal(await s.monthEnd(), null, 'nothing at Month end');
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
    t.match((await s.monthEnd()).lines[0].en, /is 16[,.]000/, 'Month end');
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
    t.equal(await s.monthEnd(), null, `${name}: nothing at Month end`);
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

test('488: goods that went back between the two', async (t) => {
  const lines = [
    [4, 200000],
    [4, 120000],
  ];
  const [used, sent]: Step[] = [
    ['V', 'U2', 2],
    ['B', 'B2@120000', 4],
  ];
  const first: Step = ['N', 'N1@200000', 3];
  const later: Step = ['K', 'N2@200000', 5];
  // At average cost the goods return counted on the first note, too. It isn't
  // among the steps, and with them the later note would count that once more.
  for (const kind of ['tt133', 'household']) {
    const twin = await shop(AVERAGE, kind, lines, [used, sent, later]);
    const s = await shop(AVERAGE, kind, lines, [used, first, sent, later]);
    t.equal(await s.counting('N'), 'K:?', `${kind}: it counts on it`);
    const asked = await s.asked('N');
    t.deepEqual(asked, { words: '', first: '' }, 'the agent may ask');
    t.equal(await s.cancel('N'), '', 'cancelled alone');
    const [is, was] = [await s.books(), await twin.books()];
    const off = Object.keys({ ...is, ...was }).filter(
      (key) => Math.abs((is[key] ?? 0) - (was[key] ?? 0)) > 1
    );
    t.deepEqual(off, [], 'the books are right, to the đồng');
    t.equal(await s.monthEnd(), null, 'and Month end says nothing');
  }
  const steps = [used, first, sent, later];
  const between = async (...a: Parameters<typeof shop>) =>
    (await shop(...a)).between('N', 'K');
  t.ok(await between(AVERAGE, 'tt133', lines, steps), 'such a one');
  t.notOk(await between(FIFO, 'tt133', lines, steps), 'first in, first out');
  const one = [[8, 200000]];
  const alike = steps.map(
    ([id, what, d]) => [id, what.replace('120000', '200000'), d] as Step
  );
  t.notOk(await between(AVERAGE, 'tt133', one, alike), 'one price');
  // 4.1 times the price, divided by 4.1 again, isn't the price to the last bit.
  const weighed = [
    [4.1, 120000],
    [4, 120000],
  ];
  const same = steps.map(
    ([id, what, d]) => [id, what.replace('200000', '120000'), d] as Step
  );
  t.notOk(await between(AVERAGE, 'tt133', weighed, same), 'one price, 4.1 kg');
  const after = await shop(AVERAGE, 'tt133', lines, [
    ...([used, first, later, ['B', 'B2@120000', 6]] as Step[]),
  ]);
  t.notOk(await after.between('N', 'K'), 'after both');
  const s = await shop(AVERAGE, 'tt133', lines, steps);
  t.notOk(await s.between('N', 'K B'), 'it is a step itself');
  t.notOk(await s.between('B', 'K'), 'asked for a goods return');
  const refused = async (why: string, ...a: Parameters<typeof shop>) =>
    t.match(await (await shop(...a)).cancel('N'), /on its own/, why);
  await refused('before both', AVERAGE, 'tt133', lines, [
    ...([used, ['B', 'B2@120000', 3], ['N', 'N1@200000', 4], later] as Step[]),
  ]);
  const batches = [...TWO.map((l) => [...l, 'A']), [5, 60000, 'B']];
  await refused('goods of another batch', AVERAGE, 'household', batches, [
    ...([['N', 'N2@50000#A', 3]] as Step[]),
    ...([['V', 'U4#A', 4]] as Step[]),
    ...([['B', 'B1@60000#B', 5]] as Step[]),
    ...([['K', 'N3@80000#A', 6]] as Step[]),
  ]);
  await closeAll();
  t.end();
});

test('488: a goods return between them, in a longer list', async (t) => {
  // N waits for C, and C for K. L stands after B, which stays: with L among
  // the steps, too, it would count once more what B had counted.
  const lines = [
    [5, 200000],
    [5, 120000],
  ];
  const [V2, N1, B, L, C, K2]: Step[] = [
    ['V', 'U3', 2],
    ['N', 'N1@120000', 3],
    ['B', 'B2@200000', 4],
    ['L', 'N2@120000', 5],
    ['C', 'B2@200000', 6],
    ['K', 'N2@120000', 7],
  ];
  for (const kind of ['tt133', 'household']) {
    const twin = await shop(AVERAGE, kind, lines, [V2, B, L, C, K2]);
    const s = await shop(AVERAGE, kind, lines, [V2, N1, B, L, C, K2]);
    const { words, first } = await s.asked('N');
    t.equal(first, 'K C', words);
    for (const id of ['K', 'C', 'N'])
      t.equal(await s.cancel(id), '', `${id} can go`);
    await s.enter(C);
    await s.enter(K2);
    const [is, was] = [await s.books(), await twin.books()];
    const off = Object.keys({ ...is, ...was }).filter(
      (key) => Math.abs((is[key] ?? 0) - (was[key] ?? 0)) > 1
    );
    t.deepEqual(off, [], `${kind}: as if it had never been there`);
  }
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

/** What the words say to enter again, by letter, in their order. */
const againIn = (words: string, docs: Record<string, Doc>) =>
  (/re-enter only (.+?)(?: in Pacioli|, in that order)/i.exec(words)?.[1] ?? '')
    .split(', ')
    .map(
      (name) => Object.keys(docs).find((k) => docs[k].name === name) ?? name
    );

test('488: the words name all that is entered again', async (t) => {
  const at = '@200000';
  const V0: Step = ['V', 'U3', 2];
  const notes: Step[] = [
    ['N', `N1${at}`, 3],
    ['K', `N2${at}`, 4],
    ['L', `N1${at}`, 5],
  ];
  // The last one counts on the second only; a goods return goes before both.
  const cases: [string, number, Step[], string, string][] = [
    ['a third note', 5, [V0, ...notes], 'L K', 'K L'],
    [
      'a goods return since',
      5,
      [V0, ...notes, ['B', `B1${at}`, 6]],
      'B L K',
      'K L B',
    ],
  ];
  for (const method of [FIFO, AVERAGE])
    for (const [what, units, steps, cancelled, again] of cases) {
      const label = `${String(method)}, ${what}`;
      const lines = [[units, 200000]];
      const twin = await shop(
        ...([method, 'tt133', lines] as const),
        ...([steps.filter(([id]) => id !== 'N'), 20000] as const)
      );
      const s = await shop(method, 'tt133', lines, steps, 20000);
      const { first, words } = await s.asked('N');
      const [n, k] = [s.docs.N.name, s.docs.K.name].map(String);
      const named = againIn(words, s.docs);
      t.equal(first, cancelled, `${label}: to cancel`);
      t.equal(named.join(' '), again, `${label}: to enter again`);
      t.ok(words.includes(n) && words.includes(k), `${label}: both by name`);
      const own = await s.cancel('N');
      t.ok(own, `${label}: the cancel itself is refused too`);
      // A goods return has a check of its own, which comes before this one.
      if (!first.includes('B'))
        t.equal(againIn(own, s.docs).join(' '), again, `${label}: its words`);
      for (const id of [...first.split(' '), 'N'])
        t.equal(await s.cancel(id), '', `${label}: ${id} goes`);
      // The words alone are followed, in their order.
      for (const id of named) await s.enter(steps.find((x) => x[0] === id)!);
      t.deepEqual(await s.books(), await twin.books(), `${label}: as if never`);
      await closeAll();
    }
  t.end();
});

/** The debit notes that #485's words say are still needed, in their order. */
const stillNeeded = (words: string) =>
  (/Debit notes? (.+?) (?:is|are) still needed/.exec(words)?.[1] ?? '')
    .split(', ')
    .filter(Boolean);

test('485: debit notes among its steps are named to enter again', async (t) => {
  const V4: Step = ['V', 'U4', 2];
  // N, K, L and the goods return B; B's place among them; the steps.
  const cases: [string[], number, string, Step?][] = [
    [['N1@50000', 'N2@80000', 'N1@80000', 'B1@80000'], 3, 'B L'],
    [['N1@80000', 'N2@50000', 'N1@50000', 'B1@50000'], 2, 'L B'],
    [['N1@50000', 'N2@80000', 'N1@80000', 'B1@80000'], 2, 'L B'],
    [['N1@80000', 'N2@50000', 'N1@50000', 'B1@50000'], 1, 'L K B'],
    [['N1@80000', 'N2@50000', 'N1@50000', 'B1@50000'], 3, 'B L'],
    // One later note only.
    [['N1@50000', 'N1@80000', '', 'B1@80000'], 1, 'K B', ['V', 'U2', 2]],
  ];
  for (const [whats, place, expected, used = V4] of cases) {
    const steps = ['N', 'K', 'L'].flatMap((id, i) =>
      whats[i] ? [[id, whats[i], 3 + 2 * i] as Step] : []
    );
    steps.splice(place, 0, ['B', whats[3], 2 + 2 * place]);
    const all = [used, ...steps];
    const label = all.map(([id, what]) => `${id} ${what}`).join(', ');
    const s = await shop(FIFO, 'tt133', TWO, all, 20000);
    const { first, words } = await s.asked('N');
    t.equal(first, expected, `${label}: to cancel`);
    t.match(words, /whether the supplier credited all/, 'the credit first');
    const named = stillNeeded(words).map((name) =>
      Object.keys(s.docs).find((k) => s.docs[k].name === name)
    );
    const notes = steps.filter(
      ([id]) => id !== 'B' && first.split(' ').includes(id)
    );
    t.deepEqual(
      named,
      notes.map(([id]) => id),
      `${label}: ${words}`
    );
    t.equal(
      words.includes('re-enter them afterwards, in that order'),
      notes.length > 1,
      'the order where there is one'
    );
    for (const id of [...first.split(' '), 'N'])
      t.equal(await s.cancel(id), '', `${label}: ${id} goes`);
    for (const id of named)
      await s.enter(steps.find((x) => x[0] === id) as Step);
    const owed = async (x: typeof s) => (await x.books())['331 '];
    const noReturn = await shop(
      ...([FIFO, 'tt133', TWO] as const),
      ...([all.filter(([id]) => !['N', 'B'].includes(id)), 20000] as const)
    );
    t.equal(await owed(s), await owed(noReturn), `${label}: what is owed`);
    // The goods did go back: it is recorded again, and all is right.
    await s.enter(steps.find(([id]) => id === 'B') as Step);
    const twin = await shop(
      ...([FIFO, 'tt133', TWO] as const),
      ...([all.filter(([id]) => id !== 'N'), 20000] as const)
    );
    t.deepEqual(await s.books(), await twin.books(), `${label}: as if never`);
    await closeAll();
  }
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

test('488: Month end is silent about a reading that is not what it posted', async (t) => {
  // Four were used. Read again, the last of them went out after the later
  // note: it would have had one of the first note's units, not two.
  const s = await shop(FIFO, 'household', TWO, [N, V, ['X', 'U1', 4], K]);
  for (const { name } of (await s.fyo.db.getAllRaw('StockLedgerEntry', {
    fields: ['name'],
    filters: { referenceName: String(s.docs.X.name) },
  })) as { name: string }[])
    await s.fyo.db.update('StockLedgerEntry', {
      ...{ name, created: new Date(Date.now() + 1000) },
    });
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  try {
    t.equal(await s.counting('N'), 'K:?', 'counts, without an amount');
    t.equal(await s.cancel('N'), '', 'without the check it goes');
    t.equal(await s.monthEnd(), null, 'no amount that may be wrong');
  } finally {
    NotesSince.assertNone = assertNone;
  }
  await closeAll();
  t.end();
});

test('488: Month end has no amount where units of two prices moved', async (t) => {
  const lines = [
    [4, 50000],
    [4, 80000],
  ];
  const s = await shop(FIFO, 'household', lines, [
    ['A', 'B1@50000', 3],
    ['N', 'N3@50000', 4],
    ['V', 'U2', 4],
    ['K', 'N1@50000', 5],
    ['L', 'N3@80000', 5],
  ]);
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  try {
    t.equal(await s.cancel('N'), '', 'without the check it goes');
    const { lines: said } = await s.monthEnd();
    t.match(said[0].en, /can’t tell by how much/, said[0].en);
  } finally {
    NotesSince.assertNone = assertNone;
  }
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
  // And afterwards, at Month end, until the first one is entered again.
  const [n, k] = [s.docs.N.name, s.docs.K.name].map(String);
  for (const toDate of ['2026-11-30', '2026-12-31']) {
    const { lines, title, words } = await s.monthEnd(toDate);
    t.equal(lines.length, 1, toDate);
    t.ok(lines[0].en.startsWith(`Cancelled debit notes · ${n}. `), 'the first');
    const { en, vi, pl } = lines[0];
    t.ok(en.includes(` to check · ${k} (5 Nov 2026). `), `later: ${en}`);
    t.ok(vi.includes(`${k} (05/11/2026)`), `its date: ${vi}`);
    t.ok(pl.includes(`${k} (05.11.2026)`), `its date: ${pl}`);
    t.match(lines[0].en, /3389.* is 16[,.]000/, 'the same amount');
    t.ok(title.vi && title.pl && words.vi && words.pl, 'in each language');
  }
  t.equal(await s.monthEnd('2026-10-31'), null, 'not before the later note');
  await s.enter(['N2', 'N2@50000', 31]);
  t.equal(await s.monthEnd('2026-12-31'), null, 'entered again: right');
  t.match(
    (await s.monthEnd('2026-11-30')).lines[0].en,
    /is 16[,.]000/,
    'a note of December changes nothing for November'
  );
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
  // Each unit has 10,000 off. With the VAT on the rest that is 6,000 less at
  // 50,000, and 6,000 more at 170,000.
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
  const off = 10000;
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
  const { lines: after } = await s.monthEnd();
  t.equal(after.length, 1, 'Month end still names them');
  for (const id of ['K', 'L'])
    t.ok(after[0].en.includes(String(s.docs[id].name)), id);
  t.match(after[0].en, /can’t tell by how much/, 'without a sum');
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

test('488: a clock that went back, and enough left for both', async (t) => {
  const s = await shop(FIFO, 'household', TWO, [N, K]);
  t.equal(await s.counting('N'), '', 'by its time: nothing counts on it');
  const knex = (await knexOf(s.fyo)) as Any;
  // Just before the first one: read then, it still gives what it posted.
  const [first] = (await knex('AccountingLedgerEntry')
    .where({ referenceName: String(s.docs.N.name) })
    .select('created')) as { created: string | number }[];
  const created = new Date(new Date(first.created).getTime() - 1);
  for (const table of ['AccountingLedgerEntry', 'StockLedgerEntry'])
    await knex(table)
      .where({ referenceName: String(s.docs.K.name) })
      .update({ created: created.toISOString() });
  t.equal(await s.counting('N'), 'K:?', "its time can't say so any more");
  await closeAll();
  t.end();
});

test('488: goods an older version sent back at the price of the receipt', async (t) => {
  const { assertNone } = NotesSince;
  const lines = [[6, 80000]];
  const made: Awaited<ReturnType<typeof shop>>[] = [];
  const old = async (steps: Step[]) => {
    const s = await shop(FIFO, 'household', lines, [['B', 'B2@80000', 2]]);
    made.push(s);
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
    t.equal(await s.monthEnd(), null, 'no proof there: Month end is silent');
  } finally {
    NotesSince.assertNone = assertNone;
  }
  const now = await s.books();
  const off = (now['3389'] ?? 0) - (twin['3389'] ?? 0);
  t.equal(Math.abs(off), 16000, 'and 3389 is off');
  for (const x of made)
    exemptBooksRule(x.fyo, 'R5', 'the value of a goods return is changed here');
  await closeAll();
  t.end();
});

test('488: Month end by the dates of the notes', async (t) => {
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  try {
    // K in November and L in December each took units that N had left.
    const steps: Step[] = [
      ['N', 'N3@50000', 3],
      ['V', 'U3', 4],
      ['K', 'N2@80000', 5],
      ['L', 'N2@80000', 36],
    ];
    const s = await shop(FIFO, 'household', TWO, steps);
    t.equal(await s.cancel('N'), '', 'cancelled');
    // One that came and went after them changed neither.
    await s.enter(['X', 'N1@50000', 37]);
    t.equal(await s.cancel('X'), '', 'a third one too');
    const said = async (toDate: string) =>
      ((await s.monthEnd(toDate))?.lines[0].en as string) ?? '';
    const [k, l] = [s.docs.K.name, s.docs.L.name].map(String);
    const november = await said('2026-11-30');
    t.match(november, /is 8[,.]000/, 'only the note of November');
    t.ok(november.includes(k) && !november.includes(l), 'and its name');
    const december = await said('2026-12-31');
    t.match(december, /is 24[,.]000/, 'both');
    t.ok(december.includes(k) && december.includes(l), 'both names');
    const x = String(s.docs.X.name);
    t.notOk(`${november} ${december}`.includes(x), 'not the third one');
    t.ok(december.includes(`${k} (5 Nov 2026), ${l} (6 Dec 2026)`), 'dated');
    // While that year is closed, and no longer than the year after it.
    for (const day of ['2027-01-31', '2027-12-31'])
      t.equal(await said(day), december, `${day}: the same`);
    t.equal(await said('2028-01-31'), '', 'not in the second year after');
    // An entry by hand isn't told from others: the notice says so itself.
    const entry = s.fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: day('2026-12-31') },
      accounts: [
        { account: s.acc('3389'), debit: s.fyo.pesa(24000) },
        { account: s.acc('6422'), credit: s.fyo.pesa(24000) },
      ],
    });
    await entry.sync();
    await entry.submit();
    t.equal(await said('2026-12-31'), december, 'it stays after an entry');
    // A year from April to March: both notes are in the one to March 2027.
    await s.fyo.singles.AccountingSettings!.setAndSync({
      ...{ fiscalYearStart: day('2026-04-01') },
      ...{ fiscalYearEnd: day('2027-03-31') },
    });
    for (const on of ['2027-04-30', '2028-03-31'])
      t.equal(await said(on), december, `${on}: the year after`);
    t.equal(await said('2028-04-30'), '', 'and no longer');
  } finally {
    NotesSince.assertNone = assertNone;
  }
  await closeAll();
  t.end();
});

test('488: Month end after goods went back since', async (t) => {
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  const steps = (price: number): Step[] => [
    ['N', 'N3@50000'.replace('50000', String(price)), 3],
    ['V', 'U3', 4],
    ['K', `N3@${price === 50000 ? 80000 : price}`, 5],
  ];
  try {
    for (const method of [FIFO, AVERAGE]) {
      // One price: four were here for the six of both notes. Two units of the
      // later one are off, and as many go back first as were left for it.
      const s = await shop(method, 'household', [[7, 60000]], steps(60000));
      t.equal(await s.cancel('N'), '', `${method}: cancelled`);
      const said = async (toDate: string) =>
        /is ([\d.,]+\d)/.exec((await s.monthEnd(toDate))?.lines[0].en)?.[1] ??
        '';
      t.match(await said('2026-11-30'), /^12[,.]000$/, 'two units');
      await s.enter(['B', 'B2@60000', 6]);
      t.match(await said('2026-11-30'), /^6[,.]000$/, 'two back: one unit');
      await s.enter(['C', 'B1@60000', 36]);
      t.equal(await said('2026-12-31'), '', 'all back: right again');
      t.match(await said('2026-11-30'), /^6[,.]000$/, 'not yet in November');
      // A further note finds the goods that are left, and no more.
      const more = await shop(
        method,
        'household',
        [[9, 60000]],
        [
          ...([['N', 'N3@60000', 3]] as Step[]),
          ...([['V', 'U6', 4]] as Step[]),
          ...([['K', 'N3@60000', 5]] as Step[]),
        ]
      );
      t.equal(await more.cancel('N'), '', 'cancelled');
      const left = async () =>
        String((await more.monthEnd())?.lines[0].en ?? '');
      t.match(await left(), /is 18[,.]000/, 'three units');
      await more.enter(['B', 'B1@60000', 6]);
      t.match(await left(), /is 12[,.]000/, 'one back: two');
      const twin = await shop(
        method,
        'household',
        [[9, 60000]],
        [
          ...([['V', 'U6', 4]] as Step[]),
          ...([['K', 'N3@60000', 5]] as Step[]),
          ...([['B', 'B1@60000', 6]] as Step[]),
          ...([['L', 'N2@60000', 7]] as Step[]),
        ]
      );
      await more.enter(['L', 'N2@60000', 7]);
      const [is, was] = [await more.books(), await twin.books()] as Any[];
      const off = Math.abs((is['3389'] ?? 0) - (was['3389'] ?? 0));
      t.equal(
        /is ([\d.,]+\d)/.exec(await left())?.[1].replace(/\D/g, '') ?? '0',
        String(off),
        'after a further note: as much as the books are off'
      );
      // Two prices: which of the units went back isn't known.
      const two = await shop(method, 'household', TWO, steps(50000));
      t.equal(await two.cancel('N'), '', 'cancelled');
      t.match((await two.monthEnd()).lines[0].en, /is 16[,.]000/, 'exact');
      await two.enter(['B', 'B1@80000', 6]);
      const { en } = (await two.monthEnd()).lines[0];
      t.match(en, /can’t tell by how much/, 'one back: no amount');
      t.notOk(/16[,.]000/.test(en), 'and none is named');
    }
  } finally {
    NotesSince.assertNone = assertNone;
  }
  await closeAll();
  t.end();
});

test('488: Month end counts whole units that went back', async (t) => {
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  // Without the first note, against with it, on account 3389 up to a day.
  const off = async (a: Any, b: Any, by: string) => {
    const on = async (s: Any) =>
      (
        (await s.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['account', 'debit', 'credit', 'date'],
          filters: { account: s.acc('3389'), reverted: false },
        })) as Any[]
      )
        .filter((e) => new Date(e.date) <= new Date(`${by}T23:59:59+07:00`))
        .reduce((n, e) => n + Number(e.debit) - Number(e.credit), 0);
    return Math.abs(Math.round((await on(a)) - (await on(b))));
  };
  const said = async (s: Any, to: string) => {
    const line = (await s.monthEnd(to))?.lines[0].en as string | undefined;
    const amount = /is ([\d.,]+\d)/.exec(line ?? '')?.[1];
    return amount ? Number(amount.replace(/\D/g, '')) : line ? '?' : 0;
  };
  const [november, december] = ['2026-11-30', '2026-12-31'];
  try {
    for (const method of [FIFO, AVERAGE]) {
      type Of = [Any, string, number[][]];
      const ten: Of = [method, 'household', [[10, 60000]]];
      const nine: Of = [method, 'household', [[9, 60000]]];
      // One had gone back before the notes: the later one lost that too.
      const early: Step[] = [
        ['E', 'B1@60000', 2],
        ['N', 'N3@60000', 3],
        ['V', 'U5', 4],
        ['K', 'N5@60000', 5],
      ];
      const a = await shop(...ten, early);
      t.equal(await a.cancel('N'), '', `${method}: cancelled`);
      const b = await shop(
        ...ten,
        early.filter(([id]) => id !== 'N')
      );
      for (const [i, q] of [0, 3, 1].entries()) {
        const back: Step = [`B${i}`, `B${q}@60000`, 6 + i];
        if (q) for (const s of [a, b]) await s.enter(back);
        const is = await off(a, b, november);
        t.equal(await said(a, november), q ? '?' : is, `${q} back: ${is}`);
        if (q) t.ok(is > 0, 'it is off');
      }
      // One of November is entered after one of December.
      const steps: Step[] = [
        ['N', 'N3@60000', 3],
        ['V', 'U6', 4],
        ['K', 'N3@60000', 5],
      ];
      const c = await shop(...nine, steps);
      t.equal(await c.cancel('N'), '', 'cancelled');
      const d = await shop(...nine, steps.slice(1));
      for (const [id, on] of [
        ['B', 36],
        ['C', 6],
      ] as const)
        for (const s of [c, d]) await s.enter([id, 'B1@60000', on]);
      for (const to of [november, december]) {
        const is = await off(c, d, to);
        t.equal(await said(c, to), is, `${to}: ${is}`);
      }
      // Cancelled again, it changes nothing any more.
      for (const s of [c, d]) t.equal(await s.cancel('C'), '', 'cancelled');
      const again = await off(c, d, november);
      t.equal(again, 18000, 'three units again');
      t.equal(await said(c, november), again, 'and the amount too');
      // Three go back, then a further note finds the one that is left.
      const few: Step[] = [
        ['N', 'N2@60000', 3],
        ['V', 'U6', 4],
        ['K', 'N3@60000', 5],
      ];
      const e = await shop(...ten, few);
      t.equal(await e.cancel('N'), '', 'cancelled');
      const f = await shop(...ten, few.slice(1));
      t.equal(await said(e, november), await off(e, f, november), 'exact');
      for (const step of [
        ['B', 'B3@60000', 6],
        ['L', 'N1@60000', 7],
      ] as Step[])
        for (const s of [e, f]) await s.enter(step);
      const none = await off(e, f, november);
      t.deepEqual([none, await said(e, november)], [0, 0], 'right again');
      // As in an older file: the goods return doesn't say whose units it took.
      const g = await shop(...ten, few);
      t.equal(await g.cancel('N'), '', 'cancelled');
      await g.enter(['B', 'B1@60000', 6]);
      t.equal(typeof (await said(g, november)), 'number', 'an amount');
      for (const row of (await g.fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['name', 'lots'],
        filters: { referenceName: String(g.docs.B.name) },
      })) as { name: string; lots: string }[])
        await g.fyo.db.update('StockLedgerEntry', {
          ...{ name: row.name },
          lots: row.lots.replace(/,"noted":\d+/g, ''),
        });
      t.equal(await said(g, november), '?', 'no amount that may be wrong');
    }
  } finally {
    NotesSince.assertNone = assertNone;
  }
  await closeAll();
  t.end();
});
