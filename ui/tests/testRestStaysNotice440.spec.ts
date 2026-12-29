/**
 * Issue 440: how the page says that an amount can stay on the cost of goods
 * sold. Rendered on the server; made-up goods.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { REST_STAYS, WORTH_OUTSIDE } from '../../agent-tools/restStaysWords';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

const Rests = loadSfc(
  path.resolve(__dirname, '../src/components/RestStaysNotice.vue')
) as DefineComponent;
const line = (s: string) => ({ en: s, vi: s, pl: s });

test('issue 440: the lines, how many more, and what to do', async (t) => {
  const LINES = ['Tea', 'Rice', 'Salt', 'Oil', 'Jam', 'Nuts', 'Figs'];
  const show = (count: number) =>
    renderToString(
      createSSRApp({
        render: () =>
          h(Rests, {
            rests: {
              lines: LINES.slice(0, count).map(line),
              words: REST_STAYS,
            },
          }),
      })
    );
  const two = await show(2);
  t.equal((two.match(/<li/g) ?? []).length, 2);
  t.ok(two.includes('Tea') && two.includes('Rice'));
  t.equal((two.match(/by at most|once the goods/g) ?? []).length, 2);
  const seven = await show(7);
  t.equal((seven.match(/<li/g) ?? []).length, 5);
  t.ok(seven.includes('data-test="show-all"'), 'the others: one press away');
  t.end();
});

test('issue 443: a notice of its own, with its own title', async (t) => {
  const html = await renderToString(
    createSSRApp({
      render: () =>
        h(Rests, {
          rests: { lines: [line('Rice')], words: WORTH_OUTSIDE },
          title: 'Another title',
          'data-test': 'worth-outside',
        }),
    })
  );
  t.ok(html.includes('Another title') && html.includes('Rice'));
  t.ok(html.includes('Cancel nothing'));
  t.ok(html.includes('data-test="worth-outside"'));
  t.notOk(html.includes('data-test="rest-stays"'));
  t.end();
});

test('issue 440: Month end asks to read it first', (t) => {
  const check = { restStays: { lines: [], words: REST_STAYS } };
  t.ok(readFirst(check as unknown as PeriodCloseCheck));
  const other = { worthOutside: { lines: [], words: WORTH_OUTSIDE } };
  t.ok(readFirst(other as unknown as PeriodCloseCheck));
  t.notOk(readFirst({} as PeriodCloseCheck));
  t.end();
});
