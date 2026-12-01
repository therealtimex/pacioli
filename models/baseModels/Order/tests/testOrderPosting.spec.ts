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
import { getTestFyo } from 'tests/helpers';
import { Order } from '../Order';
import { closeOrder, confirmOrder } from '../orderActions';
import { draftInvoiceFromOrder } from '../orderDocuments';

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
    /is closed; only a confirmed order is fulfilled/,
    'a closed order: refused'
  );
  const note = (await (await inv(a)).getReturnDoc())!;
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

test('cleanup', async () => {
  await fyo.close();
});
