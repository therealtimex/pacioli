/**
 * Issue 353: what Month end says about invoices whose payments moved held VAT
 * wrongly. Rendered on the server; the figures are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  HELD_MANY,
  HELD_THREE_KINDS,
  HELD_WRONG,
} from '../gallery/sample/heldTaxWrong';
import { readFirst } from '../src/lib/periodClose';
import type {
  HeldTaxWrongList,
  PeriodCloseCheck,
} from '../src/lib/periodClose';
import { forgetCompiled, loadSfc, mountPage, settle, textOf } from './sfc';

const HeldTaxWrongNotice = loadSfc(
  path.resolve(__dirname, '../src/components/HeldTaxWrongNotice.vue')
) as DefineComponent;

async function rendered(list: HeldTaxWrongList, currency: string) {
  const links: string[] = [];
  const app = createSSRApp({
    render: () => h(HeldTaxWrongNotice, { list, currency }),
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
  return { links, html, text };
}

test('353: each invoice with its amounts and entry, the steps once', async (t) => {
  const { links, html, text } = await rendered(HELD_WRONG, 'VND');
  t.deepEqual(links, ['SalesInvoice/SINV-1004', 'PurchaseInvoice/PINV-1007']);
  t.equal((html.match(/<li/g) ?? []).length, 2, 'a line each');
  const steps = html.slice(html.indexOf('data-test="held-vat-steps"'));
  t.equal((steps.match(/<p[ >]/g) ?? []).length, 4, 'four steps, once');
  t.ok(/moved 0\D/.test(text), text);
  t.ok(
    /debit 3388\D.*credit 33311\D/.test(text) &&
      /debit 1388\D.*credit 1331\D/.test(text),
    'the entry of each, its sides'
  );
  t.notOk(/[{}]/.test(text), 'every word is filled in');
  t.notOk(html.includes('<h3'), 'one kind: no heading');
});

test('420: the steps stand under the paid ones, the others have none', async (t) => {
  const { html, text } = await rendered(HELD_THREE_KINDS, 'INR');
  const at = (mark: string) => {
    const i = html.indexOf(mark);
    t.ok(i > 0, mark);
    return i;
  };
  t.ok(at('SINV-1021') < at('held-vat-steps'));
  const heads = [...html.matchAll(/<h3[^>]*>\s*([^<]*?)\s*<\/h3>/g)];
  t.deepEqual(
    heads.map(([, words]) => words),
    [
      'Paid in full',
      'The last payment puts these right',
      'For your accountant to compare',
    ],
    'a heading for each kind'
  );
  t.ok(heads[0].index! < at('SINV-1016'));
  t.ok(at('held-vat-steps') < heads[1].index!, 'the steps stay in the first');
  t.ok(heads[1].index! < at('SINV-1009') && at('SINV-1009') < heads[2].index!);
  t.ok(heads[2].index! < at('SINV-1018'));
  t.notOk(html.includes('held-vat-all-'), 'short lists have no button');
  t.ok(/17\.36 too much .* for 2 invoices\. .*one for each amount/.test(text));
  t.notOk(/VAT/.test(text), 'elsewhere it is tax');
  t.ok(/its credit note\. Don’t cancel/.test(text));
  t.notOk(/[{}]/.test(text), 'every word is filled in');

  const { html: rest } = await rendered(
    {
      ...HELD_THREE_KINDS,
      invoices: HELD_THREE_KINDS.invoices.filter((x) => x.kind !== 'paid'),
      totals: [],
    },
    'INR'
  );
  t.notOk(rest.includes('held-vat-steps'), 'no paid one: no steps');
});

test('420: an invoice with two taxes is one point, its name once', async (t) => {
  const { html, links } = await rendered(HELD_MANY, 'INR');
  const invoices = (kind: string) => {
    const from = html.slice(html.indexOf(`data-test="held-vat-${kind}"`));
    const section = from.slice(0, from.indexOf('</section>'));
    const text = section.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
    t.notOk(/[{}]/.test(text), `${kind}: every word is filled in`);
    return { text, points: section.split('<li').length - 1 };
  };
  t.equal(links.length, new Set(links).size, 'each invoice is named once');
  const paid = invoices('paid');
  t.equal(paid.points, 3 + 6, 'three invoices, two taxes under each');
  t.equal(paid.text.match(/debit IGST, credit [CS]GST/g)?.length, 6);
  const each = /make one for each of these amounts, linked to this invoice/g;
  t.equal(paid.text.match(each)?.length, 3, 'two taxes need two entries');
  const open = invoices('open');
  t.equal(open.points, 1 + 2);
  t.ok(/SINV-1009 isn’t paid in full yet/.test(open.text), open.text);
  t.equal(
    open.text.match(
      /23\.34 was moved from [CS]GST to IGST, but the whole tax is 11\.67/g
    )?.length,
    2,
    'each tax, all that was moved and all that is right'
  );
  t.equal(open.text.match(/Has a return been filed/g)?.length, 1, 'once');
  const { text } = invoices('unknown');
  t.ok(/its credit note\. Don’t cancel/.test(text), text);
  t.ok(/From CGST to IGST\. *From SGST to IGST\./.test(text), text);
});

test('420: of twenty invoices three are shown, with both their taxes', async (t) => {
  const page = await mountPage(
    path.resolve(__dirname, '../src/components/HeldTaxWrongNotice.vue'),
    { props: { list: HELD_MANY, currency: 'INR' } }
  );
  await settle();
  const names = (kind: string) =>
    textOf(page.one(`held-vat-${kind}`)).match(/SINV-\d+(?=:)/g) ?? [];
  const three = ['SINV-1101', 'SINV-1102', 'SINV-1103'];
  t.deepEqual(names('paid'), three);
  const button = () => page.one('held-vat-all-paid');
  t.equal(textOf(button()).trim(), 'Show all 20 invoices');
  t.ok(page.one('held-vat-steps'), 'the steps stay');
  t.ok(page.text('held-vat-unknown').includes('SINV-1011'), 'and the others');
  const click = async () => {
    for (const f of [button().props.onClick].flat() as (() => void)[]) f();
    await settle();
  };
  await click();
  t.equal(names('paid').length, 20, 'all of them');
  t.equal(textOf(button()).trim(), 'Show fewer invoices');
  await click();
  t.deepEqual(names('paid'), three, 'and back');
});

test('353: a month with such an invoice is no all clear', (t) => {
  const check = { heldTaxWrong: HELD_WRONG } as unknown as PeriodCloseCheck;
  t.ok(readFirst(check), 'Month end and Home: read this first');
  t.notOk(readFirst({} as PeriodCloseCheck));
  forgetCompiled();
  t.end();
});
