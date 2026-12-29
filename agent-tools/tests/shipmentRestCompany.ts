/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * For the specs of a shipment that is invoiced only in part: a company, and
 * for each case a customer with an item of their own. Synthetic (shared rule 9).
 */
import { make } from './vatCompany287';
import type { Any } from './vatCompany287';

export const SI = 'SalesInvoice';
export const SH = 'Shipment';
export type Line = [quantity: number, rate: number, batch?: string];
let n = 0;

export async function company() {
  const c: Any = await make('tt133');
  await c.write('update_inventory_settings', { enableBatches: true });
  /** A customer with a new item in stock, and what can happen to it. */
  const sale = async (o: { unit?: string; usd?: true; batches?: string[] }) => {
    const item = `Hàng ${++n}`;
    const party = `Khách ${n}`;
    const location = c.location;
    await c.write('create_party', {
      name: party,
      role: 'Customer',
      ...(o.usd ? { currency: 'USD', defaultAccount: c.acc('131') } : {}),
    });
    await c.write('create_item', {
      ...{ name: item, for: 'Both', itemType: 'Product', tax: null },
      ...{ incomeAccount: c.acc('5111'), trackItem: true },
      ...(o.unit ? { unit: o.unit } : {}),
      ...(o.batches ? { hasBatch: true } : {}),
    });
    for (const batch of o.batches ?? [undefined]) {
      const receipt = await c.write('create_draft_purchase_receipt', {
        ...{ party: 'NCC', date: '2026-12-01' },
        items: [{ item, quantity: 1000, rate: '600', location, batch }],
      });
      await c.post('PurchaseReceipt', receipt.name);
    }
    const ship = async (lines: Line[]) => {
      const items = lines.map(([quantity, rate, batch]) => ({
        ...{ item, quantity, rate: String(rate), location, batch },
      }));
      const d = await c.write('create_draft_shipment', {
        ...{ party, date: '2026-12-02', items },
      });
      await c.post(SH, d.name);
      return d.name as string;
    };
    const ask = (shipment: string, more: Any = {}) =>
      c.write('draft_invoice_from_shipment', {
        ...{ shipment, date: '2026-12-20' },
        ...(o.usd ? { exchangeRate: '25400' } : {}),
        ...more,
      });
    /** Drafted from the shipment, corrected line by line (0: left out). */
    const invoice = async (shipment: string, units?: number[], more = {}) => {
      const d = await ask(shipment, { date: '2026-12-05', ...more });
      const doc = await c.fyo.doc.getDoc(SI, d.name);
      for (let i = (units ?? []).length - 1; i >= 0; i--)
        if (units![i]) await doc.items[i].set('quantity', units![i]);
        else await doc.remove('items', i);
      await doc.sync();
      await c.post(SI, d.name);
      return d.name as string;
    };
    const back = async (shipment: string, quantity: number) => {
      const d = await c.write('draft_stock_return', {
        against: { schemaName: SH, name: shipment },
        ...{ lines: [{ item, quantity }], date: '2026-12-07' },
        invoiceSent: false,
      });
      await c.post(SH, d.name ?? d.draft.name);
    };
    const credit = async (invoice_: string, quantity: number) => {
      const d = await c.write('create_draft_credit_note', {
        ...{ invoiceType: SI, invoice: invoice_, date: '2026-12-06' },
        ...{ returnReason: 'x', lines: [{ item, line: 1, quantity }] },
      });
      return d.name as string;
    };
    /** Made from an order of ten, with this many units. */
    const ofOrder = async (order: string, what: string, quantity: number) => {
      const d = await c.write(`draft_${what}_from_order`, {
        ...{ order, date: '2026-12-02' },
        ...(what === 'shipment' ? { location } : {}),
      });
      const type = what === 'shipment' ? SH : SI;
      const doc = await c.fyo.doc.getDoc(type, d.draft.name);
      await doc.items[0].set('quantity', quantity);
      await doc.sync();
      await c.post(type, doc.name);
      return doc.name as string;
    };
    const order = async () => {
      const d = await c.write('create_draft_sales_order', {
        ...{ party, date: '2026-12-01' },
        items: [{ item, quantity: 10, rate: '1000', tax: null }],
      });
      await c.write('confirm_order', { order: d.name, reason: 'ok' });
      return d.name as string;
    };
    /** Units credited, and their goods back for that note. */
    const creditBack = async (invoice_: string, units = 1) => {
      const note = await credit(invoice_, units);
      await c.post(SI, note);
      const { drafts } = await c.write('draft_stock_return_for_note', {
        ...{ invoiceType: SI, note, date: '2026-12-07' },
      });
      for (const d of drafts) await c.post(SH, d.name);
      return drafts[0].returnAgainst as string;
    };
    /** An invoice of its own, not made from the shipment. */
    const own = async (quantity: number) => {
      const d = await c.write('create_draft_sales_invoice', {
        ...{ party, date: '2026-12-10' },
        items: [{ item, quantity, rate: '1000', tax: null }],
      });
      await c.post(SI, d.name);
      return d.name as string;
    };
    /** A shipment made from an invoice, with this many units. */
    const shipFor = async (invoice_: string, quantity: number) => {
      const d = await c.write('draft_shipment_from_invoice', {
        ...{ invoice: invoice_, date: '2026-12-10', location },
      });
      const doc = await c.fyo.doc.getDoc(SH, d.name);
      await doc.items[0].set('quantity', quantity);
      await doc.sync();
      await c.post(SH, d.name);
      return d.name as string;
    };
    return {
      ...{ item, party, ship, ask, invoice, back, credit, order, ofOrder },
      ...{ own, shipFor, creditBack },
    };
  };
  return { ...c, sale };
}

/** The draft's lines, or why there is none. */
export const told = async (asked: Any) => {
  try {
    const { items } = await asked;
    return items
      .map((l: Any) => `${Number(l.quantity)} at ${Number(l.rate)}`)
      .join();
  } catch (error) {
    return (error as Error).message;
  }
};
