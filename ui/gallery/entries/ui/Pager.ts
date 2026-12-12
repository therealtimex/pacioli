import { h } from 'vue';
import Pager from '../../../src/components/ui/Pager.vue';
import { num } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

/** The page's own count sentence (its plural is the page's). */
const decided = (n: number) => () => `${num(n)} decided`;

export default defineEntry({
  id: 'pager',
  title: 'Pager',
  group: 'Base components',
  source: 'ui/Pager.vue',
  about:
    'A long list’s count line and the pages either side: the page’s own count sentence, the range, Previous and Next as links that keep the filters. The page pages its rows (lib/paging.ts).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Page 1 of 4: the count sentence, the range, Previous disabled',
      render: () => h(Pager, { total: 86, page: 1 }, { count: decided(86) }),
    },
    {
      id: 'middle',
      kind: 'other',
      label: 'Page 2: both ways',
      render: () => h(Pager, { total: 86, page: 2 }, { count: decided(86) }),
    },
    {
      id: 'last',
      kind: 'disabled',
      label: 'The last page: Next disabled',
      render: () => h(Pager, { total: 86, page: 4 }, { count: decided(86) }),
    },
    {
      id: 'range-only',
      kind: 'other',
      label: 'No count sentence: the range says the total',
      render: () => h(Pager, { total: 86, page: 2 }),
    },
    {
      id: 'one-page',
      kind: 'other',
      label: 'One page: the count sentence only',
      render: () => h(Pager, { total: 12, page: 1 }, { count: decided(12) }),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on Next',
      focus: '[data-test=pager-next]',
      render: () => h(Pager, { total: 86, page: 2 }, { count: decided(86) }),
    },
    {
      id: 'vi-long',
      kind: 'long',
      label: 'In Vietnamese, seven-digit counts',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          h(
            Pager,
            { total: 1234567, page: 49382 },
            {
              count: () =>
                `${num(1234567)} yêu cầu đã được chủ doanh nghiệp quyết định`,
            }
          )
        ),
    },
  ],
  notApplicable: {
    loading:
      'a list that is loading has no total yet: its StateBlock shows the loading, and Pager comes with the rows',
    error:
      'Pager has no error of its own: an unknown or past-the-end page is page 1',
  },
});
