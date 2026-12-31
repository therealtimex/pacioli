/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issues 484 and 485: a goods return or a debit note put a difference between
 * prices on the account of goods that a sale, an issue or a production took;
 * or a goods return was told with a debit note there. The steps before such a
 * cancel name it. Followed, and entered again in the order that is said, the
 * books are those of a company that never had the cancelled document.
 */
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import { cancelOrder } from 'models/inventory/cancelOrder';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS } from './vatGoods287';

type Any = any;
const [FIFO, AVERAGE] = METHODS as unknown as Any[];
const KINDS = ['tt133', 'household'] as Any[];

/** One document: its letter names it in the tables. */
interface Step {
  id: string;
  k:
    | 'make'
    | 'use'
    | 'both'
    | 'spent'
    | 'sale'
    | 'sold'
    | 'away'
    | 'back'
    | 'note'
    | 'bill'
    | 'x';
  d: number;
  q?: number;
  /** Of a goods return or a debit note: the price of its line. */
  p?: number;
  /** How many are made; else one. */
  n?: number;
  of?: string;
}

const back = (id: string, d: number, q: number, p: number): Step => ({
  ...{ id, k: 'back', d, q, p },
});
const note = (id: string, d: number, q: number, p: number): Step => ({
  ...{ id, k: 'note', d, q, p },
});
const out = (k: Step['k'], id: string, d: number, q: number) => ({
  ...{ id, k, d, q },
});
const BILL: Step = { id: 'I', k: 'bill', d: 1 };

/** Documents that are posted one after the other have their own times. */
const apart = () => new Promise((done) => setTimeout(done, 3));

async function shop(method: Any, kind: Any, lines: number[][], steps: Step[]) {
  const g = (await goods(method, kind)) as Any;
  const { fyo, location } = g;
  const [item, made] = [await g.item(), await g.item()];
  const docs: Record<string, Doc> = {};
  const move = (movementType: string, date: Date, rows: Any[]) =>
    g.post('StockMovement', { movementType, date }, rows);
  const noteOf = async (s: Step) => {
    const doc = withReturnReason((await (docs.I as Any).getReturnDoc()) as Any);
    await doc.set('date', day(`2026-11-0${s.d}`));
    const rows = [...doc.items] as Any[];
    for (const [i, row] of [...rows.entries()].reverse())
      if (Math.round(row.rate.float) !== s.p) await doc.remove('items', i);
    await doc.items[0].set('quantity', -s.q!);
    await doc.sync();
    await doc.submit();
    return doc as Doc;
  };
  const enter = async (s: Step) => {
    const on = `2026-11-0${s.d}`;
    const date = day(on);
    const from = { item, fromLocation: location, quantity: s.q, rate: 1 };
    if (s.k === 'x') await cancel(s.of!);
    else if (s.k === 'bill')
      docs[s.id] = await g.billOf(docs.R, on, { [item]: {} });
    else if (s.k === 'note') docs[s.id] = await noteOf(s);
    else if (s.k === 'back')
      docs[s.id] = await g.sendBack(docs.R, item, on, s.q, s.p);
    else if (s.k === 'sale') docs[s.id] = await g.ship(item, on, s.q);
    // Goods made, and goods that went to the other place before.
    else if (s.k === 'sold') docs[s.id] = await g.ship(made, on, s.q);
    else if (s.k === 'away') docs[s.id] = await g.move(item, on, s.q);
    else if (s.k === 'use')
      docs[s.id] = await move('MaterialIssue', date, [
        { ...from, account: g.acc('6422') },
      ]);
    // Goods made that were issued, not sold.
    else if (s.k === 'spent')
      docs[s.id] = await move('MaterialIssue', date, [
        { ...from, item: made, account: g.acc('6422') },
      ]);
    else if (s.k === 'both')
      docs[s.id] = await move('MaterialIssue', date, [
        { ...from, item: made, account: g.acc('6422') },
        { ...from, account: g.acc('6422') },
      ]);
    else
      docs[s.id] = await move('Manufacture', date, [
        from,
        { item: made, toLocation: location, quantity: s.n ?? 1, rate: 300000 },
      ]);
    await apart();
  };
  const fresh = (id: string) =>
    fyo.doc.getDoc(docs[id].schemaName, docs[id].name, {
      skipDocumentCache: true,
    }) as Promise<Doc>;
  async function cancel(id: string): Promise<string> {
    try {
      await (await fresh(id)).cancel();
      return '';
    } catch (error) {
      return (error as Error).message;
    } finally {
      await apart();
    }
  }
  const idOf = (name: string) =>
    Object.keys(docs).find((id) => docs[id].name === name) ?? name;
  docs.R = await g.receive(
    lines.map(([quantity, rate]) => ({ item, quantity, rate })),
    '2026-11-01'
  );
  await apart();
  for (const s of steps) await enter(s);
  return {
    ...{ fyo, enter, cancel },
    /** The steps before the cancel of `id`, by letter; or why there are none. */
    order: async (id: string): Promise<string> => {
      const found = (await cancelOrder(await fresh(id))) as Any;
      if (found.steps)
        return (found.steps as Any[]).map((s) => idOf(s.name)).join(' ');
      return `${String(found.stop?.by)}: ${String(found.stop?.words)}`;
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
        fields: ['item', 'quantity', 'value'],
      })) as Any[]) {
        add(`${String(e.item)} pieces`, Number(e.quantity));
        add(`${String(e.item)} worth`, Number(e.value));
      }
      return all;
    },
  };
}

const LINES = [
  [4, 80000],
  [3, 200000],
];
const PAPERS = ['back', 'note'];

interface Case {
  what: string;
  lines?: number[][];
  steps: Step[];
  /** The document to cancel, and the steps before that. */
  of: string;
  first: string;
  /** Where the VAT is in the goods' cost: else the note puts nothing. */
  only?: 'household';
}

const MADE = [out('make', 'P', 2, 4), out('sold', 'M', 3, 1)];

/** One of the cheap ones is left after `MADE`. */
const CHEAP = [
  [5, 120000],
  [6, 200000],
];

/** Each has a list before the cancel; what put the value there is on it. */
const GOODS: Case[] = [
  {
    what: 'a goods return after goods made were sold',
    steps: [...MADE, back('B', 4, 5, 120000)],
    ...{ of: 'P', first: 'B M' },
  },
  {
    what: 'a goods return after goods made were used',
    steps: [
      out('make', 'P', 2, 4),
      out('spent', 'W', 3, 1),
      back('B', 4, 5, 120000),
    ],
    ...{ of: 'P', first: 'B W' },
  },
  {
    what: 'a debit note after goods made were sold',
    steps: [BILL, ...MADE, note('N', 4, 5, 120000)],
    ...{ of: 'P', first: 'N M', only: 'household' },
  },
  {
    what: 'two goods returns, the later one first',
    steps: [...MADE, back('B', 4, 2, 120000), back('C', 5, 3, 120000)],
    ...{ of: 'P', first: 'C B M' },
  },
  {
    what: 'an issue that stands beside it',
    steps: [out('use', 'U', 2, 1), ...MADE, back('B', 4, 4, 120000)],
    ...{ of: 'P', first: 'B M' },
  },
  {
    what: 'two issues on the list that took some of both',
    steps: [
      { ...out('make', 'P', 2, 4), n: 2 },
      out('both', 'W', 3, 1),
      out('both', 'V', 4, 1),
      back('B', 5, 4, 120000),
    ],
    ...{ of: 'P', first: 'B V W' },
  },
].map((c) => ({ ...c, lines: CHEAP } as Case));

const NOTES: Case[] = [
  {
    what: 'one goods return after the note',
    steps: [BILL, note('N', 2, 2, 200000), back('B', 3, 1, 80000)],
    ...{ of: 'N', first: 'B' },
  },
  {
    what: 'the cheaper goods on the note',
    steps: [BILL, note('N', 2, 1, 80000), back('B', 3, 1, 200000)],
    ...{ of: 'N', first: 'B' },
  },
  {
    what: 'two goods returns, the later one first',
    steps: [
      BILL,
      note('N', 2, 2, 200000),
      back('B', 3, 1, 80000),
      back('C', 4, 1, 80000),
    ],
    ...{ of: 'N', first: 'C B' },
  },
];

const follow = async (
  t: test.Test,
  { what, lines = LINES, steps, of, first }: Case,
  method: Any,
  kind: Any
) => {
  const name = `${String(method)}, ${String(kind)}, ${what}`;
  const s = await shop(method, kind, lines, steps);
  const before = await s.books();
  const why = await s.cancel(of);
  t.ok(why, `${name}: not cancelled as it is`);
  t.deepEqual(await s.books(), before, `${name}: and nothing changed`);
  t.equal(await s.order(of), first, `${name}: the steps`);
  const ids = first.split(' ');
  for (const id of [...ids, of]) t.equal(await s.cancel(id), '', `- ${id}`);
  const again = steps.filter((x) => ids.includes(x.id) && PAPERS.includes(x.k));
  for (const x of again) await s.enter(x);
  const rest = steps.filter((x) => x.id !== of && !ids.includes(x.id));
  const never = await shop(method, kind, lines, [...rest, ...again]);
  t.deepEqual(await s.books(), await never.books(), `${name}: as if never`);
  return { s, why, never };
};

for (const method of METHODS as unknown as Any[])
  test(`484: the steps name what put a value on the goods (${String(
    method
  )})`, async (t) => {
    for (const kind of KINDS)
      for (const c of GOODS)
        if (!c.only || c.only === kind) await follow(t, c, method, kind);
    await closeAll();
    t.end();
  });

for (const method of METHODS as unknown as Any[])
  test(`485: a debit note, with goods returns after it (${String(
    method
  )})`, async (t) => {
    for (const kind of KINDS)
      for (const c of NOTES) {
        const { s, why, never } = await follow(t, c, method, kind);
        if (method === FIFO)
          t.match(
            why,
            /^Pacioli can't cancel debit note .* Before cancelling anything, check which units on .* Only if those checks pass/
          );
        // The goods returns are entered; now the note, as it says.
        const its = c.steps.find((x) => x.id === c.of)!;
        await s.enter(its);
        await never.enter(its);
        t.deepEqual(await s.books(), await never.books(), 'the note again');
        const whole = await shop(method, kind, LINES, c.steps);
        t.deepEqual(await s.books(), await whole.books(), 'as it was');
      }
    await closeAll();
    t.end();
  });

test('485: what a note may still do', async (t) => {
  const free: [string, number[][], Step[]][] = [
    ['no goods return', LINES, [BILL, note('N', 2, 2, 200000)]],
    [
      'one before the note',
      LINES,
      [BILL, back('B', 2, 1, 80000), note('N', 3, 2, 200000)],
    ],
    [
      'one that is cancelled',
      LINES,
      [
        BILL,
        note('N', 2, 2, 200000),
        back('B', 3, 1, 80000),
        { id: 'X', k: 'x', d: 3, of: 'B' },
      ],
    ],
    [
      'goods of one price',
      [[10, 100000]],
      [BILL, note('N', 2, 2, 100000), back('B', 3, 1, 100000)],
    ],
    [
      'goods of one price, sent back twice',
      [[10, 100000]],
      [
        BILL,
        note('N', 2, 2, 100000),
        back('B', 3, 1, 100000),
        back('C', 4, 1, 100000),
      ],
    ],
  ];
  for (const kind of KINDS)
    for (const [what, lines, steps] of free) {
      const s = await shop(FIFO, kind, lines, steps);
      t.equal(await s.cancel('N'), '', `${String(kind)}: ${what}`);
      const rest = steps.filter((x) => x.id !== 'N');
      const never = await shop(FIFO, kind, lines, rest);
      t.deepEqual(await s.books(), await never.books(), 'as if never');
    }
  await closeAll();
  t.end();
});

test('484: another production stands', async (t) => {
  // Which of the two the value belongs to can't be told.
  const steps = [...MADE, out('make', 'Q', 3, 1), back('B', 4, 4, 120000)];
  const c = { what: 'another production', lines: CHEAP, steps, of: 'P' };
  for (const kind of KINDS) {
    await follow(t, { ...c, first: 'B M' }, AVERAGE, kind);
    // It took goods after the one to cancel: entered again, the goods return
    // would take others.
    const s = await shop(FIFO, kind, CHEAP, steps);
    const before = await s.books();
    t.match(await s.order('P'), /^other: .* found no steps/, String(kind));
    t.ok(await s.cancel('P'), 'not cancelled');
    t.deepEqual(await s.books(), before, 'nothing changed');
  }
  await closeAll();
  t.end();
});

test('484: goods that were there when they went back', async (t) => {
  const steps = [...MADE, back('B', 4, 1, 120000)];
  for (const method of METHODS as unknown as Any[])
    for (const kind of KINDS) {
      const s = await shop(method, kind, CHEAP, steps);
      // At average cost the return moves the difference between the prices.
      const first = method === FIFO ? 'M' : 'B M';
      t.equal(await s.order('P'), first, String(kind));
    }
  await closeAll();
  t.end();
});

test('484: goods returns as before', async (t) => {
  const same: [string, number[][], Step[], string][] = [
    // One cost of all goods: a goods return puts nothing on them.
    ['one price', [[10, 100000]], [...MADE, back('B', 4, 3, 100000)], 'M'],
    ['no goods return', LINES, MADE, 'M'],
    ['one before them', CHEAP, [back('B', 2, 2, 200000), ...MADE], 'M'],
  ];
  for (const method of METHODS as unknown as Any[])
    for (const kind of KINDS)
      for (const [what, lines, steps, first] of same) {
        const s = await shop(method, kind, lines, steps);
        t.equal(await s.order('P'), first, `${String(kind)}: ${what}`);
      }
  await closeAll();
  t.end();
});

test('485: a second goods return, at the price of the note', async (t) => {
  // It is the note's own goods, so the first one would seem free.
  const c: Case = {
    what: 'its own goods last',
    lines: [
      [6, 80000],
      [4, 120000],
    ],
    steps: [
      out('make', 'P', 1, 6),
      BILL,
      note('N', 2, 3, 120000),
      back('B', 3, 1, 80000),
      back('C', 4, 2, 120000),
    ],
    ...{ of: 'N', first: 'C B' },
  };
  for (const kind of KINDS) await follow(t, c, FIFO, kind);
  await closeAll();
  t.end();
});

test('485: a debit note after it, or a step before it', async (t) => {
  // The later note takes over the goods return, so the first would seem free.
  const steps = [
    BILL,
    note('N', 2, 2, 120000),
    back('B', 2, 2, 50000),
    note('O', 2, 2, 50000),
  ];
  const lines = [
    [4, 120000],
    [4, 50000],
  ];
  for (const kind of KINDS) {
    const c = {
      what: 'a later note',
      lines,
      steps,
      of: 'N',
      first: kind === 'household' ? 'O B' : 'B',
    };
    await follow(t, c, FIFO, kind);
  }
  await closeAll();
  t.end();
});

test('485: a debit note before it that waits for its goods', async (t) => {
  // Without the later note the goods return goes to the earlier one.
  const cases: Case[] = [
    {
      what: 'the dearer goods wait',
      lines: [
        [3, 50000],
        [6, 120000],
      ],
      steps: [BILL, note('O', 2, 3, 120000), note('N', 3, 1, 50000)],
      ...{ of: 'N', first: 'B' },
    },
    {
      what: 'some of the cheaper goods wait',
      lines: [
        [5, 80000],
        [4, 200000],
      ],
      steps: [BILL, note('O', 2, 1, 80000), note('N', 3, 3, 80000)],
      ...{ of: 'N', first: 'B' },
    },
  ];
  const after = [back('B', 4, 2, 50000), back('B', 4, 3, 200000)];
  for (const kind of KINDS)
    for (const [i, c] of cases.entries())
      await follow(t, { ...c, steps: [...c.steps, after[i]] }, FIFO, kind);
  await closeAll();
  t.end();
});

test('484: a bill with VAT that counts on the goods return', async (t) => {
  const c: Case = {
    what: 'the bill first',
    lines: CHEAP,
    steps: [...MADE, back('B', 4, 5, 120000), { ...BILL, d: 5 }],
    ...{ of: 'P', first: 'I B M' },
  };
  await follow(t, c, FIFO, 'household');
  await closeAll();
  t.end();
});

test('484: a goods return that has to stay', async (t) => {
  // Entered last, with a date in a month that is closed since.
  for (const kind of KINDS) {
    const steps = [...MADE, back('B', 1, 5, 120000)];
    const s = await shop(FIFO, kind, CHEAP, steps);
    await setPeriodLock(s.fyo, {
      ...{ lockDate: '2026-11-01', approverId: 'owner', approverKind: 'human' },
      reason: 'finished',
    } as Any);
    const before = await s.books();
    t.match(await s.order('P'), /^(other|closed): /);
    t.ok(await s.cancel('P'), 'not cancelled');
    t.deepEqual(await s.books(), before, 'nothing changed');
  }
  await closeAll();
  t.end();
});

test('485: a debit note that has to stay says itself why', async (t) => {
  const s = await shop(FIFO, 'household', LINES, [
    BILL,
    ...MADE.map((x) => ({ ...x, q: 1 })),
    note('N', 4, 2, 200000),
    back('B', 5, 1, 80000),
    out('sale', 'S', 6, 1),
  ]);
  const why = await s.order('P');
  t.match(why, /Cancel nothing\. Ask your accountant/);
  t.notOk(why.includes('found no steps'), 'one answer');
  await closeAll();
  t.end();
});

test('485: no steps are named', async (t) => {
  for (const kind of KINDS) {
    const steps = [BILL, note('N', 2, 2, 200000), back('B', 3, 1, 80000)];
    const sold = await shop(FIFO, kind, LINES, [
      ...steps,
      out('sale', 'S', 4, 1),
    ]);
    const before = await sold.books();
    const why = await sold.cancel('N');
    t.match(why, /Cancel nothing\. Ask your accountant/);
    t.notOk(
      why.includes('Before cancelling'),
      'goods went out after: no steps'
    );
    t.match(await sold.order('N'), /^other: /);
    t.deepEqual(await sold.books(), before, 'nothing changed');
    const shut = await shop(FIFO, kind, LINES, steps);
    await setPeriodLock(shut.fyo, {
      ...{ lockDate: '2026-11-30', approverId: 'owner', approverKind: 'human' },
      reason: 'the month is finished',
    } as Any);
    t.match(await shut.order('N'), /^closed: /);
  }
  await closeAll();
  t.end();
});
