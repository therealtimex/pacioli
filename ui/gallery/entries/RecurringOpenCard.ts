import { h } from 'vue';
import type { RecurringOpenTemplate } from '../../../agent-tools/viewTypes';
import RecurringOpenCard from '../../src/components/RecurringOpenCard.vue';
import { as, SIGNED_IN } from '../as';
import { LONG_WORD } from '../demo';
import {
  ANSWERED,
  BILL,
  ENDED,
  MOVED,
  SALE,
  WAGES,
} from '../recurringOpenSample';
import { defineEntry } from '../types';

const card = (
  value: RecurringOpenTemplate,
  { canAnswer = true, lang = 'en' as 'en' | 'vi' } = {}
) =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    h(RecurringOpenCard, { value, id: 'sample', canAnswer })
  );

export default defineEntry({
  id: 'recurring-open-card',
  title: 'A recurring document with open periods',
  group: 'Document',
  source: 'RecurringOpenCard.vue',
  about:
    'On the page Recurring documents that weren’t entered (issue 308): the periods nobody billed or booked, why, what to do, and a person’s word: entered another way, or not needed. It changes nothing in the books and can be taken back.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A sale: two reasons, and maybe one by hand',
      render: () => card(SALE),
    },
    {
      id: 'draft',
      kind: 'other',
      label: 'A bill’s draft that nobody asked approval for',
      render: () => card(BILL),
    },
    {
      id: 'owed',
      kind: 'other',
      label: 'An entry with wages',
      render: () => card(WAGES),
    },
    {
      id: 'moved',
      kind: 'other',
      label: 'Its customer was changed since',
      render: () => card(MOVED),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'An agent ended it',
      render: () => card(ENDED),
    },
    {
      id: 'answered',
      kind: 'other',
      label: 'Everything is answered',
      render: () => card(ANSWERED),
    },
    {
      id: 'viewer',
      kind: 'other',
      label: 'A viewer: no answers',
      render: () => card(SALE, { canAnswer: false }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long names',
      render: () =>
        card({ ...SALE, template: LONG_WORD, party: `${LONG_WORD} Ltd` }),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => card(SALE, { lang: 'vi' }),
    },
  ],
  notApplicable: {
    focus: 'Its buttons and fields take focus as every one does.',
    disabled: 'Its buttons are off only while an answer is sent.',
    loading: 'The page shows its own loading state.',
    error: 'A refused answer is said in the card, as on every form.',
  },
});
