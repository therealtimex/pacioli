/**
 * Task fa3 (issue 246 round 3): the depreciation double-booking warning on
 * the approval, batch and draft pages (Product/UX fa3 PRODUCTUX-1; the
 * lead's amendments A-J).
 *
 * - The lib: the canonical identity Approve compares (the check time, the
 *   words and the order never count; every deciding fact does), how a
 *   re-read differs, the three-entry disclosure and the ten-entry limit,
 *   the groups by account, the basis case (a negative due exactly).
 * - The note: its title, the entries (posted, same batch not posted yet,
 *   partly matched), the disclosure (a button with aria-expanded and
 *   aria-controls), the Fixed asset register past ten, the basis words,
 *   the way out, the time it was last checked, unavailable with no code.
 * - The approval page: the note after the control findings, before the
 *   decision; Approve reads it again on every press (opening the
 *   confirmation, and Confirm): changed, appeared, gone or unavailable
 *   stops it (nothing sent), one status line says so, focus moves to the
 *   note's heading (the status line when it is gone); unchanged goes on.
 * - The batch page: the summary notice (count, linked names), each item's
 *   note, the unavailable apart; Approve's re-read there too.
 * - The words in en, vi and pl with the same placeholders.
 *
 * Synthetic values only (rule 9).
 */
import path from 'path';
import test from 'tape';
import { createSSRApp, h } from 'vue';
import type { DefineComponent } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { ApiError } from '../src/lib/api';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import {
  accountGroups,
  basisCase,
  batchWarningIdentity,
  addAmounts,
  changeKind,
  entrySplit,
  laterCase,
  laterEntries,
  warningIdentity,
} from '../src/lib/fixedAssetWarnings';
import type { BasisWarning } from '../src/lib/fixedAssetWarnings';
import type { Lang } from '../src/lib/i18n';
import type {
  FixedAssetUnnamedEntry,
  FixedAssetWarning,
} from '../src/lib/view';
import { LANGUAGES } from '../src/locales';
import {
  loadSfc,
  mountedNodes,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const plain = (s: string | null | undefined) =>
  String(s ?? '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
const flat = (n: TestNode | null | undefined) => (n ? plain(textOf(n)) : '');

const ACC = '2141 - Accumulated depreciation';
const entry = (
  name: string,
  amount: string,
  o: Partial<FixedAssetUnnamedEntry> = {}
): FixedAssetUnnamedEntry => ({
  schemaName: 'JournalEntry',
  name,
  date: '2026-04-30',
  amount,
  posted: true,
  inBatch: false,
  ...o,
});
const unlinked = (
  entries: FixedAssetUnnamedEntry[],
  o: Record<string, unknown> = {}
): FixedAssetWarning => ({
  code: 'UNLINKED_DEPRECIATION',
  asset: 'TS-W',
  account: ACC,
  entries,
  amount: '2000000.00',
  postedAmount: '2000000.00',
  inBatchAmount: '0.00',
  secondTime: true,
  words: { en: 'synthetic', vi: 'synthetic' },
  ...o,
});
const basis = (o: Partial<BasisWarning> = {}): BasisWarning => ({
  code: 'DEPRECIATION_BASIS_CHANGED',
  asset: 'TS-W',
  account: ACC,
  date: '2026-04-30',
  drafted: '2000000.00',
  schedule: '4000000.00',
  bookedOrDrafted: '4000000.00',
  due: '0.00',
  reason: null,
  unnamedAlso: false,
  words: { en: 'synthetic', vi: 'synthetic' },
  ...o,
});
const ONE = [unlinked([entry('JV-1001', '2000000.00')])];

test('fa3 lib: the identity Approve compares', (t) => {
  const id = (ws: FixedAssetWarning[] | undefined, o: Any = {}) =>
    warningIdentity({ fixedAssetWarnings: ws, ...o });
  t.equal(id(undefined), 'none', 'nothing to say');
  t.equal(id([]), 'none', 'an empty list is nothing to say');
  t.equal(warningIdentity(null), 'none', 'no read');
  t.equal(
    id(undefined, { fixedAssetWarningsUnavailable: { code: 'READ_FAILED' } }),
    'unavailable',
    'unavailable is its own state, never none'
  );
  const base = id(ONE, { fixedAssetWarningsCheckedAt: '2026-05-01T01:00:00Z' });
  t.equal(
    id(ONE, { fixedAssetWarningsCheckedAt: '2026-05-01T02:00:00Z' }),
    base,
    'the check time alone never counts'
  );
  t.equal(
    id([{ ...ONE[0], words: { en: 'other', vi: 'other' } }]),
    base,
    'nor the words'
  );
  const two = [
    unlinked([entry('JV-1001', '1.00'), entry('JV-1002', '2.00')]),
    basis({ due: '-1.00' }),
  ];
  const twoReversed = [
    basis({ due: '-1.00' }),
    unlinked([entry('JV-1002', '2.00'), entry('JV-1001', '1.00')]),
  ];
  t.equal(id(two), id(twoReversed), 'nor the order');
  const changed: [string, FixedAssetWarning[]][] = [
    ['an amount', [unlinked([entry('JV-1001', '2000000.01')])]],
    ['an entry', [unlinked([entry('JV-1009', '2000000.00')])]],
    [
      'its date',
      [unlinked([entry('JV-1001', '2000000.00', { date: '2026-04-29' })])],
    ],
    [
      'posted to same-batch',
      [
        unlinked([
          entry('JV-1001', '2000000.00', { posted: false, inBatch: true }),
        ]),
      ],
    ],
    [
      'a partial match',
      [
        unlinked([
          entry('JV-1001', '2000000.00', {
            partial: { unnamed: '3000000.00', matched: '1000000.00' },
          }),
        ]),
      ],
    ],
    [
      'the claim',
      [unlinked([entry('JV-1001', '2000000.00')], { secondTime: false })],
    ],
    [
      'the asset',
      [unlinked([entry('JV-1001', '2000000.00')], { asset: 'TS-V' })],
    ],
    [
      'the account',
      [unlinked([entry('JV-1001', '2000000.00')], { account: '2142' })],
    ],
    [
      'the total',
      [unlinked([entry('JV-1001', '2000000.00')], { amount: '2000000.10' })],
    ],
    ['a basis warning added', [...ONE, basis()]],
  ];
  for (const [what, ws] of changed) t.notEqual(id(ws), base, `${what} counts`);
  const b = id([basis()]);
  for (const [what, o] of [
    ['due', { due: '-0.01' }],
    ['drafted', { drafted: '1.00' }],
    ['schedule', { schedule: '1.00' }],
    ['booked or drafted', { bookedOrDrafted: '1.00' }],
    ['held later', { heldLater: '1.00' }],
    ['date', { date: '2026-05-31' }],
    [
      'reason',
      { reason: 'disposed', disposal: { entry: 'JV-9', date: '2026-04-10' } },
    ],
    ['unnamed also', { unnamedAlso: true }],
  ] as [string, Partial<BasisWarning>][])
    t.notEqual(id([basis(o)]), b, `basis ${what} counts`);
  t.notEqual(
    id([basis({ due: '0.00' })]),
    id([basis({ due: '0' })]),
    'exact strings'
  );
  t.end();
});

test('fa3 lib: how a re-read differs; the batch identity', (t) => {
  const w = warningIdentity({ fixedAssetWarnings: ONE });
  const w2 = warningIdentity({ fixedAssetWarnings: [basis()] });
  t.deepEqual(
    [
      changeKind(w, w),
      changeKind('none', w),
      changeKind('unavailable', w),
      changeKind(w, w2),
      changeKind(w, 'none'),
      changeKind(w, 'unavailable'),
      changeKind('none', 'unavailable'),
      changeKind('unavailable', 'unavailable'),
      changeKind('none', 'none'),
    ],
    [
      null,
      'appeared',
      'appeared',
      'changed',
      'gone',
      'unavailable',
      'unavailable',
      null,
      null,
    ],
    'same, appeared, changed, gone, unavailable'
  );
  const items = [{ name: 'JV-2', fixedAssetWarnings: ONE }, { name: 'JV-1' }];
  const summary = { fixedAssetWarningsIn: { documents: 1, names: ['JV-2'] } };
  const id = batchWarningIdentity(items, summary);
  t.equal(
    batchWarningIdentity(
      [
        { name: 'JV-1' },
        {
          name: 'JV-2',
          fixedAssetWarnings: ONE,
          fixedAssetWarningsCheckedAt: 'x',
        },
      ],
      summary
    ),
    id,
    'item order and check time never count'
  );
  t.notEqual(
    batchWarningIdentity(
      [
        ...items.slice(0, 1),
        { name: 'JV-1', fixedAssetWarningsUnavailable: { code: '' } },
      ],
      {
        ...summary,
        fixedAssetWarningsUnavailableIn: { documents: 1, names: ['JV-1'] },
      }
    ),
    id,
    'an item that became unavailable counts'
  );
  t.notEqual(
    batchWarningIdentity(
      [
        {
          name: 'JV-2',
          fixedAssetWarnings: [unlinked([entry('JV-1001', '2500000.00')])],
        },
        { name: 'JV-1' },
      ],
      summary
    ),
    id,
    'a warned item whose warning changed counts, the summary names alike'
  );
  t.equal(
    changeKind(
      batchWarningIdentity([], {}),
      batchWarningIdentity([{ name: 'JV-1' }], {})
    ),
    null,
    'a batch with nothing to say stays nothing'
  );
  t.end();
});

test('fa3 lib: the disclosure, the groups, the basis case', (t) => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => entry(`JV-${1001 + i}`, '1.00'));
  const sizes = (n: number) => {
    const s = entrySplit(many(n));
    return [s.first.length, s.more.length, s.beyond];
  };
  t.deepEqual(sizes(1), [1, 0, 0], 'one: shown');
  t.deepEqual(sizes(3), [3, 0, 0], 'three: no disclosure');
  t.deepEqual(sizes(4), [3, 1, 0], 'four: one behind Show more');
  t.deepEqual(sizes(10), [3, 7, 0], 'ten: all listed');
  t.deepEqual(sizes(12), [3, 7, 2], 'twelve: two on the register');
  const shared = [entry('JV-1001', '5.00')];
  const groups = accountGroups([
    unlinked(shared, { asset: 'TS-V' }),
    basis({ asset: 'TS-W' }),
    unlinked(shared, { asset: 'TS-W' }),
    unlinked([entry('JV-3001', '1.00')], {
      account: '2142 - Other',
      asset: 'TS-X',
    }),
  ]);
  t.deepEqual(
    groups.map((g) => [
      g.account,
      g.unlinked.map((u) => u.assets),
      g.basis.map((b) => b.asset),
    ]),
    [
      [ACC, [['TS-V', 'TS-W']], ['TS-W']],
      ['2142 - Other', [['TS-X']], []],
    ],
    'one account once; the same entries listed once for both assets; basis beside'
  );
  t.deepEqual(
    [
      basisCase(basis({ due: '1000.00' })),
      basisCase(basis({ due: '0.00' })),
      basisCase(basis({ due: '-0.01' })),
      basisCase(basis({ due: '0', reason: 'notInService' })),
      basisCase(basis({ reason: 'openingCovers' })),
      basisCase(basis({ reason: 'disposed' })),
      basisCase(basis({ reason: 'disposalDrafted' })),
      basisCase(basis({ due: '1000.00', heldLater: '5.00' })),
      basisCase(basis({ due: '0.00', heldLater: '5.00' })),
      basisCase(basis({ due: '-0.01', heldLater: '5.00' })),
      basisCase(basis({ due: '1000.00', heldLater: '0.00' })),
    ],
    [
      'needs',
      'nothing',
      'beyond',
      'notInService',
      'openingCovers',
      'disposed',
      'disposalDrafted',
      'laterPart',
      'laterAll',
      'laterOver',
      'needs',
    ],
    'each case; a negative due is beyond, never a need; what later entries hold is said (issue 250)'
  );
  t.end();
});

async function renderNote(props: Record<string, unknown>, lang: Lang = 'en') {
  useSession(lang);
  const Note = loadSfc(
    path.resolve(__dirname, '../src/components/FixedAssetWarningsNote.vue')
  ) as DefineComponent;
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { APP_ROUTES } = await import('../gallery/routes');
  const router = createRouter({
    history: createMemoryHistory(),
    routes: APP_ROUTES.map(([p, name]) => ({
      path: p,
      name,
      component: { template: '<i />' },
    })),
  });
  const app = createSSRApp({ render: () => h(Note, props) });
  app.use(router);
  return plain(await renderToString(app));
}
/**
 * The way out's steps (Product/UX fa3 answer 2): one sentence per step,
 * in the case's order, as the locale says them.
 */
/**
 * Which entries naming no asset the note lists (agent-dev fa3 R1; verifier
 * fa3 interim 3, I1): only posted ones are matched, this batch's drafts are
 * corrected or taken out of the batch, a basis-only note lists neither.
 */
type Listed = { posted: boolean; inBatch: boolean };
const POSTED: Listed = { posted: true, inBatch: false };
const IN_BATCH: Listed = { posted: false, inBatch: true };
const MIXED: Listed = { posted: true, inBatch: true };
const NEITHER: Listed = { posted: false, inBatch: false };
const settleSteps = (l: Listed) => [
  ...(l.posted ? [l.inBatch ? 'matchPosted' : 'match'] : []),
  ...(l.inBatch ? ['batchDrafts'] : []),
];
type Case = 'none' | 'counted' | 'discard';
const only = (c: string, l: Listed) => [
  `reject.${c}`,
  c === 'draft' ? 'discardSelf' : 'discardAsk',
  ...settleSteps(l),
  'again',
];
const STEPS = {
  none: only,
  // Task fa5 (issue 250): later depreciation is counted; the same steps.
  counted: only,
  discard: (c: string, l: Listed) => [
    c === 'draft' ? 'rejectLater.draft' : `reject.${c}`,
    c === 'draft' ? 'discardLaterSelf' : 'discardLaterAsk',
    ...settleSteps(l),
    'againInOrder',
  ],
};
/**
 * Task ac1: with only entries naming no asset (`asset`: whose depreciation
 * they may be), they are checked first, the draft can be approved when none
 * is, and the usual rejecting is for when one is. Null: a changed basis is
 * there too, or alone, and the steps are the usual ones.
 */
const stepWords = (
  lang: Lang,
  kase: Case,
  c: string,
  listed: Listed = POSTED,
  asset: string | null = 'TS-W'
) => {
  const [reject, ...rest] = STEPS[kase](c, listed);
  return [
    ...(asset === null
      ? [reject]
      : ['checkEntries', `ifNotTheirs.${c}`, `ifTheirs.${reject}`]),
    ...rest,
  ].map((k) =>
    plain(
      words(lang)[`fixedAssetWarning.wayOut.${k}`].replace(
        '{assets}',
        asset ?? ''
      )
    )
  );
};
const hasSteps = (
  text: string,
  lang: Lang,
  kase: Case,
  c: string,
  listed: Listed = POSTED,
  asset: string | null = 'TS-W'
) =>
  stepWords(lang, kase, c, listed, asset).every((x) => plain(text).includes(x));
const textOfHtml = (html: string) =>
  plain(
    html
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
  );
const fill = (s: string, p: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(p[k] ?? `{${k}}`));

test('fa3 note: the words, the entries, the disclosure, the way out', async (t) => {
  const w = words('en');
  const twelve = Array.from({ length: 12 }, (_, i) =>
    entry(
      `JV-${1001 + i}`,
      '100000.00',
      i === 1 ? { posted: false, inBatch: true } : {}
    )
  );
  twelve[2] = entry('JV-1003', '100000.00', {
    partial: { unnamed: '300000.00', matched: '200000.00' },
  });
  const html = await renderNote({
    warnings: [unlinked(twelve, { inBatchAmount: '100000.00' })],
    checkedAt: '2026-05-01T03:00:00.000Z',
    currency: 'VND',
    context: 'approval',
  });
  const text = textOfHtml(html);
  t.ok(html.includes('data-level="attention"'), 'an attention notice');
  t.ok(html.includes('role="alert"'), 'announced on its own by default');
  t.ok(text.includes(w['fixedAssetWarning.title']), 'its title');
  t.ok(text.includes(ACC), 'the account');
  t.ok(text.includes('TS-W'), 'the asset');
  t.equal((html.match(/data-test="fa-entry"/g) ?? []).length, 10, 'ten listed');
  t.ok(
    /data-test="fa-entries-more"[^>]*style="display:none;?"|style="display:none;?"[^>]*data-test="fa-entries-more"/.test(
      html
    ),
    'seven behind the disclosure, hidden'
  );
  t.ok(
    /aria-expanded="false"/.test(html) &&
      /aria-controls="fa-warnings-more-0-0"/.test(html),
    'a button with aria-expanded and aria-controls'
  );
  t.ok(html.includes('id="fa-warnings-more-0-0"'), 'naming the list it opens');
  t.ok(
    text.includes(fill(w['fixedAssetWarning.showMore'], { count: 7 })),
    'Show more entries (7)'
  );
  t.ok(
    text.includes(fill(w['fixedAssetWarning.beyond'], { count: 2 })),
    'two more on the register'
  );
  t.ok(html.includes('href="/assets"') || html.includes('#/assets'), 'linked');
  t.ok(html.includes('data-in-batch="yes"'), 'the same-batch draft marked');
  t.ok(
    text.includes(
      plain(w['fixedAssetWarning.entryInBatch'].split('{amount}')[1] ?? '')
    ),
    'said not posted yet'
  );
  t.ok(hasSteps(text, 'en', 'none', 'approval', MIXED), 'the way out');
  t.ok(
    text.includes(w['fixedAssetWarning.checked'].split('{time}')[0].trim()),
    'when it was last checked'
  );
  t.ok(!/page was opened|as they are now/i.test(text), 'no untrue time words');
  t.ok(text.includes('JV-1003'), 'the partly matched entry');
  t.ok(
    text.includes(
      plain(
        w['fixedAssetWarning.entryPartial']
          .split('{unnamed}')[0]
          .split('{amount}')[1]
      )
    ),
    'its partial words'
  );
  t.ok(
    text.includes(plain(w['fixedAssetWarning.inBatch'].split('{amount}')[1])),
    'how much of it is in this batch'
  );
  const quiet = await renderNote({
    warnings: ONE,
    context: 'batch',
    quiet: true,
    idBase: 'fa-2',
  });
  t.ok(
    quiet.includes('role="group"') &&
      quiet.includes('aria-labelledby="fa-2-heading"'),
    'quiet after a change: a group named by its heading, no second announcement'
  );
  t.ok(
    quiet.includes('id="fa-2-heading"') && quiet.includes('tabindex="-1"'),
    'its heading takes focus'
  );
  t.ok(hasSteps(textOfHtml(quiet), 'en', 'none', 'batch'), 'the batch way out');
  const maybe = textOfHtml(
    await renderNote({
      warnings: [
        unlinked([entry('JV-1001', '1.00')], { secondTime: false }),
        basis(),
      ],
      context: 'draft',
    })
  );
  t.ok(
    maybe.includes(
      plain(
        w['fixedAssetWarning.unlinkedMaybe'].split('{assets}')[1].split(';')[0]
      )
    ),
    'the basis changed: "may", never asserted'
  );
  t.ok(
    maybe.includes(w['fixedAssetWarning.basis.why']),
    'and why the basis changed'
  );
  t.ok(
    hasSteps(maybe, 'en', 'none', 'draft', POSTED, null),
    'the draft page way out: the basis changed, so no approving'
  );
  t.end();
});

/** The lines before the steps: two when only unnamed entries are in question. */
function steps0(html: string): number {
  const said = textsByTest(html, 'fa-way-out-step');
  return (['en', 'vi', 'pl'] as const).some((l) =>
    said.includes(plain(words(l)['fixedAssetWarning.wayOut.checkEntries']))
  )
    ? 2
    : 0;
}

test('ac1 note: entries naming no asset are checked first; rejected only if one is this asset’s depreciation, word for word (en)', (t) => {
  const w = words('en');
  t.deepEqual(
    [
      'checkEntries',
      'ifNotTheirs.approval',
      'ifNotTheirs.batch',
      'ifNotTheirs.draft',
      'ifTheirs.reject.approval',
      'ifTheirs.reject.batch',
      'ifTheirs.reject.draft',
      'ifTheirs.rejectLater.draft',
    ].map((k) => w[`fixedAssetWarning.wayOut.${k}`]),
    [
      'Check first what the amounts listed above, which name no fixed asset, are for.',
      'If none of them is depreciation for {assets}, this draft can be approved.',
      'If none of them is depreciation for {assets}, this note is no reason to reject the batch.',
      'If none of them is depreciation for {assets}, this draft can stay as it is.',
      "If any of them is, reject this request and go on with the next steps. Rejecting doesn't discard the draft.",
      'If any of them is, reject this batch and go on with the next steps. It returns every document in it and discards none.',
      'If any of them is, go on with the next steps. If this draft waits for approval, have that request rejected.',
      'If any of them is, go on with the next steps. If this draft or the later ones wait for approval, have those requests rejected.',
    ]
  );
  t.end();
});

test('ac1 note: "can be approved" only when entries naming no asset are all it warns of; every asset is named', async (t) => {
  const un = (o: Record<string, unknown> = {}) =>
    unlinked([entry('JV-1001', '2000000.00')], o);
  for (const lang of LANGS)
    for (const context of ['approval', 'batch', 'draft']) {
      const steps = async (warnings: FixedAssetWarning[]) =>
        textsByTest(
          await renderNote({ warnings, currency: 'VND', context }, lang),
          'fa-way-out-step'
        );
      const what = `${lang} ${context}`;
      t.deepEqual(
        await steps([un({ asset: 'TS-A' }), un({ asset: 'TS-B' })]),
        stepWords(lang, 'none', context, POSTED, 'TS-A, TS-B'),
        `${what}: two assets, both named`
      );
      for (const [mixed, ws] of [
        ['a changed basis beside it', [un({ secondTime: false }), basis()]],
        ['another asset’s changed basis', [un(), basis({ asset: 'TS-B' })]],
        ['the draft may count one', [un({ secondTime: false })]],
      ] as [string, FixedAssetWarning[]][])
        t.deepEqual(
          await steps(ws),
          stepWords(lang, 'none', context, POSTED, null),
          `${what}: ${mixed}: the usual steps, no approving`
        );
    }
  t.end();
});

test('fa5 note: the condition on rejecting, word for word (en)', (t) => {
  const w = words('en');
  t.deepEqual(
    [
      'reject.approval',
      'reject.batch',
      'reject.draft',
      'rejectLater.draft',
    ].map((k) => w[`fixedAssetWarning.wayOut.ifNotRight.${k}`]),
    [
      "Only if this draft still isn't right after that, reject this request and go on with the next steps. Rejecting doesn't discard the draft.",
      "Only if this draft still isn't right after that, reject this batch and go on with the next steps. It returns every document in it and discards none.",
      "Only if this draft still isn't right after that, go on with the next steps. If it waits for approval, have that request rejected.",
      "Only if this draft still isn't right after that, go on with the next steps. If it or the later ones wait for approval, have those requests rejected.",
    ],
    'each page'
  );
  t.end();
});

test('fa3 note: the basis cases and unavailable, in each language', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const cases: [string, BasisWarning][] = [
      ['needs', basis({ due: '1000000.00', bookedOrDrafted: '3000000.00' })],
      ['nothing', basis()],
      ['beyond', basis({ due: '-2000000.00', bookedOrDrafted: '6000000.00' })],
      [
        'notInService',
        basis({
          due: '0',
          reason: 'notInService',
          inServiceDate: '2026-05-01',
        }),
      ],
      [
        'openingCovers',
        basis({ due: '0', reason: 'openingCovers', openingDate: '2026-04-30' }),
      ],
      [
        'disposed',
        basis({
          due: '0',
          reason: 'disposed',
          disposal: { entry: 'JV-1090', date: '2026-04-10' },
        }),
      ],
      [
        'disposalDrafted',
        basis({
          due: '0',
          reason: 'disposalDrafted',
          disposal: { entry: 'JV-1090', date: '2026-04-10' },
        }),
      ],
      [
        'laterPart',
        basis({
          drafted: '2100000.00',
          due: '700000.00',
          heldLater: '1300000.00',
        }),
      ],
      [
        'laterAll',
        basis({ drafted: '2100000.00', due: '0.00', heldLater: '2000000.00' }),
      ],
      [
        'laterOver',
        basis({
          drafted: '2100000.00',
          due: '-300000.00',
          heldLater: '2300000.00',
        }),
      ],
    ];
    for (const [c, b] of cases) {
      const html = await renderNote(
        { warnings: [b], currency: 'VND', context: 'approval' },
        lang
      );
      t.ok(html.includes(`data-case="${c}"`), `${lang} ${c}: drawn`);
      const text = textOfHtml(html);
      t.ok(
        text.includes(w['fixedAssetWarning.titleBasis']),
        `${lang} ${c}: the basis title`
      );
      t.ok(!/\{\w+\}/.test(text), `${lang} ${c}: every placeholder filled`);
      if (c === 'beyond')
        t.ok(
          !text.includes('-2'),
          `${lang}: a negative due said in words, not "-"`
        );
      if (c.startsWith('later')) {
        const digits = text.replace(/[\s.,\u00a0\u202f]/g, '');
        const said = {
          laterPart: ['700000', '2000000', '1300000'],
          laterAll: ['2000000'],
          laterOver: ['2000000', '300000'],
        }[c as 'laterPart'];
        t.ok(
          said.every((n) => digits.includes(n)) && !/-\d{3}/.test(digits),
          `${lang} ${c}: what is due, held and left, none negative`
        );
        t.equal(
          textsByTest(html, 'fa-way-out-step')[0],
          plain(w['fixedAssetWarning.wayOut.checkLater']),
          `${lang} ${c}: the later entries are checked first (verifier fa5 E1)`
        );
        // Lead, fa5: rejected only if it isn't right after that, on each page.
        for (const context of ['approval', 'batch', 'draft'])
          for (const discard of [false, true]) {
            const steps = textsByTest(
              await renderNote(
                {
                  warnings: discard
                    ? [
                        b,
                        unlinked([entry('JV-1001', '1.00')], {
                          laterDrafts: [MAY],
                        }),
                      ]
                    : [b],
                  currency: 'VND',
                  context,
                },
                lang
              ),
              'fa-way-out-step'
            );
            const usual = stepWords(
              lang,
              discard ? 'discard' : 'counted',
              context,
              discard ? POSTED : NEITHER,
              null
            );
            const reject =
              discard && context === 'draft'
                ? 'rejectLater.draft'
                : `reject.${context}`;
            t.deepEqual(
              steps,
              [
                plain(w['fixedAssetWarning.wayOut.checkLater']),
                plain(w[`fixedAssetWarning.wayOut.ifNotRight.${reject}`]),
                ...usual.slice(1),
              ],
              `${lang} ${c} ${context}${
                discard ? ', a later draft in the way' : ''
              }: checked, then rejected only if it still isn't right`
            );
          }
      } else
        t.notOk(
          text.includes(plain(w['fixedAssetWarning.wayOut.checkLater'])),
          `${lang} ${c}: nothing later to check`
        );
    }
    const un = await renderNote(
      {
        unavailable: true,
        checkedAt: '2026-05-01T03:00:00.000Z',
        context: 'approval',
      },
      lang
    );
    const ut = textOfHtml(un);
    t.ok(
      un.includes('data-test="fa-warnings-unavailable-heading"'),
      `${lang}: unavailable has its heading`
    );
    t.ok(
      ut.includes(w['fixedAssetWarning.unavailable']),
      `${lang}: couldn't be checked, not "no warning"`
    );
    t.ok(!/READ_FAILED|[A-Z]{3,}_[A-Z]/.test(ut), `${lang}: no internal code`);
    const none = await renderNote({ context: 'approval' }, lang);
    t.ok(
      !none.includes('fa-warnings'),
      `${lang}: nothing to say draws nothing`
    );
  }
  t.end();
});

/* Lead addendum 1: later-dated depreciation decides the way out. */
const later = (name: string, date: string, amount = '2000000.00') => ({
  schemaName: 'JournalEntry' as const,
  name,
  date,
  amount,
});
const APRIL = later('JV-1105', '2026-04-30');
const MAY = later('JV-1107', '2026-05-31');

test('fa3 lib: later-dated depreciation is part of the identity and picks the way out', async (t) => {
  const plainOne = warningIdentity({ fixedAssetWarnings: ONE });
  const withEmpty = warningIdentity({
    fixedAssetWarnings: [
      unlinked([entry('JV-1001', '2000000.00')], {
        laterDrafts: [],
        laterPosted: [],
      }),
    ],
  });
  t.equal(withEmpty, plainOne, 'empty lists: the same as none given');
  const drafts = warningIdentity({
    fixedAssetWarnings: [
      unlinked([entry('JV-1001', '2000000.00')], {
        laterDrafts: [APRIL, MAY],
        laterPosted: [],
      }),
    ],
  });
  t.notEqual(drafts, plainOne, 'a later draft appearing: a change');
  t.equal(
    warningIdentity({
      fixedAssetWarnings: [
        unlinked([entry('JV-1001', '2000000.00')], {
          laterDrafts: [MAY, APRIL],
          laterPosted: [],
        }),
      ],
    }),
    drafts,
    'their order: not a change'
  );
  const discarded = warningIdentity({
    fixedAssetWarnings: [
      unlinked([entry('JV-1001', '2000000.00')], {
        laterDrafts: [MAY],
        laterPosted: [],
      }),
    ],
  });
  t.notEqual(discarded, drafts, 'one discarded: a change');
  const posted = warningIdentity({
    fixedAssetWarnings: [
      unlinked([entry('JV-1001', '2000000.00')], {
        laterDrafts: [APRIL],
        laterPosted: [MAY],
      }),
    ],
  });
  t.notEqual(posted, drafts, 'one posted (draft to posted): a change');
  t.notEqual(
    warningIdentity({
      fixedAssetWarnings: [
        basis({ laterDrafts: [later('JV-1105', '2026-04-30', '1.00')] }),
      ],
    }),
    warningIdentity({ fixedAssetWarnings: [basis({ laterDrafts: [APRIL] })] }),
    "a later draft's amount: a change"
  );
  t.equal(laterCase(ONE), 'none', 'none');
  t.equal(
    laterCase([unlinked([], { laterDrafts: [APRIL] }), basis()]),
    'discard',
    'a later draft blocks the match of the entries: discarded too'
  );
  t.equal(
    laterCase([
      unlinked([], { laterDrafts: [APRIL] }),
      basis({ laterPosted: [MAY] }),
    ]),
    'discard',
    'also with one posted'
  );
  t.deepEqual(
    [
      laterCase([basis({ laterDrafts: [APRIL] })]),
      laterCase([unlinked([], { laterPosted: [MAY] })]),
      laterCase([
        unlinked([], { asset: 'TS-A' }),
        basis({ asset: 'TS-B', laterDrafts: [APRIL] }),
      ]),
    ],
    ['counted', 'counted', 'counted'],
    'nothing to match, posted, or another asset’s: counted (issue 250)'
  );
  t.end();
});

/** Texts of the elements carrying a data-test, in order (server HTML). */
const textsByTest = (html: string, test: string) =>
  [
    ...html.matchAll(
      new RegExp(`<(\\w+)[^>]*data-test="${test}"[^>]*>([\\s\\S]*?)</\\1>`, 'g')
    ),
  ].map((m) => textOfHtml(m[2]));
const laterOfHtml = (html: string) =>
  /data-test="fa-way-out"[^>]*data-later="(\w+)"/.exec(html)?.[1];

test('fa3 note: the way out is a label and one step per line, in each case, context and language (Product/UX fa3 answer 2)', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    for (const context of ['approval', 'batch', 'draft']) {
      const cases: [Case, FixedAssetWarning[], string[], string[]][] = [
        ['none', ONE, [], []],
        [
          'discard',
          [
            unlinked([entry('JV-1001', '2000000.00')], {
              laterDrafts: [APRIL, MAY],
            }),
          ],
          ['factDrafts'],
          ['JV-1105', 'JV-1107'],
        ],
        [
          'discard',
          [
            unlinked([entry('JV-1001', '2000000.00')], {
              laterPosted: [APRIL],
              laterDrafts: [MAY],
            }),
          ],
          ['factPosted', 'factDrafts'],
          ['JV-1105', 'JV-1107'],
        ],
        [
          'counted',
          [
            unlinked([entry('JV-1001', '2000000.00')], {
              laterPosted: [APRIL],
            }),
          ],
          ['factPosted'],
          ['JV-1105'],
        ],
      ];
      for (const [c, ws, facts, names] of cases) {
        const what = `${lang} ${context} ${c}, ${facts.join(' ')}`;
        const html = await renderNote(
          { warnings: ws, currency: 'VND', context, idBase: 'fa-9' },
          lang
        );
        t.equal(laterOfHtml(html), c, `${what}: the case`);
        t.equal(
          textsByTest(html, 'fa-way-out-label')[0],
          plain(w['fixedAssetWarning.wayOut.label']),
          `${what}: the "What to do" label`
        );
        t.ok(
          /<ol[^>]*aria-labelledby="fa-9-what"/.test(html) &&
            /id="fa-9-what"/.test(html),
          `${what}: the steps are a list named by the label`
        );
        t.deepEqual(
          textsByTest(html, 'fa-way-out-step'),
          stepWords(lang, c, context),
          `${what}: each action on its own line, in order`
        );
        // Product/UX ac1 S3: the way that ends there stands before the list.
        const checks = steps0(html);
        t.equal(
          (html.split('<ol')[0].match(/data-first/g) ?? []).length,
          checks,
          `${lang}: ${
            checks ? 'the check and its end' : 'nothing'
          } before the steps`
        );
        t.notOk(
          /data-first/.test(html.split('<ol')[1] ?? ''),
          `${lang}: the steps are for the other way only`
        );
        const factText = textsByTest(html, 'fa-way-out-fact');
        t.equal(factText.length, facts.length, `${what}: the facts`);
        facts.forEach((k, i) =>
          t.ok(
            w[`fixedAssetWarning.wayOut.${k}`]
              .split(/\{\w+\}/)
              .map((x) => plain(x.replace(/[()]/g, '')))
              .filter((x) => x.length > 3)
              .every((x) => plain(factText[i]).includes(x)),
            `${what}: ${k} said`
          )
        );
        t.ok(
          names.every((n) => factText.join(' ').includes(n)) &&
            (names.length === 0 || factText.join(' ').includes('TS-W')),
          `${what}: the entries and the asset named`
        );
        t.ok(!/\{\w+\}/.test(textOfHtml(html)), `${what}: filled`);
      }
    }
  }
  t.end();
});

test("fa3 note: only listed posted entries are matched; this batch's drafts are corrected or taken out (agent-dev fa3 R1, verifier fa3 interim 3 I1)", async (t) => {
  const w = words('en');
  t.deepEqual(
    [
      w['fixedAssetWarning.wayOut.match'],
      w['fixedAssetWarning.wayOut.matchPosted'],
      w['fixedAssetWarning.wayOut.batchDrafts'],
    ],
    [
      'Match the entries to their assets on the Fixed asset register, or have an accountant cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several).',
      'Match the posted entries to their assets on the Fixed asset register, or have an accountant cancel them and book them again naming the asset each is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if one covers several).',
      "The drafts of this batch that name no asset can't be matched while they are drafts: have each corrected to name the asset it is depreciation for on both lines (depreciation expense and accumulated depreciation; split by asset if it covers several), or taken out of the batch (posted on its own, then matched), before the batch is requested again.",
    ],
    'en, word for word'
  );
  const posted = entry('JV-1001', '2000000.00');
  const mine = entry('JV-4601', '500000.00', { posted: false, inBatch: true });
  const listedAs: [
    string,
    Listed,
    (o?: Record<string, unknown>) => FixedAssetWarning[]
  ][] = [
    ['posted only', POSTED, (o = {}) => [unlinked([posted], o)]],
    ['in batch only', IN_BATCH, (o = {}) => [unlinked([mine], o)]],
    ['mixed', MIXED, (o = {}) => [unlinked([posted, mine], o)]],
    ['basis only', NEITHER, (o = {}) => [basis(o as Partial<BasisWarning>)]],
  ];
  const laters: [Case, Record<string, unknown>][] = [
    ['none', {}],
    ['discard', { laterDrafts: [MAY] }],
    ['counted', { laterPosted: [APRIL] }],
    ['counted', { laterPosted: [APRIL], laterDrafts: [MAY] }],
  ];
  for (const lang of LANGS)
    for (const context of ['approval', 'batch', 'draft'])
      for (const [what, listed, make] of listedAs)
        for (const [k, o] of laters) {
          // Drafts block a match only where there is something to match.
          const c =
            k === 'none'
              ? k
              : listed !== NEITHER && o.laterDrafts
              ? 'discard'
              : 'counted';
          const html = await renderNote(
            { warnings: make(o), currency: 'VND', context, idBase: 'fa-8' },
            lang
          );
          const steps = textsByTest(html, 'fa-way-out-step');
          const want = stepWords(
            lang,
            c,
            context,
            listed,
            listed === NEITHER ? null : 'TS-W'
          );
          t.deepEqual(
            steps,
            want,
            `${lang} ${context} ${what}, later ${c}: ${want.length} steps, in order`
          );
        }
  const count = (l: Listed, c: Case) => STEPS[c]('batch', l).join(' ');
  t.deepEqual(
    [
      count(NEITHER, 'none'),
      count(IN_BATCH, 'none'),
      count(MIXED, 'discard'),
      count(IN_BATCH, 'counted'),
    ],
    [
      'reject.batch discardAsk again',
      'reject.batch discardAsk batchDrafts again',
      'reject.batch discardLaterAsk matchPosted batchDrafts againInOrder',
      'reject.batch discardAsk batchDrafts again',
    ],
    'no match step without a listed posted entry; one more step for the batch drafts'
  );
  t.end();
});

test('fa3 note: one later draft naming two warned assets: both named, its amount summed exactly (verifier fa3 interim 2, A)', async (t) => {
  const two = (
    kind: 'laterDrafts' | 'laterPosted',
    a: string,
    b: string
  ): FixedAssetWarning[] => [
    unlinked([entry('JV-1001', '2000000.00')], {
      asset: 'TS-A',
      [kind]: [later('JV-1107', '2026-05-31', a)],
    }),
    basis({ asset: 'TS-A', [kind]: [later('JV-1107', '2026-05-31', a)] }),
    unlinked([entry('JV-1001', '2000000.00')], {
      asset: 'TS-B',
      [kind]: [later('JV-1107', '2026-05-31', b)],
    }),
  ];
  t.deepEqual(
    laterEntries(
      two('laterDrafts', '2000000.00', '1000000.05'),
      'laterDrafts'
    ).map((e) => [e.name, e.amount]),
    [['JV-1107', '3000000.05']],
    "once, summed over the assets (an asset's two warnings count once)"
  );
  t.deepEqual(
    [
      addAmounts(['0.1', '0.2']),
      addAmounts(['-500000.00', '200000']),
      addAmounts(['1.005', '2.5', '-0.505']),
    ],
    ['0.3', '-300000.00', '3.000'],
    'exact decimal sums'
  );
  for (const lang of LANGS)
    for (const [kind, c, key] of [
      ['laterDrafts', 'discard', 'factDrafts'],
      ['laterPosted', 'counted', 'factPosted'],
    ] as const) {
      const fact = async (ws: FixedAssetWarning[]) =>
        textsByTest(
          await renderNote(
            { warnings: ws, currency: 'VND', context: 'approval' },
            lang
          ),
          'fa-way-out-fact'
        )[0] ?? '';
      const got = await fact(two(kind, '2000000.00', '1000000.00'));
      const one = await fact([
        basis({
          asset: 'TS-A',
          [kind]: [later('JV-1107', '2026-05-31', '3000000.00')],
        }),
      ]);
      const entryOf = (x: string) => /JV-1107 \([^)]*\)/.exec(x)?.[0];
      t.ok(entryOf(got), `${lang} ${c}: the entry listed`);
      t.equal(
        entryOf(got),
        entryOf(one),
        `${lang} ${c}: JV-1107 with the 3,000,000 both assets book`
      );
      t.ok(
        got.includes('TS-A, TS-B') &&
          got.includes(
            plain(
              words(lang)[`fixedAssetWarning.wayOut.${key}`].split(
                '{assets}'
              )[0]
            )
          ) &&
          !got.includes('the same asset'),
        `${lang} ${c}: both assets named: ${got}`
      );
    }
  t.end();
});

test('fa3 note: a later match is named as matched; the cause names later depreciation (verifier interim 1)', async (t) => {
  const MATCHED = {
    ...later('JV-1104', '2026-04-30', '1000000.00'),
    match: true,
  };
  t.notEqual(
    warningIdentity({
      fixedAssetWarnings: [basis({ laterPosted: [MATCHED] })],
    }),
    warningIdentity({
      fixedAssetWarnings: [
        basis({ laterPosted: [{ ...MATCHED, match: undefined }] }),
      ],
    }),
    'a match and a posted entry of the same name: different'
  );
  for (const lang of LANGS) {
    const w = words(lang);
    const html = await renderNote(
      {
        warnings: [basis({ due: '2000000.00', laterPosted: [MATCHED] })],
        currency: 'VND',
        context: 'approval',
      },
      lang
    );
    const text = textOfHtml(html);
    t.ok(html.includes('data-later="counted"'), `${lang}: the counted case`);
    const tail = plain(
      w['fixedAssetWarning.laterEntryMatch']
        .split('{amount}')[1]
        .replace(')', '')
    );
    t.ok(text.includes(tail), `${lang}: the match said as matched`);
    t.ok(
      html.includes('data-test="fa-basis-why" data-later="yes"') ||
        /data-test="fa-basis-why"[^>]*data-later="yes"/.test(html),
      `${lang}: the later cause`
    );
    t.ok(
      text.includes(plain(w['fixedAssetWarning.basis.whyLater'])),
      `${lang}: its words`
    );
    t.notOk(
      text.includes(plain(w['fixedAssetWarning.basis.why'])),
      `${lang}: never only "something changed"`
    );
    const plainHtml = await renderNote(
      { warnings: [basis()], currency: 'VND', context: 'approval' },
      lang
    );
    t.ok(
      textOfHtml(plainHtml).includes(plain(w['fixedAssetWarning.basis.why'])),
      `${lang}: without later facts, the plain cause`
    );
  }
  t.end();
});

test('fa3 approval page: a later draft discarded, appearing or posted stops the press', async (t) => {
  const lang: Lang = 'en';
  const w = words(lang);
  const row = (laterDrafts: Any[], laterPosted: Any[], o: Any = {}) =>
    approvalRow({
      fixedAssetWarnings: [
        unlinked([entry('JV-1001', '2000000.00')], {
          laterDrafts,
          laterPosted,
        }),
      ],
      ...o,
    });
  const reads: Any[] = [
    row([MAY], []),
    row([], []),
    row([APRIL], []),
    row([], [APRIL]),
    row([], [APRIL], {
      fixedAssetWarningsCheckedAt: '2026-05-01T04:00:00.000Z',
    }),
  ];
  let n = 0;
  const sent: Any[] = [];
  const api = {
    ...baseApi(),
    getApproval: async () => ({
      approval: reads[Math.min(n++, reads.length - 1)],
    }),
    decide: async (_t: string, _id: string, body: Any) => {
      sent.push(body);
      return { replayed: false };
    },
  };
  const m = await mountOn('ApprovalDetail.vue', 'APR-4601', api, lang);
  try {
    await waitFor(() => m.byTest('approve').length > 0);
    const wayOut = () => m.byTest('fa-way-out')[0]?.props['data-later'];
    t.equal(wayOut(), 'discard', 'at load: May drafted later');
    type(m, 'reason', 'Checked (synthetic)');
    await settle();
    const status = () => plain(m.text('approve-status'));
    const dialogOpen = () =>
      m
        .byTest('confirm')
        .some((d) => d.props.open === true || d.props['data-decision']);
    const changed = plain(w['fixedAssetWarning.changed.changed']);
    for (const [what, later] of [
      ['May discarded', 'none'],
      ['April drafted', 'discard'],
      ['April posted', 'counted'],
    ]) {
      await m.click('approve');
      await settle(6);
      t.equal(status(), changed, `${what}: changed, said`);
      t.equal(wayOut(), later, `${what}: the way out follows`);
      t.notOk(dialogOpen(), `${what}: no confirmation`);
    }
    await m.click('approve');
    await settle(6);
    t.ok(dialogOpen(), 'unchanged but checked later: goes on');
    t.equal(sent.length, 0, 'nothing sent before Confirm');
  } finally {
    m.unmount();
  }
  t.end();
});

test('fa3: the words exist in en, vi and pl with the same placeholders', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) =>
    k.startsWith('fixedAssetWarning.')
  );
  t.ok(keys.length >= 30, `${keys.length} keys`);
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const w = words(lang);
    const bad = keys.filter(
      (k) => !w[k] || JSON.stringify(ph(w[k])) !== JSON.stringify(ph(en[k]))
    );
    t.deepEqual(bad, [], `${lang}: every key, same placeholders`);
    const same = keys.filter(
      (k) => w[k] === en[k] && /[a-z]{4}/.test(en[k].replace(/\{\w+\}/g, ''))
    );
    t.deepEqual(same, [], `${lang}: translated, not English`);
  }
  t.ok(
    keys.every((k) => !/\.(one|other|few|many)$/.test(k)),
    'no plural-looking keys (counts in parentheses)'
  );
  t.end();
});

// --- The pages ---------------------------------------------------------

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
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
  return shared;
}

const CHECKED = '2026-05-01T03:00:00.000Z';
function approvalRow(o: Record<string, unknown> = {}): Any {
  return {
    id: 'APR-4601',
    kind: 'single',
    schemaName: 'JournalEntry',
    name: 'JV-4601',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    current: true,
    snapshotValid: true,
    contentHash: 'f'.repeat(64),
    currentContentHash: 'f'.repeat(64),
    documentStatus: 'Draft',
    requestedBy: 'sample-agent',
    requestReason: 'April depreciation (synthetic)',
    requestedAt: '2026-05-01T02:00:00.000Z',
    draftedBy: null,
    selfApproved: false,
    decision: null,
    posted: null,
    lapsed: null,
    submitRefusals: [],
    imbalance: null,
    snapshot: {
      schemaName: 'JournalEntry',
      name: 'JV-4601',
      date: '2026-04-30',
      entryType: 'Depreciation Entry',
      accounts: [
        { account: '6422 - Depreciation', debit: '2000000.00', credit: '0.00' },
        { account: ACC, debit: '0.00', credit: '2000000.00' },
      ],
    },
    posting: [
      {
        account: '6422 - Depreciation',
        party: null,
        debit: '2000000.00',
        credit: '0.00',
      },
      { account: ACC, party: null, debit: '0.00', credit: '2000000.00' },
    ],
    postingChecked: true,
    postsDifferently: null,
    fixedAssetWarnings: ONE,
    fixedAssetWarningsCheckedAt: CHECKED,
    ...o,
  };
}

/** Focus, as the page asks for it: the selector's first target on the page. */
function watchFocus() {
  const doc = globalThis.document as unknown as {
    querySelector: (s: string) => unknown;
  };
  const saved = doc.querySelector;
  const focused: string[] = [];
  doc.querySelector = (sel: string) => {
    const ids = [...sel.matchAll(/data-test=["']?([\w-]+)/g)].map((m) => m[1]);
    const nodes = mountedNodes();
    const id = ids.find((x) => nodes.some((n) => n.props['data-test'] === x));
    return id
      ? { focus: () => focused.push(id), scrollIntoView: () => 0 }
      : null;
  };
  return { focused, restore: () => (doc.querySelector = saved) };
}

async function mountOn(file: string, id: string, api: Any, lang: Lang) {
  useSession(lang);
  return mountPage(path.join(pages, file), {
    route: `/a/${id}`,
    props: { id },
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
}
type Page = Awaited<ReturnType<typeof mountOn>>;
function type(m: Page, id: string, value: string) {
  const box = m.byTest(id)[0];
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const hd = box?.props[key];
    for (const f of Array.isArray(hd) ? hd : [hd])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
  }
}
const baseApi = () => ({
  listInbox: async () => ({ requests: [], waitingCount: 0 }),
  approvalSettings: async () => ({
    settings: {
      requireSecondApprover: false,
      purchaseOrderApprovalAbove: null,
    },
  }),
  view: async () => ({ rows: [], actions: [] }),
  waitingCount: async () => 0,
});

test('fa3 approval page: the note in place; Approve reads it again on every press', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    // What each read of the approval answers, in turn (the first: the load).
    const reads: (Any | Error)[] = [
      approvalRow(),
      // 1st press: changed (a second entry) — stops.
      approvalRow({
        fixedAssetWarnings: [
          unlinked([entry('JV-1001', '2000000.00'), entry('JV-1002', '1.00')]),
        ],
      }),
      // 2nd press: changed again (repeated change) — stops.
      approvalRow({ fixedAssetWarnings: [basis()] }),
      // 3rd press: unchanged but checked later — goes on to the confirmation.
      approvalRow({
        fixedAssetWarnings: [basis()],
        fixedAssetWarningsCheckedAt: '2026-05-01T04:00:00.000Z',
      }),
      // Confirm: gone — stops, the dialog closes.
      approvalRow({
        fixedAssetWarnings: undefined,
        fixedAssetWarningsCheckedAt: undefined,
      }),
      // 4th press: the read fails — unavailable, stops.
      new Error('network down (synthetic)'),
      // 5th press: unavailable again — the same, goes on.
      approvalRow({
        fixedAssetWarnings: undefined,
        fixedAssetWarningsUnavailable: { code: 'READ_FAILED' },
      }),
      // Confirm: appeared — stops.
      approvalRow(),
      // 6th press and Confirm: unchanged — sent.
      approvalRow(),
      approvalRow(),
      approvalRow(),
    ];
    let n = 0;
    const sent: Any[] = [];
    const api = {
      ...baseApi(),
      getApproval: async () => {
        const r = reads[Math.min(n++, reads.length - 1)];
        if (r instanceof Error) throw r;
        return { approval: r };
      },
      decide: async (_t: string, _id: string, body: Any) => {
        sent.push(body);
        return { replayed: false };
      },
    };
    const m = await mountOn('ApprovalDetail.vue', 'APR-4601', api, lang);
    const focus = watchFocus();
    try {
      await waitFor(() => m.byTest('approve').length > 0);
      t.ok(m.one('fa-warnings'), `${lang}: the note`);
      t.ok(m.before('fa-warnings', 'decide'), `${lang}: before the decision`);
      t.ok(m.one('approve-status'), `${lang}: the status line is there, empty`);
      t.equal(m.text('approve-status'), '', `${lang}: saying nothing yet`);
      type(m, 'reason', 'Checked the schedule (synthetic)');
      await settle();
      const press = async () => {
        focus.focused.length = 0;
        await m.click('approve');
        await settle(6);
      };
      const confirm = async () => {
        focus.focused.length = 0;
        await waitFor(() => m.byTest('confirm-send').length > 0);
        await m.click('confirm-send');
        await settle(6);
      };
      const status = () => plain(m.text('approve-status'));
      const dialogOpen = () =>
        m
          .byTest('confirm')
          .some((d) => d.props.open === true || d.props['data-decision']);

      await press();
      t.equal(
        status(),
        plain(w['fixedAssetWarning.changed.changed']),
        `${lang}: changed, said`
      );
      t.equal(
        m.byTest('fa-entry').length,
        2,
        `${lang}: the note shows the new read`
      );
      t.deepEqual(
        focus.focused,
        ['fa-warnings-heading'],
        `${lang}: focus on the note's heading`
      );
      t.notOk(dialogOpen(), `${lang}: no confirmation`);
      t.equal(sent.length, 0, `${lang}: nothing sent`);
      t.ok(
        m.one('approve') && !m.one('approve')!.props.disabled,
        `${lang}: Approve stays`
      );
      t.equal(
        m.byTest('reason')[0]?.props.modelValue ??
          m.byTest('reason')[0]?.props.value,
        'Checked the schedule (synthetic)',
        `${lang}: the reason kept`
      );

      await press();
      t.equal(
        m.byTest('fa-basis').length,
        1,
        `${lang}: repeated change: shown`
      );
      t.deepEqual(
        focus.focused,
        ['fa-warnings-heading'],
        `${lang}: focus again`
      );
      t.equal(sent.length, 0, `${lang}: still nothing sent`);

      await press();
      t.ok(
        dialogOpen(),
        `${lang}: unchanged (a later check time): the confirmation`
      );
      t.equal(status(), '', `${lang}: the line cleared`);

      await confirm();
      t.notOk(
        dialogOpen(),
        `${lang}: gone at Confirm: the confirmation closes`
      );
      t.equal(sent.length, 0, `${lang}: nothing sent`);
      t.equal(
        status(),
        plain(w['fixedAssetWarning.changed.gone']),
        `${lang}: gone, said`
      );
      t.notOk(m.one('fa-warnings'), `${lang}: the note is gone`);
      t.deepEqual(
        focus.focused,
        ['approve-status'],
        `${lang}: focus on the status line`
      );

      await press();
      t.equal(
        status(),
        plain(w['fixedAssetWarning.changed.unavailable']),
        `${lang}: a failed read: couldn't be checked, never no warning`
      );
      t.ok(
        m.one('fa-warnings-unavailable-heading'),
        `${lang}: the unavailable note`
      );
      t.deepEqual(
        focus.focused,
        ['fa-warnings-unavailable-heading'],
        `${lang}: focus on its heading`
      );
      t.equal(sent.length, 0, `${lang}: nothing sent`);

      await press();
      t.ok(dialogOpen(), `${lang}: unavailable again: the same, goes on`);
      await confirm();
      t.equal(
        status(),
        plain(w['fixedAssetWarning.changed.appeared']),
        `${lang}: appeared at Confirm, said`
      );
      t.equal(sent.length, 0, `${lang}: nothing sent`);
      t.deepEqual(
        focus.focused,
        ['fa-warnings-heading'],
        `${lang}: focus on the note`
      );

      await press();
      t.ok(dialogOpen(), `${lang}: the confirmation`);
      await confirm();
      t.equal(sent.length, 1, `${lang}: unchanged: sent once`);
      t.equal(sent[0]?.decision, 'approve', `${lang}: an approval`);
      t.equal(
        Object.keys(sent[0] ?? {}).some((k) => /fixedAsset|warning/i.test(k)),
        false,
        `${lang}: the decision carries nothing of the warning`
      );
    } finally {
      focus.restore();
      m.unmount();
    }
  }
  t.end();
});

test('fa3 approval page: Reject is never held; a cancel and an invoice read nothing more', async (t) => {
  let reads = 0;
  const sent: Any[] = [];
  const api = {
    ...baseApi(),
    getApproval: async () => {
      reads++;
      return {
        approval: approvalRow(
          reads > 1 ? { fixedAssetWarnings: [basis()] } : {}
        ),
      };
    },
    decide: async (_t: string, _id: string, body: Any) => {
      sent.push(body);
      return { replayed: false };
    },
  };
  const m = await mountOn('ApprovalDetail.vue', 'APR-4601', api, 'en');
  try {
    await waitFor(() => m.byTest('reject').length > 0);
    type(m, 'reason', 'Discard and match first (synthetic)');
    await settle();
    const before = reads;
    await m.click('reject');
    await waitFor(() => m.byTest('confirm-send').length > 0);
    await m.click('confirm-send');
    await settle(6);
    t.equal(sent[0]?.decision, 'reject', 'Reject sent');
    t.equal(
      reads - before,
      1,
      'no re-read before Reject (one read after, as before)'
    );
  } finally {
    m.unmount();
  }
  for (const [what, row] of [
    [
      'a cancel',
      approvalRow({
        action: 'cancel',
        fixedAssetWarnings: undefined,
        fixedAssetWarningsCheckedAt: undefined,
        documentStatus: 'Submitted',
      }),
    ],
    [
      'an invoice',
      approvalRow({
        schemaName: 'SalesInvoice',
        name: 'SINV-1',
        fixedAssetWarnings: undefined,
        fixedAssetWarningsCheckedAt: undefined,
      }),
    ],
  ] as [string, Any][]) {
    let r = 0;
    const p = await mountOn(
      'ApprovalDetail.vue',
      'APR-4601',
      {
        ...baseApi(),
        getApproval: async () => (r++, { approval: row }),
        decide: async () => ({ replayed: false }),
      },
      'en'
    );
    try {
      await waitFor(
        () => p.byTest('approve').length > 0 || p.byTest('decide').length > 0
      );
      t.notOk(p.one('fa-warnings'), `${what}: no note`);
      if (p.one('approve')) {
        type(p, 'reason', 'Fine (synthetic)');
        await settle();
        const at = r;
        await p.click('approve');
        await settle(4);
        t.equal(r, at, `${what}: Approve reads nothing more`);
      }
    } finally {
      p.unmount();
    }
  }
  t.end();
});

function batchRow(o: Record<string, unknown> = {}): Any {
  const item = (
    position: number,
    name: string,
    extra: Record<string, unknown> = {}
  ) => ({
    id: `APB-4601-0000${position}`,
    position,
    schemaName: 'JournalEntry',
    name,
    date: '2026-04-30',
    party: null,
    total: '2000000.00',
    currency: 'VND',
    contentHash: `${position}`.repeat(64),
    posted: null,
    importSource: null,
    claimReceipts: null,
    snapshot: {
      schemaName: 'JournalEntry',
      name,
      date: '2026-04-30',
      accounts: [
        { account: '6422 - Depreciation', debit: '2000000.00', credit: '0.00' },
        { account: ACC, debit: '0.00', credit: '2000000.00' },
      ],
    },
    ...extra,
  });
  return {
    id: 'APB-4601',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'a'.repeat(64),
    integrity: { ok: true },
    documents: 3,
    posted: 0,
    requestedBy: 'sample-agent',
    requestReason: 'April entries (synthetic)',
    requestedAt: '2026-05-01T02:00:00.000Z',
    draftedBy: 'sample-agent',
    decision: null,
    fixedAssetWarningsIn: { documents: 1, names: ['JV-4602'] },
    fixedAssetWarningsUnavailableIn: { documents: 1, names: ['JV-4603'] },
    items: [
      item(1, 'JV-4601'),
      item(2, 'JV-4602', {
        fixedAssetWarnings: [
          unlinked(
            [entry('JV-4601', '2000000.00', { posted: false, inBatch: true })],
            {
              postedAmount: '0.00',
              inBatchAmount: '2000000.00',
            }
          ),
        ],
        fixedAssetWarningsCheckedAt: CHECKED,
      }),
      item(3, 'JV-4603', {
        fixedAssetWarningsUnavailable: { code: 'READ_FAILED' },
        fixedAssetWarningsCheckedAt: CHECKED,
      }),
    ],
    summary: {
      documents: 3,
      bySchema: { JournalEntry: 3 },
      dateRange: { from: '2026-04-30', to: '2026-04-30' },
      accounts: [
        { account: '6422 - Depreciation', debit: '6000000.00', credit: '0.00' },
        { account: ACC, debit: '0.00', credit: '6000000.00' },
      ],
      totals: { debit: '6000000.00', credit: '6000000.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    ...o,
  };
}

test('fa3 batch page: the summary title says "booked twice" only when an item can be (verifier fa3 interim 2, D)', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const first = batchRow();
    const basisOnly = batchRow({
      items: first.items.map((i: Any) =>
        i.position === 2 ? { ...i, fixedAssetWarnings: [basis()] } : i
      ),
    });
    for (const [what, row, key] of [
      ['an unlinked warning', first, 'fixedAssetWarning.title'],
      ['basis warnings only', basisOnly, 'fixedAssetWarning.titleBasis'],
    ] as const) {
      const api = {
        ...baseApi(),
        getBatch: async () => ({ batch: row }),
        getBatchItems: async () => ({ batch: row }),
      };
      const m = await mountOn('BatchDetail.vue', 'APB-4601', api, lang);
      try {
        await waitFor(() => m.byTest('batch-fa-heading').length > 0);
        t.equal(
          flat(m.one('batch-fa-heading')),
          plain(w[key]),
          `${lang}, ${what}: ${key}`
        );
      } finally {
        m.unmount();
      }
    }
  }
  t.end();
});

test('fa3 batch page: the summary apart, each item’s note, and Approve’s re-read', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const first = batchRow();
    const goneFrom2 = batchRow({
      fixedAssetWarningsIn: undefined,
      items: first.items.map((i: Any) =>
        i.position === 2
          ? {
              ...i,
              fixedAssetWarnings: undefined,
              fixedAssetWarningsCheckedAt: undefined,
            }
          : i
      ),
    });
    const itemReads = [goneFrom2, goneFrom2, goneFrom2];
    let n = 0;
    const sent: Any[] = [];
    const api = {
      ...baseApi(),
      // Both are read from the same books: the page's own follows.
      getBatch: async () => ({ batch: n ? goneFrom2 : first }),
      getBatchItems: async () => ({
        batch: itemReads[Math.min(n++, itemReads.length - 1)],
      }),
      decide: async (_t: string, _id: string, body: Any) => {
        sent.push(body);
        return { replayed: false };
      },
    };
    const m = await mountOn('BatchDetail.vue', 'APB-4601', api, lang);
    const focus = watchFocus();
    try {
      await waitFor(() => m.byTest('approve').length > 0);
      t.equal(
        flat(m.one('batch-fa-warnings')).includes(
          plain(fill(w['fixedAssetWarning.batchIn'], { count: 1 }))
        ),
        true,
        `${lang}: the count of drafts warned`
      );
      t.deepEqual(
        m.byTest('batch-fa-jump').map((b) => flat(b)),
        ['JV-4602'],
        `${lang}: each named, a jump`
      );
      t.deepEqual(
        m.byTest('batch-fa-unavailable-jump').map((b) => flat(b)),
        ['JV-4603'],
        `${lang}: the unchecked apart`
      );
      t.equal(
        m.where('data-state', 'warned').length,
        1,
        `${lang}: one item's warning note`
      );
      t.equal(
        m.where('data-state', 'unavailable').length,
        1,
        `${lang}: one item's unavailable note`
      );
      t.equal(
        m.where('data-in-batch', 'yes').length,
        1,
        `${lang}: the same-batch entry marked`
      );
      t.ok(
        hasSteps(
          flat(m.where('data-state', 'warned')[0]),
          lang,
          'none',
          'batch',
          IN_BATCH
        ),
        `${lang}: the batch way out`
      );
      type(m, 'reason', 'Checked (synthetic)');
      await settle();
      focus.focused.length = 0;
      await m.click('approve');
      await settle(6);
      t.equal(
        plain(m.text('approve-status')),
        plain(w['fixedAssetWarning.changed.changed']),
        `${lang}: one draft's warning gone, another still unavailable: changed`
      );
      t.notOk(m.one('batch-fa-warnings'), `${lang}: the summary follows`);
      t.ok(m.one('batch-fa-unavailable'), `${lang}: the unavailable stays`);
      t.deepEqual(
        focus.focused,
        ['batch-fa-unavailable-heading'],
        `${lang}: focus on the summary`
      );
      t.equal(sent.length, 0, `${lang}: nothing sent`);
      focus.focused.length = 0;
      await m.click('approve');
      await settle(6);
      await waitFor(() => m.byTest('confirm-send').length > 0);
      await m.click('confirm-send');
      await settle(6);
      t.equal(sent.length, 1, `${lang}: unchanged twice: sent`);
    } finally {
      focus.restore();
      m.unmount();
    }
  }
  t.end();
});

test('fa3 draft page: the note under the draft notice; none once posted', async (t) => {
  const doc = (status: string, o: Record<string, unknown> = {}) => ({
    document: {
      schemaName: 'JournalEntry',
      name: 'JV-4601',
      status,
      date: '2026-04-30',
      entryType: 'Depreciation Entry',
      accounts: [
        {
          account: '6422 - Depreciation',
          debit: '2000000.00',
          credit: '0.00',
          asset: 'TS-W',
        },
        { account: ACC, debit: '0.00', credit: '2000000.00', asset: 'TS-W' },
      ],
      ...o,
    },
    approvals: [],
    batches: [],
  });
  const at = async (payload: Any, lang: Lang = 'en') => {
    useSession(lang);
    const m = await mountPage(path.join(pages, 'DocumentPage.vue'), {
      route: '/doc/JournalEntry/JV-4601',
      props: { schemaName: 'JournalEntry', name: 'JV-4601' },
      mocks: {
        'lib/useApi': {
          api: {
            ...baseApi(),
            view: async (_tk: string, n: string) =>
              n.startsWith('document/') ? payload : { rows: [], actions: [] },
          },
          token: () => 'synthetic-token',
          handleError: String,
        },
        'lib/build': { checkBuild: async () => false },
        'lib/download': { ...download },
        'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
        'lib/agentAccess': { ...agentAccess },
      },
    });
    await settle(8);
    return m;
  };
  for (const lang of LANGS) {
    const w = words(lang);
    const m = await at(
      doc('Draft', {
        fixedAssetWarnings: ONE,
        fixedAssetWarningsCheckedAt: CHECKED,
      }),
      lang
    );
    try {
      await waitFor(() => m.byTest('fa-warnings').length > 0);
      t.equal(
        m.where('data-state', 'warned').length,
        1,
        `${lang}: a draft: the note`
      );
      const text = flat(m.one('fa-warnings'));
      t.ok(
        hasSteps(text, lang, 'none', 'draft'),
        `${lang}: the draft's way out`
      );
      t.ok(
        text.includes(
          plain(w['fixedAssetWarning.checkedDraft'].split('{time}')[0])
        ),
        `${lang}: when it was last checked`
      );
      t.notOk(
        text.includes(
          plain(w['fixedAssetWarning.checked'].split('{time}')[1] ?? '@@')
        ),
        `${lang}: no Approve sentence on the draft page`
      );
    } finally {
      m.unmount();
    }
  }
  const un = await at(
    doc('Draft', {
      fixedAssetWarningsUnavailable: { code: 'READ_FAILED' },
      fixedAssetWarningsCheckedAt: CHECKED,
    })
  );
  try {
    await waitFor(() => un.byTest('fa-warnings').length > 0);
    t.equal(
      un.where('data-state', 'unavailable').length,
      1,
      'unavailable: the short note'
    );
    t.notOk(flat(un.one('fa-warnings')).includes('READ_FAILED'), 'no code');
  } finally {
    un.unmount();
  }
  for (const status of ['Submitted', 'Cancelled']) {
    const m = await at(doc(status, { fixedAssetWarnings: ONE }));
    try {
      await waitFor(
        () => m.byTest('fa-warnings').length > 0 || m.root.children.length > 0
      );
      await settle(4);
      t.notOk(m.one('fa-warnings'), `${status}: no note`);
    } finally {
      m.unmount();
    }
  }
  t.end();
});

test('fa3: globals taken back', (t) => {
  takeBack(t, before, shared);
});
