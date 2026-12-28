/**
 * Issue 419: a synthetic company from Frappe Books whose accounts for VAT have
 * no number, as the settings' `vatNumbers` gives it (agent-tools/vat/vatNumbers.ts).
 */
import type {
  VatAccountLook,
  VatNumbersPage,
  VatNumbersPreview,
} from '../../src/lib/vatNumbers';
import { FILED_NONE } from './vatFiled';

const MONTHS = ['2026-07', '2026-08', '2026-09'];
export const OUTPUT: VatAccountLook = {
  account: 'VAT on sales (sample)',
  rootType: 'Liability',
  sales: 12,
  purchases: 0,
  months: MONTHS.map((month) => ({
    month,
    sales: '20000000.00',
    purchases: '0.00',
  })),
  others: [
    { year: '2025', entries: 1, amount: '-3000000.00' },
    { year: '2026', entries: 4, amount: '-41000000.00' },
  ],
  balance: '-16000000.00',
  notDeducted: [],
};
export const INPUT: VatAccountLook = {
  account: 'VAT on purchases (sample)',
  rootType: 'Asset',
  sales: 0,
  purchases: 1,
  months: [{ month: '2026-08', sales: '0.00', purchases: '7000000.00' }],
  others: [],
  balance: '7000000.00',
  notDeducted: [],
};
export const NUMBERS: VatNumbersPage = {
  cannot: null,
  numbers: [
    {
      number: '33311',
      holder: null,
      holderFree: null,
      proposed: OUTPUT.account,
    },
    { number: '1331', holder: null, holderFree: null, proposed: INPUT.account },
  ],
  accounts: [OUTPUT, INPUT],
  given: [],
  direct: false,
};
/** Two accounts for one number: none is proposed. */
export const NUMBERS_TWO: VatNumbersPage = {
  ...NUMBERS,
  numbers: [NUMBERS.numbers[0], { ...NUMBERS.numbers[1], proposed: null }],
  accounts: [OUTPUT, INPUT, { ...INPUT, account: 'VAT on imports (sample)' }],
};
export const NUMBERS_BOTH: VatNumbersPage = {
  ...NUMBERS,
  numbers: NUMBERS.numbers.map((n) => ({ ...n, proposed: null })),
  accounts: [{ ...OUTPUT, account: 'VAT (sample)', purchases: 9 }],
};
export const NUMBERS_NO_METHOD: VatNumbersPage = {
  ...NUMBERS,
  cannot: { reason: 'VAT_METHOD_NOT_SAVED', message: '' },
};
export const NUMBERS_GIVEN: VatNumbersPage = {
  cannot: null,
  numbers: NUMBERS.numbers.map((n) => ({
    ...n,
    holder: n.proposed,
    holderFree: false,
    proposed: null,
  })),
  accounts: [],
  given: NUMBERS.numbers.map((n) => ({
    number: n.number,
    account: n.proposed!,
  })),
  direct: false,
};
export const NUMBERS_PREVIEW: VatNumbersPreview = {
  accounts: [
    { ...OUTPUT, number: '33311', replaces: null },
    { ...INPUT, number: '1331', replaces: null },
  ],
  own: null,
  intoCost: false,
  beforeFirst: null,
  needs: '0.4.78',
  askAgain: [],
  sameCodeInName: [],
  notCounted: [],
  state: 'a'.repeat(64),
};
/** With an unused account in the way, a liability, and bills not deducted. */
export const NUMBERS_PREVIEW_MORE: VatNumbersPreview = {
  ...NUMBERS_PREVIEW,
  sameCodeInName: [{ number: '1331', accounts: ['1331 - Old (sample)'] }],
  notCounted: ['1331 - Old (sample)', 'VAT 8% (sample)'],
  accounts: [
    { ...OUTPUT, number: '33311', replaces: '33311 (sample, unused)' },
    {
      ...INPUT,
      number: '1331',
      replaces: null,
      rootType: 'Liability',
      notDeducted: [
        { bill: 'PINV-1003', date: '2026-03-05', vat: '700000.00' },
        { bill: 'PINV-1007', date: '2026-05-11', vat: '300000.00' },
      ],
    },
  ],
};
/** VAT in the books before what the owner calls the first return. */
export const NUMBERS_PREVIEW_EARLY: VatNumbersPreview = {
  ...NUMBERS_PREVIEW,
  beforeFirst: {
    from: '2026-07-04',
    sales: '40000000.00',
    purchases: '7000000.00',
  },
};
/** June 2026: only [43] is asked. */
export const NUMBERS_FORM_JUNE = {
  ...FILED_NONE,
  period: '2026-06',
  to: '2026-06-30',
  dueOn: '2026-07-20',
  only43: true,
  now: null,
};
/** August 2026: the books can't say its [22]. */
export const NUMBERS_FORM_AUGUST = {
  ...FILED_NONE,
  now: { ...FILED_NONE.now!, net: '13000000.00', asks22: true },
};
