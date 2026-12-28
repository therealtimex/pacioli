/**
 * #95 follow-ups (lead ui r139, Product/UX's look at r138:
 * team/ui-dev/productux-r138-95.md), rendered with the server mocked, on
 * synthetic data only (shared rule 9: every token here is zeros).
 * - S3 1: the read log in words, per view; the app's own reads (sign-in,
 *   the menu's count, the company) folded by default, the record complete.
 * - S3 2: a viewer on an approval page: Source files is a neutral line.
 * - S3 3: the till's line for a named approver names them.
 * - S3 4: the second-approver words cover the agent's draft for you.
 * - S4 1: a viewer's inbox tab reads "Waiting (n)".
 * - S4 2: a blocked route says one line.
 * - S4 3: "Drafted for" names the person on the owner's pages.
 * - S4 4: the revoke dialog names what lapses before you confirm.
 * - After 70b: a named approver's decide panel: "Deciding as <name>", no
 *   "Deciding for someone else?".
 * - BatchDetail's "drafted for" line, rendered.
 */
import path from 'path';
import fs from 'fs';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as credentials from '../src/lib/credentials';
import * as focusHeading from '../src/lib/focusHeading';
import { translateCount } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { WAITING_JOURNAL } from '../gallery/sample/inbox';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const parts = path.join(src, 'components');

/** Synthetic tokens of the server's shapes: zeros, never a real one. */
const VIEWER_TOKEN = `pacioli-viewer-${'0'.repeat(64)}`;
const APPROVER_TOKEN = `pacioli-approver-${'0'.repeat(63)}a`;
const OWNER_TOKEN = 'synthetic-owner-key';

/** The new helpers, read loosely: fail-before, they aren't there yet. */
const lib = credentials as Any;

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
function as(
  who: 'owner' | 'approver' | 'viewer',
  lang: Lang = 'en',
  name = 'Sample Person'
) {
  const s = ses();
  s.signIn(
    who === 'owner'
      ? OWNER_TOKEN
      : who === 'viewer'
      ? VIEWER_TOKEN
      : APPROVER_TOKEN,
    name,
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0003'
  );
  Object.assign(s.session, { lang, companyView: null });
  s.session.decider.kind = 'human';
}

const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function mocks(api: Record<string, unknown>, tk = OWNER_TOKEN) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => tk, handleError },
  };
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const fill = (s: string, p: Record<string, string | number>) =>
  String(s ?? '').replace(/\{(\w+)\}/g, (_, k) => String(p[k]));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
async function until(ok: () => boolean, rounds = 40) {
  for (let i = 0; i < rounds && !ok(); i++) await settle(2);
}
/** Click the button `test` in the row of sign-in `id`. */
async function clickIn(
  page: { root: TestNode },
  id: string,
  test: string
): Promise<void> {
  // Issue 414: a viewer who is here stands above the approvers.
  const row = allNodes(page.root).find(
    (n) =>
      /^(credentials|user)-row$/.test(String(n.props['data-test'])) &&
      n.props['data-id'] === id
  );
  const b = row
    ? allNodes(row).find(
        (n) =>
          n.props['data-test'] === test && typeof n.props.onClick === 'function'
      )
    : undefined;
  if (!b) throw new Error(`no ${test} in ${id}`);
  await (b.props.onClick as (e: unknown) => unknown)({ preventDefault() {} });
  await settle(4);
}

const cred = (
  id: string,
  kind: 'approver' | 'viewer',
  fullName: string,
  revokedAt: string | null = null
) => ({
  id,
  kind,
  fullName,
  madeAt: '2026-12-01T01:00:00Z',
  madeBy: 'Sample Owner',
  revokedAt,
  revokedBy: revokedAt ? 'Sample Owner' : null,
  revokeReason: revokedAt ? 'Left (synthetic)' : null,
});
const LIST = [
  cred('APC-0003', 'approver', 'Sample Approver'),
  cred('APC-0005', 'viewer', 'Sample Viewer'),
];
/** Issue 414: what the Users page asks for beside the list above. */
const PEOPLE = {
  users: async () => ({
    isCopy: false,
    users: [
      {
        signIn: 'APC-0005',
        kind: 'viewer',
        name: 'Sample Viewer',
        madeAt: '2026-12-01T01:00:00Z',
        madeBy: 'Sample Owner',
        password: 'none',
        expiresAt: null,
        hasOldKey: true,
        makeNew: false,
        firstSignInAt: null,
        isSeen: false,
        wrongTries: 0,
        browsers: [],
        openSession: null,
      },
    ],
  }),
  cashiers: async () => ({ cashiers: [], oldUntil: '2027-01-15' }),
  agentAccess: async () => ({ company: { keyInUseAt: null } }),
};
const read = (
  i: number,
  route: string,
  p: string,
  query: Record<string, string> | null = null,
  kind?: { view: string; params: Record<string, string>; background: boolean }
) => ({
  id: `READ-${i}`,
  credential: 'APC-0005',
  credentialKind: 'viewer',
  at: '2026-12-08T03:00:00.000Z',
  route,
  path: p,
  query,
  ...(kind ? { kind } : {}),
});
/**
 * One sitting's reads, newest first, as the server records them (S3 1's
 * example): the app's own three (sign-in, the company, the menu's count),
 * then what the viewer opened, the trial balance twice in a row.
 */
function sitting(withKind: boolean) {
  const k = (
    view: string,
    params: Record<string, string>,
    background = false
  ) => (withKind ? { view, params, background } : undefined);
  const year = { from: '2026-01-01', to: '2026-12-31' };
  return [
    read(
      1,
      'approvals/:id',
      '/api/approvals/APB-0002',
      { snapshots: '1' },
      k('approvals/:id', { id: 'APB-0002', snapshots: '1' })
    ),
    read(
      2,
      'ledger',
      '/api/view/ledger',
      { account: 'Cash', ...year },
      k('ledger', { account: 'Cash', ...year })
    ),
    read(
      3,
      'document',
      '/api/view/document/SalesInvoice/SINV-1001',
      null,
      k('document', {})
    ),
    read(
      4,
      'approvals',
      '/api/approvals',
      { kind: 'all', waiting: '1', order: 'asc', limit: '50', offset: '0' },
      k('approvals', { kind: 'all', waiting: '1' })
    ),
    read(
      5,
      'approvals/:id',
      '/api/approvals/APR-0001',
      null,
      k('approvals/:id', { id: 'APR-0001' })
    ),
    read(
      6,
      'trial-balance',
      '/api/view/trial-balance',
      { ...year, format: 'plain' },
      k('trial-balance', year)
    ),
    read(
      7,
      'trial-balance',
      '/api/view/trial-balance',
      { ...year, format: 'plain' },
      k('trial-balance', year)
    ),
    read(
      8,
      'approvals',
      '/api/approvals',
      { kind: 'all', waiting: '1', limit: '0' },
      k('approvals', { kind: 'all', waiting: '1', limit: '0' }, true)
    ),
    read(9, 'company', '/api/view/company', null, k('company', {}, true)),
    read(10, 'session', '/api/session', null, k('session', {}, true)),
  ];
}
const BACKGROUND = new Set(['READ-8', 'READ-9', 'READ-10']);

for (const server of ['r94', 'before r94'] as const)
  test(`#95 r139 S3 1: the read log in words; the app’s own reads hidden (${server} server)`, async (t) => {
    const withKind = server === 'r94';
    const all = sitting(withKind);
    for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
      const m = words(lang);
      as('owner', lang, 'Sample Owner');
      const asked: Any[] = [];
      const page = await mountPage(path.join(pages, 'Credentials.vue'), {
        route: '/settings/sign-ins',
        mocks: mocks({
          ...PEOPLE,
          credentials: async () => ({ credentials: LIST }),
          approvalSettings: async () => ({
            settings: { requireSecondApprover: false, agentDraftsFor: null },
          }),
          credentialReads: async (
            _tk: string,
            id: string,
            offset: number,
            limit: number,
            background: unknown
          ) => {
            asked.push({ id, offset, limit, background });
            // A server before r94 ignores ?background and sends no kind.
            if (!withKind)
              return { credential: LIST[1], total: all.length, reads: all };
            const shown =
              background === 'hide'
                ? all.filter((r) => !BACKGROUND.has(r.id))
                : all;
            return {
              credential: LIST[1],
              total: shown.length,
              hidden: all.length - shown.length,
              reads: shown,
            };
          },
        }),
      });
      try {
        await until(() => page.byTest('credentials-row').length > 0);
        await until(() => page.byTest('user-row').length > 0);
        await clickIn(page, 'APC-0005', 'user-reads');
        await until(
          () => page.where('data-test', 'credentials-read').length > 0
        );
        const shown = () =>
          page.where('data-test', 'credentials-read-what').map((n) => flat(n));
        const range = '2026-01-01 – 2026-12-31';
        const doc = `${m['docType.SalesInvoice']} SINV-1001`;
        t.deepEqual(
          shown(),
          [
            fill(m['credentials.read.batch'], { id: 'APB-0002' }),
            `${fill(m['credentials.read.ledger'], {
              account: 'Cash',
            })}, ${range}`,
            doc,
            m['credentials.read.approvals'],
            fill(m['credentials.read.approval'], { id: 'APR-0001' }),
            `${m['nav.trialBalance']}, ${range}`,
          ],
          `${lang}: each read in words; the two trial balances one row; the app's own hidden`
        );
        t.equal(
          page.text('credentials-read-times') || '<none>',
          fill(m['credentials.read.times'] ?? '<no words>', { count: 2 }),
          `${lang}: the folded row says how many`
        );
        t.equal(
          asked[0]?.background,
          'hide',
          `${lang}: asked with background=hide`
        );
        t.equal(
          page.text('credentials-reads-total'),
          translateCount(lang, 'credentials.reads.total', 10, {}),
          `${lang}: every read recorded counted, the hidden ones too`
        );
        t.equal(
          flat(page.where('data-test', 'credentials-reads-hidden')[0]),
          `${translateCount(lang, 'credentials.reads.hidden', 3, {})} ${
            m['credentials.reads.showAll']
          }`,
          `${lang}: says three of the app's own reads are hidden, with Show all`
        );
        await page.clickWhere('data-test', 'credentials-reads-show-all');
        await settle(4);
        t.equal(
          asked[asked.length - 1]?.background,
          'show',
          `${lang}: Show all asks for all`
        );
        t.deepEqual(
          shown().slice(-3),
          [
            fill(m['credentials.read.counts'], {}),
            m['credentials.read.company'],
            m['credentials.read.session'],
          ],
          `${lang}: shown, the app's own reads in words too (the record complete)`
        );
        t.equal(
          page.where('data-test', 'credentials-read').length,
          9,
          `${lang}: all ten reads, the two trial balances one row`
        );
        t.ok(
          page
            .where('data-test', 'credentials-read-raw')
            .some((n) => flat(n).includes('/api/view/trial-balance')),
          `${lang}: the recorded address stays under the words`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });

test('#95 r139 S3 2: a viewer on an approval page: Source files, a neutral line', async (t) => {
  const en = words('en');
  const asked: string[] = [];
  const api = {
    view: async (_tk: string, p: string) => {
      asked.push(p);
      throw new ApiError(
        403,
        'VIEWER_NOT_ALLOWED',
        'A viewer sign-in only reads the books (synthetic).'
      );
    },
  };
  as('viewer', 'en', 'Sample Viewer');
  const page = await mountPage(path.join(parts, 'SourceFiles.vue'), {
    props: {
      schemaName: 'JournalEntry',
      name: 'JV-1007',
      signed: null,
      onApproval: true,
      boxed: true,
    },
    mocks: mocks(api, VIEWER_TOKEN),
  });
  try {
    await settle(4);
    t.equal(
      page.text('sources-viewer'),
      en['sources.viewer'],
      '"Source files aren’t shown to a viewer."'
    );
    t.equal(
      en['sources.viewer'],
      'Source files aren’t shown to a viewer.',
      'the words'
    );
    t.notOk(
      flat(page.root).includes('VIEWER_NOT_ALLOWED'),
      'no refusal, no red error'
    );
    t.deepEqual(asked, [], 'nothing asked of the server for a viewer');
  } finally {
    page.unmount();
  }
  t.end();
});

test('#95 r139 S3 3: the till’s line names a named approver', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    as('approver', lang, 'Sam Rivera (sample)');
    const named = await mountPage(path.join(parts, 'till/OwnerRunLine.vue'), {
      mocks: mocks({}, APPROVER_TOKEN),
    });
    t.ok(
      flat(named.root).includes(
        fill(m['till.ownerRunHelpNamed'], { name: 'Sam Rivera (sample)' })
      ) && !flat(named.root).includes(m['till.ownerRunHelp']),
      `${lang}: "signed in as Sam Rivera (sample), an approver", not "the approver key"`
    );
    // Lead (Product/UX, with #97's bold "Signed in as {name}."): the help
    // starts at what the till can do, so "signed in as" is said once. The
    // name shows twice: the lead, and "acts as {name}".
    t.equal(
      flat(named.root).split('Sam Rivera (sample)').length - 1,
      2,
      `${lang}: the name twice (the lead, and "acts as"), not three times`
    );
    named.unmount();
    as('owner', lang, 'Sample Owner');
    const owner = await mountPage(path.join(parts, 'till/OwnerRunLine.vue'), {
      mocks: mocks({}),
    });
    t.ok(
      flat(owner.root).includes(m['till.ownerRunHelp']),
      `${lang}: the owner's key, as before`
    );
    owner.unmount();
  }
  t.deepEqual(
    (['en', 'vi', 'pl'] as Lang[]).map(
      (l) => words(l)['till.ownerRunHelpNamed']
    ),
    [
      'This till can approve and post as well as sell. Anyone at this screen acts as {name}: sign out before leaving it.',
      'Quầy này ngoài bán hàng còn có thể phê duyệt và ghi sổ. Ai đứng ở màn hình này cũng thao tác dưới tên {name}: hãy đăng xuất trước khi rời quầy.',
      'Ta kasa oprócz sprzedaży może też zatwierdzać i księgować. Każdy przy tym ekranie działa jako {name}: wyloguj się przed odejściem.',
    ],
    'en, vi, pl: the named help starts at what the till can do'
  );
  t.end();
});

test('#95 r139: an approver’s sign-in is a key in vi and pl, one word app-wide (lead)', (t) => {
  // decision.credential.* say khóa / kluczem; the owner-key refusal and a
  // lapse by a revoked sign-in said mã / loginem.
  const keys = ['credentials.refused.nameMismatch', 'lapsed.revoked'];
  for (const k of keys) {
    const vi = words('vi')[k] ?? '<none>';
    const pl = words('pl')[k] ?? '<none>';
    t.ok(
      vi.includes('khóa') && !vi.split(/[\s,.:;()]+/).includes('mã'),
      `vi ${k}: khóa, not mã`
    );
    t.ok(
      pl.includes('kluczem') && !pl.includes('loginem'),
      `pl ${k}: kluczem, not loginem`
    );
  }
  t.end();
});

test('#95 r139 S3 4: the second-approver words cover the agent’s draft for you', (t) => {
  t.equal(
    words('en')['own.refused.secondApprover'],
    'This company requires a second approver: you can’t approve what you drafted, or what the agent drafted for you. Nothing was approved or posted.'
  );
  t.ok(
    /agent/i.test(words('vi')['own.refused.secondApprover']),
    'vi: names the agent'
  );
  t.ok(
    /agent/i.test(words('pl')['own.refused.secondApprover']),
    'pl: names the agent'
  );
  t.end();
});

test('#95 r139 S4 1: a viewer’s inbox tab reads "Waiting (n)"', async (t) => {
  const tab = async (who: 'owner' | 'viewer', lang: Lang) => {
    as(who, lang);
    const page = await mountPage(path.join(pages, 'ApprovalList.vue'), {
      route: '/approvals',
      mocks: mocks(
        {
          listInbox: async (_tk: string, q: Any) => ({
            count: 0,
            total: 0,
            waitingCount: 4,
            offset: 0,
            limit: q.limit,
            requests: [],
          }),
          waitingCount: async () => 4,
          view: async () => ({}),
        },
        who === 'viewer' ? VIEWER_TOKEN : OWNER_TOKEN
      ),
    });
    await until(() =>
      allNodes(page.root).some((n) =>
        /\(4\)/.test(n.kind === 'text' ? String(n.text) : '')
      )
    );
    const text = flat(page.where('data-tab', 'waiting')[0]);
    page.unmount();
    return text;
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.equal(
      await tab('viewer', lang),
      fill(m['inbox.tab.waitingAllCount'], { count: 4 }),
      `${lang}: a viewer: "Waiting (4)"`
    );
    t.equal(
      await tab('owner', lang),
      fill(m['inbox.tab.waitingCount'], { count: 4 }),
      `${lang}: the owner: "Waiting for you (4)", as before`
    );
  }
  t.equal(words('en')['inbox.tab.waitingAllCount'], 'Waiting ({count})');
  t.end();
});

test('#95 r139 S4 2: a blocked route says one line', async (t) => {
  t.equal(typeof lib.blockedNoticeFor, 'function', 'blockedNoticeFor');
  const f = lib.blockedNoticeFor ?? (() => undefined);
  t.equal(f('approver', true, 'companies'), 'route.blocked.owner');
  t.equal(f('viewer', false, 'companies'), 'route.blocked.owner');
  // Issue 247: Settings opens for everyone (This device): no line.
  t.deepEqual(
    [
      f('approver', true, 'settings'),
      f('viewer', false, 'settings'),
      f('cashier', false, 'settings'),
    ],
    [null, null, null],
    'Settings: every sign-in’s, nothing said'
  );
  t.equal(f('viewer', false, 'till'), 'route.blocked.viewer');
  t.equal(f('viewer', false, 'home'), null, 'a viewer has no Home: no line');
  t.equal(f('viewer', false, 'trial-balance'), null, 'not blocked');
  t.equal(f('approver', false, 'settings'), null, 'the owner: nothing');
  const en = words('en');
  t.equal(en['route.blocked.owner'], 'That page is for the owner.');
  // The line, page to page (lib/credentials nextBlocked, the router's).
  t.equal(typeof lib.nextBlocked, 'function', 'nextBlocked');
  const next = lib.nextBlocked ?? (() => undefined);
  t.equal(
    next('approver', true, 'companies', false, ''),
    'route.blocked.owner',
    'sent away: said'
  );
  t.equal(
    next('approver', true, 'settings', false, ''),
    '',
    'issue 247: Settings isn’t sent away: nothing said'
  );
  t.equal(
    next('approver', true, 'home', true, 'route.blocked.owner'),
    'route.blocked.owner',
    'kept on the page it was sent to'
  );
  t.equal(
    next('approver', true, 'list', false, 'route.blocked.owner'),
    '',
    'gone on the next page'
  );
  t.equal(
    next('approver', false, 'settings', false, ''),
    '',
    'the owner: never'
  );
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /session\.blocked = nextBlocked\(\s*session\.role,\s*named,\s*toName,\s*Boolean\(to\.redirectedFrom\),\s*session\.blocked\s*\);/.test(
      router
    ),
    'the router sets it on every navigation'
  );
  // The shell shows it.
  as('viewer', 'en', 'Sample Viewer');
  (ses().session as Any).blocked = 'route.blocked.owner';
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
        listInbox: async () => ({ requests: [], waitingCount: 0 }),
      },
      VIEWER_TOKEN
    ),
  });
  t.equal(app.text('route-blocked'), en['route.blocked.owner'], 'shown');
  // Issue 360: on a person's own device it lies over the page, so it closes.
  t.notOk(app.byTest('route-blocked-close').length, 'not here');
  // The link that was pressed gets the focus back.
  const link = { isConnected: true, focused: 0, focus: () => link.focused++ };
  const doc = globalThis.document as Any;
  const had = Object.getOwnPropertyDescriptor(doc, 'activeElement');
  Object.defineProperty(doc, 'activeElement', {
    ...{ value: link, configurable: true, writable: true },
  });
  Object.assign(ses().session, { device: true, blocked: 'device.notHere' });
  await settle();
  (app.one('route-blocked-close').props.onClick as Any)({});
  t.equal((ses().session as Any).blocked, '');
  t.equal(link.focused, 1, 'back to the link');
  if (had) Object.defineProperty(doc, 'activeElement', had);
  else delete doc.activeElement;
  (ses().session as Any).device = false;
  app.unmount();
  (ses().session as Any).blocked = '';
  t.end();
});

/**
 * An agent's request; `draftedForName` left out (undefined) is a server
 * before r94, which doesn't send the key at all (the gallery's sample,
 * r94's shape, has it: taken out here).
 */
function agentRequest(
  draftedFor: string | null,
  draftedForName?: string | null
) {
  const { draftedForName: _sent, ...base } = WAITING_JOURNAL as Any;
  void _sent;
  return {
    ...base,
    draftedBy: null,
    draftedFor,
    ...(draftedForName !== undefined ? { draftedForName } : {}),
  };
}
async function draftedForOn(
  who: 'owner' | 'viewer' | 'approver',
  draftedFor: string | null,
  lang: Lang = 'en',
  draftedForName?: string | null
) {
  as(who, lang, 'Sample Person');
  const asked: string[] = [];
  const page = await mountPage(path.join(pages, 'ApprovalDetail.vue'), {
    route: '/a/APR-0007',
    props: { id: 'APR-0007' },
    mocks: mocks(
      {
        getApproval: async () => ({
          approval: agentRequest(draftedFor, draftedForName),
        }),
        approvalSettings: async () => ({
          settings: { requireSecondApprover: false },
        }),
        credentials: async () => {
          asked.push('credentials');
          return { credentials: LIST };
        },
        listInbox: async () => ({ requests: [], waitingCount: 0 }),
        view: async () => ({}),
      },
      who === 'viewer'
        ? VIEWER_TOKEN
        : who === 'approver'
        ? APPROVER_TOKEN
        : OWNER_TOKEN
    ),
  });
  await until(() => page.byTest('drafted-for').length > 0);
  await settle(4);
  const out = { text: page.text('drafted-for'), asked: [...asked] };
  page.unmount();
  return out;
}

test('#95 r139 S4 3: "Drafted for" names the person', async (t) => {
  const en = words('en');
  t.equal(
    en['approval.draftedFor.named'],
    'Drafted by the agent for {name} ({id}), as the owner set it.'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const named = fill(m['approval.draftedFor.named'], {
      name: 'Sam Rivera (sample)',
      id: 'APC-0003',
    });
    // r94's server sends the name (core-dev's contract A): anyone sees it.
    for (const who of ['owner', 'viewer', 'approver'] as const)
      t.deepEqual(
        await draftedForOn(who, 'APC-0003', lang, 'Sam Rivera (sample)'),
        { text: named, asked: [] },
        `${lang}, ${who}: the server's name, nothing looked up`
      );
    // A server before r94: the owner's pages look it up.
    t.deepEqual(
      await draftedForOn('owner', 'APC-0003', lang),
      {
        text: fill(m['approval.draftedFor.named'], {
          name: 'Sample Approver',
          id: 'APC-0003',
        }),
        asked: ['credentials'],
      },
      `${lang}: before r94, the owner: looked up on Sign-ins`
    );
  }
  t.deepEqual(
    await draftedForOn('viewer', 'APC-0003'),
    {
      text: fill(en['approval.draftedFor.person'], { id: 'APC-0003' }),
      asked: [],
    },
    'before r94, a viewer: the id; the owner’s list isn’t asked'
  );
  t.deepEqual(
    (await draftedForOn('approver', 'APC-0003')).asked,
    [],
    'before r94, a named approver: not asked either'
  );
  t.deepEqual(
    await draftedForOn('owner', 'owner', 'en', null),
    { text: en['approval.draftedFor.owner'], asked: [] },
    'for the owner: nothing to look up'
  );
  t.end();
});

const decidedRow = (
  id: string,
  approverCredential: string,
  status = 'approved'
) => ({
  id,
  kind: id.startsWith('APB') ? 'batch' : 'approval',
  status: 'approved',
  effectiveStatus: status,
  decision: {
    decision: 'approve',
    approverId: 'x',
    approverKind: 'human',
    approverCredential,
  },
});
function revokeApi(o: { open?: string[]; rows?: Record<string, Any[]> }) {
  const asked: Any[] = [];
  const list = LIST.map((c) =>
    o.open && c.kind === 'approver' ? { ...c, openApprovals: o.open } : c
  );
  const api = {
    ...PEOPLE,
    credentials: async () => ({ credentials: list }),
    approvalSettings: async () => ({
      settings: { requireSecondApprover: false, agentDraftsFor: null },
    }),
    listInbox: async (_tk: string, q: Any) => {
      asked.push(q);
      const rows = o.rows?.[q.status] ?? [];
      return {
        count: rows.length,
        total: rows.length,
        waitingCount: 0,
        offset: 0,
        limit: q.limit,
        requests: rows,
      };
    },
  };
  return { api, asked };
}
async function revokeDialog(
  api: Record<string, unknown>,
  id: string,
  lang: Lang = 'en'
) {
  as('owner', lang, 'Sample Owner');
  const page = await mountPage(path.join(pages, 'Credentials.vue'), {
    route: '/settings/sign-ins',
    mocks: mocks(api),
  });
  await until(() => page.byTest('credentials-row').length > 0);
  await until(() => page.byTest('user-row').length > 0);
  const isViewer = id === 'APC-0005';
  await clickIn(page, id, isViewer ? 'user-remove' : 'credentials-revoke');
  await until(
    () => page.where('data-test', 'credentials-revoke-lapses').length > 0,
    10
  );
  const out = {
    asked: isViewer
      ? page.byTest('users-asked').length
      : page.byTest('credentials-revoke-confirm').length,
    lapses: flat(page.where('data-test', 'credentials-revoke-lapses')[0]),
    lookup: page.where('data-test', 'credentials-revoke-lapses-lookup').length,
  };
  page.unmount();
  return out;
}

test('#95 r139 S4 4: the revoke dialog names what lapses before you confirm', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const said = translateCount(lang, 'credentials.revokeLapses', 2, {
      name: 'Sample Approver',
      ids: 'APB-0002, APR-0007',
    });
    // r94's server lists them (ui-dev's answer E).
    const server = revokeApi({ open: ['APB-0002', 'APR-0007'] });
    t.deepEqual(
      await revokeDialog(server.api, 'APC-0003', lang),
      { asked: 1, lapses: said, lookup: 0 },
      `${lang}: the server's list, before confirming`
    );
    t.equal(server.asked.length, 0, `${lang}: nothing else asked`);
    // Before r94: looked up in the inbox, and said so.
    const look = revokeApi({
      rows: {
        approved: [
          decidedRow('APR-0007', 'APC-0003'),
          decidedRow('APR-0009', 'APC-0009'),
        ],
        'partly-posted': [decidedRow('APB-0002', 'APC-0003', 'partly-posted')],
      },
    });
    t.deepEqual(
      await revokeDialog(look.api, 'APC-0003', lang),
      { asked: 1, lapses: said, lookup: 1 },
      `${lang}: before r94, Sample Approver's two, looked up (said so)`
    );
    t.deepEqual(
      look.asked.map((q) => [q.status, q.waiting]).sort(),
      [
        ['approved', false],
        ['partly-posted', false],
        ['stale', false],
        ['unverifiable', false],
      ],
      `${lang}: the decided rows that can still post`
    );
    void m;
  }
  const none = revokeApi({ open: [] });
  t.equal(
    (await revokeDialog(none.api, 'APC-0003')).lapses || '<none>',
    fill(words('en')['credentials.revokeLapsesNone'] ?? '<no words>', {
      name: 'Sample Approver',
    }),
    'nothing open: says so'
  );
  const viewer = revokeApi({ rows: {} });
  t.deepEqual(
    await revokeDialog(viewer.api, 'APC-0005'),
    { asked: 1, lapses: '', lookup: 0 },
    'a viewer’s sign-in: nothing lapses, no line'
  );
  t.equal(viewer.asked.length, 0, 'a viewer: nothing asked');
  t.end();
});

test('#95 r139: a named approver’s decide panel: "Deciding as <name>", no "for someone else"', async (t) => {
  const panel = async (who: 'owner' | 'approver') => {
    as(who, 'en', who === 'owner' ? 'Sample Owner' : 'Sam Rivera (sample)');
    const page = await mountPage(path.join(parts, 'DecidePanel.vue'), {
      props: {
        id: 'APR-0007',
        status: 'pending',
        blockers: [],
        draftedBy: null,
        confirm: {
          kind: 'single',
          schemaName: 'JournalEntry',
          name: 'JV-1007',
          content: {},
        },
      },
      mocks: mocks(
        { decide: async () => ({}) },
        who === 'owner' ? OWNER_TOKEN : APPROVER_TOKEN
      ),
    });
    await settle(4);
    const out = {
      as: page.text('deciding-as'),
      other: page.byTest('deciding-for-other').length,
      delegate: page.byTest('as-delegate').length,
    };
    page.unmount();
    return out;
  };
  const en = words('en');
  t.deepEqual(
    await panel('approver'),
    {
      as: fill(en['decide.decidingAs'], { name: 'Sam Rivera (sample)' }),
      other: 0,
      delegate: 0,
    },
    '"Deciding as Sam Rivera (sample)", and no way to a Delegate'
  );
  const owner = await panel('owner');
  t.equal(owner.other, 1, 'the owner: "Deciding for someone else?" stays');
  t.end();
});

test('#95 r139: BatchDetail’s "drafted for" line, rendered', async (t) => {
  as('owner', 'en', 'Sample Owner');
  const en = words('en');
  const batch = {
    id: 'APB-0201',
    kind: 'batch',
    action: 'submit',
    status: 'pending',
    effectiveStatus: 'pending',
    batchHash: 'b'.repeat(64),
    integrity: { ok: true },
    documents: 0,
    posted: 0,
    summary: {
      bySchema: {},
      dateRange: { from: '2026-06-02', to: '2026-06-03' },
      accounts: [],
      totals: { debit: '0.00', credit: '0.00' },
      balanced: true,
      unbalanced: [],
      partial: [],
    },
    requestedBy: 'sample-agent',
    requestReason: 'June (sample)',
    requestedAt: '2026-06-03T02:00:00.000Z',
    draftedBy: null,
    draftedFor: 'owner' as string,
    draftedForName: null as string | null,
    selfApproved: false,
    decision: null,
    lapsed: null,
    submitRefusals: [],
    notCurrent: [],
    items: [],
  };
  const forPerson = {
    ...batch,
    draftedFor: 'APC-0003',
    draftedForName: 'Sam Rivera (sample)',
  };
  const open = (b: typeof batch) =>
    mountPage(path.join(pages, 'BatchDetail.vue'), {
      route: '/a/APB-0201',
      props: { id: 'APB-0201' },
      mocks: mocks({
        getBatch: async () => ({ batch: b }),
        getBatchItems: async () => ({ batch: b }),
        approvalSettings: async () => ({
          settings: { requireSecondApprover: false },
        }),
        listInbox: async () => ({ requests: [], waitingCount: 0 }),
        view: async () => ({ rows: [], actions: [] }),
      }),
    });
  const named = await open(forPerson);
  try {
    await until(() => named.byTest('drafted-for').length > 0);
    t.deepEqual(
      [named.one('drafted-for')?.props['data-for'], named.text('drafted-for')],
      [
        'APC-0003',
        fill(en['approval.draftedFor.named'], {
          name: 'Sam Rivera (sample)',
          id: 'APC-0003',
        }),
      ],
      'for a named approver: by name and id'
    );
  } finally {
    named.unmount();
  }
  const page = await mountPage(path.join(pages, 'BatchDetail.vue'), {
    route: '/a/APB-0201',
    props: { id: 'APB-0201' },
    mocks: mocks({
      getBatch: async () => ({ batch }),
      getBatchItems: async () => ({ batch }),
      approvalSettings: async () => ({
        settings: { requireSecondApprover: false },
      }),
      listInbox: async () => ({ requests: [], waitingCount: 0 }),
      view: async () => ({ rows: [], actions: [] }),
    }),
  });
  try {
    await until(() => page.byTest('review-summary').length > 0);
    const line = page.one('drafted-for');
    t.deepEqual(
      [line?.props['data-for'], page.text('drafted-for')],
      ['owner', en['approval.draftedFor.owner']],
      'the batch: "Drafted by the agent for the owner (as the owner set it)."'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('#95 r139 (contract A): a decision’s sign-in by name', async (t) => {
  const record = async (lang: Lang, name: string | null | undefined) => {
    as('owner', lang, 'Sample Owner');
    const page = await mountPage(path.join(parts, 'DecisionRecord.vue'), {
      props: {
        decision: {
          decision: 'approve',
          approverId: 'Sam Rivera (sample)',
          approverKind: 'human',
          reason: 'Checked (synthetic)',
          decidedAt: '2026-12-07T03:00:00.000Z',
          signatureValid: true,
          approverCredential: 'APC-0003',
          ...(name !== undefined ? { approverCredentialName: name } : {}),
          credentialRevokedAt: null,
        },
      },
      mocks: mocks({}),
    });
    const out = page.text('decision-credential');
    page.unmount();
    return out;
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.equal(
      await record(lang, 'Sam Rivera (sample)'),
      fill(m['decision.credential.named'] ?? '<no words>', {
        name: 'Sam Rivera (sample)',
        id: 'APC-0003',
      }),
      `${lang}: the name on the sign-in, then its id`
    );
    t.equal(
      await record(lang, undefined),
      fill(m['decision.credential.person'], { id: 'APC-0003' }),
      `${lang}: an older server: the id, as before`
    );
  }
  t.equal(
    words('en')['decision.credential.named'],
    'Decided with {name}’s own approver sign-in, {id}.'
  );
  t.end();
});

test('#95 r139: teardown', (t) => {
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
