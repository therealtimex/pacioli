/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A bill made from a goods receipt, or an invoice from a shipment, for a party
 * in another currency: at the rate given and never at 1, with the prices in
 * that currency (issue 436). All names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Any, Company } from './vatCompany287';
import { closeAll, make } from './vatCompany287';

const PI = 'PurchaseInvoice';
const SI = 'SalesInvoice';
const money = (x: Any) => Number(x?.float ?? x);
const refused = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (e) {
    return e as Any;
  }
  return null;
};

async function trade(currency = 'USD', setup: Any = {}, type = 'tt133') {
  const c = await make(type, undefined, true, setup);
  for (const [name, role, account] of [
    ['Abroad', 'Supplier', '331'],
    ['Buyer', 'Customer', '131'],
  ])
    await c.fyo.doc
      .getNewDoc('Party', {
        ...{ name, role, currency },
        defaultAccount: c.acc(account),
      })
      .sync();
  const receive = async (rate: string, party = 'Abroad') => {
    const { name } = await c.write('create_draft_purchase_receipt', {
      party,
      date: '2026-08-01',
      items: [{ item: 'Hàng', quantity: 10, rate, location: c.location }],
    });
    await c.post('PurchaseReceipt', name);
    return name as string;
  };
  const bill = (receipt: string, more: Any = {}) =>
    c.write('draft_invoice_from_receipt', {
      ...{ receipt, date: '2026-08-03' },
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
      ...more,
    });
  return { c, receive, bill };
}
const shown = async (c: Company, schemaName: string, name: string) => {
  const d = (await c.doc(schemaName, name)) as Any;
  return [
    d.currency,
    d.exchangeRate,
    money(d.items[0].rate),
    money(d.netTotal),
  ];
};

test('a bill from a goods receipt for a supplier in dollars', async (t) => {
  const { c, receive, bill } = await trade();
  const receipt = await receive('222739');
  const none = await refused(() => bill(receipt));
  t.equal(none?.code, 'VALIDATION_ERROR', 'no rate: refused');
  t.equal(none?.details?.linkCode, 'EXCHANGE_RATE_REQUIRED');
  t.equal(none?.details?.field, 'exchangeRate');
  t.ok(/in USD.*give the invoice's exchangeRate/.test(none?.message));
  t.equal((await c.fyo.db.getAllRaw(PI)).length, 0, 'and nothing was drafted');
  const made = await bill(receipt, { exchangeRate: '25340' });
  t.deepEqual(
    await shown(c, PI, made.name),
    ['USD', 25340, 8.79, 87.9],
    'the price the supplier prints'
  );
  t.ok(/prices of PREC-1001 are in VND.*25340/.test(made.priceNote));
  t.ok(made.next.startsWith('compare the prices (priceNote)'));
  const approval = await c.post(PI, made.name);
  t.notOk(approval.rateCheck[0].isOne, 'no word about a rate of 1');
  const { '3389': left, '331': owed } = await c.balances('3389', '331');
  t.equal(owed, -2450125, 'owed: 96.69 dollars at 25,340');
  t.ok(Math.abs(left) <= 5, `3389 has only rounding (${left})`);

  const second = await receive('222739');
  const vnd = await refused(() => bill(second, { vndRate: '25340' }));
  t.equal(vnd?.details?.field, 'vndRate', 'vndRate is for đồng elsewhere');
  await closeAll();
  t.end();
});

test('the price: exact, too small for cents, and in the books’ own currency', async (t) => {
  const { c, receive, bill } = await trade();
  for (const [inBooks, exchangeRate, price] of [
    ['222738.6', '25340', 8.79],
    ['241833.5565', '27512.35', 8.79],
    ['241834', '27512.35', 8.79],
    ['5', '25340', 0.0002],
    ['222739.77', '25340', 8.790046],
  ] as const) {
    const { name } = await bill(await receive(inBooks), { exchangeRate });
    t.equal((await shown(c, PI, name))[2], price, `${inBooks} đồng`);
  }
  const own = await receive('222739', 'NCC');
  const no = await refused(() => bill(own, { exchangeRate: '25340' }));
  t.equal(no?.details?.field, 'exchangeRate', 'a rate nobody needs: refused');
  const made = await bill(own);
  t.deepEqual(await shown(c, PI, made.name), ['VND', 1, 222739, 2227390]);
  t.notOk('priceNote' in made, 'and nothing is said');
  await closeAll();
  t.end();
});

test('the receipt has another price: the note’s way is right', async (t) => {
  const { c, receive, bill } = await trade('USD', {}, 'household');
  const left = async () => (await c.balances('3389'))['3389'];
  const made = await bill(await receive('222740'), { exchangeRate: '25340' });
  t.equal((await shown(c, PI, made.name))[2], 8.79006, 'a little off');
  for (const words of [
    /differ, also by very little\? Check the rate first/,
    /don't correct the price on the bill only/,
    /discard this draft \(discard_draft\), cancel PREC-1001/,
    /price in VND at the rate that the accountant confirms, not rounded/,
    /wrong, discard this draft and draft it again with the right one/,
    /a receipt of its own for each price.*partOfInvoice: true/,
    /later rate alone doesn't make PREC-1001 wrong/,
    /which rate applies to this purchase/,
    /cancel nothing: the accountant checks/,
    /fewer units\? Correct the quantity with update_draft_invoice/,
  ])
    t.ok(words.test(made.priceNote), String(words));
  await c.discard(made.name);
  await c.post('PurchaseReceipt', 'PREC-1001', 'cancel');
  t.equal(await left(), 0, 'nothing is left of the first receipt');
  const again = await bill(await receive('222738.6'), {
    exchangeRate: '25340',
  });
  t.equal((await shown(c, PI, again.name))[2], 8.79, 'as the supplier has it');
  const asked = await c.post(PI, again.name);
  t.deepEqual(asked.vatInCost?.left, [], 'the approval has nothing to say');
  t.ok(Math.abs(await left()) <= 5, 'the VAT is on the goods');

  // At a wrong rate: only a new draft has the right price.
  const receipt = await receive('222738.6');
  const wrong = await bill(receipt, { exchangeRate: '25000' });
  t.equal((await shown(c, PI, wrong.name))[2], 8.909544, 'worked out at it');
  await c.discard(wrong.name);
  const right = await bill(receipt, { exchangeRate: '25340' });
  t.equal((await shown(c, PI, right.name))[2], 8.79, 'drafted again');
  await c.post(PI, right.name);

  // One invoice, the item at two prices: a receipt and a bill for each.
  const its = [await receive('222738.6'), await receive('80074.4')];
  const number = { invoiceSeries: '1C26TAA', invoiceNumber: '77' };
  // In the invoice's own currency: 96.69 and 34.76.
  const PART = { partOfInvoice: true, partOfInvoiceTotal: '131.45' };
  for (const [i, name] of its.entries()) {
    const more = { exchangeRate: '25340', ...number };
    if (i) {
      const no = await refused(() => bill(name, more));
      t.equal(no?.code, 'CONFLICT', 'the second needs partOfInvoice');
    }
    const part = await bill(name, i ? { ...more, ...PART } : more);
    const said = await c.post(PI, part.name);
    t.deepEqual(said.vatInCost?.left, [], `part ${i + 1}: nothing to say`);
  }
  t.ok(Math.abs(await left()) <= 5, 'and nothing stays');
  const was = await left();
  const only = await bill(await receive('222740'), { exchangeRate: '25340' });
  await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: only.name, party: 'Abroad' },
    ...{ date: '2026-08-03', exchangeRate: '25340' },
    items: [{ item: 'Hàng', quantity: 10, rate: '8.79', tax: 'VAT-10-IN' }],
  });
  const warned = await c.post(PI, only.name);
  t.equal(warned.vatInCost?.left?.[0]?.kind, 'price', 'the approval names it');
  t.equal(
    Math.round((await left()) - was),
    222725,
    'corrected on the bill only: its VAT waits'
  );
  await closeAll();
  t.end();
});

test('goods from an order have its price, at any day’s rate', async (t) => {
  const { c, bill } = await trade();
  const { name: order } = await c.write('create_draft_purchase_order', {
    ...{ party: 'Abroad', date: '2026-07-20', exchangeRate: '25000' },
    items: [{ item: 'Hàng', quantity: 10, rate: '8.79', tax: 'VAT-10-IN' }],
  });
  await c.write('confirm_order', { order });
  const made = await c.write('draft_receipt_from_order', {
    ...{ order, date: '2026-08-01', exchangeRate: '25340' },
  });
  const [row] = (await c.fyo.db.getAllRaw('PurchaseReceipt', {
    fields: ['name'],
  })) as { name: string }[];
  t.ok(made, 'received at 25,340');
  await c.post('PurchaseReceipt', row.name);
  const b = await bill(row.name, { exchangeRate: '25400' });
  t.deepEqual(await shown(c, PI, b.name), ['USD', 25400, 8.79, 87.9]);
  await c.discard(b.name);
  const far = await bill(row.name, { exchangeRate: '30000' });
  t.equal(
    (await shown(c, PI, far.name))[2],
    7.42462,
    'too far from the order’s: worked out from the receipt'
  );
  await closeAll();
  t.end();
});

test('one delivery at two prices, billed in parts', async (t) => {
  const { c, bill } = await trade();
  const { name: receipt } = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'Abroad', date: '2026-08-01' },
    items: [
      { item: 'Hàng', quantity: 10, rate: '222739', location: c.location },
      { item: 'Hàng', quantity: 5, rate: '80074', location: c.location },
    ],
  });
  await c.post('PurchaseReceipt', receipt);
  const more = (invoiceNumber: string) => ({
    ...{ exchangeRate: '25340', invoiceSeries: '1C26TAA', invoiceNumber },
    lineTaxes: [1, 2].map((line) => ({ line, tax: 'VAT-10-IN' })),
  });
  const first = await bill(receipt, more('1'));
  await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: first.name, party: 'Abroad' },
    ...{ date: '2026-08-03', exchangeRate: '25340' },
    ...{ invoiceSeries: '1C26TAA', invoiceNumber: '1' },
    items: [{ item: 'Hàng', quantity: 4, rate: '8.79', tax: 'VAT-10-IN' }],
  });
  await c.post(PI, first.name);
  const second = await bill(receipt, more('2'));
  const d = (await c.doc(PI, second.name)) as Any;
  t.deepEqual(
    d.items.map((l: Any) => [l.quantity, money(l.rate), money(l.amount)]),
    [
      [6, 8.79, 52.74],
      [5, 3.16, 15.8],
    ],
    'what is left, at the prices that fit the receipt'
  );
  await c.post(PI, second.name);
  const { '3389': left } = await c.balances('3389');
  t.ok(Math.abs(left) <= 5, `3389 has only rounding (${left})`);
  await closeAll();
  t.end();
});

test('an invoice from a shipment for a customer in dollars', async (t) => {
  const { c, receive } = await trade();
  await receive('100000');
  const { name: shipment } = await c.write('create_draft_shipment', {
    ...{ party: 'Buyer', date: '2026-08-02' },
    items: [
      { item: 'Hàng', quantity: 2, rate: '304080', location: c.location },
    ],
  });
  await c.post('Shipment', shipment);
  const sell = (more: Any = {}) =>
    c.write('draft_invoice_from_shipment', {
      ...{ shipment, date: '2026-08-03' },
      lineTaxes: [{ line: 1, tax: 'VAT-10-OUT' }],
      ...more,
    });
  const none = await refused(() => sell());
  t.equal(none?.details?.linkCode, 'EXCHANGE_RATE_REQUIRED');
  const made = await sell({ exchangeRate: '25340' });
  t.deepEqual(await shown(c, SI, made.name), ['USD', 25340, 12, 24]);
  t.ok(/agreed with the customer/.test(made.priceNote));
  t.notOk(/receive the goods again/.test(made.priceNote), 'no receipt here');
  await closeAll();
  t.end();
});

test('a supplier in đồng, books in dollars: the bank’s rate', async (t) => {
  const { c, receive, bill } = await trade('VND', { currency: 'USD' });
  const receipt = await receive('10');
  const none = await refused(() => bill(receipt));
  t.equal(none?.details?.field, 'vndRate', 'asked for as elsewhere');
  const made = await bill(receipt, { vndRate: '25400' });
  t.deepEqual(await shown(c, PI, made.name), [
    ...['VND', 1 / 25400, 254000, 2540000],
  ]);
  t.ok(/\(25400\)/.test(made.priceNote), 'said as the bank prints it');
  await closeAll();
  t.end();
});
