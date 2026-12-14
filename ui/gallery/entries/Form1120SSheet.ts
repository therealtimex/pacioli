import { h } from 'vue';
import Form1120SSheet from '../../src/components/Form1120SSheet.vue';
import type { Form1120S } from '../../src/lib/form1120s';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import { FORM_1120S_CORP, FORM_1120S_NO_AAA } from '../sample/form1120s';

const sheet = (f: Form1120S) => h(Form1120SSheet, { f });

/** No checks: the section is hidden (Product/UX Q2). */
const NO_CHECKS: Form1120S = { ...FORM_1120S_CORP, checks: [] };

/** A long, unbroken shareholder name and a large distribution (it wraps). */
const LONG: Form1120S = {
  ...FORM_1120S_CORP,
  checks: [
    {
      ...FORM_1120S_CORP.checks[0],
      shareholder: LONG_WORD,
      amount: '987654321.00',
    },
  ],
  k1: [{ ...FORM_1120S_CORP.k1![0], shareholder: LONG_WORD }],
};

/**
 * ui r163b: the year's shareholders not all recorded: no K-1s, the view's
 * sentence in their place (the view sends k1: null).
 */
const NO_K1: Form1120S = {
  ...FORM_1120S_CORP,
  k1: null,
  k1Note:
    'No shareholders are recorded for this year: the owner records them on the Shareholders page, under Lists; the K-1s come then.',
};

export default defineEntry({
  id: 'form-1120-s-sheet',
  title: 'Form 1120-S (S corporation)',
  group: 'Statements',
  source: 'Form1120SSheet.vue',
  about:
    'A US S corporation’s Form 1120-S, a preview (issue 101, ui r161): the distribution checks for the preparer first (in the approval card’s words, with the owner’s way to settle one in Settings), page 1 by line, meals, Schedule K tied to the books by line 18, which schedules, Schedules L and M-1, Schedule M-2’s column (a) with line 1 by how it is known and the year’s distributions, each shareholder’s K-1, and what the preparer decides.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A synthetic 2025 S corporation with two shareholders (60/40): the AAA stated, no payroll codes yet, distributions out of proportion',
      render: () => sheet(FORM_1120S_CORP),
    },
    {
      id: 'no-aaa',
      kind: 'other',
      label:
        'No opening AAA stated: line 1 isn’t known, and whether the distributions go beyond the AAA can’t be told',
      render: () => sheet(FORM_1120S_NO_AAA),
    },
    {
      id: 'no-checks',
      kind: 'other',
      label: 'Nothing to check: the checks section is hidden',
      render: () => sheet(NO_CHECKS),
    },
    {
      id: 'no-k1',
      kind: 'other',
      label:
        'The year’s shareholders not all recorded: no K-1s, the view’s sentence in their place',
      render: () => sheet(NO_K1),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken shareholder name and a large amount',
      render: () => sheet(LONG),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on: a read-only preview.',
    focus:
      'Its only controls are the Not final button, the Use the books’ depreciation link and the owner’s links to Settings; none takes focus on its own.',
    loading: 'Shown once the page has read the summary, never on its own.',
    error:
      'The page says the view’s refusals (a year not in the table, a company that isn’t an S corporation throughout the year) and its errors above the sheet.',
  },
});
