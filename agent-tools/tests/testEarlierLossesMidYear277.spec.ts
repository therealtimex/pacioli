/**
 * Issue 277: books that begin on 1 July with a loss on 4211 in their opening
 * balances: that year's return names it, and not the year's own on 4212. Made
 * up (rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-losses-mid-year-0123';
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

test('books that begin on 1 July: 4211 of that day', async (t) => {
  await post([
    await journal(
      '2026-07-01',
      [
        { account: '4211', debit: '70000000' },
        { account: '4212', debit: '20000000' },
        { account: BANK, debit: '10000000' },
        { account: '4111', credit: '100000000' },
      ],
      'Opening Entry'
    ),
    await pair('2026-08-10', BANK, '5113-05', '90000000'),
  ]);
  const { found } = await said(2026);
  t.deepEqual(
    [found?.balance, found?.years],
    [
      { amount: '70000000.00', accounts: ['4211'], date: '2026-07-01' },
      undefined,
    ]
  );
  t.equal(
    found?.words.en,
    'Your books show a loss from earlier years: 70,000,000 đồng on 4211 on 1 July. This return takes none of it off. Before you pay, ask your accountant how much can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, not this amount.'
  );
  await post([await pair('2026-06-20', BANK, '5113-05', '10000000')]);
  t.deepEqual(
    (await said(2026)).found?.balance,
    found?.balance,
    'an invoice of June doesn’t hide it'
  );
  t.ok(found?.words.pl.includes('na 1 lipca.'), found?.words.pl);
  t.ok(found?.words.vi.includes('vào ngày 01/07.'), found?.words.vi);
});

closeTestFyo(fyo, __filename);
