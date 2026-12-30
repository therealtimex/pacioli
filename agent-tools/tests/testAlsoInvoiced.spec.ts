/**
 * Goods of an order that were invoiced by themselves, on an invoice that names
 * no order (up to v0.4.90 the only way once an order was closed): the order,
 * the draft's answer, its approval and a batch name that invoice and ask. A
 * question, never a refusal; silent where a delivery covers it.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { approvalRead } from '../approvalRead';
import { decideApproval, getApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeAll } from './vatCompany287';
import { goods as companyWithGoods } from './vatGoods287';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-also-invoiced';
const WHO = {
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'đã xem',
};
const [BAN, GHE] = ['Bàn Mẫu', 'Ghế Mẫu'];
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  call(tool, {
    idempotencyKey: `also-invoiced-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử',
    ...input,
  });
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name })).approval;
async function post(schemaName: string, name: string): Promise<string> {
  const { id } = await ask(schemaName, name);
  await decideApproval(fyo, id, { ...WHO, decision: 'approve' }, TOKEN);
  await write('submit_document', { schemaName, name });
  return name;
}
const page = async (id: string) =>
  approvalRead(fyo, (await getApproval(fyo, id))!) as Any;

async function company(sale: boolean) {
  const party = `${sale ? 'Khách' : 'NCC'} ${++seq}`;
  await write('create_party', {
    name: party,
    role: sale ? 'Customer' : 'Supplier',
  });
  const INV = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  const MOVE = sale ? 'Shipment' : 'PurchaseReceipt';
  const alone = async (
    quantity: number,
    { date = '2026-05-08', item = BAN, of = party, rate = '600000' } = {}
  ) =>
    (
      await write(
        sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
        { party: of, date, items: [{ item, quantity, rate, tax: null }] }
      )
    ).name as string;
  return {
    party,
    INV,
    MOVE,
    alone,
    order: async (lines: [string, number][], close = true) => {
      const { name } = await write(
        sale ? 'create_draft_sales_order' : 'create_draft_purchase_order',
        {
          party,
          date: '2026-05-01',
          items: lines.map(([item]) => ({
            item,
            quantity: 10,
            rate: '600000',
            tax: null,
          })),
        }
      );
      await write('confirm_order', { order: name });
      const get = async () => (await call('get_order', { order: name })).order;
      const all = (await get()).progress.lines as Any[];
      const of = lines
        .filter(([, n]) => n)
        .map(([item, quantity]) => ({
          orderItem: all.find((l) => l.item === item).orderItem,
          quantity,
        }));
      let moved = '';
      if (of.length)
        moved = await post(
          MOVE,
          (
            await write(
              sale ? 'draft_shipment_from_order' : 'draft_receipt_from_order',
              {
                order: name,
                date: '2026-05-03',
                location: 'Kho Mẫu',
                lines: of,
              }
            )
          ).draft.name
        );
      if (close) await write('close_order', { order: name });
      return {
        name,
        get,
        moved,
        said: async () => (await get()).deliveredNotInvoiced,
        draft: (quantity?: number) =>
          write('draft_invoice_from_order', {
            order: name,
            date: '2026-05-10',
            ...(quantity ? { lines: [{ ...of[0], quantity }] } : {}),
          }),
        fromMove: () =>
          write(
            sale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
            { [sale ? 'shipment' : 'receipt']: moved, date: '2026-05-10' }
          ),
      };
    },
  };
}
const named = (d: Any) =>
  ((d?.invoices ?? d?.documents ?? []) as Any[]).map((x) => x.name);
/** What is owed on all posted invoices of this party. */
const owed = async (schemaName: string, party: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['outstandingAmount'],
      filters: { party, submitted: true, cancelled: false },
    })) as Any[]
  ).reduce((n, r) => n + Number(r.outstandingAmount), 0);

test('masters', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'NCC Kho', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  for (const name of [BAN, GHE])
    await write('create_item', {
      ...{ name, for: 'Both', itemType: 'Product', trackItem: true },
      ...{ incomeAccount: accountName('5111'), tax: null, rate: '1000000' },
    });
  await post(
    'PurchaseReceipt',
    (
      await write('create_draft_purchase_receipt', {
        party: 'NCC Kho',
        date: '2026-01-02',
        items: [BAN, GHE].map((item) => ({
          ...{ item, quantity: 200, rate: '400000', location: 'Kho Mẫu' },
        })),
      })
    ).name
  );
  t.end();
});

for (const sale of [true, false]) {
  const side = sale ? 'sale' : 'purchase';

  for (const close of [true, false])
    test(`${side}, ${
      close ? 'closed' : 'open'
    }: invoiced by itself, then from the order`, async (t) => {
      const c = await company(sale);
      const o = await c.order([[BAN, 4]], close);
      t.notOk((await o.said()).maybeInvoiced, 'nothing by itself yet');
      const alone = await post(c.INV, await c.alone(4));
      const said = await o.said();
      t.deepEqual(
        said.maybeInvoiced.map((x: Any) => [x.name, x.goods]),
        [[alone, [{ item: BAN, units: 4 }]]]
      );
      t.doesNotMatch(said.words.en, /You can still/, 'no invitation');
      t.match(
        said.words.en,
        new RegExp(`There is also ${alone} of 8 May 2026`)
      );
      t.match(said.words.en, /with Bàn Mẫu \(4\)\.\nWere these goods/);

      const made = await o.draft();
      t.deepEqual(named(made.maybeInvoiced), [alone]);
      t.match(made.maybeInvoiced.ifSame, /^Ask the Human whether/);
      t.equal(/3389|issue 460/.test(made.maybeInvoiced.ifSame), !sale);
      const asked = await ask(c.INV, made.draft.name);
      const p = await page(asked.id);
      t.deepEqual([p.maybeTwice.of, named(p.maybeTwice)], [c.INV, [alone]]);
      t.match(p.maybeTwice.documents[0].words.en, /Bàn Mẫu \(4\) too/);
      t.match(p.maybeTwice.documents[0].words.en, /only some of them\?/);
      await decideApproval(
        fyo,
        asked.id,
        { ...WHO, decision: 'reject' },
        TOKEN
      );
      await write('discard_draft', {
        schemaName: c.INV,
        name: made.draft.name,
      });

      const other = await o.fromMove();
      t.deepEqual(named(other.maybeInvoiced), [alone], 'from the delivery');
      const again = await ask(c.INV, other.name);
      t.deepEqual(named((await page(again.id)).maybeTwice), [alone]);
      await decideApproval(
        fyo,
        again.id,
        { ...WHO, decision: 'approve' },
        TOKEN
      );
      await write('submit_document', { schemaName: c.INV, name: other.name });
      t.equal(await owed(c.INV, c.party), 4800000, 'never refused');
      t.end();
    });

  test(`${side}: only some of the goods`, async (t) => {
    const c = await company(sale);
    const o = await c.order([
      [BAN, 4],
      [GHE, 3],
    ]);
    const alone = await post(c.INV, await c.alone(1));
    const { words, maybeInvoiced } = await o.said();
    t.deepEqual(named({ invoices: maybeInvoiced }), [alone]);
    t.match(words.en, /from the order: Bàn Mẫu: 4\. There is also .*\(1\)/);
    t.match(
      words.en,
      /yet: Ghế Mẫu: 3\. You can still/,
      'the chairs as before'
    );
    t.match(words.vi, /Còn có .* ngày /);
    t.end();
  });

  test(`${side}: 10 delivered, 4 by itself: lowered to 6 it is silent`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 10]]);
    const alone = await post(c.INV, await c.alone(4));
    const ten = await o.draft();
    t.deepEqual(named(ten.maybeInvoiced), [alone], '10 + 4 > 10');
    const line = (await o.get()).progress.lines[0].orderItem;
    await write('update_draft_invoice', {
      schemaName: c.INV,
      name: ten.draft.name,
      party: c.party,
      date: '2026-05-10',
      items: [
        {
          ...{ item: BAN, quantity: 6 },
          rate: '600000',
          tax: null,
          orderItem: line,
        },
      ],
    });
    const asked = await ask(c.INV, ten.draft.name);
    t.notOk((await page(asked.id)).maybeTwice, '6 + 4 = 10');
    await decideApproval(fyo, asked.id, { ...WHO, decision: 'approve' }, TOKEN);
    await write('submit_document', { schemaName: c.INV, name: ten.draft.name });
    const four = await o.draft();
    t.deepEqual(named(four.maybeInvoiced), [alone], '4 + 4 > 4');
    t.end();
  });

  test(`${side}: 6 and 4 of the order in one batch, 4 by itself`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 10]]);
    const alone = await post(c.INV, await c.alone(4));
    const drafts = [await o.draft(6), await o.draft(4)];
    t.deepEqual(
      drafts.map((d) => named(d.maybeInvoiced)),
      [[], []],
      'each fits by itself'
    );
    const { batch } = await write('request_batch_approval', {
      documents: drafts.map((d) => ({
        schemaName: c.INV,
        name: d.draft.name,
      })),
    });
    t.deepEqual(
      (batch.maybeTwices ?? []).map((x: Any) => named(x)),
      [[alone], [alone]],
      '6 + 4 + 4 > 10'
    );
    t.end();
  });

  test(`${side}: silent where it is for other goods`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 4]]);
    const silent = async (why: string) => {
      t.notOk((await o.said()).maybeInvoiced, why);
      t.match((await o.said()).words.en, /You can still/);
    };
    await post(c.INV, await c.alone(4, { item: GHE }));
    await silent('another item');
    await post(c.INV, await c.alone(4, { date: '2026-04-30' }));
    await silent('before the order');
    const other = await company(sale);
    await post(c.INV, await c.alone(4, { of: other.party }));
    await silent('another party');
    await c.alone(4);
    await silent('a draft');
    await post(c.INV, await c.alone(4, { rate: '0' })).catch(() => null);
    await silent('free of charge');
    t.end();
  });

  test(`${side}: silent once a delivery of its own covers it`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 4]]);
    const alone = await post(c.INV, await c.alone(5));
    t.deepEqual(named({ invoices: (await o.said()).maybeInvoiced }), [alone]);
    await post(
      c.MOVE,
      (
        await write(
          sale ? 'draft_shipment_from_invoice' : 'draft_receipt_from_invoice',
          { invoice: alone, date: '2026-05-09', location: 'Kho Mẫu' }
        )
      ).name
    );
    t.notOk((await o.said()).maybeInvoiced, 'made from it');

    const typed = await post(c.INV, await c.alone(2));
    t.deepEqual(named({ invoices: (await o.said()).maybeInvoiced }), [typed]);
    await post(
      c.MOVE,
      (
        await write(
          sale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
          {
            party: c.party,
            date: '2026-05-09',
            items: [
              {
                ...{ item: BAN, quantity: 2, rate: '600000' },
                location: 'Kho Mẫu',
              },
            ],
          }
        )
      ).name
    );
    t.notOk((await o.said()).maybeInvoiced, 'typed, no link between the two');
    t.end();
  });

  test(`${side}: a note for a part keeps the question, notes for all end it`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 4]]);
    const alone = await post(c.INV, await c.alone(4));
    const note = async (quantity: number) =>
      post(
        c.INV,
        (
          await write('create_draft_credit_note', {
            invoiceType: c.INV,
            invoice: alone,
            date: '2026-05-09',
            returnReason: 'giảm giá',
            lines: [{ item: BAN, quantity }],
          })
        ).name
      );
    await note(3);
    t.deepEqual(named({ invoices: (await o.said()).maybeInvoiced }), [alone]);
    await note(1);
    t.notOk((await o.said()).maybeInvoiced, 'nothing is owed on it');
    t.end();
  });

  test(`${side}: both in one batch`, async (t) => {
    const c = await company(sale);
    const o = await c.order([[BAN, 4]]);
    const alone = await c.alone(4);
    const made = await o.draft();
    const { batch } = await write('request_batch_approval', {
      documents: [made.draft.name, alone].map((name) => ({
        schemaName: c.INV,
        name,
      })),
    });
    t.deepEqual(
      (batch.maybeTwices ?? []).map((x: Any) => [x.name, named(x)]),
      [[made.draft.name, [alone]]]
    );
    t.end();
  });
}

test('sale: other goods, that left without a shipment: asked, then approved', async (t) => {
  const c = await company(true);
  const o = await c.order([[BAN, 4]]);
  const alone = await post(c.INV, await c.alone(4));
  const made = await o.draft();
  t.deepEqual(named(made.maybeInvoiced), [alone], 'it can’t know: it asks');
  await post(c.INV, made.draft.name);
  t.equal(await owed(c.INV, c.party), 4800000, 'both are owed');
  t.notOk(await o.said(), 'nothing left on the order');
  t.end();
});

// Billed by itself, then the order closed and nothing billed again: goods
// received, not yet invoiced is at 0, but for VAT that isn't deducted (460).
for (const [kind, left] of [
  ['tt133', 0],
  ['household', 36000],
] as const)
  test(`purchase, ${kind}: billed by itself: what stays on 3389`, async (t) => {
    const g: Any = await companyWithGoods('FIFO', kind);
    const item = await g.item(90000);
    const submit = async (schemaName: string, name: string) =>
      (await g.fyo.doc.getDoc(schemaName, name)).submit();
    const { name: order } = await g.write('create_draft_purchase_order', {
      party: 'NCC',
      date: '2026-11-01',
      items: [{ item, quantity: 10, rate: '90000', tax: 'VAT-10-IN' }],
    });
    const { order: confirmed } = await g.write('confirm_order', { order });
    const { orderItem } = confirmed.progress.lines[0];
    const came = await g.write('draft_receipt_from_order', {
      order,
      date: '2026-11-02',
      location: g.location,
      lines: [{ orderItem, quantity: 4 }],
    });
    await submit('PurchaseReceipt', came.draft.name);
    const bill = await g.write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: '2026-11-04',
      items: [{ item, quantity: 4, rate: '90000', tax: 'VAT-10-IN' }],
    });
    await submit('PurchaseInvoice', bill.name);
    const closed = await g.write('close_order', { order });
    t.deepEqual(
      named({ invoices: closed.order.deliveredNotInvoiced.maybeInvoiced }),
      [bill.name]
    );
    const b = await g.balances('3389', '331');
    t.equal(Math.round(b['3389'] ?? 0), left, '3389');
    t.equal(Math.round(b['331']), -396000, 'owed once');
    t.end();
  });

test('close', async (t) => {
  await closeAll();
  t.end();
});
closeTestFyo(fyo, __filename);
