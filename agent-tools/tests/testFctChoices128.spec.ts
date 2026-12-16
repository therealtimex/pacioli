/**
 * Pacioli #128 (task fc1): Vietnam's foreign contractor choices, saved by
 * the owner (POST /api/approvals/settings `fctChoices`) and read by
 * get_vat_return (`fctContractors`) and get_cit_quarters / get_cit_return
 * (`fctPayments`) when the caller passes none.
 *
 * - nothing saved: as before, `choices` says none; the pickers' candidates;
 * - the owner saves: one approver action, its rows carry it; read back;
 * - the same figures from the call and from what's saved; an argument
 *   (an empty list too) beats a saved one;
 * - contractors carry forward to later years; a later year's save never
 *   moves an earlier year; a cleared later year doesn't fall back;
 *   payments are for their year only;
 * - nothing changed records nothing; each refusal saves nothing;
 * - a saved party or payment since gone: left out and named, not refused;
 * - the owner only (a named approver, a viewer and the agent key refused);
 * - nothing signed: approvals stay current, the ledger doesn't move;
 * - the table is made when a company opens from a file made before it.
 *
 * Synthetic company, parties and amounts (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import regionalSchemas from 'schemas/regional';
import { NewCompanyOptions, openCompanyFyo } from 'server/core';
import { makeCredential } from 'server/credentials';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  FCT_RETURN_CHOICE,
  savedFctChoices,
} from 'models/regionalModels/vn/fctReturnChoices';
import { approvalHash, decideApproval } from '../approvals';
import { runInCompany } from '../companyContext';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-fct-choices-128-0123';
const AGENT_TOKEN = 'test-agent-token-fct-choices-128-01234567';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const who = { agentId: 'fct-choices-agent', reason: 'FCT choices test' };
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the VAT return page (synthetic)',
};
const MARKED = 'Mẫu nhà thầu A (fc1)';
const OTHER = 'Mẫu nhà cung cấp B (fc1)';
const BANK = '1121-02';
let seq = 0;
const k = (label: string) => `fct-ch-${label}-${++seq}`;
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function post(documents: Any[]) {
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
async function journal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines,
  });
  return {
    schemaName: 'JournalEntry',
    name: (je.name ?? je.draft?.name) as string,
  };
}
const pair = (date: string, dr: string, cr: string, amount: string) =>
  journal(date, [
    { account: dr, debit: amount },
    { account: cr, credit: amount },
  ]);
/** Paying a contractor 1,000,000 with 5% VAT and 5% CIT withheld. */
const withholding = (date: string, party: string) =>
  journal(date, [
    { account: '331', party, debit: '1000000' },
    { account: BANK, credit: '900000' },
    { account: '33311', credit: '50000' },
    { account: '3334', credit: '50000' },
  ]);

const call = (
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN
) =>
  handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (fctChoices: Record<string, unknown>, token?: string) =>
  call('POST', { fctChoices, ...owner }, token);
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const rows = async () =>
  (await fyo.db.getAllRaw(FCT_RETURN_CHOICE, {
    fields: ['name', 'choice', 'year', 'value', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
/** The answer without its `choices` block (the figures only). */
const figures = (r: Any) => {
  const { choices, ...rest } = r;
  void choices;
  return rest;
};
const ind = (r: Any, id: string) =>
  r.indicators.find((i: Any) => i.id === id)?.value;
const vat = (period: string, extra: Record<string, unknown> = {}) =>
  run('get_vat_return', { period, ...extra });
const quarters = (year: number, extra: Record<string, unknown> = {}) =>
  run('get_cit_quarters', { year, ...extra });

let fctPay = '';
let ownPay = '';
let ownSetAside = '';
const withheld: string[] = [];
test('setup: a marked contractor and an unmarked supplier, each withheld; CIT paid', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  for (const name of [MARKED, OTHER])
    await fyo.doc.getNewDoc('Party', { name, role: 'Supplier' }).sync();
  await run('set_party_foreign_contractor', {
    idempotencyKey: k('mark'),
    ...who,
    party: MARKED,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  });
  const a = await withholding('2026-08-10', MARKED);
  const b = await withholding('2026-08-15', OTHER);
  const pay = await pair('2026-09-20', '3334', BANK, '50000');
  const own = await pair('2026-07-20', '3334', BANK, '30000000');
  const setAside = await pair('2026-06-30', '821', '3334', '30000000');
  withheld.push(a.name, b.name);
  ownSetAside = setAside.name;
  fctPay = pay.name;
  ownPay = own.name;
  t.equal(await post([a, b, setAside, own, pay]), 5, 'posted');
});

let vatNone: Any = null;
let citNone: Any = null;
test('nothing saved: none, as before; the candidates for the pickers', async (t) => {
  vatNone = await vat('2026-08');
  t.deepEqual(vatNone.choices.fctContractors, { value: null, from: 'none' });
  t.equal(vatNone.fctInput, null, 'no contractor VAT');
  t.equal(ind(vatNone, '24'), '0.00');
  t.deepEqual(
    vatNone.fctCandidates.map((c: Any) => [
      c.party,
      c.marked,
      c.withheldInPeriod,
      c.inUse,
      c.notDecided,
    ]),
    [
      [OTHER, false, true, false, ['VAT rate', 'CIT rate', 'contract price']],
      [MARKED, true, true, false, []],
    ].sort((x, y) => String(x[0]).localeCompare(String(y[0]))),
    'the marked one with its terms, the other with VAT withheld'
  );
  t.deepEqual(
    vatNone.fctCandidates.find((c: Any) => c.party === MARKED).terms,
    {
      vatGroup: 'services',
      vatPercent: 5,
      citLine: 'services',
      citPercent: 5,
      priceIncludesTax: true,
      treatyCitReliefPercent: 0,
    }
  );
  citNone = await quarters(2026);
  t.deepEqual(citNone.choices.fctPayments, { value: null, from: 'none' });
  t.ok(
    citNone.issues.some((i: Any) => i.code === 'CIT_FCT_PAYMENTS_UNSTATED'),
    'unstated'
  );
  t.deepEqual(
    citNone.ledger.fct.candidates.map((d: Any) => [d.name, d.named]),
    [
      [ownPay, false],
      [fctPay, false],
    ],
    'both payments from 3334 could be one'
  );
  const ret = await run('get_cit_return', { year: 2026 });
  t.deepEqual(ret.choices.fctPayments, { value: null, from: 'none' });
  t.ok(
    ret.issues.some(
      (i: Any) =>
        i.code === 'CIT_FCT_PAYMENTS_UNSTATED' && i.from === 'get_cit_quarters'
    ),
    'the CIT return names the unstated payments too'
  );
});

let actionId = '';
test('the owner saves: one action, its rows carry it; read back', async (t) => {
  const before = (await rows()).length;
  const out = await save({
    year: '2026',
    fctContractors: [MARKED, OTHER],
    fctPayments: [fctPay],
  });
  t.equal(out.status, 200, JSON.stringify(out.payload).slice(0, 300));
  const r = out.payload.fctChoicesRequest;
  t.equal(r.changed, true);
  actionId = r.actionId;
  t.ok(/^APA-\d+$/.test(actionId), actionId);
  t.deepEqual(
    [out.payload.changed, out.payload.actionId, out.payload.actionIds],
    [true, actionId, [actionId]],
    'usu1: the top level says changed and names the action'
  );
  t.equal(
    r.words,
    `Saved: the foreign contractors from 2026 are ${MARKED}, ${OTHER} (they were not saved); the payments of foreign contractors' CIT in 2026 are ${fctPay} (they were not saved). Recorded as ${actionId}.`
  );
  const now = await rows();
  t.equal(now.length, before + 2, 'one row per list');
  t.deepEqual(
    now
      .slice(-2)
      .map((x) => [x.choice, x.year, JSON.parse(x.value), x.actionId]),
    [
      ['fctContractors', '2026', [MARKED, OTHER], actionId],
      ['fctPayments', '2026', [fctPay], actionId],
    ]
  );
  const actions = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action', 'detail'],
    filters: { name: actionId },
  })) as Any[];
  t.equal(actions[0]?.action, 'set_fct_choices');
  t.deepEqual(JSON.parse(actions[0].detail).changed.fctPayments, {
    before: null,
    after: [fctPay],
  });
  const saved = await savedFctChoices(fyo, 2026);
  t.deepEqual(
    [saved.fctContractors?.value, saved.fctPayments?.value],
    [[MARKED, OTHER], [fctPay]]
  );
});

test('the same figures from the call and from what is saved; an argument wins', async (t) => {
  const fromSaved = await vat('2026-08');
  const fromCall = await vat('2026-08', {
    fctContractors: [{ party: MARKED }, { party: OTHER }],
  });
  t.deepEqual(figures(fromSaved), figures(fromCall), 'VAT: same figures');
  t.deepEqual(
    [
      fromSaved.choices.fctContractors.from,
      fromSaved.choices.fctContractors.savedFor,
      fromSaved.choices.fctContractors.actionId,
      fromCall.choices.fctContractors.from,
    ],
    ['saved', '2026', actionId, 'argument']
  );
  t.equal(ind(fromSaved, '24'), '50000.00', "the marked contractor's VAT");
  t.equal(ind(fromSaved, '23'), '1000000.00');
  t.ok(
    fromSaved.issues.some(
      (i: Any) => i.code === 'FCT_UNDECIDED' && i.parties.includes(OTHER)
    ),
    'the unmarked supplier has no terms: undecided'
  );
  t.deepEqual(
    fromSaved.fctCandidates.map((c: Any) => c.inUse),
    [true, true]
  );
  const none = await vat('2026-08', { fctContractors: [] });
  t.deepEqual(
    [none.choices.fctContractors, none.fctInput],
    [{ value: [], from: 'argument' }, null],
    'an empty list passed: none, over the saved one'
  );
  t.deepEqual(figures(none), figures(vatNone), 'as nothing saved');

  const qSaved = await quarters(2026);
  const qCall = await quarters(2026, { fctPayments: [fctPay] });
  t.deepEqual(figures(qSaved), figures(qCall), 'quarters: same figures');
  t.deepEqual(
    [qSaved.choices.fctPayments.from, qSaved.choices.fctPayments.value],
    ['saved', [fctPay]]
  );
  t.notOk(
    qSaved.issues.some((i: Any) => i.code === 'CIT_FCT_PAYMENTS_UNSTATED'),
    'stated by the owner'
  );
  t.deepEqual(
    qSaved.ledger.fct.payments.map((p: Any) => p.name),
    [fctPay],
    'left out as a contractor payment'
  );
  const qNone = await quarters(2026, { fctPayments: [] });
  t.deepEqual(qNone.choices.fctPayments, { value: [], from: 'argument' });
  t.deepEqual(qNone.ledger.fct.payments, [], 'an empty list: none');

  const rSaved = await run('get_cit_return', { year: 2026 });
  const rCall = await run('get_cit_return', {
    year: 2026,
    fctPayments: [fctPay],
  });
  t.deepEqual(figures(rSaved), figures(rCall), 'CIT return: same figures');
  t.equal(rSaved.choices.fctPayments.from, 'saved');
});

let vat2026Saved: Any = null;
test('contractors carry forward; a later save never moves an earlier year; payments are per year', async (t) => {
  vat2026Saved = await vat('2026-08');
  const jan = await vat('2027-01');
  t.deepEqual(
    [jan.choices.fctContractors.from, jan.choices.fctContractors.savedFor],
    ['saved', '2026'],
    '2027 reads the nearest earlier year saved'
  );
  t.deepEqual(
    (await quarters(2027)).choices.fctPayments,
    { value: null, from: 'none' },
    'payments are not carried'
  );
  const out = await save({ year: '2027', fctContractors: [MARKED] });
  t.equal(out.payload.fctChoicesRequest.changed, true);
  const jan2 = await vat('2027-01');
  t.deepEqual(
    [jan2.choices.fctContractors.value, jan2.choices.fctContractors.savedFor],
    [[MARKED], '2027']
  );
  t.deepEqual(
    await vat('2026-08'),
    vat2026Saved,
    "2027's save leaves 2026's answer as it was"
  );
  const cleared = await save({ year: '2027', fctContractors: null });
  t.equal(cleared.payload.fctChoicesRequest.changed, true);
  const off = await vat('2027-01');
  t.deepEqual(
    [
      off.choices.fctContractors.value,
      off.choices.fctContractors.from,
      off.choices.fctContractors.savedFor,
      off.fctInput,
    ],
    [[], 'saved', '2027', null],
    "a cleared 2027 is the owner's none, not 2026's list"
  );
  t.equal(
    (await vat('2026-08')).choices.fctContractors.savedFor,
    '2026',
    '2026 still its own'
  );
});

test('nothing changed records nothing; a later save wins, the history stays', async (t) => {
  const before = (await rows()).length;
  const same = await save({
    year: '2026',
    fctPayments: [` ${fctPay} `, fctPay],
  });
  t.deepEqual(
    [
      same.payload.fctChoicesRequest.changed,
      same.payload.fctChoicesRequest.actionId,
      same.payload.fctChoicesRequest.words,
    ],
    [false, null, 'Nothing changed: these are already the saved choices.']
  );
  t.equal((await rows()).length, before, 'no row');
  const swap = await save({ year: '2026', fctPayments: [ownPay] });
  t.equal(swap.payload.fctChoicesRequest.changed, true);
  t.deepEqual((await savedFctChoices(fyo, 2026)).fctPayments?.value, [ownPay]);
  const back = await save({ year: '2026', fctPayments: [fctPay] });
  t.equal(back.payload.fctChoicesRequest.changed, true);
  t.equal((await rows()).length, before + 2, 'history kept');
});

test('a saved "none" is the owner\'s statement: the payments are stated', async (t) => {
  const out = await save({ year: '2027', fctPayments: [] });
  t.equal(
    out.payload.fctChoicesRequest.words,
    `Saved: the payments of foreign contractors' CIT in 2027 are none (they were not saved). Recorded as ${out.payload.fctChoicesRequest.actionId}.`
  );
  const q = await quarters(2027);
  t.deepEqual(
    [
      q.choices.fctPayments.value,
      q.choices.fctPayments.from,
      q.ledger.fct.stated,
    ],
    [[], 'saved', true]
  );
  const again = await save({ year: '2027', fctPayments: null });
  t.equal(again.payload.fctChoicesRequest.changed, false, 'null is none too');
});

test('refusals: each saves nothing', async (t) => {
  const before = (await rows()).length;
  const cases: [Record<string, unknown>, string, string][] = [
    [
      { year: '2026', fctContractors: ['Không có (fc1)'] },
      'fctChoices.fctContractors[0]',
      'NOT_FOUND',
    ],
    [
      { year: '2026', fctPayments: [withheld[0]] },
      'fctChoices.fctPayments[0]',
      'VALIDATION_ERROR',
    ],
    [
      { year: '2026', fctPayments: ['JV-none-fc1'] },
      'fctChoices.fctPayments[0]',
      'VALIDATION_ERROR',
    ],
    [{ year: '2025', fctPayments: [] }, 'fctChoices.year', 'VALIDATION_ERROR'],
    [{ year: '26', fctContractors: [] }, 'fctChoices.year', 'VALIDATION_ERROR'],
    [{ year: '2026' }, 'fctChoices', 'VALIDATION_ERROR'],
  ];
  for (const [body, field, code] of cases) {
    const e = errOf(await save(body));
    t.deepEqual(
      [e?.code, e?.details?.field],
      [code, field],
      JSON.stringify(body)
    );
    t.ok(String(e?.message).endsWith('Nothing was saved.'), String(e?.message));
  }
  // A payment of 2026 isn't one for 2028 (outside its read).
  const late = errOf(await save({ year: '2028', fctPayments: [fctPay] }));
  t.equal(late?.details?.field, 'fctChoices.fctPayments[0]');
  t.equal((await rows()).length, before, 'nothing saved');
});

test('a saved party or payment since gone: left out and named, not refused', async (t) => {
  const ghost = async (choice: string, value: string[]) =>
    fyo.doc
      .getNewDoc(FCT_RETURN_CHOICE, {
        choice,
        year: '2026',
        value: JSON.stringify(value),
        approverId: 'Owner (synthetic)',
        reason: 'since gone (synthetic)',
      })
      .sync();
  await ghost('fctContractors', [MARKED, 'Đã xoá (fc1)']);
  // One deleted, one still there but no longer a payment (the company's
  // own set-aside, as if edited after the save).
  await ghost('fctPayments', [fctPay, 'JV-gone-fc1', ownSetAside]);
  const v = await vat('2026-08');
  t.deepEqual(v.choices.fctContractors.gone, ['Đã xoá (fc1)']);
  t.ok(
    v.issues.some(
      (i: Any) =>
        i.code === 'FCT_SAVED_CONTRACTOR_GONE' &&
        i.parties[0] === 'Đã xoá (fc1)'
    )
  );
  t.equal(ind(v, '24'), '50000.00', 'the rest still read');
  const q = await quarters(2026);
  t.deepEqual(q.choices.fctPayments.gone, ['JV-gone-fc1', ownSetAside]);
  t.deepEqual(
    q.ledger.fct.payments.map((p: Any) => p.name),
    [fctPay],
    'the payment still there is used; the set-aside is not taken as one'
  );
  t.ok(
    q.ledger.entries.some(
      (e: Any) => e.name === ownSetAside && e.kind === 'setAside'
    ),
    'the set-aside stays the company’s own'
  );
  const r = await run('get_cit_return', { year: 2026 });
  t.ok(
    r.issues.some((i: Any) => i.code === 'FCT_SAVED_PAYMENT_GONE'),
    'the CIT return says so too'
  );
  // Task w1215b (fc1 FU 8): the issue names the CIT account, for the page.
  t.deepEqual(
    [q, r].map(
      (a: Any) =>
        a.issues.find((i: Any) => i.code === 'FCT_SAVED_PAYMENT_GONE')?.account
    ),
    ['3334', '3334'],
    'the issue names the CIT account, on both reads'
  );
  // Passed in the call, an unknown payment is still refused.
  let refused: Any = null;
  try {
    await quarters(2026, { fctPayments: ['JV-gone-fc1'] });
  } catch (e) {
    refused = e;
  }
  t.equal(refused?.details?.field, 'fctPayments[0]');
  // Put the lists back.
  await save({
    year: '2026',
    fctContractors: [MARKED, OTHER],
    fctPayments: [fctPay],
  });
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  for (const [kind, fullName] of [
    ['approver', 'Kế toán trưởng (mẫu fc1)'],
    ['viewer', 'Thành viên (mẫu fc1)'],
  ] as const) {
    const made = await makeCredential(fyo, { kind, fullName }, {
      approverId: owner.approverId,
      approverKind: 'human',
      reason: owner.reason,
    } as never);
    people[kind] = made.token;
  }
  const before = (await rows()).length;
  const got: unknown[] = [];
  const company = {
    id: 'main',
    fyo: () => fyo,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
    const r = await runInCompany(company, () =>
      save({ year: '2026', fctContractors: [] }, token)
    );
    got.push(errOf(r)?.code ?? r.status);
  }
  t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
  t.equal((await rows()).length, before, 'nothing saved');
});

test('nothing signed: approvals stay current, drafts hash the same, the ledger doesn’t move', async (t) => {
  const pending = await pair('2026-11-01', '64227', BANK, '1000000');
  const approved = await pair('2026-11-02', '64227', BANK, '2000000');
  const reqP = await run('request_approval', {
    idempotencyKey: k('rp'),
    ...who,
    ...pending,
  });
  const reqA = await run('request_approval', {
    idempotencyKey: k('ra'),
    ...who,
    ...approved,
  });
  await decideApproval(
    fyo,
    reqA.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const hash = async (n: string) =>
    approvalHash(await fyo.doc.getDoc('JournalEntry', n), 'submit');
  const before = {
    p: await hash(pending.name),
    a: await hash(approved.name),
    ledger: await fyo.db.count('AccountingLedgerEntry'),
  };
  const out = await save({ year: '2026', fctContractors: [MARKED] });
  t.equal(out.payload.fctChoicesRequest.changed, true, 'saved');
  const shownP = await run('get_approval', { id: reqP.approval.id });
  const shownA = await run('get_approval', { id: reqA.approval.id });
  t.deepEqual(
    [
      [shownP.current, shownP.effectiveStatus],
      [shownA.current, shownA.effectiveStatus],
      await hash(pending.name),
      await hash(approved.name),
      await fyo.db.count('AccountingLedgerEntry'),
    ],
    [[true, 'pending'], [true, 'approved'], before.p, before.a, before.ledger],
    'both approvals current, the drafts hash as before, no ledger row'
  );
  t.ok(
    await run('submit_document', {
      idempotencyKey: k('sd'),
      ...who,
      ...approved,
    }),
    'the approved draft still posts'
  );
});

test('a Vietnamese file made before the table: opening makes it, nothing else moves', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-fc1-'));
  const file = path.join(dir, 'before-fc1.db');
  const company = {
    companyName: 'Công ty Mẫu fc1 (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions;
  const vn = (regionalSchemas as unknown as Record<string, { name: string }[]>)
    .vn;
  const kept = [...vn];
  vn.splice(0, vn.length, ...kept.filter((x) => x.name !== FCT_RETURN_CHOICE));
  let accounts = 0;
  try {
    const made = await openCompanyFyo(file, company);
    t.notOk(made.schemaMap[FCT_RETURN_CHOICE], 'made without the schema');
    t.deepEqual(
      await savedFctChoices(made, 2026),
      { fctContractors: null, fctPayments: null },
      'read without the table: nothing saved'
    );
    accounts = await made.db.count('Account');
    await made.close();
  } finally {
    vn.splice(0, vn.length, ...kept);
  }
  const again = await openCompanyFyo(file);
  try {
    t.ok(again.schemaMap[FCT_RETURN_CHOICE], 'reopened: the schema is there');
    t.deepEqual(
      [
        await again.db.count(FCT_RETURN_CHOICE),
        await again.db.count('Account'),
      ],
      [0, accounts],
      'the table made, empty; the chart unchanged'
    );
  } finally {
    await again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('cleanup: the tokens', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

closeTestFyo(fyo, __filename);
