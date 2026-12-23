/**
 * Prepaid expense and deferred revenue schedules (#38) through the agent
 * tools and approvals, on two synthetic companies:
 * - Vietnam (TT133, VND): two prepaid costs on 242 spread to 6422: a
 *   12-month subscription (12,000,000) and a 3-month one (10,000,000:
 *   3,333,333 a month, the last 3,333,334); monthly drafts, a second run
 *   drafting nothing; the remaining balances tie to 242; the source cannot
 *   be cancelled while its allocations are posted; refusals; the cash flow
 *   (#28) brings the allocations back through 242's working capital line.
 * - the United States: a year's service paid in advance (1,200) on
 *   Deferred Revenue, 100 a month to Sales; the remaining ties; the cash
 *   flow shows the 1,200 received in operating.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { postingContent } from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { moneyToString } from '../money';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-allocations-01234';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function harness(fyo: Fyo, prefix: string) {
  let seq = 0;
  const who = { agentId: 'al-agent', reason: 'allocation test' };
  const read = async (tool: string, input: Record<string, unknown>) => {
    try {
      return (await invokeAgentTool(fyo, tool, input)).result as Any;
    } catch (err) {
      if (err instanceof AgentToolError) err.message = `${tool}: ${err.message}`;
      throw err;
    }
  };
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, { idempotencyKey: `${prefix}-${tool}-${++seq}`, ...who, ...input });
  const refused = async (tool: string, input: Record<string, unknown>) => {
    try {
      await write(tool, input);
    } catch (err) {
      return err as AgentToolError;
    }
    throw new Error(`${tool} was not refused`);
  };
  const approve = async (name: string, action?: string) => {
    const req = await write('request_approval', { schemaName: 'JournalEntry', name, ...(action ? { action } : {}) });
    await decideApproval(
      fyo,
      req.approval.id,
      { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
      APPROVER_TOKEN
    );
  };
  const post = async (name: string) => {
    await approve(name);
    return write('submit_document', { schemaName: 'JournalEntry', name });
  };
  const je = async (date: string, lines: Any[]) => {
    const d = await write('create_draft_journal_entry', { date, lines });
    await post(d.name);
    return d.name as string;
  };
  const rowsOf = async (name: string) => {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[];
    const out: Record<string, string> = {};
    for (const r of rows) {
      const net = fyo.pesa(String(r.debit)).sub(fyo.pesa(String(r.credit)));
      out[r.account] = moneyToString(out[r.account] ? fyo.pesa(out[r.account]).add(net) : net);
    }
    return out;
  };
  return { read, write, refused, approve, post, je, rowsOf };
}

const find = (o: Any, line: string): Any => {
  if (!o || typeof o !== 'object') return null;
  if (o.line === line) return o;
  for (const v of Object.values(o)) {
    const f = find(v, line);
    if (f) return f;
  }
  return null;
};

/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, approve, post, je, rowsOf } = harness(fyo, 'al-vn');
  const code = new Map<string, string>();
  const acc = (c: string) => code.get(c)!;
  const src: Record<string, string> = {};

  test('Vietnam: setup, two prepaid costs on 242', async () => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty TNHH Phân Bổ Thử',
      currency: 'VND',
      chartOfAccounts: VN_CHART,
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    for (const r of (await fyo.db.getAllRaw('Account', { fields: ['name', 'accountNumber'] })) as Any[]) {
      if (r.accountNumber) code.set(r.accountNumber, r.name);
    }
    const bank = await createSubAccount(fyo, { parent: '1121', code: '1121-08', name: 'Ngân hàng Phân Bổ (VND)' });
    code.set('1121-08', bank.name);
    await je('2026-01-02', [
      { account: acc('1121-08'), debit: '100000000' },
      { account: acc('4111'), credit: '100000000' },
    ]);
    src.year = await je('2026-03-05', [
      { account: acc('242'), debit: '12000000' },
      { account: acc('1121-08'), credit: '12000000' },
    ]);
    src.quarter = await je('2026-03-20', [
      { account: acc('242'), debit: '10000000' },
      { account: acc('1121-08'), credit: '10000000' },
    ]);
  });

  test('Vietnam: refusals', async (t) => {
    const base = {
      kind: 'Prepaid Expense', sourceType: 'JournalEntry', sourceName: src.year,
      balanceAccount: '242', targetAccount: '6422', months: 12,
    };
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X1', total: '13000000' })).code, 'VALIDATION_ERROR', 'a total above what the source put on 242: refused');
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X2', targetAccount: '511' })).code, 'VALIDATION_ERROR', 'a prepaid expense to an income account: refused');
    t.equal((await refused('create_allocation_schedule', { ...base, code: 'X3', balanceAccount: '1121-08' })).code, 'VALIDATION_ERROR', 'the source posted nothing to that account: refused');
  });

  test('Vietnam: the schedules; March, April, May; rounding in the last month', async (t) => {
    const year = await write('create_allocation_schedule', {
      code: 'PB-2026-01', kind: 'Prepaid Expense', sourceType: 'JournalEntry', sourceName: src.year,
      balanceAccount: '242', targetAccount: '6422', months: 12,
    });
    t.deepEqual([year.total, year.startMonth, year.monthly], ['12000000.00', '2026-03', '1000000.00'], 'the total from the source, its month, 1,000,000 a month');
    const quarter = await write('create_allocation_schedule', {
      code: 'PB-2026-02', kind: 'Prepaid Expense', sourceType: 'JournalEntry', sourceName: src.quarter,
      balanceAccount: '242', targetAccount: '6422', months: 3,
    });
    t.equal(quarter.monthly, '3333333.00', '10,000,000 / 3 rounded: 3,333,333');

    const amounts: Record<string, string[]> = {};
    for (const month of ['2026-03', '2026-04', '2026-05', '2026-06']) {
      const settings = fyo.singles.AccountingSettings as Any;
      const country = settings.country;
      if (month === '2026-04') settings.country = 'Poland';
      let out: Any;
      try {
        out = await write('create_draft_allocations', { month });
      } finally {
        settings.country = country;
      }
      if (month === '2026-04') {
        const polish = await fyo.doc.getDoc('JournalEntry', out.journalEntry.name);
        t.ok(
          String(polish.userRemark).includes('2026') &&
            String(polish.remarkEn).startsWith('Allocations for 2026-04') &&
            polish.userRemark !== polish.remarkEn,
          `Polish allocation draft keeps its English copy: ${polish.userRemark} / ${polish.remarkEn}`
        );
      }
      if (month === '2026-03') {
        const remark = await fyo.doc.getDoc('JournalEntry', out.journalEntry.name);
        t.ok(
          String(remark.userRemark).includes('03') &&
            String(remark.remarkEn).startsWith('Allocations for 2026-03') &&
            remark.userRemark !== remark.remarkEn,
          `Vietnamese allocation draft keeps its English copy: ${remark.userRemark} / ${remark.remarkEn}`
        );
      }
      amounts[month] = (out.lines as Any[]).map((l) => `${l.schedule} ${l.amount}`);
      if (month === '2026-03') {
        t.equal((await write('create_draft_allocations', { month })).journalEntry, null, 'March again, the draft not posted yet: nothing new');
      }
      await post(out.journalEntry.name);
      if (month === '2026-03') {
        t.deepEqual(await rowsOf(out.journalEntry.name), { [acc('6422')]: '4333333.00', [acc('242')]: '-4333333.00' }, 'posted: Nợ 6422 / Có 242');
        t.equal((await write('create_draft_allocations', { month })).journalEntry, null, 'March again, posted: nothing new');
      }
    }
    t.deepEqual(
      amounts,
      {
        '2026-03': ['PB-2026-01 1000000.00', 'PB-2026-02 3333333.00'],
        '2026-04': ['PB-2026-01 1000000.00', 'PB-2026-02 3333333.00'],
        '2026-05': ['PB-2026-01 1000000.00', 'PB-2026-02 3333334.00'],
        '2026-06': ['PB-2026-01 1000000.00'],
      },
      'the 3-month schedule ends in May with the rest (3,333,334); June: the year only'
    );
    const states = await read('get_allocation_schedules', { asOf: '2026-06-30' });
    t.deepEqual(
      (states.schedules as Any[]).map((s) => [s.schedule, s.posted, s.remaining]),
      [
        ['PB-2026-01', '4000000.00', '8000000.00'],
        ['PB-2026-02', '10000000.00', '0.00'],
      ],
      'posted and remaining at 30 June'
    );
    t.deepEqual([states.ledger[0].ledger, states.ledger[0].remaining, states.ties], ['8000000.00', '8000000.00', true], "242's balance = the schedules' remaining");
  });

  test('Vietnam: the cash flow (#28): the allocations come back through 242', async (t) => {
    const cf = await read('get_cash_flow_statement', { fromDate: '2026-03-01', toDate: '2026-06-30', periodicity: 'yearly' });
    t.deepEqual([cf.operating.netProfit.total, cf.operating.total.total], ['-14000000.00', '-22000000.00'], 'operating: the profit after 14,000,000 allocated; in all, the 22,000,000 paid');
    t.equal(find(cf.operating, 'prepaid')?.total, '-8000000.00', "operating, prepaid expenses: 242's net increase, 22,000,000 paid less 14,000,000 allocated");
    t.ok(cf.reconciles, 'reconciles');
  });

  test('Vietnam: the source cannot be cancelled while its allocations are posted', async (t) => {
    // Issue 328: when it is asked for, too.
    for (const err of [
      await refused('request_approval', { schemaName: 'JournalEntry', name: src.quarter, action: 'cancel' }),
      await refused('cancel_document', { schemaName: 'JournalEntry', name: src.quarter }),
    ])
      t.ok(/PB-2026-02/.test(err.message) && /cancel them first/.test(err.message), `refused, naming the schedule (${err.code})`);
  });

  test('cleanup: Vietnam', async () => {
    await fyo.close();
  });
}

/* ================================================================== */
{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const { read, write, refused, post, je, rowsOf } = harness(fyo, 'al-us');

  test('United States: a year paid in advance, 100 a month to Sales', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, { country: 'United States', companyName: 'Wrenfield Subscriptions Co', fiscalYearStart: '2026-01-01' });
    await setupInstance(':memory:', options, fyo);
    const rootType = await fyo.getValue('Account', 'Current Liabilities', 'rootType');
    await fyo.doc.getNewDoc('Account', { name: 'Deferred Revenue', parentAccount: 'Current Liabilities', rootType, isGroup: false }).sync();
    const source = await je('2026-01-15', [
      { account: 'Cash', debit: '1200' },
      { account: 'Deferred Revenue', credit: '1200' },
    ]);
    const sch = await write('create_allocation_schedule', {
      code: 'DR-2026-01', kind: 'Deferred Revenue', sourceType: 'JournalEntry', sourceName: source,
      balanceAccount: 'Deferred Revenue', targetAccount: 'Sales', months: 12,
    });
    t.deepEqual([sch.total, sch.monthly], ['1200.00', '100.00'], '1,200 over 12 months');
    const jan = await write('create_draft_allocations', { month: '2026-01' });
    await post(jan.journalEntry.name);
    t.deepEqual(await rowsOf(jan.journalEntry.name), { 'Deferred Revenue': '100.00', Sales: '-100.00' }, 'January: Dr Deferred Revenue / Cr Sales 100');
    const states = await read('get_allocation_schedules', { asOf: '2026-01-31' });
    t.deepEqual([states.schedules[0].remaining, states.ledger[0].ledger, states.ties], ['1100.00', '1100.00', true], 'remaining 1,100 = the Deferred Revenue balance');
    const cf = await read('get_cash_flow_statement', { fromDate: '2026-01-01', toDate: '2026-01-31', periodicity: 'yearly' });
    t.deepEqual(
      [cf.operating.netProfit.total, find(cf.operating, 'otherPayables')?.total, cf.operating.total.total, cf.reconciles],
      ['100.00', '1100.00', '1200.00', true],
      'the cash flow: profit 100, Deferred Revenue +1,100 in working capital, the 1,200 received in operating'
    );
  });

  test('United States: `allocationSchedule` is signed (verifier-2 r14)', async (t) => {
    const approve = async (name: string) => {
      const req = await write('request_approval', { schemaName: 'JournalEntry', name });
      await decideApproval(
        fyo,
        req.approval.id,
        { decision: 'approve', approverId: 'human-1', approverKind: 'human', reason: 'checked' },
        APPROVER_TOKEN
      );
      return req.approval;
    };
    const setLink = async (name: string, link: string | null) => {
      const doc = await fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true });
      await (doc.accounts as Any[])[0].set('allocationSchedule', link);
      await doc.sync();
      return doc;
    };
    const submit = async (name: string) =>
      (await refused('submit_document', { schemaName: 'JournalEntry', name })).code;
    const d = await write('create_draft_journal_entry', {
      date: '2026-06-30',
      lines: [
        { account: 'Deferred Revenue', debit: '1.00' },
        { account: 'Sales', credit: '1.00' },
      ],
    });
    const plain = await fyo.doc.getDoc('JournalEntry', d.name, { skipDocumentCache: true });
    t.ok(
      (postingContent(plain).accounts as Any[]).every((l) => !('allocationSchedule' in l)),
      'a line without it: no key in the content, so the hash of every other entry stays'
    );
    await approve(d.name);
    const linked = await setLink(d.name, 'DR-2026-01');
    t.ok(
      (postingContent(linked).accounts as Any[]).some((l) => l.allocationSchedule === 'DR-2026-01'),
      'with it: the content names it'
    );
    t.equal(await submit(d.name), 'APPROVAL_STALE', 'a line gaining `allocationSchedule` after approval: stale');
    await setLink(d.name, null); // back to what was approved: books nothing

    // Linked before its only approval, then unlinked. (Unlinking the first
    // draft would match its first approval again, which is right.)
    const e = await write('create_draft_journal_entry', {
      date: '2026-06-30',
      lines: [
        { account: 'Deferred Revenue', debit: '2.00' },
        { account: 'Sales', credit: '2.00' },
      ],
    });
    await setLink(e.name, 'DR-2026-01');
    const signed = await approve(e.name);
    t.ok(JSON.stringify(signed.snapshot ?? {}).includes('"allocationSchedule":"DR-2026-01"'), 'the approval signs it');
    await setLink(e.name, null);
    t.equal(await submit(e.name), 'APPROVAL_STALE', 'a line losing `allocationSchedule` after approval: stale');
  });

  test('cleanup: United States', async () => {
    await fyo.close();
  });
}
