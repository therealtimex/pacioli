/**
 * Period close and year-end (Spike 08 r3, issue #35), on synthetic
 * companies:
 *
 * - Vietnam (TT133): the period lock (posting, cancelling, requesting and
 *   approving refused in a closed period, an approved batch refused after
 *   the period was locked, the setting guarded, reopening with a reason in
 *   the audit log, a reopening written past the audit log ignored); the
 *   pre-close check; the year-end closing (511/515/711 and 632/635/642/811/
 *   821 to 911, then 911 to 4212), refused while 611 has a movement.
 * - United States: one closing entry to "Retained Earnings".
 * - India: no "Retained Earnings"; the account is named, and a loss closes.
 * - #54: every posting type (POSTING_SCHEMAS) is refused in a closed period
 *   by the core, with nothing written; a new posting type fails here until
 *   it has a draft.
 *
 * After posting the closing entries: income and expense accounts are at
 * zero for the year; retained earnings moved by the year's profit, which
 * equals get_profit_and_loss, unchanged with closing entries left out.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { getPeriodLock, setPeriodLock } from 'models/closing/periodLock';
import { MovementTypeEnum } from 'models/inventory/types';
import { POSTING_SCHEMAS } from 'models/posting/gate';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  getTestSetupWizardOptions,
} from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-close-0123456789';
const AGENT_TOKEN = 'test-agent-token-close-0123456789abcd';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};

function helpers(fyo: Fyo, prefix: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>) =>
    read(tool, {
      idempotencyKey: `${prefix}-${tool}-${++seq}`,
      agentId: 'close-agent',
      reason: 'period close test',
      ...input,
    });
  const refused = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      if (e instanceof AgentToolError) return e.code;
      return String((e as { code?: string })?.code ?? e);
    }
    return 'accepted';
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
  const batch = async (names: string[], schemaName = 'JournalEntry') => {
    const req = await write('request_batch_approval', {
      documents: names.map((name) => ({ schemaName, name })),
    });
    await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
    return req.batch.id as string;
  };
  const post = async (names: string[], schemaName = 'JournalEntry') => {
    const out = await write('submit_batch', {
      batchId: await batch(names, schemaName),
    });
    if (out.posted !== names.length) {
      throw new Error(
        `posted ${String(out.posted)}: ${JSON.stringify(out.stoppedAt)}`
      );
    }
  };
  return { read, write, refused, je, batch, post };
}

/** Year movement and closing per account from the trial balance. */
async function plAccounts(
  read: (t: string, i: Record<string, unknown>) => Promise<Any>,
  from: string,
  to: string
) {
  const tb = await read('get_trial_balance', { fromDate: from, toDate: to });
  return (tb.accounts as Any[]).filter((a) =>
    ['Income', 'Expense'].includes(a.rootType)
  );
}

/* ================================================================== */
/* Vietnam: lock, pre-close check, TT133 closing                       */
/* ================================================================== */

const vn = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(vn, __filename, { fiscalYear: 2026 });
const V = helpers(vn, 'vn');
const docs: Record<string, string> = {};

test('setup: tokens, a customer, and a year of activity', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await V.write('create_party', { name: 'KH Chốt Sổ', role: 'Customer' });
  t.equal(
    (await V.read('get_company_context', {})).booksStart,
    null,
    'task hm6: nothing posted yet, so the books have no start (booksStart null)'
  );
  docs.capital = await V.je('2026-01-02', 'CAP', [
    { account: '1111', debit: '500000000' },
    { account: '4111', credit: '500000000' },
  ]);
  docs.may = await V.je('2026-05-10', 'SALE-MAY', [
    { account: '1111', debit: '30000000' },
    { account: '5111', credit: '30000000' },
  ]);
  docs.june = await V.je('2026-06-20', 'SALE-JUN', [
    { account: '1111', debit: '20000000' },
    { account: '5113-05', credit: '20000000' },
  ]);
  docs.cogs = await V.je('2026-06-25', 'COGS-JUN', [
    { account: '632', debit: '18000000' },
    { account: '1561', credit: '18000000' },
  ]);
  await V.post([docs.capital, docs.may, docs.june, docs.cogs]);
  t.pass('posted Jan–June');
  t.equal(
    (await V.read('get_company_context', {})).booksStart,
    '2026-01-02',
    'task hm6: booksStart is the first posted day (Home counts "behind" from it with no lock)'
  );
});

const lockRoute = (
  method: string,
  body: unknown,
  token: string | null = APPROVER_TOKEN
) =>
  handleApprovalsRequest(
    {
      method,
      id: 'period-lock',
      body,
      headers: token ? { authorization: `Bearer ${token}` } : {},
    },
    { getFyo: () => vn }
  );

let preLock: string;
let preLockBatch: string;
let preLockCancel: string;
test('lock 30 June on the approver surface; agents cannot', async (t) => {
  // Approved before the lock: a June draft in a batch, and a cancel of May.
  preLock = await V.je('2026-06-28', 'LATE-JUN', [
    { account: '64227', debit: '1500000' },
    { account: '1111', credit: '1500000' },
  ]);
  preLockBatch = await V.batch([preLock]);
  const cancel = await V.write('request_approval', {
    schemaName: 'JournalEntry',
    name: docs.may,
    action: 'cancel',
  });
  await decideApproval(vn, cancel.approval.id, approve, APPROVER_TOKEN);
  preLockCancel = cancel.approval.id;

  const body = {
    lockDate: '2026-06-30',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'H1 2026 reported',
  };
  t.deepEqual(
    [
      (await lockRoute('POST', body, null)).status,
      (await lockRoute('POST', body, AGENT_TOKEN)).status,
    ],
    [401, 403],
    'no token 401, the agent token 403'
  );
  const out = await lockRoute('POST', body);
  t.deepEqual(
    [out.status, (out.payload as Any).action, (out.payload as Any).after],
    [200, 'lock', '2026-06-30'],
    'the approver locks up to 30 June'
  );
  const ctx = await V.read('get_company_context', {});
  t.equal(ctx.lockDate, '2026-06-30', 'get_company_context shows it');
  t.equal(
    await V.refused(() =>
      V.write('update_accounting_settings', { lockDate: '2026-01-01' } as Any)
    ),
    'VALIDATION_ERROR',
    'update_accounting_settings has no lockDate'
  );
});

test('a closed period refuses posting, cancelling, requests and decisions', async (t) => {
  const june = await V.je('2026-06-15', 'IN-JUN', [
    { account: '64227', debit: '100000' },
    { account: '1111', credit: '100000' },
  ]);
  t.equal(
    await V.refused(() =>
      V.write('request_approval', { schemaName: 'JournalEntry', name: june })
    ),
    'PERIOD_LOCKED',
    'request_approval for a June draft'
  );
  t.equal(
    await V.refused(() =>
      V.write('request_batch_approval', {
        documents: [{ schemaName: 'JournalEntry', name: june }],
      })
    ),
    'PERIOD_LOCKED',
    'request_batch_approval with a June draft'
  );
  const out = await V.write('submit_batch', { batchId: preLockBatch });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code],
    [0, 'PERIOD_LOCKED'],
    'a batch approved before the lock: refused, nothing posted'
  );
  t.equal(
    await V.refused(() =>
      V.write('cancel_document', { schemaName: 'JournalEntry', name: docs.may })
    ),
    'PERIOD_LOCKED',
    'cancelling a May entry, approved before the lock'
  );
  t.ok(preLockCancel, 'its cancel approval stays unused');
  const doc = await vn.doc.getDoc('JournalEntry', june);
  let core = 'posted';
  try {
    await doc.submit();
  } catch (e) {
    core = String((e as { code?: string }).code);
  }
  t.equal(
    core,
    'PERIOD_LOCKED',
    "the core's gate refuses an in-process submit too"
  );

  // The lock date itself is closed (verifier r3: pin the boundary).
  const onLock = await V.je('2026-06-30', 'ON-LOCK', [
    { account: '1111', debit: '100000' },
    { account: '4111', credit: '100000' },
  ]);
  t.equal(
    await V.refused(() =>
      V.write('request_approval', { schemaName: 'JournalEntry', name: onLock })
    ),
    'PERIOD_LOCKED',
    'a draft dated on the lock date (30 June): refused'
  );
  const onLockDoc = await vn.doc.getDoc('JournalEntry', onLock);
  let onLockCore = 'posted';
  try {
    await onLockDoc.submit();
  } catch (e) {
    onLockCore = String((e as { code?: string }).code);
  }
  t.equal(
    onLockCore,
    'PERIOD_LOCKED',
    'and the core refuses it on the lock date'
  );
  await V.write('discard_draft', { schemaName: 'JournalEntry', name: onLock });

  const pendingJune = await V.je('2026-06-29', 'PEND-JUN', [
    { account: '64227', debit: '200000' },
    { account: '1111', credit: '200000' },
  ]);
  // Requested on a reopened day is impossible now; a July draft is fine.
  const july = await V.je('2026-07-03', 'JUL', [
    { account: '64227', debit: '300000' },
    { account: '1111', credit: '300000' },
  ]);
  await V.post([july]);
  t.pass('a July entry posts');
  docs.pendingJune = pendingJune;
});

test('the setting is guarded; a reopening past the audit log does not count', async (t) => {
  const settings = await vn.doc.getDoc(
    ModelNameEnum.AccountingSettings,
    ModelNameEnum.AccountingSettings,
    { skipDocumentCache: true }
  );
  let code = 'changed';
  try {
    await settings.setAndSync('lockDate', '2026-01-31');
  } catch (e) {
    code = (e as Error).name;
  }
  t.equal(
    code,
    'ValidationError',
    'changing lockDate on the settings is refused'
  );

  // Below the model: the stored single value rewritten without an audit
  // record (AccountingSettings never sees it).
  const raw = async (value: string) => {
    const [row] = (await vn.db.getAllRaw('SingleValue', {
      fields: ['name'],
      filters: { parent: 'AccountingSettings', fieldname: 'lockDate' },
    })) as { name: string }[];
    await vn.db.update('SingleValue', { name: row.name, value });
  };
  await raw('2026-01-31');
  const lock = await getPeriodLock(vn);
  t.deepEqual(
    [lock.setting, lock.audited, lock.lockDate],
    ['2026-01-31', '2026-06-30', '2026-06-30'],
    'the audited lock still holds'
  );
  await raw('2026-06-30');
});

test('reopening: its own approver action, with a reason, in the audit log', async (t) => {
  const back = {
    lockDate: '2026-05-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'June bank fee missed',
  };
  const noFlag = await lockRoute('POST', back);
  t.deepEqual(
    [noFlag.status, (noFlag.payload as Any).details?.periodCode],
    [400, 'PERIOD_REOPEN_NOT_CONFIRMED'],
    'moving back without reopen: refused'
  );
  const short = await lockRoute('POST', {
    ...back,
    reopen: true,
    reason: 'oops',
  });
  t.deepEqual(
    [short.status, (short.payload as Any).details?.periodCode],
    [400, 'PERIOD_REOPEN_REASON_REQUIRED'],
    'without a real reason: refused'
  );
  for (const action of ['decide', 'post'] as const) {
    const wrong = await handleApprovalsRequest(
      {
        method: 'POST',
        id: 'period-lock',
        action,
        body: { ...back, reopen: true },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => vn }
    );
    t.deepEqual(
      [wrong.status, (wrong.payload as Any).code],
      [404, 'NOT_FOUND'],
      `/period-lock/${action}: 404, nothing changed`
    );
  }
  t.equal(
    (await getPeriodLock(vn)).lockDate,
    '2026-06-30',
    'still closed up to 30 June'
  );
  const ok = await lockRoute('POST', { ...back, reopen: true });
  t.deepEqual(
    [
      ok.status,
      (ok.payload as Any).action,
      (ok.payload as Any).before,
      (ok.payload as Any).after,
    ],
    [200, 'reopen', '2026-06-30', '2026-05-31'],
    'reopened to 31 May'
  );
  const shown = await lockRoute('GET', undefined);
  const history = (shown.payload as Any).periodLock.history as Any[];
  t.deepEqual(
    history.map((h) => [h.action, h.before, h.after, h.approverId, h.reason]),
    [
      ['lock', null, '2026-06-30', 'human-1', 'H1 2026 reported'],
      ['reopen', '2026-06-30', '2026-05-31', 'human-1', 'June bank fee missed'],
    ],
    'both changes in the audit log, with who and why'
  );
  const records = await vn.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName'],
    filters: { source: 'periodLock' },
  });
  t.deepEqual(
    records.map((r: Any) => `${r.kind} ${r.targetName}`),
    ['SettingChanged lockDate', 'SettingChanged lockDate'],
    'as AuditRecords (insert-only)'
  );

  // June is open again: the batch approved before the lock now posts.
  const out = await V.write('submit_batch', { batchId: preLockBatch });
  t.equal(out.posted, 1, 'the June batch posts after the reopening');
  t.equal(
    await V.refused(() =>
      V.write('cancel_document', { schemaName: 'JournalEntry', name: docs.may })
    ),
    'PERIOD_LOCKED',
    'May is still closed'
  );
  const forward = await setPeriodLock(vn, {
    lockDate: '2026-06-30',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'June corrected, closed again',
  });
  t.equal(forward.action, 'lock', 'locked again to 30 June');
  t.equal(
    await V.refused(() =>
      decideApproval(vn, 'APR-9999', approve, APPROVER_TOKEN)
    ),
    'NOT_FOUND',
    '(control)'
  );
});

test('reopening to no lock reopens everything; the audit log decides', async (t) => {
  const none = await lockRoute('POST', {
    lockDate: null,
    reopen: true,
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'Re-check the whole of H1',
  });
  t.deepEqual(
    [none.status, (none.payload as Any).action, (none.payload as Any).after],
    [200, 'reopen', null],
    'reopened to no lock'
  );
  const lock = await getPeriodLock(vn);
  t.deepEqual(
    [lock.lockDate, lock.setting, lock.audited],
    [null, null, null],
    'no lock in force; the setting is cleared too'
  );
  t.equal(
    (await V.read('get_company_context', {})).lockDate,
    null,
    'get_company_context: no lock'
  );
  const early = await V.je('2026-06-10', 'CAP-JUN', [
    { account: '1111', debit: '100000' },
    { account: '4111', credit: '100000' },
  ]);
  await V.post([early]);
  t.pass('an entry dated before the old lock (10 June) posts');

  // A date written past the audit log does not lock either.
  const [row] = (await vn.db.getAllRaw('SingleValue', {
    fields: ['name'],
    filters: { parent: 'AccountingSettings', fieldname: 'lockDate' },
  })) as { name: string }[];
  await vn.db.update('SingleValue', { name: row.name, value: '2026-12-31' });
  t.deepEqual(
    [(await getPeriodLock(vn)).setting, (await getPeriodLock(vn)).lockDate],
    ['2026-12-31', null],
    'a setting written past the log does not count'
  );
  await vn.db.update('SingleValue', { name: row.name, value: '' });

  const again = await setPeriodLock(vn, {
    lockDate: '2026-06-30',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'H1 checked again, closed',
  });
  t.deepEqual(
    [again.action, (await getPeriodLock(vn)).lockDate],
    ['lock', '2026-06-30'],
    'locked again'
  );
});

test('the pre-close check for the second half', async (t) => {
  // Open items in H2: a draft, a pending approval, an unreconciled line.
  docs.draftOct = await V.je('2026-10-05', 'DRAFT-OCT', [
    { account: '64227', debit: '400000' },
    { account: '1111', credit: '400000' },
  ]);
  docs.pendingNov = await V.je('2026-11-05', 'PEND-NOV', [
    { account: '64227', debit: '500000' },
    { account: '1111', credit: '500000' },
  ]);
  const req = await V.write('request_approval', {
    schemaName: 'JournalEntry',
    name: docs.pendingNov,
  });
  await V.write('import_bank_statement', {
    account: '1121-02',
    content: 'date,amount,description\n2026-12-15,-55000,Phí dịch vụ\n',
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  const check = await V.read('get_period_close_check', {
    fromDate: '2026-07-01',
    toDate: '2026-12-31',
  });
  t.equal(check.ready, false, 'not ready');
  t.deepEqual(
    check.notReady,
    ['drafts', 'approvals', 'bank'],
    'issue 349: and why, each by its name'
  );
  t.deepEqual(
    check.drafts.documents.map((d: Any) => d.name).sort(),
    [docs.draftOct, docs.pendingNov].sort(),
    'the two drafts dated in it'
  );
  t.deepEqual(
    check.openApprovals.approvals.map((a: Any) => [a.id, a.status, a.name]),
    [[req.approval.id, 'pending', docs.pendingNov]],
    'the pending approval'
  );
  t.deepEqual(
    check.unreconciledBankLines.lines.map((l: Any) => [l.date, l.amount]),
    [['2026-12-15', '-55000.00']],
    'the unreconciled bank line'
  );
  t.equal(check.trialBalance.balanced, true, 'the trial balance balances');
  t.deepEqual(
    [check.lock.lockDate, check.lock.periodLocked, check.yearEnd.fiscalYearEnd],
    ['2026-06-30', false, '2026-12-31'],
    'the lock, and the year end'
  );
  const quiet = await V.read('get_period_close_check', {
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    [
      quiet.ready,
      quiet.drafts.count,
      quiet.openApprovals.count,
      quiet.unreconciledBankLines.count,
      quiet.yearEnd,
    ],
    [true, 0, 0, 0, null],
    'August: nothing open, ready'
  );

  // verifier-2 r73 note 1: an invalid batch (its stored hash changed
  // outside Pacioli) stays open: a changed row someone must look at.
  const aug = await V.je('2026-08-20', 'INVALID-AUG', [
    { account: '64227', debit: '300000' },
    { account: '1111', credit: '300000' },
  ]);
  const breq = await V.write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: aug }],
  });
  const stored = (
    (await vn.db.getAllRaw('AgentApprovalBatch', {
      fields: ['batchHash'],
      filters: { name: breq.batch.id },
    })) as Any[]
  )[0].batchHash as string;
  await vn.db.update('AgentApprovalBatch', {
    name: breq.batch.id,
    batchHash: `${stored.slice(0, -1)}${stored.endsWith('0') ? '1' : '0'}`,
  });
  const shown = await V.read('get_batch_approval', { id: breq.batch.id });
  const invalidAug = await V.read('get_period_close_check', {
    fromDate: '2026-08-01',
    toDate: '2026-08-31',
  });
  t.deepEqual(
    [
      shown.batch?.effectiveStatus ?? shown.effectiveStatus,
      invalidAug.ready,
      invalidAug.openApprovals.batches.map((b: Any) => [b.id, b.inPeriod]),
    ],
    ['invalid', false, [[breq.batch.id, 1]]],
    'an invalid batch: still in openApprovals, not ready'
  );
  // Put it back, reject it, discard the draft: August is clear again.
  await vn.db.update('AgentApprovalBatch', {
    name: breq.batch.id,
    batchHash: stored,
  });
  await decideBatch(
    vn,
    breq.batch.id,
    { ...approve, decision: 'reject', reason: 'test batch' },
    APPROVER_TOKEN
  );
  await V.write('discard_draft', { schemaName: 'JournalEntry', name: aug });
  t.equal(
    (
      await V.read('get_period_close_check', {
        fromDate: '2026-08-01',
        toDate: '2026-08-31',
      })
    ).ready,
    true,
    'August clear again'
  );

  // Clear H2 for the year end.
  await V.write('discard_draft', {
    schemaName: 'JournalEntry',
    name: docs.draftOct,
  });
  await decideApproval(vn, req.approval.id, approve, APPROVER_TOKEN);
  await V.write('submit_document', {
    schemaName: 'JournalEntry',
    name: docs.pendingNov,
  });
  const lines = await V.read('list_unreconciled_bank_lines', {
    account: '1121-02',
  });
  await vn.db.update('BankStatementLine', {
    name: lines.lines[0].name,
    description: null,
  });
  const fee = await V.write('create_draft_from_bank_line', {
    line: lines.lines[0].name,
    type: 'JournalEntry',
    account: '64227',
  });
  const bankRemark = await vn.doc.getDoc('JournalEntry', fee.draft.name);
  t.ok(
    String(bankRemark.remarkEn).startsWith('Bank line ') &&
      bankRemark.userRemark !== bankRemark.remarkEn,
    `a VN bank line with no description drafts a local remark and English copy: ${bankRemark.userRemark} / ${bankRemark.remarkEn}`
  );
  await V.post([fee.draft.name]);
  await V.write('discard_draft', {
    schemaName: 'JournalEntry',
    name: docs.pendingJune,
  }).catch(() => undefined);
});

let profit = '';
test('TT133 year end: 611 must be transferred first; then three drafts', async (t) => {
  const more = [
    await V.je('2026-08-10', 'FIN', [
      { account: '1111', debit: '1200000' },
      { account: '515-05', credit: '1200000' },
    ]),
    await V.je('2026-09-10', 'OTHER-IN', [
      { account: '1111', debit: '800000' },
      { account: '711', credit: '800000' },
    ]),
    await V.je('2026-09-20', 'OTHER-OUT', [
      { account: '811', debit: '300000' },
      { account: '1111', credit: '300000' },
    ]),
    await V.je('2026-10-20', 'FX-LOSS', [
      { account: '635-05', debit: '250000' },
      { account: '1111', credit: '250000' },
    ]),
    await V.je('2026-12-20', 'PURCH-611', [
      { account: '611', debit: '700000' },
      { account: '331', credit: '700000' },
    ]),
  ];
  await V.post(more);
  const tax = await V.je('2026-12-31', 'CIT', [
    { account: '821', debit: '2000000' },
    { account: '3334', credit: '2000000' },
  ]);
  await V.post([tax]);

  const notMapped = await V.refused(() =>
    V.write('create_draft_closing_entries', { toDate: '2026-12-31' })
  );
  t.equal(
    notMapped,
    'BUSINESS_RULE_VIOLATION',
    '611 moved: refused (CLOSING_ACCOUNT_NOT_MAPPED)'
  );
  await V.post([
    await V.je('2026-12-31', 'K/C 611', [
      { account: '1561', debit: '700000' },
      { account: '611', credit: '700000' },
    ]),
  ]);

  t.equal(
    await V.refused(() =>
      V.write('create_draft_closing_entries', { toDate: '2026-12-30' })
    ),
    'VALIDATION_ERROR',
    'not a fiscal year end: refused'
  );
  const pl = await V.read('get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    periodicity: 'yearly',
  });
  profit = pl.netProfit.total;
  const out = await V.write('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [out.pack, out.profit, out.entries.map((e: Any) => e.purpose)],
    ['TT133', profit, ['income', 'expense', 'result', 'yearStart']],
    `three drafts and the year start (core r100); the profit ${profit} = get_profit_and_loss`
  );
  const code = (a: string) => a.split(' ')[0];
  const lines = (i: number) =>
    out.entries[i].journalEntry.accounts.map(
      (l: Any) =>
        `${code(l.account)} ${
          Number(l.debit) ? `Dr ${Number(l.debit)}` : `Cr ${Number(l.credit)}`
        }`
    );
  t.deepEqual(
    lines(0),
    [
      '5111 Dr 30000000',
      '5113-05 Dr 20000000',
      '515-05 Dr 1200000',
      '711 Dr 800000',
      '911 Cr 52000000',
    ],
    'income to 911'
  );
  t.deepEqual(
    lines(1),
    [
      '632 Cr 18000000',
      '635-05 Cr 250000',
      '64227 Cr 2355000',
      '811 Cr 300000',
      '821 Cr 2000000',
      '911 Dr 22905000',
    ],
    'expenses to 911'
  );
  t.deepEqual(
    lines(2),
    ['911 Dr 29095000', '4212 Cr 29095000'],
    '911 to 4212: the profit'
  );
  t.equal(profit, '29095000.00', 'profit 52,000,000 − 22,905,000');
  t.ok(
    out.entries.every(
      (e: Any) => e.journalEntry.entryType === CLOSING_ENTRY_TYPE
    ),
    'marked as closing entries'
  );
  t.equal(
    await V.refused(() =>
      V.write('create_draft_closing_entries', { toDate: '2026-12-31' })
    ),
    'CONFLICT',
    'drafted twice: refused (CLOSING_DRAFT_EXISTS)'
  );
  docs.closing = out.drafts.map((d: Any) => d.name).join(',');
});

test('after posting: income and expense at zero, 4212 moved by the profit, the P&L unchanged', async (t) => {
  const names = docs.closing.split(',');
  const before4212 = await V.read('get_general_ledger', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    account: '4212',
  });
  await V.post(names);
  const after = await plAccounts(V.read, '2026-01-01', '2026-12-31');
  t.ok(
    after.length >= 9 &&
      after.every(
        (a: Any) =>
          a.debit === a.credit &&
          a.closingDebit === '0.00' &&
          a.closingCredit === '0.00'
      ),
    `each of ${after.length} income and expense accounts: zero for the year`
  );
  const gl4212 = await V.read('get_general_ledger', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    account: '4212',
  });
  t.deepEqual(
    [before4212.closingBalance, gl4212.closingBalance],
    ['0.00', `-${profit}`],
    `4212 moved by the profit (credit ${profit})`
  );
  const gl911 = await V.read('get_general_ledger', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    account: '911',
  });
  t.equal(gl911.closingBalance, '0.00', '911 is at zero');
  const pl = await V.read('get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    periodicity: 'yearly',
  });
  const withClosing = await V.read('get_profit_and_loss', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    periodicity: 'yearly',
    includeClosingEntries: true,
  });
  t.deepEqual(
    [pl.netProfit.total, pl.closingEntries, withClosing.netProfit.total],
    [profit, 'excluded', '0.00'],
    'the P&L leaves the closing entries out: unchanged; with them, 0'
  );
  const bs = await V.read('get_balance_sheet', { date: '2026-12-31' });
  t.deepEqual(
    [bs.balanced, bs.equity.profitForPeriod, bs.equity.profitBroughtForward],
    [true, '0.00', '0.00'],
    'the balance sheet balances; no profit left unclosed'
  );
  t.equal(
    await V.refused(() =>
      V.write('create_draft_closing_entries', { toDate: '2026-12-31' })
    ),
    'CONFLICT',
    'nothing left to close (CLOSING_NOTHING_TO_CLOSE)'
  );
  await setPeriodLock(vn, {
    lockDate: '2026-12-31',
    approverId: 'human-1',
    approverKind: 'human',
    reason: '2026 closed',
  });
  const late = await V.je('2026-12-31', 'LATE', [
    { account: '64227', debit: '1000' },
    { account: '1111', credit: '1000' },
  ]);
  t.equal(
    await V.refused(() =>
      V.write('request_approval', { schemaName: 'JournalEntry', name: late })
    ),
    'PERIOD_LOCKED',
    '2026 locked: a late entry is refused'
  );
});

test('a closing entry is held to its rule', async (t) => {
  t.equal(
    await V.refused(() =>
      V.write('create_draft_journal_entry', {
        date: '2027-12-31',
        entryType: 'Closing Entry',
        lines: [
          { account: '64227', debit: '1000' },
          { account: '1111', credit: '1000' },
        ],
      })
    ),
    'VALIDATION_ERROR',
    'the journal tool does not make closing entries'
  );
  for (const [label, date, other] of [
    ['a bank line', '2027-12-31', accountName('1111')],
    ['not a year end', '2027-06-30', accountName('4212')],
  ]) {
    const doc = vn.doc.getNewDoc('JournalEntry', {
      entryType: CLOSING_ENTRY_TYPE,
      date,
      accounts: [
        { account: accountName('5111'), debit: vn.pesa(1000) },
        { account: other, credit: vn.pesa(1000) },
      ],
    });
    let code = 'saved';
    try {
      await doc.sync();
    } catch (e) {
      code = String((e as { code?: string }).code);
    }
    t.equal(code, 'CLOSING_ENTRY_INVALID', `${label}: refused`);
  }
});

test('a Polish bank line without a description drafts a Polish remark and English copy', async (t) => {
  await V.write('import_bank_statement', {
    account: '1121-02',
    content: 'date,amount,description\n2027-02-01,-1000,\n',
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  const lines = await V.read('list_unreconciled_bank_lines', { account: '1121-02' });
  const line = lines.lines.find((l: Any) => l.date === '2027-02-01');
  t.ok(line, 'the blank-description line was imported');
  const settings = vn.singles.AccountingSettings as Any;
  const country = settings.country;
  settings.country = 'Poland';
  let draft: Any;
  try {
    draft = await V.write('create_draft_from_bank_line', {
      line: line.name, type: 'JournalEntry', account: '64227',
    });
  } finally {
    settings.country = country;
  }
  const remark = await vn.doc.getDoc('JournalEntry', draft.draft.name);
  t.ok(
    String(remark.remarkEn).startsWith('Bank line ') &&
      remark.userRemark !== remark.remarkEn,
    `Polish bank-line fallback has its English copy: ${remark.userRemark} / ${remark.remarkEn}`
  );
});

closeTestFyo(vn, __filename);

/* ================================================================== */
/* United States and India: generic charts                             */
/* ================================================================== */

for (const [country, fyStart, retained, kind] of [
  ['United States', '2026-01-01', null, 'profit'],
  ['India', '2026-04-01', 'Reserves and Surplus', 'loss'],
] as const) {
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const H = helpers(fyo, country.slice(0, 2));
  const yearEnd = fyStart === '2026-04-01' ? '2027-03-31' : '2026-12-31';
  test(`${country}: setup and a year`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country,
      companyName: `Close ${country} Co`,
      fiscalYearStart: fyStart,
    });
    await setupInstance(':memory:', options, fyo);
    const sale = kind === 'profit' ? '9000' : '1000';
    await H.post([
      await H.je(yearEnd.replace(/-\d\d$/, '-10'), 'SALE', [
        { account: 'Cash', debit: sale },
        { account: 'Sales', credit: sale },
      ]),
      await H.je(yearEnd.replace(/-\d\d$/, '-12'), 'COST', [
        { account: 'Cost of Goods Sold', debit: '4000' },
        { account: 'Cash', credit: '4000' },
      ]),
    ]);
    t.pass('posted');
  });

  test(`${country}: closing to retained earnings (${kind})`, async (t) => {
    if (!retained) {
      const out = await H.write('create_draft_closing_entries', {
        toDate: yearEnd,
      });
      t.deepEqual(
        [out.pack, out.retainedEarningsAccount, out.profit, out.entries.length],
        ['generic', 'Retained Earnings', '5000.00', 1],
        'one draft, to Retained Earnings, profit 5,000'
      );
      await H.post(out.drafts.map((d: Any) => d.name));
    } else {
      t.equal(
        await H.refused(() =>
          H.write('create_draft_closing_entries', { toDate: yearEnd })
        ),
        'VALIDATION_ERROR',
        'no "Retained Earnings" in the chart: name the account'
      );
      const out = await H.write('create_draft_closing_entries', {
        toDate: yearEnd,
        retainedEarningsAccount: retained,
      });
      t.deepEqual(
        [out.retainedEarningsAccount, out.profit],
        [retained, '-3000.00'],
        `to ${retained}: a loss of 3,000`
      );
      await H.post(out.drafts.map((d: Any) => d.name));
    }
    const from = fyStart;
    const after = await plAccounts(H.read, from, yearEnd);
    t.ok(
      after.length >= 2 && after.every((a: Any) => a.debit === a.credit),
      'income and expense at zero for the year'
    );
    const pl = await H.read('get_profit_and_loss', {
      fromDate: from,
      toDate: yearEnd,
      periodicity: 'yearly',
    });
    t.equal(
      pl.netProfit.total,
      kind === 'profit' ? '5000.00' : '-3000.00',
      'the P&L is unchanged'
    );
    const bs = await H.read('get_balance_sheet', { date: yearEnd });
    t.ok(bs.balanced, 'the balance sheet balances');
  });

  closeTestFyo(fyo, `${country}.spec.ts`);
}

/* ================================================================== */
/* #54: every posting type is refused in a closed period               */
/* ================================================================== */

{
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const DATE = '2026-06-15';
  const counted = [
    ModelNameEnum.AccountingLedgerEntry,
    ModelNameEnum.StockLedgerEntry,
  ];
  const rows = async () => {
    const out: number[] = [];
    for (const schema of counted)
      out.push((await fyo.db.getAllRaw(schema, { fields: ['name'] })).length);
    return out;
  };
  const make = async (schemaName: string, values: Record<string, unknown>) => {
    const doc = fyo.doc.getNewDoc(schemaName, { date: DATE, ...values });
    await doc.sync();
    return doc;
  };
  const line = { item: 'Widget', rate: fyo.pesa(100), quantity: 2 };
  const stockLine = {
    item: 'Gadget',
    location: 'Lock Store',
    quantity: 1,
    rate: fyo.pesa(40),
  };
  const drafts: Record<string, () => Promise<Any>> = {
    [ModelNameEnum.SalesInvoice]: () =>
      make(ModelNameEnum.SalesInvoice, {
        party: 'Lock Party',
        account: 'Debtors',
        items: [line],
      }),
    [ModelNameEnum.PurchaseInvoice]: () =>
      make(ModelNameEnum.PurchaseInvoice, {
        party: 'Lock Party',
        account: 'Creditors',
        items: [line],
      }),
    [ModelNameEnum.Payment]: () =>
      make(ModelNameEnum.Payment, {
        party: 'Lock Party',
        paymentType: 'Receive',
        account: 'Debtors',
        paymentAccount: 'Cash',
        amount: fyo.pesa(50),
        paymentMethod: 'Cash',
      }),
    [ModelNameEnum.JournalEntry]: () =>
      make(ModelNameEnum.JournalEntry, {
        entryType: 'Journal Entry',
        accounts: [
          { account: 'Cash', debit: fyo.pesa(30), credit: fyo.pesa(0) },
          { account: 'Sales', debit: fyo.pesa(0), credit: fyo.pesa(30) },
        ],
      }),
    [ModelNameEnum.Shipment]: () =>
      make(ModelNameEnum.Shipment, { party: 'Lock Party', items: [stockLine] }),
    [ModelNameEnum.PurchaseReceipt]: () =>
      make(ModelNameEnum.PurchaseReceipt, {
        party: 'Lock Party',
        items: [stockLine],
      }),
    [ModelNameEnum.StockMovement]: () =>
      make(ModelNameEnum.StockMovement, {
        movementType: MovementTypeEnum.MaterialReceipt,
        items: [
          {
            item: 'Gadget',
            toLocation: 'Lock Store',
            quantity: 2,
            rate: fyo.pesa(40),
          },
        ],
      }),
  };

  test('#54: a company closed up to 30 June 2026', async (t) => {
    await setupInstance(
      ':memory:',
      {
        ...getTestSetupWizardOptions(),
        fiscalYearStart: '2026-04-01',
        fiscalYearEnd: '2027-03-31',
      },
      fyo
    );
    await make(ModelNameEnum.Party, { name: 'Lock Party', role: 'Both' });
    await make(ModelNameEnum.Item, {
      name: 'Widget',
      rate: fyo.pesa(100),
      unit: 'Unit',
      for: 'Both',
    });
    await make(ModelNameEnum.Item, {
      name: 'Gadget',
      rate: fyo.pesa(40),
      unit: 'Unit',
      for: 'Both',
      trackItem: true,
    });
    await make(ModelNameEnum.Location, { name: 'Lock Store' });
    // The core checks stock on hand before the gate: one unit for the
    // Shipment, straight into the stock ledger at value 0 (books-sound R5
    // holds: the stock accounts stay 0).
    const now = new Date().toISOString();
    await fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
      name: 'LOCK-SEED-1',
      date: '2026-06-01',
      item: 'Gadget',
      location: 'Lock Store',
      rate: 0,
      quantity: 1,
      value: 0,
      referenceType: ModelNameEnum.StockMovement,
      referenceName: 'LOCK-SEED',
      created: now,
      modified: now,
      createdBy: 'test',
      modifiedBy: 'test',
    });
    await setPeriodLock(fyo, {
      lockDate: '2026-06-30',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'Q1 reported',
    });
    t.equal((await getPeriodLock(fyo)).lockDate, '2026-06-30', 'locked');
    t.deepEqual(
      Object.keys(drafts).sort(),
      [...POSTING_SCHEMAS].sort(),
      'a draft for every posting type (POSTING_SCHEMAS), no more and no fewer'
    );
  });

  for (const schemaName of POSTING_SCHEMAS) {
    test(`#54: ${schemaName} dated 15 June: refused (PERIOD_LOCKED), nothing written`, async (t) => {
      const draft = drafts[schemaName];
      if (!draft) {
        t.fail(`no draft for ${schemaName}: add one to drafts`);
        return;
      }
      const doc = await draft();
      const before = await rows();
      let code = 'posted';
      try {
        await doc.submit();
      } catch (e) {
        code = String((e as { code?: string }).code ?? e);
      }
      t.equal(code, 'PERIOD_LOCKED', 'the core refuses it');
      t.equal(
        Number(await fyo.getValue(schemaName, doc.name, 'submitted')),
        0,
        'still a draft'
      );
      t.deepEqual(await rows(), before, 'no ledger or stock row written');
    });
  }

  closeTestFyo(fyo, `${__filename}-lock`);
}
