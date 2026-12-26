/**
 * Issue 365 on the owner's pages: whose sign-in doesn't count any more, on
 * Home and under Sign-ins; "Make a new one", which ends the old one in the
 * same step; how many people another owner's key would lock out; and what an
 * approval says that was given with such a sign-in. The server is mocked, and
 * every name and token is made up.
 */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import type { Credential } from '../src/lib/credentials';
import {
  credentialRefusalKey,
  isCredentialTokenInvalid,
} from '../src/lib/credentials';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { ownAgainKey } from '../src/lib/ownDraft';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const TOKEN = `pacioli-approver-${'0'.repeat(62)}bc`;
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

const signIn = (id: string, fullName: string, more: Any = {}): Credential => ({
  id,
  kind: 'approver',
  fullName,
  madeAt: `2026-11-0${id.slice(-1)}T03:00:00.000Z`,
  madeBy: 'Sample Owner',
  revokedAt: null,
  revokedBy: null,
  revokeReason: null,
  openApprovals: [],
  ...more,
});
const ANN = signIn('APC-0001', 'Sample Ann', {
  doesNotCount: 'unverified',
  openApprovals: ['APR-0007'],
  rules: ['R1'],
  rulesLeftEmpty: ['R1'],
});
const BO = signIn('APC-0002', 'Sample Bo');
const CY = signIn('APC-0003', 'Sample Cy', { doesNotCount: 'revoked' });
const DEE = signIn('APC-0004', 'Sample Dee', {
  revokedAt: '2026-12-01T03:00:00.000Z',
});

function mocks(answer: Any, calls: [string, Any][] = []) {
  const api = {
    credentials: async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    },
    approvalSettings: async () => ({ settings: { ownerApproverName: 'O' } }),
    newCredential: async (_: string, body: Any) => {
      calls.push(['make', body]);
      return {
        credential: signIn('APC-0009', body.fullName),
        token: TOKEN,
        lapsed: [
          {
            id: 'APR-0007',
            kind: 'approval',
            schemaName: 'JournalEntry',
            name: 'JV-1',
          },
        ],
      };
    },
    revokeCredential: async (_: string, id: string) => {
      calls.push(['revoke', id]);
      return { credential: ANN, lapsed: [] };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': {
      api,
      token: () => 'made-up-owner-key',
      handleError: (e: unknown) => String(e),
    },
  } as Any;
}
function asOwner(lang: Lang = 'en', credential = 'owner') {
  ses().signIn('made-up-key', 'Sample Owner', 'approver', null, credential);
  Object.assign(ses().session, { lang, companyView: null });
}
const mount = (file: string, answer: Any, more: Any = {}, calls?: Any) =>
  mountPage(path.join(src, file), { mocks: mocks(answer, calls), ...more });
const type = (n: TestNode | undefined, value: string) => {
  for (const key of ['onInput', 'onUpdate:modelValue'])
    for (const f of [n?.props[key]].flat())
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
};

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`365 page: on Home, in ${lang}`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const home = async (answer: Any) => {
      const page = await mount('components/SignInsNotice.vue', answer);
      await settle();
      const text = page.byTest('sign-ins-unverified').length
        ? page.text('sign-ins-unverified')
        : '';
      page.unmount();
      return text;
    };
    const said = await home({ credentials: [ANN, BO, CY, DEE] });
    t.ok(said.includes(m['credentials.unverified.title']));
    t.ok(said.includes('Sample Ann'), 'whose');
    for (const name of ['Bo', 'Cy', 'Dee'])
      t.notOk(said.includes(`Sample ${name}`), `not ${name}`);
    t.ok(said.includes(m['credentials.unverified.do']), 'and what to do');
    t.ok(said.includes(m['credentials.unverified.open']));
    t.equal(await home({ credentials: [BO, CY, DEE] }), '', 'else nothing');
    t.equal(await home(new Error('down')), '', 'nor when the read fails');
    asOwner(lang, 'APC-0002');
    t.equal(await home({ credentials: [ANN] }), '', 'for the owner only');
  });

for (const lang of ['en', 'vi', 'pl'] as Lang[])
  test(`365 page: Sign-ins, in ${lang}`, async (t) => {
    const m = words(lang);
    asOwner(lang);
    const calls: [string, Any][] = [];
    const page = await mount(
      'pages/Credentials.vue',
      { credentials: [ANN, BO, CY, DEE] },
      { route: '/settings/sign-ins' },
      calls
    );
    await settle();
    t.ok(page.text('sign-ins-unverified').includes('Sample Ann'));
    t.notOk(
      page
        .text('sign-ins-unverified')
        .includes(m['credentials.unverified.open']),
      'no button to the page it is on'
    );
    const states = page
      .byTest('credentials-state')
      .map((n) => textOf(n).replace(/\s+/g, ' ').trim());
    t.equal(states[0], m['credentials.doesNotCount.unverified']);
    t.equal(states[1], m['credentials.active']);
    t.equal(states[2], m['credentials.doesNotCount.revoked']);
    t.equal(page.byTest('credentials-renew').length, 1, 'only where it helps');
    t.equal(page.byTest('credentials-revoke').length, 3);
    t.ok(
      page.text('credentials-key-replaced').includes('1'),
      'one person would need a new one after another owner’s key'
    );
    t.equal(page.byTest('credentials-cannot-make').length, 0);

    await page.clickWhere('data-test', 'credentials-renew');
    const asked = page.text('credentials-revoke-confirm');
    t.ok(
      asked.includes(
        m['credentials.renewTitle'].replace('{name}', 'Sample Ann')
      )
    );
    t.ok(asked.includes(m['credentials.renewRules']), 'the rules name the old');
    t.equal(
      page.text('credentials-revoke-lapses'),
      m['credentials.lapsedAlready']
        .replace('{name}', 'Sample Ann')
        .replace('{ids}', 'APR-0007'),
      'nothing lapses by it: that posts nothing already'
    );
    t.ok(asked.includes('APR-0007'), 'what lapses');
    await page.click('credentials-revoke-send');
    t.deepEqual(calls, [], 'a reason first');
    type(page.where('id', 'credentials-revoke-reason')[0], 'I know them');
    await settle();
    await page.click('credentials-revoke-send');
    await settle();
    t.deepEqual(
      calls.map(([what, { kind, fullName, replaces, reason }]) => [
        what,
        kind,
        fullName,
        replaces,
        reason,
      ]),
      [['make', 'approver', 'Sample Ann', 'APC-0001', 'I know them']],
      'one request that does both'
    );
    t.equal(page.one('credentials-token')?.props.value, TOKEN, 'shown once');
    await page.click('credentials-made-close');
    t.equal(page.byTest('credentials-token').length, 0);
    t.ok(page.text('credentials-lapsed').includes('JV-1'), 'what lapsed');

    calls.length = 0;
    await page.clickWhere('data-test', 'credentials-revoke');
    t.notOk(
      page
        .text('credentials-revoke-confirm')
        .includes(m['credentials.renewRules']),
      'Revoke is Revoke again'
    );
    type(page.where('id', 'credentials-revoke-reason')[0], 'unknown');
    await settle();
    await page.click('credentials-revoke-send');
    t.deepEqual(calls, [['revoke', 'APC-0001']]);
    page.unmount();
  });

test('365 page: none can be made', async (t) => {
  asOwner();
  const page = await mount(
    'pages/Credentials.vue',
    { credentials: [ANN], cannotMake: true },
    { route: '/settings/sign-ins' }
  );
  await settle();
  t.match(page.text('credentials-cannot-make'), /Don’t revoke a sign-in/);
  t.equal(page.one('credentials-renew')?.props.disabled, true);
  t.equal(page.byTest('credentials-key-replaced').length, 0, 'nobody counts');
  page.unmount();
});

test('365 page: an approval given with one', async (t) => {
  asOwner();
  const code = 'APPROVER_SIGN_IN_UNVERIFIED';
  for (const batch of [false, true]) {
    const page = await mount('components/LapsedNote.vue', null, {
      props: {
        batch,
        lapsed: {
          at: null,
          code,
          by: null,
          message: 'in English',
          discarded: { schemaName: 'JournalEntry', name: 'JV-1' },
        },
      },
    });
    const text = page.text('lapsed');
    t.match(text, batch ? /^This batch cannot post/ : /^This approval cannot/);
    t.match(text, /Nobody can tell whether/);
    t.doesNotMatch(text, /discarded|revoked before/);
    page.unmount();
  }
  const own = {
    draftedBy: 'Sample Owner',
    action: 'submit',
    posted: null,
    effectiveStatus: 'lapsed',
    documentStatus: 'Draft',
    lapsed: { code },
  } as Any;
  t.equal(ownAgainKey(own), 'own.requestAgainUnverified');
  t.equal(ownAgainKey({ ...own, documentStatus: 'Submitted' }), null);
  t.end();
});

test('365 page: the refusal signs out, with its words', (t) => {
  for (const c of ['SIGN_IN_UNVERIFIED', 'sign_in_unverified']) {
    t.equal(credentialRefusalKey(c), 'credentials.refused.signInUnverified');
    t.ok(isCredentialTokenInvalid(c));
  }
  t.end();
});

test('365 page: teardown', (t) => {
  ses().signOut();
  if (!hadNavigator) delete g.navigator;
  if (!hadWindow) delete g.window;
  t.ok(forgetCompiled() > 0);
  t.end();
});
