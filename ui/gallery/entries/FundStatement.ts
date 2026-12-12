import { h } from 'vue';
import FundStatement from '../../src/components/FundStatement.vue';
import { LONG_WORD } from '../demo';
import { defineEntry } from '../types';
import type { FundRow } from '../../src/lib/association';

/** Synthetic figures only: an association's year in two funds. */
const COLUMNS = ['Operating fund', 'Reserve fund'];
const ACTIVITY: FundRow[] = [
  { kind: 'heading', label: 'Revenues', values: [] },
  {
    kind: 'account',
    label: '4000 - Assessments',
    account: '4000 - Assessments',
    values: ['120000.00', '30000.00', '150000.00'],
  },
  {
    kind: 'total',
    label: 'Total revenues',
    values: ['120000.00', '30000.00', '150000.00'],
  },
  { kind: 'heading', label: 'Expenses', values: [] },
  {
    kind: 'account',
    label: '6100 - Landscaping',
    account: '6100 - Landscaping',
    values: ['42000.00', '0.00', '42000.00'],
  },
  {
    kind: 'account',
    label: '6900 - Roof replacement',
    account: '6900 - Roof replacement',
    values: ['0.00', '18000.00', '18000.00'],
  },
  {
    kind: 'total',
    label: 'Total expenses',
    values: ['42000.00', '18000.00', '60000.00'],
  },
  {
    kind: 'result',
    label: 'Excess (deficit) of revenues over expenses',
    values: ['78000.00', '12000.00', '90000.00'],
  },
  { kind: 'heading', label: 'Changes in fund balances', values: [] },
  {
    kind: 'account',
    label: 'Fund balance at start',
    values: ['15000.00', '200000.00', '215000.00'],
  },
  {
    kind: 'account',
    label: 'Transfers in (out)',
    values: ['-20000.00', '20000.00', '0.00'],
  },
  {
    kind: 'result',
    label: 'Fund balance at end',
    values: ['73000.00', '232000.00', '305000.00'],
  },
];
const statement = (rows: FundRow[], columns = COLUMNS) =>
  h(FundStatement, {
    title: 'Statement of revenues, expenses and changes in fund balances',
    columns,
    rows,
    idBase: 'gallery-fund',
  });

export default defineEntry({
  id: 'fund-statement',
  title: "An association's statement by fund",
  group: 'Statements',
  source: 'FundStatement.vue',
  about:
    "A homeowners' or condo association's statement (issue 104 P6): one column per fund, then Total; headings, totals and results set apart. The rows come worded from the page.",
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Revenues, expenses and changes in fund balances',
      render: () => statement(ACTIVITY),
    },
    {
      id: 'focus',
      kind: 'focus',
      label: 'The frame, focused (it scrolls on its own)',
      render: () => statement(ACTIVITY),
      focus: '[data-test="fund-statement"]',
    },
    {
      id: 'empty',
      kind: 'other',
      label: 'A year with no revenues or expenses',
      render: () =>
        statement([
          { kind: 'heading', label: 'Revenues', values: [] },
          {
            kind: 'total',
            label: 'Total revenues',
            values: ['0.00', '0.00', '0.00'],
          },
        ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'Long fund and account names',
      render: () =>
        statement(
          ACTIVITY.map((r) =>
            r.kind === 'account'
              ? { ...r, label: `${LONG_WORD} ${r.label}` }
              : r
          ),
          [`${LONG_WORD} operating fund`, `${LONG_WORD} reserve fund`]
        ),
    },
  ],
  notApplicable: {
    disabled: 'it only reads; nothing to switch off',
    loading: 'its page shows the skeleton while the statement is read',
    error: "its page shows the read's error; the table has none of its own",
  },
});
