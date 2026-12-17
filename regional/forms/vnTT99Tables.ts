/**
 * Task vn10 (#110): the rest of the tables of B09-DN's part V the books fill
 * (Thông tư 99/2025/TT-BTC, Phụ lục IV, Mẫu số B09-DN): V.2, V.4, V.5, V.7,
 * V.8, V.12, V.14, V.15, V.18, V.20 to V.23, V.25, V.26 and V.29, read on the
 * printed form as vnTT99Notes.ts says. Neighbours with the same columns share
 * a form, as V.9 to V.13 do.
 *
 * - The printed form's provision columns are lines here: a form has one
 *   column per date.
 * - A company's own sub-account counts on its parent's line; one that fits no
 *   line fails the table's check.
 * - What the books can't tell is a line for the accountant, with the reason.
 * V.24 and V.28 ask for words only: the accountant's (the outline says so).
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';
import { NO_TERM } from './vnTT99';
import {
  acc,
  B09_NOTE,
  byCol,
  check,
  heading,
  L,
  MOVEMENT,
  NARRATIVE,
  net,
  POSITION,
  RELATED,
  RESTRICTED_CASH,
  SECTION,
  side,
  sum,
} from './vnTT99Notes';

const inside = (account: string, holds: string) =>
  `The chart has no sub-account for it: ${account} holds ${holds} together.`;
const FAIR_VALUE =
  'Pacioli does not keep fair or recoverable values: for the accountant.';
const PLEDGED =
  'Pacioli does not record what is pledged or mortgaged: for the accountant.';
const CASH_LIKE =
  'Pacioli does not tell a deposit of up to 3 months from a longer one: those in 1281 and 1288 are in these figures, not in V.1.';
const DETAIL =
  'The items of 10% or more are for the accountant (the sub-accounts in the ledger).';

/** The lead, 2026-12-17: the rows add up, and the total is their sum. */
const MOVED =
  'A move between two kinds, or a reversal by hand, counts as a decrease and an increase: for the accountant to review.';

type Checks = NonNullable<FormDefinition['checks']>;
const note = (
  base: typeof POSITION | typeof MOVEMENT,
  id: string,
  [no, local, en]: [string, string, string],
  statusNote: string,
  lines: FormLine[],
  checks: Checks
): FormDefinition => ({
  ...base,
  id: `VN-B09-DN-${id}`,
  country: 'Vietnam',
  name: L(
    `Thuyết minh BCTC (B09-DN) ${no}: ${local}`,
    `Notes (B09-DN) ${no}: ${en}`
  ),
  status: 'preview',
  statusNote: `${B09_NOTE} ${no}: ${statusNote}`,
  csvHeaders: { label: 'Khoản mục', code: 'Mã', note: 'Ghi chú' },
  lines,
  checks,
});
/** A total and what it must be: B01-DN's line, or whole accounts. */
const must = (
  total: string,
  code: string,
  local: string,
  en: string,
  terms: AccountTerm[]
) => ({
  line: check(acc(code, `Kiểm tra: ${local}`, `Check: ${en}`, terms)),
  check: {
    id: `${total}-equals-${code}`,
    label: L(`${total} = ${local}`, `${total} = ${en}`),
    lines: [total, code] as [string, string],
  },
});
const mustB01 = (total: string, b01: string, terms: AccountTerm[]) =>
  must(total, `K${b01}`, `B01-DN mã số ${b01}`, `B01-DN line ${b01}`, terms);
const total = (code: string, local: string, en: string, expression: string) =>
  sum(code, local, en, expression, { level: 1, top: true });
const top = (l: FormLine): FormLine => ({ ...l, top: true });

/* ------------------------------------------------------------------ */
/* V.2, financial investments                                          */
/* ------------------------------------------------------------------ */

const K2 = [
  must('2bT', 'K128', 'TK 128', 'account 128', [net(['128'])]),
  must(
    '2cT',
    'K22',
    'TK 221, 222, 228 (trừ 2288)',
    'accounts 221, 222, 228 (except 2288)',
    [{ ...net(['221', '222', '228']), exclude: ['2288'] }]
  ),
];
const IN_121 = inside('121', 'shares, bonds and other securities');
export const VN_B09_DN_V02 = note(
  POSITION,
  'V02',
  ['V.2', 'Các khoản đầu tư tài chính', 'financial investments'],
  "the printed form's provision columns are lines here, positive. 2292 is one account for every investment it provides for, so all of it is under c), as on B01-DN 264. Fair and recoverable values, investments of 10% or more and the explanations are for the accountant. Other investments on 2288 are in V.15.",
  [
    heading(
      '2a',
      'a) Chứng khoán kinh doanh',
      'a) Trading securities',
      SECTION
    ),
    heading('2a1', '- Tổng giá trị cổ phiếu', '- Shares', IN_121, 2),
    heading('2a2', '- Tổng giá trị trái phiếu', '- Bonds', IN_121, 2),
    heading('2a3', '- Các khoản đầu tư khác', '- Other investments', IN_121, 2),
    top(acc('2aT', 'Cộng a)', 'Total a)', [net(['121'])], 1)),
    top(
      acc('2aD', '- Giá trị dự phòng a)', '- Provision for a)', [
        net(['2291'], -1),
      ])
    ),
    heading('2aF', '- Giá trị hợp lý', '- Fair value', FAIR_VALUE, 2),
    heading(
      '2b',
      'b) Đầu tư nắm giữ đến ngày đáo hạn',
      'b) Held-to-maturity investments',
      SECTION
    ),
    sum('2b1', '- Ngắn hạn', '- Short-term', '2b1a + 2b1b + 2b1c + 2b1d', {
      level: 2,
    }),
    acc('2b1a', '+ Tiền gửi có kỳ hạn', '+ Term deposits', [net(['1281'])], 3),
    acc('2b1b', '+ Trái phiếu', '+ Bonds', [net(['1282'])], 3),
    acc('2b1c', '+ Cho vay', '+ Loans made', [net(['1283'])], 3),
    acc(
      '2b1d',
      '+ Các khoản đầu tư khác',
      '+ Other investments',
      [net(['1288'])],
      3
    ),
    heading('2b2', '- Dài hạn', '- Long-term', NO_TERM, 2),
    heading(
      '2b3',
      '- Trong đó: Tương đương tiền (kỳ hạn gốc không quá 3 tháng), trình bày ở V.1 (dòng do Pacioli thêm)',
      '- Of which: cash equivalents (up to 3 months), which belong in V.1 (a line Pacioli adds)',
      CASH_LIKE,
      2
    ),
    total('2bT', 'Cộng b)', 'Total b)', '2b1'),
    heading(
      '2bD',
      '- Giá trị dự phòng b)',
      '- Provision for b)',
      '2292 holds the provision for every investment, and all of it is under c): for the accountant.',
      2
    ),
    heading(
      '2bF',
      '- Giá trị có thể thu hồi',
      '- Recoverable amount',
      FAIR_VALUE,
      2
    ),
    heading(
      '2c',
      'c) Đầu tư góp vốn vào đơn vị khác',
      'c) Investments in other entities',
      SECTION
    ),
    acc('2c1', '- Đầu tư vào công ty con', '- Subsidiaries', [net(['221'])]),
    acc(
      '2c2',
      '- Đầu tư vào công ty liên doanh, liên kết',
      '- Joint ventures and associates',
      [net(['222'])]
    ),
    acc('2c3', '- Đầu tư vào đơn vị khác', '- Other entities', [net(['2281'])]),
    heading(
      '2c3a',
      '+ Trong đó: Đầu tư vào hợp đồng BCC không có quyền đồng kiểm soát',
      '+ Of which: business cooperation contracts without joint control',
      inside('2281', 'stakes in other entities and cooperation contracts'),
      3
    ),
    total('2cT', 'Cộng c)', 'Total c)', '2c1 + 2c2 + 2c3'),
    top(
      acc('2cD', '- Giá trị dự phòng c)', '- Provision for c)', [
        net(['2292'], -1),
      ])
    ),
    heading(
      '2cF',
      '- Giá trị có thể thu hồi',
      '- Recoverable amount',
      FAIR_VALUE,
      2
    ),
    heading(
      '2n',
      '- Các thuyết minh khác về đầu tư tài chính',
      '- Other explanations of the investments',
      NARRATIVE,
      2
    ),
    ...K2.map((k) => k.line),
  ],
  K2.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.4 and V.5, other receivables and shortages                        */
/* ------------------------------------------------------------------ */

const K4 = [
  must(
    '4T',
    'K135',
    'TK 138 (trừ 1381, 1383), 141, 244 và số dư Nợ 334, 338',
    'accounts 138 (except 1381, 1383), 141, 244 and the debit balances of 334, 338',
    [
      { ...side(['138'], 'debit'), exclude: ['1381', '1383'] },
      side(['334'], 'debit'),
      { ...side(['338'], 'debit'), exclude: ['3387'] },
      net(['141', '244']),
    ]
  ),
  mustB01('5T', '137', [net(['1381'])]),
];
const IN_1388 = inside(
  '1388',
  'dividends due, assets lent, amounts paid for others and other receivables'
);
const IN_1381 = inside(
  '1381',
  'missing cash, stock, fixed assets and other assets'
);
export const VN_B09_DN_V04 = note(
  POSITION,
  'V04',
  [
    'V.4, V.5',
    'Phải thu khác và tài sản thiếu chờ xử lý',
    'other receivables and shortages',
  ],
  "carrying amounts only. Employees' line has advances (141) and wages paid over (334): ask your accountant whether advances belong there. The provision (2293) covers every kind of receivable, so its columns are for the accountant, and so are V.5's quantities: the printed form has a column for them.",
  [
    sum(
      '4a',
      '4. a) Phải thu khác ngắn hạn',
      '4. a) Other short-term receivables',
      '4a2 + 4a3 + 4a6'
    ),
    heading(
      '4a1',
      '- Phải thu về cổ tức và lợi nhuận được chia',
      '- Dividends and profit shares due',
      IN_1388,
      2
    ),
    acc('4a2', '- Phải thu của người lao động', '- From employees', [
      net(['141']),
      side(['334'], 'debit'),
    ]),
    acc('4a3', '- Ký cược, ký quỹ', '- Deposits placed', [net(['244'])]),
    heading(
      '4a4',
      '- Cho mượn tài sản phi tiền tệ',
      '- Non-monetary assets lent',
      IN_1388,
      2
    ),
    heading(
      '4a5',
      '- Các khoản chi hộ',
      '- Amounts paid for others',
      IN_1388,
      2
    ),
    acc('4a6', '- Phải thu khác', '- Other receivables', [
      side(['1388'], 'debit'),
      { ...side(['338'], 'debit'), exclude: ['3387'] },
    ]),
    heading('4b', 'b) Dài hạn', 'b) Long-term', NO_TERM),
    heading(
      '4c',
      'c) Phải thu từ hợp đồng BCC mà doanh nghiệp đồng kiểm soát',
      'c) From cooperation contracts under joint control',
      IN_1388
    ),
    total('4T', 'Cộng', 'Total', '4a'),
    heading(
      '4D',
      '- Giá trị dự phòng',
      '- Provision',
      '2293 provides for receivables of every kind, and is not kept by kind: for the accountant.',
      2
    ),
    heading(
      '4n',
      '- Thuyết minh về tạm ứng, đặt cọc, ký quỹ và hợp đồng BCC',
      '- Explanations of advances, deposits and cooperation contracts',
      NARRATIVE,
      2
    ),
    heading(
      '5',
      '5. Tài sản thiếu chờ xử lý',
      '5. Shortages awaiting resolution',
      SECTION
    ),
    heading('5a', 'a) Tiền', 'a) Cash', IN_1381, 2),
    heading('5b', 'b) Hàng tồn kho', 'b) Stock', IN_1381, 2),
    heading('5c', 'c) TSCĐ', 'c) Fixed assets', IN_1381, 2),
    heading('5d', 'd) Tài sản khác', 'd) Other assets', IN_1381, 2),
    top(
      acc(
        '5T',
        'Cộng',
        'Total',
        [net(['1381'])],
        1
      )
    ),
    ...K4.map((k) => k.line),
  ],
  K4.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.7 and V.8, stock and long-term assets in progress                 */
/* ------------------------------------------------------------------ */

const K7 = [
  must('7T', 'K15', 'TK 15x', 'accounts 15x', [net(['15'])]),
  must('8bT', 'K241', 'TK 241', 'account 241', [net(['241'])]),
];
export const VN_B09_DN_V07 = note(
  POSITION,
  'V07',
  [
    'V.7, V.8',
    'Hàng tồn kho và tài sản dở dang dài hạn',
    'inventories and long-term assets in progress',
  ],
  'stock at cost, with its provision (2294) in one figure: it is not kept by kind of stock. Slow-moving and pledged stock, recoverable values and the explanations are for the accountant.',
  [
    heading('7', '7. Hàng tồn kho', '7. Inventories', SECTION),
    acc('7a', '- Hàng mua đang đi đường', '- Goods in transit', [net(['151'])]),
    acc('7b', '- Nguyên liệu, vật liệu', '- Raw materials', [net(['152'])]),
    acc('7c', '- Công cụ, dụng cụ', '- Tools and supplies', [net(['153'])]),
    acc('7d', '- Chi phí sản xuất kinh doanh dở dang', '- Work in progress', [
      net(['154']),
    ]),
    acc('7e', '- Sản phẩm', '- Finished goods', [net(['155'])]),
    acc('7g', '- Hàng hóa', '- Merchandise', [net(['156'])]),
    acc('7h', '- Hàng gửi đi bán', '- Goods on consignment', [net(['157'])]),
    acc(
      '7i',
      '- Nguyên liệu, vật tư tại kho bảo thuế',
      '- Materials in a bonded warehouse',
      [net(['158'])]
    ),
    total(
      '7T',
      'Cộng (dòng do Pacioli thêm)',
      'Total (a line Pacioli adds)',
      '7a + 7b + 7c + 7d + 7e + 7g + 7h + 7i'
    ),
    top(
      acc('7D', '- Dự phòng, tổng số', '- Provision, in total', [
        net(['2294'], -1),
      ])
    ),
    heading(
      '7m1',
      '- Giá trị hàng tồn kho ứ đọng, kém, mất phẩm chất, lạc hậu kỹ thuật',
      '- Slow-moving, damaged or outdated stock',
      'Pacioli does not judge the condition of stock: for the accountant.',
      2
    ),
    heading(
      '7m2',
      '- Giá trị hàng tồn kho dùng để thế chấp, cầm cố',
      '- Stock pledged as security',
      PLEDGED,
      2
    ),
    heading(
      '7m3',
      '- Tiêu thức phân bổ nguyên liệu, vật liệu; nguyên nhân, hướng xử lý; lý do trích lập hoặc hoàn nhập dự phòng',
      '- How materials are allocated; causes and plans; why the provision was raised or reversed',
      NARRATIVE,
      2
    ),
    heading(
      '8',
      '8. Tài sản dở dang dài hạn',
      '8. Long-term assets in progress',
      SECTION
    ),
    heading(
      '8a',
      'a) Chi phí sản xuất, kinh doanh dở dang dài hạn',
      'a) Long-term work in progress',
      NO_TERM,
      2
    ),
    heading(
      '8b',
      'b) Xây dựng cơ bản dở dang',
      'b) Construction in progress',
      SECTION,
      2
    ),
    acc('8b1', '- Mua sắm', '- Purchases', [net(['2411'])], 3),
    acc('8b2', '- XDCB', '- Construction', [net(['2412'])], 3),
    acc(
      '8b3',
      '- Sửa chữa, bảo dưỡng định kỳ',
      '- Periodic repairs and maintenance',
      [net(['2413'])],
      3
    ),
    acc(
      '8b4',
      '- Nâng cấp, cải tạo TSCĐ',
      '- Upgrades of fixed assets',
      [net(['2414'])],
      3
    ),
    total('8bT', 'Cộng b)', 'Total b)', '8b1 + 8b2 + 8b3 + 8b4'),
    heading(
      '8F',
      '- Giá trị có thể thu hồi',
      '- Recoverable amount',
      FAIR_VALUE,
      2
    ),
    ...K7.map((k) => k.line),
  ],
  K7.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.12, biological assets                                             */
/* ------------------------------------------------------------------ */

const K12 = [
  must('12T', 'K215', 'TK 215 (trừ 21512)', 'account 215 (except 21512)', [
    { ...net(['215']), exclude: ['21512'] },
  ]),
];
export const VN_B09_DN_V12 = note(
  POSITION,
  'V12',
  [
    'V.12.1',
    'Tài sản sinh học, trừ súc vật đã trưởng thành',
    'biological assets, except grown livestock',
  ],
  'the total is a line Pacioli adds. Grown livestock kept for recurring yields is in VN-B09-DN-V12B. Recoverable values, pledges and the explanations are for the accountant.',
  [
    heading(
      '12.1',
      '1. Súc vật nuôi lấy sản phẩm một lần',
      '1. Livestock for a single yield',
      SECTION
    ),
    acc('12.1a', 'a) Ngắn hạn', 'a) Short-term', [net(['2152'])]),
    heading('12.1b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    heading(
      '12.2',
      '2. Cây trồng theo mùa vụ hoặc lấy sản phẩm một lần',
      '2. Seasonal or single-yield crops',
      SECTION
    ),
    acc('12.2a', 'a) Ngắn hạn', 'a) Short-term', [net(['2153'])]),
    heading('12.2b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    acc(
      '12.3',
      '3. Súc vật cho sản phẩm định kỳ chưa đạt đến giai đoạn trưởng thành',
      '3. Livestock for recurring yields, not yet grown',
      [net(['21511'])],
      1
    ),
    total(
      '12T',
      'Cộng (dòng do Pacioli thêm)',
      'Total (a line Pacioli adds)',
      '12.1a + 12.2a + 12.3'
    ),
    top(
      acc(
        '12D',
        '- Dự phòng tổn thất tài sản sinh học',
        '- Provision for biological assets',
        [net(['2295'], -1)]
      )
    ),
    heading(
      '12F',
      '- Giá trị có thể thu hồi',
      '- Recoverable amount',
      FAIR_VALUE,
      2
    ),
    heading(
      '12p',
      '- Giá trị tài sản sinh học dùng để thế chấp, cầm cố',
      '- Biological assets pledged as security',
      PLEDGED,
      2
    ),
    heading(
      '12n',
      '- Các thuyết minh khác về tài sản sinh học',
      '- Other explanations of biological assets',
      NARRATIVE,
      2
    ),
    ...K12.map((k) => k.line),
  ],
  K12.map((k) => k.check)
);

export const VN_B09_DN_V12B = note(
  MOVEMENT,
  'V12B',
  [
    'V.12.2',
    'Súc vật cho sản phẩm định kỳ đã trưởng thành',
    'grown livestock for recurring yields',
  ],
  "increases and decreases are the year's debits and credits on 215121 (cost) and credits and debits on 215122 (depreciation), whatever the entry: the form's rows by cause (bought, sold, depreciated) and its columns by group are for the accountant.",
  [
    acc('12.4', '- Nguyên giá', '- Cost', [byCol(['215121'])]),
    acc('12.5', '- Giá trị hao mòn lũy kế', '- Accumulated depreciation', [
      byCol(['215122'], 'credit'),
    ]),
    sum('12.6', '- Giá trị còn lại', '- Net book value', '12.4 - 12.5', {
      level: 2,
      top: true,
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
    check({
      ...acc('K21512', 'Kiểm tra: TK 21512', 'Check: account 21512', [
        byCol(['21512']),
      ]),
      onlyColumns: ['periodOpening', 'periodClosing'],
    }),
  ],
  [
    {
      id: '12.6-equals-K21512',
      label: L('Giá trị còn lại = TK 21512', 'Net book value = account 21512'),
      lines: ['12.6', 'K21512'],
    },
  ]
);

/* ------------------------------------------------------------------ */
/* V.14 and V.15, prepaid expenses and other assets                    */
/* ------------------------------------------------------------------ */

const K14 = [
  mustB01('14T', '161', [net(['242'])]),
  mustB01('15T', '165', [net(['2288'])]),
];
export const VN_B09_DN_V14 = note(
  POSITION,
  'V14',
  [
    'V.14, V.15',
    'Chi phí chờ phân bổ và tài sản khác',
    'prepaid expenses and other assets',
  ],
  'in total (242 and 2288): the detail by item is for the accountant. Cash the company may not use freely belongs in V.15 (B01-DN 165), and Pacioli has it in V.1: your accountant moves it.',
  [
    heading('14', '14. Chi phí chờ phân bổ', '14. Prepaid expenses', SECTION),
    acc('14a', 'a) Ngắn hạn', 'a) Short-term', [net(['242'])]),
    heading('14a1', '- Chi tiết theo nội dung chi', '- By item', DETAIL, 3),
    heading('14b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    total('14T', 'Cộng', 'Total', '14a'),
    heading('15', '15. Tài sản khác', '15. Other assets', SECTION),
    acc('15a', 'a) Ngắn hạn', 'a) Short-term', [net(['2288'])]),
    heading('15a1', '- Chi tiết theo khoản mục', '- By item', DETAIL, 3),
    heading('15b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    heading(
      '15r',
      '- Tiền bị hạn chế sử dụng, đang nằm ở V.1 (dòng do Pacioli thêm)',
      '- Restricted cash, now in V.1 (a line Pacioli adds)',
      RESTRICTED_CASH,
      2
    ),
    total('15T', 'Cộng', 'Total', '15a'),
    ...K14.map((k) => k.line),
  ],
  K14.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.18, V.20 to V.22, dividends, accruals, other payables, unearned    */
/* ------------------------------------------------------------------ */

const K18 = [
  mustB01('18', '313', [net(['332'], -1)]),
  mustB01('20T', '316', [net(['335'], -1)]),
  must(
    '21aT',
    'K320',
    'TK 344 và số dư Có 338 (trừ 3387), 138 (trừ 1381, 1383)',
    'account 344 and the credit balances of 338 (except 3387), 138 (except 1381, 1383)',
    [
      { ...side(['338'], 'credit'), exclude: ['3387'] },
      { ...side(['138'], 'credit'), exclude: ['1381', '1383'] },
      net(['344'], -1),
    ]
  ),
  mustB01('22T', '319', [net(['3387'], -1)]),
];
/** 338's other sub-accounts: 3388, and 3389, goods received not yet billed. */
const OTHER_338: AccountTerm = {
  ...side(['338'], 'credit'),
  exclude: ['3381', '3382', '3383', '3384', '3386', '3387'],
};
export const VN_B09_DN_V18 = note(
  POSITION,
  'V18',
  [
    'V.18, V.20–V.22',
    'Cổ tức, chi phí phải trả, phải trả khác và doanh thu chờ phân bổ',
    'dividends, accrued expenses, other payables and unearned revenue',
  ],
  'every amount is short-term (Pacioli keeps no term). Other payables (3388) include goods received that are not billed yet (3389). Overdue debts, contracts at risk and the explanations are for the accountant.',
  [
    top(
      acc(
        '18',
        '18. Phải trả về cổ tức, lợi nhuận',
        '18. Dividends and profits payable',
        [net(['332'], -1)],
        1
      )
    ),
    heading(
      '18n',
      '- Thời hạn trả, các khoản đã quá hạn',
      '- When they are due, and those overdue',
      NARRATIVE,
      2
    ),
    heading('20', '20. Chi phí phải trả', '20. Accrued expenses', SECTION),
    acc('20a', 'a) Ngắn hạn', 'a) Short-term', [net(['335'], -1)]),
    heading('20a1', '- Chi tiết theo nội dung chi', '- By item', DETAIL, 3),
    heading('20b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    total('20T', 'Cộng', 'Total', '20a'),
    heading(
      '21a',
      '21. a) Phải trả khác ngắn hạn',
      '21. a) Other short-term payables',
      SECTION
    ),
    acc('21a1', '- Tài sản thừa chờ giải quyết', '- Surpluses to be resolved', [
      side(['3381'], 'credit'),
    ]),
    acc('21a2', '- Kinh phí công đoàn', '- Trade union fees', [
      side(['3382'], 'credit'),
    ]),
    acc('21a3', '- Bảo hiểm xã hội', '- Social insurance', [
      side(['3383'], 'credit'),
    ]),
    acc('21a4', '- Bảo hiểm y tế', '- Health insurance', [
      side(['3384'], 'credit'),
    ]),
    acc('21a5', '- Bảo hiểm thất nghiệp', '- Unemployment insurance', [
      side(['3386'], 'credit'),
    ]),
    acc(
      '21a6',
      '- Nhận ký quỹ, ký cược ngắn hạn',
      '- Short-term deposits received',
      [net(['344'], -1)]
    ),
    acc(
      '21a7',
      '- Các khoản phải trả, phải nộp khác',
      '- Other amounts payable',
      [OTHER_338, side(['1388'], 'credit')]
    ),
    total(
      '21aT',
      'Cộng',
      'Total',
      '21a1 + 21a2 + 21a3 + 21a4 + 21a5 + 21a6 + 21a7'
    ),
    heading(
      '21b',
      'b) Dài hạn: nhận ký quỹ, ký cược và các khoản khác',
      'b) Long-term: deposits received and other amounts',
      NO_TERM
    ),
    heading(
      '21c',
      'c) Số nợ quá hạn chưa thanh toán',
      'c) Overdue debts',
      'Pacioli does not classify payables as overdue here: for the accountant.'
    ),
    heading('22', '22. Doanh thu chờ phân bổ', '22. Unearned revenue', SECTION),
    acc('22a', 'a) Ngắn hạn', 'a) Short-term', [net(['3387'], -1)]),
    heading('22a1', '- Chi tiết từng nội dung', '- By item', DETAIL, 3),
    heading('22b', 'b) Dài hạn', 'b) Long-term', NO_TERM, 2),
    heading(
      '22c',
      'c) Khả năng không thực hiện được hợp đồng với khách hàng',
      'c) Contracts with customers that may not be carried out',
      NARRATIVE,
      2
    ),
    total('22T', 'Cộng', 'Total', '22a'),
    ...K18.map((k) => k.line),
  ],
  K18.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.23 and V.26, bonds issued and deferred tax                        */
/* ------------------------------------------------------------------ */

const K23 = [
  must('K23', 'K343', 'TK 343', 'account 343', [net(['343'], -1)]),
  mustB01('K23V', '321', [net(['341', '3431'], -1)]),
  mustB01('26aT', '272', [net(['243'])]),
  mustB01('26bT', '342', [net(['347'], -1)]),
];
const IN_3431 = inside('3431', 'bonds issued at par, below par and above par');
const IN_243 = inside(
  '243',
  'deferred tax on differences, unused losses and unused credits'
);
const CONVERTIBLE =
  'Trái phiếu chuyển đổi, phần nợ gốc (dòng do Pacioli thêm; mẫu in chỉ hỏi bằng lời)';
export const VN_B09_DN_V23 = note(
  // 341 is V.16's: read here only to check the two against B01-DN's 321.
  {
    ...POSITION,
    coverage: { ...POSITION.coverage, exclude: ['341'] },
  },
  'V23',
  [
    'V.23, V.26',
    'Trái phiếu phát hành và thuế thu nhập hoãn lại',
    'bonds issued and deferred tax',
  ],
  "totals only: the books don't split them as the printed rows do. On B01-DN, bonds (3431) are on line 321 with V.16's loans, and convertible bonds (3432) on 340.",
  [
    heading(
      '23a',
      '23.1. a) Trái phiếu phát hành',
      '23.1. a) Bonds issued',
      SECTION
    ),
    heading(
      '23a1',
      '- Loại phát hành theo mệnh giá',
      '- Issued at par',
      IN_3431,
      2
    ),
    heading(
      '23a2',
      '- Loại phát hành có chiết khấu',
      '- Issued at a discount',
      IN_3431,
      2
    ),
    heading(
      '23a3',
      '- Loại phát hành có phụ trội',
      '- Issued at a premium',
      IN_3431,
      2
    ),
    top(acc('23aT', 'Cộng', 'Total', [net(['3431'], -1)], 1)),
    heading(
      '23b',
      'b) Trái phiếu các bên liên quan nắm giữ',
      'b) Bonds held by related parties',
      RELATED
    ),
    heading(
      '23c',
      'c) Chi phí phát hành trái phiếu',
      'c) Bond issue costs',
      inside('3431', 'the bonds and their issue costs')
    ),
    // As printed, a second total: 3431 again, which already has c)'s costs.
    total('23cT', 'Cộng', 'Total', '23aT'),
    {
      ...top(
        acc(
          '23.2',
          `23.2. ${CONVERTIBLE}`,
          '23.2. Convertible bonds, the debt part (a line Pacioli adds; the printed form asks for words only)',
          [net(['3432'], -1)],
          1
        )
      ),
      onlyWithBalance: true,
    },
    heading(
      '23n',
      '23.2. Thuyết minh về trái phiếu chuyển đổi',
      '23.2. Explanations of convertible bonds',
      NARRATIVE
    ),
    heading(
      '26a',
      '26. a) Tài sản thuế thu nhập hoãn lại',
      '26. a) Deferred tax assets',
      SECTION
    ),
    heading(
      '26a0',
      '- Thuế suất thuế TNDN sử dụng',
      '- Income tax rate used',
      NARRATIVE,
      2
    ),
    heading(
      '26a1',
      '- Liên quan đến chênh lệch tạm thời được khấu trừ',
      '- On deductible temporary differences',
      IN_243,
      2
    ),
    heading(
      '26a2',
      '- Liên quan đến lỗ tính thuế chưa sử dụng',
      '- On unused tax losses',
      IN_243,
      2
    ),
    heading(
      '26a3',
      '- Liên quan đến ưu đãi tính thuế chưa sử dụng',
      '- On unused tax credits',
      IN_243,
      2
    ),
    heading(
      '26a4',
      '- Số bù trừ với thuế thu nhập hoãn lại phải trả',
      '- Set off against deferred tax liabilities',
      'Pacioli does not set deferred tax assets off against liabilities: for the accountant.',
      2
    ),
    top(
      acc(
        '26aT',
        'Tài sản thuế thu nhập hoãn lại',
        'Deferred tax assets',
        [net(['243'])],
        1
      )
    ),
    heading(
      '26b',
      'b) Thuế thu nhập hoãn lại phải trả',
      'b) Deferred tax liabilities',
      SECTION
    ),
    heading(
      '26b0',
      '- Thuế suất thuế TNDN sử dụng',
      '- Income tax rate used',
      NARRATIVE,
      2
    ),
    acc(
      '26b1',
      '- Thuế thu nhập hoãn lại phải trả phát sinh từ các khoản chênh lệch tạm thời chịu thuế',
      '- On taxable temporary differences',
      [net(['347'], -1)]
    ),
    heading(
      '26b2',
      '- Số bù trừ với tài sản thuế thu nhập hoãn lại',
      '- Set off against deferred tax assets',
      'Pacioli does not set deferred tax assets off against liabilities: for the accountant.',
      2
    ),
    total(
      '26bT',
      'Thuế thu nhập hoãn lại phải trả (dòng do Pacioli thêm)',
      'Deferred tax liabilities (a line Pacioli adds)',
      '26b1'
    ),
    check(
      sum('K23', 'Kiểm tra: 23.1 + 23.2', 'Check: 23.1 + 23.2', '23aT + 23.2')
    ),
    check(
      acc(
        'K341',
        'Kiểm tra: V.16, vay và nợ thuê tài chính (TK 341)',
        'Check: V.16, borrowings and leases (account 341)',
        [net(['341'], -1)]
      )
    ),
    check(
      sum('K23V', 'Kiểm tra: 23.1 + V.16', 'Check: 23.1 + V.16', '23aT + K341')
    ),
    ...K23.map((k) => k.line),
  ],
  K23.map((k) => k.check)
);

/* ------------------------------------------------------------------ */
/* V.25, provisions                                                    */
/* ------------------------------------------------------------------ */

export const VN_B09_DN_V25 = note(
  MOVEMENT,
  'V25',
  ['V.25', 'Dự phòng phải trả', 'provisions'],
  "by 352's sub-accounts; increases are the year's credits and decreases its debits. Every provision is short-term (Pacioli keeps no term).",
  [
    heading('25a', 'a) Ngắn hạn', 'a) Short-term', SECTION),
    acc(
      '25a1',
      '- Dự phòng bảo hành sản phẩm, hàng hóa',
      '- Product warranties',
      [byCol(['3521'], 'credit')]
    ),
    acc(
      '25a2',
      '- Dự phòng bảo hành công trình xây dựng',
      '- Construction warranties',
      [byCol(['3522'], 'credit')]
    ),
    acc('25a3', '- Dự phòng tái cơ cấu doanh nghiệp', '- Restructuring', [
      byCol(['3523'], 'credit'),
    ]),
    acc('25a4', '- Dự phòng phải trả khác', '- Other provisions', [
      byCol(['3525'], 'credit'),
    ]),
    total('25T', 'Cộng', 'Total', '25a1 + 25a2 + 25a3 + 25a4'),
    heading(
      '25m',
      '- Chuyển từ loại dự phòng này sang loại khác, hoặc bút toán đảo lập bằng tay (dòng do Pacioli thêm)',
      '- A provision moved from one kind to another, or reversed by hand (a line Pacioli adds)',
      MOVED,
      2
    ),
    heading('25b', 'b) Dài hạn', 'b) Long-term', NO_TERM),
    heading(
      '25n',
      '- Thuyết minh về nghĩa vụ hoàn nguyên môi trường và trợ cấp thôi việc',
      '- Explanations of restoration duties and severance pay',
      NARRATIVE,
      2
    ),
    check(
      acc('K352', 'Kiểm tra: TK 352', 'Check: account 352', [
        byCol(['352'], 'credit'),
      ])
    ),
  ],
  [
    {
      id: '25T-equals-K352',
      label: L('25T = TK 352', '25T = account 352'),
      lines: ['25T', 'K352'],
    },
  ]
);

/* ------------------------------------------------------------------ */
/* V.29, exchange differences                                          */
/* ------------------------------------------------------------------ */

const K29 = mustB01('29b', '417', [net(['413'], -1)]);
export const VN_B09_DN_V29: FormDefinition = {
  ...note(
    POSITION,
    'V29',
    ['V.29', 'Chênh lệch tỷ giá', 'exchange differences'],
    "413's balance, all on the second line: ask your accountant whether it belongs there. A loss is negative.",
    [
      heading(
        '29a',
        '- Chênh lệch tỷ giá do chuyển đổi BCTC lập bằng ngoại tệ sang VND',
        '- From translating statements kept in a foreign currency into VND',
        'Pacioli does not translate statements kept in another currency: for the accountant.',
        2
      ),
      top(
        acc(
          '29b',
          '- Chênh lệch tỷ giá phát sinh vì các nguyên nhân khác',
          '- From other causes',
          [net(['413'], -1)]
        )
      ),
      heading('29n', '- Nguyên nhân', '- The causes', NARRATIVE, 3),
      K29.line,
    ],
    [K29.check]
  ),
  columnLabels: {
    current: L('Năm nay', 'This year'),
    opening: L('Năm trước', 'Last year'),
  },
};

export const VN_TT99_TABLES: readonly FormDefinition[] = [
  VN_B09_DN_V02,
  VN_B09_DN_V04,
  VN_B09_DN_V07,
  VN_B09_DN_V12,
  VN_B09_DN_V12B,
  VN_B09_DN_V14,
  VN_B09_DN_V18,
  VN_B09_DN_V23,
  VN_B09_DN_V25,
  VN_B09_DN_V29,
];
