/**
 * Pacioli (#139, task hh5): a Vietnamese individual landlord's VAT and PIT
 * on rent from real estate, as a preview, and the layout of 01/BĐS and
 * 01/BK-BĐS. Read on 2026-12-14 from the signed texts in the Official
 * Gazette (Công báo), so the sources are `primary`:
 *
 * - Law 109/2025/QH15 (PIT) Art. 7(4): PIT is 5% of the rent above the
 *   threshold; lodging (kinh doanh lưu trú) is excluded; Art. 7(2), last
 *   paragraph: the income method doesn't apply to rent from real estate.
 * - Decree 68/2026/NĐ-CP Art. 3–4 (with "500 triệu" read as "01 tỷ" by
 *   Decree 141/2026 Art. 1(1), in force from 1 January 2026, its Art. 3):
 *   no VAT and no PIT at 1 billion đồng a year or less; Art. 4(4): the
 *   1 billion deducted from the leases the landlord chooses, at most 1
 *   billion a year over all leases, a tenant-filed lease's amount stated in
 *   its contract; Art. 5(1) and 5(2)(đ): revenue is the rent due each
 *   period under the lease, compensation included, rent paid in advance for
 *   several years spread over them or taken at once; Art. 8(1)(b): the
 *   year's revenue includes what others declared and paid for the landlord;
 *   Art. 8(3)(d)–(e): file twice a year (31 July, 31 January) or once
 *   (31 January), pay by the same day; Art. 8(3)(đ): an organization
 *   tenant whose lease says so files and pays for the landlord; Art.
 *   8(4)(d): one return for all properties, tax paid per location.
 * - Circular 50/2026/TT-BTC Art. 3: form 01/BĐS ([10]–[19]); Circular
 *   18/2026/TT-BTC Art. 4(4): with the appendix 01/BK-BĐS ([03]–[22]).
 *
 * VAT at 5% is the forms' own formula (01/BĐS [12] = [10] x 5%, 01/BK-BĐS
 * [12] = [09] x 5%). Only 2026 and 2027 are in the table; other years are refused.
 * Pacioli's defaults where the texts are silent (deposits, a short last
 * period, co-owned property) are stated in the words and asked as VN-Q6.
 */

export type LandlordWords = { en: string; vi: string; pl: string };

const GAZETTE = 'https://congbaocdn.chinhphu.vn/180507251028987904';

export const LANDLORD_TAX_SOURCES = {
  pit: {
    text: 'Law 109/2025/QH15 on PIT, Art. 7(2) and 7(4)',
    gazette: 'Công báo No. 37, 22/01/2026',
    url: `${GAZETTE}/2026/1/24/109signed-17692403594311667615452.pdf`,
  },
  threshold: {
    text: 'Law 09/2026/QH16 Art. 1 (the threshold is the Government’s to set)',
    gazette: 'Công báo No. 286, 27/05/2026',
    url: `${GAZETTE}/2026/5/27/469536-1779329464_v1_1779843299_signed.pdf`,
  },
  decree: {
    text: 'Decree 68/2026/NĐ-CP, Art. 3, 4(4), 5(1), 5(2)(đ), 8(1)(b), 8(3)(d)–(e), 8(3)(đ), 8(4)(d)',
    gazette: 'Công báo No. 152, 19/03/2026',
    url: `${GAZETTE}/2026/3/18/469047-1773796836_v1_1773803477_signed.pdf`,
  },
  amendment: {
    text: 'Decree 141/2026/NĐ-CP, Art. 1(1) and Art. 3 (1 billion from 1 January 2026)',
    gazette: 'Công báo No. 272, 14/05/2026',
    url: `${GAZETTE}/2026/5/14/469455-1778231931_v1_1778720623_signed.pdf`,
  },
  return: {
    text: 'Circular 50/2026/TT-BTC, Art. 3 and form 01/BĐS',
    gazette: 'Công báo No. 288, 29/05/2026',
    url: `${GAZETTE}/2026/5/29/469544-1779683499_v1_1780016821_signed.pdf`,
  },
  appendix: {
    text: 'Circular 18/2026/TT-BTC, Art. 4(2)(b), 4(4), 8(1) and form 01/BK-BĐS',
    gazette: 'Công báo No. 159, 25/03/2026',
    url: `${GAZETTE}/2026/3/24/469080-1774341054_v1_1774343681_signed.pdf`,
  },
  readOn: '2026-12-14',
  kind: 'primary' as const,
};

/**
 * The table is checked from and through these days; other years are refused.
 * Task vn12 (#112): 2027 read on 2026-12-16 (team/task/vn12/law-2027.md):
 * the threshold, both rates, the form and the due days have no end date,
 * and Law 33/2026 leaves Law 109 Art. 7(4) alone. The temporary VAT cut
 * never reached rent on real estate (Decree 174/2025 Appendix I, 68103–4).
 */
export const LANDLORD_TAX_CHECKED = {
  from: '2026-01-01',
  through: '2027-12-31',
};

/**
 * The year's threshold, which is also the PIT allowance: rent over it is
 * taxed (Decree 68 Art. 3–4 as Decree 141 Art. 1(1) reads them).
 */
export const LANDLORD_THRESHOLD = {
  amount: 1_000_000_000,
  basis:
    'Decree 68/2026/NĐ-CP Art. 3(1) and 4(1), "01 tỷ đồng" by Decree 141/2026/NĐ-CP Art. 1(1), from 1 January 2026 (Art. 3)',
};

/** PIT on rent above the allowance: Law 109/2025 Art. 7(4). */
export const LANDLORD_PIT_PERCENT = 5;
/** VAT on the period's rent once the year is over 1 billion: 01/BĐS [12]. */
export const LANDLORD_VAT_PERCENT = 5;

export const LANDLORD_RATE_BASES = {
  pit: 'Law 109/2025 Art. 7(4); 01/BĐS [13] = ([10] − [11]) × 5%, [15] = [14] × 5%',
  vat: 'Decree 68/2026 Art. 3(2); 01/BĐS [12] = [10] × 5% (Circular 50/2026)',
};

export type LandlordFiling = 'twice' | 'once';
export type LandlordPeriod = 'H1' | 'H2' | 'year';

/**
 * The due day of a period's return, and of its payment (Decree 68/2026 Art.
 * 8(3)(d)–(e)): the first half by 31 July; the second half, the year (once
 * a year) and the yearly revenue notice by 31 January of the next year.
 */
export function landlordDue(year: number, period: LandlordPeriod): string {
  return period === 'H1' ? `${year}-07-31` : `${year + 1}-01-31`;
}

export function fillLandlordWords(
  w: LandlordWords,
  vars: Record<string, string | LandlordWords>
): LandlordWords {
  const out = { ...w };
  for (const l of ['en', 'vi', 'pl'] as const)
    for (const [k, v] of Object.entries(vars))
      out[l] = out[l].split(`{${k}}`).join(typeof v === 'string' ? v : v[l]);
  return out;
}

/**
 * Whole đồng grouped as each language writes them on the page
 * (ui/src/locales: en "69,500,000", vi "69.500.000", pl "69 500 000" with
 * a no-break space, and no group under 10 000). Product/UX hh5 ask 2 S3-3.
 */
export function groupDong(amount: string): LandlordWords {
  const raw = String(amount).trim();
  const minus = raw.startsWith('-') ? '-' : '';
  const int = String(Math.round(Math.abs(Number(raw)))).replace(
    /^0+(?=\d)/,
    ''
  );
  const group = (mark: string, min: number) =>
    minus +
    (int.length < 4 + (min - 1)
      ? int
      : int.replace(/\B(?=(\d{3})+(?!\d))/g, mark));
  return { en: group(',', 1), vi: group('.', 1), pl: group('\u00a0', 2) };
}

export const LANDLORD_TAX_READING: LandlordWords = {
  en: 'Preview, read by Pacioli from the signed texts in the Official Gazette: Law 109/2025 Art. 7(4), Decree 68/2026 Art. 3–5 and 8 (with Decree 141/2026’s 1 billion), and the forms 01/BĐS (Circular 50/2026) and 01/BK-BĐS (Circular 18/2026). Once the year’s rent from all your leases is over 1 billion đồng, VAT is 5% of the rent on the leases you file for, and PIT 5% of that rent less the 1 billion allowance. Rent counts when it falls due under the lease. Not yet checked by an accountant: review with yours before you file or pay. Pacioli files nothing.',
  vi: 'Bản xem trước, Pacioli đọc từ văn bản đã ký đăng Công báo: Luật 109/2025 Điều 7 khoản 4, Nghị định 68/2026 Điều 3–5 và Điều 8 (mức 01 tỷ theo Nghị định 141/2026), mẫu 01/BĐS (Thông tư 50/2026) và 01/BK-BĐS (Thông tư 18/2026). Khi tổng tiền thuê năm của mọi hợp đồng vượt 01 tỷ đồng, thuế GTGT là 5% tiền thuê của các hợp đồng bạn tự khai, thuế TNCN là 5% của tiền thuê đó sau khi trừ mức 01 tỷ. Tiền thuê tính theo kỳ thanh toán trong hợp đồng. Chưa được kế toán xác nhận: hãy đối chiếu với kế toán của bạn trước khi khai, nộp. Pacioli không nộp tờ khai.',
  pl: 'Podgląd, odczytany przez Pacioli z podpisanych tekstów w dzienniku urzędowym: ustawa 109/2025 art. 7 ust. 4, dekret 68/2026 art. 3–5 i 8 (próg 1 mld według dekretu 141/2026) oraz formularze 01/BĐS (okólnik 50/2026) i 01/BK-BĐS (okólnik 18/2026). Gdy roczny czynsz ze wszystkich umów przekroczy 1 mld đồng, VAT wynosi 5% czynszu z umów, które rozliczasz sam, a PIT 5% tego czynszu po odliczeniu 1 mld. Czynsz liczy się w terminie płatności z umowy. Niesprawdzone przez księgowego: sprawdź z nim przed złożeniem i zapłatą. Pacioli niczego nie składa.',
};

export const LANDLORD_TAX_WORDS: Record<
  | 'under'
  | 'tenantFiles'
  | 'defaultFiling'
  | 'defaultAllowance'
  | 'ownAllowance'
  | 'carried'
  | 'onceAYear'
  | 'deposit'
  | 'ownerShare'
  | 'before2026'
  | 'registerKnown'
  | 'yearNotInTable'
  | 'overAllowance'
  | 'individualTenant'
  | 'lodging'
  | 'due',
  LandlordWords
> = {
  under: {
    en: 'The year’s rent from all your leases is 1 billion đồng or less: no VAT or PIT. Notify the year’s revenue on 01/BĐS by {due}.',
    vi: 'Tổng tiền thuê năm của mọi hợp đồng từ 01 tỷ đồng trở xuống: không phải nộp thuế GTGT, TNCN. Thông báo doanh thu năm trên mẫu 01/BĐS chậm nhất ngày {due}.',
    pl: 'Roczny czynsz ze wszystkich umów nie przekracza 1 mld đồng: bez VAT i PIT. Zgłoś przychód roczny na 01/BĐS do {due}.',
  },
  tenantFiles: {
    en: 'Your tenant files and pays the tax on these leases for you (Decree 68/2026 Art. 8(3)(đ)), so they aren’t on your 01/BĐS and aren’t taxed twice. Their rent still counts toward your 1 billion, and the amount each lease deducts is the one its contract states.',
    vi: 'Bên thuê khai thay, nộp thay thuế cho các hợp đồng này (Nghị định 68/2026 Điều 8 khoản 3 điểm đ), nên không kê trên tờ khai 01/BĐS của bạn và không bị tính thuế hai lần. Tiền thuê vẫn tính vào mức 01 tỷ của bạn, và số được trừ của từng hợp đồng là số ghi trong hợp đồng.',
    pl: 'Najemca składa i płaci podatek od tych umów za ciebie (dekret 68/2026 art. 8 ust. 3 lit. đ), więc nie ma ich w twoim 01/BĐS i nie są opodatkowane dwa razy. Ich czynsz nadal liczy się do progu 1 mld, a kwotę odliczenia każdej umowy podaje jej treść.',
  },
  defaultFiling: {
    en: 'You haven’t said whether you file once or twice a year, so Pacioli shows two returns (by 31 July and by 31 January), the earlier due date. Choose on the Rent and tax page.',
    vi: 'Bạn chưa chọn khai một lần hay hai lần trong năm, nên Pacioli hiển thị hai lần (hạn 31/7 và 31/1), theo hạn sớm hơn. Bạn có thể chọn ở trang Tiền thuê và thuế.',
    pl: 'Nie wybrano, czy rozliczasz się raz czy dwa razy w roku, więc Pacioli pokazuje dwa zeznania (do 31 lipca i do 31 stycznia), z wcześniejszym terminem. Wybierz na stronie Najem i podatki.',
  },
  defaultAllowance: {
    en: 'You haven’t chosen which leases take the 1 billion allowance, so Pacioli uses your tenants’ contract amounts first, then your own leases from the earliest start. All rent is taxed at 5%, so this changes where the tax is paid, not how much (Decree 68/2026 Art. 4(4)).',
    vi: 'Bạn chưa chọn hợp đồng được trừ mức 01 tỷ, nên Pacioli trừ trước số ghi trong các hợp đồng bên thuê khai thay, sau đó đến các hợp đồng bạn tự khai theo ngày bắt đầu sớm nhất. Mọi tiền thuê đều chịu thuế 5%, nên cách trừ chỉ đổi nơi nộp thuế, không đổi số thuế (Nghị định 68/2026 Điều 4 khoản 4).',
    pl: 'Nie wybrano umów do odliczenia 1 mld, więc Pacioli odlicza najpierw kwoty z umów, w których rozlicza najemca, potem twoje umowy od najwcześniejszej. Cały czynsz ma stawkę 5%, więc zmienia to miejsce zapłaty, nie kwotę podatku (dekret 68/2026 art. 4 ust. 4).',
  },
  ownAllowance: {
    en: 'The 1 billion allowance follows your choice per lease; any part you didn’t place goes to your other leases from the earliest start (Decree 68/2026 Art. 4(4)(a)).',
    vi: 'Mức trừ 01 tỷ theo lựa chọn của bạn cho từng hợp đồng; phần bạn chưa phân bổ được trừ tiếp vào các hợp đồng khác theo ngày bắt đầu sớm nhất (Nghị định 68/2026 Điều 4 khoản 4 điểm a).',
    pl: 'Odliczenie 1 mld według twojego wyboru dla każdej umowy; część nieprzydzielona przechodzi na inne umowy od najwcześniejszej (dekret 68/2026 art. 4 ust. 4 lit. a).',
  },
  carried: {
    en: 'Still to deduct in the next period: {amount} đồng (01/BĐS, the line under B).',
    vi: 'Người nộp thuế còn được tiếp tục trừ {amount} đồng vào doanh thu tính thuế TNCN của kỳ tiếp theo (01/BĐS, dòng dưới mục B).',
    pl: 'Do odliczenia w następnym okresie: {amount} đồng (01/BĐS, wiersz pod częścią B).',
  },
  onceAYear: {
    en: 'You file once a year, by {due}: this half-year is shown for reference only.',
    vi: 'Bạn khai một lần theo năm, hạn {due}: số liệu nửa năm này chỉ để tham khảo.',
    pl: 'Rozliczasz się raz w roku, do {due}: to półrocze pokazano tylko poglądowo.',
  },
  deposit: {
    en: 'A deposit you hold isn’t rent, so it isn’t in revenue. If you keep some of it under the lease, enter that as compensation.',
    vi: 'Tiền đặt cọc bạn giữ không phải tiền thuê nên không tính vào doanh thu. Nếu bạn được giữ lại một phần theo hợp đồng, hãy ghi phần đó là tiền phạt, bồi thường.',
    pl: 'Kaucja, którą przechowujesz, nie jest czynszem i nie wchodzi do przychodu. Jeśli zatrzymasz jej część zgodnie z umową, wpisz ją jako odszkodowanie.',
  },
  ownerShare: {
    en: 'Some properties are partly yours: the rent counted is your share of it (Pacioli’s reading; ask your accountant whether co-owners each declare their share).',
    vi: 'Một số bất động sản bạn chỉ sở hữu một phần: tiền thuê được tính theo phần của bạn (cách hiểu của Pacioli; hãy hỏi kế toán xem từng đồng sở hữu có tự khai phần của mình không).',
    pl: 'Część nieruchomości należy do ciebie tylko w części: liczony jest twój udział w czynszu (odczyt Pacioli; zapytaj księgowego, czy współwłaściciele rozliczają swoje udziały osobno).',
  },
  before2026: {
    en: 'Leases that began before 2026: if tax was already paid on them for 2026, it is adjusted on Circular 40/2021’s form 01/TTS (Circular 18/2026 Art. 8(1)). Pacioli doesn’t work that out: {leases}.',
    vi: 'Hợp đồng bắt đầu trước năm 2026: nếu đã nộp thuế cho năm 2026 thì điều chỉnh trên mẫu 01/TTS của Thông tư 40/2021 (Thông tư 18/2026 Điều 8 khoản 1). Pacioli chưa tính phần này: {leases}.',
    pl: 'Umowy zawarte przed 2026: jeśli podatek za 2026 już zapłacono, koryguje się go na formularzu 01/TTS okólnika 40/2021 (okólnik 18/2026 art. 8 ust. 1). Pacioli tego nie liczy: {leases}.',
  },
  registerKnown: {
    en: 'The year’s rent is worked out from the leases recorded today, including rent not yet due. A lease added or ended later changes it.',
    vi: 'Tiền thuê năm được tính từ các hợp đồng đã ghi đến hôm nay, kể cả tiền thuê chưa đến hạn. Hợp đồng thêm hoặc chấm dứt sau này sẽ làm thay đổi số liệu.',
    pl: 'Roczny czynsz liczony jest z umów zapisanych na dziś, łącznie z czynszem jeszcze niewymagalnym. Umowa dodana lub zakończona później go zmieni.',
  },
  yearNotInTable: {
    en: '{year} isn’t in Pacioli’s landlord tax table, which covers 2026 and 2027. Nothing was worked out.',
    vi: 'Năm {year} không có trong bảng thuế cho thuê bất động sản của Pacioli (có năm 2026 và 2027). Chưa tính thuế.',
    pl: 'Roku {year} nie ma w tabeli Pacioli dla wynajmu (są lata 2026 i 2027). Nic nie policzono.',
  },
  overAllowance: {
    en: 'The allowances add up to {total}, more than 1 billion đồng a year (Decree 68/2026 Art. 4(4)). Nothing was changed.',
    vi: 'Tổng mức được trừ là {total}, vượt 01 tỷ đồng/năm (Nghị định 68/2026 Điều 4 khoản 4). Chưa thay đổi gì.',
    pl: 'Odliczenia sumują się do {total}, ponad 1 mld đồng rocznie (dekret 68/2026 art. 4 ust. 4). Niczego nie zmieniono.',
  },
  individualTenant: {
    en: 'An individual tenant can’t file for you: a landlord renting to an individual files the tax personally (Decree 68/2026 Art. 8(3)(đ)). Nothing was saved.',
    vi: 'Bên thuê là cá nhân không khai thay được: cá nhân cho cá nhân thuê bất động sản phải trực tiếp khai thuế (Nghị định 68/2026 Điều 8 khoản 3 điểm đ). Chưa lưu gì.',
    pl: 'Najemca będący osobą fizyczną nie może rozliczać za ciebie: wynajmujący osobie fizycznej rozlicza się sam (dekret 68/2026 art. 8 ust. 3 lit. đ). Niczego nie zapisano.',
  },
  lodging: {
    en: 'Short stays (homestay, guest rooms, renting by the night) are a business, not a lease: use a household business. Circular 50/2026’s 01/BĐS and Law 109/2025 Art. 7(4) leave out lodging (kinh doanh lưu trú). Make a household business company for it (organization type household) and record the stays as its sales. Nothing was saved.',
    vi: 'Cho thuê lưu trú (homestay, nhà nghỉ, cho thuê theo đêm) là kinh doanh, không phải cho thuê tài sản: hãy dùng hộ kinh doanh. Mẫu 01/BĐS (Thông tư 50/2026) và Luật 109/2025 Điều 7 khoản 4 không áp dụng cho kinh doanh lưu trú. Hãy lập công ty loại hộ kinh doanh (household) và ghi doanh thu lưu trú là doanh thu bán hàng của hộ. Chưa lưu gì.',
    pl: 'Krótki najem (homestay, pokoje gościnne, wynajem na noce) to działalność, nie najem: użyj gospodarstwa prowadzącego działalność. Formularz 01/BĐS (okólnik 50/2026) i ustawa 109/2025 art. 7 ust. 4 nie obejmują zakwaterowania. Załóż firmę typu household i zapisuj pobyty jako jej sprzedaż. Niczego nie zapisano.',
  },
  due: {
    en: 'Due by {date}: file 01/BĐS with 01/BK-BĐS and pay by the same day, per property location (Decree 68/2026 Art. 8(3)(d)–(e), 8(4)(d)).',
    vi: 'Hạn {date}: nộp tờ khai 01/BĐS kèm 01/BK-BĐS và nộp thuế trong cùng ngày, theo từng địa điểm có bất động sản cho thuê (Nghị định 68/2026 Điều 8 khoản 3 điểm d–e, khoản 4 điểm d).',
    pl: 'Termin {date}: złóż 01/BĐS z 01/BK-BĐS i zapłać tego samego dnia, według lokalizacji nieruchomości (dekret 68/2026 art. 8 ust. 3 lit. d–e, ust. 4 lit. d).',
  },
};
