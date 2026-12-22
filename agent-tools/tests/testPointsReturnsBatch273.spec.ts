/**
 * Issue 273, in a batch: a batch's earlier returns of a points sale count as
 * posted for the later ones, and for nothing outside the batch.
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  documentContentOf,
  getApproval,
  loadProjected,
  planReturn,
} from '../approvals';
import { describeBatch, getBatch, getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import {
  asBefore273,
  books,
  gate,
  inOrder,
  pages,
  signed,
  threeUnits,
  why,
} from './pointsBooks';
import type { Books } from './pointsBooks';
import { closingTest as test } from './returnsWithin';
import type { Any } from './returnsWithin';

const figuresOf = (back: Any) => [
  -Number(back.money),
  back.points,
  Number(back.value),
];
/** Asked for by an agent, which posts each document itself. */
const askAsAgent = async (b: Books, names: string[]) =>
  (
    (await b.write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
    })) as Any
  ).batch as Any;
const signedIn = async (b: Books, id: string) =>
  (await getBatchItems(b.fyo, id)).map((i) => signed(i.snapshot));

for (const country of ['United States', 'Vietnam'])
  test(`issue 273: ${country}, three returns of one sale in one batch`, async (t) => {
    const b = await books(country);
    const g = gate(b);
    const page = pages(b);
    const { sale, names } = await threeUnits(b, 3);
    const id = await g.askBatch(names);
    t.deepEqual(await signedIn(b, id), inOrder(b), 'each after the one before');
    const { batch } = await page.open(id);
    t.deepEqual(
      batch.items.map((i: Any) => figuresOf(i.pointsBack)),
      inOrder(b),
      'each has its card, with what was signed'
    );
    t.deepEqual(
      batch.items.map(
        (i: Any) => i.pointsBack.drafted && figuresOf(i.pointsBack.drafted)
      ),
      [undefined, inOrder(b)[0], undefined],
      'and only the second says it was drafted otherwise'
    );
    t.notOk(
      batch.items.some((i: Any) => i.pointsBack.now || i.pointsBack.stays),
      'nothing changed since, and nothing stays with the sale'
    );
    await g.decideBatch(id);
    const { result } = await g.postBatch(id);
    t.notOk(result.stoppedAt, 'the batch posts whole');
    for (const [i, name] of names.entries())
      t.deepEqual(
        await g.figures(name),
        { posted: true, of: inOrder(b)[i] },
        `${name} posts what was signed`
      );
    t.deepEqual(
      [...(await b.ledger([sale.name, ...names]))].filter(([, net]) => net),
      [],
      'every account is back where it was'
    );
    await b.fyo.close();
    t.end();
  });

test('issue 273: two tax rates on one account keep their rates', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  let moved = 0;
  for (const [points, a, other] of [
    [3, 7.77, 13.31],
    [5, 21.13, 8.09],
    [7, 33.37, 19.99],
    [2, 11.11, 27.43],
  ]) {
    const sale = await b.sell(await b.customer(5000), points, [
      b.line(3, { rate: b.fyo.pesa(a), tax: 'T10' }),
      b.line(3, { item: 'B', rate: b.fyo.pesa(other), tax: 'T5' }),
    ]);
    const names: string[] = [];
    for (let i = 0; i < 3; i++)
      names.push((await b.draft(sale, [1, 1])).name as string);
    const id = await g.askBatch(names);
    const check = async (when: string) => {
      const { batch } = await page.open(id);
      for (const item of batch.items as Any[]) {
        const [row, ...more] = item.taxRates as Any[];
        t.deepEqual(
          [row.rates?.map((r: Any) => r.rate), more.length],
          [[5, 10], 0],
          `${when}: ${String(item.name)} says both rates`
        );
        const { taxes } = documentContentOf(item.snapshot) as Any;
        const sum = (rows: Any[]) =>
          rows.reduce((a, r) => a + Math.round(Number(r.amount) * 100), 0);
        t.equal(
          sum(row.rates ?? []),
          sum(taxes),
          'their tax is what is signed'
        );
        if (item.pointsBack.drafted) moved++;
      }
    };
    await check('asked for');
    await g.decideBatch(id);
    await g.postBatch(id);
    await check('posted');
  }
  t.ok(moved > 0, `with figures worked out again: ${moved}`);
  await b.fyo.close();
  t.end();
});

test('issue 273: the batch’s first return doesn’t post', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const load = async (name: string) => {
    b.fyo.doc.removeFromCache('SalesInvoice', name);
    return (await b.fyo.doc.getDoc('SalesInvoice', name)) as Any;
  };
  const cases: [string, (name: string) => Promise<unknown>][] = [
    ['discarded', async (name) => (await load(name)).delete()],
    [
      'changed',
      async (name) =>
        (await load(name)).setAndSync('date', new Date('2026-03-22')),
    ],
    [
      'posted, then cancelled',
      async (name) => {
        await g.post(name);
        await (await load(name)).cancel();
      },
    ],
  ];
  for (const [said, happens] of cases) {
    const { names } = await threeUnits(b);
    const { id } = await askAsAgent(b, names);
    await g.decideBatch(id);
    await happens(names[0]);
    t.ok(
      (await why(() => g.post(names[1]))).length,
      `${said}: the second is refused`
    );
    t.notOk((await g.figures(names[1])).posted, `${said}: nothing posted`);
    const again = await g.ask(names[1]);
    await g.decide(again);
    await g.post(names[1]);
    t.deepEqual(
      (await g.figures(names[1])).of,
      inOrder(b)[0],
      `${said}: asked for again, it posts as the first of the sale`
    );
  }

  const rejected = await threeUnits(b);
  const { id: no } = await askAsAgent(b, rejected.names);
  await pages(b).decide(no, 'human', 'reject');
  for (const name of rejected.names)
    t.ok((await why(() => g.post(name))).length, 'rejected: neither posts');

  // Posted on its own under the batch: it is posted, so the second's hold.
  const alone = await threeUnits(b);
  const { id } = await askAsAgent(b, alone.names);
  await g.decideBatch(id);
  t.ok(
    (await why(() => g.post(alone.names[1]))).length,
    'out of turn: the second is refused'
  );
  await g.post(alone.names[0]);
  await g.post(alone.names[1]);
  t.deepEqual(
    [
      (await g.figures(alone.names[0])).of,
      (await g.figures(alone.names[1])).of,
    ],
    inOrder(b).slice(0, 2),
    'the first posted on its own: the second posts what was signed'
  );
  await b.fyo.close();
  t.end();
});

test('issue 288: a waiting return with points is worked out in the list', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { names } = await threeUnits(b, 1);
  const batch = (await getBatch(b.fyo, await g.askBatch(names)))!;
  const { doc } = b.fyo;
  const make = doc.getNewDoc;
  let worked = 0;
  doc.getNewDoc = function (this: typeof doc, ...args: Any[]) {
    if (args[0] === 'SalesInvoice') worked++;
    return (make as Any).apply(this, args);
  } as Any;
  try {
    await describeBatch(b.fyo, batch, { checkCurrent: 'quick' });
  } finally {
    doc.getNewDoc = make;
  }
  t.equal(worked, 2, 'its rows and its points, though its sale’s only one');
  await b.fyo.close();
  t.end();
});

test('issue 273: another return posts while the batch’s page is open', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  for (const kind of ['human', 'delegate']) {
    const { names } = await threeUnits(b, 3);
    const id = await g.askBatch(names.slice(0, 2));
    await g.decide(await g.ask(names[2]));
    await g.post(names[2]);
    const no = await page.decide(id, kind);
    t.deepEqual([no.status, no.payload.code], [409, 'APPROVAL_STALE'], kind);
    t.ok(
      no.payload.error.includes(`${names[2]} posted`),
      'and the refusal names the return that posted'
    );
    const { batches } = await page.list();
    t.equal(
      batches.find((x: Any) => x.id === id).effectiveStatus,
      'stale',
      'the list says so too'
    );
    const { batch } = await page.open(id);
    t.equal(batch.status, 'pending', 'nothing was decided');
    t.deepEqual(
      batch.items.map((i: Any) => figuresOf(i.pointsBack)),
      inOrder(b).slice(0, 2),
      'the cards keep what was asked for'
    );
    t.deepEqual(
      batch.items.map((i: Any) => figuresOf(i.pointsBack.now)),
      inOrder(b).slice(1),
      'with what each would give now, in the batch’s order'
    );
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: two sales in one batch, and an order that isn’t the dates’', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const [x, y] = [await threeUnits(b), await threeUnits(b)];
  const mixed = [x.names[0], y.names[1], x.names[1], y.names[0]];
  const id = await g.askBatch(mixed);
  const [first, second, last] = inOrder(b);
  t.deepEqual(
    await signedIn(b, id),
    [first, first, second, second],
    'each sale’s own order'
  );
  await g.decideBatch(id);
  t.notOk((await g.postBatch(id)).result.stoppedAt, 'it posts whole');

  const { sale } = await threeUnits(b, 0);
  const later = await b.draft(sale, [1], '2026-03-25');
  const sooner = await b.draft(sale, [1], '2026-03-21');
  const rest = await b.draft(sale, [1], '2026-03-23');
  const names = [later.name, sooner.name, rest.name];
  const dates = await g.askBatch(names);
  t.deepEqual(
    await signedIn(b, dates),
    [first, second, last],
    'the leftover follows the batch’s order, not the dates'
  );
  await g.decideBatch(dates);
  t.notOk((await g.postBatch(dates)).result.stoppedAt, 'and it posts so');
  await b.fyo.close();
  t.end();
});

test('issue 273: a batch asked for before the update', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const [first, second] = inOrder(b);
  for (const decided of [false, true]) {
    const { names } = await threeUnits(b);
    const id = await asBefore273(() => g.askBatch(names));
    t.deepEqual(await signedIn(b, id), [first, first], 'both as if alone');
    if (decided) {
      await asBefore273(() => g.decideBatch(id));
      const { result } = await g.postBatch(id);
      t.deepEqual(
        [result.stoppedAt?.name, result.stoppedAt?.code],
        [names[1], 'APPROVAL_STALE'],
        'approved: it stops at the second'
      );
      t.ok(
        result.stoppedAt!.error.includes(`${names[0]} posted`),
        'and names the first'
      );
    } else
      t.ok(
        (await why(() => g.decideBatch(id))).includes('no longer match'),
        'waiting: it can’t be approved'
      );
    const left = decided ? names.slice(1) : names;
    const again = await g.askBatch(left);
    await g.decideBatch(again);
    t.notOk((await g.postBatch(again)).result.stoppedAt, 'asked again: posts');
    t.deepEqual((await g.figures(names[1])).of, second);
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: nothing outside the batch sees its drafts', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const [first] = inOrder(b);
  const { names } = await threeUnits(b, 3);
  const [one, two, outside] = names;
  const proto = Invoice.prototype as Any;
  const own = proto.keepReturnedPointsValue;
  let during: unknown = null;
  proto.keepReturnedPointsValue = async function (this: Any) {
    await own?.call(this);
    if (this.name !== two || during) return;
    during = 'saving';
    const other = (await b.fyo.doc.getDoc('SalesInvoice', outside, {
      skipDocumentCache: true,
    })) as Any;
    await other.sync();
    during = (await g.figures(outside)).of;
  };
  try {
    await g.askBatch([one, two]);
  } finally {
    proto.keepReturnedPointsValue = own;
  }
  t.deepEqual(during, first, 'saved during the preview: as without the batch');

  // The batch's own second return, opened and saved by someone after it.
  const pair = await threeUnits(b);
  await g.decideBatch(await g.askBatch(pair.names));
  const opened = (await b.fyo.doc.getDoc('SalesInvoice', pair.names[1])) as Any;
  t.equal(opened._plannedBefore, undefined, 'opened after it: not its copy');
  await opened.sync();
  t.deepEqual(
    (await g.figures(pair.names[1])).of,
    first,
    'and saved: as without the batch'
  );

  const batches = [
    await g.askBatch([one, two]),
    await g.askBatch((await threeUnits(b)).names),
  ];
  await Promise.all(
    batches.map(async (id) =>
      describeBatch(b.fyo, (await getBatch(b.fyo, id))!, {
        checkCurrent: true,
        items: true,
      } as Any)
    )
  );
  t.deepEqual(
    signed((await getApproval(b.fyo, await g.ask(outside)))!.snapshot),
    first,
    'after two overlapping previews: as before them'
  );
  await b.fyo.close();
  t.end();
});

test('issue 273: returns that together bring back more than was sold', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { sale } = await threeUnits(b, 0);
  const two = [
    (await b.draft(sale, [2])).name as string,
    (await b.draft(sale, [2])).name as string,
  ];
  const no = await why(() => askAsAgent(b, two));
  t.ok(
    no.includes('more than is still unreturned') &&
      no.includes(`This batch posts ${two[0]} first`) &&
      no.includes(`Take ${two[1]} out of the batch.`),
    `refused, naming the other and what to take out: ${no}`
  );
  for (const name of two)
    t.notOk((await g.figures(name)).posted, 'nothing posted');
  const { id } = await askAsAgent(b, two.slice(0, 1));
  await g.decideBatch(id);
  await g.post(two[0]);
  t.ok((await g.figures(two[0])).posted, 'the first alone posts');

  // Without points: the same (issue 288).
  const plain = await b.sell(await b.customer(300), 0, [b.line(3)], {
    redeemLoyaltyPoints: false,
  });
  const both = [
    (await b.draft(plain, [2])).name as string,
    (await b.draft(plain, [2])).name as string,
  ];
  t.ok(
    (await why(() => g.askBatch(both))).includes(
      `Take ${both[1]} out of the batch.`
    ),
    'without points: refused too'
  );
  await b.fyo.close();
  t.end();
});

test('issue 273: the agent’s answers on a batch', async (t) => {
  const b = await books('United States');
  const { names } = await threeUnits(b, 3);
  const [first] = inOrder(b);
  const asked = await askAsAgent(b, names);
  const read = (
    (await invokeAgentTool(b.fyo, 'get_batch_approval', {
      id: asked.id,
    })) as Any
  ).result;
  for (const answer of [asked, read]) {
    t.deepEqual(
      answer.pointsBack.map((x: Any) => [x.name, ...figuresOf(x)]),
      inOrder(b).map((of, i) => [names[i], ...of]),
      'each return, in the order it posts'
    );
    t.deepEqual(figuresOf(answer.pointsBack[1].drafted), first, 'as drafted');
  }
  await b.fyo.close();
  t.end();
});

test('issue 273: what a batch plans stays with the batch', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { names } = await threeUnits(b);
  const planned: Any[] = [];
  planReturn(
    planned,
    await loadProjected(b.fyo, 'SalesInvoice', names[0], 'name', planned)
  );
  t.deepEqual(
    planned.map((x) => x.name),
    [names[0]],
    'the first is planned'
  );
  const second = (await loadProjected(
    b.fyo,
    'SalesInvoice',
    names[1],
    'name',
    planned
  )) as Any;
  const [, after] = inOrder(b);
  t.equal(Number(second.postedLoyaltyValue), after[2], 'the second after it');
  const opened = (await b.fyo.doc.getDoc('SalesInvoice', names[1])) as Any;
  t.notEqual(opened, second, 'the preview is never handed to anyone else');
  t.equal(opened._plannedBefore, undefined, 'nor what it planned');

  // The first posts while the preview still plans it: counted once.
  await (await b.fyo.doc.getDoc('SalesInvoice', names[0])).submit();
  t.deepEqual(
    (await second.plannedReturnsBefore()).map((x: Any) => x.name),
    [],
    'posted since: no longer planned'
  );
  await second.keepReturnedPointsValue();
  t.equal(Number(second.postedLoyaltyValue), after[2], 'and counted once');
  await b.fyo.close();
  t.end();
});

test('issue 273: a return posted since leaves too little for the batch', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { sale, names } = await threeUnits(b);
  const { id } = await askAsAgent(b, names);
  await (await b.draft(sale, [2])).submit();
  const no = await why(() => g.decideBatch(id));
  t.ok(
    no.includes(`${names[1]} returns more than is still unreturned`) &&
      no.includes(`This batch posts ${names[0]} first`) &&
      no.includes(`Take ${names[1]} out of the batch.`),
    `the decision names the one it posts first: ${no}`
  );
  for (const name of names)
    t.notOk((await g.figures(name)).posted, 'nothing posted');
  await b.fyo.close();
  t.end();
});
