/**
 * Issue 387: with main's file refused and nobody signed in, the page never
 * loaded: the guard sent sign-in to the company list and back, for ever.
 * Here the whole guard (lib/routeGuard): every page, with every sign-in,
 * with main open, refused or not there yet, and with a further company,
 * ends on one page, and where it ends is said.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import type { GuardState } from '../src/lib/routeGuard';
import { guard } from '../src/lib/routeGuard';
import type { Role } from '../src/lib/session';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, forgetPageMocks, mountPage, settle } from './sfc';

/** The app's pages, by name, with a path to each (params filled in). */
const routes = new Map(
  [
    ...fs
      .readFileSync(path.join(__dirname, '../src/router.ts'), 'utf8')
      .matchAll(/path:\s*'([^']+)',\s*name:\s*'([^']+)'/g),
  ].map((m) => [m[2], m[1].replace(/:[a-zA-Z]+/g, 'X')])
);

interface SignIn {
  label: string;
  token: boolean;
  role: Role;
  named: boolean;
  device?: boolean;
}
const SIGN_INS: SignIn[] = [
  { label: 'nobody', token: false, role: 'approver', named: false },
  { label: 'the owner', token: true, role: 'approver', named: false },
  { label: 'a named approver', token: true, role: 'approver', named: true },
  { label: 'a viewer', token: true, role: 'viewer', named: false },
  { label: 'a cashier', token: true, role: 'cashier', named: false },
  // Issue 360: on a person's own device, at the approval listener's address.
  ...(['approver', 'viewer', 'cashier'] as Role[]).flatMap((role) =>
    [false, true].map((named) => ({
      label: `${named ? 'a named' : 'a'} ${role} on their own device`,
      token: true,
      role,
      named,
      device: true,
    }))
  ),
];
const MAINS = ['open', 'refused', 'none yet'] as const;
type Main = typeof MAINS[number];

const stateOf = (
  who: SignIn,
  main: Main,
  company: string | null
): GuardState => ({
  setupNeeded: () => Promise.resolve(main === 'none yet'),
  token: who.token,
  role: who.role,
  named: who.named,
  device: who.device === true,
  company,
  mainRefused: () => Promise.resolve(main === 'refused'),
});

/** Where `from` ends, and the pages on the way; null if it never ends. */
async function walk(from: string, s: GuardState) {
  const seen = [from];
  let at = from;
  for (let i = 0; i < 10; i++) {
    const p = routes.get(at) ?? '/';
    const answer = await guard({ name: at, path: p, fullPath: p }, s);
    if (answer === true) return { end: at, seen };
    if (seen.includes(answer.name))
      return { end: null, seen: [...seen, answer.name] };
    seen.push(answer.name);
    at = answer.name;
  }
  return { end: null, seen };
}

test('387: the pages are read from router.ts', (t) => {
  t.ok(routes.size >= 40, `${routes.size} pages`);
  for (const n of ['signin', 'companies', 'setup-company', 'home', 'till'])
    t.ok(routes.has(n), `${n} is one`);
  t.end();
});

test('387: every page, sign-in and state of main ends on one page', async (t) => {
  let walks = 0;
  const endless: string[] = [];
  for (const who of SIGN_INS)
    for (const main of MAINS)
      for (const company of [null, 'co-2'])
        for (const page of routes.keys()) {
          walks++;
          const { end, seen } = await walk(page, stateOf(who, main, company));
          if (!end)
            endless.push(
              `${who.label}, main ${main}, ${company ?? 'main'}: ${seen.join(
                ' → '
              )}`
            );
        }
  t.ok(walks > 1000, `${walks} walks`);
  t.deepEqual(endless, [], 'none goes round');
  t.end();
});

/** Where every page ends for a sign-in: the set of end pages. */
async function endsOf(who: SignIn, main: Main, company: string | null) {
  const ends = new Set<string>();
  for (const page of routes.keys())
    ends.add((await walk(page, stateOf(who, main, company))).end ?? 'ENDLESS');
  return [...ends].sort();
}

test('387: where each one ends', async (t) => {
  const [nobody, owner, named, viewer, cashier] = SIGN_INS;
  t.deepEqual(
    await endsOf(nobody, 'refused', null),
    ['signin'],
    'nobody, main refused: sign-in, which says why'
  );
  t.deepEqual(
    await endsOf(nobody, 'open', null),
    ['signin'],
    'nobody, main open: sign-in'
  );
  t.deepEqual(
    await endsOf(nobody, 'none yet', null),
    ['setup-company'],
    'no company yet: the setup page, signed in or not'
  );
  t.deepEqual(
    await endsOf(owner, 'none yet', null),
    ['setup-company'],
    'the owner, no company yet: the setup page'
  );
  t.deepEqual(
    await endsOf(owner, 'refused', null),
    ['companies'],
    'the owner, main refused: the company list, which names the way out'
  );
  const namedEnds = await endsOf(named, 'refused', null);
  t.ok(
    !namedEnds.includes('companies') && !namedEnds.includes('ENDLESS'),
    'a named approver, main refused: never the company list, which isn’t theirs'
  );
  t.ok(
    (await endsOf(owner, 'refused', 'co-2')).length > 5,
    'the owner of a further company, main refused: its pages open'
  );
  t.ok(
    (await endsOf(owner, 'open', null)).includes('home'),
    'the owner, main open: the pages open'
  );
  t.notOk(
    (await endsOf(viewer, 'refused', null)).includes('companies'),
    'a viewer is never sent to the company list'
  );
  const till = await endsOf(cashier, 'refused', null);
  t.ok(
    till.includes('till') && !till.includes('companies'),
    'a cashier stays at the till’s pages'
  );
  t.end();
});

test('360: a person’s own device has only its pages, whatever main is', async (t) => {
  const devices = SIGN_INS.filter((w) => w.device);
  t.equal(devices.length, 6);
  for (const who of devices)
    for (const main of ['open', 'refused'] as const)
      t.deepEqual(
        await endsOf(who, main, null),
        ['detail', 'device', 'list'],
        `${who.label}, main ${main}`
      );
  t.notOk(
    (await endsOf(SIGN_INS[1], 'open', null)).includes('device'),
    'and they open nowhere else'
  );
  t.end();
});

test('387: sign-in without a token stays, and names the page to come back to', async (t) => {
  const s = stateOf(SIGN_INS[0], 'refused', null);
  t.equal(
    await guard({ name: 'signin', path: '/signin', fullPath: '/signin' }, s),
    true,
    'sign-in stays'
  );
  t.deepEqual(
    await guard(
      { name: 'companies', path: '/companies', fullPath: '/companies' },
      s
    ),
    { name: 'signin', query: { next: '/companies' } },
    'the company list goes to sign-in, and back after it'
  );
  t.end();
});

test('issue 387: while main is refused the sign-in page says why, the form under it', async (t) => {
  // Keys still sign in then (testCredentials: the owner's and a further
  // company's), so the form stays under the words.
  const en = LANGUAGES.find((l) => l.code === 'en')!.messages as Record<
    string,
    string
  >;
  const page = (
    refusal: {
      code: string;
      reason: string;
      needs?: string;
      others: boolean;
    } | null
  ) =>
    mountPage(path.join(__dirname, '../src/pages/SignIn.vue'), {
      route: '/signin',
      mocks: {
        'lib/setupGate': {
          mainRefusal: async () => refusal,
          mainRefused: async () => Boolean(refusal),
        },
        'lib/useApi': {
          api: { signInHelp: async () => ({}) },
          token: () => '',
          handleError: () => undefined,
        },
      },
    });
  // v0.4.59: a newer file names its version (Product/UX: no number the
  // page doesn't show); the other companies' line only when there are.
  const needs = en['signin.mainRefused.newerFileNeeds'].replace(
    '{needs}',
    '0.4.99'
  );
  for (const [code, reason, words, shown, others, version] of [
    ['newer_file', 'newer_file', needs, 'Code: newer_file', true, '0.4.99'],
    [
      'newer_file',
      'newer_file',
      en['signin.mainRefused.newer_file'],
      'Code: newer_file',
      false,
      undefined,
    ],
    [
      'whatif_copy',
      'marker',
      en['signin.mainRefused.whatif_copy'],
      'Code: whatif_copy, marker',
      true,
      undefined,
    ],
    [
      'update_cut_off',
      'update_cut_off',
      en['signin.mainRefused.update_cut_off'],
      'Code: update_cut_off',
      false,
      undefined,
    ],
    [
      'a_later_code',
      'a_later_code',
      en['signin.mainRefused.unknown'],
      'Code: a_later_code',
      false,
      undefined,
    ],
  ] as const) {
    const p = await page({
      code,
      reason,
      others,
      ...(version ? { needs: version } : {}),
    });
    try {
      await settle();
      t.deepEqual(
        {
          words: p.text('signin-main-refused-words'),
          code: p.text('signin-main-refused-code'),
          others: p.byTest('signin-main-refused-others').length,
          key: p.byTest('token').length,
          name: p.byTest('name').length,
          where: p.byTest('signin-where').length,
        },
        {
          words,
          code: shown,
          others: others ? 1 : 0,
          key: 1,
          name: 1,
          where: 1,
        },
        `${code}${
          version ? ` ${version}` : ''
        }: its words and "${shown}", the other companies' line ${
          others ? 'shown' : 'not shown'
        }; the key, the name and "Where is it?" under them`
      );
    } finally {
      p.unmount();
    }
  }
  const open = await page(null);
  try {
    await settle();
    t.deepEqual(
      [open.byTest('signin-main-refused').length, open.byTest('token').length],
      [0, 1],
      'main open: no refusal, the key is asked for'
    );
  } finally {
    open.unmount();
  }
  t.end();
});

test('issue 387: the other companies’ line only when the server counts more than one', async (t) => {
  // The real setupGate this time (518a791c, v0.4.60): what /health says
  // decides it. Compiled afresh for each, as setupGate asks once.
  const shown: Record<string, number> = {};
  // The test above mocked setupGate for this file: no page is mounted now,
  // so forget that, and load the real one afresh under the mock each time
  // (it asks /health once).
  forgetPageMocks();
  const gate = require.resolve('../src/lib/setupGate');
  for (const companies of [undefined, 1, 2] as const) {
    forgetCompiled();
    delete require.cache[gate];
    const p = await mountPage(path.join(__dirname, '../src/pages/SignIn.vue'), {
      route: '/signin',
      mocks: {
        'lib/useApi': {
          api: {
            signInHelp: async () => ({}),
            health: async () => ({
              mainRefused: { code: 'newer_file', reason: 'newer_file' },
              ...(companies === undefined ? {} : { companies }),
            }),
          },
          token: () => '',
          handleError: () => undefined,
        },
      },
    });
    try {
      await settle();
      t.equal(
        p.byTest('signin-main-refused').length,
        1,
        `${companies}: refused`
      );
      shown[String(companies)] = p.byTest('signin-main-refused-others').length;
    } finally {
      p.unmount();
    }
  }
  forgetCompiled();
  delete require.cache[gate];
  t.deepEqual(
    shown,
    { undefined: 0, 1: 0, 2: 1 },
    'no count, or main alone: not shown; another company: shown'
  );
});
