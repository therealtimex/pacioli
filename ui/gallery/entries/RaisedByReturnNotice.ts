import { h } from 'vue';
import RaisedByReturnNotice from '../../src/components/RaisedByReturnNotice.vue';
import { as, SIGNED_IN } from '../as';
import { RAISED_AND_ENTERED, RAISED_BY_RETURN } from '../sample/raisedByReturn';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', list = RAISED_BY_RETURN) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(RaisedByReturnNotice, { list, currency: 'VND' })
    );
const both = (lang?: 'vi' | 'pl') => show(lang, RAISED_AND_ENTERED);

export default defineEntry({
  id: 'raised-by-return-notice',
  title: 'Goods returns that are the wrong way round in the ledger',
  group: 'Document',
  source: 'RaisedByReturnNotice.vue',
  about:
    'Goods returns to a supplier that an earlier version posted the wrong way round, so the stock account has less than the stock. Month end names each receipt with its amount, then says once what to do: cancel and enter again, or an entry by the accountant. Those with an entry already come apart: they are not to be cancelled.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
    { id: 'entered', kind: 'long', label: 'One has an entry', render: both() },
    {
      id: 'entered-vi',
      kind: 'long',
      label: 'One has an entry, in Vietnamese',
      render: both('vi'),
    },
    {
      id: 'entered-pl',
      kind: 'long',
      label: 'One has an entry, in Polish',
      render: both('pl'),
    },
  ],
  notApplicable: {
    focus: 'Its links have the app’s own focus ring.',
    disabled: 'Nothing in it can be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
