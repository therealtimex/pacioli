/**
 * Issue 234 round 3 (RFC research/advisory/10 I6, §5, §7 R3; plan
 * team/task/fp3/plan.md; lead's OK and A4 answer team/task/fp3/LEAD-OK.md):
 * compare a what-if copy, promote it to a draft budget, and keep the copy
 * as the draft's evidence.
 *
 * A synthetic US company, calendar fiscal year 2026; every name and figure
 * is made up (rule 9).
 *   Books, approved and posted:
 *     2026-01-15  Dr Cash 1,000.00 / Cr Plan Sales 1,000.00 (centre Shop)
 *     2026-01-20  Dr Plan Rent 300.00 / Cr Cash 300.00
 *   Copies "plan" and "base" are made; then Plan Rent is disabled in the
 *   books (set directly: the tool refuses an account with a balance).
 *   Simulated in "plan":
 *     2026-03-10  Dr Plan Wages 450.25 (project Fair 2026) / Cr Cash
 *     2026-04-05  Dr Plan Equipment 2,000.00 / Cr Cash
 *     2026-05-01  Dr Plan Wages 100.00 / Cr Cash; 2026-05-20 the reverse
 *                 (May's wages net to exactly 0)
 */
import BetterSqlite3 from 'better-sqlite3';
import { createHash } from 'crypto';
import fs from 'fs';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { withWhatIfCall } from 'models/whatif/trace';
import os from 'os';
import path from 'path';
import { openCompanyFyo } from 'server/core';
import { openWhatIfFyo } from 'server/whatif/open';
import test from 'tape';
import { decideApproval } from '../../agent-tools/approvals';
import {
  actualsOf,
  loadAccounts,
  monthsOf,
  movementsOf,
} from '../../agent-tools/budgets/budgets';
import { handleAgentToolsRequest } from '../../agent-tools/http';
import { invokeAgentTool, invokeWhatIfForTest } from '../../agent-tools/invoke';
import { AGENT_TOOLS } from '../../agent-tools/registry';
import { AgentCallStore } from '../../agent-tools/store';
import {
  promoteWhatIfTool,
  WHATIF_PLAN_TOOLS,
} from '../../agent-tools/tools/whatifPlan';
import { COPY_FILE } from '../../agent-tools/whatif/builder';
import { copyHolds } from '../../agent-tools/whatif/holds';
import {
  createCopy,
  expireCopies,
  READ_FOLDER,
  registryHooks,
  sweepSnapshots,
} from '../../agent-tools/whatif/registry';
import { setWhatIfOpener } from '../../agent-tools/whatif/session';
import {
  snapshotHooks,
  withCopySnapshot,
} from '../../agent-tools/whatif/snapshot';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatif234p-'));
const dbPath = path.join(tmp, 'pacioli.books.db');
const root = path.join(tmp, 'whatif');
const planFile = path.join(root, 'plan', COPY_FILE);
const baseFile = path.join(root, 'base', COPY_FILE);
const readDir = path.join(root, READ_FOLDER);
const OWNER = 'whatif-promote-owner-token-abcdefghijklmnopqrstuvwxyz';
const oldOwner = process.env.PACIOLI_APPROVER_TOKEN;
let books: Fyo;
let seq = 0;
const acc: Record<string, string> = {};
let draftA: Any;

const person = {
  decision: 'approve' as const,
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'checked (synthetic)',
};
const delegate = {
  ...person,
  approverId: 'Delegate (synthetic)',
  approverKind: 'delegate' as const,
};

const sha = (file: string) =>
  createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const who = () => ({
  idempotencyKey: `promote-234-${++seq}`,
  agentId: 'promote-234-agent',
  reason: 'what-if promote test',
});
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(books, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, { ...who(), ...input });
const hidden = async (tool: string, input: Record<string, unknown>) =>
  (await invokeWhatIfForTest(books, tool, input)).result as Any;
const hiddenWrite = (tool: string, input: Record<string, unknown>) =>
  hidden(tool, { ...who(), ...input });
async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
}
const reasonOf = (e: Any) => e?.details?.reason ?? e?.code ?? null;

/** Every table's rows, as sorted JSON, read-only. */
function tables(file: string): Map<string, string[]> {
  const db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
  try {
    const names = (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    return new Map(
      names.map((n) => [
        n,
        (db.prepare(`SELECT * FROM "${n.replace(/"/g, '""')}"`).all() as Any[])
          .map((r) => JSON.stringify(r))
          .sort(),
      ])
    );
  } finally {
    db.close();
  }
}
/** Rows added and removed, per table. */
function tableDiff(a: Map<string, string[]>, b: Map<string, string[]>) {
  const out: Record<string, { added: Any[]; removed: Any[] }> = {};
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    const x = new Set(a.get(name) ?? []);
    const y = new Set(b.get(name) ?? []);
    const added = [...y].filter((r) => !x.has(r)).map((r) => JSON.parse(r));
    const removed = [...x].filter((r) => !y.has(r)).map((r) => JSON.parse(r));
    if (added.length || removed.length) out[name] = { added, removed };
  }
  return out;
}
const readLeft = () => (fs.existsSync(readDir) ? fs.readdirSync(readDir) : []);

async function postBooks(lines: Any[], date: string) {
  const draft = await write('create_draft_journal_entry', {
    date,
    userRemark: 'synthetic books entry',
    lines,
  });
  const asked = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
  await decideApproval(books, asked.approval.id, person, OWNER);
  await write('submit_document', {
    schemaName: 'JournalEntry',
    name: draft.name,
  });
}
const simulate = (copyId: string, date: string, lines: Any[]) =>
  hiddenWrite('post_whatif_entry', {
    copyId,
    date,
    userRemark: 'synthetic plan',
    lines,
  });

test('setup: books, two copies, simulated entries in one', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  books = await openCompanyFyo(dbPath, {
    companyName: 'Promote Sample Co',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as never);
  setWhatIfOpener(openWhatIfFyo);
  const all = (await books.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  const group = (rootType: string) =>
    all.find((x) => x.rootType === rootType && Number(x.isGroup)).name;
  acc.cash = all.find(
    (x) => !Number(x.isGroup) && x.accountType === 'Cash'
  ).name;
  for (const [key, name, rootType] of [
    ['sales', 'Plan Sales', 'Income'],
    ['wages', 'Plan Wages', 'Expense'],
    ['rent', 'Plan Rent', 'Expense'],
    ['equipment', 'Plan Equipment', 'Asset'],
  ]) {
    await write('create_account', {
      name,
      parentAccount: group(rootType),
      isGroup: false,
    });
    acc[key] = name;
  }
  await write('create_cost_center', { name: 'Shop' });
  await write('create_project', { name: 'Fair 2026' });
  await postBooks(
    [
      { account: acc.cash, debit: '1000' },
      { account: acc.sales, credit: '1000', costCenter: 'Shop' },
    ],
    '2026-01-15'
  );
  await postBooks(
    [
      { account: acc.rent, debit: '300' },
      { account: acc.cash, credit: '300' },
    ],
    '2026-01-20'
  );
  for (const id of ['plan', 'base'])
    await createCopy(books, 'main', {
      id,
      name: `Synthetic ${id}`,
      createdBy: 'promote-234-agent',
      reason: 'promote test',
      callKey: `promote-234-copy-${id}`,
    });
  // set_account_disabled refuses an account with a balance; the row is set
  // directly, as books where the account was disabled after its balance
  // moved would read.
  await books.db.update('Account', { name: acc.rent, disabled: true });
  await simulate('plan', '2026-03-10', [
    { account: acc.wages, debit: '450.25', project: 'Fair 2026' },
    { account: acc.cash, credit: '450.25' },
  ]);
  await simulate('plan', '2026-04-05', [
    { account: acc.equipment, debit: '2000' },
    { account: acc.cash, credit: '2000' },
  ]);
  await simulate('plan', '2026-05-01', [
    { account: acc.wages, debit: '100' },
    { account: acc.cash, credit: '100' },
  ]);
  await simulate('plan', '2026-05-20', [
    { account: acc.cash, debit: '100' },
    { account: acc.wages, credit: '100' },
  ]);
  t.ok(fs.existsSync(planFile) && fs.existsSync(baseFile), 'two copies');
  t.end();
});

test('the movement rule is one: actualsOf is movementsOf keyed by account', async (t) => {
  const accounts = await loadAccounts(books);
  const months = monthsOf('2026-01-01', '2026-12-31');
  t.deepEqual(
    await actualsOf(books, accounts, months),
    await movementsOf(books, accounts, months),
    'the same map'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* compare_whatif                                                      */
/* ------------------------------------------------------------------ */

const row = (answer: Any, account: string) =>
  answer.rows.find((r: Any) => r.account === account && !r.postedOnGroup);
const cell = (answer: Any, account: string, period: string) =>
  row(answer, account)?.periods.find((p: Any) => p.period === period);

test('compare with actuals: exact figures, and the copy is never the actual', async (t) => {
  const booksBefore = tables(dbPath);
  const copyCalls = tables(planFile).get('AgentToolCall');
  const a = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'actuals',
    fromPeriod: '2026-01',
    toPeriod: '2026-06',
  });
  t.deepEqual(
    a.whatIf,
    {
      copyId: 'plan',
      name: 'Synthetic plan',
      basedOn: a.whatIf.basedOn,
      simulated: true,
    },
    'the copy side carries the round 2 envelope, simulated'
  );
  t.equal(a.against.kind, 'actuals', 'the other side is the actuals');
  t.equal(a.against.simulated, false, 'which are not simulated');
  t.deepEqual(
    cell(a, acc.sales, '2026-01'),
    {
      period: '2026-01',
      whatIf: '1000.00',
      actual: '1000.00',
      difference: '0.00',
    },
    'sales in January: the same on both sides'
  );
  t.deepEqual(
    cell(a, acc.wages, '2026-03'),
    {
      period: '2026-03',
      whatIf: '450.25',
      actual: '0.00',
      difference: '450.25',
    },
    'wages in March: simulated only'
  );
  t.equal(cell(a, acc.wages, '2026-05').whatIf, '0.00', 'May nets to 0');
  t.deepEqual(
    cell(a, acc.equipment, '2026-04'),
    {
      period: '2026-04',
      whatIf: '2000.00',
      actual: '0.00',
      difference: '2000.00',
    },
    'a balance sheet account by its movement'
  );
  t.equal(
    cell(a, acc.cash, '2026-04').whatIf,
    '-2000.00',
    'cash moves down by the purchase'
  );
  t.equal(row(a, acc.rent).disabled, true, 'a disabled account still shows');
  t.deepEqual(
    row(a, acc.wages).total,
    { whatIf: '450.25', actual: '0.00', difference: '450.25' },
    'a row total'
  );
  t.deepEqual(
    a.profit.periods.find((p: Any) => p.period === '2026-03'),
    {
      period: '2026-03',
      whatIf: '-450.25',
      actual: '0.00',
      difference: '-450.25',
    },
    'profit in March'
  );
  t.deepEqual(
    a.profit.total,
    { whatIf: '249.75', actual: '700.00', difference: '-450.25' },
    'profit over the months'
  );
  for (const r of a.rows)
    for (const p of [...r.periods, r.total])
      t.deepEqual(
        Object.keys(p).filter((k) => k !== 'period'),
        ['whatIf', 'actual', 'difference'],
        `${r.account}: the copy's figure is only ever whatIf`
      );
  t.deepEqual(
    tableDiff(booksBefore, tables(dbPath)),
    {},
    'the books: not one row added or changed'
  );
  t.deepEqual(
    tables(planFile).get('AgentToolCall'),
    copyCalls,
    "the copy's call log: unchanged (nothing ran as a call in the copy)"
  );
  t.end();
});

test('compare with another copy, and the refusals', async (t) => {
  const b = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'whatif',
    otherCopyId: 'base',
    fromPeriod: '2026-01',
    toPeriod: '2026-12',
  });
  t.equal(b.against.kind, 'whatif', 'the other side is a copy');
  t.equal(b.against.simulated, true, 'simulated too');
  t.equal(b.against.whatIf.copyId, 'base', 'with its own envelope');
  t.deepEqual(
    cell(b, acc.wages, '2026-03'),
    {
      period: '2026-03',
      whatIf: '450.25',
      otherWhatIf: '0.00',
      difference: '450.25',
    },
    'named otherWhatIf, never actual'
  );
  const refusedWith = async (input: Record<string, unknown>) =>
    (await refusal(hidden('compare_whatif', input)))?.details?.field;
  t.equal(
    await refusedWith({
      copyId: 'plan',
      against: 'whatif',
      otherCopyId: 'plan',
      fromPeriod: '2026-01',
      toPeriod: '2026-02',
    }),
    'otherCopyId',
    'a copy with itself: refused'
  );
  t.equal(
    await refusedWith({
      copyId: 'plan',
      against: 'actuals',
      fromPeriod: '2026-01',
    }),
    'toPeriod',
    'months needed against actuals'
  );
  t.equal(
    await refusedWith({
      copyId: 'plan',
      against: 'actuals',
      fromPeriod: '2025-01',
      toPeriod: '2027-01',
    }),
    'toPeriod',
    '25 months: refused'
  );
  t.ok(
    await hidden('compare_whatif', {
      copyId: 'plan',
      against: 'actuals',
      fromPeriod: '2025-02',
      toPeriod: '2027-01',
    }),
    '24 months: answered'
  );
  t.equal(
    await refusedWith({
      copyId: 'plan',
      against: 'budget',
      fromPeriod: '2026-01',
    }),
    'budget',
    'no budget in force: refused'
  );
  t.end();
});

test('compare: a cost centre filter and a subtree', async (t) => {
  const shop = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'actuals',
    fromPeriod: '2026-01',
    toPeriod: '2026-06',
    costCenter: 'Shop',
  });
  t.deepEqual(
    shop.rows.filter((r: Any) => !r.isGroup).map((r: Any) => r.account),
    [acc.sales],
    'only the rows of the Shop centre'
  );
  const sub = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'actuals',
    fromPeriod: '2026-01',
    toPeriod: '2026-06',
    account: acc.wages,
  });
  t.deepEqual(
    sub.rows.map((r: Any) => r.account),
    [acc.wages],
    'one account'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* promote_whatif                                                      */
/* ------------------------------------------------------------------ */

test('promote: only Budget, BudgetLine, one BudgetAdded record and the call row; the copy unchanged', async (t) => {
  const booksBefore = tables(dbPath);
  const copyBefore = sha(planFile);
  registryHooks.now = () => new Date('2026-06-30T10:00:00.000Z');
  draftA = await hiddenWrite('promote_whatif', {
    copyId: 'plan',
    name: 'Plan 2026 what-if',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  registryHooks.now = undefined;
  t.equal(sha(planFile), copyBefore, 'the copy file is byte-identical');
  t.deepEqual(readLeft(), [], 'the snapshot is gone');
  t.deepEqual(
    draftA.budget.fromWhatIf,
    {
      copyId: 'plan',
      sourceSha256: draftA.whatIf.basedOn.sourceSha256,
      copySha256: copyBefore,
      runAt: '2026-06-30T10:00:00.000Z',
    },
    'fromWhatIf: the copy, its books, the file it was read from, when'
  );
  t.equal(draftA.status, 'draft', 'a draft');
  t.deepEqual(
    draftA.budget.lines,
    [
      {
        account: acc.sales,
        costCenter: null,
        project: null,
        period: '2026-01',
        amount: '1000.00',
      },
      {
        account: acc.wages,
        costCenter: null,
        project: null,
        period: '2026-03',
        amount: '450.25',
      },
    ],
    'income and expense lines, at the minor unit'
  );
  t.deepEqual(
    draftA.left,
    [
      {
        account: acc.rent,
        costCenter: null,
        project: null,
        rootType: 'Expense',
        reason: 'account_disabled',
        why: 'the account is disabled in the books; a budget line takes an enabled account',
        year: '300.00',
        months: [{ period: '2026-01', amount: '300.00' }],
      },
    ],
    'the disabled account is set aside with its reason and figures'
  );
  t.deepEqual(
    draftA.zeroMonths,
    [
      {
        account: acc.wages,
        costCenter: null,
        project: null,
        period: '2026-05',
      },
    ],
    "May's wages net to 0: listed, no line"
  );
  t.deepEqual(draftA.rounded, [], 'nothing rounded');
  t.deepEqual(
    draftA.totals,
    [
      {
        rootType: 'Income',
        copy: '1000.00',
        promoted: '1000.00',
        left: '0.00',
        rounding: '0.00',
      },
      {
        rootType: 'Expense',
        copy: '750.25',
        promoted: '450.25',
        left: '300.00',
        rounding: '0.00',
      },
    ],
    'copy = promoted + left'
  );
  t.ok(/Delegate can't approve/.test(draftA.next), 'next: a person');

  const diff = tableDiff(booksBefore, tables(dbPath));
  t.deepEqual(
    Object.keys(diff).sort(),
    ['AgentToolCall', 'AuditRecord', 'Budget', 'BudgetLine'],
    'only these four tables change'
  );
  for (const d of Object.values(diff))
    t.equal(d.removed.length, 0, 'and only by added rows');
  t.equal(diff.Budget.added.length, 1, 'one budget');
  t.equal(diff.BudgetLine.added.length, 2, 'its two lines');
  t.equal(diff.AuditRecord.added.length, 1, 'one audit record');
  t.equal(diff.AuditRecord.added[0].kind, 'BudgetAdded', 'BudgetAdded');
  t.equal(diff.AgentToolCall.added.length, 1, 'one call row');
  t.equal(
    diff.AgentToolCall.added[0].tool,
    'promote_whatif',
    "the promote call's own"
  );
  t.ok(
    JSON.parse(diff.AuditRecord.added[0].after).fromWhatIf,
    'the record keeps fromWhatIf'
  );
  t.end();
});

test('the promoted draft compared with its copy: zero on every promoted line; evidence unchanged', async (t) => {
  const before = sha(planFile);
  const c = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'budget',
    budget: 'Plan 2026 what-if',
  });
  t.equal(sha(planFile), before, 'a held copy compared: byte-identical');
  t.deepEqual(readLeft(), [], 'no snapshot left');
  t.equal(c.against.status, 'draft', 'the draft');
  t.equal(c.against.evidence, 'unchanged', 'the copy is the file promoted');
  for (const l of draftA.budget.lines)
    t.equal(
      cell(c, l.account, l.period).difference,
      '0.00',
      `${l.account} ${l.period}: no difference`
    );
  t.deepEqual(
    cell(c, acc.rent, '2026-01'),
    {
      period: '2026-01',
      whatIf: '300.00',
      budget: '0.00',
      difference: '300.00',
    },
    'the set-aside account shows as the difference'
  );
  t.end();
});

test('a promote resumed after its budget was committed: that draft, the copy not read, nothing written', async (t) => {
  const audit = (await books.db.getAllRaw('AuditRecord', {
    fields: ['name'],
    filters: { name: ['like', 'agent-tool:%#Plan 2026 what-if'] },
  })) as { name: string }[];
  t.equal(audit.length, 1, "the first promote's BudgetAdded record");
  const key = audit[0].name.slice(
    'agent-tool:'.length,
    -'#Plan 2026 what-if'.length
  );
  const before = tables(dbPath);
  let opened = 0;
  setWhatIfOpener(async (file) => {
    opened++;
    return openWhatIfFyo(file);
  });
  const resumed = (await promoteWhatIfTool.run(
    { fyo: books, store: new AgentCallStore(books) } as Any,
    {
      ...who(),
      copyId: 'plan',
      name: 'Plan 2026 what-if',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    } as Any,
    {
      key,
      reference: { schemaName: 'Budget', name: 'Plan 2026 what-if' },
      attach: async () => undefined,
    } as Any
  )) as Any;
  setWhatIfOpener(openWhatIfFyo);
  t.equal(opened, 0, 'the copy is not opened');
  t.deepEqual(readLeft(), [], 'no snapshot made');
  t.equal(resumed.result.resumed, true, 'resumed: true');
  t.deepEqual(
    resumed.result.budget,
    draftA.budget,
    'the same draft, fromWhatIf and lines as first written'
  );
  t.equal(resumed.result.auditRecord, audit[0].name, 'its record');
  t.ok(/Delegate can't approve/.test(resumed.result.next), 'next: a person');
  t.deepEqual(tableDiff(before, tables(dbPath)), {}, 'nothing written');
  t.end();
});

test('promote with every root type, by dimension', async (t) => {
  const p = await hiddenWrite('promote_whatif', {
    copyId: 'plan',
    name: 'Plan 2026 all',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    accounts: 'all',
    byDimension: true,
  });
  const lines = p.budget.lines
    .map(
      (l: Any) =>
        `${l.account}|${l.costCenter}|${l.project}|${l.period}|${l.amount}`
    )
    .sort();
  t.deepEqual(
    lines,
    [
      `${acc.cash}|null|null|2026-01|700.00`,
      `${acc.cash}|null|null|2026-03|-450.25`,
      `${acc.cash}|null|null|2026-04|-2000.00`,
      `${acc.equipment}|null|null|2026-04|2000.00`,
      `${acc.sales}|Shop|null|2026-01|1000.00`,
      `${acc.wages}|null|Fair 2026|2026-03|450.25`,
    ].sort(),
    'balance sheet movements; centre and project kept on income and expense'
  );
  t.deepEqual(
    p.zeroMonths.map((z: Any) => `${z.account}|${z.period}`).sort(),
    [`${acc.cash}|2026-05`, `${acc.wages}|2026-05`],
    'both of May’s nets to 0 are listed'
  );
  t.deepEqual(
    p.totals.map((x: Any) => x.rootType),
    ['Income', 'Expense', 'Asset', 'Liability', 'Equity'],
    'a total per root type'
  );
  t.end();
});

test('promote refuses as set_budget refuses, and writes nothing', async (t) => {
  const before = tables(dbPath);
  const e = await refusal(
    hiddenWrite('promote_whatif', {
      copyId: 'plan',
      name: 'Plan half year',
      fromDate: '2026-01-01',
      toDate: '2026-06-30',
    })
  );
  t.equal(e?.code, 'VALIDATION_ERROR', 'not one fiscal year');
  const taken = await refusal(
    hiddenWrite('promote_whatif', {
      copyId: 'plan',
      name: 'plan 2026 WHAT-IF',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    })
  );
  t.equal(taken?.code, 'CONFLICT', 'a name that exists, whatever the case');
  const diff = tableDiff(before, tables(dbPath));
  t.deepEqual(
    Object.keys(diff),
    ['AgentToolCall'],
    'only the failed calls are logged'
  );
  t.end();
});

test('promote replays its answer for the same key, writing nothing more', async (t) => {
  const input = {
    ...who(),
    copyId: 'base',
    name: 'Base 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  };
  const first = await hidden('promote_whatif', input);
  const before = tables(dbPath);
  const again = await hidden('promote_whatif', input);
  t.deepEqual(again, first, 'the same answer');
  t.deepEqual(tableDiff(before, tables(dbPath)), {}, 'nothing written');
  const discarded = await write('discard_budget_draft', {
    budget: 'Base 2026',
  });
  t.equal(discarded.discarded, 'Base 2026', 'discarded');
  t.deepEqual(
    await copyHolds(books, 'base'),
    [],
    'discarding releases the copy'
  );
  t.end();
});

test('a copy that changes while it is read: refused, nothing written (WHATIF_COPY_CHANGED)', async (t) => {
  const bump = (file: string) => {
    const db = new BetterSqlite3(file, { fileMustExist: true });
    try {
      db.prepare('UPDATE "__pacioli_whatif" SET "lastUsedAt" = ?').run(
        new Date().toISOString()
      );
    } finally {
      db.close();
    }
  };
  const input = () => ({
    ...who(),
    copyId: 'base',
    name: 'Base changed',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const changedBetween = async (arrange: () => void, restore: () => void) => {
    const before = tables(dbPath);
    arrange();
    const e = await refusal(hidden('promote_whatif', input()));
    restore();
    const diff = tableDiff(before, tables(dbPath));
    return {
      reason: reasonOf(e),
      message: String(e?.message),
      tables: Object.keys(diff),
      left: readLeft(),
    };
  };
  let opened = 0;
  const afterBackup = await changedBetween(
    () => {
      snapshotHooks.afterBackup = bump;
      setWhatIfOpener(async (file) => {
        opened++;
        return openWhatIfFyo(file);
      });
    },
    () => {
      snapshotHooks.afterBackup = undefined;
      setWhatIfOpener(openWhatIfFyo);
    }
  );
  t.equal(opened, 0, 'changed during the backup: the snapshot is never opened');
  // better-sqlite3 says done, with no file, where another holds the copy.
  const Driver = (await import('better-sqlite3')).default.prototype as Any;
  const { backup } = Driver;
  const noFile = await changedBetween(
    () => {
      Driver.backup = () => Promise.resolve({ totalPages: 0 });
      setWhatIfOpener(async (file) => {
        opened++;
        return openWhatIfFyo(file);
      });
    },
    () => {
      Driver.backup = backup;
      setWhatIfOpener(openWhatIfFyo);
    }
  );
  t.equal(opened, 0, 'no file was made: nothing is opened');
  t.match(noFile.message, /no such file/, 'and it stops');
  t.deepEqual(
    [noFile.tables, noFile.left],
    [afterBackup.tables, afterBackup.left],
    'nothing is changed or left, as above'
  );
  t.ok(
    afterBackup.message.includes('while its snapshot was being made'),
    'and the refusal says when'
  );
  t.equal(
    afterBackup.reason,
    'WHATIF_COPY_CHANGED',
    'changed during the backup: refused before reading'
  );
  t.deepEqual(
    afterBackup.tables,
    ['AgentToolCall'],
    'only the failed call is logged'
  );
  t.deepEqual(afterBackup.left, [], 'the snapshot is gone');
  const afterRead = await changedBetween(
    () =>
      setWhatIfOpener(async (file) => {
        const fyo = await openWhatIfFyo(file);
        bump(baseFile);
        return fyo;
      }),
    () => setWhatIfOpener(openWhatIfFyo)
  );
  t.ok(
    afterRead.message.includes('after it was read'),
    'changed during the read: the refusal says when'
  );
  t.equal(
    afterRead.reason,
    'WHATIF_COPY_CHANGED',
    'changed during the read: refused before any write'
  );
  t.deepEqual(
    afterRead.tables,
    ['AgentToolCall'],
    'no Budget, BudgetLine or AuditRecord row'
  );
  t.deepEqual(afterRead.left, [], 'the snapshot is gone');
  t.end();
});

/* ------------------------------------------------------------------ */
/* The hold                                                            */
/* ------------------------------------------------------------------ */

test('a held copy: no delete, refresh, post or cancel; reads never touch it', async (t) => {
  t.deepEqual(
    await copyHolds(books, 'plan'),
    ['Plan 2026 all', 'Plan 2026 what-if'],
    'held by both drafts'
  );
  const before = sha(planFile);
  for (const [tool, input] of [
    ['delete_whatif', { copyId: 'plan' }],
    ['refresh_whatif', { copyId: 'plan' }],
  ] as const) {
    const e = await refusal(write(tool, input));
    t.equal(reasonOf(e), 'WHATIF_HELD', `${tool}: WHATIF_HELD`);
    t.deepEqual(
      e?.details?.heldBy,
      ['Plan 2026 all', 'Plan 2026 what-if'],
      'naming the drafts'
    );
  }
  const post = await refusal(
    simulate('plan', '2026-06-10', [
      { account: acc.wages, debit: '1' },
      { account: acc.cash, credit: '1' },
    ])
  );
  t.equal(reasonOf(post), 'WHATIF_HELD', 'post_whatif_entry: WHATIF_HELD');
  const cancel = await refusal(
    hiddenWrite('cancel_whatif_entry', {
      copyId: 'plan',
      name: 'WHATIF-plan-0001',
    })
  );
  t.equal(reasonOf(cancel), 'WHATIF_HELD', 'cancel_whatif_entry: WHATIF_HELD');
  const r = await hidden('read_whatif', {
    copyId: 'plan',
    tool: 'get_profit_and_loss',
    input: { fromDate: '2026-01-01', toDate: '2026-12-31' },
  });
  t.equal(
    r.whatIf.copyId,
    'plan',
    'read_whatif still answers, with the envelope'
  );
  t.equal(sha(planFile), before, 'and the copy file is byte-identical');
  t.deepEqual(readLeft(), [], 'no snapshot left');
  const listed = await read('list_whatif');
  const plan = listed.copies.find((c: Any) => c.id === 'plan');
  t.deepEqual(
    plan.heldBy,
    ['Plan 2026 all', 'Plan 2026 what-if'],
    'list: heldBy'
  );
  t.equal(plan.expiresAt, null, 'list: never expires while held');
  t.equal(
    listed.copies.find((c: Any) => c.id === 'base').heldBy,
    undefined,
    'a copy not held: no heldBy'
  );
  const oldMax = process.env.PACIOLI_WHATIF_MAX;
  process.env.PACIOLI_WHATIF_MAX = '2';
  const full = await refusal(write('create_whatif', { name: 'One more' }));
  if (oldMax === undefined) delete process.env.PACIOLI_WHATIF_MAX;
  else process.env.PACIOLI_WHATIF_MAX = oldMax;
  t.equal(reasonOf(full), 'WHATIF_LIMIT', 'at the limit: WHATIF_LIMIT');
  t.deepEqual(full?.details?.held, ['plan'], 'naming the held copy');
  t.ok(
    /"plan" is kept as a draft budget's evidence/.test(full?.message),
    'in words'
  );
  t.equal(sha(planFile), before, 'still byte-identical');
  t.end();
});

test('the snapshot is never a place to post (WHATIF_PATH_MOVED), and both files stay as they were', async (t) => {
  const before = sha(planFile);
  const { value } = await withCopySnapshot(
    books,
    'main',
    'plan',
    openWhatIfFyo,
    async (c) => {
      const snap = c.fyo.db.dbPath!;
      const inside = tables(snap);
      const e = await refusal(
        withWhatIfCall(
          c.fyo,
          {
            action: 'post',
            input: {},
            callKey: 'snap-post',
            agentId: 'a',
            reason: 'r',
          },
          () =>
            withDbTransaction(c.fyo, async () => {
              const doc = c.fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
                entryType: 'Journal Entry',
                date: '2026-06-01',
                accounts: [
                  {
                    account: acc.wages,
                    debit: c.fyo.pesa(5),
                    credit: c.fyo.pesa(0),
                  },
                  {
                    account: acc.cash,
                    debit: c.fyo.pesa(0),
                    credit: c.fyo.pesa(5),
                  },
                ],
              });
              await doc.sync();
              await doc.submit();
            })
        )
      );
      return {
        reason: reasonOf(e),
        same: JSON.stringify([...tableDiffKeys(inside, tables(snap))]),
      };
    }
  );
  t.equal(
    value.reason,
    'WHATIF_PATH_MOVED',
    'the gate refuses a post in the snapshot'
  );
  t.equal(value.same, '[]', "the snapshot's rows are as they were");
  t.equal(sha(planFile), before, 'the copy file is byte-identical');
  t.deepEqual(readLeft(), [], 'the snapshot is gone');
  t.end();
});
function tableDiffKeys(a: Map<string, string[]>, b: Map<string, string[]>) {
  return Object.keys(tableDiff(a, b));
}

test('the snapshot sweep removes only snapshots of this company’s copies', async (t) => {
  fs.mkdirSync(readDir, { recursive: true, mode: 0o700 });
  const leftover = path.join(readDir, 'plan-0123456789abcdef.db');
  fs.copyFileSync(planFile, leftover);
  const stranger = path.join(readDir, 'notes.txt');
  fs.writeFileSync(stranger, 'not a snapshot');
  // Named for "base" but holding plan's marker: not base's snapshot.
  const otherCo = path.join(readDir, 'base-fedcba9876543210.db');
  fs.copyFileSync(planFile, otherCo);
  t.deepEqual(
    sweepSnapshots(books, 'main'),
    ['plan-0123456789abcdef.db'],
    'the leftover goes'
  );
  t.deepEqual(
    readLeft().sort(),
    ['base-fedcba9876543210.db', 'notes.txt'],
    'anything else stays'
  );
  for (const f of [stranger, otherCo])
    fs.renameSync(f, path.join(tmp, path.basename(f)));
  t.deepEqual(
    readLeft().filter((n) => !n.startsWith('.')),
    [],
    'cleaned for the next tests'
  );
  t.ok(
    (await read('list_whatif')).copies.every((c: Any) => c.id !== READ_FOLDER),
    '.read is never a copy'
  );
  t.end();
});

test('expiry keeps a held copy and removes one that is not held', async (t) => {
  const before = sha(planFile);
  registryHooks.now = () => new Date(Date.now() + 40 * 24 * 3600 * 1000);
  const removed = await expireCopies(books, 'main');
  registryHooks.now = undefined;
  t.deepEqual(removed, ['base'], 'base expires; plan is kept');
  t.ok(fs.existsSync(planFile), 'plan is there');
  t.equal(sha(planFile), before, 'byte-identical');
  t.end();
});

/* ------------------------------------------------------------------ */
/* Release: an unchanged write keeps it, a change clears it, approval  */
/* ------------------------------------------------------------------ */

test('set_budget: the same content keeps fromWhatIf and the hold; a change clears both', async (t) => {
  const b = (await read('get_budgets', { name: 'Plan 2026 what-if' }))
    .budgets[0];
  const same = await write('set_budget', {
    budget: b.name,
    fromDate: b.fromDate,
    toDate: b.toDate,
    lines: b.lines.map((l: Any) => ({
      account: l.account,
      period: l.period,
      amount: l.amount,
    })),
  });
  t.equal(same.changed, false, 'the same content: changed false');
  t.ok(same.budget.fromWhatIf, 'fromWhatIf kept');
  t.ok(
    (await copyHolds(books, 'plan')).includes(b.name),
    'still holds the copy'
  );
  const changed = await write('set_budget', {
    budget: b.name,
    fromDate: b.fromDate,
    toDate: b.toDate,
    description: 'trimmed by hand',
    lines: b.lines.map((l: Any) => ({
      account: l.account,
      period: l.period,
      amount: l.amount,
    })),
  });
  t.equal(changed.changed, true, 'a change');
  t.equal(changed.budget.fromWhatIf, undefined, 'fromWhatIf cleared');
  t.notOk(
    (await copyHolds(books, 'plan')).includes(b.name),
    'no longer holds the copy'
  );
  const history = (await read('get_budgets', { name: b.name })).budgets[0]
    .history;
  const last = history[history.length - 1];
  t.ok(last.before.fromWhatIf, 'the record’s before keeps where it came from');
  t.equal(last.after.fromWhatIf, undefined, 'its after has none');
  t.end();
});

test('a rejected request leaves the draft holding the copy', async (t) => {
  await hiddenWrite('promote_whatif', {
    copyId: 'plan',
    name: 'Plan 2026 rejected',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const r = (
    await write('request_approval', {
      schemaName: 'Budget',
      name: 'Plan 2026 rejected',
    })
  ).approval.id;
  await decideApproval(
    books,
    r,
    { ...delegate, decision: 'reject', reason: 'no' },
    OWNER
  );
  t.ok(
    (await copyHolds(books, 'plan')).includes('Plan 2026 rejected'),
    'rejected: still a draft, still holding the copy'
  );
  await write('discard_budget_draft', { budget: 'Plan 2026 rejected' });
  t.notOk(
    (await copyHolds(books, 'plan')).includes('Plan 2026 rejected'),
    'discarded: released'
  );
  t.end();
});

test('person-only: a Delegate approve is refused; a person approves and releases the copy', async (t) => {
  const name = 'Plan 2026 all';
  const r1 = (await write('request_approval', { schemaName: 'Budget', name }))
    .approval.id;
  const d = await refusal(decideApproval(books, r1, delegate, OWNER));
  t.equal(reasonOf(d), 'BUDGET_NEEDS_PERSON', "a Delegate's approve: refused");
  t.equal(
    (await read('get_budgets', { name })).budgets[0].status,
    'draft',
    'still a draft'
  );
  t.deepEqual(await copyHolds(books, 'plan'), [name], 'still holding the copy');
  const linesBefore = (await read('get_budgets', { name })).budgets[0].lines;
  await decideApproval(books, r1, person, OWNER);
  const official = (await read('get_budgets', { name })).budgets[0];
  t.equal(official.status, 'official', 'a person approves: official');
  t.deepEqual(await copyHolds(books, 'plan'), [], 'the copy is released');
  const released = await hidden('compare_whatif', {
    copyId: 'plan',
    against: 'budget',
    budget: name,
  });
  t.equal(
    released.against.evidence,
    'changed',
    'released, it is read in place again: no longer the file promoted'
  );
  registryHooks.now = () => new Date(Date.now() + 40 * 24 * 3600 * 1000);
  t.deepEqual(
    await expireCopies(books, 'main'),
    ['plan'],
    'then expires as any copy'
  );
  registryHooks.now = undefined;
  const after = (await read('get_budgets', { name })).budgets[0];
  t.deepEqual(
    after.lines,
    linesBefore,
    "the budget's lines are its own: unchanged"
  );
  t.equal(after.status, 'official', 'and it stays official');
  t.ok(after.fromWhatIf, 'still saying where it came from');
  t.end();
});

/* ------------------------------------------------------------------ */
/* Never offered to agents; the negative control                      */
/* ------------------------------------------------------------------ */

test('compare_whatif and promote_whatif are not offered to agents', async (t) => {
  for (const tool of WHATIF_PLAN_TOOLS) {
    t.notOk(tool.name in AGENT_TOOLS, `${tool.name}: not in AGENT_TOOLS`);
    const e = await refusal(invokeAgentTool(books, tool.name, {}));
    t.equal(e?.code, 'TOOL_NOT_FOUND', `${tool.name}: invoke refuses it`);
  }
  const token = 'promote-234-agent-token';
  const headers = { authorization: `Bearer ${token}` };
  const options = { getFyo: () => books, token };
  const manifest = await handleAgentToolsRequest(
    { method: 'GET', subpath: '', body: undefined, headers },
    options
  );
  const names = JSON.stringify(manifest.payload);
  t.equal(manifest.status, 200, 'the manifest answers');
  for (const tool of WHATIF_PLAN_TOOLS) {
    t.notOk(
      names.includes(tool.name),
      `${tool.name}: not in the served manifest`
    );
    for (const [subpath, body] of [
      [tool.name, {}],
      ['invoke', { tool: tool.name, input: {} }],
    ] as const) {
      const out = await handleAgentToolsRequest(
        { method: 'POST', subpath, body, headers },
        options
      );
      t.equal(
        (out.payload as Any).code,
        'TOOL_NOT_FOUND',
        `${tool.name}: the route refuses it (${subpath})`
      );
    }
  }
  const notes = fs
    .readdirSync('changelog.d')
    .map((f) => fs.readFileSync(path.join('changelog.d', f), 'utf8'))
    .join('\n');
  t.notOk(
    /compare_whatif|promote_whatif/.test(notes),
    'no changelog.d entry names them'
  );
  t.end();
});

test('negative control: opening a copy in place changes its bytes', async (t) => {
  await createCopy(books, 'main', {
    id: 'control',
    name: 'Synthetic control',
    createdBy: 'promote-234-agent',
    reason: 'control',
    callKey: 'promote-234-copy-control',
  });
  const file = path.join(root, 'control', COPY_FILE);
  const before = sha(file);
  const fyo = await openWhatIfFyo(file);
  await fyo.close();
  t.notEqual(
    sha(file),
    before,
    'an open in place writes (why held copies are read from a snapshot)'
  );
  t.end();
});

test('teardown', async (t) => {
  registryHooks.now = undefined;
  await books.close();
  if (oldOwner === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = oldOwner;
  t.end();
});
