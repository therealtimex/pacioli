/**
 * Pacioli (#27): Vietnam's statutory forms for small and medium enterprises
 * under Circular 133/2016/TT-BTC (Phụ lục 1):
 *
 * - B01a-DNN, Báo cáo tình hình tài chính (statement of financial position,
 *   going concern), at a date: Số cuối năm, Số đầu năm;
 * - B02-DNN, Báo cáo kết quả hoạt động kinh doanh (income statement), for a
 *   period: Năm nay, Năm trước.
 *
 * The line codes and labels follow the circular's forms; each line's
 * accounts follow its instructions for that code. Contra lines (*) carry
 * their credit balance as a negative figure, as the form prints them in
 * brackets. Accounts that can sit on either side (131, 331, 333, 334, 338,
 * 1388) are split by sign: per party for 131 and 331 (a customer who paid in
 * advance is a liability, 312, not less receivable), per account for the
 * others. The core takes a party on receivable and payable accounts only, so
 * 1388, 338 and 334 can only be split by account: keep a sub-account per
 * object where the balances fall on both sides.
 *
 * PREVIEW: built from the circular, not yet reviewed by a Vietnamese
 * accountant. The review goes through the Human; until then the forms say
 * so (status "preview").
 *
 * Pacioli posts no closing entries of its own accord: until the year is
 * closed (create_draft_closing_entries), the year's profit is still in the
 * income and expense accounts, so line 417 adds it (with 911) to 421. B02
 * leaves closing entries out of the movements, so a closed year still shows
 * its revenue and costs.
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';

const PREVIEW_NOTE =
  'Bản xem trước, cần kế toán rà soát. Preview, needs local review: the mapping follows Circular 133/2016/TT-BTC and has not yet been reviewed by a Vietnamese accountant.';

const L = (local: string, en: string) => ({ local, en });

/** A balance of these codes, net (debit − credit), with a sign. */
const net = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'balance',
  side: 'net',
  sign,
});
/** Only the debit (or credit) balances, per account or per party. */
const side = (
  prefixes: string[],
  s: 'debit' | 'credit',
  byParty = false
): AccountTerm => ({ prefixes, measure: 'balance', side: s, byParty });

const acc = (
  code: string,
  local: string,
  en: string,
  terms: AccountTerm[],
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  source: { kind: 'accounts', terms },
});
const sum = (
  code: string,
  local: string,
  en: string,
  expression: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(local, en),
  level: 1,
  source: { kind: 'formula', expression },
  ...extra,
});

export const VN_B01A_DNN: FormDefinition = {
  id: 'VN-B01a-DNN',
  country: 'Vietnam',
  name: L(
    'Báo cáo tình hình tài chính (Mẫu số B01a-DNN)',
    'Statement of financial position (form B01a-DNN)'
  ),
  basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 1, Mẫu số B01a-DNN',
  status: 'preview',
  statusNote: PREVIEW_NOTE,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối năm', 'End of year'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: { country: 'Vietnam', accountCodes: ['911', '4212'] },
  lines: [
    acc(
      '110',
      'I. Tiền và các khoản tương đương tiền',
      'I. Cash and cash equivalents',
      [net(['111', '112'])],
      1
    ),
    sum(
      '120',
      'II. Đầu tư tài chính',
      'II. Financial investments',
      '121 + 122 + 123 + 124'
    ),
    acc('121', '1. Chứng khoán kinh doanh', '1. Trading securities', [
      net(['121']),
    ]),
    acc(
      '122',
      '2. Đầu tư nắm giữ đến ngày đáo hạn',
      '2. Held-to-maturity investments',
      [net(['128'])]
    ),
    acc(
      '123',
      '3. Đầu tư góp vốn vào đơn vị khác',
      '3. Investments in other entities',
      [net(['228'])]
    ),
    acc(
      '124',
      '4. Dự phòng tổn thất đầu tư tài chính (*)',
      '4. Provision for investment losses (*)',
      [net(['2291', '2292'])]
    ),
    sum(
      '130',
      'III. Các khoản phải thu',
      'III. Receivables',
      '131 + 132 + 133 + 134 + 135 + 136'
    ),
    acc('131', '1. Phải thu của khách hàng', '1. Receivables from customers', [
      side(['131'], 'debit', true),
    ]),
    acc('132', '2. Trả trước cho người bán', '2. Advances to suppliers', [
      side(['331'], 'debit', true),
    ]),
    acc(
      '133',
      '3. Vốn kinh doanh ở đơn vị trực thuộc',
      '3. Capital in dependent units',
      [net(['1361'])]
    ),
    acc('134', '4. Phải thu khác', '4. Other receivables', [
      net(['1368', '1386', '141']),
      side(['1388'], 'debit'),
      side(['334'], 'debit'),
      side(['338'], 'debit'),
    ]),
    acc(
      '135',
      '5. Tài sản thiếu chờ xử lý',
      '5. Shortages awaiting resolution',
      [net(['1381'])]
    ),
    acc(
      '136',
      '6. Dự phòng phải thu khó đòi (*)',
      '6. Provision for doubtful receivables (*)',
      [net(['2293'])]
    ),
    sum('140', 'IV. Hàng tồn kho', 'IV. Inventories', '141 + 142'),
    acc('141', '1. Hàng tồn kho', '1. Inventories', [
      net(['151', '152', '153', '154', '155', '156', '157']),
    ]),
    acc(
      '142',
      '2. Dự phòng giảm giá hàng tồn kho (*)',
      '2. Provision for inventory write-down (*)',
      [net(['2294'])]
    ),
    sum('150', 'V. Tài sản cố định', 'V. Fixed assets', '151 + 152'),
    acc('151', '- Nguyên giá', '- Cost', [net(['211'])]),
    acc(
      '152',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2141', '2142', '2143'])]
    ),
    sum(
      '160',
      'VI. Bất động sản đầu tư',
      'VI. Investment property',
      '161 + 162'
    ),
    acc('161', '- Nguyên giá', '- Cost', [net(['217'])]),
    acc(
      '162',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2147'])]
    ),
    acc(
      '170',
      'VII. Xây dựng cơ bản dở dang',
      'VII. Construction in progress',
      [net(['241'])],
      1
    ),
    sum('180', 'VIII. Tài sản khác', 'VIII. Other assets', '181 + 182'),
    acc('181', '1. Thuế GTGT được khấu trừ', '1. Deductible VAT', [
      net(['133']),
    ]),
    acc('182', '2. Tài sản khác', '2. Other assets', [
      net(['242']),
      side(['333'], 'debit'),
    ]),
    sum(
      '200',
      'TỔNG CỘNG TÀI SẢN (200 = 110 + 120 + 130 + 140 + 150 + 160 + 170 + 180)',
      'TOTAL ASSETS',
      '110 + 120 + 130 + 140 + 150 + 160 + 170 + 180',
      { level: 0, top: true }
    ),
    sum(
      '300',
      'I. NỢ PHẢI TRẢ (300 = 311 + 312 + ... + 320)',
      'I. LIABILITIES',
      '311 + 312 + 313 + 314 + 315 + 316 + 317 + 318 + 319 + 320',
      { level: 0 }
    ),
    acc('311', '1. Phải trả người bán', '1. Payables to suppliers', [
      side(['331'], 'credit', true),
    ]),
    acc('312', '2. Người mua trả tiền trước', '2. Advances from customers', [
      side(['131'], 'credit', true),
    ]),
    acc(
      '313',
      '3. Thuế và các khoản phải nộp Nhà nước',
      '3. Taxes and amounts payable to the State',
      [side(['333'], 'credit')]
    ),
    acc('314', '4. Phải trả người lao động', '4. Payables to employees', [
      side(['334'], 'credit'),
    ]),
    acc('315', '5. Phải trả khác', '5. Other payables', [
      net(['335', '3368'], -1),
      side(['338'], 'credit'),
      side(['1388'], 'credit'),
    ]),
    acc(
      '316',
      '6. Vay và nợ thuê tài chính',
      '6. Borrowings and finance lease liabilities',
      [net(['341'], -1)]
    ),
    acc(
      '317',
      '7. Phải trả nội bộ về vốn kinh doanh',
      '7. Internal payables for business capital',
      [net(['3361'], -1)]
    ),
    acc('318', '8. Dự phòng phải trả', '8. Provisions', [net(['352'], -1)]),
    acc('319', '9. Quỹ khen thưởng, phúc lợi', '9. Bonus and welfare fund', [
      net(['353'], -1),
    ]),
    acc(
      '320',
      '10. Quỹ phát triển khoa học và công nghệ',
      '10. Science and technology development fund',
      [net(['356'], -1)]
    ),
    sum(
      '400',
      'II. VỐN CHỦ SỞ HỮU (400 = 411 + 412 + ... + 417)',
      "II. OWNERS' EQUITY",
      '411 + 412 + 413 + 414 + 415 + 416 + 417',
      { level: 0 }
    ),
    acc('411', '1. Vốn góp của chủ sở hữu', "1. Owners' contributed capital", [
      net(['4111'], -1),
    ]),
    acc('412', '2. Thặng dư vốn cổ phần', '2. Share premium', [
      net(['4112'], -1),
    ]),
    acc('413', '3. Vốn khác của chủ sở hữu', "3. Other owners' capital", [
      net(['4118'], -1),
    ]),
    acc('414', '4. Cổ phiếu quỹ (*)', '4. Treasury shares (*)', [
      net(['419'], -1),
    ]),
    acc('415', '5. Chênh lệch tỷ giá hối đoái', '5. Exchange differences', [
      net(['413'], -1),
    ]),
    acc(
      '416',
      '6. Các quỹ thuộc vốn chủ sở hữu',
      "6. Funds within owners' equity",
      [net(['418'], -1)]
    ),
    acc(
      '417',
      '7. Lợi nhuận sau thuế chưa phân phối',
      '7. Undistributed profit after tax',
      [
        net(['421', '911'], -1),
        // The profit not yet closed (until create_draft_closing_entries).
        {
          rootTypes: ['Income', 'Expense'],
          measure: 'balance',
          side: 'net',
          sign: -1,
        },
      ]
    ),
    sum(
      '500',
      'TỔNG CỘNG NGUỒN VỐN (500 = 300 + 400)',
      'TOTAL SOURCES OF FUNDS',
      '300 + 400',
      {
        level: 0,
        top: true,
      }
    ),
  ],
  checks: [
    {
      id: 'assets-equal-sources',
      label: {
        local: 'Tổng cộng tài sản = Tổng cộng nguồn vốn (200 = 500)',
        en: 'Total assets = total sources of funds (200 = 500)',
      },
      lines: ['200', '500'],
    },
  ],
};

/** A period movement of these codes, net (debit − credit), with a sign. */
const moved = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'movement',
  side: 'net',
  sign,
});

export const VN_B02_DNN: FormDefinition = {
  id: 'VN-B02-DNN',
  country: 'Vietnam',
  name: L(
    'Báo cáo kết quả hoạt động kinh doanh (Mẫu số B02-DNN)',
    'Income statement (form B02-DNN)'
  ),
  basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 1, Mẫu số B02-DNN',
  status: 'preview',
  statusNote: PREVIEW_NOTE,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  // 911 is used only to close (kết chuyển): a close posted as ordinary
  // journal entries, monthly or yearly, or imported with the books, is left
  // out of the movements as well as one typed "Closing Entry".
  closingAccounts: ['911'],
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  coverage: { rootTypes: ['Income', 'Expense'] },
  appliesTo: { country: 'Vietnam', accountCodes: ['911', '4212'] },
  lines: [
    acc(
      '01',
      '1. Doanh thu bán hàng và cung cấp dịch vụ',
      '1. Revenue from sales and services',
      [{ prefixes: ['511'], measure: 'creditMovement', side: 'net' }],
      1
    ),
    acc(
      '02',
      '2. Các khoản giảm trừ doanh thu',
      '2. Revenue deductions',
      [{ prefixes: ['511'], measure: 'debitMovement', side: 'net' }],
      1
    ),
    sum(
      '10',
      '3. Doanh thu thuần về bán hàng và cung cấp dịch vụ (10 = 01 - 02)',
      '3. Net revenue',
      '01 - 02'
    ),
    acc(
      '11',
      '4. Giá vốn hàng bán',
      '4. Cost of goods sold',
      [moved(['632'])],
      1
    ),
    sum(
      '20',
      '5. Lợi nhuận gộp về bán hàng và cung cấp dịch vụ (20 = 10 - 11)',
      '5. Gross profit',
      '10 - 11'
    ),
    acc(
      '21',
      '6. Doanh thu hoạt động tài chính',
      '6. Financial income',
      [moved(['515'], -1)],
      1
    ),
    acc(
      '22',
      '7. Chi phí tài chính',
      '7. Financial expenses',
      [moved(['635'])],
      1
    ),
    {
      code: '23',
      label: L('- Trong đó: Chi phí lãi vay', '- Of which: interest expense'),
      level: 2,
      memo: true,
      source: {
        kind: 'none',
        reason:
          'TT133 keeps interest inside 635; the chart has no interest sub-account to read it from. Give the figure from the loan records, or open a sub-account of 635 for interest.',
      },
    },
    acc(
      '24',
      '8. Chi phí quản lý kinh doanh',
      '8. Business administration expenses',
      [moved(['642'])],
      1
    ),
    sum(
      '30',
      '9. Lợi nhuận thuần từ hoạt động kinh doanh (30 = 20 + 21 - 22 - 24)',
      '9. Operating profit',
      '20 + 21 - 22 - 24'
    ),
    acc('31', '10. Thu nhập khác', '10. Other income', [moved(['711'], -1)], 1),
    acc('32', '11. Chi phí khác', '11. Other expenses', [moved(['811'])], 1),
    sum(
      '40',
      '12. Lợi nhuận khác (40 = 31 - 32)',
      '12. Other profit',
      '31 - 32'
    ),
    sum(
      '50',
      '13. Tổng lợi nhuận kế toán trước thuế (50 = 30 + 40)',
      '13. Profit before tax',
      '30 + 40'
    ),
    acc(
      '51',
      '14. Chi phí thuế thu nhập doanh nghiệp',
      '14. Corporate income tax expense',
      [moved(['821'])],
      1
    ),
    sum(
      '60',
      '15. Lợi nhuận sau thuế thu nhập doanh nghiệp (60 = 50 - 51)',
      '15. Profit after tax',
      '50 - 51',
      {
        level: 0,
        top: true,
      }
    ),
  ],
};

/* ------------------------------------------------------------------ */
/* B03-DNN, the cash flow statement (indirect method; #108)            */
/* ------------------------------------------------------------------ */

/** #28's figures, laid out in B03-DNN's lines. */
const cf = (
  code: string,
  local: string,
  en: string,
  terms: import('./types').CashFlowTerm[],
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  source: { kind: 'cashFlow', terms },
});
const empty = (
  code: string,
  local: string,
  en: string,
  reason: string
): FormLine => ({
  code,
  label: L(local, en),
  level: 2,
  source: { kind: 'none', reason },
});

/** B03-DNN's working capital lines take these codes (TT133 §2.4.4.1.2). */
const WC_RECEIVABLES = ['131', '133', '136', '138', '141'];
const WC_INVENTORIES = ['15'];
const WC_PAYABLES = ['33'];
const WC_PREPAID = ['242'];
const SCIENCE_FUND = ['356'];
const TRADING_SECURITIES = ['121'];
const CIT_PAYABLE = ['3334'];
/** The adjustments lines 03 to 06 take; the rest go to 08. */
const NAMED_ADJUSTMENTS = [
  'depreciation',
  'provisions',
  'unrealisedExchange',
  'unrealisedExchangeOnCash',
  'disposalGainLoss',
];
/** Working capital no named line takes: other receipts (17) and payments (18). */
const OTHER_WC = [
  ...WC_RECEIVABLES,
  ...WC_INVENTORIES,
  ...WC_PAYABLES,
  ...WC_PREPAID,
  ...SCIENCE_FUND,
  ...TRADING_SECURITIES,
];
const INTEREST =
  'TT133 keeps interest inside 635 and 335, and the chart has no interest sub-account to read it from (as B02-DNN line 23): interest is in 01 and in 12, not on its own line. Give the figure from the loan records, or open a sub-account of 635 for interest.';

/**
 * B03-DNN, Báo cáo lưu chuyển tiền tệ (theo phương pháp gián tiếp): #28's
 * cash flow statement (get_cash_flow_statement) laid out in the circular's
 * lines. The codes and labels are TT133 Điều 81 §2.4.4.1.2 (indirect) and
 * §2.4.4.2–2.4.4.4 (investing, financing, totals), read on a published copy
 * of the circular's text (caselaw.vn); the printed form in Phụ lục 1 was
 * not readable there, so the review should check the labels against it.
 *
 * - 01 profit before tax and 16 income tax paid come from the trial
 *   balance (821, 3334); 3334 is left out of 12.
 * - 05 is the revaluation differences (unrealised, on cash too: their
 *   effect on cash is 61). The realised differences #78 takes out of
 *   operating go to 08 with the other adjustments: §2.4.4.1.2 names only the
 *   science and technology fund (356) for 08, so that is a choice for the
 *   review.
 * - 09 = 10 + … + 18, and 20 = 01 + 02 + 09, as the circular writes them
 *   (09's label says "before working capital changes"; its formula sums the
 *   changes): for the review.
 * - 10–13 split #28's working capital by account code as §2.4.4.1.2 lists
 *   them; 131 and 331 are not split by party (a customer's advance stays in
 *   10, a supplier's in 12). 14 is 121 (trading securities), which #28 shows
 *   in investing. 17 and 18 are every other working capital account and the
 *   unclassified ones, receipts and payments per account.
 * - 23/24, 31/32 and 33/34 split #28's lines into receipts and payments
 *   per account, and #28 gives each account's net for the period: a loan
 *   taken (200) and part repaid (50) in one year shows 150 on 33 and
 *   nothing on 34. The circular asks for the gross amounts; they need #28
 *   to carry them (a follow-up), since the trial balance's gross movements
 *   include revaluations and realised differences #28 moves elsewhere.
 * - 07 and 15 (interest) and 25 (interest and dividends received, which
 *   #28 keeps in operating) are empty, with the reason.
 * - The direct method (B03-DNN's other layout) is not built: #28 is
 *   indirect.
 *
 * Checks: 50 = the cash flow statement's net cash from activities (so every
 * line of #28 lands somewhere), and 70 = B01a-DNN's 110 (111 + 112) at the
 * period's end, both check-only lines.
 */
export const VN_B03_DNN: FormDefinition = {
  id: 'VN-B03-DNN',
  country: 'Vietnam',
  name: L(
    'Báo cáo lưu chuyển tiền tệ (Theo phương pháp gián tiếp) (Mẫu số B03-DNN)',
    'Cash flow statement, indirect method (form B03-DNN)'
  ),
  basis:
    'Thông tư 133/2016/TT-BTC, Điều 81 mục 2.4 và Phụ lục 1, Mẫu số B03-DNN (phương pháp gián tiếp)',
  status: 'preview',
  statusNote: `${PREVIEW_NOTE} B03-DNN: the line codes and labels were read from the circular's instructions (Điều 81 §2.4), not its printed form; lines 07, 15 and 25 are empty (interest is not separated); 23/24, 31/32 and 33/34 show each account's net for the period, not the gross received and paid; realised exchange differences are on 08; 09 is the sum of 10–18 as the instructions write it.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'Chỉ tiêu', code: 'Mã số', note: 'Thuyết minh' },
  coverage: { rootTypes: [] },
  appliesTo: { country: 'Vietnam', accountCodes: ['911', '4212'] },
  lines: [
    acc(
      '01',
      '1. Lợi nhuận trước thuế',
      '1. Profit before tax',
      [
        {
          rootTypes: ['Income', 'Expense'],
          exclude: ['821'],
          measure: 'movement',
          side: 'net',
          sign: -1,
        },
      ],
      1
    ),
    sum(
      '02',
      '2. Điều chỉnh cho các khoản',
      '2. Adjustments for',
      '03 + 04 + 05 + 06 + 07 + 08'
    ),
    cf(
      '03',
      '- Khấu hao TSCĐ và BĐSĐT',
      '- Depreciation of fixed assets and investment property',
      [{ from: 'adjustments', lines: ['depreciation'] }]
    ),
    cf('04', '- Các khoản dự phòng', '- Provisions', [
      { from: 'adjustments', lines: ['provisions'] },
    ]),
    cf(
      '05',
      '- Lãi/lỗ chênh lệch tỷ giá hối đoái do đánh giá lại các khoản mục tiền tệ có gốc ngoại tệ',
      '- Exchange gains/losses on revaluing foreign-currency monetary items',
      [
        {
          from: 'adjustments',
          lines: ['unrealisedExchange', 'unrealisedExchangeOnCash'],
        },
      ]
    ),
    cf(
      '06',
      '- Lãi/lỗ từ hoạt động đầu tư',
      '- Gains/losses from investing activities',
      [{ from: 'adjustments', lines: ['disposalGainLoss'] }]
    ),
    empty('07', '- Chi phí lãi vay', '- Interest expense', INTEREST),
    cf('08', '- Các khoản điều chỉnh khác', '- Other adjustments', [
      { from: 'adjustments', excludeLines: NAMED_ADJUSTMENTS },
      { from: 'workingCapital', prefixes: SCIENCE_FUND },
    ]),
    sum(
      '09',
      '3. Lợi nhuận từ hoạt động kinh doanh trước thay đổi vốn lưu động',
      '3. Operating profit before working capital changes (as the circular sums it: 10 to 18)',
      '10 + 11 + 12 + 13 + 14 + 15 + 16 + 17 + 18'
    ),
    cf('10', '- Tăng, giảm các khoản phải thu', '- Change in receivables', [
      { from: 'workingCapital', prefixes: WC_RECEIVABLES },
    ]),
    cf('11', '- Tăng, giảm hàng tồn kho', '- Change in inventories', [
      { from: 'workingCapital', prefixes: WC_INVENTORIES },
    ]),
    cf(
      '12',
      '- Tăng, giảm các khoản phải trả (Không kể lãi vay phải trả, thuế TNDN phải nộp)',
      '- Change in payables (excluding interest payable and income tax payable)',
      [{ from: 'workingCapital', prefixes: WC_PAYABLES, exclude: CIT_PAYABLE }]
    ),
    cf('13', '- Tăng, giảm chi phí trả trước', '- Change in prepaid expenses', [
      { from: 'workingCapital', prefixes: WC_PREPAID },
    ]),
    cf(
      '14',
      '- Tăng, giảm chứng khoán kinh doanh',
      '- Change in trading securities',
      [
        { from: 'investing', prefixes: TRADING_SECURITIES },
        { from: 'workingCapital', prefixes: TRADING_SECURITIES },
      ]
    ),
    empty('15', '- Tiền lãi vay đã trả', '- Interest paid', INTEREST),
    acc('16', '- Thuế TNDN đã nộp', '- Corporate income tax paid', [
      { prefixes: ['821'], measure: 'movement', side: 'net', sign: -1 },
      { prefixes: CIT_PAYABLE, measure: 'movement', side: 'net', sign: -1 },
    ]),
    cf(
      '17',
      '- Tiền thu khác từ hoạt động kinh doanh',
      '- Other cash received from operating activities',
      [
        { from: 'workingCapital', exclude: OTHER_WC, side: 'in' },
        { from: 'unclassified', side: 'in' },
      ]
    ),
    cf(
      '18',
      '- Tiền chi khác cho hoạt động kinh doanh',
      '- Other cash paid for operating activities',
      [
        { from: 'workingCapital', exclude: OTHER_WC, side: 'out' },
        { from: 'unclassified', side: 'out' },
      ]
    ),
    sum(
      '20',
      'Lưu chuyển tiền thuần từ hoạt động kinh doanh (20 = 01 + 02 + 09)',
      'Net cash from operating activities',
      '01 + 02 + 09',
      { level: 0 }
    ),
    cf(
      '21',
      '1. Tiền chi để mua sắm, xây dựng TSCĐ, BĐSĐT và các tài sản dài hạn khác',
      '1. Purchase and construction of fixed assets and other long-term assets',
      [{ from: 'investing', lines: ['fixedAssets'] }]
    ),
    cf(
      '22',
      '2. Tiền thu từ thanh lý, nhượng bán TSCĐ, BĐSĐT và các tài sản dài hạn khác',
      '2. Proceeds from disposal of fixed assets and other long-term assets',
      [{ from: 'investing', lines: ['fixedAssetDisposals'] }]
    ),
    cf(
      '23',
      '3. Tiền chi cho vay, đầu tư góp vốn vào đơn vị khác',
      '3. Loans made and investments in other entities',
      [
        {
          from: 'investing',
          excludeLines: ['fixedAssets', 'fixedAssetDisposals'],
          exclude: TRADING_SECURITIES,
          side: 'out',
        },
      ]
    ),
    cf(
      '24',
      '4. Tiền thu hồi cho vay, đầu tư góp vốn vào đơn vị khác',
      '4. Loans and investments in other entities recovered',
      [
        {
          from: 'investing',
          excludeLines: ['fixedAssets', 'fixedAssetDisposals'],
          exclude: TRADING_SECURITIES,
          side: 'in',
        },
      ]
    ),
    empty(
      '25',
      '5. Tiền thu lãi cho vay, cổ tức và lợi nhuận được chia',
      '5. Interest, dividends and profit shares received',
      'The cash flow statement (#28) keeps interest and dividends received in the profit (operating), so they are in 01, not on this line.'
    ),
    sum(
      '30',
      'Lưu chuyển tiền thuần từ hoạt động đầu tư (30 = 21 + 22 + 23 + 24 + 25)',
      'Net cash from investing activities',
      '21 + 22 + 23 + 24 + 25',
      { level: 0 }
    ),
    cf(
      '31',
      '1. Tiền thu từ phát hành cổ phiếu, nhận vốn góp của chủ sở hữu',
      "1. Shares issued and owners' capital received",
      [
        {
          from: 'financing',
          excludeLines: ['borrowings', 'distributions'],
          exclude: ['421'],
          side: 'in',
        },
      ]
    ),
    cf(
      '32',
      '2. Tiền trả lại vốn góp cho các chủ sở hữu, mua lại cổ phiếu của doanh nghiệp đã phát hành',
      "2. Capital returned to owners and the company's own shares bought back",
      [
        {
          from: 'financing',
          excludeLines: ['borrowings', 'distributions'],
          exclude: ['421'],
          side: 'out',
        },
      ]
    ),
    cf('33', '3. Tiền thu từ đi vay', '3. Borrowings received', [
      { from: 'financing', lines: ['borrowings'], side: 'in' },
    ]),
    cf(
      '34',
      '4. Tiền trả nợ gốc vay và nợ gốc thuê tài chính',
      '4. Repayment of borrowings and finance lease principal',
      [{ from: 'financing', lines: ['borrowings'], side: 'out' }]
    ),
    cf(
      '35',
      '5. Cổ tức, lợi nhuận đã trả cho chủ sở hữu',
      '5. Dividends and profit paid to owners',
      [
        { from: 'financing', lines: ['distributions'] },
        {
          from: 'financing',
          excludeLines: ['borrowings', 'distributions'],
          prefixes: ['421'],
        },
      ]
    ),
    sum(
      '40',
      'Lưu chuyển tiền thuần từ hoạt động tài chính (40 = 31 + 32 + 33 + 34 + 35)',
      'Net cash from financing activities',
      '31 + 32 + 33 + 34 + 35',
      { level: 0 }
    ),
    sum(
      '50',
      'Lưu chuyển tiền thuần trong kỳ (50 = 20 + 30 + 40)',
      'Net cash flow for the period',
      '20 + 30 + 40',
      { level: 0 }
    ),
    cf(
      '60',
      'Tiền và tương đương tiền đầu kỳ',
      'Cash and cash equivalents at the beginning of the period',
      [{ from: 'openingCash' }, { from: 'openingBalances' }],
      0
    ),
    cf(
      '61',
      'Ảnh hưởng của thay đổi tỷ giá hối đoái quy đổi ngoại tệ',
      'Effect of exchange rate changes',
      [{ from: 'exchangeEffect' }],
      0
    ),
    sum(
      '70',
      'Tiền và tương đương tiền cuối kỳ (70 = 50 + 60 + 61)',
      'Cash and cash equivalents at the end of the period',
      '50 + 60 + 61',
      { level: 0, top: true }
    ),
    {
      code: 'K50',
      label: L(
        'Kiểm tra: lưu chuyển tiền thuần theo báo cáo lưu chuyển tiền tệ',
        'Check: net cash from activities, per the cash flow statement'
      ),
      level: 0,
      checkOnly: true,
      source: { kind: 'cashFlow', terms: [{ from: 'netCashFromActivities' }] },
    },
    {
      code: 'K110',
      label: L(
        'Kiểm tra: tiền và tương đương tiền (B01a-DNN, mã số 110) cuối kỳ',
        'Check: cash and cash equivalents (B01a-DNN line 110) at the end of the period'
      ),
      level: 0,
      checkOnly: true,
      source: {
        kind: 'accounts',
        terms: [{ prefixes: ['111', '112'], measure: 'balance', side: 'net' }],
      },
    },
  ],
  checks: [
    {
      id: 'net-cash-equals-cash-flow',
      label: L(
        'Lưu chuyển tiền thuần (50) bằng báo cáo lưu chuyển tiền tệ',
        'Net cash flow (50) equals the cash flow statement'
      ),
      lines: ['50', 'K50'],
    },
    {
      id: 'closing-cash-equals-b01a',
      label: L(
        'Tiền cuối kỳ (70) bằng B01a-DNN mã số 110',
        'Closing cash (70) equals B01a-DNN line 110'
      ),
      lines: ['70', 'K110'],
    },
  ],
};

/* ------------------------------------------------------------------ */
/* F01-DNN, Bảng cân đối tài khoản (#108)                              */
/* ------------------------------------------------------------------ */

/**
 * F01-DNN, Bảng cân đối tài khoản: TT133 Điều 83 (read on a published copy
 * of the circular's text, caselaw.vn; the printed form in Phụ lục 1 was not
 * readable there). Columns A and B are the account's number and name; 1–2
 * the balance at the start of the year, 3–4 the year's movements, 5–6 the
 * balance at its end, each Nợ | Có, and the total of each column. It is
 * made "dựa trên Sổ Cái và Bảng cân đối tài khoản kỳ trước": here
 * get_trial_balance_tt133 (the ledger, closing entries included), levels 1
 * and 2. The instructions head columns 3–4 "Số phát sinh trong tháng" and
 * describe the year's movements: the form says "trong năm".
 */
export const VN_F01_DNN: import('./types').AccountTableDefinition = {
  id: 'VN-F01-DNN',
  country: 'Vietnam',
  name: L(
    'Bảng cân đối tài khoản (Mẫu số F01-DNN)',
    'Statement of account balances (form F01-DNN)'
  ),
  basis:
    'Thông tư 133/2016/TT-BTC, Điều 83 và Phụ lục 1, Mẫu số F01-DNN (phụ biểu của báo cáo tình hình tài chính)',
  status: 'preview',
  statusNote: `${PREVIEW_NOTE} F01-DNN: read from the circular's instructions (Điều 83), not its printed form; accounts of levels 1 and 2 that have a balance or a movement.`,
  kind: 'period',
  table: 'tt133TrialBalance',
  maxLevel: 2,
  columns: [
    'openingDebit',
    'openingCredit',
    'periodDebit',
    'periodCredit',
    'closingDebit',
    'closingCredit',
  ],
  columnLabels: {
    openingDebit: L('Số dư đầu năm - Nợ', 'Opening balance, debit'),
    openingCredit: L('Số dư đầu năm - Có', 'Opening balance, credit'),
    periodDebit: L('Số phát sinh trong năm - Nợ', 'Movements, debit'),
    periodCredit: L('Số phát sinh trong năm - Có', 'Movements, credit'),
    closingDebit: L('Số dư cuối năm - Nợ', 'Closing balance, debit'),
    closingCredit: L('Số dư cuối năm - Có', 'Closing balance, credit'),
  },
  totalLabel: L('Tổng cộng', 'Total'),
  csvHeaders: { code: 'Số hiệu tài khoản', name: 'Tên tài khoản' },
  appliesTo: { country: 'Vietnam', accountCodes: ['911', '4212'] },
  checks: [
    {
      id: 'opening-debit-equals-credit',
      label: L(
        'Số dư đầu năm: tổng Nợ bằng tổng Có',
        'Opening balances: debits equal credits'
      ),
      columns: ['openingDebit', 'openingCredit'],
    },
    {
      id: 'period-debit-equals-credit',
      label: L(
        'Số phát sinh: tổng Nợ bằng tổng Có',
        'Movements: debits equal credits'
      ),
      columns: ['periodDebit', 'periodCredit'],
    },
    {
      id: 'closing-debit-equals-credit',
      label: L(
        'Số dư cuối năm: tổng Nợ bằng tổng Có',
        'Closing balances: debits equal credits'
      ),
      columns: ['closingDebit', 'closingCredit'],
    },
  ],
};
