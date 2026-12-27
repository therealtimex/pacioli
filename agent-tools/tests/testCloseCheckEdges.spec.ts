/**
 * get_period_close_check on two edges: a period that ends before it begins,
 * and a batch one of whose drafts is gone. Synthetic (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
process.env.PACIOLI_APPROVER_TOKEN =
  'test-approver-token-close-check-edges-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Any) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Any) =>
  read(tool, {
    idempotencyKey: `close-edges-${++seq}`,
    agentId: 'close-agent',
    reason: 'close check edges',
    ...input,
  });
const check = (fromDate: string, toDate: string) =>
  read('get_period_close_check', { fromDate, toDate });
const draft = async (date: string) =>
  (
    await write('create_draft_journal_entry', {
      date,
      lines: [
        { account: '64227', debit: '300000' },
        { account: '1111', credit: '300000' },
      ],
    })
  ).name as string;

test('a period that ends before it begins is refused; one day is a period', async (t) => {
  try {
    await check('2026-08-31', '2026-08-30');
    t.fail('answered');
  } catch (e) {
    const { code, details } = e as AgentToolError & { details: Any };
    t.deepEqual([code, details?.field], ['VALIDATION_ERROR', 'toDate']);
  }
  t.equal((await check('2026-08-31', '2026-08-31')).ready, true);
  t.end();
});

test('a batch whose draft is gone: that one isn’t open any more', async (t) => {
  const [kept, gone] = [await draft('2026-08-10'), await draft('2026-08-11')];
  const { batch } = await write('request_batch_approval', {
    documents: [kept, gone].map((name) => ({
      schemaName: 'JournalEntry',
      name,
    })),
  });
  const open = async () =>
    (await check('2026-08-01', '2026-08-31')).openApprovals.batches.map(
      (b: Any) => [b.id, b.openItems, b.documents.map((d: Any) => d.name)]
    );
  t.deepEqual(await open(), [[batch.id, 2, [kept, gone]]]);
  // discard_draft refuses it while the batch waits: another program that
  // opens the file doesn't.
  const remove = async (name: string) =>
    (await fyo.doc.getDoc('JournalEntry', name)).delete();
  await remove(gone);
  t.deepEqual(await open(), [[batch.id, 1, [kept]]]);
  await remove(kept);
  t.deepEqual(await open(), [], 'none left: the batch holds nothing open');
  t.end();
});

closeTestFyo(fyo, __filename);
