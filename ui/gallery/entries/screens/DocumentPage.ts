import { h } from 'vue';
import DocumentPage from '../../screens/DocumentPage.vue';
import { SIGNED_IN } from '../../as';
import type { SampleSession } from '../../as';
import {
  LONG_INVOICE,
  LONG_PAYMENT,
  LONG_REQUEST,
  VN_INVOICE,
  VN_INVOICE_ENTRIES,
  VN_INVOICE_HISTORY,
  VN_INVOICE_PAID,
  VN_PAYMENT,
  VN_PAYMENT_HISTORY,
  VN_REQUEST,
  VN_REQUEST_DECIDED,
} from '../../sample/documentPage';
import type { SampleSnapshot } from '../../sample/documentPage';
import { answered, views } from '../../sampleApi';
import { inShell } from '../../screenShell';
import { defineEntry } from '../../types';

type State = 'ready' | 'loading' | 'error';

/** The print view's answer: a small sample PDF (G3 S10c). */
const printed = (name: string) => {
  const pdf = '%PDF-1.4\n% sample\n%%EOF\n';
  return {
    print: {
      fileName: `${name}.pdf`,
      contentType: 'application/pdf',
      bytes: pdf.length,
      pages: 1,
      sha256: '',
      watermark: null,
      pdfBase64: btoa(pdf),
    },
  };
};

/** The invoice's page, on its own address (the menu opens Sales). */
const invoice = (
  o: { state?: State; snapshot?: SampleSnapshot; who?: SampleSession } = {}
) => {
  const snapshot = o.snapshot ?? VN_INVOICE;
  return inShell(
    {
      who: o.who ?? SIGNED_IN.vnOwner,
      route: `/doc/SalesInvoice/${snapshot.name}`,
      pageWidth: '72',
    },
    () =>
      answered(
        {
          view: views({
            [`print/SalesInvoice/${snapshot.name}`]: printed(snapshot.name),
          }),
        },
        () =>
          h(DocumentPage, {
            kind: 'invoice',
            snapshot,
            settlements: VN_INVOICE_PAID,
            entries: VN_INVOICE_ENTRIES,
            history: VN_INVOICE_HISTORY,
            state: o.state ?? 'ready',
          })
      )
  );
};

/** The payment's approval, waiting or decided, on /a/APR-1068. */
const approval = (
  o: {
    decided?: boolean;
    state?: State;
    long?: boolean;
    who?: SampleSession;
  } = {}
) =>
  inShell(
    {
      who: o.who ?? SIGNED_IN.vnOwner,
      route: '/a/APR-1068',
      pageWidth: '72',
    },
    () =>
      answered({ decide: { replayed: false } }, () =>
        h(DocumentPage, {
          kind: o.decided ? 'decided' : 'approval',
          snapshot: o.long ? LONG_PAYMENT : VN_PAYMENT,
          request: o.decided
            ? VN_REQUEST_DECIDED
            : o.long
            ? LONG_REQUEST
            : VN_REQUEST,
          history: o.decided ? VN_PAYMENT_HISTORY : null,
          decidedRequest: VN_REQUEST_DECIDED,
          decidedHistory: VN_PAYMENT_HISTORY,
          state: o.state ?? 'ready',
        })
      )
  );

export default defineEntry({
  id: 'screen-document-page',
  title: 'Document and approval',
  group: 'Screens',
  source: 'screens/DocumentPage.vue',
  about:
    'The Document template (G3 S9; docs/design.md, Page templates): one document’s page and one approval’s, from the real parts. PageHeader (type and number, status, back, Print), StateBlock, and ReviewLayout fit="content": what it says (DocumentContent), its payments and ledger entries in the main column; its History, or the decision, beside it from 960 px of content and after it below. Print and the decision are the real PrintButton and DecidePanel (G3 S10c), answered from sample data: Print saves a small sample PDF, and approving with a reason moves the page to approved and posted, with its History. A 72 rem page. Screen text is sample English; the components’ own words follow the language.',
  states: [
    {
      id: 'invoice',
      kind: 'default',
      label:
        'A sales invoice (VND, VAT 10%), paid in full: its History beside it',
      render: () => invoice(),
    },
    {
      id: 'approval',
      kind: 'other',
      label:
        'An approval waiting: APR-1068, a payment made (Home’s first card); the decision beside it',
      render: () => approval(),
    },
    {
      id: 'decided',
      kind: 'other',
      label: 'The same approval, approved and posted: its History beside it',
      render: () => approval({ decided: true }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Keyboard focus on Approve, the page’s primary action',
      focus: '[data-test=approve]',
      render: () => approval(),
    },
    {
      id: 'loading',
      kind: 'loading',
      label: 'Loading: the title from the address, then the page’s place',
      render: () => invoice({ state: 'loading' }),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The approval didn’t load: it says so, with Try again',
      render: () => approval({ state: 'error' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names: the supplier, and the agent’s reason',
      render: () => approval({ long: true }),
    },
    {
      id: 'long-invoice',
      kind: 'other',
      label: 'Long names on the invoice: the customer and an item',
      render: () => invoice({ snapshot: LONG_INVOICE }),
    },
    {
      id: 'vi',
      kind: 'other',
      label:
        'The approval in Vietnamese (the Screen’s sample text stays English)',
      render: () => approval({ who: { ...SIGNED_IN.vnOwner, lang: 'vi' } }),
    },
  ],
  notApplicable: {
    disabled:
      'Nothing is shown turned off: a viewer gets the page without Print or the decision, and Approve and Reject wait while a decision is sent (DecidePanel’s own entry)',
  },
});
