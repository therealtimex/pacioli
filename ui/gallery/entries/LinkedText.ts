import { h } from 'vue';
import LinkedText from '../../src/components/LinkedText.vue';
import { defineEntry } from '../types';

const box = (text: string, names: string[], width: string) => () =>
  h('p', { style: { width, fontSize: '0.875rem' } }, [
    h(LinkedText, {
      text,
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    }),
  ]);

export default defineEntry({
  id: 'linked-text',
  title: 'LinkedText',
  group: 'Document',
  source: 'LinkedText.vue',
  about:
    'A sentence in which the documents it names are links to them, each kept whole (task vn12). The caller gives the words and the documents.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One document in a sentence',
      render: box(
        'Besides this one: JV-1001 of 2027-01-01 (posted).',
        ['JV-1001'],
        '20rem'
      ),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Narrow, two documents: it wraps between them',
      render: box(
        'Ngoài bút toán này còn có: JV-1001 ngày 2027-01-01 (bản nháp); JV-1003 ngày 2027-01-01 (bản nháp).',
        ['JV-1001', 'JV-1003'],
        '9rem'
      ),
    },
  ],
  notApplicable: {
    focus: 'the links are the shared ones',
    disabled: 'text and links: nothing to turn off',
    loading: 'the page around it loads',
    error: 'the page around it says a failure',
  },
});
