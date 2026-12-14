/**
 * task gstn (#120, L16): the customer's GST number in Singapore approvals.
 * - Approvals signed before gstn (tests/fixtures/approval-content-gstn,
 *   generated at the base): the posted one keeps its bytes and verifies;
 *   the approved draft goes stale once (lead-accepted, as in2a's).
 * - Today: the number is signed, posting keeps the binding, a change makes
 *   a draft's approval stale, and L-gstn-1 = A refuses the request.
 * Synthetic data only.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { DatabaseManager } from 'backend/database/manager';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { registerPostingGate } from 'models/posting/gate';
import {
  canonicalJSON,
  contentHashOf,
  postingContent,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import {
  AGENT_APPROVAL,
  contentMatches,
  decideApproval,
  getApproval,
} from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const FIXTURE_TOKEN = 'synthetic-gstn-approver-token-0123456789';
const fixtures = path.join(
  __dirname,
  '../../tests/fixtures/approval-content-gstn'
);

const withTokens = async (token: string, fn: () => Promise<void>) => {
  const oldToken = process.env.PACIOLI_APPROVER_TOKEN;
  const oldAgent = process.env.PACIOLI_AGENT_TOOL_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  try {
    await fn();
  } finally {
    if (oldToken === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = oldToken;
    if (oldAgent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    else process.env.PACIOLI_AGENT_TOOL_TOKEN = oldAgent;
  }
};

test('fixture: approvals signed before gstn, after the upgrade', async (t) => {
  await withTokens(FIXTURE_TOKEN, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-gstn-upgrade-'));
    const dbPath = path.join(dir, 'synthetic.books.db');
    fs.copyFileSync(path.join(fixtures, 'sg.books.db'), dbPath);
    const pinned = JSON.parse(
      fs.readFileSync(path.join(fixtures, 'sg.json'), 'utf8')
    );
    const fyo = new Fyo({
      DatabaseDemux: DatabaseManager,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    try {
      fyo.store.appVersion = '0.37.0';
      registerPostingGate(fyo, approvalsPostingGate);
      await initializeInstance(dbPath, false, '', fyo);

      const posted = await fyo.doc.getDoc('SalesInvoice', pinned.posted.name);
      await posted.sync();
      t.equal(
        canonicalJSON(postingContent(posted)),
        canonicalJSON(pinned.posted.content),
        'posted: canonical content byte-identical'
      );
      t.equal(
        contentHashOf(postingContent(posted)),
        pinned.posted.hash,
        'posted: exact original hash'
      );
      t.notOk(
        'partyGstRegistrationNumber' in
          (postingContent(posted).invoiceNow as Row),
        'posted: no number signed, none added (no live fallback)'
      );
      const a = (
        await invokeAgentTool(fyo, 'get_approval', {
          id: pinned.posted.approval,
        })
      ).result as Row;
      t.equal(a.effectiveStatus, 'posted', 'posted: its approval stands');
      t.equal(a.current, true, 'posted: content still matches');
      t.equal(a.decision?.signatureCheck, 'valid', 'posted: signature valid');

      const draft = await fyo.doc.getDoc('SalesInvoice', pinned.draft.name);
      await draft.sync();
      t.equal(
        (postingContent(draft).invoiceNow as Row).partyGstRegistrationNumber,
        'M21234567K',
        'approved draft: the number joins its content'
      );
      const d = (
        await invokeAgentTool(fyo, 'get_approval', {
          id: pinned.draft.approval,
        })
      ).result as Row;
      t.equal(d.current, false, 'approved draft: stale once (accepted)');
    } finally {
      await fyo.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  t.end();
});

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-gstn-live-approver-0123456789';
const WITH = 'Synthetic GST Buyer';
const OTHER = 'Synthetic Second Buyer';
const WITHOUT = 'Synthetic Unregistered Buyer';
const ITEM = 'Synthetic goods';
let seq = 0;
const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(
      fyo,
      tool,
      tool.startsWith('get_')
        ? args
        : {
            ...args,
            agentId: 'synthetic-agent',
            reason: 'Synthetic gstn test',
            idempotencyKey: `gstn-live-${++seq}`,
          }
    )
  ).result as Row;
const draft = async (party: string, tax: string) =>
  (
    await run('create_draft_sales_invoice', {
      party,
      receivableAccount: 'Debtors',
      date: '2026-03-10',
      items: [{ item: ITEM, quantity: 1, rate: '12000.00', tax }],
    })
  ).name as string;
const approve = async (name: string) => {
  const req = await run('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'synthetic-owner',
      approverKind: 'human',
      reason: 'Checked synthetic sale',
    },
    TOKEN
  );
  return req.approval.id as string;
};

const savedEnv = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
test('setup: a GST-registered Singapore company and three customers', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic gstn Live Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: 'M91234567X' } as DocValueMap);
  for (const [party, gst] of [
    [WITH, 'M21234567K'],
    [OTHER, 'M23333333K'],
    [WITHOUT, null],
  ] as const) {
    await run('create_party', { name: party, role: 'Customer' });
    if (gst)
      await run('set_party_gst_registration_number', {
        party,
        gstRegistrationNumber: gst,
      });
  }
  await run('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  t.end();
});

test('1. signed, approved and posted: the binding holds with the number', async (t) => {
  const name = await draft(WITH, 'SRCA-S');
  const id = await approve(name);
  const signed = (await getApproval(fyo, id))!;
  const signedContent = (signed.snapshot as Row).content ?? signed.snapshot;
  t.match(
    JSON.stringify(signedContent),
    /"partyGstRegistrationNumber":"M21234567K"/,
    'the approval signs the number'
  );
  await run('submit_document', { schemaName: 'SalesInvoice', name });
  const doc = await fyo.doc.getDoc('SalesInvoice', name);
  t.ok(doc.submitted, 'posted through the real gate');
  t.ok(
    contentMatches((await getApproval(fyo, id))!, postingContent(doc)),
    'posted content still matches the consumed approval'
  );
  const a = (await run('get_approval', { id })) as Row;
  t.equal(a.effectiveStatus, 'posted', 'approval consumed');
  t.equal(a.current, true, 'and current');
  const read = (await run('get_invoicenow_stored_data', {
    schemaName: 'SalesInvoice',
    name,
  })) as Row;
  t.equal(
    read.invoice?.partyGstRegistrationNumber,
    'M21234567K',
    'the stored-data read shows the signed number'
  );
  t.end();
});

test('2. a draft approved, then the customer number changed: stale', async (t) => {
  const name = await draft(OTHER, 'SR');
  const id = await approve(name);
  await run('set_party_gst_registration_number', {
    party: OTHER,
    gstRegistrationNumber: 'M24444444K',
  });
  const a = (await run('get_approval', { id })) as Row;
  t.equal(a.current, false, 'the approval no longer matches');
  t.end();
});

test('3. L-gstn-1: no approval is requested for an SRCA-S sale without the customer number', async (t) => {
  const name = await draft(WITHOUT, 'SRCA-S');
  t.ok(name, 'the draft saves');
  let err: Row | null = null;
  try {
    await run('request_approval', { schemaName: 'SalesInvoice', name });
  } catch (e) {
    err = e as Row;
  }
  t.equal(err?.code, 'BUSINESS_RULE_VIOLATION', 'refused');
  t.equal(err?.details?.coreCode, 'SG_SRCA_S_NO_CUSTOMER_GST', 'core code');
  t.equal(err?.details?.field, 'party', 'on the party');
  t.match(
    String(err?.message),
    /^party: .*set_party_gst_registration_number.*No approval was requested\.$/,
    'the way out, and nothing requested'
  );
  t.ok(
    String(err?.message).includes(' and ask for approval again,') &&
      !String(err?.message).includes('post again'),
    'the request words say ask for approval again (piece 1 S4)'
  );
  const stored = await fyo.db.getAllRaw(AGENT_APPROVAL, {
    filters: { referenceName: name },
  });
  t.equal(stored.length, 0, 'no approval stored');
  t.notOk(
    ((await fyo.db.get('SalesInvoice', name)) as Row).submitted,
    'not posted'
  );
  const sr = await draft(WITHOUT, 'SR');
  t.ok(await approve(sr), 'an SR sale for the same customer is requested');
  t.end();
});

test('teardown', async (t) => {
  await fyo.close();
  if (savedEnv.approver === undefined)
    delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = savedEnv.approver;
  if (savedEnv.agent !== undefined)
    process.env.PACIOLI_AGENT_TOOL_TOKEN = savedEnv.agent;
  t.end();
});
