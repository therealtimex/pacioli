/**
 * Issue 489: goods go back to a supplier, first in, first out, from a receipt
 * with several prices. After some orders of documents the return posts another
 * amount to goods received, not yet invoiced, than its units at the prices it
 * states. The approval names both amounts, for a draft that does, and for no
 * other. The amounts themselves stay as they were. Synthetic.
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { withReceiptDiscount } from '../approvalReceiptDiscount';
import { describeBatch, getBatch } from '../batches';
import { approvalRead } from '../approvalRead';
import { getApproval } from '../approvals';
import { approvalMark } from '../notesShown';
import { closeAll } from './vatCompany287';
import type { Any } from './vatCompany287';
import { day as dateOf, goods, VAT } from './vatGoods287';

const P = 'PurchaseReceipt';
const K = 1000;
/** Units at a price, in thousands. */
type Line = [quantity: number, rate: number];
type Step =
  | [how: 'issue' | 'ship' | 'move', day: number, quantity: number]
  /** The document of that step, counted from 0. */
  | [how: 'cancel', step: number]
  | [how: 'bill', day: number]
  /** A debit note, for units at that price of the bill. */
  | [how: 'note', day: number, quantity: number, rate: number]
  /** `posts`: what is on 3389, where it isn't its units at their price. */
  | [
      how: 'back',
      day: number,
      quantity: number,
      rate: number,
      posts?: number,
      /** The step of the debit note that it is made from. */
      note?: number
    ];
interface Book {
  name: string;
  lines: Line[];
  more?: Line[];
  steps: Step[];
  kind?: 'household';
  method?: 'MovingAverage';
  /** What is on 3389 at the end; a return beside its price can be right. */
  ends?: number;
  /** Those returns, by their step: silent, though not at their price. */
  silent?: number[];
}

const next = () => new Promise((done) => setTimeout(done, 4));
const on = (day: number) => `2026-11-${String(day).padStart(2, '0')}`;

async function shop(
  kind: 'tt133' | 'household' = 'tt133',
  method: 'FIFO' | 'MovingAverage' = 'FIFO'
) {
  const g = await goods(method, kind);
  const { fyo, location } = g;
  const receive = async (lines: { item: string; its: Line[] }[]) => {
    const lot = await g.receive(
      lines.flatMap(({ item, its }) =>
        its.map(([quantity, rate]) => ({ item, quantity, rate: rate * K }))
      ),
      on(1)
    );
    await next();
    return lot;
  };
  const draft = async (
    lot: Doc,
    day: number,
    lines: [item: string, quantity: number, rate: number][],
    note?: string
  ) => {
    const doc = fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: dateOf(on(day)),
      returnAgainst: lot.name,
      ...(note ? { backReference: note } : {}),
    });
    for (const [item, quantity, rate] of lines)
      await doc.append('items', {
        item,
        location,
        quantity: -quantity,
        rate: rate * K,
      });
    await doc.sync();
    return String(doc.name);
  };
  const says = async (name: string) =>
    (await withReceiptDiscount(fyo, { schemaName: P, name })).returnPrice;
  const load = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  const posted = async (name: string) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: name },
      })) as Record<string, string>[]
    )
      .filter((e) => e.account.startsWith('3389'))
      .reduce((a, e) => a + Number(e.debit) - Number(e.credit), 0) / K;
  return { g, fyo, receive, draft, says, load, posted };
}
type Shop = Awaited<ReturnType<typeof shop>>;

/** The steps, each return with its note held against what it then posts. */
async function play(t: test.Test, c: Shop, book: Book) {
  const { g, fyo } = c;
  const item = await g.item();
  const lot = await c.receive([{ item, its: book.lines }]);
  if (book.more) await c.receive([{ item, its: book.more }]);
  const docs: (Doc | null)[] = [];
  let bill: Any;
  for (const [n, step] of book.steps.entries()) {
    let doc: Doc | null = null;
    if (step[0] === 'cancel') {
      const { schemaName, name } = docs[step[1]]!;
      await (await c.load(schemaName, name!)).cancel();
    } else if (step[0] === 'bill')
      doc = bill = await g.billOf(lot, on(step[1]), { [item]: { tax: VAT } });
    else if (step[0] === 'note') {
      const [, day, quantity, rate] = step;
      const note = withReturnReason((await bill.getReturnDoc()) as Any) as Any;
      await note.set('date', dateOf(on(day)));
      for (let i = note.items.length - 1; i >= 0; i--)
        if (Math.abs(note.items[i].rate.float - rate * K) > 1)
          await note.remove('items', i);
      await note.items[0].set('quantity', -quantity);
      await note.sync();
      await note.submit();
      doc = note as Doc;
    } else if (step[0] === 'back') {
      const [, day, quantity, rate, posts = quantity * rate, of] = step;
      const from = of === undefined ? undefined : docs[of]!.name;
      const name = await c.draft(lot, day, [[item, quantity, rate]], from);
      const note = await c.says(name);
      const what = `${book.name}: ${quantity} at ${rate}`;
      if (posts === quantity * rate || book.silent?.includes(n))
        t.equal(note, undefined, `${what}: none`);
      else
        t.deepEqual(
          note?.map((r) => [r.item, r.account.slice(0, 4), r.posts, r.atPrice]),
          [[item, '3389', `${posts * K}.00`, `${quantity * rate * K}.00`]],
          `${what}: both amounts`
        );
      doc = await c.load(P, name);
      await doc.submit();
      if (book.kind !== 'household')
        t.equal(await c.posted(name), posts, `${what}: what it posts`);
      t.equal(await c.says(name), undefined, `${what}: a draft's only`);
    } else doc = await g[step[0]](item, on(step[1]), step[2]);
    docs.push(doc);
    await next();
  }
  if (book.ends === undefined) return;
  const all = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
  })) as Record<string, string>[];
  const left = all
    .filter((e) => e.account.startsWith('3389'))
    .reduce((a, e) => a + Number(e.debit) - Number(e.credit), 0);
  t.equal(left / K, book.ends, `${book.name}: what is left on 3389`);
}

const TWO: Line[] = [
  [4, 80],
  [2, 120],
];
const DEAR: Line[] = [
  [3, 200],
  [4, 50],
];
/** 1 goes back at one price and is credited at the other; then 2 more. */
const otherNote = (at: number, credited: number, posts: number): Book => ({
  name: `1 at ${at} back, credited at ${credited}`,
  lines: [
    [at === 80 ? 3 : 2, 80],
    [at === 80 ? 2 : 3, 200],
  ],
  steps: [
    ['bill', 2],
    ['back', 3, 1, at],
    ['note', 4, 1, credited],
    // Right, beside its price: the supplier credits 1 of each for them.
    ['back', 5, 2, credited, posts],
    ['note', 6, 1, 80],
    ['note', 6, 1, 200],
  ],
  silent: [3],
  ends: 0,
});
const BOOKS: Book[] = [
  otherNote(80, 200, 280),
  otherNote(200, 80, 280),
  {
    name: 'credited at the price that goes back later',
    lines: [
      [3, 200],
      [1, 80],
    ],
    steps: [
      ['bill', 2],
      ['back', 3, 1, 200],
      ['note', 4, 1, 200],
      ['back', 5, 1, 80],
      ['note', 6, 1, 200],
      ['back', 7, 1, 200],
      ['back', 8, 1, 200, 80],
      ['note', 9, 1, 80],
      ['note', 9, 1, 200],
    ],
    silent: [6],
    ends: 0,
  },
  {
    // The debit note is matched to the goods at 200, which are back already.
    name: 'made from its debit note, others not credited yet',
    lines: [
      [2, 50],
      [3, 120],
      [2, 200],
    ],
    steps: [
      ['bill', 2],
      ['back', 3, 2, 200],
      ['note', 4, 2, 50],
      ['back', 5, 2, 50, 400, 2],
      ['note', 6, 2, 200],
    ],
    silent: [3],
    ends: 0,
  },
  {
    name: 'the debit note first, the return without a link to it',
    lines: TWO,
    steps: [
      ['bill', 2],
      ['note', 3, 1, 120],
      // Matched to that note; then the other one to the other.
      ['back', 4, 1, 80, 120],
      ['note', 5, 1, 80],
      ['back', 6, 1, 120, 80],
    ],
    silent: [2, 4],
    ends: 0,
  },
  {
    name: 'a debit note, a typed return at the other price, and no more notes',
    lines: [
      [1, 120],
      [2, 80],
    ],
    steps: [
      ['bill', 2],
      ['note', 3, 1, 80],
      ['back', 4, 1, 120, 80],
      ['back', 5, 2, 80, 200],
      ['note', 6, 1, 120],
      ['note', 6, 1, 80],
    ],
    silent: [2, 3],
    ends: 0,
  },
  {
    name: 'a second wrong return after a first, no debit note yet',
    lines: [
      [3, 200],
      [4, 50],
    ],
    steps: [
      ['issue', 8, 2],
      ['issue', 8, 1],
      ['bill', 9],
      ['back', 10, 1, 200],
      ['cancel', 1],
      ['back', 11, 1, 200, 350],
      ['cancel', 0],
      ['back', 12, 1, 200],
    ],
  },
  {
    name: 'the same, with a use cancelled between',
    lines: TWO,
    steps: [
      ['issue', 8, 4],
      ['bill', 9],
      ['note', 10, 2, 80],
      ['back', 10, 2, 80],
      ['cancel', 0],
      ['note', 12, 1, 120],
      ['back', 12, 1, 120, 80],
    ],
    // Off, but it can't be told from the one above.
    silent: [6],
    ends: -40,
  },
  {
    name: 'credited at its price, then wrong',
    lines: TWO,
    steps: [
      ['issue', 8, 4],
      ['bill', 9],
      ['back', 10, 2, 80],
      ['note', 10, 2, 80],
      ['cancel', 0],
      ['back', 12, 1, 120, 80],
      ['note', 12, 1, 120],
    ],
    // 120 credited, 80 debited.
    ends: -40,
  },
  ...(['issue', 'ship', 'move'] as const).map(
    (how): Book => ({
      name: `${how} cancelled between`,
      lines: TWO,
      steps: [
        [how, 8, 4],
        ['back', 10, 2, 80],
        ['cancel', 0],
        ['back', 12, 1, 120, 80],
      ],
    })
  ),
  {
    name: 'too much',
    lines: DEAR,
    steps: [
      ['issue', 9, 2],
      ['issue', 9, 1],
      ['back', 10, 1, 200],
      ['cancel', 0],
      ['back', 12, 2, 200, 550],
    ],
  },
  {
    name: 'on the other side',
    lines: [
      [3, 50],
      [4, 200],
    ],
    steps: [
      ['issue', 9, 2],
      ['issue', 9, 1],
      ['back', 10, 1, 50],
      ['cancel', 0],
      ['back', 12, 2, 50, -50],
    ],
  },
  {
    name: 'nothing at all',
    lines: [
      [3, 50],
      [4, 150],
    ],
    steps: [
      ['issue', 9, 2],
      ['issue', 9, 1],
      ['back', 10, 1, 50],
      ['cancel', 0],
      ['back', 12, 2, 50, 0],
    ],
  },
  {
    name: 'billed, VAT deducted',
    lines: TWO,
    steps: [
      ['issue', 8, 4],
      ['bill', 9],
      ['back', 10, 2, 80],
      ['cancel', 0],
      ['back', 12, 1, 120, 80],
    ],
  },
  {
    name: 'B, a second receipt, dated before',
    lines: [
      [3, 200],
      [1, 120],
    ],
    more: [[4, 95]],
    steps: [
      ['issue', 8, 1],
      ['back', 10, 3, 200],
      ['cancel', 0],
      ['back', 6, 1, 120],
    ],
  },
  {
    name: 'A, a second receipt, dated after',
    lines: [
      [3, 200],
      [1, 120],
    ],
    more: [[4, 95]],
    steps: [
      ['issue', 8, 1],
      ['back', 10, 3, 200],
      ['cancel', 0],
      ['back', 12, 1, 120, 200],
    ],
  },
  {
    name: 'D, the unit has moved',
    lines: [
      [2, 80],
      [1, 120],
      [4, 105],
    ],
    steps: [
      ['ship', 9, 2],
      ['back', 10, 1, 80],
      ['cancel', 0],
      ['move', 11, 1],
      ['back', 14, 1, 120],
    ],
  },
  {
    name: 'F, everything goes back',
    lines: [
      [1, 105],
      [4, 50],
    ],
    steps: [
      ['issue', 8, 4],
      ['back', 10, 1, 105],
      ['cancel', 0],
      ['back', 12, 1, 50, 105],
      ['back', 13, 3, 50],
    ],
  },
  {
    name: 'nothing cancelled',
    lines: TWO,
    steps: [
      ['issue', 8, 3],
      ['back', 10, 2, 80],
      ['back', 12, 1, 120],
    ],
  },
  {
    name: 'never used',
    lines: TWO,
    steps: [
      ['back', 10, 2, 80],
      ['back', 12, 1, 120],
    ],
  },
  {
    name: 'VAT in the cost',
    kind: 'household',
    lines: TWO,
    steps: [
      ['issue', 8, 4],
      ['bill', 9],
      ['back', 10, 2, 80],
    ],
  },
  {
    name: 'average cost',
    method: 'MovingAverage',
    lines: TWO,
    steps: [
      ['issue', 8, 4],
      ['back', 10, 2, 80],
    ],
  },
];

for (const book of BOOKS)
  test(`issue 489: ${book.name}`, async (t) => {
    await play(t, await shop(book.kind, book.method), book);
    await closeAll();
    t.end();
  });

/** Two goods on one receipt, each as in TWO, one short; ready for a return. */
async function twoGoods(c: Shop) {
  const items = [await c.g.item(), await c.g.item()];
  const [first] = items;
  const lot = await c.receive(items.map((item) => ({ item, its: TWO })));
  const used = await c.g.issue(first, on(8), 4);
  await next();
  const back = await c.draft(lot, 10, [[first, 2, 80]]);
  await (await c.load(P, back)).submit();
  await next();
  await (await c.load('StockMovement', used.name!)).cancel();
  await next();
  return { lot, items };
}

test('issue 489: of several goods only the one that is off', async (t) => {
  const c = await shop();
  const { lot, items } = await twoGoods(c);
  const name = await c.draft(lot, 12, [
    [items[1], 1, 120],
    [items[0], 1, 120],
  ]);
  const note = await c.says(name);
  t.deepEqual(
    note?.map((r) => r.item),
    [items[0]],
    'the first one'
  );
  await closeAll();
  t.end();
});

test('issue 489: too much on one and too little on the other', async (t) => {
  const c = await shop();
  const [low, high] = [await c.g.item(), await c.g.item()];
  const its = (...lines: Line[]) => lines;
  const lot = await c.receive([
    { item: low, its: its([4, 80], [2, 160]) },
    { item: high, its: its([3, 200], [1, 120]) },
  ]);
  const used = [
    await c.g.issue(low, on(8), 4),
    await c.g.issue(high, on(8), 1),
  ];
  await next();
  const back = await c.draft(lot, 10, [
    [low, 2, 80],
    [high, 3, 200],
  ]);
  await (await c.load(P, back)).submit();
  await next();
  for (const { name } of used) {
    await (await c.load('StockMovement', name!)).cancel();
    await next();
  }
  const name = await c.draft(lot, 12, [
    [low, 1, 160],
    [high, 1, 120],
  ]);
  const note = await c.says(name);
  t.deepEqual(
    note?.map((r) => [r.item, r.posts, r.atPrice]),
    [
      [low, '80000.00', '160000.00'],
      [high, '200000.00', '120000.00'],
    ],
    'each of them'
  );
  await (await c.load(P, name)).submit();
  t.equal(await c.posted(name), 280, 'together the account is right');
  await closeAll();
  t.end();
});

test('issue 489: the approval has the note, and it counts', async (t) => {
  const c = await shop();
  const { lot, items } = await twoGoods(c);
  const name = await c.draft(lot, 12, [[items[0], 1, 120]]);
  const { approval } = await c.g.write('request_approval', {
    schemaName: P,
    name,
  });
  const view = (await approvalRead(
    c.fyo,
    (await getApproval(c.fyo, approval.id))!
  )) as Any;
  t.equal(view.returnPrice?.[0].posts, '80000.00', 'beside the posting');
  t.notOk(JSON.stringify(view.posting).includes('atPrice'), 'not in it');
  t.ok(
    approvalMark(view as Any).fields?.includes('returnPrice'),
    'an approval is given on it'
  );
  await closeAll();
  t.end();
});

test('issue 489: goods by weight, whose bill rounds each line', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const lot = await c.g.receive(
    [
      { item, quantity: 0.666, rate: 120007 },
      { item, quantity: 0.999, rate: 33333 },
      { item, quantity: 1.332, rate: 80011 },
    ],
    on(1)
  );
  await next();
  const used = await c.g.issue(item, on(2), 0.666);
  await next();
  await c.g.billOf(lot, on(3), { [item]: { tax: VAT } });
  await next();
  const first = await c.draft(lot, 4, [[item, 0.333, 120.007]]);
  await (await c.load(P, first)).submit();
  await next();
  await (await c.load('StockMovement', used.name!)).cancel();
  await next();
  const name = await c.draft(lot, 5, [[item, 0.333, 33.333]]);
  const [row] = (await c.says(name)) ?? [];
  await (await c.load(P, name)).submit();
  t.equal(row?.atPrice, '11100.00', 'its units at the price');
  t.equal(Number(row?.posts), (await c.posted(name)) * K, 'what it posts');
  t.ok(Number(row?.posts) > 30000, `the dearer price: ${row?.posts}`);
  await closeAll();
  t.end();
});

test('issue 489: a return for its own debit note', async (t) => {
  const c = await shop();
  const item = await c.g.item();
  const lot = await c.receive([{ item, its: TWO }]);
  const used = await c.g.issue(item, on(8), 4);
  await next();
  const bill = (await c.g.billOf(lot, on(9), {
    [item]: { tax: VAT },
  })) as Any;
  await next();
  const goesBack = async (day: number, quantity: number, line: number) => {
    const note = withReturnReason((await bill.getReturnDoc()) as Any) as Any;
    await note.set('date', dateOf(on(day)));
    for (let i = note.items.length - 1; i >= 0; i--)
      if (note.items[i].rate.float !== TWO[line][1] * K)
        await note.remove('items', i);
    await note.items[0].set('quantity', -quantity);
    await note.sync();
    await note.submit();
    await next();
    const { drafts } = await c.g.write('draft_stock_return_for_note', {
      invoiceType: 'PurchaseInvoice',
      note: note.name,
    });
    return String(drafts[0].name);
  };
  const first = await goesBack(10, 2, 0);
  t.equal(await c.says(first), undefined, 'the first is right');
  await (await c.load(P, first)).submit();
  await next();
  await (await c.load('StockMovement', used.name!)).cancel();
  await next();
  const second = await goesBack(12, 1, 1);
  t.deepEqual(
    (await c.says(second))?.map((r) => [r.posts, r.atPrice]),
    [['80000.00', '120000.00']],
    'the second says both'
  );
  await closeAll();
  t.end();
});

test('issue 489: two returns in one batch', async (t) => {
  const c = await shop();
  const { lot, items } = await twoGoods(c);
  const names = [
    await c.draft(lot, 12, [[items[0], 1, 120]]),
    await c.draft(lot, 13, [[items[0], 1, 120]]),
  ];
  const { batch } = await c.g.write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: P, name })),
  });
  const view = (await describeBatch(c.fyo, (await getBatch(c.fyo, batch.id))!, {
    items: true,
    checkCurrent: true,
    costsNothing: true,
  })) as Any;
  const said = view.items.map((i: Any) => i.returnPrice?.[0].posts);
  const did: (string | undefined)[] = [];
  for (const name of names) {
    await (await c.load(P, name)).submit();
    await next();
    const posts = (await c.posted(name)) * K;
    did.push(posts === 120 * K ? undefined : `${posts}.00`);
  }
  t.deepEqual(said, did, 'each says what it then posts');
  t.ok(did[0], 'the first is off');
  await closeAll();
  t.end();
});
