/**
 * Issues 208 and 404: how Month end shows stock that doesn't fit its value,
 * or its accounts. Rendered on the server; made-up goods.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { StockOffValue } from '../../agent-tools/viewTypes';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

const StockNotice = loadSfc(
  path.resolve(__dirname, '../src/components/StockOffValueNotice.vue')
) as DefineComponent;
const words = (en: string) => ({ en, vi: `${en} (vi)`, pl: `${en} (pl)` });

async function shown(stock: Omit<StockOffValue, 'date' | 'currency' | 'ask'>) {
  const links: string[] = [];
  const app = createSSRApp({
    render: () =>
      h(StockNotice, {
        stock: {
          date: '2026-12-31',
          currency: 'VND',
          ask: words('Ask your accountant.'),
          ...stock,
        },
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
  return { links, text, items: (html.match(/<li/g) ?? []).length };
}
const row = (item: string, quantity = 0, value = '100000.00') => ({
  item,
  location: 'Kho A',
  quantity,
  value,
});

test('issues 208, 404: goods, what to ask once, and the movement', async (t) => {
  const { links, text, items } = await shown({
    noGoods: {
      count: 1,
      amount: '100000.00',
      words: words('None left: 1.'),
      rows: [{ ...row('Ghế'), batch: 'L1', elsewhere: ['Kho B', 'Kho C'] }],
    },
    belowNothing: {
      count: 1,
      amount: '-50000.00',
      words: words('Below: 1.'),
      rows: [row('Bàn', 1, '-50000.00')],
    },
    wayOut: words('One unit in, one out.'),
    notInAccounts: {
      difference: '300000.00',
      explained: '300000.00',
      count: 1,
      words: words('They differ.'),
      steps: words('Did they go there?'),
      oneWayMovements: [
        {
          name: 'SMOV-7',
          date: '2026-11-05',
          movementType: 'MaterialIssue',
          line: 1,
          item: 'Ghế',
          quantity: 3,
          fromLocation: 'Kho A',
          toLocation: 'Kho B',
        },
      ],
    },
  });
  t.equal(items, 3);
  t.deepEqual(links, ['StockMovement/SMOV-7']);
  for (const part of [
    'No goods left, but a value',
    'Ghế, Kho A; batch L1; value 100,000; more of it in Kho B, Kho C',
    'Bàn, Kho A; 1 in stock; value',
    '3 × Ghế, Kho A → Kho B',
    'They differ.',
  ])
    t.ok(text.includes(part), part);
  t.equal(text.split('Ask your accountant.').length, 2, 'asked once');
  t.ok(
    text.indexOf('They differ.') < text.indexOf('Ask your accountant.'),
    'under what was found'
  );
  t.ok(text.includes('Show details'), 'how it is put right is one press away');
  t.notOk(/One unit in|Did they go there/.test(text), 'and not in sight');
  t.notOk(text.includes('undefined'), text);
});

test('issues 208, 404: goods that left since are said in sight', async (t) => {
  const { text } = await shown({
    belowNothing: {
      count: 1,
      leftSinceCount: 1,
      amount: '-50000.00',
      words: words('Below: 1.'),
      rows: [
        {
          ...row('Bàn', 1, '-50000.00'),
          leftSince: {
            units: 11,
            asOf: '2027-01-20',
            quantity: 2,
            value: '70000.00',
          },
        },
      ],
    },
    leftSinceWords: words('Enter nothing for those lines.'),
    notInAccounts: {
      difference: '1.00',
      words: words('They differ.'),
      steps: words('Did they go there?'),
    },
  });
  t.match(
    text,
    /Bàn, Kho A; 1 in stock; value [^;]*; left since: 11; on 2027-01-20: 2 in stock, value 70,000/
  );
  t.ok(
    text.indexOf('Enter nothing') < text.indexOf('Ask your accountant.') &&
      text.includes('Enter nothing'),
    'above whom to ask'
  );
  t.ok(
    text.indexOf('Enter nothing') < text.indexOf('They differ.'),
    'under its own lines, not under the account'
  );
  t.end();
});

test('issues 208, 404: many rows are folded; no list without rows', async (t) => {
  const many = await shown({
    noGoods: {
      count: 9,
      amount: '900000.00',
      words: words('None left: 9.'),
      rows: ['A', 'B', 'C', 'D'].map((x) => row(x)),
    },
  });
  t.equal(many.items, 0);
  t.ok(many.text.includes('Show the list (9)'), many.text);
  const bare = await shown({
    notInAccounts: {
      difference: '70000.00',
      words: words('Why?'),
      steps: words('How.'),
    },
  });
  t.equal(bare.items, 0);
  t.ok(
    bare.text.includes('Why?') && !bare.text.includes('Show the list'),
    bare.text
  );
});

test('issue 404: Month end’s all clear points to the notice below it', (t) => {
  const check = (more: object) => readFirst(more as PeriodCloseCheck);
  t.equal(check({}), false, 'nothing to read first');
  t.equal(check({ stockOffValue: { goods: { count: 1 } } }), true);
  t.end();
});
