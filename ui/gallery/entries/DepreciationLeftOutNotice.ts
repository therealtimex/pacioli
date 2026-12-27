import { h } from 'vue';
import DepreciationLeftOutNotice from '../../src/components/DepreciationLeftOutNotice.vue';
import type { DepreciationLeftOut } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import {
  LEFT_OUT,
  LEFT_OUT_KINDS,
  LEFT_OUT_MANY,
} from '../sample/draftCautions';
import { defineEntry } from '../types';

const show = (months: DepreciationLeftOut[], lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(DepreciationLeftOutNotice, { months })
  );

export default defineEntry({
  id: 'depreciation-left-out-notice',
  title: 'Assets a month’s depreciation leaves out',
  group: 'Document',
  source: 'DepreciationLeftOutNotice.vue',
  about:
    'Assets that need depreciation in the month and aren’t in the draft, by why (issue 250). Above the decision on an approval or a batch, and on the draft’s own page. It never refuses: an asset may be left out on purpose.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One asset',
      render: show([LEFT_OUT]),
    },
    {
      id: 'kinds',
      kind: 'other',
      label: 'Each reason',
      render: show([LEFT_OUT_KINDS]),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'More than are sent',
      render: show([LEFT_OUT_MANY]),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show([LEFT_OUT_KINDS], 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show([LEFT_OUT_KINDS], 'pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links and button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
