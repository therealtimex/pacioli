/**
 * Task sw1 (issue 151; Product/UX ga2 ask 2, pre-existing): Overdue's
 * refused days. The view refuses `minDaysOverdue` 0 with its validator's
 * English ("must be >= 1"); the page says it in its own words, in the
 * owner's language, at the field, and a refusal of what the owner applied
 * takes focus to that field (or to Filters while the bar is folded).
 *
 * Focus is seen through the fake document's getElementById (what
 * listPage's focusFirstFilter reads), not by mocking lib/listPage: a page
 * mock persists into later specs that mount Overdue.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import { translate } from '../src/lib/i18n';
import { formatNumber } from '../src/lib/money';
import { allNodes, mountPage, settle, textOf, waitFor } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import * as focusHeading from '../src/lib/focusHeading';

const PAGE = path.resolve(__dirname, '../src/pages/Overdue.vue');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'en' | 'vi' | 'pl') {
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
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

/**
 * The view as get_overdue answers 0 days (agent-tools/spec.ts IntSpec;
 * task vf1: with its rule and bounds).
 */
const REFUSED = () =>
  new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
    issues: [
      {
        field: 'minDaysOverdue',
        message: 'must be >= 1',
        rule: 'min',
        params: { min: 1, max: 36500 },
      },
    ],
  });
const EMPTY = {
  asOf: '2026-12-13',
  side: 'receivable',
  minDaysOverdue: 5,
  count: 0,
  parties: [],
};

function stubApi() {
  const calls: Record<string, unknown>[] = [];
  const api = new Proxy(
    {},
    {
      get: (_t, name) => {
        if (name === 'then') return undefined;
        return (...args: unknown[]) => {
          const q = (args[2] ?? {}) as Record<string, unknown>;
          calls.push(q);
          return String(q.minDaysOverdue) === '0'
            ? Promise.reject(REFUSED())
            : Promise.resolve({ overdue: EMPTY });
        };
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
  const before = {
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
  return {
    focused,
    restore: () => Object.assign(doc, before),
  };
}

type Mounted = Awaited<ReturnType<typeof mountPage>>;
/** The FieldError said for `field` (FieldError's span), or null. */
const errorAt = (m: Mounted, field: string) =>
  m.byTest('field-error').find((n) => n.props['data-field'] === field) ?? null;
/** Type into an Input (its <input>'s input event). */
const typeIn = (n: TestNode, value: string) =>
  (n.props.onInput as (e: unknown) => void)({ target: { value } });

const turn = () => new Promise((r) => setTimeout(r, 0));

for (const lang of ['vi', 'pl', 'en'] as const) {
  test(`task sw1: Overdue's refused days in ${lang}, at the field, with focus after Apply`, async (t) => {
    signIn(lang);
    const { api } = stubApi();
    const m = await mountPage(PAGE, {
      route: '/overdue?asOf=2026-11-30&min=5',
      mocks: mocks(api),
    });
    const watch = watchFocus(false);
    try {
      await waitFor(() => !!m.one('overdue-min'));
      typeIn(m.one('overdue-min')!, '0');
      await settle();
      await (m.one('overdue-form')!.props.onSubmit as (e: unknown) => unknown)({
        preventDefault() {},
      });
      await waitFor(() => m.route().query.min === '0');
      await waitFor(() => !!errorAt(m, 'minDaysOverdue'));
      await turn();
      const error = errorAt(m, 'minDaysOverdue')!;
      // The language's own grouping (en 36,500; vi 36.500; pl a space).
      t.equal(formatNumber(36500, 'en'), '36,500', 'en groups with a comma');
      const words = translate(lang, 'overdue.minDaysRefused', {
        max: formatNumber(36500, lang),
      });
      t.equal(
        flat(error),
        words.replace(/\s+/g, ' '),
        `${lang}: the page's words, not the view's`
      );
      t.notOk(flat(m.root).includes('must be'), `${lang}: no "must be >= 1"`);
      t.equal(
        m.one('overdue-min')!.props['aria-invalid'],
        true,
        `${lang}: the field is marked invalid`
      );
      t.deepEqual(
        watch.focused,
        ['#overdue-min'],
        `${lang}: focus on the field`
      );
      t.notOk(
        allNodes(m.root).some((n) => n.props.class === 'ui-state'),
        `${lang}: no StateBlock with a refusal`
      );

      // Apply again, nothing changed: nothing read, focus to the field.
      watch.focused.length = 0;
      await (m.one('overdue-form')!.props.onSubmit as (e: unknown) => unknown)({
        preventDefault() {},
      });
      await turn();
      t.deepEqual(
        watch.focused,
        ['#overdue-min'],
        `${lang}: Apply again: focus to the refused field`
      );
    } finally {
      watch.restore();
      m.unmount();
    }
  });
}

test('task sw1: Overdue: a refused address read takes no focus; folded, a refusal after Apply focuses Filters', async (t) => {
  signIn('vi');
  const { api } = stubApi();
  const watch = watchFocus(true);
  const m = await mountPage(PAGE, {
    route: '/overdue?asOf=2026-11-30&min=0',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!errorAt(m, 'minDaysOverdue'));
    await turn();
    t.equal(
      flat(errorAt(m, 'minDaysOverdue')),
      translate('vi', 'overdue.minDaysRefused', {
        max: formatNumber(36500, 'vi'),
      }),
      'opened from the address: the words at the field'
    );
    t.deepEqual(watch.focused, [], 'opened from the address: focus not moved');

    // Fix it, then refuse again by Apply, with the bar folded (390 px).
    await m.push('/overdue?asOf=2026-11-30&min=5');
    await waitFor(() => !errorAt(m, 'minDaysOverdue'));
    typeIn(m.one('overdue-min')!, '0');
    await settle();
    await (m.one('overdue-form')!.props.onSubmit as (e: unknown) => unknown)({
      preventDefault() {},
    });
    await waitFor(() => !!errorAt(m, 'minDaysOverdue'));
    await turn();
    t.deepEqual(
      watch.focused,
      ['filters-toggle'],
      'folded: focus to the Filters button'
    );
  } finally {
    watch.restore();
    m.unmount();
  }
});

test('task sw1: Overdue: a refused As of, in the page’s words', async (t) => {
  signIn('pl');
  const api = new Proxy(
    {},
    {
      get: (_t, name) =>
        name === 'then'
          ? undefined
          : () =>
              Promise.reject(
                new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
                  issues: [
                    {
                      field: 'asOf',
                      message:
                        'must be a date string YYYY-MM-DD; got "2026-13-40"',
                      rule: 'date',
                    },
                  ],
                })
              ),
    }
  );
  const m = await mountPage(PAGE, {
    route: '/overdue?asOf=2026-13-40',
    mocks: mocks(api),
  });
  try {
    await waitFor(() => !!errorAt(m, 'asOf'));
    t.equal(
      flat(errorAt(m, 'asOf')),
      // Task vf1: the shared words for a date (overdue.asOfRefused retired).
      translate('pl', 'fieldRefused.date'),
      'pl: the page’s words'
    );
    t.notOk(flat(m.root).includes('YYYY'), 'not the view’s English');
  } finally {
    m.unmount();
  }
});

// The last test: signed out, the language and the globals as before this
// spec (task ga4: it left the session in Polish for the next file).
test('task sw1: signed out, the globals as before', (t) => {
  takeBack(t, before, session);
});
