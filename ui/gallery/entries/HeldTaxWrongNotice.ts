import { h } from 'vue';
import HeldTaxWrongNotice from '../../src/components/HeldTaxWrongNotice.vue';
import { as, SIGNED_IN } from '../as';
import {
  HELD_MANY,
  HELD_THREE_KINDS,
  HELD_WRONG,
} from '../sample/heldTaxWrong';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(HeldTaxWrongNotice, { list: HELD_WRONG, currency: 'VND' })
  );

const three =
  (lang?: 'vi' | 'pl', list = HELD_THREE_KINDS) =>
  () =>
    as({ ...SIGNED_IN.owner, lang }, () =>
      h(HeldTaxWrongNotice, { list, currency: 'INR' })
    );

export default defineEntry({
  id: 'held-tax-wrong-notice',
  title: 'Tax held until payment that payments moved wrongly',
  group: 'Document',
  source: 'HeldTaxWrongNotice.vue',
  about:
    'Invoices whose payments moved another amount than the tax that was held for them. Those paid in full come first, each with the right amount and the entry an accountant can make, and right under them what to do. Then the ones that the last payment puts right, and the ones that Pacioli can’t read, each kind under its heading. Of more than three invoices the first three are shown.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
    { id: 'three', kind: 'long', label: 'All three kinds', render: three() },
    {
      id: 'three-vi',
      kind: 'long',
      label: 'All three, in Vietnamese',
      render: three('vi'),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'Twenty invoices, two taxes each',
      render: three(undefined, HELD_MANY),
    },
  ],
  notApplicable: {
    focus: 'Its links and its button have the app’s own focus ring.',
    disabled: 'Its button is never disabled.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
