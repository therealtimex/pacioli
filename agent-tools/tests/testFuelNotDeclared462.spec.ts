/**
 * Issue 462: no VAT is declared on fuel in Vietnam up to 31/12/2026, and
 * Pacioli can't know which goods are fuel. get_vat_cut_status and the owner's
 * card name what is on "no VAT declared" and ask; nothing is changed by it.
 * The advice is followed here with the agent's tools, and a company that pays
 * VAT as a share of its revenue is never told to add 10 %. Synthetic company;
 * every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { fuelBrief, vatCutBrief, vatCutStatus } from '../vatCutStatus';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-fuel-462-0001';
const CUSTOMER = 'Khách Mẫu';
const OUT = 'VAT-KKKNT-OUT';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const key = () => `fuel-462-${++seq}-abcdefgh`;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: key(),
    agentId: 'tro-ly',
    reason: 'thử xăng dầu',
    ...input,
  });
const auth = { authorization: `Bearer ${TOKEN}` };
const settings = (body?: Record<string, unknown>) =>
  handleApprovalsRequest(
    {
      method: body ? 'POST' : 'GET',
      action: 'settings',
      ...(body
        ? {
            body: {
              approverId: 'Chủ',
              approverKind: 'human',
              reason: 'thử',
              ...body,
            },
          }
        : {}),
      headers: auth,
    } as Any,
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const DEC = '2026-12-30';
const JAN = '2027-01-05';
const notDeclared = async (asOf = DEC) =>
  (await vatCutStatus(fyo, asOf))!.notDeclared;
/** The document moved to a day the tools wouldn't take in this test's year. */
const dated = async (schemaName: string, name: string, day: string) => {
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  const [y, m, d] = day.split('-').map(Number);
  await doc.set('date', new Date(y, m - 1, d));
  await doc.sync();
};

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await fyo.doc
    .getNewDoc('Party', {
      name: CUSTOMER,
      role: 'Both',
      defaultAccount: accountName('131'),
    })
    .sync();
  t.equal(await notDeclared(), null, 'nothing on it: nothing to ask');
  t.deepEqual(await vatCutBrief(fyo), {}, 'nor in the company context');
  await fyo.doc.getNewDoc('ItemGroup', { name: 'Xăng dầu', tax: OUT }).sync();
  for (const [name, more] of [
    ['Xăng A95', { tax: OUT }],
    ['Dầu diesel', { itemGroup: 'Xăng dầu' }],
    ['Dầu chạy máy', { tax: 'VAT-KKKNT-IN' }],
    ['Bồi thường mẫu', { tax: OUT }],
    ['Nhớt 10', { tax: 'VAT-10-OUT', itemGroup: 'Xăng dầu' }],
  ] as const)
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate: fyo.pesa(20000),
        for: 'Both',
        itemType: 'Service',
        trackItem: false,
        incomeAccount: accountName('5111'),
        expenseAccount: accountName('64227'),
        ...more,
      })
      .sync();
  t.end();
});

const items = [
  { item: 'Nhớt 10', quantity: 1, rate: '100000', tax: 'VAT-10-OUT' },
  { item: 'Xăng A95', quantity: 10, rate: '20000', tax: OUT },
];
const invoice = async (day: string, lines: unknown[] = items) => {
  const d = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-12-22',
    items: lines,
  });
  if (day !== '2026-12-22') await dated('SalesInvoice', d.name, day);
  return d.name as string;
};
let order = '';
let january = '';

test('what is named, with its lines, apart from the lists at 8%', async (t) => {
  const recurring = (name: string) =>
    write('create_recurring_template', {
      name,
      documentType: 'SalesInvoice',
      body: { party: CUSTOMER, items },
      frequency: 'monthly',
      dayOfMonth: 1,
      startDate: '2026-12-01',
    });
  await recurring('Xăng hằng tháng');
  await recurring('Đã tắt');
  await write('set_recurring_template_disabled', {
    name: 'Đã tắt',
    disabled: true,
  });
  order = (
    await write('create_draft_sales_order', {
      party: CUSTOMER,
      date: '2026-12-20',
      items,
    })
  ).name;
  const quote = async () =>
    (
      await write('create_draft_quote', {
        party: CUSTOMER,
        date: '2026-12-20',
        items,
      })
    ).name as string;
  const open = await quote();
  const used = await quote();
  await write('convert_quote_to_invoice', { quote: used, date: '2026-12-21' });
  await invoice('2026-12-31');
  january = await invoice('2027-01-01');

  const n = (await notDeclared())!;
  t.deepEqual(
    [n.through, n.basis, n.ended, n.onRevenue],
    ['2026-12-31', '19/2026/QH16, 43/2026/NQ-CP', false, false]
  );
  t.deepEqual(n.items, [
    { name: 'Bồi thường mẫu', tax: OUT, fromGroup: null },
    { name: 'Dầu chạy máy', tax: 'VAT-KKKNT-IN', fromGroup: null },
    { name: 'Dầu diesel', tax: OUT, fromGroup: 'Xăng dầu' },
    { name: 'Xăng A95', tax: OUT, fromGroup: null },
  ]);
  t.deepEqual(n.itemGroups, [{ name: 'Xăng dầu', tax: OUT }]);
  t.deepEqual(
    n.recurring.map((r) => [r.name, r.lines]),
    [['Xăng hằng tháng', [2]]],
    'a disabled one is left out'
  );
  t.deepEqual(
    n.orders.map((o) => [o.name, o.lines]),
    [[order, [2]]]
  );
  t.deepEqual(
    n.quotes.map((q) => [q.name, q.lines]),
    [[open, [2]]],
    'one invoiced already is left out'
  );
  t.deepEqual(
    n.drafts.map((d) => [d.name, d.date, d.lines]),
    [[january, '2027-01-01', [2]]],
    'December 31 is right as it is, January 1 is asked about'
  );
  t.deepEqual(n.counts, {
    items: 4,
    itemGroups: 1,
    recurring: 1,
    orders: 1,
    quotes: 1,
    drafts: 1,
  });
  const s = (await vatCutStatus(fyo, DEC))!;
  t.ok(
    Object.values(s.counts).every((c) => c === 0),
    'nothing of it counts as 8%'
  );
  t.deepEqual(
    [(await notDeclared('2026-12-31'))!.ended, (await notDeclared(JAN))!.ended],
    [false, true],
    'both sides of midnight'
  );
  t.end();
});

test('an extension of the 8% rate says nothing about fuel', async (t) => {
  const r = await settings({
    vatCutExtensions: {
      cuts: [{ through: '2027-06-30', basis: 'Nghị quyết mẫu 999' }],
    },
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const s = (await vatCutStatus(fyo, JAN))!;
  t.deepEqual([s.inForce, s.through], [true, '2027-06-30']);
  t.ok(s.notDeclared!.lowerRate, 'only that it may cover fuel, or not');
  t.deepEqual(
    [s.notDeclared!.ended, s.notDeclared!.through],
    [true, '2026-12-31']
  );
  t.equal(
    (await settings({ vatCutExtensions: { cuts: [] } })).status,
    200,
    'taken back'
  );
  t.end();
});

test('what the agent and the owner read', async (t) => {
  const s = await read('get_vat_cut_status', { limit: 1 });
  t.equal(s.notDeclared.items.length, 1, 'cut to the limit');
  t.equal(s.notDeclared.counts.items, 4, 'counts are complete');
  const words = s.notDeclared.whatToDo as string;
  for (const part of [
    'ask the Human which of these are fuel',
    'leave the rest as it is',
    'VAT-10-OUT',
    'the price before VAT',
    'on the lines you draft',
    'give lineTaxes',
    'A credit note keeps the tax of its invoice',
  ])
    t.ok(words.includes(part), part);
  const card = (await settings()).payload.settings.vatCut.notDeclared;
  t.equal(card.items.length, 4, "the owner's card has them all");
  t.notOk(words.includes('extension of the 8% rate'));
  const told = async (day: string) =>
    'vatNotDeclared' in (await fuelBrief(fyo, (await vatCutStatus(fyo, day))!));
  t.deepEqual(
    [await told(DEC), await told('2027-01-31'), await told('2027-02-01')],
    [true, true, false],
    'told without asking up to the end of January'
  );
  await invoice(JAN);
  t.notOk(await told('2027-02-01'), 'a draft is not a sale');
  t.notOk(
    'vatCut' in (await vatCutBrief(fyo)),
    'and it is not told as something at 8%'
  );
  t.end();
});

test('the advice, followed with the tools', async (t) => {
  const before = await invoice(JAN);
  await write('update_item', { name: 'Xăng A95', tax: 'VAT-10-OUT' });
  await write('update_item', { name: 'Dầu diesel', tax: 'VAT-10-OUT' });
  const n = (await notDeclared(JAN))!;
  t.deepEqual(
    n.items.map((i) => i.name),
    ['Bồi thường mẫu', 'Dầu chạy máy'],
    'what is changed goes from the list, the rest stays'
  );
  t.ok(
    n.drafts.some((d) => d.name === before),
    'a draft made before keeps its old tax, and is named still'
  );
  const made = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-12-22',
    items: [
      { item: 'Xăng A95', quantity: 10, rate: '20000', tax: 'VAT-10-OUT' },
    ],
  });
  t.equal(made.taxes[0].amount, '20000.00', 'a new sale has its VAT');
  const late = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date: '2026-12-22',
    items: [{ item: 'Xăng A95', quantity: 10, rate: '20000', tax: OUT }],
  });
  t.equal(late.items[0].tax, OUT, "December's, entered later, by name");
  await write('confirm_order', { order });
  const from = await write('draft_invoice_from_order', {
    order,
    date: '2026-12-22',
    lineTaxes: [{ line: 2, tax: 'VAT-10-OUT' }],
  });
  const lines = (await fyo.db.getAllRaw('SalesInvoiceItem', {
    fields: ['tax'],
    filters: { parent: from.draft.name },
  })) as Any[];
  t.deepEqual(
    lines.map((l) => l.tax),
    ['VAT-10-OUT', 'VAT-10-OUT'],
    "an order's old tax gives way to lineTaxes"
  );
  const open = async () => (await notDeclared(JAN))!.orders.map((o) => o.name);
  t.deepEqual(await open(), [order], 'a confirmed order is named');
  await write('close_order', { order });
  t.deepEqual(await open(), [], 'a closed one is not');
  t.end();
});

test('a posted sale since with no VAT declared is told of longer', async (t) => {
  const told = async (day: string) =>
    'vatNotDeclared' in (await fuelBrief(fyo, (await vatCutStatus(fyo, day))!));
  const name = await invoice('2026-12-22');
  const { approval } = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
  await write('submit_document', { schemaName: 'SalesInvoice', name });
  t.notOk(await told('2027-02-01'), "December's is right without VAT");
  // Only the stored day: this test's company has no fiscal year for 2027.
  await fyo.db.update('SalesInvoice', { name, date: '2027-01-05' } as Any);
  t.deepEqual(
    [await told('2027-02-01'), await told('2027-05-31')],
    [true, true]
  );
  t.notOk(await told('2027-06-01'), 'until the return is due');
  const stored = (values: Any) =>
    fyo.db.update('SalesInvoice', { name, ...values } as Any);
  await stored({ cancelled: true });
  t.notOk(await told('2027-02-01'), 'a cancelled sale is none');
  await stored({ cancelled: false, date: '2026-12-22' });

  const note = (
    await write('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: name,
      date: '2026-12-23',
      returnReason: 'trả lại',
    })
  ).name as string;
  await fyo.db.update('SalesInvoice', { name: note, date: JAN } as Any);
  t.notOk(
    (await notDeclared(JAN))!.drafts.some((d) => d.name === note),
    'a draft credit note keeps the tax of its invoice'
  );
  await fyo.db.update('SalesInvoice', { name: note, submitted: true } as Any);
  t.notOk(await told('2027-02-01'), 'and a posted one is no sale');
  await fyo.db.update('SalesInvoice', { name: note, submitted: false } as Any);
  t.end();
});

test('a company that pays VAT as a share of its revenue', async (t) => {
  // Nobody has said it: a share of the revenue is possible.
  const open = (await read('get_vat_cut_status')).notDeclared;
  t.deepEqual([open.onRevenue, open.vatUnknown], [false, 'vatMethod']);
  t.ok(open.whatToDo.includes('Ask the Human before you change any tax'));
  const said = await settings({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  t.equal(said.status, 200, JSON.stringify(said.payload).slice(0, 300));
  const known = (await read('get_vat_cut_status')).notDeclared;
  t.deepEqual([known.onRevenue, known.vatUnknown], [false, null]);
  t.notOk(known.whatToDo.includes('Nobody has said'));
  const r = await settings({
    vatMethod: { method: 'direct', effectiveFrom: '2027-01-01' },
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  t.equal(
    (await notDeclared())!.onRevenue,
    true,
    'by the day after the relief'
  );
  const words = (await read('get_vat_cut_status')).notDeclared
    .whatToDo as string;
  t.ok(words.includes("don't set what it sells to 10%"));
  t.notOk(words.includes('VAT-10-OUT'), 'and never told how to');
  t.equal((await notDeclared())!.vatUnknown, null);
  t.end();
});

test('a micro-enterprise, from its first day, that has not said its tax group', async (t) => {
  const r = await settings({ organizationType: 'micro' });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const { effectiveFrom } = r.payload.organizationTypeRequest;
  const n = (await notDeclared(effectiveFrom))!;
  t.deepEqual(
    [n.onRevenue, n.vatUnknown],
    [false, 'microTaxGroup'],
    'its tax group is asked for, whatever its VAT method was'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
