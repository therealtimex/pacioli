/**
 * Pacioli (#105 piece 105-7, task f105; g105 follow-up S4, verdict-v2 #2;
 * Product/UX words-105-7): a viewer reading /api/view/grants isn't told to
 * "Ask your agent to discard it" for a grant whose commitment entry was
 * rejected (a viewer can't): its line stops at "isn't counted" and says the
 * owner decides. The owner's line, and the agent's, are unchanged. Each row
 * says `rejected`. Synthetic companies only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { makeCredential } from 'server/credentials';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER = 'test-approver-token-grants-viewer-0123456789abcdef';
const AGENT = 'test-agent-token-grants-viewer-0123456789abcdef';
const READING = 'Reading Bridge (synthetic)';
const opened: Fyo[] = [];
let key = 0;

async function company(): Promise<Fyo> {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Grants Viewer Sample (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'private-foundation',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: READING, role: 'Both' })
    .sync();
  opened.push(fyo);
  return fyo;
}

const run = async (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `f105-viewer-${tool}-${++key}`,
      agentId: 'grants-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result as Any;

const view = (fyo: Fyo, query: Record<string, string>, token: string) =>
  handleViewRequest(
    {
      method: 'GET',
      route: 'grants',
      query,
      headers: { authorization: `Bearer ${token}` },
    } as Any,
    { getFyo: () => fyo } as Any
  ) as Promise<{ status: number; payload: Any }>;

test('a rejected commitment: the owner is told the way out, a viewer that the owner decides', async (t) => {
  const fyo = await company();
  const drafted = await run(fyo, 'draft_grant', {
    grantee: READING,
    recipientStatus: 'PC',
    purpose: 'After-school reading program, 2026–27',
    approvedOn: '2026-03-10',
    amount: '30000',
  });
  const id = (
    await run(fyo, 'request_approval', {
      schemaName: ModelNameEnum.JournalEntry,
      name: drafted.name,
    })
  ).approval.id as string;
  const decided = (await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'reject',
        approverId: 'Owner (synthetic)',
        approverKind: 'human',
        reason: 'synthetic',
      },
      headers: { authorization: `Bearer ${APPROVER}` },
    } as Any,
    { getFyo: () => fyo }
  )) as { status: number };
  t.equal(decided.status, 200, 'the commitment is rejected');
  const grant = drafted.grant.grant as string;

  const owner = await view(fyo, {}, APPROVER);
  const ownerOne = await view(fyo, { name: grant }, APPROVER);
  const ownerLine =
    "Approved by the board 2026-03-10 · 30,000.00 · its commitment entry was rejected, so it isn't counted. Ask your agent to discard it, which removes the grant, and to draft the grant again if the board's decision stands";
  t.deepEqual(
    [
      owner.payload.grants.grants[0].rejected,
      owner.payload.grants.grants[0].history,
      ownerOne.payload.grant.rejected,
      ownerOne.payload.grant.history,
    ],
    [true, ownerLine, true, ownerLine],
    "the owner's lines: unchanged, with rejected: true"
  );

  const asViewer = await runInCompany(
    {
      id: 'main',
      fyo: () => fyo,
      approverToken: () => APPROVER,
      agentToken: () => AGENT,
    } as Any,
    async () => {
      const made = await makeCredential(
        fyo,
        { kind: 'viewer', fullName: 'Viewer (synthetic)' },
        {
          approverId: 'Owner (synthetic)',
          approverKind: 'human',
          reason: '105-7 test',
        } as Any
      );
      return {
        list: await view(fyo, {}, made.token),
        one: await view(fyo, { name: grant }, made.token),
      };
    }
  );
  const viewerLine =
    "Approved by the board 2026-03-10 · 30,000.00 · its commitment entry was rejected, so it isn't counted.";
  t.deepEqual(
    [
      asViewer.list.status,
      asViewer.list.payload.grants.grants[0].history,
      asViewer.one.status,
      asViewer.one.payload.grant.history,
    ],
    [200, viewerLine, 200, viewerLine],
    'a viewer\'s lines: no "Ask your agent"'
  );
  const agent = (await invokeAgentTool(fyo, 'get_grants', {})).result as Any;
  t.equal(agent.grants[0].history, ownerLine, "the agent's line: unchanged");
  t.end();
});

test('close the companies', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
