/**
 * Task vn11 (issue 111; Product/UX vn11 3 and 3b; LEAD-OK-rates): the VND
 * rates page and the returns' way to it, the server mocked, synthetic data
 * only (shared rule 9).
 * - nothing chosen: the documents without fields, and one line to choose;
 * - one rate: a field per day; two: one per direction, never filled from
 *   each other, and a switch keeps what was typed for each choice;
 * - the number as read, on a real document; what reads two ways is refused;
 * - doubts (far, swapped) stop the save until ticked for that number;
 * - Enter moves on and never saves; the save sends what is on screen;
 * - a rate recorded meanwhile is said at its day, the rest is kept;
 * - leaving with rates not saved asks;
 * - from a return: its own documents, how many are left, the way back;
 * - Recorded: a row per day, rate and source; Change says how many;
 * - a named approver reads; the returns tell who records.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import {
  doubtsOf,
  fromReturn,
  inDong,
  nameDocuments,
  periodDays,
  ratesLink,
} from '../src/lib/vndRates';
import type { RateField, VndRatesView } from '../src/lib/vndRates';
import { LANGUAGES } from '../src/locales';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  mountSfc,
  settle,
  textOf,
} from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/VndRates.vue');
const MISSING = path.join(src, 'components/MissingVndRates.vue');
const TOKEN = 'synthetic-owner-key-vn11c';

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function ses() {
  if (!shared) {
    before = globalsNow();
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
    before.lang = shared.session.lang;
  }
  return shared;
}
function as(who: 'owner' | 'approver', lang: Lang = 'en') {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Owner',
    'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0001'
  );
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-vn', name: 'Sample VN (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample VN (sample)',
      currency: 'USD',
      country: 'Vietnam',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const w = (key: string, vars: Record<string, string> = {}, lang: Lang = 'en') =>
  words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => vars[k]);

const doc = (
  referenceType: string,
  referenceName: string,
  date: string,
  amount: string,
  side: 'in' | 'out' | null,
  more = {}
) => ({
  referenceType,
  referenceName,
  date,
  party: side ? 'Harbor Buyer (sample)' : null,
  currency: 'USD',
  amount,
  side,
  ...more,
});
const S1 = doc('SalesInvoice', 'SINV-1001', '2026-08-03', '1200.00', 'in');
const P1 = doc('PurchaseInvoice', 'PINV-1001', '2026-08-03', '300.00', 'out');
const S2 = doc('SalesInvoice', 'SINV-1002', '2026-08-04', '50.00', 'in');
const J1 = doc('JournalEntry', 'JV-1001', '2026-08-05', '70.00', null);
const saved = (d: Any, rate: string, more = {}) => ({
  ...d,
  name: `VR-${d.referenceName}`,
  rate,
  source: `Sample Bank, ${d.date}`,
  recordedBy: 'Sample Owner',
  recordedAt: '2026-09-01T03:00:00.000Z',
  earlier: 0,
  ...more,
});
const viewOf = (more: Partial<Any> = {}): VndRatesView =>
  ({
    booksCurrency: 'USD',
    from: '2026-08-01',
    to: '2026-08-31',
    perSave: 500,
    choice: null,
    missing: [S1, P1, S2, J1],
    recorded: [],
    last: [],
    ...more,
  } as VndRatesView);
const TWO = {
  method: 'two',
  sources: { in: 'Sample Bank, buying', out: 'Sample Bank, selling' },
};
const ONE = { method: 'one', sources: { both: 'Sample Bank, average' } };

let view: () => unknown = () => viewOf();
let answer: (body: Any) => unknown = () => ({});
let posts: Any[] = [];
let asked: Any[] = [];
const ok = (recorded: number) => ({
  settings: {},
  changed: true,
  actionId: 'APA-0412',
  vndRatesRequest: {
    recorded,
    replaced: 0,
    changed: true,
    actionId: 'APA-0412',
  },
});
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const out = answer(body);
        if (out instanceof Error) throw out;
        return out;
      },
      view: async (_token: string, name: string, query: Any) => {
        if (name !== 'vnd-rates') throw new Error(name);
        asked.push(query);
        const out = view();
        if (out instanceof Error) throw out;
        return { vndRates: out };
      },
    },
    token: () => TOKEN,
    handleError: (e: unknown) =>
      e instanceof ApiError ? `${e.code}: ${e.message}` : String(e),
  },
});

let focused: string[] = [];
const AUGUST = '?from=2026-08-01&to=2026-08-31';
async function page(
  o: { who?: 'owner' | 'approver'; query?: string; lang?: Lang } = {}
) {
  as(o.who ?? 'owner', o.lang);
  posts = [];
  asked = [];
  focused = [];
  const p = await mountPage(PAGE, {
    mocks: mocks(),
    route: `/vnd-rates${o.query ?? AUGUST}`,
  });
  await settle(8);
  const d = (globalThis as Any).document;
  // The dialog looks for the app's own root: none here.
  d.getElementById = (id: string) =>
    id === 'app' ? null : { focus: () => focused.push(id) };
  return p;
}
type Page = Awaited<ReturnType<typeof page>>;
const fire = async (p: Page, id: string, event: string, e: unknown = {}) => {
  const h = p.one(id)?.props[event];
  if (typeof h !== 'function') throw new Error(`no ${event} on ${id}`);
  await (h as (e: unknown) => unknown)(e);
  await settle(8);
};
const click = (p: Page, id: string) => fire(p, id, 'onClick');
const pick = (p: Page, id: string, checked = true) =>
  fire(p, id, 'onChange', { target: { checked } });
const type = (p: Page, id: string, value: string) =>
  fire(p, id, 'onInput', { target: { value } });
const key = (date: string, slot: string) => `${date}|USD|${slot}`;
const IN = key('2026-08-03', 'in');
const OUT = key('2026-08-03', 'out');
const rate = (p: Page, k: string, v: string) => type(p, `rates-rate-${k}`, v);
const value = (p: Page, k: string) =>
  p.one(`rates-rate-${k}`)?.props.value ?? null;
const last = () => focused[focused.length - 1];

test('vn11 rates 1: nothing chosen: the documents alone, and one line to choose', async (t) => {
  view = () => viewOf();
  const p = await page();
  t.deepEqual(asked, [{ from: '2026-08-01', to: '2026-08-31' }]);
  for (const m of ['one', 'two'])
    t.notOk(p.one(`rates-method-${m}`)?.props.checked, `${m} not chosen`);
  t.equal(p.text('rates-choose-first'), w('rates.chooseFirst'));
  t.equal(p.byTest('rates-doc').length, 4, 'every document');
  t.equal(p.one(`rates-rate-${key('2026-08-03', 'both')}`), null, 'no fields');
  t.equal(p.one('rates-save'), null, 'nothing to save');

  await pick(p, 'rates-method-one');
  await click(p, 'rates-setup-done');
  t.equal(last(), 'rates-source-both', 'the source first');
  t.ok(p.one('rates-setup'), 'still open');
  await type(p, 'rates-source-both', 'Sample Bank, average');
  await click(p, 'rates-setup-done');
  t.equal(
    p.text('rates-setup-line'),
    `${w('rates.line.single')} · Sample Bank, average ${w(
      'rates.setup.change'
    )}`,
    'closed to one line'
  );
  t.equal(last(), 'rates-rate-2026-08-03-USD-both', 'to the first rate');
  p.unmount();
});

test('vn11 rates 2: one rate for a day, sent for each document; never a side', async (t) => {
  view = () => viewOf({ choice: ONE });
  answer = () => {
    view = () => viewOf({ choice: ONE, missing: [S2, J1] });
    return ok(2);
  };
  const p = await page();
  t.equal(p.one('rates-setup'), null, 'the last choice is remembered, closed');
  const K = key('2026-08-03', 'both');
  // Typed for the other choice, then left: it must not be asked about later.
  await click(p, 'rates-setup-change');
  await pick(p, 'rates-method-two');
  await rate(p, IN, '25,300');
  await pick(p, 'rates-method-one');
  await rate(p, K, '25,432.5');
  t.equal(
    p.text(`rates-result-${K}`),
    w('rates.result', {
      rate: '25,432.5',
      amount: '1,200.00 USD',
      dong: '30,519,000',
    }),
    'as read, on a real document'
  );
  t.ok(p.text('rates-count').startsWith('2 of 4 '), p.text('rates-count'));
  await fire(p, `rates-rate-${K}`, 'onKeydown', {
    key: 'Enter',
    preventDefault() {},
  });
  t.equal(last(), 'rates-rate-2026-08-04-USD-both', 'Enter: the next day');
  t.equal(posts.length, 0, 'Enter never saves');
  await click(p, 'rates-save');
  t.deepEqual(posts[0].vndRates, {
    method: 'one',
    sources: ONE.sources,
    rates: [S1, P1].map((d) => ({
      referenceType: d.referenceType,
      referenceName: d.referenceName,
      rate: '25432.5',
      source: 'Sample Bank, average, 2026-08-03',
      seen: null,
    })),
  });
  t.deepEqual(
    [posts[0].approverId, posts[0].approverKind],
    ['Sample Owner', 'human']
  );
  t.match(p.text('rates-notice'), /Saved: 2 documents.*APA-0412.*2 documents/);
  t.equal(last(), 'rates-notice');
  t.equal(p.one('rates-leave'), null);
  await p.router.push('/reports');
  t.equal(p.router.currentRoute.value.path, '/reports', 'nothing left: no ask');
  p.unmount();
});

test('vn11 rates 3: two rates, each its own; a journal entry is asked; a switch keeps both', async (t) => {
  view = () => viewOf({ choice: TWO });
  answer = () => ok(1);
  const p = await page();
  await rate(p, IN, '25,380');
  t.equal(value(p, OUT), '', 'money out isn’t filled from money in');
  t.equal(p.one(`rates-rate-${key('2026-08-05', 'in')}`), null, 'no side yet');
  const ask = 'JournalEntry/JV-1001';
  for (const d of [S1, P1, S2])
    t.equal(
      p.one(`rates-ask-${d.referenceType}/${d.referenceName}`),
      null,
      `${d.referenceName} has its side: not asked`
    );
  t.ok(p.text(`rates-ask-${ask}`).includes('JV-1001'));
  for (const s of ['in', 'out'])
    t.notOk(p.one(`rates-side-${s}-${ask}`)?.props.checked, `${s} not chosen`);
  await pick(p, `rates-side-out-${ask}`);
  await rate(p, key('2026-08-05', 'out'), '25,440');

  await click(p, 'rates-setup-change');
  await pick(p, 'rates-method-one');
  t.equal(value(p, key('2026-08-03', 'both')), '', 'not copied');
  await rate(p, key('2026-08-03', 'both'), '25,400');
  await pick(p, 'rates-method-two');
  t.equal(value(p, IN), '25,380', 'the earlier rates are back');
  await type(p, 'rates-date-words', 'average for August 2026');

  await click(p, 'rates-save');
  t.deepEqual(
    posts[0].vndRates.rates.map((r: Any) => [
      r.referenceName,
      r.rate,
      r.side ?? null,
      r.source,
    ]),
    [
      [
        'SINV-1001',
        '25380',
        null,
        'Sample Bank, buying, average for August 2026',
      ],
      [
        'JV-1001',
        '25440',
        'out',
        'Sample Bank, selling, average for August 2026',
      ],
    ],
    'only what is on screen; the side only where the document has none'
  );
  p.unmount();
});

test('vn11 rates 4: a number that reads two ways, and doubts, stop the save at the field', async (t) => {
  view = () => viewOf({ choice: TWO });
  const p = await page();
  await rate(p, IN, '25.432');
  await click(p, 'rates-save');
  t.equal(posts.length, 0);
  t.equal(last(), 'rates-rate-2026-08-03-USD-in');
  t.ok(
    p.text(`rates-field-${IN}`).includes(
      w('rates.r.twoWays', {
        grouped: '25,432',
        plain: '25432',
        decimal: '25.432',
      })
    )
  );
  // Money in above money out on one day: asked, and a tick is for that number.
  await rate(p, IN, '25,900');
  await rate(p, OUT, '25,400');
  await click(p, 'rates-save');
  t.equal(posts.length, 0);
  t.equal(last(), 'rates-sure-2026-08-03-USD-in');
  t.ok(
    p
      .text(`rates-doubt-${IN}`)
      .includes(w('rates.doubt.swapped', { rate: '25,400' }))
  );
  await pick(p, `rates-sure-${IN}`);
  t.ok(p.one(`rates-sure-${IN}`)?.props.checked);
  await rate(p, IN, '25,800');
  await click(p, 'rates-save');
  t.notOk(p.one(`rates-sure-${IN}`)?.props.checked, 'another number: again');
  t.equal(posts.length, 0);
  await pick(p, `rates-sure-${IN}`);
  await rate(p, IN, '25,801');
  await rate(p, IN, '25,800');
  await fire(p, `rates-rate-${IN}`, 'onBlur');
  t.notOk(p.one(`rates-sure-${IN}`)?.props.checked, 'typed again: asked again');
  await pick(p, `rates-sure-${IN}`);
  await rate(p, OUT, '25,300');
  t.notOk(
    p.one(`rates-sure-${IN}`)?.props.checked,
    'the other rate changed: asked again'
  );
  await click(p, 'rates-save');
  t.equal(posts.length, 0, 'and not saved before');
  await pick(p, `rates-sure-${IN}`);
  answer = () => ok(2);
  await click(p, 'rates-save');
  t.equal(posts.length, 1, 'confirmed: saved');
  p.unmount();
});

test('vn11 rates 5: recorded meanwhile: said at its day, the rest kept, nothing replaced', async (t) => {
  view = () => viewOf({ choice: ONE });
  answer = () => {
    view = () =>
      viewOf({
        choice: ONE,
        missing: [P1, S2, J1],
        recorded: [saved(S1, '25300', { recordedBy: 'books-agent' })],
      });
    return new ApiError(409, 'CONFLICT', 'meanwhile', {
      field: 'vndRates.rates',
      reason: 'VND_RATE_RECORDED_MEANWHILE',
      documents: [
        {
          referenceType: 'SalesInvoice',
          referenceName: 'SINV-1001',
          rate: '25300',
          source: 'Other Bank',
          recordedBy: 'books-agent',
          name: 'VR-1',
        },
      ],
    });
  };
  const p = await page();
  const K = key('2026-08-03', 'both');
  await rate(p, K, '25,400');
  await rate(p, key('2026-08-04', 'both'), '25,410');
  await click(p, 'rates-save');
  t.ok(
    p.text(`rates-field-${K}`).includes(
      w('rates.r.meanwhile', {
        document: 'SINV-1001',
        rate: '25,300',
        source: 'Other Bank',
        who: 'books-agent',
      })
    )
  );
  t.deepEqual(
    [value(p, K), value(p, key('2026-08-04', 'both'))],
    ['25,400', '25,410'],
    'typed rates kept'
  );
  t.equal(last(), 'rates-rate-2026-08-03-USD-both');
  answer = () => ok(2);
  await click(p, 'rates-save');
  t.deepEqual(
    posts[1].vndRates.rates.map((r: Any) => r.referenceName),
    ['PINV-1001', 'SINV-1002'],
    'the agent’s document is not sent again'
  );
  p.unmount();
});

test('vn11 rates 6: typed rates live through periods and tabs; leaving asks; a failed save keeps them', async (t) => {
  view = () => viewOf({ choice: ONE });
  answer = () => new ApiError(0, 'NETWORK', 'offline');
  const p = await page();
  const K = key('2026-08-03', 'both');
  await rate(p, K, '25,400');
  await p.router.push('/vnd-rates?from=2026-08-02&to=2026-08-31');
  await settle(8);
  t.equal(asked.length, 2, 'another period read');
  t.equal(value(p, K), '25,400');
  const bad = key('2026-08-04', 'both');
  await rate(p, bad, '25.432');
  await p.router.push('/vnd-rates?from=2026-08-01&to=2026-08-31');
  await settle(8);
  t.ok(
    p.text(`rates-field-${bad}`).includes('25432'),
    'a number that can’t be read is still said after another period'
  );
  await rate(p, bad, '');
  await click(p, 'rates-save');
  t.equal(p.text('rates-error'), 'NETWORK: offline');
  t.equal(value(p, K), '25,400');
  await p.router.push('/reports').catch(() => undefined);
  await settle(8);
  t.equal(p.router.currentRoute.value.path, '/vnd-rates', 'held');
  t.ok(p.text('rates-leave').includes(w('rates.leave.title')));
  await click(p, 'rates-leave-stay');
  t.equal(value(p, K), '25,400', 'stayed');
  await p.router.push('/reports').catch(() => undefined);
  await settle(8);
  await click(p, 'rates-leave-yes');
  t.equal(p.router.currentRoute.value.path, '/reports', 'left');
  p.unmount();
});

test('vn11 rates 6b: signed out with rates typed, or the sign-in expired: the page goes, nothing asked', async (t) => {
  for (const expired of [false, true]) {
    view = () => viewOf({ choice: ONE });
    const p = await page();
    const s = ses();
    await rate(p, key('2026-08-03', 'both'), '25,400');
    if (expired) {
      // As lib/useApi does on a 401: signed out, then to the sign-in page.
      answer = () => {
        s.signOut();
        void p.router.push('/signin');
        return new ApiError(401, 'UNAUTHORIZED', 'expired');
      };
      await click(p, 'rates-save');
    } else {
      s.signOut();
      await p.router.push('/signin');
    }
    await settle(8);
    const how = expired ? 'expired' : 'signed out';
    t.equal(p.router.currentRoute.value.path, '/signin', how);
    t.notOk(p.text('rates-leave').trim(), `${how}: nothing asked`);
    const left = textOf(p.root);
    for (const x of ['SINV-1001', 'PINV-1001', 'Harbor Buyer', '1,200.00'])
      t.notOk(left.includes(x), `${how}: the page holds no ${x}`);
    p.unmount();
  }
});

test('vn11 rates 7: more than one save takes: said before pressing; 25 days, then more in place', async (t) => {
  const days = Array.from({ length: 31 }, (_, i) =>
    doc(
      'SalesInvoice',
      `SINV-${2001 + i}`,
      `2026-08-${String(i + 1).padStart(2, '0')}`,
      '10.00',
      'in'
    )
  );
  view = () => viewOf({ choice: ONE, missing: days, perSave: 1 });
  const p = await page();
  const rowsShown = () =>
    days.filter((d) => p.one(`rates-day-${d.date}`)).length;
  t.equal(rowsShown(), 25);
  t.equal(p.one('rates-limit'), null);
  await rate(p, key('2026-08-01', 'both'), '25,400');
  await rate(p, key('2026-08-02', 'both'), '25,400');
  t.equal(p.text('rates-limit'), w('rates.limit', { max: '1', count: '2' }));
  await click(p, 'rates-save');
  t.deepEqual([posts.length, last()], [0, 'rates-limit']);
  await click(p, 'rates-more');
  t.deepEqual([rowsShown(), last()], [31, 'rates-day-2026-08-26']);
  t.equal(value(p, key('2026-08-01', 'both')), '25,400');
  p.unmount();
});

test('vn11 rates 8: from a return: its documents, what is left, and the way back', async (t) => {
  view = () => viewOf({ choice: ONE });
  nameDocuments('vat-return', '2026-Q3', [S1, P1]);
  const link = ratesLink('vat-return', '2026-Q3', [S1, P1]);
  t.deepEqual(link, {
    path: '/vnd-rates',
    query: {
      for: 'vat-return',
      period: '2026-Q3',
      from: '2026-08-03',
      to: '2026-08-03',
    },
  });
  const p = await page({ query: '?for=vat-return&period=2026-Q3' });
  t.deepEqual(asked, [{ from: '2026-07-01', to: '2026-09-30' }]);
  t.equal(
    p.text('rates-for'),
    w('rates.forReturn.other', {
      page: w('nav.vatReturn'),
      period: 'Q3 2026',
      count: '2',
    })
  );
  t.equal(p.byTest('rates-doc').length, 2, 'only the return’s');
  t.equal(p.one('rates-open-return'), null);
  await rate(p, key('2026-08-03', 'both'), '25,400');
  answer = () => {
    view = () =>
      viewOf({
        choice: ONE,
        missing: [S2, J1],
        recorded: [saved(S1, '25400'), saved(P1, '25400')],
      });
    return ok(2);
  };
  await click(p, 'rates-save');
  t.ok(p.text('rates-notice').includes(w('rates.noneLeft')));
  const open = p.one('rates-open-return');
  t.equal(
    textOf(open!).trim(),
    w('rates.openReturn', { page: w('nav.vatReturn') })
  );
  p.unmount();

  // A reload has no names: the whole period, said as that.
  view = () => viewOf({ choice: ONE });
  const q = await page({ query: '?for=cit-return&period=2026' });
  t.equal(
    q.text('rates-for'),
    w('rates.forPeriod.other', {
      page: w('nav.citReturn'),
      period: '2026',
      from: '2026-01-01',
      to: '2026-12-31',
      count: '4',
    })
  );
  q.unmount();
});

test('vn11 rates 8b: a return names documents before and after its own period: both listed, and after a reload', async (t) => {
  const PRIOR = doc('JournalEntry', 'JV-0900', '2025-07-01', '900.00', 'in');
  const LATER = doc('JournalEntry', 'JV-1900', '2027-01-15', '40.00', 'out');
  const named = [LATER, PRIOR, { ...S1, date: '' }];
  const link = ratesLink('cit-quarters', '2026', named);
  t.deepEqual(
    link.query,
    {
      for: 'cit-quarters',
      period: '2026',
      from: '2025-07-01',
      to: '2027-01-15',
    },
    'the first and last day of what it named'
  );
  t.deepEqual(
    ratesLink('cit-quarters', '2026', [{}]).query,
    { for: 'cit-quarters', period: '2026' },
    'no dates: the return’s period'
  );
  nameDocuments('cit-quarters', '2026', [PRIOR, LATER]);
  const query = `?${new URLSearchParams(
    link.query as Record<string, string>
  ).toString()}`;
  view = () => viewOf({ choice: ONE, missing: [PRIOR, S1, LATER] });
  const p = await page({ query });
  t.deepEqual(asked, [{ from: '2025-07-01', to: '2027-01-15' }]);
  const listed = () =>
    p.byTest('rates-doc').map((n) => textOf(n).trim().split(/\s+/)[0]);
  t.deepEqual(listed(), ['JV-0900', 'JV-1900']);
  t.equal(p.one('rates-open-return'), null);
  const done: Any[] = [];
  const save = async (d: Any, left: Any[]) => {
    await rate(p, key(d.date, 'both'), '25,400');
    answer = () => {
      done.push(saved(d, '25400'));
      view = () => viewOf({ choice: ONE, missing: left, recorded: done });
      return ok(1);
    };
    await click(p, 'rates-save');
  };
  await save(PRIOR, [S1, LATER]);
  t.equal(p.one('rates-open-return'), null, 'the later one is still missing');
  await save(LATER, [S1]);
  t.ok(p.one('rates-open-return'), 'neither is missing');
  t.equal(p.text('rates-none'), w('rates.noneNamed'));
  t.deepEqual(
    fromReturn(link.query)?.back,
    { path: '/cit-quarters', query: { year: '2026' } },
    'back to the return’s own period'
  );
  p.unmount();

  // After a reload the names are gone (another return's here); the days stay.
  nameDocuments('vat-return', '2026-Q3', []);
  view = () => viewOf({ choice: ONE, missing: [PRIOR, S1, LATER] });
  const q = await page({ query });
  t.deepEqual(asked, [{ from: '2025-07-01', to: '2027-01-15' }]);
  t.equal(
    q.text('rates-for'),
    w('rates.forPeriod.other', {
      page: w('nav.citQuarters'),
      period: '2026',
      from: '2025-07-01',
      to: '2027-01-15',
      count: '3',
    })
  );
  q.unmount();
});

test('vn11 rates 8c: a draft payroll entry the PIT return names is listed; elsewhere a draft is not', async (t) => {
  const DRAFT = {
    ...doc('JournalEntry', 'JV-2001', '2026-09-27', '2000.00', 'out'),
    draft: true,
  };
  view = () => viewOf({ choice: ONE, missing: [S1, DRAFT] });
  nameDocuments('pit-return', '2026-Q3', [DRAFT]);
  const link = ratesLink('pit-return', '2026-Q3', [DRAFT]).query;
  const query = `?${new URLSearchParams(
    link as Record<string, string>
  ).toString()}`;
  const p = await page({ query });
  t.equal(p.byTest('rates-doc').length, 1);
  t.equal(p.text('rates-draft'), w('docStatus.Draft'));
  t.equal(p.one('rates-open-return'), null, 'not sent back to the refusal');
  p.unmount();
  nameDocuments('vat-return', '2026-Q3', []);
  const q = await page({ query });
  t.ok(q.one('rates-draft'), 'after a reload too');
  q.unmount();
  const r = await page();
  t.equal(r.byTest('rates-doc').length, 1);
  t.equal(r.one('rates-draft'), null, 'a plain period: posted documents');
  r.unmount();
});

test('vn11 rates 8d: a document the return named and this page can’t find is named; it isn’t “all done”', async (t) => {
  const GONE = doc('Shipment', 'SHPM-1001', '2026-08-03', '5.00', 'out');
  nameDocuments('cit-return', '2026', [S1, GONE]);
  const query = `?${new URLSearchParams(
    ratesLink('cit-return', '2026', [S1, GONE]).query as Record<string, string>
  ).toString()}`;
  view = () => viewOf({ choice: ONE, missing: [S1] });
  const p = await page({ query });
  const said = () => p.text('rates-lost') ?? '';
  t.ok(said().includes('SHPM-1001'), said());
  t.notOk(said().includes('SINV-'), 'only what it can’t find');
  t.ok(
    p.text('rates-for')?.includes(' 2 '),
    'both still count as without a rate'
  );
  await rate(p, key(S1.date, 'both'), '25,400');
  answer = () => {
    view = () =>
      viewOf({ choice: ONE, missing: [], recorded: [saved(S1, '25400')] });
    return ok(1);
  };
  await click(p, 'rates-save');
  t.ok(said().includes('SHPM-1001'));
  t.equal(p.one('rates-open-return'), null, 'no way back as if all were done');
  t.equal(p.one('rates-none'), null);
  t.notOk(p.text('rates-notice')?.includes(w('rates.noneLeft')));
  p.unmount();
  view = () =>
    viewOf({
      choice: ONE,
      missing: [],
      recorded: [saved(S1, '25400'), saved(GONE, '25400')],
    });
  const q = await page({ query });
  t.equal(q.one('rates-lost'), null, 'recorded since: found');
  t.ok(q.one('rates-open-return'));
  q.unmount();
});

test('issue 470: before the rate of a document on a recorded return changes, the form says what to check', async (t) => {
  const on = { filed: { period: '2026-08', rate: '25000' } };
  view = () =>
    viewOf({
      ...{ choice: ONE, missing: [] },
      recorded: [saved(S1, '25400', on), saved(P1, '25400')],
    });
  const p = await page();
  const tab = allNodes(p.root).find((n) => n.props.id === 'rates-tab-recorded');
  await (tab!.props.onClick as () => unknown)();
  await settle(8);
  await click(p, 'rates-change');
  await type(p, 'rates-new-rate', '25,500');
  const said = p.text('rates-filed') ?? '';
  t.ok(said.includes(w('rates.filed.title')), said);
  t.ok(said.includes('August 2026'), 'which return');
  t.ok(said.includes('for 2 documents'), 'and how many have this rate');
  await type(p, 'rates-new-rate', '25,000');
  t.equal(p.one('rates-filed'), null, 'back to the rate of then: nothing');
  p.unmount();
  t.end();
});

test('issue 470: with one document, the form asks about that one only', async (t) => {
  const on = { filed: { period: '2026-08', rate: '25000' } };
  view = () =>
    viewOf({ choice: ONE, missing: [], recorded: [saved(S1, '25400', on)] });
  for (const [lang, one, each] of [
    ['en', 'for 1 document: check it', 'only some'],
    ['vi', 'cho 1 chứng từ', 'từng chứng từ'],
    ['pl', 'dotyczy 1 dokumentu', 'tylko niektór'],
  ] as const) {
    const p = await page({ lang });
    const tab = allNodes(p.root).find(
      (n) => n.props.id === 'rates-tab-recorded'
    );
    await (tab!.props.onClick as () => unknown)();
    await settle(8);
    await click(p, 'rates-change');
    await type(p, 'rates-new-rate', lang === 'en' ? '25,500' : '25500');
    const said = p.text('rates-filed') ?? '';
    t.ok(said.includes(one), said);
    t.notOk(said.includes(each), `${lang}: nothing about others`);
    p.unmount();
  }
  t.end();
});

test('vn11 rates 9: Recorded: a row per day, rate and source; Change says how many, and saves them', async (t) => {
  const rows = [saved(S1, '25400'), saved(P1, '25400.00'), saved(S2, '25410')];
  view = () => viewOf({ choice: TWO, missing: [J1], recorded: rows });
  const p = await page();
  const tab = allNodes(p.root).find((n) => n.props.id === 'rates-tab-recorded');
  await (tab!.props.onClick as () => unknown)();
  await settle(8);
  t.equal(p.byTest('rates-group').length, 2);
  await click(p, 'rates-change');
  t.equal(
    p.text('rates-change-count'),
    w('rates.changes.other', { count: '2' })
  );
  const submit = () =>
    fire(p, 'rates-change-form', 'onSubmit', { preventDefault() {} });
  await type(p, 'rates-new-rate', '21,000');
  await submit();
  t.deepEqual([posts.length, last()], [0, 'rates-new-sure'], 'far: asked');
  await type(p, 'rates-new-rate', '25,500');
  // The agent changed one meanwhile: said here, and saving again replaces it.
  answer = () =>
    new ApiError(409, 'CONFLICT', 'meanwhile', {
      reason: 'VND_RATE_RECORDED_MEANWHILE',
      documents: [
        {
          referenceType: 'SalesInvoice',
          referenceName: 'SINV-1001',
          rate: '25390',
          source: 'Other Bank',
          recordedBy: 'books-agent',
          name: 'VR-9',
        },
      ],
    });
  await submit();
  t.ok(p.text('rates-change-error').includes('25,390'));
  answer = () => ok(2);
  await submit();
  t.deepEqual(
    posts[1].vndRates,
    {
      rates: [
        ['SalesInvoice', 'SINV-1001', 'VR-9'],
        ['PurchaseInvoice', 'PINV-1001', 'VR-PINV-1001'],
      ].map(([referenceType, referenceName, seen]) => ({
        referenceType,
        referenceName,
        rate: '25500',
        source: 'Sample Bank, 2026-08-03',
        seen,
      })),
    },
    'no choice sent: the owner’s stays as it was'
  );
  t.match(p.text('rates-notice'), /Saved: 2 documents/);
  p.unmount();
});

test('vn11 rates 9b: a change being typed lives through tabs and periods, and leaving asks', async (t) => {
  view = () =>
    viewOf({ choice: ONE, missing: [J1], recorded: [saved(S1, '25400')] });
  const p = await page();
  const tab = async (name: string) => {
    const n = allNodes(p.root).find((x) => x.props.id === `rates-tab-${name}`);
    await (n!.props.onClick as () => unknown)();
    await settle(8);
  };
  await tab('recorded');
  await click(p, 'rates-change');
  await p.router.push('/credits').catch(() => undefined);
  await settle(8);
  t.notEqual(
    p.router.currentRoute.value.path,
    '/vnd-rates',
    'untouched: no ask'
  );
  p.unmount();

  const q = await page();
  const n = allNodes(q.root).find((x) => x.props.id === 'rates-tab-recorded');
  await (n!.props.onClick as () => unknown)();
  await settle(8);
  await click(q, 'rates-change');
  await type(q, 'rates-new-rate', '25,500');
  await type(q, 'rates-why', 'the bank corrected it');
  await q.router.push('/vnd-rates?from=2026-08-02&to=2026-08-31');
  await settle(8);
  t.deepEqual(
    [q.one('rates-new-rate')?.props.value, q.one('rates-why')?.props.value],
    ['25,500', 'the bank corrected it'],
    'another period and back: kept'
  );
  await q.router.push('/reports').catch(() => undefined);
  await settle(8);
  t.equal(q.router.currentRoute.value.path, '/vnd-rates', 'held');
  t.ok(
    q.text('rates-leave').includes(w('rates.leave.what.one', { count: '1' }))
  );
  await click(q, 'rates-leave-stay');
  await click(q, 'rates-change-cancel');
  await q.router.push('/reports');
  t.equal(q.router.currentRoute.value.path, '/reports', 'given up: no ask');
  q.unmount();
});

test('vn11 rates 9c: only the source changes: a rate such as 170.123 is sent as recorded', async (t) => {
  const yen = saved({ ...S1, currency: 'JPY' }, '170.123');
  view = () => viewOf({ choice: ONE, missing: [], recorded: [yen] });
  answer = () => ok(1);
  const p = await page();
  const n = allNodes(p.root).find((x) => x.props.id === 'rates-tab-recorded');
  await (n!.props.onClick as () => unknown)();
  await settle(8);
  await click(p, 'rates-change');
  await type(p, 'rates-new-source', 'Sample Bank, corrected, 2026-08-03');
  const submit = () =>
    fire(p, 'rates-change-form', 'onSubmit', { preventDefault() {} });
  await submit();
  t.deepEqual(
    posts.map((x) => x.vndRates.rates[0].rate),
    ['170.123']
  );
  await click(p, 'rates-change');
  await type(p, 'rates-new-rate', '170.124');
  await submit();
  t.equal(posts.length, 1, 'typed: refused, it reads two ways');
  p.unmount();
});

test('vn11 rates 10: an advance, an approver, other books, an own source', async (t) => {
  const advance = {
    ...S1,
    advances: [{ payment: 'PAY-1001', date: '2026-08-01', amount: '400.00' }],
  };
  view = () => viewOf({ choice: TWO, missing: [advance, P1] });
  const p = await page({ who: 'approver' });
  t.equal(
    p.text('rates-advance'),
    w('rates.advance', {
      amount: '400.00 USD',
      date: '2026-08-01',
      payment: 'PAY-1001',
    })
  );
  t.equal(p.text('rates-owner-only'), w('rates.ownerOnly'));
  for (const id of ['rates-setup-line', 'rates-save', `rates-rate-${IN}`])
    t.equal(p.one(id), null, `no ${id}`);
  p.unmount();

  const own = await page();
  await rate(own, IN, '25,400');
  await click(own, `rates-own-open-${IN}`);
  t.equal(
    own.one(`rates-own-${IN}`)?.props.value,
    'Sample Bank, buying, 2026-08-03',
    'opens with the date in it'
  );
  await type(own, `rates-own-${IN}`, 'Second Bank, 2026-08-02');
  answer = () => ok(1);
  await click(own, 'rates-save');
  t.equal(posts[0].vndRates.rates[0].source, 'Second Bank, 2026-08-02');
  own.unmount();

  view = () =>
    new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'VND books', {
      field: 'rates',
    });
  const vnd = await page();
  t.equal(vnd.text('rates-refused'), w('rates.notHere'));
  vnd.unmount();
});

test('vn11 rates 11: doubts compare the same side and earlier days, this save’s too', (t) => {
  const f = (date: string, slot: 'both' | 'in' | 'out'): RateField => ({
    key: key(date, slot),
    date,
    currency: 'USD',
    slot,
    docs: [],
  });
  const none = { recorded: [], last: [] };
  const kinds = (...a: Parameters<typeof doubtsOf>) =>
    doubtsOf(...a).map((d) => d.kind);
  const day1 = { field: f('2026-08-03', 'both'), rate: '25400' };
  t.deepEqual(
    kinds(f('2026-08-04', 'both'), '2540', [day1], none),
    ['far'],
    'a first save compares its own days'
  );
  t.deepEqual(kinds(f('2026-08-02', 'both'), '2540', [day1], none), []);
  t.deepEqual(kinds(f('2026-08-04', 'both'), '26670', [day1], none), [], '5%');
  t.deepEqual(kinds(f('2026-08-04', 'both'), '26671', [day1], none), ['far']);
  const lastOut = {
    recorded: [],
    last: [
      {
        currency: 'USD',
        side: 'out' as const,
        rate: '20000',
        date: '2026-07-01',
      },
    ],
  };
  t.deepEqual(kinds(f('2026-08-04', 'in'), '25400', [], lastOut), []);
  t.deepEqual(kinds(f('2026-08-04', 'out'), '25400', [], lastOut), ['far']);
  t.equal(inDong('1200.00', '25432.5'), '30519000');
  t.equal(inDong('0.01', '50'), '1', 'half rounds up');
  t.equal(inDong('-0.01', '50'), '-1');
  t.deepEqual(periodDays('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
  t.deepEqual(periodDays('2026-Q4'), { from: '2026-10-01', to: '2026-12-31' });
  for (const bad of ['', '2026-13', '2026-Q5', 'x'])
    t.equal(periodDays(bad), null, bad);
  t.equal(fromReturn({ for: 'toString', period: '2026' }), null);
  t.end();
});

test('vn11 rates 12: a return without rates: the owner gets the page, others are told who records', (t) => {
  for (const owner of [true, false]) {
    as(owner ? 'owner' : 'approver');
    const m = mountSfc(MISSING, {
      documents: [S1],
      count: 1,
      owner,
      kind: 'vat-return',
      period: '2026-Q3',
    }) as Any;
    const text = textOf(m.root ?? m);
    t.equal(text.includes(w('vatReturn.missingRates.open')), owner);
    t.equal(text.includes(w('vatReturn.missingRates.others')), !owner);
    m.unmount?.();
  }
  t.end();
});

test('vn11 rates: Vietnamese writes and reads 25.432,5', async (t) => {
  view = () => viewOf({ choice: ONE });
  const p = await page({ lang: 'vi' });
  const K = key('2026-08-03', 'both');
  await rate(p, K, '25.432,5');
  t.equal(
    p.text(`rates-result-${K}`),
    '25.432,5 đồng. 1.200,00 USD = 30.519.000 đồng'
  );
  p.unmount();
});

test('vn11 rates: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
