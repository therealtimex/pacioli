/**
 * Issue 353: what Month end says about invoices whose payments moved held VAT
 * wrongly. Rendered on the server; the figures are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { HELD_WRONG } from '../gallery/sample/heldTaxWrong';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { forgetCompiled, loadSfc } from './sfc';

const HeldTaxWrongNotice = loadSfc(
  path.resolve(__dirname, '../src/components/HeldTaxWrongNotice.vue')
) as DefineComponent;

test('353: each invoice with its amounts and entry, the steps once', async (t) => {
  const links: string[] = [];
  const app = createSSRApp({
    render: () => h(HeldTaxWrongNotice, { list: HELD_WRONG, currency: 'VND' }),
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
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  t.deepEqual(links, ['SalesInvoice/SINV-1004', 'PurchaseInvoice/PINV-1007']);
  t.equal((html.match(/<li/g) ?? []).length, 2, 'a line each');
  const steps = html.slice(html.indexOf('data-test="held-vat-steps"'));
  t.equal((steps.match(/<p[ >]/g) ?? []).length, 3, 'three steps, once');
  t.ok(/moved 0\D/.test(text), text);
  t.ok(
    /debit 3388\D.*credit 33311\D/.test(text) &&
      /debit 1388\D.*credit 1331\D/.test(text),
    'the entry of each, its sides'
  );
  t.notOk(/[{}]/.test(text), 'every word is filled in');
});

test('353: a month with such an invoice is no all clear', (t) => {
  const check = { heldTaxWrong: HELD_WRONG } as unknown as PeriodCloseCheck;
  t.ok(readFirst(check), 'Month end and Home: read this first');
  t.notOk(readFirst({} as PeriodCloseCheck));
  forgetCompiled();
  t.end();
});
