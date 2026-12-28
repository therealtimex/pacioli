/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 421: what is said of a bill that also has goods still to come, where
 * its VAT can't be deducted. Each way that it names is gone to its end.
 *
 * Synthetic: names and figures are made up (shared rule 9).
 */
import test from 'tape';
import { Any, Company, PI, closeAll, group, make } from './vatCompany287';

const K = 1000;
type Line = [number, number];
const item = 'Hàng';

const receive = async (c: Company, lines: Line[], date = '2026-08-05') => {
  const r = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date,
    items: lines.map(([quantity, price]) => ({
      item,
      quantity,
      location: c.location,
      rate: String(price * K),
    })),
  });
  await c.post('PurchaseReceipt', r.name);
  return r.name as string;
};
/** The bill of `receipt`, then with these lines. */
const billFor = async (
  c: Company,
  receipt: string,
  lines: Line[],
  more: Any = {}
) => {
  const d = await c.write('draft_invoice_from_receipt', {
    receipt,
    date: '2026-08-12',
    ...more,
  });
  return c.write('update_draft_invoice', {
    schemaName: PI,
    name: d.name,
    party: 'NCC',
    date: '2026-08-12',
    items: lines.map(([quantity, price]) => ({
      item,
      quantity,
      rate: String(price * K),
      tax: 'VAT-10-IN',
    })),
  });
};
const left = (d: Any) =>
  d.vatInCost?.left.map((l: Any) => [l.kind, l.units, l.receipts, l.amount]);
const open = async (c: Company) => (await c.balances('3389'))['3389'];

const CAME: Line[] = [
  [5, 80],
  [3, 60],
];
const ALL: Line[] = [...CAME, [9, 100]];

test('issue 421: the rest is received from the bill: nothing stays', async (t) => {
  const c = await make('micro', group(2));
  const d = await billFor(c, await receive(c, CAME), ALL);
  t.deepEqual(left(d), [['toCome', 9, [], '90000.00']]);
  t.ok(d.vatInCost.message.includes('draft_receipt_from_invoice'));
  await c.post(PI, d.name);
  const r = await c.write('draft_receipt_from_invoice', {
    invoice: d.name,
    date: '2026-08-14',
    location: c.location,
  });
  await c.post('PurchaseReceipt', r.name);
  t.equal(await open(c), 0);
});

test('issue 421: a receipt of its own: just the amount named stays', async (t) => {
  const c = await make('micro', group(2));
  const d = await billFor(c, await receive(c, CAME), ALL);
  await c.post(PI, d.name);
  await receive(c, [[9, 100]], '2026-08-14');
  t.equal(await open(c), Number(d.vatInCost.left[0].amount));
});

test('issue 421: they came in with another receipt: a bill for each', async (t) => {
  const c = await make('micro', group(2));
  const first = await receive(c, CAME);
  const other = await receive(c, [[9, 100]], '2026-08-06');
  const d = await billFor(c, first, ALL);
  t.deepEqual(left(d), [['toCome', 9, [other], '90000.00']]);
  t.ok(d.vatInCost.message.includes('partOfInvoice'));
  await c.discard(d.name);
  const one = await billFor(c, first, CAME);
  t.deepEqual(left(one), []);
  await c.post(PI, one.name);
  const two = await billFor(c, other, [[9, 100]]);
  t.deepEqual(left(two), []);
  await c.post(PI, two.name);
  t.equal(await open(c), 0);
});

test('issue 421: one price, a changed price, and nothing to come', async (t) => {
  const c = await make('micro', group(2));
  const more = await billFor(c, await receive(c, [[5, 80]]), [[13, 80]]);
  t.deepEqual(left(more), [['toCome', 8, [], '64000.00']], 'one price');
  await c.discard(more.name);
  const e = await make('micro', group(2));
  const other = await billFor(e, await receive(e, CAME), [
    [5, 90],
    [3, 60],
    [9, 100],
  ]);
  t.deepEqual(
    left(other).map((l: Any) => [l[0], l[3]]),
    [['price', null]],
    'a price that no line has: no amount, as it isn’t known which came'
  );
  await e.discard(other.name);
  const deducts = await make(null, undefined);
  const plain = await billFor(deducts, await receive(deducts, CAME), ALL);
  t.notOk(plain.vatInCost, 'VAT that is deducted');
});

test('close', closeAll);
