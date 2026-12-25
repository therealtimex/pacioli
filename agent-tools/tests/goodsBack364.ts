/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/** Issue 364's specs: a company, and the tools as an agent calls them. */
import type { Doc } from 'fyo/model/doc';
import { AgentToolError } from '../errors';
import { day, goods, VAT } from './vatGoods287';

export type Any = any;
export const K = 1000;
export const P = 'PurchaseReceipt';

export async function company(method: Any, kind: Any = 'household') {
  const g = (await goods(method, kind)) as Any;
  const post = async (schemaName: string, name: string) => {
    const doc = await g.fyo.doc.getDoc(schemaName, name, {
      skipDocumentCache: true,
    });
    if (schemaName === 'PurchaseInvoice' && !doc.isReturn) {
      for (const l of doc.items) await l.set('tax', VAT);
      await doc.sync();
    }
    await doc.submit();
    return doc as Doc;
  };
  /** A receipt or shipment of `lines`: units and price in thousands. */
  const came = async (
    lines: [string, number, number][],
    date: string,
    schemaName = P
  ) =>
    (
      await g.post(
        schemaName,
        { party: schemaName === P ? 'NCC' : 'KH', date: day(date) },
        lines.map(([item, quantity, rate]) => ({
          item,
          location: g.location,
          quantity,
          rate: rate * K,
        }))
      )
    ).name as string;
  const back = (name: string, lines: Any[], more: Any = {}, schemaName = P) =>
    g.write('draft_stock_return', {
      against: { schemaName, name },
      lines,
      date: '2026-12-10',
      ...(schemaName === P ? {} : { invoiceSent: false }),
      ...more,
    });
  const bill = (name: string, more: Any = {}, schemaName = P) =>
    schemaName === P
      ? g.write('draft_invoice_from_receipt', {
          receipt: name,
          date: '2026-12-12',
          ...more,
        })
      : g.write('draft_invoice_from_shipment', {
          shipment: name,
          date: '2026-12-12',
          ...more,
        });
  /** Accounts in thousands. */
  const books = async (...accounts: string[]) => {
    const b = await g.balances(...accounts);
    return accounts.map((a) => Math.round(Number(b[a] ?? 0)) / K);
  };
  return { g, post, came, back, bill, books };
}

export const refused = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (err) {
    if (err instanceof AgentToolError)
      return {
        code: err.details?.linkCode as string,
        message: err.message,
        details: err.details as Any,
      };
    throw err;
  }
  return { code: 'NOT_REFUSED', message: '', details: {} as Any };
};
/** The codes of its warnings, but the one that goes by today's year. */
export const warned = (d: Any): string[] =>
  (d.warnings ?? [])
    .map((w: Any) => w.code)
    .filter((code: string) => code !== 'EARLIER_YEAR');
export const units = (d: Any) => d.items.map((l: Any) => l.quantity);
export const drafts = async (g: Any, schemaName = P) =>
  (
    (await g.fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { submitted: false, cancelled: false },
    })) as Any[]
  ).length;

/** A receipt with goods at 100,000 and at 120,000, `units` of each. */
export async function twoPrices(
  method: Any,
  kind: Any,
  units: [number, number]
) {
  const c = await company(method, kind);
  const { g } = c;
  const item = await g.item();
  const receipt = await c.came(
    [
      [item, units[0], 100],
      [item, units[1], 120],
    ],
    '2026-12-01'
  );
  const doc = await g.fyo.doc.getDoc(P, receipt);
  const [cheap, dear] = doc.items.map((l: Doc) => l.name as string);
  const bill = (cheaper: number, dearer: number, date = '2026-12-02') =>
    g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: day(date),
        account: g.acc('331'),
        backReference: receipt,
      },
      [
        [cheaper, 100000],
        [dearer, 120000],
      ]
        .filter(([quantity]) => quantity)
        .map(([quantity, rate]) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate,
          tax: VAT,
        }))
    ) as Promise<Doc>;
  /** A debit note for `quantity` of the bill's line, as its tool drafts it. */
  const note = (
    invoice: Doc,
    line: number,
    date = '2026-12-05',
    quantity = 1
  ) =>
    g.write('create_draft_credit_note', {
      invoiceType: 'PurchaseInvoice',
      invoice: invoice.name,
      date,
      returnReason: 'trả lại',
      lines: [{ item, line, quantity }],
    });
  const back = (
    line: string,
    quantity: number,
    date = '2026-12-10',
    more: Any = {}
  ) => c.back(receipt, [{ line, quantity }], { date, ...more });
  const forNote = async (name: string) =>
    (
      await g.write('draft_stock_return_for_note', {
        invoiceType: 'PurchaseInvoice',
        note: name,
        date: '2026-12-11',
      })
    ).drafts[0].name as string;
  return { ...c, item, receipt, cheap, dear, bill, note, back, forNote };
}
