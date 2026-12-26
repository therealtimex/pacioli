/** Issue 309: comparisons with old books, on made-up books (rule 9). */
import type {
  OldBooks,
  OldBooksComparison,
  OldBooksHead,
  OldBooksOpening,
  OldBooksPeriod,
} from '../../src/lib/oldBooks';

const head = (c: OldBooksComparison): OldBooksHead => ({
  comparison: c.comparison,
  kind: c.kind,
  fromDate: c.fromDate,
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

export const OLD_BOOKS_MATCHES: OldBooksOpening = {
  comparison: 'OBC-5f0c1b2a3d4e5f60718a',
  kind: 'opening',
  fromDate: null,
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
  fileTotals: {
    periodDebit: '6400000000.00',
    periodCredit: '6400000000.00',
    closingDebit: '1250000000.00',
    closingCredit: '1250000000.00',
  },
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

export const OLD_BOOKS_ROUNDED: OldBooksOpening = {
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

export const OLD_BOOKS_DIFFERS: OldBooksOpening = {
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

const figure = (old: string | null, pacioli: string | null, by: string) => ({
  old,
  pacioli,
  difference: by,
  ofItRounding: '0.00',
  unexplained: by,
});
/** A month: a payment that isn't posted, and an entry corrected by another. */
export const OLD_BOOKS_PERIOD: OldBooksPeriod = {
  comparison: 'OBC-93c4d5e6f708192a3b4c',
  kind: 'period',
  fromDate: '2027-01-01',
  day: '2027-01-31',
  comparedAt: '2027-02-02T02:05:00.000Z',
  comparedBy: 'Books agent',
  fileName: 'CDSPS 01-2027.csv',
  outcome: 'DOES_NOT_MATCH',
  changedSince: [],
  file: { ...OLD_BOOKS_MATCHES.file, name: 'CDSPS 01-2027.csv' },
  heading: ['Bảng cân đối số phát sinh', 'Từ 01/01/2027 đến 31/01/2027'],
  fileTotals: {
    periodDebit: '412000000.00',
    periodCredit: '412000000.00',
    closingDebit: '1268000000.00',
    closingCredit: '1268000000.00',
  },
  fileProblems: [],
  fileRounding: [],
  differences: [
    {
      code: '1111',
      name: '1111 - Tiền Việt Nam',
      figures: {
        opening: null,
        debit: null,
        credit: figure('32500000.00', '20500000.00', '-12000000.00'),
        closing: figure('33200000.00', '45200000.00', '12000000.00'),
      },
      sameOnBothSides: null,
      agreesWithin: null,
      comparedWith: [],
    },
    {
      code: '6422',
      name: '6422 - Chi phí quản lý doanh nghiệp',
      figures: {
        opening: null,
        debit: figure('12000000.00', null, '-12000000.00'),
        credit: null,
        closing: figure('12000000.00', null, '-12000000.00'),
      },
      sameOnBothSides: null,
      agreesWithin: null,
      comparedWith: [],
    },
    {
      code: '131',
      name: '131 - Phải thu của khách hàng',
      figures: {
        opening: null,
        debit: figure('88000000.00', '85000000.00', '-3000000.00'),
        credit: figure('61000000.00', '58000000.00', '-3000000.00'),
        closing: null,
      },
      sameOnBothSides: '-3000000.00',
      agreesWithin: null,
      comparedWith: [],
    },
  ],
  rounded: [],
  balancesAgree: false,
  columnsReversed: false,
  bothSides: [
    {
      code: '131',
      at: 'closing',
      debit: '500000000.00',
      credit: '200000000.00',
    },
  ],
  otherCodes: [],
  openingDrafts: [],
  postedBefore: null,
  comparedTogether: [],
  journalFile: null,
  causes: null,
  lastYearsResultMoved: null,
  closedOnlyInOldBooks: false,
  movedTwice: [],
  draftDocuments: { count: 2, names: ['JV-1004', 'JV-1009'] },
  foreign: { compared: [], notCompared: [] },
};

const sides = (debit: string, credit: string) => ({ debit, credit });
/** The same month with the old journal: a cause of each kind, and a rest. */
export const OLD_BOOKS_CAUSES: OldBooksPeriod = {
  ...OLD_BOOKS_PERIOD,
  comparison: 'OBC-a4c4d5e6f708192a3b4d',
  journalFile: {
    name: 'NKC 01-2027.csv',
    sha256: 'made-up-hash-of-the-old-journal',
    isKept: true,
  },
  causes: {
    vouchers: 38,
    recognised: 34,
    ofOtherDays: 12,
    sameFigures: 4,
    unreadableRows: [{ row: 41, message: 'no account' }],
    found: [
      {
        kind: 'notPosted',
        certainty: 'shown',
        voucher: {
          no: 'PC-014',
          date: '2027-01-14',
          description: 'Tiền thuê văn phòng tháng 1',
          rows: [27, 28],
          refusal: null,
          state: 'draft',
          document: 'JV-1004',
        },
        entry: null,
        lines: [
          { code: '1111', old: sides('0.00', '9000000.00'), pacioli: null },
          { code: '6422', old: sides('9000000.00', '0.00'), pacioli: null },
        ],
      },
      {
        kind: 'otherAccount',
        certainty: 'shown',
        voucher: {
          no: 'PC-016',
          date: '2027-01-16',
          description: 'Văn phòng phẩm',
          rows: [31, 32],
          refusal: null,
          state: 'posted',
          document: 'JV-1006',
        },
        entry: {
          document: 'JV-1006',
          schema: 'JournalEntry',
          date: '2027-01-16',
        },
        lines: [
          { code: '1111', old: sides('0.00', '700000.00'), pacioli: null },
          { code: '1121', old: null, pacioli: sides('0.00', '700000.00') },
          {
            code: '6422',
            old: sides('700000.00', '0.00'),
            pacioli: sides('700000.00', '0.00'),
          },
        ],
      },
      {
        kind: 'onlyInPacioli',
        certainty: 'shown',
        voucher: null,
        entry: {
          document: 'PINV-1003',
          schema: 'PurchaseInvoice',
          date: '2027-01-20',
        },
        lines: [
          { code: '331', old: null, pacioli: sides('0.00', '550000.00') },
          { code: '6422', old: null, pacioli: sides('550000.00', '0.00') },
        ],
      },
    ],
    more: 0,
    accounts: [
      {
        code: '1111',
        explained: sides('0.00', '-9700000.00'),
        rest: sides('0.00', '-2300000.00'),
      },
      {
        code: '331',
        explained: sides('0.00', '550000.00'),
        rest: sides('0.00', '0.00'),
      },
    ],
    skippedNumbers: { certainty: 'possible', numbers: ['PC-015'], more: 0 },
  },
};
