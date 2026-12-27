/**
 * Issue 398 on the pages: cashiers whose sign-in the owner's key hasn't
 * signed, on Home and on the Users page; "Make a new one", which ends the old in the
 * same step; and what the approver of a till session reads about the sign-in
 * it was opened with. The server is mocked, every name and token made up.
 */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import { tillReasonKey } from '../src/lib/cashiers';
import type { Cashier } from '../src/lib/cashiers';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const PASSPHRASE = 'sampl-epass-phras-eonly-shown';
const g = globalThis as Any;
const hadWindow = 'window' in g;
const hadNavigator = typeof navigator !== 'undefined';
if (!hadNavigator)
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });
if (!hadWindow)
  g.window = {
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
const ses = () =>
  require('../src/lib/session') as typeof import('../src/lib/session');
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

const cashier = (n: number, fullName: string, more: Any = {}): Cashier => ({
  id: `CSH-0000000${n}`,
  fullName,
  madeAt: `2026-11-0${n}T03:00:00.000Z`,
  madeBy: 'Sample Owner',
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  ...more,
});
const ANN = cashier(1, 'Sample Ann', {
  makeNew: 'none',
  openSession: 'TS-0004',
});
const BO = cashier(2, 'Sample Bo');
const CY = cashier(3, 'Sample Cy', { makeNew: 'changed' });
const oldUntil = '2027-01-15';

function asOwner(lang: Lang = 'en') {
  ses().signIn('made-up-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(ses().session, { lang, companyView: null });
}
const mount = (
  file: string,
  more: Any = {},
  calls: [string, Any][] = [],
  cashiers = [ANN, BO, CY]
) =>
  mountPage(path.join(src, file), {
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          cashiers: async () => ({ cashiers, oldUntil }),
          agentAccess: async () => ({ company: { keyInUseAt: 'x' } }),
          users: async () => ({
            isCopy: false,
            users: cashiers.map((c) => ({
              signIn: c.id,
              kind: 'cashier',
              name: c.fullName,
              madeAt: c.madeAt,
              madeBy: c.madeBy,
              password: 'none',
              expiresAt: null,
              hasOldKey: true,
              makeNew: !!c.makeNew,
              firstSignInAt: null,
              isSeen: false,
              wrongTries: 0,
              browsers: [],
              openSession: c.openSession ?? null,
            })),
          }),
          newUser: async (_: string, body: Any) => {
            calls.push(['make', body]);
            return {
              signIn: 'CSH-9',
              kind: body.kind,
              name: body.fullName,
              passphrase: PASSPHRASE,
              expiresAt: '2026-12-29T02:00:00.000Z',
            };
          },
          userAct: async (_: string, id: string, act: string, body: Any) => {
            calls.push([act, [id, body.reason]]);
            return {};
          },
        },
        token: () => 'made-up-key',
        handleError: (e: unknown) => String(e),
      },
    } as Any,
    ...more,
  });
const type = (n: TestNode | undefined, value: string) => {
  for (const key of ['onInput', 'onUpdate:modelValue'])
    for (const f of [n?.props[key]].flat())
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
};
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();

const PAGE = 'components/UsersPeople.vue';
for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`398 page: the cashiers on Users, in ${lang}`, async (t) => {
    const m = words(lang);
    const say = (k: string, p: Record<string, string> = {}) =>
      Object.entries(p).reduce((s, [a, b]) => s.split(`{${a}}`).join(b), m[k]);
    asOwner(lang);
    const calls: [string, Any][] = [];
    const page = await mount(PAGE, {}, calls);
    await settle();
    const notice = page.text('cashiers-old');
    t.ok(notice.includes(say('cashiers.old.text', { names: 'Sample Ann' })));
    t.equal(
      page.text('cashiers-changed').trim(),
      say('cashiers.old.changed', { names: 'Sample Cy' }),
      'a changed one apart'
    );
    t.notOk(notice.includes('Sample Bo'), 'nothing about a signed one');
    t.ok(notice.includes('2027'), 'the day');
    t.notOk(/\{\w+\}/.test(notice), 'every gap filled');
    t.equal(page.byTest('cashiers-open').length, 0, 'no button to this page');
    t.deepEqual(
      page.byTest('user-state').map(flat),
      [
        m['cashiers.old.none'],
        m['users.state.none'],
        m['cashiers.old.changedRow'],
      ],
      'each row says why'
    );
    t.deepEqual(page.byTest('user-changed').map(flat), [
      m['cashiers.old.changedDo'],
    ]);
    const buttons = (row: number) =>
      allNodes(page.byTest('user-row')[row])
        .map((n) => String(n.props['data-test']))
        .filter((id) =>
          /^user-(make-new|passphrase|end-old-key|remove)$/.test(id)
        );
    t.deepEqual(
      [0, 1, 2].map(buttons),
      [
        ['user-make-new', 'user-remove'],
        ['user-passphrase', 'user-remove'],
        ['user-remove', 'user-make-new'],
      ],
      'no password for one that is not signed; a changed one: first Remove'
    );

    await page.clickWhere('data-test', 'user-make-new');
    const asked = page.text('users-asked');
    t.ok(
      asked.includes(say('users.ask.make-new.title', { name: 'Sample Ann' }))
    );
    t.ok(
      asked.includes(say('users.ask.make-new.what', { name: 'Sample Ann' }))
    );
    t.equal(
      page.text('users-asked-session').trim(),
      say('cashiers.openSession', { session: 'TS-0004' }),
      'the open session is said before'
    );
    t.equal(page.byTest('users-asked-changed').length, 0);
    await page.click('users-asked-yes');
    await settle();
    t.deepEqual(
      calls.map(([what, { kind, fullName, replaces }]) => [
        what,
        kind,
        fullName,
        replaces,
      ]),
      [['make', 'cashier', 'Sample Ann', ANN.id]],
      'one request that does both'
    );
    t.equal(
      page.text('passphrase').replace(/[\s-]/g, ''),
      PASSPHRASE.replace(/-/g, ''),
      'shown once'
    );
    await page.click('passphrase-close');
    t.equal(page.byTest('passphrase').length, 0);

    calls.length = 0;
    await page.clickWhere('data-test', 'user-remove');
    t.ok(
      page
        .text('users-asked')
        .includes(say('users.ask.remove.title', { name: 'Sample Ann' }))
    );
    await page.click('users-asked-yes');
    t.deepEqual(calls, [], 'a reason first');
    type(page.where('id', 'users-reason')[0], 'unknown');
    await settle();
    await page.click('users-asked-yes');
    await settle();
    t.deepEqual(calls, [['remove', [ANN.id, 'unknown']]]);
    page.unmount();
  });

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`398 page: a session that is closed and waits, in ${lang}`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    for (const waits of [true, undefined] as const) {
      const page = await mount(PAGE, {}, [], [{ ...ANN, sessionWaits: waits }]);
      await settle();
      await page.clickWhere('data-test', 'user-make-new');
      t.equal(
        page.text('users-asked-session').trim(),
        m[waits ? 'cashiers.sessionWaits' : 'cashiers.openSession']
          .split('{session}')
          .join('TS-0004'),
        waits ? 'closed: approve and post it' : 'open: to be closed first'
      );
      page.unmount();
    }
    const refused = (openedBy: string) =>
      tillReasonKey({
        reason: 'TILL_SESSION_NOT_YOURS',
        session: 'x',
        openedBy,
      });
    t.equal(refused('yourself'), 'till.refusal.SESSION_NOT_YOURS_EARLIER');
    t.equal(refused('cashier'), 'till.refusal.SESSION_NOT_YOURS');
    for (const k of ['EARLIER', 'EARLIER_VIEW'])
      t.ok(m[`till.refusal.SESSION_NOT_YOURS_${k}`], k);
  });

test('398 page: on Home, short; and the question for a changed one', async (t) => {
  const m = words('en');
  asOwner();
  const home = await mount('components/CashiersNotice.vue', {
    props: { cashiers: [ANN, BO, CY], oldUntil, home: true },
  });
  const said = flat(home.one('cashiers-old')!);
  for (const [key, gap, value] of [
    ['cashiers.old.home', '{names}', 'Sample Ann'],
    ['cashiers.old.homeChanged', '{names}', 'Sample Cy'],
  ])
    t.ok(said.includes(m[key].replace(gap, value)), key);
  t.ok(said.includes('2027'), 'the day');
  t.notOk(said.includes('closing time'), 'the rest is on the Cashiers page');
  home.unmount();

  const page = await mount(PAGE);
  await settle();
  const forChanged = page.byTest('user-make-new')[1];
  (forChanged.props.onClick as () => void)();
  await settle();
  t.equal(
    page.text('users-asked-changed').trim(),
    m['cashiers.renewChanged'],
    'asked for the changed one: first why'
  );
  page.unmount();
});

test('398 page: nothing is said when all are signed', async (t) => {
  asOwner();
  const page = await mount('components/CashiersNotice.vue', {
    props: { cashiers: [BO], oldUntil, home: true },
  });
  t.equal(page.byTest('cashiers-old').length, 0);
  page.unmount();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`398 page: about the sign-in a session was opened with, in ${lang}`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    for (const [why, level] of [
      ['none', 'note'],
      ['earlierKey', 'note'],
      ['changed', 'attention'],
      ['unknown', 'attention'],
      ['revokedBefore', 'attention'],
    ]) {
      const page = await mount('components/OpenedWithNotice.vue', {
        props: {
          openedWith: { cashier: ANN.id, fullName: 'Sample Ann', why },
        },
      });
      const node = page.one('opened-with')!;
      const said = flat(node);
      t.equal(node.props['data-level'], level, why);
      t.ok(
        said.includes(m[`openedWith.${why}`].replace('{name}', 'Sample Ann')),
        'what is so'
      );
      t.ok(
        said.includes(
          m[level === 'note' ? 'openedWith.compare' : 'openedWith.look']
        ),
        'and what to do'
      );
      page.unmount();
    }
    const nameless = await mount('components/OpenedWithNotice.vue', {
      props: {
        openedWith: { cashier: ANN.id, fullName: null, why: 'unknown' },
      },
    });
    t.ok(nameless.text('opened-with').includes(ANN.id), 'else its id');
    nameless.unmount();
  });

const waiting = (why: string, decision: Any = null) => ({
  id: 'APB-0398',
  kind: 'batch',
  action: 'submit',
  status: decision ? 'approved' : 'pending',
  effectiveStatus: decision ? 'approved' : 'pending',
  batchHash: 'made up',
  integrity: { ok: true },
  documents: 1,
  posted: 0,
  requestedBy: 'sample-cashier',
  requestReason: 'Till session (made up)',
  requestedAt: '2026-12-21T08:00:00.000Z',
  draftedBy: 'sample-cashier',
  decision,
  items: [],
  summary: {
    documents: 1,
    bySchema: { SalesInvoice: 1 },
    dateRange: { from: '2026-12-15', to: '2026-12-15' },
    accounts: [],
    totals: { debit: '90000.00', credit: '90000.00' },
    balanced: true,
    unbalanced: [],
    partial: [],
  },
  openedWith: { cashier: ANN.id, fullName: 'Sample Ann', why },
});
test('398 page: a warning is said again just above the decision', async (t) => {
  const m = words('en');
  const above = async (row: Any) => {
    asOwner();
    const answer = async () => ({ batch: row });
    const page = await mount('pages/BatchDetail.vue', {
      route: `/a/${String(row.id)}`,
      props: { id: row.id },
      mocks: {
        'lib/focusHeading': { ...focusHeading, focusAfter: async () => true },
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': {
          api: {
            getApproval: async () => ({ approval: row }),
            getBatch: answer,
            getBatchItems: answer,
            listInbox: async () => ({ requests: [], waitingCount: 0 }),
            approvalSettings: async () => ({
              settings: {
                requireSecondApprover: false,
                purchaseOrderApprovalAbove: null,
              },
            }),
            view: async () => ({ rows: [], actions: [] }),
            waitingCount: async () => 0,
          },
          token: () => 'made-up-key',
          handleError: String,
        },
      },
    });
    await settle();
    try {
      t.equal(page.byTest('opened-with').length, 1, 'said at the top');
      return page.byTest('notice-above').map(flat);
    } finally {
      page.unmount();
    }
  };
  for (const why of ['changed', 'unknown', 'revokedBefore']) {
    const [said, ...more] = await above(waiting(why));
    t.deepEqual(more, [], 'once');
    for (const words of [
      m['openedWith.title'],
      m[`openedWith.${why}`].replace('{name}', 'Sample Ann'),
      m['openedWith.above'],
    ])
      t.ok(said?.includes(words), `${why}: ${words}`);
  }
  for (const why of ['none', 'earlierKey'])
    t.deepEqual(await above(waiting(why)), [], `${why}: only the calm note`);
});

test('398 page: clean up', (t) => {
  if (!hadWindow) delete g.window;
  if (!hadNavigator) delete g.navigator;
  t.end();
});
