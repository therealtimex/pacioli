/**
 * Issue 258: the note on a sale that may bill a recurring sale's period twice,
 * rendered on the server: the server's words whole, the other sale as a link,
 * and in a batch the sale it is about.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import type { BilledTwice } from '../src/lib/view';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/BilledTwiceNotice.vue')
) as DefineComponent;

async function shown(notes: BilledTwice[]) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { notes }) });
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
  const text = (await renderToString(app))
    .replace(/<!--.*?-->/g, '')
    .replace(/<\/p>/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { links, text };
}
const words =
  'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1003 of 2027-01-05 has Thuê bàn too (already posted).';
const note: BilledTwice = {
  recurring: true,
  others: [
    {
      name: 'SINV-1003',
      date: '2027-01-05',
      posted: true,
      period: '2027-01-01',
      items: ['Thuê bàn'],
    },
  ],
  words: { en: words, vi: 'vi', pl: 'pl' },
};

test('billed twice: the words whole, the other sale as a link', async (t) => {
  const { links, text } = await shown([note]);
  t.equal(text, words);
  t.deepEqual(links, ['SalesInvoice/SINV-1003']);
});

test('billed twice: in a batch, the sale it is about comes first', async (t) => {
  const { links, text } = await shown([
    { ...note, schemaName: 'SalesInvoice', name: 'SINV-1010' },
  ]);
  t.deepEqual(links, ['SalesInvoice/SINV-1010', 'SalesInvoice/SINV-1003']);
  t.equal(
    text,
    `SINV-1010. ${words} Reject sends the whole batch back. Your agent can then ask again without that sale.`
  );
  t.equal((await shown([])).text, '', 'nothing: no notice');
});
