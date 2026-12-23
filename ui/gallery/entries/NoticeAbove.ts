import { h } from 'vue';
import NoticeAbove from '../../src/components/NoticeAbove.vue';
import { billsAbove } from '../../src/lib/beforeItsBill';
import { t } from '../../src/lib/session';
import type { BeforeItsBill } from '../../src/lib/view';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';

const above = (names: string[]) =>
  h(NoticeAbove, {
    title: t('beforeItsBill.title'),
    text: billsAbove(
      names.map((bill) => ({ bill } as BeforeItsBill)),
      t
    ),
    target: 'before-its-bill-heading',
  });

export default defineEntry({
  id: 'notice-above',
  title: 'A notice to read, above the decision',
  group: 'Document',
  source: 'NoticeAbove.vue',
  about:
    'Directly above the decision (issue 326): in a sentence, that there is a notice about the document or batch, with a jump to the whole of it. On a wide screen the decision has a panel of its own beside the documents, far from the notice.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One bill',
      render: () => above(['PINV-1001']),
    },
    {
      id: 'many',
      kind: 'other',
      label: 'A batch with seven bills',
      render: () => above([1, 2, 3, 4, 5, 6, 7].map((n) => `PINV-100${n}`)),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the jump',
      render: () => above(['PINV-1001']),
      focus: '[data-test="notice-above-jump"]',
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long word (wraps at 390)',
      render: () => above([LONG_WORD]),
    },
  ],
  notApplicable: {
    disabled: 'The jump always works.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
