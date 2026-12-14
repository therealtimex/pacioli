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
  TaxSetupView,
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
      en: 'VAT for insurance and lottery agents isn’t confirmed (their commission may be outside VAT): no figure.',
      vi: 'Thuế GTGT của đại lý bảo hiểm, xổ số chưa được xác nhận (hoa hồng có thể không chịu thuế GTGT): chưa có số.',
      pl: 'VAT agentów ubezpieczeniowych i loteryjnych niepotwierdzony (prowizja może być poza VAT): brak kwoty.',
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
      en: 'You haven’t chosen how to spread the 1 billion allowance, so Pacioli puts it on your highest PIT rate first, the lowest tax (Decree 68/2026 Art. 4(3)). This is Pacioli’s default: choose your own spread on the Household page (the owner only).',
      vi: 'Bạn chưa chọn cách phân bổ mức trừ 01 tỷ, nên Pacioli trừ vào nhóm có thuế suất TNCN cao nhất trước, là phương án có lợi nhất (Nghị định 68/2026 Điều 4 khoản 3). Đây là cách mặc định của Pacioli: chủ hộ có thể tự chọn ở trang Hộ kinh doanh.',
      pl: 'Nie wybrano podziału odliczenia 1 mld, więc Pacioli odlicza je najpierw od najwyższej stawki PIT, co daje najniższy podatek (dekret 68/2026 art. 4 ust. 3). To domyślny podział Pacioli: właściciel wybierze własny na stronie gospodarstwa.',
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
      en: 'The year’s revenue is over 3 billion đồng: from next year, PIT must be on taxable income, not on revenue (Decree 68/2026 Art. 4(5)(d)).',
      vi: 'Doanh thu năm vượt 03 tỷ đồng: từ năm sau phải nộp thuế TNCN theo thu nhập tính thuế, không theo doanh thu (Nghị định 68/2026 Điều 4 khoản 5 điểm d).',
      pl: 'Przychód roczny przekracza 3 mld đồng: od przyszłego roku PIT od dochodu, nie od przychodu (dekret 68/2026 art. 4 ust. 5 lit. d).',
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
    notes: [NOTES.catchUp, NOTES.defaultSpread],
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
    notes: [NOTES.chosenSpread],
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

/** VAT as a % of revenue, PIT on taxable income: VAT only. */
export const TAX_CARD_INCOME: HouseholdTaxCard = {
  ...TAX_CARD_CROSSING,
  tax: tax({
    status: 'taxableIncome',
    pitMethod: 'taxableIncome',
    groups: [
      row(
        'goods',
        ['Bán tạp hóa'],
        '450000000.00',
        '900000000.00',
        '0.00',
        '9000000.00',
        null
      ),
      row(
        'production',
        ['Quán ăn'],
        '200000000.00',
        '400000000.00',
        '0.00',
        '12000000.00',
        null
      ),
    ],
    vatSpan: { from: '2026-01-01', to: '2026-09-30' },
    flags: { under: false, catchUp: true, backUnder: false, overLimit: false },
    totals: { vat: '21000000.00', pit: null, complete: true },
    notes: [NOTES.catchUp, NOTES.pitOnIncome],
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
    flags: { under: false, catchUp: false, backUnder: false, overLimit: true },
    totals: { vat: '0.00', pit: '60000000.00', complete: false },
    allowance: {
      amount: '1000000000.00',
      mode: 'lowestTax',
      chosen: true,
      used: [{ group: 'agents', amount: '1000000000.00' }],
    },
    notes: [NOTES.overLimit],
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

/** 2027 Q1: a year the rate table lacks. */
export const TAX_CARD_REFUSED: HouseholdTaxCard = {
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
      inTable: false,
    },
  ],
  tax: null,
  refused: {
    reason: 'YEAR_NOT_IN_TABLE',
    year: 2027,
    words: {
      en: '2027 isn’t in Pacioli’s household tax table, which covers 2026 only. Nothing was worked out.',
      vi: 'Năm 2027 không có trong bảng thuế suất hộ kinh doanh của Pacioli (chỉ có năm 2026). Chưa tính thuế.',
      pl: 'Roku 2027 nie ma w tabeli stawek Pacioli dla gospodarstw (tylko 2026). Nic nie policzono.',
    },
  },
  setup: null,
};
