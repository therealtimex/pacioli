/**
 * Pacioli (#110, core2 r135): Circular 99/2025's interim statements, the
 * full set (dạng đầy đủ): B01a-DN, B02a-DN and B03a-DN, for one quarter of
 * the fiscal year (the fourth too) or its first half (Art. 15(2)). Plan:
 * team/core-dev-2/plan-110-interim.md.
 *
 * Source (secondary): Circular 99's articles and Appendix IV, with the
 * interim forms as printed (one PDF each), as reproduced on a private legal
 * host (expertis.vn), not the Official Gazette; the same source as B01-DN …
 * B09-DN. The printed full forms give the annual forms' lines ("… (*)"):
 * each is built from B01-DN, B02-DN or B03-DN, so a change to one is a
 * change to both. Their columns are the printed ones:
 * - B01a-DN: Số cuối quý, Số đầu năm;
 * - B02a-DN: Quý … (Năm nay, Năm trước) and Luỹ kế từ đầu năm đến cuối
 *   quý này (Năm nay, Năm trước);
 * - B03a-DN: Lũy kế từ đầu năm đến cuối quý này (Năm nay, Năm trước).
 *
 * On a quarter's statement of financial position, Appendix IV reads 420a as
 * 4211 plus 4212's profit from the year's start to the period's start, and
 * 420b as 4212's profit arising in the reporting period: B01a-DN's 420b is
 * the period's profit after tax (its income and expense, without closing
 * entries: B02a-DN's 60 for the period), and 420a the rest of 420, so a
 * carry from 4212 to 4211 or a distribution is no loss of the period. In
 * "Số đầu năm" they read as on the annual form.
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';
import { fillFor } from './fill';
import { TT99_NOTE, VN_B01_DN, VN_B02_DN, VN_B03_DN } from './vnTT99';

const L = (local: string, en: string) => ({ local, en });

/**
 * Where the text is silent or unclear (plan §5): the reading Pacioli shows,
 * in one place, so an accountant's answer changes it here.
 */
export const INTERIM_READINGS = {
  /**
   * Q-110-5: a first half's statement. `both`: the quarter's pair of
   * columns (here the six months) and the year to date's (the same six
   * months); `one`: the six months' pair only.
   */
  halfYearColumns: 'both' as 'both' | 'one',
  /** Q-110-8: B01a-DN's 100, printed without 160; read as B01-DN's. */
  b01a100: '110 + 120 + 130 + 140 + 150 + 160',
};

const ASK = L(
  'Câu hỏi cho kế toán của bạn: ',
  'A question for your accountant: '
);
const asked = (local: string, en: string) =>
  L(`${ASK.local}${local}`, `${ASK.en}${en}`);

export const READING_HALF_YEAR_COLUMNS = {
  question: 'Q-110-5',
  on: 'half' as const,
  words: asked(
    'mẫu in cột của quý và cột lũy kế từ đầu năm; với 6 tháng đầu năm, Pacioli hiển thị cả hai cặp cột, cùng số liệu của 6 tháng. Nếu báo cáo chỉ cần một cặp cột, Pacioli sẽ bỏ cặp thứ hai.',
    "the form prints a quarter's columns and the year to date's. For the first half, Pacioli shows both pairs, which hold the same six months. If it takes only one pair, Pacioli will drop the second."
  ),
};

/**
 * core2 r137 (verifier-2 r136 S3, Q-110-11): a fiscal year, or the one
 * before it, that isn't 12 months: a first year may run up to 15 months.
 */
export const READING_LONG_YEAR = {
  question: 'Q-110-11',
  on: 'longYear' as const,
  words: asked(
    'năm tài chính này, hoặc năm trước đó, không phải 12 tháng (năm tài chính đầu tiên có thể đến 15 tháng). Thông tư 99 tính quý từ ngày đầu năm, nhưng không nói quý thứ năm là gì, cũng không nói cột năm trước so với kỳ nào. Pacioli tính quý đến hết năm, và để trống số liệu năm trước nếu những ngày đó thuộc năm nay.',
    "this fiscal year, or the one before it, isn't 12 months long (a first year may run up to 15 months). Circular 99 counts quarters from the year's first day, but doesn't say what a fifth quarter is or what last year's columns compare with. Pacioli counts quarters to the year's end, and leaves last year's figures out where those days fall in this year."
  ),
};
export const READING_B01A_100 = {
  question: 'Q-110-8',
  words: asked(
    'mẫu B01a-DN in công thức của mã số 100 không có mã số 160 (tài sản ngắn hạn khác), trong khi mẫu năm B01-DN và mẫu tóm lược B01b-DN có. Pacioli cộng cả 160, như mẫu năm.',
    'the printed B01a-DN sums 100 (current assets) without 160 (other current assets), while the annual B01-DN and the condensed B01b-DN include it. Pacioli includes it, as the annual form does.'
  ),
};

/**
 * v121 (#121, lead's decision 12-12): a quarter the books start inside,
 * after its first day, with an Opening Entry carrying the year's income
 * and expense to that day as one sum (part of it before the quarter): the
 * quarter's share can't be told, so its figures on those accounts are
 * left out, with these words. {date}: the opening's date; {entries}: its entries' names; {period}: the
 * period's name; {from}: its first day (dd/mm/yyyy in Vietnamese).
 */
export const INDETERMINATE_WORDS = L(
  'Sổ sách bắt đầu ngày {date} bằng một bút toán số dư đầu kỳ đưa vào doanh thu và chi phí của năm đến ngày đó thành một số tổng, nên Pacioli không biết phần nào thuộc {period}. Số liệu {period} của các tài khoản đó, và các chỉ tiêu tính từ chúng, được để trống (—) thay vì hiển thị sai; số lũy kế từ đầu năm vẫn đầy đủ. Để có số liệu này, hãy tách doanh thu và chi phí khỏi bút toán số dư đầu kỳ {entries} ngày {date}: đưa phần đến hết quý trước vào bút toán số dư đầu kỳ ngày {from}, và phần còn lại vào các bút toán ghi ngày trong {period}.',
  "The books start on {date} with an opening entry that brings in this year's income and expenses up to that day as one sum, so Pacioli can't tell how much of it falls in {period}. The {period} figures on those accounts, and the totals built from them, are left out (—) rather than shown wrong; the year to date is complete. To have them, take the income and expenses out of the opening entry {entries} of {date}: bring in those up to the end of the previous quarter as an opening entry dated {from}, and the rest as entries dated in {period}."
);

const INTERIM_NOTE =
  "An interim statement is for one quarter of the fiscal year (the fourth too) or its first half (Circular 99, Art. 15(2)); the printed form gives the annual form's lines, so they are read as on it.";

/* ------------------------------------------------------------------ */
/* B01a-DN                                                              */
/* ------------------------------------------------------------------ */

const profit = (extra: Partial<AccountTerm>): AccountTerm[] => [
  {
    prefixes: ['4212', '911'],
    measure: 'balance',
    side: 'net',
    sign: -1,
    ...extra,
  },
  {
    rootTypes: ['Income', 'Expense'],
    measure: 'balance',
    side: 'net',
    sign: -1,
    ...extra,
  },
];

function b01aLine(l: FormLine): FormLine {
  if (l.code === '100') {
    return {
      ...l,
      source: { kind: 'formula', expression: INTERIM_READINGS.b01a100 },
    };
  }
  if (l.code === '420') {
    // The whole of 421 (and the profit not yet closed): 420a + 420b.
    return {
      ...l,
      source: {
        kind: 'accounts',
        terms: [
          { prefixes: ['4211'], measure: 'balance', side: 'net', sign: -1 },
          ...profit({}),
        ],
      },
    };
  }
  if (l.code === '420a') {
    return {
      ...l,
      memo: true,
      source: { kind: 'formula', expression: '420 - 420b' },
    };
  }
  if (l.code === '420b') {
    return {
      ...l,
      source: {
        kind: 'accounts',
        terms: [
          // Số đầu năm: as on the annual form (4212, and any profit not
          // yet closed).
          ...profit({ columns: ['opening'] }),
          // The reporting period's profit: its income and expense,
          // without closing entries (B02a-DN's 60).
          {
            rootTypes: ['Income', 'Expense'],
            measure: 'movement',
            side: 'net',
            sign: -1,
            columns: ['current'],
            reportingPeriod: true,
          },
        ],
      },
    };
  }
  return l;
}

export const VN_B01A_DN: FormDefinition = {
  ...VN_B01_DN,
  id: 'VN-B01a-DN',
  name: L(
    'Báo cáo tình hình tài chính giữa niên độ (Dạng đầy đủ) (Mẫu số B01a-DN)',
    'Interim statement of financial position, full (form B01a-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B01a-DN (dạng đầy đủ)',
  statusNote: `${VN_B01_DN.statusNote!.replace(
    'B01-DN:',
    `B01a-DN: ${INTERIM_NOTE} 420b is the profit after tax arising in the period (its income and expense, without closing entries, as on B02a-DN) and 420a the rest of 420, as Appendix IV reads them on a quarter's statement; in Số đầu năm, as on the annual form. As on B01-DN:`
  )}`,
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối {unit}', 'End of {unit}'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  // 420b's period: closing entries and entries on 911 left out.
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  lines: VN_B01_DN.lines.map(b01aLine),
  interim: { readings: [READING_B01A_100, READING_LONG_YEAR], set: 'full' },
};

/* ------------------------------------------------------------------ */
/* B02a-DN, B03a-DN                                                     */
/* ------------------------------------------------------------------ */

const THIS_YEAR = L('{period} - Năm nay', '{period}, this year');
const LAST_YEAR = L('{period} - Năm trước', '{period}, last year');
const YTD = L(
  'Luỹ kế từ đầu năm đến cuối {unit} này - Năm nay',
  'Year to the end of this {unit}, this year'
);
const YTD_LAST = L(
  'Luỹ kế từ đầu năm đến cuối {unit} này - Năm trước',
  'Year to the end of this {unit}, last year'
);

export const VN_B02A_DN: FormDefinition = {
  ...VN_B02_DN,
  id: 'VN-B02a-DN',
  name: L(
    'Báo cáo kết quả hoạt động kinh doanh giữa niên độ (Dạng đầy đủ) (Mẫu số B02a-DN)',
    'Interim income statement, full (form B02a-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B02a-DN (dạng đầy đủ)',
  statusNote: `${VN_B02_DN.statusNote!.replace(
    'B02-DN:',
    `B02a-DN: ${INTERIM_NOTE} The period and the same dates a year earlier, then the year to the period's end and the same a year earlier. As on B02-DN:`
  )}`,
  columns: ['current', 'comparative', 'ytd', 'ytdComparative'],
  columnLabels: {
    current: THIS_YEAR,
    comparative: LAST_YEAR,
    ytd: YTD,
    ytdComparative: YTD_LAST,
  },
  interim: {
    readings: [READING_HALF_YEAR_COLUMNS, READING_LONG_YEAR],
    set: 'full',
  },
};

export const VN_B03A_DN: FormDefinition = {
  ...VN_B03_DN,
  id: 'VN-B03a-DN',
  name: L(
    'Báo cáo lưu chuyển tiền tệ giữa niên độ (Dạng đầy đủ) (Theo phương pháp gián tiếp) (Mẫu số B03a-DN)',
    'Interim cash flow statement, full, indirect method (form B03a-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B03a-DN (dạng đầy đủ, phương pháp gián tiếp)',
  statusNote: `${VN_B03_DN.statusNote!.replace(
    'B03-DN:',
    `B03a-DN: ${INTERIM_NOTE} The printed form has the year to date only (this year and last). As on B03-DN:`
  )}`,
  columns: ['ytd', 'ytdComparative'],
  columnLabels: { ytd: YTD, ytdComparative: YTD_LAST },
  interim: { readings: [READING_LONG_YEAR], set: 'full' },
};

/* ------------------------------------------------------------------ */
/* The condensed set (dạng tóm lược): B01b-DN, B02b-DN, B03b-DN        */
/* ------------------------------------------------------------------ */
// core2 r136. The company chooses the full or the condensed set (Art.
// 16(1)); Pacioli stores no choice: both are listed, and the one read or
// printed is the one chosen (plan §7). A condensed form evaluates the full
// form's lines and shows its own (shownLines), so its figures are the full
// form's, line for line.

export const READING_B02B_31 = {
  question: 'Q-110-6',
  words: asked(
    'mã số 31 của B02b-DN là "Doanh thu hoạt động tài chính và thu nhập khác". Pacioli lấy tổng mã số 22 (doanh thu hoạt động tài chính) và 31 (thu nhập khác) của B02-DN.',
    'the condensed B02b-DN\'s 31 reads "financial income and other income". Pacioli takes B02-DN\'s 22 (financial income) and 31 (other income) together.'
  ),
};
export const READING_B03B_62 = {
  question: 'Q-110-7',
  words: asked(
    'mã số 62 của B03b-DN (ảnh hưởng của việc tái phân loại các khoản tương đương tiền cuối kỳ) không có trên mẫu năm B03-DN. Pacioli để trống: Pacioli không phân biệt các khoản tương đương tiền với các khoản tiền gửi khác.',
    "B03b-DN's 62 (the effect of reclassifying cash equivalents at the period's end) isn't on the annual B03-DN. Pacioli leaves it empty: it doesn't tell cash equivalents from other deposits."
  ),
};
export const READING_B09A_NUMBERING = {
  question: 'Q-110-9',
  words: asked(
    'mẫu B09a-DN in từ mục IV sang mục VI, không có mục V. Pacioli giữ cách đánh số như mẫu in.',
    'the printed B09a-DN goes from section IV to VI, with no V. Pacioli keeps the numbering as printed.'
  ),
};

const CONDENSED_NOTE =
  "The condensed set (dạng tóm lược): the company chooses it or the full set (Circular 99, Art. 16(1)); its lines are the full form's, read the same way.";

/** A full form's line with the condensed form's own label. */
const relabel = (
  lines: FormLine[],
  labels: Record<string, [string, string]>
): FormLine[] =>
  lines.map((l) =>
    labels[l.code] ? { ...l, label: L(...labels[l.code]) } : l
  );

export const B01B_LINES = [
  '100',
  '110',
  '120',
  '130',
  '140',
  '150',
  '160',
  '200',
  '210',
  '220',
  '230',
  '240',
  '250',
  '260',
  '270',
  '280',
  '300',
  '310',
  '330',
  '400',
  '440',
];

export const VN_B01B_DN: FormDefinition = {
  ...VN_B01A_DN,
  id: 'VN-B01b-DN',
  name: L(
    'Báo cáo tình hình tài chính giữa niên độ (Dạng tóm lược) (Mẫu số B01b-DN)',
    'Interim statement of financial position, condensed (form B01b-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B01b-DN (dạng tóm lược)',
  statusNote: `${TT99_NOTE} B01b-DN: ${INTERIM_NOTE} ${CONDENSED_NOTE} Its 21 lines are B01a-DN's section totals, with the same codes.`,
  shownLines: B01B_LINES,
  // core2 r136b (Product/UX r136 S4-1): B01b's printed 100 includes 160, so
  // B01a's question (Q-110-8) isn't one here.
  interim: { readings: [READING_LONG_YEAR], set: 'condensed' },
};

// B02b's 31 is financial income and other income (Q-110-6): B02-DN's 31,
// other income, is kept as K31 underneath (40 = K31 − 32).
const b02bLines: FormLine[] = [
  ...VN_B02_DN.lines.map((l) =>
    l.code === '31'
      ? { ...l, code: 'K31' }
      : l.source.kind === 'formula'
      ? {
          ...l,
          source: {
            kind: 'formula' as const,
            expression: l.source.expression.replace(
              /(^|[^\w])31(?!\w)/g,
              '$1K31'
            ),
          },
        }
      : l
  ),
  {
    code: '31',
    label: L(
      '2. Doanh thu hoạt động tài chính và thu nhập khác',
      '2. Financial income and other income'
    ),
    level: 1,
    memo: true,
    source: { kind: 'formula', expression: '22 + K31' },
  },
];

export const VN_B02B_DN: FormDefinition = {
  ...VN_B02A_DN,
  id: 'VN-B02b-DN',
  name: L(
    'Báo cáo kết quả hoạt động kinh doanh giữa niên độ (Dạng tóm lược) (Mẫu số B02b-DN)',
    'Interim income statement, condensed (form B02b-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B02b-DN (dạng tóm lược)',
  statusNote: `${TT99_NOTE} B02b-DN: ${INTERIM_NOTE} ${CONDENSED_NOTE} 01, 50 and 60 are B02a-DN's; 31 is B02-DN's 22 and 31 together, as Pacioli reads the printed words.`,
  lines: relabel(b02bLines, {
    '01': [
      '1. Doanh thu bán hàng và cung cấp dịch vụ',
      '1. Revenue from sales and services',
    ],
    '50': [
      '3. Tổng lợi nhuận kế toán trước thuế',
      '3. Accounting profit before tax',
    ],
    '60': [
      '4. Lợi nhuận sau thuế thu nhập doanh nghiệp',
      '4. Profit after corporate income tax',
    ],
  }),
  shownLines: ['01', '31', '50', '60'],
  interim: {
    readings: [READING_B02B_31, READING_HALF_YEAR_COLUMNS, READING_LONG_YEAR],
    set: 'condensed',
  },
};

// B03b's 62 (Q-110-7) is new: empty, and 70 = 50 + 60 + 61 + 62.
const b03bLines: FormLine[] = [
  ...VN_B03_DN.lines.map((l) =>
    l.code === '70'
      ? {
          ...l,
          source: { kind: 'formula' as const, expression: '50 + 60 + 61 + 62' },
        }
      : l
  ),
  {
    code: '62',
    label: L(
      '7. Ảnh hưởng của việc tái phân loại các khoản tương đương tiền cuối kỳ',
      "7. Effect of reclassifying cash equivalents at the period's end"
    ),
    level: 0,
    source: {
      kind: 'none',
      reason:
        "Pacioli doesn't tell cash equivalents (deposits of up to 3 months) from other deposits, so it has no reclassification to show.",
    },
  },
];

export const VN_B03B_DN: FormDefinition = {
  ...VN_B03A_DN,
  id: 'VN-B03b-DN',
  name: L(
    'Báo cáo lưu chuyển tiền tệ giữa niên độ (Dạng tóm lược) (Mẫu số B03b-DN)',
    'Interim cash flow statement, condensed (form B03b-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B03b-DN (dạng tóm lược)',
  statusNote: `${TT99_NOTE} B03b-DN: ${INTERIM_NOTE} ${CONDENSED_NOTE} The quarter and the year to date, this year and last, as printed; 62 is empty.`,
  columns: ['current', 'comparative', 'ytd', 'ytdComparative'],
  columnLabels: {
    current: THIS_YEAR,
    comparative: LAST_YEAR,
    ytd: YTD,
    ytdComparative: YTD_LAST,
  },
  lines: relabel(b03bLines, {
    '20': [
      '1. Lưu chuyển tiền thuần từ hoạt động kinh doanh',
      '1. Net cash from operating activities',
    ],
    '30': [
      '2. Lưu chuyển tiền thuần từ hoạt động đầu tư',
      '2. Net cash from investing activities',
    ],
    '40': [
      '3. Lưu chuyển tiền thuần từ hoạt động tài chính',
      '3. Net cash from financing activities',
    ],
    '50': [
      '4. Lưu chuyển tiền thuần trong kỳ (50 = 20 + 30 + 40)',
      '4. Net cash flow for the period',
    ],
    '60': [
      '5. Tiền và tương đương tiền đầu kỳ',
      '5. Cash and cash equivalents at the start',
    ],
    '61': [
      '6. Ảnh hưởng của thay đổi tỷ giá hối đoái quy đổi ngoại tệ',
      '6. Effect of exchange rate changes',
    ],
    '70': [
      '8. Tiền và tương đương tiền cuối kỳ (70 = 50 + 60 + 61 + 62)',
      '8. Cash and cash equivalents at the end',
    ],
  }),
  shownLines: ['20', '30', '40', '50', '60', '61', '62', '70'],
  fullForm: 'B03a-DN',
  interim: {
    readings: [READING_B03B_62, READING_HALF_YEAR_COLUMNS, READING_LONG_YEAR],
    set: 'condensed',
  },
};

/* ------------------------------------------------------------------ */
/* B09a-DN, Bản thuyết minh Báo cáo tài chính chọn lọc                  */
/* ------------------------------------------------------------------ */

const NARRATIVE =
  'Thuyết minh bằng lời, do kế toán viết. Narrative: for the accountant to write; Pacioli does not fill it.';
const SECTION = 'Section heading.';
const note = (
  code: string,
  local: string,
  en: string,
  reason = NARRATIVE,
  level = 1,
  fill = fillFor(reason)
): FormLine => ({
  code,
  label: L(local, en),
  level,
  memo: true,
  source: { kind: 'none', reason },
  ...(fill ? { fill } : {}),
});
const section = (code: string, local: string, en: string) =>
  note(code, local, en, SECTION, 0);
/** Pacioli's own words: the company's facts, or where the figures are. */
const filled = (
  code: string,
  local: string,
  en: string,
  reason: string,
  words: [string, string]
) => note(code, local, en, reason, 1, L(...words));

export const VN_B09A_DN: FormDefinition = {
  id: 'VN-B09a-DN',
  country: 'Vietnam',
  name: L(
    'Bản thuyết minh Báo cáo tài chính chọn lọc (Mẫu số B09a-DN)',
    'Selected notes to the interim financial statements (form B09a-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 15, 16, 17 và Phụ lục IV, Mẫu số B09a-DN (cho cả dạng đầy đủ và dạng tóm lược)',
  status: 'preview',
  statusNote: `${TT99_NOTE} B09a-DN: ${INTERIM_NOTE} The selected notes go with the full and the condensed set alike. They hold no figures: Pacioli fills the fiscal year, the currency and the regime (II.1, II.2, III.1), and says where the equity movements and the dividends paid are (VI.3, VI.6). The accountant writes the rest; each such line says so.`,
  kind: 'period',
  columns: ['current'],
  columnLabels: { current: L('{period}', '{period}') },
  csvHeaders: { label: 'Nội dung', code: 'Mục', note: 'Ghi chú' },
  coverage: { rootTypes: [] },
  appliesTo: VN_B01_DN.appliesTo,
  lines: [
    section('I', 'I. Đặc điểm hoạt động của doanh nghiệp', 'I. The business'),
    note('I.1', '1. Hình thức sở hữu vốn', '1. Ownership'),
    note('I.2', '2. Lĩnh vực kinh doanh', '2. Field of business'),
    note('I.3', '3. Ngành nghề kinh doanh', '3. Lines of business'),
    note(
      'I.4',
      '4. Đặc điểm hoạt động kinh doanh của doanh nghiệp trong kỳ kế toán có ảnh hưởng đến Báo cáo tài chính',
      '4. What in the period bears on the statements'
    ),
    section(
      'II',
      'II. Kỳ kế toán, đơn vị tiền tệ sử dụng trong kế toán',
      'II. Accounting period and currency'
    ),
    filled(
      'II.1',
      '1. Kỳ kế toán năm',
      '1. The fiscal year',
      "Pacioli fills this from the company's fiscal year.",
      [
        'Bắt đầu từ ngày {fiscalYearStart} kết thúc vào ngày {fiscalYearEnd}.',
        'From {fiscalYearStart} to {fiscalYearEnd}.',
      ]
    ),
    filled(
      'II.2',
      '2. Đơn vị tiền tệ sử dụng trong kế toán',
      '2. The currency of the books',
      "Pacioli fills this from the company's currency.",
      ['{currency}.', '{currency}.']
    ),
    section(
      'III',
      'III. Chuẩn mực và chế độ kế toán áp dụng',
      'III. Standards and regime applied'
    ),
    filled(
      'III.1',
      '1. Chế độ kế toán áp dụng',
      '1. The accounting regime',
      'Pacioli fills this: the form applies to a company on Circular 99 only.',
      [
        'Chế độ kế toán doanh nghiệp ban hành theo Thông tư số 99/2025/TT-BTC.',
        'The enterprise accounting regime of Circular 99/2025/TT-BTC.',
      ]
    ),
    note(
      'III.2',
      '2. Tuyên bố về việc tuân thủ Chuẩn mực kế toán Việt Nam và Chế độ kế toán',
      '2. Statement of compliance with the Vietnamese standards and regime'
    ),
    note('III.3', '3. Hình thức kế toán áp dụng', '3. The bookkeeping form'),
    note(
      'IV',
      'IV. Các chính sách kế toán áp dụng',
      'IV. Accounting policies: the same as in the latest annual statements, or what changed and its effect',
      NARRATIVE,
      0
    ),
    section(
      'VI',
      'VI. Các sự kiện hoặc giao dịch trọng yếu trong kỳ kế toán giữa niên độ',
      'VI. Significant events and transactions in the interim period'
    ),
    note(
      'VI.1',
      '1. Tính thời vụ hoặc tính chu kỳ của các hoạt động kinh doanh trong kỳ',
      '1. Seasonality or cycles of the business in the period'
    ),
    note(
      'VI.2',
      '2. Các khoản mục không bình thường do tính chất, quy mô hoặc tác động',
      '2. Items unusual in nature, size or effect'
    ),
    filled(
      'VI.3',
      '3. Biến động trong nguồn vốn chủ sở hữu, lũy kế đến ngày lập báo cáo',
      "3. Movement in owners' equity, to the statements' date",
      "A pointer: the figures are on the interim statement of financial position and the period's changes in equity.",
      [
        'Xem B01a-DN hoặc B01b-DN, mã số 400, và báo cáo biến động vốn chủ sở hữu của kỳ; kế toán viết phần thuyết minh.',
        "See B01a-DN or B01b-DN, line 400, and the period's changes in equity; the accountant writes the note.",
      ]
    ),
    note(
      'VI.4',
      '4. Thay đổi trong các ước tính kế toán có ảnh hưởng trọng yếu',
      '4. Changes in estimates with a material effect'
    ),
    note(
      'VI.5',
      '5. Phát hành, mua lại và hoàn trả các chứng khoán nợ và chứng khoán vốn',
      '5. Debt and equity securities issued, bought back or repaid'
    ),
    filled(
      'VI.6',
      '6. Cổ tức đã trả (tổng số hay trên mỗi cổ phần)',
      '6. Dividends paid (in total or per share)',
      'A pointer: the figures are the movement on 332 and 421 in the period.',
      [
        'Xem biến động tài khoản 332 và 421 trong kỳ trên sổ cái, và B03a-DN, mã số 36; kế toán viết phần thuyết minh.',
        'See the movement on accounts 332 and 421 in the period, in the ledger, and B03a-DN, line 36; the accountant writes the note.',
      ]
    ),
    note(
      'VI.7',
      '7. Doanh thu và kết quả kinh doanh bộ phận (công ty niêm yết)',
      '7. Segment revenue and results (a listed company)'
    ),
    note(
      'VI.8',
      '8. Sự kiện trọng yếu sau ngày kết thúc kỳ kế toán giữa niên độ',
      '8. Material events after the interim period'
    ),
    note(
      'VI.9',
      '9. Thay đổi trong các khoản nợ tiềm tàng hoặc tài sản tiềm tàng',
      '9. Changes in contingent liabilities or assets'
    ),
    note('VI.10', '10. Các thông tin khác', '10. Other information'),
  ],
  interim: { readings: [READING_B09A_NUMBERING, READING_LONG_YEAR] },
};

export const VN_TT99_INTERIM: readonly FormDefinition[] = [
  VN_B01A_DN,
  VN_B02A_DN,
  VN_B03A_DN,
  // core2 r136: the condensed set, and the selected notes.
  VN_B01B_DN,
  VN_B02B_DN,
  VN_B03B_DN,
  VN_B09A_DN,
];
