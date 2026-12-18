/**
 * Task vn11 (#111): the owner marks a related party on the Related parties
 * page (POST /api/approvals/settings `relatedParty`, GET
 * /api/view/related-parties), and the interest cap then shows on the CIT
 * return of each year the party was related in.
 *
 * - one approver action and one RelatedPartyChanged AuditRecord; nothing
 *   changed records nothing; a failed AuditRecord rolls back;
 * - the core's refusals, nothing saved; clearing takes the dates too;
 * - the owner only; a viewer gets neither the page nor any party's name on
 *   the CIT return;
 * - the cap by the fiscal year, both ends pinned; every figure on the form
 *   is the same before and after; nothing posted moves.
 *
 * Synthetic companies only (rule 9).
 */
import test from 'tape';
import { makeCashier } from 'server/cashiers';
import { makeCredential } from 'server/credentials';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { handleApprovalsRequest } from '../approverHttp';
import { decideBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { NO_REASON_GIVEN } from '../fctTermsOwner';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setRelatedPartyByOwner } from '../relatedPartyOwner';
import { handleViewRequest } from '../viewHttp';
import { withSaveRefused } from './dbFailures';
import { setupVnTestFyo } from './vnFixture';

// The books are dated 2026 to 2028: three years' returns to open, and
// nothing posted yet in this one, 2029.
pinClock('2029-03-20T03:00:00Z');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-related-vn11-01234567';
const AGENT_TOKEN = 'test-agent-token-related-vn11-0123456789a';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'holds 40% since the 2027 round: see the register',
};
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2027 });
const company = {
  id: 'main',
  fyo: () => fyo,
  approverToken: () => APPROVER_TOKEN,
  agentToken: () => AGENT_TOKEN,
};
const PARENT = 'Delta Holdings (synthetic)';
const OTHER = 'Echo Trading (synthetic)';
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `related-${++seq}`,
      agentId: 'related-agent',
      reason: 'synthetic',
      ...input,
    })
  ).result as Any;

const save = (
  relatedParty: Record<string, unknown>,
  token = APPROVER_TOKEN,
  approverId = owner.approverId
) =>
  runInCompany(company, () =>
    handleApprovalsRequest(
      {
        method: 'POST',
        action: 'settings',
        query: {},
        body: { relatedParty, ...owner, approverId },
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
const view = (
  route: string,
  query: Record<string, string> = {},
  token = APPROVER_TOKEN
) =>
  runInCompany(company, () =>
    handleViewRequest(
      {
        method: 'GET',
        route: route as never,
        params: {},
        query,
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )
  ).then(
    (r) => r as { status: number; payload: Any },
    (error) => ({ status: 0, payload: { error } as Any })
  );
const cit = async (year: number, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, 'get_cit_return', { year, ...input }))
    .result as Any;
const rows = async (schema: string, fields: string[], filters: Any = {}) =>
  (await fyo.db.getAllRaw(schema, { fields, filters })) as Any[];
const counts = async () => [
  (await rows('ApproverAction', ['name'], { action: 'set_related_party' }))
    .length,
  (await rows('AuditRecord', ['name'], { kind: 'RelatedPartyChanged' })).length,
];
const stored = async (party: string) => {
  const [r] = await rows(
    'Party',
    ['relatedParty', 'relatedSince', 'relatedUntil'],
    { name: party }
  );
  return [
    r.relatedParty || null,
    r.relatedSince || null,
    r.relatedUntil || null,
  ];
};

test('setup: two parties, and sales and interest in 2026 to 2028', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const name of [PARENT, OTHER])
    await write('create_party', { name, role: 'Both' });
  const names: string[] = [];
  for (const y of [2026, 2027, 2028])
    names.push(
      (
        await write('create_draft_journal_entry', {
          date: `${y}-06-30`,
          lines: [
            { account: '1121-02', debit: '60000000' },
            { account: '635-05', debit: '40000000' },
            { account: '5111', credit: '100000000' },
          ],
        })
      ).name
    );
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
  t.equal(out.posted, 3);
  t.equal((await cit(2027)).interestCap ?? null, null, 'no cap: none marked');
  const v = (await view('related-parties')).payload.relatedParties;
  t.deepEqual(
    [v.parties, v.relationships.length],
    [[], 12],
    'none marked, and the relationships'
  );
  t.deepEqual(
    v.citYears.map((y: Any) => [y.year, y.from, y.to, y.related]),
    [2026, 2027, 2028].map((y) => [String(y), `${y}-01-01`, `${y}-12-31`, []])
  );
});

test('the owner marks one: one action and record, and the cap shows; no figure moves', async (t) => {
  const { interestCap: _none, ...before } = await cit(2027);
  const ledger = JSON.stringify(
    await rows('AccountingLedgerEntry', ['name', 'account', 'debit', 'credit'])
  );
  const r = await save({ party: PARENT, relationship: 'a' });
  t.equal(r.status, 200, JSON.stringify(refusalOf(r)));
  const out = r.payload.relatedPartyRequest;
  t.deepEqual(
    [out.before, out.after],
    [
      { relationship: null, also: [], since: null, until: null },
      { relationship: 'a', also: [], since: null, until: null },
    ]
  );
  t.deepEqual(
    [r.payload.changed, r.payload.actionId, r.payload.actionIds],
    [true, out.actionId, [out.actionId]]
  );
  t.deepEqual(await counts(), [1, 1]);
  const [audit] = await rows(
    'AuditRecord',
    ['referenceType', 'referenceName', 'targetName', 'before', 'after'],
    { name: out.auditRecord }
  );
  t.deepEqual(
    [audit.referenceType, audit.referenceName, audit.targetName],
    ['ApproverAction', out.actionId, PARENT]
  );
  t.deepEqual(
    [JSON.parse(audit.before), JSON.parse(audit.after)],
    [out.before, out.after]
  );
  const { interestCap, ...after } = await cit(2027);
  t.ok(interestCap?.prompt, 'the cap asks for the interest accounts');
  // Issue 109 (vn11): it also asks about the related company's own revenue.
  const asked = (after.issues as Any[]).filter(
    (i) => i.code === 'CIT_RATE_RELATED_COMPANY'
  );
  t.equal(asked.length, 1, 'the related-company question');
  t.deepEqual(
    {
      ...after,
      issues: (after.issues as Any[]).filter((i) => !asked.includes(i)),
      rateCheck: { ...after.rateCheck, related: false },
    },
    before,
    'every figure on the form as it was'
  );
  const given = (await cit(2027, { interestAccounts: ['635-05'] })).interestCap;
  t.equal(
    given.rows.find((x: Any) => x.id === 'interestExpense').value,
    '40000000.00'
  );
  t.equal(given.formUnchanged, true);
  t.equal(
    JSON.stringify(
      await rows('AccountingLedgerEntry', [
        'name',
        'account',
        'debit',
        'credit',
      ])
    ),
    ledger,
    'nothing posted moves'
  );
  const p = (await view('related-parties')).payload.relatedParties.parties[0];
  t.deepEqual(
    [p.party, p.relationship, p.lastChange.by, p.lastChange.reason],
    [PARENT, 'a', owner.approverId, owner.reason]
  );
});

test("the cap by the fiscal year: each year's first and last day", async (t) => {
  const shows = async () => {
    const out: boolean[] = [];
    for (const y of [2026, 2027, 2028]) out.push(!!(await cit(y)).interestCap);
    const v = (await view('related-parties')).payload.relatedParties;
    t.deepEqual(
      v.citYears.map((y: Any) => y.related.length > 0),
      out,
      'the page names the same years'
    );
    return out;
  };
  t.deepEqual(await shows(), [true, true, true], 'no dates: every year');
  for (const [dates, expected] of [
    [{ since: null, until: '2026-12-31' }, [true, false, false]],
    [{ since: null, until: '2027-01-01' }, [true, true, false]],
    [{ since: '2028-01-01', until: null }, [false, false, true]],
    [{ since: '2027-12-31', until: null }, [false, true, true]],
    [{ since: '2027-05-01', until: '2027-05-01' }, [false, true, false]],
  ] as [Record<string, string | null>, boolean[]][]) {
    const r = await save({ party: PARENT, ...dates });
    t.equal(r.payload.changed, true, JSON.stringify(refusalOf(r)));
    t.deepEqual(await shows(), expected, JSON.stringify(dates));
  }
});

test('a relationship that ended in the year still counts for it; a mark removed does not (Product/UX S2-1)', async (t) => {
  await save({ party: PARENT, since: null, until: '2027-06-30' });
  t.ok((await cit(2027)).interestCap, 'related until 30 June: 2027 keeps it');
  t.equal((await cit(2028)).interestCap ?? null, null, 'the next year not');
  const relatedIn = async () =>
    (await view('related-parties')).payload.relatedParties.citYears
      .filter((y: Any) => y.related.length)
      .map((y: Any) => y.year);
  t.deepEqual(await relatedIn(), ['2026', '2027'], 'the years the page names');
  await save({ party: PARENT, relationship: null });
  t.equal((await cit(2027)).interestCap ?? null, null, 'removed: it goes');
  t.deepEqual(await relatedIn(), []);
  await save({
    party: PARENT,
    relationship: 'a',
    since: '2027-05-01',
    until: '2027-05-01',
  });
});

test('a parent that was never a customer or supplier is added by the owner’s save', async (t) => {
  const NEW = 'Sigma Parent (synthetic)';
  const before = await counts();
  const names = async () =>
    (await fyo.db.getAllRaw('Party', { fields: ['name'] })).map((p) =>
      String(p.name)
    );
  const were = await names();
  for (const [input, code, field] of [
    [{ party: NEW, relationship: 'a' }, 'NOT_FOUND', 'party'],
    [{ party: NEW, addParty: true }, 'VALIDATION_ERROR', 'relationship'],
    [
      { party: NEW, addParty: true, relationship: null },
      'VALIDATION_ERROR',
      'relationship',
    ],
    [
      {
        party: `  ${PARENT.toUpperCase()} `,
        addParty: true,
        relationship: 'a',
      },
      'CONFLICT',
      'party',
    ],
    [
      {
        party: NEW,
        addParty: true,
        relationship: 'a',
        since: '2027-02-01',
        until: '2027-01-31',
      },
      'VALIDATION_ERROR',
      'until',
    ],
  ] as [Any, string, string][])
    t.deepEqual(
      refusalOf(await save(input))?.slice(0, 2),
      [code, `relatedParty.${field}`],
      JSON.stringify(input)
    );
  t.deepEqual(await names(), were, 'no party added by a refused save');
  t.deepEqual(await counts(), before);
  const r = await save({ party: NEW, addParty: true, relationship: 'a' });
  const out = r.payload.relatedPartyRequest;
  t.deepEqual([out.added, out.changed], [true, true], String(refusalOf(r)));
  t.deepEqual(await stored(NEW), ['a', null, null]);
  t.equal(await fyo.getValue('Party', NEW, 'role'), 'Both');
  const [action] = await fyo.db.getAllRaw('ApproverAction', {
    fields: ['detail'],
    filters: { name: out.actionId },
  });
  t.equal(JSON.parse(String(action.detail)).added, true, 'the log says so');
  await save({ party: NEW, relationship: null });
  const again = await save({ party: NEW, addParty: true, relationship: 'b' });
  t.equal(
    again.payload.relatedPartyRequest.added,
    false,
    'one there already is only marked'
  );
  await save({ party: NEW, relationship: null });

  // A name an open lead has: the refusal says it is a lead's, so the page
  // doesn't send the owner to the list of customers and suppliers.
  const LEAD = 'Upsilon Lead (synthetic)';
  await write('create_lead', { name: LEAD });
  const taken = (await save({ party: LEAD, addParty: true, relationship: 'a' }))
    .payload;
  const holder = (taken.error?.details ?? taken.details)?.existing;
  t.deepEqual([holder?.schemaName, holder?.name], ['Lead', LEAD]);
  t.notOk((await names()).includes(LEAD), 'and no party is added');
});

test('only the keys given change; nothing changed records nothing; clearing takes the dates', async (t) => {
  const before = await counts();
  const party = () =>
    rows('Party', ['modified', 'modifiedBy'], { name: PARENT });
  const was = await party();
  const same = await save({ party: PARENT, since: '2027-05-01' });
  t.deepEqual(await party(), was, 'the party isn’t saved again');
  t.deepEqual(
    [same.payload.changed, same.payload.relatedPartyRequest.actionId],
    [false, null]
  );
  t.deepEqual(await counts(), before);
  await save({ party: PARENT, relationship: 'i' });
  t.deepEqual(await stored(PARENT), ['i', '2027-05-01', '2027-05-01']);
  const off = await save({ party: PARENT, relationship: null });
  t.equal(off.payload.changed, true, JSON.stringify(refusalOf(off)));
  t.deepEqual(await stored(PARENT), [null, null, null]);
  t.equal((await cit(2027)).interestCap ?? null, null, 'and the cap goes');
});

test('issue 111 A: the other relationships: saved in order, alone, and cleared with the main one', async (t) => {
  const also = async () =>
    (await rows('Party', ['relatedAlso'], { name: PARENT }))[0].relatedAlso ||
    null;
  const on = await save({
    party: PARENT,
    relationship: 'a',
    also: ['g', 'dd', 'c'],
  });
  t.equal(on.payload.changed, true, JSON.stringify(refusalOf(on)));
  t.equal(await also(), 'c,dd,g', 'in the Decree’s order');
  const v = (await view('related-parties')).payload.relatedParties;
  t.deepEqual(
    v.parties.find((p: Any) => p.party === PARENT).also,
    ['c', 'dd', 'g'],
    'the page reads them'
  );
  const same = await save({ party: PARENT, also: ['c', 'g', 'dd'] });
  t.equal(same.payload.changed, false, 'another order is no change');
  await save({ party: PARENT, since: '2027-01-01' });
  t.equal(await also(), 'c,dd,g', 'a save that doesn’t give them keeps them');
  const n = await counts();
  for (const [input, words] of [
    [{ also: ['a'] }, /\(a\) is already the main relationship/],
    [{ relationship: 'g' }, /\(g\) is already the main relationship/],
    [{ also: ['c', 'dd', 'dd'] }, /\(đ\) is given twice/],
    [{ relationship: null, also: ['c'] }, /isn't marked as related/],
  ] as [Any, RegExp][]) {
    const r = refusalOf(await save({ party: PARENT, ...input }));
    t.deepEqual(
      r?.slice(0, 2),
      ['VALIDATION_ERROR', 'relatedParty.also'],
      r?.[2]
    );
    t.match(String(r?.[2]), words);
  }
  t.deepEqual(await counts(), n, 'a refusal records nothing');
  const bad = refusalOf(await save({ party: PARENT, also: ['de'] }));
  t.equal(bad?.[0], 'VALIDATION_ERROR', 'the old (đ) or (e) isn’t one');
  await save({ party: PARENT, also: null });
  t.equal(await also(), null, 'cleared alone');
  t.equal((await stored(PARENT))[0], 'a', 'the main one stays');
  await save({ party: PARENT, also: ['c'] });
  await save({ party: PARENT, relationship: null });
  t.deepEqual(
    [await also(), await stored(PARENT)],
    [null, [null, null, null]],
    'and they go with the main one'
  );
});

test('refusals: nothing saved', async (t) => {
  const before = await counts();
  for (const [input, code, field, words] of [
    [
      { party: 'Nobody', relationship: 'a' },
      'NOT_FOUND',
      'party',
      /no customer or supplier named Nobody/,
    ],
    [{ party: PARENT }, 'VALIDATION_ERROR', 'relationship', /at least one/],
    [
      { party: PARENT, since: '2027-01-01' },
      'VALIDATION_ERROR',
      'since',
      /Related since is set, but the party isn't marked/,
    ],
    [
      {
        party: PARENT,
        relationship: 'a',
        since: '2027-02-01',
        until: '2027-01-31',
      },
      'VALIDATION_ERROR',
      'until',
      /is before Related since/,
    ],
  ] as [Any, string, string, RegExp][]) {
    const r = refusalOf(await save(input));
    t.deepEqual(r?.slice(0, 2), [code, `relatedParty.${field}`], r?.[2]);
    t.match(String(r?.[2]), words);
  }
  for (const bad of [
    { party: PARENT, relationship: 'z' },
    // The old (đ) or (e): stored only, never picked.
    { party: PARENT, relationship: 'de' },
    { party: PARENT, relationship: 'a', since: '2027-02-30' },
  ])
    t.equal(refusalOf(await save(bad))?.[0], 'VALIDATION_ERROR');
  t.deepEqual(await counts(), before);
  t.deepEqual(await stored(PARENT), [null, null, null]);
});

test('a party already holding the old (đ) or (e) opens, keeps it, and takes one of the two', async (t) => {
  const old = 'Foxtrot Group (synthetic)';
  await fyo.doc
    .getNewDoc('Party', { name: old, role: 'Both', relatedParty: 'de' })
    .sync();
  const read = async () =>
    (await view('related-parties')).payload.relatedParties.parties.find(
      (p: Any) => p.party === old
    );
  t.equal((await read()).relationship, 'de', 'the page reads it');
  t.ok((await cit(2027)).interestCap, 'and it counts as related');
  const dated = await save({ party: old, since: '2027-01-01' });
  t.equal(dated.payload.changed, true, JSON.stringify(refusalOf(dated)));
  t.deepEqual(await stored(old), ['de', '2027-01-01', null], 'kept as it was');
  for (const relationship of ['dd', 'e']) {
    const r = await save({ party: old, relationship });
    t.equal(
      r.payload.relatedPartyRequest?.after.relationship,
      relationship,
      JSON.stringify(refusalOf(r))
    );
  }
  await save({ party: old, relationship: null });
  t.deepEqual(await stored(old), [null, null, null]);
});

test('no agent tool takes a relationship: refused by every tool that writes a party, nothing stored (lead)', async (t) => {
  const was = await rows('Party', ['name', 'relatedParty', 'relatedAlso']);
  const NEW = 'Foxtrot (synthetic)';
  const tools: [string, Record<string, unknown>][] = [
    ['create_party', { name: NEW, role: 'Both' }],
    ['set_party_contact', { party: OTHER, email: 'a@example.com' }],
    ['set_party_foreign_contractor', { party: OTHER, foreignContractor: true }],
    ['update_party_payment_terms', { party: OTHER, paymentTermDays: 30 }],
  ];
  for (const [tool, input] of tools)
    for (const more of [{ relatedParty: 'a' }, { relatedAlso: 'd,k' }])
      await write(tool, { ...input, ...more }).then(
        () => t.fail(`${tool} took ${Object.keys(more)[0]}`),
        (e: Any) =>
          t.ok(
            e.code === 'VALIDATION_ERROR' &&
              JSON.stringify([e.message, e.details]).includes(
                Object.keys(more)[0]
              ),
            `${tool}: ${Object.keys(more)[0]} refused by name`
          )
      );
  t.deepEqual(
    await rows('Party', ['name', 'relatedParty', 'relatedAlso']),
    was,
    'no party added, no relationship changed'
  );
});

test('a failed AuditRecord rolls the party and the action back', async (t) => {
  const before = await counts();
  const err = await withSaveRefused(
    fyo,
    'AuditRecord',
    'disk full (synthetic)',
    () =>
      setRelatedPartyByOwner(
        fyo,
        { party: OTHER, relationship: 'b' },
        owner
      ).then(
        () => null,
        (e: unknown) => e
      )
  );
  t.ok(err, 'the save failed');
  t.deepEqual(await counts(), before);
  t.deepEqual(await stored(OTHER), [null, null, null]);
});

test('adding a party: a save that fails leaves no party behind (lead)', async (t) => {
  const NEW = 'Tau Parent (synthetic)';
  const before = await counts();
  const input = { party: NEW, addParty: true, relationship: 'a' };
  for (const schema of ['AuditRecord', 'ApproverAction']) {
    const err = await withSaveRefused(
      fyo,
      schema,
      'disk full (synthetic)',
      () =>
        setRelatedPartyByOwner(fyo, input, owner).then(
          () => null,
          (e: unknown) => e
        )
    );
    t.ok(err, `${schema}: the save failed`);
    t.deepEqual(await rows('Party', ['name'], { name: NEW }), [], 'no party');
    t.deepEqual(await counts(), before, 'and nothing recorded');
  }
  const r = await save(input);
  t.equal(
    r.payload.relatedPartyRequest?.added,
    true,
    `the next save adds it: ${String(refusalOf(r))}`
  );
  await save({ party: NEW, relationship: null });
});

test('no reason typed: the log says so, the page shows none', async (t) => {
  await setRelatedPartyByOwner(
    fyo,
    { party: OTHER, relationship: 'b' },
    { ...owner, reason: NO_REASON_GIVEN }
  );
  const v = (await view('related-parties')).payload.relatedParties;
  const p = v.parties.find((x: Any) => x.party === OTHER);
  t.deepEqual([p.lastChange.by, p.lastChange.reason], [owner.approverId, null]);
  await save({ party: OTHER, relationship: null });
});

test('a fiscal year that has no CIT return here is not named', async (t) => {
  const s = await fyo.doc.getDoc('AccountingSettings', 'AccountingSettings', {
    skipDocumentCache: true,
  });
  const { fiscalYearStart, fiscalYearEnd } = s as Any;
  const years = async () =>
    (await view('related-parties')).payload.relatedParties.citYears.length;
  t.equal(await years(), 3);
  await s.setAndSync({
    fiscalYearStart: new Date('2026-04-01T00:00:00'),
    fiscalYearEnd: new Date('2027-03-31T00:00:00'),
  } as never);
  t.equal(await years(), 0, 'get_cit_return refuses these years');
  await s.setAndSync({ fiscalYearStart, fiscalYearEnd } as never);
  t.equal(await years(), 3, 'restored');
});

test("the owner only; a viewer gets the cap and no party's name", async (t) => {
  await save({ party: PARENT, relationship: 'a' });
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
    [AGENT_TOKEN, 'FORBIDDEN', 'related-agent'],
  ])
    t.equal(
      refusalOf(
        await save({ party: OTHER, relationship: 'b' }, token, name)
      )?.[0],
      code,
      code
    );
  t.deepEqual(await counts(), before, 'nothing recorded');
  t.equal(
    (await view('related-parties', {}, people.approver)).status,
    200,
    'an approver reads the page'
  );
  // Issue 111 A: the year's transactions with them, the same door.
  const year = await view(
    'related-party-year',
    { year: '2027' },
    people.approver
  );
  t.deepEqual(
    year.payload.relatedPartyYear?.parties.map((p: Any) => p.party),
    [PARENT],
    'and the year’s transactions'
  );
  for (const token of [people.viewer, people.cashier, AGENT_TOKEN]) {
    const r = await view('related-party-year', { year: '2027' }, token);
    t.notEqual(r.status, 200, 'nobody else does');
    t.notOk(JSON.stringify(r.payload).includes(PARENT));
  }
  t.equal(
    refusalOf(await view('related-party-year', { year: '27' }))?.[1],
    'year',
    'a year that isn’t one'
  );
  const page = await view('related-parties', {}, people.viewer);
  t.notEqual(page.status, 200, 'a viewer does not');
  t.notOk(JSON.stringify(page.payload).includes(PARENT));
  for (const [who, token] of [
    ['a cashier', people.cashier],
    ['the agent key', AGENT_TOKEN],
  ])
    t.notEqual(
      (await view('related-parties', {}, token)).status,
      200,
      `${who} reads no view`
    );
  const ret = await view('cit-return', { year: '2027' }, people.viewer);
  t.equal(ret.status, 200);
  const text = JSON.stringify(ret.payload);
  t.ok(text.includes('Interest cap'), 'the cap is there');
  t.notOk(text.includes('Delta Holdings'), "without the party's name");
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
});

test('cleanup: the environment', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
closeTestFyo(fyo, __filename);
