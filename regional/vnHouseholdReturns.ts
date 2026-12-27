/**
 * Pacioli (#135, task hh3): the layouts of a Vietnamese household
 * business's returns, as data, for the figures' preview:
 *
 * - **01/CNKD** (Circular 50/2026/TT-BTC, replacing Circular 18/2026's; not
 *   replaced by Circular 89/2026): the return above 1 billion đồng a year,
 *   quarterly (or monthly above 50 billion). Section A, one row per sector
 *   group under I.1 (the head office): [11] total revenue, [12] of which not
 *   subject to VAT, [13] of which at 0 %, [14] VAT; [15] taxable revenue,
 *   [16] revenue deducted to reach taxable revenue (the 1-billion
 *   allowance), [17] PIT; IV [18] total, V [19] exempted, VI [20] still
 *   due; and the closing line on the allowance left for later periods.
 * - **01/TKN-CNKD** (Circular 89/2026/TT-BTC Appendix I, replacing Circular
 *   50/2026's; Decision 2551/QĐ-BTC corrects only the lottery forms' names
 *   in Art. 99(5)): the yearly revenue notice at 1 billion or less. Section
 *   A, I.1 [08] one line per sector group (1)–(6), I.3 [10] lottery,
 *   insurance and multi-level sales agents, I.6 [13] the totals [13.1] …;
 *   its own note: at 1 billion or less only revenue is notified, no tax.
 * - **01/BK-STK** (Circular 18/2026/TT-BTC): the business's bank accounts
 *   and e-wallets, [03] … [09].
 *
 * Read on 2026-12-14 as reproduced on expertis.vn, and on 2026-12-15
 * (task hh6) against the signed texts in the Official Gazette: 01/CNKD
 * (Circular 50), 01/BK-STK (Circular 18) and the due dates match, so
 * their sources are primary; Circular 89/2026 (01/TKN-CNKD) isn't on the
 * Gazette yet and stays secondary. The due dates are Decree 68/2026's
 * (with Decree 141/2026's 1 billion) Art. 8(1)(a), 8(3) and
 * 10(1), Circular 18/2026 Art. 4(1)(d) and Circular 50/2026 Art. 4(2).
 *
 * The readings (the lead's OK of hh3's plan, 12-14): the crossing quarter's
 * 01/CNKD carries the year from 1 January (L-2); agents have no 01/CNKD row,
 * the paying organization filing for them (Decree 68 Art. 8(7)), and
 * leasing goes on row 1.3 with the real-estate note (L-3); a month is the
 * period when last year's revenue was over 50 billion (L-4). A preview
 * until a Vietnamese accountant has checked it.
 */
import {
  HOUSEHOLD_GAZETTE,
  HOUSEHOLD_GAZETTE_CHECKED_ON,
  householdNotFound,
} from 'regional/vnHousehold';
import {
  HOUSEHOLD_INCOME_WORDS,
  HOUSEHOLD_TAX_WORDS,
} from 'regional/vnHouseholdTax';
import type {
  HouseholdSectorGroup,
  HouseholdWords,
} from 'regional/vnHouseholdTax';

const EXPERTIS = 'https://expertis.vn';
const G = HOUSEHOLD_GAZETTE;
/**
 * task hh6 (item 2): each entry its own `kind`, the signed texts the
 * Official Gazette's (team/task/hh6/signed-reading.md); Circular 89/2026
 * (01/TKN-CNKD) wasn't found there.
 */
export const HOUSEHOLD_RETURN_SOURCES = {
  cnkd: {
    text: 'Circular 50/2026/TT-BTC, Art. 3 and form 01/CNKD (Công báo No. 288, 29/05/2026)',
    url: G.tt50,
    kind: 'primary' as const,
  },
  tkn: {
    text: 'Circular 89/2026/TT-BTC, Art. 99(5) and Appendix I form 01/TKN-CNKD, as in 24/2026/VBHN-BTC',
    url: `${EXPERTIS}/wp-content/uploads/2026/10/DANH-MUC-MAU-BIEU_VBHN_24_2026_VBHN-TT-BTC.pdf`,
    kind: 'secondary' as const,
  },
  bkstk: {
    text: 'Circular 18/2026/TT-BTC, Art. 4(1)(d) and form 01/BK-STK (Công báo No. 159, 25/03/2026)',
    url: G.tt18,
    kind: 'primary' as const,
  },
  decree: {
    text: 'Decree 68/2026/NĐ-CP, Art. 8, 9, 10 and 13(4) (Công báo No. 152, 19/03/2026)',
    url: G.nd68,
    kind: 'primary' as const,
  },
  amendment: {
    text: 'Decree 141/2026/NĐ-CP, Art. 1(1): 1 billion đồng in place of 500 million in Decree 68 (Công báo No. 272, 14/05/2026)',
    url: G.nd141,
    kind: 'primary' as const,
  },
  bkstkDeadline: {
    text: 'Circular 50/2026/TT-BTC, Art. 4(2) (Công báo No. 288, 29/05/2026)',
    url: G.tt50,
    kind: 'primary' as const,
  },
  readOn: HOUSEHOLD_GAZETTE_CHECKED_ON,
  kind: 'mixed' as const,
  notFound: householdNotFound('Circular 89/2026/TT-BTC (form 01/TKN-CNKD)'),
};

export const HOUSEHOLD_RETURN_FORMS = [
  '01/CNKD',
  '01/TKN-CNKD',
  '01/BK-STK',
  // #136 (task hh4): the yearly PIT settlement under the income method.
  '02/CNKD-TNCN-QTT',
] as const;
export type HouseholdReturnForm = typeof HOUSEHOLD_RETURN_FORMS[number];

export const HOUSEHOLD_RETURN_FORM_WORDS: Record<
  HouseholdReturnForm,
  HouseholdWords
> = {
  '01/CNKD': {
    vi: 'Tờ khai thuế đối với hộ kinh doanh, cá nhân kinh doanh',
    en: 'Household tax return',
    pl: 'Deklaracja podatkowa gospodarstwa',
  },
  '01/TKN-CNKD': {
    vi: 'Thông báo doanh thu/Tờ khai thuế năm',
    en: 'Yearly revenue notice',
    pl: 'Roczne zgłoszenie przychodu',
  },
  '01/BK-STK': {
    vi: 'Thông báo số tài khoản/số hiệu ví điện tử',
    en: 'Bank accounts and e-wallets notice',
    pl: 'Zgłoszenie rachunków i portfeli elektronicznych',
  },
  '02/CNKD-TNCN-QTT': {
    vi: 'Tờ khai quyết toán thuế TNCN',
    en: 'PIT settlement return',
    pl: 'Roczne rozliczenie PIT',
  },
};

/** 01/CNKD's and 01/TKN-CNKD's six sector rows, in the forms' order. */
export const RETURN_GROUP_ROWS = [
  {
    n: 1,
    letter: 'a',
    vi: 'Phân phối, cung cấp hàng hóa',
    en: 'Selling goods',
    pl: 'Sprzedaż towarów',
  },
  {
    n: 2,
    letter: 'b',
    vi: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu',
    en: 'Services, construction without materials',
    pl: 'Usługi, budowa bez materiałów',
  },
  {
    n: 3,
    letter: 'c',
    vi: 'Hoạt động cho thuê tài sản trừ bất động sản',
    en: 'Renting out property other than real estate',
    pl: 'Wynajem mienia innego niż nieruchomości',
  },
  {
    n: 4,
    letter: 'd',
    vi: 'Sản xuất, vận tải, dịch vụ có gắn với hàng hóa, xây dựng có bao thầu nguyên vật liệu',
    en: 'Making goods, transport, services with goods, construction with materials',
    pl: 'Produkcja, transport, usługi z towarem, budowa z materiałami',
  },
  {
    n: 5,
    letter: 'đ',
    vi: 'Hoạt động cung cấp sản phẩm nội dung thông tin số về giải trí, trò chơi điện tử, phim số, ảnh số, nhạc số, quảng cáo số',
    en: 'Digital content (games, film, photos, music, ads)',
    pl: 'Treści cyfrowe (gry, filmy, zdjęcia, muzyka, reklama)',
  },
  {
    n: 6,
    letter: 'e',
    vi: 'Hoạt động kinh doanh khác',
    en: 'Other business',
    pl: 'Inna działalność',
  },
] as const;
export type ReturnGroupRow = typeof RETURN_GROUP_ROWS[number];

/**
 * VN-1's sector group to the forms' row (1–6); null: no 01/CNKD row (an
 * agent: the paying organization files, Decree 68 Art. 8(7); 01/TKN-CNKD's
 * I.3 [10] instead).
 */
export const RETURN_ROW_OF_GROUP: Record<HouseholdSectorGroup, number | null> =
  {
    goods: 1,
    services: 2,
    leasing: 3,
    agents: null,
    production: 4,
    digital: 5,
    other: 6,
  };

/** 01/CNKD Section A's columns, in the form's order. */
export const CNKD_COLUMNS = [
  {
    code: '[11]',
    key: 'revenue',
    vi: 'Tổng doanh thu',
    en: 'Total revenue',
    pl: 'Przychód ogółem',
    tax: 'vat',
  },
  {
    code: '[12]',
    key: 'notSubject',
    vi: 'Trong đó: doanh thu không chịu thuế GTGT',
    en: 'Of which not subject to VAT',
    pl: 'W tym niepodlegający VAT',
    tax: 'vat',
  },
  {
    code: '[13]',
    key: 'zeroRated',
    vi: 'Trong đó: doanh thu chịu thuế suất 0%',
    en: 'Of which at 0%',
    pl: 'W tym stawka 0%',
    tax: 'vat',
  },
  {
    code: '[14]',
    key: 'vat',
    // The form has "Số thuế phải nộp" under its "Thuế GTGT" head; the tax
    // is named here, as the card draws no parent heads (PUX hh3 ask 2 S3-1).
    vi: 'Số thuế GTGT phải nộp',
    en: 'VAT due',
    pl: 'VAT należny',
    tax: 'vat',
  },
  {
    code: '[15]',
    key: 'taxableRevenue',
    vi: 'Doanh thu chịu thuế',
    en: 'Taxable revenue',
    pl: 'Przychód opodatkowany',
    tax: 'pit',
  },
  {
    code: '[16]',
    key: 'deducted',
    vi: 'Doanh thu được trừ để xác định doanh thu tính thuế',
    en: 'Revenue deducted (the 1 billion allowance)',
    pl: 'Przychód odliczony (odliczenie 1 mld)',
    tax: 'pit',
  },
  {
    code: '[17]',
    key: 'pit',
    // Under the form's "Thuế TNCN" head (PUX hh3 ask 2 S3-1).
    vi: 'Số thuế TNCN phải nộp',
    en: 'PIT due',
    pl: 'PIT należny',
    tax: 'pit',
  },
] as const;
export type CnkdColumnKey = typeof CNKD_COLUMNS[number]['key'];

/** 01/CNKD's totals lines. */
export const CNKD_TOTALS = {
  total: { code: '[18]', vi: 'Tổng cộng', en: 'Total', pl: 'Razem' },
  exempted: {
    code: '[19]',
    vi: 'Số thuế được miễn',
    en: 'Tax exempted',
    pl: 'Podatek zwolniony',
  },
  due: {
    code: '[20]',
    vi: 'Số thuế còn phải nộp',
    en: 'Tax still due',
    pl: 'Podatek do zapłaty',
  },
} as const;

/** 01/TKN-CNKD Section A's columns Pacioli fills (revenue only, its note). */
export const TKN_COLUMNS = [
  {
    code: '(2)',
    key: 'revenue',
    vi: 'Tổng doanh thu',
    en: 'Total revenue',
    pl: 'Przychód ogółem',
  },
  {
    code: '(3)',
    key: 'notSubject',
    vi: 'Trong đó: doanh thu không chịu thuế GTGT',
    en: 'Of which not subject to VAT',
    pl: 'W tym niepodlegający VAT',
  },
  {
    code: '(4)',
    key: 'zeroRated',
    vi: 'Trong đó: doanh thu chịu thuế suất 0%',
    en: 'Of which at 0%',
    pl: 'W tym stawka 0%',
  },
] as const;

export const TKN_LINES = {
  fixed: {
    code: '[08]',
    vi: 'Hoạt động sản xuất, kinh doanh hàng hóa, cung cấp dịch vụ có địa điểm kinh doanh cố định',
    en: 'Business at a fixed location',
    pl: 'Działalność w stałym miejscu',
  },
  agents: {
    code: '[10]',
    vi: 'Hoạt động đại lý xổ số, bảo hiểm, bán hàng đa cấp',
    en: 'Lottery, insurance and multi-level sales agents',
    pl: 'Agenci loteryjni, ubezpieczeniowi, sprzedaży wielopoziomowej',
  },
  total: { code: '[13]', vi: 'Tổng cộng', en: 'Total', pl: 'Razem' },
} as const;

/** 01/BK-STK's columns. */
export const BKSTK_COLUMNS = [
  { code: '[03]', key: 'n', vi: 'STT', en: 'No.', pl: 'Lp.' },
  {
    code: '[04]',
    key: 'locationName',
    vi: 'Tên địa điểm kinh doanh',
    en: 'Business location',
    pl: 'Miejsce działalności',
  },
  {
    code: '[05]',
    key: 'locationCode',
    vi: 'Mã địa điểm kinh doanh',
    en: 'Location code',
    pl: 'Kod miejsca',
  },
  {
    code: '[06]',
    key: 'number',
    vi: 'Số tài khoản ngân hàng/Số hiệu ví điện tử',
    en: 'Account number or e-wallet ID',
    pl: 'Numer rachunku lub portfela',
  },
  {
    code: '[07]',
    key: 'holder',
    vi: 'Tên chủ tài khoản',
    en: 'Account holder',
    pl: 'Właściciel rachunku',
  },
  {
    code: '[08]',
    key: 'institution',
    vi: 'Mở tại tổ chức cung ứng dịch vụ thanh toán/Tổ chức cung ứng dịch vụ trung gian thanh toán',
    en: 'Bank or payment intermediary',
    pl: 'Bank lub pośrednik płatności',
  },
  {
    code: '[09]',
    key: 'status',
    vi: 'Trạng thái tài khoản (đóng/khai lần đầu/thay đổi thông tin)',
    en: 'Status (closed / first notice / changed)',
    pl: 'Status (zamknięty / pierwsze zgłoszenie / zmiana)',
  },
] as const;

export const BKSTK_STATUSES = [
  'first',
  'changed',
  'closed',
  'notified',
] as const;
export type BkstkStatus = typeof BKSTK_STATUSES[number];
/** Task vn8: givenBackSmall's {what}, by the taxes at 50,000 or less. */
export const GIVEN_BACK_SMALL_WHAT: Record<
  'vat' | 'pit' | 'both',
  HouseholdWords
> = {
  vat: {
    en: 'The VAT given back is 50,000 đồng or less',
    vi: 'Thuế GTGT được giảm lại từ 50.000 đồng trở xuống',
    pl: 'Oddany VAT nie przekracza 50 000 đồng',
  },
  pit: {
    en: 'The PIT given back is 50,000 đồng or less',
    vi: 'Thuế TNCN được giảm lại từ 50.000 đồng trở xuống',
    pl: 'Oddany PIT nie przekracza 50 000 đồng',
  },
  both: {
    en: 'The VAT and the PIT given back are each 50,000 đồng or less',
    vi: 'Thuế GTGT và thuế TNCN được giảm lại đều từ 50.000 đồng trở xuống',
    pl: 'Oddany VAT i oddany PIT nie przekraczają po 50 000 đồng',
  },
};

export const BKSTK_STATUS_WORDS: Record<BkstkStatus, HouseholdWords> = {
  first: { vi: 'Khai lần đầu', en: 'First notice', pl: 'Pierwsze zgłoszenie' },
  changed: {
    vi: 'Thay đổi thông tin',
    en: 'Details changed',
    pl: 'Zmiana danych',
  },
  closed: { vi: 'Đóng', en: 'Closed', pl: 'Zamknięty' },
  notified: {
    vi: 'Đã thông báo ngày {date}',
    en: 'Notified on {date}',
    pl: 'Zgłoszono {date}',
  },
};

/** Above this a year (last year's revenue), returns are monthly: Decree 68 Art. 10(1)(b). */
export const HOUSEHOLD_MONTHLY_ABOVE = 50_000_000_000;

/** The due rules, each with its basis. */
export const HOUSEHOLD_RETURN_DUE = {
  notice: 'Decree 68/2026 Art. 8(1)(a)',
  quarter: 'Decree 68/2026 Art. 8(3)(a)',
  month: 'Decree 68/2026 Art. 8(3)(b)',
  /** Households at 1 billion or less: 01/BK-STK by this day (2026 only). */
  bkstkUnder: { date: '2026-07-31', basis: 'Circular 50/2026 Art. 4(2)' },
  bkstkFirst: 'Circular 18/2026 Art. 4(1)(d)',
  period: 'Decree 68/2026 Art. 10(1)',
} as const;

export const HOUSEHOLD_RETURN_READING: HouseholdWords = {
  en: 'Preview of the figures for your household’s returns, laid out as Circular 50/2026’s form 01/CNKD and Circular 89/2026’s form 01/TKN-CNKD (01/CNKD read from Circular 50’s signed text in the Official Gazette; 01/TKN-CNKD from a reproduction, its signed text not yet found there). The figures are those of the tax card. Not yet checked by an accountant: review with yours before you file. Pacioli files nothing.',
  vi: 'Bản xem trước số liệu tờ khai của hộ kinh doanh, theo mẫu 01/CNKD (Thông tư 50/2026) và 01/TKN-CNKD (Thông tư 89/2026) (01/CNKD đọc từ văn bản có chữ ký số của Thông tư 50 đăng Công báo; 01/TKN-CNKD đọc từ bản đăng lại vì chưa tìm thấy văn bản ký trên Công báo). Số liệu lấy từ thẻ thuế. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi nộp. Pacioli không nộp tờ khai.',
  pl: 'Podgląd danych do deklaracji gospodarstwa, w układzie formularza 01/CNKD (okólnik 50/2026) i 01/TKN-CNKD (okólnik 89/2026) (01/CNKD odczytany z podpisanego tekstu okólnika 50 w Dzienniku Urzędowym (Công báo); 01/TKN-CNKD z przedruku, podpisanego tekstu jeszcze tam nie ma). Kwoty pochodzą z karty podatku. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem. Pacioli niczego nie składa.',
};

export type HouseholdReturnNote =
  | 'under'
  | 'beforeCrossing'
  | 'crossingSpan'
  | 'crossingSpanAgain'
  | 'over'
  | 'revenueOnly'
  | 'allowanceLeft'
  | 'agentsNoRow'
  | 'leasingRealEstate'
  | 'noGroup'
  | 'notCovered'
  | 'givenBack'
  | 'givenBackSmall'
  | 'backUnder'
  | 'pitOnIncome'
  // #136 (task hh4): the income method's provisional PIT; Decree 398/2026.
  | 'provisionalOnIncome'
  | 'reduction398'
  | 'reductionLost'
  | 'reductionNone10bn'
  // Task vn12 (#188): the tax card's words.
  | 'vatCut'
  | 'vatCutEntered'
  | 'vatCutEnteredBack'
  | 'vatCutMissing'
  | 'vatCutDropped'
  | 'vatCutPartDates'
  | 'vatCutOtherKind'
  | 'vatCutColumn'
  // Issue 188: goods back after the period of their sale.
  | 'cutReturned'
  | 'cutReturnMayBeLow'
  | 'cutReturnNoSale'
  | 'cutReturn2025'
  | 'returnOfYearWithoutVat'
  | 'returnsKeepUnder'
  | 'cutReturnedColumn'
  | 'mealsExempt'
  | 'taxCodeMissing'
  | 'monthly'
  | 'quarterly'
  | 'inProgress';

export const HOUSEHOLD_RETURN_WORDS: Record<
  | HouseholdReturnNote
  | 'due'
  | 'dueWithFirst'
  | 'dueIfNotSent'
  | 'bkstk'
  | 'bkstkMissing'
  | 'bkstkNone',
  HouseholdWords
> = {
  under: {
    en: 'No return for {period}: the year’s revenue so far is 1 billion đồng or less. You notify the year’s revenue on 01/TKN-CNKD by {date} (Decree 68/2026 Art. 8(1)(a)).',
    vi: 'Không phải khai thuế {period}: doanh thu từ đầu năm chưa vượt 01 tỷ đồng. Bạn thông báo doanh thu năm theo mẫu 01/TKN-CNKD chậm nhất ngày {date} (Nghị định 68/2026 Điều 8 khoản 1 điểm a).',
    pl: 'Brak deklaracji za {period}: przychód od początku roku nie przekracza 1 mld đồng. Przychód roczny zgłaszasz na 01/TKN-CNKD do {date} (dekret 68/2026 art. 8 ust. 1 lit. a).',
  },
  beforeCrossing: {
    en: 'No separate return for {period}: the year’s revenue passed 1 billion đồng in {crossing}, and that period’s 01/CNKD covers the year from 1 January (Decree 68/2026 Art. 8(1)(a)).',
    vi: 'Không khai riêng {period}: doanh thu năm vượt 01 tỷ đồng trong {crossing}, tờ khai 01/CNKD của kỳ đó tính từ ngày 01/01 (Nghị định 68/2026 Điều 8 khoản 1 điểm a).',
    pl: 'Brak osobnej deklaracji za {period}: przychód roczny przekroczył 1 mld đồng w {crossing}, a 01/CNKD za ten okres obejmuje rok od 1 stycznia (dekret 68/2026 art. 8 ust. 1 lit. a).',
  },
  crossingSpan: {
    en: 'This is the year’s first return: revenue passed 1 billion đồng on {date}, so the revenue and VAT here run from 1 January. That is Pacioli’s reading; check it with your accountant.',
    vi: 'Đây là tờ khai đầu tiên của năm: doanh thu vượt 01 tỷ đồng ngày {date}, nên doanh thu và thuế GTGT ở đây tính từ ngày 01/01. Đây là cách Pacioli hiểu quy định; hãy đối chiếu với kế toán.',
    pl: 'To pierwsza deklaracja w roku: przychód przekroczył 1 mld đồng dnia {date}, więc przychód i VAT liczone są od 1 stycznia. Tak Pacioli odczytuje przepisy; sprawdź to z księgowym.',
  },
  /** Task vn8 (#140): the year passed 1 billion again after going back under. */
  crossingSpanAgain: {
    en: 'Revenue passed 1 billion đồng again on {date}, after a sales return or credit note took it back under: the revenue and VAT here run from 1 January again. That is Pacioli’s reading; check it with your accountant.',
    vi: 'Doanh thu năm lại vượt 01 tỷ đồng ngày {date}, sau khi hàng bán bị trả lại hoặc điều chỉnh giảm đưa doanh thu về dưới ngưỡng: doanh thu và thuế GTGT ở đây lại tính từ ngày 01/01. Đây là cách Pacioli hiểu quy định; hãy đối chiếu với kế toán.',
    pl: 'Przychód ponownie przekroczył 1 mld đồng dnia {date}, po zwrocie towaru lub korekcie, które obniżyły go poniżej progu: przychód i VAT liczone są znów od 1 stycznia. Tak Pacioli odczytuje przepisy; sprawdź to z księgowym.',
  },
  over: {
    en: 'The year’s revenue is over 1 billion đồng, so there is no yearly notice: you file 01/CNKD for each period from {crossing}.',
    vi: 'Doanh thu năm vượt 01 tỷ đồng nên không thông báo doanh thu năm: bạn khai 01/CNKD từng kỳ, từ {crossing}.',
    pl: 'Przychód roczny przekracza 1 mld đồng, więc nie ma rocznego zgłoszenia: składasz 01/CNKD za każdy okres od {crossing}.',
  },
  revenueOnly: {
    en: 'At 1 billion đồng or less you only notify revenue; the form’s tax columns stay empty (its own note).',
    vi: 'Doanh thu từ 01 tỷ đồng trở xuống chỉ thông báo doanh thu, không khai số thuế (ghi chú của mẫu).',
    pl: 'Przy przychodzie do 1 mld đồng zgłaszasz tylko przychód; kolumny podatku zostają puste (uwaga do formularza).',
  },
  allowanceLeft: {
    en: 'You can still deduct {amount} đồng from PIT taxable revenue in later periods (the form’s last line).',
    vi: 'Bạn còn được tiếp tục trừ {amount} đồng vào doanh thu tính thuế TNCN của kỳ tiếp theo.',
    pl: 'W kolejnych okresach możesz jeszcze odliczyć {amount} đồng od przychodu do PIT (ostatni wiersz formularza).',
  },
  agentsNoRow: {
    en: 'Agents’ revenue (insurance, lottery, multi-level sales: {amount}) has no row on 01/CNKD: the organization that pays you declares it for you (Decree 68/2026 Art. 8(7)). Check with your accountant.',
    vi: 'Doanh thu đại lý bảo hiểm, xổ số, bán hàng đa cấp ({amount}) không có dòng trên 01/CNKD: tổ chức chi trả khai thay, nộp thay (Nghị định 68/2026 Điều 8 khoản 7). Hãy hỏi kế toán.',
    pl: 'Przychód agenta (ubezpieczenia, loterie, sprzedaż wielopoziomowa: {amount}) nie ma wiersza w 01/CNKD: deklaruje go za ciebie płacąca organizacja (dekret 68/2026 art. 8 ust. 7). Sprawdź z księgowym.',
  },
  leasingRealEstate: {
    en: 'Row {row} is renting out things other than real estate. If {amount} is rent for buildings, land or shops, it goes on 01/BĐS instead (Circular 18/2026 Art. 4(4)), not here.',
    vi: 'Dòng {row} là cho thuê tài sản trừ bất động sản. Nếu {amount} là tiền cho thuê nhà, đất, cửa hàng thì khai theo mẫu 01/BĐS (Thông tư 18/2026 Điều 4 khoản 4), không khai ở đây.',
    pl: 'Wiersz {row} to wynajem rzeczy innych niż nieruchomości. Jeśli {amount} to czynsz za budynki, grunty lub sklepy, idzie na 01/BĐS (okólnik 18/2026 art. 4 ust. 4), nie tutaj.',
  },
  noGroup: {
    en: 'Revenue of {amount} has no sector group, so it has no row: {lines}. The owner chooses a group for each business line on the page Household books and tax.',
    vi: 'Doanh thu {amount} chưa có nhóm ngành nghề nên chưa có dòng trên tờ khai: {lines}. Chủ hộ chọn nhóm cho từng ngành nghề ở trang Sổ thu chi và thuế hộ kinh doanh.',
    pl: 'Przychód {amount} nie ma grupy, więc nie ma wiersza: {lines}. Właściciel wybiera grupę dla każdej działalności na stronie Księgi i podatki gospodarstwa.',
  },
  notCovered: {
    en: 'Not worked out by Pacioli: extra business locations, e-commerce platforms, one-off invoices, special consumption, resource and environmental taxes, and the exemption line. Fill them in with your accountant.',
    vi: 'Pacioli chưa tính: địa điểm kinh doanh khác, sàn thương mại điện tử, hóa đơn theo từng lần phát sinh, thuế TTĐB, tài nguyên, bảo vệ môi trường, và dòng số thuế được miễn. Hãy điền cùng kế toán.',
    pl: 'Pacioli nie liczy: dodatkowych miejsc działalności, platform e-commerce, faktur jednorazowych, akcyzy, podatku od zasobów i środowiskowego ani wiersza zwolnienia. Uzupełnij je z księgowym.',
  },
  givenBack: {
    en: 'The year’s revenue ended at 1 billion đồng or less after the returns to {through} declared {vat} đồng VAT and {pit} đồng PIT. The 01/CNKD for {by} gives them back (negative figures), so this notice asks nothing back again: section E stays empty.{cut} Pacioli’s reading of Decree 68/2026 Art. 12(2); ask your accountant.',
    vi: 'Doanh thu năm cuối cùng không vượt 01 tỷ đồng sau khi các tờ khai đến {through} đã khai thuế GTGT {vat} đồng, thuế TNCN {pit} đồng. Tờ khai 01/CNKD {by} giảm lại số thuế này (số âm), nên thông báo này không đề nghị hoàn thêm: mục E để trống.{cut} Đây là cách hiểu của Pacioli về Nghị định 68/2026 Điều 12 khoản 2; hãy hỏi kế toán.',
    pl: 'Przychód roczny zamknął się kwotą do 1 mld đồng, choć deklaracje do {through} wykazały VAT {vat} đồng i PIT {pit} đồng. Deklaracja 01/CNKD za {by} je oddaje (kwoty ujemne), więc to zgłoszenie nie wnosi już o zwrot: sekcja E zostaje pusta.{cut} Odczytanie Pacioli dekretu 68/2026 art. 12 ust. 2; zapytaj księgowego.',
  },
  /**
   * Task vn8 (Decree 252/2026 Art. 29(4)(b); the lead's L-1: each tax on
   * its own, Pacioli's reading, VN-Q8).
   */
  givenBackSmall: {
    en: '{what}: not refunded, but offset against your tax for the next period ({basis}). Each tax is counted on its own: that is Pacioli’s reading; check it with your accountant.',
    vi: '{what}: không được hoàn mà được bù trừ với số thuế phải nộp của kỳ tính thuế tiếp theo ({basis}). Mỗi loại thuế tính riêng: đây là cách Pacioli hiểu quy định; hãy đối chiếu với kế toán.',
    pl: '{what}: bez zwrotu, zaliczenie na podatek za następny okres ({basis}). Każdy podatek liczony osobno: tak Pacioli odczytuje przepisy; sprawdź to z księgowym.',
  },
  backUnder: {
    en: 'A sales return or credit note brought the year’s revenue back to 1 billion đồng or less: this period’s figures give back the VAT and PIT of the year’s earlier returns (negative figures). The year’s notice, 01/TKN-CNKD, then asks nothing back again.',
    vi: 'Hàng bán bị trả lại hoặc điều chỉnh giảm làm doanh thu năm giảm về 01 tỷ đồng trở xuống: số liệu kỳ này giảm phần thuế GTGT, thuế TNCN đã khai các kỳ trước trong năm (số âm). Thông báo năm (01/TKN-CNKD) không đề nghị hoàn thêm.',
    pl: 'Zwrot towaru lub korekta obniżyły przychód roczny do 1 mld đồng lub mniej: kwoty tego okresu oddają VAT i PIT z wcześniejszych deklaracji roku (kwoty ujemne). Roczne zgłoszenie 01/TKN-CNKD nie wnosi już o zwrot.',
  },
  pitOnIncome: {
    en: 'Your tax status is PIT on taxable income: the PIT columns are worked out from S2c-HKD’s costs, not here. VAT is filled in.',
    vi: 'Hộ nộp thuế TNCN theo thu nhập tính thuế: các cột thuế TNCN tính theo chi phí trên sổ S2c-HKD, không tính ở đây. Cột thuế GTGT đã có số.',
    pl: 'Twój status to PIT od dochodu: kolumny PIT liczy się z kosztów na S2c-HKD, nie tutaj. VAT jest wypełniony.',
  },
  provisionalOnIncome: HOUSEHOLD_INCOME_WORDS.provisionalOnIncome,
  reduction398: HOUSEHOLD_INCOME_WORDS.reduction398,
  reductionLost: HOUSEHOLD_INCOME_WORDS.reductionLost,
  reductionNone10bn: HOUSEHOLD_INCOME_WORDS.reductionNone10bn,
  vatCut: HOUSEHOLD_TAX_WORDS.vatCut,
  vatCutEntered: HOUSEHOLD_TAX_WORDS.vatCutEntered,
  vatCutEnteredBack: HOUSEHOLD_TAX_WORDS.vatCutEnteredBack,
  vatCutMissing: HOUSEHOLD_TAX_WORDS.vatCutMissing,
  vatCutDropped: HOUSEHOLD_TAX_WORDS.vatCutDropped,
  vatCutPartDates: HOUSEHOLD_TAX_WORDS.vatCutPartDates,
  vatCutOtherKind: HOUSEHOLD_TAX_WORDS.vatCutOtherKind,
  vatCutColumn: HOUSEHOLD_TAX_WORDS.vatCutColumn,
  cutReturned: HOUSEHOLD_TAX_WORDS.cutReturned,
  cutReturnMayBeLow: HOUSEHOLD_TAX_WORDS.cutReturnMayBeLow,
  cutReturnNoSale: HOUSEHOLD_TAX_WORDS.cutReturnNoSale,
  cutReturn2025: HOUSEHOLD_TAX_WORDS.cutReturn2025,
  returnOfYearWithoutVat: HOUSEHOLD_TAX_WORDS.returnOfYearWithoutVat,
  returnsKeepUnder: HOUSEHOLD_TAX_WORDS.returnsKeepUnder,
  cutReturnedColumn: HOUSEHOLD_TAX_WORDS.cutReturnedColumn,
  mealsExempt: HOUSEHOLD_TAX_WORDS.mealsExempt,
  taxCodeMissing: {
    en: 'The tax code isn’t set: add it in Settings → Company.',
    vi: 'Chưa có mã số thuế: hãy nhập ở Cài đặt → Công ty.',
    pl: 'Brak numeru podatkowego: dodaj go w Ustawienia → Firma.',
  },
  monthly: {
    en: 'Last year’s revenue was over 50 billion đồng, so returns are monthly this year (Pacioli’s reading of Decree 68/2026 Art. 10(1)).',
    vi: 'Doanh thu năm trước trên 50 tỷ đồng nên năm nay khai thuế theo tháng (cách Pacioli hiểu Nghị định 68/2026 Điều 10 khoản 1).',
    pl: 'Przychód z zeszłego roku przekroczył 50 mld đồng, więc w tym roku deklaracje są miesięczne (odczyt Pacioli dekretu 68/2026 art. 10 ust. 1).',
  },
  quarterly: {
    en: 'Returns are quarterly: last year’s revenue was 50 billion đồng or less (Pacioli’s reading of Decree 68/2026 Art. 10(1)). These are {period}’s figures, as asked.',
    vi: 'Khai thuế theo quý vì doanh thu năm trước không quá 50 tỷ đồng (cách Pacioli hiểu Nghị định 68/2026 Điều 10 khoản 1). Đây là số liệu của {period} theo yêu cầu.',
    pl: 'Deklaracje są kwartalne: przychód z zeszłego roku nie przekroczył 50 mld đồng (odczyt Pacioli dekretu 68/2026 art. 10 ust. 1). To kwoty za {period}, jak poproszono.',
  },
  inProgress: {
    en: '{period} isn’t over: the figures run to {date}.',
    vi: '{period} chưa kết thúc: số liệu tính đến ngày {date}.',
    pl: '{period} jeszcze trwa: kwoty do {date}.',
  },
  due: {
    en: 'Due by {date} ({basis}). Pacioli doesn’t file it.',
    vi: 'Hạn nộp: {date} ({basis}). Pacioli không nộp tờ khai.',
    pl: 'Termin: {date} ({basis}). Pacioli jej nie składa.',
  },
  dueWithFirst: {
    en: 'With the year’s first return, due by {date} ({basis}). Pacioli doesn’t send it.',
    vi: 'Gửi cùng tờ khai đầu tiên của năm, hạn {date} ({basis}). Pacioli không gửi thông báo.',
    pl: 'Z pierwszą deklaracją roku, termin {date} ({basis}). Pacioli jej nie wysyła.',
  },
  // Task vn12: a household already trading before the year (from 2027).
  dueIfNotSent: {
    en: 'It is sent once. If you haven’t sent it, or an account’s details have changed, do it no later than the year’s first return, due by {date} ({basis}; for a change the date is Pacioli’s reading). Pacioli doesn’t send it.',
    vi: 'Chỉ gửi một lần. Nếu hộ chưa gửi hoặc thông tin tài khoản đã thay đổi, hãy gửi chậm nhất cùng tờ khai đầu tiên của năm, hạn {date} ({basis}; hạn khi thay đổi là cách Pacioli hiểu). Pacioli không gửi thông báo.',
    pl: 'Wysyła się je raz. Jeśli go nie wysłano lub dane rachunku się zmieniły, zrób to najpóźniej z pierwszą deklaracją roku, termin {date} ({basis}; termin przy zmianie to odczyt Pacioli). Pacioli go nie wysyła.',
  },
  bkstk: {
    en: 'Every bank account and e-wallet you use for the business is notified to the tax office on 01/BK-STK once, with your first return, and again when the details change (Decree 68/2026 Art. 13(4); Circular 18/2026 Art. 4(1)(d)).',
    vi: 'Mọi tài khoản ngân hàng, ví điện tử dùng cho kinh doanh phải thông báo với cơ quan thuế theo mẫu 01/BK-STK một lần, cùng tờ khai đầu tiên, và thông báo lại khi có thay đổi (Nghị định 68/2026 Điều 13 khoản 4; Thông tư 18/2026 Điều 4 khoản 1 điểm d).',
    pl: 'Każdy rachunek bankowy i portfel elektroniczny używany w działalności zgłasza się urzędowi na 01/BK-STK raz, z pierwszą deklaracją, i ponownie przy zmianie danych (dekret 68/2026 art. 13 ust. 4; okólnik 18/2026 art. 4 ust. 1 lit. d).',
  },
  bkstkMissing: {
    en: '{account}: the account number, holder or bank isn’t recorded yet. Your agent adds them.',
    vi: '{account}: chưa có số tài khoản, chủ tài khoản hoặc ngân hàng. Trợ lý (agent) sẽ bổ sung.',
    pl: '{account}: brak numeru rachunku, właściciela lub banku. Doda je twój agent.',
  },
  bkstkNone: {
    en: 'Your books have no bank account yet, so there is nothing to notify.',
    vi: 'Sổ sách chưa có tài khoản ngân hàng nào nên chưa có gì để thông báo.',
    pl: 'W księgach nie ma jeszcze rachunku bankowego, więc nie ma czego zgłaszać.',
  },
};

/** Fill a note's {vars} in each language. */
/**
 * A legal basis ("Decree 68/2026 Art. 8(3)(a)") in each language (PUX hh3
 * ask 2 S3-3): "Nghị định 68/2026 Điều 8 khoản 3 điểm a", "dekret 68/2026
 * art. 8 ust. 3 lit. a". One that doesn't read as one stays as given.
 */
export function basisWords(basis: string): HouseholdWords {
  const m =
    /^(Decree|Circular) (\S+) Art\. (\d+)\((\d+)\)(?:\(([a-zđ])\))?$/.exec(
      basis
    );
  if (!m) return { en: basis, vi: basis, pl: basis };
  const [, kind, no, art, cl, pt] = m;
  return {
    en: basis,
    vi: `${
      kind === 'Decree' ? 'Nghị định' : 'Thông tư'
    } ${no} Điều ${art} khoản ${cl}${pt ? ` điểm ${pt}` : ''}`,
    pl: `${
      kind === 'Decree' ? 'dekret' : 'okólnik'
    } ${no} art. ${art} ust. ${cl}${pt ? ` lit. ${pt}` : ''}`,
  };
}

export function fillReturnWords(
  w: HouseholdWords,
  vars: Record<string, string | HouseholdWords>
): HouseholdWords {
  const out = { ...w };
  for (const l of ['en', 'vi', 'pl'] as const)
    for (const [k, v] of Object.entries(vars))
      out[l] = out[l].split(`{${k}}`).join(typeof v === 'string' ? v : v[l]);
  return out;
}
