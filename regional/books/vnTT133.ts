/**
 * Pacioli (#108 part 3, lead core2-task r122): Vietnam's accounting books
 * under Circular 133 (TT133, Phụ lục 4), for the Nhật ký chung form of
 * bookkeeping: the general journal S03a-DNN and the general ledger S03b-DNN;
 * the cash books S04a-DNN (the cashier's) and S04b-DNN (the accountant's);
 * the bank book S05-DNN; the fixed asset register S09-DNN; and the
 * receivables and payables by party S12-DNN.
 *
 * Source: the layouts, the fixed rows and the column letters are as in
 * Phụ lục 4 of a consolidated copy of the circular with its appendices on
 * VCCI's legal database (vanban.vcci.com.vn, the .docx). It is a copy, not
 * the Official Gazette's scan, so every book says "secondary"; the signed
 * text's body (Điều 88.2, read on caselaw.vn) names Phụ lục 4 for the
 * books. TT133 numbers these books S04a/S04b/S05/S09/S12; S07, S08 and S21
 * are other books there (TT200's numbering differs).
 */
import type { Label } from '../forms/types';
import type { AccountingBookDefinition, BookColumnSpec } from './types';

const L = (local: string, en: string): Label => ({ local, en });

const BASIS = 'Thông tư 133/2016/TT-BTC, Phụ lục 4';
const SOURCE: AccountingBookDefinition['source'] = {
  text: 'Phụ lục 4 of a consolidated copy of Thông tư 133/2016/TT-BTC with its appendices (VCCI legal database)',
  url: 'https://vanban.vcci.com.vn/hm_content/uploads/van-ban/133.2016.TT-BTC.docx',
  kind: 'secondary',
};
/** r131: exported so Circular 99's books (vnTT99.ts) can drop it. */
export const SECONDARY =
  'Layout read from a consolidated copy of TT133 Phụ lục 4 (VCCI legal database), not from the Official Gazette: secondary.';
/**
 * A Vietnamese chart with 911 and 4212, but not a type that keeps it
 * hidden underneath (task 112b, the lead's decisions of 2026-12-09:
 * hiddenChart, a household business on Circular 152, a micro-enterprise
 * on Circular 58): it keeps its own circular's books instead.
 */
const APPLIES: AccountingBookDefinition['appliesTo'] = {
  country: 'Vietnam',
  accountCodes: ['911', '4212'],
  // r131 (#110): a company on Circular 99 keeps its own books (vnTT99.ts),
  // as TT133's forms leave it out.
  exceptOrganizationTypes: ['tt99'],
  exceptHiddenChart: true,
};

const col = (
  key: BookColumnSpec['key'],
  code: string,
  local: string,
  en: string,
  group?: Label
): BookColumnSpec => ({
  key,
  code,
  label: L(local, en),
  ...(group ? { group } : {}),
});

const VOUCHER = L('Chứng từ', 'Voucher');
const AMOUNT = L('Số tiền', 'Amount');
const MOVEMENT = L('Số phát sinh', 'Movements');
const BALANCE = L('Số dư', 'Balance');

const postingDate = col(
  'postingDate',
  'A',
  'Ngày, tháng ghi sổ',
  'Posting date'
);
const voucherNo = (code = 'B') =>
  col('voucherNo', code, 'Số hiệu', 'Number', VOUCHER);
const voucherDate = (code = 'C') =>
  col('voucherDate', code, 'Ngày, tháng', 'Date', VOUCHER);
const description = (code = 'D') =>
  col('description', code, 'Diễn giải', 'Description');

const TOTAL_PERIOD = L('- Cộng số phát sinh trong kỳ', "- The period's total");
const OPENING_PERIOD = L('- Số dư đầu kỳ', '- Opening balance');
const CLOSING_PERIOD = L('- Số dư cuối kỳ', '- Closing balance');
const MOVEMENTS_PERIOD = L('- Số phát sinh trong kỳ', "- The period's entries");

/** S03a-DNN, Sổ Nhật ký chung. */
export const VN_S03A_DNN: AccountingBookDefinition = {
  id: 'VN-S03a-DNN',
  country: 'Vietnam',
  name: L('Sổ Nhật ký chung', 'General journal'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} Every live ledger row of the period, entry by entry, debit rows first, one row per account (column H holds the row's own account, as the method says). Pacioli keeps no special journals (S03a1–S03a4), so every entry is here. "Cộng" stands for the form's "Cộng chuyển sang trang sau": Pacioli has no pages.`,
  reads: { kind: 'journal' },
  columns: [
    postingDate,
    voucherNo(),
    voucherDate(),
    description(),
    col('postedToLedger', 'E', 'Đã ghi Sổ Cái', 'Posted to the ledger'),
    col('journalLine', 'G', 'STT dòng', 'Line'),
    col('account', 'H', 'Số hiệu TK đối ứng', 'Account'),
    col('debit', '1', 'Nợ', 'Debit', MOVEMENT),
    col('credit', '2', 'Có', 'Credit', MOVEMENT),
  ],
  rows: { total: L('Cộng', 'Total') },
  headings: {},
  appliesTo: APPLIES,
};

/** S03b-DNN, Sổ Cái (dùng cho hình thức Nhật ký chung). */
export const VN_S03B_DNN: AccountingBookDefinition = {
  id: 'VN-S03b-DNN',
  country: 'Vietnam',
  name: L('Sổ Cái (dùng cho hình thức Nhật ký chung)', 'General ledger'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} One section per level-1 account (TK cấp 1) with an opening balance or a movement, its sub-accounts' rows in it. The opening and closing balances go in Nợ or Có by their side, as the method says. Column E (the journal's page) is blank, Pacioli has no pages; G is the row's line in S03a-DNN for the same period. A row that is its entry's only one on its side is split by contra account (H), each line with the contra row's amount; otherwise H lists the contra accounts. Months follow the form: each month's total, closing balance and the total from the start of the quarter (quarters from the fiscal year's start). A year never closed through 911 keeps its income and expense balances, so the next year's "Số dư đầu năm" shows them as the ledger holds them; closing the year (911, then 4212) clears them.`,
  reads: { kind: 'accounts', accounts: [], sectionBy: 'level1' },
  columns: [
    postingDate,
    voucherNo(),
    voucherDate(),
    description(),
    col(
      'journalPage',
      'E',
      'Trang sổ',
      'Page',
      L('Nhật ký chung', 'General journal')
    ),
    col(
      'journalLine',
      'G',
      'STT dòng',
      'Line',
      L('Nhật ký chung', 'General journal')
    ),
    col('contraAccount', 'H', 'Số hiệu TK đối ứng', 'Contra account'),
    col('debit', '1', 'Nợ', 'Debit', AMOUNT),
    col('credit', '2', 'Có', 'Credit', AMOUNT),
  ],
  rows: {
    opening: OPENING_PERIOD,
    openingOfYear: L('- Số dư đầu năm', '- Opening balance of the year'),
    movements: L('- Số phát sinh trong tháng', "- The month's entries"),
    total: L('- Cộng số phát sinh trong kỳ', "- The period's total"),
    closing: CLOSING_PERIOD,
  },
  monthly: {
    total: L('- Cộng số phát sinh tháng', "- The month's total"),
    closing: L('- Số dư cuối tháng', "- The month's closing balance"),
    quarterToDate: L(
      '- Cộng lũy kế từ đầu quý',
      '- Total from the start of the quarter'
    ),
  },
  headings: { account: L('Tài khoản', 'Account') },
  appliesTo: APPLIES,
};

const cashColumns = (withContra: boolean): BookColumnSpec[] => [
  postingDate,
  col('voucherDate', 'B', 'Ngày, tháng chứng từ', 'Voucher date'),
  col(
    'receiptNo',
    'C',
    'Thu',
    'Receipt',
    L('Số hiệu chứng từ', 'Voucher number')
  ),
  col(
    'paymentNo',
    'D',
    'Chi',
    'Payment',
    L('Số hiệu chứng từ', 'Voucher number')
  ),
  description('E'),
  ...(withContra
    ? [
        col('contraAccount', 'F', 'TK đối ứng', 'Contra account'),
        col('inflow', '1', 'Nợ', 'Debit', MOVEMENT),
        col('outflow', '2', 'Có', 'Credit', MOVEMENT),
        col('balance', '3', 'Số tồn', 'Balance'),
      ]
    : [
        col('inflow', '1', 'Thu', 'In', AMOUNT),
        col('outflow', '2', 'Chi', 'Out', AMOUNT),
        col('balance', '3', 'Tồn', 'Balance', AMOUNT),
      ]),
  col('note', 'G', 'Ghi chú', 'Note'),
];

/** S04a-DNN, Sổ quỹ tiền mặt (the cashier's). */
export const VN_S04A_DNN: AccountingBookDefinition = {
  id: 'VN-S04a-DNN',
  country: 'Vietnam',
  name: L('Sổ quỹ tiền mặt', 'Cash book'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} Cash (1111 in đồng, 1112 in foreign currency), one section per cash fund (each account under them). Column 3 is the cash at each day's end, on the day's last row, as the method says ("Số dư tồn quỹ cuối ngày"). The form prints no fixed rows; the opening and the period's total are S04b-DNN's words. A fund or account in foreign currency is in its đồng value, and column G says the foreign amount of each row and of the opening and closing balances. Monetary gold (1113) is not in this book.`,
  reads: {
    kind: 'accounts',
    accounts: ['1111', '1112'],
    sectionBy: 'account',
  },
  foreignNote: true,
  columns: cashColumns(false),
  rows: {
    opening: L('- Số tồn đầu kỳ', '- Opening balance'),
    total: TOTAL_PERIOD,
    closing: L('- Số tồn cuối kỳ', '- Closing balance'),
  },
  balanceEach: 'day',
  headings: { account: L('Loại quỹ', 'Cash fund') },
  appliesTo: APPLIES,
};

/** S04b-DNN, Sổ kế toán chi tiết quỹ tiền mặt (the accountant's). */
export const VN_S04B_DNN: AccountingBookDefinition = {
  id: 'VN-S04b-DNN',
  country: 'Vietnam',
  name: L('Sổ kế toán chi tiết quỹ tiền mặt', 'Cash book (accounting detail)'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} S04a-DNN with the contra account (F), for the accountant: cash (1111 in đồng, 1112 in foreign currency), one section per cash fund; the balance (3) after each row. A row that is its entry's only one on its side is split by contra account. A fund or account in foreign currency is in its đồng value, and column G says the foreign amount of each row and of the opening and closing balances. Monetary gold (1113) is not in this book.`,
  reads: {
    kind: 'accounts',
    accounts: ['1111', '1112'],
    sectionBy: 'account',
  },
  foreignNote: true,
  columns: cashColumns(true),
  rows: {
    opening: L('- Số tồn đầu kỳ', '- Opening balance'),
    movements: MOVEMENTS_PERIOD,
    total: TOTAL_PERIOD,
    closing: L('- Số tồn cuối kỳ', '- Closing balance'),
  },
  headings: { account: L('Tài khoản', 'Account') },
  appliesTo: APPLIES,
};

/** S05-DNN, Sổ tiền gửi ngân hàng. */
export const VN_S05_DNN: AccountingBookDefinition = {
  id: 'VN-S05-DNN',
  country: 'Vietnam',
  name: L('Sổ tiền gửi ngân hàng', 'Bank book'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} Deposits (1121 in đồng, 1122 in foreign currency), one section per bank account (each account under them; the heading is the account's name, which should name the bank and the account number). Column 3 is what is left at the bank after each row. A fund or account in foreign currency is in its đồng value, and column F says the foreign amount of each row and of the opening and closing balances. Monetary gold (1123) is not in this book.`,
  reads: {
    kind: 'accounts',
    accounts: ['1121', '1122'],
    sectionBy: 'account',
  },
  foreignNote: true,
  columns: [
    postingDate,
    voucherNo(),
    voucherDate(),
    description(),
    col('contraAccount', 'E', 'Tài khoản đối ứng', 'Contra account'),
    col('inflow', '1', 'Thu (gửi vào)', 'In (deposited)', AMOUNT),
    col('outflow', '2', 'Chi (rút ra)', 'Out (withdrawn)', AMOUNT),
    col('balance', '3', 'Còn lại', 'Balance', AMOUNT),
    col('note', 'F', 'Ghi chú', 'Note'),
  ],
  rows: {
    opening: OPENING_PERIOD,
    movements: MOVEMENTS_PERIOD,
    total: TOTAL_PERIOD,
    closing: CLOSING_PERIOD,
  },
  headings: { account: L('Nơi mở tài khoản giao dịch', 'Bank account') },
  appliesTo: APPLIES,
};

/** S09-DNN, Sổ tài sản cố định. */
export const VN_S09_DNN: AccountingBookDefinition = {
  id: 'VN-S09-DNN',
  country: 'Vietnam',
  name: L('Sổ tài sản cố định', 'Fixed asset register'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} From the fixed asset register (create_fixed_asset), one section per asset account (Loại tài sản): the assets in use at some time in the period (brought in or put in use by its end, not disposed of before its start). Columns B and C are the first posted entry whose line names the asset and debits its account; else the latest live entry debiting its account with exactly its cost on or before it was put in use, each entry taken once (blank for an asset brought in with an opening, or when none matches); E (country of manufacture) is blank, Pacioli does not keep it; 2 and 3 are the straight-line rate and charge a year ((cost − residual value) ÷ life); 4 is the depreciation written off with the disposal; I, K and L are the disposal's entry, date and remark.`,
  reads: { kind: 'fixedAssets' },
  columns: [
    col('seq', 'A', 'Số TT', 'No.'),
    col(
      'voucherNo',
      'B',
      'Số hiệu',
      'Number',
      L('Ghi tăng TSCĐ: Chứng từ', 'Increase: voucher')
    ),
    col(
      'voucherDate',
      'C',
      'Ngày, tháng',
      'Date',
      L('Ghi tăng TSCĐ: Chứng từ', 'Increase: voucher')
    ),
    col('assetName', 'D', 'Tên, đặc điểm, ký hiệu TSCĐ', 'Asset'),
    col('madeIn', 'E', 'Nước sản xuất', 'Country of manufacture'),
    col('inServiceMonth', 'G', 'Tháng, năm đưa vào sử dụng', 'In use from'),
    col('assetCode', 'H', 'Số hiệu TSCĐ', 'Asset code'),
    col('cost', '1', 'Nguyên giá TSCĐ', 'Cost'),
    col(
      'depreciationRate',
      '2',
      'Tỷ lệ (%) khấu hao',
      'Rate (%)',
      L('Khấu hao', 'Depreciation')
    ),
    col(
      'annualDepreciation',
      '3',
      'Mức khấu hao',
      'A year',
      L('Khấu hao', 'Depreciation')
    ),
    col(
      'depreciationToDecrease',
      '4',
      'Khấu hao đã tính đến khi ghi giảm TSCĐ',
      'Depreciation to the decrease'
    ),
    col(
      'decreaseVoucherNo',
      'I',
      'Số hiệu',
      'Number',
      L('Ghi giảm TSCĐ: Chứng từ', 'Decrease: voucher')
    ),
    col(
      'decreaseVoucherDate',
      'K',
      'Ngày, tháng, năm',
      'Date',
      L('Ghi giảm TSCĐ: Chứng từ', 'Decrease: voucher')
    ),
    col('decreaseReason', 'L', 'Lý do giảm TSCĐ', 'Reason'),
  ],
  rows: { total: L('Cộng', 'Total') },
  headings: { account: L('Loại tài sản', 'Kind of asset') },
  appliesTo: APPLIES,
};

/** S12-DNN, Sổ chi tiết thanh toán với người mua (người bán). */
export const VN_S12_DNN: AccountingBookDefinition = {
  id: 'VN-S12-DNN',
  country: 'Vietnam',
  name: L(
    'Sổ chi tiết thanh toán với người mua (người bán)',
    'Receivables and payables by party'
  ),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For 131 and 331: one section per account and party ("Đối tượng"; rows without a party in a section of their own), each with its opening balance, the rows split by contra account (E), and the balance after each row on its side (4 Nợ, 5 Có). Column 1 (the early-payment discount term) is blank: Pacioli keeps none. In đồng; the debts in a foreign currency are in S13-DNN.`,
  reads: { kind: 'accounts', accounts: ['131', '331'], sectionBy: 'party' },
  columns: [
    postingDate,
    voucherNo(),
    voucherDate(),
    description(),
    col('contraAccount', 'E', 'TK đối ứng', 'Contra account'),
    col('discountTerm', '1', 'Thời hạn được chiết khấu', 'Discount term'),
    col('debit', '2', 'Nợ', 'Debit', MOVEMENT),
    col('credit', '3', 'Có', 'Credit', MOVEMENT),
    col('balanceDebit', '4', 'Nợ', 'Debit', BALANCE),
    col('balanceCredit', '5', 'Có', 'Credit', BALANCE),
  ],
  rows: {
    opening: OPENING_PERIOD,
    movements: MOVEMENTS_PERIOD,
    total: L('- Cộng số phát sinh', "- The period's total"),
    closing: CLOSING_PERIOD,
  },
  headings: {
    account: L('Tài khoản', 'Account'),
    party: L('Đối tượng', 'Party'),
  },
  appliesTo: APPLIES,
};

/**
 * Issue 204: the books of debts in a foreign currency. The rate is the one
 * each row was posted at (the form: đồng = rate × foreign amount); the
 * bank's rate on the day may differ (Q-204-1 for the accountant).
 */
const FOREIGN_NOTE =
  "One section per account, party and currency (\"Loại ngoại tệ\"). Column 1 is the rate each row was posted at (đồng = rate × foreign amount): for a payment, the debt's book rate, which may differ from the bank's rate that day (a question for the accountant, Q-204-1). Where a row's foreign amount comes from: the ledger row's own; an invoice or credit note in the currency (its total, at its rate); for an entry that names no invoice, such as an advance, the voucher's one cash or bank line in that currency, when it carries the same đồng or differs from it only by the exchange difference Pacioli worked out (the row says so); for a set-off of an advance against invoices in the currency, those invoice lines' foreign amounts (the row says so). A year-end revaluation is in đồng only. Any other row has no foreign amount: it says \"không ghi nhận nguyên tệ\" and the check names it; never a share worked out. An account kept in the currency (a USD sub-account set up before its first entry) keeps the foreign amount on the ledger itself. The early-payment discount term is blank: Pacioli keeps none.";

/**
 * The columns of S13-DNN (with the discount term, column 2) and S14-DNN
 * (without): the rate, then each movement and balance in the currency
 * ("Ngoại tệ") and in đồng ("Quy ra VNĐ"), numbered in the form's order.
 */
const foreignColumns = (withTerm: boolean): BookColumnSpec[] => {
  let n = 0;
  const next = () => String(++n);
  const FOREIGN = 'Ngoại tệ';
  const DONG = 'Quy ra VNĐ';
  const side = (local: string, en: string, group: Label) => ({
    group: L(`${group.local} ${local}`, `${group.en}, ${en}`),
  });
  const pair = (
    foreignKey: BookColumnSpec['key'],
    dongKey: BookColumnSpec['key'],
    local: string,
    en: string,
    group: Label
  ): BookColumnSpec[] => [
    col(
      foreignKey,
      next(),
      FOREIGN,
      'Foreign currency',
      side(local, en, group).group
    ),
    col(dongKey, next(), DONG, 'In đồng', side(local, en, group).group),
  ];
  return [
    postingDate,
    voucherNo(),
    voucherDate(),
    description(),
    col('contraAccount', 'E', 'TK đối ứng', 'Contra account'),
    col('exchangeRate', next(), 'Tỷ giá hối đoái', 'Exchange rate'),
    ...(withTerm
      ? [
          col(
            'discountTerm',
            next(),
            'Thời hạn được chiết khấu',
            'Discount term'
          ),
        ]
      : []),
    ...pair('foreignDebit', 'debit', 'Nợ', 'debit', MOVEMENT),
    ...pair('foreignCredit', 'credit', 'Có', 'credit', MOVEMENT),
    ...pair('foreignBalanceDebit', 'balanceDebit', 'Nợ', 'debit', BALANCE),
    ...pair('foreignBalanceCredit', 'balanceCredit', 'Có', 'credit', BALANCE),
  ];
};

const FOREIGN_ROWS: AccountingBookDefinition['rows'] = {
  opening: L('- Số dư đầu kỳ', '- Opening balance'),
  movements: L('- Số phát sinh', "- The period's entries"),
  total: L('- Cộng số phát sinh', "- The period's total"),
  closing: L('- Số dư cuối kỳ', '- Closing balance'),
};
const FOREIGN_HEADINGS: AccountingBookDefinition['headings'] = {
  account: L('Tài khoản', 'Account'),
  party: L('Đối tượng', 'Party'),
  currency: L('Loại ngoại tệ', 'Currency'),
};

/** S13-DNN, Sổ chi tiết thanh toán với người mua (người bán) bằng ngoại tệ. */
export const VN_S13_DNN: AccountingBookDefinition = {
  id: 'VN-S13-DNN',
  country: 'Vietnam',
  name: L(
    'Sổ chi tiết thanh toán với người mua (người bán) bằng ngoại tệ',
    'Receivables and payables by party, in a foreign currency'
  ),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For 131 and 331. ${FOREIGN_NOTE}`,
  reads: { kind: 'foreignDebts', accounts: ['131', '331'] },
  columns: foreignColumns(true),
  rows: FOREIGN_ROWS,
  headings: FOREIGN_HEADINGS,
  appliesTo: APPLIES,
};

/** S14-DNN, Sổ theo dõi thanh toán bằng ngoại tệ. */
export const VN_S14_DNN: AccountingBookDefinition = {
  id: 'VN-S14-DNN',
  country: 'Vietnam',
  name: L(
    'Sổ theo dõi thanh toán bằng ngoại tệ',
    'Other debts in a foreign currency'
  ),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For 136, 138, 141, 334, 336 and 338 (not 131 and 331: S13-DNN). ${FOREIGN_NOTE}`,
  reads: {
    kind: 'foreignDebts',
    accounts: ['136', '138', '141', '334', '336', '338'],
  },
  columns: foreignColumns(false),
  rows: FOREIGN_ROWS,
  headings: FOREIGN_HEADINGS,
  appliesTo: APPLIES,
};
