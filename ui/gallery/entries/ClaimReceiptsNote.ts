import { h } from 'vue';
import ClaimReceiptsNote from '../../src/components/ClaimReceiptsNote.vue';
import { defineEntry } from '../types';

const note = (lines: number, withoutReceipt: number) =>
  h(ClaimReceiptsNote, { claim: { lines, withoutReceipt } });

export default defineEntry({
  id: 'claim-receipts-note',
  title: 'Claim: lines without a receipt',
  group: 'Document',
  source: 'ClaimReceiptsNote.vue',
  about:
    'An expense claim’s lines the claimant marked as having no receipt (#96), on the approval card and the batch page; read from the claim’s records, not signed. Nothing when every line has one.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Two of four lines without a receipt',
      render: () => note(4, 2),
    },
    {
      id: 'one',
      kind: 'other',
      label: 'One of four',
      render: () => note(4, 1),
    },
    {
      id: 'only',
      kind: 'other',
      label: 'Its only line',
      render: () => note(1, 1),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Many lines (wraps at 390)',
      render: () => note(1250, 1180),
    },
  ],
  notApplicable: {
    focus: 'A line of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
