import { h } from 'vue';
import Form1065Sheet from '../../src/components/Form1065Sheet.vue';
import type { Form1065 } from '../../src/lib/form1065';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { FORM_1065_CHECKS, FORM_1065_HARBOR } from '../sample/form1065';

const sheet = (f: Form1065) => h(Form1065Sheet, { f });

/** A long, unbroken partner name and a large amount (it wraps). */
const LONG: Form1065 = {
  ...FORM_1065_CHECKS,
  checks: [
    {
      ...FORM_1065_CHECKS.checks[0],
      partner: LONG_WORD,
      note: `${LONG_WORD} is named on a partner account but isn't recorded as a partner.`,
    },
    { ...FORM_1065_CHECKS.checks[1], amount: '987654321.00' },
  ],
  k1: [{ ...FORM_1065_HARBOR.k1[0], partner: LONG_WORD }],
};

export default defineEntry({
  id: 'form-1065-sheet',
  title: 'Form 1065 (partnership)',
  group: 'Statements',
  source: 'Form1065Sheet.vue',
  about:
    'A US partnership’s Form 1065, a preview (issue 100 P5, ui r162): the checks on these figures first (named in the owner’s words, with the owner’s way to record a partner in Settings, or that the agent can draft the correction), page 1 by line, Schedule K, the Analysis of Net Income tied to the books, Schedule B question 4, Schedules L, M-1 and M-2, each partner’s K-1 (items G, J and L, the boxes, box 14 code A), and what the preparer decides.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A synthetic 2025 partnership, closed: a general partner (60%) and a limited partner (40%); nothing to check',
      render: () => sheet(FORM_1065_HARBOR),
    },
    {
      id: 'checks',
      kind: 'other',
      label:
        'Checks found: a name that isn’t a recorded partner, capital rows naming no partner, box 1 off by a cent; the unrecorded partner’s K-1 marked',
      render: () => sheet(FORM_1065_CHECKS),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken partner name and a large amount',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on: a read-only preview.',
    focus:
      'Its only controls are the Not final button and the owner’s link to Settings; none takes focus on its own.',
    loading: 'Shown once the page has read the summary, never on its own.',
    error:
      'The page says the view’s refusals (a year not in the table, a company that isn’t a partnership throughout the year, no partners recorded) and its errors above the sheet.',
  },
});
