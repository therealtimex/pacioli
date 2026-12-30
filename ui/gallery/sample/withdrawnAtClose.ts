/** Issue 268: Month end's withdrawn approvals, as the server gives them. */
import type {
  WithdrawnAtClose,
  WithdrawnRow,
} from '../../../agent-tools/viewTypes';

const row = (
  name: string,
  approval: string,
  more: Partial<WithdrawnRow>
): WithdrawnRow => ({
  ...{ approval, isBatch: false, action: 'submit' },
  ...{ schemaName: 'Payment', name, date: '2026-08-12', state: 'draft' },
  withdrawn: {
    ...{ by: 'Nguyễn Thị Mẫu', at: '2026-08-13T03:20:00.000Z' },
    mayAnswer: 'Nguyễn Thị Mẫu',
  },
  ...more,
});
const sale = { schemaName: 'SalesInvoice' };

export const OPEN_MONEY: WithdrawnRow[] = [
  row('PAY-1007', 'APR-1021', { money: { said: 'unknown', isOpen: true } }),
  row('PAY-1009', 'APR-1024', {
    ...{ state: 'posted', date: '2026-07-30' },
    money: { said: 'unknown', isOpen: true },
  }),
  row('PAY-1010', 'APR-1025', {
    ...{ state: 'gone', money: { said: 'sentOther', isOpen: true } },
    instead: [{ schemaName: 'Payment', name: 'PAY-1016' }],
  }),
  row('PAY-1011', 'APR-1026', {
    ...{ state: 'waits', request: 'APR-1030' },
    money: { said: 'sent', on: '2026-08-14', isOpen: true },
  }),
  row('PAY-1012', 'APR-1029', {
    state: 'gone',
    money: {
      ...{ said: 'sent', on: '2026-08-14', isOpen: true },
      otherDay: [
        { schemaName: 'Payment', name: 'PAY-1019', date: '2026-08-17' },
      ],
    },
  }),
];
/** Settled, but dated wrongly in the books. */
export const WRONG_DAY = row('PAY-1013', 'APR-1033', {
  state: 'posted',
  money: {
    ...{ said: 'sent', on: '2026-08-14' },
    wrongDay: [{ schemaName: 'Payment', name: 'PAY-1013', date: '2026-08-12' }],
  },
});
export const SETTLED: WithdrawnRow[] = [
  row('SINV-1040', 'APR-1022', {
    ...{ ...sale, state: 'posted' },
    changed: {
      date: { from: '2026-08-12', to: '2026-09-02' },
      amount: { from: '12000000', to: '11500000' },
    },
  }),
  row('SINV-1041', 'APR-1023', {
    ...{ ...sale, state: 'approvedAgain', request: 'APR-1031' },
    ...{ by: 'Trần Văn Mẫu', changed: { other: true } },
  }),
  row('SINV-1042', 'APR-1027', {
    ...{ ...sale, state: 'rejected', request: 'APR-1032', by: 'Trần Văn Mẫu' },
    changed: { party: { from: 'Công ty Hoa Sen', to: 'Công ty Bình Minh' } },
  }),
  row('SINV-1039', 'APR-1028', { ...sale, action: 'cancel', state: 'stands' }),
];
export const listOf = (rows: WithdrawnRow[], more = 0): WithdrawnAtClose => ({
  count: rows.length + more,
  open: rows.filter((r) => r.money?.isOpen).length,
  rows,
});
