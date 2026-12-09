import { h } from 'vue';
import CancelCompare from '../../src/components/CancelCompare.vue';
import { LONG_WORD } from '../demo';
import type { Replacement } from '../../src/lib/view';
import type { CancelState } from '../../src/lib/review';
import { defineEntry } from '../types';

const doc = (name: string, total: string, party = 'Blue Door Café') => ({
  schemaName: 'SalesInvoice',
  name,
  isReturn: false,
  date: '2026-06-02',
  party,
  total,
  currency: 'USD',
});
const cmp = (
  replacement: Record<string, unknown> | null,
  cancels = doc('SINV-1012', '310.00'),
  state: CancelState = 'toCancel'
) =>
  h('div', { class: 'space-y-3' }, [
    h(CancelCompare, {
      cancels,
      replacement: replacement as Replacement | null,
      state,
      waiting: state === 'toCancel',
    }),
  ]);
const REPLACEMENT = { ...doc('SINV-1013', '301.00'), status: 'Submitted' };

export default defineEntry({
  id: 'cancel-compare',
  title: 'Cancel request',
  group: 'Document',
  source: 'CancelCompare.vue',
  about:
    'A cancel request (#70 S2-5): while it waits, a danger panel saying what approving does; the invoice, headed To cancel, Cancelled or Kept, beside the replacement the agent names (read live, unsigned).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'With its replacement',
      render: () => cmp({ ...doc('SINV-1013', '301.00'), status: 'Submitted' }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the replacement link',
      render: () => cmp({ ...doc('SINV-1013', '301.00'), status: 'Submitted' }),
      focus: '[data-test="compare-replacement"]',
    },
    {
      id: 'kept',
      kind: 'other',
      label: 'Kept: the invoice stays',
      render: () => cmp(REPLACEMENT, undefined, 'kept'),
    },
    {
      id: 'cancelled',
      kind: 'other',
      label: 'Cancelled',
      render: () => cmp(REPLACEMENT, undefined, 'cancelled'),
    },
    {
      id: 'none',
      kind: 'other',
      label: 'No replacement named',
      render: () => cmp(null),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'The replacement no longer exists',
      render: () => cmp({ ...doc('SINV-1013', '301.00'), status: null }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long party name',
      render: () =>
        cmp(
          { ...doc('SINV-1013', '301.00', LONG_WORD), status: 'Submitted' },
          doc('SINV-1012', '310.00', LONG_WORD)
        ),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to act on but links.',
    loading: 'Shown with the page’s data, never on its own.',
  },
});
