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
  ACCOUNTANT,
  BY_MONTH_ID,
  byMonthIssue,
  differing,
  byMonthMonths,
  changedSince,
  contractorMonthOf,
  inDoubt,
  nextKey,
  openedPayment,
  paymentOf,
  payLinkId,
  takeOpenedPayment,
  contractorMonths,
  lastMonth,
  latestMonth,
  missingRatesOf,
  monthsWithReturn,
} from '../src/lib/fctReturn';
import type { FctReturn } from '../src/lib/fctReturn';
import { NO_TERMS, returnBack, runWords } from '../src/lib/fctTerms';
import {
  changedEntries,
  LINK_QUESTION_ID,
  outcomeOf,
  unlinkable,
} from '../src/lib/fctTaxLink';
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
  LINK_ENTRIES,
  LINKED_ENTRIES,
  LOST,
  MONTH,
  MOVED_IN,
  MOVED_OUT,
  ORION,
  orion,
  QUIET,
  ONE,
  ONE_ASK,
  ONE_LINKED,
  ONE_WITHOUT,
  apartTwo,
  onOther,
  REINSURER,
  reinsurer,
  taxAlone,
  unrecorded,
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
let posts: Any[] = [];
let saveAnswer: () => unknown = () => ({});
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const out = saveAnswer();
        if (out instanceof Error) throw out;
        return out;
      },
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
  t.match(
    l['6'],
    /2026-08-12 JV-1012 90,000,000 ?Was due 2026-08-24 This payment’s return/,
    'its day, its due date, its own return (Product/UX ask 7)'
  );
  t.ok(l['8'].includes(w('fctTerms.vat.services.name')), 'kind of work (S3-2)');
  t.match(l['8'], /5%$/);
  t.ok(l['11'].includes(w('fctTerms.cit.services.name')));
  t.match(clean(p.text('fct-return-ties')), /5,000,000 VND on 3331/);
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
    for (const k of ACCOUNTANT)
      t.ok(form.includes(say(`fctReturn.accountant.${k}`)), `${lang} ${k}`);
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
  t.deepEqual([...changedSince(MONTH, WHO)], [[HARBOR, '2026-11-03']]);
  t.equal(
    runWords({ from: '2026-08', to: '2026-08' }, 'vi', inLang('vi')),
    'tháng 8 năm 2026'
  );
  t.end();
});

test('vn11 r11: due for each payment, or with the month once the owner said so (Product/UX ask 7)', async (t) => {
  let p = await page({ ...MONTH, undecided: [delta] });
  const total = () => clean(p.text('fct-return-total'));
  t.ok(total().includes(w('fctReturn.basis')), 'in the box, under its heading');
  t.ok(total().includes(w('fctReturn.basisMonth', { date: '2026-09-21' })));
  t.ok(total().includes(w('fctReturn.basisMonthNot')));
  t.ok(total().includes(w('fctReturn.holiday')));
  t.match(
    clean(p.text('fct-return-left-out')),
    /2026-08-18 PAY-1005 45,000,000 ?Was due 2026-08-28$/,
    'one left out: when it is due (S3-6)'
  );
  t.equal(
    hrefs(p, 'fct-return-left-out').length,
    1,
    'Decide it, no other link'
  );
  t.deepEqual(
    all(p, `fct-return-block-${HARBOR}`, 'a')
      .filter((n: TestNode) => String(n.props.href).includes('payment='))
      .map((n: TestNode) => [
        decodeURIComponent(String(n.props.href)),
        n.props['aria-label'],
      ]),
    [
      [
        '/contractor-return?period=2026-08&payment=JournalEntry/JV-1012',
        'This payment’s return: JV-1012',
      ],
    ]
  );
  p.unmount();

  p = await page({ ...MONTH, contractors: [], undecided: [delta] });
  t.ok(total().includes(w('fctReturn.basis')), 'nobody decided: still due');
  t.notOk(total().includes(w('fctReturn.basisOpen')), 'no return to open');
  p.unmount();

  p = await page({
    ...MONTH,
    declareByMonth: {
      inForce: true,
      periods: [{ from: '2026-08', stop: null }],
    },
  });
  t.ok(total().includes(w('fctReturn.dueByMonth', { date: '2026-09-21' })));
  t.notOk(total().includes(w('fctReturn.basis')));
  t.equal(p.one('fct-return-payment-due'), null, 'one date, the month’s');
  t.ok(
    clean(p.text('fct-form')).includes(
      w('fctReturn.dueByMonth', { date: '2026-09-21' })
    ),
    'the paper too'
  );
  p.unmount();

  const two = {
    ...harbor,
    payments: [
      { ...harbor.payments[0], figures: false },
      { ...harbor.payments[0], name: 'JV-2', dueOn: '2099-01-05' },
    ],
  };
  p = await page({ ...MONTH, contractors: [two] });
  const six = lines(p, HARBOR)['6'];
  t.ok(six.includes(w('fctReturn.due', { date: '2099-01-05' })), 'ahead');
  t.equal(
    six.split(w('fctReturn.noFiguresYet')).length,
    2,
    'the one without figures says so before the click (S3-2)'
  );
  p.unmount();
  for (const l of LANGUAGES) {
    t.match(words(l.code)['fctReturn.basis'], /10/, `${l.code} the 10 days`);
    t.match(words(l.code)['fctReturn.reinsurer'], /01\/TBH/, l.code);
  }
});

test('vn11 r16: reinsurers: not counted, said in ordinary text; alone, no total of 0 (S3-7)', async (t) => {
  let p = await page({ ...MONTH, otherForm: [onOther] });
  const said = w('fctReturn.elsewhere', { names: REINSURER });
  t.ok(clean(p.text('fct-return-elsewhere')).includes(said));
  t.equal(p.one('fct-return-not-whole'), null, 'decided: no warning');
  t.ok(clean(p.text('fct-form')).includes(said), 'on paper');
  p.unmount();
  p = await page({
    ...MONTH,
    contractors: [],
    totals: { '9': '0.00', '12': '0.00', '13': '0.00', '14': '0.00' },
    otherForm: [onOther],
  });
  t.ok(
    p
      .text('fct-return-only-elsewhere')
      .includes(w('fctReturn.onlyElsewhere', { month: AUGUST }))
  );
  t.ok(clean(p.text('fct-return-elsewhere')).includes(said), 'and why');
  for (const id of [
    'fct-return-empty',
    'fct-return-total-all',
    'fct-return-basis',
    'fct-return-print',
  ])
    t.equal(p.one(id), null, id);
  p.unmount();
});

test('vn11 r12: a line that takes in reinsurance: another form, on screen and paper', async (t) => {
  let p = await page({ ...MONTH, contractors: [reinsurer] });
  const said = w('fctReturn.reinsurer', { party: REINSURER });
  t.ok(clean(p.text('fct-return-not-whole')).includes(said));
  t.ok(clean(p.text('fct-form-not-whole')).includes(said));
  p.unmount();
  p = await page(MONTH);
  t.equal(p.one('fct-return-reinsurer'), null, 'nobody else');
  const transfer = {
    ...reinsurer,
    securitiesKind: 'securitiesTransfer' as const,
  };
  const q = await page({ ...MONTH, contractors: [transfer] });
  t.equal(q.one('fct-return-reinsurer'), null, 'decided: not asked');
  q.unmount();
  t.ok(
    clean(p.text('fct-form')).includes(
      w('fctReturn.basisMonth', { date: '2026-09-21' })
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

test('vn11 r14: the tax may be in another month: where to look, for a price before tax too', async (t) => {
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
});

const ONE_QUERY = '?period=2026-08&payment=JournalEntry/JV-1012';
test('vn11 r17: one payment’s return: its own figures, date and paper, and the way back to its line', async (t) => {
  let p = await page({ ...ONE, undecided: [delta] }, 'owner', 'en', ONE_QUERY);
  t.deepEqual(sent, [
    {
      period: '2026-08',
      contractors: [],
      payment: { schemaName: 'JournalEntry', name: 'JV-1012' },
    },
  ]);
  t.equal(p.one('fct-return-month'), null, 'no month to pick');
  t.ok(clean(p.text('page-back')).includes(AUGUST));
  t.ok(hrefs(p, 'page-back')[0].endsWith('/contractor-return?period=2026-08'));
  const total = clean(p.text('fct-return-total'));
  t.ok(total.startsWith(w('fctReturn.payment.total')));
  t.ok(total.includes(w('fctReturn.payment.wasDue', { date: '2026-08-24' })));
  t.notOk(total.includes(w('fctReturn.basis')));
  t.ok(
    total.includes(w('fctReturn.without', { names: DELTA })),
    'it also pays one left out (S3-3)'
  );
  t.equal(lines(p, HARBOR)['6'].endsWith('2026-08-12'), true);
  for (const at of [`fct-return-left-out`, `fct-return-block-${HARBOR}`]) {
    const link = hrefs(p, at).find((h) => h.includes('/contractor-tax'))!;
    const back = returnBack(
      Object.fromEntries(new URLSearchParams(link.split('?')[1]))
    );
    t.deepEqual(
      back?.to.query,
      { period: '2026-08', payment: 'JournalEntry/JV-1012' },
      `${at}: the terms lead back to the payment (S3-5)`
    );
  }
  t.ok(
    clean(p.text('fct-form')).includes(
      w('fctReturn.form.payment', {
        name: 'JV-1012',
        date: '2026-08-12',
        due: '2026-08-24',
      })
    ),
    'the paper says it is one payment’s'
  );
  p.unmount();

  p = await page(
    {
      ...ONE,
      contractors: [
        {
          ...harbor,
          priceIncludesTax: false,
          ledger: {
            vat: '0.00',
            cit: '0.00',
            ties: false,
            compared: false,
            elsewhere: [
              { schemaName: 'JournalEntry', name: 'JV-9', date: '2026-08-30' },
            ],
          },
        },
      ],
    },
    'owner',
    'en',
    ONE_QUERY
  );
  t.ok(
    clean(p.text('fct-return-not-compared')).includes(
      w('fctReturn.payment.notCompared', { names: 'JV-9' })
    )
  );
  t.equal(p.one('fct-return-differs'), null, 'not called different');
  p.unmount();

  openedPayment({ schemaName: 'JournalEntry', name: 'JV-1012' });
  t.equal(takeOpenedPayment(), payLinkId(harbor.payments[0]));
  t.equal(takeOpenedPayment(), null, 'once');
  t.deepEqual(
    fromReturn(
      ratesLink('contractor-return', '2026-08', [], 'JournalEntry/JV-1012')
        .query
    )?.back.query,
    { period: '2026-08', payment: 'JournalEntry/JV-1012' },
    'the rates page too'
  );
  for (const bad of [undefined, '', 'JV-1', '/JV-1', 'JournalEntry/'])
    t.equal(paymentOf(bad), null, String(bad));
});

test('vn11 r18: no figures: due first, the accountant, then the agent; the books closed; an entry that is gone (S2-1, S3-4)', async (t) => {
  let p = await page(ONE_WITHOUT, 'approver', 'en', ONE_QUERY);
  t.equal(p.one('fct-return-total'), null, 'no total of 0');
  t.equal(p.one('fct-return-print'), null, 'nothing to print');
  t.equal(p.one('fct-return-empty'), null);
  const said = clean(p.text('fct-no-figures'));
  const at = [
    w('fctReturn.payment.wasDue', { date: '2026-08-24' }),
    w('fctReturn.noFigures.file.apart'),
    w('fctReturn.noFigures.see.apart'),
  ].map((x) => said.indexOf(x));
  t.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], `in this order: ${at}`);
  t.equal(hrefs(p, 'fct-no-figures-entries').length, 3, 'each entry linked');
  t.ok(
    clean(p.text('fct-no-figures-entries')).includes(
      `${w('fctReturn.noFigures.others')} JV-1017`
    ),
    'the other payment without tax is named (verifier v2, S3)'
  );
  t.notOk(said.includes(w('fctReturn.noFigures.closed')));
  p.unmount();
  p = await page(
    { ...ONE_WITHOUT, unlinked: [unrecorded] },
    'owner',
    'en',
    ONE_QUERY
  );
  t.match(clean(p.text('fct-return-payment-title')), /JV-1012 ?, 2026-08-12$/);
  const none = clean(p.text('fct-no-figures'));
  t.ok(none.includes(w('fctReturn.noFigures.see.none')), 'next month first');
  t.ok(none.includes(w('fctReturn.noFigures.closed')));
  p.unmount();
  p = await page(
    { ...ONE_WITHOUT, unlinked: [unrecorded], undecided: [delta] },
    'owner',
    'en',
    ONE_QUERY
  );
  t.equal(p.one('fct-return-total'), null, 'nothing to total: no box');
  t.ok(p.one('fct-no-figures') && p.one('fct-return-left-out'), 'both said');
  p.unmount();
  const gone = new ApiError(400, 'BUSINESS_RULE_VIOLATION', 'x', {
    reason: 'FCT_PAYMENT_NOT_FOUND',
  });
  p = await page(gone, 'owner', 'en', ONE_QUERY);
  t.ok(
    clean(p.text('fct-return-gone')).includes(
      w('fctReturn.gone', { name: 'JV-1012', month: AUGUST })
    )
  );
  t.ok(hrefs(p, 'fct-return-gone')[0].endsWith('?period=2026-08'));
  t.deepEqual(hrefs(p, 'fct-return-payment-title'), [], 'nothing to open');
  t.ok(p.text('fct-return-payment-title').includes('JV-1012'));
  p.unmount();
  p = await page(
    new ApiError(400, 'BUSINESS_RULE_VIOLATION', 'x', {
      reason: 'FCT_PAYMENT_NOT_FOUND',
      found: true,
    }),
    'owner',
    'en',
    ONE_QUERY
  );
  t.equal(hrefs(p, 'fct-return-payment-title').length, 1, 'cancelled: there');
  p.unmount();
});

test('vn11 r19: declared by month: which months, the owner’s form, a restart keeps the first (the lead’s S3)', async (t) => {
  let p = await page(MONTH, 'approver');
  t.ok(p.text('fct-by-month-now').includes(w('fctReturn.byMonth.each')));
  t.equal(p.one('fct-by-month-change'), null, 'the owner’s only');
  p.unmount();

  const first = { from: '2026-08', stop: '2026-10' };
  p = await page({
    ...MONTH,
    declareByMonth: { inForce: true, periods: [first] },
  });
  t.ok(
    clean(p.text('fct-by-month-now')).includes('August to September 2026'),
    'the last month, not the one after it'
  );
  const fire = async (id: string, event: string, e: unknown) => {
    await (p.one(id)!.props[event] as Any)(e);
    await settle(8);
  };
  const submit = () =>
    fire('fct-by-month-form', 'onSubmit', { preventDefault() {} });
  posts = [];
  await p.click('fct-by-month-change');
  await p.click('fct-by-month-add');
  await submit();
  t.equal(posts.length, 0, 'no first month: not sent');
  t.ok(p.text('fct-by-month-issue').includes(w('fctReturn.byMonth.r.from')));
  await fire('fct-by-month-from-1', 'onChange', {
    target: { value: '2026-12' },
  });
  saveAnswer = () => ({
    fctDeclareByMonthRequest: { changed: true, actionId: 'APA-1' },
  });
  sent = [];
  await submit();
  t.deepEqual(
    posts.map((b) => b.fctDeclareByMonth),
    [{ periods: [first, { from: '2026-12', stop: null }] }]
  );
  t.equal(sent.length, 1, 'read again: the dates follow');
  t.ok(p.text('fct-by-month-notice').includes('APA-1'));

  saveAnswer = () => new ApiError(500, 'INTERNAL', 'x');
  await p.click('fct-by-month-change');
  await submit();
  t.ok(p.one('fct-by-month-error'));
  t.ok(p.one('fct-by-month-form'), 'the form stays');
  p.unmount();

  p = await page(ONE, 'owner', 'en', ONE_QUERY);
  t.equal(p.one('fct-by-month'), null, 'on the month only');
  p.unmount();

  const key = (rows: { from: string; stop: string }[]) =>
    byMonthIssue(rows)?.key.split('.').pop() ?? null;
  const a = { from: '2026-08', stop: '2026-10' };
  t.equal(key([]), null, 'none: for each payment');
  t.equal(key([a, { from: '2026-11', stop: '' }]), null);
  t.equal(key([{ from: '2026-08', stop: '2026-08' }]), 'order');
  t.equal(key([a, { from: '2026-10', stop: '' }]), 'again', 'no month between');
  t.equal(
    key([
      { ...a, stop: '' },
      { from: '2026-11', stop: '' },
    ]),
    'again'
  );
  t.deepEqual(
    [byMonthMonths('2026-12-17')[0], byMonthMonths('2026-12-17').pop()],
    ['2026-07', '2027-12']
  );
});

test('vn11 r20: the box leads the owner to how the company declares; by month, a payment has no paper (ask 9)', async (t) => {
  const at = 'fct-return-declares';
  let p = await page(MONTH, 'approver');
  t.equal(p.one(at), null, 'the owner’s only');
  p.unmount();
  p = await page(ONE, 'approver', 'en', ONE_QUERY);
  t.equal(p.one(at), null);
  p.unmount();

  p = await page(MONTH);
  t.equal(p.one(at)!.props.href, `#${BY_MONTH_ID}`);
  t.ok(
    allNodes(p.one('fct-by-month')!).some(
      (n: TestNode) => n.props.id === BY_MONTH_ID && n.props.tabindex === '-1'
    ),
    'and its heading takes the focus'
  );
  await p.click('fct-by-month-change');
  t.ok(p.one('fct-by-month-row-0'), 'the first time: one empty row');
  t.equal(p.one('fct-by-month-add'), null, 'still by month: nothing to add');
  await (p.one('fct-by-month-stop-0')!.props.onChange as Any)({
    target: { value: '2026-10' },
  });
  await settle(4);
  t.ok(
    p.text('fct-by-month-add').includes(w('fctReturn.byMonth.again')),
    'it stopped, so it can start again'
  );
  await p.click('fct-by-month-remove-0');
  t.ok(p.one('fct-by-month-none') && p.one('fct-by-month-add'));
  p.unmount();

  p = await page(ONE, 'owner', 'en', ONE_QUERY);
  t.match(String(p.one(at)!.props.href), /period=2026-08&to=declares$/);
  t.ok(p.one('fct-return-print'));
  p.unmount();

  const declared = {
    inForce: true,
    periods: [{ from: '2026-07', stop: null }],
  };
  p = await page(
    { ...ONE, declareByMonth: declared },
    'owner',
    'en',
    ONE_QUERY
  );
  t.equal(p.one(at), null, 'already said');
  t.equal(p.one('fct-return-print'), null, 'no paper: it isn’t a return');
  t.equal(p.one('fct-form'), null);
  p.unmount();
  p = await page(
    { ...ONE_WITHOUT, declareByMonth: declared },
    'owner',
    'en',
    ONE_QUERY
  );
  t.equal(p.one('fct-no-figures-steps'), null, 'nothing to ask or cancel');
  t.ok(
    clean(p.text('fct-no-figures')).includes(w('fctReturn.noFigures.byMonth'))
  );
  t.match(String(p.one('fct-no-figures-month')!.props.href), /period=2026-08$/);
  p.unmount();
  p = await page({ ...MONTH, declareByMonth: declared });
  t.ok(p.one('fct-return-print'), 'the month’s is');
  p.unmount();
});

test('vn11 r21: a price before tax whose tax is elsewhere: not compared, and no "differs" beside it', async (t) => {
  const c = ONE.contractors[0];
  const apart = {
    ...c,
    priceIncludesTax: false,
    ledger: {
      ...c.ledger,
      vat: '0.00',
      cit: '0.00',
      ties: false,
      compared: false,
      elsewhere: c.payments,
    },
  };
  t.deepEqual(differing({ ...ONE, contractors: [apart] }), []);
  const p = await page(
    { ...ONE, contractors: [apart] },
    'owner',
    'en',
    ONE_QUERY
  );
  t.equal(p.one('fct-return-differ'), null);
  p.unmount();
  t.equal(
    differing({
      ...ONE,
      contractors: [{ ...apart, ledger: { ...apart.ledger, compared: true } }],
    }).length,
    1,
    'compared, it differs'
  );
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

/* ---- vn11 (Product/UX ask 16): which payment a tax entry is for ---- */
/** Where focus was sent: the ids pages asked for, in order. */
function focusLog(): { ids: string[]; done: () => void } {
  const d = (globalThis as Any).document;
  const was = d.getElementById;
  const ids: string[] = [];
  d.getElementById = (id: string) => {
    ids.push(id);
    return { focus() {}, scrollIntoView() {} };
  };
  return { ids, done: () => (d.getElementById = was) };
}
const choose = async (p: Page, entry: string, payment: string) => {
  await (p.one(`fct-link-radio-${entry}-${payment}`)!.props.onChange as Any)(
    {}
  );
  await settle(4);
};
const saveLinks = async (p: Page) => {
  await (p.one('fct-link-form')!.props.onSubmit as Any)({
    preventDefault() {},
  });
  await settle(12);
};
const linkAnswer = (after: string | null, id = 'APA-0431') => ({
  fctTaxForPaymentRequest: {
    before: null,
    after: after ? { schemaName: 'JournalEntry', name: after } : null,
    changed: true,
    actionId: id,
    words: 'x',
  },
});
const checked = (p: Page, entry: string) =>
  all(p, `fct-link-entry-${entry}`, 'input')
    .filter((n: TestNode) => n.props.checked)
    .map((n: TestNode) => String(n.props.value));

test('vn11 link 1: the box stays a status, the question is its own section under it, the owner’s only (S2-1)', async (t) => {
  let p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  const box = p.one('fct-no-figures')!;
  t.ok(box, 'the box');
  t.equal(
    p.one('fct-no-figures-to-question')!.props.href,
    `#${LINK_QUESTION_ID}`,
    'step 2 is one line leading to the section'
  );
  t.equal(
    allNodes(box).filter((n: TestNode) => n.tag === 'input').length,
    0,
    'no radio inside the alert'
  );
  t.ok(
    p
      .text('fct-no-figures-cannot')
      .includes(w('fctReturn.link.cannot.shared', { name: 'JV-1018' })),
    'the shared entry keeps today’s step, with why'
  );
  t.ok(
    allNodes(p.one('fct-link-question')!).some(
      (n: TestNode) =>
        n.props.id === LINK_QUESTION_ID && n.props.tabindex === '-1'
    ),
    'the section takes the focus'
  );
  t.ok(
    p.text('fct-link-question').includes(w('fctReturn.link.title')),
    'its own heading'
  );
  t.ok(p.one('fct-link-entry-JV-1019') && p.one('fct-link-entry-JV-1020'));
  t.deepEqual(
    all(p, 'fct-link-entry-JV-1019', 'input').map((n: TestNode) =>
      String(n.props.value)
    ),
    ['JournalEntry/JV-1012', 'JournalEntry/JV-1017', ''],
    'this payment first, then the other, Neither last'
  );
  t.ok(
    p.text('fct-link-entry-JV-1019').includes(w('fctReturn.link.thisPayment')),
    'named as this payment'
  );
  t.deepEqual(checked(p, 'JV-1019'), [''], 'Neither while nothing is saved');
  t.ok(p.text('fct-link-entry-JV-1019').includes('90,000,000 VND'), 'amounts');
  t.ok(
    p.text('fct-link-several'),
    'several entries for one payment, said once'
  );
  t.ok(
    p.text('fct-link-question').includes(w('fctReturn.link.postsNothing')),
    'posts nothing, under Save'
  );

  posts = [];
  const f = focusLog();
  await saveLinks(p);
  t.equal(posts.length, 0, 'nothing chosen: nothing sent');
  t.ok(p.one('fct-link-same'), 'nothing changed, said');
  t.deepEqual(f.ids.slice(-1), [`${LINK_QUESTION_ID}-same`]);
  f.done();
  p.unmount();

  p = await page(ONE_ASK, 'approver', 'en', ONE_QUERY);
  t.equal(p.one('fct-link-question'), null, 'an approver: no question');
  t.equal(p.one('fct-no-figures-to-question'), null);
  t.ok(
    p.text('fct-no-figures-link').includes(w('fctReturn.link.ownerSays')),
    'step 2 says the owner can say it on this page'
  );
  p.unmount();
});

test('vn11 link 2: saved to this payment: the figures come, focus on line B; Change in place, Esc back to Change', async (t) => {
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1012');
  t.deepEqual(checked(p, 'JV-1019'), ['JournalEntry/JV-1012']);
  posts = [];
  saveAnswer = () => linkAnswer('JV-1012');
  const f = focusLog();
  sent = [];
  ret = () => ONE_LINKED;
  await saveLinks(p);
  t.deepEqual(
    posts.map((b) => b.fctTaxForPayment),
    [
      {
        party: HARBOR,
        withholding: { schemaName: 'JournalEntry', name: 'JV-1019' },
        payment: { schemaName: 'JournalEntry', name: 'JV-1012' },
      },
    ],
    'one request, for the entry that changed'
  );
  t.equal(posts[0].approverId, 'Sample Owner');
  t.equal(sent.length, 1, 'read again');
  t.equal(p.one('fct-no-figures'), null, 'the box goes');
  t.equal(p.one('fct-link-question'), null, 'and the section');
  const b = `fct-return-${encodeURIComponent(HARBOR).replace(
    /%/g,
    '_'
  )}-linked`;
  t.deepEqual(f.ids.slice(-1), [b], 'focus on line B');
  t.ok(
    p
      .text('fct-return-linked')
      .includes(
        w('fctReturn.link.b', { entry: 'JV-1019', date: '18 Dec 2026' })
      ) || p.text('fct-return-linked').includes('Its tax is in JV-1019'),
    p.text('fct-return-linked')
  );
  await p.click('fct-return-linked-change');
  t.ok(p.one('fct-link-question'), 'Change opens the same fieldset in place');
  t.ok(p.one('fct-link-entry-JV-1019'));
  t.ok(
    p.one('fct-link-entry-JV-1020'),
    'and the entry left at Neither (Product/UX ask 17 S2-1)'
  );
  t.deepEqual(checked(p, 'JV-1019'), ['JournalEntry/JV-1012'], 'as saved');
  t.ok(
    p.text('fct-link-entry-JV-1019').includes(w('fctReturn.link.neitherNow')),
    'Neither takes the link away'
  );
  await (p.one('fct-link-form')!.props.onKeydown as Any)({
    key: 'Escape',
    preventDefault() {},
  });
  await settle(4);
  t.equal(p.one('fct-link-question'), null, 'Esc closes it');
  t.ok(f.ids.slice(-1)[0].endsWith('-link-change'), 'focus back on Change');
  f.done();
  p.unmount();
});

test('vn11 link 3: saved to another payment or taken away: the notice, the way there, focus on it', async (t) => {
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1017');
  saveAnswer = () => linkAnswer('JV-1017', 'APA-0432');
  const f = focusLog();
  await saveLinks(p);
  t.ok(p.one('fct-no-figures'), 'still no figures: the box stays');
  const notice = p.text('fct-link-notice');
  t.ok(
    notice.includes(
      w('fctReturn.link.savedElsewhere', {
        entry: 'JV-1019',
        payment: 'JV-1017',
        id: 'APA-0432',
      })
    ),
    notice
  );
  t.ok(notice.includes(w('fctReturn.link.stillNone')));
  t.match(
    hrefs(p, 'fct-link-notice').join(' '),
    /payment=JournalEntry\/JV-1017/,
    'with the way to that payment’s return'
  );
  t.deepEqual(f.ids.slice(-1), [`${LINK_QUESTION_ID}-notice`]);
  f.done();
  p.unmount();
});

test('vn11 link 4: one refused after another was saved: said at its fieldset, naming what was saved, focus there', async (t) => {
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1012');
  await choose(p, 'JV-1020', 'JV-1017');
  posts = [];
  saveAnswer = () =>
    posts.length === 1
      ? linkAnswer('JV-1012')
      : new ApiError(422, 'VALIDATION_ERROR', 'JV-1020 was cancelled.', {
          field: 'fctTaxForPayment.withholding',
        });
  const f = focusLog();
  sent = [];
  await saveLinks(p);
  t.equal(posts.length, 2);
  const refusedWords = p.text('fct-link-refused');
  t.ok(
    refusedWords.includes(w('fctReturn.link.refused', { entry: 'JV-1020' })),
    refusedWords
  );
  t.notOk(refusedWords.includes('VALIDATION_ERROR'), 'in words, no code');
  t.ok(refusedWords.includes('JV-1019'), 'names the one saved');
  t.ok(
    allNodes(p.one('fct-link-entry-JV-1020')!).some(
      (n: TestNode) => n.props['data-test'] === 'fct-link-refused'
    ),
    'at that fieldset'
  );
  t.ok(f.ids.slice(-1)[0].endsWith('-refused'), 'focus on it');
  t.equal(sent.length, 0, 'not read again: the refusal stays in view');
  f.done();
  p.unmount();
});

test('vn11 link 4b: the server already had that link: said, nothing read again', async (t) => {
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1012');
  posts = [];
  saveAnswer = () => ({
    fctTaxForPaymentRequest: {
      before: { schemaName: 'JournalEntry', name: 'JV-1012' },
      after: { schemaName: 'JournalEntry', name: 'JV-1012' },
      changed: false,
      actionId: null,
      words: 'x',
    },
  });
  const f = focusLog();
  sent = [];
  await saveLinks(p);
  t.equal(posts.length, 1, 'sent');
  t.ok(p.one('fct-link-same'), 'said: nothing changed');
  t.deepEqual(f.ids.slice(-1), [`${LINK_QUESTION_ID}-same`]);
  t.equal(sent.length, 0, 'not read again');
  f.done();
  p.unmount();
});

test('vn11 link 5: the month says where a linked payment’s tax is, the move in that contractor’s block, a lost link at the top (C, D, S3-2, S3-3)', async (t) => {
  let p = await page(MOVED_IN, 'owner', 'en', '?period=2026-09');
  t.ok(
    p
      .text('fct-return-payment-linked')
      .includes(
        w('fctReturn.link.lineMoved', { entry: 'JV-1006', date: '2 Oct 2026' })
      ) ||
      /Tax in JV-1006, posted .*, as the owner said/.test(
        p.text('fct-return-payment-linked')
      ),
    p.text('fct-return-payment-linked')
  );
  const moved = p.text('fct-return-moved');
  t.ok(
    allNodes(p.one(`fct-return-block-${HARBOR}`)!).some(
      (n: TestNode) => n.props['data-test'] === 'fct-return-moved'
    ),
    'in that contractor’s block'
  );
  t.ok(moved.startsWith('Changed by a link saved on'), moved);
  t.ok(moved.includes('counts here and not in October 2026'), moved);
  t.ok(moved.includes('VAT return for October 2026'), 'the VAT stays there');
  t.ok(moved.includes(w('fctReturn.link.filedBefore')));
  p.unmount();

  p = await page(MOVED_OUT, 'owner', 'en', '?period=2026-10');
  t.ok(
    p.one(`fct-return-moved-only-${HARBOR}`),
    'nothing else of Harbor’s in October: the note alone'
  );
  t.ok(
    p.text('fct-return-moved').includes('counts in September 2026 and not here')
  );
  p.unmount();

  p = await page(LOST, 'owner');
  t.ok(p.text('fct-return-lost-links').includes('JV-1019'));
  t.ok(
    p.text('fct-return-lost-links').includes(
      w('fctReturn.link.why.withholdingGone', {
        entry: 'JV-1019',
        payment: 'JV-1012',
        party: HARBOR,
      })
    )
  );
  t.equal(
    p.one('fct-return-payment-lost'),
    null,
    'JV-1019 cancelled: that payment has no figures, so no line to say it beside'
  );
  t.match(
    hrefs(p, 'fct-return-lost-links').join(' '),
    /payment=JournalEntry\/JV-1012/
  );
  p.unmount();
});

test('vn11 link 6: the pure parts', (t) => {
  const e = LINK_ENTRIES;
  t.deepEqual(changedEntries(e, {}), [], 'nothing chosen: nothing to send');
  t.deepEqual(
    changedEntries(e, { 'JournalEntry/JV-1019': 'JournalEntry/JV-1017' }).map(
      (x) => [x.entry.withholding.name, x.payment?.name]
    ),
    [['JV-1019', 'JV-1017']]
  );
  t.deepEqual(
    changedEntries(LINKED_ENTRIES, { 'JournalEntry/JV-1019': '' }).map(
      (x) => x.payment
    ),
    [null],
    'Neither on a saved link: taken away'
  );
  const pay = { schemaName: 'JournalEntry', name: 'JV-1012' };
  const wh = { schemaName: 'JournalEntry', name: 'JV-1019' };
  t.equal(
    outcomeOf(pay, wh, { after: pay, changed: true, actionId: 'a' }).kind,
    'here'
  );
  t.equal(
    outcomeOf(pay, wh, {
      after: { ...pay, name: 'JV-1017' },
      changed: true,
      actionId: 'a',
    }).kind,
    'elsewhere'
  );
  t.equal(
    outcomeOf(pay, wh, { after: null, changed: true, actionId: 'a' }).kind,
    'removed'
  );
  t.equal(
    outcomeOf(pay, wh, { after: pay, changed: false, actionId: null }).kind,
    'same'
  );
  t.deepEqual(
    unlinkable(apartTwo, LINK_ENTRIES).map((x) => [x.entry.name, x.why]),
    [['JV-1018', 'shared']]
  );
  t.end();
});

test('vn11 link 8 (verdict v28): the step for an entry that can’t be linked keeps the cancelling; nobody is told “you” for the owner’s link', (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const x = words(lang);
    t.ok(
      x['fctReturn.link.cannotThen'].endsWith(
        x['fctReturn.noFigures.see.apart']
      ),
      `${lang}: today’s step whole, cancelling first`
    );
  }
  const keys = ['b', 'line', 'lineMoved', 'staleHere', 'lineLost'].map(
    (k) => `fctReturn.link.${k}`
  );
  t.deepEqual(
    keys.filter((k) => /\byou(r)?\b/i.test(words('en')[k])),
    [],
    'en: the owner, not “you”'
  );
  t.deepEqual(
    keys.filter((k) => /\bbạn\b/.test(words('vi')[k])),
    [],
    'vi: chủ sở hữu, not “bạn”'
  );
  t.end();
});

test('vn11 link 10 (Product/UX ask 17 S2-1): an entry left at Neither is linked later through Change; one linked elsewhere isn’t offered', async (t) => {
  let p = await page(ONE_LINKED, 'owner', 'en', ONE_QUERY);
  await p.click('fct-return-linked-change');
  t.deepEqual(checked(p, 'JV-1019'), ['JournalEntry/JV-1012'], 'linked here');
  t.deepEqual(checked(p, 'JV-1020'), [''], 'not sure: Neither');
  t.ok(
    p.text('fct-link-entry-JV-1019').includes(w('fctReturn.link.neitherNow')),
    'Neither takes the link away where there is one'
  );
  t.ok(
    p.text('fct-link-entry-JV-1020').includes(w('fctReturn.link.neither')) &&
      !p
        .text('fct-link-entry-JV-1020')
        .includes(w('fctReturn.link.neitherNow')),
    'and is “not sure” where there is none'
  );
  await choose(p, 'JV-1020', 'JV-1012');
  posts = [];
  saveAnswer = () => linkAnswer('JV-1012', 'APA-0433');
  sent = [];
  await saveLinks(p);
  t.deepEqual(
    posts.map((b) => b.fctTaxForPayment),
    [
      {
        party: HARBOR,
        withholding: { schemaName: 'JournalEntry', name: 'JV-1020' },
        payment: { schemaName: 'JournalEntry', name: 'JV-1012' },
      },
    ],
    'only the second entry is sent'
  );
  t.equal(sent.length, 1, 'read again');
  p.unmount();

  const elsewhere: FctReturn = {
    ...ONE_LINKED,
    payment: {
      ...ONE_LINKED.payment!,
      linkQuestion: [
        {
          party: HARBOR,
          entries: [
            LINKED_ENTRIES[0],
            {
              ...LINK_ENTRIES[1],
              linkedTo: { schemaName: 'JournalEntry', name: 'JV-1017' },
            },
          ],
        },
      ],
    },
  };
  p = await page(elsewhere, 'owner', 'en', ONE_QUERY);
  await p.click('fct-return-linked-change');
  t.ok(p.one('fct-link-entry-JV-1019'));
  t.equal(
    p.one('fct-link-entry-JV-1020'),
    null,
    'linked to JV-1017: that payment’s to change'
  );
  p.unmount();
});

test('vn11 link 9 (verdict v28 S4): an approver reads line B but gets no Change', async (t) => {
  const p = await page(ONE_LINKED, 'approver', 'en', ONE_QUERY);
  t.ok(p.text('fct-return-linked').includes('as the owner said'));
  t.equal(p.one('fct-return-linked-change'), null, 'no Change');
  p.unmount();
});

test('vn11 link 7: every link word in vi and pl, with the same placeholders', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('fctReturn.link.'));
  t.ok(keys.length >= 40, `${keys.length} words`);
  const holes = (v: string) =>
    [...v.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join();
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const other = words(lang);
    t.deepEqual(
      keys.filter((k) => !other[k]),
      [],
      `${lang}: each word is there`
    );
    t.deepEqual(
      keys.filter((k) => holes(en[k]) !== holes(other[k])),
      [],
      `${lang}: the same placeholders`
    );
  }
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    [],
    'no key ends in a plural category'
  );
  t.end();
});

/* ---- vn11 follow-ups (Product/UX ask 17 S3, S4) ---- */
test('vn11 follow 1 (S3-1): a refusal offers the page’s own reading again; the saved stays said', async (t) => {
  let p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1012');
  await choose(p, 'JV-1020', 'JV-1017');
  posts = [];
  saveAnswer = () =>
    posts.length === 1
      ? linkAnswer('JV-1012')
      : new ApiError(422, 'VALIDATION_ERROR', 'x', {
          field: 'fctTaxForPayment.withholding',
        });
  await saveLinks(p);
  t.ok(p.one('fct-link-read-again'), 'beside the refusal');
  let f = focusLog();
  sent = [];
  ret = () => ONE_LINKED;
  await p.click('fct-link-read-again');
  await settle(12);
  t.equal(sent.length, 1, 'the page reads again');
  t.equal(posts.length, 2, 'nothing sent again');
  const b = `fct-return-${encodeURIComponent(HARBOR).replace(
    /%/g,
    '_'
  )}-linked`;
  t.deepEqual(f.ids.slice(-1), [b], 'focus where a save puts it');
  f.done();
  p.unmount();

  // Refused first, nothing saved: read again, focus on the question.
  ret = () => ONE_ASK;
  p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1012');
  posts = [];
  saveAnswer = () =>
    new ApiError(422, 'VALIDATION_ERROR', 'x', {
      field: 'fctTaxForPayment.withholding',
    });
  await saveLinks(p);
  f = focusLog();
  sent = [];
  await p.click('fct-link-read-again');
  await settle(12);
  t.equal(sent.length, 1);
  t.deepEqual(f.ids.slice(-1), [LINK_QUESTION_ID]);
  t.equal(p.one('fct-link-notice'), null, 'nothing saved: no notice');
  f.done();
  p.unmount();
});

test('vn11 follow 1b (S3-1): saved elsewhere, then refused: reading again keeps what was saved said', async (t) => {
  ret = () => ONE_ASK;
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  await choose(p, 'JV-1019', 'JV-1017');
  await choose(p, 'JV-1020', 'JV-1012');
  posts = [];
  saveAnswer = () =>
    posts.length === 1
      ? linkAnswer('JV-1017', 'APA-0434')
      : new ApiError(422, 'VALIDATION_ERROR', 'x', {
          field: 'fctTaxForPayment.withholding',
        });
  await saveLinks(p);
  const f = focusLog();
  sent = [];
  await p.click('fct-link-read-again');
  await settle(12);
  t.equal(sent.length, 1, 'read again');
  t.ok(
    p.text('fct-link-notice').includes(
      w('fctReturn.link.savedElsewhere', {
        entry: 'JV-1019',
        payment: 'JV-1017',
        id: 'APA-0434',
      })
    ),
    p.text('fct-link-notice')
  );
  t.deepEqual(f.ids.slice(-1), [`${LINK_QUESTION_ID}-notice`]);
  f.done();
  p.unmount();
});

test('vn11 follow 2 (S3-2, S4-3): line B names what’s still open, and links the entry', async (t) => {
  let p = await page(ONE_LINKED, 'approver', 'en', ONE_QUERY);
  t.ok(
    p
      .text('fct-return-linked-open')
      .includes(w('fctReturn.link.stillOpen', { names: 'JV-1020' })),
    p.text('fct-return-linked-open')
  );
  t.match(
    hrefs(p, 'fct-return-linked').join(' '),
    /JV-1019/,
    'the entry is a link'
  );
  t.equal(
    p.text('fct-return-linked').replace(/\s+/g, ' ').trim().split('.')[0],
    w('fctReturn.link.b', {
      entry: 'JV-1019',
      date: '2026-12-18',
    }).split('.')[0],
    'the words read as one sentence'
  );
  p.unmount();
  const none: FctReturn = {
    ...ONE_LINKED,
    payment: {
      ...ONE_LINKED.payment!,
      linkQuestion: [{ party: HARBOR, entries: [LINKED_ENTRIES[0]] }],
    },
  };
  p = await page(none, 'owner', 'en', ONE_QUERY);
  t.equal(p.one('fct-return-linked-open'), null, 'nothing open: no line');
  p.unmount();

  p = await page(MOVED_IN, 'owner', 'en', '?period=2026-09');
  t.match(
    hrefs(p, 'fct-return-payment-linked').join(' '),
    /JV-1006/,
    'the payment line links it too'
  );
  p.unmount();
});

test('vn11 follow 3 (S3-3, S4-1): never the month on screen; numbers whole in the box', async (t) => {
  const months = new Set(['2026-09', '2026-10']);
  t.equal(latestMonth(months, '2026-12-18'), '2026-10');
  t.equal(
    latestMonth(months, '2026-12-18', '2026-10'),
    '2026-09',
    'October on screen: September'
  );
  t.equal(latestMonth(new Set(['2026-10']), '2026-12-18', '2026-10'), null);
  const p = await page(ONE_ASK, 'owner', 'en', ONE_QUERY);
  t.ok(
    allNodes(p.one('fct-no-figures')!).some(
      (n: TestNode) =>
        n.tag === 'span' &&
        String(n.props.class ?? '').includes('whitespace-nowrap') &&
        allNodes(n).some((x: TestNode) => x.text === 'JV-1017')
    ),
    'JV-1017 kept whole'
  );
  p.unmount();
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
