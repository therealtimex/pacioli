/**
 * Issue 472: units on a shipment or goods receipt that a credit or debit note
 * took off, on the approval page and in a batch. Rendered on the server;
 * made-up documents.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { CreditedBeforeSent } from '../src/lib/view';
import { loadSfc } from './sfc';

const load = (name: string) =>
  loadSfc(
    path.resolve(__dirname, `../src/components/${name}.vue`)
  ) as DefineComponent;

async function shown(component: DefineComponent, props: object) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      const { params } = p.to as {
        params: { schemaName: string; name: string };
      };
      links.push(`${params.schemaName}/${params.name}`);
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<(p|li|h3)\b/g, ' $&')
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { links, text };
}
const words = (en: string) => ({ en, vi: `${en} (vi)`, pl: `${en} (pl)` });
const TITLE = 'Some of these goods were credited or debited';
const goods = (item: string, notes: string[]) => ({
  ...{ item, units: 10, credited: 4, rest: 6, notes },
  words: words(`${item}: ${notes.join(', ')}, and what to do.`),
  fact: words(`${item}: ${notes.join(', ')}.`),
});

test('on an approval: each item with what to do, its notes linked', async (t) => {
  const Notice = load('CreditedUnitsNotice');
  const sale: CreditedBeforeSent = {
    of: 'Shipment',
    goods: [goods('Ghế', ['SINV-2', 'SINV-3']), goods('Bàn', ['SINV-2'])],
  };
  t.deepEqual(await shown(Notice, { notes: [sale] }), {
    links: [
      'SalesInvoice/SINV-2',
      'SalesInvoice/SINV-3',
      'SalesInvoice/SINV-2',
    ],
    text: `${TITLE} Ghế: SINV-2, SINV-3, and what to do. Bàn: SINV-2, and what to do.`,
  });
  const bill: CreditedBeforeSent = {
    of: 'PurchaseReceipt',
    goods: [goods('Sơn', ['PINV-2'])],
  };
  t.deepEqual((await shown(Notice, { notes: [bill] })).links, [
    'PurchaseInvoice/PINV-2',
  ]);
  t.equal((await shown(Notice, { notes: [] })).text, '', 'nothing to say');
  t.end();
});

test('in a batch: each draft named, what is certain, and once what to do', async (t) => {
  const Notice = load('CreditedUnitsNotice');
  const { links, text } = await shown(Notice, {
    notes: [
      {
        of: 'Shipment',
        goods: [goods('Ghế', ['SINV-2'])],
        ...{ schemaName: 'Shipment', name: 'SHPM-1' },
      },
      {
        of: 'PurchaseReceipt',
        goods: [goods('Sơn', ['PINV-2'])],
        ...{ schemaName: 'PurchaseReceipt', name: 'PREC-1' },
      },
    ],
  });
  t.deepEqual(links, [
    'Shipment/SHPM-1',
    'SalesInvoice/SINV-2',
    'PurchaseReceipt/PREC-1',
    'PurchaseInvoice/PINV-2',
  ]);
  t.ok(
    text.startsWith(
      `${TITLE} SHPM-1: Ghế: SINV-2. PREC-1: Sơn: PINV-2. Was a credit or debit note for goods`
    ),
    text
  );
  t.equal(text.split('reject the batch and tell').length, 2, 'once');
  t.notOk(text.includes('and what to do.'), 'not what to do for one');
  t.end();
});
