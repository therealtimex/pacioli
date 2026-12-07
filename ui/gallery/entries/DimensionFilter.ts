import { h } from 'vue';
import DimensionFilter from '../../src/components/DimensionFilter.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const OPTIONS = {
  costCenters: [
    { name: 'Main', depth: 0, isGroup: true, disabled: false },
    { name: 'Front counter', depth: 1, isGroup: false, disabled: false },
    { name: 'Kitchen', depth: 1, isGroup: false, disabled: false },
    { name: 'Old shop', depth: 1, isGroup: false, disabled: true },
  ],
  projects: [
    { name: 'Spring fair', disabled: false, status: 'Open' },
    { name: 'Catering 2025', disabled: false, status: 'closed' },
  ],
};

const filter = (
  idBase: string,
  query: Record<string, string> = {},
  options = OPTIONS
) => h(DimensionFilter, { idBase, query, options });

export default defineEntry({
  id: 'dimension-filter',
  title: 'Dimension filter',
  group: 'Statements',
  source: 'DimensionFilter.vue',
  about:
    'A report’s cost centre and project filter (#42): All, None set, or a name; a group takes the centres under it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'All',
      render: () => filter('g-dimf-1'),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the cost centre',
      focus: '#g-dimf-2-cc',
      render: () => filter('g-dimf-2'),
    },
    {
      id: 'chosen',
      kind: 'other',
      label: 'A centre chosen',
      render: () => filter('g-dimf-3', { costCenter: 'Front counter' }),
    },
    {
      id: 'none-set',
      kind: 'other',
      label: 'None set',
      render: () => filter('g-dimf-4', { unassigned: 'project' }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: () =>
        filter(
          'g-dimf-5',
          {},
          {
            ...OPTIONS,
            costCenters: [
              ...OPTIONS.costCenters,
              { name: LONG_WORD, depth: 1, isGroup: false, disabled: false },
            ],
          }
        ),
    },
  ],
  notApplicable: {
    disabled:
      'offered only when the company has centres or projects, and then always open',
    loading:
      'shown once the company’s centres have loaded; left out until then',
    error:
      'no error of its own: an unknown name in the address is the view’s refusal, said by the page',
  },
});
