import { h } from 'vue';
import ReturnsWithoutGoodsNotice from '../../src/components/ReturnsWithoutGoodsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { RETURNS_WITHOUT_GOODS } from '../sample/returnsWithoutGoods';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', list = RETURNS_WITHOUT_GOODS) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(ReturnsWithoutGoodsNotice, { list })
    );

export default defineEntry({
  id: 'returns-without-goods-notice',
  title: 'Returns at the till whose goods aren’t back in stock',
  group: 'Document',
  source: 'ReturnsWithoutGoodsNotice.vue',
  about:
    'Month end: goods brought back at the till that never came into stock (issue 468). It asks whether the stock was corrected already, and stops nothing.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    {
      id: 'one',
      kind: 'other',
      label: 'Only one',
      render: show(undefined, {
        count: 1,
        returns: [RETURNS_WITHOUT_GOODS.returns[0]],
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
