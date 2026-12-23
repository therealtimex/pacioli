import type { PeriodCloseCheck } from '../../src/lib/periodClose';

/** Issue 349: get_period_close_check. Made-up entries and amounts. */
const entry = (n: number, date = '2027-01-01', amount = '490000') => ({
  name: `JV-${n}`,
  date,
  amount,
});
export const CHECK_READY: PeriodCloseCheck = {
  fromDate: '2027-01-01',
  toDate: '2027-01-31',
  currency: 'VND',
  ready: true,
  drafts: { count: 0, documents: [] },
  openApprovals: { count: 0, approvals: [], batches: [] },
  unreconciledBankLines: { count: 0, lines: [] },
  trialBalance: { balanced: true, totals: {} },
  lock: { lockDate: '2026-12-31', lastChange: null, periodLocked: false },
  yearEnd: null,
  yearStart: { missing: [] },
};
const TWICE = {
  fiscalYearEnd: '2026-12-31',
  date: '2027-01-01',
  moved: '990000',
  right: '490000',
  stillToMove: '-500000',
  entries: [entry(1003, '2027-01-01', '500000'), entry(1007)],
};
/** Moved twice: the only reason. */
export const YEAR_START_TWICE: PeriodCloseCheck = {
  ...CHECK_READY,
  ready: false,
  notReady: ['yearStart'],
  yearStart: {
    missing: [],
    onToDate: [{ ...TWICE, kind: 'wrong' }],
    wrong: [TWICE],
  },
};
/** A loss, too little of it moved. */
export const YEAR_START_LOSS: PeriodCloseCheck = {
  ...YEAR_START_TWICE,
  yearStart: {
    missing: [],
    onToDate: [
      {
        ...TWICE,
        kind: 'wrong',
        moved: '-300000',
        right: '-450000',
        stillToMove: '-150000',
        entries: [entry(1003, '2027-01-01', '-300000')],
      },
    ],
  },
};
/** Set right since: by an entry of the same year, or by a later year. */
export const YEAR_START_SINCE: PeriodCloseCheck = {
  ...YEAR_START_TWICE,
  yearStart: {
    missing: [],
    onToDate: [
      {
        ...TWICE,
        kind: 'wrong',
        stillToMove: undefined,
        since: 'entry',
        by: [entry(1012, '2027-02-10', '-500000')],
      },
    ],
  },
};
export const YEAR_START_LATER: PeriodCloseCheck = {
  ...YEAR_START_TWICE,
  yearStart: {
    missing: [],
    onToDate: [
      {
        ...TWICE,
        kind: 'wrong',
        stillToMove: undefined,
        since: 'laterYearStart',
        by: [],
      },
    ],
  },
};
/** This start evened out the older one, and its own year changed after. */
export const YEAR_START_EVENED: PeriodCloseCheck = {
  ...YEAR_START_TWICE,
  fromDate: '2028-01-01',
  toDate: '2028-01-31',
  yearStart: {
    missing: [],
    onToDate: [
      YEAR_START_LATER.yearStart!.onToDate![0],
      {
        fiscalYearEnd: '2027-12-31',
        date: '2028-01-01',
        kind: 'wrong',
        moved: '-200000',
        right: '400000',
        stillToMove: '100000',
        evened: '500000',
        own: '300000',
        entries: [entry(1021, '2028-01-01', '-200000')],
      },
    ],
  },
};
/** Not moved at all: the month is ready, and it is still to do. */
export const YEAR_START_MISSING: PeriodCloseCheck = {
  ...CHECK_READY,
  yearStart: {
    missing: [
      { fiscalYearEnd: '2026-12-31', date: '2027-01-01', amount: '490000' },
    ],
  },
};
export const YEAR_START_ASK: PeriodCloseCheck = {
  ...CHECK_READY,
  yearStart: {
    missing: [],
    alsoMoved: [
      { date: '2027-01-01', entries: [entry(1009, '2027-01-15', '40000')] },
    ],
  },
};
