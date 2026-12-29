/**
 * Issue 360: Settings → Passkeys and what Home says of them, with the server
 * mocked: what is wrong first, nothing confirmed here, and a change that
 * waits for the passkey is no error.
 */
import path from 'path';
import test from 'tape';
import type { PasskeysPageView } from '../../agent-tools/passkeyViewTypes';
import { ApiError } from '../src/lib/api';
import { redirectFor } from '../src/lib/credentials';
import { newPasskeys, passkeyTroubles } from '../src/lib/device';
import type { Lang } from '../src/lib/money';
import { passkeyWords, WAITS_FOR_PASSKEY } from '../src/lib/passkeyWords';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const g = globalThis as Any;
const added: string[] = [];
const own: Record<string, unknown> = {};
const define = (name: string, value: unknown) => {
  own[name] = value;
  if (name in g) return;
  Object.defineProperty(g, name, { configurable: true, value });
  added.push(name);
};
const kept: Record<string, string> = {};
const storage = {
  getItem: (k: string) => kept[k] ?? null,
  setItem: (k: string, v: string) => void (kept[k] = v),
  removeItem: (k: string) => void delete kept[k],
};
define('navigator', { language: 'en' });
define('window', {
  addEventListener() {},
  removeEventListener() {},
  matchMedia: () => ({ matches: false }),
  sessionStorage: storage,
  localStorage: storage,
});
// eslint-disable-next-line @typescript-eslint/no-var-requires
const ses =
  require('../src/lib/session') as typeof import('../src/lib/session');
const before = { ...ses.session, decider: { ...ses.session.decider } };

const ADDRESS = 'https://approve.example.test';
const passkey = (name: string, more: object = {}) => ({
  name,
  credentialId: `credential-${name}`,
  deviceName: `Phone ${name}`,
  approverCredential: 'owner',
  rpId: 'approve.example.test',
  addedAt: '2025-01-02T00:00:00.000Z',
  addedWith: 'first',
  backupEligible: false,
  revokedAt: null,
  halfRevoked: false,
  ...{ counts: true, signed: [] },
  ...more,
});
const change = (n: number) => ({
  ...{ change: `CHG-00000${n}`, proposedBy: 'owner', route: 'x' },
  ...{ member: 'timeZone', reason: `Reason ${n}` },
  proposedAt: '2025-01-02T00:00:00.000Z',
  expiresAt: '2025-01-03T00:00:00.000Z',
});
const UP = {
  ...{ host: '127.0.0.1', port: 7664, problem: null, why: null },
  ...{ certificate: 'PEM OF PACIOLI', fingerprint: 'AB' },
};
const view = (more: Partial<PasskeysPageView> = {}): PasskeysPageView => ({
  address: {
    ...{ origin: ADDRESS, rpId: 'approve.example.test' },
    ...{ certificate: 'AA:BB', oldCertificate: null, changedAt: null },
  },
  registered: true,
  asking: true,
  passkeys: [passkey('PK-1'), passkey('PK-2')],
  code: { endsAt: null },
  ...{ codeTaken: false, events: [] },
  damaged: null,
  fork: null,
  onlyInCopy: null,
  wentOn: null,
  changes: [],
  sameElsewhere: false,
  listener: UP,
  ...more,
});
const NOTHING = view({
  registered: false,
  asking: false,
  passkeys: [],
  code: null,
  listener: null,
});

type Answer = unknown | (() => unknown);
async function open(
  file: string,
  state: PasskeysPageView,
  answers: Record<string, Answer> = {},
  { lang = 'en' as Lang, credential = 'owner' } = {}
) {
  ses.signIn('synthetic-key', 'Sample Owner', 'approver', null, credential);
  Object.assign(ses.session, {
    ...{ lang, companyView: null },
    ...{ zoneLoading: false, companyLoading: false },
  });
  const calls: Any[][] = [];
  const all: Record<string, Answer> = { passkeys: state, ...answers };
  const api = Object.fromEntries(
    Object.entries(all).map(([name, value]) => [
      name,
      (_token: string, ...args: Any[]) => {
        calls.push([name, ...args]);
        if (typeof value === 'function') return value(...args);
        return value instanceof Error
          ? Promise.reject(value)
          : Promise.resolve(value);
      },
    ])
  );
  const page = await mountPage(path.join(src, file), {
    mocks: {
      'lib/useApi': {
        token: () => 'synthetic-key',
        handleError: (e: Any) => {
          const w = passkeyWords(e);
          return w ? ses.t(w.key, w.params) : String(e.message);
        },
        api,
      },
    },
  } as Any);
  await settle();
  const fire = async (
    n: TestNode | null | undefined,
    on: string,
    arg: Any = { preventDefault() {} }
  ) => {
    for (const f of [n?.props[on]].flat() as Any[])
      if (typeof f === 'function') await f(arg);
    await settle();
  };
  return {
    page,
    calls,
    of: (name: string) => calls.filter((c) => c[0] === name),
    click: (id: string, n = 0) => fire(page.byTest(id)[n], 'onClick'),
    submit: (id: string) => fire(page.one(id), 'onSubmit'),
    type: (id: string, value: string) =>
      fire(page.one(id), 'onInput', { target: { value } }),
    whole: () => textOf(page.root).replace(/\s+/g, ' '),
  };
}
const PAGE = 'pages/Passkeys.vue';
const HOME = 'components/PasskeysNotice.vue';
const WAITS = new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
  change: 'CHG-000009',
  confirmOn: ADDRESS,
});

// Another spec's, there while this file loaded, goes when that one ends.
test('360 page: what stands in for the browser', (t) => {
  for (const [name, value] of Object.entries(own)) define(name, value);
  t.ok(g.window && g.navigator, 'a window and a navigator');
  t.end();
});

test('360: lines put back, in parts that each wait', async (t) => {
  // Issue 384: the page sends 100 invoices at a time.
  const invoices = Array.from({ length: 250 }, (_, i) => ({
    ...{ schemaName: 'SalesInvoice', name: `SINV-${1001 + i}` },
    ...{ date: '2025-01-02', party: 'Buyer', notes: [], canPutBack: true },
    lines: [{ at: 0, item: 'Tea', field: 'rate', approved: '100', now: '55' }],
  }));
  const waits = (n: number, confirmOn: string | null = ADDRESS) =>
    new ApiError(202, WAITS_FOR_PASSKEY, 'x', {
      change: `CHG-${n}`,
      confirmOn,
    });
  const sent = async (count: number, answer: (n: number) => Promise<Any>) => {
    let n = 0;
    const list = invoices.slice(0, count);
    const s = await open('pages/ChangedInvoices.vue', view(), {
      view: { changedInvoices: { count, canPutBack: count, invoices: list } },
      putLinesBack: () => answer(++n),
    });
    await s.type('changed-reason', 'synthetic');
    await s.click('changed-send');
    return s;
  };
  const all = await sent(250, (n) => Promise.reject(waits(n)));
  t.deepEqual(
    all.of('putLinesBack').map(([, body]) => body.invoices.length),
    [100, 100, 50],
    'the first that waits doesn’t stop the rest'
  );
  const said = textOf(all.page.one('changed-error')!);
  t.match(said, /Nothing has changed yet\. 3 changes wait/);
  t.ok(said.includes(ADDRESS));
  t.notOk(all.page.one('changed-done'), 'and none is said to be done');

  const one = await sent(2, (n) => Promise.reject(waits(n)));
  t.match(textOf(one.page.one('changed-error')!), /CHG-1 waits for your/);
  const nowhere = await sent(2, (n) => Promise.reject(waits(n, null)));
  t.match(textOf(nowhere.page.one('changed-error')!), /no address/);
  const stopped = await sent(250, (n) =>
    Promise.reject(n === 1 ? waits(n) : new Error('It broke.'))
  );
  t.equal(stopped.of('putLinesBack').length, 2);
  t.match(
    textOf(stopped.page.one('changed-error')!),
    /CHG-1 waits.*It broke\./s,
    'what waits is said, and that the rest failed'
  );
  const done = await sent(2, () =>
    Promise.resolve({
      invoices: invoices.slice(0, 2).map((i) => ({ ...i, why: null })),
    })
  );
  t.notOk(done.page.one('changed-error'), 'without passkeys as before');
  t.ok(done.page.one('changed-done'));
});

test('360 page: the owner’s only', (t) => {
  t.equal(redirectFor('approver', true, 'passkeys'), 'home');
  t.equal(redirectFor('approver', false, 'passkeys'), null);
  t.end();
});

test('360: what is wrong with the passkeys, the worst first', (t) => {
  const ids = (more: Partial<PasskeysPageView>) =>
    passkeyTroubles((k) => k, view(more)).map((x) => `${x.id} ${x.level}`);
  const damaged = (reason: string) => ({ reason, words: 'x', traces: [] });
  const two = [passkey('PK-1'), passkey('PK-2')];
  const copy = (canGoBack: boolean) => ({ links: 1, since: null, canGoBack });
  t.deepEqual(ids({}), [], 'two passkeys and a code that works');
  const one = (more = {}) => ({ passkeys: [two[0], passkey('PK-2', more)] });
  for (const more of [{ counts: false }, { approverCredential: 'APC-1' }])
    t.deepEqual(ids(one(more)), ['onlyOne attention'], Object.keys(more)[0]);
  // The second one is added on another device: this one doesn't ask for it.
  const who = { approverCredential: 'owner', approverId: 'Sample Owner' };
  const onDevice = { ...view(one({ counts: false })), who };
  t.deepEqual(
    passkeyTroubles((k) => k, onDevice),
    [],
    'not said on the device'
  );
  t.deepEqual(
    ids({ ...one({ counts: false }), asking: false }),
    [],
    'no rule asks for one'
  );
  const endsAt = '2025-01-03T00:00:00.000Z';
  t.deepEqual(ids({ code: { endsAt } }), ['codeEnds attention']);
  t.deepEqual(ids({ registered: false, passkeys: [], code: null }), []);
  t.deepEqual(
    ids({
      damaged: damaged('FORK'),
      fork: { branches: [], settledBy: [] },
      code: null,
    }),
    ['fork stop']
  );
  t.deepEqual(ids({ damaged: damaged('OLDER_FILE'), registered: false }), [
    'olderFile stop',
  ]);
  t.deepEqual(
    ids({
      damaged: damaged('OLDER_FILE'),
      registered: false,
      onlyInCopy: copy(false),
      wentOn: {
        at: '2026-12-25T04:00:00.000Z',
        by: 'Sample Owner',
        reason: 'x',
      },
    }),
    ['wentOn attention'],
    'known: said once, and no new alarm'
  );
  const wentOn = {
    at: '2026-12-25T04:00:00.000Z',
    by: 'Sample Owner',
    reason: 'x',
  };
  t.deepEqual(
    ids({ damaged: damaged('CHANGED'), wentOn }),
    ['damaged stop', 'wentOn attention'],
    'it hides no other damage'
  );
  t.deepEqual(ids({ damaged: damaged('CHANGED') }), ['damaged stop']);
  const traces = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
    ...{ schemaName: 'AgentApproval', name: `APR-${n}` },
  }));
  const left = { ...damaged('NO_FIRST'), traces };
  t.deepEqual(ids({ damaged: left }), ['damaged stop', 'traces stop']);
  const names = passkeyTroubles(ses.t, view({ damaged: left }))[1].words;
  t.ok(names.includes('APR-1, APR-2, APR-3, APR-4, APR-5, 2 more'), names);
  t.deepEqual(ids({ onlyInCopy: copy(true) }), ['copyHasMore attention']);
  t.deepEqual(ids({ onlyInCopy: copy(false) }), ['copyDiffers attention']);
  t.deepEqual(
    ids({
      passkeys: [passkey('PK-1', { halfRevoked: true }), two[1]],
      code: null,
      sameElsewhere: true,
    }),
    ['halfRevoked attention', 'noCode attention', 'sameElsewhere attention']
  );
  t.deepEqual(ids({ code: null, codeTaken: true }), ['codeTaken stop']);
  const event = (action: 'passkeys_put_back' | 'passkey_count_went_back') => ({
    ...{ action, at: '2025-01-02T00:00:00.000Z', deviceName: 'Phone (PK-1)' },
  });
  t.deepEqual(
    ids({
      events: [
        event('passkey_count_went_back'),
        event('passkey_count_went_back'),
        event('passkeys_put_back'),
      ],
    }),
    ['putBack attention', 'outOfTurn attention'],
    'each once'
  );
  const at = (day: string) => new Date(`2025-${day}T00:00:00.000Z`);
  t.equal(newPasskeys(view(), at('01-31')).length, 2);
  t.equal(newPasskeys(view(), at('02-02')).length, 0, 'after 30 days');
  const revoked = passkey('PK-1', { revokedAt: '2025-01-03' });
  t.equal(newPasskeys(view({ passkeys: [revoked] }), at('01-04')).length, 0);
  t.end();
});

test('360 page: before any passkey, what they do and don’t stop', async (t) => {
  const { page, whole } = await open(PAGE, NOTHING);
  try {
    const all = whole();
    for (const said of [
      'This company has no passkey.',
      'The approval pages are turned off.',
      'a file that never had passkeys',
      'must not open this address',
      'Whoever can restart Pacioli',
      'the tax code or the VND rates',
    ])
      t.ok(all.includes(said), said);
    for (const none of ['stop-asking', 'passkeys-trouble', 'passkeys-change'])
      t.equal(page.byTest(none).length, 0, none);
  } finally {
    page.unmount();
  }
  t.end();
});

test('360 page: a change can be discarded here, never confirmed', async (t) => {
  const p = await open(PAGE, view({ changes: [change(1), change(2)] }), {
    discardChanges: { discarded: [] },
  });
  try {
    t.ok(p.whole().includes(`on your own device, at ${ADDRESS}`));
    t.equal(p.page.byTest('change-confirm').length, 0);
    await p.click('passkeys-discard', 1);
    await p.click('passkeys-discard-all');
    t.deepEqual(
      p.of('discardChanges').map((c) => [c[1].changes, c[1].approverKind]),
      [
        [['CHG-000002'], 'human'],
        ['all', 'human'],
      ]
    );
    t.equal(p.of('passkeys').length, 3, 'read again after each');
  } finally {
    p.page.unmount();
  }
  t.end();
});

test('360 page: the address and the certificate', async (t) => {
  const p = await open(PAGE, view(), { setApprovalSettings: WAITS });
  try {
    await p.submit('approval-address');
    t.equal(p.of('setApprovalSettings').length, 0, 'not without a reason');
    await p.type('approval-address-reason', 'A new server');
    await p.type('approval-certificate', ' CC:DD ');
    t.equal(p.page.byTest('approval-origin-new').length, 0);
    await p.submit('approval-address');
    t.deepEqual(
      p.of('setApprovalSettings')[0][1].approvalAddress,
      { certificate: 'CC:DD' },
      'only what is new'
    );
    const said = p.page.one('approval-address-error')!;
    t.equal(said.props['data-tone'] ?? said.props.tone, 'info', 'no error');
    t.ok(textOf(said).includes('CHG-000009 waits for your passkey'));
    t.equal(p.of('passkeys').length, 2, 'the list has it now');
    await p.type('approval-origin', 'https://new.example.test');
    t.ok(p.page.text('approval-origin-new').includes('recovery code'));
    await p.type('approval-origin', 'approve.example.test');
    t.equal(p.page.byTest('approval-origin-new').length, 0, 'the same, https');
  } finally {
    p.page.unmount();
  }
  const old = view();
  old.address.oldCertificate = 'EE:FF';
  old.address.changedAt = '2025-01-02T00:00:00.000Z';
  const two = await open(PAGE, old, { setApprovalSettings: {} });
  try {
    t.ok(/2025/.exec(two.page.text('old-certificate')), 'since when');
    await two.type('approval-address-reason', 'It works');
    await two.click('old-certificate-end');
    t.deepEqual(two.of('setApprovalSettings')[0][1].approvalAddress, {
      endOldCertificate: true,
    });
  } finally {
    two.page.unmount();
  }
  t.end();
});

test('360 page: whether the approval pages are up', async (t) => {
  for (const [listener, id, said] of [
    [UP, 'listener-state', 'are up'],
    [null, 'listener-state', 'turned off'],
    [
      { ...UP, port: null, why: 'NO_LIST', problem: 'There is no list.' },
      'listener-down',
      'There is no list.',
    ],
    [
      { ...UP, port: null, why: 'PORT_TAKEN', problem: 'x' },
      'listener-down',
      'Don’t type your recovery code',
    ],
  ] as const) {
    const { page } = await open(PAGE, view({ listener }));
    t.ok(page.text(id).includes(said), said);
    page.unmount();
  }
  t.end();
});

test('360 page: stop asking for passkeys', async (t) => {
  const RULE = {
    ...{ id: 'R1', kinds: [], above: null, approvers: ['owner'] },
    together: 0,
  };
  const rules = (more: object) => ({
    rules: {
      toConfirm: null,
      inForce: { version: 2, hash: 'h', rules: [{ ...RULE, ...more }] },
    },
  });
  const p = await open(PAGE, view(), {
    approvalRules: rules({}),
    saveApprovalRules: WAITS,
  });
  try {
    await p.click('stop-asking');
    const { approverId, reason, ...sent } = p.of('saveApprovalRules')[0][1];
    const { id: _id, ...bare } = RULE;
    t.deepEqual(sent, {
      approverKind: 'human',
      rules: [bare],
      from: { version: 2, hash: 'h' },
      stopAsking: true,
    });
    t.ok(approverId && reason);
    t.ok(p.page.text('passkeys-error').includes('waits for your passkey'));
  } finally {
    p.page.unmount();
  }
  const asks = await open(PAGE, view(), {
    approvalRules: rules({ passkey: true }),
    saveApprovalRules: {},
  });
  try {
    await asks.click('stop-asking');
    t.equal(asks.of('saveApprovalRules').length, 0);
    t.ok(asks.page.text('passkeys-error').includes('Change them first'));
  } finally {
    asks.page.unmount();
  }
  const off = await open(PAGE, view({ asking: false }));
  t.equal(off.page.byTest('stop-asking').length, 0);
  t.ok(off.whole().includes('asks for no passkey now'));
  off.page.unmount();
  t.end();
});

test('360 Home: what the owner should know of the passkeys', async (t) => {
  const home = async (s: PasskeysPageView, credential = 'owner') => {
    const { page, calls } = await open(HOME, s, {}, { credential });
    const [notice] = page.byTest('home-passkeys');
    const got = {
      text: notice ? textOf(notice).replace(/\s+/g, ' ') : '',
      level: notice?.props['data-level'],
      calls: calls.length,
    };
    page.unmount();
    return got;
  };
  t.equal((await home(NOTHING)).text, '', 'nothing without passkeys');
  t.equal((await home(view())).text, '', 'nor where all is well');
  t.deepEqual(await home(view(), 'APC-0001'), {
    ...{ text: '', level: undefined, calls: 0 },
  });
  const taken = { ...UP, port: null, why: 'PORT_TAKEN', problem: 'x' };
  const said = await home(
    view({
      listener: taken,
      changes: [change(1)],
      passkeys: [passkey('PK-1', { addedAt: new Date().toISOString() })],
    })
  );
  for (const words of [
    'Another program holds the approval port. Don’t type',
    'New passkey: “Phone PK-1”',
    'for approve.example.test',
    'tell the System admin now',
    '1 change waits for a passkey',
  ])
    t.ok(said.text.includes(words), words);
  const { address } = view();
  const changedAt = '2025-01-02T00:00:00.000Z';
  for (const [more, words] of [
    [{ passkeys: [passkey('PK-1')] }, 'You have only one passkey.'],
    [{ code: { endsAt: changedAt } }, 'was used and works only until 2025'],
    [
      { address: { ...address, oldCertificate: 'EE:FF', changedAt } },
      'certificate was changed on 2025',
    ],
  ] as [Partial<PasskeysPageView>, string][]) {
    const { text } = await home(view(more));
    t.ok(text.includes(words), `${words} | ${text}`);
  }
  const down = { ...UP, port: null, why: 'NO_LIST', problem: 'long words' };
  const other = await home(view({ listener: down }));
  t.ok(other.text.includes('can’t be used now'));
  t.notOk(other.text.includes('long words'), 'the page has those');
  // An update of the plugin takes the port out of the app's settings.
  const off = await home(view({ listener: null }));
  t.ok(off.text.includes('turned off, so nobody can use a passkey'), off.text);
  t.equal(off.level, 'attention');
  t.equal(
    (await home(view({ listener: null, asking: false }))).text,
    '',
    'where none is in use, nothing stands still'
  );
  t.end();
});

test('360 page: in Vietnamese and Polish: no key shown', async (t) => {
  for (const lang of ['vi', 'pl'] as const) {
    const { page, whole } = await open(
      PAGE,
      view({ changes: [change(1), change(2)], sameElsewhere: true }),
      {},
      { lang }
    );
    t.notOk(
      /\b(passkeys|device|passkey|rules)\.[a-z]+/.exec(whole())?.[0],
      lang
    );
    t.ok(allNodes(page.root).length > 50);
    page.unmount();
  }
  t.end();
});

test('414 page: before passkeys, the approvers who sign in with a password are named (339177b3’s S2-2, Lead)', async (t) => {
  const approver = (name: string, password: string) => ({
    kind: 'approver',
    name,
    password,
  });
  const users = {
    users: [
      approver('Hoa Sample', 'own'),
      approver('Kim Sample', 'none'),
      { kind: 'viewer', name: 'Vy Sample', password: 'own' },
    ],
    isCopy: false,
  };
  const { page } = await open(PAGE, NOTHING, { users });
  try {
    const said = page.byTest('passkeys-password-approvers');
    t.equal(said.length, 1, 'said once');
    const words = textOf(said[0]);
    t.ok(words.includes('Hoa Sample'), 'the approver with a password');
    t.notOk(
      words.includes('Kim Sample') || words.includes('Vy Sample'),
      'not one without, nor a viewer'
    );
  } finally {
    page.unmount();
  }
  const without = await open(PAGE, NOTHING);
  try {
    t.equal(
      without.page.byTest('passkeys-password-approvers').length,
      0,
      'nobody to name, or the list unread: nothing'
    );
  } finally {
    without.page.unmount();
  }
  t.end();
});

test('360 page: put back what the tests set', (t) => {
  Object.assign(ses.session, before);
  Object.assign(ses.session.decider, before.decider);
  for (const name of added) delete g[name];
  t.end();
});
