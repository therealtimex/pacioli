import { CIT_USD_QUARTERS } from '../sample/citVnd';
import { h } from 'vue';
import CitQuartersSheet from '../../src/components/CitQuartersSheet.vue';
import type { CitQuarters } from '../../src/lib/citQuarters';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  CIT_2026_LATE,
  CIT_2026_SHORT,
  CIT_2026_STATED,
  CIT_2026_UNKNOWN,
  CIT_2027,
} from '../sample/pitReturn';

/** The day is fixed: what is said changes once the last day has passed. */
const sheet = (cit: CitQuarters, today = '2026-12-17') =>
  h(CitQuartersSheet, { cit, asOf: today });

/** A long, unbroken entry name and large amounts (they wrap). */
const LONG: CitQuarters = {
  ...CIT_2026_SHORT,
  ledger: {
    ...CIT_2026_SHORT.ledger,
    entries: [
      { ...CIT_2026_SHORT.ledger.entries[0], name: LONG_WORD },
      ...CIT_2026_SHORT.ledger.entries.slice(1),
    ],
  },
  yearTotals: {
    ...CIT_2026_SHORT.yearTotals,
    annualEstimate: '987654321000.00',
  },
};

/** agent r186: neither the estimate nor the finalised tax given. */
const NOT_MEASURED: CitQuarters = {
  ...CIT_2026_SHORT,
  issues: CIT_2026_SHORT.issues.filter(
    (i) => i.code !== 'CIT_PROVISIONAL_SHORT'
  ),
  yearTotals: {
    ...CIT_2026_SHORT.yearTotals,
    annualEstimate: null,
    annualFinalised: null,
    setAsidePercentOfEstimate: null,
    provisionalPaidPercent: null,
    requiredShare: null,
    meetsShare: null,
    shareNotMeasured:
      'Neither annualEstimate nor annualFinalised was given, so the 80% share isn’t measured.',
  },
};

/** Issue 400: a payment of the year before was sent back in January. */
const CAME_BACK: CitQuarters = {
  ...CIT_2026_SHORT,
  openingOwed: {
    ...CIT_2026_SHORT.openingOwed,
    reopened: [
      { name: 'JV-SAMPLE-1010', date: '2026-01-05', amount: '12500000.00' },
    ],
    unpaid: '12500000.00',
  },
  ledger: {
    ...CIT_2026_SHORT.ledger,
    paidInYear: '222500000.00',
    closing: '32500000.00',
  },
};

export default defineEntry({
  id: 'cit-quarters-sheet',
  title: 'Provisional CIT by quarter',
  group: 'Statements',
  source: 'CitQuartersSheet.vue',
  about:
    'Vietnam’s provisional corporate income tax by quarter, a preview (issue 109): each quarter’s last day to pay, what it set aside on 3334 and what was paid for it, the year against its estimate and the 80% on the fourth quarter’s last day with the caveat on an earlier year’s tax in Q1, and the tie to 3334.',
  states: [
    {
      id: 'usd',
      kind: 'other',
      label: 'USD ledger, VND form and document rates',
      render: () => sheet(CIT_USD_QUARTERS),
    },
    {
      id: 'default',
      kind: 'default',
      label:
        'Short of the 80%; Q1 may include an earlier year’s tax (the caveat)',
      render: () => sheet(CIT_2026_SHORT),
    },
    {
      id: 'came-back',
      kind: 'other',
      label: 'An earlier year’s payment came back: its tax is owed again',
      render: () => sheet(CAME_BACK),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'An entry, focused',
      render: () => sheet(CIT_2026_SHORT),
      focus: '[data-test="cit-quarters-entry"]',
    },
    {
      id: 'late',
      kind: 'other',
      label: 'Short on the last day, and paid since',
      render: () => sheet(CIT_2026_LATE, '2027-03-01'),
    },
    {
      id: 'unknown',
      kind: 'other',
      label:
        'Short on the last day; another payment may be for the rest of the year’s tax',
      render: () => sheet(CIT_2026_UNKNOWN, '2027-04-30'),
    },
    {
      id: 'first-quarter',
      kind: 'other',
      label: '2027: the first quarter’s last day is always a public holiday',
      render: () => sheet(CIT_2027, '2027-12-17'),
    },
    {
      id: 'stated',
      kind: 'other',
      label:
        'An earlier year’s tax stated in Q1; the 80% reached only with payments after 31 December',
      render: () => sheet(CIT_2026_STATED),
    },
    {
      id: 'not-measured',
      kind: 'other',
      label:
        'No estimate and no finalised tax: the quarters, and the 80% not measured (agent r186)',
      render: () => sheet(NOT_MEASURED),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken entry name and a large estimate (they wrap)',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries.',
    loading: 'Shown once the page has read the quarters, never on its own.',
    error:
      'The page says what is wrong with the year or an amount at its field, and the view’s refusals above the sheet.',
  },
});
