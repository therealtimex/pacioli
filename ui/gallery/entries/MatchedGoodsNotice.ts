import { h } from 'vue';
import MatchedGoodsNotice from '../../src/components/MatchedGoodsNotice.vue';
import { as, SIGNED_IN } from '../as';
import { MATCHED_AT_OTHER_PRICE } from '../sample/waitingNotes';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(MatchedGoodsNotice, {
      list: MATCHED_AT_OTHER_PRICE,
      currency: 'VND',
    })
  );

export default defineEntry({
  id: 'matched-goods-notice',
  title: 'A debit note for goods at another price: are they the same?',
  group: 'Document',
  source: 'MatchedGoodsNotice.vue',
  about:
    'Goods went back at one price, and a debit note at another counts as theirs. Month end asks whether they are the same goods, when it came about and once more at the end of the financial year.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
