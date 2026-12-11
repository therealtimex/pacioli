/**
 * core2 r169 piece 2 (#90, r115 follow-up 2; the lead's Q3 and route calls;
 * Product/UX words-core2-r169 W2): the restriction form's server half,
 * POST /api/approvals/donor-restrictions. The owner adds a restriction,
 * changes one, retires it and brings it back; each is audited with the
 * owner as the one who acted, and posts nothing. The agent key gets 403,
 * as on the other approval-settings routes; a viewer too. Refusals are the
 * tools' own: a name taken (CONFLICT), a time restriction without its day,
 * a company off the nonprofit chart.
 *
 * Synthetic companies only (rule 9).
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-restrictionform169-012';
const AGENT_TOKEN = 'test-agent-token-restrictionform169-0123456';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the board minutes (synthetic)',
};
const STAGE = "Children's stage program (synthetic)";

async function post(body: Record<string, unknown>, token = APPROVER_TOKEN) {
  return (await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'donor-restrictions',
      body,
      headers: { authorization: `Bearer ${token}` },
    } as Any,
    { getFyo: () => fyo }
  )) as Any;
}

const listed = async (name: string) =>
  (
    (await invokeAgentTool(fyo, 'list_donor_restrictions', { status: 'all' }))
      .result as Any
  ).restrictions.find((r: Any) => r.name === name);

const FROZEN = [
  'AccountingLedgerEntry',
  'JournalEntry',
  'AgentApproval',
  'AgentApprovalBatch',
];
async function frozenHash() {
  const h = createHash('sha256');
  for (const schemaName of FROZEN) {
    const rows = await fyo.db.getAllRaw(schemaName, {
      fields: ['*'],
      orderBy: 'name',
      order: 'asc',
    });
    h.update(`${schemaName}\0${JSON.stringify(rows)}\0`);
  }
  return h.digest('hex');
}

async function lastAudit() {
  const [row] = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName', 'note'],
    orderBy: 'created',
    order: 'desc',
    limit: 1,
  })) as Any[];
  return row;
}

test('setup: a theatre company (synthetic) on the us-nonprofit chart', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Riverside Players (synthetic)',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  t.pass('set up');
  t.end();
});

test('the owner adds a restriction: 200, the restriction as the list gives it, audited with the owner as who acted; posts nothing', async (t) => {
  const h0 = await frozenHash();
  const out = await post({
    action: 'create',
    name: STAGE,
    purpose: "For the children's stage program",
    ...owner,
  });
  t.deepEqual(
    [out.status, out.payload.restriction, Boolean(out.payload.auditRecord)],
    [
      200,
      {
        name: STAGE,
        purpose: "For the children's stage program",
        kind: 'Purpose',
        availableFrom: null,
        donor: null,
        longLivedAssets: false,
        disabled: false,
      },
      true,
    ]
  );
  const audit = await lastAudit();
  t.deepEqual(
    [audit.kind, audit.targetName, String(audit.note)],
    [
      'DonorRestrictionAdded',
      STAGE,
      'create_donor_restriction by human:Owner (synthetic): the board minutes (synthetic)',
    ],
    'the audit names the owner'
  );
  t.equal((await listed(STAGE))?.name, STAGE, 'in the list');
  t.equal(await frozenHash(), h0, 'posts nothing, touches no approval');
  t.end();
});

test('the owner changes it, retires it and brings it back; each audited', async (t) => {
  const changed = await post({
    action: 'update',
    name: STAGE,
    purpose: 'For the stage program and its costumes',
    longLivedAssets: true,
    ...owner,
  });
  t.deepEqual(
    [
      changed.status,
      changed.payload.changed,
      changed.payload.restriction.purpose,
      changed.payload.restriction.longLivedAssets,
      (await lastAudit()).kind,
    ],
    [
      200,
      true,
      'For the stage program and its costumes',
      true,
      'DonorRestrictionChanged',
    ]
  );
  const retired = await post({
    action: 'update',
    name: STAGE,
    disabled: true,
    ...owner,
  });
  t.deepEqual(
    [
      retired.status,
      retired.payload.restriction.disabled,
      (await listed(STAGE))?.disabled,
    ],
    [200, true, true],
    'retired: still in the list, marked retired'
  );
  const back = await post({
    action: 'update',
    name: STAGE,
    disabled: false,
    ...owner,
  });
  t.deepEqual(
    [
      back.status,
      back.payload.restriction.disabled,
      (await listed(STAGE))?.disabled,
    ],
    [200, false, false],
    'brought back'
  );
  t.end();
});

test('refused: a name taken (any case), a time restriction without its day, an unknown donor; the agent key and an unknown action', async (t) => {
  const taken = await post({
    action: 'create',
    name: STAGE.toUpperCase(),
    purpose: 'again',
    ...owner,
  });
  t.deepEqual(
    [taken.status, taken.payload.code, taken.payload.details?.field],
    [409, 'CONFLICT', 'name'],
    'a name taken: at the name field (ui-dev)'
  );
  const noDay = await post({
    action: 'create',
    name: 'Winter season (synthetic)',
    purpose: 'For the winter season',
    kind: 'Time',
    ...owner,
  });
  t.deepEqual(
    [noDay.status, noDay.payload.details?.field],
    [400, 'availableFrom']
  );
  const donor = await post({
    action: 'create',
    name: 'Gift of a donor (synthetic)',
    purpose: 'x',
    donor: 'Nobody (synthetic)',
    ...owner,
  });
  t.deepEqual([donor.status, donor.payload.details?.field], [404, 'donor']);
  const h0 = await frozenHash();
  const agent = await post(
    {
      action: 'create',
      name: 'By the agent (synthetic)',
      purpose: 'x',
      ...owner,
    },
    AGENT_TOKEN
  );
  t.equal(agent.status, 403, 'the agent key is refused');
  t.equal(await listed('By the agent (synthetic)'), undefined, 'nothing added');
  t.equal(await frozenHash(), h0);
  const odd = await post({ action: 'delete', name: STAGE, ...owner });
  t.equal(odd.status, 400, 'an unknown action is refused');
  t.end();
});

test('teardown', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
});
closeTestFyo(fyo, __filename);
