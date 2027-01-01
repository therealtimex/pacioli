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
  MADE_STAYS,
  OFF_AFTER_CANCEL,
  OTHERS_TITLE,
  REST_STAYS,
  USED_STAYS,
  WORTH_OUTSIDE,
  wrongWayWords,
} from '../../agent-tools/restStaysWords';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc, mountPage } from './sfc';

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
              words: REST_STAYS.amounts,
            },
          }),
      })
    );
  const two = await show(2);
  t.equal((two.match(/<li/g) ?? []).length, 2);
  t.ok(two.includes('Tea') && two.includes('Rice'));
  t.equal((two.match(/<p class="mt-2"/g) ?? []).length, 2);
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
  const check = { restStays: { lines: [], words: REST_STAYS.amounts } };
  t.ok(readFirst(check as unknown as PeriodCloseCheck));
  const other = { worthOutside: { lines: [], words: WORTH_OUTSIDE } };
  t.ok(readFirst(other as unknown as PeriodCloseCheck));
  const back = {
    returnsWrongWay: { lines: [], words: wrongWayWords('exact', false) },
  };
  t.ok(readFirst(back as unknown as PeriodCloseCheck), 'issue 451');
  const made = { madeStays: { lines: [], words: MADE_STAYS.stop } };
  t.ok(readFirst(made as unknown as PeriodCloseCheck), 'issue 480');
  const off = { offAfterCancel: { lines: [], words: OFF_AFTER_CANCEL.known } };
  t.ok(readFirst(off as unknown as PeriodCloseCheck), 'issue 467');
  const notes = {
    notesAfterCancel: { lines: [], words: OFF_AFTER_CANCEL.known },
  };
  t.ok(readFirst(notes as unknown as PeriodCloseCheck), 'issue 488');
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

test('issue 440: what to do stays in sight, the rest is one press away', async (t) => {
  const show = (when: 'asked' | 'cancelled', folds?: boolean) =>
    renderToString(
      createSSRApp({
        render: () =>
          h(Rests, {
            ...{
              rests: { lines: [line('6422')], words: USED_STAYS.amounts[when] },
            },
            folds,
          }),
      })
    );
  for (const [when, todo] of [
    ['asked', /Ask your accountant before cancelling/],
    ['cancelled', /ask your accountant before closing the year/],
  ] as const) {
    const [seen, folded = ''] = (await show(when, true)).split('<details');
    t.ok(seen.includes('6422') && todo.test(seen), `${when}: account, action`);
    t.equal(
      (seen.match(/<p class="mt-2"/g) ?? []).length,
      1,
      'one paragraph in sight'
    );
    t.equal(
      (folded.match(/<p class="mt-2"/g) ?? []).length,
      2,
      'and two folded'
    );
    t.match(folded, /Pacioli recorded a cost difference/, 'why');
    t.match(folded, /several prices/);
    t.notOk(/^[^>]* open/.test(folded), 'shut at first');
    const all = await show(when);
    t.notOk(all.includes('<details'), 'others don’t fold');
    t.equal((all.match(/<p class="mt-2"/g) ?? []).length, 3);
  }
  for (const words of [...Object.values(USED_STAYS), REST_STAYS.others].flatMap(
    (w) => Object.values(w)
  ))
    for (const lang of ['en', 'vi', 'pl'] as const)
      t.equal(words[lang].split('\n').length, 3, lang);
  t.end();
});

test('issue 440: a title of its own from the server', async (t) => {
  const show = (title?: string, own = true) =>
    renderToString(
      createSSRApp({
        render: () =>
          h(Rests, {
            rests: {
              lines: [line('Tea')],
              words: REST_STAYS.others.asked,
              ...(own ? { title: OTHERS_TITLE } : {}),
            },
            title,
          }),
      })
    );
  t.ok((await show()).includes(OTHERS_TITLE.en), 'only other sales');
  const page = await show('The page’s');
  t.ok(page.includes('The page’s'), 'the page’s goes first');
  t.notOk(page.includes(OTHERS_TITLE.en));
  const usual = await show(undefined, false);
  t.ok(usual.includes('The cost of goods sold can be off'), 'else the usual');
  t.end();
});

test('issue 440: on paper it stands open, and shuts again after', async (t) => {
  const g = globalThis as unknown as { window?: object };
  const was = g.window;
  const on = new Map<string, () => void>();
  g.window = {
    ...(was ?? {}),
    addEventListener: (k: string, f: () => void) => void on.set(k, f),
    removeEventListener: (k: string) => void on.delete(k),
  };
  try {
    const page = await mountPage(
      path.resolve(__dirname, '../src/components/RestStaysNotice.vue'),
      {
        props: {
          rests: { lines: [line('6422')], words: USED_STAYS.amounts.asked },
          folds: true,
        },
      }
    );
    const fold = page.one('rest-stays-more') as unknown as { open?: boolean };
    on.get('beforeprint')!();
    t.equal(fold.open, true, 'open');
    on.get('afterprint')!();
    t.equal(fold.open, false, 'shut');
    fold.open = true;
    on.get('beforeprint')!();
    on.get('afterprint')!();
    t.equal(fold.open, true, 'one the reader opened stays open');
    page.unmount();
    t.equal(on.size, 0, 'nothing left listening');
  } finally {
    if (was === undefined) delete g.window;
    else g.window = was;
  }
  t.end();
});
