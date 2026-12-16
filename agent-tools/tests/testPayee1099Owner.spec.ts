/**
 * Task n99 (#172 follow-ups): the owner marks a 1099 payee from the Forms
 * 1099 page, through POST /api/approvals/settings `payee1099`.
 *
 * - mark, change the box, change the form (the old box dropped), keep,
 *   replace and remove the TIN, unmark (form, box and TIN kept);
 * - one approver action per change, with the Party1099Changed AuditRecord
 *   tied to it; nothing changed records nothing;
 * - refusals in the agent tool's words, nothing saved;
 * - the TIN is write-only (lead's Q1): never in the answer, the action,
 *   the AuditRecord, a refusal, a failed save's answer or its log line, nor
 *   in the reads the page uses (the 1099 totals, JSON and CSV; the party
 *   names);
 * - a failing AuditRecord rolls the party back (called directly: the
 *   route's own transaction would hide a missing one);
 * - the owner only: a named approver OWNER_ONLY, a viewer
 *   VIEWER_NOT_ALLOWED, the agent key FORBIDDEN, nothing written; the
 *   agent keeps set_party_1099.
 *
 * Synthetic companies only; the TINs are made up.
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
import { PAYEE_1099_NOT_SAVED, setPayee1099ByOwner } from '../payee1099Owner';
import { withSaveRefused, withUpdateBlocked } from './dbFailures';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-payee-1099-n99-0123456789';
const AGENT_TOKEN = 'test-agent-token-payee-1099-n99-0123456789abcd';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the Forms 1099 page (synthetic)',
};
// Made-up TINs, distinct enough to find in any text.
const TIN_A = '912-34-5678';
const TIN_A_DIGITS = '912345678';
const TIN_B = '987650123';
const TIN_BAD = '91234';
const opened: Fyo[] = [];

test('setup: the tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(name: string, country: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `${name} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    ...(country === 'United States'
      ? { organizationType: 'sole-proprietor' }
      : {}),
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  for (const [party, role] of [
    ['Ada Contractor', 'Supplier'],
    ['Bo Counsel', 'Both'],
    ['Cy Customer', 'Customer'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: party, role }).sync();
  }
  return fyo;
}

const call = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN,
  query: Record<string, string> = {}
) =>
  handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query,
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (fyo: Fyo, payee1099: Record<string, unknown>, token?: string) =>
  call(fyo, 'POST', { payee1099, ...owner }, token);
/** A refusal: [code, field, message], thrown or answered. */
const errOf = (r: { status: number; payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e ? [e.code, e.details?.field ?? null, String(e.message)] : null;
};
const actions = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action', 'approverId', 'detail'],
    filters: { action: 'set_party_1099' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const audits = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: [
      'name',
      'kind',
      'referenceType',
      'referenceName',
      'targetName',
      'before',
      'after',
      'note',
    ],
    filters: { kind: 'Party1099Changed' },
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const stored = async (fyo: Fyo, party: string) => {
  const [r] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['is1099Payee', 'form1099', 'box1099', 'tin'],
    filters: { name: party },
  })) as Any[];
  return [
    Boolean(r.is1099Payee),
    r.form1099 || null,
    r.box1099 || null,
    r.tin || null,
  ];
};
const counts = async (fyo: Fyo) => [
  (await actions(fyo)).length,
  (await audits(fyo)).length,
];
/** No full TIN (any of the made-up ones, in any spelling) in `text`. */
const noTin = (t: test.Test, text: string, what: string) => {
  for (const tin of [TIN_A, TIN_A_DIGITS, TIN_B, TIN_BAD, '912 34 5678']) {
    t.notOk(text.includes(tin), `${what}: no ${tin}`);
  }
};

let US: Fyo;

test('mark a supplier: one action, its AuditRecord, the TIN as its last four', async (t) => {
  US = await company('Payee Owner n99', 'United States');
  const r = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: true,
    form: 'NEC',
    box: '1a',
    tin: TIN_A,
  });
  t.equal(r.status, 200, JSON.stringify(r.payload.error ?? ''));
  const p = r.payload.payee1099Request;
  t.deepEqual(
    [p.party, p.changed, p.before, p.after],
    [
      'Ada Contractor',
      true,
      { is1099Payee: false, form1099: null, box1099: null, tinLast4: null },
      { is1099Payee: true, form1099: 'NEC', box1099: '1a', tinLast4: '5678' },
    ]
  );
  t.equal(r.payload.changed, true, 'the settings answer says changed');
  t.deepEqual(
    [r.payload.actionId, r.payload.actionIds],
    [p.actionId, [p.actionId]],
    'usu1: and names the action at the top level, as every other member does'
  );
  t.deepEqual(
    await stored(US, 'Ada Contractor'),
    [true, 'NEC', '1a', TIN_A_DIGITS],
    'the party holds the TIN, dashes dropped'
  );
  const [a] = await actions(US);
  t.equal((await actions(US)).length, 1, 'one approver action');
  t.equal(a.name, p.actionId, 'the answer names it');
  t.equal(a.approverId, owner.approverId);
  t.deepEqual(JSON.parse(a.detail), {
    party: 'Ada Contractor',
    before: p.before,
    after: p.after,
    tinChanged: true,
  });
  const [au] = await audits(US);
  t.deepEqual(
    [au.name, au.referenceType, au.referenceName, au.targetName],
    [p.auditRecord, 'ApproverAction', a.name, 'Ada Contractor'],
    'the AuditRecord is tied to the action'
  );
  t.deepEqual(JSON.parse(au.after), { ...p.after, tinChanged: true });
  noTin(t, JSON.stringify(r.payload), 'the answer');
  noTin(t, JSON.stringify(await actions(US)), 'the action');
  noTin(t, JSON.stringify(await audits(US)), 'the AuditRecord');
  t.end();
});

test('nothing changed records nothing; the same TIN again is no change', async (t) => {
  const before = await counts(US);
  for (const body of [
    { party: 'Ada Contractor', is1099Payee: true },
    { party: 'Ada Contractor', is1099Payee: true, form: 'NEC', box: '1a' },
    { party: 'Ada Contractor', is1099Payee: true, tin: TIN_A_DIGITS },
  ]) {
    const r = await save(US, body);
    t.deepEqual(
      [
        r.status,
        r.payload.payee1099Request.changed,
        r.payload.payee1099Request.actionId,
        r.payload.changed,
        r.payload.actionId,
        r.payload.actionIds,
      ],
      [200, false, null, false, null, []],
      JSON.stringify(body)
    );
  }
  t.deepEqual(await counts(US), before, 'no action, no AuditRecord');
  t.end();
});

test('another form drops the old box; the box, then the TIN kept, replaced, removed', async (t) => {
  let before = await counts(US);
  const noBox = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: true,
    form: 'MISC',
  });
  t.deepEqual(
    errOf(noBox)?.slice(0, 2),
    ['VALIDATION_ERROR', 'box'],
    "MISC without a box: NEC's 1a isn't MISC's"
  );
  t.match(
    errOf(noBox)?.[2] ?? '',
    /a 1099 payee needs its box/,
    "the tool's words"
  );
  t.deepEqual(await counts(US), before, 'nothing written');
  t.deepEqual(await stored(US, 'Ada Contractor'), [
    true,
    'NEC',
    '1a',
    TIN_A_DIGITS,
  ]);

  const misc = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: true,
    form: 'MISC',
    box: '10',
  });
  t.deepEqual(
    misc.payload.payee1099Request.after,
    { is1099Payee: true, form1099: 'MISC', box1099: '10', tinLast4: '5678' },
    'MISC box 10, the TIN kept'
  );
  t.deepEqual(await stored(US, 'Ada Contractor'), [
    true,
    'MISC',
    '10',
    TIN_A_DIGITS,
  ]);

  const replaced = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: true,
    tin: TIN_B,
  });
  t.equal(
    replaced.payload.payee1099Request.after.tinLast4,
    '0123',
    'a new TIN: its last four'
  );
  t.equal(
    JSON.parse((await actions(US)).pop().detail).tinChanged,
    true,
    'tinChanged, nothing more'
  );
  noTin(t, JSON.stringify(replaced.payload), 'the answer');

  const removed = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: true,
    tin: null,
  });
  t.equal(
    removed.payload.payee1099Request.after.tinLast4,
    null,
    'null removes it'
  );
  t.deepEqual(await stored(US, 'Ada Contractor'), [true, 'MISC', '10', null]);

  before = await counts(US);
  const unmarked = await save(US, {
    party: 'Ada Contractor',
    is1099Payee: false,
  });
  t.deepEqual(
    unmarked.payload.payee1099Request.after,
    { is1099Payee: false, form1099: 'MISC', box1099: '10', tinLast4: null },
    'unmarked: form and box kept'
  );
  t.deepEqual(
    await counts(US),
    [before[0] + 1, before[1] + 1],
    'one action, one AuditRecord per change'
  );
  noTin(t, JSON.stringify(await actions(US)), 'every action');
  noTin(t, JSON.stringify(await audits(US)), 'every AuditRecord');
  t.end();
});

test("refusals: the tool's words, nothing saved, no TIN in any", async (t) => {
  const before = await counts(US);
  const was = await stored(US, 'Bo Counsel');
  const cases: [Record<string, unknown>, string, string, RegExp][] = [
    [
      { party: 'Cy Customer', is1099Payee: true, form: 'NEC', box: '1a' },
      'VALIDATION_ERROR',
      'is1099Payee',
      /a 1099 payee is a supplier/,
    ],
    [
      { party: 'Nobody Such', is1099Payee: true, form: 'NEC', box: '1a' },
      'NOT_FOUND',
      'party',
      /no supplier named Nobody Such/,
    ],
    [
      {
        party: 'Bo Counsel',
        is1099Payee: true,
        form: 'NEC',
        box: '1a',
        tin: TIN_BAD,
      },
      'VALIDATION_ERROR',
      'tin',
      /a TIN is 9 digits/,
    ],
    [
      { party: 'Bo Counsel', is1099Payee: true, form: 'NEC', box: '10' },
      'VALIDATION_ERROR',
      'box',
      /1099-NEC box 10 is not one Pacioli totals/,
    ],
    [
      { party: 'Bo Counsel', is1099Payee: true },
      'VALIDATION_ERROR',
      'form',
      /a 1099 payee needs its form/,
    ],
  ];
  for (const [body, code, field, words] of cases) {
    const r = await save(US, body);
    const e = errOf(r);
    t.deepEqual(e?.slice(0, 2), [code, field], JSON.stringify(body));
    t.match(e?.[2] ?? '', words);
    noTin(t, JSON.stringify(r.payload) + String(e?.[2]), 'the refusal');
  }
  t.deepEqual(await counts(US), before, 'nothing written');
  t.deepEqual(await stored(US, 'Bo Counsel'), was, 'Bo Counsel as it was');

  const VN = await company('Not US n99', 'Vietnam');
  const r = await save(VN, {
    party: 'Ada Contractor',
    is1099Payee: true,
    form: 'NEC',
    box: '1a',
    tin: TIN_A,
  });
  t.deepEqual(
    errOf(r)?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'party'],
    'not a US company'
  );
  t.match(errOf(r)?.[2] ?? '', /for US companies/);
  t.equal((await actions(VN)).length, 0);
  t.end();
});

test('a save the database refuses: fixed words, nothing saved, no TIN in the answer or the log', async (t) => {
  const before = await counts(US);
  const logged: string[] = [];
  const keep = { error: console.error, log: console.log, warn: console.warn };
  const grab = (...args: unknown[]) => {
    logged.push(
      args
        .map((a) =>
          a instanceof Error
            ? `${a.message} ${a.stack}`
            : typeof a === 'string'
            ? a
            : JSON.stringify(a)
        )
        .join(' ')
    );
  };
  console.error = grab;
  console.log = grab;
  console.warn = grab;
  let r: { status: number; payload: Any };
  try {
    r = await withUpdateBlocked(US, 'Party', 'Bo Counsel', () =>
      save(US, {
        party: 'Bo Counsel',
        is1099Payee: true,
        form: 'MISC',
        box: '10',
        tin: TIN_A,
      })
    );
  } finally {
    Object.assign(console, keep);
  }
  const e = errOf(r);
  t.deepEqual(e?.slice(0, 2), ['EXECUTION_ERROR', 'party'], 'refused');
  t.equal(e?.[2], PAYEE_1099_NOT_SAVED, 'in fixed words');
  t.ok(logged.length > 0, 'the failure is logged');
  noTin(t, JSON.stringify(r.payload) + String(e?.[2]), 'the answer');
  noTin(t, logged.join('\n'), 'the log');
  t.notOk(
    /blocked by a test trigger|update `?Party/i.test(logged.join('\n')),
    "the database's message isn't logged"
  );
  t.deepEqual(
    await stored(US, 'Bo Counsel'),
    [false, null, null, null],
    'Bo Counsel unchanged'
  );
  t.deepEqual(await counts(US), before, 'no action, no AuditRecord');
  t.end();
});

test('called directly: a failing AuditRecord undoes the party and the action', async (t) => {
  const before = await counts(US);
  const err = await withSaveRefused(
    US,
    ModelNameEnum.AuditRecord,
    'the AuditRecord fails (test)',
    () =>
      setPayee1099ByOwner(
        US,
        {
          party: 'Bo Counsel',
          is1099Payee: true,
          form: 'MISC',
          box: '10',
          tin: TIN_A,
        },
        owner
      ).then(
        () => null,
        (e: Any) => e
      )
  );
  t.deepEqual(
    [err?.code, err?.message],
    ['EXECUTION_ERROR', PAYEE_1099_NOT_SAVED],
    'refused in fixed words'
  );
  t.deepEqual(
    await stored(US, 'Bo Counsel'),
    [false, null, null, null],
    'the party rolled back'
  );
  t.deepEqual(await counts(US), before, 'no action, no AuditRecord');
  t.end();
});

test("the page's reads never give the TIN", async (t) => {
  await save(US, {
    party: 'Bo Counsel',
    is1099Payee: true,
    form: 'MISC',
    box: '10',
    tin: TIN_A,
  });
  const json = (await invokeAgentTool(US, 'get_1099_totals', { year: 2026 }))
    .result as Any;
  const payee = [...json.reportable, ...json.belowThreshold].find(
    (p: Any) => p.party === 'Bo Counsel'
  );
  t.equal(payee?.tinLast4, '5678', 'the totals: its last four');
  noTin(t, JSON.stringify(json), 'the totals');
  const csv = (
    await invokeAgentTool(US, 'get_1099_totals', { year: 2026, format: 'csv' })
  ).result as Any;
  noTin(t, csv.csv, 'the CSV');
  const names = await call(US, 'GET', null, APPROVER_TOKEN, { parties: 'Bo' });
  t.deepEqual(names.payload.parties?.names, ['Bo Counsel'], 'the party names');
  noTin(t, JSON.stringify(names.payload), 'the settings read');
  t.end();
});

test('the owner only: a named approver, a viewer and the agent key are refused; the agent keeps its tool', async (t) => {
  const people: Record<string, string> = {};
  const co = {
    id: 'main',
    fyo: () => US,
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
        makeCredential(US, { kind, fullName }, owner as never)
      );
      people[kind] = made.token;
    }
    const before = await counts(US);
    const was = await stored(US, 'Ada Contractor');
    const got: unknown[] = [];
    // Verifier v1 S4: each with its own name, so a missing owner check
    // would let the approver's save through and the counts would show it
    // (with the owner's name, withOwnName refuses it first).
    for (const [token, approverId] of [
      [people.approver, 'Bookkeeper (synthetic)'],
      [people.viewer, 'Spouse (synthetic)'],
      [AGENT_TOKEN, owner.approverId],
    ]) {
      const r = await runInCompany(co, () =>
        call(
          US,
          'POST',
          {
            payee1099: {
              party: 'Ada Contractor',
              is1099Payee: true,
              form: 'NEC',
              box: '1a',
              tin: TIN_B,
            },
            ...owner,
            approverId,
          },
          token
        )
      );
      got.push(errOf(r)?.[0] ?? r.status);
      noTin(t, JSON.stringify(r.payload), 'the refusal');
    }
    t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
    t.deepEqual(await counts(US), before, 'nothing written');
    t.deepEqual(await stored(US, 'Ada Contractor'), was, 'the party as it was');
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }

  const tool = (
    await invokeAgentTool(US, 'set_party_1099', {
      idempotencyKey: 'n99-agent-keeps-its-tool',
      agentId: 'agent:synthetic',
      reason: 'the agent still marks payees (synthetic)',
      party: 'Ada Contractor',
      is1099Payee: true,
      form: 'NEC',
      box: '1a',
    })
  ).result as Any;
  t.deepEqual(
    [tool.changed, tool.after, tool.before.form1099],
    [
      true,
      { is1099Payee: true, form1099: 'NEC', box1099: '1a', tinLast4: null },
      'MISC',
    ],
    'set_party_1099 as before'
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
