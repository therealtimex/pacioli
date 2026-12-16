import { h } from 'vue';
import ScheduleCSheet from '../../src/components/ScheduleCSheet.vue';
import type { ScheduleC } from '../../src/lib/scheduleC';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  SCHEDULE_C_CONSULTANT,
  SCHEDULE_C_SHOP,
  SCHEDULE_C_SHOP_OVER,
} from '../sample/scheduleC';

const sheet = (sc: ScheduleC) => h(ScheduleCSheet, { sc });

/** A long, unbroken account name on no line, and a large amount (it wraps). */
const LONG: ScheduleC = {
  ...SCHEDULE_C_SHOP,
  unmapped: [
    {
      account: LONG_WORD,
      accountNumber: null,
      rootType: 'Expense',
      amount: '987654321.00',
    },
  ],
};

export default defineEntry({
  id: 'schedule-c-sheet',
  title: 'Schedule C (Form 1040)',
  group: 'Statements',
  source: 'ScheduleCSheet.vue',
  about:
    'A US sole proprietor’s Schedule C, a preview (issue 99): Parts I, II and III by line as the 2026 form prints them, each with its accounts and why they’re there, meals halved on 24b, line 30 for the preparer, line 31 tied to the year’s profit and loss with each difference named, the accounts on no line, and the 1099s received.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'The issue’s consultant: 96,000 in fees, software on 18, meals halved: line 31 is 91,000',
      render: () => sheet(SCHEDULE_C_CONSULTANT),
    },
    {
      id: 'shop',
      kind: 'other',
      label:
        'A shop: stock (Part III), returns, an account on no line, entertainment and the owner’s health insurance outside, two 1099s',
      render: () => sheet(SCHEDULE_C_SHOP),
    },
    {
      id: 'statement',
      kind: 'other',
      label:
        'issue 174: the 1099-NEC above line 1: the match, the statement to attach with its draft, and the 1099-K note',
      render: () => sheet(SCHEDULE_C_SHOP_OVER),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on the statement’s Copy',
      focus: '[data-test=schedule-c-copy]',
      render: () => sheet(SCHEDULE_C_SHOP_OVER),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken account name and a large amount (it wraps)',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on: a read-only preview.',
    loading: 'Shown once the page has read the summary, never on its own.',
    error:
      'The page says the view’s refusal (a year not in the table, a company that isn’t a sole proprietor) and its errors above the sheet.',
  },
});
