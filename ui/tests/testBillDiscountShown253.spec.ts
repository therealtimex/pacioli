/**
 * Issue 253: a supplier's bill with a discount on the whole bill that has no
 * account to post to (Vietnam) says that it comes off what the lines cost.
 * Synthetic.
 */
import path from 'path';
import test from 'tape';
import { documentView } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { renderSfc } from './sfc';

type Doc = Record<string, unknown>;
/** An approval's snapshot. */
const BILL: Doc = {
  schemaName: 'PurchaseInvoice',
  name: 'PINV-SYN-253',
  party: 'Sample Supplier',
  currency: 'VND',
  isReturn: false,
  discountAfterTax: false,
  discountAmount: '0.00',
  discountPercent: '10',
  discountAccount: null,
  items: [
    { item: 'A', quantity: '10', rate: '100000.00', amount: '1000000.00' },
  ],
  netTotal: '1000000.00',
  taxes: [{ account: '1331', rate: '10', amount: '90000.00' }],
  grandTotal: '990000.00',
};
const without = (key: string) => {
  const { [key]: _, ...rest } = BILL;
  return rest;
};
const amounts = (c: Doc) => documentView(c as never, 'VND', 'en').amounts;

test('253: off what the lines cost, only where it is', (t) => {
  t.equal(amounts(BILL)?.offCost, true, 'on an approval');
  const page = {
    ...without('discountPercent'),
    discountAfterTax: undefined,
    discount: { percent: '10', afterTax: false, account: null },
  };
  t.equal(amounts(page)?.offCost, true, 'on the document’s page');
  for (const [what, c] of Object.entries({
    'a discount account': { ...BILL, discountAccount: 'Discounts' },
    'an approval that never had the account': without('discountAccount'),
    'a sale': { ...BILL, schemaName: 'SalesInvoice' },
    'no discount': { ...BILL, discountPercent: '0', grandTotal: '1090000.00' },
    'totals that don’t match': { ...BILL, grandTotal: '1090000.00' },
  }))
    t.notOk(amounts(c)?.offCost, what);
  t.end();
});

test('253: its words, under the amounts', async (t) => {
  const file = path.resolve(__dirname, '../src/components/DocumentContent.vue');
  const html = await renderSfc(file, { snapshot: BILL, onApproval: true });
  const words = LANGUAGES.map(
    ({ messages }) => (messages as Record<string, string>)['amounts.offCost']
  );
  t.ok(html.includes(words[0]), words[0]);
  t.equal(new Set(words).size, LANGUAGES.length, 'in each language');
  t.end();
});
