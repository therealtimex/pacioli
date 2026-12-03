/**
 * Pacioli (Spike 07 r2): the agent tools draft, get approved and post a sales
 * invoice for a party whose loyalty program has expired. Until Spike 07 the
 * draft failed headless: Invoice.validate imported the desktop's Vue toast
 * for such a program ("Unexpected token '<'"). See
 * models/baseModels/tests/testLoyaltyHeadless.spec.ts for the model path.
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-loyalty-0123456789';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const who = { agentId: 'test-agent', reason: 'loyalty test' };
let seq = 0;
const k = (label: string) => `loyalty-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  try {
    return (await invokeAgentTool(fyo, tool, input)).result;
  } catch (err) {
    if (err instanceof AgentToolError) {
      throw new Error(`${tool}: ${err.code} ${err.message}`);
    }
    throw err;
  }
}

const daysFromToday = (d: number) => {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return x;
};
// #57: the local calendar date, as the core reads "today"; the UTC date
// (toISOString) is yesterday before 07:00 in Asia/Ho_Chi_Minh.
const isoDate = (d: Date) => toCalendarDate(d) as string;

test('loyalty (agent tools): an expired program does not block a draft or its posting', async (t) => {
  await run('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: 'Lapsed Member',
    role: 'Customer',
  });
  await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Loyalty Mug',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: 'GST-18',
    rate: '250.00',
  });

  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Loyalty Expense',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Lapsed Program',
    isEnabled: true,
    fromDate: daysFromToday(-60),
    toDate: daysFromToday(-5),
    expenseAccount: 'Loyalty Expense',
  });
  await lp.append('collectionRules', {
    tierName: 'Silver',
    collectionFactor: 1,
    minimumTotalSpent: 1,
  });
  await lp.sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, 'Lapsed Member');
  await party.setAndSync('loyaltyProgram', 'Lapsed Program');

  const draft = await run('create_draft_sales_invoice', {
    idempotencyKey: k('draft'),
    ...who,
    party: 'Lapsed Member',
    date: isoDate(new Date()),
    items: [
      { item: 'Loyalty Mug', quantity: 2, rate: '250.00', tax: 'GST-18' },
    ],
  });
  t.ok(
    draft.name,
    `create_draft_sales_invoice saves the draft (${draft.name})`
  );
  t.equal(
    await fyo.getValue(
      ModelNameEnum.SalesInvoice,
      draft.name,
      'loyaltyProgram'
    ),
    'Lapsed Program',
    'the draft carries the expired program from the party'
  );

  const req = await run('request_approval', {
    idempotencyKey: k('req'),
    ...who,
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'test-approver',
      approverKind: 'human',
      reason: 'approved in test',
    },
    APPROVER_TOKEN
  );
  const posted = await run('submit_document', {
    idempotencyKey: k('submit'),
    ...who,
    schemaName: 'SalesInvoice',
    name: draft.name,
  });
  t.equal(posted.status, 'Unpaid', 'submit_document posts it');
  // #54: every row, no `reverted` filter, on purpose: Dr = Cr holds for a
  // voucher's rows with or without a cancel's reversal.
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { referenceName: draft.name },
  })) as { debit: string; credit: string }[];
  const sum = (f: 'debit' | 'credit') =>
    rows.reduce((a, r) => a.add(fyo.pesa(r[f] ?? 0)), fyo.pesa(0));
  t.ok(rows.length >= 2, `ledger rows written (${rows.length})`);
  t.ok(
    sum('debit').eq(sum('credit')),
    `debits = credits (${sum('debit').toString()})`
  );
  t.equal(
    await fyo.db.count(ModelNameEnum.LoyaltyPointEntry, {
      filters: { customer: 'Lapsed Member' },
    }),
    0,
    'no loyalty points for an expired program'
  );
});

closeTestFyo(fyo, __filename);
