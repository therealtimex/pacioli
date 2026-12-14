/**
 * Synthetic Singapore approvals made BEFORE task gstn (Refs #120), at base
 * dd2b627904d89afc33a33a93356ccbffbfacba5a. Run before implementation.
 */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { registerPostingGate } from 'models/posting/gate';
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { postingContent, contentHashOf } from 'models/posting/postingContent';
import fs from 'fs';
import path from 'path';

const BASE = 'dd2b627904d89afc33a33a93356ccbffbfacba5a';

async function main() {
  const token = 'synthetic-gstn-approver-token-0123456789';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const target = path.join(__dirname, 'sg.books.db');
  if (fs.existsSync(target)) throw new Error('Fixture exists');
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  fyo.store.appVersion = '0.37.0';
  registerPostingGate(fyo, approvalsPostingGate);
  await setupInstance(
    target,
    await resolveSetupWizardOptions(fyo, {
      country: 'Singapore',
      companyName: 'Synthetic gstn fixture Pte Ltd',
      fiscalYearStart: '2026-01-01',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    }),
    fyo
  );
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync('gstRegistrationNumber', 'M91234567X');

  let n = 0;
  const run = async <T = Record<string, unknown>>(
    tool: string,
    input: Record<string, unknown>
  ): Promise<T> =>
    (
      await invokeAgentTool(fyo, tool, {
        agentId: 'fixture-agent',
        reason: 'Synthetic upgrade fixture',
        idempotencyKey: `gstn-fixture-${++n}`,
        ...input,
      })
    ).result as T;
  await run('create_party', { name: 'Synthetic Buyer', role: 'Customer' });
  await run('set_party_gst_registration_number', {
    party: 'Synthetic Buyer',
    gstRegistrationNumber: 'M21234567K',
  });
  await run('set_party_legal_identity', {
    party: 'Synthetic Buyer',
    legalRegistrationNumber: '202612345A',
    isIndividual: false,
  });
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType'],
    filters: { isGroup: false },
  })) as { name: string; rootType: string }[];
  const income = accounts.find((a) => a.rootType === 'Income')!.name;
  const expense = accounts.find((a) => a.rootType === 'Expense')!.name;
  await run('create_item', {
    name: 'Synthetic goods',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: income,
    expenseAccount: expense,
    tax: null,
  });

  const approved = async (tax: string, date: string) => {
    const sale = await run<{ name: string }>('create_draft_sales_invoice', {
      party: 'Synthetic Buyer',
      date,
      items: [{ item: 'Synthetic goods', quantity: 1, rate: '12000.00', tax }],
    });
    const req = await run<{ approval: { id: string } }>('request_approval', {
      schemaName: 'SalesInvoice',
      name: sale.name,
    });
    await decideApproval(
      fyo,
      req.approval.id,
      {
        decision: 'approve',
        approverId: 'synthetic-owner',
        approverKind: 'human',
        reason: 'Synthetic fixture approved before gstn',
      },
      token
    );
    return { name: sale.name, approval: req.approval.id };
  };

  // Posted before gstn: its signed content has no GST number.
  const posted = await approved('SRCA-S', '2026-03-10');
  await run('submit_document', { schemaName: 'SalesInvoice', name: posted.name });
  // Approved before gstn, not posted.
  const draft = await approved('SR', '2026-03-11');

  const out: Record<string, unknown> = { base: BASE };
  for (const [key, ref] of Object.entries({ posted, draft })) {
    const doc = await fyo.doc.getDoc('SalesInvoice', ref.name);
    const content = postingContent(doc);
    out[key] = { ...ref, content, hash: contentHashOf(content) };
  }
  fs.writeFileSync(
    path.join(__dirname, 'sg.json'),
    JSON.stringify(out, null, 2) + '\n'
  );
  await fyo.close();
  console.log('generated sg');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
