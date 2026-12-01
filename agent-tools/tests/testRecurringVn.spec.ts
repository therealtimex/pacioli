/**
 * #41 on a synthetic Vietnamese company (TT133, VND): a monthly rent entry
 * on the month's last day (Nợ a 6422 sub-account / Có 1111, 15.000.000 ₫), drafted for a
 * quarter at once, each on its own date in whole đồng, approved by a Human
 * as a batch and posted.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-recurring-vn-0001';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `recurring-vn-${tool}-${++seq}`,
    agentId: 'ke-toan',
    reason: 'thử định kỳ',
    ...input,
  });

test('VN: rent on the last day, a quarter at once, approved and posted', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const leaf = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { parentAccount: accountName('6422'), isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name as string;
  await write('create_recurring_template', {
    name: 'Tiền thuê văn phòng',
    documentType: 'JournalEntry',
    body: {
      userRemark: 'Tiền thuê văn phòng tháng',
      lines: [
        { account: leaf, debit: '15000000' },
        { account: '1111', credit: '15000000' },
      ],
    },
    frequency: 'monthly',
    dayOfMonth: -1,
    startDate: '2026-01-01',
  });
  const out = await write('draft_due_recurring', { asOf: '2026-03-31' });
  t.deepEqual(
    out.drafted.map((d: Any) => d.period),
    ['2026-01-31', '2026-02-28', '2026-03-31'],
    "three, on each month's last day"
  );
  const req = await write('request_batch_approval', {
    documents: out.documents,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'giam-doc',
      approverKind: 'human',
      reason: 'duyệt',
    },
    TOKEN
  );
  const posted = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [posted.posted, posted.complete],
    [3, true],
    'approved by a Human and posted'
  );
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit'],
    filters: { account: leaf, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => fyo.pesa(r.debit).float),
    [15000000, 15000000, 15000000],
    `${leaf} (under 6422) debited 15.000.000 ₫ three times, whole đồng`
  );
  const view = (
    await read('get_recurring_template', {
      name: 'Tiền thuê văn phòng',
      asOf: '2026-03-31',
    })
  ).template;
  t.deepEqual(
    [view.nextDue, view.lastDrafted.status, view.schedule.inWords],
    [
      '2026-04-30',
      'posted',
      "monthly on the month's last day, from 2026-01-01",
    ],
    'next 30 Apr; the last posted'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
