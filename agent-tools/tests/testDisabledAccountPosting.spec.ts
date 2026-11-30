/**
 * Core-task r9, the follow-ups queue's item 1: nothing posts to a disabled
 * account.
 *
 * `set_account_disabled` refuses while drafts name the account, and the
 * draft tools refuse a disabled one; the core must hold too, for a draft
 * that reaches submit with a line on an account disabled since (outside
 * the tools, an older file). Here accounts are disabled directly, as the
 * core sees it. Each path refuses with ACCOUNT_DISABLED, naming the
 * account:
 * - request_approval, request_batch_approval;
 * - deciding an approval or a batch;
 * - submit_document and submit_batch of drafts approved while it was
 *   enabled (the core's gate);
 * - an in-process submit with no approval (the gate checks it first);
 * - a journal entry, a sales invoice (its item's income account) and a
 *   payment (its cash account).
 * A cancel of a posted document on a now-disabled account still works, and
 * enabling the account again lets the draft post. A synthetic India
 * company; made-up names and amounts.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-disabled-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const EXPENSE = 'Disabled Test Expense';
const INCOME = 'Disabled Test Income';
const BANK = 'Disabled Test Bank';
const approve = {
  decision: 'approve' as const,
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `disabled-${tool}-${++seq}`,
    agentId: 'disabled-agent',
    reason: 'disabled account test',
    ...input,
  });
async function refusal(fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (e) {
    if (e instanceof AgentToolError)
      return {
        code: e.code,
        field: e.details?.field,
        accounts: e.details?.accounts,
        message: e.message,
      };
    return { code: String((e as { code?: string }).code), message: String(e) };
  }
  return { code: 'accepted' };
}
const setDisabled = (name: string, disabled: boolean) =>
  fyo.db.update('Account', { name, disabled });
const je = async (ref: string, account = EXPENSE) =>
  (
    await write('create_draft_journal_entry', {
      date: '2026-10-10',
      referenceNumber: ref,
      lines: [
        { account, debit: '100.00' },
        { account: 'Cash', credit: '100.00' },
      ],
    })
  ).name as string;
const ledgerCount = async () => fyo.db.count('AccountingLedgerEntry');

test('setup: tokens, accounts, an item and a customer', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, parentAccount, rootType, accountType] of [
    [EXPENSE, 'Indirect Expenses', 'Expense', ''],
    [INCOME, 'Direct Income', 'Income', 'Income Account'],
    [BANK, 'Bank Accounts', 'Asset', 'Bank'],
  ]) {
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType,
        accountType,
        isGroup: false,
      })
      .sync();
  }
  await write('create_party', {
    name: 'Disabled Test Customer',
    role: 'Customer',
  });
  await write('create_item', {
    name: 'Disabled Test Widget',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: INCOME,
    expenseAccount: EXPENSE,
    rate: '100.00',
    tax: null,
  });
  t.pass('ready');
});

test('requests refuse a draft on a disabled account, naming it', async (t) => {
  const name = await je('REQ-1');
  await setDisabled(EXPENSE, true);
  const single = await refusal(() =>
    write('request_approval', { schemaName: 'JournalEntry', name })
  );
  t.deepEqual(
    [single.code, single.field, single.accounts],
    ['ACCOUNT_DISABLED', 'name', [EXPENSE]],
    'request_approval: ACCOUNT_DISABLED on name, naming the account'
  );
  t.ok(single.message?.includes(`"${EXPENSE}"`), 'the message names it');
  const batch = await refusal(() =>
    write('request_batch_approval', {
      documents: [{ schemaName: 'JournalEntry', name }],
    })
  );
  t.deepEqual(
    [batch.code, batch.field, batch.accounts],
    ['ACCOUNT_DISABLED', 'documents[0].name', [EXPENSE]],
    'request_batch_approval: ACCOUNT_DISABLED on documents[0].name'
  );
  t.equal(await fyo.db.count('AgentApproval'), 0, 'no approval recorded');

  await setDisabled(EXPENSE, false);
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  const before = await ledgerCount();
  await write('submit_document', { schemaName: 'JournalEntry', name });
  t.ok(
    (await ledgerCount()) > before,
    'enabled again: it requests, is approved and posts'
  );
});

test('approved while enabled, disabled before posting: the gate refuses', async (t) => {
  const name = await je('GATE-1');
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  await setDisabled(EXPENSE, true);
  const before = await ledgerCount();
  const out = await refusal(() =>
    write('submit_document', { schemaName: 'JournalEntry', name })
  );
  t.deepEqual(
    [out.code, out.accounts],
    ['ACCOUNT_DISABLED', [EXPENSE]],
    'submit_document: ACCOUNT_DISABLED from the core gate'
  );
  t.equal(await ledgerCount(), before, 'nothing posted');
  const doc = await fyo.doc.getDoc('JournalEntry', name, {
    skipDocumentCache: true,
  } as Any);
  t.notOk(doc.submitted, 'it stays a draft');

  // Requested while enabled, disabled before the decision.
  const late = await je('DECIDE-1', 'Cash');
  await setDisabled(EXPENSE, false);
  const lateName = await je('DECIDE-2');
  const lateReq = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: lateName,
  });
  await setDisabled(EXPENSE, true);
  const decided = await refusal(() =>
    decideApproval(fyo, lateReq.approval.id, approve, APPROVER_TOKEN)
  );
  t.deepEqual(
    [decided.code, decided.field],
    ['ACCOUNT_DISABLED', 'id'],
    'deciding an approval: ACCOUNT_DISABLED on id'
  );
  t.ok(late, 'a draft on other accounts is unaffected');

  // The core itself, no approval at all: the disabled account is named
  // before the gate asks for an approval.
  const core = await refusal(async () => {
    const d = await fyo.doc.getDoc('JournalEntry', name, {
      skipDocumentCache: true,
    } as Any);
    await d.submit();
  });
  t.equal(
    core.code,
    'ACCOUNT_DISABLED',
    'an in-process submit: ACCOUNT_DISABLED'
  );
  await setDisabled(EXPENSE, false);
  const coreEnabled = await refusal(async () => {
    const d = await fyo.doc.getDoc('JournalEntry', late, {
      skipDocumentCache: true,
    } as Any);
    await d.submit();
  });
  t.equal(
    coreEnabled.code,
    'APPROVAL_REQUIRED',
    'enabled, unapproved: the approval rule applies'
  );
});

test('batches: a decision and a batch approved before the account was disabled', async (t) => {
  await setDisabled(EXPENSE, false);
  const a = await je('BATCH-A', 'Cash');
  const b = await je('BATCH-B');
  const req = await write('request_batch_approval', {
    documents: [
      { schemaName: 'JournalEntry', name: a },
      { schemaName: 'JournalEntry', name: b },
    ],
  });
  await setDisabled(EXPENSE, true);
  const decided = await refusal(() =>
    decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN)
  );
  t.deepEqual(
    [decided.code, decided.field],
    ['ACCOUNT_DISABLED', 'id'],
    'deciding the batch: ACCOUNT_DISABLED'
  );
  await setDisabled(EXPENSE, false);
  await decideBatch(fyo, req.batch.id, approve, APPROVER_TOKEN);
  await setDisabled(EXPENSE, true);
  const out = await write('submit_batch', { batchId: req.batch.id });
  t.deepEqual(
    [out.posted, out.stoppedAt?.code, out.stoppedAt?.name],
    [1, 'ACCOUNT_DISABLED', b],
    'submit_batch: the first posts, the one on the disabled account stops it'
  );
  await setDisabled(EXPENSE, false);
});

test('a sales invoice whose income account is disabled, and a payment from a disabled bank', async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Disabled Test Customer',
    date: '2026-10-11',
    items: [
      { item: 'Disabled Test Widget', quantity: 1, rate: '100.00', tax: null },
    ],
  });
  await setDisabled(INCOME, true);
  const out = await refusal(() =>
    write('request_approval', { schemaName: 'SalesInvoice', name: inv.name })
  );
  t.deepEqual(
    [out.code, out.accounts],
    ['ACCOUNT_DISABLED', [INCOME]],
    "the invoice: its item's income account named"
  );
  await setDisabled(INCOME, false);
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });

  const pay = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: inv.name,
    amount: '100.00',
    date: '2026-10-12',
    cashAccount: BANK,
    paymentMethod: 'Bank',
    referenceId: 'UTR-0001',
    clearanceDate: '2026-10-12',
  });
  const payName = pay.payment.name as string;
  const payReq = await write('request_approval', {
    schemaName: 'Payment',
    name: payName,
  });
  await decideApproval(fyo, payReq.approval.id, approve, APPROVER_TOKEN);
  await setDisabled(BANK, true);
  const posted = await refusal(() =>
    write('submit_document', { schemaName: 'Payment', name: payName })
  );
  t.deepEqual(
    [posted.code, posted.accounts],
    ['ACCOUNT_DISABLED', [BANK]],
    'the payment: its bank account named, at posting'
  );
  await setDisabled(BANK, false);
  await write('submit_document', { schemaName: 'Payment', name: payName });
  t.pass('enabled again, the payment posts');
});

test('a posted document on an account disabled since can still be cancelled', async (t) => {
  await setDisabled(EXPENSE, false);
  const name = await je('CANCEL-1');
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
  });
  await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  await write('submit_document', { schemaName: 'JournalEntry', name });
  await setDisabled(EXPENSE, true);
  const cancel = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
    action: 'cancel',
  });
  await decideApproval(fyo, cancel.approval.id, approve, APPROVER_TOKEN);
  await write('cancel_document', { schemaName: 'JournalEntry', name });
  const doc = await fyo.doc.getDoc('JournalEntry', name, {
    skipDocumentCache: true,
  } as Any);
  t.ok(doc.cancelled, 'cancelled: the reversal is not a new posting to it');
  await setDisabled(EXPENSE, false);
});

closeTestFyo(fyo, __filename);
