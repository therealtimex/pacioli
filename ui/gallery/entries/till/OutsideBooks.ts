import { h } from 'vue';
import OutsideBooks from '../../../src/components/till/OutsideBooks.vue';
import { as, SIGNED_IN } from '../../as';
import { defineEntry } from '../../types';

const ROW = {
  invoice: 'SINV-1005',
  returnAgainst: 'SINV-1002',
  method: 'Bank',
  amount: '218.18',
};
type Row = typeof ROW & {
  tooMuch?: string;
  positive?: true;
  cash?: true;
  madeAgain?: string;
  otherWay?: true;
};
const notice = (rows: Row[], lang?: 'vi') => () =>
  as({ ...SIGNED_IN.owner, lang }, () =>
    h(OutsideBooks, { rows, currency: 'USD' })
  );

export default defineEntry({
  id: 'till-outside-books',
  title: 'Till: paid back by bank, not recorded by the discard',
  group: 'Till',
  source: 'till/OutsideBooks.vue',
  about:
    'A till paid money back by bank, transfer or card for a return that couldn’t post and was discarded. The cash count can’t show it and the discard doesn’t record it, so the session’s page, the close and the approver say to record it if the books don’t have it yet. The words stay true after it’s recorded.',
  states: [
    {
      id: 'default',
      kind: 'default',
      label: 'One refund by bank',
      render: notice([ROW]),
    },
    {
      id: 'over-sale',
      kind: 'other',
      label:
        'For a return that gave back too much: only the rest is left to record',
      render: notice([{ ...ROW, tooMuch: '8.18' }]),
    },
    {
      id: 'positive',
      kind: 'other',
      label:
        'For a return saved with a positive quantity: the new one can give back more',
      render: notice([
        { ...ROW, tooMuch: '0.00', positive: true },
        {
          ...ROW,
          invoice: 'SINV-1006',
          method: 'Cash',
          cash: true,
          tooMuch: '0.00',
          positive: true,
        },
      ]),
    },
    {
      id: 'made-again',
      kind: 'other',
      label: 'Both made again: by bank only the rest is left, in cash nothing',
      render: notice([
        { ...ROW, tooMuch: '8.18', madeAgain: 'SINV-1009' },
        {
          ...ROW,
          invoice: 'SINV-1006',
          method: 'Cash',
          cash: true,
          tooMuch: '8.18',
          madeAgain: 'SINV-1010',
        },
      ]),
    },
    {
      id: 'other-way',
      kind: 'other',
      label: 'Made again with another payment method: to be corrected',
      render: notice([
        { ...ROW, tooMuch: '8.18', madeAgain: 'SINV-1009', otherWay: true },
      ]),
    },
    {
      id: 'two',
      kind: 'other',
      label: 'Two, by different methods',
      render: notice([
        ROW,
        { ...ROW, invoice: 'SINV-1006', method: 'Transfer', amount: '40.00' },
      ]),
    },
    {
      id: 'long',
      kind: 'long',
      label: 'In Vietnamese',
      alone: true,
      render: notice([ROW], 'vi'),
    },
  ],
  notApplicable: {
    loading: 'shown with its session, which loads first',
    error: 'it says no error of its own',
    focus: 'it has nothing to focus',
    disabled: 'it has no control',
  },
});
