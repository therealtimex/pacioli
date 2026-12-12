import { h } from 'vue';
import { amt } from '../../../src/lib/format';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

interface Figure {
  label: string;
  amount: string;
  currency: string;
  note: string;
}

/**
 * Headline amounts as a page puts them (Home's year so far, a report's
 * totals): a muted label, the amount in the figure size (`text-figure`,
 * semibold, tabular), its currency, and a muted line under it. The
 * amount never breaks; its currency may wrap below it.
 */
const figures = (items: Figure[]) =>
  h(
    'div',
    { class: 'grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4' },
    items.map((f) =>
      h('div', { class: 'ui-card p-4 space-y-1', 'data-test': 'figure' }, [
        h('p', { class: 'text-sm text-text-muted' }, f.label),
        h('p', { class: 'text-figure font-semibold tnum' }, [
          h('span', { class: 'whitespace-nowrap' }, f.amount),
          ' ',
          h(
            'span',
            { class: 'text-sm font-normal text-text-muted' },
            f.currency
          ),
        ]),
        h('p', { class: 'text-sm text-text-muted' }, f.note),
      ])
    )
  );

const usd = () =>
  figures([
    {
      label: 'Income',
      amount: amt('184250.4', 'USD'),
      currency: 'USD',
      note: 'Year to date',
    },
    {
      label: 'Expenses',
      amount: amt('131980.15', 'USD'),
      currency: 'USD',
      note: 'Year to date',
    },
    {
      label: 'Net profit',
      amount: amt('52270.25', 'USD'),
      currency: 'USD',
      note: '2 months with a loss',
    },
    {
      label: 'Cash in bank',
      amount: amt('-1840.6', 'USD'),
      currency: 'USD',
      note: 'At 2026-11-28, last reconciled',
    },
  ]);

const vnd = (words: [string, string, string, string, string]) =>
  figures([
    {
      label: words[0],
      amount: amt('7154585000', 'VND'),
      currency: 'VND',
      note: words[4],
    },
    {
      label: words[1],
      amount: amt('-12345678901234', 'VND'),
      currency: 'VND',
      note: words[4],
    },
    {
      label: words[2],
      amount: amt('2930183000', 'VND'),
      currency: 'VND',
      note: words[4],
    },
    {
      label: words[3],
      amount: amt('597336000', 'VND'),
      currency: 'VND',
      note: words[4],
    },
  ]);

export default defineEntry({
  id: 'pattern-figures',
  title: 'Figures',
  group: 'Patterns',
  source: 'theme.css',
  about:
    'Headline amounts: one size, --type-figure (24 px, text-figure), semibold with tabular figures; the amount never breaks, its currency may wrap below it.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Four figures in USD (a true minus when negative)',
      render: usd,
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long VND amounts, fourteen digits',
      render: () =>
        vnd(['Income', 'Expenses', 'Overdue', 'Cash in bank', 'Year to date']),
    },
    {
      id: 'vi',
      kind: 'other',
      label: 'In Vietnamese, VND',
      alone: true,
      render: () =>
        as({ ...SIGNED_IN.owner, lang: 'vi' }, () =>
          vnd([
            'Doanh thu',
            'Chi phí',
            'Khách hàng quá hạn',
            'Tiền gửi ngân hàng',
            'Từ đầu năm đến nay',
          ])
        ),
    },
  ],
  notApplicable: {
    focus:
      'a figure is read, not focused (a figure that opens its ledger is a fig-link)',
    disabled: 'a figure is read, not used',
    loading: 'a figure loads with its card: StateBlock or Skeleton',
    error:
      'a figure that failed isn’t shown: its card’s Alert says what failed',
  },
});
