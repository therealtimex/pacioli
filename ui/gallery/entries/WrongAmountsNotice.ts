import { h } from 'vue';
import WrongAmountsNotice from '../../src/components/WrongAmountsNotice.vue';
import type { WrongAmountList } from '../../src/lib/view';
import { as, SIGNED_IN } from '../as';
import { WRONG_DONE, WRONG_LIST } from '../sample/wrongAmounts';
import { defineEntry } from '../types';

const show = (list: WrongAmountList, lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () => h(WrongAmountsNotice, { list }));

export default defineEntry({
  id: 'wrong-amounts-notice',
  title: 'Goods whose bill is in the wrong place in the books',
  group: 'Document',
  source: 'WrongAmountsNotice.vue',
  about:
    'In Vietnam: goods whose supplier’s bill has VAT that can’t be deducted, or a discount, on the cost instead of the stock or the other way round, because documents were entered in another order than their dates. Month end and the corporate return name each receipt with the amounts for the accountant, and those Pacioli can’t check. A corrected one is a plain line. The words come from the server.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'At month end',
      render: show(WRONG_LIST),
    },
    {
      id: 'vi',
      kind: 'long',
      label: 'In Vietnamese',
      render: show(WRONG_LIST, 'vi'),
    },
    {
      id: 'pl',
      kind: 'long',
      label: 'In Polish',
      render: show(WRONG_LIST, 'pl'),
    },
    {
      id: 'corrected',
      kind: 'other',
      label: 'All corrected by the accountant',
      render: show(WRONG_DONE),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
