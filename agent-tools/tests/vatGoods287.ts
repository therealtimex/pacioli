/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 287: a company in tax group 2 with stock, and what its specs do with
 * goods: receive, bill, sell, move, issue, send back. Synthetic (shared rule
 * 9).
 */
import type test from 'tape';
import type { DocValueMap } from 'fyo/core/types';
import type { PostingGate } from 'models/posting/gate';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { draftInvoiceFromStockTransfer } from 'models/inventory/stockLinks';
import { stockValueTie } from 'models/inventory/stockReads';
import { withReturnReason } from 'tests/helpers';
import { wholeBill } from 'tests/wholeBill';
import { Any, Company, group, make, status } from './vatCompany287';

export const day = (d: string) => new Date(`${d}T00:00:00`);
export const VAT = 'VAT-10-IN';
export const METHODS = ['FIFO', 'MovingAverage'] as const;

/**
 * A micro-enterprise (group 2), a household on the income method, or 'tt133',
 * a company that deducts VAT. Their documents post as they are submitted.
 */
export async function goods(
  method: typeof METHODS[number],
  taxGroup: number | 'household' | 'tt133' = 2,
  gate: false | PostingGate = false,
  /** More of the setup's choices, such as the currency of the books. */
  setup: DocValueMap = {}
) {
  const c: Company =
    taxGroup === 'household'
      ? await make('household', status('taxableIncome'), gate, setup)
      : taxGroup === 'tt133'
      ? await make('tt133', undefined, gate, setup)
      : await make('micro', group(taxGroup), gate, setup);
  const { fyo } = c;
  const set = async (schemaName: string, value: DocValueMap) =>
    (await fyo.doc.getDoc(schemaName)).setAndSync(value);
  await set('InventorySettings', { valuationMethod: method });
  await set('AccountingSettings', {
    enableDiscounting: true,
    discountAccount: c.acc('711'),
  });
  let n = 0;
  const item = async (rate = 100000) => {
    const name = `Hàng ${++n}`;
    await fyo.doc
      .getNewDoc('Item', {
        name,
        rate,
        for: 'Both',
        trackItem: true,
        incomeAccount: c.acc('5111'),
      })
      .sync();
    return name;
  };
  const post = async (schemaName: string, head: Any, rows: Any[]) => {
    const doc = fyo.doc.getNewDoc(schemaName, head);
    for (const r of rows) await doc.append('items', r);
    await doc.sync();
    await doc.submit();
    return doc;
  };
  const { location } = c;
  const receive = (
    lines: { item: string; quantity: number; rate: number }[],
    date: string
  ) =>
    post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(date) },
      lines.map((l) => ({ location, ...l }))
    );
  await fyo.doc.getNewDoc('Location', { name: 'Kho 2' }).sync();
  const ship = (
    name: string,
    date: string,
    quantity: number,
    from: string = location
  ) =>
    post('Shipment', { party: 'KH', date: day(date) }, [
      { item: name, location: from, quantity, rate: 150000 },
    ]);
  const move = (name: string, date: string, quantity: number) =>
    post(
      'StockMovement',
      { movementType: 'MaterialTransfer', date: day(date) },
      [
        {
          item: name,
          fromLocation: location,
          toLocation: 'Kho 2',
          quantity,
          rate: 100000,
        },
      ]
    );
  const issue = (
    name: string,
    date: string,
    quantity: number,
    from: string = location
  ) =>
    post('StockMovement', { movementType: 'MaterialIssue', date: day(date) }, [
      {
        item: name,
        fromLocation: from,
        quantity,
        rate: 100000,
        account: c.acc('6422'),
      },
    ]);
  /** The stock's value of an item at a location. */
  const worth = async (name: string, at: string = location) =>
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['value'],
        filters: { item: name, location: at },
      })) as Any[]
    ).reduce((a: number, e) => a + Number(e.value), 0);
  /**
   * The bill made from a receipt; `lines` by item, the others dropped. The first
   * is for all that came in; a further one as Pacioli drafts it.
   */
  const billOf = async (
    receipt: Doc,
    date: string,
    lines: Record<string, DocValueMap>
  ) => {
    const isFurther = await fyo.db.count('PurchaseInvoice', {
      filters: { backReference: receipt.name!, submitted: true },
    });
    const drafted = async () => {
      const { name } = await draftInvoiceFromStockTransfer(fyo, {
        transferType: 'PurchaseReceipt',
        transfer: receipt.name!,
        date,
      });
      return (await fyo.doc.getDoc('PurchaseInvoice', name)) as Invoice;
    };
    const bill = isFurther
      ? await drafted()
      : await wholeBill(fyo, receipt.name!, day(date));
    const rows = bill.items as Doc[];
    for (let i = rows.length - 1; i >= 0; i--)
      if (!lines[rows[i].item as string]) await bill.remove('items', i);
    for (const l of bill.items as Doc[])
      await l.setMultiple({ tax: VAT, ...lines[l.item as string] });
    await bill.sync();
    await bill.submit();
    return bill;
  };
  const sendBack = async (
    receipt: Doc,
    name: string,
    date: string,
    quantity: number,
    rate = 100000
  ) =>
    post(
      'PurchaseReceipt',
      { party: 'NCC', date: day(date), returnAgainst: receipt.name },
      [{ item: name, location, quantity: -quantity, rate }]
    );
  const noteOf = async (
    bill: Invoice,
    date: string,
    quantities: Record<string, number>
  ) => {
    const note = withReturnReason((await bill.getReturnDoc()) as Invoice);
    await note.set('date', day(date));
    const rows = note.items as Doc[];
    for (let i = rows.length - 1; i >= 0; i--)
      if (!quantities[rows[i].item as string]) await note.remove('items', i);
    for (const l of note.items as Doc[])
      await l.set('quantity', -quantities[l.item as string]);
    await note.sync();
    await note.submit();
    return note;
  };
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as Any[]
    ).map((a) => [a.name, String(a.accountNumber ?? '')])
  );
  /** Account number → debit − credit, over the documents; zeros left out. */
  const gl = async (...docs: Doc[]) => {
    const out: Record<string, number> = {};
    for (const d of docs)
      for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['account', 'debit', 'credit'],
        filters: { referenceName: d.name!, reverted: false, reverts: null },
      })) as Any[]) {
        const k = numbers.get(r.account)!;
        out[k] = (out[k] ?? 0) + Number(r.debit) - Number(r.credit);
      }
    return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
  };
  const tie = () => stockValueTie(fyo, '2026-12-31');
  const ties = async (t: test.Test, label: string) => {
    const x = await tie();
    t.ok(
      x.ties,
      `${label}: the stock (${x.stockValue.float}) ties to 1561 (${x.ledger.float})`
    );
  };
  return {
    ...c,
    item,
    post,
    receive,
    ship,
    move,
    issue,
    worth,
    billOf,
    sendBack,
    noteOf,
    gl,
    tie,
    ties,
  };
}
export type Goods = Awaited<ReturnType<typeof goods>>;
