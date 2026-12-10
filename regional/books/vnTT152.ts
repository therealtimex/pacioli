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
 *   hiệu, B Ngày tháng, C Diễn giải, 1 Số tiền, in groups of business lines
 *   ("1. Ngành nghề …"), each with its "Tổng cộng (1)", "Thuế GTGT" and
 *   "Thuế TNCN", then the totals payable. The rates are Decree 68/2026's,
 *   not read: each tax row says so instead of a figure.
 *
 * Source: the circular's text with its forms, as reproduced on a private
 * legal host (expertis.vn; a second reproduction agrees), not the Official
 * Gazette's scan, so each book says "secondary". No firm or vendor is
 * named as a source (v0.4.8 milestone R1).
 */
import type { Label } from '../forms/types';
import type { AccountingBookDefinition } from './types';

const L = (local: string, en: string): Label => ({ local, en });

const BASIS = 'Thông tư 152/2025/TT-BTC, Phụ lục (mẫu sổ)';
const SOURCE: AccountingBookDefinition['source'] = {
  text: 'Thông tư 152/2025/TT-BTC with its forms, as reproduced on a private legal host (expertis.vn), a second reproduction agreeing',
  url: 'https://expertis.vn/van-ban/thong-tu-152-2025-tt-btc-huong-dan-ke-toan-cho-cac-ho-kinh-doanh/',
  kind: 'secondary',
};
const SECONDARY =
  'Layout read from Circular 152/2025 as reproduced on a private legal host (a second reproduction agrees), not from the Official Gazette: secondary.';
const ONE_LOCATION =
  'One business location (the company) until a location is kept on till sessions and invoices.';
const Q_112_3 =
  'Q-112-3 is open: till takings are one line per day (the circular allows a line per transaction "hoặc theo định kỳ"); whether accountants expect one per till session instead is not yet answered.';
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
  statusNote: `${SECONDARY} For a household not subject to VAT or PIT (Art. 4). Revenue is the revenue accounts' (511) credits − debits, a return reducing it: a line per day of till sales and one per other document (an invoice outside the till, a journal entry). ${Q_112_3} ${ONE_LOCATION}`,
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

/** S2a-HKD, its revenue part (no tax amounts until Decree 68/2026 is read). */
export const VN_S2A_HKD: AccountingBookDefinition = {
  id: 'VN-S2a-HKD',
  country: 'Vietnam',
  name: L(
    'Sổ doanh thu bán hàng hóa, dịch vụ (phần doanh thu)',
    'Sales revenue book by business line (revenue part)'
  ),
  basis: BASIS,
  source: SOURCE,
  status: 'preview',
  statusNote: `${SECONDARY} For a household paying VAT and PIT as a % of revenue (Art. 5): the revenue by business line, with no tax amounts. The rates by business line are Decree 68/2026's, which has not been read, so each group's VAT and PIT rows say "rates not confirmed" instead of a figure. The business line is the item's (Item.businessLine), free text in the owner's words, not yet Decree 68's list; an invoice's revenue is shared by its lines' amounts; revenue with no item (a journal entry) or an item with no line is "(chưa phân ngành nghề)". ${Q_112_3} ${ONE_LOCATION}`,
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
      label: L('Ngày tháng', 'Date'),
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
  },
  headings: { businessLine: L('Ngành nghề', 'Business line') },
  appliesTo: APPLIES,
};
