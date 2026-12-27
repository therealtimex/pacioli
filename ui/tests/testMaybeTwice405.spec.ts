/**
 * Issue 405: the note on goods that may be invoiced or shipped twice, rendered
 * on the server: the server's words whole, the other document as a link, in a
 * batch the draft it is about without what to do on it alone, and the rest
 * folded.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { dayInWords } from '../src/lib/format';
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
const fact =
  'Invoice SINV-1003 of 24 Dec 2026 to the same customer has Ghế gỗ too, and isn’t linked to any shipment.';
const words = `${fact} If it is for these goods, don’t approve this one.`;
const AGAIN =
  'A customer may buy the same again. If none of the documents named here is for the goods of this one, this note is no reason to reject it.';
const note: MaybeTwice = {
  of: 'SalesInvoice',
  count: 1,
  documents: [
    {
      name: 'SINV-1003',
      date: '2026-12-24',
      items: ['Ghế gỗ'],
      words: { en: words, vi: 'vi', pl: 'pl' },
      fact: { en: fact, vi: 'vi', pl: 'pl' },
    },
  ],
};

test('maybe twice: the words whole, the other invoice as a link', async (t) => {
  t.deepEqual(await shown([note]), {
    links: ['SalesInvoice/SINV-1003'],
    text: `${TITLE} ${words} ${AGAIN}`,
  });
  t.deepEqual(await shown([]), { links: [], text: '' });
  t.end();
});

test('maybe twice: in a batch, each draft is named as one; the rest is folded', async (t) => {
  const others = [1, 2].map((n) => ({
    name: `SINV-100${n}`,
    date: `2026-12-0${n}`,
  }));
  const { links, text } = await shown([
    {
      ...note,
      count: 3,
      others,
      schemaName: 'SalesInvoice',
      name: 'SINV-1009',
    },
    { ...note, of: 'Shipment', schemaName: 'Shipment', name: 'SHPM-1011' },
  ]);
  t.deepEqual(links, [
    'SalesInvoice/SINV-1009',
    'SalesInvoice/SINV-1003',
    'Shipment/SHPM-1011',
    'Shipment/SINV-1003',
  ]);
  t.equal(
    text,
    `${TITLE} Compare each draft below with the documents named under it. If one of those is for the goods of that draft, reject the batch and tell your agent which draft it is; it can ask again for the others. A customer may buy the same again: if none is for the goods of these drafts, this note is no reason to reject the batch. In this batch, invoice SINV-1009: ${fact}Show documents (2) In this batch, shipment SHPM-1011: ${fact}`
  );
  t.end();
});

test('maybe twice: the folded ones have their day as the sentences do', (t) => {
  const day = (lang: string) => dayInWords('2026-09-05', lang);
  t.deepEqual(
    [day('en'), day('vi'), day('pl')],
    ['5 Sep 2026', '05/09/2026', '05.09.2026']
  );
  t.end();
});
