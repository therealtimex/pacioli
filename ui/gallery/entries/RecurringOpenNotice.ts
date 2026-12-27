import { h } from 'vue';
import type { RecurringOpenTemplate } from '../../../agent-tools/viewTypes';
import RecurringOpenNotice from '../../src/components/RecurringOpenNotice.vue';
import { as, SIGNED_IN } from '../as';
import { BILL, ENDED, SALE, WAGES } from '../recurringOpenSample';
import { defineEntry } from '../types';

const notice = (templates: RecurringOpenTemplate[], lang: 'en' | 'vi' = 'en') =>
  as({ ...SIGNED_IN.owner, lang }, () => h(RecurringOpenNotice, { templates }));
const many = [1, 2, 3, 4].map((n) => ({ ...BILL, template: `Rent ${n}` }));

export default defineEntry({
  id: 'recurring-open-notice',
  title: 'Home: recurring documents that weren’t entered',
  group: 'Document',
  source: 'RecurringOpenNotice.vue',
  about:
    'On Home, under Needs you, while a recurring document has a period that nobody billed or booked, or an agent ended one (issue 308): one line for each, and the way to the page. With none, Home leaves it out; where the read fails, Home says that it couldn’t check.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A sale, a bill, and wages',
      render: () => notice([WAGES, SALE, BILL]),
    },
    {
      id: 'ended',
      kind: 'other',
      label: 'Only one that an agent ended',
      render: () => notice([ENDED]),
    },
    {
      id: 'many',
      kind: 'long',
      label: 'More than five',
      render: () => notice([WAGES, SALE, ...many, ENDED]),
    },
    {
      id: 'vietnamese',
      kind: 'other',
      label: 'In Vietnamese',
      render: () => notice([WAGES, SALE, BILL], 'vi'),
    },
  ],
  notApplicable: {
    focus: 'Its one link takes focus as every link does.',
    disabled: 'Its link always works.',
    loading: 'Home shows its own loading state.',
    error: 'Home names what it couldn’t check, with Try again.',
  },
});
