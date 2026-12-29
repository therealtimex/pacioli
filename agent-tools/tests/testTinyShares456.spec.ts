/**
 * Issue 456: what credit notes leave of a sale's VAT is worked out as a share.
 * VAT of 0.8 dollars credited as 0.1 and 0.7 leaves 1.1e-16 of it, not 0: the
 * VAT return ended in an error. Made-up company and figures (shared rule 9).
 */
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const SI = 'SalesInvoice';
const usd = { exchangeRate: '25000' };
const nameOf = (r: Any) => String(r.draft?.name ?? r.name);

/** Goods that left on 20 September, on an invoice of October. */
async function shipped(c: Company) {
  const stock = await c.write('create_draft_stock_movement', {
    ...{ movementType: 'MaterialReceipt', date: '2026-07-01' },
    items: [
      { item: 'Hàng', quantity: 9, rate: '5000', toLocation: c.location },
    ],
  });
  await c.post('StockMovement', stock.name);
  const order = nameOf(
    await c.write('create_draft_sales_order', {
      ...{ party: 'KH USD', date: '2026-09-10', ...usd },
      items: [{ item: 'Hàng', quantity: 8, rate: '1', tax: 'VAT-10-OUT' }],
    })
  );
  await c.write('confirm_order', { order });
  const shipment = nameOf(
    await c.write('draft_shipment_from_order', {
      ...{ order, date: '2026-09-20', ...usd },
    })
  );
  await c.post('Shipment', shipment);
  return c.write('draft_invoice_from_shipment', {
    ...{ shipment, date: '2026-10-02', ...usd },
  });
}

/** A service, of a day that nobody said. */
const served = (c: Company) =>
  c.write('create_draft_sales_invoice', {
    ...{ party: 'KH USD', date: '2026-10-02', ...usd },
    items: [{ item: 'Dịch vụ', quantity: 8, tax: 'VAT-10-OUT', rate: '1' }],
  });

/** What September's return says of 8 dollars and 10% VAT, `credited` since. */
async function september(credited: number[], isDirectNext: boolean) {
  const direct = { method: 'direct', effectiveFrom: '2026-10-01' };
  const c = await make(
    'tt133',
    isDirectNext ? { vatMethod: direct } : undefined
  );
  await c.fyo.doc
    .getNewDoc('Party', {
      ...{ name: 'KH USD', role: 'Customer', currency: 'USD' },
      defaultAccount: c.acc('131'),
    })
    .sync();
  const invoice = nameOf(await (isDirectNext ? served(c) : shipped(c)));
  await c.post(SI, invoice);
  const item = isDirectNext ? 'Dịch vụ' : 'Hàng';
  for (const quantity of credited) {
    const note = await c.write('create_draft_credit_note', {
      ...{ invoiceType: SI, invoice, date: '2026-10-05', returnReason: 'x' },
      lines: [{ item, quantity }],
    });
    await c.post(SI, note.name);
  }
  const { salesAcross } = await c.read('get_vat_return', { period: '2026-09' });
  await closeAll();
  return salesAcross as Any;
}

for (const [what, list, isDirectNext] of [
  ['shipped in September', 'invoicedLater', false],
  ['of an unknown day, direct from October', 'maybeBeforeDirect', true],
] as const)
  test(`456: a sale in dollars, ${what}, credited in two notes`, async (t) => {
    t.notOk(await september([8], isDirectNext), 'in full by one: not named');
    t.notOk(await september([1, 7], isDirectNext), 'nor in full by two');
    const said = await september([1, 6], isDirectNext);
    const { sales } = said?.[list] ?? { sales: [] };
    t.equal(sales.length, 1, 'an eighth is left: named');
    t.deepEqual([+sales[0]?.net, +sales[0]?.vat], [25000, 2500], 'by the rest');
    t.end();
  });
