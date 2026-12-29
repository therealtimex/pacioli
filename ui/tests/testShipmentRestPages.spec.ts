/**
 * A shipment that is invoiced only in part, on the pages: the approval of an
 * invoice that leaves goods out, Month end and the VAT return. Rendered on the
 * server; made-up documents.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { moreThanLeftAbove } from '../src/lib/moreThanLeft';
import type { LeavesOut, MoreThanLeft } from '../src/lib/view';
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
const partly = {
  invoices: ['SINV-1', 'SINV-2'],
  goods: [
    { item: 'Ghế gỗ', rest: 3, shipped: 7 },
    { item: 'Sơn', rest: 0.5, shipped: 1200 },
  ],
};

test('an invoice that leaves goods out: what, then what to do, once', async (t) => {
  const Notice = load('LeavesOutNotice');
  const note = (n: number): LeavesOut => ({
    shipment: `SHPM-${n}`,
    goods: [{ item: 'Ghế gỗ', rest: 3, shipped: 7 }],
    fact: words(`It leaves out 3 of SHPM-${n}.`),
    todo: words('Ask first.'),
  });
  const TITLE = 'Not all goods of the shipment are on the invoice';
  t.deepEqual(await shown(Notice, { notes: [note(1)] }), {
    links: ['Shipment/SHPM-1'],
    text: `${TITLE} It leaves out 3 of SHPM-1. Ask first.`,
  });
  const batch = await shown(Notice, {
    notes: [1, 2].map((n) => ({
      ...note(n),
      schemaName: 'SalesInvoice',
      name: `SINV-${n}`,
    })),
  });
  t.deepEqual(batch, {
    links: [
      'SalesInvoice/SINV-1',
      'Shipment/SHPM-1',
      'SalesInvoice/SINV-2',
      'Shipment/SHPM-2',
    ],
    text: `${TITLE} SINV-1: It leaves out 3 of SHPM-1. SINV-2: It leaves out 3 of SHPM-2. Ask first.`,
  });
  t.end();
});

test('more than the order has left: what, then what to do, once', async (t) => {
  const Notice = load('MoreThanLeftNotice');
  const note = (n: number, notes: string[] = []): MoreThanLeft => ({
    ...{ order: `SO-${n}`, notes },
    goods: [
      {
        ...{ item: 'Ghế gỗ', units: 2, left: 1 },
        ...(notes.length ? { undoing: notes } : {}),
      },
    ],
    fact: words(`SO-${n} has less left.${notes.map((x) => ` ${x}?`).join('')}`),
    todo: words('Compare first.'),
  });
  const TITLE = 'More than the order has left to invoice';
  t.deepEqual(await shown(Notice, { notes: [note(1, ['SINV-9'])] }), {
    links: ['SalesOrder/SO-1', 'SalesInvoice/SINV-9'],
    text: `May be more than the order has left to invoice SO-1 has less left. SINV-9? Compare first.`,
  });
  // Above the decision too: a question isn't told as a fact there.
  t.deepEqual(
    [[note(1)], [note(1, ['SINV-9'])], [note(1), note(2, ['SINV-9'])]].map(
      moreThanLeftAbove
    ),
    ['above', 'aboveMaybe', 'above'].map((k) => `moreThanLeft.${k}`)
  );
  const batch = await shown(Notice, {
    notes: [1, 2].map((n) => ({
      ...note(n),
      ...{ schemaName: 'SalesInvoice', name: `SINV-${n}` },
    })),
  });
  t.equal(
    batch.text,
    `${TITLE} SINV-1: SO-1 has less left. SINV-2: SO-2 has less left. Compare first.`
  );
  t.end();
});

test('Month end: the rest of a shipment, and the small ones in one line', async (t) => {
  const { links, text } = await shown(load('GoodsAcrossYearEndNotice'), {
    goods: {
      lastDay: '2026-12-31',
      currency: 'VND',
      notInvoiced: {
        count: 1,
        cost: '1800.00',
        words: words('Not invoiced: 1.'),
        documents: [
          {
            name: 'SHPM-9',
            party: 'Khách Mẫu',
            date: '2026-12-30',
            cost: '1800.00',
            partly,
          },
        ],
      },
      smallNotShipped: {
        count: 2,
        amount: '200.00',
        documents: ['SINV-7', 'SINV-8'],
        words: words('Small: 2.'),
      },
    },
  });
  t.ok(
    text.includes(
      '3 of 7 Ghế gỗ, 0.5 of 1,200 Sơn not invoiced (invoiced in part: SINV-1, SINV-2)'
    ),
    text
  );
  t.ok(text.endsWith('Small: 2.'), 'after the lists');
  t.deepEqual(links, [
    'Shipment/SHPM-9',
    'SalesInvoice/SINV-1',
    'SalesInvoice/SINV-2',
  ]);
  t.end();
});

test('the VAT return: the rest beside the day, then what to do', async (t) => {
  const { links, text } = await shown(load('SalesAcrossPeriods'), {
    across: {
      message: '',
      notInvoiced: {
        count: 1,
        shipments: [
          { name: 'SHPM-9', party: 'Khách', date: '2026-12-30', partly },
        ],
        words: words('What to do.\nSmall: 2.'),
      },
    },
  });
  t.ok(
    /SHPM-9, delivered [^,;]+, 3 of 7 Ghế gỗ, 0\.5 of 1,200 Sơn not invoiced\. /.test(
      text
    ),
    text
  );
  t.ok(text.endsWith('Show details What to do. Small: 2.'), text);
  // Folded, and on paper always there; without guidance there is no button.
  const html = async (words?: object) =>
    renderToString(
      createSSRApp({
        render: () =>
          h(load('SalesAcrossPeriods'), {
            across: {
              message: '',
              notInvoiced: { count: 4, shipments: [], words },
            },
          }),
      })
    );
  const page = await html(words('What to do.'));
  t.ok(/aria-expanded="false"[^>]*-details"/.test(page), 'closed at first');
  t.ok(
    /<div class="vat-return-print-only">(<!--.*?-->)*<p[^>]*-words"/.test(page),
    page
  );
  t.notOk((await html()).includes('-details'), 'nothing to fold');
  t.deepEqual(links, ['Shipment/SHPM-9']);
  t.end();
});
