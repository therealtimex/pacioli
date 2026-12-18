/**
 * Issue 233, round 2: official and draft budgets, made official by a
 * person's approval in the approvals inbox.
 *
 * Lead (team/task/tz1/233/LEAD-OK-233.md, and its 12-18 answers): the
 * request is a `confirm` of reference type Budget; approving makes the
 * budget official in the same transaction; a Delegate's approve is refused,
 * its reject allowed; budgets stored before this round are "set before
 * budget approvals" and never changed; set_budget only drafts. A budget has
 * no scope of its own, so one official version per revision chain, and
 * several may be official for one year (DESIGN-233b.md).
 *
 * A synthetic US company, calendar fiscal year 2026; all names and figures
 * are made up (rule 9). "Old Plan 2026" is stored as before this round:
 *   income I    1,000 a month (12,000)
 *   expense E   300 a month (3,600)
 *   expense E2  100 a month (1,200)
 * Its revision "Plan 2026 r2": I 11,000 for the year; E's 3,600 moved
 * (600 in January, nothing in December); E2 the same.
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval, getApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'budget233b-'));
const dbPath = path.join(tmp, 'budget233b.books.db');
const APPROVER_TOKEN = 'budget-233b-approver-token-0123456789';
let fyo: Fyo;
const a: Record<string, string> = {};
let seq = 0;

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
const reject = { ...person, decision: 'reject' as const, reason: 'too low' };

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `budget-233b-${tool}-${++seq}`,
    agentId: 'budget-233b-agent',
    reason: 'budget approval test',
    ...input,
  });
const refused = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e as Any;
  }
};
const months = (amount: number, from = 1, to = 12) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    period: `2026-${String(from + i).padStart(2, '0')}`,
    amount: String(amount),
  }));
const budgetOf = async (name: string) =>
  (await read('get_budgets', { name })).budgets[0];
const standing = (b: Any) => [b.status, b.revises, b.supersededBy];
const ask = async (name: string) =>
  (await write('request_approval', { schemaName: 'Budget', name })) as Any;

test('setup: a US company, calendar year 2026; a budget stored before approvals', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Budget Approval Co',
    bankName: 'Bank X',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
  } as Any);
  await setupInstance(dbPath, options, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup', 'accountType'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  const leaf = (rootType: string) =>
    accounts.filter(
      (x) => x.rootType === rootType && !Number(x.isGroup) && !x.accountType
    );
  a.income = leaf('Income')[0].name;
  a.expense = leaf('Expense')[0].name;
  a.expense2 = leaf('Expense')[1].name;
  // As stored before this round: no status.
  const lines = [
    ...months(1000).map((m) => ({ account: a.income, ...m })),
    ...months(300).map((m) => ({ account: a.expense, ...m })),
    ...months(100).map((m) => ({ account: a.expense2, ...m })),
  ].map((l) => ({ ...l, amount: fyo.pesa(Number(l.amount)) }));
  await fyo.doc
    .getNewDoc('Budget', {
      name: 'Old Plan 2026',
      fromDate: dateFromISO('2026-01-01'),
      toDate: dateFromISO('2026-12-31'),
      lines,
    })
    .sync();
  const old = await budgetOf('Old Plan 2026');
  t.deepEqual(
    [old.status, old.revises, old.approval, old.request],
    ['setBefore', null, null, null],
    'a budget stored before approvals: setBefore, in force, no request'
  );
  t.end();
});

test('before any approval: the variance reads the plan set before, to its last month; a set-before budget or a draft without lines is not asked for', async (t) => {
  // Verifier 233b S4-1 (B3, B8, B12, B4): a company upgraded with only
  // budgets set before approvals reads them without a name.
  const march = await read('get_budget_variance', { fromPeriod: '2026-03' });
  const december = await read('get_budget_variance', {
    fromPeriod: '2026-12',
  });
  t.deepEqual(
    [march.budget, march.version.status, december.budget],
    ['Old Plan 2026', 'setBefore', 'Old Plan 2026'],
    'variance without a name: the plan set before budget approvals is in force, through December'
  );
  const setBefore = await refused(ask('Old Plan 2026'));
  t.equal(
    setBefore?.code,
    'CONFLICT',
    'a budget set before approvals: no request (CONFLICT)'
  );
  // The model refuses a budget without lines; a row written outside
  // Pacioli can still have none.
  await fyo.db.insert('Budget', {
    name: 'Empty 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    status: 'draft',
    created: new Date(),
    modified: new Date(),
    createdBy: 'test',
    modifiedBy: 'test',
  });
  const empty = await refused(ask('Empty 2026'));
  t.deepEqual(
    [empty?.code, empty?.details?.field],
    ['VALIDATION_ERROR', 'name'],
    'a draft without lines: no request'
  );
  await fyo.db.delete('Budget', 'Empty 2026');
  t.end();
});

test('a budget set before approvals is never changed or discarded; a revision of it is drafted', async (t) => {
  const change = await refused(
    write('set_budget', {
      budget: 'Old Plan 2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  t.deepEqual(
    [change?.code, change?.details?.reason, change?.details?.status],
    ['CONFLICT', 'BUDGET_NOT_DRAFT', 'setBefore'],
    'set_budget on it: CONFLICT, BUDGET_NOT_DRAFT'
  );
  t.ok(
    String(change?.message).includes('revises: "Old Plan 2026"'),
    'the message says how: a revision'
  );
  const discard = await refused(
    write('discard_budget_draft', { budget: 'Old Plan 2026' })
  );
  t.deepEqual(
    [discard?.code, discard?.details?.reason],
    ['CONFLICT', 'BUDGET_NOT_DRAFT'],
    'discard: CONFLICT'
  );
  const otherYear = await refused(
    write('set_budget', {
      name: 'Plan 2027 r',
      revises: 'Old Plan 2026',
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  t.deepEqual(
    [otherYear?.code, otherYear?.details?.issues?.[0]?.field],
    ['VALIDATION_ERROR', 'fromDate'],
    'a revision of another year: refused on fromDate'
  );
  const nobody = await refused(
    write('set_budget', {
      name: 'Plan X',
      revises: 'No Such Plan',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  t.equal(nobody?.code, 'NOT_FOUND', 'revises an unknown budget: NOT_FOUND');
  const r2 = await write('set_budget', {
    name: 'Plan 2026 r2',
    revises: 'old plan 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [
      { account: a.income, amount: '11000' },
      { account: a.expense2, amount: '1200' },
    ],
    lines: [
      { account: a.expense, period: '2026-01', amount: '600' },
      ...months(300, 2, 11).map((m) => ({ account: a.expense, ...m })),
    ],
  });
  t.deepEqual(
    [r2.status, r2.revises, r2.changed],
    ['draft', 'Old Plan 2026', true],
    'drafted, revising the stored name'
  );
  const ofDraft = await refused(
    write('set_budget', {
      name: 'Plan 2026 r2b',
      revises: 'Plan 2026 r2',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  t.deepEqual(
    [ofDraft?.code, ofDraft?.details?.reason],
    ['CONFLICT', 'BUDGET_BASE_NOT_IN_FORCE'],
    'a revision of a draft: CONFLICT'
  );
  t.end();
});

test('the request: confirm by default; what changes, per account, with the months', async (t) => {
  const wrong = await refused(
    write('request_approval', {
      schemaName: 'Budget',
      name: 'Plan 2026 r2',
      action: 'submit',
    })
  );
  t.equal(wrong?.code, 'CONFLICT', 'action submit on a budget: CONFLICT');
  const out = await ask('Plan 2026 r2');
  a.r2 = out.approval.id;
  const b = out.budget;
  const ch = (account: string) =>
    b.changes.find((c: Any) => c.account === account);
  t.deepEqual(
    [out.approval.action, out.approval.status, out.approval.overview.kind],
    ['confirm', 'pending', 'budget'],
    'a pending confirm, kind budget'
  );
  t.deepEqual(
    [b.revises.name, b.revises.status, b.accountsChanging, b.unchanged],
    ['Old Plan 2026', 'setBefore', 2, 1],
    'revises the set-before plan; 2 accounts change, 1 the same'
  );
  t.deepEqual(
    [
      ch(a.income).before,
      ch(a.income).after,
      ch(a.income).difference,
      ch(a.income).moved,
      ch(a.income).months.length,
    ],
    ['12000.00', '11000.00', '-1000.00', false, 12],
    'income: 12,000 → 11,000, every month changes'
  );
  t.deepEqual(
    [ch(a.expense).difference, ch(a.expense).moved, ch(a.expense).months],
    [
      '0.00',
      true,
      [
        {
          period: '2026-01',
          before: '300.00',
          after: '600.00',
          difference: '300.00',
        },
        {
          period: '2026-12',
          before: '300.00',
          after: null,
          difference: '-300.00',
        },
      ],
    ],
    'expense: the same year, months moved (January up, December gone)'
  );
  t.equal(ch(a.expense2), undefined, 'the unchanged account is not listed');
  t.deepEqual(
    b.totals,
    {
      income: { before: '12000.00', after: '11000.00', difference: '-1000.00' },
      expense: { before: '4800.00', after: '4800.00', difference: '0.00' },
      net: { before: '7200.00', after: '6200.00', difference: '-1000.00' },
    },
    'totals: income and expenses; net the profit'
  );
  t.deepEqual(
    [b.officialBeside, b.baseSuperseded],
    [[], null],
    'a revision: nothing official beside; its base in force'
  );
  const again = await ask('Plan 2026 r2');
  t.deepEqual(
    [again.alreadyRequested, again.approval.id],
    [true, a.r2],
    'asking again unchanged: the same request'
  );
  t.end();
});

test('changed after the request: stale; asked again; a Delegate may not approve', async (t) => {
  const r2 = {
    budget: 'Plan 2026 r2',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [
      { account: a.income, amount: '11500' },
      { account: a.expense2, amount: '1200' },
    ],
    lines: [
      { account: a.expense, period: '2026-01', amount: '600' },
      ...months(300, 2, 11).map((m) => ({ account: a.expense, ...m })),
    ],
  };
  await write('set_budget', r2);
  const stale = await read('get_approval', { id: a.r2 });
  t.equal(stale.effectiveStatus, 'stale', 'the draft changed: stale');
  const e = await refused(decideApproval(fyo, a.r2, person, APPROVER_TOKEN));
  t.equal(e?.code, 'APPROVAL_STALE', 'approve: APPROVAL_STALE');
  const next = await ask('Plan 2026 r2');
  t.deepEqual(
    [next.alreadyRequested, next.superseded],
    [false, [a.r2]],
    'asked again: a new request; the old one superseded'
  );
  a.r2 = next.approval.id;
  // Verifier 233b S4-1 (B5): the description is signed too.
  await write('set_budget', {
    ...r2,
    description: 'After the March review (synthetic)',
  });
  t.equal(
    (await read('get_approval', { id: a.r2 })).effectiveStatus,
    'stale',
    'only the description changed: stale too (it is signed)'
  );
  a.r2 = (await ask('Plan 2026 r2')).approval.id;
  const d = await refused(decideApproval(fyo, a.r2, delegate, APPROVER_TOKEN));
  t.deepEqual(
    [d?.code, d?.details?.reason, (await getApproval(fyo, a.r2))?.status],
    ['BUSINESS_RULE_VIOLATION', 'BUDGET_NEEDS_PERSON', 'pending'],
    "a Delegate's approve: refused, nothing decided"
  );
  t.equal(
    (await budgetOf('Plan 2026 r2')).status,
    'draft',
    'the budget is still a draft'
  );
  t.end();
});

test('a person approves: official at once, the old plan superseded, the approval used', async (t) => {
  const { record } = await decideApproval(fyo, a.r2, person, APPROVER_TOKEN);
  t.equal(record.status, 'approved', 'approved');
  // Verifier 233b S4-1 (B14): the approver action log says what was done.
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'approverId', 'detail'],
    orderBy: 'name',
  })) as Any[];
  t.deepEqual(
    actions
      .filter((x) => x.action === 'make_budget_official')
      .map((x) => [
        x.approverId,
        String(x.detail).includes('Plan 2026 r2'),
        String(x.detail).includes(a.r2),
      ]),
    [['Owner (synthetic)', true, true]],
    'one make_budget_official action, by the person, naming the budget and the approval'
  );
  const r2 = await budgetOf('Plan 2026 r2');
  t.deepEqual(
    [r2.status, r2.approval, r2.approvedBy, Boolean(r2.officialSince)],
    ['official', a.r2, 'Owner (synthetic)', true],
    'Plan 2026 r2: official, by the approval and the person'
  );
  t.deepEqual(
    [r2.request.id, r2.request.status],
    [a.r2, 'approved'],
    'its request named'
  );
  const old = await budgetOf('Old Plan 2026');
  t.deepEqual(
    [old.status, old.supersededBy, Boolean(old.supersededAt)],
    ['superseded', 'Plan 2026 r2', true],
    'Old Plan 2026: superseded by it'
  );
  const view = await read('get_approval', { id: a.r2 });
  t.deepEqual(
    [
      view.effectiveStatus,
      Boolean(view.posted?.at),
      view.budget.status,
      view.budget.baseSuperseded,
    ],
    ['posted', true, 'official', null],
    'the approval reads used (posted); its budget official; no base stop'
  );
  t.deepEqual(
    [
      view.budget.revises.status,
      view.budget.revises.officialSince,
      view.budget.revises.supersededBy,
      Boolean(view.budget.revises.supersededAt),
    ],
    ['superseded', null, 'Plan 2026 r2', true],
    'its base now: superseded by it, when; never official (set before)'
  );
  const replay = await decideApproval(fyo, a.r2, person, APPROVER_TOKEN);
  t.equal(replay.replayed, true, 'the same decision again: replayed');
  const changeOfficial = await refused(
    write('set_budget', {
      budget: 'Plan 2026 r2',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  const changeOld = await refused(
    write('set_budget', {
      budget: 'Old Plan 2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: '1' }],
    })
  );
  t.deepEqual(
    [
      changeOfficial?.details?.status,
      changeOld?.details?.status,
      String(changeOld?.message).includes('revises'),
    ],
    ['official', 'superseded', false],
    'neither official nor superseded is changed (no revision advice for a superseded one)'
  );
  const v = await read('get_budget_variance', { fromPeriod: '2026-03' });
  t.deepEqual(
    [v.budget, v.version.status, v.version.revises, v.version.approvedBy],
    ['Plan 2026 r2', 'official', 'Old Plan 2026', 'Owner (synthetic)'],
    'variance without a name: the budget in force for March, its version named'
  );
  const byName = await read('get_budget_variance', {
    budget: 'Old Plan 2026',
  });
  t.deepEqual(
    [byName.version.status, byName.version.supersededBy],
    ['superseded', 'Plan 2026 r2'],
    'a superseded one still reads by name, saying so'
  );
  const none = await refused(
    read('get_budget_variance', { fromPeriod: '2027-03' })
  );
  t.equal(none?.code, 'NOT_FOUND', 'no budget in force for 2027: NOT_FOUND');
  t.end();
});

test('a budget of its own (no revises): official beside the plan; the variance then asks which', async (t) => {
  await write('set_budget', {
    name: 'Events 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [{ account: a.expense2, amount: '600' }],
  });
  const out = await ask('Events 2026');
  t.deepEqual(
    [
      out.budget.revises,
      out.budget.officialBeside,
      out.budget.accountsChanging,
      out.budget.totals.expense,
    ],
    [
      null,
      ['Plan 2026 r2'],
      1,
      { before: null, after: '600.00', difference: null },
    ],
    'a new budget: no base; the plan in force named beside it; its accounts; no before'
  );
  await decideApproval(fyo, out.approval.id, person, APPROVER_TOKEN);
  t.deepEqual(
    [
      (await budgetOf('Events 2026')).status,
      (await budgetOf('Plan 2026 r2')).status,
    ],
    ['official', 'official'],
    'both official: nothing superseded'
  );
  const e = await refused(
    read('get_budget_variance', { fromPeriod: '2026-03' })
  );
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.budgets?.map((b: Any) => b.name)],
    ['CONFLICT', 'SEVERAL_BUDGETS_IN_FORCE', ['Events 2026', 'Plan 2026 r2']],
    'variance without a name: CONFLICT naming both'
  );
  t.end();
});

test('two revisions of one plan: the second, once the first is official, is stopped; rejected; discarded', async (t) => {
  const draft = (name: string, income: string) =>
    write('set_budget', {
      name,
      revises: 'Plan 2026 r2',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      annual: [{ account: a.income, amount: income }],
    });
  await draft('Plan 2026 r3a', '13000');
  await draft('Plan 2026 r3b', '14000');
  await draft('Plan 2026 r3c', '15000');
  const ra = (await ask('Plan 2026 r3a')).approval.id;
  const rb = (await ask('Plan 2026 r3b')).approval.id;
  await decideApproval(fyo, ra, person, APPROVER_TOKEN);
  t.deepEqual(
    [
      (await budgetOf('Plan 2026 r3a')).status,
      (await budgetOf('Plan 2026 r2')).status,
      (await budgetOf('Plan 2026 r2')).supersededBy,
    ],
    ['official', 'superseded', 'Plan 2026 r3a'],
    'r3a official; r2 superseded by it'
  );
  // Verifier 233b S3-2: the approval still says what its base was.
  const approved = (await read('get_approval', { id: ra })).budget.revises;
  t.deepEqual(
    [
      approved.name,
      approved.status,
      Boolean(approved.officialSince),
      approved.approvedBy,
      approved.supersededBy,
    ],
    ['Plan 2026 r2', 'superseded', true, 'Owner (synthetic)', 'Plan 2026 r3a'],
    "r3a's approval: its base superseded, still with when it was official and who approved it"
  );
  const view = await read('get_approval', { id: rb });
  t.deepEqual(
    view.budget.baseSuperseded,
    { base: 'Plan 2026 r2', by: 'Plan 2026 r3a' },
    "r3b's approval: its base superseded, by r3a"
  );
  const e = await refused(decideApproval(fyo, rb, person, APPROVER_TOKEN));
  t.deepEqual(
    [e?.code, e?.details?.reason, e?.details?.supersededBy],
    ['CONFLICT', 'BUDGET_BASE_SUPERSEDED', 'Plan 2026 r3a'],
    'approving r3b: CONFLICT, naming r3a'
  );
  const c = await refused(ask('Plan 2026 r3c'));
  t.deepEqual(
    [c?.code, c?.details?.reason],
    ['CONFLICT', 'BUDGET_BASE_SUPERSEDED'],
    'r3c asked for now: refused at the request'
  );
  await decideApproval(fyo, rb, delegate, APPROVER_TOKEN).catch(() => null);
  t.equal(
    (await getApproval(fyo, rb))?.status,
    'pending',
    "(a Delegate's approve changed nothing)"
  );
  await decideApproval(
    fyo,
    rb,
    { ...reject, approverKind: 'delegate', approverId: 'Delegate (synthetic)' },
    APPROVER_TOKEN
  );
  const rejected = await budgetOf('Plan 2026 r3b');
  t.deepEqual(
    [rejected.status, rejected.request.status, rejected.request.decisionReason],
    ['draft', 'rejected', 'too low'],
    "a Delegate's reject: allowed; the draft shows it, with the reason"
  );
  const gone = await write('discard_budget_draft', {
    budget: 'Plan 2026 r3b',
  });
  t.deepEqual(
    [gone.discarded, gone.lapsed, Boolean(gone.auditRecord)],
    ['Plan 2026 r3b', [], true],
    'discarded; a rejected request stays as decided (nothing lapses)'
  );
  t.equal(
    (await refused(budgetOf('Plan 2026 r3b')))?.code,
    'NOT_FOUND',
    'the draft is gone'
  );
  t.end();
});

test('discarding a draft with an open request lapses it', async (t) => {
  await write('set_budget', {
    name: 'Plan 2026 r4',
    revises: 'Plan 2026 r3a',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [{ account: a.income, amount: '9000' }],
  });
  const id = (await ask('Plan 2026 r4')).approval.id;
  const gone = await write('discard_budget_draft', { budget: 'Plan 2026 r4' });
  t.deepEqual(gone.lapsed, [id], 'its pending request lapsed');
  const view = await read('get_approval', { id });
  t.deepEqual(
    [view.effectiveStatus, view.lapsed?.code],
    ['lapsed', 'BUDGET_DISCARDED'],
    'the request reads lapsed, BUDGET_DISCARDED'
  );
  const e = await refused(decideApproval(fyo, id, person, APPROVER_TOKEN));
  t.equal(e?.code, 'NOT_FOUND', 'approving it: the budget is gone');
  const list = await read('list_approvals', { schemaName: 'Budget' });
  t.ok(
    list.approvals.every((x: Any) => x.schemaName === 'Budget'),
    'list_approvals filters by Budget'
  );
  t.end();
});

test("a revision keeps its base's year (verifier 233b S3-1): moved to 2027, refused; changed outside Pacioli, neither asked for nor approved", async (t) => {
  const r5 = {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [{ account: a.income, amount: '9500' }],
  };
  await write('set_budget', {
    name: 'Plan 2026 r5',
    revises: 'Plan 2026 r3a',
    ...r5,
  });
  const moved = await refused(
    write('set_budget', {
      budget: 'Plan 2026 r5',
      fromDate: '2027-01-01',
      toDate: '2027-12-31',
      annual: [{ account: a.income, amount: '9500' }],
    })
  );
  t.deepEqual(
    [
      moved?.code,
      moved?.details?.field,
      String(moved?.message).includes('Plan 2026 r3a'),
      (await budgetOf('Plan 2026 r5')).fromDate,
    ],
    ['VALIDATION_ERROR', 'fromDate', true, '2026-01-01'],
    'set_budget moving a revision to 2027 (revises kept, not passed): refused on fromDate, naming its base'
  );
  const dates = (name: string, year: number) =>
    fyo.db.update('Budget', {
      name,
      fromDate: `${year}-01-01`,
      toDate: `${year}-12-31`,
    });
  await dates('Plan 2026 r5', 2027);
  const asked = await refused(ask('Plan 2026 r5'));
  t.deepEqual(
    [asked?.code, asked?.details?.reason],
    ['VALIDATION_ERROR', 'BUDGET_REVISION_YEAR'],
    'its dates changed outside Pacioli: no request'
  );
  await dates('Plan 2026 r5', 2026);
  const id = (await ask('Plan 2026 r5')).approval.id;
  await dates('Plan 2026 r3a', 2027);
  const approve = await refused(
    decideApproval(fyo, id, person, APPROVER_TOKEN)
  );
  await dates('Plan 2026 r3a', 2026);
  t.deepEqual(
    [
      approve?.code,
      approve?.details?.reason,
      (await getApproval(fyo, id))?.status,
      (await budgetOf('Plan 2026 r3a')).status,
    ],
    ['VALIDATION_ERROR', 'BUDGET_REVISION_YEAR', 'pending', 'official'],
    "its base's year changed outside Pacioli: not approved, nothing superseded"
  );
  await write('discard_budget_draft', { budget: 'Plan 2026 r5' });
  t.end();
});

test('one account over two cost centres is one account (verifier 233b S4-3)', async (t) => {
  for (const name of ['Centre A (synthetic)', 'Centre B (synthetic)'])
    await fyo.doc.getNewDoc('CostCenter', { name }).sync();
  await write('set_budget', {
    name: 'Centres 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [
      {
        account: a.expense2,
        costCenter: 'Centre A (synthetic)',
        amount: '1200',
      },
      {
        account: a.expense2,
        costCenter: 'Centre B (synthetic)',
        amount: '2400',
      },
    ],
  });
  const out = await ask('Centres 2026');
  t.deepEqual(
    [
      out.budget.changes.length,
      out.budget.accountsChanging,
      (await read('get_budgets')).budgets.find(
        (b: Any) => b.name === 'Centres 2026'
      ).accountCount,
    ],
    [2, 1, 1],
    'two rows, one per centre; one account, as the Budgets card counts it'
  );
  await write('discard_budget_draft', { budget: 'Centres 2026' });
  t.end();
});

test('teardown', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
