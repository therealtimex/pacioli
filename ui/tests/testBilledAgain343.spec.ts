/**
 * Issue 343: the note on a supplier's bill for units that a debit note took
 * off, rendered on the server: the server's words whole, with the receipt and
 * the bills and notes as links, and in a batch the bill it is about.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { BilledAgain } from '../src/lib/view';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/BilledAgainNotice.vue')
) as DefineComponent;

async function shown(notes: BilledAgain[]) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { notes }) });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      const { params } = props.to as {
        params: { schemaName: string; name: string };
      };
      links.push(`${params.schemaName}/${params.name}`);
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { links, text };
}
const words =
  'Billed again from PREC-1004: 4 × Hàng 1. Debit notes that took these units off: PINV-1012. Billed again before: PINV-1013.';
const note: BilledAgain = {
  receipt: 'PREC-1004',
  units: [{ item: 'Hàng 1', quantity: 4 }],
  notes: ['PINV-1012'],
  before: ['PINV-1013'],
  words: { en: words, vi: 'vi', pl: 'pl' },
};

test('billed again: the words whole, its documents as links', async (t) => {
  const { links, text } = await shown([note]);
  t.equal(text, words);
  t.deepEqual(links, [
    'PurchaseReceipt/PREC-1004',
    'PurchaseInvoice/PINV-1012',
    'PurchaseInvoice/PINV-1013',
  ]);
});

test('billed again: in a batch, the bill it is about comes first', async (t) => {
  const { links, text } = await shown([
    { ...note, schemaName: 'PurchaseInvoice', name: 'PINV-1016' },
  ]);
  t.equal(links[0], 'PurchaseInvoice/PINV-1016');
  t.equal(text, `PINV-1016. ${words}`);
  t.equal((await shown([])).text, '');
});

test('billed again: goods still in stock, on the approval', async (t) => {
  const Note = loadSfc(
    path.resolve(__dirname, '../src/components/ReceiptDiscountNote.vue')
  ) as DefineComponent;
  const said = async (vat: boolean, posted = false, sold = '0') => {
    const discount = {
      receipt: 'PREC-1004',
      posted,
      ...(vat ? { vat } : {}),
      rows: [
        {
          item: 'Hàng 1',
          location: 'Kho',
          units: 4,
          left: 4,
          discount: '-40000',
          inStock: '0',
          sold,
          cleared: '-40000',
        },
      ],
    };
    const app = createSSRApp({
      render: () => h(Note, { discount, currency: 'VND' }),
    });
    return (await renderToString(app))
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  };
  for (const posted of [false, true]) {
    const text = await said(true, posted);
    t.ok(text.includes('nothing in their cost.'), text);
    t.ok(text.includes('40,000 is in the cost of these goods already'));
  }
  t.ok((await said(false)).includes('nothing in what they cost.'));
  const both = await said(true, false, '-10000');
  t.ok(both.includes('by: 10,000 in the cost of goods sold.'), both);
  t.ok(both.includes('40,000 is in the cost of these goods already'));
  t.notOk(/sent back|: \./.test(both + (await said(true))));
});
