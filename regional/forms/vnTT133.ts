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
