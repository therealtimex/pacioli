import { h } from 'vue';
import WholeText from '../../src/components/WholeText.vue';
import { defineEntry } from '../types';

const box = (text: string, width: string) => () =>
  h('p', { style: { width, fontSize: '0.875rem' } }, [h(WholeText, { text })]);

export default defineEntry({
  id: 'whole-text',
  title: 'WholeText',
  group: 'Document',
  source: 'WholeText.vue',
  about:
    'A sentence whose ISO dates and document numbers (SINV-1003) never split at their hyphens; it wraps at its spaces (task ga6).',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'A date and a number in a sentence',
      render: box(
        'SINV-1050 still bills Dana Wu (sample), from 2026-09-01: withdrawn.',
        '20rem'
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Narrow: it wraps at a space, never inside a date or a number',
      render: box(
        'Thành viên 24 (synthetic): ra khỏi hợp tác xã ngày 2025-09-30 · SINV-1074, HTX-PB-0001',
        '9rem'
      ),
    },
  ],
  notApplicable: {
    focus: 'text: nothing in it takes focus',
    disabled: 'text: nothing to turn off',
    loading: 'the page around it loads',
    error: 'the page around it says a failure',
  },
});
