/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 472, for its specs: a made-up company that invoices or is billed,
 * credits, and moves the goods from the invoice or from the order.
 */
import { creditedUnits } from 'models/inventory/creditedUnits';
import { make } from './vatCompany287';

type Any = any;
export const day = (n: number) => `2026-08-${String(n).padStart(2, '0')}`;
export const nameOf = (x: Any) => (x.draft ?? x).name as string;

export const SIDES = {
  sale: {
    invoice: 'SalesInvoice',
    transfer: 'Shipment',
    party: 'KH',
    rate: '20000',
    create: 'create_draft_sales_invoice',
    order: 'create_draft_sales_order',
    move: 'draft_shipment_from_invoice',
    moveOrder: 'draft_shipment_from_order',
  },
  bill: {
    invoice: 'PurchaseInvoice',
    transfer: 'PurchaseReceipt',
    party: 'NCC',
    rate: '10000',
    create: 'create_draft_purchase_invoice',
    order: 'create_draft_purchase_order',
    move: 'draft_receipt_from_invoice',
    moveOrder: 'draft_receipt_from_order',
  },
} as const;

/** Drafted from an invoice; where it is asked, all credited units move too. */
export async function allMove(
  write: (tool: string, input: Any) => Promise<Any>,
  tool: string,
  input: Any
) {
  try {
    return await write(tool, input);
  } catch (e) {
    const { linkCode, unclear } = (e as Any).details ?? {};
    if (linkCode !== 'ASK_IF_CREDITED') throw e;
    const creditedNotSent = unclear.map((u: Any) => ({
      ...{ item: u.item, units: 0 },
    }));
    return write(tool, { ...input, creditedNotSent });
  }
}

const EXTRA = 'Miền Nam';
/** Quantity, rate, cost centre, discount in percent. */
export type ItsLine = [number, number, string?, number?];

export async function company(side: keyof typeof SIDES) {
  const c = await make('tt133');
  const s = SIDES[side];
  await c.write('create_cost_center', { name: EXTRA });
  if (side === 'sale')
    await c.post(
      'PurchaseReceipt',
      nameOf(
        await c.write('create_draft_purchase_receipt', {
          party: 'NCC',
          date: day(1),
          items: [
            { item: 'Hàng', quantity: 90, rate: '10000', location: c.location },
          ],
        })
      )
    );
  const lines = (quantity: number) => [
    { item: 'Hàng', quantity, rate: s.rate, tax: null },
  ];
  const invoice = async (quantity: number) => {
    const name = nameOf(
      await c.write(s.create, {
        party: s.party,
        date: day(3),
        items: lines(quantity),
      })
    );
    await c.post(s.invoice, name);
    return name;
  };
  const order = async (quantity: number) => {
    const name = nameOf(
      await c.write(s.order, {
        party: s.party,
        date: day(2),
        items: lines(quantity),
      })
    );
    await c.write('confirm_order', { order: name, reason: 'agreed' });
    return name;
  };
  const invoiceOrder = async (name: string) => {
    const its = nameOf(
      await c.write('draft_invoice_from_order', { order: name, date: day(3) })
    );
    await c.post(s.invoice, its);
    return its;
  };
  const note = async (
    of: string,
    quantity: number,
    isPosted = true,
    line?: number
  ) => {
    const name = nameOf(
      await c.write('create_draft_credit_note', {
        invoiceType: s.invoice,
        invoice: of,
        date: day(6),
        lines: [{ item: 'Hàng', quantity, ...(line ? { line } : {}) }],
        returnReason: 'fewer wanted',
      })
    );
    if (isPosted) await c.post(s.invoice, name);
    return name;
  };
  const setDraft = (name: string, on: number, ...quantities: number[]) =>
    c.write('update_draft_stock_document', {
      schemaName: s.transfer,
      name,
      party: s.party,
      date: day(on),
      items: quantities.map((quantity, i) => ({
        ...{ item: 'Hàng', quantity, rate: s.rate, location: c.location },
        ...(i ? { costCenter: EXTRA } : {}),
      })),
    });
  const discard = (name: string) =>
    c.write('discard_draft', { schemaName: s.transfer, name });
  /** A draft from an invoice or an order; `quantity` sets it to that. */
  const answer = (from: { invoice: string } | { order: string }, on: number) =>
    'order' in from
      ? c.write(s.moveOrder, { ...from, date: day(on), location: c.location })
      : allMove(c.write, s.move, { ...from, date: day(on) });
  const draft = async (
    from: { invoice: string } | { order: string },
    on: number,
    quantity?: number
  ) => {
    const name = nameOf(await answer(from, on));
    if (quantity) await setDraft(name, on, quantity);
    return name;
  };
  const move = async (...of: Parameters<typeof draft>) => {
    const name = await draft(...of);
    await c.post(s.transfer, name);
    return name;
  };
  const back = async (of: string) => {
    const r = await c.write('draft_stock_return_for_note', {
      invoiceType: s.invoice,
      note: of,
    });
    for (const d of r.drafts) await c.post(s.transfer, d.name);
  };
  /** A draft invoice with these lines instead, posted. */
  const setTo = async (name: string, quantities: [number, string?][]) => {
    await c.write('update_draft_invoice', {
      schemaName: s.invoice,
      name,
      party: s.party,
      date: day(3),
      items: quantities.map(([quantity, orderItem], i) => ({
        ...lines(quantity)[0],
        ...(orderItem ? { orderItem } : {}),
        // Two lines of one item differ by their cost centre.
        ...(i ? { costCenter: EXTRA } : {}),
      })),
    });
    await c.post(s.invoice, name);
    return name;
  };
  const draftOfOrder = async (order: string) =>
    nameOf(await c.write('draft_invoice_from_order', { order, date: day(3) }));
  const orderLine = async (name: string) =>
    (await c.read('get_order', { order: name })).order.progress.lines[0]
      .orderItem as string;
  /** Goods first, and the draft of their invoice. */
  const goodsFirst = async (quantity: number) => {
    const isSale = side === 'sale';
    const name = nameOf(
      await c.write(
        isSale ? 'create_draft_shipment' : 'create_draft_purchase_receipt',
        {
          party: s.party,
          date: day(3),
          items: [
            { item: 'Hàng', quantity, rate: s.rate, location: c.location },
          ],
        }
      )
    );
    await c.post(s.transfer, name);
    return nameOf(
      await c.write(
        isSale ? 'draft_invoice_from_shipment' : 'draft_invoice_from_receipt',
        { [isSale ? 'shipment' : 'receipt']: name, date: day(3) }
      )
    );
  };
  /**
   * A draft with these lines instead, the first of which it has: one item at
   * several prices, as a person enters it. `off`: a discount, in percent.
   */
  const setLines = async (schemaName: string, name: string, its: ItsLine[]) => {
    if (its.some((l) => l[3])) {
      const settings = await c.fyo.doc.getDoc('AccountingSettings');
      await settings.setAndSync({
        ...{ enableDiscounting: true, discountAccount: c.acc('711') },
      });
    }
    const doc = (await c.doc(schemaName, name)) as Any;
    const [first] = doc.items;
    const fields = ['item', 'account', 'location'].filter((f) => first[f]);
    const of = Object.fromEntries(fields.map((f) => [f, first[f]]));
    for (let i = 1; i < its.length; i++) await doc.append('items', { ...of });
    for (const [i, [quantity, rate, costCenter, off]] of its.entries()) {
      const row = doc.items[i];
      // An order's line works its quantity out from this one.
      const isOrder = schemaName.endsWith('Order');
      await row.set(isOrder ? 'transferQuantity' : 'quantity', quantity);
      await row.set('rate', c.fyo.pesa(rate));
      if (costCenter) await row.set('costCenter', costCenter);
      if (off) await row.set('setItemDiscountAmount', false);
      if (off) await row.set('itemDiscountPercent', off);
    }
    await doc.sync();
  };
  /** A draft shipment or receipt with so many of each line. */
  const setUnits = async (name: string, units: number[]) => {
    const doc = (await c.doc(s.transfer, name)) as Any;
    for (let i = doc.items.length - 1; i >= 0; i--)
      if (units[i]) await doc.items[i].set('quantity', units[i]);
      else await doc.remove('items', i);
    await doc.sync();
  };
  const cancel = (name: string) => c.post(s.invoice, name, 'cancel');
  const asked = async (name: string) =>
    (await creditedUnits(await c.fyo.doc.getDoc(s.transfer, name))).map((u) => [
      u.units,
      u.asked,
      u.credited,
      ...u.notes,
    ]);
  return {
    ...{ invoice, order, invoiceOrder, note, draft, move, back, asked },
    ...{
      c,
      answer,
      cancel,
      discard,
      setDraft,
      setTo,
      draftOfOrder,
      orderLine,
      goodsFirst,
      setLines,
      setUnits,
    },
  };
}
