/**
 * Task fa6 (#246): the Fixed asset register page when its lists are old, or
 * when no answer came.
 *
 * - A Take back names the match its form was opened on.
 * - A refusal that proves the page is old rereads both lists and stays in
 *   view until the person acts, whatever the reread does; any other refusal,
 *   a code nobody has listed too, rereads nothing.
 * - No answer (a dropped connection, a reply that isn't the server's own) is
 *   never said as "nothing was recorded", for a Match and a Take back alike.
 *
 * Synthetic data only (rule 9): the gallery sample's made-up company.
 */
import path from 'path';
import test from 'tape';
import { ApiError, createApi } from '../src/lib/api';
import {
  PROVES_OLD,
  REFUSAL_REASONS,
  matchSections,
  noAnswer,
  provesOld,
  requireDecision,
  sectionId,
  servedWords,
} from '../src/lib/fixedAssetMatches';
import type { FixedAssetMatchesView } from '../src/lib/fixedAssetMatches';
import type { FixedAssetRegister } from '../src/lib/assets';
import * as focusHeading from '../src/lib/focusHeading';
import { MOVES, onMovedOn } from '../src/lib/movedOn';
import { translate } from '../src/lib/i18n';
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
const A2141 = '2141 - Hao mòn TSCĐ hữu hình';
const OWNER = 'Nguyễn Thị Lan (chủ, synthetic)';
const RAE = 'Rae Reviewer (synthetic)';
/** JV-1010's match as the page read it, and the one made since. */
const A = 'bdcf71da251ca58b-0001';
const B = 'bdcf71da251ca58b-0003';
const LAPSED = '360cdf71269138d1-0001'; // JV-1012
const ONLY = 'sample-match-2142-0001'; // JV-1020 on 2142
const NOTE = 'Nhầm tài sản (synthetic)';
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const en = (k: string, p?: Record<string, string | number>) =>
  translate('en', k, p);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
let before: Record<string, unknown> | null = null;
function signIn(lang: 'en' | 'vi' | 'pl') {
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
    role: 'approver',
    name: OWNER,
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Công ty mẫu (synthetic)', currency: 'VND' },
  });
}

/** A server that can be made to change, fail, refuse or drop its answer. */
function rig(
  start: { matches: FixedAssetMatchesView; register: FixedAssetRegister } = {
    matches: clone(FA_MATCHES),
    register: clone(FA_REGISTER),
  }
) {
  const s = {
    ...start,
    failMatches: false,
    failRegister: false,
    /** Reads wait for this, when set. */
    gate: null as Promise<unknown> | null,
    /** The register alone answers late. */
    registerGate: null as Promise<unknown> | null,
    post: (async () => ({})) as (body: Any) => Promise<unknown>,
    posts: [] as Any[],
    reads: 0,
  };
  const busy = () => new ApiError(503, 'UNAVAILABLE', 'busy');
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return async (...args: Any[]) => {
          if (name === 'view') {
            s.reads++;
            if (s.gate) await s.gate;
            if (args[1] === 'fixed-asset-matches') {
              if (s.failMatches) throw busy();
              return { fixedAssetMatches: clone(s.matches) };
            }
            if (s.registerGate) await s.registerGate;
            if (s.failRegister) throw busy();
            return { fixedAssets: clone(s.register) };
          }
          if (name === 'fixedAssetMatch') {
            s.posts.push(clone(args[1]));
            return s.post(args[1]);
          }
          if (name === 'periodLock') return { periodLock: { lockDate: null } };
          return {};
        };
      },
    }
  );
  return { s, api };
}
type Rig = ReturnType<typeof rig>['s'];
const focused: { sel: string; from: string | null }[] = [];
const last = () => focused[focused.length - 1];
/** The page's "the person did something else" (lib/movedOn), called by a test. */
let moveOn: () => void = noop;
/** Waits for each read, so a test acts while a Refresh runs. */
function hold(s: Rig) {
  let go: () => void = noop;
  s.gate = new Promise<void>((r) => (go = r));
  return async () => {
    s.gate = null;
    go();
    await settle(24);
  };
}
async function open(
  start?: Parameters<typeof rig>[0],
  lang: 'en' | 'vi' | 'pl' = 'en'
) {
  signIn(lang);
  focused.length = 0;
  const { s, api } = rig(start);
  const m = await mountPage(PAGE, {
    route: '/assets?asOf=2026-12-21',
    mocks: {
      'lib/useApi': {
        api,
        token: () => 'synthetic-token',
        handleError: (e: unknown) =>
          e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
      },
      'lib/movedOn': {
        onMovedOn: (_from: string, moved: () => void) => {
          moveOn = moved;
          return noop;
        },
      },
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focused.push({ sel, from: null });
          return true;
        },
        focusAfterIfStill: async (sel: string, from: string) => {
          focused.push({ sel, from });
          return true;
        },
      },
    },
  });
  await waitFor(() => m.byTest('match-section').length > 0);
  await settle();
  return { m, s };
}
const within = (n: TestNode | undefined | null, id: string) =>
  n ? allNodes(n).filter((x) => x.props['data-test'] === id) : [];
async function call(n: TestNode | undefined, prop: string, arg: unknown) {
  const h = n?.props[prop];
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') await f(arg);
  await settle(24);
}
const press = (n: TestNode | undefined) =>
  call(n, 'onClick', { preventDefault: noop });
const type = (n: TestNode | undefined, value: string) =>
  call(n, 'onInput', { target: { value } });
/** Sent, not waited for: its answer may be held back by the test. */
async function send(n: TestNode | undefined) {
  void call(n, 'onSubmit', { preventDefault: noop });
  await settle(24);
}
const sectionNode = (m: Any, account: string): TestNode | undefined =>
  m
    .byTest('match-section')
    .find((n: TestNode) => n.props['data-account'] === account);
const item = (m: Any, entry: string): TestNode | undefined =>
  [...m.byTest('match-matched-item'), ...m.byTest('match-lapsed-item')].find(
    (n: TestNode) => flat(n).includes(entry)
  );
const row = (m: Any, entry: string): TestNode | undefined =>
  m
    .byTest('match-entry')
    .find((n: TestNode) => n.props['data-entry'] === entry);
async function openBack(m: Any, entry: string, note = NOTE) {
  await press(within(item(m, entry), 'match-take-back')[0]);
  await type(within(item(m, entry), 'match-back-note')[0], note);
}
const sendBack = (m: Any, entry: string) =>
  send(within(item(m, entry), 'match-back-form')[0]);
async function review(m: Any, entry: string, note = NOTE) {
  await press(within(row(m, entry), 'match-review')[0]);
  await waitFor(() => !!m.one('match-detail'));
  await type(m.one('match-note'), note);
}
const noteOf = (n: TestNode | undefined) =>
  String((n as Any)?.value ?? n?.props.value ?? '');
const held = (m: Any) => flat(m.one('match-held'));
const accountOf = (s: Rig, account = A2141) =>
  s.matches.accounts.find((a) => a.account === account)!;

const refused = (reason: string, details: Any = {}, status = 422) =>
  new ApiError(
    status,
    status === 409 ? 'CONFLICT' : 'BUSINESS_RULE_VIOLATION',
    `server words (${reason})`,
    { reason, ...details }
  );
const WHEN = '2026-12-21T08:00:00.000Z';
const standing = (over: Any = {}) => ({
  id: B,
  allocations: [{ asset: 'TS-B', amount: '2000000.00' }],
  decidedBy: RAE,
  decidedAt: WHEN,
  lapsed: false,
  ...over,
});
/** Rae took A back and matched JV-1010 to TS-B: the server's lists now. */
function rematched(s: Rig) {
  const a = accountOf(s);
  a.matched = a.matched.map((x) =>
    x.id === A
      ? {
          ...x,
          id: B,
          allocations: [{ asset: 'TS-B', amount: '2000000.00' }],
          decidedBy: RAE,
        }
      : x
  );
}
const CHANGED = () => refused('MATCH_CHANGED', { standing: standing() }, 409);
/** The owner's page shows A; the server has B and refuses A. */
async function staleTakeBack(prep?: (s: Rig) => void) {
  const x = await open();
  await openBack(x.m, 'JV-1010');
  rematched(x.s);
  x.s.post = async () => {
    throw CHANGED();
  };
  prep?.(x.s);
  await sendBack(x.m, 'JV-1010');
  return x;
}
const CHANGED_WORDS =
  /The match of JV-1010 you opened had already been taken back\. Rae Reviewer \(synthetic\) has since matched JV-1010 to .* \(2,000,000\), on 2026-12-21/;

/* ================================================================ lib */

test('fa6 lib: every reason is on its side of the table; an unknown one never rereads', (t) => {
  const old = {
    matched: [
      'ASSET_DISPOSED',
      'ASSET_DRAFT_PENDING',
      'BEFORE_IN_SERVICE',
      'BEFORE_OPENING',
      'DEPRECIATION_DRAFT_PENDING',
      'DUPLICATE_PERIOD',
      'MATCH_EXISTS',
      'NOTHING_TO_MATCH',
      'NOT_FOUND',
      'NOT_MATCHABLE',
      'NOT_ON_ACCOUNT',
      'OVER_DEPRECIATED',
    ],
    unmatched: ['MATCH_CHANGED', 'NOTHING_TO_UNDO'],
  };
  for (const action of ['matched', 'unmatched'] as const) {
    t.deepEqual(
      REFUSAL_REASONS.filter((r) => provesOld(action, r)).sort(),
      old[action],
      `${action}: exactly these`
    );
    t.deepEqual([...PROVES_OLD[action]].sort(), old[action], 'and no other');
    for (const r of ['', 'A_NEW_CODE', 'ENTRY_CHANGED', 'constructor'])
      t.equal(provesOld(action, r), false, `${action}: ${r || 'none'}: no`);
  }
  t.end();
});

test('fa6 lib: what is no answer, through the real client', async (t) => {
  const reply = (status: number, body: string) =>
    createApi(
      '',
      (async () => new Response(body, { status })) as unknown as typeof fetch
    );
  const body = {} as Any;
  const failure = async (api: ReturnType<typeof createApi>) => {
    try {
      requireDecision(await api.fixedAssetMatch('t', body));
    } catch (e) {
      return e;
    }
    return null;
  };
  const dropped = createApi('', (async () => {
    throw new TypeError('Failed to fetch');
  }) as unknown as typeof fetch);
  t.ok(noAnswer(await failure(dropped)), 'a dropped connection');
  t.ok(noAnswer(await failure(reply(200, '<html>'))), 'a 200 nobody can read');
  t.ok(
    noAnswer(await failure(reply(200, '{"success":true}'))),
    'a 200 without the decision'
  );
  t.ok(
    noAnswer(await failure(reply(502, '<html>Bad gateway'))),
    'a 502 page from something in between'
  );
  t.ok(noAnswer(await failure(reply(504, ''))), 'a 504 with no body');
  t.equal(
    noAnswer(
      await failure(
        reply(500, '{"error":{"code":"internal_error","message":"x"}}')
      )
    ),
    false,
    'the server’s own error is an answer'
  );
  t.equal(
    noAnswer(
      await failure(
        reply(422, '{"success":false,"code":"BUSINESS_RULE_VIOLATION"}')
      )
    ),
    false,
    'and so is a refusal'
  );
  t.equal(
    await failure(reply(200, '{"match":{"id":"x"}}')),
    null,
    'a decision is a success'
  );
});

test('fa6 lib: a held account keeps a section, never a lapsed match; Polish words when served', (t) => {
  const empty = {
    ...clone(FA_REGISTER),
    assets: [],
    ledger: {
      ...clone(FA_REGISTER).ledger,
      accumulatedDepreciationAccounts: [],
    },
  } as FixedAssetRegister;
  const none = { accounts: [] } as unknown as FixedAssetMatchesView;
  t.deepEqual(matchSections(empty, none), [], 'nothing held: no section');
  const [sec] = matchSections(empty, none, new Set(), A2142);
  t.deepEqual(
    [sec.account, sec.inRegister, sec.view.lapsed, sec.section],
    [A2142, false, [], sectionId(A2142)],
    'held: its section, with an empty view'
  );
  t.equal(
    matchSections(FA_REGISTER, FA_MATCHES, new Set(), A2141).filter(
      (x) => x.account === A2141
    ).length,
    1,
    'an account already shown isn’t shown twice'
  );
  const w = { en: 'e', vi: 'v', pl: 'p' };
  t.deepEqual(servedWords(w, 'pl'), { text: 'p', lang: 'pl' }, 'pl served');
  t.deepEqual(
    servedWords({ en: 'e', vi: 'v' }, 'pl'),
    { text: 'e', lang: 'en' },
    'not served: English, marked as English'
  );
  t.end();
});

/* ========================================================== Take back */

test('fa6 page: Take back of A, B standing: A’s row goes, the refusal says what stands and where, B is named only on purpose', async (t) => {
  const { m, s } = await staleTakeBack();
  try {
    t.equal(s.posts[0].match, A, 'the id the form was opened on');
    t.match(held(m), CHANGED_WORDS, 'who matched it since, to what, when');
    t.match(held(m), /Nothing was recorded\./, 'and that nothing was recorded');
    t.match(
      held(m),
      /press Take back on it\.$/,
      'B’s row is there: how to take it back'
    );
    t.equal(m.one('match-held').props.role, 'alert', 'announced');
    t.ok(flat(item(m, 'JV-1010')).includes(RAE), 'B’s row shows');
    t.equal(m.byTest('match-back-form').length, 0, 'the form closed');
    t.deepEqual(
      focused[focused.length - 1],
      {
        sel: `#${sectionId(A2141)}-held`,
        from: `#${focused[focused.length - 1].from!.slice(1)}`,
      },
      'focus goes to the refusal'
    );
    t.match(
      focused[focused.length - 1].from!,
      /-back-form$/,
      'only from its own form'
    );
    await press(within(item(m, 'JV-1010'), 'match-take-back')[0]);
    t.equal(held(m), '', 'opening a form there clears the refusal');
    t.equal(
      noteOf(within(item(m, 'JV-1010'), 'match-back-note')[0]),
      '',
      'B’s form starts with an empty note'
    );
    await type(within(item(m, 'JV-1010'), 'match-back-note')[0], NOTE);
    s.post = async () => ({
      match: { id: 'n', action: 'unmatched' },
      takesBack: B,
      lapsed: false,
    });
    await sendBack(m, 'JV-1010');
    t.equal(s.posts[1].match, B, 'B, named, is what is sent now');
  } finally {
    m.unmount();
  }
});

test('fa6 page: a reread between opening and sending never retargets the form to B', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    rematched(s);
    await press(m.one('refresh'));
    t.equal(m.byTest('match-back-form').length, 0, 'A’s form went with A');
    t.equal(s.posts.length, 0, 'nothing sent');
  } finally {
    m.unmount();
  }
});

test('fa6 page: while the reread runs or after it fails, the refusal doesn’t point to a row that isn’t there', async (t) => {
  let go: () => void = noop;
  const { m, s } = await staleTakeBack((x) => {
    x.gate = new Promise<void>((r) => (go = r));
    x.failMatches = true;
  });
  try {
    t.notOk(item(m, 'JV-1010'), 'A’s row is gone before the reread ends');
    t.match(held(m), CHANGED_WORDS, 'the refusal is there at once');
    t.notOk(/press Take back|Try again/.test(held(m)), 'no next step yet');
    go();
    s.gate = null;
    await settle(24);
    t.ok(m.one('matches-error'), 'the reread failed');
    t.match(
      held(m),
      /Press Try again to see it\.$/,
      'says so, and how to see B'
    );
    s.failMatches = false;
    await press(m.one('matches-retry'));
    t.match(held(m), /press Take back on it\.$/, 'read: B’s row is there');
    t.equal(
      m.byTest('assets-back-done').length,
      0,
      'no status about lapsed matches'
    );
    t.deepEqual(
      focused[focused.length - 1].sel,
      `#${sectionId(A2141)}-held`,
      'Try again’s focus goes to the refusal'
    );
  } finally {
    m.unmount();
  }
});

for (const both of [false, true])
  test(`fa6 page: the refusal stays when the register read fails${
    both ? ' and the matches read too' : ''
  }`, async (t) => {
    const { m } = await staleTakeBack((x) => {
      x.failRegister = true;
      x.failMatches = both;
    });
    try {
      t.match(held(m), CHANGED_WORDS, 'still in view');
      t.ok(sectionNode(m, A2141), 'on its section');
      t.equal(
        !!m.one('matches-error'),
        both,
        'the matches’ own error only if it failed'
      );
      t.equal(m.byTest('match-state').length, 0, 'no old state sentence');
    } finally {
      m.unmount();
    }
  });

test('fa6 page: B has lapsed by now: said', async (t) => {
  const { m } = await staleTakeBack((x) => {
    x.post = async () => {
      throw refused(
        'MATCH_CHANGED',
        { standing: standing({ lapsed: true }) },
        409
      );
    };
  });
  try {
    t.match(
      held(m),
      /That match no longer counts\./,
      'the match that stands no longer counts'
    );
  } finally {
    m.unmount();
  }
});

test('fa6 page: what clears the refusal: Cancel or a form there, a send, Refresh, a date; not a form in another section', async (t) => {
  const acts: [string, boolean, (m: Any, s: Rig) => Promise<unknown>][] = [
    [
      'a review opened in another section',
      false,
      (m) => press(within(row(m, 'JV-1016'), 'match-review')[0]),
    ],
    [
      'a review opened there',
      true,
      (m) => press(within(row(m, 'JV-1007'), 'match-review')[0]),
    ],
    ['Refresh', true, (m) => press(m.one('refresh'))],
    [
      'a new date',
      true,
      async (m) => {
        await m.router.push('/assets?asOf=2026-11-30');
        await settle(24);
      },
    ],
    [
      'a send in another section',
      true,
      async (m, s) => {
        await review(m, 'JV-1016');
        s.post = async () => ({ match: { id: 'x', action: 'matched' } });
        await send(m.one('match-form'));
      },
    ],
  ];
  for (const [what, clears, act] of acts) {
    const { m, s } = await staleTakeBack();
    try {
      t.ok(held(m), 'shown');
      await act(m, s);
      t.equal(
        held(m) === '',
        clears,
        `${what}: ${clears ? 'cleared' : 'kept'}`
      );
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: another form open when the refusal comes: the refusal shows, and that form, its note and focus are left alone', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    let answer: () => void = noop;
    s.post = () => new Promise((_, no) => (answer = () => no(CHANGED())));
    await sendBack(m, 'JV-1010');
    await openBack(m, 'JV-1012', 'Ghi chú khác (synthetic)');
    rematched(s);
    const n = focused.length;
    answer();
    await settle(24);
    t.match(held(m), CHANGED_WORDS, 'never a row that goes without a word');
    t.equal(
      noteOf(within(item(m, 'JV-1012'), 'match-back-note')[0]),
      'Ghi chú khác (synthetic)',
      'the other form keeps its note'
    );
    t.equal(focused.length, n, 'focus not moved');
  } finally {
    m.unmount();
  }
});

test('fa6 page: Refresh pressed while it was sent: the refusal still shows where its form was, focus not moved; a new date: nothing said', async (t) => {
  for (const how of ['refresh', 'date'] as const) {
    const { m, s } = await open();
    try {
      await openBack(m, 'JV-1010');
      let answer: () => void = noop;
      s.post = () => new Promise((_, no) => (answer = () => no(CHANGED())));
      await sendBack(m, 'JV-1010');
      if (how === 'refresh') await press(m.one('refresh'));
      else {
        await m.router.push('/assets?asOf=2026-11-30');
        await settle(24);
      }
      const n = focused.length;
      const reads = s.reads;
      answer();
      await settle(24);
      t.equal(
        held(m) !== '',
        how === 'refresh',
        `${how}: ${how === 'refresh' ? 'said' : 'not said'}`
      );
      t.equal(focused.length, n, `${how}: focus not moved`);
      t.ok(s.reads > reads, `${how}: both lists read again`);
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: already taken back: who and when; nobody named when the server names nobody', async (t) => {
  for (const [details, words] of [
    [
      { takenBackBy: RAE, takenBackAt: WHEN },
      /was already taken back, by Rae Reviewer \(synthetic\) on 2026-12-21 .*\. JV-1010 has no match on this account now\.$/,
    ],
    [{}, /^Nothing was recorded\. JV-1010 has no match on this account now\.$/],
  ] as const) {
    const { m } = await staleTakeBack((x) => {
      accountOf(x).matched = accountOf(x).matched.filter((y) => y.id !== B);
      x.post = async () => {
        throw refused('NOTHING_TO_UNDO', details);
      };
    });
    try {
      t.match(held(m), words, 'its words');
      t.notOk(item(m, 'JV-1010'), 'no row');
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: refusals of a Take back that prove nothing stay in the form and read nothing', async (t) => {
  for (const reason of [
    'ASSET_DISPOSED',
    'DEPRECIATION_DRAFT_PENDING',
    'ASSET_DRAFT_PENDING',
    'OVER_DEPRECIATED',
    'NOTE_TOO_SHORT',
    'MATCH_REQUIRED',
    'A_NEW_CODE',
  ]) {
    const { m, s } = await open();
    try {
      await openBack(m, 'JV-1010');
      s.post = async () => {
        throw refused(reason, { asset: 'TS-A', drafts: ['JV-9'] });
      };
      const reads = s.reads;
      await sendBack(m, 'JV-1010');
      t.equal(s.reads, reads, `${reason}: nothing read`);
      t.match(
        m.text('match-back-error'),
        /^Nothing was recorded\./,
        `${reason}: in the form`
      );
      t.equal(noteOf(m.one('match-back-note')), NOTE, 'the note stays');
      t.equal(held(m), '', 'nothing held');
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: an empty register whose only match is refused as already taken back keeps its section, and claims nothing about lapsed matches', async (t) => {
  const start = faMatchOnly();
  start.register.assets = [];
  start.register.ledger.assetAccounts = [];
  start.register.ledger.accumulatedDepreciationAccounts = [];
  start.matches.accounts = start.matches.accounts.filter((a) => !a.inRegister);
  const { m, s } = await open(start);
  try {
    await openBack(m, 'JV-1020');
    s.matches.accounts = [];
    s.post = async () => {
      throw refused('NOTHING_TO_UNDO', { takenBackBy: RAE, takenBackAt: WHEN });
    };
    await sendBack(m, 'JV-1020');
    t.equal(s.posts[0].match, ONLY, 'its id');
    t.ok(sectionNode(m, A2142), 'the section stays');
    t.match(held(m), /already taken back, by Rae/, 'with the refusal');
    t.equal(m.byTest('match-state').length, 0, 'no “lapsed matches below”');
    t.equal(
      m.byTest('assets-orphans').length,
      0,
      'no notice of lapsed matches'
    );
    t.equal(m.byTest('assets-back-done').length, 0, 'no “none remain”');
    t.equal(
      m.byTest('assets-none').length,
      1,
      'the empty register’s truth, once'
    );
    t.equal(
      m.one('assets-none').tag.toLowerCase(),
      'p',
      'as a line above what is held, not the plain empty page'
    );
    await press(m.one('refresh'));
    t.notOk(sectionNode(m, A2142), 'Refresh: gone');
  } finally {
    m.unmount();
  }
});

test('fa6 page: accepted, but whether it counts changed since it was opened: the status says what it did now, through the reread', async (t) => {
  const x = await open();
  try {
    await openBack(x.m, 'JV-1012');
    x.s.post = async () => ({
      match: { id: 'n', action: 'unmatched' },
      takesBack: LAPSED,
      lapsed: false,
      consequence: {
        assets: [
          {
            asset: 'TS-C',
            amount: '1000000.00',
            bookedBefore: '3000000.00',
            bookedAfter: '2000000.00',
          },
        ],
      },
    });
    await sendBack(x.m, 'JV-1012');
    t.match(
      held(x.m),
      /^Took back the match of JV-1012\. It was counting again by then, so booked depreciation changed\. .*: from 3,000,000 to 2,000,000\.$/,
      'opened as lapsed, it counted: what went down'
    );
    t.equal(
      x.m.one('match-held').props.role,
      'status',
      'a status, not an alert'
    );
  } finally {
    x.m.unmount();
  }
  const y = await open();
  try {
    await openBack(y.m, 'JV-1010');
    y.s.post = async () => ({
      match: { id: 'n', action: 'unmatched' },
      takesBack: A,
      lapsed: true,
      consequence: { assets: [] },
    });
    await sendBack(y.m, 'JV-1010');
    t.match(
      held(y.m),
      /It had stopped counting since you opened it, so no booked depreciation changed\.$/,
      'opened as counting, it had lapsed'
    );
  } finally {
    y.m.unmount();
  }
});

/* ============================================================== Match */

test('fa6 page: a Match refused as old, the entry still matchable: the review stays with its note and refusal over the fresh facts', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = async () => {
      throw refused('DEPRECIATION_DRAFT_PENDING', {
        asset: 'TS-C',
        drafts: ['JV-1031'],
      });
    };
    const e = accountOf(s).entries.find((x) => x.entry === 'JV-1007')!;
    e.remaining = '900000.00';
    const reads = s.reads;
    await send(m.one('match-form'));
    t.equal(s.reads, reads + 2, 'both lists read again');
    t.match(m.text('match-refusal'), /\(JV-1031\)/, 'the refusal stays');
    t.equal(noteOf(m.one('match-note')), NOTE, 'the note stays');
    t.ok(
      m.one('match-changed'),
      'the entry changed too: its notice and tick show beside the refusal'
    );
    t.equal(held(m), '', 'said once');
  } finally {
    m.unmount();
  }
});

for (const left of ['details', 'gone'] as const)
  test(`fa6 page: a Match refused as old, the entry not matchable any more (${left}): the review closes and the refusal moves to the section`, async (t) => {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      const a = accountOf(s);
      if (left === 'gone')
        a.entries = a.entries.filter((x) => x.entry !== 'JV-1007');
      else {
        const e = a.entries.find((x) => x.entry === 'JV-1007')!;
        e.matchable = false;
        e.notMatchable = 'MATCH_LAPSED';
      }
      s.post = async () => {
        throw refused('MATCH_EXISTS');
      };
      await send(m.one('match-form'));
      t.equal(m.byTest('match-form').length, 0, 'the review closed');
      t.match(
        held(m),
        /JV-1007 already has a match on this account/,
        'the refusal, at the top of the section'
      );
      t.equal(
        m.byTest('match-said').length,
        0,
        'in place of the “changed meanwhile” line'
      );
      t.equal(
        focused[focused.length - 1].sel,
        `#${sectionId(A2141)}-held`,
        'focus follows it'
      );
    } finally {
      m.unmount();
    }
  });

test('fa6 page: a duplicate month the page didn’t know of: “tick” only once there is a tick', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = async () => {
      throw refused('DUPLICATE_PERIOD', {
        asset: 'TS-C',
        field: 'acknowledge',
        entries: [{ entry: 'JV-1030', amount: '1000000.00' }],
      });
    };
    s.failMatches = true;
    await send(m.one('match-form'));
    t.equal(m.byTest('match-ack').length, 0, 'the reread failed: no tick');
    t.match(
      m.text('match-refusal'),
      /Press Try again, then check those entries before you confirm\.$/,
      'so it doesn’t ask for one'
    );
    const el = accountOf(s)
      .entries.find((x) => x.entry === 'JV-1007')!
      .eligible.find((x) => x.asset === 'TS-C')!;
    el.duplicate = {
      amount: '1000000.00',
      entries: [{ entry: 'JV-1030', amount: '1000000.00', matched: false }],
    };
    s.failMatches = false;
    await press(m.one('matches-retry'));
    t.equal(m.byTest('match-ack').length, 1, 'read: the tick is there');
    t.match(
      m.text('match-refusal'),
      /tick that you checked and confirm again\.$/,
      'and it is asked for'
    );
  } finally {
    m.unmount();
  }
});

test('fa6 page: another review open when a Match is refused as old: said above it, that review left alone', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    let answer: () => void = noop;
    s.post = () =>
      new Promise((_, no) => (answer = () => no(refused('MATCH_EXISTS'))));
    await send(m.one('match-form'));
    await review(m, 'JV-1005', 'Ghi chú khác (synthetic)');
    const n = focused.length;
    const reads = s.reads;
    answer();
    await settle(24);
    t.match(held(m), /JV-1007 already has a match/, 'said');
    t.equal(
      noteOf(m.one('match-note')),
      'Ghi chú khác (synthetic)',
      'the other review keeps its note'
    );
    t.equal(focused.length, n, 'focus not moved');
    t.equal(s.reads, reads + 2, 'read again');
  } finally {
    m.unmount();
  }
});

test('fa6 page: refusals of a Match that prove nothing, a new code too, read nothing', async (t) => {
  for (const reason of [
    'OVER_REMAINING',
    'NOTE_TOO_SHORT',
    'MATCH_CHANGED',
    'A_NEW_CODE',
  ]) {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      s.post = async () => {
        throw refused(reason);
      };
      const reads = s.reads;
      await send(m.one('match-form'));
      t.equal(s.reads, reads, `${reason}: nothing read`);
      t.ok(m.one('match-refusal'), `${reason}: in the review`);
    } finally {
      m.unmount();
    }
  }
});

/* ========================================================== no answer */

const DROPS: [string, () => Promise<unknown>][] = [
  [
    'a dropped connection',
    async () => {
      throw new ApiError(0, 'NETWORK', 'Failed to fetch');
    },
  ],
  [
    'a 502 page',
    async () => {
      throw new ApiError(502, '502', 'Bad Gateway');
    },
  ],
  ['a 200 that can’t be read', async () => ({})],
];

test('fa6 page: no answer to a Match: not known whether it was recorded; the review and note stay; nothing is read by itself', async (t) => {
  for (const [what, drop] of DROPS) {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      s.post = drop;
      const reads = s.reads;
      await send(m.one('match-form'));
      t.match(
        m.text('match-errors'),
        /^No answer came from the server, so it isn't known whether your match of JV-1007 was recorded\. Press Refresh/,
        `${what}: its words, with no heading that says otherwise`
      );
      t.notOk(
        /[Nn]othing was recorded/.test(m.text('match-errors')),
        'never “nothing was recorded”'
      );
      t.equal(noteOf(m.one('match-note')), NOTE, 'the note stays');
      t.equal(s.reads, reads, 'nothing read');
      t.equal(m.byTest('match-said').length, 0, 'and never “Matched”');
    } finally {
      m.unmount();
    }
  }
});

for (const part of ['full', 'partial'] as const)
  test(`fa6 page: a Match the server wrote (${part}), its answer lost: after Refresh the page says it may have been recorded`, async (t) => {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      s.post = async () => {
        // The server writes, then the connection drops.
        const a = accountOf(s);
        const e = a.entries.find((x) => x.entry === 'JV-1007')!;
        a.matched.push({
          ...clone(a.matched[0]),
          id: 'written-0001',
          entry: 'JV-1007',
          amount: part === 'full' ? '1000000.00' : '600000.00',
          allocations: [
            {
              asset: 'TS-C',
              amount: part === 'full' ? '1000000.00' : '600000.00',
            },
          ],
        });
        if (part === 'full') a.entries = a.entries.filter((x) => x !== e);
        else {
          e.remaining = '400000.00';
          e.matchable = false;
          e.notMatchable = 'MATCH_EXISTS';
        }
        throw new ApiError(0, 'NETWORK', 'Failed to fetch');
      };
      await send(m.one('match-form'));
      await press(m.one('refresh'));
      const said = m.text('match-said');
      t.match(
        said,
        /your match may have been recorded: look for JV-1007 under Matched entries/,
        'where to look'
      );
      t.notOk(
        /[Nn]othing was recorded|changed meanwhile/.test(said),
        'no false claim'
      );
      t.ok(item(m, 'JV-1007'), 'and it is there');
      t.deepEqual(
        last(),
        {
          sel: `#${sectionId(A2141)}-said`,
          from: '[data-test=refresh]',
        },
        'brought into view, only from Refresh'
      );
      t.equal(m.one('match-said').props.id, `${sectionId(A2141)}-said`);
      t.equal(m.one('match-said').props.role, 'status', 'still announced');
    } finally {
      m.unmount();
    }
  });

test('fa6 page: no answer, then Confirm again and MATCH_EXISTS: it isn’t told that nothing was recorded', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    const a = accountOf(s);
    a.entries = a.entries.filter((x) => x.entry !== 'JV-1007');
    s.post = async () => {
      throw refused('MATCH_EXISTS');
    };
    await send(m.one('match-form'));
    t.match(
      m.text('match-said'),
      /your match may have been recorded/,
      'its own first Confirm may have matched it'
    );
    t.equal(held(m), '', 'no refusal beside it');
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer to a Take back: not known; the form and note stay; written: Refresh says it was taken back, the vanished section too', async (t) => {
  for (const [what, drop] of DROPS) {
    const { m, s } = await open(faMatchOnly());
    try {
      await openBack(m, 'JV-1020');
      s.post = drop;
      const reads = s.reads;
      await sendBack(m, 'JV-1020');
      t.match(
        m.text('match-back-error'),
        /^No answer came from the server, so it isn't known whether the match of JV-1020 was taken back\. Press Refresh/,
        `${what}: its words`
      );
      t.equal(noteOf(m.one('match-back-note')), NOTE, 'the note stays');
      t.equal(s.reads, reads, 'nothing read');
      await press(m.one('refresh'));
      t.ok(item(m, 'JV-1020'), 'not written: the match is still there');
      t.equal(held(m), '', 'and nothing is held');
      t.match(
        m.text('match-back-error'),
        /^The match of JV-1020 still stands as of this Refresh, so it was not taken back by then/,
        'the form says so, and no longer asks for a Refresh'
      );
      t.match(last().sel, /-back-error$/, 'brought into view');
      t.equal(last().from, '[data-test=refresh]', 'by this Refresh');
      t.equal(noteOf(m.one('match-back-note')), NOTE, 'the note stays');
      // Now the server had written it.
      s.matches.accounts = s.matches.accounts.filter((a) => a.inRegister);
      await press(m.one('refresh'));
      t.match(
        held(m),
        /^The match of JV-1020 has been taken back\. No answer came when you did it/,
        'gone: said, on its section'
      );
      t.equal(m.one('match-held').props.role, 'status', 'a status');
      t.deepEqual(
        last(),
        {
          sel: `#${sectionId(A2142)}-held`,
          from: '[data-test=refresh]',
        },
        'brought into view, only from Refresh'
      );
      t.notOk(item(m, 'JV-1020'), 'no row');
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: no answer, another form open there by then: said at the top of the section, that form left alone', async (t) => {
  for (const kind of ['match', 'back'] as const) {
    const { m, s } = await open();
    try {
      let answer: () => void = noop;
      s.post = () =>
        new Promise(
          (_, no) =>
            (answer = () => no(new ApiError(0, 'NETWORK', 'Failed to fetch')))
        );
      if (kind === 'match') {
        await review(m, 'JV-1007');
        await send(m.one('match-form'));
        await review(m, 'JV-1005');
      } else {
        await openBack(m, 'JV-1010');
        await sendBack(m, 'JV-1010');
        await openBack(m, 'JV-1012');
      }
      const reads = s.reads;
      const n = focused.length;
      answer();
      await settle(24);
      t.match(held(m), /^No answer came from the server/, `${kind}: said`);
      t.equal(s.reads, reads, `${kind}: nothing read`);
      t.equal(focused.length, n, `${kind}: focus not moved`);
      t.equal(
        noteOf(m.one(kind === 'match' ? 'match-note' : 'match-back-note')),
        NOTE,
        `${kind}: the open form keeps its note`
      );
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: no answer, then Take back again: the refusal names who took it back, and nothing replaces it', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    s.post = DROPS[0][1];
    await sendBack(m, 'JV-1010');
    accountOf(s).matched = accountOf(s).matched.filter((x) => x.id !== A);
    s.post = async () => {
      throw refused('NOTHING_TO_UNDO', {
        takenBackBy: OWNER,
        takenBackAt: WHEN,
      });
    };
    await sendBack(m, 'JV-1010');
    t.ok(held(m).includes(`already taken back, by ${OWNER}`), 'by the owner');
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer about one match, then another’s refusal: the refusal stays through its reread; the next read says the first was taken back', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    s.post = DROPS[0][1];
    await sendBack(m, 'JV-1010');
    // The server had written it; and somebody else took JV-1012's back.
    accountOf(s).matched = accountOf(s).matched.filter((x) => x.id !== A);
    accountOf(s).lapsed = [];
    await openBack(m, 'JV-1012');
    s.post = async () => {
      throw refused('NOTHING_TO_UNDO', { takenBackBy: RAE, takenBackAt: WHEN });
    };
    await sendBack(m, 'JV-1012');
    t.match(held(m), /The match of JV-1012 was already taken back/, 'kept');
    await press(m.one('refresh'));
    t.match(held(m), /^The match of JV-1010 has been taken back/, 'then said');
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer to a Match that wasn’t recorded: Refresh says so in the review, in view', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    await press(m.one('refresh'));
    t.match(
      m.text('match-refusal'),
      /^JV-1007 has no match here as of this Refresh\. You can confirm it again\.$/,
      'its outcome'
    );
    t.match(last().sel, /-errors$/, 'brought into view');
    t.equal(last().from, '[data-test=refresh]', 'only from Refresh');
    t.equal(noteOf(m.one('match-note')), NOTE, 'the note stays');
  } finally {
    m.unmount();
  }
});

/** The server records the whole of JV-1007 as this page's match. */
function wrote(s: Rig) {
  const a = accountOf(s);
  a.matched.push({
    ...clone(a.matched[0]),
    id: 'written-0001',
    entry: 'JV-1007',
    amount: '1000000.00',
    allocations: [{ asset: 'TS-C', amount: '1000000.00' }],
  });
  a.entries = a.entries.filter((x) => x.entry !== 'JV-1007');
}
const MAYBE = /your match may have been recorded: look for JV-1007/;

test('fa6 page: no answer to a Match, the review closed and opened again: Refresh still never says nothing was recorded (verifier v1, 1)', async (t) => {
  // When the answer is lost: before the review is closed, after it is opened
  // again, or not yet at the Refresh.
  for (const lost of ['first', 'reopened', 'pending'] as const) {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      let drop: () => void = noop;
      s.post = () =>
        new Promise((_ok, no) => {
          drop = () => no(new ApiError(0, 'NETWORK', 'Failed to fetch'));
        });
      await send(m.one('match-form'));
      if (lost === 'first') drop();
      await settle(24);
      await press(within(row(m, 'JV-1007'), 'match-review')[0]);
      t.equal(m.byTest('match-form').length, 0, `${lost}: closed`);
      await review(m, 'JV-1007', 'Ghi chú khác (synthetic)');
      if (lost === 'reopened') drop();
      await settle(24);
      wrote(s);
      await press(m.one('refresh'));
      t.match(m.text('match-said'), MAYBE, 'it may have been recorded');
      t.notOk(
        /[Nn]othing was recorded/.test(m.text('match-said') + held(m)),
        'no false claim'
      );
      t.equal(last().sel, `#${sectionId(A2141)}-said`, 'in view');
      drop();
      await settle(24);
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: no answer to a Match, then another date: a review opened there still never says nothing was recorded', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    let drop: () => void = noop;
    s.post = () =>
      new Promise((_ok, no) => {
        drop = () => no(new ApiError(0, 'NETWORK', 'Failed to fetch'));
      });
    await send(m.one('match-form'));
    await m.router.push('/assets?asOf=2026-11-30');
    await settle(24);
    await review(m, 'JV-1007', 'Ghi chú khác (synthetic)');
    drop();
    await settle(24);
    wrote(s);
    await press(m.one('refresh'));
    t.match(m.text('match-said'), MAYBE, 'it may have been recorded');
  } finally {
    m.unmount();
  }
});

const saidOf = (m: Any) =>
  m.byTest('match-said').length ? m.text('match-said') : '';
const NOTHING = /[Nn]othing was recorded/;
/** A Match of JV-1007 whose answer the test gives when it likes. */
async function inFlight(m: Any, s: Rig, then: () => void = () => wrote(s)) {
  await review(m, 'JV-1007');
  let ok: () => void = noop;
  s.post = () =>
    new Promise((y) => {
      ok = () => {
        then();
        y({ match: { id: 'written-0001', action: 'matched' } });
      };
    });
  await send(m.one('match-form'));
  return async () => {
    ok();
    await settle(40);
  };
}

test('ac1 page: a Match recorded while its review was closed and opened again: the page says it is matched, never that nothing was recorded', async (t) => {
  for (const refresh of [false, true]) {
    const { m, s } = await open();
    try {
      const answer = await inFlight(m, s);
      await press(within(row(m, 'JV-1007'), 'match-review')[0]);
      await review(m, 'JV-1007', 'Ghi chú khác (synthetic)');
      if (refresh) await press(m.one('refresh'));
      focused.length = 0;
      await answer();
      t.match(saidOf(m), /^Matched JV-1007 to /, `refresh ${refresh}: said`);
      t.notOk(NOTHING.test(saidOf(m) + held(m)), 'no false claim');
      t.equal(m.byTest('match-form').length, 0, 'its second review is closed');
      t.ok(item(m, 'JV-1007'), 'and it is under Matched entries');
      if (refresh)
        t.deepEqual(
          last(),
          { sel: `#${sectionId(A2141)}-said`, from: last().from },
          'the line is brought into view'
        );
    } finally {
      m.unmount();
    }
  }
});

test('ac1 page: a Match recorded while another entry’s review is open: that review and its note stay', async (t) => {
  for (const refresh of [false, true]) {
    const { m, s } = await open();
    try {
      const answer = await inFlight(m, s);
      await press(within(row(m, 'JV-1007'), 'match-review')[0]);
      await review(m, 'JV-1005', 'Ghi chú khác (synthetic)');
      if (refresh) await press(m.one('refresh'));
      await answer();
      t.equal(m.byTest('match-form').length, 1, `refresh ${refresh}: open`);
      t.equal(
        noteOf(m.one('match-note')),
        'Ghi chú khác (synthetic)',
        'with its note'
      );
      t.notOk(NOTHING.test(saidOf(m) + held(m)), 'no false claim');
    } finally {
      m.unmount();
    }
  }
});

test('ac1 page: a Match recorded after the date changed: a review opened there closes with what became of it', async (t) => {
  const cases: [string, (s: Rig) => void, RegExp][] = [
    ['it stands', (s) => wrote(s), /^Matched JV-1007 to /],
    [
      'taken back since, and matched by someone else',
      (s) => {
        wrote(s);
        const a = accountOf(s);
        a.matched[a.matched.length - 1].id = 'someone-0002';
      },
      /^JV-1007 is no longer listed here .* Your match of it was recorded, but it doesn't count now/,
    ],
    [
      'lapsed since: listed, not to be matched here',
      (s) => {
        const e = accountOf(s).entries.find((x) => x.entry === 'JV-1007')!;
        Object.assign(e, { matchable: false, notMatchable: 'MATCH_LAPSED' });
      },
      /^JV-1007 can't be matched here now.* Your match of it was recorded, but it doesn't count now/,
    ],
  ];
  for (const [name, then, words] of cases) {
    const { m, s } = await open();
    try {
      const answer = await inFlight(m, s, () => then(s));
      await m.router.push('/assets?asOf=2026-11-30');
      await settle(24);
      await review(m, 'JV-1007', 'Ghi chú khác (synthetic)');
      await answer();
      t.match(saidOf(m), words, name);
      t.notOk(NOTHING.test(saidOf(m) + held(m)), 'no false claim');
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: a Match that was refused is answered: if the entry then goes, the page says nothing was recorded', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = async () => {
      throw refused('NOTE_TOO_SHORT');
    };
    await send(m.one('match-form'));
    t.match(m.text('match-errors'), /^Nothing was recorded yet/, 'refused: so');
    wrote(s);
    await press(m.one('refresh'));
    t.match(m.text('match-said'), /Nothing was recorded/, 'as before fa6');
  } finally {
    m.unmount();
  }
});

test('fa6 page: a Match that was recorded is answered: taken back and reviewed again, if the entry then goes, the page says nothing was recorded', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = async () => {
      // As the server lists it: every decision, this one too.
      const { history } = accountOf(s);
      history.push({ ...clone(history[0]), id: 'x', entry: 'JV-1007' });
      return { match: { id: 'x', action: 'matched' } };
    };
    await send(m.one('match-form'));
    // Taken back meanwhile by somebody: listed as before.
    await review(m, 'JV-1007', 'Ghi chú khác (synthetic)');
    wrote(s);
    await press(m.one('refresh'));
    t.match(m.text('match-said'), /Nothing was recorded/);
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer, then a second Confirm is refused: the first may still have been recorded', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    s.post = async () => {
      throw refused('NOTE_TOO_SHORT');
    };
    await send(m.one('match-form'));
    t.notOk(
      /Nothing was recorded yet/.test(m.text('match-errors')),
      'the refusal’s box doesn’t say nothing was recorded yet'
    );
    await type(m.one('match-note'), '');
    await send(m.one('match-form'));
    t.match(
      m.text('match-errors'),
      /^Fix these, then confirm again:/,
      'nor does a missing note'
    );
    wrote(s);
    await press(m.one('refresh'));
    t.match(m.text('match-said'), MAYBE);
  } finally {
    m.unmount();
  }
});

test('fa6 page: a lost answer settled, then another entry matched: Refresh doesn’t jump to that line (verifier v1, 2)', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    wrote(s);
    s.post = async () => {
      throw refused('MATCH_EXISTS');
    };
    await send(m.one('match-form'));
    t.match(m.text('match-said'), MAYBE, 'settled by the second Confirm');
    await review(m, 'JV-1005');
    s.post = async () => ({ match: { id: 'x', action: 'matched' } });
    await send(m.one('match-form'));
    t.match(m.text('match-said'), /JV-1005/, 'another entry matched');
    const n = focused.length;
    await press(m.one('refresh'));
    t.deepEqual(focused.slice(n), [], 'nothing is unanswered');
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer to a Take back, then a date before the match: the page doesn’t say it was taken back (verifier v1, 4)', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    s.post = DROPS[0][1];
    await sendBack(m, 'JV-1010');
    // At that date there is no such match, whatever became of the Take back.
    const a = accountOf(s);
    a.matched = a.matched.filter((x) => x.id !== A);
    await m.router.push('/assets?asOf=2026-03-31');
    await settle(24);
    t.equal(held(m), '', 'nothing is claimed');
    await press(m.one('refresh'));
    t.equal(held(m), '', 'nor after a Refresh there');
  } finally {
    m.unmount();
  }
});

test('fa6 page: the outcome waits for both reads, and never pulls back a person who has moved on; it is still said', async (t) => {
  for (const moved of [false, true]) {
    const { m, s } = await open();
    try {
      await review(m, 'JV-1007');
      s.post = DROPS[0][1];
      await send(m.one('match-form'));
      const go = hold(s);
      const n = focused.length;
      void press(m.one('refresh'));
      await settle(24);
      t.equal(focused.length, n, 'nothing while it is read');
      if (moved) moveOn();
      await go();
      t.match(m.text('match-refusal'), /as of this Refresh/, 'said');
      t.equal(
        focused.length,
        moved ? n : n + 1,
        moved ? 'moved on: left alone' : 'else brought into view, once'
      );
    } finally {
      m.unmount();
    }
  }
});

test('fa6 page: the lists read before the register: the outcome waits, so the register can’t push it away again', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    let go: () => void = noop;
    s.registerGate = new Promise<void>((r) => (go = r));
    const n = focused.length;
    void press(m.one('refresh'));
    await settle(24);
    t.equal(focused.length, n, 'the register still to come: not yet');
    s.registerGate = null;
    go();
    await settle(24);
    t.equal(focused.length, n + 1, 'both read: brought into view');
    t.match(last().sel, /-errors$/);
  } finally {
    m.unmount();
  }
});

test('fa6 page: Refresh with nothing unanswered moves no focus', async (t) => {
  const { m, s } = await staleTakeBack();
  try {
    const n = focused.length;
    await press(m.one('refresh'));
    t.equal(focused.length, n, 'not moved');
    s.failMatches = true;
    await press(m.one('refresh'));
    t.ok(m.one('matches-retry'), 'the Refresh failed');
    t.equal(focused.length, n, 'nor when it fails');
  } finally {
    m.unmount();
  }
});

test('fa6 page: no answer, then the Refresh fails: its Try again is brought into view, and then the outcome', async (t) => {
  const { m, s } = await open();
  try {
    await review(m, 'JV-1007');
    s.post = DROPS[0][1];
    await send(m.one('match-form'));
    s.failMatches = true;
    await press(m.one('refresh'));
    t.deepEqual(
      last(),
      { sel: '[data-test=matches-retry]', from: '[data-test=refresh]' },
      'the next step'
    );
    t.match(m.text('match-refusal'), /isn't known/, 'still not known');
    s.failMatches = false;
    await press(m.one('matches-retry'));
    t.match(m.text('match-refusal'), /as of this Refresh/, 'then known');
    t.match(last().sel, /-errors$/, 'and in view');
    t.equal(last().from, '[data-test=matches-error]', 'only from Try again');
  } finally {
    m.unmount();
  }
});

test('fa6 page: the refusal leads to the match that stands now, which is marked when reached; only while its row is there', async (t) => {
  const { m, s } = await staleTakeBack((x) => (x.failMatches = true));
  const g = globalThis as unknown as { document: Any };
  const was = g.document.getElementById;
  const reached: string[] = [];
  g.document.getElementById = (id: string) => ({
    scrollIntoView: () => reached.push(`view ${id}`),
    focus: () => reached.push(`focus ${id}`),
  });
  try {
    t.equal(
      m.byTest('match-held-go').length,
      0,
      'the row isn’t there: no control'
    );
    s.failMatches = false;
    await press(m.one('matches-retry'));
    t.equal(
      m.text('match-held-go'),
      "Go to JV-1010's current match",
      'read: the control'
    );
    t.equal(
      within(m.one('match-held'), 'match-held-go').length,
      0,
      'beside the alert, not announced with it'
    );
    t.equal(m.byTest('match-reached').length, 0, 'nothing marked yet');
    await press(m.one('match-held-go'));
    const id = String(item(m, 'JV-1010')!.props.id);
    t.deepEqual(reached, [`view ${id}`, `focus ${id}`], 'to B’s row');
    t.equal(
      flat(within(item(m, 'JV-1010'), 'match-reached')[0]),
      'Current match',
      'marked in words'
    );
    t.ok(held(m), 'the refusal stays');
    await press(within(item(m, 'JV-1010'), 'match-take-back')[0]);
    t.equal(held(m), '', 'its Take back opened: the refusal goes');
    t.equal(
      m.byTest('match-reached').length,
      1,
      'the row stays marked while its form is open'
    );
    await press(m.one('match-back-cancel'));
    t.equal(m.byTest('match-reached').length, 0, 'closed: no mark');
  } finally {
    g.document.getElementById = was;
    m.unmount();
  }
});

test('fa6 page: the match that stands now has lapsed: the control leads to its row there', async (t) => {
  const { m } = await staleTakeBack((x) => {
    const a = accountOf(x);
    const b = a.matched.find((y) => y.id === B)!;
    a.matched = a.matched.filter((y) => y !== b);
    a.lapsed.push({ ...clone(a.lapsed[0]), id: B, entry: 'JV-1010' });
  });
  try {
    await press(m.one('match-held-go'));
    const row = m
      .byTest('match-lapsed-item')
      .find((n: TestNode) => n.props['data-entry'] === 'JV-1010');
    t.equal(
      within(row, 'match-reached').length,
      1,
      'marked in the lapsed list'
    );
    await press(m.one('refresh'));
    t.equal(m.byTest('match-reached').length, 0, 'Refresh: no mark');
  } finally {
    m.unmount();
  }
});

test('fa6 page: a refusal with no match standing has no such control', async (t) => {
  const { m } = await staleTakeBack((x) => {
    x.post = async () => {
      throw refused('NOTHING_TO_UNDO', { takenBackBy: RAE, takenBackAt: WHEN });
    };
  });
  try {
    t.ok(held(m), 'the refusal');
    t.equal(m.byTest('match-held-go').length, 0, 'no control');
  } finally {
    m.unmount();
  }
});

test('fa6 lib: moved on: a key, a press or a scroll anywhere but on the control, once', (t) => {
  type Seen = { type?: string; key?: string; target?: unknown };
  const on = new Map<string, (e: Seen) => void>();
  const doc = {
    addEventListener: (x: string, f: (e: Seen) => void) => void on.set(x, f),
    removeEventListener: (x: string) => void on.delete(x),
  };
  const inside = { closest: (s: string) => (s === '#go' ? {} : null) };
  for (const type of MOVES) {
    let n = 0;
    onMovedOn('#go', () => n++, doc);
    on.get(type)!({ type, key: 'Enter', target: inside });
    t.equal(n, 0, `${type} on the control itself: no`);
    on.get(type)!({ type, key: 'Enter', target: { closest: () => null } });
    t.equal(n, 1, `${type} elsewhere: yes`);
    t.equal(on.size, 0, 'and it stops listening');
  }
  let paged = 0;
  onMovedOn('#go', () => paged++, doc);
  on.get('keydown')!({ type: 'keydown', key: 'PageDown', target: inside });
  t.equal(paged, 1, 'Page Down with focus still on it: yes');
  const stop = onMovedOn('#go', () => t.fail('stopped'), doc);
  stop();
  t.equal(on.size, 0, 'stopped: nothing left listening');
  t.end();
});

test('fa6 page: a server error that says so keeps its words', async (t) => {
  const { m, s } = await open();
  try {
    await openBack(m, 'JV-1010');
    s.post = async () => {
      throw new ApiError(
        500,
        'EXECUTION_ERROR',
        'The database refused it; nothing was saved.'
      );
    };
    await sendBack(m, 'JV-1010');
    t.equal(
      m.text('match-back-error'),
      'Nothing was recorded. The database refused it; nothing was saved.',
      'its own words'
    );
  } finally {
    m.unmount();
  }
});

test('fa6: words in en, vi and pl name everything they are given', (t) => {
  const p = {
    entry: 'JV-1',
    who: 'W!',
    when: 'T!',
    assets: 'S!',
    changes: 'C!',
    name: 'N!',
    before: 'B!',
    after: 'F!',
  };
  const need: [string, string[]][] = [
    ['refused.MATCH_CHANGED', ['JV-1', 'W!', 'T!', 'S!']],
    ['refused.NOTHING_TO_UNDO', ['JV-1', 'W!', 'T!']],
    ['refused.nothingThere', ['JV-1']],
    ['refused.MATCH_REQUIRED', ['JV-1']],
    ['refused.then.lapsed', []],
    ['refused.then.takeBack', []],
    ['refused.then.trySee', []],
    ['refused.then.tick', ['JV-1']],
    ['refused.then.tryTick', []],
    ['noAnswer.match', ['JV-1']],
    ['noAnswer.back', ['JV-1']],
    ['recorded.gone', ['JV-1']],
    ['recorded.notNow', ['JV-1']],
    ['noAnswer.gone', ['JV-1']],
    ['noAnswer.notNow', ['JV-1']],
    ['noAnswer.backGone', ['JV-1']],
    ['noAnswer.fix', []],
    ['noAnswer.notMatched', ['JV-1']],
    ['noAnswer.notTaken', ['JV-1']],
    ['standing.go', ['JV-1']],
    ['standing.mark', []],
    ['said.backCounting', ['JV-1', 'C!']],
    ['said.backStopped', ['JV-1']],
    ['said.change', ['N!', 'B!', 'F!']],
  ];
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const bad = need.filter(([k, has]) => {
      const s = translate(lang, `assets.match.${k}`, p);
      return (
        !s ||
        s.includes('assets.match.') ||
        /[{}]/.test(s) ||
        !has.every((x) => s.includes(x)) ||
        (lang !== 'en' && s === en(`assets.match.${k}`, p))
      );
    });
    t.deepEqual(bad, [], lang);
    for (const k of ['NOT_FOUND', 'NOTHING_TO_MATCH', 'NOTHING_TO_UNDO'])
      t.notOk(
        /reload the page|tải lại trang|odśwież stronę/.test(
          translate(lang, `assets.match.refused.${k}`, p)
        ),
        `${lang} ${k}: the page rereads, so it doesn’t ask for a reload`
      );
  }
  t.end();
});

test('fa6: teardown', (t) => {
  if (session && before) Object.assign(session.session, before);
  forgetCompiled();
  t.pass('session restored');
  t.end();
});
