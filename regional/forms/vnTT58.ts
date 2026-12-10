/**
 * #116 (116-4): a micro-enterprise's financial statements under Circular
 * 58/2026/TT-BTC (TT58) Art. 10: B01-DNSN (Báo cáo tình hình tài chính)
 * and B02-DNSN (Báo cáo kết quả hoạt động kinh doanh), on the form engine,
 * over the TT133 chart a micro company keeps underneath. Each line names
 * the books (TT58's S2b, S2c, S2d, S3a, S3b, S4a–S4d) the form's
 * instructions read it from (`books`); its figure is the ledger's, which
 * those books tie to.
 *
 * Groups 2 and 4 (CIT on taxable income, Art. 6 and 8) prepare them and
 * submit them within 90 days of the fiscal year's end (Art. 10(1)(a));
 * groups 1 and 3 submit none (Art. 10(1)(b)): the result says which
 * (`microStatements`, agent-tools/micro.ts microStatementsFiling).
 */
import { MICRO_BOOK_IDS as B } from '../vnMicro';
import type { AccountTerm, FormDefinition, FormLine } from './types';

const L = (local: string, en: string) => ({ local, en });

/** A balance of these codes, net (debit − credit), with a sign. */
const net = (
  prefixes: string[],
  sign: 1 | -1 = 1,
  exclude?: string[]
): AccountTerm => ({
  prefixes,
  measure: 'balance',
  side: 'net',
  sign,
  ...(exclude ? { exclude } : {}),
});
/** Only the debit (or credit) balances, per account or per party. */
const side = (
  prefixes: string[],
  s: 'debit' | 'credit',
  byParty = false
): AccountTerm => ({ prefixes, measure: 'balance', side: s, byParty });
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
  books: string[],
  terms: AccountTerm[],
  level = 2
): FormLine => ({
  code,
  label: L(local, en),
  level,
  books,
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

const BASIS = 'Thông tư 58/2026/TT-BTC, Điều 10';
const SECONDARY =
  'Layout read from a reproduction of TT58 (expertis.vn), not from the Official Gazette: secondary.';
const PREVIEW = `Bản xem trước, cần kế toán rà soát. Preview, needs local review: ${SECONDARY} The TT133 accounts under each line are Pacioli's own reading of TT58's instructions, until an accountant has reviewed them.`;
const APPLIES: FormDefinition['appliesTo'] = {
  country: 'Vietnam',
  organizationTypes: ['micro'],
};
const CSV = { label: 'CHỈ TIÊU', code: 'Mã số', note: '' };

/** B01-DNSN, Báo cáo tình hình tài chính (TT58 Art. 10). */
export const VN_B01_DNSN: FormDefinition = {
  id: 'VN-B01-DNSN',
  country: 'Vietnam',
  name: L(
    'Báo cáo tình hình tài chính (Mẫu số B01-DNSN)',
    'Statement of financial position (form B01-DNSN)'
  ),
  basis: `${BASIS} (Mẫu số B01-DNSN)`,
  status: 'preview',
  statusNote: `${PREVIEW} 110 is cash and non-term deposits (111, 112, without monetary gold, which is in 150 with term deposits). 120 adds the deductible VAT (133), as TT58 says. 140 is the net book value (211 less 214's depreciation of it). 150 takes every other asset (investments, investment property, construction in progress, prepaid expenses, taxes paid ahead). 410 is the owner's capital (411, less treasury shares 419, with exchange differences 413); 420 the undistributed profit (421, 911 and the year's profit not yet closed); 430 the funds (418). TT58 says how to fill the year's end only; the start of the year (Số đầu năm) is the previous year's end, as for B01a-DNN.`,
  kind: 'position',
  columns: ['current', 'opening'],
  columnLabels: {
    current: L('Số cuối năm', 'End of year'),
    opening: L('Số đầu năm', 'Beginning of year'),
  },
  csvHeaders: CSV,
  coverage: {
    rootTypes: ['Asset', 'Liability', 'Equity', 'Income', 'Expense'],
  },
  appliesTo: APPLIES,
  microStatements: true,
  lines: [
    acc(
      '110',
      '1. Tiền',
      '1. Cash',
      [B.S2d],
      [net(['111', '112'], 1, ['1113', '1123'])]
    ),
    acc(
      '120',
      '2. Các khoản nợ phải thu',
      '2. Receivables',
      [B.S4a, B.S3b],
      [
        side(['131'], 'debit', true),
        side(['331'], 'debit', true),
        net(['133', '1361', '1368', '1381', '1386', '141', '2293']),
        side(['1388'], 'debit'),
        side(['334'], 'debit'),
        side(['338'], 'debit'),
      ]
    ),
    acc(
      '130',
      '3. Hàng tồn kho',
      '3. Inventories',
      [B.S2c],
      [net(['151', '152', '153', '154', '155', '156', '157', '2294'])]
    ),
    acc(
      '140',
      '4. Tài sản cố định',
      '4. Fixed assets',
      [B.S4b],
      [net(['211', '2141', '2142', '2143'])]
    ),
    acc(
      '150',
      '5. Tài sản khác',
      '5. Other assets',
      [],
      [
        net([
          '1113',
          '1123',
          '121',
          '128',
          '228',
          '2291',
          '2292',
          '217',
          '2147',
          '241',
          '242',
        ]),
        side(['333'], 'debit'),
      ]
    ),
    sum(
      '200',
      'TỔNG CỘNG TÀI SẢN (200 = 110 + 120 + 130 + 140 + 150)',
      'TOTAL ASSETS',
      '110 + 120 + 130 + 140 + 150',
      { level: 0, top: true }
    ),
    sum('300', 'I. Nợ phải trả', 'I. Liabilities', '310 + 320', {
      level: 0,
    }),
    acc(
      '310',
      '1. Các khoản nợ phải trả',
      '1. Payables',
      [B.S4a],
      [
        side(['331'], 'credit', true),
        side(['131'], 'credit', true),
        side(['334'], 'credit'),
        side(['338'], 'credit'),
        side(['1388'], 'credit'),
        net(['335', '3361', '3368', '341', '352', '353', '356'], -1),
      ]
    ),
    acc(
      '320',
      '2. Thuế và các khoản phải nộp Nhà nước',
      '2. Taxes and amounts owed to the State',
      [B.S2a, B.S3a, B.S3b, B.S2b, B.S4a, B.S4c],
      [side(['333'], 'credit')]
    ),
    sum('400', 'II. Vốn chủ sở hữu', "II. Owner's equity", '410 + 420 + 430', {
      level: 0,
    }),
    acc(
      '410',
      '1. Vốn đầu tư của chủ sở hữu',
      "1. Owner's invested capital",
      [B.S4d],
      [net(['411', '413', '419'], -1)]
    ),
    acc(
      '420',
      '2. Lợi nhuận sau thuế chưa phân phối',
      '2. Undistributed profit after tax',
      [B.S4d],
      [
        net(['421', '911'], -1),
        // The year's profit not yet closed (create_draft_closing_entries).
        {
          rootTypes: ['Income', 'Expense'],
          measure: 'balance',
          side: 'net',
          sign: -1,
        },
      ]
    ),
    acc(
      '430',
      '3. Các quỹ thuộc vốn chủ sở hữu',
      "3. Funds within owner's equity",
      [B.S4d],
      [net(['418'], -1)]
    ),
    sum(
      '500',
      'TỔNG CỘNG NGUỒN VỐN (500 = 300 + 400)',
      'TOTAL SOURCES OF FUNDS',
      '300 + 400',
      { level: 0, top: true }
    ),
  ],
  checks: [
    {
      id: 'assets-equal-sources',
      label: L(
        'Tổng cộng tài sản = Tổng cộng nguồn vốn (200 = 500)',
        'Total assets = total sources of funds (200 = 500)'
      ),
      lines: ['200', '500'],
    },
  ],
};

/** B02-DNSN, Báo cáo kết quả hoạt động kinh doanh (TT58 Art. 10). */
export const VN_B02_DNSN: FormDefinition = {
  id: 'VN-B02-DNSN',
  country: 'Vietnam',
  name: L(
    'Báo cáo kết quả hoạt động kinh doanh (Mẫu số B02-DNSN)',
    'Income statement (form B02-DNSN)'
  ),
  basis: `${BASIS} (Mẫu số B02-DNSN)`,
  status: 'preview',
  statusNote: `${PREVIEW} 01 is S2b-DNSN's revenue and income (511, 515, 711: credits − debits, a return or deduction lowering it); 02 its costs (632, 635, 642, 811); 10 the CIT expense (821). Closing entries (911) are left out, so a closed year reads as an open one.`,
  kind: 'period',
  columns: ['current', 'comparative'],
  columnLabels: {
    current: L('Năm nay', 'This year'),
    comparative: L('Năm trước', 'Last year'),
  },
  excludeClosingEntries: true,
  closingAccounts: ['911'],
  csvHeaders: CSV,
  coverage: { rootTypes: ['Income', 'Expense'] },
  appliesTo: APPLIES,
  microStatements: true,
  lines: [
    acc(
      '01',
      '1. Doanh thu và thu nhập thuần',
      '1. Net revenue and income',
      [B.S2b],
      [moved(['511', '515', '711'], -1)],
      1
    ),
    acc(
      '02',
      '2. Các khoản chi phí',
      '2. Costs',
      [B.S2b],
      [moved(['632', '635', '642', '811'])],
      1
    ),
    sum(
      '03',
      '3. Lợi nhuận kế toán trước thuế TNDN (03 = 01 − 02)',
      '3. Accounting profit before CIT',
      '01 - 02'
    ),
    acc(
      '10',
      '4. Chi phí thuế TNDN',
      '4. CIT expense',
      [B.S2b],
      [moved(['821'])],
      1
    ),
    sum(
      '20',
      '5. Lợi nhuận sau thuế TNDN (20 = 03 − 10)',
      '5. Profit after CIT',
      '03 - 10',
      { top: true }
    ),
  ],
};
