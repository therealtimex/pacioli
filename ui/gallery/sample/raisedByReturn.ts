/** Issue 369: Month end's list as the server gives it; figures made up. */
import type { RaisedByReturn } from '../../src/lib/periodClose';

export const RAISED_BY_RETURN: RaisedByReturn = {
  count: 1,
  receipts: [
    {
      receipt: 'PREC-1001',
      party: 'Công ty Hoa Sen',
      items: ['Gạch men 60x60'],
      returns: ['PREC-1002'],
      amount: '32000',
      entry: [
        { account: '1561 - Giá mua hàng hóa', side: 'debit', amount: '32000' },
        {
          account: '3389 - Phải trả, phải nộp khác',
          side: 'credit',
          amount: '16000',
        },
        { account: '632 - Giá vốn hàng bán', side: 'credit', amount: '16000' },
      ],
      hasEntry: false,
    },
  ],
};

/** The same, and one for which an entry with a part of the amount is in. */
export const RAISED_AND_ENTERED: RaisedByReturn = {
  count: 2,
  receipts: [
    ...RAISED_BY_RETURN.receipts,
    {
      receipt: 'PREC-1007',
      party: 'Công ty Minh Phát',
      items: ['Sơn nước 5 l'],
      returns: ['PREC-1009'],
      amount: '18000',
      entry: [
        { account: '1561 - Giá mua hàng hóa', side: 'debit', amount: '18000' },
        { account: '632 - Giá vốn hàng bán', side: 'credit', amount: '18000' },
      ],
      hasEntry: true,
    },
  ],
};
