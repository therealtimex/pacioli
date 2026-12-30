/**
 * A company's keys through a web server (server/ownPage.ts, server/keyRelease.ts):
 * the refusals in words, and, on Companies only (behind the owner's sign-in;
 * core-dev's D3), until when a release is open and when keys were shown
 * that way. Made-up company only.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/apiError';
import { COMPANY_REFUSALS } from '../src/lib/companies';
import { copyActRefusal } from '../src/lib/companyCopy';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { refusalWords, SETUP_REFUSALS } from '../src/lib/setup';
import { LANGUAGES } from '../src/locales';
import { mountPage, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const LANGS = ['en', 'vi', 'pl'] as Lang[];
const words = (lang: Lang) => LANGUAGES.find((l) => l.code === lang)!.messages;
const NEW_KEYS = [
  'companies.refused.keysThroughWebServer',
  'companies.refused.releaseUsed',
  'companies.release.open',
  'companies.release.shown',
  'companies.refused.tunnelHelp',
  'setup.claim.throughWebServer',
];

let sharedSession: typeof import('../src/lib/session') | null = null;
let savedSession: Record<string, unknown> | null = null;
let addedNavigator = false;
let addedWindow = false;

function session(lang: Lang) {
  if (typeof navigator === 'undefined') {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
    addedNavigator = true;
  }
  const g = globalThis as unknown as { window?: Any };
  if (!g.window) {
    const stored = new Map<string, string>();
    const memory = {
      getItem: (k: string) => (stored.has(k) ? stored.get(k)! : null),
      setItem: (k: string, v: string) => void stored.set(k, String(v)),
      removeItem: (k: string) => void stored.delete(k),
    };
    g.window = { localStorage: memory, sessionStorage: memory };
    addedWindow = true;
  }
  if (!sharedSession) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    sharedSession =
      require('../src/lib/session') as typeof import('../src/lib/session');
    savedSession = { ...sharedSession.session };
  }
  Object.assign(sharedSession.session, {
    role: 'approver',
    name: 'Sample owner',
    lang,
    token: 'synthetic-token',
    companyView: null,
    company: {
      id: 'main',
      name: 'Sample Trading Co',
      currency: 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    owner: true,
  });
}

const companies = (keyRelease?: Any) => ({
  owner: true,
  companies: [
    {
      id: 'main',
      name: 'Sample Trading Co',
      country: 'United States',
      currency: 'USD',
      current: true,
    },
  ],
  broken: [],
  archived: [],
  countries: [],
  ...(keyRelease ? { keyRelease } : {}),
});

async function mount(answer: Any) {
  return mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { checkBuild: async () => undefined },
      'lib/useApi': {
        api: { companies: async () => answer },
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
}

test('keys through a web server: each code has words, on each page that can get it', (t) => {
  t.equal(
    COMPANY_REFUSALS.keys_through_web_server,
    'companies.refused.keysThroughWebServer'
  );
  t.equal(COMPANY_REFUSALS.key_release_used, 'companies.refused.releaseUsed');
  t.equal(SETUP_REFUSALS.key_release_used, 'companies.refused.releaseUsed');
  const details = { tunnel: 'ssh -L 7430:127.0.0.1:7430 you@the-server' };
  t.equal(
    copyActRefusal(
      new ApiError(403, 'keys_through_web_server', 'refused', details)
    ),
    'companies.refused.keysThroughWebServer',
    "a copy's acts: the server's code"
  );
  t.equal(
    copyActRefusal(new ApiError(403, 'key_release_used', 'refused')),
    'companies.refused.releaseUsed'
  );
  t.equal(
    copyActRefusal(
      new ApiError(409, 'CONFLICT', 'x', { reason: 'nothing we know' })
    ),
    null,
    'a reason it does not know: none, as before'
  );
  t.end();
});

test('keys through a web server: the tunnel comes last, as technical help', (t) => {
  const tr = (key: string, p: Record<string, string> = {}) =>
    `${key}[${Object.keys(p).sort().join(',')}]`;
  t.equal(
    refusalWords(tr, 'companies.refused.keysThroughWebServer', {
      tunnel: 'ssh -L 7430:127.0.0.1:7430 you@the-server',
      page: 'http://127.0.0.1:7430/',
    }),
    'companies.refused.keysThroughWebServer[page,tunnel] companies.refused.tunnelHelp[page,tunnel]',
    'the action first, then the help'
  );
  t.equal(
    refusalWords(tr, 'companies.refused.releaseUsed', undefined),
    'companies.refused.releaseUsed[]',
    'no tunnel: no help'
  );
  t.end();
});

test('keys through a web server: the words in en, vi and pl, with en’s placeholders', (t) => {
  const en = words('en');
  for (const key of NEW_KEYS)
    for (const lang of LANGS) {
      const m = words(lang);
      t.ok(m[key], `${key} in ${lang}`);
      const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      t.deepEqual(holes(m[key] ?? ''), holes(en[key]), `${key} ${lang}: holes`);
    }
  t.end();
});

for (const lang of LANGS) {
  test(`Companies in ${lang}: nothing without a release; open until; shown through a web server`, async (t) => {
    const m = words(lang);
    session(lang);
    const none = await mount(companies());
    t.equal(none.byTest('companies-release-open').length, 0, 'none: no note');
    t.equal(none.byTest('companies-release-shown').length, 0);
    none.unmount();
    const empty = await mount(
      companies({ openUntil: null, shownThroughWebServer: [] })
    );
    t.equal(
      empty.byTest('companies-release-open').length +
        empty.byTest('companies-release-shown').length,
      0,
      'an empty answer: nothing either'
    );
    empty.unmount();
    const both = await mount(
      companies({
        openUntil: '2027-01-04T02:10:00.000Z',
        shownThroughWebServer: [
          { at: '2027-01-04T02:03:00.000Z', company: 'main' },
          { at: '2027-01-02T08:00:00.000Z', company: 'gone-vn' },
        ],
      })
    );
    const open = both.text('companies-release-open');
    const head = (key: string) => m[key].split('{')[0].trim();
    t.ok(open.includes(head('companies.release.open')), 'open: its words');
    t.ok(/2027|04|02:10|09:10/.test(open), 'with the time');
    const shown = both.byTest('companies-release-shown').map((n) => textOf(n));
    t.equal(shown.length, 2, 'one notice for each showing');
    t.ok(shown[0].includes('Sample Trading Co'), 'whose keys: by name');
    t.ok(shown[1].includes('gone-vn'), 'a company not listed: its id');
    const rest = m['companies.release.shown'].split('{at}')[1].trim();
    t.ok(
      shown.every((s) => s.includes(rest.slice(0, 20))),
      'each in its words'
    );
    both.unmount();
    t.end();
  });
}

test('keys through a web server: restore the shared session', (t) => {
  if (sharedSession && savedSession)
    Object.assign(sharedSession.session, savedSession);
  if (addedNavigator)
    delete (globalThis as unknown as { navigator?: unknown }).navigator;
  if (addedWindow)
    delete (globalThis as unknown as { window?: unknown }).window;
  t.end();
});
