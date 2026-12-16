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
 * The e-invoice duty (Decree 141 Art. 1(2), Decree 68's new Art. 8(5)): over
 * 1 billion a year, e-invoices with the tax authority's code, or generated
 * from a cash register connected to it; with several locations, the
 * location's code on each invoice; a household new under Art. 9, or under
 * 1 billion last year, that passes it cumulatively this year registers
 * "trong thời gian 30 ngày kể từ ngày cuối cùng của kỳ tính thuế có doanh
 * thu lũy kế trên 01 tỷ đồng". #140 (task hh6): the tax period is Decree
 * 68 Art. 10(1)'s: a quarter with a year's revenue of 50 billion or less,
 * a month above. A household that crosses had last year at 1 billion or
 * less, so its period is always the quarter (Art. 9(2) says the same of a
 * new business): `householdEinvoiceRegistration` works out the date.
 *
 * From 1 July 2026 (Decree 254/2026 Art. 43(1)), Decree 254 Art. 6(1)(d)
 * adds a trigger whatever the revenue (selling an asset whose ownership or
 * use must be registered), and Art. 6(1)(c) puts the sectors selling
 * straight to consumers on e-invoices from a cash register. In words only:
 * Pacioli keeps neither the sector nor the asset's registration.
 *
 * Read on the signed texts in the Official Gazette (Công báo): Decree 68
 * (No. 152, 19/03/2026), Decree 141 (No. 272, 14/05/2026), Decree 254
 * (No. 402, 16/07/2026).
 *
 * The warning as revenue nears the threshold is Pacioli's own rule, not a
 * law's: from 80 % of it.
 */
/**
 * #140 (task hh6): the signed PDFs in the Official Gazette (Công báo) that
 * the household tables cite, each from its text's page on
 * congbao.chinhphu.vn.
 */
const GAZETTE = 'https://congbaocdn.chinhphu.vn/180507251028987904/2026';
export const HOUSEHOLD_GAZETTE = {
  /** Decree 68/2026/NĐ-CP, Công báo No. 152, 19/03/2026. */
  nd68: `${GAZETTE}/3/18/469047-1773796836_v1_1773803477_signed.pdf`,
  /** Decree 141/2026/NĐ-CP, Công báo No. 272, 14/05/2026. */
  nd141: `${GAZETTE}/5/14/469455-1778231931_v1_1778720623_signed.pdf`,
  /** Decree 254/2026/NĐ-CP, Công báo No. 402, 16/07/2026. */
  nd254: `${GAZETTE}/7/16/469957-1784171406_v1_1784174327_signed.pdf`,
  /** Circular 152/2025/TT-BTC, Công báo No. 51, 23/01/2026. */
  tt152: `${GAZETTE}/1/28/final-152signed-17695739990221209521402.pdf`,
  /** Circular 18/2026/TT-BTC, Công báo No. 159, 25/03/2026. */
  tt18: `${GAZETTE}/3/24/469080-1774341054_v1_1774343681_signed.pdf`,
  /** Circular 50/2026/TT-BTC, Công báo No. 288, 29/05/2026. */
  tt50: `${GAZETTE}/5/29/469544-1779683499_v1_1780016821_signed.pdf`,
  /** Law 109/2025/QH15 (PIT), Công báo No. 37, 22/01/2026. */
  pit109: `${GAZETTE}/1/24/109signed-17692403594311667615452.pdf`,
  /** Law 09/2026/QH16, Công báo No. 286, 27/05/2026. */
  l09: `${GAZETTE}/5/27/469536-1779329464_v1_1779843299_signed.pdf`,
  /** Circular 69/2025/TT-BTC, Công báo No. 923+924, 18/07/2025. */
  tt69: 'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/7/45440/57458-1-2025923-92469-2025-tt-btc.pdf',
  /** Decree 398/2026/NĐ-CP, Công báo No. 576, 11/11/2026. */
  nd398: `${GAZETTE}/11/11/470896-1794216465_v1_1794358991_signed.pdf`,
  /** Law 48/2024/QH15 (VAT), Công báo No. 1527+1528, 29/12/2024 (task vs1). */
  vat48:
    'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2024/11/43576/53720-1-20241527-152848-2024-qh15.pdf',
  /** Decree 181/2025/NĐ-CP (VAT), Công báo No. 899+900, 16/07/2025 (task vs1). */
  nd181:
    'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/7/45379/57344-1-2025899-900181-2025-nd-cp.pdf',
  /** Decree 174/2025/NĐ-CP (the temporary VAT cut), Công báo No. 895+896, 15/07/2025 (task vn12). */
  nd174:
    'https://congbaocdn.chinhphu.vn/CongBaoCP/VanBan/2025/6/45374/57334-1-2025895-896174-2025-nd-cp.pdf',
  /** Decree 252/2026/NĐ-CP (tax administration), Công báo No. 401, 16/07/2026 (task vs1). */
  nd252: `${GAZETTE}/7/16/469958-1784169386_v1_1784170386_signed.pdf`,
} as const;

/**
 * task hh6 (item 2): the day the household lists' sources were last
 * looked for on the Gazette; a text not found there stays `secondary`,
 * and its list says so (the lead, 12-15).
 */
export const HOUSEHOLD_GAZETTE_CHECKED_ON = '2026-12-16';
export const householdNotFound = (texts: string) =>
  `${texts}: the signed text wasn’t found on the Official Gazette (congbao.chinhphu.vn) as of ${HOUSEHOLD_GAZETTE_CHECKED_ON}, so it is read from a reproduction (secondary).`;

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
    // #140 (task hh6): Decree 68 as issued, its signed text in the Gazette.
    url: HOUSEHOLD_GAZETTE.nd68,
    note: 'Replaced from 1 January 2026 by Decree 141/2026 Art. 1(1) and Art. 3. Read in the signed text of Decree 68/2026 in the Official Gazette (Công báo No. 152, 19/03/2026).',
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
    url: HOUSEHOLD_GAZETTE.nd141,
    note: 'Replaces "500 triệu đồng" with "01 tỷ đồng" in Decree 68/2026; read in the signed text of Decree 141/2026 in the Official Gazette (Công báo No. 272, 14/05/2026).',
  },
];

/**
 * The table is checked from and through these days; other years are refused.
 * Task vn12 (#112): 2027 read on 2026-12-16 (team/task/vn12/law-2027.md).
 * Decree 141 Art. 1(1) has no end date, no later text in the Gazette changes
 * it, and Law 33/2026 (from 2027) leaves the threshold alone.
 */
export const HOUSEHOLD_THRESHOLD_CHECKED = {
  from: '2026-01-01',
  through: '2027-12-31',
};

/** Pacioli's warning rule: near from this share of the threshold. */
export const HOUSEHOLD_NEAR_SHARE = 0.8;

export const HOUSEHOLD_NEAR_RULE = {
  en: "Near: revenue for the year to date at 80% of the threshold or more (Pacioli's own warning, not a rule of law).",
  vi: 'Sắp đến ngưỡng: doanh thu từ đầu năm đạt từ 80% ngưỡng trở lên (cảnh báo của Pacioli, không phải quy định pháp luật).',
  pl: 'Blisko progu: przychód od początku roku wynosi co najmniej 80% progu (ostrzeżenie Pacioli, nie przepis prawa).',
};

export const HOUSEHOLD_EINVOICE_DUTY = {
  en: "Revenue over 1 billion đồng a year: issue e-invoices with the tax authority's code, or e-invoices generated from a cash register connected to the tax authority; with several locations, put the location's code on each invoice. A household new this year, or at or under 1 billion last year, that passes it this year registers for them within 30 days of the end of the quarter in which its revenue for the year passed 1 billion (Decree 141/2026 Art. 1(2); the quarter: Decree 68/2026 Art. 10(1)), unless it had already registered.",
  vi: 'Doanh thu trên 01 tỷ đồng/năm: sử dụng hóa đơn điện tử có mã của cơ quan thuế, hoặc hóa đơn điện tử khởi tạo từ máy tính tiền có kết nối dữ liệu với cơ quan thuế; nhiều địa điểm kinh doanh thì ghi mã địa điểm trên từng hóa đơn. Hộ mới ra kinh doanh, hoặc năm trước chưa trên 01 tỷ đồng, mà trong năm doanh thu lũy kế trên 01 tỷ đồng thì đăng ký sử dụng hóa đơn điện tử trong thời gian 30 ngày kể từ ngày cuối cùng của quý có doanh thu lũy kế trên 01 tỷ đồng (Nghị định 141/2026, Điều 1 khoản 2; kỳ tính thuế theo quý: Nghị định 68/2026, Điều 10 khoản 1), trừ trường hợp đã đăng ký từ trước.',
  pl: 'Przychód powyżej 1 mld đồng rocznie: e-faktury z kodem urzędu skarbowego albo z kasy fiskalnej połączonej z urzędem; przy kilku lokalizacjach kod lokalizacji na każdej fakturze. Gospodarstwo nowe w tym roku lub mające nie więcej niż 1 mld w zeszłym roku, które przekroczy go w tym roku, rejestruje się w ciągu 30 dni od końca kwartału, w którym przychód za rok przekroczył 1 mld (dekret 141/2026 art. 1 ust. 2; kwartał: dekret 68/2026 art. 10 ust. 1), chyba że zarejestrowało się już wcześniej.',
};

/** Decree 254/2026 is in force from this day (its Art. 43(1)). */
export const HOUSEHOLD_ND254_FROM = '2026-07-01';

/**
 * #140 (task hh6): Decree 254/2026 Art. 6(1)(c)–(d), from 1 July 2026,
 * whatever the revenue. Words only: Pacioli keeps neither the sector nor
 * whether an asset sold must be registered.
 */
export const HOUSEHOLD_EINVOICE_OTHER_TRIGGERS = {
  en: 'From 1 July 2026, whatever your revenue: selling an asset whose ownership or use must be registered (for example a house, land use rights or a vehicle) also needs e-invoices with the tax authority’s code or from a connected cash register (Decree 254/2026 Art. 6(1)(d)). Selling straight to consumers in a shopping centre or supermarket, in retail (not cars, motorbikes or other motor vehicles), food and drink, a restaurant, a hotel, passenger transport or road-transport support, arts, amusement and entertainment, cinemas or other personal services means e-invoices from a cash register (Art. 6(1)(c)), unless you have already registered for e-invoices with the tax authority’s code.',
  vi: 'Từ ngày 01/07/2026, không phụ thuộc doanh thu: hộ bán tài sản phải đăng ký quyền sở hữu, quyền sử dụng (ví dụ nhà, quyền sử dụng đất, xe) cũng phải áp dụng hóa đơn điện tử có mã của cơ quan thuế hoặc khởi tạo từ máy tính tiền có kết nối dữ liệu với cơ quan thuế (Nghị định 254/2026, Điều 6 khoản 1 điểm d). Hộ bán hàng hóa, cung cấp dịch vụ trực tiếp đến người tiêu dùng (trung tâm thương mại, siêu thị, bán lẻ (trừ ô tô, mô tô, xe máy và xe có động cơ khác), ăn uống, nhà hàng, khách sạn, vận tải hành khách, dịch vụ hỗ trợ trực tiếp cho vận tải đường bộ, nghệ thuật, vui chơi, giải trí, chiếu phim, dịch vụ phục vụ cá nhân khác) sử dụng hóa đơn điện tử từ máy tính tiền (điểm c), trừ khi đã đăng ký sử dụng hóa đơn điện tử có mã của cơ quan thuế.',
  pl: 'Od 1 lipca 2026, bez względu na przychód: sprzedaż składnika, którego własność lub prawo użytkowania podlega rejestracji (na przykład dom, prawo do użytkowania gruntu, pojazd), też wymaga e-faktur z kodem urzędu albo z połączonej kasy fiskalnej (dekret 254/2026 art. 6 ust. 1 lit. d). Sprzedaż bezpośrednio konsumentom w centrum handlowym lub supermarkecie, w detalu (bez samochodów, motocykli i innych pojazdów silnikowych), gastronomii, restauracji, hotelu, przewozie osób lub usługach wspierających transport drogowy, sztuce, rozrywce, kinie albo innych usługach osobistych oznacza e-faktury z kasy fiskalnej (lit. c), chyba że zarejestrowano już e-faktury z kodem urzędu.',
};

/**
 * #140 (task hh6): the registration line once the year passes 1 billion
 * ({by} and {quarter} filled in by the caller; the page writes them its
 * own way).
 */
export const HOUSEHOLD_EINVOICE_REGISTRATION = {
  en: 'Register for e-invoices by {by}: 30 days after the end of {quarter}, the quarter your revenue for the year passed 1 billion đồng (Decree 141/2026 Art. 1(2)). Pacioli counts calendar days and doesn’t move the date for a weekend or holiday.',
  vi: 'Đăng ký sử dụng hóa đơn điện tử chậm nhất ngày {by}: 30 ngày kể từ ngày cuối cùng của {quarter}, quý doanh thu lũy kế trong năm vượt 01 tỷ đồng (Nghị định 141/2026, Điều 1 khoản 2). Pacioli tính theo ngày lịch, không dời ngày khi trùng ngày nghỉ.',
  pl: 'Zarejestruj się do e-faktur do {by}: 30 dni od końca {quarter}, kwartału, w którym przychód za rok przekroczył 1 mld đồng (dekret 141/2026 art. 1 ust. 2). Pacioli liczy dni kalendarzowe i nie przesuwa daty z powodu weekendu lub święta.',
};

/** A quarter in each language's words ("Q4 2026", "quý IV/2026", "IV kwartał 2026"). */
export function householdQuarterWords(year: number, q: number) {
  const roman = ['I', 'II', 'III', 'IV'][q - 1];
  return {
    en: `Q${q} ${year}`,
    vi: `quý ${roman}/${year}`,
    pl: `${roman} kwartał ${year}`,
  };
}

/** Days counted after the period's last day (Decree 141 Art. 1(2)). */
export const HOUSEHOLD_EINVOICE_REGISTRATION_DAYS = 30;

/**
 * #140 (task hh6): the registration deadline for a household whose year
 * passed 1 billion on `crossedOn`, last year being 1 billion or less. The
 * period is the quarter holding that day (Decree 68 Art. 10(1): monthly
 * only above 50 billion a year, which a household that was under 1 billion
 * last year doesn't file monthly on). "30 ngày kể từ ngày cuối cùng" is
 * counted from the day after the quarter's last day (Pacioli's reading),
 * on calendar days.
 */
export function householdEinvoiceRegistration(crossedOn: string) {
  const year = Number(crossedOn.slice(0, 4));
  const q = Math.floor((Number(crossedOn.slice(5, 7)) - 1) / 3) + 1;
  const from = `${year}-${String(q * 3 - 2).padStart(2, '0')}-01`;
  // The quarter's last day: the day before the next quarter's first.
  const end = new Date(Date.UTC(year, q * 3, 1));
  end.setUTCDate(end.getUTCDate() - 1);
  const to = end.toISOString().slice(0, 10);
  const by = new Date(end);
  by.setUTCDate(by.getUTCDate() + HOUSEHOLD_EINVOICE_REGISTRATION_DAYS);
  return {
    period: { kind: 'quarter' as const, key: `${year}-Q${q}`, from, to },
    by: by.toISOString().slice(0, 10),
    basis:
      'Decree 141/2026/NĐ-CP Art. 1(2) (Decree 68/2026 Art. 8(5)(c)); the quarter: Decree 68/2026 Art. 10(1)',
    url: HOUSEHOLD_GAZETTE.nd141,
  };
}
