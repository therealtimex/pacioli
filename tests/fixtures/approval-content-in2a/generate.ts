/** Synthetic pre-in2a approvals. Run before implementation at bb61d5606. */
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { postingContent, contentHashOf } from 'models/posting/postingContent';
import fs from 'fs';
import path from 'path';
async function main() {
  const token = 'synthetic-in2a-approver-token-0123456789';
  process.env.PACIOLI_APPROVER_TOKEN = token;
  for (const [code, country] of [
    ['us', 'United States'],
    ['vn', 'Vietnam'],
  ]) {
    const target = path.join(__dirname, `${code}.books.db`);
    if (fs.existsSync(target)) throw new Error('Fixture exists');
    const fyo = new Fyo({
      DatabaseDemux: DatabaseManager,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    await setupInstance(
      target,
      await resolveSetupWizardOptions(fyo, {
        country,
        companyName: `Synthetic ${code} fixture`,
        fiscalYearStart: '2026-01-01',
      }),
      fyo
    );
    let n = 0;
    const run = async <T = Record<string, unknown>>(
      tool: string,
      input: Record<string, unknown>
    ): Promise<T> =>
      (
        await invokeAgentTool(fyo, tool, {
          agentId: 'fixture-agent',
          reason: 'Synthetic upgrade fixture',
          idempotencyKey: `in2a-fixture-${++n}`,
          ...input,
        })
      ).result as T;
    await run('create_party', { name: 'Synthetic Buyer', role: 'Customer' });
    const accounts = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'rootType'],
      filters: { isGroup: false },
    })) as { name: string; rootType: string }[];
    const income = accounts.find((a) => a.rootType === 'Income')!.name;
    const expense = accounts.find((a) => a.rootType === 'Expense')!.name;
    await run('create_item', {
      name: 'Synthetic service',
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: income,
      expenseAccount: expense,
      tax: null,
    });
    const sale = await run<{ name: string }>('create_draft_sales_invoice', {
      party: 'Synthetic Buyer',
      date: '2026-03-10',
      items: [
        {
          item: 'Synthetic service',
          quantity: 1,
          rate: code === 'vn' ? '100000' : '100.00',
          tax: null,
        },
      ],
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
        reason: 'Synthetic fixture approved before in2a',
      },
      token
    );
    const doc = await fyo.doc.getDoc('SalesInvoice', sale.name);
    const content = postingContent(doc);
    fs.writeFileSync(
      path.join(__dirname, `${code}.json`),
      JSON.stringify(
        {
          base: 'bb61d560683bc87027081094e99d02d161958679',
          name: sale.name,
          approval: req.approval.id,
          content,
          hash: contentHashOf(content),
        },
        null,
        2
      ) + '\n'
    );
    await fyo.close();
    console.log(`generated ${code}`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
