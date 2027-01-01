/**
 * Issue 287 with issue 281 (task wo1): cancelling a bill whose VAT is in the
 * cost of its goods leaves the books as if it had never been recorded. A
 * later document whose cost counted that VAT is cancelled first, or keeps its
 * cost and is named.
 *
 * By hand: 10 units at 100,000 with 10% VAT cost 110,000 each. Four sold after
 * the bill cost 440,000. Recorded again under them, the bill would charge
 * 480,000 to sales; that is what this stops.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { costsOfCancel } from 'models/inventory/costsTaken';
import { LaterDocumentsError } from 'models/inventory/stockWorth';
import { withReturnReason } from 'tests/helpers';
import { Any, closeAll, group, make } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';

const ONE = (item: string, quantity = 10, rate = 100000) => [
  { item, quantity, rate },
];
const fresh = (g: Goods, d: Doc) => g.doc(d.schemaName, d.name!);
const cancel = async (g: Goods, d: Doc) => (await fresh(g, d)).cancel();
/** The names to cancel first, or what else came of trying. */
async function tried(g: Goods, d: Doc): Promise<string[] | string> {
  try {
    await cancel(g, d);
    return 'cancelled';
  } catch (e) {
    return e instanceof LaterDocumentsError
      ? [e.reason as string, ...e.cancelFirst.map((x) => x.referenceName)]
      : String((e as Error).message);
  }
}
const CODES = ['1561', '3389', '632', '642', '331', '133'];
async function books(g: Goods, item: string) {
  return JSON.stringify([
    await g.balances(...CODES),
    await g.worth(item),
    await g.worth(item, 'Kho 2'),
  ]);
}
/** A customer's return of some of a shipment. */
async function customerReturns(
  g: Goods,
  shipment: Doc,
  date: string,
  n: number
) {
  const back = (await (
    (await fresh(g, shipment)) as Any
  ).getReturnDoc()) as Doc;
  withReturnReason(back as Invoice);
  await back.set('date', day(date));
  for (const l of back.items as Doc[]) await l.set('quantity', -n);
  await back.sync();
  await back.submit();
  return back;
}

/** What a bill can do to the cost of its goods: 10 units at 100,000. */
const BILLS = {
  VAT: { taxGroup: 2, line: {}, each: 110000 },
  // Issue 221: a company that deducts, a bill with 10% off and no tax.
  discount: {
    taxGroup: 3,
    line: { tax: null, itemDiscountPercent: 10 },
    each: 90000,
  },
  both: { taxGroup: 2, line: { itemDiscountPercent: 20 }, each: 88000 },
};
type Kind = keyof typeof BILLS;
const CASES = METHODS.flatMap((method) =>
  (Object.keys(BILLS) as Kind[]).map((kind) => ({ method, kind }))
);

for (const { method, kind } of CASES) {
  const { taxGroup, line, each } = BILLS[kind];
  test(`${method}, ${kind}: a sale after the bill is cancelled first`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const before = await g.ship(a, '2026-08-01', 1);
    const never = await books(g, a);
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const sold = await g.ship(a, '2026-08-03', 4);
    t.deepEqual(await g.gl(sold), {
      632: 4 * each,
      1561: -4 * each,
    });
    t.deepEqual(
      await tried(g, bill),
      ['GOODS_USED_LATER', sold.name],
      'the sale that counted it, not the one before it'
    );
    await g.ties(t, 'nothing was cancelled');
    await cancel(g, sold);
    t.equal(await tried(g, bill), 'cancelled');
    t.equal(await books(g, a), never, 'as if never recorded');
    await g.ties(t, 'after the cancel');

    const again = await g.billOf(r, '2026-08-02', { [a]: line });
    await g.ship(a, '2026-08-03', 4);
    t.deepEqual(
      await g.balances('1561', '632', '3389', '331'),
      { 1561: 5 * each, 632: 5 * each, 3389: 0, 331: -10 * each },
      'made again: five sold at their own cost'
    );
    t.ok(before.name && again.name);
  });

  test(`${method}, ${kind}: what was moved, then sold there, in order`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const never = await books(g, a);
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const moved = await g.move(a, '2026-08-03', 6);
    const sold = await g.ship(a, '2026-08-04', 2, 'Kho 2');
    t.deepEqual(await tried(g, bill), [
      'GOODS_USED_LATER',
      sold.name,
      moved.name,
    ]);
    await cancel(g, sold);
    await cancel(g, moved);
    t.equal(await tried(g, bill), 'cancelled');
    t.equal(await books(g, a), never);
  });

  test(`${method}, ${kind}: a customer’s return that came back with the VAT`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const sold = await g.ship(a, '2026-08-01', 4);
    const never = await books(g, a);
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const back = await customerReturns(g, sold, '2026-08-03', 4);
    t.equal(await g.worth(a), 10 * each, 'all ten, as billed');
    const said = await tried(g, bill);
    t.deepEqual(said, ['GOODS_USED_LATER', back.name]);
    await cancel(g, back);
    t.equal(await tried(g, bill), 'cancelled');
    t.equal(await books(g, a), never);
  });

  test(`${method}, ${kind}: an invoiced sale keeps its cost, and is named`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const sold = await g.ship(a, '2026-08-03', 4);
    const invoice = (await ((await fresh(g, sold)) as Any).getInvoice()) as Doc;
    await invoice.sync();
    await invoice.submit();
    const { cancelFirst, keeps } = await costsOfCancel(await fresh(g, bill));
    t.deepEqual(
      [cancelFirst.length, keeps.map((k) => [k.referenceName, k.why])],
      [0, [[sold.name, 'INVOICED']]]
    );
    t.equal(await tried(g, bill), 'cancelled');
    t.equal(
      await g.worth(a),
      1000000 - 4 * each,
      'the stock left carries the difference'
    );
    await g.ties(t, 'the stock still agrees');
  });

  test(`${method}, ${kind}: never less than nothing left in stock`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const sold = await g.ship(a, '2026-08-03', 10);
    const invoice = (await ((await fresh(g, sold)) as Any).getInvoice()) as Doc;
    await invoice.sync();
    await invoice.submit();
    const { keeps } = await costsOfCancel(await fresh(g, bill));
    t.deepEqual(
      keeps.map((k) => k.referenceName),
      [sold.name],
      'the sale is named'
    );
    const said = String(await tried(g, bill));
    if (each > 100000)
      t.ok(/less than nothing/.test(said), 'refused, with the accountant');
    else {
      t.equal(said, 'cancelled', 'more than nothing left: as issue 208 has it');
      t.equal(await g.worth(a), 10 * (100000 - each));
    }
    await g.ties(t, 'the stock agrees');
  });

  test(`${method}, ${kind}: goods dated earlier, entered later`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-02');
    const bill = await g.billOf(r, '2026-08-03', { [a]: line });
    const sold = await g.ship(a, '2026-08-05', 4);
    t.equal((await g.gl(sold))['632'], 4 * each);
    // Now at the head, though the sale took the bill's goods.
    await g.receive(ONE(a, 10, 70000), '2026-08-01');
    t.deepEqual(
      await tried(g, bill),
      ['GOODS_USED_LATER', sold.name],
      'the sale is named by the goods on its record'
    );
    await cancel(g, sold);
    t.equal(await tried(g, bill), 'cancelled');
    await g.ties(t, 'after the cancel');
  });

  test(`${method}, ${kind}: every unit sold since (issue 292)`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const never = await books(g, a);
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    const first = await g.ship(a, '2026-08-03', 4);
    const second = await g.ship(a, '2026-08-04', 6);
    const { cancelFirst, keeps } = await costsOfCancel(await fresh(g, bill));
    t.deepEqual(
      [cancelFirst.map((d) => d.referenceName), keeps],
      [[second.name, first.name], []],
      'both sales are named, the latest first'
    );
    t.notEqual(await tried(g, bill), 'cancelled', 'and it is refused');
    await cancel(g, second);
    await cancel(g, first);
    t.equal(await tried(g, bill), 'cancelled');
    t.equal(await books(g, a), never, 'as if never recorded');
    await g.billOf(r, '2026-08-02', { [a]: line });
    await g.ship(a, '2026-08-03', 4);
    await g.ship(a, '2026-08-04', 6);
    t.deepEqual(
      await g.balances('1561', '632', '3389', '331'),
      { 1561: 0, 632: 10 * each, 3389: 0, 331: -10 * each },
      'made again: all of it in the cost of sales, nothing on stock'
    );
  });

  test(`${method}, ${kind}: a debit note’s cancel too`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    await g.sendBack(r, a, '2026-08-03', 3);
    const without = await books(g, a);
    const note = await g.noteOf(bill, '2026-08-04', { [a]: 3 });
    t.equal(await tried(g, note), 'cancelled', 'nothing sold since');
    t.equal(await books(g, a), without);
    await g.ties(t, 'after the note’s cancel');
  });

  test(`${method}, ${kind}: a sale recorded before the bill, dated after it`, async (t) => {
    const g = await goods(method, taxGroup);
    const a = await g.item();
    const r = await g.receive(ONE(a), '2026-08-01');
    const sold = await g.ship(a, '2026-08-20', 4);
    const never = await books(g, a);
    const bill = await g.billOf(r, '2026-08-02', { [a]: line });
    t.deepEqual(await g.gl(sold), { 632: 400000, 1561: -400000 });
    t.equal(await tried(g, bill), 'cancelled', 'its cost didn’t count it');
    t.equal(await books(g, a), never);
  });

  test(`${method}, ${kind}: at random, the cancelled bill leaves nothing behind`, async (t) => {
    let compared = 0;
    let keeps = 0;
    for (let seed = 1; seed <= 15; seed++) {
      let x = seed * 7919 + (method === 'FIFO' ? 0 : 104729);
      const rnd = () => {
        x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
        return x / 2147483648;
      };
      const g = await goods(method, taxGroup);
      const twin = await goods(method, taxGroup);
      const steps: string[] = [];
      type Pair = { a: Doc; b: Doc | null };
      const pairs: Pair[] = [];
      const [a] = [await g.item(), await twin.item()];
      const both = async (
        say: string,
        f: (x: Goods, of: (p: Pair) => Doc) => Promise<Doc>
      ) => {
        steps.push(say);
        const one = await f(g, (p) => p.a);
        pairs.push({ a: one, b: null });
        plan.push({ f, name: one.name! });
        return pairs[pairs.length - 1];
      };
      const plan: {
        f: (x: Goods, of: (p: Pair) => Doc) => Promise<Doc>;
        name: string;
      }[] = [];
      let at = 1;
      const next = () => `2026-08-${String(at++).padStart(2, '0')}`;
      const d0 = next();
      const receipt = await both('receive 10', (c) => c.receive(ONE(a), d0));
      let here = 10;
      let there = 0;
      const sales: { p: Pair; left: number }[] = [];
      const step = async () => {
        const roll = rnd();
        const date = next();
        const n = (max: number) => 1 + Math.floor(rnd() * max);
        if (roll < 0.15) {
          const q = n(6);
          const rate = 80000 + Math.floor(rnd() * 5) * 10000;
          await both(`receive ${q} at ${rate}`, (c) =>
            c.receive(ONE(a, q, rate), date)
          );
          here += q;
        } else if (roll < 0.35 && here) {
          const q = n(here);
          await both(`move ${q}`, (c) => c.move(a, date, q));
          here -= q;
          there += q;
        } else if (roll < 0.5 && there) {
          const q = n(there);
          await both(`sell ${q} there`, (c) => c.ship(a, date, q, 'Kho 2'));
          there -= q;
        } else if (roll < 0.65 && sales.some((s) => s.left)) {
          const s = sales.find((y) => y.left)!;
          const q = n(s.left);
          await both(`customer returns ${q}`, (c, of) =>
            customerReturns(c, of(s.p), date, q)
          );
          s.left -= q;
          here += q;
        } else if (here) {
          const q = n(Math.min(5, here));
          const p = await both(`sell ${q}`, (c) => c.ship(a, date, q));
          sales.push({ p, left: q });
          here -= q;
        }
      };
      for (let i = 0; i < 2; i++) await step();
      const billed = next();
      const bill = await g.billOf(receipt.a, billed, { [a]: line });
      steps.push('BILL');
      for (let i = 0; i < 5; i++) await step();

      // In the order of their cancel.
      const gone: string[] = [];
      let named = false;
      for (let i = 0; i < 20; i++) {
        // Sales whose goods came back stay, with the bill's part in their cost:
        // the approver is told.
        named = (await costsOfCancel(await fresh(g, bill))).keeps.length > 0;
        const said = await tried(g, bill);
        if (said === 'cancelled') break;
        if (typeof said === 'string') {
          steps.push(`REFUSED ${said}`);
          break;
        }
        // The order it names has to work as it is.
        for (const name of said.slice(1)) {
          const its = await tried(g, pairs.find((y) => y.a.name === name)!.a);
          if (its !== 'cancelled')
            t.fail(`seed ${seed}: ${name} first: ${String(its)}`);
          gone.push(name);
        }
      }
      const kept = steps.some((s) => s.startsWith('REFUSED'));
      if (kept || !(await fresh(g, bill)).cancelled) {
        t.comment(`seed ${seed}: ${steps.join(', ')}`);
        continue;
      }
      let made = true;
      for (const [i, s] of plan.entries()) {
        try {
          pairs[i].b = await s.f(twin, (p) => p.b!);
        } catch (e) {
          made = false;
          t.comment(`seed ${seed}: the twin can't: ${(e as Error).message}`);
          break;
        }
      }
      // The same cancels there, without the bill: what was sold after one of
      // them keeps the cost it had beside it, in both.
      for (const name of made ? gone : []) {
        const its = await tried(twin, pairs.find((y) => y.a.name === name)!.b!);
        if (its === 'cancelled') continue;
        made = false;
        t.comment(`seed ${seed}: the twin can't cancel: ${String(its)}`);
        break;
      }
      if (!made) continue;
      if (named) {
        // What a sale that stays has of the bill is in the cost of sales: none
        // of it is on goods received, not yet invoiced, or owed.
        keeps++;
        t.deepEqual(
          await g.balances('3389', '331'),
          await twin.balances('3389', '331'),
          `seed ${seed}: ${steps.join(', ')}; a sale keeps its cost`
        );
        continue;
      }
      compared++;
      t.equal(
        await books(g, a),
        await books(twin, a),
        `seed ${seed}: ${steps.join(', ')}; cancelled ${gone.length}`
      );
    }
    t.ok(
      compared >= 10,
      `${compared} compared, ${keeps} more on 3389 and 331 only`
    );
  });
}

test('the agent is told what to cancel first; the approver what stays', async (t) => {
  const c = await make('micro', group(2));
  const ask = async (name: string) => {
    try {
      return (await c.write('request_approval', {
        schemaName: 'PurchaseInvoice',
        name,
        action: 'cancel',
      })) as Any;
    } catch (e) {
      return (e as Any).details;
    }
  };
  const items = (more: Any) => [
    { item: 'Hàng', location: c.location, ...more },
  ];
  const receipt = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: '2026-08-01',
    items: items({ quantity: 10, rate: '100000' }),
  });
  await c.post('PurchaseReceipt', receipt.name);
  const bill = await c.write('draft_invoice_from_receipt', {
    receipt: receipt.name,
    date: '2026-08-02',
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  await c.post('PurchaseInvoice', bill.name);
  const sold = await c.write('create_draft_shipment', {
    party: 'KH',
    date: '2026-08-03',
    items: items({ quantity: 4 }),
  });
  await c.post('Shipment', sold.name);

  const no = await ask(bill.name);
  t.deepEqual(
    [no.reason, no.cancelFirst?.map((d: Any) => [d.name, Number(d.cost)])],
    ['GOODS_USED_LATER', [[sold.name, 440000]]],
    'asked: refused, with the sale to cancel first'
  );
  const invoice = await c.write('draft_invoice_from_shipment', {
    shipment: sold.name,
    date: '2026-08-04',
  });
  await c.post('SalesInvoice', invoice.name);
  const yes = await ask(bill.name);
  t.deepEqual(
    yes.approval?.keepsCost?.map((d: Any) => [d.name, d.why, Number(d.cost)]),
    [[sold.name, 'INVOICED', 440000]],
    'invoiced: it keeps its cost, and the request says so'
  );
  const shown = await c.read('get_approval', { id: yes.approval.id });
  t.equal(shown.keepsCost?.length, 1, 'so does the approval');
});

test('a paid bill: the way out, run to the end', async (t) => {
  const c = await make('micro', group(2));
  const row = (more: Any) => [{ item: 'Hàng', location: c.location, ...more }];
  const receipt = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: '2026-08-01',
    items: row({ quantity: 10, rate: '100000' }),
  });
  await c.post('PurchaseReceipt', receipt.name);
  const bill = async () => {
    const d = await c.write('draft_invoice_from_receipt', {
      receipt: receipt.name,
      date: '2026-08-02',
      lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
    });
    await c.post('PurchaseInvoice', d.name);
    return d.name as string;
  };
  const sell = async () => {
    const d = await c.write('create_draft_shipment', {
      party: 'KH',
      date: '2026-08-04',
      items: row({ quantity: 4 }),
    });
    await c.post('Shipment', d.name);
    return d.name as string;
  };
  const pay = async (invoice: string) => {
    const d = await c.write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice,
      amount: '1100000',
      date: '2026-08-03',
      cashAccount: c.acc('1111'),
      paymentMethod: 'Cash',
    });
    await c.post('Payment', d.payment.name);
    return d.payment.name as string;
  };
  const right = async () =>
    c.balances('1561', '632', '3389', '331', '111', '133');
  const first = await bill();
  const paid = await pay(first);
  const sold = await sell();
  const before = await right();
  await c.post('Shipment', sold, 'cancel');
  await c.post('Payment', paid, 'cancel');
  await c.post('PurchaseInvoice', first, 'cancel');
  t.deepEqual(
    await right(),
    { 1561: 1000000, 632: 0, 3389: -1000000, 331: 0, 111: 0, 133: 0 },
    'as with the receipt alone'
  );
  await pay(await bill());
  await sell();
  t.deepEqual(await right(), before, 'made again: as before');
});

test('close', closeAll);
