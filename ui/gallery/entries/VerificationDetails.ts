import { h } from 'vue';
import VerificationDetails from '../../src/components/VerificationDetails.vue';
import { defineEntry } from '../types';

const hash = 'sample-' + 'a3f1c2d4-'.repeat(8);
const body = (ok: boolean) => [
  h('p', { class: 'mono text-sm break-all' }, `Batch hash: ${hash}`),
  h(
    'p',
    {
      class: ok ? 'text-status-success-fg' : 'text-status-danger-fg font-bold',
    },
    ok ? '✓ Integrity checked' : 'The stored documents don’t match the hash'
  ),
];

export default defineEntry({
  id: 'verification-details',
  title: 'Verification',
  group: 'Document',
  source: 'VerificationDetails.vue',
  about:
    'Hashes, signatures and the checks against the draft, out of the main flow (#70 S3-2): closed while everything matches, open by itself when something doesn’t.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Everything matches: closed',
      render: () => h(VerificationDetails, null, () => body(true)),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A mismatch: open',
      render: () =>
        h(VerificationDetails, { mismatch: true }, () => body(false)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the disclosure',
      render: () => h(VerificationDetails, null, () => body(true)),
      focus: 'summary',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A full hash wraps at 390',
      render: () =>
        h(VerificationDetails, { mismatch: true }, () => body(true)),
    },
  ],
  notApplicable: {
    disabled: 'A disclosure is never disabled.',
    loading: 'Shown with the page’s data, never on its own.',
  },
});
