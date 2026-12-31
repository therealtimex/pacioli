/**
 * Issue 460: goods came in, their bill wasn't made from that goods receipt, and
 * a second goods receipt is drafted from the bill. The draft's answer, its
 * approval and a batch ask whether they came in already, only where more would
 * be in than was billed; a household isn't told to receive them again. It
 * refuses nothing.
 * Synthetic companies; every name and figure is made up (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';
import { closeAll, TOKEN as THEIRS } from './vatCompany287';
import { goods as companyWithGoods } from './vatGoods287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-maybe-received-460';
const LOCATION = 'Kho Mẫu';
const PI = 'PurchaseInvoice';
const RECEIPT = 'PurchaseReceipt';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `maybe-received-${tool}-${++seq}`,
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
const page = async (id: string) =>
  (
    (await handleApprovalsRequest(
      {
        method: 'GET',
        id,
        query: {},
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;
const named = (d: Any) =>
  (d.maybeReceived?.receipts ?? []).map((r: Any) => r.name);
const more = (d: Any) =>
  /would have ([\d.]+) more/.exec(
    d.maybeReceived?.receipts[0]?.words.en ?? ''
  )?.[1];

/** Each case has a supplier of its own: nothing of another case is near. */
async function supplier(ordered = 10, item = 'Ghế') {
  const party = `Nhà cung cấp ${++seq}`;
  await write('create_party', { name: party, role: 'Supplier' });
  const line = (quantity: number, rate = '600000') => ({
    item,
    quantity,
    rate,
  });
  const order = ordered
    ? await write('create_draft_purchase_order', {
        party,
        date: '2026-03-01',
        items: [{ ...line(ordered), tax: 'VAT-10-IN' }],
      })
    : null;
  if (order) await write('confirm_order', { order: order.name });
  const orderItem = order
    ? (
        (await fyo.db.getAllRaw('PurchaseOrderItem', {
          fields: ['name'],
          filters: { parent: order.name },
        })) as Any[]
      )[0].name
    : null;
  const bill = async (date: string, quantity: number, asIs = false) => {
    const d = order
      ? await write('draft_invoice_from_order', {
          order: order.name,
          date,
          lines: [{ orderItem, quantity }],
        })
      : await write('create_draft_purchase_invoice', {
          party,
          date,
          items: [{ ...line(quantity), tax: 'VAT-10-IN' }],
        });
    return asIs ? d : post(PI, d.name ?? d.draft.name);
  };
  return {
    party,
    orderItem,
    came: async (date: string, quantity: number, rate?: string) => {
      const d =
        order && !rate
          ? await write('draft_receipt_from_order', {
              order: order.name,
              date,
              lines: [{ orderItem, quantity }],
            })
          : await write('create_draft_purchase_receipt', {
              party,
              date,
              items: [{ ...line(quantity, rate), location: LOCATION }],
            });
      return post(RECEIPT, d.name ?? d.draft.name);
    },
    bill: (date: string, quantity: number): Promise<string> =>
      bill(date, quantity),
    billOf: async (receipt: string, date: string) =>
      post(
        PI,
        (await write('draft_invoice_from_receipt', { receipt, date })).name
      ),
  };
}
const receive = (invoice: string, date: string) =>
  write('draft_receipt_from_invoice', { invoice, date });
const lower = (
  party: string,
  name: string,
  quantity: number,
  orderItem: string | null
) =>
  write('update_draft_stock_document', {
    schemaName: RECEIPT,
    name,
    party,
    date: '2026-03-05',
    items: [
      {
        item: 'Ghế',
        quantity,
        rate: '600000',
        location: LOCATION,
        ...(orderItem ? { orderItem } : {}),
      },
    ],
  });

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_location', { name: LOCATION });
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
  t.end();
});

for (const ordered of [10, 0])
  test(`the same goods from the bill: asked (${
    ordered ? 'an order' : 'typed'
  })`, async (t) => {
    const s = await supplier(ordered);
    const first = await s.came('2026-03-02', 4);
    const d = await receive(await s.bill('2026-03-04', 4), '2026-03-05');
    t.deepEqual([named(d), more(d)], [[first], '4']);
    t.match(d.maybeReceived.receipts[0].words.en, /^Ghế: 4 came in with /);
    t.match(d.maybeReceived.ifSame, /Don't make a second bill/);
    t.match(d.next, /^do as maybeReceived\.ifSame says/);
    t.end();
  });

test('nothing is asked where every bill is made from its goods receipt', async (t) => {
  const s = await supplier();
  await s.billOf(await s.came('2026-03-02', 4), '2026-03-03');
  t.deepEqual(
    named(await receive(await s.bill('2026-03-04', 6), '2026-03-05')),
    []
  );
  t.end();
});

for (const ordered of [10, 0])
  test(`4 came and were billed, then 6 billed and received: silent (${
    ordered ? 'an order' : 'typed'
  })`, async (t) => {
    const s = await supplier(ordered);
    await s.came('2026-03-02', 4);
    await s.bill('2026-03-04', 4);
    const d = await receive(await s.bill('2026-03-06', 6), '2026-03-07');
    t.deepEqual(named(d), []);
    t.end();
  });

test('4 came, no bill for them yet: asked, as nobody can tell', async (t) => {
  const s = await supplier();
  const first = await s.came('2026-03-02', 4);
  const d = await receive(await s.bill('2026-03-04', 6), '2026-03-05');
  t.deepEqual([named(d), more(d)], [[first], '4']);
  t.end();
});

test('4 came, 10 billed: asked for all 10, silent for the 6 still to come', async (t) => {
  const s = await supplier();
  const first = await s.came('2026-03-02', 4);
  const d = await receive(await s.bill('2026-03-04', 10), '2026-03-05');
  t.deepEqual([named(d), more(d)], [[first], '4']);
  await lower(s.party, d.name, 6, s.orderItem);
  const { approval } = await write('request_approval', {
    schemaName: RECEIPT,
    name: d.name,
  });
  t.equal((await page(approval.id)).maybeTwice, undefined);
  t.end();
});

test('goods sent back before their bill: only what is here counts', async (t) => {
  const s = await supplier(10);
  const first = await s.came('2026-03-01', 3);
  const back = await write('draft_stock_return', {
    against: { schemaName: RECEIPT, name: first },
    lines: [{ item: 'Ghế', quantity: 3 }],
    date: '2026-03-02',
  });
  await post(RECEIPT, back.name ?? back.draft.name);
  const last = await s.bill('2026-03-03', 3);
  const typed = await write('create_draft_purchase_invoice', {
    party: s.party,
    date: '2026-03-04',
    items: [{ item: 'Ghế', quantity: 1, rate: '600000', tax: 'VAT-10-IN' }],
  });
  await post(PI, typed.name);
  await s.bill('2026-03-05', 3);
  await s.came('2026-03-07', 3, '600000');
  // 3 are here, 7 were billed: 3 more aren't beyond what was billed.
  t.deepEqual(named(await receive(last, '2026-03-08')), []);
  t.end();
});

test('billed and not here yet covers what came first', async (t) => {
  const s = await supplier(10);
  await s.came('2026-03-02', 3, '600000');
  const later = await s.came('2026-03-03', 2, '600000');
  await s.bill('2026-03-04', 3);
  const its = await receive(await s.bill('2026-03-05', 2), '2026-03-06');
  t.deepEqual(named(its), [later], 'the 3 are taken for the first that came');
  t.end();
});

test('goods that came free of charge are never asked about', async (t) => {
  const s = await supplier(0);
  await s.came('2026-03-02', 3, '0');
  t.deepEqual(
    named(await receive(await s.bill('2026-03-04', 5), '2026-03-05')),
    []
  );
  t.end();
});

test('goods of two years ago are not asked about, of last year they are', async (t) => {
  const s = await supplier(0);
  await s.came('2024-12-30', 4);
  t.deepEqual(
    named(await receive(await s.bill('2026-03-04', 4), '2026-03-05')),
    []
  );
  const b = await supplier(0);
  const last = await b.came('2025-12-30', 4);
  t.deepEqual(
    named(await receive(await b.bill('2026-03-04', 4), '2026-03-05')),
    [last]
  );
  t.end();
});

test('an old order: its bills count too, whatever their day', async (t) => {
  const s = await supplier();
  await s.came('2024-03-02', 4);
  await s.bill('2024-03-04', 4);
  const next = await receive(await s.bill('2026-03-06', 6), '2026-03-07');
  t.deepEqual(named(next), [], '4 came and were billed two years ago');
  const b = await supplier();
  const first = await b.came('2024-03-02', 4);
  const again = await receive(await b.bill('2024-03-04', 4), '2026-03-08');
  t.deepEqual(named(again), [first], 'the old 4, received again: asked');
  t.end();
});

test('on the approval and in a batch: display only, and it posts', async (t) => {
  const s = await supplier();
  const first = await s.came('2026-03-02', 4);
  const d = await receive(await s.bill('2026-03-04', 4), '2026-03-05');
  const { batch } = await write('request_batch_approval', {
    documents: [{ schemaName: RECEIPT, name: d.name }],
  });
  const [its] = batch.maybeTwices;
  t.deepEqual(
    [its.name, its.of, its.documents.map((x: Any) => x.name)],
    [d.name, RECEIPT, [first]]
  );

  const b = await supplier();
  const other = await b.came('2026-03-02', 4);
  const e = await receive(await b.bill('2026-03-04', 4), '2026-03-05');
  const { approval } = await write('request_approval', {
    schemaName: RECEIPT,
    name: e.name,
  });
  const p = await page(approval.id);
  t.deepEqual(
    p.maybeTwice.documents.map((x: Any) => x.name),
    [other]
  );
  t.equal(p.contentHash, approval.contentHash, 'nothing signed of it');
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'lần giao khác',
    },
    TOKEN
  );
  await write('submit_document', { schemaName: RECEIPT, name: e.name });
  t.ok((await fyo.doc.getDoc(RECEIPT, e.name)).submitted, 'refuses nothing');
  t.end();
});

test('two bills for the next goods, both received in one batch', async (t) => {
  const s = await supplier();
  const first = await s.came('2026-03-02', 4);
  const [b1, b2] = [
    await s.bill('2026-03-04', 3),
    await s.bill('2026-03-04', 3),
  ];
  const [d1, d2] = [
    await receive(b1, '2026-03-05'),
    await receive(b2, '2026-03-05'),
  ];
  const { batch } = await write('request_batch_approval', {
    documents: [d1, d2].map((d) => ({ schemaName: RECEIPT, name: d.name })),
  });
  // 4 + 3 + 3 came, 6 billed: 1 more after the first, 4 after both.
  t.deepEqual(
    (batch.maybeTwices ?? []).map((n: Any) => [
      n.name,
      n.documents.map((x: Any) => x.name),
      /would have ([\d.]+) more/.exec(n.documents[0].fact.en)?.[1],
    ]),
    [
      [d1.name, [first], '1'],
      [d2.name, [first], '4'],
    ]
  );
  t.end();
});

test('a household: the bill no longer says to receive what came in', async (t) => {
  const g: Any = await companyWithGoods('FIFO', 'household');
  const item = await g.item(90000);
  const r: Doc = await g.receive(
    [{ item, quantity: 4, rate: 90000 }],
    '2026-11-02'
  );
  const { note } = await billNote(g, item, 6);
  t.deepEqual(note, [['cameIn', [r.name], 4]], 'another quantity');
  const b = await g.item(90000);
  t.deepEqual((await billNote(g, b, 6)).note, [['notReceived', [], undefined]]);
  t.end();
});
test('a household: the bill is approved already: the owner’s way out', async (t) => {
  for (const inBatch of [false, true]) {
    // The gate, but not for the goods that came in before.
    let isOn = false;
    const g: Any = await companyWithGoods('FIFO', 'household', {
      ...approvalsPostingGate,
      check: (r: Any, f: Any) =>
        isOn
          ? approvalsPostingGate.check(r, f)
          : Promise.resolve({ allow: true, ref: 'setup' }),
    } as Any);
    const decide = async (id: string, decision: string) =>
      (id.startsWith('APB') ? decideBatch : decideApproval)(
        g.fyo,
        id,
        {
          decision,
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'ok',
        } as Any,
        THEIRS
      );
    const item = await g.item(90000);
    const number = { invoiceSeries: '1C26TAA', invoiceNumber: '460' };
    const came = await g.receive(
      [{ item, quantity: 4, rate: 90000 }],
      '2026-11-02'
    );
    isOn = true;
    const bill = async (more: Any) =>
      (
        await g.write('create_draft_purchase_invoice', {
          party: 'NCC',
          date: '2026-11-04',
          items: [{ item, quantity: 4, rate: '90000', tax: 'VAT-10-IN' }],
          ...more,
        })
      ).name as string;
    const one = { schemaName: PI, name: await bill(number) };
    const asked = inBatch
      ? await g.write('request_batch_approval', {
          documents: [one, { schemaName: PI, name: await bill({}) }],
        })
      : await g.write('request_approval', one);
    await decide((asked.batch ?? asked.approval).id, 'approve');
    const refused = async (tool: string, input: Any) => {
      try {
        await g.write(tool, input);
        return null;
      } catch (e) {
        return `${(e as Any).code as string} ${(e as Error).message}`;
      }
    };
    const right = {
      receipt: came.name,
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
      date: '2026-11-04',
      ...number,
    };
    t.match(
      (await refused('discard_draft', one)) ?? '',
      inBatch
        ? /ask for this draft alone \(request_approval/
        : /ask for this draft alone in a batch \(request_batch_approval/,
      `${inBatch ? 'in a batch' : 'alone'}: approved, it can't go`
    );
    t.match(
      (await refused('draft_invoice_from_receipt', right)) ?? '',
      new RegExp(`already hold ${one.name}`),
      'and its number is taken'
    );
    // As the refusal says: asked for the same way, the approved one comes back.
    const again = inBatch
      ? await g.write('request_approval', one)
      : await g.write('request_batch_approval', { documents: [one] });
    await decide((again.batch ?? again.approval).id, 'reject');
    t.equal(await refused('discard_draft', one), null, 'then it can go');
    const made = await g.write('draft_invoice_from_receipt', right);
    t.deepEqual(made.vatInCost.left, [], 'and the VAT is in the goods');
  }
  t.end();
});
test('a household: 4 came, the bill is for 10: to the end by the advice', async (t) => {
  const g: Any = await companyWithGoods('FIFO', 'household');
  const item = await g.item(90000);
  const number = {
    invoiceSeries: '1C26TAA',
    invoiceNumber: '460',
    invoiceDate: '2026-11-04',
  };
  const submit = async (schemaName: string, name: string) =>
    (await g.fyo.doc.getDoc(schemaName, name)).submit();
  const four = await g.receive(
    [{ item, quantity: 4, rate: 90000 }],
    '2026-11-02'
  );
  const whole = await g.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: '2026-11-04',
    ...number,
    items: [{ item, quantity: 10, rate: '90000', tax: 'VAT-10-IN' }],
  });
  t.match(
    whole.vatInCost.left[0].words ??
      whole.vatInCost.todo ??
      JSON.stringify(whole.vatInCost),
    /discard_draft this bill/
  );
  await g.write('discard_draft', { schemaName: PI, name: whole.name });
  const part = await g.write('draft_invoice_from_receipt', {
    receipt: four.name,
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    date: '2026-11-04',
    ...number,
  });
  await submit(PI, part.name);
  const six = await g.receive(
    [{ item, quantity: 6, rate: 90000 }],
    '2026-11-09'
  );
  const rest = await g.write('draft_invoice_from_receipt', {
    receipt: six.name,
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    date: '2026-11-09',
    ...number,
    partOfInvoice: true,
    partOfInvoiceTotal: '990000',
  });
  await submit(PI, rest.name);
  const b = await g.balances('3389', '331', '1561');
  t.equal(Math.round(b['3389'] ?? 0), 0, 'nothing stays');
  t.equal(Math.round(Math.abs(b['331'])), 990000, 'owed once, with VAT');
  t.end();
});
test('a household: 10 came, the bill is for 4: to the end by the advice', async (t) => {
  const g: Any = await companyWithGoods('FIFO', 'household');
  const item = await g.item(90000);
  const ten = await g.receive(
    [{ item, quantity: 10, rate: 90000 }],
    '2026-11-02'
  );
  const { note } = await billNote(g, item, 4);
  t.deepEqual(note, [['cameIn', [ten.name], 10]]);
  const draft = await g.write('draft_invoice_from_receipt', {
    receipt: ten.name,
    date: '2026-11-04',
  });
  const low = await g.write('update_draft_invoice', {
    schemaName: PI,
    name: draft.name,
    party: 'NCC',
    date: '2026-11-04',
    items: [{ item, quantity: 4, rate: '90000', tax: 'VAT-10-IN' }],
  });
  await (await g.fyo.doc.getDoc(PI, low.name)).submit();
  const b = await g.balances('3389', '331');
  t.equal(Math.round(b['3389']), -540000, 'the 6 without a bill, no VAT');
  t.equal(Math.round(b['331']), -396000, 'the 4, with VAT');
  t.end();
});
async function billNote(g: Any, item: string, quantity: number) {
  const bill = g.fyo.doc.getNewDoc(PI, {
    party: 'NCC',
    date: new Date('2026-11-04T00:00:00'),
    account: g.acc('331'),
  });
  await bill.append('items', { item, quantity, rate: 90000, tax: 'VAT-10-IN' });
  await bill.sync();
  const { vatInCostNote } = await import('../vatInCost');
  const its = (await vatInCostNote(bill)) as Any;
  return {
    note: its.left.map((l: Any) => [l.kind, l.receipts, l.units]),
  };
}

test('close', async (t) => {
  await closeAll();
  t.end();
});
closeTestFyo(fyo, __filename);
