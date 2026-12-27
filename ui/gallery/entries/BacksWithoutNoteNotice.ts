import { h } from 'vue';
import BacksWithoutNoteNotice from '../../src/components/BacksWithoutNoteNotice.vue';
import { as, SIGNED_IN } from '../as';
import { BACKS_WITHOUT_NOTE } from '../sample/waitingNotes';
import { defineEntry } from '../types';

const show = (lang?: 'vi' | 'pl') => () =>
  as({ ...SIGNED_IN.vnOwner, lang }, () =>
    h(BacksWithoutNoteNotice, {
      list: BACKS_WITHOUT_NOTE,
      currency: 'VND',
    })
  );

export default defineEntry({
  id: 'backs-without-note-notice',
  title: 'Goods sent back with no debit note yet',
  group: 'Document',
  source: 'BacksWithoutNoteNotice.vue',
  about:
    'Goods that went back to the supplier after their bill, with no debit note yet. Month end names each return with the amount with VAT, and says whether the supplier owes it.',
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
