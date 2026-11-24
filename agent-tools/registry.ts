import { createDraftSalesInvoice, submitDocument } from './tools/invoices';
import { createItem, createParty, updateAccountingSettings } from './tools/masters';
import { recordPayment } from './tools/payments';
import {
  describeSchema,
  getCompanyContext,
  listAgentActions,
  listOutstandingInvoices,
} from './tools/read';
import { getTrialBalance } from './tools/trialBalance';
import { AgentTool } from './types';

export const AGENT_TOOLS: Record<string, AgentTool> = Object.fromEntries(
  [
    describeSchema,
    getCompanyContext,
    createParty,
    createItem,
    updateAccountingSettings,
    createDraftSalesInvoice,
    submitDocument,
    recordPayment,
    listOutstandingInvoices,
    getTrialBalance,
    listAgentActions,
  ].map((t) => [t.name, t])
);

export const CONVENTIONS = {
  transport:
    'POST /api/agent-tools/<tool> with the input object as the JSON body (or POST /api/agent-tools/invoke with {"tool","input"}).',
  response:
    'Success: {"success":true,"tool","result","idempotency"?}. Failure: {"success":false,"tool","error","code","details"}; details.field / details.issues[] name the bad input path.',
  money:
    'Money is a decimal string ("1250.00"), never a JSON number. Results carry the full stored precision with at least two decimals.',
  dates: 'Dates are YYYY-MM-DD calendar dates in the company books.',
  writes:
    'Every write tool requires idempotencyKey, agentId and reason. Same key + same input → original result, nothing new created (idempotency.replayed = true). Same key + different input → 409 IDEMPOTENCY_KEY_REUSED.',
  drafts:
    'create_draft_sales_invoice never posts to the ledger; submit_document is the only tool that posts a sales invoice.',
};

export function listAgentToolsManifest() {
  return {
    name: 'pacioli-agent-tools',
    version: 1,
    conventions: CONVENTIONS,
    tools: Object.values(AGENT_TOOLS).map((t) => ({
      name: t.name,
      kind: t.kind,
      description: t.description,
      endpoint: `/api/agent-tools/${t.name}`,
      inputSchema: t.input.schema(),
    })),
  };
}
