/**
 * Issue 120, task gn1: a wrong customer GST registration number, signed on
 * posted sales, gets a way out. The owner corrects (or removes) the party's
 * number (POST /api/approvals/settings `partyGstRegistrationCorrection`);
 * nothing posted is rewritten, and a credit note plus a new invoice then
 * sign the right number. On a synthetic Singapore company.
 *
 * 1. Before: the agent's tool refuses the change, and its words name the
 *    owner's page and the credit-note way out.
 * 2. The read for the owner's page: the sales issued with the number, the
 *    approved drafts, the customer-accounting sales, the sales whose
 *    reprint reads the party.
 * 3. Refused, nothing written: a stale `from`, the same number, an empty
 *    `to`, a party with no number, an unknown party.
 * 4. The owner only: a named approver, a viewer and the agent key refused.
 * 5. Corrected: the party's number, one owner action naming the sales
 *    issued with the old number, an AuditRecord PartyGstChanged. The
 *    posted sale's snapshot, approval and InvoiceNow binding are as they
 *    were; the approved draft goes stale; a credit note and a new invoice
 *    sign the corrected number.
 * 6. Removed (L-gn1-2): allowed; the GST F5 then flags the customer's
 *    posted SRCA-S sales (SRCA_S_CUSTOMER_NOT_REGISTERED), and a credit
 *    note against one still posts.
 * 7. Outside Singapore: refused.
 *
 * All names and numbers are made up.
 */
import type { DocValueMap } from 'fyo/core/types';
import { parseSnapshotGstNumber } from 'models/baseModels/Invoice/invoiceNow';
import { ModelNameEnum } from 'models/types';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import {
  correctPartyGstRegistrationNumber,
  CORRECT_PARTY_GST_ACTION,
} from '../partyGstCorrection';
import { runInCompany } from '../companyContext';
import { approvalsPostingGate } from '../postingGate';
import { APPROVER_ACTION } from '../selfApproval';
import { invoiceNowBindingOf } from '../sgInvoiceNow/binding';
import { handleViewRequest } from '../viewHttp';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const TOKEN = 'synthetic-gn1-owner-approver-0123456789';
const AGENT_TOKEN = 'synthetic-gn1-agent-token-0123456789';
const PARTY = 'Synthetic Gn1 Customer';
const NONE = 'Synthetic Gn1 No Number';
const ITEM = 'Synthetic gn1 service';
const WRONG = 'M11111111A';
const RIGHT = 'M22222222B';
let seq = 0;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const envBefore: Record<string, string | undefined> = {};
const n: Record<string, string> = {};
const owner = {
  approverId: 'synthetic-owner',
  approverKind: 'human',
  reason: "Checked the customer's GST registration",
};

const run = async (tool: string, args: Row = {}) =>
  (
    await invokeAgentTool(fyo, tool, {
      ...args,
      agentId: 'synthetic-agent',
      reason: 'Synthetic gn1 test',
      idempotencyKey: `gn1-spec-${++seq}`,
    })
  ).result as Row;

async function refusalOf(tool: string, args: Row) {
  try {
    await run(tool, args);
  } catch (e) {
    return e as Row;
  }
  return null;
}

async function approve(schemaName: string, name: string) {
  const req = await run('request_approval', { schemaName, name });
  await decideApproval(
    fyo,
    req.approval.id,
    { decision: 'approve', ...owner, approverKind: 'human' },
    TOKEN
  );
  return req.approval.id as string;
}

async function post(schemaName: string, name: string) {
  const approval = await approve(schemaName, name);
  await run('submit_document', { schemaName, name });
  return approval;
}

const sale = async (date: string, rate: string, tax: string) =>
  (
    await run('create_draft_sales_invoice', {
      party: PARTY,
      receivableAccount: 'Debtors',
      date,
      items: [{ item: ITEM, quantity: 1, rate, tax }],
    })
  ).name as string;

const creditNote = async (invoice: string, date: string) =>
  (
    await run('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice,
      date,
      returnReason: 'Issued with the wrong customer GST number (synthetic)',
    })
  ).name as string;

const correct = (body: Row, token = TOKEN, extra: Row = {}) =>
  handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      headers: { authorization: `Bearer ${token}` },
      body: { partyGstRegistrationCorrection: body, ...owner, ...extra },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Row },
    (e) => ({ status: 0, payload: { error: e } as Row })
  );

/** A refusal's code, field and reason, thrown or answered. */
const errOf = (r: { payload: Row }) => {
  const p = r.payload;
  if (p.error instanceof Error) {
    const e = p.error as Row;
    return {
      code: e.code,
      field: e.details?.field,
      reason: e.details?.reason,
      message: e.message,
    };
  }
  if (p.success !== false) return null;
  return {
    code: p.code,
    field: p.details?.field,
    reason: p.details?.reason,
    message: p.error,
  };
};

const view = async (party: string) =>
  (
    (
      await handleViewRequest(
        {
          method: 'GET',
          route: 'party-gst-correction',
          headers: { authorization: `Bearer ${TOKEN}` },
          query: { party },
        },
        { getFyo: () => fyo }
      )
    ).payload as Row
  ).partyGstCorrection as Row;

const taxIdOf = async (party: string) =>
  ((await fyo.db.get('Party', party)) as Row).taxId ?? null;
const snapshotOf = async (name: string) =>
  ((await fyo.db.get('SalesInvoice', name)) as Row)
    .partyLegalRegistrationSnapshot as string | null;
const signedOf = async (name: string) =>
  parseSnapshotGstNumber(await snapshotOf(name));
const actions = async () =>
  (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['name', 'detail', 'approverId', 'reason'],
    filters: { action: CORRECT_PARTY_GST_ACTION },
  })) as Row[];
const audits = async () =>
  (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'kind', 'before', 'after', 'referenceName'],
    filters: { targetType: 'Party', targetName: PARTY },
  })) as Row[];
const approvalOf = async (id: string) =>
  (await invokeAgentTool(fyo, 'get_approval', { id })).result as Row;

test('setup: a GST-registered Singapore company; a customer with a (wrong) GST number and posted sales', async (t) => {
  for (const k of ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'])
    envBefore[k] = process.env[k];
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'Singapore',
      currency: 'SGD',
      companyName: 'Synthetic Gn1 Pte Ltd',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: 'Singapore - Chart of Accounts',
    },
    fyo
  );
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: 'M91234567X',
    taxId: '202612345A',
  } as DocValueMap);
  await run('create_party', { name: PARTY, role: 'Customer', taxId: WRONG });
  await run('create_party', { name: NONE, role: 'Customer' });
  await run('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  n.ca = await sale('2026-03-10', '12000.00', 'SRCA-S');
  n.caApproval = await post('SalesInvoice', n.ca);
  n.sr = await sale('2026-03-11', '500.00', 'SR');
  await post('SalesInvoice', n.sr);
  n.draft = await sale('2026-03-12', '700.00', 'SR');
  n.draftApproval = await approve('SalesInvoice', n.draft);
  t.equal(await signedOf(n.ca), WRONG, 'the SRCA-S sale signed the number');
  t.equal(await signedOf(n.sr), WRONG, 'the SR sale signed it too');
  t.end();
});

test('1. before: the agent can’t change it; its words name the owner’s page and the credit-note way out', async (t) => {
  const e = await refusalOf('set_party_gst_registration_number', {
    party: PARTY,
    gstRegistrationNumber: RIGHT,
  });
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION', 'still locked for the agent');
  t.ok(
    String(e?.message).includes(
      `/party-gst?party=${encodeURIComponent(PARTY)}`
    ),
    'names the owner’s page for this party'
  );
  t.ok(
    /a credit note against one and a new invoice/.test(String(e?.message)),
    'and the credit-note way out'
  );
  t.equal(await taxIdOf(PARTY), WRONG, 'unchanged');
  t.end();
});

test('2. the read for the owner’s page', async (t) => {
  const v = await view(PARTY);
  t.deepEqual(v.party, { name: PARTY, gstRegistrationNumber: WRONG });
  t.deepEqual(v.postedInvoices, { sales: 2, purchase: 0, count: 2 });
  t.deepEqual(
    (v.issuedWithNumber as Row[]).map((d) => [d.name, d.isReturn]),
    [
      [n.sr, false],
      [n.ca, false],
    ],
    'the sales issued with the number, newest first'
  );
  t.equal(v.issuedWithNumberCount, 2);
  t.equal(v.approvedDrafts, 1, 'the approved draft');
  t.equal(v.customerAccountingSales, 1, 'the SRCA-S sale');
  t.equal(v.reprintFromParty, 0, 'every posted sale kept its number');
  const none = await view(NONE);
  t.equal(none.party.gstRegistrationNumber, null);
  t.deepEqual(none.issuedWithNumber, []);
  t.end();
});

test('3. refused, nothing written', async (t) => {
  const was = {
    actions: (await actions()).length,
    audits: (await audits()).length,
  };
  const cases: [Row, string, string, string | undefined][] = [
    [
      { party: PARTY, from: 'M33333333C', to: RIGHT },
      'BUSINESS_RULE_VIOLATION',
      'from',
      'PARTY_GST_NUMBER_MOVED',
    ],
    [
      { party: PARTY, from: WRONG, to: 'm1111-1111-a' },
      'BUSINESS_RULE_VIOLATION',
      'to',
      'PARTY_GST_NUMBER_SAME',
    ],
    [
      { party: PARTY, from: WRONG, to: '  ' },
      'VALIDATION_ERROR',
      'to',
      undefined,
    ],
    [
      { party: NONE, from: WRONG, to: RIGHT },
      'BUSINESS_RULE_VIOLATION',
      'from',
      'PARTY_HAS_NO_GST_NUMBER',
    ],
    [
      { party: 'Synthetic Nobody', from: WRONG, to: RIGHT },
      'NOT_FOUND',
      'party',
      undefined,
    ],
  ];
  for (const [body, code, field, reason] of cases) {
    const e = errOf(await correct(body));
    t.deepEqual(
      [e?.code, String(e?.field).replace(/^.*\./, ''), e?.reason],
      [code, field, reason],
      `${JSON.stringify(body)}: ${e?.message}`
    );
    if (code !== 'VALIDATION_ERROR')
      t.ok(
        /Nothing was changed\.$/.test(String(e?.message)),
        'says nothing changed'
      );
  }
  const moved = errOf(
    await correct({ party: PARTY, from: 'M33333333C', to: RIGHT })
  );
  t.ok(
    String(moved?.message).includes(WRONG),
    'the moved refusal gives the number now'
  );
  t.equal(await taxIdOf(PARTY), WRONG, 'the number unchanged');
  t.equal((await actions()).length, was.actions, 'no owner action');
  t.equal((await audits()).length, was.audits, 'no audit record');
  t.end();
});

test('4. the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const tokens: string[] = [];
  for (const [kind, fullName] of [
    ['approver', 'Synthetic Approver'],
    ['viewer', 'Synthetic Viewer'],
  ] as const) {
    const made = await makeCredential(fyo, { kind, fullName }, {
      ...owner,
    } as never);
    tokens.push(made.token);
  }
  const got: unknown[] = [];
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  for (const token of [...tokens, AGENT_TOKEN]) {
    const r = await runInCompany(company as never, () =>
      correct({ party: PARTY, from: WRONG, to: RIGHT }, token)
    );
    got.push(errOf(r)?.code ?? r.status);
  }
  t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
  const blank = errOf(
    await correct({ party: PARTY, from: WRONG, to: RIGHT }, TOKEN, {
      reason: '  ',
    })
  );
  t.deepEqual(
    [blank?.code, String(blank?.field)],
    ['VALIDATION_ERROR', 'reason'],
    'the owner too: a reason is required'
  );
  t.equal(await taxIdOf(PARTY), WRONG, 'unchanged');
  t.equal((await actions()).length, 0, 'no owner action');
  t.end();
});

test('5. corrected by the owner: posted sales keep theirs; a credit note and a new invoice sign the right number', async (t) => {
  const r = await correct({
    party: PARTY,
    from: 'm1111-1111-a',
    to: ` ${RIGHT.toLowerCase()} `,
  });
  t.equal(r.status, 200, JSON.stringify(r.payload));
  const done = r.payload.partyGstRegistrationCorrectionRequest as Row;
  t.deepEqual(
    [done.before, done.after, done.changed, done.signedSales, done.warning],
    [{ taxId: WRONG }, { taxId: RIGHT }, true, [n.sr, n.ca], null]
  );
  t.equal(r.payload.changed, true);
  t.ok(r.payload.actionIds.includes(done.actionId), 'its action is listed');
  t.equal(await taxIdOf(PARTY), RIGHT, 'the party’s number corrected');

  const acts = await actions();
  t.equal(acts.length, 1, 'one owner action');
  t.deepEqual(JSON.parse(acts[0].detail), {
    party: PARTY,
    before: { taxId: WRONG },
    after: { taxId: RIGHT },
    postedInvoices: { sales: 2, purchase: 0, count: 2 },
    signedSales: [n.sr, n.ca],
  });
  t.deepEqual(
    [acts[0].approverId, acts[0].reason],
    [owner.approverId, owner.reason]
  );
  const audit = (await audits()).filter((a) => a.name === done.auditRecord);
  t.deepEqual(
    audit.map((a) => [
      a.kind,
      JSON.parse(a.before),
      JSON.parse(a.after),
      a.referenceName,
    ]),
    [['PartyGstChanged', { taxId: WRONG }, { taxId: RIGHT }, done.actionId]],
    'an AuditRecord PartyGstChanged tied to the action'
  );

  // Nothing posted is rewritten.
  t.equal(
    await signedOf(n.ca),
    WRONG,
    'the posted sale keeps the number it was issued with'
  );
  const a = await approvalOf(n.caApproval);
  t.deepEqual(
    [a.effectiveStatus, a.current],
    ['posted', true],
    'its approval still matches'
  );
  const b = (await invoiceNowBindingOf(fyo, 'SalesInvoice', n.ca)) as Row;
  t.deepEqual(
    [b.ok, b.identitySource],
    [true, 'signed'],
    'its InvoiceNow binding holds'
  );
  t.equal(
    (await approvalOf(n.draftApproval)).current,
    false,
    'the approved draft goes stale'
  );

  // The way out: a credit note and a new invoice, with the right number.
  n.note = await creditNote(n.ca, '2026-03-20');
  await post('SalesInvoice', n.note);
  t.equal(
    await signedOf(n.note),
    RIGHT,
    'the credit note signs the corrected number'
  );
  n.reissue = await sale('2026-03-21', '12000.00', 'SRCA-S');
  await post('SalesInvoice', n.reissue);
  t.equal(await signedOf(n.reissue), RIGHT, 'the new invoice signs it too');

  const v = await view(PARTY);
  t.deepEqual(
    (v.issuedWithNumber as Row[]).map((d) => d.name),
    [n.reissue, n.note],
    'the read now lists the sales issued with the corrected number'
  );
  t.end();
});

test('6. removed by the owner (L-gn1-2): the F5 flags the SRCA-S sales; a credit note still posts', async (t) => {
  const r = await correct({ party: PARTY, from: RIGHT, to: null });
  t.equal(r.status, 200, JSON.stringify(r.payload));
  const done = r.payload.partyGstRegistrationCorrectionRequest as Row;
  t.deepEqual(
    [done.after, done.signedSales],
    [{ taxId: null }, [n.reissue, n.note]]
  );
  t.equal(await taxIdOf(PARTY), null, 'removed');
  t.equal(await signedOf(n.reissue), RIGHT, 'posted sales keep theirs');

  const f5 = (
    await invokeAgentTool(fyo, 'get_gst_f5_return', { period: '2026-03' })
  ).result as Row;
  const flagged = ((f5.issues ?? []) as Row[])
    .filter((i) => i.code === 'SRCA_S_CUSTOMER_NOT_REGISTERED')
    .map((i) => i.name)
    .sort();
  t.deepEqual(
    flagged,
    [n.ca, n.reissue].sort(),
    'the F5 flags the customer’s SRCA-S invoices'
  );

  const note = await creditNote(n.reissue, '2026-03-25');
  await post('SalesInvoice', note);
  t.equal(
    ((await fyo.db.get('SalesInvoice', note)) as Row).submitted,
    true,
    'a credit note against an SRCA-S sale still posts'
  );
  t.equal(await signedOf(note), null, 'and signs no number');
  t.equal((await actions()).length, 2, 'a second owner action');
  t.equal(
    (await view(PARTY)).customerAccountingSales,
    2,
    'the page counts the SRCA-S invoices the F5 flags, not the two credit notes against them'
  );
  t.end();
});

test('7. outside Singapore: refused', async (t) => {
  const other = getTestFyo();
  await setupInstance(':memory:', getTestSetupWizardOptions(), other);
  try {
    await correctPartyGstRegistrationNumber(
      other,
      { party: PARTY, from: WRONG, to: RIGHT },
      { approverId: 'synthetic-owner', approverKind: 'human', reason: 'x' }
    );
    t.fail('not refused');
  } catch (e) {
    t.deepEqual(
      [(e as Row).code, (e as Row).details?.reason],
      ['BUSINESS_RULE_VIOLATION', 'NOT_SINGAPORE']
    );
  } finally {
    await other.close();
  }
  t.end();
});

test('close', async (t) => {
  for (const [k, v] of Object.entries(envBefore))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  await fyo.close();
  t.end();
});
