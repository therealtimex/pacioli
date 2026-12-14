import { h } from 'vue';
import InvoiceNowReadiness from '../../src/components/InvoiceNowReadiness.vue';
import type { GstF5InvoiceNow } from '../../src/lib/gstF5';
import { as, SIGNED_IN } from '../as';
import type { SampleSession } from '../as';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  IN_ALIGNED,
  IN_ALIGNED_CUSTOMER_NUMBER,
  IN_COMPANY_ONLY,
  IN_CUSTOMERS,
  IN_DOCUMENTS_ONLY,
  IN_MANY,
  IN_NOT_READY,
  IN_NOTES_MARKED,
  IN_OLDER_CONFIRM,
  IN_OLDER_DEBIT_NOTE,
  IN_OLDER_MANY,
  IN_OLDER_MANY_CUSTOMERS,
  IN_OLDER_MIXED,
  IN_READ_FROM,
  IN_STORED,
} from '../sample/gstF5';

/** The section as the F5 page draws it, signed in as `who`. */
const section =
  (
    data: GstF5InvoiceNow & { readFrom?: string },
    who: SampleSession = SIGNED_IN.owner
  ) =>
  () =>
    as(who, () => h(InvoiceNowReadiness, { data, uncodedListed: true }));

/** Long, unbroken party names: they wrap. */
const LONG_PARTIES: GstF5InvoiceNow = {
  ...IN_MANY,
  documents: IN_MANY.documents.map((d, i) =>
    i % 7 ? d : { ...d, party: LONG_WORD }
  ),
};

export default defineEntry({
  id: 'invoice-now-readiness',
  title: 'InvoiceNow data (Singapore)',
  group: 'Statements',
  source: 'InvoiceNowReadiness.vue',
  about:
    'Issue 120: the end of the GST F5 page when the period’s invoices and purchases aren’t ready for InvoiceNow. The section only checks the data; the agent can make InvoiceNow files for some sales, and Pacioli sends nothing. The company’s lacks with their way out; the documents to correct, the sales whose customer to check, and those that need details added, each lack in the page’s words; ten rows, then Show all; what isn’t in scope or wasn’t checked. In1c: in2a’s stored fields (the party’s UEN, the Peppol ID, the UUID, unit codes), an older document’s UEN with the owner’s own way out: when it is the only lack, in Confirm older UENs, one row per party. L20: a Peppol ID not in IMDA’s form, a line posted at another GST rate, a customer GST number not kept at posting; for the owner, links to the party’s confirm page. L24: a quarter starting before 1 November 2025 says it was read from that day. L25: a credit note’s rate line says the fact only (its note line asks the accountant), a note listed by document is marked, a correction group with a row that lacks nothing opens “Already posted”. Not printed.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label:
        'Not ready, every block: the company (no UEN, no postal code), to correct (a credit note among them), a customer to check, suppliers’ GST numbers to add',
      render: section(IN_NOT_READY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The heading, focused, as the status line’s link leaves it',
      render: section(IN_NOT_READY),
      focus: '#gst-f5-invoice-now-data',
    },
    {
      id: 'company-only',
      kind: 'other',
      label:
        'Only the company lacks (no UEN, no address); nine documents wait on it',
      render: section(IN_COMPANY_ONLY),
    },
    {
      id: 'documents-only',
      kind: 'other',
      label:
        'Only documents: a foreign-currency sale with no rate, a supplier with no address, one with no GST number (the details named generally)',
      render: section(IN_DOCUMENTS_ONLY),
    },
    {
      id: 'long',
      kind: 'long',
      label:
        'A large quarter: more than ten in a group (Show all), 30 not listed, long party names',
      render: section(LONG_PARTIES),
    },
    {
      id: 'customers',
      kind: 'other',
      label:
        '“Check the customer” at its edges (Issue 120 sweep-3a2): thirteen customers, so “Show all 13 customers”; a credit note between a customer’s sales; a row of nine documents that wraps, never inside a number or a mark',
      render: section(IN_CUSTOMERS),
    },
    {
      id: 'customers-pl',
      kind: 'other',
      label:
        'Polish: the same, with the credit note’s longer mark (“faktura korygująca sprzedaży”)',
      render: section(IN_CUSTOMERS, { ...SIGNED_IN.owner, lang: 'pl' }),
      alone: true,
    },
    {
      id: 'stored',
      kind: 'other',
      label:
        'Issue 120 in1c, each stored field lacking: no Peppol ID; UENs posted without (to check, to correct); no UUID (report it); a unit with no code; an older sale’s UEN only the owner confirms (Confirm older UENs)',
      render: section(IN_STORED),
    },
    {
      id: 'older-confirm',
      kind: 'other',
      label:
        'After the upgrade: 20 older documents from 5 parties, each lacking only the owner’s confirmation of its UEN: one row per party, the owner’s line once',
      render: section(IN_OLDER_CONFIRM),
    },
    {
      id: 'older-debit-note',
      kind: 'other',
      label:
        'The same, and a supplier’s debit note posted before Pacioli kept the UEN: the supplier’s row in Confirm older UENs lists it marked “(debit note)”',
      render: section(IN_OLDER_DEBIT_NOTE),
      alone: true,
    },
    {
      id: 'older-mixed',
      kind: 'other',
      label:
        'The same, and one purchase from a supplier with no GST number: the agent’s row in Need details added, the owner’s rows in Confirm older UENs',
      render: section(IN_OLDER_MIXED),
    },
    {
      id: 'older-mixed-viewer',
      kind: 'other',
      label: 'A viewer: the same, the owner confirms each UEN',
      render: section(IN_OLDER_MIXED, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'older-many',
      kind: 'other',
      label:
        'More than ten parties waiting only on the confirmation: one a customer and a supplier (two rows), a credit note, a long name; ten rows, then “Show all 13 customers and suppliers”',
      render: section(IN_OLDER_MANY),
    },
    {
      id: 'older-many-customers',
      kind: 'other',
      label: 'Their sales only: “Show all 11 customers”',
      render: section(IN_OLDER_MANY_CUSTOMERS),
      alone: true,
    },
    {
      id: 'stored-viewer',
      kind: 'other',
      label:
        'A viewer: the same, the owner confirms the older sale’s UEN, the owner asks the agent for the rest',
      render: section(IN_STORED, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'stored-vi',
      kind: 'other',
      label: 'Vietnamese: each stored field lacking',
      render: section(IN_STORED, { ...SIGNED_IN.owner, lang: 'vi' }),
      alone: true,
    },
    {
      id: 'stored-pl',
      kind: 'other',
      label: 'Polish: each stored field lacking',
      render: section(IN_STORED, { ...SIGNED_IN.owner, lang: 'pl' }),
      alone: true,
    },
    {
      id: 'aligned',
      kind: 'other',
      label:
        'Issue 120 L20: a Peppol ID not in IMDA’s form; a line at another GST rate (to correct); customer-accounting documents posted without the customer’s GST number (L30: to correct, or, beside an older UEN, their own line, no link); “Confirm the UEN” links for the owner, parties with “&” in their names',
      render: section(IN_ALIGNED),
    },
    {
      id: 'aligned-customer-number',
      kind: 'other',
      label:
        'Issue 120 L30: a “Check the customer” row with a sale whose GST number the owner confirms with its UEN: the number’s line, then the owner’s line ending on “Confirm the UEN”',
      render: section(IN_ALIGNED_CUSTOMER_NUMBER),
      alone: true,
    },
    {
      id: 'aligned-viewer',
      kind: 'other',
      label: 'A viewer: the same, no links, the owner confirms each UEN',
      render: section(IN_ALIGNED, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'aligned-vi',
      kind: 'other',
      label: 'Vietnamese: the new codes and the links',
      render: section(IN_ALIGNED, { ...SIGNED_IN.owner, lang: 'vi' }),
      alone: true,
    },
    {
      id: 'aligned-pl',
      kind: 'other',
      label: 'Polish: the new codes and the links',
      render: section(IN_ALIGNED, { ...SIGNED_IN.owner, lang: 'pl' }),
      alone: true,
    },
    {
      id: 'read-from',
      kind: 'other',
      label:
        'Issue 120 L24: October to December 2025, read from 1 November 2025: the line under the lead says so (documents dated before it are outside InvoiceNow)',
      render: section(IN_READ_FROM),
    },
    {
      id: 'notes-marked',
      kind: 'other',
      label:
        'Issue 120 L25: an invoice at another GST rate (the accountant’s words), a credit note at another rate (the fact only, its note line asking), an invoice with a negative line (“Already posted”); a credit note and a debit note in Need details added, each marked',
      render: section(IN_NOTES_MARKED),
    },
    {
      id: 'notes-marked-viewer',
      kind: 'other',
      label:
        'A viewer: the same, “Already posted” in a viewer’s words (the agent corrects each one, the owner approves)',
      render: section(IN_NOTES_MARKED, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'notes-marked-vi',
      kind: 'other',
      label: 'Vietnamese: the same',
      render: section(IN_NOTES_MARKED, { ...SIGNED_IN.owner, lang: 'vi' }),
      alone: true,
    },
    {
      id: 'notes-marked-pl',
      kind: 'other',
      label: 'Polish: the same, the notes’ longer marks',
      render: section(IN_NOTES_MARKED, { ...SIGNED_IN.owner, lang: 'pl' }),
      alone: true,
    },
    {
      id: 'viewer',
      kind: 'other',
      label:
        'A viewer: the same, the owner’s ways out in a viewer’s words, no link',
      render: section(IN_NOT_READY, SIGNED_IN.viewer),
      alone: true,
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'Vietnamese',
      render: section(IN_NOT_READY, { ...SIGNED_IN.owner, lang: 'vi' }),
      alone: true,
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'Polish',
      render: section(IN_NOT_READY, { ...SIGNED_IN.owner, lang: 'pl' }),
      alone: true,
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links and Show all.',
    loading: 'Drawn with the return, once the page has read it.',
    error:
      'A refusal or an error leaves the view without invoiceNow, and the page without this section.',
  },
});
