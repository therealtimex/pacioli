/**
 * Task vn10: the fixed asset register and the prepaid and deferred schedules
 * read ledger dates as the days they are stored as, on a computer west of
 * UTC too. A ledger date is stored as midnight UTC; read in local time there
 * it is the day before, so the first of a month fell in the month before.
 *
 * The process's time zone is Los Angeles for this file's test, then put
 * back. A synthetic US company: equipment and a prepaid amount on 1
 * February; as at 31 January neither is there. All figures are made up.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-west-of-utc-01234';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

test('west of UTC: the first of a month is in its own month', async (t) => {
  const zone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  try {
    t.equal(
      new Date('2026-02-01T00:00:00.000Z').getDate(),
      31,
      'the time zone is west of UTC'
    );
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    let seq = 0;
    const read = async (tool: string, input: Record<string, unknown>) =>
      (await invokeAgentTool(fyo, tool, input)).result as Any;
    const write = (tool: string, input: Record<string, unknown>) =>
      read(tool, {
        idempotencyKey: `west-of-utc-${++seq}`,
        agentId: 'tz-agent',
        reason: 'time zone test',
        ...input,
      });
    const post = async (name: string) => {
      const req = await write('request_approval', {
        schemaName: 'JournalEntry',
        name,
      });
      await decideApproval(
        fyo,
        req.approval.id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'ok',
        },
        APPROVER_TOKEN
      );
      await write('submit_document', { schemaName: 'JournalEntry', name });
    };
    const je = async (date: string, lines: [string, number][]) => {
      const d = await write('create_draft_journal_entry', {
        date,
        lines: lines.map(([account, v]) => ({
          account,
          ...(v > 0 ? { debit: String(v) } : { credit: String(-v) }),
        })),
      });
      await post(d.name);
      return d.name as string;
    };
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'West Coast Test Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc('Account', {
        name: 'Prepaid Test',
        parentAccount: 'Current Assets',
        rootType: 'Asset',
        isGroup: false,
      })
      .sync();
    await je('2026-01-02', [
      ['Cash', 10000],
      ['Capital Stock', -10000],
    ]);
    const bought = await je('2026-02-01', [
      ['Office Equipments', 1200],
      ['Prepaid Test', 600],
      ['Cash', -1800],
    ]);
    const asset = {
      name: 'Desk',
      inServiceDate: '2026-01-15',
      cost: '1200',
      usefulLifeMonths: 12,
      assetAccount: 'Office Equipments',
      accumulatedDepreciationAccount: 'Accumulated Depreciation',
      depreciationExpenseAccount: 'Depreciation',
      openingAccumulatedDepreciation: '0',
      remainingLifeMonths: 12,
    };
    const refused = async (tool: string, input: Record<string, unknown>) => {
      try {
        await write(tool, input);
      } catch (err) {
        const d = (err as AgentToolError).details;
        return d?.assetCode ?? d?.allocationCode ?? String(err);
      }
      return 'accepted';
    };
    t.equal(
      await refused('create_fixed_asset', {
        ...asset,
        code: 'D0',
        openingDate: '2026-01-31',
      }),
      'OPENING_NOT_IN_LEDGER',
      'equipment of 1 February is not in the ledger at 31 January'
    );
    t.equal(
      await refused('create_allocation_schedule', {
        code: 'S0',
        kind: 'Prepaid Expense',
        balanceAccount: 'Prepaid Test',
        targetAccount: 'Depreciation',
        openingDate: '2026-01-31',
        total: '600',
        months: 6,
      }),
      'OPENING_NOT_IN_LEDGER',
      'nor the prepaid amount'
    );
    await write('create_allocation_schedule', {
      code: 'S1',
      kind: 'Prepaid Expense',
      sourceType: 'JournalEntry',
      sourceName: bought,
      balanceAccount: 'Prepaid Test',
      targetAccount: 'Depreciation',
      months: 6,
      startMonth: '2026-02',
    });
    t.deepEqual(
      [
        (await read('get_allocation_schedules', { asOf: '2026-01-31' }))
          .schedules.length,
        (await read('get_allocation_schedules', { asOf: '2026-02-28' })).ties,
      ],
      [0, true],
      'the schedule starts with its source, on 1 February, and ties'
    );
  } finally {
    await fyo.close();
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
