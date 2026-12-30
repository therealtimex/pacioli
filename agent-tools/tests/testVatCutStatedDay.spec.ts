/**
 * Issue 458: the owner's word against the shipments (Vietnam, 8 % after its last day): a
 * draft "delivered by 31/12" keeps 8 % only for units that are on no shipment,
 * also while the order isn't fully shipped; and an approved one whose
 * shipments change is asked for again before it posts. An order of 10: 4 left
 * on 30/12/2026. Synthetic company; every figure is made up (shared rule 9).
 */
import { shipmentDays, vatCutReading } from 'models/regionalModels/vn/vatCut';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { vatCutListed } from '../vatCut';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-cut-word-1';
const [DEC, JAN, LATE] = ['2026-12-30', '2027-01-03', '2027-01-05'];
const CUSTOMER = 'Khách Mẫu';
const TEN = [{ line: 1, tax: 'VAT-10-OUT' }];
let tokens: (string | undefined)[] = [];
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-cut-word-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử thứ tự hóa đơn',
      ...input,
    })
  ).result as Any;
const ask = async (schemaName: string, name: string) =>
  (await write('request_approval', { schemaName, name })).approval;
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(schemaName: string, name: string) {
  await approve((await ask(schemaName, name)).id);
  return write('submit_document', { schemaName, name });
}
const doc = (name: string) =>
  fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true });

interface Order {
  name: string;
  orderItem: string;
  shipments: string[];
}
async function order(
  parts: [day: string, quantity: number][],
  quantity = parts.reduce((n, [, q]) => n + q, 0)
): Promise<Order> {
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: 'Kệ 8', quantity, rate: '1000000', tax: 'VAT-8-OUT' }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const o = {
    name: so.name as string,
    orderItem: so.progress.lines[0].orderItem as string,
    shipments: [] as string[],
  };
  for (const [day, q] of parts) await ship(o, day, q);
  return o;
}
async function ship(o: Order, date: string, quantity: number) {
  const s = await write('draft_shipment_from_order', {
    order: o.name,
    date,
    location: 'Kho Mẫu',
    lines: [{ orderItem: o.orderItem, quantity }],
  });
  await post('Shipment', s.draft.name);
  o.shipments.push(s.draft.name);
}
const bill = async (o: Order, quantity: number, lineTaxes?: typeof TEN) =>
  (
    await write('draft_invoice_from_order', {
      order: o.name,
      date: LATE,
      lines: [{ orderItem: o.orderItem, quantity }],
      ...(lineTaxes ? { lineTaxes } : {}),
    })
  ).draft.name as string;
/** An 8 % draft's or invoice's day, and whether it is told 8 % had ended. */
async function at8(name: string) {
  const l = (await vatCutReading(await doc(name)))!.lines[0];
  return [l.day, l.ended];
}
test('setup: a customer, an item at 8 %, stock', async (t) => {
  tokens = [
    process.env.PACIOLI_APPROVER_TOKEN,
    process.env.PACIOLI_AGENT_TOOL_TOKEN,
  ];
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  await write('create_item', {
    name: 'Kệ 8',
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax: 'VAT-8-OUT',
  });
  const r = await write('create_draft_purchase_receipt', {
    party: 'NCC Mẫu',
    date: '2026-12-01',
    items: [
      { item: 'Kệ 8', quantity: 2000, rate: '600000', location: 'Kho Mẫu' },
    ],
  });
  await post('PurchaseReceipt', r.name);
  t.end();
});

/** The first draft's quantity changed, at 8 %: its total, or the refusal. */
const raise = (name: string, quantity: number, more: Any = {}) =>
  write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name,
    party: CUSTOMER,
    date: LATE,
    items: [{ item: 'Kệ 8', quantity, rate: '1000000', tax: 'VAT-8-OUT' }],
    ...more,
  }).then(
    (r: Any) => r.grandTotal as string,
    (e: Any) => e
  );

/** Goods of a posted shipment come back, and that is posted. */
async function giveBack(
  shipment: string,
  quantity: number,
  day = new Date(2027, 0, 4)
) {
  const sent = (await fyo.doc.getDoc('Shipment', shipment)) as Any;
  const back = await sent.getReturnDoc();
  await back.set('date', day);
  await back.items[0].set('quantity', -quantity);
  await back.sync();
  await post('Shipment', back.name);
}

/** Posts a credit note for part of an invoice's goods. */
async function creditPart(name: string, quantity: number) {
  const credit = await ((await doc(name)) as Any).getReturnDoc();
  await credit.set('date', new Date(2027, 0, 6));
  await credit.set('returnReason', 'trả lại hàng');
  await credit.items[0].set('quantity', -quantity);
  await credit.sync();
  await post('SalesInvoice', credit.name);
}

const WORD = '2026-12-31';
const byWord = async (o: Order, quantity: number) =>
  (
    await write('draft_invoice_from_order', {
      order: o.name,
      date: LATE,
      deliveredOn: WORD,
      lines: [{ orderItem: o.orderItem, quantity }],
    })
  ).draft.name as string;
/** Saved again with the owner's word: its total, or the refusal's words. */
const again = async (name: string, quantity: number) => {
  const e = await raise(name, quantity, { deliveredOn: WORD });
  return typeof e === 'string' ? e : String((e as Any).message);
};
const isPosted = async (name: string) => !!(await doc(name)).submitted;
const yes = {
  decision: 'approve',
  approverId: 'human-1',
  approverKind: 'human',
  reason: 'đã kiểm tra',
} as const;

test('some of its goods left in January: told so, and lowered to the rest', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  const b = await byWord(o, 6);
  t.deepEqual(await at8(b), [WORD, false], 'before: by the word');
  await ship(o, JAN, 3);
  t.deepEqual(await at8(b), [JAN, true], 'three of the six left in January');
  t.deepEqual(await at8(a), [DEC, false], 'the other draft stays as it was');

  const { approval } = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: b,
  });
  const { words } = approval.vatCut.lines[0];
  t.match(words.en, /delivered on 31\/12\/2026, but a posted shipment/);
  t.match(words.vi, /ngày 31\/12\/2026, nhưng phiếu giao hàng/);
  t.match(words.pl, /31\/12\/2026, ale zaksięgowane wydanie/);

  t.match(await again(b, 6), /only 3 of its 6 units are on no posted shipment/);
  // Without the day: refused as before, and told that the draft had one.
  const without = String(((await raise(b, 3)) as Any).message);
  t.match(without, /stated delivery day, 2026-12-31, and this change leaves/);
  t.match(without, /Ask the Human .* The draft is unchanged\.$/);
  t.equal(without.match(/The draft is unchanged/g)?.length, 1);
  t.match(await again(b, 4), /only 3 of its 4 units/, 'one too many');
  t.equal(await again(b, 3), '3240000.00', 'the number it names is taken');
  t.deepEqual(await at8(b), [WORD, false]);
  const c = await bill(o, 3, TEN);
  t.equal(await again(b, 3), '3240000.00', 'whatever is drafted after it');
  for (const name of [a, b, c]) await post('SalesInvoice', name);
  t.deepEqual(await at8(b), [WORD, false], 'posted: the same');
  t.end();
});

test('all of it left in January: the old day is not offered again', async (t) => {
  const o = await order([[DEC, 4]], 10);
  await bill(o, 4);
  const b = await byWord(o, 6);
  await ship(o, JAN, 6);
  const { message } = (await raise(b, 3)) as Any;
  t.match(String(message), /were shipped on 2027-01-03/);
  t.notOk(String(message).includes('stated delivery day'));
  t.end();
});

test('drafted after the shipment: no more than is on none', async (t) => {
  const o = await order(
    [
      [DEC, 4],
      [JAN, 3],
    ],
    10
  );
  await bill(o, 4);
  await byWord(o, 6).then(
    () => t.fail('all six by the word'),
    (e) => t.match(String(e.message), /only 3 of its 6 units/)
  );
  const b = await byWord(o, 3);
  t.deepEqual(await at8(b), [WORD, false], 'before the ones of January');
  await byWord(o, 1).then(
    () => t.fail('a second one by the word'),
    (e) => t.match(String(e.message), /./, 'the word is used up')
  );
  t.end();
});

test('a shipment by the stated day says nothing against it', async (t) => {
  const o = await order([[DEC, 4]], 10);
  await bill(o, 4);
  const b = await byWord(o, 6);
  await ship(o, WORD, 3);
  t.deepEqual(await at8(b), [WORD, false], 'some of it');
  t.equal(await again(b, 6), '6480000.00', 'saved again');
  await ship(o, WORD, 3);
  t.equal((await at8(b))[1], false, 'and all of it');
  t.end();
});

test('goods of January that come back are still January’s', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  const b = await byWord(o, 6);
  await ship(o, JAN, 6);
  t.deepEqual(await at8(b), [JAN, true]);
  await giveBack(o.shipments[1], 3);
  t.deepEqual(await at8(b), [JAN, true], 'three back: the word covers none');
  t.match(await again(b, 3), /its goods left on a posted shipment dated/);
  t.deepEqual(await at8(a), [DEC, false], 'December’s stay December’s');
  t.end();
});

test('December’s goods that came back in January: not delivered again by then', async (t) => {
  for (const [day, most] of [
    [new Date(2026, 11, 31), 8],
    [new Date(2027, 0, 2), 6],
  ] as const) {
    // 4 left on 30/12, 2 came back, 2 were billed; 2 more left on 03/01.
    const o = await order([[DEC, 4]], 10);
    await bill(o, 2);
    await giveBack(o.shipments[0], 2, day);
    await ship(o, JAN, 2);
    const b = await byWord(o, 1);
    // Back by the 31st, they can have gone out again that day; but then the
    // two of January are others.
    const right = most === 8 ? 6 : most;
    t.equal(await again(b, right), `${right * 1080000}.00`, `${right} are`);
    const more = await again(b, right + 1);
    t.ok(more.includes(`no more than ${right}`), more);
  }
  t.end();
});

test('goods that came back and left again take no other unit', async (t) => {
  for (const [first, rest] of [
    [DEC, 6],
    [JAN, 3],
  ] as const) {
    // 4 left in December; 3 of one shipment came back and left again.
    const parts: [string, number][] = [[DEC, 4]];
    if (first === JAN) parts.push([JAN, 3]);
    const o = await order(parts, 10);
    await giveBack(o.shipments[parts.length - 1], 3);
    await ship(o, LATE, 3);
    // What stayed with the customer of December's is billed.
    await bill(o, first === DEC ? 1 : 4);
    const b = await byWord(o, 1);
    t.equal(await again(b, rest), `${rest * 1080000}.00`, `${first}: ${rest}`);
    const more = await again(b, rest + 1);
    t.ok(more.includes(`no more than ${rest}`), more);
  }
  t.end();
});

test('posted first, shipped after it: the VAT return names it', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const b = await byWord(o, 6);
  await post('SalesInvoice', b);
  const listed = async () =>
    (
      await vatCutListed(fyo, 'sales', [
        { invoice: b, party: CUSTOMER, rate: '8', isReturn: false } as Any,
      ])
    )[0].ended;
  t.equal(await listed(), false);
  await ship(o, JAN, 3);
  t.equal(await listed(), false, 'the four of December are its own too');
  await ship(o, JAN, 3);
  t.equal(await listed(), true, 'only four left by then');
  t.end();
});

test('posted by the word and credited: only what is left of it counts', async (t) => {
  // 1 of 7 left in December; 5 by the word are posted; then 4 leave.
  for (const [credited, ended] of [
    [0, true],
    [1, true],
    [2, false],
    [5, false],
  ] as const) {
    const o = await order([[DEC, 1]], 7);
    const b = await byWord(o, 5);
    await post('SalesInvoice', b);
    if (credited) await creditPart(b, credited);
    await ship(o, JAN, 4);
    t.equal(
      (await at8(b))[1],
      ended,
      `${credited} credited; December has 1, and 2 can be by word`
    );
    const { vatCut } = (
      await invokeAgentTool(fyo, 'get_vat_return', { period: '2027-01' })
    ).result as Any;
    t.equal(
      vatCut?.invoices?.find((x: Any) => x.name === b)?.ended,
      ended,
      'and the VAT return'
    );
  }
  t.end();
});

/** A posted credit note on units of invoice `a`, its goods not back yet. */
const credit = async (a: string, quantity = 1) => {
  const { name } = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: a,
    date: '2027-01-06',
    returnReason: 'trả lại hàng',
    lines: [{ item: 'Kệ 8', quantity }],
  });
  await post('SalesInvoice', name);
  return name as string;
};
/** The same, and what the last shipment took of them comes back. */
const creditOne = async (
  a: string,
  /** Between the return's drafting and its posting. */
  between?: () => Promise<unknown>,
  quantity = 1
) => {
  const { drafts } = await write('draft_stock_return_for_note', {
    invoiceType: 'SalesInvoice',
    note: await credit(a, quantity),
    date: '2027-01-06',
  });
  await between?.();
  await post('Shipment', drafts[0].name);
};
/** 3 left in December and 1 in January; this one was on the first invoice. */
const oneBack = async (
  o: Order,
  a: string,
  between?: () => Promise<unknown>
) => {
  await ship(o, JAN, 1);
  await creditOne(a, between);
};

test('goods of January came back for another invoice: a posted one keeps its days', async (t) => {
  const first = async (o: Order) => {
    const a = await bill(o, 2);
    await post('SalesInvoice', a);
    return a;
  };
  const o = await order([[DEC, 3]], 4);
  const a = await first(o);
  const b = await byWord(o, 2);
  await post('SalesInvoice', b);
  t.deepEqual(await at8(b), [WORD, false], 'one left, one by the word');
  await oneBack(o, a);
  t.deepEqual(await at8(b), [JAN, true], 'one left in January: still told');

  const p = await order([[DEC, 3]], 4);
  await oneBack(p, await first(p));
  const later = await bill(p, 2);
  t.deepEqual(await at8(later), [DEC, false], 'a later one: December’s two');
  await post('SalesInvoice', later);
  t.deepEqual(await at8(later), [DEC, false], 'posted, too');

  // Drafted before the goods came back and posted after it: one answer.
  const q = await order([[DEC, 3]], 4);
  const c = await first(q);
  const d = await byWord(q, 2);
  await oneBack(q, c);
  t.deepEqual(await at8(d), [DEC, false], 'a draft goes by the shipments');
  await post('SalesInvoice', d);
  t.deepEqual(await at8(d), [DEC, false], 'and so once it is posted');

  // Posted while the goods return was only a draft.
  const r = await order([[DEC, 3]], 4);
  const e = await first(r);
  const f = await byWord(r, 2);
  let then: unknown;
  await oneBack(r, e, async () => {
    await post('SalesInvoice', f);
    then = await at8(f);
  });
  t.deepEqual(await at8(f), then, 'the return changes nothing afterwards');

  // The one that is credited had its unit by the owner's word.
  const u = await order([[DEC, 2]], 8);
  const g = await byWord(u, 1);
  await post('SalesInvoice', g);
  const h = await bill(u, 2);
  await post('SalesInvoice', h);
  await oneBack(u, g);
  t.deepEqual(await at8(h), [DEC, false], 'December’s two, as posted');
  t.end();
});

/**
 * Three left on 30/12, one on 03/01. A has two of them, B two by the word. A
 * credit note on A whose goods stay with the customer counts for B too:
 * December's third unit has to be on an invoice. Goods that came back for it
 * after B was posted don't.
 */
test('another invoice is credited: what that does to a posted one', async (t) => {
  const start = async () => {
    const o = await order([[DEC, 3]], 4);
    const a = await bill(o, 2);
    await post('SalesInvoice', a);
    return { o, a, b: await byWord(o, 2) };
  };
  /** Its day, whether 8 % had ended, and its units of December. */
  const read = async (name: string) => {
    const d = await doc(name);
    const { leftBy } = await shipmentDays(fyo, d, (d.items as Any[])[0]);
    return [...(await at8(name)), leftBy('2026-12-31')];
  };
  const ended = [JAN, true, 1];
  const kept = [DEC, false, 2];

  const x = await start();
  await post('SalesInvoice', x.b);
  await ship(x.o, JAN, 1);
  t.deepEqual(await read(x.b), ended, 'as posted');
  await creditOne(x.a, async () =>
    t.deepEqual(await read(x.b), kept, 'the customer keeps the goods')
  );
  t.deepEqual(await read(x.b), ended, 'the goods are back: as posted');

  // Its approver knew the credit note, but not that the goods came back.
  const y = await start();
  await ship(y.o, JAN, 1);
  await creditOne(y.a, async () => {
    await post('SalesInvoice', y.b);
    t.deepEqual(await read(y.b), kept, 'posted after the credit note');
  });
  t.deepEqual(await read(y.b), kept, 'the goods came later');

  // Credited for two, and one of them comes back.
  const z = await start();
  await post('SalesInvoice', z.b);
  await ship(z.o, JAN, 1);
  await creditOne(z.a, undefined, 2);
  t.deepEqual(await read(z.b), kept, 'the other one is still with them');

  // Four by the word, of which one comes back: December's own unit stays.
  const p = await order(
    [
      [DEC, 1],
      [JAN, 1],
    ],
    6
  );
  const four = await byWord(p, 4);
  await post('SalesInvoice', four);
  const one = await bill(p, 1);
  await post('SalesInvoice', one);
  t.deepEqual(await read(one), [DEC, false, 1], 'one, by its shipment');
  await creditOne(four, undefined, 2);
  t.deepEqual(await read(one), [DEC, false, 1], 'not moved');

  // At 10 %: credited, goods kept, and one more left in December.
  const r = await order(
    [
      [DEC, 1],
      [JAN, 2],
    ],
    4
  );
  const first = await bill(r, 1, TEN);
  await post('SalesInvoice', first);
  const rest = await bill(r, 3, TEN);
  await post('SalesInvoice', rest);
  const december = async () => {
    const d = await doc(rest);
    const { leftBy } = await shipmentDays(fyo, d, (d.items as Any[])[0]);
    return leftBy('2026-12-31');
  };
  t.equal(await december(), 0, 'December’s one is the first invoice’s');
  await credit(first);
  t.equal(await december(), 1, 'credited: it is on this one');
  await ship(r, DEC, 1);
  t.equal(await december(), 2, 'both of December’s');

  // Billed once more: December's three and January's one are each on one.
  const w = await start();
  await post('SalesInvoice', w.b);
  await ship(w.o, JAN, 1);
  await credit(w.a);
  const c = await bill(w.o, 1, TEN);
  await post('SalesInvoice', c);
  t.deepEqual(await read(w.b), kept, 'December’s third is on this one');
  const again10 = await doc(c);
  const { last } = await shipmentDays(
    fyo,
    again10,
    (again10.items as Any[])[0]
  );
  t.equal(last, JAN, 'and January’s on the new one');
  t.end();
});

test('dated February: all of it was delivered earlier, less its credit note', async (t) => {
  for (const [credited, january, earlier] of [
    [0, 160000, 400000],
    [3, 0, 160000],
  ]) {
    const o = await order([[DEC, 1]], 7);
    const { draft } = await write('draft_invoice_from_order', {
      order: o.name,
      date: '2027-02-05',
      deliveredOn: WORD,
      lines: [{ orderItem: o.orderItem, quantity: 5 }],
    });
    await post('SalesInvoice', draft.name);
    if (credited) await creditPart(draft.name, credited);
    await ship(o, JAN, 4);
    const doc5 = await doc(draft.name);
    const { leftBy } = await shipmentDays(
      fyo,
      doc5,
      ((doc5 as Any).items as Any[])[0]
    );
    // 1 by December's shipment, 2 by the word, 2 of January's. Once 3 are
    // credited all of it goes by the word's day.
    t.deepEqual(
      [leftBy(DEC), leftBy(WORD), leftBy('2027-01-31')],
      credited ? [0, 0, 0] : [1, 3, 5],
      `${credited} credited: units left by a day`
    );
    const across = async (period: string) => {
      const { salesAcross } = (
        await invokeAgentTool(fyo, 'get_vat_return', { period })
      ).result as Any;
      const its = Object.values(salesAcross ?? {})
        .flatMap((x: Any) => x?.sales ?? [])
        .filter((x: Any) => x.name === draft.name);
      return its.reduce((sum, x: Any) => sum + Number(x.vat), 0);
    };
    t.equal(await across('2027-01'), january, 'for January');
    t.equal(await across('2027-02'), earlier, 'for February');
  }
  t.end();
});

test('approved, then shipped in January: asked for again before it posts', async (t) => {
  const o = await order([[DEC, 4]], 10);
  await post('SalesInvoice', await bill(o, 4));
  const b = await byWord(o, 6);
  const of = { schemaName: 'SalesInvoice', name: b };
  const first = await ask('SalesInvoice', b);
  await approve(first.id);
  await ship(o, JAN, 3);
  const no = await write('submit_document', of).then(
    () => null,
    (e: Any) => e
  );
  t.equal(no?.code, 'APPROVAL_STALE', no?.message);
  t.equal(no?.details.staleCause, 'SHIPPED_AFTER_CUT');
  t.match(no?.message, /shows goods of this line leaving on 03\/01\/2027/);
  t.notOk(await isPosted(b), 'not posted');
  const seen = (await invokeAgentTool(fyo, 'get_approval', { id: first.id }))
    .result as Any;
  t.equal(seen.staleCause, 'SHIPPED_AFTER_CUT', 'its page too');

  // 8 % can still be right: whoever approves has the shipment's day now.
  const second = await ask('SalesInvoice', b);
  t.notEqual(second.id, first.id, 'a new request');
  t.ok(second.vatCut.ended, 'its page says so');
  await approve(second.id);
  await write('submit_document', of);
  t.ok(await isPosted(b), 'approved knowing it: posts');
  t.end();
});

test('approved, then a shipment that changes nothing: posts', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  const b = await byWord(o, 3);
  for (const name of [a, b])
    await approve((await ask('SalesInvoice', name)).id);
  await ship(o, JAN, 3);
  for (const name of [a, b]) {
    await write('submit_document', { schemaName: 'SalesInvoice', name });
    t.ok(await isPosted(name));
  }
  t.end();
});

test('approved by its shipment, and that is cancelled', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  await approve((await ask('SalesInvoice', a)).id);
  const on = { schemaName: 'Shipment', name: o.shipments[0] };
  const req = await write('request_approval', { ...on, action: 'cancel' });
  await approve(req.approval.id);
  await write('cancel_document', on);
  await write('submit_document', { schemaName: 'SalesInvoice', name: a }).then(
    () => t.fail('posted'),
    (e: Any) => t.equal(e.details.staleCause, 'SHIPPED_AFTER_CUT')
  );
  t.end();
});

test('approved, and another invoice of the order takes December’s goods', async (t) => {
  const o = await order(
    [
      [DEC, 4],
      [JAN, 3],
    ],
    10
  );
  const other = await bill(o, 2, TEN);
  const a = await bill(o, 2);
  await approve((await ask('SalesInvoice', a)).id);
  const of = { schemaName: 'SalesInvoice', name: a };
  const items = [
    { item: 'Kệ 8', quantity: 4, rate: '1000000', tax: 'VAT-10-OUT' },
  ];
  await raise(other, 4, { items });
  t.deepEqual(await at8(a), [JAN, true], 'the other one has the four now');
  await write('submit_document', of).then(
    () => t.fail('posted'),
    (e: Any) => t.equal(e.details.staleCause, 'SHIPPED_AFTER_CUT')
  );
  await raise(other, 2, { items: [{ ...items[0], quantity: 2 }] });
  await write('submit_document', of);
  t.ok(await isPosted(a), 'as it was approved: posts');
  t.end();
});

test('approved, and the order is for less now', async (t) => {
  const o = await order([[DEC, 4]], 10);
  await bill(o, 4);
  const b = await byWord(o, 3);
  await ship(o, JAN, 3);
  await approve((await ask('SalesInvoice', b)).id);
  t.deepEqual(await at8(b), [WORD, false], 'before');
  await write('amend_order', {
    order: o.name,
    reason: 'không lấy nữa',
    lines: [{ orderItem: o.orderItem, quantity: 7 }],
  });
  t.deepEqual(await at8(b), [JAN, true], 'nothing more is to come of it');
  await write('submit_document', { schemaName: 'SalesInvoice', name: b }).then(
    () => t.fail('posted'),
    (e: Any) => t.equal(e.details.staleCause, 'SHIPPED_AFTER_CUT')
  );
  t.end();
});

test('a batch that is approved knowing it: its own invoices don’t stop it', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  const b = await byWord(o, 6);
  await ship(o, JAN, 3);
  t.deepEqual(await at8(b), [JAN, true]);
  const { batch } = await write('request_batch_approval', {
    documents: [a, b].map((name) => ({ schemaName: 'SalesInvoice', name })),
  });
  await decideBatch(fyo, batch.id, yes, TOKEN);
  const done = await write('submit_batch', { batchId: batch.id });
  t.notOk(done.stoppedAt, JSON.stringify(done.stoppedAt ?? null));
  t.deepEqual([await isPosted(a), await isPosted(b)], [true, true]);
  t.end();
});

test('in one batch with the shipment: not together, but by itself after it', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 4);
  const b = await byWord(o, 6);
  const { draft } = await write('draft_shipment_from_order', {
    order: o.name,
    date: JAN,
    location: 'Kho Mẫu',
    lines: [{ orderItem: o.orderItem, quantity: 3 }],
  });
  const { batch } = await write('request_batch_approval', {
    documents: [
      { schemaName: 'Shipment', name: draft.name },
      { schemaName: 'SalesInvoice', name: a },
      { schemaName: 'SalesInvoice', name: b },
    ],
  });
  await decideBatch(fyo, batch.id, yes, TOKEN).then(
    () => t.fail('approved, though its page says that no shipment shows it'),
    (e: Any) => {
      t.match(e.message, new RegExp(`would refuse SalesInvoice ${b}`));
      t.match(e.message, /by itself.*once its shipments are posted/);
    }
  );
  await post('Shipment', draft.name);
  const { id, vatCut } = await ask('SalesInvoice', b);
  t.ok(vatCut.ended, 'by itself: its page says it');
  await approve(id);
  await write('submit_document', { schemaName: 'SalesInvoice', name: b });
  t.ok(await isPosted(b), 'and it posts');
  t.end();
});

test('another draft is refused: the one with the word is named first', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 2);
  const b = await byWord(o, 6);
  await ship(o, JAN, 3);
  const e = (await raise(a, 4)) as Any;
  t.match(e.message, new RegExp(`${b} has 6 at 8% by a stated delivery day`));
  t.match(e.message, /only 3 of this order line are on no shipment/);
  t.match(e.message, /Lower that one to 3 at 8% in all first/);
  t.match(e.message, /Then this draft can have 4\./);
  t.equal(await again(b, 3), '3240000.00');
  t.equal(await raise(a, 4), '4320000.00', 'as it said');
  t.end();
});

test('the same, when that one is posted: the accountant', async (t) => {
  const o = await order([[DEC, 4]], 10);
  const a = await bill(o, 2);
  await post('SalesInvoice', await byWord(o, 6));
  await ship(o, JAN, 3);
  const e = (await raise(a, 4)) as Any;
  t.match(e.message, /It is posted, or one of them is: tell the Human/);
  t.doesNotMatch(e.message, /Lower that one/);
  t.end();
});

test('a credit note on the one with the word: the promise is kept', async (t) => {
  const o = await order(
    [
      [DEC, 5],
      [DEC, 3],
    ],
    11
  );
  await giveBack(o.shipments[1], 3, new Date(2026, 11, 31));
  const mine = await bill(o, 1);
  const b = await byWord(o, 6);
  await bill(o, 2);
  const { message } = (await raise(mine, 5)) as Any;
  t.match(message, /this draft can have 3 at 8%, not 5/);
  t.match(message, /this draft can then have 3 at 8%/, 'the note frees none');
  t.doesNotMatch(message, /save this draft again at 8%/);
  await post('SalesInvoice', b);
  await creditPart(b, 2);
  t.match(((await raise(mine, 5)) as Any).message, /can have 3 at 8%/);
  t.equal(await raise(mine, 3), '3240000.00', 'as it said');
  t.end();
});

test('cleanup', (t) => {
  const [approver, agent] = tokens;
  if (approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = approver;
  if (agent !== undefined) process.env.PACIOLI_AGENT_TOOL_TOKEN = agent;
  t.end();
});
closeTestFyo(fyo, __filename);
