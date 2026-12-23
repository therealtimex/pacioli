/**
 * Issue 288: a batch's returns of one invoice, without loyalty points. Each is
 * worked out after the ones the batch posts before it, so the last one takes
 * the leftover cent in what is approved, and the batch posts whole.
 */
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { loadProjected, planReturn } from '../approvals';
import { describeBatch, getBatch, getBatchItems } from '../batches';
import { invokeAgentTool } from '../invoke';
import {
  asBefore273,
  books,
  gate,
  gateOfTests,
  pages,
  signed,
  why,
} from './pointsBooks';
import type { Books } from './pointsBooks';
import {
  closingTest as test,
  COUNTRIES,
  returnsCompany,
  seeded,
} from './returnsWithin';
import type { Any, SaleLine } from './returnsWithin';

type Gate = ReturnType<typeof gate>;
/** More on request: PT1_ROUNDS=40, PT1_SEED=5. */
const ROUNDS = Number(process.env.PT1_ROUNDS ?? 8);
const signedIn = async (b: Pick<Books, 'fyo'>, id: string) =>
  (await getBatchItems(b.fyo, id)).map((i) => signed(i.snapshot)[0]);
const postedAt = async (g: Gate, names: string[]) =>
  await Promise.all(
    names.map(async (name) => {
      const { posted, of } = await g.figures(name);
      return posted ? (of[0] as number) : null;
    })
  );

/** The issue's sale: 3 at 7.77 with 7.25% tax, 25.00; one draft a unit. */
async function threeAt777(b: Books, party: string, drafts = 3) {
  const sale = await b.sell(
    party,
    0,
    [b.line(3, { rate: b.fyo.pesa(7.77), tax: 'T7.25' })],
    { redeemLoyaltyPoints: false }
  );
  const names: string[] = [];
  for (let i = 0; i < drafts; i++) {
    const ret = await b.draft(sale, [1]);
    b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
    names.push(ret.name as string);
  }
  return { sale, names };
}
const IN_ORDER = [-8.33, -8.33, -8.34];
const ALONE = [-8.33, -8.33, -8.33];

test('issue 288: the sales of the issue', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  const example = await threeAt777(b, party);
  const first = await g.askBatch(example.names);
  t.deepEqual(await signedIn(b, first), IN_ORDER);
  const said = (
    await invokeAgentTool(b.fyo, 'get_batch_approval', {
      id: first,
      includeItems: true,
    })
  ).result as Any;
  t.deepEqual(
    said.items.map((i: Any) => Number(i.total)),
    IN_ORDER,
    'the agent reads the cents that are approved'
  );
  t.deepEqual(said.summary.returns, { SalesInvoice: 3 });
  const hashOf = async (id: string) => (await getBatch(b.fyo, id))!.batchHash;
  let moved = 0;
  for (const rate of [7.77, 9.99, 3.33, 10.01, 14.95])
    for (const extra of [
      { tax: 'T7.25' },
      { tax: 'T10' },
      { itemDiscountPercent: 5, tax: 'T10' },
      {},
    ]) {
      const sale = await b.sell(
        party,
        0,
        [b.line(3, { rate: b.fyo.pesa(rate), ...extra })],
        { redeemLoyaltyPoints: false }
      );
      const names: string[] = [];
      for (let i = 0; i < 3; i++) {
        const ret = await b.draft(sale, [1]);
        b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
        names.push(ret.name as string);
      }
      const before = await asBefore273(() => g.askBatch(names));
      const id = await g.askBatch(names);
      const were = await signedIn(b, id);
      if ((await hashOf(before)) !== (await hashOf(id))) moved++;
      await g.decideBatch(id);
      const { result } = await g.postBatch(id);
      const what = `${rate} ${JSON.stringify(extra)}`;
      t.notOk(result.stoppedAt, `${what}: the batch posts whole`);
      t.deepEqual(await postedAt(g, names), were, 'as approved');
      t.deepEqual(
        [...(await b.ledger([sale.name, ...names]))].filter(([, net]) => net),
        [],
        'and every account is back where it was'
      );
    }
  t.equal(moved, 10, 'half of them asked for figures that didn’t post');
  await b.fyo.close();
  t.end();
});

for (const country of COUNTRIES)
  test(`issue 288: ${country}, sales and bills at random`, async (t) => {
    const c = await returnsCompany(country, { postingGate: gateOfTests });
    const r = seeded(Number(process.env.PT1_SEED ?? 288));
    const b = { fyo: c.fyo, write: c.call };
    const wrong: string[] = [];
    const count = { batches: 0, returns: 0, moved: 0 };
    for (const purchase of [false, true]) {
      const g = gate(b, purchase ? 'PurchaseInvoice' : 'SalesInvoice');
      for (let n = 0; n < ROUNDS; n++) {
        const label = `${country}, ${purchase ? 'bill' : 'sale'} #${n}`;
        const invoices: Invoice[] = [];
        const drafts: { name: string; was: number }[] = [];
        // Now and then two of them, their returns in turn.
        for (let i = r.int(0, 3) ? 1 : 2; i > 0; i--) {
          const lines: SaleLine[] = ['One', 'Two']
            .slice(0, r.int(1, 2))
            .map((item) => ({
              item,
              quantity: r.int(2, 6),
              rate:
                country === 'Vietnam'
                  ? r.int(550, 90000)
                  : r.int(55, 9000) / 100,
              tax: r.of(c.taxes),
              ...(r.int(0, 2) ? {} : { percent: r.of([3, 5, 12.5]) }),
            }));
          invoices.push(
            await c.post(lines, {
              purchase,
              ...(r.int(0, 2)
                ? {}
                : { percent: r.of([3, 10]), afterTax: !r.int(0, 1) }),
            })
          );
        }
        // One posted before the batch; some of those are cancelled again.
        for (const invoice of invoices)
          if (!r.int(0, 3)) {
            const early = await c.postReturn(
              invoice,
              invoice.items!.map((_, i) => (i ? 0 : 1))
            );
            if (r.int(0, 1)) await early.cancel();
          }
        const left = new Map<Invoice, number[]>();
        for (const invoice of invoices)
          left.set(invoice, await invoice.getReturnableByLine());
        for (let i = r.int(2, 5); i > 0; i--)
          for (const invoice of invoices) {
            const has = left.get(invoice)!;
            if (!has.some((q) => q > 0)) continue;
            const take = has.map((q) =>
              i === 1 ? q : Math.min(q, r.int(0, 2))
            );
            if (!take.some((q) => q > 0)) continue;
            const doc = await c.draftReturn(invoice, take);
            take.forEach((q, k) => (has[k] -= q));
            c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
            drafts.push({ name: doc.name!, was: doc.grandTotal!.float });
          }
        const names = drafts.map((d) => d.name);
        const said = await why(async () => {
          const id = await g.askBatch(names);
          const were = await signedIn(b, id);
          await g.decideBatch(id);
          const { result } = await g.postBatch(id);
          if (result.stoppedAt) throw new Error(result.stoppedAt.error);
          const now = await postedAt(g, names);
          if (String(now) !== String(were))
            wrong.push(`${label}: posted ${now}, approved ${were}`);
          count.batches++;
          count.returns += names.length;
          count.moved += were.filter((x, i) => x !== drafts[i].was).length;
        });
        if (said) wrong.push(`${label}: ${said.slice(0, 300)}`);
        for (const invoice of invoices) {
          const rows = (await c.fyo.db.getAllRaw(invoice.schemaName, {
            fields: ['name'],
            filters: { returnAgainst: invoice.name!, submitted: true },
          })) as { name: string }[];
          // With a discount on the whole invoice, 1 đồng can sit on the wrong
          // one of two income or cost accounts. One by one too: not the batch.
          const off = (
            await c.open([invoice.name!, ...rows.map((x) => x.name)])
          ).filter((x) => country !== 'Vietnam' || !/^[56]\d+ .* -?1$/.test(x));
          if (off.length) wrong.push(`${label}: left on ${String(off)}`);
        }
      }
    }
    t.deepEqual(wrong, [], 'each posts what was approved, and nothing is left');
    t.ok(
      count.batches >= ROUNDS && count.moved > 0,
      `and it met the case: ${JSON.stringify(count)}`
    );
    await c.fyo.close();
    t.end();
  });

test('issue 288: the batch’s first return doesn’t post', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  const load = async (name: string) => {
    b.fyo.doc.removeFromCache('SalesInvoice', name);
    return (await b.fyo.doc.getDoc('SalesInvoice', name)) as Any;
  };
  for (const [said, happens] of [
    ['discarded', async (name) => await (await load(name)).delete()],
    [
      'posted, then cancelled',
      async (name) => {
        await g.post(name);
        await (await load(name)).cancel();
      },
    ],
  ] as [string, (name: string) => Promise<unknown>][]) {
    const { names } = await threeAt777(b, party);
    const id = await g.askBatch(names, null);
    await g.decideBatch(id);
    await happens(names[0]);
    await g.post(names[1]);
    const no = await why(() => g.post(names[2]));
    t.ok(no.length, `${said}: the last is refused`);
    if (said.startsWith('posted'))
      t.ok(no.includes(`${names[0]} was cancelled`), `naming the first: ${no}`);
    t.notOk((await g.figures(names[2])).posted, `${said}: it didn't post`);
    const again = await g.ask(names[2]);
    await g.decide(again);
    await g.post(names[2]);
    t.deepEqual(await postedAt(g, names.slice(2)), [-8.33], 'asked again');
  }

  const rejected = await threeAt777(b, party);
  const no = await g.askBatch(rejected.names, null);
  await pages(b).decide(no, 'human', 'reject');
  for (const name of rejected.names)
    t.ok((await why(() => g.post(name))).length, 'rejected: none posts');

  // In turn, each on its own under the batch: as approved.
  const { names } = await threeAt777(b, party);
  await g.decideBatch(await g.askBatch(names, null));
  t.ok((await why(() => g.post(names[2]))).length, 'out of turn: refused');
  for (const name of names) await g.post(name);
  t.deepEqual(await postedAt(g, names), IN_ORDER, 'in turn: as approved');
  await b.fyo.close();
  t.end();
});

test('issue 288: another return posts while the batch waits', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const party = await b.customer(1);
  const { sale, names } = await threeAt777(b, party);
  const id = await g.askBatch(names.slice(1));
  t.deepEqual(await signedIn(b, id), ALONE.slice(1));
  await g.decide(await g.ask(names[0]));
  await g.post(names[0]);
  const no = await page.decide(id);
  t.deepEqual([no.status, no.payload.code], [409, 'APPROVAL_STALE']);
  t.ok(
    no.payload.error.includes(
      `another return of ${sale.name as string} changed: ${
        names[0]
      } posted. What this one comes to is worked out from the returns before it.`
    ),
    `the refusal names it, and no points: ${String(no.payload.error)}`
  );
  const { batches } = await page.list();
  t.equal(
    batches.find((x: Any) => x.id === id).effectiveStatus,
    'stale',
    'the list says so too, though no row of the batch changed'
  );
  t.equal((await getBatch(b.fyo, id))!.status, 'pending', 'nothing decided');
  const again = await g.askBatch(names.slice(1));
  t.notEqual(again, id, 'asked again: a new batch');
  t.deepEqual(await signedIn(b, again), IN_ORDER.slice(1), 'with the new one');

  // Alone, approved before the others post.
  const other = await threeAt777(b, party);
  await g.decide(await g.ask(other.names[2]));
  await g.decideBatch(await g.askBatch(other.names.slice(0, 2), null));
  for (const name of other.names.slice(0, 2)) await g.post(name);
  const said = await why(() => g.post(other.names[2]));
  t.ok(
    said.includes(`other returns of ${other.sale.name as string} changed`) &&
      !said.includes('points'),
    `a single one names both: ${said}`
  );
  await b.fyo.close();
  t.end();
});

test('issue 288: a batch asked for before the update', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  for (const decided of [false, true]) {
    const { names } = await threeAt777(b, party);
    const id = await asBefore273(() => g.askBatch(names));
    t.deepEqual(await signedIn(b, id), ALONE, 'each as if alone');
    if (decided) {
      await asBefore273(() => g.decideBatch(id));
      const { result } = await g.postBatch(id);
      t.deepEqual(
        [result.stoppedAt?.name, result.stoppedAt?.code],
        [names[2], 'APPROVAL_STALE'],
        'approved: it stops at the last'
      );
      t.ok(result.stoppedAt!.error.includes(names[0]), 'naming the others');
    } else
      t.ok(
        (await why(() => g.decideBatch(id))).includes('no longer match'),
        'waiting: it can’t be approved'
      );
    const again = await g.askBatch(decided ? names.slice(2) : names);
    await g.decideBatch(again);
    t.notOk((await g.postBatch(again)).result.stoppedAt, 'asked again: posts');
    t.deepEqual(await postedAt(g, names), IN_ORDER);
  }
  await b.fyo.close();
  t.end();
});

test('issue 288: returns that together bring back more', async (t) => {
  const c = await returnsCompany('United States', { postingGate: gateOfTests });
  for (const purchase of [false, true]) {
    const g = gate(
      { fyo: c.fyo, write: c.call },
      purchase ? 'PurchaseInvoice' : 'SalesInvoice'
    );
    const invoice = await c.post([{ quantity: 3, rate: 7.77 }], { purchase });
    const two = [
      (await c.draftReturn(invoice, [2])).name!,
      (await c.draftReturn(invoice, [2])).name!,
    ];
    const no = await why(() => g.askBatch(two));
    t.ok(
      no.includes(`This batch posts ${two[0]} first`) &&
        no.includes(`goods of the same ${purchase ? 'bill' : 'sale'}`) &&
        no.includes(`Take ${two[1]} out of the batch.`),
      `refused when asked for: ${no}`
    );
    const id = await g.askBatch(two.slice(0, 1));
    await g.decideBatch(id);
    t.notOk((await g.postBatch(id)).result.stoppedAt, 'the first alone posts');

    // They fit when asked for; then another return posts.
    const later = await c.post([{ quantity: 3, rate: 1.17, tax: 'Test 9' }], {
      purchase,
    });
    const one = async (quantity = 1) => {
      const doc = await c.draftReturn(later, [quantity]);
      c.fyo.doc.removeFromCache(doc.schemaName, doc.name!);
      return doc.name!;
    };
    const [other, first, last] = [await one(), await one(), await one()];
    const whole = [await one(), await one(2)];
    const [fits, waits] = [
      await g.askBatch([first, last]),
      await g.askBatch(whole),
    ];
    await g.decideBatch(await g.askBatch([other], null));
    await g.post(other);
    const moved = await why(() => g.decideBatch(fits));
    t.ok(
      moved.includes(
        `another return of ${later.name!} changed: ${other} posted`
      ),
      `the refusal names it: ${moved}`
    );
    const past = await why(() => g.decideBatch(waits));
    t.ok(
      past.includes(`This batch posts ${whole[0]} first`),
      `nothing left for its last one: refused at the decision: ${past}`
    );
  }
  await c.fyo.close();
  t.end();
});

test('issue 288: two tax rates on one account keep their rates', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const page = pages(b);
  const party = await b.customer(1);
  let moved = 0;
  for (const [rate, other] of [
    [7.77, 13.31],
    [21.13, 8.09],
    [33.37, 19.99],
  ]) {
    const sale = await b.sell(
      party,
      0,
      [
        b.line(3, { rate: b.fyo.pesa(rate), tax: 'T10' }),
        b.line(3, { item: 'B', rate: b.fyo.pesa(other), tax: 'T5' }),
      ],
      { redeemLoyaltyPoints: false }
    );
    const names: string[] = [];
    const drafted: number[] = [];
    for (let i = 0; i < 3; i++) {
      const ret = await b.draft(sale, [1, 1]);
      names.push(ret.name as string);
      drafted.push(ret.grandTotal.float);
    }
    const id = await g.askBatch(names);
    if (String(await signedIn(b, id)) !== String(drafted)) moved++;
    const { batch } = await page.open(id);
    for (const item of batch.items as Any[])
      t.deepEqual(
        item.taxRates.map((x: Any) => x.rates?.map((y: Any) => y.rate)),
        [[5, 10]],
        `${String(item.name)} says both rates`
      );
  }
  t.ok(moved > 0, `with figures worked out again: ${moved}`);
  await b.fyo.close();
  t.end();
});

test('issue 288: many returns of one sale, one cancelled before', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const sale = await b.sell(
    await b.customer(1),
    0,
    [b.line(13, { rate: b.fyo.pesa(7.77), tax: 'T7.25' })],
    { redeemLoyaltyPoints: false, discountPercent: 3 }
  );
  const early = await b.draft(sale, [1]);
  await early.submit();
  await early.cancel();
  const names: string[] = [];
  for (let i = 0; i < 13; i++) {
    const ret = await b.draft(sale, [1]);
    b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
    names.push(ret.name as string);
  }
  const from = Date.now();
  const id = await g.askBatch(names);
  await describeBatch(b.fyo, (await getBatch(b.fyo, id))!, {
    checkCurrent: true,
    items: true,
  } as Any);
  const took = Date.now() - from;
  t.ok(took < 60_000, `asked for and shown in ${took} ms`);
  await g.decideBatch(id);
  t.notOk((await g.postBatch(id)).result.stoppedAt, 'it posts whole');
  t.deepEqual(
    [...(await b.ledger([sale.name, ...names]))].filter(([, net]) => net),
    [],
    'and nothing is left'
  );
  await b.fyo.close();
  t.end();
});

test('issue 288: the summary counts returns by themselves', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  const { names } = await threeAt777(b, party, 2);
  const sale = await b.draftSale(party, 0, [b.line(1)], {
    redeemLoyaltyPoints: false,
  });
  const of = async (documents: string[]) => {
    const id = await g.askBatch(documents);
    const { summary } = await describeBatch(
      b.fyo,
      (await getBatch(b.fyo, id))!
    );
    return [summary.bySchema, summary.returns];
  };
  t.deepEqual(await of([...names, sale.name as string]), [
    { SalesInvoice: 3 },
    { SalesInvoice: 2 },
  ]);
  t.deepEqual(await of([sale.name as string]), [
    { SalesInvoice: 1 },
    undefined,
  ]);
  await b.fyo.close();
  t.end();
});

test('issue 288: the last return and its refund in one batch', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  const [cash] = (await b.fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, accountType: 'Cash' },
  })) as Any[];
  const pay = async (invoice: string, amount: number, type: string) => {
    const [from, to] = [b.accounts.debtors, cash.name];
    const doc = b.fyo.doc.getNewDoc('Payment', {
      party,
      date: new Date('2026-03-25'),
      paymentType: type,
      paymentMethod: 'Cash',
      account: type === 'Pay' ? to : from,
      paymentAccount: type === 'Pay' ? from : to,
      amount: b.fyo.pesa(amount),
      for: [
        {
          referenceType: 'SalesInvoice',
          referenceName: invoice,
          amount: b.fyo.pesa(amount),
        },
      ],
    } as Any);
    await doc.sync();
    return doc;
  };
  // 10.01 in all: each draft says 3.34, and the last will be 3.33.
  const sale = await b.sell(
    party,
    0,
    [b.line(3, { rate: b.fyo.pesa(3.11), tax: 'T7.25' })],
    { redeemLoyaltyPoints: false }
  );
  await (await pay(sale.name, 10.01, 'Receive')).submit();
  const names: string[] = [];
  for (let i = 0; i < 3; i++) {
    const ret = await b.draft(sale, [1]);
    b.fyo.doc.removeFromCache('SalesInvoice', ret.name);
    names.push(ret.name as string);
    t.equal(ret.grandTotal.float, -3.34, 'as drafted');
  }
  const ask = async (refund: Any) =>
    (
      (await b.write('request_batch_approval', {
        documents: [
          ...names.map((name) => ({ schemaName: 'SalesInvoice', name })),
          { schemaName: 'Payment', name: refund.name },
        ],
      })) as Any
    ).batch.id as string;
  const high = await pay(names[2], 3.34, 'Pay');
  const owes =
    /has only .*3\.33 left to refund after the documents before it in this batch/;
  const over = await why(() => ask(high));
  t.ok(owes.test(over), `a cent too high: refused when asked for: ${over}`);
  const old = await asBefore273(() => ask(high));
  const no = await why(() => g.decideBatch(old));
  t.ok(
    /has only .*3\.33 left to refund/.test(no),
    `one asked for before says so: ${no}`
  );

  const id = await ask(await pay(names[2], 3.33, 'Pay'));
  await g.decideBatch(id);
  const posted = (await g.withGate(() =>
    b.write('submit_batch', { batchId: id })
  )) as Any;
  t.notOk(posted.stoppedAt, 'the right one: all four post');
  t.deepEqual(await postedAt(g, names), [-3.34, -3.34, -3.33]);
  const left = (await b.fyo.getValue(
    'SalesInvoice',
    names[2],
    'outstandingAmount'
  )) as Any;
  t.equal(left.float, 0, 'refunded whole');
  await b.fyo.close();
  t.end();
});

test('issue 288: a long waiting batch is cheap to list', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const party = await b.customer(1);
  /** The invoices worked out when the list opens, and how it says it is. */
  const listed = async (id: string) => {
    const { doc } = b.fyo;
    const make = doc.getNewDoc;
    let worked = 0;
    doc.getNewDoc = function (this: typeof doc, ...args: Any[]) {
      if (args[0] === 'SalesInvoice') worked++;
      return (make as Any).apply(this, args);
    } as Any;
    try {
      const batch = (await getBatch(b.fyo, id))!;
      const { effectiveStatus } = await describeBatch(b.fyo, batch, {
        checkCurrent: 'quick',
      });
      return [effectiveStatus, worked];
    } finally {
      doc.getNewDoc = make;
    }
  };
  const lone: string[] = [];
  let sale: Any;
  for (let i = 0; i < 6; i++) {
    const one = await threeAt777(b, party, 1);
    sale = one.sale;
    lone.push(one.names[0]);
  }
  const many = await g.askBatch(lone);
  t.deepEqual(await listed(many), ['pending', 0], 'one a sale: none again');

  const [two, three] = [
    await threeAt777(b, party, 2),
    await threeAt777(b, party),
  ];
  const mixed = await g.askBatch([...two.names, ...three.names]);
  t.deepEqual(await listed(mixed), ['pending', 5], 'several: each once');
  const planned: Invoice[] = [];
  const before: number[] = [];
  for (const name of [...two.names, ...three.names]) {
    const doc = await loadProjected(
      b.fyo,
      'SalesInvoice',
      name,
      'name',
      planned
    );
    before.push((doc as Invoice)._plannedBefore!.length);
    planReturn(planned, doc);
  }
  t.deepEqual(before, [0, 1, 0, 1, 2], 'beside its own sale’s only');

  // The last sale's two other returns post, then one is cancelled: this one
  // is worked out again each time, and stale only while it is the third.
  const others: string[] = [];
  for (const still of ['pending', 'stale']) {
    const other = await b.draft(sale, [1]);
    b.fyo.doc.removeFromCache('SalesInvoice', other.name);
    await g.decideBatch(await g.askBatch([other.name], null));
    await g.post(other.name);
    others.push(other.name);
    t.deepEqual(await listed(many), [still, 1], `${others.length} posted`);
  }
  b.fyo.doc.removeFromCache('SalesInvoice', others[1]);
  const posted = (await b.fyo.doc.getDoc('SalesInvoice', others[1])) as Any;
  await posted.cancel();
  t.deepEqual(await listed(many), ['pending', 1], 'one of them cancelled');
  await b.fyo.close();
  t.end();
});

test('issue 288: a bill’s return of the same name isn’t counted', async (t) => {
  const b = await books('United States');
  const { names } = await threeAt777(b, await b.customer(1));
  const last = async (planned: object[]) => {
    const doc = (await loadProjected(
      b.fyo,
      'SalesInvoice',
      names[2],
      'name',
      planned as Invoice[]
    )) as Invoice;
    return [doc.grandTotal!.float, doc._plannedBefore!.length];
  };
  const real: Invoice[] = [];
  for (const name of names.slice(0, 2))
    planReturn(
      real,
      await loadProjected(b.fyo, 'SalesInvoice', name, 'name', real)
    );
  t.deepEqual(await last(real), [-8.34, 2], 'its sale’s returns are');
  const bills = real.map(
    (ret) =>
      new Proxy(ret, {
        get: (of, key) =>
          key === 'schemaName' ? 'PurchaseInvoice' : Reflect.get(of, key),
      })
  );
  t.equal(bills.length, 2);
  t.deepEqual(await last(bills), [-8.33, 0], 'a bill’s aren’t');
  await b.fyo.close();
  t.end();
});

test('issue 288: nothing outside the batch sees its drafts', async (t) => {
  const b = await books('United States');
  const g = gate(b);
  const { names } = await threeAt777(b, await b.customer(1));
  await g.askBatch(names);
  const last = (await b.fyo.doc.getDoc('SalesInvoice', names[2])) as Any;
  t.equal(last._plannedBefore, undefined, 'opened after it: not its copy');
  await last.sync();
  t.equal(last.grandTotal.float, -8.33, 'and saved: as without the batch');
  await b.fyo.close();
  t.end();
});
