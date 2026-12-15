/**
 * Issue 120 (task cs1, c2b's D9 and FU 3): what Settings' Form C-S account
 * lists row reads from the route.
 *
 * - GET /api/approvals/settings gives `sgCitChoicesSavedOn` beside the
 *   lists: the day each was saved, in the company's zone, null when none is
 *   saved or it was cleared; outside Singapore, neither key.
 * - A save's refusal says which (`details.refusal`, `account`, and
 *   `otherList` for an account in two lists), so the row says it in the
 *   owner's language; the read's refusals carry none of these (the CIT read
 *   tool's answers stay as they were).
 *
 * All names and figures are made up (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { companyTimeZone, dateIn } from 'models/companyTimeZone';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { sgFormCsTaxAdjustmentsOf } from '../tools/sgFormCsTaxAdjustments';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const APPROVER_TOKEN = 'test-approver-token-sg-cit-lists-row-120-1';
const AGENT_TOKEN = 'test-agent-token-sg-cit-lists-row-120-0123';
const FY2025 = '2025-03-31';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human',
  reason: 'the lists, from Settings (synthetic)',
};
const opened: Fyo[] = [];

async function company(name: string, country = 'Singapore') {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `${name} (synthetic)`,
    bankName: 'Sample Bank',
    fiscalYearStart: '2024-04-01',
    fiscalYearEnd: FY2025,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const call = (
  fyo: Fyo,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | null
) =>
  handleApprovalsRequest(
    {
      method,
      action: 'settings',
      query: {},
      body: body ?? undefined,
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  ).then(
    (r) => r as { status: number; payload: Any },
    (e) => ({ status: 0, payload: { error: e } })
  );
const save = (fyo: Fyo, sgCitChoices: unknown) =>
  call(fyo, 'POST', { sgCitChoices, ...owner });
const errOf = (r: { payload: Any }) => {
  const p = r.payload;
  if (p.error instanceof Error) return p.error as Any;
  if (p.success !== false) return null;
  return { code: p.code, message: p.error, details: p.details };
};
const savedOn = async (fyo: Fyo) =>
  (await call(fyo, 'GET', null)).payload.settings.sgCitChoicesSavedOn;

let S: Fyo;
let today = '';

test('setup: tokens; a Singapore company with a few accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT_TOKEN;
  S = await company('Sample Row Pte. Ltd.');
  for (const [name, parentAccount, rootType] of [
    ['Fines and Penalties', 'Expenses-Operating', 'Expense'],
    ['Gain on Disposal of FA', 'Indirect Income', 'Income'],
  ] as const)
    await S.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount,
        rootType,
        isGroup: false,
      })
      .sync();
  // One posted entry in the year, so the read gets as far as the lists.
  const je = S.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2024-06-30'),
    accounts: [
      { account: 'Fines and Penalties', debit: S.pesa(600), credit: S.pesa(0) },
      { account: 'Sample Bank', debit: S.pesa(0), credit: S.pesa(600) },
    ],
  } as DocValueMap);
  await je.sync();
  await je.submit();
  today = dateIn(new Date(), (await companyTimeZone(S)).timeZone);
  t.ok(/^\d{4}-\d{2}-\d{2}$/.test(today), today);
  t.end();
});

test('GET: the day each list was saved, beside the lists; null when none or cleared', async (t) => {
  t.deepEqual(
    await savedOn(S),
    {
      nonDeductibleAccounts: null,
      nonTaxableAccounts: null,
      separateSourceAccounts: null,
    },
    'nothing saved: three nulls'
  );
  const out = await save(S, {
    nonDeductibleAccounts: ['Fines and Penalties'],
    nonTaxableAccounts: ['Gain on Disposal of FA'],
  });
  t.equal(out.status, 200, String(errOf(out)?.message ?? ''));
  t.deepEqual(
    out.payload.settings.sgCitChoicesSavedOn,
    {
      nonDeductibleAccounts: today,
      nonTaxableAccounts: today,
      separateSourceAccounts: null,
    },
    'the POST answer’s settings have them too'
  );
  const got = await call(S, 'GET', null);
  t.deepEqual(
    got.payload.settings.sgCitChoices,
    {
      nonDeductibleAccounts: ['Fines and Penalties'],
      nonTaxableAccounts: ['Gain on Disposal of FA'],
      separateSourceAccounts: [],
    },
    'the lists keep their shape'
  );
  t.deepEqual(got.payload.settings.sgCitChoicesSavedOn, {
    nonDeductibleAccounts: today,
    nonTaxableAccounts: today,
    separateSourceAccounts: null,
  });
  await save(S, { nonTaxableAccounts: null });
  t.deepEqual(
    await savedOn(S),
    {
      nonDeductibleAccounts: today,
      nonTaxableAccounts: null,
      separateSourceAccounts: null,
    },
    'a cleared list: null, as one never saved'
  );
  t.end();
});

test('a save’s refusals say which, for Settings’ own words; nothing saved', async (t) => {
  const cases: [string, Record<string, unknown>, Any][] = [
    [
      'not in the chart',
      { separateSourceAccounts: ['No Such Account'] },
      {
        code: 'NOT_FOUND',
        field: 'sgCitChoices.separateSourceAccounts[0]',
        refusal: 'notInChart',
        account: 'No Such Account',
      },
    ],
    [
      'an income account as non-deductible',
      { nonDeductibleAccounts: ['Fines and Penalties', 'Sales Income'] },
      {
        code: 'VALIDATION_ERROR',
        field: 'sgCitChoices.nonDeductibleAccounts[1]',
        refusal: 'notExpense',
        account: 'Sales Income',
      },
    ],
    [
      'an asset as non-taxable',
      { nonTaxableAccounts: ['Sample Bank'] },
      {
        code: 'VALIDATION_ERROR',
        field: 'sgCitChoices.nonTaxableAccounts[0]',
        refusal: 'notIncome',
        account: 'Sample Bank',
      },
    ],
    [
      'Tax Expenses',
      { nonDeductibleAccounts: ['Tax Expenses'] },
      {
        code: 'VALIDATION_ERROR',
        field: 'sgCitChoices.nonDeductibleAccounts[0]',
        refusal: 'taxExpenses',
        account: 'Tax Expenses',
      },
    ],
    [
      'under Direct Income',
      { separateSourceAccounts: ['Sales Income'] },
      {
        code: 'VALIDATION_ERROR',
        field: 'sgCitChoices.separateSourceAccounts[0]',
        refusal: 'directIncome',
        account: 'Sales Income',
      },
    ],
    [
      'one account in two lists, in one save',
      {
        nonTaxableAccounts: ['Other Income'],
        separateSourceAccounts: ['Other Income'],
      },
      {
        code: 'VALIDATION_ERROR',
        field: 'sgCitChoices.separateSourceAccounts[0]',
        refusal: 'twoLists',
        account: 'Other Income',
        otherList: 'nonTaxableAccounts',
      },
    ],
  ];
  for (const [label, lists, want] of cases) {
    const before = await call(S, 'GET', null);
    const e = errOf(await save(S, lists));
    t.deepEqual(
      {
        code: e?.code,
        field: e?.details?.field,
        refusal: e?.details?.refusal,
        account: e?.details?.account,
        ...(want.otherList ? { otherList: e?.details?.otherList } : {}),
      },
      want,
      label
    );
    t.ok(String(e?.message ?? '').endsWith('Nothing was saved.'), label);
    t.deepEqual(
      (await call(S, 'GET', null)).payload.settings,
      before.payload.settings,
      `${label}: nothing saved`
    );
  }
  t.end();
});

test('a clash with a saved list not given: refusal, account, otherList and savedChoice', async (t) => {
  // Separate-source saved with "Other Income"; then non-taxable given it.
  // Non-taxable is checked first, so the clash is said at the saved list,
  // naming the list given (the route only: the row always sends all three).
  const first = await save(S, { separateSourceAccounts: ['Other Income'] });
  t.equal(first.status, 200, String(errOf(first)?.message ?? ''));
  const e = errOf(await save(S, { nonTaxableAccounts: ['Other Income'] }));
  t.deepEqual(
    [
      e?.details?.field,
      e?.details?.refusal,
      e?.details?.account,
      e?.details?.otherList,
      e?.details?.savedChoice,
    ],
    [
      'sgCitChoices.separateSourceAccounts[0]',
      'twoLists',
      'Other Income',
      'nonTaxableAccounts',
      'separateSourceAccounts',
    ]
  );
  // An API caller reads the words (the row builds its own from the
  // details): they say the non-taxable list is the one this save gives.
  t.equal(
    e?.message,
    'sgCitChoices.separateSourceAccounts[0]: "Other Income" is in the owner\'s saved list of separate-source accounts, and this save puts it in the non-taxable accounts too: an account can be in one list only. Take it out of the non-taxable accounts, or give separateSourceAccounts in the same save without it. Nothing was saved.'
  );
  t.end();
});

test('the read’s refusals carry no refusal, account or otherList (as before)', async (t) => {
  let e: Any = null;
  try {
    await sgFormCsTaxAdjustmentsOf(
      { fyo: S, store: undefined } as Any,
      { fiscalYearEnd: FY2025, nonDeductibleAccounts: ['No Such Account'] },
      { today: '2025-06-15' }
    );
  } catch (err) {
    e = err;
  }
  t.equal(e?.code, 'NOT_FOUND');
  t.equal(e?.details?.field, 'nonDeductibleAccounts[0]');
  t.deepEqual(
    ['refusal', 'account', 'otherList'].filter((k) => k in (e?.details ?? {})),
    [],
    'no save-only details'
  );
  t.end();
});

test('outside Singapore: neither the lists nor their days', async (t) => {
  for (const country of ['Vietnam', 'United States']) {
    const f = await company(`Row Elsewhere ${country}`, country);
    const s = (await call(f, 'GET', null)).payload.settings;
    t.deepEqual(
      ['sgCitChoices', 'sgCitChoicesSavedOn'].filter((k) => k in s),
      [],
      country
    );
  }
  t.end();
});

test('close the companies', async (t) => {
  for (const f of opened) await f.close();
  t.end();
});
