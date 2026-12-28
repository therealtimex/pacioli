/**
 * Issue 422: the notice on free goods that a bill leaves out, rendered on the
 * server: the server's words whole, its documents as links, in a batch the
 * document it is about first, at Month end with how many there are; and on
 * every page whose answer can have it.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { readFirst } from '../src/lib/periodClose';
import type { PeriodCloseCheck } from '../src/lib/periodClose';
import { loadSfc } from './sfc';

const SRC = path.resolve(__dirname, '../src');
const Notice = loadSfc(
  path.join(SRC, 'components/FreeGoodsNotice.vue')
) as DefineComponent;

async function shown(notes: unknown[], count?: number) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { notes, count }) });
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
  return { links, text, lines: html.match(/<p[ >]/g)?.length ?? 0 };
}
const note = {
  documents: [{ schemaName: 'PurchaseReceipt', name: 'PREC-1001' }],
  words: {
    en: 'Tea box: 2 units on goods receipt PREC-1001 came free.',
    vi: 'vi',
    pl: 'pl',
  },
};

test('issue 422: the words whole, with their documents as links', async (t) => {
  const { links, text } = await shown([note]);
  t.deepEqual(links, ['PurchaseReceipt/PREC-1001']);
  t.ok(text.includes(note.words.en), text);
  t.ok(text.includes('Free goods that aren’t on the bill'), text);
  t.equal((await shown([])).text.trim(), '', 'nothing without a note');
});

test('issue 422: what to do, and what not to, on lines of their own', async (t) => {
  const en = 'PREC-1001 came free.\nHave your agent enter them.\nNo bill.';
  const { text, lines } = await shown([{ ...note, words: { en } }]);
  t.equal(lines - (await shown([note])).lines, 2, 'two more lines');
  t.ok(text.includes('Have your agent enter them.'), text);
});

test('issue 422: in a batch, the document it is about comes first', async (t) => {
  const { links, text } = await shown([
    { ...note, schemaName: 'PurchaseInvoice', name: 'PINV-1007' },
  ]);
  t.equal(links[0], 'PurchaseInvoice/PINV-1007');
  t.ok(text.includes(`PINV-1007. ${note.words.en}`), text);
});

test('issue 422: at Month end, with how many there are', async (t) => {
  const { text } = await shown([note], 12);
  t.ok(text.includes('goods that came free: 12'), text);
  const check = { freeGoods: { count: 1, bills: [note] } };
  t.ok(readFirst(check as unknown as PeriodCloseCheck), 'and it is read first');
});

test('issue 422: on every page whose answer can have it', (t) => {
  for (const [page, words] of [
    ['ApprovalDetail', '[approval.freeGoods]'],
    ['BatchDetail', 'batch.freeGoodsOf'],
    ['DocumentPage', '[freeGoods]'],
    ['MonthEnd', 'freeGoods.bills'],
  ]) {
    const source = fs.readFileSync(
      path.join(SRC, `pages/${page}.vue`),
      'utf-8'
    );
    const [, tag = ''] = /<FreeGoodsNotice([^>]*)>/.exec(source) ?? [];
    t.ok(tag.includes(words), page);
  }
  t.end();
});
