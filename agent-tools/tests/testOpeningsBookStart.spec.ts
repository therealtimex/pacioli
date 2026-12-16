/**
 * Task vn10 (#108, #110): books that open on a fiscal year's first day with
 * an Opening Entry (the way a company moves to Pacioli), then bring in the
 * fixed assets and the prepaid and deferred schedules that entry holds. An
 * opening date is a month's last day, so it is the day before the entry.
 *
 * On the United States, India and Vietnam (TT133):
 * - an asset and a prepaid schedule are brought in as at the day before;
 *   more than the opening entry holds is refused;
 * - only the Opening Entry that starts the books counts: not another entry
 *   of the same day, not a second Opening Entry;
 * - nothing is counted twice, whichever of the two dates comes first;
 * - the first depreciation and allocation are the first month's, once.
 *
 * All names and figures are made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-book-start-012345';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

interface Case {
  country: string;
  chart?: string;
  /** The books' first day, the day before it, and the first two months. */
  start: string;
  eve: string;
  months: [string, string];
  /** The second month's day before: the first month's last day. */
  monthEnd: string;
  cost: string;
  accumulated: string;
  expense: string;
  prepaid: string;
  cash: string;
  capital: string;
}

const CASES: Case[] = [
  {
    country: 'United States',
    start: '2026-01-01',
    eve: '2025-12-31',
    months: ['2026-01', '2026-02'],
    monthEnd: '2026-01-31',
    cost: 'Office Equipments',
    accumulated: 'Accumulated Depreciation',
    expense: 'Depreciation',
    prepaid: 'Prepaid Test',
    cash: 'Cash',
    capital: 'Capital Stock',
  },
  {
    country: 'India',
    start: '2026-04-01',
    eve: '2026-03-31',
    months: ['2026-04', '2026-05'],
    monthEnd: '2026-04-30',
    cost: 'Office Equipments',
    accumulated: 'Accumulated Depreciations',
    expense: 'Depreciation',
    prepaid: 'Prepaid Test',
    cash: 'Cash',
    capital: 'Shareholders Funds',
  },
  {
    country: 'Vietnam',
    chart: VN_CHART,
    start: '2026-01-01',
    eve: '2025-12-31',
    months: ['2026-01', '2026-02'],
    monthEnd: '2026-01-31',
    cost: '2111',
    accumulated: '2141',
    expense: '6422',
    prepaid: '242',
    cash: '1111',
    capital: '4111',
  },
];

for (const c of CASES) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `book-start-${++seq}`,
      agentId: 'bs-agent',
      reason: 'book start test',
      ...input,
    });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      const e = err as AgentToolError;
      return e.details?.assetCode ?? e.details?.allocationCode ?? e.message;
    }
    return 'accepted';
  };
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
  const je = async (date: string, lines: [string, number][], type?: string) => {
    const d = await write('create_draft_journal_entry', {
      date,
      ...(type ? { entryType: type } : {}),
      lines: lines.map(([account, v]) => ({
        account,
        ...(v > 0 ? { debit: String(v) } : { credit: String(-v) }),
      })),
    });
    await post(d.name);
  };
  const asset = (code: string, over: Record<string, unknown> = {}) => ({
    code,
    name: `Asset ${code}`,
    inServiceDate: '2024-01-01',
    cost: '36000',
    usefulLifeMonths: 60,
    assetAccount: c.cost,
    accumulatedDepreciationAccount: c.accumulated,
    depreciationExpenseAccount: c.expense,
    openingDate: c.eve,
    openingAccumulatedDepreciation: '14400',
    remainingLifeMonths: 36,
    ...over,
  });
  const prepaid = (code: string, over: Record<string, unknown> = {}) => ({
    code,
    kind: 'Prepaid Expense',
    balanceAccount: c.prepaid,
    targetAccount: c.expense,
    openingDate: c.eve,
    total: '6000',
    months: 6,
    ...over,
  });
  const HELD = 'OPENING_NOT_IN_LEDGER';

  test(`${c.country}: the books open with an Opening Entry on ${c.start}`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: c.country,
      companyName: 'Book Start Test Co',
      fiscalYearStart: c.start,
      ...(c.chart ? { chartOfAccounts: c.chart, currency: 'VND' } : {}),
    });
    await setupInstance(':memory:', options, fyo);
    if (c.prepaid === 'Prepaid Test')
      await fyo.doc
        .getNewDoc('Account', {
          name: c.prepaid,
          parentAccount: 'Current Assets',
          rootType: 'Asset',
          isGroup: false,
        })
        .sync();
    await je(
      c.start,
      [
        [c.cost, 36000],
        [c.accumulated, -14400],
        [c.prepaid, 6000],
        [c.cash, 100000],
        [c.capital, -127600],
      ],
      'Opening Entry'
    );
    // The same day: a purchase, and an opening entry brought in afterwards.
    await je(c.start, [
      [c.cost, 5000],
      [c.prepaid, 700],
      [c.cash, -5700],
    ]);
    await je(
      c.start,
      [
        [c.cost, 900],
        [c.prepaid, 80],
        [c.capital, -980],
      ],
      'Opening Entry'
    );
    t.equal(
      await fyo.db.count('JournalEntry', { filters: { submitted: true } }),
      3,
      'three entries posted on the first day'
    );
  });

  test(`${c.country}: more than that entry holds is refused`, async (t) => {
    t.equal(
      await refused('create_fixed_asset', asset('X1', { cost: '36001' })),
      HELD,
      'a cost of 36,001: neither the purchase nor the second opening entry counts'
    );
    t.equal(
      await refused(
        'create_fixed_asset',
        asset('X2', { openingAccumulatedDepreciation: '14401' })
      ),
      HELD,
      'accumulated depreciation of 14,401'
    );
    t.equal(
      await refused(
        'create_allocation_schedule',
        prepaid('X3', { total: '6001' })
      ),
      HELD,
      'a prepaid balance of 6,001'
    );
    const earlier = new Date(`${c.eve.slice(0, 8)}01T00:00:00Z`);
    earlier.setUTCDate(0);
    t.equal(
      await refused(
        'create_fixed_asset',
        asset('X4', { openingDate: earlier.toISOString().slice(0, 10) })
      ),
      HELD,
      'a month earlier than the day before: the ledger holds nothing'
    );
  });

  test(`${c.country}: the later date first, then the day before: refused`, async (t) => {
    // As at the first month's end the ledger holds everything of the day.
    await write(
      'create_fixed_asset',
      asset('LATE', {
        openingDate: c.monthEnd,
        cost: '30000',
        openingAccumulatedDepreciation: '12000',
        remainingLifeMonths: 35,
      })
    );
    t.equal(
      await refused('create_fixed_asset', asset('EVE')),
      HELD,
      'the same balance a second time, as at the day before'
    );
    await write(
      'create_allocation_schedule',
      prepaid('P-LATE', { openingDate: c.monthEnd, total: '5000', months: 5 })
    );
    t.equal(
      await refused('create_allocation_schedule', prepaid('P-EVE')),
      HELD,
      'and the prepaid balance'
    );
    await fyo.db.delete('FixedAsset', 'LATE');
    await fyo.db.delete('AllocationSchedule', 'P-LATE');
  });

  test(`${c.country}: brought in as at ${c.eve}; nothing twice`, async (t) => {
    const before = await fyo.db.count('AccountingLedgerEntry');
    const a = await write('create_fixed_asset', asset('A1'));
    t.equal(Number(a.netBookValue), 21600, 'the asset: 36,000 − 14,400');
    const p = await write('create_allocation_schedule', prepaid('P1'));
    t.equal(Number(p.remaining), 6000, 'the prepaid balance: 6,000');
    t.equal(p.startMonth, c.months[0], 'from the first month');
    t.equal(
      await fyo.db.count('AccountingLedgerEntry'),
      before,
      'nothing posted'
    );
    const reg = await read('get_fixed_asset_register', { asOf: c.eve });
    const sch = await read('get_allocation_schedules', { asOf: c.eve });
    t.deepEqual(
      [reg.ledger.ties, sch.ties],
      [true, true],
      'the register and the schedules tie as at that day'
    );
    t.equal(
      await refused(
        'create_fixed_asset',
        asset('A2', { cost: '1', openingAccumulatedDepreciation: '0' })
      ),
      HELD,
      'another on the same day before'
    );
    t.equal(
      await refused(
        'create_fixed_asset',
        asset('A3', { openingDate: c.monthEnd, remainingLifeMonths: 35 })
      ),
      HELD,
      'the same balance as at the first month’s end'
    );
    t.equal(
      await refused(
        'create_allocation_schedule',
        prepaid('P2', { openingDate: c.monthEnd, total: '5000', months: 5 })
      ),
      HELD,
      'and the prepaid balance as at the first month’s end'
    );
  });

  test(`${c.country}: the first month is charged once`, async (t) => {
    for (const month of c.months) {
      const d = await write('create_draft_depreciation', { month });
      t.deepEqual(
        d.lines.map((l: Any) => [l.asset, Number(l.amount)]),
        [['A1', 600]],
        `${month}: 21,600 ÷ 36`
      );
      await post(d.journalEntry.name);
      const a = await write('create_draft_allocations', { month });
      t.deepEqual(
        a.lines.map((l: Any) => [l.schedule, Number(l.amount)]),
        [['P1', 1000]],
        `${month}: 6,000 ÷ 6`
      );
      await post(a.journalEntry.name);
      t.deepEqual(
        [
          (await write('create_draft_depreciation', { month })).journalEntry,
          (await write('create_draft_allocations', { month })).journalEntry,
        ],
        [null, null],
        `${month} again: nothing`
      );
    }
  });

  test(`cleanup: ${c.country} book start`, async () => {
    await fyo.close();
  });
}
