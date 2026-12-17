/**
 * Task vn11 (#111): the owner sets a foreign contractor's terms on the
 * Foreign contractor tax page: POST /api/approvals/settings
 * `foreignContractorTerms`, and GET /api/view/foreign-contractors.
 *
 * - one approver action and the party's PartyFctChanged AuditRecord tied to
 *   it; nothing changed records nothing; a failed AuditRecord rolls back;
 * - the core's refusals, in the agent tool's words, nothing saved;
 * - the owner only: an approver OWNER_ONLY, a viewer VIEWER_NOT_ALLOWED,
 *   a cashier CASHIER_NOT_ALLOWED, the agent key FORBIDDEN;
 * - the same terms give the same return, VAT return and drafted tax,
 *   whoever set them;
 * - nothing posted, filed or signed moves;
 * - the view: who reads what, the months whose returns the terms decide.
 *
 * Synthetic companies only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { makeCashier } from 'server/cashiers';
import { makeCredential } from 'server/credentials';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { AgentToolError } from '../errors';
import { NO_REASON_GIVEN, setFctTermsByOwner } from '../fctTermsOwner';
import { setAnnualFiling } from '../annualFiling';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { withSaveRefused } from './dbFailures';
import { accountName, setupVnTestFyo } from './vnFixture';

// The year 2026, read and filed after it ended.
pinClock('2027-03-20T03:00:00Z');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-fct-terms-vn11-012345';
const AGENT_TOKEN = 'test-agent-token-fct-terms-vn11-0123456789';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'contract amended: see annex 2',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const ALPHA = 'Alpha Consulting (synthetic)';
const BETA = 'Beta Services (synthetic)';
const USDCO = 'Gamma Software (synthetic)';
const LOCAL = 'Local Supplier (synthetic)';
const TERMS = {
  foreignContractor: true,
  vatGroup: 'services',
  citLine: 'services',
  priceIncludesTax: true,
};
// The company's own credentials are read in its context.
const company = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `fct-terms-${++seq}`,
    agentId: 'terms-agent',
    reason: 'as the contract says: 5% each',
    ...input,
  });
async function post(names: string[]) {
  const r = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  await decideBatch(
    fyo,
    r.batch.id,
    { decision: 'approve', ...owner },
    APPROVER_TOKEN
  );
  const out = await write('submit_batch', { batchId: r.batch.id });
  if (out.posted !== names.length) throw new Error(JSON.stringify(out));
}
const je = async (date: string, lines: Record<string, string>[]) =>
  (await write('create_draft_journal_entry', { date, lines })).name as string;
/** 100m settled: 90m paid, 5m VAT and 5m CIT withheld. */
const withheld = (party: string, date: string) =>
  je(date, [
    { account: '331', party, debit: '100000000' },
    { account: '1121-02', credit: '90000000' },
    { account: '33311', credit: '5000000' },
    { account: '3334', credit: '5000000' },
  ]);
const paid = (party: string, date: string) =>
  je(date, [
    { account: '331', party, debit: '10000000' },
    { account: '1121-02', credit: '10000000' },
  ]);

const save = (
  terms: Record<string, unknown>,
  token = APPROVER_TOKEN,
  approverId = owner.approverId
) =>
  runInCompany(company, () =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: { foreignContractorTerms: terms, ...owner, approverId },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  ).then(
    (r) => r as { status: number; payload: Any },
    (error) => ({ status: 0, payload: { error } as Any })
  );
const refusalOf = (r: { payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e ? [e.code, e.details?.field ?? null, String(e.message)] : null;
};
const view = async (token = APPROVER_TOKEN) => {
  const out = await runInCompany(company, () =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'foreign-contractors',
        params: {},
        query: {},
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  );
  return out as { status: number; payload: Any };
};
const rows = async (schema: string, fields: string[], filters: Any = {}) =>
  (await fyo.db.getAllRaw(schema, { fields, filters })) as Any[];
const counts = async () => [
  (
    await rows('ApproverAction', ['name'], {
      action: 'set_party_foreign_contractor',
    })
  ).length,
  (await rows('AuditRecord', ['name'], { kind: 'PartyFctChanged' })).length,
];

test('setup: suppliers, and payments with and without tax withheld', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, currency] of [
    [ALPHA, null],
    [BETA, null],
    [USDCO, 'USD'],
    [LOCAL, null],
  ])
    await write('create_party', {
      name,
      role: 'Supplier',
      ...(currency ? { currency } : {}),
    });
  await post([
    await withheld(ALPHA, '2026-05-10'),
    await withheld(ALPHA, '2026-09-10'),
    await withheld(ALPHA, '2026-08-10'),
    await withheld(ALPHA, '2026-08-20'),
    await withheld(BETA, '2026-08-12'),
    await paid(USDCO, '2026-10-05'),
    await paid(LOCAL, '2026-10-06'),
    // Bills, one with the tax withheld on it: neither settles the payable,
    // so the return gives the contractor nothing for November.
    await je('2026-11-02', [
      { account: '64227', debit: '10000000' },
      { account: '331', party: ALPHA, credit: '10000000' },
    ]),
    await je('2026-11-03', [
      { account: '64227', debit: '10000000' },
      { account: '331', party: ALPHA, credit: '9500000' },
      { account: '33311', credit: '500000' },
    ]),
  ]);
  t.deepEqual(await counts(), [0, 0]);
});

test('the view before anyone is marked: the other suppliers, and why they are here', async (t) => {
  const v = (await view()).payload.foreignContractors;
  t.deepEqual(v.contractors, []);
  t.deepEqual(
    v.others.map((o: Any) => [o.party, o.currency, o.withheld, o.returnMonths]),
    [
      [ALPHA, 'VND', true, ['2026-08', '2026-09']],
      [BETA, 'VND', true, ['2026-08']],
      [USDCO, 'USD', false, ['2026-10']],
    ],
    'not a local one paid in VND; no month before the form, none for a bill'
  );
  t.deepEqual(
    [v.vatRates.length, v.citRates.length],
    [5, 13],
    'every VAT group and CIT line'
  );
  t.equal(v.vatRates.find((r: Any) => r.key === 'services').percent, 5);
  t.equal(
    v.citRates.find((r: Any) => r.key === 'securitiesReinsurance').percent,
    0.1
  );
  t.ok(v.borneTaxAccounts.includes(accountName('64227')));
  t.notOk(v.borneTaxAccounts.includes(accountName('331')));
});

test('the owner sets the terms: one action, its AuditRecord; the answer names it', async (t) => {
  const r = await save({ party: ALPHA, ...TERMS });
  t.equal(r.status, 200, JSON.stringify(refusalOf(r)));
  const out = r.payload.foreignContractorTermsRequest;
  t.deepEqual(out.after, {
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    securitiesKind: null,
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
    borneTaxAccount: null,
  });
  t.equal(out.before.foreignContractor, false);
  t.deepEqual(
    [r.payload.changed, r.payload.actionId, r.payload.actionIds],
    [true, out.actionId, [out.actionId]]
  );
  t.deepEqual(await counts(), [1, 1]);
  const [action] = await rows(
    'ApproverAction',
    ['approverId', 'reason', 'detail'],
    { name: out.actionId }
  );
  t.deepEqual(
    [action.approverId, action.reason, JSON.parse(action.detail)],
    [
      owner.approverId,
      owner.reason,
      { party: ALPHA, before: out.before, after: out.after },
    ]
  );
  const [audit] = await rows(
    'AuditRecord',
    ['referenceType', 'referenceName', 'targetName', 'after'],
    { name: out.auditRecord }
  );
  t.deepEqual(
    [
      audit.referenceType,
      audit.referenceName,
      audit.targetName,
      JSON.parse(audit.after),
    ],
    ['ApproverAction', out.actionId, ALPHA, out.after]
  );
});

test('only the keys given change; null clears one; nothing changed records nothing', async (t) => {
  const party = () =>
    rows('Party', ['modified', 'modifiedBy'], { name: ALPHA });
  const was = await party();
  const same = await save({ party: ALPHA, vatGroup: 'services' });
  t.deepEqual(await party(), was, 'the party isn’t saved again');
  t.deepEqual(
    [
      same.payload.foreignContractorTermsRequest.changed,
      same.payload.foreignContractorTermsRequest.actionId,
      same.payload.changed,
    ],
    [false, null, false]
  );
  t.deepEqual(await counts(), [1, 1]);
  const cleared = await save({ party: ALPHA, citLine: null });
  const after = cleared.payload.foreignContractorTermsRequest.after;
  t.deepEqual([after.citLine, after.vatGroup], [null, 'services']);
  let c = (await view()).payload.foreignContractors.contractors[0];
  t.deepEqual(
    [c.party, c.notDecided, c.vatPercent, c.citPercent],
    [ALPHA, ['citLine'], 5, null]
  );
  t.deepEqual(
    [c.lastChange.by, c.lastChange.byOwner, c.lastChange.reason],
    [owner.approverId, true, owner.reason]
  );
  t.match(c.lastChange.on, /^\d{4}-\d{2}-\d{2}$/);
  // The agent's tool reads what the owner saved, and the page its change.
  const agent = await write('set_party_foreign_contractor', {
    party: ALPHA,
    citLine: 'services',
  });
  t.deepEqual(
    [agent.before.citLine, agent.before.vatGroup, agent.after.citLine],
    [null, 'services', 'services']
  );
  c = (await view()).payload.foreignContractors.contractors[0];
  t.deepEqual(
    [c.lastChange.by, c.lastChange.byOwner, c.lastChange.reason],
    ['terms-agent', false, 'as the contract says: 5% each']
  );
  const excl = await save({ party: ALPHA, priceIncludesTax: false });
  t.equal(excl.status, 200);
  c = (await view()).payload.foreignContractors.contractors[0];
  t.deepEqual(
    c.notDecided,
    ['borneTaxAccount'],
    'a price without the taxes needs the account'
  );
  await save({ party: ALPHA, priceIncludesTax: true });
});

test('refusals: the party, the relief, the account, an unknown key, nothing given', async (t) => {
  const before = await counts();
  for (const [terms, code, field, words] of [
    [{ party: 'Nobody', ...TERMS }, 'NOT_FOUND', 'party', /no supplier named/],
    [
      { party: ALPHA, treatyCitReliefPercent: 101 },
      'VALIDATION_ERROR',
      'treatyCitReliefPercent',
      /^Treaty relief on CIT must be a whole percent.*Nothing was saved\.$/,
    ],
    [
      { party: ALPHA, borneTaxAccount: accountName('331') },
      'VALIDATION_ERROR',
      'borneTaxAccount',
      /^The tax this company bears can't be recorded on/,
    ],
    [{ party: ALPHA }, 'VALIDATION_ERROR', 'foreignContractor', /at least one/],
  ] as [Any, string, string, RegExp][]) {
    const r = refusalOf(await save(terms));
    t.equal(r?.[0], code, String(r?.[2]));
    t.equal(r?.[1], `foreignContractorTerms.${field}`);
    t.match(r?.[2] ?? '', words);
  }
  t.equal(
    refusalOf(await save({ party: ALPHA, vatGroup: 'luxury' }))?.[0],
    'VALIDATION_ERROR'
  );
  t.deepEqual(await counts(), before, 'nothing recorded');
  t.equal(
    (await view()).payload.foreignContractors.contractors[0].terms
      .treatyCitReliefPercent,
    0
  );
});

test('a failed AuditRecord rolls the party and the action back', async (t) => {
  const before = await counts();
  const err = await withSaveRefused(
    fyo,
    'AuditRecord',
    'disk full (synthetic)',
    () =>
      setFctTermsByOwner(fyo, { party: BETA, ...TERMS }, owner).then(
        () => null,
        (e: unknown) => e
      )
  );
  t.ok(err, 'the save failed');
  t.deepEqual(await counts(), before);
  t.equal(
    Number((await fyo.getValue('Party', BETA, 'foreignContractor')) ?? 0),
    0
  );
});

test('the owner only; a viewer reads the contractors and not the other suppliers', async (t) => {
  const before = await counts();
  const people: Record<string, string> = {};
  for (const [kind, fullName] of [
    ['approver', 'Bookkeeper (synthetic)'],
    ['viewer', 'Spouse (synthetic)'],
  ] as const)
    people[kind] = (
      await runInCompany(company, () =>
        makeCredential(fyo, { kind, fullName }, owner as never)
      )
    ).token;
  people.cashier = (
    await runInCompany(company, () =>
      makeCashier(fyo, 'Till (synthetic)', owner as never)
    )
  ).token;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  for (const [token, code, name] of [
    [people.approver, 'OWNER_ONLY', 'Bookkeeper (synthetic)'],
    [people.viewer, 'VIEWER_NOT_ALLOWED', 'Spouse (synthetic)'],
    [people.cashier, 'CASHIER_NOT_ALLOWED', 'Till (synthetic)'],
    [AGENT_TOKEN, 'FORBIDDEN', 'terms-agent'],
  ])
    t.equal(
      refusalOf(await save({ party: BETA, ...TERMS }, token, name))?.[0],
      code,
      code
    );
  t.deepEqual(await counts(), before, 'nothing recorded');
  const a = (await view(people.approver)).payload.foreignContractors;
  t.deepEqual(
    [a.contractors.length, a.others.length],
    [1, 2],
    'an approver reads both lists'
  );
  const v = (await view(people.viewer)).payload.foreignContractors;
  t.deepEqual(
    [v.contractors.map((c: Any) => [c.party, c.terms.vatGroup]), v.others],
    [[[ALPHA, 'services']], null]
  );
  t.deepEqual(
    [v.contractors[0].lastChange, v.borneTaxAccounts, v.paidMonths],
    [null, [], null],
    'nor who changed them and why'
  );
  t.notOk(JSON.stringify(v).includes(BETA), 'no other supplier is named');
  const till = await view(people.cashier).catch((e: unknown) => e as Any);
  t.notEqual(till.status, 200, 'a cashier reads no view');
  const key = await view(AGENT_TOKEN).catch((e: unknown) => e as Any);
  t.notEqual(key.status, 200, 'the agent key reads no view');
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
});

test('the same terms by the owner and by the agent: the same return, VAT return and draft', async (t) => {
  const figures = async (party: string) => {
    const f = await read('get_fct_return', { period: '2026-08' });
    const v = await read('get_vat_return', {
      period: '2026-08',
      fctContractors: [{ party }],
    });
    return {
      columns: f.contractors.find((c: Any) => c.party === party).columns,
      vat: v.indicators.find((i: Any) => i.id === '24').ofWhichFct,
    };
  };
  await save({ party: BETA, ...TERMS, treatyCitReliefPercent: 40 });
  const byOwner = await figures(BETA);
  await save({
    party: BETA,
    foreignContractor: false,
    vatGroup: null,
    citLine: null,
    priceIncludesTax: null,
    treatyCitReliefPercent: null,
  });
  await write('set_party_foreign_contractor', {
    party: BETA,
    ...TERMS,
    treatyCitReliefPercent: 40,
  });
  t.deepEqual(await figures(BETA), byOwner);
  t.equal(byOwner.columns['9'], '5000000.00', '5% VAT of 100m');
});

test('a reason the owner didn’t type is not shown as theirs', async (t) => {
  await setFctTermsByOwner(
    fyo,
    { party: ALPHA, treatyCitReliefPercent: 10 },
    { ...owner, reason: NO_REASON_GIVEN }
  );
  const of = async () =>
    (await view()).payload.foreignContractors.contractors.find(
      (c: Any) => c.party === ALPHA
    ).lastChange;
  const change = await of();
  t.deepEqual(
    [change.by, change.byOwner, change.reason],
    [owner.approverId, true, null],
    'who and when, and no reason'
  );
  t.ok(change.on);
  t.equal(NO_REASON_GIVEN, 'No reason given.', 'the words the page sends');
  await save({ party: ALPHA, treatyCitReliefPercent: 0 });
  t.equal((await of()).reason, owner.reason);
});

test('nothing posted, filed or signed moves, and a pending approval stands', async (t) => {
  const filed = await setAnnualFiling(fyo, {
    year: '2026',
    filing: 'citFinalization',
    filedOn: '2027-03-15',
    ...owner,
  }).catch((e: unknown) => e as Any);
  t.equal(filed.changed, true, String(filed.message ?? 'a filing on record'));
  const draft = await paid(ALPHA, '2026-12-05');
  const ask = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: draft,
  });
  const id = ask.approval?.id ?? ask.id;
  const state = async () =>
    JSON.stringify([
      await rows('AccountingLedgerEntry', [
        'name',
        'account',
        'party',
        'debit',
        'credit',
      ]),
      (await read('get_approval', { id })).approval,
      await rows('AnnualFiling', ['name', 'year', 'filing', 'filedOn']),
      await rows('JournalEntry', [
        'name',
        'submitted',
        'cancelled',
        'modified',
      ]),
    ]);
  const before = await state();
  t.equal(
    (await save({ party: ALPHA, vatGroup: 'goods' })).payload.changed,
    true
  );
  t.equal(await state(), before);
});

test('everyone the VAT return page names is on the page (Product/UX S3-2)', async (t) => {
  const BILL = 'Delta Bill Only (synthetic)';
  const SAVED = 'Epsilon Saved (synthetic)';
  const BUYER = 'Zeta Both Ways (synthetic)';
  for (const [name, role] of [
    [BILL, 'Supplier'],
    [SAVED, 'Supplier'],
    [BUYER, 'Both'],
  ])
    await write('create_party', { name, role });
  await post([
    // Withheld on the bill, nothing paid yet.
    await je('2026-08-21', [
      { account: '64227', debit: '10000000' },
      { account: '331', party: BILL, credit: '9500000' },
      { account: '33311', credit: '500000' },
    ]),
    await withheld(BUYER, '2026-08-22'),
  ]);
  // Its role changed since: the posted entries stay, and so does its name.
  await fyo.db.update('Party', { name: BUYER, role: 'Customer' });
  const r = await runInCompany(company, () =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: {
          fctChoices: { year: '2026', fctContractors: [SAVED] },
          ...owner,
        },
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    )
  );
  t.equal(r.status, 200);
  const named = (
    await read('get_vat_return', { period: '2026-08' })
  ).fctCandidates.map((c: Any) => c.party) as string[];
  for (const party of [BILL, SAVED, BUYER])
    t.ok(named.includes(party), `the VAT return names ${party}`);
  const v = (await view()).payload.foreignContractors;
  const here = [...v.contractors, ...v.others].map((c: Any) => c.party);
  t.deepEqual(
    named.filter((p) => !here.includes(p)),
    [],
    'and so does this page'
  );
  const at = (party: string) => v.others.find((o: Any) => o.party === party);
  t.deepEqual(
    [at(BILL).withheld, at(BILL).returnMonths],
    [true, []],
    'a bill alone: withheld, and no return has a figure for it'
  );
  t.deepEqual([at(SAVED).withheld, at(SAVED).onVatReturn], [false, true]);
  t.deepEqual(at(BUYER).returnMonths, ['2026-08']);
  const order = v.others.map((o: Any) =>
    o.withheld ? 0 : o.onVatReturn ? 1 : 2
  );
  t.deepEqual(order, [...order].sort(), 'VAT withheld first (S3-4)');
  t.equal(order[order.length - 1], 2, 'a foreign currency alone last');
  t.deepEqual(
    v.paidMonths.filter((p: Any) => p.party === LOCAL),
    [{ party: LOCAL, returnMonths: ['2026-10'] }],
    'anyone else paid: the months, for a name typed'
  );
  // A party the VAT return names can be marked here, whatever its role.
  const marked = await save({ party: BUYER, ...TERMS });
  t.equal(marked.status, 200, JSON.stringify(refusalOf(marked)));
  // Unmarked with its terms kept: still here.
  await save({ party: LOCAL, ...TERMS });
  await save({ party: LOCAL, foreignContractor: false });
  const again = (await view()).payload.foreignContractors;
  t.equal(
    again.others.find((o: Any) => o.party === LOCAL)?.terms.vatGroup,
    'services',
    'Yes to No keeps the terms and the place on the page'
  );
  t.equal(again.booksCurrency, 'VND');
});

test('outside Vietnam: refused, nothing read or saved', async (t) => {
  const other = getTestFyo();
  const { default: setupInstance } = await import('setup/setupInstance');
  const { getTestSetupWizardOptions } = await import('tests/helpers');
  await setupInstance(':memory:', getTestSetupWizardOptions(), other);
  const e = await setFctTermsByOwner(
    other,
    { party: 'x', ...TERMS },
    owner
  ).then(
    () => null,
    (err: unknown) => err as AgentToolError
  );
  t.equal(e?.code, 'BUSINESS_RULE_VIOLATION');
  await other.close();
});

test('cleanup: the token', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
