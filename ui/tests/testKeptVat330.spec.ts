/**
 * Issue 330: the note on a bill entered again after a sale kept the cancelled
 * one's VAT, rendered on the server: the server's words whole, with both
 * documents as links, and in a batch the bill it is about.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { allNodes, loadSfc, mountPage, settle, textOf } from './sfc';

const NOTICE = path.resolve(__dirname, '../src/components/KeptVatNotice.vue');
const Notice = loadSfc(NOTICE) as DefineComponent;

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
  bills: ['PINV-1001'],
  documents: [{ schemaName: 'Shipment', name: 'SHPM-1001' }],
  amount: '40000',
  unknown: false,
  words: {
    en: 'Bill PINV-1001 was cancelled, but SHPM-1001 kept its VAT.',
    vi: 'vi',
    pl: 'pl',
  },
};

test('issue 330: the words whole, with both documents as links', async (t) => {
  const { links, text } = await shown([note]);
  t.deepEqual(links, ['PurchaseInvoice/PINV-1001', 'Shipment/SHPM-1001']);
  t.ok(text.includes(note.words.en), text);
  // A plain fact has no title; one that needs the accountant has.
  t.notOk(text.includes('VAT of a cancelled bill'));
  t.ok(
    (await shown([{ ...note, amount: null, unknown: true }])).text.includes(
      'VAT of a cancelled bill'
    )
  );
});

test('issue 330: in a batch, the bill it is about comes first', async (t) => {
  const { links, text } = await shown([
    { ...note, schemaName: 'PurchaseInvoice', name: 'PINV-1007' },
  ]);
  t.equal(links[0], 'PurchaseInvoice/PINV-1007');
  t.ok(text.includes(`PINV-1007. ${note.words.en}`), text);
});

test('issue 330: nothing without a note', async (t) => {
  t.equal((await shown([])).text.trim(), '');
});

test('issue 330: above the decision only when VAT can count twice', (t) => {
  for (const page of ['ApprovalDetail', 'BatchDetail']) {
    const text = fs.readFileSync(
      path.resolve(__dirname, `../src/pages/${page}.vue`),
      'utf8'
    );
    const at = text.indexOf("t('keptVat.above')");
    t.ok(at > 0 && at < text.indexOf('<DecidePanel'), page);
    const box = text.slice(text.lastIndexOf('<NoticeAbove', at), at);
    t.ok(/keptVat[^"]*unknown/.test(box), `${page}: not for a plain fact`);
  }
  t.end();
});

test('issue 330: "and 2 more" opens the documents the words leave out', async (t) => {
  const documents = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    schemaName: 'Shipment',
    name: `SHPM-100${n}`,
  }));
  const p = await mountPage(NOTICE, {
    props: { notes: [{ ...note, documents, unknown: true }, note] },
  });
  const more = () =>
    allNodes(p.root).filter((n) => n.props['data-test'] === 'kept-vat-more');
  t.deepEqual(
    more().map((n) => textOf(n).trim()),
    ['and 2 more']
  );
  t.notOk(textOf(p.root).includes('SHPM-1006'));
  (more()[0].props.onClick as () => void)();
  await settle();
  t.equal(more().length, 0);
  t.ok(/SHPM-1006,\s*.*SHPM-1007/.test(textOf(p.root)), textOf(p.root));
  p.unmount();
});
