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
import { WAITS_FOR_PASSKEY } from '../src/lib/passkeyWords';
import {
  allNodes,
  forgetCompiled,
  forgetPageMocks,
  mountPage,
  settle,
  textOf,
  waitFor,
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
  // U3.2b: an approver signed in with a password.
  if (who === 'approver')
    ses().signIn(
      'approver-password-key',
      'Lan Sample',
      'approver',
      null,
      null,
      false,
      true
    );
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
  // Issue 414 U3: an approver's acts are a viewer's, the tap for "Seen",
  // and (the Lead's V1) a long key in place of the password.
  t.deepEqual(actsFor({ ...person('APC-1', 'A'), kind: 'approver' }), [
    'passphrase',
    'long-key',
    'remove',
  ]);
  t.deepEqual(
    actsFor({ ...person('APC-1', 'A', { isSeen: false }), kind: 'approver' }),
    ['passphrase', 'long-key', 'remove'],
    'never "Seen" for an approver'
  );
  t.deepEqual(
    actsFor({ ...person('APC-1', 'A'), kind: 'approver' }, false, true),
    ['passphrase', 'long-key', 'remove'],
    'U3.2b: with passkeys on an approver may have a password again'
  );
  t.deepEqual(
    actsFor(
      {
        ...person('APC-1', 'A', {
          waits: { why: 'peopleConfirmed', isLate: false } as Any,
        }),
        kind: 'approver',
      },
      false,
      true
    ),
    ['passkey-confirm', 'passphrase', 'long-key', 'remove'],
    'U3.2b: one who waits for the passkey: that first'
  );
  t.deepEqual(
    actsFor(
      {
        ...person('APC-1', 'A', {
          waits: { why: 'peopleConfirmed', isLate: false } as Any,
        }),
        kind: 'approver',
      },
      false,
      false
    )[0],
    'passphrase',
    'never with passkeys off'
  );
  t.deepEqual(
    actsFor(
      { ...person('APC-1', 'A', { hasOldKey: true }), kind: 'approver' },
      false,
      true
    ),
    ['passphrase', 'end-old-key', 'remove'],
    'one with a long key keeps it: no long key offered'
  );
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
  t.deepEqual(
    toSee([
      { ...person('APC-5', 'E', { isSeen: false }), kind: 'approver' },
      { ...person('APC-6', 'F', { isSeen: true }), kind: 'approver' },
    ]).map((u) => u.name),
    ['E'],
    'issue 414 U3: an approver the owner hasn’t confirmed waits for the tap'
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

test('414 users: wrong tries at the phone address, for approvers only', async (t) => {
  // Issue 414 U3.2a (339177b3's S3s): only an approver signs in there.
  const approver: UserView = {
    ...person('APC-7', 'Quan', { phoneTries: 6 }),
    kind: 'approver',
  };
  const viewer = person('APC-8', 'Mai', { phoneTries: 4 });
  const { page } = await mount(
    'components/UsersPeople.vue',
    people([approver, viewer])
  );
  t.equal(
    page.text('user-phone-tries'),
    translateCount('en', 'users.phoneTries', 6)
  );
  t.equal(page.byTest('user-phone-tries').length, 1, 'the approver’s row only');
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
    phoneTries: 6,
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
  // Issue 414 U3.2a: a viewer doesn't use the phone address (339177b3's S3).
  t.equal(
    page.byTest('user-phone-tries').length,
    0,
    'a viewer: no tries at the phone address'
  );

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
  // 339177b3's S4: what a forgotten password keeps is said for approvers only.
  t.equal(
    page.byTest('users-asked-keeps').length,
    0,
    'a viewer: nothing said about approvals kept'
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

test('414 U3: "It wasn\'t them" for an approver: their approvals lapse, and the passphrase says so', async (t) => {
  const mai = {
    ...person('APC-3', 'Mai Sample', { isSeen: true }),
    kind: 'approver' as const,
  };
  const waiting = {
    ...person('APC-4', 'Vu Sample', { isSeen: false }),
    kind: 'approver' as const,
  };
  for (const [why, lapses, passkeysOn] of [
    ['notThem', true, false],
    [undefined, false, false],
    // The bookkeeper's v0.4.89 check: with passkeys on a forgotten password
    // lapses it too, so "it would keep it" isn't said.
    ['notThem', true, true],
  ] as const) {
    const listed = people([mai, waiting, person('APC-1', 'Vy Sample')]);
    const { page, did } = await mount(
      'components/UsersPeople.vue',
      {
        ...listed,
        users: { ...listed.users, passkeysOn },
        userPassphrase: made('Mai Sample', 'approver'),
      },
      {
        props: { person: 'APC-3' },
        route: why ? '/settings/sign-ins?person=APC-3&why=notThem' : '/',
      }
    );
    t.equal(
      page.byTest('user-row').length,
      3,
      'approvers with a password listed'
    );
    t.equal(
      page.text('users-group-approver').trim(),
      translate('en', 'users.group.approver'),
      'under their own heading'
    );
    const tap = page.byTest('user-tap');
    t.equal(tap.length, 1, 'the tap, for the one not confirmed only');
    const stateOf = (id: string) =>
      allNodes(page.byTest('user-row').find((r) => r.props['data-id'] === id)!)
        .filter((n) => n.props['data-test'] === 'user-state')
        .map((n) => textOf(n))
        .join('');
    t.equal(
      stateOf('APC-4'),
      translate('en', 'users.state.waitsTap', { name: 'Vu Sample' }),
      'the one not confirmed: waiting, said plainly'
    );
    t.equal(
      stateOf('APC-3'),
      translate('en', 'users.state.own'),
      'the one confirmed: as anybody in'
    );
    const row = page
      .byTest('user-row')
      .find((r) => r.props['data-id'] === 'APC-3')!;
    await press(
      allNodes(row).find((n) => n.props['data-test'] === 'user-passphrase')
    );
    t.equal(
      page.byTest('users-asked-not-them').length,
      lapses ? 1 : 0,
      lapses
        ? 'said: what they approved lapses'
        : 'a forgotten password: not said'
    );
    if (lapses)
      t.equal(
        page.text('users-asked-not-them').trim(),
        translate(
          'en',
          passkeysOn
            ? 'users.ask.passphrase.notThemPasskeys'
            : 'users.ask.passphrase.notThem',
          { name: 'Mai Sample' }
        ),
        passkeysOn
          ? 'passkeys on: all they approved, and a forgotten password the same'
          : 'passkeys off: that browser, and a forgotten password keeps it'
      );
    // The customer check: a forgotten password says what is kept.
    t.equal(
      page.byTest('users-asked-keeps').map(textOf).join('').trim(),
      lapses
        ? ''
        : translate('en', 'users.ask.passphrase.keeps', { name: 'Mai Sample' }),
      lapses
        ? 'not them: nothing said kept'
        : 'a forgotten password: kept, said'
    );
    await press(page.one('users-asked-yes') ?? undefined);
    t.equal(
      did('userPassphrase')[0]?.[3]?.isNotThem,
      lapses ? true : undefined,
      lapses ? 'sent as not them' : 'sent as forgotten'
    );
    page.unmount();
  }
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
  // Issue 414 U3: an approver is made here too, and told where they approve.
  const { page: add, did } = await mount(
    'components/AddUser.vue',
    { newUser: made('Mai Sample', 'approver') },
    { props: { role: 'approver' } } as Any
  );
  t.ok(
    add.text('users-approver').includes(translate('en', 'users.add.approver')),
    'at this computer until a passkey or a long key; the number after'
  );
  t.equal(add.byTest('users-to-approver').length, 1, 'a long key instead');
  type(add.one('users-name'), 'Mai Sample');
  await settle();
  await send(add.one('users-add'));
  t.deepEqual(
    [did('newUser')[0]?.[2].kind, did('newUser')[0]?.[2].fullName],
    ['approver', 'Mai Sample'],
    'made as an approver'
  );
  add.unmount();
  // U3.2b: with passkeys on, no number: the owner's passkey confirms them.
  const { page: pk } = await mount(
    'components/AddUser.vue',
    { newUser: made('Mai Sample', 'approver') },
    { props: { role: 'approver', passkeysOn: true } } as Any
  );
  t.deepEqual(
    [
      pk
        .text('users-approver')
        .includes(translate('en', 'users.add.approverPasskeys')),
      pk.text('users-approver').includes(translate('en', 'users.add.approver')),
    ],
    [true, false],
    'U3.2b: with passkeys on it names the passkey, not the number'
  );
  for (const lang of LANGS)
    t.ok(
      translate(lang, 'users.add.approverPasskeys').includes(
        translate(lang, 'users.do.passkey-confirm')
      ),
      `${lang}: and the very button on their row`
    );
  pk.unmount();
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

test('414 U3: Home leads to the tap for an approver, never to "Seen"', async (t) => {
  const mai = {
    ...person('APC-2', 'Mai Sample', { isSeen: false }),
    kind: 'approver' as const,
  };
  const { page } = await mount('components/FirstSignIns.vue', {
    users: { users: [mai], isCopy: false },
  });
  t.equal(page.byTest('first-seen').length, 0, 'no "Seen" for an approver');
  const tap = page.byTest('first-tap');
  t.equal(tap.length, 1, 'one link');
  const link = [tap[0]!, ...allNodes(tap[0]!)].find((n) => n.tag === 'a');
  t.match(
    String(link?.props.href),
    /\/settings\/users\/APC-2\/confirm$/,
    'to the tap page'
  );
  t.ok(
    page.text('first-sign-ins').includes(
      translate('en', 'users.home.who.approver', {
        name: 'Mai Sample',
        at: '',
      }).split(' signed')[0]
    ),
    'named as an approver'
  );
  t.equal(page.byTest('first-how-approver').length, 1, 'how the tap goes');
  t.notOk(
    page.text('first-sign-ins').includes(translate('en', 'users.home.how')),
    'never "they are in already" for an approver alone'
  );
  page.unmount();

  // With a cashier too: each explanation in its own person's row.
  const both = await mount('components/FirstSignIns.vue', {
    users: {
      users: [mai, person('CSH-1', 'Lan Sample', { isSeen: false })],
      isCopy: false,
    },
  });
  const rowOf = (id: string) =>
    both.page.byTest('first-sign-in').find((r) => r.props['data-id'] === id)!;
  const testsIn = (id: string) =>
    allNodes(rowOf(id)).map((n) => n.props['data-test']);
  t.ok(
    testsIn('APC-2').includes('first-how-approver'),
    'the approver’s, beside them'
  );
  t.notOk(testsIn('APC-2').includes('first-how-row'), 'never the cashier’s');
  t.ok(
    testsIn('CSH-1').includes('first-how-row'),
    'the cashier’s, beside them'
  );
  t.notOk(testsIn('CSH-1').includes('first-how-approver'));
  both.page.unmount();
});

test('414 U3: the tap page sends back the number it showed', async (t) => {
  const shown = {
    signIn: 'APC-9',
    name: 'Mai Sample',
    number: '4821',
    since: '2026-12-28T10:32:00.000Z',
    until: '2026-12-29T10:32:00.000Z',
  };
  for (const [button, answer] of [
    ['confirm-yes', 'tap-yes'],
    ['confirm-no', 'tap-no'],
  ] as const) {
    const { page, did } = await mount(
      'pages/ConfirmApprover.vue',
      { userTap: shown, userTapAnswer: {} },
      { props: { id: 'APC-9' } }
    );
    t.ok(page.text('confirm-number').includes('4821'), 'the number');
    t.deepEqual(did('userTap')[0].slice(2), ['APC-9'], 'read for that person');
    await press(page.byTest(button)[0]);
    const sent = did('userTapAnswer')[0];
    t.deepEqual(
      [sent[2], sent[3], sent[4].number, sent[4].approverId],
      ['APC-9', answer, '4821', 'Sample Owner'],
      `${answer}: the number shown, as the owner`
    );
    t.equal(page.byTest('confirm-done').length, 1, 'said done');
    page.unmount();
  }
  const late = await mount(
    'pages/ConfirmApprover.vue',
    {
      userTap: shown,
      userTapAnswer: new ApiError(409, 'CONFLICT', 'late', { reason: 'late' }),
    },
    { props: { id: 'APC-9' } }
  );
  await press(late.page.byTest('confirm-yes')[0]);
  t.equal(late.page.text('confirm-error'), 'said: CONFLICT', 'refused: said');
  t.equal(late.page.byTest('confirm-done').length, 0, 'and not done');
  late.page.unmount();
  const nobody = await mount(
    'pages/ConfirmApprover.vue',
    { userTap: new ApiError(409, 'CONFLICT', 'not waiting', {}) },
    { props: { id: 'APC-9' } }
  );
  t.equal(nobody.page.byTest('confirm-person').length, 0, 'nothing to tap');
  nobody.page.unmount();
});

test('414 U3: an approver’s password waits for the tap, then goes on by itself', async (t) => {
  const APPROVER_KEY = `pacioli-approver-${'0'.repeat(62)}4a`;
  const inside = {
    company: 'main',
    kind: 'approver',
    signIn: 'APC-9',
    name: 'Mai Sample',
    browser: 'SIB-9',
    token: APPROVER_KEY,
    wrongTries: 0,
  };
  const waits = {
    waits: true,
    name: 'Mai Sample',
    why: 'tap',
    number: '4821',
    since: '2026-12-28T10:32:00.000Z',
    until: '2026-12-29T10:32:00.000Z',
    company: 'Sample Shop',
    owner: 'Sample Owner',
  };
  let wait: Any = waits;
  const { page, did } = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: { mode: 'source', password: true },
      session: { role: 'approver', device: 'SIB-9' },
      passwordSignIn: inside,
      myWait: () => wait,
      signOutMine: { ended: ['SIB-9'] },
    },
    { route: '/signin', who: 'nobody' }
  );
  const signInNow = async () => {
    type(page.one('signin-user'), 'Mai Sample');
    type(page.one('signin-password'), PASSWORD);
    await settle();
    await send(page.one('signin-with-password'));
    await settle();
  };
  await signInNow();
  t.ok(page.text('wait-number').includes('4821'), 'the number, as the owner’s');
  t.ok(
    page
      .text('wait-for-owner')
      .includes(translate('en', 'waitOwner.what', { owner: 'Sample Owner' })),
    'who confirms, by name'
  );
  t.notOk(ses().session.token, 'not in: nothing of the books');
  t.equal(did('session').length, 0, 'no company route asked');

  // The owner says yes: the next ask goes on, by itself.
  wait = { waits: false, name: 'Mai Sample' };
  await new Promise((r) => setTimeout(r, 5_300));
  await settle();
  const s = ses().session;
  t.deepEqual(
    [s.token, s.role, s.credential, s.isPassword],
    [APPROVER_KEY, 'approver', 'APC-9', true],
    'in, as the named approver'
  );
  page.unmount();

  // Ended (the owner said no): back to the sign-in, nothing signed out twice.
  const ended = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: { mode: 'source', password: true },
      passwordSignIn: inside,
      myWait: new ApiError(401, 'SIGN_IN_REFUSED', 'ended'),
      signOutWaiting: { ended: [] },
    },
    { route: '/signin', who: 'nobody' }
  );
  type(ended.page.one('signin-user'), 'Mai Sample');
  type(ended.page.one('signin-password'), PASSWORD);
  await settle();
  await send(ended.page.one('signin-with-password'));
  await settle();
  t.equal(ended.page.byTest('wait-ended').length, 1, 'said: ended');
  await press(ended.page.one('wait-back')!);
  t.equal(ended.page.byTest('wait-for-owner').length, 0, 'the form again');
  t.equal(
    ended.did('signOutWaiting').length,
    0,
    'an ended browser: nothing to end'
  );
  ended.page.unmount();

  // Waiting, and they sign out themselves.
  wait = waits;
  const left = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: { mode: 'source', password: true },
      passwordSignIn: inside,
      myWait: () => wait,
      signOutWaiting: { ended: ['SIB-9'] },
      signOutMine: new ApiError(403, 'FORBIDDEN', 'a company route'),
    },
    { route: '/signin', who: 'nobody' }
  );
  type(left.page.one('signin-user'), 'Mai Sample');
  type(left.page.one('signin-password'), PASSWORD);
  await settle();
  await send(left.page.one('signin-with-password'));
  await settle();
  await press(left.page.one('wait-sign-out')!);
  t.deepEqual(
    left.did('signOutWaiting')[0]?.[1],
    APPROVER_KEY,
    'signed out, by its own route (339177b3’s S3-1)'
  );
  t.equal(left.did('signOutMine').length, 0, 'not the company’s');
  t.equal(left.page.byTest('wait-for-owner').length, 0, 'the form again');
  left.page.unmount();

  // Passkeys on (339177b3's S2-2, Lead): no number, nothing for Home.
  wait = { ...waits, why: 'peopleConfirmed', number: null };
  for (const lang of LANGS) {
    const pk = await mount(
      'pages/SignIn.vue',
      {
        signInHelp: { mode: 'source', password: true },
        passwordSignIn: inside,
        myWait: () => wait,
        signOutWaiting: { ended: ['SIB-9'] },
      },
      { route: '/signin', who: 'nobody', lang }
    );
    type(pk.page.one('signin-user'), 'Mai Sample');
    type(pk.page.one('signin-password'), PASSWORD);
    await settle();
    await send(pk.page.one('signin-with-password'));
    await settle();
    const said = pk.page.text('wait-for-owner');
    t.equal(pk.page.byTest('wait-number').length, 0, `${lang}: no number`);
    t.equal(
      pk.page.byTest('wait-status').length,
      0,
      `${lang}: no "asks again" (Product/UX S2)`
    );
    t.ok(
      said.includes(
        translate(lang, 'waitOwner.passkeys.what', { owner: 'Sample Owner' })
      ),
      `${lang}: its own words`
    );
    t.notOk(
      said.includes(
        translate(lang, 'waitOwner.what', { owner: 'Sample Owner' })
      ),
      `${lang}: not the tap's`
    );
    await press(pk.page.one('wait-sign-out')!);
    t.equal(pk.did('signOutWaiting').length, 1, `${lang}: signs out`);
    pk.page.unmount();
  }
});

test('414 U3.1: the owner’s Users and Home, with passkeys on and after a day (339177b3’s S2-2, S3-2; Lead 1412)', async (t) => {
  const approver = (signIn: string, name: string, more: Any) => ({
    ...person(signIn, name, { isSeen: false, ...more }),
    kind: 'approver' as const,
  });
  const PK = approver('APC-3', 'Hoa Sample', {
    waits: { why: 'peopleConfirmed', until: null, isLate: false },
    browsers: [
      {
        id: 'SIB-3',
        madeAt: '2026-12-28',
        seenAt: '2026-12-28',
        openApprovals: ['APR-0007'],
      },
    ],
    signedOut: [
      {
        id: 'SIB-4',
        madeAt: '2026-12-27',
        endedAt: '2026-12-27T09:00:00.000Z',
        openApprovals: ['APB-0002'],
      },
    ],
  });
  const LATE = approver('APC-4', 'Kim Sample', {
    waits: { why: 'tap', until: '2026-12-28T01:00:00.000Z', isLate: true },
  });
  const TAP = approver('APC-5', 'Mai Sample', {
    waits: { why: 'tap', until: '2026-12-29T01:00:00.000Z', isLate: false },
  });
  const { page, did } = await mount(
    'components/UsersPeople.vue',
    people([PK, LATE, TAP], {
      users: { users: [PK, LATE, TAP], isCopy: false, passkeysOn: true },
      endOwnerBrowsers: { ended: ['SIB-4'], lapsed: ['APB-0002'] },
      userAct: new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
        change: 'CHG-000009',
        confirmOn: 'https://approve.example.test',
      }),
    })
  );
  const rowOf = (id: string) =>
    page.byTest('user-row').find((r) => r.props['data-id'] === id)!;
  const inRow = (id: string, test: string) =>
    allNodes(rowOf(id)).filter((n) => n.props['data-test'] === test);
  const stateOf = (id: string) => textOf(inRow(id, 'user-state')[0] ?? null);
  t.equal(
    stateOf('APC-3'),
    translate('en', 'users.state.waitsPasskeys'),
    'passkeys on: a short state on the row (Product/UX S4 of U3.1)'
  );
  t.equal(
    page.text('users-passkeys-note'),
    translate('en', 'users.passkeysNote'),
    'said once above the approvers, naming the button that lets them in (V1)'
  );
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.ok(
      translate(lang, 'users.passkeysNote').includes(
        translate(lang, 'users.do.passkey-confirm')
      ),
      `${lang}: the note names the button by its label`
    );
  t.equal(
    stateOf('APC-4'),
    translate('en', 'users.state.tapLate', { name: 'Kim Sample' }),
    'after a day: it ended'
  );
  t.deepEqual(
    ['APC-3', 'APC-4', 'APC-5'].map(
      (id) => inRow(id, 'user-passkey-confirm').length
    ),
    [1, 0, 0],
    'U3.2b: “Confirm with your passkey” only where the passkey is awaited'
  );
  await press(inRow('APC-3', 'user-passkey-confirm')[0]);
  await settle();
  const [, , onId, act, by] = did('userAct').pop() ?? [];
  t.deepEqual(
    [onId, act, by?.reason],
    [
      'APC-3',
      'passkey-confirm',
      translate('en', 'users.reason.passkey-confirm'),
    ],
    'the press asks the owner’s device at once, with its own reason'
  );
  t.equal(page.byTest('users-reason').length, 0, 'no question first');
  t.equal(
    page.text('users-error'),
    `said: ${WAITS_FOR_PASSKEY}`,
    'and says that it waits for the device'
  );
  t.deepEqual(
    ['APC-3', 'APC-4', 'APC-5'].map((id) => inRow(id, 'user-tap').length),
    [0, 0, 1],
    'the tap only where it can be done'
  );
  t.ok(
    textOf(inRow('APC-3', 'user-browser')[0]).includes('APR-0007'),
    'what was approved in that browser'
  );
  const out = inRow('APC-3', 'user-signed-out-browser');
  t.deepEqual(
    [out.length, out[0]?.props['data-id']],
    [1, 'SIB-4'],
    'the browser they signed out of'
  );
  t.ok(textOf(out[0]).includes('APB-0002'), 'and what still waits there');
  await press(inRow('APC-3', 'user-take-back')[0]);
  t.deepEqual(did('endOwnerBrowsers')[0]?.[2]?.ids, ['SIB-4'], 'taken back');
  t.equal(
    page.text('users-notice'),
    translate('en', 'users.done.takeBack', { name: 'Hoa Sample' }),
    'and said so'
  );
  page.unmount();

  const home = await mount('components/FirstSignIns.vue', {
    users: { users: [LATE, TAP], isCopy: false },
  });
  const late = home.page.byTest('first-late-passphrase');
  const link = [late[0]!, ...allNodes(late[0]!)].find((n) => n.tag === 'a');
  t.match(
    String(link?.props.href),
    /\/settings\/sign-ins\?person=APC-4$/,
    'Home: after a day, the new passphrase'
  );
  t.equal(home.page.byTest('first-tap').length, 1, 'the tap for the other');
  home.page.unmount();
  const none = await mount('components/FirstSignIns.vue', {
    users: { users: [PK], isCopy: false },
  });
  t.equal(
    none.page.byTest('first-sign-in').length,
    0,
    'Home: nothing to do for one that waits for passkeys'
  );
  none.page.unmount();
});

test('414 U3.1: the tap page after a forgotten password (339177b3’s S3-3)', async (t) => {
  const { page } = await mount(
    'pages/ConfirmApprover.vue',
    {
      userTap: {
        signIn: 'APC-9',
        name: 'Mai Sample',
        number: '4821',
        since: '2026-12-28T10:32:00.000Z',
        until: '2026-12-29T10:32:00.000Z',
        again: true,
        waitingApprovals: ['APR-0009'],
      },
    },
    { props: { id: 'APC-9' } }
  );
  t.ok(page.text('confirm-waiting').includes('APR-0009'), 'what it lets post');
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
    t.deepEqual(did('signOutMine'), [
      ['signOutMine', CASHIER_KEY, { keepalive: true }],
    ]);
    const s = ses().session;
    t.deepEqual([s.token, s.cashier, s.isPassword], [null, null, false]);
    t.equal(s.notice, say('till.who.out'));
    t.notOk([...kept.values()].some((v) => v.includes(CASHIER_KEY)));
    page.unmount();
  }
});

test('414 users: a sign-out the server wasn’t told of', async (t) => {
  // lib/leave afresh, bound to this file's imitated client; the one another
  // file loaded goes back at the end (pt1, 29 Dec: a cached module keeps the
  // client of whichever spec loaded it first).
  const leaveFile = require.resolve('../src/lib/leave');
  const before = require.cache[leaveFile];
  delete require.cache[leaveFile];
  // Each case: the till's Sign out, with what the server answers each try.
  const signOut = async (answers: (Error | object)[]) => {
    let n = 0;
    const till = await mount(
      'components/till/TillWho.vue',
      { signOutMine: () => answers[Math.min(n++, answers.length - 1)] },
      { who: 'cashier' }
    );
    const leaving =
      require('../src/lib/leave') as typeof import('../src/lib/leave');
    leaving.SIGN_OUT_RETRIES.splice(0, 3, 1, 1, 1);
    await till.page.click('till-sign-out');
    await waitFor(() => n >= Math.min(answers.length, 4) && n > 0);
    await settle(20);
    till.page.unmount();
    return { leaving, tries: till.did('signOutMine'), n };
  };
  const down = new ApiError(0, 'NETWORK', 'Failed to fetch');
  const busy = new ApiError(503, 'BUSY', 'busy');

  // Pacioli didn't answer twice, then took it: nothing to say.
  let r = await signOut([down, busy, { ended: ['SIB-1'] }]);
  t.deepEqual(
    [r.tries.length, r.leaving.untold.value],
    [3, null],
    'tried again until Pacioli took it; nothing to say'
  );
  t.ok(
    r.tries.every(([, key, opts]) => key === CASHIER_KEY && opts?.keepalive),
    'each try with keepalive, so a closed tab doesn’t lose it'
  );

  // A 401: that key had ended already.
  r = await signOut([new ApiError(401, 'UNAUTHORIZED', 'ended')]);
  t.deepEqual(
    [r.tries.length, r.leaving.untold.value],
    [1, null],
    'a 401 counts as done'
  );

  // Another refusal won't change by asking again: once, and said.
  r = await signOut([new ApiError(403, 'FORBIDDEN', 'a company route')]);
  t.deepEqual(
    [r.tries.length, r.leaving.untold.value],
    [1, { trying: false }],
    'a 403: not tried again, and the page says so'
  );

  // Never answered: four tries, then the sign-in page says so and offers it.
  r = await signOut([down]);
  t.deepEqual(
    [r.tries.length, r.leaving.untold.value],
    [4, { trying: false }],
    'four tries, then it is said'
  );
  t.notOk(
    [...kept.values()].some((v) => v.includes(CASHIER_KEY)),
    'the key kept for it is in no storage'
  );
  for (const lang of LANGS) {
    const page = (
      await mount(
        'pages/SignIn.vue',
        { signInHelp: { mode: 'source', password: true } },
        { lang, route: '/signin', who: 'nobody' }
      )
    ).page;
    t.ok(
      page
        .text('sign-out-untold')
        .includes(translate(lang, 'signin.signOutUntold')),
      `${lang}: the sign-in page says it`
    );
    t.ok(
      page
        .text('sign-out-again')
        .includes(translate(lang, 'signin.signOutAgain')),
      `${lang}: and offers it again`
    );
    page.unmount();
  }
  const again = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: { mode: 'source', password: true },
      signOutMine: { ended: ['SIB-1'] },
    },
    { route: '/signin', who: 'nobody' }
  );
  await again.page.click('sign-out-again');
  await waitFor(() => r.leaving.untold.value === null);
  await settle();
  t.deepEqual(
    again.did('signOutMine').map(([, key]) => key),
    [CASHIER_KEY],
    'Sign out again: the same key'
  );
  t.equal(again.page.byTest('sign-out-untold').length, 0, 'and it is gone');
  const told = again.page.byTest('sign-out-told')[0];
  t.deepEqual(
    [textOf(told ?? null).trim(), told?.props.role],
    [translate('en', 'signin.signOutTold'), 'status'],
    'Product/UX’s S2: it says Pacioli ended it, as a status'
  );
  again.page.unmount();
  const { leaving } = r;
  const SIGN_IN = { mode: 'source', password: true };

  // 339177b3's S3 (2): "Sign out again" stays said, and busy, until the answer.
  await signOut([down]);
  let answer: (v: unknown) => void = () => undefined;
  const slow = await mount(
    'pages/SignIn.vue',
    {
      signInHelp: SIGN_IN,
      signOutMine: () => new Promise((ok) => (answer = ok)),
    },
    { route: '/signin', who: 'nobody' }
  );
  // The press waits for its answer: held back until the checks below.
  const pressed = slow.page.click('sign-out-again');
  await settle();
  t.deepEqual(
    [
      leaving.untold.value,
      slow.page.byTest('sign-out-untold').length,
      slow.page.one('sign-out-again').props['aria-busy'],
    ],
    [{ trying: true }, 1, true],
    'S3: while it waits for Pacioli it is still said, and the button busy'
  );
  answer({ ended: ['SIB-1'] });
  await pressed;
  await waitFor(() => leaving.untold.value === null);
  await settle();
  t.deepEqual(
    [
      slow.page.byTest('sign-out-untold').length,
      slow.page.byTest('sign-out-told').length,
    ],
    [0, 1],
    'then, with the answer, that Pacioli ended it'
  );
  slow.page.unmount();

  // 339177b3's S3 (3): no answer at all is said after a while, and the
  // request goes on (in a large batch Pacioli answers late and still does it).
  leaving.SIGN_OUT_LATE.ms = 300;
  let late: (v: unknown) => void = () => undefined;
  const hang = await mount(
    'components/till/TillWho.vue',
    { signOutMine: () => new Promise((ok) => (late = ok)) },
    { who: 'cashier' }
  );
  await hang.page.click('till-sign-out');
  await settle();
  t.equal(leaving.untold.value, null, 'S3: nothing said before the time');
  await waitFor(() => leaving.untold.value !== null);
  t.deepEqual(
    [leaving.untold.value, hang.did('signOutMine').length],
    [{ trying: false }, 1],
    'S3: no answer: said after the time, the one request still going'
  );
  late({ ended: ['SIB-1'] });
  await waitFor(() => leaving.untold.value === null);
  t.equal(leaving.untold.value, null, 'and when the answer comes, it goes');
  hang.page.unmount();
  leaving.SIGN_OUT_LATE.ms = 10_000;

  // 339177b3's S3 (4): a shared computer. One person's sign-out isn't told;
  // the next person in the same tab signs out, and that one is: the first
  // stays said, and "Sign out again" tells the first.
  await signOut([down]);
  const next = await mount(
    'components/till/TillWho.vue',
    { signOutMine: { ended: ['SIB-2'] } },
    { who: 'cashier' }
  );
  ses().signIn(
    VIEWER_KEY,
    'Mai Sample',
    'cashier',
    { id: 'CSH-2', fullName: 'Mai Sample' },
    null,
    false,
    true
  );
  await next.page.click('till-sign-out');
  await waitFor(() => next.did('signOutMine').length > 0);
  await settle(20);
  t.deepEqual(
    [next.did('signOutMine').map(([, key]) => key), leaving.untold.value],
    [[VIEWER_KEY], { trying: false }],
    'S3: the next one’s sign-out doesn’t take the first one’s warning away'
  );
  next.page.unmount();
  const both = await mount(
    'pages/SignIn.vue',
    { signInHelp: SIGN_IN, signOutMine: { ended: ['SIB-1'] } },
    { route: '/signin', who: 'nobody' }
  );
  await both.page.click('sign-out-again');
  await waitFor(() => leaving.untold.value === null);
  t.deepEqual(
    both.did('signOutMine').map(([, key]) => key),
    [CASHIER_KEY],
    'Sign out again tells the first one (the next was told already)'
  );
  both.page.unmount();

  // 339177b3's A: on a link that still doesn't answer, "Sign out again" is
  // busy for SIGN_OUT_LATE at most, and can be pressed again; its request
  // goes on, and the first answer that comes ends it.
  leaving.SIGN_OUT_LATE.ms = 300;
  const held: ((v: unknown) => void)[] = [];
  const hold = () => new Promise((ok) => held.push(ok));
  const firstTry = await mount(
    'components/till/TillWho.vue',
    { signOutMine: hold },
    { who: 'cashier' }
  );
  await firstTry.page.click('till-sign-out');
  await waitFor(() => leaving.untold.value !== null);
  firstTry.page.unmount();
  const stuck = await mount(
    'pages/SignIn.vue',
    { signInHelp: SIGN_IN, signOutMine: hold },
    { route: '/signin', who: 'nobody' }
  );
  void stuck.page.click('sign-out-again');
  await settle();
  t.equal(stuck.page.one('sign-out-again').props['aria-busy'], true, 'A: busy');
  await waitFor(() => leaving.untold.value?.trying === false);
  await settle();
  t.deepEqual(
    [leaving.untold.value, stuck.page.one('sign-out-again').props['aria-busy']],
    [{ trying: false }, undefined],
    'A: after SIGN_OUT_LATE still said, and the button can be pressed again'
  );
  void stuck.page.click('sign-out-again');
  await settle();
  t.equal(
    stuck.did('signOutMine').length,
    2,
    'A: pressed again, while the earlier request goes on'
  );
  held[0]({ ended: ['SIB-1'] });
  // At once, well before the busy time of the second press ends.
  await settle();
  t.deepEqual(
    [
      stuck.page.byTest('sign-out-untold').length,
      stuck.page.byTest('sign-out-told').length,
    ],
    [0, 1],
    'A: the first answer that comes (here the sign-out’s own) ends it, and says so'
  );
  for (const ok of held) ok({ ended: [] });
  stuck.page.unmount();
  leaving.SIGN_OUT_LATE.ms = 10_000;

  // 339177b3's B: that sentence is over once somebody signs in, or out with
  // a key, which tells Pacioli nothing.
  t.equal(leaving.toldAgain.value, true, 'B: said after it took');
  ses().signIn('made-up-key', 'Sample Owner', 'approver', null, 'owner');
  t.equal(leaving.toldAgain.value, false, 'B: over once somebody signs in');
  leaving.toldAgain.value = true;
  leaving.leave();
  const after = await mount(
    'pages/SignIn.vue',
    { signInHelp: SIGN_IN },
    { route: '/signin', who: 'nobody' }
  );
  t.deepEqual(
    [after.page.byTest('sign-out-told').length, leaving.untold.value],
    [0, null],
    'B: a sign-out with a key says nothing of an earlier one'
  );
  after.page.unmount();
  leaving.SIGN_OUT_RETRIES.splice(0, 3, 500, 1000, 2000);
  if (before) require.cache[leaveFile] = before;
  else delete require.cache[leaveFile];
});

test('414 U3.2b: an approver’s own new password, with passkeys on, is said first', async (t) => {
  for (const [who, wait, shown] of [
    ['approver', { waits: false, name: 'Lan Sample', byPasskey: true }, 1],
    ['approver', { waits: false, name: 'Lan Sample' }, 0],
    ['cashier', { waits: false, name: 'Lan Sample', byPasskey: true }, 0],
  ] as const) {
    const { page, did } = await mount(
      'components/MyPassword.vue',
      { myWait: wait },
      { who }
    );
    await settle();
    t.equal(
      page.byTest('my-password-passkeys').length,
      shown,
      `${who}${'byPasskey' in wait ? ', passkeys on' : ''}: ${
        shown ? 'said before the change' : 'nothing'
      }`
    );
    if (shown)
      t.equal(
        page.text('my-password-passkeys'),
        translate('en', 'myPassword.passkeysAgain')
      );
    t.equal(did('myWait').length, who === 'approver' ? 1 : 0);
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

test('414 U3.2b: a new passphrase names the server’s list, read again, and sends it (339177b3’s m5, m6)', async (t) => {
  const lan = {
    ...person('APC-3', 'Lan Sample'),
    kind: 'approver' as const,
  };
  const kim = {
    ...person('APC-4', 'Kim Sample', { password: 'waits' }),
    kind: 'approver' as const,
  };
  const vy = {
    ...person('APC-5', 'Vy Sample', { password: 'waits' }),
    kind: 'approver' as const,
  };
  const documents = {
    'APR-0001': { schemaName: 'JournalEntry', name: 'JV-1001' },
    'APR-0002': { schemaName: 'JournalEntry', name: 'JV-1002' },
    'APR-0003': { schemaName: 'JournalEntry', name: 'JV-1003' },
  };
  // What lapses changes between opening the page and the press.
  let reads = 0;
  const { page, did } = await mount(
    'components/UsersPeople.vue',
    people([lan, kim, vy], {
      users: () => ({
        users: [lan, kim, vy],
        isCopy: false,
        passkeysOn: true,
        approvalDocuments: documents,
        passphraseLapses: {
          'APC-3': ++reads > 1 ? ['APR-0001', 'APR-0002'] : ['APR-0001'],
          'APC-4': ['APR-0003'],
          'APC-5': [],
        },
      }),
      userPassphrase: new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
        change: 'CHG-000011',
        confirmOn: 'https://approve.example.test',
      }),
    })
  );
  const rowOf = (id: string) =>
    page.byTest('user-row').find((r) => r.props['data-id'] === id)!;
  const pressOn = (id: string) =>
    press(
      allNodes(rowOf(id)).find(
        (n) => n.props['data-test'] === 'user-passphrase'
      )
    );
  await pressOn('APC-3');
  await settle();
  t.ok(
    page.text('users-asked').includes('JV-1002 (APR-0002)'),
    'm6: the list read again when the question opens names what came since'
  );
  await page.click('users-asked-yes');
  await settle();
  t.deepEqual(
    did('userPassphrase').pop()?.[3]?.lapses,
    ['APR-0001', 'APR-0002'],
    'm5: the press sends the list it named'
  );
  // A passphrase nobody used yet: asked first only when something lapses.
  await pressOn('APC-4');
  await settle();
  t.equal(page.byTest('users-asked').length, 1, 'Kim: something lapses, asked');
  t.ok(page.text('users-asked').includes('JV-1003 (APR-0003)'), 'and named');
  await page.click('users-asked-yes');
  await settle();
  t.deepEqual(
    did('userPassphrase').pop()?.[3]?.lapses,
    ['APR-0003'],
    'sent with it'
  );
  const before = did('userPassphrase').length;
  await pressOn('APC-5');
  await settle();
  t.equal(
    did('userPassphrase').length,
    before + 1,
    'Vy: nothing lapses, at once'
  );
  t.deepEqual(did('userPassphrase').pop()?.[3]?.lapses, [], 'naming nothing');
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
