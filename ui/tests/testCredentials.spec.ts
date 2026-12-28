/**
 * #95 (lead ui r138): named approvers and viewers, the owner's pages,
 * rendered with the server mocked (core-dev's contract, issue/95-viewers
 * a1f0112d and its changes at 0cd70773), on synthetic data only (shared rule 9: no real token; every
 * token here is made of zeros and a test's own letters).
 * - Settings → Sign-ins (Credentials.vue): the list oldest first; make an
 *   approver or a viewer, its token shown once with the words; revoke with
 *   a reason and the requests it lapsed, each linked; the reads, 100 a
 *   page; the owner's name; whom the agent drafts for (P2), warned when a
 *   second approver is required and it isn't said.
 * - An agent's request: whom it was drafted for (P2, `draftedFor`).
 * - Sign-in by kind: the session's person says who; a person's token asks no name; a viewer
 *   lands on the approvals list, reads only (no decide, post, new, print),
 *   with the banner; a named approver decides as a Human under their own
 *   name (no Delegate), and doesn't open the owner's pages.
 * - A decision's credential and "(sign-in revoked …)"; an APPROVER_REVOKED
 *   lapse with the server's message.
 * - The refusals in words; a revoked sign-in signs out with its words.
 * - en, vi and pl: every key, the same placeholders.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  credentialOf,
  credentialRefusalKey,
  CREDENTIAL_REFUSALS,
  draftedForText,
  draftsForChoices,
  draftsForUnsaid,
  isCredentialTokenInvalid,
  EVERY_SIGNIN_PAGES,
  lapsedLink,
  nameIssue,
  nameMismatchParams,
  OWNER_PAGES,
  personShapeOf,
  READS_PAGE,
  readsPages,
  redirectFor,
  VIEWER_HOME,
  VIEWER_PAGES,
} from '../src/lib/credentials';
import type { Credential, CredentialRead } from '../src/lib/credentials';
import fs from 'fs';
import { WAITING_JOURNAL } from '../gallery/sample/inbox';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
  waitFor,
} from './sfc';
import {
  fillRowReason,
  openRow,
  rowOpen,
  saveRow,
} from './settingsRowDriver';
import type { TestNode } from './sfc';

const src = path.resolve(__dirname, '../src');
/** The app's routes, read from router.ts (it imports every page). */
function appRoutes(): { path: string; name?: string }[] {
  const text = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  return [
    ...text.matchAll(/\{\s*path:\s*'([^']+)',\s*(?:name:\s*'([^']+)')?/g),
  ].map((m) => ({ path: m[1], ...(m[2] ? { name: m[2] } : {}) }));
}
const pages = path.join(src, 'pages');
const parts = path.join(src, 'components');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** Synthetic tokens of the server's shapes: zeros, never a real one. */
const VIEWER_TOKEN = `pacioli-viewer-${'0'.repeat(64)}`;
const APPROVER_TOKEN = `pacioli-approver-${'0'.repeat(63)}a`;
const OWNER_TOKEN = 'synthetic-owner-key';
const MADE_TOKEN = `pacioli-viewer-${'0'.repeat(62)}bc`;

let shared: typeof import('../src/lib/session') | null = null;
let saved: Record<string, unknown> | null = null;
let addedNavigator = false;
let addedWindow = false;
const stored: Record<string, string> = {};
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      addedNavigator = true;
    }
    if (!('window' in g)) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
        sessionStorage: {
          getItem: (k: string) => stored[k] ?? null,
          setItem: (k: string, v: string) => {
            stored[k] = v;
          },
          removeItem: (k: string) => {
            delete stored[k];
          },
        },
      };
      addedWindow = true;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    saved = { ...shared.session, decider: { ...shared.session.decider } };
  }
  return shared;
}
/** Signed in as: the owner, a named approver, or a viewer. */
function as(
  who: 'owner' | 'approver' | 'viewer',
  lang: Lang = 'en',
  name = 'Sample Person'
) {
  const s = ses();
  const token =
    who === 'owner'
      ? OWNER_TOKEN
      : who === 'viewer'
      ? VIEWER_TOKEN
      : APPROVER_TOKEN;
  s.signIn(
    token,
    name,
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'CRED-0002'
  );
  Object.assign(s.session, { lang, companyView: null });
}

const cred = (
  id: string,
  kind: 'approver' | 'viewer',
  fullName: string,
  madeAt: string,
  revoked: { at: string; reason: string } | null = null
): Credential => ({
  id,
  kind,
  fullName,
  madeAt,
  madeBy: 'Sample Owner',
  revokedAt: revoked?.at ?? null,
  revokedBy: revoked ? 'Sample Owner' : null,
  revokeReason: revoked?.reason ?? null,
});
const read = (i: number): CredentialRead => ({
  id: `READ-${i}`,
  credential: 'CRED-0001',
  credentialKind: 'viewer',
  at: '2026-12-08T03:00:00.000Z',
  // r139: each its own request (consecutive alike reads fold into one row).
  route: 'approvals/:id',
  path: `/api/approvals/APR-${String(i + 1).padStart(4, '0')}`,
  query: null,
});

type Call = { what: string; args: Any[] };
const calls: Call[] = [];
function credentialsApi(
  opts: {
    ownerName?: string | null;
    requireSecond?: boolean;
    /** Absent: an older server, without the setting. Default null. */
    draftsFor?: string | null | 'absent';
  } = {}
) {
  let list = [
    // Given newest first: the page lists oldest first.
    cred('CRED-0003', 'approver', 'Sample Approver', '2026-12-03T01:00:00Z'),
    // Ids not in date order: the list sorts by when made, not by id.
    cred('CRED-0005', 'viewer', 'Sample Viewer', '2026-12-01T01:00:00Z', {
      at: '2026-12-02T01:00:00Z',
      reason: 'Left the board (synthetic)',
    }),
    cred('CRED-0002', 'viewer', 'Sample Auditor', '2026-12-02T01:00:00Z'),
  ];
  // core-dev 0cd70773: the settings say both #95 keys.
  const settings: Record<string, unknown> = {
    requireSecondApprover: opts.requireSecond ?? false,
    ownerApproverName: opts.ownerName ?? null,
    ...(opts.draftsFor === 'absent'
      ? {}
      : { agentDraftsFor: opts.draftsFor ?? null }),
  };
  const note = (what: string, ...args: Any[]) => calls.push({ what, args });
  return {
    credentials: async (...a: Any[]) => {
      note('credentials', ...a);
      return { credentials: list };
    },
    // Issue 414: a viewer who is here stands with the cashiers, above.
    users: async () => ({
      isCopy: false,
      users: list
        .filter((c) => c.kind === 'viewer' && !c.revokedAt)
        .map((c) => ({
          signIn: c.id,
          kind: 'viewer',
          name: c.fullName,
          madeAt: c.madeAt,
          madeBy: c.madeBy,
          password: 'none',
          expiresAt: null,
          hasOldKey: true,
          makeNew: false,
          firstSignInAt: null,
          isSeen: false,
          wrongTries: 0,
          browsers: [],
          openSession: null,
        })),
    }),
    cashiers: async () => ({ cashiers: [], oldUntil: '2027-01-15' }),
    approvalSettings: async () => ({ settings: { ...settings } }),
    setApprovalSettings: async (...a: Any[]) => {
      note('setApprovalSettings', ...a);
      for (const k of ['ownerApproverName', 'agentDraftsFor'])
        if (k in a[1]) settings[k] = a[1][k];
      return { settings: { ...settings } };
    },
    newCredential: async (...a: Any[]) => {
      note('newCredential', ...a);
      const c = cred(
        'CRED-0004',
        a[1].kind,
        a[1].fullName,
        '2026-12-08T01:00:00Z'
      );
      list = [c, ...list];
      return { credential: c, token: MADE_TOKEN };
    },
    revokeCredential: async (...a: Any[]) => {
      note('revokeCredential', ...a);
      list = list.map((c) =>
        c.id === a[1]
          ? { ...c, revokedAt: '2026-12-08T02:00:00Z', revokedBy: 'x' }
          : c
      );
      return {
        credential: list.find((c) => c.id === a[1]),
        lapsed: [
          {
            id: 'APR-0007',
            kind: 'approval',
            schemaName: 'JournalEntry',
            name: 'JV-1007',
          },
          { id: 'BAT-0002', kind: 'batch', schemaName: 'Batch', name: 'B-2' },
        ],
      };
    },
    credentialReads: async (...a: Any[]) => {
      note('credentialReads', ...a);
      const offset = a[2] as number;
      const total = 250;
      const n = Math.min(READS_PAGE, total - offset);
      return {
        credential: list[0],
        total,
        reads: Array.from({ length: n }, (_, i) => read(offset + i)),
      };
    },
  };
}
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function mocks(api: Record<string, unknown>, tk = OWNER_TOKEN) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': {
      ...build,
      checkBuild: async () => false,
    },
    'lib/useApi': { api, token: () => tk, handleError },
  };
}
const fire = (n: TestNode | undefined, value: string) => {
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
  }
};
const submit = async (n: TestNode | null | undefined) => {
  await (n?.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle();
};
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const fill = (s: string, p: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => String(p[k]));

test('#95: the helpers', (t) => {
  t.equal(personShapeOf(` ${VIEWER_TOKEN} `), 'viewer');
  t.equal(personShapeOf(APPROVER_TOKEN), 'approver');
  t.equal(personShapeOf(OWNER_TOKEN), null, "the owner's key: not a person's");
  t.equal(personShapeOf('pacioli-cashier-00'), null);

  // The router's rule: a viewer to the approvals list from any page not
  // theirs; a named approver home from the owner's pages; the owner free.
  t.equal(VIEWER_HOME, 'list');
  t.equal(redirectFor('viewer', false, 'list'), null);
  t.equal(redirectFor('viewer', false, 'trial-balance'), null);
  for (const page of ['home', 'credentials', 'new', 'till', 'month-end'])
    t.equal(
      redirectFor('viewer', false, page),
      'list',
      `viewer: ${page} → list`
    );
  for (const page of OWNER_PAGES) {
    // Issue 247: Settings opens for every sign-in (This device); its
    // company tab stays the owner's (lib/nav settingsEntry).
    if (EVERY_SIGNIN_PAGES.has(page)) continue;
    t.equal(
      redirectFor('approver', true, page),
      'home',
      `named: ${page} → home`
    );
    t.equal(redirectFor('approver', false, page), null, `owner: ${page} opens`);
  }
  t.deepEqual(
    [
      redirectFor('viewer', false, 'settings'),
      redirectFor('approver', true, 'settings'),
      redirectFor('approver', false, 'settings'),
      redirectFor('cashier', false, 'settings'),
      OWNER_PAGES.has('settings'),
    ],
    [null, null, null, null, true],
    'issue 247: Settings opens for every sign-in; its company settings stay the owner’s'
  );
  t.equal(redirectFor('approver', true, 'detail'), null);
  t.equal(redirectFor('cashier', false, 'till'), null);
  t.ok(OWNER_PAGES.has('credentials'), 'the sign-ins page is the owner’s');
  const names = new Set(appRoutes().map((r) => String(r.name ?? '')));
  t.deepEqual(
    [...VIEWER_PAGES, ...OWNER_PAGES].filter((n) => !names.has(n)),
    [],
    'every page named is a route'
  );
  t.notOk(VIEWER_PAGES.has('home'), 'no Home for a viewer');
  t.equal(
    appRoutes().find((r) => r.name === 'credentials')?.path,
    '/settings/sign-ins'
  );

  // The refusals: both envelopes of a sign-in refused.
  for (const code of [
    'VIEWER_NOT_ALLOWED',
    'OWNER_ONLY',
    'READ_NOT_RECORDED',
    'APPROVER_NAME_MISMATCH',
  ]) {
    t.ok(credentialRefusalKey(code), code);
    t.notOk(isCredentialTokenInvalid(code), `${code}: stays signed in`);
  }
  for (const code of [
    'VIEWER_TOKEN_INVALID',
    'viewer_token_invalid',
    'APPROVER_TOKEN_INVALID',
    'approver_token_invalid',
  ]) {
    t.ok(credentialRefusalKey(code), code);
    t.ok(isCredentialTokenInvalid(code), `${code}: signs out`);
  }
  t.notOk(isCredentialTokenInvalid('TOKEN_INVALID'));
  t.equal(credentialRefusalKey('FORBIDDEN'), null);
  t.deepEqual(
    nameMismatchParams({ ownerApproverName: 'Sample Owner' }, 'Somebody'),
    { name: 'Sample Owner', given: 'Somebody' }
  );
  t.deepEqual(nameMismatchParams(null, 'x'), { name: '', given: 'x' });

  t.equal(nameIssue('  '), 'credentials.make.nameRequired');
  t.equal(nameIssue('a'.repeat(141)), 'credentials.make.nameBad');
  t.equal(nameIssue('two\nlines'), 'credentials.make.nameBad');
  t.equal(nameIssue('Nguyễn Văn A'), null);
  t.deepEqual(credentialOf('owner'), { kind: 'owner' });
  t.deepEqual(credentialOf('CRED-1'), { kind: 'person', id: 'CRED-1' });
  t.equal(credentialOf(null), null);
  t.deepEqual(
    lapsedLink({ id: 'BAT-1', kind: 'batch', schemaName: 'x', name: 'y' }),
    { name: 'detail', params: { id: 'BAT-1' } }
  );
  t.equal(READS_PAGE, 100);
  t.deepEqual(readsPages(0, 0), { pages: 1, page: 1 });
  t.deepEqual(readsPages(100, 0), { pages: 1, page: 1 });
  t.deepEqual(readsPages(250, 200), { pages: 3, page: 3 });
  t.end();
});

test('#95: every key in en, vi and pl, with the same placeholders', (t) => {
  const en = words('en');
  const base = (k: string) => k.replace(/\.(one|few|many|other)$/, '');
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith('credentials.') ||
      k.startsWith('settings.signIns.') ||
      k.startsWith('decision.credential.') ||
      k.startsWith('signin.person.') ||
      [
        'viewer.banner',
        'app.role.viewer',
        'app.role.namedApprover',
        'lapsed.revoked',
        'lapsed.revokedTitle',
        'lapsed.revokedBatchTitle',
        'lapsed.revokedRecord',
      ].includes(k)
  );
  t.ok(keys.length > 70, `${keys.length} keys`);
  for (const key of Object.values(CREDENTIAL_REFUSALS))
    t.ok(en[key], `${key}: in en`);
  const ph = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const l of LANGUAGES) {
    const m = l.messages as Record<string, string>;
    const have = new Set(Object.keys(m).map(base));
    t.deepEqual(
      keys.filter((k) => !have.has(base(k))),
      [],
      `${l.code}: every key`
    );
    const off = keys
      .filter((k) => !/\.(one|few|many|other)$/.test(k))
      .filter((k) => m[k] && ph(m[k]).join() !== ph(en[k]).join());
    t.deepEqual(off, [], `${l.code}: the same placeholders`);
  }
  // The brief's words, exactly.
  t.equal(
    en['credentials.made.once'],
    'This is shown once. It can’t be shown again: if it’s lost, revoke it and make a new one.'
  );
  t.equal(
    en['viewer.banner'],
    'Signed in as {name}, viewer: you can read the books, not change them.'
  );
  t.equal(en['decision.credential.revoked'], '(sign-in revoked {date})');
  t.ok(
    en['credentials.lapsed'].startsWith('These requests need a new decision:')
  );
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`#95: Settings → Users, the owner's, in ${lang}`, async (t) => {
    const m = words(lang);
    as('owner', lang, 'Sample Owner');
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'Credentials.vue'), {
      route: '/settings/sign-ins',
      mocks: mocks(credentialsApi({ ownerName: 'Sample Owner' })),
    });
    try {
      t.equal(flat(page.root.children[0] as TestNode).length > 0, true);
      t.ok(
        allNodes(page.root).some(
          (n) => n.tag === 'h1' && flat(n) === m['credentials.title']
        ),
        'the title in the language'
      );
      // The list, oldest first; a revoked one says when, who and why.
      const rows = page.byTest('credentials-row');
      t.deepEqual(
        rows.map((r) => r.props['data-id']),
        ['CRED-0005', 'CRED-0003'],
        'oldest first: approvers, and whoever left'
      );
      const state = page.byTest('credentials-state').map(flat);
      t.ok(state[0].includes('Left the board (synthetic)'), 'why revoked');
      t.equal(state[1], m['credentials.active']);
      t.deepEqual(page.byTest('credentials-kind').map(flat), [
        m['credentials.kind.viewer'],
        m['credentials.kind.approver'],
      ]);
      t.deepEqual(
        page.byTest('user-row').map((r) => r.props['data-id']),
        ['CRED-0002'],
        'the viewer who is here: above, once'
      );
      t.equal(
        page.byTest('credentials-revoke').length,
        1,
        'Revoke on the one still active, not the revoked one'
      );
      t.notOk(
        flat(page.root).includes('pacioli-'),
        'no token anywhere in the list'
      );
      t.equal(
        page.text('credentials-owner-name'),
        fill(m['credentials.owner.is'], { name: 'Sample Owner' }),
        "the owner's name"
      );

      // Make: nothing sent without a name and a reason.
      await submit(page.one('credentials-new'));
      t.equal(calls.filter((c) => c.what === 'newCredential').length, 0);
      t.deepEqual(
        allNodes(page.root)
          .filter(
            (n) =>
              n.props['data-field'] === 'fullName' ||
              n.props['data-field'] === 'reason'
          )
          .map(flat),
        [m['credentials.make.nameRequired'], m['credentials.reasonRequired']],
        'both fields say what is missing'
      );
      const byId = (id: string) => page.where('id', id)[0];
      fire(byId('credentials-name'), '  Sample Treasurer ');
      fire(
        byId('credentials-reason'),
        'Reads the books for the audit (synthetic)'
      );
      await settle();
      await submit(page.one('credentials-new'));
      const made = calls.find((c) => c.what === 'newCredential');
      t.deepEqual(
        made && {
          token: made.args[0],
          kind: made.args[1].kind,
          fullName: made.args[1].fullName,
          approverId: made.args[1].approverId,
          reason: made.args[1].reason,
        },
        {
          token: OWNER_TOKEN,
          kind: 'approver',
          fullName: 'Sample Treasurer',
          approverId: 'Sample Owner',
          reason: 'Reads the books for the audit (synthetic)',
        },
        "POST /api/approvals/credentials: the kind, the name, the owner's act"
      );
      // The token, once, with the words and Copy.
      t.equal(page.byTest('credentials-made').length, 1, 'the dialog');
      t.equal(page.one('credentials-token')?.props.value, MADE_TOKEN);
      t.equal(page.text('credentials-made-once'), m['credentials.made.once']);
      t.equal(page.byTest('credentials-copy').length, 1, 'Copy');
      await page.click('credentials-made-close');
      t.equal(page.byTest('credentials-token').length, 0, 'closed: gone');
      t.notOk(
        JSON.stringify(stored).includes(MADE_TOKEN),
        'never kept in the browser'
      );
      t.equal(
        page.text('credentials-notice'),
        fill(m['credentials.made.added.approver'], { name: 'Sample Treasurer' })
      );
      t.equal(page.byTest('credentials-row').length, 3, 'listed');

      // Revoke: a reason first; then the lapsed requests, each linked.
      await page.clickWhere('data-test', 'credentials-revoke');
      t.equal(page.byTest('credentials-revoke-confirm').length, 1);
      await page.click('credentials-revoke-send');
      t.equal(calls.filter((c) => c.what === 'revokeCredential').length, 0);
      t.equal(
        flat(page.where('data-field', 'revokeReason')[0]),
        m['credentials.reasonRequired']
      );
      fire(byId('credentials-revoke-reason'), 'Left the company (synthetic)');
      await settle();
      await page.click('credentials-revoke-send');
      const rv = calls.find((c) => c.what === 'revokeCredential');
      t.deepEqual(
        rv && [rv.args[1], rv.args[2].reason, rv.args[2].approverId],
        ['CRED-0003', 'Left the company (synthetic)', 'Sample Owner'],
        'POST …/CRED-0003/revoke with the reason, as the owner'
      );
      t.ok(
        page
          .text('credentials-lapsed')
          .startsWith(
            fill(m['credentials.lapsed'], { name: 'Sample Approver' })
          ),
        'These requests need a new decision'
      );
      const links = page
        .byTest('credentials-lapsed-item')
        .map((li) => allNodes(li).find((n) => n.tag === 'a')?.props.href);
      t.deepEqual(links, ['/a/APR-0007', '/a/BAT-0002'], 'each linked');

      // Reads: 100 a page, newest first from the server.
      calls.length = 0;
      await page.clickWhere('data-test', 'credentials-reads');
      t.deepEqual(
        calls.map((c) => [c.what, c.args[1], c.args[2], c.args[3]]),
        [['credentialReads', 'CRED-0005', 0, 100]]
      );
      t.equal(page.byTest('credentials-read').length, 100, 'a page of 100');
      t.equal(
        page.text('credentials-reads-page'),
        fill(m['credentials.reads.page'], { page: 1, pages: 3 })
      );
      await page.click('credentials-reads-older');
      await page.click('credentials-reads-older');
      t.deepEqual(
        calls.map((c) => c.args[2]),
        [0, 100, 200],
        'Older: the next 100'
      );
      t.equal(page.byTest('credentials-read').length, 50, 'the last 50');
      t.equal(page.one('credentials-reads-older')?.props.disabled, true);

      // The owner's name, with a reason (task a5l: a Settings change row,
      // its reason the row's own).
      await page.clickWhere('id', 'credentials-owner-change');
      await settle();
      fire(byId('credentials-owner-name'), 'Sample Owner Two');
      fire(byId('credentials-owner-reason'), 'Name corrected (synthetic)');
      await settle();
      await submit(byId('credentials-owner-edit'));
      const set = calls.find((c) => c.what === 'setApprovalSettings');
      t.deepEqual(set && [set.args[1].ownerApproverName, set.args[1].reason], [
        'Sample Owner Two',
        'Name corrected (synthetic)',
      ]);
      t.equal(
        page.text('credentials-owner-name'),
        fill(m['credentials.owner.is'], { name: 'Sample Owner Two' })
      );
      t.ok(
        textOf(byId('credentials-owner-saved')).includes(
          fill(m['credentials.owner.saved'], { name: 'Sample Owner Two' })
        ),
        'Saved: the row says so'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('#95: Settings links to the sign-ins', async (t) => {
  as('owner');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: mocks({
      approvalSettings: async () => ({
        settings: { requireSecondApprover: false },
      }),
      approverActions: async () => ({ actions: [] }),
      periodLock: async () => ({ lock: null }),
      companyZone: async () => ({ zone: null }),
      view: async () => ({}),
    }),
  });
  try {
    // task set3: a row of "Your agent and people", Open to the sign-ins.
    const row = page.where('data-row', 'sign-ins')[0];
    const open = row
      ? allNodes(row).find((n) => n.props['data-test'] === 'setting-open')
      : undefined;
    t.equal(open?.props.href, '/settings/sign-ins', 'Open sign-ins');
  } finally {
    page.unmount();
  }
  t.end();
});

test('#95: a sign-in says who it is (the session’s person); a person gives no name', async (t) => {
  ses().signOut();
  const asked: string[] = [];
  const person = {
    [VIEWER_TOKEN]: {
      kind: 'viewer',
      name: 'Sample Viewer',
      credential: 'CRED-0001',
    },
    [APPROVER_TOKEN]: {
      kind: 'approver',
      name: 'Sample Approver',
      credential: 'CRED-0003',
    },
    [OWNER_TOKEN]: { kind: 'owner', name: null, credential: 'owner' },
  } as Record<string, Any>;
  // Issue 247: a cashier's sign-in (its session: the cashier, no person).
  const CASHIER_TOKEN = `pacioli-cashier-${'0'.repeat(63)}c`;
  const api = {
    // core-dev 0cd70773: the session answers every sign-in but a revoked
    // one (the company resolution's lowercase envelope).
    session: async (tk: string) => {
      asked.push('session');
      if (tk === CASHIER_TOKEN)
        return {
          company: null,
          role: 'cashier',
          cashier: { id: 'CSH-0001', fullName: 'Sample Cashier' },
        };
      const p = person[tk];
      if (!p) throw new ApiError(401, 'viewer_token_invalid', 'revoked', null);
      return {
        company: null,
        role: p.kind === 'viewer' ? 'viewer' : 'approver',
        person: p,
      };
    },
    check: async () => asked.push('check'),
    signInHelp: async () => ({}),
  };
  const out: Any[] = [];
  for (const [tk, next, typed] of [
    [VIEWER_TOKEN, '/settings', ''],
    [VIEWER_TOKEN, '/tb', ''],
    [APPROVER_TOKEN, '/settings', ''],
    [`pacioli-viewer-${'0'.repeat(63)}f`, '/', ''],
    [OWNER_TOKEN, '/settings', 'Sample Owner'],
    // Issue 247: an owner's page that isn't every sign-in's still isn't.
    [VIEWER_TOKEN, '/companies', ''],
    [APPROVER_TOKEN, '/companies', ''],
    // Issue 247: a signed-out link into Settings returns to Settings for
    // every role, its company tab or row too (the page then shows anyone
    // but the owner This device: testSettingsTabs247).
    [VIEWER_TOKEN, '/settings?focus=zone', ''],
    [APPROVER_TOKEN, '/settings?tab=company', ''],
    [CASHIER_TOKEN, '/settings?focus=zone', ''],
    [CASHIER_TOKEN, '/settings', ''],
    [CASHIER_TOKEN, '/companies', ''],
    [OWNER_TOKEN, '/settings?focus=zone', 'Sample Owner'],
  ] as const) {
    ses().signOut();
    asked.length = 0;
    const page = await mountPage(path.join(pages, 'SignIn.vue'), {
      route: `/signin?next=${encodeURIComponent(next)}`,
      mocks: mocks(api, ''),
    });
    try {
      fire(page.where('id', 'token')[0] ?? page.one('token') ?? undefined, tk);
      await settle();
      const shown = page.one('signin-person');
      const nameField = page.byTest('name').length;
      if (typed) fire(page.one('name') ?? undefined, typed);
      await settle();
      await submit(page.one('signin'));
      out.push({
        kind: shown?.props['data-kind'],
        nameField,
        asked: [...asked],
        role: ses().session.role,
        name: ses().session.token ? ses().session.name : null,
        credential: ses().session.credential,
        at: page.route().name,
        query: { ...page.route().query },
        error: page.text('signin-error'),
      });
    } finally {
      page.unmount();
    }
  }
  const en = words('en');
  t.deepEqual(
    out[0],
    {
      kind: 'viewer',
      nameField: 0,
      asked: ['session'],
      role: 'viewer',
      name: 'Sample Viewer',
      credential: 'CRED-0001',
      at: 'settings',
      query: {},
      error: '',
    },
    'a viewer: no name asked, one session call; back to Settings (issue 247: This device is every sign-in’s)'
  );
  t.equal(
    out[1].at,
    'trial-balance',
    'a viewer opens a statement it asked for'
  );
  t.deepEqual(
    [out[2].role, out[2].name, out[2].credential, out[2].at, out[2].asked],
    ['approver', 'Sample Approver', 'CRED-0003', 'settings', ['session']],
    'a named approver under its own name; back to Settings (issue 247)'
  );
  t.deepEqual(
    [out[5].at, out[6].at],
    ['list', 'home'],
    'the owner’s Companies: a viewer to the approvals list, a named approver Home'
  );
  t.deepEqual(
    out.slice(7).map((o) => [o.role, o.at, o.query]),
    [
      ['viewer', 'settings', { focus: 'zone' }],
      ['approver', 'settings', { tab: 'company' }],
      ['cashier', 'settings', { focus: 'zone' }],
      ['cashier', 'settings', {}],
      ['cashier', 'till', {}],
      ['approver', 'settings', { focus: 'zone' }],
    ],
    'issue 247: back to Settings as asked, every role; a cashier’s other pages still the till'
  );
  t.deepEqual(
    [out[3].role, out[3].name, out[3].error],
    ['approver', null, en['credentials.refused.viewerTokenInvalid']],
    'a revoked viewer sign-in: refused in words, not signed in'
  );
  t.deepEqual(
    [
      out[4].kind,
      out[4].role,
      out[4].name,
      out[4].credential,
      out[4].at,
      out[4].asked,
    ],
    [
      undefined,
      'approver',
      'Sample Owner',
      'owner',
      'settings',
      ['session', 'check'],
    ],
    'the owner: the name typed, credential "owner" from the session; opens settings'
  );
  ses().signOut();
  t.end();
});

test('issue 387: with main refused, the owner’s key and a further company’s key sign in', async (t) => {
  // The server lets both in (testWhatIfRefusal234); the owner's check of
  // the approvals meets main's refusal (409), which means the key was
  // right: signed in, and the guard (testRouteGuard387) sends the owner to
  // the company list. Without a refusal a 409 there is still an error.
  const ACME_TOKEN = `pacioli-approver-${'0'.repeat(63)}e`;
  // v0.4.59: one of main's own people, whose sign-in is in main's file.
  const MAIN_VIEWER = `pacioli-viewer-${'0'.repeat(63)}f`;
  const person = {
    [OWNER_TOKEN]: { kind: 'owner', name: null, credential: 'owner' },
    [ACME_TOKEN]: {
      kind: 'approver',
      name: 'Acme Approver',
      credential: 'CRED-0009',
    },
  } as Record<string, Any>;
  const asked: string[] = [];
  const api = {
    session: async (tk: string) => {
      asked.push('session');
      const p = person[tk];
      if (!p)
        throw new ApiError(
          401,
          'viewer_token_invalid',
          "This viewer sign-in was revoked or isn't known: ask the owner for a new one",
          null
        );
      return { company: null, role: 'approver', person: p };
    },
    signInHelp: async () => ({}),
    check: async () => {
      asked.push('check');
      throw new ApiError(
        409,
        'CONFLICT',
        'This company file needs Pacioli 0.4.99 or later',
        null
      );
    },
  };
  // SignIn was compiled above with the real setupGate: compile it again
  // with the stand-in (and again after, without it).
  forgetCompiled();
  const out: Any[] = [];
  for (const [tk, refused] of [
    [OWNER_TOKEN, true],
    [ACME_TOKEN, true],
    [OWNER_TOKEN, false],
    [MAIN_VIEWER, true],
    [MAIN_VIEWER, false],
  ] as const) {
    ses().signOut();
    asked.length = 0;
    const page = await mountPage(path.join(pages, 'SignIn.vue'), {
      route: '/signin',
      mocks: {
        ...mocks(api, ''),
        'lib/setupGate': {
          mainRefusal: async () =>
            refused ? { code: 'newer_file', reason: 'newer_file' } : null,
          mainRefused: async () => refused,
        },
      },
    });
    try {
      await settle();
      const form = [
        page.byTest('signin-main-refused').length,
        page.byTest('token').length,
      ];
      fire(page.one('token') ?? undefined, tk);
      await settle();
      if (tk === OWNER_TOKEN) fire(page.one('name') ?? undefined, 'Sample Owner');
      await settle();
      await submit(page.one('signin'));
      out.push({
        form,
        asked: [...asked],
        signedIn: Boolean(ses().session.token),
        credential: ses().session.token ? ses().session.credential : null,
        at: page.route().name,
        error: page.text('signin-error').includes('CONFLICT'),
        said: page.text('signin-error'),
      });
    } finally {
      page.unmount();
    }
  }
  t.deepEqual(
    out[0],
    {
      form: [1, 1],
      asked: ['session', 'check'],
      signedIn: true,
      credential: 'owner',
      at: 'home',
      error: false,
      said: '',
    },
    'main refused, the owner: the notice and the form; the check’s 409 means a right key: signed in'
  );
  t.deepEqual(
    [out[1].form, out[1].asked, out[1].signedIn, out[1].credential],
    [[1, 1], ['session'], true, 'CRED-0009'],
    'main refused, a further company’s approver: signed in under its own name'
  );
  t.deepEqual(
    [out[2].form, out[2].signedIn, out[2].error],
    [[0, 1], false, true],
    'main open: a 409 at the check is still an error, not a sign-in'
  );
  const en = words('en');
  t.deepEqual(
    [out[3].signedIn, out[3].said, out[4].signedIn, out[4].said],
    [
      false,
      en['signin.mainRefused.people'],
      false,
      en['credentials.refused.viewerTokenInvalid'],
    ],
    'v0.4.59: main refused, one of its viewers: why the key isn’t known now; main open: revoked or not known, as before'
  );
  forgetCompiled();
  ses().signOut();
  t.end();
});

test('#95: a viewer reads: no decide, post, new or print; the banner', async (t) => {
  const en = words('en');
  const detail = async (who: 'owner' | 'viewer') => {
    as(who, 'en', who === 'viewer' ? 'Sample Viewer' : 'Sample Owner');
    const page = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
      route: '/a/APR-0007',
      props: { id: 'APR-0007' },
      mocks: mocks(
        {
          getApproval: async () => ({ approval: WAITING_JOURNAL }),
          approvalSettings: async () => ({
            settings: { requireSecondApprover: false },
          }),
          view: async () => ({}),
        },
        who === 'viewer' ? VIEWER_TOKEN : OWNER_TOKEN
      ),
    });
    for (
      let i = 0;
      i < 40 &&
      !page.byTest('decision-or-wait').length &&
      !flat(page.root).includes('JV-1007');
      i++
    )
      await settle(2);
    const out = {
      decide: page.byTest('decide').length,
      approve: page.byTest('approve').length,
      shows: flat(page.root).includes('JV-1007'),
    };
    page.unmount();
    return out;
  };
  const owner = await detail('owner');
  const viewer = await detail('viewer');
  t.deepEqual(
    [owner.shows, owner.decide > 0],
    [true, true],
    'the owner: the request and its decide panel'
  );
  t.deepEqual(
    [viewer.shows, viewer.decide, viewer.approve],
    [true, 0, 0],
    'a viewer: the request, no decide panel at all (absent, not disabled)'
  );

  // The list: no "New" for a viewer.
  const list = async (who: 'owner' | 'viewer') => {
    as(who);
    const page = await mountPage(path.join(pages, 'ApprovalList.vue'), {
      route: '/approvals',
      mocks: mocks({
        inbox: async () => ({ approvals: [], batches: [] }),
        listApprovals: async () => ({ approvals: [] }),
        listBatches: async () => ({ batches: [] }),
        view: async () => ({}),
      }),
    });
    const n = allNodes(page.root).filter((x) =>
      /^new-(?!links$)/.test(String(x.props['data-test'] ?? ''))
    ).length;
    page.unmount();
    return n;
  };
  const ownerNew = await list('owner');
  const viewerNew = await list('viewer');
  t.ok(ownerNew > 0, `the owner: New (${ownerNew})`);
  t.equal(viewerNew, 0, 'a viewer: no New');

  // A document: no Print for a viewer.
  const doc = async (who: 'owner' | 'viewer') => {
    as(who);
    const page = await mountPage(path.join(pages, 'DocumentPage.vue'), {
      route: '/doc/SalesInvoice/SINV-1001',
      props: { schemaName: 'SalesInvoice', name: 'SINV-1001' },
      mocks: mocks({
        view: async () =>
          JSON.parse(
            fs.readFileSync(
              path.join(
                __dirname,
                'fixtures/view/document-SalesInvoice-SINV-1001.json'
              ),
              'utf8'
            )
          ),
      }),
    });
    await waitFor(() => flat(page.root).includes('SINV-1001'));
    const n = page.byTest('print').length;
    page.unmount();
    return n;
  };
  t.deepEqual(
    [await doc('owner'), await doc('viewer')],
    [1, 0],
    'Print for the owner, none for a viewer'
  );

  // The shell: the banner, in the viewer's name.
  as('viewer', 'en', 'Sample Viewer');
  const app = await mountPage(path.join(src, 'App.vue'), {
    route: '/approvals',
    mocks: mocks(
      {
        session: async () => ({ company: null, role: 'viewer' }),
        companies: async () => ({ companies: [] }),
        companyView: async () => ({}),
        view: async () => ({}),
        waitingCount: async () => ({ waiting: 0 }),
        onApprovalsChanged: () => () => undefined,
        inbox: async () => ({ approvals: [], batches: [] }),
      },
      VIEWER_TOKEN
    ),
  });
  t.equal(
    app.text('viewer-banner'),
    fill(en['viewer.banner'], { name: 'Sample Viewer' }),
    'Signed in as Sample Viewer, viewer: …'
  );
  app.unmount();
  as('owner');
  const ownerApp = await mountPage(path.join(src, 'App.vue'), {
    route: '/approvals',
    mocks: mocks({
      session: async () => ({ company: null, role: 'approver' }),
      companies: async () => ({ companies: [] }),
      companyView: async () => ({}),
      view: async () => ({}),
      waitingCount: async () => ({ waiting: 0 }),
      onApprovalsChanged: () => () => undefined,
      inbox: async () => ({ approvals: [], batches: [] }),
    }),
  });
  t.equal(ownerApp.byTest('viewer-banner').length, 0, 'none for the owner');
  ownerApp.unmount();
  t.end();
});

test('#95: the menu offers a viewer only what it reads', async (t) => {
  const hrefsAs = async (who: 'owner' | 'approver' | 'viewer') => {
    as(who);
    const nav = await mountPage(path.join(parts, 'NavBar.vue'), {
      route: who === 'viewer' ? '/approvals' : '/',
      mocks: mocks({ waitingCount: async () => ({ waiting: 0 }) }),
    });
    const seen = new Set<string>();
    const hrefsIn = (root: Parameters<typeof allNodes>[0]) =>
      allNodes(root)
        .filter((n) => n.tag === 'a')
        .map((n) => String(n.props.href));
    for (const h of hrefsIn(nav.root)) seen.add(h);
    for (const top of [...seen]) {
      await nav.push(top);
      for (const h of hrefsIn(nav.root)) seen.add(h);
    }
    // G3 S6: Reports and Lists list their pages on a page of their own.
    for (const [to, section] of [
      ['/reports', 'nav.reports'],
      ['/lists', 'nav.lists'],
    ]) {
      if (!seen.has(to)) continue;
      const page = await mountPage(path.join(parts, 'SectionPage.vue'), {
        route: to,
        props: { section },
        mocks: mocks({ waitingCount: async () => ({ waiting: 0 }) }),
      });
      for (const h of hrefsIn(page.root)) seen.add(h);
      page.unmount();
    }
    const names = [...seen].map((h) =>
      String(nav.router.resolve(h).name ?? '')
    );
    nav.unmount();
    return names;
  };
  const viewer = await hrefsAs('viewer');
  t.ok(viewer.includes('list'), 'the approvals list');
  t.ok(
    viewer.includes('reports') && viewer.includes('trial-balance'),
    'Reports, and the statements on its page'
  );
  // Issue 247: and Settings (This device), every sign-in's.
  t.deepEqual(
    viewer.filter((n) => !VIEWER_PAGES.has(n) && !EVERY_SIGNIN_PAGES.has(n)),
    [],
    'nothing a viewer doesn’t read (no Home, new, till)'
  );
  t.ok(viewer.includes('settings'), 'a viewer: Settings (This device)');
  const named = await hrefsAs('approver');
  t.deepEqual(
    named.filter((n) => OWNER_PAGES.has(n) && !EVERY_SIGNIN_PAGES.has(n)),
    [],
    "a named approver: none of the owner's pages"
  );
  t.ok(named.includes('settings'), 'a named approver: Settings (This device)');
  const owner = await hrefsAs('owner');
  t.ok(owner.includes('home') && owner.includes('settings'), 'the owner: all');
  t.end();
});

test('#95: a named approver decides as a Human, under its own name', async (t) => {
  const panel = async (who: 'owner' | 'approver') => {
    as(who, 'en', who === 'owner' ? 'Sample Owner' : 'Sample Approver');
    ses().session.decider.kind = 'delegate';
    const page = await mountPage(path.join(parts, 'DecidePanel.vue'), {
      props: {
        id: 'APR-0007',
        status: 'pending',
        blockers: [],
        confirm: {
          kind: 'single',
          schemaName: 'JournalEntry',
          name: 'JV-1007',
        },
      },
      mocks: mocks({
        approvalSettings: async () => ({
          settings: { requireSecondApprover: false },
        }),
      }),
    });
    const out = {
      delegate: page.byTest('as-delegate').length,
      kind: ses().session.decider.kind,
      text: page.text('decide'),
    };
    page.unmount();
    return out;
  };
  const named = await panel('approver');
  t.deepEqual(
    [named.delegate, named.kind],
    [0, 'human'],
    'no Delegate, and a kept Delegate choice is put back to Human'
  );
  t.ok(named.text.includes('Sample Approver'), 'its own name, shown');
  const owner = await panel('owner');
  t.deepEqual([owner.delegate, owner.kind], [1, 'delegate'], 'the owner: both');
  ses().session.decider.kind = 'human';
  t.end();
});

test('#95: a rejection’s sign-in line doesn’t say approved (vi, pl; Product/UX r139 S2)', async (t) => {
  // The line names the sign-in that decided, whichever way: "Decided
  // with …". vi and pl said "approved" (Đã duyệt / Zatwierdzono), wrong
  // on a rejection.
  const said = async (
    lang: Lang,
    approverCredential: string,
    approverCredentialName?: string
  ) => {
    as('owner', lang);
    const page = await mountPage(path.join(parts, 'DecisionRecord.vue'), {
      props: {
        decision: {
          decision: 'reject',
          approverId: 'Sample Approver',
          approverKind: 'human',
          reason: 'Wrong account (synthetic)',
          decidedAt: '2026-12-07T03:00:00.000Z',
          signatureValid: true,
          approverCredential,
          ...(approverCredentialName ? { approverCredentialName } : {}),
          credentialRevokedAt: null,
        },
      },
      mocks: mocks({}),
    });
    const out = page.text('decision-credential');
    page.unmount();
    return out;
  };
  t.deepEqual(
    [
      await said('vi', 'owner'),
      await said('vi', 'CRED-0003'),
      await said('vi', 'CRED-0003', 'Sam Rivera (sample)'),
    ],
    [
      'Quyết định bằng khóa người duyệt của chủ sở hữu.',
      'Quyết định bằng khóa người duyệt riêng của họ, CRED-0003.',
      'Quyết định bằng khóa người duyệt riêng của Sam Rivera (sample), CRED-0003.',
    ],
    'vi: "Quyết định bằng khóa …", for the owner’s key, a sign-in, and a sign-in by name'
  );
  t.deepEqual(
    [
      await said('pl', 'owner'),
      await said('pl', 'CRED-0003'),
      await said('pl', 'CRED-0003', 'Sam Rivera (sample)'),
    ],
    [
      'Decyzję podjęto kluczem zatwierdzającego właściciela.',
      'Decyzję podjęto własnym kluczem zatwierdzającego, CRED-0003.',
      'Decyzję podjęto własnym kluczem zatwierdzającego: Sam Rivera (sample), CRED-0003.',
    ],
    'pl: "Decyzję podjęto … kluczem …", for the owner’s key, a sign-in, and a sign-in by name'
  );
  as('owner');
  t.end();
});

test('#95: a decision’s sign-in, and a lapse when it was revoked', async (t) => {
  as('owner');
  const en = words('en');
  const decision = (
    approverCredential: string | null,
    revoked: string | null
  ) => ({
    decision: 'approve',
    approverId: 'Sample Approver',
    approverKind: 'human',
    reason: 'Checked (synthetic)',
    decidedAt: '2026-12-07T03:00:00.000Z',
    signatureValid: true,
    approverCredential,
    credentialRevokedAt: revoked,
  });
  const record = async (c: string | null, r: string | null) => {
    const page = await mountPage(path.join(parts, 'DecisionRecord.vue'), {
      props: { decision: decision(c, r) },
      mocks: mocks({}),
    });
    const out: (string | null)[] = [
      (page.one('decision-credential')?.props['data-credential'] as
        | string
        | undefined) ?? null,
      page.text('decision-credential'),
      page.text('decision-credential-revoked'),
    ];
    page.unmount();
    return out;
  };
  t.deepEqual(
    await record('owner', null),
    ['owner', en['decision.credential.owner'], ''],
    "the owner's key"
  );
  const person = await record('CRED-0003', '2026-12-08T02:00:00.000Z');
  t.equal(person[0], 'CRED-0003');
  t.ok(
    String(person[1]).startsWith(
      fill(en['decision.credential.person'], { id: 'CRED-0003' })
    ),
    'their own sign-in, by id'
  );
  t.ok(
    /^\(sign-in revoked \d{4}-\d{2}-\d{2}\)$/.test(String(person[2])),
    `marked: ${person[2]}`
  );
  t.deepEqual(
    await record(null, null),
    [null, '', ''],
    'a server before #95 (no credential said): nothing'
  );

  const lapse = async (code: string) => {
    const page = await mountPage(path.join(parts, 'LapsedNote.vue'), {
      props: {
        lapsed: {
          at: '2026-12-08T02:00:00.000Z',
          code,
          discarded: { schemaName: 'JournalEntry', name: 'JV-1007' },
          by: null,
          message:
            "Sample Approver's sign-in was revoked by Sample Owner: left (synthetic)",
        },
      },
      mocks: mocks({}),
    });
    const out = [
      page.byTest('lapsed-revoked').length,
      page.text('lapsed-message'),
      page.byTest('lapsed-what').length,
      page.text('lapsed-title'),
    ];
    page.unmount();
    return out;
  };
  t.deepEqual(
    await lapse('APPROVER_REVOKED'),
    [
      1,
      "Sample Approver's sign-in was revoked by Sample Owner: left (synthetic)",
      0,
      en['lapsed.revokedTitle'],
    ],
    'APPROVER_REVOKED: its own title (nothing was discarded), our words and the server’s message'
  );
  const other = await lapse('DRAFT_CHANGED');
  t.deepEqual(
    [other[0], other[2], other[3]],
    [0, 1, en['lapsed.title']],
    'other lapses as before'
  );
  t.end();
});

test('#95: the refusals in words; a revoked sign-in signs out', async (t) => {
  // The real handleError, its router a stand-in that records where it
  // sends the page (as the #79 test in testApprovalUi): loaded as a module
  // of its own, the router's cache entry put back after.
  const { Module } = await import('module');
  const routerPath = require.resolve('../src/router');
  const useApiPath = require.resolve('../src/lib/useApi');
  const cachedRouter = require.cache[routerPath];
  const pushes: unknown[] = [];
  require.cache[routerPath] = {
    id: routerPath,
    filename: routerPath,
    loaded: true,
    exports: {
      router: {
        push: async (to: unknown) => {
          pushes.push(to);
        },
      },
    },
  } as unknown as NodeJS.Module;
  let real: typeof import('../src/lib/useApi');
  try {
    const m = new Module(useApiPath) as InstanceType<typeof Module> & {
      load(f: string): void;
    };
    m.filename = useApiPath;
    m.paths = (
      Module as unknown as { _nodeModulePaths(d: string): string[] }
    )._nodeModulePaths(path.dirname(useApiPath));
    m.load(useApiPath);
    real = m.exports as typeof import('../src/lib/useApi');
  } finally {
    if (cachedRouter) require.cache[routerPath] = cachedRouter;
    else delete require.cache[routerPath];
  }
  const en = words('en');
  as('owner', 'en', 'Somebody');
  const mismatch = real.handleError(
    new ApiError(403, 'APPROVER_NAME_MISMATCH', 'x', {
      ownerApproverName: 'Sample Owner',
    })
  );
  t.equal(
    mismatch,
    `${fill(en['credentials.refused.nameMismatch'], {
      name: 'Sample Owner',
      given: 'Somebody',
    })}`,
    'the name the key decides as, and the name given (ui r140: no code after the words)'
  );
  for (const [code, key] of [
    ['VIEWER_NOT_ALLOWED', 'credentials.refused.viewerNotAllowed'],
    ['OWNER_ONLY', 'credentials.refused.ownerOnly'],
    ['READ_NOT_RECORDED', 'credentials.refused.readNotRecorded'],
  ]) {
    t.equal(
      real.handleError(
        new ApiError(code === 'READ_NOT_RECORDED' ? 503 : 403, code, 'x')
      ),
      en[key],
      code
    );
  }
  t.equal(ses().session.token, OWNER_TOKEN, 'still signed in');
  for (const code of ['approver_token_invalid', 'VIEWER_TOKEN_INVALID']) {
    as(code.startsWith('v') ? 'viewer' : 'approver');
    pushes.length = 0;
    const said = real.handleError(new ApiError(401, code, 'x'));
    t.deepEqual(
      [said, ses().session.token, ses().session.notice, pushes],
      [
        en[credentialRefusalKey(code)!],
        null,
        en[credentialRefusalKey(code)!],
        [{ name: 'signin' }],
      ],
      `${code}: signed out, back to the sign-in with its words`
    );
  }
  // Issue 414: a wrong password is no refused key. Nobody is told that one
  // was refused, also not who just signed out while a read was under way.
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    as('owner', lang);
    ses().signOut();
    const said = real.handleError(
      new ApiError(401, 'SIGN_IN_REFUSED', 'words of the server')
    );
    t.deepEqual(
      [said, ses().session.notice],
      [words(lang)['signin.password.refused'], ''],
      `${lang}: a wrong name or password, in words, and no notice`
    );
    for (const code of ['OWNER_SIGN_IN_ENDED', 'UNAUTHORIZED']) {
      real.handleError(new ApiError(401, code, 'x'));
      t.equal(ses().session.notice, '', `${code} after signing out: nothing`);
    }
    as('owner', lang);
    real.handleError(new ApiError(401, 'OWNER_SIGN_IN_ENDED', 'x'));
    t.deepEqual(
      [ses().session.token, ses().session.notice],
      [null, words(lang)['password.refused.ended']],
      'ended while signed in: out, and told why'
    );
  }
  t.end();
});

test('#95 P2: whom the agent drafted for, in words', (t) => {
  t.deepEqual(draftedForText({ draftedBy: null, draftedFor: 'owner' }), {
    key: 'approval.draftedFor.owner',
    params: {},
  });
  t.deepEqual(draftedForText({ draftedBy: null, draftedFor: 'CRED-0003' }), {
    key: 'approval.draftedFor.person',
    params: { id: 'CRED-0003' },
  });
  t.deepEqual(draftedForText({ draftedBy: null, draftedFor: null }), {
    key: 'approval.draftedFor.unknown',
    params: {},
  });
  t.equal(
    draftedForText({ draftedBy: 'Sample Owner', draftedFor: null }),
    null,
    'a UI draft names its drafter instead'
  );
  t.equal(
    draftedForText({ draftedBy: null }),
    null,
    'an older server: nothing'
  );
  const list = [
    cred('CRED-0003', 'approver', 'Sample Approver', '2026-12-03T01:00:00Z'),
    cred('CRED-0005', 'viewer', 'Sample Viewer', '2026-12-01T01:00:00Z'),
    cred('CRED-0006', 'approver', 'Sample Gone', '2026-12-01T01:00:00Z', {
      at: '2026-12-02T01:00:00Z',
      reason: 'Left (synthetic)',
    }),
  ];
  t.deepEqual(
    draftsForChoices(list),
    ['owner', 'CRED-0003'],
    'the owner and live named approvers: no viewer, no revoked one'
  );
  t.equal(
    draftsForUnsaid({ requireSecondApprover: true, agentDraftsFor: null }),
    true
  );
  t.equal(
    draftsForUnsaid({ requireSecondApprover: true, agentDraftsFor: 'owner' }),
    false
  );
  t.equal(
    draftsForUnsaid({ requireSecondApprover: false, agentDraftsFor: null }),
    false
  );
  t.equal(
    draftsForUnsaid({ requireSecondApprover: true }),
    false,
    'an older server (no setting): no warning'
  );
  t.end();
});

test('#95 P2: an agent’s request says whom it was drafted for', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const seen = async (
      extra: Record<string, unknown>,
      page_ = 'ApprovalDetail'
    ) => {
      as('owner', lang, 'Sample Owner');
      // An agent's request: no drafter in the UI (the gallery sample names one).
      const approval = { ...WAITING_JOURNAL, draftedBy: null, ...extra };
      const page = await mountPage(path.join(pages, `${page_}.vue`), {
        route: '/a/APR-0007',
        props: { id: 'APR-0007' },
        mocks: mocks({
          getApproval: async () => ({ approval }),
          approvalSettings: async () => ({
            settings: { requireSecondApprover: false },
          }),
          view: async () => ({}),
        }),
      });
      await waitFor(() => flat(page.root).includes('JV-1007'));
      const n = page.one('drafted-for');
      const out = n ? [n.props['data-for'], flat(n)] : null;
      page.unmount();
      return out;
    };
    t.deepEqual(
      await seen({ draftedFor: 'owner' }),
      ['owner', m['approval.draftedFor.owner']],
      `${lang}: for the owner`
    );
    t.deepEqual(
      await seen({ draftedFor: 'CRED-0003' }),
      ['CRED-0003', fill(m['approval.draftedFor.person'], { id: 'CRED-0003' })],
      `${lang}: for a named approver, by id`
    );
    t.deepEqual(
      await seen({ draftedFor: null }),
      ['', m['approval.draftedFor.unknown']],
      `${lang}: not said`
    );
    if (lang === 'en') {
      t.equal(
        await seen({ draftedBy: 'Sample Owner', draftedFor: null }),
        null,
        'a UI draft: its drafter, not this line'
      );
      const older: Record<string, unknown> = {
        ...WAITING_JOURNAL,
        draftedBy: null,
      };
      delete older.draftedFor;
      as('owner');
      const page = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
        route: '/a/APR-0007',
        props: { id: 'APR-0007' },
        mocks: mocks({
          getApproval: async () => ({ approval: older }),
          approvalSettings: async () => ({
            settings: { requireSecondApprover: false },
          }),
          view: async () => ({}),
        }),
      });
      await waitFor(() => flat(page.root).includes('JV-1007'));
      t.ok(flat(page.root).includes('JV-1007'), 'the older request shows');
      t.equal(
        page.byTest('drafted-for').length,
        0,
        'an older server: nothing said'
      );
      page.unmount();
    }
  }
  t.end();
});

// #95 P2's batch line: rendered in testCredentialsFollowups (r139: a
// render pin, not a source pin).

test('#95 P2 (task set3): Sign-ins says whom the agent drafts for, warns when unsaid, and links to its row in Settings', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    as('owner', lang, 'Sample Owner');
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'Credentials.vue'), {
      route: '/settings/sign-ins',
      mocks: mocks(credentialsApi({ requireSecond: true, draftsFor: null })),
    });
    try {
      for (
        let i = 0;
        i < 40 && !page.byTest('credentials-drafts-for-is').length;
        i++
      )
        await settle(2);
      t.equal(
        page.text('credentials-drafts-for-warn'),
        m['credentials.draftsFor.warn'],
        `${lang}: a second approver required, the agent's person unsaid: warned`
      );
      t.equal(
        page.text('credentials-drafts-for-is'),
        m['credentials.draftsFor.unset'],
        `${lang}: not said`
      );
      // task a5l: the row's Open, with today's link words.
      const open = page
        .where('data-row', 'drafts-for')
        .flatMap((r) => allNodes(r))
        .find((n) => n.props['data-test'] === 'setting-open');
      t.deepEqual(
        [open?.props.href, textOf(open!).trim()],
        ['/settings?focus=drafts-for', m['credentials.draftsFor.movedLink']],
        `${lang}: set in Settings: the link opens its row`
      );
      t.deepEqual(
        [
          page.byTest('credentials-drafts-for-edit').length,
          page.byTest('credentials-drafts-for-form').length,
        ],
        [0, 0],
        `${lang}: no form here any more`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#95 P2 (task set3): Settings, Approvals: whom the agent drafts for is a change row, the same call', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    as('owner', lang, 'Sample Owner');
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'Settings.vue'), {
      route: '/settings?focus=drafts-for',
      mocks: mocks({
        ...credentialsApi({ requireSecond: true, draftsFor: null }),
        approverActions: async () => ({ actions: [] }),
      }),
    });
    const row = () => page.where('data-row', 'drafts-for')[0];
    const inRow = (id: string) =>
      row() ? allNodes(row()).filter((n) => n.props['data-test'] === id) : [];
    try {
      await waitFor(() => !!row() && rowOpen(page, 'drafts-for'));
      t.ok(
        allNodes(page.where('data-group', 'approvals')[0]).includes(row()),
        `${lang}: in the Approvals group`
      );
      t.ok(rowOpen(page, 'drafts-for'), `${lang}: ?focus=drafts-for opens it`);
      t.equal(
        flat(inRow('drafts-for-warn')[0]),
        m['credentials.draftsFor.warn'],
        `${lang}: warned in the row`
      );
      const choices = page
        .byTest('drafts-for-choice')
        .map((n) => n.props.value);
      t.deepEqual(
        choices,
        ['owner', 'CRED-0003', ''],
        `${lang}: the owner, the one live approver (no viewer, no revoked), not said`
      );
      t.ok(
        flat(page.where('id', 'drafts-for-edit')[0]).includes(
          'Sample Approver (CRED-0003)'
        ),
        `${lang}: the approver by name and id`
      );
      const pick = (v: string) => {
        const n = page
          .byTest('drafts-for-choice')
          .find((x) => x.props.value === v);
        const h = n?.props['onUpdate:modelValue'] ?? n?.props.onChange;
        for (const f of Array.isArray(h) ? h : [h])
          if (typeof f === 'function')
            (f as (x: unknown) => unknown)(
              n?.props['onUpdate:modelValue']
                ? v
                : { target: { value: v, checked: true } }
            );
      };
      // No reason: nothing sent, the row stays open.
      pick('CRED-0003');
      await settle();
      await saveRow(page, 'drafts-for');
      t.deepEqual(
        [
          calls.filter((c) => c.what === 'setApprovalSettings').length,
          rowOpen(page, 'drafts-for'),
        ],
        [0, true],
        `${lang}: no reason, nothing sent`
      );
      fillRowReason(
        page,
        'drafts-for',
        'Sample Approver runs the agent (synthetic)'
      );
      await saveRow(page, 'drafts-for');
      await settle(6);
      const set = calls.find((c) => c.what === 'setApprovalSettings');
      t.deepEqual(
        set && [
          set.args[1].agentDraftsFor,
          set.args[1].reason,
          'ownerApproverName' in set.args[1],
        ],
        ['CRED-0003', 'Sample Approver runs the agent (synthetic)', false],
        `${lang}: sent as agentDraftsFor, with the reason, nothing else set`
      );
      t.equal(
        flat(inRow('setting-value')[0]),
        fill(m['credentials.draftsFor.is'], {
          who: 'Sample Approver (CRED-0003)',
        }),
        `${lang}: now said`
      );
      t.equal(inRow('drafts-for-warn').length, 0, `${lang}: the warning goes`);
      t.equal(
        flat(inRow('setting-saved')[0]),
        fill(m['credentials.draftsFor.saved'], {
          who: 'Sample Approver (CRED-0003)',
        }),
        `${lang}: Saved, in the row`
      );
      // Back to not said: null, not ''.
      calls.length = 0;
      await openRow(page, 'drafts-for');
      pick('');
      fillRowReason(page, 'drafts-for', 'Not known any more (synthetic)');
      await saveRow(page, 'drafts-for');
      await settle(6);
      const cleared = calls.find((c) => c.what === 'setApprovalSettings');
      t.equal(
        cleared?.args[1].agentDraftsFor,
        null,
        `${lang}: not said is null`
      );
      t.equal(
        flat(inRow('setting-saved')[0]),
        m['credentials.draftsFor.cleared'],
        `${lang}: cleared, said`
      );
      t.equal(inRow('drafts-for-warn').length, 1, `${lang}: warned again`);
      // The owner, said inside the sentence.
      await openRow(page, 'drafts-for');
      pick('owner');
      fillRowReason(page, 'drafts-for', 'The owner runs the agent (synthetic)');
      await saveRow(page, 'drafts-for');
      await settle(6);
      t.equal(
        flat(inRow('setting-value')[0]),
        fill(m['credentials.draftsFor.is'], {
          who: m['credentials.draftsFor.ownerInline'],
        }),
        `${lang}: for the owner`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#95 P2: a revoked approver still said: named, and marked', async (t) => {
  // A revoked approver still said: named, and marked. Lead's LA fix: the
  // time is the company's zone (#84), set here, so the pin holds on any
  // machine; a zone west of UTC puts 01:00Z on the day before.
  for (const [zone, said] of [
    ['America/Los_Angeles', '2026-12-01 17:00 (Los Angeles)'],
    ['Asia/Ho_Chi_Minh', '2026-12-02 08:00 (Ho Chi Minh)'],
    ['Pacific/Kiritimati', '2026-12-02 15:00 (Kiritimati)'],
    ['UTC', '2026-12-02 01:00 (UTC)'],
  ] as const) {
    as('owner');
    ses().session.company = {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'USD',
      timeZone: zone,
      timeZoneSource: 'set',
    };
    const gone = await mountPage(path.join(pages, 'Credentials.vue'), {
      route: '/settings/sign-ins',
      mocks: mocks(credentialsApi({ draftsFor: 'CRED-0005' })),
    });
    try {
      for (
        let i = 0;
        i < 40 && !gone.byTest('credentials-drafts-for-is').length;
        i++
      )
        await settle(2);
      t.equal(
        gone.text('credentials-drafts-for-is'),
        `Your agent drafts for Sample Viewer (CRED-0005). That sign-in was revoked ${said}: choose again.`,
        `a revoked one still said, in the company's zone (${zone})`
      );
      t.equal(
        gone.byTest('credentials-drafts-for-warn').length,
        0,
        `no second approver: no warning (${zone})`
      );
    } finally {
      gone.unmount();
      ses().session.company = null;
    }
  }
  // An older server: no card.
  const older = await mountPage(path.join(pages, 'Credentials.vue'), {
    route: '/settings/sign-ins',
    mocks: mocks(credentialsApi({ requireSecond: true, draftsFor: 'absent' })),
  });
  await waitFor(() => older.byTest('credentials-owner-name').length > 0);
  t.ok(older.byTest('credentials-owner-name').length, 'the page shows');
  t.equal(
    older.byTest('credentials-drafts-for').length,
    0,
    'an older server: no card, no warning'
  );
  older.unmount();
  t.end();
});

test('#95: teardown', (t) => {
  if (shared && saved) {
    const { decider, ...rest } = saved as Any;
    Object.assign(shared.session, rest);
    Object.assign(shared.session.decider, decider);
  }
  if (addedNavigator) delete (globalThis as Any).navigator;
  if (addedWindow) delete (globalThis as Any).window;
  // ui r139 (verifier-2's r93 note): the pages compiled here bound the
  // real modules this file doesn't mock (lib/download…); a later spec
  // compiles its own, so the suite passes in any order.
  t.ok(forgetCompiled() > 0, 'the pages compiled here are forgotten');
  t.end();
});
