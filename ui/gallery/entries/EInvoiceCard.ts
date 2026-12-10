import { h } from 'vue';
import EInvoiceCard from '../../src/components/EInvoiceCard.vue';
import type { EInvoiceEntry } from '../../src/lib/einvoices';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import {
  EINV_ISSUED,
  EINV_QUEUED,
  EINV_REFUSED,
  EINV_UNKNOWN,
  notIssued,
} from '../sample/einvoices';

const card = (entry: EInvoiceEntry) => h(EInvoiceCard, { entry });

export default defineEntry({
  id: 'einvoice-card',
  title: 'E-invoice on the invoice page',
  group: 'Sales',
  source: 'EInvoiceCard.vue',
  about:
    'A Vietnamese sales invoice’s e-invoice on its own page (issue 114): the state in words, the series and number once issued, the reason when not issued, and a link to the e-invoice’s page. Hidden while e-invoicing is off.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Issued: series and number',
      render: () => card(EINV_ISSUED),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The link, focused',
      render: () => card(EINV_ISSUED),
      focus: '[data-test="doc-einvoice-link"]',
    },
    {
      id: 'queued',
      kind: 'other',
      label: 'Queued',
      render: () => card(EINV_QUEUED),
    },
    {
      id: 'refused',
      kind: 'other',
      label: 'Refused',
      render: () => card(EINV_REFUSED),
    },
    {
      id: 'unknown',
      kind: 'other',
      label: 'Not known',
      render: () => card(EINV_UNKNOWN),
    },
    {
      id: 'refused-cancelled',
      kind: 'other',
      label: 'Refused, then cancelled in the books: nothing to do (ui r146)',
      render: () => card({ ...EINV_REFUSED, invoiceCancelled: true }),
    },
    {
      id: 'not-signed',
      kind: 'other',
      label: 'Not issued, with the reason',
      render: () => card(notIssued('not-signed')),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'A draft: not issued yet, "See why"',
      render: () => card(notIssued('draft')),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long, unbroken series and number',
      render: () =>
        card({
          ...EINV_ISSUED,
          issue: {
            ...EINV_ISSUED.issue!,
            series: LONG_WORD,
            number: LONG_WORD,
          },
        }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but the link.',
    loading:
      'Shown once the view has answered; the invoice page shows meanwhile.',
    error: 'A failed read hides the card; the invoice itself is still shown.',
  },
});
