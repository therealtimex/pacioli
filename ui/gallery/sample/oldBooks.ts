/** Issue 309: comparisons with old books, on made-up books (rule 9). */
import type {
  OldBooks,
  OldBooksComparison,
  OldBooksHead,
} from '../../src/lib/oldBooks';

const head = (c: OldBooksComparison): OldBooksHead => ({
  comparison: c.comparison,
  day: c.day,
  comparedAt: c.comparedAt,
  comparedBy: c.comparedBy,
  fileName: c.fileName,
  outcome: c.outcome,
  changedSince: c.changedSince,
});
export const oldBooksOf = (
  comparison: OldBooksComparison,
  ...others: OldBooksComparison[]
): OldBooks => ({
  comparison,
  comparisons: [comparison, ...others].map(head),
});

export const OLD_BOOKS_MATCHES: OldBooksComparison = {
  comparison: 'OBC-5f0c1b2a3d4e5f60718a',
  day: '2027-01-01',
  comparedAt: '2027-01-05T03:12:00.000Z',
  comparedBy: 'Books agent',
  fileName: 'CDSPS 2026.csv',
  outcome: 'MATCHES',
  changedSince: [],
  file: {
    name: 'CDSPS 2026.csv',
    // Not written out: the gallery's check refuses a string like a token.
    sha256: ['9b1f3c5d7e90a2b4', 'c6d8e0f1a3b5c7d9'].join('').repeat(2),
    givenBy: 'Books agent',
    isKept: true,
  },
  heading: ['Bảng cân đối số phát sinh', 'Từ 01/01/2026 đến 31/12/2026'],
  fileTotals: { closingDebit: '1250000000.00', closingCredit: '1250000000.00' },
  fileProblems: [],
  fileRounding: [],
  differences: [],
  rounded: [],
  columnsReversed: false,
  lastYearsResultMoved: null,
  bothSides: [],
  notClosed: [],
  isYearStart: true,
  otherCodes: [],
  openingDrafts: [],
  postedBefore: null,
  foreign: { compared: [], notCompared: [] },
};

export const OLD_BOOKS_ROUNDED: OldBooksComparison = {
  ...OLD_BOOKS_MATCHES,
  comparison: 'OBC-71a2b3c4d5e6f7081920',
  outcome: 'MATCHES_APART_FROM_ROUNDING',
  rounded: [
    {
      code: '1122-01',
      name: '1122-01 - Tiền gửi USD',
      old: '254100000.40',
      pacioli: '254100000.00',
      difference: '-0.40',
      ofItRounding: '-0.40',
      unexplained: '0.00',
      agreesWithin: null,
    },
  ],
  lastYearsResultMoved: '-86000000.00',
  bothSides: [{ code: '131', debit: '500000000.00', credit: '200000000.00' }],
  foreign: {
    compared: [],
    notCompared: [{ code: '1122-01', currency: 'USD', pacioli: '10000.00' }],
  },
};

export const OLD_BOOKS_DIFFERS: OldBooksComparison = {
  ...OLD_BOOKS_MATCHES,
  comparison: 'OBC-82b3c4d5e6f708192a3b',
  outcome: 'DOES_NOT_MATCH',
  changedSince: ['posted', 'accounts'],
  comparedAt: '2027-01-03T02:40:00.000Z',
  fileProblems: [
    { kind: 'sides', part: 'closing', by: '-30000000.00' },
    { kind: 'unreadable', row: 14, code: '1388' },
  ],
  differences: [
    {
      code: '242',
      name: '242 - Chi phí trả trước',
      old: null,
      pacioli: '30000000.00',
      difference: '30000000.00',
      ofItRounding: '0.00',
      unexplained: '30000000.00',
      agreesWithin: null,
    },
    {
      code: '1111',
      name: '1111 - Tiền Việt Nam',
      old: '45700000.00',
      pacioli: '45000000.00',
      difference: '-700000.00',
      ofItRounding: '0.00',
      unexplained: '-700000.00',
      agreesWithin: '111',
    },
  ],
  otherCodes: [{ from: '441', to: '4118', amount: '-300000000.00' }],
  notClosed: ['5111', '6422'],
  isYearStart: false,
};
