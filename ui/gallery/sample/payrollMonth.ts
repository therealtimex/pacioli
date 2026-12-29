import type { PayrollMonth } from '../../src/lib/view';

/** Issue 438: agent-tools/payroll/olderRules.ts. Made-up entries. */
export const HAS_ONE: PayrollMonth = {
  month: '2026-12',
  already: [
    { name: 'JV-1012', status: 'Posted', people: 0 },
    { name: 'JV-1014', status: 'Draft', people: null },
  ],
  note: '',
};
/** December's salary was paid on 5 January, this bonus on 20 January. */
export const PAID_TOGETHER: PayrollMonth = {
  month: '2027-01',
  already: [{ name: 'JV-1021', status: 'Draft', people: 1 }],
  together: {
    month: '2027-01',
    people: 3,
    missing: '4185000',
    isOneRunPossible: false,
    entries: [
      { name: 'JV-1019', status: 'Posted' },
      { name: 'JV-1021', status: 'Draft' },
    ],
  },
  note: '',
};
/** The agent told what was paid earlier, and Pacioli has the same. */
export const TOLD: PayrollMonth = {
  month: '2027-01',
  already: [],
  told: {
    month: '2027-01',
    people: 3,
    paid: '60000000',
    taxWithheld: '360000',
    unknown: 0,
    otherPerson: 0,
  },
  note: '',
};
export const TOLD_OTHERWISE: PayrollMonth = {
  month: '2027-01',
  already: [],
  told: {
    month: '2027-01',
    people: 5,
    paid: '100000000',
    taxWithheld: '2400000',
    unknown: 1,
    otherPerson: 1,
    differs: {
      told: { people: 2, paid: '40000000', taxWithheld: '2040000' },
      inPacioli: { people: 2, paid: '40000000', taxWithheld: '240000' },
    },
  },
  note: '',
};
/** Perhaps paid in one month: a day of payment is missing. */
export const DAY_MISSING: PayrollMonth = {
  month: '2026-12',
  already: [{ name: 'JV-1032', status: 'Posted', people: 2 }],
  dayMissing: [
    {
      month: '2026-12',
      entries: ['JV-1032'],
      without: ['JV-1035'],
      isOwn: true,
    },
  ],
  note: '',
};
/** Neither is posted: one run for both. */
export const ONE_RUN: PayrollMonth = {
  month: '2026-12',
  already: [{ name: 'JV-1017', status: 'Draft', people: 1 }],
  together: {
    month: '2026-12',
    people: 1,
    missing: '1395000',
    isOneRunPossible: true,
    entries: [{ name: 'JV-1017', status: 'Draft' }],
  },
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
