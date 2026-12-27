/**
 * Issue 405: an invoice drafted from a shipment names the invoices that may be
 * for the same goods already, a shipment drafted from an invoice the
 * shipments; by the units that no other document has, not by having a link.
 * On the answer, the approval and a batch; it refuses nothing.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-maybe-twice-405';
const LOCATION = 'Kho Mẫu';
const SI = 'SalesInvoice';
const SHIPMENT = 'Shipment';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `maybe-twice-${tool}-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử',
      ...input,
    })
  ).result as Any;
async function post(schemaName: string, name: string): Promise<string> {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
  await write('submit_document', { schemaName, name });
  return name;
}
const discard = (schemaName: string, name: string) =>
  write('discard_draft', { schemaName, name });

/** Each case has a customer of its own: nothing of another case is near. */
async function customer() {
  const party = `Khách ${++seq}`;
  await write('create_party', { name: party, role: 'Customer' });
  const goods = (quantity: number, item = 'Ghế') => ({
    item,
    quantity,
    rate: '1000000',
  });
  return {
    party,
    ship: async (date: string, quantity: number, item?: string) =>
      post(
        SHIPMENT,
        (
          await write('create_draft_shipment', {
            party,
            date,
            items: [{ ...goods(quantity, item), location: LOCATION }],
          })
        ).name
      ),
    sell: async (date: string, quantity: number, item?: string) =>
      post(
        SI,
        (
          await write('create_draft_sales_invoice', {
            party,
            date,
            items: [{ ...goods(quantity, item), tax: 'VAT-10-OUT' }],
          })
        ).name
      ),
    order: async (date: string, quantity: number) => {
      const so = await write('create_draft_sales_order', {
        party,
        date,
        items: [{ ...goods(quantity), tax: 'VAT-10-OUT' }],
      });
      await write('confirm_order', { order: so.name, reason: 'đồng ý' });
      const { orderItem } = so.progress.lines[0];
      const from = (day: string, n: number) => ({
        order: so.name,
        date: day,
        lines: [{ orderItem, quantity: n }],
      });
      return {
        ship: async (day: string, n: number) =>
          post(
            SHIPMENT,
            (
              await write('draft_shipment_from_order', {
                ...from(day, n),
                location: LOCATION,
              })
            ).draft.name
          ),
        bill: async (day: string, n: number) =>
          post(
            SI,
            (await write('draft_invoice_from_order', from(day, n))).draft.name
          ),
      };
    },
  };
}
const invoiceOf = (shipment: string, date: string) =>
  write('draft_invoice_from_shipment', { shipment, date });
const shipmentOf = (invoice: string, date: string) =>
  write('draft_shipment_from_invoice', { invoice, date, location: LOCATION });
/** Some of what the draft would take, and that posted. */
async function some(schemaName: string, name: string, quantity: number) {
  const doc = (await fyo.doc.getDoc(schemaName, name)) as Doc;
  await (doc.items as Doc[])[0].set('quantity', quantity);
  await doc.sync();
  return post(schemaName, name);
}
async function credit(invoice: string, date: string) {
  const note = await write('create_draft_credit_note', {
    invoiceType: SI,
    invoice,
    date,
    returnReason: 'lập lại hóa đơn',
  });
  return post(SI, note.name);
}
async function goodsBack(shipment: string, date: string) {
  const doc = (await fyo.doc.getDoc(SHIPMENT, shipment)) as Any;
  const back = await doc.getReturnDoc();
  await back.set('date', new Date(`${date}T00:00:00`));
  await back.sync();
  return post(SHIPMENT, back.name);
}
/** The names said, and how each one's words tell its link. */
const said = (its: Any) =>
  ((its?.invoices ?? its?.shipments ?? its?.documents ?? []) as Any[]).map(
    (d) => [
      d.name,
      /isn’t linked to any/.test(d.words.en)
        ? 'none'
        : /linked to it, less what (came back|was credited), don’t cover/.test(
            d.words.en
          )
        ? 'some'
        : /for the same order/.test(d.words.en)
        ? 'order'
        : d.words.en,
    ]
  );
/** What the draft's answer says; the draft is discarded. */
async function named(schemaName: string, draft: Any) {
  await discard(schemaName, draft.name);
  t0 = draft.maybeInvoiced ?? draft.maybeShipped;
  return said(t0);
}
let t0: Any;

test('setup: goods in stock', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
  await write('create_party', { name: 'Nhà Cung Cấp', role: 'Supplier' });
  for (const name of ['Ghế', 'Bàn'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: accountName('5111'),
      rate: '1000000',
      tax: 'VAT-10-OUT',
    });
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'Nhà Cung Cấp',
    date: '2026-01-02',
    items: ['Ghế', 'Bàn'].map((item) => ({
      item,
      quantity: 500,
      rate: '600000',
      location: LOCATION,
    })),
  });
  await post('PurchaseReceipt', receipt.name);
  t.end();
});

test('an invoice drafted from a shipment names what is billed and not shipped', async (t) => {
  // The verifier's first: shipped and invoiced in full, each from the order.
  const a = await customer();
  const o = await a.order('2026-03-01', 5);
  const s = await o.ship('2026-03-02', 5);
  const i = await o.bill('2026-03-02', 5);
  t.deepEqual(
    await named(SI, await invoiceOf(s, '2026-03-05')),
    [[i, 'order']],
    'the order’s invoice'
  );

  // The second: ten billed, four shipped from it, six shipped by hand.
  const b = await customer();
  const ten = await b.sell('2026-03-01', 10);
  await some(SHIPMENT, (await shipmentOf(ten, '2026-03-02')).name, 4);
  const six = await b.ship('2026-03-03', 6);
  t.deepEqual(
    await named(SI, await invoiceOf(six, '2026-03-05')),
    [[ten, 'some']],
    'the six are billed'
  );
  // Shipped from the invoice too: now nothing of it is left.
  // That second part itself is right, so nothing is said of the first (the
  // six by hand are, as they may be these goods).
  const rest = await shipmentOf(ten, '2026-03-04');
  t.deepEqual(said(rest.maybeShipped), [[six, 'none']]);
  await post(SHIPMENT, rest.name);
  t.deepEqual(await named(SI, await invoiceOf(six, '2026-03-05')), []);

  // An order invoiced long before it is shipped.
  const c = await customer();
  const early = await c.order('2026-01-05', 3);
  const paid = await early.bill('2026-01-05', 3);
  const later = await early.ship('2026-03-20', 3);
  t.deepEqual(await named(SI, await invoiceOf(later, '2026-03-20')), [
    [paid, 'order'],
  ]);

  // The usual ways are silent: each delivery with an invoice of its own.
  const d = await customer();
  const two = await d.order('2026-03-01', 6);
  const first = await two.ship('2026-03-02', 3);
  await two.bill('2026-03-02', 3);
  const second = await two.ship('2026-03-09', 3);
  t.deepEqual(await named(SI, await invoiceOf(second, '2026-03-09')), []);
  t.ok(first);
  const e = await customer();
  const s1 = await e.ship('2026-03-02', 3);
  await post(SI, (await invoiceOf(s1, '2026-03-02')).name);
  const s2 = await e.ship('2026-03-09', 3);
  t.deepEqual(await named(SI, await invoiceOf(s2, '2026-03-09')), []);
  // Another item, another customer.
  await e.sell('2026-03-09', 3, 'Bàn');
  t.deepEqual(await named(SI, await invoiceOf(s2, '2026-03-09')), []);

  // The goods came back and went out again: the first invoice still bills them.
  const f = await customer();
  const out = await f.ship('2026-03-02', 2);
  const bill = await post(SI, (await invoiceOf(out, '2026-03-02')).name);
  await goodsBack(out, '2026-03-05');
  const anew = await f.ship('2026-03-06', 2);
  t.deepEqual(await named(SI, await invoiceOf(anew, '2026-03-06')), [
    [bill, 'some'],
  ]);
  t.end();
});

test('a shipment drafted from an invoice names what is shipped and not billed', async (t) => {
  const a = await customer();
  const alone = await a.ship('2026-04-02', 5);
  const i = await a.sell('2026-04-03', 5);
  const draft = await shipmentOf(i, '2026-04-05');
  t.equal(
    draft.maybeShipped.shipments[0].words.en,
    `Shipment ${alone} of 2 Apr 2026 to the same customer has Ghế too, and isn’t linked to any invoice. If it was these goods, don’t approve this one: they would leave your stock twice.`
  );
  t.ok(draft.maybeShipped.shipments[0].words.vi.includes(' ngày 02/04/2026 '));
  t.ok(draft.maybeShipped.shipments[0].words.pl.includes(' z 02.04.2026 '));
  t.notOk(
    Object.values(draft.maybeShipped.shipments[0].words as object).some((w) =>
      /[{}]/.test(String(w))
    ),
    'all filled in'
  );
  t.deepEqual(await named(SHIPMENT, draft), [[alone, 'none']]);

  // Credited for a wrong price and invoiced anew: the goods left long ago.
  const b = await customer();
  const went = await b.ship('2026-04-02', 4);
  const wrong = await post(SI, (await invoiceOf(went, '2026-04-02')).name);
  await credit(wrong, '2026-04-03');
  const right = await b.sell('2026-04-03', 4);
  t.deepEqual(await named(SHIPMENT, await shipmentOf(right, '2026-04-04')), [
    [went, 'some'],
  ]);

  // The rest of an invoice, some of which was shipped from it: nothing.
  const d = await customer();
  const whole = await d.sell('2026-04-02', 10);
  await some(SHIPMENT, (await shipmentOf(whole, '2026-04-02')).name, 4);
  t.deepEqual(await named(SHIPMENT, await shipmentOf(whole, '2026-04-05')), []);

  // The same with an order behind both.
  const e = await customer();
  const o = await e.order('2026-04-01', 10);
  const all = await o.bill('2026-04-02', 10);
  await some(SHIPMENT, (await shipmentOf(all, '2026-04-02')).name, 4);
  t.deepEqual(await named(SHIPMENT, await shipmentOf(all, '2026-04-05')), []);

  // Four shipped by the order: the draft has all ten (more than the order, so
  // it can't be asked for). Lowered to the six left, nothing is said.
  const f = await customer();
  const p = await f.order('2026-04-01', 10);
  const full = await p.bill('2026-04-02', 10);
  const four = await p.ship('2026-04-03', 4);
  const over = await shipmentOf(full, '2026-04-05');
  t.deepEqual(said(over.maybeShipped), [[four, 'order']]);
  const doc = (await fyo.doc.getDoc(SHIPMENT, over.name)) as Doc;
  await (doc.items as Doc[])[0].set('quantity', 6);
  await doc.sync();
  const lowered = await write('request_approval', {
    schemaName: SHIPMENT,
    name: over.name,
  });
  t.equal((await getPage(lowered.approval.id)).maybeTwice, undefined);

  // The usual way is silent, and so is what came back.
  const c = await customer();
  const billed = await c.sell('2026-04-02', 2);
  await post(SHIPMENT, (await shipmentOf(billed, '2026-04-02')).name);
  const back = await c.ship('2026-04-03', 2);
  await goodsBack(back, '2026-04-04');
  const next = await c.sell('2026-04-09', 2);
  t.deepEqual(await named(SHIPMENT, await shipmentOf(next, '2026-04-09')), []);
  t.end();
});

test('at most five, the nearest first; 31 days before, not 32', async (t) => {
  const a = await customer();
  await a.sell('2026-05-09', 1);
  const edge = await a.sell('2026-05-10', 1);
  const more = [];
  for (const day of ['11', '12', '13', '14', '15'])
    more.push(await a.sell(`2026-05-${day}`, 1));
  const s = await a.ship('2026-06-10', 9);
  const names = (await named(SI, await invoiceOf(s, '2026-06-10'))).map(
    ([n]) => n as string
  );
  t.deepEqual(names, more.reverse(), 'the nearest five');
  t.equal(t0.count, 6, `and ${edge}: six`);
  const draft = await invoiceOf(s, '2026-06-10');
  const { approval } = await write('request_approval', {
    schemaName: SI,
    name: draft.name,
  });
  const { maybeTwice } = await getPage(approval.id);
  t.deepEqual(
    [said(maybeTwice).map(([n]) => n as string), maybeTwice.others],
    [names, [{ name: edge, date: '2026-05-10' }]],
    'the page has the sixth too'
  );
  const [{ words, fact }] = maybeTwice.documents;
  for (const lang of ['en', 'vi', 'pl'])
    t.ok(
      words[lang].startsWith(`${String(fact[lang])} `) &&
        words[lang].length > fact[lang].length + 20,
      `${lang}: what there is, and what to do`
    );
  t.notOk('fact' in draft.maybeInvoiced.invoices[0], 'the agent has the words');
  t.end();
});

const HEADERS = { authorization: `Bearer ${TOKEN}` };
const getPage = async (id: string) =>
  (
    (await handleApprovalsRequest(
      { method: 'GET', id, query: {}, headers: HEADERS } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;

test('the approval and the batch say it, read anew, and sign nothing of it', async (t) => {
  const a = await customer();
  const s = await a.ship('2026-07-02', 5);
  const draft = await invoiceOf(s, '2026-07-03');
  t.equal(draft.maybeInvoiced, undefined, 'nothing yet');
  const { approval } = await write('request_approval', {
    schemaName: SI,
    name: draft.name,
  });
  t.equal((await getPage(approval.id)).maybeTwice, undefined);
  const own = await a.sell('2026-07-03', 5);
  const page = await getPage(approval.id);
  t.equal(page.maybeTwice.of, SI);
  t.deepEqual(said(page.maybeTwice), [[own, 'none']], 'posted since: said');
  t.equal(page.effectiveStatus, 'pending', 'and the request stands');
  t.equal(page.contentHash, approval.contentHash, 'nothing signed of it');

  const b = await customer();
  const left = await b.ship('2026-07-02', 5);
  const i = await b.sell('2026-07-03', 5);
  const ship = await shipmentOf(i, '2026-07-04');
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: SHIPMENT, name: ship.name }],
  });
  const [its] = batch.maybeTwices;
  t.deepEqual(
    [its.schemaName, its.name, its.of, said(its)],
    [SHIPMENT, ship.name, SHIPMENT, [[left, 'none']]]
  );

  // Approved all the same: it is information.
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'khách mua hai lần',
    },
    TOKEN
  );
  await write('submit_document', { schemaName: SI, name: draft.name });
  t.equal((await getPage(approval.id)).maybeTwice, undefined, 'posted: over');
  t.end();
});

closeTestFyo(fyo, __filename);
