/**
 * Issue 256: the invoice drafted from a receipt or a shipment, for goods
 * both bought and sold. An item has one tax template; when it is the other
 * side's, both tools refused and took no tax to use instead. Now the one
 * template of the right side with the same rate and kind is used, and said;
 * otherwise the refusal lists what fits, and a tax can be given per line.
 * Synthetic Vietnamese shop.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-counterpart-256';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
let location = '';

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `counterpart-256-${++seq}`,
      agentId: 'counterpart-agent',
      reason: 'issue 256 test',
      ...input,
    })
  ).result as Any;

/** The answer, or the refusal as { refused, message, details }. */
async function attempt(tool: string, input: Record<string, unknown>) {
  try {
    return await write(tool, input);
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    return { refused: err.code, message: err.message, details: err.details };
  }
}

async function post(schemaName: string, name: string) {
  const req = await write('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  return write('submit_document', { schemaName, name });
}

async function received(item: string, date = '2026-07-01') {
  const doc = await write('create_draft_purchase_receipt', {
    party: 'NCC Mẫu',
    date,
    items: [{ item, quantity: 10, location, rate: '100000' }],
  });
  await post('PurchaseReceipt', doc.name);
  return doc.name as string;
}

async function shipped(item: string, date = '2026-07-02') {
  const doc = await write('create_draft_shipment', {
    party: 'KH Mẫu',
    date,
    items: [{ item, quantity: 2, location, rate: '150000' }],
  });
  await post('Shipment', doc.name);
  return doc.name as string;
}

/** Each line's tax, or why it was refused. */
const taxes = (r: Any) =>
  r.refused ? `refused: ${String(r.message)}` : r.items.map((l: Any) => l.tax);

test('256: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Cửa hàng Mẫu 256',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  location = fyo.singles.InventorySettings!.defaultLocation as string;
  const [income] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '5111' },
  })) as { name: string }[];
  await write('create_party', { name: 'NCC Mẫu', role: 'Supplier' });
  await write('create_party', { name: 'KH Mẫu', role: 'Customer' });
  for (const [name, tax] of [
    ['Hàng bán 10', 'VAT-10-OUT'],
    ['Hàng mua 10', 'VAT-10-IN'],
    ['Hàng xuất khẩu', 'VAT-0-OUT'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: income.name,
      tax,
      trackItem: true,
    });
  t.ok(location, 'a shop with three goods, each bought and sold');
});

test('256: one item both ways, neither touching the item', async (t) => {
  for (const item of ['Hàng bán 10', 'Hàng mua 10']) {
    const bill = await attempt('draft_invoice_from_receipt', {
      receipt: await received(item),
    });
    t.deepEqual(taxes(bill), ['VAT-10-IN'], `${item}: the bill is on VAT-10-IN`);
    const sale = await attempt('draft_invoice_from_shipment', {
      shipment: await shipped(item),
    });
    t.deepEqual(taxes(sale), ['VAT-10-OUT'], `${item}: the sale is on VAT-10-OUT`);
  }
});

test('256: a tax stated for the line is used', async (t) => {
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng bán 10'),
    lineTaxes: [{ line: 1, tax: 'VAT-8-IN' }],
  });
  t.deepEqual(taxes(bill), ['VAT-8-IN'], 'as stated, not the counterpart');
});

test('256: a refusal lists the templates that fit', async (t) => {
  const bill = await attempt('draft_invoice_from_receipt', {
    receipt: await received('Hàng xuất khẩu'),
  });
  t.equal(bill.refused, 'BUSINESS_RULE_VIOLATION', 'a 0% export item: refused');
  t.deepEqual(
    [...(bill.details?.lines?.[0]?.fits ?? [])].sort(),
    [
      'VAT-0-IN',
      'VAT-10-IN',
      'VAT-5-IN',
      'VAT-8-IN',
      'VAT-KCT-IN',
      'VAT-KKKNT-IN',
    ],
    "the purchase side's templates, for the agent to choose from"
  );
});

test('256: cleanup', async (t) => {
  await fyo.close();
  t.end();
});
