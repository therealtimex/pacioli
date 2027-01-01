/**
 * Issue 466: an invoice or bill typed by itself, for goods that an order's or
 * a delivery's invoice has already. The draft's answer, its approval and a
 * batch ask; it is never refused. Silent where it is likely right: a delivery
 * covers it, more units, other goods or numbers, or a customer who is invoiced
 * before the goods leave. Synthetic company; every name and figure is made up
 * (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { approvalRead } from '../approvalRead';
import { decideApproval, getApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-invoiced-again';
const WHO = {
  approverId: 'chu',
  approverKind: 'human' as const,
  reason: 'đã xem',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  call(tool, {
    idempotencyKey: `invoiced-again-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử',
    ...input,
  });
const nameOf = (r: Any) => (r.draft?.name ?? r.name) as string;
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name })).approval;
async function post(schemaName: string, name: string): Promise<string> {
  const { id } = await ask(schemaName, name);
  await decideApproval(fyo, id, { ...WHO, decision: 'approve' }, TOKEN);
  await write('submit_document', { schemaName, name });
  return name;
}
const named = (d: Any) =>
  ((d?.invoices ?? d?.documents ?? []) as Any[]).map((x) => x.name);
const day = (n: number) => `2026-06-${String(n).padStart(2, '0')}`;

/** A customer or supplier of its own, with two items of its own. */
async function company(sale: boolean) {
  const party = `${sale ? 'Khách' : 'NCC'} ${++seq}`;
  const [item, other] = [`Bàn ${seq}`, `Ghế ${seq}`];
  await write('create_party', {
    name: party,
    role: sale ? 'Customer' : 'Supplier',
  });
  for (const name of [item, other]) {
    await write('create_item', {
      ...{ name, for: 'Both', itemType: 'Product', trackItem: true },
      ...{ incomeAccount: accountName('5111'), tax: null, rate: '600000' },
    });
    await post(
      'PurchaseReceipt',
      nameOf(
        await write('create_draft_purchase_receipt', {
          party: 'NCC Kho',
          date: '2024-01-02',
          items: [
            { item: name, quantity: 500, rate: '400000', location: 'Kho Mẫu' },
          ],
        })
      )
    );
  }
  const INV = sale ? 'SalesInvoice' : 'PurchaseInvoice';
  const MOVE = sale ? 'Shipment' : 'PurchaseReceipt';
  const lineOf = async (order: string) =>
    (await call('get_order', { order })).order.progress.lines[0]
      .orderItem as string;
  const typed = (
    quantity: number,
    date = day(10),
    o: { rate?: string; item?: string; more?: Any[]; top?: Any } = {}
  ) =>
    write(
      sale ? 'create_draft_sales_invoice' : 'create_draft_purchase_invoice',
      {
        ...{ party, date },
        items: [
          // Another price: the control for the same bill goes by the total.
          ...[{ item: o.item ?? item, quantity, rate: o.rate ?? '590000' }],
          ...(o.more ?? []),
        ].map((l) => ({ ...l, tax: null })),
        ...o.top,
      }
    );
  const c = {
    ...{ party, item, other, INV, MOVE, typed },
    order: async (quantity: number, date = day(1), free = 0) => {
      const { name } = await write(
        sale ? 'create_draft_sales_order' : 'create_draft_purchase_order',
        {
          ...{ party, date },
          items: [
            { item, quantity, rate: '600000', tax: null },
            ...(free ? [{ item, quantity: free, rate: '0', tax: null }] : []),
          ],
        }
      );
      await write('confirm_order', { order: name });
      return name as string;
    },
    /** Delivered from the order. */
    move: async (order: string, quantity: number, date = day(3)) =>
      post(
        MOVE,
        nameOf(
          await write(
            sale ? 'draft_shipment_from_order' : 'draft_receipt_from_order',
            {
              ...{ order, date, location: 'Kho Mẫu' },
              lines: [{ orderItem: await lineOf(order), quantity }],
            }
          )
        )
      ),
    bill: async (order: string, quantity: number, date = day(5)) =>
      post(
        INV,
        nameOf(
          await write('draft_invoice_from_order', {
            ...{ order, date },
            lines: [{ orderItem: await lineOf(order), quantity }],
          })
        )
      ),
    /** A delivery typed by itself. */
    moveDraft: async (quantity: number, date = day(3)) =>
      nameOf(
        await write(
          sale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
          {
            ...{ party, date },
            items: [{ item, quantity, rate: '600000', location: 'Kho Mẫu' }],
          }
        )
      ),
    moveAlone: async (quantity: number, date = day(3)) =>
      post(MOVE, await c.moveDraft(quantity, date)),
    /** The invoice made from a delivery. */
    billMove: async (move: string, date = day(5)) =>
      post(
        INV,
        nameOf(
          await write(
            sale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
            { [sale ? 'shipment' : 'receipt']: move, date }
          )
        )
      ),
    /** The delivery made from an invoice, on the invoice's day. */
    moveBill: async (invoice: string, date?: string) =>
      post(
        MOVE,
        nameOf(
          await write(
            sale ? 'draft_shipment_from_invoice' : 'draft_receipt_from_invoice',
            { invoice, location: 'Kho Mẫu', ...(date ? { date } : {}) }
          )
        )
      ),
    credit: async (invoice: string, quantity: number, of = item) =>
      post(
        INV,
        nameOf(
          await write('create_draft_credit_note', {
            ...{ invoiceType: INV, invoice, date: day(6) },
            returnReason: 'x',
            lines: [{ item: of, quantity }],
          })
        )
      ),
    /** Ordered, delivered and invoiced. */
    full: async (quantity = 4) => {
      const order = await c.order(quantity);
      await c.move(order, quantity);
      return c.bill(order, quantity);
    },
  };
  return c;
}
const page = async (schemaName: string, name: string) =>
  (await approvalRead(
    fyo,
    (await getApproval(fyo, (await ask(schemaName, name)).id))!
  )) as Any;

test('masters', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: 'NCC Kho', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  t.end();
});

for (const sale of [true, false]) {
  const side = sale ? 'sale' : 'purchase';
  type C = Awaited<ReturnType<typeof company>>;
  /** What the draft's answer and its approval name. */
  const asks = async (
    t: test.Test,
    c: C,
    d: Any,
    names: string[],
    why: string
  ) => {
    t.deepEqual(named(d.maybeInvoiced).sort(), [...names].sort(), why);
    const p = await page(c.INV, nameOf(d));
    t.deepEqual(named(p.maybeTwice).sort(), [...names].sort(), `page: ${why}`);
    return p;
  };

  test(`${side}: ordered, delivered, invoiced, and typed again`, async (t) => {
    const c = await company(sale);
    const first = await c.full();
    const d = await c.typed(4);
    const p = await asks(t, c, d, [first], 'asked');
    const [{ words, fact, items }] = p.maybeTwice.documents;
    t.equal(p.maybeTwice.of, c.INV);
    t.deepEqual(items, [c.item]);
    t.match(
      words.en,
      new RegExp(`${first} dated 5 Jun 2026 .* includes ${c.item} \\(4\\)`)
    );
    t.ok(words.en.startsWith(fact.en) && /don’t approve it/.test(words.en));
    for (const lang of ['en', 'vi', 'pl']) t.doesNotMatch(words[lang], /[{}]/);
    t.match(d.maybeInvoiced.ifSame, /ask the Human whether/);
    t.notOk(p.needsPerson, 'whoever may approve it today still may');
    t.equal(p.contentHash, p.currentContentHash);
    await post(c.INV, nameOf(d));
    t.pass('never refused');
    t.end();
  });

  test(`${side}: other ways to the same goods`, async (t) => {
    const a = await company(sale);
    const made = await a.billMove(await a.moveAlone(4));
    await asks(t, a, await a.typed(4), [made], 'from a delivery, no order');

    const g = await company(sale);
    const early = await g.billMove(await g.moveAlone(4, day(5)), day(4));
    await asks(
      t,
      g,
      await g.typed(4),
      [early],
      'made from a delivery, though dated before it'
    );

    const b = await company(sale);
    const order = await b.order(10);
    await b.move(order, 10);
    const [six, four] = [
      await b.bill(order, 6),
      await b.bill(order, 4, day(6)),
    ];
    await asks(t, b, await b.typed(10), [six, four], '6 and 4, then 10');

    const e = await company(sale);
    const one = await e.full();
    await asks(t, e, await e.typed(2), [one], 'two of the four');

    const f = await company(sale);
    const two = await f.full();
    const more = [{ item: f.other, quantity: 1, rate: '600000' }];
    const p = await asks(
      t,
      f,
      await f.typed(4, day(10), { more }),
      [two],
      'with other goods'
    );
    t.deepEqual(p.maybeTwice.documents[0].items, [f.item], 'only these');
    t.end();
  });

  test(`${side}: silent where it is likely right`, async (t) => {
    const a = await company(sale);
    await a.full();
    await asks(t, a, await a.typed(7), [], 'more units than that');
    await asks(
      t,
      a,
      await a.typed(4, day(10), { item: a.other }),
      [],
      'other goods'
    );
    await asks(t, a, await a.typed(4, '2026-07-07'), [], '32 days later');
    await a.moveAlone(2, day(8));
    const half = (await a.typed(4)).maybeInvoiced;
    t.equal(half?.count, 1, 'two of the four still open: asked');
    await a.moveAlone(2, day(9));
    await asks(t, a, await a.typed(4), [], 'a delivery of its own');

    const b = await company(sale);
    await b.credit(await b.full(), 4);
    await asks(t, b, await b.typed(4), [], 'the first is credited in full');

    const e = await company(sale);
    await e.typed(4);
    await asks(t, e, await e.typed(4, day(11)), [], 'only a draft');
    await post(e.INV, nameOf(await e.typed(4, day(12))));
    await asks(t, e, await e.typed(4, day(13)), [], 'typed by itself, both');
    t.end();
  });

  test(`${side}: an invoice for a service only is no habit`, async (t) => {
    const c = await company(sale);
    const service = `Tư vấn ${seq}`;
    await write('create_item', {
      ...{ name: service, for: 'Both', itemType: 'Service' },
      ...{ incomeAccount: accountName('5111'), tax: null, rate: '590000' },
      expenseAccount: accountName('811'),
    });
    await post(c.INV, nameOf(await c.typed(1, day(1), { item: service })));
    const first = await c.full();
    await asks(t, c, await c.typed(4), [first], 'it has no goods to wait for');
    t.end();
  });

  test(`${side}: silent where invoices come before the goods`, async (t) => {
    const a = await company(sale);
    const order = await a.order(4);
    await a.bill(order, 4, day(3));
    await asks(t, a, await a.typed(4), [], 'not delivered yet');
    await a.move(order, 4, day(3));
    await asks(
      t,
      a,
      await a.typed(4, day(11)),
      [],
      'both on one day, the invoice first'
    );

    const b = await company(sale);
    await b.full();
    await b.moveBill(await post(b.INV, nameOf(await b.typed(3, day(7)))));
    await asks(
      t,
      b,
      await b.typed(3),
      [],
      'delivered from an invoice on its own day'
    );

    const e = await company(sale);
    const same = await e.order(4);
    await e.move(same, 4, day(5));
    const first = await e.bill(same, 4, day(5));
    await asks(
      t,
      e,
      await e.typed(4),
      [first],
      'both on one day, the goods first'
    );
    t.end();
  });

  test(`${side}: a delivery covers one invoice only`, async (t) => {
    const c = await company(sale);
    const order = await c.order(4);
    const moved = await c.move(order, 4);
    const slip = await c.typed(4, day(5));
    await asks(t, c, slip, [], 'the first invoice of these goods');
    const open = slip.notInvoicedYet;
    t.equal(!!open, sale, 'the agent is told of the shipment, of no receipt');
    if (sale)
      t.deepEqual(
        [named({ invoices: open.shipments }), open.shipments[0].goods],
        [[moved], [{ item: c.item, units: 4 }]]
      );
    t.notOk((await page(c.INV, nameOf(slip))).notInvoicedYet, 'on no page');
    await post(c.INV, nameOf(slip));
    const second = await c.full(2);
    await asks(
      t,
      c,
      await c.typed(2),
      [second],
      'the slip’s goods are used up'
    );

    const b = await company(sale);
    await b.full();
    for (let n = 6; n < 16; n++) {
      await b.moveAlone(4, day(n));
      const d = await b.typed(4, day(n), { rate: `${590000 + n}` });
      t.notOk(d.maybeInvoiced, `its own delivery, ${n}`);
      await post(b.INV, nameOf(d));
    }
    t.end();
  });

  test(`${side}: a wrong one that was credited doesn't silence it`, async (t) => {
    const c = await company(sale);
    const first = await c.full();
    const wrong = await post(c.INV, nameOf(await c.typed(4, day(6))));
    await asks(t, c, await c.typed(4), [], 'posted without goods: silent');
    await c.credit(wrong, 4);
    await asks(t, c, await c.typed(4), [first], 'put right: asked again');
    await c.moveAlone(4, day(8));
    const right = await c.typed(4, day(9));
    t.notOk(right.maybeInvoiced, 'the next one has its own delivery');
    await post(c.INV, nameOf(right));
    await asks(
      t,
      c,
      await c.typed(4),
      [first],
      'which the wrong one didn’t take'
    );
    t.end();
  });

  test(`${side}: a customer or supplier of two years`, async (t) => {
    const c = await company(sale);
    // Forgotten long ago: it doesn't cover today's draft.
    await c.moveAlone(4, '2024-08-01');
    // Delivered just before the last year began, and invoiced within it.
    for (const [moved, billed] of [
      ['2024-07-01', '2024-07-03'],
      ['2025-05-20', '2025-05-22'],
      ['2025-06-08', '2025-06-12'],
      ['2025-12-01', '2025-12-01'],
    ])
      await c.billMove(await c.moveAlone(4, moved), billed);
    const first = await c.full();
    const d = await c.typed(4);
    await asks(t, c, d, [first], 'asked as in the first year');
    t.notOk((await c.typed(9)).notInvoicedYet, 'all of them are invoiced');
    t.end();
  });

  test(`${side}: invoiced over a year ago, delivered within it`, async (t) => {
    const c = await company(sale);
    const order = await c.order(4, '2025-06-02');
    await c.bill(order, 4, '2025-06-05');
    await c.move(order, 4, '2025-06-16');
    const first = await c.full();
    const d = await c.typed(4);
    t.notOk(d.notInvoicedYet, 'that delivery has its invoice');
    await asks(t, c, d, [first], 'and doesn’t cover this one');
    t.end();
  });

  test(`${side}: an old one without goods takes no delivery of today`, async (t) => {
    const c = await company(sale);
    await post(c.INV, nameOf(await c.typed(4, '2024-07-01')));
    const first = await c.full();
    await c.moveAlone(4, day(6));
    const right = await c.typed(4, day(7));
    t.notOk(right.maybeInvoiced, 'this one has its delivery');
    await post(c.INV, nameOf(right));
    await asks(t, c, await c.typed(4, day(7)), [first], 'and this one none');
    t.end();
  });

  test(`${side}: free goods that the invoice leaves out`, async (t) => {
    const c = await company(sale);
    const move = async (date: string) =>
      await post(
        c.MOVE,
        nameOf(
          await write(
            sale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
            {
              ...{ party: c.party, date },
              items: [
                { quantity: 4, rate: '600000' },
                { quantity: 1, rate: '0' },
              ].map((l) => ({ ...l, item: c.item, location: 'Kho Mẫu' })),
            }
          )
        )
      );
    for (const date of ['2026-02-02', '2026-03-02', '2026-04-01', day(1)]) {
      await move(date);
      const d = await c.typed(4, date);
      const open = d.notInvoicedYet?.shipments ?? [];
      t.equal(open.length, sale ? 1 : 0, 'only its own is open');
      t.notOk(d.maybeInvoiced, 'and covers it');
      await post(c.INV, nameOf(d));
    }
    const first = await c.full();
    const d = await c.typed(4, day(8));
    t.notOk(d.notInvoicedYet, 'nothing is open');
    await asks(t, c, d, [first], 'asked');
    t.end();
  });

  test(`${side}: free only on the invoice`, async (t) => {
    const c = await company(sale);
    await c.moveAlone(8, day(1));
    const more = [{ item: c.other, quantity: 4, rate: '0' }];
    const bill = nameOf(await c.typed(4, day(2), { more }));
    // As a person changes it in the form: the tool takes an item once.
    const doc = (await fyo.doc.getDoc(c.INV, bill)) as Any;
    await doc.items[1].set('item', c.item);
    await doc.items[1].set('rate', fyo.pesa(0));
    await doc.items[1].set('quantity', 4);
    await doc.sync();
    t.deepEqual(
      doc.items.map((l: Any) => [l.item, Number(l.quantity), l.rate.float]),
      [
        [c.item, 4, 590000],
        [c.item, 4, 0],
      ]
    );
    await post(c.INV, bill);
    const first = await c.full();
    const d = await c.typed(4);
    t.notOk(d.notInvoicedYet, 'all eight are invoiced');
    await asks(t, c, d, [first], 'asked');
    t.end();
  });

  test(`${side}: free goods invoiced with a part`, async (t) => {
    const c = await company(sale);
    await c.full();
    const move = nameOf(
      await write(
        sale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
        {
          ...{ party: c.party, date: day(6) },
          items: [
            { quantity: 8, rate: '600000' },
            { quantity: 2, rate: '0' },
          ].map((l) => ({ ...l, item: c.item, location: 'Kho Mẫu' })),
        }
      )
    );
    await post(c.MOVE, move);
    const part = nameOf(
      await write(
        sale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
        { [sale ? 'shipment' : 'receipt']: move, date: day(7) }
      )
    );
    // As a person lowers it in the form.
    const doc = (await fyo.doc.getDoc(c.INV, part)) as Any;
    await doc.items[0].set('quantity', 4);
    await doc.sync();
    t.deepEqual(
      doc.items.map((l: Any) => [Number(l.quantity), l.rate.float]),
      [
        [4, 600000],
        [2, 0],
      ],
      'half of the charged ones, and both free ones'
    );
    await post(c.INV, part);
    await asks(t, c, await c.typed(4, day(8)), [], 'and so has the rest');
    t.end();
  });

  test(`${side}: always invoiced a day before the goods`, async (t) => {
    const c = await company(sale);
    for (const [billed, moved] of [
      ['2025-04-01', '2025-04-02'],
      ['2025-08-01', '2025-08-04'],
      ['2025-12-01', '2025-12-02'],
      ['2026-03-02', '2026-03-03'],
    ]) {
      await post(c.INV, nameOf(await c.typed(4, billed)));
      await c.moveAlone(4, moved);
    }
    // More than the last delivery, which alone would cover a draft of 4.
    await c.full(8);
    await asks(t, c, await c.typed(8), [], 'not asked, though all are older');
    t.end();
  });

  test(`${side}: a forgotten delivery isn’t handed on`, async (t) => {
    const c = await company(sale);
    await c.moveAlone(4, '2024-07-01');
    for (const date of ['2025-07-01', '2025-11-03', '2026-03-02', day(1)]) {
      await c.moveAlone(4, date);
      await post(c.INV, nameOf(await c.typed(4, date)));
    }
    const first = await c.full();
    const d = await c.typed(4, day(8));
    t.notOk(d.notInvoicedYet, 'nothing of the last year is open');
    await asks(t, c, d, [first], 'asked');
    t.end();
  });

  test(`${side}: free goods use up their delivery`, async (t) => {
    const c = await company(sale);
    let first = '';
    for (const n of [2, 4]) {
      const move = nameOf(
        await write(
          sale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
          {
            ...{ party: c.party, date: day(n) },
            items: [
              { quantity: 4, rate: '600000' },
              { quantity: 4, rate: '0' },
            ].map((l) => ({ ...l, item: c.item, location: 'Kho Mẫu' })),
          }
        )
      );
      first = await c.billMove(await post(c.MOVE, move), day(n));
    }
    const d = await c.typed(8);
    t.equal(d.maybeInvoiced?.count, 2, 'the free ones are not open');
    t.equal(d.maybeInvoiced.invoices[0].name, first);
    t.match(
      d.maybeInvoiced.invoices[0].words.en,
      / \(4\)\. /,
      'the charged ones'
    );
    t.end();
  });

  test(`${side}: lowered or corrected, it asks anew`, async (t) => {
    const c = await company(sale);
    const first = await c.full();
    const d = await c.typed(7);
    t.notOk(d.maybeInvoiced);
    const said = await write('update_draft_invoice', {
      ...{ schemaName: c.INV, name: d.name, party: c.party, date: day(10) },
      items: [{ item: c.item, quantity: 4, rate: '590000', tax: null }],
    });
    t.deepEqual(named(said.maybeInvoiced), [first]);
    t.end();
  });

  test(`${side}: in one batch`, async (t) => {
    const c = await company(sale);
    const first = await c.full();
    const e = await company(sale);
    await e.full();
    const [d, twin, own] = [
      await c.typed(4),
      await c.typed(4, day(11), { rate: '580000' }),
      await e.typed(4),
    ].map(nameOf);
    const { batch } = await write('request_batch_approval', {
      documents: [
        { schemaName: c.INV, name: d },
        { schemaName: c.INV, name: twin },
        { schemaName: e.MOVE, name: await e.moveDraft(4, day(9)) },
        { schemaName: e.INV, name: own },
      ],
    });
    t.deepEqual(
      (batch.maybeTwices ?? []).map((x: Any) => [x.name, named(x)]),
      [
        [d, [first]],
        [twin, [first]],
      ],
      'both doubles; the third has its goods in the batch'
    );

    const f = await company(sale);
    const move = await f.moveAlone(4);
    const made = nameOf(
      await write(
        sale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
        { [sale ? 'shipment' : 'receipt']: move, date: day(5) }
      )
    );
    const again = nameOf(await f.typed(4));
    const both = await write('request_batch_approval', {
      documents: [made, again].map((name) => ({ schemaName: f.INV, name })),
    });
    t.deepEqual(
      (both.batch.maybeTwices ?? []).map((x: Any) => [x.name, named(x)]),
      [[again, [made]]],
      'the first one is in the batch too: asked once'
    );

    const g = await company(sale);
    const order = await g.order(4);
    await g.move(order, 4);
    const ofOrder = nameOf(
      await write('draft_invoice_from_order', { order, date: day(5) })
    );
    const loose = nameOf(await g.typed(4));
    const pair = await write('request_batch_approval', {
      documents: [ofOrder, loose].map((name) => ({ schemaName: g.INV, name })),
    });
    t.deepEqual(
      (pair.batch.maybeTwices ?? []).map((x: Any) => [x.name, named(x)]),
      [[ofOrder, [loose]]],
      'an order’s invoice: asked once, on that one'
    );
    t.end();
  });
}

test('purchase: the supplier’s numbers', async (t) => {
  const c = await company(false);
  const order = await c.order(4);
  await c.move(order, 4);
  const draft = nameOf(
    await write('draft_invoice_from_order', { order, date: day(5) })
  );
  const doc = await fyo.doc.getDoc('PurchaseInvoice', draft);
  await doc.setAndSync('supplierReference', 'HD-00123');
  await post('PurchaseInvoice', draft);
  const number = async (supplierBillNumber: string) => {
    const d = await c.typed(4);
    const its = await fyo.doc.getDoc('PurchaseInvoice', d.name);
    await its.setAndSync('supplierReference', supplierBillNumber);
    return named((await page('PurchaseInvoice', d.name)).maybeTwice);
  };
  t.deepEqual(await number('HD-00124'), [], 'two papers');
  t.deepEqual(await number('C26T HD-123 '), [draft], 'one is the other’s end');
  t.end();
});

test('purchase: what the control for the same bill names isn’t said twice', async (t) => {
  const c = await company(false);
  const first = await c.full();
  const d = await c.typed(4, day(10), { rate: '600000' });
  t.ok(
    d.controlFindings.some((f: Any) => f.others.includes(first)),
    'the same total, five days apart'
  );
  t.notOk(d.maybeInvoiced);
  t.end();
});

closeTestFyo(fyo, __filename);
