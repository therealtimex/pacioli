/**
 * #15 on a Vietnam company (verifier-2 r29 note 1): a pricing rule's line
 * discount reduces the line itself (Invoice.getPostedLineAmounts), so the
 * income account takes the discounted amount and nothing posts to a
 * discount account. Synthetic VND company (TT133, vnFixture).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';
import { DatabaseManager } from 'backend/database/manager';
import * as vatSide from '../vatSide';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-pricing-vn-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `pdvn-${tool}-${++seq}`,
      agentId: 'pricing-vn',
      reason: 'pricing on a Vietnam company',
      ...input,
    })
  ).result as Any;

const leaf = async (rootType: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  )[0].name;

test('a 10% rule on a Vietnam company: the line is reduced, no discount account', async (t) => {
  const income = await leaf('Income');
  const expense = await leaf('Expense');
  const receivable = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, accountType: 'Receivable' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  await write('create_party', { name: 'Khách hàng Mẫu', role: 'Customer' });
  await write('create_item', {
    name: 'Dịch vụ Mẫu',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: income,
    expenseAccount: expense,
    tax: null,
  });
  const rule = await write('create_pricing_rule', {
    title: 'Giảm 10%',
    items: [{ item: 'Dịch vụ Mẫu' }],
    discount: { kind: 'percentage', value: '10' },
  });
  // No discountAccount: a Vietnam company's line discounts post to the line.
  await write('update_accounting_settings', {
    enablePricingRule: true,
    enableDiscounting: true,
  });

  const inv = await write('create_draft_sales_invoice', {
    party: 'Khách hàng Mẫu',
    date: '2026-10-05',
    items: [{ item: 'Dịch vụ Mẫu', quantity: 3, rate: '100000', tax: null }],
    receivableAccount: receivable,
  });
  t.deepEqual(
    [inv.items[0].pricingRule, inv.items[0].discount, inv.grandTotal],
    [rule.name, { percent: 10 }, '270000.00'],
    'the rule applied: 300 000 less 10%'
  );

  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });
  const decided = await handleApprovalsRequest(
    {
      method: 'POST',
      id: req.approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'đã kiểm tra',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  t.equal(decided.status, 200, 'approved');
  await write('submit_document', {
    schemaName: 'SalesInvoice',
    name: inv.name,
  });

  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: inv.name, reverted: false },
  })) as Any[];
  t.deepEqual(
    rows
      .map((r) => [
        r.account,
        fyo.pesa(r.debit).float,
        fyo.pesa(r.credit).float,
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    [
      [income, 0, 270000],
      [inv.receivableAccount, 270000, 0],
    ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    'income credited the discounted 270 000; no discount account row'
  );
});

/** This file's database manager, to make an older draft the models refuse. */
async function knexOf(): Promise<Any> {
  const proto = DatabaseManager.prototype;
  const call = proto.call;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return (call as Any).apply(this, args);
  };
  try {
    await fyo.db.exists('SalesInvoice', 'none');
  } finally {
    proto.call = call;
  }
  return manager.db.knex;
}

const decide = (id: string) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'đã kiểm tra',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
const getApproval = (id: string) =>
  handleApprovalsRequest(
    {
      method: 'GET',
      id,
      body: undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );

test("core2 r183: an older draft on the other side's VAT template: refused at request and at approve; the approval marks it", async (t) => {
  const inv = await write('create_draft_sales_invoice', {
    party: 'Khách hàng Mẫu',
    date: '2026-10-06',
    items: [
      { item: 'Dịch vụ Mẫu', quantity: 1, rate: '100000', tax: 'VAT-10-OUT' },
    ],
  });
  // A draft saved before r179 with VAT-10-IN, asked for before r183: the
  // line written past the models, the request made without r183's check.
  const knex = await knexOf();
  await knex('SalesInvoiceItem')
    .where({ parent: inv.name })
    .update({ tax: 'VAT-10-IN' });
  const own = vatSide.assertVatSideRequestable;
  (vatSide as Any).assertVatSideRequestable = () => undefined;
  let req: Any;
  try {
    req = await approvedEarlier(() =>
      write('request_approval', {
        schemaName: 'SalesInvoice',
        name: inv.name,
      })
    );
  } finally {
    (vatSide as Any).assertVatSideRequestable = own;
  }
  const sentence =
    "Line 1's tax is VAT-10-IN, the purchase template (input VAT, 1331). A sales invoice takes VAT-10-OUT.";

  const view = (await getApproval(req.approval.id)) as Any;
  const mark =
    view.payload?.approval?.vatWrongSide ?? view.payload?.vatWrongSide;
  t.deepEqual(
    mark,
    {
      kind: 'pack',
      side: 'sales',
      line: 1,
      item: inv.items[0].item,
      tax: 'VAT-10-IN',
      account: null,
      takes: 'VAT-10-OUT',
      fits: mark?.fits,
      customerReturn: false,
      till: false,
      sentence,
      ownerSentence: `${sentence} Reject it, and your agent drafts it again with VAT-10-OUT.`,
    },
    'the approval marks it, for the page to withhold Approve'
  );

  const decided = (await decide(req.approval.id)) as Any;
  t.deepEqual(
    [decided.status, decided.payload?.code, decided.payload?.details?.reason],
    [422, 'BUSINESS_RULE_VIOLATION', 'VAT_TEMPLATE_WRONG_SIDE'],
    'approving is refused'
  );
  t.equal(
    decided.payload?.error,
    `id: ${sentence} Reject it, and your agent drafts it again with VAT-10-OUT.`
  );

  let refusal: Any = null;
  try {
    await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: inv.name,
    });
  } catch (e) {
    refusal = e;
  }
  t.deepEqual(
    [refusal?.code, refusal?.details?.coreCode, String(refusal?.message)],
    [
      'BUSINESS_RULE_VIOLATION',
      'VAT_TEMPLATE_WRONG_SIDE',
      `name: ${sentence} Update the draft's line 1 to VAT-10-OUT, then ask again. No approval was requested.`,
    ],
    "a new request is refused, in the agent's words"
  );
  let batchRefusal: Any = null;
  try {
    await write('request_batch_approval', {
      documents: [{ schemaName: 'SalesInvoice', name: inv.name }],
    });
  } catch (e) {
    batchRefusal = e;
  }
  t.ok(
    String(batchRefusal?.message).includes(
      "Update the draft's line 1 to VAT-10-OUT"
    ),
    'and in a batch'
  );

  // Put right, it approves.
  await knex('SalesInvoiceItem')
    .where({ parent: inv.name })
    .update({ tax: 'VAT-10-OUT' });
  const fine = (await getApproval(req.approval.id)) as Any;
  t.equal(
    fine.payload?.approval?.vatWrongSide ?? fine.payload?.vatWrongSide,
    undefined,
    'no mark once right'
  );
});

closeTestFyo(fyo, __filename);
