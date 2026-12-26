/**
 * Issue 258: the note on a sale that may bill a recurring sale's period twice,
 * rendered on the server: the server's words whole, the other sale as a link,
 * and in a batch the sale it is about.
 */
import fs from 'fs';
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
const TITLE = 'A customer may be billed twice';
const words =
  'This may bill Khách Mẫu twice. It is the recurring sale for 2027-01-01, and SINV-1003 of 2027-01-05 (already posted) has Thuê bàn too.';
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
  todo: { en: 'Do this.', vi: 'vi', pl: 'pl' },
};

test('billed twice: the words whole, the other sale as a link', async (t) => {
  const { links, text } = await shown([note]);
  t.equal(text, `${TITLE} ${words} Do this.`);
  t.deepEqual(links, ['SalesInvoice/SINV-1003']);
});

test('billed twice: on a draft, its request is a link', async (t) => {
  const { links, text } = await shown([
    {
      ...note,
      todo: { ...note.todo, en: 'Reject APR-0003 first.' },
      requests: ['APR-0003'],
    },
  ]);
  t.equal(text, `${TITLE} ${words} Reject APR-0003 first.`);
  t.deepEqual(links, ['SalesInvoice/SINV-1003', 'APR-0003']);
});

test('billed twice: a batch, what to do first and once', async (t) => {
  const inBatch = (name: string, more: Partial<BilledTwice> = {}) => ({
    ...note,
    schemaName: 'SalesInvoice',
    name,
    ...more,
  });
  const other = (name: string) => [{ ...note.others[0], name, posted: false }];
  const { links, text } = await shown([
    inBatch('SINV-1010'),
    inBatch('SINV-1012', { others: other('SINV-1011') }),
    inBatch('SINV-1011', { recurring: false, others: other('SINV-1012') }),
  ]);
  t.equal(
    text,
    `${TITLE} Do this. SINV-1010. ${words} SINV-1012. ${words}`,
    'two drafts that name each other: one line'
  );
  t.deepEqual(links.slice(0, 2), [
    'SalesInvoice/SINV-1010',
    'SalesInvoice/SINV-1003',
  ]);
  const alone = await shown([
    inBatch('SINV-1011', { recurring: false, others: other('SINV-1012') }),
  ]);
  t.equal(
    alone.text,
    `${TITLE} Do this. SINV-1011. ${words}`,
    'its other is not here'
  );
  t.equal((await shown([])).text, '', 'nothing: no notice');
});

test('billed twice: said again at the decision, with a way to it', (t) => {
  for (const page of ['ApprovalDetail', 'BatchDetail']) {
    const src = fs.readFileSync(
      path.resolve(__dirname, `../src/pages/${page}.vue`),
      'utf8'
    );
    t.match(
      src,
      /<NoticeAbove\s+v-if="[^"]*!reader &&[^"]*billedTwices?[^"]*"\s+:title="t\('billedTwice\.title'\)"\s+:text="t\('billedTwice\.above'\)"\s+target="billed-twice-heading"/,
      page
    );
  }
  t.end();
});
