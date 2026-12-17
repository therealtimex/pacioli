/**
 * Task vn11 (issue 109; Product/UX vn11 ask 5): the contractor tax return
 * 01/NTNN by month, the server mocked, synthetic data only (rule 9).
 * - the month's tax says when it isn't whole (S2-1): a contractor left out,
 *   books that differ, tax with no contractor; no figure when nobody is
 *   decided or a VND rate is missing;
 * - a line for each of the form's columns (S3-1), the kind of work with the
 *   rates (S3-2), terms changed since (S3-6), the tie in the books' money;
 * - an empty month keeps To look at (S3-3) and names the latest (answer 3);
 * - the way to the terms carries the month (S3-5); a named approver reads
 *   that the owner decides; Print only with figures (S4-3).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { viewerMayOpen } from '../src/lib/credentials';
import {
  changedSince,
  contractorMonthOf,
  inDoubt,
  nextKey,
  sameAsOwnReturn,
  contractorMonths,
  lastMonth,
  latestMonth,
  missingRatesOf,
  monthDue,
  monthsWithReturn,
  paymentsIn,
} from '../src/lib/fctReturn';
import type { FctReturn } from '../src/lib/fctReturn';
import { NO_TERMS, runWords } from '../src/lib/fctTerms';
import type { ForeignContractors } from '../src/lib/fctTerms';
import type { Lang } from '../src/lib/i18n';
import { fromReturn, ratesLink } from '../src/lib/vndRates';
import { LANGUAGES } from '../src/locales';
import {
  BUSY,
  delta,
  DELTA,
  EMPTY,
  harbor,
  HARBOR,
  late,
  MONTH,
  ORION,
  orion,
  QUIET,
  REINSURER,
  reinsurer,
  taxAlone,
  USD,
} from '../gallery/fctReturnSample';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ContractorReturn.vue');
const TOKEN = 'synthetic-owner-key-vn11';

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
type Who = 'owner' | 'approver';
function as(who: Who, lang: Lang = 'en') {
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
    company: { id: 'sample-vn', name: 'Sample VN (sample)', currency: 'VND' },
    companyView: {
      companyName: 'Sample VN (sample)',
      currency: 'VND',
      country: 'Vietnam',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const inLang =
  (lang: Lang) =>
  (key: string, vars: Record<string, string> = {}) =>
    words(lang)[key].replace(/\{(\w+)\}/g, (_m, k: string) => vars[k]);
const w = inLang('en');
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

const contractor = (party: string, returnMonths: string[], on?: string) => ({
  party,
  terms: { ...NO_TERMS, foreignContractor: true },
  vatPercent: 5,
  citPercent: 5,
  notDecided: [],
  returnMonths,
  lastChange: on
    ? { on, by: 'Sample Owner', byOwner: true, reason: null }
    : null,
});
const WHO: ForeignContractors = {
  contractors: [
    contractor(HARBOR, ['2026-06', '2026-08', '2026-10'], '2026-11-03'),
    contractor(ORION, ['2026-08'], '2026-08-31'),
  ],
  others: [],
  paidMonths: [],
  booksCurrency: 'VND',
  vatRates: [],
  citRates: [],
  borneTaxAccounts: [],
};
let ret: () => FctReturn | Error = () => MONTH;
let who: ForeignContractors = WHO;
let sent: Any[] = [];
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      view: async (_token: string, name: string) => {
        if (name !== 'foreign-contractors') throw new Error(name);
        return { foreignContractors: who };
      },
      viewPost: async (_token: string, name: string, body: Any) => {
        if (name !== 'fct-return') throw new Error(name);
        sent.push(body);
        const out = ret();
        if (out instanceof Error) throw out;
        return { fctReturn: out };
      },
    },
    token: () => TOKEN,
    handleError,
  },
});
async function page(
  answer: FctReturn | Error,
  as_: Who = 'owner',
  lang: Lang = 'en',
  query = '?period=2026-08'
) {
  as(as_, lang);
  ret = () => answer;
  sent = [];
  return mountPage(PAGE, {
    mocks: mocks(),
    route: `/contractor-return${query}`,
  });
}
type Page = Awaited<ReturnType<typeof page>>;
const all = (p: Page, at: string, tag: string) =>
  allNodes(p.one(at)!).filter((n: TestNode) => n.tag === tag);
const hrefs = (p: Page, at: string) =>
  all(p, at, 'a').map((n: TestNode) => String(n.props.href));
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The block's lines: column number → its words. */
const lines = (p: Page, party: string) =>
  Object.fromEntries(
    allNodes(p.one(`fct-return-block-${party}`)!)
      .filter((n: TestNode) => n.props['data-col'])
      .map((n: TestNode) => [n.props['data-col'], clean(textOf(n))])
  ) as Record<string, string>;
const AUGUST = 'August 2026';

test('vn11 r1: one contractor: the tax for the month, a line for each column, the same in the books', async (t) => {
  const p = await page(MONTH);
  t.deepEqual(sent, [{ period: '2026-08', contractors: [] }], 'stored terms');
  t.ok(
    p.text('fct-return-total').includes(w('fctReturn.total', { month: AUGUST }))
  );
  t.match(p.text('fct-return-total-all'), /10,000,000 VND/);
  t.equal(p.one('fct-return-not-whole'), null, 'nothing missing, nothing said');
  t.equal(p.one('fct-return-left-out'), null);
  const l = lines(p, HARBOR);
  t.deepEqual(
    Object.keys(l),
    ['5', '6', '7', '8', '9', '10', '11', '12', '13', '14'],
    'one number, one line (S3-1)'
  );
  t.match(l['5'], /90,000,000$/);
  t.match(l['6'], /JV-1012.*2026-08-12$/);
  t.ok(l['8'].includes(w('fctTerms.vat.services.name')), 'kind of work (S3-2)');
  t.match(l['8'], /5%$/);
  t.ok(l['11'].includes(w('fctTerms.cit.services.name')));
  t.match(clean(p.text('fct-return-ties')), /5,000,000 VND on 3331/);
  t.ok(p.text('fct-return-basis').includes(w('fctReturn.basisSingle')));
  t.ok(p.one('fct-return-print'), 'something to print');
  t.equal(p.one('fct-return-look'), null);
  p.unmount();
});

test('vn11 r2: the total says when it isn’t whole (S2-1)', async (t) => {
  const p = await page(BUSY);
  const said = clean(p.text('fct-return-not-whole'));
  t.ok(said.includes(w('fctReturn.without', { names: DELTA })), 'left out');
  t.ok(said.includes(w('fctReturn.booksDiffer', { party: ORION })), 'differs');
  t.notOk(said.includes(HARBOR), 'not the one that ties');
  t.ok(said.includes(w('fctReturn.loose', { account: '3334' })), 'no name');
  const id = hrefs(p, 'fct-return-differ')[0].slice(1);
  t.ok(
    allNodes(p.one(`fct-return-block-${ORION}`)!).some(
      (n: TestNode) => n.props.id === id
    ),
    'the link lands on that contractor’s block'
  );
  const differs = clean(p.text('fct-return-differs'));
  t.equal(
    differs.includes(
      w('fctReturn.differs.vat', {
        account: '3331',
        books: '0 VND',
        expected: '10,000,000 VND',
      })
    ),
    true
  );
  t.notOk(/CIT: 3334/.test(differs), 'only the tax that differs');
  t.ok(differs.includes('JV-1015'));
  // Orion's price is before tax, and its VAT isn't in the month's books.
  t.ok(differs.includes(w('fctReturn.lowNextNet')), 'and what to do');
  const l = lines(p, ORION);
  t.match(l['6'], /PAY-1003.*100,000,000.*PAY-1007.*80,000,000/);
  t.ok(l['7'].includes(w('fctReturn.grossedUp')));
  t.equal(p.one(`fct-return-block-${QUIET}`), null, 'no block of zeros (S4-1)');
  t.ok(p.text('fct-return-idle').includes(QUIET));
  t.notOk(p.text('fct-return-basis').includes(w('fctReturn.basisSingle')));
  p.unmount();

  const three = [1, 2, 3].map((n) => ({ ...delta, party: `Left ${n}` }));
  const many = await page({ ...MONTH, undecided: three });
  t.equal(
    clean(many.text('fct-return-without')),
    w('fctReturn.withoutCount.other', { count: '3' }),
    'above two: how many'
  );
  many.unmount();
  const none = await page({ ...MONTH, contractors: [], undecided: [delta] });
  t.ok(none.one('fct-return-no-total'));
  t.equal(none.one('fct-return-total-all'), null, 'never a total of 0');
  t.equal(none.one('fct-return-print'), null);
  none.unmount();
  const idleOnly = await page({
    ...MONTH,
    undecided: [{ ...delta, movement: false }],
  });
  t.equal(
    idleOnly.one('fct-return-not-whole'),
    null,
    'nothing paid: the total is whole'
  );
  idleOnly.unmount();
});

test('vn11 r3: to the terms and back, the month with it; an approver reads who decides (S3-5)', async (t) => {
  let p = await page(BUSY);
  for (const at of [
    'fct-return-left-out',
    `fct-return-block-${HARBOR}`,
    'fct-return-possible',
  ])
    t.ok(
      hrefs(p, at).some((h) =>
        /^\/contractor-tax\?party=.*from=contractor-return&period=2026-08$/.test(
          h
        )
      ),
      at
    );
  p.unmount();
  p = await page(BUSY, 'approver');
  t.deepEqual(hrefs(p, 'fct-return-left-out'), [], 'no link to decide');
  t.equal(p.text('fct-return-owner-decides'), w('fctReturn.ownerDecides'));
  t.deepEqual(hrefs(p, 'fct-return-possible'), [], 'nor to mark');
  p.unmount();
  t.notOk(viewerMayOpen('contractor-return'), 'not a viewer’s page');
  t.end();
});

test('vn11 r4: to look at: what changes the figures first, then five suppliers and all (S3-4)', async (t) => {
  const p = await page(BUSY);
  const words_ = clean(p.text('fct-return-look'));
  const at = ['JV-1021', 'JV-1019', 'Overseas Supplier 1'].map((x) =>
    words_.indexOf(x)
  );
  t.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], at.join());
  t.equal(all(p, 'fct-return-possible', 'li').length, 5);
  t.equal(
    p.text('fct-return-possible-all'),
    w('fctTerms.showAll', { count: '7' })
  );
  await p.click('fct-return-possible-all');
  t.equal(all(p, 'fct-return-possible', 'li').length, 7);
  t.equal(p.one('fct-return-possible-all'), null);
  p.unmount();
});

test('vn11 r5: an empty month keeps To look at and names the latest (S3-3, answer 3)', async (t) => {
  let p = await page(EMPTY);
  t.ok(
    p.text('fct-return-empty').includes(w('fctReturn.empty', { month: AUGUST }))
  );
  t.equal(p.one('fct-return-total'), null, 'no zeros');
  t.equal(p.one('fct-return-print'), null, 'nothing to print (S4-3)');
  t.ok(p.one('fct-return-unattributed'));
  t.ok(p.one('fct-return-possible'));
  t.deepEqual(hrefs(p, 'fct-return-empty'), [
    '/contractor-return?period=2026-10',
  ]);
  const options = all(p, 'fct-return-month', 'option').map((n: TestNode) =>
    clean(textOf(n))
  );
  t.ok(options.includes(w('fctReturn.monthWith', { month: 'October 2026' })));
  t.ok(options.includes('September 2026'));
  t.equal(options[options.length - 1], 'July 2026', 'the form’s first month');
  p.unmount();
  who = { ...WHO, contractors: [] };
  p = await page({ ...EMPTY, possibleContractors: [], ledger: MONTH.ledger });
  t.ok(p.one('fct-return-none-marked'));
  t.equal(p.one('fct-return-latest'), null);
  who = WHO;
  p.unmount();
});

test('vn11 r6: terms changed after the month ended say so, with the day (S3-6)', async (t) => {
  const p = await page(BUSY);
  const block = (party: string) =>
    clean(textOf(p.one(`fct-return-block-${party}`)!));
  const since = w('fctReturn.changedSince', { date: '2026-11-03' });
  t.ok(block(HARBOR).includes(since));
  t.notOk(
    block(ORION).includes(w('fctReturn.changedSince', { date: '2026-08-31' })),
    'the month’s last day is in the month'
  );
  p.unmount();
});

test('vn11 r7: books in dollars: both sides of the tie in dollars; a missing rate, no figure', async (t) => {
  let p = await page(USD);
  t.ok(
    clean(p.text('fct-return-differs')).includes(
      w('fctReturn.differs.vat', {
        account: '3331',
        books: '190.00 USD',
        expected: '196.08 USD',
      })
    )
  );
  t.match(p.text('fct-return-total-all'), /10,000,000 VND/);
  t.ok(p.one('fct-return-rate-changed'));
  p.unmount();
  p = await page(
    new ApiError(400, 'VALIDATION_ERROR', 'x', {
      reason: 'VND_RATE_MISSING',
      documents: [
        {
          referenceType: 'Payment',
          referenceName: 'PAY-1003',
          date: '2026-08-05',
        },
      ],
      count: 1,
    })
  );
  t.equal(p.one('fct-return-total'), null, 'no total at all');
  t.equal(p.one('fct-return-print'), null);
  t.deepEqual(
    hrefs(p, 'vat-return-refused').filter((h) => h.startsWith('/vnd-rates')),
    [
      '/vnd-rates?for=contractor-return&period=2026-08&from=2026-08-05&to=2026-08-05',
    ]
  );
  p.unmount();
  t.deepEqual(
    fromReturn(ratesLink('contractor-return', '2026-08', []).query)?.back,
    { path: '/contractor-return', query: { period: '2026-08' } },
    'and back to the month'
  );
  t.equal(missingRatesOf(new ApiError(500, 'INTERNAL', 'x')), null);
});

test('vn11 r8: the paper: the form’s table, with what isn’t whole on it', async (t) => {
  for (const lang of ['en', 'vi'] as const) {
    const p = await page(BUSY, 'owner', lang);
    const form = clean(p.text('fct-form'));
    const say = inLang(lang);
    t.ok(form.includes(say('vatReturn.preview')), `${lang} preview`);
    t.ok(
      form.includes(`${say('fctReturn.leftOut')} ${DELTA}`),
      `${lang} left out, and that it is`
    );
    t.ok(form.includes(say('fctTerms.vatCut')), `${lang} the 2026 VAT cut`);
    t.ok(form.includes(say('fctReturn.booksDiffer', { party: ORION })));
    t.ok(form.includes('Tổng số thuế phải nộp vào Ngân sách Nhà nước'));
    t.ok(form.includes('[13=(10x11)-(12)]'), 'the column numbers');
    t.ok(form.includes(say('fctReturn.accountantFills')));
    t.deepEqual(all(p, 'fct-form', 'a'), [], 'no links');
    t.deepEqual(all(p, 'fct-form', 'button'), [], 'no buttons');
    const span = (n: TestNode) => Number(n.props.colspan ?? 1);
    const widths = all(p, 'fct-form', 'tbody')[0]
      .children.filter((n: TestNode) => n.tag === 'tr')
      .map((r: TestNode) =>
        r.children
          .filter((c: TestNode) => c.tag === 'td')
          .reduce((n: number, c: TestNode) => n + span(c), 0)
      );
    t.deepEqual(widths, [15, 15, 15], 'every row has the form’s columns');
    p.unmount();
  }
  t.end();
});

test('vn11 r9: the months, and the parts', (t) => {
  t.equal(lastMonth('2026-12-16'), '2026-11');
  t.equal(lastMonth('2027-01-02'), '2026-12');
  t.equal(lastMonth('2026-07-20'), '2026-07', 'the form’s first');
  t.deepEqual(contractorMonths('2027-01-02'), [
    '2027-01',
    '2026-12',
    '2026-11',
    '2026-10',
    '2026-09',
    '2026-08',
    '2026-07',
  ]);
  t.equal(contractorMonthOf('2026-08', '2026-12-16'), '2026-08');
  for (const bad of ['2026-06', '2027-01', '2026-Q3', '2026-13', '', undefined])
    t.equal(contractorMonthOf(bad, '2026-12-16'), null, String(bad));
  const months = monthsWithReturn(WHO);
  t.deepEqual(
    [...months].sort(),
    ['2026-08', '2026-10'],
    'not before the form'
  );
  t.equal(latestMonth(months, '2026-09-10'), '2026-08', 'never ahead');
  t.equal(latestMonth(new Set(), '2026-09-10'), null);
  t.equal(paymentsIn(BUSY), 4, 'the one left out counts');
  t.equal(monthDue('2026-08'), '2026-09-20');
  t.equal(monthDue('2026-12'), '2027-01-20', 'over the year end');
  t.deepEqual([...changedSince(MONTH, WHO)], [[HARBOR, '2026-11-03']]);
  t.equal(
    runWords({ from: '2026-08', to: '2026-08' }, 'vi', inLang('vi')),
    'tháng 8 năm 2026'
  );
  t.end();
});

test('vn11 r11: for each payment, due soon after it; one payment is said only when there was one', async (t) => {
  let p = await page(MONTH);
  const total = clean(p.text('fct-return-total'));
  t.ok(total.includes(w('fctReturn.basis')), 'in the box, under its heading');
  t.ok(total.includes(w('fctReturn.basisMonth', { date: '2026-09-20' })));
  t.ok(total.includes(w('fctReturn.basisSingle')), 'one paid once');
  p.unmount();
  p = await page({ ...MONTH, undecided: [delta] });
  t.notOk(
    p.text('fct-return-basis').includes(w('fctReturn.basisSingle')),
    'one decided and one left out, each paid once: two payments (S2-1)'
  );
  p.unmount();
  p = await page({ ...MONTH, contractors: [], undecided: [delta] });
  t.ok(
    p.text('fct-return-basis').includes(w('fctReturn.basis')),
    'nobody decided: still due'
  );
  t.notOk(
    p.text('fct-return-basis').includes(w('fctReturn.basisSingle')),
    'there are no figures to be the same'
  );
  p.unmount();
  for (const l of LANGUAGES) {
    t.match(words(l.code)['fctReturn.basis'], /10/, `${l.code} the 10 days`);
    t.match(words(l.code)['fctReturn.reinsurer'], /01\/TBH/, l.code);
  }
});

test('vn11 r12: a line that takes in reinsurance: another form, on screen and paper', async (t) => {
  let p = await page({ ...MONTH, contractors: [reinsurer] });
  const said = w('fctReturn.reinsurer', { party: REINSURER });
  t.ok(clean(p.text('fct-return-not-whole')).includes(said));
  t.ok(clean(p.text('fct-form-not-whole')).includes(said));
  p.unmount();
  p = await page(MONTH);
  t.equal(p.one('fct-return-reinsurer'), null, 'nobody else');
  t.ok(
    clean(p.text('fct-form')).includes(
      w('fctReturn.basisMonth', { date: '2026-09-20' })
    ),
    'the paper has the dates too'
  );
  p.unmount();
});

test('vn11 r13: paid in one month, its tax recorded in the next: neither month reads as whole', async (t) => {
  for (const [c, key] of [
    [late, 'fctReturn.low'],
    [taxAlone, 'fctReturn.taxOnly'],
  ] as const) {
    const p = await page({ ...MONTH, contractors: [c] });
    const said = w(key, { party: HARBOR });
    t.ok(clean(p.text('fct-return-not-whole')).includes(said), `${key} box`);
    t.ok(clean(p.text('fct-form-not-whole')).includes(said), `${key} paper`);
    t.notOk(
      p.text('fct-return-basis').includes(w('fctReturn.basisSingle')),
      `${key}: its own return does not have these figures`
    );
    const notice = p.text('fct-return-differs');
    t.ok(notice.includes(w(`${key}Why`)), `${key} why`);
    t.notOk(
      notice.includes(w('fctReturn.differs.next')),
      `${key}: the entry may be right, so not "correct the entry"`
    );
    t.equal(
      notice.includes(w('fctReturn.lowNext')),
      key === 'fctReturn.low',
      `${key}: look in the next month only when tax is missing`
    );
    p.unmount();
  }
  t.equal(inDoubt(harbor), null, 'the same tax in the books');
  t.equal(inDoubt(orion), null, 'a price before tax: worked out from it');
});

test('vn11 r14: the tax may be in another month: where to look, for a price before tax too, and when one payment has the month’s figures', async (t) => {
  const net = { ...late, priceIncludesTax: false };
  const netTax = { ...taxAlone, priceIncludesTax: false };
  for (const [c, key] of [
    [net, 'fctReturn.lowNextNet'],
    [netTax, 'fctReturn.taxOnlyNextNet'],
  ] as const) {
    const p = await page({ ...MONTH, contractors: [c] });
    const notice = p.text('fct-return-differs');
    t.ok(notice.includes(w(key)), key);
    t.notOk(notice.includes(w('fctReturn.differs.next')), `${key}, not fix it`);
    t.ok(
      clean(p.text('fct-return-not-whole')).includes(
        w('fctReturn.booksDiffer', { party: HARBOR })
      ),
      'and not "too low": it is worked out from what was paid'
    );
    p.unmount();
  }
  const more = {
    ...harbor,
    ledger: { vat: '9000000.00', cit: '9000000.00', ties: false },
  };
  t.equal(nextKey(more), 'fctReturn.differs.next');
  t.equal(inDoubt({ ...more, priceIncludesTax: false }), null);
  // July's late tax in August: August is worked out on too much.
  const high = await page({ ...MONTH, contractors: [more] });
  for (const at of ['fct-return-not-whole', 'fct-form-not-whole'])
    t.ok(
      clean(high.text(at)).includes(w('fctReturn.high', { party: HARBOR })),
      `${at}: may be too high`
    );
  const why = high.text('fct-return-differs');
  t.ok(why.includes(w('fctReturn.highWhy')), 'and why');
  t.ok(why.includes(w('fctReturn.differs.next')), 'and where to look');
  high.unmount();
  for (const l of LANGUAGES)
    t.match(
      words(l.code)['fctReturn.differs.next'],
      /another month|tháng khác|innego miesiąca/,
      `${l.code}: more tax than asked may be another month’s`
    );

  const pay = {
    ...harbor.payments[0],
    schemaName: 'JournalEntry',
    name: 'JV-1',
  };
  const own = {
    ...harbor,
    payments: [pay],
    withholdings: [
      {
        ...harbor.withholdings[0],
        ...{ schemaName: 'JournalEntry', name: 'JV-1' },
      },
    ],
  };
  const of = (c: typeof harbor, more = {}) =>
    sameAsOwnReturn({
      ...MONTH,
      contractors: [c],
      undecided: [],
      ledger: { ...MONTH.ledger, unattributed: [] },
      ...more,
    });
  t.equal(of(own), true, 'one payment with its own tax');
  t.equal(
    of({ ...own, withholdings: [{ ...own.withholdings[0], name: 'JV-2' }] }),
    false,
    'tax in another entry, though it ties: it may be another month’s'
  );
  t.equal(of({ ...own, ledger: { ...own.ledger, ties: false } }), false);
  const second = { ...pay, name: 'JV-3' };
  t.equal(
    of({
      ...own,
      payments: [pay, second],
      withholdings: [
        own.withholdings[0],
        { ...own.withholdings[0], name: 'JV-3' },
      ],
    }),
    false,
    'two payments, each with its own tax'
  );
  t.equal(
    of(own, {
      ledger: {
        ...MONTH.ledger,
        unattributed: [
          {
            schemaName: 'JournalEntry',
            name: 'JV-9',
            date: '2026-09-30',
            amount: '1000000.00',
            account: '3334',
          },
        ],
      },
    }),
    false,
    'tax with no contractor on it'
  );
  t.equal(of(own, { undecided: [delta] }), false, 'someone left out');
});

test('vn11 r10: the words: every key in each language', (t) => {
  const keys = Object.keys(words('en')).filter(
    (k) => k.startsWith('fctReturn.') && !k.includes('withoutCount')
  );
  t.ok(keys.length > 50, `${keys.length} keys`);
  for (const l of LANGUAGES)
    t.deepEqual(
      keys.filter((k) => !(k in words(l.code))),
      [],
      l.code
    );
  t.end();
});

test('vn11 return: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});

test('vn11 r15: the paper is landscape from its own named page, in the CSS', (t) => {
  const form = fs.readFileSync(
    path.join(__dirname, '../src/components/FctReturnForm.vue'),
    'utf8'
  );
  t.match(form, /@page fct-form \{\s*size: A4 landscape;/);
  t.match(form, /\.fct-form-paper \{\s*page: fct-form;/);
  const page = fs.readFileSync(
    path.join(__dirname, '../src/pages/ContractorReturn.vue'),
    'utf8'
  );
  t.notOk(
    /createElement\('style'\)/.test(page),
    'a style added while printing is blocked by the server’s policy'
  );
  t.end();
});
