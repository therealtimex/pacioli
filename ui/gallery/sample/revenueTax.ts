import type { KindsOfYear, RevenueTaxView } from '../../src/lib/revenueTax';

/**
 * issue 116 (task vn12): a made-up micro-enterprise's VAT and CIT on
 * revenue, as the server answers for the company worked out by hand in
 * agent-tools/tests/testMicroRevenueTax116.spec.ts.
 */
const KIND_ROWS: KindsOfYear['kinds'] = [
  {
    kind: 'goods',
    words: {
      en: 'Selling goods',
      vi: 'Phân phối, cung cấp hàng hóa',
      pl: 'Sprzedaż towarów',
    },
    short: { en: 'Selling goods', vi: 'Bán hàng hóa', pl: 'Sprzedaż towarów' },
    examples: {
      en: 'Wholesale and retail of goods (not an agent’s commission)',
      vi: 'Bán buôn, bán lẻ hàng hóa (trừ hoa hồng đại lý)',
      pl: 'Hurt i detal towarów (bez prowizji agenta)',
    },
    vat: {
      percent: '1',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b1)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b1',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b1',
      },
      noFigure: null,
    },
    cit: {
      percent: '0.3',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(a)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm a',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. a',
      },
      noFigure: null,
    },
  },
  {
    kind: 'services',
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
    vat: {
      percent: '5',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b2)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
      },
      noFigure: null,
    },
    cit: {
      percent: '1.5',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(c)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
      },
      noFigure: null,
    },
  },
  {
    kind: 'leasing',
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
    vat: {
      percent: '5',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b2)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
      },
      noFigure: null,
    },
    cit: {
      percent: '4',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(c)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
      },
      noFigure: null,
    },
  },
  {
    kind: 'agents',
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
    vat: {
      percent: '5',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b2)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
      },
      noFigure: {
        en: 'Insurance and lottery agents selling at the price the principal sets charge no VAT on their commission (Decree 181/2025 Art. 9(1)(a)); a multi-level sales agent’s commission is a service at 5 %. Pacioli shows no VAT figure for this group until an accountant confirms how to split it.',
        vi: 'Đại lý bảo hiểm, đại lý xổ số bán đúng giá bên giao đại lý quy định không phải tính thuế GTGT trên hoa hồng (Nghị định 181/2025 Điều 9 khoản 1 điểm a); hoa hồng đại lý bán hàng đa cấp là dịch vụ, tỷ lệ 5%. Pacioli chưa đưa số thuế GTGT cho nhóm này cho đến khi kế toán xác nhận cách tách.',
        pl: 'Agenci ubezpieczeniowi i loteryjni sprzedający po cenie ustalonej przez zleceniodawcę nie naliczają VAT od prowizji (dekret 181/2025 art. 9 ust. 1 lit. a); prowizja agenta sprzedaży wielopoziomowej to usługa, 5%. Pacioli nie podaje kwoty VAT dla tej grupy, dopóki księgowy nie potwierdzi podziału.',
      },
    },
    cit: {
      percent: '4',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(c)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
      },
      noFigure: null,
    },
  },
  {
    kind: 'production',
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
    vat: {
      percent: '3',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b3)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b3',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b3',
      },
      noFigure: null,
    },
    cit: {
      percent: '1.2',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(b)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm b',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. b',
      },
      noFigure: null,
    },
  },
  {
    kind: 'digital',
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
    vat: {
      percent: '5',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b2)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
      },
      noFigure: null,
    },
    cit: {
      percent: '4',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(d)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm d',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. d',
      },
      noFigure: null,
    },
  },
  {
    kind: 'other',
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
    vat: {
      percent: '2',
      article: {
        en: 'Law 48/2024 Art. 12(2)(b4)',
        vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b4',
        pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b4',
      },
      noFigure: null,
    },
    cit: {
      percent: '0.5',
      article: {
        en: 'Decree 320/2025 Art. 12(4)(đ)',
        vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm đ',
        pl: 'dekret 320/2025 art. 12 ust. 4 lit. đ',
      },
      noFigure: null,
    },
  },
];

/** This year's lines, then last year's. */
export const KINDS_OF_YEARS: KindsOfYear[] = [
  {
    year: 2028,
    asOf: '2028-03-15',
    lines: [
      {
        businessLine: 'Cho thuê',
        revenueYearToDate: '0.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Đại lý vé số',
        revenueYearToDate: '0.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Làm đẹp',
        revenueYearToDate: '3000000.00',
        kind: 'other',
        lastYearKind: null,
      },
      {
        businessLine: 'Ngành mới',
        revenueYearToDate: '-700000.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Quán ăn',
        revenueYearToDate: '0.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Rau củ',
        revenueYearToDate: '0.00',
        kind: 'goods',
        lastYearKind: null,
      },
      {
        businessLine: 'Ứng dụng',
        revenueYearToDate: '0.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Việc khác',
        revenueYearToDate: '0.00',
        kind: null,
        lastYearKind: null,
      },
    ],
    lastYear: null,
    noLineRevenue: null,
    kinds: KIND_ROWS,
    setBy: {
      approverId: 'Chủ DN Mẫu',
      reason: 'lựa chọn của chủ',
      actionId: 'APA-0003',
    },
  },
  {
    year: 2027,
    asOf: '2027-12-31',
    lines: [
      {
        businessLine: 'Cho thuê',
        revenueYearToDate: '10000000.00',
        kind: 'leasing',
        lastYearKind: null,
      },
      {
        businessLine: 'Đại lý vé số',
        revenueYearToDate: '8000000.00',
        kind: 'agents',
        lastYearKind: null,
      },
      {
        businessLine: 'Làm đẹp',
        revenueYearToDate: '22000000.00',
        kind: 'services',
        lastYearKind: null,
      },
      {
        businessLine: 'Ngành mới',
        revenueYearToDate: '3700000.00',
        kind: null,
        lastYearKind: null,
      },
      {
        businessLine: 'Quán ăn',
        revenueYearToDate: '50000000.00',
        kind: 'production',
        lastYearKind: null,
      },
      {
        businessLine: 'Rau củ',
        revenueYearToDate: '100000000.00',
        kind: 'goods',
        lastYearKind: null,
      },
      {
        businessLine: 'Ứng dụng',
        revenueYearToDate: '6000000.00',
        kind: 'digital',
        lastYearKind: null,
      },
      {
        businessLine: 'Việc khác',
        revenueYearToDate: '4000000.00',
        kind: 'other',
        lastYearKind: null,
      },
    ],
    lastYear: null,
    noLineRevenue: '1000000.00',
    kinds: KIND_ROWS,
    setBy: {
      approverId: 'Chủ DN Mẫu',
      reason: 'lựa chọn của chủ',
      actionId: 'APA-0001',
    },
  },
];

/** Last year's fourth quarter, whole: every kind, and revenue still to sort. */
export const REVENUE_TAX_Q4: RevenueTaxView = {
  quarter: '2027-Q4',
  from: '2027-10-01',
  to: '2027-12-31',
  wholeQuarter: true,
  askedIgnored: null,
  quarters: [
    { quarter: '2028-Q1', from: '2028-01-01', to: '2028-03-31' },
    { quarter: '2027-Q4', from: '2027-10-01', to: '2027-12-31' },
    { quarter: '2027-Q3', from: '2027-07-01', to: '2027-09-30' },
    { quarter: '2027-Q2', from: '2027-04-01', to: '2027-06-30' },
    { quarter: '2027-Q1', from: '2027-01-01', to: '2027-03-31' },
  ],
  fromDate: '2027-10-01',
  toDate: '2027-12-31',
  preview: {
    en: 'A preview from your books. Nothing is posted or filed.',
    vi: 'Số liệu xem trước từ sổ kế toán. Pacioli không ghi sổ và không nộp tờ khai.',
    pl: 'Podgląd z Twoich ksiąg. Nic nie jest księgowane ani składane.',
  },
  spans: [
    {
      fromDate: '2027-10-01',
      toDate: '2027-12-31',
      group: 1,
      missing: null,
      vatOnRevenue: true,
      citOnRevenue: true,
      tax: {
        fromDate: '2027-10-01',
        toDate: '2027-12-31',
        kinds: [
          {
            kind: 'goods',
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
            businessLines: ['Rau củ'],
            revenue: '100000000.00',
            vat: {
              percent: '1',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b1)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b1',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b1',
              },
              noFigure: null,
              amount: '1000000.00',
            },
            cit: {
              percent: '0.3',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(a)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm a',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. a',
              },
              noFigure: null,
              amount: '300000.00',
            },
          },
          {
            kind: 'services',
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
            businessLines: ['Làm đẹp'],
            revenue: '22000000.00',
            vat: {
              percent: '5',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b2)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
              },
              noFigure: null,
              amount: '1100000.00',
            },
            cit: {
              percent: '1.5',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(c)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
              },
              noFigure: null,
              amount: '330000.00',
            },
          },
          {
            kind: 'leasing',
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
            businessLines: ['Cho thuê'],
            revenue: '10000000.00',
            vat: {
              percent: '5',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b2)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
              },
              noFigure: null,
              amount: '500000.00',
            },
            cit: {
              percent: '4',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(c)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
              },
              noFigure: null,
              amount: '400000.00',
            },
          },
          {
            kind: 'agents',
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
            businessLines: ['Đại lý vé số'],
            revenue: '8000000.00',
            vat: {
              percent: '5',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b2)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
              },
              noFigure: {
                en: 'Insurance and lottery agents selling at the price the principal sets charge no VAT on their commission (Decree 181/2025 Art. 9(1)(a)); a multi-level sales agent’s commission is a service at 5 %. Pacioli shows no VAT figure for this group until an accountant confirms how to split it.',
                vi: 'Đại lý bảo hiểm, đại lý xổ số bán đúng giá bên giao đại lý quy định không phải tính thuế GTGT trên hoa hồng (Nghị định 181/2025 Điều 9 khoản 1 điểm a); hoa hồng đại lý bán hàng đa cấp là dịch vụ, tỷ lệ 5%. Pacioli chưa đưa số thuế GTGT cho nhóm này cho đến khi kế toán xác nhận cách tách.',
                pl: 'Agenci ubezpieczeniowi i loteryjni sprzedający po cenie ustalonej przez zleceniodawcę nie naliczają VAT od prowizji (dekret 181/2025 art. 9 ust. 1 lit. a); prowizja agenta sprzedaży wielopoziomowej to usługa, 5%. Pacioli nie podaje kwoty VAT dla tej grupy, dopóki księgowy nie potwierdzi podziału.',
              },
              amount: null,
            },
            cit: {
              percent: '4',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(c)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
              },
              noFigure: null,
              amount: '320000.00',
            },
          },
          {
            kind: 'production',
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
            businessLines: ['Quán ăn'],
            revenue: '50000000.00',
            vat: {
              percent: '3',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b3)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b3',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b3',
              },
              noFigure: null,
              amount: '1500000.00',
            },
            cit: {
              percent: '1.2',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(b)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm b',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. b',
              },
              noFigure: null,
              amount: '600000.00',
            },
          },
          {
            kind: 'digital',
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
            businessLines: ['Ứng dụng'],
            revenue: '6000000.00',
            vat: {
              percent: '5',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b2)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
              },
              noFigure: null,
              amount: '300000.00',
            },
            cit: {
              percent: '4',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(d)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm d',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. d',
              },
              noFigure: null,
              amount: '240000.00',
            },
          },
          {
            kind: 'other',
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
            businessLines: ['Việc khác'],
            revenue: '4000000.00',
            vat: {
              percent: '2',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b4)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b4',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b4',
              },
              noFigure: null,
              amount: '80000.00',
            },
            cit: {
              percent: '0.5',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(đ)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm đ',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. đ',
              },
              noFigure: null,
              amount: '20000.00',
            },
          },
        ],
        toSort: [
          { line: 'Ngành mới', year: 2027, revenue: '3700000.00' },
          { line: null, year: 2027, revenue: '1000000.00' },
        ],
        totals: {
          revenue: '204700000.00',
          vat: '4480000.00',
          cit: '2210000.00',
          vatComplete: false,
          citComplete: false,
        },
      },
      financialIncome: null,
      notes: {
        vatCondition: {
          en: 'VAT on revenue is for a company with less than 1 billion đồng of revenue a year that hasn’t chosen the deduction method, and for some others (Law 48/2024 Art. 12(2)(a)).',
          vi: 'Thuế GTGT tính trực tiếp trên doanh thu dành cho doanh nghiệp có doanh thu năm dưới 1 tỷ đồng không chọn phương pháp khấu trừ, và một số trường hợp khác (Luật 48/2024 Điều 12 khoản 2 điểm a).',
          pl: 'VAT od przychodu jest dla firmy z przychodem poniżej 1 mld đồng rocznie, która nie wybrała metody odliczenia, i dla niektórych innych (ustawa 48/2024 art. 12 ust. 2 lit. a).',
        },
        citConditions: {
          en: 'CIT on revenue is for a company with at most 3 billion đồng of total revenue last year that can’t determine its costs and income (Decree 320/2025 Art. 12(4)). Pacioli doesn’t check either: you are the one who knows.',
          vi: 'Thuế TNDN theo tỷ lệ % trên doanh thu dành cho doanh nghiệp có tổng doanh thu năm trước không quá 3 tỷ đồng và không xác định được chi phí, thu nhập (Nghị định 320/2025 Điều 12 khoản 4). Pacioli không kiểm tra hai điều này: chỉ doanh nghiệp biết.',
          pl: 'CIT od przychodu jest dla firmy, której łączny przychód w zeszłym roku nie przekroczył 3 mld đồng i która nie potrafi ustalić kosztów i dochodu (dekret 320/2025 art. 12 ust. 4). Pacioli tego nie sprawdza: wie to tylko firma.',
        },
        citExempt: {
          en: 'A company whose total revenue last year was at most 1 billion đồng may be exempt from CIT, unless it belongs to or is linked with a company that isn’t (Decree 141/2026 Art. 2). The figure here doesn’t take that off.',
          vi: 'Doanh nghiệp có tổng doanh thu năm trước không quá 1 tỷ đồng có thể được miễn thuế TNDN, trừ khi là công ty con hoặc có quan hệ liên kết với doanh nghiệp không được miễn (Nghị định 141/2026 Điều 2). Số thuế ở đây chưa trừ phần này.',
          pl: 'Firma, której łączny przychód w zeszłym roku nie przekroczył 1 mld đồng, może być zwolniona z CIT, chyba że należy do firmy niezwolnionej lub jest z nią powiązana (dekret 141/2026 art. 2). Kwota tutaj tego nie uwzględnia.',
        },
      },
    },
  ],
  kinds: KINDS_OF_YEARS,
};

/** This quarter, to today: tax group 1, then 3, then 4. */
export const REVENUE_TAX_GROUPS: RevenueTaxView = {
  quarter: '2028-Q1',
  from: '2028-01-01',
  to: '2028-03-15',
  wholeQuarter: false,
  askedIgnored: null,
  quarters: [
    { quarter: '2028-Q1', from: '2028-01-01', to: '2028-03-31' },
    { quarter: '2027-Q4', from: '2027-10-01', to: '2027-12-31' },
    { quarter: '2027-Q3', from: '2027-07-01', to: '2027-09-30' },
    { quarter: '2027-Q2', from: '2027-04-01', to: '2027-06-30' },
    { quarter: '2027-Q1', from: '2027-01-01', to: '2027-03-31' },
  ],
  fromDate: '2028-01-01',
  toDate: '2028-03-15',
  preview: {
    en: 'A preview from your books. Nothing is posted or filed.',
    vi: 'Số liệu xem trước từ sổ kế toán. Pacioli không ghi sổ và không nộp tờ khai.',
    pl: 'Podgląd z Twoich ksiąg. Nic nie jest księgowane ani składane.',
  },
  spans: [
    {
      fromDate: '2028-01-01',
      toDate: '2028-01-31',
      group: 1,
      missing: null,
      vatOnRevenue: true,
      citOnRevenue: true,
      tax: {
        fromDate: '2028-01-01',
        toDate: '2028-01-31',
        kinds: [
          {
            kind: 'services',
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
            businessLines: ['Làm đẹp'],
            revenue: '-2000000.00',
            vat: {
              percent: '5',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b2)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b2',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b2',
              },
              noFigure: null,
              amount: '-100000.00',
            },
            cit: {
              percent: '1.5',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(c)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm c',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. c',
              },
              noFigure: null,
              amount: '-30000.00',
            },
          },
          {
            kind: 'other',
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
            businessLines: ['Làm đẹp'],
            revenue: '5000000.00',
            vat: {
              percent: '2',
              article: {
                en: 'Law 48/2024 Art. 12(2)(b4)',
                vi: 'Luật 48/2024 Điều 12 khoản 2 điểm b4',
                pl: 'ustawa 48/2024 art. 12 ust. 2 lit. b4',
              },
              noFigure: null,
              amount: '100000.00',
            },
            cit: {
              percent: '0.5',
              article: {
                en: 'Decree 320/2025 Art. 12(4)(đ)',
                vi: 'Nghị định 320/2025 Điều 12 khoản 4 điểm đ',
                pl: 'dekret 320/2025 art. 12 ust. 4 lit. đ',
              },
              noFigure: null,
              amount: '25000.00',
            },
          },
        ],
        toSort: [],
        totals: {
          revenue: '3000000.00',
          vat: '0.00',
          cit: '-5000.00',
          vatComplete: true,
          citComplete: true,
        },
      },
      financialIncome: null,
      notes: {
        vatCondition: {
          en: 'VAT on revenue is for a company with less than 1 billion đồng of revenue a year that hasn’t chosen the deduction method, and for some others (Law 48/2024 Art. 12(2)(a)).',
          vi: 'Thuế GTGT tính trực tiếp trên doanh thu dành cho doanh nghiệp có doanh thu năm dưới 1 tỷ đồng không chọn phương pháp khấu trừ, và một số trường hợp khác (Luật 48/2024 Điều 12 khoản 2 điểm a).',
          pl: 'VAT od przychodu jest dla firmy z przychodem poniżej 1 mld đồng rocznie, która nie wybrała metody odliczenia, i dla niektórych innych (ustawa 48/2024 art. 12 ust. 2 lit. a).',
        },
        citConditions: {
          en: 'CIT on revenue is for a company with at most 3 billion đồng of total revenue last year that can’t determine its costs and income (Decree 320/2025 Art. 12(4)). Pacioli doesn’t check either: you are the one who knows.',
          vi: 'Thuế TNDN theo tỷ lệ % trên doanh thu dành cho doanh nghiệp có tổng doanh thu năm trước không quá 3 tỷ đồng và không xác định được chi phí, thu nhập (Nghị định 320/2025 Điều 12 khoản 4). Pacioli không kiểm tra hai điều này: chỉ doanh nghiệp biết.',
          pl: 'CIT od przychodu jest dla firmy, której łączny przychód w zeszłym roku nie przekroczył 3 mld đồng i która nie potrafi ustalić kosztów i dochodu (dekret 320/2025 art. 12 ust. 4). Pacioli tego nie sprawdza: wie to tylko firma.',
        },
        citExempt: {
          en: 'A company whose total revenue last year was at most 1 billion đồng may be exempt from CIT, unless it belongs to or is linked with a company that isn’t (Decree 141/2026 Art. 2). The figure here doesn’t take that off.',
          vi: 'Doanh nghiệp có tổng doanh thu năm trước không quá 1 tỷ đồng có thể được miễn thuế TNDN, trừ khi là công ty con hoặc có quan hệ liên kết với doanh nghiệp không được miễn (Nghị định 141/2026 Điều 2). Số thuế ở đây chưa trừ phần này.',
          pl: 'Firma, której łączny przychód w zeszłym roku nie przekroczył 1 mld đồng, może być zwolniona z CIT, chyba że należy do firmy niezwolnionej lub jest z nią powiązana (dekret 141/2026 art. 2). Kwota tutaj tego nie uwzględnia.',
        },
      },
    },
    {
      fromDate: '2028-02-01',
      toDate: '2028-02-29',
      group: 3,
      missing: null,
      vatOnRevenue: false,
      citOnRevenue: true,
      tax: {
        fromDate: '2028-02-01',
        toDate: '2028-02-29',
        kinds: [],
        toSort: [{ line: 'Ngành mới', year: 2027, revenue: '-700000.00' }],
        totals: {
          revenue: '-700000.00',
          vat: '0.00',
          cit: '0.00',
          vatComplete: false,
          citComplete: false,
        },
      },
      financialIncome: '90000.00',
      notes: {
        citConditions: {
          en: 'CIT on revenue is for a company with at most 3 billion đồng of total revenue last year that can’t determine its costs and income (Decree 320/2025 Art. 12(4)). Pacioli doesn’t check either: you are the one who knows.',
          vi: 'Thuế TNDN theo tỷ lệ % trên doanh thu dành cho doanh nghiệp có tổng doanh thu năm trước không quá 3 tỷ đồng và không xác định được chi phí, thu nhập (Nghị định 320/2025 Điều 12 khoản 4). Pacioli không kiểm tra hai điều này: chỉ doanh nghiệp biết.',
          pl: 'CIT od przychodu jest dla firmy, której łączny przychód w zeszłym roku nie przekroczył 3 mld đồng i która nie potrafi ustalić kosztów i dochodu (dekret 320/2025 art. 12 ust. 4). Pacioli tego nie sprawdza: wie to tylko firma.',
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
      },
    },
    {
      fromDate: '2028-03-01',
      toDate: '2028-03-15',
      group: 4,
      missing: null,
      vatOnRevenue: false,
      citOnRevenue: false,
      tax: null,
      financialIncome: null,
      notes: {
        noGroup: {
          en: 'In tax group 4, VAT is by deduction and CIT is on taxable income, so neither is worked out from revenue.',
          vi: 'Ở nhóm 4, thuế GTGT tính theo phương pháp khấu trừ và thuế TNDN tính trên thu nhập tính thuế, nên không tính thuế trên doanh thu.',
          pl: 'W grupie 4 VAT jest metodą odliczenia, a CIT od dochodu, więc nic nie jest liczone od przychodu.',
        },
      },
    },
  ],
  kinds: KINDS_OF_YEARS,
};
