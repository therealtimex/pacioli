/**
 * #143 (task set4): a US corporation's tax depreciation, saved by the owner
 * per tax year and read by Form 1120 (line 20) and Form 1120-S (line 14).
 *
 * - save, read back, per year, history kept, latest wins, cleared, 0.00 a
 *   figure; nothing changed records nothing; the approver action and the
 *   row share one id; GET settings lists the years;
 * - each refusal saves nothing; the owner only (a named approver, a viewer
 *   and the agent key are refused);
 * - the tools: argument > saved > none, `taxDepreciationFrom` says which;
 *   the same figures from the call and from what is saved (both forms);
 *   the CSV says which;
 * - the 1120-S AAA rolled from a year reads that year's saved figure, and
 *   says which year used which (lead, plan Q2);
 * - nothing signed: approvals stay current, the ledger doesn't move;
 * - a file made before the table: opening makes it.
 *
 * Synthetic companies only.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import { appSchemas } from 'schemas/schemas';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { ensureSCorpAccounts } from 'models/sCorp/accounts';
import { parseCalendarDate } from 'utils/dates';
import { form1120SYear, FORM_1120S_YEARS } from 'regional/forms/usForm1120S';
import { approvalHash, decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  savedTaxDepreciation,
  setTaxDepreciation,
  TAX_DEPRECIATION_FIGURE,
} from '../taxDepreciationFigures';
import { aaaFor } from '../tools/usForm1120S';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-tax-dep-143-0123456789';
const AGENT_TOKEN = 'test-agent-token-tax-dep-143-0123456789ab';
const auth = (token = APPROVER_TOKEN) => ({
  authorization: `Bearer ${token}`,
});
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the form page (synthetic)',
};
const A = 'Shareholder A (synthetic)';
const B = 'Shareholder B (synthetic)';
const opened: Fyo[] = [];
let seq = 0;
const k = (label: string) => `taxdep-${label}-${++seq}`;

test('setup: the tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

async function company(
  name: string,
  organizationType: string,
  opts: { country?: string; gated?: boolean } = {}
) {
  const fyo = opts.gated
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `${name} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: opts.country ?? 'United States',
    organizationType,
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function own(f: Fyo, name: string, parentAccount: string) {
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

/** A submitted journal entry: [account, debit, credit, party?]. */
async function post(
  f: Fyo,
  date: string,
  rows: [string, number, number, string?][],
  entryType = 'Journal Entry'
) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType,
    date: parseCalendarDate(date),
    userRemark: `synthetic ${date}`,
  });
  for (const [account, debit, credit, party] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
      ...(party ? { party } : {}),
    } as Any);
  await je.sync();
  await je.submit();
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
      headers: auth(token),
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (
  fyo: Fyo,
  taxDepreciation: Record<string, unknown>,
  token?: string
) => call(fyo, 'POST', { taxDepreciation, ...owner }, token);
/** A refusal: its code, reason and message, thrown or answered. */
const errOf = (r: { status: number; payload: Any }) => {
  const p = r.payload;
  const e =
    p.error instanceof Error
      ? (p.error as Any)
      : p.success === false
      ? { code: p.code, message: p.error, details: p.details }
      : null;
  return e
    ? [r.status, e.code, e.details?.reason ?? null, String(e.message)]
    : null;
};
const rows = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(TAX_DEPRECIATION_FIGURE, {
    fields: ['name', 'taxYear', 'amount', 'source', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const actions = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name', 'action'],
    filters: { action: 'set_tax_depreciation' },
  })) as Any[];

const form1120 = async (f: Fyo, taxDepreciation?: string, format?: string) =>
  (
    await invokeAgentTool(f, 'get_form_1120_summary', {
      taxYear: '2025',
      ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
      ...(format ? { format } : {}),
    })
  ).result as Any;
const form1120S = async (f: Fyo, taxDepreciation?: string, format?: string) =>
  (
    await invokeAgentTool(f, 'get_form_1120s_summary', {
      taxYear: '2025',
      ...(taxDepreciation === undefined ? {} : { taxDepreciation }),
      ...(format ? { format } : {}),
    })
  ).result as Any;

/** A summary's figures: every amount, none of the words. */
function amounts(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(amounts);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, x] of Object.entries(v as Record<string, unknown>)) {
      if (
        [
          'note',
          'why',
          'rule',
          'words',
          'statusNote',
          'taxDepreciationFrom',
          'source',
        ].includes(key)
      )
        continue;
      out[key] = amounts(x);
    }
    return out;
  }
  return v;
}

let C: Fyo; // a C corporation: books' depreciation 10,000
let S: Fyo; // an S corporation, 60/40: books' depreciation 10,000

test('setup: a C corporation and an S corporation with 10,000 of books’ depreciation in 2025', async (t) => {
  C = await company('Tax Dep C Inc', 'c-corp');
  await own(C, 'Depreciation Expense', 'Indirect Expenses');
  await post(
    C,
    '2025-01-01',
    [
      ['Cash', 100000, 0],
      ['Capital Stock', 0, 100000],
    ],
    'Opening Entry'
  );
  await post(C, '2025-02-01', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(C, '2025-12-31', [
    ['Depreciation Expense', 10000, 0],
    ['Accumulated Depreciation', 0, 10000],
  ]);

  S = await company('Tax Dep S Inc', 's-corp');
  await ensureSCorpAccounts(S);
  for (const p of [A, B])
    await S.doc
      .getNewDoc(ModelNameEnum.Party, { name: p, role: 'Both' })
      .sync();
  await own(S, 'Depreciation Expense', 'Indirect Expenses');
  await post(
    S,
    '2025-01-01',
    [
      ['Cash', 100000, 0],
      ['Capital Stock', 0, 100000],
    ],
    'Opening Entry'
  );
  for (const [party, shares] of [
    [A, 60],
    [B, 40],
  ] as [string, number][]) {
    const r = await call(S, 'POST', {
      shareholding: { kind: 'issued', date: '2025-01-01', party, shares },
      ...owner,
    });
    t.equal(r.status, 200, `${shares} shares to ${party}`);
  }
  const aaa = await call(S, 'POST', {
    sCorpOpeningAAA: { fiscalYear: '2025', amount: '0' },
    ...owner,
  });
  t.equal(aaa.status, 200, 'the AAA opens at 0');
  await post(S, '2025-02-01', [
    ['Cash', 20000, 0],
    ['Sales', 0, 20000],
  ]);
  await post(S, '2025-12-31', [
    ['Depreciation Expense', 10000, 0],
    ['Accumulated Depreciation', 0, 10000],
  ]);
  t.end();
});

test('nothing saved: GET settings lists no years; both forms read the books’ depreciation and say so', async (t) => {
  const c = await form1120(C);
  const s = await form1120S(S);
  t.deepEqual(
    [
      (await call(C, 'GET', null)).payload.settings.taxDepreciation,
      [c.taxDepreciation, c.taxDepreciationFrom],
      c.page1.find((l: Any) => l.line === '20').amount,
      [s.taxDepreciation, s.taxDepreciationFrom.from],
      s.page1.find((l: Any) => l.line === '14').amount,
    ],
    [
      { years: [] },
      [
        null,
        {
          from: 'none',
          saved: null,
          note: "Line 20 is the books' depreciation: no tax depreciation is passed or saved for 2025.",
        },
      ],
      '10000.00',
      [null, 'none'],
      '10000.00',
    ]
  );
  t.end();
});

test('the owner saves: one action, its row carries it; read back; the same again records nothing', async (t) => {
  const out = await save(C, {
    taxYear: '2025',
    amount: '7000',
    source: ' Form 4562, 2025, from our preparer ',
  });
  const r = (await rows(C))[0];
  const a = await actions(C);
  t.deepEqual(
    [
      out.status,
      out.payload.changed,
      out.payload.actionId === r.actionId,
      [r.taxYear, r.amount, r.source],
      a.map((x: Any) => x.name),
      out.payload.taxDepreciationRequest.words,
      out.payload.settings.taxDepreciation.years.map((y: Any) => [
        y.taxYear,
        y.amount,
        y.source,
        y.actionId,
      ]),
    ],
    [
      200,
      true,
      true,
      ['2025', '7000.00', 'Form 4562, 2025, from our preparer'],
      [r.actionId],
      `Saved: tax depreciation for 2025 is 7,000.00, from 'Form 4562, 2025, from our preparer' (it was none). Forms 1120 and 1120-S use it for line 20 and line 14. Recorded as ${r.actionId}.`,
      [['2025', '7000.00', 'Form 4562, 2025, from our preparer', r.actionId]],
    ],
    'saved, trimmed, as dollars and cents; one approver action, the row carries its id'
  );
  const same = await save(C, {
    taxYear: '2025',
    amount: '7000.00',
    source: 'Form 4562, 2025, from our preparer',
  });
  t.deepEqual(
    [
      same.payload.changed,
      same.payload.taxDepreciationRequest.words,
      (await rows(C)).length,
      (await actions(C)).length,
    ],
    [
      false,
      "Nothing changed: tax depreciation for 2025 is already 7,000.00, from 'Form 4562, 2025, from our preparer'.",
      1,
      1,
    ],
    'the same figure again: nothing recorded'
  );
  t.end();
});

test('the same figures from the call and from what is saved (Form 1120); the argument wins and the result says which', async (t) => {
  const given = await form1120(C, '7000.00');
  const saved = await form1120(C);
  t.deepEqual(amounts(saved), amounts(given), 'every amount the same');
  t.deepEqual(
    [
      saved.taxDepreciation,
      saved.taxDepreciationFrom.from,
      saved.taxDepreciationFrom.saved.amount,
      saved.taxDepreciationFrom.note,
      saved.page1.find((l: Any) => l.line === '20').note,
      given.taxDepreciationFrom.from,
    ],
    [
      '7000.00',
      'saved',
      '7000.00',
      "Line 20 uses the owner's saved tax depreciation for 2025, 7,000.00 (from 'Form 4562, 2025, from our preparer'). Pass taxDepreciation to read another figure; only the owner saves one.",
      'The tax figure saved (Form 4562): 7,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 5a.',
      'argument',
    ],
    'from the saved figure, said so'
  );
  // Verifier S3 1: no note says "given" for the owner's saved figure (M-1
  // 5a/8a, the tie's depreciation difference, the preparer's Form 4562).
  t.deepEqual(
    JSON.stringify(saved).match(/[^."]*\b(figure|depreciation) given\b[^."]*/g),
    null,
    'a saved figure is never called “given”'
  );
  t.ok(
    /figure given|depreciation given/.test(JSON.stringify(given)),
    'a figure passed still is'
  );
  const over = await form1120(C, '7500');
  t.deepEqual(
    [
      over.taxDepreciation,
      over.page1.find((l: Any) => l.line === '20').amount,
      over.taxDepreciationFrom,
    ],
    [
      '7500.00',
      '7500.00',
      {
        from: 'argument',
        saved: {
          amount: '7000.00',
          source: 'Form 4562, 2025, from our preparer',
          savedOn: over.taxDepreciationFrom.saved.savedOn,
          actionId: (await rows(C))[0].actionId,
        },
        note: "Line 20 uses the taxDepreciation passed, 7,500.00. The owner's saved figure for 2025 is 7,000.00.",
      },
    ],
    'an argument overrides it, and the saved figure is still named'
  );
  t.match(
    String(over.taxDepreciationFrom.saved.savedOn),
    /^\d{4}-\d{2}-\d{2}$/,
    'the day it was saved'
  );
  const csv = (await form1120(C, undefined, 'csv')).csv as string;
  t.equal(
    csv.split('\n').find((l) => l.startsWith('taxDepreciation,')),
    'taxDepreciation,7000.00,,"saved by the owner (Form 4562, 2025, from our preparer): line 20 is this figure; Schedule M-1 reconciles the books’"',
    'the CSV says the figure is the owner’s saved one'
  );
  t.end();
});

test('a later save wins, the history stays; per year; cleared; 0.00 is a figure', async (t) => {
  await save(C, {
    taxYear: '2025',
    amount: '6500',
    source: 'Form 4562 (amended)',
  });
  await save(C, {
    taxYear: '2026',
    amount: '1234.5',
    source: 'Form 4562, 2026',
  });
  t.deepEqual(
    [
      (await savedTaxDepreciation(C, 2025))?.amount,
      (await savedTaxDepreciation(C, 2026))?.amount,
      (await rows(C)).map((r: Any) => [r.taxYear, r.amount]),
      (await form1120(C)).taxDepreciation,
    ],
    [
      '6500.00',
      '1234.50',
      [
        ['2025', '7000.00'],
        ['2025', '6500.00'],
        ['2026', '1234.50'],
      ],
      '6500.00',
    ],
    'the latest per year; 2026 doesn’t move 2025'
  );
  const cleared = await save(C, { taxYear: '2026', amount: null });
  const again = await save(C, { taxYear: '2026', amount: '' });
  t.deepEqual(
    [
      cleared.payload.changed,
      cleared.payload.taxDepreciationRequest.words.replace(/APA-\S+/, 'APA'),
      await savedTaxDepreciation(C, 2026),
      again.payload.changed,
      again.payload.taxDepreciationRequest.words,
      (await rows(C)).length,
      (await call(C, 'GET', null)).payload.settings.taxDepreciation.years.map(
        (y: Any) => y.taxYear
      ),
    ],
    [
      true,
      "Cleared: tax depreciation for 2026 (it was 1,234.50). Line 20 of Form 1120 and line 14 of Form 1120-S use the books' depreciation. Recorded as APA",
      null,
      false,
      'Nothing changed: no tax depreciation is saved for 2026.',
      4,
      ['2025'],
    ],
    'cleared: back to none, the rows kept; clearing again records nothing'
  );
  await save(C, { taxYear: '2025', amount: '0', source: 'all on Form 1125-A' });
  const zero = await form1120(C);
  t.deepEqual(
    [
      zero.taxDepreciation,
      zero.taxDepreciationFrom.from,
      zero.page1.find((l: Any) => l.line === '20').amount,
    ],
    ['0.00', 'saved', '0.00'],
    '0.00 is a figure, not a clear'
  );
  await save(C, { taxYear: '2025', amount: '7000', source: 'Form 4562, 2025' });
  t.end();
});

test('refusals: each saves nothing', async (t) => {
  const P = await company('Tax Dep Partners LLC', 'partnership');
  const before = (await rows(C)).length;
  const got = [
    await save(C, { taxYear: '2024', amount: '1', source: 'x' }),
    await save(C, { taxYear: '25', amount: '1', source: 'x' }),
    await save(C, { taxYear: '2025', amount: '7,000', source: 'x' }),
    await save(C, { taxYear: '2025', amount: '-1', source: 'x' }),
    await save(C, { taxYear: '2025', amount: '1.234', source: 'x' }),
    await save(C, { taxYear: '2025', amount: '1', source: '  ' }),
    await save(C, { taxYear: '2025', amount: '1', source: 'x'.repeat(141) }),
    await save(P, { taxYear: '2025', amount: '1', source: 'x' }),
  ].map(errOf);
  t.deepEqual(
    got,
    [
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_BAD_YEAR',
        `taxDepreciation.taxYear: "2024" isn't a year Forms 1120 and 1120-S read: give it as YYYY, 2025 or later. Nothing was saved.`,
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_BAD_YEAR',
        `taxDepreciation.taxYear: "25" isn't a year Forms 1120 and 1120-S read: give it as YYYY, 2025 or later. Nothing was saved.`,
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_NOT_AN_AMOUNT',
        'taxDepreciation.amount: "7,000" is not an amount: give dollars and cents, 0 or more, for example 7000.00. Nothing was saved.',
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_NOT_AN_AMOUNT',
        'taxDepreciation.amount: "-1" is not an amount: give dollars and cents, 0 or more, for example 7000.00. Nothing was saved.',
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_NOT_AN_AMOUNT',
        'taxDepreciation.amount: "1.234" is not an amount: give dollars and cents, 0 or more, for example 7000.00. Nothing was saved.',
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_NO_SOURCE',
        "taxDepreciation.source: Say where the figure comes from, for example 'Form 4562, 2025'. Nothing was saved.",
      ],
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_SOURCE_TOO_LONG',
        'taxDepreciation.source: Keep where it comes from to 140 characters. Nothing was saved.',
      ],
      [
        422,
        'BUSINESS_RULE_VIOLATION',
        'TAX_DEPRECIATION_NOT_A_CORPORATION',
        "On 31 Dec 2025 this company is a Partnership or multi-member LLC, not a C corporation or an S corporation, so Forms 1120 and 1120-S don't apply. Nothing was saved.",
      ],
    ],
    'each refused in words'
  );
  t.deepEqual(
    [(await rows(C)).length, (await rows(P)).length],
    [before, 0],
    'nothing saved'
  );
  t.deepEqual(
    (await call(P, 'GET', null)).payload.settings.taxDepreciation,
    undefined,
    'a partnership with nothing saved: no settings block'
  );
  t.end();
});

test('outside the US: refused, and no settings block', async (t) => {
  const V = await company('Cong ty 143', 'tt133', { country: 'Vietnam' });
  t.deepEqual(
    [
      errOf(await save(V, { taxYear: '2025', amount: '1', source: 'x' })),
      (await call(V, 'GET', null)).payload.settings.taxDepreciation,
    ],
    [
      [
        400,
        'VALIDATION_ERROR',
        'TAX_DEPRECIATION_NOT_US',
        'taxDepreciation: Tax depreciation for Forms 1120 and 1120-S is saved for a US company only. Nothing was saved.',
      ],
      undefined,
    ]
  );
  t.end();
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  const company = {
    id: 'main',
    fyo: () => C,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  try {
    for (const [kind, fullName] of [
      ['approver', 'Controller (synthetic)'],
      ['viewer', 'Board member (synthetic)'],
    ] as const) {
      const made = await runInCompany(company, () =>
        makeCredential(C, { kind, fullName }, {
          approverId: owner.approverId,
          approverKind: 'human',
          reason: owner.reason,
        } as never)
      );
      people[kind] = made.token;
    }
    const before = (await rows(C)).length;
    const got: unknown[] = [];
    for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
      const r = await runInCompany(company, () =>
        save(C, { taxYear: '2025', amount: '1', source: 'x' }, token)
      );
      got.push(errOf(r)?.[1] ?? r.status);
    }
    t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
    t.equal((await rows(C)).length, before, 'nothing saved');
  } finally {
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  t.end();
});

test('Form 1120-S: the same figures from the call and from what is saved; line 22, K-1 box 1 and the AAA follow', async (t) => {
  const books = await form1120S(S);
  await save(S, {
    taxYear: '2025',
    amount: '4000',
    source: 'Form 4562 line 22',
  });
  const given = await form1120S(S, '4000.00');
  const saved = await form1120S(S);
  t.deepEqual(amounts(saved), amounts(given), 'every amount the same');
  const l = (r: Any, line: string) =>
    r.page1.find((x: Any) => x.line === line).amount;
  const box1 = (r: Any) =>
    r.k1.map((x: Any) => x.boxes.find((b: Any) => b.box === '1')?.amount);
  t.deepEqual(
    [
      [l(books, '14'), l(books, '22'), box1(books)],
      [l(saved, '14'), l(saved, '22'), box1(saved)],
      saved.scheduleM2.lines.find((x: Any) => x.line === '8').aaa,
      saved.taxDepreciationFrom.from,
      saved.page1.find((x: Any) => x.line === '14').source,
      saved.page1.find((x: Any) => x.line === '14').note,
    ],
    [
      ['10000.00', '10000.00', ['6000.00', '4000.00']],
      ['4000.00', '16000.00', ['9600.00', '6400.00']],
      '16000.00',
      'saved',
      'saved',
      'The tax figure saved (Form 4562): 4,000.00. The books’ depreciation, 10,000.00, is reconciled on Schedule M-1, line 3a.',
    ],
    'line 14 is the saved 4,000: line 22 16,000, split 60/40; the AAA ends at 16,000'
  );
  t.deepEqual(
    JSON.stringify(saved).match(/[^."]*\b(figure|depreciation) given\b[^."]*/g),
    null,
    '1120-S: a saved figure is never called “given” (verifier S3 1)'
  );
  const csv = (await form1120S(S, undefined, 'csv')).csv as string;
  t.equal(
    csv.split('\n').find((l) => l.startsWith('taxDepreciation,')),
    'taxDepreciation,4000.00,,saved by the owner (Form 4562 line 22): line 14 is this figure; Schedule M-1 reconciles the books’',
    'the CSV says so'
  );
  t.end();
});

/** The 2025 table under another year: the roll-forward's pin only. */
const withYear = (year: number) => [
  ...FORM_1120S_YEARS,
  { ...form1120SYear(2025)!, year },
];

test('the AAA rolled into 2026 reads 2025’s saved figure, and says which year used which (lead, plan Q2)', async (t) => {
  await save(S, { taxYear: '2025', amount: null });
  const books = await aaaFor(S, 2026, withYear(2026));
  await save(S, {
    taxYear: '2025',
    amount: '4000',
    source: 'Form 4562 line 22',
  });
  const saved = await aaaFor(S, 2026, withYear(2026));
  t.deepEqual(
    [
      [books.opening.by, books.opening.amount, books.opening.rolledFrom],
      [saved.opening.by, saved.opening.amount, saved.opening.rolledFrom],
    ],
    [
      [
        'rolled',
        1000000n,
        [{ taxYear: '2025', depreciation: { from: 'books', amount: null } }],
      ],
      [
        'rolled',
        1600000n,
        [
          {
            taxYear: '2025',
            depreciation: { from: 'saved', amount: '4000.00' },
          },
        ],
      ],
    ],
    'nothing saved: the books’ depreciation, as before (10,000); 2025’s saved 4,000: 2026 opens at 16,000'
  );
  t.deepEqual(
    [books.opening.note, saved.opening.note],
    [
      "Rolled forward: Pacioli's line 8 for the tax year 2025 (2025-01-01 to 2025-12-31). Its line 14 used the books' depreciation (no tax depreciation is saved for 2025).",
      "Rolled forward: Pacioli's line 8 for the tax year 2025 (2025-01-01 to 2025-12-31). Its line 14 used the tax depreciation saved for 2025, 4,000.00.",
    ],
    'the note says which'
  );
  t.end();
});

test('nothing signed: approvals stay current, drafts hash the same, the ledger doesn’t move', async (t) => {
  const G = await company('Tax Dep Gated Inc', 'c-corp', { gated: true });
  await own(G, 'Depreciation Expense', 'Indirect Expenses');
  const who = { agentId: 'taxdep-agent', reason: 'tax depreciation test' };
  const run = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(G, tool, input)).result as Any;
  const draft = async (date: string, amount: string) => {
    const je = await run('create_draft_journal_entry', {
      idempotencyKey: k('je'),
      ...who,
      date,
      lines: [
        { account: 'Depreciation Expense', debit: amount },
        { account: 'Accumulated Depreciation', credit: amount },
      ],
    });
    return {
      schemaName: 'JournalEntry',
      name: (je.name ?? je.draft?.name) as string,
    };
  };
  const pending = await draft('2025-11-01', '100');
  const approved = await draft('2025-11-02', '200');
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
    G,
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
    approvalHash(await G.doc.getDoc('JournalEntry', n), 'submit');
  const before = {
    p: await hash(pending.name),
    a: await hash(approved.name),
    ledger: await G.db.count('AccountingLedgerEntry'),
  };
  const out = await save(G, {
    taxYear: '2025',
    amount: '150',
    source: 'Form 4562',
  });
  t.equal(out.payload.taxDepreciationRequest.changed, true, 'saved');
  const shownP = await run('get_approval', { id: reqP.approval.id });
  const shownA = await run('get_approval', { id: reqA.approval.id });
  t.deepEqual(
    [
      [shownP.current, shownP.effectiveStatus],
      [shownA.current, shownA.effectiveStatus],
      await hash(pending.name),
      await hash(approved.name),
      await G.db.count('AccountingLedgerEntry'),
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
  t.end();
});

test('a file made before the table: reading it finds nothing; opening makes it, nothing else moves', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-set4-'));
  const file = path.join(dir, 'before-143.db');
  const options = {
    companyName: 'Before 143 Inc (synthetic)',
    bankName: 'Synthetic Bank',
    country: 'United States',
    organizationType: 'c-corp',
    fiscalYearStart: '2025-01-01',
    fiscalYearEnd: '2025-12-31',
  } as NewCompanyOptions;
  const list = appSchemas as { name: string }[];
  const kept = [...list];
  list.splice(
    0,
    list.length,
    ...kept.filter((x) => x.name !== TAX_DEPRECIATION_FIGURE)
  );
  let accounts = 0;
  try {
    const made = await openCompanyFyo(file, options);
    t.notOk(made.schemaMap[TAX_DEPRECIATION_FIGURE], 'made without the schema');
    t.equal(
      await savedTaxDepreciation(made, 2025),
      null,
      'read without the table: nothing saved'
    );
    accounts = await made.db.count('Account');
    await made.close();
  } finally {
    list.splice(0, list.length, ...kept);
  }
  const again = await openCompanyFyo(file);
  try {
    t.ok(
      again.schemaMap[TAX_DEPRECIATION_FIGURE],
      'reopened: the schema is there'
    );
    t.deepEqual(
      [
        await again.db.count(TAX_DEPRECIATION_FIGURE),
        await again.db.count('Account'),
      ],
      [0, accounts],
      'the table made, empty; the chart unchanged'
    );
  } finally {
    await again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('all or nothing (task w1216, us2 S4): a row that fails to save leaves no action and no row', async (t) => {
  // Called directly: the route's own transaction would hide a missing one.
  const before = [await rows(C), await actions(C)];
  const doc = C.doc as Any;
  const was = doc.getNewDoc;
  doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
    const d = was.call(this, schemaName, ...rest);
    if (schemaName === TAX_DEPRECIATION_FIGURE)
      d.sync = async () => {
        throw new Error('synthetic: the row fails');
      };
    return d;
  };
  let failed = '';
  try {
    await setTaxDepreciation(C, {
      taxYear: '2025',
      amount: '1234.56',
      source: 'Form 4562, 2025 (w1216 pin)',
      approverId: owner.approverId,
      approverKind: 'human',
      reason: owner.reason,
    });
  } catch (e) {
    failed = (e as Error).message;
  } finally {
    doc.getNewDoc = was;
  }
  t.match(failed, /the row fails/, 'the save failed');
  t.deepEqual(
    [await rows(C), await actions(C)],
    before,
    'no action and no row: what was saved stays'
  );
  t.end();
});

test('teardown', async (t) => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
