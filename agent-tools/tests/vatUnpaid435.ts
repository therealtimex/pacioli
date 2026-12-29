/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Issue 435: a company that files VAT, for the specs; amounts in thousands. */
import { parseCalendarDate } from 'utils/dates';
import { MONTHLY } from './carCompany381';
import { Any, make } from './vatCompany287';
import { file } from './vatFiled403';
import { at, carriedAt, on1331At, unpaidAt, waitsAt } from './vatReturnMoment';

const LOW = 'UNPAID_VAT_IN_22';
const ADDED = 'UNPAID_VAT_NOT_IN_22';
/** Before every update in the specs, also with the clock a year ahead. */
const POSTED = '2026-12-20T03:00:00.000Z';
export const thousand = (x: unknown) => Number(x) / 1000;
export type Rows = [account: string, debit: number, party?: string][];
export type Company = Awaited<ReturnType<typeof start>>;

export async function start(filing: Any = MONTHLY) {
  const c = (await make('tt133', filing, false)) as Any;
  const { fyo } = c;
  // A new company: no earlier version ever had its books.
  for (const rule of [carriedAt, on1331At, waitsAt, unpaidAt])
    await rule(fyo, '2026-12-19T03:00:00.000Z');
  for (const [name, account] of [
    ['Bán', '33311'],
    ['Mua', '1331'],
  ])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: [{ account: c.acc(account), rate: 10 }],
      } as any)
      .sync();
  const invoice =
    (schema: string, party: string, [own, its]: string[], tax: string) =>
    (date: string, vat: number) =>
      at(POSTED, async () => {
        const doc = fyo.doc.getNewDoc(schema, {
          ...{ party, account: c.acc(own), date: parseCalendarDate(date) },
          items: [
            {
              ...{ item: 'Dịch vụ', account: c.acc(its), quantity: 1, tax },
              rate: fyo.pesa(vat * 10_000),
            },
          ],
        });
        await doc.runFormulas();
        await doc.sync();
        await doc.submit();
        return doc;
      });
  const entry = (date: string, rows: Rows) =>
    at(POSTED, async () => {
      const doc = fyo.doc.getNewDoc('JournalEntry', {
        ...{ entryType: 'Journal Entry', date: parseCalendarDate(date) },
        accounts: rows.map(([account, n, party]) => ({
          ...{ party, account: c.acc(account) },
          debit: fyo.pesa(Math.max(n, 0) * 1000),
          credit: fyo.pesa(Math.max(-n, 0) * 1000),
        })),
      });
      await doc.sync();
      await doc.submit();
    });
  const read = async (period: string, more: Any = {}) => {
    const r = await c.read('get_vat_return', { period, ...more });
    const of = (id: string) =>
      thousand(r.indicators.find((i: Any) => i.id === id).value);
    const issue = (code: string) => r.issues.find((i: Any) => i.code === code);
    const issues = r.issues as Any[];
    return { of, issues, low: issue(LOW), added: issue(ADDED) };
  };
  return {
    ...{ fyo, entry, read },
    sale: invoice('SalesInvoice', 'KH', ['131', '5113'], 'Bán'),
    bill: invoice('PurchaseInvoice', 'NCC', ['331', '6422'], 'Mua'),
    pay: (date: string, n: number) =>
      entry(date, [
        ['33311', n],
        ['1121', -n],
      ]),
    calendar: (asOf: string) =>
      c.read('get_tax_calendar', { asOf, horizon: '13weeks' }),
    filed: async (
      period: string,
      f: Record<string, number>,
      more: Any = {}
    ) => {
      const out = await file(c, period, f, more);
      if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
    },
  };
}
