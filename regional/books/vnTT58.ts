/**
 * Pacioli (#116 round 116-2, lead core2-task r126): Vietnam's accounting
 * books for a micro-enterprise under Circular 58/2026 (TT58, doanh nghiệp
 * siêu nhỏ), as views over the ledger of the TT133 chart a micro company
 * keeps underneath (hidden): the revenue books S1-DNSN (Art. 5(2)),
 * S2a-DNSN (Art. 6(2), a) and S3a-DNSN (Art. 7(2), a), on #112's
 * `revenue` kind with the tax due from the ledger; the cash book S2d-DNSN
 * (Art. 6(2), d); and the VAT book S3b-DNSN (Art. 7(2), b).
 *
 * Which group keeps which book, and from which day, is the micro pack's
 * (regional/vnMicro.ts, MICRO_GROUPS); the engine reads a micro book only
 * over the days its group keeps it (agent-tools/books/microSpans.ts).
 *
 * Source: the forms, their rows and column letters, and the "Phương pháp
 * ghi sổ" as reproduced on expertis.vn (the Vietnamese text, read again
 * for this round), not the Official Gazette: every book says "secondary",
 * and is a preview until an accountant has reviewed it.
 */
import type { Label } from '../forms/types';
import type { AccountingBookDefinition, BookColumnSpec } from './types';
import { MICRO_COST_KIND_WORDS } from '../vnMicro';

const L = (local: string, en: string): Label => ({ local, en });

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

const BASIS = 'Thông tư 58/2026/TT-BTC';
const SOURCE: AccountingBookDefinition['source'] = {
  text: 'Thông tư 58/2026/TT-BTC (25/5/2026), the forms in the body of Art. 6 and 7, as reproduced on expertis.vn',
  url: 'https://expertis.vn/van-ban/thong-tu-58-2026-tt-btc-huong-dan-che-do-ke-toan-cho-doanh-nghiep-sieu-nho/',
  kind: 'secondary',
};
const SECONDARY =
  'Layout read from a reproduction of TT58 (expertis.vn), not from the Official Gazette: secondary.';
const APPLIES: AccountingBookDefinition['appliesTo'] = {
  country: 'Vietnam',
  organizationTypes: ['micro'],
};

const DOCUMENT = L('Hóa đơn, Chứng từ', 'Invoice or voucher');
const voucherNo = col('voucherNo', 'A', 'Số hiệu', 'Number', DOCUMENT);
const voucherDate = col('voucherDate', 'B', 'Ngày tháng', 'Date', DOCUMENT);
const description = col('description', 'C', 'Diễn giải', 'Description');

const RATE_NOT_SET = L(
  'Chưa xác định tỷ lệ % của ngành nghề này',
  "This business line's rate is not set"
);
const REVENUE_NOTE = `Revenue is the revenue accounts' (511) credits − debits, a return lowering it, a line per document (the circular allows "theo từng hóa đơn, chứng từ hoặc theo số tổng cộng"), in one group per kind of business (goods, services, letting, agents, production, digital content, other). The owner says once a year which kind each business line of the items is (Item.businessLine, free text; an invoice's revenue shared by its lines' amounts), and the heading names the lines it took. Each group's tax row is the revenue × the kind's rate (VAT: Law 48/2024 Art. 12(2)(b); CIT: Decree 320/2025 Art. 12(4)), a preview that posts nothing; a sales return takes its part off the kind its sale had in the sale's year. A line with no kind keeps its own group, revenue with no line is "(chưa phân ngành nghề)", and their tax rows say the rate is not set. The groups' tax is added up on its own row above the tax due; where the ledger holds another amount, a row says so. Closing entries are not revenue.`;
const workedOut = (tax: 'vat' | 'cit', account: string) => ({
  tax,
  label: L(
    `Thuế ${tax === 'vat' ? 'GTGT' : 'TNDN'} tính theo doanh thu ở trên`,
    `${tax.toUpperCase()} worked out from the revenue above`
  ),
  partLabel: L(
    `Thuế ${
      tax === 'vat' ? 'GTGT' : 'TNDN'
    } tính theo doanh thu ở trên, chưa đủ: còn doanh thu chưa tính được thuế này`,
    `${tax.toUpperCase()} worked out from the revenue above, not all of it: some revenue has no figure for this tax`
  ),
  notBooked: L(
    `Dòng dưới là số đã ghi vào sổ cái (tài khoản ${account}), khác với số tính ở trên. Pacioli không tự ghi số thuế này: hãy nhờ kế toán hoặc trợ lý ghi.`,
    `The line below is what the ledger holds (account ${account}), not the amount worked out above. Pacioli doesn't post this tax itself: your accountant or agent does.`
  ),
});
const FINANCIAL_INCOME = L(
  'Doanh thu tài chính (tài khoản 515), chưa tính vào số thuế TNDN ở trên; lãi tiền gửi, lãi cho vay cũng chịu thuế',
  'Financial income (account 515), not in the CIT above; interest on deposits and loans is taxed too'
);
/** Issue 279 (agent-tools/books/correctedTax.ts). */
const VAT_MOVED =
  " VAT that only moved between the company's own VAT accounts (held until payment, then due, or back for a refund) was not paid or refunded";
const TAX_DUE_NOTE = (tax: string, account: string) =>
  `The ${tax} rows are the ledger's ${account} (credit − debit): the balance before the period is what is payable at the start (1); in the period, a debit is paid (3) up to its entry's money credits (111, 112; a fine paid with it is not tax), unless the entry debits revenue (a sales return), and the rest is payable for the period (2);${
    tax === 'VAT' ? `${VAT_MOVED};` : ''
  } (4) = (1) + (2) − (3).`;
const revenueColumns = [
  voucherNo,
  col('voucherDate', 'B', 'Ngày, tháng', 'Date', DOCUMENT),
  description,
  col('amount', '1', 'Số tiền', 'Amount'),
];
const REVENUE_READS: AccountingBookDefinition['reads'] = {
  kind: 'revenue',
  accounts: ['511'],
  lines: 'document',
  groupBy: 'businessLine',
};
const GROUP_HEADING = L(
  'Nhóm hàng hóa, dịch vụ, ngành nghề',
  'Group of goods, services, business line'
);

/** S1-DNSN, Sổ doanh thu bán hàng hóa, dịch vụ (TT58 Art. 5(2)). */
export const VN_S1_DNSN: AccountingBookDefinition = {
  id: 'VN-S1-DNSN',
  country: 'Vietnam',
  name: L('Sổ doanh thu bán hàng hóa, dịch vụ', 'Sales revenue book'),
  basis: `${BASIS}, Điều 5 khoản 2 (Mẫu số S1-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For group 1 (VAT and CIT as a % of revenue). ${REVENUE_NOTE} The last rows, the VAT and the CIT payable, are the tax posted in the period: the ledger's 33311 and 3334 (credit − debit), a payment left out: a debit up to its entry's money credits (a fine paid with it is not tax), unless the entry debits revenue (a sales return).${VAT_MOVED}.`,
  reads: REVENUE_READS,
  columns: revenueColumns,
  rows: { total: L('Tổng cộng', 'Total') },
  revenueGroups: {
    total: L('Tổng cộng', 'Total'),
    vat: L('Thuế GTGT', 'VAT'),
    pit: L('Thuế TNDN', 'CIT'),
    taxNotConfirmed: RATE_NOT_SET,
    microTax: true,
    numberTotals: true,
  },
  taxDue: {
    money: ['111', '112'],
    returns: ['511'],
    financialIncome: FINANCIAL_INCOME,
    taxes: [
      {
        account: '33311',
        payable: L('Tổng số thuế GTGT phải nộp', 'Total VAT payable'),
        workedOut: workedOut('vat', '33311'),
      },
      {
        account: '3334',
        payable: L('Tổng số thuế TNDN phải nộp', 'Total CIT payable'),
        workedOut: workedOut('cit', '3334'),
      },
    ],
  },
  headings: { businessLine: GROUP_HEADING },
  appliesTo: APPLIES,
};

/** S2a-DNSN, Sổ doanh thu bán hàng hóa, dịch vụ (TT58 Art. 6(2), a). */
export const VN_S2A_DNSN: AccountingBookDefinition = {
  id: 'VN-S2a-DNSN',
  country: 'Vietnam',
  name: L('Sổ doanh thu bán hàng hóa, dịch vụ', 'Sales revenue book (VAT due)'),
  basis: `${BASIS}, Điều 6 khoản 2 điểm a (Mẫu số S2a-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For group 2 (VAT as a % of revenue, CIT on taxable income). ${REVENUE_NOTE} ${TAX_DUE_NOTE(
    'VAT',
    '33311'
  )}`,
  reads: REVENUE_READS,
  columns: revenueColumns,
  rows: { total: L('Tổng cộng', 'Total') },
  revenueGroups: {
    total: L('Tổng cộng', 'Total'),
    vat: L('Thuế GTGT', 'VAT'),
    taxNotConfirmed: RATE_NOT_SET,
    microTax: true,
    lettered: true,
    numberTotals: true,
  },
  taxDue: {
    money: ['111', '112'],
    returns: ['511'],
    movements: L('Số phát sinh trong kỳ', "The period's revenue"),
    taxes: [
      {
        account: '33311',
        workedOut: workedOut('vat', '33311'),
        opening: L(
          'Số thuế GTGT còn phải nộp đầu kỳ (1)',
          'VAT payable at the start (1)'
        ),
        payable: L(
          'Tổng số thuế GTGT phải nộp trong kỳ (2)',
          'VAT payable for the period (2)'
        ),
        paid: L(
          'Số thuế GTGT đã nộp trong kỳ (3)',
          'VAT paid in the period (3)'
        ),
        closing: L(
          'Số thuế GTGT còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
          'VAT payable at the end {(4) = (1) + (2) – (3)}'
        ),
      },
    ],
  },
  headings: { businessLine: GROUP_HEADING },
  appliesTo: APPLIES,
};

/** S3a-DNSN, Sổ doanh thu bán hàng hóa, dịch vụ (TT58 Art. 7(2), a). */
export const VN_S3A_DNSN: AccountingBookDefinition = {
  id: 'VN-S3a-DNSN',
  country: 'Vietnam',
  name: L('Sổ doanh thu bán hàng hóa, dịch vụ', 'Sales revenue book (CIT due)'),
  basis: `${BASIS}, Điều 7 khoản 2 điểm a (Mẫu số S3a-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For group 3 (VAT by deduction, CIT as a % of revenue). ${REVENUE_NOTE} ${TAX_DUE_NOTE(
    'CIT',
    '3334'
  )} "Đã nộp" is what was paid in the period, provisional payments included.`,
  reads: REVENUE_READS,
  columns: revenueColumns,
  rows: { total: L('Tổng cộng', 'Total') },
  revenueGroups: {
    total: L('Tổng cộng', 'Total'),
    pit: L('Thuế TNDN', 'CIT'),
    taxNotConfirmed: RATE_NOT_SET,
    microTax: true,
    lettered: true,
    numberTotals: true,
  },
  taxDue: {
    money: ['111', '112'],
    returns: ['511'],
    financialIncome: FINANCIAL_INCOME,
    movements: L('Số phát sinh trong kỳ', "The period's revenue"),
    taxes: [
      {
        account: '3334',
        workedOut: workedOut('cit', '3334'),
        opening: L(
          'Số thuế TNDN còn phải nộp đầu kỳ (1)',
          'CIT payable at the start (1)'
        ),
        payable: L(
          'Tổng số thuế TNDN phải nộp trong kỳ (2)',
          'CIT payable for the period (2)'
        ),
        paid: L(
          'Số thuế TNDN đã nộp trong kỳ (3)',
          'CIT paid in the period (3)'
        ),
        closing: L(
          'Số thuế TNDN còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
          'CIT payable at the end {(4) = (1) + (2) – (3)}'
        ),
      },
    ],
  },
  headings: { businessLine: GROUP_HEADING },
  appliesTo: APPLIES,
};

/** S2d-DNSN, Sổ chi tiết tiền (TT58 Art. 6(2), d). */
export const VN_S2D_DNSN: AccountingBookDefinition = {
  id: 'VN-S2d-DNSN',
  country: 'Vietnam',
  name: L('Sổ chi tiết tiền', 'Cash and non-term deposits book'),
  basis: `${BASIS}, Điều 6 khoản 2 điểm d (Mẫu số S2d-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} Two parts: cash (111, each fund: 1111 in đồng, 1112 in foreign currency at its đồng value) and non-term deposits (112, each bank account under 1121 or 1122; the heading is the account's name, which should name the bank or payment provider). Column 1 is money received or deposited, column 2 money paid or withdrawn. The form has no balance column, so each section's opening and closing balance is written in column 1, on its own row. The money in and out of the period are each a row (Tổng … trong kỳ). Monetary gold (1113, 1123) and term deposits (128) are not in this book.`,
  reads: {
    kind: 'accounts',
    accounts: ['111', '112'],
    // Monetary gold is neither cash nor a deposit.
    exclude: ['1113', '1123'],
    sectionBy: 'account',
  },
  columns: [
    voucherNo,
    voucherDate,
    description,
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
        opening: L('Tiền mặt tồn đầu kỳ', 'Cash at the start'),
        totalIn: L('Tổng tiền thu vào trong kỳ', 'Cash received in the period'),
        totalOut: L('Tổng tiền chi ra trong kỳ', 'Cash paid in the period'),
        closing: L('Tiền mặt tồn cuối kỳ', 'Cash at the end'),
      },
    },
    {
      accounts: ['112'],
      heading: L('Tiền gửi không kỳ hạn', 'Non-term deposits'),
      rows: {
        opening: L('Tiền gửi tồn đầu kỳ', 'Deposits at the start'),
        totalIn: L('Tổng tiền gửi vào trong kỳ', 'Deposited in the period'),
        totalOut: L('Tổng tiền rút ra trong kỳ', 'Withdrawn in the period'),
        closing: L('Tiền gửi tồn cuối kỳ', 'Deposits at the end'),
      },
    },
  ],
  headings: {},
  appliesTo: APPLIES,
};

/** S3b-DNSN, Sổ theo dõi nghĩa vụ thuế GTGT (TT58 Art. 7(2), b). */
export const VN_S3B_DNSN: AccountingBookDefinition = {
  id: 'VN-S3b-DNSN',
  country: 'Vietnam',
  name: L('Sổ theo dõi nghĩa vụ thuế GTGT', 'VAT obligation book'),
  basis: `${BASIS}, Điều 7 khoản 2 điểm b (Mẫu số S3b-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} Input VAT is 133 (1331, 1332), output VAT 33311; import VAT on 33312 counts as input when deducted, and its payment at customs is not in this book. Column 1 is input VAT (a return lowers it), column 2 output VAT (a sales return lowers it), a row per document. Each entry is read by amount. The deduction (its 33311 debits against its 133 credits, up to the smaller) is in neither column: it does not change what is owed. A payment is the rest of its 33311 debits up to its money credits (111, 112; a fine paid with it is not tax), unless it debits revenue (a sales return), in column 2 under "đã nộp"; a refund is the rest of its 133 credits up to its money debits, unless it credits anything else but income (a purchase return; interest received with it, 515, or a gain, 711, does not make it one), in column 1 under "được hoàn".${VAT_MOVED}. The VAT payable in the period (2) is output − input in column 2; when input is more, the difference is in column 1. The opening and closing are the position, 133 − 33311: carried forward in column 1 when deductible or refundable, payable in column 2.`,
  reads: {
    kind: 'vat',
    input: ['133'],
    output: ['33311'],
    money: ['111', '112'],
    returns: ['511'],
  },
  columns: [
    voucherNo,
    col(
      'voucherDate',
      'B',
      'Ngày, tháng',
      'Date',
      L('Hóa đơn, chứng từ', 'Invoice or voucher')
    ),
    description,
    col('vatInput', '1', 'Số thuế GTGT đầu vào', 'Input VAT'),
    col('vatOutput', '2', 'Số thuế GTGT đầu ra', 'Output VAT'),
  ],
  rows: { total: L('Cộng số phát sinh trong kỳ', "The period's total") },
  vatRows: {
    opening: L('Số dư đầu kỳ', 'Opening'),
    openingCarried: L(
      'Số thuế GTGT còn được khấu trừ hoặc được hoàn đầu kỳ',
      'VAT deductible or refundable at the start'
    ),
    openingPayable: L(
      'Số thuế GTGT còn phải nộp đầu kỳ',
      'VAT payable at the start'
    ),
    movements: L('Số phát sinh trong kỳ', "The period's documents"),
    total: L('Cộng số phát sinh trong kỳ', "The period's total"),
    payable: L(
      'Tổng số thuế GTGT phải nộp trong kỳ (2)',
      'VAT payable for the period (2)'
    ),
    paid: L('Số thuế GTGT đã nộp trong kỳ (3)', 'VAT paid in the period (3)'),
    refunded: L(
      'Số thuế GTGT đã được hoàn trong kỳ (4)',
      'VAT refunded in the period (4)'
    ),
    closing: L('Số dư cuối kỳ', 'Closing'),
    closingCarried: L(
      'Số thuế GTGT còn được khấu trừ hoặc được hoàn cuối kỳ',
      'VAT deductible or refundable at the end'
    ),
    closingPayable: L(
      'Số thuế GTGT còn phải nộp cuối kỳ',
      'VAT payable at the end'
    ),
  },
  headings: {},
  appliesTo: APPLIES,
};

/* ------------------------------------------------------------------ */
/* 116-3 (core2): S2b-DNSN and S2c-DNSN, groups 2 and 4                 */
/* ------------------------------------------------------------------ */

const COST_KIND_ORDER = ['a', 'b', 'c', 'd', 'đ', 'e'] as const;

/** S2b-DNSN, Sổ chi tiết doanh thu, chi phí (TT58 Art. 6(2), b). */
export const VN_S2B_DNSN: AccountingBookDefinition = {
  id: 'VN-S2b-DNSN',
  country: 'Vietnam',
  name: L('Sổ chi tiết doanh thu, chi phí', 'Revenue and costs book'),
  basis: `${BASIS}, Điều 6 khoản 2 điểm b (Mẫu số S2b-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For groups 2 and 4 (CIT on taxable income). "1. Doanh thu và thu nhập" is the revenue and income accounts' credits − debits (511, 515, 711), a line per document. "2. Chi phí" is the cost accounts' debits − credits (632, 635, 642, 811), a line per document in the form's six kinds a–đ, e. TT133 posts costs by function and the form asks for them by nature, so each posting's kind is read from its other side: the account credited for a cost (334 and the insurances: b; 214: c; 152–156: a; a supplier, money or prepaid: d), 635 is đ and 811 e, anything else e; a voucher crediting several accounts is shared by their amounts (Pacioli's own map, a preview until an accountant answers Q-116-6). Cost of sales (a) is the ledger's (Pacioli's FIFO or moving average); S2c-DNSN prices what goes out at the period's weighted average and shows the difference on a row of its own. Closing entries, and an opening entry that starts the books on the period's first day, are not revenue or costs. The CIT rows are the ledger's 3334, as in S3a-DNSN: the balance before the period (1); in the period, a debit up to its entry's money credits is paid (3), the rest is payable (2); (4) = (1) + (2) − (3). CIT expense (821) is in neither part.`,
  reads: {
    kind: 'costs',
    revenue: ['511', '515', '711'],
    expense: ['632', '635', '642', '811'],
    costMap: 'vnMicro',
  },
  columns: revenueColumns,
  rows: { total: L('Cộng', 'Total') },
  costKinds: COST_KIND_ORDER.map((k) => ({
    key: k,
    label: L(
      `${k}) ${MICRO_COST_KIND_WORDS[k].vi}`,
      `${k}) ${MICRO_COST_KIND_WORDS[k].en}`
    ),
  })),
  costRows: {
    revenue: L('1. Doanh thu và thu nhập', '1. Revenue and income'),
    costs: L('2. Chi phí', '2. Costs'),
    total: L('Cộng', 'Total'),
    costsTotal: L(
      'Cộng (a + b + c + d + đ + e)',
      'Total (a + b + c + d + đ + e)'
    ),
    outside: L(
      'Chi phí không thuộc các loại trên',
      "Costs outside this book's kinds"
    ),
    letOff: 'letOffIncome',
  },
  taxDue: {
    money: ['111', '112'],
    movements: L('Số phát sinh trong kỳ', "The period's movements"),
    taxes: [
      {
        account: '3334',
        opening: L(
          'Số thuế TNDN còn phải nộp đầu kỳ (1)',
          'CIT payable at the start (1)'
        ),
        payable: L(
          'Tổng số thuế TNDN phải nộp trong kỳ (2)',
          'CIT payable for the period (2)'
        ),
        paid: L(
          'Số thuế TNDN đã nộp trong kỳ (3)',
          'CIT paid in the period (3)'
        ),
        closing: L(
          'Số thuế TNDN còn phải nộp cuối kỳ {(4) = (1) + (2) – (3)}',
          'CIT payable at the end {(4) = (1) + (2) – (3)}'
        ),
      },
    ],
  },
  headings: {},
  appliesTo: APPLIES,
};

const IN = L('Nhập', 'In');
const OUT = L('Xuất', 'Out');
const ON_HAND = L('Tồn', 'On hand');

/** S2c-DNSN, Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa (TT58 Art. 6(2), c). */
export const VN_S2C_DNSN: AccountingBookDefinition = {
  id: 'VN-S2c-DNSN',
  country: 'Vietnam',
  name: L(
    'Sổ chi tiết vật liệu, dụng cụ, sản phẩm, hàng hóa',
    'Materials, tools, products and goods book'
  ),
  basis: `${BASIS}, Điều 6 khoản 2 điểm c (Mẫu số S2c-DNSN)`,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For groups 2 and 4. One section per item and store (the form's "Tên vật liệu, dụng cụ, sản phẩm, hàng hóa" and "Kho"), from the stock ledger (items Pacioli tracks; stock posted by journal entry alone is not in it, and the tie then says so). Each period opens at the stock ledger's quantity and value (Pacioli's FIFO or moving average), not at an earlier period's closing in this book. What comes in is at its value, its price (1) = value / quantity. What goes out is at the period's weighted average, the form's column 1 formula, per item: (opening value + value in) / (opening quantity + quantity in), each row's value (5) = (1) × (4), rounded to the đồng. The difference between that and the ledger's own cost of what went out (the cost of sales and issues Pacioli posted, 632 and others) is on a row of its own, so this book's closing plus the difference is the ledger's; the tie is against the stock accounts' balance. The printed form numbers its columns A, B, C, D, 1, 2, 3, 4 but its instructions 1 to 7; this book follows the instructions.`,
  reads: { kind: 'stock' },
  columns: [
    voucherNo,
    voucherDate,
    description,
    col('unit', 'D', 'Đơn vị tính', 'Unit'),
    col('unitPrice', '1', 'Đơn giá', 'Unit price'),
    col('inQuantity', '2', 'Số lượng', 'Quantity', IN),
    col('inValue', '3', 'Thành tiền', 'Value', IN),
    col('outQuantity', '4', 'Số lượng', 'Quantity', OUT),
    col('outValue', '5', 'Thành tiền', 'Value', OUT),
    col('balanceQuantity', '6', 'Số lượng', 'Quantity', ON_HAND),
    col('balanceValue', '7', 'Thành tiền', 'Value', ON_HAND),
    col('note', 'E', 'Ghi chú', 'Note'),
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

/* ------------------------------------------------------------------ */
/* #116 (116-4): the optional books S4a–S4d (Art. 9), which every group */
/* may keep ("có thể sử dụng").                                         */
/* ------------------------------------------------------------------ */

const SOURCE_9: AccountingBookDefinition['source'] = {
  ...SOURCE,
  text: 'Thông tư 58/2026/TT-BTC (25/5/2026), the forms in Art. 9, as reproduced on expertis.vn',
};
const OPTIONAL =
  'Optional: every group may keep it (Art. 9(1), "có thể sử dụng").';

const RECEIVABLE = L('Các khoản nợ phải thu', 'Receivables');
const PAYABLE = L('Các khoản nợ phải trả', 'Payables');
const from = (
  spec: BookColumnSpec,
  key: BookColumnSpec['key'],
  accounts: string[]
): BookColumnSpec => ({ ...spec, from: { key, accounts } });

/**
 * 116-4b (the lead: the circular's text wins over the plan): S4a follows
 * what TT58's instructions name. Receivables: customers (131), advances
 * (141), deposits given (1386), other receivables (1388). Payables:
 * suppliers (331), wages (334) and the contributions on them (3382–3385),
 * deposits received (3386), other payables (3388), loans (341) and PIT
 * (3335; the other taxes but VAT and CIT are S4c's).
 */
const S4A_RECEIVABLES = ['131', '141', '1386', '1388'];
const S4A_PAYABLES = [
  '331',
  '334',
  '3335',
  '3382',
  '3383',
  '3384',
  '3385',
  '3386',
  '3388',
  '341',
];

/** S4a-DNSN, Sổ chi tiết thanh toán công nợ (TT58 Art. 9). */
export const VN_S4A_DNSN: AccountingBookDefinition = {
  id: 'VN-S4a-DNSN',
  country: 'Vietnam',
  name: L('Sổ chi tiết thanh toán công nợ', 'Receivables and payables book'),
  basis: `${BASIS}, Điều 9 (Mẫu số S4a-DNSN)`,
  source: SOURCE_9,
  status: 'preview',
  statusNote: `${SECONDARY} ${OPTIONAL} The debts TT58's instructions name (116-4b): receivables, customers 131, advances 141, deposits given 1386 and other receivables 1388 (columns 1–3: arising, collected, still due, debit − credit); payables, suppliers 331, wages 334 and their contributions 3382–3385, deposits received 3386, other payables 3388, loans 341 and PIT 3335 (columns 4–6: arising, paid, still owed, credit − debit). One section per account and party ("Đối tượng"; rows without a party in a section of their own), each with its opening balance and the balance after each row; a balance on the other side (an advance to a supplier) is negative there. Taxes other than VAT, CIT and PIT are in S4c-DNSN. Loans given are not read: TT133 keeps them in 1288 with other investments held to maturity, which B01-DNSN puts in 150 (Q-116-11). The printed form shows columns A, B, C and 1; its instructions 1 to 6, which this book follows.`,
  reads: {
    kind: 'accounts',
    accounts: [...S4A_RECEIVABLES, ...S4A_PAYABLES],
    sectionBy: 'party',
  },
  columns: [
    voucherNo,
    voucherDate,
    description,
    from(
      col('receivableIn', '1', 'Số phát sinh', 'Arising', RECEIVABLE),
      'debit',
      S4A_RECEIVABLES
    ),
    from(
      col('receivableOut', '2', 'Số đã thu', 'Collected', RECEIVABLE),
      'credit',
      S4A_RECEIVABLES
    ),
    from(
      col('receivableBalance', '3', 'Số còn phải thu', 'Still due', RECEIVABLE),
      'balance',
      S4A_RECEIVABLES
    ),
    from(
      col('payableIn', '4', 'Số phát sinh', 'Arising', PAYABLE),
      'credit',
      S4A_PAYABLES
    ),
    from(
      col('payableOut', '5', 'Số đã trả', 'Paid', PAYABLE),
      'debit',
      S4A_PAYABLES
    ),
    from(
      col('payableBalance', '6', 'Số còn phải trả', 'Still owed', PAYABLE),
      'creditBalance',
      S4A_PAYABLES
    ),
  ],
  rows: {
    opening: L('– Số dư đầu kỳ', 'At the start'),
    movements: L('– Số phát sinh trong kỳ', 'In the period'),
    total: L('– Cộng số phát sinh trong kỳ', "The period's total"),
    closing: L('– Số dư cuối kỳ', 'At the end'),
  },
  headings: {
    account: L('Tài khoản', 'Account'),
    party: L('Đối tượng', 'Party'),
  },
  appliesTo: APPLIES,
};

const INCREASE_VOUCHER = L('Ghi tăng TSCĐ: Chứng từ', 'Increase: voucher');
const DECREASE_VOUCHER = L('Ghi giảm TSCĐ: Chứng từ', 'Decrease: voucher');
const DEPRECIATION = L('Khấu hao TSCĐ', 'Depreciation');

/** S4b-DNSN, Sổ tài sản cố định (TT58 Art. 9). */
export const VN_S4B_DNSN: AccountingBookDefinition = {
  id: 'VN-S4b-DNSN',
  country: 'Vietnam',
  name: L('Sổ tài sản cố định', 'Fixed asset book'),
  basis: `${BASIS}, Điều 9 (Mẫu số S4b-DNSN)`,
  source: SOURCE_9,
  status: 'preview',
  statusNote: `${SECONDARY} ${OPTIONAL} As S09-DNN reads them: the fixed asset register (create_fixed_asset), one section per asset account ("Loại tài sản"), the assets in use at some time in the period. A and B are the increase voucher as S09-DNN finds it; D the month put in use; 1 the cost; 2 the straight-line rate a year; 3 the depreciation of the period (the accumulated depreciation's growth, to the decrease if any; an asset brought in part-way starts from its opening); 4 the accumulated depreciation at the period's end, or at the decrease; E, G and H the disposal's entry, date and remark. The printed form shows the codes A, B and C; its instructions A–D, 1–4, E, G and H, which this book follows.`,
  reads: { kind: 'fixedAssets' },
  columns: [
    col('voucherNo', 'A', 'Số hiệu', 'Number', INCREASE_VOUCHER),
    col('voucherDate', 'B', 'Ngày, tháng', 'Date', INCREASE_VOUCHER),
    col('assetName', 'C', 'Tên, đặc điểm, ký hiệu TSCĐ', 'Asset'),
    col('inServiceMonth', 'D', 'Tháng, năm đưa vào sử dụng', 'In use from'),
    col('cost', '1', 'Nguyên giá', 'Cost'),
    col(
      'depreciationRate',
      '2',
      'Tỷ lệ khấu hao hằng năm (%)',
      'Rate a year (%)',
      DEPRECIATION
    ),
    col(
      'periodDepreciation',
      '3',
      'Số khấu hao trong năm',
      'Depreciation of the period',
      DEPRECIATION
    ),
    col(
      'accumulatedDepreciation',
      '4',
      'Số khấu hao lũy kế',
      'Accumulated depreciation',
      DEPRECIATION
    ),
    col('decreaseVoucherNo', 'E', 'Số hiệu', 'Number', DECREASE_VOUCHER),
    col(
      'decreaseVoucherDate',
      'G',
      'Ngày, tháng, năm',
      'Date',
      DECREASE_VOUCHER
    ),
    col('decreaseReason', 'H', 'Lý do giảm TSCĐ', 'Reason for the decrease'),
  ],
  rows: { total: L('Cộng', 'Total') },
  headings: { account: L('Loại tài sản', 'Kind of asset') },
  appliesTo: APPLIES,
};

/** S4c-DNSN, Sổ theo dõi nghĩa vụ thuế khác (TT58 Art. 9). */
export const VN_S4C_DNSN: AccountingBookDefinition = {
  id: 'VN-S4c-DNSN',
  country: 'Vietnam',
  name: L('Sổ theo dõi nghĩa vụ thuế khác', 'Other taxes book'),
  basis: `${BASIS}, Điều 9 (Mẫu số S4c-DNSN)`,
  source: SOURCE_9,
  status: 'preview',
  statusNote: `${SECONDARY} ${OPTIONAL} The taxes other than VAT, CIT and PIT: 333 without output VAT (33311, in S3b-DNSN), CIT (3334, in S2b-DNSN) and PIT (3335, in S4a-DNSN, as TT58 says), one section per tax account ("Loại thuế"), with its opening, each row (the tax owed, a credit; the tax paid or reduced, a debit), the total and the closing (credit − debit). The form's columns 1–11 (the taxable quantity, the absolute rate, the price, the rate, and the tax owed by kind) need a taxable quantity and base Pacioli does not keep; this book is Pacioli's reading: one section per tax instead of a column, its own amount columns 1–3, and the opening and closing rows (the form prints a total only).`,
  reads: {
    kind: 'accounts',
    accounts: ['333'],
    // 116-4b (the lead): PIT (3335) is S4a's, as TT58 says.
    exclude: ['33311', '3334', '3335'],
    sectionBy: 'account',
  },
  columns: [
    col('postingDate', 'A', 'Ngày tháng ghi sổ', 'Posting date'),
    col('description', 'B', 'Giao dịch', 'Transaction'),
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

const equityPart = (
  n: number,
  accounts: string[],
  local: string,
  en: string
): NonNullable<AccountingBookDefinition['parts']>[number] => ({
  accounts,
  heading: L(`${n}. ${local}`, `${n}. ${en}`),
  rows: {
    opening: L(`${n}.1. Số dư đầu kỳ`, `${n}.1. At the start`),
    movements: L(`${n}.2. Phát sinh trong kỳ`, `${n}.2. In the period`),
    closing: L(`${n}.3. Số dư cuối kỳ`, `${n}.3. At the end`),
  },
});

/** S4d-DNSN, Sổ theo dõi vốn chủ sở hữu (TT58 Art. 9). */
export const VN_S4D_DNSN: AccountingBookDefinition = {
  id: 'VN-S4d-DNSN',
  country: 'Vietnam',
  name: L('Sổ theo dõi vốn chủ sở hữu', "Owner's equity book"),
  basis: `${BASIS}, Điều 9 (Mẫu số S4d-DNSN)`,
  source: SOURCE_9,
  status: 'preview',
  statusNote: `${SECONDARY} ${OPTIONAL} In the form's three parts: 1. the owner's contributed capital (411), 2. the undistributed profit after tax (421), 3. the funds within equity (418); each part's opening, its rows (an increase is a credit, column 1; a decrease a debit, column 2) and its closing, the balance (credit − debit) in column 3 on those two rows only. The profit is in 421 once the year is closed (create_draft_closing_entries): until then the year's profit is in the income and expense accounts, not here. The printed form shows the codes A, B, C, 1 and 2; its instructions put the balances in column 3, which this book follows.`,
  reads: {
    kind: 'accounts',
    accounts: ['411', '421', '418'],
    sectionBy: 'level1',
  },
  columns: [
    col('voucherNo', 'A', 'Số hiệu', 'Number', L('Chứng từ', 'Voucher')),
    col('voucherDate', 'B', 'Ngày, tháng', 'Date', L('Chứng từ', 'Voucher')),
    description,
    col('credit', '1', 'Tăng trong kỳ', 'Increase'),
    col('debit', '2', 'Giảm trong kỳ', 'Decrease'),
    col('creditBalance', '3', 'Số dư', 'Balance'),
  ],
  rows: { total: L('Cộng', 'Total') },
  balanceEach: 'none',
  parts: [
    equityPart(1, ['411'], 'Vốn góp của chủ sở hữu', "Owner's capital"),
    equityPart(
      2,
      ['421'],
      'Lợi nhuận sau thuế chưa phân phối',
      'Undistributed profit after tax'
    ),
    equityPart(
      3,
      ['418'],
      'Các quỹ thuộc vốn chủ sở hữu',
      "Funds within owner's equity"
    ),
  ],
  headings: {},
  appliesTo: APPLIES,
};
