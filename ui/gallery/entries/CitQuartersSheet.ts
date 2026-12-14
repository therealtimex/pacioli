import { CIT_USD_QUARTERS } from '../sample/citVnd';
import { h } from 'vue';
import CitQuartersSheet from '../../src/components/CitQuartersSheet.vue';
import type { CitQuarters } from '../../src/lib/citQuarters';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { CIT_2026_SHORT, CIT_2026_STATED } from '../sample/pitReturn';

const sheet = (cit: CitQuarters) => h(CitQuartersSheet, { cit });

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

export default defineEntry({
  id: 'cit-quarters-sheet',
  title: 'Provisional CIT by quarter',
  group: 'Statements',
  source: 'CitQuartersSheet.vue',
  about:
    'Vietnam’s provisional corporate income tax by quarter, a preview (issue 109): the deadline unconfirmed, what each quarter set aside on 3334 and what was paid for it, the year against its estimate and the 80% (secondary) with the caveat on an earlier year’s tax in Q1, and the tie to 3334.',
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
      id: 'focus',
      kind: 'focus',
      label: 'An entry, focused',
      render: () => sheet(CIT_2026_SHORT),
      focus: '[data-test="cit-quarters-entry"]',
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
