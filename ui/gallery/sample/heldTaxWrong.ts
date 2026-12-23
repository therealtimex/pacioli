/** Issue 353: Month end's list as the server gives it; figures made up. */
import type { HeldTaxWrong } from '../../src/lib/periodClose';

const HELD_OUT = '3388 - Phải trả, phải nộp khác';
const VAT_OUT = '33311 - Thuế GTGT đầu ra';
export const HELD_TOO_LITTLE: HeldTaxWrong = {
  schemaName: 'SalesInvoice',
  name: 'SINV-1004',
  held: HELD_OUT,
  account: VAT_OUT,
  moved: '0',
  right: '1000000',
  amount: '1000000',
  debit: HELD_OUT,
  credit: VAT_OUT,
  settledBy: [{ schemaName: 'Payment', name: 'PAY-1003', date: '2026-08-20' }],
};
export const HELD_TOO_MUCH: HeldTaxWrong = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-1007',
  held: '1388 - Phải thu khác',
  account: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
  moved: '1666667',
  right: '1000000',
  amount: '666667',
  debit: '1388 - Phải thu khác',
  credit: '1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
  settledBy: [{ schemaName: 'Payment', name: 'PAY-1006', date: '2026-08-24' }],
};
export const HELD_WRONG = {
  count: 2,
  invoices: [HELD_TOO_LITTLE, HELD_TOO_MUCH],
};
