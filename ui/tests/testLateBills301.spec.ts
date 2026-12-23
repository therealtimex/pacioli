/**
 * Issue 301: what month end, 03/TNDN and the bill's own page say about a bill
 * whose part is in another year's costs. Rendered on the server; the bills
 * are the gallery's, made up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { LATE_OPEN, LATE_WAITING } from '../gallery/sample/lateBills';
import { wordsIn } from '../src/lib/household';
import { SETTLEMENT_NOTES } from '../src/lib/householdReturns';
import { translate } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { loadSfc } from './sfc';

const LateBillsNotice = loadSfc(
  path.resolve(__dirname, '../src/components/LateBillsNotice.vue')
) as DefineComponent;

/** Its words, and the documents it links as `schema/name`. */
async function shown(props: Record<string, unknown>) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(LateBillsNotice, props) });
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
    .replace(/<\/(li|p|h\d)>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '');
  return { links, text, items: (html.match(/<li/g) ?? []).length };
}

test('issue 301: a list names each bill and its entries, as links', async (t) => {
  const { links, text, items } = await shown({
    bills: [LATE_OPEN, LATE_WAITING],
    count: 7,
  });
  t.equal(items, 2);
  t.deepEqual(links, [
    'PurchaseInvoice/PINV-1042',
    'PurchaseInvoice/PINV-1043',
    'JournalEntry/JV-1007',
    'JournalEntry/JV-1008',
  ]);
  t.ok(
    text.includes(wordsIn(LATE_OPEN.words, 'en')),
    "the server's words, whole"
  );
  t.ok(text.includes(wordsIn(LATE_WAITING.words, 'en')));
  t.ok(/costs: 7\./.test(text), 'the count of all of them, not of the list');
});

test("issue 301: on the bill's own page: no title, no link to itself", async (t) => {
  const { links, text } = await shown({ bills: [LATE_WAITING], own: true });
  t.deepEqual(links, ['JournalEntry/JV-1007', 'JournalEntry/JV-1008']);
  t.notOk(/wrong year/.test(text));
});

test('issue 301: a household sees its note above the figures', (t) => {
  t.ok((SETTLEMENT_NOTES.above as readonly string[]).includes('lateBills'));
  for (const l of LANGUAGES)
    t.ok(
      translate(l.code, 'lateBills.title', { count: '2' }).includes('2'),
      `title in ${l.code}`
    );
  t.end();
});
