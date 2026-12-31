/**
 * Issue 440: how the page says that an amount can stay on the cost of goods
 * sold. Rendered on the server; made-up goods.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  OFF_AFTER_CANCEL,
  REST_STAYS,
  WORTH_OUTSIDE,
  wrongWayWords,
} from '../../agent-tools/restStaysWords';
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

test('issue 451: the two ways are one list, in each language', async (t) => {
  for (const way of ['exact', 'unsure'] as const) {
    const html = await renderToString(
      createSSRApp({
        render: () =>
          h(Rests, {
            rests: { lines: [line('SHPM-1')], words: wrongWayWords(way, true) },
          }),
      })
    );
    const list = /<ol[^>]*>(.*?)<\/ol>/s.exec(html)?.[1] ?? '';
    t.equal((list.match(/<li/g) ?? []).length, way === 'exact' ? 2 : 0, way);
    t.notOk(html.includes('{several}'));
    t.equal(html.includes('There are several'), way === 'exact');
    t.notOk(/>\s*1\. /.test(html), 'the list counts them, not the words');
  }
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      wrongWayWords('exact', true)[lang].match(/^\d\. /gm),
      ['1. ', '2. '],
      `${lang}: both ways`
    );
  t.end();
});

test('issue 440: Month end asks to read it first', (t) => {
  const check = { restStays: { lines: [], words: REST_STAYS } };
  t.ok(readFirst(check as unknown as PeriodCloseCheck));
  const other = { worthOutside: { lines: [], words: WORTH_OUTSIDE } };
  t.ok(readFirst(other as unknown as PeriodCloseCheck));
  const back = {
    returnsWrongWay: { lines: [], words: wrongWayWords('exact', false) },
  };
  t.ok(readFirst(back as unknown as PeriodCloseCheck), 'issue 451');
  const off = { offAfterCancel: { lines: [], words: OFF_AFTER_CANCEL.known } };
  t.ok(readFirst(off as unknown as PeriodCloseCheck), 'issue 467');
  for (const key of ['vatCutShippedLater', 'fuelShippedLater'])
    t.ok(
      readFirst({
        [key]: { lines: [], words: {} },
      } as unknown as PeriodCloseCheck),
      'issues 258 and 462'
    );
  t.notOk(readFirst({} as PeriodCloseCheck));
  t.end();
});
