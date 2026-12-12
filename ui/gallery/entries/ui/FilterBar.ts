import { h } from 'vue';
import PeriodPicker from '../../../src/components/PeriodPicker.vue';
import FilterBar from '../../../src/components/ui/FilterBar.vue';
import Input from '../../../src/components/ui/Input.vue';
import Label from '../../../src/components/ui/Label.vue';
import Select from '../../../src/components/ui/Select.vue';
import { as, clicked, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

interface Words {
  search: string;
  searchValue: string;
  status: string;
  options: [string, string][];
  value: string;
}

const EN: Words = {
  search: 'Customer or number',
  searchValue: '',
  status: 'Status',
  options: [
    ['', 'Any status'],
    ['approved', 'Approved'],
    ['rejected', 'Rejected'],
  ],
  value: '',
};

const SET: Words = { ...EN, searchValue: 'Bramble', value: 'approved' };

/** A list's filters as a page puts them: a period, a search, a status. */
const bar = (
  id: string,
  active: number,
  w: Words,
  from = '2026-01-01',
  to = '2026-12-12'
) =>
  h(FilterBar, { active, idBase: id }, () => [
    h(PeriodPicker, { from, to, idBase: `${id}-period` }),
    h('div', { class: 'space-y-1' }, [
      h(Label, { for: `${id}-search` }, () => w.search),
      h(Input, {
        id: `${id}-search`,
        type: 'search',
        size: 'sm',
        modelValue: w.searchValue,
        'data-test': 'filter-search',
      }),
    ]),
    h('div', { class: 'space-y-1' }, [
      h(Label, { for: `${id}-status` }, () => w.status),
      h(Select, { id: `${id}-status`, modelValue: w.value }, () =>
        w.options.map(([v, label]) => h('option', { value: v }, label))
      ),
    ]),
  ]);

const open = (render: () => ReturnType<typeof h>) =>
  clicked('[data-test=filters-toggle]', render);

const VI: Words = {
  search: 'Khách hàng, số chứng từ hoặc diễn giải',
  searchValue: 'Công ty TNHH Thương mại và Dịch vụ Mẫu Thuế (sample)',
  status: 'Trạng thái',
  options: [
    ['', 'Mọi trạng thái'],
    ['approved', 'Đã duyệt bởi chủ doanh nghiệp hoặc người được ủy quyền'],
  ],
  value: 'approved',
};

export default defineEntry({
  id: 'filter-bar',
  title: 'FilterBar',
  group: 'Base components',
  source: 'ui/FilterBar.vue',
  about:
    'A list’s filters in one place: one row that wraps, or behind a Filters button (with how many are set) when the page’s content is under 640 px. Clear filters shows only while one is set.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Nothing set (content under 640 px: the Filters button, closed)',
      render: () => bar('g-fb-1', 0, EN),
    },
    {
      id: 'active',
      kind: 'other',
      label: 'Two set: the count, and Clear filters',
      render: () => bar('g-fb-2', 2, SET),
    },
    {
      id: 'open',
      kind: 'other',
      label: 'Two set, opened (content under 640 px)',
      render: () => open(() => bar('g-fb-3', 2, SET)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Opened, focus on the search',
      focus: '[data-test=filter-search]',
      render: () => open(() => bar('g-fb-4', 0, EN)),
    },
    {
      id: 'error',
      kind: 'error',
      label: 'A filter’s own error: To before From, opened',
      render: () =>
        open(() => bar('g-fb-5', 0, EN, '2026-12-12', '2026-01-01')),
    },
    {
      id: 'vi-long',
      kind: 'long',
      label: 'In Vietnamese, long values, three set, opened',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          open(() => bar('g-fb-6', 3, VI))
        ),
    },
    {
      id: 'pl',
      kind: 'other',
      label: 'In Polish, five set: the count’s plural',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'pl' }, () => bar('g-fb-7', 5, SET)),
    },
  ],
  notApplicable: {
    disabled:
      'each filter is its own control: one that can’t be used is disabled as that control is',
    loading:
      'the filters stay while the list loads; the list’s StateBlock shows the loading',
  },
});
