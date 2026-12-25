/**
 * Issue 298: the note on a foreign contractor's bill with a VAT template,
 * rendered on the server: the server's words, in the session's language, and
 * in a batch the bill it is about.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { session } from '../src/lib/session';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/ContractorVatNotice.vue')
) as DefineComponent;

async function shown(notes: unknown[]) {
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
    .replace(/<[^>]+>/g, '')
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { links, text };
}
const note = {
  party: 'Alpha',
  mayCharge: false,
  isReturn: false,
  lines: [{ line: 1, tax: 'VAT-10-IN' }],
  words: { en: 'Alpha is a foreign contractor.', vi: 'vi', pl: 'pl' },
};

test('issue 298: the words with a title, and nothing without a note', async (t) => {
  const { links, text } = await shown([note]);
  t.deepEqual(links, []);
  t.ok(text.includes(note.words.en) && text.includes('foreign'), text);
  t.equal((await shown([])).text.trim(), '');
  const before = session.lang;
  for (const lang of ['vi', 'pl'] as const) {
    session.lang = lang;
    const words = { en: 'in English', vi: 'bằng tiếng Việt', pl: 'po polsku' };
    const own = (await shown([{ ...note, words }])).text;
    t.ok(own.includes(words[lang]) && !own.includes(words.en), own);
  }
  session.lang = before;
});

test('issue 298: in a batch, the bill comes first, as a link', async (t) => {
  const { links, text } = await shown([
    { ...note, schemaName: 'PurchaseInvoice', name: 'PINV-1007' },
  ]);
  t.deepEqual(links, ['PurchaseInvoice/PINV-1007']);
  t.ok(text.includes(`PINV-1007. ${note.words.en}`), text);
});

test('issue 298: on the draft, its approval and the batch', (t) => {
  for (const [page, has] of [
    ['DocumentPage', "state === 'draft' && contractorVat"],
    ['ApprovalDetail', 'approval.contractorVat'],
    ['BatchDetail', 'batch.contractorVats?.length'],
  ]) {
    const text = fs.readFileSync(
      path.resolve(__dirname, `../src/pages/${page}.vue`),
      'utf8'
    );
    t.ok(text.includes(`<ContractorVatNotice\n`) && text.includes(has), page);
  }
  t.end();
});

test('issue 298: above the decision, a jump to the notice', (t) => {
  for (const [page, text] of [
    ['ApprovalDetail', "t('contractorVat.above')"],
    ['BatchDetail', "t('contractorVat.aboveBatch'"],
  ]) {
    const source = fs.readFileSync(
      path.resolve(__dirname, `../src/pages/${page}.vue`),
      'utf8'
    );
    const at = source.indexOf(text);
    t.ok(at > 0 && at < source.indexOf('<DecidePanel'), page);
    const from = source.lastIndexOf('<NoticeAbove', at);
    const box = source.slice(from, source.indexOf('/>', at));
    t.ok(/!(approval|batch)\.decision/.test(box), `${page}: not once decided`);
    t.ok(box.includes('!reader'), `${page}: not for a viewer`);
    if (page === 'BatchDetail')
      t.ok(box.includes('!superseded'), 'nor on a batch that was replaced');
    t.ok(box.includes('target="contractor-vat-heading"'), `${page}: the jump`);
  }
  const notice = fs.readFileSync(
    path.resolve(__dirname, '../src/components/ContractorVatNotice.vue'),
    'utf8'
  );
  t.ok(notice.includes('tabindex="-1" data-test="contractor-vat-heading"'));
  t.end();
});
