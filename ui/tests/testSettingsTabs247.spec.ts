/**
 * Issue 247 (task st247): Settings in two tabs. This device is every
 * sign-in's; Active company the owner's. Pinned here:
 * - one access rule (lib/credentials pageMayOpen, companySettingsMayOpen,
 *   linkMayOpen) for the router, the menu and Sign in, four roles;
 * - every address of Settings, four roles: a non-owner's company tab or row
 *   becomes ?tab=device, on entry and on a change of the address on the
 *   page, with not one call for the company's settings;
 * - the owner's tabs in the address (Back and Forward), the old register
 *   addresses still moved, the jump list, the reload guard;
 * - This device: the name (owner only), the hidden notices (this person,
 *   this company), the version, a device that can't store;
 * - the words in en, vi and pl; links into Settings' rows, the owner's only.
 * Synthetic names and data only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '..', 'src');
const pages = path.join(src, 'pages');
const read = (rel: string) => fs.readFileSync(path.join(src, rel), 'utf8');
const TOKEN = 'pacioli-sample-token-247';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
const memory = new Map<string, string>();
function ses() {
  if (!shared) {
    before = globalsNow();
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
      get length() {
        return memory.size;
      },
      key: (i: number) => [...memory.keys()][i] ?? null,
    };
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
/* eslint-disable @typescript-eslint/no-var-requires */
const lib = () => {
  ses();
  return {
    credentials:
      require('../src/lib/credentials') as typeof import('../src/lib/credentials'),
    cashiers:
      require('../src/lib/cashiers') as typeof import('../src/lib/cashiers'),
    device:
      require('../src/lib/deviceSettings') as typeof import('../src/lib/deviceSettings'),
    nav: require('../src/lib/nav') as typeof import('../src/lib/nav'),
    edits:
      require('../src/lib/unsavedEdits') as typeof import('../src/lib/unsavedEdits'),
    withdrawn:
      require('../src/lib/withdrawnCurrency') as typeof import('../src/lib/withdrawnCurrency'),
  };
};
/* eslint-enable @typescript-eslint/no-var-requires */
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

type Who = 'owner' | 'named' | 'viewer' | 'cashier';
const WHO: Who[] = ['owner', 'named', 'viewer', 'cashier'];
function signIn(who: Who, lang: Lang = 'en') {
  const s = ses();
  s.signOut();
  if (who === 'owner')
    s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  else if (who === 'named')
    s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'CRED-0003');
  else if (who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'CRED-0002');
  else
    s.signIn(TOKEN, 'Sample Cashier', 'cashier', {
      id: 'CSH-0001',
      name: 'Sample Cashier',
    } as Any);
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-247',
      name: 'Maple Synthetic Inc.',
      currency: 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Maple Synthetic Inc.',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: null,
    },
  });
  return s.session;
}

/**
 * The server: the company's settings as the plainest US company, every call
 * noted (a method not here is noted and refused).
 */
function server() {
  const calls: string[] = [];
  const focus: string[] = [];
  const reloads: number[] = [];
  const settings = {
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'UTC',
    timeZoneSource: 'set',
    thisFiscalYearStart: '2026-01-01',
    einvoice: null,
    organizationType: null,
    organizationTypes: [],
  };
  const known: Record<string, (...a: Any[]) => Promise<unknown>> = {
    view: async (_tk: string, route: string) => {
      calls.push(`view ${route}`);
      if (route === 'card-clearing')
        return { methods: [], method: null, clearing: null };
      throw new Error(`no view ${route}`);
    },
    approvalSettings: async () => {
      calls.push('approvalSettings');
      return { settings };
    },
    approverActions: async () => {
      calls.push('approverActions');
      return { count: 0, actions: [] };
    },
  };
  const api = new Proxy(known, {
    get(target, key) {
      if (typeof key !== 'string' || key === 'then') return undefined;
      if (key in target) return target[key];
      return async () => {
        calls.push(key);
        throw new Error(`no ${key} in this spec`);
      };
    },
  });
  return {
    calls,
    focus,
    reloads,
    mocks: {
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focus.push(sel);
          return true;
        },
        focusAfterIfStill: async () => true,
      },
      'lib/build': {
        ...build,
        checkBuild: async () => false,
        appVersion: () => '0.4.36',
        reloadPage: () => void reloads.push(1),
      },
      'lib/useApi': {
        api,
        token: () => TOKEN,
        handleError: (e: unknown) => String(e),
      },
    },
  };
}
/** The company's own settings calls (the owner's tab), by name. */
const companyCalls = (calls: string[]) =>
  calls.filter((c) => c === 'approvalSettings' || c === 'view settings');

async function settingsAt(route: string, s = server()) {
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route,
    mocks: s.mocks,
  });
  await settle(8);
  return { page, s };
}

/* ------------------------------------------------------------- access */

test('issue 247 access: one rule for the router, the menu and Sign in; four roles', (t) => {
  const { credentials: c, cashiers } = lib();
  const roles = [
    ['approver', false],
    ['approver', true],
    ['viewer', false],
    ['cashier', false],
  ] as const;
  t.deepEqual(
    roles.map(([r, n]) => c.pageMayOpen(r, n, 'settings', '/settings')),
    [true, true, true, true],
    'Settings opens for every sign-in (This device)'
  );
  t.deepEqual(
    roles.map(([r, n]) => c.companySettingsMayOpen(r, n)),
    [true, false, false, false],
    'its company’s settings: the owner’s only'
  );
  t.deepEqual(
    roles.map(([r, n]) => c.linkMayOpen(r, n, 'settings')),
    [true, false, false, false],
    'a link into a Settings row: the owner’s only'
  );
  t.deepEqual(
    roles.map(([r, n]) => c.pageMayOpen(r, n, 'companies', '/companies')),
    [true, false, false, false],
    'the owner’s other pages stay the owner’s'
  );
  t.deepEqual(
    roles.map(([r, n]) => c.linkMayOpen(r, n, 'trial-balance')),
    roles.map(([r, n]) => c.redirectFor(r, n, 'trial-balance') === null),
    'a link to any other page: as before (redirectFor)'
  );
  t.ok(c.OWNER_PAGES.has('settings'), 'settings stays the owner-only marker');
  t.ok(c.EVERY_SIGNIN_PAGES.has('settings'), 'and every sign-in’s page');
  t.deepEqual(
    roles.map(([r, n]) => c.redirectFor(r, n, 'settings')),
    [null, null, null, null],
    'the router sends no one away from Settings'
  );
  t.deepEqual(
    [
      cashiers.cashierMayOpen('/till?x=1'),
      cashiers.cashierMayOpen('/till/close#top'),
      cashiers.cashierMayOpen('/companies?tab=device'),
      cashiers.cashierMayOpen('/settings'),
      c.pageMayOpen('cashier', false, 'settings', '/settings?tab=company'),
      c.pageMayOpen('cashier', false, 'till', '/till?x=1'),
      c.pageMayOpen('cashier', false, 'companies', '/companies'),
    ],
    [true, true, false, false, true, true, false],
    'a cashier’s till pages by path, the query and hash aside (Sign in’s next); Settings only as every sign-in’s'
  );
  const signInSrc = read('pages/SignIn.vue');
  t.ok(
    /pageMayOpen\(role, named, String\(to\.name \?\? ''\), to\.path\)/.test(
      signInSrc
    ) &&
      /landing\(next, 'viewer'\)/.test(signInSrc) &&
      /landing\(next, 'approver', true\)/.test(signInSrc) &&
      /landing\(next, 'cashier'\)/.test(signInSrc) &&
      !/OWNER_PAGES|viewerMayOpen|cashierMayOpen/.test(signInSrc),
    'Sign in lands by pageMayOpen for every role, nothing of its own'
  );
  t.ok(
    /pageOpens\(g\.to\)/.test(read('lib/nav.ts')),
    'the menu’s sections by pageMayOpen'
  );
  t.ok(
    // Issue 387: the guard is lib/routeGuard.ts, which router.ts calls.
    /!pageMayOpen\('cashier', false, to\.name, to\.path\)/.test(
      read('lib/routeGuard.ts')
    ),
    'the router’s cashier guard by pageMayOpen'
  );
  t.end();
});

test('issue 247 access: the Settings address for each role (the route’s guard)', (t) => {
  const { device, nav } = lib();
  const ADDRESSES: Record<string, string>[] = [
    {},
    { tab: 'device' },
    { tab: 'company' },
    { focus: 'zone' },
    { tab: 'device', focus: 'zone' },
    { tab: 'other' },
    { focus: 'no-such-row' },
  ];
  t.deepEqual(
    ADDRESSES.map((q) => device.settingsTab(q)),
    [
      'company',
      'device',
      'company',
      'company',
      'company',
      'company',
      'company',
    ],
    'the owner’s tab: Active company unless ?tab=device; any focus opens company'
  );
  const DEVICE = { name: 'settings', query: { tab: 'device' } };
  t.deepEqual(
    ADDRESSES.map((q) => nav.settingsEntry(q, false)),
    [true, true, DEVICE, DEVICE, DEVICE, DEVICE, DEVICE],
    'anyone else: a company tab or row becomes ?tab=device (plain stays plain)'
  );
  t.deepEqual(
    ADDRESSES.map((q) => nav.settingsEntry(q, true)),
    [true, true, true, true, true, true, true],
    'the owner: as asked'
  );
  t.deepEqual(
    [
      nav.settingsEntry({ focus: 's-corp-codes' }, true),
      nav.settingsEntry({ focus: 'partners' }, true),
      nav.settingsEntry({ focus: 's-corp-codes' }, false),
    ],
    [
      { name: 'shareholders', query: { focus: 'codes' } },
      { name: 'partners', query: { focus: 'record' } },
      DEVICE,
    ],
    'the old register addresses: moved for the owner; This device for anyone else'
  );
  t.end();
});

test('issue 247: each role at each address; a non-owner gets This device and not one call for the company’s settings', async (t) => {
  const ROUTES = [
    '/settings',
    '/settings?tab=company',
    '/settings?focus=zone',
    '/settings?tab=device',
  ];
  for (const who of WHO) {
    for (const route of ROUTES) {
      signIn(who);
      const { page, s } = await settingsAt(route);
      try {
        const q = page.route().query;
        const label = `${who} at ${route}`;
        if (who === 'owner') {
          const device = route.endsWith('tab=device');
          t.deepEqual(
            [
              page.byTest('settings-tabs').length,
              page.byTest('company-settings').length,
              page.byTest('device-settings').length,
              companyCalls(s.calls).length > 0,
            ],
            [1, device ? 0 : 1, device ? 1 : 0, !device],
            `${label}: the tabs; ${
              device ? 'This device, nothing of the company read' : 'company'
            }`
          );
          t.deepEqual(
            page.byTest('device-name-row').length,
            device ? 1 : 0,
            `${label}: the remembered name is the owner’s row`
          );
        } else {
          t.deepEqual(
            [
              q,
              page.byTest('settings-tabs').length,
              page.byTest('company-settings').length,
              page.byTest('device-settings').length,
              page.byTest('device-name-row').length,
              s.calls,
            ],
            [route === '/settings' ? {} : { tab: 'device' }, 0, 0, 1, 0, []],
            `${label}: ${
              route === '/settings' ? 'as asked' : '?tab=device'
            }, no tabs, This device, no name row, no call`
          );
          const moved =
            route !== '/settings' && route !== '/settings?tab=device';
          t.equal(
            s.focus.includes('main h1'),
            moved,
            `${label}: focus on the heading ${
              moved ? 'when the address changed' : 'left alone'
            }`
          );
          const { credentials: c } = lib();
          const role = who === 'named' ? 'approver' : who;
          t.equal(
            c.nextBlocked(role, who === 'named', 'settings', false, ''),
            '',
            `${label}: nothing said about an owner’s page`
          );
        }
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('issue 247: a change of the address on the page keeps the rules (Back, links with ?focus=)', async (t) => {
  for (const who of ['named', 'viewer', 'cashier'] as Who[]) {
    signIn(who);
    const { page, s } = await settingsAt('/settings?tab=device');
    try {
      for (const to of ['/settings?focus=zone', '/settings?tab=company']) {
        s.focus.length = 0;
        await page.push(to);
        await settle(8);
        t.deepEqual(
          [page.route().query, page.byTest('company-settings').length],
          [{ tab: 'device' }, 0],
          `${who}, then ${to}: back to This device, nothing of the company`
        );
        t.ok(s.focus.includes('main h1'), `${who}, ${to}: the heading`);
      }
      t.deepEqual(companyCalls(s.calls), [], `${who}: not one company call`);
    } finally {
      page.unmount();
    }
  }
  signIn('owner');
  const { page, s } = await settingsAt('/settings');
  try {
    await page.push('/settings?tab=device');
    t.equal(page.byTest('device-settings').length, 1, 'owner: This device');
    page.router.back();
    await settle(8);
    t.deepEqual(page.route().query, {}, 'Back: the company tab again');
    page.router.forward();
    await settle(8);
    t.deepEqual(page.route().query, { tab: 'device' }, 'Forward: device');
    await page.clickWhere('id', 'settings-tab-company');
    await settle(8);
    t.deepEqual(
      page.route().query,
      { tab: 'company' },
      'choosing a tab puts it in the address'
    );
    await page.push('/settings?focus=s-corp-codes');
    await settle(8);
    t.deepEqual(
      [page.route().name, page.route().query],
      ['shareholders', { focus: 'codes' }],
      'owner: an old register address on the page still moves'
    );
    t.ok(companyCalls(s.calls).length > 0, 'the owner reads the company');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 247: the jump list names the rendered sections, in order', async (t) => {
  signIn('owner');
  const { page } = await settingsAt('/settings');
  try {
    const select = page.one('settings-jump-select');
    t.ok(select, 'a native select');
    const values = page
      .byTest('settings-jump-select')
      .flatMap((n) => (n.children ?? []) as Any[])
      .filter((n: Any) => n.tag === 'option')
      .map((n: Any) => n.props.value);
    const { device } = lib();
    const order = device.SETTINGS_SECTIONS.map((x) => x.heading);
    t.ok(values.length > 1, 'some sections');
    t.deepEqual(
      values.filter((v: string) => v),
      order.filter((id) => values.includes(id)),
      'in the page’s order'
    );
    t.ok(
      values
        .filter((v: string) => v)
        .every((id: string) => page.where('id', id).length === 1),
      'each one rendered'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 247: Reload to update asks first when a change isn’t saved; Go back returns to it', async (t) => {
  signIn('owner');
  const { page, s } = await settingsAt('/settings');
  try {
    // No change: reloads at once.
    await page.push('/settings?tab=device');
    build.build.newer = true;
    await settle(4);
    await page.click('device-reload');
    t.deepEqual(s.reloads, [1], 'nothing unsaved: reloads');
    // A change typed in a row.
    await page.push('/settings');
    const change = page.where('id', 'second-approver-change')[0];
    await (change.props.onClick as () => unknown)();
    await settle(4);
    const reason = page.where('id', 'second-approver-reason')[0];
    const onInput = reason.props.onInput;
    for (const f of Array.isArray(onInput) ? onInput : [onInput])
      if (typeof f === 'function') f({ target: { value: 'Sample reason' } });
    await settle(4);
    await page.push('/settings?tab=device');
    await page.click('device-reload');
    t.deepEqual(s.reloads, [1], 'a change not saved: no reload yet');
    const asking = () => page.byTest('settings-reload-back').length === 1;
    t.equal(asking(), true, 'the question is open');
    s.focus.length = 0;
    await page.click('settings-reload-back');
    await settle(8);
    t.deepEqual(
      [page.route().query, asking()],
      [{ tab: 'company' }, false],
      'Go back: the company tab, the question closed'
    );
    t.ok(
      s.focus.some((sel) => sel.includes('second-approver')),
      'focus in the row with the change'
    );
    await page.push('/settings?tab=device');
    await page.click('device-reload');
    await page.click('settings-reload-anyway');
    t.deepEqual(s.reloads, [1, 1], 'Reload anyway: reloads');
  } finally {
    build.build.newer = false;
    page.unmount();
  }
  t.end();
});

test('issue 247: the register and charter forms count as unsaved; the first one is focused', (t) => {
  const { edits } = lib();
  const r = edits.createUnsavedEdits();
  const focused: string[] = [];
  let aOpen = false;
  let bOpen = false;
  const offA = r.register({
    dirty: () => aOpen,
    focus: () => void focused.push('a'),
  });
  r.register({ dirty: () => bOpen, focus: () => void focused.push('b') });
  t.equal(r.dirty(), false, 'none open: nothing unsaved');
  bOpen = true;
  t.equal(r.focusDirty(), true);
  t.deepEqual(focused, ['b'], 'the open one, not the first drawn');
  focused.length = 0;
  aOpen = true;
  t.equal(r.dirty(), true, 'one open: unsaved');
  t.equal(r.focusDirty(), true);
  t.deepEqual(focused, ['a'], 'the first drawn');
  offA();
  r.focusDirty();
  t.deepEqual(focused, ['a', 'b'], 'once gone, the next');
  for (const [file, open] of [
    [
      'components/SCorpCard.vue',
      /open\.value !== null \|\| withdrawing\.value !== null/,
    ],
    [
      'components/PartnersCard.vue',
      /open\.value \|\| allocOpen\.value \|\| withdrawing\.value !== null/,
    ],
    [
      'components/CoopCharterCard.vue',
      /open\.value \|\| withdrawing\.value !== null/,
    ],
  ] as const)
    t.ok(
      /useUnsavedEdits\(\{/.test(read(file)) && open.test(read(file)),
      `${file}: its open forms and withdrawal registered`
    );
  const company = read('components/CompanySettings.vue');
  t.ok(
    /settingsRows\.dirty\(\) \|\| forms\.dirty\(\) \|\| confirming\.value/.test(
      company
    ),
    'Settings asks for rows, forms and the confirmation'
  );
  t.end();
});

/* ------------------------------------------------------------ device */

test('issue 247 This device: the remembered owner name, saved and forgotten', async (t) => {
  signIn('owner');
  memory.delete('pacioli.ui.signinName');
  const { page } = await settingsAt('/settings?tab=device');
  try {
    const field = page.one('device-name')!;
    const type = (v: string) => {
      const h = field.props.onInput;
      for (const f of Array.isArray(h) ? h : [h])
        if (typeof f === 'function') f({ target: { value: v } });
    };
    t.equal(page.one('device-name-forget')?.props.disabled, true, 'none yet');
    type('   ');
    await settle(2);
    await page.click('device-name-save');
    t.equal(memory.get('pacioli.ui.signinName'), undefined, 'empty: kept none');
    t.ok(page.where('id', 'dev-name-error').length, 'and says so');
    type('Sample Owner');
    await settle(2);
    await page.click('device-name-save');
    t.equal(memory.get('pacioli.ui.signinName'), 'Sample Owner', 'saved');
    t.equal(
      page.text('device-name-status'),
      words('en')['settings.device.name.saved']
    );
    await page.click('device-name-forget');
    t.equal(memory.has('pacioli.ui.signinName'), false, 'forgotten');
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 247 This device: the hidden currency notices are this person’s, for this company', async (t) => {
  signIn('named');
  const { withdrawn } = lib();
  const mine = withdrawn.seenPerson(ses().session);
  t.deepEqual(
    mine,
    { company: 'sample-247', person: 'CRED-0003' },
    'by the credential, in this company'
  );
  const key = (company: string, person: string, code: string) =>
    `pacioli.ui.currencyWithdrawnSeen.${company}.${person}.${code}`;
  memory.set(key('sample-247', 'CRED-0003', 'HRK'), 'dismissed');
  memory.set(key('sample-247', 'CRED-0003', 'SLL'), 'dismissed');
  memory.set(key('sample-247', 'CRED-0004', 'HRK'), 'dismissed');
  memory.set(key('other-co', 'CRED-0003', 'HRK'), 'dismissed');
  const { page } = await settingsAt('/settings?tab=device');
  try {
    t.ok(
      page.text('device-notices-count').includes('2'),
      'two hidden: this person’s, this company’s'
    );
    await page.click('device-notices-reset');
    t.deepEqual(
      [
        memory.has(key('sample-247', 'CRED-0003', 'HRK')),
        memory.has(key('sample-247', 'CRED-0003', 'SLL')),
        memory.has(key('sample-247', 'CRED-0004', 'HRK')),
        memory.has(key('other-co', 'CRED-0003', 'HRK')),
      ],
      [false, false, true, true],
      'shown again: only these two'
    );
    t.equal(
      page.one('device-notices-reset')?.props.disabled,
      true,
      'none left'
    );
  } finally {
    page.unmount();
    memory.delete(key('sample-247', 'CRED-0004', 'HRK'));
    memory.delete(key('other-co', 'CRED-0003', 'HRK'));
  }
  t.end();
});

test('issue 247 This device: the version, and a device that can’t store', async (t) => {
  signIn('viewer');
  const { page } = await settingsAt('/settings');
  try {
    t.ok(page.text('device-version').includes('0.4.36'), 'the version');
    t.equal(
      page.byTest('device-known-limits')[0]?.getAttribute('href'),
      'https://github.com/therealtimex/pacioli/blob/v0.4.36/docs/known-limits.md',
      'and that version’s known limits'
    );
    t.equal(page.byTest('device-storage').length, 0, 'it stores: nothing said');
  } finally {
    page.unmount();
  }
  const w = (globalThis as Any).window;
  const store = w.localStorage;
  w.localStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('QuotaExceededError (sample)');
    },
    removeItem: () => undefined,
  };
  try {
    const { page: p2 } = await settingsAt('/settings');
    try {
      t.equal(
        p2
          .text('device-storage')
          .includes(words('en')['settings.device.storage.title']),
        true,
        'it can’t: said, and the choices still apply to this page'
      );
    } finally {
      p2.unmount();
    }
  } finally {
    w.localStorage = store;
  }
  t.end();
});

test('issue 247 (Product/UX as built 1, S2): after Language changes, Save, Forget and Show notices again say their status in the new language, the storage failure too', async (t) => {
  const key = (code: string) =>
    `pacioli.ui.currencyWithdrawnSeen.sample-247.owner.${code}`;
  const w = (globalThis as Any).window;
  const store = w.localStorage;
  /** This device refusing to store: reads work, writes and removals throw. */
  const refusing = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: () => {
      throw new Error('QuotaExceededError (sample)');
    },
    removeItem: () => {
      throw new Error('SecurityError (sample)');
    },
    get length() {
      return memory.size;
    },
    key: (i: number) => [...memory.keys()][i] ?? null,
  };
  const type = (page: Any, v: string) => {
    const h = page.one('device-name')!.props.onInput;
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function') f({ target: { value: v } });
  };
  // Each action, then a change of Language on this tab: the line it left.
  const ACTIONS: [string, string, boolean, string][] = [
    ['Save', 'device-name-status', false, 'settings.device.name.saved'],
    ['Forget', 'device-name-status', false, 'settings.device.name.forgotten'],
    [
      'Show notices again',
      'device-notices-status',
      false,
      'settings.device.notices.cleared',
    ],
    ['Save', 'device-name-status', true, 'settings.device.name.notKept'],
    ['Forget', 'device-name-status', true, 'settings.device.name.notKept'],
    [
      'Show notices again',
      'device-notices-status',
      true,
      'settings.device.notices.notCleared',
    ],
  ];
  for (const to of ['vi', 'pl'] as Lang[]) {
    for (const [action, status, fails, said] of ACTIONS) {
      signIn('owner', 'en');
      memory.set('pacioli.ui.signinName', 'Sample Owner');
      memory.set(key('HRK'), 'dismissed');
      const { page } = await settingsAt('/settings?tab=device');
      try {
        if (fails) w.localStorage = refusing;
        if (action === 'Save') {
          type(page, 'Sample Owner Two');
          await settle(2);
          await page.click('device-name-save');
        } else if (action === 'Forget') await page.click('device-name-forget');
        else await page.click('device-notices-reset');
        const label = `${action}${fails ? ', not stored' : ''}, en → ${to}`;
        t.equal(page.text(status), words('en')[said], `${label}: said at once`);
        w.localStorage = store;
        // Language, as chosen in This device's own select.
        const change = page.one('device-lang')!.props.onChange;
        for (const f of Array.isArray(change) ? change : [change])
          if (typeof f === 'function') f({ target: { value: to } });
        await settle(4);
        t.equal(ses().session.lang, to, `${label}: the language is ${to}`);
        t.equal(
          page.text(status),
          words(to)[said],
          `${label}: the line, in ${to}`
        );
        t.notEqual(words(to)[said], words('en')[said], `${label}: not en`);
      } finally {
        w.localStorage = store;
        page.unmount();
        ses().setLang('en');
      }
    }
  }
  memory.delete(key('HRK'));
  memory.delete('pacioli.ui.signinName');
  t.end();
});

/* ------------------------------------------------------- words, links */

test('issue 247 words: en, vi and pl say every line; no plural-looking key', (t) => {
  const keys = (lang: Lang) =>
    Object.keys(words(lang))
      .filter((k) => /^settings\.(tab|intro|focusMissed|jump|device)\b/.test(k))
      .filter((k) => !/\.(one|few|many|other)$/.test(k))
      .sort();
  const en = keys('en');
  t.ok(en.length > 30, 'the lines');
  t.deepEqual(keys('vi'), en, 'vi: every one');
  t.deepEqual(keys('pl'), en, 'pl: every one');
  for (const [lang, forms] of [
    ['en', ['one', 'other']],
    ['vi', ['other']],
    ['pl', ['one', 'few', 'many', 'other']],
  ] as const)
    t.deepEqual(
      forms.map(
        (f) => typeof words(lang)[`settings.device.notices.count.${f}`]
      ),
      forms.map(() => 'string'),
      `${lang}: the count’s plural forms`
    );
  t.end();
});

test('issue 287: every row Settings can open by a link is one it lets a link open', (t) => {
  const card = read('components/CompanySettings.vue');
  const rows = /const FOCUS_ROWS[^{]*\{([\s\S]*?)\n\};/.exec(card)?.[1] ?? '';
  const keys = [...rows.matchAll(/^ {2}'?([a-z-]+)'?:/gm)].map((m) => m[1]);
  t.ok(keys.includes('vat-method'), 'the VAT method’s row');
  const list = read('lib/deviceSettings.ts');
  const allowed =
    /SETTINGS_FOCUS_KEYS[^=]*= \[([\s\S]*?)\];/.exec(list)?.[1] ?? '';
  t.deepEqual(
    [...allowed.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]).sort(),
    [...keys].sort(),
    'the same rows in both'
  );
  t.end();
});

test('issue 247 links into Settings’ rows: the owner’s only', (t) => {
  for (const f of ['pages/CitReturn.vue', 'pages/CitQuarters.vue'])
    t.ok(
      /linkMayOpen\(session\.role, isNamedApprover\(\), page\)/.test(read(f)) &&
        !/redirectFor/.test(read(f)),
      `${f}: the tax group link by linkMayOpen`
    );
  t.ok(
    /<template v-if="isOwnerSignIn\(\)" #action\s*><router-link\s*:to="\{ name: 'settings', query: \{ focus: 'zone' \} \}"/.test(
      read('pages/Home.vue')
    ),
    'Home’s time zone link: the owner’s'
  );
  t.ok(
    /route\.query\.from === METHODS_FROM_SETTINGS && isOwnerSignIn\(\)/.test(
      read('pages/HouseholdMethods.vue')
    ),
    'Household methods’ way back into Settings: the owner’s'
  );
  t.ok(
    !/cashiers/.test(
      (
        read('components/SettingsAgentGroups.vue').match(/data-row="[^"]*"/g) ??
        []
      ).join(' ')
    ),
    'Cashiers: once, under Selling'
  );
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
