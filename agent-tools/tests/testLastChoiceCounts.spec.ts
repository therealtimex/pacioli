/**
 * Lists of which the last row counts, when the computer's clock went back
 * between two saves: the row that was saved last counts, whatever its time
 * (utils/rowNumber.ts). Synthetic companies; the clock is the file's own.
 */
import type { Fyo } from 'fyo';
import {
  CIT_RETURN_CHOICE,
  savedCitReturnChoices,
} from 'models/regionalModels/vn/citReturnChoices';
import { savedFctChoices } from 'models/regionalModels/vn/fctReturnChoices';
import { filingsOf } from 'models/regionalModels/vn/profitRemittance';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { pinClock } from 'tests/pinClock';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import { carLimitHistory } from '../carLimitAnswers';
import { savedCoopRevenueChoice } from '../cooperativeRevenueTax';
import { savedCovenantSets } from '../covenants';
import { savedEarlierReturns } from '../earlierReturnsEntry';
import { savedSgCitChoices } from '../sgCitChoices';

const NOW = Date.parse('2026-12-20T03:00:00Z');
const YEAR = 365 * 24 * 3600e3;
const at = (ms: number) => pinClock(new Date(ms).toISOString());
const by = { approverId: 'An', reason: 'checked', actionId: 'APA-0001' };

async function company(country: string) {
  at(NOW);
  const fyo = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country,
      companyName: 'Synthetic Co',
      bankName: 'Synthetic Bank',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as NewCompanyOptions),
    fyo
  );
  return fyo;
}

interface List {
  table: string;
  /** Two, in the order they are saved. */
  rows: Record<string, unknown>[];
  read: (fyo: Fyo) => Promise<unknown>;
  last: unknown;
}
const json = JSON.stringify;
const car = (amount: string) => ({
  ...{
    bill: 'PINV-1001',
    period: '2026-06',
    cars: null,
    amount,
    counts: [],
    after: [],
  },
  ...{
    basis: { lines: [], notes: [], rate: null },
    open: amount,
    filed: false,
  },
});
const loan = (note: string) =>
  json({
    ...{ covenants: [], loanAccounts: [], interestAccounts: [], note },
    ...{ incomeTaxAccounts: null, depreciationAccounts: null },
    ...{ amortisationAccounts: null, nextTwelveMonthsDebtService: null },
  });
const VIETNAM: Record<string, List> = {
  'the rate of the corporate tax return': {
    table: CIT_RETURN_CHOICE,
    rows: [
      { choice: 'rate', year: '2026', value: '20' },
      { choice: 'rate', year: '2026', value: '15' },
    ],
    read: async (fyo) => (await savedCitReturnChoices(fyo, 2026)).rate?.value,
    last: '15',
  },
  'earlier returns': {
    table: CIT_RETURN_CHOICE,
    rows: [
      { choice: 'earlierReturns', year: '2026', value: json({ is: 'first' }) },
      { choice: 'earlierReturns', year: '2026', value: json({ is: 'last' }) },
    ],
    read: async (fyo) => (await savedEarlierReturns(fyo, 2026))?.entry,
    last: { is: 'last' },
  },
  'foreign contractors': {
    table: 'FctReturnChoice',
    rows: [
      { choice: 'fctContractors', year: '2026', value: json(['First']) },
      { choice: 'fctContractors', year: '2026', value: json(['Last']) },
    ],
    read: async (fyo) =>
      (await savedFctChoices(fyo, 2026)).fctContractors?.value,
    last: ['Last'],
  },
  'cars over the limit': {
    table: 'FctReturnChoice',
    rows: [
      { choice: 'carLimit', year: '2026', value: json(car('1')) },
      { choice: 'carLimit', year: '2026', value: json(car('2')) },
    ],
    read: async (fyo) => (await carLimitHistory(fyo)).map((r) => r.amount),
    last: ['1', '2'],
  },
  'a cooperative’s exempt revenue': {
    table: 'CooperativeRevenueChoice',
    rows: [true, false].map((eligible) => ({
      year: '2026',
      value: json({ year: 2026, eligible, lines: [], interest: [] }),
    })),
    read: async (fyo) => (await savedCoopRevenueChoice(fyo, 2026))?.eligible,
    last: false,
  },
  'the day a yearly return was filed': {
    table: 'AnnualFiling',
    rows: ['2026-03-20', '2026-03-25'].map((filedOn) => ({
      ...{ year: '2025', filing: 'citFinalization' },
      filedOn: new Date(`${filedOn}T00:00:00`),
    })),
    read: async (fyo) =>
      (await filingsOf(fyo, '2025')).citFinalization?.filedOn,
    last: '2026-03-25',
  },
  'a lender’s covenants': {
    table: 'CovenantSet',
    rows: [
      { lender: 'Synthetic Lender', value: loan('first') },
      { lender: 'Synthetic Lender', value: loan('last') },
    ],
    read: async (fyo) => (await savedCovenantSets(fyo)).map((s) => s.note),
    last: ['last'],
  },
};
const SINGAPORE: Record<string, List> = {
  'accounts that are not deductible': {
    table: 'SgCitChoice',
    rows: [
      { choice: 'nonDeductibleAccounts', value: json(['First']) },
      { choice: 'nonDeductibleAccounts', value: json(['Last']) },
    ],
    read: async (fyo) =>
      (await savedSgCitChoices(fyo)).nonDeductibleAccounts?.value,
    last: ['Last'],
  },
};

for (const [country, lists] of [
  ['Vietnam', VIETNAM],
  ['Singapore', SINGAPORE],
] as [string, Record<string, List>][])
  test(`${country}: what was saved last counts, whatever its time`, async (t) => {
    const fyo = await company(country);
    try {
      for (const [what, { table, rows, read, last }] of Object.entries(lists)) {
        // The clock is a year ahead at the first save and right at the second.
        for (const [i, row] of rows.entries()) {
          at(NOW + (1 - i) * YEAR);
          await fyo.doc.getNewDoc(table, { ...row, ...by }).sync();
        }
        const stored = (await fyo.db.getAllRaw(table, {
          fields: ['name', 'created'],
        })) as { name: number; created: string }[];
        const [first, second] = stored
          .sort((a, b) => Number(a.name) - Number(b.name))
          .slice(-2)
          .map((r) => Date.parse(r.created));
        t.ok(first > second, `${what}: the later row has the earlier time`);
        t.deepEqual(await read(fyo), last, what);
      }
    } finally {
      at(NOW);
      await fyo.close();
    }
  });
