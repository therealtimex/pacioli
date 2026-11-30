/**
 * #41 recurring documents (lead's OK team-a7b536fa), synthetic US company:
 * - save: a body checked by the draft tool's own rules (rolled back); a
 *   foreign-currency template refused with lead's wording; coupons, a
 *   journal line settling an invoice, a call field, a weekly day of month,
 *   a name taken: refused; fromDocument copies a posted invoice;
 * - draft_due_recurring: each scheduled date on or before asOf with no run,
 *   dated on its date (31 Jan, 28 Feb, 31 Mar); again: nothing; two calls at
 *   once: each period once; the drafts batch-approved by a Human and posted;
 * - a discarded period stays done; redraft_recurring_period redoes it
 *   (audited), refused while its document exists or before it was drafted;
 * - a disabled account skips that period (ACCOUNT_DISABLED) while another
 *   template drafts; a closed period is skipped (PERIOD_LOCKED);
 * - the cap: at most 12 per template per call, `more` with the next date;
 * - count reached: ended; disabled: nothing, resumed: the missed periods;
 * - update_recurring_template: a new body for the periods not drafted;
 * - the view /api/view/recurring.
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-recurring-41-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `recurring-${tool}-${++seq}`,
    agentId: 'recurring-agent',
    reason: 'recurring test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const salesBody = (rate = '100.00') => ({
  party: 'Rec Customer',
  items: [{ item: 'Retainer', quantity: 1, rate, tax: null }],
});
const n: Record<string, string> = {};
const dateOf = async (schemaName: string, name: string) => {
  const d = (await fyo.getValue(schemaName, name, 'date')) as Date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
};
async function postAll(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    TOKEN
  );
  return write('submit_batch', { batchId: req.batch.id });
}

test('setup: a US company; a customer, a EUR customer, a supplier; a service item; an expense account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Recurring Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await write('create_party', { name: 'Rec Customer', role: 'Customer' });
  await write('create_party', { name: 'Rec Supplier', role: 'Supplier' });
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Rec Euro Customer',
      role: 'Customer',
      currency: 'EUR',
    })
    .sync();
  await write('create_item', {
    name: 'Retainer',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  n.expense = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  n.group = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Expense', isGroup: true },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name;
  t.ok(n.expense && n.group, `expense ${n.expense}, group ${n.group}`);
});

test("save: refused (foreign currency with lead's wording, coupons, a settling line, a call field, a weekly day, a group, a taken name)", async (t) => {
  const base = { frequency: 'monthly', startDate: '2026-01-31' };
  const foreign = await fails('create_recurring_template', {
    ...base,
    name: 'Euro retainer',
    documentType: 'SalesInvoice',
    body: {
      party: 'Rec Euro Customer',
      items: [{ item: 'Retainer', quantity: 1, rate: '100.00', tax: null }],
    },
  });
  t.ok(
    foreign.message.includes(
      "recurring documents in a foreign currency aren't supported yet; each needs the day's exchange rate"
    ),
    `a EUR customer: refused (${foreign.code}: ${foreign.message})`
  );
  const rate = await fails('create_recurring_template', {
    ...base,
    name: 'Rate given',
    documentType: 'SalesInvoice',
    body: { ...salesBody(), exchangeRate: '1.1' },
  });
  t.equal(
    rate.details?.field ?? rate.details?.issues?.[0]?.field,
    'body.exchangeRate',
    'an exchangeRate in the body: refused'
  );
  const coupons = await fails('create_recurring_template', {
    ...base,
    name: 'Coupon',
    documentType: 'SalesInvoice',
    body: { ...salesBody(), coupons: ['X'] },
  });
  t.ok(/coupon is used once/.test(coupons.message), 'coupons: refused');
  const settling = await fails('create_recurring_template', {
    ...base,
    name: 'Settling',
    documentType: 'JournalEntry',
    body: {
      lines: [
        { account: 'Cash', debit: '10.00' },
        {
          account: 'Debtors',
          credit: '10.00',
          party: 'Rec Customer',
          against: { schemaName: 'SalesInvoice', name: 'SINV-1' },
        },
      ],
    },
  });
  t.ok(
    /settling a named invoice/.test(settling.message),
    'a line settling an invoice: refused'
  );
  const callField = await fails('create_recurring_template', {
    ...base,
    name: 'Call field',
    documentType: 'SalesInvoice',
    body: { ...salesBody(), idempotencyKey: 'abcdefghij' },
  });
  t.ok(
    /not part of a body/.test(callField.message),
    'a call field in the body: refused'
  );
  const weekly = await fails('create_recurring_template', {
    name: 'Weekly day',
    documentType: 'SalesInvoice',
    body: salesBody(),
    frequency: 'weekly',
    dayOfMonth: 3,
    startDate: '2026-01-05',
  });
  t.equal(
    weekly.code,
    'VALIDATION_ERROR',
    'a weekly schedule with a day of month: refused'
  );
  const group = await fails('create_recurring_template', {
    ...base,
    name: 'Group line',
    documentType: 'JournalEntry',
    body: {
      lines: [
        { account: n.group, debit: '10.00' },
        { account: 'Cash', credit: '10.00' },
      ],
    },
  });
  t.ok(
    group,
    `a group account: refused by the draft tool (${
      group.code
    }: ${group.message.slice(0, 100)})`
  );
  t.equal(
    (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })).length +
      (await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })).length,
    0,
    'the save checks kept no draft'
  );
  await write('create_recurring_template', {
    ...base,
    name: 'Retainer',
    documentType: 'SalesInvoice',
    body: salesBody(),
  });
  const taken = await fails('create_recurring_template', {
    ...base,
    name: 'Retainer',
    documentType: 'SalesInvoice',
    body: salesBody(),
  });
  t.equal(taken.code, 'CONFLICT', 'a name taken: CONFLICT');
});

test('fromDocument copies a posted invoice', async (t) => {
  const inv = await write('create_draft_purchase_invoice', {
    party: 'Rec Supplier',
    date: '2026-01-05',
    items: [{ item: 'Retainer', quantity: 2, rate: '40.00', tax: null }],
  });
  await postAll([{ schemaName: 'PurchaseInvoice', name: inv.name }]);
  const tpl = await write('create_recurring_template', {
    name: 'Supplies',
    documentType: 'PurchaseInvoice',
    fromDocument: { name: inv.name },
    frequency: 'monthly',
    dayOfMonth: 5,
    startDate: '2026-02-01',
    count: 2,
  });
  const got = await read('get_recurring_template', { name: 'Supplies' });
  t.deepEqual(
    [got.template.body.party, got.template.body.items, tpl.template.nextDue],
    [
      'Rec Supplier',
      [{ item: 'Retainer', quantity: 2, rate: '40.00', tax: null }],
      '2026-02-05',
    ],
    'the body copied (party, items with rate); next due 5 Feb'
  );
});

test('draft_due_recurring: each period on its date; again nothing; two at once: each once; approved and posted', async (t) => {
  const first = await write('draft_due_recurring', {
    asOf: '2026-04-15',
    templates: ['Retainer'],
  });
  t.deepEqual(
    first.drafted.map((d: Any) => d.period),
    ['2026-01-31', '2026-02-28', '2026-03-31'],
    '31 Jan, 28 Feb, 31 Mar'
  );
  t.deepEqual(
    await Promise.all(
      first.drafted.map((d: Any) => dateOf(d.schemaName, d.name))
    ),
    ['2026-01-31', '2026-02-28', '2026-03-31'],
    'each draft dated on its period'
  );
  const again = await write('draft_due_recurring', {
    asOf: '2026-04-15',
    templates: ['Retainer'],
  });
  t.deepEqual(
    [again.drafted, again.skipped],
    [[], []],
    'the same asOf again: nothing'
  );
  const [a, b] = await Promise.all([
    write('draft_due_recurring', {
      asOf: '2026-05-31',
      templates: ['Retainer'],
    }),
    write('draft_due_recurring', {
      asOf: '2026-05-31',
      templates: ['Retainer'],
    }),
  ]);
  t.deepEqual(
    [...a.drafted, ...b.drafted].map((d: Any) => d.period).sort(),
    ['2026-04-30', '2026-05-31'],
    'two calls at once (other keys): April and May drafted once'
  );
  const docs = [...first.documents, ...a.documents, ...b.documents];
  const out = await postAll(docs);
  t.deepEqual(
    [out.posted, out.complete],
    [5, true],
    'the five batch-approved by a Human and posted'
  );
  const after = await write('draft_due_recurring', {
    asOf: '2026-05-31',
    templates: ['Retainer'],
  });
  t.deepEqual(after.drafted, [], 'posted: nothing new');
  const view = await read('get_recurring_template', {
    name: 'Retainer',
    asOf: '2026-05-31',
  });
  t.deepEqual(
    [
      view.template.lastDrafted.period,
      view.template.lastDrafted.status,
      view.template.nextDue,
    ],
    ['2026-05-31', 'posted', '2026-06-30'],
    'the last drafted (posted), next due 30 Jun'
  );
});

test('a discarded period stays done; redraft redoes it (audited); refused while it exists or never drafted', async (t) => {
  const june = await write('draft_due_recurring', {
    asOf: '2026-06-30',
    templates: ['Retainer'],
  });
  const doc = june.drafted[0];
  await write('discard_draft', { schemaName: doc.schemaName, name: doc.name });
  const again = await write('draft_due_recurring', {
    asOf: '2026-06-30',
    templates: ['Retainer'],
  });
  t.deepEqual(again.drafted, [], 'discarded: June is not drafted again');
  const never = await fails('redraft_recurring_period', {
    template: 'Retainer',
    period: '2026-07-31',
  });
  t.deepEqual(
    [never.code, never.details?.reason],
    ['CONFLICT', 'NOT_DRAFTED'],
    'a period never drafted: refused'
  );
  const off = await fails('redraft_recurring_period', {
    template: 'Retainer',
    period: '2026-06-15',
  });
  t.equal(off.code, 'VALIDATION_ERROR', 'not a scheduled date: refused');
  const redo = await write('redraft_recurring_period', {
    template: 'Retainer',
    period: '2026-06-30',
    agentId: 'clerk-2',
    reason: 'June retainer was discarded by mistake',
  });
  t.deepEqual(
    [redo.outcome, redo.period, redo.documents.length],
    ['drafted', '2026-06-30', 1],
    'redrafted'
  );
  const exists = await fails('redraft_recurring_period', {
    template: 'Retainer',
    period: '2026-06-30',
  });
  t.deepEqual(
    [exists.code, exists.details?.reason],
    ['CONFLICT', 'PERIOD_DOCUMENT_EXISTS'],
    'again while its draft exists: refused'
  );
  const runs = (
    await read('get_recurring_template', { name: 'Retainer' })
  ).template.runs.filter((r: Any) => r.period === '2026-06-30');
  t.deepEqual(
    runs.map((r: Any) => [r.outcome, r.status, r.by, r.reason]),
    [
      ['drafted', 'discarded', 'recurring-agent', null],
      ['drafted', 'draft', 'clerk-2', 'June retainer was discarded by mistake'],
    ],
    'both runs kept: the redraft with who and why'
  );
});

test('a disabled account skips that period (ACCOUNT_DISABLED) while another template drafts; recorded; enabled, a redraft drafts it', async (t) => {
  await write('create_recurring_template', {
    name: 'Rent',
    documentType: 'JournalEntry',
    body: {
      userRemark: 'Office rent',
      lines: [
        { account: n.expense, debit: '500.00' },
        { account: 'Cash', credit: '500.00' },
      ],
    },
    frequency: 'monthly',
    dayOfMonth: -1,
    startDate: '2026-07-01',
  });
  await fyo.db.update('Account', { name: n.expense, disabled: true } as never);
  const out = await write('draft_due_recurring', {
    asOf: '2026-07-31',
    templates: ['Rent', 'Retainer'],
  });
  t.deepEqual(
    [
      out.skipped.map((s: Any) => [s.template, s.period, s.code]),
      out.drafted.map((d: Any) => [d.template, d.period]),
    ],
    [
      [['Rent', '2026-07-31', 'ACCOUNT_DISABLED']],
      [['Retainer', '2026-07-31']],
    ],
    `Rent skipped (${out.skipped[0]?.message}); Retainer drafted`
  );
  t.equal(
    (await fyo.db.getAllRaw('JournalEntry', { fields: ['name'] })).length,
    0,
    'no rent draft kept'
  );
  const again = await write('draft_due_recurring', {
    asOf: '2026-07-31',
    templates: ['Rent'],
  });
  t.deepEqual(
    [again.drafted, again.skipped],
    [[], []],
    'the skipped period is recorded: not retried by itself'
  );
  await fyo.db.update('Account', { name: n.expense, disabled: false } as never);
  const redo = await write('redraft_recurring_period', {
    template: 'Rent',
    period: '2026-07-31',
  });
  t.equal(redo.outcome, 'drafted', 'enabled again: redraft drafts it');
  // An account the body doesn't name: the item's income account.
  await write('create_recurring_template', {
    name: 'Consult',
    documentType: 'SalesInvoice',
    body: salesBody('30.00'),
    frequency: 'monthly',
    startDate: '2026-07-31',
    count: 1,
  });
  await fyo.db.update('Account', { name: 'Service', disabled: true } as never);
  const item = await write('draft_due_recurring', {
    asOf: '2026-07-31',
    templates: ['Consult'],
  });
  await fyo.db.update('Account', { name: 'Service', disabled: false } as never);
  t.deepEqual(
    item.skipped.map((s: Any) => [s.template, s.code]),
    [['Consult', 'ACCOUNT_DISABLED']],
    `the item's income account disabled: skipped ACCOUNT_DISABLED (${item.skipped[0]?.message})`
  );
});

test('a closed period is skipped (PERIOD_LOCKED)', async (t) => {
  await write('create_recurring_template', {
    name: 'Old fee',
    documentType: 'SalesInvoice',
    body: salesBody('20.00'),
    frequency: 'monthly',
    startDate: '2026-01-10',
    count: 2,
  });
  await setPeriodLock(fyo, {
    lockDate: '2026-01-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'January closed',
  });
  const out = await write('draft_due_recurring', {
    asOf: '2026-02-28',
    templates: ['Old fee'],
  });
  t.deepEqual(
    [
      out.skipped.map((s: Any) => [s.period, s.code]),
      out.drafted.map((d: Any) => d.period),
    ],
    [[['2026-01-10', 'PERIOD_LOCKED']], ['2026-02-10']],
    'January skipped (closed), February drafted'
  );
  await setPeriodLock(fyo, {
    lockDate: null,
    reopen: true,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'reopened for the test',
  });
  const view = (await read('get_recurring_template', { name: 'Old fee' }))
    .template;
  t.deepEqual(
    [view.ended, view.nextDue],
    [true, null],
    'count 2 reached: ended'
  );
});

test('the cap: at most 12 per template per call, `more` with the next date', async (t) => {
  await write('create_recurring_template', {
    name: 'Weekly',
    documentType: 'SalesInvoice',
    body: salesBody('5.00'),
    frequency: 'weekly',
    startDate: '2026-01-02',
  });
  const one = await write('draft_due_recurring', {
    asOf: '2026-06-30',
    templates: ['Weekly'],
  });
  t.deepEqual(
    [one.drafted.length, one.more],
    [12, [{ template: 'Weekly', next: '2026-03-27', due: 14 }]],
    '26 due: 12 drafted, more from 27 Mar (14 left)'
  );
  const two = await write('draft_due_recurring', {
    asOf: '2026-06-30',
    templates: ['Weekly'],
  });
  const three = await write('draft_due_recurring', {
    asOf: '2026-06-30',
    templates: ['Weekly'],
  });
  t.deepEqual(
    [two.drafted.length, two.more.length, three.drafted.length, three.more],
    [12, 1, 2, []],
    'then 12, then 2'
  );
});

test('disabled drafts nothing; resumed, the missed periods are due; update changes the body for periods not drafted', async (t) => {
  await write('set_recurring_template_disabled', {
    name: 'Retainer',
    disabled: true,
  });
  const off = await write('draft_due_recurring', { asOf: '2026-09-30' });
  t.notOk(
    off.drafted.some((d: Any) => d.template === 'Retainer'),
    'disabled: nothing'
  );
  await write('set_recurring_template_disabled', {
    name: 'Retainer',
    disabled: false,
  });
  await write('update_recurring_template', {
    name: 'Retainer',
    body: salesBody('120.00'),
  });
  const on = await write('draft_due_recurring', {
    asOf: '2026-09-30',
    templates: ['Retainer'],
  });
  t.deepEqual(
    on.drafted.map((d: Any) => d.period),
    ['2026-08-31', '2026-09-30'],
    'resumed: August and September'
  );
  const total = (await fyo.getValue(
    'SalesInvoice',
    on.drafted[0].name,
    'grandTotal'
  )) as Any;
  t.equal(total.float, 120, 'at the new rate');
  const bad = await fails('update_recurring_template', {
    name: 'Retainer',
    endDate: '2025-12-31',
  });
  t.equal(bad.code, 'VALIDATION_ERROR', 'an end before the start: refused');
});

test('the view: /api/view/recurring and ?template=', async (t) => {
  const view = (query: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'recurring',
        params: {},
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const all = await view({ asOf: '2026-10-31' });
  const names = all.payload.recurring.templates.map((x: Any) => x.name);
  t.deepEqual(
    [all.status, names],
    [200, ['Consult', 'Old fee', 'Rent', 'Retainer', 'Supplies', 'Weekly']],
    'every template, by name'
  );
  const retainer = all.payload.recurring.templates.find(
    (x: Any) => x.name === 'Retainer'
  );
  t.deepEqual(
    [retainer.schedule.inWords, retainer.dueAsOf, retainer.lastDrafted.period],
    [
      "monthly on day 31 (the month's last day when shorter), from 2026-01-31",
      ['2026-10-31'],
      '2026-09-30',
    ],
    'the schedule in words, due as of 31 Oct, the last drafted'
  );
  const one = await view({ template: 'Rent' });
  t.deepEqual(
    [
      one.status,
      one.payload.recurring.template.runs
        .filter((r: Any) => r.period === '2026-07-31')
        .map((r: Any) => [r.outcome, r.code, r.status]),
    ],
    [
      200,
      [
        ['skipped', 'ACCOUNT_DISABLED', null],
        ['drafted', null, 'draft'],
      ],
    ],
    'one template with its runs: July skipped, then redrafted'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
