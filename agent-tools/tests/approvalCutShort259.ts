/**
 * Issue 259, run as a process of its own by testApprovalTriesPosting259: a
 * company file with one approval waiting; `approve` then stops the process as
 * a crash would, once the posting has been tried and before it is undone.
 *   approvalCutShort259.ts make <file> | approve <file> | read <file>
 */
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const [, , step, file] = process.argv;
const TOKEN = process.env.PACIOLI_APPROVER_TOKEN!;
const say = (value: unknown) =>
  process.stdout.write(`RESULT ${JSON.stringify(value)}\n`);

async function main() {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const rows = async () => ({
    approval: (
      await fyo.db.getAllRaw('AgentApproval', { fields: ['status'] })
    ).map((r) => r.status),
    ledger: (await fyo.db.getAllRaw('AccountingLedgerEntry')).length,
    submitted: (
      await fyo.db.getAllRaw('JournalEntry', { fields: ['submitted'] })
    ).map((r) => Boolean(r.submitted)),
  });
  if (step === 'make') {
    await setupInstance(
      file,
      await resolveSetupWizardOptions(fyo, {
        companyName: 'Cut Short Co',
        bankName: 'Bank',
        country: 'United States',
        fiscalYearStart: '2026-01-01',
      } as Any),
      fyo
    );
    let seq = 0;
    const tool = async (name: string, input: Record<string, unknown>) =>
      (
        await invokeAgentTool(fyo, name, {
          idempotencyKey: `cut259-${++seq}-abcdefgh`,
          agentId: 'agent-1',
          reason: 'test',
          ...input,
        })
      ).result as Any;
    const leaf = async (rootType: string) =>
      (
        await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false } as Any,
          orderBy: 'name',
          order: 'asc',
        })
      )[0].name as string;
    const entry = await tool('create_draft_journal_entry', {
      date: '2026-03-02',
      lines: [
        { account: await leaf('Expense'), debit: '5.00' },
        { account: await leaf('Income'), credit: '5.00' },
      ],
    });
    await tool('request_approval', {
      schemaName: 'JournalEntry',
      name: entry.name,
    });
  } else {
    await initializeInstance(file, false, 'us', fyo);
  }
  if (step === 'approve') {
    const rollback = fyo.db.rollbackToSavepoint.bind(fyo.db);
    fyo.db.rollbackToSavepoint = async (name) => {
      const now = await rows();
      if (!now.ledger) return rollback(name);
      say(now);
      process.kill(process.pid, 'SIGKILL');
    };
    const [{ name }] = await fyo.db.getAllRaw('AgentApproval', {
      fields: ['name'],
    });
    await decideApproval(
      fyo,
      String(name),
      {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      TOKEN
    );
    say('it went on');
    return;
  }
  say(await rows());
  await fyo.close();
}

main().catch((error) => {
  process.stderr.write(`${String((error as Error).stack)}\n`);
  process.exit(1);
});
