/**
 * Issue 414: "Where is it?" on the sign-in page. At an address that isn't the
 * computer running Pacioli it names no file, command or setup page, which are
 * of no use there: it says what the owner can do, and that everybody else asks
 * the owner. On that computer it stays as it was.
 */
import test from 'tape';
import path from 'path';
import { placeOf } from '../src/lib/signin';
import type { SignInHelp, SignInPlace } from '../src/lib/signin';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, forgetPageMocks, mountPage, settle } from './sfc';

const FILE = '/home/demo/.pacioli/approver.token';
const help = (o: Partial<SignInHelp> = {}): SignInHelp => ({
  mode: 'source',
  tokenFile: FILE,
  fromEnv: false,
  setup: null,
  platform: 'linux',
  ...o,
});
const PLUGIN = help({ mode: 'plugin', tokenFile: null, setup: 'setup' });
const ENV = help({ tokenFile: null, fromEnv: true });
const PARTS = [
  'token-where-others',
  'token-where-elsewhere',
  'token-where-env',
  'token-where-plugin',
  'token-where-setup',
  'token-file',
  'token-command',
  'token-where-unknown',
];

test('issue 414: where the page is open, by its host name', (t) => {
  for (const [place, hosts] of Object.entries({
    here: [
      '127.0.0.1',
      '127.1.2.3',
      'localhost',
      'LOCALHOST',
      'pacioli.localhost',
      '[::1]',
    ],
    cloud: [
      'pc-1--pacioli.cloud.realtimex.ai',
      'PC-1--Pacioli.Cloud.RealTimeX.ai',
    ],
    elsewhere: [
      'books.example.com',
      '192.168.1.20',
      'localhost.example.com',
      '127.0.0.1.example.com',
      'mylocalhost',
      'pc.cloud.realtimex.ai.example.com',
      'notcloud.realtimex.ai',
      '',
    ],
  }))
    for (const host of hosts) t.equal(placeOf(host), place, host || '(none)');
  t.end();
});

type Words = Record<string, string>;
const VUE = path.resolve(__dirname, '../src/components/TokenWhere.vue');

/** What the component shows: which parts, and all of its words. */
async function shows(
  answer: SignInHelp | Error,
  place: SignInPlace,
  words: Words
) {
  const page = await mountPage(VUE, {
    props: { place },
    mocks: {
      'lib/session': { t: (key: string) => words[key] ?? `(${key})` },
      'lib/useApi': {
        api: {
          signInHelp: () =>
            answer instanceof Error
              ? Promise.reject(answer)
              : Promise.resolve(answer),
        },
      },
    },
  });
  await settle();
  const parts = PARTS.filter((id) => page.byTest(id).length);
  const text = page.text('token-where');
  page.unmount();
  return { parts, text };
}

test('issue 414: at another address, what the owner can do, in every language', async (t) => {
  for (const { code, messages } of LANGUAGES) {
    const words = messages as Words;
    const others = words['signin.where.elsewhere.others'];
    for (const [name, answer, key] of [
      ['a source install', help(), 'signin.where.elsewhere.source'],
      ['a plugin', PLUGIN, 'signin.where.elsewhere.plugin'],
      ['no answer', new Error('offline'), 'signin.where.elsewhere.source'],
    ] as const) {
      const { parts, text } = await shows(answer, 'elsewhere', words);
      t.deepEqual(
        parts,
        ['token-where-others', 'token-where-elsewhere'],
        `${code}, ${name}: no path, command or setup page`
      );
      t.ok(text.includes(others), 'everybody else asks the owner');
      t.ok(text.includes(words[key]), 'and the owner reads their own way');
      t.notOk(text.includes(FILE) || /\(signin/.test(text), 'nothing more');
    }
    t.deepEqual(
      (await shows(ENV, 'elsewhere', words)).parts,
      ['token-where-others', 'token-where-env'],
      `${code}, a key from a setting: as on the computer`
    );
  }
});

test('issue 414: at a cloud address only the owner can be, so only they are spoken to', async (t) => {
  for (const { code, messages } of LANGUAGES)
    for (const answer of [help(), PLUGIN])
      t.deepEqual(
        (await shows(answer, 'cloud', messages as Words)).parts,
        ['token-where-elsewhere'],
        `${code}, ${answer.mode}`
      );
});

test('issue 414: the sign-in page says where it is open', async (t) => {
  const g = globalThis as unknown as { window?: object };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const said: unknown[] = [];
  // The real session again: the tests above put words in its place.
  forgetPageMocks();
  try {
    for (const hostname of ['127.0.0.1', 'books.example.com']) {
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { ...g.window, location: { hostname, hash: '' } },
      });
      forgetCompiled();
      const page = await mountPage(
        path.resolve(__dirname, '../src/pages/SignIn.vue'),
        {
          route: '/signin',
          mocks: {
            'lib/setupGate': { mainRefusal: () => Promise.resolve(null) },
            'lib/useApi': {
              api: { signInHelp: () => Promise.resolve(help()) },
              token: () => '',
              handleError: () => undefined,
            },
          },
        }
      );
      await settle();
      said.push(PARTS.filter((id) => page.byTest(id).length));
      page.unmount();
    }
  } finally {
    if (before) Object.defineProperty(globalThis, 'window', before);
    else delete g.window;
    forgetCompiled();
    forgetPageMocks();
  }
  t.deepEqual(said, [
    ['token-file', 'token-command'],
    ['token-where-others', 'token-where-elsewhere'],
  ]);
});

test('issue 414: on the computer that runs Pacioli it stays as it was', async (t) => {
  const words = LANGUAGES.find((l) => l.code === 'en')!.messages as Words;
  for (const [answer, parts] of [
    [help(), ['token-file', 'token-command']],
    [PLUGIN, ['token-where-plugin', 'token-where-setup']],
    [ENV, ['token-where-env']],
    [new Error('offline'), ['token-where-unknown']],
  ] as const)
    t.deepEqual((await shows(answer, 'here', words)).parts, parts, parts[0]);
  t.match(
    words['signin.where.plugin'],
    /the setup page says how to see it again/,
    'a lost key is shown again, not made new'
  );
});
