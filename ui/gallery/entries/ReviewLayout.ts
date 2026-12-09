import { h } from 'vue';
import ReviewLayout from '../../src/components/ReviewLayout.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const box = (text: string, test: string) =>
  h('section', { class: 'ui-card p-4', 'data-test': test }, text);
const layout = (main: string) =>
  h(ReviewLayout, null, {
    default: () => [
      box(main, 'sample-summary'),
      box('Documents', 'sample-documents'),
      box('What posts to the ledger', 'sample-posts'),
    ],
    aside: () => box('Your decision', 'sample-decide'),
  });

export default defineEntry({
  id: 'review-layout',
  title: 'Review layout',
  group: 'Document',
  source: 'ReviewLayout.vue',
  about:
    'One layout for a batch and a single approval (#70): the review in the main column, the decision in a side panel, sticky from 1024 px up and last below that.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Review beside the decision',
      render: () => layout('Summary: 3 sales invoices, 650.00 USD'),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long unbroken word in the main column',
      render: () => layout(LONG_WORD),
    },
  ],
  notApplicable: {
    focus: 'A frame: what it holds takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'The page shows its own loading before the layout.',
    error: 'The page shows its own errors above it.',
  },
});
