/**
 * Issue 237 round 2, acceptance check 10 (spec 04 §4.3): origin classes in
 * company C (Vietnam, VND, TT133).
 *
 * - A posted sales invoice (2026-11-10); a monthly rent accrual from a
 *   recurring template, drafted by draft_due_recurring and posted alone
 *   by submit_document (2026-12-01).
 * - The TT133 year end by create_draft_closing_entries (three entries on
 *   31 December, and the year start), posted together by one submit_batch.
 * - December: 4 journal entries, recurring 1 and closing 3; 0 manual,
 *   0 unknown, and no manual-entry finding.
 *
 * Its own clock: the year is over when it closes.
 * Synthetic company; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

pinClock('2027-01-05T10:00:00+07:00');
const LOADED = {
  Date: globalThis.Date,
  env: Object.fromEntries(
    ['PACIOLI_TEST_NOW', 'PACIOLI_TEST_CLOCK_OFFSET', 'NODE_OPTIONS'].map(
      (k) => [k, process.env[k]]
    )
  ),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-237-origins';
const DECISION = {
  decision: 'approve' as const,
  approverId: 'giam-doc',
  approverKind: 'human' as const,
  reason: 'duyệt',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `t237o-${tool}-${++seq}`,
    agentId: 'ke-toan',
    reason: 'thử nguồn gốc bút toán',
    ...input,
  });
async function postOne(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(fyo, req.approval.id, DECISION, TOKEN);
  await write('submit_document', { schemaName, name });
}

test('check 10: an invoice, a recurring accrual posted alone, the TT133 close in one batch', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Tư Vấn Mẫu',
      rate: fyo.pesa(30000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('6422'),
    })
    .sync();
  await write('create_party', { name: 'Khách Hàng Mẫu C', role: 'Customer' });
  const sale = await write('create_draft_sales_invoice', {
    party: 'Khách Hàng Mẫu C',
    date: '2026-11-10',
    items: [
      { item: 'Dịch vụ Tư Vấn Mẫu', quantity: 1, rate: '30000000', tax: null },
    ],
  });
  await postOne('SalesInvoice', sale.name);

  const leaf = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { parentAccount: accountName('6422'), isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name as string;
  await write('create_recurring_template', {
    name: 'Trích trước tiền thuê',
    documentType: 'JournalEntry',
    body: {
      userRemark: 'Trích trước tiền thuê văn phòng tháng',
      lines: [
        { account: leaf, debit: '12000000' },
        { account: accountName('335'), credit: '12000000' },
      ],
    },
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2026-12-01',
  });
  const due = await write('draft_due_recurring', { asOf: '2026-12-01' });
  t.deepEqual(
    due.drafted.map((d: Any) => d.period),
    ['2026-12-01'],
    'the December accrual drafted'
  );
  const rent = due.documents[0].name as string;
  await postOne('JournalEntry', rent);

  const close = await write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  const names = (close.drafts as Any[]).map((d) => d.name as string);
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(fyo, req.batch.id, DECISION, TOKEN);
  const posted = await write('submit_batch', { batchId: req.batch.id });
  t.equal(posted.posted, names.length, `the close posted (${names.length})`);

  const dec = await read('get_control_findings', {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    status: 'all',
  });
  const pop = dec.population.journalEntries;
  t.deepEqual(
    pop.classes.map((c: Any) => [c.class, c.by, c.count]),
    [
      ['manual', 'agent', 0],
      ['manual', 'person', 0],
      ['unknown', undefined, 0],
      ['recurring', undefined, 1],
      // The entry type decides before the action log is read.
      ['generated', 'entryType:Closing Entry', 3],
    ],
    'recurring 1, closing 3; 0 manual, 0 unknown'
  );
  t.equal(pop.total, 4, 'December: 4 journal entries');
  t.equal(
    pop.classes.reduce((n: number, c: Any) => n + c.count, 0),
    pop.total,
    'the classes sum to the period’s entries (check 12)'
  );
  t.deepEqual(
    pop.manualOrUnknown,
    { examined: 0, supported: 0, openingEntries: 0 },
    'nothing for the manual rules'
  );
  t.deepEqual(
    [dec.counts.UNSUPPORTED_MANUAL_JE, dec.counts.UNUSUAL_PAIR],
    [
      { open: 0, dismissed: 0, resolved: 0 },
      { open: 0, dismissed: 0, resolved: 0 },
    ],
    'no manual-entry finding'
  );
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  globalThis.Date = LOADED.Date;
  for (const [k, v] of Object.entries(LOADED.env))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
