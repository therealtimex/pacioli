/**
 * #110 part 2 (core2 r123): Circular 99/2025/TT-BTC's annual statements for
 * an enterprise meeting the going-concern assumption (Art. 17), on the form
 * engine, for a company on Circular 99 (organization type tt99):
 *
 * - B01-DN, Báo cáo tình hình tài chính (no longer "Bảng cân đối kế toán");
 * - B02-DN, Báo cáo kết quả hoạt động kinh doanh;
 * - B03-DN, Báo cáo lưu chuyển tiền tệ (the indirect method).
 *
 * Sources (secondary): the printed forms of Appendix IV (Phụ lục IV) as PDFs
 * and the appendix's method text ("Nội dung và phương pháp lập"), both as
 * reproduced on a private legal host (expertis.vn), not the Official
 * Gazette. The Mã số and labels are the PDFs'; the accounts each line takes
 * are the method text's. Art. 17(4): lines with no figures may be left out,
 * but a Mã số is never renumbered, so every line is here.
 *
 * What Pacioli cannot tell (each such line is empty, with its reason):
 * - a balance's term (due within 12 months or after): every amount is on
 *   its short-term line, as TT133's B01b-DNN (r121);
 * - deposits of up to 3 months (cash equivalents, 112) from the rest of
 *   128, and which investments a 2292 provision is for;
 * - interest inside 635 and 335, the sale of investment property inside
 *   511 and 632, earnings per share.
 */
import type { AccountTerm, FormDefinition, FormLine } from './types';
import { VN_B03_DNN } from './vnTT133';

/** Circular 99's forms: a company on Circular 99 only (#110, tt99). */
export const TT99_APPLIES: FormDefinition['appliesTo'] = {
  country: 'Vietnam',
  accountCodes: ['911', '4212'],
  organizationTypes: ['tt99'],
};

export const TT99_NOTE =
  "Bản xem trước, cần kế toán rà soát. Preview, needs local review: the mapping follows Circular 99/2025/TT-BTC and has not yet been reviewed by a Vietnamese accountant. The form's Mã số and labels were read from Appendix IV's printed form, and the accounts from its method text, both as reproduced on a private legal host (secondary), not the Official Gazette.";

const L = (local: string, en: string) => ({ local, en });

/** A balance of these codes, net (debit − credit), with a sign. */
const net = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'balance',
  side: 'net',
  sign,
});
/** Only the debit (or credit) balances, per account or per party. */
const side = (
  prefixes: string[],
  s: 'debit' | 'credit',
  byParty = false,
  exclude?: string[]
): AccountTerm => ({
  prefixes,
  measure: 'balance',
  side: s,
  byParty,
  ...(exclude ? { exclude } : {}),
});
/** A period movement of these codes, net (debit − credit), with a sign. */
const moved = (prefixes: string[], sign: 1 | -1 = 1): AccountTerm => ({
  prefixes,
  measure: 'movement',
  side: 'net',
  sign,
});

const acc = (
  code: string,
  local: string,
  en: string,
  terms: AccountTerm[],
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  source: { kind: 'accounts', terms },
});
const sum = (
  code: string,
  local: string,
  en: string,
  expression: string,
  extra: Partial<FormLine> = {}
): FormLine => ({
  code,
  label: L(local, en),
  level: 1,
  source: { kind: 'formula', expression },
  ...extra,
});
const none = (
  code: string,
  local: string,
  en: string,
  reason: string,
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  source: { kind: 'none', reason },
});

export const NO_TERM =
  'Pacioli keeps no term (due date or maturity) on a balance, so it cannot tell a long-term amount from a short-term one: the whole balance is on the short-term line. Move the long-term part here by hand, or keep it in a sub-account the review maps.';
const longTerm = (code: string, local: string, en: string) =>
  none(code, local, en, NO_TERM);
const PROVISION_2292 =
  "2292 is one account for every kind of investment it provides for, and Pacioli can't tell which: the whole balance is on 264 (investments in other entities, the common case).";

/* ------------------------------------------------------------------ */
/* B01-DN, Báo cáo tình hình tài chính                                 */
/* ------------------------------------------------------------------ */

export const VN_B01_DN: FormDefinition = {
  id: 'VN-B01-DN',
  country: 'Vietnam',
  name: L(
    'Báo cáo tình hình tài chính (Mẫu số B01-DN)',
    'Statement of financial position (form B01-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 17 và Phụ lục IV, Mẫu số B01-DN (doanh nghiệp đáp ứng giả định hoạt động liên tục)',
  status: 'preview',
  statusNote: `${TT99_NOTE} B01-DN: Pacioli keeps no term on a balance, so every amount is on its short-term line and the long-term lines that need a term are empty; deposits of up to 3 months are not told from other 128 deposits (all on 123, 112 empty); 2281 is on 263 (125, its BCC part due within 12 months, is empty); 2292 is on 264.`,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối năm', 'End of year'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  csvHeaders: { label: 'TÀI SẢN', code: 'Mã số', note: 'Thuyết minh' },
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: TT99_APPLIES,
  lines: [
    sum(
      '100',
      'A - TÀI SẢN NGẮN HẠN',
      'A - CURRENT ASSETS',
      '110 + 120 + 130 + 140 + 150 + 160',
      { level: 0 }
    ),
    sum(
      '110',
      'I. Tiền và các khoản tương đương tiền',
      'I. Cash and cash equivalents',
      '111 + 112'
    ),
    acc('111', '1. Tiền', '1. Cash', [net(['111', '112', '113'])]),
    none(
      '112',
      '2. Các khoản tương đương tiền',
      '2. Cash equivalents',
      "Cash equivalents are 1281 deposits and 1288 items of up to 3 months; Pacioli keeps no term on them, so they're on 123 with the rest of 128."
    ),
    sum(
      '120',
      'II. Đầu tư tài chính ngắn hạn',
      'II. Short-term financial investments',
      '121 + 122 + 123 + 124 + 125 + 126'
    ),
    acc('121', '1. Chứng khoán kinh doanh', '1. Trading securities', [
      net(['121']),
    ]),
    acc(
      '122',
      '2. Dự phòng giảm giá chứng khoán kinh doanh (*)',
      '2. Provision for trading securities (*)',
      [net(['2291'])]
    ),
    acc(
      '123',
      '3. Đầu tư nắm giữ đến ngày đáo hạn ngắn hạn',
      '3. Short-term held-to-maturity investments',
      [net(['128'])]
    ),
    none(
      '124',
      '4. Dự phòng đầu tư nắm giữ đến ngày đáo hạn ngắn hạn (*)',
      '4. Provision for short-term held-to-maturity investments (*)',
      PROVISION_2292
    ),
    // verifier-2 r123b M1: 2281 is an equity stake in another entity (263,
    // by nature, no term needed) or a BCC contract; 125 is only the BCC
    // part due within 12 months, which Pacioli can't tell apart.
    none(
      '125',
      '5. Đầu tư ngắn hạn khác',
      '5. Other short-term investments',
      "125 is the part of 2281 that is a BCC contract (without joint control) due within 12 months. Pacioli keeps no term and can't tell a BCC contract from an equity stake, so all of 2281 is on 263, its own name's line: move that part here by hand."
    ),
    none(
      '126',
      '6. Dự phòng tổn thất các khoản đầu tư ngắn hạn khác (*)',
      '6. Provision for other short-term investments (*)',
      PROVISION_2292
    ),
    sum(
      '130',
      'III. Các khoản phải thu ngắn hạn',
      'III. Short-term receivables',
      '131 + 132 + 133 + 134 + 135 + 136 + 137'
    ),
    acc(
      '131',
      '1. Phải thu ngắn hạn của khách hàng',
      '1. Short-term trade receivables',
      [side(['131'], 'debit', true)]
    ),
    acc(
      '132',
      '2. Trả trước cho người bán ngắn hạn',
      '2. Short-term prepayments to suppliers',
      [side(['331'], 'debit', true)]
    ),
    acc(
      '133',
      '3. Phải thu nội bộ ngắn hạn',
      '3. Short-term intra-company receivables',
      [side(['1362', '1363', '1368'], 'debit')]
    ),
    acc(
      '134',
      '4. Phải thu theo tiến độ hợp đồng xây dựng',
      '4. Receivables by construction contract progress',
      [side(['337'], 'debit')]
    ),
    acc('135', '5. Phải thu ngắn hạn khác', '5. Other short-term receivables', [
      side(['1388'], 'debit'),
      side(['334'], 'debit'),
      side(['338'], 'debit', false, ['3387']),
      net(['141']),
      net(['244']),
    ]),
    acc(
      '136',
      '6. Dự phòng phải thu ngắn hạn khó đòi (*)',
      '6. Provision for doubtful short-term receivables (*)',
      [net(['2293'])]
    ),
    acc(
      '137',
      '7. Tài sản thiếu chờ xử lý',
      '7. Shortages awaiting resolution',
      [net(['1381'])]
    ),
    sum('140', 'IV. Hàng tồn kho', 'IV. Inventories', '141 + 142'),
    acc('141', '1. Hàng tồn kho', '1. Inventories', [net(['15'])]),
    acc(
      '142',
      '2. Dự phòng giảm giá hàng tồn kho (*)',
      '2. Provision for inventories (*)',
      [net(['2294'])]
    ),
    sum(
      '150',
      'V. Tài sản sinh học ngắn hạn',
      'V. Short-term biological assets',
      '151 + 152 + 153'
    ),
    acc(
      '151',
      '1. Súc vật nuôi lấy sản phẩm một lần ngắn hạn',
      '1. Short-term livestock for a single yield',
      [net(['2152'])]
    ),
    acc(
      '152',
      '2. Cây trồng theo mùa vụ hoặc lấy sản phẩm một lần ngắn hạn',
      '2. Short-term seasonal or single-yield crops',
      [net(['2153'])]
    ),
    acc(
      '153',
      '3. Dự phòng tổn thất tài sản sinh học ngắn hạn (*)',
      '3. Provision for short-term biological assets (*)',
      [net(['2295'])]
    ),
    sum(
      '160',
      'VI. Tài sản ngắn hạn khác',
      'VI. Other current assets',
      '161 + 162 + 163 + 164 + 165'
    ),
    acc(
      '161',
      '1. Chi phí chờ phân bổ ngắn hạn',
      '1. Short-term costs awaiting allocation',
      [net(['242'])]
    ),
    acc('162', '2. Thuế GTGT được khấu trừ', '2. Deductible VAT', [
      net(['133']),
    ]),
    acc(
      '163',
      '3. Thuế và các khoản khác phải thu Nhà nước',
      '3. Taxes and other amounts receivable from the State',
      [net(['1383']), side(['333'], 'debit')]
    ),
    acc(
      '164',
      '4. Giao dịch mua bán lại trái phiếu Chính phủ',
      '4. Government bond repurchase transactions',
      [side(['171'], 'debit')]
    ),
    acc('165', '5. Tài sản ngắn hạn khác', '5. Other current assets', [
      net(['2288']),
    ]),
    sum(
      '200',
      'B - TÀI SẢN DÀI HẠN',
      'B - NON-CURRENT ASSETS',
      '210 + 220 + 230 + 240 + 250 + 260 + 270',
      { level: 0 }
    ),
    sum(
      '210',
      'I. Các khoản phải thu dài hạn',
      'I. Long-term receivables',
      '211 + 212 + 213 + 214 + 215 + 216'
    ),
    longTerm(
      '211',
      '1. Phải thu dài hạn của khách hàng',
      '1. Long-term trade receivables'
    ),
    longTerm(
      '212',
      '2. Trả trước cho người bán dài hạn',
      '2. Long-term prepayments to suppliers'
    ),
    acc(
      '213',
      '3. Vốn kinh doanh ở đơn vị trực thuộc',
      '3. Business capital in dependent units',
      [net(['1361'])]
    ),
    longTerm(
      '214',
      '4. Phải thu nội bộ dài hạn',
      '4. Long-term intra-company receivables'
    ),
    longTerm(
      '215',
      '5. Phải thu dài hạn khác',
      '5. Other long-term receivables'
    ),
    longTerm(
      '216',
      '6. Dự phòng phải thu dài hạn khó đòi (*)',
      '6. Provision for doubtful long-term receivables (*)'
    ),
    sum('220', 'II. Tài sản cố định', 'II. Fixed assets', '221 + 224 + 227'),
    sum(
      '221',
      '1. Tài sản cố định hữu hình',
      '1. Tangible fixed assets',
      '222 + 223',
      { level: 2 }
    ),
    acc('222', '- Nguyên giá', '- Cost', [net(['211'])], 3),
    acc(
      '223',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2141'])],
      3
    ),
    sum(
      '224',
      '2. Tài sản cố định thuê tài chính',
      '2. Finance-leased fixed assets',
      '225 + 226',
      { level: 2 }
    ),
    acc('225', '- Nguyên giá', '- Cost', [net(['212'])], 3),
    acc(
      '226',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2142'])],
      3
    ),
    sum(
      '227',
      '3. Tài sản cố định vô hình',
      '3. Intangible fixed assets',
      '228 + 229',
      { level: 2 }
    ),
    acc('228', '- Nguyên giá', '- Cost', [net(['213'])], 3),
    acc(
      '229',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated amortisation (*)',
      [net(['2143'])],
      3
    ),
    sum(
      '230',
      'III. Tài sản sinh học dài hạn',
      'III. Long-term biological assets',
      '231 + 236 + 237 + 238'
    ),
    sum(
      '231',
      '1. Súc vật nuôi cho sản phẩm định kỳ',
      '1. Livestock for recurring yields',
      '232 + 233',
      { level: 2 }
    ),
    acc(
      '232',
      'a) Súc vật nuôi cho sản phẩm định kỳ chưa đến giai đoạn trưởng thành',
      'a) Livestock for recurring yields, not yet mature',
      [net(['21511'])],
      3
    ),
    sum(
      '233',
      'b) Súc vật nuôi cho sản phẩm định kỳ đến giai đoạn trưởng thành',
      'b) Livestock for recurring yields, mature',
      '234 + 235',
      { level: 3 }
    ),
    acc('234', '- Nguyên giá', '- Cost', [net(['215121'])], 4),
    acc(
      '235',
      '- Giá trị khấu hao lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['215122'])],
      4
    ),
    longTerm(
      '236',
      '2. Súc vật nuôi lấy sản phẩm một lần dài hạn',
      '2. Long-term livestock for a single yield'
    ),
    longTerm(
      '237',
      '3. Cây trồng theo mùa vụ hoặc lấy sản phẩm một lần dài hạn',
      '3. Long-term seasonal or single-yield crops'
    ),
    longTerm(
      '238',
      '4. Dự phòng tổn thất tài sản sinh học dài hạn (*)',
      '4. Provision for long-term biological assets (*)'
    ),
    sum(
      '240',
      'IV. Bất động sản đầu tư',
      'IV. Investment property',
      '241 + 242'
    ),
    acc('241', '- Nguyên giá', '- Cost', [net(['217'])]),
    acc(
      '242',
      '- Giá trị hao mòn lũy kế (*)',
      '- Accumulated depreciation (*)',
      [net(['2147'])]
    ),
    sum(
      '250',
      'V. Tài sản dở dang dài hạn',
      'V. Long-term assets in progress',
      '251 + 252'
    ),
    longTerm(
      '251',
      '1. Chi phí sản xuất, kinh doanh dở dang dài hạn',
      '1. Long-term work in progress'
    ),
    acc(
      '252',
      '2. Chi phí xây dựng cơ bản dở dang',
      '2. Construction in progress',
      [net(['241'])]
    ),
    sum(
      '260',
      'VI. Đầu tư tài chính dài hạn',
      'VI. Long-term financial investments',
      '261 + 262 + 263 + 264 + 265 + 266'
    ),
    acc('261', '1. Đầu tư vào công ty con', '1. Investments in subsidiaries', [
      net(['221']),
    ]),
    acc(
      '262',
      '2. Đầu tư vào công ty liên doanh, liên kết',
      '2. Investments in joint ventures and associates',
      [net(['222'])]
    ),
    acc(
      '263',
      '3. Đầu tư góp vốn vào đơn vị khác',
      '3. Equity investments in other entities',
      [net(['2281'])]
    ),
    acc(
      '264',
      '4. Dự phòng tổn thất đầu tư vào đơn vị khác dài hạn (*)',
      '4. Provision for long-term investments in other entities (*)',
      [net(['2292'])]
    ),
    longTerm(
      '265',
      '5. Đầu tư nắm giữ đến ngày đáo hạn dài hạn',
      '5. Long-term held-to-maturity investments'
    ),
    longTerm(
      '266',
      '6. Dự phòng đầu tư nắm giữ đến ngày đáo hạn dài hạn (*)',
      '6. Provision for long-term held-to-maturity investments (*)'
    ),
    sum(
      '270',
      'VII. Tài sản dài hạn khác',
      'VII. Other non-current assets',
      '271 + 272 + 273 + 274'
    ),
    longTerm(
      '271',
      '1. Chi phí chờ phân bổ dài hạn',
      '1. Long-term costs awaiting allocation'
    ),
    acc(
      '272',
      '2. Tài sản thuế thu nhập hoãn lại',
      '2. Deferred income tax assets',
      [net(['243'])]
    ),
    longTerm(
      '273',
      '3. Thiết bị, vật tư, phụ tùng thay thế dài hạn',
      '3. Long-term equipment, supplies and spare parts'
    ),
    longTerm('274', '4. Tài sản dài hạn khác', '4. Other non-current assets'),
    sum(
      '280',
      'TỔNG CỘNG TÀI SẢN (280 = 100 + 200)',
      'TOTAL ASSETS',
      '100 + 200',
      { level: 0, top: true }
    ),
    sum('300', 'C - NỢ PHẢI TRẢ', 'C - LIABILITIES', '310 + 330', {
      level: 0,
    }),
    sum(
      '310',
      'I. Nợ ngắn hạn',
      'I. Current liabilities',
      '311 + 312 + 313 + 314 + 315 + 316 + 317 + 318 + 319 + 320 + 321 + 322 + 323 + 324 + 325'
    ),
    acc(
      '311',
      '1. Phải trả người bán ngắn hạn',
      '1. Short-term trade payables',
      [side(['331'], 'credit', true)]
    ),
    acc(
      '312',
      '2. Người mua trả tiền trước ngắn hạn',
      '2. Short-term advances from customers',
      [side(['131'], 'credit', true)]
    ),
    acc(
      '313',
      '3. Phải trả cổ tức, lợi nhuận',
      '3. Dividends and profits payable',
      [net(['332'], -1)]
    ),
    acc(
      '314',
      '4. Thuế và các khoản phải nộp Nhà nước ngắn hạn',
      '4. Short-term taxes and amounts payable to the State',
      [side(['333'], 'credit')]
    ),
    acc('315', '5. Phải trả người lao động', '5. Payables to employees', [
      side(['334'], 'credit'),
    ]),
    acc(
      '316',
      '6. Chi phí phải trả ngắn hạn',
      '6. Short-term accrued expenses',
      [net(['335'], -1)]
    ),
    acc(
      '317',
      '7. Phải trả nội bộ ngắn hạn',
      '7. Short-term intra-company payables',
      [side(['3362', '3363', '3368'], 'credit')]
    ),
    acc(
      '318',
      '8. Phải trả theo tiến độ hợp đồng xây dựng ngắn hạn',
      '8. Payables by construction contract progress',
      [side(['337'], 'credit')]
    ),
    acc(
      '319',
      '9. Doanh thu chờ phân bổ ngắn hạn',
      '9. Short-term revenue awaiting allocation',
      [net(['3387'], -1)]
    ),
    acc('320', '10. Phải trả ngắn hạn khác', '10. Other short-term payables', [
      side(['338'], 'credit', false, ['3387']),
      side(['1388'], 'credit'),
      net(['344'], -1),
    ]),
    acc(
      '321',
      '11. Vay và nợ thuê tài chính ngắn hạn',
      '11. Short-term borrowings and finance lease liabilities',
      [net(['341'], -1), net(['3431'], -1)]
    ),
    acc('322', '12. Dự phòng phải trả ngắn hạn', '12. Short-term provisions', [
      net(['352'], -1),
    ]),
    acc('323', '13. Quỹ khen thưởng, phúc lợi', '13. Bonus and welfare funds', [
      net(['353'], -1),
    ]),
    acc('324', '14. Quỹ bình ổn giá', '14. Price stabilisation fund', [
      net(['357'], -1),
    ]),
    acc(
      '325',
      '15. Giao dịch mua bán lại trái phiếu Chính phủ',
      '15. Government bond repurchase transactions',
      [side(['171'], 'credit')]
    ),
    sum(
      '330',
      'II. Nợ dài hạn',
      'II. Non-current liabilities',
      '331 + 332 + 333 + 334 + 335 + 336 + 337 + 338 + 339 + 340 + 341 + 342 + 343 + 344'
    ),
    longTerm(
      '331',
      '1. Phải trả người bán dài hạn',
      '1. Long-term trade payables'
    ),
    longTerm(
      '332',
      '2. Người mua trả tiền trước dài hạn',
      '2. Long-term advances from customers'
    ),
    longTerm(
      '333',
      '3. Thuế và các khoản phải nộp Nhà nước dài hạn',
      '3. Long-term taxes and amounts payable to the State'
    ),
    longTerm(
      '334',
      '4. Chi phí phải trả dài hạn',
      '4. Long-term accrued expenses'
    ),
    acc(
      '335',
      '5. Phải trả nội bộ về vốn kinh doanh',
      '5. Intra-company payables for business capital',
      [net(['3361'], -1)]
    ),
    longTerm(
      '336',
      '6. Phải trả nội bộ dài hạn',
      '6. Long-term intra-company payables'
    ),
    longTerm(
      '337',
      '7. Doanh thu chờ phân bổ dài hạn',
      '7. Long-term revenue awaiting allocation'
    ),
    longTerm('338', '8. Phải trả dài hạn khác', '8. Other long-term payables'),
    longTerm(
      '339',
      '9. Vay và nợ thuê tài chính dài hạn',
      '9. Long-term borrowings and finance lease liabilities'
    ),
    acc('340', '10. Trái phiếu chuyển đổi', '10. Convertible bonds', [
      net(['3432'], -1),
    ]),
    none(
      '341',
      '11. Cổ phiếu ưu đãi',
      '11. Preference shares (liability)',
      'Preference shares are 41112, read on 411b as equity; those the company classifies as a liability need its classification, which Pacioli does not keep.'
    ),
    acc(
      '342',
      '12. Thuế thu nhập hoãn lại phải trả',
      '12. Deferred income tax liabilities',
      [net(['347'], -1)]
    ),
    longTerm(
      '343',
      '13. Dự phòng phải trả dài hạn',
      '13. Long-term provisions'
    ),
    acc(
      '344',
      '14. Quỹ phát triển khoa học và công nghệ',
      '14. Science and technology development fund',
      [net(['356'], -1)]
    ),
    sum(
      '400',
      'D - VỐN CHỦ SỞ HỮU',
      "D - OWNERS' EQUITY",
      '411 + 412 + 413 + 414 + 415 + 416 + 417 + 418 + 419 + 420',
      { level: 0 }
    ),
    sum(
      '411',
      '1. Vốn góp của chủ sở hữu',
      "1. Owners' contributed capital",
      '411a + 411b',
      { level: 2 }
    ),
    acc(
      '411a',
      '- Cổ phiếu phổ thông có quyền biểu quyết',
      '- Ordinary shares with voting rights',
      [net(['41111'], -1)],
      3
    ),
    acc(
      '411b',
      '- Cổ phiếu ưu đãi',
      '- Preference shares',
      [net(['41112'], -1)],
      3
    ),
    acc('412', '2. Thặng dư vốn', '2. Share premium', [net(['4112'], -1)]),
    acc(
      '413',
      '3. Quyền chọn chuyển đổi trái phiếu',
      '3. Bond conversion options',
      [net(['4113'], -1)]
    ),
    acc('414', '4. Vốn khác của chủ sở hữu', "4. Other owners' capital", [
      net(['4118'], -1),
    ]),
    acc(
      '415',
      '5. Cổ phiếu mua lại của chính mình (*)',
      '5. Treasury shares (*)',
      [net(['419'], -1)]
    ),
    acc(
      '416',
      '6. Chênh lệch đánh giá lại tài sản',
      '6. Asset revaluation differences',
      [net(['412'], -1)]
    ),
    acc('417', '7. Chênh lệch tỷ giá hối đoái', '7. Exchange differences', [
      net(['413'], -1),
    ]),
    acc('418', '8. Quỹ đầu tư phát triển', '8. Development investment fund', [
      net(['414'], -1),
    ]),
    acc(
      '419',
      '9. Quỹ khác thuộc vốn chủ sở hữu',
      "9. Other funds within owners' equity",
      [net(['418'], -1)]
    ),
    sum(
      '420',
      '10. Lợi nhuận sau thuế chưa phân phối',
      '10. Undistributed profit after tax',
      '420a + 420b',
      { level: 2 }
    ),
    acc(
      '420a',
      '- LNST chưa phân phối lũy kế đến cuối kỳ trước',
      '- Undistributed profit to the end of the previous period',
      [net(['4211'], -1)],
      3
    ),
    acc(
      '420b',
      '- LNST chưa phân phối kỳ này',
      '- Undistributed profit of this period',
      [
        net(['4212', '911'], -1),
        // The year's profit not yet closed, as TT133's B01a-DNN 417.
        {
          rootTypes: ['Income', 'Expense'],
          measure: 'balance',
          side: 'net',
          sign: -1,
        },
      ],
      3
    ),
    sum(
      '440',
      'TỔNG CỘNG NGUỒN VỐN (440 = 300 + 400)',
      'TOTAL SOURCES OF FUNDS',
      '300 + 400',
      { level: 0, top: true }
    ),
  ],
  checks: [
    {
      id: 'assets-equal-sources',
      label: L(
        'Tổng cộng tài sản = Tổng cộng nguồn vốn (280 = 440)',
        'Total assets = total sources of funds (280 = 440)'
      ),
      lines: ['280', '440'],
    },
  ],
};

/* ------------------------------------------------------------------ */
/* B02-DN, Báo cáo kết quả hoạt động kinh doanh                        */
/* ------------------------------------------------------------------ */

export const INTEREST_99 =
  "Circular 99's chart keeps interest inside 635 and 335, with no interest sub-account to read it from. Give the figure from the loan records, or open an account for interest numbered under 635 (such as 6351), and the owner ticks it on this form.";

export const VN_B02_DN: FormDefinition = {
  id: 'VN-B02-DN',
  country: 'Vietnam',
  name: L(
    'Báo cáo kết quả hoạt động kinh doanh (Mẫu số B02-DN)',
    'Income statement (form B02-DN)'
  ),
  basis: 'Thông tư 99/2025/TT-BTC, Điều 17 và Phụ lục IV, Mẫu số B02-DN',
  status: 'preview',
  statusNote: `${TT99_NOTE} B02-DN: 21 (investment property sold), 24 (interest) and 70/71 (earnings per share) are empty, each with its reason.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'CHỈ TIÊU', code: 'Mã số', note: 'Thuyết minh' },
  // 621–627 (production costs) are closed into 154, not 911: on B02-DN
  // through 632.
  coverage: {
    rootTypes: ['Income', 'Expense'],
    exclude: ['621', '622', '623', '627'],
  },
  appliesTo: TT99_APPLIES,
  lines: [
    acc(
      '01',
      '1. Doanh thu bán hàng và cung cấp dịch vụ',
      '1. Revenue from sales and services',
      [{ prefixes: ['511'], measure: 'creditMovement', side: 'net' }],
      1
    ),
    acc(
      '02',
      '2. Các khoản giảm trừ doanh thu',
      '2. Revenue deductions',
      [
        moved(['521']),
        { prefixes: ['511'], measure: 'debitMovement', side: 'net' },
      ],
      1
    ),
    sum(
      '10',
      '3. Doanh thu thuần về bán hàng và cung cấp dịch vụ (10 = 01 - 02)',
      '3. Net revenue',
      '01 - 02'
    ),
    acc(
      '11',
      '4. Giá vốn hàng bán',
      '4. Cost of goods sold',
      [moved(['632'])],
      1
    ),
    sum(
      '20',
      '5. Lợi nhuận gộp về bán hàng và cung cấp dịch vụ (20 = 10 - 11)',
      '5. Gross profit',
      '10 - 11'
    ),
    none(
      '21',
      '6. Lãi/lỗ của hoạt động bán, thanh lý bất động sản đầu tư',
      '6. Gain/loss on selling investment property',
      "The sale of investment property is inside 511 and 632 (Circular 99's chart has no sub-account for it): its revenue is in 01 and its cost in 11. Give the figure from the property's records.",
      1
    ),
    acc(
      '22',
      '7. Doanh thu hoạt động tài chính',
      '7. Financial income',
      [moved(['515'], -1)],
      1
    ),
    acc(
      '23',
      '8. Chi phí tài chính',
      '8. Financial expenses',
      [moved(['635'])],
      1
    ),
    {
      ...none(
        '24',
        '- Trong đó: Chi phí đi vay',
        '- Of which: borrowing costs',
        INTEREST_99
      ),
      memo: true,
      interest: 'expense',
    },
    acc(
      '25',
      '9. Chi phí bán hàng',
      '9. Selling expenses',
      [moved(['641'])],
      1
    ),
    acc(
      '26',
      '10. Chi phí quản lý doanh nghiệp',
      '10. General and administrative expenses',
      [moved(['642'])],
      1
    ),
    sum(
      '30',
      '11. Lợi nhuận thuần từ hoạt động kinh doanh {30 = 20 + 21 + 22 - (23 + 25 + 26)}',
      '11. Operating profit',
      '20 + 21 + 22 - 23 - 25 - 26'
    ),
    acc('31', '12. Thu nhập khác', '12. Other income', [moved(['711'], -1)], 1),
    acc('32', '13. Chi phí khác', '13. Other expenses', [moved(['811'])], 1),
    sum(
      '40',
      '14. Lợi nhuận khác (40 = 31 - 32)',
      '14. Other profit',
      '31 - 32'
    ),
    sum(
      '50',
      '15. Tổng lợi nhuận kế toán trước thuế (50 = 30 + 40)',
      '15. Profit before tax',
      '30 + 40'
    ),
    acc(
      '51',
      '16. Chi phí thuế TNDN hiện hành',
      '16. Current corporate income tax expense',
      [moved(['8211'])],
      1
    ),
    acc(
      '52',
      '17. Chi phí thuế TNDN hoãn lại',
      '17. Deferred corporate income tax expense',
      [moved(['8212'])],
      1
    ),
    sum(
      '60',
      '18. Lợi nhuận sau thuế thu nhập doanh nghiệp (60 = 50 - 51 - 52)',
      '18. Profit after tax',
      '50 - 51 - 52',
      { level: 0, top: true }
    ),
    {
      ...none(
        '70',
        '19. Lãi cơ bản trên cổ phiếu (*)',
        '19. Basic earnings per share (*)',
        "Only for a joint-stock company (the form's note): earnings per share need the weighted number of shares, which Pacioli does not keep.",
        1
      ),
      memo: true,
    },
    {
      ...none(
        '71',
        '20. Lãi suy giảm trên cổ phiếu (*)',
        '20. Diluted earnings per share (*)',
        "Only for a joint-stock company (the form's note): earnings per share need the weighted number of shares, which Pacioli does not keep.",
        1
      ),
      memo: true,
    },
  ],
};

/* ------------------------------------------------------------------ */
/* B03-DN, Báo cáo lưu chuyển tiền tệ (indirect)                       */
/* ------------------------------------------------------------------ */

/**
 * B03-DN (phương pháp gián tiếp) has B03-DNN's lines under other codes, and
 * splits a few: the figures are #28's (get_cash_flow_statement), laid out as
 * TT133's B03-DNN lays them (see there), with these differences:
 * - 08 is the profit before working capital changes, 01 + 02 + … + 07 (the
 *   form's formula), and 20 = 08 + 09 + … + 17;
 * - investing: 23/24 loans and debt instruments (and every other investing
 *   account but equity), 25/26 equity investments (221, 222, 228), 27
 *   interest and dividends received (in operating in #28: empty);
 * - financing: 35 finance lease principal (3412), 36 dividends paid,
 *   including those paid through 332 (Circular 99's dividends payable,
 *   which #28 leaves unclassified), so 332 is out of 11, 16 and 17.
 * 06 and 14 (borrowing costs) are empty, as TT133's 07 and 15.
 * The direct method (B03-DN's other layout) is not built: #28 is indirect.
 */
const EQUITY_INVESTMENTS = ['221', '222', '228'];
const DIVIDENDS_PAYABLE = ['332'];
const FINANCE_LEASE = ['3412'];
type CashFlowTerm = import('./types').CashFlowTerm;
const cfLine = (code: string): CashFlowTerm[] => {
  const l = VN_B03_DNN.lines.find((x) => x.code === code);
  if (!l || l.source.kind !== 'cashFlow')
    throw new Error(`B03-DNN ${code} is not a cash flow line`);
  return l.source.terms;
};
const tt133Line = (code: string): FormLine => {
  const l = VN_B03_DNN.lines.find((x) => x.code === code);
  if (!l) throw new Error(`B03-DNN has no line ${code}`);
  return l;
};
/** B03-DNN's line `from`, as B03-DN's `code` in the form's own words. */
const as = (
  from: string,
  code: string,
  local: string,
  en: string,
  level = 2
): FormLine => ({
  ...tt133Line(from),
  code,
  label: L(local, en),
  level,
});
const cf = (
  code: string,
  local: string,
  en: string,
  terms: CashFlowTerm[],
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  source: { kind: 'cashFlow', terms },
});
/** 332's movements are dividends paid (36), never other receipts or payments. */
const withoutDividendsPayable = (terms: CashFlowTerm[]): CashFlowTerm[] =>
  terms.map((t) => ({
    ...t,
    exclude: [...(t.exclude ?? []), ...DIVIDENDS_PAYABLE],
  }));
const NOT_INVESTING_SPLIT = ['fixedAssets', 'fixedAssetDisposals'];
const TRADING_SECURITIES = ['121'];
/** On 21 and 22, as on B03-DNN. */
const INVESTMENT_PROPERTY = ['217'];

export const VN_B03_DN: FormDefinition = {
  id: 'VN-B03-DN',
  country: 'Vietnam',
  // core2 116-3: books starting mid-span are brought in once (60).
  openingBroughtIn: true,
  cashLines: true,
  name: L(
    'Báo cáo lưu chuyển tiền tệ (Theo phương pháp gián tiếp) (Mẫu số B03-DN)',
    'Cash flow statement, indirect method (form B03-DN)'
  ),
  basis:
    'Thông tư 99/2025/TT-BTC, Điều 17 và Phụ lục IV, Mẫu số B03-DN (phương pháp gián tiếp)',
  status: 'preview',
  statusNote: `${TT99_NOTE} B03-DN: Pacioli's cash flow statement in the form's lines, as TT133's B03-DNN; 06, 14 (borrowing costs) and 27 (interest and dividends received, in operating) are empty; 21 to 36 show cash that moved, received and paid apart: a purchase on credit or a contribution in kind is on no line, and a loan the bank pays straight to a supplier is on 33 and on what it paid for (1.10); deferred tax is not on 15; dividends paid through 332 are on 36.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: { label: 'Chỉ tiêu', code: 'Mã số', note: 'Thuyết minh' },
  coverage: { rootTypes: [] },
  appliesTo: TT99_APPLIES,
  lines: [
    as('01', '01', '1. Lợi nhuận trước thuế', '1. Profit before tax', 1),
    as(
      '03',
      '02',
      '- Khấu hao TSCĐ và BĐSĐT',
      '- Depreciation of fixed assets and investment property'
    ),
    as('04', '03', '- Các khoản dự phòng', '- Provisions'),
    as(
      '05',
      '04',
      '- Lãi, lỗ chênh lệch tỷ giá hối đoái do đánh giá lại các khoản mục tiền tệ có gốc ngoại tệ',
      '- Exchange gains/losses on revaluing foreign-currency monetary items'
    ),
    as(
      '06',
      '05',
      '- Lãi, lỗ từ hoạt động đầu tư, tài chính',
      '- Gains/losses from investing and financing activities'
    ),
    {
      ...none('06', '- Chi phí đi vay', '- Borrowing costs', INTEREST_99),
      interest: 'expense',
    },
    as('08', '07', '- Các khoản điều chỉnh khác', '- Other adjustments'),
    sum(
      '08',
      '3. Lợi nhuận từ hoạt động kinh doanh trước thay đổi vốn lưu động',
      '3. Operating profit before working capital changes',
      '01 + 02 + 03 + 04 + 05 + 06 + 07'
    ),
    as(
      '10',
      '09',
      '- Tăng, giảm các khoản phải thu',
      '- Change in receivables'
    ),
    as('11', '10', '- Tăng, giảm hàng tồn kho', '- Change in inventories'),
    cf(
      '11',
      '- Tăng, giảm các khoản phải trả (Không kể lãi vay phải trả, thuế thu nhập doanh nghiệp phải nộp)',
      '- Change in payables (excluding interest payable and income tax payable)',
      withoutDividendsPayable(cfLine('12'))
    ),
    as(
      '13',
      '12',
      '- Tăng, giảm chi phí chờ phân bổ',
      '- Change in costs awaiting allocation'
    ),
    as(
      '14',
      '13',
      '- Tăng, giảm chứng khoán kinh doanh',
      '- Change in trading securities'
    ),
    {
      ...none(
        '14',
        '- Chi phí đi vay đã trả',
        '- Borrowing costs paid',
        INTEREST_99
      ),
      interest: 'paid',
    },
    // Task vn10: 8212 (deferred tax) isn't tax paid; cashLines.ts sets it
    // against 243 and 347.
    acc(
      '15',
      '- Thuế thu nhập doanh nghiệp đã nộp',
      '- Corporate income tax paid',
      [
        { prefixes: ['8211'], measure: 'movement', side: 'net', sign: -1 },
        { prefixes: ['3334'], measure: 'movement', side: 'net', sign: -1 },
      ]
    ),
    cf(
      '16',
      '- Tiền thu khác từ hoạt động kinh doanh',
      '- Other cash received from operating activities',
      withoutDividendsPayable(cfLine('17'))
    ),
    cf(
      '17',
      '- Tiền chi khác cho hoạt động kinh doanh',
      '- Other cash paid for operating activities',
      withoutDividendsPayable(cfLine('18'))
    ),
    sum(
      '20',
      'Lưu chuyển tiền thuần từ hoạt động kinh doanh',
      'Net cash from operating activities',
      '08 + 09 + 10 + 11 + 12 + 13 + 14 + 15 + 16 + 17',
      { level: 0 }
    ),
    as(
      '21',
      '21',
      '1. Tiền chi để mua sắm, xây dựng TSCĐ và các tài sản dài hạn khác',
      '1. Purchase and construction of fixed assets and other non-current assets'
    ),
    as(
      '22',
      '22',
      '2. Tiền thu từ thanh lý, nhượng bán TSCĐ và các tài sản dài hạn khác',
      '2. Proceeds from disposals of fixed assets and other non-current assets'
    ),
    cf(
      '23',
      '3. Tiền chi cho vay, mua các công cụ nợ của đơn vị khác',
      '3. Loans made and debt instruments of other entities bought',
      [
        {
          from: 'investing',
          excludeLines: NOT_INVESTING_SPLIT,
          exclude: [
            ...TRADING_SECURITIES,
            ...INVESTMENT_PROPERTY,
            ...EQUITY_INVESTMENTS,
          ],
          side: 'out',
        },
      ]
    ),
    cf(
      '24',
      '4. Tiền thu hồi cho vay, bán lại các công cụ nợ của đơn vị khác',
      '4. Loans recovered and debt instruments of other entities sold',
      [
        {
          from: 'investing',
          excludeLines: NOT_INVESTING_SPLIT,
          exclude: [
            ...TRADING_SECURITIES,
            ...INVESTMENT_PROPERTY,
            ...EQUITY_INVESTMENTS,
          ],
          side: 'in',
        },
      ]
    ),
    cf(
      '25',
      '5. Tiền chi đầu tư góp vốn vào đơn vị khác',
      '5. Equity investments in other entities',
      [
        {
          from: 'investing',
          excludeLines: NOT_INVESTING_SPLIT,
          prefixes: EQUITY_INVESTMENTS,
          side: 'out',
        },
      ]
    ),
    cf(
      '26',
      '6. Tiền thu hồi đầu tư góp vốn vào đơn vị khác',
      '6. Equity investments in other entities recovered',
      [
        {
          from: 'investing',
          excludeLines: NOT_INVESTING_SPLIT,
          prefixes: EQUITY_INVESTMENTS,
          side: 'in',
        },
      ]
    ),
    none(
      '27',
      '7. Tiền thu lãi cho vay, cổ tức và lợi nhuận được chia',
      '7. Interest, dividends and profit shares received',
      "#28 keeps interest and dividends received in operating (they are in 01 and the working capital lines), as TT133's B03-DNN 25."
    ),
    sum(
      '30',
      'Lưu chuyển tiền thuần từ hoạt động đầu tư',
      'Net cash from investing activities',
      '21 + 22 + 23 + 24 + 25 + 26 + 27',
      { level: 0 }
    ),
    as(
      '31',
      '31',
      '1. Tiền thu từ phát hành cổ phiếu, nhận vốn góp của chủ sở hữu',
      "1. Shares issued and owners' capital received"
    ),
    as(
      '32',
      '32',
      '2. Tiền trả lại vốn góp cho các chủ sở hữu, mua lại cổ phiếu đã phát hành',
      "2. Capital returned to owners and the company's own shares bought back"
    ),
    as('33', '33', '3. Tiền thu từ đi vay', '3. Borrowings received'),
    cf('34', '4. Tiền trả nợ gốc vay', '4. Borrowings repaid', [
      {
        from: 'financing',
        lines: ['borrowings'],
        exclude: FINANCE_LEASE,
        side: 'out',
      },
    ]),
    cf(
      '35',
      '5. Tiền trả nợ gốc thuê tài chính',
      '5. Finance lease principal paid',
      [
        {
          from: 'financing',
          lines: ['borrowings'],
          prefixes: FINANCE_LEASE,
          side: 'out',
        },
      ]
    ),
    cf(
      '36',
      '6. Cổ tức, lợi nhuận đã trả cho chủ sở hữu',
      '6. Dividends and profits paid to owners',
      [
        ...cfLine('35'),
        { from: 'workingCapital', prefixes: DIVIDENDS_PAYABLE },
        // #28 does not know 332 (Circular 99's own): it is unclassified.
        { from: 'unclassified', prefixes: DIVIDENDS_PAYABLE },
      ]
    ),
    sum(
      '40',
      'Lưu chuyển tiền thuần từ hoạt động tài chính',
      'Net cash from financing activities',
      '31 + 32 + 33 + 34 + 35 + 36',
      { level: 0 }
    ),
    sum(
      '50',
      'Lưu chuyển tiền thuần trong kỳ (50 = 20 + 30 + 40)',
      'Net cash flow for the period',
      '20 + 30 + 40',
      { level: 0 }
    ),
    as(
      '60',
      '60',
      'Tiền và tương đương tiền đầu kỳ',
      'Cash and cash equivalents at the start',
      0
    ),
    as(
      '61',
      '61',
      'Ảnh hưởng của thay đổi tỷ giá hối đoái quy đổi ngoại tệ',
      'Effect of exchange rate changes',
      0
    ),
    sum(
      '70',
      'Tiền và tương đương tiền cuối kỳ (70 = 50 + 60 + 61)',
      'Cash and cash equivalents at the end',
      '50 + 60 + 61',
      { level: 0, top: true }
    ),
    tt133Line('K50'),
    {
      code: 'K110',
      label: L(
        'Tiền và tương đương tiền trên B01-DN (110)',
        'Cash and cash equivalents on B01-DN (110)'
      ),
      level: 0,
      checkOnly: true,
      source: {
        kind: 'accounts',
        terms: [
          { prefixes: ['111', '112', '113'], measure: 'balance', side: 'net' },
        ],
      },
    },
    // core2 r124: 60 = B01-DN's opening 110 (the book-start opening entry
    // on the first day in it).
    {
      code: 'K60',
      label: L(
        'Tiền và tương đương tiền trên B01-DN (110), số đầu năm',
        'Cash and cash equivalents on B01-DN (110), beginning of year'
      ),
      level: 0,
      checkOnly: true,
      source: {
        kind: 'accounts',
        terms: [
          {
            prefixes: ['111', '112', '113'],
            measure: 'openingBalance',
            side: 'net',
          },
        ],
      },
    },
  ],
  checks: [
    {
      ...VN_B03_DNN.checks!.find((c) => c.id === 'net-cash-equals-cash-flow')!,
    },
    {
      id: 'closing-cash-equals-b01',
      label: L(
        'Tiền cuối kỳ = B01-DN Mã số 110 (70 = 110)',
        'Closing cash = B01-DN line 110 (70 = 110)'
      ),
      lines: ['70', 'K110'],
    },
    {
      id: 'opening-cash-equals-b01',
      label: L(
        'Tiền đầu kỳ (60) bằng B01-DN mã số 110, số đầu năm',
        "Opening cash (60) equals B01-DN line 110's beginning of year"
      ),
      lines: ['60', 'K60'],
      booksStartLateNote: L(
        'Sổ sách bắt đầu ngày {date}, sau ngày đầu năm: không so sánh được mã số 60 với số đầu năm của B01-DN.',
        "The books start on {date}, after the year's start: 60 can't be compared with B01-DN's beginning of year."
      ),
    },
  ],
};

export const VN_TT99_FORMS: readonly FormDefinition[] = [
  VN_B01_DN,
  VN_B02_DN,
  VN_B03_DN,
];
