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

/**
 * ui r149 (issue 116, 116-6): a micro-enterprise’s S2b-DNSN (costs by kind,
 * Circular 58/2026) for 2027, group 4, as the server answered a synthetic
 * company (agent-tools/tests/testMicroStatements116.spec.ts’s company S,
 * read through the accounting-book view).
 */
export const S2B_DNSN: AccountingBook = {
  book: {
    id: 'VN-S2b-DNSN',
    country: 'Vietnam',
    name: {
      local: 'Sổ chi tiết doanh thu, chi phí',
      en: 'Revenue and costs book',
    },
    basis: 'Thông tư 58/2026/TT-BTC, Điều 6 khoản 2 điểm b (Mẫu số S2b-DNSN)',
    source: {
      text: 'Thông tư 58/2026/TT-BTC (25/5/2026), the forms in the body of Art. 6 and 7, as reproduced on a secondary site',
      url: 'https://github.com/therealtimex/pacioli/blob/master/docs/statutory-forms.md',
      kind: 'secondary',
    },
    status: 'preview',
    statusNote:
      "Layout read from a reproduction of TT58 (a secondary site), not from the Official Gazette: secondary. For groups 2 and 4 (CIT on taxable income). \"1. Doanh thu và thu nhập\" is the revenue and income accounts' credits − debits (511, 515, 711), a line per document. \"2. Chi phí\" is the cost accounts' debits − credits (632, 635, 642, 811), a line per document in the form's six kinds a–đ, e. TT133 posts costs by function and the form asks for them by nature, so each posting's kind is read from its other side: the account credited for a cost (334 and the insurances: b; 214: c; 152–156: a; a supplier, money or prepaid: d), 635 is đ and 811 e, anything else e; a voucher crediting several accounts is shared by their amounts (Pacioli's own map, a preview until an accountant answers Q-116-6). Cost of sales (a) is the ledger's (Pacioli's FIFO or moving average); S2c-DNSN prices what goes out at the period's weighted average and shows the difference on a row of its own. Closing entries, and an opening entry that starts the books on the period's first day, are not revenue or costs. The CIT rows are the ledger's 3334, as in S3a-DNSN: the balance before the period (1); in the period, a debit up to its entry's money credits is paid (3), the rest is payable (2); (4) = (1) + (2) − (3). CIT expense (821) is in neither part.",
  },
  fromDate: '2027-01-01',
  toDate: '2027-12-31',
  currency: 'VND',
  columns: [
    {
      key: 'voucherNo',
      code: 'A',
      label: {
        local: 'Số hiệu',
        en: 'Number',
      },
      group: {
        local: 'Hóa đơn, Chứng từ',
        en: 'Invoice or voucher',
      },
      amount: false,
    },
    {
      key: 'voucherDate',
      code: 'B',
      label: {
        local: 'Ngày, tháng',
        en: 'Date',
      },
      group: {
        local: 'Hóa đơn, Chứng từ',
        en: 'Invoice or voucher',
      },
      amount: false,
    },
    {
      key: 'description',
      code: 'C',
      label: {
        local: 'Diễn giải',
        en: 'Description',
      },
      group: null,
      amount: false,
    },
    {
      key: 'amount',
      code: '1',
      label: {
        local: 'Số tiền',
        en: 'Amount',
      },
      group: null,
      amount: true,
    },
  ],
  filters: {
    account: null,
    party: null,
  },
  sections: [
    {
      key: 'taxOpening',
      account: null,
      party: null,
      heading: '',
      rows: [
        {
          kind: 'openingPayable',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Số thuế TNDN còn phải nộp đầu kỳ (1)',
            amount: '0.00',
          },
        },
        {
          kind: 'movements',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Số phát sinh trong kỳ',
            amount: '',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'revenue',
      account: null,
      party: null,
      heading: '1. Doanh thu và thu nhập',
      rows: [
        {
          kind: 'entry',
          cells: {
            voucherNo: 'JV-1006',
            voucherDate: '2027-02-10',
            description: 'Bán hàng',
            amount: '100000.00',
          },
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1006',
          },
        },
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '100000.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'costs',
      account: null,
      party: null,
      heading: '2. Chi phí',
      rows: [
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng (a + b + c + d + đ + e)',
            amount: '94419.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|a',
      account: null,
      party: null,
      heading:
        'a) Chi phí nguyên liệu, vật liệu, nhiên liệu, năng lượng, hàng hóa sử dụng vào sản xuất, kinh doanh',
      rows: [
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '0.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|b',
      account: null,
      party: null,
      heading:
        'b) Chi phí tiền lương, tiền công, các khoản phụ cấp, bảo hiểm bắt buộc và các khoản chi trả cho người lao động',
      rows: [
        {
          kind: 'entry',
          cells: {
            voucherNo: 'JV-1013',
            voucherDate: '2027-04-30',
            description: 'Lương',
            amount: '20000.00',
          },
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1013',
          },
        },
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '20000.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|c',
      account: null,
      party: null,
      heading:
        'c) Chi phí khấu hao tài sản cố định phục vụ cho hoạt động sản xuất, kinh doanh',
      rows: [
        {
          kind: 'entry',
          cells: {
            voucherNo: 'JV-1015',
            voucherDate: '2027-06-30',
            description: 'Depreciation for 2027-06 (1 asset)',
            amount: '11419.00',
          },
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1015',
          },
        },
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '11419.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|d',
      account: null,
      party: null,
      heading:
        'd) Chi phí dịch vụ mua ngoài như điện, nước, điện thoại, internet, vận chuyển, thuê tài sản, sửa chữa, …',
      rows: [
        {
          kind: 'entry',
          cells: {
            voucherNo: 'JV-1007',
            voucherDate: '2027-02-20',
            description: 'Mua dịch vụ',
            amount: '60000.00',
          },
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1007',
          },
        },
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '60000.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|đ',
      account: null,
      party: null,
      heading: 'đ) Chi phí trả lãi tiền vay vốn sản xuất, kinh doanh',
      rows: [
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '0.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'cost|e',
      account: null,
      party: null,
      heading:
        'e) Các khoản chi khác phục vụ trực tiếp hoạt động sản xuất, kinh doanh',
      rows: [
        {
          kind: 'entry',
          cells: {
            voucherNo: 'JV-1011',
            voucherDate: '2027-03-31',
            description: 'Lệ phí môn bài',
            amount: '3000.00',
          },
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1011',
          },
        },
        {
          kind: 'groupTotal',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Cộng',
            amount: '3000.00',
          },
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
    {
      key: 'taxDue',
      account: null,
      party: null,
      heading: '',
      rows: [
        {
          kind: 'payable',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Tổng số thuế TNDN phải nộp trong kỳ (2)',
            amount: '4000.00',
          },
        },
        {
          kind: 'paid',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description: 'Số thuế TNDN đã nộp trong kỳ (3)',
            amount: '0.00',
          },
        },
        {
          kind: 'closingPayable',
          cells: {
            voucherNo: '',
            voucherDate: '',
            description:
              'Số thuế TNDN còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
            amount: '4000.00',
          },
        },
      ],
      alsoReads: [
        {
          referenceType: 'JournalEntry',
          referenceName: 'JV-1016',
        },
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '0.00',
      closing: '0.00',
    },
  ],
  totals: {
    debit: '94419.00',
    credit: '100000.00',
  },
  checks: [
    {
      id: 'revenue-equals-ledger',
      label: {
        local:
          'Doanh thu và thu nhập = số phát sinh các tài khoản doanh thu, thu nhập (Bảng cân đối tài khoản)',
        en: "The book's revenue and income = those accounts' movements (trial balance)",
      },
      ties: true,
      differences: [],
    },
    {
      id: 'costs-equal-ledger',
      label: {
        local:
          'Chi phí = số phát sinh các tài khoản chi phí (Bảng cân đối tài khoản)',
        en: "The book's costs = the cost accounts' movements (trial balance)",
      },
      ties: true,
      differences: [],
    },
    {
      id: 'tax-due-equals-trial-balance',
      label: {
        local:
          'Số thuế còn phải nộp đầu kỳ và cuối kỳ = Bảng cân đối tài khoản',
        en: "The tax due at the start and at the end = the trial balance's",
      },
      ties: true,
      differences: [],
    },
  ],
  micro: {
    spans: [
      {
        fromDate: '2027-01-01',
        toDate: '2027-12-31',
        groups: [4],
        regime: 'TT58',
        regimeNote: null,
      },
    ],
    note: null,
  },
};

/**
 * ui r149: the same book over a fiscal year still on Circular 132 (one
 * that began before 1 July 2026): the figures, with the server's TT132
 * note (regional/vnMicro.ts MICRO_REGIMES, Q-116-2).
 */
export const S2B_DNSN_TT132: AccountingBook = {
  ...S2B_DNSN,
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  micro: {
    spans: [
      {
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
        groups: [4],
        regime: 'TT132',
        regimeNote: {
          en: 'This fiscal year started before 1 July 2026, so it is on Circular 132/2018, not Circular 58/2026 (Art. 12). Circular 58 has no transitional clause for a year already running on 1 July 2026, and Pacioli has no Circular 132 books: the figures are shown, but no Circular 58 form is printed for this year. Open question Q-116-2, for an accountant.',
          vi: 'Năm tài chính này bắt đầu trước ngày 01/7/2026 nên áp dụng Thông tư 132/2018, không phải Thông tư 58/2026 (Điều 12). Thông tư 58 không có điều khoản chuyển tiếp cho năm tài chính đang thực hiện tại ngày 01/7/2026, và Pacioli không có sổ theo Thông tư 132: số liệu vẫn hiển thị nhưng không in biểu mẫu Thông tư 58 cho năm này. Câu hỏi mở Q-116-2, cần kế toán trả lời.',
          pl: 'Ten rok obrotowy zaczął się przed 1 lipca 2026, więc obowiązuje okólnik 132/2018, nie 58/2026 (art. 12). Okólnik 58 nie ma przepisu przejściowego dla roku trwającego 1 lipca 2026, a Pacioli nie ma ksiąg według okólnika 132: liczby są pokazane, ale żaden formularz okólnika 58 nie jest drukowany za ten rok. Otwarte pytanie Q-116-2 dla księgowego.',
        },
      },
    ],
    note: null,
  },
};

/* Issue 204: S13-DNN, debts in a foreign currency. */
const S13_COLUMNS: (BookColumn & { amount: boolean; foreign: boolean })[] = [
  ['postingDate', 'A', 'Ngày, tháng ghi sổ', 'Posting date', null],
  ['voucherNo', 'B', 'Số hiệu', 'Number', VOUCHER],
  ['voucherDate', 'C', 'Ngày, tháng', 'Date', VOUCHER],
  ['description', 'D', 'Diễn giải', 'Description', null],
  ['contraAccount', 'E', 'TK đối ứng', 'Contra account', null],
  ['exchangeRate', '1', 'Tỷ giá hối đoái', 'Exchange rate', null],
  ['discountTerm', '2', 'Thời hạn được chiết khấu', 'Discount term', null],
  [
    'foreignDebit',
    '3',
    'Ngoại tệ',
    'Foreign currency',
    L('Số phát sinh Nợ', 'Movements, debit'),
  ],
  [
    'debit',
    '4',
    'Quy ra VNĐ',
    'In đồng',
    L('Số phát sinh Nợ', 'Movements, debit'),
  ],
  [
    'foreignCredit',
    '5',
    'Ngoại tệ',
    'Foreign currency',
    L('Số phát sinh Có', 'Movements, credit'),
  ],
  [
    'credit',
    '6',
    'Quy ra VNĐ',
    'In đồng',
    L('Số phát sinh Có', 'Movements, credit'),
  ],
  [
    'foreignBalanceDebit',
    '7',
    'Ngoại tệ',
    'Foreign currency',
    L('Số dư Nợ', 'Balance, debit'),
  ],
  [
    'balanceDebit',
    '8',
    'Quy ra VNĐ',
    'In đồng',
    L('Số dư Nợ', 'Balance, debit'),
  ],
  [
    'foreignBalanceCredit',
    '9',
    'Ngoại tệ',
    'Foreign currency',
    L('Số dư Có', 'Balance, credit'),
  ],
  [
    'balanceCredit',
    '10',
    'Quy ra VNĐ',
    'In đồng',
    L('Số dư Có', 'Balance, credit'),
  ],
].map(([key, code, local, en, group]) => ({
  key: key as string,
  code: code as string,
  label: L(local as string, en as string),
  group: group as BookLabel | null,
  amount:
    /^(foreign)?(debit|credit|balanceDebit|balanceCredit|Debit|Credit|BalanceDebit|BalanceCredit)$/.test(
      key as string
    ),
  foreign: (key as string).startsWith('foreign'),
}));
const row13 = (
  kind: BookRow['kind'],
  cells: Record<string, string>,
  extra: Partial<BookRow> = {}
): BookRow => ({
  kind,
  cells: Object.fromEntries(
    S13_COLUMNS.map((c) => [c.key, cells[c.key] ?? ''])
  ),
  ...extra,
});
const ref = (referenceType: string, referenceName: string) => ({
  reference: { referenceType, referenceName },
});

/** S13-DNN for 2026: a USD customer, and one whose rows keep no USD. */
export const S13_FOREIGN: AccountingBook = {
  book: {
    id: 'VN-S13-DNN',
    country: 'Vietnam',
    name: L(
      'Sổ chi tiết thanh toán với người mua (người bán) bằng ngoại tệ',
      'Receivables and payables by party, in a foreign currency'
    ),
    basis: BASIS,
    source: SOURCE,
    status: 'preview',
    statusNote: NOTE,
  },
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  currency: 'VND',
  columns: S13_COLUMNS,
  filters: { account: null, party: null },
  sections: [
    {
      key: '131|Harbor Imports LLC|USD',
      account: { name: 'Phải thu của khách hàng', code: '131' },
      party: 'Harbor Imports LLC',
      currency: 'USD',
      heading:
        'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Harbor Imports LLC; Loại ngoại tệ: USD',
      rows: [
        // Issue 204 follow-up (S3-1 b, c): the row it folds in, named.
        row13(
          'opening',
          {
            description:
              '- Số dư đầu kỳ (gồm JV-1001: không ghi nhận nguyên tệ)',
            balanceDebit: '5000000.00',
          },
          {
            inside: [
              { referenceType: 'JournalEntry', referenceName: 'JV-1001' },
            ],
          }
        ),
        row13('movements', { description: '- Số phát sinh' }),
        row13(
          'entry',
          {
            postingDate: '2026-02-01',
            voucherNo: 'SINV-1001',
            voucherDate: '2026-02-01',
            description: 'Bán dịch vụ cho Harbor Imports LLC',
            contraAccount: '5113',
            exchangeRate: '25000',
            foreignDebit: '1000.00',
            debit: '25000000.00',
            foreignBalanceDebit: '1000.00',
            balanceDebit: '30000000.00',
          },
          { ...ref('SalesInvoice', 'SINV-1001'), foreignFrom: 'invoice' }
        ),
        row13(
          'entry',
          {
            postingDate: '2026-03-01',
            voucherNo: 'JV-1002',
            voucherDate: '2026-03-01',
            description: 'Harbor Imports LLC thanh toán SINV-1001',
            contraAccount: '1121, 515',
            exchangeRate: '25000',
            foreignCredit: '400.00',
            credit: '10000000.00',
            foreignBalanceDebit: '600.00',
            balanceDebit: '20000000.00',
          },
          { ...ref('JournalEntry', 'JV-1002'), foreignFrom: 'row' }
        ),
        row13(
          'entry',
          {
            postingDate: '2026-04-20',
            voucherNo: 'JV-1004',
            voucherDate: '2026-04-20',
            description:
              'Nhận tiền ứng trước (nguyên tệ theo dòng tiền cùng chứng từ)',
            contraAccount: '1122',
            exchangeRate: '25400',
            foreignCredit: '300.00',
            credit: '7620000.00',
            foreignBalanceDebit: '300.00',
            balanceDebit: '12380000.00',
          },
          { ...ref('JournalEntry', 'JV-1004'), foreignFrom: 'moneyLine' }
        ),
        row13(
          'entry',
          {
            postingDate: '2026-12-31',
            voucherNo: 'JV-1014',
            voucherDate: '2026-12-31',
            description:
              'Đánh giá lại số dư ngoại tệ (đánh giá lại, chỉ có số đồng)',
            contraAccount: '4131',
            debit: '150000.00',
            foreignBalanceDebit: '300.00',
            balanceDebit: '12530000.00',
          },
          { ...ref('JournalEntry', 'JV-1014'), foreignFrom: 'revaluation' }
        ),
        row13('total', {
          description: '- Cộng số phát sinh',
          foreignDebit: '1000.00',
          debit: '25150000.00',
          foreignCredit: '700.00',
          credit: '17620000.00',
        }),
        row13('closing', {
          description: '- Số dư cuối kỳ',
          foreignBalanceDebit: '300.00',
          balanceDebit: '12530000.00',
        }),
      ],
      opening: '5000000.00',
      debit: '25150000.00',
      credit: '17620000.00',
      closing: '12530000.00',
    },
    {
      key: '131|Delta Trading LLC|USD',
      account: { name: 'Phải thu của khách hàng', code: '131' },
      party: 'Delta Trading LLC',
      currency: 'USD',
      heading:
        'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Delta Trading LLC; Loại ngoại tệ: USD',
      rows: [
        row13('opening', {
          description: '- Số dư đầu kỳ',
          foreignBalanceDebit: '0.00',
          balanceDebit: '0.00',
        }),
        row13('movements', { description: '- Số phát sinh' }),
        row13(
          'entry',
          {
            postingDate: '2026-05-10',
            voucherNo: 'JV-1007',
            voucherDate: '2026-05-10',
            description:
              'Nhận tiền, trừ phí ngân hàng (không ghi nhận nguyên tệ)',
            contraAccount: '1122, 6422',
            credit: '2560000.00',
            foreignBalanceCredit: '0.00',
            balanceCredit: '2560000.00',
          },
          {
            ...ref('JournalEntry', 'JV-1007'),
            foreignFrom: 'none',
            foreignMissing: 'extraLines',
          }
        ),
        row13('total', {
          description: '- Cộng số phát sinh',
          foreignDebit: '0.00',
          debit: '0.00',
          foreignCredit: '0.00',
          credit: '2560000.00',
        }),
        row13('closing', {
          description: '- Số dư cuối kỳ',
          foreignBalanceCredit: '0.00',
          balanceCredit: '2560000.00',
        }),
      ],
      opening: '0.00',
      debit: '0.00',
      credit: '2560000.00',
      closing: '-2560000.00',
    },
  ],
  totals: { debit: '25150000.00', credit: '20180000.00' },
  checks: [
    {
      id: 'foreign-sections-equal-party-book',
      label: L(
        'Số đồng của mỗi đối tượng (mọi loại ngoại tệ và phần chỉ có đồng) = sổ chi tiết thanh toán / số dư tài khoản',
        'Each party’s đồng, across its currencies and what is in đồng only, = its section of the party book (the trial balance by party)'
      ),
      ties: true,
      differences: [],
    },
    {
      id: 'foreign-amounts-recorded',
      notice: true,
      label: L('Mọi dòng có số nguyên tệ', 'Every row has its foreign amount'),
      ties: false,
      differences: [
        'JV-1001 2026-01-01 (Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Harbor Imports LLC; Loại ngoại tệ: USD): the voucher has another line (a fee, an exchange line made by hand); in the opening balance',
        'JV-1007 2026-05-10 (Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Delta Trading LLC; Loại ngoại tệ: USD): the voucher has another line (a fee, an exchange line made by hand)',
      ],
      items: [
        {
          reason: 'extraLines',
          section: '131|Harbor Imports LLC|USD',
          heading:
            'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Harbor Imports LLC; Loại ngoại tệ: USD',
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1001',
          },
          date: '2026-01-01',
          inOpening: true,
        },
        {
          reason: 'extraLines',
          section: '131|Delta Trading LLC|USD',
          heading:
            'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Delta Trading LLC; Loại ngoại tệ: USD',
          reference: {
            referenceType: 'JournalEntry',
            referenceName: 'JV-1007',
          },
          date: '2026-05-10',
        },
      ],
    },
    {
      id: 'foreign-balance-equals-open-invoices',
      label: L(
        'Số dư nguyên tệ = số hóa đơn còn phải thu, phải trả + các dòng không gắn hóa đơn',
        'The foreign balance = what the open invoices still owe + the rows that name no invoice'
      ),
      ties: true,
      differences: [],
    },
    {
      id: 'foreign-zero-dong-left',
      notice: true,
      label: L(
        'Số nguyên tệ và số đồng cùng về 0',
        'The foreign balance and the đồng reach 0 together'
      ),
      ties: false,
      differences: [
        'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Delta Trading LLC; Loại ngoại tệ: USD: 0 USD, 2560000.00 VND left on the credit side',
      ],
      items: [
        {
          reason: 'zeroForeign',
          section: '131|Delta Trading LLC|USD',
          heading:
            'Tài khoản: 131 – Phải thu của khách hàng; Đối tượng: Delta Trading LLC; Loại ngoại tệ: USD',
          amount: '2560000.00',
          currency: 'VND',
          side: 'credit',
        },
      ],
    },
  ],
};
