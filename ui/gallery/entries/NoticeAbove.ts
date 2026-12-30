import { h } from 'vue';
import NoticeAbove from '../../src/components/NoticeAbove.vue';
import { billsAbove } from '../../src/lib/beforeItsBill';
import { cameInAbove } from '../../src/lib/cameIn';
import { dateGoesAbove } from '../../src/lib/dateGoes';
import { pricesAbove } from '../../src/lib/otherPrice';
import { t } from '../../src/lib/session';
import type { BeforeItsBill, VatInCost } from '../../src/lib/view';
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
      id: 'other-price',
      kind: 'other',
      label: 'Two bills at another price than their goods receipts (issue 460)',
      render: () =>
        h(NoticeAbove, {
          title: t('otherPrice.title'),
          text: pricesAbove(['PINV-1001', 'PINV-1002'], t),
          target: 'other-price-heading',
        }),
    },
    {
      id: 'alone',
      kind: 'other',
      label: 'The sentence is all there is: no jump (issue 335)',
      render: () =>
        h(NoticeAbove, {
          title: t('discountGoes.title'),
          text: t('discountGoes.above'),
        }),
    },
    {
      id: 'date',
      kind: 'other',
      label: 'A cancel: two accounts with later entries (issue 345)',
      render: () =>
        h(NoticeAbove, {
          title: t('dateGoes.title'),
          text: dateGoesAbove(
            {
              entry: 'JV-1003',
              date: '2026-07-05',
              accounts: [
                { account: '1121-82 - USD', latest: '2026-07-12' },
                { account: '1121-83 - EUR', latest: '2026-07-15' },
              ],
              replacement: null,
              note: '',
            },
            t
          ),
        }),
    },
    {
      id: 'came-in',
      kind: 'other',
      label: 'A batch with bills whose goods may be in already (issue 460)',
      render: () =>
        h(NoticeAbove, {
          title: t('maybeTwice.titleBought'),
          text: cameInAbove(
            [1, 2].map(
              (n) =>
                ({
                  name: `PINV-104${n}`,
                  left: [{ kind: 'cameIn', receipts: [`PREC-100${n}`] }],
                } as unknown as VatInCost & { name: string })
            ),
            true,
            t
          ),
          target: 'vat-in-cost-heading',
        }),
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
