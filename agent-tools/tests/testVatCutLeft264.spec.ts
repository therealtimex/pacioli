/**
 * Issue 264: goods delivered while Vietnam's 8 % VAT rate applied, invoiced
 * after it ended at 10 %: the note on the approval, in a batch and on the
 * draft's page. When it shows and when it is silent, what it is read from and
 * as of when, and its way out followed to the total. The clock is set to each
 * moment, since an item's change is dated by it. Synthetic company; every
 * name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval, documentHash } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { vatCutLeft } from '../vatCutLeft';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
// The item changes below are dated by the clock, around 1 January 2027.
const clock = (vn: string) => pinClock(`${vn}:00+07:00`);
clock('2026-12-20T09:00');
const TOKEN = 'test-approver-token-vat-cut-264-02';
const [DEC, LAST, NEXT, JAN, LATE] = [
  '2026-12-29',
  '2026-12-31',
  '2027-01-01',
  '2027-01-03',
  '2027-01-05',
];
const CUSTOMER = 'Khách Mẫu';
const [AT8, AT10] = ['VAT-8-OUT', 'VAT-10-OUT'];
let tokens: (string | undefined)[] = [];
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-cut-left-264-${++seq}`,
      agentId: 'tro-ly',
      reason: 'thử hàng giao tháng 12',
      ...input,
    })
  ).result as Any;
const ask = async (name: string, schemaName = 'SalesInvoice') =>
  (await write('request_approval', { schemaName, name })).approval;
const approve = (id: string, decision: 'approve' | 'reject' = 'approve') =>
  decideApproval(
    fyo,
    id,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(schemaName: string, name: string) {
  await approve((await ask(name, schemaName)).id);
  return write('submit_document', { schemaName, name });
}
const doc = (name: string) =>
  fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true });
/** The note as the draft's page reads it now. */
const left = async (name: string) => vatCutLeft(await doc(name));
/** The approval's note, read again. */
const noteOf = async (id: string) =>
  (await invokeAgentTool(fyo, 'get_approval', { id })).result as Any;
const setTax = (name: string, tax: string) =>
  write('update_item', { name, tax });

let made = 0;
/** A stocked item of its own, so one test's changes and sales are its own. */
async function item(tax: string | null, more: Record<string, unknown> = {}) {
  const name = `Hàng ${++made}`;
  await write('create_item', {
    name,
    for: 'Both',
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    rate: '1000000',
    tax,
    ...more,
  });
  const r = await write('create_draft_purchase_receipt', {
    party: 'NCC Mẫu',
    date: '2026-12-01',
    items: [{ item: name, quantity: 50, rate: '600000', location: 'Kho Mẫu' }],
  });
  await post('PurchaseReceipt', r.name);
  return name;
}
async function shipped(name: string, date: string, quantity = 1) {
  const s = await write('create_draft_shipment', {
    party: CUSTOMER,
    date,
    items: [{ item: name, quantity, rate: '1000000', location: 'Kho Mẫu' }],
  });
  await post('Shipment', s.name);
  return s.name as string;
}
const fromShipment = (shipment: string, more: Record<string, unknown> = {}) =>
  write('draft_invoice_from_shipment', { shipment, date: LATE, ...more });
const typed = (name: string, more: Record<string, unknown> = {}, tax = AT10) =>
  write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: LATE,
    items: [{ item: name, quantity: 1, rate: '1000000', tax }],
    ...more,
  });
/** An item at 8 %, shipped in December and moved to 10 % on 1 January. */
async function moved(day = DEC) {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const shipment = await shipped(name, day);
  clock('2027-01-01T08:00');
  await setTax(name, AT10);
  clock('2027-01-05T09:00');
  return { name, shipment };
}

test('setup: parties and a location', async (t) => {
  tokens = [
    process.env.PACIOLI_APPROVER_TOKEN,
    process.env.PACIOLI_AGENT_TOOL_TOKEN,
  ];
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  t.end();
});

test('shipped in December, the item moved to 10 %: said, and put right', async (t) => {
  const { shipment } = await moved();
  const d = await fromShipment(shipment);
  t.equal(d.grandTotal, '1100000.00', 'drafted at 10 %');
  const before = documentHash(await doc(d.name));
  const approval = await ask(d.name);
  const note = approval.vatCutLeft;
  t.deepEqual(
    [note.through, note.issued, note.lines.length, note.lines[0].day],
    [LAST, false, 1, DEC]
  );
  t.deepEqual(note.lines[0].sign, {
    of: 'item',
    moved: { on: NEXT, to: AT10 },
  });
  t.equal(
    note.lines[0].words.en,
    'Line 1, Hàng 1: the goods left on 29/12/2026, while the 8% rate applied (to 31/12/2026), but this line is at 10%. The item was changed from 8% to 10% on 01/01/2027.'
  );
  for (const lang of ['vi', 'pl'] as const)
    t.match(
      note.lines[0].words[lang],
      /29\/12\/2026.*31\/12\/2026.*01\/01\/2027/
    );
  t.equal(approval.contentHash, before, 'not in what is signed');
  t.notOk(approval.vatCut, 'and nothing about 8 % lines');

  // The way out, as the agent is told it.
  t.match(
    note.message,
    /from the same shipment, with the same input as before plus lineTaxes \[\{ line: 1, tax: "VAT-8-OUT" \}\]/
  );
  t.match(note.message, /Ask the approver to reject an open approval request/);
  await approve(approval.id, 'reject');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: d.name });
  const right = await fromShipment(shipment, {
    lineTaxes: [{ line: 1, tax: AT8 }],
  });
  const again = await ask(right.name);
  t.deepEqual(
    [right.grandTotal, 'vatCutLeft' in again, again.vatCut.ended],
    ['1080000.00', false, false],
    'at 8 %: gone'
  );
  t.end();
});

test('a warning, never a stop: it can be approved and posted', async (t) => {
  const { shipment } = await moved();
  const d = await fromShipment(shipment);
  const posted = await post('SalesInvoice', d.name);
  t.ok(posted, 'posted at 10 %');
  t.equal(await left(d.name), null, 'and nothing is said once posted');
  t.end();
});

test('both sides of midnight', async (t) => {
  t.ok(
    (await ask((await fromShipment((await moved(LAST)).shipment)).name))
      .vatCutLeft,
    'left on 31/12: said'
  );
  t.notOk(
    (await ask((await fromShipment((await moved(NEXT)).shipment)).name))
      .vatCutLeft,
    'left on 1/1: silent'
  );
  const { shipment } = await moved();
  const inTime = await fromShipment(shipment, { date: LAST });
  t.notOk((await ask(inTime.name)).vatCutLeft, 'invoiced on 31/12: silent');
  t.notOk('vatCutShipped' in inTime, 'nor is the agent told anything');
  const late = await fromShipment((await moved()).shipment, { date: NEXT });
  t.ok((await ask(late.name)).vatCutLeft, 'invoiced on 1/1: said');
  t.end();
});

test('the day an item was changed is the company’s, not UTC’s', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const shipment = await shipped(name, DEC);
  clock('2027-01-01T00:30');
  await setTax(name, AT10);
  clock('2027-01-05T09:00');
  const note = await left((await fromShipment(shipment)).name);
  t.deepEqual(note!.lines[0].sign, {
    of: 'item',
    moved: { on: NEXT, to: AT10 },
  });
  t.end();
});

test('goods always at 10 %: silent', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT10);
  const shipment = await shipped(name, DEC);
  await post('SalesInvoice', (await typed(name, { date: DEC })).name);
  clock('2027-01-05T09:00');
  const d = await fromShipment(shipment);
  t.notOk((await ask(d.name)).vatCutLeft, 'nothing shows 8 %');

  // Set to 8 % by mistake after they left, and put back: still 10 % then.
  const other = await shipped(name, LAST);
  await setTax(name, AT8);
  const e = await fromShipment(other, { lineTaxes: [{ line: 1, tax: AT10 }] });
  t.equal(await left(e.name), null, 'its tax now is no sign');
  await setTax(name, AT10);
  t.equal(await left(e.name), null, 'nor is the mistake put right');
  t.end();
});

test('an item moved off 8 % before the goods left', async (t) => {
  clock('2026-12-20T09:00');
  const name = await item(AT8);
  await setTax(name, AT10);
  clock('2027-01-05T09:00');
  const d = await fromShipment(await shipped(name, DEC));
  t.deepEqual(
    (await left(d.name))!.lines[0].sign,
    { of: 'item', moved: { on: '2026-12-20', to: AT10 } },
    'early, for January: said'
  );
  const { words } = (await left(d.name))!.lines[0];
  t.match(words.en, /to 10% on 20\/12\/2026, before these goods left\./);
  t.match(words.vi, /ngày 20\/12\/2026, trước khi hàng này được giao\./);
  t.match(words.pl, /dnia 20\/12\/2026, zanim wydano ten towar\./);
  await post('SalesInvoice', (await typed(name, { date: '2026-12-22' })).name);
  t.equal(await left(d.name), null, 'then sold at 10 % in December: silent');
  t.end();
});

test('the agent stated 10 % though the item is at 8 %: the approver is told', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const shipment = await shipped(name, DEC);
  clock('2027-01-05T09:00');
  const d = await fromShipment(shipment, {
    lineTaxes: [{ line: 1, tax: AT10 }],
  });
  t.notOk('vatCutShipped' in d, 'the agent’s own answer as before');
  const { vatCutLeft: note } = await ask(d.name);
  t.deepEqual(note.lines[0].sign, { of: 'item', moved: null });
  t.match(note.lines[0].words.en, /was 8% when this approval was requested/);
  t.match(
    (await left(d.name))!.lines[0].words.en,
    /The item’s tax is 8%\./,
    'on the draft’s page, as it is now'
  );
  t.end();
});

test('an item with no tax of its own: its group’s', async (t) => {
  clock('2026-12-28T09:00');
  const group = fyo.doc.getNewDoc('ItemGroup', { name: 'Nhóm 8', tax: AT8 });
  await group.sync();
  const name = await item(AT10);
  const d = (await fyo.doc.getDoc('Item', name)) as Any;
  await d.setAndSync({ tax: null, itemGroup: 'Nhóm 8' });
  const shipment = await shipped(name, DEC);
  clock('2027-01-02T09:00');
  await setTax(name, AT10);
  clock('2027-01-05T09:00');
  t.deepEqual(
    (await left((await fromShipment(shipment)).name))!.lines[0].sign,
    {
      of: 'item',
      moved: { on: '2027-01-02', to: AT10 },
    }
  );
  t.end();
});

test('the last sale in the cut: at 8 % a sign, cancelled none', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT10);
  const sold = await typed(name, { date: '2026-12-15' }, AT8);
  await post('SalesInvoice', sold.name);
  const shipment = await shipped(name, DEC);
  clock('2027-01-05T09:00');
  const d = await fromShipment(shipment);
  const approval = await ask(d.name);
  t.deepEqual(approval.vatCutLeft.lines[0].sign, {
    of: 'sale',
    invoice: sold.name,
    day: '2026-12-15',
  });
  clock('2027-01-06T09:00');
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: sold.name,
    action: 'cancel',
  });
  await approve(req.approval.id);
  await write('cancel_document', {
    schemaName: 'SalesInvoice',
    name: sold.name,
  });
  t.equal(await left(d.name), null, 'cancelled: no sign now');
  t.ok(
    (await noteOf(approval.id)).vatCutLeft,
    'but the approval reads it as at its request'
  );
  t.end();
});

test('an approval reads the signs as at its request', async (t) => {
  // Nothing at 8 % then; a December sale at 8 % is posted afterwards.
  clock('2026-12-28T09:00');
  const name = await item(AT10);
  const shipment = await shipped(name, DEC);
  const later = await typed(name, { date: '2026-12-16' }, AT8);
  clock('2027-01-05T09:00');
  const silent = await fromShipment(shipment);
  const quiet = await ask(silent.name);
  t.notOk(quiet.vatCutLeft);
  clock('2027-01-05T10:00');
  await post('SalesInvoice', later.name);
  t.ok(await left(silent.name), 'the draft’s page says it now');
  t.notOk((await noteOf(quiet.id)).vatCutLeft, 'the approval stays silent');

  // The item is changed after the request: said before and after, alike.
  clock('2026-12-28T09:00');
  const other = await item(AT8);
  const s = await shipped(other, DEC);
  clock('2027-01-05T09:00');
  const d = await fromShipment(s, { lineTaxes: [{ line: 1, tax: AT10 }] });
  const first = await ask(d.name);
  clock('2027-01-05T10:00');
  await setTax(other, AT10);
  t.deepEqual(
    (await noteOf(first.id)).vatCutLeft.lines,
    first.vatCutLeft.lines
  );
  t.end();
});

test('an order: its line’s tax, and goods shipped on both sides', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT10);
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: name, quantity: 10, rate: '1000000', tax: AT8 }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const { orderItem } = so.progress.lines[0];
  for (const [date, quantity] of [
    [DEC, 6],
    [JAN, 4],
  ] as const) {
    const s = await write('draft_shipment_from_order', {
      order: so.name,
      date,
      location: 'Kho Mẫu',
      lines: [{ orderItem, quantity }],
    });
    await post('Shipment', s.draft.name);
  }
  clock('2027-01-05T09:00');
  const bill = async (quantity: number, tax?: string) =>
    (
      await write('draft_invoice_from_order', {
        order: so.name,
        date: LATE,
        lines: [{ orderItem, quantity }],
        ...(tax ? { lineTaxes: [{ line: 1, tax }] } : {}),
      })
    ).draft.name as string;
  const ten = await bill(10, AT10);
  const { id, vatCutLeft: note } = await ask(ten);
  t.deepEqual(
    [note.lines[0].part, note.lines[0].day, note.lines[0].sign],
    [true, DEC, { of: 'order', order: so.name }]
  );
  t.match(note.lines[0].words.en, /part of these goods left on 29\/12\/2026/);
  t.equal(note.lines[0].quantity, 6, 'how many had left in time');
  const call = (quantity: number, tax: string) =>
    `draft_invoice_from_order { order: "${so.name}", lines: [{ orderItem: "${orderItem}", quantity: ${quantity} }], lineTaxes: [{ line: 1, tax: "${tax}" }] }`;
  const calls = [call(6, AT8), call(4, AT10)].map((c) =>
    note.message.indexOf(c)
  );
  t.ok(calls[0] > 0 && calls[1] > calls[0], 'the two calls, in order');

  // The way out, to posting.
  await approve(id, 'reject');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: ten });
  const six = await bill(6, AT8);
  const four = await bill(4, AT10);
  t.deepEqual([await left(six), await left(four)], [null, null], 'both silent');
  const totals = [];
  for (const n of [six, four]) {
    await post('SalesInvoice', n);
    totals.push((((await doc(n)) as Any).grandTotal as Any).float);
  }
  t.deepEqual(totals, [6480000, 4400000]);
  t.end();
});

test('two lines, one in part, after an earlier draft: the calls as given', async (t) => {
  clock('2026-12-28T09:00');
  const [a, b, c] = [await item(AT8), await item(AT8), await item(null)];
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [
      { item: a, quantity: 10, rate: '1000000', tax: AT8 },
      { item: b, quantity: 5, rate: '1000000', tax: AT8 },
      { item: c, quantity: 1, rate: '1000000', tax: null },
    ],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const [la, lb] = so.progress.lines.map((l: Any) => l.orderItem as string);
  for (const [date, lines] of [
    [
      DEC,
      [
        { orderItem: la, quantity: 6 },
        { orderItem: lb, quantity: 5 },
      ],
    ],
    [JAN, [{ orderItem: la, quantity: 4 }]],
  ] as const) {
    const s = await write('draft_shipment_from_order', {
      order: so.name,
      date,
      location: 'Kho Mẫu',
      lines,
    });
    await post('Shipment', s.draft.name);
  }
  clock('2027-01-05T09:00');
  const bill = async (input: Any) =>
    (
      await write('draft_invoice_from_order', {
        order: so.name,
        date: LATE,
        ...input,
      })
    ).draft.name as string;
  // 4 of the first line's 6 of December are already on a draft at 8 %.
  await bill({
    lines: [{ orderItem: la, quantity: 4 }],
    lineTaxes: [{ line: 1, tax: AT8 }],
  });
  const ten = await bill({
    lineTaxes: [AT10, AT10, null].map((tax, i) => ({ line: i + 1, tax })),
  });
  const note = (await left(ten))!;
  t.deepEqual(
    note.lines.map((l) => [l.part, l.quantity]),
    [
      [true, 2],
      [false, undefined],
    ],
    'what the earlier draft left of December’s'
  );
  // Its order gone from the draft (a shipment's, cancelled since): in words.
  const orderless = (await doc(ten)) as Any;
  orderless.order = null;
  const alone = (await vatCutLeft(orderless))!.message;
  t.match(alone, /at 8% \(line 1: 2, line 2: all of it\), then the rest/);
  t.doesNotMatch(alone, /draft_invoice_from_order/);
  // The message's own calls, run as they are written.
  const calls = [
    ...note.message.matchAll(/draft_invoice_from_order (\{.*?\] \})/g),
  ].map((m) => JSON.parse(m[1].replace(/(\w+): /g, '"$1": ')));
  t.equal(calls.length, 2);
  await write('discard_draft', { schemaName: 'SalesInvoice', name: ten });
  const made = [];
  for (const call of calls) {
    const name = await bill(call);
    const d = (await doc(name)) as Any;
    made.push([d.grandTotal.float, await left(name)]);
  }
  t.deepEqual(
    made,
    [
      [7560000, null],
      [5400000, null],
    ],
    '2 and 5 at 8 %, then 4 at 10 % and the line with no tax as it was'
  );
  t.end();
});

test('billed before all of it is shipped: part, not silence', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: name, quantity: 10, rate: '1000000', tax: AT8 }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const s = await write('draft_shipment_from_order', {
    order: so.name,
    date: DEC,
    location: 'Kho Mẫu',
    lines: [{ orderItem: so.progress.lines[0].orderItem, quantity: 0.5 }],
  });
  await post('Shipment', s.draft.name);
  clock('2027-01-05T09:00');
  const d = await write('draft_invoice_from_order', {
    order: so.name,
    date: LATE,
    lineTaxes: [{ line: 1, tax: AT10 }],
  });
  const l = (await left(d.draft.name))!.lines[0];
  t.deepEqual(
    [l.part, l.day, l.quantity],
    [true, DEC, 0.5],
    'half a unit left in December'
  );
  t.end();
});

test('part shipped, the whole by a stated day: the drafter’s word', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const so = await write('create_draft_sales_order', {
    party: CUSTOMER,
    date: '2026-12-20',
    items: [{ item: name, quantity: 10, rate: '1000000', tax: AT8 }],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  const s = await write('draft_shipment_from_order', {
    order: so.name,
    date: '2026-12-30',
    location: 'Kho Mẫu',
    lines: [{ orderItem: so.progress.lines[0].orderItem, quantity: 6 }],
  });
  await post('Shipment', s.draft.name);
  clock('2027-01-05T09:00');
  const d = await write('draft_invoice_from_order', {
    order: so.name,
    date: LATE,
    deliveredOn: LAST,
    lineTaxes: [{ line: 1, tax: AT10 }],
  });
  const note = (await left(d.draft.name))!;
  const [l] = note.lines;
  t.deepEqual([l.of, l.day, l.part], ['stated', LAST, false]);
  t.match(l.words.en, /No shipment in the books shows that day/);
  t.match(note.message, /same order.* and deliveredOn "2026-12-31"/);
  t.end();
});

test('a stated day of delivery, on a line at 10 %', async (t) => {
  const { name } = await moved();
  const d = await typed(name, { deliveredOn: DEC });
  t.equal(d.items[0].description ?? null, null, 'not written on the line');
  // A refused posting is a later call on the same draft.
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: d.name,
  }).then(
    () => t.fail('posted without an approval'),
    () => t.pass('posting refused')
  );
  const approval = await ask(d.name);
  const l = approval.vatCutLeft.lines[0];
  t.deepEqual([l.of, l.day, l.part], ['stated', DEC, false]);
  t.match(l.words.en, /whoever drafted this says .* delivered on 29\/12\/2026/);
  t.match(l.words.en, /monthly reconciliation, 10% may be right: ask your acc/);
  t.match(l.words.vi, /đối soát hằng tháng, mức 10% có thể đúng: hãy hỏi kế/);
  t.match(l.words.pl, /miesięcznym uzgodnieniu, 10% może być poprawne: zap/);
  t.match(
    approval.vatCutLeft.message,
    /items\[0\]\.tax "VAT-8-OUT" and deliveredOn "2026-12-29"/
  );

  // Sent again without it: dropped, though the draft's content is the same.
  clock('2027-01-05T10:00');
  const same = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: d.name,
    party: CUSTOMER,
    date: LATE,
    items: [{ item: name, quantity: 1, rate: '1000000', tax: AT10 }],
  });
  t.equal(await left(d.name), null, 'the draft’s page: no day now');
  if (!same.changed)
    t.ok(
      (await noteOf(approval.id)).vatCutLeft,
      'the approval still holds, and reads it as at its request'
    );

  // The way out.
  const right = await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: d.name,
    party: CUSTOMER,
    date: LATE,
    deliveredOn: DEC,
    items: [{ item: name, quantity: 1, rate: '1000000', tax: AT8 }],
  });
  t.deepEqual(
    [right.grandTotal, await left(d.name)],
    ['1080000.00', null],
    'at 8 %: gone'
  );
  const january = await typed(name, { deliveredOn: JAN });
  t.equal(await left(january.name), null, 'delivered in January: silent');
  t.equal(await left((await typed(name)).name), null, 'no day: silent');

  const said = await typed(name, {
    items: [
      {
        item: name,
        quantity: 1,
        rate: '1000000',
        tax: AT10,
        description: 'Bàn (Đã giao, hoàn thành ngày 29/12/2026)',
      },
    ],
  });
  t.equal((await left(said.name))!.lines[0].day, DEC, 'written on the line');
  t.end();
});

test('a quote at 8 %', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT10);
  const q = await write('create_draft_quote', {
    party: CUSTOMER,
    date: '2026-12-15',
    items: [{ item: name, quantity: 1, rate: '1000000', tax: AT8 }],
  });
  clock('2027-01-05T09:00');
  const out = await write('convert_quote_to_invoice', {
    quote: q.name,
    date: LATE,
    deliveredOn: DEC,
    lineTaxes: [{ line: 1, tax: AT10 }],
  });
  t.deepEqual((await left(out.invoice.name))!.lines[0].sign, {
    of: 'quote',
    quote: q.name,
  });
  t.end();
});

test('an invoice already issued to the customer', async (t) => {
  const { name } = await moved();
  const d = await typed(name, { deliveredOn: DEC });
  const issued = (await doc(d.name)) as Any;
  issued.invoiceNumber = '00000012';
  const note = (await vatCutLeft(issued))!;
  t.equal(note.issued, true);
  t.match(note.message, /must itself be corrected or replaced/);
  t.doesNotMatch(note.message, /update_draft_invoice|discard/);
  t.end();
});

test('in a batch, and on the draft’s own page', async (t) => {
  const d = await fromShipment((await moved()).shipment);
  const plain = await typed((await moved()).name);
  const { batch } = await write('request_batch_approval', {
    documents: [d.name, plain.name].map((name) => ({
      schemaName: 'SalesInvoice',
      name,
    })),
  });
  t.deepEqual(
    batch.vatCutsLeft.map((x: Any) => [x.name, x.lines[0].day]),
    [[d.name, DEC]],
    'the one it is about'
  );
  const headers = { authorization: `Bearer ${TOKEN}` };
  const get = (await handleApprovalsRequest(
    { method: 'GET', action: 'get', id: batch.id, query: {}, headers } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.equal(
    JSON.stringify(get.payload).includes('"vatCutsLeft"'),
    true,
    'the approver’s page has it'
  );
  const page = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'SalesInvoice', name: d.name },
      query: {},
      headers,
      body: null,
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.equal(
    page.payload?.document?.vatCutLeft?.lines?.[0]?.day,
    DEC,
    'and the draft’s page'
  );
  t.end();
});

test('a batch reads the signs as at its request too', async (t) => {
  clock('2026-12-28T09:00');
  const name = await item(AT8);
  const shipment = await shipped(name, DEC);
  clock('2027-01-05T09:00');
  const d = await fromShipment(shipment, {
    lineTaxes: [{ line: 1, tax: AT10 }],
  });
  const other = await typed(name);
  const { batch } = await write('request_batch_approval', {
    documents: [d.name, other.name].map((n) => ({
      schemaName: 'SalesInvoice',
      name: n,
    })),
  });
  const words = batch.vatCutsLeft[0].lines[0].words;
  t.match(words.en, /was 8% when this approval was requested/);
  clock('2027-01-05T10:00');
  await setTax(name, AT10);
  const again = (
    await invokeAgentTool(fyo, 'get_batch_approval', { id: batch.id })
  ).result as Any;
  t.deepEqual(
    (again.batch ?? again).vatCutsLeft[0].lines[0].words,
    words,
    'the item changed since: the same words'
  );
  t.end();
});

test('nothing on a bill, a credit note or when the read fails', async (t) => {
  const { name, shipment } = await moved();
  const bill = await write('create_draft_purchase_invoice', {
    party: 'NCC Mẫu',
    date: LATE,
    items: [{ item: name, quantity: 1, rate: '1000000', tax: 'VAT-10-IN' }],
  });
  t.equal(
    await vatCutLeft(await fyo.doc.getDoc('PurchaseInvoice', bill.name)),
    null
  );
  const d = await fromShipment(shipment);
  const db = fyo.db as Any;
  const own = db.getAllRaw;
  let failed = 0;
  db.getAllRaw = (schemaName: string, options: Any) => {
    if (options?.filters?.kind !== 'ItemChanged')
      return own.call(db, schemaName, options);
    failed++;
    return Promise.reject(new Error('unread'));
  };
  try {
    t.equal(await left(d.name), null, 'a failed read: none');
    const approval = await ask(d.name);
    t.ok(approval.id && !approval.vatCutLeft, 'and the approval still opens');
    t.notOk(
      approval.vatNotDeclared,
      'nor the note on fuel, which reads it too'
    );
    // The draft's, the request's, and the one for the mark of its notes; the
    // last two once more for the note on fuel (issue 462).
    t.equal(failed, 5, 'each time unread');
  } finally {
    db.getAllRaw = own;
  }
  t.ok(await left(d.name), 'read again: said');
  const exists = db.exists;
  db.exists = (schemaName: string, name?: string) =>
    schemaName === 'Tax' && name === AT8
      ? Promise.resolve(false)
      : exists.call(db, schemaName, name);
  try {
    t.equal(await left(d.name), null, 'no 8 % template to draft it with');
  } finally {
    db.exists = exists;
  }
  await post('SalesInvoice', d.name);
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: d.name,
    date: '2027-01-10',
    returnReason: 'trả lại hàng',
  });
  t.equal(await left(note.name), null, 'a credit note keeps its rate');
  t.end();
});

test('the State extends the rate', async (t) => {
  const before = await fromShipment((await moved()).shipment);
  const approval = await ask(before.name);
  clock('2027-01-05T10:00');
  const res = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${TOKEN}` },
      query: {},
      body: {
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'Nghị quyết mới',
        vatCutExtensions: {
          cuts: [{ through: '2027-06-30', basis: 'Nghị quyết mẫu 999/2027' }],
        },
      },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.equal(res.status, 200, 'recorded');
  t.equal(
    await left(before.name),
    null,
    'the invoice’s day is in the rate now'
  );
  t.ok(
    (await noteOf(approval.id)).vatCutLeft,
    'an approval asked for before it keeps its note'
  );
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
