/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-var-requires */
/**
 * Issue 414 on the pages: viewers and cashiers with a name and a password. The
 * passphrase is shown once and the way back stands beside the person; whoever
 * has an old key goes on, and is only offered a password; the first sign-in,
 * with a password of one's own; Home until the owner has seen it; the till's
 * Sign out. The server is mocked; every name, key and password is made up.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/apiError';
import type { Lang } from '../src/lib/i18n';
import { translate, translateCount } from '../src/lib/i18n';
import { actsFor, passphraseWord, toSee } from '../src/lib/users';
import type { UserView } from '../src/lib/users';
import { waitingWhat } from '../src/lib/waitingWords';
import {
  allNodes,
  forgetCompiled,
  forgetPageMocks,
  mountPage,
  settle,
} from './sfc';
import type { TestNode } from './sfc';

type Any = any;
const src = path.resolve(__dirname, '../src');
const VIEWER_KEY = `pacioli-viewer-${'0'.repeat(62)}4b`;
const CASHIER_KEY = `pacioli-cashier-${'0'.repeat(62)}4c`;
const PASSPHRASE = 'sampl-epass-phras-eonly-shown';
const PASSWORD = 'four quiet boats';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

const g = globalThis as Any;
const windowBefore = Object.getOwnPropertyDescriptor(g, 'window');
const kept = new Map<string, string>();
const storage = {
  getItem: (k: string) => kept.get(k) ?? null,
  setItem: (k: string, v: string) => void kept.set(k, v),
  removeItem: (k: string) => void kept.delete(k),
};
Object.defineProperty(g, 'window', {
  configurable: true,
  writable: true,
  value: {
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    matchMedia: () => ({ matches: false }),
    sessionStorage: storage,
    localStorage: storage,
    location: { hostname: '127.0.0.1', hash: '' },
    isSecureContext: true,
  },
});
if (typeof navigator === 'undefined')
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });

const ses = () =>
  require('../src/lib/session') as typeof import('../src/lib/session');
const type = (n: TestNode | null, value: string) => {
  for (const f of [n?.props.onInput].flat())
    if (typeof f === 'function') f({ target: { value } });
};
const send = async (n: TestNode | null) => {
  await (n?.props.onSubmit as Any)({ preventDefault: () => undefined });
  await settle();
};
const press = async (n: TestNode | undefined) => {
  await (n?.props.onClick as Any)?.();
  await settle();
};

const person = (
  signIn: string,
  name: string,
  more: Partial<UserView> = {}
): UserView => ({
  signIn,
  kind: signIn.startsWith('CSH') ? 'cashier' : 'viewer',
  name,
  madeAt: '2026-12-27T01:00:00.000Z',
  madeBy: 'Sample Owner',
  password: 'own',
  expiresAt: null,
  hasOldKey: false,
  makeNew: false,
  firstSignInAt: '2026-12-28T03:32:00.000Z',
  isSeen: true,
  wrongTries: 0,
  browsers: [],
  openSession: null,
  ...more,
});
const made = (name: string, kind = 'viewer') => ({
  signIn: 'APC-9',
  kind,
  name,
  passphrase: PASSPHRASE,
  expiresAt: '2026-12-29T02:00:00.000Z',
});

/** Each answer by its call's name: a value, an error, or what makes one. */
async function mount(
  file: string,
  answers: Any,
  {
    lang = 'en' as Lang,
    props = {},
    route = '/',
    who = 'owner',
    /** Where focus was put, if asked for. */
    focused = null as string[] | null,
  } = {}
) {
  forgetCompiled();
  ses().signOut();
  if (who === 'owner')
    ses().signIn('made-up-key', 'Sample Owner', 'approver', null, 'owner');
  if (who === 'cashier') {
    const cashier = { id: 'CSH-1', fullName: 'Lan Sample' };
    ses().signIn(
      CASHIER_KEY,
      'Lan Sample',
      'cashier',
      cashier,
      null,
      false,
      true
    );
  }
  ses().session.lang = lang;
  const calls: [string, ...Any[]][] = [];
  const api = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        async (...args: Any[]) => {
          calls.push([name, ...args]);
          const a = answers[name];
          const value = typeof a === 'function' ? a(...args) : a;
          if (value instanceof Error) throw value;
          return value;
        },
    }
  );
  const page = await mountPage(path.join(src, file), {
    route,
    props,
    mocks: {
      'lib/setupGate': { mainRefusal: () => Promise.resolve(null) },
      'lib/useApi': {
        api,
        token: () => ses().session.token,
        handleError: (e: Any) => `said: ${String(e.code)}`,
      },
      ...(focused
        ? {
            'lib/focusHeading': {
              focusAfter: (sel: string) =>
                Promise.resolve(focused.push(sel) > 0),
            },
          }
        : {}),
    } as Any,
  });
  await settle();
  return {
    page,
    calls,
    did: (name: string) => calls.filter(([n]) => n === name),
  };
}
const people = (users: UserView[], more: Any = {}) => ({
  users: { users, isCopy: false },
  cashiers: { cashiers: [], oldUntil: '2027-01-15' },
  agentAccess: { company: { keyInUseAt: 'x' } },
  ...more,
});
const buttonsOf = (row: TestNode) =>
  allNodes(row)
    .map((n) => String(n.props['data-test'] ?? ''))
    .filter((id) => /^user-/.test(id));

test('414 users: what the owner can do with each', (t) => {
  const acts = (more: Partial<UserView>) => actsFor(person('APC-1', 'A', more));
  t.deepEqual(acts({}), ['passphrase', 'remove']);
  t.deepEqual(acts({ isSeen: false })[0], 'confirm');
  t.deepEqual(
    acts({ password: 'none', hasOldKey: true }),
    ['passphrase', 'remove'],
    'with a key only: a password is offered, the key does not end'
  );
  t.deepEqual(acts({ hasOldKey: true }), [
    'passphrase',
    'end-old-key',
    'remove',
  ]);
  t.deepEqual(
    acts({ makeNew: true, password: 'none', hasOldKey: true }),
    ['make-new', 'remove'],
    'not signed by the owner’s key: no password, no end of the key alone'
  );
  t.deepEqual(actsFor({ ...person('APC-1', 'A'), kind: 'approver' }), []);
  t.deepEqual(
    (['none', 'waits', 'late', 'own'] as const).map((password) =>
      passphraseWord(person('APC-1', 'A', { password }))
    ),
    ['users.do.give', 'users.do.again', 'users.do.again', 'users.do.reset']
  );
  const old = person('APC-1', 'A', { isSeen: false, firstSignInAt: '2025' });
  const recent = person('CSH-2', 'B', { isSeen: false });
  t.deepEqual(
    toSee([
      recent,
      person('APC-3', 'C'),
      old,
      person('APC-4', 'D', { isSeen: false, password: 'waits' }),
    ]).map((u) => u.name),
    ['A', 'B'],
    'signed in and not seen, however long ago'
  );
  for (const [route, key] of [
    ['POST /api/users', 'user'],
    ['POST /api/users/APC-0A1B/passphrase', 'passphrase'],
  ])
    t.equal(
      waitingWhat({ route, member: '' }, (k: string) => k),
      `passkeys.what.${key}`,
      `${route} waits with words`
    );
  t.end();
});

for (const lang of LANGS)
  test(`414 users: added, shown once, and the way back, in ${lang}`, async (t) => {
    const say = (k: string, p: Any = {}) => translate(lang, k, p);
    const WAITS = person('APC-9', 'Mai Sample', {
      password: 'waits',
      expiresAt: '2026-12-29T02:00:00.000Z',
      firstSignInAt: null,
    });
    let users: UserView[] = [];
    const { page, did } = await mount(
      'components/UsersPeople.vue',
      people([], {
        users: () => ({ users, isCopy: false }),
        newUser: (_: string, body: Any) => {
          users = [WAITS];
          return made(body.fullName);
        },
        userPassphrase: made('Mai Sample'),
      }),
      { lang }
    );
    await send(page.one('users-add'));
    t.equal(did('newUser').length, 0, 'a name first');
    type(page.one('users-name'), ' Mai Sample ');
    await settle();
    await send(page.one('users-add'));
    const [, , body] = did('newUser')[0];
    t.deepEqual(
      [body.kind, body.fullName, body.approverId, body.approverKind],
      ['viewer', 'Mai Sample', 'Sample Owner', 'human']
    );
    const dialog = page.text('passphrase-once');
    t.equal(
      page.text('passphrase').replace(/[\s-]/g, ''),
      PASSPHRASE.replace(/-/g, '')
    );
    for (const k of ['once.give', 'once.how', 'once.noAgent', 'once.lost'])
      t.ok(dialog.includes(say(`users.${k}`)), k);
    t.ok(
      say('users.once.lost').includes(say('users.do.again')),
      'it names the button as it is'
    );
    t.notOk(/\{\w+\}/.test(dialog), 'every gap filled');
    await page.click('passphrase-close');
    t.equal(page.byTest('passphrase').length, 0, 'gone');
    t.notOk(
      [...kept.values()].some((v) => v.includes('sampl-epass')),
      'and kept nowhere'
    );
    t.equal(
      page.text('users-notice'),
      say('users.once.after', { name: 'Mai Sample' })
    );
    t.equal(
      page.text('user-passphrase'),
      say('users.do.again'),
      'the way back stands beside the person'
    );
    await page.click('user-passphrase');
    await settle();
    t.equal(did('userPassphrase')[0][2], 'APC-9', 'at once, nothing to lose');
    t.equal(page.byTest('passphrase').length, 1);
    page.unmount();
  });

test('414 users: an old key goes on; a password in use is asked about first', async (t) => {
  const KEY_ONLY = person('CSH-1', 'Vy', {
    password: 'none',
    hasOldKey: true,
    firstSignInAt: null,
  });
  const BOTH = person('APC-2', 'Tuan', {
    hasOldKey: true,
    wrongTries: 3,
    browsers: [{ id: 'SIB-2', madeAt: '2026-12-28', seenAt: '2026-12-28' }],
  });
  const { page, calls, did } = await mount(
    'components/UsersPeople.vue',
    people([BOTH, KEY_ONLY], {
      userPassphrase: made('Tuan'),
      endOwnerBrowsers: { ended: ['SIB-2'], lapsed: [] },
      userAct: {},
    })
  );
  t.deepEqual(
    calls.map(([n]) => n).sort(),
    ['agentAccess', 'cashiers', 'users'],
    'opening the page only reads'
  );
  const rows = page.byTest('user-row');
  t.deepEqual(
    rows.map((r) => buttonsOf(r).filter((b) => /user-(end|pass)/.test(b))),
    [['user-passphrase', 'user-end-old-key'], ['user-passphrase']],
    'a key ends only once there is a password'
  );
  t.ok(page.text('user-both').includes(translate('en', 'users.both')));
  t.equal(page.text('user-tries'), translateCount('en', 'users.tries', 3));

  await press(page.byTest('user-browser-end')[0]);
  t.deepEqual(did('endOwnerBrowsers')[0][2].ids, ['SIB-2']);
  t.ok(
    page.text('users-notice').includes('password still works'),
    'End says that it ends no password'
  );
  await press(page.byTest('user-passphrase')[0]);
  t.equal(did('userPassphrase').length, 0, 'a password in use: asked first');
  t.ok(
    page
      .text('users-asked')
      .includes(translate('en', 'users.ask.passphrase.what', { name: 'Tuan' }))
  );
  await page.click('users-asked-yes');
  await settle();
  t.equal(did('userPassphrase').length, 1);
  await page.click('passphrase-close');
  await page.click('user-end-old-key');
  await page.click('users-asked-yes');
  await settle();
  t.deepEqual(did('userAct')[0].slice(2, 4), ['APC-2', 'end-old-key']);
  page.unmount();
});

test('414 users: from Home, "It wasn\'t them" is one step from a new passphrase', async (t) => {
  const focused: string[] = [];
  const { page } = await mount(
    'components/UsersPeople.vue',
    people([
      person('APC-1', 'Vy Sample', { isSeen: false }),
      person('CSH-1', 'Lan Sample', { isSeen: false }),
    ]),
    { props: { person: 'CSH-1' }, focused }
  );
  t.equal(focused.length, 1);
  t.ok(focused[0].includes('[data-id="CSH-1"]'), 'their row');
  t.ok(focused[0].includes('user-passphrase'), 'on the new passphrase');
  t.notOk(focused[0].includes('confirm'), 'never on "Seen"');
  t.equal(page.byTest('user-passphrase').length, 2, 'which is there');
  page.unmount();
});

test('414 users: said before anything is made', async (t) => {
  const open = async (props: Any, more: Any = {}) =>
    (await mount('components/UsersPeople.vue', people([], more), { props }))
      .page;
  let page = await open({ hostname: 'sample.cloud.realtimex.ai' });
  t.equal(page.text('users-cloud'), translate('en', 'users.cloud'));
  page.unmount();
  page = await open({ hostname: 'localhost', cashiers: true });
  t.equal(page.byTest('users-cloud').length, 0, 'only at a cloud address');
  t.equal(
    page.text('users-add-send'),
    translate('en', 'users.add.send.cashier'),
    'from the till a cashier is meant'
  );
  page.unmount();
  page = await open({}, { users: { users: [], isCopy: true } });
  t.equal(page.byTest('users-add').length, 0, 'in a copy nobody gets one');
  t.equal(page.byTest('users-no-passwords').length, 1);
  page.unmount();
  const { page: add, did } = await mount('components/AddUser.vue', {}, {
    props: { role: 'approver' },
  } as Any);
  t.equal(add.text('users-approver').includes('a key, not a password'), true);
  t.equal(add.byTest('users-add-send').length, 0, 'nothing to send');
  t.equal(did('newUser').length, 0);
  add.unmount();
});

for (const lang of LANGS)
  test(`414 users: the first sign-in, in ${lang}`, async (t) => {
    const say = (k: string, p: Any = {}) => translate(lang, k, p);
    const refusal = (reason: string) =>
      new ApiError(400, 'VALIDATION_ERROR', 'no', {
        field: 'newPassword',
        reason,
      });
    let own: Any = refusal('guessable');
    const { page, did } = await mount(
      'pages/SignIn.vue',
      {
        signInHelp: { mode: 'source', password: true },
        session: { role: 'cashier', device: null },
        passwordSignIn: ({ newPassword }: Any) =>
          newPassword === undefined
            ? {
                choosePassword: true,
                company: 'main',
                companyName: 'Sample Shop',
                name: 'Lan Sample',
              }
            : own,
      },
      { lang, route: '/signin', who: 'nobody' }
    );
    t.equal(page.text('signin-ask-owner'), say('signin.password.askOwner'));
    type(page.one('signin-user'), 'lan sample');
    type(page.one('signin-password'), PASSPHRASE);
    await settle();
    await send(page.one('signin-with-password'));
    t.notOk(ses().session.token, 'not in yet');
    t.ok(
      page
        .text('signin-first')
        .includes(say('signin.first.title', { name: 'Lan Sample' }))
    );
    t.ok(page.text('signin-first').includes('Sample Shop'));
    await send(page.one('signin-first'));
    t.equal(did('passwordSignIn').length, 1, 'nothing sent without a password');
    type(page.one('signin-own'), 'password password');
    await settle();
    await send(page.one('signin-first'));
    t.ok(page.text('signin-first').includes(say('password.guessable')));
    own = {
      company: 'main',
      kind: 'cashier',
      signIn: 'CSH-1',
      name: 'Lan Sample',
      browser: 'SIB-1',
      token: CASHIER_KEY,
      wrongTries: 0,
    };
    type(page.one('signin-own'), PASSWORD);
    await settle();
    await send(page.one('signin-first'));
    t.deepEqual(did('passwordSignIn').pop()![1], {
      name: 'lan sample',
      password: PASSPHRASE,
      company: 'main',
      newPassword: PASSWORD,
    });
    const s = ses().session;
    t.deepEqual(
      [s.token, s.role, s.cashier?.id, s.isPassword],
      [CASHIER_KEY, 'cashier', 'CSH-1', true],
      'in, as the cashier'
    );
    const stored = [...kept.values()].join();
    t.notOk(stored.includes(PASSWORD) || stored.includes(PASSPHRASE));
    t.equal(
      kept.get('pacioli.approver.name'),
      undefined,
      'the next cashier finds no name'
    );
    page.unmount();
  });

test('414 users: a viewer comes in as a viewer', async (t) => {
  const { page } = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: { mode: 'source', password: true },
      session: { role: 'viewer', device: null },
      passwordSignIn: {
        company: 'main',
        kind: 'viewer',
        signIn: 'APC-1',
        name: 'Mai Sample',
        browser: 'SIB-1',
        token: VIEWER_KEY,
        wrongTries: 0,
      },
    },
    { route: '/signin', who: 'nobody' }
  );
  type(page.one('signin-user'), 'Mai Sample');
  type(page.one('signin-password'), PASSWORD);
  await settle();
  await send(page.one('signin-with-password'));
  const s = ses().session;
  t.deepEqual(
    [s.role, s.credential, s.isPassword, ses().isOwnerSignIn()],
    ['viewer', 'APC-1', true, false]
  );
  page.unmount();
});

test('414 users: Home, until the owner has seen it', async (t) => {
  for (const lang of LANGS) {
    const say = (k: string, p: Any = {}) => translate(lang, k, p);
    const lan = person('CSH-1', 'Lan Sample', {
      isSeen: false,
      browsers: [{ id: 'SIB-7', madeAt: '2026-12-28', seenAt: '2026-12-28' }],
    });
    let users = [lan, person('APC-2', 'Mai Sample', { isSeen: false })];
    const { page, did } = await mount(
      'components/FirstSignIns.vue',
      {
        users: () => ({ users, isCopy: false }),
        userAct: () => {
          users = users.slice(1);
          return {};
        },
        endOwnerBrowsers: { ended: ['SIB-7'], lapsed: [] },
      },
      { lang }
    );
    t.ok(
      page
        .text('first-sign-ins')
        .includes(translateCount(lang, 'users.home.title', 2)),
      `${lang}: one notice with the count`
    );
    t.equal(page.byTest('first-sign-in').length, 2, 'each can be looked at');
    t.ok(page.text('first-sign-ins').includes(say('users.home.how')));
    t.equal(page.byTest('first-not-them').length, 2, 'the way to a new one');
    await press(page.byTest('first-end')[0]);
    t.deepEqual(did('endOwnerBrowsers')[0][2].ids, ['SIB-7']);
    t.equal(page.byTest('first-sign-in').length, 2, 'End is not Seen');
    await press(page.byTest('first-seen')[0]);
    t.deepEqual(did('userAct')[0].slice(2, 4), ['CSH-1', 'confirm']);
    t.equal(page.byTest('first-sign-in').length, 1);
    page.unmount();
  }
  const { page } = await mount('components/FirstSignIns.vue', {
    users: { users: [person('APC-1', 'A')], isCopy: false },
  });
  t.equal(page.byTest('first-sign-ins').length, 0, 'nothing when all is seen');
  page.unmount();
});

test("414 users: the till's Sign out", async (t) => {
  for (const lang of LANGS) {
    const { page, did } = await mount(
      'components/till/TillWho.vue',
      { signOutMine: { ended: ['SIB-1'] } },
      { lang, who: 'cashier' }
    );
    const say = (k: string) => translate(lang, k, { name: 'Lan Sample' });
    t.ok(page.text('till-who').includes(say('till.who.is')));
    await page.click('till-sign-out');
    await settle();
    t.deepEqual(did('signOutMine'), [['signOutMine', CASHIER_KEY]]);
    const s = ses().session;
    t.deepEqual([s.token, s.cashier, s.isPassword], [null, null, false]);
    t.equal(s.notice, say('till.who.out'));
    t.notOk([...kept.values()].some((v) => v.includes(CASHIER_KEY)));
    page.unmount();
  }
});

test('414 users: their own new password', async (t) => {
  let answer: Any = new ApiError(400, 'VALIDATION_ERROR', 'no', {
    field: 'present',
    reason: 'wrong',
  });
  const { page, did } = await mount(
    'components/MyPassword.vue',
    { changeMyPassword: () => answer },
    { who: 'cashier' }
  );
  await send(page.one('my-password-form'));
  t.equal(did('changeMyPassword').length, 0, 'both are needed');
  type(page.one('my-present'), 'wrong');
  type(page.one('my-password'), PASSWORD);
  await settle();
  await send(page.one('my-password-form'));
  t.ok(
    page.text('my-password-form').includes(translate('en', 'password.wrong'))
  );
  answer = { endedBrowsers: 2 };
  await send(page.one('my-password-form'));
  t.equal(
    page.text('my-password-said'),
    translateCount('en', 'ownerAccount.changedEnded', 2)
  );
  page.unmount();
});

test('414 users: done', (t) => {
  ses().signOut();
  forgetCompiled();
  forgetPageMocks();
  if (windowBefore) Object.defineProperty(g, 'window', windowBefore);
  else delete g.window;
  t.end();
});
