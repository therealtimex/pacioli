/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: goods at two prices go back in several steps. Some go back
 * without a bill, a debit note at their own price comes, its goods go back, and
 * then another debit note. Each document posts what is its own, and nothing
 * stays on goods received, not yet invoiced. Synthetic (shared rule 9).
 */
import test from 'tape';
import { receiptBilling } from 'models/inventory/receiptBilling';
import { NOTE_WAITS_NEED } from 'models/needVersion';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { closeAll } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const P = 'PurchaseReceipt';
const PI = 'PurchaseInvoice';
const K = 1000;

interface Story {
  /** Units and price of each line. */
  lines: number[][];
  /** `bill 2,1`: by line; `free 1@120+1@80`; `note 1@120`; `goods 1`: a note's. */
  steps: string[];
}

const STORIES: Story[] = [
  {
    lines: [
      [2, 100],
      [2, 120],
    ],
    steps: ['bill 2,1', 'free 1@120', 'note 1@120', 'goods 1'],
  },
  {
    lines: [
      [1, 100],
      [2, 120],
    ],
    steps: ['bill 1,1', 'free 1@120', 'note 1@120', 'goods 1'],
  },
  {
    lines: [
      [3, 100],
      [2, 120],
    ],
    steps: ['bill 2,0', 'free 1@100', 'free 2@120', 'note 1@100', 'goods 1'],
  },
];

/** Of the last order, at its end: the stock, how its units count, the version. */
const end: { stock: number; needs?: string; units?: object } = { stock: 0 };

async function run({ lines, steps }: Story, kind: Any, method: Any, off = 0) {
  const g: Any = await goods(method, kind);
  const item = await g.item();
  const { name } = await g.receive(
    lines.map(([quantity, rate]) => ({ item, quantity, rate: rate * K })),
    '2026-11-01'
  );
  const rows = (await g.fyo.doc.getDoc(P, name)).items;
  const bills: { name: string; line: number; price: number }[] = [];
  const notes: string[] = [];
  const submit = async (schemaName: string, draft: string) =>
    (await g.fyo.doc.getDoc(schemaName, draft)).submit();
  const on3389 = async () =>
    Math.round(Number((await g.balances('3389'))['3389'] ?? 0));
  const seen: number[] = [];
  for (const [i, step] of steps.entries()) {
    const date = `2026-11-${String(i + 2).padStart(2, '0')}`;
    const [what, how] = step.split(' ');
    const [units, price] = how.split('@').map(Number);
    if (what === 'bill') {
      const each = how.split(',').map(Number);
      const its = lines.flatMap(([, rate], l) =>
        each[l] ? [{ rate, quantity: each[l] }] : []
      );
      const bill = await g.post(
        PI,
        {
          party: 'NCC',
          date: day(date),
          account: g.acc('331'),
          backReference: name,
        },
        its.map(({ rate, quantity }) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate: rate * K,
          tax: VAT,
          ...(off ? { itemDiscountPercent: off } : {}),
        }))
      );
      its.forEach(({ rate }, l) =>
        bills.push({ name: bill.name, line: l + 1, price: rate })
      );
    } else if (what === 'note') {
      const its = how.split('+').map((l) => l.split('@').map(Number));
      const bill = bills.find((b) => b.price === its[0][1])!;
      const note = await g.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bill.name,
        date,
        returnReason: 'made up',
        lines: its.map(([quantity, at]) => {
          const on = bills.find((b) => b.name === bill.name && b.price === at)!;
          return { item, line: on.line, quantity };
        }),
      });
      await submit(PI, note.name);
      notes.push(note.name);
    } else if (what === 'goods') {
      const { drafts } = await g.write('draft_stock_return_for_note', {
        invoiceType: PI,
        note: notes[units - 1],
        date,
      });
      for (const d of drafts) await submit(P, d.name);
    } else if (what === 'sell') await g.ship(item, date, units);
    else {
      const back = await g.write('draft_stock_return', {
        against: { schemaName: P, name },
        lines: how.split('+').map((its) => {
          const [quantity, at] = its.split('@').map(Number);
          return {
            line: rows[lines.findIndex(([, p]) => p === at)].name,
            quantity,
          };
        }),
        date,
      });
      await submit(P, back.name);
    }
    seen.push(await on3389());
  }
  end.stock = Math.round(Number((await g.balances('1561'))['1561'] ?? 0));
  const [its] = (await receiptBilling(g.fyo, name, '2026-12-31')).values();
  const { unbilled, noted, atNet } = its;
  end.units = { unbilled, noted, atNet };
  const [needs] = await g.fyo.db.getSingleValues({
    fieldname: MIN_APP_VERSION,
    parent: 'SystemSettings',
  });
  end.needs = needs?.value;
  return seen;
}

for (const [kind, off] of [
  ['household', 0],
  ['tt133', 10],
  ['tt133', 0],
] as [string, number][])
  for (const method of METHODS)
    for (const [i, { lines, steps }] of STORIES.entries())
      test(`${kind}, ${method}, ${off}% off, order ${i + 1}`, async (t) => {
        const last = ['note 1@100', 'goods 2'];
        const seen = await run(
          { lines, steps: [...steps, ...last] },
          kind,
          method,
          off
        );
        // At average cost a note for goods billed at one price takes their VAT
        // or discount off the stock at once; the goods then leave without it.
        const isPlain = method === 'MovingAverage' && i === 2;
        const own = kind === 'household' ? 110 : 100 - off;
        const its = isPlain ? 100 : own;
        const [first, note, back] = seen.slice(-3);
        t.equal(first, 0, 'nothing is open after the first two');
        t.equal(note, -its * K, 'the last note waits with its amount');
        t.equal(back, 0, 'and its goods take all of it');
        // The first goods return says that its note waits for none any more.
        // Without VAT or a discount in the goods' cost it has nothing to say.
        if (kind === 'tt133' && !off) return;
        const isOut = !Version.gt(NOTE_WAITS_NEED, RUNNING);
        t.equal(end.needs, isOut ? NOTE_WAITS_NEED : RUNNING, 'the version');
      });

for (const method of METHODS)
  test(`${method}: goods at another price go back before the note's own`, async (t) => {
    const seen = await run(
      {
        lines: [
          [3, 100],
          [2, 120],
        ],
        steps: [
          'bill 2,1',
          'free 1@120',
          'note 1@120',
          'free 1@100',
          'goods 1',
        ],
      },
      'household',
      method
    );
    // No bill was for them: they leave at their price, with nothing of the note.
    t.deepEqual(
      seen,
      [-220, -100, -220, -120, 0].map((n) => n * K)
    );
  });

for (const method of METHODS)
  test(`${method}: goods sold in between, and a last bill`, async (t) => {
    const lines = [
      [5, 100],
      [6, 120],
    ];
    const seen = await run(
      {
        lines,
        steps: [
          'free 3@100',
          'sell 4',
          'bill 1,2',
          'sell 2',
          'note 1@100',
          'goods 1',
          'bill 1,4',
        ],
      },
      'household',
      method
    );
    t.equal(seen.length, 7, 'the last bill posts too');
  });

/**
 * Goods went back without a bill, and one of two debit notes is for goods at
 * their price: it takes them for its own, at the price alone. Its units here
 * are then open, whichever goods go back next. By hand, for a household: the
 * account after each step (thousand), where average cost differs, and the
 * stock at the end.
 */
const MET: (Story & { open: number[]; average?: number[]; stock: number })[] = [
  {
    // The goods of the note that met others are the first to go back.
    lines: [
      [3, 120],
      [3, 80],
    ],
    steps: [
      'free 1@80',
      'bill 1,1',
      'note 1@80',
      'note 1@120',
      'goods 1',
      'goods 2',
      'bill 2,1',
    ],
    open: [-520, -320, -400, -532, -452, -320, 0],
    stock: 352,
  },
  {
    lines: [
      [3, 80],
      [3, 120],
    ],
    steps: [
      'free 1@80',
      'bill 1,1',
      'note 1@80',
      'note 1@120',
      'goods 2',
      'goods 1',
      'bill 1,2',
    ],
    open: [-520, -320, -400, -532, -400, -320, 0],
    stock: 352,
  },
  {
    lines: [
      [1, 100],
      [3, 120],
    ],
    steps: [
      'free 1@120',
      'bill 1,2',
      'note 1@100',
      'goods 1',
      'note 1@120',
      'goods 2',
    ],
    open: [-340, 0, -110, 0, -120, 0],
    average: [-340, 0, -110, 0, -132, 0],
    stock: 132,
  },
  {
    lines: [
      [3, 120],
      [1, 100],
    ],
    steps: [
      'free 1@120',
      'bill 1,1',
      'note 1@100',
      'bill 1,0',
      'goods 1',
      'note 1@120',
      'goods 2',
    ],
    open: [-340, -120, -230, -110, 0, -120, 0],
    average: [-340, -120, -230, -110, 0, -132, 0],
    stock: 132,
  },
  {
    lines: [
      [2, 120],
      [2, 100],
    ],
    steps: ['free 1@100', 'bill 0,1', 'note 1@100', 'goods 1', 'bill 2,0'],
    open: [-340, -240, -340, -240, 0],
    stock: 264,
  },
  {
    lines: [
      [3, 100],
      [1, 90],
    ],
    steps: [
      'free 2@100',
      'bill 1,1',
      'note 1@100',
      'note 1@90',
      'goods 1',
      'goods 2',
    ],
    open: [-190, 0, -100, -199, -99, 0],
    average: [-190, 0, -110, -209, -99, 0],
    stock: 0,
  },
];

for (const method of METHODS)
  for (const [i, { open, average, stock, ...story }] of MET.entries())
    test(`${method}: a note that met goods from before it, ${
      i + 1
    }`, async (t) => {
      const seen = await run(story, 'household', method);
      const own = method === 'MovingAverage' ? average ?? open : open;
      t.deepEqual(
        seen,
        own.map((n) => n * K),
        'each document posts what is its own'
      );
      t.equal(end.stock, stock * K, 'what is left is worth its bill');
    });

/** How the units count for the next paper, for a household. */
const COUNTS: { what: string; story: Story; units: object; open: number }[] = [
  {
    what: 'others go back while a debit note waits: it goes on waiting',
    story: {
      lines: [
        [3, 120],
        [3, 80],
      ],
      steps: ['bill 1,1', 'note 1@120', 'free 1@80'],
    },
    units: { unbilled: 3, noted: 1, atNet: 0 },
    open: -452,
  },
  {
    what: 'the goods of a note that met others: its units here are open',
    story: {
      lines: [
        [3, 120],
        [3, 80],
      ],
      steps: ['free 1@80', 'bill 1,1', 'note 1@80', 'note 1@120', 'goods 1'],
    },
    units: { unbilled: 3, noted: 1, atNet: 0 },
    open: -452,
  },
  {
    what: 'others on one paper, some at the price of a note that waits',
    story: {
      lines: [
        [3, 120],
        [3, 80],
      ],
      steps: [
        'free 1@80',
        'bill 1,1',
        'note 1@80',
        'note 1@120',
        'free 1@80+1@120',
      ],
    },
    units: { unbilled: 3, noted: 0, atNet: 0 },
    open: -320,
  },
];

for (const method of METHODS)
  for (const { what, story, units, open } of COUNTS)
    test(`${method}: ${what}`, async (t) => {
      const seen = await run(story, 'household', method);
      t.equal(seen[seen.length - 1], open * K, 'the account');
      t.deepEqual(end.units, units, 'the units');
    });

/** One paper for both prices, or one for each: the next papers are the same. */
const TOGETHER: {
  lines: number[][];
  first: string[];
  /** One paper, with its lines either way round. */
  one: string[][];
  two: string[];
  last: string[];
}[] = [
  {
    lines: [
      [4, 120],
      [4, 80],
    ],
    first: ['free 1@80', 'bill 1,2', 'note 1@80', 'note 1@120'],
    one: [['free 1@80+1@120'], ['free 1@120+1@80']],
    two: ['free 1@80', 'free 1@120'],
    last: ['bill 3,1'],
  },
  {
    // The goods of both go back billed, and one of the notes met others.
    lines: [
      [3, 100],
      [4, 120],
    ],
    first: ['free 1@100', 'bill 2,2'],
    one: [
      ['note 1@100+1@120', 'goods 1'],
      ['note 1@120+1@100', 'goods 1'],
    ],
    two: ['note 1@100', 'note 1@120', 'goods 1', 'goods 2'],
    last: ['bill 0,2'],
  },
];

for (const method of METHODS)
  for (const [i, { lines, first, one, two, last }] of TOGETHER.entries())
    test(`${method}: both prices on one goods return, ${i + 1}`, async (t) => {
      const ends = [];
      for (const its of [two, ...one]) {
        const steps = [...first, ...its];
        const open = (await run({ lines, steps }, 'household', method)).pop();
        const { units, stock } = end;
        const story = { lines, steps: [...steps, ...last] };
        const then = (await run(story, 'household', method)).pop();
        ends.push({ open, units, stock, then, end: end.stock });
      }
      t.deepEqual(ends[1], ends[0], JSON.stringify(ends[0]));
      t.deepEqual(ends[2], ends[0], 'the other way round');
      t.equal(ends[0].then, 0, 'nothing is open after the last bill');
    });

test('close', closeAll);
