import { h } from 'vue';
import ForeignLinesNote from '../../src/components/ForeignLinesNote.vue';
import { LONG_WORD } from '../demo';
import { dollarsOut, dongOut, foreign } from '../foreignLines';
import { defineEntry } from '../types';

type Props = InstanceType<typeof ForeignLinesNote>['$props'];
const shown = (props: Partial<Props> & Pick<Props, 'lines'>) => () =>
  h(ForeignLinesNote, { currency: 'VND', state: 'will', ...props });

const gain = { kind: 'gain', amount: '200000.00' } as const;

export default defineEntry({
  id: 'foreign-lines-note',
  title: 'Amounts in another currency',
  group: 'Document',
  source: 'ForeignLinesNote.vue',
  about:
    'A journal entry’s lines in another currency, on its approval and in a batch (issue 318): the amount, the rate as the bank prints it, and what they give in the books’ currency.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'Dollars out, books in đồng, at another rate than the books have',
      render: shown({ lines: foreign([dollarsOut()], { ...gain }) }),
    },
    {
      id: 'same',
      kind: 'other',
      label: 'Đồng out, books in dollars, nothing posted apart',
      render: shown({ lines: foreign([dongOut()]), currency: 'USD' }),
    },
    {
      id: 'more',
      kind: 'other',
      label: 'A closed batch row: the first three lines, and how many more',
      render: shown({
        lines: foreign(
          ['A', 'B', 'C', 'D', 'E'].map((x) =>
            dollarsOut({ account: `Bank USD ${x}` })
          ),
          { ...gain }
        ),
        limit: 3,
      }),
    },
    {
      id: 'taken-back',
      kind: 'other',
      label: 'Issue 453: paid before the period-end rates, entered after them',
      render: shown({
        lines: {
          ...foreign([dollarsOut()], { kind: 'gain', amount: '40000.00' }),
          takenBack: [
            { kind: 'gain', amount: '160000.00', account: '515' },
            { kind: 'loss', amount: '80000.00', account: '635' },
          ],
        },
      }),
    },
    {
      id: 'no-rate',
      kind: 'other',
      label: 'No rate was given; posted',
      render: shown({
        lines: foreign(
          [
            dollarsOut({
              amount: '-10.00',
              rate: null,
              worked: undefined,
              entered: '260000.00',
              posted: '254000.00',
            }),
          ],
          { kind: 'gain', amount: '6000.00' }
        ),
        state: 'posted',
      }),
    },
    {
      id: 'rounding',
      kind: 'other',
      label: 'An exchange line that only takes a rounding',
      render: shown({
        lines: foreign([dollarsOut({ posted: undefined })], {
          kind: 'rounding',
          amount: '1.00',
        }),
      }),
    },
    {
      id: 'cancel',
      kind: 'other',
      label: 'A request to cancel a posted entry',
      render: shown({
        lines: foreign([dollarsOut()], { kind: 'loss', amount: '200000.00' }),
        cancel: true,
      }),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'A long account name, large figures',
      render: shown({
        lines: foreign(
          [
            dollarsOut({
              account: LONG_WORD,
              amount: '-123456789.00',
              worked: '3197530835100.00',
              posted: '3135802440600.00',
            }),
          ],
          { kind: 'gain', amount: '61728394500.00' }
        ),
      }),
    },
  ],
  notApplicable: {
    focus: 'Nothing to act on.',
    disabled: 'Nothing to act on.',
    loading: 'Shown with the page’s data, never on its own.',
    error: 'The page shows its own errors.',
  },
});
