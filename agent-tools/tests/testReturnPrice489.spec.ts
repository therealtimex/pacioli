/**
 * Issue 489: goods go back to a supplier, first in, first out, from a receipt
 * with several prices. After some orders of documents the return posts another
 * amount to goods received, not yet invoiced, than its units at the prices it
 * states. The approval names both amounts, for a draft that does, and for no
 * other. The amounts themselves stay as they were. Synthetic.
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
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
  /** `posts`: what is on 3389, where it isn't its units at their price. */
  | [how: 'back', day: number, quantity: number, rate: number, posts?: number];
interface Book {
  name: string;
  lines: Line[];
  more?: Line[];
  steps: Step[];
  kind?: 'household';
  method?: 'MovingAverage';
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
    lines: [item: string, quantity: number, rate: number][]
  ) => {
    const doc = fyo.doc.getNewDoc(P, {
      party: 'NCC',
      date: dateOf(on(day)),
      returnAgainst: lot.name,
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
  for (const step of book.steps) {
    let doc: Doc | null = null;
    if (step[0] === 'cancel') {
      const { schemaName, name } = docs[step[1]]!;
      await (await c.load(schemaName, name!)).cancel();
    } else if (step[0] === 'bill')
      doc = await g.billOf(lot, on(step[1]), { [item]: { tax: VAT } });
    else if (step[0] === 'back') {
      const [, day, quantity, rate, posts = quantity * rate] = step;
      const name = await c.draft(lot, day, [[item, quantity, rate]]);
      const note = await c.says(name);
      const what = `${book.name}: ${quantity} at ${rate}`;
      if (posts === quantity * rate) t.equal(note, undefined, `${what}: none`);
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
  void fyo;
}

const TWO: Line[] = [
  [4, 80],
  [2, 120],
];
const DEAR: Line[] = [
  [3, 200],
  [4, 50],
];
const BOOKS: Book[] = [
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
