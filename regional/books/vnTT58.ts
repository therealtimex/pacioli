/**
 * Pacioli (#116 round 116-2, lead core2-task r126): Vietnam's accounting
 * books for a micro-enterprise under Circular 58/2026 (TT58, doanh nghiệp
 * siêu nhỏ), as views over the ledger of the TT133 chart a micro company
 * keeps underneath (hidden): the cash book S2d-DNSN (Art. 6(2), d) and
 * the VAT book S3b-DNSN (Art. 7(2), b).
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
  statusNote: `${SECONDARY} Input VAT is 133 (1331, 1332), output VAT 33311; import VAT on 33312 counts as input when deducted, and its payment at customs is not in this book. Column 1 is input VAT (a return lowers it), column 2 output VAT (a sales return lowers it), a row per document. An entry between 133 and 33311 alone (the deduction) is in neither column: it does not change what is owed. A payment is a debit on 33311 against money alone (111, 112), in column 2 under "đã nộp"; a refund a credit on 133 against money alone, in column 1 under "được hoàn". The VAT payable in the period (2) is output − input in column 2; when input is more, the difference is in column 1. The opening and closing are the position, 133 − 33311: carried forward in column 1 when deductible or refundable, payable in column 2.`,
  reads: {
    kind: 'vat',
    input: ['133'],
    output: ['33311'],
    money: ['111', '112'],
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
