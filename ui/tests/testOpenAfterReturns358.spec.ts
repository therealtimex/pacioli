/**
 * Issue 358: what Month end says about an amount that stays on goods received,
 * not yet invoiced, after goods went back. Rendered on the server; the figures
 * are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { OPEN_AFTER_RETURNS } from '../gallery/sample/openAfterReturns';
import { setLang } from '../src/lib/session';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { forgetCompiled, loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/OpenAfterReturnsNotice.vue')
) as DefineComponent;

async function said() {
  const links: string[] = [];
  const app = createSSRApp({
    render: () => h(Notice, { list: OPEN_AFTER_RETURNS, currency: 'VND' }),
  });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      links.push((props.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = await renderToString(app);
  const text = html
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { html, text, links };
}

test('358: each receipt with its amount and which way, the step once', async (t) => {
  const { html, text, links } = await said();
  t.deepEqual(links, ['PREC-1004', 'PREC-1009']);
  const [shown, folded] = html.split('<details');
  const lines = (part: string) => (part.match(/<li/g) ?? []).length;
  t.deepEqual([lines(shown), lines(folded)], [2, 2], 'a line each');
  t.notOk(/<details[^>]*\sopen/.test(html), 'the details are folded');
  t.ok(
    /too little by \D*20,000\D.*too much by \D*33,333\D.*Ask your accountant.*Details for your accountant.*PREC-1004: debit 632\D.*20,000\D.*PREC-1009: debit 3389\D.*credit 632\D.*33,333\D/.test(
      text
    ),
    text
  );
  t.notOk(/debit \d|remark/i.test(shown), 'no entry before them');
  t.equal((html.match(/open-after-returns-step/g) ?? []).length, 1);
  t.notOk(/VAT|discount/i.test(text), 'neither has a part in it');
  for (const lang of ['vi', 'pl', 'en'] as const) {
    setLang(lang);
    const other = (await said()).text;
    t.notOk(other.includes('close.openAfter') || /[{}]/.test(other), other);
  }
});

test('358: a month with such a receipt is no all clear', (t) => {
  const check = {
    openAfterReturns: OPEN_AFTER_RETURNS,
  } as unknown as PeriodCloseCheck;
  t.ok(readFirst(check), 'Month end and Home: read this first');
  forgetCompiled();
  t.end();
});
