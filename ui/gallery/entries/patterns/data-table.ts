import { h } from 'vue';
import { amt } from '../../../src/lib/format';
import { t } from '../../../src/lib/session';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';
import { LONG_WORD } from '../../demo';

const cell = (label: string, v: string, cls = 'num') =>
  h('td', { class: cls, 'data-label': label }, v);

/** A ledger as the app draws it: one card per row under 480 px (tbl-cards). */
const ledger = (account = 'Checking (sample)') =>
  h('div', { class: 'overflow-x-auto box-hug' }, [
    h('table', { class: 'tbl tbl-cards' }, [
      h('thead', null, [
        h('tr', null, [
          h('th', null, 'Date'),
          h('th', null, 'Account'),
          h('th', { class: 'num' }, 'Debit'),
          h('th', { class: 'num' }, 'Credit'),
        ]),
      ]),
      h('tbody', null, [
        h('tr', null, [
          cell('Date', '2026-11-02', ''),
          cell('Account', account, 'cell-text'),
          cell('Debit', amt('1250', 'USD')),
          h('td', { class: 'num cell-none', 'data-label': 'Credit' }),
        ]),
        h('tr', null, [
          cell('Date', '2026-11-05', ''),
          cell('Account', 'Sales', 'cell-text'),
          h('td', { class: 'num cell-none', 'data-label': 'Debit' }),
          cell('Credit', amt('1250', 'USD')),
        ]),
      ]),
    ]),
  ]);

const ROWS: [string, number, 'group' | 'account' | 'total', string][] = [
  ['Income', 0, 'group', '12400'],
  ['Sales (sample)', 1, 'account', '12400'],
  ['Expenses', 0, 'group', '13650.25'],
  ['Cost of goods (sample)', 1, 'account', '11200.25'],
  ['Rent (sample)', 1, 'account', '2450'],
  ['Net profit', 0, 'total', '-1250.25'],
];
const INDENT = ['pl-0', 'pl-4'];

/** A statement: group rows, accounts under them, the total row (P&L's classes). */
const statement = (months = 1) =>
  as(SIGNED_IN.owner, () =>
    h(
      'div',
      {
        class: 'overflow-x-auto',
        role: 'region',
        tabindex: 0,
        'aria-label': t('statement.frame', { title: t('pl.title') }),
      },
      [
        h(
          'table',
          { class: 'tbl tbl-statement tbl-cards tbl-cards-wide tbl-sticky' },
          [
            h('thead', null, [
              h('tr', null, [
                h('th', { class: 'cell-account' }, t('pl.account')),
                ...Array.from({ length: months }, (_, m) =>
                  h('th', { class: 'num' }, [
                    h(
                      'span',
                      { class: 'th-wrap' },
                      months > 1
                        ? `2026-${String(m + 1).padStart(2, '0')}`
                        : '2026-01-01 – 2026-11-30'
                    ),
                  ])
                ),
              ]),
            ]),
            h(
              'tbody',
              null,
              ROWS.map(([name, level, kind, v]) =>
                h(
                  'tr',
                  {
                    class: {
                      'font-semibold': kind === 'group',
                      'bg-surface-subtle': kind !== 'account',
                      'font-bold': kind === 'total',
                    },
                  },
                  [
                    h('td', { class: 'cell-account' }, [
                      h(
                        'span',
                        { class: ['inline-block', INDENT[level]] },
                        name
                      ),
                    ]),
                    ...Array.from({ length: months }, (_, m) =>
                      h(
                        'td',
                        {
                          class: 'num',
                          'data-label':
                            months > 1
                              ? `2026-${String(m + 1).padStart(2, '0')}`
                              : 'Amount',
                        },
                        amt(months > 1 ? (Number(v) / 12).toFixed(2) : v, 'USD')
                      )
                    ),
                  ]
                )
              )
            ),
          ]
        ),
      ]
    )
  );

export default defineEntry({
  id: 'pattern-data-table',
  title: 'Data table',
  group: 'Patterns',
  source: 'styles.css',
  about:
    'The app’s tables (styles.css): as wide as their columns; one card per row at narrow widths, each value labelled; group and total rows shaded; a statement too wide for the page scrolls in its own frame, the account column held.',
  states: [
    {
      id: 'cards',
      kind: 'default',
      label: 'A ledger: a table, cards under 480 px (see 390)',
      render: () => ledger(),
    },
    {
      id: 'group-total',
      kind: 'other',
      label: 'A statement: group rows and the total, the true minus in it',
      render: () => statement(1),
    },
    {
      id: 'statement-scroll',
      kind: 'other',
      label: 'By month: wider than the page, it scrolls in its frame',
      render: () => statement(12),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'Focus on the scroll frame (arrows scroll it)',
      focus: '[role=region]',
      render: () => statement(12),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account name: it wraps in its cell',
      render: () => ledger(LONG_WORD),
    },
  ],
  notApplicable: {
    disabled: 'a table is read; its links are figures (statements)',
    loading: 'a table loads as a skeleton (Loading, error, empty)',
    error: 'a table that can’t load is an error notice (Loading, error, empty)',
  },
});
