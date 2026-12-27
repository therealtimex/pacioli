import { h } from 'vue';
import WaitingNotesNotice from '../../src/components/WaitingNotesNotice.vue';
import { as, SIGNED_IN } from '../as';
import { WAITING_NOTES } from '../sample/waitingNotes';
import { defineEntry } from '../types';

const show =
  (lang?: 'vi' | 'pl', isYearEnd = false) =>
  () =>
    as({ ...SIGNED_IN.vnOwner, lang }, () =>
      h(WaitingNotesNotice, {
        list: WAITING_NOTES,
        currency: 'VND',
        isYearEnd,
      })
    );

export default defineEntry({
  id: 'waiting-notes-notice',
  title: 'Debit notes whose goods haven’t gone back',
  group: 'Document',
  source: 'WaitingNotesNotice.vue',
  about:
    'Debit notes whose goods haven’t gone back to the supplier in the books, each with the amount it left on goods received, not yet invoiced. Month end asks what happened, because often nothing is wrong.',
  states: [
    { id: 'default', kind: 'default', label: 'At month end', render: show() },
    { id: 'vi', kind: 'long', label: 'In Vietnamese', render: show('vi') },
    { id: 'pl', kind: 'long', label: 'In Polish', render: show('pl') },
    {
      id: 'year-end',
      kind: 'other',
      label: 'The period ends the year',
      render: show(undefined, true),
    },
  ],
  notApplicable: {
    focus: 'Its links and its control have the app’s own focus ring.',
    disabled: 'Its control can always be used.',
    loading: 'It comes with its page, never on its own.',
    error: 'It comes with its page, never on its own.',
  },
});
