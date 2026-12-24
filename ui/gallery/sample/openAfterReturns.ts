/** Issue 358: Month end's list as the server gives it; figures made up. */
import type { OpenAfterReturns } from '../../src/lib/periodClose';

export const OPEN_AFTER_RETURNS: OpenAfterReturns = {
  count: 2,
  account: '3389 - Phải trả, phải nộp khác',
  cost: '632 - Giá vốn hàng bán',
  receipts: [
    {
      receipt: 'PREC-1004',
      date: '2026-08-03',
      party: 'Công ty Hoa Sen',
      items: ['Gạch men 60x60'],
      documents: [{ schemaName: 'PurchaseInvoice', name: 'PINV-1006' }],
      amount: '20000',
    },
    {
      receipt: 'PREC-1009',
      date: '2026-08-17',
      party: 'Công ty Bình Minh',
      items: ['Sơn trắng 5L'],
      documents: [{ schemaName: 'PurchaseInvoice', name: 'PINV-1011' }],
      amount: '-33333',
    },
  ],
};
