/**
 * Issue 277: profit paid out of 4212 in a year that nobody closed isn't a
 * loss; what is paid out beyond it is named, closed or not. Made up (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-losses-paid-out-0123';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'losses-277-agent', reason: 'losses test' };
let seq = 0;
const k = (label: string) => `losses-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function journal(
  date: string,
  lines: Record<string, string>[],
  entryType = 'Journal Entry'
) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    entryType,
    lines,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
/** What the return of a year says of earlier losses, or null. */
const said = async (year: number) => {
  const r = await run('get_cit_return', { year });
  return {
    found: r.issues.find((i: Any) => i.code === 'CIT_EARLIER_LOSSES') ?? null,
    figures: r.indicators,
  };
};
const BANK = '1121-02';

test('setup: the approver token', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

test('a profit paid out before the year is closed', async (t) => {
  await post([
    await pair('2019-03-10', BANK, '5113-05', '100000000'),
    await pair('2026-03-10', BANK, '5113-05', '200000000'),
    await pair('2026-12-20', '821', '3334', '60000000'),
    await pair('2026-12-28', '4212', BANK, '240000000'),
    await pair('2027-03-10', BANK, '5113-05', '90000000'),
  ]);
  t.equal((await said(2027)).found, null, 'all of it was profit, some of 2019');

  await post([await pair('2026-12-29', '4212', BANK, '30000000')]);
  const { found } = await said(2027);
  t.deepEqual(found?.balance, {
    amount: '30000000.00',
    openProfit: '240000000.00',
    accounts: ['4212'],
    date: '2027-01-01',
  });
  t.ok(
    found?.message.startsWith(
      'Your books show a loss from earlier years: 30,000,000 đồng on 1 January. That is the balance on 4212 less the profits that aren’t closed to it yet. This return takes none of it off.'
    ),
    found?.message
  );
  t.ok(found?.words.vi.includes('30.000.000 đồng vào ngày 01/01.'));

  await post([
    await pair('2026-12-31', '5113-05', '4212', '300000000'),
    await pair('2026-12-31', '4212', '821', '60000000'),
  ]);
  t.deepEqual(
    (await said(2027)).found?.balance,
    { amount: '30000000.00', accounts: ['4212'], date: '2027-01-01' },
    'closed: the same amount'
  );
});

closeTestFyo(fyo, __filename);
