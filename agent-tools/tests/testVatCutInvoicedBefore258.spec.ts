/**
 * Issue 258: goods invoiced at 8 % in December that leave in January. When the
 * sale was posted before its shipment, the answer that posts the shipment says
 * it: which sale, which of its lines, and that the accountant decides. Nothing
 * is refused. Synthetic company; every name, figure and legal text is made up
 * (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { storedCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { billsMoreThanLeft } from '../invoicedBefore';
import { ON_REVENUE } from '../invoicedBefore';
import { approvalsPostingGate } from '../postingGate';
import { vatCutStatus } from '../vatCutStatus';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-invoiced-before-258-0001';
const C = 'Khách Mẫu';
const OWN = 'Thuế riêng 8%';
const EIGHT = 'VAT-8-OUT';
const TEN = 'VAT-10-OUT';
const PLACE = 'Kho Mẫu';
const DEC = '2026-12-30';
const JAN = '2027-01-04';
pinClock('2026-12-28T10:00:00+07:00');
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Any) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `invoiced-before-${++seq}-abcdef`,
      agentId: 'tro-ly',
      reason: 'thử giao hàng sau',
      ...input,
    })
  ).result as Any;
const human = {
  decision: 'approve',
  approverId: 'human-1',
  approverKind: 'human',
  reason: 'đã kiểm tra',
} as const;
async function post(schemaName: string, name: string) {
  const { approval } = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, approval.id, human, TOKEN);
  return write('submit_document', { schemaName, name });
}
const line = (item: string, tax: string, quantity = 1) => ({
  ...{ item, quantity, tax },
  rate: '1000000',
});
/** An order, confirmed, with the ids of its lines. */
async function order(items: Any[]) {
  const so = await write('create_draft_sales_order', {
    party: C,
    date: '2026-12-20',
    items,
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const ids = so.progress.lines.map((l: Any) => l.orderItem as string);
  return { name: so.name as string, ids: ids as string[] };
}
type Order = Awaited<ReturnType<typeof order>>;
const part = (o: Order, at: number, quantity: number) => ({
  lines: [{ orderItem: o.ids[at - 1], quantity }],
});
/** Its invoice, posted. */
async function billed(o: Order, date = '2026-12-31', more: Any = {}) {
  const { draft } = await write('draft_invoice_from_order', {
    ...{ order: o.name, date },
    ...more,
  });
  await post('SalesInvoice', draft.name);
  return draft.name as string;
}
async function shipment(o: Order, date: string, more: Any = {}) {
  const { draft } = await write('draft_shipment_from_order', {
    ...{ order: o.name, date, location: PLACE },
    ...more,
  });
  return draft.name as string;
}
/** What the answer that posts an order's shipment says. */
const ships = async (o: Order, date: string, more: Any = {}) =>
  (await post('Shipment', await shipment(o, date, more)))
    .vatCutInvoicedBefore as Any;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: C, role: 'Customer' });
  await write('create_party', { name: 'Nhà Cung Cấp Mẫu', role: 'Supplier' });
  await write('create_location', { name: PLACE });
  await fyo.doc
    .getNewDoc('Tax', {
      name: OWN,
      details: [{ account: accountName('33311'), rate: 8 }],
    })
    .sync();
  for (const name of ['Kệ', 'Tủ'])
    await write('create_item', {
      ...{ name, for: 'Both', itemType: 'Product', trackItem: true },
      ...{ incomeAccount: accountName('5111'), rate: '1000000', tax: TEN },
    });
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'Nhà Cung Cấp Mẫu',
    date: '2026-12-01',
    items: ['Kệ', 'Tủ'].map((item) => ({
      ...{ item, quantity: 200, rate: '600000', location: PLACE },
    })),
  });
  await post('PurchaseReceipt', receipt.name);
  t.end();
});

test('sold by an order: the January shipment names the sale and its lines', async (t) => {
  const mixed = await order([line('Kệ', TEN), line('Tủ', EIGHT, 2)]);
  const own = await order([line('Kệ', OWN)]);
  const inTime = await order([line('Kệ', EIGHT)]);
  const january = await order([line('Kệ', TEN), line('Tủ', OWN)]);
  const [sale, ofOwn] = [await billed(mixed), await billed(own)];
  await billed(inTime);
  t.notOk(await ships(inTime, '2026-12-31'), 'left on the last day');

  pinClock('2027-01-05T10:00:00+07:00');
  const said = await ships(mixed, JAN);
  t.deepEqual(
    said?.invoices,
    [{ name: sale, lines: [2] }],
    'the line at 8%, not the one at 10%'
  );
  t.match(
    said?.message ?? '',
    /^SHPM-\d+ is posted\. SINV-\d+ was posted before: it is dated 31\/12\/2026 and charges 8% VAT on line 2, Tủ\. These goods left on 04\/01\/2027, after that rate ended on 31\/12\/2026 \(.+\)\. What normally counts for goods is the day the buyer takes ownership or gets the right to use them \(Decree 254\/2026\/NĐ-CP, Article 9\(1\)\); no accountant has confirmed that for us yet\. So 10% may apply to the part transferred after 31\/12\/2026, unless the 8% relief is extended\. Tell the Human: their accountant has to check the transfer date, any invoice already issued and any return already filed before anything is changed\. If an invoice that the customer has already is confirmed to be wrong, it must be corrected itself: .* If the company pays VAT on its revenue, /
  );
  t.deepEqual(
    (await ships(own, JAN))?.invoices,
    [{ name: ofOwn, lines: [1] }],
    'also at the company’s own 8%'
  );
  await billed(january, JAN);
  t.notOk(
    await ships(january, JAN),
    'a sale of January: at 8% it was told on the draft'
  );
  t.end();
});

test('only the goods that this shipment delivers, and that left late', async (t) => {
  pinClock('2026-12-30T10:00:00+07:00');
  const two = await order([line('Kệ', EIGHT), line('Tủ', EIGHT)]);
  const parts = await order([line('Kệ', EIGHT, 5)]);
  const rest = await order([line('Kệ', EIGHT, 5)]);
  const shared = await order([line('Kệ', EIGHT, 5)]);
  const [ofTwo, ofParts] = [await billed(two), await billed(parts)];
  const ofShared = await billed(shared, DEC, part(shared, 1, 3));
  await billed(shared, DEC, part(shared, 1, 2));
  await billed(rest, DEC, part(rest, 1, 3));
  await ships(rest, DEC, part(rest, 1, 3));

  pinClock('2027-01-05T10:00:00+07:00');
  for (const at of [1, 2])
    t.deepEqual(
      (await ships(two, `2027-01-0${at + 2}`, part(two, at, 1)))?.invoices,
      [{ name: ofTwo, lines: [at] }],
      `line ${at}, by its own shipment`
    );
  t.notOk(
    await ships(rest, JAN, part(rest, 1, 2)),
    'units that December’s invoice doesn’t have'
  );
  t.deepEqual((await ships(parts, JAN, part(parts, 1, 3)))?.invoices, [
    { name: ofParts, lines: [1] },
  ]);
  t.notOk(
    await ships(parts, DEC, part(parts, 1, 1)),
    'December’s part, entered after January’s: it left in time'
  );
  t.match(
    (await ships(parts, JAN, part(parts, 1, 1)))?.message ?? '',
    /on line 1, Kệ \(part shipped by 31\/12\/2026\)\. These goods left on 04\/01\/2027/
  );
  t.deepEqual(
    (await ships(shared, JAN, part(shared, 1, 3)))?.invoices,
    [{ name: ofShared, lines: [1] }],
    'the goods of the first of two invoices: the second isn’t named'
  );
  t.end();
});

test('corrected by a credit note before the goods leave', async (t) => {
  pinClock('2026-12-30T10:00:00+07:00');
  const three = [line('Kệ', EIGHT, 3)];
  const [all, january, one] = [
    await order(three),
    await order(three),
    await order(three),
  ];
  const [ofAll, ofJanuary, ofOne] = [
    await billed(all),
    await billed(january),
    await billed(one),
  ];
  const typed = await write('create_draft_sales_invoice', {
    ...{ party: C, date: DEC, items: three },
  });
  await post('SalesInvoice', typed.name);
  await ships(january, DEC, part(january, 1, 2));

  pinClock('2027-01-05T10:00:00+07:00');
  for (const [invoice, quantity] of [
    [ofAll, 3],
    [ofJanuary, 1],
    [ofOne, 1],
    [typed.name, 1],
  ]) {
    const note = await write('create_draft_credit_note', {
      ...{ invoiceType: 'SalesInvoice', invoice, date: JAN },
      ...{ lines: [{ item: 'Kệ', quantity }], returnReason: 'sai thuế' },
    });
    await post('SalesInvoice', note.name);
  }
  t.notOk(await ships(all, JAN), 'credited in full');
  t.notOk(
    await ships(january, JAN, part(january, 1, 1)),
    'January’s part credited: what is still billed left in time'
  );
  t.deepEqual(
    (await ships(one, JAN, part(one, 1, 2)))?.invoices,
    [{ name: ofOne, lines: [1] }],
    'one unit credited, the others leave in January'
  );
  const made = await write('draft_shipment_from_invoice', {
    ...{ invoice: typed.name, date: JAN, location: PLACE },
    // Issue 472: the credited one isn't sent.
    creditedNotSent: [{ item: 'Kệ', units: 1 }],
  });
  const { items } = await fyo.doc.getDoc('Shipment', made.name);
  t.deepEqual(
    (items as Any[]).map((l) => l.quantity),
    [2],
    'the other two leave'
  );
  t.deepEqual(
    (await post('Shipment', made.name)).vatCutInvoicedBefore?.invoices,
    [{ name: typed.name, lines: [1] }],
    'the same without an order'
  );
  t.end();
});

test('December goods that came back hide no January goods', async (t) => {
  const ten = [line('Kệ', EIGHT, 10)];
  /** Of 10 on the sale, 6 leave in December: by its order, or by itself. */
  const sold = async (isTyped: boolean) => {
    pinClock('2026-12-30T10:00:00+07:00');
    if (!isTyped) {
      const o = await order(ten);
      const sale = await billed(o, DEC);
      await ships(o, DEC, part(o, 1, 6));
      return { sale, later: (_: boolean) => ships(o, JAN, part(o, 1, 4)) };
    }
    const { name: sale } = await write('create_draft_sales_invoice', {
      ...{ party: C, date: DEC, items: ten },
    });
    await post('SalesInvoice', sale);
    const leaves = async (date: string, quantity: number, more: Any = {}) => {
      const { name } = await write('draft_shipment_from_invoice', {
        ...{ invoice: sale, date, location: PLACE },
        ...more,
      });
      const s = await fyo.doc.getDoc('Shipment', name);
      await (s.items as Any[])[0].set('quantity', quantity);
      await s.sync();
      return (await post('Shipment', name)).vatCutInvoicedBefore as Any;
    };
    await leaves(DEC, 6);
    // Issue 472: asked until the goods return is posted; they had been sent.
    const creditedNotSent = [{ item: 'Kệ', units: 0 }];
    const later = (isBack: boolean) =>
      leaves(JAN, 4, isBack ? {} : { creditedNotSent });
    return { sale, later };
  };
  const credits = async (invoice: string, date: string, quantity = 4) => {
    const { name } = await write('create_draft_credit_note', {
      ...{ invoiceType: 'SalesInvoice', invoice, date },
      ...{ lines: [{ item: 'Kệ', quantity }], returnReason: 'trả hàng' },
    });
    await post('SalesInvoice', name);
    const back = await write('draft_stock_return_for_note', {
      ...{ invoiceType: 'SalesInvoice', note: name },
    });
    return back.drafts.map((d: Any) => d.name as string) as string[];
  };
  for (const isTyped of [false, true])
    for (const [date, isPosted] of [
      ['2026-12-31', true],
      [JAN, true],
      [JAN, false],
    ] as const) {
      const { sale, later } = await sold(isTyped);
      pinClock('2027-01-05T10:00:00+07:00');
      const back = await credits(sale, date);
      t.equal(back.length, 1, 'one goods return');
      if (isPosted) await post('Shipment', back[0]);
      t.deepEqual(
        (await later(isPosted))?.invoices,
        [{ name: sale, lines: [1] }],
        `${isTyped ? 'typed' : 'by an order'}, back on ${date}, ${
          isPosted ? 'posted' : 'still a draft'
        }: 2 stayed, 4 leave in January`
      );
    }

  // January's four are credited and come back: the six of December are left.
  for (const isTyped of [false, true]) {
    const { sale, later } = await sold(isTyped);
    pinClock('2027-01-05T10:00:00+07:00');
    const bills = async () => {
      const doc = await fyo.doc.getDoc('SalesInvoice', sale);
      const [row] = doc.items as Any[];
      return billsMoreThanLeft(doc, row, 6, '2026-12-31');
    };
    t.ok((await later(true)) && (await bills()), 'January’s four are told of');
    const back = await credits(sale, JAN);
    for (const name of back) await post('Shipment', name);
    const { returnAgainst } = await fyo.doc.getDoc('Shipment', back[0]);
    const from = await fyo.doc.getDoc('Shipment', String(returnAgainst));
    t.equal(storedCalendarDate(from.date as Date), JAN, 'back from January’s');
    t.notOk(await bills(), 'what it still bills left in time');
  }

  // Goods of the same order, back for another sale, are no business of this one.
  pinClock('2026-12-30T10:00:00+07:00');
  const o = await order(ten);
  const first = await billed(o, DEC, part(o, 1, 4));
  await ships(o, DEC, part(o, 1, 4));
  const second = await billed(o, DEC, part(o, 1, 6));
  await ships(o, DEC, part(o, 1, 4));
  pinClock('2027-01-05T10:00:00+07:00');
  for (const name of await credits(first, JAN, 4)) await post('Shipment', name);
  const note = await write('create_draft_credit_note', {
    ...{ invoiceType: 'SalesInvoice', invoice: second, date: JAN },
    ...{ lines: [{ item: 'Kệ', quantity: 2 }], returnReason: 'sai thuế' },
  });
  await post('SalesInvoice', note.name);
  t.notOk(
    await ships(o, JAN, part(o, 1, 2)),
    'the second one’s January part credited: what it still bills left in time'
  );
  t.end();
});

test('made from the sale itself, and in a batch', async (t) => {
  pinClock('2026-12-30T10:00:00+07:00');
  const typed = await write('create_draft_sales_invoice', {
    ...{ party: C, date: DEC },
    items: [line('Kệ', TEN), line('Tủ', EIGHT)],
  });
  await post('SalesInvoice', typed.name);
  const [first, second] = [
    await order([line('Kệ', EIGHT)]),
    await order([line('Tủ', EIGHT)]),
  ];
  const before = await billed(first);

  pinClock('2027-01-05T10:00:00+07:00');
  const made = await write('draft_shipment_from_invoice', {
    ...{ invoice: typed.name, date: JAN, location: PLACE },
  });
  t.deepEqual(
    (await post('Shipment', made.name)).vatCutInvoicedBefore?.invoices,
    [{ name: typed.name, lines: [2] }]
  );
  // The second one's sale is posted in the same batch, before its shipment.
  const { draft } = await write('draft_invoice_from_order', {
    ...{ order: second.name, date: '2026-12-31' },
  });
  const [a, b] = [await shipment(first, JAN), await shipment(second, JAN)];
  const { batch } = await write('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: draft.name },
      { schemaName: 'Shipment', name: a },
      { schemaName: 'Shipment', name: b },
    ],
  });
  await decideBatch(fyo, batch.id, human, TOKEN);
  const out = await write('submit_batch', { batchId: batch.id });
  t.equal(out.posted, 3, 'nothing is refused');
  t.deepEqual(
    out.vatCutInvoicedBefore?.map((x: Any) => [x.name, x.invoices]),
    [
      [a, [{ name: before, lines: [1] }]],
      [b, [{ name: draft.name, lines: [1] }]],
    ]
  );
  t.end();
});

test('a company that pays VAT on its revenue: its percentage, never 10%', async (t) => {
  pinClock('2026-12-30T10:00:00+07:00');
  const [sold, drafted] = [
    await order([line('Kệ', EIGHT)]),
    await order([line('Kệ', EIGHT)]),
  ];
  const sale = await billed(sold);
  pinClock('2027-01-05T10:00:00+07:00');
  const { status } = (await handleApprovalsRequest(
    {
      ...{ method: 'POST', action: 'settings' },
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        ...{ approverId: 'Chủ Mẫu', approverKind: 'human' },
        reason: 'Phương pháp mẫu',
        vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' },
      },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.equal(status, 200, 'recorded');
  const said = await ships(sold, JAN);
  t.deepEqual(said?.invoices, [{ name: sale, lines: [1] }], 'still told');
  t.match(
    said?.message ?? '',
    /ask their accountant whether the reduction in its percentage still applies to this delivery\. Change nothing before they answer\.$/
  );
  t.notOk(/10%/.test(said?.message ?? ''), 'the shipment’s answer');
  await ships(drafted, JAN);
  const { draft, vatCut } = await write('draft_invoice_from_order', {
    ...{ order: drafted.name, date: '2026-12-31' },
  });
  const { words } = vatCut.lines[0];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    t.ok(words[lang].includes(ON_REVENUE[lang]), `${lang}: its percentage`);
    t.notOk(/10%/.test(words[lang]), `${lang}: never 10%`);
  }
  await write('discard_draft', {
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  t.equal((await vatCutStatus(fyo))?.onRevenue, true, 'Settings');
  t.end();
});

test('an extension of the rate: nothing to say', async (t) => {
  pinClock('2026-12-30T10:00:00+07:00');
  const o = await order([line('Kệ', EIGHT)]);
  await billed(o);
  pinClock('2027-01-05T10:00:00+07:00');
  const { status } = (await handleApprovalsRequest(
    {
      ...{ method: 'POST', action: 'settings' },
      headers: { authorization: `Bearer ${TOKEN}` },
      body: {
        ...{ approverId: 'Chủ Mẫu', approverKind: 'human' },
        reason: 'Văn bản mẫu',
        vatCutExtensions: {
          cuts: [
            {
              ...{ from: '2027-01-01', through: '2027-06-30' },
              basis: 'Nghị quyết mẫu 999/2027/QH16',
            },
          ],
        },
      },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.equal(status, 200, 'recorded');
  t.notOk(await ships(o, JAN), 'the goods left while 8% applied');
  t.end();
});

closeTestFyo(fyo, __filename);
