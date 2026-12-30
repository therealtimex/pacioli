/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364: goods that go back before they are billed, through the tools. A
 * supplier's and a customer's goods, first in, first out and at average cost.
 * Synthetic (shared rule 9).
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import type { Doc } from 'fyo/model/doc';
import { invokeAgentTool } from '../invoke';
import { AgentCallStore } from '../store';
import { draftStockReturnTool } from '../tools/stockLinks';
import { company, drafts, K, P, refused, units, warned } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS } from './vatGoods287';

for (const method of METHODS) {
  test(`${method}: some go back, and the bill is for the rest`, async (t) => {
    for (const kind of ['household', 'tt133']) {
      const { g, post, came, back, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 10, 100]], '2026-12-01');
      const d = await back(receipt, [{ item: a, quantity: 2 }], {
        wentBackOn: '2026-12-05',
        note: 'Hàng lỗi',
      });
      t.deepEqual(
        [d.status, d.isReturn, d.returnAgainst, units(d), d.date],
        ['Draft', true, receipt, [-2], '2026-12-10']
      );
      t.deepEqual(
        d.left.map((l: Any) => [l.came, l.notReturned]),
        [[10, 8]]
      );
      t.deepEqual(warned(d), []);
      const terms = await g.fyo.getValue(P, d.name, 'terms');
      t.equal(terms, '2026-12-05: Hàng lỗi', 'the true day is on it');
      const before = await bill(receipt);
      t.deepEqual(units(before), [10], 'a draft return changes no bill');
      t.equal(before.returned[0].onDrafts, 2, 'but it is named');
      await g.write('discard_draft', {
        schemaName: 'PurchaseInvoice',
        name: before.name,
      });
      await post(P, d.name);
      t.deepEqual(await books('1561', '3389'), [800, -800]);
      const b = await bill(receipt);
      t.deepEqual(units(b), [8]);
      t.deepEqual(
        b.returned.map((r: Any) => [r.item, r.quantity, r.returns[0].name]),
        [[a, 2, d.name]]
      );
      await post('PurchaseInvoice', b.name);
      t.equal((await books('3389'))[0], 0, `${kind}: nothing is left to bill`);
      const more = await refused(() =>
        back(receipt, [{ item: a, quantity: 1 }], { date: '2026-12-13' })
      );
      t.equal(more.code, 'TOO_MANY');
      t.ok(/8 are billed .*debit note/.test(more.message), more.message);
      t.equal(more.details.most, 0);
      await g.ties(t, kind);
    }
  });

  test(`${method}: all of it goes back in parts`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    const first = await back(receipt, [{ item: a, quantity: 6 }]);
    const over = await refused(() => back(receipt, [{ item: a, quantity: 5 }]));
    t.equal(over.code, 'TOO_MANY', 'the draft counts');
    t.ok(over.message.includes(first.name), over.message);
    const second = await back(receipt, [{ item: a, quantity: 4 }]);
    await post(P, first.name);
    await post(P, second.name);
    t.deepEqual(await books('1561', '3389'), [0, 0]);
    const none = await refused(() => bill(receipt));
    t.equal(none.code, 'NOTHING_TO_INVOICE');
    t.ok(
      none.message.includes(first.name) && none.message.includes(second.name)
    );
    t.equal(await drafts(g, 'PurchaseInvoice'), 0);
  });

  test(`${method}: several prices`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came(
      [
        [a, 5, 100],
        [a, 5, 120],
      ],
      '2026-12-01'
    );
    const which = await refused(() =>
      back(receipt, [{ item: a, quantity: 1 }])
    );
    t.equal(which.code, 'WHICH_LINE');
    const { lines } = which.details;
    t.deepEqual(
      lines.map((l: Any) => [Number(l.rate), l.came, l.notReturned]),
      [
        [100 * K, 5, 5],
        [120 * K, 5, 5],
      ]
    );
    t.equal(await drafts(g), 0, 'nothing is drafted');
    const d = await back(receipt, [{ line: lines[1].line, quantity: 1 }]);
    await post(P, d.name);
    t.deepEqual(await books('1561', '3389'), [980, -980]);
    const b = await bill(receipt);
    t.deepEqual(units(b), [5, 4], 'less of the dearer line');
    await post('PurchaseInvoice', b.name);
    t.deepEqual(await books('1561', '3389'), [1078, 0], 'with its VAT');
    const e = await company(method);
    const x = await e.g.item();
    const all = await e.came(
      [
        [x, 5, 100],
        [x, 5, 120],
      ],
      '2026-12-01'
    );
    const whole = await e.back(all, [{ item: x, quantity: 10 }]);
    t.deepEqual(units(whole), [-5, -5], 'all of them need no question');
  });

  test(`${method}: several prices, a bill for some at one: other drafts count`, async (t) => {
    const { g, came, back } = await company(method);
    const a = await g.item();
    const receipt = await came(
      [
        [a, 5, 100],
        [a, 5, 120],
      ],
      '2026-12-01'
    );
    await g.post(
      'PurchaseInvoice',
      {
        party: 'NCC',
        date: new Date('2026-12-02T00:00:00'),
        account: g.acc('331'),
        backReference: receipt,
      },
      [
        {
          item: a,
          account: g.acc('3389'),
          quantity: 2,
          rate: 100 * K,
          tax: 'VAT-10-IN',
        },
      ]
    );
    const { lines } = (
      await refused(() => back(receipt, [{ item: a, quantity: 1 }]))
    ).details;
    const cheaper = (quantity: number) =>
      back(receipt, [{ line: lines[0].line, quantity }]);
    // Of the 5 at 100, 2 are billed: 3 may go back without a debit note.
    const first = await cheaper(2);
    const over = await refused(() => cheaper(2));
    t.deepEqual(
      [over.code, over.details?.most],
      ['TOO_MANY', 1],
      'the 2 on the draft are taken off, not added'
    );
    t.ok(over.message.includes(first.name), over.message);
    t.deepEqual(units(await cheaper(1)), [-1], 'the last one may');
    t.equal((await refused(() => cheaper(1))).details?.most, 0, 'none is left');
    const dearer = [{ line: lines[1].line, quantity: 5 }];
    t.deepEqual(units(await back(receipt, dearer)), [-5], 'no bill at 120');
  });

  test(`${method}: a customer's goods come back`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method, 'tt133');
    const a = await g.item();
    await came([[a, 5, 100]], '2026-12-01');
    await came([[a, 5, 120]], '2026-12-02');
    const s = 'Shipment';
    const out = await came([[a, 7, 200]], '2026-12-03', s);
    const cost = (await books('632'))[0];
    await came([[a, 5, 300]], '2026-12-04');
    const ask = await refused(() =>
      back(out, [{ item: a, quantity: 2 }], { invoiceSent: undefined }, s)
    );
    t.equal(ask.code, 'ASK_IF_INVOICED');
    const sent = await refused(() =>
      back(out, [{ item: a, quantity: 2 }], { invoiceSent: true }, s)
    );
    t.equal(sent.code, 'INVOICE_SENT');
    t.ok(sent.message.includes('credit note'), sent.message);
    const d = await back(out, [{ item: a, quantity: 2 }], {}, s);
    await post(s, d.name);
    t.ok(
      Math.abs((await books('632'))[0] - (cost * 5) / 7) < 0.002,
      'at what the delivery took out, not at a later price'
    );
    const inv = await bill(out, {}, s);
    t.deepEqual(units(inv), [5]);
    await post('SalesInvoice', inv.name);
    const more = await refused(() =>
      back(out, [{ item: a, quantity: 1 }], { date: '2026-12-13' }, s)
    );
    t.equal(more.code, 'TOO_MANY');
    t.ok(more.message.includes('credit note'), more.message);
    const rest = await company(method, 'tt133');
    const x = await rest.g.item();
    await rest.came([[x, 7, 100]], '2026-12-01');
    const all = await rest.came([[x, 7, 200]], '2026-12-02', s);
    for (const quantity of [3, 4]) {
      const r = await rest.back(all, [{ item: x, quantity }], {}, s);
      await rest.post(s, r.name);
    }
    t.deepEqual(await rest.books('1561', '632'), [700, 0], 'exactly');
    await g.ties(t, 'customer');
  });

  test(`${method}: the supplier bills all that came in`, async (t) => {
    for (const kind of ['household', 'tt133']) {
      const { g, post, came, back, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 10, 100]], '2026-12-01');
      const early = await bill(receipt);
      const d = await back(receipt, [{ item: a, quantity: 2 }]);
      t.deepEqual(warned(d), ['DRAFT_BILL']);
      await post(P, d.name);
      const b = await post('PurchaseInvoice', early.name);
      const owes = kind === 'household' ? 220 : 200;
      t.equal((await books('3389'))[0], owes, `${kind}: the supplier owes it`);
      const note = await g.noteOf(b, '2026-12-14', { [a]: 2 });
      const none = await refused(() =>
        g.write('draft_stock_return_for_note', {
          invoiceType: 'PurchaseInvoice',
          note: note.name,
        })
      );
      t.equal(none.code, 'NOTHING_TO_RETURN', 'nothing goes back twice');
      t.ok(none.message.includes(d.name), none.message);
      t.deepEqual(await books('1561', '3389'), [owes === 220 ? 880 : 800, 0]);
      const third = await refused(() =>
        back(receipt, [{ item: a, quantity: 1 }], { date: '2026-12-15' })
      );
      t.equal(third.code, 'TOO_MANY');
    }
  });

  test(`${method}: a later debit note, and the return before the bill`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method, 'tt133');
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    const d = await back(receipt, [{ item: a, quantity: 2 }]);
    await post(P, d.name);
    const b = await post('PurchaseInvoice', (await bill(receipt)).name);
    const note = await g.noteOf(b, '2026-12-14', { [a]: 1 });
    const noted = await refused(() =>
      back(receipt, [{ item: a, quantity: 1 }], { date: '2026-12-15' })
    );
    t.equal(noted.code, 'TOO_MANY');
    t.ok(noted.message.includes('draft_stock_return_for_note'), noted.message);
    const r = await g.write('draft_stock_return_for_note', {
      invoiceType: 'PurchaseInvoice',
      note: note.name,
    });
    t.deepEqual(r.drafts.map(units), [[-1]]);
    t.deepEqual(warned(r), [], 'the return before the bill is no question');
    await post(P, r.drafts[0].name);
    t.deepEqual(await books('1561', '3389'), [700, 0]);
  });

  test(`${method}: sold in between`, async (t) => {
    const { g, post, came, back, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 5, 100]], '2026-12-01');
    await g.ship(a, '2026-12-08', 4);
    const two = await refused(() => back(receipt, [{ item: a, quantity: 2 }]));
    t.equal(two.code, 'NOT_THERE');
    t.equal(two.details.there, 1);
    t.ok(/cancel it, enter this return/.test(two.message), two.message);
    const early = await refused(() =>
      back(receipt, [{ item: a, quantity: 2 }], { date: '2026-12-05' })
    );
    t.equal(early.code, 'NOT_THERE', 'on a day before the sale too');
    const one = await back(receipt, [{ item: a, quantity: 1 }]);
    await post(P, one.name);
    t.deepEqual(await books('1561', '3389'), [0, -400]);
    t.equal(await drafts(g), 0);
  });

  test(`${method}: the day`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-05');
    const on = (more: Any) =>
      refused(() => back(receipt, [{ item: a, quantity: 1 }], more));
    for (const more of [
      { date: '2026-12-04' },
      { wentBackOn: '2026-12-04' },
      { wentBackOn: '2026-12-11' },
    ])
      t.equal((await on(more)).code, 'DATE', JSON.stringify(more));
    await post(
      'PurchaseInvoice',
      (
        await bill(receipt, { date: '2026-12-08' })
      ).name
    );
    const other = await came([[a, 4, 100]], '2026-12-05');
    const some = await bill(other, { date: '2026-12-09' });
    const doc = (await g.fyo.doc.getDoc('PurchaseInvoice', some.name)) as Any;
    await doc.items[0].set('quantity', 2);
    await doc.sync();
    await doc.submit();
    // One price, and the bill put nothing on the goods: any day after they came.
    const ok = await back(other, [{ item: a, quantity: 2 }], {
      date: '2026-12-08',
    });
    t.deepEqual(units(ok), [-2], 'the two that no bill is for');
    await post(P, ok.name);
    // 12 at 100, and the VAT of the bill for the first 10.
    t.deepEqual(
      await books('1561', '3389'),
      [1300, 0],
      'right before the bill'
    );
  });

  test(`${method}: the stock was corrected before`, async (t) => {
    const { g, came, back } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    await g.issue(a, '2026-12-07', 2);
    const go = (more: Any = {}) =>
      back(receipt, [{ item: a, quantity: 2 }], more);
    const late = { wentBackOn: '2026-12-05' };
    const ask = await refused(() => go(late));
    t.equal(ask.code, 'ASK_IF_CORRECTED');
    t.equal(ask.details.found.length, 1);
    const yes = await refused(() => go({ ...late, stockCorrected: true }));
    t.equal(yes.code, 'CORRECTED_ALREADY');
    t.equal(await drafts(g), 0);
    t.deepEqual(units(await go({ ...late, stockCorrected: false })), [-2]);
    t.deepEqual(
      units(await go()),
      [-2],
      'none on or after the day: no question'
    );
  });
}

for (const method of METHODS)
  test(`${method}: billed from the order`, async (t) => {
    const { g, post, back } = await company(method, 'tt133');
    const a = await g.item();
    const order = await g.write('create_draft_purchase_order', {
      party: 'NCC',
      date: '2026-12-01',
      items: [{ item: a, quantity: 10, rate: '100000', tax: null }],
    });
    await g.write('confirm_order', { order: order.name });
    const got: string[] = [];
    const line = (await g.fyo.db.getAllRaw('PurchaseOrderItem', {
      fields: ['name'],
      filters: { parent: order.name },
    })) as Any[];
    for (const quantity of [6, 4]) {
      const r = await g.write('draft_receipt_from_order', {
        order: order.name,
        date: '2026-12-02',
        location: g.location,
        lines: [{ orderItem: line[0].name, quantity }],
      });
      await post(P, r.draft.name);
      got.push(r.draft.name);
    }
    const inv = await g.write('draft_invoice_from_order', {
      order: order.name,
      date: '2026-12-03',
      lines: [{ orderItem: line[0].name, quantity: 7 }],
    });
    const free = await back(got[0], [{ item: a, quantity: 1 }]);
    await g.write('discard_draft', { schemaName: P, name: free.name });
    await post('PurchaseInvoice', inv.draft.name);
    const over = await refused(() => back(got[1], [{ item: a, quantity: 4 }]));
    t.equal(over.code, 'TOO_MANY', 'only 3 of the order are unbilled');
    t.equal(over.details.most, 3);
    const some = await back(got[1], [{ item: a, quantity: 3 }]);
    await post(P, some.name);
    const none = await refused(() => back(got[0], [{ item: a, quantity: 1 }]));
    t.equal(none.details.most, 0, 'nor of the other receipt');
  });

for (const method of METHODS)
  test(`${method}: a return entered by hand at no line's price`, async (t) => {
    const { g, came, bill } = await company(method);
    const a = await g.item();
    const receipt = await came(
      [
        [a, 5, 100],
        [a, 5, 120],
      ],
      '2026-12-01'
    );
    const doc = (await g.fyo.doc.getDoc(P, receipt)) as Doc;
    await g.sendBack(doc, a, '2026-12-05', 1, 110 * K);
    const b = await bill(receipt);
    t.deepEqual(units(b), [5, 5], 'no line is guessed');
    t.deepEqual(
      b.returned.map((r: Any) => [r.quantity, r.leftOut]),
      [[1, false]],
      'and the answer says so'
    );
  });

// 2 went back and only the paper says so.
for (const bills of [false, true])
  test(`written down only, sold since: both ways out${
    bills ? ', with the bill' : ''
  }`, async (t) => {
    for (const way of ['again', 'accountant']) {
      const { g, post, came, back, bill, books } = await company('FIFO');
      const a = await g.item();
      const receipt = await came([[a, 5, 100]], '2026-12-01');
      await came([[a, 5, 150]], '2026-12-05');
      const sale = await g.ship(a, '2026-12-07', 6);
      const ask = { wentBackOn: '2026-12-03' };
      const go = () => back(receipt, [{ item: a, quantity: 2 }], ask);
      const no = await refused(go);
      t.equal(no.code, 'NOT_THERE');
      t.ok(/3389|not billed/.test(no.message), no.message);
      if (way === 'again') {
        await sale.cancel();
        await post(P, (await go()).name);
        await g.ship(a, '2026-12-11', 6);
      } else {
        await g.post(
          'StockMovement',
          { movementType: 'MaterialIssue', date: day('2026-12-10') },
          [
            {
              item: a,
              fromLocation: g.location,
              quantity: 2,
              rate: 0,
              account: g.acc('632'),
            },
          ]
        );
        const entry = g.fyo.doc.getNewDoc('JournalEntry', {
          entryType: 'Journal Entry',
          date: day('2026-12-10'),
          accounts: [
            { account: g.acc('3389'), debit: 200 * K, credit: 0 },
            { account: g.acc('632'), debit: 0, credit: 200 * K },
          ],
        });
        await entry.sync();
        await entry.submit();
      }
      const [stock, cost, open] = await books('1561', '632', '3389');
      t.deepEqual(
        [stock, cost, open],
        [300, 750, -300 - 750],
        `${way}: the goods, their cost, and what is to be billed`
      );
      if (!bills) continue;
      const b = await bill(receipt);
      t.deepEqual(units(b), way === 'again' ? [3] : [5]);
    }
  });

test('in the United States', async (t) => {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Goods Back Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  let n = 0;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `goods-back-us-${++n}`,
        agentId: 'agent',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  await write('create_party', { name: 'Supplier', role: 'Supplier' });
  await write('create_party', { name: 'Customer', role: 'Customer' });
  await write('create_location', { name: 'Store' });
  await write('create_item', {
    name: 'Gear',
    for: 'Both',
    itemType: 'Product',
    incomeAccount: 'Sales',
    tax: null,
    trackItem: true,
  });
  const post = async (d: Any) =>
    ((await fyo.doc.getDoc(d.schemaName, d.name)) as Doc).submit();
  const receipt = await write('create_draft_purchase_receipt', {
    party: 'Supplier',
    date: '2026-03-01',
    items: [{ item: 'Gear', quantity: 10, location: 'Store', rate: '12.50' }],
  });
  await post(receipt);
  const d = await write('draft_stock_return', {
    against: { schemaName: P, name: receipt.name },
    lines: [{ item: 'Gear', quantity: 4 }],
    date: '2026-03-05',
  });
  t.equal(d.total, '-50.00');
  await post(d);
  const bill = await write('draft_invoice_from_receipt', {
    receipt: receipt.name,
  });
  t.deepEqual(units(bill), [6]);
  const out = await write('create_draft_shipment', {
    party: 'Customer',
    date: '2026-03-06',
    items: [{ item: 'Gear', quantity: 3, location: 'Store', rate: '30.00' }],
  });
  await post(out);
  const home = await write('draft_stock_return', {
    against: { schemaName: 'Shipment', name: out.name },
    lines: [{ item: 'Gear', quantity: 1 }],
    date: '2026-03-07',
  });
  t.equal(home.isReturn, true, 'no question about an e-invoice there');
  await fyo.close();
});

test('a line that went back in full is no choice any more', async (t) => {
  for (const method of METHODS) {
    const { g, post, came, back } = await company(method);
    const a = await g.item();
    const receipt = await came(
      [
        [a, 5, 100],
        [a, 5, 120],
      ],
      '2026-12-01'
    );
    const some = [{ item: a, quantity: 2 }];
    const { lines } = (await refused(() => back(receipt, some))).details;
    const part = await back(receipt, [{ line: lines[0].line, quantity: 4 }]);
    await post(P, part.name);
    t.equal(
      (await refused(() => back(receipt, some))).code,
      'WHICH_LINE',
      `${method}: one is left at the first price, so it asks`
    );
    const rest = await back(receipt, [{ line: lines[0].line, quantity: 1 }]);
    await post(P, rest.name);
    const d = await back(receipt, some);
    t.deepEqual(
      d.items.map((l: Any) => [l.quantity, Number(l.rate)]),
      [[-2, 120 * K]],
      `${method}: only the second price is left, so it doesn’t`
    );
  }
});

test('a call that was cut off drafts one return', async (t) => {
  const { g, came, back } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  const d = await back(receipt, [{ item: a, quantity: 2 }]);
  const again = (await draftStockReturnTool.run(
    { fyo: g.fyo, store: new AgentCallStore(g.fyo) },
    {
      against: { schemaName: P, name: receipt },
      lines: [{ item: a, quantity: 2 }],
    } as Any,
    { reference: { schemaName: P, name: d.name } } as Any
  )) as Any;
  t.deepEqual(
    [again.result.name, again.result.resumed, again.result.warnings],
    [d.name, true, null]
  );
  t.equal(await drafts(g), 1);
});

test('what it refuses', async (t) => {
  const { g, post, came, back } = await company('FIFO');
  const a = await g.item();
  const b = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  const no = async (name: string, lines: Any[]) =>
    (await refused(() => back(name, lines))).code;
  t.equal(await no(receipt, [{ item: b, quantity: 1 }]), 'NOT_ON_IT');
  t.equal(await no('PREC-9999', [{ item: a, quantity: 1 }]), 'NOT_FOUND');
  const d = await back(receipt, [{ item: a, quantity: 1 }]);
  t.equal(await no(d.name, [{ item: a, quantity: 1 }]), 'NOT_POSTED');
  await post(P, d.name);
  t.equal(await no(d.name, [{ item: a, quantity: 1 }]), 'VALIDATION_ERROR');
  t.equal(
    await no(receipt, [
      { item: a, quantity: 5 },
      { item: a, quantity: 5 },
    ]),
    'TOO_MANY',
    'two lines of one call count together'
  );
});

test('close', closeAll);
