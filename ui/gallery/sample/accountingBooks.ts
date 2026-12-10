/**
 * Task 108b (issue 108): synthetic TT133 accounting books for the gallery,
 * shaped as `accounting-books` and `accounting-book` give them. Real-size
 * đồng amounts; every name is made up.
 */
import type {
  AccountingBook,
  BookColumn,
  BookLabel,
  BookRow,
  BookSummary,
} from '../../src/lib/accountingBooks';

const L = (local: string, en: string): BookLabel => ({ local, en });
const SOURCE = {
  // The gallery names no host but GitHub (check.cjs): the repository's
  // notes on the books stand in for the circular's copy.
  text: 'Phụ lục 4, Thông tư 133/2016/TT-BTC (a consolidated copy)',
  url: 'https://github.com/therealtimex/pacioli/blob/master/docs/statutory-forms.md',
  kind: 'secondary' as const,
};
const BASIS = 'Thông tư 133/2016/TT-BTC, Phụ lục 4';
const NOTE =
  'Layout read from a consolidated copy of the circular: a secondary source, until a local accountant reviews it.';
const VOUCHER = L('Chứng từ', 'Voucher');
const MOVEMENT = L('Số phát sinh', 'Movements');
const BALANCE = L('Số dư', 'Balance');

const S12_COLUMNS: (BookColumn & { amount: boolean })[] = [
  ['postingDate', 'A', 'Ngày, tháng ghi sổ', 'Posting date', null],
  ['voucherNo', 'B', 'Số hiệu', 'Number', VOUCHER],
  ['voucherDate', 'C', 'Ngày, tháng', 'Date', VOUCHER],
  ['description', 'D', 'Diễn giải', 'Description', null],
  ['contraAccount', 'E', 'TK đối ứng', 'Contra account', null],
  ['discountTerm', '1', 'Thời hạn được chiết khấu', 'Discount term', null],
  ['debit', '2', 'Nợ', 'Debit', MOVEMENT],
  ['credit', '3', 'Có', 'Credit', MOVEMENT],
  ['balanceDebit', '4', 'Nợ', 'Debit', BALANCE],
  ['balanceCredit', '5', 'Có', 'Credit', BALANCE],
].map(([key, code, local, en, group]) => ({
  key: key as string,
  code: code as string,
  label: L(local as string, en as string),
  group: group as BookLabel | null,
  amount: ['debit', 'credit', 'balanceDebit', 'balanceCredit'].includes(
    key as string
  ),
}));

const NAMES: Record<string, BookLabel> = {
  'VN-S03a-DNN': L('Sổ Nhật ký chung', 'General journal'),
  'VN-S03b-DNN': L(
    'Sổ Cái (dùng cho hình thức Nhật ký chung)',
    'General ledger'
  ),
  'VN-S04a-DNN': L('Sổ quỹ tiền mặt', 'Cash book'),
  'VN-S04b-DNN': L(
    'Sổ kế toán chi tiết quỹ tiền mặt',
    'Cash book (accounting detail)'
  ),
  'VN-S05-DNN': L('Sổ tiền gửi ngân hàng', 'Bank book'),
  'VN-S09-DNN': L('Sổ tài sản cố định', 'Fixed asset register'),
  'VN-S12-DNN': L(
    'Sổ chi tiết thanh toán với người mua (người bán)',
    'Receivables and payables by party'
  ),
};
const READS: Record<string, BookSummary['reads']> = {
  'VN-S03a-DNN': { kind: 'journal' },
  'VN-S03b-DNN': { kind: 'accounts', accounts: [], sectionBy: 'level1' },
  'VN-S04a-DNN': { kind: 'accounts', accounts: ['111'], sectionBy: 'account' },
  'VN-S04b-DNN': { kind: 'accounts', accounts: ['111'], sectionBy: 'account' },
  'VN-S05-DNN': { kind: 'accounts', accounts: ['112'], sectionBy: 'account' },
  'VN-S09-DNN': { kind: 'fixedAssets' },
  'VN-S12-DNN': {
    kind: 'accounts',
    accounts: ['131', '331'],
    sectionBy: 'party',
  },
};

/** TT133's seven, as `list_accounting_books` gives them. */
export const BOOK_LIST: BookSummary[] = Object.keys(NAMES).map((id) => ({
  id,
  country: 'Vietnam',
  name: NAMES[id],
  basis: BASIS,
  source: SOURCE,
  reads: READS[id],
  columns: S12_COLUMNS.map(({ key, code, label, group }) => ({
    key,
    code,
    label,
    group,
  })),
  status: 'preview',
  statusNote: NOTE,
  applies: true,
}));

/** One the company's books don't have (the fixed asset register, say). */
export const BOOK_LIST_ONE_NOT_APPLYING: BookSummary[] = BOOK_LIST.map((b) =>
  b.id === 'VN-S09-DNN' ? { ...b, applies: false } : b
);

const row = (
  kind: BookRow['kind'],
  cells: Record<string, string>,
  reference?: BookRow['reference']
): BookRow => ({
  kind,
  cells: Object.fromEntries(
    S12_COLUMNS.map((c) => [c.key, cells[c.key] ?? ''])
  ),
  ...(reference ? { reference } : {}),
});

function section(
  party: string,
  sold: string,
  paid: string,
  closing: string,
  n: number
) {
  return {
    key: `131\u0000${party}`,
    account: { name: 'Phải thu của khách hàng', code: '131' },
    party,
    heading: `Tài khoản: 131 Phải thu của khách hàng; Đối tượng: ${party}`,
    rows: [
      row('opening', { description: '- Số dư đầu kỳ', balanceDebit: '0.00' }),
      row('movements', { description: '- Số phát sinh trong kỳ' }),
      row(
        'entry',
        {
          postingDate: '2026-03-15',
          voucherNo: `SINV-100${n}`,
          voucherDate: '2026-03-15',
          description: `Bán hàng cho ${party}`,
          contraAccount: '5111',
          debit: sold,
          balanceDebit: sold,
        },
        { referenceType: 'SalesInvoice', referenceName: `SINV-100${n}` }
      ),
      row(
        'entry',
        {
          postingDate: '2026-04-02',
          voucherNo: `PAY-100${n}`,
          voucherDate: '2026-04-02',
          description: `${party} thanh toán`,
          contraAccount: '1121',
          credit: paid,
          balanceDebit: closing,
        },
        { referenceType: 'Payment', referenceName: `PAY-100${n}` }
      ),
      row('total', {
        description: '- Cộng số phát sinh',
        debit: sold,
        credit: paid,
      }),
      row('closing', { description: '- Số dư cuối kỳ', balanceDebit: closing }),
    ],
    opening: '0.00',
    debit: sold,
    credit: paid,
    closing,
  };
}

/** S12-DNN for 2026: two customers on 131, the book ties. */
export const S12_TIES: AccountingBook = {
  book: {
    id: 'VN-S12-DNN',
    country: 'Vietnam',
    name: NAMES['VN-S12-DNN'],
    basis: BASIS,
    source: SOURCE,
    status: 'preview',
    statusNote: NOTE,
  },
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  currency: 'VND',
  columns: S12_COLUMNS,
  filters: { account: null, party: null },
  sections: [
    section(
      'Công ty TNHH Khách Mẫu A',
      '1250000000.00',
      '625000000.00',
      '625000000.00',
      1
    ),
    section(
      'Công ty Cổ phần Khách Mẫu B',
      '3480500000.00',
      '3480500000.00',
      '0.00',
      2
    ),
  ],
  totals: { debit: '4730500000.00', credit: '4105500000.00' },
  checks: [
    {
      id: 'sections-equal-trial-balance',
      label: L(
        'Số dư và số phát sinh = Bảng cân đối tài khoản',
        "Each section's balances and movements = the trial balance's"
      ),
      ties: true,
      differences: [],
    },
  ],
};

/** The same book where one party's credits don't tie to the trial balance. */
export const S12_DIFFERS: AccountingBook = {
  ...S12_TIES,
  checks: [
    {
      ...S12_TIES.checks[0],
      ties: false,
      differences: [
        'Tài khoản: 131; Đối tượng: Công ty TNHH Khách Mẫu A: book 0.00 | 1250000000.00 | 625000000.00 | 625000000.00, trial balance 0.00 | 1250000000.00 | 600000000.00 | 650000000.00',
      ],
    },
  ],
};

/** A party with a long, unbroken name and a large amount (they wrap). */
export function s12Long(longWord: string): AccountingBook {
  return {
    ...S12_TIES,
    sections: [
      section(
        longWord,
        '987654321000.00',
        '123456789000.00',
        '864197532000.00',
        3
      ),
    ],
  };
}
