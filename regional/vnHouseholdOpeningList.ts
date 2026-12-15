/**
 * Pacioli (#137, task hh4): form 01/BK-HTK, "Bảng kê hàng tồn kho, máy
 * móc, thiết bị của hộ kinh doanh, cá nhân kinh doanh" (Circular
 * 18/2026/TT-BTC), as data for the opening list's preview.
 *
 * - **Who it's for** (the form's subtitle; Decree 68/2026 Art. 18(4) as
 *   consolidated in 25/2026/VBHN-BTC): a household whose 2025 revenue was
 *   3 billion đồng or more, or that pays PIT on taxable income from 2026.
 *   It lists the stock, machinery and equipment held on 31/12/2025, "để
 *   làm căn cứ xác định chi phí được trừ khi tính thuế thu nhập cá nhân
 *   cho kỳ tính thuế năm 2026". The household keeps it, and sends a copy
 *   with the Q1/2026 return, or by 20/04/2026 when it files monthly.
 * - **The layout:** [01] the taxpayer, [02] the tax code; columns [03] STT,
 *   [04] the item, [05] its unit, [06] quantity, [07] value; section I
 *   "Hàng hóa, sản phẩm tồn kho" (totals [08] quantity, [09] value),
 *   section II "Máy móc, thiết bị" ([10], [11]), the grand total [12],
 *   [13].
 *
 * Read on 2026-12-14 in the Ministry's consolidated form set of
 * 24/2026/VBHN-BTC as reproduced on expertis.vn (pp. 43–44), and on
 * 2026-12-15 (task hh6) against the signed texts in the Official Gazette,
 * Circular 18/2026's form 01/BK-HTK and Decree 68/2026 Art. 18(4): the
 * same, so the sources are primary. The readings are Pacioli's (lead,
 * hh4 plan OK): a later switch to the income method lists at the day
 * before it; an asset's value is its remaining value (VN-Q11). A preview
 * until a Vietnamese accountant has checked it.
 */
import {
  HOUSEHOLD_GAZETTE,
  HOUSEHOLD_GAZETTE_CHECKED_ON,
} from 'regional/vnHousehold';
import type { HouseholdWords } from 'regional/vnHouseholdTax';

/** task hh6 (item 2): both read on the Official Gazette's signed texts. */
export const HOUSEHOLD_OPENING_LIST_SOURCES = {
  form: {
    text: 'Circular 18/2026/TT-BTC, Art. 8(3) and form 01/BK-HTK (Công báo No. 159, 25/03/2026)',
    url: HOUSEHOLD_GAZETTE.tt18,
    kind: 'primary' as const,
  },
  decree: {
    text: 'Decree 68/2026/NĐ-CP, Art. 18(4) (Công báo No. 152, 19/03/2026)',
    url: HOUSEHOLD_GAZETTE.nd68,
    kind: 'primary' as const,
  },
  readOn: HOUSEHOLD_GAZETTE_CHECKED_ON,
  kind: 'primary' as const,
};

/** The form's own day: stock held at the end of 2025. */
export const HOUSEHOLD_OPENING_LIST_DAY = '2025-12-31';
/** The year the income method starts in on the form's own reading. */
export const HOUSEHOLD_OPENING_LIST_FIRST_YEAR = 2026;
/** The 2025 revenue from which the list is required (the form's subtitle). */
export const HOUSEHOLD_OPENING_LIST_REVENUE = 3_000_000_000;

export const HOUSEHOLD_OPENING_LIST_FORM = {
  code: '01/BK-HTK',
  title: {
    vi: 'Bảng kê hàng tồn kho, máy móc, thiết bị của hộ kinh doanh, cá nhân kinh doanh',
    en: 'Opening stock and equipment list of a household business',
    pl: 'Zestawienie zapasów i środków trwałych gospodarstwa',
  } as HouseholdWords,
  short: {
    vi: 'Bảng kê hàng tồn kho, máy móc, thiết bị',
    en: 'Opening stock and equipment list',
    pl: 'Zestawienie zapasów i środków trwałych',
  } as HouseholdWords,
  header: { taxpayer: '[01]', taxCode: '[02]' },
  columns: {
    no: '[03]',
    name: '[04]',
    unit: '[05]',
    quantity: '[06]',
    value: '[07]',
  },
  sections: {
    stock: {
      no: 'I',
      words: {
        vi: 'Hàng hóa, sản phẩm tồn kho',
        en: 'Goods and products in stock',
        pl: 'Towary i produkty w magazynie',
      } as HouseholdWords,
      totals: { quantity: '[08]', value: '[09]' },
    },
    equipment: {
      no: 'II',
      words: {
        vi: 'Máy móc, thiết bị',
        en: 'Machinery and equipment',
        pl: 'Maszyny i urządzenia',
      } as HouseholdWords,
      totals: { quantity: '[10]', value: '[11]' },
    },
  },
  total: { quantity: '[12]', value: '[13]' },
  /** Section II's unit: one asset a row (the register has no unit). */
  assetUnit: {
    vi: 'tài sản',
    en: 'asset',
    pl: 'składnik',
  } as HouseholdWords,
};

export const HOUSEHOLD_OPENING_LIST_READING: HouseholdWords = {
  en: "Preview of form 01/BK-HTK (Circular 18/2026): the stock, machinery and equipment you held on {date}, from Pacioli's stock ledger and fixed-asset register. Households with 2025 revenue of 3 billion đồng or more, or that pay PIT on taxable income from 2026, keep this list; it is the base for deductible costs from then on (Decree 68/2026 Art. 18(4)). Read from the signed texts in the Official Gazette; not yet checked by an accountant. Pacioli posts nothing and files nothing.",
  vi: 'Bản xem trước mẫu 01/BK-HTK (Thông tư 18/2026): hàng tồn kho, máy móc, thiết bị tại ngày {date}, lấy từ sổ kho và sổ tài sản cố định của Pacioli. Hộ có doanh thu năm 2025 từ 03 tỷ đồng trở lên hoặc nộp thuế TNCN theo thu nhập tính thuế từ năm 2026 lập bảng kê này; đây là căn cứ xác định chi phí được trừ từ đó (Nghị định 68/2026 Điều 18 khoản 4). Đọc từ văn bản có chữ ký số đăng Công báo; chưa được kế toán xác nhận. Pacioli không ghi sổ và không nộp tờ khai.',
  pl: 'Podgląd formularza 01/BK-HTK (okólnik 18/2026): zapasy, maszyny i urządzenia na dzień {date}, z ewidencji magazynowej i rejestru środków trwałych Pacioli. Gospodarstwa z przychodem za 2025 od 3 mld đồng lub płacące PIT od dochodu od 2026 sporządzają to zestawienie; jest podstawą kosztów do odliczenia (dekret 68/2026 art. 18 ust. 4). Odczytane z podpisanych tekstów w Dzienniku Urzędowym (Công báo); niesprawdzone przez księgowego. Pacioli niczego nie księguje ani nie składa.',
};

export type HouseholdOpeningListNote =
  | 'laterSwitch'
  | 'askedDay'
  | 'notRequired'
  | 'assetValue'
  | 'quantityCount'
  | 'notCovered'
  | 'due'
  | 'dueIfNeeded'
  | 'laterDue'
  | 'taxCodeMissing';

export const HOUSEHOLD_OPENING_LIST_WORDS: Record<
  HouseholdOpeningListNote,
  HouseholdWords
> = {
  laterSwitch: {
    en: 'Your PIT on taxable income starts on {start}, so the list is as at the day before. The form names 31/12/2025 only; this day is Pacioli’s reading.',
    vi: 'Hộ nộp thuế TNCN theo thu nhập tính thuế từ ngày {start}, nên bảng kê lập tại ngày hôm trước. Mẫu chỉ ghi ngày 31/12/2025; ngày này là cách Pacioli hiểu.',
    pl: 'PIT od dochodu płacisz od {start}, więc zestawienie jest na dzień wcześniej. Formularz podaje tylko 31.12.2025; ten dzień to odczyt Pacioli.',
  },
  askedDay: {
    en: 'The list is as at {date}, the day asked for. The form names 31/12/2025.',
    vi: 'Bảng kê lập tại ngày {date}, theo ngày được hỏi. Mẫu ghi ngày 31/12/2025.',
    pl: 'Zestawienie na dzień {date}, zgodnie z zapytaniem. Formularz podaje 31.12.2025.',
  },
  notRequired: {
    en: 'Your status on {next} isn’t PIT on taxable income, and your revenue from {from} to {date} was under 3 billion đồng, so the form isn’t required; the list is shown anyway.',
    vi: 'Ngày {next} hộ không nộp thuế TNCN theo thu nhập tính thuế và doanh thu từ ngày {from} đến ngày {date} dưới 03 tỷ đồng nên không phải lập bảng kê; số liệu vẫn được hiển thị.',
    pl: 'Na {next} nie płacisz PIT od dochodu, a przychód od {from} do {date} był niższy niż 3 mld đồng, więc formularz nie jest wymagany; zestawienie i tak jest pokazane.',
  },
  assetValue: {
    en: 'An asset’s value is its cost less depreciation to {date} (Pacioli’s reading: the list is the base for later depreciation); its cost is shown beside it (VN-Q11, for an accountant).',
    vi: 'Giá trị máy móc, thiết bị là nguyên giá trừ khấu hao đến ngày {date} (cách Pacioli hiểu: bảng kê là căn cứ trích khấu hao sau này); nguyên giá ghi bên cạnh (VN-Q11, cần kế toán xác nhận).',
    pl: 'Wartość składnika to koszt minus amortyzacja do {date} (odczyt Pacioli: zestawienie jest podstawą dalszej amortyzacji); koszt podano obok (VN-Q11, do księgowego).',
  },
  quantityCount: {
    en: 'The quantity totals add the rows’ quantities whatever their units, as the form asks: a count, not a measure.',
    vi: 'Dòng tổng cộng số lượng cộng số lượng các dòng dù khác đơn vị tính, theo mẫu: chỉ là con số đếm.',
    pl: 'Sumy ilości dodają ilości wierszy bez względu na jednostkę, jak chce formularz: to liczba, nie miara.',
  },
  notCovered: {
    en: 'Not in this list: goods or tools charged straight to costs when bought, assets not entered in the register, and other business locations.',
    vi: 'Không có trong bảng kê: hàng hóa, công cụ đã tính thẳng vào chi phí khi mua, tài sản chưa ghi vào sổ tài sản cố định, và các địa điểm kinh doanh khác.',
    pl: 'Poza zestawieniem: towary i narzędzia ujęte od razu w kosztach, składniki spoza rejestru i inne miejsca działalności.',
  },
  due: {
    en: 'Sent with your first-quarter 2026 return (by 30/04/2026), or by 20/04/2026 if you file monthly (Decree 68/2026 Art. 18(4)). Pacioli doesn’t send it.',
    vi: 'Gửi kèm tờ khai quý I/2026 (chậm nhất 30/04/2026), hoặc chậm nhất 20/04/2026 nếu khai theo tháng (Nghị định 68/2026 Điều 18 khoản 4). Pacioli không gửi.',
    pl: 'Wysyłane z deklaracją za I kwartał 2026 (do 30.04.2026) lub do 20.04.2026 przy rozliczeniu miesięcznym (dekret 68/2026 art. 18 ust. 4). Pacioli jej nie wysyła.',
  },
  dueIfNeeded: {
    en: 'If you need the form: it is sent with your first-quarter 2026 return (by 30/04/2026), or by 20/04/2026 if you file monthly (Decree 68/2026 Art. 18(4)). Pacioli doesn’t send it.',
    vi: 'Nếu phải lập bảng kê: gửi kèm tờ khai quý I/2026 (chậm nhất 30/04/2026), hoặc chậm nhất 20/04/2026 nếu khai theo tháng (Nghị định 68/2026 Điều 18 khoản 4). Pacioli không gửi.',
    pl: 'Jeśli formularz jest wymagany: wysyłany z deklaracją za I kwartał 2026 (do 30.04.2026) lub do 20.04.2026 przy rozliczeniu miesięcznym (dekret 68/2026 art. 18 ust. 4). Pacioli jej nie wysyła.',
  },
  laterDue: {
    en: 'For a switch that starts after 01/01/2026 the texts name no date; Pacioli’s reading is to keep the list from {start} and send it with the first return after that day. Ask your accountant.',
    vi: 'Với trường hợp chuyển phương pháp sau ngày 01/01/2026, văn bản chưa nêu thời hạn; Pacioli hiểu là lập bảng kê từ ngày {start} và gửi kèm tờ khai đầu tiên sau ngày đó. Hãy hỏi kế toán.',
    pl: 'Dla zmiany od dnia po 01.01.2026 teksty nie podają terminu; odczyt Pacioli: zestawienie od {start}, wysłane z pierwszą deklaracją po tym dniu. Zapytaj księgowego.',
  },
  taxCodeMissing: {
    en: 'The tax code isn’t set: add it in Settings → Company.',
    vi: 'Chưa có mã số thuế: hãy nhập ở Cài đặt → Công ty.',
    pl: 'Brak numeru podatkowego: dodaj go w Ustawienia → Firma.',
  },
};
