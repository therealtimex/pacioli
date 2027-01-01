/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 434: a supplier's bill typed in by itself, at another price than goods
 * that came in and have no bill. By the agent's tools, each row in a company of
 * its own supplier. Synthetic (shared rule 9).
 */
import test from 'tape';
import { make, closeAll, PI, status } from './vatCompany287';

type Any = any;
type Line = [units: number, price: string];
let n = 0;

async function company(kind: 'tt133' | 'household' = 'tt133') {
  const c: Any =
    kind === 'household'
      ? await make(kind, status('taxableIncome'))
      : await make(kind);
  const supplier = async (currency?: string) => {
    const name = `Supplier ${++n}`;
    await c.write('create_party', {
      ...{ name, role: 'Supplier', defaultAccount: c.acc('331') },
      ...(currency ? { currency } : {}),
    });
    return name;
  };
  const receive = async (party: string, lines: Line[], item = 'Hàng') => {
    const { name } = await c.write('create_draft_purchase_receipt', {
      ...{ party, date: '2026-08-01' },
      items: lines.map(([quantity, rate]) => ({
        ...{ item, quantity, rate, location: c.location },
      })),
    });
    await c.post('PurchaseReceipt', name);
    return name as string;
  };
  const type = (party: string, lines: Line[], more: Any = {}) =>
    c.write('create_draft_purchase_invoice', {
      ...{ party, date: '2026-08-06' },
      items: lines.map(([quantity, rate]) => ({
        ...{ item: 'Hàng', quantity, rate, tax: 'VAT-10-IN' },
      })),
      ...more,
    });
  return { c, supplier, receive, type };
}

test('which typed bills are asked about', async (t) => {
  const { supplier, receive, type } = await company();
  const usd = { exchangeRate: '25340' };
  const rows: [string, Line[][], Line[], number | null, Any?][] = [
    ['the same price', [[[8, '80000']]], [[8, '80000']], null],
    ['dearer', [[[8, '80000']]], [[8, '90000']], -80000],
    ['cheaper', [[[8, '80000']]], [[8, '70000']], 80000],
    ['two receipts', [[[5, '80000']], [[3, '80000']]], [[8, '90000']], -80000],
    ['fewer than came', [[[8, '80000']]], [[5, '90000']], -50000],
    ['one more than came', [[[8, '80000']]], [[9, '90000']], null],
    ['nothing came', [], [[8, '90000']], null],
    [
      'as many wait at its price',
      [[[8, '80000']], [[8, '90000']]],
      [[8, '90000']],
      null,
    ],
    [
      'one fewer waits at its price',
      [[[8, '80000']], [[7, '90000']]],
      [[8, '90000']],
      -10000,
    ],
    ['in dollars, the same', [[[10, '222739']]], [[10, '8.79']], null, usd],
    ['rounded to tens', [[[10, '222740']]], [[10, '8.79']], null, usd],
    ['another rate', [[[10, '222387']]], [[10, '8.79']], -3516, usd],
    [
      'a discount, and the goods at the price before it',
      [[[10, '100000']]],
      [[10, '100000']],
      100000,
      { discountPercent: 10 },
    ],
    [
      'a discount, and the goods at the price after it',
      [[[10, '90000']]],
      [[10, '100000']],
      null,
      { discountPercent: 10 },
    ],
  ];
  for (const [name, came, billed, amount, more] of rows) {
    const party = await supplier(more === usd ? 'USD' : undefined);
    for (const lines of came) await receive(party, lines);
    const { otherPrice } = await type(party, billed, more);
    t.equal(
      otherPrice ? Number(otherPrice.amount) : null,
      amount,
      `${name}: ${otherPrice?.words.en ?? 'silent'}`
    );
    if (otherPrice) t.equal(otherPrice.isTyped, true);
  }
  await closeAll();
  t.end();
});

test('the way it names clears the account', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const receipt = await receive(party, [[8, '90000']]);
  const typed = await type(party, [[8, '90500']]);
  const { words, next } = typed.otherPrice;
  t.ok(words.en.includes(`make the bill from ${receipt}`), words.en);
  t.ok(
    next.includes(`make it from ${receipt} with draft_invoice_from_receipt`)
  );
  for (const w of [words.en, words.vi, words.pl]) {
    t.equal(w.split('\n').length, 3);
    t.notOk(/[{}]/.test(w), 'no placeholder left');
  }
  const asked = await c.write('request_approval', {
    ...{ schemaName: PI, name: typed.name },
  });
  t.deepEqual(asked.approval.otherPrice.words, words, 'the approval');

  const other = await supplier();
  await receive(other, [[8, '80000']]);
  const second = await type(other, [[8, '90000']]);
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: second.name }],
  });
  t.deepEqual(batch.otherPrices[0].words, second.otherPrice.words, 'a batch');
  await closeAll();
  t.end();
});

test('made from the receipt instead: the price is compared there', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const receipt = await receive(party, [[8, '80000']]);
  const typed = await type(party, [[8, '90000']]);
  await c.discard(typed.name);
  const made = await c.write('draft_invoice_from_receipt', {
    ...{ receipt, date: '2026-08-06' },
  });
  t.notOk(made.otherPrice, 'at the receipt’s price');
  const put = await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: made.name, party, date: '2026-08-06' },
    items: [{ item: 'Hàng', quantity: 8, rate: '90000', tax: 'VAT-10-IN' }],
  });
  t.equal(Number(put.otherPrice.amount), -80000);
  t.notOk(put.otherPrice.isTyped, 'a fact now, not a question');
  await closeAll();
  t.end();
});

test('goods on more than one receipt: the accountant compares first', async (t) => {
  const { supplier, receive, type } = await company();
  const party = await supplier();
  await receive(party, [[5, '80000']]);
  await receive(party, [[3, '80000']]);
  const both = (await type(party, [[8, '90000']])).otherPrice;
  t.ok(/first have your accountant compare/.test(both.words.en), both.words.en);
  t.notOk(/make the bill from/.test(both.words.en));
  t.notOk(/draft_invoice_from_receipt/.test(both.next));
  // Each of two has all of it: nobody can tell which.
  const twice = await supplier();
  await receive(twice, [[8, '80000']]);
  await receive(twice, [[8, '85000']]);
  const either = (await type(twice, [[8, '90000']])).otherPrice;
  t.notOk(/make the bill from/.test(either.words.en), either.words.en);
  await closeAll();
  t.end();
});

test('a billed receipt, and a bill typed for its goods again', async (t) => {
  const { c, supplier, receive, type } = await company();
  const party = await supplier();
  const first = await receive(party, [[8, '90000']]);
  const own = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: first, date: '2026-08-02' },
  });
  await c.post(PI, own.name);
  const again = await type(party, [[8, '90000']]);
  t.notOk(again.otherPrice, 'no goods without a bill: not this question');
  const second = await receive(party, [[8, '80000']]);
  const asked = (await type(party, [[8, '90000']])).otherPrice;
  t.deepEqual(asked.goods[0].receipts, [second], 'only the one that waits');
  t.ok(
    /^.*Check the supplier’s invoice, quantities, prices/m.test(asked.words.en)
  );
  t.ok(/separate purchase/.test(asked.words.en));
  await closeAll();
  t.end();
});

test('VAT not deducted: asked once, in the notice on the VAT', async (t) => {
  const { supplier, receive, type } = await company('household');
  const party = await supplier();
  await receive(party, [[8, '80000']]);
  const typed = await type(party, [[8, '90000']]);
  t.notOk(typed.otherPrice);
  t.equal(typed.vatInCost.left[0].kind, 'cameIn');
  await closeAll();
  t.end();
});
