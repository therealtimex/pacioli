/**
 * get_cit_return on the boundary itself: CIT paid on the last day for filing
 * isn't late, and a year paid exactly is settled, not payable 0.
 *
 * Synthetic (shared rule 9). 2026: revenue 100,000,000, no expenses, so the
 * tax is 20,000,000; 5,000,000 set aside and paid for each quarter, the last
 * on 31 March 2027.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-cit-last-day-0123456789';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Any) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Any) =>
  read(tool, {
    idempotencyKey: `cit-last-day-${++seq}`,
    agentId: 'cit-agent',
    reason: 'CIT last day test',
    ...input,
  });
const BANK = '1121-02';
async function entry(date: string, debit: string, credit: string, n: number) {
  const je = await write('create_draft_journal_entry', {
    date,
    lines: [
      { account: debit, debit: `${n}` },
      { account: credit, credit: `${n}` },
    ],
  });
  return { schemaName: 'JournalEntry', name: je.name as string };
}
async function post(documents: Any[]) {
  const { batch } = await write('request_batch_approval', { documents });
  await decideBatch(
    fyo,
    batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  return (await write('submit_batch', { batchId: batch.id })).posted as number;
}

test('paid on 31 March, and exactly: not late, and settled', async (t) => {
  const docs = [await entry('2026-03-10', BANK, '5113-05', 100_000_000)];
  let last = '';
  for (const [set, paid] of [
    ['2026-03-31', '2026-04-20'],
    ['2026-06-30', '2026-07-30'],
    ['2026-09-30', '2026-10-30'],
    ['2026-12-31', '2027-03-31'],
  ]) {
    docs.push(await entry(set, '821', '3334', 5_000_000));
    const p = await entry(paid, '3334', BANK, 5_000_000);
    docs.push(p);
    last = p.name;
  }
  t.equal(await post(docs), 9, 'posted');

  const r = await read('get_cit_return', { year: 2026 });
  const g2 = r.indicators.find((i: Any) => i.id === 'G2');
  t.deepEqual(
    [g2.window.to, g2.value, g2.payments.at(-1)?.name],
    ['2027-03-31', '20000000.00', last],
    'the payment of the last day is in G2'
  );
  t.notOk(
    r.issues.some((i: Any) => i.code === 'CIT_PAID_AFTER_FILING_DEADLINE'),
    'and isn’t named as late'
  );
  t.deepEqual(r.result, { kind: 'settled', amount: '0.00' });
  t.end();
});

closeTestFyo(fyo, __filename);
