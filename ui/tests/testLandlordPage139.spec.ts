/**
 * issue 139 (task hh5): the Landlord page, on the synthetic sample only
 * (ui/gallery/sample/landlord.ts, the server's own view of a made-up
 * landlord; shared rule 9), the server mocked. Built to Product/UX hh5 ask 1:
 * - the period Select offers only the returns filed under the filing in
 *   force (S2-2), opens on the one due next, keeps it in the address, and
 *   reads nothing again;
 * - the cards' order (Q2): the return, the appendix, the tenant-filed
 *   leases, the register last; no leases: the empty state only (S4-4);
 * - card 1: the meter, the summary, the defaults notice with one owner's
 *   button (others read who chooses), the A lines box by box (S3-1), B by
 *   location (S3-2), the reading last;
 * - the appendix split (S2-1): a lead cell, five figure columns, the
 *   totals, [20]–[22] under their column;
 * - the owner's form: Pacioli's suggestion fills the amounts and saves
 *   nothing; over 1 billion is refused here; one POST with landlordYear;
 * - not a landlord: the words, and for the owner the way out (S4-5);
 * - the words in en, vi and pl.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  periodDueNext,
  periodsFiled,
  suggestAllowance,
} from '../src/lib/landlord';
import {
  LANDLORD_CHOSEN,
  LANDLORD_DEFAULT,
  LANDLORD_EMPTY,
  LANDLORD_UNDER,
} from '../gallery/sample/landlord';
import { day } from '../src/lib/format';
import { mountPage, settle } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Landlord.vue');
const OWNER_TOKEN = 'synthetic-owner-key';
const M = (n: number) => `${Math.round(n * 1_000_000)}`;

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
      return answer();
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
async function page(view: unknown, route = '/landlord') {
  reads = [];
  posts = [];
  const p = await mountPage(PAGE, {
    route,
    mocks: mocks(() =>
      view instanceof Error ? Promise.reject(view) : { landlord: view }
    ),
  });
  for (let i = 0; i < 6; i++) await settle(2);
  return p;
}

test('issue 139 1: the returns filed under the filing in force (S2-2), the one due next', (t) => {
  t.deepEqual(periodsFiled(LANDLORD_DEFAULT), ['H1', 'H2'], 'twice: halves');
  t.deepEqual(periodsFiled(LANDLORD_CHOSEN), ['year'], 'once: the year');
  t.deepEqual(periodsFiled(LANDLORD_UNDER), ['year'], 'under: the year');
  t.equal(periodDueNext(LANDLORD_DEFAULT, '2026-07-31'), 'H1');
  t.equal(periodDueNext(LANDLORD_DEFAULT, '2026-08-01'), 'H2');
  t.equal(
    periodDueNext(LANDLORD_DEFAULT, '2027-03-01'),
    'H2',
    'past all: the last'
  );
  const s = suggestAllowance(400_000_000n, [
    { lease: 'L1', H1: 240_000_000n, H2: 240_000_000n },
    { lease: 'L2', H1: 90_500_000n, H2: 92_000_000n },
  ]);
  t.deepEqual(
    [s.get('L1'), s.get('L2')],
    [309_500_000n, 90_500_000n],
    "Pacioli's spread: by start, the first half before the second (the server's)"
  );
  t.end();
});

test('issue 139 2: the page: one read, the Select, the cards in order, the address', async (t) => {
  signedIn('en');
  const p = await page(LANDLORD_DEFAULT);
  t.deepEqual(
    reads.map((r) => r.name),
    ['landlord'],
    'one read'
  );
  t.ok(p.one('landlord-preview'), 'the preview Alert');
  const select = p.one('landlord-period');
  t.equal(
    select?.props.value,
    'H2',
    'opens on the return due next (today 15/10)'
  );
  const options = p.text('landlord-period');
  t.ok(
    options.includes('First half of 2026') &&
      options.includes('Second half of 2026') &&
      !options.includes('Year 2026'),
    'only the halves, no year beside them'
  );
  t.ok(
    options.includes(day('2026-07-31')) && options.includes(day('2027-01-31')),
    'with due dates'
  );
  t.ok(
    p.before('landlord-period', 'landlord-tax-card') &&
      p.before('landlord-tax-card', 'landlord-appendix') &&
      p.before('landlord-appendix', 'landlord-tenant-filed') &&
      p.before('landlord-tenant-filed', 'landlord-register'),
    'the return, the appendix, the tenant-filed leases, the register last'
  );
  t.ok(
    p.text('landlord-tax-heading').startsWith('Second half of 2026'),
    'the card names its period'
  );
  (select!.props.onChange as (e: unknown) => void)({
    target: { value: 'H1' },
  });
  for (let i = 0; i < 6; i++) await settle(2);
  t.equal(p.route().query.period, 'H1', 'the period in the address');
  t.equal(reads.length, 1, 'nothing read again');
  t.ok(p.text('landlord-tax-heading').startsWith('First half of 2026'));
  p.unmount();

  const once = await page(LANDLORD_CHOSEN, '/landlord?period=H1');
  t.equal(
    once.one('landlord-period')?.props.value,
    'year',
    'once a year: a half in the address falls back on the year'
  );
  for (let i = 0; i < 6; i++) await settle(2);
  t.equal(
    once.route().query.period,
    undefined,
    'Product/UX ask 2 S4-1: and leaves the address'
  );
  once.unmount();
  t.end();
});

test('sweep 12-19 (Q439 FU 6): the notice’s due day as the page writes days, not dd/mm/yyyy', async (t) => {
  for (const lang of ['en', 'pl'] as Lang[]) {
    signedIn(lang);
    const p = await page(LANDLORD_UNDER, '/landlord?period=year');
    const summary = p.text('landlord-summary');
    t.ok(
      summary.includes(day('2027-01-31')) && !summary.includes('31/01/2027'),
      `${lang}: "${summary}"`
    );
    p.unmount();
  }
  t.end();
});

test('issue 139 3: card 1: meter, summary, the defaults notice, A lines box by box, B by location, reading last', async (t) => {
  signedIn('en');
  const p = await page(LANDLORD_DEFAULT, '/landlord?period=H2');
  t.ok(
    p.text('landlord-year-rent').includes('1,282,500,000'),
    'the year’s rent'
  );
  t.equal(p.text('landlord-status'), words('en')['landlord.status.over']);
  const summary = p.text('landlord-summary');
  t.ok(
    summary.includes('16,600,000') && summary.includes('14,125,000'),
    'VAT [12] and PIT [18] for the half'
  );
  t.deepEqual(p.byTest('landlord-defaults').length, 1, 'one defaults notice');
  t.equal(p.byTest('landlord-open').length, 1, 'one button for the owner');
  t.deepEqual(
    p.byTest('landlord-line').map((n) => n.props['data-code']),
    ['10', '11', '12', '13', '14', '15', '16', '17', '18', '19'],
    'every box on its own line'
  );
  t.ok(
    p
      .byTest('landlord-line')
      .every((r) =>
        r.children.some(
          (c) => c.tag === 'th' && String(c.props.class).includes('th-row')
        )
      ),
    'Product/UX ask 2 S3-2: the box names are row headings (th-row)'
  );
  t.equal(p.byTest('landlord-payment').length, 2, 'B: one row per location');
  t.ok(
    p.before('landlord-lines', 'landlord-payments') &&
      p.before('landlord-payments', 'landlord-reading'),
    'A, then B, the reading last'
  );
  p.unmount();

  signedIn('en', 'viewer');
  const v = await page(LANDLORD_DEFAULT, '/landlord?period=H2');
  t.notOk(v.one('landlord-open'), 'a viewer: no button');
  t.equal(
    v.text('landlord-owner-chooses'),
    words('en')['landlord.ownerChooses'],
    'a viewer reads who chooses'
  );
  v.unmount();
  t.end();
});

test('issue 139 4: the appendix, split (S2-1)', async (t) => {
  signedIn('en');
  const p = await page(LANDLORD_DEFAULT, '/landlord?period=H2');
  const rows = p.byTest('landlord-appendix-row');
  t.equal(rows.length, 2, 'a row per own lease');
  t.ok(
    p.text('landlord-appendix-term').includes('contract value'),
    'the contract value is labelled (S4-1)'
  );
  t.deepEqual(
    p.byTest('landlord-appendix-tail').map((n) => n.props['data-code']),
    ['20', '21', '22'],
    '[20]–[22] as rows'
  );
  t.ok(
    String(p.one('landlord-appendix-table')?.props.class).includes(
      'tbl-cards-md'
    ),
    'cards below 768 px'
  );
  t.deepEqual(
    p
      .byTest('landlord-appendix-tail')
      .flatMap((r) => r.children)
      .filter((c) => c.props['data-label']),
    [],
    'Product/UX ask 2 S4-3: [20]–[22] say their code once, in the row'
  );
  t.notOk(
    p.text('landlord-tenant-filed').includes('Nhà Phố'),
    'the tenant-filed card lists only tenant-filed leases'
  );
  p.unmount();
  t.end();
});

test("issue 139 5: the owner's form: suggestion fills, over 1 billion refused here, one POST", async (t) => {
  signedIn('en');
  const p = await page(LANDLORD_DEFAULT, '/landlord?period=H2');
  await p.click('landlord-open');
  t.ok(p.one('landlord-year-form'), 'the form opens in the card');
  t.notOk(p.one('landlord-open'), 'in place of its button');
  t.ok(
    p.before('landlord-defaults', 'landlord-year-form') &&
      p.before('landlord-year-form', 'landlord-lines'),
    'Product/UX ask 2 S3-1: right under the defaults notice, above Part A'
  );
  t.equal(
    p.byTest('landlord-allowance-tenant').length,
    1,
    'the tenant-filed contract amount, read-only'
  );
  const inputs = p.byTest('landlord-allowance-amount');
  t.equal(inputs.length, 2, 'one input per own lease');
  await p.click('landlord-suggest');
  t.deepEqual(
    p.byTest('landlord-allowance-amount').map((n) => String(n.props.value)),
    ['309,500,000', '90,500,000'],
    "Pacioli's suggestion fills the amounts"
  );
  t.equal(posts.length, 0, 'and saves nothing');
  typeInto(p.byTest('landlord-filing-twice')[0], 'twice');
  typeInto(p.byTest('landlord-allowance-amount')[0], '900,000,000');
  typeInto(p.one('landlord-year-reason'), 'chủ nhà chọn');
  await settle(4);
  const form = p.one('landlord-year-form');
  await (form!.props.onSubmit as (e: unknown) => unknown)({
    preventDefault() {},
  });
  await settle(4);
  t.equal(posts.length, 0, 'over 1 billion: refused here, nothing sent');
  t.ok(p.one('landlord-placed'), 'the total against 1 billion');
  typeInto(p.byTest('landlord-allowance-amount')[0], '309.500.000');
  await settle(4);
  await (
    p.one('landlord-year-form')!.props.onSubmit as (e: unknown) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 6; i++) await settle(2);
  t.equal(posts.length, 1, 'one POST');
  t.deepEqual(
    posts[0].landlordYear,
    {
      year: 2026,
      filing: 'twice',
      allowanceMode: 'own',
      allowances: [
        {
          lease: LANDLORD_DEFAULT.figures!.year.appendix.rows[0].lease,
          amount: M(309.5),
        },
        {
          lease: LANDLORD_DEFAULT.figures!.year.appendix.rows[1].lease,
          amount: M(90.5),
        },
      ],
    },
    'the year, the filing, the amounts as whole đồng'
  );
  t.equal(posts[0].approverKind, 'human');
  t.equal(reads.length, 2, 'read again after the save');
  t.ok(p.one('landlord-saved'), 'the saved line');
  p.unmount();
  t.end();
});

test('issue 139 6: no leases: the empty state only; not a landlord: the way out', async (t) => {
  signedIn('en');
  const p = await page(LANDLORD_EMPTY);
  t.ok(p.one('landlord-empty'), 'the empty state');
  t.notOk(p.one('landlord-tax-card'), 'no other card');
  t.notOk(p.one('landlord-register'), 'not even the register');
  t.notOk(p.one('landlord-period'), 'no Select');
  p.unmount();

  const refused = new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'NOT_LANDLORD',
    organizationType: 'household',
  });
  const n = await page(refused);
  // Task ga9 (Product/UX ga9 answer 1 §4): StateBlock's empty state, not
  // an error (testReportPagesGa9 pins the rest).
  t.ok(
    n
      .text('landlord-not-landlord')
      .includes('This page is for an individual landlord'),
    'the words, not the server’s'
  );
  t.ok(n.one('landlord-not-landlord-way'), 'the owner’s way out');
  n.unmount();
  t.end();
});

test('issue 139 7: the words in en, vi and pl; no plural-looking keys', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter(
    (k) =>
      k.startsWith('landlord.') ||
      k.endsWith('.landlord') ||
      k === 'nav.landlord' ||
      k === 'forms.landlordLink'
  );
  t.ok(keys.length > 90, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k]),
      [],
      `${lang}: every landlord key`
    );
  }
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    [],
    'no key ends like a plural category'
  );
  t.end();
});
