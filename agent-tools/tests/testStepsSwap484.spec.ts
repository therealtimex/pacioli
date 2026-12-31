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
import { CORRECTION_LINK } from 'models/inventory/receiptDiscountCorrection';
import { NoStepsError, SwapsSinceError } from 'models/inventory/standsFirst';
import { cancelOrder } from 'models/inventory/cancelOrder';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { namedSteps, wholeOrder } from '../creditCheck';
import { cancelChecked } from '../tools/invoices';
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
    | 'madeAway'
    | 'sellMade'
    | 'invoice'
    | 'on'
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
  /** A bill with 10 % off. */
  cut?: true;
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
  const [item, made, end] = [await g.item(), await g.item(), await g.item()];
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
      docs[s.id] = await g.billOf(docs.R, on, {
        [item]: s.cut
          ? { setItemDiscountAmount: false, itemDiscountPercent: 10 }
          : {},
      });
    else if (s.k === 'note') docs[s.id] = await noteOf(s);
    else if (s.k === 'back')
      docs[s.id] = await g.sendBack(docs.R, item, on, s.q, s.p);
    else if (s.k === 'sale') docs[s.id] = await g.ship(item, on, s.q);
    // Goods made, and goods that went to the other place before.
    else if (s.k === 'sold') docs[s.id] = await g.ship(made, on, s.q);
    else if (s.k === 'away') docs[s.id] = await g.move(item, on, s.q);
    else if (s.k === 'madeAway') docs[s.id] = await g.move(made, on, s.q);
    else if (s.k === 'sellMade')
      docs[s.id] = await g.post('Shipment', { party: 'KH', date }, [
        { item: made, location, quantity: s.q, rate: 900000 },
      ]);
    else if (s.k === 'invoice') {
      const invoice = (await (docs[s.of!] as Any).getInvoice()) as Any;
      await invoice.set('date', date);
      await invoice.sync();
      await invoice.submit();
      docs[s.id] = invoice;
    }
    // Goods made that others are made from.
    else if (s.k === 'on')
      docs[s.id] = await move('Manufacture', date, [
        { ...from, item: made },
        { item: end, toLocation: location, quantity: 1, rate: 300000 },
      ]);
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
    ...{ fyo, enter, cancel, docs, fresh, acc: g.acc },
    /** What the agent gets when it asks for the cancel: words, and by letter. */
    asked: async (id: string): Promise<{ words: string; first: string }> => {
      const { schemaName, name } = docs[id];
      const error = await invokeAgentTool(fyo, 'request_approval', {
        ...{ schemaName, name, action: 'cancel', agentId: 'agent' },
        ...{ idempotencyKey: `swap-484-${id}`, reason: 'entered by mistake' },
      } as Any).then(
        () => null,
        (e: Any) => e
      );
      const its = (error?.details?.inTheWay ??
        error?.details?.cancelFirst ??
        []) as Any[];
      return {
        words: String(error?.message ?? 'not refused'),
        first: its.map((d) => idOf(d.name)).join(' '),
      };
    },
    /** What cancel_document says, once its cancel was approved. */
    atOnce: async (id: string): Promise<string> =>
      cancelChecked(fyo, await fresh(id)).then(
        () => 'not refused',
        (e: Error) => e.message
      ),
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

test('485: all that goes before a debit note is named at once', async (t) => {
  // The goods return can't go before the other note, whose VAT is where it is.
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
  for (const [kind, first] of [
    ['household', 'O B'],
    ['tt133', 'B'],
  ]) {
    const s = await shop(FIFO, kind, lines, steps);
    const asked = await s.asked('N');
    t.equal(asked.first, first, `${kind}: as data`);
    t.equal(await s.order('N'), first, `${kind}: as its list`);
    const [cancel] = /cancel [^.]* first[^.]*/.exec(asked.words) ?? [''];
    const names = cancel.match(/P(INV|REC)-\d+/g) ?? [];
    t.equal(names.length, first.split(' ').length + 1, `${kind}: ${cancel}`);
    t.ok((await s.atOnce('N')).includes(cancel), `${kind}: the cancel says it`);
    for (const id of [...first.split(' '), 'N'])
      t.equal(await s.cancel(id), '', `${kind}: ${id} can go`);
  }
  // Where one of them has to stay, none is named.
  const s = await shop(FIFO, 'household', lines, [
    ...steps.slice(0, 3),
    { ...note('O', 1, 2, 50000) },
  ]);
  await setPeriodLock(s.fyo, {
    ...{ lockDate: '2026-11-01', approverId: 'owner', approverKind: 'human' },
    reason: 'finished',
  } as Any);
  const asked = await s.asked('N');
  t.equal(asked.first, '', 'no steps as data');
  t.match(asked.words, /Cancel nothing\. Ask your accountant/);
  t.notOk(
    /first, in the order|cancel P\S+ first/.test(asked.words),
    'nor said'
  );
  await closeAll();
  t.end();
});

test('485: all of it too where another check is the first to refuse', async (t) => {
  const DEAR = [
    [5, 200000],
    [4, 80000],
  ];
  const cut: Step = { ...BILL, cut: true };
  const its = [
    {
      ...{ what: 'goods made from it were used', kind: 'tt133' },
      lines: DEAR,
      steps: [
        cut,
        out('sale', 'S', 2, 2),
        { ...out('make', 'P', 2, 4), n: 3 },
        out('madeAway', 'M', 3, 2),
        note('A', 4, 3, 200000),
        note('N', 4, 3, 80000),
        out('on', 'O', 5, 1),
        back('B', 6, 3, 200000),
      ],
      ...{ first: 'B O', isOwn: true },
      alone: /which units went back on goods return PREC-\d+/,
    },
    {
      ...{ what: 'a goods return that went by the note', kind: 'tt133' },
      lines: [
        [3, 120000],
        [6, 80000],
      ],
      steps: [
        BILL,
        { ...out('make', 'P', 2, 5), n: 3 },
        note('N', 3, 1, 120000),
        back('B', 1, 4, 80000),
        note('K', 4, 1, 120000),
        out('on', 'O', 5, 1),
      ],
      ...{ first: 'O K B', isOwn: false },
      alone: /First cancel goods return .* what other goods cost was changed/,
    },
    {
      ...{ what: 'a goods return entered after it', kind: 'household' },
      lines: [
        [6, 120000],
        [4, 200000],
      ],
      steps: [
        BILL,
        { ...out('make', 'P', 2, 4), n: 3 },
        note('N', 2, 5, 120000),
        back('B', 1, 1, 120000),
        note('K', 3, 3, 200000),
      ],
      ...{ first: 'K B', isOwn: false },
      alone:
        /First cancel goods return .* it was entered after this debit note/,
    },
  ];
  for (const { what, kind, lines, steps, first, alone, isOwn } of its) {
    const s = await shop(FIFO, kind, lines, steps);
    const before = await s.books();
    const { words, first: named } = await s.asked('N');
    const ofBill = (await s.asked('I')).words;
    t.match(
      ofBill,
      /would be refused|can't be cancelled|[Ff]irst/,
      'the bill too'
    );
    t.notOk(/debit note \S+ on its own/.test(ofBill), `as before: ${ofBill}`);
    t.equal(named, first, `${what}: as data`);
    t.match(await s.cancel('N'), alone, `${what}: the other check's words`);
    const names = first.split(' ').map((id) => String(s.docs[id].name));
    const all = `cancel ${names.join(', ')} first, in the order shown, then`;
    t.ok(words.includes(all), `${what}: ${words}`);
    // Its own refusal has its own words for both.
    const entered = steps.filter((x) => first.split(' ').includes(x.id));
    const inOrder = entered.map((x) => String(s.docs[x.id].name)).join(', ');
    for (const more of [
      'tax return are filed already',
      `Then re-enter only ${inOrder}, in that order, each with its original date`,
    ])
      t.equal(words.includes(more), !isOwn, `${what}: ${more}`);
    t.ok((await s.atOnce('N')).includes(all), `${what}: the cancel says it`);
    t.deepEqual(await s.books(), before, `${what}: nothing changed`);
    for (const id of [...first.split(' '), 'N'])
      t.equal(await s.cancel(id), '', `${what}: ${id} can go`);
    const again = steps.filter((x) => first.split(' ').includes(x.id));
    for (const x of again) await s.enter(x);
    const never = await shop(FIFO, kind, lines, [
      ...steps.filter((x) => x.id !== 'N' && !again.includes(x)),
      ...again,
    ]);
    t.deepEqual(await s.books(), await never.books(), `${what}: as if never`);
  }
  await closeAll();
  t.end();
});

test('485: with what keeps its cost after all the steps', async (t) => {
  const s = await shop(
    ...([AVERAGE, 'tt133'] as const),
    [
      [5, 200000],
      [4, 80000],
    ],
    [
      { ...BILL, cut: true },
      out('sale', 'S', 2, 2),
      { ...out('make', 'P', 2, 4), n: 3 },
      note('A', 4, 3, 200000),
      note('N', 4, 3, 80000),
      out('madeAway', 'Y', 5, 2),
      out('sellMade', 'Z', 5, 1),
      { id: 'ZI', k: 'invoice', d: 5, of: 'Z' },
      back('B', 6, 3, 200000),
    ]
  );
  const { words, first } = await s.asked('N');
  t.equal(first, 'B Y', 'the steps');
  const its = `Shipment ${String(s.docs.Z.name)} was invoiced`;
  t.ok(words.includes(`1 more keeps its cost in any case: ${its}`), words);
  for (const id of ['B', 'Y', 'N']) t.equal(await s.cancel(id), '', id);
  await closeAll();
  t.end();
});

test('485: the order that was worked out is said', async (t) => {
  const s = await shop(FIFO, 'household', LINES, [
    BILL,
    note('N', 2, 2, 200000),
    back('B', 3, 1, 80000),
    back('C', 4, 1, 80000),
  ]);
  const item = { schemaName: 'PurchaseInvoice', name: String(s.docs.N.name) };
  const own = await ((await s.fresh('N')) as Any).assertNothingStands().then(
    () => null,
    (e: Any) => e
  );
  t.ok(own instanceof SwapsSinceError, 'its own refusal');
  const { note: name, why, first } = own as SwapsSinceError;
  t.equal(first.length, 2, 'two goods returns');
  t.equal(await wholeOrder(s.fyo, item, own), own, 'the same: as it is');
  // As if its own check had them in an order that can't be followed, or more.
  for (const other of [[...first].reverse(), [...first, first[0]]]) {
    const got = (await wholeOrder(
      s.fyo,
      item,
      new SwapsSinceError(name, why, 'in another order', other)
    )) as SwapsSinceError;
    t.deepEqual(got.first, first, `${other.length}: the order that works`);
    t.equal(got.message, own.message, `${other.length}: and in its words`);
  }
  for (const id of ['C', 'B', 'N']) t.equal(await s.cancel(id), '', id);
  await closeAll();
  t.end();
});

test('484: nor an order that is quoted from another refusal', async (t) => {
  for (const how of ['settles', 'corrects']) {
    const s = await shop(FIFO, 'household', LINES, [
      out('use', 'U', 1, 2),
      { ...BILL, d: 2 },
    ]);
    const { fyo, acc } = s;
    const bill = String(s.docs.I.name);
    const entry = fyo.doc.getNewDoc('JournalEntry', {
      ...{ entryType: 'Journal Entry', date: day('2026-11-03') },
    }) as Any;
    const amount = (await s.fresh('I')).get('outstandingAmount') as Any;
    const of =
      how === 'settles'
        ? { referenceType: 'PurchaseInvoice', referenceName: bill }
        : {};
    const party = s.docs.I.get('party');
    await entry.append('accounts', {
      ...{ account: acc('331'), party, debit: amount, credit: fyo.pesa(0) },
      ...of,
    });
    await entry.append('accounts', {
      ...{ account: acc('1111'), debit: fyo.pesa(0), credit: amount },
    });
    await entry.sync();
    await entry.submit();
    // One that corrects the bill's discount is known by this link alone.
    if (how === 'corrects')
      await fyo.db.update('JournalEntry', {
        ...{ name: entry.name, [CORRECTION_LINK]: bill },
      });
    const own = await s.cancel('I');
    t.match(own, /[Cc]ancel that entry first/, `${how}: the bill says so`);
    const { words, first } = await s.asked('U');
    if (how === 'settles') {
      // That one is said as a payment is, and can be followed.
      t.match(words, /is paid: cancel JV-\d+ first/, how);
      t.notOk(words.includes('found no steps'), words);
      await entry.cancel();
      t.equal(await s.cancel('I'), '', 'then the bill');
      t.equal(await s.cancel('U'), '', 'then the issue');
      await closeAll();
      continue;
    }
    t.match(words, /Pacioli found no steps .* Ask your accountant/, how);
    t.notOk(/cancel [^.]* first|first cancel/i.test(words), words);
    t.equal(first, '', `${how}: nor as data`);
    await closeAll();
  }
  t.end();
});

test('484: no order in a refusal that has no steps', async (t) => {
  const steps = [
    BILL,
    out('use', 'U', 2, 3),
    note('N', 2, 4, 50000),
    out('use', 'V', 2, 1),
    back('B', 2, 2, 50000),
    out('sale', 'S', 2, 3),
  ];
  const lines = [
    [4, 50000],
    [6, 95000],
  ];
  const s = await shop(FIFO, 'household', lines, steps);
  const before = await s.books();
  const { words, first } = await s.asked('U');
  t.match(words, /Pacioli found no steps .* Ask your accountant/);
  t.notOk(/first cancel/i.test(words), words);
  t.equal(first, '', 'nor as data');
  const error = await (await s.fresh('U')).cancel().then(
    () => null,
    (e: Any) => e
  );
  t.ok(error instanceof NoStepsError, 'not cancelled');
  t.deepEqual(namedSteps(error), { first: [], isAll: true }, 'none to name');
  // Who works out a list still needs to know what stands in the way.
  t.equal(
    (error as NoStepsError).first.map((d) => d.name).join(' '),
    String(s.docs.N.name),
    'the error keeps it'
  );
  t.deepEqual(await s.books(), before, 'nothing changed');
  await closeAll();
  t.end();
});
