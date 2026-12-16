/**
 * #174 (task us6): the 1099-NEC and 1099-K forms received, saved per year
 * and matched to Schedule C line 1.
 *
 * - nothing saved: from "none", the note says how to enter them;
 * - the owner saves through POST /api/approvals/settings `received1099`:
 *   one approver action a POST, one row per changed form, entry ids kept
 *   across changes, removals by a row (nothing rewritten); nothing changed
 *   records nothing;
 * - the match: line 1 never moves; line 2's refunds and line 10's fees
 *   shown apart with their accounts; the statement only when the
 *   1099-NEC total is above line 1, with the 2026 instructions' Line 1
 *   sentence verbatim and a draft; 1099-K above line 1 gets the note;
 * - argument > saved > none, and the note says which; the CSV's rows;
 * - the agent's record_1099_received (lead's OK, point 2): its own forms
 *   only (RECEIVED_1099_OWNERS_ENTRY, nothing written), a config audit
 *   with before and after, a repeated key writes once;
 * - refusals save nothing; all or nothing; the owner only on the route (a
 *   named approver, a viewer and the agent key are refused).
 *
 * Synthetic companies only.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { RECEIVED_1099, saveReceived1099 } from '../received1099';
import { scheduleCCsv } from '../tools/usScheduleC';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-received-1099-174-0123456';
const AGENT_TOKEN = 'test-agent-token-received-1099-174-0123456789';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the Schedule C page (synthetic)',
};
const ISC26_LINE1 =
  'If the total amounts that were reported in box 1a of Forms 1099-NEC are more than the total you are reporting on line 1, attach a statement explaining the difference.';
const opened: Fyo[] = [];

test('setup: the tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(name: string, organizationType: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `${name} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function post(f: Fyo, date: string, rows: [string, number, number][]) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}
async function ownAccount(f: Fyo, name: string, parentAccount: string) {
  const parent = await f.doc.getDoc('Account', parentAccount);
  await f.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType: parent.rootType as string,
      isGroup: false,
    })
    .sync();
}

const call = (
  fyo: Fyo,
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
const save = (
  fyo: Fyo,
  received1099: Record<string, unknown>,
  token?: string
) => call(fyo, 'POST', { received1099, ...owner }, token);
/** A refusal: its code, reason and message, thrown or answered. */
const errOf = (r: { status: number; payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e ? [e.code, e.details?.reason ?? null, String(e.message)] : null;
};
async function thrown(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as Any;
    return [err.code, err.details?.reason ?? null, String(err.message)];
  }
}
const rows = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(RECEIVED_1099, {
    fields: [
      'name',
      'entry',
      'taxYear',
      'form',
      'payer',
      'amount',
      'note',
      'removed',
      'recordedBy',
      'actionId',
    ],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const actions = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'detail'],
    filters: { action: 'set_received_1099' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const audits = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'kind', 'before', 'after', 'targetType', 'targetName'],
    filters: { kind: 'Received1099Changed' },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];
const written = async (fyo: Fyo) => [
  (await rows(fyo)).length,
  (await actions(fyo)).length,
  (await audits(fyo)).length,
];
const summary = async (f: Fyo, extra: Record<string, unknown> = {}) =>
  (
    await invokeAgentTool(f, 'get_schedule_c_summary', {
      year: '2026',
      ...extra,
    })
  ).result as Any;
let key = 0;
const record = (f: Fyo, input: Record<string, unknown>, k?: string) =>
  invokeAgentTool(f, 'record_1099_received', {
    idempotencyKey: k ?? `us6-agent-${++key}`,
    agentId: 'us6-agent',
    reason: 'the forms in the mail (synthetic)',
    year: '2026',
    ...input,
  }).then((r) => r.result as Any);
const lineAmount = (r: Any, code: string) =>
  r.lines.find((l: Any) => l.line === code).amount;
const forms = (r: Any) =>
  r.received1099.forms.map((x: Any) => [
    x.entry,
    x.form,
    x.payer,
    x.amount,
    x.note,
    x.recordedBy,
  ]);

let SP: Fyo;
let noForms: Any;

test('nothing saved: from none, the note says where they are entered', async (t) => {
  SP = await company('Sole Proprietor 174', 'sole-proprietor');
  await ownAccount(SP, 'Sales Returns', 'Direct Income');
  await ownAccount(SP, 'Card Processor Fees', 'Indirect Expenses');
  await invokeAgentTool(SP, 'set_account_schedule_c_line', {
    idempotencyKey: 'us6-line-10',
    agentId: 'us6-agent',
    reason: 'processor fees on line 10 (synthetic)',
    account: 'Card Processor Fees',
    line: '10',
  });
  await post(SP, '2026-02-01', [
    ['Cash', 58900, 0],
    ['Sales', 0, 58900],
  ]);
  await post(SP, '2026-03-01', [
    ['Sales Returns', 1200, 0],
    ['Cash', 0, 1200],
  ]);
  await post(SP, '2026-04-01', [
    ['Card Processor Fees', 1540, 0],
    ['Cash', 0, 1540],
  ]);
  noForms = await summary(SP);
  const r = noForms.received1099;
  t.deepEqual(
    [
      r.from,
      r.forms,
      r.totals,
      r.total,
      r.line1,
      r.overLine1,
      r.statement,
      r.k,
    ],
    [
      'none',
      [],
      { nec: '0.00', k: '0.00' },
      '0.00',
      '58900.00',
      false,
      null,
      null,
    ]
  );
  t.equal(
    r.note,
    "No 1099-NEC or 1099-K is saved for 2026, and none was passed. The owner enters them on the Schedule C page, or the agent with record_1099_received. The forms are as on paper; the books record none, and line 1 is the books' own figure."
  );
  t.deepEqual(await written(SP), [0, 0, 0], 'the table is there, empty');
  t.end();
});

test('the owner adds two forms: one action, one row each, the summary matches them to line 1', async (t) => {
  const r = await save(SP, {
    year: '2026',
    add: [
      {
        form: '1099-NEC',
        payer: 'Harbor Design LLC (synthetic)',
        amount: '12500',
      },
      {
        form: '1099-K',
        payer: 'Example Pay Inc. (synthetic)',
        amount: '48210.33',
        note: 'includes $310 refunded in March',
      },
    ],
  });
  t.equal(r.status, 200, JSON.stringify(r.payload).slice(0, 300));
  const got = r.payload.received1099Request;
  t.deepEqual(
    [got.changed, got.entries, got.actionId === r.payload.actionId],
    [true, ['R1099-0001', 'R1099-0002'], true]
  );
  t.equal(
    got.words,
    `Saved for 2026: added R1099-0001 (1099-NEC from Harbor Design LLC (synthetic), 12500.00); added R1099-0002 (1099-K from Example Pay Inc. (synthetic), 48210.33). Recorded as ${got.actionId}.`
  );
  const acts = await actions(SP);
  t.equal(acts.length, 1, 'one approver action');
  t.deepEqual(JSON.parse(acts[0].detail), {
    taxYear: '2026',
    changes: {
      'R1099-0001': {
        before: null,
        after: {
          form: '1099-NEC',
          payer: 'Harbor Design LLC (synthetic)',
          amount: '12500.00',
          note: null,
        },
      },
      'R1099-0002': {
        before: null,
        after: {
          form: '1099-K',
          payer: 'Example Pay Inc. (synthetic)',
          amount: '48210.33',
          note: 'includes $310 refunded in March',
        },
      },
    },
  });
  t.deepEqual(
    (await rows(SP)).map((x) => [x.entry, x.recordedBy, x.actionId]),
    [
      ['R1099-0001', 'owner', acts[0].name],
      ['R1099-0002', 'owner', acts[0].name],
    ]
  );

  const s = await summary(SP);
  const rc = s.received1099;
  t.deepEqual(forms(s), [
    [
      'R1099-0001',
      '1099-NEC',
      'Harbor Design LLC (synthetic)',
      '12500.00',
      null,
      'owner',
    ],
    [
      'R1099-0002',
      '1099-K',
      'Example Pay Inc. (synthetic)',
      '48210.33',
      'includes $310 refunded in March',
      'owner',
    ],
  ]);
  t.ok(/^\d{4}-\d{2}-\d{2}$/.test(rc.forms[0].savedOn), 'savedOn is a day');
  t.deepEqual(
    [rc.from, rc.totals, rc.total, rc.line1, rc.overLine1],
    ['saved', { nec: '12500.00', k: '48210.33' }, '60710.33', '58900.00', true]
  );
  t.deepEqual(
    [
      rc.match.line1,
      rc.match.difference,
      rc.match.refunds.line,
      rc.match.refunds.amount,
      rc.match.refunds.accounts.map((a: Any) => a.account),
      rc.match.fees.line,
      rc.match.fees.amount,
      rc.match.fees.accounts.map((a: Any) => a.account),
    ],
    [
      '58900.00',
      '1810.33',
      '2',
      '1200.00',
      ['Sales Returns'],
      '10',
      '1540.00',
      ['Card Processor Fees'],
    ],
    'refunds (line 2) and fees (line 10) shown apart, with their accounts'
  );
  t.equal(
    rc.match.note,
    "A 1099-K counts card and app payments gross: refunds, fees and sales tax included. Line 2's refunds and line 10's fees are shown beside it so the preparer can match them; Pacioli doesn't adjust line 1 (US-Q6)."
  );
  // Line 1 never moves for them, nor does anything else.
  t.deepEqual(s.lines, noForms.lines, 'every line as without the forms');
  t.deepEqual(s.tie, noForms.tie, 'the tie as without the forms');
  t.equal(lineAmount(s, '1'), '58900.00');
  t.equal(
    rc.statement,
    null,
    'the 1099-NEC total is below line 1: no statement'
  );
  t.deepEqual(rc.k, {
    over: '1810.33',
    instruction:
      '1099-K. For more information about what is reported on Form 1099-K, see the Instructions for Payee included on that form and go to IRS.gov/Gig.',
    source:
      'Instructions for Schedule C (Form 1040) (2026), Part I. Income, https://www.irs.gov/instructions/i1040sc',
    note: "The forms together come to 1,810.33 more than line 1. The instructions ask for a statement only for Forms 1099-NEC; for a 1099-K they point to the form's Instructions for Payee and IRS.gov/Gig. The refunds and fees are shown apart; how a 1099-K is matched is the preparer's (US-Q6).",
  });
  t.equal(
    rc.note,
    "From the 2 forms saved for 2026. The forms are as on paper; the books record none, and line 1 is the books' own figure."
  );
  t.end();
});

test('a change keeps the entry id; the 1099-NEC total above line 1 gives the statement', async (t) => {
  const before = await rows(SP);
  const r = await save(SP, {
    year: '2026',
    change: [{ entry: 'R1099-0001', amount: '60000.00', note: 'two invoices' }],
  });
  t.equal(
    r.payload.received1099Request?.changed,
    true,
    JSON.stringify(r.payload).slice(0, 300)
  );
  const after = await rows(SP);
  t.deepEqual(after.slice(0, before.length), before, 'nothing rewritten');
  t.deepEqual(
    after
      .slice(before.length)
      .map((x) => [x.entry, x.amount, x.note, x.removed]),
    [['R1099-0001', '60000.00', 'two invoices', 0]],
    'one new row, the same entry'
  );
  const detail = JSON.parse((await actions(SP))[1].detail);
  t.deepEqual(detail.changes['R1099-0001'], {
    before: {
      form: '1099-NEC',
      payer: 'Harbor Design LLC (synthetic)',
      amount: '12500.00',
      note: null,
    },
    after: {
      form: '1099-NEC',
      payer: 'Harbor Design LLC (synthetic)',
      amount: '60000.00',
      note: 'two invoices',
    },
  });
  const s = await summary(SP);
  t.equal(lineAmount(s, '1'), '58900.00', 'line 1 as it was');
  t.deepEqual(s.received1099.statement, {
    form: '1099-NEC',
    necTotal: '60000.00',
    line1: '58900.00',
    over: '1100.00',
    instruction: ISC26_LINE1,
    source:
      'Instructions for Schedule C (Form 1040) (2026), Line 1, https://www.irs.gov/instructions/i1040sc',
    draft:
      'Statement for Schedule C (Form 1040) 2026, line 1. The Forms 1099-NEC received total $60,000.00. Line 1 reports gross receipts of $58,900.00, $1,100.00 less. The difference: ____ (to be explained by the owner or preparer).\n- Harbor Design LLC (synthetic): $60,000.00 (two invoices)',
  });
  t.equal(s.received1099.k?.over, '49310.33', 'and the 1099-K note');
  t.end();
});

test('nothing changed records nothing', async (t) => {
  const before = await written(SP);
  const r = await save(SP, {
    year: '2026',
    change: [
      {
        entry: 'R1099-0001',
        amount: '60000',
        payer: 'Harbor Design LLC (synthetic)',
      },
    ],
  });
  t.deepEqual(
    [
      r.payload.changed,
      r.payload.received1099Request.changed,
      r.payload.received1099Request.words,
    ],
    [
      false,
      false,
      'Nothing changed: the forms received for 2026 are already as given.',
    ]
  );
  t.deepEqual(await written(SP), before, 'no row, no action');
  t.end();
});

test('a removal is a row; the form drops out', async (t) => {
  await save(SP, {
    year: '2026',
    add: [
      { form: '1099-NEC', payer: 'Short Job Co (synthetic)', amount: '800' },
    ],
  });
  const r = await save(SP, { year: '2026', remove: ['R1099-0003'] });
  t.equal(
    r.payload.received1099Request.words,
    `Saved for 2026: removed R1099-0003 (1099-NEC from Short Job Co (synthetic), 800.00). Recorded as ${r.payload.actionId}.`
  );
  const last = (await rows(SP)).at(-1);
  t.deepEqual([last.entry, last.removed], ['R1099-0003', 1]);
  const s = await summary(SP);
  t.deepEqual(
    s.received1099.forms.map((x: Any) => x.entry),
    ['R1099-0001', 'R1099-0002']
  );
  const again = await save(SP, { year: '2026', remove: ['R1099-0003'] });
  t.deepEqual(
    errOf(again)?.slice(0, 2),
    ['VALIDATION_ERROR', 'RECEIVED_1099_NO_ENTRY'],
    'a removed entry is gone'
  );
  t.end();
});

test('argument > saved > none: the note says which', async (t) => {
  const s = await summary(SP, {
    received1099: [
      { form: '1099-K', payer: 'Other Pay (synthetic)', amount: '100.00' },
    ],
  });
  t.deepEqual(
    [s.received1099.from, forms(s), s.received1099.statement],
    [
      'argument',
      [[null, '1099-K', 'Other Pay (synthetic)', '100.00', null, null]],
      null,
    ]
  );
  t.equal(
    s.received1099.note,
    "From the 1 form passed in this call; 2 forms are saved for 2026 and weren't used. The forms are as on paper; the books record none, and line 1 is the books' own figure."
  );
  // iSC26: a statement when the 1099-NEC total is more than line 1, not
  // when it equals it.
  const at = (amount: string) =>
    summary(SP, {
      received1099: [
        { form: '1099-NEC', payer: 'Equal Co (synthetic)', amount },
      ],
    }).then((r) => r.received1099.statement?.over ?? null);
  t.deepEqual(
    [await at('58900.00'), await at('58900.01')],
    [null, '0.01'],
    'equal to line 1: no statement; a cent more: one'
  );
  const empty = await summary(SP, { received1099: [] });
  t.deepEqual(
    [
      empty.received1099.from,
      empty.received1099.forms,
      empty.received1099.total,
    ],
    ['argument', [], '0.00'],
    'an empty list counts: none for this read'
  );
  t.end();
});

test('the CSV: the forms, the match and the statement', async (t) => {
  const csv = scheduleCCsv(await summary(SP))
    .trim()
    .split('\n');
  const of = (k: string) => csv.filter((l) => l.startsWith(`${k},`));
  t.deepEqual(of('received1099'), [
    'received1099,from,saved,,"From the 2 forms saved for 2026. The forms are as on paper; the books record none, and line 1 is the books\' own figure."',
    'received1099,R1099-0001,1099-NEC,Harbor Design LLC (synthetic),60000.00,two invoices,owner',
    'received1099,R1099-0002,1099-K,Example Pay Inc. (synthetic),48210.33,includes $310 refunded in March,owner',
  ]);
  t.deepEqual(of('match').slice(0, 2), [
    'match,total,108210.33',
    'match,1,58900.00',
  ]);
  t.ok(
    of('match').some((l) => l.startsWith('match,refunds (line 2),1200.00,'))
  );
  t.ok(of('match').some((l) => l.startsWith('match,fees (line 10),1540.00,')));
  t.equal(of('statement').length, 1);
  t.ok(of('statement')[0].includes(ISC26_LINE1));
  t.equal(of('1099-K').length, 1);
  t.end();
});

test('the agent: its own forms, a config audit with before and after, a repeated key writes once', async (t) => {
  const a = await record(
    SP,
    {
      add: [
        { form: '1099-K', payer: 'App Market (synthetic)', amount: '2400.5' },
      ],
    },
    'us6-agent-add-1'
  );
  t.deepEqual([a.changed, a.entries], [true, ['R1099-0004']]);
  const au = await audits(SP);
  t.equal(au.length, 1, 'one audit record');
  t.deepEqual(
    [
      au[0].targetType,
      au[0].targetName,
      JSON.parse(au[0].before),
      JSON.parse(au[0].after),
    ],
    [
      RECEIVED_1099,
      '2026',
      { 'R1099-0004': null },
      {
        'R1099-0004': {
          form: '1099-K',
          payer: 'App Market (synthetic)',
          amount: '2400.50',
          note: null,
        },
      },
    ]
  );
  t.equal(a.auditRecord, au[0].name);
  t.equal(
    a.forms.find((f: Any) => f.entry === 'R1099-0004')?.recordedBy,
    'agent'
  );
  // The same key and input again: the first answer, nothing written.
  const n = await written(SP);
  const replay = await record(
    SP,
    {
      add: [
        { form: '1099-K', payer: 'App Market (synthetic)', amount: '2400.5' },
      ],
    },
    'us6-agent-add-1'
  );
  t.deepEqual(replay.entries, ['R1099-0004']);
  t.deepEqual(await written(SP), n, 'a repeated key writes once');
  // An interrupted call (its record written, its answer not) run again:
  // the tool finds its own audit record and writes nothing more.
  await SP.db.update('AgentToolCall', {
    name: 'us6-agent-add-1',
    status: 'pending',
    bootId: 'an-earlier-boot',
    response: null,
  });
  const resumed = await record(
    SP,
    {
      add: [
        { form: '1099-K', payer: 'App Market (synthetic)', amount: '2400.5' },
      ],
    },
    'us6-agent-add-1'
  );
  t.deepEqual(
    [resumed.resumed, resumed.auditRecord],
    [true, a.auditRecord],
    'an interrupted call run again: its own record'
  );
  t.deepEqual(await written(SP), n, 'and nothing written again');

  const c = await record(SP, {
    change: [{ entry: 'R1099-0004', amount: '2500', note: 'corrected form' }],
  });
  const au2 = (await audits(SP))[1];
  t.deepEqual(
    [c.changed, JSON.parse(au2.before), JSON.parse(au2.after)],
    [
      true,
      {
        'R1099-0004': {
          form: '1099-K',
          payer: 'App Market (synthetic)',
          amount: '2400.50',
          note: null,
        },
      },
      {
        'R1099-0004': {
          form: '1099-K',
          payer: 'App Market (synthetic)',
          amount: '2500.00',
          note: 'corrected form',
        },
      },
    ]
  );
  t.equal(
    (await summary(SP)).received1099.note.split('.')[0],
    'From the 3 forms saved for 2026 (2 by the owner, 1 by the agent)'
  );
  t.end();
});

test("the agent is refused on the owner's form, nothing written", async (t) => {
  const before = await written(SP);
  const rowsBefore = await rows(SP);
  for (const input of [
    { change: [{ entry: 'R1099-0001', amount: '1.00' }] },
    { remove: ['R1099-0002'] },
  ])
    t.deepEqual(await thrown(record(SP, input)), [
      'BUSINESS_RULE_VIOLATION',
      'RECEIVED_1099_OWNERS_ENTRY',
      `${
        input.change ? 'R1099-0001' : 'R1099-0002'
      } was entered by the owner; only the owner changes it, on the Schedule C page. Nothing was saved.`,
    ]);
  t.deepEqual(await written(SP), before, 'no row, no action, no audit');
  t.deepEqual(await rows(SP), rowsBefore);
  // The owner changes the agent's form: it is the owner's from then on.
  await save(SP, {
    year: '2026',
    change: [{ entry: 'R1099-0004', payer: 'App Market LLC (synthetic)' }],
  });
  t.deepEqual(
    (await thrown(record(SP, { remove: ['R1099-0004'] })))?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'RECEIVED_1099_OWNERS_ENTRY'],
    'an agent form the owner changed is the owner’s'
  );
  // The agent removes one of its own.
  const own = await record(SP, {
    add: [{ form: '1099-NEC', payer: 'Mistyped (synthetic)', amount: '10' }],
  });
  const gone = await record(SP, { remove: own.entries });
  t.deepEqual(
    [gone.changed, gone.forms.some((f: Any) => f.entry === own.entries[0])],
    [true, false]
  );
  t.end();
});

test('refusals save nothing', async (t) => {
  const corp = await company('C corporation 174', 'c-corp');
  const before = await written(SP);
  const cases: [Record<string, unknown>, string, string][] = [
    [
      { year: '2025', add: [{ form: '1099-NEC', payer: 'X', amount: '1' }] },
      'RECEIVED_1099_BAD_YEAR',
      'received1099.year: Pacioli has Schedule C for 2026 only; "2025" isn\'t in its table. Nothing was saved.',
    ],
    [
      { year: '2026' },
      'RECEIVED_1099_NOTHING',
      'received1099.year: Give add, change or remove with the year. Nothing was saved.',
    ],
    [
      { year: '2026', add: [{ form: '1099-NEC', payer: 'X', amount: '0' }] },
      'RECEIVED_1099_BAD_AMOUNT',
      'received1099.add.0.amount: Give the amount as on the form, above 0, with at most two decimals, e.g. 5000.00. Nothing was saved.',
    ],
    [
      { year: '2026', add: [{ form: '1099-NEC', payer: 'X', amount: '-5' }] },
      'RECEIVED_1099_BAD_AMOUNT',
      '',
    ],
    [
      {
        year: '2026',
        add: [{ form: '1099-NEC', payer: 'X', amount: '1.234' }],
      },
      'RECEIVED_1099_BAD_AMOUNT',
      '',
    ],
    [
      {
        year: '2026',
        add: [{ form: '1099-NEC', payer: 'X', amount: '5,000' }],
      },
      'RECEIVED_1099_BAD_AMOUNT',
      '',
    ],
    [
      { year: '2026', add: [{ form: '1099-MISC', payer: 'X', amount: '1' }] },
      'RECEIVED_1099_BAD_FORM',
      'received1099.add.0.form: The form is 1099-NEC or 1099-K; "1099-MISC" isn\'t one of them. Nothing was saved.',
    ],
    [
      { year: '2026', add: [{ form: '1099-K', payer: '  ', amount: '1' }] },
      'RECEIVED_1099_NO_PAYER',
      'received1099.add.0.payer: Type who sent the form. Nothing was saved.',
    ],
    [
      {
        year: '2026',
        add: [{ form: '1099-K', payer: 'p'.repeat(201), amount: '1' }],
      },
      'RECEIVED_1099_PAYER_LONG',
      'received1099.add.0.payer: Keep the payer to 200 characters. Nothing was saved.',
    ],
    [
      {
        year: '2026',
        add: [
          { form: '1099-K', payer: 'X', amount: '1', note: 'n'.repeat(301) },
        ],
      },
      'RECEIVED_1099_NOTE',
      'received1099.add.0.note: Keep the note to 300 characters. Nothing was saved.',
    ],
    [
      { year: '2026', change: [{ entry: 'R1099-9999', amount: '1' }] },
      'RECEIVED_1099_NO_ENTRY',
      'received1099.change.0.entry: No form R1099-9999 is saved for 2026. Nothing was saved.',
    ],
    [
      {
        year: '2026',
        change: [{ entry: 'R1099-0001', amount: '1' }],
        remove: ['R1099-0001'],
      },
      'RECEIVED_1099_TWICE',
      'received1099.remove.0: R1099-0001 is given twice; give each form once. Nothing was saved.',
    ],
  ];
  // One more than 50 with the forms already saved.
  const have = (await summary(SP)).received1099.forms.length;
  cases.push([
    {
      year: '2026',
      add: Array.from({ length: 51 - have }, (_, i) => ({
        form: '1099-K',
        payer: `P${i}`,
        amount: '1',
      })),
    },
    'RECEIVED_1099_TOO_MANY',
    'received1099.add: 2026 would have 51 forms; Pacioli keeps up to 50 a year. Nothing was saved.',
  ]);
  for (const [body, reason, words] of cases) {
    const e = errOf(await save(SP, body));
    t.deepEqual(e?.slice(0, 2), ['VALIDATION_ERROR', reason], reason);
    if (words) t.equal(e?.[2], words, `${reason}: the words`);
  }
  const c = errOf(
    await save(corp, {
      year: '2026',
      add: [{ form: '1099-NEC', payer: 'X', amount: '1' }],
    })
  );
  t.deepEqual(c?.slice(0, 2), [
    'BUSINESS_RULE_VIOLATION',
    'RECEIVED_1099_NOT_A_SOLE_PROPRIETOR',
  ]);
  t.equal(
    c?.[2],
    'The 1099 forms received are saved for a US sole proprietor or single-member LLC only; this company is a C corporation. Nothing was saved.'
  );
  t.deepEqual(
    (
      await thrown(
        record(corp, { add: [{ form: '1099-NEC', payer: 'X', amount: '1' }] })
      )
    )?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'RECEIVED_1099_NOT_A_SOLE_PROPRIETOR']
  );
  t.deepEqual(await written(SP), before, 'nothing written');
  t.deepEqual(await written(corp), [0, 0, 0]);
  t.end();
});

test('all or nothing: a row that fails to save leaves no action and no row', async (t) => {
  const before = await written(SP);
  const doc = SP.doc as Any;
  const was = doc.getNewDoc;
  const failSecond = () => {
    let made = 0;
    doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
      const d = was.call(this, schemaName, ...rest);
      if (schemaName === RECEIVED_1099 && ++made === 2)
        d.sync = async () => {
          throw new Error('synthetic: the second row fails');
        };
      return d;
    };
  };
  const two = {
    year: '2026',
    add: [
      { form: '1099-NEC', payer: 'A (synthetic)', amount: '1' },
      { form: '1099-NEC', payer: 'B (synthetic)', amount: '2' },
    ],
  };
  failSecond();
  let failed = '';
  try {
    const r = await save(SP, two);
    failed = String(r.payload.error?.message ?? r.payload.error ?? '');
  } finally {
    doc.getNewDoc = was;
  }
  t.match(failed, /the second row fails/, 'the route: failed');
  t.deepEqual(await written(SP), before, 'the route: nothing written');
  failSecond();
  const direct = await saveReceived1099(SP, two, {
    kind: 'owner',
    ...owner,
  } as Any).then(
    () => '',
    (e: Error) => e.message
  );
  doc.getNewDoc = was;
  t.match(direct, /the second row fails/, 'called directly: failed');
  t.deepEqual(await written(SP), before, 'called directly: nothing written');
  failSecond();
  const agent = await thrown(record(SP, { add: two.add }));
  doc.getNewDoc = was;
  t.match(String(agent?.[2]), /./, 'the agent: failed');
  t.deepEqual(
    await written(SP),
    before,
    'the agent: nothing written, no audit'
  );
  t.end();
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  const co = {
    id: 'main',
    fyo: () => SP,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  try {
    for (const [kind, fullName] of [
      ['approver', 'Bookkeeper (synthetic)'],
      ['viewer', 'Spouse (synthetic)'],
    ] as const) {
      const made = await runInCompany(co, () =>
        makeCredential(SP, { kind, fullName }, {
          approverId: owner.approverId,
          approverKind: 'human',
          reason: owner.reason,
        } as never)
      );
      people[kind] = made.token;
    }
    const before = await written(SP);
    const got: unknown[] = [];
    for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
      const r = await runInCompany(co, () =>
        save(
          SP,
          {
            year: '2026',
            add: [{ form: '1099-NEC', payer: 'Gate (synthetic)', amount: '1' }],
            remove: ['R1099-0001'],
          },
          token
        )
      );
      got.push(errOf(r)?.[0] ?? r.status);
    }
    t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
    t.deepEqual(await written(SP), before, 'nothing written');
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
