/**
 * Task small75: the note on a shipment that has its invoice's date, because
 * the agent gave no other: the day as the reader's language writes it, and in
 * a batch each shipment with its own.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { day } from '../src/lib/format';
import { session } from '../src/lib/session';
import type { DatedAsInvoice } from '../src/lib/view';
import { loadSfc } from './sfc';

const Notice = loadSfc(
  path.resolve(__dirname, '../src/components/DatedAsInvoiceNote.vue')
) as DefineComponent;

async function shown(notes: DatedAsInvoice[]) {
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

const WORDS = {
  en: [
    'the day of invoice SINV-1003, because your agent gave no other day',
    'tell your agent which shipment it is, and the day',
  ],
  vi: [
    'là ngày của hóa đơn SINV-1003, vì agent không cho biết ngày khác',
    'cho agent biết đó là phiếu nào và ngày nào',
  ],
  pl: [
    'dzień faktury SINV-1003, bo agent nie podał innego dnia',
    'podaj agentowi, o które wydanie chodzi i jaki to dzień',
  ],
} as const;

test('dated as its invoice: the words, the day and the links', async (t) => {
  const before = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      const one = await shown([{ date: '2026-12-10', invoice: 'SINV-1003' }]);
      t.ok(one.text.includes(WORDS[lang][0]), one.text);
      t.ok(one.text.includes(day('2026-12-10')), `${lang}: its day`);
      t.deepEqual(one.links, ['SalesInvoice/SINV-1003']);

      const many = await shown(
        Array.from({ length: 12 }, (_, i) => ({
          name: `SHPM-${1001 + i}`,
          date: i ? '2026-12-12' : '2026-12-10',
          invoice: `SINV-${1001 + i}`,
        }))
      );
      t.ok(many.text.includes(WORDS[lang][1]), many.text);
      t.ok(
        many.text.includes(
          `SHPM-1001 (${day('2026-12-10')}), SHPM-1002 (${day('2026-12-12')})`
        ),
        `${lang}: each with its own day`
      );
      t.deepEqual(
        [many.links.length, many.links[0]],
        [10, 'Shipment/SHPM-1001'],
        `${lang}: the first ten, the shipments themselves`
      );
      t.notOk(many.text.includes('SHPM-1011'), `${lang}: the rest as a count`);
      // English and Vietnamese write a date as it is stored.
      if (lang === 'pl')
        t.ok(
          one.text.includes('10.12.2026') &&
            many.text.includes('SHPM-1001 (10.12.2026)'),
          'pl: 10.12.2026'
        );
    }
    t.deepEqual(await shown([]), { links: [], text: '' });
  } finally {
    session.lang = before;
  }
  t.end();
});
