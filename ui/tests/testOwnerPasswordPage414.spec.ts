/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-var-requires */
/**
 * Issue 414 on the owner's pages: signing in with a name and a password, the
 * wait after too many tries, which company, the owner's own password under
 * Sign-ins with its browsers, and the password asked for once more. The server
 * is mocked; every name, key and password is made up.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/apiError';
import type { Lang } from '../src/lib/i18n';
import { translate, translateCount } from '../src/lib/i18n';
import { waitOf } from '../src/lib/ownerAccount';
import { answered, asking, withPassword } from '../src/lib/passwordAgain';
import { forgetCompiled, forgetPageMocks, mountPage, settle } from './sfc';
import type { TestNode } from './sfc';

type Any = any;
const src = path.resolve(__dirname, '../src');
const KEY = 'made-up-owner-key-of-the-page-test';
const BROWSER_KEY = `pacioli-owner-${'0'.repeat(62)}4a`;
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
function openAt(isSecureContext: boolean) {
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
      isSecureContext,
    },
  });
}
openAt(true);
if (typeof navigator === 'undefined')
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: { language: 'en' },
  });

const ses = () =>
  require('../src/lib/session') as typeof import('../src/lib/session');
const refusal = (status: number, code: string, details?: unknown) =>
  new ApiError(status, code, 'the server said so', details);
const type = (n: TestNode | null, value: string) => {
  for (const f of [n?.props.onInput].flat())
    if (typeof f === 'function') f({ target: { value } });
};
const send = async (n: TestNode | undefined) => {
  await (n?.props.onSubmit as Any)({ preventDefault: () => undefined });
  await settle();
};

const SIGNED_IN = {
  company: 'main',
  kind: 'owner',
  name: 'Sample Owner',
  browser: 'SIB-1',
  token: BROWSER_KEY,
  wrongTries: 0,
};
const ACCOUNT = {
  exists: false,
  isCopy: false,
  name: 'Sample Owner',
  setAt: null,
  wrongTries: 0,
  unknownNamesTried: 0,
  openApprovals: [],
  browsers: [],
  signedOut: [],
};
const browser = (id: string, more: Any = {}) => ({
  id,
  madeAt: '2026-12-26T09:05:00.000Z',
  seenAt: '2026-12-27T11:20:00.000Z',
  isThis: false,
  openApprovals: [],
  ...more,
});

const whenIs = (at: string): string =>
  (require('../src/lib/format') as typeof import('../src/lib/format')).when(at);
const signedOut = (
  id: string,
  openApprovals: string[],
  endedAt: string | null = '2026-12-27T10:00:00.000Z'
) => ({ id, madeAt: '2026-12-26T09:05:00.000Z', endedAt, openApprovals });

/** Each answer by its call's name: a value, an error, or what makes one. */
function mocks(answers: Any, calls: [string, ...Any[]][]) {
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
  return {
    'lib/setupGate': { mainRefusal: () => Promise.resolve(null) },
    'lib/useApi': {
      api,
      token: () => ses().session.token,
      handleError: (e: Any) => `said: ${String(e.code)}`,
    },
  } as Any;
}
async function signInPage(answers: Any, lang: Lang = 'en', route = '/signin') {
  forgetCompiled();
  ses().signOut();
  ses().session.lang = lang;
  const calls: [string, ...Any[]][] = [];
  const page = await mountPage(path.join(src, 'pages/SignIn.vue'), {
    route,
    mocks: mocks(
      {
        signInHelp: { mode: 'source', password: true },
        session: { role: 'approver', device: null },
        ...answers,
      },
      calls
    ),
  });
  await settle();
  const fill = async (name: string, password: string) => {
    type(page.one('signin-user'), name);
    type(page.one('signin-password'), password);
    await settle();
    await send(page.byTest('signin-with-password')[0]);
  };
  const tried = () => calls.filter(([n]) => n === 'passwordSignIn');
  return { page, calls, fill, tried };
}

test('414 page: a name and a password, in every language', async (t) => {
  for (const lang of LANGS) {
    const { page, fill, tried } = await signInPage(
      { passwordSignIn: SIGNED_IN },
      lang,
      '/signin?next=/approvals'
    );
    const field = page.one('signin-password')!.props;
    t.deepEqual(
      [
        page.one('signin-user')!.props.autocomplete,
        field.type,
        field.autocomplete,
      ],
      ['username', 'password', 'current-password'],
      `${lang}: a password manager can fill it`
    );
    t.equal(page.byTest('token').length, 0, 'no key is asked for');
    await page.click('signin-password-show');
    t.equal(page.one('signin-password')!.props.type, 'text', 'Show shows it');
    t.equal(
      page.text('signin-password-show'),
      translate(lang, 'password.hide')
    );
    await fill(' Sample Owner ', PASSWORD);
    t.deepEqual(
      tried(),
      [['passwordSignIn', { name: 'Sample Owner', password: PASSWORD }]],
      'sent once, the name trimmed, the password as typed'
    );
    const { session } = ses();
    t.deepEqual(
      [session.token, session.name, session.role, page.route().fullPath],
      [BROWSER_KEY, 'Sample Owner', 'approver', '/approvals'],
      'in, where the owner wanted to go'
    );
    t.ok(ses().isPasswordSignIn() && ses().isOwnerSignIn(), 'as the owner');
    t.notOk(
      [...kept.values()].some((v) => v.includes(PASSWORD)),
      'the browser keeps no password'
    );
    page.unmount();
  }
});

test('414 page: refused, and the wait', async (t) => {
  for (const lang of LANGS) {
    let answer: Any = refusal(401, 'SIGN_IN_REFUSED');
    const { page, fill, tried } = await signInPage(
      { passwordSignIn: () => answer },
      lang
    );
    await fill('', PASSWORD);
    t.equal(
      page.text('signin-password-error'),
      translate(lang, 'signin.needName')
    );
    await fill('Sample Owner', '');
    t.equal(
      page.text('signin-password-error'),
      translate(lang, 'signin.password.need')
    );
    t.equal(tried().length, 0, `${lang}: nothing sent without both`);
    await fill('Sample Owner', 'wrong');
    t.equal(page.text('signin-password-error'), 'said: SIGN_IN_REFUSED');
    answer = refusal(429, 'SIGN_IN_WAIT', { waitSeconds: 2 });
    await fill('Sample Owner', 'wrong');
    t.equal(
      page.text('signin-password-error'),
      translate(lang, 'signin.password.wait', { n: 2 })
    );
    t.equal(
      page.text('signin-password-submit'),
      translate(lang, 'signin.password.waitButton', { n: 2 })
    );
    await fill('Sample Owner', PASSWORD);
    t.equal(tried().length, 2, 'nothing is sent while it lasts');
    page.unmount();
  }
  t.equal(waitOf(refusal(429, 'SIGN_IN_WAIT', { waitSeconds: 900 })), 60);
  t.equal(waitOf(refusal(401, 'SIGN_IN_REFUSED')), 0);
});

test('414 page: the same name and password in two companies', async (t) => {
  const { page, fill, tried } = await signInPage({
    passwordSignIn: (body: Any) =>
      body.company
        ? { ...SIGNED_IN, company: body.company }
        : {
            chooseFrom: [
              { id: 'main', name: 'Synthetic One' },
              { id: 'two', name: 'Synthetic Two' },
            ],
            wrongTries: 3,
          },
  });
  await fill('Sample Owner', PASSWORD);
  t.equal(page.text('signin-company'), 'Synthetic One Synthetic Two');
  t.notOk(ses().session.token, 'nobody is in yet');
  await page.clickWhere('data-company', 'two');
  t.equal(tried()[1][1].company, 'two', 'the one that was pressed');
  t.equal(ses().session.token, BROWSER_KEY);
  t.equal(ses().session.wrongTries, 3, 'the tries before are still told');
  page.unmount();
});

test('414 page: when the key is asked for, as before', async (t) => {
  for (const [what, help, secure] of [
    ['nobody has a password', { mode: 'source', password: false }, true],
    ['an older server', { mode: 'source' }, true],
    ['the server gives no help', refusal(404, 'NOT_FOUND'), true],
    ['the way there is not private', { mode: 'source', password: true }, false],
  ] as const) {
    openAt(secure);
    const { page } = await signInPage({ signInHelp: help });
    t.equal(page.byTest('token').length, 1, `${what}: the key`);
    t.equal(page.byTest('signin-password').length, 0, 'no password field');
    page.unmount();
  }
  openAt(true);
  const { page } = await signInPage({});
  await page.click('signin-use-key');
  t.equal(page.byTest('token').length, 1, 'the key, for who wants it');
  await page.click('signin-use-password');
  t.equal(page.byTest('signin-password').length, 1, 'and back');
  page.unmount();
});

async function ownerSection(key: string, answers: Any, lang: Lang = 'en') {
  forgetCompiled();
  ses().signIn(key, 'Sample Owner', 'approver', null, 'owner');
  ses().session.lang = lang;
  const calls: [string, ...Any[]][] = [];
  const page = await mountPage(path.join(src, 'components/OwnerAccount.vue'), {
    mocks: mocks({ ownerAccount: ACCOUNT, ...answers }, calls),
  });
  await settle();
  const sent = (name: string) => calls.filter(([n]) => n === name);
  return { page, sent };
}

test('414 page: the owner makes their password with the key', async (t) => {
  for (const lang of LANGS) {
    const { page, sent } = await ownerSection(
      KEY,
      {
        prepareOwnerAccount: { ticket: 'made-up-ticket' },
        makeOwnerAccount: { name: 'Sample Owner' },
      },
      lang
    );
    await page.click('owner-account-open');
    t.equal(page.byTest('owner-present').length, 0, `${lang}: none before`);
    t.ok(
      page
        .text('owner-account-form')
        .includes(translate(lang, 'password.ownBrowser')),
      'it says where to type it'
    );
    await send(page.byTest('owner-account-form')[0]);
    t.equal(sent('prepareOwnerAccount').length, 0, 'nothing sent when empty');
    type(page.one('owner-password'), PASSWORD);
    await settle();
    await send(page.byTest('owner-account-form')[0]);
    t.deepEqual(sent('prepareOwnerAccount')[0].slice(1), [
      KEY,
      { password: PASSWORD },
    ]);
    const made = sent('makeOwnerAccount')[0][2];
    t.deepEqual(
      [made.ticket, made.approverId, made.approverKind],
      ['made-up-ticket', 'Sample Owner', 'human']
    );
    t.notOk(JSON.stringify(made).includes(PASSWORD), 'the act has no password');
    t.equal(
      page.text('owner-account-notice'),
      translate(lang, 'ownerAccount.made', { name: 'Sample Owner' })
    );
    t.equal(page.byTest('owner-account-sign-out').length, 1, 'the next step');
    page.unmount();
  }
});

test('414 page: making the name says first what it changes for the key (CH)', async (t) => {
  for (const lang of LANGS) {
    for (const name of [null, 'Sample Owner']) {
      const { page } = await ownerSection(
        KEY,
        { ownerAccount: { ...ACCOUNT, name } },
        lang
      );
      await page.click('owner-account-open');
      const said = page.byTest('owner-account-name-sets');
      t.deepEqual(
        [said.length, said.length ? page.text('owner-account-name-sets') : ''],
        name ? [0, ''] : [1, translate(lang, 'ownerAccount.nameSets')],
        `${lang}: ${
          name
            ? 'a name recorded: nothing changes'
            : 'no name yet: said before saving'
        }`
      );
      page.unmount();
    }
  }
});

test('414 page: a refused password stands at its field', async (t) => {
  for (const [reason, key] of [
    ['short', 'password.short'],
    ['guessable', 'password.guessable'],
  ]) {
    const { page, sent } = await ownerSection(KEY, {
      prepareOwnerAccount: refusal(400, 'VALIDATION_ERROR', {
        field: 'password',
        reason,
      }),
    });
    await page.click('owner-account-open');
    type(page.one('owner-password'), 'short');
    await settle();
    await send(page.byTest('owner-account-form')[0]);
    t.ok(
      page.text('owner-account-form').includes(translate('en', key, { n: 12 })),
      reason
    );
    t.equal(page.byTest('owner-account-error').length, 0, 'said once');
    t.equal(sent('makeOwnerAccount').length, 0, 'and nothing was made');
    page.unmount();
  }
});

test('414 page: ending a browser names what lapses, first', async (t) => {
  for (const lang of LANGS) {
    const { page, sent } = await ownerSection(
      BROWSER_KEY,
      {
        ownerAccount: {
          ...ACCOUNT,
          exists: true,
          setAt: '2026-12-01T02:00:00.000Z',
          wrongTries: 7,
          openApprovals: ['AP-0007'],
          browsers: [
            browser('SIB-1', { isThis: true }),
            browser('SIB-2', { openApprovals: ['AP-0007'] }),
            browser('SIB-3'),
          ],
        },
        endOwnerBrowsers: (_: string, body: Any) => ({ ended: body.ids }),
      },
      lang
    );
    t.equal(
      page.text('owner-account-tries'),
      translateCount(lang, 'ownerAccount.tries', 7),
      `${lang}: the wrong tries`
    );
    t.equal(page.byTest('owner-browser').length, 3);
    t.equal(page.byTest('owner-browser-end').length, 2, 'not the one in use');
    await page.click('owner-browser-end');
    t.equal(sent('endOwnerBrowsers').length, 0, 'asked before');
    t.ok(page.text('owner-browser-end-asked').includes('AP-0007'));
    await page.click('owner-browser-keep');
    t.equal(sent('endOwnerBrowsers').length, 0, 'kept: nothing ends');
    await page.click('owner-browser-end');
    await page.click('owner-browser-end-yes');
    const { ids, approverKind, reason } = sent('endOwnerBrowsers')[0][2];
    t.deepEqual([ids, approverKind, !!reason], [['SIB-2'], 'human', true]);
    t.equal(
      page.text('owner-account-notice'),
      translateCount(lang, 'ownerAccount.ended', 1)
    );
    page.unmount();
  }
});

test('414 page: a changed password asks for the present one', async (t) => {
  const { page, sent } = await ownerSection(BROWSER_KEY, {
    ownerAccount: { ...ACCOUNT, exists: true, setAt: '2026-12-01T02:00:00Z' },
    changeOwnerPassword: refusal(400, 'VALIDATION_ERROR', {
      field: 'present',
      reason: 'wrong',
    }),
  });
  await page.click('owner-account-open');
  type(page.one('owner-password'), PASSWORD);
  await settle();
  await send(page.byTest('owner-account-form')[0]);
  t.equal(sent('changeOwnerPassword').length, 0, 'not without it');
  type(page.one('owner-present'), 'not mine');
  await settle();
  await send(page.byTest('owner-account-form')[0]);
  t.deepEqual(sent('changeOwnerPassword')[0][2], {
    present: 'not mine',
    password: PASSWORD,
  });
  t.ok(
    page.text('owner-account-form').includes(translate('en', 'password.wrong'))
  );
  page.unmount();
});

test('414 page: a new password says first what still posts', async (t) => {
  for (const lang of LANGS)
    for (const open of [[], ['AP-0007', 'APB-0002']]) {
      const { page } = await ownerSection(
        BROWSER_KEY,
        {
          ownerAccount: {
            ...ACCOUNT,
            exists: true,
            setAt: '2026-12-01T02:00:00Z',
            openApprovals: ['AP-0001', ...open],
            browsers: [
              browser('SIB-1', { isThis: true, openApprovals: ['AP-0001'] }),
              browser('SIB-2', { openApprovals: open }),
            ],
          },
        },
        lang
      );
      await page.click('owner-account-open');
      if (!open.length)
        t.equal(page.byTest('owner-account-still-posts').length, 0);
      else {
        const said = page.text('owner-account-still-posts');
        t.ok(
          said.includes(translateCount(lang, 'ownerAccount.stillPosts', 2)),
          `${lang}: said before it is changed`
        );
        t.ok(open.every((id) => said.includes(id)));
        t.notOk(said.includes('AP-0001'), 'not what was approved in this one');
      }
      page.unmount();
    }
});

test('414 page: what a signed-out browser approved is named', async (t) => {
  for (const lang of LANGS)
    for (const [bearer, gone] of [
      [BROWSER_KEY, ['AP-0011', 'APB-0004']],
      [BROWSER_KEY, []],
      [KEY, ['AP-0011', 'APB-0004']],
    ] as [string, string[]][]) {
      const { page } = await ownerSection(
        bearer,
        {
          ownerAccount: {
            ...ACCOUNT,
            exists: true,
            setAt: '2026-12-01T02:00:00Z',
            openApprovals: ['AP-0001', 'AP-0007', ...gone],
            browsers: [
              browser('SIB-1', {
                isThis: bearer !== KEY,
                openApprovals: ['AP-0001'],
              }),
              browser('SIB-2', { openApprovals: ['AP-0007'] }),
            ],
            signedOut: gone.map((id) => signedOut(`SIB-${id}`, [id])),
          },
        },
        lang
      );
      await page.click('owner-account-open');
      const says = page.byTest('owner-account-gone-still-posts').length;
      if (bearer === KEY) {
        t.equal(says, 0);
        const said = page.text('owner-account-lapses');
        t.ok(
          said.includes(translateCount(lang, 'ownerAccount.anewLapses', 4)),
          `${lang}: made anew with the key, all of it lapses`
        );
        t.ok(gone.every((id) => said.includes(id)));
      } else if (!gone.length) t.equal(says, 0, 'nothing to say');
      else {
        const said = page.text('owner-account-gone-still-posts');
        t.ok(
          said.includes(translateCount(lang, 'ownerAccount.goneStillPosts', 2)),
          `${lang}: a new password doesn't take it back, and what does`
        );
        t.ok(gone.every((id) => said.includes(id)));
        t.notOk(/AP-0001|AP-0007/.test(said), 'only what has no End');
      }
      page.unmount();
    }
});

test('414 page: what a signed-out browser approved is taken back', async (t) => {
  for (const lang of LANGS)
    for (const [bearer, exists] of [
      [BROWSER_KEY, true],
      [KEY, false],
    ] as [string, boolean][]) {
      let lapsed: string[] = [];
      const { page, sent } = await ownerSection(
        bearer,
        {
          ownerAccount: {
            ...ACCOUNT,
            exists,
            openApprovals: ['AP-0011', 'APB-0004', 'AP-0012'],
            signedOut: [
              signedOut('SIB-5', ['AP-0011', 'APB-0004']),
              signedOut('SIB-6', ['AP-0012'], null),
            ],
          },
          endOwnerBrowsers: () => ({ ended: [], lapsed }),
        },
        lang
      );
      const rows = page.byTest('owner-signed-out-browser').length;
      t.equal(rows, 2, `${lang}: also when no password is made: ${!exists}`);
      const said = page.text('owner-signed-out');
      for (const key of [
        'ownerAccount.signedOut',
        'ownerAccount.signedOut.how',
      ])
        t.ok(said.includes(translate(lang, key)), key);
      t.ok(
        said.includes(
          translate(lang, 'ownerAccount.signedOut.unused', {
            at: whenIs('2026-12-26T09:05:00.000Z'),
          })
        ),
        'one that ended by itself says so'
      );
      for (const id of ['AP-0011', 'APB-0004', 'AP-0012'])
        t.ok(said.includes(id), id);

      await page.click('owner-take-back');
      t.equal(sent('endOwnerBrowsers').length, 0, 'asked first');
      const asked = page.text('owner-browser-end-asked');
      t.ok(asked.includes(translate(lang, 'ownerAccount.takeBackTitle')));
      t.ok(asked.includes('AP-0011') && !asked.includes('AP-0012'));
      await page.click('owner-browser-keep');
      t.equal(sent('endOwnerBrowsers').length, 0, 'left as it is');
      for (const [now, words] of [
        [
          ['AP-0011', 'APB-0004'],
          translateCount(lang, 'ownerAccount.takenBack', 2),
        ],
        [[], translate(lang, 'ownerAccount.takenBackNone')],
      ] as [string[], string][]) {
        lapsed = now;
        await page.click('owner-take-back');
        await page.click('owner-browser-end-yes');
        t.equal(page.text('owner-account-notice'), words);
      }
      const { ids, approverKind, reason } = sent('endOwnerBrowsers')[0][2];
      t.deepEqual(
        [ids, approverKind, reason],
        [['SIB-5'], 'human', translate(lang, 'ownerAccount.reason.takeBack')]
      );
      page.unmount();
    }
});

test('414 page: a decision whose browser an older Pacioli dropped', async (t) => {
  for (const [effectiveStatus, asksAgain] of [
    ['posted', 0],
    ['unverifiable', 1],
  ] as const) {
    forgetCompiled();
    ses().session.lang = 'en';
    const page = await mountPage(
      path.join(src, 'components/DecisionRecord.vue'),
      {
        props: {
          effectiveStatus,
          decision: {
            decision: 'approve',
            approverId: 'Sample Owner',
            approverKind: 'human',
            reason: 'synthetic',
            decidedAt: '2026-12-01T02:00:00Z',
            signatureValid: true,
            signatureCheck: 'browserDropped',
          },
        },
        mocks: mocks({}, []),
      }
    );
    await settle();
    const said = page.text('decision');
    t.ok(said.includes(translate('en', 'decision.signatureValid')));
    t.ok(said.includes(translate('en', 'decision.signatureBrowserDropped')));
    t.notOk(said.includes(translate('en', 'decision.signatureUnknown')));
    t.equal(
      page.byTest('decision-ask-again').length,
      asksAgain,
      effectiveStatus
    );
    page.unmount();
  }
});

test('414 page: no password for a copy, nor where the way is not private', async (t) => {
  const copy = await ownerSection(KEY, {
    ownerAccount: { ...ACCOUNT, isCopy: true },
  });
  t.equal(copy.page.byTest('owner-account-copy').length, 1);
  t.equal(copy.page.byTest('owner-account-open').length, 0);
  copy.page.unmount();
  openAt(false);
  const open = await ownerSection(KEY, {});
  t.equal(open.page.byTest('owner-account-not-private').length, 1);
  t.equal(open.page.byTest('owner-account-open').length, 0);
  open.page.unmount();
  openAt(true);
});

test('414 page: the password once more, then what was wanted', async (t) => {
  let given = false;
  const got: string[] = [];
  const call = withPassword(async (what: string) => {
    got.push(what);
    if (!given) throw refusal(403, 'PASSWORD_AGAIN');
    return `done ${what}`;
  });
  const first = call('one');
  await settle();
  t.ok(asking.open, 'it asks');
  given = true;
  answered(true);
  t.equal(await first, 'done one');
  t.deepEqual([got, asking.open], [['one', 'one'], false], 'tried once more');

  given = false;
  const second = call('two').catch((e: Any) => String(e.code));
  await settle();
  answered(false);
  t.equal(await second, 'PASSWORD_AGAIN', '"Not now" is a refusal');
  t.equal(got.length, 3, 'and nothing is tried again');

  const other = withPassword(() => Promise.reject(refusal(403, 'KEY_ITSELF')));
  t.equal(await other().catch((e: Any) => String(e.code)), 'KEY_ITSELF');
  t.notOk(asking.open, 'another refusal asks for nothing');
});

test('414 page: what needs the key itself says so where its form would stand', async (t) => {
  const company = {
    id: 'main',
    name: 'Synthetic One',
    country: 'Vietnam',
    currency: 'VND',
    current: true,
  };
  const answers = {
    ownerAccount: ACCOUNT,
    credentials: { credentials: [] },
    approvalSettings: { settings: { ownerApproverName: 'Sample Owner' } },
    cashiers: { cashiers: [], oldUntil: '2027-01-15' },
    users: { users: [], isCopy: false },
    agentAccess: { company: { keyInUseAt: null } },
    companies: {
      owner: true,
      companies: [company],
      broken: [],
      archived: [],
      countries: [],
    },
  };
  for (const [file, route, form] of [
    ['Credentials', '/settings/sign-ins', 'credentials-new'],
    ['Companies', '/companies', 'companies-new'],
  ])
    for (const lang of LANGS)
      for (const key of [KEY, BROWSER_KEY]) {
        forgetCompiled();
        ses().signIn(key, 'Sample Owner', 'approver', null, 'owner');
        ses().session.lang = lang;
        const page = await mountPage(path.join(src, `pages/${file}.vue`), {
          route,
          mocks: mocks(answers, []),
        });
        await settle();
        const withKey = key === KEY;
        t.deepEqual(
          [page.byTest(form).length, page.text('key-itself')],
          withKey ? [1, ''] : [0, translate(lang, 'password.keyItself')],
          `${file}, ${lang}: ${withKey ? 'the form' : 'the words, no form'}`
        );
        page.unmount();
      }
});

test('414 page: the way to it from Home, once the key let the owner in', async (t) => {
  const made = { ...ACCOUNT, exists: true, setAt: '2026-12-01T02:00:00Z' };
  for (const [what, key, ownerAccount, secure, shown] of [
    ['no password yet', KEY, ACCOUNT, true, 1],
    ['there is one', KEY, made, true, 0],
    ['a copy', KEY, { ...ACCOUNT, isCopy: true }, true, 0],
    ['signed in with it', BROWSER_KEY, ACCOUNT, true, 0],
    ['the way is not private', KEY, ACCOUNT, false, 0],
    ['it could not be read', KEY, refusal(500, 'X'), true, 0],
  ] as const) {
    openAt(secure);
    forgetCompiled();
    ses().signIn(key, 'Sample Owner', 'approver', null, 'owner');
    ses().session.lang = 'en';
    const page = await mountPage(
      path.join(src, 'components/OwnerPasswordNotice.vue'),
      { mocks: mocks({ ownerAccount }, []) }
    );
    await settle();
    t.equal(page.byTest('home-make-password').length, shown, what);
    page.unmount();
  }
  openAt(true);
  const forms: number[] = [];
  for (const [start, ownerAccount] of [
    [true, ACCOUNT],
    [false, ACCOUNT],
    [true, made],
  ] as const) {
    forgetCompiled();
    const page = await mountPage(
      path.join(src, 'components/OwnerAccount.vue'),
      { props: { start }, mocks: mocks({ ownerAccount }, []) }
    );
    await settle();
    forms.push(page.byTest('owner-account-form').length);
    page.unmount();
  }
  t.deepEqual(forms, [1, 0, 0], 'the form is open only from Home, and once');
});

test('414 page: closed', (t) => {
  ses().signOut();
  forgetCompiled();
  forgetPageMocks();
  if (windowBefore) Object.defineProperty(g, 'window', windowBefore);
  else delete g.window;
  t.end();
});
