/**
 * #74 A1 part 1 (agent r200): card takings on a clearing account.
 *
 * A United States company with a Bank-type "Card Clearing" account (made
 * here; C1's ensureCardClearingAccounts comes later) and a "Card" payment
 * method on it:
 * - card sales at the till post on the clearing account, and a card refund
 *   comes off it;
 * - re-pointing the method while a session holds its drafts is refused
 *   (METHOD_IN_OPEN_SESSION);
 * - get_card_clearing: the balance, the waiting days (first in, first out),
 *   the oldest's age;
 * - draft_card_payout: an over-payout refused (PAYOUT_ABOVE_CLEARING), a
 *   partial payout, a second one counting the first's draft, a batched one
 *   from a bank line; each a draft that posts only through approval; the
 *   bank line reconciled to it.
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { companyToday } from 'models/companyTimeZone';
import { addDays } from '../money';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { withUpdateBlocked } from './dbFailures';
import { handleTillRequest } from '../till/tillHttp';

const APPROVER_TOKEN = 'test-approver-token-card-clearing-74';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toCalendarDate(d) as string;
};
// The company's today (#84: the till dates a sale in the company's zone,
// New York here, not the machine's), set once the company exists.
let TODAY = '';
let EARLIER = '';

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const n: Record<string, string> = {};

const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `card-74-${tool}-${++seq}`,
    agentId: 'card-agent',
    reason: 'issue 74 test',
    ...input,
  });
async function fails(tool: string, input: Record<string, unknown>) {
  try {
    await write(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const till = (parts: string[], body: Record<string, unknown>) =>
  handleTillRequest(
    { method: 'POST', parts, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;
const key = () => `card-74-key-${++seq}-abcdefgh`;
const approvals = (id: string, action: 'decide' | 'post', body: Any) =>
  handleApprovalsRequest(
    { method: 'POST', id, action, body, headers: auth },
    { getFyo: () => fyo }
  ) as Promise<{ status: number; payload: Any }>;

/** A draft through approval: requested, approved by a Human, submitted. */
async function approveAndSubmit(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  const d = await approvals(req.approval.id, 'decide', {
    decision: 'approve',
    approverId: 'Card Owner',
    approverKind: 'human',
    reason: 'checked',
  });
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  return write('submit_document', { schemaName, name });
}

/** A whole session: opened, `sell` run, closed even, approved, posted. */
async function session(sell: (s: string) => Promise<void>) {
  const count = [{ denomination: '50', count: 2 }];
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Bo',
    openingCount: count,
  });
  const s = opened.payload.session.name as string;
  await sell(s);
  const closed = await till([s, 'close'], {
    idempotencyKey: key(),
    closingCount: count,
    cashOut: null,
    closedBy: 'Bo',
    expectedDifference: '0.00',
  });
  if (closed.status !== 200) throw new Error(JSON.stringify(closed.payload));
  const batch = closed.payload.batch.id as string;
  const d = await approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Bo',
    approverKind: 'human',
    reason: 'counted',
  });
  if (d.status !== 200) throw new Error(JSON.stringify(d.payload));
  const p = await approvals(batch, 'post', { postedBy: 'Bo' });
  if (p.status !== 200) throw new Error(JSON.stringify(p.payload));
  return s;
}

/** The posted balance of an account (debit − credit), as a number. */
async function balance(account: string): Promise<number> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as Any[];
  return (
    Math.round(
      rows.reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0) * 100
    ) / 100
  );
}

test('setup: a US company; Card Clearing (Bank type), Merchant Fees; a Card method on the clearing account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Card Corner Co (synthetic)',
    fiscalYearStart: `${daysAgo(5).slice(0, 7)}-01`,
  });
  await setupInstance(':memory:', options, fyo);
  TODAY = await companyToday(fyo);
  EARLIER = addDays(TODAY, -2);
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        orderBy: 'name',
        order: 'asc',
      })) as Any[]
    )[0].name as string;
  n.income = await leaf({ rootType: 'Income' });
  n.bank = await leaf({ accountType: 'Bank' });
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Card Clearing',
      rootType: 'Asset',
      parentAccount: 'Bank Accounts',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Merchant Fees',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('PaymentMethod', {
      name: 'Card',
      type: 'Bank',
      account: 'Card Clearing',
    })
    .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Corner Tea',
      rate: fyo.pesa(4.5),
      for: 'Both',
      incomeAccount: n.income,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Walk-in Bo',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Card Corner' }).sync();
  await fyo.db.update('POSSettings', { inventory: 'Card Corner' });
  await fyo.singles.POSSettings!.load();
  // The till's profile, made before any session (a second till otherwise).
  await write('set_till_settings', {
    location: 'Card Corner',
    customer: 'Walk-in Bo',
    paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
  });
  t.equal(await balance('Card Clearing'), 0, 'the clearing account is empty');
});

test('card sales post on the clearing account; re-pointing Card while the session holds its drafts is refused (METHOD_IN_OPEN_SESSION)', async (t) => {
  n.session1 = await session(async (s) => {
    const a = await till([s, 'sales'], {
      idempotencyKey: key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 2 }],
      payments: [{ method: 'Card', amount: '9.00' }],
      expectedGrandTotal: '9.00',
    });
    const b = await till([s, 'sales'], {
      idempotencyKey: key(),
      customer: 'Walk-in Bo',
      draftedBy: 'Bo',
      lines: [{ item: 'Corner Tea', quantity: 4 }],
      payments: [{ method: 'Card', amount: '18.00' }],
      expectedGrandTotal: '18.00',
    });
    t.deepEqual([a.status, b.status], [200, 200], 'two card sales');
    n.saleA = a.payload.sale.invoice;
    const moved = await fails('set_till_settings', {
      paymentMethods: [{ method: 'Card', account: n.bank }],
    });
    t.deepEqual(
      [
        moved.code,
        moved.details?.reason,
        moved.details?.method,
        moved.details?.sessions,
      ],
      ['CONFLICT', 'METHOD_IN_OPEN_SESSION', 'Card', [s]],
      'Card moved to the bank while the session holds its drafts: refused, naming the session'
    );
    t.equal(
      await fyo.getValue('PaymentMethod', 'Card', 'account'),
      'Card Clearing',
      'nothing changed'
    );
    const same = await write('set_till_settings', {
      paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
    });
    t.ok(same, 'the same account again: not refused (nothing moves)');
  });
  t.equal(
    await balance('Card Clearing'),
    27,
    'posted: 9.00 + 18.00 on Card Clearing'
  );
  t.equal(await balance(n.bank), 0, 'nothing on the bank');
});

test('a card refund comes off the clearing account', async (t) => {
  await session(async (s) => {
    const r = await till([s, 'returns'], {
      idempotencyKey: key(),
      draftedBy: 'Bo',
      returnAgainst: n.saleA,
      lines: [{ item: 'Corner Tea', quantity: 1 }],
      refundMethod: 'Card',
    });
    t.deepEqual(
      [
        r.status,
        (r.payload.sale?.payments ?? []).map((p: Any) => [p.method, p.amount]),
      ],
      [200, [['Card', '4.50']]],
      'a return of one tea: 4.50 back by card'
    );
  });
  t.equal(await balance('Card Clearing'), 22.5, '27.00 − 4.50');
});

test('an earlier day’s takings (a journal entry on the clearing account); get_card_clearing: first in, first out', async (t) => {
  const je = await write('create_draft_journal_entry', {
    date: EARLIER,
    userRemark: 'Card takings, a day before the till (synthetic)',
    lines: [
      { account: 'Card Clearing', debit: '10.00' },
      { account: n.income, credit: '10.00' },
    ],
  });
  await approveAndSubmit('JournalEntry', je.name);
  const c = await read('get_card_clearing', { method: 'Card', asOf: TODAY });
  t.deepEqual(
    [
      c.clearingAccount,
      c.balance,
      c.days,
      c.oldestWaiting,
      c.oldestWaitingDays,
      c.availableForPayout,
    ],
    [
      'Card Clearing',
      '32.50',
      [
        { date: EARLIER, taken: '10.00', waiting: '5.50' },
        { date: TODAY, taken: '27.00', waiting: '27.00' },
      ],
      EARLIER,
      2,
      '32.50',
    ],
    'the balance; every credit (the 4.50 refund too) comes off the oldest day first: the earlier day waits 5.50, today all 27.00'
  );
  const then = await read('get_card_clearing', {
    clearingAccount: 'Card Clearing',
    asOf: EARLIER,
  });
  t.deepEqual(
    [then.balance, then.days.map((d: Any) => d.date), then.oldestWaitingDays],
    ['10.00', [EARLIER], 0],
    'as of the earlier day: its 10.00 only; the later sales and refund are not yet'
  );
});

test('draft_card_payout: over the balance refused; a partial payout; a second counts the first’s draft', async (t) => {
  const over = await fails('draft_card_payout', {
    method: 'Card',
    bankAccount: n.bank,
    feeAccount: 'Merchant Fees',
    date: TODAY,
    net: '32.00',
    fees: '1.00',
  });
  t.deepEqual(
    [
      over.code,
      over.details?.reason,
      over.details?.gross,
      over.details?.balance,
      over.details?.available,
    ],
    ['CONFLICT', 'PAYOUT_ABOVE_CLEARING', '33.00', '32.50', '32.50'],
    'a gross of 33.00 against 32.50: refused, naming the balance'
  );
  const p = await write('draft_card_payout', {
    clearingAccount: 'Card Clearing',
    bankAccount: n.bank,
    feeAccount: 'Merchant Fees',
    date: TODAY,
    net: '5.70',
    fees: '0.30',
  });
  n.partial = p.name;
  t.deepEqual(
    [
      p.entryType,
      p.submitted,
      p.payout.gross,
      p.payout.balanceBefore,
      p.payout.balanceAfter,
      p.payout.draftedBefore,
      p.payout.covers,
    ],
    [
      'Bank Entry',
      false,
      '6.00',
      '32.50',
      '26.50',
      '0.00',
      [
        { date: EARLIER, amount: '5.50' },
        { date: TODAY, amount: '0.50' },
      ],
    ],
    'a partial payout: a draft; 6.00 covers the earlier day’s 5.50, then 0.50 of today'
  );
  t.equal(
    await balance('Card Clearing'),
    22.5 + 10,
    'a draft: nothing posted yet'
  );
  const second = await fails('draft_card_payout', {
    method: 'Card',
    bankAccount: n.bank,
    date: TODAY,
    net: '27.00',
  });
  t.deepEqual(
    [
      second.details?.reason,
      second.details?.drafted,
      second.details?.available,
    ],
    ['PAYOUT_ABOVE_CLEARING', '6.00', '26.50'],
    'another 27.00 while the first is drafted: refused (32.50 less the 6.00 drafted)'
  );
  // agent r208 (ui r119 S3-1): each draft payout's approval, per payout.
  const approvalOf = async () =>
    (
      (await read('get_card_clearing', { method: 'Card', asOf: TODAY }))
        .draftPayouts as Any[]
    ).find((x) => x.name === n.partial)?.approval;
  t.equal(await approvalOf(), null, 'never asked: approval null');
  const req = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: n.partial,
  });
  t.deepEqual(
    await approvalOf(),
    { id: req.approval.id, status: 'pending', effectiveStatus: 'pending' },
    'asked: pending'
  );
  // verifier r158 S4-1: of two approvals, the newest. The first is
  // rejected; a second asked: the newest is the one given.
  const rej = await approvals(req.approval.id, 'decide', {
    decision: 'reject',
    approverId: 'Card Owner',
    approverKind: 'human',
    reason: 'ask again (synthetic)',
  });
  t.equal(rej.status, 200, 'the first rejected');
  t.deepEqual(
    await approvalOf(),
    { id: req.approval.id, status: 'rejected', effectiveStatus: 'rejected' },
    'rejected: so read'
  );
  // A rejected draft is changed before it is asked for again.
  await (
    await fyo.doc.getDoc('JournalEntry', n.partial, { skipDocumentCache: true })
  ).setAndSync({ userRemark: 'payout, asked again (synthetic)' });
  const again = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: n.partial,
  });
  t.notEqual(again.approval.id, req.approval.id, 'a second approval');
  t.deepEqual(
    await approvalOf(),
    { id: again.approval.id, status: 'pending', effectiveStatus: 'pending' },
    'two approvals: the newest is given'
  );
  req.approval.id = again.approval.id;
  const dec = await approvals(req.approval.id, 'decide', {
    decision: 'approve',
    approverId: 'Card Owner',
    approverKind: 'human',
    reason: 'payout checked (synthetic)',
  });
  t.equal(dec.status, 200, 'approved');
  t.deepEqual(
    await approvalOf(),
    { id: req.approval.id, status: 'approved', effectiveStatus: 'approved' },
    'approved: a page can say "approved: post it"'
  );
  // Changed after approval: decided approved, but it reads stale now, so
  // "post it" isn't offered; changed back, approved again.
  const je = await fyo.doc.getDoc('JournalEntry', n.partial, {
    skipDocumentCache: true,
  });
  const userRemark = je.userRemark as string;
  await je.setAndSync({ userRemark: 'changed after approval (synthetic)' });
  const changed = await approvalOf();
  await (
    await fyo.doc.getDoc('JournalEntry', n.partial, { skipDocumentCache: true })
  ).setAndSync({ userRemark });
  t.deepEqual(
    [
      changed.status,
      changed.effectiveStatus,
      (await approvalOf()).effectiveStatus,
    ],
    ['approved', 'stale', 'approved'],
    'changed after approval: stale; changed back: approved'
  );
  await write('submit_document', {
    schemaName: 'JournalEntry',
    name: n.partial,
  });
  t.deepEqual(
    [
      await balance('Card Clearing'),
      await balance(n.bank),
      await balance('Merchant Fees'),
    ],
    [26.5, 5.7, 0.3],
    'posted through approval: clearing −6.00, bank +5.70, fees +0.30'
  );
});

test('a batched payout from a bank line: the rest of both days; posted through approval; the line reconciled', async (t) => {
  const imported = await write('import_bank_statement', {
    account: n.bank,
    content: [
      'Date,Description,Reference,Amount',
      `${TODAY},Card processor payout,PO-74,25.50`,
    ].join('\r\n'),
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const line = imported.createdLines[0] as string;
  const p = await write('draft_card_payout', {
    method: 'Card',
    feeAccount: 'Merchant Fees',
    fees: '1.00',
    bankLine: line,
  });
  t.deepEqual(
    [
      p.payout.date,
      p.payout.bankAccount,
      p.payout.net,
      p.payout.gross,
      p.payout.covers,
      p.payout.balanceAfter,
    ],
    [
      TODAY,
      n.bank,
      '25.50',
      '26.50',
      [{ date: TODAY, amount: '26.50' }],
      '0.00',
    ],
    'from the line: its day, bank and net; 26.50 gross covers the rest of today'
  );
  const drafted = await read('list_unreconciled_bank_lines', {
    account: n.bank,
  });
  t.deepEqual(
    drafted.lines
      .filter((l: Any) => l.name === line)
      .map((l: Any) => [l.status, l.journalEntry]),
    [['Drafted', p.name]],
    'the line is Drafted with the payout'
  );
  await approveAndSubmit('JournalEntry', p.name);
  const rec = await write('reconcile_bank_line', {
    line,
    journalEntry: p.name,
  });
  t.equal(
    rec.line?.status ?? rec.status,
    'Reconciled',
    'the line reconciled to the posted payout'
  );
  const c = await read('get_card_clearing', { method: 'Card', asOf: TODAY });
  t.deepEqual(
    [
      c.balance,
      c.oldestWaiting,
      c.oldestWaitingDays,
      c.days.map((d: Any) => d.waiting),
    ],
    ['0.00', null, null, ['0.00', '0.00']],
    'nothing waits'
  );
  t.deepEqual(
    [
      await balance('Card Clearing'),
      await balance(n.bank),
      await balance('Merchant Fees'),
    ],
    [0, 31.2, 1.3],
    'clearing 0; bank 5.70 + 25.50; fees 0.30 + 1.00'
  );
});

test('agent r201 (verifier agent-verify r144 S3-1): a payout backdated before later payouts is refused; nothing can come out again', async (t) => {
  // On EARLIER the posted balance was 10.00, but the payouts dated TODAY
  // took the account to 0: the lowest from EARLIER onward is 0.
  const back = await fails('draft_card_payout', {
    method: 'Card',
    bankAccount: n.bank,
    date: EARLIER,
    net: '5.00',
  });
  t.deepEqual(
    [
      back.code,
      back.details?.reason,
      back.details?.balance,
      back.details?.lowest,
      back.details?.lowestOn,
      back.details?.available,
    ],
    ['CONFLICT', 'PAYOUT_ABOVE_CLEARING', '10.00', '0.00', TODAY, '0.00'],
    'dated the earlier day (balance 10.00 then): refused, the lowest from then on is 0.00 on today'
  );
  const then = await read('get_card_clearing', {
    method: 'Card',
    asOf: EARLIER,
  });
  t.deepEqual(
    [then.balance, then.availableForPayout],
    ['10.00', '0.00'],
    'as of the earlier day: 10.00 then, but nothing available (paid out since); never below 0'
  );
});

test('agent r201 (S3-2, V3): a payout posted then cancelled is not a draft; its gross comes back', async (t) => {
  const creq = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: n.partial,
    action: 'cancel',
  });
  const d = await approvals(creq.approval.id, 'decide', {
    decision: 'approve',
    approverId: 'Card Owner',
    approverKind: 'human',
    reason: 'paid twice by mistake (synthetic)',
  });
  t.equal(d.status, 200, 'the cancel approved');
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: n.partial,
  });
  const c = await read('get_card_clearing', { method: 'Card', asOf: TODAY });
  t.deepEqual(
    [c.balance, c.draftPayouts, c.availableForPayout],
    ['6.00', [], '6.00'],
    'cancelled: not counted as a draft payout; its 6.00 is back on the clearing account'
  );
});

test('agent r201 (verifier r144 S4-1): the draft and the line in one transaction: a failed line update leaves neither', async (t) => {
  const imported = await write('import_bank_statement', {
    account: n.bank,
    content: [
      'Date,Description,Reference,Amount',
      `${TODAY},Card processor payout,PO-74-B,5.50`,
    ].join('\r\n'),
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const line = imported.createdLines[0] as string;
  const drafts = () =>
    fyo.db.count('JournalEntry', { filters: { submitted: false } });
  const before = await drafts();
  let failed = false;
  await withUpdateBlocked(fyo, 'BankStatementLine', line, async () => {
    try {
      await write('draft_card_payout', {
        method: 'Card',
        feeAccount: 'Merchant Fees',
        fees: '0.50',
        bankLine: line,
      });
    } catch {
      failed = true;
    }
  });
  const status = await fyo.getValue('BankStatementLine', line, 'status');
  t.deepEqual(
    [failed, await drafts(), status],
    [true, before, 'Unreconciled'],
    'the line could not be marked: no draft is left either, and the line is as it was'
  );
  const ok = await write('draft_card_payout', {
    method: 'Card',
    feeAccount: 'Merchant Fees',
    fees: '0.50',
    bankLine: line,
  });
  t.deepEqual(
    [ok.payout.gross, await fyo.getValue('BankStatementLine', line, 'status')],
    ['6.00', 'Drafted'],
    'unblocked: drafted, the line Drafted'
  );
});

test('refusals: a line used twice, a bank line out, no fee account, a non-Bank clearing account', async (t) => {
  const used = await fails('draft_card_payout', {
    method: 'Card',
    bankLine: (
      (await fyo.db.getAllRaw('BankStatementLine', {
        fields: ['name'],
      })) as Any[]
    )[0].name,
  });
  t.deepEqual(
    [used.code, used.details?.reason],
    ['CONFLICT', 'BANK_LINE_NOT_OPEN'],
    'a reconciled line: refused'
  );
  const noFee = await fails('draft_card_payout', {
    method: 'Card',
    bankAccount: n.bank,
    date: TODAY,
    net: '1.00',
    fees: '0.10',
  });
  // agent r203c: no feeAccount takes card clearing's fee account (Merchant
  // Fees here), so this one gets past the fee check and stops at the
  // balance. The refusal with none there: testCardClearingSwitch74.
  t.deepEqual(
    [noFee.code, noFee.details?.reason],
    ['CONFLICT', 'PAYOUT_ABOVE_CLEARING'],
    'fees without a fee account: Merchant Fees taken; refused only for the balance'
  );
  const notBank = await fails('draft_card_payout', {
    clearingAccount: 'Merchant Fees',
    bankAccount: n.bank,
    date: TODAY,
    net: '1.00',
  });
  t.deepEqual(
    [notBank.code, notBank.details?.issues?.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['clearingAccount']],
    'an expense account as the clearing account: refused'
  );
  // agent r201 (S3-2, V2, V4, V5).
  const feeNotExpense = await fails('draft_card_payout', {
    method: 'Card',
    bankAccount: n.bank,
    feeAccount: n.bank,
    date: TODAY,
    net: '1.00',
    fees: '0.10',
  });
  t.deepEqual(
    [
      feeNotExpense.code,
      feeNotExpense.details?.issues?.map((i: Any) => i.field),
    ],
    ['VALIDATION_ERROR', ['feeAccount']],
    'V2: a bank account as the fee account: refused (fees are an expense)'
  );
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Card Clearing EUR',
      rootType: 'Asset',
      parentAccount: 'Bank Accounts',
      accountType: 'Bank',
      currency: 'EUR',
      isGroup: false,
    })
    .sync();
  const foreign = await fails('draft_card_payout', {
    clearingAccount: 'Card Clearing EUR',
    bankAccount: n.bank,
    date: TODAY,
    net: '1.00',
  });
  t.deepEqual(
    [foreign.code, foreign.details?.issues?.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['clearingAccount']],
    'V4: a EUR clearing account: refused (the company’s currency only)'
  );
  const self = await fails('draft_card_payout', {
    clearingAccount: 'Card Clearing',
    bankAccount: 'Card Clearing',
    date: TODAY,
    net: '1.00',
  });
  t.deepEqual(
    [self.code, self.details?.issues?.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['bankAccount']],
    'V5: the clearing account as the bank: refused'
  );
  const both = await fails('draft_card_payout', {
    clearingAccount: 'Card Clearing',
    method: 'Card',
    bankAccount: n.bank,
    date: TODAY,
    net: '1.00',
  });
  t.equal(
    both.details?.issues?.[0]?.field,
    'clearingAccount',
    'both clearingAccount and method: refused'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
