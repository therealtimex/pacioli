/**
 * Issue 256: the note on a tax Pacioli chose is what lets the approver check
 * it, so each place that shows it is pinned here: the draft's page, a request
 * made from the page, the approval page, a decision's answer, get_approval
 * and a batch. Then three refusals through the tools themselves: an order on
 * a template whose side isn't known, a micro-enterprise by its tax group, and
 * a stated tax for a line the invoice won't have.
 * From the verifier's probes. Synthetic Vietnamese shop.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { requestFromUi } from '../approverPost';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { withTaxChosen } from '../taxChosen';
import { handleViewRequest } from '../viewHttp';

const TOKEN = 'test-approver-token-tax-shown-256';
const headers = { authorization: `Bearer ${TOKEN}` };
const fyo = getTestFyo({ postingGate: approvalsPostingGate });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
let location = '';
let tokenBefore: string | undefined;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `tax-shown-256-${++seq}`,
      agentId: 'tax-shown-agent',
      reason: 'issue 256 test',
      ...input,
    })
  ).result as Any;

/** Each line's tax; or each refused line with its reason or its words. */
async function drafted(input: Record<string, unknown>) {
  try {
    const bill = await write('draft_invoice_from_receipt', input);
    return bill.items.map((l: Any) => l.tax);
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    const { lines, issues } = err.details as Any;
    return lines
      ? lines.map((l: Any) => `${l.line}: ${l.reason}`)
      : issues.map((x: Any) => `${x.field}: ${x.message}`);
  }
}

async function received(items: string[], date = '2026-07-01') {
  const doc = await write('create_draft_purchase_receipt', {
    party: 'NCC Mẫu',
    date,
    items: items.map((item) => ({
      item,
      quantity: 10,
      location,
      rate: '100000',
    })),
  });
  return postReceipt(doc.name as string);
}

async function postReceipt(name: string) {
  const on = { schemaName: 'PurchaseReceipt', name };
  const req = await write('request_approval', on);
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  await write('submit_document', on);
  return name;
}

const page = async (request: Record<string, unknown>) =>
  (await handleApprovalsRequest(
    { query: {}, body: null, headers, ...request } as Any,
    { getFyo: () => fyo }
  )) as Any;

const said = (x: Any) =>
  (x?.taxChosen ?? []).map((c: Any) => `${c.line}: ${c.tax}`);
const CHOSEN = ['1: VAT-10-IN'];

test('256 shown: setup', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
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
  for (const name of ['Chè', 'Ấm'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: income.name,
      tax: 'VAT-10-OUT',
      trackItem: true,
    });
  t.ok(location, 'a shop whose items have the sales tax');
});

test('256 shown: on every page and answer the approver reads', async (t) => {
  const bill = await write('draft_invoice_from_receipt', {
    receipt: await received(['Chè']),
  });
  const on = { schemaName: 'PurchaseInvoice', name: bill.name as string };
  const view = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      query: {},
      params: on,
      headers,
      body: null,
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
  t.deepEqual(said(view.payload.document), CHOSEN, "the draft's page");
  const asked = (await requestFromUi(fyo, {
    draftedBy: 'Lan',
    reason: 'from the page',
    ...on,
  } as Any)) as Any;
  t.deepEqual(said(asked.approval), CHOSEN, 'a request made from the page');
  const { id } = asked.approval;
  t.deepEqual(
    said((await page({ method: 'GET', id })).payload.approval),
    CHOSEN,
    'the approval page'
  );
  const got = (await invokeAgentTool(fyo, 'get_approval', { id }))
    .result as Any;
  t.deepEqual(said(got.approval ?? got), CHOSEN, 'get_approval');
  const decided = await page({
    method: 'POST',
    id,
    action: 'decide',
    body: {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked against the bill',
    },
  });
  t.deepEqual(
    [decided.payload.approval?.status, said(decided.payload.approval)],
    ['approved', CHOSEN],
    "the decision's answer"
  );
});

test('256 shown: in a batch, until the line has another tax', async (t) => {
  const bill = await write('draft_invoice_from_receipt', {
    receipt: await received(['Chè']),
  });
  const on = { schemaName: 'PurchaseInvoice', name: bill.name as string };
  const { batch } = await write('request_batch_approval', { documents: [on] });
  const shown = await page({
    method: 'GET',
    id: batch.id,
    query: { items: '1' },
  });
  t.deepEqual(said(shown.payload.batch.items[0]), CHOSEN, 'the batch page');
  const [row] = (await fyo.db.getAllRaw('PurchaseInvoiceItem', {
    fields: ['name'],
    filters: { parent: on.name },
  })) as { name: string }[];
  await fyo.db.update('PurchaseInvoiceItem', {
    name: row.name,
    tax: 'VAT-8-IN',
  });
  t.deepEqual(await withTaxChosen(fyo, on), {}, 'another tax: no note');
});

test('256: an order on a template whose side is not known', async (t) => {
  // 33312, the VAT on imports, is on neither side (issue 261).
  const [vat] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '33312' },
  })) as { name: string }[];
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Riêng 10',
      details: [{ account: vat.name, rate: 10 }],
    })
    .sync();
  const order = await write('create_draft_purchase_order', {
    party: 'NCC Mẫu',
    date: '2026-07-01',
    items: [{ item: 'Chè', quantity: 5, rate: '100000', tax: 'Riêng 10' }],
  });
  await write('confirm_order', { order: order.name });
  const { draft } = await write('draft_receipt_from_order', {
    order: order.name,
    location,
    date: '2026-07-02',
  });
  const receipt = await postReceipt(draft.name as string);
  t.deepEqual(
    await drafted({ receipt }),
    ['1: ORDER_SIDE_UNKNOWN'],
    'never used as if it were known'
  );
  t.deepEqual(
    await drafted({ receipt, lineTaxes: [{ line: 1, tax: 'Riêng 10' }] }),
    ['Riêng 10'],
    'stated: used'
  );
});

test('256: a stated tax counts only the lines the invoice has', async (t) => {
  const receipt = await received(['Chè', 'Ấm']);
  const [first] = (await fyo.db.getAllRaw('PurchaseReceiptItem', {
    fields: ['name'],
    filters: { parent: receipt, item: 'Chè' },
  })) as { name: string }[];
  await fyo.db.update('PurchaseReceiptItem', { name: first.name, quantity: 0 });
  t.deepEqual(
    await drafted({ receipt, lineTaxes: [{ line: 2, tax: 'VAT-8-IN' }] }),
    ['lineTaxes[0].line: there is no line 2: the invoice has 1'],
    'a line of no quantity is not invoiced, so not counted'
  );
});

test('256: a micro-enterprise, by its tax group on the day', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync('organizationType', 'micro');
  const receipt = await received(['Chè'], '2026-08-01');
  const refused = ['1: VAT_NOT_DEDUCTED'];
  t.deepEqual(await drafted({ receipt }), refused, 'no group recorded');
  const set = await page({
    method: 'POST',
    action: 'settings',
    body: {
      microTaxGroup: {
        vat: 'deduction',
        cit: 'taxableIncome',
        effectiveFrom: '2027-01-01',
      },
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'issue 256 test',
    },
  });
  t.equal(set.status, 200, 'the owner records a group that deducts VAT');
  t.deepEqual(
    await drafted({ receipt, date: '2026-12-31' }),
    refused,
    'the day before it starts'
  );
  t.deepEqual(
    await drafted({ receipt, date: '2027-01-10' }),
    ['VAT-10-IN'],
    'once it has started: chosen'
  );
});

test('256 shown: cleanup', async (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  await fyo.close();
  t.end();
});
