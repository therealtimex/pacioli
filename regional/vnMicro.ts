/**
 * Pacioli (#116 round 116-1, tools r142): Vietnam's micro-enterprises
 * (doanh nghiệp siêu nhỏ, organization type `micro`), the pack's rules as
 * data, each with the text it comes from. Plan: team/tools-dev/
 * plan-116-micro.md; sources: team/tools-dev/sources-wave3.md §#116 and
 * sources-vn-year-start.md §2.
 *
 * Every text here was read as reproduced by a private host (or, for the
 * VAT law, in its English translation there), not the signed PDF; each
 * row says which.
 *
 * - **The regime by fiscal year** (Circular 58/2026 Art. 12): a fiscal year
 *   starting on or after 2026-07-01 is on TT58; an earlier one stays on
 *   Circular 132/2018. TT58 has no transitional clause for a year already
 *   running on 2026-07-01 (Q-116-2): Pacioli says so and guesses no
 *   transition. It has no TT132 books.
 * - **The tax groups** (TT58 Art. 4(1), 5–8): VAT method × CIT method
 *   decides the books; groups 2 and 4 prepare and submit B01/B02-DNSN within
 *   90 days of the year end (Art. 10(1)(a)), groups 1 and 3 submit none
 *   (Art. 10(1)(b)). The books' ids are reserved here; core-dev-2 builds
 *   them (116-2 to 116-4).
 * - **Who is micro** (Decree 80/2021 Điều 5.1, 6–9): a note, never a
 *   refusal: the enterprise determines and declares its own size (Điều 10).
 * - **Decree 141/2026 Art. 2's CIT exemption** at ≤ 1 billion: a note
 *   (Q-116-5).
 * - **The %-of-revenue rates**: VAT (Law 48/2024 Art. 12(2)(b)) and CIT
 *   (Decree 320/2025 Art. 12(4)). Nothing is worked out from them yet.
 * - **Two maps, preview** until an accountant answers: S2b's account →
 *   cost kind (Q-116-6) and the TT132 → TT133 opening (Q-116-7).
 *
 * Pacioli keeps double entry underneath, on TT133's chart (hidden): the
 * books are views of the ledger.
 */

import type { HouseholdSectorGroup } from './vnHouseholdTax';

/** Words in Pacioli's three languages. */
export interface MicroWords {
  en: string;
  vi: string;
  pl: string;
}

export interface MicroSource {
  text: string;
  url: string;
  /**
   * `reproduction`: the Vietnamese text as reproduced by a private host;
   * `translation`: a private host's English translation;
   * `gazette`: the Official Gazette's own pages.
   */
  kind: 'reproduction' | 'translation' | 'gazette';
}

const TT58: MicroSource = {
  text: 'Thông tư 58/2026/TT-BTC (25/5/2026)',
  url: 'https://expertis.vn/van-ban/thong-tu-58-2026-tt-btc-huong-dan-che-do-ke-toan-cho-doanh-nghiep-sieu-nho/',
  kind: 'reproduction',
};
const DECREE_80: MicroSource = {
  text: 'Nghị định 80/2021/NĐ-CP (26/8/2021)',
  url: 'https://expertis.vn/van-ban/nghi-dinh-80-2021-nd-cp/',
  kind: 'reproduction',
};
const DECREE_141: MicroSource = {
  text: 'Nghị định 141/2026/NĐ-CP (29/4/2026)',
  url: 'https://expertis.vn/van-ban/nghi-dinh-141-2026-nd-cp-sua-doi-chinh-sach-thue-ho-ca-nhan-kinh-doanh/',
  kind: 'reproduction',
};
const DECREE_320: MicroSource = {
  text: 'Nghị định 320/2025/NĐ-CP (15/12/2025)',
  url: 'https://expertis.vn/van-ban/nghi-dinh-320-2025-nd-cp-huong-dan-luat-thue-thu-nhap-doanh-nghiep/',
  kind: 'reproduction',
};
/** The consolidated text in the Official Gazette (task vn12). */
const DECREE_320_GAZETTE: MicroSource = {
  text: 'Văn bản hợp nhất 19/VBHN-BTC, Công báo số 338 (19/06/2026), trang 73–74',
  url: 'https://congbaocdn.chinhphu.vn/180507251028987904/2026/6/19/469710-1781767936_v1_1781833668_signed.pdf',
  kind: 'gazette',
};
const VAT_LAW: MicroSource = {
  text: 'Law 48/2024/QH15 on Value-Added Tax (Luật Thuế giá trị gia tăng)',
  url: 'https://english.luatvietnam.vn/thue/law-48-2024-qh15-on-value-added-tax-379409-d1.html',
  kind: 'translation',
};

/* ------------------------------------------------------------------ */
/* The regime by fiscal year (TT58 Art. 12; Q-116-2)                   */
/* ------------------------------------------------------------------ */

/** The first fiscal-year start TT58 applies to (Art. 12(1)). */
export const TT58_FIRST_FISCAL_YEAR_START = '2026-07-01';

export type MicroRegime = 'TT132' | 'TT58';

export interface MicroRegimeRow {
  regime: MicroRegime;
  /** Fiscal years starting on or after `from` and before `until` (null: open). */
  from: string | null;
  until: string | null;
  basis: string;
  source: MicroSource;
  /** Whether Pacioli has this regime's books (TT132: no). */
  books: boolean;
  note: MicroWords;
}

export const MICRO_REGIMES: readonly MicroRegimeRow[] = [
  {
    regime: 'TT132',
    from: null,
    until: TT58_FIRST_FISCAL_YEAR_START,
    basis:
      'Thông tư 132/2018/TT-BTC, until TT58 Art. 12(2) ends it on 01/7/2026; TT58 Art. 12(1) applies only to fiscal years starting on or after 01/7/2026',
    source: TT58,
    books: false,
    note: {
      en: 'This fiscal year started before 1 July 2026, so it is on Circular 132/2018, not Circular 58/2026 (Art. 12). Circular 58 has no transitional clause for a year already running on 1 July 2026, and Pacioli has no Circular 132 books: the figures are shown, but no Circular 58 form is printed for this year. Open question Q-116-2, for an accountant.',
      vi: 'Năm tài chính này bắt đầu trước ngày 01/7/2026 nên áp dụng Thông tư 132/2018, không phải Thông tư 58/2026 (Điều 12). Thông tư 58 không có điều khoản chuyển tiếp cho năm tài chính đang thực hiện tại ngày 01/7/2026, và Pacioli không có sổ theo Thông tư 132: số liệu vẫn hiển thị nhưng không in biểu mẫu Thông tư 58 cho năm này. Câu hỏi mở Q-116-2, cần kế toán trả lời.',
      pl: 'Ten rok obrotowy zaczął się przed 1 lipca 2026, więc obowiązuje okólnik 132/2018, nie 58/2026 (art. 12). Okólnik 58 nie ma przepisu przejściowego dla roku trwającego 1 lipca 2026, a Pacioli nie ma ksiąg według okólnika 132: liczby są pokazane, ale żaden formularz okólnika 58 nie jest drukowany za ten rok. Otwarte pytanie Q-116-2 dla księgowego.',
    },
  },
  {
    regime: 'TT58',
    from: TT58_FIRST_FISCAL_YEAR_START,
    until: null,
    basis:
      'Thông tư 58/2026/TT-BTC Art. 12(1): "có hiệu lực thi hành kể từ ngày 01/7/2026 và áp dụng cho năm tài chính bắt đầu từ ngày hoặc sau ngày 01/7/2026"',
    source: TT58,
    books: true,
    note: {
      en: 'Circular 58/2026 (micro-enterprises) applies to this fiscal year.',
      vi: 'Năm tài chính này áp dụng Thông tư 58/2026 (doanh nghiệp siêu nhỏ).',
      pl: 'Do tego roku obrotowego stosuje się okólnik 58/2026 (mikroprzedsiębiorstwa).',
    },
  },
];

/** The regime of the fiscal year that starts on `fiscalYearStart` (YYYY-MM-DD). */
export function microRegimeOf(fiscalYearStart: string): MicroRegimeRow {
  const row = MICRO_REGIMES.find(
    (r) =>
      (r.from === null || r.from <= fiscalYearStart) &&
      (r.until === null || fiscalYearStart < r.until)
  );
  // The table covers every day (null ends), so a row is always found.
  return row!;
}

/* ------------------------------------------------------------------ */
/* The tax groups (TT58 Art. 4(1), 5–10)                               */
/* ------------------------------------------------------------------ */

export const MICRO_VAT_METHODS = ['revenuePercent', 'deduction'] as const;
export type MicroVatMethod = typeof MICRO_VAT_METHODS[number];
export const MICRO_CIT_METHODS = ['revenuePercent', 'taxableIncome'] as const;
export type MicroCitMethod = typeof MICRO_CIT_METHODS[number];

export type MicroGroup = 1 | 2 | 3 | 4;

/** The ids core-dev-2's books get (116-2 to 116-4); reserved here. */
export const MICRO_BOOK_IDS = {
  S1: 'VN-S1-DNSN',
  S2a: 'VN-S2a-DNSN',
  S2b: 'VN-S2b-DNSN',
  S2c: 'VN-S2c-DNSN',
  S2d: 'VN-S2d-DNSN',
  S3a: 'VN-S3a-DNSN',
  S3b: 'VN-S3b-DNSN',
  S4a: 'VN-S4a-DNSN',
  S4b: 'VN-S4b-DNSN',
  S4c: 'VN-S4c-DNSN',
  S4d: 'VN-S4d-DNSN',
} as const;

export interface MicroGroupRow {
  group: MicroGroup;
  vat: MicroVatMethod;
  cit: MicroCitMethod;
  article: string;
  /** The mandatory books, by id. */
  books: string[];
  /**
   * B01-DNSN and B02-DNSN: prepared and submitted within `dueDays` of the
   * year end (Art. 10(1)(a)); null: none to submit (Art. 10(1)(b)).
   */
  statements: { forms: string[]; dueDays: number } | null;
  words: MicroWords;
}

const B = MICRO_BOOK_IDS;
const STATEMENTS = { forms: ['VN-B01-DNSN', 'VN-B02-DNSN'], dueDays: 90 };

export const MICRO_GROUPS: readonly MicroGroupRow[] = [
  {
    group: 1,
    vat: 'revenuePercent',
    cit: 'revenuePercent',
    article: 'Thông tư 58/2026 Điều 5',
    books: [B.S1],
    statements: null,
    words: {
      en: 'VAT and CIT as a % of revenue',
      vi: 'Nộp thuế GTGT và thuế TNDN theo tỷ lệ % trên doanh thu',
      pl: 'VAT i CIT jako % przychodu',
    },
  },
  {
    group: 2,
    vat: 'revenuePercent',
    cit: 'taxableIncome',
    article: 'Thông tư 58/2026 Điều 6',
    books: [B.S2a, B.S2b, B.S2c, B.S2d],
    statements: STATEMENTS,
    words: {
      en: 'VAT as a % of revenue, CIT on taxable income',
      vi: 'Nộp thuế GTGT theo tỷ lệ % trên doanh thu, thuế TNDN theo thu nhập tính thuế',
      pl: 'VAT jako % przychodu, CIT od dochodu do opodatkowania',
    },
  },
  {
    group: 3,
    vat: 'deduction',
    cit: 'revenuePercent',
    article: 'Thông tư 58/2026 Điều 7',
    books: [B.S3a, B.S3b],
    statements: null,
    words: {
      en: 'VAT by deduction, CIT as a % of revenue',
      vi: 'Nộp thuế GTGT theo phương pháp khấu trừ, thuế TNDN theo tỷ lệ % trên doanh thu',
      pl: 'VAT metodą odliczenia, CIT jako % przychodu',
    },
  },
  {
    group: 4,
    vat: 'deduction',
    cit: 'taxableIncome',
    article: 'Thông tư 58/2026 Điều 8',
    books: [B.S2b, B.S2c, B.S2d, B.S3b],
    statements: STATEMENTS,
    words: {
      en: 'VAT by deduction, CIT on taxable income',
      vi: 'Nộp thuế GTGT theo phương pháp khấu trừ, thuế TNDN theo thu nhập tính thuế',
      pl: 'VAT metodą odliczenia, CIT od dochodu do opodatkowania',
    },
  },
];

/** Every group may also keep these (Art. 9(1), "có thể sử dụng"). */
export const MICRO_OPTIONAL_BOOKS: readonly string[] = [
  B.S4a,
  B.S4b,
  B.S4c,
  B.S4d,
];

export function microGroupOf(
  vat: MicroVatMethod,
  cit: MicroCitMethod
): MicroGroupRow {
  return MICRO_GROUPS.find((g) => g.vat === vat && g.cit === cit)!;
}

/**
 * How the group changes, in words: with the tax methods, on their own
 * date (Art. 4(1)); only the regime waits for a year's start (Art. 4(3)–(4)).
 */
export const MICRO_GROUP_CHANGE_WORDS: MicroWords = {
  en: 'The group follows the company’s VAT and CIT methods under tax law and changes on the day they do (Circular 58/2026 Art. 4(1)); the books switch from that day, each carrying the last one’s closing balance (Art. 11(2)).',
  vi: 'Nhóm theo phương pháp nộp thuế GTGT, thuế TNDN của doanh nghiệp theo pháp luật thuế và thay đổi từ ngày phương pháp thay đổi (Thông tư 58/2026 Điều 4 khoản 1); sổ kế toán chuyển theo từ ngày đó, số dư cuối kỳ của sổ trước chuyển sang sổ sau (Điều 11 khoản 2).',
  pl: 'Grupa wynika z metod VAT i CIT spółki według prawa podatkowego i zmienia się w dniu ich zmiany (okólnik 58/2026 art. 4 ust. 1); księgi zmieniają się od tego dnia, przenosząc saldo zamknięcia poprzednich (art. 11 ust. 2).',
};

/**
 * No group set for the micro stretch in force (tools r143): the settings ask
 * for one. A group set for an earlier micro stretch, since undone or ended,
 * doesn't carry over: said only when there was one (`earlierGroup`; tools
 * r144, verifier-2 r102 S4 2: on a first stretch it would only puzzle).
 */
export function microGroupMissingWords(
  from: string | null,
  earlierGroup = false
): MicroWords {
  const en = from ? ` (from ${from})` : '';
  const vi = from ? ` (từ ngày ${from})` : '';
  const pl = from ? ` (od ${from})` : '';
  const carry = (words: string) => (earlierGroup ? ` ${words}` : '');
  return {
    en: `No tax group is set for this micro-enterprise period${en}. Set one: the VAT method (as a % of revenue, or by deduction) and the CIT method (as a % of revenue, or on taxable income) the company uses under tax law (Circular 58/2026 Art. 4(1)).${carry(
      'A group set for an earlier period doesn’t carry over.'
    )}`,
    vi: `Chưa chọn nhóm cho giai đoạn áp dụng chế độ kế toán doanh nghiệp siêu nhỏ này${vi}. Hãy chọn phương pháp tính thuế GTGT (tỷ lệ % trên doanh thu hoặc khấu trừ) và phương pháp tính thuế TNDN (tỷ lệ % trên doanh thu hoặc thu nhập tính thuế) mà doanh nghiệp áp dụng theo pháp luật thuế (Thông tư 58/2026 Điều 4 khoản 1).${carry(
      'Nhóm đã chọn cho giai đoạn trước không được chuyển sang.'
    )}`,
    pl: `Dla tego okresu mikroprzedsiębiorstwa${pl} nie ustawiono grupy podatkowej. Ustaw ją: metodę VAT (jako % przychodu lub przez odliczenie) i metodę CIT (jako % przychodu lub od dochodu do opodatkowania), które spółka stosuje według prawa podatkowego (okólnik 58/2026 art. 4 ust. 1).${carry(
      'Grupa ustawiona dla wcześniejszego okresu nie przechodzi dalej.'
    )}`,
  };
}

/**
 * The regime choice (TT58 Art. 4(3)–(4)): consistent for a fiscal year,
 * changed only at the start of the next one.
 */
export const MICRO_REGIME_CHANGE_WORDS: MicroWords = {
  en: 'A micro-enterprise may choose the SME regime (Circular 133/2016) instead, and a household business may choose Circular 58; either applies for a whole fiscal year and changes only at the start of the next one (Circular 58/2026 Art. 4(3)–(4)). With nothing posted yet this fiscal year, the change takes effect from this year’s start.',
  vi: 'Doanh nghiệp siêu nhỏ được lựa chọn áp dụng chế độ kế toán doanh nghiệp nhỏ và vừa (Thông tư 133/2016), hộ kinh doanh được lựa chọn áp dụng Thông tư 58; phải áp dụng nhất quán trong một năm tài chính và chỉ được thay đổi tại ngày bắt đầu kỳ kế toán năm tiếp theo (Thông tư 58/2026 Điều 4 khoản 3, 4). Nếu năm tài chính này chưa ghi sổ nghiệp vụ nào, thay đổi có hiệu lực từ đầu năm này.',
  pl: 'Mikroprzedsiębiorstwo może wybrać zamiast tego reżim MŚP (okólnik 133/2016), a działalność gospodarstwa domowego może wybrać okólnik 58; wybór obowiązuje przez cały rok obrotowy i zmienia się dopiero z początkiem następnego (okólnik 58/2026 art. 4 ust. 3–4). Jeśli w tym roku obrotowym nic jeszcze nie zaksięgowano, zmiana obowiązuje od początku tego roku.',
};

/* ------------------------------------------------------------------ */
/* Who is micro (Decree 80/2021 Điều 5.1, 6–10): a note, never a refusal */
/* ------------------------------------------------------------------ */

export const MICRO_SECTORS = [
  'agricultureIndustryConstruction',
  'tradeServices',
] as const;
export type MicroSector = typeof MICRO_SECTORS[number];

export interface MicroCriteriaRow {
  sector: MicroSector;
  /** Average insured employees in the year, at most ("không quá"). */
  maxInsuredHeadcount: number;
  /** đồng, at most: the year's total revenue, or else total capital. */
  maxRevenue: number;
  maxCapital: number;
  words: MicroWords;
}

export const MICRO_CRITERIA_SOURCE = {
  basis:
    'Nghị định 80/2021/NĐ-CP Điều 5 khoản 1 (sector: Điều 6; headcount: Điều 7; capital: Điều 8; revenue: Điều 9; self-declared: Điều 10)',
  source: DECREE_80,
  /** Said with every note (Q-116-1's remainder). */
  caveat: {
    en: 'Decree 80/2021 Art. 5(1), read as reproduced (marked in force there). No later amendment was found, but only secondary pages say so: Q-116-1, for an accountant to confirm.',
    vi: 'Nghị định 80/2021 Điều 5 khoản 1, đọc từ bản sao (được ghi là còn hiệu lực). Chưa thấy văn bản sửa đổi, nhưng điều này chỉ dựa trên nguồn thứ cấp: Q-116-1, cần kế toán xác nhận.',
    pl: 'Rozporządzenie 80/2021 art. 5 ust. 1, czytane z kopii (oznaczone tam jako obowiązujące). Nie znaleziono późniejszej zmiany, ale mówią o tym tylko źródła wtórne: Q-116-1, do potwierdzenia przez księgowego.',
  } as MicroWords,
};

export const MICRO_CRITERIA: readonly MicroCriteriaRow[] = [
  {
    sector: 'agricultureIndustryConstruction',
    maxInsuredHeadcount: 10,
    maxRevenue: 3_000_000_000,
    maxCapital: 3_000_000_000,
    words: {
      en: 'Agriculture, forestry, fisheries; industry and construction',
      vi: 'Nông nghiệp, lâm nghiệp, thủy sản; công nghiệp và xây dựng',
      pl: 'Rolnictwo, leśnictwo, rybołówstwo; przemysł i budownictwo',
    },
  },
  {
    sector: 'tradeServices',
    maxInsuredHeadcount: 10,
    maxRevenue: 10_000_000_000,
    maxCapital: 3_000_000_000,
    words: {
      en: 'Trade and services',
      vi: 'Thương mại và dịch vụ',
      pl: 'Handel i usługi',
    },
  },
];

export interface MicroEligibilityInput {
  /** The main registered business line's sector (Điều 6). */
  sector?: MicroSector | null;
  /** Average insured employees over last year's months (Điều 7). */
  insuredHeadcount?: number | null;
  /** Last year's revenue from goods and services (Điều 9), đồng. */
  revenue?: number | null;
  /** Total capital (nguồn vốn) at last year's end (Điều 8), đồng. */
  capital?: number | null;
}

export type MicroEligibilityVerdict = 'meets' | 'doesNotMeet' | 'unknown';

export interface MicroEligibility {
  verdict: MicroEligibilityVerdict;
  /** What decided it, or what is missing. */
  reasons: string[];
  /** The note shown; never a refusal. */
  note: MicroWords;
  basis: string;
  source: MicroSource;
  caveat: MicroWords;
}

const fmt = (n: number) => n.toLocaleString('en-US');

/** Decree 80's "does not meet" words, with the criteria's words. */
function notMeetingNote(words: MicroWords): MicroWords {
  return {
    en: `By these figures the company does not meet Decree 80/2021's micro-enterprise criteria (${words.en}). Nothing is refused: the company declares its own size. A company that stops qualifying keeps Circular 58 to the end of the fiscal year and changes regime from the next (Circular 58/2026 Art. 4(2)).`,
    vi: `Theo các số liệu này, doanh nghiệp không đáp ứng tiêu chí doanh nghiệp siêu nhỏ của Nghị định 80/2021 (${words.vi}). Không có gì bị từ chối: doanh nghiệp tự xác định quy mô. Doanh nghiệp không còn thuộc đối tượng được áp dụng Thông tư 58 đến hết năm tài chính hiện tại và áp dụng chế độ kế toán phù hợp từ năm tài chính kế tiếp (Thông tư 58/2026 Điều 4 khoản 2).`,
    pl: `Według tych liczb spółka nie spełnia kryteriów mikroprzedsiębiorstwa z rozporządzenia 80/2021 (${words.pl}). Niczego się nie odrzuca: spółka sama deklaruje swoją wielkość. Spółka, która przestaje je spełniać, stosuje okólnik 58 do końca roku obrotowego i zmienia reżim od następnego (okólnik 58/2026 art. 4 ust. 2).`,
  };
}

/**
 * Task vn12 (#116 piece 6): the sectors whose size limits these figures pass
 * (both revenue and capital over: within either is enough; with no revenue,
 * capital alone, Điều 9(2)). Pacioli keeps neither the sector nor the
 * headcount, so with every sector here the company is over whatever its
 * line; with one, only if that is its main line. Equal is within.
 */
export function microSectorsOver(
  revenue: number | null,
  capital: number
): MicroSector[] {
  return MICRO_CRITERIA.filter(
    (c) =>
      capital > c.maxCapital && (revenue === null || revenue > c.maxRevenue)
  ).map((c) => c.sector);
}

/**
 * Whether the figures meet Decree 80's micro criteria: at most 10 insured
 * employees, and the year's revenue or total capital within the sector's
 * limits ("không quá": equal is within). With no revenue (under a year, or
 * none yet: Điều 9(2)), capital alone. Missing inputs: unknown, except
 * more insured people than the limit, which doesn't meet it whatever the
 * figures (and, past every sector's limit, the sector) are (tools r150). It is a
 * note: the company declares its own size (Điều 10), so nothing is ever
 * refused by it.
 */
export function microEligibility(
  input: MicroEligibilityInput
): MicroEligibility {
  const base = {
    basis: MICRO_CRITERIA_SOURCE.basis,
    source: MICRO_CRITERIA_SOURCE.source,
    caveat: MICRO_CRITERIA_SOURCE.caveat,
  };
  const row = MICRO_CRITERIA.find((c) => c.sector === input.sector);
  const missing: string[] = [];
  if (!row) missing.push('sector');
  const headcount = input.insuredHeadcount;
  if (
    typeof headcount !== 'number' ||
    !Number.isFinite(headcount) ||
    headcount < 0
  )
    missing.push('insuredHeadcount');
  const revenue = typeof input.revenue === 'number' ? input.revenue : null;
  const capital = typeof input.capital === 'number' ? input.capital : null;
  // tools r150 (agent r195): Decree 80 asks for at most that many insured
  // people in any case (Điều 5(1): headcount and revenue or capital), so
  // more is "does not meet" whatever the figures, or the sector when every
  // sector's limit is passed.
  const maxHeadcount = row
    ? row.maxInsuredHeadcount
    : Math.max(...MICRO_CRITERIA.map((c) => c.maxInsuredHeadcount));
  if (
    !missing.includes('insuredHeadcount') &&
    (headcount as number) > maxHeadcount
  )
    return {
      verdict: 'doesNotMeet',
      reasons: [
        `insured headcount ${String(
          headcount
        )} > ${maxHeadcount}, whatever the revenue and capital`,
      ],
      note: notMeetingNote(
        row?.words ?? {
          en: `at most ${maxHeadcount} insured people in any sector`,
          vi: `không quá ${maxHeadcount} lao động tham gia bảo hiểm xã hội trong mọi lĩnh vực`,
          pl: `najwyżej ${maxHeadcount} osób ubezpieczonych w każdym sektorze`,
        }
      ),
      ...base,
    };
  if (revenue === null && capital === null) missing.push('revenue or capital');
  if (missing.length || !row)
    return {
      verdict: 'unknown',
      reasons: missing.map((m) => `missing: ${m}`),
      note: {
        en: `Whether this company is a micro-enterprise can't be told yet: give ${missing.join(
          ', '
        )}. It is the company's own declaration either way.`,
        vi: `Chưa xác định được doanh nghiệp có phải là doanh nghiệp siêu nhỏ hay không: cần ${missing.join(
          ', '
        )}. Doanh nghiệp tự xác định và kê khai quy mô.`,
        pl: `Nie da się jeszcze określić, czy spółka jest mikroprzedsiębiorstwem: podaj ${missing.join(
          ', '
        )}. To i tak deklaracja samej spółki.`,
      },
      ...base,
    };
  const reasons: string[] = [];
  const headcountOk = (headcount as number) <= row.maxInsuredHeadcount;
  reasons.push(
    `insured headcount ${String(headcount)} ${headcountOk ? '≤' : '>'} ${
      row.maxInsuredHeadcount
    }`
  );
  let sizeOk: boolean;
  if (revenue === null) {
    // Điều 9(2): no revenue yet (or under a year): capital alone (Điều 8).
    sizeOk = (capital as number) <= row.maxCapital;
    reasons.push(
      `no revenue given: capital ${fmt(capital as number)} ${
        sizeOk ? '≤' : '>'
      } ${fmt(row.maxCapital)} (Điều 9(2))`
    );
  } else {
    const revenueOk = revenue <= row.maxRevenue;
    const capitalOk = capital !== null && capital <= row.maxCapital;
    sizeOk = revenueOk || capitalOk;
    reasons.push(
      `revenue ${fmt(revenue)} ${revenueOk ? '≤' : '>'} ${fmt(row.maxRevenue)}`
    );
    if (capital !== null)
      reasons.push(
        `capital ${fmt(capital)} ${capitalOk ? '≤' : '>'} ${fmt(
          row.maxCapital
        )}`
      );
  }
  const meets = headcountOk && sizeOk;
  return {
    verdict: meets ? 'meets' : 'doesNotMeet',
    reasons,
    note: meets
      ? {
          en: `By these figures the company meets Decree 80/2021's micro-enterprise criteria (${row.words.en}).`,
          vi: `Theo các số liệu này, doanh nghiệp đáp ứng tiêu chí doanh nghiệp siêu nhỏ của Nghị định 80/2021 (${row.words.vi}).`,
          pl: `Według tych liczb spółka spełnia kryteria mikroprzedsiębiorstwa z rozporządzenia 80/2021 (${row.words.pl}).`,
        }
      : notMeetingNote(row.words),
    ...base,
  };
}

/* ------------------------------------------------------------------ */
/* Decree 141/2026 Art. 2: the CIT exemption at ≤ 1 billion (a note)   */
/* ------------------------------------------------------------------ */

export const MICRO_CIT_EXEMPTION = {
  /** đồng: last tax year's total revenue, at most ("từ 01 tỷ đồng trở xuống"). */
  maxRevenue: 1_000_000_000,
  from: '2026-01-01',
  basis:
    'Nghị định 141/2026/NĐ-CP Art. 2 (adds Art. 4(15) to Nghị định 320/2025/NĐ-CP), in force 01/01/2026 (Art. 3)',
  source: DECREE_141,
  note: {
    en: 'Decree 141/2026: an enterprise whose last tax year’s total revenue (sales and services, financial income and other income) was at most 1 billion đồng is exempt from CIT, unless it is a subsidiary or linked company of one that isn’t. It changes the tax, not the group or the books: whether it changes the group is Q-116-5, for an accountant.',
    vi: 'Nghị định 141/2026: doanh nghiệp có tổng doanh thu năm trước liền kề (bán hàng, cung cấp dịch vụ, hoạt động tài chính và thu nhập khác) từ 01 tỷ đồng trở xuống được miễn thuế TNDN, trừ công ty con hoặc công ty có quan hệ liên kết với doanh nghiệp không được miễn. Điều này thay đổi số thuế, không thay đổi nhóm hay sổ kế toán: có thay đổi nhóm hay không là câu hỏi Q-116-5, cần kế toán trả lời.',
    pl: 'Rozporządzenie 141/2026: przedsiębiorstwo, którego łączny przychód w poprzednim roku podatkowym (sprzedaż i usługi, przychody finansowe i inne) nie przekroczył 1 mld đồng, jest zwolnione z CIT, chyba że jest spółką zależną lub powiązaną z niezwolnioną. Zmienia to podatek, nie grupę ani księgi: czy zmienia grupę, to pytanie Q-116-5 do księgowego.',
  } as MicroWords,
};

/* ------------------------------------------------------------------ */
/* The %-of-revenue rates (nothing is worked out from them yet)         */
/* ------------------------------------------------------------------ */

export interface MicroRateRow {
  /** Percent of revenue, as text ("0.3"). */
  percent: string;
  /** Task vn12 (piece 4): the kinds of business the row takes, and its point. */
  kinds: readonly HouseholdSectorGroup[];
  article: MicroWords;
  activity: MicroWords;
  /**
   * Set when the reproductions read disagree on this row: the figure is
   * unconfirmed, and nothing may be computed from it until it is re-read.
   */
  unconfirmed?: MicroWords;
}

export interface MicroRateTable {
  tax: 'VAT' | 'CIT';
  from: string;
  basis: string;
  source: MicroSource;
  /** Who it applies to, as the text says. */
  appliesTo: MicroWords;
  rows: MicroRateRow[];
  /** A second reproduction the rows were checked against, and the result. */
  checkedAgainst?: { source: MicroSource; reading: MicroWords };
}

const vatArticle = (point: string): MicroWords => ({
  en: `Law 48/2024 Art. 12(2)(${point})`,
  vi: `Luật 48/2024 Điều 12 khoản 2 điểm ${point}`,
  pl: `ustawa 48/2024 art. 12 ust. 2 lit. ${point}`,
});
const citArticle = (point: string): MicroWords => ({
  en: `Decree 320/2025 Art. 12(4)(${point})`,
  vi: `Nghị định 320/2025 Điều 12 khoản 4 điểm ${point}`,
  pl: `dekret 320/2025 art. 12 ust. 4 lit. ${point}`,
});

export const MICRO_VAT_REVENUE_RATES: MicroRateTable = {
  tax: 'VAT',
  from: '2025-07-01',
  basis:
    'Law 48/2024/QH15 Art. 12(2)(b), in force 01/7/2025 (Art. 18(1)); Law 149/2025/QH15 (in force 01/01/2026) repeals only Art. 12(3)',
  source: VAT_LAW,
  appliesTo: {
    en: 'The direct method on revenue (Art. 12(2)(a)): among others, enterprises with annual revenue under 1 billion đồng that have not chosen the deduction method.',
    vi: 'Phương pháp tính trực tiếp trên doanh thu (Điều 12 khoản 2 điểm a): trong đó có doanh nghiệp có doanh thu năm dưới 1 tỷ đồng, trừ trường hợp tự nguyện áp dụng phương pháp khấu trừ.',
    pl: 'Metoda bezpośrednia od przychodu (art. 12 ust. 2 lit. a): m.in. przedsiębiorstwa z rocznym przychodem poniżej 1 mld đồng, które nie wybrały metody odliczenia.',
  },
  rows: [
    {
      percent: '1',
      kinds: ['goods'],
      article: vatArticle('b1'),
      activity: {
        en: 'Distribution and supply of goods',
        vi: 'Phân phối, cung cấp hàng hóa',
        pl: 'Dystrybucja i dostawa towarów',
      },
    },
    {
      percent: '5',
      kinds: ['services', 'leasing', 'agents', 'digital'],
      article: vatArticle('b2'),
      activity: {
        en: 'Services; construction without materials',
        vi: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu',
        pl: 'Usługi; budownictwo bez materiałów',
      },
    },
    {
      percent: '3',
      kinds: ['production'],
      article: vatArticle('b3'),
      activity: {
        en: 'Production, transport, services tied to goods; construction with materials',
        vi: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu',
        pl: 'Produkcja, transport, usługi związane z towarami; budownictwo z materiałami',
      },
    },
    {
      percent: '2',
      kinds: ['other'],
      article: vatArticle('b4'),
      activity: {
        en: 'Other business activities',
        vi: 'Hoạt động kinh doanh khác',
        pl: 'Pozostała działalność',
      },
    },
  ],
};

export const MICRO_CIT_REVENUE_RATES: MicroRateTable = {
  tax: 'CIT',
  from: '2025-01-01',
  basis:
    'Nghị định 320/2025/NĐ-CP Art. 12(4), applied from the 2025 tax year (Art. 24(1)); Nghị định 141/2026 leaves it unchanged',
  source: DECREE_320,
  appliesTo: {
    en: 'Enterprises with annual revenue of at most 3 billion đồng (Art. 11) that cannot determine the costs and income of their business.',
    vi: 'Doanh nghiệp có tổng doanh thu năm không quá 03 tỷ đồng (Điều 11), trong trường hợp không xác định được chi phí, thu nhập của hoạt động sản xuất, kinh doanh.',
    pl: 'Przedsiębiorstwa z rocznym przychodem nie wyższym niż 3 mld đồng (art. 11), które nie potrafią ustalić kosztów i dochodu działalności.',
  },
  rows: [
    {
      percent: '0.3',
      kinds: ['goods'],
      article: citArticle('a'),
      activity: {
        en: 'Distribution and supply of goods',
        vi: 'Phân phối, cung cấp hàng hóa',
        pl: 'Dystrybucja i dostawa towarów',
      },
    },
    {
      percent: '1.2',
      kinds: ['production'],
      article: citArticle('b'),
      activity: {
        en: 'Production, transport, services tied to goods; construction with materials',
        vi: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu',
        pl: 'Produkcja, transport, usługi związane z towarami; budownictwo z materiałami',
      },
    },
    {
      percent: '1.5',
      kinds: ['services'],
      article: citArticle('c'),
      activity: {
        en: 'Services (deposit and loan interest included); construction without materials',
        vi: 'Dịch vụ (bao gồm cả lãi tiền gửi, lãi tiền cho vay), xây dựng không bao thầu nguyên vật liệu',
        pl: 'Usługi (w tym odsetki od lokat i pożyczek); budownictwo bez materiałów',
      },
    },
    {
      percent: '4',
      kinds: ['leasing', 'agents'],
      article: citArticle('c'),
      activity: {
        en: 'Leasing of assets; insurance, lottery and multi-level sales agency',
        vi: 'Cho thuê tài sản, đại lý bảo hiểm, đại lý xổ số, đại lý bán hàng đa cấp',
        pl: 'Najem aktywów; agencja ubezpieczeniowa, loteryjna i sprzedaży wielopoziomowej',
      },
    },
    {
      percent: '4',
      kinds: ['digital'],
      article: citArticle('d'),
      activity: {
        en: 'Digital content: entertainment, games, digital film, photos, music, advertising',
        vi: 'Cung cấp sản phẩm và dịch vụ nội dung thông tin số về giải trí, trò chơi điện tử, phim số, ảnh số, nhạc số, quảng cáo số',
        pl: 'Treści cyfrowe: rozrywka, gry, film, zdjęcia, muzyka, reklama cyfrowa',
      },
    },
    {
      percent: '0.5',
      kinds: ['other'],
      article: citArticle('đ'),
      activity: {
        en: 'Other activities',
        vi: 'Hoạt động khác',
        pl: 'Pozostała działalność',
      },
    },
  ],
  // Task vn12 (issue 116): settled from the Official Gazette, its printed
  // pages read by the dev and by the verifier.
  checkedAgainst: {
    source: DECREE_320_GAZETTE,
    reading: {
      en: 'The Official Gazette (No. 338, 19/06/2026, pages 73–74) prints Art. 12(4) as: (a) 0,3%; (b) 1,2%; (c) services 1,5%, leasing and insurance, lottery and multi-level agents 4%; (d) digital content 4%; (đ) "Hoạt động khác: 0,5%". The 5% one reproduction gives for services is Art. 12(5)(a), for cooperatives and public bodies.',
      vi: 'Công báo số 338 ngày 19/06/2026 (trang 73–74) in Điều 12 khoản 4: a) 0,3%; b) 1,2%; c) dịch vụ 1,5%, cho thuê tài sản và đại lý bảo hiểm, xổ số, bán hàng đa cấp 4%; d) nội dung thông tin số 4%; đ) "Hoạt động khác: 0,5%". Mức 5% cho dịch vụ trong một bản sao là của Điều 12 khoản 5 điểm a, dành cho hợp tác xã và đơn vị sự nghiệp.',
      pl: 'Dziennik urzędowy (nr 338, 19/06/2026, s. 73–74) podaje art. 12 ust. 4: (a) 0,3%; (b) 1,2%; (c) usługi 1,5%, najem oraz agenci ubezpieczeniowi, loteryjni i sprzedaży wielopoziomowej 4%; (d) treści cyfrowe 4%; (đ) „Hoạt động khác: 0,5%”. Stawka 5% dla usług z jednej reprodukcji to art. 12 ust. 5 lit. a, dla spółdzielni i jednostek publicznych.',
    },
  },
};

/**
 * Task vn12 (issue 116, piece 4): what is said beside the figures. The two
 * CIT conditions are the owner's to know, so they are never in a fold.
 */
export const MICRO_REVENUE_TAX_WORDS: Record<
  | 'citConditions'
  | 'vatCondition'
  | 'citExempt'
  | 'interest'
  | 'preview'
  | 'noGroup',
  MicroWords
> = {
  citConditions: {
    en: 'CIT on revenue is for a company with at most 3 billion đồng of total revenue last year that can’t determine its costs and income (Decree 320/2025 Art. 12(4)). Pacioli doesn’t check either: you are the one who knows.',
    vi: 'Thuế TNDN theo tỷ lệ % trên doanh thu dành cho doanh nghiệp có tổng doanh thu năm trước không quá 3 tỷ đồng và không xác định được chi phí, thu nhập (Nghị định 320/2025 Điều 12 khoản 4). Pacioli không kiểm tra hai điều này: chỉ doanh nghiệp biết.',
    pl: 'CIT od przychodu jest dla firmy, której łączny przychód w zeszłym roku nie przekroczył 3 mld đồng i która nie potrafi ustalić kosztów i dochodu (dekret 320/2025 art. 12 ust. 4). Pacioli tego nie sprawdza: wie to tylko firma.',
  },
  vatCondition: {
    en: 'VAT on revenue is for a company with less than 1 billion đồng of revenue a year that hasn’t chosen the deduction method, and for some others (Law 48/2024 Art. 12(2)(a)).',
    vi: 'Thuế GTGT tính trực tiếp trên doanh thu dành cho doanh nghiệp có doanh thu năm dưới 1 tỷ đồng không chọn phương pháp khấu trừ, và một số trường hợp khác (Luật 48/2024 Điều 12 khoản 2 điểm a).',
    pl: 'VAT od przychodu jest dla firmy z przychodem poniżej 1 mld đồng rocznie, która nie wybrała metody odliczenia, i dla niektórych innych (ustawa 48/2024 art. 12 ust. 2 lit. a).',
  },
  citExempt: {
    en: 'A company whose total revenue last year was at most 1 billion đồng may be exempt from CIT, unless it belongs to or is linked with a company that isn’t (Decree 141/2026 Art. 2). The figure here doesn’t take that off.',
    vi: 'Doanh nghiệp có tổng doanh thu năm trước không quá 1 tỷ đồng có thể được miễn thuế TNDN, trừ khi là công ty con hoặc có quan hệ liên kết với doanh nghiệp không được miễn (Nghị định 141/2026 Điều 2). Số thuế ở đây chưa trừ phần này.',
    pl: 'Firma, której łączny przychód w zeszłym roku nie przekroczył 1 mld đồng, może być zwolniona z CIT, chyba że należy do firmy niezwolnionej lub jest z nią powiązana (dekret 141/2026 art. 2). Kwota tutaj tego nie uwzględnia.',
  },
  interest: {
    en: 'Financial income (account 515) was {amount}. It isn’t in the figure. Interest on deposits and loans is also taxed at 1.5 % (Decree 320/2025 Art. 12(4)(c)); ask your accountant what else of it is.',
    vi: 'Doanh thu hoạt động tài chính (tài khoản 515) là {amount}, chưa tính vào số thuế này. Lãi tiền gửi, lãi cho vay cũng chịu thuế TNDN 1,5% (Nghị định 320/2025 Điều 12 khoản 4 điểm c); phần còn lại hãy hỏi kế toán.',
    pl: 'Przychody finansowe (konto 515) wyniosły {amount}. Nie ma ich w tej kwocie. Odsetki od lokat i pożyczek też są opodatkowane stawką 1,5% (dekret 320/2025 art. 12 ust. 4 lit. c); o resztę zapytaj księgowego.',
  },
  preview: {
    en: 'A preview from your books. Nothing is posted or filed.',
    vi: 'Số liệu xem trước từ sổ kế toán. Pacioli không ghi sổ và không nộp tờ khai.',
    pl: 'Podgląd z Twoich ksiąg. Nic nie jest księgowane ani składane.',
  },
  noGroup: {
    en: 'In tax group 4, VAT is by deduction and CIT is on taxable income, so neither is worked out from revenue.',
    vi: 'Ở nhóm 4, thuế GTGT tính theo phương pháp khấu trừ và thuế TNDN tính trên thu nhập tính thuế, nên không tính thuế trên doanh thu.',
    pl: 'W grupie 4 VAT jest metodą odliczenia, a CIT od dochodu, więc nic nie jest liczone od przychodu.',
  },
};

/* ------------------------------------------------------------------ */
/* Preview maps (Q-116-6, Q-116-7)                                       */
/* ------------------------------------------------------------------ */

/** S2b-DNSN's cost kinds, a–e as the form letters them (đ included). */
export const MICRO_COST_KINDS = ['a', 'b', 'c', 'd', 'đ', 'e'] as const;
export type MicroCostKind = typeof MICRO_COST_KINDS[number];

export const MICRO_COST_KIND_WORDS: Record<MicroCostKind, MicroWords> = {
  a: {
    en: 'Raw materials, materials, fuel, energy and goods used in the business',
    vi: 'Chi phí nguyên liệu, vật liệu, nhiên liệu, năng lượng, hàng hóa sử dụng vào sản xuất, kinh doanh',
    pl: 'Surowce, materiały, paliwo, energia i towary zużyte w działalności',
  },
  b: {
    en: 'Wages, allowances, compulsory insurance and other pay to employees',
    vi: 'Chi phí tiền lương, tiền công, các khoản phụ cấp, bảo hiểm bắt buộc và các khoản chi trả cho người lao động',
    pl: 'Wynagrodzenia, dodatki, obowiązkowe ubezpieczenia i inne świadczenia dla pracowników',
  },
  c: {
    en: 'Depreciation of fixed assets used in the business',
    vi: 'Chi phí khấu hao tài sản cố định phục vụ cho hoạt động sản xuất, kinh doanh',
    pl: 'Amortyzacja środków trwałych używanych w działalności',
  },
  d: {
    en: 'Bought-in services: electricity, water, telephone, internet, transport, rent, repairs, …',
    vi: 'Chi phí dịch vụ mua ngoài như điện, nước, điện thoại, internet, vận chuyển, thuê tài sản, sửa chữa, …',
    pl: 'Usługi obce: prąd, woda, telefon, internet, transport, najem, naprawy, …',
  },
  đ: {
    en: 'Interest on business loans',
    vi: 'Chi phí trả lãi tiền vay vốn sản xuất, kinh doanh',
    pl: 'Odsetki od kredytów na działalność',
  },
  e: {
    en: 'Other spending directly for the business',
    vi: 'Các khoản chi khác phục vụ trực tiếp hoạt động sản xuất, kinh doanh',
    pl: 'Inne wydatki bezpośrednio na działalność',
  },
};

/**
 * S2b's cost kind of an expense posting, by TT133 account (Q-116-6,
 * preview). TT133 posts costs by function (632, 642, 635, 811) and S2b
 * asks for them by nature, so the posting's other side decides: the
 * rules in order, the first that matches; anything else is `e`.
 * `expense`: the debited cost account; `counter`: the credited account it
 * came from. Both match an account and its sub-accounts. 154 (work in
 * progress) is not a cost of the period: its costs reach S2b as goods (632
 * against 155/156) when sold.
 */
export interface MicroCostKindRule {
  kind: MicroCostKind;
  expense?: string[];
  counter?: string[];
}

export const MICRO_COST_EXPENSE_ACCOUNTS: readonly string[] = [
  '632',
  '642',
  '635',
  '811',
];

export const MICRO_COST_KIND_MAP = {
  status: 'preview' as const,
  question: 'Q-116-6',
  rules: [
    { kind: 'đ', expense: ['635'] },
    { kind: 'e', expense: ['811'] },
    { kind: 'c', counter: ['214'] },
    // Not 338 as a whole: 3388 is other payables, 3386 deposits taken.
    { kind: 'b', counter: ['334', '3382', '3383', '3384', '3385'] },
    { kind: 'a', counter: ['152', '153', '155', '156'] },
    { kind: 'd', counter: ['331', '111', '112', '141', '242'] },
  ] as MicroCostKindRule[],
  fallback: 'e' as MicroCostKind,
  note: {
    en: 'Preview: Pacioli’s own reading of which TT133 postings fall in each of S2b-DNSN’s cost kinds, until an accountant answers Q-116-6.',
    vi: 'Bản xem trước: cách Pacioli tự xếp các bút toán theo Thông tư 133 vào từng loại chi phí của sổ S2b-DNSN, cho đến khi kế toán trả lời câu hỏi Q-116-6.',
    pl: 'Podgląd: własne przyporządkowanie Pacioli księgowań TT133 do rodzajów kosztów S2b-DNSN, dopóki księgowy nie odpowie na Q-116-6.',
  } as MicroWords,
};

const underAny = (code: string, roots: readonly string[] | undefined) =>
  Boolean(roots?.some((r) => code === r || code.startsWith(r)));

/**
 * The cost kind of a posting: `expense` the cost account debited, `counter`
 * the account credited against it; null when `expense` is not a cost
 * account S2b reads.
 */
export function microCostKindOf(
  expense: string,
  counter: string
): MicroCostKind | null {
  if (!underAny(expense, MICRO_COST_EXPENSE_ACCOUNTS)) return null;
  for (const rule of MICRO_COST_KIND_MAP.rules) {
    if (rule.expense && !underAny(expense, rule.expense)) continue;
    if (rule.counter && !underAny(counter, rule.counter)) continue;
    return rule.kind;
  }
  return MICRO_COST_KIND_MAP.fallback;
}

/**
 * Moving from TT132: Art. 11(1) names each TT132 account and the TT58
 * book its balance opens; Pacioli posts the opening on TT133's chart, so
 * each needs a TT133 account too (Q-116-7, preview). Several candidates:
 * the opening must split the balance (TT132 1521 holds both materials and
 * tools; 1526 both products and goods).
 */
export interface Tt132OpeningRow {
  tt132: string;
  /** As TT58 Art. 11(1) names it. */
  tt132Name: string;
  /** Its usual side (Art. 11(1): "số dư Nợ" / "số dư Có"), the only one the
   * article names. The other one is the caller's to say (Q-116-14). */
  side: 'debit' | 'credit';
  /** The TT58 book it opens (Art. 11(1)). */
  book: string;
  /** TT133 leaf accounts, first the default (unless `parts`). */
  tt133: string[];
  /**
   * Task vn12 (Q-116-15): TT132 keeps several things on it (loans,
   * advances, prepaid costs) that TT133 keeps apart, so there is no
   * default: each part names its own account.
   */
  parts?: true;
  /** 211 is net of depreciation; TT133 keeps that on these, per account. */
  depreciation?: Record<string, string>;
  note?: string;
}

export const TT132_TO_TT133_OPENING = {
  status: 'preview' as const,
  question: 'Q-116-7',
  basis:
    'Thông tư 58/2026 Điều 11 khoản 1 (the TT132 accounts and the books they open)',
  source: TT58,
  rows: [
    {
      tt132: '1111',
      tt132Name: 'Tiền mặt',
      side: 'debit',
      book: B.S2d,
      tt133: ['1111'],
    },
    {
      tt132: '1112',
      tt132Name: 'Tiền gửi ngân hàng',
      side: 'debit',
      book: B.S2d,
      tt133: ['1121', '1281'],
      note: 'Demand deposits 1121; a term deposit 1281',
    },
    {
      tt132: '1311',
      tt132Name: 'Phải thu khách hàng',
      side: 'debit',
      book: B.S4a,
      tt133: ['131'],
    },
    {
      tt132: '1318',
      tt132Name: 'Các khoản nợ phải thu khác',
      side: 'debit',
      book: B.S4a,
      tt133: ['1388', '141', '242', '1386', '331'],
      parts: true,
      note: 'One line per part: other receivables 1388, an employee’s advance 141, prepaid costs 242, deposits paid 1386, an advance to a supplier 331',
    },
    {
      tt132: '3311',
      tt132Name: 'Phải trả người lao động',
      side: 'credit',
      book: B.S4a,
      tt133: ['3341', '3348'],
      note: 'Employees 3341, other workers 3348',
    },
    {
      tt132: '3312',
      tt132Name: 'Các khoản trích theo lương',
      side: 'credit',
      book: B.S4a,
      tt133: ['3383', '3384', '3385', '3382'],
      note: 'TT133 splits it by fund: social insurance 3383, health 3384, unemployment 3385, union fee 3382',
    },
    {
      tt132: '3318',
      tt132Name: 'Các khoản nợ phải trả khác',
      side: 'credit',
      book: B.S4a,
      tt133: ['331', '3411', '3412', '3388', '335', '3386', '3387', '131'],
      parts: true,
      note: 'One line per part: suppliers owed 331, loans 3411, finance leases 3412, other payables 3388, accrued costs 335, deposits taken 3386, income not yet earned 3387, a customer’s prepayment 131',
    },
    {
      tt132: '1313',
      tt132Name: 'Thuế GTGT được khấu trừ',
      side: 'debit',
      book: B.S3b,
      tt133: ['1331'],
    },
    {
      tt132: '33131',
      tt132Name: 'Thuế GTGT phải nộp',
      side: 'credit',
      book: B.S3b,
      tt133: ['33311'],
    },
    {
      tt132: '1521',
      tt132Name: 'Nguyên vật liệu, dụng cụ',
      side: 'debit',
      book: B.S2c,
      tt133: ['152', '153'],
      note: 'Materials 152, tools 153: split by item',
    },
    {
      tt132: '1524',
      tt132Name: 'Chi phí sản xuất kinh doanh dở dang',
      side: 'debit',
      book: B.S2c,
      tt133: ['154'],
    },
    {
      tt132: '1526',
      tt132Name: 'Thành phẩm, hàng hóa',
      side: 'debit',
      book: B.S2c,
      tt133: ['1561', '155'],
      note: 'Goods 1561, finished products 155: split by item',
    },
    {
      tt132: '211',
      tt132Name: 'Tài sản cố định',
      side: 'debit',
      book: B.S4b,
      tt133: ['2111', '2113'],
      depreciation: { '2111': '2141', '2113': '2143' },
      note: 'Tangible 2111, intangible 2113; TT133 keeps depreciation on 214 (2141, 2143), so the cost and its depreciation open separately',
    },
    {
      tt132: '33134',
      tt132Name: 'Thuế thu nhập doanh nghiệp',
      side: 'credit',
      book: B.S2b,
      tt133: ['3334'],
    },
    {
      tt132: '33138',
      tt132Name: 'Thuế khác, phí, lệ phí và các khoản khác phải nộp Nhà nước',
      side: 'credit',
      book: B.S4c,
      tt133: ['33382', '3339', '3335', '3332', '3333', '3336', '3337', '33381'],
      note: 'TT133 splits 333 by tax: other taxes 33382, fees 3339, PIT 3335, special consumption 3332, import and export 3333, natural resources 3336, land 3337, environment 33381',
    },
    {
      tt132: '4111',
      tt132Name: 'Vốn góp của chủ sở hữu',
      side: 'credit',
      book: B.S4d,
      tt133: ['4111'],
    },
    {
      tt132: '4118',
      tt132Name: 'Lợi nhuận sau thuế chưa phân phối',
      side: 'credit',
      book: B.S4d,
      tt133: ['4211'],
      note: 'TT58 Art. 11(1)(g) names TT132 4118 "Lợi nhuận sau thuế chưa phân phối"; opened at a fiscal year’s start it is prior years’ profit, so 4211 (TT133 Điều 55)',
    },
  ] as Tt132OpeningRow[],
  note: {
    en: 'Preview: TT58 says which book each TT132 balance opens; the TT133 account under it is Pacioli’s own reading, until an accountant answers Q-116-7.',
    vi: 'Bản xem trước: Thông tư 58 quy định số dư từng tài khoản theo Thông tư 132 chuyển vào sổ nào; tài khoản Thông tư 133 tương ứng là cách hiểu của Pacioli, cho đến khi kế toán trả lời câu hỏi Q-116-7.',
    pl: 'Podgląd: okólnik 58 mówi, którą księgę otwiera każde saldo TT132; konto TT133 pod nim to własne odczytanie Pacioli, dopóki księgowy nie odpowie na Q-116-7.',
  } as MicroWords,
};
