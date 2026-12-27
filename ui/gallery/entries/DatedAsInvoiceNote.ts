import { h } from 'vue';
import DatedAsInvoiceNote from '../../src/components/DatedAsInvoiceNote.vue';
import { defineEntry } from '../types';

const shipment = (n: number) => ({
  name: `SHPM-10${n + 10}`,
  date: '2026-12-10',
  invoice: `SINV-10${n + 10}`,
});

export default defineEntry({
  id: 'dated-as-invoice',
  title: 'A shipment dated as its invoice',
  group: 'Document',
  source: 'DatedAsInvoiceNote.vue',
  about:
    'On the approval of a shipment that was drafted from an invoice without a date (task small75): the day it was given, and what to do if the goods leave on another. A plain note, as most goods do leave on that day.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One shipment',
      render: () =>
        h(DatedAsInvoiceNote, {
          notes: [{ date: '2026-12-10', invoice: 'SINV-1010' }],
        }),
    },
    {
      id: 'batch',
      kind: 'other',
      label: 'A batch: twelve of them',
      render: () =>
        h(DatedAsInvoiceNote, {
          notes: Array.from({ length: 12 }, (_, i) => shipment(i)),
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name (kept whole at 390)',
      render: () =>
        h(DatedAsInvoiceNote, {
          notes: [
            { date: '2026-12-10', invoice: 'SINV-SAMPLE-USD-2026-000123' },
          ],
        }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing in it to switch off.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'No record of the call: no note.',
    focus: 'Only a link, which has its own.',
  },
});
