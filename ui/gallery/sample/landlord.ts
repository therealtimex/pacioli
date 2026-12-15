/**
 * issue 139 (task hh5): the Landlord page's view (GET /api/view/landlord),
 * as the server gives it for a made-up landlord (Nhà Cho Thuê Mẫu: three
 * properties, two own leases and one a tenant files for; shared rule 9),
 * copied from agent-tools/tests/testLandlord139.spec.ts's company: before
 * the owner chooses (LANDLORD_DEFAULT) and after choosing once a year with
 * their own spread (LANDLORD_CHOSEN). Words and figures are the server's.
 */
import type { LandlordView } from '../../src/lib/landlord';

export const LANDLORD_DEFAULT = {
  year: 2026,
  today: '2026-10-15',
  properties: [
    {
      name: 'Căn Hộ Thử',
      address: '2 Phố Mẫu, tầng 3',
      ward: 'Phường Mẫu Hai',
      province: 'Hà Nội',
      countryCode: 'vn',
      propertyType: 'apartment',
      ownerShare: 50,
      disabled: false,
    },
    {
      name: 'Mặt Bằng Thử',
      address: '3 Đường Mẫu',
      ward: 'Phường Mẫu Một',
      province: 'Thành phố Hồ Chí Minh',
      countryCode: 'vn',
      propertyType: 'commercial',
      ownerShare: 100,
      disabled: false,
    },
    {
      name: 'Nhà Phố Thử',
      address: '1 Đường Mẫu',
      ward: 'Phường Mẫu Một',
      province: 'Thành phố Hồ Chí Minh',
      countryCode: 'vn',
      propertyType: 'house',
      ownerShare: 100,
      disabled: false,
    },
  ],
  leases: [
    {
      name: '000000001',
      property: 'Nhà Phố Thử',
      tenant: 'Chị Thuê Thử',
      tenantKind: 'individual',
      fromDate: '2025-07-01',
      toDate: '2027-06-30',
      rent: '40000000.00',
      rentEvery: 1,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: false,
      contractAllowance: null,
      deposit: '80000000.00',
      compensation: [
        {
          date: '2026-09-15',
          amount: '20000000.00',
          note: 'phạt chậm trả',
        },
      ],
      contractValueUsed: '960000000.00',
      severalYears: false,
    },
    {
      name: '000000002',
      property: 'Căn Hộ Thử',
      tenant: 'Công Ty Thuê Thử',
      tenantKind: 'organization',
      fromDate: '2026-01-01',
      toDate: '2027-12-31',
      rent: '730000000.00',
      rentEvery: 24,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: false,
      contractAllowance: null,
      deposit: null,
      compensation: [],
      contractValueUsed: '730000000.00',
      severalYears: true,
    },
    {
      name: '000000003',
      property: 'Mặt Bằng Thử',
      tenant: 'Công Ty Thuê Hộ Thử',
      tenantKind: 'organization',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      rent: '50000000.00',
      rentEvery: 1,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: true,
      contractAllowance: '600000000.00',
      deposit: null,
      compensation: [],
      contractValueUsed: '600000000.00',
      severalYears: false,
    },
  ],
  figures: {
    year: {
      year: 2026,
      period: 'year',
      span: {
        from: '2026-01-01',
        to: '2026-12-31',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'twice',
        chosen: false,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '0.00',
      },
      lines: {
        '10': '662500000.00',
        '11': '400000000.00',
        '12': '33125000.00',
        '13': '13125000.00',
        '14': '20000000.00',
        '15': '1000000.00',
        '16': '14125000.00',
        '17': '0.00',
        '18': '14125000.00',
        '19': '47250000.00',
      },
      appendix: {
        rows: [
          {
            '10': '309500000.00',
            '11': '20000000.00',
            '12': '24000000.00',
            '13': '9525000.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '480000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '90500000.00',
            '11': '0.00',
            '12': '9125000.00',
            '13': '4600000.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '182500000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '662500000.00',
          '16': '400000000.00',
          '17': '20000000.00',
          '18': '33125000.00',
          '19': '14125000.00',
          '20': '0.00',
          '21': '33125000.00',
          '22': '14125000.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '9125000.00',
          pit: '4600000.00',
          total: '13725000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '24000000.00',
          pit: '9525000.00',
          total: '33525000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '600000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2027-01-31',
        words: {
          en: 'Due by 31/01/2027: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/01/2027: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/01/2027: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultFiling',
          words: {
            en: 'You haven’t said whether you file once or twice a year, so Pacioli shows two returns (by 31 July and by 31 January), the earlier due date. Choose on the Landlord page.',
            vi: 'Bạn chưa chọn khai một lần hay hai lần trong năm, nên Pacioli hiển thị hai lần (hạn 31/7 và 31/1), theo hạn sớm hơn. Bạn có thể chọn ở trang Cho thuê bất động sản.',
            pl: 'Nie wybrano, czy rozliczasz się raz czy dwa razy w roku, więc Pacioli pokazuje dwa zeznania (do 31 lipca i do 31 stycznia), z wcześniejszym terminem. Wybierz na stronie Wynajem.',
          },
        },
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
    H1: {
      year: 2026,
      period: 'H1',
      span: {
        from: '2026-01-01',
        to: '2026-06-30',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'twice',
        chosen: false,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '69500000.00',
      },
      lines: {
        '10': '330500000.00',
        '11': '330500000.00',
        '12': '16525000.00',
        '13': '0.00',
        '14': '0.00',
        '15': '0.00',
        '16': '0.00',
        '17': '0.00',
        '18': '0.00',
        '19': '16525000.00',
      },
      appendix: {
        rows: [
          {
            '10': '240000000.00',
            '11': '0.00',
            '12': '12000000.00',
            '13': '0.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '240000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '90500000.00',
            '11': '0.00',
            '12': '4525000.00',
            '13': '0.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '90500000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '330500000.00',
          '16': '330500000.00',
          '17': '0.00',
          '18': '16525000.00',
          '19': '0.00',
          '20': '0.00',
          '21': '16525000.00',
          '22': '0.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '4525000.00',
          pit: '0.00',
          total: '4525000.00',
          due: '2026-07-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '12000000.00',
          pit: '0.00',
          total: '12000000.00',
          due: '2026-07-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '300000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2026-07-31',
        words: {
          en: 'Due by 31/07/2026: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/07/2026: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/07/2026: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultFiling',
          words: {
            en: 'You haven’t said whether you file once or twice a year, so Pacioli shows two returns (by 31 July and by 31 January), the earlier due date. Choose on the Landlord page.',
            vi: 'Bạn chưa chọn khai một lần hay hai lần trong năm, nên Pacioli hiển thị hai lần (hạn 31/7 và 31/1), theo hạn sớm hơn. Bạn có thể chọn ở trang Cho thuê bất động sản.',
            pl: 'Nie wybrano, czy rozliczasz się raz czy dwa razy w roku, więc Pacioli pokazuje dwa zeznania (do 31 lipca i do 31 stycznia), z wcześniejszym terminem. Wybierz na stronie Wynajem.',
          },
        },
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'carried',
          words: {
            en: 'Still to deduct in the next period: 69500000.00 đồng (01/BĐS, the line under B).',
            vi: 'Người nộp thuế còn được tiếp tục trừ 69500000.00 đồng vào doanh thu tính thuế TNCN của kỳ tiếp theo.',
            pl: 'Do odliczenia w następnym okresie: 69500000.00 đồng (01/BĐS, wiersz pod częścią B).',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
    H2: {
      year: 2026,
      period: 'H2',
      span: {
        from: '2026-07-01',
        to: '2026-12-31',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'twice',
        chosen: false,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '0.00',
      },
      lines: {
        '10': '332000000.00',
        '11': '69500000.00',
        '12': '16600000.00',
        '13': '13125000.00',
        '14': '20000000.00',
        '15': '1000000.00',
        '16': '14125000.00',
        '17': '0.00',
        '18': '14125000.00',
        '19': '30725000.00',
      },
      appendix: {
        rows: [
          {
            '10': '69500000.00',
            '11': '20000000.00',
            '12': '12000000.00',
            '13': '9525000.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '240000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '0.00',
            '11': '0.00',
            '12': '4600000.00',
            '13': '4600000.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '92000000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '332000000.00',
          '16': '69500000.00',
          '17': '20000000.00',
          '18': '16600000.00',
          '19': '14125000.00',
          '20': '0.00',
          '21': '16600000.00',
          '22': '14125000.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '4600000.00',
          pit: '4600000.00',
          total: '9200000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '12000000.00',
          pit: '9525000.00',
          total: '21525000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '300000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2027-01-31',
        words: {
          en: 'Due by 31/01/2027: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/01/2027: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/01/2027: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultFiling',
          words: {
            en: 'You haven’t said whether you file once or twice a year, so Pacioli shows two returns (by 31 July and by 31 January), the earlier due date. Choose on the Landlord page.',
            vi: 'Bạn chưa chọn khai một lần hay hai lần trong năm, nên Pacioli hiển thị hai lần (hạn 31/7 và 31/1), theo hạn sớm hơn. Bạn có thể chọn ở trang Cho thuê bất động sản.',
            pl: 'Nie wybrano, czy rozliczasz się raz czy dwa razy w roku, więc Pacioli pokazuje dwa zeznania (do 31 lipca i do 31 stycznia), z wcześniejszym terminem. Wybierz na stronie Wynajem.',
          },
        },
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
  },
  refusal: null,
  setup: {
    year: 2026,
    inTable: true,
    setup: null,
  },
} as unknown as LandlordView;

export const LANDLORD_CHOSEN = {
  year: 2026,
  today: '2026-10-15',
  properties: [
    {
      name: 'Căn Hộ Thử',
      address: '2 Phố Mẫu, tầng 3',
      ward: 'Phường Mẫu Hai',
      province: 'Hà Nội',
      countryCode: 'vn',
      propertyType: 'apartment',
      ownerShare: 50,
      disabled: false,
    },
    {
      name: 'Mặt Bằng Thử',
      address: '3 Đường Mẫu',
      ward: 'Phường Mẫu Một',
      province: 'Thành phố Hồ Chí Minh',
      countryCode: 'vn',
      propertyType: 'commercial',
      ownerShare: 100,
      disabled: false,
    },
    {
      name: 'Nhà Phố Thử',
      address: '1 Đường Mẫu',
      ward: 'Phường Mẫu Một',
      province: 'Thành phố Hồ Chí Minh',
      countryCode: 'vn',
      propertyType: 'house',
      ownerShare: 100,
      disabled: false,
    },
  ],
  leases: [
    {
      name: '000000001',
      property: 'Nhà Phố Thử',
      tenant: 'Chị Thuê Thử',
      tenantKind: 'individual',
      fromDate: '2025-07-01',
      toDate: '2027-06-30',
      rent: '40000000.00',
      rentEvery: 1,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: false,
      contractAllowance: null,
      deposit: '80000000.00',
      compensation: [
        {
          date: '2026-09-15',
          amount: '20000000.00',
          note: 'phạt chậm trả',
        },
      ],
      contractValueUsed: '960000000.00',
      severalYears: false,
    },
    {
      name: '000000002',
      property: 'Căn Hộ Thử',
      tenant: 'Công Ty Thuê Thử',
      tenantKind: 'organization',
      fromDate: '2026-01-01',
      toDate: '2027-12-31',
      rent: '730000000.00',
      rentEvery: 24,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: false,
      contractAllowance: null,
      deposit: null,
      compensation: [],
      contractValueUsed: '730000000.00',
      severalYears: true,
    },
    {
      name: '000000003',
      property: 'Mặt Bằng Thử',
      tenant: 'Công Ty Thuê Hộ Thử',
      tenantKind: 'organization',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      rent: '50000000.00',
      rentEvery: 1,
      spreadPrepaid: true,
      contractValue: null,
      tenantFiles: true,
      contractAllowance: '600000000.00',
      deposit: null,
      compensation: [],
      contractValueUsed: '600000000.00',
      severalYears: false,
    },
  ],
  figures: {
    year: {
      year: 2026,
      period: 'year',
      span: {
        from: '2026-01-01',
        to: '2026-12-31',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'once',
        chosen: true,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '0.00',
      },
      lines: {
        '10': '662500000.00',
        '11': '400000000.00',
        '12': '33125000.00',
        '13': '13125000.00',
        '14': '20000000.00',
        '15': '1000000.00',
        '16': '14125000.00',
        '17': '0.00',
        '18': '14125000.00',
        '19': '47250000.00',
      },
      appendix: {
        rows: [
          {
            '10': '309500000.00',
            '11': '20000000.00',
            '12': '24000000.00',
            '13': '9525000.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '480000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '90500000.00',
            '11': '0.00',
            '12': '9125000.00',
            '13': '4600000.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '182500000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '662500000.00',
          '16': '400000000.00',
          '17': '20000000.00',
          '18': '33125000.00',
          '19': '14125000.00',
          '20': '0.00',
          '21': '33125000.00',
          '22': '14125000.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '9125000.00',
          pit: '4600000.00',
          total: '13725000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '24000000.00',
          pit: '9525000.00',
          total: '33525000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '600000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2027-01-31',
        words: {
          en: 'Due by 31/01/2027: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/01/2027: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/01/2027: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
    H1: {
      year: 2026,
      period: 'H1',
      span: {
        from: '2026-01-01',
        to: '2026-06-30',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'once',
        chosen: true,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '69500000.00',
      },
      lines: {
        '10': '330500000.00',
        '11': '330500000.00',
        '12': '16525000.00',
        '13': '0.00',
        '14': '0.00',
        '15': '0.00',
        '16': '0.00',
        '17': '0.00',
        '18': '0.00',
        '19': '16525000.00',
      },
      appendix: {
        rows: [
          {
            '10': '240000000.00',
            '11': '0.00',
            '12': '12000000.00',
            '13': '0.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '240000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '90500000.00',
            '11': '0.00',
            '12': '4525000.00',
            '13': '0.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '90500000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '330500000.00',
          '16': '330500000.00',
          '17': '0.00',
          '18': '16525000.00',
          '19': '0.00',
          '20': '0.00',
          '21': '16525000.00',
          '22': '0.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '4525000.00',
          pit: '0.00',
          total: '4525000.00',
          due: '2026-07-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '12000000.00',
          pit: '0.00',
          total: '12000000.00',
          due: '2026-07-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '300000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2026-07-31',
        words: {
          en: 'Due by 31/07/2026: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/07/2026: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/07/2026: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'carried',
          words: {
            en: 'Still to deduct in the next period: 69500000.00 đồng (01/BĐS, the line under B).',
            vi: 'Người nộp thuế còn được tiếp tục trừ 69500000.00 đồng vào doanh thu tính thuế TNCN của kỳ tiếp theo.',
            pl: 'Do odliczenia w następnym okresie: 69500000.00 đồng (01/BĐS, wiersz pod częścią B).',
          },
        },
        {
          key: 'onceAYear',
          words: {
            en: 'You file once a year, by 31/01/2027: this half-year is shown for reference only.',
            vi: 'Bạn khai một lần theo năm, hạn 31/01/2027: số liệu nửa năm này chỉ để tham khảo.',
            pl: 'Rozliczasz się raz w roku, do 31/01/2027: to półrocze pokazano tylko poglądowo.',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
    H2: {
      year: 2026,
      period: 'H2',
      span: {
        from: '2026-07-01',
        to: '2026-12-31',
      },
      box: 'over',
      yearRevenue: '1282500000.00',
      threshold: {
        amount: '1000000000.00',
        basis:
          'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
      },
      over: true,
      filing: {
        value: 'once',
        chosen: true,
      },
      allowance: {
        chosen: false,
        mode: 'byStartDate',
        limit: '1000000000.00',
        tenantContracts: '600000000.00',
        pool: '400000000.00',
        carriedToNext: '0.00',
      },
      lines: {
        '10': '332000000.00',
        '11': '69500000.00',
        '12': '16600000.00',
        '13': '13125000.00',
        '14': '20000000.00',
        '15': '1000000.00',
        '16': '14125000.00',
        '17': '0.00',
        '18': '14125000.00',
        '19': '30725000.00',
      },
      appendix: {
        rows: [
          {
            '10': '69500000.00',
            '11': '20000000.00',
            '12': '12000000.00',
            '13': '9525000.00',
            no: 1,
            lease: '000000001',
            tenant: 'Chị Thuê Thử',
            property: 'Nhà Phố Thử',
            '04': '1 Đường Mẫu',
            '05': 'Phường Mẫu Một',
            '06': 'Thành phố Hồ Chí Minh',
            '07': '960000000.00',
            '08': {
              from: '2025-07-01',
              to: '2027-06-30',
            },
            '09': '240000000.00',
            ownerShare: 100,
            severalYears: null,
          },
          {
            '10': '0.00',
            '11': '0.00',
            '12': '4600000.00',
            '13': '4600000.00',
            no: 2,
            lease: '000000002',
            tenant: 'Công Ty Thuê Thử',
            property: 'Căn Hộ Thử',
            '04': '2 Phố Mẫu, tầng 3',
            '05': 'Phường Mẫu Hai',
            '06': 'Hà Nội',
            '07': '730000000.00',
            '08': {
              from: '2026-01-01',
              to: '2027-12-31',
            },
            '09': '92000000.00',
            ownerShare: 50,
            severalYears: {
              spread: true,
            },
          },
        ],
        totals: {
          '14': '1690000000.00',
          '15': '332000000.00',
          '16': '69500000.00',
          '17': '20000000.00',
          '18': '16600000.00',
          '19': '14125000.00',
          '20': '0.00',
          '21': '16600000.00',
          '22': '14125000.00',
        },
      },
      payments: [
        {
          province: 'Hà Nội',
          ward: 'Phường Mẫu Hai',
          vat: '4600000.00',
          pit: '4600000.00',
          total: '9200000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
        {
          province: 'Thành phố Hồ Chí Minh',
          ward: 'Phường Mẫu Một',
          vat: '12000000.00',
          pit: '9525000.00',
          total: '21525000.00',
          due: '2027-01-31',
          budgetCodes: null,
        },
      ],
      tenantFiled: [
        {
          lease: '000000003',
          tenant: 'Công Ty Thuê Hộ Thử',
          property: 'Mặt Bằng Thử',
          address: '3 Đường Mẫu',
          province: 'Thành phố Hồ Chí Minh',
          periodRent: '300000000.00',
          yearRent: '600000000.00',
          contractAllowance: '600000000.00',
          allowanceUsed: '600000000.00',
          tenantVat: '30000000.00',
          tenantPit: '0.00',
          due: 'by the rent’s payment periods, filed by the tenant on 01/TCKT with 02/BK-KTBĐS (Decree 68/2026 Art. 8(3)(đ); Circular 18/2026 Art. 4(2)(b))',
        },
      ],
      due: {
        date: '2027-01-31',
        words: {
          en: 'Due by 31/01/2027: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
          vi: 'Hạn 31/01/2027: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
          pl: 'Termin 31/01/2027: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
        },
      },
      checks: [
        {
          key: 'appendixTiesToReturn',
          ok: true,
          words:
            '01/BK-BĐS [15] = 01/BĐS [10] and [17] = [14]; [18]/[19] may differ from [12]/[13] by rounding per row',
        },
      ],
      notes: [
        {
          key: 'defaultAllowance',
          words: {
            en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
            vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
            pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
          },
        },
        {
          key: 'onceAYear',
          words: {
            en: 'You file once a year, by 31/01/2027: this half-year is shown for reference only.',
            vi: 'Bạn khai một lần theo năm, hạn 31/01/2027: số liệu nửa năm này chỉ để tham khảo.',
            pl: 'Rozliczasz się raz w roku, do 31/01/2027: to półrocze pokazano tylko poglądowo.',
          },
        },
        {
          key: 'tenantFiles',
          words: {
            en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
            vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
            pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
          },
        },
        {
          key: 'deposit',
          words: {
            en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
            vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
            pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
          },
        },
        {
          key: 'ownerShare',
          words: {
            en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
            vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
            pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
          },
        },
        {
          key: 'before2026',
          words: {
            en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: 000000001.',
            vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: 000000001.',
            pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: 000000001.',
          },
        },
        {
          key: 'registerKnown',
          words: {
            en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
            vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
            pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
          },
        },
      ],
      reading: {
        en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
        vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
        pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
      },
    },
  },
  refusal: null,
  setup: {
    year: 2026,
    inTable: true,
    setup: {
      year: 2026,
      filing: 'once',
      allowanceMode: 'byStartDate',
      allowances: [],
      approverId: 'Chủ Nhà Thử',
      reason: 'chủ nhà chọn',
      actionId: 'APA-0002',
      seq: 2,
    },
  },
} as unknown as LandlordView;

/** Under 1 billion: one lease of 30 m a month. */
export const LANDLORD_UNDER: LandlordView = (() => {
  const v = JSON.parse(JSON.stringify(LANDLORD_DEFAULT)) as LandlordView;
  const own = v.leases.filter((l) => !l.tenantFiles).slice(0, 1);
  v.leases = own;
  for (const p of ['year', 'H1', 'H2'] as const) {
    const f = v.figures![p];
    f.over = false;
    f.box = 'notice';
    f.yearRevenue = '360000000.00';
    f.tenantFiled = [];
    f.payments = [];
    f.notes = f.notes.filter((n) => n.key === 'registerKnown');
    f.appendix.rows = f.appendix.rows.slice(0, 1).map((r) => ({
      ...r,
      '10': '0.00',
      '11': '0.00',
      '12': '0.00',
      '13': '0.00',
    }));
    const rent = f.appendix.rows[0]?.['09'] ?? '0.00';
    for (const code of Object.keys(f.lines) as (keyof typeof f.lines)[])
      f.lines[code] = code === '10' ? rent : '0.00';
    f.due = {
      date: '2027-01-31',
      words: {
        en: 'The year’s rent from all your leases is 1 billion đồng or less: no VAT or PIT. Notify the year’s revenue on 01/BĐS by 31/01/2027.',
        vi: 'Tổng tiền thuê năm của mọi hợp đồng từ 01 tỷ đồng trở xuống: không phải nộp thuế GTGT, TNCN. Thông báo doanh thu năm trên mẫu 01/BĐS chậm nhất ngày 31/01/2027.',
        pl: 'Roczny czynsz ze wszystkich umów nie przekracza 1 mld đồng: bez VAT i PIT. Zgłoś przychód roczny na 01/BĐS do 31/01/2027.',
      },
    };
  }
  return v;
})();

/** No leases yet. */
export const LANDLORD_EMPTY: LandlordView = {
  ...LANDLORD_DEFAULT,
  properties: [],
  leases: [],
};
