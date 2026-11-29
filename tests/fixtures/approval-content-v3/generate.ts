/**
 * Builds tests/fixtures/approval-content-v3/approval-content-v3.books.db: a
 * synthetic US company whose approvals and approval batches were requested
 * with the posting content of master 1d7ef9b6: shape 3, before #36 added
 * `sourceFiles` to invoices, journal entries and payments
 * (models/posting/postingContent.ts).
 *
 * It must run against the tree of commit 1d7ef9b6, not the current one
 * (a copy of node_modules, never a link to another checkout's):
 *
 *   mkdir <src> && git archive 1d7ef9b6 | tar -x -C <src>
 *   cp -c -R node_modules <src>/node_modules
 *   cp tests/fixtures/approval-content-v3/generate.ts <src>/
 *   (cd <src> && IS_TEST=true ./scripts/runner.sh generate.ts <out.books.db>)
 *
 * It prints each document's content hash at that commit; the test pins
 * them (hashes-at-1d7ef9b6.tsv).
 *
 * Contents (dated 2026-10-xx; approver token APPROVER_TOKEN below):
 * - JV-1001: a journal entry, a single approval, approved.
 * - JV-1002: a journal entry in batch APB-0001, pending.
 * - SINV-1001: a sales invoice, approved (single).
 * - SINV-1002: posted, then a payment PAY-1001 for it, approved (single).
 * - SINV-1003: posted, then a cancel approval, approved (not carried out).
 * All names and figures are made up (shared rule 9).
 */
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import { postingContentHash } from 'models/posting/postingContent';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';

export const APPROVER_TOKEN = 'fixture-approver-token-acv3-0123456789';

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error('usage: generate.ts <out.books.db>');
  if (fs.existsSync(out)) throw new Error(`${out} exists`);
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;

  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  registerPostingGate(fyo, approvalsPostingGate);
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Fixture Sources Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(out, options, fyo);

  let seq = 0;
  const who = { agentId: 'fixture-agent', reason: 'approval content fixture' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = async (tool: string, input: Record<string, unknown>): Promise<any> =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `acv3-${tool}-${++seq}`,
        ...who,
        ...input,
      })
    ).result;
  const approve = {
    decision: 'approve' as const,
    approverId: 'human-1',
    approverKind: 'human' as const,
    reason: 'checked',
  };
  const approved = async (schemaName: string, name: string, action?: string) => {
    const req = await run('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(fyo, req.approval.id, approve, APPROVER_TOKEN);
  };

  await run('create_party', { name: 'Fixture Customer', role: 'Customer' });
  await run('create_item', {
    name: 'Fixture Service',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  const je = (date: string, ref: string, amount: string) =>
    run('create_draft_journal_entry', {
      date,
      referenceNumber: ref,
      lines: [
        { account: 'Office Rent', debit: amount },
        { account: 'Cash', credit: amount },
      ],
    });
  const sale = (date: string, rate: string) =>
    run('create_draft_sales_invoice', {
      party: 'Fixture Customer',
      date,
      receivableAccount: 'Debtors',
      items: [{ item: 'Fixture Service', quantity: 1, rate, tax: null }],
    });

  const j1 = await je('2026-10-01', 'FX-RENT-1', '120.00');
  await approved('JournalEntry', j1.name);
  const j2 = await je('2026-10-02', 'FX-RENT-2', '80.00');
  await run('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name: j2.name }],
  });
  const s1 = await sale('2026-10-03', '300.00');
  await approved('SalesInvoice', s1.name);

  const s2 = await sale('2026-10-04', '450.00');
  await approved('SalesInvoice', s2.name);
  await run('submit_document', { schemaName: 'SalesInvoice', name: s2.name });
  const pay = await run('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: s2.name,
    amount: '450.00',
    date: '2026-10-05',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await approved('Payment', pay.payment.name);

  const s3 = await sale('2026-10-06', '210.00');
  await approved('SalesInvoice', s3.name);
  await run('submit_document', { schemaName: 'SalesInvoice', name: s3.name });
  await approved('SalesInvoice', s3.name, 'cancel');

  for (const [schemaName, name] of [
    ['JournalEntry', j1.name],
    ['JournalEntry', j2.name],
    ['SalesInvoice', s1.name],
    ['Payment', pay.payment.name],
    ['SalesInvoice', s3.name],
  ] as [string, string][]) {
    const doc = await fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    console.log(`${schemaName}\t${name}\t${postingContentHash(doc)}`);
  }
  await fyo.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
