/**
 * Task vn11 (issue 111 A; Product/UX ask 12): the year's transactions with
 * related parties: the page, its sheet and its lib, the server mocked,
 * synthetic data only (shared rule 9).
 * - what is left to place counts the services to split and what has no row,
 *   at the top and in section 3 with each document (S2);
 * - the year it opens on, "so far", and the way back (S3-2, question 1);
 * - documents closed on screen and open on paper;
 * - it never says the company is excused;
 * - the refusals, missing VND rates, the CSV and the words.
 */
import path from 'path';
import test from 'tape';
import {
  LENDER,
  PARENT,
  QUIET,
  RELATED_2026,
  RELATED_CHECK,
  RELATED_NONE,
  RELATED_PLACED,
} from '../gallery/sample/relatedYear';
import {
  CIT_RETURN_PAYABLE,
  INTEREST_CAP_OVER,
} from '../gallery/sample/citReturn';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { amt } from '../src/lib/format';
import type { Lang } from '../src/lib/i18n';
import {
  askedYear,
  partyRowLink,
  relatedDefaultYear,
  relatedYearBack,
  relatedYearCsv,
  relatedYearRefusal,
  relatedYears,
  whyKey,
  yearRuns,
} from '../src/lib/relatedYear';
import type { RelatedYear } from '../src/lib/relatedYear';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/RelatedYear.vue');
const SHEET = path.join(src, 'components/RelatedYearSheet.vue');
const CIT = path.join(src, 'components/CitReturnSheet.vue');
const TOKEN = 'synthetic-owner-key-vn11y';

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
function as(role: 'approver' | 'viewer' = 'approver', lang: Lang = 'en') {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Owner',
    role,
    null,
    role === 'approver' ? 'owner' : null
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
const w = (key: string, vars: Record<string, string | number> = {}) =>
  words('en')[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k]));
const money = (v: string) => amt(v, 'VND');

let asked: Any[] = [];
let answer: () => unknown = () => ({ relatedPartyYear: RELATED_2026 });
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      view: async (_t: string, name: string, query: Any) => {
        if (name !== 'related-party-year') throw new Error(name);
        asked.push(query);
        const out = answer();
        if (out instanceof Error) throw out;
        return out;
      },
    },
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
});
async function page(query = '') {
  as();
  asked = [];
  const p = await mountPage(PAGE, {
    mocks: mocks(),
    route: `/related-parties/year${query}`,
  });
  await settle(8);
  return p;
}
async function sheet(r: RelatedYear, props: Any = {}, lang: Lang = 'en') {
  as('approver', lang);
  return mountPage(SHEET, {
    props: { r, asOf: '2027-02-10', ...props },
    mocks: {},
  });
}
type Mounted = Awaited<ReturnType<typeof sheet>>;
const byProp = (p: Mounted, prop: string, value: string) =>
  allNodes(p.root).find((n: TestNode) => n.props[prop] === value)!;

test('vn11 year 1: what is left to place counts the services too, at the top and in section 3 with each document (S2)', async (t) => {
  const p = await sheet(RELATED_2026);
  const top = p.text('rel-year-left-said');
  // Two with no row (15,000,000 and 2,000,000) and the services (50,000,000).
  t.ok(top.includes(money('15000000')), 'sold');
  t.ok(top.includes(money('52000000')), 'bought: the services too');
  const left = p.text('rel-year-left');
  for (const name of ['PINV-1002', 'SINV-1005', 'JV-1006'])
    t.ok(left.includes(name), name);
  t.ok(left.includes('Management advice'), 'which service');
  t.ok(left.includes('2.1, 2.2, 2.3, 2.4.1, 2.5'), 'the rows to choose from');
  t.ok(left.includes(w('relYear.why.otherIncome')));
  t.ok(left.includes(w('relYear.why.entry')));
  t.notOk(left.includes('JV-1004'), 'the interest has its row');
  p.unmount();

  const done = await sheet(RELATED_PLACED);
  t.equal(done.one('rel-year-left-said'), null, 'nothing left: not said');
  t.equal(done.one('rel-year-left'), null);
  t.ok(
    done
      .text('rel-year-interest-from')
      .includes(w('relYear.interestFrom.paid.ticked')),
    'which interest is used'
  );
  t.equal(done.one('rel-year-kinds'), null);
  t.equal(done.one('rel-year-apart'), null);
  done.unmount();
});

test('vn11 year 1b: products that may be services: at the top and in section 3 with their documents, never in the sum (Product/UX S3)', async (t) => {
  const p = await sheet(RELATED_CHECK);
  t.equal(
    p.text('rel-year-left-said').split(w('relYear.leftLink'))[0].trim(),
    w('relYear.check.one', { count: 1 }),
    'said at the top, with no sum: they have a row'
  );
  const left = p.text('rel-year-left');
  for (const x of [w('relYear.checkThese'), 'Setup fee', 'PINV-1001'])
    t.ok(left.includes(x), x);
  t.equal(p.one('rel-year-sort'), null);
  p.unmount();
  const all = await sheet(RELATED_2026, { printing: true });
  const top = all.text('rel-year-left-said');
  t.ok(top.includes(money('52000000')), 'the sum is the same with them');
  t.ok(top.includes(w('relYear.check.one', { count: 1 })));
  t.equal(all.one('rel-year-left-link'), null, 'on paper no empty link line');
  t.notOk(
    allNodes(all.root).some((n: TestNode) =>
      String(n.props.class ?? '').includes('ui-notice-action')
    ),
    'nor the space it took'
  );
  all.unmount();
});

test('vn11 year 2: the form’s own rows, each party under its row, the documents closed and open on paper', async (t) => {
  const p = await sheet(RELATED_2026);
  const rows = allNodes(p.root).filter((n: TestNode) => n.props['data-row']);
  t.deepEqual(
    rows.map((n) => n.props['data-row']),
    ['II', '1', '1.1', '1.2', '2', '2.4.2']
  );
  t.ok(textOf(rows[0]).includes(money('427000000')), 'the total, with all');
  const goods = textOf(byProp(p, 'data-row-party', `1.2 ${PARENT}`));
  for (const x of [money('120000000'), money('300000000'), 'SINV-1001'])
    t.ok(goods.includes(x), x);
  t.equal(
    byProp(p, 'data-row-party', `2 ${PARENT}`),
    undefined,
    'the services’ parties are in section 3'
  );
  const lists = (q: Mounted) =>
    allNodes(q.root).filter(
      (n: TestNode) => n.props['data-test'] === 'rel-year-docs'
    );
  t.ok(lists(p).length > 4);
  t.ok(
    lists(p).every((n) => !n.props.open),
    'closed at first'
  );
  p.unmount();
  const paper = await sheet(RELATED_2026, { printing: true });
  t.equal(
    paper.text('rel-year-company'),
    'Sample VN (sample)',
    'paper names the company'
  );
  t.ok(
    lists(paper).every((n) => n.props.open === true),
    'open on paper'
  );
  paper.unmount();
});

test('vn11 year 3: who they are: letters, what is missing and where it is fixed; each name goes to its row', async (t) => {
  const p = await sheet(RELATED_2026);
  const parent = p.text(`rel-year-party-${PARENT}`);
  t.ok(parent.includes('(a) (k)'), 'every letter');
  t.ok(parent.includes(w('relYear.noTaxId')));
  const quiet = p.text(`rel-year-party-${QUIET}`);
  t.ok(quiet.includes(w('relYear.noCountry')));
  t.ok(quiet.includes(w('relYear.noTransactions')));
  t.ok(p.one('rel-year-fix-country'));
  t.ok(p.one('rel-year-fix-tax-id'));
  t.ok(
    p.text(`rel-year-party-${LENDER}`).includes('2026-03-01'),
    'related since'
  );
  p.unmount();
});

test('vn11 year 4: two sums and their limits, the law’s other conditions, never "excused"; loans, capital and nameless interest apart', async (t) => {
  const p = await sheet(RELATED_2026);
  const limits = p.text('rel-year-limits');
  for (const v of ['18500000000', '50000000000', '562000000', '30000000000'])
    t.ok(limits.includes(money(v)), v);
  t.ok(limits.includes(w('relYear.limits')));
  t.notOk(/excused|exempt|you don’t need/i.test(limits), 'never a verdict');
  t.ok(p.text('rel-year-loans').includes(money('500000000')));
  const capital = p.text('rel-year-capital');
  for (const x of ['JV-1001', money('900000000'), w('relYear.capitalWhy')])
    t.ok(capital.includes(x), 'capital: its amount, its reason, its document');
  t.ok(p.text('rel-year-loans').includes(w('relYear.loansWhy')));
  const from = p.text('rel-year-interest-from');
  t.ok(from.includes(w('relYear.interestFrom.paid.ticked')), '635: ticked');
  t.ok(from.includes(w('relYear.interestFrom.earned.all')), '515: all of it');
  t.ok(p.text('rel-year-nameless').includes(money('4000000')));
  t.ok(p.text('rel-year-likely').includes('Setup fee'));
  p.unmount();
  const now = await sheet(RELATED_2026, { asOf: '2026-12-31' });
  t.equal(
    now.text('rel-year-heading'),
    w('relYear.headingSoFar', { year: 2026, date: '2026-12-31' }),
    'its last day is still so far'
  );
  t.ok(now.text('rel-year-limits').includes(w('relYear.limitsSoFar')));
  now.unmount();
  const none = await sheet(RELATED_NONE);
  t.ok(none.text('rel-year-none').includes(w('relYear.none', { year: 2026 })));
  t.equal(none.one('rel-year-rows'), null);
  none.unmount();
});

test('vn11 year 4b: an entry with several parties: what no line of theirs shows, with its document, not counted (verdict v17, S2)', async (t) => {
  const p = await sheet(RELATED_2026);
  const several = p.text('rel-year-several');
  const sum = p.text('rel-year-not-in-total');
  t.ok(sum.includes(w('relYear.s5')), 'the sum says what it leaves out');
  t.ok(several.includes('30,000,000'), 'a loan that names nobody');
  for (const x of [
    w('relYear.severalHow'),
    'JV-1007',
    LENDER,
    w('relYear.interest.paidWhole', { amount: money('6000000') }),
    w('relYear.bought', { amount: money('1500000') }),
  ])
    t.ok(several.includes(x), x);
  p.unmount();
  const [entry] = RELATED_2026.severalParties;
  const only = await sheet({
    ...RELATED_PLACED,
    severalParties: [
      {
        ...entry,
        bought: '0.00',
        interestPaid: '0.00',
        interestEarned: '3000000.00',
        sold: '2000000.00',
        loans: [{ kind: 'lent', amount: '7000000.00' }],
        capital: [{ account: '4111', debit: '0.00', credit: '8000000.00' }],
      },
    ],
  });
  t.equal(
    only.text('rel-year-several').split(`${LENDER}:`)[1].trim(),
    [
      w('relYear.interest.earnedWhole', { amount: money('3000000') }),
      w('relYear.sold', { amount: money('2000000') }),
      w('relYear.loan.lent', { amount: money('7000000') }),
      `4111: ${w('relYear.credit', { amount: money('8000000') })}`,
    ].join('; '),
    'only what it has, and the section shows for it alone'
  );
  only.unmount();
});

test('vn11 year 4c: the form’s row I, and what on 515 or 635 isn’t interest, are said', async (t) => {
  const p = await sheet(RELATED_2026);
  t.equal(p.text('rel-year-row-one'), w('relYear.rowOne'));
  p.unmount();
  const none = await sheet({
    ...RELATED_2026,
    interestAccounts: { ticked: { paid: false, earned: false } },
  });
  const from = none.text('rel-year-interest-from');
  for (const k of ['paid', 'earned'])
    t.ok(from.includes(w(`relYear.interestFrom.${k}.all`)), k);
  t.match(from, /dividend/);
  none.unmount();
});

test('vn11 year 5: the page reads the year in the address, and goes back where it came from', async (t) => {
  let p = await page('?year=2026&from=cit-return');
  t.deepEqual(asked, [{ year: '2026' }], 'one read');
  t.ok(p.one('rel-year-sheet'));
  t.ok(p.one('rel-year-print'));
  t.ok(
    p.text('page-back').includes(w('nav.citReturn')),
    'back to the CIT return'
  );
  p.unmount();
  p = await page('?year=1999');
  t.notEqual(asked[0].year, '1999', 'a year it doesn’t offer: its own');
  t.ok(p.text('page-back').includes(w('related.title')), 'back to the list');
  p.unmount();
});

test('vn11 year 6: refusals are notes; a missing VND rate has its notice; another error can be tried again', async (t) => {
  const refuse = (reason: string) =>
    new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', { reason });
  answer = () => refuse('RELATED_YEAR_CALENDAR_YEAR_ONLY');
  let p = await page();
  t.equal(p.text('rel-year-refused'), w('relYear.refused.calendar'));
  t.equal(p.one('rel-year-print'), null, 'nothing to print');
  p.unmount();
  answer = () => new ApiError(500, 'INTERNAL', 'x');
  p = await page();
  t.equal(p.one('rel-year-refused'), null);
  t.equal(p.one('rel-year-sheet'), null);
  p.unmount();
  answer = () => ({ relatedPartyYear: RELATED_2026 });
  t.equal(
    relatedYearRefusal(refuse('RELATED_YEAR_FORM_NOT_VERIFIED')),
    'relYear.refused.early'
  );
  t.equal(relatedYearRefusal(refuse('OTHER')), 'relYear.refused.company');
  const typed = (organizationType: string) =>
    relatedYearRefusal(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
        reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
        organizationType,
      })
    );
  t.deepEqual(
    ['micro', 'household', 'tt99'].map(typed),
    [
      'relYear.refused.micro',
      'cit.hiddenChart.household',
      'relYear.refused.company',
    ],
    'a type whose CIT return isn’t read: said for that type'
  );
  t.equal(relatedYearRefusal(new Error('x')), null);
});

test('vn11 year 7: the lib: the year it opens on, the years offered, the CSV', (t) => {
  t.equal(relatedDefaultYear('2027-03-31'), '2026', 'due until 31 March');
  t.equal(relatedDefaultYear('2027-04-01'), '2027');
  t.equal(relatedDefaultYear('2026-02-01'), '2026', 'the decree’s first year');
  t.deepEqual(relatedYears('2028-01-01'), ['2028', '2027', '2026']);
  t.equal(askedYear('2027', '2026-12-17'), null);
  t.equal(askedYear(undefined, '2026-12-17'), null);
  t.ok(yearRuns(2026, '2026-12-31'));
  t.notOk(yearRuns(2026, '2027-01-01'));
  t.deepEqual(
    relatedYearBack(partyRowLink('A', '2026', 'cit-return').query),
    {
      path: '/related-parties/year',
      query: { year: '2026', from: 'cit-return' },
    },
    'from a party’s name back to its year, and on to the CIT return'
  );
  t.deepEqual(relatedYearBack(partyRowLink('A', '2026').query)?.query, {
    year: '2026',
  });
  t.equal(relatedYearBack({ from: 'cit-return', year: '2026' }), null);
  t.equal(whyKey('somethingNew'), 'relYear.why.entry');
  const lines = relatedYearCsv(RELATED_2026).split('\r\n');
  t.ok(lines.includes('II,,135000000.00,427000000.00'));
  t.ok(lines.includes(`1.2,${PARENT},120000000.00,300000000.00`));
  t.ok(
    lines.includes(
      `service,${PARENT},PINV-1002,2026-05-20,Management advice,0.00,50000000.00`
    )
  );
  t.ok(lines.some((l) => l.startsWith('otherIncome,')));
  t.ok(lines.some((l) => l.startsWith('checkRow1.2,')));
  t.deepEqual(
    lines.slice(lines.findIndex((l) => l.startsWith('not counted,')) + 1),
    [
      `severalParties: interest,${LENDER},JV-1007,2026-10-31,,0.00,6000000.00`,
      `severalParties: other,${LENDER},JV-1007,2026-10-31,,0.00,1500000.00`,
      'interestNoParty,,JV-1003,2026-04-30,,0.00,4000000.00',
      '',
      'not on the form,party,document,date,account,debit,credit',
      `loan borrowed,${LENDER},JV-1002,2026-03-01,,0.00,500000000.00`,
      ...lines.filter((l) => /^(loan repaid|capital),/.test(l)),
      `severalParties: loan borrowed,${LENDER},JV-1007,2026-10-31,,0.00,30000000.00`,
      '',
    ],
    'and what isn’t counted, loans and capital last'
  );
  t.equal(
    lines.filter((l) => /^(loan repaid|capital),/.test(l)).length,
    RELATED_2026.notOnForm.loans[0].documents.length -
      1 +
      RELATED_2026.notOnForm.capital.flatMap((c) => c.documents).length,
    'each of them'
  );
  t.ok(
    lines.includes(
      `checkAccrual335,${PARENT},PINV-1002,2026-05-20,Management advice,0.00,50000000.00`
    )
  );
  t.end();
});

test('vn11 year 7b: an invoice on an accrued cost is said at the top and listed (v18 S3)', async (t) => {
  const p = await sheet(RELATED_2026);
  t.ok(p.text('rel-year-left-said').includes(w('relYear.accrualsSaid')));
  const list = p.text('rel-year-accruals');
  t.ok(list.includes(w('relYear.accrualsHow')));
  t.ok(list.includes('PINV-1002') && list.includes('50,000,000'));
  p.unmount();
  const only = await sheet({
    ...RELATED_PLACED,
    onAccruals: RELATED_2026.onAccruals,
  });
  t.equal(
    only.text('rel-year-left-said').split(w('relYear.leftLink'))[0].trim(),
    w('relYear.accrualsSaid'),
    'nothing else to place: said alone'
  );
  only.unmount();
  const none = await sheet(RELATED_PLACED);
  t.equal(none.one('rel-year-accruals'), null);
  t.equal(
    none.one('rel-year-not-in-total'),
    null,
    'nothing left out of the total'
  );
  none.unmount();
  t.end();
});

test('vn11 year 8: the words in each language; the link on the CIT return is for who may read it', async (t) => {
  const keys = Object.keys(words('en')).filter((k) => k.startsWith('relYear.'));
  t.ok(keys.length > 60, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    t.deepEqual(
      keys.filter(
        (k) => !/^relYear\.(docs|check)\./.test(k) && !words(lang)[k]
      ),
      [],
      `${lang}: none missing`
    );
    const p = await sheet(RELATED_2026, {}, lang);
    t.notOk(textOf(p.root).includes('relYear.'), `${lang}: no bare key`);
    p.unmount();
  }
  const CIT_WITH_CAP = {
    ...CIT_RETURN_PAYABLE,
    interestCap: INTEREST_CAP_OVER,
  };
  for (const [role, sees] of [
    ['approver', true],
    ['viewer', false],
  ] as const) {
    as(role);
    const p = await mountPage(CIT, { props: { ret: CIT_WITH_CAP }, mocks: {} });
    t.ok(p.one('cit-return-interest-cap'), 'the cap is shown');
    t.equal(!!p.one('cit-return-related-year'), sees, role);
    p.unmount();
  }
});

test('vn11 year: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
