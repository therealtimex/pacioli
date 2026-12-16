/**
 * Issue 190: the company the stock unit specs share, with the agent's tools
 * and an approver. Synthetic, US; all names and figures are made up (rule 9).
 */
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access */
export type Any = any;
export const TOKEN = 'test-approver-token-stock-units-01';

export async function company() {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Grain Units Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  let n = 0;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `stock-units-${++n}`,
        agentId: 'stock-units-agent',
        reason: 'stock units test',
        ...input,
      })
    ).result as Any;
  const order = async (name: string) =>
    (await invokeAgentTool(fyo, 'get_order', { order: name })).result as Any;
  const approve = async (schemaName: string, name: string, action?: string) => {
    const r = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    await decideApproval(
      fyo,
      r.approval.id,
      {
        decision: 'approve',
        approverId: 'owner',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
  };
  const post = async (schemaName: string, name: string) => {
    await approve(schemaName, name);
    await write('submit_document', { schemaName, name });
  };
  const item = (name: string, unit: string) =>
    write('create_item', {
      name,
      for: 'Both',
      itemType: 'Product',
      incomeAccount: 'Sales',
      tax: null,
      trackItem: true,
      unit,
      rate: '10.00',
    });
  await write('create_location', { name: 'Dock' });
  await write('create_party', { name: 'Maker', role: 'Supplier' });
  await write('create_party', { name: 'Buyer', role: 'Customer' });
  return { fyo, write, order, approve, post, item };
}
export type Co = Awaited<ReturnType<typeof company>>;

export const said = async (fn: () => Promise<unknown>): Promise<Any> => {
  try {
    await fn();
    return null;
  } catch (error) {
    return error;
  }
};
export const storedLines = async (
  fyo: Fyo,
  schemaName: string,
  parent: string
) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['quantity', 'unit', 'transferUnit', 'unitConversionFactor'],
      filters: { parent },
    })) as Any[]
  ).map((r) => [
    Number(r.quantity),
    r.unit,
    r.transferUnit,
    Number(r.unitConversionFactor),
  ]);
/** The line as it was entered, which the approval page shows. */
export const enteredAs = async (fyo: Fyo, schemaName: string, parent: string) =>
  (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'quantity',
        'unit',
        'transferQuantity',
        'transferUnit',
        'unitConversionFactor',
      ],
      filters: { parent },
    })) as Any[]
  ).map((r) => [
    Number(r.quantity),
    r.unit,
    Number(r.transferQuantity),
    r.transferUnit,
    Number(r.unitConversionFactor),
  ]);
export const line = (item: string, extra: Any = {}) => ({
  item,
  quantity: 20,
  rate: '10.00',
  tax: null,
  ...extra,
});
export const limit = (fyo: Fyo) =>
  fyo.singles.AccountingSettings!.setAndSync(
    'purchaseOrderApprovalAbove',
    fyo.pesa(100)
  );
