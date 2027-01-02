/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 434: a supplier's bill in another currency than the books, at another
 * price than its goods receipt. Before it is approved, also where VAT is
 * deducted, and without advice to cancel the goods receipt where the exchange
 * rate alone can be the reason. By the agent's tools. Synthetic (shared rule 9).
 */
import test from 'tape';
import { make, closeAll, PI, status, TOKEN } from './vatCompany287';
import { handleApprovalsRequest } from '../approverHttp';

type Any = any;
const CANCEL = /cancel the original goods receipt/;

async function company(kind: 'tt133' | 'household') {
  const c: Any =
    kind === 'household'
      ? await make(kind, status('taxableIncome'))
      : await make(kind);
  await c.write('create_party', {
    name: 'Abroad',
    role: 'Supplier',
    currency: 'USD',
    defaultAccount: c.acc('331'),
  });
  const receive = async (rate: string) => {
    const { name } = await c.write('create_draft_purchase_receipt', {
      ...{ party: 'Abroad', date: '2026-08-01' },
      items: [{ item: 'Hàng', quantity: 10, rate, location: c.location }],
    });
    await c.post('PurchaseReceipt', name);
    return name as string;
  };
  const bill = async (receipt: string, quantity = 10, price = '8.79') => {
    const head = {
      party: 'Abroad',
      date: '2026-08-06',
      exchangeRate: '25340',
    };
    const made = await c.write('draft_invoice_from_receipt', {
      ...{ receipt, date: head.date, exchangeRate: head.exchangeRate },
    });
    const draft = await c.write('update_draft_invoice', {
      ...{ schemaName: PI, name: made.name, ...head },
      items: [{ item: 'Hàng', quantity, rate: price, tax: 'VAT-10-IN' }],
    });
    return { made, draft, name: made.name as string };
  };
  return { c, receive, bill };
}

test('VAT deducted: which prices are named, never with a cancel', async (t) => {
  const { c, receive, bill } = await company('tt133');
  for (const [rate, amount, why] of [
    ['222738.6', null, 'the exact price'],
    ['222739', null, 'rounded to whole đồng'],
    ['222740', null, 'rounded to tens: 14 đồng, for Month end'],
    ['222730', -86, 'tens, but not the nearest'],
    ['223000', 2614, 'rounded to thousands'],
    ['222387', -3516, 'another day’s rate'],
    ['111369', -1113696, 'half of it'],
  ] as const) {
    const { draft } = await bill(await receive(rate));
    const said = draft.otherPrice;
    t.equal(said ? Number(said.amount) : null, amount, `${rate}: ${why}`);
    if (!said) continue;
    t.ok(/exchange rate may explain/.test(said.words.en));
    t.notOk(CANCEL.test(said.words.en), 'no way out by a cancel');
    t.ok(/Only if the accountant confirms/.test(said.next));
  }
  // Two items on one goods receipt: no one rate explains both.
  await c.write('create_item', {
    ...{ name: 'Hộp', for: 'Both', itemType: 'Product', tax: null },
    ...{ incomeAccount: c.acc('5111'), trackItem: true },
  });
  const items = (rates: string[], more: Any) =>
    ['Hàng', 'Hộp'].map((item, i) => ({
      ...{ item, quantity: 10, rate: rates[i] },
      ...more,
    }));
  const two = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'Abroad', date: '2026-08-01' },
    items: items(['222739', '216057'], { location: c.location }),
  });
  await c.post('PurchaseReceipt', two.name);
  const head = { date: '2026-08-06', exchangeRate: '25340' };
  const made = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: two.name, ...head },
  });
  const { otherPrice } = await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: made.name, party: 'Abroad', ...head },
    items: items(['8.79', '8.79'], { tax: 'VAT-10-IN' }),
  });
  t.deepEqual(
    otherPrice.goods.map((x: Any) => x.item),
    ['Hộp'],
    'only the one'
  );
  t.ok(/or a part of it/.test(otherPrice.words.en), 'nothing untrue');
  await closeAll();
  t.end();
});

test('VAT deducted: the approval and a batch say the same', async (t) => {
  const { c, receive, bill } = await company('tt133');
  const { draft, made, name } = await bill(await receive('222387'));
  t.ok(
    /If the receipt is correct, leave it in place/.test(made.priceNote),
    'said when it is made'
  );
  const { en, vi, pl } = draft.otherPrice.words;
  t.ok(/222,387 đồng in PREC-1001, 222,739 đồng on this bill/.test(en), en);
  t.ok(/3,516 đồng would stay on the account/.test(en));
  t.ok(/Don’t cancel the receipt just because the rate changed/.test(en));
  for (const w of [en, vi, pl]) {
    t.equal(w.split('\n').length, 3, 'three short paragraphs');
    t.notOk(/[{}]/.test(w), 'no placeholder left');
  }
  const { approval } = await c.write('request_approval', {
    ...{ schemaName: PI, name },
  });
  const page = (
    (await handleApprovalsRequest(
      {
        ...{ method: 'GET', id: approval.id, query: {} },
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    )) as Any
  ).payload.approval;
  t.deepEqual(page.otherPrice.words, draft.otherPrice.words, 'its approval');

  const two = await bill(await receive('223000'));
  const { batch } = await c.write('request_batch_approval', {
    documents: [{ schemaName: PI, name: two.name }],
  });
  t.deepEqual(
    batch.otherPrices.map((x: Any) => [x.name, Number(x.amount), x.words]),
    [[two.name, 2614, two.draft.otherPrice.words]],
    'a batch'
  );
  await closeAll();
  t.end();
});

test('VAT not deducted: the same words in the notice on the VAT', async (t) => {
  const { c, receive, bill } = await company('household');
  const near = await bill(await receive('222387'));
  t.notOk(near.draft.otherPrice, 'said once');
  const [left] = near.draft.vatInCost.left;
  t.equal(left.kind, 'price');
  t.equal(left.byRate, 'USD');
  t.equal(Number(left.amount), 226255, 'with the VAT');
  t.ok(
    /If the receipt is correct, leave it/.test(near.draft.vatInCost.message)
  );
  const more = await bill(await receive('222387'), 12);
  t.equal(more.draft.vatInCost.left[0].byRate, 'USD', 'more units than came');
  t.equal(more.draft.vatInCost.left[0].amount, null);
  for (const [rate, why] of [
    ['222740', 'rounded to tens: all of the VAT would stay'],
    ['200000', 'further away'],
  ]) {
    const { vatInCost } = (await bill(await receive(rate))).draft;
    t.equal(vatInCost.left[0].byRate, 'USD', why);
    t.notOk(/The receipt is wrong: tell/.test(vatInCost.message), 'no cancel');
  }
  const same = await bill(await receive('222739'));
  t.deepEqual(same.draft.vatInCost.left, [], 'the same price');
  // In đồng nothing changes.
  const d = await c.write('create_draft_purchase_receipt', {
    ...{ party: 'NCC', date: '2026-08-01' },
    items: [
      { item: 'Hàng', quantity: 10, rate: '222387', location: c.location },
    ],
  });
  await c.post('PurchaseReceipt', d.name);
  const own = await c.write('draft_invoice_from_receipt', {
    ...{ receipt: d.name, date: '2026-08-06' },
  });
  const dong = await c.write('update_draft_invoice', {
    ...{ schemaName: PI, name: own.name, party: 'NCC', date: '2026-08-06' },
    items: [{ item: 'Hàng', quantity: 10, rate: '222739', tax: 'VAT-10-IN' }],
  });
  t.equal(dong.vatInCost.left[0].byRate, undefined, 'a bill in đồng');
  await closeAll();
  t.end();
});
