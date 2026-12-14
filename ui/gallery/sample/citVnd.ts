import type { CitLedger, CitVndSource } from '../../src/lib/citVnd';
import { CIT_RETURN_PAYABLE } from './citReturn';
import { CIT_2026_SHORT } from './pitReturn';
export const CIT_USD_LEDGER: CitLedger = {
  currency: 'USD',
  account: '3334',
  ties: true,
  opening: '100',
  setAside: '500',
  fctWithheld: '80',
  paidInYear: '300',
  fctPaidInYear: '50',
  closing: '330',
  entries: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-SAMPLE-1001',
      date: '2026-03-31',
      amount: '500',
      side: 'credit',
    },
  ],
  payments: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-SAMPLE-1002',
      date: '2026-04-10',
      amount: '300',
      side: 'debit',
    },
  ],
  differences: [],
  fct: {
    stated: true,
    withheld: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-SAMPLE-1003',
        date: '2026-05-01',
        amount: '80',
        side: 'credit',
      },
    ],
    payments: [
      {
        schemaName: 'JournalEntry',
        name: 'JV-SAMPLE-1004',
        date: '2026-05-10',
        amount: '50',
        side: 'debit',
      },
    ],
  },
};
export const CIT_VND_SOURCE: CitVndSource = {
  asEntered: 2,
  converted: 18,
  documents: Array.from({ length: 18 }, (_, i) => ({
    referenceType: 'JournalEntry',
    referenceName: `JV-SAMPLE-${1100 + i}`,
    date: '2026-07-01',
    basis: 'recorded',
    rate: '26000',
    source: 'Sample bank rate publication',
    history:
      i < 5
        ? [
            { rate: '25000', source: 'Sample original publication' },
            { rate: '26000', source: 'Sample revised publication' },
          ]
        : [],
  })),
  excluded: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-SAMPLE-1199',
      date: '2026-12-31',
      amount: '-50',
      kind: 'gain',
    },
  ],
};
export const CIT_USD_RETURN = {
  ...CIT_RETURN_PAYABLE,
  ledger: CIT_USD_LEDGER,
  vndFrom: CIT_VND_SOURCE,
  q1SetAside: '12500000',
};
export const CIT_USD_QUARTERS = {
  ...CIT_2026_SHORT,
  ledger: CIT_USD_LEDGER,
  vndFrom: CIT_VND_SOURCE,
};
