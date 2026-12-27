/**
 * Issue 405: the note on goods that may be invoiced or shipped twice, rendered
 * on the server: the server's words whole, the other document as a link, in a
 * batch the document it is about, and how many more there are.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { MaybeTwice } from '../src/lib/view';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/MaybeTwiceNotice.vue')
) as DefineComponent;

async function shown(notes: MaybeTwice[]) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { notes }) });
  app.component('RouterLink', {
    props: ['to'],
    setup(props: Record<string, unknown>, { slots }) {
      const { params } = props.to as {
        params: { schemaName?: string; name?: string; id?: string };
      };
      links.push(params.id ?? `${params.schemaName!}/${params.name!}`);
      return () => h('a', slots.default?.());
    },
  });
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<p\b/g, ' $&')
    .replace(/<[^>]+>/g, '')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { links, text };
}
const TITLE = 'These goods may have been entered already';
const words =
  'Invoice SINV-1003 of 24/12/2026 to the same customer has Ghế gỗ too, and isn’t linked to any shipment.';
const note: MaybeTwice = {
  of: 'SalesInvoice',
  count: 1,
  documents: [
    {
      name: 'SINV-1003',
      date: '2026-12-24',
      items: ['Ghế gỗ'],
      words: { en: words, vi: 'vi', pl: 'pl' },
    },
  ],
};

test('maybe twice: the words whole, the other invoice as a link', async (t) => {
  t.deepEqual(await shown([note]), {
    links: ['SalesInvoice/SINV-1003'],
    text: `${TITLE} ${words}`,
  });
  t.deepEqual(await shown([]), { links: [], text: '' });
  t.end();
});

test('maybe twice: in a batch, its document first; more than are named', async (t) => {
  const { links, text } = await shown([
    { ...note, count: 7, schemaName: 'SalesInvoice', name: 'SINV-1009' },
  ]);
  t.deepEqual(links, [
    'SalesInvoice/SINV-1009',
    'SalesInvoice/SINV-1003',
    'SalesInvoice/SINV-1009',
  ]);
  t.equal(text, `${TITLE} SINV-1009. ${words} SINV-1009. And 6 more.`);
  t.end();
});
