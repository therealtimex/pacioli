import { h } from 'vue';
import Form1120Sheet from '../../src/components/Form1120Sheet.vue';
import type { Form1120 } from '../../src/lib/form1120';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  FORM_1120_CORP,
  FORM_1120_NOT_FINAL,
  FORM_1120_TAX_DEPRECIATION,
} from '../sample/form1120';

const sheet = (f: Form1120) => h(Form1120Sheet, { f });

/** No federal income tax account named: no installments, no total. */
const NO_TAX_ACCOUNT: Form1120 = {
  ...FORM_1120_CORP,
  estimatedTax: {
    ...FORM_1120_CORP.estimatedTax,
    accounts: [],
    payments: [],
    total: '0.00',
  },
};

/** A short first year: six months. */
const SHORT_YEAR: Form1120 = {
  ...FORM_1120_CORP,
  fromDate: '2025-07-01',
  months: 6,
};

/** A long, unbroken account name on no line, and a large amount (it wraps). */
const LONG: Form1120 = {
  ...FORM_1120_NOT_FINAL,
  unmapped: [
    {
      account: LONG_WORD,
      accountNumber: null,
      rootType: 'Expense',
      amount: '987654321.00',
      why: 'on no line yet: choose its Form 1120 line',
    },
  ],
};

export default defineEntry({
  id: 'form-1120-sheet',
  title: 'Form 1120 (C corporation)',
  group: 'Statements',
  source: 'Form1120Sheet.vue',
  about:
    'A US C corporation’s Form 1120, a preview (issue 102, ui r159): page 1 by line as the 2025 form prints it (English, with the session’s words under it in vi and pl), meals, line 28 tied to the books’ net income with each difference named (never “explained” while an account is on no line), the accounts outside and on no line, which schedules, Schedules L, M-1 and M-2, the estimated tax paid for Schedule J line 14, and what the preparer decides.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A synthetic 2025 corporation: 250,000 in sales, entertainment outside, a dividend, three estimated tax payments (one after the 4th installment)',
      render: () => sheet(FORM_1120_CORP),
    },
    {
      id: 'not-final',
      kind: 'other',
      label:
        'One account on no line: the tie adds up, but line 28 isn’t final (Not final, and no “explained”)',
      render: () => sheet(FORM_1120_NOT_FINAL),
    },
    {
      id: 'tax-depreciation',
      kind: 'other',
      label:
        'Tax depreciation of 7,000.00 entered for this preview, with the way back to the books’',
      render: () => sheet(FORM_1120_TAX_DEPRECIATION),
    },
    {
      id: 'no-tax-account',
      kind: 'other',
      label: 'No federal income tax account named: no installments, no total',
      render: () => sheet(NO_TAX_ACCOUNT),
    },
    {
      id: 'short-year',
      kind: 'other',
      label: 'A short year of six months, said under the dates',
      render: () => sheet(SHORT_YEAR),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken account name on no line and a large amount',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on: a read-only preview.',
    focus:
      'Its only controls are the Not final button (it moves focus to the accounts on no line, on the page) and the Use the books’ depreciation link; neither takes focus on its own.',
    loading: 'Shown once the page has read the summary, never on its own.',
    error:
      'The page says the view’s refusals (a year not in the table, a company that isn’t a C corporation on the year’s last day) and its errors above the sheet.',
  },
});
