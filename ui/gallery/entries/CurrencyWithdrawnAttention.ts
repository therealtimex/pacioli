import { h } from 'vue';
import CurrencyWithdrawnAttention from '../../src/components/CurrencyWithdrawnAttention.vue';
import { defineEntry } from '../types';

const FROM = {
  companyName: 'Sofia Roasters (sample)',
  country: 'Bulgaria',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
};
const BGN = {
  code: 'BGN',
  country: 'Bulgaria',
  replacedBy: 'EUR',
  since: '2026-01',
  euro: true,
};
const box = (withdrawn: typeof BGN, mayCreate = true) =>
  h(CurrencyWithdrawnAttention, {
    withdrawn,
    from: FROM,
    mayCreate,
    onDismiss: () => undefined,
  });

export default defineEntry({
  id: 'currency-withdrawn-attention',
  title: 'Home: a currency no longer in use',
  group: 'Statements',
  source: 'CurrencyWithdrawnAttention.vue',
  about:
    'Issue 168 (task cur2, Product/UX cur2 ask 2): an attention first in Needs you, in every state, for a company kept in a currency no longer in use. For BGN (the euro since 2026) the owner can open the New company form filled in; older codes point to the accountant. Dismiss on every one, per person on this device; Settings keeps a note under the Currency value.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'BGN, the owner: Set up a company in euro and Dismiss',
      render: () => box(BGN),
    },
    {
      id: 'named',
      kind: 'other',
      label: 'BGN, a named approver: the words and Dismiss',
      render: () => box(BGN, false),
    },
    {
      id: 'older-euro',
      kind: 'other',
      label: 'HRK (the euro since 2023): ask your accountant',
      render: () =>
        box({ ...BGN, code: 'HRK', country: 'Croatia', since: '2023-01' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'MRO (replaced by MRU, 2017): the longest words (wraps at 390)',
      render: () =>
        box({
          code: 'MRO',
          country: 'Mauritania',
          replacedBy: 'MRU',
          since: '2017-12',
          euro: false,
        }),
    },
  ],
  notApplicable: {
    focus: 'Its link and Dismiss are Buttons, with Button’s focus ring.',
    disabled: 'Nothing in it is ever disabled.',
    loading:
      'It comes with the company read: shown once that is in, whatever Needs you’s reads are doing.',
    error: 'The company read failing is the page’s error; nothing here then.',
  },
});
