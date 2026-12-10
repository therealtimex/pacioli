/**
 * #35 meets #28 and #29 (Spike 08 core r4): a year closed with
 * create_draft_closing_entries, approved and posted, read back through
 * get_changes_in_equity, get_cash_flow_statement, get_profit_and_loss and
 * get_balance_sheet. On a synthetic TT133 company (to 911, then 4212) and a
 * US one (to Retained Earnings):
 *
 * - the statement of changes in equity lists the closing entries and moves
 *   the year's profit from the profit not yet closed into retained earnings;
 * - the cash flow's net profit is still the year's profit and equals
 *   get_profit_and_loss, which leaves closing entries out;
 * - the balance sheet balances, and its equity is the statement's closing.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-closestmt-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'close-statements-agent',
      reason: 'closing meets the statements',
      ...input,
    });
  const post = async (names: string[]) => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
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
    const out = await write('submit_batch', { batchId: req.batch.id });
    if (out.posted !== names.length) {
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
    }
  };
  const je = async (date: string, ref: string, lines: Any[]) =>
    (
      await write('create_draft_journal_entry', {
        date,
        referenceNumber: ref,
        userRemark: `synthetic ${ref}`,
        lines,
      })
    ).name as string;
  return { read, write, post, je };
}

interface Case {
  label: string;
  fyo: Fyo;
  setup: () => Promise<void>;
  from: string;
  to: string;
  /** The year's entries: [date, ref, lines]. */
  year: (a: (code: string) => string) => [string, string, Any[]][];
  retained: (a: (code: string) => string) => string;
  closingDrafts: number;
  profit: string;
}

const vn = getTestFyo({ postingGate: approvalsPostingGate });
const us = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });

const CASES: Case[] = [
  {
    label: 'TT133',
    fyo: vn,
    setup: async () => undefined,
    from: '2026-01-01',
    to: '2026-12-31',
    year: () => [
      [
        '2026-01-05',
        'GOP-VON',
        [
          { account: '1111', debit: '200000000' },
          { account: '4111', credit: '200000000' },
        ],
      ],
      [
        '2026-03-10',
        'BAN-HANG',
        [
          { account: '1111', debit: '60000000' },
          { account: '5111', credit: '60000000' },
        ],
      ],
      [
        '2026-05-20',
        'DICH-VU',
        [
          { account: '1111', debit: '15000000' },
          { account: '5113-05', credit: '15000000' },
        ],
      ],
      [
        '2026-06-30',
        'GIA-VON',
        [
          { account: '632', debit: '35000000' },
          { account: '1561', credit: '35000000' },
        ],
      ],
      [
        '2026-09-15',
        'CHI-PHI',
        [
          { account: '64227', debit: '8000000' },
          { account: '1111', credit: '8000000' },
        ],
      ],
      [
        '2026-12-31',
        'THUE-TNDN',
        [
          { account: '821', debit: '6400000' },
          { account: '3334', credit: '6400000' },
        ],
      ],
    ],
    retained: (a) => a('4212'),
    closingDrafts: 4, // core r100: and the year start
    profit: '25600000.00',
  },
  {
    label: 'United States',
    fyo: us,
    setup: async () => {
      const options = await resolveSetupWizardOptions(us, {
        country: 'United States',
        companyName: 'Closing Statements Co',
        fiscalYearStart: '2026-01-01',
      });
      await setupInstance(':memory:', options, us);
    },
    from: '2026-01-01',
    to: '2026-12-31',
    year: () => [
      [
        '2026-01-05',
        'CONTRIB',
        [
          { account: 'Cash', debit: '50000' },
          { account: 'Capital Stock', credit: '50000' },
        ],
      ],
      [
        '2026-04-10',
        'SALE',
        [
          { account: 'Cash', debit: '18000' },
          { account: 'Sales', credit: '18000' },
        ],
      ],
      [
        '2026-08-12',
        'COST',
        [
          { account: 'Cost of Goods Sold', debit: '7500' },
          { account: 'Cash', credit: '7500' },
        ],
      ],
    ],
    retained: () => 'Retained Earnings',
    closingDrafts: 1,
    profit: '10500.00',
  },
];

for (const c of CASES) {
  const H = helpers(c.fyo, c.label.slice(0, 2));
  const code = (x: string) => (c.label === 'TT133' ? accountName(x) : x);
  let drafts: string[] = [];
  let inYear: string[] = [];

  test(`${c.label}: a year, closed and posted`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    await c.setup();
    const names = [];
    for (const [date, ref, lines] of c.year(code)) {
      names.push(await H.je(date, ref, lines));
    }
    await H.post(names);
    const out = await H.write('create_draft_closing_entries', { toDate: c.to });
    drafts = out.drafts.map((d: Any) => d.name);
    // core r100: a VN close also drafts the year start, dated the next
    // fiscal year's first day: posted with them, outside this year's reads.
    inYear = (out.entries as Any[])
      .filter((e) => e.purpose !== 'yearStart')
      .map((e) => e.journalEntry.name as string);
    t.deepEqual(
      [out.profit, drafts.length, out.retainedEarningsAccount],
      [c.profit, c.closingDrafts, c.retained(code)],
      `${drafts.length} closing draft(s), profit ${c.profit}, to ${c.retained(
        code
      )}`
    );
    await H.post(drafts);
    t.pass('approved and posted');
  });

  test(`${c.label}: changes in equity list the closing entries and move the profit`, async (t) => {
    const ce = await H.read('get_changes_in_equity', {
      fromDate: c.from,
      toDate: c.to,
    });
    t.deepEqual(
      (ce.closingEntries as Any[]).map((e) => [e.name, e.recognisedBy]).sort(),
      inYear.map((d) => [d, 'entryType']).sort(),
      'the closing entries, recognised by their type'
    );
    const row = (key: string) => (ce.rows as Any[]).find((r) => r.row === key);
    const neg = (v: string) => (v.startsWith('-') ? v.slice(1) : `-${v}`);
    t.equal(
      row('profit').total,
      c.profit,
      `profit for the year ${c.profit} (closing entries left out)`
    );
    t.deepEqual(
      [
        row('profitClosed').amounts.retainedEarnings,
        row('profitClosed').amounts.unclosedProfit,
        row('profitClosed').total,
      ],
      [c.profit, neg(c.profit), '0.00'],
      'profit closed: from the profit not yet closed into retained earnings'
    );
    t.deepEqual(
      [
        row('closing').amounts.retainedEarnings,
        row('closing').amounts.unclosedProfit,
      ],
      [c.profit, '0.00'],
      'at the year end: in retained earnings, none unclosed'
    );
    const re = (ce.accounts as Any[]).find(
      (a) => a.account === c.retained(code)
    );
    t.deepEqual(
      [re?.component, re?.profitClosed, re?.closing],
      ['retainedEarnings', c.profit, c.profit],
      `${c.retained(code)} takes it`
    );
    const bs = await H.read('get_balance_sheet', { date: c.to });
    t.deepEqual(
      [bs.balanced, bs.equity.total, bs.equity.profitForPeriod],
      [true, row('closing').total, '0.00'],
      "the balance sheet balances; its equity is the statement's closing"
    );
  });

  test(`${c.label}: the cash flow's net profit is still the year's`, async (t) => {
    const pl = await H.read('get_profit_and_loss', {
      fromDate: c.from,
      toDate: c.to,
      periodicity: 'yearly',
    });
    const cf = await H.read('get_cash_flow_statement', {
      fromDate: c.from,
      toDate: c.to,
      periodicity: 'yearly',
    });
    t.deepEqual(
      [cf.operating.netProfit.total, pl.netProfit.total, pl.closingEntries],
      [c.profit, c.profit, 'excluded'],
      `net profit ${c.profit} = get_profit_and_loss (closing entries left out)`
    );
    t.equal(
      cf.reconciles,
      true,
      'opening cash + net change = closing cash = the balance sheet'
    );
    t.deepEqual(
      (cf.basis.closingEntries as Any[]).map((e) => e.name).sort(),
      [...inYear].sort(),
      'it recognises the closing entries'
    );
  });
}

closeTestFyo(vn, __filename);
closeTestFyo(us, 'us.spec.ts');
