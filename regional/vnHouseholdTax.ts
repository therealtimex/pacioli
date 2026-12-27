/**
 * Pacioli (#134, task hh2): the rates of Vietnam's household businesses
 * paying VAT and PIT as a % of revenue, as a dated table for 2026 and 2027. Read for
 * a day only while the table is checked through it; any other year is
 * refused.
 *
 * Read on 2026-12-13 as reproduced on a private legal host (expertis.vn),
 * and on 2026-12-15 (tasks hh6 and vs1) against the signed texts in the
 * Official Gazette: every rate and threshold the same
 * (team/task/vs1/plan.md §1). Law 48/2024 is on the Gazette (Công báo
 * No. 1527+1528); its Art. 12(2) is untouched by Laws 90/2025 and
 * 149/2025. The 1 billion: Law 09/2026/QH16 Art. 1–2 lets the Government
 * set it; Decree 141/2026 Art. 1(1) does:
 *
 * - Law 48/2024/QH15 on VAT, Art. 12(2): (a2) households use the direct
 *   method on revenue; (b1) goods 1 %, (b2) services and construction
 *   without materials 5 %, (b3) production, transport, services tied to
 *   goods, construction with materials 3 %, (b4) other activities 2 %;
 *   (c) the base is the sales on the invoices, surcharges included.
 * - Circular 69/2025/TT-BTC Art. 5 and Appendix I: the activities of each
 *   VAT group (I.1 … I.4); Art. 5(2): a business with several rates
 *   declares each; one that cannot split its revenue by rate applies its
 *   highest rate to all of it.
 * - Law 109/2025/QH15 on PIT, Art. 7(3) (from tax year 2026, Art. 29(2)):
 *   the base is the revenue above the threshold (a); (b) goods 0.5 %;
 *   (c) services and construction without materials 2 %, asset leasing
 *   and insurance, lottery and multi-level agents 5 %; (d) production,
 *   transport, services tied to goods, construction with materials 1.5 %;
 *   (đ) digital content and services 5 %; (e) other 1 %.
 * - Decree 68/2026/NĐ-CP as consolidated in 25/2026/VBHN-BTC (with Decree
 *   141/2026): Art. 3 (no VAT at 1 billion or less a year; above it, VAT
 *   = rate × revenue); Art. 4(3) (the 1-billion allowance is deducted from
 *   the lines the owner chooses, "theo phương án có lợi nhất", at most 1
 *   billion a year, an unused part carrying to the other lines until it is
 *   used up); Art. 8(1)(a) 2nd paragraph (over 1 billion during the year:
 *   declare and pay from the quarter it passed); Art. 8(3)(a) (a quarterly
 *   return is due by the last day of the next quarter's first month).
 *
 * The reading (the lead's L-1, 12-13): VAT on all of the year's revenue
 * once it is over 1 billion, PIT on the part above the allowance, and
 * Circular 69's sector groups for both taxes. A preview until a Vietnamese
 * accountant has checked it (VN-Q1, VN-Q4).
 */

import {
  HOUSEHOLD_GAZETTE,
  HOUSEHOLD_GAZETTE_CHECKED_ON,
  householdNotFound,
} from 'regional/vnHousehold';
import { VN_VAT_CUT } from 'regional/vnVatCut';

export type HouseholdWords = { en: string; vi: string; pl: string };

export const HOUSEHOLD_SECTOR_GROUPS = [
  'goods',
  'services',
  'leasing',
  'agents',
  'production',
  'digital',
  'other',
] as const;
export type HouseholdSectorGroup = typeof HOUSEHOLD_SECTOR_GROUPS[number];

export interface HouseholdSectorGroupRow {
  key: HouseholdSectorGroup;
  /** Percent of revenue, as text ("0.5"). */
  vatPercent: string;
  pitPercent: string;
  /** Set when the VAT rate is not confirmed: no VAT figure is worked out. */
  vatUnconfirmed?: HouseholdWords;
  words: HouseholdWords;
  /** A short name that fits a closed select at 390 (Product/UX hh2 S3-4). */
  short: HouseholdWords;
  /** Circular 69 Appendix I's examples, in short. */
  examples: HouseholdWords;
  vatBasis: string;
  pitBasis: string;
  /** A reading the texts do not state outright (VN-Q4). */
  reading?: HouseholdWords;
}

const EXPERTIS = 'https://expertis.vn/van-ban';
const G = HOUSEHOLD_GAZETTE;
/**
 * task hh6 (item 2): each entry says its own `kind`; the signed texts are
 * the Official Gazette's (team/task/hh6/signed-reading.md). task vs1:
 * Law 48/2024 found there too, so every entry is signed
 * (team/task/vs1/plan.md).
 */
export const HOUSEHOLD_TAX_SOURCES = {
  vat: {
    text: 'Law 48/2024/QH15 on VAT, Art. 12(2), unchanged by Laws 90/2025 and 149/2025 (Công báo No. 1527+1528, 29/12/2024)',
    url: G.vat48,
    kind: 'primary' as const,
  },
  vatGroups: {
    text: 'Circular 69/2025/TT-BTC, Art. 5 and Appendix I (Công báo No. 923+924, 18/07/2025)',
    url: G.tt69,
    kind: 'primary' as const,
  },
  pit: {
    text: 'Law 109/2025/QH15 on PIT, Art. 7(3) (Công báo No. 37, 22/01/2026)',
    url: G.pit109,
    kind: 'primary' as const,
  },
  threshold: {
    text: 'Law 09/2026/QH16, Art. 1 and 2, from 01/01/2026: the Government sets the yearly revenue at or below which no PIT or VAT is due (Công báo No. 286, 27/05/2026)',
    url: G.l09,
    kind: 'primary' as const,
  },
  decree: {
    text: 'Decree 68/2026/NĐ-CP, Art. 3, 4(3) and 8 (Công báo No. 152, 19/03/2026)',
    url: G.nd68,
    kind: 'primary' as const,
  },
  amendment: {
    text: 'Decree 141/2026/NĐ-CP, Art. 1(1): 1 billion đồng in place of 500 million in Decree 68 (Công báo No. 272, 14/05/2026)',
    url: G.nd141,
    kind: 'primary' as const,
  },
  agentsVat: {
    text: 'Decree 181/2025/NĐ-CP, Art. 9(1)(a): no VAT on the commission of agents selling lottery tickets or insurance at the set price (Công báo No. 899+900, 16/07/2025)',
    url: G.nd181,
    kind: 'primary' as const,
  },
  readOn: HOUSEHOLD_GAZETTE_CHECKED_ON,
  kind: 'primary' as const,
};

export const HOUSEHOLD_SECTOR_GROUP_ROWS: readonly HouseholdSectorGroupRow[] = [
  {
    key: 'goods',
    short: { en: 'Selling goods', vi: 'Bán hàng hóa', pl: 'Sprzedaż towarów' },
    vatPercent: '1',
    pitPercent: '0.5',
    words: {
      en: 'Selling goods',
      vi: 'Phân phối, cung cấp hàng hóa',
      pl: 'Sprzedaż towarów',
    },
    examples: {
      en: 'Wholesale and retail of goods (not an agent’s commission)',
      vi: 'Bán buôn, bán lẻ hàng hóa (trừ hoa hồng đại lý)',
      pl: 'Hurt i detal towarów (bez prowizji agenta)',
    },
    vatBasis: 'Law 48/2024 Art. 12(2)(b1); Circular 69/2025 Appendix I.1',
    pitBasis: 'Law 109/2025 Art. 7(3)(b)',
  },
  {
    key: 'services',
    short: {
      en: 'Services (lodging too)',
      vi: 'Dịch vụ (cả lưu trú)',
      pl: 'Usługi (także noclegi)',
    },
    vatPercent: '5',
    pitPercent: '2',
    words: {
      en: 'Services, construction without materials (lodging too)',
      vi: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu (cả lưu trú)',
      pl: 'Usługi, budowa bez materiałów (także zakwaterowanie)',
    },
    examples: {
      en: 'Lodging, brokerage, advice, hairdressing, laundry, karaoke, installation without materials',
      vi: 'Lưu trú, môi giới, tư vấn, cắt tóc, giặt là, karaoke, lắp đặt không bao thầu nguyên vật liệu',
      pl: 'Zakwaterowanie, pośrednictwo, doradztwo, fryzjer, pralnia, karaoke, montaż bez materiałów',
    },
    vatBasis:
      'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2 (a)–(n)',
    pitBasis: 'Law 109/2025 Art. 7(3)(c)',
    reading: {
      en: 'Lodging is read as a service: VAT 5 % (Circular 69 Appendix I.2(a)) and PIT 2 %. No text names lodging’s PIT rate (VN-Q4a, for an accountant).',
      vi: 'Lưu trú được đọc là dịch vụ: thuế GTGT 5% (Thông tư 69 Phụ lục I.2(a)) và thuế TNCN 2%. Chưa có văn bản nêu rõ thuế suất TNCN của lưu trú (VN-Q4a, cần kế toán xác nhận).',
      pl: 'Zakwaterowanie odczytano jako usługę: VAT 5% (okólnik 69 zał. I.2(a)) i PIT 2%. Żaden tekst nie podaje stawki PIT dla zakwaterowania (VN-Q4a, do księgowego).',
    },
  },
  {
    key: 'leasing',
    short: {
      en: 'Renting out property',
      vi: 'Cho thuê tài sản',
      pl: 'Wynajem mienia',
    },
    vatPercent: '5',
    pitPercent: '5',
    words: {
      en: 'Renting out property or equipment',
      vi: 'Cho thuê tài sản',
      pl: 'Wynajem mienia',
    },
    examples: {
      en: 'Renting out houses, land, shops, warehouses, vehicles or machines without an operator (not lodging)',
      vi: 'Cho thuê nhà, đất, cửa hàng, kho bãi, phương tiện, máy móc không kèm người điều khiển (trừ lưu trú)',
      pl: 'Wynajem domów, gruntów, sklepów, magazynów, pojazdów lub maszyn bez operatora (bez zakwaterowania)',
    },
    vatBasis: 'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(o)',
    pitBasis: 'Law 109/2025 Art. 7(3)(c) (asset leasing)',
  },
  {
    key: 'agents',
    short: {
      en: 'Insurance, lottery agent',
      vi: 'Đại lý bảo hiểm, xổ số, đa cấp',
      pl: 'Agent ubezpieczeń, loterii',
    },
    vatPercent: '5',
    pitPercent: '5',
    // task vs1 (the lead's L-1 (a)): the signed Decree 181 settles two of
    // the three; the split waits for the accountant (VN-Q4b).
    vatUnconfirmed: {
      en: 'Insurance and lottery agents selling at the price the principal sets charge no VAT on their commission (Decree 181/2025 Art. 9(1)(a)); a multi-level sales agent’s commission is a service at 5 %. Pacioli shows no VAT figure for this group until an accountant confirms how to split it.',
      vi: 'Đại lý bảo hiểm, đại lý xổ số bán đúng giá bên giao đại lý quy định không phải tính thuế GTGT trên hoa hồng (Nghị định 181/2025 Điều 9 khoản 1 điểm a); hoa hồng đại lý bán hàng đa cấp là dịch vụ, tỷ lệ 5%. Pacioli chưa đưa số thuế GTGT cho nhóm này cho đến khi kế toán xác nhận cách tách.',
      pl: 'Agenci ubezpieczeniowi i loteryjni sprzedający po cenie ustalonej przez zleceniodawcę nie naliczają VAT od prowizji (dekret 181/2025 art. 9 ust. 1 lit. a); prowizja agenta sprzedaży wielopoziomowej to usługa, 5%. Pacioli nie podaje kwoty VAT dla tej grupy, dopóki księgowy nie potwierdzi podziału.',
    },
    words: {
      en: 'Insurance, lottery or multi-level sales agent',
      vi: 'Đại lý bảo hiểm, xổ số, bán hàng đa cấp',
      pl: 'Agent ubezpieczeniowy, loteryjny lub sprzedaży wielopoziomowej',
    },
    examples: {
      en: 'Commission as an insurance, lottery or multi-level sales agent',
      vi: 'Hoa hồng đại lý bảo hiểm, đại lý xổ số, bán hàng đa cấp',
      pl: 'Prowizja agenta ubezpieczeniowego, loteryjnego lub sprzedaży wielopoziomowej',
    },
    vatBasis:
      'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(d) (VN-Q4b)',
    pitBasis:
      'Law 109/2025 Art. 7(3)(c) (insurance, lottery and multi-level agents)',
  },
  {
    key: 'production',
    short: {
      en: 'Making, transport, food',
      vi: 'Sản xuất, vận tải, ăn uống',
      pl: 'Produkcja, transport, jedzenie',
    },
    vatPercent: '3',
    pitPercent: '1.5',
    words: {
      en: 'Making goods, transport, food and drink, construction with materials',
      vi: 'Sản xuất, vận tải, dịch vụ gắn với hàng hóa, ăn uống, xây dựng có bao thầu nguyên vật liệu',
      pl: 'Produkcja, transport, gastronomia, budowa z materiałami',
    },
    examples: {
      en: 'Manufacturing and processing, transport of goods or people, restaurants and cafés, repair of machines and vehicles, construction with materials',
      vi: 'Sản xuất, gia công, vận tải hàng hóa, hành khách, dịch vụ ăn uống, sửa chữa máy móc, phương tiện vận tải, xây dựng có bao thầu nguyên vật liệu',
      pl: 'Produkcja i przetwórstwo, transport towarów lub osób, restauracje i kawiarnie, naprawa maszyn i pojazdów, budowa z materiałami',
    },
    vatBasis: 'Law 48/2024 Art. 12(2)(b3); Circular 69/2025 Appendix I.3',
    pitBasis: 'Law 109/2025 Art. 7(3)(d)',
    reading: {
      en: 'Food and drink is in Circular 69’s 3 % group (Appendix I.3(đ)), so its PIT is read as 1.5 %, a service tied to goods.',
      vi: 'Dịch vụ ăn uống thuộc nhóm 3% của Thông tư 69 (Phụ lục I.3(đ)), nên thuế TNCN được đọc là 1,5% (dịch vụ có gắn với hàng hóa).',
      pl: 'Gastronomia jest w grupie 3% okólnika 69 (zał. I.3(đ)), więc PIT odczytano jako 1,5% (usługa związana z towarem).',
    },
  },
  {
    key: 'digital',
    short: {
      en: 'Digital content',
      vi: 'Nội dung, dịch vụ số',
      pl: 'Treści cyfrowe',
    },
    vatPercent: '5',
    pitPercent: '5',
    words: {
      en: 'Digital content and services (games, film, photos, music, ads)',
      vi: 'Nội dung, dịch vụ số (trò chơi, phim, ảnh, nhạc, quảng cáo số)',
      pl: 'Treści i usługi cyfrowe (gry, filmy, zdjęcia, muzyka, reklama)',
    },
    examples: {
      en: 'Digital information content, entertainment, games, digital film, photos, music and advertising',
      vi: 'Nội dung thông tin số, giải trí, trò chơi điện tử, phim, ảnh, nhạc, quảng cáo số',
      pl: 'Cyfrowe treści informacyjne, rozrywka, gry, filmy, zdjęcia, muzyka i reklama cyfrowa',
    },
    // task vs1 (L-2): I.2(e) is digital advertising only; games are (h),
    // other digital content (m).
    vatBasis:
      'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(e), (h) and (m)',
    pitBasis: 'Law 109/2025 Art. 7(3)(đ)',
  },
  {
    key: 'other',
    short: {
      en: 'Other business',
      vi: 'Kinh doanh khác',
      pl: 'Inna działalność',
    },
    vatPercent: '2',
    pitPercent: '1',
    words: {
      en: 'Other business',
      vi: 'Hoạt động kinh doanh khác',
      pl: 'Inna działalność',
    },
    examples: {
      en: 'Anything not in the groups above',
      vi: 'Hoạt động không thuộc các nhóm trên',
      pl: 'Wszystko spoza powyższych grup',
    },
    vatBasis: 'Law 48/2024 Art. 12(2)(b4); Circular 69/2025 Appendix I.4',
    pitBasis: 'Law 109/2025 Art. 7(3)(e)',
  },
];

/**
 * The table is checked from and through these days; other years are refused.
 * Task vn12 (#112): 2027 read row by row on 2026-12-16
 * (team/task/vn12/law-2027.md). The rates, bands and allowance have no end
 * date and Law 33/2026 leaves them alone; what it changes for 2027 is
 * `householdMethodRule`'s limit, and the temporary VAT cut ends with 2026.
 */
export const HOUSEHOLD_TAX_CHECKED = {
  from: '2026-01-01',
  through: '2027-12-31',
};

/** Above this a year, PIT must be on taxable income from the next year (ND68 Art. 4(5)(d)). */
export const HOUSEHOLD_REVENUE_METHOD_LIMIT = 3_000_000_000;

/**
 * Task vn12 (#189): Law 33/2026/QH16 (passed 20/11/2026) Art. 3(2)(a), the
 * new opening of the PIT law's Art. 7(3): from tax year 2027 (Art. 4(2)) an
 * individual in business with revenue over the threshold and up to 10
 * billion chooses PIT on income or on revenue. Read in a reproduction, the
 * key sentence the same in a second one; the signed text was not on the
 * Gazette or found on the Government's portal. Until it is read, Pacioli
 * doesn't treat the new limit as confirmed: between the two limits it says
 * so, picks no method and refuses none (the lead, 12-16).
 */
export const HOUSEHOLD_METHOD_LAW33 = {
  fromYear: 2027,
  limit: 10_000_000_000,
  text: 'Law 33/2026/QH16, Art. 3(2)(a) and 4(2): from tax year 2027, revenue up to 10 billion đồng a year may choose the PIT method',
  url: 'https://www.ketoanmaido.com/luat-so-332026qh16-sua-doi-bo-sung-luat-thue-tndn-thue-tncn-va-thue-su-dung-dat-phi-nong-nghiep',
  kind: 'secondary' as const,
  note: householdNotFound('Law 33/2026/QH16'),
};

/**
 * Which PIT method a year allows, by the revenue of the year before it
 * (Decree 68 Art. 4(5)(d)): `choice`, `income` (it must be on taxable
 * income) or `unsure` (the decree says income, Law 33 is reported to let
 * the owner choose).
 */
export type HouseholdMethodRule = 'choice' | 'unsure' | 'income';
export function householdMethodRule(
  year: number,
  revenueBefore: number
): HouseholdMethodRule {
  if (revenueBefore <= HOUSEHOLD_REVENUE_METHOD_LIMIT) return 'choice';
  if (year < HOUSEHOLD_METHOD_LAW33.fromYear) return 'income';
  return revenueBefore > HOUSEHOLD_METHOD_LAW33.limit ? 'income' : 'unsure';
}

/** The limit a year's `income` rule names, for the words. */
export const householdMethodLimitWords = (
  year: number
): { limit: HouseholdWords; basis: HouseholdWords } =>
  year < HOUSEHOLD_METHOD_LAW33.fromYear
    ? {
        limit: { en: '3 billion', vi: '03 tỷ', pl: '3 mld' },
        basis: {
          en: 'Decree 68/2026 Art. 4(5)(d)',
          vi: 'Nghị định 68/2026 Điều 4 khoản 5 điểm d',
          pl: 'dekret 68/2026 art. 4 ust. 5 lit. d',
        },
      }
    : {
        limit: { en: '10 billion', vi: '10 tỷ', pl: '10 mld' },
        basis: {
          en: 'Decree 68/2026 Art. 4(5)(d); Law 33/2026 Art. 3(2)',
          vi: 'Nghị định 68/2026 Điều 4 khoản 5 điểm d; Luật 33/2026 Điều 3 khoản 2',
          pl: 'dekret 68/2026 art. 4 ust. 5 lit. d; ustawa 33/2026 art. 3 ust. 2',
        },
      };

/**
 * Task vn12 (#189, the lead 12-16): Pacioli told households over 3 billion
 * to move to PIT on taxable income from 2027. A change that starts on this
 * one day can be taken back until the first 2027 return is due (Q1's, by
 * 30/04: Decree 68 Art. 8(3)(a)); every other day keeps the usual rules.
 */
export const HOUSEHOLD_METHOD_TAKE_BACK = {
  effectiveFrom: '2027-01-01',
  through: '2027-04-30',
};

/**
 * Task vn12 (#188): the temporary VAT cut. Decree 174/2025 Art. 1(2)(b)
 * takes 20 % off a household's % of revenue for eligible goods and services
 * when the invoice shows it, to the end of 31/12/2026 (Art. 2(1);
 * Resolution 204/2025/QH15 Art. 2). Pacioli doesn't know which sales are
 * eligible: the figures are at the full rate but for the revenue the owner
 * entered as invoiced with the cut (agent-tools/householdVatCut.ts).
 */
export const HOUSEHOLD_VAT_CUT = {
  // #258: the dates and the basis are the VAT cut's own (regional/vnVatCut.ts).
  from: VN_VAT_CUT.from,
  through: VN_VAT_CUT.through,
  text: VN_VAT_CUT.text,
  url: VN_VAT_CUT.url,
  kind: 'primary' as const,
};

/** Task vn12 (#188): why an amount invoiced with the cut isn't recorded. */
export const HOUSEHOLD_VAT_CUT_REFUSALS: Record<
  | 'nothing'
  | 'VAT_CUT_NOT_A_PERIOD'
  | 'VAT_CUT_ENDED'
  | 'VAT_CUT_NOT_STARTED'
  | 'VAT_CUT_GROUP'
  | 'VAT_CUT_GROUP_TWICE'
  | 'VAT_CUT_AMOUNT'
  | 'VAT_CUT_ENTERED_MEANWHILE'
  | 'VAT_CUT_FILES_MONTHLY'
  | 'VAT_CUT_FILES_QUARTERLY'
  | 'VAT_CUT_OVER_REVENUE'
  | 'VAT_CUT_NO_REVENUE',
  HouseholdWords
> = {
  nothing: {
    en: 'nothing',
    vi: 'không có số nào',
    pl: 'nic',
  },
  VAT_CUT_NOT_A_PERIOD: {
    en: '“{period}” is not a quarter (2026-Q4) or a month (2026-12). Nothing was changed.',
    vi: '“{period}” không phải là quý (2026-Q4) hay tháng (2026-12). Chưa thay đổi gì.',
    pl: '„{period}” to nie kwartał (2026-Q4) ani miesiąc (2026-12). Niczego nie zmieniono.',
  },
  VAT_CUT_ENDED: {
    en: 'The temporary VAT cut ends on 31/12/2026 (Decree 174/2025 Art. 2(1)), so nothing can be entered for {period}. Nothing was changed.',
    vi: 'Việc giảm thuế GTGT tạm thời kết thúc ngày 31/12/2026 (Nghị định 174/2025 Điều 2 khoản 1), nên không nhập được cho {period}. Chưa thay đổi gì.',
    pl: 'Czasowa obniżka VAT kończy się 31.12.2026 (dekret 174/2025 art. 2 ust. 1), więc nie można nic wpisać za: {period}. Niczego nie zmieniono.',
  },
  VAT_CUT_NOT_STARTED: {
    en: '{period} hasn’t started. Nothing was changed.',
    vi: 'Chưa đến {period}. Chưa thay đổi gì.',
    pl: 'Okres {period} jeszcze się nie zaczął. Niczego nie zmieniono.',
  },
  VAT_CUT_GROUP: {
    en: 'No amount can be entered for “{group}”: it isn’t a sector group Pacioli shows VAT for. Nothing was changed.',
    vi: 'Không nhập được cho “{group}”: đây không phải nhóm ngành nghề Pacioli có số thuế GTGT. Chưa thay đổi gì.',
    pl: 'Nie można wpisać kwoty dla „{group}”: to nie jest grupa, dla której Pacioli pokazuje VAT. Niczego nie zmieniono.',
  },
  VAT_CUT_GROUP_TWICE: {
    en: '“{group}” is given twice. Nothing was changed.',
    vi: '“{group}” được nhập hai lần. Chưa thay đổi gì.',
    pl: '„{group}” podano dwa razy. Niczego nie zmieniono.',
  },
  VAT_CUT_AMOUNT: {
    en: '“{amount}” is not a whole amount of đồng, 0 or more. Nothing was changed.',
    vi: '“{amount}” không phải là số tiền đồng nguyên từ 0 trở lên. Chưa thay đổi gì.',
    pl: '„{amount}” to nie pełna kwota w đồngach, 0 lub więcej. Niczego nie zmieniono.',
  },
  VAT_CUT_ENTERED_MEANWHILE: {
    en: 'An amount for {period} was entered after this page was opened, by {who}: {list}. Check it, then enter yours again. Nothing was changed.',
    vi: 'Sau khi trang này mở, {who} đã nhập số cho {period}: {list}. Hãy kiểm tra, rồi nhập lại số của bạn. Chưa thay đổi gì.',
    pl: 'Po otwarciu tej strony {who} wpisał(a) kwotę za {period}: {list}. Sprawdź ją, potem wpisz swoją ponownie. Niczego nie zmieniono.',
  },
  VAT_CUT_FILES_MONTHLY: {
    en: 'This household files by month (last year’s revenue was over 50 billion đồng), so enter each month, not {period}. Nothing was changed.',
    vi: 'Hộ này khai thuế theo tháng (doanh thu năm trước trên 50 tỷ đồng), nên hãy nhập từng tháng, không nhập {period}. Chưa thay đổi gì.',
    pl: 'To gospodarstwo składa deklaracje miesięcznie (zeszłoroczny przychód ponad 50 mld đồng), więc wpisz każdy miesiąc, nie {period}. Niczego nie zmieniono.',
  },
  VAT_CUT_FILES_QUARTERLY: {
    en: 'This household files by quarter, so enter the quarter, not {period}. Nothing was changed.',
    vi: 'Hộ này khai thuế theo quý, nên hãy nhập theo quý, không nhập {period}. Chưa thay đổi gì.',
    pl: 'To gospodarstwo składa deklaracje kwartalnie, więc wpisz kwartał, nie {period}. Niczego nie zmieniono.',
  },
  VAT_CUT_OVER_REVENUE: {
    en: '{group}, {period}: {entered} is more than the {revenue} of revenue in the books. If the books hold the total after the cut (998,000 for a sale of 1,000,000), enter at most what the books show, and ask your accountant which revenue is taxed. Nothing was changed.',
    vi: '{group}, {period}: {entered} nhiều hơn doanh thu trên sổ là {revenue}. Nếu sổ ghi số tiền sau khi giảm (998.000 cho đơn hàng 1.000.000), hãy nhập không quá số trên sổ, và hỏi kế toán doanh thu nào là doanh thu tính thuế. Chưa thay đổi gì.',
    pl: '{group}, {period}: {entered} to więcej niż {revenue} przychodu w księgach. Jeśli księgi mają kwotę po obniżce (998 000 przy sprzedaży za 1 000 000), wpisz najwyżej tyle, ile pokazują księgi, i zapytaj księgowego, który przychód jest opodatkowany. Niczego nie zmieniono.',
  },
  VAT_CUT_NO_REVENUE: {
    en: '{group} has no revenue in the books in {period}, so {entered} can’t be entered for it. Nothing was changed.',
    vi: '{group} không có doanh thu trên sổ trong {period}, nên không nhập được {entered}. Chưa thay đổi gì.',
    pl: '{group} nie ma przychodu w księgach za {period}, więc nie można wpisać {entered}. Niczego nie zmieniono.',
  },
};

export const HOUSEHOLD_TAX_READING: HouseholdWords = {
  en: 'Preview, read by Pacioli from Law 48/2024 Art. 12(2), Law 109/2025 Art. 7(3), Circular 69/2025 Appendix I and Decree 68/2026 Art. 3–4: once the year’s revenue is over 1 billion đồng, VAT is charged on all of it, and PIT on the part above the 1 billion allowance. Not yet checked by an accountant: review with yours before you pay. Pacioli files nothing.',
  vi: 'Bản xem trước, Pacioli đọc từ Luật 48/2024 Điều 12 khoản 2, Luật 109/2025 Điều 7 khoản 3, Thông tư 69/2025 Phụ lục I và Nghị định 68/2026 Điều 3–4: khi doanh thu năm vượt 01 tỷ đồng, thuế GTGT tính trên toàn bộ doanh thu, thuế TNCN tính trên phần doanh thu vượt mức trừ 01 tỷ. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi nộp. Pacioli không nộp tờ khai.',
  pl: 'Podgląd, odczytany przez Pacioli z ustawy 48/2024 art. 12 ust. 2, ustawy 109/2025 art. 7 ust. 3, okólnika 69/2025 zał. I i dekretu 68/2026 art. 3–4: gdy roczny przychód przekroczy 1 mld đồng, VAT nalicza się od całego przychodu, a PIT od części ponad odliczenie 1 mld. Niesprawdzone przez księgowego: sprawdź z nim przed zapłatą. Pacioli niczego nie składa.',
};

export const HOUSEHOLD_TAX_WORDS: Record<
  | 'noGroup'
  | 'noLine'
  | 'defaultSpread'
  | 'lowestTaxChosen'
  | 'chosenSpread'
  | 'under'
  | 'catchUp'
  | 'backUnder'
  | 'allowanceMoved'
  | 'overLimit'
  | 'methodUnsure'
  | 'methodTakeBack'
  | 'lastYearOver'
  | 'vatCut'
  | 'vatCutBack'
  | 'vatCutEntered'
  | 'vatCutEnteredBack'
  | 'vatCutGivenBack'
  | 'vatCutGivenBackFull'
  | 'vatCutMissing'
  | 'vatCutDropped'
  | 'vatCutDroppedLine'
  | 'vatCutPartDates'
  | 'vatCutOtherKind'
  | 'vatCutByQuarter'
  | 'vatCutByMonth'
  | 'vatCutColumn'
  | 'cutReturned'
  | 'cutReturnMayBeLow'
  | 'cutReturnNoSale'
  | 'cutReturn2025'
  | 'returnOfYearWithoutVat'
  | 'cutReturnedColumn'
  | 'lessCut'
  | 'plusBack'
  | 'andPitDue'
  | 'andPit'
  | 'returnsKeepUnder'
  | 'mealsExempt'
  | 'pitOnIncome'
  | 'notSubject'
  | 'yearNotInTable'
  | 'due',
  HouseholdWords
> = {
  noGroup: {
    en: 'These business lines have no sector group for {year} yet, so their tax isn’t worked out: {lines}. Groups are chosen for each year: choose one for each line. If you can’t split the revenue by group, the highest of your rates applies to all of it (Circular 69/2025 Art. 5(2)).',
    vi: 'Các ngành nghề này chưa chọn nhóm cho năm {year} nên chưa tính thuế: {lines}. Nhóm được chọn riêng cho từng năm: hãy chọn nhóm cho từng ngành nghề. Nếu không tách được doanh thu theo nhóm thì áp dụng tỷ lệ cao nhất của bạn cho toàn bộ doanh thu (Thông tư 69/2025 Điều 5 khoản 2).',
    pl: 'Te rodzaje działalności nie mają jeszcze grupy na rok {year}, więc podatek nie jest liczony: {lines}. Grupy wybiera się na każdy rok: wybierz grupę dla każdej. Jeśli nie da się podzielić przychodu według grup, stosuje się najwyższą z twoich stawek do całości (okólnik 69/2025 art. 5 ust. 2).',
  },
  noLine: {
    en: 'Revenue of {amount} has no business line (its items have none), so its tax isn’t worked out. Your agent gives those items a business line first; then choose its group.',
    vi: 'Doanh thu {amount} chưa có ngành nghề (mặt hàng chưa ghi ngành nghề) nên chưa tính thuế. Trợ lý (agent) cần ghi ngành nghề cho các mặt hàng đó trước, rồi bạn chọn nhóm.',
    pl: 'Przychód {amount} nie ma rodzaju działalności (jego pozycje go nie mają), więc podatek nie jest liczony. Najpierw twój agent przypisze tym pozycjom rodzaj działalności; potem wybierz grupę.',
  },
  lowestTaxChosen: {
    en: 'The 1 billion allowance goes on your highest PIT rate first, the lowest tax, as you chose; it follows your revenue all year (Decree 68/2026 Art. 4(3)).',
    vi: 'Mức trừ 01 tỷ được trừ vào nhóm có thuế suất TNCN cao nhất trước, là phương án có lợi nhất, theo lựa chọn của bạn; cách trừ này theo doanh thu cả năm (Nghị định 68/2026 Điều 4 khoản 3).',
    pl: 'Odliczenie 1 mld idzie najpierw na najwyższą stawkę PIT, co daje najniższy podatek, zgodnie z Twoim wyborem; podąża za przychodem przez cały rok (dekret 68/2026 art. 4 ust. 3).',
  },
  defaultSpread: {
    en: 'You haven’t chosen how to spread the 1 billion allowance, so Pacioli puts it on your highest PIT rate first, the lowest tax (Decree 68/2026 Art. 4(3)). This is Pacioli’s default: choose your own spread on the page Household books and tax (the owner only).',
    vi: 'Bạn chưa chọn cách phân bổ mức trừ 01 tỷ, nên Pacioli trừ vào nhóm có thuế suất TNCN cao nhất trước, là phương án có lợi nhất (Nghị định 68/2026 Điều 4 khoản 3). Đây là cách mặc định của Pacioli: chủ hộ có thể tự chọn ở trang Sổ thu chi và thuế hộ kinh doanh.',
    pl: 'Nie wybrano podziału odliczenia 1 mld, więc Pacioli odlicza je najpierw od najwyższej stawki PIT, co daje najniższy podatek (dekret 68/2026 art. 4 ust. 3). To domyślny podział Pacioli: właściciel wybierze własny na stronie Księgi i podatki gospodarstwa.',
  },
  chosenSpread: {
    en: 'The 1 billion allowance is spread as the owner chose; a part a group doesn’t use goes on to the next groups, highest PIT rate first (Decree 68/2026 Art. 4(3)).',
    vi: 'Mức trừ 01 tỷ được phân bổ theo lựa chọn của chủ hộ; phần nhóm nào không dùng hết được trừ tiếp vào các nhóm khác, nhóm thuế suất TNCN cao nhất trước (Nghị định 68/2026 Điều 4 khoản 3).',
    pl: 'Odliczenie 1 mld podzielono tak, jak wybrał właściciel; część niewykorzystana przez grupę przechodzi na kolejne grupy, od najwyższej stawki PIT (dekret 68/2026 art. 4 ust. 3).',
  },
  under: {
    en: 'The year’s revenue so far is 1 billion đồng or less: no VAT or PIT yet. If it passes 1 billion, VAT is due on the whole year’s revenue from that quarter.',
    vi: 'Doanh thu từ đầu năm chưa vượt 01 tỷ đồng: chưa phải nộp thuế GTGT, thuế TNCN. Nếu vượt 01 tỷ, thuế GTGT tính trên toàn bộ doanh thu năm, khai từ quý vượt.',
    pl: 'Przychód od początku roku nie przekracza 1 mld đồng: na razie bez VAT i PIT. Po przekroczeniu 1 mld VAT należy się od przychodu całego roku, od tego kwartału.',
  },
  catchUp: {
    en: 'The year’s revenue passed 1 billion đồng on {date}, so this period’s VAT covers the year’s earlier revenue too (Decree 68/2026 Art. 8(1)(a)).',
    vi: 'Doanh thu năm vượt 01 tỷ đồng vào ngày {date}, nên thuế GTGT kỳ này tính cả doanh thu trước đó của năm (Nghị định 68/2026 Điều 8 khoản 1 điểm a).',
    pl: 'Przychód roczny przekroczył 1 mld đồng dnia {date}, więc VAT za ten okres obejmuje też wcześniejszy przychód roku (dekret 68/2026 art. 8 ust. 1 lit. a).',
  },
  backUnder: {
    en: 'A return brought the year’s revenue back to 1 billion đồng or less, so this period gives back VAT and PIT worked out earlier in the year (a negative figure).',
    vi: 'Hàng bán bị trả lại làm doanh thu năm giảm về 01 tỷ đồng trở xuống, nên kỳ này giảm phần thuế GTGT, thuế TNCN đã tính trước đó trong năm (số âm).',
    pl: 'Zwrot obniżył przychód roczny do 1 mld đồng lub mniej, więc ten okres oddaje VAT i PIT policzone wcześniej w roku (kwota ujemna).',
  },
  // Verifier hh2 v1 S3: a group taxed in a period with no revenue of its own.
  allowanceMoved: {
    en: 'Your other groups’ revenue took more of the 1 billion allowance, so earlier revenue of {groups} is taxed now.',
    vi: 'Doanh thu của các nhóm khác đã dùng thêm mức trừ 01 tỷ, nên phần doanh thu trước đó của {groups} bây giờ phải tính thuế TNCN.',
    pl: 'Przychód innych grup wykorzystał większą część odliczenia 1 mld, więc wcześniejszy przychód {groups} jest opodatkowany teraz.',
  },
  overLimit: {
    en: 'The year’s revenue is over {limit} đồng: from next year, PIT must be on taxable income, not on revenue ({basis}).',
    vi: 'Doanh thu năm vượt {limit} đồng: từ năm sau phải nộp thuế TNCN theo thu nhập tính thuế, không theo doanh thu ({basis}).',
    pl: 'Przychód roczny przekracza {limit} đồng: od przyszłego roku PIT od dochodu, nie od przychodu ({basis}).',
  },
  // Task vn12 (#189): between the two limits, no method of Pacioli's own.
  methodUnsure: {
    en: 'Revenue for {year} is over 3 billion đồng but not over 10 billion. Under Decree 68/2026, PIT for {next} would have to be on taxable income. Law 33/2026/QH16 is reported to let you choose up to 10 billion from tax year 2027. Pacioli hasn’t read its signed text, so it doesn’t say which method to use: ask your accountant before you change your tax status.',
    vi: 'Doanh thu năm {year} trên 03 tỷ đồng nhưng không quá 10 tỷ đồng. Theo Nghị định 68/2026 thì năm {next} phải nộp thuế TNCN theo thu nhập tính thuế. Luật 33/2026/QH16 được đăng lại là cho phép lựa chọn đến 10 tỷ đồng từ kỳ tính thuế năm 2027. Pacioli chưa đọc được văn bản ký nên không nêu phải dùng phương pháp nào: hãy hỏi kế toán trước khi đổi tình trạng thuế.',
    pl: 'Przychód za {year} przekracza 3 mld đồng, ale nie 10 mld. Według dekretu 68/2026 PIT za {next} musiałby być od dochodu. Ustawa 33/2026/QH16 ma według przedruków pozwalać na wybór do 10 mld od roku podatkowego 2027. Pacioli nie czytał podpisanego tekstu, więc nie wskazuje metody: zapytaj księgowego, zanim zmienisz status podatkowy.',
  },
  methodTakeBack: {
    en: 'Your tax status is PIT on taxable income from {day}. If you changed it because Pacioli said you must, the owner can take it back in Settings until {until}, as long as you haven’t filed a 2027 return with it.',
    vi: 'Tình trạng thuế của hộ là nộp thuế TNCN theo thu nhập tính thuế từ ngày {day}. Nếu bạn đổi vì Pacioli báo là phải đổi, chủ hộ có thể đổi lại ở Cài đặt đến hết ngày {until}, miễn là chưa khai kỳ nào của năm 2027 theo phương pháp này.',
    pl: 'Twój status to PIT od dochodu od {day}. Jeśli zmieniono go, bo Pacioli podał, że trzeba, właściciel może to cofnąć w Ustawieniach do {until}, o ile nie złożono jeszcze żadnej deklaracji za 2027 tą metodą.',
  },
  // Task vn12: Decree 68 Art. 8(1)(b), which 2027 is the first year to meet.
  lastYearOver: {
    en: 'Last year’s revenue was over 1 billion đồng. If you expect this year’s to be too, you may have to file and pay from the first quarter (Decree 68/2026 Art. 8(1)(b)). Pacioli works out tax only once the year passes 1 billion: ask your accountant before {date}.',
    vi: 'Doanh thu năm trước trên 01 tỷ đồng. Nếu bạn tự xác định năm nay cũng trên 01 tỷ đồng thì có thể phải khai, nộp thuế ngay từ quý 1 (Nghị định 68/2026 Điều 8 khoản 1 điểm b). Pacioli chỉ tính thuế khi doanh thu năm đã vượt 01 tỷ đồng: hãy hỏi kế toán trước ngày {date}.',
    pl: 'Przychód za zeszły rok przekroczył 1 mld đồng. Jeśli spodziewasz się tego także w tym roku, być może trzeba składać i płacić już od pierwszego kwartału (dekret 68/2026 art. 8 ust. 1 lit. b). Pacioli liczy podatek dopiero po przekroczeniu 1 mld: zapytaj księgowego przed {date}.',
  },
  // Task vn12 (#188, verifier 4): the same where VAT comes back.
  vatCutBack: {
    en: 'This VAT is at the full rate: if you filed with the temporary cut (to 31/12/2026, Decree 174/2025), less comes back. Ask your accountant.',
    vi: 'Số thuế GTGT này tính theo tỷ lệ đầy đủ: nếu bạn đã khai có trừ phần giảm thuế (đến 31/12/2026, Nghị định 174/2025) thì số được giảm lại ít hơn. Hãy hỏi kế toán.',
    pl: 'Ten VAT policzono według pełnej stawki: jeśli złożono deklaracje z czasową obniżką (do 31.12.2026, dekret 174/2025), wraca mniej. Zapytaj księgowego.',
  },
  // Task vn12 (#188): beside every household VAT figure the cut can touch.
  vatCut: {
    en: 'This VAT is at the full rate, so up to a fifth of it may not be owed. Until 31/12/2026, goods and services normally at 10% VAT pay a fifth less when the invoice shows the cut. Metals, mining products (not coal), telecoms, finance, banking, securities, insurance, real estate and goods and services under special consumption tax (not petrol) are left out (Decree 174/2025 Art. 1). Pacioli can’t show the cut on an invoice, so that invoice has to be issued elsewhere. Ask your accountant before you file.',
    vi: 'Số thuế GTGT này tính theo tỷ lệ đầy đủ, nên có thể tới một phần năm không phải nộp. Đến hết ngày 31/12/2026, hàng hóa, dịch vụ thuộc diện thuế suất 10% được giảm 20% mức tỷ lệ % khi hóa đơn ghi rõ số được giảm; trừ sản phẩm kim loại, sản phẩm khai khoáng (trừ than), viễn thông, tài chính, ngân hàng, chứng khoán, bảo hiểm, bất động sản và hàng hóa, dịch vụ chịu thuế tiêu thụ đặc biệt (trừ xăng) (Nghị định 174/2025 Điều 1). Pacioli chưa ghi được số giảm trên hóa đơn, nên hóa đơn đó phải lập ở nơi khác. Hãy hỏi kế toán trước khi khai.',
    pl: 'Ten VAT policzono według pełnej stawki, więc nawet jedna piąta może nie być należna. Do 31.12.2026 towary i usługi zwykle z VAT 10% płacą o jedną piątą mniej, gdy faktura pokazuje obniżkę; bez metali, kopalin (oprócz węgla), telekomunikacji, finansów, banków, papierów wartościowych, ubezpieczeń, nieruchomości oraz towarów i usług z podatkiem akcyzowym (oprócz benzyny) (dekret 174/2025 art. 1). Pacioli nie pokaże obniżki na fakturze, więc taką fakturę trzeba wystawić gdzie indziej. Zapytaj księgowego przed złożeniem.',
  },
  // Task vn12 (#188): once the owner entered revenue invoiced with the cut.
  vatCutEntered: {
    en: 'This VAT is after the temporary cut, for the revenue the owner entered as invoiced with it: {full} at the full rate, less {amount}{plusBack}. Pacioli hasn’t checked which sales can have the cut, and each of those invoices must show it (Decree 174/2025 Art. 1). Check with your accountant before you file.',
    vi: 'Số thuế GTGT này đã trừ phần giảm thuế tạm thời, theo doanh thu chủ hộ nhập là đã lập hóa đơn có giảm: {full} theo tỷ lệ đầy đủ, trừ {amount}{plusBack}. Pacioli không kiểm tra hàng hóa, dịch vụ nào được giảm, và từng hóa đơn đó phải ghi số được giảm (Nghị định 174/2025 Điều 1). Hãy kiểm tra với kế toán trước khi khai.',
    pl: 'Ten VAT jest po czasowej obniżce, od przychodu, który właściciel wpisał jako zafakturowany z nią: {full} według pełnej stawki, minus {amount}{plusBack}. Pacioli nie sprawdza, która sprzedaż może mieć obniżkę, a każda z tych faktur musi ją pokazywać (dekret 174/2025 art. 1). Sprawdź z księgowym przed złożeniem.',
  },
  vatCutEnteredBack: {
    en: 'The VAT that comes back is after the temporary cut the owner entered: {full} at the full rate, less {amount}{plusBack}. Ask your accountant.',
    vi: 'Số thuế GTGT được giảm lại đã tính phần giảm thuế tạm thời chủ hộ nhập: {full} theo tỷ lệ đầy đủ, trừ {amount}{plusBack}. Hãy hỏi kế toán.',
    pl: 'Zwracany VAT jest po czasowej obniżce wpisanej przez właściciela: {full} według pełnej stawki, minus {amount}{plusBack}. Zapytaj księgowego.',
  },
  vatCutGivenBack: {
    en: 'The VAT is after the temporary cut the owner entered ({amount}).',
    vi: 'Số thuế GTGT này đã trừ phần giảm thuế tạm thời chủ hộ nhập ({amount}).',
    pl: 'Ten VAT jest po czasowej obniżce wpisanej przez właściciela ({amount}).',
  },
  // Inside the given-back note, which ends with the accountant itself.
  vatCutGivenBackFull: {
    en: 'The VAT given back is at the full rate: if you filed with the temporary cut (to 31/12/2026, Decree 174/2025), less comes back.',
    vi: 'Số thuế GTGT giảm lại này tính theo tỷ lệ đầy đủ: nếu bạn đã khai có trừ phần giảm thuế (đến 31/12/2026, Nghị định 174/2025) thì số được giảm lại ít hơn.',
    pl: 'Oddawany VAT policzono według pełnej stawki: jeśli złożono deklaracje z czasową obniżką (do 31/12/2026, dekret 174/2025), wraca mniej.',
  },
  vatCutMissing: {
    en: 'Nothing is entered as invoiced with the cut for {periods}, so that VAT is at the full rate.',
    vi: 'Chưa nhập doanh thu đã lập hóa đơn có giảm thuế cho {periods}, nên phần thuế GTGT đó tính theo tỷ lệ đầy đủ.',
    pl: 'Nie wpisano przychodu zafakturowanego z obniżką za: {periods}, więc ten VAT jest według pełnej stawki.',
  },
  vatCutDropped: {
    en: 'This VAT is {amount} higher than with the cut that was entered: the part below is back at the full rate, because the books now show less revenue than was entered as invoiced with the cut. {list}. Check the books, then the owner enters the amount again.',
    vi: 'Số thuế GTGT này cao hơn {amount} so với khi trừ phần giảm đã nhập: phần dưới đây trở lại tỷ lệ đầy đủ, vì doanh thu trên sổ nay ít hơn số đã nhập là đã lập hóa đơn có giảm thuế. {list}. Hãy kiểm tra sổ, rồi chủ hộ nhập lại số này.',
    pl: 'Ten VAT jest o {amount} wyższy niż z wpisaną obniżką: poniższa część wróciła do pełnej stawki, bo księgi pokazują teraz mniejszy przychód niż wpisany jako zafakturowany z obniżką. {list}. Sprawdź księgi, potem właściciel wpisuje kwotę ponownie.',
  },
  vatCutDroppedLine: {
    en: '{group}, {period}: {entered} entered, {revenue} in the books',
    vi: '{group}, {period}: đã nhập {entered}, trên sổ {revenue}',
    pl: '{group}, {period}: wpisano {entered}, w księgach {revenue}',
  },
  vatCutPartDates: {
    en: 'The cut entered for {periods} isn’t taken off here: these dates cover only part of that period.',
    vi: 'Phần giảm đã nhập cho {periods} chưa được trừ ở đây: các ngày này chỉ là một phần của kỳ đó.',
    pl: 'Obniżka wpisana za {periods} nie jest tu odjęta: te daty obejmują tylko część tego okresu.',
  },
  vatCutOtherKind: {
    en: 'Revenue invoiced with the cut is also entered for {periods}. It isn’t counted, because this household now files {kind}.',
    vi: 'Doanh thu đã lập hóa đơn có giảm thuế còn được nhập cho {periods}. Số này không được tính, vì hộ nay khai thuế {kind}.',
    pl: 'Przychód zafakturowany z obniżką wpisano też za: {periods}. Nie jest liczony, bo deklaracje składa się teraz {kind}.',
  },
  vatCutByQuarter: {
    en: 'by quarter',
    vi: 'theo quý',
    pl: 'kwartalnie',
  },
  vatCutByMonth: {
    en: 'by month',
    vi: 'theo tháng',
    pl: 'miesięcznie',
  },
  vatCutColumn: {
    en: '[14] shows the VAT after the cut, and [19] shows none of it, because the Decree lowers the rate itself. This is Pacioli’s reading until an accountant confirms it.',
    vi: 'Chỉ tiêu [14] là số thuế GTGT sau khi giảm, chỉ tiêu [19] không ghi phần giảm này, vì Nghị định giảm chính mức tỷ lệ %. Đây là cách hiểu của Pacioli cho đến khi kế toán xác nhận.',
    pl: '[14] pokazuje VAT po obniżce, a [19] nie zawiera jej wcale, bo dekret obniża samą stawkę. To odczyt Pacioli, dopóki nie potwierdzi go księgowy.',
  },
  // Issue 188: goods back after the period of their sale (finance-architect).
  cutReturned: {
    en: 'Goods sold in 2026 came back: {documents}. You entered revenue with the temporary VAT cut for the period of their sale, so Pacioli takes off only the reduced VAT, {amount} less than at the full rate. If their invoices didn’t have the cut, {amount} of this VAT may not be owed. We found no text that says this for a household business: ask your accountant before you file.',
    vi: 'Có hàng bán năm 2026 bị trả lại: {documents}. Bạn đã nhập doanh thu được giảm thuế GTGT cho kỳ bán các hàng này, nên Pacioli chỉ trừ số thuế theo tỷ lệ đã giảm, ít hơn {amount} so với tỷ lệ đầy đủ. Nếu hóa đơn bán các hàng này không được giảm thuế thì {amount} trong số thuế GTGT này có thể không phải nộp. Chúng tôi chưa tìm thấy văn bản nào quy định rõ cho hộ kinh doanh: hãy hỏi kế toán trước khi nộp tờ khai.',
    pl: 'Wróciły towary sprzedane w 2026: {documents}. Dla okresu ich sprzedaży wpisano przychód z czasową obniżką VAT, więc Pacioli odejmuje tylko obniżony VAT, o {amount} mniej niż przy pełnej stawce. Jeśli ich faktury nie miały obniżki, {amount} tego VAT może nie być należne. Nie znaleźliśmy przepisu, który mówi to o działalności gospodarstwa: zapytaj księgowego przed złożeniem.',
  },
  cutReturnMayBeLow: {
    en: 'Goods that may have been sold with the cut came back: {documents}. Unless the revenue you entered is already less this return, this VAT can be up to {amount} too low. Ask your accountant before you file.',
    vi: 'Có hàng bị trả lại mà khi bán có thể đã được giảm thuế: {documents}. Nếu doanh thu bạn nhập chưa trừ phần trả lại này, số thuế GTGT này có thể thấp hơn tới {amount}. Hãy hỏi kế toán trước khi nộp tờ khai.',
    pl: 'Wróciły towary, które mogły być sprzedane z obniżką: {documents}. Jeśli wpisany przychód nie jest już pomniejszony o ten zwrot, ten VAT może być za niski nawet o {amount}. Zapytaj księgowego przed złożeniem.',
  },
  cutReturnNoSale: {
    en: '{documents} doesn’t say which sale came back. If that sale had the temporary VAT cut, this VAT is too low by a fifth of the full-rate VAT on it. Ask your accountant before you file.',
    vi: '{documents} không cho biết hàng của lần bán nào bị trả lại. Nếu lần bán đó được giảm thuế GTGT, số thuế này thấp hơn một phần năm số thuế theo tỷ lệ đầy đủ của phần trả lại. Hãy hỏi kế toán trước khi nộp tờ khai.',
    pl: '{documents} nie wskazuje, która sprzedaż wróciła. Jeśli miała czasową obniżkę VAT, ten VAT jest za niski o jedną piątą VAT według pełnej stawki od zwrotu. Zapytaj księgowego przed złożeniem.',
  },
  cutReturn2025: {
    en: '{documents} gives back a sale of July to December 2025. If that sale had the temporary VAT cut, this VAT is too low by a fifth of the full-rate VAT on it. Ask your accountant before you file.',
    vi: '{documents} trả lại hàng bán từ tháng 7 đến tháng 12/2025. Nếu lần bán đó được giảm thuế GTGT, số thuế này thấp hơn một phần năm số thuế theo tỷ lệ đầy đủ của phần trả lại. Hãy hỏi kế toán trước khi nộp tờ khai.',
    pl: '{documents} dotyczy zwrotu sprzedaży z okresu od lipca do grudnia 2025. Jeśli miała ona czasową obniżkę VAT, ten VAT jest za niski o jedną piątą VAT według pełnej stawki od zwrotu. Zapytaj księgowego przed złożeniem.',
  },
  returnOfYearWithoutVat: {
    en: 'Goods sold in {year} came back: {documents}. These books show {year} at 1 billion đồng or less, so no VAT or personal income tax on those sales. The return lowers this period’s VAT by {vat}{andPit}. Whether it may is a question for your accountant, before you file.',
    vi: 'Có hàng bán năm {year} bị trả lại: {documents}. Theo sổ này, doanh thu năm {year} từ 1 tỷ đồng trở xuống nên không phải nộp thuế GTGT và thuế TNCN trên các khoản bán đó. Phần trả lại làm giảm {vat} thuế GTGT{andPit} của kỳ này. Có được giảm hay không, hãy hỏi kế toán trước khi nộp tờ khai.',
    pl: 'Wróciły towary sprzedane w {year}: {documents}. Według tych ksiąg przychód {year} wyniósł najwyżej 1 mld đồng, więc od tej sprzedaży nie było VAT ani podatku dochodowego. Zwrot obniża VAT tego okresu o {vat}{andPit}. Czy może, zapytaj księgowego przed złożeniem.',
  },
  cutReturnedColumn: {
    en: 'In all, [14] is {full} at the full rate{lessCut}, plus {amount}: for goods sold with the temporary cut that came back, only the reduced VAT comes off.',
    vi: 'Tổng cộng, chỉ tiêu [14] gồm {full} theo tỷ lệ đầy đủ{lessCut}, cộng thêm {amount}: với hàng đã bán có giảm thuế nay bị trả lại, chỉ trừ số thuế theo tỷ lệ đã giảm.',
    pl: 'Łącznie [14] to {full} według pełnej stawki{lessCut} plus {amount}: przy zwrocie towarów sprzedanych z czasową obniżką odejmuje się tylko obniżony VAT.',
  },
  returnsKeepUnder: {
    en: 'Goods sold in an earlier year came back this year: {documents}. Without them this year’s revenue is {revenue}, above 1 billion đồng, and {vat} VAT{andPit} would be due for the year so far. Ask your accountant whether they count before you leave it unpaid.',
    vi: 'Trong năm nay có hàng bán từ năm trước bị trả lại: {documents}. Nếu không tính phần trả lại này, doanh thu năm nay là {revenue}, trên 1 tỷ đồng, và số thuế từ đầu năm đến nay là {vat} thuế GTGT{andPit}. Hãy hỏi kế toán xem phần trả lại này có được trừ hay không trước khi quyết định không nộp.',
    pl: 'W tym roku wróciły towary sprzedane w latach poprzednich: {documents}. Bez nich przychód tego roku wynosi {revenue}, ponad 1 mld đồng, a za rok do tej pory należałoby się {vat} VAT{andPit}. Zapytaj księgowego, czy te zwroty się liczą, zanim zostawisz to niezapłacone.',
  },
  andPit: {
    en: ' and its personal income tax by {pit}',
    vi: ' và {pit} thuế TNCN',
    pl: ', a podatek dochodowy o {pit}',
  },
  andPitDue: {
    en: ' and {pit} personal income tax',
    vi: ' và {pit} thuế TNCN',
    pl: ' i {pit} podatku dochodowego',
  },
  plusBack: {
    en: ', plus {back} for goods that came back',
    vi: ', cộng {back} cho hàng bị trả lại',
    pl: ', plus {back} za towary, które wróciły',
  },
  lessCut: {
    en: ', less the cut of {cut}',
    vi: ', trừ {cut} phần giảm thuế',
    pl: ', minus obniżka {cut}',
  },
  mealsExempt: {
    en: 'If you supply meals to schools, hospitals or clinics: from 01/01/2027 that income is reported to be free of PIT (Law 33/2026/QH16 Art. 3(1); Pacioli hasn’t read its signed text). Pacioli doesn’t take it out of this figure: ask your accountant.',
    vi: 'Nếu hộ cung cấp suất ăn cho cơ sở giáo dục, cơ sở khám bệnh, chữa bệnh: từ ngày 01/01/2027, thu nhập này được đăng lại là miễn thuế TNCN (Luật 33/2026/QH16 Điều 3 khoản 1; Pacioli chưa đọc được văn bản ký). Pacioli chưa trừ phần này khỏi số thuế: hãy hỏi kế toán.',
    pl: 'Jeśli dostarczasz posiłki szkołom, szpitalom lub przychodniom: od 01.01.2027 ten dochód ma być zwolniony z PIT (ustawa 33/2026/QH16 art. 3 ust. 1; Pacioli nie czytał podpisanego tekstu). Pacioli nie odejmuje go od tej kwoty: zapytaj księgowego.',
  },
  pitOnIncome: {
    en: 'Your tax status is PIT on taxable income: PIT is worked out from costs on S2c-HKD, not here. VAT is the same as on revenue.',
    vi: 'Hộ nộp thuế TNCN theo thu nhập tính thuế: thuế TNCN tính theo chi phí trên sổ S2c-HKD, không tính ở đây. Thuế GTGT vẫn tính theo tỷ lệ % trên doanh thu.',
    pl: 'Twój status to PIT od dochodu: PIT liczy się z kosztów na S2c-HKD, nie tutaj. VAT liczy się tak samo od przychodu.',
  },
  notSubject: {
    en: 'Your tax status is “not subject to VAT or PIT”, but the year’s revenue is over 1 billion đồng: the figures below are what the law would charge. Ask your accountant, and change the status if they agree.',
    vi: 'Hộ đang để trạng thái “không phải nộp thuế GTGT, thuế TNCN”, nhưng doanh thu năm đã vượt 01 tỷ đồng: số dưới đây là số thuế theo quy định. Hãy hỏi kế toán và đổi trạng thái nếu kế toán đồng ý.',
    pl: 'Twój status to „niepodlegające VAT ani PIT”, ale przychód roczny przekracza 1 mld đồng: poniższe kwoty to podatek wg prawa. Zapytaj księgowego i zmień status, jeśli się zgodzi.',
  },
  yearNotInTable: {
    en: '{year} isn’t in Pacioli’s household tax table, which covers 2026 and 2027. Nothing was worked out.',
    vi: 'Năm {year} không có trong bảng thuế suất hộ kinh doanh của Pacioli (có năm 2026 và 2027). Chưa tính thuế.',
    pl: 'Roku {year} nie ma w tabeli stawek Pacioli dla gospodarstw (są lata 2026 i 2027). Nic nie policzono.',
  },
  due: {
    en: 'The quarter’s return and payment are due by {date} (Decree 68/2026 Art. 8(3)(a)). Pacioli doesn’t file it.',
    vi: 'Hạn khai và nộp thuế quý là ngày {date} (Nghị định 68/2026 Điều 8 khoản 3 điểm a). Pacioli không nộp tờ khai.',
    pl: 'Termin deklaracji i zapłaty za kwartał: {date} (dekret 68/2026 art. 8 ust. 3 lit. a). Pacioli jej nie składa.',
  },
};

/**
 * #136 (task hh4, piece 2): PIT on taxable income (the income method).
 *
 * Read on 2026-12-14 on expertis.vn's reproductions, and on 2026-12-15
 * (task hh6) against the signed texts in the Official Gazette (all the
 * same; Circular 89/2026 and Resolution 43/2026 not found there):
 *
 * - Law 109/2025/QH15 Art. 7(2): taxable income is revenue less the costs
 *   tied to it; (b) up to 3 billion a year 15 %, (c) above 3 to 50 billion
 *   17 %, (d) above 50 billion 20 %: one rate on the whole income, chosen
 *   by the year's revenue.
 * - Decree 68/2026 Art. 4(1): no PIT at 1 billion or less a year; Art.
 *   4(5)(d): the income method stays 2 years in a row; a household whose
 *   revenue passed 3 billion must use it from the next year; Art. 10(2)(b):
 *   the provisional payment is a rate × the period's taxable revenue; Art.
 *   8(3)(c): the yearly settlement is due by the last day of the third
 *   month after the year.
 * - Circular 89/2026, form 02/CNKD-TNCN-QTT: [11] = [09] − [10] (no 1
 *   billion allowance), [12] one rate, [13] = [11] × [12].
 * - Resolution 43/2026/QH16 Art. 1(1): 30 % off resident individuals' PIT
 *   on business income, tax years 2026–2027, revenue up to 10 billion a
 *   year. Decree 398/2026 Art. 2 applies it to household businesses: (2)
 *   on the PIT payable "không phân biệt phương pháp tính thuế"; (4)(a)
 *   declared on its form 01 with each return; (4)(c) a year that passes 10
 *   billion pays the reduction back on form 03, with no late-payment
 *   interest up to that period's return date.
 *
 * The reading (lead's L-1, L-2, 12-14): no 1 billion allowance under the
 * income method; the quarter's provisional payment is each group's PIT rate
 * on revenue × the period's revenue. Pacioli's reading until a Vietnamese
 * accountant answers VN-Q2.
 */

export interface HouseholdIncomeBand {
  /** The year's revenue above which this band starts (đồng); the first is 0. */
  above: number;
  /** Percent, as text ("15"). */
  percent: string;
  basis: string;
}

export const HOUSEHOLD_INCOME_BANDS: readonly HouseholdIncomeBand[] = [
  { above: 0, percent: '15', basis: 'Law 109/2025 Art. 7(2)(b)' },
  { above: 3_000_000_000, percent: '17', basis: 'Law 109/2025 Art. 7(2)(c)' },
  { above: 50_000_000_000, percent: '20', basis: 'Law 109/2025 Art. 7(2)(d)' },
];

/** At or below this a year, no PIT under either method (ND68 Art. 4(1)). */
export const HOUSEHOLD_PIT_THRESHOLD = 1_000_000_000;

/** Decree 398/2026 Art. 2: 30 % off PIT, years 2026–2027, revenue up to 10 billion. */
export const HOUSEHOLD_PIT_REDUCTION = {
  percent: '30',
  fromYear: 2026,
  throughYear: 2027,
  revenueLimit: 10_000_000_000,
  basis: 'Resolution 43/2026/QH16 Art. 1(1); Decree 398/2026/NĐ-CP Art. 2',
};

/** The income method is locked for this many years in a row (ND68 Art. 4(5)(d)). */
export const HOUSEHOLD_INCOME_METHOD_YEARS = 2;

export const HOUSEHOLD_INCOME_SOURCES = {
  bands: {
    text: 'Law 109/2025/QH15 on PIT, Art. 7(2) (Công báo No. 37, 22/01/2026)',
    url: G.pit109,
    kind: 'primary' as const,
  },
  decree: {
    text: 'Decree 68/2026/NĐ-CP, Art. 4(1), 4(5), 8(3)(c) and 10(2)(b) (Công báo No. 152, 19/03/2026)',
    url: G.nd68,
    kind: 'primary' as const,
  },
  amendment: {
    text: 'Decree 141/2026/NĐ-CP, Art. 1(1): 1 billion đồng in place of 500 million in Decree 68 (Công báo No. 272, 14/05/2026)',
    url: G.nd141,
    kind: 'primary' as const,
  },
  form: {
    text: 'Form 02/CNKD-TNCN-QTT (Circular 89/2026/TT-BTC), in the 24/2026/VBHN-BTC form set',
    url: 'https://expertis.vn/wp-content/uploads/2026/10/DANH-MUC-MAU-BIEU_VBHN_24_2026_VBHN-TT-BTC.pdf',
    kind: 'secondary' as const,
    // task hh6 (the lead, 12-15; VN-Q7 for the accountant).
    note: 'The line numbers follow Circular 89/2026 as in 24/2026/VBHN-BTC; Circular 18/2026’s signed form (Công báo No. 159) has no “reduced” line [16] and numbers the later lines one lower.',
  },
  reduction: {
    text: 'Decree 398/2026/NĐ-CP, Art. 2 (forms 01 and 03), in force 29/10/2026 (Công báo No. 576, 11/11/2026)',
    url: G.nd398,
    kind: 'primary' as const,
  },
  resolution: {
    text: 'Resolution 43/2026/QH16, Art. 1(1), in force 24/08/2026',
    url: `${EXPERTIS}/nghi-quyet-43-2026-qh16-giam-thue-tncn-thue-tndn/`,
    kind: 'secondary' as const,
  },
  readOn: HOUSEHOLD_GAZETTE_CHECKED_ON,
  kind: 'mixed' as const,
  notFound: householdNotFound(
    'Circular 89/2026/TT-BTC (form 02/CNKD-TNCN-QTT) and Resolution 43/2026/QH16'
  ),
};

/** The band for a year's revenue (text đồng or a number). */
export function householdIncomeBand(yearRevenue: number): HouseholdIncomeBand {
  let band = HOUSEHOLD_INCOME_BANDS[0];
  for (const b of HOUSEHOLD_INCOME_BANDS) if (yearRevenue > b.above) band = b;
  return band;
}

export const HOUSEHOLD_INCOME_READING: HouseholdWords = {
  en: 'Preview of PIT on taxable income, read by Pacioli from Law 109/2025 Art. 7(2), Decree 68/2026 Art. 4 and 10 and form 02/CNKD-TNCN-QTT (Circular 89/2026): revenue less the costs on S2c-HKD, at 15%, 17% or 20% by the year’s revenue, with no 1 billion allowance (the allowance is for PIT on revenue). The quarterly provisional payment is your groups’ revenue rates × the quarter’s revenue. Both are Pacioli’s reading until an accountant answers (VN-Q2). Read from the signed texts in the Official Gazette, except Circular 89/2026’s form, read from a reproduction. Pacioli files nothing, and doesn’t prepare personal returns.',
  vi: 'Bản xem trước thuế TNCN theo thu nhập tính thuế, Pacioli đọc từ Luật 109/2025 Điều 7 khoản 2, Nghị định 68/2026 Điều 4 và Điều 10 và mẫu 02/CNKD-TNCN-QTT (Thông tư 89/2026): doanh thu trừ chi phí trên sổ S2c-HKD, thuế suất 15%, 17% hoặc 20% theo doanh thu năm, không trừ mức 01 tỷ (mức trừ này dành cho thuế TNCN trên doanh thu). Số tạm nộp hằng quý bằng tỷ lệ % trên doanh thu của nhóm ngành nghề nhân doanh thu của quý. Cả hai là cách Pacioli hiểu cho đến khi kế toán trả lời (VN-Q2). Đọc từ văn bản có chữ ký số đăng Công báo, trừ mẫu của Thông tư 89/2026 đọc từ bản đăng lại. Pacioli không nộp tờ khai và không lập tờ khai thuế cá nhân.',
  pl: 'Podgląd PIT od dochodu, odczytany przez Pacioli z ustawy 109/2025 art. 7 ust. 2, dekretu 68/2026 art. 4 i 10 oraz formularza 02/CNKD-TNCN-QTT (okólnik 89/2026): przychód minus koszty z S2c-HKD, stawka 15%, 17% lub 20% wg przychodu rocznego, bez odliczenia 1 mld (to odliczenie dotyczy PIT od przychodu). Kwartalna zaliczka to stawki od przychodu twoich grup × przychód kwartału. Oba to odczyt Pacioli do odpowiedzi księgowego (VN-Q2). Odczytane z podpisanych tekstów w Dzienniku Urzędowym (Công báo), poza formularzem okólnika 89/2026, odczytanym z przedruku. Pacioli niczego nie składa i nie przygotowuje zeznań osobistych.',
};

/**
 * task hh6 (hh4 follow-up 7, Product/UX hh4 ask 2 S3): 02/CNKD-TNCN-QTT's
 * Section B and 01/BK-HTK's section I list the stock ledger's items only.
 * Goods bought by a journal entry straight to a stock account (1561) are
 * not items: the sections say so, always, and say what the stock accounts
 * hold when the ledger has no item. Reading 1561 itself waits for an
 * accountant's answer (VN-Q2).
 */
export const HOUSEHOLD_STOCK_LEDGER_WORDS: Record<
  'sectionB' | 'openingList' | 'ledgerOnly',
  HouseholdWords
> = {
  sectionB: {
    en: 'Items come from the stock ledger. Goods bought by a journal entry straight to account 1561 aren’t listed here, though S2c-HKD counts them.',
    vi: 'Các dòng lấy từ sổ kho. Hàng mua ghi thẳng vào TK 1561 bằng bút toán không có ở đây, dù sổ S2c-HKD vẫn tính.',
    pl: 'Pozycje pochodzą z księgi magazynowej. Towary kupione poleceniem księgowania wprost na konto 1561 nie są tu wymienione, choć S2c-HKD je liczy.',
  },
  openingList: {
    en: 'Items come from the stock ledger on the day. Goods recorded by a journal entry straight to a stock account aren’t listed here; the check compares this section with the stock accounts.',
    vi: 'Các dòng lấy từ sổ kho tại ngày lập. Hàng ghi thẳng vào tài khoản hàng tồn kho bằng bút toán không có ở đây; dòng kiểm tra đối chiếu mục này với các tài khoản hàng tồn kho.',
    pl: 'Pozycje pochodzą z księgi magazynowej na ten dzień. Towary zapisane poleceniem księgowania wprost na konto zapasów nie są tu wymienione; kontrola porównuje tę sekcję z kontami zapasów.',
  },
  ledgerOnly: {
    en: 'No items in the stock ledger, but the stock accounts hold {amount} đồng on {date}: goods kept by journal entries aren’t listed.',
    vi: 'Sổ kho không có mặt hàng nào, nhưng các tài khoản hàng tồn kho có số dư {amount} đồng ngày {date}: hàng ghi bằng bút toán không được liệt kê.',
    pl: 'Księga magazynowa nie ma pozycji, ale konta zapasów mają saldo {amount} đồng na {date}: towary zapisane poleceniami księgowania nie są wymienione.',
  },
};

/**
 * An amount of đồng, grouped the language's way, for the words: every
 * household note's (Product/UX vn12 188a S3-4: "200.000" in an English
 * sentence reads as two hundred).
 */
export function householdAmountWords(value: string): HouseholdWords {
  const r = Math.round(Number(value));
  const n = String(Math.abs(r));
  const g = (sep: string) =>
    `${r < 0 ? '−' : ''}${n.replace(/\B(?=(\d{3})+(?!\d))/g, sep)}`;
  return { en: g(','), vi: g('.'), pl: g('\u00a0') };
}

/**
 * task hh6 (hh4 follow-up 11, the lead's decision): correcting a tax status
 * row entered by mistake, the refusals' words.
 */
export const HOUSEHOLD_CORRECTION_WORDS: Record<
  'nothing' | 'notLatest' | 'sameStatus' | 'tooLate' | 'takeBackEnded',
  HouseholdWords
> = {
  nothing: {
    en: 'There is no tax status entry to correct. Nothing was changed.',
    vi: 'Chưa có dòng tình trạng thuế nào để sửa. Chưa thay đổi gì.',
    pl: 'Nie ma wpisu statusu podatkowego do poprawienia. Nic nie zmieniono.',
  },
  notLatest: {
    en: 'A correction replaces only the latest entry, the one from {day}, with the same date. Nothing was changed.',
    vi: 'Chỉ sửa được dòng mới nhất, dòng từ ngày {day}, với cùng ngày hiệu lực. Chưa thay đổi gì.',
    pl: 'Poprawka zastępuje tylko ostatni wpis, ten od {day}, z tą samą datą. Nic nie zmieniono.',
  },
  sameStatus: {
    en: 'The entry from {day} already has this status: a correction changes it. Nothing was changed.',
    vi: 'Dòng từ ngày {day} đã là tình trạng này: sửa lại là để đổi tình trạng. Chưa thay đổi gì.',
    pl: 'Wpis od {day} ma już ten status: poprawka go zmienia. Nic nie zmieniono.',
  },
  // Task vn12 (#189): the window for a change from 01/01/2027 has closed.
  takeBackEnded: {
    en: 'The entry from {day} could be taken back until {until}, when the first 2027 return was due. Record a change of method instead, under the usual rules. Nothing was changed.',
    vi: 'Dòng từ ngày {day} chỉ đổi lại được đến hết ngày {until}, hạn khai kỳ đầu tiên của năm 2027. Hãy ghi một lần đổi phương pháp theo quy định thông thường. Chưa thay đổi gì.',
    pl: 'Wpis od {day} można było cofnąć do {until}, czyli do terminu pierwszej deklaracji za 2027. Zapisz zamiast tego zmianę metody, na zwykłych zasadach. Nic nie zmieniono.',
  },
  tooLate: {
    en: 'The entry from {day} was recorded on {recorded}; it can only be corrected on the day it was entered. Record a change of method instead, under the usual rules. Nothing was changed.',
    vi: 'Dòng từ ngày {day} được ghi ngày {recorded}; chỉ sửa được trong chính ngày đã nhập. Hãy ghi một lần đổi phương pháp theo quy định thông thường. Chưa thay đổi gì.',
    pl: 'Wpis od {day} zapisano {recorded}; poprawić go można tylko w dniu wpisania. Zapisz zamiast tego zmianę metody, na zwykłych zasadach. Nic nie zmieniono.',
  },
};

/**
 * task hh7 (#136): a second status for an effective date that already has
 * one, on the normal path, is refused: a recorded status stands. `{status}`
 * is the status already there, in the same language.
 */
export const HOUSEHOLD_STATUS_DATE_WORDS: Record<
  'taken' | 'takenToday' | 'takenTakeBack',
  HouseholdWords
> = {
  // Task vn12 (#189): the day whose change may still be taken back.
  takenTakeBack: {
    en: 'An entry from {day} is already recorded: {status}. A second one for the same day isn’t added. Until {until}, the owner can take that entry back with a correction, as long as no 2027 return has been filed with it. Nothing was changed.',
    vi: 'Đã có dòng từ ngày {day}: {status}. Không thêm dòng thứ hai cho cùng ngày. Đến hết ngày {until}, chủ hộ có thể đổi lại dòng đó bằng cách sửa lại, miễn là chưa khai kỳ nào của năm 2027 theo dòng này. Chưa thay đổi gì.',
    pl: 'Wpis od {day} jest już zapisany: {status}. Drugiego na ten sam dzień nie dodajemy. Do {until} właściciel może cofnąć ten wpis poprawką, o ile nie złożono jeszcze żadnej deklaracji za 2027 według niego. Nic nie zmieniono.',
  },
  taken: {
    en: 'An entry from {day} is already recorded: {status}. A recorded status stands, so a second one for the same day isn’t added. To change the status, record the new one from a later day; the usual rules then apply. Nothing was changed.',
    vi: 'Đã có dòng từ ngày {day}: {status}. Tình trạng đã ghi được giữ nguyên, nên không thêm dòng thứ hai cho cùng ngày. Muốn đổi tình trạng, hãy ghi tình trạng mới từ một ngày sau đó; khi đó áp dụng các quy định thông thường. Chưa thay đổi gì.',
    pl: 'Wpis od {day} jest już zapisany: {status}. Zapisany status obowiązuje, więc drugiego na ten sam dzień nie dodajemy. Aby zmienić status, zapisz nowy od późniejszego dnia; obowiązują wtedy zwykłe zasady. Nic nie zmieniono.',
  },
  takenToday: {
    en: 'An entry from {day} is already recorded today: {status}. A second one for the same day isn’t added. If that entry was a mistake, correct it today; otherwise record the new status from a later day. Nothing was changed.',
    vi: 'Hôm nay đã ghi dòng từ ngày {day}: {status}. Không thêm dòng thứ hai cho cùng ngày. Nếu dòng đó nhập nhầm, hãy sửa lại ngay trong hôm nay; nếu không, hãy ghi tình trạng mới từ một ngày sau đó. Chưa thay đổi gì.',
    pl: 'Wpis od {day} zapisano już dziś: {status}. Drugiego na ten sam dzień nie dodajemy. Jeśli ten wpis był błędem, popraw go dziś; w przeciwnym razie zapisz nowy status od późniejszego dnia. Nic nie zmieniono.',
  },
};

export const HOUSEHOLD_INCOME_WORDS: Record<
  | 'provisionalOnIncome'
  | 'underOnIncome'
  | 'band'
  | 'loss'
  | 'outsideCosts'
  | 'reduction398'
  | 'reductionLost'
  | 'reductionNone10bn'
  | 'provisionalWorkedOut'
  | 'settlementDue'
  | 'notIncomeYear'
  | 'mixedYear'
  | 'mustSwitch'
  | 'mustSwitchFact'
  | 'incomeMethodLocked'
  | 'revenueMethodEnded'
  | 'line4Note',
  HouseholdWords
> = {
  provisionalOnIncome: {
    en: 'Provisional PIT for {period}: your groups’ rates on revenue × this period’s revenue (Decree 68/2026 Art. 10(2)(b)). The year’s PIT is settled on 02/CNKD-TNCN-QTT by {date}; a shortfall then carries no late-payment interest.',
    vi: 'Thuế TNCN tạm nộp {period}: tỷ lệ % trên doanh thu của nhóm ngành nghề nhân doanh thu kỳ này (Nghị định 68/2026 Điều 10 khoản 2 điểm b). Thuế TNCN cả năm quyết toán theo mẫu 02/CNKD-TNCN-QTT chậm nhất ngày {date}; số còn thiếu khi đó không bị tính tiền chậm nộp.',
    pl: 'Zaliczka PIT za {period}: stawki twoich grup od przychodu × przychód tego okresu (dekret 68/2026 art. 10 ust. 2 lit. b). Roczny PIT rozlicza się na 02/CNKD-TNCN-QTT do {date}; ewentualna dopłata nie nalicza wtedy odsetek.',
  },
  underOnIncome: {
    en: 'The year’s revenue so far is 1 billion đồng or less: no PIT (Decree 68/2026 Art. 4(1)). If it passes 1 billion, the year’s whole income is taxed, with no 1 billion allowance.',
    vi: 'Doanh thu từ đầu năm chưa vượt 01 tỷ đồng: không phải nộp thuế TNCN (Nghị định 68/2026 Điều 4 khoản 1). Nếu vượt 01 tỷ, toàn bộ thu nhập của năm phải tính thuế, không trừ mức 01 tỷ.',
    pl: 'Przychód od początku roku nie przekracza 1 mld đồng: bez PIT (dekret 68/2026 art. 4 ust. 1). Po przekroczeniu 1 mld opodatkowany jest cały dochód roku, bez odliczenia 1 mld.',
  },
  band: {
    en: 'Rate {rate}%: the year’s revenue is {revenue} (up to 3 billion 15%, to 50 billion 17%, above 20%; Law 109/2025 Art. 7(2)).',
    vi: 'Thuế suất {rate}%: doanh thu năm {revenue} (đến 03 tỷ 15%, trên 03 tỷ đến 50 tỷ 17%, trên 50 tỷ 20%; Luật 109/2025 Điều 7 khoản 2).',
    pl: 'Stawka {rate}%: przychód roczny {revenue} (do 3 mld 15%, do 50 mld 17%, powyżej 20%; ustawa 109/2025 art. 7 ust. 2).',
  },
  loss: {
    en: 'Costs are more than revenue: no PIT on this income.',
    vi: 'Chi phí lớn hơn doanh thu: không có thu nhập tính thuế.',
    pl: 'Koszty przewyższają przychód: brak PIT od tego dochodu.',
  },
  outsideCosts: {
    en: '{amount} of costs fit none of the form’s kinds a–e and isn’t deducted here. Ask your accountant whether it is deductible.',
    vi: '{amount} chi phí không thuộc các loại a–e của mẫu nên chưa được trừ ở đây. Hãy hỏi kế toán khoản này có được trừ không.',
    pl: '{amount} kosztów nie pasuje do rodzajów a–e formularza i nie jest tu odliczone. Zapytaj księgowego, czy można je odliczyć.',
  },
  // Product/UX hh4 S4-1: the figures are in the rows; the note names the rest.
  reduction398: {
    en: '30% off PIT under Decree 398/2026 (tax years 2026–2027, revenue up to 10 billion đồng), declared on its form 01 with the return.',
    vi: 'Giảm 30% thuế TNCN theo Nghị định 398/2026 (năm 2026–2027, doanh thu không quá 10 tỷ đồng), kê khai theo Mẫu số 01 kèm tờ khai.',
    pl: '30% mniej PIT wg dekretu 398/2026 (lata 2026–2027, przychód do 10 mld đồng), deklarowane na jego formularzu 01 z deklaracją.',
  },
  reductionLost: {
    en: 'The year’s revenue passed 10 billion đồng on {date}: no 30% reduction for this year, and the {amount} taken earlier is paid back on Decree 398/2026’s form 03 with this period’s return (no late-payment interest up to its due date).',
    vi: 'Doanh thu năm vượt 10 tỷ đồng ngày {date}: năm nay không được giảm 30%, số {amount} đã giảm trước đó phải nộp lại theo Mẫu số 03 Nghị định 398/2026 cùng tờ khai kỳ này (không tính tiền chậm nộp đến hạn nộp tờ khai).',
    pl: 'Przychód roczny przekroczył 10 mld đồng dnia {date}: w tym roku bez obniżki 30%, a wcześniej odliczone {amount} zwraca się na formularzu 03 dekretu 398/2026 z deklaracją za ten okres (bez odsetek do terminu jej złożenia).',
  },
  // Product/UX hh4 S2-2: the periods after the one that passed 10 billion.
  reductionNone10bn: {
    en: 'No 30% reduction this year: the year’s revenue passed 10 billion đồng on {date} (Decree 398/2026).',
    vi: 'Năm nay không được giảm 30%: doanh thu năm đã vượt 10 tỷ đồng ngày {date} (Nghị định 398/2026).',
    pl: 'W tym roku bez obniżki 30%: przychód roczny przekroczył 10 mld đồng dnia {date} (dekret 398/2026).',
  },
  provisionalWorkedOut: {
    en: '[15] is the provisional PIT Pacioli worked out for the year’s periods, after the 30% reduction: not what you paid. Put in what you actually paid.',
    vi: '[15] là số thuế TNCN tạm nộp Pacioli tính cho các kỳ trong năm, sau khi giảm 30%: không phải số bạn đã nộp. Hãy ghi số thực nộp.',
    pl: '[15] to zaliczki PIT policzone przez Pacioli za okresy roku, po obniżce 30%: nie to, co zapłaciłeś. Wpisz kwotę faktycznie zapłaconą.',
  },
  settlementDue: {
    en: 'The settlement is due by {date} (Decree 68/2026 Art. 8(3)(c)). Pacioli doesn’t file it.',
    vi: 'Hạn quyết toán: {date} (Nghị định 68/2026 Điều 8 khoản 3 điểm c). Pacioli không nộp tờ khai.',
    pl: 'Termin rozliczenia: {date} (dekret 68/2026 art. 8 ust. 3 lit. c). Pacioli go nie składa.',
  },
  notIncomeYear: {
    en: 'Your status on 31/12/{year} isn’t PIT on taxable income, so there’s no settlement on 02/CNKD-TNCN-QTT for {year}.',
    vi: 'Ngày 31/12/{year} hộ không nộp thuế TNCN theo thu nhập tính thuế nên không quyết toán theo mẫu 02/CNKD-TNCN-QTT năm {year}.',
    pl: 'Na 31.12.{year} nie płacisz PIT od dochodu, więc za {year} nie ma rozliczenia na 02/CNKD-TNCN-QTT.',
  },
  mixedYear: {
    en: 'Another tax status was in force on some days of {year}; the settlement takes the whole year’s revenue and costs, since the method goes by the year (Decree 68/2026 Art. 4(5)). Check with your accountant.',
    vi: 'Trong năm {year} có ngày hộ áp dụng trạng thái thuế khác; quyết toán lấy doanh thu, chi phí cả năm vì phương pháp tính thuế áp dụng theo năm (Nghị định 68/2026 Điều 4 khoản 5). Hãy hỏi kế toán.',
    pl: 'W {year} przez część dni obowiązywał inny status; rozliczenie bierze przychód i koszty całego roku, bo metoda dotyczy roku (dekret 68/2026 art. 4 ust. 5). Sprawdź z księgowym.',
  },
  mustSwitch: {
    en: 'Last year’s revenue was over {limit} đồng, so this year PIT must be on taxable income ({basis}). Change the status in Settings.',
    vi: 'Doanh thu năm trước vượt {limit} đồng nên năm nay phải nộp thuế TNCN theo thu nhập tính thuế ({basis}). Hãy đổi trạng thái ở Cài đặt.',
    pl: 'Przychód za poprzedni rok przekroczył {limit} đồng, więc w tym roku PIT od dochodu ({basis}). Zmień status w Ustawieniach.',
  },
  // Product/UX hh4 Q4: a viewer or named approver can't open Settings.
  mustSwitchFact: {
    en: 'Last year’s revenue was over {limit} đồng, so this year PIT must be on taxable income ({basis}).',
    vi: 'Doanh thu năm trước vượt {limit} đồng nên năm nay phải nộp thuế TNCN theo thu nhập tính thuế ({basis}).',
    pl: 'Przychód za poprzedni rok przekroczył {limit} đồng, więc w tym roku PIT od dochodu ({basis}).',
  },
  incomeMethodLocked: {
    en: 'PIT on taxable income started in {year} and stays for 2 years in a row (Decree 68/2026 Art. 4(5)(d)): it can change to PIT on revenue from 01/01/{free} at the earliest. Nothing was changed.',
    vi: 'Hộ nộp thuế TNCN theo thu nhập tính thuế từ năm {year} và phải ổn định 02 năm liên tục (Nghị định 68/2026 Điều 4 khoản 5 điểm d): sớm nhất từ ngày 01/01/{free} mới được đổi sang nộp theo doanh thu. Chưa thay đổi gì.',
    pl: 'PIT od dochodu obowiązuje od {year} przez 2 kolejne lata (dekret 68/2026 art. 4 ust. 5 lit. d): zmiana na PIT od przychodu najwcześniej od 01.01.{free}. Nic nie zmieniono.',
  },
  revenueMethodEnded: {
    en: '{prev}’s revenue was over {limit} đồng ({revenue}), so from {year} PIT must be on taxable income ({basis}); PIT on revenue can’t be set. Nothing was changed.',
    vi: 'Doanh thu năm {prev} vượt {limit} đồng ({revenue}) nên từ năm {year} phải nộp thuế TNCN theo thu nhập tính thuế ({basis}); không thể chọn nộp theo doanh thu. Chưa thay đổi gì.',
    pl: 'Przychód za {prev} przekroczył {limit} đồng ({revenue}), więc od {year} PIT od dochodu ({basis}); nie można ustawić PIT od przychodu. Nic nie zmieniono.',
  },
  line4Note: {
    en: 'Rate by the year’s revenue (Law 109/2025 Art. 7(2)), no 1 billion allowance: Pacioli’s reading, not yet checked by an accountant.',
    vi: 'Thuế suất theo doanh thu năm (Luật 109/2025 Điều 7 khoản 2), không trừ mức 01 tỷ: cách Pacioli hiểu, chưa được kế toán xác nhận.',
    pl: 'Stawka wg przychodu rocznego (ustawa 109/2025 art. 7 ust. 2), bez odliczenia 1 mld: odczyt Pacioli, niesprawdzony przez księgowego.',
  },
};

/**
 * #136 (task hh4): form 02/CNKD-TNCN-QTT (Circular 89/2026 Appendix I),
 * "Tờ khai quyết toán thuế thu nhập cá nhân (áp dụng cho hộ kinh doanh, cá
 * nhân kinh doanh thực hiện nộp thuế thu nhập cá nhân trên thu nhập tính
 * thuế)": Section A's codes in the form's order, each with Pacioli's plain
 * name for it, and Section B's columns. Read on the 24/2026/VBHN-BTC form
 * set (pp. 24–28).
 */
export const HOUSEHOLD_SETTLEMENT_FORM = {
  code: '02/CNKD-TNCN-QTT',
  title: {
    vi: 'Tờ khai quyết toán thuế TNCN',
    en: 'PIT settlement return',
    pl: 'Roczne rozliczenie PIT',
  } as HouseholdWords,
  /** Decree 68/2026 Art. 8(3)(c): by the last day of the third month. */
  dueBasis: 'Decree 68/2026 Art. 8(3)(c)',
  /** At or below this, [17] is exempt ([18]). */
  exemptUpTo: 50_000,
  /** task vs1 (L-3): read on the signed text (Công báo No. 401, 16/07/2026). */
  exemptBasis: 'Decree 252/2026/NĐ-CP Art. 32(2)(b)',
  exemptUrl: G.nd252,
  /**
   * Task vn8: a household's overpayment for the year of this or less, on a
   * return or a settlement, isn't refunded but offset against the next
   * period's tax. Read on the signed text (Công báo No. 401, 16/07/2026,
   * p. 58; PDF p. 57).
   */
  offsetUpTo: 50_000,
  offsetBasis: 'Decree 252/2026/NĐ-CP Art. 29(4)(b)',
  offsetUrl: G.nd252,
  lines: [
    {
      code: '09',
      words: { en: 'Revenue', vi: 'Doanh thu', pl: 'Przychód' },
    },
    {
      code: '09a',
      sub: true,
      words: {
        en: 'Not through e-commerce or digital platforms',
        vi: 'Không qua sàn thương mại điện tử, nền tảng số',
        pl: 'Poza platformami e-commerce i cyfrowymi',
      },
    },
    {
      code: '09b',
      sub: true,
      words: {
        en: 'On platforms that withheld the tax',
        vi: 'Trên sàn có chức năng thanh toán (đã khấu trừ)',
        pl: 'Na platformach, które pobrały podatek',
      },
    },
    {
      code: '09c',
      sub: true,
      words: {
        en: 'On platforms without payment',
        vi: 'Trên sàn không có chức năng thanh toán',
        pl: 'Na platformach bez płatności',
      },
    },
    {
      code: '10',
      words: {
        en: 'Deductible costs',
        vi: 'Chi phí được trừ',
        pl: 'Koszty do odliczenia',
      },
    },
    {
      code: '10a',
      sub: true,
      kind: 'a',
      words: {
        en: 'Materials and goods',
        vi: 'Nguyên liệu, vật liệu, hàng hóa',
        pl: 'Materiały i towary',
      },
    },
    {
      code: '10b',
      sub: true,
      kind: 'b',
      words: {
        en: 'Wages and compulsory insurance',
        vi: 'Tiền lương, tiền công, bảo hiểm bắt buộc',
        pl: 'Wynagrodzenia i obowiązkowe ubezpieczenia',
      },
    },
    {
      code: '10c',
      sub: true,
      kind: 'c',
      words: {
        en: 'Depreciation',
        vi: 'Khấu hao tài sản cố định',
        pl: 'Amortyzacja',
      },
    },
    {
      code: '10d',
      sub: true,
      kind: 'd',
      words: {
        en: 'Bought-in services',
        vi: 'Dịch vụ mua ngoài',
        pl: 'Usługi obce',
      },
    },
    {
      code: '10đ',
      sub: true,
      kind: 'đ',
      words: {
        en: 'Loan interest',
        vi: 'Lãi tiền vay',
        pl: 'Odsetki od kredytów',
      },
    },
    {
      code: '10e',
      sub: true,
      kind: 'e',
      words: { en: 'Other costs', vi: 'Chi phí khác', pl: 'Inne koszty' },
    },
    {
      code: '11',
      words: {
        en: 'Taxable income ([09] − [10])',
        vi: 'Thu nhập tính thuế ([09] − [10])',
        pl: 'Dochód do opodatkowania ([09] − [10])',
      },
    },
    { code: '12', words: { en: 'Rate', vi: 'Thuế suất', pl: 'Stawka' } },
    {
      code: '13',
      words: {
        en: 'PIT ([11] × [12])',
        vi: 'Thuế TNCN phát sinh ([11] × [12])',
        pl: 'PIT ([11] × [12])',
      },
    },
    {
      code: '14',
      words: {
        en: 'Withheld',
        vi: 'Số thuế đã được khấu trừ',
        pl: 'Pobrany u źródła',
      },
    },
    {
      code: '15',
      words: {
        en: 'Provisional PIT paid in the year',
        vi: 'Số thuế đã tạm nộp trong năm',
        pl: 'Zaliczki zapłacone w roku',
      },
    },
    {
      code: '16',
      words: {
        en: 'Reduced (natural disaster, serious illness)',
        vi: 'Số thuế được giảm (thiên tai, bệnh hiểm nghèo)',
        pl: 'Obniżka (klęska żywiołowa, ciężka choroba)',
      },
    },
    {
      code: '17',
      words: {
        en: 'Still due ([13] − [14] − [15] − [16])',
        vi: 'Số thuế còn phải nộp ([13] − [14] − [15] − [16])',
        pl: 'Pozostało do zapłaty ([13] − [14] − [15] − [16])',
      },
    },
    {
      code: '18',
      words: {
        en: 'Exempt (50,000 đồng or less)',
        vi: 'Số thuế được miễn (từ 50.000 đồng trở xuống)',
        pl: 'Zwolnione (do 50 000 đồng)',
      },
    },
    {
      code: '19',
      words: {
        en: 'To pay ([17] − [18])',
        vi: 'Số thuế phải nộp ([17] − [18])',
        pl: 'Do zapłaty ([17] − [18])',
      },
    },
    {
      code: '20',
      words: { en: 'Overpaid', vi: 'Số thuế nộp thừa', pl: 'Nadpłata' },
    },
  ] as {
    code: string;
    sub?: boolean;
    kind?: 'a' | 'b' | 'c' | 'd' | 'đ' | 'e';
    words: HouseholdWords;
  }[],
  /** [21]–[24]: the overpayment refunded or offset, the owner's choice. */
  refundCodes: ['21', '22', '23', '24'],
  sectionB: {
    words: {
      vi: 'B. Vật liệu, dụng cụ, sản phẩm, hàng hóa',
      en: 'B. Materials, tools, products and goods over the year',
      pl: 'B. Materiały, narzędzia, produkty i towary w roku',
    } as HouseholdWords,
    columns: [
      { code: '25', key: 'no', words: { en: 'No.', vi: 'STT', pl: 'Lp.' } },
      {
        code: '26',
        key: 'item',
        words: { en: 'Item', vi: 'Tên', pl: 'Pozycja' },
      },
      {
        code: '27',
        key: 'opening',
        words: { en: 'Opening', vi: 'Tồn đầu kỳ', pl: 'Otwarcie' },
      },
      {
        code: '28',
        key: 'in',
        words: { en: 'In', vi: 'Nhập trong kỳ', pl: 'Przychód' },
      },
      {
        code: '29',
        key: 'out',
        words: { en: 'Out', vi: 'Xuất trong kỳ', pl: 'Rozchód' },
      },
      {
        code: '30',
        key: 'closing',
        words: { en: 'Closing', vi: 'Tồn cuối kỳ', pl: 'Zamknięcie' },
      },
    ] as { code: string; key: string; words: HouseholdWords }[],
    totals: { opening: '31', in: '32', out: '33', closing: '34' },
  },
};

export const HOUSEHOLD_SETTLEMENT_WORDS: Record<
  | 'notCovered'
  | 'refundOwner'
  | 'afterReduction'
  | 'overAfterReduction'
  | 'openingTie'
  | 'smallOverpaid'
  | 'exempt',
  HouseholdWords
> = {
  notCovered: {
    en: 'Not worked out by Pacioli: sales on e-commerce or digital platforms ([09b], [09c]), tax withheld by others ([14]), a reduction the tax office decides ([16]), other business locations, and whether each cost is deductible under the tax law. Fill them in with your accountant.',
    vi: 'Pacioli chưa tính: doanh thu trên sàn thương mại điện tử, nền tảng số ([09b], [09c]), số thuế đã được khấu trừ ([14]), số thuế được giảm theo quyết định của cơ quan thuế ([16]), các địa điểm kinh doanh khác, và từng khoản chi phí có được trừ theo luật thuế hay không. Hãy điền cùng kế toán.',
    pl: 'Pacioli nie liczy: sprzedaży na platformach e-commerce i cyfrowych ([09b], [09c]), podatku pobranego przez innych ([14]), obniżki, o której decyduje urząd ([16]), innych miejsc działalności ani tego, czy każdy koszt można odliczyć wg prawa podatkowego. Uzupełnij je z księgowym.',
  },
  refundOwner: {
    en: '[21]–[24], an overpayment refunded or offset, are yours to choose: Pacioli leaves them empty.',
    vi: '[21]–[24] (số thuế nộp thừa đề nghị hoàn hoặc bù trừ) do bạn chọn: Pacioli để trống.',
    pl: '[21]–[24], zwrot lub zaliczenie nadpłaty, wybierasz sam: Pacioli zostawia je puste.',
  },
  afterReduction: {
    en: 'After Decree 398/2026’s 30% off [13], still to pay for the year: {amount}.',
    vi: 'Sau khi giảm 30% số thuế [13] theo Nghị định 398/2026, số thuế còn phải nộp của năm: {amount}.',
    pl: 'Po obniżce [13] o 30% wg dekretu 398/2026 do zapłaty za rok pozostaje: {amount}.',
  },
  overAfterReduction: {
    en: 'After Decree 398/2026’s 30% off [13], the year is overpaid by {amount}.',
    vi: 'Sau khi giảm 30% số thuế [13] theo Nghị định 398/2026, số thuế của năm nộp thừa {amount}.',
    pl: 'Po obniżce [13] o 30% wg dekretu 398/2026 rok jest nadpłacony o {amount}.',
  },
  /** Task vn8: in place of refundOwner, the year overpaid by 50,000 or less. */
  smallOverpaid: {
    en: 'The year is overpaid by {amount} đồng. An overpayment of 50,000 đồng or less isn’t refunded: it’s offset against your tax for the next period ({basis}). Don’t ask for it back in [21]–[24].',
    vi: 'Số thuế nộp thừa của năm là {amount} đồng. Số nộp thừa từ 50.000 đồng trở xuống không được hoàn mà được bù trừ với số thuế phải nộp của kỳ tính thuế tiếp theo ({basis}). Không đề nghị hoàn số này ở [21]–[24].',
    pl: 'Nadpłata za rok wynosi {amount} đồng. Nadpłata do 50 000 đồng nie jest zwracana: zalicza się ją na podatek za następny okres ({basis}). Nie wnoś o jej zwrot w [21]–[24].',
  },
  /** Task vn8 (vs1 FU 6): [18]'s basis, beside it. */
  exempt: {
    en: 'Tax of 50,000 đồng or less on the return is exempt: {basis}.',
    vi: 'Số thuế phải nộp từ 50.000 đồng trở xuống được miễn: {basis}.',
    pl: 'Podatek do 50 000 đồng z deklaracji jest zwolniony: {basis}.',
  },
  openingTie: {
    en: 'Section B’s opening ({book}) isn’t the stock on the opening list 01/BK-HTK at 31/12/{prev} ({list}).',
    vi: 'Tồn đầu kỳ mục B ({book}) khác số hàng tồn kho trên bảng kê 01/BK-HTK ngày 31/12/{prev} ({list}).',
    pl: 'Otwarcie sekcji B ({book}) nie zgadza się z zapasami w zestawieniu 01/BK-HTK na 31.12.{prev} ({list}).',
  },
};
