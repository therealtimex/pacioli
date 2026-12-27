import { h } from 'vue';
import GstF5Sheet from '../../src/components/GstF5Sheet.vue';
import type { GstF5InvoiceNow, GstF5Return } from '../../src/lib/gstF5';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  GST_F5_BEFORE_INVOICENOW,
  GST_F5_CLAIMABLE,
  GST_F5_ISSUES,
  GST_F5_MANY,
  GST_F5_NIL,
  GST_F5_OPEN,
  GST_F5_QUARTER,
  GST_F5_SG9A,
  GST_F5_SG9B,
  GST_F5_UNREGISTERED,
  IN_ALL_REVERSED,
  IN_COMPANY_ONLY,
  IN_DOCUMENTS_ONLY,
  IN_NONE,
  IN_NOT_READY,
  IN_READY,
  IN_READY_REVERSED,
  IN_REVERSED_LEAVING,
  IN_UNCODED_ONLY,
} from '../sample/gstF5';

const sheet = (ret: GstF5Return) => h(GstF5Sheet, { ret });
/**
 * Issue 120, InvoiceNow slice 1 (its screen): the sheet with the view's
 * `invoiceNow`, signed in as `who` (drawn alone: one page, one session).
 */
const withInvoiceNow =
  (
    ret: GstF5Return,
    invoiceNow: GstF5InvoiceNow,
    who: SampleSession = SIGNED_IN.owner
  ) =>
  () =>
    as(who, () => h(GstF5Sheet, { ret, invoiceNow }));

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
    'Singapore’s GST F5 return, a preview (issue 120 SG7; SG9a part 2: Boxes 9 and 17, the InvoiceNow note, the issues counted; SG9b: Box 14 with a reverse-charge code, TXCA and TXRC-TS in the tie; InvoiceNow slice 1: the readiness in the note, and “InvoiceNow data” at the end when not ready): the state line, the 21 boxes in IRAS’s order with the figure to type (the books’ exact amount under the whole-dollar boxes, Box 8’s direction in words, the boxes not from the books muted), the tie of Boxes 6 and 7 to the books with each difference linked, the lines with no GST code and their way out, and what to look at.',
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
      id: 'many-issues',
      kind: 'long',
      label:
        '54 invoices whose base is read anew, and 54 discounts: both folded',
      render: () => sheet(GST_F5_MANY),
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
    {
      id: 'invoicenow-not-ready',
      kind: 'other',
      label:
        'InvoiceNow, not ready: the company’s details and documents (the status line, then “InvoiceNow data” after “To look at”, every block)',
      render: withInvoiceNow(GST_F5_QUARTER, IN_NOT_READY),
      alone: true,
    },
    {
      id: 'invoicenow-company',
      kind: 'other',
      label: 'InvoiceNow, not ready: only the company’s details',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_COMPANY_ONLY),
      alone: true,
    },
    {
      id: 'invoicenow-documents',
      kind: 'other',
      label:
        'InvoiceNow, not ready: only documents, the uncoded one in the status line',
      render: withInvoiceNow(GST_F5_QUARTER, IN_DOCUMENTS_ONLY),
      alone: true,
    },
    {
      id: 'invoicenow-uncoded',
      kind: 'other',
      label:
        'InvoiceNow: only a document whose scope isn’t known, the link to the uncoded lines; no section',
      render: withInvoiceNow(GST_F5_QUARTER, IN_UNCODED_ONLY),
      alone: true,
    },
    {
      id: 'invoicenow-ready',
      kind: 'other',
      label:
        'InvoiceNow, ready, with what Pacioli can’t record yet; no section',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_READY),
      alone: true,
    },
    {
      id: 'invoicenow-ready-reversed',
      kind: 'other',
      label:
        'InvoiceNow, ready with 2 reversed documents (state 4): the exception inside the ready sentence, See them; the section with its tail only',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_READY_REVERSED),
      alone: true,
    },
    {
      id: 'invoicenow-ready-reversed-viewer',
      kind: 'other',
      label: 'InvoiceNow, ready with 2 reversed documents, a viewer: the same',
      render: withInvoiceNow(
        GST_F5_CLAIMABLE,
        IN_READY_REVERSED,
        SIGNED_IN.viewer
      ),
      alone: true,
    },
    {
      id: 'invoicenow-ready-reversed-vi',
      kind: 'other',
      label: 'InvoiceNow, ready with 2 reversed documents, in Vietnamese',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_READY_REVERSED, {
        ...SIGNED_IN.owner,
        lang: 'vi',
      }),
      alone: true,
    },
    {
      id: 'invoicenow-ready-reversed-pl',
      kind: 'other',
      label: 'InvoiceNow, ready with 2 reversed documents, in Polish',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_READY_REVERSED, {
        ...SIGNED_IN.owner,
        lang: 'pl',
      }),
      alone: true,
    },
    {
      id: 'invoicenow-all-reversed',
      kind: 'other',
      label:
        'InvoiceNow, ready with every in-scope document reversed: its own sentence, See them; the section with its tail only',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_ALL_REVERSED),
      alone: true,
    },
    {
      id: 'invoicenow-all-reversed-viewer',
      kind: 'other',
      label: 'InvoiceNow, every in-scope document reversed, a viewer: the same',
      render: withInvoiceNow(
        GST_F5_CLAIMABLE,
        IN_ALL_REVERSED,
        SIGNED_IN.viewer
      ),
      alone: true,
    },
    {
      id: 'invoicenow-reversed-leaving',
      kind: 'other',
      label:
        'InvoiceNow, ready with a reversed sale and its credit note, which itself lacks data (state 8): both named, the count 2',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_REVERSED_LEAVING),
      alone: true,
    },
    {
      id: 'invoicenow-reversed-leaving-viewer',
      kind: 'other',
      label: 'InvoiceNow, the same for a viewer',
      render: withInvoiceNow(
        GST_F5_CLAIMABLE,
        IN_REVERSED_LEAVING,
        SIGNED_IN.viewer
      ),
      alone: true,
    },
    {
      id: 'invoicenow-none',
      kind: 'other',
      label: 'InvoiceNow: nothing in scope; no section',
      render: withInvoiceNow(GST_F5_CLAIMABLE, IN_NONE),
      alone: true,
    },
    {
      id: 'invoicenow-viewer',
      kind: 'other',
      label: 'InvoiceNow, not ready, a viewer',
      render: withInvoiceNow(GST_F5_QUARTER, IN_NOT_READY, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'invoicenow-vi',
      kind: 'other',
      label: 'InvoiceNow, not ready, in Vietnamese',
      render: withInvoiceNow(GST_F5_QUARTER, IN_NOT_READY, {
        ...SIGNED_IN.owner,
        lang: 'vi',
      }),
      alone: true,
    },
    {
      id: 'invoicenow-pl',
      kind: 'other',
      label: 'InvoiceNow, not ready, in Polish',
      render: withInvoiceNow(GST_F5_QUARTER, IN_NOT_READY, {
        ...SIGNED_IN.owner,
        lang: 'pl',
      }),
      alone: true,
    },
    {
      id: 'before-invoicenow',
      kind: 'other',
      label:
        'A period ending before 1 November 2025: the InvoiceNow note alone, no status line',
      render: () => sheet(GST_F5_BEFORE_INVOICENOW),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links to entries and invoices.',
    loading: 'Shown once the page has read the return, never on its own.',
    error:
      'The page says the view’s refusal (a period before 2024, a company not in Singapore) and its errors above the sheet.',
  },
});
