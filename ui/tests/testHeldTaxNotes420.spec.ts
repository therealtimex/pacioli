/**
 * Issue 420: what the owner reads above the decision on a payment that moves
 * tax back, or whose tax Pacioli can't tell. Rendered on the server; names and
 * amounts are the gallery's, made up.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  CANT_TELL,
  HELD_TAX_MANY,
  MOVES_BACK,
} from '../gallery/sample/heldTaxNotes';
import { translate } from '../src/lib/i18n';
import { LANGS } from '../src/locales';
import { loadSfc } from './sfc';

const src = (file: string) => path.resolve(__dirname, '../src', file);

async function shown(documents: object[]) {
  const Notice = loadSfc(
    src('components/HeldTaxNotesNotice.vue')
  ) as DefineComponent;
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { documents }) });
  app.component('RouterLink', {
    props: ['to'],
    setup(p: Record<string, unknown>, { slots }) {
      links.push((p.to as { params: { name: string } }).params.name);
      return () => h('a', slots.default?.());
    },
  });
  const html = (await renderToString(app)).replace(/<!--.*?-->/g, '');
  const text = html.replace(/<[^>]+>/g, ' ').replace(/[\u2060\s]+/g, ' ');
  return { links, text };
}

test('420: tax that comes back, and tax nobody can tell', async (t) => {
  const back = await shown([{ heldTaxNotes: MOVES_BACK }]);
  t.ok(back.text.includes('This also moves tax back'), back.text);
  t.ok(
    /166\.65.* from IGST to CGST; 166\.65.* from IGST to SGST/.test(back.text),
    'how much'
  );
  t.ok(
    back.text.includes('Not filed yet: leave both amounts in'),
    'the return'
  );
  t.ok(back.text.includes('cancelled first'), 'an entry without a link');
  t.ok(back.links.includes('SINV-1013'), 'the invoice can be opened');
  t.notOk(back.text.includes('can’t tell'), 'only what there is');

  const unknown = await shown([{ heldTaxNotes: CANT_TELL }]);
  t.ok(unknown.text.includes('can’t tell how much tax'), unknown.text);
  t.deepEqual(unknown.links, ['SINV-1005', 'PAY-1003']);
  t.notOk(unknown.text.includes('moves tax back'));

  const many = await shown(HELD_TAX_MANY);
  t.ok(many.text.includes('JV-1201'), 'a batch names each document');
});

test('420: every sentence in every language', (t) => {
  for (const lang of LANGS)
    for (const key of [
      ...[
        'title',
        'line',
        'next',
        'filed',
        'without',
        'notFiled',
        'corrected',
      ].map((k) => `back.${k}`),
      ...['title', 'line', 'next'].map((k) => `unknown.${k}`),
    ]) {
      const words = translate(lang, `heldTaxNotes.${key}`, {
        invoices: 'A',
        invoice: 'A',
        payments: 'B',
        moves: '1',
        date: 'E',
      });
      t.ok(!words.startsWith('heldTaxNotes') && !words.includes('{'), words);
    }
  t.end();
});

test('420: on the approval, the batch and the draft', (t) => {
  for (const page of ['ApprovalDetail', 'BatchDetail', 'DocumentPage']) {
    const text = fs.readFileSync(src(`pages/${page}.vue`), 'utf8');
    t.ok(text.includes('<HeldTaxNotesNotice'), page);
  }
  t.end();
});
