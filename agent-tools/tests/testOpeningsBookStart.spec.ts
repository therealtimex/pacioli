/**
 * Task vn10 (#108, #110): books that open on a fiscal year's first day with
 * an Opening Entry (the way a company moves to Pacioli), then bring in the
 * fixed assets and the prepaid and deferred schedules that entry holds. An
 * opening date is a month's last day, so it is the day before the entry.
 *
 * On the United States, India and Vietnam (TT133):
 * - an asset and a prepaid schedule are brought in as at the day before;
 *   more than the opening entry holds is refused;
 * - every Opening Entry of the books' first day counts (an opening split in
 *   two), not another entry of that day, not an Opening Entry dated later;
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
  const openings: string[] = [];
  const je = async (date: string, lines: [string, number][], type?: string) => {
    const d = await write('create_draft_journal_entry', {
      date,
      ...(type ? { entryType: type } : {}),
      // Task vn12: a second one names every live one.
      ...(type && openings.length ? { besideOpening: [...openings] } : {}),
      lines: lines.map(([account, v]) => ({
        account,
        ...(v > 0 ? { debit: String(v) } : { credit: String(-v) }),
      })),
    });
    if (type) openings.push(d.name as string);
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
    // The same day: a purchase, and the rest of the opening in a second entry.
    await je(c.start, [
      [c.cost, 5000],
      [c.prepaid, 700],
      [c.cash, -5700],
    ]);
    await je(
      c.start,
      [
        [c.cost, 900],
        [c.prepaid, 60],
        [c.capital, -960],
      ],
      'Opening Entry'
    );
    // An opening entry dated the next day: a movement, not the opening.
    await je(
      `${c.start.slice(0, 8)}02`,
      [
        [c.cost, 300],
        [c.prepaid, 40],
        [c.capital, -340],
      ],
      'Opening Entry'
    );
    t.equal(
      await fyo.db.count('JournalEntry', { filters: { submitted: true } }),
      4,
      'four entries posted'
    );
  });

  test(`${c.country}: more than that entry holds is refused`, async (t) => {
    t.equal(
      await refused('create_fixed_asset', asset('X1', { cost: '36901' })),
      HELD,
      'a cost of 36,901: neither the purchase nor the later opening entry counts'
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
        prepaid('X3', { total: '6061' })
      ),
      HELD,
      'a prepaid balance of 6,061'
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

  test(`${c.country}: in service on the books’ first day, as at the month end first: refused too`, async (t) => {
    await write(
      'create_fixed_asset',
      asset('FIRST-DAY', {
        inServiceDate: c.start,
        openingDate: c.monthEnd,
        openingAccumulatedDepreciation: '0',
      })
    );
    t.equal(
      await refused(
        'create_fixed_asset',
        asset('EVE-2', { openingAccumulatedDepreciation: '0' })
      ),
      HELD,
      'the same balance a second time (verifier v1 S2)'
    );
    await fyo.db.delete('FixedAsset', 'FIRST-DAY');
    // The first day's purchase of 5,000 is another asset: both stand.
    await write(
      'create_fixed_asset',
      asset('BOUGHT', {
        inServiceDate: `${c.start.slice(0, 8)}20`,
        openingDate: c.monthEnd,
        cost: '5000',
        openingAccumulatedDepreciation: '0',
      })
    );
    t.equal(
      await refused('create_fixed_asset', asset('EVE-3')),
      'accepted',
      'an asset bought in the month, as at its end, takes nothing from it'
    );
    await fyo.db.delete('FixedAsset', 'EVE-3');
    await fyo.db.delete('FixedAsset', 'BOUGHT');
  });

  test(`${c.country}: brought in as at ${c.eve}; nothing twice`, async (t) => {
    const before = await fyo.db.count('AccountingLedgerEntry');
    const second = { cost: '900', openingAccumulatedDepreciation: '0' };
    const a = await write('create_fixed_asset', asset('A1'));
    t.equal(Number(a.netBookValue), 21600, 'the asset: 36,000 − 14,400');
    const p = await write('create_allocation_schedule', prepaid('P1'));
    t.equal(Number(p.remaining), 6000, 'the prepaid balance: 6,000');
    t.equal(p.startMonth, c.months[0], 'from the first month');
    await write('create_fixed_asset', asset('B1', second));
    await write('create_allocation_schedule', prepaid('Q1', { total: '60' }));
    t.equal(
      await refused('create_fixed_asset', asset('B2', second)),
      HELD,
      'the second entry’s asset: once, not twice'
    );
    t.equal(
      await refused(
        'create_allocation_schedule',
        prepaid('Q2', { total: '60' })
      ),
      HELD,
      'and its prepaid balance'
    );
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
        [
          ['A1', 600],
          ['B1', 25],
        ],
        `${month}: 21,600 ÷ 36 and 900 ÷ 36`
      );
      await post(d.journalEntry.name);
      const a = await write('create_draft_allocations', { month });
      t.deepEqual(
        a.lines.map((l: Any) => [l.schedule, Number(l.amount)]),
        [
          ['P1', 1000],
          ['Q1', 10],
        ],
        `${month}: 6,000 ÷ 6 and 60 ÷ 6`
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
