/**
 * Issue 340: an approval signs the VAT invoice's series and number.
 *
 * - Only when set: an invoice without them has neither key in its content,
 *   so every approval stored for one still holds (testPurchaseVatInvoice242
 *   pins such a bill's hash).
 * - Set, changed or cleared after the approval: stale, on a bill and on a
 *   sale, alone and in a batch, with e-invoicing off and on.
 * - Not shaped fields: an approval stored without them, for a document that
 *   has them, doesn't match, to post or to cancel. One stored for a document
 *   without them does.
 *
 * A synthetic Vietnamese company; all names and figures are made up (rule 9).
 */
import test from 'tape';
import { postingContent } from 'models/posting/postingContent';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  approvalContent,
  contentHashOf,
  contentMatches,
  decideApproval,
} from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-340-vat-number';
const HUMAN = {
  approverId: 'human-1',
  approverKind: 'human' as const,
  reason: 'checked',
};
const PI = 'PurchaseInvoice';
const SI = 'SalesInvoice';
const SELLER = 'Công ty Mẫu Giấy Bút';
const BUYER = 'Công ty Cổ phần Khách Mẫu';
const ITEM = 'Dịch vụ Mẫu';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const call = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `t340-${tool}-${++seq}`,
      agentId: 'bill-agent',
      reason: 'issue 340 test',
      ...input,
    })
  ).result as Any;
const code = async (tool: string, input: Record<string, unknown>) => {
  try {
    await call(tool, input);
  } catch (e) {
    return (e as Any).code as string;
  }
  return 'done';
};

/** A draft with that series and number ([] for none), as an import stores them. */
async function draft(schemaName: string, vat: string[], date = '2026-07-03') {
  const made = await call(
    schemaName === PI
      ? 'create_draft_purchase_invoice'
      : 'create_draft_sales_invoice',
    {
      party: schemaName === PI ? SELLER : BUYER,
      date,
      items: [{ item: ITEM, quantity: 1, rate: '300000', tax: null }],
    }
  );
  if (vat.length) await setVat(schemaName, made.name, vat);
  return made.name as string;
}
async function setVat(schemaName: string, name: string, vat: string[]) {
  const doc = await fyo.doc.getDoc(schemaName, name);
  await doc.setAndSync({
    invoiceSeries: vat[0] ?? null,
    invoiceNumber: vat[1] ?? null,
  });
}
const content = async (schemaName: string, name: string) =>
  postingContent(await fyo.doc.getDoc(schemaName, name));

async function approved(schemaName: string, name: string) {
  const { approval } = await call('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    approval.id,
    { decision: 'approve', ...HUMAN },
    APPROVER_TOKEN
  );
  return approval;
}

test('setup: a seller, a buyer, a service', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await call('create_party', {
    name: SELLER,
    role: 'Supplier',
    taxId: '9900000340',
  });
  await call('create_party', { name: BUYER, role: 'Customer' });
  await call('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
  });
});

for (const schemaName of [PI, SI]) {
  test(`${schemaName}: signed only when set, and shown to the approver`, async (t) => {
    const none = await content(schemaName, await draft(schemaName, []));
    t.deepEqual(
      ['invoiceSeries' in none, 'invoiceNumber' in none],
      [false, false],
      'none: neither key'
    );
    const name = await draft(schemaName, ['1C26TAA', '340']);
    const { snapshot } = (await call('request_approval', { schemaName, name }))
      .approval;
    t.deepEqual(
      [snapshot.invoiceSeries, snapshot.invoiceNumber],
      ['1C26TAA', '340'],
      'set: both, as stored'
    );
  });

  test(`${schemaName}: set, changed or cleared after the approval: stale`, async (t) => {
    for (const [what, from, to] of [
      ['set', [], ['1C26TBB', '1']],
      ['the number changed', ['1C26TBB', '2'], ['1C26TBB', '3']],
      ['the series changed', ['1C26TBB', '4'], ['1C26TCC', '4']],
      ['cleared', ['1C26TBB', '5'], []],
    ] as [string, string[], string[]][]) {
      const name = await draft(schemaName, from);
      await approved(schemaName, name);
      await setVat(schemaName, name, to);
      t.equal(
        await code('submit_document', { schemaName, name }),
        'APPROVAL_STALE',
        what
      );
    }
    const name = await draft(schemaName, ['1C26TBB', '6']);
    await approved(schemaName, name);
    t.equal(
      await code('submit_document', { schemaName, name }),
      'done',
      'unchanged: posts'
    );
  });

  test(`${schemaName}: in a batch, stale for that one only`, async (t) => {
    const a = await draft(schemaName, ['1C26TDD', '1']);
    const b = await draft(schemaName, []);
    const req = await call('request_batch_approval', {
      documents: [a, b].map((name) => ({ schemaName, name })),
    });
    await decideBatch(
      fyo,
      (req.batch?.id ?? req.id) as string,
      { decision: 'approve', ...HUMAN },
      APPROVER_TOKEN
    );
    await setVat(schemaName, a, ['1C26TDD', '2']);
    t.deepEqual(
      [
        await code('submit_document', { schemaName, name: a }),
        await code('submit_document', { schemaName, name: b }),
      ],
      ['APPROVAL_STALE', 'done'],
      'the changed one, not the other'
    );
  });

  test(`${schemaName}: approvals stored before the two were signed`, async (t) => {
    const before = (c: Any) => {
      const strip = ({ invoiceSeries, invoiceNumber, ...rest }: Any) => rest;
      const snapshot = c.document
        ? { ...c, document: strip(c.document) }
        : strip(c);
      return { snapshot, contentHash: contentHashOf(snapshot) };
    };
    const matches: Record<string, boolean[]> = {};
    for (const vat of [[], ['1C26TEE', '1']]) {
      const name = await draft(schemaName, vat);
      await approved(schemaName, name);
      const doc = await fyo.doc.getDoc(schemaName, name);
      const submit = approvalContent(doc, 'submit') as Any;
      await call('submit_document', { schemaName, name });
      const cancel = approvalContent(
        await fyo.doc.getDoc(schemaName, name),
        'cancel'
      ) as Any;
      matches[vat.length ? 'with' : 'without'] = [submit, cancel].map((c) =>
        contentMatches(before(c), c)
      );
    }
    t.deepEqual(
      matches,
      { without: [true, true], with: [false, false] },
      'to post, to cancel: hold without a series and number, asked again with them'
    );
  });
}

test('e-invoicing on: a sale given a series after its approval is stale', async (t) => {
  const settings = await fyo.doc.getDoc(
    'AccountingSettings',
    'AccountingSettings',
    { skipDocumentCache: true }
  );
  await settings.setAndSync({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceTemplate: '1',
    einvoiceSeries: '1C26TAA',
    einvoiceFrom: '2026-07-10',
  });
  for (const [what, date, block] of [
    ['a sale Pacioli would issue', '2026-07-12', true],
    ['a sale dated before e-invoicing began', '2026-07-05', false],
  ] as [string, string, boolean][]) {
    const name = await draft(SI, [], date);
    const approval = await approved(SI, name);
    t.equal(Boolean(approval.snapshot.einvoice), block, `${what}: its block`);
    await setVat(SI, name, ['1C26TFF', block ? '1' : '2']);
    t.equal(
      await code('submit_document', { schemaName: SI, name }),
      'APPROVAL_STALE',
      `${what}: stale`
    );
  }
});

closeTestFyo(fyo, __filename);
