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
    'mẫu in cột của quý và cột lũy kế từ đầu năm; với 6 tháng đầu năm, Pacioli hiển thị cả hai cặp cột, cùng số liệu của 6 tháng. Nếu báo cáo bán niên chỉ cần một cặp cột, cặp thứ hai sẽ được bỏ.',
    "the form prints a quarter's columns and the year to date's. For the first half, Pacioli shows both pairs, which hold the same six months. If a half-year statement takes one pair only, the second goes."
  ),
};

export const READING_B01A_100 = {
  question: 'Q-110-8',
  words: asked(
    'mẫu B01a-DN in công thức của mã số 100 không có mã số 160 (tài sản ngắn hạn khác), trong khi mẫu năm B01-DN và mẫu tóm lược B01b-DN có. Pacioli cộng cả 160, như mẫu năm.',
    'the printed B01a-DN sums 100 (current assets) without 160 (other current assets), while the annual B01-DN and the condensed B01b-DN include it. Pacioli includes it, as the annual form does.'
  ),
};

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
  interim: { readings: [READING_B01A_100] },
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
  interim: { readings: [READING_HALF_YEAR_COLUMNS] },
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
  // No issue number in owner-facing words: "#28's" is Pacioli's own.
  statusNote: `${VN_B03_DN.statusNote!.replace("#28's", "Pacioli's").replace(
    'B03-DN:',
    `B03a-DN: ${INTERIM_NOTE} The printed form has the year to date only (this year and last). As on B03-DN:`
  )}`,
  columns: ['ytd', 'ytdComparative'],
  columnLabels: { ytd: YTD, ytdComparative: YTD_LAST },
  interim: { readings: [] },
};

export const VN_TT99_INTERIM: readonly FormDefinition[] = [
  VN_B01A_DN,
  VN_B02A_DN,
  VN_B03A_DN,
];
