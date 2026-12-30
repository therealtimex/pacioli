/**
 * Task fa2b (issue 246 round 2b): the owner's match screen on the Fixed
 * asset register (plan team/task/fa2b/plan.md, the lead's 12 amendments).
 *
 * - The lib: composite keys (amendment 10); kind-aware states (1); exact
 *   amounts by size, reversals included (5); the duplicate warning's scope
 *   and its reset signature, and the body's acknowledge (4); freshness
 *   beyond the fingerprint (2); history newest first (6); refusals,
 *   APPROVER_NAME_MISMATCH with the owner's name (8).
 * - The words: every key the screen uses, in en, vi and pl, with the same
 *   placeholders; counts through tn; the conflict, the lapsed list and the
 *   decider's name say what is true (7, 8, addendum 1 condition 4).
 * - The page, mounted on the views the task rig served: the banner per
 *   kind (1); a viewer reads with no controls and no period-lock read
 *   (11); a review: suggestion, impacts, the fund dimensions (9), the
 *   duplicate tick and its reset (4), the closed period, one POST for a
 *   double Confirm, the exact body; a conflict (ENTRY_CHANGED, a refresh,
 *   another person's partial match) keeps the note, wants a re-check and
 *   never sends the stale read (2, 3); the owner-name refusal (8); the
 *   same entry under two accounts (10); a partial take-back's words (12);
 *   a failed matches read leaves the register; a register that ties shows
 *   no section.
 *
 * Synthetic data only (rule 9): the rig's made-up company.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { LANGUAGES, translate } from '../src/lib/i18n';
import * as focusHeading from '../src/lib/focusHeading';
import {
  INELIGIBLE_REASONS,
  LAPSE_REASONS,
  REFUSAL_REASONS,
  bannerLines,
  checkReview,
  duplicateWarning,
  freshness,
  matchBody,
  matchOnlyAccounts,
  matchSections,
  noLapsedLeft,
  prefill,
  readAmount,
  readMark,
  registerWithoutTakenBack,
  refusalOf,
  reviewKey,
  sectionId,
  sortedHistory,
  stateLineKey,
  stillSuggested,
  stateWordKey,
  summary,
  withoutTakenBack,
} from '../src/lib/fixedAssetMatches';
import type {
  CandidateView,
  FixedAssetMatchesView,
  HistoryView,
} from '../src/lib/fixedAssetMatches';
import type { FixedAssetRegister } from '../src/lib/assets';
import {
  A2142,
  FA_MATCHES,
  FA_REGISTER,
  faMatchOnly,
} from '../gallery/sample/fixedAssetMatches';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  noop,
  settle,
  textOf,
  waitFor,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAGE = path.resolve(__dirname, '../src/pages/FixedAssets.vue');
const SRC = path.resolve(__dirname, '../src');
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const matchesView = (): FixedAssetMatchesView => clone(FA_MATCHES);
const registerView = (): FixedAssetRegister => clone(FA_REGISTER);
const A2141 = '2141 - Hao mòn TSCĐ hữu hình';
const A2143 = '2143 - Hao mòn TSCĐ vô hình';
const OWNER = 'Nguyễn Thị Lan (chủ, synthetic)';
const entryOf = (m: FixedAssetMatchesView, account: string, entry: string) =>
  m.accounts
    .find((a) => a.account === account)!
    .entries.find((e) => e.entry === entry)!;
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

/* ================================================================ lib */

test('fa2b lib: composite keys; the same entry under two accounts differs (amendment 10)', (t) => {
  const a = reviewKey(A2141, 'JV-1016');
  const b = reviewKey(A2143, 'JV-1016');
  t.notEqual(a, b, 'two accounts, two keys');
  t.equal(a, reviewKey(A2141, 'JV-1016'), 'stable');
  t.ok(/^[A-Za-z][\w-]*$/.test(a), `a valid id: ${a}`);
  t.end();
});

test('fa2b lib: an asset account never says entries name no asset (amendment 1)', (t) => {
  t.equal(
    stateWordKey('asset', 'unreconciled', false),
    'assets.match.state.assetDiffers'
  );
  t.equal(stateLineKey('asset', 'unreconciled'), 'assets.match.line.asset');
  t.equal(
    stateWordKey('accumulated', 'unreconciled', false),
    'assets.match.state.unreconciled'
  );
  t.equal(
    stateWordKey('asset', 'reconciled', true),
    'assets.match.state.reconciled'
  );
  const lines = bannerLines(registerView(), matchesView());
  const asset = lines.find((l) => l.kind === 'asset')!;
  t.equal(asset.reviewCount, 0, 'the asset account offers no review');
  t.equal(asset.section, null, 'and no section');
  const acc = lines.find((l) => l.account === A2141)!;
  t.equal(acc.reviewCount, 9, '2141: its 9 listed entries');
  t.equal(acc.lapsedCount, 1, 'and its lapsed match');
  t.deepEqual(
    matchSections(registerView(), matchesView()).map((s) => s.account),
    [A2141, A2143],
    'a section per accumulated account, tie order'
  );
  t.end();
});

test('fa2b lib: amounts are exact; a reversal compares by size (amendment 5)', (t) => {
  t.deepEqual(readAmount(' 2 000 000 ', 0), {
    ok: true,
    value: '2000000',
    units: 2000000n * 10n ** 12n,
  });
  t.equal(
    (readAmount('\u22122000000', 0) as Any).value,
    '-2000000',
    'a typed minus sign'
  );
  const taken = (text: string, decimals: number) => {
    const a = readAmount(text, decimals);
    return a.ok ? a.value : a.reason;
  };
  t.deepEqual(
    ['2,000,000', '500.000', '-500.000', '-', '', '500.00'].map((x) =>
      taken(x, 0)
    ),
    ['2000000', '500000', '-500000', 'shape', 'empty', 'decimals'],
    'thousands set apart, in đồng'
  );
  t.deepEqual(
    [taken('1.234', 2), taken('1.234', 3), taken('1,234', 3)],
    ['shape', '1.234', 'shape']
  );
  t.deepEqual(readAmount('1.5', 0), { ok: false, reason: 'decimals' });
  t.equal((readAmount('1.50', 2) as Any).ok, true);
  const rev = entryOf(matchesView(), A2141, 'JV-1015');
  t.equal(rev.remaining, '-2000000.00');
  const row = (amount: string) => [{ asset: 'TS-A', amount }];
  const part = summary(rev, row('-1000000'), 0);
  t.deepEqual(
    [part.partial, part.over, part.left],
    [true, false, '-1000000.00'],
    'a partial reversal'
  );
  const exact = summary(rev, row('-2000000'), 0);
  t.deepEqual(
    [exact.partial, exact.over, exact.left],
    [false, false, '0.00'],
    'an exact reversal'
  );
  const over = summary(rev, row('-3000000'), 0);
  t.deepEqual([over.partial, over.over], [false, true], 'an over-reversal');
  const opts = {
    acknowledged: false,
    note: 'Bảng tính khấu hao (synthetic)',
    decimals: 0,
  };
  t.ok(
    checkReview(rev, row('-3000000'), opts).some(
      (x) => x.key === 'assets.match.err.over'
    ),
    'over-reversal refused before the POST'
  );
  t.ok(
    checkReview(rev, row('1000000'), opts).some(
      (x) => x.key === 'assets.match.err.signReversal'
    ),
    'a positive amount on a reversal: a sign error'
  );
  const dep = entryOf(matchesView(), A2141, 'JV-1005');
  t.ok(
    checkReview(
      dep,
      [
        { asset: 'TS-A', amount: '-1000000' },
        { asset: 'TS-B', amount: '1000000' },
      ],
      opts
    ).some((x) => x.key === 'assets.match.err.signDepreciation'),
    'mixed signs: a client error before the POST'
  );
  t.end();
});

test('fa2b lib: the duplicate warning is positive allocations only, resets with its population, and the body acknowledges only when shown and ticked (amendment 4)', (t) => {
  const c = entryOf(matchesView(), A2141, 'JV-1014');
  // A second asset with a booked month, so adding and removing it changes
  // the warned population.
  c.eligible.find((e) => e.asset === 'TS-C')!.duplicate = {
    amount: '1000000.00',
    entries: [{ entry: 'JV-1011', amount: '1000000.00', matched: true }],
  };
  const a = duplicateWarning(c, [{ asset: 'TS-A', amount: '2000000' }], 0);
  t.deepEqual(
    a.assets.map((e) => e.asset),
    ['TS-A'],
    'TS-A warned'
  );
  const plusC = duplicateWarning(
    c,
    [
      { asset: 'TS-A', amount: '1000000' },
      { asset: 'TS-C', amount: '500000' },
    ],
    0
  );
  t.notEqual(
    plusC.signature,
    a.signature,
    'adding a warned asset changes the signature (the tick resets)'
  );
  const plusB = duplicateWarning(
    c,
    [
      { asset: 'TS-A', amount: '1000000' },
      { asset: 'TS-B', amount: '500000' },
    ],
    0
  );
  t.equal(plusB.signature, a.signature, 'adding an unwarned asset keeps it');
  t.equal(
    duplicateWarning(c, [{ asset: 'TS-B', amount: '1' }], 0).signature,
    '',
    'removing the warned asset clears it'
  );
  const rev = entryOf(matchesView(), A2141, 'JV-1015');
  rev.eligible.find((e) => e.asset === 'TS-A')!.duplicate = {
    amount: '2000000.00',
    entries: [{ entry: 'JV-1013', amount: '2000000.00', matched: false }],
  };
  t.deepEqual(
    duplicateWarning(rev, [{ asset: 'TS-A', amount: '-2000000' }], 0).assets,
    [],
    'a reversal is never warned'
  );
  const note = 'Bảng tính khấu hao 2026 (synthetic)';
  t.notOk(
    checkReview(rev, [{ asset: 'TS-A', amount: '-2000000' }], {
      acknowledged: false,
      note,
      decimals: 0,
    }).some((x) => x.field === 'acknowledge'),
    'nor asked to acknowledge'
  );
  const body = (ack: boolean, cand: CandidateView, amount: string) =>
    matchBody(A2141, cand, [{ asset: 'TS-A', amount }], {
      acknowledged: ack,
      note,
      decimals: 0,
      approverId: OWNER,
    }) as Any;
  t.deepEqual(
    body(true, c, '2000000').acknowledge,
    ['DUPLICATE_PERIOD'],
    'shown and ticked: sent'
  );
  t.equal(
    body(false, c, '2000000').acknowledge,
    undefined,
    'not ticked: not sent'
  );
  t.equal(
    body(true, rev, '-2000000').acknowledge,
    undefined,
    'not shown (a reversal): not sent, ticked or not'
  );
  const b = body(true, c, '2000000');
  t.deepEqual(
    Object.keys(b),
    [
      'answer',
      'entry',
      'account',
      'fingerprint',
      'entryAmount',
      'allocations',
      'acknowledge',
      'note',
      'approverId',
      'approverKind',
    ],
    'the body'
  );
  t.equal(b.approverKind, 'human');
  t.equal(b.fingerprint, c.content!.fingerprint);
  t.equal(b.entryAmount, '3500000.00');
  t.end();
});

test('fa2b lib: freshness is the fingerprint, remaining, matchable and notMatchable (amendment 2)', (t) => {
  const c = entryOf(matchesView(), A2141, 'JV-1006');
  const mark = readMark(c);
  t.equal(freshness(mark, clone(c)), 'same');
  t.equal(freshness(mark, undefined), 'gone');
  const fp = clone(c);
  fp.content!.fingerprint = 'f'.repeat(64);
  t.equal(freshness(mark, fp), 'changed', 'the fingerprint');
  const rem = clone(c);
  rem.remaining = '1000000.00';
  t.equal(freshness(mark, rem), 'changed', 'the remaining amount');
  const part = clone(c);
  part.matchable = false;
  part.notMatchable = 'MATCH_EXISTS';
  t.equal(freshness(mark, part), 'changed', 'matched in part by someone else');
  t.equal(
    freshness(mark, { ...clone(c), remaining: '2000000' }),
    'same',
    'the same amount however written'
  );
  t.end();
});

test('fa2b lib: history newest first, a stable tie-break (amendment 6)', (t) => {
  // The merged view promises no order (the lead's amendment 6): oldest
  // first here, as rows are inserted.
  const served = [...matchesView().accounts[0].history].sort((a, b) =>
    a.decidedAt!.localeCompare(b.decidedAt!)
  );
  t.equal(served[0].entry, 'JV-1010', 'given oldest first');
  const sorted = sortedHistory(served);
  t.equal(sorted[0].id, served[served.length - 1].id, 'shown newest first');
  const same = '2026-12-21T15:00:00.000Z';
  const h = (id: string): HistoryView => ({
    ...served[0],
    id,
    decidedAt: same,
  });
  t.deepEqual(
    sortedHistory([h('x-0001'), h('x-0003'), h('x-0002')]).map((x) => x.id),
    ['x-0003', 'x-0002', 'x-0001'],
    'the same time: by the id, newest first'
  );
  t.end();
});

test('fa2b lib: refusals: the owner name, a conflict, a known reason, the fallback (amendment 8)', (t) => {
  const nameOf = (a: string) => `${a} name`;
  const m = refusalOf(
    'APPROVER_NAME_MISMATCH',
    { field: 'approverId', ownerApproverName: OWNER },
    'JV-1014',
    nameOf
  );
  t.equal(m.key, 'assets.match.refused.nameMismatch');
  t.equal(m.params.name, OWNER);
  t.equal(
    refusalOf(
      'CONFLICT',
      { reason: 'ENTRY_CHANGED', field: 'fingerprint' },
      'JV-1014',
      nameOf
    ).changed,
    true
  );
  const d = refusalOf(
    'VALIDATION_ERROR',
    {
      reason: 'DUPLICATE_PERIOD',
      field: 'acknowledge',
      asset: 'TS-A',
      entries: ['JV-1013'],
    },
    'JV-1014',
    nameOf
  );
  t.equal(d.key, 'assets.match.refused.DUPLICATE_PERIOD');
  t.equal(d.field, 'acknowledge');
  t.equal(d.params.asset, 'TS-A name');
  t.equal(
    refusalOf(
      'VALIDATION_ERROR',
      { reason: 'SOMETHING_NEW' },
      'JV-1014',
      nameOf
    ).fallback,
    true
  );
  t.end();
});

/* ============================================================== words */

const packs = Object.fromEntries(
  LANGUAGES.map((l) => [l.code, l.messages as Record<string, string>])
) as Record<'en' | 'vi' | 'pl', Record<string, string>>;
const COUNT = /\.(one|few|many|other)$/;
const ph = (s: string) =>
  [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join(' ');
const mine = (lang: 'en' | 'vi' | 'pl') =>
  Object.keys(packs[lang]).filter((k) => k.startsWith('assets.match.'));

test('fa2b words: every key in en, vi and pl with the same placeholders; counts in each language’s forms', (t) => {
  const base = (k: string) => k.replace(COUNT, '');
  const enBase = new Set(mine('en').map(base));
  for (const lang of ['vi', 'pl'] as const) {
    const theirs = new Set(mine(lang).map(base));
    t.deepEqual(
      [...theirs].sort(),
      [...enBase].sort(),
      `${lang}: the same keys`
    );
    for (const k of mine(lang)) {
      const e = packs.en[k] ?? packs.en[`${base(k)}.other`];
      t.equal(ph(packs[lang][k]), ph(e), `${lang} ${k}: placeholders`);
    }
  }
  const counted = [
    'assets.match.reviewLink',
    'assets.match.line.lapsed',
    'assets.match.review.notOffered',
    'assets.match.history.title',
  ];
  const forms = {
    en: ['one', 'other'],
    vi: ['other'],
    pl: ['one', 'few', 'many', 'other'],
  };
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const k of counted)
      for (const f of forms[lang])
        t.ok(packs[lang][`${k}.${f}`], `${lang} ${k}.${f}`);
  t.deepEqual(
    [
      ...new Set(
        mine('en')
          .filter((k) => COUNT.test(k))
          .map((k) => k.replace(COUNT, ''))
      ),
    ].sort(),
    [...counted].sort(),
    'only the counted keys end in a plural form'
  );
  t.end();
});

test('fa2b words: every key the screen names exists, dynamic families included', (t) => {
  const files = [
    'components/AssetMatchSection.vue',
    'pages/FixedAssets.vue',
    'lib/fixedAssetMatches.ts',
  ];
  const used = new Set<string>();
  for (const f of files)
    for (const m of fs
      .readFileSync(path.join(SRC, f), 'utf8')
      .matchAll(/'(assets\.match\.[\w.]+)'/g))
      if (!m[1].endsWith('.')) used.add(m[1]);
  for (const r of REFUSAL_REASONS) used.add(`assets.match.refused.${r}`);
  for (const r of INELIGIBLE_REASONS) used.add(`assets.match.ineligible.${r}`);
  for (const r of LAPSE_REASONS) used.add(`assets.match.lapsed.${r}`);
  for (const s of [
    'reconciled',
    'unreconciled',
    'contradicted',
    'indeterminate',
    'assetDiffers',
  ])
    used.add(`assets.match.state.${s}`);
  for (const s of ['unreconciled', 'contradicted', 'indeterminate', 'asset'])
    used.add(`assets.match.line.${s}`);
  for (const n of [
    'OPENING_ENTRY',
    'HAND_BOOKED_DISPOSAL',
    'NOT_JOURNAL_ENTRY',
    'MATCH_LAPSED',
  ])
    used.add(`assets.match.not.${n}`);
  const missing = [...used].filter(
    (k) => !(k in packs.en) && !(`${k}.other` in packs.en)
  );
  t.deepEqual(missing, [], `${used.size} keys, none missing`);
  t.end();
});

test('fa2b words: what the conflict, the lapsed list and the decider line say (amendments 7, 8; addendum 1 condition 4)', (t) => {
  const changed = packs.en['assets.match.refused.changed'];
  t.ok(/posted record/.test(changed), 'en: the posted record changed');
  t.notOk(/\bline/i.test(changed), 'en: no visible line difference implied');
  t.ok(/check it/.test(changed), 'en: check the fresh state');
  t.ok(
    /sổ đã ghi/.test(packs.vi['assets.match.refused.changed']),
    'vi: the posted record'
  );
  t.ok(
    /zaksięgowanie/.test(packs.pl['assets.match.refused.changed']),
    'pl: the posted record'
  );
  t.ok(
    /as they are now, not as at the date above/.test(
      packs.en['assets.match.lapsed.current']
    ),
    'en: checked against the books now'
  );
  t.ok(
    /sổ sách hiện tại, không theo ngày đã chọn/.test(
      packs.vi['assets.match.lapsed.current']
    ),
    'vi'
  );
  t.ok(
    /w obecnym stanie, nie na wybrany wyżej dzień/.test(
      packs.pl['assets.match.lapsed.current']
    ),
    'pl'
  );
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const all = mine(lang)
      .map((k) => packs[lang][k])
      .join('\n');
    t.notOk(
      /Delegate|\bagent\b|người được ủy quyền|Delegat/i.test(all),
      `${lang}: no Delegate or agent decides`
    );
  }
  t.ok(
    /own decision/.test(packs.en['assets.match.review.yourName']),
    'en: a person’s own decision'
  );
  t.ok(
    /{name}/.test(packs.en['assets.match.refused.nameMismatch']),
    'the owner’s name is said'
  );
  t.ok(
    /names no asset again/.test(packs.en['assets.match.said.backPartial']),
    'a partial take-back: that amount (amendment 12)'
  );
  t.end();
});

/* =============================================================== page */

let session: typeof import('../src/lib/session') | null = null;
let before: Record<string, unknown> | null = null;
function signIn(role: 'approver' | 'viewer', lang: 'en' | 'vi' | 'pl' = 'en') {
  if (!session) {
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before = { ...session.session };
  }
  Object.assign(session.session, {
    role,
    name: role === 'approver' ? OWNER : 'Kế toán xem (synthetic)',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Công ty mẫu (synthetic)', currency: 'VND' },
  });
}

interface Server {
  matches: () => FixedAssetMatchesView | Promise<FixedAssetMatchesView>;
  register: () => FixedAssetRegister | Promise<FixedAssetRegister>;
  post: (body: Any) => Promise<unknown>;
  lock: () => Promise<unknown>;
  /** fa2b v6: the cooperative's book served with a register answer. */
  book?: (r: FixedAssetRegister) => Any;
}
function stub(over: Partial<Server> = {}) {
  const s: Server = {
    matches: matchesView,
    register: registerView,
    post: async () => ({ success: true }),
    lock: async () => ({ periodLock: { lockDate: '2026-09-30' } }),
    ...over,
  };
  const calls: { name: string; view?: string; body?: Any }[] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return async (...args: unknown[]) => {
          if (name === 'view') {
            const view = String(args[1]);
            calls.push({ name: 'view', view });
            if (view === 'fixed-asset-matches')
              return { fixedAssetMatches: await s.matches() };
            if (view === 'fixed-assets') {
              const r = await s.register();
              return s.book
                ? { fixedAssets: r, indivisibleBook: s.book(r) }
                : { fixedAssets: r };
            }
            return {};
          }
          if (name === 'fixedAssetMatch') {
            calls.push({ name, body: clone(args[1]) });
            const out = (await s.post(args[1])) as Any;
            // An accepted answer always holds the decision (task fa6: one
            // without it is no answer, testFixedAssetTakeBackNamed246Ui).
            return out?.success === true && !('match' in out)
              ? {
                  match: { id: 'recorded', action: (args[1] as Any).answer },
                  ...out,
                }
              : out;
          }
          if (name === 'periodLock') {
            calls.push({ name });
            return s.lock();
          }
          calls.push({ name: String(name) });
          return {};
        };
      },
    }
  );
  return { api, calls, s };
}
const focused: string[] = [];
/** fa2b v5: focusAfterIfStill calls, with the place they guard. */
const stillFocused: { sel: string; from: string }[] = [];
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
  'lib/focusHeading': {
    ...focusHeading,
    focusAfter: async (sel: string) => {
      focused.push(sel);
      return true;
    },
    // fa2b v6: the harness has no real focus, so a guarded focus counts as
    // a focus here (focus "still where the action left it"); the place it
    // guards is kept in stillFocused, and the guard itself is pinned with
    // the real helper in the lib test.
    focusAfterIfStill: async (sel: string, from: string) => {
      stillFocused.push({ sel, from });
      focused.push(sel);
      return true;
    },
  },
});
async function open(
  role: 'approver' | 'viewer',
  over: Partial<Server> = {},
  lang: 'en' | 'vi' | 'pl' = 'en',
  route = '/assets?asOf=2026-12-21'
) {
  signIn(role, lang);
  focused.length = 0;
  stillFocused.length = 0;
  const st = stub(over);
  const m = await mountPage(PAGE, {
    route,
    mocks: mocks(st.api),
  });
  await waitFor(
    () =>
      m.byTest('match-section').length > 0 ||
      m.byTest('matches-error').length > 0 ||
      m.byTest('assets-ties').length > 0 ||
      m.byTest('assets-none').length > 0
  );
  await settle();
  return { m, ...st };
}
const row = (m: Any, entry: string, account = A2141) =>
  m
    .byTest('match-entry')
    .find(
      (n: TestNode) =>
        n.props['data-entry'] === entry && sectionOf(n) === account
    ) as TestNode | undefined;
function sectionOf(n: TestNode): string | null {
  for (let x: TestNode | null = n; x; x = x.parent)
    if (x.props['data-test'] === 'match-section')
      return String(x.props['data-account']);
  return null;
}
const within = (n: TestNode | undefined | null, id: string) =>
  n ? allNodes(n).filter((x) => x.props['data-test'] === id) : [];
async function call(n: TestNode | undefined, prop: string, arg: unknown) {
  const h = n?.props[prop];
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') await f(arg);
  await settle();
}
const press = (n: TestNode | undefined) =>
  call(n, 'onClick', { preventDefault: noop });
const choose = (n: TestNode | undefined, value: string) =>
  call(n, 'onChange', { target: { value } });
const type = (n: TestNode | undefined, value: string) =>
  call(n, 'onInput', { target: { value } });
async function tick(n: TestNode | undefined, on: boolean) {
  if (!n) return;
  (n as Any).checked = on;
  for (const h of ((n as Any).listeners?.change ?? []) as ((
    e: unknown
  ) => void)[])
    h({ target: n });
  await settle();
}
const submit = (m: Any) =>
  call(m.one('match-form'), 'onSubmit', { preventDefault: noop });
async function review(m: Any, entry: string) {
  await press(within(row(m, entry), 'match-review')[0]);
  await waitFor(() => !!m.one('match-detail'));
}

test('fa2b page: the banner per kind, the Review link only for an accumulated account with entries; one period-lock read (amendments 1, 11)', async (t) => {
  const { m, calls } = await open('approver', {
    matches: () => {
      const v = matchesView();
      v.accounts[0].history.reverse(); // oldest first, as rows are inserted
      return v;
    },
  });
  try {
    const lines = m.byTest('assets-state-line');
    const asset = lines.find((n: TestNode) => n.props['data-kind'] === 'asset');
    t.ok(asset, 'the asset account has its line');
    t.notOk(
      /name no asset|naming no asset/.test(flat(asset)),
      'never "entries name no asset" on an asset account'
    );
    t.equal(
      within(asset, 'assets-review-link').length,
      0,
      'and no Review link'
    );
    const acc = lines.find(
      (n: TestNode) => n.props['data-kind'] === 'accumulated'
    );
    t.ok(
      /naming no asset/.test(flat(acc)),
      'the accumulated account names its cause'
    );
    t.equal(
      m.byTest('assets-review-link').length,
      2,
      'a link per accumulated account with entries'
    );
    const tieWords = m.byTest('tie-state').map(flat);
    t.ok(
      tieWords.includes(en('assets.match.state.assetDiffers')),
      'tie row: the asset account doesn’t tie'
    );
    t.notOk(
      tieWords.some((w: string, i: number) => i === 0 && /no asset/.test(w)),
      'its word names no cause'
    );
    t.equal(
      calls.filter((c) => c.name === 'periodLock').length,
      1,
      'the approver’s page reads the lock once'
    );
    t.ok(
      m.one('match-lapsed-current'),
      'the lapsed list says it is current (amendment 7)'
    );
    const hist = m.byTest('match-history-item').map(flat);
    t.equal(hist.length, 3, 'three earlier decisions');
    t.ok(
      /JV-1012/.test(hist[0]) && /JV-1010/.test(hist[2]),
      'shown newest first (amendment 6)'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: a viewer reads everything, with no controls and no period-lock read (amendment 11)', async (t) => {
  const { m, calls } = await open('viewer');
  try {
    t.equal(m.byTest('match-review').length, 0, 'no Review');
    t.equal(m.byTest('match-take-back').length, 0, 'no Take back');
    t.ok(m.byTest('match-details').length >= 9, 'Details on every entry');
    t.equal(
      calls.filter((c) => c.name === 'periodLock').length,
      0,
      'no period-lock read'
    );
    await press(within(row(m, 'JV-1005'), 'match-details')[0]);
    t.ok(m.one('match-readonly'), 'read-only details open');
    t.equal(m.byTest('match-form').length, 0, 'never a form');
    t.ok(m.one('match-readonly-suggestion'), 'the suggestion as a suggestion');
    t.equal(
      calls.filter((c) => c.name === 'fixedAssetMatch').length,
      0,
      'nothing posted'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: a failed lock read breaks nothing; a failed matches read leaves the register (amendment 11)', async (t) => {
  const { m } = await open('approver', {
    lock: async () => {
      throw new ApiError(503, 'UNAVAILABLE', 'busy');
    },
    matches: () => {
      throw new ApiError(503, 'UNAVAILABLE', 'busy');
    },
  });
  try {
    await waitFor(() => !!m.one('matches-error'));
    t.ok(m.one('matches-error'), 'the matches failure, said');
    t.ok(m.one('matches-retry'), 'with Try again');
    t.ok(m.byTest('asset-row').length === 5, 'the register is still there');
    t.equal(m.byTest('match-section').length, 0, 'no section from nothing');
  } finally {
    m.unmount();
  }
});

test('fa2b page: a review: lines as posted with fund dimensions, impacts, the duplicate tick (reset on add/remove), the closed period, the exact body, one POST for a double Confirm (amendments 4, 9)', async (t) => {
  let release: (v: unknown) => void = noop;
  const { m, calls } = await open('approver', {
    matches: () => {
      const v = matchesView();
      entryOf(v, A2141, 'JV-1014').eligible.find(
        (e) => e.asset === 'TS-C'
      )!.duplicate = {
        amount: '1000000.00',
        entries: [{ entry: 'JV-1011', amount: '1000000.00', matched: true }],
      };
      return v;
    },
    post: () => new Promise((r) => (release = r)),
  });
  try {
    await review(m, 'JV-1014');
    t.ok(
      focused.some((f) => f.endsWith('-JV-1014-title')),
      'focus to the review’s heading'
    );
    const details = m.byTest('match-line-details').map(flat).join(' ');
    t.ok(
      /donor restriction Quỹ mẫu A \(synthetic\)/.test(details),
      'the donor restriction shown'
    );
    t.ok(
      /allocation schedule Lịch phân bổ mẫu 1 \(synthetic\)/.test(details),
      'the allocation schedule shown'
    );
    t.ok(
      m.one('match-closed'),
      'the closed-period notice (dated on the lock date)'
    );
    t.ok(m.one('match-none'), 'no schedule fits: nothing filled in');
    await choose(m.byTest('match-asset')[0], 'TS-A');
    await type(m.byTest('match-amount')[0], '2000000');
    t.ok(m.one('match-duplicate'), 'TS-A’s month is already booked: warned');
    await tick(m.one('match-ack'), true);
    await press(m.one('match-add'));
    await choose(m.byTest('match-asset')[1], 'TS-C');
    await type(m.byTest('match-amount')[1], '500000');
    t.equal(
      (m.one('match-ack') as Any).props.checked ??
        (m.one('match-ack') as Any).checked,
      false,
      'adding a warned asset: the tick resets'
    );
    await tick(m.one('match-ack'), true);
    await press(m.byTest('match-remove')[1]);
    await settle();
    t.equal(m.byTest('match-asset').length, 1, 'removed');
    await submit(m);
    t.ok(
      m
        .byTest('match-issue')
        .some((n: TestNode) => /Tick that you checked/.test(flat(n))),
      'removing it reset the tick: asked again'
    );
    t.ok(
      m
        .byTest('match-issue')
        .some((n: TestNode) => /at least 10/.test(flat(n))),
      'and the note'
    );
    t.equal(
      calls.filter((c) => c.name === 'fixedAssetMatch').length,
      0,
      'nothing posted'
    );
    t.ok(
      focused.some((f) => f.endsWith('-JV-1014-errors')),
      'focus to the summary'
    );
    t.ok(
      m.byTest('match-impact').length === 1,
      'the impact for the asset chosen'
    );
    t.ok(
      /6,000,000 → 8,000,000/.test(flat(m.one('match-impact'))),
      'accumulated before → after, exactly'
    );
    await tick(m.one('match-ack'), true);
    await type(
      m.one('match-note'),
      '  Bảng tính khấu hao 2026, dòng 18 (synthetic)  '
    );
    void submit(m);
    void submit(m);
    await settle();
    const posts = calls.filter((c) => c.name === 'fixedAssetMatch');
    t.equal(posts.length, 1, 'a double Confirm: one POST');
    t.deepEqual(
      posts[0].body,
      {
        answer: 'matched',
        entry: 'JV-1014',
        account: A2141,
        fingerprint: entryOf(matchesView(), A2141, 'JV-1014').content!
          .fingerprint,
        entryAmount: '3500000.00',
        allocations: [{ asset: 'TS-A', amount: '2000000' }],
        acknowledge: ['DUPLICATE_PERIOD'],
        note: 'Bảng tính khấu hao 2026, dòng 18 (synthetic)',
        approverId: OWNER,
        approverKind: 'human',
      },
      'the body: the read as shown, the sign-in’s own name, a person'
    );
    t.ok(
      /own decision/.test(flat(m.one('match-your-name'))),
      'the form says whose decision it records'
    );
    release({ success: true });
    await settle();
    await waitFor(() =>
      /Matched 2,000,000 of JV-1014/.test(m.text('match-said'))
    );
    t.ok(
      /1,500,000 still names no asset/.test(m.text('match-said')),
      'a partial match, said with what is left'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: a reversal is never asked to acknowledge, even when its asset has the month booked (amendment 4)', async (t) => {
  const { m, calls } = await open('approver', {
    matches: () => {
      const v = matchesView();
      entryOf(v, A2141, 'JV-1015').eligible.find(
        (e) => e.asset === 'TS-A'
      )!.duplicate = {
        amount: '2000000.00',
        entries: [{ entry: 'JV-1013', amount: '2000000.00', matched: false }],
      };
      return v;
    },
  });
  try {
    await review(m, 'JV-1015');
    t.ok(
      m.one('match-suggested'),
      'the reversal’s suggestion filled in, labelled'
    );
    t.equal(m.byTest('match-duplicate').length, 0, 'no duplicate warning');
    await type(m.one('match-note'), 'Đảo bút toán JV-1010 (synthetic)');
    await submit(m);
    const post = calls.find((c) => c.name === 'fixedAssetMatch');
    t.ok(post, 'posted');
    t.equal(post?.body.acknowledge, undefined, 'no acknowledge sent');
    t.deepEqual(
      post?.body.allocations,
      [{ asset: 'TS-A', amount: '-2000000' }],
      'the negative amount'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: ENTRY_CHANGED: reread, said truthfully, the note kept, a re-check required, the fresh read sent (amendment 2)', async (t) => {
  let fp = entryOf(matchesView(), A2141, 'JV-1007').content!.fingerprint;
  let first = true;
  const { m, calls } = await open('approver', {
    matches: () => {
      const v = matchesView();
      entryOf(v, A2141, 'JV-1007').content!.fingerprint = fp;
      return v;
    },
    post: async () => {
      if (first) {
        first = false;
        fp = 'e'.repeat(64);
        throw new ApiError(409, 'CONFLICT', 'The entry changed.', {
          field: 'fingerprint',
          reason: 'ENTRY_CHANGED',
        });
      }
      return { success: true };
    },
  });
  try {
    await review(m, 'JV-1007');
    t.deepEqual(
      m.byTest('match-amount').map((n: TestNode) => n.props.value),
      ['1000000'],
      'the exact suggestion filled in'
    );
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    await submit(m);
    await waitFor(() => !!m.one('match-changed'));
    t.ok(m.one('match-changed'), 'the conflict, said');
    t.ok(
      /posted record/.test(m.text('match-changed')),
      'in words that don’t claim a visible line changed'
    );
    t.equal(
      (m.one('match-note') as Any).props.value,
      'Lịch khấu hao TS-C tháng 4 (synthetic)',
      'the note kept'
    );
    t.ok(
      focused.some((f) => f.endsWith('-JV-1007-changed')),
      'focus to the notice'
    );
    await submit(m);
    t.equal(
      calls.filter((c) => c.name === 'fixedAssetMatch').length,
      1,
      'no second POST without the re-check'
    );
    t.ok(
      m
        .byTest('match-issue')
        .some((n: TestNode) => /as it is now/.test(flat(n))),
      'asked to tick it'
    );
    await tick(m.one('match-recheck'), true);
    await submit(m);
    const posts = calls.filter((c) => c.name === 'fixedAssetMatch');
    t.equal(posts.length, 2, 'then sent');
    t.equal(
      posts[1].body.fingerprint,
      'e'.repeat(64),
      'with the fresh fingerprint, never the stale one'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: another person matches part of the entry meanwhile: the review closes truthfully; a changed amount is a conflict (amendment 2)', async (t) => {
  let mode: 'same' | 'partial' | 'amount' = 'same';
  const { m, calls } = await open('approver', {
    matches: () => {
      const v = matchesView();
      const c = entryOf(v, A2141, 'JV-1006');
      if (mode === 'partial') {
        c.remaining = '1000000.00';
        c.matchable = false;
        c.notMatchable = 'MATCH_EXISTS';
      }
      if (mode === 'amount') c.remaining = '1500000.00';
      return v;
    },
  });
  try {
    await review(m, 'JV-1006');
    t.ok(m.one('match-ambiguous'), 'ambiguous: nothing filled in');
    await type(m.one('match-note'), 'Theo bảng tính (synthetic)');
    mode = 'amount';
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('match-changed'));
    t.ok(m.one('match-changed'), 'a different remaining amount: a conflict');
    t.equal(
      (m.one('match-note') as Any).props.value,
      'Theo bảng tính (synthetic)',
      'the note kept'
    );
    mode = 'partial';
    await press(m.one('refresh'));
    await waitFor(() => m.byTest('match-form').length === 0);
    t.equal(
      m.byTest('match-form').length,
      0,
      'matched in part meanwhile: the form closes'
    );
    t.ok(
      /changed meanwhile/.test(m.text('match-said')),
      'said: changed meanwhile, nothing recorded'
    );
    t.notOk(
      /no longer listed/.test(m.text('match-said')),
      'not "no longer listed": it still is'
    );
    t.ok(m.one('match-readonly'), 'its details stay open, as it is now');
    t.equal(
      calls.filter((c) => c.name === 'fixedAssetMatch').length,
      0,
      'nothing posted'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: an unrelated refresh keeps the rows and refreshes the facts behind them; a row whose asset left is flagged (amendment 3)', async (t) => {
  let drop = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = matchesView();
      const c = entryOf(v, A2141, 'JV-1005');
      if (drop) {
        c.ineligible.push({
          asset: 'TS-B',
          reason: 'DEPRECIATION_DRAFT_PENDING',
        });
        c.eligible = c.eligible.filter((e) => e.asset !== 'TS-B');
        c.eligible.find((e) => e.asset === 'TS-A')!.accumulatedDepreciation =
          '8000000.00';
      }
      return v;
    },
  });
  try {
    await review(m, 'JV-1005');
    t.ok(m.one('match-suggested'), 'the split filled in');
    const before = flat(m.byTest('match-impact')[0]);
    drop = true;
    await press(m.one('refresh'));
    await waitFor(() => m.byTest('match-no-longer').length > 0);
    t.equal(
      m.byTest('match-changed').length,
      0,
      'the entry itself didn’t change: no conflict'
    );
    t.ok(m.byTest('match-no-longer').length === 1, 'TS-B is flagged');
    t.notEqual(
      flat(m.byTest('match-impact')[0]),
      before,
      'TS-A’s impact from the fresh facts'
    );
    t.ok(
      /8,000,000 →/.test(flat(m.byTest('match-impact')[0])),
      'the fresh accumulated figure'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: APPROVER_NAME_MISMATCH says the owner’s name and what to do (amendment 8)', async (t) => {
  const { m } = await open('approver', {
    post: async () => {
      throw new ApiError(
        403,
        'APPROVER_NAME_MISMATCH',
        'Decide as the owner.',
        {
          field: 'approverId',
          ownerApproverName: 'Trần Văn Chủ (synthetic)',
        }
      );
    },
  });
  try {
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    await submit(m);
    await waitFor(() => !!m.one('match-refusal'));
    const said = m.text('match-refusal');
    t.ok(/Trần Văn Chủ \(synthetic\)/.test(said), 'the owner’s approver name');
    t.ok(/own named approver sign-in/.test(said), 'and the next step');
  } finally {
    m.unmount();
  }
});

test('fa2b page: the same entry under two accounts gets two ids (amendment 10)', async (t) => {
  const twice = () => {
    const v = matchesView();
    const e = clone(entryOf(v, A2143, 'JV-1016'));
    v.accounts.find((a) => a.account === A2141)!.entries.push(e);
    return v;
  };
  const { m } = await open('approver', { matches: twice });
  try {
    const buttons = m
      .byTest('match-review')
      .filter((n: TestNode) => String(n.props.id).includes('JV-1016'));
    t.equal(buttons.length, 2, 'listed under both');
    t.notEqual(buttons[0].props.id, buttons[1].props.id, 'two ids');
    t.notEqual(
      buttons[0].props['aria-controls'],
      buttons[1].props['aria-controls'],
      'each controls its own detail'
    );
    const ids = allNodes(m.root)
      .map((n) => n.props.id)
      .filter(Boolean);
    t.equal(new Set(ids).size, ids.length, 'every id on the page is unique');
  } finally {
    m.unmount();
  }
});

test('fa2b page: a partial match taken back says that amount names no asset again (amendment 12)', async (t) => {
  const { m, calls } = await open('approver');
  try {
    const item = m
      .byTest('match-matched-item')
      .find((n: TestNode) => /JV-1011/.test(flat(n)));
    t.ok(within(item, 'match-badge-partial').length === 1, 'the partial badge');
    await press(within(item, 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Nhầm tài sản (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    const post = calls.find((c) => c.name === 'fixedAssetMatch');
    t.deepEqual(
      post?.body,
      {
        answer: 'unmatched',
        entry: 'JV-1011',
        account: A2141,
        match: '63ba8c3419ad2181-0001',
        note: 'Nhầm tài sản (synthetic)',
        approverId: OWNER,
        approverKind: 'human',
      },
      'the take-back body'
    );
    await waitFor(() => /Took back/.test(m.text('match-said')));
    t.ok(
      /3,000,000 on JV-1011: that amount names no asset again/.test(
        m.text('match-said')
      ),
      'the amount, not the whole entry'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b page: a register that ties shows no match section and its tie as before', async (t) => {
  const tied = () => {
    const r = registerView();
    for (const x of [
      ...r.ledger.assetAccounts,
      ...r.ledger.accumulatedDepreciationAccounts,
    ] as Any[]) {
      x.ledger = x.register;
      x.state = 'reconciled';
      x.difference = '0.00';
      x.unlinked = [];
      x.unlinkedTotal = '0.00';
      x.words = null;
    }
    (r.ledger as Any).ties = true;
    return r;
  };
  const empty = () => {
    const v = matchesView();
    for (const a of v.accounts)
      Object.assign(a, {
        state: 'reconciled',
        entries: [],
        matched: [],
        lapsed: [],
        history: [],
      });
    return v;
  };
  const { m } = await open('approver', { register: tied, matches: empty });
  try {
    await waitFor(() => !!m.one('assets-ties'));
    t.ok(m.one('assets-ties'), 'it ties');
    t.equal(m.byTest('assets-state-line').length, 0, 'no state lines');
    t.equal(m.byTest('match-section').length, 0, 'no section');
  } finally {
    m.unmount();
  }
});

test('fa2b page: Vietnamese and Polish render the screen in their words', async (t) => {
  for (const lang of ['vi', 'pl'] as const) {
    const { m } = await open('approver', {}, lang);
    try {
      t.ok(
        m
          .text('match-section')
          .includes(translate(lang, 'assets.match.entries.title')),
        `${lang}: the entries heading`
      );
      const lapsed = m.one('match-lapsed-item');
      if (lang === 'pl')
        t.ok(
          /już się nie liczy/.test(flat(lapsed)),
          'pl: the lapsed reason in its own words'
        );
      else
        t.ok(/không còn hiệu lực/.test(flat(lapsed)), 'vi: the served words');
    } finally {
      m.unmount();
    }
  }
});

test('fa2b v2 lib: rows are labelled Pacioli’s suggestion only while they still are (verifier v1 follow-up 1)', (t) => {
  const c = entryOf(matchesView(), A2141, 'JV-1005');
  const rows = prefill(c, 0).rows;
  t.ok(stillSuggested(c, rows, 0), 'the proposal as filled in');
  t.ok(
    stillSuggested(
      c,
      rows.map((r) => ({
        ...r,
        amount: r.amount.replace(/(?=(\d{3})+$)(?!^)/g, '.'),
      })),
      0
    ),
    'the same amounts however written'
  );
  t.notOk(
    stillSuggested(c, [{ ...rows[0], amount: '1' }, ...rows.slice(1)], 0),
    'an edited amount'
  );
  t.notOk(stillSuggested(c, rows.slice(1), 0), 'a removed row');
  const amb: CandidateView = { ...clone(c), fit: 'ambiguous', proposal: null };
  t.notOk(stillSuggested(amb, rows, 0), 'the fresh read proposes nothing');
  t.end();
});

test('fa2b v2 page: a refresh whose proposal went: the label goes, the fresh words show (verifier v1 follow-up 1)', async (t) => {
  let ambiguous = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = matchesView();
      if (ambiguous) {
        const c = entryOf(v, A2141, 'JV-1005');
        c.fit = 'ambiguous';
        c.proposal = null;
        c.fitting = c.eligible.slice(0, 2).map((e) => e.asset);
      }
      return v;
    },
  });
  try {
    await review(m, 'JV-1005');
    t.ok(m.one('match-suggested'), 'labelled as the suggestion');
    ambiguous = true;
    await press(m.one('refresh'));
    await waitFor(() => !m.one('match-suggested'));
    t.equal(m.byTest('match-suggested').length, 0, 'no longer labelled');
    t.ok(m.one('match-ambiguous'), 'the fresh ambiguous words');
    t.equal(
      m.byTest('match-changed').length,
      0,
      'the entry didn’t change: no conflict'
    );
    t.equal(m.byTest('match-asset').length, 3, 'the rows kept');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v2: an account no register asset uses (verifier v1 S2) */

test('fa2b v2 lib: a match-only account gets a section after the tie-ordered ones, with no state', (t) => {
  const { matches, register } = faMatchOnly();
  const secs = matchSections(register, matches);
  t.deepEqual(
    secs.map((s) => [s.account, s.inRegister, s.state]),
    [
      [A2141, true, 'unreconciled'],
      [A2143, true, 'unreconciled'],
      [A2142, false, null],
    ],
    'the register’s accounts in tie order, then 2142 with no tie state'
  );
  t.deepEqual(
    matchOnlyAccounts(register, matches).map((a) => a.account),
    [A2142],
    'the match-only accounts'
  );
  const none = clone(matches);
  none.accounts[2].lapsed = [];
  t.deepEqual(
    matchSections(register, none).map((s) => s.account),
    [A2141, A2143],
    'no lapsed match there: no section (never a section for valid matches alone)'
  );
  const listed = clone(matches);
  listed.accounts[2].account = A2141;
  t.equal(
    matchSections(register, listed).filter((s) => s.account === A2141).length,
    1,
    'an account the register lists is never doubled'
  );
  const lines = bannerLines(register, matches);
  t.notOk(
    lines.some((l) => l.account === A2142),
    'no tie line for 2142: it carries no state'
  );
  t.end();
});

test('fa2b v2 page: the match-only account: its notice and link, its section, its words; Take back posts on 2142', async (t) => {
  const { matches, register } = faMatchOnly();
  const { m, calls } = await open('approver', {
    matches: () => clone(matches),
    register: () => clone(register),
  });
  try {
    const notice = m.one('assets-orphans');
    t.ok(notice, 'a notice for the account');
    const line = m.byTest('assets-orphan-line');
    t.deepEqual(
      line.map((n: TestNode) => n.props['data-account']),
      [A2142],
      'one line, 2142'
    );
    t.equal(
      flat(line[0]).replace(/ ↓$/, ''),
      `${en('assets.match.orphan.line', {
        account: A2142,
      })} 1 match no longer counts. See ${A2142}`,
      'what it is, how many no longer count, and the way there'
    );
    t.equal(
      within(line[0], 'assets-orphan-link')[0].props.href,
      `#${sectionId(A2142)}`,
      'the link goes to 2142’s section'
    );
    t.notOk(
      m
        .byTest('assets-state-line')
        .some((n: TestNode) => n.props['data-account'] === A2142),
      'no tie line for 2142'
    );
    const secs = m.byTest('match-section');
    t.deepEqual(
      secs.map((n: TestNode) => n.props['data-account']),
      [A2141, A2143, A2142],
      'its section after the others'
    );
    const sec = secs[2];
    t.equal(
      flat(within(sec, 'match-state')[0]),
      en('assets.match.orphan.section', { account: A2142 }),
      'its state sentence: no asset in this register view uses it; the lapsed matches below no longer count'
    );
    t.equal(within(sec, 'match-why').length, 0, 'no tie explanation');
    t.equal(
      within(sec, 'match-matched-item').length,
      0,
      'no valid match is listed there'
    );
    t.equal(within(sec, 'match-lapsed-item').length, 1, 'the lapsed match');
    const tsb = m
      .byTest('asset-lapsed')
      .find((n: TestNode) => /JV-1020/.test(flat(n)));
    const link = within(tsb, 'asset-lapsed-link')[0];
    t.equal(
      link.props.href,
      `#${sectionId(A2142)}`,
      'TS-B’s line links to 2142, where the match is'
    );
    t.ok(
      flat(link).includes(A2142),
      'and names 2142, not its account now (2141)'
    );
    const jv1012 = m
      .byTest('asset-lapsed')
      .find((n: TestNode) => /JV-1012/.test(flat(n)));
    t.equal(
      within(jv1012, 'asset-lapsed-link')[0].props.href,
      `#${sectionId(A2141)}`,
      'a lapsed match on 2141 still links to 2141'
    );
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(m.one('match-back-note'), 'TS-B chuyển sang 2141 (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    const post = calls.find((c) => c.name === 'fixedAssetMatch');
    t.deepEqual(
      post?.body,
      {
        answer: 'unmatched',
        entry: 'JV-1020',
        account: A2142,
        match: 'sample-match-2142-0001',
        note: 'TS-B chuyển sang 2141 (synthetic)',
        approverId: OWNER,
        approverKind: 'human',
      },
      'the take-back body names 2142'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v2 page: a viewer sees the match-only account with no Take back', async (t) => {
  const { matches, register } = faMatchOnly();
  const { m } = await open('viewer', {
    matches: () => clone(matches),
    register: () => clone(register),
  });
  try {
    t.ok(m.one('assets-orphans'), 'the notice');
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    t.equal(within(sec, 'match-lapsed-item').length, 1, 'the lapsed match');
    t.equal(within(sec, 'match-take-back').length, 0, 'no Take back');
  } finally {
    m.unmount();
  }
});

test('fa2b v2 page: a register that ties still shows a match-only account’s lapsed match, never as tied', async (t) => {
  const { matches, register } = faMatchOnly();
  for (const x of [
    ...register.ledger.assetAccounts,
    ...register.ledger.accumulatedDepreciationAccounts,
  ] as Any[])
    Object.assign(x, {
      ledger: x.register,
      state: 'reconciled',
      difference: '0.00',
      unlinked: [],
      unlinkedTotal: '0.00',
      words: null,
    });
  (register.ledger as Any).ties = true;
  for (const a of matches.accounts)
    if (a.inRegister)
      Object.assign(a, {
        state: 'reconciled',
        entries: [],
        matched: [],
        lapsed: [],
        history: [],
      });
  const { m } = await open('approver', {
    matches: () => clone(matches),
    register: () => clone(register),
  });
  try {
    t.ok(m.one('assets-ties'), 'the register ties (its own tie, unchanged)');
    t.ok(m.one('assets-orphans'), 'the notice still shows');
    t.deepEqual(
      m.byTest('match-section').map((n: TestNode) => n.props['data-account']),
      [A2142],
      'only 2142’s section'
    );
    t.notOk(
      /reconciled|ties/i.test(flat(m.byTest('match-section')[0])),
      'nothing in it reads as tied'
    );
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v3 (the verifier's v2 S2): an empty register view */
/*
 * The register as at the date has no asset line (its only asset removed, or
 * an earlier date before a brought-in asset's opening), while the matches
 * read serves a match-only account with a lapsed match. Written before the
 * repair (the lead's v2 routing: pins first, production UI after Product/UX
 * ask 3), to the lead's recommended direction: the plain empty truth stays,
 * the notice and section show, no asset or tie table.
 */
function emptyView(reason: 'assetRemoved' | 'beforeOpening') {
  const { matches, register } = faMatchOnly();
  register.assets = [];
  register.ledger.assetAccounts = [];
  register.ledger.accumulatedDepreciationAccounts = [];
  (register.ledger as Any).ties = true;
  matches.accounts = matches.accounts.filter((a) => a.inRegister === false);
  const l = matches.accounts[0].lapsed[0];
  l.reason = reason;
  l.words = {
    en:
      reason === 'assetRemoved'
        ? `The match of JV-1020 to TS-B on ${A2142} no longer counts: TS-B is no longer in the register. It counts for no asset now. The owner or a named approver can take the match back to clear this.`
        : `The match of JV-1020 to TS-B on ${A2142} no longer counts: TS-B's opening now covers 2026-05-31, so counting the entry too would count it twice. The owner or a named approver can take the match back to clear this.`,
    vi: 'Đối chiếu JV-1020 với TS-B không còn hiệu lực (synthetic).',
  };
  return { matches, register };
}

for (const reason of ['assetRemoved', 'beforeOpening'] as const) {
  test(`fa2b v3 page: an empty register view (${reason}) keeps its empty truth and shows the match-only account with Take back`, async (t) => {
    const { matches, register } = emptyView(reason);
    const { m, calls } = await open('approver', {
      matches: () => clone(matches),
      register: () => clone(register),
    });
    try {
      await waitFor(() => !!m.one('assets-orphans'), 3000).catch(noop);
      t.ok(
        /No fixed assets appear in this register view as at/.test(
          m.text('assets-none')
        ),
        'the plain truth stays: no asset in this register view'
      );
      t.ok(m.one('assets-orphans'), 'the match-only notice');
      const sec = m
        .byTest('match-section')
        .find((n: TestNode) => n.props['data-account'] === A2142);
      t.ok(sec, '2142’s section');
      t.equal(
        flat(within(sec, 'match-state')[0]),
        en('assets.match.orphan.section', { account: A2142 }),
        'its state sentence'
      );
      const item = within(sec, 'match-lapsed-item')[0];
      t.ok(
        reason === 'assetRemoved'
          ? /no longer in the register/.test(flat(item))
          : /opening now covers/.test(flat(item)),
        `the reason (${reason})`
      );
      t.equal(within(sec, 'match-history-item').length, 1, 'its history');
      t.equal(m.byTest('assets-table').length, 0, 'no empty asset table');
      t.equal(m.byTest('assets-tie').length, 0, 'no tie table');
      t.equal(m.byTest('assets-ties').length, 0, 'never “ties”');
      await press(within(item, 'match-take-back')[0]);
      await type(
        m.one('match-back-note'),
        'Tài sản đã xóa khỏi sổ (synthetic)'
      );
      await call(m.one('match-back-form'), 'onSubmit', {
        preventDefault: noop,
      });
      const post = calls.find((c) => c.name === 'fixedAssetMatch');
      t.deepEqual(
        post?.body,
        {
          answer: 'unmatched',
          entry: 'JV-1020',
          account: A2142,
          match: 'sample-match-2142-0001',
          note: 'Tài sản đã xóa khỏi sổ (synthetic)',
          approverId: OWNER,
          approverKind: 'human',
        },
        'Take back posts the entry and the old account'
      );
    } finally {
      m.unmount();
    }
  });
}

test('fa2b v3 page: a viewer of an empty register view sees the match-only evidence with no controls', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  const { m, calls } = await open('viewer', {
    matches: () => clone(matches),
    register: () => clone(register),
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'), 3000).catch(noop);
    t.ok(m.one('assets-none'), 'the empty truth');
    t.ok(m.one('assets-orphans'), 'the notice');
    t.equal(m.byTest('match-lapsed-item').length, 1, 'the lapsed match');
    t.equal(m.byTest('match-take-back').length, 0, 'no Take back');
    t.equal(
      calls.filter((c) => c.name === 'fixedAssetMatch').length,
      0,
      'nothing posted'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: an empty register view with no match evidence stays the plain empty state', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  matches.accounts = [];
  const { m } = await open('approver', {
    matches: () => clone(matches),
    register: () => clone(register),
  });
  try {
    t.ok(m.one('assets-none'), 'the plain empty state');
    t.equal(m.byTest('assets-orphans').length, 0, 'no notice');
    t.equal(m.byTest('match-section').length, 0, 'no section');
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: the last match-only Take back: the section goes, a status takes its place and focus (Product/UX direction 3 S3)', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let taken = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = clone(matches);
      if (taken) v.accounts = [];
      return v;
    },
    register: () => clone(register),
    post: async () => {
      taken = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const item = m.byTest('match-lapsed-item')[0];
    await press(within(item, 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    focused.length = 0;
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back. No lapsed matches remain to review here.',
      'the status, in Product/UX’s words'
    );
    t.equal(
      m.one('assets-back-done').props.role,
      'status',
      'announced as a status'
    );
    t.deepEqual(
      focused,
      ['#assets-back-done'],
      'focus moves there once, not to the removed section'
    );
    t.equal(m.byTest('assets-orphans').length, 0, 'the notice is gone');
    t.equal(m.byTest('match-section').length, 0, 'the section is gone');
    t.ok(m.one('assets-none'), 'beside the empty-register message');
    await press(m.one('refresh'));
    await waitFor(() => !m.one('assets-back-done'));
    t.equal(m.byTest('assets-back-done').length, 0, 'a refresh clears it');
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: the last Take back, then the matches reread fails: the success said, never “none remain”, Try again', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let phase: 'before' | 'fail' | 'after' = 'before';
  const { m } = await open('approver', {
    matches: () => {
      if (phase === 'fail') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      const v = clone(matches);
      if (phase === 'after') v.accounts = [];
      return v;
    },
    register: () => clone(register),
    post: async () => {
      phase = 'fail';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    focused.length = 0;
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    t.ok(
      /^Match taken back\. .*couldn't be refreshed/.test(
        flat(m.one('assets-back-done'))
      ),
      'the success, and that the list could not be refreshed'
    );
    t.notOk(
      /No lapsed matches remain/.test(m.text('assets-back-done')),
      'never “none remain”'
    );
    t.deepEqual(focused, ['#assets-back-done'], 'focus to the status once');
    t.ok(m.one('matches-error'), 'the read failure');
    t.ok(
      m.one('assets-none'),
      'with the empty-register message, not the plain empty state alone'
    );
    phase = 'after';
    await press(m.one('matches-retry'));
    await waitFor(() =>
      /No lapsed matches remain/.test(m.text('assets-back-done'))
    );
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back. No lapsed matches remain to review here.',
      'Try again succeeds: now it is confirmed'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: an empty register view while the matches read is pending, then when it fails (Product/UX direction 3 S3)', async (t) => {
  const { register } = emptyView('assetRemoved');
  let release: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () =>
      new Promise<FixedAssetMatchesView>((_ok, no) => {
        release = () => no(new ApiError(503, 'UNAVAILABLE', 'busy'));
      }),
    register: () => clone(register),
  });
  try {
    await waitFor(() => !!m.one('matches-checking'));
    t.ok(m.one('assets-none'), 'the empty-register message');
    t.equal(
      flat(m.one('matches-checking')),
      en('assets.match.checking'),
      'a checking status beside it'
    );
    (release as unknown as () => void)();
    await waitFor(() => !!m.one('matches-error'));
    t.ok(m.one('matches-error'), 'the failure, there');
    t.ok(m.one('matches-retry'), 'with Try again');
    t.ok(m.one('assets-none'), 'the empty truth stays');
    t.equal(m.byTest('matches-checking').length, 0, 'no longer checking');
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: a match-only Take back that isn’t the last: focus to that account’s heading, no status', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  const second = {
    ...clone(matches.accounts[0].lapsed[0]),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  matches.accounts[0].lapsed.push(second);
  let taken = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = clone(matches);
      if (taken) v.accounts[0].lapsed = v.accounts[0].lapsed.slice(1);
      return v;
    },
    register: () => clone(register),
    post: async () => {
      taken = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    focused.length = 0;
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => m.byTest('match-lapsed-item').length === 1);
    await settle();
    t.deepEqual(
      focused,
      [`#${sectionId(A2142)}`],
      'focus to 2142’s heading, once'
    );
    t.equal(
      m.byTest('assets-back-done').length,
      0,
      'no status: one still to review'
    );
    t.ok(m.one('assets-orphans'), 'the notice stays');
  } finally {
    m.unmount();
  }
});

test('fa2b v3 page: after a failed reread the old list (still showing the match taken back) isn’t shown', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let fail = false;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(matches);
    },
    register: () => clone(register),
    post: async () => {
      fail = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    t.equal(m.byTest('match-lapsed-item').length, 0, 'no stale lapsed item');
    t.equal(m.byTest('match-take-back').length, 0, 'no stale Take back');
    t.equal(m.byTest('assets-orphans').length, 0, 'no stale notice');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 lib: a match taken back is dropped from what the page holds; none left is judged on the whole page', (t) => {
  const { matches, register } = faMatchOnly();
  const id = matches.accounts.find((a) => a.account === A2142)!.lapsed[0].id;
  const after = withoutTakenBack(matches, A2142, id);
  t.notOk(
    after.accounts.some((a) => a.account === A2142),
    'the match-only account with nothing lapsed left goes'
  );
  t.equal(
    after.accounts.length,
    matches.accounts.length - 1,
    'the others stay'
  );
  const reg2141 = matches.accounts.find((a) => a.account === A2141)!;
  const kept = withoutTakenBack(matches, A2141, reg2141.lapsed[0].id);
  t.deepEqual(
    kept.accounts.find((a) => a.account === A2141)!.lapsed,
    [],
    'a register account keeps its section, its lapsed row gone'
  );
  t.ok(
    kept.accounts.some((a) => a.account === A2141),
    'and is still listed'
  );
  t.equal(
    matches.accounts.find((a) => a.account === A2142)!.lapsed.length,
    1,
    'the input is not changed'
  );
  t.notOk(
    noLapsedLeft(register, after),
    'a register account still has a lapsed match'
  );
  const none = clone(after);
  for (const a of none.accounts) a.lapsed = [];
  t.notOk(noLapsedLeft(register, none), 'a register line still shows one');
  const reg = clone(register);
  for (const x of reg.assets as Any[]) x.lapsedMatches = [];
  t.ok(noLapsedLeft(reg, none), 'none on any account or line: none left');
  t.end();
});

/* ==================== fa2b v4 (the verifier's v3 REVISE, verdict-v3.md): the
   state after a Take back. Adopted from the verifier's edge probe
   (team/task/fa2b/evidence/verifier-probe-v3-edges.snippet.ts), written
   failing before the repair. */
test('fa2b v4 page (verifier v3 probe): a match-only Take back in a non-empty register never says no lapsed matches remain while register-backed lapsed rows remain', async (t) => {
  const { matches, register } = faMatchOnly();
  let taken = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = clone(matches);
      if (taken) v.accounts = v.accounts.filter((a) => a.account !== A2142);
      return v;
    },
    register: () => clone(register),
    post: async () => {
      taken = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    t.ok(sec, 'the match-only section exists in a non-empty register');
    const item = within(sec, 'match-lapsed-item')[0];
    await press(within(item, 'match-take-back')[0]);
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    const left = m.byTest('match-lapsed-item').length;
    t.ok(left > 0, `a register-backed lapsed row remains visible (${left})`);
    t.notOk(
      /No lapsed matches remain/.test(m.text('assets-back-done')),
      'the status never claims none remain while one remains'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page (verifier v3 probe): refreshing after a failed Take-back reread must not resurrect the stale match', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let fail = false;
  let reads = 0;
  const { m } = await open('approver', {
    matches: () => {
      reads++;
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(matches);
    },
    register: () => clone(register),
    post: async () => {
      fail = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    t.equal(
      m.byTest('match-lapsed-item').length,
      0,
      'the failed reread hides the stale match at first'
    );
    const before = reads;
    await press(m.one('refresh'));
    await waitFor(() => reads > before);
    await settle(16);
    t.equal(
      m.byTest('match-lapsed-item').length,
      0,
      'a failed manual refresh still does not show the stale match'
    );
    t.equal(
      m.byTest('assets-orphans').length,
      0,
      'nor its stale match-only notice'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page (verifier v3 probe): an empty register refresh with prior match data still says it is checking', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  matches.accounts = [];
  let pending: Promise<FixedAssetMatchesView> | null = null;
  let refreshing = false;
  const { m } = await open('approver', {
    matches: () => {
      if (refreshing) {
        pending ||= new Promise<FixedAssetMatchesView>(() => undefined);
        return pending;
      }
      return clone(matches);
    },
    register: () => clone(register),
  });
  try {
    await waitFor(() => !!m.one('assets-none'));
    t.equal(
      m.byTest('matches-checking').length,
      0,
      'initially settled: no checking status'
    );
    refreshing = true;
    await press(m.one('refresh'));
    await waitFor(() => pending !== null);
    await settle(4);
    t.ok(
      m.one('matches-checking'),
      'while evidence is being re-read, the checking status is beside the empty message'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page (verifier v3 probe): changing the date during the Take-back reread must not restore the old status', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let afterPost = false;
  let dateChanged = false;
  let pending: Promise<FixedAssetMatchesView> | null = null;
  let resolveStale: ((v: FixedAssetMatchesView) => void) | null = null;
  const emptyMatches = () => ({ ...clone(matches), accounts: [] });
  const later = faMatchOnly();
  later.matches.accounts = later.matches.accounts.filter(
    (a) => a.inRegister !== false
  );
  const { m } = await open('approver', {
    matches: () => {
      if (!afterPost) return clone(matches);
      if (!dateChanged) {
        pending ||= new Promise<FixedAssetMatchesView>((resolve) => {
          resolveStale = resolve;
        });
        return pending;
      }
      return clone(later.matches);
    },
    register: () => clone(dateChanged ? later.register : register),
    post: async () => {
      afterPost = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => pending !== null);
    dateChanged = true;
    await m.router.push('/assets?asOf=2026-03-31');
    await waitFor(() => !!m.one('assets-table'), 3000);
    await settle(8);
    t.ok(
      m.byTest('match-lapsed-item').length > 0,
      'the new date has a register-backed lapsed row visible'
    );
    t.notOk(
      m.one('assets-back-done'),
      'the new date settles with no old Take-back status'
    );
    t.ok(resolveStale, 'the pre-date-change matches reread is still open');
    (resolveStale as ((v: FixedAssetMatchesView) => void) | null)?.(
      emptyMatches()
    );
    await submitted;
    await settle(16);
    t.notOk(
      m.one('assets-back-done'),
      'the late pre-date-change reread does not restore the old Take-back status'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page (verifier v3 probe): a successful retry that finds match-only rows left moves focus to a section', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  const first = matches.accounts[0].lapsed[0];
  const second = {
    ...clone(first),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  matches.accounts[0].lapsed = [first, second];
  let phase: 'initial' | 'failed' | 'retry' = 'initial';
  const retried = clone(matches);
  retried.accounts[0].lapsed = [second];
  const { m } = await open('approver', {
    matches: () => {
      if (phase === 'failed') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(phase === 'retry' ? retried : matches);
    },
    register: () => clone(register),
    post: async () => {
      phase = 'failed';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Một trong hai đối chiếu (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    const focusBefore = focused.length;
    phase = 'retry';
    await press(m.one('matches-retry'));
    await waitFor(
      () => !m.one('assets-back-done') && !!m.one('assets-orphans')
    );
    await settle(8);
    t.ok(m.one('assets-orphans'), 'the remaining match-only evidence returns');
    t.notOk(m.one('assets-back-done'), 'the stale completion status goes');
    t.ok(
      focused.slice(focusBefore).filter((x) => x === `#${sectionId(A2142)}`)
        .length === 1,
      'focus moves to the remaining account heading when the status goes'
    );
  } finally {
    m.unmount();
  }
});

/** fa2b v4: a non-empty register whose 2142 match-only row is taken back. */
async function takeBack2142(opts: { noneLeft: boolean }) {
  const { matches, register } = faMatchOnly();
  let taken = false;
  const reg = clone(register);
  if (opts.noneLeft) for (const x of reg.assets as Any[]) x.lapsedMatches = [];
  const r = await open('approver', {
    matches: () => {
      const v = clone(matches);
      if (taken) {
        v.accounts = v.accounts.filter((a) => a.account !== A2142);
        if (opts.noneLeft) for (const a of v.accounts) a.lapsed = [];
      }
      return v;
    },
    register: () => clone(reg),
    post: async () => {
      taken = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  const { m } = r;
  await waitFor(() => !!m.one('assets-orphans'));
  const sec = m
    .byTest('match-section')
    .find((n: TestNode) => n.props['data-account'] === A2142);
  await press(
    within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
  );
  await type(m.one('match-back-note'), 'Tài sản đã đổi tài khoản (synthetic)');
  focused.length = 0;
  await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
  await waitFor(() => !!m.one('assets-back-done'));
  return r;
}

test('fa2b v4 page: a non-empty register, the last match-only row taken back, lapsed rows left elsewhere: “Match taken back.” only (the lead’s default a)', async (t) => {
  const { m } = await takeBack2142({ noneLeft: false });
  try {
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back.',
      'the neutral status'
    );
    t.equal(m.one('assets-back-done').props.role, 'status', 'a status');
    t.deepEqual(focused, ['#assets-back-done'], 'focus there, once');
    t.equal(m.byTest('assets-orphans').length, 0, 'the notice is gone');
    t.ok(
      m.byTest('match-lapsed-item').length > 0,
      'the register account’s lapsed row is still shown'
    );
    t.ok(m.one('assets-table'), 'the register is still shown');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a non-empty register with no lapsed row left anywhere: the stronger sentence, true page-wide', async (t) => {
  const { m } = await takeBack2142({ noneLeft: true });
  try {
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back. No lapsed matches remain to review here.',
      'the stronger sentence'
    );
    t.equal(
      m.byTest('match-lapsed-item').length,
      0,
      'no lapsed row on any account'
    );
    t.equal(m.byTest('asset-lapsed').length, 0, 'nor on any register line');
    t.deepEqual(focused, ['#assets-back-done'], 'focus there, once');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a Take back removes that match only (by account and id), not another row of the same entry', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  const first = matches.accounts[0].lapsed[0];
  const twin = { ...clone(first), id: 'sample-match-2142-0009' };
  matches.accounts[0].lapsed = [first, twin];
  let fail = false;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(matches);
    },
    register: () => clone(register),
    post: async () => {
      fail = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => m.byTest('match-lapsed-item').length === 2);
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Một trong hai dòng (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    t.equal(
      m.byTest('match-lapsed-item').length,
      1,
      'the other row of JV-1020 stays'
    );
    t.ok(
      m.one('matches-error'),
      'under the read error: kept, not freshly confirmed'
    );
    t.ok(
      /couldn't be refreshed/.test(m.text('assets-back-done')),
      'and the status says the list couldn’t be refreshed'
    );
    t.notOk(
      /No lapsed matches remain/.test(m.text('assets-back-done')),
      'never “none remain”'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: while a Refresh after a Take back is pending, the row taken back isn’t shown', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  const second = {
    ...clone(matches.accounts[0].lapsed[0]),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  matches.accounts[0].lapsed.push(second);
  let phase: 'before' | 'after' | 'hold' = 'before';
  const { m } = await open('approver', {
    matches: () => {
      if (phase === 'hold')
        return new Promise<FixedAssetMatchesView>(() => undefined);
      const v = clone(matches);
      if (phase === 'after') v.accounts[0].lapsed = [second];
      return v;
    },
    register: () => clone(register),
    post: async () => {
      phase = 'after';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => m.byTest('match-lapsed-item').length === 2);
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Một trong hai đối chiếu (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => m.byTest('match-lapsed-item').length === 1);
    phase = 'hold';
    await press(m.one('refresh'));
    await settle(8);
    t.ok(m.one('matches-checking'), 'checking while the Refresh is pending');
    t.deepEqual(
      m.byTest('match-lapsed-item').map((n: TestNode) => n.props['data-entry']),
      ['JV-1021'],
      'only the row still lapsed: JV-1020 is not shown again'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a late reread from before a date change moves no focus', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let afterPost = false;
  let dateChanged = false;
  let resolveStale: ((v: FixedAssetMatchesView) => void) | null = null;
  const { m } = await open('approver', {
    matches: () => {
      if (afterPost && !dateChanged)
        return new Promise<FixedAssetMatchesView>((ok) => (resolveStale = ok));
      const v = clone(matches);
      if (afterPost) v.accounts = [];
      return v;
    },
    register: () => clone(register),
    post: async () => {
      afterPost = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => resolveStale !== null);
    dateChanged = true;
    await m.router.push('/assets?asOf=2026-03-31');
    await settle(8);
    focused.length = 0;
    (resolveStale as unknown as (v: FixedAssetMatchesView) => void)({
      ...clone(matches),
      accounts: [],
    });
    await submitted;
    await settle(16);
    t.notOk(focused.includes('#assets-back-done'), 'no focus to an old status');
    t.notOk(m.one('assets-back-done'), 'and no old status');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page (the lead’s race): Try again pressed while the register reread is pending settles only when that retry succeeds', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let phase: 'before' | 'failFast' | 'retry' = 'before';
  let releaseRegister: (() => void) | null = null;
  let resolveRetry: ((v: FixedAssetMatchesView) => void) | null = null;
  const { m } = await open('approver', {
    matches: () => {
      if (phase === 'failFast') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      if (phase === 'retry')
        return new Promise<FixedAssetMatchesView>((ok) => (resolveRetry = ok));
      return clone(matches);
    },
    register: () =>
      phase === 'before'
        ? clone(register)
        : new Promise<FixedAssetRegister>((ok) => {
            releaseRegister = () => ok(clone(register));
          }),
    post: async () => {
      phase = 'failFast';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    focused.length = 0;
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => !!m.one('matches-retry') && releaseRegister !== null);
    await settle(4);
    t.ok(
      /couldn't be refreshed/.test(m.text('assets-back-done')),
      'the fast failure: the success, the list not refreshed'
    );
    t.deepEqual(focused, ['#assets-back-done'], 'focus on that status, once');
    phase = 'retry';
    // Not awaited: the retry's read is held open.
    void press(m.one('matches-retry'));
    await waitFor(() => resolveRetry !== null);
    focused.length = 0;
    (releaseRegister as unknown as () => void)();
    await submitted;
    await settle(16);
    t.deepEqual(
      focused,
      [],
      'the register’s answer settles nothing while the retry is pending'
    );
    t.notOk(
      /No lapsed matches remain/.test(m.text('assets-back-done')),
      'no “none remain” from the kept data'
    );
    t.ok(m.one('matches-checking'), 'checking while the retry is pending');
    (resolveRetry as unknown as (v: FixedAssetMatchesView) => void)({
      ...clone(matches),
      accounts: [],
    });
    await settle(16);
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back. No lapsed matches remain to review here.',
      'the retry’s success settles it: none remain, true now'
    );
    t.deepEqual(focused, ['#assets-back-done'], 'focus there once, then');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a non-empty register says it is checking while the matches reread runs', async (t) => {
  const { matches, register } = faMatchOnly();
  let hold = false;
  const { m } = await open('approver', {
    matches: () =>
      hold
        ? new Promise<FixedAssetMatchesView>(() => undefined)
        : clone(matches),
    register: () => clone(register),
  });
  try {
    await waitFor(() => !!m.one('assets-table'));
    t.equal(
      m.byTest('matches-checking').length,
      0,
      'settled: no checking status'
    );
    hold = true;
    await press(m.one('refresh'));
    await settle(8);
    t.equal(
      m.byTest('matches-checking').length,
      1,
      'one checking status while it runs'
    );
    t.ok(m.byTest('match-lapsed-item').length > 0, 'the kept rows stay');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a fast reread failure, then the register’s answer with no retry: still not refreshed, no new focus', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let after = false;
  let releaseRegister: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () => {
      if (after) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(matches);
    },
    register: () =>
      after
        ? new Promise<FixedAssetRegister>((ok) => {
            releaseRegister = () => ok(clone(register));
          })
        : clone(register),
    post: async () => {
      after = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(
      () => !!m.one('assets-back-done') && releaseRegister !== null
    );
    focused.length = 0;
    (releaseRegister as unknown as () => void)();
    await submitted;
    await settle(16);
    t.ok(
      /couldn't be refreshed/.test(m.text('assets-back-done')),
      'still: the list couldn’t be refreshed'
    );
    t.deepEqual(focused, [], 'no focus from the register’s answer');
    t.ok(m.one('matches-retry'), 'Try again is still there');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a matches reread in before the register’s waits for it before saying none remain', async (t) => {
  const { matches, register } = faMatchOnly();
  let after = false;
  let releaseRegister: (() => void) | null = null;
  const fresh = clone(register);
  for (const x of fresh.assets as Any[]) x.lapsedMatches = [];
  const { m } = await open('approver', {
    matches: () => {
      const v = clone(matches);
      if (after) {
        v.accounts = v.accounts.filter((a) => a.account !== A2142);
        for (const a of v.accounts) a.lapsed = [];
      }
      return v;
    },
    register: () =>
      after
        ? new Promise<FixedAssetRegister>((ok) => {
            releaseRegister = () => ok(clone(fresh));
          })
        : clone(register),
    post: async () => {
      after = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    focused.length = 0;
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => releaseRegister !== null);
    await settle(16);
    t.notOk(
      m.one('assets-back-done'),
      'no status while the register is still being read'
    );
    t.deepEqual(focused, [], 'and no focus');
    (releaseRegister as unknown as () => void)();
    await submitted;
    await settle(16);
    t.equal(
      flat(m.one('assets-back-done')),
      'Match taken back. No lapsed matches remain to review here.',
      'both in: none remain, true page-wide'
    );
    t.deepEqual(focused, ['#assets-back-done'], 'focus there once');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a Refresh after a failed reread is a new view: its answer writes no Take-back status and moves no focus', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let phase: 'before' | 'fail' | 'in' = 'before';
  const { m } = await open('approver', {
    matches: () => {
      if (phase === 'fail') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return phase === 'in'
        ? { ...clone(matches), accounts: [] }
        : clone(matches);
    },
    register: () => clone(register),
    post: async () => {
      phase = 'fail';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    phase = 'in';
    focused.length = 0;
    await press(m.one('refresh'));
    await settle(16);
    t.notOk(
      m.one('assets-back-done'),
      'the Refresh clears the status and writes none'
    );
    t.deepEqual(focused, [], 'and moves no focus');
    t.ok(m.one('assets-none'), 'the plain empty view, as read now');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 page: a Take back whose POST answers after a date change settles nothing in the new date', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let answered = false;
  let answer: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () =>
      answered ? { ...clone(matches), accounts: [] } : clone(matches),
    register: () => clone(register),
    post: () =>
      new Promise((ok) => {
        answer = () => {
          answered = true;
          ok({ match: { id: 'x', action: 'unmatched' } });
        };
      }),
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answer !== null);
    await m.router.push('/assets?asOf=2026-03-31');
    await settle(16);
    focused.length = 0;
    (answer as unknown as () => void)();
    await submitted;
    await settle(16);
    t.notOk(m.one('assets-back-done'), 'no Take-back status in the new date');
    t.deepEqual(focused, [], 'and no focus moved');
  } finally {
    m.unmount();
  }
});

test('fa2b v4 words: a lapsed Take back says what happened, and claims no notice is gone (the page’s notice may stay)', (t) => {
  for (const { code: lang } of LANGUAGES) {
    const s = translate(lang, 'assets.match.said.backLapsed', {
      entry: 'JV-1018',
    });
    t.ok(s.includes('JV-1018'), `${lang}: names the entry`);
    t.notOk(
      /notice|Thông báo|Komunikat/i.test(s),
      `${lang}: says nothing about a notice`
    );
  }
  t.end();
});

/* ==================== fa2b v5 (Product/UX answer 6; the lead's v5 answer):
   kept rows never claim to be current; focus after a successful Try again. */
const RETRY_FROM = '[data-test=matches-error]';
const stillTo = () =>
  stillFocused.filter((x) => x.from === RETRY_FROM).map((x) => x.sel);
const currentLines = (m: Any) =>
  m.byTest('match-lapsed-current').map((n: TestNode) => ({
    account: sectionOf(n),
    text: flat(n),
  }));
const historyLines = (m: Any) =>
  m.byTest('match-history-current').map((n: TestNode) => flat(n));

/** The rig's shape: 2141 (register) JV-1012 lapsed; 2142 (match-only) two. */
async function failingAfterTakeBack() {
  const { matches, register } = faMatchOnly();
  const only = matches.accounts.find((a) => a.account === A2142)!;
  const second = {
    ...clone(only.lapsed[0]),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  only.lapsed.push(second);
  let phase: 'before' | 'fail' | 'hold' | 'in' = 'before';
  let release: ((v: FixedAssetMatchesView) => void) | null = null;
  const after = () => {
    const v = clone(matches);
    const o = v.accounts.find((a) => a.account === A2142)!;
    o.lapsed = o.lapsed.filter((l) => l.entry === 'JV-1021');
    return v;
  };
  const r = await open('approver', {
    matches: () => {
      if (phase === 'fail') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      if (phase === 'hold')
        return new Promise<FixedAssetMatchesView>((ok) => (release = ok));
      return phase === 'in' ? after() : clone(matches);
    },
    register: () => clone(register),
    post: async () => {
      phase = 'fail';
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  const set = (p: typeof phase) => (phase = p);
  return { ...r, set, after, release: () => release };
}

test('fa2b v5 page: after a failed reread and a failed Refresh, every kept section and its history say the list may be out of date; a good read brings “current” back', async (t) => {
  const { m, set, after, release } = await failingAfterTakeBack();
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const current = en('assets.match.lapsed.current');
    const stale = en('assets.match.lapsed.stale');
    t.ok(
      currentLines(m).every((x: Any) => x.text === current),
      'at first: current'
    );
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    const accounts = currentLines(m).map((x: Any) => x.account);
    t.ok(
      accounts.includes(A2141) && accounts.includes(A2142),
      'a register-backed and a match-only section are kept'
    );
    t.ok(
      currentLines(m).every((x: Any) => x.text === stale),
      'the failed reread: each says it may be out of date'
    );
    t.ok(
      historyLines(m).length > 0 &&
        historyLines(m).every((x: string) => x === stale),
      'and each history'
    );
    t.ok(
      /the matches/.test(m.text('matches-error')),
      'the error names the matches too'
    );
    await press(m.one('refresh'));
    await settle(16);
    t.notOk(
      m.one('assets-back-done'),
      'the failed Refresh: the Take-back status goes'
    );
    t.ok(
      currentLines(m).every((x: Any) => x.text === stale),
      'but the kept rows still say out of date'
    );
    set('hold');
    void press(m.one('matches-retry'));
    await waitFor(() => release() !== null);
    await settle(4);
    t.ok(
      currentLines(m).every((x: Any) => x.text === stale),
      'still out of date while Try again runs (no error is no proof)'
    );
    set('in');
    (release() as unknown as (v: FixedAssetMatchesView) => void)(after());
    await settle(16);
    t.ok(
      currentLines(m).length > 0 &&
        currentLines(m).every((x: Any) => x.text === current),
      'the good read: current again'
    );
    t.ok(
      historyLines(m).every((x: string) => x === current),
      'and in the history'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v5 page: a first matches read that fails says the entries and the matches couldn’t be checked, with no row shown', async (t) => {
  const { m } = await open('approver', {
    matches: () => {
      throw new ApiError(503, 'UNAVAILABLE', 'busy');
    },
  });
  try {
    await waitFor(() => !!m.one('matches-error'));
    t.ok(
      /entries naming no asset and the matches/.test(m.text('matches-error')),
      'both named'
    );
    t.equal(m.byTest('match-lapsed-item').length, 0, 'no row shown');
    t.equal(m.byTest('match-lapsed-current').length, 0, 'no current claim');
  } finally {
    m.unmount();
  }
});

test('fa2b v5 page: Try again succeeding after a failed Refresh moves focus once, if still there, to the first match-only heading with lapsed rows', async (t) => {
  const { m, set } = await failingAfterTakeBack();
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    await press(m.one('refresh'));
    await settle(16);
    focused.length = 0;
    stillFocused.length = 0;
    set('in');
    await press(m.one('matches-retry'));
    await settle(16);
    t.deepEqual(
      stillTo(),
      [`#${sectionId(A2142)}`],
      'the 2142 heading, once, only if focus is still where Try again was'
    );
    // fa2b v6: the mock records guarded focus in `focused` too.
    t.deepEqual(
      focused.filter((x) => !stillFocused.some((y) => y.sel === x)),
      [],
      'no unconditional focus'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v5 page: with only register-backed lapsed rows left, the retry focuses that account’s heading', async (t) => {
  let fail = false;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return matchesView();
    },
  });
  try {
    await waitFor(() => m.byTest('match-lapsed-item').length > 0);
    fail = true;
    await press(m.one('refresh'));
    await settle(16);
    t.ok(m.one('matches-retry'), 'the Refresh failed');
    t.ok(
      currentLines(m).every(
        (x: Any) => x.text === en('assets.match.lapsed.stale')
      ),
      'the register-backed section says out of date'
    );
    fail = false;
    stillFocused.length = 0;
    await press(m.one('matches-retry'));
    await settle(16);
    const first = matchSections(registerView(), matchesView()).find(
      (s) => s.view.lapsed.length
    )!;
    t.deepEqual(
      stillTo(),
      [`#${first.section}`],
      'the first account with lapsed rows'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v5 page: a first load that failed, then a retry with no lapsed row anywhere: a status that claims no Take back, focused if still there', async (t) => {
  let fail = true;
  const none = matchesView();
  for (const a of none.accounts) a.lapsed = [];
  const reg = registerView();
  for (const x of reg.assets as Any[]) x.lapsedMatches = [];
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(none);
    },
    register: () => clone(reg),
  });
  try {
    await waitFor(() => !!m.one('matches-retry'));
    fail = false;
    stillFocused.length = 0;
    await press(m.one('matches-retry'));
    await settle(16);
    t.equal(
      flat(m.one('assets-back-done')),
      en('assets.match.checkedNone'),
      'the status says only what is true'
    );
    t.notOk(
      /taken back/i.test(m.text('assets-back-done')),
      'no Take back claimed'
    );
    t.deepEqual(stillTo(), ['#assets-back-done'], 'a stable place for focus');
  } finally {
    m.unmount();
  }
});

test('fa2b v5 page: a failed retry moves no focus; a pending Take-back settlement places focus itself', async (t) => {
  const { m, set } = await failingAfterTakeBack();
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    const sec = m
      .byTest('match-section')
      .find((n: TestNode) => n.props['data-account'] === A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => !!m.one('assets-back-done'));
    stillFocused.length = 0;
    focused.length = 0;
    await press(m.one('matches-retry'));
    await settle(16);
    t.deepEqual(stillTo(), [], 'a failed retry: focus stays on Try again');
    t.deepEqual(focused, [], 'nothing else moves it');
    set('in');
    await press(m.one('matches-retry'));
    await settle(16);
    t.deepEqual(
      stillTo(),
      [],
      'the retry rule does nothing while a Take back settles'
    );
    t.deepEqual(
      focused,
      [`#${sectionId(A2142)}`],
      'the settlement focuses the remaining heading, once'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v5 lib: focusAfterIfStill leaves focus the owner moved elsewhere (the place the page names is Try again’s)', async (t) => {
  const real = focusHeading.focusAfterIfStill;
  const heading = {
    tagName: 'H2',
    hasAttribute: () => true,
    setAttribute: noop,
    focus: () => (hit = true),
    getClientRects: () => [1],
    isConnected: true,
  };
  let hit = false;
  const elsewhere = { closest: (s: string) => (s === RETRY_FROM ? null : {}) };
  const doc = {
    activeElement: elsewhere,
    body: {},
    querySelector: () => heading,
  } as Any;
  t.notOk(await real('#h', RETRY_FROM, {}, doc), 'moved away: not taken');
  t.notOk(hit, 'no focus');
  const gone = {
    activeElement: null,
    body: {},
    querySelector: () => heading,
  } as Any;
  t.ok(
    await real('#h', RETRY_FROM, {}, gone),
    'Try again gone (focus on nothing): taken'
  );
  t.ok(hit, 'focused');
  t.end();
});

/* ==================== fa2b v5 (the verifier's interim note on 9c6c6683; the
   lead's v5b rulings). The verifier's probe, adopted (all but the reread
   count, ruling 3), and pins for rulings 2–4. */
const sectionNode = (m: Any, account: string) =>
  m
    .byTest('match-section')
    .find((n: TestNode) => n.props['data-account'] === account) as
    | TestNode
    | undefined;

test('fa2b v5b lib: the register line drops the taken-back match by account and id only', (t) => {
  const { register } = faMatchOnly();
  const reg = clone(register);
  const line = (reg.assets as Any[]).find((x) => x.lapsedMatches?.length)!;
  const l = line.lapsedMatches[0];
  const twin = { ...clone(l), account: A2143 };
  line.lapsedMatches = [l, twin];
  const after = registerWithoutTakenBack(reg, l.account, l.id);
  const kept = (after.assets as Any[]).find(
    (x) => x.name === line.name
  )!.lapsedMatches;
  t.deepEqual(
    kept.map((x: Any) => x.account),
    [A2143],
    'the same id under another account stays'
  );
  t.equal(line.lapsedMatches.length, 2, 'the input is not changed');
  t.end();
});

test('fa2b v5b page (verifier interim probe): the exact taken-back lapsed row leaves every held presentation while the reread is pending', async (t) => {
  const { matches, register } = faMatchOnly();
  let after = false;
  let matchesRead = false;
  const { m } = await open('approver', {
    matches: () => {
      if (!after) return clone(matches);
      matchesRead = true;
      return new Promise<FixedAssetMatchesView>(() => undefined);
    },
    register: () =>
      after
        ? new Promise<FixedAssetRegister>(() => undefined)
        : clone(register),
    post: async () => {
      after = true;
      return { match: { id: 'x', action: 'unmatched' } };
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    const sec = sectionNode(m, A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => matchesRead);
    await settle(8);
    t.notOk(
      m
        .byTest('match-lapsed-item')
        .some((n: TestNode) => flat(n).includes('JV-1020')),
      'the section row itself is gone'
    );
    t.deepEqual(
      m
        .byTest('asset-lapsed')
        .map((n: TestNode) => flat(n))
        .filter((x: string) => x.includes('JV-1020')),
      [],
      'the register-line presentation of the same taken-back match is gone too'
    );
    // The probe's assertion, made exact: 2142's section is gone, and every
    // link left (TS-A's JV-1012 to 2141) has its section on the page.
    t.notOk(sectionNode(m, A2142), '2142’s section went with its last row');
    t.ok(
      m
        .byTest('asset-lapsed-link')
        .every((n: TestNode) =>
          m
            .byTest('match-section')
            .some(
              (x: TestNode) =>
                `#${x.props.id ?? ''}` === n.props.href ||
                `#${sectionId(String(x.props['data-account']))}` ===
                  n.props.href
            )
        ),
      'no register-line link points at a section the local removal removed'
    );
    void submitted;
  } finally {
    m.unmount();
  }
});

test('fa2b v5b page (verifier interim probe): a first-load matches failure leaves no dead register-line links', async (t) => {
  const { register } = faMatchOnly();
  const { m } = await open('approver', {
    matches: () => {
      throw new ApiError(503, 'UNAVAILABLE', 'busy');
    },
    register: () => clone(register),
  });
  try {
    await waitFor(() => !!m.one('matches-error'));
    t.equal(
      m.byTest('match-section').length,
      0,
      'no section without match data'
    );
    t.equal(
      m.byTest('asset-lapsed-link').length,
      0,
      'no See-account link is shown when its target cannot exist'
    );
    t.ok(
      m.byTest('asset-lapsed').length > 0,
      'the sentence itself stays, as the register read it'
    );
    t.equal(
      m.byTest('assets-review-link').length,
      0,
      'nor a banner Review link to a section that isn’t there'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v5b page (verifier interim probe): a Take-back POST resolving during a date change is inert in the new date', async (t) => {
  const { matches, register } = faMatchOnly();
  let answerPost: (() => void) | null = null;
  let dateChanging = false;
  const emptyMatches = { ...clone(matches), accounts: [] };
  const emptyRegister = { ...clone(register), assets: [] };
  const { m } = await open('approver', {
    matches: () => clone(dateChanging ? emptyMatches : matches),
    register: () => clone(dateChanging ? emptyRegister : register),
    post: () =>
      new Promise((ok) => {
        answerPost = () => ok({ match: { id: 'x', action: 'unmatched' } });
      }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    const sec = sectionNode(m, A2142);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answerPost !== null);
    dateChanging = true;
    const nav = m.router.push('/assets?asOf=2026-03-31');
    await Promise.resolve();
    focused.length = 0;
    (answerPost as unknown as () => void)();
    await nav;
    await submitted;
    await settle(24);
    t.notOk(
      m.one('assets-back-done'),
      'no Take-back completion status is written into the new date'
    );
    t.deepEqual(focused, [], 'no focus is moved by the old action');
  } finally {
    m.unmount();
  }
});

test('fa2b v5b page: Try again stays mounted and busy while it runs; a failed retry leaves it where it was', async (t) => {
  let phase: 'ok' | 'fail' | 'hold' = 'ok';
  let release: ((v: FixedAssetMatchesView) => void) | null = null;
  const { m, calls } = await open('approver', {
    matches: () => {
      if (phase === 'fail') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      if (phase === 'hold')
        return new Promise<FixedAssetMatchesView>((ok, no) => {
          release = ok;
          rejectHeld = no;
        });
      return matchesView();
    },
  });
  let rejectHeld: ((e: unknown) => void) | null = null;
  try {
    await waitFor(() => m.byTest('match-lapsed-item').length > 0);
    phase = 'fail';
    await press(m.one('refresh'));
    await settle(16);
    const button = m.one('matches-retry');
    t.ok(button, 'Try again after the failed Refresh');
    phase = 'hold';
    stillFocused.length = 0;
    focused.length = 0;
    void press(button);
    await waitFor(() => release !== null);
    await settle(4);
    t.equal(
      m.one('matches-retry'),
      button,
      'the same Try again stays while it runs'
    );
    t.equal(
      m.one('matches-retry')?.props['aria-busy'],
      'true',
      'and reads busy'
    );
    const reads = calls.filter(
      (c: Any) => c.view === 'fixed-asset-matches'
    ).length;
    await press(m.one('matches-retry'));
    await settle(4);
    t.equal(
      calls.filter((c: Any) => c.view === 'fixed-asset-matches').length,
      reads,
      'a second press while it runs starts nothing'
    );
    (rejectHeld as unknown as (e: unknown) => void)(
      new ApiError(503, 'UNAVAILABLE', 'busy')
    );
    await settle(16);
    t.equal(
      m.one('matches-retry'),
      button,
      'the failed retry: still the same Try again (focus stays on it)'
    );
    t.notOk(m.one('matches-retry')?.props['aria-busy'], 'no longer busy');
    t.deepEqual([stillTo(), focused], [[], []], 'nothing moves focus');
  } finally {
    m.unmount();
  }
});

test('fa2b v5b page: Refresh reads busy and ignores presses while either read runs', async (t) => {
  let phase: 'ok' | 'fail' | 'hold' = 'ok';
  const { m, calls } = await open('approver', {
    matches: () => {
      if (phase === 'fail') throw new ApiError(503, 'UNAVAILABLE', 'busy');
      if (phase === 'hold')
        return new Promise<FixedAssetMatchesView>(() => undefined);
      return matchesView();
    },
  });
  try {
    await waitFor(() => m.byTest('match-lapsed-item').length > 0);
    phase = 'fail';
    await press(m.one('refresh'));
    await settle(16);
    phase = 'hold';
    void press(m.one('matches-retry'));
    await settle(4);
    t.equal(
      m.one('refresh')?.props['aria-busy'],
      'true',
      'busy while the matches read runs (the register’s is done)'
    );
    t.notOk(
      m.one('refresh')?.props.disabled,
      'not disabled: it keeps its focus'
    );
    const before = calls.length;
    await press(m.one('refresh'));
    await settle(8);
    t.equal(calls.length, before, 'a press then starts nothing');
  } finally {
    m.unmount();
  }
});

test('fa2b v5b page: a Take back whose POST answers after a Refresh belongs to the older view: no status, no focus', async (t) => {
  const { matches, register } = emptyView('assetRemoved');
  let answered = false;
  let answer: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () =>
      answered ? { ...clone(matches), accounts: [] } : clone(matches),
    register: () => clone(register),
    post: () =>
      new Promise((ok) => {
        answer = () => {
          answered = true;
          ok({ match: { id: 'x', action: 'unmatched' } });
        };
      }),
  });
  try {
    await waitFor(() => !!m.one('assets-orphans'));
    await press(within(m.byTest('match-lapsed-item')[0], 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Tài sản đã xóa khỏi sổ (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answer !== null);
    await press(m.one('refresh'));
    await settle(16);
    focused.length = 0;
    (answer as unknown as () => void)();
    await submitted;
    await settle(16);
    t.notOk(m.one('assets-back-done'), 'no Take-back status in the newer view');
    t.deepEqual(focused, [], 'and no focus moved');
    t.equal(
      m.byTest('match-lapsed-item').length,
      0,
      'the row is gone all the same (the server took it back)'
    );
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the verifier's verdict-v5): a Take back's
   answer belongs to its own action and view; a retry's completion is
   page-wide. The verifier's exact-head probe, adopted unchanged. */
test('fa2b v6 page (verifier v5 probe): a register-backed Take back answering after Refresh moves no focus', async (t) => {
  const { matches, register } = faMatchOnly();
  let answerPost: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () => clone(matches),
    register: () => clone(register),
    post: () =>
      new Promise((ok) => {
        answerPost = () => ok({ match: { id: 'x', action: 'unmatched' } });
      }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2141));
    const sec = sectionNode(m, A2141);
    await press(
      within(within(sec, 'match-lapsed-item')[0], 'match-take-back')[0]
    );
    await type(m.one('match-back-note'), 'Bút toán đã bị hủy (synthetic)');
    const submitted = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answerPost !== null);
    await press(m.one('refresh'));
    await settle(16);
    focused.length = 0;
    (answerPost as unknown as () => void)();
    await submitted;
    await settle(24);
    t.deepEqual(
      focused,
      [],
      'no focus is moved by an answer from the older view'
    );
    t.equal(
      m.byTest('match-said').length,
      0,
      'no section status is written by an answer from the older view'
    );
  } finally {
    m.unmount();
  }
});

/* Changed from the verifier's probe (the lead's v6 answer: one send at a
   time): the second Take back can no longer be sent while the first is
   being sent, so this pin now shows that press is ignored (nothing sent,
   its form and note kept, the button busy), then the older answer, after
   the Refresh, writes no status and moves no focus, then the second is
   sent once and settles in its own view. */
test('fa2b v6 page (verifier v5 probe, changed): an older Take back cannot borrow a newer start on the same account', async (t) => {
  const base = faMatchOnly();
  const only = base.matches.accounts.find((a) => a.account === A2142)!;
  const second = {
    ...clone(only.lapsed[0]),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  only.lapsed.push(second);
  const serverMatches = clone(base.matches);
  const serverRegister = clone(base.register);
  const answers = new Map<string, () => void>();
  const removeEntry = (entry: string) => {
    for (const a of serverMatches.accounts)
      a.lapsed = a.lapsed.filter((l) => l.entry !== entry);
    for (const x of serverRegister.assets as Any[])
      if (x.lapsedMatches)
        x.lapsedMatches = x.lapsedMatches.filter((l: Any) => l.entry !== entry);
  };
  const { m } = await open('approver', {
    matches: () => clone(serverMatches),
    register: () => clone(serverRegister),
    post: (body: Any) =>
      new Promise((ok) => {
        answers.set(String(body.entry), () => {
          removeEntry(String(body.entry));
          ok({ match: { id: 'x', action: 'unmatched' } });
        });
      }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    const sec = () => sectionNode(m, A2142);
    const row = (entry: string) =>
      within(sec(), 'match-lapsed-item').find((n: TestNode) =>
        flat(n).includes(entry)
      );
    await press(within(row('JV-1020'), 'match-take-back')[0]);
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    const first = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answers.has('JV-1020'));

    // A Refresh is a new view. While it runs/has run, the kept row still lets
    // the owner open another Take back on the same account.
    await press(m.one('refresh'));
    await settle(16);
    await press(within(row('JV-1021'), 'match-take-back')[0]);
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await settle(8);
    t.notOk(answers.has('JV-1021'), 'the second send waits: nothing sent');
    t.equal(
      m.one('match-back-send')?.props['aria-busy'],
      'true',
      'its button is busy, not disabled'
    );
    t.notOk(m.one('match-back-send')?.props.disabled, 'not disabled');
    t.equal(
      m.one('match-back-note')?.props.value ??
        m.one('match-back-note')?.props.modelValue,
      'Tài sản đã đổi tài khoản (synthetic)',
      'its note is kept'
    );

    // The older first response arrives; it belongs to the pre-Refresh view.
    focused.length = 0;
    (answers.get('JV-1020') as unknown as () => void)();
    await first;
    await settle(24);
    t.notOk(
      m.one('assets-back-done'),
      'the older answer writes no Take-back status in the newer view'
    );
    t.deepEqual(focused, [], 'the older answer moves no focus');
    t.ok(m.one('match-back-form'), 'the newer form is still open');
    const secondPost = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answers.has('JV-1021'));
    t.equal(answers.size, 2, 'now the second is sent, once');
    (answers.get('JV-1021') as unknown as () => void)();
    await secondPost;
    await settle(24);
    t.ok(
      m.one('assets-back-done'),
      'the second settles in its own view (a status)'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (verifier v5 probe): a retry never says none remain while a register line still shows one', async (t) => {
  const base = faMatchOnly();
  const none = clone(base.matches);
  for (const a of none.accounts) a.lapsed = [];
  let fail = true;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(none);
    },
    register: () => clone(base.register),
  });
  try {
    await waitFor(() => !!m.one('matches-retry'));
    fail = false;
    await press(m.one('matches-retry'));
    await settle(16);
    t.notOk(
      m.one('assets-back-done'),
      'no “none to review” status while a register line still shows a lapsed match'
    );
    t.ok(
      m.byTest('asset-lapsed').length > 0,
      'probe setup: such a register line is visible'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (verifier v5 probe): an older Take-back answer does not close a newer Take-back form', async (t) => {
  const base = faMatchOnly();
  const only = base.matches.accounts.find((a) => a.account === A2142)!;
  const second = {
    ...clone(only.lapsed[0]),
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  };
  only.lapsed.push(second);
  let answerFirst: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () => clone(base.matches),
    register: () => clone(base.register),
    post: () =>
      new Promise((ok) => {
        answerFirst = () => ok({ match: { id: 'x', action: 'unmatched' } });
      }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    const sec = () => sectionNode(m, A2142);
    const row = (entry: string) =>
      within(sec(), 'match-lapsed-item').find((n: TestNode) =>
        flat(n).includes(entry)
      );
    await press(within(row('JV-1020'), 'match-take-back')[0]);
    await type(
      m.one('match-back-note'),
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    const first = call(m.one('match-back-form'), 'onSubmit', {
      preventDefault: noop,
    });
    await waitFor(() => answerFirst !== null);

    // The owner may leave the first send running and open the next row. That
    // newer form and its typed note are not the older POST's to clear.
    await press(within(row('JV-1021'), 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Ghi chú đang soạn cho JV-1021');
    (answerFirst as unknown as () => void)();
    await first;
    await settle(16);
    const form = m.one('match-back-form');
    t.ok(form, 'the newer Take-back form stays open');
    t.equal(
      (m.one('match-back-note')?.props.value ??
        m.one('match-back-note')?.props.modelValue) as string,
      'Ghi chú đang soạn cho JV-1021',
      'its typed note is not discarded'
    );
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the lead's v6 answer; CASES-v6.md): one
   send at a time, the newest action owns the page, one focus rule. */
const lapsedRow = (m: Any, account: string, entry: string) =>
  within(sectionNode(m, account), 'match-lapsed-item').find((n: TestNode) =>
    flat(n).includes(entry)
  );
async function openTakeBack(m: Any, account: string, entry: string) {
  await press(within(lapsedRow(m, account, entry), 'match-take-back')[0]);
  await type(m.one('match-back-note'), 'Tài sản đã đổi tài khoản (synthetic)');
}
const sendBack = (m: Any) =>
  call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
const posts = (calls: { name: string }[]) =>
  calls.filter((c) => c.name === 'fixedAssetMatch').length;
const reads = (calls: { name: string; view?: string }[]) =>
  calls.filter((c) => c.view === 'fixed-asset-matches').length;

test('fa2b v6 page (cases: Sending → another send): a Match pressed while a Take back is being sent is ignored, busy, its text kept; afterwards it is sent once, and its focus is guarded from its own review', async (t) => {
  let release: (() => void) | null = null;
  const { m, calls } = await open('approver', {
    matches: () => clone(faMatchOnly().matches),
    register: () => clone(faMatchOnly().register),
    post: (body: Any) =>
      body.answer === 'unmatched'
        ? new Promise((ok) => (release = () => ok({ success: true })))
        : Promise.resolve({ success: true }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBack(m, A2142, 'JV-1020');
    void sendBack(m);
    await waitFor(() => release !== null);
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    focused.length = 0;
    await submit(m);
    await settle(8);
    t.equal(posts(calls), 1, 'the Match is not sent while the Take back is');
    t.equal(
      m.one('match-confirm')?.props['aria-busy'],
      'true',
      'Confirm is busy'
    );
    t.notOk(m.one('match-confirm')?.props.disabled, 'not disabled');
    t.equal(
      (m.one('match-note') as Any).props.value,
      'Lịch khấu hao TS-C tháng 4 (synthetic)',
      'its note kept'
    );
    t.deepEqual(focused, [], 'the ignored press moves no focus');
    (release as unknown as () => void)();
    await settle(24);
    t.ok(m.one('match-form'), 'the Take back’s answer leaves the review open');
    stillFocused.length = 0;
    await submit(m);
    await settle(24);
    t.equal(posts(calls), 2, 'then the Match is sent, once');
    t.ok(
      stillFocused.some((x) => x.from.endsWith('-JV-1007-detail')),
      'its focus moves only from its own review'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Sending → Refresh → the answer succeeds): the older answer rereads, so a read that started before it can’t bring the row back; no line, no status, no focus', async (t) => {
  const base = faMatchOnly();
  const server = clone(base.matches);
  const before = clone(base.matches);
  let hold = false;
  const held: (() => void)[] = [];
  let answer: (() => void) | null = null;
  const { m, calls } = await open('approver', {
    matches: () =>
      hold
        ? new Promise((ok) => held.push(() => ok(clone(before))))
        : clone(server),
    register: () => clone(base.register),
    post: () =>
      new Promise((ok) => {
        answer = () => {
          for (const a of server.accounts)
            a.lapsed = a.lapsed.filter((l) => l.entry !== 'JV-1020');
          ok({ success: true });
        };
      }),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBack(m, A2141, 'JV-1012');
    await openTakeBack(m, A2142, 'JV-1020');
    void sendBack(m);
    await waitFor(() => answer !== null);
    hold = true;
    await press(m.one('refresh'));
    await settle(8);
    hold = false;
    const n = reads(calls);
    focused.length = 0;
    (answer as unknown as () => void)();
    await settle(24);
    t.ok(reads(calls) > n, 'the answer rereads');
    held.forEach((f) => f());
    await settle(24);
    t.notOk(
      m
        .byTest('match-lapsed-item')
        .some((x: TestNode) => /JV-1020/.test(flat(x))),
      'the taken-back row stays gone'
    );
    t.notOk(m.one('assets-back-done'), 'no status');
    t.equal(m.byTest('match-said').length, 0, 'no section line');
    t.deepEqual(focused, [], 'no focus');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Sending → the answer fails): the refusal in its form, focus guarded from it; the send is free again', async (t) => {
  let fail = true;
  const { m, calls } = await open('approver', {
    matches: () => clone(faMatchOnly().matches),
    register: () => clone(faMatchOnly().register),
    post: async () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return { success: true };
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2141));
    await openTakeBack(m, A2141, 'JV-1012');
    stillFocused.length = 0;
    await sendBack(m);
    await settle(8);
    t.ok(m.one('match-back-error'), 'the refusal is shown');
    t.ok(
      stillFocused.some(
        (x) => x.sel.endsWith('-back-error') && x.from.endsWith('-back-form')
      ),
      'focus to it, only from its own form'
    );
    t.ok(lapsedRow(m, A2141, 'JV-1012'), 'the row stays');
    fail = false;
    await sendBack(m);
    await settle(24);
    t.equal(posts(calls), 2, 'the send is free again');
    t.ok(
      stillFocused.some(
        (x) => x.sel === `#${sectionId(A2141)}` && x.from.endsWith('-back-form')
      ),
      'a register-backed success focuses its heading only from its own form'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Rereading → another send): a newer send closes an earlier Take back still settling: it says nothing more and moves no focus', async (t) => {
  const base = faMatchOnly();
  const server = clone(base.matches);
  let hold = false;
  const held: (() => void)[] = [];
  const answers: (() => void)[] = [];
  const { m } = await open('approver', {
    matches: () =>
      hold
        ? new Promise((ok) => held.push(() => ok(clone(server))))
        : clone(server),
    register: () => clone(base.register),
    post: (body: Any) =>
      new Promise((ok) =>
        answers.push(() => {
          for (const a of server.accounts)
            a.lapsed = a.lapsed.filter((l) => l.entry !== body.entry);
          ok({ success: true });
        })
      ),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBack(m, A2141, 'JV-1012');
    void sendBack(m);
    await waitFor(() => answers.length === 1);
    hold = true;
    answers[0]();
    await settle(8);
    t.ok(held.length > 0, 'probe: its reread is running');
    hold = false;
    await openTakeBack(m, A2142, 'JV-1020');
    void sendBack(m);
    await waitFor(() => answers.length === 2);
    focused.length = 0;
    held.forEach((f) => f());
    await settle(24);
    t.notOk(
      focused.includes(`#${sectionId(A2141)}`),
      'the earlier section doesn’t take focus'
    );
    t.notOk(m.one('assets-back-done'), 'and no status');
    stillFocused.length = 0;
    answers[1]();
    await settle(24);
    t.ok(m.one('assets-back-done'), 'the newer Take back settles as usual');
    t.ok(
      stillFocused.some(
        (x) => x.sel === '#assets-back-done' && x.from.endsWith('-back-form')
      ),
      'its focus moves only from its own form'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Try again running → success with only a register line left): no status; focus, if still there, to the first register-line warning', async (t) => {
  const base = faMatchOnly();
  const none = clone(base.matches);
  for (const a of none.accounts) a.lapsed = [];
  let fail = true;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(none);
    },
    register: () => clone(base.register),
  });
  try {
    await waitFor(() => !!m.one('matches-retry'));
    fail = false;
    stillFocused.length = 0;
    await press(m.one('matches-retry'));
    await settle(16);
    t.deepEqual(
      stillTo(),
      ['[data-test=asset-lapsed]'],
      'once, to the register line'
    );
    t.notOk(m.one('assets-back-done'), 'no status');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Sending → another form opened): a Match’s answer leaves the newer review the owner opened, and its note', async (t) => {
  let answer: (() => void) | null = null;
  const { m } = await open('approver', {
    post: () => new Promise((ok) => (answer = () => ok({ success: true }))),
  });
  try {
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    void submit(m);
    await waitFor(() => answer !== null);
    await press(within(row(m, 'JV-1006'), 'match-review')[0]);
    await settle(8);
    await type(m.one('match-note'), 'Ghi chú đang soạn cho JV-1006');
    (answer as unknown as () => void)();
    await settle(24);
    t.ok(m.one('match-form'), 'the newer review stays open');
    t.equal(
      (m.one('match-note') as Any).props.value,
      'Ghi chú đang soạn cho JV-1006',
      'its note is kept'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (cases: Sending → Refresh): a Match answering after a Refresh writes no line and moves no focus; it rereads', async (t) => {
  let answer: (() => void) | null = null;
  const { m, calls } = await open('approver', {
    post: () => new Promise((ok) => (answer = () => ok({ success: true }))),
  });
  try {
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    void submit(m);
    await waitFor(() => answer !== null);
    await press(m.one('refresh'));
    await settle(16);
    const n = reads(calls);
    focused.length = 0;
    (answer as unknown as () => void)();
    await settle(24);
    t.equal(m.byTest('match-said').length, 0, 'no line');
    t.deepEqual(focused, [], 'no focus');
    t.notOk(m.one('match-form'), 'its own review closes');
    t.ok(reads(calls) > n, 'it rereads');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6b (LEAD-ANSWER-v6b: the nine rules). Pins by
   rule; the list is in CASES-v6.md. */
const backFormIn = (m: Any, account: string) =>
  within(sectionNode(m, account), 'match-back-form')[0];
const backNoteIn = (m: Any, account: string) =>
  within(sectionNode(m, account), 'match-back-note')[0];
async function openTakeBackIn(
  m: Any,
  account: string,
  entry: string,
  note: string
) {
  await press(within(lapsedRow(m, account, entry), 'match-take-back')[0]);
  await type(backNoteIn(m, account), note);
}
const sendBackIn = (m: Any, account: string) =>
  call(backFormIn(m, account), 'onSubmit', { preventDefault: noop });
const noteOf = (n: TestNode | undefined) =>
  (n as Any)?.props.value ?? (n as Any)?.props.modelValue;
/** Focus that moved unguarded (the mock records guarded focus too). */
const unguarded = () =>
  focused.filter((x) => !stillFocused.some((y) => y.sel === x));
/** Only 2142's lapsed match is left anywhere (so "none remain" can be true). */
function only2142() {
  const base = faMatchOnly();
  for (const a of base.matches.accounts) if (a.account !== A2142) a.lapsed = [];
  for (const x of base.register.assets as Any[])
    if (x.lapsedMatches) x.lapsedMatches = [];
  return base;
}

test('fa2b v6b rule 1: a Take back in another section, and a Take back while a Match is being sent, are not sent; each is sent once afterwards', async (t) => {
  const answers: (() => void)[] = [];
  const { m, calls } = await open('approver', {
    matches: () => clone(faMatchOnly().matches),
    register: () => clone(faMatchOnly().register),
    post: () => new Promise((ok) => answers.push(() => ok({ success: true }))),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBackIn(
      m,
      A2141,
      'JV-1012',
      'Tài sản đã thanh lý (synthetic)'
    );
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    void sendBackIn(m, A2141);
    await waitFor(() => answers.length === 1);
    await sendBackIn(m, A2142);
    await settle(8);
    t.equal(posts(calls), 1, 'another section’s Take back waits');
    t.equal(
      within(backFormIn(m, A2142), 'match-back-send')[0]?.props['aria-busy'],
      'true',
      'its button busy'
    );
    t.equal(
      noteOf(backNoteIn(m, A2142)),
      'Tài sản đã đổi tài khoản (synthetic)',
      'its note kept'
    );
    answers[0]();
    await settle(24);
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    void submit(m);
    await waitFor(() => answers.length === 2);
    await sendBackIn(m, A2142);
    await settle(8);
    t.equal(posts(calls), 2, 'a Take back waits while a Match is sent');
    answers[1]();
    await settle(24);
    void sendBackIn(m, A2142);
    await waitFor(() => answers.length === 3);
    t.equal(posts(calls), 3, 'then it is sent, once');
    answers[2]();
    await settle(24);
  } finally {
    m.unmount();
  }
});

/** A page whose matches Refresh failed (Try again shown) with rows kept. */
async function failedRefresh(
  over: Partial<Server> & { failMatches: () => boolean }
) {
  const r = await open('approver', {
    matches: () => {
      if (over.failMatches()) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return over.matches ? over.matches() : clone(faMatchOnly().matches);
    },
    register: over.register ?? (() => clone(faMatchOnly().register)),
    ...(over.post ? { post: over.post } : {}),
  });
  return r;
}

for (const when of ['before', 'after'] as const)
  test(`fa2b v6b rule 2: Try again pressed during a send, ending ${when} the answer: no status from it, no focus from it`, async (t) => {
    let fail = false;
    let holdRetry = false;
    const heldRetry: (() => void)[] = [];
    const answers: (() => void)[] = [];
    const base = faMatchOnly();
    const { m } = await open('approver', {
      matches: () => {
        if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
        if (holdRetry)
          return new Promise((ok) =>
            heldRetry.push(() => ok(clone(base.matches)))
          );
        return clone(base.matches);
      },
      register: () => clone(base.register),
      post: () =>
        new Promise((ok) => answers.push(() => ok({ success: true }))),
    });
    try {
      await waitFor(() => !!sectionNode(m, A2141));
      fail = true;
      await press(m.one('refresh'));
      await waitFor(() => !!m.one('matches-retry'));
      fail = false;
      await openTakeBackIn(
        m,
        A2141,
        'JV-1012',
        'Tài sản đã thanh lý (synthetic)'
      );
      void sendBackIn(m, A2141);
      await waitFor(() => answers.length === 1);
      holdRetry = when === 'after';
      stillFocused.length = 0;
      focused.length = 0;
      await press(m.one('matches-retry'));
      await settle(8);
      if (when === 'after') {
        holdRetry = false;
        answers[0]();
        await settle(8);
        heldRetry.forEach((f) => f());
      }
      await settle(24);
      t.deepEqual(stillTo(), [], 'no focus from Try again');
      t.notOk(
        m.one('assets-back-done') &&
          m.text('assets-back-done') === en('assets.match.checkedNone'),
        'no “none to review” status from Try again'
      );
      if (when === 'before') answers[0]();
      await settle(16);
    } finally {
      m.unmount();
    }
  });

for (const fails of [false, true])
  for (const by of ['Refresh', 'date'] as const)
    test(`fa2b v6b rule 2/6: a ${by} during a send, then the answer ${
      fails ? 'fails' : 'succeeds'
    }: no line, no status, no unguarded focus; the send is free again`, async (t) => {
      const answers: ((ok: boolean) => void)[] = [];
      const { m, calls } = await open('approver', {
        matches: () => clone(faMatchOnly().matches),
        register: () => clone(faMatchOnly().register),
        post: () =>
          new Promise((ok, no) =>
            answers.push((good) =>
              good
                ? ok({ success: true })
                : no(new ApiError(503, 'UNAVAILABLE', 'busy'))
            )
          ),
      });
      try {
        await waitFor(() => !!sectionNode(m, A2141));
        await openTakeBackIn(
          m,
          A2141,
          'JV-1012',
          'Tài sản đã thanh lý (synthetic)'
        );
        void sendBackIn(m, A2141);
        await waitFor(() => answers.length === 1);
        if (by === 'Refresh') await press(m.one('refresh'));
        else await m.router.push('/assets?asOf=2026-11-30');
        await settle(16);
        focused.length = 0;
        stillFocused.length = 0;
        answers[0](!fails);
        await settle(24);
        t.equal(m.byTest('match-said').length, 0, 'no section line');
        t.notOk(m.one('assets-back-done'), 'no status');
        t.deepEqual(unguarded(), [], 'no unguarded focus');
        if (fails && by === 'Refresh') {
          t.ok(m.one('match-back-error'), 'the refusal shows in its form');
          t.equal(m.one('match-back-error')?.props.role, 'alert', 'announced');
          t.notOk(
            stillFocused.some((x) => x.sel.endsWith('-back-error')),
            'without moving focus, even from its own form'
          );
        }
        if (fails && by === 'date')
          t.notOk(
            m.one('match-back-error'),
            'after a date change nothing shows'
          );
        await waitFor(() => !!sectionNode(m, A2141));
        if (!backFormIn(m, A2141))
          await openTakeBackIn(
            m,
            A2141,
            'JV-1012',
            'Tài sản đã thanh lý (synthetic)'
          );
        void sendBackIn(m, A2141);
        await waitFor(() => answers.length === 2);
        t.equal(posts(calls), 2, 'the send is free again');
        answers[1](true);
        await settle(16);
      } finally {
        m.unmount();
      }
    });

test('fa2b v6b rule 2: a newer send during Try again takes status and focus from it', async (t) => {
  let fail = false;
  let hold = false;
  const held: (() => void)[] = [];
  const answers: (() => void)[] = [];
  const base = faMatchOnly();
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      if (hold)
        return new Promise((ok) => held.push(() => ok(clone(base.matches))));
      return clone(base.matches);
    },
    register: () => clone(base.register),
    post: () => new Promise((ok) => answers.push(() => ok({ success: true }))),
  });
  try {
    await waitFor(() => !!sectionNode(m, A2141));
    fail = true;
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('matches-retry'));
    fail = false;
    await openTakeBackIn(
      m,
      A2141,
      'JV-1012',
      'Tài sản đã thanh lý (synthetic)'
    );
    hold = true;
    await press(m.one('matches-retry'));
    await settle(4);
    hold = false;
    void sendBackIn(m, A2141);
    await waitFor(() => answers.length === 1);
    stillFocused.length = 0;
    held.forEach((f) => f());
    await settle(24);
    t.deepEqual(stillTo(), [], 'Try again ending moves no focus');
    t.notOk(m.one('assets-back-done'), 'and writes no status');
    answers[0]();
    await settle(24);
  } finally {
    m.unmount();
  }
});

const outcomes = [
  { name: 'both succeed', reg: true, mat: true, key: 'assets.match.backDone' },
  {
    name: 'the register read fails',
    reg: false,
    mat: true,
    key: 'assets.match.backTaken',
  },
  {
    name: 'the matches read fails',
    reg: true,
    mat: false,
    key: 'assets.match.backStale',
  },
  { name: 'both fail', reg: false, mat: false, key: 'assets.match.backStale' },
];
for (const o of outcomes)
  for (const first of ['matches', 'register'] as const) {
    if (o.reg === o.mat && first === 'register') continue;
    test(`fa2b v6b rules 4/5: after the last match-only Take back, ${o.name}${
      o.reg !== o.mat ? `, the ${first} read ending first` : ''
    }`, async (t) => {
      const base = only2142();
      const server = clone(base.matches);
      let hold = false;
      const held: Record<
        'matches' | 'register',
        ((ok: boolean) => void) | null
      > = {
        matches: null,
        register: null,
      };
      const hold1 = <T>(which: 'matches' | 'register', value: () => T) =>
        hold
          ? new Promise<T>((ok, no) => {
              held[which] = (good) =>
                good
                  ? ok(value())
                  : no(new ApiError(503, 'UNAVAILABLE', 'busy'));
            })
          : value();
      const { m } = await open('approver', {
        matches: () => hold1('matches', () => clone(server)),
        register: () => hold1('register', () => clone(base.register)),
        post: async () => {
          for (const a of server.accounts) a.lapsed = [];
          hold = true;
          return { success: true };
        },
      });
      try {
        await waitFor(() => !!sectionNode(m, A2142));
        await openTakeBackIn(
          m,
          A2142,
          'JV-1020',
          'Tài sản đã đổi tài khoản (synthetic)'
        );
        void sendBackIn(m, A2142);
        await waitFor(() => !!held.matches && !!held.register);
        hold = false;
        const end = (w: 'matches' | 'register') =>
          held[w]!(w === 'matches' ? o.mat : o.reg);
        end(first);
        await settle(16);
        if (o.reg !== o.mat && !(first === 'matches' && !o.mat))
          t.notOk(
            m.one('assets-back-done'),
            'no status until both reads are in'
          );
        end(first === 'matches' ? 'register' : 'matches');
        await settle(24);
        t.equal(
          m.text('assets-back-done'),
          en(o.key),
          'the status the rules give'
        );
        t.equal(
          !!m.one('matches-error'),
          !o.mat,
          'the matches error only if that read failed'
        );
        t.equal(
          m.byTest('state-retry').length > 0,
          !o.reg,
          'the register’s own error and Try again only if that read failed'
        );
      } finally {
        m.unmount();
      }
    });
  }

test('fa2b v6b rules 4/5: Try again after a failed register read: no “none to review”', async (t) => {
  const base = only2142();
  const none = clone(base.matches);
  for (const a of none.accounts) a.lapsed = [];
  let failM = false;
  let failR = false;
  const { m } = await open('approver', {
    matches: () => {
      if (failM) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(none);
    },
    register: () => {
      if (failR) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(base.register);
    },
  });
  try {
    await waitFor(() => !m.one('matches-checking'));
    failM = true;
    failR = true;
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('matches-retry'));
    failM = false;
    await press(m.one('matches-retry'));
    await settle(16);
    t.ok(
      m.byTest('state-retry').length > 0,
      'probe: the register read still failed'
    );
    t.notOk(m.one('assets-back-done'), 'no “none to review” status');
    t.deepEqual(
      stillTo(),
      ['[data-test=state-retry]'],
      'focus, if still there, to the register’s own Try again'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6b rules 6/8: a Match conflict with a Take-back form open elsewhere: both texts stay; focus guarded from the review', async (t) => {
  let fp = '';
  let first = true;
  const { m } = await open('approver', {
    matches: () => {
      const v = clone(faMatchOnly().matches);
      if (fp) entryOf(v, A2141, 'JV-1007').content!.fingerprint = fp;
      return v;
    },
    register: () => clone(faMatchOnly().register),
    post: async () => {
      if (first) {
        first = false;
        fp = 'e'.repeat(64);
        throw new ApiError(409, 'CONFLICT', 'The entry changed.', {
          field: 'fingerprint',
          reason: 'ENTRY_CHANGED',
        });
      }
      return { success: true };
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    focused.length = 0;
    stillFocused.length = 0;
    await submit(m);
    await waitFor(() => !!m.one('match-changed'));
    t.equal(
      noteOf(m.one('match-note')),
      'Lịch khấu hao TS-C tháng 4 (synthetic)',
      'the review’s note stays'
    );
    t.equal(
      noteOf(backNoteIn(m, A2142)),
      'Tài sản đã đổi tài khoản (synthetic)',
      'the Take-back note stays'
    );
    t.deepEqual(unguarded(), [], 'no unguarded focus');
    t.ok(
      stillFocused.some(
        (x) =>
          x.sel.endsWith('-JV-1007-changed') &&
          x.from.endsWith('-JV-1007-detail')
      ),
      'the conflict notice takes focus only from its review'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6b rules 5/8: a Refresh whose register read fails keeps the matches rows, an open form and its note; the register shows its own error', async (t) => {
  let failR = false;
  const { m } = await open('approver', {
    matches: () => clone(faMatchOnly().matches),
    register: () => {
      if (failR) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(faMatchOnly().register);
    },
  });
  const NOTE = 'Ghi chú đang soạn cho JV-1012 (synthetic)';
  try {
    await waitFor(() => !!sectionNode(m, A2141));
    await openTakeBackIn(m, A2141, 'JV-1012', NOTE);
    failR = true;
    await press(m.one('refresh'));
    await settle(16);
    t.ok(
      m.byTest('state-retry').length > 0,
      'the register’s own error and Try again'
    );
    t.ok(
      sectionNode(m, A2142) && sectionNode(m, A2141),
      'the matches rows stay'
    );
    t.equal(
      noteOf(backNoteIn(m, A2141)),
      NOTE,
      'the open form and its note stay'
    );
  } finally {
    m.unmount();
  }
});

for (const outcome of ['changed', 'gone', 'notNow'] as const)
  test(`fa2b v6b rules 2/6 (clarification): a Match conflict answering after a Refresh (${outcome}): the review shows it as it is now, no line, no status, no focus`, async (t) => {
    let mode: 'same' | typeof outcome = 'same';
    let reject: (() => void) | null = null;
    const { m } = await open('approver', {
      matches: () => {
        const v = matchesView();
        const c = entryOf(v, A2141, 'JV-1007');
        if (mode === 'changed') c.content!.fingerprint = 'e'.repeat(64);
        if (mode === 'notNow') {
          c.matchable = false;
          c.notMatchable = 'MATCH_EXISTS';
        }
        if (mode === 'gone')
          for (const a of v.accounts)
            a.entries = a.entries.filter((e) => e.entry !== 'JV-1007');
        return v;
      },
      post: () =>
        new Promise((_ok, no) => {
          reject = () => {
            mode = outcome;
            no(
              new ApiError(409, 'CONFLICT', 'The entry changed.', {
                field: 'fingerprint',
                reason: 'ENTRY_CHANGED',
              })
            );
          };
        }),
    });
    try {
      await review(m, 'JV-1007');
      await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
      void submit(m);
      await waitFor(() => reject !== null);
      await press(m.one('refresh'));
      await settle(16);
      focused.length = 0;
      stillFocused.length = 0;
      (reject as unknown as () => void)();
      await settle(24);
      if (outcome === 'changed') {
        t.ok(m.one('match-changed'), 'the fresh facts, said (announced)');
        t.equal(
          noteOf(m.one('match-note')),
          'Lịch khấu hao TS-C tháng 4 (synthetic)',
          'the note kept'
        );
      } else
        t.notOk(
          m.one('match-form'),
          'the review closes (not served as it was)'
        );
      t.equal(m.byTest('match-said').length, 0, 'no section line');
      t.notOk(m.one('assets-back-done'), 'no status');
      t.deepEqual(focused, [], 'no focus');
    } finally {
      m.unmount();
    }
  });

test('fa2b v6b rule 7: a Refresh that changes the reviewed entry: its notice, no focus; one that leaves it not reviewable: focus only from the review', async (t) => {
  let mode: 'same' | 'amount' | 'partial' = 'same';
  const { m } = await open('approver', {
    matches: () => {
      const v = matchesView();
      const c = entryOf(v, A2141, 'JV-1006');
      if (mode === 'partial') {
        c.remaining = '1000000.00';
        c.matchable = false;
        c.notMatchable = 'MATCH_EXISTS';
      }
      if (mode === 'amount') c.remaining = '1500000.00';
      return v;
    },
  });
  try {
    await review(m, 'JV-1006');
    await type(m.one('match-note'), 'Theo bảng tính (synthetic)');
    mode = 'amount';
    focused.length = 0;
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('match-changed'));
    await settle(8);
    t.deepEqual(focused, [], 'the changed notice takes no focus');
    mode = 'partial';
    stillFocused.length = 0;
    await press(m.one('refresh'));
    await waitFor(() => m.byTest('match-form').length === 0);
    await settle(8);
    t.ok(
      stillFocused.some(
        (x) =>
          x.sel.endsWith('-JV-1006-title') && x.from.endsWith('-JV-1006-detail')
      ),
      'no longer reviewable: focus only from its own review'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6b rule 7: a Refresh after which the reviewed entry is no longer listed: focus only from the review', async (t) => {
  let gone = false;
  const { m } = await open('approver', {
    matches: () => {
      const v = matchesView();
      if (gone)
        for (const a of v.accounts)
          a.entries = a.entries.filter((e) => e.entry !== 'JV-1006');
      return v;
    },
  });
  try {
    await review(m, 'JV-1006');
    await type(m.one('match-note'), 'Theo bảng tính (synthetic)');
    gone = true;
    stillFocused.length = 0;
    await press(m.one('refresh'));
    await waitFor(() => m.byTest('match-form').length === 0);
    await settle(8);
    t.ok(
      stillFocused.some(
        (x) =>
          x.sel === `#${sectionId(A2141)}` && x.from.endsWith('-JV-1006-detail')
      ),
      'focus only from its own review'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6b rule 8: a reread, a failed Refresh, a retry and another section’s answer leave a typed note and its focus alone', async (t) => {
  let fail = false;
  const answers: (() => void)[] = [];
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(faMatchOnly().matches);
    },
    register: () => clone(faMatchOnly().register),
    post: () => new Promise((ok) => answers.push(() => ok({ success: true }))),
  });
  const NOTE = 'Ghi chú đang soạn cho JV-1012 (synthetic)';
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    void sendBackIn(m, A2142);
    await waitFor(() => answers.length === 1);
    await openTakeBackIn(m, A2141, 'JV-1012', NOTE);
    focused.length = 0;
    stillFocused.length = 0;
    answers[0]();
    await settle(24);
    t.equal(
      noteOf(backNoteIn(m, A2141)),
      NOTE,
      'another section’s answer and its reread: the note stays'
    );
    fail = true;
    await press(m.one('refresh'));
    await settle(16);
    t.equal(
      noteOf(backNoteIn(m, A2141)),
      NOTE,
      'a failed Refresh: the note stays'
    );
    fail = false;
    await press(m.one('matches-retry'));
    await settle(16);
    t.equal(noteOf(backNoteIn(m, A2141)), NOTE, 'a retry: the note stays');
    t.deepEqual(unguarded(), [], 'nothing took focus unguarded');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6c (the lead's finding at c492fe02): after a
   failed register read, a section states nothing from the kept register's
   figures or state until a register read succeeds. */
for (const first of ['matches', 'register'] as const)
  for (const how of ['Try again', 'Refresh'] as const)
    test(`fa2b v6c page: a Match, then the matches reread succeeds and the register reread fails (${first} first): no state sentence, Why, notice or tables from the old figures, also while the register's ${how} runs; then the new ones; a typed review stays`, async (t) => {
      const after = () => {
        const r = registerView();
        const row = (r.ledger.accumulatedDepreciationAccounts as Any[]).find(
          (x) => x.account === A2141
        );
        row.register = '8000000.00';
        row.difference = '3250000.00';
        return r;
      };
      let matched = false;
      let hold = false;
      const held: Record<
        'matches' | 'register',
        ((ok: boolean) => void) | null
      > = {
        matches: null,
        register: null,
      };
      const later = <T>(which: 'matches' | 'register', value: () => T) =>
        hold
          ? new Promise<T>((ok, no) => {
              held[which] = (good) =>
                good
                  ? ok(value())
                  : no(new ApiError(503, 'UNAVAILABLE', 'busy'));
            })
          : value();
      const { m } = await open('approver', {
        matches: () => later('matches', () => matchesView()),
        register: () =>
          later('register', () => (matched ? after() : registerView())),
        post: async () => {
          matched = true;
          hold = true;
          return { success: true };
        },
      });
      const NOTE = 'Theo bảng tính, đang soạn (synthetic)';
      const sec = () => sectionNode(m, A2141);
      try {
        await waitFor(() => !!sec());
        t.ok(
          within(sec(), 'match-state').length,
          'probe: the sentence shows first'
        );
        t.ok(
          /4,250,000/.test(flat(within(sec(), 'match-state')[0])),
          'probe: the old figure'
        );
        await review(m, 'JV-1007');
        await type(
          m.one('match-note'),
          'Lịch khấu hao TS-C tháng 4 (synthetic)'
        );
        void submit(m);
        await waitFor(() => !!held.matches && !!held.register);
        hold = false;
        await review(m, 'JV-1006');
        await type(m.one('match-note'), NOTE);
        const end = (w: 'matches' | 'register') => held[w]!(w === 'matches');
        end(first);
        await settle(16);
        end(first === 'matches' ? 'register' : 'matches');
        await settle(24);
        t.ok(
          m.byTest('state-retry').length > 0,
          'the register’s own error and Try again'
        );
        t.equal(
          within(sec(), 'match-state').length,
          0,
          'no state sentence from the old figures'
        );
        t.equal(within(sec(), 'match-why').length, 0, 'no Why');
        t.equal(noteOf(m.one('match-note')), NOTE, 'the typed review stays');
        t.equal(m.byTest('assets-state-line').length, 0, 'no old notice');
        t.equal(
          m.byTest('assets-table').length + m.byTest('assets-tie').length,
          0,
          'no old tables'
        );
        hold = true;
        held.register = null;
        held.matches = null;
        // StateBlock's Try again awaits its read: don't await the press.
        if (how === 'Try again') void press(m.byTest('state-retry')[0]);
        else void press(m.one('refresh'));
        await waitFor(() => !!held.register);
        await settle(8);
        t.equal(
          within(sec(), 'match-state').length,
          0,
          `still no sentence while the ${how} runs`
        );
        t.equal(
          m.byTest('assets-state-line').length,
          0,
          `nor the old notice while it runs`
        );
        t.equal(
          m.byTest('assets-table').length + m.byTest('assets-tie').length,
          0,
          'nor the old tables while it runs'
        );
        t.equal(
          noteOf(m.one('match-note')),
          NOTE,
          'the typed review stays while it runs'
        );
        hold = false;
        held.register!(true);
        // A Refresh also rereads the matches (the type checker narrows it away).
        (held.matches as ((ok: boolean) => void) | null)?.(true);
        await settle(24);
        t.ok(
          /3,250,000/.test(flat(within(sec(), 'match-state')[0])),
          'the sentence comes back with the new figures'
        );
        t.ok(
          m
            .byTest('assets-state-line')
            .some((n: TestNode) => /3,250,000/.test(flat(n))),
          'the notice comes back with the new figures'
        );
        t.ok(m.one('assets-table'), 'the table comes back');
        t.equal(
          noteOf(m.one('match-note')),
          NOTE,
          'the typed review stays after'
        );
      } finally {
        m.unmount();
      }
    });

/* ==================== fa2b v6 (the verifier's interim note on v6): a Match
   conflict's reread belongs to its own review and its own turn. */
for (const where of ['same', 'other'] as const)
  for (const outcome of ['changed', 'gone', 'notNow'] as const)
    test(`fa2b v6 page (verifier interim v6): a conflict reread ending after the owner opened another review (${where} section, ${outcome}): the newer review and its text stay; no old line or focus`, async (t) => {
      let mode: 'same' | typeof outcome = 'same';
      let hold = false;
      const held: (() => void)[] = [];
      const read = () => {
        const v = matchesView();
        const c = entryOf(v, A2141, 'JV-1007');
        if (mode === 'changed') c.content!.fingerprint = 'e'.repeat(64);
        if (mode === 'notNow') {
          c.matchable = false;
          c.notMatchable = 'MATCH_EXISTS';
        }
        if (mode === 'gone')
          for (const a of v.accounts)
            a.entries = a.entries.filter((e) => e.entry !== 'JV-1007');
        return v;
      };
      const { m } = await open('approver', {
        matches: () =>
          hold ? new Promise((ok) => held.push(() => ok(read()))) : read(),
        post: async () => {
          mode = outcome;
          hold = true;
          throw new ApiError(409, 'CONFLICT', 'The entry changed.', {
            field: 'fingerprint',
            reason: 'ENTRY_CHANGED',
          });
        },
      });
      const NOTE = 'Ghi chú cho bản xem xét mới (synthetic)';
      const next = where === 'same' ? 'JV-1006' : 'JV-1016';
      const nextAccount = where === 'same' ? A2141 : A2143;
      try {
        await review(m, 'JV-1007');
        await type(
          m.one('match-note'),
          'Lịch khấu hao TS-C tháng 4 (synthetic)'
        );
        void submit(m);
        await waitFor(() => held.length > 0);
        hold = false;
        await press(within(row(m, next, nextAccount), 'match-review')[0]);
        await settle(8);
        await type(m.one('match-note'), NOTE);
        focused.length = 0;
        stillFocused.length = 0;
        held.forEach((f) => f());
        await settle(24);
        t.equal(
          m.byTest('match-form').length,
          1,
          'the newer review stays open'
        );
        t.equal(noteOf(m.one('match-note')), NOTE, 'its typed text stays');
        t.ok(
          flat(m.one('match-form')?.parent ?? null).includes(next) ||
            m.one('match-form'),
          'probe: it is the newer review'
        );
        t.equal(
          m.byTest('match-said').length,
          0,
          'no line from the old review'
        );
        t.notOk(
          [...focused, ...stillFocused.map((x) => x.sel)].some((x) =>
            x.includes('JV-1007')
          ),
          'no focus from the old review'
        );
      } finally {
        m.unmount();
      }
    });

for (const outcome of ['changed', 'gone'] as const)
  test(`fa2b v6 page (verifier interim v6): a newer send during a conflict reread (${outcome}): the old review writes no line and moves no focus; no typed text is lost`, async (t) => {
    let mode: 'same' | typeof outcome = 'same';
    let hold = false;
    const held: (() => void)[] = [];
    const answers: (() => void)[] = [];
    const read = () => {
      const v = clone(faMatchOnly().matches);
      const c = entryOf(v, A2141, 'JV-1007');
      if (mode === 'changed') c.content!.fingerprint = 'e'.repeat(64);
      if (mode === 'gone')
        for (const a of v.accounts)
          a.entries = a.entries.filter((e) => e.entry !== 'JV-1007');
      return v;
    };
    const { m } = await open('approver', {
      matches: () =>
        hold ? new Promise((ok) => held.push(() => ok(read()))) : read(),
      register: () => clone(faMatchOnly().register),
      post: (body: Any) => {
        if (body.answer === 'matched') {
          mode = outcome;
          hold = true;
          return Promise.reject(
            new ApiError(409, 'CONFLICT', 'The entry changed.', {
              field: 'fingerprint',
              reason: 'ENTRY_CHANGED',
            })
          );
        }
        return new Promise((ok) => answers.push(() => ok({ success: true })));
      },
    });
    const NOTE = 'Tài sản đã đổi tài khoản (synthetic)';
    try {
      await waitFor(() => !!sectionNode(m, A2142));
      await review(m, 'JV-1007');
      await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
      void submit(m);
      await waitFor(() => held.length > 0);
      hold = false;
      await openTakeBackIn(m, A2142, 'JV-1020', NOTE);
      void sendBackIn(m, A2142);
      await waitFor(() => answers.length === 1);
      focused.length = 0;
      stillFocused.length = 0;
      held.forEach((f) => f());
      await settle(24);
      t.equal(
        within(sectionNode(m, A2141), 'match-said').length,
        0,
        'no line from the old review'
      );
      t.notOk(
        [...focused, ...stillFocused.map((x) => x.sel)].some((x) =>
          x.includes('JV-1007')
        ),
        'no focus from the old review'
      );
      if (outcome === 'changed') {
        t.ok(m.one('match-changed'), 'its fresh facts still show in it');
        t.equal(
          noteOf(m.one('match-note')),
          'Lịch khấu hao TS-C tháng 4 (synthetic)',
          'its note stays'
        );
      }
      t.equal(
        noteOf(backNoteIn(m, A2142)),
        NOTE,
        'the sending form’s note stays'
      );
      answers[0]();
      await settle(24);
    } finally {
      m.unmount();
    }
  });

test('fa2b v6c page: after the last match-only Take back with a failed register read, “Match taken back.” stays shown while the register’s Try again runs', async (t) => {
  const base = only2142();
  const server = clone(base.matches);
  let failR = false;
  let holdR = false;
  let releaseR: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () => clone(server),
    register: () => {
      if (holdR)
        return new Promise((ok) => (releaseR = () => ok(clone(base.register))));
      if (failR) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(base.register);
    },
    post: async () => {
      for (const a of server.accounts) a.lapsed = [];
      failR = true;
      return { success: true };
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await sendBackIn(m, A2142);
    await settle(24);
    t.equal(
      m.text('assets-back-done'),
      en('assets.match.backTaken'),
      'Match taken back.'
    );
    failR = false;
    holdR = true;
    void press(m.byTest('state-retry')[0]);
    await waitFor(() => releaseR !== null);
    await settle(8);
    t.equal(
      m.text('assets-back-done'),
      en('assets.match.backTaken'),
      'still shown while the register’s Try again runs'
    );
    holdR = false;
    (releaseR as unknown as () => void)();
    await settle(16);
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the verifier's interim note 2). */
test('fa2b v6 page (verifier interim note 2): an older register answer never writes the cooperative’s book over a newer one', async (t) => {
  let hold = false;
  let release: (() => void) | null = null;
  const marked = (asOf: string) => {
    const r = registerView();
    (r as Any).bookMark = asOf;
    return r;
  };
  const { m } = await open('approver', {
    register: () =>
      hold
        ? new Promise((ok) => (release = () => ok(marked('2026-01-15'))))
        : marked('2026-12-21'),
    book: (r) => ({
      asOf: (r as Any).bookMark,
      groups: [],
      total: { count: 0, cost: '0.00', bookValue: '0.00' },
      funds: [],
      words: [],
    }),
  });
  const title = () => flat(m.one('indivisible-book'));
  try {
    await waitFor(() => !!m.one('indivisible-book'));
    const newer = title();
    t.notOk(
      /2026-01-15|Jan 15/.test(newer),
      'probe: the first book is the 12-21 one'
    );
    hold = true;
    void press(m.one('refresh'));
    await waitFor(() => release !== null);
    hold = false;
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    await submit(m);
    await settle(24);
    (release as unknown as () => void)();
    await settle(24);
    t.equal(
      title(),
      newer,
      'the book is still the newer read’s, not the older answer’s'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 page (verifier interim note 2): a date change while Try again runs: the old date’s error never shows in the new view', async (t) => {
  let fail = false;
  let hold = false;
  const held: (() => void)[] = [];
  const { m } = await open('approver', {
    matches: () => {
      if (hold) return new Promise((ok) => held.push(() => ok(matchesView())));
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return matchesView();
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2141));
    fail = true;
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('matches-retry'));
    fail = false;
    hold = true;
    void press(m.one('matches-retry'));
    await settle(4);
    t.ok(m.one('matches-error'), 'probe: Try again is running, its alert kept');
    await m.router.push('/assets?asOf=2026-11-30');
    await settle(8);
    t.notOk(
      m.one('matches-error'),
      'the new date shows no old error while its read runs'
    );
    hold = false;
    held.forEach((f) => f());
    await settle(24);
    t.notOk(m.one('matches-error'), 'nor after');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the verifier's notes 3 and 4; the lead's
   rulings at the end of LEAD-ANSWER-v6c.md). */
test('fa2b v6 (note 4, item 1): an active match the server says had lapsed leaves the page by its answer, even when the reread fails; plain words, no captured amount', async (t) => {
  let fail = false;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return matchesView();
    },
    register: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return registerView();
    },
    post: async () => {
      fail = true;
      return {
        success: true,
        match: { id: 'x', action: 'unmatched' },
        takesBack: '63ba8c3419ad2181-0001',
        lapsed: true,
      };
    },
  });
  const jv1011 = () =>
    m
      .byTest('match-matched-item')
      .find((n: TestNode) => /JV-1011/.test(flat(n)));
  try {
    await waitFor(() => !!jv1011());
    await press(within(jv1011(), 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Nhầm tài sản (synthetic)');
    await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await settle(24);
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.notOk(jv1011(), 'the row the server took back is gone');
    t.equal(
      m.text('match-held'),
      en('assets.match.said.backStopped', { entry: 'JV-1011' }),
      'the server’s words (it had stopped counting), not the form’s partial amount'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 (note 4, item 1): the server took back another match (A → B meanwhile): its row leaves, not the form’s, even when the reread fails', async (t) => {
  const base = faMatchOnly();
  const b2142 = base.matches.accounts.find((a) => a.account === A2142)!;
  b2142.lapsed.push({
    ...b2142.lapsed[0],
    id: 'sample-match-2142-0002',
    entry: 'JV-1021',
  });
  let fail = false;
  const { m } = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(base.matches);
    },
    register: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(base.register);
    },
    post: async () => {
      fail = true;
      return {
        success: true,
        match: { id: 'x', action: 'unmatched' },
        takesBack: 'sample-match-2142-0002',
        lapsed: true,
      };
    },
  });
  try {
    await waitFor(() => !!lapsedRow(m, A2142, 'JV-1021'));
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await sendBackIn(m, A2142);
    await settle(24);
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.notOk(
      lapsedRow(m, A2142, 'JV-1021'),
      'the row the server took back is gone'
    );
    t.ok(
      lapsedRow(m, A2142, 'JV-1020'),
      'the form’s row stays until a read says otherwise'
    );
  } finally {
    m.unmount();
  }
});

for (const outcome of ['fails', 'serves a lapsed line', 'is clean'] as const)
  test(`fa2b v6 (note 3; noneLeft): a matches Try again that succeeds while the register’s own Try again runs waits for it; then the register read ${outcome}`, async (t) => {
    const base = only2142();
    const none = clone(base.matches);
    for (const a of none.accounts) a.lapsed = [];
    let failM = false;
    let failR = false;
    let hold = false;
    let end: ((ok: boolean) => void) | null = null;
    const { m } = await open('approver', {
      matches: () => {
        if (failM) throw new ApiError(503, 'UNAVAILABLE', 'busy');
        return clone(none);
      },
      register: () => {
        if (hold)
          return new Promise((ok, no) => {
            end = (good) =>
              good
                ? ok(
                    outcome === 'serves a lapsed line'
                      ? clone(faMatchOnly().register)
                      : clone(base.register)
                  )
                : no(new ApiError(503, 'UNAVAILABLE', 'busy'));
          });
        if (failR) throw new ApiError(503, 'UNAVAILABLE', 'busy');
        return clone(base.register);
      },
    });
    try {
      await waitFor(() => !m.one('matches-checking'));
      failM = true;
      failR = true;
      await press(m.one('refresh'));
      await waitFor(() => !!m.one('matches-retry'));
      failM = false;
      hold = true;
      void press(m.byTest('state-retry')[0]);
      await waitFor(() => end !== null);
      await press(m.one('matches-retry'));
      await settle(16);
      t.notOk(m.one('matches-error'), 'probe: the matches read succeeded');
      t.notOk(
        m.one('assets-back-done'),
        'no status while the register read runs'
      );
      t.deepEqual(stillTo(), [], 'no focus while it runs');
      (end as unknown as (ok: boolean) => void)(outcome !== 'fails');
      await settle(24);
      if (outcome === 'is clean') {
        t.equal(
          m.text('assets-back-done'),
          en('assets.match.checkedNone'),
          'none to review: now proven'
        );
        t.deepEqual(stillTo(), ['#assets-back-done'], 'focus, guarded, to it');
      } else {
        t.notOk(m.one('assets-back-done'), 'no “none to review”');
        t.deepEqual(
          stillTo(),
          [
            outcome === 'fails'
              ? '[data-test=state-retry]'
              : '[data-test=asset-lapsed]',
          ],
          'focus, guarded, where the work is'
        );
      }
    } finally {
      m.unmount();
    }
  });

test('fa2b v6 (note 4, item 2): a date change takes Try again’s ownership as navigation starts: the old retry ending then writes no status and moves no focus', async (t) => {
  const base = only2142();
  const none = clone(base.matches);
  for (const a of none.accounts) a.lapsed = [];
  let failM = false;
  let hold = false;
  let release: (() => void) | null = null;
  const { m } = await open('approver', {
    matches: () => {
      if (hold) return new Promise((ok) => (release = () => ok(clone(none))));
      if (failM) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(none);
    },
    register: () => clone(base.register),
  });
  let during: { status: boolean; focus: string[] } | null = null;
  try {
    await waitFor(() => !m.one('matches-checking'));
    failM = true;
    await press(m.one('refresh'));
    await waitFor(() => !!m.one('matches-retry'));
    failM = false;
    hold = true;
    void press(m.one('matches-retry'));
    await waitFor(() => release !== null);
    hold = false;
    const stop = m.router.beforeEach(async () => {
      (release as unknown as () => void)();
      await settle(16);
      during = { status: !!m.one('assets-back-done'), focus: stillTo() };
    });
    await m.router.push('/assets?asOf=2026-11-30');
    stop();
    await settle(24);
    t.deepEqual(
      during,
      { status: false, focus: [] },
      'the old retry ended inside the navigation: nothing'
    );
    t.deepEqual(stillTo(), [], 'nor after');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the lead's ruling on the verifier's v6
   probe): every accepted Take back leaves the held view, active or lapsed;
   its register section stays until a matches read succeeds; a partly
   matched entry whose match went says nothing old. */
const ID1010 = 'bdcf71da251ca58b-0001';
const ID1011 = '63ba8c3419ad2181-0001';
const ID1012 = '360cdf71269138d1-0001';
/** 2141 reconciled, holding only the given rows (synthetic). */
function reconciled2141(only: 'matched' | 'lapsed') {
  const reg = registerView();
  const row = (reg.ledger.accumulatedDepreciationAccounts as Any[]).find(
    (r) => r.account === A2141
  );
  row.state = 'reconciled';
  row.difference = '0.00';
  row.ledger = row.register;
  row.unlinked = [];
  const mv = matchesView();
  const a = mv.accounts.find((x) => x.account === A2141)!;
  (a as Any).state = 'reconciled';
  a.entries = [];
  if (only === 'matched') {
    a.matched = a.matched.filter((x) => x.id === ID1010);
    a.lapsed = [];
  } else {
    a.matched = [];
    a.lapsed = a.lapsed.filter((x) => x.id === ID1012);
  }
  return { reg, mv };
}
/** A rig whose reads fail after the POST until `heal()`; then the server's view. */
async function takeBackRig(
  first: { reg: FixedAssetRegister; mv: FixedAssetMatchesView },
  id: string,
  lapsed: boolean
) {
  let fail = false;
  let after = first.mv;
  const rig = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(after);
    },
    register: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return clone(first.reg);
    },
    post: async () => {
      fail = true;
      after = withoutTakenBack(first.mv, A2141, id);
      return {
        success: true,
        match: { id: 'x', action: 'unmatched' },
        takesBack: id,
        lapsed,
      };
    },
  });
  return { ...rig, heal: () => (fail = false) };
}
const matchedItem = (m: Any, entry: string) =>
  within(sectionNode(m, A2141), 'match-matched-item').find((n: TestNode) =>
    flat(n).includes(entry)
  );
async function takeBackMatched(m: Any, entry: string) {
  await press(within(matchedItem(m, entry), 'match-take-back')[0]);
  await type(m.one('match-back-note'), 'Nhầm tài sản (synthetic)');
  await call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
  await settle(24);
}
const saidIn = (m: Any) => flat(within(sectionNode(m, A2141), 'match-said')[0]);
const focusedSection = () =>
  stillFocused.some((x) => x.sel === `#${sectionId(A2141)}`);

test('fa2b v6 rule 3 (the verifier’s v6 probe): an active Take back with the reread failing, then succeeding: the row is gone, its line and focus are right', async (t) => {
  const { m, heal } = await takeBackRig(
    { reg: registerView(), mv: matchesView() },
    ID1010,
    false
  );
  try {
    await waitFor(() => !!matchedItem(m, 'JV-1010'));
    await takeBackMatched(m, 'JV-1010');
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.notOk(matchedItem(m, 'JV-1010'), 'the row the server took back is gone');
    t.equal(
      saidIn(m),
      en('assets.match.said.back', { entry: 'JV-1010' }),
      'its line'
    );
    t.ok(focusedSection(), 'focus, guarded, to its section');
    heal();
    await press(m.one('matches-retry'));
    await settle(24);
    t.notOk(m.one('matches-error'), 'probe: Try again succeeded');
    t.notOk(matchedItem(m, 'JV-1010'), 'and it stays gone');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 rule 3: an active Take back of a reconciled account’s only row: the section stays with its line and focus until a matches read succeeds', async (t) => {
  const { m, heal } = await takeBackRig(
    reconciled2141('matched'),
    ID1010,
    false
  );
  try {
    await waitFor(() => !!matchedItem(m, 'JV-1010'));
    await takeBackMatched(m, 'JV-1010');
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.ok(sectionNode(m, A2141), 'the section stays');
    t.notOk(matchedItem(m, 'JV-1010'), 'the row is gone');
    t.equal(
      saidIn(m),
      en('assets.match.said.back', { entry: 'JV-1010' }),
      'its line stays'
    );
    t.ok(focusedSection(), 'focus, guarded, to its section');
    heal();
    await press(m.one('matches-retry'));
    await settle(24);
    t.notOk(sectionNode(m, A2141), 'a successful matches read lets it go');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 rule 3: a lapsed row alone on a reconciled register account: the section stays with its line until a matches read succeeds', async (t) => {
  const { m, heal } = await takeBackRig(reconciled2141('lapsed'), ID1012, true);
  try {
    await waitFor(() => !!lapsedRow(m, A2141, 'JV-1012'));
    await openTakeBackIn(m, A2141, 'JV-1012', 'Chứng từ đã hủy (synthetic)');
    await sendBackIn(m, A2141);
    await settle(24);
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.ok(sectionNode(m, A2141), 'the section stays');
    t.notOk(lapsedRow(m, A2141, 'JV-1012'), 'the row is gone');
    t.equal(
      saidIn(m),
      en('assets.match.said.backLapsed', { entry: 'JV-1012' }),
      'its line stays'
    );
    t.ok(focusedSection(), 'focus, guarded, to its section');
    heal();
    await press(m.one('matches-retry'));
    await settle(24);
    t.notOk(sectionNode(m, A2141), 'a successful matches read lets it go');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 rule 3: a partial match taken back, the reread failing: its entry says no old “Partly matched” words or amounts, and nothing breaks', async (t) => {
  const { m } = await takeBackRig(
    { reg: registerView(), mv: matchesView() },
    ID1011,
    false
  );
  try {
    await waitFor(() => !!matchedItem(m, 'JV-1011'));
    const before = within(sectionNode(m, A2141), 'match-not').map(
      (n: TestNode) => flat(n)
    );
    t.ok(
      before.some((x: string) => /Partly matched/.test(x)),
      'probe: the partial words show first'
    );
    await takeBackMatched(m, 'JV-1011');
    t.ok(m.one('matches-error'), 'probe: the reread failed');
    t.notOk(matchedItem(m, 'JV-1011'), 'the matched row is gone');
    const after = within(sectionNode(m, A2141), 'match-not').map(
      (n: TestNode) => flat(n)
    );
    t.notOk(
      after.some((x: string) => /Partly matched|matched 0|^0 /.test(x)),
      'no old partial words, and no “0 matched to nothing”'
    );
    t.ok(
      /3,000,000 on JV-1011/.test(saidIn(m)),
      'its own line keeps the amount it took back'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 (verifier probe at 8ee50159): the link to the cooperative’s book shows only while the book does: not after a failed register read, nor while its Try again runs', async (t) => {
  let fail = false;
  let hold = false;
  let release: (() => void) | null = null;
  const { m } = await open('approver', {
    register: () => {
      if (hold)
        return new Promise((ok) => (release = () => ok(registerView())));
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      return registerView();
    },
    book: () => ({
      asOf: '2026-12-21',
      groups: [],
      total: { count: 0, cost: '0.00', bookValue: '0.00' },
      funds: [],
      words: [],
    }),
  });
  try {
    await waitFor(() => !!m.one('indivisible-book'));
    t.ok(m.one('indivisible-book-jump'), 'probe: the link shows with the book');
    fail = true;
    await press(m.one('refresh'));
    await settle(24);
    t.notOk(m.one('indivisible-book'), 'probe: the book is hidden');
    t.notOk(m.one('indivisible-book-jump'), 'no link after the failed read');
    fail = false;
    hold = true;
    void press(m.byTest('state-retry')[0]);
    await waitFor(() => release !== null);
    await settle(8);
    t.notOk(m.one('indivisible-book-jump'), 'nor while its Try again runs');
    hold = false;
    (release as unknown as () => void)();
    await settle(24);
    t.ok(m.one('indivisible-book-jump'), 'back with the book');
  } finally {
    m.unmount();
  }
});

test('fa2b v6 (the lead’s ruling on the book link): a date change with the register read held shows no book link and no book until the new register answers', async (t) => {
  let hold = false;
  let release: (() => void) | null = null;
  const { m } = await open('approver', {
    register: () =>
      hold
        ? new Promise((ok) => (release = () => ok(registerView())))
        : registerView(),
    book: () => ({
      asOf: '2026-12-21',
      groups: [],
      total: { count: 0, cost: '0.00', bookValue: '0.00' },
      funds: [],
      words: [],
    }),
  });
  try {
    await waitFor(() => !!m.one('indivisible-book-jump'));
    hold = true;
    await m.router.push('/assets?asOf=2026-11-30');
    await waitFor(() => release !== null);
    await settle(8);
    t.notOk(
      m.one('indivisible-book-jump'),
      'no link while the new date’s register loads'
    );
    t.notOk(m.one('indivisible-book'), 'nor the book');
    hold = false;
    (release as unknown as () => void)();
    await settle(24);
    t.ok(m.one('indivisible-book-jump'), 'the link comes back with the book');
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 rule 1 (the verifier's busy-invalid probe;
   the lead's last change): a press while a send is out is ignored. */
test('fa2b v6 rule 1: an invalid Take back pressed while another section’s Take back is sent: no error, no focus, its earlier refusal kept; afterwards it validates', async (t) => {
  let n = 0;
  let release: (() => void) | null = null;
  const { m, calls } = await open('approver', {
    matches: () => clone(faMatchOnly().matches),
    register: () => clone(faMatchOnly().register),
    post: () => {
      n += 1;
      if (n === 1)
        return Promise.reject(
          new ApiError(409, 'CONFLICT', 'Nothing to take back.', {
            reason: 'NOT_MATCHED',
          })
        );
      return new Promise((ok) => (release = () => ok({ success: true })));
    },
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await openTakeBackIn(
      m,
      A2142,
      'JV-1020',
      'Tài sản đã đổi tài khoản (synthetic)'
    );
    await sendBackIn(m, A2142);
    await settle(16);
    const refusal = flat(within(backFormIn(m, A2142), 'match-back-error')[0]);
    t.ok(refusal, 'probe: its earlier refusal shows');
    await type(backNoteIn(m, A2142), '');
    await openTakeBackIn(
      m,
      A2141,
      'JV-1012',
      'Tài sản đã thanh lý (synthetic)'
    );
    void sendBackIn(m, A2141);
    await waitFor(() => release !== null);
    const before = focused.length;
    await sendBackIn(m, A2142);
    await settle(8);
    t.equal(posts(calls), 2, 'probe: not sent');
    t.equal(
      backNoteIn(m, A2142)?.props['aria-invalid'],
      undefined,
      'no note error'
    );
    t.equal(
      flat(within(backFormIn(m, A2142), 'match-back-error')[0]),
      refusal,
      'its earlier refusal kept'
    );
    t.equal(focused.length, before, 'no focus move');
    (release as unknown as () => void)();
    await settle(24);
    await sendBackIn(m, A2142);
    await settle(8);
    t.equal(
      backNoteIn(m, A2142)?.props['aria-invalid'],
      'true',
      'afterwards the same press validates'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 rule 1: an invalid Match pressed while a Take back is sent: no errors, no focus, its earlier refusal kept; afterwards it validates', async (t) => {
  let n = 0;
  let release: (() => void) | null = null;
  const { m, calls } = await open('approver', {
    post: (body: Any) => {
      n += 1;
      if (body.answer === 'matched')
        return Promise.reject(
          new ApiError(403, 'APPROVER_NAME_MISMATCH', 'Decide as the owner.', {
            field: 'approverId',
            ownerApproverName: 'Trần Văn Chủ (synthetic)',
          })
        );
      return new Promise((ok) => (release = () => ok({ success: true })));
    },
  });
  try {
    await review(m, 'JV-1007');
    await type(m.one('match-note'), 'Lịch khấu hao TS-C tháng 4 (synthetic)');
    await submit(m);
    await waitFor(() => !!m.one('match-refusal'));
    const refusal = m.text('match-refusal');
    await type(m.one('match-note'), '');
    const item = m
      .byTest('match-matched-item')
      .find((x: TestNode) => /JV-1010/.test(flat(x)));
    await press(within(item, 'match-take-back')[0]);
    await type(m.one('match-back-note'), 'Nhầm tài sản (synthetic)');
    void call(m.one('match-back-form'), 'onSubmit', { preventDefault: noop });
    await waitFor(() => release !== null);
    const before = focused.length;
    await submit(m);
    await settle(8);
    t.equal(posts(calls), 2, 'probe: not sent');
    t.equal(m.byTest('match-issue').length, 0, 'no validation errors');
    t.equal(m.text('match-refusal'), refusal, 'its earlier refusal kept');
    t.equal(focused.length, before, 'no focus move');
    (release as unknown as () => void)();
    await settle(24);
    await submit(m);
    await settle(8);
    t.ok(
      m.byTest('match-issue').length > 0,
      'afterwards the same press validates'
    );
    void n;
  } finally {
    m.unmount();
  }
});

/* ==================== fa2b v6 (the verifier's v6e note; the lead's ruling):
   changed facts a matches read couldn't refresh never read as current. */
const NOTE7 = 'Lịch khấu hao TS-C tháng 4 (synthetic)';
/** JV-1007's fingerprint changes on the first POST (a conflict). With
 * `failReread`, the matches reads then fail until heal(). A healed read
 * serves the entry changed, gone, or as it was (`same`). */
async function conflictRig(
  serve: 'changed' | 'gone' | 'same',
  failReread: boolean
) {
  let fp = entryOf(matchesView(), A2141, 'JV-1007').content!.fingerprint;
  let posted = false;
  let fail = false;
  const rig = await open('approver', {
    matches: () => {
      if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
      const v = matchesView();
      const a = v.accounts.find((x) => x.account === A2141)!;
      if (serve === 'gone' && posted)
        a.entries = a.entries.filter((e) => e.entry !== 'JV-1007');
      else entryOf(v, A2141, 'JV-1007').content!.fingerprint = fp;
      return v;
    },
    post: async () => {
      if (!posted) {
        posted = true;
        if (serve !== 'same') fp = 'e'.repeat(64);
        fail = failReread;
        throw new ApiError(409, 'CONFLICT', 'The entry changed.', {
          field: 'fingerprint',
          reason: 'ENTRY_CHANGED',
        });
      }
      return { success: true };
    },
  });
  return { ...rig, setFail: (on: boolean) => (fail = on) };
}
const said7 = (m: Any) => flat(within(sectionNode(m, A2141), 'match-said')[0]);
const staleWords7 = () =>
  en('assets.match.refused.changedStale', { entry: 'JV-1007' });
const freshWords7 = () =>
  en('assets.match.refused.changed', { entry: 'JV-1007' });
async function conflictOn(m: Any) {
  await review(m, 'JV-1007');
  await type(m.one('match-note'), NOTE7);
  await submit(m);
  await waitFor(() => !!m.one('match-changed'));
  await settle(16);
}

for (const then of ['changed', 'gone'] as const)
  test(`fa2b v6 (the verifier’s v6e note): ENTRY_CHANGED with the matches reread failing: no “as it is now”, no tick, the note kept; then Try again finds the entry ${then}`, async (t) => {
    const { m, setFail } = await conflictRig(then, true);
    try {
      await conflictOn(m);
      t.ok(m.one('matches-error'), 'probe: the reread failed');
      t.equal(
        m.text('match-changed'),
        staleWords7(),
        'the notice says what is shown may be out of date'
      );
      t.notOk(
        /as it is now/.test(m.text('match-changed')),
        'never “as it is now”'
      );
      t.notOk(m.one('match-recheck'), 'no tick');
      t.equal(noteOf(m.one('match-note')), NOTE7, 'the note kept');
      t.notOk(
        [
          en('assets.match.said.notNow', { entry: 'JV-1007' }),
          en('assets.match.said.gone', { entry: 'JV-1007' }),
        ].includes(said7(m)),
        'neither “can’t be matched here now” nor “no longer listed” from the kept read'
      );
      setFail(false);
      await press(m.one('matches-retry'));
      await settle(24);
      if (then === 'changed') {
        t.ok(
          m.text('match-changed').startsWith(freshWords7()),
          'then the usual words'
        );
        t.ok(m.one('match-recheck'), 'and the tick');
        t.notOk(
          (m.one('match-recheck') as Any).props.checked ??
            (m.one('match-recheck') as Any).checked,
          'unticked'
        );
        t.equal(noteOf(m.one('match-note')), NOTE7, 'the note still kept');
      } else {
        t.notOk(m.one('match-form'), 'then the review closes');
        t.equal(
          said7(m),
          en('assets.match.said.gone', { entry: 'JV-1007' }),
          'and says it is no longer listed'
        );
      }
    } finally {
      m.unmount();
    }
  });

test('fa2b v6 (the lead’s ruling on v6e): a changed notice, then a failed Refresh: the notice says it may be out of date and loses its tick; a successful read with the same facts brings the tick back as it was', async (t) => {
  const { m, setFail } = await conflictRig('changed', false);
  try {
    await conflictOn(m);
    t.ok(
      m.text('match-changed').startsWith(freshWords7()),
      'probe: the usual notice, fresh'
    );
    await tick(m.one('match-recheck'), true);
    setFail(true);
    await press(m.one('refresh'));
    await settle(24);
    t.ok(m.one('matches-error'), 'probe: the Refresh failed');
    t.equal(m.text('match-changed'), staleWords7(), 'now: may be out of date');
    t.notOk(m.one('match-recheck'), 'no tick');
    setFail(false);
    await press(m.one('matches-retry'));
    await settle(24);
    t.ok(
      m.text('match-changed').startsWith(freshWords7()),
      'the usual words again'
    );
    t.ok(
      (m.one('match-recheck') as Any)?.props.checked ??
        (m.one('match-recheck') as Any)?.checked,
      'the same facts: still ticked'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 (the lead’s ruling on v6e): Confirm while the changed facts are stale sends nothing and asks for Try again first; the note and rows stay', async (t) => {
  const { m, calls } = await conflictRig('changed', true);
  try {
    await conflictOn(m);
    const rows = m.byTest('match-amount').map((n: TestNode) => n.props.value);
    await submit(m);
    await settle(8);
    t.equal(posts(calls), 1, 'nothing sent');
    t.deepEqual(
      m.byTest('match-issue').map((n: TestNode) => flat(n)),
      [en('assets.match.err.changedStale', { entry: 'JV-1007' })],
      'press Try again first, not “tick that you checked”'
    );
    t.equal(noteOf(m.one('match-note')), NOTE7, 'the note stays');
    t.deepEqual(
      m.byTest('match-amount').map((n: TestNode) => n.props.value),
      rows,
      'the rows stay'
    );
  } finally {
    m.unmount();
  }
});

test('fa2b v6 (the lead’s reading of b3ce6ace): the error list follows stale both ways: “press Try again first” goes when a read succeeds; “tick that you checked” goes when a Refresh fails', async (t) => {
  const { m, setFail } = await conflictRig('changed', true);
  const issues = () => m.byTest('match-issue').map((n: TestNode) => flat(n));
  try {
    await conflictOn(m);
    await submit(m);
    await settle(8);
    t.deepEqual(
      issues(),
      [en('assets.match.err.changedStale', { entry: 'JV-1007' })],
      'probe: press Try again first'
    );
    setFail(false);
    await press(m.one('matches-retry'));
    await settle(24);
    t.deepEqual(issues(), [], 'gone once a read succeeds');
    t.equal(m.byTest('match-errors').length, 0, 'and no empty box');
    await submit(m);
    await settle(8);
    t.deepEqual(
      issues(),
      [en('assets.match.err.recheck', { entry: 'JV-1007' })],
      'probe: now, tick that you checked'
    );
    setFail(true);
    await press(m.one('refresh'));
    await settle(24);
    t.ok(m.one('matches-error'), 'probe: the Refresh failed');
    t.deepEqual(issues(), [], 'no “tick that you checked” without a tick');
    t.equal(m.byTest('match-errors').length, 0, 'and no empty box');
  } finally {
    m.unmount();
  }
});

/* ==================== fa5 (fa2b follow-up 20): pins for code that was right
   but untested. Each names the fa2b mutant it kills. */
const REASON = 'Lịch khấu hao TS-C tháng 4 (synthetic)';
const BACK_NOTE = 'Tài sản đã đổi tài khoản (synthetic)';
/** A POST each test answers itself, in the order sent. */
function heldPosts() {
  const sent: { ok: (v?: Any) => void; fail: (e: Error) => void }[] = [];
  const post = () =>
    new Promise((ok, fail) =>
      sent.push({ ok: (v = { success: true }) => ok(v), fail })
    );
  return { sent, post };
}
/** Reads that wait while `on`, until released. */
function gate() {
  const waiting: (() => void)[] = [];
  const g = {
    on: false,
    waiting,
    read: <T>(v: T): T | Promise<T> =>
      g.on ? new Promise<T>((ok) => waiting.push(() => ok(v))) : v,
    release: () => {
      g.on = false;
      waiting.splice(0).forEach((f) => f());
    },
  };
  return g;
}
async function startMatch(m: Any, entry = 'JV-1007') {
  await review(m, entry);
  await type(m.one('match-note'), REASON);
}

test('fa5 pin M73: a Match sent while an earlier Take back settles: that Take back sets no status and moves no focus', async (t) => {
  const { matches, register } = faMatchOnly();
  const { sent, post } = heldPosts();
  const g = gate();
  const { m } = await open('approver', {
    matches: () => g.read(clone(matches)),
    register: () => clone(register),
    post,
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await startMatch(m);
    await openTakeBackIn(m, A2142, 'JV-1020', BACK_NOTE);
    void sendBackIn(m, A2142);
    await waitFor(() => sent.length === 1);
    for (const a of matches.accounts)
      a.lapsed = a.lapsed.filter((l) => l.entry !== 'JV-1020');
    g.on = true;
    sent[0].ok();
    await waitFor(() => g.waiting.length === 1);
    void submit(m);
    await waitFor(() => sent.length === 2);
    focused.length = 0;
    g.release();
    await settle(24);
    t.notOk(m.one('assets-back-done'), 'no status from the earlier one');
    t.deepEqual(focused, [], 'and no focus');
    sent[1].ok();
    await settle(24);
  } finally {
    m.unmount();
  }
});

test('fa5 pin M81: a Match whose reread ends after a newer send moves no focus', async (t) => {
  const { matches, register } = faMatchOnly();
  const { sent, post } = heldPosts();
  const g = gate();
  const { m } = await open('approver', {
    matches: () => g.read(clone(matches)),
    register: () => clone(register),
    post,
  });
  try {
    await waitFor(() => !!sectionNode(m, A2142));
    await startMatch(m);
    await openTakeBackIn(m, A2142, 'JV-1020', BACK_NOTE);
    void submit(m);
    await waitFor(() => sent.length === 1);
    g.on = true;
    sent[0].ok();
    await waitFor(() => g.waiting.length === 1);
    void sendBackIn(m, A2142);
    await waitFor(() => sent.length === 2);
    focused.length = 0;
    g.release();
    await settle(24);
    t.deepEqual(focused, [], 'the newer Take back has the page');
    sent[1].ok();
    await settle(24);
  } finally {
    m.unmount();
  }
});

test('fa5 pin M94: a Match refused after a Refresh says so in its form and moves no focus', async (t) => {
  const { sent, post } = heldPosts();
  const { m } = await open('approver', { post });
  try {
    await startMatch(m);
    void submit(m);
    await waitFor(() => sent.length === 1);
    await press(m.one('refresh'));
    await settle(16);
    focused.length = 0;
    sent[0].fail(new ApiError(503, 'UNAVAILABLE', 'busy'));
    await settle(16);
    t.ok(
      flat(m.one('match-form')).includes(en('assets.match.refused.nothing')),
      'the refusal is shown in the form'
    );
    t.deepEqual(focused, [], 'no focus: the Refresh has the page');
  } finally {
    m.unmount();
  }
});

test('fa5 pin M117: a Match refused after another review was opened marks nothing and moves no focus', async (t) => {
  const { sent, post } = heldPosts();
  const { m, calls } = await open('approver', { post });
  try {
    for (const err of [
      new ApiError(503, 'UNAVAILABLE', 'busy'),
      new ApiError(409, 'CONFLICT', 'changed', { reason: 'ENTRY_CHANGED' }),
    ]) {
      await startMatch(m);
      const n = sent.length;
      void submit(m);
      await waitFor(() => sent.length === n + 1);
      await press(within(row(m, 'JV-1006'), 'match-review')[0]);
      await settle(8);
      const before = reads(calls);
      focused.length = 0;
      sent[sent.length - 1].fail(err);
      await settle(24);
      t.deepEqual(
        [focused, reads(calls) - before],
        [[], 0],
        `${err.code}: no focus, and no reread for the replaced review`
      );
      t.notOk(
        flat(m.one('match-form')).includes(en('assets.match.refused.nothing')),
        `${err.code}: the newer review shows no refusal`
      );
      await press(within(row(m, 'JV-1006'), 'match-review')[0]);
    }
  } finally {
    m.unmount();
  }
});

test('fa5 pin M118: a Take back refused after another form was opened marks nothing and moves no focus', async (t) => {
  const { sent, post } = heldPosts();
  const { m } = await open('approver', { post });
  try {
    await waitFor(() => !!lapsedRow(m, A2141, 'JV-1012'));
    await openTakeBackIn(m, A2141, 'JV-1012', BACK_NOTE);
    void sendBackIn(m, A2141);
    await waitFor(() => sent.length === 1);
    await press(within(matchedItem(m, 'JV-1010'), 'match-take-back')[0]);
    await settle(8);
    focused.length = 0;
    sent[0].fail(new ApiError(503, 'UNAVAILABLE', 'busy'));
    await settle(16);
    t.deepEqual(focused, [], 'no focus');
    t.ok(backFormIn(m, A2141), 'the newer form stays');
    t.notOk(m.one('match-back-error'), 'and shows no refusal');
  } finally {
    m.unmount();
  }
});

test('fa5 pin M116: a read that removes a reviewed entry never closes the review just opened on another account, whenever it lands', async (t) => {
  const kept: number[] = [];
  const TICKS = 12;
  for (let n = 0; n < TICKS; n++) {
    const g = gate();
    let gone = false;
    const { m } = await open('approver', {
      matches: () => {
        const v = matchesView();
        const a = v.accounts.find((x) => x.account === A2141)!;
        if (gone) a.entries = a.entries.filter((e) => e.entry !== 'JV-1007');
        return g.read(v);
      },
    });
    try {
      await review(m, 'JV-1007');
      gone = true;
      g.on = true;
      await press(m.one('refresh'));
      await waitFor(() => g.waiting.length === 1);
      const other = within(row(m, 'JV-1016', A2143), 'match-review')[0];
      g.release();
      for (let i = 0; i < n; i++) await Promise.resolve();
      await press(other);
      await settle(24);
      if (
        !row(m, 'JV-1007') &&
        within(sectionNode(m, A2143), 'match-detail').length === 1
      )
        kept.push(n);
    } finally {
      m.unmount();
    }
  }
  t.deepEqual(
    kept,
    Array.from({ length: TICKS }, (_, i) => i),
    'the entry went, and the other account’s review stayed open'
  );
});

/**
 * An answer while a date change is still navigating: its action has lost the
 * page, so it rereads, but the date (and the status shown) is still the old
 * one. `during` runs with the reread held; the navigation is then cancelled.
 */
async function answerWhileNavigating(
  m: Any,
  answer: () => void,
  during: () => Promise<void>
) {
  const stop = m.router.beforeEach(async () => {
    answer();
    await settle(16);
    await during();
    return false;
  });
  await m.router.push('/assets?asOf=2026-11-30');
  stop();
  await settle(24);
}
for (const status of ['clear', 'checked'] as const)
  for (const held of ['register', 'matches'] as const)
    test(`fa5 pins M127, M128, M136, M137: while the ${held} read of an answer that lost the page runs, “none” is not claimed (${status})`, async (t) => {
      const { matches, register } = only2142();
      const { sent, post } = heldPosts();
      const g = { register: gate(), matches: gate() };
      let fail = false;
      if (status === 'checked') for (const a of matches.accounts) a.lapsed = [];
      const { m } = await open('approver', {
        matches: () => {
          if (fail) throw new ApiError(503, 'UNAVAILABLE', 'busy');
          return g.matches.read(clone(matches));
        },
        register: () => g.register.read(clone(register)),
        post,
      });
      const shown = () => flat(m.one('assets-back-done'));
      try {
        if (status === 'clear') {
          await waitFor(() => !!lapsedRow(m, A2142, 'JV-1020'));
          await openTakeBackIn(m, A2142, 'JV-1020', BACK_NOTE);
          void sendBackIn(m, A2142);
          await waitFor(() => sent.length === 1);
          for (const a of matches.accounts) a.lapsed = [];
          sent[0].ok();
        } else {
          fail = true;
          await press(m.one('refresh'));
          await waitFor(() => !!m.one('matches-retry'));
          fail = false;
          await press(m.one('matches-retry'));
        }
        await settle(24);
        const proven =
          status === 'clear'
            ? en('assets.match.backDone')
            : en('assets.match.checkedNone');
        t.equal(shown(), proven, 'probe: said once both reads are in');
        await startMatch(m);
        const n = sent.length;
        void submit(m);
        await waitFor(() => sent.length === n + 1);
        g[held].on = true;
        let seen: string[] = [];
        await answerWhileNavigating(m, sent[n].ok, async () => {
          seen = [String(g[held].waiting.length), shown()];
          g[held].release();
          await settle(16);
        });
        t.deepEqual(
          seen,
          ['1', status === 'clear' ? en('assets.match.backTaken') : ''],
          status === 'clear'
            ? 'only “Match taken back.” while it runs'
            : 'no status while it runs'
        );
        t.equal(shown(), proven, 'said again once it is in');
      } finally {
        m.unmount();
      }
    });

test('fa5 pin M141: a partial match’s Take back answered for another match says no amount', async (t) => {
  const { m } = await open('approver', {
    post: async () => ({
      success: true,
      match: { id: 'x', action: 'unmatched' },
      takesBack: 'sample-match-2141-0099',
      lapsed: false,
    }),
  });
  try {
    await waitFor(() => !!matchedItem(m, 'JV-1011'));
    await takeBackMatched(m, 'JV-1011');
    t.equal(
      saidIn(m),
      en('assets.match.said.back', { entry: 'JV-1011' }),
      'taken back, with no amount from the form'
    );
  } finally {
    m.unmount();
  }
});

test('fa5 pin M40: with no date in the address, a new day is a new view: an older Match answer writes no line and moves no focus', async (t) => {
  const RealDate = Date;
  let now = RealDate.parse('2026-12-21T05:00:00.000Z');
  class DayDate extends RealDate {
    constructor(...a: Any[]) {
      // eslint-disable-next-line constructor-super
      super(...((a.length ? a : [now]) as [number]));
    }
    static now() {
      return now;
    }
  }
  const { sent, post } = heldPosts();
  let m: Any = null;
  globalThis.Date = DayDate as DateConstructor;
  try {
    const r = await open('approver', { post }, 'en', '/assets');
    m = r.m;
    await startMatch(m);
    void submit(m);
    await settle(8);
    t.equal(sent.length, 1, 'probe: the Match is being sent');
    const before = reads(r.calls);
    now += 24 * 3600 * 1000;
    await m.router.push('/assets?from=menu');
    await settle(16);
    t.ok(reads(r.calls) > before, 'probe: the new day is read');
    focused.length = 0;
    sent[0].ok();
    await settle(24);
    t.equal(m.byTest('match-said').length, 0, 'no line');
    t.deepEqual(focused, [], 'no focus');
  } finally {
    globalThis.Date = RealDate;
    m?.unmount();
  }
});

test('fa2b: the session as it was; forget compiled pages', (t) => {
  if (session && before) Object.assign(session.session, before);
  forgetCompiled();
  t.end();
});
