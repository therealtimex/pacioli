/**
 * Pacioli (#110, core2 r125): Circular 99's notes to the financial
 * statements, B09-DN (Thông tư 99/2025/TT-BTC, Phụ lục IV, Mẫu số B09-DN),
 * as previews, in the way of B09-DNN (vnTT133.ts, r121).
 *
 * The sections and tables were read on Appendix IV's printed form (the PDF
 * a private legal host, expertis.vn, reproduces) and the method text (mục
 * 2, phần E, 4.1–4.9). The printed form goes from V to VII: it has no
 * section VI, and Pacioli keeps its numbering.
 *
 * Pacioli fills the tables the books can: V.1 cash, V.3 receivables from
 * customers, V.9–V.11 and V.13 fixed asset and investment property
 * movements, V.16 borrowings, V.17 payables to suppliers, V.19 taxes, V.27
 * a) owners' equity, and VII's income statement details. The other tables of
 * V are in vnTT99Tables.ts. VN-B09-DN itself lists every section: the
 * narrative ones are headings for the accountant to write.
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';
import { fillFor } from './fill';
import { INTEREST_99, NO_TERM, TT99_APPLIES, TT99_NOTE } from './vnTT99';

export const L = (local: string, en: string) => ({ local, en });

const B09_BASIS =
  'Thông tư 99/2025/TT-BTC, Điều 17 và Phụ lục IV, Mẫu số B09-DN (doanh nghiệp đáp ứng giả định hoạt động liên tục)';
export const B09_NOTE = `${TT99_NOTE} B09-DN: the tables' layout was read on the printed form's PDF on the same host; the review should check every table against the Ministry's form.`;

export const net = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'balance',
  side: 'net',
  sign,
});
export const side = (
  prefixes: string[],
  s: 'debit' | 'credit',
  byParty = false
): AccountTerm => ({ prefixes, measure: 'balance', side: s, byParty });
const moved = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'movement',
  side: 'net',
  sign,
});
const credits = (prefixes: string[]): AccountTerm => ({
  prefixes,
  measure: 'creditMovement',
  side: 'net',
});
/** A movement table's term: what the column asks, in the account's nature. */
export const byCol = (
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
export const acc = (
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
export const sum = (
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
/** A line Pacioli leaves empty, with the reason (memo: not a figure). */
export const heading = (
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
export const check = (line: FormLine): FormLine => ({
  ...line,
  checkOnly: true,
});

export const NARRATIVE =
  'Thuyết minh bằng lời, do kế toán viết. Narrative: for the accountant to write; Pacioli does not fill it.';
const NOT_YET =
  'Bảng này Pacioli chưa lập. A table Pacioli does not fill yet: for the accountant.';
const filledBy = (id: string) =>
  `Pacioli lập bảng này: ${id} (get_statutory_form). Pacioli fills this table: ${id}.`;
export const RELATED =
  'Pacioli knows only the related parties marked for tax, and does not read them here: for the accountant.';
const TEN_PERCENT =
  'The detail of each party holding 10% or more of the total is for the accountant: Pacioli gives the total (get_aged_receivables and get_aged_payables list the parties).';
export const SECTION = 'Section heading.';
export const RESTRICTED_CASH =
  'Pacioli does not tell restricted cash from the rest, so it is in V.1; the circular shows it in V.15 (B01-DN 165): for the accountant to move.';

export const POSITION: Pick<
  FormDefinition,
  'kind' | 'columns' | 'columnLabels' | 'coverage' | 'appliesTo' | 'basis'
> = {
  basis: B09_BASIS,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Cuối năm', 'End of year'),
    opening: L('Đầu năm', 'Beginning of year'),
  },
  coverage: { rootTypes: [], underRead: true },
  appliesTo: TT99_APPLIES,
};
export const MOVEMENT: Pick<
  FormDefinition,
  'kind' | 'columns' | 'columnLabels' | 'coverage' | 'appliesTo' | 'basis'
> = {
  basis: B09_BASIS,
  kind: 'period',
  columns: ['periodOpening', 'increase', 'decrease', 'periodClosing'],
  columnLabels: {
    periodOpening: L('Số dư đầu năm', 'Opening balance'),
    increase: L('Tăng trong năm', 'Increases'),
    decrease: L('Giảm trong năm', 'Decreases'),
    periodClosing: L('Số dư cuối năm', 'Closing balance'),
  },
  coverage: { rootTypes: [], underRead: true },
  appliesTo: TT99_APPLIES,
};

/* ------------------------------------------------------------------ */
/* VN-B09-DN, the outline                                              */
/* ------------------------------------------------------------------ */

/** V's items: [number, Vietnamese, English, what Pacioli does]. */
const V_ITEMS: [number, string, string, string][] = [
  [
    1,
    'Tiền và các khoản tương đương tiền',
    'Cash and cash equivalents',
    filledBy('VN-B09-DN-V01'),
  ],
  [
    2,
    'Các khoản đầu tư tài chính',
    'Financial investments',
    filledBy('VN-B09-DN-V02'),
  ],
  [
    3,
    'Phải thu của khách hàng',
    'Receivables from customers',
    filledBy('VN-B09-DN-V03'),
  ],
  [4, 'Phải thu khác', 'Other receivables', filledBy('VN-B09-DN-V04')],
  [
    5,
    'Tài sản thiếu chờ xử lý',
    'Shortages awaiting resolution',
    filledBy('VN-B09-DN-V04'),
  ],
  [
    6,
    'Nợ xấu',
    'Bad debts',
    'Pacioli does not classify debts as bad (overdue and doubtful): for the accountant.',
  ],
  [7, 'Hàng tồn kho', 'Inventories', filledBy('VN-B09-DN-V07')],
  [
    8,
    'Tài sản dở dang dài hạn',
    'Long-term assets in progress',
    filledBy('VN-B09-DN-V07'),
  ],
  [
    9,
    'Tăng, giảm tài sản cố định hữu hình',
    'Tangible fixed asset movements',
    filledBy('VN-B09-DN-V09'),
  ],
  [
    10,
    'Tăng, giảm tài sản cố định vô hình',
    'Intangible fixed asset movements',
    filledBy('VN-B09-DN-V09'),
  ],
  [
    11,
    'Tăng, giảm tài sản cố định thuê tài chính',
    'Finance-leased fixed asset movements',
    filledBy('VN-B09-DN-V09'),
  ],
  [12, 'Tài sản sinh học', 'Biological assets', filledBy('VN-B09-DN-V12')],
  [
    13,
    'Tăng, giảm bất động sản đầu tư',
    'Investment property movements',
    filledBy('VN-B09-DN-V09'),
  ],
  [14, 'Chi phí chờ phân bổ', 'Prepaid expenses', filledBy('VN-B09-DN-V14')],
  [15, 'Tài sản khác', 'Other assets', filledBy('VN-B09-DN-V14')],
  [
    16,
    'Vay và nợ thuê tài chính',
    'Borrowings and finance lease liabilities',
    filledBy('VN-B09-DN-V16'),
  ],
  [
    17,
    'Phải trả người bán',
    'Payables to suppliers',
    filledBy('VN-B09-DN-V17'),
  ],
  [
    18,
    'Phải trả về cổ tức, lợi nhuận',
    'Dividends and profits payable',
    filledBy('VN-B09-DN-V18'),
  ],
  [
    19,
    'Thuế và các khoản phải nộp nhà nước',
    'Taxes payable to the State',
    filledBy('VN-B09-DN-V19'),
  ],
  [20, 'Chi phí phải trả', 'Accrued expenses', filledBy('VN-B09-DN-V18')],
  [21, 'Phải trả khác', 'Other payables', filledBy('VN-B09-DN-V18')],
  [22, 'Doanh thu chờ phân bổ', 'Unearned revenue', filledBy('VN-B09-DN-V18')],
  [23, 'Trái phiếu phát hành', 'Bonds issued', filledBy('VN-B09-DN-V23')],
  [
    24,
    'Cổ phiếu ưu đãi phân loại là nợ phải trả',
    'Preference shares classified as liabilities',
    NARRATIVE,
  ],
  [25, 'Dự phòng phải trả', 'Provisions', filledBy('VN-B09-DN-V25')],
  [
    26,
    'Tài sản thuế thu nhập hoãn lại và thuế thu nhập hoãn lại phải trả',
    'Deferred tax assets and liabilities',
    filledBy('VN-B09-DN-V23'),
  ],
  [
    27,
    'Vốn chủ sở hữu',
    "Owners' equity",
    `${filledBy(
      'VN-B09-DN-V27'
    )} Only a) (the reconciliation); b)–đ) are for the accountant.`,
  ],
  [
    28,
    'Chênh lệch đánh giá lại tài sản',
    'Asset revaluation differences',
    `${NARRATIVE} The balance (412) is in V.27: VN-B09-DN-V27.`,
  ],
  [29, 'Chênh lệch tỷ giá', 'Exchange differences', filledBy('VN-B09-DN-V29')],
  [
    30,
    'Các khoản mục ngoài Báo cáo tình hình tài chính',
    'Off-balance-sheet items',
    NARRATIVE,
  ],
  [
    31,
    'Phần giá trị các tài sản mà doanh nghiệp đang nắm giữ của các bên khác nhưng bị giới hạn sử dụng',
    "Other parties' assets the business holds with restricted use",
    NARRATIVE,
  ],
  [
    32,
    'Các thông tin khác doanh nghiệp thấy cần thuyết minh, giải trình thêm',
    'Other information',
    NARRATIVE,
  ],
];

/** V.12.2 is a table of movements, apart from V.12.1's balances. */
const GROWN_LIVESTOCK = heading(
  'V.12.2',
  '12.2. Súc vật cho sản phẩm định kỳ đã trưởng thành',
  '12.2. Grown livestock for recurring yields',
  filledBy('VN-B09-DN-V12B'),
  2
);

export const VN_B09_DN: FormDefinition = {
  ...POSITION,
  id: 'VN-B09-DN',
  country: 'Vietnam',
  name: L(
    'Bản thuyết minh Báo cáo tài chính (Mẫu số B09-DN)',
    'Notes to the financial statements (form B09-DN)'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} This is the notes' outline: each section says whether Pacioli fills it (and which form) or the accountant writes it. The printed form has no section VI (V is followed by VII).`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  csvHeaders: { label: 'Nội dung', code: 'Mục', note: 'Ghi chú' },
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
      'IV. Các chính sách kế toán, ước tính kế toán và các quy định pháp luật có liên quan áp dụng',
      'IV. Accounting policies, estimates and the law applied',
      NARRATIVE,
      0
    ),
    heading(
      'V',
      'V. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo tình hình tài chính',
      'V. Notes to the statement of financial position',
      SECTION,
      0
    ),
    ...V_ITEMS.flatMap(([n, vi, en, reason]) => [
      heading(`V.${n}`, `${n}. ${vi}`, `${n}. ${en}`, reason),
      ...(n === 12 ? [GROWN_LIVESTOCK] : []),
    ]),
    heading(
      'VII',
      'VII. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo kết quả hoạt động kinh doanh',
      'VII. Notes to the income statement',
      `${filledBy(
        'VN-B09-DN-VII'
      )} Except 4 (investment property sold) and 10 (costs by element).`,
      0
    ),
    heading(
      'VIII',
      'VIII. Thông tin bổ sung cho các khoản mục trình bày trong Báo cáo lưu chuyển tiền tệ',
      'VIII. Notes to the cash flow statement',
      NARRATIVE,
      0
    ),
    heading(
      'IX',
      'IX. Những thông tin khác',
      'IX. Other information',
      NARRATIVE,
      0
    ),
    heading(
      'X',
      'X. Những nội dung sửa đổi, bổ sung biểu mẫu, tên và nội dung các chỉ tiêu của Báo cáo tài chính',
      "X. Changes to the statements' forms, line names and content",
      NARRATIVE,
      0
    ),
  ],
};

/* ------------------------------------------------------------------ */
/* V.1, V.3, V.17: positions                                           */
/* ------------------------------------------------------------------ */

/** V.1, Tiền và các khoản tương đương tiền (as B01-DN's 110). */
export const VN_B09_DN_V01: FormDefinition = {
  ...POSITION,
  id: 'VN-B09-DN-V01',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.1: Tiền và các khoản tương đương tiền',
    'Notes (B09-DN) V.1: cash and cash equivalents'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.1: cash equivalents are empty, as B01-DN 112 (Pacioli does not tell a deposit of up to 3 months from other 128 deposits); the details by bank are for the accountant. Cash the company may not use freely is here too, and belongs in V.15 (B01-DN 165): your accountant moves it.`,
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  lines: [
    acc('1.1', '- Tiền mặt', '- Cash on hand', [net(['111'])]),
    acc('1.2', '- Tiền gửi không kỳ hạn', '- Demand deposits', [net(['112'])]),
    acc('1.3', '- Tiền đang chuyển', '- Cash in transit', [net(['113'])]),
    heading(
      '1.4',
      '- Tương đương tiền',
      '- Cash equivalents',
      'As B01-DN 112: Pacioli does not tell a deposit of up to 3 months from other 128 deposits (they are all on B01-DN 123).',
      2
    ),
    heading(
      '1.5',
      '- Trong đó: tiền bị hạn chế sử dụng, trình bày ở V.15 (dòng do Pacioli thêm)',
      '- Of which: restricted cash, which belongs in V.15 (a line Pacioli adds)',
      RESTRICTED_CASH,
      2
    ),
    sum('1T', 'Cộng', 'Total', '1.1 + 1.2 + 1.3', { level: 0, top: true }),
    check(
      acc('K110', 'Kiểm tra: B01-DN mã số 110', 'Check: B01-DN line 110', [
        net(['111', '112', '113']),
      ])
    ),
  ],
  checks: [
    {
      id: 'cash-equals-b01',
      label: L('Cộng = B01-DN mã số 110', 'Total = B01-DN line 110'),
      lines: ['1T', 'K110'],
    },
  ],
};

/** V.3, Phải thu của khách hàng (B01-DN 131, debit balances by party). */
export const VN_B09_DN_V03: FormDefinition = {
  ...POSITION,
  id: 'VN-B09-DN-V03',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.3: Phải thu của khách hàng',
    'Notes (B09-DN) V.3: receivables from customers'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.3: the carrying amounts only; the provision columns are for the accountant (2293 is not kept by customer). Every receivable is short-term (Pacioli keeps no term).`,
  csvHeaders: { label: 'Chỉ tiêu', code: 'Mã', note: 'Ghi chú' },
  lines: [
    acc(
      '3a',
      'a) Phải thu của khách hàng ngắn hạn',
      'a) Short-term receivables from customers',
      [side(['131'], 'debit', true)],
      1
    ),
    heading(
      '3a1',
      '- Chi tiết các khoản chiếm từ 10% trở lên',
      '- Each of 10% or more',
      TEN_PERCENT,
      3
    ),
    heading(
      '3b',
      'b) Phải thu của khách hàng dài hạn',
      'b) Long-term receivables from customers',
      NO_TERM
    ),
    heading(
      '3c',
      'c) Phải thu của khách hàng là các bên liên quan',
      'c) From related parties',
      RELATED
    ),
    sum('3T', 'Cộng', 'Total', '3a', { level: 0, top: true }),
  ],
};

/** V.17, Phải trả người bán (B01-DN 311, credit balances by party). */
export const VN_B09_DN_V17: FormDefinition = {
  ...VN_B09_DN_V03,
  id: 'VN-B09-DN-V17',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.17: Phải trả người bán',
    'Notes (B09-DN) V.17: payables to suppliers'
  ),
  statusNote: `${B09_NOTE} V.17: every payable is short-term (Pacioli keeps no term); overdue and related-party details are for the accountant.`,
  lines: [
    acc(
      '17a',
      'a) Phải trả người bán ngắn hạn',
      'a) Short-term payables to suppliers',
      [side(['331'], 'credit', true)],
      1
    ),
    heading(
      '17a1',
      '- Chi tiết cho từng đối tượng chiếm từ 10% trở lên',
      '- Each of 10% or more',
      TEN_PERCENT,
      3
    ),
    heading(
      '17b',
      'b) Phải trả người bán dài hạn',
      'b) Long-term payables to suppliers',
      NO_TERM
    ),
    sum('17T', 'Cộng', 'Total', '17a', { level: 0, top: true }),
    heading(
      '17c',
      'c) Số nợ quá hạn chưa thanh toán',
      'c) Overdue debts',
      'Pacioli does not classify payables as overdue here: for the accountant (get_aged_payables lists them).'
    ),
    heading(
      '17d',
      'd) Phải trả người bán là các bên liên quan',
      'd) To related parties',
      RELATED
    ),
  ],
};

/* ------------------------------------------------------------------ */
/* V.9–V.11, V.13, V.16, V.19, V.27: movements                         */
/* ------------------------------------------------------------------ */

const costAndWear = (
  letter: string,
  local: string,
  en: string,
  cost: string,
  wear: string
): FormLine[] => [
  heading(letter, local, en, SECTION, 0),
  acc(`${letter}1`, '- Nguyên giá', '- Cost', [byCol([cost])]),
  acc(`${letter}2`, '- Giá trị hao mòn lũy kế', '- Accumulated depreciation', [
    byCol([wear], 'credit'),
  ]),
  sum(
    `${letter}3`,
    '- Giá trị còn lại',
    '- Net book value',
    `${letter}1 - ${letter}2`,
    {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }
  ),
];

/** V.9, V.10, V.11, V.13: 211, 213, 212, 217 and their 214 sub-accounts. */
export const VN_B09_DN_V09: FormDefinition = {
  ...MOVEMENT,
  id: 'VN-B09-DN-V09',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.9–V.11, V.13: Tăng, giảm tài sản cố định và bất động sản đầu tư',
    'Notes (B09-DN) V.9–V.11, V.13: fixed asset and investment property movements'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.9–V.11, V.13: one table, a section each; increases and decreases are the year's debits and credits on the cost account (211, 213, 212, 217) and credits and debits on its 214 sub-account, whatever the entry (a purchase, a disposal, a correction): the form's rows by cause (bought, built, sold, moved to investment property) and columns by kind of asset are for the accountant.`,
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  lines: [
    ...costAndWear(
      'A',
      'A. TSCĐ hữu hình (V.9)',
      'A. Tangible fixed assets (V.9)',
      '211',
      '2141'
    ),
    ...costAndWear(
      'B',
      'B. TSCĐ vô hình (V.10)',
      'B. Intangible fixed assets (V.10)',
      '213',
      '2143'
    ),
    ...costAndWear(
      'C',
      'C. TSCĐ thuê tài chính (V.11)',
      'C. Finance-leased fixed assets (V.11)',
      '212',
      '2142'
    ),
    ...costAndWear(
      'D',
      'D. Bất động sản đầu tư (V.13)',
      'D. Investment property (V.13)',
      '217',
      '2147'
    ),
    check(
      sum(
        'KNG',
        'Kiểm tra: nguyên giá A + B + C + D',
        'Check: cost A + B + C + D',
        'A1 + B1 + C1 + D1'
      )
    ),
    check(
      acc(
        'KTK',
        'Kiểm tra: TK 211, 212, 213, 217',
        'Check: accounts 211, 212, 213, 217',
        [byCol(['211', '212', '213', '217'])]
      )
    ),
    check(
      sum(
        'KHM',
        'Kiểm tra: hao mòn A + B + C + D',
        'Check: depreciation A + B + C + D',
        'A2 + B2 + C2 + D2'
      )
    ),
    check(
      acc('K214', 'Kiểm tra: TK 214', 'Check: account 214', [
        byCol(['214'], 'credit'),
      ])
    ),
  ],
  checks: [
    {
      id: 'cost-equals-accounts',
      label: L(
        'Nguyên giá A + B + C + D = TK 211, 212, 213, 217',
        'Cost A + B + C + D = accounts 211, 212, 213, 217'
      ),
      lines: ['KNG', 'KTK'],
    },
    {
      id: 'depreciation-equals-214',
      label: L(
        'Hao mòn A + B + C + D = TK 214',
        'Depreciation A + B + C + D = account 214'
      ),
      lines: ['KHM', 'K214'],
    },
  ],
};

/** V.16, Vay và nợ thuê tài chính: 3411 and 3412. */
export const VN_B09_DN_V16: FormDefinition = {
  ...MOVEMENT,
  id: 'VN-B09-DN-V16',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.16: Vay và nợ thuê tài chính',
    'Notes (B09-DN) V.16: borrowings and finance lease liabilities'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.16: Pacioli keeps no term on a loan, so every loan (3411) is on a) and b) is empty; the "able to repay" amounts, the parties of 10% or more and the lease schedule by term are for the accountant.`,
  columns: ['periodClosing', 'increase', 'decrease', 'periodOpening'],
  columnLabels: {
    periodClosing: L('Cuối năm', 'End of year'),
    increase: L('Trong năm: Tăng', 'In the year: increases'),
    decrease: L('Trong năm: Giảm', 'In the year: decreases'),
    periodOpening: L('Đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  lines: [
    acc(
      '16a',
      'a) Vay ngắn hạn',
      'a) Short-term borrowings',
      [byCol(['3411'], 'credit')],
      1
    ),
    heading('16b', 'b) Vay dài hạn', 'b) Long-term borrowings', NO_TERM),
    heading(
      '16c',
      'c) Các khoản vay từ các bên liên quan',
      'c) From related parties',
      RELATED
    ),
    sum('16T', 'Cộng', 'Total', '16a', { level: 0, top: true }),
    acc(
      '16dd',
      'đ) Các khoản nợ thuê tài chính',
      'đ) Finance lease liabilities',
      [byCol(['3412'], 'credit')],
      1
    ),
    check(sum('KV', 'Kiểm tra: Cộng + đ)', 'Check: total + đ)', '16T + 16dd')),
    check(
      acc('K341', 'Kiểm tra: TK 341', 'Check: account 341', [
        byCol(['341'], 'credit'),
      ])
    ),
  ],
  checks: [
    {
      id: 'borrowings-equal-341',
      label: L('Cộng + đ) = TK 341', 'Total + đ) = account 341'),
      lines: ['KV', 'K341'],
    },
  ],
};

/** V.19, Thuế và các khoản phải nộp nhà nước: 333 by tax. */
const tax = (code: string, local: string, en: string): FormLine =>
  acc(`19.${code}`, local, en, [byCol([code], 'credit')], 3);
const TAXES: [string, string, string][] = [
  ['3331', '- Thuế giá trị gia tăng', '- VAT'],
  ['3332', '- Thuế tiêu thụ đặc biệt', '- Special consumption tax'],
  ['3333', '- Thuế xuất, nhập khẩu', '- Import and export duties'],
  ['3334', '- Thuế thu nhập doanh nghiệp', '- Corporate income tax'],
  ['3335', '- Thuế thu nhập cá nhân', '- Personal income tax'],
  ['3336', '- Thuế tài nguyên', '- Natural resources tax'],
  ['3337', '- Thuế nhà đất, tiền thuê đất', '- Land tax and land rent'],
  [
    '3338',
    '- Thuế bảo vệ môi trường và các loại thuế khác',
    '- Environmental protection and other taxes',
  ],
  [
    '3339',
    '- Phí, lệ phí và các khoản phải nộp khác',
    '- Fees, charges and other amounts',
  ],
];
export const VN_B09_DN_V19: FormDefinition = {
  ...MOVEMENT,
  id: 'VN-B09-DN-V19',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.19: Thuế và các khoản phải nộp nhà nước',
    'Notes (B09-DN) V.19: taxes payable to the State'
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.19: "payable in the year" is the year's credits on each 333 account and "paid" its debits, so VAT offset against input VAT (133) counts as paid. Pacioli reads each tax net: a tax the State owes is a negative balance on its line in a), and b) (receivable) is left for the accountant; every amount is short-term (Pacioli keeps no term). The global minimum tax top-up note is for the accountant.`,
  columnLabels: {
    periodOpening: L('Đầu năm', 'Beginning of year'),
    increase: L('Số phải nộp trong năm', 'Payable in the year'),
    decrease: L('Số đã thực nộp trong năm', 'Paid in the year'),
    periodClosing: L('Cuối năm', 'End of year'),
  },
  csvHeaders: { label: 'Khoản mục', code: 'TK', note: 'Ghi chú' },
  lines: [
    heading(
      '19a',
      'a) Phải nộp (chi tiết từng loại thuế)',
      'a) Payable (by tax)',
      SECTION,
      1
    ),
    ...TAXES.map(([c, vi, en]) => tax(c, vi, en)),
    sum('19aT', 'Cộng', 'Total', TAXES.map(([c]) => `19.${c}`).join(' + '), {
      top: true,
    }),
    heading(
      '19b',
      'b) Phải thu (chi tiết từng loại thuế)',
      'b) Receivable (by tax)',
      'Pacioli reads each 333 account net: a tax the State owes is a negative balance on its line in a). B01-DN 153 is the receivable side; the detail by tax is for the accountant.'
    ),
    check(
      acc('K333', 'Kiểm tra: TK 333', 'Check: account 333', [
        byCol(['333'], 'credit'),
      ])
    ),
  ],
  checks: [
    {
      id: 'taxes-equal-333',
      label: L('Cộng a) = TK 333', 'Total a) = account 333'),
      lines: ['19aT', 'K333'],
    },
  ],
};

/**
 * V.27 a), Bảng đối chiếu biến động của vốn chủ sở hữu: the equity
 * accounts' movements this year, with the components across (transposed).
 * Without closing entries: the year's profit is one increase (or a loss
 * one decrease) of column 7, as B09-DNN V.13.
 */
export const VN_B09_DN_V27: FormDefinition = {
  ...MOVEMENT,
  id: 'VN-B09-DN-V27',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) V.27 a): Bảng đối chiếu biến động của vốn chủ sở hữu',
    "Notes (B09-DN) V.27 a): reconciliation of owners' equity"
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} V.27 a): this year's rows only (last year's are last year's notes); increases and decreases are the year's credits and debits on each equity account, closing entries left out; the year's profit (or loss) is one figure in column 7. A transfer between 4211 and 4212 shows as both an increase and a decrease of column 7. Column 8 (other items) is 419, treasury shares, negative.`,
  columnLabels: {
    periodOpening: L('Số dư đầu năm nay', 'Opening balance this year'),
    increase: L('Tăng trong năm nay', 'Increases this year'),
    decrease: L('Giảm trong năm nay', 'Decreases this year'),
    periodClosing: L('Số dư cuối năm nay', 'Closing balance this year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  layout: 'transposed',
  lines: [
    acc(
      '1',
      'Vốn góp của chủ sở hữu',
      "Owners' contributed capital",
      [byCol(['4111'], 'credit')],
      1
    ),
    acc('2', 'Thặng dư vốn', 'Share premium', [byCol(['4112'], 'credit')], 1),
    acc(
      '3',
      'Quyền chọn chuyển đổi trái phiếu',
      'Bond conversion options',
      [byCol(['4113'], 'credit')],
      1
    ),
    acc(
      '4',
      'Vốn khác của chủ sở hữu',
      "Other owners' capital",
      [byCol(['4118'], 'credit')],
      1
    ),
    acc(
      '5',
      'Chênh lệch đánh giá lại tài sản',
      'Asset revaluation differences',
      [byCol(['412'], 'credit')],
      1
    ),
    acc(
      '6',
      'Chênh lệch tỷ giá hối đoái',
      'Exchange differences',
      [byCol(['413'], 'credit')],
      1
    ),
    acc(
      '7',
      'LNST chưa phân phối và các quỹ',
      'Undistributed profit after tax and funds',
      [
        byCol(['421', '414', '418'], 'credit'),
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
    acc(
      '8',
      'Các khoản mục khác',
      'Other items',
      [byCol(['419'], 'credit')],
      1
    ),
    sum('9', 'Cộng', 'Total', '1 + 2 + 3 + 4 + 5 + 6 + 7 + 8', {
      level: 0,
      top: true,
    }),
  ],
};

/* ------------------------------------------------------------------ */
/* VII, the income statement's notes                                   */
/* ------------------------------------------------------------------ */

const NO_SUB = (what: string) =>
  `Circular 99's chart has no sub-account for ${what}: it is in the line's total.`;
const total = (line: FormLine): FormLine => ({ ...line, top: true });

/** VII (as B02-DN's lines, closing entries left out). */
export const VN_B09_DN_VII: FormDefinition = {
  id: 'VN-B09-DN-VII',
  country: 'Vietnam',
  name: L(
    'Thuyết minh BCTC (B09-DN) VII: Thông tin bổ sung cho Báo cáo kết quả hoạt động kinh doanh',
    'Notes (B09-DN) VII: notes to the income statement'
  ),
  basis: B09_BASIS,
  status: 'preview',
  statusNote: `${B09_NOTE} VII: from the accounts as B02-DN reads them (closing entries left out). Circular 99's chart has no accounts for most sub-items (construction and subsidy revenue, kinds of deduction, of cost of sales, of financial income and expense, of other income and expense), so those are their totals; interest is not separated. 4 (investment property sold) and 10 (costs by element) are for the accountant.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  coverage: { rootTypes: [], underRead: true },
  appliesTo: TT99_APPLIES,
  lines: [
    heading(
      '1',
      '1. Tổng doanh thu bán hàng và cung cấp dịch vụ',
      '1. Total revenue from sales and services',
      SECTION,
      0
    ),
    acc(
      '1a1',
      '- Doanh thu bán sản phẩm, hàng hóa',
      '- Sales of products and goods',
      [credits(['5111', '5112'])]
    ),
    acc('1a2', '- Doanh thu cung cấp dịch vụ', '- Services', [
      credits(['5113']),
    ]),
    heading(
      '1a3',
      '- Doanh thu dịch vụ xây dựng',
      '- Construction services',
      NO_SUB('construction services (in 5113, services)'),
      2
    ),
    heading(
      '1a4',
      '- Doanh thu trợ cấp, trợ giá',
      '- Subsidies',
      NO_SUB('subsidies (in 5118, other revenue)'),
      2
    ),
    acc('1a5', '- Doanh thu khác', '- Other revenue', [credits(['5118'])]),
    sum('1a', 'Cộng', 'Total', '1a1 + 1a2 + 1a5', { top: true }),
    heading(
      '1b',
      'b) Doanh thu từ các bên liên quan',
      'b) From related parties',
      RELATED
    ),
    total(
      acc(
        '2',
        '2. Các khoản giảm trừ doanh thu',
        '2. Revenue deductions',
        [
          moved(['521']),
          { prefixes: ['511'], measure: 'debitMovement', side: 'net' },
        ],
        1
      )
    ),
    heading(
      '2.1',
      '- Chiết khấu thương mại; giảm giá hàng bán; hàng bán bị trả lại',
      '- Trade discounts; allowances; returns',
      NO_SUB('each kind of deduction (521)'),
      2
    ),
    total(
      acc(
        '3',
        '3. Giá vốn hàng bán',
        '3. Cost of goods sold',
        [moved(['632'])],
        1
      )
    ),
    heading(
      '3.1',
      '- Giá vốn theo từng khoản mục',
      '- Cost of sales by item',
      NO_SUB('each item of cost of sales (632)'),
      2
    ),
    heading(
      '4',
      '4. Lãi/lỗ của hoạt động bán, thanh lý BĐSĐT',
      '4. Gain/loss on selling investment property',
      "As B02-DN 21: the sale of investment property is inside 511 and 632. Give the figure from the property's records."
    ),
    total(
      acc(
        '5',
        '5. Doanh thu hoạt động tài chính',
        '5. Financial income',
        [moved(['515'], -1)],
        1
      )
    ),
    total(
      acc(
        '6',
        '6. Chi phí tài chính',
        '6. Financial expenses',
        [moved(['635'])],
        1
      )
    ),
    {
      ...heading(
        '6.1',
        '- Chi phí đi vay',
        '- Borrowing costs',
        INTEREST_99,
        2
      ),
      interest: 'expense',
    },
    total(
      acc('7', '7. Thu nhập khác', '7. Other income', [moved(['711'], -1)], 1)
    ),
    total(
      acc('8', '8. Chi phí khác', '8. Other expenses', [moved(['811'])], 1)
    ),
    heading(
      '9',
      '9. Chi phí bán hàng và chi phí quản lý doanh nghiệp',
      '9. Selling and administrative expenses',
      SECTION,
      0
    ),
    total(
      acc(
        '9a',
        'a) Các khoản chi phí quản lý doanh nghiệp phát sinh trong kỳ',
        'a) General and administrative expenses',
        [moved(['642'])]
      )
    ),
    heading(
      '9a1',
      '- Chi tiết các khoản mục chiếm từ 10% trở lên',
      '- Each item of 10% or more',
      "The items of 10% or more are for the accountant (642's sub-accounts in the ledger).",
      3
    ),
    total(
      acc(
        '9b',
        'b) Các khoản chi phí bán hàng phát sinh trong kỳ',
        'b) Selling expenses',
        [moved(['641'])]
      )
    ),
    heading(
      '9b1',
      '- Chi tiết các khoản mục chiếm từ 10% trở lên',
      '- Each item of 10% or more',
      "The items of 10% or more are for the accountant (641's sub-accounts in the ledger).",
      3
    ),
    heading(
      '10',
      '10. Chi phí sản xuất, kinh doanh theo yếu tố',
      '10. Costs by element',
      NOT_YET
    ),
    acc(
      '11a',
      '- Chi phí thuế TNDN hiện hành',
      '- Current corporate income tax',
      [moved(['8211'])]
    ),
    acc(
      '11b',
      '- Chi phí thuế TNDN hoãn lại',
      '- Deferred corporate income tax',
      [moved(['8212'])]
    ),
    sum(
      '11',
      '11. Chi phí thuế thu nhập doanh nghiệp',
      '11. Corporate income tax expense',
      '11a + 11b',
      { top: true }
    ),
    check(
      acc(
        'K01',
        'Kiểm tra: B02-DN mã số 01 (TK 511)',
        'Check: B02-DN line 01 (account 511)',
        [credits(['511'])]
      )
    ),
  ],
  checks: [
    {
      id: 'revenue-equals-b02',
      label: L(
        'Tổng doanh thu (1) = B02-DN mã số 01',
        'Total revenue (1) = B02-DN line 01'
      ),
      lines: ['1a', 'K01'],
    },
  ],
};

export const VN_TT99_NOTES: readonly FormDefinition[] = [
  VN_B09_DN,
  VN_B09_DN_V01,
  VN_B09_DN_V03,
  VN_B09_DN_V09,
  VN_B09_DN_V16,
  VN_B09_DN_V17,
  VN_B09_DN_V19,
  VN_B09_DN_V27,
  VN_B09_DN_VII,
];
