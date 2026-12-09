/**
 * Pacioli #114 round 2, item D (agent r183): a company outside Vietnam signs,
 * shows and posts its approvals byte for byte as before the e-invoice block
 * (content shape 6). The digest below is of this test's record as written
 * at master 41916a46, before core-dev's block (issue/114-round2-core) and
 * agent-dev's D: the content hash and snapshot of a sales invoice's
 * approval pending, approved and posted, every key of its view, the
 * overview, the posting, and the cancel's content and request. The same
 * record for a Vietnamese company with e-invoicing off is pinned in
 * testEInvoiceApprovals.spec.ts. Synthetic names only (rule 9).
 */
import { createHash } from 'crypto';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  approvalContent,
  contentHashOf,
  decideApproval,
  describeApproval,
  getApproval,
} from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-einv-golden-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const run = async (
  tool: string,
  input: Record<string, unknown>
): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `golden-${++seq}`,
      agentId: 'golden-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result;
const view = async (id: string) => {
  const a = (await getApproval(fyo, id))!;
  const v: Any = await describeApproval(fyo, a);
  return {
    contentHash: a.contentHash,
    snapshot: a.snapshot,
    keys: Object.keys(v).sort(),
    overview: v.overview,
    effectiveStatus: v.effectiveStatus,
    current: v.current,
    posting: v.posting,
  };
};
test('outside Vietnam: the approval as at 41916a46, byte for byte', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Golden Co',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  await run('create_party', { name: 'Golden Buyer', role: 'Customer' });
  await run('create_item', {
    name: 'Golden Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
    rate: '1500000',
  });
  const si = (
    await run('create_draft_sales_invoice', {
      party: 'Golden Buyer',
      date: '2026-05-04',
      items: [
        { item: 'Golden Service', quantity: 2, rate: '1500000', tax: null },
      ],
    })
  ).name as string;
  const out: Record<string, unknown> = { si };
  const ask = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: si,
  });
  out.pending = await view(ask.approval.id);
  await decideApproval(
    fyo,
    ask.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  out.approved = await view(ask.approval.id);
  await run('submit_document', { schemaName: 'SalesInvoice', name: si });
  out.posted = await view(ask.approval.id);
  const doc = await fyo.doc.getDoc('SalesInvoice', si, {
    skipDocumentCache: true,
  });
  out.cancelContentHash = contentHashOf(approvalContent(doc, 'cancel'));
  const c = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name: si,
    action: 'cancel',
  });
  out.cancelPending = await view(c.approval.id);
  const record = JSON.stringify(out, null, 1);
  t.notOk(record.includes('einvoice'), 'no `einvoice` anywhere');
  t.equal(
    (out.pending as Any).contentHash,
    'd1379ce70583bccc9f40fac1d6354b8427822e7efa25d79176e2ced2f3d54da3',
    'the content hash as at 41916a46'
  );
  t.equal(
    out.cancelContentHash,
    '8b6fcd948b4a51f971b42c40147e89fbe18cbe876a9de2047570d81ad0ffeb96',
    'the cancel’s content hash as at 41916a46'
  );
  t.equal(
    createHash('sha256').update(record).digest('hex'),
    'b4e81ae409a4506ce0c8c9b5b01dbae50c6f395567006753d82a32bb140c582b',
    'the whole record as at 41916a46: hashes, snapshots, view keys, overview, posting'
  );
});
test('cleanup', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
