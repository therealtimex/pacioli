/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A company whose return earlier versions showed otherwise: sales on its own
 * tax template (left out up to 0.4.42) and VAT that waits below 1331 (counted
 * twice up to 0.4.77). Amounts in thousands.
 */
import { parseCalendarDate } from 'utils/dates';
import { MONTHLY } from './carCompany381';
import { Any, make } from './vatCompany287';
import { file } from './vatFiled403';

/** VAT waiting for the payment, on an account that counts in [22]. */
const WAITS = '1331-01 - VAT chờ thanh toán';

/** Sales on the company's own template: 0.4.42 left them out. */
export async function recordedCompany() {
  const c = await make('tt133', MONTHLY, false);
  const { fyo } = c;
  const parentAccount = await fyo.getValue(
    'Account',
    c.acc('1331'),
    'parentAccount'
  );
  await fyo.doc
    .getNewDoc('Account', {
      ...{ name: WAITS, accountNumber: '1331-01', parentAccount },
      ...{ rootType: 'Asset', accountType: 'Tax' },
    } as Any)
    .sync();
  for (const [name, account, payment_account] of [
    ['Mua chờ', WAITS, c.acc('1331')],
    ['Bán', c.acc('33311'), undefined],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account, payment_account, rate: 10 }],
      } as Any)
      .sync();
  const post = async (
    out: boolean,
    date: string,
    vat: number,
    tax: string | null = out ? 'Bán' : 'Mua chờ'
  ) => {
    const doc = fyo.doc.getNewDoc(out ? 'SalesInvoice' : 'PurchaseInvoice', {
      party: out ? 'KH' : 'NCC',
      account: c.acc(out ? '131' : '331'),
      date: parseCalendarDate(date),
      items: [
        {
          ...{ item: 'Dịch vụ', quantity: 1, rate: fyo.pesa(vat * 10_000) },
          account: c.acc(out ? '5113' : '6422'),
          ...(tax ? { tax } : {}),
        },
      ],
    }) as Any;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
  };
  return {
    fyo,
    sale: (date: string, vat: number) => post(true, date, vat),
    /** Without any VAT template: the return asks about it. */
    saleWithoutVat: (date: string) => post(true, date, 1, null),
    bill: (date: string, vat: number) => post(false, date, vat),
    read: (period: string): Promise<Any> =>
      c.read('get_vat_return', { period }),
    calendar: (more: Any): Promise<Any> =>
      c.read('get_tax_calendar', { horizon: '13weeks', ...more }),
    /** In thousands. */
    filed: async (period: string, to: number, on: number, more = {}) => {
      const figures = { '40': to / 1000, '43': on / 1000, ...more };
      const out = await file(c as Any, period, figures);
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    },
  };
}
