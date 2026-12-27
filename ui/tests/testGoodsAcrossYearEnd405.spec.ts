/**
 * Issues 405 and 409: how Month end shows goods on two sides of the year's
 * last day. Rendered on the server; made-up documents.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { GoodsAcrossYearEnd } from '../../agent-tools/viewTypes';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

const GoodsNotice = loadSfc(
  path.resolve(__dirname, '../src/components/GoodsAcrossYearEndNotice.vue')
) as DefineComponent;
const words = (en: string) => ({ en, vi: `${en} (vi)`, pl: `${en} (pl)` });

async function shown(goods: Omit<GoodsAcrossYearEnd, 'lastDay' | 'currency'>) {
  const links: string[] = [];
  const app = createSSRApp({
    render: () =>
      h(GoodsNotice, {
        goods: { lastDay: '2026-12-31', currency: 'VND', ...goods },
      }),
  });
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
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '');
  return {
    links,
    text,
    items: (html.match(/<li/g) ?? []).length,
    paragraphs: (html.match(/data-test="goods-\w+-words"/g) ?? []).length,
  };
}

test('issues 405, 409: each kind says its words and its documents', async (t) => {
  const { links, text, items, paragraphs } = await shown({
    invoicedLater: {
      count: 1,
      cost: '30000000.00',
      revenue: '50000000.00',
      words: words('Its words, one.'),
      documents: [
        {
          name: 'SHPM-1',
          party: 'Khách Mẫu',
          date: '2026-12-30',
          cost: '30000000.00',
          revenue: '50000000.00',
          others: [{ name: 'SINV-7', date: '2027-01-05' }],
          cameBack: '2027-01-09',
        },
      ],
    },
    notShipped: {
      count: 1,
      revenue: '10000000.00',
      words: words('Its words, two.\nWhat to do.'),
      documents: [
        {
          name: 'SINV-9',
          party: 'Khách Mẫu',
          date: '2026-12-30',
          revenue: '10000000.00',
          draft: 'SHPM-4',
          maybeSame: ['SHPM-5', 'SHPM-6'],
          maybeSameCount: 9,
        },
      ],
    },
  });
  t.equal(items, 2);
  t.equal(paragraphs, 3, 'what was found, and what to do, apart');
  t.deepEqual(links, [
    'Shipment/SHPM-1',
    'SalesInvoice/SINV-7',
    'SalesInvoice/SINV-9',
    'Shipment/SHPM-4',
    'Shipment/SHPM-5',
    'Shipment/SHPM-6',
  ]);
  for (const part of [
    'Shipped, invoiced later',
    'Its words, one.',
    'invoiced: SINV-7',
    'goods came back on',
    'Invoiced, no shipment',
    'Its words, two.',
    'What to do.',
    'a draft is waiting: SHPM-4',
    'may be the same goods as SHPM-5, SHPM-6 +7',
  ])
    t.ok(text.includes(part), part);
  t.notOk(text.includes('undefined'), text);
});

test('issues 405, 409: more than three documents are folded', async (t) => {
  const documents = Array.from({ length: 4 }, (_, i) => ({
    name: `SHPM-${i + 1}`,
    party: 'Khách Mẫu',
    date: '2026-12-30',
    cost: '600000.00',
  }));
  const { links, text, items } = await shown({
    notInvoiced: {
      count: 9,
      cost: '5400000.00',
      words: words('Not invoiced: 9.'),
      documents,
    },
  });
  t.deepEqual([links, items], [[], 0]);
  t.ok(text.includes('Not invoiced: 9.') && text.includes('(9)'), text);
});

test('issue 405: Month end and Home say to read it, not that all is clear', (t) => {
  t.ok(
    readFirst({
      goodsAcrossYearEnd: { lastDay: '2026-12-31', currency: 'VND' },
    } as PeriodCloseCheck)
  );
  t.notOk(readFirst({} as PeriodCloseCheck));
  t.end();
});
