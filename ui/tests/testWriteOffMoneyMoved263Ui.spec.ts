/**
 * Issue 263 (task wo1): the pages' words for a payment with a write-off.
 * - A request approved while the write-off went in and out of cash: the stop
 *   says what changed and what didn't; any other difference keeps its words.
 * - A batch a unit apart by a payment's rounding, proved by the server: a
 *   plain line and no red stop; not proved, or by another amount: the stop.
 * - The lines under an older period's cash book, tax book and F01-DNN.
 * In en, vi and pl. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { day } from '../src/lib/format';
import { batchBalanceIssue, batchRow } from '../src/lib/view';
import { WRITE_OFF_COST_WORDS } from 'regional/books/vnWriteOffCosts';
import { S12_TIES, S2B_DNSN } from '../gallery/sample/accountingBooks';
import { mountPage, renderSfc, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const LANGS: Lang[] = ['en', 'vi', 'pl'];

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang) {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role: 'approver',
    name: 'Sample Owner',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample-vn',
      name: 'Sample VN (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
}
const text = (html: string) =>
  html
    .replace(/<!--[^>]*-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
const tidy = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();

const payment = (more: object = {}): Any => ({
  schemaName: 'Payment',
  name: 'PAY-9001',
  action: 'submit',
  status: 'approved',
  effectiveStatus: 'stale',
  posting: [
    { account: '1111', party: null, debit: '110000.00', credit: '10000.00' },
    { account: '131', party: 'C', debit: '0.00', credit: '110000.00' },
    { account: '6422', party: null, debit: '10000.00', credit: '0.00' },
  ],
  postingChecked: true,
  posted: null,
  documentStatus: 'Draft',
  current: true,
  postsDifferently: null,
  ...more,
});
const differs = (moved?: object) => ({
  postsDifferently: {
    account: '1111',
    party: null,
    approved: 'Dr 110,000 / Cr 10,000',
    now: 'Dr 100,000',
    ...(moved ? { moved } : {}),
  },
});

test('issue 263: the approval page says the money now moves once', async (t) => {
  const file = path.join(src, 'components/SignedPostingStop.vue');
  const moved = { account: '1111', whole: '110,000', back: '10,000' };
  for (const lang of LANGS) {
    useSession(lang);
    for (const [key, m] of [
      ['movedIn', { ...moved, way: 'in', now: '100,000' }],
      ['movedOut', { ...moved, way: 'out', now: '100,000' }],
      ['movedNone', { ...moved, way: 'in', now: null }],
    ] as [string, Any][]) {
      const html = await renderSfc(file, { approval: payment(differs(m)) });
      t.ok(html.includes('data-test="posts-money-moved"'), `${lang} ${key}`);
      t.ok(
        text(html).includes(
          tidy(
            translate(lang, `signedPosting.${key}`, { ...m, now: m.now ?? '' })
          )
        ),
        `${lang} ${key}: its words`
      );
      t.notOk(/\{\w+\}/.test(text(html)), `${lang} ${key}: every value filled`);
    }
    const other = await renderSfc(file, { approval: payment(differs()) });
    t.ok(
      other.includes('data-test="posts-differently"') &&
        !other.includes('posts-money-moved'),
      `${lang}: another difference keeps its words`
    );
  }
});

test('issue 263: a single approval’s rows a unit apart: one plain line, only when proved', async (t) => {
  const file = path.join(src, 'components/SignedPosting.vue');
  for (const lang of LANGS) {
    useSession(lang);
    const props = (more: object) => ({
      approval: payment({ effectiveStatus: 'pending', ...more }),
      currency: 'VND',
    });
    const html = await renderSfc(
      file,
      props({ roundedApart: { difference: '-1.00' } })
    );
    t.ok(
      text(html).includes(
        tidy(translate(lang, 'signedPosting.roundedApart', { difference: '1' }))
      ),
      `${lang}: said, with no sign`
    );
    t.notOk(
      (await renderSfc(file, props({}))).includes('signed-posting-rounded'),
      `${lang}: nothing when the server didn't say so`
    );
  }
});

const batch = (more: object = {}): Any => ({
  id: 'APB-0901',
  kind: 'batch',
  action: 'submit',
  status: 'pending',
  effectiveStatus: 'pending',
  batchHash: 'a'.repeat(64),
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  requestedBy: 'sample-agent',
  requestReason: 'synthetic',
  requestedAt: '2026-12-21T08:00:00.000Z',
  draftedBy: 'sample-agent',
  decision: null,
  items: [],
  summary: {
    documents: 1,
    bySchema: { Payment: 1 },
    dateRange: { from: '2026-12-15', to: '2026-12-15' },
    accounts: [
      { account: '1111', debit: '1000000.00', credit: '0.00' },
      { account: '131', debit: '0.00', credit: '1000000.00' },
      { account: '6422', debit: '1.00', credit: '0.00' },
    ],
    totals: { debit: '1000001.00', credit: '1000000.00' },
    balanced: false,
    unbalanced: [],
    partial: [],
  },
  ...more,
});

test('issue 263: a batch’s red stop goes only for the whole, proved difference', (t) => {
  const red = (more: object) => [
    batchBalanceIssue(batch(more)) !== null,
    batchRow(batch(more)).flags.includes('flag.unbalanced'),
  ];
  t.deepEqual(red({ roundedApart: { difference: '1.00' } }), [false, false]);
  for (const [what, more] of [
    ['not proved', {}],
    ['a unit more', { roundedApart: { difference: '2.00' } }],
    ['the other way', { roundedApart: { difference: '-1.00' } }],
    ['nothing', { roundedApart: { difference: '0.00' } }],
    ['unreadable', { roundedApart: { difference: 'x' } }],
    ['missing', { roundedApart: {} }],
  ] as [string, object][])
    t.deepEqual(red(more), [true, true], `${what}: red, in the list too`);
  t.end();
});

async function mountBatch(row: Any, lang: Lang) {
  useSession(lang);
  const api = {
    getBatch: async () => ({ batch: row }),
    getBatchItems: async () => ({ batch: row }),
    listInbox: async () => ({ requests: [], waitingCount: 0 }),
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
      },
    }),
    view: async () => ({ rows: [], actions: [] }),
    waitingCount: async () => 0,
  };
  const page = await mountPage(path.join(src, 'pages/BatchDetail.vue'), {
    route: `/a/${String(row.id)}`,
    props: { id: row.id },
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/build': { checkBuild: async () => false },
      'lib/download': { ...download },
      'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
      'lib/agentAccess': { ...agentAccess },
    },
  });
  await settle(8);
  return page;
}

test('issue 263: the batch page, both states', async (t) => {
  for (const lang of LANGS)
    for (const proved of [true, false]) {
      const page = await mountBatch(
        batch(proved ? { roundedApart: { difference: '1.00' } } : {}),
        lang
      );
      try {
        const total = page.byTest('summary-total')[0];
        t.deepEqual(
          [
            page.byTest('unbalanced').length,
            page.byTest('batch-rounded-apart').length,
            String(total?.props.class ?? '').includes('danger'),
          ],
          proved ? [0, 1, false] : [1, 0, true],
          `${lang}: ${proved ? 'proved: the plain line' : 'not: the red stop'}`
        );
        if (proved)
          t.equal(
            tidy(page.text('batch-rounded-apart')),
            tidy(
              translate(lang, 'signedPosting.roundedApart', { difference: '1' })
            ),
            `${lang}: its words`
          );
      } finally {
        page.unmount();
      }
    }
});

test('issue 263: the lines under an older period’s books', async (t) => {
  const file = path.join(src, 'components/AccountingBookSheet.vue');
  const [first, ...rest] = S12_TIES.sections;
  const withLines = (more: object) => ({
    book: { ...S12_TIES, sections: [{ ...first, ...more }, ...rest] },
  });
  for (const lang of LANGS) {
    useSession(lang);
    const plain = text(await renderSfc(file, withLines({})));
    t.notOk(plain.includes('12.345') || plain.includes('12,345'), lang);
    const cash = text(
      await renderSfc(file, withLines({ oldWriteOffs: { amount: '12345.00' } }))
    );
    const amount = /12.345/.exec(cash)?.[0] ?? '?';
    t.ok(
      cash.includes(tidy(translate(lang, 'books.oldWriteOffs', { amount }))),
      `${lang}: a cash book`
    );
    for (const kind of ['paid', 'payable', 'refunded']) {
      const tax = text(
        await renderSfc(
          file,
          withLines({
            correctedTax: [
              { kind, amount: '12345.00', updatedOn: '2027-01-04' },
            ],
          })
        )
      );
      t.ok(
        tax.includes(
          tidy(
            translate(lang, `books.correctedTax.${kind}`, {
              amount,
              date: day('2027-01-04', lang),
            })
          )
        ) && tax.includes(tidy(translate(lang, 'books.correctedTax.keep'))),
        `${lang}: a VAT book, ${kind}: the amount, the day, what to keep`
      );
    }
  }
});

test('issue 272: payments closed for less, under a costs book’s costs', async (t) => {
  const file = path.join(src, 'components/AccountingBookSheet.vue');
  const at = S2B_DNSN.sections.findIndex((s) => s.key === 'costs');
  t.ok(at >= 0, 'the sample has its costs section');
  for (const lang of LANGS) {
    useSession(lang);
    const plain = await renderSfc(file, { book: S2B_DNSN });
    t.notOk(plain.includes('book-write-off-costs'), `${lang}: none, no line`);
    for (const [kind, words] of Object.entries(WRITE_OFF_COST_WORDS)) {
      const html = await renderSfc(file, {
        book: {
          ...S2B_DNSN,
          sections: S2B_DNSN.sections.map((s, i) =>
            i === at
              ? { ...s, writeOffCosts: [{ kind, amount: '12345.00' }] }
              : s
          ),
        },
      });
      const page = text(html);
      const amount = /12.345/.exec(page)?.[0] ?? '?';
      const line = tidy(
        translate(lang, `books.writeOffCosts.${kind}`, { amount })
      );
      t.ok(page.includes(line), `${lang} ${kind}: its line`);
      t.equal(
        line,
        tidy(words[lang].split('{amount}').join(amount)),
        `${lang} ${kind}: the same words as the agent’s and the settlement’s`
      );
    }
  }
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
