import { h } from 'vue';
import AfterDecision from '../../src/components/AfterDecision.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const decision = (o: Record<string, unknown> = {}) => ({
  decision: 'approve' as const,
  approverId: 'Mai Tran (owner)',
  approverKind: 'human',
  reason: 'Checked against the source documents',
  decidedAt: '2026-06-04T09:52:00.000Z',
  signatureValid: true,
  ...o,
});
const after = (o: Record<string, unknown> = {}) =>
  h(AfterDecision, {
    id: 'APB-0201',
    decision: decision(),
    batch: true,
    posted: 2,
    documents: 5,
    effectiveStatus: 'partly-posted',
    next: { id: 'APB-0202', words: 'Next: 3 supplier bills · 5,071.40 USD' },
    ...o,
  });

export default defineEntry({
  id: 'after-decision',
  title: 'After deciding',
  group: 'Document',
  source: 'AfterDecision.vue',
  about:
    'After a decision (#70 S2-3): one status line that updates itself ("Posted 2 of 5"), the reason, then Next: the oldest other waiting request, or "You’re all caught up".',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Posting, with Next',
      render: () => after(),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Next',
      render: () => after(),
      focus: '[data-test="next-request"]',
    },
    {
      id: 'caught-up',
      kind: 'other',
      label: 'Rejected; nothing else waiting',
      render: () =>
        after({
          decision: decision({ decision: 'reject', reason: 'Wrong month' }),
          posted: 0,
          effectiveStatus: 'rejected',
          next: false,
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long reason',
      render: () => after({ decision: decision({ reason: LONG_WORD }) }),
    },
  ],
  notApplicable: {
    disabled: 'Nothing to disable: a line and a link.',
    loading: 'Shown once the decision is read back.',
    error:
      'The page shows its own errors; Next is left out if it can’t be read.',
  },
});
