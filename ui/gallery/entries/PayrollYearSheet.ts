import { h } from 'vue';
import PayrollYearSheet from '../../src/components/PayrollYearSheet.vue';
import type { PayrollYear } from '../../src/lib/payrollYear';
import { defineEntry } from '../types';
import {
  PAYROLL_YEAR_CA,
  PAYROLL_YEAR_LATE,
  PAYROLL_YEAR_NONPROFIT,
} from '../sample/payrollYear';

const sheet = (year: PayrollYear, nonprofit = false) =>
  h(PayrollYearSheet, { year, nonprofit });

/** Box c known (employee totals kept) and a locality, with long names. */
const KEPT: PayrollYear = {
  ...PAYROLL_YEAR_CA,
  w2Totals: {
    ...PAYROLL_YEAR_CA.w2Totals,
    w3: {
      ...PAYROLL_YEAR_CA.w2Totals.w3,
      c: 5,
      localities: [
        {
          locality: 'PHILADELPHIAWAGETAXDISTRICT',
          '18': '987654321.00',
          '19': '12345678.00',
        },
      ],
    },
  },
};

export default defineEntry({
  id: 'payroll-year-sheet',
  title: 'US payroll year',
  group: 'Statements',
  source: 'PayrollYearSheet.vue',
  about:
    'A US payroll year, a preview (issue 103, ui r150): Form 940 by line in the IRS’s words with Schedule A, the runs not given a state and Part 5; the FUTA deposits by quarter (carried under $500, late); its ties to the books in plain words; and the W-3’s totals tied to the four Forms 941. Nothing per person.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'California at 1.5%: FUTA Payable short by exactly the credit reduction, deposits carried to the fourth quarter',
      render: () => sheet(PAYROLL_YEAR_CA),
    },
    {
      id: 'late-unallocated',
      kind: 'other',
      label:
        'The first quarter deposited 4 days late; a run naming CA and NV, not given a state',
      render: () => sheet(PAYROLL_YEAR_LATE),
    },
    {
      id: 'nonprofit',
      kind: 'other',
      label: 'A 501(c)(3): no Form 940; the W-3 still shows',
      render: () => sheet(PAYROLL_YEAR_NONPROFIT, true),
    },
    {
      id: 'kept-locality',
      kind: 'long',
      label:
        'Box c known (employee totals kept); a long locality and large amounts (they wrap)',
      render: () => sheet(KEPT),
    },
  ],
  notApplicable: {
    focus:
      'Nothing on the sheet takes focus but its scrolling tables: it reads only.',
    disabled:
      'Nothing to act on: the page’s Quarter/Year choice, Show, CSV and Print sit above it.',
    loading:
      'Shown once the page has read the two year views, never on its own.',
    error:
      'The page says the views’ refusals (not a US company, a year outside the rates table) above the sheet.',
  },
});
