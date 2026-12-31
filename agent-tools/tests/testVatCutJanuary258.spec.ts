/**
 * Issue 258: the 8 % VAT rate from 1 January 2027, where nothing is refused:
 * a sale on the company's own 8 % template, a sale dated in December whose
 * goods left in January, quotes, orders and items at 8 %, and an extension
 * that is recorded late or begins later. The case numbers are
 * finance-architect's. Synthetic company; every name, figure and legal text
 * is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { IF_ON_REVENUE, WHEN_PASSED } from '../invoicedBefore';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';
import { vatCutNote } from '../vatCut';
import { CONFIRM_METHOD } from '../vatCutMethod';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-vat-cut-january-258-01';
const C = 'Khách Mẫu';
const S = 'Nhà Cung Cấp Mẫu';
const OWN = 'Thuế riêng 8%';
const NOW = '2027-01-05';
const DECEMBER = '2026-12-28T10:00:00+07:00';
const JANUARY = '2027-01-05T10:00:00+07:00';
const LAW = 'Nghị quyết mẫu 999/2027/QH16';
pinClock(DECEMBER);
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const key = () => `vat-cut-january-${++seq}-abcdef`;
const read = async (tool: string, input: Any = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Any) =>
  read(tool, {
    idempotencyKey: key(),
    agentId: 'tro-ly',
    reason: 'thử thuế suất 8%',
    ...input,
  });
const headers = { authorization: `Bearer ${TOKEN}` };
const settings = (cuts?: Any[]) =>
  handleApprovalsRequest(
    {
      method: cuts ? 'POST' : 'GET',
      action: 'settings',
      headers,
      ...(cuts
        ? {
            body: {
              approverId: 'Chủ Mẫu',
              approverKind: 'human',
              reason: 'Văn bản mẫu',
              vatCutExtensions: { cuts },
            },
          }
        : {}),
    } as Any,
    { getFyo: () => fyo }
  ) as Promise<Any>;
const line = (more: Any = {}) => ({
  item: 'Bàn 8',
  quantity: 1,
  rate: '10000000',
  tax: 'VAT-8-OUT',
  ...more,
});
const sale = (date: string, more: Any = {}) =>
  write('create_draft_sales_invoice', {
    party: C,
    date,
    items: [line({ tax: OWN })],
    ...more,
  });
const ask = (schemaName: string, name: string) =>
  write('request_approval', { schemaName, name });
const human = {
  decision: 'approve',
  approverId: 'human-1',
  approverKind: 'human',
  reason: 'đã kiểm tra',
} as const;
async function post(schemaName: string, name: string) {
  const r = await ask(schemaName, name);
  await decideApproval(fyo, r.approval.id, human, TOKEN);
  return write('submit_document', { schemaName, name });
}
const refusal = async (work: Promise<unknown>) => {
  try {
    await work;
    return null;
  } catch (e) {
    return (e as Any).details?.reason ?? (e as Any).message;
  }
};
const item = (name: string, more: Any = {}) =>
  write('create_item', {
    name,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    rate: '10000000',
    tax: 'VAT-10-OUT',
    ...more,
  });
const template = (name: string, account: string, rate: number) =>
  fyo.doc.getNewDoc('Tax', { name, details: [{ account, rate }] }).sync();
/** An order of one rack, shipped on `date`. */
async function shipped(date: string, tax: string, quantity = 1) {
  const so = await write('create_draft_sales_order', {
    party: C,
    date: '2026-12-20',
    items: [line({ item: 'Kệ', quantity, tax })],
  });
  await write('confirm_order', { order: so.name, reason: 'đồng ý' });
  return { name: so.name, ship: (n = quantity, on = date) => ship(so, on, n) };
}
async function ship(so: Any, date: string, quantity: number) {
  const s = await write('draft_shipment_from_order', {
    order: so.name,
    date,
    location: 'Kho Mẫu',
    lines: [{ orderItem: so.progress.lines[0].orderItem, quantity }],
  });
  await post('Shipment', s.draft.name);
}
const noteOf = async (name: string) =>
  vatCutNote(await fyo.doc.getDoc('SalesInvoice', name));
const issueOf = (r: Any, code: string) =>
  r.issues.filter((i: Any) => i.code === code);

test('setup, and December says nothing new (case 13)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await write('create_party', { name: C, role: 'Customer' });
  await write('create_party', { name: S, role: 'Supplier' });
  await write('create_location', { name: 'Kho Mẫu' });
  await template(OWN, accountName('33311'), 8);
  await template('Riêng 10%', accountName('33311'), 10);
  await template('Phí phục vụ 8%', accountName('5113-05'), 8);
  const made = await item('Bàn 8', { tax: 'VAT-8-OUT' });
  t.notOk(made.vatCutEnded, 'an item made at 8% in December');
  for (const name of ['Ghế A', 'Ghế B', 'Ghế C']) await item(name);
  await item('Kệ', {
    itemType: 'Product',
    trackItem: true,
    incomeAccount: accountName('5111'),
    expenseAccount: undefined,
  });
  const r = await write('create_draft_purchase_receipt', {
    party: S,
    date: '2026-12-01',
    items: [{ item: 'Kệ', quantity: 100, rate: '600000', location: 'Kho Mẫu' }],
  });
  await post('PurchaseReceipt', r.name);
  const own = await sale('2026-12-28');
  t.notOk(own.vatCut, 'a sale on the own template');
  const quote = await write('create_draft_quote', {
    party: C,
    date: '2026-12-28',
    items: [line()],
  });
  t.notOk(quote.vatCutEnded, 'a quote');
  const { whatToDo } = await read('get_vat_cut_status');
  t.match(
    whatToDo,
    /^8% VAT applies to 2026-12-31 .*Review the items now\. Apply the new settings from the first day after 2026-12-31 \(update_item tax\), not before; .* Check the VAT method and eligibility separately for earlier sales\./
  );
  t.end();
});

test('the own 8% template in January: said everywhere, refused nowhere (cases 1, 3, 6)', async (t) => {
  pinClock(JANUARY);
  const d = await sale(NOW);
  const [l] = d.vatCut.lines;
  t.deepEqual(
    [d.vatCut.ended, l.tax, l.usual, l.day, l.of, d.grandTotal],
    [true, OWN, 'VAT-10-OUT', NOW, 'invoice', '10800000.00']
  );
  t.equal(
    l.words.en,
    `Line 1, Bàn 8: this sale charges 8% VAT with the company's own tax template ${OWN}, but that rate ended on 31/12/2026 (${d.vatCut.basis}) and the day that counts is 05/01/2027. ${CONFIRM_METHOD.en} 8% can still be right if the goods or service were delivered by 31/12/2026. If they were not, the usual rate is 10% (VAT-10-OUT) and the company owes the difference: don't approve it, and ask your agent to correct it.`
  );
  t.equal(d.vatCut.message, l.words.en, 'the agent reads the same');
  t.match(
    l.words.vi,
    /theo mẫu thuế riêng của công ty .* đừng duyệt, và hãy bảo trợ lý sửa lại\.$/
  );
  t.match(
    l.words.pl,
    /z własnego szablonu podatku firmy .* poproś agenta o poprawkę\.$/
  );

  const asked = await ask('SalesInvoice', d.name);
  t.deepEqual(asked.approval.vatCut?.lines, d.vatCut.lines, 'on the approval');
  await decideApproval(fyo, asked.approval.id, human, TOKEN);
  await write('submit_document', { schemaName: 'SalesInvoice', name: d.name });
  const said = (await noteOf(d.name))!.lines[0].words.en;
  t.match(
    said,
    /the invoice has to be corrected and the company owes the difference\. Ask your accountant\.$/
  );
  t.notOk(/approve/.test(said), 'posted: nothing left to approve');

  const b = await sale(NOW);
  const batch = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: b.name }],
  });
  t.deepEqual(
    batch.batch.vatCuts?.map((x: Any) => [x.name, x.ended]),
    [[b.name, true]],
    'on a batch'
  );
  await decideBatch(fyo, batch.batch.id, human, TOKEN);
  t.ok(
    (await write('submit_batch', { batchId: batch.batch.id })).complete,
    'and it posts'
  );

  await write('create_recurring_template', {
    name: 'Thuê bàn',
    documentType: 'SalesInvoice',
    body: { party: C, items: [line({ tax: OWN })] },
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2027-01-01',
  });
  const due = await write('draft_due_recurring', {
    asOf: NOW,
    templates: ['Thuê bàn'],
  });
  t.match(
    JSON.stringify(due),
    /this sale charges 8% VAT with the company's own tax template/,
    'on a recurring sale'
  );

  const mixed = await sale(NOW, {
    items: [
      line({ item: 'Ghế A', tax: 'Riêng 10%' }),
      line({ tax: OWN }),
      line({ item: 'Ghế B', tax: 'Phí phục vụ 8%' }),
      line({ item: 'Ghế C', tax: 'VAT-10-OUT' }),
    ],
  });
  t.deepEqual(
    mixed.vatCut.lines.map((x: Any) => x.line),
    [2],
    'only that line: not 10%, not a charge of 8% that isn’t VAT'
  );
  t.end();
});

test('the till: the item is named, and the sale’s own page says what to change', async (t) => {
  await item('Đèn', { tax: OWN });
  await fyo.doc.getNewDoc('Location', { name: 'Quầy' }).sync();
  await fyo.doc
    .getNewDoc('POSProfile', { name: 'Quầy 1', inventory: 'Quầy' })
    .sync();
  const till = (parts: string[], body: Any) =>
    handleTillRequest({ method: 'POST', parts, body, headers } as Any, {
      getFyo: () => fyo,
    }) as Promise<Any>;
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Mai',
    openingCount: [{ denomination: '500000', count: 1 }],
    till: 'Quầy 1',
  });
  const price = async (names: string[]) =>
    (
      await till([opened.payload.session.name, 'price'], {
        customer: C,
        soldAt: `${NOW}T10:00:00`,
        lines: names.map((name) => ({ item: name, quantity: 1 })),
      })
    ).payload.priced;
  t.deepEqual((await price(['Đèn', 'Kệ', 'Bàn 8'])).vatCut, {
    through: '2026-12-31',
    items: ['Đèn', 'Bàn 8'],
  });
  t.notOk((await price(['Kệ'])).vatCut);
  const d = await sale(NOW);
  const doc = await fyo.doc.getDoc('SalesInvoice', d.name);
  Object.assign(doc, { tillSession: 'x' });
  const words = (await vatCutNote(doc))!.lines[0].words;
  t.match(
    words.en,
    /the usual rate is 10% \(VAT-10-OUT\)\. Change the item's tax before the next sale\.$/
  );
  t.match(words.vi, /\. Hãy đổi thuế của mặt hàng trước lần bán tiếp theo\.$/);
  Object.assign(doc, { tillSession: undefined });
  t.end();
});

test('a shipment decides; a stated day doesn’t (cases 2, 2b)', async (t) => {
  const o = await shipped('2026-12-30', OWN);
  await o.ship();
  const kept = await write('draft_invoice_from_order', {
    order: o.name,
    date: NOW,
  });
  t.deepEqual(
    [kept.vatCut.ended, kept.vatCut.lines[0].of, kept.vatCut.lines[0].day],
    [false, 'shipment', '2026-12-30']
  );
  t.match(
    kept.vatCut.message,
    /8% is kept, because the goods left on 30\/12\/2026/
  );
  const stated = await sale(NOW, { deliveredOn: '2026-12-30' });
  t.deepEqual(
    [stated.vatCut.ended, stated.vatCut.lines[0].of],
    [true, 'invoice'],
    'the note stays'
  );
  t.ok(stated.deliveredOnNotKept, 'and the day isn’t kept, as before');
  t.end();
});

test('dated in December, but the goods left in January (cases 7, 8, 9)', async (t) => {
  for (const tax of ['VAT-8-OUT', OWN]) {
    const late = await shipped('2027-01-04', tax, 3);
    await late.ship(1, '2026-12-30');
    await late.ship(2);
    const d = await write('draft_invoice_from_order', {
      order: late.name,
      date: '2026-12-31',
    });
    const { name } = d.draft;
    const [l] = d.vatCut?.lines ?? [];
    t.deepEqual(
      [d.vatCut?.ended, l?.of, l?.day],
      [true, 'shipment', '2027-01-04'],
      `${tax}: the last shipment, in January`
    );
    t.equal(
      l?.words.en,
      `Line 1, Kệ: this sale is dated 31/12/2026 and charges 8%, but the goods left on 04/01/2027 (the posted shipment), after that rate ended on 31/12/2026 (${d.vatCut.basis}). 10% may apply to what passes to the buyer after that day, unless the 8% relief is extended. ${WHEN_PASSED.en}${IF_ON_REVENUE.en} Don't date an invoice earlier than the day it is issued.`
    );
    const asked = await ask('SalesInvoice', name);
    t.ok(asked.approval.vatCut, 'on the approval');
    await decideApproval(fyo, asked.approval.id, human, TOKEN);
    await write('submit_document', {
      schemaName: 'SalesInvoice',
      name,
    });
    t.equal(await noteOf(name), null, 'posted at 8%, and nothing more to say');
  }
  const intime = await shipped('2026-12-30', 'VAT-8-OUT');
  await intime.ship();
  t.notOk(
    (
      await write('draft_invoice_from_order', {
        order: intime.name,
        date: '2026-12-31',
      })
    ).vatCut,
    'shipped in December'
  );
  t.notOk(
    (await sale('2026-12-30', { items: [line()] })).vatCut,
    'no shipment'
  );
  t.end();
});

test('the VAT return says why (cases 1, 4, 5)', async (t) => {
  const december = await sale('2026-12-20');
  t.notOk(
    december.vatCut,
    'entered in January, dated 20 December: nothing to say'
  );
  await post('SalesInvoice', december.name);
  const q4 = await read('get_vat_return', { period: '2026-Q4' });
  const own = [
    ...issueOf(q4, 'SALES_ON_OWN_CUT_TEMPLATE'),
    ...issueOf(q4, 'SALES_ON_OWN_TEMPLATE'),
  ];
  t.notOk(
    own.some((i: Any) => i.documents.includes(december.name)),
    'December’s is counted at 8%'
  );

  const q1 = await read('get_vat_return', { period: '2027-Q1' });
  const [i, more] = issueOf(q1, 'SALES_ON_OWN_CUT_TEMPLATE');
  t.deepEqual(
    [i.documents.length, i.net, i.vat, i.through, more],
    [2, '20000000.00', '1600000.00', '2026-12-31', undefined]
  );
  t.match(
    i.message,
    /use the company's own 8% tax template and are dated after 31\/12\/2026, the last day of that rate, so this return leaves them out: 20000000\.00 before tax and 1600000\.00 VAT\. .* If not, the invoice has to be corrected and the company owes the difference\./
  );
  t.notOk(/right in the books/.test(i.message));
  t.deepEqual(issueOf(q1, 'SALES_ON_OWN_TEMPLATE'), []);

  // A credit note of January for December's sale keeps its rate and line.
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: december.name,
    date: NOW,
    returnReason: 'trả lại',
  });
  t.notOk(note.vatCut, 'no note on a credit note');
  await post('SalesInvoice', note.name);
  const after = await read('get_vat_return', { period: '2027-Q1' });
  t.deepEqual(
    issueOf(after, 'SALES_ON_OWN_CUT_TEMPLATE')[0].documents,
    i.documents,
    'and the return counts it at 8%'
  );
  // One of a sale of January, in the next quarter.
  pinClock('2027-04-10T10:00:00+07:00');
  const [first] = i.documents;
  const back = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: first,
    date: '2027-04-05',
    returnReason: 'trả lại',
  });
  await post('SalesInvoice', back.name);
  const [n] = issueOf(
    await read('get_vat_return', { period: '2027-Q2' }),
    'SALES_ON_OWN_CUT_TEMPLATE'
  );
  t.deepEqual(
    [n.notes, n.net, n.vat, n.documents],
    [true, '10000000.00', '800000.00', [back.name]]
  );
  t.match(
    n.message,
    /are credit notes that use .* For a sale made while 8% applied, 8% is right\./
  );
  pinClock(JANUARY);
  t.end();
});

test('quotes, orders and items at 8% (case 10)', async (t) => {
  const items = [
    line(),
    line({ item: 'Ghế A', tax: 'VAT-10-OUT' }),
    line({ item: 'Ghế B' }),
  ];
  const quote = await write('create_draft_quote', {
    party: C,
    date: NOW,
    items,
  });
  t.deepEqual(quote.vatCutEnded.lines, [1, 3]);
  t.match(
    quote.vatCutEnded.message,
    /^Lines 1, 3 are at 8% VAT, which ended on 31\/12\/2026 .* the invoice will be refused at 8%, .* before the customer sees it\.$/
  );
  const so = await write('create_draft_sales_order', {
    party: C,
    date: NOW,
    items,
  });
  t.equal(so.vatCutEnded.message, quote.vatCutEnded.message, 'a sales order');
  const po = await write('create_draft_purchase_order', {
    party: S,
    date: NOW,
    items: [line({ tax: 'VAT-8-IN' })],
  });
  t.match(
    po.vatCutEnded.message,
    /^Line 1 is at 8% VAT, .* The supplier's invoice will probably charge 10%, so the total can be higher\. Ask the Human\.$/
  );
  const ten = [line({ tax: 'VAT-10-OUT' })];
  t.notOk(
    (await write('create_draft_quote', { party: C, date: NOW, items: ten }))
      .vatCutEnded
  );
  t.notOk(
    (
      await write('update_draft_quote', {
        name: quote.name,
        party: C,
        date: NOW,
        items: ten,
      })
    ).vatCutEnded,
    'corrected: gone'
  );
  t.notOk(
    (
      await write('create_draft_sales_order', {
        party: C,
        date: NOW,
        items: ten,
      })
    ).vatCutEnded
  );

  const made = await item('Ghế 8', { tax: 'VAT-8-OUT' });
  t.match(
    made.vatCutEnded.message,
    /^8% VAT ended on 31\/12\/2026 .* New sales of this item at 8% are refused unless they were delivered by then\. Nobody has said yet how .+ The usual rate is 10% \(VAT-10-OUT\); ask the Human which rate this item takes\.$/
  );
  t.match(
    (await write('update_item', { name: 'Ghế 8', tax: OWN })).vatCutEnded
      .message,
    /at 8% only get a warning unless/
  );
  t.notOk(
    (await write('update_item', { name: 'Ghế 8', rate: '5' })).vatCutEnded,
    'another change of it'
  );
  t.notOk(
    (await write('update_item', { name: 'Ghế 8', tax: 'VAT-10-OUT' }))
      .vatCutEnded
  );
  t.end();
});

test('an extension recorded late, or that begins later (cases 11, 12)', async (t) => {
  const waiting = await sale(NOW);
  const status = async () =>
    (await read('get_vat_cut_status')).whatToDo as string;
  t.match(
    await status(),
    /^8% VAT ended on 2026-12-31 .* Items still on 8% can be changed now \(update_item tax\)\./
  );
  pinClock('2027-01-20T10:00:00+07:00');
  await settings([{ from: '2027-02-01', through: '2027-06-30', basis: LAW }]);
  t.match(
    await status(),
    new RegExp(
      `^8% VAT ended on 2026-12-31 and applies again from 2027-02-01 to 2027-06-30 \\(${LAW}\\), as the owner recorded\\. Sales dated between those days are at the usual rate\\. Don't move items back to 8% before 2027-02-01\\.`
    )
  );
  const card = (await settings()).payload.settings.vatCut;
  t.deepEqual(
    [card.today, card.recorded[0].from, card.inForce],
    ['2027-01-20', '2027-02-01', false],
    'what the card needs'
  );
  t.equal(
    await refusal(sale('2027-01-25', { items: [line()] })),
    'VAT_CUT_ENDED'
  );
  t.notOk((await sale('2027-02-01', { items: [line()] })).vatCut);

  await settings([{ from: '2027-01-01', through: '2027-06-30', basis: LAW }]);
  const since =
    /The owner recorded 8% VAT from 2027-01-01 to 2027-06-30 .* Pacioli hasn't read that text\. .* Ask the accountant what the new text says before you change any\.$/;
  t.match(await status(), since);
  t.equal(await noteOf(waiting.name), null, 'the own template: no note now');
  const q1 = await read('get_vat_return', { period: '2027-Q1' });
  t.deepEqual(
    issueOf(q1, 'SALES_ON_OWN_CUT_TEMPLATE'),
    [],
    'and its sales are on the return at 8%'
  );
  t.end();
});

test('an extension recorded in December, before its first day', async (t) => {
  pinClock(DECEMBER);
  await settings([{ from: '2027-01-01', through: '2027-06-30', basis: LAW }]);
  const status = () => read('get_vat_cut_status');
  let s = await status();
  t.deepEqual([s.inForce, s.through, s.basis], [true, '2027-06-30', LAW]);
  t.ok(
    s.whatToDo.startsWith(
      `8% VAT applies to 2027-06-30 (${LAW}). From 2027-01-01 it goes by what the owner recorded: Pacioli hasn't read that text. Sales dated after it are refused at 8%`
    ),
    s.whatToDo
  );
  t.match(
    s.whatToDo,
    /from the first day after 2027-06-30 \(update_item tax\)/
  );
  t.notOk(/2026-12-31/.test(s.whatToDo), 'the old last day is nowhere');
  t.notOk(
    (await sale(NOW, { items: [line()] })).vatCut,
    'and a sale of 5 January is made at 8%'
  );
  const card = (await settings()).payload.settings.vatCut;
  t.deepEqual([card.through, card.basis], ['2027-06-30', LAW], 'Settings');
  const { vatCut } = await read('get_company_context');
  t.match(vatCut.message, /^Vietnam's 8% VAT rate ends on 2027-06-30, /);

  // One after the other counts together; after a gap it is named by itself.
  await settings([
    { from: '2027-01-01', through: '2027-03-31', basis: LAW },
    { from: '2027-04-01', through: '2027-06-30', basis: 'Mẫu 2' },
    { from: '2027-08-01', through: '2027-12-31', basis: 'Mẫu 3' },
  ]);
  s = await status();
  t.deepEqual([s.through, s.basis], ['2027-06-30', 'Mẫu 2']);
  t.match(
    s.whatToDo,
    /^8% VAT applies to 2027-06-30 \(Mẫu 2\), and again from 2027-08-01 to 2027-12-31 \(Mẫu 3\), as the owner recorded\. .* Sales dated after 2027-06-30 and before 2027-08-01 are refused at 8% unless delivered by 2027-06-30;/
  );
  pinClock('2027-07-10T10:00:00+07:00');
  s = await status();
  t.deepEqual([s.inForce, s.through], [false, '2027-06-30'], 'in the gap');
  t.match(s.whatToDo, /ended on 2027-06-30 and applies again from 2027-08-01/);
  t.end();
});

closeTestFyo(fyo, __filename);
