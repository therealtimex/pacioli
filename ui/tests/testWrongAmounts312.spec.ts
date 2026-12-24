/**
 * What month end and 03/TNDN say about goods whose bill is in the wrong place
 * in the books. Rendered on the server; the documents are the gallery's, made
 * up.
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import {
  WRONG_CANT_TELL,
  WRONG_CORRECTED,
  WRONG_DONE,
  WRONG_LIST,
  WRONG_OPEN,
} from '../gallery/sample/wrongAmounts';
import { wordsIn } from '../src/lib/household';
import { SETTLEMENT_NOTES } from '../src/lib/householdReturns';
import { translate } from '../src/lib/i18n';
import type { WrongAmountList } from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, loadSfc, mountPage, settle, textOf } from './sfc';

const WrongAmountsNotice = loadSfc(
  path.resolve(__dirname, '../src/components/WrongAmountsNotice.vue')
) as DefineComponent;

async function shown(list: WrongAmountList) {
  const links: string[] = [];
  const app = createSSRApp({ render: () => h(WrongAmountsNotice, { list }) });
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
    .replace(/<[^>]+>/g, '')
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '');
  return { links, text, items: (html.match(/<li/g) ?? []).length, html };
}

test('wrong amounts: each line in the server’s words, its documents as links', async (t) => {
  const { links, text, items, html } = await shown(WRONG_LIST);
  t.equal(items, 3, 'the corrected one is no item of the list');
  t.ok(text.includes(wordsIn(WRONG_OPEN.words, 'en')));
  t.ok(text.includes(wordsIn(WRONG_CANT_TELL.words, 'en')));
  t.ok(text.includes(wordsIn(WRONG_CORRECTED.words, 'en')));
  t.equal(
    (html.match(/<p[ >]/g) ?? []).length >= WRONG_LIST.steps.length,
    true
  );
  for (const s of WRONG_LIST.steps)
    t.ok(text.includes(wordsIn(s, 'en')), 'what to do, a paragraph each');
  t.deepEqual(links, [
    'PurchaseReceipt/PREC-1012',
    'PurchaseInvoice/PINV-1031',
    // #357: again, beside the amount on 3389
    'PurchaseReceipt/PREC-1012',
    // issue 366: the entry that may be the correction, first
    'JournalEntry/JV-1004',
    'PurchaseReceipt/PREC-1005',
    'PurchaseReceipt/PREC-1005',
    'JournalEntry/JV-1004',
    'PurchaseReceipt/PREC-1005',
    'PurchaseInvoice/PINV-1022',
    'PurchaseReceipt/PREC-1005',
    'PurchaseReceipt/PREC-1015',
    'PurchaseInvoice/PINV-1036',
    'PurchaseReceipt/PREC-1018',
    'PurchaseInvoice/PINV-1040',
    'PurchaseReceipt/PREC-1009',
    'PurchaseInvoice/PINV-1027',
    'JournalEntry/JV-1011',
  ]);
  t.ok(/can't check: 3\./.test(text), 'the count without the corrected one');
  t.ok(html.includes('data-level="note"'));
});

test('wrong amounts: all corrected, a plain line and no warning', async (t) => {
  const { text, items, html } = await shown(WRONG_DONE);
  t.equal(items, 0);
  t.notOk(html.includes('data-level="attention"'));
  t.ok(text.includes(wordsIn(WRONG_CORRECTED.words, 'en')));
  t.notOk(/Ask your accountant/.test(text));
});

test('wrong amounts: a household sees its note above the figures', (t) => {
  t.ok((SETTLEMENT_NOTES.above as readonly string[]).includes('wrongAmounts'));
  for (const l of LANGUAGES)
    t.ok(
      translate(l.code, 'wrongAmounts.title', { count: '2' }).includes('2'),
      `title in ${l.code}`
    );
  t.end();
});

test('wrong amounts: Month end is no all clear above them', async (t) => {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { session } =
    require('../src/lib/session') as typeof import('../src/lib/session');
  const saved = { ...session };
  forgetCompiled();
  const check = {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    currency: 'VND',
    ready: true,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-11-30', lastChange: null, periodLocked: false },
    yearEnd: null,
  };
  const line = async (lang: 'en' | 'vi' | 'pl', list?: WrongAmountList) => {
    Object.assign(session, {
      role: 'approver',
      credential: 'owner',
      name: 'Owner A (sample)',
      lang,
      companyView: null,
    });
    const m = await mountPage(
      path.resolve(__dirname, '../src/pages/MonthEnd.vue'),
      {
        route: '/month-end?from=2026-12-01&to=2026-12-31',
        mocks: {
          'lib/build': { checkBuild: async () => undefined },
          'lib/useApi': {
            api: {
              view: async () => ({
                periodClose: { ...check, ...(list && { wrongAmounts: list }) },
              }),
              periodLock: async () => ({
                periodLock: {
                  lockDate: '2026-11-30',
                  lastChange: null,
                  history: [],
                },
              }),
            },
            token: () => 'synthetic-token',
            handleError: (e: unknown) => (e as Error).message,
          },
        },
      }
    );
    try {
      await settle(8);
      if (list?.count)
        t.ok(m.before('check-ready', 'wrong-amounts'), 'the notice is below');
      return textOf(m.one('check-ready')!).replace(/\s+/g, ' ').trim();
    } finally {
      m.unmount();
    }
  };
  const start = (lang: 'en' | 'vi' | 'pl', key: string) =>
    translate(lang, key, { from: '\u0000', to: '' }).split('\u0000')[0];
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      const named = await line(lang, WRONG_LIST);
      t.ok(named.startsWith(start(lang, 'close.readyReview')), named);
      for (const none of [undefined, WRONG_DONE]) {
        const said = await line(lang, none);
        t.ok(said.startsWith(start(lang, 'close.ready')), said);
      }
    }
  } finally {
    Object.assign(session, saved);
    forgetCompiled();
  }
});
