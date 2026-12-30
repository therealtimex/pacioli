/**
 * Employee expense claims (#44) in a US company (USD): no default accounts,
 * so the company names its own (lead tools-task r27 point 3): an untyped
 * asset for advances and an untyped liability for what it owes employees,
 * made with create_account. Sales tax paid is part of a receipt's cost.
 *
 * Every party and amount is made up (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-expenseclaims-us-01';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `claims-us-${tool}-${++seq}`,
    agentId: 'claims-agent',
    reason: 'expense claims test (US)',
    ...input,
  });
async function refusal(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await write(tool, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error(`${tool}: expected a refusal`);
}
const fieldsOf = (e: AgentToolError) =>
  ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
    (i) => i.field as string
  );

async function post(docs: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents: docs });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: req.batch.id });
  if (out.posted !== docs.length) throw new Error(JSON.stringify(out));
}

async function ledger(account: string, party?: string): Promise<number> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['party', 'debit', 'credit'],
    filters: { account, reverted: false },
  })) as { party: string | null; debit: string; credit: string }[];
  const sum = rows
    .filter((r) => party === undefined || r.party === party)
    .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
  return Math.round(sum * 100) / 100 || 0;
}

async function leaf(filters: Record<string, unknown>) {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, ...filters },
    orderBy: 'name',
    order: 'asc',
    limit: 1,
  })) as { name: string }[];
  return row.name;
}
async function group(rootType: string) {
  const [row] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: true, rootType },
    orderBy: 'lft',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  return row.name;
}

const EMP = 'E-17 Dana';
const a: Record<string, string> = {};

test('US setup: a synthetic USD company, the two accounts made', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Claims Test Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  a.travel = await leaf({ rootType: 'Expense' });
  a.cash = await leaf({ rootType: 'Asset', accountType: 'Cash' });
  a.payableTyped = await leaf({
    rootType: 'Liability',
    accountType: 'Payable',
  });
  for (const [name, rootType] of [
    ['Employee Advances', 'Asset'],
    ['Employee Reimbursements', 'Liability'],
  ]) {
    const out = await write('create_account', {
      name,
      parentAccount: await group(rootType),
      isGroup: false,
    });
    t.equal(
      out.account?.accountType ?? out.accountType ?? null,
      null,
      `${name}: untyped`
    );
  }
  a.advances = 'Employee Advances';
  a.owed = 'Employee Reimbursements';
  await write('create_party', { name: EMP, role: 'Supplier' });
});

test('US: no default accounts, the company names them', async (t) => {
  const advance = await refusal('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-03-01',
    amount: '200.00',
    bankAccount: a.cash,
  });
  t.deepEqual(
    fieldsOf(advance),
    ['advanceAccount'],
    'an advance: advanceAccount required'
  );
  t.match(advance.message, /only Vietnamese books have a default \(141\)/);
  const claim = {
    employee: EMP,
    date: '2026-03-10',
    reference: 'EXP-0310',
    receipts: [
      {
        date: '2026-03-08',
        description: 'flight, sales tax incl.',
        expenseAccount: a.travel,
        amount: '318.40',
      },
      {
        date: '2026-03-09',
        description: 'hotel',
        expenseAccount: a.travel,
        amount: '129.99',
      },
    ],
  };
  const noPayable = await refusal('create_draft_expense_claim', claim);
  t.deepEqual(
    fieldsOf(noPayable),
    ['payableAccount'],
    'a claim: payableAccount required'
  );
  t.match(noPayable.message, /only Vietnamese books have a default \(3388\)/);
  const typed = await refusal('create_draft_expense_claim', {
    ...claim,
    payableAccount: a.payableTyped,
  });
  t.match(
    typed.message,
    /is a Payable account; the employee's amount owed goes on an untyped account/,
    "the suppliers' typed payable is refused"
  );
  const cents = await refusal('create_draft_expense_claim', {
    ...claim,
    payableAccount: a.owed,
    receipts: [{ ...claim.receipts[0], amount: '318.4050' }],
  });
  t.deepEqual(fieldsOf(cents), ['receipts[0].amount'], 'below the cent');
  const vat = await refusal('create_draft_expense_claim', {
    ...claim,
    payableAccount: a.owed,
    receipts: [
      {
        ...claim.receipts[0],
        vatInvoice: {
          sellerTaxId: '12-3456789',
          series: 'A',
          number: '1',
          lines: [{ rate: '10', net: '289.45', vat: '28.95' }],
        },
      },
    ],
  });
  t.deepEqual(
    [vat.code, fieldsOf(vat)],
    ['VALIDATION_ERROR', ['receipts[0].vatInvoice']],
    'no VAT invoice in the US'
  );
  t.match(vat.message, /only Vietnamese books take VAT invoices/);

  const out = await write('create_draft_expense_claim', {
    ...claim,
    payableAccount: a.owed,
  });
  t.deepEqual(
    out.journalEntry.accounts.map((r: Any) => [
      r.account,
      r.debit,
      r.credit,
      r.party ?? null,
    ]),
    [
      [a.travel, '318.40', '0.00', null],
      [a.travel, '129.99', '0.00', null],
      [a.owed, '0.00', '448.39', EMP],
    ],
    'no advance account: all of it owed to the employee'
  );
  await post(out.drafts);
  t.equal(
    await ledger(a.travel),
    448.39,
    'the expense is the receipts, sales tax included'
  );
  t.equal(await ledger(a.owed, EMP), -448.39, 'owed to the employee');
});

test('US: an advance, a claim that uses it, the reimbursement', async (t) => {
  const adv = await write('create_draft_employee_advance', {
    employee: EMP,
    date: '2026-04-01',
    amount: '300.00',
    bankAccount: a.cash,
    advanceAccount: a.advances,
  });
  await post(adv.drafts);
  const claim = await write('create_draft_expense_claim', {
    employee: EMP,
    date: '2026-04-10',
    reference: 'EXP-0410',
    advanceAccount: a.advances,
    payableAccount: a.owed,
    receipts: [
      {
        date: '2026-04-09',
        description: 'conference',
        expenseAccount: a.travel,
        amount: '350.00',
      },
    ],
  });
  t.deepEqual(
    claim.journalEntry.accounts
      .slice(1)
      .map((r: Any) => [r.account, r.credit, r.party]),
    [
      [a.advances, '300.00', EMP],
      [a.owed, '50.00', EMP],
    ],
    'the advance first, the rest owed'
  );
  await post(claim.drafts);
  const pay = await write('create_draft_reimbursement', {
    employee: EMP,
    date: '2026-04-15',
    bankAccount: a.cash,
    payableAccount: a.owed,
  });
  t.equal(pay.owedBefore, '498.39', 'all that is owed: 448.39 + 50.00');
  await post(pay.drafts);
  t.deepEqual(
    [await ledger(a.advances, EMP), await ledger(a.owed, EMP)],
    [0, 0],
    'advance and amount owed both settled'
  );
  const view = await read('get_expense_claims', {
    status: 'all',
    advanceAccount: a.advances,
    payableAccount: a.owed,
  });
  t.deepEqual(
    [
      view.employees[0].employee,
      view.employees[0].openAdvance,
      view.employees[0].owed,
      view.employees[0].claims.map((c: Any) => [c.reference, c.total, c.state]),
    ],
    [
      EMP,
      '0.00',
      '0.00',
      [
        // #96: the reimbursement posted covers both: paid.
        ['EXP-0310', '448.39', 'paid'],
        ['EXP-0410', '350.00', 'paid'],
      ],
    ],
    'the view, with the accounts named'
  );
  const open = await read('get_expense_claims', {
    advanceAccount: a.advances,
    payableAccount: a.owed,
  });
  t.deepEqual(open.employees, [], 'nothing open');
});

closeTestFyo(fyo, __filename);
