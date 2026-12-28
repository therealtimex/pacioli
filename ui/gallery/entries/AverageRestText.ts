import { h } from 'vue';
import AverageRestText from '../../src/components/AverageRestText.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const rest = {
  item: 'Green tea',
  location: 'Shop',
  credit: '500000.00',
  books: '550000.00',
  diff: '50000.00',
  account: '632 - Cost of goods sold',
  left: 0,
  isRounding: undefined as true | undefined,
};
const text = (more: Partial<typeof rest> = {}, named = false) =>
  h(AverageRestText, { rest: { ...rest, ...more }, currency: 'VND', named });

export default defineEntry({
  id: 'average-rest-text',
  title: 'One of the goods sent back at average cost',
  group: 'Document',
  source: 'AverageRestText.vue',
  about:
    'Issue 404: what the note about goods sent back at average cost says for one of them. With several goods, each has its name.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'The only one',
      render: () => text(),
    },
    {
      id: 'named',
      kind: 'other',
      label: 'One of several',
      render: () => text({}, true),
    },
    {
      id: 'rounded',
      kind: 'other',
      label: 'Only rounding, more',
      render: () =>
        text({
          credit: '36666.00',
          books: '36671.00',
          diff: '5.00',
          account: '3389 - Goods received, not yet invoiced',
          isRounding: true,
        }),
    },
    {
      id: 'rounded-less',
      kind: 'other',
      label: 'Only rounding, less',
      render: () =>
        text({
          credit: '36669.00',
          books: '36661.00',
          diff: '-8.00',
          account: '3389 - Goods received, not yet invoiced',
          isRounding: true,
        }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long name',
      render: () => text({ item: LONG_WORD }, true),
    },
  ],
  notApplicable: {
    focus: 'A line of text: nothing in it takes focus.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'It reads what the page already has; the page shows its errors.',
  },
});
