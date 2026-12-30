/**
 * Pacioli: what is said beside a closed order (agent-tools/closedOrder.ts), by
 * the agent's own tools and on the owner's page: what can still be invoiced,
 * units that went back and are on an invoice, and the cancel of an invoice
 * whose units the order won't take again. Each number was worked out by hand
 * from the units in the test's own words. Synthetic company; rule 9.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { approvalRead } from '../approvalRead';
import { decideApproval, getApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-closed-orders-01';
const WHO = {
  decision: 'approve' as const,
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'đã xem',
};
const [GOODS, SERVICE] = ['Bàn Mẫu', 'Lắp Đặt Mẫu'];
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `closed-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử nghiệm',
    ...input,
  });
const refused = async (run: Promise<unknown>) => {
  try {
    await run;
  } catch (e) {
    return e as Any;
  }
  return null;
};
const ask = async (doc: Any, action = 'submit') =>
  (
    await write('request_approval', {
      schemaName: doc.schemaName,
      name: doc.name,
      action,
    })
  ).approval;
const post = async (doc: Any) => {
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: doc.schemaName, name: doc.name }],
  });
  await decideBatch(fyo, batch.id, WHO, TOKEN);
  const out = await write('submit_batch', { batchId: batch.id });
  if (!out.complete) throw new Error(JSON.stringify(out.stoppedAt));
  return doc;
};
/** What the owner's page reads. */
const page = async (id: string) =>
  approvalRead(fyo, (await getApproval(fyo, id))!);

/** An order for 10 of the goods, and 2 of the service if asked. */
async function order(sale: boolean, services = 0) {
  const made = await write(
    sale ? 'create_draft_sales_order' : 'create_draft_purchase_order',
    {
      party: sale ? 'Khách Mẫu' : 'NCC Mẫu',
      date: '2026-05-01',
      items: [
        { item: GOODS, quantity: 10, rate: '600000', tax: null },
        ...(services
          ? [{ item: SERVICE, quantity: services, rate: '500000', tax: null }]
          : []),
      ],
    }
  );
  const name = made.name as string;
  await write('confirm_order', { order: name });
  const get = async () => (await read('get_order', { order: name })).order;
  const lines = (await get()).progress.lines as Any[];
  const at = (item: string) => lines.find((l) => l.item === item).orderItem;
  const of = (quantity: number, item = GOODS) => [
    { orderItem: at(item), quantity },
  ];
  return {
    name,
    get,
    of,
    deliver: async (n: number) =>
      post(
        (
          await write(
            sale ? 'draft_shipment_from_order' : 'draft_receipt_from_order',
            {
              ...{ order: name, date: '2026-05-03', location: 'Kho Mẫu' },
              lines: of(n),
            }
          )
        ).draft
      ),
    invoice: async (n?: number, item = GOODS) =>
      (
        await write('draft_invoice_from_order', {
          ...{ order: name, date: '2026-05-06' },
          ...(n ? { lines: of(n, item) } : {}),
        })
      ).draft,
    close: () => write('close_order', { order: name }),
  };
}
const back = async (doc: Any, quantity: number) => {
  const { schemaName, name } = doc;
  const made = await write('draft_stock_return', {
    against: { schemaName, name },
    lines: [{ item: GOODS, quantity }],
    date: '2026-05-05',
    ...(schemaName === 'Shipment' ? { invoiceSent: false } : {}),
  });
  return post({ schemaName, name: (made.draft ?? made).name });
};

test('masters', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'Khách Mẫu', role: 'Customer' });
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  await write('create_item', {
    ...{ name: GOODS, for: 'Both', itemType: 'Product', trackItem: true },
    ...{ incomeAccount: accountName('5111'), tax: null, rate: '1000000' },
  });
  await write('create_item', {
    ...{ name: SERVICE, for: 'Both', itemType: 'Service' },
    incomeAccount: accountName('5113-05'),
    ...{ expenseAccount: accountName('632'), tax: null, rate: '500000' },
  });
  for (let i = 0; i < 3; i++) await (await order(false)).deliver(10);
  t.pass('thirty in stock to sell');
  t.end();
});

for (const sale of [false, true]) {
  const side = sale ? 'sale' : 'purchase';

  test(`${side}: before it is closed and after, what can be invoiced`, async (t) => {
    const o = await order(sale, 2);
    const first = (await o.get()).deliveredNotInvoiced;
    t.deepEqual(
      [first.goods, first.services.map((x: Any) => x.units)],
      [[], [2]],
      'nothing delivered: only the service is named'
    );
    await o.deliver(4);
    const open = (await o.get()).deliveredNotInvoiced;
    t.deepEqual(
      open.goods.map((x: Any) => [x.item, x.units]),
      [[GOODS, 4]]
    );
    t.match(
      open.words.en,
      sale
        ? /^Shipped and not invoiced yet: Bàn Mẫu: 4\. .*after it is closed/
        : /^Received and not billed yet: Bàn Mẫu: 4\. You can still .*goods receipt after the order is closed/
    );
    t.match(open.words.en, /Lắp Đặt Mẫu: 2\. Once the order is closed/);
    const { order: closed } = await o.close();
    t.equal(closed.deliveredNotInvoiced.goods[0].units, 4, 'its answer has it');
    const said = closed.deliveredNotInvoiced.words.en as string;
    t.match(
      said,
      sale
        ? /Bàn Mẫu: 4\. You can still invoice this from the order\./
        : /Bàn Mẫu: 4\. You can still enter the bill from the goods receipt\./
    );
    t.equal(
      said.includes('series and number go on both bills'),
      !sale,
      'Vietnam'
    );
    const all = await o.invoice();
    t.equal(
      (await o.get()).deliveredNotInvoiced.goods[0].units,
      4,
      'a draft is no invoice yet'
    );
    t.notOk((await ask(all)).closedOrder, 'the four as offered: nothing said');
    await post(all);
    const after = (await o.get()).deliveredNotInvoiced;
    t.deepEqual(after.goods, [], 'invoiced');
    const service = await refused(o.invoice(1, SERVICE));
    t.equal(service?.details?.reason, 'ORDER_NOT_OPEN', service?.message);
    t.end();
  });

  test(`${side}: units that went back are on the invoice`, async (t) => {
    const o = await order(sale);
    const goods = await o.deliver(4);
    await back(goods, 1);
    await o.close();
    t.equal((await o.get()).deliveredNotInvoiced.goods[0].units, 3);
    const three = await o.invoice(3);
    const first = await ask(three);
    t.notOk(first.closedOrder, 'three: nothing went back of it');
    await decideApproval(fyo, first.id, { ...WHO, decision: 'reject' }, TOKEN);
    await write('discard_draft', {
      schemaName: three.schemaName,
      name: three.name,
    });
    const four = await o.invoice(4);
    const asked = await ask(four);
    t.deepEqual(
      [asked.closedOrder?.kind, asked.closedOrder?.goods],
      ['back', [{ item: GOODS, units: 1 }]],
      'the agent is told'
    );
    const shown = await page(asked.id);
    t.deepEqual(
      shown.closedOrder,
      asked.closedOrder,
      'and the owner reads the same'
    );
    t.match(
      asked.closedOrder.words.en,
      sale ? /credit note has to come too/ : /debit note has to come too/
    );
    await post(four);
    t.pass('it posts all the same');
    t.end();
  });

  test(`${side}: the cancel of an invoice that the order won't take again`, async (t) => {
    const o = await order(sale);
    await o.deliver(4);
    const ten = await post(await o.invoice(10));
    const early = await ask(ten, 'cancel');
    t.notOk(early.closedOrder, 'the order is open: nothing said');
    await o.close();
    const asked = await ask(ten, 'cancel');
    t.deepEqual(
      [asked.closedOrder?.kind, asked.closedOrder?.goods],
      ['cancel', [{ item: GOODS, units: 6 }]],
      'ten invoiced, four delivered: six are lost'
    );
    const shown = await page(asked.id);
    t.deepEqual(shown.closedOrder, asked.closedOrder);
    await decideApproval(fyo, asked.id, WHO, TOKEN);
    await write('cancel_document', {
      schemaName: ten.schemaName,
      name: ten.name,
    });
    const six = await refused(o.invoice(6));
    t.equal(six?.details?.reason, 'OVER_ORDER', 'so it is');
    t.equal((await o.get()).deliveredNotInvoiced.goods[0].units, 4);
    t.equal(
      asked.closedOrder.words.en.includes('series and number go on both bills'),
      !sale
    );
    // The advice, followed: six on an invoice of their own, and what was
    // delivered from the order again.
    const own = await write(
      sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        party: sale ? 'Khách Mẫu' : 'NCC Mẫu',
        date: '2026-05-07',
        items: [{ item: GOODS, quantity: 6, rate: '600000', tax: null }],
      }
    );
    await post({ schemaName: ten.schemaName, name: own.name });
    await post(await o.invoice(4));
    t.notOk((await o.get()).deliveredNotInvoiced, 'nothing is left');
    t.pass('it posts');
    t.end();
  });

  test(`${side}: the same goods from the order and from their delivery`, async (t) => {
    const o = await order(sale);
    const goods = await o.deliver(4);
    await o.close();
    const { schemaName, name } = await o.invoice(4);
    const made = await write(
      sale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
      { [sale ? 'shipment' : 'receipt']: goods.name, date: '2026-05-06' }
    );
    const again = { schemaName, name: (made.draft ?? made).name };
    const documents = [{ schemaName, name }, again];
    const both = await refused(write('request_batch_approval', { documents }));
    t.match(String(both?.message), /4 invoiced before this/, 'one batch');
    await post(documents[0]);
    const late = await refused(post(again));
    t.match(String(late?.message), /4 invoiced before this/, 'or one by one');
    const twice = await write(
      sale ? 'draft_shipment_from_invoice' : 'draft_receipt_from_invoice',
      { invoice: name, date: '2026-05-07', location: 'Kho Mẫu' }
    );
    const goodsAgain = await refused(
      post({
        schemaName: goods.schemaName,
        name: (twice.draft ?? twice).name,
      })
    );
    t.match(
      String(goodsAgain?.message),
      /is closed; only a confirmed order/,
      'nor do the goods come in, or leave, a second time'
    );
    t.end();
  });

  test(`${side}: nothing is said where all of it was delivered`, async (t) => {
    const o = await order(sale);
    await o.deliver(4);
    const four = await post(await o.invoice(4));
    await o.close();
    t.notOk((await o.get()).deliveredNotInvoiced);
    t.notOk((await ask(four, 'cancel')).closedOrder);
    t.end();
  });
}

test('outside Vietnam: no word of the VAT invoice’s number', async (t) => {
  const o = await order(false);
  await o.deliver(4);
  await o.close();
  const settings = fyo.singles.SystemSettings as unknown as Any;
  const { countryCode } = settings;
  settings.countryCode = 'pl';
  const { words } = (await o.get()).deliveredNotInvoiced;
  settings.countryCode = countryCode;
  t.match(words.en, /goods receipt/);
  t.notOk(words.en.includes('series and number'));
  t.end();
});

closeTestFyo(fyo, __filename);
