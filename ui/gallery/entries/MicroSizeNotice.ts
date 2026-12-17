import { h } from 'vue';
import MicroSizeNotice from '../../src/components/MicroSizeNotice.vue';
import type { MicroSize } from '../../src/lib/microOwner';
import { defineEntry } from '../types';
import { SIZE_ANY, SIZE_CAPITAL, SIZE_INDUSTRY } from '../sample/microOwner';

const notice = (size: MicroSize, isOwner = true) =>
  h(MicroSizeNotice, { size, isOwner });

export default defineEntry({
  id: 'micro-size-notice',
  title: 'Over the micro-enterprise size limits',
  group: 'Statements',
  source: 'MicroSizeNotice.vue',
  about:
    'A micro-enterprise whose books are over Decree 80/2021’s size limits (issue 116): the figures, each line of business with its limits, and the day the rules would change; the rest is folded. An attention when over for every line, else a note. A warning, never a ruling. Only the owner has the link to Settings.',
  notApplicable: {
    focus: 'One plain link; focus is the shared link’s.',
    disabled: 'Read-only: nothing to turn off.',
    loading: 'Shown only once the figures are read.',
    error: 'The page says when it couldn’t check.',
    long: 'Fixed sentences and figures; no names.',
  },
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Over for farming, industry and construction only: a note',
      render: () => notice(SIZE_INDUSTRY),
    },
    {
      id: 'any',
      kind: 'other',
      label: 'Both years over, whatever the business',
      render: () => notice(SIZE_ANY),
    },
    {
      id: 'capital',
      kind: 'other',
      label: 'No full year’s revenue: capital alone',
      render: () => notice(SIZE_CAPITAL),
    },
    {
      id: 'approver',
      kind: 'other',
      label: 'Another approver: no link to Settings',
      render: () => notice(SIZE_INDUSTRY, false),
    },
  ],
});
