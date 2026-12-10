/**
 * Pacioli (#112 part 1, task 112): the revenue threshold of Vietnam's
 * household businesses, as a dated table citing each rule. Read for a year
 * only while the table is checked through it; any other year is refused.
 *
 * - Decree 68/2026/NĐ-CP (5 March 2026) as issued said 500 million đồng a
 *   year (Art. 3, 4, 8(1), 9, 10, 11(3), 12(1)–(2), 17(4), 18(3)).
 * - Decree 141/2026/NĐ-CP (29 April 2026) Art. 1(1) replaces it with 1
 *   billion đồng in each of those articles, in force from 1 January 2026
 *   (Art. 3): retroactive to the start of the year, so 500 million never
 *   applied to a 2026 day as the rule in force.
 *
 * The e-invoice duty (Decree 141 Art. 1(2), Decree 68's new Art. 8(5)), in
 * words only: over 1 billion a year, e-invoices with the tax authority's
 * code, or generated from a cash register connected to it; with several
 * locations, the location's code on each invoice; a household under 1
 * billion last year that passes it cumulatively this year registers
 * "trong thời gian 30 ngày kể từ ngày cuối cùng của kỳ tính thuế" in which
 * it passed. The tax period's length is Decree 68's (not read), so no date
 * is worked out.
 *
 * The warning as revenue nears the threshold is Pacioli's own rule, not a
 * law's: from 80 % of it.
 */
export interface HouseholdThresholdRow {
  /** đồng a year; revenue strictly over it crosses. */
  amount: number;
  from: string;
  /** Whether it is the rule in force (a replaced one stays in the table). */
  inForce: boolean;
  basis: string;
  /** The basis in the page's words (task 112 v2, Product/UX S3-4). */
  basisWords: { en: string; vi: string; pl: string };
  url: string;
  note: string;
}

export const HOUSEHOLD_THRESHOLDS: readonly HouseholdThresholdRow[] = [
  {
    amount: 500_000_000,
    from: '2026-01-01',
    inForce: false,
    basis: 'Decree 68/2026/NĐ-CP as issued (Art. 3 and others)',
    basisWords: {
      en: 'Decree 68/2026/NĐ-CP as issued',
      vi: 'Nghị định 68/2026/NĐ-CP (bản ban hành)',
      pl: 'Dekret 68/2026/NĐ-CP w pierwotnym brzmieniu',
    },
    // The figure Decree 141 Art. 1(1) replaces, read in Decree 141's text
    // (task 112 v2: no firm's page cited, as v0.4.8 milestone R1).
    url: 'https://expertis.vn/van-ban/nghi-dinh-141-2026-nd-cp-sua-doi-chinh-sach-thue-ho-ca-nhan-kinh-doanh/',
    note: 'Replaced from 1 January 2026 by Decree 141/2026 Art. 1(1) and Art. 3. Decree 68 itself not read: 500 million is the figure Decree 141 replaces, read in its text as reproduced on a private legal host, not the Official Gazette.',
  },
  {
    amount: 1_000_000_000,
    from: '2026-01-01',
    inForce: true,
    basis:
      'Decree 141/2026/NĐ-CP Art. 1(1), in force from 1 January 2026 (Art. 3)',
    basisWords: {
      en: 'Decree 141/2026/NĐ-CP, Art. 1(1), in force from 1 January 2026',
      vi: 'Nghị định 141/2026/NĐ-CP, Điều 1 khoản 1, hiệu lực từ 01/01/2026',
      pl: 'Dekret 141/2026/NĐ-CP, art. 1 ust. 1, obowiązuje od 1 stycznia 2026',
    },
    url: 'https://expertis.vn/van-ban/nghi-dinh-141-2026-nd-cp-sua-doi-chinh-sach-thue-ho-ca-nhan-kinh-doanh/',
    note: 'Replaces "500 triệu đồng" with "01 tỷ đồng" in Decree 68/2026; read as reproduced on a private legal host (expertis.vn), not the Official Gazette.',
  },
];

/** The table is checked from and through these days; other years are refused. */
export const HOUSEHOLD_THRESHOLD_CHECKED = {
  from: '2026-01-01',
  through: '2026-12-31',
};

/** Pacioli's warning rule: near from this share of the threshold. */
export const HOUSEHOLD_NEAR_SHARE = 0.8;

export const HOUSEHOLD_NEAR_RULE = {
  en: "Near: revenue for the year to date at 80% of the threshold or more (Pacioli's own warning, not a rule of law).",
  vi: 'Sắp đến ngưỡng: doanh thu từ đầu năm đạt từ 80% ngưỡng trở lên (cảnh báo của Pacioli, không phải quy định pháp luật).',
  pl: 'Blisko progu: przychód od początku roku wynosi co najmniej 80% progu (ostrzeżenie Pacioli, nie przepis prawa).',
};

export const HOUSEHOLD_EINVOICE_DUTY = {
  en: "Revenue over 1 billion đồng a year: issue e-invoices with the tax authority's code, or e-invoices generated from a cash register connected to the tax authority; with several locations, put the location's code on each invoice. A household under 1 billion last year that passes it this year registers within 30 days of the last day of the tax period in which it passed (Decree 141/2026 Art. 1(2)). Pacioli does not work out that date: the tax period is Decree 68/2026's, not yet read.",
  vi: 'Doanh thu trên 01 tỷ đồng/năm: sử dụng hóa đơn điện tử có mã của cơ quan thuế, hoặc hóa đơn điện tử khởi tạo từ máy tính tiền có kết nối chuyển dữ liệu với cơ quan thuế; nhiều địa điểm kinh doanh thì ghi mã địa điểm trên từng hóa đơn. Hộ năm trước dưới 01 tỷ đồng mà trong năm doanh thu lũy kế vượt 01 tỷ đồng thì đăng ký trong thời gian 30 ngày kể từ ngày cuối cùng của kỳ tính thuế có doanh thu vượt (Nghị định 141/2026, Điều 1 khoản 2). Pacioli chưa tính ngày này: kỳ tính thuế theo Nghị định 68/2026, chưa được đọc.',
  pl: 'Przychód powyżej 1 mld đồng rocznie: e-faktury z kodem urzędu skarbowego albo z kasy fiskalnej połączonej z urzędem; przy kilku lokalizacjach kod lokalizacji na każdej fakturze. Gospodarstwo poniżej 1 mld w zeszłym roku, które przekroczy go w tym roku, rejestruje się w ciągu 30 dni od ostatniego dnia okresu podatkowego, w którym przekroczyło (Dekret 141/2026 art. 1 ust. 2). Pacioli nie wylicza tej daty: okres podatkowy określa Dekret 68/2026, jeszcze nieprzeczytany.',
};
