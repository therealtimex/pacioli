/**
 * Task vf1 (issue 153; sw1 follow-up 1): the nine pages that show a view's
 * refusal of a field say it through the shared path (lib/fieldRefusal.ts),
 * in the owner's language, never the validator's English. One refusal per
 * page, opened from the address, in vi or pl:
 * - the FieldError says the rule's words, at its field;
 * - Apply with the refused value still there takes focus to the field;
 * - narrow (sw1 S4-1), General ledger and Party statement open their
 *   folded filters while a field is refused (FilterBar `expanded`).
 *
 * Focus is seen through the fake document's getElementById (what
 * listPage's focusFirstFilter reads), as in testOverdueRefusedSw1.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { formatDay, translate } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import * as focusHeading from '../src/lib/focusHeading';

const page = (name: string) =>
  path.resolve(__dirname, `../src/pages/${name}.vue`);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'vi' | 'pl') {
  if (!session) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = session.session.lang;
  }
  Object.assign(session.session, {
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang,
    // Donors is a US company's page.
    companyView: { country: 'United States', accounts: [] },
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/** Every view refuses with this issue (a page's other reads too). */
function refusing(issue: Record<string, unknown>) {
  const calls: string[] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) =>
        name === 'then'
          ? undefined
          : (...args: unknown[]) => {
              calls.push(String(args[1] ?? String(name)));
              return Promise.reject(
                new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
                  field: issue.field,
                  issues: [issue],
                })
              );
            },
    }
  );
  return { api, calls };
}
const mocks = (api: object) => ({
  'lib/useApi': {
    api,
    token: () => 'synthetic-token',
    handleError: (e: unknown) => String(e),
  },
  'lib/focusHeading': { ...focusHeading },
});

/** Records what focusFirstFilter focuses; `folded` hides the fields. */
function watchFocus(folded: boolean) {
  const doc = (globalThis as unknown as { document: Record<string, unknown> })
    .document;
  const was = {
    getElementById: doc.getElementById,
    querySelector: doc.querySelector,
  };
  const focused: string[] = [];
  doc.getElementById = (id: string) => ({
    offsetParent: folded ? null : {},
    focus: () => focused.push(`#${id}`),
  });
  doc.querySelector = (sel: string) =>
    sel === '[data-test="filters-toggle"]'
      ? { focus: () => focused.push('filters-toggle') }
      : null;
  return { focused, restore: () => Object.assign(doc, was) };
}

type Mounted = Awaited<ReturnType<typeof mountPage>>;
const errorAt = (m: Mounted, field: string) =>
  m.byTest('field-error').find((n) => n.props['data-field'] === field) ?? null;
const turn = () => new Promise((r) => setTimeout(r, 0));
/** The page's filter form (the one whose submit is Apply). */
const applyForm = (m: Mounted) =>
  allNodes(m.root).find(
    (n) => n.tag === 'form' && typeof n.props.onSubmit === 'function'
  ) ?? null;

interface PageCase {
  page: string;
  lang: 'vi' | 'pl';
  route: string;
  issue: Record<string, unknown>;
  /** The FieldError's data-field (the page's own name for it). */
  at: string;
  key: string;
  values?: (lang: string) => Record<string, string>;
  /** Apply focuses this id (none: the page has no Apply of its own). */
  focus?: string;
}

const CASES: PageCase[] = [
  {
    page: 'StockLedger',
    lang: 'vi',
    // No toDate: Apply adds today's, so the address changes and the read's
    // own refusal takes focus (the load path, not Apply's same-value one).
    route: '/stock/ledger?fromDate=2026-02-30',
    issue: {
      field: 'fromDate',
      message: 'is not a valid calendar date: 2026-02-30',
      rule: 'calendarDate',
    },
    // Task ga7: a DateField now; 2026-02-30 has the form but no such day,
    // so the field says that, once (Product/UX w1212 S2-1, w1215 sw2 FU 1).
    at: 'stock-from',
    key: 'date.noSuchDay',
    values: () => ({ date: '2026-02-30' }),
    focus: '#stock-from',
  },
  {
    page: 'StockBalance',
    lang: 'pl',
    // No asOf: Apply adds today's (the load path).
    route: '/stock/balance?item=Nope',
    issue: {
      field: 'item',
      message: 'Item "Nope" does not exist',
      rule: 'unknown',
      params: { value: 'Nope' },
    },
    at: 'item',
    key: 'fieldRefused.unknown',
    values: () => ({ value: 'Nope' }),
    focus: '#stock-item',
  },
  {
    page: 'StockTrace',
    lang: 'vi',
    // No asOf: Apply adds today's (the load path).
    route: '/stock/trace?batch=LOT-1',
    issue: {
      field: 'asOf',
      message: 'must be a date string YYYY-MM-DD; got "30/06/2026"',
      rule: 'date',
    },
    at: 'asOf',
    key: 'fieldRefused.date',
    focus: '#trace-as-of',
  },
  {
    page: 'StockTie',
    lang: 'pl',
    route: '/stock/tie?asOf=2026-02-30',
    issue: {
      field: 'asOf',
      message: 'is not a valid calendar date: 2026-02-30',
      rule: 'calendarDate',
    },
    // Task ga7: As at in StatementBar applies on change: no Apply; its
    // DateField says there is no such day, once.
    at: 'tie-date',
    key: 'date.noSuchDay',
    values: () => ({ date: '2026-02-30' }),
  },
  {
    page: 'GeneralLedger',
    lang: 'vi',
    route: '/gl?from=2026-03-01&to=2026-02-01',
    issue: {
      field: 'to',
      message: 'must be on or after from (2026-03-01)',
      rule: 'onOrAfter',
      params: { after: 'from', date: '2026-03-01' },
    },
    at: 'period',
    key: 'fieldRefused.onOrAfter',
    values: (l) => ({ date: formatDay(l, '2026-03-01') }),
    focus: '#gl-to',
  },
  {
    page: 'PartyStatement',
    lang: 'pl',
    // task sw2 (vf1 follow-up 6): a period the picker refuses itself (a To
    // before From, a date not on the calendar) is said by the picker alone
    // (testSw2Sweep); the page's line is for any other refusal of a period
    // the picker takes, as here.
    route: '/statement?party=Sample%20Customer&from=2026-02-01&to=2026-03-31',
    issue: {
      field: 'from',
      message: 'must be a date string YYYY-MM-DD',
      rule: 'date',
    },
    at: 'period',
    key: 'fieldRefused.date',
    // task w1215 (sw2 FU 5): Show (the party form) focuses it.
    focus: '#period-from',
  },
  {
    page: 'ReceivedNotBilled',
    lang: 'vi',
    route: '/stock/received-not-billed?asOf=2026-6-30',
    issue: {
      field: 'asOf',
      message: 'must be a date string YYYY-MM-DD; got "2026-6-30"',
      rule: 'date',
    },
    at: 'asOf',
    key: 'fieldRefused.date',
    // Task ga7: As at in StatementBar applies on change: no Apply.
  },
  {
    page: 'DelinquentUnits',
    lang: 'pl',
    // Opened from the address: the refusal is at As at, focus not moved.
    route: '/delinquent-units',
    issue: {
      field: 'asOf',
      message: 'is not a valid calendar date: 2026-02-30',
      rule: 'calendarDate',
    },
    at: 'asOf',
    key: 'fieldRefused.calendarDate',
    // Task ga6: As at is StatementBar's, applied on a whole date (no Apply
    // form); testPageTemplatesArea7b checks a chosen date refused takes
    // focus to it.
  },
  {
    page: 'Donors',
    lang: 'vi',
    route: '/donors?year=2026',
    issue: {
      field: 'year',
      message: 'a calendar year, e.g. 2026',
      rule: 'pattern',
      params: { format: 'year' },
    },
    at: 'year',
    key: 'fieldRefused.year',
    values: () => ({ year: new Date().getFullYear().toString() }),
    focus: '#donors-year',
  },
];

for (const c of CASES)
  test(`task vf1: ${c.page}: a refused ${c.issue.field} in ${
    c.lang
  }, at its field${c.focus ? '; Apply focuses it' : ''}`, async (t) => {
    signIn(c.lang);
    const { api } = refusing(c.issue);
    const m = await mountPage(page(c.page), {
      route: c.route,
      mocks: mocks(api),
    });
    // The fake document is mountPage's; the read is still on its way.
    const watch = watchFocus(false);
    try {
      await waitFor(() => !!errorAt(m, c.at));
      await turn();
      const words = translate(c.lang, c.key, c.values?.(c.lang) ?? {});
      t.equal(
        flat(errorAt(m, c.at)),
        words.replace(/\s+/g, ' '),
        `${c.page}: the page's words`
      );
      t.notEqual(
        words,
        translate('en', c.key, c.values?.('en') ?? {}),
        `${c.page}: in ${c.lang}, not en`
      );
      t.notOk(
        flat(m.root).includes(String(c.issue.message)),
        `${c.page}: not the view's English`
      );
      t.deepEqual(
        watch.focused,
        [],
        `${c.page}: opened from the address: focus not moved`
      );
      if (c.focus) {
        const form = applyForm(m);
        t.ok(form, `${c.page}: its filter form`);
        await (form!.props.onSubmit as (e: unknown) => unknown)({
          preventDefault() {},
        });
        await settle();
        await waitFor(() => !!errorAt(m, c.at));
        await turn();
        await turn();
        t.deepEqual(
          watch.focused,
          [c.focus],
          `${c.page}: Apply: focus to the refused field`
        );
      }
    } finally {
      watch.restore();
      m.unmount();
    }
  });

test('task vf1: General ledger: the refused period is marked at its field, said under the bar and in the narrow notice', async (t) => {
  signIn('pl');
  const c = CASES.find((x) => x.page === 'GeneralLedger')!;
  const { api } = refusing(c.issue);
  const m = await mountPage(page('GeneralLedger'), {
    route: c.route,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!errorAt(m, 'period'));
    const words = translate('pl', c.key, c.values!('pl'));
    t.equal(
      m.one('gl-to')!.props['aria-invalid'],
      'true',
      'To: marked invalid'
    );
    t.notOk(m.one('gl-from')!.props['aria-invalid'], 'From: not marked');
    const under = errorAt(m, 'period')!;
    t.ok(
      String(under.parent?.props.class ?? '')
        .split(/\s+/)
        .includes('hidden') &&
        String(under.parent?.props.class ?? '').includes('sm:block'),
      'under the bar from 640 px up (hidden narrow, where the notice says it)'
    );
    t.equal(
      flat(m.one('gl-refused')),
      words.replace(/\s+/g, ' '),
      'the narrow notice: the same words'
    );
    t.equal(
      m.one('filters-toggle')!.props['aria-expanded'],
      'true',
      'narrow: the folded filters open (sw1 S4-1)'
    );
  } finally {
    m.unmount();
  }
});

test('task vf1: Party statement: narrow, a refused period opens the folded filters', async (t) => {
  signIn('vi');
  const c = CASES.find((x) => x.page === 'PartyStatement')!;
  const { api } = refusing(c.issue);
  const m = await mountPage(page('PartyStatement'), {
    route: c.route,
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!errorAt(m, 'period'));
    await settle();
    t.equal(
      m.one('filters-toggle')!.props['aria-expanded'],
      'true',
      'the fold is open while the period is refused'
    );
  } finally {
    m.unmount();
  }
});

test('task vf1: Overdue: narrow, a refused field opens the folded filters (sw1 S4-1)', async (t) => {
  signIn('pl');
  const { api } = refusing({
    field: 'minDaysOverdue',
    message: 'must be >= 1',
    rule: 'min',
    params: { min: 1, max: 36500 },
  });
  const m = await mountPage(page('Overdue'), {
    route: '/overdue?asOf=2026-11-30&min=0',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!errorAt(m, 'minDaysOverdue'));
    await settle();
    t.equal(
      m.one('filters-toggle')!.props['aria-expanded'],
      'true',
      'the fold is open while a field is refused'
    );
  } finally {
    m.unmount();
  }
});

test('task vf1: signed out, the globals as before', (t) => {
  takeBack(t, before, session);
});
