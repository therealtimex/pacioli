/**
 * Issue 403: synthetic filed VAT returns, as the vat-filed view gives them
 * (agent-tools/vat/setVatFiled.ts).
 */
import type { VatFiledPage } from '../../src/lib/vatFiled';

const NO_ASKS = { '24a': false, '37': null, '38': null };
export const FILED_NONE: VatFiledPage = {
  period: '2026-08',
  ended: true,
  to: '2026-08-31',
  today: '2026-10-05',
  dueOn: '2026-09-21',
  only43: false,
  record: null,
  leftOut: null,
  overlaps: null,
  notAPeriod: false,
  before: null,
  now: { net: '50000000.00', asks: { ...NO_ASKS, '24a': true } },
  then: null,
  difference: null,
};
/** 33 million of VAT paid at customs was in [24a]. */
export const FILED: VatFiledPage = {
  ...FILED_NONE,
  record: {
    record: 1,
    filedOn: '2026-09-18',
    figures: { '40': '17000000', '43': '0', '24a': '33000000' },
    by: 'Lan Nguyen',
  },
  then: FILED_NONE.now,
  difference: {
    net: '-33000000.00',
    imports: '-33000000.00',
    rest: '0.00',
  },
};
/** More of the difference than customs explains. */
export const FILED_WRONG: VatFiledPage = {
  ...FILED,
  record: {
    ...FILED.record!,
    figures: { '40': '1700000', '43': '0', '24a': '33000000' },
  },
  difference: {
    net: '-48300000.00',
    imports: '-33000000.00',
    rest: '-15300000.00',
  },
};
export const FILED_TWICE: VatFiledPage = {
  ...FILED,
  record: {
    record: 2,
    filedOn: '2026-10-02',
    figures: { '40': '19000000', '43': '0', '24a': '31000000' },
    by: 'Lan Nguyen',
    first: {
      record: 1,
      filedOn: '2026-09-18',
      figures: { '40': '17000000', '43': '0', '24a': '33000000' },
    },
  },
  difference: {
    net: '-31000000.00',
    imports: '-31000000.00',
    rest: '0.00',
  },
};
export const FILED_BEFORE_MISSING: VatFiledPage = {
  ...FILED_NONE,
  before: '2026-07',
  now: {
    net: '-12000000.00',
    asks: { '24a': true, '37': null, '38': '30000000.00' },
  },
};
export const FILED_ONLY_43: VatFiledPage = {
  ...FILED_NONE,
  period: '2026-06',
  to: '2026-06-30',
  dueOn: '2026-07-20',
  only43: true,
  now: null,
};
export const FILED_LEFT_OUT: VatFiledPage = {
  ...FILED_NONE,
  leftOut: 'mismatch',
};
export const FILED_OVERLAPS: VatFiledPage = {
  ...FILED_NONE,
  overlaps: '2026-Q3',
  now: null,
};
export const FILED_UNREAD: VatFiledPage = { ...FILED_NONE, now: null };
