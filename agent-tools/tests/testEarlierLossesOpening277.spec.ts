/**
 * Issue 277: books that begin on 1 January with a loss on 4211 in their
 * opening balances: the return of that year names it. Made up (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-losses-opening-0123';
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

test('the opening balances of 1 January: a loss on 421, and costs', async (t) => {
  await post([
    await journal(
      '2026-01-01',
      [
        { account: '4211', debit: '70000000' },
        { account: '64227', debit: '40000000' },
        { account: BANK, debit: '30000000' },
        { account: '4111', credit: '140000000' },
      ],
      'Opening Entry'
    ),
    await pair('2026-03-10', BANK, '5113-05', '30000000'),
    await pair('2027-03-10', BANK, '5113-05', '30000000'),
  ]);
  const of2027 = (await said(2027)).found;
  t.deepEqual(of2027?.balance, {
    amount: '70000000.00',
    accounts: ['4211'],
    date: '2027-01-01',
  });
  t.equal(of2027?.years, undefined, 'the costs are from before 2026');
  // A late bill, dated before the opening entry.
  await post([await pair('2025-12-20', '64227', BANK, '5000000')]);
  const late = [{ year: 2025, loss: '5000000.00' }];
  const again = (await said(2027)).found;
  t.deepEqual(
    [again?.balance, again?.years],
    [of2027?.balance, late],
    'the opening entry is still one'
  );
  await post([await pair('2026-04-10', BANK, '5113-05', '60000000')]);
  const of2026 = (await said(2026)).found;
  t.deepEqual(
    [of2026?.balance, of2026?.years],
    [{ amount: '70000000.00', accounts: ['4211'], date: '2026-01-01' }, late]
  );
});

closeTestFyo(fyo, __filename);
