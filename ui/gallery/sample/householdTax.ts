/**
 * issue 134 (task hh2): the Household page's tax card, as the view gives it
 * (`taxCard`). The groups' words, rates, examples and notes are the
 * server's (regional/vnHouseholdTax.ts), copied; the figures are a made-up
 * household's (Tạp Hóa Mẫu), worked out by the server's rule.
 */
import type {
  HouseholdTax,
  HouseholdTaxCard,
  SectorGroup,
  TaxGroupRow,
  TaxReduction,
  TaxSetupView,
  VatCutEntry,
} from '../../src/lib/householdTax';

type W3 = { en: string; vi: string; pl: string };
type GroupWords = Omit<
  TaxGroupRow,
  | 'businessLines'
  | 'revenue'
  | 'revenueYearToDate'
  | 'allowanceUsed'
  | 'vat'
  | 'pit'
> & { short: W3; examples: W3 };

export const GROUPS: GroupWords[] = [
  {
    group: 'goods',
    words: {
      en: 'Selling goods',
      vi: 'Phân phối, cung cấp hàng hóa',
      pl: 'Sprzedaż towarów',
    },
    short: {
      en: 'Selling goods',
      vi: 'Bán hàng hóa',
      pl: 'Sprzedaż towarów',
    },
    examples: {
      en: 'Wholesale and retail of goods (not an agent’s commission)',
      vi: 'Bán buôn, bán lẻ hàng hóa (trừ hoa hồng đại lý)',
      pl: 'Hurt i detal towarów (bez prowizji agenta)',
    },
    vatPercent: '1',
    pitPercent: '0.5',
    vatBasis: 'Law 48/2024 Art. 12(2)(b1); Circular 69/2025 Appendix I.1',
    pitBasis: 'Law 109/2025 Art. 7(3)(b)',
  },
  {
    group: 'services',
    words: {
      en: 'Services, construction without materials (lodging too)',
      vi: 'Dịch vụ, xây dựng không bao thầu nguyên vật liệu (cả lưu trú)',
      pl: 'Usługi, budowa bez materiałów (także zakwaterowanie)',
    },
    short: {
      en: 'Services (lodging too)',
      vi: 'Dịch vụ (cả lưu trú)',
      pl: 'Usługi (także noclegi)',
    },
    examples: {
      en: 'Lodging, brokerage, advice, hairdressing, laundry, karaoke, installation without materials',
      vi: 'Lưu trú, môi giới, tư vấn, cắt tóc, giặt là, karaoke, lắp đặt không bao thầu nguyên vật liệu',
      pl: 'Zakwaterowanie, pośrednictwo, doradztwo, fryzjer, pralnia, karaoke, montaż bez materiałów',
    },
    vatPercent: '5',
    pitPercent: '2',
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
    group: 'leasing',
    words: {
      en: 'Renting out property or equipment',
      vi: 'Cho thuê tài sản',
      pl: 'Wynajem mienia',
    },
    short: {
      en: 'Renting out property',
      vi: 'Cho thuê tài sản',
      pl: 'Wynajem mienia',
    },
    examples: {
      en: 'Renting out houses, land, shops, warehouses, vehicles or machines without an operator (not lodging)',
      vi: 'Cho thuê nhà, đất, cửa hàng, kho bãi, phương tiện, máy móc không kèm người điều khiển (trừ lưu trú)',
      pl: 'Wynajem domów, gruntów, sklepów, magazynów, pojazdów lub maszyn bez operatora (bez zakwaterowania)',
    },
    vatPercent: '5',
    pitPercent: '5',
    vatBasis: 'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(o)',
    pitBasis: 'Law 109/2025 Art. 7(3)(c) (asset leasing)',
  },
  {
    group: 'agents',
    words: {
      en: 'Insurance, lottery or multi-level sales agent',
      vi: 'Đại lý bảo hiểm, xổ số, bán hàng đa cấp',
      pl: 'Agent ubezpieczeniowy, loteryjny lub sprzedaży wielopoziomowej',
    },
    short: {
      en: 'Insurance, lottery agent',
      vi: 'Đại lý bảo hiểm, xổ số, đa cấp',
      pl: 'Agent ubezpieczeń, loterii',
    },
    examples: {
      en: 'Commission as an insurance, lottery or multi-level sales agent',
      vi: 'Hoa hồng đại lý bảo hiểm, đại lý xổ số, bán hàng đa cấp',
      pl: 'Prowizja agenta ubezpieczeniowego, loteryjnego lub sprzedaży wielopoziomowej',
    },
    vatPercent: '5',
    pitPercent: '5',
    vatBasis:
      'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(d) (VN-Q4b)',
    pitBasis:
      'Law 109/2025 Art. 7(3)(c) (insurance, lottery and multi-level agents)',
    vatUnconfirmed: {
      en: 'Insurance and lottery agents selling at the price the principal sets charge no VAT on their commission (Decree 181/2025 Art. 9(1)(a)); a multi-level sales agent’s commission is a service at 5 %. Pacioli shows no VAT figure for this group until an accountant confirms how to split it.',
      vi: 'Đại lý bảo hiểm, đại lý xổ số bán đúng giá bên giao đại lý quy định không phải tính thuế GTGT trên hoa hồng (Nghị định 181/2025 Điều 9 khoản 1 điểm a); hoa hồng đại lý bán hàng đa cấp là dịch vụ, tỷ lệ 5%. Pacioli chưa đưa số thuế GTGT cho nhóm này cho đến khi kế toán xác nhận cách tách.',
      pl: 'Agenci ubezpieczeniowi i loteryjni sprzedający po cenie ustalonej przez zleceniodawcę nie naliczają VAT od prowizji (dekret 181/2025 art. 9 ust. 1 lit. a); prowizja agenta sprzedaży wielopoziomowej to usługa, 5%. Pacioli nie podaje kwoty VAT dla tej grupy, dopóki księgowy nie potwierdzi podziału.',
    },
  },
  {
    group: 'production',
    words: {
      en: 'Making goods, transport, food and drink, construction with materials',
      vi: 'Sản xuất, vận tải, dịch vụ gắn với hàng hóa, ăn uống, xây dựng có bao thầu nguyên vật liệu',
      pl: 'Produkcja, transport, gastronomia, budowa z materiałami',
    },
    short: {
      en: 'Making, transport, food',
      vi: 'Sản xuất, vận tải, ăn uống',
      pl: 'Produkcja, transport, jedzenie',
    },
    examples: {
      en: 'Manufacturing and processing, transport of goods or people, restaurants and cafés, repair of machines and vehicles, construction with materials',
      vi: 'Sản xuất, gia công, vận tải hàng hóa, hành khách, dịch vụ ăn uống, sửa chữa máy móc, phương tiện vận tải, xây dựng có bao thầu nguyên vật liệu',
      pl: 'Produkcja i przetwórstwo, transport towarów lub osób, restauracje i kawiarnie, naprawa maszyn i pojazdów, budowa z materiałami',
    },
    vatPercent: '3',
    pitPercent: '1.5',
    vatBasis: 'Law 48/2024 Art. 12(2)(b3); Circular 69/2025 Appendix I.3',
    pitBasis: 'Law 109/2025 Art. 7(3)(d)',
    reading: {
      en: 'Food and drink is in Circular 69’s 3 % group (Appendix I.3(đ)), so its PIT is read as 1.5 %, a service tied to goods.',
      vi: 'Dịch vụ ăn uống thuộc nhóm 3% của Thông tư 69 (Phụ lục I.3(đ)), nên thuế TNCN được đọc là 1,5% (dịch vụ có gắn với hàng hóa).',
      pl: 'Gastronomia jest w grupie 3% okólnika 69 (zał. I.3(đ)), więc PIT odczytano jako 1,5% (usługa związana z towarem).',
    },
  },
  {
    group: 'digital',
    words: {
      en: 'Digital content and services (games, film, photos, music, ads)',
      vi: 'Nội dung, dịch vụ số (trò chơi, phim, ảnh, nhạc, quảng cáo số)',
      pl: 'Treści i usługi cyfrowe (gry, filmy, zdjęcia, muzyka, reklama)',
    },
    short: {
      en: 'Digital content',
      vi: 'Nội dung, dịch vụ số',
      pl: 'Treści cyfrowe',
    },
    examples: {
      en: 'Digital information content, entertainment, games, digital film, photos, music and advertising',
      vi: 'Nội dung thông tin số, giải trí, trò chơi điện tử, phim, ảnh, nhạc, quảng cáo số',
      pl: 'Cyfrowe treści informacyjne, rozrywka, gry, filmy, zdjęcia, muzyka i reklama cyfrowa',
    },
    vatPercent: '5',
    pitPercent: '5',
    vatBasis: 'Law 48/2024 Art. 12(2)(b2); Circular 69/2025 Appendix I.2(e)',
    pitBasis: 'Law 109/2025 Art. 7(3)(đ)',
  },
  {
    group: 'other',
    words: {
      en: 'Other business',
      vi: 'Hoạt động kinh doanh khác',
      pl: 'Inna działalność',
    },
    short: {
      en: 'Other business',
      vi: 'Kinh doanh khác',
      pl: 'Inna działalność',
    },
    examples: {
      en: 'Anything not in the groups above',
      vi: 'Hoạt động không thuộc các nhóm trên',
      pl: 'Wszystko spoza powyższych grup',
    },
    vatPercent: '2',
    pitPercent: '1',
    vatBasis: 'Law 48/2024 Art. 12(2)(b4); Circular 69/2025 Appendix I.4',
    pitBasis: 'Law 109/2025 Art. 7(3)(e)',
  },
] as GroupWords[];

export const READING: W3 = {
  en: 'Preview, read by Pacioli from Law 48/2024 Art. 12(2), Law 109/2025 Art. 7(3), Circular 69/2025 Appendix I and Decree 68/2026 Art. 3–4: once the year’s revenue is over 1 billion đồng, VAT is charged on all of it, and PIT on the part above the 1 billion allowance. Not yet checked by an accountant: review with yours before you pay. Pacioli files nothing.',
  vi: 'Bản xem trước, Pacioli đọc từ Luật 48/2024 Điều 12 khoản 2, Luật 109/2025 Điều 7 khoản 3, Thông tư 69/2025 Phụ lục I và Nghị định 68/2026 Điều 3–4: khi doanh thu năm vượt 01 tỷ đồng, thuế GTGT tính trên toàn bộ doanh thu, thuế TNCN tính trên phần doanh thu vượt mức trừ 01 tỷ. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi nộp. Pacioli không nộp tờ khai.',
  pl: 'Podgląd, odczytany przez Pacioli z ustawy 48/2024 art. 12 ust. 2, ustawy 109/2025 art. 7 ust. 3, okólnika 69/2025 zał. I i dekretu 68/2026 art. 3–4: gdy roczny przychód przekroczy 1 mld đồng, VAT nalicza się od całego przychodu, a PIT od części ponad odliczenie 1 mld. Niesprawdzone przez księgowego: sprawdź z nim przed zapłatą. Pacioli niczego nie składa.',
};

const groupOf = (g: SectorGroup) => GROUPS.find((r) => r.group === g)!;
const row = (
  g: SectorGroup,
  lines: string[],
  revenue: string,
  revenueYearToDate: string,
  allowanceUsed: string,
  vat: string | null,
  pit: string | null
): TaxGroupRow => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { short, examples, ...words } = groupOf(g);
  return {
    ...words,
    businessLines: lines,
    revenue,
    revenueYearToDate,
    allowanceUsed,
    vat,
    pit,
  };
};

const QUARTERS = [
  {
    quarter: '2026-Q1',
    from: '2026-01-01',
    to: '2026-03-31',
    due: '2026-04-30',
    inTable: true,
  },
  {
    quarter: '2026-Q2',
    from: '2026-04-01',
    to: '2026-06-30',
    due: '2026-07-31',
    inTable: true,
  },
  {
    quarter: '2026-Q3',
    from: '2026-07-01',
    to: '2026-09-30',
    due: '2026-10-31',
    inTable: true,
  },
  {
    quarter: '2026-Q4',
    from: '2026-10-01',
    to: '2026-12-31',
    due: '2027-01-31',
    inTable: true,
  },
];

const setup = (over: Partial<TaxSetupView> = {}): TaxSetupView => ({
  year: 2026,
  asOf: '2026-10-15',
  inTable: true,
  allowanceLimit: '1000000000.00',
  groups: GROUPS.map((g) => ({
    group: g.group,
    words: g.words,
    short: g.short,
    examples: g.examples,
    vatPercent: g.vatPercent,
    pitPercent: g.pitPercent,
  })),
  lines: [
    {
      businessLine: 'Bán tạp hóa',
      revenueYearToDate: '900000000.00',
      sectorGroup: 'goods',
    },
    {
      businessLine: 'Quán ăn',
      revenueYearToDate: '400000000.00',
      sectorGroup: 'production',
    },
    {
      businessLine: 'Sửa xe',
      revenueYearToDate: '35000000.00',
      sectorGroup: null,
    },
  ],
  noLineRevenue: null,
  allowanceMode: null,
  allowances: [],
  lowestTaxSplit: [
    { sectorGroup: 'production', amount: '400000000.00' },
    { sectorGroup: 'goods', amount: '600000000.00' },
  ],
  setBy: null,
  ...over,
});

const NOTES = {
  catchUp: {
    key: 'catchUp' as const,
    words: {
      en: 'The year’s revenue passed 1 billion đồng on 14/08/2026, so this period’s VAT covers the year’s earlier revenue too (Decree 68/2026 Art. 8(1)(a)).',
      vi: 'Doanh thu năm vượt 01 tỷ đồng vào ngày 14/08/2026, nên thuế GTGT kỳ này tính cả doanh thu trước đó của năm (Nghị định 68/2026 Điều 8 khoản 1 điểm a).',
      pl: 'Przychód roczny przekroczył 1 mld đồng dnia 14/08/2026, więc VAT za ten okres obejmuje też wcześniejszy przychód roku (dekret 68/2026 art. 8 ust. 1 lit. a).',
    },
  },
  defaultSpread: {
    key: 'defaultSpread' as const,
    words: {
      en: 'You haven’t chosen how to spread the 1 billion allowance, so Pacioli puts it on your highest PIT rate first, the lowest tax (Decree 68/2026 Art. 4(3)). This is Pacioli’s default: choose your own spread on the page Household books and tax (the owner only).',
      vi: 'Bạn chưa chọn cách phân bổ mức trừ 01 tỷ, nên Pacioli trừ vào nhóm có thuế suất TNCN cao nhất trước, là phương án có lợi nhất (Nghị định 68/2026 Điều 4 khoản 3). Đây là cách mặc định của Pacioli: chủ hộ có thể tự chọn ở trang Sổ thu chi và thuế hộ kinh doanh.',
      pl: 'Nie wybrano podziału odliczenia 1 mld, więc Pacioli odlicza je najpierw od najwyższej stawki PIT, co daje najniższy podatek (dekret 68/2026 art. 4 ust. 3). To domyślny podział Pacioli: właściciel wybierze własny na stronie Księgi i podatki gospodarstwa.',
    },
  },
  chosenSpread: {
    key: 'chosenSpread' as const,
    words: {
      en: 'The 1 billion allowance is spread as the owner chose; a part a group doesn’t use goes on to the next groups, highest PIT rate first (Decree 68/2026 Art. 4(3)).',
      vi: 'Mức trừ 01 tỷ được phân bổ theo lựa chọn của chủ hộ; phần nhóm nào không dùng hết được trừ tiếp vào các nhóm khác, nhóm thuế suất TNCN cao nhất trước (Nghị định 68/2026 Điều 4 khoản 3).',
      pl: 'Odliczenie 1 mld podzielono tak, jak wybrał właściciel; część niewykorzystana przez grupę przechodzi na kolejne grupy, od najwyższej stawki PIT (dekret 68/2026 art. 4 ust. 3).',
    },
  },
  under: {
    key: 'under' as const,
    words: {
      en: 'The year’s revenue so far is 1 billion đồng or less: no VAT or PIT yet. If it passes 1 billion, VAT is due on the whole year’s revenue from that quarter.',
      vi: 'Doanh thu từ đầu năm chưa vượt 01 tỷ đồng: chưa phải nộp thuế GTGT, thuế TNCN. Nếu vượt 01 tỷ, thuế GTGT tính trên toàn bộ doanh thu năm, khai từ quý vượt.',
      pl: 'Przychód od początku roku nie przekracza 1 mld đồng: na razie bez VAT i PIT. Po przekroczeniu 1 mld VAT należy się od przychodu całego roku, od tego kwartału.',
    },
  },
  overLimit: {
    key: 'overLimit' as const,
    words: {
      en: 'The year’s revenue is over 10 billion đồng: from next year, PIT must be on taxable income, not on revenue (Decree 68/2026 Art. 4(5)(d); Law 33/2026 Art. 3(2)).',
      vi: 'Doanh thu năm vượt 10 tỷ đồng: từ năm sau phải nộp thuế TNCN theo thu nhập tính thuế, không theo doanh thu (Nghị định 68/2026 Điều 4 khoản 5 điểm d; Luật 33/2026 Điều 3 khoản 2).',
      pl: 'Przychód roczny przekracza 10 mld đồng: od przyszłego roku PIT od dochodu, nie od przychodu (dekret 68/2026 art. 4 ust. 5 lit. d; ustawa 33/2026 art. 3 ust. 2).',
    },
  },
  methodUnsure: {
    key: 'methodUnsure' as const,
    words: {
      en: 'Revenue for 2026 is over 3 billion đồng but not over 10 billion. Under Decree 68/2026, PIT for 2027 would have to be on taxable income. Law 33/2026/QH16 is reported to let you choose up to 10 billion from tax year 2027. Pacioli hasn’t read its signed text, so it doesn’t say which method to use: ask your accountant before you change your tax status.',
      vi: 'Doanh thu năm 2026 trên 03 tỷ đồng nhưng không quá 10 tỷ đồng. Theo Nghị định 68/2026 thì năm 2027 phải nộp thuế TNCN theo thu nhập tính thuế. Luật 33/2026/QH16 được đăng lại là cho phép lựa chọn đến 10 tỷ đồng từ kỳ tính thuế năm 2027. Pacioli chưa đọc được văn bản ký nên không nêu phải dùng phương pháp nào: hãy hỏi kế toán trước khi đổi tình trạng thuế.',
      pl: 'Przychód za 2026 przekracza 3 mld đồng, ale nie 10 mld. Według dekretu 68/2026 PIT za 2027 musiałby być od dochodu. Ustawa 33/2026/QH16 ma według przedruków pozwalać na wybór do 10 mld od roku podatkowego 2027. Pacioli nie czytał podpisanego tekstu, więc nie wskazuje metody: zapytaj księgowego, zanim zmienisz status podatkowy.',
    },
  },
  methodTakeBack: {
    key: 'methodTakeBack' as const,
    words: {
      en: 'Your tax status is PIT on taxable income from 01/01/2027. If you changed it because Pacioli said you must, the owner can take it back in Settings until 30/04/2027, as long as you haven’t filed a 2027 return with it.',
      vi: 'Tình trạng thuế của hộ là nộp thuế TNCN theo thu nhập tính thuế từ ngày 01/01/2027. Nếu bạn đổi vì Pacioli báo là phải đổi, chủ hộ có thể đổi lại ở Cài đặt đến hết ngày 30/04/2027, miễn là chưa khai kỳ nào của năm 2027 theo phương pháp này.',
      pl: 'Twój status to PIT od dochodu od 01/01/2027. Jeśli zmieniono go, bo Pacioli podał, że trzeba, właściciel może to cofnąć w Ustawieniach do 30/04/2027, o ile nie złożono jeszcze żadnej deklaracji za 2027 tą metodą.',
    },
  },
  vatCut: {
    key: 'vatCut' as const,
    words: {
      en: 'This VAT is at the full rate, so up to a fifth of it may not be owed. Until 31/12/2026, goods and services normally at 10% VAT pay a fifth less when the invoice shows the cut. Metals, mining products (not coal), telecoms, finance, banking, securities, insurance, real estate and goods and services under special consumption tax (not petrol) are left out (Decree 174/2025 Art. 1). Pacioli can’t show the cut on an invoice, so that invoice has to be issued elsewhere. Ask your accountant before you file.',
      vi: 'Số thuế GTGT này tính theo tỷ lệ đầy đủ, nên có thể tới một phần năm không phải nộp. Đến hết ngày 31/12/2026, hàng hóa, dịch vụ thuộc diện thuế suất 10% được giảm 20% mức tỷ lệ % khi hóa đơn ghi rõ số được giảm; trừ sản phẩm kim loại, sản phẩm khai khoáng (trừ than), viễn thông, tài chính, ngân hàng, chứng khoán, bảo hiểm, bất động sản và hàng hóa, dịch vụ chịu thuế tiêu thụ đặc biệt (trừ xăng) (Nghị định 174/2025 Điều 1). Pacioli chưa ghi được số giảm trên hóa đơn, nên hóa đơn đó phải lập ở nơi khác. Hãy hỏi kế toán trước khi khai.',
      pl: 'Ten VAT policzono według pełnej stawki, więc nawet jedna piąta może nie być należna. Do 31.12.2026 towary i usługi zwykle z VAT 10% płacą o jedną piątą mniej, gdy faktura pokazuje obniżkę; bez metali, kopalin (oprócz węgla), telekomunikacji, finansów, banków, papierów wartościowych, ubezpieczeń, nieruchomości oraz towarów i usług z podatkiem akcyzowym (oprócz benzyny) (dekret 174/2025 art. 1). Pacioli nie pokaże obniżki na fakturze, więc taką fakturę trzeba wystawić gdzie indziej. Zapytaj księgowego przed złożeniem.',
    },
  },
  lastYearOver: {
    key: 'lastYearOver' as const,
    words: {
      en: 'Last year’s revenue was over 1 billion đồng. If you expect this year’s to be too, you may have to file and pay from the first quarter (Decree 68/2026 Art. 8(1)(b)). Pacioli works out tax only once the year passes 1 billion: ask your accountant before 30/04/2027.',
      vi: 'Doanh thu năm trước trên 01 tỷ đồng. Nếu bạn tự xác định năm nay cũng trên 01 tỷ đồng thì có thể phải khai, nộp thuế ngay từ quý 1 (Nghị định 68/2026 Điều 8 khoản 1 điểm b). Pacioli chỉ tính thuế khi doanh thu năm đã vượt 01 tỷ đồng: hãy hỏi kế toán trước ngày 30/04/2027.',
      pl: 'Przychód za zeszły rok przekroczył 1 mld đồng. Jeśli spodziewasz się tego także w tym roku, być może trzeba składać i płacić już od pierwszego kwartału (dekret 68/2026 art. 8 ust. 1 lit. b). Pacioli liczy podatek dopiero po przekroczeniu 1 mld: zapytaj księgowego przed 30/04/2027.',
    },
  },
  pitOnIncome: {
    key: 'pitOnIncome' as const,
    words: {
      en: 'Your tax status is PIT on taxable income: PIT is worked out from costs on S2c-HKD, not here. VAT is the same as on revenue.',
      vi: 'Hộ nộp thuế TNCN theo thu nhập tính thuế: thuế TNCN tính theo chi phí trên sổ S2c-HKD, không tính ở đây. Thuế GTGT vẫn tính theo tỷ lệ % trên doanh thu.',
      pl: 'Twój status to PIT od dochodu: PIT liczy się z kosztów na S2c-HKD, nie tutaj. VAT liczy się tak samo od przychodu.',
    },
  },
};
/* issue 136 (task hh4): the income method, Decree 398/2026. */

const reduction = (
  amount: string,
  net: string,
  more: Partial<TaxReduction> = {}
): TaxReduction => ({
  percent: '30',
  basis: 'Resolution 43/2026/QH16 Art. 1(1); Decree 398/2026/NĐ-CP Art. 2',
  revenueLimit: '10000000000.00',
  applies: true,
  amount,
  net,
  payBack: null,
  lostOn: null,
  ...more,
});

const INCOME_READING: W3 = {
  en: 'Preview of PIT on taxable income, read by Pacioli from Law 109/2025 Art. 7(2), Decree 68/2026 Art. 4 and 10 and form 02/CNKD-TNCN-QTT (Circular 89/2026): revenue less the costs on S2c-HKD, at 15%, 17% or 20% by the year’s revenue, with no 1 billion allowance (the allowance is for PIT on revenue). The quarterly provisional payment is your groups’ revenue rates × the quarter’s revenue. Both are Pacioli’s reading until an accountant answers (VN-Q2). Read from a reproduction of the texts. Pacioli files nothing, and doesn’t prepare personal returns.',
  vi: 'Bản xem trước thuế TNCN theo thu nhập tính thuế, Pacioli đọc từ Luật 109/2025 Điều 7 khoản 2, Nghị định 68/2026 Điều 4 và Điều 10 và mẫu 02/CNKD-TNCN-QTT (Thông tư 89/2026): doanh thu trừ chi phí trên sổ S2c-HKD, thuế suất 15%, 17% hoặc 20% theo doanh thu năm, không trừ mức 01 tỷ (mức trừ này dành cho thuế TNCN trên doanh thu). Số tạm nộp hằng quý bằng tỷ lệ % trên doanh thu của nhóm ngành nghề nhân doanh thu của quý. Cả hai là cách Pacioli hiểu cho đến khi kế toán trả lời (VN-Q2). Đọc từ bản đăng lại. Pacioli không nộp tờ khai và không lập tờ khai thuế cá nhân.',
  pl: 'Podgląd PIT od dochodu, odczytany przez Pacioli z ustawy 109/2025 art. 7 ust. 2, dekretu 68/2026 art. 4 i 10 oraz formularza 02/CNKD-TNCN-QTT (okólnik 89/2026): przychód minus koszty z S2c-HKD, stawka 15%, 17% lub 20% wg przychodu rocznego, bez odliczenia 1 mld (to odliczenie dotyczy PIT od przychodu). Kwartalna zaliczka to stawki od przychodu twoich grup × przychód kwartału. Oba to odczyt Pacioli do odpowiedzi księgowego (VN-Q2). Odczytane z przedruku. Pacioli niczego nie składa i nie przygotowuje zeznań osobistych.',
};

const provisional = (vi: string, en: string, pl: string) => ({
  key: 'provisionalOnIncome' as const,
  words: {
    en: `Provisional PIT for ${en}: your groups’ rates on revenue × this period’s revenue (Decree 68/2026 Art. 10(2)(b)). The year’s PIT is settled on 02/CNKD-TNCN-QTT by 31/03/2027; a shortfall then carries no late-payment interest.`,
    vi: `Thuế TNCN tạm nộp ${vi}: tỷ lệ % trên doanh thu của nhóm ngành nghề nhân doanh thu kỳ này (Nghị định 68/2026 Điều 10 khoản 2 điểm b). Thuế TNCN cả năm quyết toán theo mẫu 02/CNKD-TNCN-QTT chậm nhất ngày 31/03/2027; số còn thiếu khi đó không bị tính tiền chậm nộp.`,
    pl: `Zaliczka PIT za ${pl}: stawki twoich grup od przychodu × przychód tego okresu (dekret 68/2026 art. 10 ust. 2 lit. b). Roczny PIT rozlicza się na 02/CNKD-TNCN-QTT do 31/03/2027; ewentualna dopłata nie nalicza wtedy odsetek.`,
  },
});

const INCOME_NOTES = {
  provisionalQ3: provisional(
    'từ 01/01/2026 đến 30/09/2026',
    '1 January to 30 September 2026',
    '01/01/2026–30/09/2026'
  ),
  provisionalQ4: provisional('quý 4/2026', 'Q4 2026', 'IV kw. 2026'),
  underOnIncome: {
    key: 'underOnIncome' as const,
    words: {
      en: 'The year’s revenue so far is 1 billion đồng or less: no PIT (Decree 68/2026 Art. 4(1)). If it passes 1 billion, the year’s whole income is taxed, with no 1 billion allowance.',
      vi: 'Doanh thu từ đầu năm chưa vượt 01 tỷ đồng: không phải nộp thuế TNCN (Nghị định 68/2026 Điều 4 khoản 1). Nếu vượt 01 tỷ, toàn bộ thu nhập của năm phải tính thuế, không trừ mức 01 tỷ.',
      pl: 'Przychód od początku roku nie przekracza 1 mld đồng: bez PIT (dekret 68/2026 art. 4 ust. 1). Po przekroczeniu 1 mld opodatkowany jest cały dochód roku, bez odliczenia 1 mld.',
    },
  },
  reduction398: {
    key: 'reduction398' as const,
    words: {
      en: '30% off PIT under Decree 398/2026 (tax years 2026–2027, revenue up to 10 billion đồng), declared on its form 01 with the return.',
      vi: 'Giảm 30% thuế TNCN theo Nghị định 398/2026 (năm 2026–2027, doanh thu không quá 10 tỷ đồng), kê khai theo Mẫu số 01 kèm tờ khai.',
      pl: '30% mniej PIT wg dekretu 398/2026 (lata 2026–2027, przychód do 10 mld đồng), deklarowane na jego formularzu 01 z deklaracją.',
    },
  },
  reductionLost: {
    key: 'reductionLost' as const,
    words: {
      en: 'The year’s revenue passed 10 billion đồng on 10/08/2026: no 30% reduction for this year, and the 13.500.000 taken earlier is paid back on Decree 398/2026’s form 03 with this period’s return (no late-payment interest up to its due date).',
      vi: 'Doanh thu năm vượt 10 tỷ đồng ngày 10/08/2026: năm nay không được giảm 30%, số 13.500.000 đã giảm trước đó phải nộp lại theo Mẫu số 03 Nghị định 398/2026 cùng tờ khai kỳ này (không tính tiền chậm nộp đến hạn nộp tờ khai).',
      pl: 'Przychód roczny przekroczył 10 mld đồng dnia 10/08/2026: w tym roku bez obniżki 30%, a wcześniej odliczone 13.500.000 zwraca się na formularzu 03 dekretu 398/2026 z deklaracją za ten okres (bez odsetek do terminu jej złożenia).',
    },
  },
  reductionNone10bn: {
    key: 'reductionNone10bn' as const,
    words: {
      en: 'No 30% reduction this year: the year’s revenue passed 10 billion đồng on 10/08/2026 (Decree 398/2026).',
      vi: 'Năm nay không được giảm 30%: doanh thu năm đã vượt 10 tỷ đồng ngày 10/08/2026 (Nghị định 398/2026).',
      pl: 'W tym roku bez obniżki 30%: przychód roczny przekroczył 10 mld đồng dnia 10/08/2026 (dekret 398/2026).',
    },
  },
};

const MUST_SWITCH = {
  year: 2025,
  revenue: '3500000000.00',
  words: {
    en: 'Last year’s revenue was over 3 billion đồng, so this year PIT must be on taxable income (Decree 68/2026 Art. 4(5)(d)). Change the status in Settings.',
    vi: 'Doanh thu năm trước vượt 03 tỷ đồng nên năm nay phải nộp thuế TNCN theo thu nhập tính thuế (Nghị định 68/2026 Điều 4 khoản 5 điểm d). Hãy đổi trạng thái ở Cài đặt.',
    pl: 'Przychód za poprzedni rok przekroczył 3 mld đồng, więc w tym roku PIT od dochodu (dekret 68/2026 art. 4 ust. 5 lit. d). Zmień status w Ustawieniach.',
  },
  factWords: {
    en: 'Last year’s revenue was over 3 billion đồng, so this year PIT must be on taxable income (Decree 68/2026 Art. 4(5)(d)).',
    vi: 'Doanh thu năm trước vượt 03 tỷ đồng nên năm nay phải nộp thuế TNCN theo thu nhập tính thuế (Nghị định 68/2026 Điều 4 khoản 5 điểm d).',
    pl: 'Przychód za poprzedni rok przekroczył 3 mld đồng, więc w tym roku PIT od dochodu (dekret 68/2026 art. 4 ust. 5 lit. d).',
  },
};

const DUE_Q3 = {
  en: 'The quarter’s return and payment are due by 31/10/2026 (Decree 68/2026 Art. 8(3)(a)). Pacioli doesn’t file it.',
  vi: 'Hạn khai và nộp thuế quý là ngày 31/10/2026 (Nghị định 68/2026 Điều 8 khoản 3 điểm a). Pacioli không nộp tờ khai.',
  pl: 'Termin deklaracji i zapłaty za kwartał: 31/10/2026 (dekret 68/2026 art. 8 ust. 3 lit. a). Pacioli jej nie składa.',
};

const tax = (over: Partial<HouseholdTax>): HouseholdTax => ({
  fromDate: '2026-07-01',
  toDate: '2026-09-30',
  year: 2026,
  quarter: '2026-Q3',
  currency: 'VND',
  preview: true,
  reading: READING,
  status: 'revenuePercent',
  pitMethod: 'revenue',
  yearToDate: { revenue: '1335000000.00', over: true, crossedOn: '2026-08-14' },
  groups: [],
  unassigned: [],
  noLine: null,
  vatSpan: { from: '2026-07-01', to: '2026-09-30' },
  flags: { under: false, catchUp: false, backUnder: false, overLimit: false },
  totals: { vat: '0.00', pit: '0.00', complete: true },
  allowance: {
    amount: '1000000000.00',
    mode: 'default',
    chosen: false,
    used: [],
  },
  notes: [],
  ...over,
});

const quarter = (key: string, inProgress = false, asOf?: string) => {
  const q = QUARTERS.find((x) => x.quarter === key)!;
  return {
    key,
    from: q.from,
    to: q.to,
    inProgress,
    asOf: asOf ?? q.to,
    dueDate: q.due,
    dueWords: DUE_Q3,
  };
};

/**
 * Q3 2026, the quarter the year passed 1 billion (14/08): VAT covers the
 * year so far; Pacioli's lowest-tax spread; "Sửa xe" has no group yet.
 */
export const TAX_CARD_CROSSING: HouseholdTaxCard = {
  quarter: quarter('2026-Q3'),
  quarters: QUARTERS.slice(0, 4),
  tax: tax({
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '450000000.00',
        '900000000.00',
        '600000000.00',
        '9000000.00',
        '1500000.00'
      ),
      row(
        'production',
        ['Quán ăn'],
        '200000000.00',
        '400000000.00',
        '400000000.00',
        '12000000.00',
        '0.00'
      ),
    ],
    unassigned: [
      {
        businessLine: 'Sửa xe',
        revenue: '35000000.00',
        revenueYearToDate: '35000000.00',
      },
    ],
    vatSpan: { from: '2026-01-01', to: '2026-09-30' },
    flags: { under: false, catchUp: true, backUnder: false, overLimit: false },
    totals: { vat: '21000000.00', pit: '1500000.00', complete: false },
    allowance: {
      amount: '1000000000.00',
      mode: 'default',
      chosen: false,
      used: [
        { group: 'goods', amount: '600000000.00' },
        { group: 'production', amount: '400000000.00' },
      ],
    },
    notes: [NOTES.catchUp, NOTES.defaultSpread, NOTES.vatCut],
  }),
  refused: null,
  setup: setup(),
};

/** Q2 2026: the year under 1 billion, nothing to pay yet. */
export const TAX_CARD_UNDER: HouseholdTaxCard = {
  quarter: quarter('2026-Q2'),
  quarters: QUARTERS.slice(0, 4),
  tax: tax({
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
    quarter: '2026-Q2',
    yearToDate: { revenue: '650000000.00', over: false, crossedOn: null },
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '250000000.00',
        '450000000.00',
        '0.00',
        '0.00',
        '0.00'
      ),
      row(
        'production',
        ['Quán ăn'],
        '100000000.00',
        '200000000.00',
        '0.00',
        '0.00',
        '0.00'
      ),
    ],
    vatSpan: { from: '2026-04-01', to: '2026-06-30' },
    flags: { under: true, catchUp: false, backUnder: false, overLimit: false },
    totals: { vat: '0.00', pit: '0.00', complete: true },
    notes: [NOTES.under],
  }),
  refused: null,
  setup: setup({
    lines: [
      {
        businessLine: 'Bán tạp hóa',
        revenueYearToDate: '450000000.00',
        sectorGroup: 'goods',
      },
      {
        businessLine: 'Quán ăn',
        revenueYearToDate: '200000000.00',
        sectorGroup: 'production',
      },
    ],
    allowanceMode: 'lowestTax',
  }),
};

/** Q4 2026 in progress, the owner's own amounts (1 billion on goods). */
export const TAX_CARD_OWN: HouseholdTaxCard = {
  quarter: quarter('2026-Q4', true, '2026-11-20'),
  quarters: QUARTERS,
  tax: tax({
    fromDate: '2026-10-01',
    toDate: '2026-11-20',
    quarter: '2026-Q4',
    yearToDate: {
      revenue: '1400000000.00',
      over: true,
      crossedOn: '2026-08-14',
    },
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '50000000.00',
        '950000000.00',
        '950000000.00',
        '500000.00',
        '0.00'
      ),
      row(
        'production',
        ['Quán ăn'],
        '15000000.00',
        '415000000.00',
        '50000000.00',
        '450000.00',
        '975000.00'
      ),
    ],
    vatSpan: { from: '2026-10-01', to: '2026-11-20' },
    totals: { vat: '950000.00', pit: '975000.00', complete: true },
    allowance: {
      amount: '1000000000.00',
      mode: 'own',
      chosen: true,
      used: [
        { group: 'goods', amount: '950000000.00' },
        { group: 'production', amount: '50000000.00' },
      ],
    },
    notes: [NOTES.chosenSpread, NOTES.vatCut],
  }),
  refused: null,
  setup: setup({
    asOf: '2026-11-20',
    lines: [
      {
        businessLine: 'Bán tạp hóa',
        revenueYearToDate: '950000000.00',
        sectorGroup: 'goods',
      },
      {
        businessLine: 'Quán ăn',
        revenueYearToDate: '415000000.00',
        sectorGroup: 'production',
      },
    ],
    noLineRevenue: '12000000.00',
    allowanceMode: 'own',
    allowances: [{ sectorGroup: 'goods', amount: '1000000000.00' }],
    setBy: { approverId: 'Chủ hộ', reason: 'Theo kế toán', actionId: 'A-1' },
  }),
};

/**
 * issue 136: PIT on taxable income, Q3 2026 the quarter the year passed 1
 * billion. The provisional PIT catches up from 1 January, as VAT does
 * (Product/UX hh4 S2-1): goods 0.5 % × 900 m, production 1.5 % × 400 m;
 * Decree 398/2026's 30 % in two rows under the total.
 */
export const TAX_CARD_INCOME: HouseholdTaxCard = {
  ...TAX_CARD_CROSSING,
  tax: tax({
    status: 'taxableIncome',
    pitMethod: 'taxableIncome',
    incomeReading: INCOME_READING,
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '450000000.00',
        '900000000.00',
        '0.00',
        '9000000.00',
        '4500000.00'
      ),
      row(
        'production',
        ['Quán ăn'],
        '200000000.00',
        '400000000.00',
        '0.00',
        '12000000.00',
        '6000000.00'
      ),
    ],
    vatSpan: { from: '2026-01-01', to: '2026-09-30' },
    pitSpan: { from: '2026-01-01', to: '2026-09-30' },
    flags: { under: false, catchUp: true, backUnder: false, overLimit: false },
    totals: { vat: '21000000.00', pit: '10500000.00', complete: true },
    reduction: reduction('3150000.00', '7350000.00'),
    notes: [
      NOTES.catchUp,
      INCOME_NOTES.provisionalQ3,
      INCOME_NOTES.reduction398,
    ],
  }),
  setup: setup({
    lines: [
      {
        businessLine: 'Bán tạp hóa',
        revenueYearToDate: '900000000.00',
        sectorGroup: 'goods',
      },
      {
        businessLine: 'Quán ăn',
        revenueYearToDate: '400000000.00',
        sectorGroup: 'production',
      },
    ],
    allowanceMode: 'lowestTax',
  }),
};

/** An agent (VAT not confirmed) over 3 billion, with revenue no line has. */
export const TAX_CARD_AGENTS: HouseholdTaxCard = {
  quarter: quarter('2026-Q3'),
  quarters: QUARTERS.slice(0, 4),
  tax: tax({
    yearToDate: {
      revenue: '3220000000.00',
      over: true,
      crossedOn: '2026-03-02',
    },
    groups: [
      row(
        'agents',
        ['Đại lý bảo hiểm'],
        '1200000000.00',
        '3200000000.00',
        '1000000000.00',
        null,
        '60000000.00'
      ),
    ],
    noLine: { revenue: '20000000.00', revenueYearToDate: '20000000.00' },
    flags: { under: false, catchUp: false, backUnder: false, overLimit: false },
    totals: { vat: '0.00', pit: '60000000.00', complete: false },
    allowance: {
      amount: '1000000000.00',
      mode: 'lowestTax',
      chosen: true,
      used: [{ group: 'agents', amount: '1000000000.00' }],
    },
    notes: [NOTES.methodUnsure],
  }),
  refused: null,
  setup: setup({
    lines: [
      {
        businessLine: 'Đại lý bảo hiểm',
        revenueYearToDate: '3200000000.00',
        sectorGroup: 'agents',
      },
    ],
    noLineRevenue: '20000000.00',
    allowanceMode: 'lowestTax',
    lowestTaxSplit: [{ sectorGroup: 'agents', amount: '1000000000.00' }],
  }),
};

/** 2028 Q1: a year the rate table lacks. */
export const TAX_CARD_REFUSED: HouseholdTaxCard = {
  quarter: {
    key: '2028-Q1',
    from: '2028-01-01',
    to: '2028-03-31',
    inProgress: true,
    asOf: '2028-02-10',
    dueDate: '2028-04-30',
    dueWords: DUE_Q3,
  },
  quarters: [
    ...QUARTERS,
    {
      quarter: '2028-Q1',
      from: '2028-01-01',
      to: '2028-03-31',
      due: '2028-04-30',
      inTable: false,
    },
  ],
  tax: null,
  refused: {
    reason: 'YEAR_NOT_IN_TABLE',
    year: 2028,
    words: {
      en: '2028 isn’t in Pacioli’s household tax table, which covers 2026 and 2027. Nothing was worked out.',
      vi: 'Năm 2028 không có trong bảng thuế suất hộ kinh doanh của Pacioli (có năm 2026 và 2027). Chưa tính thuế.',
      pl: 'Roku 2028 nie ma w tabeli stawek Pacioli dla gospodarstw (są lata 2026 i 2027). Nic nie policzono.',
    },
  },
  setup: null,
};

/* ---------------- issue 136 (task hh4): the income method, Decree 398 ---------------- */

/** (a) The income method, the year at 1 billion or less: PIT 0 and its note. */
export const TAX_CARD_INCOME_UNDER: HouseholdTaxCard = {
  ...TAX_CARD_UNDER,
  tax: {
    ...TAX_CARD_UNDER.tax!,
    status: 'taxableIncome',
    pitMethod: 'taxableIncome',
    incomeReading: INCOME_READING,
    pitSpan: { from: '2026-04-01', to: '2026-06-30' },
    reduction: reduction('0.00', '0.00'),
    notes: [NOTES.under, INCOME_NOTES.underOnIncome],
  },
};

/** The income method, a quarter after the crossing: its own span. */
export const TAX_CARD_INCOME_Q4: HouseholdTaxCard = {
  ...TAX_CARD_INCOME,
  quarter: quarter('2026-Q4', true, '2026-12-14'),
  tax: {
    ...TAX_CARD_INCOME.tax!,
    fromDate: '2026-10-01',
    toDate: '2026-12-31',
    quarter: '2026-Q4',
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '300000000.00',
        '1200000000.00',
        '0.00',
        '3000000.00',
        '1500000.00'
      ),
      row(
        'production',
        ['Quán ăn'],
        '100000000.00',
        '500000000.00',
        '0.00',
        '3000000.00',
        '1500000.00'
      ),
    ],
    vatSpan: { from: '2026-10-01', to: '2026-12-31' },
    pitSpan: { from: '2026-10-01', to: '2026-12-31' },
    flags: { under: false, catchUp: false, backUnder: false, overLimit: false },
    totals: { vat: '6000000.00', pit: '3000000.00', complete: true },
    reduction: reduction('900000.00', '2100000.00'),
    notes: [
      INCOME_NOTES.provisionalQ4,
      INCOME_NOTES.reduction398,
      NOTES.vatCut,
    ],
  },
};

/** Goods at 1 % VAT and 0.5 % PIT (Product/UX hh4 ask 2 S4-1: the row's VAT). */
const BIG_GROUPS = (revenue: string, ytd: string, vat: string, pit: string) => [
  row('goods', ['Bán buôn'], revenue, ytd, '0.00', vat, pit),
];

/** (c) The quarter the year passed 10 billion: the 30 % paid back once (S2-2). */
export const TAX_CARD_10BN: HouseholdTaxCard = {
  ...TAX_CARD_INCOME,
  tax: {
    ...TAX_CARD_INCOME.tax!,
    yearToDate: {
      revenue: '11000000000.00',
      over: true,
      crossedOn: '2026-02-10',
    },
    groups: BIG_GROUPS(
      '2000000000.00',
      '11000000000.00',
      '20000000.00',
      '10000000.00'
    ),
    vatSpan: { from: '2026-07-01', to: '2026-09-30' },
    pitSpan: { from: '2026-07-01', to: '2026-09-30' },
    flags: { under: false, catchUp: false, backUnder: false, overLimit: true },
    totals: { vat: '20000000.00', pit: '10000000.00', complete: true },
    reduction: reduction('-13500000.00', '23500000.00', {
      applies: false,
      payBack: '13500000.00',
      lostOn: '2026-08-10',
    }),
    notes: [
      INCOME_NOTES.provisionalQ3,
      INCOME_NOTES.reductionLost,
      NOTES.vatCut,
    ],
  },
};

/** The quarter after: no rows, one plain note, no pay-back (S2-2). */
export const TAX_CARD_10BN_AFTER: HouseholdTaxCard = {
  ...TAX_CARD_INCOME_Q4,
  tax: {
    ...TAX_CARD_INCOME_Q4.tax!,
    yearToDate: {
      revenue: '12000000000.00',
      over: true,
      crossedOn: '2026-02-10',
    },
    groups: BIG_GROUPS(
      '1000000000.00',
      '12000000000.00',
      '10000000.00',
      '5000000.00'
    ),
    flags: { under: false, catchUp: false, backUnder: false, overLimit: true },
    totals: { vat: '10000000.00', pit: '5000000.00', complete: true },
    reduction: reduction('0.00', '5000000.00', {
      applies: false,
      lostOn: '2026-08-10',
    }),
    notes: [
      INCOME_NOTES.provisionalQ4,
      INCOME_NOTES.reductionNone10bn,
      NOTES.vatCut,
    ],
  },
};

/** (g) PIT on revenue with Decree 398's two rows. */
export const TAX_CARD_REVENUE_CUT: HouseholdTaxCard = {
  ...TAX_CARD_CROSSING,
  tax: {
    ...TAX_CARD_CROSSING.tax!,
    reduction: reduction('450000.00', '1050000.00'),
    notes: [...TAX_CARD_CROSSING.tax!.notes, INCOME_NOTES.reduction398],
  },
};

/** A year outside 2026–2027: no reduction (Decree 398 ends with 2027). */
export const TAX_CARD_NO_CUT: HouseholdTaxCard = {
  ...TAX_CARD_INCOME_Q4,
  tax: {
    ...TAX_CARD_INCOME_Q4.tax!,
    reduction: null,
    notes: [INCOME_NOTES.provisionalQ4],
  },
};

/** (f) Last year over 3 billion, still PIT on revenue: must switch (Q4). */
export const TAX_CARD_MUST_SWITCH: HouseholdTaxCard = {
  ...TAX_CARD_OWN,
  tax: {
    ...TAX_CARD_OWN.tax!,
    mustSwitch: MUST_SWITCH,
    flags: { ...TAX_CARD_OWN.tax!.flags, overLimit: false, mustSwitch: true },
    reduction: reduction('292500.00', '682500.00'),
    notes: [
      ...TAX_CARD_OWN.tax!.notes.filter((n) => n.key !== 'overLimit'),
      { key: 'mustSwitch', words: MUST_SWITCH.words },
    ],
  },
};

/** (f) with the no-group attention under it. */
export const TAX_CARD_MUST_SWITCH_NO_GROUP: HouseholdTaxCard = {
  ...TAX_CARD_REVENUE_CUT,
  tax: {
    ...TAX_CARD_REVENUE_CUT.tax!,
    mustSwitch: MUST_SWITCH,
    flags: {
      ...TAX_CARD_REVENUE_CUT.tax!.flags,
      overLimit: false,
      mustSwitch: true,
    },
  },
};

/**
 * Task vn12 (issue 189): Q4 2026 after the owner moved to PIT on income from
 * 01/01/2027 on Pacioli's advice: why it is unsure, and that it can be taken
 * back.
 */
export const TAX_CARD_TAKE_BACK: HouseholdTaxCard = {
  ...TAX_CARD_OWN,
  tax: {
    ...TAX_CARD_OWN.tax!,
    flags: { ...TAX_CARD_OWN.tax!.flags, overLimit: false, methodUnsure: true },
    notes: [
      ...TAX_CARD_OWN.tax!.notes,
      NOTES.methodUnsure,
      NOTES.methodTakeBack,
    ],
  },
};

/** Task vn12: Q1 2027, under 1 billion so far, with 2026 over it. */
export const TAX_CARD_2027: HouseholdTaxCard = {
  ...TAX_CARD_UNDER,
  quarter: {
    key: '2027-Q1',
    from: '2027-01-01',
    to: '2027-03-31',
    inProgress: true,
    asOf: '2027-02-10',
    dueDate: '2027-04-30',
    dueWords: DUE_Q3,
  },
  quarters: [
    ...QUARTERS,
    {
      quarter: '2027-Q1',
      from: '2027-01-01',
      to: '2027-03-31',
      due: '2027-04-30',
      inTable: true,
    },
  ],
  tax: {
    ...TAX_CARD_UNDER.tax!,
    fromDate: '2027-01-01',
    toDate: '2027-02-10',
    year: 2027,
    quarter: '2027-Q1',
    vatSpan: { from: '2027-01-01', to: '2027-02-10' },
    notes: [NOTES.under, NOTES.lastYearOver],
  },
};

/** issue 188: the words of the notes the cut brings (agent-tools' own). */
const CUT_ENTERED = [
  {
    key: 'vatCutEntered' as const,
    words: {
      en: 'This VAT is after the temporary cut, for the revenue the owner entered as invoiced with it: 950,000 at the full rate, less 160,000. Pacioli hasn’t checked which sales can have the cut, and each of those invoices must show it (Decree 174/2025 Art. 1). Check with your accountant before you file.',
      vi: 'Số thuế GTGT này đã trừ phần giảm thuế tạm thời, theo doanh thu chủ hộ nhập là đã lập hóa đơn có giảm: 950.000 theo tỷ lệ đầy đủ, trừ 160.000. Pacioli không kiểm tra hàng hóa, dịch vụ nào được giảm, và từng hóa đơn đó phải ghi số được giảm (Nghị định 174/2025 Điều 1). Hãy kiểm tra với kế toán trước khi khai.',
      pl: 'Ten VAT jest po czasowej obniżce, od przychodu, który właściciel wpisał jako zafakturowany z nią: 950 000 według pełnej stawki, minus 160 000. Pacioli nie sprawdza, która sprzedaż może mieć obniżkę, a każda z tych faktur musi ją pokazywać (dekret 174/2025 art. 1). Sprawdź z księgowym przed złożeniem.',
    },
  },
];
const CUT_DROPPED = [
  {
    key: 'vatCutDropped' as const,
    words: {
      en: 'This VAT is 100,000 higher than with the cut that was entered: the part below is back at the full rate, because the books now show less revenue than was entered as invoiced with the cut. Trade in goods, Q4 2026: 50,000,000 entered, 40,000,000 in the books. Check the books, then the owner enters the amount again.',
      vi: 'Số thuế GTGT này cao hơn 100.000 so với khi trừ phần giảm đã nhập: phần dưới đây trở lại tỷ lệ đầy đủ, vì doanh thu trên sổ nay ít hơn số đã nhập là đã lập hóa đơn có giảm thuế. Bán hàng, quý 4/2026: đã nhập 50.000.000, trên sổ 40.000.000. Hãy kiểm tra sổ, rồi chủ hộ nhập lại số này.',
      pl: 'Ten VAT jest o 100 000 wyższy niż z wpisaną obniżką: poniższa część wróciła do pełnej stawki, bo księgi pokazują teraz mniejszy przychód niż wpisany jako zafakturowany z obniżką. Handel, 4 kw. 2026: wpisano 50 000 000, w księgach 40 000 000. Sprawdź księgi, potem właściciel wpisuje kwotę ponownie.',
    },
  },
];

const cutLine = (
  group: SectorGroup,
  entered: string,
  revenue: string,
  cut: string
) => ({
  period: '2026-Q4',
  group,
  entered,
  revenue,
  vatPercent: groupOf(group).vatPercent,
  vatPercentAfter: group === 'goods' ? '0.8' : '2.4',
  cut,
  enteredBy: 'Chủ hộ',
});

const cutPeriod = (
  entered: [string | null, string | null],
  over: Partial<VatCutEntry['periods'][number]> = {}
): VatCutEntry['periods'][number] => ({
  key: '2026-Q4',
  kind: 'quarter',
  from: '2026-10-01',
  to: '2026-12-31',
  due: '2027-01-31',
  words: { en: 'Q4 2026', vi: 'quý 4/2026', pl: '4 kw. 2026' },
  returnWords: { en: 'Q4 2026', vi: 'quý 4/2026', pl: '4 kw. 2026' },
  late: false,
  beforeVat: false,
  seen: entered[0] || entered[1] ? '0007' : null,
  enteredBy: entered[0] || entered[1] ? 'Chủ hộ' : null,
  groups: [
    {
      group: 'goods',
      words: groupOf('goods').words,
      vatPercent: '1',
      vatPercentAfter: '0.8',
      revenue: '50000000.00',
      entered: entered[0],
    },
    {
      group: 'production',
      words: groupOf('production').words,
      vatPercent: '3',
      vatPercentAfter: '2.4',
      revenue: '15000000.00',
      entered: entered[1],
    },
  ],
  ...over,
});

/** issue 188: nothing entered yet; entered; past its due date; by month. */
export const VAT_CUT_ENTRY: VatCutEntry = {
  kind: 'quarter',
  periods: [cutPeriod([null, null])],
  otherKind: [],
};
export const VAT_CUT_ENTRY_SAVED: VatCutEntry = {
  ...VAT_CUT_ENTRY,
  periods: [cutPeriod(['50000000.00', '10000000.00'])],
};
export const VAT_CUT_ENTRY_LATE: VatCutEntry = {
  ...VAT_CUT_ENTRY_SAVED,
  periods: [cutPeriod(['50000000.00', '10000000.00'], { late: true })],
};
export const VAT_CUT_ENTRY_MONTHS: VatCutEntry = {
  kind: 'month',
  periods: [10, 11].map((m) =>
    cutPeriod([null, null], {
      key: `2026-${m}`,
      kind: 'month',
      from: `2026-${m}-01`,
      to: `2026-${m}-30`,
      due: `2026-${m + 1}-20`,
      words: {
        en: `${m}/2026`,
        vi: `tháng ${m}/2026`,
        pl: `${m}/2026`,
      },
    })
  ),
  otherKind: [],
};

const quarterOf = (n: number) => ({
  en: `Q${n} 2026`,
  vi: `quý ${n}/2026`,
  pl: `${n} kw. 2026`,
});
/**
 * issue 188 (Product/UX 188a S2-1): not subject to VAT until 1 July, over 1
 * billion in August: opened from Q3, whose return carries the year so far.
 */
export const VAT_CUT_ENTRY_YEAR: VatCutEntry = {
  kind: 'quarter',
  periods: [1, 2, 3].map((n) =>
    cutPeriod([null, null], {
      key: `2026-Q${n}`,
      due: '2026-10-31',
      words: quarterOf(n),
      returnWords: quarterOf(3),
      beforeVat: n < 3,
    })
  ),
  otherKind: [],
};

const own = TAX_CARD_OWN.tax!;
const notesWithoutCut = own.notes.filter((n) => n.key !== 'vatCut');

/** issue 188: the owner can enter revenue invoiced with the VAT cut. */
export const TAX_CARD_VAT_CUT_NONE: HouseholdTaxCard = {
  ...TAX_CARD_OWN,
  vatCut: VAT_CUT_ENTRY,
};

/** issue 188: 950.000 at the full rate, 160.000 off, 790.000 left. */
export const TAX_CARD_VAT_CUT: HouseholdTaxCard = {
  ...TAX_CARD_OWN,
  tax: {
    ...own,
    groups: own.groups.map((g) =>
      g.group === 'goods'
        ? { ...g, vat: '400000.00', vatFull: '500000.00', vatCut: '100000.00' }
        : { ...g, vat: '390000.00', vatFull: '450000.00', vatCut: '60000.00' }
    ),
    totals: { ...own.totals, vat: '790000.00' },
    vatCut: {
      kind: 'quarter',
      full: '950000.00',
      cut: '160000.00',
      net: '790000.00',
      lines: [
        cutLine('goods', '50000000.00', '50000000.00', '100000.00'),
        cutLine('production', '10000000.00', '15000000.00', '60000.00'),
      ],
      dropped: [],
      missing: [],
      partDates: [],
      otherKind: [],
    },
    notes: [...notesWithoutCut, ...CUT_ENTERED],
  },
  vatCut: VAT_CUT_ENTRY_SAVED,
};

/** issue 188: goods sold in 2026 with the cut came back in 2027. */
export const TAX_CARD_CUT_RETURNED: HouseholdTaxCard = {
  ...TAX_CARD_2027,
  tax: {
    ...own,
    fromDate: '2027-01-01',
    toDate: '2027-02-10',
    year: 2027,
    quarter: '2027-Q1',
    vatSpan: { from: '2027-01-01', to: '2027-02-10' },
    groups: own.groups.map((g) =>
      g.group === 'goods'
        ? {
            ...g,
            vat: '700000.00',
            vatFull: '500000.00',
            vatCutBack: '200000.00',
          }
        : g
    ),
    totals: { ...own.totals, vat: '1150000.00' },
    cutReturned: {
      full: '950000.00',
      amount: '200000.00',
      net: '1150000.00',
    },
    notes: [
      ...notesWithoutCut,
      {
        key: 'cutReturned' as const,
        words: {
          en: 'Goods sold in 2026 came back in this period: SINV-1042. You entered revenue with the temporary VAT cut for the period of their sale, so Pacioli takes off only the reduced VAT, 200,000 less than at the full rate. If their invoices didn’t have the cut, 200,000 of this VAT may not be owed. We found no text that says this for a household business: ask your accountant before you file.',
          vi: 'Trong kỳ này có hàng bán năm 2026 bị trả lại: SINV-1042. Bạn đã nhập doanh thu được giảm thuế GTGT cho kỳ bán các hàng này, nên Pacioli chỉ trừ số thuế theo tỷ lệ đã giảm, ít hơn 200.000 so với tỷ lệ đầy đủ. Nếu hóa đơn bán các hàng này không được giảm thuế thì 200.000 trong số thuế GTGT này có thể không phải nộp. Chúng tôi chưa tìm thấy văn bản nào quy định rõ cho hộ kinh doanh: hãy hỏi kế toán trước khi nộp tờ khai.',
          pl: 'W tym okresie wróciły towary sprzedane w 2026: SINV-1042. Dla okresu ich sprzedaży wpisano przychód z czasową obniżką VAT, więc Pacioli odejmuje tylko obniżony VAT, o 200 000 mniej niż przy pełnej stawce. Jeśli ich faktury nie miały obniżki, 200 000 tego VAT może nie być należne. Nie znaleźliśmy przepisu, który mówi to o działalności gospodarstwa: zapytaj księgowego przed złożeniem.',
        },
      },
    ],
  },
};

/** issue 188: the books now hold less than was entered: the full rate. */
/** Issue 388: the server's words (agent-tools/leftoverDiscounts.ts), copied. */
export const LEFTOVER_SALES = {
  key: 'leftoverDiscounts' as const,
  words: {
    en: "On each of these invoices, a line still shows a discount that was taken off again, or replaced by a percentage, in Frappe Books. Each invoice's total is right, but how it is split between your lines of business isn't, so the tax here can be wrong. Show this to your accountant before you file, and also if you have filed already.",
    vi: 'Một dòng của các hóa đơn này vẫn ghi khoản chiết khấu đã được bỏ hoặc thay bằng tỷ lệ phần trăm trong Frappe Books. Tổng tiền của từng hóa đơn vẫn đúng, nhưng phần chia cho từng ngành nghề thì không, nên số thuế ở đây có thể sai. Hãy cho kế toán xem trước khi nộp tờ khai, và cả khi đã nộp rồi.',
    pl: 'Pozycja tych faktur nadal pokazuje rabat, który w Frappe Books usunięto albo zastąpiono procentem. Suma każdej faktury jest prawidłowa, ale jej podział na rodzaje działalności już nie, więc podatek może tu być błędny. Pokaż to księgowemu przed złożeniem deklaracji, a także jeśli jest już złożona.',
  },
  invoices: ['SINV-1004', 'SINV-1017', 'SINV-1021'],
};
/** On the year's revenue notice (LEFTOVER_YEAR_WORDS). */
export const LEFTOVER_YEAR = {
  ...LEFTOVER_SALES,
  words: {
    en: "On each of these invoices, a line still shows a discount that was taken off again, or replaced by a percentage, in Frappe Books. Each invoice's total is right, and so is the total revenue here. But how it is split between your lines of business can be wrong. Show this to your accountant before you file, and also if you have filed already.",
    vi: 'Một dòng của các hóa đơn này vẫn ghi khoản chiết khấu đã được bỏ hoặc thay bằng tỷ lệ phần trăm trong Frappe Books. Tổng tiền của từng hóa đơn và tổng doanh thu ở đây vẫn đúng, nhưng doanh thu của từng ngành nghề có thể sai. Hãy cho kế toán xem trước khi nộp thông báo, và cả khi đã nộp rồi.',
    pl: 'Pozycja tych faktur nadal pokazuje rabat, który w Frappe Books usunięto albo zastąpiono procentem. Suma każdej faktury i łączny przychód są tu prawidłowe, ale podział przychodu na rodzaje działalności może być błędny. Pokaż to księgowemu przed złożeniem zawiadomienia, a także jeśli jest już złożone.',
  },
};
export const TAX_CARD_LEFTOVER: HouseholdTaxCard = {
  ...TAX_CARD_OWN,
  tax: { ...own, notes: [...own.notes, LEFTOVER_SALES] },
};

export const TAX_CARD_VAT_CUT_DROPPED: HouseholdTaxCard = {
  ...TAX_CARD_VAT_CUT,
  tax: {
    ...own,
    vatCut: {
      ...TAX_CARD_VAT_CUT.tax!.vatCut!,
      full: own.totals.vat,
      cut: '0.00',
      net: own.totals.vat,
      lines: [],
      dropped: [cutLine('goods', '50000000.00', '40000000.00', '100000.00')],
    },
    notes: [...own.notes, ...CUT_DROPPED],
  },
};
