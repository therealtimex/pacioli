import { h } from 'vue';
import type { WithdrawnAtClose } from '../../../agent-tools/viewTypes';
import WithdrawnAtCloseNotice from '../../src/components/WithdrawnAtCloseNotice.vue';
import { as, SIGNED_IN } from '../as';
import {
  listOf,
  OPEN_MONEY,
  SETTLED,
  WRONG_DAY,
} from '../sample/withdrawnAtClose';
import { defineEntry } from '../types';

const show = (list: WithdrawnAtClose, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(WithdrawnAtCloseNotice, { list, currency: 'VND' })
  );
const ALL = listOf([...OPEN_MONEY, WRONG_DAY, ...SETTLED]);

export default defineEntry({
  id: 'withdrawn-at-close-notice',
  title: 'Approvals withdrawn, at month end',
  group: 'Document',
  source: 'WithdrawnAtCloseNotice.vue',
  about:
    'Month end names each approval that a person withdrew for the period’s documents, and what became of it. Those whose money nobody has settled stand first, also from earlier periods, with the way to the page where it is answered. It stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'Open money', render: show(ALL) },
    {
      id: 'settled',
      kind: 'other',
      label: 'No open money',
      render: show(listOf(SETTLED, 3)),
    },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show(ALL, 'vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show(ALL, 'pl') },
  ],
  notApplicable: {
    focus: 'Its links and its control have the app’s own focus ring.',
    disabled: 'Its control can always be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
