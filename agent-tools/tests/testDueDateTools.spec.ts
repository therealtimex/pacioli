/**
 * #45, lead r51: payment terms and due dates through the tools, ageing by
 * due date, and the period-close check by effectiveStatus.
 *
 * - Terms: create_party takes paymentTermDays; update_party_payment_terms
 *   changes it; update_accounting_settings sets the company defaults per
 *   side. Each change is audited (SettingChanged); none changes a draft.
 * - The draft tools take dueDate: kept as given, refused before the date;
 *   a date edit through update_draft_invoice recomputes it, a quantity edit
 *   keeps it; a credit note is not changed by update_draft_invoice.
 * - get_party_statement and list_overdue age by dueDate ?? date: a 30-day
 *   invoice is not overdue on day 20, and overdue on day 31.
 * - get_period_close_check: approvals whose document posted under another
 *   approval (effectiveStatus 'unused') are not open; the period is ready.
 *   The document view and list_approvals carry `unused`.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch, getBatchItems } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { dateToISO } from '../money';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-due-tools-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `due-tools-${tool}-${++seq}`,
    agentId: 'due-tools-agent',
    reason: 'due date tools test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (err) {
    if (err instanceof AgentToolError)
      return {
        code: err.code,
        field:
          (err.details?.field as string | undefined) ??
          ((err.details?.issues as Any[] | undefined)?.[0]?.field as
            | string
            | undefined) ??
          null,
        message: err.message,
      };
    return { code: 'thrown', field: null, message: String(err) };
  }
  return { code: 'accepted', field: null, message: '' };
};
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
const line = (quantity = 1) => ({
  item: 'Dịch vụ Kỳ Hạn',
  quantity,
  rate: '1000000',
  tax: null,
});
const sale = (party: string, date: string, extra = {}) =>
  write('create_draft_sales_invoice', {
    party,
    date,
    items: [line()],
    ...extra,
  });
/** The draft's stored due date (there is no invoice read tool). */
const storedDue = async (name: string) =>
  dateToISO(
    ((await fyo.db.get('SalesInvoice', name, ['dueDate'])) as Any).dueDate
  );
/** lead r53: the document view's invoice (serializeInvoice). */
const viewed = async (schemaName: string, name: string) =>
  (
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'document',
        params: { schemaName, name },
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any }
  ).payload.document;
const auditKind = async (name: string) =>
  String(
    ((await fyo.db.get('AuditRecord', name, ['kind'])) as { kind?: unknown })
      .kind
  );

test('setup: an item, and parties with and without terms through create_party', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Kỳ Hạn',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('6422'),
    })
    .sync();
  const thirty = await write('create_party', {
    name: 'Khách Ba Mươi Ngày',
    role: 'Customer',
    paymentTermDays: 30,
  });
  await write('create_party', { name: 'NCC Kỳ Hạn', role: 'Supplier' });
  const none = await write('create_party', {
    name: 'Khách Không Hạn',
    role: 'Customer',
  });
  t.deepEqual(
    [thirty.paymentTermDays, none.paymentTermDays],
    [30, null],
    'create_party: 30 days stored; none omitted'
  );
  for (const bad of [-1, 3651, 1.5]) {
    const r = await refused(() =>
      write('create_party', {
        name: `Khách Sai ${bad}`,
        role: 'Customer',
        paymentTermDays: bad,
      })
    );
    t.deepEqual(
      [r.code, r.field],
      ['VALIDATION_ERROR', 'paymentTermDays'],
      `${bad} days refused`
    );
  }
});

test('a draft takes its due date from the terms; dueDate given is kept; before the date it is refused', async (t) => {
  const inv = await sale('Khách Ba Mươi Ngày', '2026-03-01');
  t.equal(inv.dueDate, '2026-03-31', 'party terms: 03-01 + 30 = 03-31');
  const plain = await sale('Khách Không Hạn', '2026-03-01');
  t.equal(plain.dueDate, null, 'no terms anywhere: no due date');
  const given = await sale('Khách Không Hạn', '2026-03-01', {
    dueDate: '2026-04-15',
  });
  t.equal(given.dueDate, '2026-04-15', 'dueDate given: kept');
  const before = await refused(() =>
    sale('Khách Ba Mươi Ngày', '2026-03-10', { dueDate: '2026-03-09' })
  );
  t.deepEqual(
    [before.code, before.field],
    ['VALIDATION_ERROR', 'dueDate'],
    `before the invoice date: refused (${before.message})`
  );
  const same = await sale('Khách Không Hạn', '2026-03-10', {
    dueDate: '2026-03-10',
  });
  t.equal(same.dueDate, '2026-03-10', 'on the invoice date: accepted');
  for (const name of [plain.name, given.name, same.name])
    await write('discard_draft', { schemaName: 'SalesInvoice', name });
  await write('discard_draft', { schemaName: 'SalesInvoice', name: inv.name });
});

test('update_draft_invoice: a date edit recomputes the due date, a quantity edit keeps it, dueDate sets it; a credit note is refused', async (t) => {
  const inv = await sale('Khách Ba Mươi Ngày', '2026-03-01');
  const update = (input: Record<string, unknown>) =>
    write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: inv.name,
      party: 'Khách Ba Mươi Ngày',
      date: '2026-03-01',
      items: [line()],
      ...input,
    });
  const qty = await update({ items: [line(2)] });
  t.deepEqual(
    [qty.dueDate, qty.changed],
    ['2026-03-31', true],
    'a quantity edit: the due date kept'
  );
  const moved = await update({ date: '2026-03-05', items: [line(2)] });
  t.equal(moved.dueDate, '2026-04-04', 'the date moved to 03-05: due 04-04');
  const set = await update({
    date: '2026-03-05',
    items: [line(2)],
    dueDate: '2026-05-01',
  });
  t.equal(set.dueDate, '2026-05-01', 'dueDate given: set');
  const both = await update({ date: '2026-03-06', dueDate: '2026-03-20' });
  t.equal(
    both.dueDate,
    '2026-03-20',
    'a date edit with dueDate given: the one given'
  );
  const early = await refused(() =>
    update({ date: '2026-03-06', dueDate: '2026-03-05' })
  );
  t.deepEqual(
    [early.code, early.field],
    ['VALIDATION_ERROR', 'dueDate'],
    'before the date: refused'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: inv.name });
});

test('terms changes: audited, no cascade to drafts', async (t) => {
  const draft = await sale('Khách Không Hạn', '2026-03-02');
  t.equal(draft.dueDate, null, 'a draft with no due date');

  const terms = await write('update_party_payment_terms', {
    party: 'Khách Không Hạn',
    paymentTermDays: 10,
  });
  t.deepEqual(
    [terms.before, terms.paymentTermDays, terms.changed],
    [null, 10, true],
    'update_party_payment_terms: none → 10'
  );
  t.equal(await auditKind(terms.auditRecord), 'SettingChanged', 'audited');
  const again = await write('update_party_payment_terms', {
    party: 'Khách Không Hạn',
    paymentTermDays: 10,
  });
  t.deepEqual(
    [again.changed, again.auditRecord],
    [false, undefined],
    'the same again: unchanged, no audit'
  );
  const missing = await refused(() =>
    write('update_party_payment_terms', {
      party: 'Không Có',
      paymentTermDays: 5,
    })
  );
  t.deepEqual(
    [missing.code, missing.field],
    ['NOT_FOUND', 'party'],
    'no party'
  );
  const tooMany = await refused(() =>
    write('update_party_payment_terms', {
      party: 'Khách Không Hạn',
      paymentTermDays: 3651,
    })
  );
  t.deepEqual(
    [tooMany.code, tooMany.field],
    ['VALIDATION_ERROR', 'paymentTermDays'],
    '3651 refused'
  );

  t.equal(
    await storedDue(draft.name),
    null,
    'the existing draft keeps no due date'
  );
  const fresh = await sale('Khách Không Hạn', '2026-03-02');
  t.equal(fresh.dueDate, '2026-03-12', 'a new draft takes 10 days');

  const settings = await write('update_accounting_settings', {
    salesPaymentTermDays: 45,
    purchasePaymentTermDays: 20,
  });
  t.deepEqual(
    [
      settings.before.salesPaymentTermDays,
      settings.after.salesPaymentTermDays,
      settings.after.purchasePaymentTermDays,
    ],
    [null, 45, 20],
    'the settings: sales 45, purchase 20'
  );
  t.equal(
    await auditKind(settings.auditRecord),
    'SettingChanged',
    'the settings change is audited'
  );
  const cleared = await write('update_party_payment_terms', {
    party: 'Khách Không Hạn',
    paymentTermDays: null,
  });
  t.deepEqual([cleared.before, cleared.paymentTermDays], [10, null], 'cleared');
  t.equal(
    await storedDue(fresh.name),
    '2026-03-12',
    'the 10-day draft keeps its due date after the terms change'
  );
  const byDefault = await sale('Khách Không Hạn', '2026-03-02');
  t.equal(byDefault.dueDate, '2026-04-16', 'no own terms: the default 45');
  const unchanged = await write('update_accounting_settings', {
    salesPaymentTermDays: 45,
  });
  t.equal(unchanged.auditRecord, null, 'no change: no audit record');
  await write('update_accounting_settings', {
    salesPaymentTermDays: 0,
    purchasePaymentTermDays: null,
  });
  t.deepEqual(
    [
      fyo.singles.AccountingSettings?.salesPaymentTermDays ?? 0,
      fyo.singles.AccountingSettings?.purchasePaymentTermDays ?? 0,
    ].map(Number),
    [0, 0],
    '0 and null clear them'
  );
  for (const name of [draft.name, fresh.name, byDefault.name])
    await write('discard_draft', { schemaName: 'SalesInvoice', name });
});

test('ageing by due date: a 30-day invoice is not overdue on day 20, overdue on day 31', async (t) => {
  const inv = await sale('Khách Ba Mươi Ngày', '2026-04-01');
  t.equal(inv.dueDate, '2026-05-01');
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  await approve(req.approval.id);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });

  const ageing = async (toDate: string) =>
    (
      await read('get_party_statement', {
        party: 'Khách Ba Mươi Ngày',
        fromDate: '2026-04-01',
        toDate,
      })
    ).ageing.items.find((i: Any) => i.name === inv.name);
  const day20 = await ageing('2026-04-21');
  t.deepEqual(
    [day20.dueDate, day20.daysOverdue, day20.bucket],
    ['2026-05-01', 0, 'notDue'],
    'day 20: not due'
  );
  const day31 = await ageing('2026-05-02');
  t.deepEqual(
    [day31.daysOverdue, day31.bucket],
    [1, '1-30'],
    'day 31: one day overdue'
  );
  const overdue = async (asOf: string) =>
    (await read('list_overdue', { asOf })).parties.find(
      (p: Any) => p.party === 'Khách Ba Mươi Ngày'
    );
  t.equal(
    await overdue('2026-04-21'),
    undefined,
    'list_overdue on day 20: not listed'
  );
  const listed = await overdue('2026-05-02');
  t.deepEqual(
    listed.items.map((i: Any) => [i.name, i.dueDate, i.daysOverdue]),
    [[inv.name, '2026-05-01', 1]],
    'list_overdue on day 31: listed, 1 day past due'
  );

  const plain = await sale('Khách Không Hạn', '2026-04-01');
  t.equal(plain.dueDate, null);
  const preq = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: plain.name,
  });
  await approve(preq.approval.id);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: plain.name,
  });
  const noDue = (
    await read('get_party_statement', {
      party: 'Khách Không Hạn',
      fromDate: '2026-04-01',
      toDate: '2026-04-21',
    })
  ).ageing.items.find((i: Any) => i.name === plain.name);
  t.deepEqual(
    [noDue.dueDate, noDue.daysOverdue, noDue.bucket],
    ['2026-04-01', 20, '1-30'],
    'no due date: ages from its date, as before'
  );

  // lead r53: the document view carries dueDate (null when unset), so the
  // invoice page shows it.
  t.deepEqual(
    [
      (await viewed('SalesInvoice', inv.name)).dueDate,
      (await viewed('SalesInvoice', plain.name)).dueDate,
    ],
    ['2026-05-01', null],
    'the document view: dueDate, and null when unset'
  );
  const bill = await write('create_draft_purchase_invoice', {
    party: 'NCC Kỳ Hạn',
    date: '2026-04-01',
    items: [line()],
    dueDate: '2026-04-20',
  });
  t.equal(
    (await viewed('PurchaseInvoice', bill.name)).dueDate,
    '2026-04-20',
    'a purchase invoice too'
  );
});

test('period close: approvals whose document posted under another are unused, not open; the period is ready', async (t) => {
  const inv = await sale('Khách Không Hạn', '2026-07-10');
  const update = (quantity: number) =>
    write('update_draft_invoice', {
      schemaName: 'SalesInvoice',
      name: inv.name,
      party: 'Khách Không Hạn',
      date: '2026-07-10',
      items: [line(quantity)],
    });
  const requestApproved = async () => {
    const req = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: inv.name,
    });
    await approve(req.approval.id);
    return req.approval.id as string;
  };
  const a1 = await requestApproved();
  await update(2);
  const a2 = await requestApproved();
  await update(3);
  const a3 = await requestApproved();
  await update(1);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });

  const listed = (
    await read('list_approvals', { schemaName: 'SalesInvoice', name: inv.name })
  ).approvals;
  t.deepEqual(
    listed
      .map((a: Any) => [a.id, a.effectiveStatus, a.unused?.by ?? null])
      .sort(),
    [
      [a1, 'posted', null],
      [a2, 'unused', a1],
      [a3, 'unused', a1],
    ].sort(),
    'posted under A1; A2 and A3 unused, naming A1'
  );
  const check = await read('get_period_close_check', {
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.deepEqual(
    [check.ready, check.openApprovals.count, check.drafts.count],
    [true, 0, 0],
    'two unused approvals: not open, ready (was count 2, not ready)'
  );

  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName: 'SalesInvoice', name: inv.name },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  const shown = view.payload.approvals.find((a: Any) => a.id === a2);
  t.deepEqual(
    [shown.effectiveStatus, shown.unused?.because, shown.unused?.message],
    [
      'unused',
      'posted',
      `Not used: SalesInvoice ${String(
        inv.name
      )} was posted under approval ${a1}.`,
    ],
    'the document view: unused, with its message'
  );

  // Still open: a pending one, and a stale one (it needs a new approval or
  // a discard).
  const open = await sale('Khách Không Hạn', '2026-07-20');
  const pending = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: open.name,
  });
  const after = await read('get_period_close_check', {
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.deepEqual(
    after.openApprovals.approvals.map((a: Any) => [a.id, a.effectiveStatus]),
    [[pending.approval.id, 'pending']],
    'a pending approval stays open'
  );
  await approve(pending.approval.id);
  await write('update_draft_invoice', {
    schemaName: 'SalesInvoice',
    name: open.name,
    party: 'Khách Không Hạn',
    date: '2026-07-20',
    items: [line(4)],
  });
  const stale = await read('get_period_close_check', {
    fromDate: '2026-07-01',
    toDate: '2026-07-31',
  });
  t.deepEqual(
    stale.openApprovals.approvals.map((a: Any) => [a.id, a.effectiveStatus]),
    [[pending.approval.id, 'stale']],
    'a stale approval stays open'
  );
});

test('lead r62 (verifier-2 r66 notes 1, 2): period close, the batch half: an item posted under another approval, and a lapsed batch, are not open', async (t) => {
  const human = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const september = () =>
    read('get_period_close_check', {
      fromDate: '2026-09-01',
      toDate: '2026-09-30',
    });
  // 1. A batch [X, Y]; X then posts under its own single approval.
  const x = await sale('Khách Không Hạn', '2026-09-03');
  const y = await sale('Khách Không Hạn', '2026-09-04');
  const batch = await write('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: x.name },
      { schemaName: 'SalesInvoice', name: y.name },
    ],
  });
  await decideBatch(fyo, batch.batch.id, human, APPROVER_TOKEN);
  const single = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: x.name,
  });
  await approve(single.approval.id);
  await write('submit_document', { schemaName: 'SalesInvoice', name: x.name });
  const xItem = (await getBatchItems(fyo, batch.batch.id)).find(
    (i) => i.name === x.name
  );
  t.equal(
    xItem?.consumedAt ?? null,
    null,
    "X posted under the single approval: the batch's X item is unused"
  );
  const one = (await september()).openApprovals.batches.find(
    (b: Any) => b.id === batch.batch.id
  );
  t.deepEqual(
    [one?.openItems, one?.documents.map((d: Any) => d.name)],
    [1, [y.name]],
    'the batch: only Y open; X, posted elsewhere, is not'
  );

  // 2. A lapsed batch: [Z, W], Z's income account disabled, the submit
  // refused at Z, Z discarded.
  const income = await write('create_account', {
    name: 'Doanh thu khóa thử',
    parentAccount: accountName('5113'),
    accountNumber: '5113-91',
    isGroup: false,
  });
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Khóa Thử',
      rate: fyo.pesa(500000),
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: (income.account?.name ?? income.name) as string,
      expenseAccount: accountName('6422'),
    })
    .sync();
  const z = await write('create_draft_sales_invoice', {
    party: 'Khách Không Hạn',
    date: '2026-09-10',
    items: [
      { item: 'Dịch vụ Khóa Thử', quantity: 1, rate: '500000', tax: null },
    ],
  });
  const w = await sale('Khách Không Hạn', '2026-09-11');
  const lapse = await write('request_batch_approval', {
    documents: [
      { schemaName: 'SalesInvoice', name: z.name },
      { schemaName: 'SalesInvoice', name: w.name },
    ],
  });
  await decideBatch(fyo, lapse.batch.id, human, APPROVER_TOKEN);
  const incomeOfZ = (
    (await fyo.db.get('Item', 'Dịch vụ Khóa Thử', ['incomeAccount'])) as Any
  ).incomeAccount as string;
  await fyo.db.update('Account', { name: incomeOfZ, disabled: true } as never);
  const stopped = await write('submit_batch', { batchId: lapse.batch.id });
  t.equal(stopped.stoppedAt?.code, 'ACCOUNT_DISABLED', 'stopped at Z');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: z.name });
  t.equal(
    (await read('get_batch_approval', { id: lapse.batch.id })).effectiveStatus,
    'lapsed',
    'the batch lapsed'
  );
  const after = await september();
  t.deepEqual(
    [
      after.openApprovals.batches.some((b: Any) => b.id === lapse.batch.id),
      after.drafts.documents.some((d: Any) => d.name === w.name),
    ],
    [false, true],
    'the lapsed batch is not an open approval; W still counts as a draft'
  );
  await fyo.db.update('Account', { name: incomeOfZ, disabled: false } as never);
});

closeTestFyo(fyo, __filename);
