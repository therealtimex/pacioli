import { h } from 'vue';
import GstF5Sheet from '../../src/components/GstF5Sheet.vue';
import type { GstF5Return } from '../../src/lib/gstF5';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  GST_F5_CLAIMABLE,
  GST_F5_ISSUES,
  GST_F5_NIL,
  GST_F5_OPEN,
  GST_F5_QUARTER,
  GST_F5_SG9A,
  GST_F5_SG9B,
  GST_F5_UNREGISTERED,
} from '../sample/gstF5';

const sheet = (ret: GstF5Return) => h(GstF5Sheet, { ret });

/** A long, unbroken entry label and party, and large figures (it wraps). */
const LONG_RETURN: GstF5Return = {
  ...GST_F5_QUARTER,
  boxes: GST_F5_QUARTER.boxes.map((b) =>
    b.box === 1
      ? { ...b, toEnter: '987654321098', exact: '987654321098.99' }
      : b
  ),
  tie: [
    {
      ...GST_F5_QUARTER.tie[0],
      differences: [
        { ...GST_F5_QUARTER.tie[0].differences[0], label: LONG_WORD },
      ],
    },
    GST_F5_QUARTER.tie[1],
  ],
  uncodedLines: GST_F5_QUARTER.uncodedLines.map((l) => ({
    ...l,
    party: LONG_WORD,
  })),
};

export default defineEntry({
  id: 'gst-f5-sheet',
  title: 'GST F5 return (Singapore)',
  group: 'Statements',
  source: 'GstF5Sheet.vue',
  about:
    'Singapore’s GST F5 return, a preview (issue 120 SG7; SG9a part 2: Boxes 9 and 17, the InvoiceNow note, the issues counted; SG9b: Box 14 with a reverse-charge code, TXCA and TXRC-TS in the tie): the state line, the 21 boxes in IRAS’s order with the figure to type (the books’ exact amount under the whole-dollar boxes, Box 8’s direction in words, the boxes not from the books muted), the tie of Boxes 6 and 7 to the books with each difference linked, the lines with no GST code and their way out, and what to look at.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'A quarter that has ended, Box 8 payable: two lines with no GST code (a draft and a posted one), a journal entry making a difference, a payment to IRAS left out, a discount',
      render: () => sheet(GST_F5_QUARTER),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The entry that makes the difference, focused',
      render: () => sheet(GST_F5_QUARTER),
      focus: '[data-test="gst-f5-entry"]',
    },
    {
      id: 'claimable',
      kind: 'other',
      label:
        'Box 8 claimable from IRAS (no sign), every line coded, the books tie',
      render: () => sheet(GST_F5_CLAIMABLE),
    },
    {
      id: 'nil',
      kind: 'other',
      label: 'Box 8 nil: nothing to pay or claim',
      render: () => sheet(GST_F5_NIL),
    },
    {
      id: 'not-ended',
      kind: 'other',
      label: 'The quarter in progress: an info line, the boxes under it',
      render: () => sheet(GST_F5_OPEN),
    },
    {
      id: 'not-registered',
      kind: 'other',
      label: 'No GST registration number: one sentence, no boxes',
      render: () => sheet(GST_F5_UNREGISTERED),
    },
    {
      id: 'issues',
      kind: 'other',
      label:
        'A discount after tax, loyalty points, a negative Box 13, an account missing and an issue new to the page',
      render: () => sheet(GST_F5_ISSUES),
    },
    {
      id: 'sg9a',
      kind: 'other',
      label:
        'An ME purchase (Box 9), SRLVG sales (Box 17 yes, its value), the two customer-accounting issues and the line counting them; the InvoiceNow note above the muted note; a company set up before SG9b, so the tie names neither TXCA nor TXRC-TS',
      render: () => sheet(GST_F5_SG9A),
    },
    {
      id: 'sg9b',
      kind: 'other',
      label:
        'A TXCA purchase (IRAS’s Example 1) and a TXRC-TS purchase: Boxes 1 and 5 take both, Box 14 yes with its value, the muted note without Box 14; the tie names both codes, its header wrapping after a comma at 390 px, and its intro adds their sentence',
      render: () => sheet(GST_F5_SG9B),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A long, unbroken entry label and party, and a large figure (it wraps)',
      render: () => sheet(LONG_RETURN),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries and invoices.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says the view’s refusal (a period before 2024, a company not in Singapore) and its errors above the sheet.',
  },
});
