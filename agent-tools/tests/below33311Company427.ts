/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Issue 427: a synthetic company with VAT on sales below 33311. */
import { parseCalendarDate } from 'utils/dates';
import { MONTHLY } from './carCompany381';
import { Any, make } from './vatCompany287';
import { file } from './vatFiled403';

const BELOW = 'VAT chi nhánh';

export async function company(filing: Any = MONTHLY) {
  const c = await make('tt133', filing, false);
  const { fyo } = c;
  const main = c.acc('33311');
  await fyo.doc
    .getNewDoc('Account', {
      name: BELOW,
      parentAccount: await fyo.getValue('Account', main, 'parentAccount'),
      ...{ rootType: 'Liability', accountType: 'Tax' },
    } as Any)
    .sync();
  for (const [name, account, payment_account] of [
    ['Chính', main],
    ['Dưới', BELOW],
    ['Mua', c.acc('1331')],
    // It waits below 33311 for 33311 itself: always counted.
    ['Chờ', BELOW, main],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account, payment_account, rate: 10 }],
      } as Any)
      .sync();
  const sale = async (date: string, millions: number, tax: string) => {
    const doc = fyo.doc.getNewDoc('SalesInvoice', {
      ...{ party: 'KH', account: c.acc('131') },
      date: parseCalendarDate(date),
      items: [
        {
          ...{ item: 'Dịch vụ', account: c.acc('5113'), quantity: 1, tax },
          rate: fyo.pesa(millions * 1e6),
        },
      ],
    }) as Any;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const bill = async (date: string, millions: number) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      ...{ party: 'NCC', account: c.acc('331') },
      date: parseCalendarDate(date),
      items: [
        {
          ...{ item: 'Dịch vụ', account: c.acc('6422'), quantity: 1 },
          ...{ tax: 'Mua', rate: fyo.pesa(millions * 1e6) },
        },
      ],
    }) as Any;
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
  };
  /**
   * From here on Pacioli counts what is on it, as after the update. Written
   * into the table: nobody can give a posted account another number, and only
   * the record of an earlier version has nothing of this VAT.
   */
  const update = async () => {
    await fyo.db.update('Account', {
      name: BELOW,
      accountNumber: '33311-01',
    });
  };
  const filed = async (period: string, f: Record<string, number>) => {
    const out = await file(c as Any, period, f);
    if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  };
  /** What November's return, or a later one, names of October, in thousands. */
  const named = async (by = '2026-11', of = '2026-10') => {
    const r = await c.read('get_vat_return', { period: by });
    const its = r.issues
      .find((i: Any) => i.code === 'FILED_LATER')
      ?.periods.find((x: Any) => x.period === of);
    return its
      ? {
          favour: Number(its.favour) / 1000,
          against: Number(its.against) / 1000,
          other: Number(its.other ?? 0) / 1000,
          items: (its.items ?? []).map((i: Any) => [
            i.of,
            i.way,
            Number(i.vat) / 1000,
          ]),
        }
      : null;
  };
  return { ...c, sale, bill, update, filed, named };
}
