/**
 * Task ga9 (issue 169): the last two pages onto the Report template, built
 * to Product/UX ga9 answer 1 and lead's controls.
 *
 * Landlord (§4, §5):
 * - PageHeader, the period select once the view gives periods, the preview
 *   an attention Notice under it, the read in StateBlock;
 * - not a landlord: StateBlock's empty state, the reason, for the owner the
 *   way out to Settings as its action, a viewer the reason only; no Try
 *   again; the preview hidden; no inert select;
 * - a failed first read: StateBlock's error in words with Try again;
 * - a failed reread after a save: at the tax card, with Try again (a read,
 *   never a second save); the saved line stays; the appendix and tenant
 *   cards keep their headings and hold their figures back; the register
 *   stays; Try again read: all back, focus on the saved line; a period
 *   change clears the error and the saved line and reads again.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { LANDLORD_DEFAULT } from '../gallery/sample/landlord';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Landlord.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
    if (!('window' in g))
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
  }
  return shared;
}
function signedIn(lang: Lang = 'en', role: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  if (role === 'owner')
    s.signIn(OWNER_TOKEN, 'Chủ Nhà Mẫu', 'approver', null, 'owner');
  else s.signIn('synthetic-viewer', 'Người Xem Mẫu', 'viewer', null);
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-landlord',
      name: 'Nhà Cho Thuê Mẫu',
      currency: 'VND',
    },
    companyView: {
      companyName: 'Nhà Cho Thuê Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'landlord',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
let posts: Any[] = [];
function mocks(answer: () => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      const out = answer();
      if (out instanceof Error) throw out;
      return out;
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      return {
        settings: {},
        landlordYearRequest: { changed: true, actionId: 'APA-0139' },
      };
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
function typeInto(n: TestNode | null | undefined, value: string) {
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
  }
}
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const stateOf = (root: TestNode) =>
  allNodes(root)
    .filter((n) => n.props.class === 'ui-state')
    .map((n) => String(n.props['data-state']));
let answer: () => unknown = () => ({ landlord: LANDLORD_DEFAULT });
async function page(route = '/landlord') {
  reads = [];
  posts = [];
  const p = await mountPage(PAGE, { route, mocks: mocks(() => answer()) });
  for (let i = 0; i < 6; i++) await settle(2);
  return p;
}
const drain = async () => {
  for (let i = 0; i < 8; i++) await settle(2);
};
const NOT_LANDLORD = () =>
  new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'NOT_LANDLORD',
    organizationType: 'household',
  });

test('task ga9 Landlord: the template order; the preview under the period select, outside StateBlock', async (t) => {
  signedIn('en');
  answer = () => ({ landlord: LANDLORD_DEFAULT });
  const p = await page('/landlord?period=H2');
  try {
    t.ok(p.one('landlord-period'), 'the period select');
    t.ok(
      p.before('landlord-period', 'landlord-preview'),
      'the preview under it'
    );
    t.ok(
      p.before('landlord-preview', 'landlord-state'),
      'both above StateBlock'
    );
    t.notOk(
      allNodes(p.one('landlord-state')!).some(
        (n) => n.props['data-test'] === 'landlord-preview'
      ),
      'the preview is not inside StateBlock'
    );
    t.equal(
      p.one('landlord-preview')?.props['data-level'],
      'attention',
      'an attention Notice'
    );
    t.deepEqual(stateOf(p.root), ['ready'], 'ready');
    t.ok(p.one('landlord-tax-card') && p.one('landlord-register'), 'the cards');
  } finally {
    p.unmount();
  }
  t.end();
});

test('task ga9 Landlord (§4): not a landlord: StateBlock empty, the owner’s way out, no Try again, no preview, no select', async (t) => {
  for (const role of ['owner', 'viewer'] as const) {
    signedIn('en', role);
    answer = NOT_LANDLORD;
    const p = await page();
    try {
      t.deepEqual(stateOf(p.root), ['empty'], `${role}: the empty state`);
      t.ok(
        flat(p.one('landlord-not-landlord')).startsWith(
          'This page is for an individual landlord'
        ),
        `${role}: the reason`
      );
      t.notOk(p.one('state-retry'), `${role}: no Try again`);
      t.notOk(p.one('landlord-preview'), `${role}: no preview`);
      t.notOk(p.one('landlord-period'), `${role}: no inert select`);
      t.notOk(p.one('landlord-empty'), `${role}: not the no-leases words`);
      if (role === 'owner') {
        t.equal(
          flat(p.one('landlord-not-landlord-way')),
          words('en')['landlord.notLandlordOwner'],
          'owner: why and where'
        );
        const a = allNodes(p.root).find(
          (n) =>
            n.tag === 'a' && n.props['data-test'] === 'landlord-to-settings'
        );
        t.equal(
          a?.props.href,
          '/settings?focus=org-type',
          'owner: Open Settings, the action'
        );
      } else {
        t.notOk(p.one('landlord-not-landlord-way'), 'viewer: no owner’s line');
        t.notOk(p.one('landlord-to-settings'), 'viewer: no Settings');
      }
    } finally {
      p.unmount();
    }
  }
  t.end();
});

test('task ga9 Landlord: no leases: empty with its help; a failed read: words and Try again, which reads again', async (t) => {
  signedIn('en');
  answer = () => ({
    landlord: { ...LANDLORD_DEFAULT, leases: [], figures: null },
  });
  const e = await page();
  try {
    t.deepEqual(stateOf(e.root), ['empty'], 'empty');
    t.ok(e.one('landlord-empty'), 'no leases yet');
    t.ok(
      flat(e.root).includes(words('en')['landlord.emptyHelp']),
      'with its help'
    );
    t.ok(
      e.one('landlord-preview'),
      'the preview stays (a landlord, no leases yet)'
    );
    t.notOk(e.one('state-retry'), 'no Try again');
  } finally {
    e.unmount();
  }
  answer = () => new ApiError(500, 'INTERNAL', 'boom');
  const p = await page();
  try {
    t.deepEqual(stateOf(p.root), ['error'], 'the error state');
    t.notOk(flat(p.root).includes('INTERNAL'), 'no code');
    t.ok(p.one('landlord-preview'), 'the preview stays above a real failure');
    answer = () => ({ landlord: LANDLORD_DEFAULT });
    await p.click('state-retry');
    await drain();
    t.equal(reads.length, 2, 'Try again reads again');
    t.deepEqual(stateOf(p.root), ['ready'], 'and loads');
  } finally {
    p.unmount();
  }
  t.end();
});

test('task ga9 Landlord (§5): a failed reread after a save is said at the tax card; Try again only reads; all back, focus on the saved line', async (t) => {
  signedIn('en');
  answer = () => ({ landlord: LANDLORD_DEFAULT });
  const g = globalThis as Any;
  const doc = g.document;
  const p = await page('/landlord?period=H2');
  try {
    await p.click('landlord-open');
    typeInto(p.byTest('landlord-filing-twice')[0], 'twice');
    typeInto(p.byTest('landlord-allowance-amount')[0], '309.500.000');
    typeInto(p.one('landlord-year-reason'), 'chủ nhà chọn');
    await settle(4);
    answer = () => new ApiError(500, 'INTERNAL', 'offline');
    await (
      p.one('landlord-year-form')!.props.onSubmit as (e: unknown) => unknown
    )({ preventDefault() {} });
    await drain();
    t.equal(posts.length, 1, 'one save');
    t.equal(reads.length, 2, 'read again after it');
    t.deepEqual(stateOf(p.root), ['ready'], 'the page stays');
    const card = p.one('landlord-tax-card')!;
    const failed = allNodes(card).find(
      (n) => n.props['data-test'] === 'landlord-card-failed'
    );
    t.ok(failed, 'the error at the tax card');
    t.notOk(flat(failed).includes('INTERNAL'), 'in words, no code');
    t.notOk(p.one('landlord-lines'), 'in place of its figures');
    t.equal(
      flat(p.one('landlord-saved')),
      words('en')['landlord.saved'],
      'the saved line stays: the save worked'
    );
    t.ok(p.before('landlord-card-failed', 'landlord-saved'), 'under the error');
    t.equal(
      p.byTest('landlord-withheld').length,
      2,
      'appendix and tenant cards: their figures held back'
    );
    t.ok(
      flat(p.one('landlord-appendix')).includes('01/BK'),
      'the appendix keeps its heading'
    );
    t.notOk(
      p.one('landlord-tenant-filed')?.props &&
        allNodes(p.one('landlord-tenant-filed')!).some(
          (n) => n.tag === 'table'
        ),
      'no tenant table'
    );
    t.ok(p.one('landlord-register'), 'the register stays');
    t.notOk(p.one('landlord-open'), 'no Change while it stands');
    t.notOk(p.one('state-retry'), 'no page-level Try again');

    // Try again, failing again: a read, no save; focus kept on Try again.
    await p.click('landlord-card-retry');
    await drain();
    t.deepEqual(
      [posts.length, reads.length],
      [1, 3],
      'Try again: a read, never a second save'
    );
    t.ok(p.one('landlord-card-failed'), 'still said at the card');

    // Try again, read: everything back; focus on the saved line.
    const focused: string[] = [];
    g.document = {
      ...doc,
      activeElement: null,
      querySelector: (sel: string) =>
        /landlord-saved|landlord-tax-heading|landlord-card-retry/.test(sel)
          ? {
              tagName: 'P',
              focus: () => focused.push(sel),
              setAttribute: () => {},
              hasAttribute: () => true,
            }
          : null,
    };
    answer = () => ({ landlord: LANDLORD_DEFAULT });
    await p.click('landlord-card-retry');
    await drain();
    await new Promise((r) => setTimeout(r, 5));
    t.deepEqual(
      [posts.length, reads.length],
      [1, 4],
      'one more read, still one save'
    );
    t.notOk(p.one('landlord-card-failed'), 'the error goes');
    t.ok(p.one('landlord-lines'), 'the figures are back');
    t.equal(
      p.byTest('landlord-withheld').length,
      0,
      'and the appendix and tenant figures'
    );
    t.ok(p.one('landlord-saved'), 'the saved line still there');
    t.deepEqual(
      focused,
      ['[data-test="landlord-tax-card"] [data-test="landlord-saved"]'],
      'focus on the saved line, after the figures are drawn'
    );
  } finally {
    g.document = doc;
    p.unmount();
  }
  t.end();
});

test('task ga9 Landlord (§5): a period change clears the error and the saved line, and reads again', async (t) => {
  signedIn('en');
  answer = () => ({ landlord: LANDLORD_DEFAULT });
  const p = await page('/landlord?period=H2');
  try {
    await p.click('landlord-open');
    typeInto(p.byTest('landlord-filing-twice')[0], 'twice');
    typeInto(p.byTest('landlord-allowance-amount')[0], '309.500.000');
    typeInto(p.one('landlord-year-reason'), 'chủ nhà chọn');
    await settle(4);
    answer = () => new ApiError(500, 'INTERNAL', 'offline');
    await (
      p.one('landlord-year-form')!.props.onSubmit as (e: unknown) => unknown
    )({ preventDefault() {} });
    await drain();
    t.ok(p.one('landlord-card-failed'), 'failed at the card');
    answer = () => ({ landlord: LANDLORD_DEFAULT });
    const h = p.one('landlord-period')?.props.onChange;
    (h as (e: unknown) => void)({ target: { value: 'H1' } });
    await drain();
    t.equal(reads.length, 3, 'read again for the new period');
    t.notOk(p.one('landlord-card-failed'), 'the old error gone');
    t.notOk(p.one('landlord-saved'), 'the old saved line gone');
    t.equal(p.byTest('landlord-withheld').length, 0, 'the figures back');
    t.equal(posts.length, 1, 'no second save');
  } finally {
    p.unmount();
  }
  t.end();
});

test('task ga9 Landlord: the held-back line in en, vi and pl', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.ok(
      (words(lang)['landlord.withheld'] ?? '').length > 20,
      `${lang}: landlord.withheld`
    );
  t.end();
});
