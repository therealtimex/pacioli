/**
 * Issue 120: get_sg_form_cs_tax_adjustments, Part B of Singapore's Form
 * C-S (agent-tools/tools/sgFormCsTaxAdjustments.ts), on synthetic Singapore
 * companies whose financial year runs 1 April to 31 March (stated first year
 * 2024-04-01..2025-03-31, so FY2025 is YA 2026 and FY2026 is YA 2027).
 *
 * Company A rebuilds the worked computation in IRAS's Explanatory Notes to
 * Form C-S (YA 2026), annex, in FY2025:
 * - Sales Income 200,000; Fixed Deposit Interest Earned 6,900; Other
 *   Income (rent) 36,000, named separate-source; Gain on Disposal of FA
 *   1,000, named non-taxable;
 * - Cost of Goods Sold 86,270; Dep-Office Equipment 1,500 and Donations
 *   350 (defaults); Let Property Expenses 5,000, Fines and Penalties 600
 *   and S-Plate Car Expenses 180, named non-deductible; Tax Expenses 1
 *   3,000. Profit 147,000, so item 1 is 150,000.
 * - Stated: 6 to 8 = 0, 10 = 0, 11 = 2,000, 12 = 3,000, 13 = 1,000, 14a =
 *   36,000, 14b = 5,000, 16 = 0, 18 = 1,250, 19a = 600, 19b = 0.
 * Expected: 2 = 42,900, 3 = 1,000, 4 = 7,630, 5 = 9 = 113,730, 14c =
 * 31,000, 15 = 6,900, 17 = 145,630, 20 = 143,780.
 *
 * Company B has the flags (grants, exchange differences, service charges,
 * revenue above $5 million, medical above 1%) and each depreciation route
 * in FY2025, with revenue at exactly $5 million and in yen (issue 120); in
 * FY2026 the floors and the rounding: interest reversed below 0, rent
 * expenses above the rent, and two half-dollar inputs whose whole
 * dollars add to a figure to enter a dollar above the rounded exact amount.
 *
 * Company C has a small loss (item 1 -0.50, entered as -1), then losses
 * brought forward above the income.
 *
 * All names, numbers and figures are made up.
 */
import { existsSync, readFileSync } from 'fs';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import {
  SG_CIT_DEFAULTS,
  SG_CIT_QUOTES,
  SG_FORM_CS_PART_B_LABELS,
} from '../sgCit';
import {
  getSgFormCsTaxAdjustmentsTool,
  sgFormCsTaxAdjustmentsOf,
} from '../tools/sgFormCsTaxAdjustments';
import { setSgCitChoices, SG_CIT_CHOICE } from '../sgCitChoices';
import { GST_F5_PREVIEW_NOTE } from '../tools/sgGstF5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const BANK = 'Sample Bank';
const FY2025 = '2025-03-31';
const FY2026 = '2026-03-31';
const JUNE_2025 = '2025-06-15';
const JUNE_2026 = '2026-06-15';
const KEYS = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  '11',
  '12',
  '13',
  '14a',
  '14b',
  '14c',
  '15',
  '16',
  '17',
  '18',
  '19a',
  '19b',
  '20',
];
const STATED_KEYS = [
  '6',
  '7',
  '8',
  '10',
  '11',
  '12',
  '13',
  '14a',
  '14b',
  '16',
  '18',
  '19a',
  '19b',
];

/** Slice 1's internal-name check, on every string returned. */
const INTERNAL_NAME =
  /\bslice \d|question [A-Z]\d|\bQ-IN-|\blead[’']s [A-Z]{1,2}\d|accountant answers [A-Z]\d|\bOQ\d|\b[DLPQS]\d{1,2}\b|\bC\d{1,2}\b|#\d|\bsweep\b|\bslice\b|\bplan-\d/;
/**
 * A key or label that would carry a tax figure. "rate" is matched except
 * in "separate" (item 2's label and the separate-source list).
 */
const TAX_WORD =
  /(?<!sepa)rate|exempt|rebate|payable|chargeable|tax ?due|17 ?%/i;

const answers: Any[] = [];
const refusals: AgentToolError[] = [];
let seq = 0;

async function company(name: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: name,
    bankName: BANK,
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: FY2025,
  });
  await setupInstance(':memory:', options, fyo);
  return fyo;
}

async function account(
  fyo: Fyo,
  name: string,
  parentAccount: string,
  rootType: 'Income' | 'Expense',
  accountType?: string
) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name,
      parentAccount,
      rootType,
      isGroup: false,
      ...(accountType ? { accountType } : {}),
    })
    .sync();
}

/** A journal entry: [account, debit, credit]; posted unless draft. */
async function journal(
  fyo: Fyo,
  date: string,
  rows: [string, number, number][],
  how: 'post' | 'cancel' = 'post'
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
  if (how === 'cancel') await doc.cancel();
  return doc;
}

async function adj(
  fyo: Fyo,
  args: Record<string, unknown>,
  today = JUNE_2025
): Promise<Any> {
  const r = await sgFormCsTaxAdjustmentsOf(
    { fyo, store: undefined } as Any,
    args,
    {
      today,
    }
  );
  answers.push(r);
  return r;
}

async function refused(
  fyo: Fyo,
  args: Record<string, unknown>,
  today = JUNE_2025
): Promise<AgentToolError> {
  try {
    await sgFormCsTaxAdjustmentsOf({ fyo, store: undefined } as Any, args, {
      today,
    });
  } catch (err) {
    if (err instanceof AgentToolError) {
      refusals.push(err);
      return err;
    }
    throw err;
  }
  throw new Error('get_sg_form_cs_tax_adjustments unexpectedly answered');
}

const keyOf = (r: Any) => `${r.item}${r.sub ?? ''}`;
const row = (r: Any, key: string) => r.items.find((i: Any) => keyOf(i) === key);
const exacts = (r: Any) =>
  Object.fromEntries(r.items.map((i: Any) => [keyOf(i), i.exact]));
const toEnters = (r: Any) =>
  Object.fromEntries(r.items.map((i: Any) => [keyOf(i), i.toEnter]));
const amounts = (rows: Any[] | undefined) =>
  Object.fromEntries(
    (rows ?? [])
      .filter((a) => a.amount !== '0.00')
      .map((a: Any) => [a.account, a.amount])
  );
const codes = (r: Any) => r.warnings.map((w: Any) => w.code);
const warning = (r: Any, code: string) =>
  r.warnings.find((w: Any) => w.code === code);
const defaultsOf = (r: Any) => r.defaults.map((d: Any) => d.question);

/** Every [path, key, value] in an answer; sources (IRAS's words) left out. */
function walk(
  x: unknown,
  at = '',
  out: [string, string, unknown][] = [],
  skipSources = false
): [string, string, unknown][] {
  if (Array.isArray(x))
    x.forEach((v, i) => walk(v, `${at}[${i}]`, out, skipSources));
  else if (x && typeof x === 'object') {
    for (const [key, v] of Object.entries(x)) {
      if (skipSources && key === 'source') continue;
      out.push([`${at}.${key}`, key, v]);
      walk(v, `${at}.${key}`, out, skipSources);
    }
  }
  return out;
}
const stringsOf = (x: unknown) =>
  walk(x).filter(([, , v]) => typeof v === 'string') as [
    string,
    string,
    string
  ][];

/** IRAS's example: the three lists and the stated items. */
const EXAMPLE_LISTS = {
  nonDeductibleAccounts: [
    'Let Property Expenses',
    'Fines and Penalties',
    'S-Plate Car Expenses',
  ],
  nonTaxableAccounts: ['Gain on Disposal of FA'],
  separateSourceAccounts: ['Other Income'],
};
const EXAMPLE_STATED = [
  { item: '6', amount: '0' },
  { item: '7', amount: '0' },
  { item: '8', amount: '0' },
  { item: '10', amount: '0' },
  { item: '11', amount: '2000', from: 'IRAS pre-fill on myTax' },
  { item: '12', amount: '3000.00', from: 'Capital allowance schedule' },
  { item: '13', amount: '1000' },
  { item: '14a', amount: '36000' },
  { item: '14b', amount: '5000' },
  { item: '16', amount: '0' },
  { item: '18', amount: '1250' },
  { item: '19a', amount: '600', from: 'View Donations' },
  { item: '19b', amount: '0' },
];
const EXAMPLE = { ...EXAMPLE_LISTS, stated: EXAMPLE_STATED };

let A: Fyo;
let B: Fyo;
let C: Fyo;

test('setup: company A, a Singapore company on its own chart, with the accounts the example needs', async (t) => {
  A = await company('Sample Holdings Pte. Ltd.');
  await account(A, 'Gain on Disposal of FA', 'Indirect Income', 'Income');
  for (const name of [
    'Fines and Penalties',
    'S-Plate Car Expenses',
    'Let Property Expenses',
  ])
    await account(A, name, 'Expenses-Operating', 'Expense');
  t.pass('set up');
  t.end();
});

test("refused: slice 1's six refusals, on this tool, with the reason and the preview line", async (t) => {
  const none = await refused(A, { fiscalYearEnd: FY2025 });
  t.deepEqual(
    [none.code, none.details?.reason, none.details?.preview],
    [
      'BUSINESS_RULE_VIOLATION',
      'SG_FORM_CS_NO_POSTED_ENTRIES',
      GST_F5_PREVIEW_NOTE,
    ]
  );
  t.notOk(/\b(is|was) dormant\b/.test(none.message), 'never called dormant');
  const notEnded = await refused(A, {}, '2025-01-15');
  t.deepEqual(
    [notEnded.details?.reason, notEnded.details?.currentYearEnd],
    ['SG_FORM_CS_NO_ENDED_YEAR', FY2025]
  );
  const notEnd = await refused(A, { fiscalYearEnd: '2024-12-31' });
  t.deepEqual(
    [notEnd.details?.reason, notEnd.details?.nearestYearEnd],
    ['SG_FORM_CS_NOT_A_YEAR_END', FY2025]
  );
  const early = await refused(A, { fiscalYearEnd: '2024-03-31' }, '2027-06-15');
  t.deepEqual(
    [early.details?.reason, early.details?.ya],
    ['SG_FORM_CS_YA_NOT_READ', 2025]
  );
  const settings = A.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    const err = await refused(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
    t.deepEqual(
      [err.details?.reason, err.details?.preview],
      ['SG_FORM_CS_NOT_SINGAPORE', GST_F5_PREVIEW_NOTE],
      'refused before any list or stated item is read'
    );
  } finally {
    settings.countryCode = country;
  }
  t.end();
});

test('company A FY2025: the books of IRAS’s example, and a cancelled entry that counts nowhere', async (t) => {
  await journal(A, '2024-05-10', [
    [BANK, 200000, 0],
    ['Sales Income', 0, 200000],
  ]);
  await journal(A, '2024-06-30', [
    [BANK, 6900, 0],
    ['Fixed Deposit Interest Earned', 0, 6900],
  ]);
  await journal(A, '2024-07-31', [
    [BANK, 36000, 0],
    ['Other Income', 0, 36000],
  ]);
  await journal(A, '2024-08-15', [
    [BANK, 1000, 0],
    ['Gain on Disposal of FA', 0, 1000],
  ]);
  await journal(A, '2024-09-30', [
    ['Cost of Goods Sold', 86270, 0],
    [BANK, 0, 86270],
  ]);
  await journal(A, '2024-10-31', [
    ['Let Property Expenses', 5000, 0],
    ['Fines and Penalties', 600, 0],
    ['S-Plate Car Expenses', 180, 0],
    [BANK, 0, 5780],
  ]);
  await journal(A, '2024-12-01', [
    ['Donations', 350, 0],
    [BANK, 0, 350],
  ]);
  await journal(A, FY2025, [
    ['Dep-Office Equipment', 1500, 0],
    ['AccDep-Equipment-Office', 0, 1500],
  ]);
  await journal(A, FY2025, [
    ['Tax Expenses 1', 3000, 0],
    ['Income Tax Payable', 0, 3000],
  ]);
  await journal(
    A,
    '2024-11-11',
    [
      ['Fines and Penalties', 99999, 0],
      [BANK, 0, 99999],
    ],
    'cancel'
  );
  t.pass('posted');
  t.end();
});

test("IRAS's worked example: items 1 to 20 to the dollar, complete", async (t) => {
  const r = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
  t.equal(r.preview, GST_F5_PREVIEW_NOTE);
  t.equal(r.form, 'Form C-S Part B: tax adjustments');
  t.deepEqual([r.ya.year, r.currency], [2026, 'SGD']);
  t.deepEqual(r.items.map(keyOf), KEYS, "IRAS's order, 14 and 19 as rows");
  t.deepEqual(
    r.items.map((i: Any) => i.label),
    KEYS.map((k) => SG_FORM_CS_PART_B_LABELS[k]),
    "IRAS's labels"
  );
  t.deepEqual(
    [row(r, '14a').item, row(r, '14a').sub, row(r, '20').sub],
    [14, 'a', undefined],
    'item stays a number; sub is a, b or c'
  );
  t.deepEqual(toEnters(r), {
    1: '150000',
    2: '42900',
    3: '1000',
    4: '7630',
    5: '113730',
    6: '0',
    7: '0',
    8: '0',
    9: '113730',
    10: '0',
    11: '2000',
    12: '3000',
    13: '1000',
    '14a': '36000',
    '14b': '5000',
    '14c': '31000',
    15: '6900',
    16: '0',
    17: '145630',
    18: '1250',
    '19a': '600',
    '19b': '0',
    20: '143780',
  });
  t.deepEqual(
    [row(r, '17').exact, row(r, '20').exact],
    ['145630.00', '143780.00'],
    'item 17 = 145,630 and item 20 = 143,780, as in IRAS’s annex'
  );
  t.equal(r.complete, true);
  t.deepEqual(r.stillNeeded, []);
  t.deepEqual(
    r.items
      .map((i: Any) => [keyOf(i), i.from])
      .filter(([, f]: Any) => f !== 'stated'),
    [
      ['1', 'books'],
      ['2', 'books'],
      ['3', 'books'],
      ['4', 'books'],
      ['5', 'computed'],
      ['9', 'computed'],
      ['14c', 'computed'],
      ['15', 'books'],
      ['17', 'computed'],
      ['20', 'computed'],
    ]
  );
  t.deepEqual(amounts(row(r, '2').accounts), {
    'Fixed Deposit Interest Earned': '6900.00',
    'Other Income': '36000.00',
  });
  t.deepEqual(amounts(row(r, '3').accounts), {
    'Gain on Disposal of FA': '1000.00',
  });
  t.deepEqual(amounts(row(r, '4').accounts), {
    'Dep-Office Equipment': '1500.00',
    Donations: '350.00',
    'Let Property Expenses': '5000.00',
    'Fines and Penalties': '600.00',
    'S-Plate Car Expenses': '180.00',
  });
  t.deepEqual(
    Object.fromEntries(
      row(r, '4')
        .accounts.filter((a: Any) => a.amount !== '0.00')
        .map((a: Any) => [a.account, a.why])
    ),
    {
      'Dep-Office Equipment': 'Under Depreciation (a default)',
      Donations: 'Donations (a default)',
      'Let Property Expenses': 'Named non-deductible',
      'Fines and Penalties': 'Named non-deductible',
      'S-Plate Car Expenses': 'Named non-deductible',
    },
    'each account says why it is there'
  );
  t.ok(
    row(r, '4').accounts.some(
      (a: Any) =>
        a.account === 'Loss on Disposal of FA' &&
        a.why === 'Loss on Disposal of FA (a default)'
    ),
    'the loss on disposal is read, 0 here'
  );
  t.deepEqual(
    [row(r, '11').statedFrom, row(r, '19a').statedFrom, row(r, '6').statedFrom],
    ['IRAS pre-fill on myTax', 'View Donations', undefined],
    '`from` is echoed back'
  );
  t.deepEqual(
    [row(r, '5').formula, row(r, '5').inputs],
    ['item 1 − item 2 − item 3 + item 4', ['1', '2', '3', '4']]
  );
  t.deepEqual(codes(r), [
    'TAX_EXPENSES_ADDED_BACK',
    'SEPARATE_SOURCE_COMES_BACK',
  ]);
  t.deepEqual(
    amounts(warning(r, 'SEPARATE_SOURCE_COMES_BACK').accounts),
    { 'Other Income': '36000.00' },
    'the rent in item 2 must come back in item 14a'
  );
  t.deepEqual(defaultsOf(r), ['CIT-2', 'CIT-3', 'CIT-14', 'CIT-18', 'CIT-21']);
  t.deepEqual(r.choices.nonDeductibleAccounts, {
    value: EXAMPLE_LISTS.nonDeductibleAccounts,
    from: 'argument',
  });
  t.deepEqual(
    [r.choices.nonTaxableAccounts.from, r.choices.separateSourceAccounts.from],
    ['argument', 'argument']
  );
  t.ok(
    // Slice 2b (task c2b): the owner saves the lists now; the agent can't.
    /owner’s saved one/.test(r.choices.note) &&
      /Only the owner saves the lists; the agent can’t/.test(r.choices.note),
    'the note says a list not passed is the owner’s saved one, and only the owner saves'
  );
  t.deepEqual(
    row(r, '20').label,
    'Total Income/ Losses (after Donations)',
    'item 20 carries only its form label'
  );
  t.deepEqual(
    row(r, '4').source.also[0].quotes,
    [
      'Donations made to both approved Institutions of Public Characters (IPCs) and non-IPCs are not tax deductible expenses and must be added back.',
    ],
    'the donations default quotes the annex'
  );
  // Items 21 to 23 are the carried-forward lines myTax works out (IRAS's
  // user guide for filing Form C-S, Part B), as item 20's source quotes.
  t.deepEqual(
    [
      r.notInThisAnswer.find((n: Any) => n.about === 'Items 21 to 23.')?.why,
      row(r, '20').source.also[0].quotes.slice(-3),
    ],
    [
      'IRAS’s user guide lists the unutilised capital allowances, losses and donations carried forward among the lines myTax computes; Pacioli doesn’t work them out.',
      [
        'Unutilised Capital Allowances carried forward',
        'Unutilised Losses carried forward',
        'Unutilised Donations carried forward',
      ],
    ],
    'items 21 to 23: myTax works them out'
  );
  t.end();
});

test("IRAS's worked example from the owner's saved lists: the same answer as by argument", async (t) => {
  const byArgument = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
  const who = {
    approverId: 'owner',
    approverKind: 'human' as const,
    reason: 'The accountant’s lists for Form C-S',
  };
  const save = await setSgCitChoices(A, { ...EXAMPLE_LISTS, ...who });
  t.ok(
    save.changed && /^APA-\d+$/.test(save.actionId ?? ''),
    'saved, one action'
  );
  try {
    const bySaved = await adj(A, {
      fiscalYearEnd: FY2025,
      stated: EXAMPLE_STATED,
    });
    t.deepEqual(
      bySaved.items,
      byArgument.items,
      'items 1 to 20, their accounts and words, as by argument'
    );
    t.deepEqual(
      [bySaved.complete, bySaved.warnings, bySaved.defaults],
      [byArgument.complete, byArgument.warnings, byArgument.defaults]
    );
    for (const l of Object.keys(
      EXAMPLE_LISTS
    ) as (keyof typeof EXAMPLE_LISTS)[])
      t.deepEqual(
        [
          bySaved.choices[l].value,
          bySaved.choices[l].from,
          bySaved.choices[l].actionId,
        ],
        [EXAMPLE_LISTS[l], 'saved', save.actionId],
        `${l}: the saved list, with its action`
      );
    t.ok(
      /^\d{4}-\d{2}-\d{2}$/.test(bySaved.choices.nonTaxableAccounts.savedOn),
      'savedOn is a day'
    );
  } finally {
    await setSgCitChoices(A, {
      nonDeductibleAccounts: null,
      nonTaxableAccounts: [],
      separateSourceAccounts: null,
      ...who,
    });
  }
  const after = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
  t.equal(
    after.choices.separateSourceAccounts.from,
    'argument',
    'cleared again'
  );
  t.end();
});

test('all or nothing (task w1216, us2 S4): a list that fails to save leaves no action and no list', async (t) => {
  // Called directly: the route's own transaction would hide a missing one.
  const listRows = async () =>
    (await A.db.getAllRaw(SG_CIT_CHOICE, {
      fields: ['name', 'choice', 'value', 'actionId'],
      orderBy: 'name',
    })) as Any[];
  const actionRows = async () =>
    (await A.db.getAllRaw('ApproverAction', {
      fields: ['name'],
      filters: { action: 'set_sg_cit_choices' },
    })) as Any[];
  const before = [await listRows(), await actionRows()];
  const doc = A.doc as Any;
  const was = doc.getNewDoc;
  let made = 0;
  doc.getNewDoc = function (schemaName: string, ...rest: unknown[]) {
    const d = was.call(this, schemaName, ...rest);
    if (schemaName === SG_CIT_CHOICE && ++made === 2)
      d.sync = async () => {
        throw new Error('synthetic: the second list fails');
      };
    return d;
  };
  let failed = '';
  try {
    await setSgCitChoices(A, {
      ...EXAMPLE_LISTS,
      approverId: 'owner',
      approverKind: 'human',
      reason: 'w1216 pin',
    });
  } catch (e) {
    failed = (e as Error).message;
  } finally {
    doc.getNewDoc = was;
  }
  t.match(failed, /the second list fails/, 'the save failed');
  t.ok(made >= 2, 'it reached the second list');
  t.deepEqual(
    [await listRows(), await actionRows()],
    before,
    'no action and no list: what was saved stays'
  );
  t.end();
});

test('nothing stated, nothing named: books and item 5 only; every other total null with what it misses', async (t) => {
  const r = await adj(A, { fiscalYearEnd: FY2025 });
  t.deepEqual(exacts(r), {
    1: '150000.00',
    2: '6900.00',
    3: '0.00',
    4: '1850.00',
    5: '144950.00',
    6: null,
    7: null,
    8: null,
    9: null,
    10: null,
    11: null,
    12: null,
    13: null,
    '14a': null,
    '14b': null,
    '14c': null,
    15: '6900.00',
    16: null,
    17: null,
    18: null,
    '19a': null,
    '19b': null,
    20: null,
  });
  t.deepEqual(
    r.items.filter((i: Any) => i.from === 'notFilled').map(keyOf),
    STATED_KEYS,
    'the 13 stated items are not filled'
  );
  t.deepEqual(
    ['9', '14c', '17', '20'].map((k) => row(r, k).missing),
    [
      ['6', '7', '8'],
      ['14a', '14b'],
      ['9', '10', '11', '12', '13', '14c', '16'],
      ['17', '18', '19a', '19b'],
    ],
    'each null total names the items it lacks'
  );
  t.equal(row(r, '3').from, 'books', 'item 3 is a books 0, said so');
  t.ok(/No account is named non-taxable/.test(row(r, '3').how));
  t.equal(r.complete, false);
  t.deepEqual(
    r.stillNeeded.map((n: Any) => `${n.item}${n.sub ?? ''}`),
    STATED_KEYS,
    '13 entries in stillNeeded'
  );
  const where = Object.fromEntries(
    r.stillNeeded.map((n: Any) => [`${n.item}${n.sub ?? ''}`, n.where])
  );
  for (const k of ['11', '13', '18', '19a'])
    t.ok(
      /IRAS’s pre-filled amount on myTax/.test(where[k]),
      `${k}: IRAS's pre-fill`
    );
  for (const k of ['10', '12'])
    t.ok(/capital allowance schedule/.test(where[k]), `${k}: the schedule`);
  for (const k of ['6', '7', '8', '14a', '14b', '16'])
    t.ok(/^The accountant/.test(where[k]), `${k}: the accountant`);
  t.ok(/View Donations/.test(where['19b']));
  t.deepEqual(codes(r), [
    'TAX_EXPENSES_ADDED_BACK',
    'OTHER_INCOME_TREATED_AS_TRADE',
    'NO_OWNER_CHOICES',
    'ITEMS_NOT_FILLED',
  ]);
  t.deepEqual(warning(r, 'NO_OWNER_CHOICES').lists, [
    'nonDeductibleAccounts',
    'nonTaxableAccounts',
    'separateSourceAccounts',
  ]);
  t.ok(
    /fines and penalties, private expenses, S-plate car expenses, and expenses that earn rent or interest/.test(
      warning(r, 'NO_OWNER_CHOICES').message
    ) &&
      /gains on disposing of fixed assets/.test(
        warning(r, 'NO_OWNER_CHOICES').message
      ),
    'it names what the defaults can’t see'
  );
  t.deepEqual(warning(r, 'ITEMS_NOT_FILLED').items, [
    ...STATED_KEYS.slice(0, 3),
    '9',
    ...STATED_KEYS.slice(3, 9),
    '14c',
    '16',
    '17',
    '18',
    '19a',
    '19b',
    '20',
  ]);
  t.deepEqual(
    [r.choices.nonDeductibleAccounts, r.choices.nonTaxableAccounts.from],
    [{ value: null, from: 'none' }, 'none']
  );
  t.deepEqual(defaultsOf(r), [
    'CIT-2',
    'CIT-3',
    'CIT-14',
    'CIT-18',
    'CIT-19',
    'CIT-21',
  ]);
  t.end();
});

test('partly stated: 6 to 8 at 0 give item 9 = item 5; item 17 stays null', async (t) => {
  const r = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE_LISTS,
    stated: [
      { item: '6', amount: '0' },
      { item: '7', amount: '0.00' },
      { item: '8', amount: '0' },
    ],
  });
  t.deepEqual(
    [row(r, '9').exact, row(r, '9').toEnter, row(r, '5').exact],
    ['113730.00', '113730', '113730.00']
  );
  t.deepEqual(
    [row(r, '6').from, row(r, '6').exact, row(r, '6').toEnter],
    ['stated', '0.00', '0'],
    '"0" counts as an answer'
  );
  t.deepEqual(
    [row(r, '17').exact, row(r, '17').missing],
    [null, ['10', '11', '12', '13', '14c', '16']]
  );
  t.equal(r.complete, false);
  t.end();
});

test('stated: a nonzero item 7 counts in item 9, from the whole dollars entered', async (t) => {
  const r = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE_LISTS,
    stated: [
      { item: '6', amount: '100' },
      { item: '7', amount: '250.50' },
      { item: '8', amount: '49.50' },
    ],
  });
  t.deepEqual(
    ['5', '6', '7', '8', '9'].map((k) => [row(r, k).exact, row(r, k).toEnter]),
    [
      ['113730.00', '113730'],
      ['100.00', '100'],
      ['250.50', '251'],
      ['49.50', '50'],
      ['113330.00', '113329'],
    ],
    'item 9: 113,730 less 100, 251 and 50 is 113,329 to enter; 113,330.00 to the cent'
  );
  t.equal(
    row(r, '9').how,
    'Item 5 less items 6, 7 and 8. The figure to enter is worked out from the whole dollars of the items it uses, as myTax works it out; rounded on its own, the exact amount would be 113330.',
    'how says the two differ'
  );
  t.end();
});

test('lists: a group takes its leaves, each account counts once, and the owner’s list beats a default', async (t) => {
  // A name passed with spaces around it is trimmed, then counted once.
  const byGroup = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE,
    nonDeductibleAccounts: [
      ' Let Property Expenses ',
      'Expenses-Operating',
      'Let Property Expenses',
      'Donations',
    ],
  });
  t.deepEqual(
    [row(byGroup, '4').exact, row(byGroup, '20').exact],
    ['7630.00', '143780.00'],
    'the group Expenses-Operating holds the three named; Donations named counts once'
  );
  const named = row(byGroup, '4').accounts.map((a: Any) => a.account);
  t.equal(new Set(named).size, named.length, 'each account once');
  t.deepEqual(
    row(byGroup, '4').accounts.find((a: Any) => a.account === 'Donations').why,
    'Named non-deductible',
    "the owner's list beats the default"
  );
  t.deepEqual(
    row(byGroup, '4').accounts.find(
      (a: Any) => a.account === 'Fines and Penalties'
    ).why,
    'Named non-deductible (under "Expenses-Operating")'
  );
  t.deepEqual(
    byGroup.choices.nonDeductibleAccounts.value,
    ['Let Property Expenses', 'Expenses-Operating', 'Donations'],
    'trimmed, each name once'
  );

  // An interest account named non-taxable moves from items 2 and 15 to 3.
  const moved = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE,
    nonTaxableAccounts: [
      'Gain on Disposal of FA',
      'Fixed Deposit Interest Earned',
    ],
  });
  t.deepEqual(
    [row(moved, '2').exact, row(moved, '3').exact, row(moved, '15').exact],
    ['36000.00', '7900.00', '0.00']
  );
  t.notOk(
    row(moved, '2').accounts.some(
      (a: Any) => a.account === 'Fixed Deposit Interest Earned'
    ),
    'out of item 2'
  );

  // A whole group named non-taxable: Indirect Income's leaves go to item 3.
  const indirect = await adj(A, {
    fiscalYearEnd: FY2025,
    nonTaxableAccounts: ['Indirect Income'],
    separateSourceAccounts: [],
    nonDeductibleAccounts: [],
  });
  t.deepEqual(
    [
      row(indirect, '2').exact,
      row(indirect, '3').exact,
      row(indirect, '15').exact,
    ],
    ['0.00', '43900.00', '0.00']
  );
  t.notOk(
    codes(indirect).includes('NO_OWNER_CHOICES'),
    '[] is an answer: none'
  );
  t.deepEqual(indirect.choices.separateSourceAccounts, {
    value: [],
    from: 'argument',
  });
  t.end();
});

test('lists: each refusal names the field and the way out', async (t) => {
  const field = async (args: Record<string, unknown>) => {
    const e = await refused(A, { fiscalYearEnd: FY2025, ...args });
    return [e.code, e.details?.field];
  };
  t.deepEqual(
    await field({
      nonDeductibleAccounts: ['Fines and Penalties', 'Parking Fines'],
    }),
    ['NOT_FOUND', 'nonDeductibleAccounts[1]'],
    'an account not in the chart'
  );
  t.deepEqual(
    await field({ nonDeductibleAccounts: ['Other Income'] }),
    ['VALIDATION_ERROR', 'nonDeductibleAccounts[0]'],
    'an income account named non-deductible'
  );
  t.deepEqual(
    await field({ nonTaxableAccounts: ['Donations'] }),
    ['VALIDATION_ERROR', 'nonTaxableAccounts[0]'],
    'an expense account named non-taxable'
  );
  for (const name of ['Tax Expenses 1', 'Tax Expenses', 'Expenses-Other']) {
    const e = await refused(A, {
      fiscalYearEnd: FY2025,
      nonDeductibleAccounts: [name],
    });
    t.deepEqual(
      [e.details?.field, /item 1 already adds back/.test(e.message)],
      ['nonDeductibleAccounts[0]', true],
      `${name} refused as non-deductible: it would count twice`
    );
  }
  for (const list of ['nonTaxableAccounts', 'separateSourceAccounts'])
    for (const name of ['Direct Income', 'Sales Income', 'Income']) {
      const e = await refused(A, { fiscalYearEnd: FY2025, [list]: [name] });
      t.deepEqual(
        [e.details?.field, /Direct Income/.test(e.message)],
        [`${list}[0]`, true],
        `${name} refused in ${list}`
      );
    }
  t.deepEqual(
    await field({
      nonTaxableAccounts: ['Other Income'],
      separateSourceAccounts: ['Other Income'],
    }),
    ['VALIDATION_ERROR', 'separateSourceAccounts[0]'],
    'an account in two lists'
  );
  const both = await refused(A, {
    fiscalYearEnd: FY2025,
    nonTaxableAccounts: ['Gain on Disposal of FA'],
    separateSourceAccounts: ['Indirect Income'],
  });
  t.ok(
    /takes in "Gain on Disposal of FA"/.test(both.message) &&
      /one list only/.test(both.message),
    'a group reaching an account in another list'
  );
  t.end();
});

test('stated: each refusal names the field; through the tool call too', async (t) => {
  const field = async (stated: unknown[]) => {
    const e = await refused(A, { fiscalYearEnd: FY2025, stated });
    return [e.code, e.details?.field];
  };
  for (const item of ['9', '15', '21', '14c'])
    t.deepEqual(
      await field([{ item, amount: '1' }]),
      ['VALIDATION_ERROR', 'stated[0].item'],
      `item ${item} can't be stated`
    );
  t.deepEqual(
    await field([
      { item: '11', amount: '1' },
      { item: '11', amount: '2' },
    ]),
    ['VALIDATION_ERROR', 'stated[1].item'],
    'an item given twice'
  );
  t.equal(
    (
      await refused(A, {
        fiscalYearEnd: FY2025,
        stated: [
          { item: '11', amount: '1' },
          { item: '11', amount: '2' },
        ],
      })
    ).message,
    'stated[1].item: item 11 is given twice (also at stated[0]). Give each item once.',
    'it names where the item was first given'
  );
  t.deepEqual(
    await field([{ item: '13', amount: '-5' }]),
    ['VALIDATION_ERROR', 'stated[0].amount'],
    'a negative amount'
  );
  t.deepEqual(
    await field([{ item: '13', amount: '12.345' }]),
    ['VALIDATION_ERROR', 'stated[0].amount'],
    'three decimals'
  );
  const said = async (amount: string) =>
    (
      await refused(A, {
        fiscalYearEnd: FY2025,
        stated: [{ item: '13', amount }],
      })
    ).message;
  t.ok(/is below 0\. Give the amount as 0 or more/.test(await said('-5')));
  t.ok(
    /has more than 2 decimals\. Give it to the cent/.test(await said('12.345'))
  );
  t.ok(/isn't an amount/.test(await said('12,000')));
  const via = async (input: Record<string, unknown>) => {
    try {
      await invokeAgentTool(A, 'get_sg_form_cs_tax_adjustments', input);
    } catch (e) {
      return [(e as AgentToolError).code, (e as AgentToolError).details?.field];
    }
    return ['answered'];
  };
  t.deepEqual(
    await via({ fiscalYearEnd: FY2025, stated: [{ item: '9', amount: '1' }] }),
    ['VALIDATION_ERROR', 'stated[0].item']
  );
  t.deepEqual(
    await via({
      fiscalYearEnd: FY2025,
      stated: [{ item: '12', amount: '1.005' }],
    }),
    ['VALIDATION_ERROR', 'stated[0].amount']
  );
  t.end();
});

test('set-off: amounts equal to the income before them give 0; a cent more gives null', async (t) => {
  // In IRAS's example the income before items 11 to 13 is 151,630 (item 9
  // 113,730 + item 14c 31,000 + item 15 6,900); items 11 and 12 are 5,000.
  const with13 = (amount: string) =>
    adj(A, {
      fiscalYearEnd: FY2025,
      ...EXAMPLE_LISTS,
      stated: EXAMPLE_STATED.map((s) =>
        s.item === '13' ? { item: '13', amount } : s
      ),
    });
  const equal = await with13('146630');
  t.deepEqual(
    [row(equal, '17').exact, row(equal, '17').toEnter],
    ['0.00', '0'],
    'all of the income set off: item 17 is 0'
  );
  t.deepEqual(
    equal.warnings
      .filter((w: Any) => w.code === 'SET_OFF_MORE_THAN_INCOME')
      .map((w: Any) => w.item),
    [20],
    'the warning is for item 20 only'
  );
  t.deepEqual(
    [row(equal, '20').exact, row(equal, '20').default],
    [null, 'CIT-20'],
    'the donations then exceed item 17'
  );
  const over = await with13('146630.01');
  t.deepEqual(
    [row(over, '17').exact, row(over, '17').default],
    [null, 'CIT-20']
  );
  t.equal(warning(over, 'SET_OFF_MORE_THAN_INCOME').item, 17);
  t.deepEqual(row(over, '20').missing, ['17'], 'item 20 names item 17');
  const donationsEqual = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE_LISTS,
    stated: EXAMPLE_STATED.map((s) =>
      s.item === '18' ? { item: '18', amount: '145030' } : s
    ),
  });
  t.deepEqual(
    [row(donationsEqual, '20').exact, row(donationsEqual, '20').toEnter],
    ['0.00', '0'],
    'donations equal to item 17: item 20 is 0'
  );
  t.end();
});

test('set-off: donations above item 17 leave item 20 null, with the warning (CIT-20)', async (t) => {
  const r = await adj(A, {
    fiscalYearEnd: FY2025,
    ...EXAMPLE_LISTS,
    stated: EXAMPLE_STATED.map((s) =>
      s.item === '18' ? { item: '18', amount: '200000' } : s
    ),
  });
  t.deepEqual(
    [row(r, '17').exact, row(r, '20').exact, row(r, '20').toEnter, r.complete],
    ['145630.00', null, null, false]
  );
  const w = warning(r, 'SET_OFF_MORE_THAN_INCOME');
  t.deepEqual(
    [w?.item, w?.setOff, w?.against, w?.question],
    [20, '200600.00', '145630.00', 'CIT-20']
  );
  t.ok(w?.message.includes(SG_CIT_QUOTES.unutilisedDonations));
  t.ok(defaultsOf(r).includes('CIT-20'));
  t.equal(row(r, '20').default, 'CIT-20');
  t.end();
});

test('a renamed default account counts 0 and is named in ACCOUNT_NOT_IN_CHART', async (t) => {
  const rn = (from: string, to: string) =>
    A.db.rename(ModelNameEnum.Account, from, to);
  await rn('Donations', 'Donations (old)');
  await rn('Interest Income', 'Interest (renamed)');
  try {
    const r = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
    t.deepEqual(
      [row(r, '2').exact, row(r, '4').exact, row(r, '15').exact],
      ['36000.00', '7280.00', '0.00'],
      'Donations and the interest count 0'
    );
    t.deepEqual(
      r.warnings
        .filter((w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART')
        .map((w: Any) => [w.item, w.account]),
      [
        [2, 'Interest Income'],
        [4, 'Donations'],
      ]
    );
  } finally {
    await rn('Interest (renamed)', 'Interest Income');
    await rn('Donations (old)', 'Donations');
  }
  t.equal(
    row(await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE }), '20').exact,
    '143780.00',
    'back'
  );
  t.end();
});

test('Direct Income renamed: the revenue check says revenue reads 0, on books in SGD only', async (t) => {
  // Issue 120: revenue then reads 0, so it isn't checked against the
  // limit. Books not in SGD aren't checked anyway, and BOOKS_NOT_SGD says so.
  const at24 = (r: Any) =>
    r.warnings
      .filter((w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART' && w.item === 24)
      .map((w: Any) => w.message);
  const settings = A.singles.SystemSettings!;
  const was = settings.currency;
  await A.db.rename(
    ModelNameEnum.Account,
    'Direct Income',
    'Direct Income (old)'
  );
  try {
    const r = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
    t.deepEqual(
      at24(r),
      [
        "Item 24 reads the account \"Direct Income\", which isn't in the chart (renamed or removed), so it counts 0 for it. Revenue then reads 0, so it isn't checked against Form C-S's limit of S$5 million. The accountant can say which account holds it now.",
      ],
      'the warning, word for word'
    );
    t.deepEqual(
      [defaultsOf(r).includes('CIT-1'), row(r, '20').exact],
      [true, '143780.00'],
      'CIT-1 says what revenue reads; no figure moves'
    );
    settings.currency = 'USD';
    const usd = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE_LISTS });
    t.deepEqual(
      [at24(usd), defaultsOf(usd).includes('CIT-1')],
      [[], false],
      'books not in SGD: BOOKS_NOT_SGD already says revenue is not checked'
    );
  } finally {
    settings.currency = was;
    await A.db.rename(
      ModelNameEnum.Account,
      'Direct Income (old)',
      'Direct Income'
    );
  }
  t.end();
});

test('books not in SGD: items 1 to 5 in the books’ currency, no figure to enter, items 6 to 20 to the accountant, stated refused', async (t) => {
  const settings = A.singles.SystemSettings!;
  const was = settings.currency;
  settings.currency = 'USD';
  try {
    const err = await refused(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
    t.deepEqual([err.code, err.details?.field], ['VALIDATION_ERROR', 'stated']);
    t.ok(
      /Singapore dollars/.test(err.message) &&
        /without stated/.test(err.message)
    );
    const r = await adj(A, {
      fiscalYearEnd: FY2025,
      ...EXAMPLE_LISTS,
      stated: [],
    });
    t.deepEqual(
      r.items.filter((i: Any) => i.toEnter !== null).map(keyOf),
      [],
      'no toEnter anywhere'
    );
    t.deepEqual(
      ['1', '2', '3', '4', '5'].map((k) => row(r, k).exact),
      ['150000.00', '42900.00', '1000.00', '7630.00', '113730.00'],
      'items 1 to 5 in the books’ currency'
    );
    t.deepEqual(
      r.items.filter((i: Any) => i.from === 'notFilled').map(keyOf),
      KEYS.slice(5),
      'items 6 to 20 are left to the accountant'
    );
    t.equal(r.stillNeeded.length, 14, 'the 13 stated items and item 15');
    const w = warning(r, 'BOOKS_NOT_SGD');
    t.ok(
      w?.message.includes(
        'all amounts declared in the Corporate Income Tax Return must be in S$'
      ) && w?.source.quotes[0] === SG_CIT_QUOTES.functionalCurrency
    );
    // Revenue 200,000.00 is far below the limit, and still isn't checked.
    t.equal(
      w?.message,
      "The books are kept in USD, not Singapore dollars. Items 1 to 5 are in the books' currency, taken to be the company's functional currency, the one IRAS has the tax computation prepared in. No figure to enter is given, because IRAS says \"all amounts declared in the Corporate Income Tax Return must be in S$\": items 6 to 20 are left to the accountant, who works them out in Singapore dollars. Revenue isn't checked against Form C-S's limit of S$5 million either, as that limit is in Singapore dollars: convert the year's revenue to Singapore dollars to check it.",
      'in US dollars, below the limit: the revenue isn’t checked either'
    );
    t.deepEqual(
      defaultsOf(r).filter((d: string) =>
        ['CIT-14', 'CIT-15', 'CIT-21'].includes(d)
      ),
      ['CIT-15']
    );
    t.ok(/functional currency/.test(SG_CIT_DEFAULTS['CIT-15']));
  } finally {
    settings.currency = was;
  }
  t.end();
});

test('company B: flags, each with only the default it used', async (t) => {
  B = await company('Sample Trading Pte. Ltd.');
  await account(
    B,
    'Depreciation-Leased Van',
    'Expenses-Operating',
    'Expense',
    'Depreciation'
  );
  await account(
    B,
    'Amortisation-Software',
    'Expenses-Administrative',
    'Expense'
  );
  for (const [name, expense] of [
    ['FA-001', 'Amortisation-Software'],
    ['FA-002', 'Dep-ICT Equipment'],
  ])
    await B.doc
      .getNewDoc(ModelNameEnum.FixedAsset, {
        name,
        assetName: `Sample asset ${name}`,
        inServiceDate: '2024-04-01',
        cost: B.pesa(1200),
        usefulLifeMonths: 12,
        method: 'Straight Line',
        firstMonthRule: 'Next Month',
        assetAccount: 'Equipment-ICT',
        accumulatedDepreciationAccount: 'AccDep-Equipment-ICT',
        depreciationExpenseAccount: expense,
      } as DocValueMap)
      .sync();
  await journal(B, '2024-05-01', [
    [BANK, 5000000.01, 0],
    ['Sales Income', 0, 5000000.01],
  ]);
  await journal(B, '2024-06-01', [
    [BANK, 1300, 0],
    ['Government Grants', 0, 1000],
    ['Service Charges', 0, 300],
  ]);
  await journal(B, '2024-07-01', [
    ['Currency Exchange Differences', 250, 0],
    ['Dep-ICT Equipment', 100, 0],
    ['Depreciation-Leased Van', 200, 0],
    ['Amortisation-Software', 300, 0],
    ['Donations', 50, 0],
    ['Loss on Disposal of FA', 25, 0],
    ['Salary-Executive', 10000, 0],
    ['Medical Expenses', 500, 0],
    [BANK, 0, 11425],
  ]);
  const quiet = {
    nonDeductibleAccounts: ['Currency Exchange Differences'],
    nonTaxableAccounts: ['Government Grants'],
    separateSourceAccounts: [] as string[],
  };
  const all = await adj(B, { fiscalYearEnd: FY2025 });
  t.deepEqual(codes(all), [
    'GRANTS_NOT_ADJUSTED',
    'EXCHANGE_DIFFERENCES_NOT_ADJUSTED',
    'OTHER_INCOME_TREATED_AS_TRADE',
    'MEDICAL_ABOVE_ONE_PERCENT',
    'REVENUE_ABOVE_FORM_CS',
    'NO_OWNER_CHOICES',
    'ITEMS_NOT_FILLED',
  ]);
  t.deepEqual(defaultsOf(all), [
    'CIT-1',
    'CIT-2',
    'CIT-3',
    'CIT-4',
    'CIT-5',
    'CIT-6',
    'CIT-7',
    'CIT-14',
    'CIT-18',
    'CIT-19',
    'CIT-21',
  ]);
  t.deepEqual(amounts(warning(all, 'GRANTS_NOT_ADJUSTED').accounts), {
    'Government Grants': '1000.00',
  });
  t.deepEqual(amounts(warning(all, 'OTHER_INCOME_TREATED_AS_TRADE').accounts), {
    'Service Charges': '300.00',
  });
  t.equal(warning(all, 'REVENUE_ABOVE_FORM_CS').revenue, '5000000.01');
  t.deepEqual(
    [
      warning(all, 'MEDICAL_ABOVE_ONE_PERCENT').medical,
      warning(all, 'MEDICAL_ABOVE_ONE_PERCENT').threshold,
    ],
    ['500.00', '100.00']
  );

  // Silenced, one at a time: each flag takes only its own default.
  const base = [
    'CIT-1',
    'CIT-2',
    'CIT-3',
    'CIT-6',
    'CIT-7',
    'CIT-14',
    'CIT-18',
    'CIT-21',
  ];
  const none = await adj(B, {
    fiscalYearEnd: FY2025,
    ...quiet,
    separateSourceAccounts: ['Service Charges'],
  });
  t.deepEqual(
    defaultsOf(none),
    base,
    'no grant, exchange or other-income default'
  );
  t.deepEqual(
    codes(none),
    [
      'SEPARATE_SOURCE_COMES_BACK',
      'MEDICAL_ABOVE_ONE_PERCENT',
      'REVENUE_ABOVE_FORM_CS',
      'ITEMS_NOT_FILLED',
    ],
    'Service Charges named separate-source must come back'
  );
  const sort = (x: string[]) =>
    [...x].sort((p, q) => Number(p.slice(4)) - Number(q.slice(4)));
  for (const [flag, cit, args] of [
    [
      'GRANTS_NOT_ADJUSTED',
      'CIT-4',
      {
        ...quiet,
        nonTaxableAccounts: [],
        separateSourceAccounts: ['Service Charges'],
      },
    ],
    [
      'EXCHANGE_DIFFERENCES_NOT_ADJUSTED',
      'CIT-5',
      {
        ...quiet,
        nonDeductibleAccounts: [],
        separateSourceAccounts: ['Service Charges'],
      },
    ],
    ['OTHER_INCOME_TREATED_AS_TRADE', 'CIT-19', quiet],
  ] as [string, string, Record<string, unknown>][]) {
    const r = await adj(B, { fiscalYearEnd: FY2025, ...args });
    t.ok(codes(r).includes(flag), `${flag} fires`);
    t.deepEqual(
      defaultsOf(r),
      sort([...base, cit]),
      `${flag} adds ${cit} only`
    );
  }
  t.end();
});

test('company B: revenue above $5 million warns on the exact amount, "or below", and only for books in SGD', async (t) => {
  const above = (r: Any) => [
    warning(r, 'REVENUE_ABOVE_FORM_CS')?.revenue ?? null,
    defaultsOf(r).includes('CIT-1'),
  ];
  // FY2025's revenue is 5,000,000.01; a cent taken off, then put back.
  const cent = await journal(B, '2025-01-15', [
    ['Sales Income', 0.01, 0],
    [BANK, 0, 0.01],
  ]);
  t.deepEqual(
    above(await adj(B, { fiscalYearEnd: FY2025 })),
    [null, false],
    '5,000,000.00 is within Form C-S: no warning, no CIT-1'
  );
  await cent.cancel();
  t.deepEqual(
    above(await adj(B, { fiscalYearEnd: FY2025 })),
    ['5000000.01', true],
    '5,000,000.01: the warning and CIT-1'
  );
  const settings = B.singles.SystemSettings!;
  const was = settings.currency;
  settings.currency = 'JPY';
  try {
    const yen = await adj(B, { fiscalYearEnd: FY2025 });
    t.deepEqual(
      above(yen),
      [null, false],
      '5,000,000.01 in yen: not compared with the limit, which is in Singapore dollars'
    );
    t.ok(
      /Revenue isn't checked against Form C-S's limit of S\$5 million either/.test(
        warning(yen, 'BOOKS_NOT_SGD')?.message
      ),
      'BOOKS_NOT_SGD says the revenue isn’t checked'
    );
    settings.currency = '';
    const unset = await adj(B, { fiscalYearEnd: FY2025 });
    t.deepEqual(
      [
        ...above(unset),
        codes(unset).includes('BOOKS_NOT_SGD'),
        warning(unset, 'BOOKS_NOT_SGD')?.message.startsWith(
          'The books are kept in another currency, not Singapore dollars.'
        ),
      ],
      [null, false, true, true],
      '5,000,000.01 with no currency set: BOOKS_NOT_SGD, and not compared with the limit'
    );
  } finally {
    settings.currency = was;
  }
  t.end();
});

test('company B: each depreciation route counts once; Donations and the loss count', async (t) => {
  const r = await adj(B, { fiscalYearEnd: FY2025 });
  t.deepEqual(amounts(row(r, '4').accounts), {
    'Dep-ICT Equipment': '100.00',
    'Depreciation-Leased Van': '200.00',
    'Amortisation-Software': '300.00',
    Donations: '50.00',
    'Loss on Disposal of FA': '25.00',
  });
  t.equal(row(r, '4').exact, '675.00');
  const why = Object.fromEntries(
    row(r, '4').accounts.map((a: Any) => [a.account, a.why])
  );
  t.deepEqual(
    [
      why['Dep-ICT Equipment'],
      why['Depreciation-Leased Van'],
      why['Amortisation-Software'],
    ],
    [
      'Under Depreciation (a default)',
      'An expense account of the Depreciation type (a default)',
      'The depreciation expense account of fixed asset FA-001 (a default)',
    ],
    'the group, the type and the register, each once'
  );
  const named = row(r, '4').accounts.map((a: Any) => a.account);
  t.equal(new Set(named).size, named.length, 'each account once');
  // The group renamed: its leaves still count, by their type, and it's named.
  await B.db.rename(
    ModelNameEnum.Account,
    'Depreciation',
    'Depreciation (old)'
  );
  try {
    const g = await adj(B, { fiscalYearEnd: FY2025 });
    t.equal(row(g, '4').exact, '675.00', 'by type and register');
    t.deepEqual(
      g.warnings
        .filter((w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART')
        .map((w: Any) => [w.item, w.account]),
      [[4, 'Depreciation']]
    );
  } finally {
    await B.db.rename(
      ModelNameEnum.Account,
      'Depreciation (old)',
      'Depreciation'
    );
  }
  t.end();
});

test('company B: an account under Tax Expenses counts in item 1 only, never again in item 4 by its type or the register', async (t) => {
  // Tax Expenses 1 is fixed asset FA-009's depreciation expense account,
  // and Tax Expenses 2 is of the Depreciation type. Item 1 adds both back
  // already, so item 4 stays 675.00: 775.00 counted Tax Expenses 1 twice
  // (issue 120), and 815.00 would count both.
  await account(B, 'Tax Expenses 2', 'Tax Expenses', 'Expense', 'Depreciation');
  await B.doc
    .getNewDoc(ModelNameEnum.FixedAsset, {
      name: 'FA-009',
      assetName: 'Sample asset FA-009',
      inServiceDate: '2024-04-01',
      cost: B.pesa(1200),
      usefulLifeMonths: 12,
      method: 'Straight Line',
      firstMonthRule: 'Next Month',
      assetAccount: 'Equipment-ICT',
      accumulatedDepreciationAccount: 'AccDep-Equipment-ICT',
      depreciationExpenseAccount: 'Tax Expenses 1',
    } as DocValueMap)
    .sync();
  const je = await journal(B, '2024-06-30', [
    ['Tax Expenses 1', 100, 0],
    ['Tax Expenses 2', 40, 0],
    [BANK, 0, 140],
  ]);
  const r = await adj(B, { fiscalYearEnd: FY2025 });
  t.deepEqual(
    [row(r, '1').exact, row(r, '4').exact, row(r, '5').exact],
    ['4989875.01', '675.00', '4990550.01'],
    'item 4 is 675.00 and item 5 4,990,550.01, as without them'
  );
  t.deepEqual(
    amounts(row(r, '1').accounts),
    { 'Tax Expenses 1': '100.00', 'Tax Expenses 2': '40.00' },
    'item 1 adds both back'
  );
  t.deepEqual(
    row(r, '4')
      .accounts.map((a: Any) => a.account)
      .filter((n: string) => n.startsWith('Tax Expenses')),
    [],
    'neither is in item 4'
  );
  // The words say so: CIT-3 as the answer gives it, and the docs, for
  // every route (issue 120).
  const docs = readFileSync(
    path.join(__dirname, '..', '..', 'docs', 'statutory-forms.md'),
    'utf8'
  );
  t.deepEqual(
    [
      r.defaults
        .find((d: Any) => d.question === 'CIT-3')
        ?.assumed.includes(
          'An account under Tax Expenses is added back in item 1 only, never in item 4, even when it is under Depreciation, of the Depreciation type, a fixed asset’s depreciation expense account, Donations or Loss on Disposal of FA.'
        ),
      docs.includes(
        "item 4, the expenses added back: depreciation (the Depreciation group, other expense accounts of its type and each fixed asset's depreciation expense account), Donations and Loss on Disposal of FA always, and the accounts named non-deductible, none under Tax Expenses, which item 1 adds back (CIT-3);"
      ),
    ],
    [true, true],
    'CIT-3 and the docs say item 1 adds such an account back, not item 4'
  );
  await je.cancel();
  await (await B.doc.getDoc(ModelNameEnum.FixedAsset, 'FA-009')).delete();
  t.end();
});

test('company B: an account under Tax Expenses counts in item 1 only, whichever default would take it', async (t) => {
  // The Depreciation group, Donations (a group down) and Loss on Disposal
  // of FA moved under Tax Expenses, and Tax Expenses moved under the
  // Depreciation group. Item 5 stays 4,990,550.01 in each (issue 120).
  // The app can't move a saved account (its parent is read-only), so the
  // test moves it in the database; renaming the default and creating one
  // of its name under the other group reaches the same chart.
  await B.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Taxes Held',
      parentAccount: 'Tax Expenses',
      rootType: 'Expense',
      isGroup: true,
    })
    .sync();
  const je = await journal(B, '2024-06-30', [
    ['Tax Expenses 1', 1000, 0],
    [BANK, 0, 1000],
  ]);
  const hows: string[] = [];
  const moved = async (name: string, parentAccount: string) => {
    const [{ parentAccount: was }] = (await B.db.getAllRaw(
      ModelNameEnum.Account,
      { fields: ['parentAccount'], filters: { name } }
    )) as { parentAccount: string }[];
    await B.db.update(ModelNameEnum.Account, { name, parentAccount } as Any);
    try {
      const r = await adj(B, { fiscalYearEnd: FY2025 });
      hows.push(row(r, '4').how);
      const inItem4 = Object.keys(amounts(row(r, '4').accounts));
      return [
        row(r, '1').exact,
        row(r, '4').exact,
        row(r, '5').exact,
        Object.keys(amounts(row(r, '1').accounts)).filter((n) =>
          inItem4.includes(n)
        ),
      ];
    } finally {
      await B.db.update(ModelNameEnum.Account, {
        name,
        parentAccount: was,
      } as Any);
    }
  };
  t.deepEqual(
    await moved('Depreciation', 'Tax Expenses'),
    ['4989975.01', '575.00', '4990550.01', []],
    'the Depreciation group under Tax Expenses'
  );
  t.deepEqual(
    await moved('Donations', 'Taxes Held'),
    ['4989925.01', '625.00', '4990550.01', []],
    'Donations a group below Tax Expenses'
  );
  t.deepEqual(
    await moved('Loss on Disposal of FA', 'Tax Expenses'),
    ['4989900.01', '650.00', '4990550.01', []],
    'Loss on Disposal of FA under Tax Expenses'
  );
  t.deepEqual(
    await moved('Tax Expenses', 'Depreciation'),
    ['4989875.01', '675.00', '4990550.01', []],
    'Tax Expenses under the Depreciation group'
  );
  await je.cancel();
  // The words: item 4's how in every answer, and the description.
  const how =
    'The expenses added back, as in the profit and loss: depreciation, Donations and Loss on Disposal of FA always, none under Tax Expenses, which item 1 adds back. Each account counts once.';
  const howListed =
    'The expenses added back, as in the profit and loss: depreciation, Donations and Loss on Disposal of FA always, and the accounts named non-deductible, none under Tax Expenses, which item 1 adds back. Each account counts once.';
  t.deepEqual(hows, [how, how, how, how], 'item 4 says so when it moves');
  const seen = answers.map((a) => row(a, '4').how as string);
  t.deepEqual(
    [
      seen.filter((h) => !h.startsWith(how) && !h.startsWith(howListed)),
      seen.some((h) => h.startsWith(howListed)),
    ],
    [[], true],
    'in every answer, with a list named or not'
  );
  t.ok(
    getSgFormCsTaxAdjustmentsTool.description.includes(
      'item 4 adds back depreciation (the Depreciation group, other expense accounts of its type and each fixed asset’s depreciation expense account), Donations and Loss on Disposal of FA, none under Tax Expenses, which item 1 adds back.'
    ),
    'the description says it of every default'
  );
  t.end();
});

test('company B FY2026: floors and rounding from the figures entered', async (t) => {
  await journal(B, '2025-05-01', [
    [BANK, 1000, 0],
    ['Sales Income', 0, 1000],
  ]);
  await journal(B, '2025-06-01', [
    ['Fixed Deposit Interest Earned', 10, 0],
    ['Donations', 0.5, 0],
    [BANK, 0, 10.5],
  ]);
  const r = await adj(
    B,
    {
      fiscalYearEnd: FY2026,
      nonDeductibleAccounts: [],
      nonTaxableAccounts: [],
      separateSourceAccounts: [],
      stated: [
        { item: '6', amount: '0' },
        { item: '7', amount: '0' },
        { item: '8', amount: '1.00' },
        { item: '10', amount: '2' },
        { item: '11', amount: '0' },
        { item: '12', amount: '0' },
        { item: '13', amount: '0' },
        { item: '14a', amount: '100' },
        { item: '14b', amount: '150' },
        { item: '16', amount: '0' },
        { item: '18', amount: '0' },
        { item: '19a', amount: '0' },
        { item: '19b', amount: '100' },
      ],
    },
    JUNE_2026
  );
  t.deepEqual(exacts(r), {
    1: '989.50',
    2: '-10.00',
    3: '0.00',
    4: '0.50',
    5: '1000.00',
    6: '0.00',
    7: '0.00',
    8: '1.00',
    9: '999.00',
    10: '2.00',
    11: '0.00',
    12: '0.00',
    13: '0.00',
    '14a': '100.00',
    '14b': '150.00',
    '14c': '0.00',
    15: '0.00',
    16: '0.00',
    17: '1001.00',
    18: '0.00',
    '19a': '0.00',
    '19b': '100.00',
    20: '901.00',
  });
  t.deepEqual(
    ['1', '2', '4', '5', '9', '14c', '15', '17', '20'].map(
      (k) => row(r, k).toEnter
    ),
    ['990', '-10', '1', '1001', '1000', '0', '0', '1002', '902'],
    'item 5 is 990 + 10 + 1 = 1001 from the figures entered; its exact 1000.00 rounds to 1000'
  );
  t.ok(
    /rounded on its own, the exact amount would be 1000/.test(row(r, '5').how),
    'how says the two differ'
  );
  t.ok(
    /below 0 \(-10\.00\), so it is 0/.test(row(r, '15').how),
    'item 15 floored'
  );
  t.equal(r.complete, true);
  t.ok(codes(r).includes('YA_NOTES_NOT_PUBLISHED'), 'YA 2027 warns');
  t.end();
});

test('company C: a loss year keeps item 17 as a loss; losses brought forward above the income leave it null', async (t) => {
  C = await company('Sample Services Pte. Ltd.');
  await journal(C, '2024-08-01', [
    [BANK, 100, 0],
    ['Sales Income', 0, 100],
  ]);
  await journal(C, '2024-09-01', [
    ['Cost of Sales', 100.5, 0],
    [BANK, 0, 100.5],
  ]);
  const zeros = STATED_KEYS.map((item) => ({ item, amount: '0' }));
  const lists = {
    nonDeductibleAccounts: [],
    nonTaxableAccounts: [],
    separateSourceAccounts: [],
  };
  const loss = await adj(C, { fiscalYearEnd: FY2025, ...lists, stated: zeros });
  t.deepEqual(
    ['1', '5', '9', '17', '20'].map((k) => [
      row(loss, k).exact,
      row(loss, k).toEnter,
    ]),
    [
      ['-0.50', '-1'],
      ['-0.50', '-1'],
      ['-0.50', '-1'],
      ['-0.50', '-1'],
      ['-0.50', '-1'],
    ],
    '-0.50 rounds half away from zero to -1'
  );
  t.notOk(codes(loss).includes('SET_OFF_MORE_THAN_INCOME'), 'nothing set off');
  const setOff = await adj(C, {
    fiscalYearEnd: FY2025,
    ...lists,
    stated: zeros.map((s) =>
      s.item === '13' ? { item: '13', amount: '100' } : s
    ),
  });
  t.deepEqual(
    [
      row(setOff, '17').exact,
      row(setOff, '17').toEnter,
      row(setOff, '20').missing,
    ],
    [null, null, ['17']]
  );
  const w = warning(setOff, 'SET_OFF_MORE_THAN_INCOME');
  t.deepEqual([w?.item, w?.setOff, w?.against], [17, '100.00', '-0.50']);
  t.ok(w?.message.includes(SG_CIT_QUOTES.unutilisedCa));
  t.deepEqual(w?.source.quotes, [
    SG_CIT_QUOTES.unutilisedCa,
    SG_CIT_QUOTES.unutilisedDonations,
    SG_CIT_QUOTES.setOffOrder,
  ]);
  t.ok(defaultsOf(setOff).includes('CIT-20'));
  t.end();
});

test('company C FY2026: Direct Income in the chart but reading 0 gives no warning for item 24', async (t) => {
  // Issue 120: the warning is for Direct Income missing from the chart,
  // not for revenue of 0. Books in SGD, with only other income in the year.
  await journal(C, '2025-06-01', [
    [BANK, 50, 0],
    ['Other Income', 0, 50],
  ]);
  const r = await adj(
    C,
    {
      fiscalYearEnd: FY2026,
      nonDeductibleAccounts: [],
      nonTaxableAccounts: [],
      separateSourceAccounts: [],
    },
    JUNE_2026
  );
  t.deepEqual(
    [
      r.currency,
      r.warnings.filter(
        (w: Any) => w.code === 'ACCOUNT_NOT_IN_CHART' && w.item === 24
      ),
      codes(r).includes('REVENUE_ABOVE_FORM_CS'),
      defaultsOf(r).includes('CIT-1'),
      row(r, '1').exact,
    ],
    ['SGD', [], false, false, '50.00'],
    'no item 24 warning and no CIT-1: Direct Income is there, at 0'
  );
  t.end();
});

test('refused: a first year over 12 months, citing IRAS’s FAQ on attributing it', async (t) => {
  const settings = await C.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync('fiscalYearStart', parseCalendarDate('2024-01-01'));
  try {
    const err = await refused(C, { fiscalYearEnd: FY2025 });
    t.deepEqual(
      [
        err.details?.reason,
        err.details?.months,
        (err.details?.default as Any)?.question,
      ],
      ['SG_FORM_CS_YEAR_OVER_12_MONTHS', 15, 'CIT-16']
    );
    t.deepEqual((err.details?.source as Any)?.also?.[0]?.quotes, [
      SG_CIT_QUOTES.attribute,
    ]);
  } finally {
    await settings.setAndSync(
      'fiscalYearStart',
      parseCalendarDate('2024-04-01')
    );
  }
  t.end();
});

test('live rows only: a posted year-end closing entry changes nothing', async (t) => {
  const before = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
  const plan = await planYearEndClosing(A, { toDate: FY2025 });
  const names = await draftClosingEntries(A, plan);
  for (const name of names)
    await (await A.doc.getDoc(ModelNameEnum.JournalEntry, name)).submit();
  t.ok(names.length > 0, 'the close posted');
  const after = await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE });
  t.deepEqual(after.items, before.items, 'the same items');
  t.deepEqual(codes(after), codes(before), 'the same warnings');
  t.end();
});

test('honesty: no figure for an item not known; a computed figure only from known inputs', async (t) => {
  const bad: string[] = [];
  for (const r of answers) {
    const byKey = new Map(r.items.map((i: Any) => [keyOf(i), i]));
    for (const i of r.items) {
      const at = `${keyOf(i)} (${r.financialYear.end})`;
      if (i.from === 'notFilled' && (i.exact !== null || i.toEnter !== null))
        bad.push(`not filled with a figure: ${at}`);
      if (i.from === 'computed' && i.toEnter !== null)
        for (const k of i.inputs)
          if ((byKey.get(k) as Any).toEnter === null)
            bad.push(`computed from an unknown: ${at}`);
      if (
        i.exact === null &&
        i.from === 'computed' &&
        !i.missing &&
        i.default !== 'CIT-20'
      )
        bad.push(`null with no reason: ${at}`);
      if (i.missing && i.exact !== null) bad.push(`a partial total: ${at}`);
    }
    if (
      r.complete !==
      ['9', '17', '20'].every((k) => (byKey.get(k) as Any).exact !== null)
    )
      bad.push('complete');
  }
  t.deepEqual(bad, []);
  t.ok(answers.length > 15, `${answers.length} answers`);
  t.end();
});

test('defaults: each one used, labelled CIT-n, once, in the words of sgCit.ts', async (t) => {
  for (const r of answers) {
    const labels = defaultsOf(r);
    const fromRows = r.items.map((i: Any) => i.default).filter(Boolean);
    if (
      new Set(labels).size !== labels.length ||
      !fromRows.every((d: string) => labels.includes(d)) ||
      r.defaults.some((d: Any) => d.assumed !== SG_CIT_DEFAULTS[d.question]) ||
      !['CIT-2', 'CIT-3', 'CIT-18'].every((d) => labels.includes(d))
    ) {
      t.fail(`defaults: ${JSON.stringify(labels)}`);
      return t.end();
    }
  }
  t.pass(`${answers.length} answers`);
  t.end();
});

test('no tax figure anywhere: no key or label names one (quoted sources left out)', async (t) => {
  const bad: string[] = [];
  for (const r of answers)
    for (const [at, key, v] of walk(r, '', [], true)) {
      if (TAX_WORD.test(key)) bad.push(`key ${at}`);
      if (key === 'label' && typeof v === 'string' && TAX_WORD.test(v))
        bad.push(`label ${at}`);
    }
  t.deepEqual(bad, []);
  t.end();
});

test('no internal names in any string returned, refused or described', async (t) => {
  const found = [
    ...answers.flatMap((r) => stringsOf(r)),
    ...refusals.flatMap((e) => [
      ['message', 'message', e.message] as [string, string, string],
      ...stringsOf(e.details),
    ]),
    [
      'description',
      'description',
      getSgFormCsTaxAdjustmentsTool.description,
    ] as [string, string, string],
  ]
    .filter(([, , v]) => INTERNAL_NAME.test(v))
    .map(([at, , v]) => `${at}: ${v}`);
  t.deepEqual(found, []);
  t.ok(answers.length > 15 && refusals.length > 20, 'checked many');
  t.end();
});

test('the docs section, the tool list row and the changelog entry name no internal work', async (t) => {
  const read = (file: string) =>
    readFileSync(path.join(__dirname, '..', '..', file), 'utf8');
  const docs = read('docs/statutory-forms.md');
  const from = docs.indexOf('## Singapore: Form C-S tax adjustments');
  const next = docs.indexOf('\n## ', from + 1);
  const texts: [string, string][] = [
    ['docs', docs.slice(from, next < 0 ? undefined : next)],
    [
      'README',
      read('agent-tools/README.md')
        .split('\n')
        .filter((l) => l.startsWith('| `get_sg_form_cs_tax_adjustments` |'))
        .join('\n'),
    ],
    // The entry waits in changelog.d/ until a release gathers it into
    // CHANGELOG.md (task rel20): read it wherever it is.
    [
      'changelog',
      existsSync(
        path.join(
          __dirname,
          '..',
          '..',
          'changelog.d/sg-cit-form-cs-tax-adjustments.md'
        )
      )
        ? read('changelog.d/sg-cit-form-cs-tax-adjustments.md')
        : read('CHANGELOG.md')
            .split('\n')
            .filter((l) =>
              l.startsWith(
                '- **Singapore: your agent previews your Form C-S tax adjustments**'
              )
            )
            .join('\n'),
    ],
    ['description', getSgFormCsTaxAdjustmentsTool.description],
  ];
  t.ok(
    from >= 0 && texts[1][1].length > 0 && texts[2][1].length > 0,
    'the section, the row and the changelog entry exist'
  );
  // Issue 120: the row lists the description's warnings, in its order.
  const codesIn = (x: string, from: string) => {
    const at = x.indexOf(from);
    return x
      .slice(at, x.indexOf('Refused as', at))
      .match(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g);
  };
  const described = codesIn(
    getSgFormCsTaxAdjustmentsTool.description,
    '`warnings` ['
  );
  t.deepEqual(
    [codesIn(texts[1][1], '`warnings` ('), described?.length],
    [described, 16],
    'the README row lists the warnings as the description does'
  );
  // Issue 120: item 4 and the Direct Income warning each have an entry
  // under Fixed, read as the entry above is: from changelog.d/ or, once a
  // release gathers it, from CHANGELOG.md by its title.
  const fixed = (file: string, title: string) => {
    if (existsSync(path.join(__dirname, '..', '..', 'changelog.d', file))) {
      const lines = read(`changelog.d/${file}`).split('\n');
      return {
        kind: lines[0],
        bullet: lines.filter((l) => l.startsWith(title)).join('\n'),
      };
    }
    const lines = read('CHANGELOG.md').split('\n');
    const at = lines.findIndex((l) => l.startsWith(title));
    return {
      kind:
        at < 0
          ? ''
          : lines
              .slice(0, at)
              .reverse()
              .find((l) => l.startsWith('### ')) ?? '',
      bullet: at < 0 ? '' : lines[at],
    };
  };
  const round4 = [
    fixed(
      'sg-cit-form-cs-item4-tax-expenses.md',
      '- **Singapore: Form C-S item 4 no longer counts an account under Tax Expenses twice**'
    ),
    fixed(
      'sg-cit-form-cs-direct-income-missing.md',
      "- **Singapore: the Form C-S tax adjustments say when Direct Income isn't in the chart**"
    ),
  ];
  t.deepEqual(
    round4.map((e) => [e.kind, e.bullet.length > 0]),
    [
      ['### Fixed', true],
      ['### Fixed', true],
    ],
    'item 4 and the Direct Income warning each have an entry under Fixed'
  );
  texts.push(
    ...round4.map((e, i): [string, string] => [
      `changelog fix ${i + 1}`,
      e.bullet,
    ])
  );
  t.deepEqual(
    texts
      .filter(([, x]) =>
        /\bslice\b|\bthe lead\b|\blead['’]s\b|\bQ\d+\b|\bC\d+\b|\b[DL]\d+\b|\bOQ\d|\bsweep\b|\bplan-\d/.test(
          x
        )
      )
      .map(([at]) => at),
    [],
    'no slice, lead, quote, source, decision or sweep code'
  );
  t.end();
});

test('the registry lists it as a read and invokeAgentTool reaches it', async (t) => {
  t.equal(AGENT_TOOLS.get_sg_form_cs_tax_adjustments?.kind, 'read');
  const via = (
    await invokeAgentTool(A, 'get_sg_form_cs_tax_adjustments', {
      fiscalYearEnd: FY2025,
      ...EXAMPLE,
    })
  ).result as Any;
  t.deepEqual(
    via.items,
    (await adj(A, { fiscalYearEnd: FY2025, ...EXAMPLE })).items
  );
  t.end();
});

test('close the companies', async (t) => {
  for (const fyo of [A, B, C]) await fyo.close();
  t.end();
});
