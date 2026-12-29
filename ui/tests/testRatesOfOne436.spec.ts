/**
 * Issue 436: what Month end and year-end rates say of invoices posted at a
 * rate of 1. Rendered on the server; the figures are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  LEFT_OUT_AT_ONE,
  MANY_AT_ONE,
  ONE_AT_ONE,
} from '../gallery/sample/ratesOfOne';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

async function shown(name: string, props: Record<string, unknown>) {
  const file = path.resolve(__dirname, `../src/components/${name}.vue`);
  const links: string[] = [];
  const app = createSSRApp({
    render: () => h(loadSfc(file) as DefineComponent, props),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(own: Record<string, unknown>, { slots }) {
      links.push((own.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->|<[^>]+>|\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { links, text };
}

test('436: Month end names those at a rate of 1, and what not to do', async (t) => {
  const one = await shown('RatesOfOneNotice', {
    ...{ list: ONE_AT_ONE, currency: 'VND' },
  });
  t.deepEqual(one.links, ['PINV-1007']);
  t.ok(one.text.includes('at an exchange rate of 1: 1.'), one.text);
  t.ok(/2,450,129(\.00)? USD, in the books as 2,450,129 VND/.test(one.text));
  t.ok(one.text.includes('Show your accountant before you cancel it'));
  const many = await shown('RatesOfOneNotice', {
    ...{ list: MANY_AT_ONE, currency: 'VND' },
  });
  t.equal(many.links.length, 5, 'the first five');
  t.ok(many.text.includes('Nothing is open.'), 'a paid one');
  t.ok(many.text.includes('at an exchange rate of 1: 8.'), 'all are counted');
  t.end();
});

test('436: with one, the month is no all clear', (t) => {
  const c = { fromDate: '2026-12-01', toDate: '2026-12-31', ready: true };
  t.notOk(readFirst(c as PeriodCloseCheck));
  t.ok(readFirst({ ...c, ratesOfOne: ONE_AT_ONE } as PeriodCloseCheck));
  t.end();
});

test('436: year-end rates that leave it out', async (t) => {
  const { links, text } = await shown('ForeignPaidBeforeNotice', {
    entries: [{ foreignPaidBefore: LEFT_OUT_AT_ONE }],
  });
  t.deepEqual(links, ['PINV-1007', 'PINV-1003']);
  t.ok(text.includes('PINV-1007 was posted at an exchange rate of 1'), text);
  t.ok(/have booked 63,700,903,871\S* of loss on it/.test(text), text);
  t.notOk(text.includes('Frappe Books'), 'nothing of old payments');
  t.end();
});
