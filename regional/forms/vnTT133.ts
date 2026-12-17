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
import { LOANS_MADE_CODE, LOANS_MADE_HOW } from './types';
import type { AccountTerm, FormDefinition, FormLine } from './types';
import { fillFor } from './fill';

/**
 * Circular 133's forms: a Vietnamese chart with 911 and 4212 (the TT133
 * pack), but not a company on Circular 99 (#110, tt99): its chart has the
 * same two accounts, and accounts these forms don't read (521, 641, 621–627).
 * Its own forms are B01-DN, B02-DN and B03-DN (vnTT99.ts, #110 part 2).
 * Nor a type that keeps TT133's chart hidden underneath (task 112b, the
 * lead's decisions of 2026-12-09: hiddenChart, a household business on
 * Circular 152, a micro-enterprise on Circular 58): it keeps its own
 * circular's books instead.
 */
const TT133_APPLIES: FormDefinition['appliesTo'] = {
  country: 'Vietnam',
  accountCodes: ['911', '4212'],
  exceptOrganizationTypes: ['tt99'],
  exceptHiddenChart: true,
};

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

/** Issue 198: Điều 81 puts loans made under other receivables. */
const loansMade = (now: string, right: string) =>
  `Loans made (kept in 1288) are on line ${now} with the other held-to-maturity investments, because Pacioli can't tell them apart. The circular (Điều 81) shows them under other receivables, line ${right}: your accountant moves them. ${LOANS_MADE_HOW}`;

export const VN_B01A_DNN: FormDefinition = {
  id: 'VN-B01a-DNN',
  country: 'Vietnam',
  name: L(
    'Báo cáo tình hình tài chính (Mẫu số B01a-DNN)',
    'Statement of financial position (form B01a-DNN)'
  ),
  basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 1, Mẫu số B01a-DNN',
  status: 'preview',
  statusNote: `${PREVIEW_NOTE} B01a-DNN: ${loansMade('122', '134')}`,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối năm', 'End of year'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  loansMade: { now: '122', right: '134' },
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: TT133_APPLIES,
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
      [{ ...net(['128']), exclude: [LOANS_MADE_CODE] }]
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
      net(['1368', '1386', '141', LOANS_MADE_CODE]),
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
  appliesTo: TT133_APPLIES,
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
      interest: 'expense',
      source: {
        kind: 'none',
        reason:
          'TT133 keeps interest inside 635; the chart has no interest sub-account to read it from. Give the figure from the loan records, or open an account for interest numbered under 635 (such as 6351), and the owner ticks it on this form.',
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
/** On 21 and 22 (Điều 81: "TSCĐ hữu hình, BĐSĐT, TSCĐ vô hình"), though the
 * statement has it with the investments. */
const INVESTMENT_PROPERTY = ['217'];
const NOT_LENT = ['fixedAssets', 'fixedAssetDisposals'];
const propertyTerm = (side: 'in' | 'out') => ({
  from: 'investing' as const,
  excludeLines: NOT_LENT,
  prefixes: INVESTMENT_PROPERTY,
  side,
});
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
  'TT133 keeps interest inside 635 and 335, and the chart has no interest sub-account to read it from (as B02-DNN line 23): interest is in 01 and in 12, not on its own line. Give the figure from the loan records, or open an account for interest numbered under 635 (such as 6351), and the owner ticks it on this form.';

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
 * - 09 = 10 + … + 18, and 20 = 01 + 02 + 09, as the circular writes them:
 *   its printed form heads 10–18 with "3. … 09" as it heads 03–08 with
 *   "2. … 02". The Vietnamese label is the circular's heading, "profit
 *   before working capital changes"; the English label says what 09 adds
 *   (core2 r127, the bookkeeper's v0.4.8 note). For the review.
 * - 10–13 split #28's working capital by account code as §2.4.4.1.2 lists
 *   them; 131 and 331 are not split by party (a customer's advance stays in
 *   10, a supplier's in 12). 14 is 121 (trading securities), which #28 shows
 *   in investing. 17 and 18 are every other working capital account and the
 *   unclassified ones, receipts and payments per account.
 * - 21 to 35 read #28's lines re-sorted to cash that moved (`cashLines`,
 *   task vn10: agent-tools/forms/cashLines.ts, with the circular's text):
 *   received and paid apart, so a loan taken (200) and part repaid (50) in
 *   one year shows 200 on 33 and -50 on 34.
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
  // core2 116-3: books starting mid-span are brought in once (60).
  openingBroughtIn: true,
  cashLines: true,
  name: L(
    'Báo cáo lưu chuyển tiền tệ (Theo phương pháp gián tiếp) (Mẫu số B03-DNN)',
    'Cash flow statement, indirect method (form B03-DNN)'
  ),
  basis:
    'Thông tư 133/2016/TT-BTC, Điều 81 mục 2.4 và Phụ lục 1, Mẫu số B03-DNN (phương pháp gián tiếp)',
  status: 'preview',
  statusNote: `${PREVIEW_NOTE} B03-DNN: the line codes and labels were read from the circular's instructions (Điều 81 §2.4), not its printed form; lines 07, 15 and 25 are empty (interest is not separated); 21 to 35 show cash that moved, received and paid apart: a purchase on credit or a contribution in kind is on no line, and a loan the bank pays straight to a supplier is on 33 and on what it paid for (2.4.1.10); profit paid from a 3388 balance brought in at the books' opening stays in payables (12), since Pacioli can't tell it from other payables; realised exchange differences are on 08; 09 is the sum of 10–18 as the instructions write it.`,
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
  appliesTo: TT133_APPLIES,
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
    {
      ...empty('07', '- Chi phí lãi vay', '- Interest expense', INTEREST),
      interest: 'expense',
    },
    cf('08', '- Các khoản điều chỉnh khác', '- Other adjustments', [
      { from: 'adjustments', excludeLines: NAMED_ADJUSTMENTS },
      { from: 'workingCapital', prefixes: SCIENCE_FUND },
    ]),
    sum(
      '09',
      '3. Lợi nhuận từ hoạt động kinh doanh trước thay đổi vốn lưu động',
      '3. Changes in working capital and other operating cash flows (09 = 10 + … + 18)',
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
    {
      ...empty('15', '- Tiền lãi vay đã trả', '- Interest paid', INTEREST),
      interest: 'paid',
    },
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
      [{ from: 'investing', lines: ['fixedAssets'] }, propertyTerm('out')]
    ),
    cf(
      '22',
      '2. Tiền thu từ thanh lý, nhượng bán TSCĐ, BĐSĐT và các tài sản dài hạn khác',
      '2. Proceeds from disposal of fixed assets and other long-term assets',
      [
        { from: 'investing', lines: ['fixedAssetDisposals'] },
        propertyTerm('in'),
      ]
    ),
    cf(
      '23',
      '3. Tiền chi cho vay, đầu tư góp vốn vào đơn vị khác',
      '3. Loans made and investments in other entities',
      [
        {
          from: 'investing',
          excludeLines: NOT_LENT,
          exclude: [...TRADING_SECURITIES, ...INVESTMENT_PROPERTY],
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
          excludeLines: NOT_LENT,
          exclude: [...TRADING_SECURITIES, ...INVESTMENT_PROPERTY],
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
    // core2 r124 (lead; verifier-2 r123b S3 1): 60 is B01a-DNN's opening
    // 110, the opening entry that starts the books on the first day in it.
    {
      code: 'K60',
      label: L(
        'Kiểm tra: tiền và tương đương tiền (B01a-DNN, mã số 110) số đầu năm',
        'Check: cash and cash equivalents (B01a-DNN line 110) at the beginning of the year'
      ),
      level: 0,
      checkOnly: true,
      source: {
        kind: 'accounts',
        terms: [
          { prefixes: ['111', '112'], measure: 'openingBalance', side: 'net' },
        ],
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
    {
      id: 'opening-cash-equals-b01a',
      label: L(
        'Tiền đầu kỳ (60) bằng B01a-DNN mã số 110, số đầu năm',
        "Opening cash (60) equals B01a-DNN line 110's beginning of year"
      ),
      lines: ['60', 'K60'],
      booksStartLateNote: L(
        'Sổ sách bắt đầu ngày {date}, sau ngày đầu năm: không so sánh được mã số 60 với số đầu năm của B01a-DNN.',
        "The books start on {date}, after the year's start: 60 can't be compared with B01a-DNN's beginning of year."
      ),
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
  // TT133 Điều 17.2 (131), Điều 40.2 (331), and 333, 334, 338, 138: their
  // balances by object, on both sides; Điều 73.5: no offsetting between
  // objects. As B01a-DNN takes them (131 and 312; 132 and 311; …).
  bothSides: {
    byParty: ['131', '331'],
    byAccount: ['1388', '333', '334', '338'],
  },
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
  appliesTo: TT133_APPLIES,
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

/* ------------------------------------------------------------------ */
/* B01b-DNN, the statement of financial position, short and long term  */
/* (#108, r121)                                                        */
/* ------------------------------------------------------------------ */

const NO_TERM =
  'Pacioli keeps no term (due date or maturity) on a balance, so it cannot tell a long-term amount from a short-term one: the whole balance is on the short-term line. Move the long-term part here by hand, or keep it in a sub-account the review maps.';
const longTerm = (code: string, local: string, en: string): FormLine => ({
  code,
  label: L(local, en),
  level: 2,
  source: { kind: 'none', reason: NO_TERM },
});

/**
 * B01b-DNN, Báo cáo tình hình tài chính (Mẫu số B01b-DNN), the layout a
 * going-concern SME may choose instead of B01a-DNN (TT133 Điều 71.1): assets
 * and liabilities split into short and long term (Điều 73.3). Codes, labels
 * and accounts are TT133 Điều 81 mục 2.2.2, read on a published copy of the
 * circular's text (caselaw.vn, secondary); the printed form in Phụ lục 1
 * was not read.
 *
 * Each line takes the accounts B01a-DNN's matching line takes, so B01b's
 * totals are B01a's (300 = B01a 200, 600 = B01a 500), and:
 * - the lines that need a term (a receivable, a deposit, a loan, a prepaid
 *   cost due after 12 months: 211, 212, 214, 215, 253, 260, 421, 422, 424,
 *   425, 426) are empty, with the reason; their balances are on the
 *   short-term lines;
 * - 1281 deposits of up to 3 months (cash equivalents, in 110) are not told
 *   apart from the rest of 128 (123), as B01a-DNN;
 * - 515 (exchange differences) takes 413, as B01a-DNN's 415.
 */
export const VN_B01B_DNN: FormDefinition = {
  id: 'VN-B01b-DNN',
  country: 'Vietnam',
  name: L(
    'Báo cáo tình hình tài chính (Mẫu số B01b-DNN)',
    'Statement of financial position, short and long term (form B01b-DNN)'
  ),
  basis:
    'Thông tư 133/2016/TT-BTC, Điều 71.1, Điều 81 mục 2.2.2 và Phụ lục 1, Mẫu số B01b-DNN',
  status: 'preview',
  statusNote: `${PREVIEW_NOTE} B01b-DNN: read from the circular's instructions (Điều 81 mục 2.2.2), not its printed form. Pacioli keeps no term on a balance, so every amount is on its short-term line and the long-term lines are empty. ${loansMade(
    '123',
    '133, or 214 when long-term'
  )}`,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối năm', 'End of year'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  loansMade: { now: '123', right: '133' },
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: TT133_APPLIES,
  lines: [
    sum(
      '100',
      'A. TÀI SẢN NGẮN HẠN (100 = 110 + 120 + 130 + 140 + 150)',
      'A. CURRENT ASSETS',
      '110 + 120 + 130 + 140 + 150',
      { level: 0 }
    ),
    acc(
      '110',
      'I. Tiền và các khoản tương đương tiền',
      'I. Cash and cash equivalents',
      [net(['111', '112'])],
      1
    ),
    sum(
      '120',
      'II. Đầu tư tài chính ngắn hạn',
      'II. Short-term financial investments',
      '121 + 122 + 123'
    ),
    acc('121', '1. Chứng khoán kinh doanh', '1. Trading securities', [
      net(['121']),
    ]),
    acc(
      '122',
      '2. Dự phòng giảm giá chứng khoán kinh doanh (*)',
      '2. Provision for trading securities (*)',
      [net(['2291'])]
    ),
    acc(
      '123',
      '3. Đầu tư nắm giữ đến ngày đáo hạn ngắn hạn',
      '3. Short-term held-to-maturity investments',
      [{ ...net(['128']), exclude: [LOANS_MADE_CODE] }]
    ),
    sum(
      '130',
      'III. Các khoản phải thu ngắn hạn',
      'III. Short-term receivables',
      '131 + 132 + 133 + 134 + 135'
    ),
    acc(
      '131',
      '1. Phải thu ngắn hạn của khách hàng',
      '1. Short-term receivables from customers',
      [side(['131'], 'debit', true)]
    ),
    acc(
      '132',
      '2. Trả trước cho người bán ngắn hạn',
      '2. Short-term advances to suppliers',
      [side(['331'], 'debit', true)]
    ),
    acc('133', '3. Phải thu ngắn hạn khác', '3. Other short-term receivables', [
      net(['1368', '1386', '141', LOANS_MADE_CODE]),
      side(['1388'], 'debit'),
      side(['334'], 'debit'),
      side(['338'], 'debit'),
    ]),
    acc(
      '134',
      '4. Tài sản thiếu chờ xử lý',
      '4. Shortages awaiting resolution',
      [net(['1381'])]
    ),
    acc(
      '135',
      '5. Dự phòng phải thu ngắn hạn khó đòi (*)',
      '5. Provision for short-term doubtful receivables (*)',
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
    sum(
      '150',
      'V. Tài sản ngắn hạn khác',
      'V. Other current assets',
      '151 + 152'
    ),
    acc('151', '1. Thuế GTGT được khấu trừ', '1. Deductible VAT', [
      net(['133']),
    ]),
    acc('152', '2. Tài sản ngắn hạn khác', '2. Other current assets', [
      net(['242']),
      side(['333'], 'debit'),
    ]),
    sum(
      '200',
      'B. TÀI SẢN DÀI HẠN (200 = 210 + 220 + 230 + 240 + 250 + 260)',
      'B. NON-CURRENT ASSETS',
      '210 + 220 + 230 + 240 + 250 + 260',
      { level: 0 }
    ),
    sum(
      '210',
      'I. Các khoản phải thu dài hạn',
      'I. Long-term receivables',
      '211 + 212 + 213 + 214 + 215'
    ),
    longTerm(
      '211',
      '1. Phải thu dài hạn của khách hàng',
      '1. Long-term receivables from customers'
    ),
    longTerm(
      '212',
      '2. Trả trước cho người bán dài hạn',
      '2. Long-term advances to suppliers'
    ),
    acc(
      '213',
      '3. Vốn kinh doanh ở đơn vị trực thuộc',
      '3. Capital in dependent units',
      [net(['1361'])]
    ),
    longTerm(
      '214',
      '4. Phải thu dài hạn khác',
      '4. Other long-term receivables'
    ),
    longTerm(
      '215',
      '5. Dự phòng phải thu dài hạn khó đòi (*)',
      '5. Provision for long-term doubtful receivables (*)'
    ),
    sum('220', 'II. Tài sản cố định', 'II. Fixed assets', '221 + 222'),
    acc('221', '- Nguyên giá', '- Cost', [net(['211'])]),
    acc(
      '222',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2141', '2142', '2143'])]
    ),
    sum(
      '230',
      'III. Bất động sản đầu tư',
      'III. Investment property',
      '231 + 232'
    ),
    acc('231', '- Nguyên giá', '- Cost', [net(['217'])]),
    acc(
      '232',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2147'])]
    ),
    acc(
      '240',
      'IV. Xây dựng cơ bản dở dang',
      'IV. Construction in progress',
      [net(['241'])],
      1
    ),
    sum(
      '250',
      'V. Đầu tư tài chính dài hạn',
      'V. Long-term financial investments',
      '251 + 252 + 253'
    ),
    acc(
      '251',
      '1. Đầu tư góp vốn vào đơn vị khác',
      '1. Investments in other entities',
      [net(['228'])]
    ),
    acc(
      '252',
      '2. Dự phòng tổn thất đầu tư vào đơn vị khác (*)',
      '2. Provision for losses on investments in other entities (*)',
      [net(['2292'])]
    ),
    longTerm(
      '253',
      '3. Đầu tư nắm giữ đến ngày đáo hạn dài hạn',
      '3. Long-term held-to-maturity investments'
    ),
    {
      ...longTerm(
        '260',
        'VI. Tài sản dài hạn khác',
        'VI. Other non-current assets'
      ),
      level: 1,
    },
    sum(
      '300',
      'TỔNG CỘNG TÀI SẢN (300 = 100 + 200)',
      'TOTAL ASSETS',
      '100 + 200',
      { level: 0, top: true }
    ),
    sum(
      '400',
      'C. NỢ PHẢI TRẢ (400 = 410 + 420)',
      'C. LIABILITIES',
      '410 + 420',
      { level: 0 }
    ),
    sum(
      '410',
      'I. Nợ ngắn hạn',
      'I. Current liabilities',
      '411 + 412 + 413 + 414 + 415 + 416 + 417 + 418'
    ),
    acc(
      '411',
      '1. Phải trả người bán ngắn hạn',
      '1. Short-term payables to suppliers',
      [side(['331'], 'credit', true)]
    ),
    acc(
      '412',
      '2. Người mua trả tiền trước ngắn hạn',
      '2. Short-term advances from customers',
      [side(['131'], 'credit', true)]
    ),
    acc(
      '413',
      '3. Thuế và các khoản phải nộp Nhà nước',
      '3. Taxes and amounts payable to the State',
      [side(['333'], 'credit')]
    ),
    acc('414', '4. Phải trả người lao động', '4. Payables to employees', [
      side(['334'], 'credit'),
    ]),
    acc('415', '5. Phải trả ngắn hạn khác', '5. Other short-term payables', [
      net(['335', '3368'], -1),
      side(['338'], 'credit'),
      side(['1388'], 'credit'),
    ]),
    acc(
      '416',
      '6. Vay và nợ thuê tài chính ngắn hạn',
      '6. Short-term borrowings and finance lease liabilities',
      [net(['341'], -1)]
    ),
    acc('417', '7. Dự phòng phải trả ngắn hạn', '7. Short-term provisions', [
      net(['352'], -1),
    ]),
    acc('418', '8. Quỹ khen thưởng, phúc lợi', '8. Bonus and welfare fund', [
      net(['353'], -1),
    ]),
    sum(
      '420',
      'II. Nợ dài hạn',
      'II. Long-term liabilities',
      '421 + 422 + 423 + 424 + 425 + 426 + 427'
    ),
    longTerm(
      '421',
      '1. Phải trả người bán dài hạn',
      '1. Long-term payables to suppliers'
    ),
    longTerm(
      '422',
      '2. Người mua trả tiền trước dài hạn',
      '2. Long-term advances from customers'
    ),
    acc(
      '423',
      '3. Phải trả nội bộ về vốn kinh doanh',
      '3. Internal payables for business capital',
      [net(['3361'], -1)]
    ),
    longTerm('424', '4. Phải trả dài hạn khác', '4. Other long-term payables'),
    longTerm(
      '425',
      '5. Vay và nợ thuê tài chính dài hạn',
      '5. Long-term borrowings and finance lease liabilities'
    ),
    longTerm('426', '6. Dự phòng phải trả dài hạn', '6. Long-term provisions'),
    acc(
      '427',
      '7. Quỹ phát triển khoa học và công nghệ',
      '7. Science and technology development fund',
      [net(['356'], -1)]
    ),
    sum(
      '500',
      'D. VỐN CHỦ SỞ HỮU (500 = 511 + 512 + ... + 517)',
      "D. OWNERS' EQUITY",
      '511 + 512 + 513 + 514 + 515 + 516 + 517',
      { level: 0 }
    ),
    acc('511', '1. Vốn góp của chủ sở hữu', "1. Owners' contributed capital", [
      net(['4111'], -1),
    ]),
    acc('512', '2. Thặng dư vốn cổ phần', '2. Share premium', [
      net(['4112'], -1),
    ]),
    acc('513', '3. Vốn khác của chủ sở hữu', "3. Other owners' capital", [
      net(['4118'], -1),
    ]),
    acc('514', '4. Cổ phiếu quỹ (*)', '4. Treasury shares (*)', [
      net(['419'], -1),
    ]),
    acc('515', '5. Chênh lệch tỷ giá hối đoái', '5. Exchange differences', [
      net(['413'], -1),
    ]),
    acc(
      '516',
      '6. Các quỹ thuộc vốn chủ sở hữu',
      "6. Funds within owners' equity",
      [net(['418'], -1)]
    ),
    acc(
      '517',
      '7. Lợi nhuận sau thuế chưa phân phối',
      '7. Undistributed profit after tax',
      [
        net(['421', '911'], -1),
        // The profit not yet closed, as B01a-DNN's 417.
        {
          rootTypes: ['Income', 'Expense'],
          measure: 'balance',
          side: 'net',
          sign: -1,
        },
      ]
    ),
    sum(
      '600',
      'TỔNG CỘNG NGUỒN VỐN (600 = 400 + 500)',
      'TOTAL SOURCES OF FUNDS',
      '400 + 500',
      { level: 0, top: true }
    ),
  ],
  checks: [
    {
      id: 'assets-equal-sources',
      label: L(
        'Tổng cộng tài sản = Tổng cộng nguồn vốn (300 = 600)',
        'Total assets = total sources of funds (300 = 600)'
      ),
      lines: ['300', '600'],
    },
  ],
};

/* ------------------------------------------------------------------ */
/* B09-DNN, the notes: the tables the books fill (#108, r121)          */
/* ------------------------------------------------------------------ */

/**
 * B09-DNN, Bản thuyết minh báo cáo tài chính (TT133 Điều 81 mục 2.5 and
 * Phụ lục 2). The circular's text (mục 2.5, read on caselaw.vn) gives the
 * sections and how to write them, but not the tables; their layout is the
 * printed form in Phụ lục 2, read on a secondary copy only (an accounting
 * training site, ketoanthienung.net, whose copy names Mẫu số B09-DNN under
 * TT133). The review should check every table against the Ministry's form.
 *
 * Pacioli fills the tables the books can: V.1 to V.13, and VI's revenue and
 * expense details. VN-B09-DNN itself lists every section: the narrative ones
 * (I–IV, VII, VIII, V.14–16) are headings for the accountant to write. In a
 * table, a line the books can't tell apart says so and who fills it.
 *
 * Task vn10: V.1, V.2, V.4, V.6–8 and V.12, whose layout was read in the
 * circular's own file as VCCI publishes it (Phụ lục 2).
 */
const B09_BASIS =
  'Thông tư 133/2016/TT-BTC, Điều 81 mục 2.5 và Phụ lục 2, Mẫu số B09-DNN';
const B09_NOTE = `${PREVIEW_NOTE} B09-DNN: the table's layout was read on a secondary copy of the printed form (Phụ lục 2), not the Ministry's.`;
const MOVEMENT: FormDefinition['columns'] = [
  'periodOpening',
  'increase',
  'decrease',
  'periodClosing',
];
/** A movement table's term: what the column asks, in the account's nature. */
const byCol = (
  prefixes: string[],
  nature: 'debit' | 'credit' = 'debit',
  extra: Partial<AccountTerm> = {}
): AccountTerm => ({
  prefixes,
  measure: 'byColumn',
  side: 'net',
  nature,
  ...extra,
});
const heading = (
  code: string,
  local: string,
  en: string,
  reason: string,
  level = 1
): FormLine => ({
  code,
  label: L(local, en),
  level,
  memo: true,
  source: { kind: 'none', reason },
  ...(fillFor(reason) ? { fill: fillFor(reason) } : {}),
});
const NARRATIVE =
  'Thuyết minh bằng lời, do kế toán viết. Narrative: for the accountant to write; Pacioli does not fill it.';
const filledBy = (id: string) =>
  `Pacioli lập bảng này: ${id} (get_statutory_form). Pacioli fills this table: ${id}.`;
const RELATED =
  'Pacioli knows only the related parties marked for tax, and does not read them here: for the accountant.';

export const VN_B09_DNN: FormDefinition = {
  id: 'VN-B09-DNN',
  country: 'Vietnam',
  name: L(
    'Bản thuyết minh báo cáo tài chính (Mẫu số B09-DNN)',
    'Notes to the financial statements (form B09-DNN)'
  ),
  basis: B09_BASIS,
  status: 'preview',
  statusNote: `${B09_NOTE} This is the notes' outline: each section says whether Pacioli fills it (and which form) or the accountant writes it.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  csvHeaders: { label: 'Nội dung', code: 'Mục', note: 'Ghi chú' },
  coverage: { rootTypes: [] },
  appliesTo: TT133_APPLIES,
  lines: [
    heading(
      'I',
      'I. Đặc điểm hoạt động của doanh nghiệp',
      'I. The business',
      NARRATIVE,
      0
    ),
    heading(
      'II',
      'II. Kỳ kế toán, đơn vị tiền tệ sử dụng trong kế toán',
      'II. Accounting period and currency',
      NARRATIVE,
      0
    ),
    heading(
      'III',
      'III. Chuẩn mực và Chế độ kế toán áp dụng',
      'III. Standards and regime applied',
      NARRATIVE,
      0
    ),
    heading(
      'IV',
      'IV. Các chính sách kế toán áp dụng',
      'IV. Accounting policies',
      NARRATIVE,
      0
    ),
    heading(
      'V',
      'V. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo tình hình tài chính',
      'V. Notes to the statement of financial position',
      'Section heading.',
      0
    ),
    heading(
      'V.1',
      '1. Tiền và tương đương tiền',
      '1. Cash and cash equivalents',
      filledBy('VN-B09-DNN-V01')
    ),
    heading(
      'V.2',
      '2. Các khoản đầu tư tài chính',
      '2. Financial investments',
      filledBy('VN-B09-DNN-V02')
    ),
    heading(
      'V.3',
      '3. Các khoản phải thu',
      '3. Receivables',
      filledBy('VN-B09-DNN-V03')
    ),
    heading(
      'V.4',
      '4. Hàng tồn kho',
      '4. Inventories',
      filledBy('VN-B09-DNN-V04')
    ),
    heading(
      'V.5',
      '5. Tăng, giảm tài sản cố định',
      '5. Fixed asset movements',
      filledBy('VN-B09-DNN-V05')
    ),
    heading(
      'V.6',
      '6. Tăng, giảm bất động sản đầu tư',
      '6. Investment property movements',
      filledBy('VN-B09-DNN-V06')
    ),
    heading(
      'V.7',
      '7. Xây dựng cơ bản dở dang',
      '7. Construction in progress',
      filledBy('VN-B09-DNN-V07')
    ),
    heading(
      'V.8',
      '8. Tài sản khác',
      '8. Other assets',
      filledBy('VN-B09-DNN-V08')
    ),
    heading(
      'V.9',
      '9. Các khoản phải trả',
      '9. Payables',
      filledBy('VN-B09-DNN-V09')
    ),
    heading(
      'V.10',
      '10. Thuế và các khoản phải nộp nhà nước',
      '10. Taxes payable to the State',
      filledBy('VN-B09-DNN-V10')
    ),
    heading(
      'V.11',
      '11. Vay và nợ thuê tài chính',
      '11. Borrowings and finance lease liabilities',
      filledBy('VN-B09-DNN-V11')
    ),
    heading(
      'V.12',
      '12. Dự phòng phải trả',
      '12. Provisions',
      filledBy('VN-B09-DNN-V12')
    ),
    heading(
      'V.13',
      '13. Vốn chủ sở hữu',
      "13. Owners' equity",
      filledBy('VN-B09-DNN-V13')
    ),
    heading(
      'V.14',
      '14. Các khoản mục ngoài Báo cáo tình hình tài chính',
      '14. Off-balance-sheet items',
      NARRATIVE
    ),
    heading(
      'V.15',
      '15. Thuyết minh về các bên liên quan',
      '15. Related parties',
      NARRATIVE
    ),
    heading(
      'V.16',
      '16. Ngoài các nội dung đã trình bày trên, các doanh nghiệp được giải trình, thuyết minh các thông tin khác nếu thấy cần thiết',
      '16. Other information',
      NARRATIVE
    ),
    heading(
      'VI',
      'VI. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo kết quả hoạt động kinh doanh',
      'VI. Notes to the income statement',
      filledBy('VN-B09-DNN-VI'),
      0
    ),
    heading(
      'VII',
      'VII. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo lưu chuyển tiền tệ',
      'VII. Notes to the cash flow statement',
      NARRATIVE,
      0
    ),
    heading(
      'VIII',
      'VIII. Những thông tin khác',
      'VIII. Other information',
      NARRATIVE,
      0
    ),
  ],
};

/** B09-DNN V.3, Các khoản phải thu (as B01b-DNN's 131–134). */
export const VN_B09_DNN_V03: FormDefinition = {
  id: 'VN-B09-DNN-V03',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.3: Các khoản phải thu',
    'Notes (B09-DNN) V.3: receivables'
  ),
  basis: B09_BASIS,
  status: 'preview',
  statusNote: `${B09_NOTE} V.3: no line for related parties (those marked for tax are not read here) or bad debts (Pacioli does not know them). Loans made that are kept in 1288 are not in this table: Pacioli has them in V.2 b), because it can't tell them from the other balances there. The circular shows them here, in c): your accountant moves them. ${LOANS_MADE_HOW}`,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Cuối năm', 'End of year'),
    opening: L('Đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'Nội dung', code: 'Mã', note: 'Ghi chú' },
  loansMade: { now: 'V.2 b', right: 'V.3 c' },
  coverage: { rootTypes: [], underRead: true },
  appliesTo: TT133_APPLIES,
  lines: [
    acc('3a', 'a) Phải thu của khách hàng', 'a) Receivables from customers', [
      side(['131'], 'debit', true),
    ]),
    heading(
      '3a1',
      '- Trong đó: Phải thu các bên liên quan',
      '- Of which: related parties',
      RELATED,
      3
    ),
    acc('3b', 'b) Trả trước cho người bán', 'b) Advances to suppliers', [
      side(['331'], 'debit', true),
    ]),
    heading(
      '3b1',
      '- Trong đó: Trả trước cho các bên liên quan',
      '- Of which: related parties',
      RELATED,
      3
    ),
    acc('3c', 'c) Phải thu khác', 'c) Other receivables', [
      net(['1368', '1386', '141', LOANS_MADE_CODE]),
      side(['1388'], 'debit'),
      side(['334'], 'debit'),
      side(['338'], 'debit'),
    ]),
    acc(
      '3d',
      'd) Tài sản thiếu chờ xử lý',
      'd) Shortages awaiting resolution',
      [net(['1381'])]
    ),
    heading(
      '3dd',
      'đ) Nợ xấu',
      'đ) Bad debts',
      'Pacioli does not classify debts as bad (overdue and doubtful): for the accountant; the provision is B01b-DNN line 135.'
    ),
    sum('3T', 'Cộng', 'Total', '3a + 3b + 3c + 3d', { level: 0, top: true }),
  ],
};

/** B09-DNN V.5, Tăng, giảm tài sản cố định: 211's and 214's movements. */
export const VN_B09_DNN_V05: FormDefinition = {
  id: 'VN-B09-DNN-V05',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.5: Tăng, giảm tài sản cố định',
    'Notes (B09-DNN) V.5: fixed asset movements'
  ),
  basis: B09_BASIS,
  status: 'preview',
  statusNote: `${B09_NOTE} V.5: increases and decreases are the period's debits and credits on 211 (cost) and credits and debits on 214 (depreciation), whatever the entry (a purchase, a disposal, a correction).`,
  kind: 'period',
  columns: MOVEMENT,
  columnLabels: {
    periodOpening: L('Số dư đầu năm', 'Opening balance'),
    increase: L('Tăng trong năm', 'Increases'),
    decrease: L('Giảm trong năm', 'Decreases'),
    periodClosing: L('Số dư cuối năm', 'Closing balance'),
  },
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  coverage: { rootTypes: [], underRead: true },
  appliesTo: TT133_APPLIES,
  lines: [
    heading(
      'A',
      'A. TSCĐ hữu hình',
      'A. Tangible fixed assets',
      'Section heading.',
      0
    ),
    acc('A1', '- Nguyên giá', '- Cost', [byCol(['2111'])]),
    acc('A2', '- Giá trị hao mòn lũy kế', '- Accumulated depreciation', [
      byCol(['2141'], 'credit'),
    ]),
    sum('A3', '- Giá trị còn lại', '- Net book value', 'A1 - A2', {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
    heading(
      'B',
      'B. TSCĐ vô hình',
      'B. Intangible fixed assets',
      'Section heading.',
      0
    ),
    acc('B1', '- Nguyên giá', '- Cost', [byCol(['2113'])]),
    acc('B2', '- Giá trị hao mòn lũy kế', '- Accumulated amortisation', [
      byCol(['2143'], 'credit'),
    ]),
    sum('B3', '- Giá trị còn lại', '- Net book value', 'B1 - B2', {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
    heading(
      'C',
      'C. TSCĐ thuê tài chính',
      'C. Finance-leased fixed assets',
      'Section heading.',
      0
    ),
    acc('C1', '- Nguyên giá', '- Cost', [byCol(['2112'])]),
    acc('C2', '- Giá trị hao mòn lũy kế', '- Accumulated depreciation', [
      byCol(['2142'], 'credit'),
    ]),
    sum('C3', '- Giá trị còn lại', '- Net book value', 'C1 - C2', {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
    {
      ...sum(
        'KNG',
        'Kiểm tra: nguyên giá A + B + C',
        'Check: cost A + B + C',
        'A1 + B1 + C1'
      ),
      checkOnly: true,
    },
    {
      ...acc('K211', 'Kiểm tra: TK 211', 'Check: account 211', [
        byCol(['211']),
      ]),
      checkOnly: true,
    },
    {
      ...sum(
        'KHM',
        'Kiểm tra: hao mòn A + B + C',
        'Check: depreciation A + B + C',
        'A2 + B2 + C2'
      ),
      checkOnly: true,
    },
    {
      ...acc(
        'K214',
        'Kiểm tra: TK 214 (trừ 2147)',
        'Check: account 214 (not 2147)',
        [byCol(['214'], 'credit', { exclude: ['2147'] })]
      ),
      checkOnly: true,
    },
  ],
  checks: [
    {
      id: 'cost-equals-211',
      label: L('Nguyên giá A + B + C = TK 211', 'Cost A + B + C = account 211'),
      lines: ['KNG', 'K211'],
    },
    {
      id: 'depreciation-equals-214',
      label: L(
        'Hao mòn A + B + C = TK 214 (trừ 2147)',
        'Depreciation A + B + C = account 214 (not 2147)'
      ),
      lines: ['KHM', 'K214'],
    },
  ],
};

/* Task vn10 (#108): the other tables of V the books fill. */

const PLEDGED =
  'Pacioli does not record what is pledged or mortgaged: for the accountant.';
/** A position table of the notes: the end and the beginning of the year. */
const positionNote = (
  no: string,
  local: string,
  en: string,
  statusNote: string,
  lines: FormLine[],
  checks: FormDefinition['checks'] = []
): FormDefinition => ({
  ...VN_B09_DNN_V03,
  id: `VN-B09-DNN-V${no.padStart(2, '0')}`,
  name: L(
    `Thuyết minh BCTC (B09-DNN) V.${no}: ${local}`,
    `Notes (B09-DNN) V.${no}: ${en}`
  ),
  statusNote: `${B09_NOTE} V.${no}: ${statusNote}`,
  loansMade: undefined,
  lines,
  checks,
});
/** The table's total and its accounts' balance, which must be equal. */
const ownCheck = (
  id: string,
  total: string,
  code: string,
  accounts: string,
  terms: AccountTerm[],
  accountsEn = accounts
) => ({
  line: {
    ...acc(
      code,
      `Kiểm tra: TK ${accounts}`,
      `Check: account ${accountsEn}`,
      terms
    ),
    checkOnly: true,
  },
  check: {
    id,
    label: L(`Cộng = TK ${accounts}`, `Total = account ${accountsEn}`),
    lines: [total, code] as [string, string],
  },
});

const V01 = ownCheck('cash-equals-11', '1T', 'K11', '11x', [net(['11'])]);
/** B09-DNN V.1, Tiền và tương đương tiền (as B01b-DNN's 110). */
export const VN_B09_DNN_V01 = positionNote(
  '1',
  'Tiền và tương đương tiền',
  'cash and cash equivalents',
  'cash equivalents are for the accountant: Pacioli keeps no term on a deposit, so they are in V.2 b).',
  [
    acc('1a', '- Tiền mặt', '- Cash on hand', [net(['111'])]),
    acc(
      '1b',
      '- Tiền gửi ngân hàng không kỳ hạn',
      '- Demand deposits at banks',
      [net(['112'])]
    ),
    heading(
      '1c',
      '- Tương đương tiền',
      '- Cash equivalents',
      'Pacioli does not tell a deposit of up to 3 months from a longer one: both are in account 128 (V.2 b).',
      2
    ),
    sum('1T', 'Cộng', 'Total', '1a + 1b', { level: 0, top: true }),
    V01.line,
  ],
  [V01.check]
);

const V02B = ownCheck('held-to-maturity-equals-128', '2b', 'K128', '128', [
  { ...net(['128']), exclude: [LOANS_MADE_CODE] },
]);
const V02C = ownCheck(
  'investment-provisions-equal-229',
  '2c',
  'K229',
  '229 (trừ 2293 và 2294)',
  [{ ...net(['229'], -1), exclude: ['2293', '2294'] }],
  '229 (except 2293 and 2294)'
);
const INSIDE_121 =
  'The chart has no sub-account for it: 121 holds shares, bonds and other securities together.';
/** B09-DNN V.2, Các khoản đầu tư tài chính (B01b-DNN's 121–123, 251–253). */
const V02_TABLE = positionNote(
  '2',
  'Các khoản đầu tư tài chính',
  'financial investments',
  `a)'s total and the line for investments in other entities (228) are Pacioli's own: the printed form has neither. Ask your accountant how to show them. Loans made that are kept in 1288 are included in b), because Pacioli can't tell them from the other balances there. The circular shows them under V.3 c), "Phải thu về cho vay": your accountant moves them. ${LOANS_MADE_HOW} Provisions are shown as positive amounts.`,
  [
    {
      ...acc(
        '2a',
        'a) Chứng khoán kinh doanh (số tổng do Pacioli thêm)',
        'a) Trading securities (a total Pacioli adds)',
        [net(['121'])],
        1
      ),
      top: true,
    },
    heading('2a1', '- Tổng giá trị cổ phiếu', '- Shares', INSIDE_121, 2),
    heading('2a2', '- Tổng giá trị trái phiếu', '- Bonds', INSIDE_121, 2),
    heading(
      '2a3',
      '- Các loại chứng khoán khác',
      '- Other securities',
      INSIDE_121,
      2
    ),
    sum(
      '2b',
      'b) Đầu tư nắm giữ đến ngày đáo hạn',
      'b) Held-to-maturity investments',
      '2b1 + 2b2',
      { top: true }
    ),
    acc('2b1', '- Tiền gửi có kỳ hạn', '- Term deposits', [net(['1281'])]),
    acc(
      '2b2',
      '- Các khoản đầu tư khác nắm giữ đến ngày đáo hạn',
      '- Other held-to-maturity investments',
      [{ ...net(['1288']), exclude: [LOANS_MADE_CODE] }]
    ),
    {
      ...acc(
        '2k',
        'Đầu tư góp vốn vào đơn vị khác (dòng do Pacioli thêm; mẫu in không có, hãy hỏi kế toán)',
        'Investments in other entities (a line Pacioli adds; the printed form has none, so ask your accountant)',
        [net(['228'])],
        1
      ),
      top: true,
      onlyWithBalance: true,
    },
    sum(
      '2c',
      'c) Dự phòng tổn thất đầu tư tài chính',
      'c) Provisions for investment losses',
      '2c1 + 2c2',
      { top: true }
    ),
    acc(
      '2c1',
      '- Dự phòng giảm giá chứng khoán kinh doanh',
      '- Provision for trading securities',
      [net(['2291'], -1)]
    ),
    acc(
      '2c2',
      '- Dự phòng tổn thất đầu tư vào đơn vị khác',
      '- Provision for investments in other entities',
      [net(['2292'], -1)]
    ),
    V02B.line,
    V02C.line,
  ],
  [V02B.check, V02C.check]
);
export const VN_B09_DNN_V02: FormDefinition = {
  ...V02_TABLE,
  loansMade: VN_B09_DNN_V03.loansMade,
};

const V04 = ownCheck('inventories-equal-15', '4T', 'K15', '15x', [net(['15'])]);
/** B09-DNN V.4, Hàng tồn kho (B01b-DNN's 141, before the provision). */
export const VN_B09_DNN_V04 = positionNote(
  '4',
  'Hàng tồn kho',
  'inventories',
  'at cost, before the provision (2294, B01b-DNN line 142); slow or damaged stock, pledged stock and the two reasons are for the accountant.',
  [
    acc('4a', '- Hàng đang đi trên đường', '- Goods in transit', [
      net(['151']),
    ]),
    acc('4b', '- Nguyên liệu, vật liệu', '- Raw materials', [net(['152'])]),
    acc('4c', '- Công cụ, dụng cụ', '- Tools and supplies', [net(['153'])]),
    acc('4d', '- Chi phí sản xuất kinh doanh dở dang', '- Work in progress', [
      net(['154']),
    ]),
    acc('4e', '- Thành phẩm', '- Finished goods', [net(['155'])]),
    acc('4g', '- Hàng hóa', '- Merchandise', [net(['156'])]),
    acc('4h', '- Hàng gửi đi bán', '- Goods on consignment', [net(['157'])]),
    sum('4T', 'Cộng', 'Total', '4a + 4b + 4c + 4d + 4e + 4g + 4h', {
      level: 0,
      top: true,
    }),
    heading(
      '4m1',
      'Trong đó: - Giá trị hàng tồn kho ứ đọng, kém, mất phẩm chất không có khả năng tiêu thụ',
      'Of which: slow-moving, damaged or unsaleable stock',
      'Pacioli does not judge the condition of stock: for the accountant.',
      2
    ),
    heading(
      '4m2',
      '- Giá trị hàng tồn kho dùng để thế chấp, cầm cố bảo đảm các khoản nợ phải trả',
      '- Stock pledged as security for liabilities',
      PLEDGED,
      2
    ),
    heading(
      '4m3',
      '- Nguyên nhân và hướng xử lý đối với hàng tồn kho ứ đọng, kém, mất phẩm chất',
      '- Why stock is slow-moving or damaged, and what will be done',
      NARRATIVE,
      2
    ),
    heading(
      '4m4',
      '- Lý do dẫn đến việc trích lập thêm hoặc hoàn nhập dự phòng giảm giá hàng tồn kho',
      '- Why the provision for stock was raised or reversed',
      NARRATIVE,
      2
    ),
    V04.line,
  ],
  [V04.check]
);

const INSIDE_217 =
  'The chart has no sub-account for it: 217 holds property that is let and property held to gain value together.';
const NO_IMPAIRMENT =
  'Pacioli does not measure a fall in value of property: for the accountant.';
/**
 * B09-DNN V.6, Tăng, giảm bất động sản đầu tư: 217's and 2147's movements
 * (B01b-DNN's 231 and 232). No check: each line is one whole account.
 */
export const VN_B09_DNN_V06: FormDefinition = {
  ...VN_B09_DNN_V05,
  id: 'VN-B09-DNN-V06',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.6: Tăng, giảm bất động sản đầu tư',
    'Notes (B09-DNN) V.6: investment property movements'
  ),
  statusNote: `${B09_NOTE} V.6: the first three lines, all investment property together, are Pacioli's own: the printed form has only a) and b), which the accountant splits. Increases and decreases are the period's debits and credits on 217 (cost) and credits and debits on 2147 (depreciation).`,
  columnLabels: {
    periodOpening: L('Số đầu năm', 'Opening balance'),
    increase: L('Tăng trong năm', 'Increases'),
    decrease: L('Giảm trong năm', 'Decreases'),
    periodClosing: L('Số cuối năm', 'Closing balance'),
  },
  lines: [
    heading(
      '6',
      'Tất cả bất động sản đầu tư (dòng do Pacioli thêm)',
      'All investment property (lines Pacioli adds)',
      'Section heading.'
    ),
    acc('6.1', '- Nguyên giá', '- Cost', [byCol(['217'])]),
    acc('6.2', '- Giá trị hao mòn lũy kế', '- Accumulated depreciation', [
      byCol(['2147'], 'credit'),
    ]),
    sum('6.3', '- Giá trị còn lại', '- Net book value', '6.1 - 6.2', {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
    heading(
      '6a',
      'a) Bất động sản đầu tư cho thuê',
      'a) Property that is let',
      'Section heading.'
    ),
    heading('6a1', '- Nguyên giá', '- Cost', INSIDE_217, 2),
    heading(
      '6a2',
      '- Giá trị hao mòn lũy kế',
      '- Accumulated depreciation',
      INSIDE_217,
      2
    ),
    heading('6a3', '- Giá trị còn lại', '- Net book value', INSIDE_217, 2),
    heading(
      '6b',
      'b) Bất động sản đầu tư nắm giữ chờ tăng giá',
      'b) Property held to gain value',
      'Section heading.'
    ),
    heading('6b1', '- Nguyên giá', '- Cost', INSIDE_217, 2),
    heading(
      '6b2',
      '- Giá trị hao mòn lũy kế của BĐSĐT cho thuê/TSCĐ chuyển sang BĐSĐT nắm giữ chờ tăng giá',
      '- Accumulated depreciation of let property or fixed assets that became property held to gain value',
      INSIDE_217,
      2
    ),
    heading(
      '6b3',
      '- Tổn thất do suy giảm giá trị',
      '- Impairment',
      NO_IMPAIRMENT,
      2
    ),
    heading('6b4', '- Giá trị còn lại', '- Net book value', INSIDE_217, 2),
    heading(
      '6c',
      '- Giá trị còn lại cuối kỳ của BĐSĐT dùng để thế chấp, cầm cố đảm bảo khoản vay',
      '- Net book value of property pledged for loans',
      PLEDGED,
      2
    ),
    heading(
      '6d',
      '- Nguyên giá BĐSĐT đã khấu hao hết nhưng vẫn cho thuê hoặc nắm giữ chờ tăng giá',
      '- Cost of fully depreciated property still let or held',
      'Pacioli does not list fully depreciated property here: for the accountant, from the asset register.',
      2
    ),
    heading(
      '6e',
      '- Thuyết minh số liệu và giải trình khác',
      '- Other explanations',
      NARRATIVE,
      2
    ),
  ],
  checks: [],
};

const V07 = ownCheck('construction-equals-241', '7T', 'K241', '241', [
  net(['241']),
]);
/** B09-DNN V.7, Xây dựng cơ bản dở dang (B01b-DNN's 240). */
export const VN_B09_DNN_V07 = positionNote(
  '7',
  'Xây dựng cơ bản dở dang',
  'construction in progress',
  "by 241's sub-accounts.",
  [
    acc('7a', '- Mua sắm', '- Purchases', [net(['2411'])]),
    acc('7b', '- XDCB', '- Construction', [net(['2412'])]),
    acc('7c', '- Sửa chữa lớn TSCĐ', '- Major repairs of fixed assets', [
      net(['2413']),
    ]),
    sum('7T', 'Cộng', 'Total', '7a + 7b + 7c', { level: 0, top: true }),
    V07.line,
  ],
  [V07.check]
);

/**
 * B09-DNN V.8, Tài sản khác (B01b-DNN's 151 + 152, and 260, which is always
 * empty). No check: each line is whole accounts.
 */
export const VN_B09_DNN_V08 = positionNote(
  '8',
  'Tài sản khác',
  'other assets',
  'prepaid expenses (242) are not split into short and long term: Pacioli keeps no due dates. What the State owes is deductible VAT (133) and taxes paid over (333, by account).',
  [
    {
      ...acc('8a', '- Chi phí trả trước', '- Prepaid expenses', [net(['242'])]),
      top: true,
    },
    {
      ...acc(
        '8b',
        '- Các khoản phải thu của Nhà nước',
        '- Receivables from the State',
        [net(['133']), side(['333'], 'debit')]
      ),
      top: true,
    },
  ]
);

const V12 = ownCheck('provisions-equal-352', '12T', 'K352', '352', [
  net(['352'], -1),
]);
/** B09-DNN V.12, Dự phòng phải trả (B01b-DNN's 417). */
export const VN_B09_DNN_V12 = positionNote(
  '12',
  'Dự phòng phải trả',
  'provisions',
  "by 352's sub-accounts.",
  [
    acc(
      '12a',
      '- Dự phòng bảo hành sản phẩm hàng hóa',
      '- Product warranties',
      [net(['3521'], -1)]
    ),
    acc(
      '12b',
      '- Dự phòng bảo hành công trình xây dựng',
      '- Construction warranties',
      [net(['3522'], -1)]
    ),
    acc('12c', '- Dự phòng phải trả khác', '- Other provisions', [
      net(['3524'], -1),
    ]),
    sum('12T', 'Cộng', 'Total', '12a + 12b + 12c', { level: 0, top: true }),
    V12.line,
  ],
  [V12.check]
);

/** B09-DNN V.9, Các khoản phải trả (as B01b-DNN's 411, 412, 415). */
export const VN_B09_DNN_V09: FormDefinition = {
  ...VN_B09_DNN_V03,
  id: 'VN-B09-DNN-V09',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.9: Các khoản phải trả',
    'Notes (B09-DNN) V.9: payables'
  ),
  statusNote: `${B09_NOTE} V.9: no line for related parties (those marked for tax are not read here) or overdue debts (Pacioli does not know them); c) is the total of other payables, not its sub-items.`,
  lines: [
    acc('9a', 'a) Phải trả người bán', 'a) Payables to suppliers', [
      side(['331'], 'credit', true),
    ]),
    heading(
      '9a1',
      '- Trong đó: Phải trả các bên liên quan',
      '- Of which: related parties',
      RELATED,
      3
    ),
    acc('9b', 'b) Người mua trả tiền trước', 'b) Advances from customers', [
      side(['131'], 'credit', true),
    ]),
    acc('9c', 'c) Phải trả khác', 'c) Other payables', [
      net(['335', '3368'], -1),
      side(['338'], 'credit'),
      side(['1388'], 'credit'),
    ]),
    heading(
      '9d',
      'd) Nợ quá hạn chưa thanh toán',
      'd) Overdue debts',
      'Pacioli does not classify payables as overdue here: for the accountant (get_aged_payables lists them).'
    ),
    sum('9T', 'Cộng', 'Total', '9a + 9b + 9c', { level: 0, top: true }),
  ],
};

/** B09-DNN V.10, Thuế và các khoản phải nộp nhà nước: 333 by tax. */
const tax = (code: string, local: string, en: string): FormLine =>
  acc(`10.${code}`, local, en, [byCol([code], 'credit')]);
export const VN_B09_DNN_V10: FormDefinition = {
  ...VN_B09_DNN_V05,
  id: 'VN-B09-DNN-V10',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.10: Thuế và các khoản phải nộp nhà nước',
    'Notes (B09-DNN) V.10: taxes payable to the State'
  ),
  statusNote: `${B09_NOTE} V.10: "payable in the year" is the year's credits on each 333 account and "paid" its debits, so VAT offset against input VAT (133) counts as paid; a balance owed by the State is negative.`,
  columnLabels: {
    periodOpening: L('Đầu năm', 'Beginning of year'),
    increase: L('Số phải nộp trong năm', 'Payable in the year'),
    decrease: L('Số đã thực nộp trong năm', 'Paid in the year'),
    periodClosing: L('Cuối năm', 'End of year'),
  },
  csvHeaders: { label: 'Chỉ tiêu', code: 'TK', note: 'Ghi chú' },
  lines: [
    tax('3331', '- Thuế giá trị gia tăng', '- VAT'),
    tax('3332', '- Thuế tiêu thụ đặc biệt', '- Special consumption tax'),
    tax('3333', '- Thuế xuất, nhập khẩu', '- Import and export duties'),
    tax('3334', '- Thuế thu nhập doanh nghiệp', '- Corporate income tax'),
    tax('3335', '- Thuế thu nhập cá nhân', '- Personal income tax'),
    tax('3336', '- Thuế tài nguyên', '- Natural resources tax'),
    tax('3337', '- Thuế nhà đất, tiền thuê đất', '- Land tax and land rent'),
    tax(
      '3338',
      '- Thuế bảo vệ môi trường và các loại thuế khác',
      '- Environmental protection and other taxes'
    ),
    tax(
      '3339',
      '- Phí, lệ phí và các khoản phải nộp khác',
      '- Fees, charges and other amounts'
    ),
    sum(
      '10T',
      'Cộng',
      'Total',
      '10.3331 + 10.3332 + 10.3333 + 10.3334 + 10.3335 + 10.3336 + 10.3337 + 10.3338 + 10.3339',
      { level: 0, top: true }
    ),
    {
      ...acc('K333', 'Kiểm tra: TK 333', 'Check: account 333', [
        byCol(['333'], 'credit'),
      ]),
      checkOnly: true,
    },
  ],
  checks: [
    {
      id: 'taxes-equal-333',
      label: L('Cộng = TK 333', 'Total = account 333'),
      lines: ['10T', 'K333'],
    },
  ],
};

/** B09-DNN V.11, Vay và nợ thuê tài chính: 341. */
export const VN_B09_DNN_V11: FormDefinition = {
  ...VN_B09_DNN_V05,
  id: 'VN-B09-DNN-V11',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.11: Vay và nợ thuê tài chính',
    'Notes (B09-DNN) V.11: borrowings and finance lease liabilities'
  ),
  statusNote: `${B09_NOTE} V.11: Pacioli keeps no term on a loan, so every loan (3411) is on a) and b) is empty; no line for related parties.`,
  columns: ['periodClosing', 'increase', 'decrease', 'periodOpening'],
  columnLabels: {
    periodClosing: L('Cuối năm', 'End of year'),
    increase: L('Trong năm: Tăng', 'In the year: increases'),
    decrease: L('Trong năm: Giảm', 'In the year: decreases'),
    periodOpening: L('Đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'Chỉ tiêu', code: 'Mã', note: 'Ghi chú' },
  lines: [
    acc('11a', 'a) Vay ngắn hạn', 'a) Short-term borrowings', [
      byCol(['3411'], 'credit'),
    ]),
    {
      ...longTerm('11b', 'b) Vay dài hạn', 'b) Long-term borrowings'),
      fill: fillFor(NO_TERM),
      level: 1,
    },
    acc('11c', 'c) Nợ gốc thuê tài chính', 'c) Finance lease principal', [
      byCol(['3412'], 'credit'),
    ]),
    sum('11T', 'Cộng', 'Total', '11a + 11b + 11c', { level: 0, top: true }),
    {
      ...acc('K341', 'Kiểm tra: TK 341', 'Check: account 341', [
        byCol(['341'], 'credit'),
      ]),
      checkOnly: true,
    },
  ],
  checks: [
    {
      id: 'borrowings-equal-341',
      label: L('Cộng = TK 341', 'Total = account 341'),
      lines: ['11T', 'K341'],
    },
  ],
};

/**
 * B09-DNN V.13 a), Bảng đối chiếu biến động của vốn chủ sở hữu: the equity
 * accounts' movements, printed with the components across (transposed).
 * Without closing entries: the year's profit is one increase (or a loss
 * one decrease) of column 6, from the income and expense accounts netted
 * (groupNet), rather than the transfer through 911.
 */
export const VN_B09_DNN_V13: FormDefinition = {
  ...VN_B09_DNN_V05,
  id: 'VN-B09-DNN-V13',
  name: L(
    'Thuyết minh BCTC (B09-DNN) V.13: Bảng đối chiếu biến động của vốn chủ sở hữu',
    "Notes (B09-DNN) V.13: reconciliation of owners' equity"
  ),
  statusNote: `${B09_NOTE} V.13: increases and decreases are the year's credits and debits on each equity account, closing entries left out; the year's profit (or loss) is one figure in column 6. A transfer between 4211 and 4212 shows as both an increase and a decrease of column 6.`,
  columnLabels: {
    periodOpening: L('Số dư đầu năm', 'Opening balance'),
    increase: L('Tăng vốn trong năm', 'Increases in the year'),
    decrease: L('Giảm vốn trong năm', 'Decreases in the year'),
    periodClosing: L('Số dư cuối năm', 'Closing balance'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'Nội dung', code: 'Mã', note: 'Ghi chú' },
  layout: 'transposed',
  lines: [
    acc(
      '1',
      'Vốn góp của chủ sở hữu',
      "Owners' contributed capital",
      [byCol(['4111'], 'credit')],
      1
    ),
    acc(
      '2',
      'Thặng dư vốn cổ phần',
      'Share premium',
      [byCol(['4112'], 'credit')],
      1
    ),
    acc(
      '3',
      'Vốn khác của chủ sở hữu',
      "Other owners' capital",
      [byCol(['4118'], 'credit')],
      1
    ),
    acc('4', 'Cổ phiếu quỹ', 'Treasury shares', [byCol(['419'], 'credit')], 1),
    acc(
      '5',
      'Chênh lệch tỷ giá',
      'Exchange differences',
      [byCol(['413'], 'credit')],
      1
    ),
    acc(
      '6',
      'LNST chưa phân phối và các quỹ',
      'Undistributed profit after tax and funds',
      [
        byCol(['421', '418'], 'credit'),
        byCol(['911'], 'credit', { groupNet: true }),
        {
          rootTypes: ['Income', 'Expense'],
          measure: 'byColumn',
          side: 'net',
          nature: 'credit',
          groupNet: true,
        },
      ],
      1
    ),
    sum('7', 'Cộng', 'Total', '1 + 2 + 3 + 4 + 5 + 6', { level: 0, top: true }),
  ],
  checks: [],
};

/** B09-DNN VI, the income statement's notes (as B02-DNN's lines). */
const credits = (prefixes: string[]): AccountTerm => ({
  prefixes,
  measure: 'creditMovement',
  side: 'net',
});
export const VN_B09_DNN_VI: FormDefinition = {
  ...VN_B02_DNN,
  id: 'VN-B09-DNN-VI',
  name: L(
    'Thuyết minh BCTC (B09-DNN) VI: Thông tin bổ sung cho Báo cáo kết quả hoạt động kinh doanh',
    'Notes (B09-DNN) VI: notes to the income statement'
  ),
  basis: B09_BASIS,
  statusNote: `${B09_NOTE} VI: from the accounts as B02-DNN reads them (closing entries left out). TT133 has no accounts for the sub-items of deductions, cost of sales, financial income and expense, or other income and expense, so those are their totals; interest is not separated.`,
  csvHeaders: { label: 'Chỉ tiêu', code: 'Mã', note: 'Ghi chú' },
  coverage: { rootTypes: [], underRead: true },
  lines: [
    acc('1.1', '- Doanh thu bán hàng hóa', '- Sales of goods', [
      credits(['5111']),
    ]),
    acc('1.2', '- Doanh thu bán thành phẩm', '- Sales of finished products', [
      credits(['5112']),
    ]),
    acc('1.3', '- Doanh thu cung cấp dịch vụ', '- Services', [
      credits(['5113']),
    ]),
    acc('1.4', '- Doanh thu khác', '- Other revenue', [credits(['5118'])]),
    sum(
      '1',
      '1. Tổng doanh thu bán hàng và cung cấp dịch vụ',
      '1. Total revenue from sales and services',
      '1.1 + 1.2 + 1.3 + 1.4',
      { top: true }
    ),
    heading(
      '1b',
      '- Doanh thu từ các bên liên quan',
      '- Revenue from related parties',
      RELATED,
      2
    ),
    {
      ...acc(
        '2',
        '2. Các khoản giảm trừ doanh thu',
        '2. Revenue deductions',
        [{ prefixes: ['511'], measure: 'debitMovement', side: 'net' }],
        1
      ),
      top: true,
    },
    heading(
      '2.1',
      '- Chiết khấu thương mại; giảm giá hàng bán; hàng bán bị trả lại',
      '- Trade discounts; allowances; returns',
      'TT133 has no account per kind of deduction: they are one figure (2), as B02-DNN line 02.',
      2
    ),
    {
      ...acc(
        '3',
        '3. Giá vốn hàng bán',
        '3. Cost of goods sold',
        [moved(['632'])],
        1
      ),
      top: true,
    },
    {
      ...acc(
        '4',
        '4. Doanh thu hoạt động tài chính',
        '4. Financial income',
        [moved(['515'], -1)],
        1
      ),
      top: true,
    },
    {
      ...acc(
        '5',
        '5. Chi phí tài chính',
        '5. Financial expenses',
        [moved(['635'])],
        1
      ),
      top: true,
    },
    {
      ...heading('5.1', '- Lãi tiền vay', '- Interest', INTEREST, 2),
      interest: 'expense',
    },
    acc(
      '6.1',
      'a) Các khoản chi phí quản lý doanh nghiệp phát sinh trong kỳ',
      'a) Administration expenses',
      [moved(['6422'])]
    ),
    acc(
      '6.2',
      'b) Các khoản chi phí bán hàng phát sinh trong kỳ',
      'b) Selling expenses',
      [moved(['6421'])]
    ),
    sum(
      '6',
      '6. Chi phí quản lý kinh doanh',
      '6. Business administration expenses',
      '6.1 + 6.2',
      { top: true }
    ),
    {
      ...acc(
        '7',
        '7. Thu nhập khác',
        '7. Other income',
        [moved(['711'], -1)],
        1
      ),
      top: true,
    },
    {
      ...acc('8', '8. Chi phí khác', '8. Other expenses', [moved(['811'])], 1),
      top: true,
    },
    {
      ...acc(
        '9',
        '9. Chi phí thuế thu nhập doanh nghiệp hiện hành',
        '9. Current corporate income tax expense',
        [moved(['821'])],
        1
      ),
      top: true,
    },
    {
      ...acc(
        'K01',
        'Kiểm tra: B02-DNN mã số 01 (TK 511)',
        'Check: B02-DNN line 01 (account 511)',
        [credits(['511'])]
      ),
      checkOnly: true,
    },
    {
      ...acc(
        'K24',
        'Kiểm tra: B02-DNN mã số 24 (TK 642)',
        'Check: B02-DNN line 24 (account 642)',
        [moved(['642'])]
      ),
      checkOnly: true,
    },
  ],
  checks: [
    {
      id: 'revenue-equals-b02',
      label: L(
        'Tổng doanh thu (1) = B02-DNN mã số 01',
        'Total revenue (1) = B02-DNN line 01'
      ),
      lines: ['1', 'K01'],
    },
    {
      id: 'administration-equals-b02',
      label: L(
        'Chi phí quản lý kinh doanh (6) = B02-DNN mã số 24',
        'Business administration expenses (6) = B02-DNN line 24'
      ),
      lines: ['6', 'K24'],
    },
  ],
};
