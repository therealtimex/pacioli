/**
 * Issue 120, CIT slice 2b (task c2b): the owner's three account lists for
 * Singapore's Form C-S Part B, saved with POST /api/approvals/settings
 * `sgCitChoices` (agent-tools/sgCitChoices.ts) and read by
 * get_sg_form_cs_tax_adjustments when the call passes none.
 *
 * - saving: nothing saved; the owner saves (one action whose rows carry its
 *   id, read back, shown in GET settings); the same figures from saved
 *   lists as from arguments, and an argument beats a saved list; a save
 *   that changes nothing records nothing; a later save wins and the history
 *   stays; a list can be cleared; names kept trimmed, each once, in order;
 * - refusals: every refusal saves nothing; the owner only (a named
 *   approver, a viewer and the agent key are refused); a company outside
 *   Singapore is refused;
 * - safety: nothing is signed (drafts hash the same, the ledger doesn't
 *   move); a saved account deleted later refuses the read and names the
 *   saved list; a Singapore file made before the table opens, gets the
 *   table, and reads nothing saved.
 *
 * Company S rebuilds IRAS's worked example (as testSgFormCsTaxAdjustments120
 * does) in its year 1 Apr 2024 to 31 Mar 2025. All names, numbers and
 * figures are made up (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import regionalSchemas from 'schemas/regional';
import {
  NewCompanyOptions,
  openCompanyFyo,
  resolveSetupWizardOptions,
} from 'server/core';
import { makeCredential } from 'server/credentials';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { approvalHash, decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { runInCompany } from '../companyContext';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  savedSgCitChoices,
  SG_CIT_CHOICE,
  sgCitChoiceSettings,
} from '../sgCitChoices';
import { sgFormCsTaxAdjustmentsOf } from '../tools/sgFormCsTaxAdjustments';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-sg-cit-choices-120-01';
const AGENT_TOKEN = 'test-agent-token-sg-cit-choices-120-0123';
const BANK = 'Sample Bank';
const FY2025 = '2025-03-31';
const TODAY = '2025-06-15';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the accountant’s lists for Form C-S (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;
const k = (label: string) => `sg-cit-ch-${label}-${++seq}`;

async function company(
  name: string,
  opts: { country?: string; gated?: boolean } = {}
) {
  const fyo = opts.gated
    ? getTestFyo({ postingGate: approvalsPostingGate })
    : getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: opts.country ?? 'Singapore',
    companyName: `${name} (synthetic)`,
    bankName: BANK,
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: FY2025,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function account(
  fyo: Fyo,
  name: string,
  parentAccount: string,
  rootType: 'Income' | 'Expense'
) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name,
      parentAccount,
      rootType,
      isGroup: false,
    })
    .sync();
}

/** A posted journal entry: [account, debit, credit]. */
async function journal(
  fyo: Fyo,
  date: string,
  rows: [string, number, number][]
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    accounts: rows.map(([account, debit, credit]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    })),
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
}

const call = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null,
  token = APPROVER_TOKEN,
  action: 'settings' | 'actions' = 'settings'
) =>
  handleApprovalsRequest(
    {
      method,
      action,
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${token}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (fyo: Fyo, sgCitChoices: unknown, token?: string) =>
  call(fyo, 'POST', { sgCitChoices, ...owner }, token);
/** A refusal: its code, message and details, thrown or answered. */
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const rows = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(SG_CIT_CHOICE, {
    fields: ['name', 'choice', 'value', 'approverId', 'reason', 'actionId'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
const actions = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['name'],
    filters: { action: 'set_sg_cit_choices' },
  })) as Any[];
/** Rows and actions: what a refusal must leave as it was. */
const counts = async (fyo: Fyo) => [
  (await rows(fyo)).length,
  (await actions(fyo)).length,
];

const adj = (fyo: Fyo, args: Record<string, unknown> = {}): Promise<Any> =>
  sgFormCsTaxAdjustmentsOf(
    { fyo, store: undefined } as Any,
    { fiscalYearEnd: FY2025, ...args },
    { today: TODAY }
  );
async function adjRefused(fyo: Fyo, args: Record<string, unknown> = {}) {
  try {
    await adj(fyo, args);
  } catch (e) {
    return e as Any;
  }
  return null;
}
const keyOf = (r: Any) => `${r.item}${r.sub ?? ''}`;
const toEnters = (r: Any) =>
  Object.fromEntries(r.items.map((i: Any) => [keyOf(i), i.toEnter]));
const codes = (r: Any) => r.warnings.map((w: Any) => w.code);
/** The answer without its `choices` block (the figures only). */
const figures = (r: Any) => {
  const { choices, ...rest } = r;
  void choices;
  return rest;
};

/** IRAS's example: the three lists and the stated items. */
const LISTS = {
  nonDeductibleAccounts: [
    'Let Property Expenses',
    'Fines and Penalties',
    'S-Plate Car Expenses',
  ],
  nonTaxableAccounts: ['Gain on Disposal of FA'],
  separateSourceAccounts: ['Other Income'],
};
const STATED = [
  { item: '6', amount: '0' },
  { item: '7', amount: '0' },
  { item: '8', amount: '0' },
  { item: '10', amount: '0' },
  { item: '11', amount: '2000' },
  { item: '12', amount: '3000' },
  { item: '13', amount: '1000' },
  { item: '14a', amount: '36000' },
  { item: '14b', amount: '5000' },
  { item: '16', amount: '0' },
  { item: '18', amount: '1250' },
  { item: '19a', amount: '600' },
  { item: '19b', amount: '0' },
];
const LIST_KEYS = Object.keys(LISTS) as (keyof typeof LISTS)[];

let S: Fyo;

test('setup: tokens; company S, IRAS’s example in its books', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  S = await company('Sample Lists Pte. Ltd.');
  await account(S, 'Gain on Disposal of FA', 'Indirect Income', 'Income');
  for (const name of [
    'Fines and Penalties',
    'S-Plate Car Expenses',
    'Let Property Expenses',
    'Spare Expense',
  ])
    await account(S, name, 'Expenses-Operating', 'Expense');
  await journal(S, '2024-05-10', [
    [BANK, 200000, 0],
    ['Sales Income', 0, 200000],
  ]);
  await journal(S, '2024-06-30', [
    [BANK, 6900, 0],
    ['Fixed Deposit Interest Earned', 0, 6900],
  ]);
  await journal(S, '2024-07-31', [
    [BANK, 36000, 0],
    ['Other Income', 0, 36000],
  ]);
  await journal(S, '2024-08-15', [
    [BANK, 1000, 0],
    ['Gain on Disposal of FA', 0, 1000],
  ]);
  await journal(S, '2024-09-30', [
    ['Cost of Goods Sold', 86270, 0],
    [BANK, 0, 86270],
  ]);
  await journal(S, '2024-10-31', [
    ['Let Property Expenses', 5000, 0],
    ['Fines and Penalties', 600, 0],
    ['S-Plate Car Expenses', 180, 0],
    [BANK, 0, 5780],
  ]);
  await journal(S, '2024-12-01', [
    ['Donations', 350, 0],
    [BANK, 0, 350],
  ]);
  await journal(S, FY2025, [
    ['Dep-Office Equipment', 1500, 0],
    ['AccDep-Equipment-Office', 0, 1500],
  ]);
  await journal(S, FY2025, [
    ['Tax Expenses 1', 3000, 0],
    ['Income Tax Payable', 0, 3000],
  ]);
  t.pass('set up');
  t.end();
});

let noneSaved: Any = null;
test('nothing saved: every list none; GET gives three empty lists; the read is as before', async (t) => {
  const r = await adj(S, { stated: STATED });
  noneSaved = r;
  t.deepEqual(
    LIST_KEYS.map((l) => r.choices[l]),
    LIST_KEYS.map(() => ({ value: null, from: 'none' }))
  );
  const w = r.warnings.find((x: Any) => x.code === 'NO_OWNER_CHOICES');
  t.ok(
    w?.message.startsWith(
      'None of the three account lists was given or saved by the owner, so items 2 to 4 use the defaults only.'
    ) &&
      w?.message.endsWith(
        'Ask the owner which accounts hold them: the owner can save the lists, or you can name them in the call.'
      ),
    w?.message
  );
  t.deepEqual(w?.lists, LIST_KEYS);
  const got = await call(S, 'GET', null);
  t.deepEqual(got.payload.settings.sgCitChoices, {
    nonDeductibleAccounts: [],
    nonTaxableAccounts: [],
    separateSourceAccounts: [],
  });
  t.deepEqual(await savedSgCitChoices(S), {
    nonDeductibleAccounts: null,
    nonTaxableAccounts: null,
    separateSourceAccounts: null,
  });
  t.end();
});

let firstAction = '';
test('the owner saves: one action, its rows carry it; read back; shown in GET settings', async (t) => {
  const out = await save(S, LISTS);
  t.equal(out.status, 200, String(errOf(out)?.message ?? ''));
  const req = out.payload.sgCitChoicesRequest;
  t.equal(req.changed, true);
  t.ok(/^APA-\d+$/.test(req.actionId), req.actionId);
  firstAction = req.actionId;
  t.deepEqual(
    [out.payload.changed, out.payload.actionId, out.payload.actionIds],
    [true, req.actionId, [req.actionId]],
    'the route counts it'
  );
  t.equal(
    req.words,
    `Saved for Form C-S Part B: the non-deductible accounts are "Let Property Expenses", "Fines and Penalties", "S-Plate Car Expenses" (they were none); the non-taxable accounts are "Gain on Disposal of FA" (they were none); the separate-source accounts are "Other Income" (they were none). Recorded as ${req.actionId}.`
  );
  t.deepEqual(req.saved, LISTS);
  const all = await rows(S);
  t.deepEqual(
    all.map((r) => [r.choice, JSON.parse(r.value), r.actionId, r.approverId]),
    LIST_KEYS.map((l) => [l, LISTS[l], req.actionId, owner.approverId]),
    'one row per list, a JSON list, each carrying the action'
  );
  const log = await call(S, 'GET', null, APPROVER_TOKEN, 'actions');
  const act = (log.payload.actions as Any[]).find((a) => a.id === req.actionId);
  t.deepEqual(
    [
      act?.action,
      act?.reason,
      act?.detail?.changed?.nonTaxableAccounts,
      Object.keys(act?.detail?.changed ?? {}),
    ],
    [
      'set_sg_cit_choices',
      owner.reason,
      { before: [], after: ['Gain on Disposal of FA'] },
      LIST_KEYS,
    ],
    'the approver action records what changed'
  );
  t.deepEqual(
    (await call(S, 'GET', null)).payload.settings.sgCitChoices,
    LISTS,
    'GET settings shows them'
  );
  t.end();
});

test('the same figures from saved lists as from arguments; an argument beats a saved list', async (t) => {
  const bySaved = await adj(S, { stated: STATED });
  const byArgs = await adj(S, { ...LISTS, stated: STATED });
  t.deepEqual(
    figures(bySaved),
    figures(byArgs),
    'every item, warning, default'
  );
  t.deepEqual(
    [
      toEnters(bySaved)['2'],
      toEnters(bySaved)['3'],
      toEnters(bySaved)['4'],
      toEnters(bySaved)['9'],
      toEnters(bySaved)['17'],
      toEnters(bySaved)['20'],
      bySaved.complete,
    ],
    ['42900', '1000', '7630', '113730', '145630', '143780', true],
    'IRAS’s example from the saved lists'
  );
  t.notDeepEqual(
    toEnters(bySaved)['5'],
    toEnters(noneSaved)['5'],
    'the saved lists are read'
  );
  t.notOk(codes(bySaved).includes('NO_OWNER_CHOICES'));
  for (const l of LIST_KEYS) {
    t.deepEqual(
      [
        bySaved.choices[l].value,
        bySaved.choices[l].from,
        bySaved.choices[l].actionId,
      ],
      [LISTS[l], 'saved', firstAction],
      `${l}: saved, with its action`
    );
    t.ok(/^\d{4}-\d{2}-\d{2}$/.test(bySaved.choices[l].savedOn), 'savedOn');
    t.equal(byArgs.choices[l].from, 'argument');
  }
  // [] given beats the saved list: the gain is taxable for this answer.
  const over = await adj(S, { nonTaxableAccounts: [], stated: STATED });
  t.deepEqual(
    [
      over.choices.nonTaxableAccounts,
      over.choices.nonDeductibleAccounts.from,
      toEnters(over)['3'],
      toEnters(over)['5'],
    ],
    [{ value: [], from: 'argument' }, 'saved', '0', '114730'],
    'the argument wins for its list only'
  );
  const w = over.warnings.find((x: Any) => x.code === 'NO_OWNER_CHOICES');
  t.equal(w, undefined, '[] is an answer, not none');
  // A list passed that shares an account with a saved one is refused, and
  // the refusal names the saved list.
  const clash = await adjRefused(S, {
    separateSourceAccounts: ['Gain on Disposal of FA'],
  });
  t.deepEqual(
    [clash?.code, clash?.details?.field, clash?.details?.savedChoice],
    ['VALIDATION_ERROR', 'separateSourceAccounts[0]', 'nonTaxableAccounts']
  );
  t.equal(
    clash?.message,
    'separateSourceAccounts[0]: "Gain on Disposal of FA" is also in the non-taxable accounts (as "Gain on Disposal of FA"): an account can be in one list only. Take it out of one of them. This is the owner\'s saved list of non-taxable accounts: pass nonTaxableAccounts to use another list for this answer, or ask the owner to save a new one.'
  );
  t.ok(
    await adj(S, {
      nonTaxableAccounts: [],
      separateSourceAccounts: ['Gain on Disposal of FA'],
    }),
    'passing both lists answers'
  );
  t.end();
});

test('nothing changed records nothing; a later save wins, the history stays; cleared by null and by []', async (t) => {
  const [rowsBefore, actsBefore] = await counts(S);
  const same = await save(S, {
    nonTaxableAccounts: [' Gain on Disposal of FA '],
  });
  t.deepEqual(
    [
      same.payload.sgCitChoicesRequest.changed,
      same.payload.sgCitChoicesRequest.actionId,
      same.payload.sgCitChoicesRequest.words,
      same.payload.changed,
      same.payload.actionIds,
      await counts(S),
    ],
    [
      false,
      null,
      'Nothing changed: these are already the saved account lists.',
      false,
      [],
      [rowsBefore, actsBefore],
    ]
  );
  const later = await save(S, {
    separateSourceAccounts: ['Rental Income Sample'],
  });
  t.equal(errOf(later)?.code, 'NOT_FOUND', 'an unknown name is refused');
  await account(S, 'Rental Income Sample', 'Indirect Income', 'Income');
  const ok = await save(S, {
    separateSourceAccounts: ['Other Income', 'Rental Income Sample'],
  });
  const req = ok.payload.sgCitChoicesRequest;
  t.equal(
    req.words,
    `Saved for Form C-S Part B: the separate-source accounts are "Other Income", "Rental Income Sample" (they were "Other Income"). Recorded as ${req.actionId}.`
  );
  t.deepEqual(
    [
      (await savedSgCitChoices(S)).separateSourceAccounts?.value,
      (await savedSgCitChoices(S)).nonDeductibleAccounts?.value,
      await counts(S),
    ],
    [
      ['Other Income', 'Rental Income Sample'],
      LISTS.nonDeductibleAccounts,
      [rowsBefore + 1, actsBefore + 1],
    ],
    'latest wins; only the list given changed; one row and one action more'
  );
  const cleared = await save(S, {
    separateSourceAccounts: null,
    nonTaxableAccounts: [],
  });
  const c = cleared.payload.sgCitChoicesRequest;
  t.equal(
    c.words,
    `Saved for Form C-S Part B: the non-taxable accounts are none (they were "Gain on Disposal of FA"); the separate-source accounts are none (they were "Other Income", "Rental Income Sample"). Recorded as ${c.actionId}.`
  );
  t.deepEqual(c.saved, {
    nonDeductibleAccounts: LISTS.nonDeductibleAccounts,
    nonTaxableAccounts: null,
    separateSourceAccounts: null,
  });
  const r = await adj(S, { stated: STATED });
  t.deepEqual(
    LIST_KEYS.map((l) => r.choices[l].from),
    ['saved', 'none', 'none'],
    'cleared: none again'
  );
  t.deepEqual(
    r.warnings.find((x: Any) => x.code === 'NO_OWNER_CHOICES')?.lists,
    ['nonTaxableAccounts', 'separateSourceAccounts']
  );
  t.ok(
    /^The list of non-taxable accounts or separate-source accounts wasn't given or saved by the owner/.test(
      r.warnings.find((x: Any) => x.code === 'NO_OWNER_CHOICES')?.message
    )
  );
  const history = await rows(S);
  t.deepEqual(
    history
      .filter((x) => x.choice === 'separateSourceAccounts')
      .map((x) => x.value),
    ['["Other Income"]', '["Other Income","Rental Income Sample"]', ''],
    'the history stays; a cleared list is an empty row'
  );
  t.deepEqual((await call(S, 'GET', null)).payload.settings.sgCitChoices, {
    nonDeductibleAccounts: LISTS.nonDeductibleAccounts,
    nonTaxableAccounts: [],
    separateSourceAccounts: [],
  });
  // Back to IRAS's lists for what follows.
  t.equal((await save(S, LISTS)).status, 200);
  t.end();
});

test('names kept trimmed, each once, in the owner’s order', async (t) => {
  const out = await save(S, {
    nonDeductibleAccounts: [
      '  S-Plate Car Expenses',
      'Fines and Penalties  ',
      'S-Plate Car Expenses',
      'Let Property Expenses',
    ],
  });
  t.deepEqual(
    out.payload.sgCitChoicesRequest.saved.nonDeductibleAccounts,
    ['S-Plate Car Expenses', 'Fines and Penalties', 'Let Property Expenses'],
    'trimmed, once each, in order'
  );
  t.deepEqual(JSON.parse((await rows(S)).at(-1).value), [
    'S-Plate Car Expenses',
    'Fines and Penalties',
    'Let Property Expenses',
  ]);
  const again = await save(S, {
    nonDeductibleAccounts: [
      'S-Plate Car Expenses ',
      ' Fines and Penalties',
      'Let Property Expenses',
    ],
  });
  t.equal(
    again.payload.sgCitChoicesRequest.changed,
    false,
    'same names: nothing'
  );
  t.equal((await save(S, LISTS)).payload.sgCitChoicesRequest.changed, true);
  t.end();
});

test('refusals: each names its field and saves nothing', async (t) => {
  const before = await counts(S);
  const cases: [unknown, string, string, string][] = [
    [
      { nonDeductibleAccounts: ['Fines and Penalties', 'No Such Account'] },
      'NOT_FOUND',
      'sgCitChoices.nonDeductibleAccounts[1]',
      'sgCitChoices.nonDeductibleAccounts[1]: "No Such Account" isn\'t in this company\'s chart of accounts. Check the name in the chart (it must match exactly), or leave it out. Nothing was saved.',
    ],
    [
      { nonDeductibleAccounts: ['Sales Income'] },
      'VALIDATION_ERROR',
      'sgCitChoices.nonDeductibleAccounts[0]',
      'sgCitChoices.nonDeductibleAccounts[0]: "Sales Income" is an income account, and the non-deductible accounts are expense accounts. Name expense accounts only. Nothing was saved.',
    ],
    [
      { nonDeductibleAccounts: ['Tax Expenses'] },
      'VALIDATION_ERROR',
      'sgCitChoices.nonDeductibleAccounts[0]',
      'sgCitChoices.nonDeductibleAccounts[0]: "Tax Expenses" is Tax Expenses, which item 1 already adds back, so naming it here would count it twice. Name the other expense accounts that aren\'t deductible. Nothing was saved.',
    ],
    [
      { nonTaxableAccounts: ['Sales Income'] },
      'VALIDATION_ERROR',
      'sgCitChoices.nonTaxableAccounts[0]',
      'sgCitChoices.nonTaxableAccounts[0]: "Sales Income" is under Direct Income, the revenue from the company\'s trade, so it can\'t be non-taxable income here. Name the income accounts outside it. Nothing was saved.',
    ],
    [
      {
        nonTaxableAccounts: ['Other Income'],
        separateSourceAccounts: ['Other Income'],
      },
      'VALIDATION_ERROR',
      'sgCitChoices.separateSourceAccounts[0]',
      'sgCitChoices.separateSourceAccounts[0]: "Other Income" is also in the non-taxable accounts (as "Other Income"): an account can be in one list only. Take it out of one of them. Nothing was saved.',
    ],
    // Against a saved list not given: the words say which list is the
    // owner's saved one and which this save gives, and the way out of each.
    [
      { separateSourceAccounts: ['Gain on Disposal of FA'] },
      'VALIDATION_ERROR',
      'sgCitChoices.separateSourceAccounts[0]',
      'sgCitChoices.separateSourceAccounts[0]: "Gain on Disposal of FA" is in the owner\'s saved list of non-taxable accounts, and this save puts it in the separate-source accounts too: an account can be in one list only. Take it out of the separate-source accounts, or give nonTaxableAccounts in the same save without it. Nothing was saved.',
    ],
    // The same through a group given: the words name the group.
    [
      { nonTaxableAccounts: ['Indirect Income'] },
      'VALIDATION_ERROR',
      'sgCitChoices.separateSourceAccounts[0]',
      'sgCitChoices.separateSourceAccounts[0]: "Other Income" is in the owner\'s saved list of separate-source accounts, and this save puts it in the non-taxable accounts too (as "Indirect Income"): an account can be in one list only. Take "Indirect Income" out of the non-taxable accounts, or give separateSourceAccounts in the same save without it. Nothing was saved.',
    ],
    // One good list and one bad in the same save: the good isn't kept.
    [
      {
        nonDeductibleAccounts: ['Fines and Penalties'],
        nonTaxableAccounts: ['Fines and Penalties'],
      },
      'VALIDATION_ERROR',
      'sgCitChoices.nonTaxableAccounts[0]',
      'sgCitChoices.nonTaxableAccounts[0]: "Fines and Penalties" is an expense account, and the non-taxable accounts are income accounts. Name income accounts only. Nothing was saved.',
    ],
    [
      {},
      'VALIDATION_ERROR',
      'sgCitChoices',
      'sgCitChoices: Give nonDeductibleAccounts, nonTaxableAccounts or separateSourceAccounts: null or [] clears a list. Nothing was saved.',
    ],
  ];
  for (const [input, code, field, message] of cases) {
    const e = errOf(await save(S, input));
    t.deepEqual(
      [e?.code, e?.details?.field, e?.message],
      [code, field, message],
      JSON.stringify(input)
    );
  }
  // Shapes the route refuses before anything runs.
  for (const bad of [
    { nonDeductibleAccounts: 'Fines and Penalties' },
    { nonDeductibleAccounts: Array(51).fill('Fines and Penalties') },
    { nonDeductibleAccounts: ['x'.repeat(201)] },
  ])
    t.equal(
      errOf(await save(S, bad))?.code,
      'VALIDATION_ERROR',
      'a bad shape is refused'
    );
  t.deepEqual(await counts(S), before, 'no row and no action written');
  t.deepEqual((await savedSgCitChoices(S)).nonTaxableAccounts?.value, [
    'Gain on Disposal of FA',
  ]);
  // Giving both lists in one save moves the account.
  const moved = await save(S, {
    nonTaxableAccounts: [],
    separateSourceAccounts: ['Other Income', 'Gain on Disposal of FA'],
  });
  t.equal(moved.payload.sgCitChoicesRequest.changed, true, 'moved in one save');
  t.equal((await save(S, LISTS)).status, 200, 'back');
  t.end();
});

test('the owner only: a named approver, a viewer and the agent key are refused', async (t) => {
  const people: Record<string, string> = {};
  for (const [kind, fullName] of [
    ['approver', 'Finance Manager (synthetic)'],
    ['viewer', 'Board Member (synthetic)'],
  ] as const) {
    const made = await makeCredential(S, { kind, fullName }, {
      approverId: owner.approverId,
      approverKind: 'human',
      reason: owner.reason,
    } as never);
    people[kind] = made.token;
  }
  const before = await counts(S);
  const got: unknown[] = [];
  const co = {
    id: 'main',
    fyo: () => S,
    approverToken: () => APPROVER_TOKEN,
    agentToken: () => AGENT_TOKEN,
  };
  for (const token of [people.approver, people.viewer, AGENT_TOKEN]) {
    const r = await runInCompany(co, () =>
      save(S, { nonDeductibleAccounts: [] }, token)
    );
    got.push(errOf(r)?.code ?? r.status);
  }
  t.deepEqual(got, ['OWNER_ONLY', 'VIEWER_NOT_ALLOWED', 'FORBIDDEN']);
  t.deepEqual(await counts(S), before, 'nothing saved');
  t.end();
});

test('a company outside Singapore is refused; its settings have no lists', async (t) => {
  for (const country of ['Vietnam', 'United States']) {
    const f = await company(`Lists Elsewhere ${country}`, { country });
    const e = errOf(await save(f, { nonDeductibleAccounts: [] }));
    t.deepEqual(
      [e?.code, e?.details?.field, e?.message],
      [
        'VALIDATION_ERROR',
        'sgCitChoices',
        'sgCitChoices: The Form C-S account lists are saved for a Singapore company only. Nothing was saved.',
      ],
      country
    );
    t.notOk(f.schemaMap[SG_CIT_CHOICE], `${country}: no table`);
    const got = await call(f, 'GET', null);
    t.equal(got.status, 200);
    t.notOk('sgCitChoices' in got.payload.settings, `${country}: no lists`);
    t.equal(
      (
        (await f.db.getAllRaw('ApproverAction', {
          fields: ['name'],
          filters: { action: 'set_sg_cit_choices' },
        })) as unknown[]
      ).length,
      0,
      'no action'
    );
  }
  t.end();
});

test('nothing signed: approvals stay current, drafts hash the same, the ledger doesn’t move', async (t) => {
  const G = await company('Lists Gated Pte. Ltd.', { gated: true });
  await account(G, 'Fines and Penalties', 'Expenses-Operating', 'Expense');
  const who = { agentId: 'sg-cit-lists-agent', reason: 'lists test' };
  const run = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(G, tool, input)).result as Any;
  const draft = async (date: string, amount: string) => {
    const je = await run('create_draft_journal_entry', {
      idempotencyKey: k('je'),
      ...who,
      date,
      lines: [
        { account: 'Fines and Penalties', debit: amount },
        { account: BANK, credit: amount },
      ],
    });
    return {
      schemaName: 'JournalEntry',
      name: (je.name ?? je.draft?.name) as string,
    };
  };
  const pending = await draft('2024-11-01', '100');
  const approved = await draft('2024-11-02', '200');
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
  const out = await save(G, { nonDeductibleAccounts: ['Fines and Penalties'] });
  t.equal(out.payload.sgCitChoicesRequest.changed, true, 'saved');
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

test('a saved account deleted later: the read refuses and names the saved list; so does a save of another list', async (t) => {
  t.equal(
    (
      await save(S, {
        nonDeductibleAccounts: [
          ...LISTS.nonDeductibleAccounts,
          'Spare Expense',
        ],
      })
    ).status,
    200
  );
  await (await S.doc.getDoc(ModelNameEnum.Account, 'Spare Expense')).delete();
  const e = await adjRefused(S, { stated: STATED });
  t.deepEqual(
    [e?.code, e?.details?.field, e?.details?.savedChoice],
    ['NOT_FOUND', 'nonDeductibleAccounts[3]', 'nonDeductibleAccounts'],
    'refused, never counted as 0'
  );
  t.equal(
    e?.message,
    "nonDeductibleAccounts[3]: \"Spare Expense\" isn't in this company's chart of accounts: it may have been renamed or removed since the owner saved the list. Nothing else was read. This is the owner's saved list of non-deductible accounts: pass nonDeductibleAccounts to use another list for this answer, or ask the owner to save a new one."
  );
  const passed = await adjRefused(S, {
    nonDeductibleAccounts: ['Spare Expense'],
  });
  t.deepEqual(
    [passed?.message, passed?.details?.savedChoice],
    [
      'nonDeductibleAccounts[0]: "Spare Expense" isn\'t in this company\'s chart of accounts. Check the name in the chart (it must match exactly), or leave it out. Nothing else was read.',
      undefined,
    ],
    'passed in the call: as 2a’s refusal, byte for byte'
  );
  t.ok(
    await adj(S, { nonDeductibleAccounts: LISTS.nonDeductibleAccounts }),
    'passing the list instead answers'
  );
  const before = await counts(S);
  const other = errOf(
    await save(S, { separateSourceAccounts: ['Other Income'] })
  );
  t.deepEqual(
    [other?.code, other?.details?.field, other?.details?.savedChoice],
    [
      'NOT_FOUND',
      'sgCitChoices.nonDeductibleAccounts[3]',
      'nonDeductibleAccounts',
    ]
  );
  t.equal(
    other?.message,
    "sgCitChoices.nonDeductibleAccounts[3]: \"Spare Expense\" isn't in this company's chart of accounts: it may have been renamed or removed since the owner saved the list. This is the owner's saved list of non-deductible accounts: give nonDeductibleAccounts in the same save to replace it. Nothing was saved."
  );
  t.deepEqual(await counts(S), before, 'nothing saved');
  const fixed = await save(S, {
    nonDeductibleAccounts: LISTS.nonDeductibleAccounts,
    separateSourceAccounts: ['Other Income'],
  });
  t.equal(
    fixed.payload.sgCitChoicesRequest.changed,
    true,
    'given together: saved'
  );
  t.ok(await adj(S, { stated: STATED }), 'read again');
  t.end();
});

test('a saved group named, and two saved lists that clash: the words of each refusal', async (t) => {
  // Issue 120. A save that clashes with a saved group names the group it
  // keeps. An account deleted and made again under a group another saved
  // list holds puts two saved lists at odds: the save and the read say so.
  const group = async (name: string) =>
    S.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: 'Indirect Income',
        rootType: 'Income',
        isGroup: true,
      })
      .sync();
  await group('Rent Group');
  await account(S, 'Rent Leaf', 'Rent Group', 'Income');
  await account(S, 'Rent Income X', 'Indirect Income', 'Income');
  const words = (e: Any) => [
    e?.code,
    e?.message,
    e?.details?.field,
    e?.details?.savedChoice,
    e?.details?.refusal,
    e?.details?.account,
    e?.details?.otherList,
  ];
  t.equal(
    (
      await save(S, {
        nonTaxableAccounts: ['Rent Group'],
        separateSourceAccounts: ['Other Income'],
      })
    ).status,
    200
  );
  let before = await counts(S);
  t.deepEqual(
    words(errOf(await save(S, { separateSourceAccounts: ['Rent Leaf'] }))),
    [
      'VALIDATION_ERROR',
      'sgCitChoices.separateSourceAccounts[0]: "Rent Leaf" is in the owner\'s saved list of non-taxable accounts (as "Rent Group"), and this save puts it in the separate-source accounts too: an account can be in one list only. Take it out of the separate-source accounts, or give nonTaxableAccounts in the same save without "Rent Group". Nothing was saved.',
      'sgCitChoices.separateSourceAccounts[0]',
      'nonTaxableAccounts',
      'twoLists',
      'Rent Leaf',
      'nonTaxableAccounts',
    ],
    'a leaf of the saved group: the group is named'
  );
  t.deepEqual(await counts(S), before, 'nothing saved');
  t.equal(
    (
      await save(S, {
        nonTaxableAccounts: ['Rent Group'],
        separateSourceAccounts: ['Rent Income X'],
      })
    ).status,
    200
  );
  await (await S.doc.getDoc(ModelNameEnum.Account, 'Rent Income X')).delete();
  await account(S, 'Rent Income X', 'Rent Group', 'Income');
  before = await counts(S);
  t.deepEqual(
    words(
      errOf(await save(S, { nonDeductibleAccounts: ['Fines and Penalties'] }))
    ),
    [
      'VALIDATION_ERROR',
      'sgCitChoices.separateSourceAccounts[0]: "Rent Income X" is also in the non-taxable accounts (as "Rent Group"): an account can be in one list only. Take it out of one of them. This is the owner\'s saved list of separate-source accounts: give separateSourceAccounts in the same save to replace it. Nothing was saved.',
      'sgCitChoices.separateSourceAccounts[0]',
      'separateSourceAccounts',
      'twoLists',
      'Rent Income X',
      'nonTaxableAccounts',
    ],
    'two saved lists clash, neither given: the save names one to give'
  );
  t.deepEqual(await counts(S), before, 'nothing saved');
  const read = await adjRefused(S);
  t.deepEqual(
    [
      read?.code,
      read?.message,
      read?.details?.field,
      read?.details?.savedChoice,
    ],
    [
      'VALIDATION_ERROR',
      'separateSourceAccounts[0]: "Rent Income X" is also in the non-taxable accounts (as "Rent Group"): an account can be in one list only. Take it out of one of them. This is the owner\'s saved list of separate-source accounts: pass separateSourceAccounts to use another list for this answer, or ask the owner to save a new one.',
      'separateSourceAccounts[0]',
      'separateSourceAccounts',
    ],
    'the read: the same words, with the way out for this answer'
  );
  t.equal((await save(S, LISTS)).status, 200, 'the lists put back');
  t.ok(await adj(S, { stated: STATED }), 'read again');
  t.end();
});

test('no internal names in the words returned', async (t) => {
  const texts = [
    (await save(S, { separateSourceAccounts: [] })).payload.sgCitChoicesRequest
      .words,
    (await adj(S)).choices.note,
    ...(await adj(S)).warnings.map((w: Any) => w.message),
  ];
  t.deepEqual(
    texts.filter((x) =>
      /\bslice\b|#\d|\blead\b|\bC\d+\b|\b[DL]\d+\b|SgCitChoice|sgCitChoices\b/.test(
        x
      )
    ),
    []
  );
  t.end();
});

test('a Singapore file made before the table: opening makes it, nothing else moves', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-c2b-'));
  const file = path.join(dir, 'before-sg-lists.db');
  const options = {
    companyName: 'Before Lists Pte. Ltd. (synthetic)',
    bankName: BANK,
    country: 'Singapore',
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: FY2025,
  } as NewCompanyOptions;
  const sg = (regionalSchemas as unknown as Record<string, { name: string }[]>)
    .sg;
  const kept = [...sg];
  sg.splice(0, sg.length, ...kept.filter((x) => x.name !== SG_CIT_CHOICE));
  let accounts = 0;
  try {
    const made = await openCompanyFyo(file, options);
    t.notOk(made.schemaMap[SG_CIT_CHOICE], 'made without the schema');
    t.deepEqual(
      await savedSgCitChoices(made),
      {
        nonDeductibleAccounts: null,
        nonTaxableAccounts: null,
        separateSourceAccounts: null,
      },
      'read without the table: nothing saved'
    );
    t.deepEqual(await sgCitChoiceSettings(made), {}, 'no lists to show');
    accounts = await made.db.count('Account');
    await made.close();
  } finally {
    sg.splice(0, sg.length, ...kept);
  }
  const again = await openCompanyFyo(file);
  try {
    t.ok(again.schemaMap[SG_CIT_CHOICE], 'reopened: the schema is there');
    t.deepEqual(
      [await again.db.count(SG_CIT_CHOICE), await again.db.count('Account')],
      [0, accounts],
      'the table made, empty; the chart unchanged'
    );
    t.deepEqual(await sgCitChoiceSettings(again), {
      sgCitChoices: {
        nonDeductibleAccounts: [],
        nonTaxableAccounts: [],
        separateSourceAccounts: [],
      },
      // task cs1: the day each was saved, beside the lists.
      sgCitChoicesSavedOn: {
        nonDeductibleAccounts: null,
        nonTaxableAccounts: null,
        separateSourceAccounts: null,
      },
    });
  } finally {
    await again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  t.end();
});

test('close the companies', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
