/**
 * Pacioli (#47, lead r16 items 3 and 5): the order in posting content only
 * when set (an invoice from no order hashes as before), and a made document
 * past its order line refused at posting (every path) and at the request
 * (a batch's drafts in posting order). Synthetic VND company; rule 9.
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { contentHashOf, postingContent } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { Order } from '../Order';
import { closeOrder, confirmOrder } from '../orderActions';
import { draftInvoiceFromOrder } from '../orderDocuments';
import { orderCheckDocs } from '../orderChecks';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const SO = ModelNameEnum.SalesOrder;
const SI = ModelNameEnum.SalesInvoice;
const who = { by: 'order-agent', reason: 'thử nghiệm' };
let seq = 0;
const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `orderpost-${name}-${++seq}`,
      agentId: 'order-agent',
      reason: 'order posting test',
      ...input,
    })
  ).result as Any;
const outcome = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return `${String((e as Any).code ?? '')} ${String(
      (e as Any).details?.reason ?? ''
    )} ${(e as Error).message}`;
  }
  return 'passed';
};
const inv = async (name: string) =>
  (await fyo.doc.getDoc(SI, name, { skipDocumentCache: true })) as Invoice;
/** An invoice for `quantity` of an order line, built by hand (no left check). */
const byHand = async (order: string, orderItem: string, quantity: number) => {
  const doc = fyo.doc.getNewDoc(SI, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-05',
    order,
  }) as Invoice;
  await doc.append('items', {
    item: 'Dịch vụ Đơn',
    quantity,
    rate: fyo.pesa(1000),
    orderItem,
  });
  await doc.sync();
  return doc.name!;
};
const newConfirmed = async (quantity: number) => {
  const o = fyo.doc.getNewDoc(SO, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-01',
  }) as Order;
  await o.append('items', {
    item: 'Dịch vụ Đơn',
    transferQuantity: quantity,
    rate: fyo.pesa(1000),
  });
  await o.sync();
  await confirmOrder(fyo, { schemaName: SO, name: o.name!, ...who });
  return {
    order: o.name!,
    line: (
      (await fyo.doc.getDoc(SO, o.name!, { skipDocumentCache: true })) as Order
    ).items![0].name!,
  };
};

test('masters', async () => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Ghi Sổ',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ Đơn',
      rate: fyo.pesa(1000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
    })
    .sync();
});

test('content: no order keys unless set; an invoice from no order hashes as before', async (t) => {
  const plain = fyo.doc.getNewDoc(SI, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-02',
  }) as Invoice;
  await plain.append('items', { item: 'Dịch vụ Đơn', quantity: 2 });
  await plain.sync();
  const before = postingContent(plain) as Any;
  t.notOk('order' in before, 'no `order` key');
  t.notOk(
    (before.items as Any[]).some((r) => 'orderItem' in r),
    'no `orderItem` key on its lines'
  );
  const hash = contentHashOf(before);
  await plain.setAndSync({ terms: 'đổi ghi chú' });
  t.equal(
    contentHashOf(postingContent(await inv(plain.name!))),
    hash,
    're-synced: the same hash'
  );

  const { order, line } = await newConfirmed(4);
  const made = await draftInvoiceFromOrder(fyo, {
    schemaName: SO,
    name: order,
    date: '2026-05-03',
  });
  const content = postingContent(await inv(made.name)) as Any;
  t.deepEqual(
    [content.order, (content.items as Any[]).map((r) => r.orderItem)],
    [order, [line]],
    "made from an order: `order` and each line's `orderItem`"
  );
});

test('at posting: past the order line, refused; a closed order, refused; its return posts', async (t) => {
  const { order, line } = await newConfirmed(5);
  const a = await byHand(order, line, 3);
  const b = await byHand(order, line, 3);
  t.equal(
    await outcome(() => inv(a).then((d) => d.submit())),
    'passed',
    'first 3 of 5 posts'
  );
  t.match(
    await outcome(() => inv(b).then((d) => d.submit())),
    new RegExp(
      `SalesInvoice ${b}: order ${order} line ${line} \\(Dịch vụ Đơn\\) is for 5; 3 billed before this, 3 more would make 6`
    ),
    'the next 3: refused at posting, naming the line'
  );
  t.equal((await inv(b)).submitted, false, 'and it stays a draft');

  await closeOrder(fyo, { schemaName: SO, name: order, ...who });
  const c = await byHand(order, line, 1);
  t.match(
    await outcome(() => inv(c).then((d) => d.submit())),
    /is closed, and Pacioli can't see whether Dịch vụ Đơn was done/,
    'a service of a closed order: refused'
  );
  const note = withReturnReason((await (await inv(a)).getReturnDoc())!);
  await note.sync();
  t.equal(
    await outcome(() => note.submit()),
    'passed',
    "a return of the closed order's invoice posts"
  );
});

test('at the request: a batch past the order line (each draft within it alone)', async (t) => {
  const { order, line } = await newConfirmed(5);
  const a = await byHand(order, line, 3);
  const b = await byHand(order, line, 3);
  t.equal(
    await outcome(() => tool('request_approval', { schemaName: SI, name: a })),
    'passed',
    'one draft of 3: requested'
  );
  t.match(
    await outcome(() =>
      tool('request_batch_approval', {
        documents: [
          { schemaName: SI, name: a },
          { schemaName: SI, name: b },
        ],
      })
    ),
    new RegExp(
      `VALIDATION_ERROR ORDER_QUANTITY_REFUSED SalesInvoice ${b}: order ${order} line ${line} .*3 billed before this, 3 more would make 6`
    ),
    'both in one batch: refused at the request, naming the second'
  );
});

test('verifier-2 r49: a document naming an order must match it', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Khách Khác',
      role: 'Customer',
      defaultAccount: accountName('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Phí Giao Hàng',
      rate: fyo.pesa(500),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
    })
    .sync();
  const fromOrder = async (order: string) =>
    inv(
      (
        await draftInvoiceFromOrder(fyo, {
          schemaName: SO,
          name: order,
          date: '2026-05-06',
        })
      ).name
    );

  // As verifier-2 probed it, a draft that keeps `order` but whose line
  // names no order line. agent-dev's r68: update_draft_invoice now keeps the
  // order line when the item stays (and refuses another item or party), so
  // the inconsistent draft is made directly here, as any other path could:
  // what this test pins is the core's backstop.
  const a = await newConfirmed(5);
  const rebuilt = await fromOrder(a.order);
  {
    const d = await inv(rebuilt.name!);
    await d.remove('items', 0);
    await d.append('items', {
      item: 'Dịch vụ Đơn',
      quantity: 9,
      rate: fyo.pesa(1000),
    });
    await d.sync();
  }
  const stored = await inv(rebuilt.name!);
  t.deepEqual(
    [stored.order, stored.items!.map((l) => l.orderItem ?? null)],
    [a.order, [null]],
    'the draft keeps the order, its line names none'
  );
  t.match(
    await outcome(() =>
      tool('request_approval', { schemaName: SI, name: rebuilt.name })
    ),
    new RegExp(
      `ORDER_QUANTITY_REFUSED .*it names order ${a.order}, but its line for Dịch vụ Đơn names no line of that order`
    ),
    'refused at the request'
  );
  t.match(
    await outcome(() => stored.submit()),
    /names no line of that order/,
    'and at posting'
  );
  t.equal((await inv(rebuilt.name!)).submitted, false, 'it stays a draft');

  const b = await newConfirmed(5);
  const otherParty = await fromOrder(b.order);
  // agent-dev's r68: update_draft_invoice refuses a party change on a draft
  // made from an order; made directly here, for the core's backstop.
  {
    const d = await inv(otherParty.name!);
    await d.set('party', 'Khách Khác');
    await d.sync();
  }
  t.match(
    await outcome(() => inv(otherParty.name!).then((d) => d.submit())),
    new RegExp(
      `it names order ${b.order} of Khách Ghi Sổ, but its party is Khách Khác`
    ),
    "another customer's invoice naming this order: refused"
  );

  const c = await newConfirmed(5);
  const wrongItem = fyo.doc.getNewDoc(SI, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-06',
    order: c.order,
  }) as Invoice;
  await wrongItem.append('items', {
    item: 'Phí Giao Hàng',
    quantity: 1,
    rate: fyo.pesa(500),
    orderItem: c.line,
  });
  await wrongItem.sync();
  t.match(
    await outcome(() => wrongItem.submit()),
    new RegExp(
      `line ${c.line} of ${c.order} is for Dịch vụ Đơn, not Phí Giao Hàng`
    ),
    'a line naming an order line of another item: refused'
  );

  const noneNamed = fyo.doc.getNewDoc(SI, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-06',
    order: c.order,
  }) as Invoice;
  await noneNamed.append('items', {
    item: 'Phí Giao Hàng',
    quantity: 1,
    rate: fyo.pesa(500),
  });
  await noneNamed.sync();
  t.match(
    await outcome(() => noneNamed.submit()),
    /but none of its lines names a line of that order/,
    'an order named, no line naming it: refused'
  );

  const withCharge = await fromOrder(c.order);
  await withCharge.append('items', {
    item: 'Phí Giao Hàng',
    quantity: 1,
    rate: fyo.pesa(500),
  });
  await withCharge.sync();
  t.equal(
    await outcome(() => withCharge.submit()),
    'passed',
    'the order lines plus a delivery charge (not on the order): posts'
  );
});

test('lead r33: the batch check comes after the unbalanced drafts, and loads only what names an order', async (t) => {
  const { order, line } = await newConfirmed(5);
  const a = await byHand(order, line, 3);
  const b = await byHand(order, line, 3);
  // An unbalanced draft: saved balanced, then one line changed underneath.
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-07',
  }) as Any;
  await je.append('accounts', {
    account: accountName('64227'),
    debit: fyo.pesa(700),
  });
  await je.append('accounts', {
    account: accountName('1111'),
    credit: fyo.pesa(700),
  });
  await je.sync();
  const credit = (
    (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['name'],
      filters: { parent: je.name, account: accountName('1111') },
    })) as Any[]
  )[0].name as string;
  await fyo.db.update('JournalEntryAccount', {
    name: credit,
    credit: fyo.pesa(600),
  });
  fyo.doc.removeFromCache(ModelNameEnum.JournalEntry, je.name);
  t.match(
    await outcome(() =>
      tool('request_batch_approval', {
        documents: [
          { schemaName: SI, name: a },
          { schemaName: SI, name: b },
          { schemaName: ModelNameEnum.JournalEntry, name: je.name },
        ],
      })
    ),
    /^VALIDATION_ERROR\s+documents: 1 of 3 cannot be posted/,
    'an over-order batch with an unbalanced draft: the unbalanced one is reported (as for one approval)'
  );

  // A batch with no document naming an order: nothing loaded, same result.
  const plain = fyo.doc.getNewDoc(SI, {
    party: 'Khách Ghi Sổ',
    date: '2026-05-08',
  }) as Invoice;
  await plain.append('items', {
    item: 'Dịch vụ Đơn',
    quantity: 1,
    rate: fyo.pesa(1000),
  });
  await plain.sync();
  const getDoc = fyo.doc.getDoc.bind(fyo.doc);
  let loads = 0;
  fyo.doc.getDoc = (async (...args: Parameters<typeof getDoc>) => {
    loads += 1;
    return getDoc(...args);
  }) as typeof fyo.doc.getDoc;
  let picked: unknown[] = [];
  try {
    picked = await orderCheckDocs(fyo, [{ schemaName: SI, name: plain.name! }]);
  } finally {
    fyo.doc.getDoc = getDoc;
  }
  t.deepEqual(
    [picked, loads],
    [[], 0],
    'no document naming an order: none picked, none loaded'
  );
  t.equal(
    await outcome(() =>
      tool('request_batch_approval', {
        documents: [{ schemaName: SI, name: plain.name }],
      })
    ),
    'passed',
    'and the batch is requested as before'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
