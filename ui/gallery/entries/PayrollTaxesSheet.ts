import { h } from 'vue';
import PayrollTaxesSheet from '../../src/components/PayrollTaxesSheet.vue';
import type { PayrollTaxes } from '../../src/lib/payrollTaxes';
import { defineEntry } from '../types';
import {
  PAYROLL_Q1_LATE,
  PAYROLL_Q2_SWITCH,
  PAYROLL_Q3_SEMIWEEKLY,
  PAYROLL_UNKNOWN,
} from '../sample/payrollTaxes';

const sheet = (taxes: PayrollTaxes) => h(PayrollTaxesSheet, { taxes });

/** Large amounts, several states and a long locality code (they wrap). */
const LONG: PayrollTaxes = {
  ...PAYROLL_Q2_SWITCH,
  liabilities: {
    ...PAYROLL_Q2_SWITCH.liabilities,
    agencies: [
      ...PAYROLL_Q2_SWITCH.liabilities.agencies,
      {
        agency: 'Locality: PHILADELPHIAWAGETAXDISTRICT',
        form: null,
        accounts: [],
        opening: '987654321.00',
        accrued: '123456789.00',
        paid: '111111111.00',
        closing: '999999999.00',
        deposits: [
          { date: '2026-04-15', amount: '55555555.00' },
          { date: '2026-05-15', amount: '55555556.00' },
        ],
      },
    ],
  },
};

export default defineEntry({
  id: 'payroll-taxes-sheet',
  title: 'US payroll taxes',
  group: 'Statements',
  source: 'PayrollTaxesSheet.vue',
  about:
    'A quarter’s US payroll taxes, a preview (issue 103): the deposit schedule and why (lookback, the $100,000 day), the deposits due with paid, late, short, unpaid or open in words, Form 941 by line with line 16, its ties to the books said plainly, and what’s owed by agency.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Monthly; February’s deposit 2 days late; every tie clean',
      render: () => sheet(PAYROLL_Q1_LATE),
    },
    {
      id: 'switch',
      kind: 'other',
      label:
        'A $100,000 day: due next business day (short), semiweekly after; line 16 Schedule B',
      render: () => sheet(PAYROLL_Q2_SWITCH),
    },
    {
      id: 'semiweekly',
      kind: 'other',
      label: 'Semiweekly all quarter after the $100,000 day; no payroll',
      render: () => sheet(PAYROLL_Q3_SEMIWEEKLY),
    },
    {
      id: 'unknown',
      kind: 'other',
      label:
        'The books don’t reach the lookback and nothing is stated: no dues',
      render: () => sheet(PAYROLL_UNKNOWN),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Large amounts and a long locality (they wrap)',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    focus: 'Nothing on the sheet takes focus: it reads only.',
    disabled: 'Nothing to act on: the page’s Show, CSV and Print sit above it.',
    loading: 'Shown once the page has read the three views, never on its own.',
    error:
      'The page says the views’ refusals (not a US company, a year outside the rates table) above the sheet.',
  },
});
