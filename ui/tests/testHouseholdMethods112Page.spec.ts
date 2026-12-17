/**
 * issue 112 (task vn12): the page of a household's income tax by each of
 * its two methods, on the synthetic sample (ui/gallery/sample/
 * householdMethods.ts), the server mocked. Built to the lead's and
 * Product/UX's answers:
 * - the result first in each column, revenue before income whatever the
 *   amounts; both income readings with an "if"; one when they agree;
 * - nothing that recommends or compares; a method that isn't open said
 *   above its figures; a missing figure's reason and its way out;
 * - the year in the address; Back to where the owner came from;
 * - the link to the tax status last, only with a choice and for the owner.
 */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import { ApiError } from '../src/lib/api';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { VIEWER_PAGES } from '../src/lib/credentials';
import { monthRunWords } from '../src/lib/householdMethods';
import {
  METHODS_2026,
  METHODS_DECEMBER,
  METHODS_LOSS,
  METHODS_MISSING,
  METHODS_OVER,
  METHODS_SO_FAR,
} from '../gallery/sample/householdMethods';
import { HOUSEHOLD_NEAR } from '../gallery/sample/household';
import { TAX_CARD_CROSSING } from '../gallery/sample/householdTax';
import { mountPage, settle, waitFor } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAGE = path.resolve(__dirname, '../src/pages/HouseholdMethods.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

function signedIn(lang: Lang = 'en', named = false, viewer = false) {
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
  const s =
    require('../src/lib/session') as typeof import('../src/lib/session');
  if (viewer) s.signIn('synthetic-viewer', 'Người Xem Mẫu', 'viewer', null);
  else if (named)
    s.signIn('synthetic-named', 'Người Duyệt Mẫu', 'approver', null, 'APR-1');
  else s.signIn(OWNER_TOKEN, 'Chủ Hộ Mẫu', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Hộ Mẫu', currency: 'VND' },
    companyView: {
      companyName: 'Hộ Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
  return s;
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

let reads: { name: string; query: Any }[] = [];
async function page(answer: unknown, route = '/household-methods') {
  reads = [];
  const p = await mountPage(PAGE, {
    route,
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async (_t: string, name: string, query: Any = {}) => {
            reads.push({ name, query });
            if (answer instanceof Error) throw answer;
            return { householdMethods: answer };
          },
        },
        token: () => OWNER_TOKEN,
        handleError: (e: unknown) => String((e as Error).message ?? e),
      },
    },
  });
  for (let i = 0; i < 6; i++) await settle(2);
  return p;
}
const view = (methods: unknown, years = [2026, 2027]) => ({
  today: '2027-01-15',
  years,
  methods,
});
const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

test('issue 112: the result first in each column, revenue first, both readings with an "if"', async (t) => {
  signedIn();
  const p = await page(view(METHODS_2026));
  const all = squash(p.text('methods'));
  const at = (s: string) => all.indexOf(s);
  t.ok(
    at('Tax on revenue') > 0 && at('Tax on revenue') < at('Tax on income'),
    'revenue first'
  );
  const rev = squash(p.text('methods-on-revenue'));
  t.ok(
    /^Tax on revenue\s*Income tax after the 30% reduction\s*3,500,000/.test(
      rev
    ),
    `the result leads: ${rev.slice(0, 90)}`
  );
  const s = squash(p.text('methods-income-result'));
  t.ok(
    /31,500,000 if the 1 billion doesn't come off/.test(s),
    'one reading, with its if'
  );
  t.ok(/come off\s*0 if the 1 billion does come off/.test(s), 'the other');
  t.equal(p.byTest('methods-working').length, 2, 'both worked out');
  t.ok(p.one('methods-unconfirmed'), 'what isn’t confirmed, above');
  t.ok(at('One point of the law') < at('Tax on revenue'), 'before the columns');
  t.ok(
    squash(p.text('methods-costs-line')).includes(
      'No costs in: February – March, July.'
    ),
    'the months with no costs, in the income column'
  );
  t.ok(all.includes('VAT is the same either way'), 'VAT said once');
  t.notOk(
    /cheaper|you save|we recommend|difference/i.test(all),
    'nothing recommends'
  );
  t.ok(p.one('methods-to-settings'), 'the owner’s link to the tax status');
  t.ok(p.one('methods-choice-made'), '2026’s choice is made');
  p.unmount();
  t.end();
});

test('issue 112: not open, no figure, one reading, 1 billion or less', async (t) => {
  signedIn();
  let p = await page(view(METHODS_OVER));
  t.ok(
    squash(p.text('methods-revenue-open')).startsWith(
      'Not open to you for 2027'
    ),
    'said above the figures'
  );
  t.notOk(p.one('methods-to-settings'), 'no choice, no link');
  t.notOk(
    squash(p.text('methods')).includes('30% reduction'),
    'no reduction row'
  );
  t.ok(
    squash(p.text('methods-costs-line')).includes('45,000,000'),
    'the costs not taken off'
  );
  p = await page(view(METHODS_MISSING));
  t.ok(
    squash(p.text('methods-revenue-result')).includes('“Bán hàng”'),
    'the line with no group, in the result’s place'
  );
  t.equal(
    p.one('methods-to-groups')?.props.href,
    '/household?quarter=2026-Q4&focus=sector-groups',
    'and the way to choose it, on the tax card of that year'
  );
  t.ok(
    squash(p.text('methods-income-result')).includes('no costs'),
    'no costs: no figure'
  );
  t.notOk(p.one('methods-unconfirmed'), 'no reading shown, so none to explain');
  p = await page(view(METHODS_LOSS));
  t.equal(p.byTest('methods-working').length, 1, 'one working');
  t.notOk(p.one('methods-unconfirmed'), 'nothing said to be unconfirmed');
  t.ok(
    squash(p.text('methods-on-income')).includes('Below zero'),
    'a loss is said as one'
  );
  t.equal(
    squash(p.text('methods-revenue-open')),
    'Open to you again from 2028-01-01',
    'the 2 years in a row'
  );
  p = await page(view(METHODS_SO_FAR));
  t.ok(squash(p.text('methods-under')).includes('so far'), 'this year: so far');
  t.notOk(p.one('methods-on-revenue'), 'no columns');
  t.end();
});

test('issue 112: while the year before still runs, what is open is said on its revenue so far', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang);
    for (const rule of ['choice', 'unsure', 'incomeOnly'] as const) {
      const said = async (revenueSoFar: boolean) => {
        const p = await page(
          view({
            ...METHODS_DECEMBER,
            choice: {
              ...METHODS_DECEMBER.choice,
              rule,
              revenueSoFar,
              revenueBefore: '2900000000.00',
              limit: '10000000000',
            },
          })
        );
        const s = p.text('methods-choice-words');
        p.unmount();
        return s;
      };
      const now = await said(true);
      const past = await said(false);
      t.notEqual(now, past, `${lang} ${rule}: not said as settled`);
      t.ok(
        /so far|đến nay|dotąd/.test(now) && !/so far|đến nay|dotąd/.test(past),
        `${lang} ${rule}: ${now}`
      );
      t.notOk(
        /methods\.|\{\w+\}/.test(now + past),
        `${lang} ${rule}: filled in`
      );
      if (rule !== 'incomeOnly')
        t.ok(
          now.includes(rule === 'choice' ? ' 3 ' : ' 10 '),
          `${lang} ${rule}: the limit that changes it`
        );
    }
  }
  t.end();
});

test('issue 112: the year in the address, Back, the sign-ins and failures', async (t) => {
  signedIn();
  let p = await page(view(METHODS_2026), '/household-methods');
  t.deepEqual(reads, [{ name: 'household-methods', query: {} }], 'one read');
  t.ok(
    squash(p.text('methods')).includes('← Household business books'),
    'to the card'
  );
  p = await page(
    view(METHODS_SO_FAR),
    '/household-methods?year=2027&from=settings'
  );
  t.deepEqual(reads[0].query, { year: '2027' }, 'the year asked for');
  t.ok(squash(p.text('methods')).includes('← Settings'), 'Back to Settings');
  p = await page(view(null, []));
  t.ok(p.one('methods-none'), 'no rates: said, with no figures');
  p = await page(
    new ApiError(400, 'VALIDATION_ERROR', 'not one', {
      reason: 'NOT_HOUSEHOLD',
      organizationType: 'micro',
    })
  );
  t.ok(p.one('methods-none'), 'not a household: said, no Try again');
  p = await page(new Error('offline'));
  t.notOk(p.one('methods-none'), 'a failed read is a failure');
  signedIn('en', true);
  p = await page(view(METHODS_MISSING));
  t.notOk(p.one('methods-to-groups'), 'a named approver sets no groups');
  t.notOk(p.one('methods-to-settings'), 'and no tax status');
  t.notOk(VIEWER_PAGES.has('household-methods'), 'not a viewer’s page');
  t.end();
});

test('issue 112: the ways in: the tax card (not a viewer’s), and the tax status in Settings', async (t) => {
  const src = path.resolve(__dirname, '../src');
  const from = async (file: string, route: string, api: Any) => {
    const p = await mountPage(path.join(src, 'pages', file), {
      route,
      mocks: {
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': { api, token: () => OWNER_TOKEN, handleError: String },
      },
    });
    for (let i = 0; i < 10; i++) await settle(2);
    return p;
  };
  const card = (more = '') =>
    from('Household.vue', `/household?from=2026-10-01&to=2026-12-31${more}`, {
      view: async () => ({
        household: { ...HOUSEHOLD_NEAR, taxCard: TAX_CARD_CROSSING },
      }),
    });
  signedIn();
  let p = await card();
  t.equal(
    p.one('household-tax-methods-link')?.props.href,
    '/household-methods',
    'the owner, from the card'
  );
  p.unmount();
  // From "Choose the sector groups": on to the card's button, once; only
  // when the address asks for it.
  const focused = async (focus: string) => {
    const doc = globalThis.document as Any;
    const was = doc.querySelector;
    const got: string[] = [];
    doc.querySelector = (sel: string) => ({
      focus: () => got.push(sel),
      setAttribute() {},
      scrollIntoView() {},
    });
    try {
      const q = await card(`&quarter=2026-Q4${focus}`);
      q.unmount();
    } finally {
      doc.querySelector = was;
    }
    return got.filter((x) => x.includes('household-tax'));
  };
  t.deepEqual(
    await focused('&focus=sector-groups'),
    ['[data-test="household-tax-open"]'],
    'from the missing figure: focus on the sector groups button'
  );
  t.deepEqual(await focused(''), [], 'opened otherwise: focus left alone');
  signedIn('en', true);
  p = await card();
  t.ok(p.one('household-tax-methods-link'), 'a named approver too');
  p.unmount();
  signedIn('en', false, true);
  p = await card();
  t.ok(p.one('household-tax-card'), 'a viewer sees the card');
  t.notOk(p.one('household-tax-methods-link'), 'without the link');
  p.unmount();
  signedIn();
  p = await from('Settings.vue', '/settings?focus=household-tax-status', {
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        organizationType: 'household',
        householdTaxStatus: {
          asOf: '2026-11-30',
          status: null,
          effectiveFrom: null,
        },
      },
    }),
    approverActions: async () => ({ actions: [] }),
  });
  await waitFor(() => !!p.one('household-methods-link'));
  t.equal(
    p.one('household-methods-link')?.props.href,
    '/household-methods?from=settings',
    'from the tax status'
  );
  p.unmount();
  t.end();
});

test('issue 112: the words in en, vi and pl', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang);
    for (const m of [
      METHODS_2026,
      METHODS_OVER,
      METHODS_MISSING,
      METHODS_LOSS,
    ]) {
      const p = await page(view(m));
      const s = p.text('methods');
      t.notOk(/methods\.|\{\w+\}/.test(s), `${lang}: every word and value`);
    }
    t.ok(words(lang)['methods.link'], `${lang}: the link`);
  }
  t.equal(
    monthRunWords(['2026-01', '2026-03', '2026-04', '2026-12'], 'en'),
    'January, March – April, December'
  );
  t.equal(
    monthRunWords(['2026-01', '2026-03', '2026-04'], 'vi'),
    'tháng 1, tháng 3 – tháng 4',
    'small letters inside a Vietnamese sentence'
  );
  t.end();
});
