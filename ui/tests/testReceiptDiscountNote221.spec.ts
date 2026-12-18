/**
 * Issue 221 (the lead's condition 3): what the approval page says beside a
 * Vietnamese purchase invoice that posts to stock and to the cost of goods
 * sold. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { ReceiptDiscount } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(
  __dirname,
  '../src/components/ReceiptDiscountNote.vue'
);
const row = {
  item: 'Synthetic tea',
  location: 'Shop',
  units: 10,
  left: 6,
  discount: '100000.00',
  inStock: '60000.00',
  sold: '40000.00',
};
const said = async (
  discount: ReceiptDiscount,
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(file, { discount, currency: 'VND' }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};
const base = { receipt: 'PREC-SYN-1', posted: false, rows: [row] };

test('issue 221: why the invoice posts to stock and to the cost of goods sold', async (t) => {
  const both = await said(base);
  t.ok(
    both.startsWith(
      "This invoice's discount is on goods received with PREC-SYN-1. It clears them at the receipt's price"
    ) &&
      /60,000.* off the goods still in stock and .*40,000.* off the cost of those already sold\./.test(
        both
      ) &&
      both.endsWith(
        'Vietnamese accounting takes a discount on goods bought off what the goods cost.'
      ),
    both
  );
  const stock = await said({
    ...base,
    rows: [{ ...row, left: 10, inStock: '100000.00', sold: '0.00' }],
  });
  t.ok(
    /100,000.* off the goods still in stock\./.test(stock) &&
      !stock.includes('already sold'),
    `all in stock: ${stock}`
  );
  const sold = await said({
    ...base,
    rows: [{ ...row, left: 0, inStock: '0.00', sold: '100000.00' }],
  });
  t.ok(
    /100,000.* off the cost of the goods already sold\./.test(sold) &&
      !sold.includes('still in stock'),
    `all gone: ${sold}`
  );
  const posted = await said({ ...base, posted: true });
  t.ok(
    posted.startsWith("This invoice's discount was on goods") &&
      posted.includes('It cleared them'),
    `posted, in the past: ${posted}`
  );
  const two = await said({
    ...base,
    rows: [row, { ...row, location: 'Store', left: 2, units: 5 }],
  });
  t.ok(
    two.includes('Synthetic tea at Shop: 6 of 10 still in stock') &&
      two.includes('Synthetic tea at Store: 2 of 5 still in stock') &&
      /120,000.* off the goods still in stock and .*80,000/.test(two),
    `two places, summed, each listed: ${two}`
  );
  t.notOk(both.includes('of 10 still'), 'one place: no list');
  for (const lang of ['vi', 'pl'] as const) {
    const other = await said(base, lang);
    t.ok(
      other.includes('PREC-SYN-1') && !other.includes('receiptDiscount.'),
      other
    );
  }
});
