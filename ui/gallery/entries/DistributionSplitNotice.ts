import { h } from 'vue';
import DistributionSplitNotice from '../../src/components/DistributionSplitNotice.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const note = (props: InstanceType<typeof DistributionSplitNotice>['$props']) =>
  h(DistributionSplitNotice, props);

export default defineEntry({
  id: 'distribution-split-notice',
  title: 'A cooperative’s distribution to be checked first',
  group: 'Document',
  source: 'DistributionSplitNotice.vue',
  about:
    'Issue 265: an accountant checks the split of a cooperative’s income between members and others before anyone approves, and the rules leave some points open. On the Income distribution page, the approval and the batch. Approve stays.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'On the approval',
      render: () => note({ context: 'approval', year: '2026' }),
    },
    {
      id: 'approved',
      kind: 'default',
      label: 'Approved, not posted yet',
      render: () => note({ context: 'approval', year: '2026', approved: true }),
    },
    {
      id: 'batch',
      kind: 'default',
      label: 'In a batch: the entry it is about',
      render: () => note({ context: 'batch', year: '2026', name: 'JV-0042' }),
    },
    {
      id: 'page',
      kind: 'default',
      label: 'On the page, the year posted already',
      render: () => note({ context: 'page', posted: 'JV-0042' }),
    },
    {
      id: 'old-split',
      kind: 'other',
      label: 'On the page, posted as Pacioli split it before',
      render: () =>
        note({ context: 'page', posted: 'JV-0042', oldSplit: true }),
    },
    {
      id: 'not-separable',
      kind: 'other',
      label: 'The owner stated the year can’t be separated',
      render: () =>
        note({ context: 'approval', year: '2026', notSeparable: true }),
    },
    {
      id: 'reader',
      kind: 'default',
      label: 'Someone who only reads',
      render: () => note({ context: 'approval', year: '2026', reader: true }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: () => note({ context: 'batch', year: '2026', name: LONG_WORD }),
    },
  ],
  notApplicable: {
    focus: 'Nothing in it takes the focus.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with the figures or the approval, never on its own.',
    error: 'It comes with the figures or the approval, never on its own.',
  },
});
