/**
 * Issue 470: what Month end says of a VND rate that changed after a VAT return
 * was recorded. Rendered on the server; the figures are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { RATES_AFTER_RETURN } from '../gallery/sample/ratesAfterReturn';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

test('470: Month end says which return to open, and links to it', async (t) => {
  const file = path.resolve(
    __dirname,
    '../src/components/RatesAfterReturnNotice.vue'
  );
  const links: unknown[] = [];
  const app = createSSRApp({
    render: () =>
      h(loadSfc(file) as DefineComponent, { list: RATES_AFTER_RETURN }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(own: Record<string, unknown>, { slots }) {
      links.push(own.to);
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->|<[^>]+>|\u2060/g, '')
    .replace(/\s+/g, ' ');
  t.deepEqual(
    links,
    ['2026-08', '2026-09'].map((period) => ({
      name: 'vat-return',
      query: { period },
    }))
  );
  t.ok(text.includes('A VND exchange rate changed after the return for'), text);
  t.ok(/adjustment of 100[.,]000 VND appears twice, in box \[37\]/.test(text));
  t.notOk(/[{}]|undefined/.test(text), 'every name is filled in');
  t.end();
});

test('470: with one, the month is no all clear', (t) => {
  const c = { fromDate: '2026-09-01', toDate: '2026-09-30', ready: true };
  t.notOk(readFirst(c as PeriodCloseCheck));
  const ratesAfterReturn = RATES_AFTER_RETURN;
  t.ok(readFirst({ ...c, ratesAfterReturn } as PeriodCloseCheck));
  t.end();
});
