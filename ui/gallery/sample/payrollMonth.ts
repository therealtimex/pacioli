import type { PayrollMonth } from '../../src/lib/view';

/** Issue 438: agent-tools/payroll/olderRules.ts. Made-up entries. */
export const HAS_ONE: PayrollMonth = {
  month: '2026-12',
  already: [
    { name: 'JV-1012', status: 'Posted' },
    { name: 'JV-1014', status: 'Draft' },
  ],
  note: '',
};
export const BY_OLDER_RULES: PayrollMonth = {
  month: '2026-11',
  already: [],
  older: {
    employeeInsurance: '361000',
    employerInsurance: '779000',
    tradeUnionFee: '0',
    taxTooMuch: '72200',
  },
  note: '',
};
/** 47 million for February 2027: too little, and too much. */
export const BOTH_WAYS: PayrollMonth = {
  month: '2027-02',
  already: [],
  older: {
    employeeInsurance: '19000',
    employerInsurance: '-53000',
    tradeUnionFee: '4000',
    taxTooMuch: '1900',
  },
  note: '',
};
