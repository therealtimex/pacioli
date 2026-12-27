/**
 * Issue 326: the note on a stock document dated before a bill that was
 * entered earlier, rendered on the server: the server's words whole, in the
 * reader's language, with the bill and a batch's documents as links.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { billsAbove, titleKey } from '../src/lib/beforeItsBill';
import { t as words } from '../src/lib/session';
import type { BeforeItsBill } from '../src/lib/view';
import { allNodes, loadSfc, mountPage, settle, textOf } from './sfc';

const src = path.resolve(__dirname, '../src');
const NOTICE = path.join(src, 'components/BeforeItsBillNotice.vue');
const Notice = loadSfc(NOTICE) as DefineComponent;

async function shown(bills: unknown[]) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(Notice, { bills }) });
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
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ');
  return { links, text };
}
const row = {
  bill: 'PINV-1001',
  billDate: '2026-12-14',
  date: '2026-12-06',
  amount: '40000',
  accounts: [],
  noneLeft: false,
  words: {
    en: 'Dated before bill PINV-1001 of 14 Dec 2026.',
    vi: 'vi',
    pl: 'pl',
  },
};

test('issue 326: the words whole, with the bill as a link', async (t) => {
  const { links, text } = await shown([row]);
  t.deepEqual(links, ['PurchaseInvoice/PINV-1001']);
  t.ok(text.includes(row.words.en), text);
  t.ok(text.includes('Dated before a bill that was entered earlier'));
});

test('issue 326: in a batch, five documents by name, and how many more', async (t) => {
  const documents = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    schemaName: 'Shipment',
    name: `SHPM-100${n}`,
  }));
  const { links, text } = await shown([{ ...row, documents }]);
  t.equal(links.filter((l) => l.startsWith('Shipment/')).length, 5);
  t.ok(text.includes('and 2 more'), text);
  t.equal((await shown([])).text.trim(), '', 'nothing to say, nothing there');
});

test('issue 326: "and 2 more" opens the rest, in its own row only', async (t) => {
  const documents = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    schemaName: 'Shipment',
    name: `SHPM-100${n}`,
  }));
  const p = await mountPage(NOTICE, {
    props: {
      bills: [
        { ...row, documents },
        { ...row, documents },
      ],
    },
  });
  const more = () =>
    allNodes(p.root).filter(
      (n) => n.props['data-test'] === 'before-its-bill-more'
    );
  const last = () => textOf(p.root).split('SHPM-1007').length - 1;
  t.deepEqual([more().length, last()], [2, 0]);
  (more()[1].props.onClick as () => void)();
  await settle();
  t.deepEqual([more().length, last()], [1, 1], 'the second row is whole');
  p.unmount();
});

test('issue 326: the sentence above the decision names the bills', (t) => {
  const of = (...names: string[]) =>
    billsAbove(
      names.map((bill) => ({ bill } as BeforeItsBill)),
      words
    );
  t.equal(
    of('PINV-1', 'PINV-1'),
    'If you post this, goods from a supplier’s bill can have a wrong cost: PINV-1.'
  );
  t.ok(
    of('A', 'B', 'C', 'D', 'E', 'F', 'G').endsWith('A, B, C, D, E and 2 more.')
  );
  t.end();
});

test('issue 333: a draft dated after its bill has its own title', async (t) => {
  const passed = { ...row, passed: true } as BeforeItsBill;
  const its = 'Dated before goods that were entered earlier';
  t.ok((await shown([passed])).text.includes(its));
  t.notOk((await shown([passed, row])).text.includes(its), 'both: the first');
  t.equal(words(titleKey([passed])), its);
  t.end();
});

test('issue 326: directly above the decision, on the approval and the batch', (t) => {
  for (const page of ['ApprovalDetail', 'BatchDetail']) {
    const text = fs.readFileSync(path.join(src, `pages/${page}.vue`), 'utf8');
    const [above, decide] = ['<NoticeAbove', '<DecidePanel'].map((x) =>
      text.indexOf(x)
    );
    t.ok(above > 0 && above < decide, `${page}: before the decision`);
    t.notOk(text.slice(above, decide).includes('<AfterDecision'), page);
    t.ok(
      text.slice(above, decide).includes('target="before-its-bill-heading"')
    );
  }
  t.end();
});
