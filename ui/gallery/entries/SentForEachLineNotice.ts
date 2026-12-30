import { h } from 'vue';
import SentForEachLineNotice from '../../src/components/SentForEachLineNotice.vue';
import { as, SIGNED_IN } from '../as';
import { SENT_FOR_EACH_LINE } from '../sample/sentForEachLine';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', list = SENT_FOR_EACH_LINE) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(SentForEachLineNotice, { list, currency: 'VND' })
    );

export default defineEntry({
  id: 'sent-for-each-line-notice',
  title: 'Returns at the till that may have been recorded twice',
  group: 'Document',
  source: 'SentForEachLineNotice.vue',
  about:
    'Month end: returns whose quantity the till sent for each line of the same item (issue 464). It asks the shop to compare, and stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    {
      id: 'one',
      kind: 'other',
      label: 'Only one',
      render: show(undefined, {
        count: 1,
        returns: [SENT_FOR_EACH_LINE.returns[0]],
      }),
    },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Nothing in it can be disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
