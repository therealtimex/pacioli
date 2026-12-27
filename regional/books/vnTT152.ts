/**
 * Pacioli (#112 part 1, task 112): the books of Vietnam's household
 * businesses (hộ kinh doanh) under Circular 152/2025 (Thông tư
 * 152/2025/TT-BTC, in force 1 January 2026), the revenue books:
 *
 * - S1a-HKD, Sổ doanh thu bán hàng hóa, dịch vụ (Art. 4: a household not
 *   subject to VAT or PIT): A Ngày tháng, B Diễn giải, 1 Số tiền, per
 *   business location and declaration period, per transaction "hoặc theo
 *   định kỳ" (here, a line per day of till takings: Q-112-3);
 * - S2a-HKD's revenue part (Art. 5: VAT and PIT as a % of revenue): A Số
 *   hiệu, B Ngày, tháng, C Diễn giải, 1 Số tiền, in groups of business lines
 *   ("1. Ngành nghề …"), each with its "Tổng cộng (1)", "Thuế GTGT" and
 *   "Thuế TNCN", then the totals payable. #134 (task hh2): the tax rows
 *   carry the preview's figures (agent-tools/householdTax.ts), the groups
 *   being the sector groups the owner chose for the year.
 *
 * r131 (#112, core2): the other books, as previews, read from the same
 * text:
 *
 * - Art. 6 (VAT as a % of revenue, PIT on taxable income): S2b-HKD, the
 *   revenue by business line with each group's VAT; S2c-HKD, revenue and
 *   "chi phí hợp lý" in six kinds a–đ, e, the difference and the PIT;
 *   S2d-HKD, materials and goods with what goes out at the period's
 *   weighted average; S2e-HKD, cash and non-term deposits;
 * - Art. 7 (other taxes: export and import, excise, resource,
 *   environmental protection, land use), on top of the status's books:
 *   S3a-HKD.
 *
 * Source (#140, task hh6): the circular's signed text in the Official
 * Gazette (Công báo No. 51, 23/01/2026, pp. 77–90), each book's layout
 * compared with it: titles, columns, rows and line names agree (S2a-HKD's
 * column B is "Ngày, tháng", with the comma, as the form has it). S2c's
 * cost kinds a)–e) are vnMicro's words, shortened from the form's (b and d
 * end early); S3a-HKD is Pacioli's own reading of its columns, said in its
 * note. No firm or vendor is named as a source (v0.4.8 milestone R1).
 */
import type { Label } from '../forms/types';
import { HOUSEHOLD_GAZETTE } from '../vnHousehold';
import { MICRO_COST_KIND_WORDS } from '../vnMicro';
import type { AccountingBookDefinition, BookColumnSpec } from './types';

const L = (local: string, en: string): Label => ({ local, en });

const BASIS = 'Thông tư 152/2025/TT-BTC, Phụ lục (mẫu sổ)';
const SOURCE: AccountingBookDefinition['source'] = {
  text: 'Thông tư 152/2025/TT-BTC with its forms, the signed text in the Official Gazette (Công báo No. 51, 23/01/2026)',
  url: HOUSEHOLD_GAZETTE.tt152,
  kind: 'primary',
};
/** #140 (task hh6): each book's note opens with where its layout was read. */
const READ_ON =
  'Layout read from Circular 152/2025’s signed text in the Official Gazette (Công báo No. 51, 23/01/2026).';
const ONE_LOCATION =
  'One business location (the company) until a location is kept on till sessions and invoices.';
const Q_112_3 =
  'Q-112-3 is open: till takings are one line per day (the circular allows a line per transaction "hoặc theo định kỳ"); whether accountants expect one per till session instead is not yet answered.';
/** #134 (task hh2): the tax preview's words in S2a-HKD and S2b-HKD. */
const HOUSEHOLD_TAX_NOTE =
  "The tax rows are a preview (#134), read from Law 48/2024 Art. 12(2), Law 109/2025 Art. 7(3), Circular 69/2025 Appendix I and Decree 68/2026 Art. 3–4 (regional/vnHouseholdTax.ts): once the year's revenue is over 1 billion đồng, VAT is on all of it and PIT on the part above the 1-billion allowance, worked out cumulatively over the calendar year (a period's tax is the year's to its last day less the year's to the day before it), the allowance spread as the owner chose or, until they choose, highest PIT rate first (Decree 68 Art. 4(3)). The groups are the sector groups the owner chose for each business line (the item's Item.businessLine); a line with no group keeps its own group with no figure (Circular 69 Art. 5(2) in words), and the totals say they are incomplete. VAT is at the full rate, and a row says so, except for the revenue the owner entered as invoiced with the temporary cut to 31/12/2026 (Decree 174/2025): then the full VAT and what the cut took off are rows too (#188). Where goods sold in 2026 with the cut come back in a later period, only the reduced VAT comes off, and a row says how much is in the VAT for it. Pacioli doesn't check that a sale can have the cut. A year outside the table (2026 and 2027) has no figure. Not checked by an accountant; Pacioli files nothing.";
const householdTaxRows = (
  taxes: 'vatAndPit' | 'vatOnly'
): NonNullable<
  NonNullable<AccountingBookDefinition['revenueGroups']>['householdTax']
> => ({
  taxes,
  groupHeading: L('Nhóm ngành nghề', 'Sector group'),
  noGroup: L('Chưa chọn nhóm ngành nghề', 'No sector group chosen'),
  yearNotInTable: L(
    'Năm ngoài bảng thuế suất (có năm 2026 và 2027)',
    'Year not in the rate table (2026 and 2027)'
  ),
  // Task vn12 (#188): under the VAT payable, while the cut is in force.
  vatCut: L(
    'Chưa trừ phần giảm thuế GTGT đến 31/12/2026 (Nghị định 174/2025): có thể tới 1/5 không phải nộp, nếu hóa đơn ghi số được giảm',
    'The VAT cut to 31/12/2026 isn’t taken off (Decree 174/2025): up to a fifth may not be owed, if the invoice shows the cut'
  ),
  vatCutBack: L(
    'Chưa trừ phần giảm thuế GTGT đến 31/12/2026 (Nghị định 174/2025): nếu đã khai có trừ phần này thì số được giảm lại ít hơn',
    'The VAT cut to 31/12/2026 isn’t taken off (Decree 174/2025): if you filed with it, less comes back'
  ),
  vatFull: L(
    'Trước khi giảm: thuế GTGT theo tỷ lệ đầy đủ',
    'Before the cut: VAT at the full rate'
  ),
  vatCutOff: L(
    'Đã trừ phần giảm thuế GTGT theo doanh thu chủ hộ nhập là đã lập hóa đơn có giảm (Nghị định 174/2025)',
    'The VAT cut taken off, for the revenue the owner entered as invoiced with it (Decree 174/2025)'
  ),
  vatCutRest: L(
    'Một phần doanh thu tính theo tỷ lệ đầy đủ: chưa nhập số, số đã nhập không còn khớp với sổ, hoặc các ngày của sổ này chỉ là một phần của kỳ đã nhập',
    'Some revenue is at the full rate: nothing is entered for it, the amount no longer fits the books, or this book’s dates cover only part of the period entered'
  ),
  vatCutReturned: L(
    'Đã gồm phần thuế GTGT không được trừ lại, vì hàng bán năm 2026 có giảm thuế bị trả lại (Nghị định 174/2025)',
    'Included: VAT that doesn’t come off again, because goods sold in 2026 with the cut came back (Decree 174/2025)'
  ),
  vatFullRate: L('Thuế GTGT theo tỷ lệ đầy đủ', 'VAT at the full rate'),
  pitOnIncome: L(
    'Theo thu nhập tính thuế (sổ S2c-HKD)',
    'On taxable income (S2c-HKD)'
  ),
  incomplete: L(
    'chưa đủ: còn doanh thu chưa có thuế suất',
    'incomplete: some revenue has no rate'
  ),
});

const APPLIES: AccountingBookDefinition['appliesTo'] = {
  country: 'Vietnam',
  organizationTypes: ['household'],
};

/** S1a-HKD, Sổ doanh thu bán hàng hóa, dịch vụ. */
export const VN_S1A_HKD: AccountingBookDefinition = {
  id: 'VN-S1a-HKD',
  country: 'Vietnam',
  name: L('Sổ doanh thu bán hàng hóa, dịch vụ', 'Sales revenue book'),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} For a household not subject to VAT or PIT (Art. 4). Revenue is the revenue accounts' (511) credits − debits, a return reducing it: a line per day of till sales and one per other document (an invoice outside the till, a journal entry). ${Q_112_3} ${ONE_LOCATION}`,
  reads: { kind: 'revenue', accounts: ['511'], lines: 'tillDay' },
  columns: [
    {
      key: 'postingDate',
      code: 'A',
      label: L('Ngày tháng', 'Date'),
    },
    {
      key: 'description',
      code: 'B',
      label: L('Diễn giải', 'Description'),
    },
    { key: 'amount', code: '1', label: L('Số tiền', 'Amount') },
  ],
  rows: { total: L('Tổng cộng', 'Total') },
  headings: { location: L('Địa điểm kinh doanh', 'Business location') },
  appliesTo: APPLIES,
};

/** S2a-HKD, with the tax preview's figures (#134). */
export const VN_S2A_HKD: AccountingBookDefinition = {
  id: 'VN-S2a-HKD',
  country: 'Vietnam',
  // #134: with its tax rows, the whole form (no longer its revenue part).
  name: L(
    'Sổ doanh thu bán hàng hóa, dịch vụ',
    'Sales revenue book by sector group, with VAT and PIT'
  ),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} For a household paying VAT and PIT as a % of revenue (Art. 5): the revenue by sector group, each with its VAT and PIT. ${HOUSEHOLD_TAX_NOTE} An invoice's revenue is shared by its lines' amounts; revenue with no item (a journal entry) or an item with no line is "(chưa phân ngành nghề)". ${Q_112_3} ${ONE_LOCATION}`,
  reads: {
    kind: 'revenue',
    accounts: ['511'],
    lines: 'tillDay',
    groupBy: 'businessLine',
  },
  columns: [
    {
      key: 'voucherNo',
      code: 'A',
      label: L('Số hiệu', 'Number'),
      group: L('Chứng từ', 'Voucher'),
    },
    {
      key: 'voucherDate',
      code: 'B',
      label: L('Ngày, tháng', 'Date'),
      group: L('Chứng từ', 'Voucher'),
    },
    {
      key: 'description',
      code: 'C',
      label: L('Diễn giải', 'Description'),
    },
    { key: 'amount', code: '1', label: L('Số tiền', 'Amount') },
  ],
  rows: { total: L('Tổng cộng (1)', 'Total (1)') },
  revenueGroups: {
    total: L('Tổng cộng (1)', 'Total (1)'),
    vat: L('Thuế GTGT', 'VAT'),
    pit: L('Thuế TNCN', 'PIT'),
    payableHeading: L('Tổng số thuế phải nộp', 'Total tax payable'),
    payableVat: L('Tổng số thuế GTGT phải nộp', 'Total VAT payable'),
    payablePit: L('Tổng số thuế TNCN phải nộp', 'Total PIT payable'),
    taxNotConfirmed: L(
      'Chưa xác nhận thuế suất (Nghị định 68/2026)',
      'Rates not confirmed (Decree 68/2026)'
    ),
    householdTax: householdTaxRows('vatAndPit'),
  },
  headings: { businessLine: L('Ngành nghề', 'Business line') },
  appliesTo: APPLIES,
};

/* ------------------------------------------------------------------ */
/* r131 (#112, core2): Art. 6's books and Art. 7's S3a-HKD              */
/* ------------------------------------------------------------------ */

const col = (
  key: BookColumnSpec['key'],
  code: string,
  local: string,
  en: string,
  group?: Label
): BookColumnSpec => ({
  key,
  code,
  label: L(local, en),
  ...(group ? { group } : {}),
});
const VOUCHER = L('Chứng từ', 'Voucher');
const voucherColumns = [
  col('voucherNo', 'A', 'Số hiệu', 'Number', VOUCHER),
  col('voucherDate', 'B', 'Ngày, tháng', 'Date', VOUCHER),
  col('description', 'C', 'Diễn giải', 'Description'),
];
const TAXABLE_INCOME =
  'For a household paying VAT as a % of revenue and PIT on taxable income (Art. 6).';
const DECREE_68 = L(
  'Chưa xác nhận thuế suất (Nghị định 68/2026)',
  'Rates not confirmed (Decree 68/2026)'
);

/** S2b-HKD, Sổ doanh thu bán hàng hóa, dịch vụ (Art. 6, the VAT). */
export const VN_S2B_HKD: AccountingBookDefinition = {
  id: 'VN-S2b-HKD',
  country: 'Vietnam',
  name: L(
    'Sổ doanh thu bán hàng hóa, dịch vụ',
    'Sales revenue book by business line (VAT)'
  ),
  basis: `${BASIS}, Điều 6 (Mẫu số S2b-HKD)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} ${TAXABLE_INCOME} S2a-HKD's revenue by sector group, each group with its "Tổng cộng (n)" and its VAT only (the PIT is S2c-HKD's, on the income), then "Tổng số thuế GTGT phải nộp". ${HOUSEHOLD_TAX_NOTE} Revenue with no item, or an item with no line, is "(chưa phân ngành nghề)". ${Q_112_3} ${ONE_LOCATION}`,
  reads: {
    kind: 'revenue',
    accounts: ['511'],
    lines: 'tillDay',
    groupBy: 'businessLine',
  },
  columns: [...voucherColumns, col('amount', '1', 'Số tiền', 'Amount')],
  rows: { total: L('Tổng cộng', 'Total') },
  revenueGroups: {
    total: L('Tổng cộng', 'Total'),
    vat: L('Thuế GTGT', 'VAT'),
    payableHeading: L('Tổng số thuế GTGT phải nộp', 'Total VAT payable'),
    payableVat: L('Tổng số thuế GTGT phải nộp', 'Total VAT payable'),
    taxNotConfirmed: DECREE_68,
    numberTotals: true,
    householdTax: householdTaxRows('vatOnly'),
  },
  headings: { businessLine: L('Ngành nghề', 'Business line') },
  appliesTo: APPLIES,
};

const COST_KINDS = ['a', 'b', 'c', 'd', 'đ', 'e'] as const;

/** S2c-HKD, Sổ chi tiết doanh thu, chi phí (Art. 6, the PIT). */
export const VN_S2C_HKD: AccountingBookDefinition = {
  id: 'VN-S2c-HKD',
  country: 'Vietnam',
  name: L('Sổ chi tiết doanh thu, chi phí', 'Revenue and costs book'),
  basis: `${BASIS}, Điều 6 (Mẫu số S2c-HKD)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} ${TAXABLE_INCOME} "1. Doanh thu bán hàng hóa, dịch vụ" is the sales revenue accounts' (511) credits − debits, a line per document, as the form's line 1 says; financial income (515) and other income (711) are not in it (Q-112-6). "2. Chi phí hợp lý" is the cost accounts' debits − credits (632, 635, 642, 811), a line per document, in the form's six kinds a–đ, e, each posting's kind read from its other side as in S2b-DNSN (Pacioli's map, Q-116-6). Whether a cost is "hợp lý" (deductible) is the tax law's, which this book does not judge: a fine in 811 is in e (Q-112-6). "3. Chênh lệch" = (1) − (2). "4. Tổng số thuế TNCN phải nộp" = (3) × the rate, a preview (#136): the rate is 15%, 17% or 20% by the year's revenue to the book's last day (Law 109/2025 Art. 7(2)), with no 1 billion allowance, and the figure is 0 on a loss or while the year's revenue is 1 billion or less (Decree 68/2026 Art. 4(1), 4(5)(b)). That is Pacioli's reading, not yet checked by an accountant (VN-Q2). Decree 398/2026's 30% off (tax years 2026–2027, the year's revenue up to 10 billion) is on a row of its own under it. A year outside Pacioli's household tax table says the rate isn't confirmed instead of a figure. Closing entries, and an opening entry that starts the books on the period's first day, are not revenue or costs. The owner's own money (issue 138) comes beside the form, not in it: what they put in and took out, each with its rule (Decree 68/2026 Art. 6(2)(a), (c), (g)), and entries whose words may mean it but that are booked as costs or revenue; those stay counted until they are corrected. ${ONE_LOCATION}`,
  reads: {
    kind: 'costs',
    revenue: ['511'],
    expense: ['632', '635', '642', '811'],
    costMap: 'vnMicro',
  },
  columns: [...voucherColumns, col('amount', '1', 'Số tiền', 'Amount')],
  rows: { total: L('Cộng', 'Total') },
  costKinds: COST_KINDS.map((k) => ({
    key: k,
    label: L(
      `${k}) ${MICRO_COST_KIND_WORDS[k].vi}`,
      `${k}) ${MICRO_COST_KIND_WORDS[k].en}`
    ),
  })),
  costRows: {
    revenue: L(
      '1. Doanh thu bán hàng hóa, dịch vụ',
      '1. Sales of goods and services'
    ),
    costs: L('2. Chi phí hợp lý', '2. Allowable costs'),
    total: L('Cộng', 'Total'),
    costsTotal: L(
      'Cộng (a + b + c + d + đ + e)',
      'Total (a + b + c + d + đ + e)'
    ),
    outside: L(
      'Chi phí không thuộc các loại trên',
      "Costs outside this book's kinds"
    ),
    letOff: 'letOff',
    difference: L(
      '3. Chênh lệch {(3) = (1) – (2)}',
      '3. Difference {(3) = (1) – (2)}'
    ),
    tax: L(
      '4. Tổng số thuế TNCN phải nộp {(4) = (3) x thuế suất}',
      '4. Total PIT payable {(4) = (3) x the rate}'
    ),
    taxNotConfirmed: DECREE_68,
    taxReduction: L(
      'Số thuế TNCN được giảm 30% (Nghị định 398/2026)',
      'PIT reduced by 30% (Decree 398/2026)'
    ),
  },
  ownerMoney: true,
  headings: {},
  appliesTo: APPLIES,
};

const IN = L('Nhập', 'In');
const OUT = L('Xuất', 'Out');
const ON_HAND = L('Tồn', 'On hand');

/** S2d-HKD, Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa (Art. 6). */
export const VN_S2D_HKD: AccountingBookDefinition = {
  id: 'VN-S2d-HKD',
  country: 'Vietnam',
  name: L(
    'Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa',
    'Materials, tools, products and goods book'
  ),
  basis: `${BASIS}, Điều 6 (Mẫu số S2d-HKD)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} ${TAXABLE_INCOME} S2c-DNSN's reading: one section per item (the form's "Tên vật liệu, dụng cụ, sản phẩm, hàng hóa") and store, from the stock ledger (items Pacioli tracks). Each period opens at the stock ledger's quantity and value. What comes in is at its value, its price (1) = value / quantity. What goes out is at the period's weighted average, the form's formula, per item and store: (opening value + value in) / (opening quantity + quantity in), each row's value (5) = (1) × (4), rounded to the đồng, the period's last issue taking the rest when it empties the stock. The difference from the ledger's own cost of what went out (Pacioli's FIFO or moving average) is on a row of its own, so the tie against the stock accounts holds (Q-112-4: may the household use the ledger's figure?). The form averages per item; with more than one store, the average here is per item and store.`,
  reads: { kind: 'stock' },
  columns: [
    ...voucherColumns,
    col('unit', 'D', 'Đơn vị tính', 'Unit'),
    col('unitPrice', '1', 'Đơn giá', 'Unit price'),
    col('inQuantity', '2', 'Số lượng', 'Quantity', IN),
    col('inValue', '3', 'Thành tiền', 'Value', IN),
    col('outQuantity', '4', 'Số lượng', 'Quantity', OUT),
    col('outValue', '5', 'Thành tiền', 'Value', OUT),
    col('balanceQuantity', '6', 'Số lượng', 'Quantity', ON_HAND),
    col('balanceValue', '7', 'Thành tiền', 'Value', ON_HAND),
    col('note', '8', 'Ghi chú', 'Note'),
  ],
  rows: {
    opening: L('Số dư đầu kỳ', 'At the start'),
    total: L('Cộng phát sinh trong kỳ', "The period's movements"),
    closing: L('Số dư cuối kỳ', 'At the end'),
  },
  stockRows: {
    priceDifference: L(
      'Chênh lệch giá xuất (bình quân gia quyền cả kỳ − giá trên sổ cái)',
      "Issue price difference (the period's weighted average − the ledger's)"
    ),
    vatInCost: L(
      'Thuế GTGT tính vào giá gốc',
      "VAT included in the goods' cost"
    ),
    discount: L('Chiết khấu trên hóa đơn', 'Discount on the invoice'),
  },
  headings: {
    item: L(
      'Tên vật liệu, dụng cụ, sản phẩm, hàng hóa',
      'Material, tool, product or goods'
    ),
    store: L('Kho', 'Store'),
  },
  appliesTo: APPLIES,
};

/** S2e-HKD, Sổ chi tiết tiền (Art. 6). */
export const VN_S2E_HKD: AccountingBookDefinition = {
  id: 'VN-S2e-HKD',
  country: 'Vietnam',
  name: L('Sổ chi tiết tiền', 'Cash and non-term deposits book'),
  basis: `${BASIS}, Điều 6 (Mẫu số S2e-HKD)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} ${TAXABLE_INCOME} S2d-DNSN's reading: two parts, cash (111, each fund) and non-term deposits (112, each account under 1121 or 1122, the form's "Ngân hàng…": the heading is the account's name, which should name the bank or payment provider). Column 1 is money received or deposited, column 2 paid or withdrawn. The form has no balance column, so each section's opening and closing are written in column 1 on their own rows, and the period's money in and out are each a row. Monetary gold (1113, 1123) and term deposits (128) are not in this book. A row of the owner's own money says so at the start of its description (issue 138).`,
  ownerMoney: true,
  reads: {
    kind: 'accounts',
    accounts: ['111', '112'],
    exclude: ['1113', '1123'],
    sectionBy: 'account',
  },
  columns: [
    ...voucherColumns,
    col(
      'inflow',
      '1',
      'Thu/Gửi vào',
      'In (received or deposited)',
      L('Số tiền', 'Amount')
    ),
    col(
      'outflow',
      '2',
      'Chi/Rút ra',
      'Out (paid or withdrawn)',
      L('Số tiền', 'Amount')
    ),
  ],
  rows: { total: L('Tổng trong kỳ', "The period's total") },
  parts: [
    {
      accounts: ['111'],
      heading: L('Tiền mặt', 'Cash'),
      rows: {
        opening: L('Tiền mặt đầu kỳ', 'Cash at the start'),
        totalIn: L('Tổng tiền thu vào trong kỳ', 'Cash received in the period'),
        totalOut: L('Tổng tiền chi ra trong kỳ', 'Cash paid in the period'),
        closing: L('Tiền mặt tồn cuối kỳ', 'Cash at the end'),
      },
    },
    {
      accounts: ['112'],
      heading: L('Tiền gửi không kỳ hạn', 'Non-term deposits'),
      rows: {
        opening: L('Tiền gửi đầu kỳ', 'Deposits at the start'),
        totalIn: L('Tổng gửi vào trong kỳ', 'Deposited in the period'),
        totalOut: L('Tổng tiền rút ra trong kỳ', 'Withdrawn in the period'),
        closing: L('Tiền gửi cuối kỳ', 'Deposits at the end'),
      },
    },
  ],
  headings: {},
  appliesTo: APPLIES,
};

/**
 * Art. 7's other taxes, by the household's (TT133) chart: excise 3332,
 * export and import 3333, resource 3336, land use 3337, environmental
 * protection 33381.
 */
export const HKD_OTHER_TAX_ACCOUNTS = ['3332', '3333', '3336', '3337', '33381'];

/** S3a-HKD, Sổ theo dõi nghĩa vụ thuế khác (Art. 7). */
export const VN_S3A_HKD: AccountingBookDefinition = {
  id: 'VN-S3a-HKD',
  country: 'Vietnam',
  name: L('Sổ theo dõi nghĩa vụ thuế khác', 'Other taxes book'),
  basis: `${BASIS}, Điều 7 (Mẫu số S3a-HKD)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${READ_ON} For a household with the other taxes Art. 7 names, on top of its status's books: excise (3332), export and import (3333), resource (3336), land use (3337) and environmental protection (33381). One section per tax account, with its opening, each row (the tax owed, a credit; paid or reduced, a debit), the total and the closing (credit − debit). The form's columns 1–10 (the taxable quantity, the absolute rate, the price per unit, the rate, and the tax by kind and by method) need a taxable quantity and base Pacioli does not keep; this book is Pacioli's reading, as S4c-DNSN: one section per tax instead of a column, its own columns 1–3.`,
  reads: {
    kind: 'accounts',
    accounts: HKD_OTHER_TAX_ACCOUNTS,
    sectionBy: 'account',
  },
  columns: [
    col('postingDate', 'A', 'Ngày tháng ghi sổ', 'Posting date'),
    col('description', 'B', 'Diễn giải', 'Description'),
    col('credit', '1', 'Số thuế phải nộp', 'Tax owed'),
    col('debit', '2', 'Số thuế đã nộp, được giảm', 'Tax paid or reduced'),
    col('creditBalance', '3', 'Số thuế còn phải nộp', 'Tax still owed'),
  ],
  rows: {
    opening: L('Số dư đầu kỳ', 'At the start'),
    total: L('Tổng cộng', 'Total'),
    closing: L('Số dư cuối kỳ', 'At the end'),
  },
  headings: { account: L('Loại thuế', 'Tax') },
  appliesTo: APPLIES,
};
