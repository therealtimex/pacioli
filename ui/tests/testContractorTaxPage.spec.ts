/**
 * Task vn11 (issue 111; Product/UX vn11 ask 1; lead's OK): the Foreign
 * contractor tax page and the owner's form, the server mocked, synthetic
 * data only (shared rule 9).
 * - the page: contractors with their terms, the percent first (S2-1), what
 *   isn't decided and who last changed them; other suppliers with why
 *   they're listed, ten and then all (S3-4); who may change what;
 * - the form: the months whose returns change, named before Save for a
 *   term, Yes to No and No to Yes (S3-3); only what changed is sent;
 * - from the VAT return: the form opens on whoever it named, marked or not
 *   (S3-2), on the first undecided term; the way back is in the saved line
 *   (S3-1) and the party leaves the address.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import {
  fctTermsBody,
  fctTermsRefusal,
  firstUndecided,
  monthRuns,
  monthsChanged,
  NO_TERMS,
  picksOf,
  picksProblem,
  rateWords,
  runWords,
  termsLink,
  returnBack,
} from '../src/lib/fctTerms';
import { saysVatCut } from '../src/lib/fctTerms';
import type { FctTerms, ForeignContractors } from '../src/lib/fctTerms';
import { today } from '../src/lib/format';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ContractorTax.vue');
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
type Who = 'owner' | 'approver' | 'viewer';
function as(who: Who, lang: Lang = 'en') {
  const s = ses();
  if (who === 'viewer') s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, null);
  else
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

const TERMS: FctTerms = {
  foreignContractor: true,
  vatGroup: 'services',
  citLine: 'securitiesReinsurance',
  securitiesKind: null,
  priceIncludesTax: true,
  treatyCitReliefPercent: 0,
  borneTaxAccount: null,
};
const ALPHA = 'Alpha Consulting (sample)';
const BETA = 'Beta Services (sample)';
const GAMMA = 'Gamma Software (sample)';
const other = (party: string, o: Partial<Any> = {}) => ({
  party,
  currency: 'USD',
  withheld: false,
  onVatReturn: false,
  terms: NO_TERMS,
  returnMonths: ['2026-10'],
  ...o,
});
const VIEW: ForeignContractors = {
  contractors: [
    {
      party: ALPHA,
      terms: TERMS,
      vatPercent: 5,
      citPercent: 0.1,
      notDecided: [],
      returnMonths: ['2026-08', '2026-09', '2026-10'],
      lastChange: {
        on: '2026-12-15',
        by: 'Sample Owner',
        byOwner: true,
        reason: 'annex 2',
      },
    },
    {
      party: BETA,
      terms: { ...TERMS, citLine: null },
      vatPercent: 5,
      citPercent: null,
      notDecided: ['citLine'],
      returnMonths: ['2026-08'],
      lastChange: null,
    },
  ],
  others: [
    other(GAMMA, { withheld: true, currency: 'VND' }),
    ...Array.from({ length: 11 }, (_, i) => other(`Other ${i + 10} (sample)`)),
  ],
  paidMonths: [{ party: 'Local (sample)', returnMonths: ['2026-11'] }],
  booksCurrency: 'VND',
  vatRates: [
    { key: 'goods', percent: 1 },
    { key: 'services', percent: 5 },
  ],
  citRates: [
    { key: 'services', percent: 5 },
    { key: 'securitiesReinsurance', percent: 0.1 },
  ],
  borneTaxAccounts: ['64227 - Costs (sample)'],
};

let posts: Any[] = [];
let reads = 0;
let view: () => unknown = () => ({ foreignContractors: VIEW });
let answer: () => unknown = () => ({});
const saved = (party: string, after: FctTerms = TERMS) => ({
  settings: {},
  changed: true,
  actionId: 'APA-0411',
  foreignContractorTermsRequest: {
    party,
    changed: true,
    actionId: 'APA-0411',
    after,
  },
});
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const out = answer();
        if (out instanceof Error) throw out;
        return out;
      },
      view: async (_token: string, name: string) => {
        if (name !== 'foreign-contractors') throw new Error(name);
        reads++;
        const out = view();
        if (out instanceof Error) throw out;
        return out;
      },
      partyNames: async () => ({
        settings: {},
        parties: { names: [], truncated: false },
      }),
    },
    token: () => TOKEN,
    handleError,
  },
});

let focused: string[] = [];
/** Record each focus by id; returns what puts the document back. */
function watchFocus() {
  const doc = (globalThis as Any).document;
  const was = doc.getElementById;
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  return () => (doc.getElementById = was);
}
async function page(who: Who = 'owner', query = '', lang: Lang = 'en') {
  as(who, lang);
  posts = [];
  reads = 0;
  focused = [];
  return mountPage(PAGE, {
    mocks: mocks(),
    route: `/contractor-tax${query}`,
  });
}
type Page = Awaited<ReturnType<typeof page>>;
const fire = async (p: Page, id: string, event: string, e: unknown) => {
  const h = p.one(id)?.props[event];
  if (typeof h !== 'function') throw new Error(`no ${event} on ${id}`);
  await (h as (e: unknown) => unknown)(e);
  await settle(8);
};
const pick = (p: Page, id: string) =>
  fire(p, id, 'onChange', { target: { checked: true } });
const type = (p: Page, id: string, value: string) =>
  fire(p, id, 'onInput', { target: { value } });
const submit = (p: Page) =>
  fire(p, 'fct-form', 'onSubmit', { preventDefault() {} });
const labels = (p: Page, id: string) =>
  allNodes(p.one(id)!)
    .filter((n: TestNode) => n.tag === 'option')
    .map((n: TestNode) => textOf(n).trim());

test('vn11 1: the owner reads: terms with the percent first, what is undecided, the last change', async (t) => {
  const p = await page();
  t.equal(p.text('ctax-preview'), w('fctTerms.preview'));
  t.equal(
    p.text(`ctax-vat-${ALPHA}`),
    `5% · ${w('fctTerms.vat.services.name')}`
  );
  t.equal(
    p.text(`ctax-cit-${ALPHA}`),
    `0.1% · ${w('fctTerms.cit.securitiesReinsurance.name')}`
  );
  t.equal(p.text(`ctax-cit-${BETA}`), w('fctTerms.f.undecided'));
  t.equal(
    p.text(`ctax-notes-${ALPHA}`),
    w('fctTerms.note.kind') +
      w('fctTerms.changedWhy', {
        date: '2026-12-15',
        who: 'Sample Owner',
        why: 'annex 2',
      })
  );
  t.equal(p.text(`ctax-notes-${BETA}`), w('fctTerms.note.undecided'));
  t.equal(
    p.one(`ctax-change-${ALPHA}`)!.props['aria-label'],
    w('fctTerms.changeFor', { party: ALPHA })
  );
  t.equal(p.one('ctax-owner-only'), null);
  t.equal(p.one('ctax-books'), null, 'VND books: no books line');
  t.equal(p.text('ctax-rate'), w('fctTerms.rateUsed'), 'which rate it uses');
  t.equal(
    p.one('ctax-vat-cut') && p.text('ctax-vat-cut'),
    saysVatCut(today()) ? w('fctTerms.vatCut') : null,
    'the 2026 VAT cut isn’t settled (H-111-11)'
  );
  p.unmount();
});

test('vn11 2: other suppliers: why each is here, ten, then all with focus on the next (S3-4)', async (t) => {
  const p = await page();
  const back = watchFocus();
  const shown = () =>
    (VIEW.others ?? []).filter((o) => p.one(`ctax-other-${o.party}`)).length;
  t.equal(shown(), 10);
  t.ok(p.text(`ctax-other-${GAMMA}`).includes(w('fctTerms.why.withheld')));
  t.notOk(p.text(`ctax-other-${GAMMA}`).includes('VND'));
  t.ok(
    p
      .text('ctax-other-Other 10 (sample)')
      .includes(w('fctTerms.why.currency', { currency: 'USD' }))
  );
  t.equal(p.text('ctax-others-all'), w('fctTerms.showAll', { count: '12' }));
  await p.click('ctax-others-all');
  t.equal(shown(), 12);
  t.equal(p.one('ctax-others-all'), null);
  t.match(focused.join(), /ctax-name-Other_2019/);
  back();
  p.unmount();
});

test('vn11 3: an approver reads both lists and changes nothing; a viewer the contractors only', async (t) => {
  let p = await page('approver');
  t.ok(p.one(`ctax-other-${GAMMA}`));
  for (const id of [
    `ctax-change-${ALPHA}`,
    `ctax-mark-${GAMMA}`,
    'ctax-mark-other',
  ])
    t.equal(p.one(id), null, id);
  t.equal(p.text('ctax-owner-only'), w('fctTerms.ownerOnly'));
  p.unmount();
  view = () => ({
    foreignContractors: {
      ...VIEW,
      contractors: VIEW.contractors.map((c) => ({ ...c, lastChange: null })),
      others: null,
      paidMonths: null,
      borneTaxAccounts: [],
    },
  });
  p = await page('viewer', `?party=${encodeURIComponent(GAMMA)}`);
  t.ok(p.one(`ctax-row-${ALPHA}`));
  t.equal(p.one('ctax-others'), null);
  t.equal(p.one('fct-form'), null, 'no form from the address either');
  p.unmount();
  view = () => ({ foreignContractors: VIEW });
});

test('vn11 4: the months are named before Save: a term, Yes to No, No to Yes; Save sends only what changed', async (t) => {
  const p = await page();
  await p.click(`ctax-change-${ALPHA}`);
  t.equal(p.one('fct-months'), null, 'nothing changed yet');
  t.deepEqual(
    labels(p, 'fct-cit'),
    [
      w('fctTerms.f.undecided'),
      `5% · ${w('fctTerms.cit.services.name')}`,
      `0.1% · ${w('fctTerms.cit.securitiesReinsurance.name')}`,
    ],
    'S2-1: the percent first'
  );
  t.equal(
    p.text('fct-cit-chosen'),
    `0.1% · ${w('fctTerms.cit.securitiesReinsurance.name')}`,
    'S2-1: the chosen kind in full'
  );
  const named = w('fctTerms.months.change', {
    months: 'August to October 2026',
  });
  await pick(p, 'fct-vat-goods');
  t.ok(p.text('fct-months').includes(named), p.text('fct-months'));
  t.ok(p.before('fct-months', 'fct-save'), 'above Save');
  t.match(
    String(p.one('fct-save')!.props['aria-describedby']),
    /ctax-form-months/
  );
  await pick(p, 'fct-vat-services');
  t.equal(p.one('fct-months'), null, 'put back: no month changes');
  await pick(p, 'fct-withhold-no');
  t.ok(p.text('fct-months').includes(named), 'Yes to No');
  t.equal(p.one('fct-vat'), null, 'the terms hide');
  await pick(p, 'fct-withhold-yes');
  t.equal(p.one('fct-vat-services')!.props.checked, true, 'and come back');
  await pick(p, 'fct-vat-goods');
  answer = () => saved(ALPHA);
  await submit(p);
  t.deepEqual(posts, [
    {
      foreignContractorTerms: { party: ALPHA, vatGroup: 'goods' },
      approverId: 'Sample Owner',
      approverKind: 'human',
      reason: 'No reason given.',
    },
  ]);
  t.equal(reads, 2, 'read again');
  t.equal(
    p.text('ctax-notice'),
    w('fctTerms.saved.marked', { party: ALPHA, id: 'APA-0411' }),
    'no way back when it was opened from the menu'
  );
  await p.click(`ctax-mark-${GAMMA}`);
  t.ok(
    p
      .text('fct-months')
      .includes(w('fctTerms.months.change', { months: 'October 2026' })),
    'No to Yes: named as the form opens'
  );
  p.unmount();
});

test('vn11 5: from the VAT return: whoever it named opens in the form, and the way back is in the saved line', async (t) => {
  const restore: (() => void)[] = [];
  const open = async (party: string, who: Who = 'owner') => {
    const p = await page(
      who,
      `?party=${encodeURIComponent(party)}&from=vat-return&period=2026-08`
    );
    return p;
  };
  let p = await page();
  restore.push(watchFocus());
  p.unmount();
  p = await open(BETA);
  t.ok(p.one('fct-form'), 'a marked one: Change');
  t.deepEqual(focused, ['ctax-form-cit'], 'on the first undecided term');
  answer = () => saved(BETA);
  await fire(p, 'fct-vat-goods', 'onChange', {});
  await submit(p);
  t.deepEqual(
    p.route().query,
    { from: 'vat-return', period: '2026-08' },
    'the party left the address'
  );
  const link = p.one('ctax-notice-back')!;
  t.equal(textOf(link).trim(), w('fctTerms.backToVat'));
  t.match(JSON.stringify(link.props), /vat-return\?period=2026-08/);
  t.equal(focused[focused.length - 1], 'ctax-notice');
  p.unmount();

  p = await open('Other 20 (sample)');
  t.ok(
    p.one('ctax-other-Other 20 (sample)') && p.one('fct-form'),
    'past the first ten: shown, with the form'
  );
  p.unmount();

  p = await open('Local (sample)');
  t.equal(
    p.one('fct-party')!.props.value,
    'Local (sample)',
    'on neither list: the Mark form with the name in it'
  );
  t.ok(
    p
      .text('fct-months')
      .includes(w('fctTerms.months.change', { months: 'November 2026' })),
    'its months too'
  );
  p.unmount();

  p = await open(BETA, 'approver');
  t.equal(p.one('fct-form'), null);
  t.match(focused.join(), /^ctax-name-Beta/, 'an approver: the name');
  p.unmount();
  restore.forEach((r) => r());
});

test('vn11 6: refusals at the field; a failed save keeps the form; not in Vietnam; nothing to show', async (t) => {
  let p = await page();
  await p.click('ctax-mark-other');
  await submit(p);
  t.equal(p.text('fct-party-issue'), w('fctTerms.r.party'));
  await type(p, 'fct-party', 'Nobody (sample)');
  answer = () =>
    new ApiError(404, 'NOT_FOUND', 'no supplier', {
      field: 'foreignContractorTerms.party',
    });
  await submit(p);
  t.equal(
    p.text('fct-party-issue'),
    w('fctTerms.r.noParty', { party: 'Nobody (sample)' })
  );
  await type(p, 'fct-relief', '101');
  const sent = posts.length;
  await submit(p);
  t.equal(p.text('fct-relief-issue'), w('fctTerms.r.relief'));
  t.equal(posts.length, sent, 'not sent');
  await type(p, 'fct-relief', '40');
  answer = () => new ApiError(500, 'INTERNAL', 'no');
  await submit(p);
  t.ok(p.text('fct-error').includes('INTERNAL'));
  t.ok(p.one('fct-form'), 'still open');
  p.unmount();
  view = () =>
    new ApiError(400, 'BUSINESS_RULE_VIOLATION', 'not Vietnam', {
      reason: 'x',
    });
  p = await page();
  t.equal(p.text('ctax-refused'), w('fctTerms.notVietnam'));
  p.unmount();
  view = () => ({
    foreignContractors: {
      ...VIEW,
      contractors: [],
      others: [],
      booksCurrency: 'USD',
    },
  });
  p = await page();
  t.equal(p.text('ctax-none'), w('fctTerms.none'));
  t.equal(p.one('ctax-others'), null);
  t.equal(p.text('ctax-books'), w('fctTerms.notVndBooks', { currency: 'USD' }));
  t.equal(p.one('ctax-rate'), null, 'no tax is drafted on these books');
  t.ok(p.one('ctax-mark-other'));
  p.unmount();
  view = () => ({ foreignContractors: VIEW });
});

test('vn11 10: after a save the page can’t be read again: said, with Try again (Product/UX S3-1)', async (t) => {
  const p = await page();
  const back = watchFocus();
  await p.click(`ctax-change-${ALPHA}`);
  await pick(p, 'fct-vat-goods');
  answer = () => saved(ALPHA);
  view = () => new ApiError(500, 'INTERNAL', 'down');
  await submit(p);
  t.ok(p.text('ctax-notice').includes('APA-0411'), 'it was saved');
  t.ok(p.text('ctax-stale').includes(w('fctTerms.stale')));
  t.equal(
    p.text(`ctax-vat-${ALPHA}`),
    `5% · ${w('fctTerms.vat.services.name')}`,
    'what it says is out of date'
  );
  await p.click('ctax-again');
  t.ok(p.one('ctax-stale'), 'still failing: still said');
  t.equal(focused[focused.length - 1], 'ctax-again');
  view = () => ({
    foreignContractors: {
      ...VIEW,
      contractors: [
        {
          ...VIEW.contractors[0],
          terms: { ...TERMS, vatGroup: 'goods' },
          vatPercent: 1,
        },
      ],
    },
  });
  await p.click('ctax-again');
  t.equal(p.one('ctax-stale'), null);
  t.equal(p.text(`ctax-vat-${ALPHA}`), `1% · ${w('fctTerms.vat.goods.name')}`);
  t.equal(focused[focused.length - 1], 'ctax-notice');
  back();
  p.unmount();
  view = () => ({ foreignContractors: VIEW });
});

test('vn11 11: Try again opens the form the VAT return asked for; a failed save puts focus back on Save (S3-2, S3-3)', async (t) => {
  view = () => new ApiError(500, 'INTERNAL', 'down');
  const p = await page(
    'owner',
    `?party=${encodeURIComponent(BETA)}&from=vat-return&period=2026-08`
  );
  t.equal(p.one('fct-form'), null);
  const back = watchFocus();
  view = () => ({ foreignContractors: VIEW });
  await p.click('state-retry');
  await settle(8);
  t.ok(p.one('fct-form'), 'open after Try again');
  t.equal(focused[focused.length - 1], 'ctax-form-cit');
  await pick(p, 'fct-vat-goods');
  answer = () => new ApiError(500, 'INTERNAL', 'no');
  await submit(p);
  t.ok(p.one('fct-error'));
  t.equal(p.one('fct-save')!.props.id, 'ctax-form-save');
  t.equal(focused[focused.length - 1], 'ctax-form-save');
  back();
  p.unmount();
});

test('vn11 7: lib: months in a row join, more than three groups open on request', async (t) => {
  const run = (months: string[], lang: Lang = 'en') =>
    monthRuns(months).map((r) => runWords(r, lang, inLang(lang)));
  t.deepEqual(run(['2026-09', '2026-08', '2026-10', '2026-12']), [
    'August to October 2026',
    'December 2026',
  ]);
  t.deepEqual(run(['2027-01', '2026-12']), ['December 2026 to January 2027']);
  t.deepEqual(run(['2026-08', '2027-08']), ['August 2026', 'August 2027']);
  t.match(run(['2026-08', '2026-09'], 'vi')[0], /^tháng 8 đến tháng 9/);
  const months = ['2026-07', '2026-09', '2026-11', '2027-01', '2027-03'];
  view = () => ({
    foreignContractors: {
      ...VIEW,
      contractors: [{ ...VIEW.contractors[0], returnMonths: months }],
    },
  });
  const p = await page();
  await p.click(`ctax-change-${ALPHA}`);
  await pick(p, 'fct-vat-goods');
  t.notOk(p.text('fct-months').includes('January 2027'));
  await p.click('fct-months-all');
  for (const m of run(months)) t.ok(p.text('fct-months').includes(m), m);
  t.equal(p.one('fct-months-all'), null);
  p.unmount();
  view = () => ({ foreignContractors: VIEW });
});

test('vn11 8: lib: the body, the months, the checks, the links', (t) => {
  const now = { party: ALPHA, terms: TERMS, returnMonths: ['2026-08'] };
  const p = picksOf(now);
  t.equal(fctTermsBody(TERMS, p), null);
  t.deepEqual(
    fctTermsBody(TERMS, { ...p, foreignContractor: false, vatGroup: 'goods' }),
    { party: ALPHA, foreignContractor: false },
    'with No the terms aren’t sent'
  );
  t.deepEqual(fctTermsBody(TERMS, { ...p, vatGroup: '', relief: '' }), {
    party: ALPHA,
    vatGroup: null,
  });
  const excl = { ...TERMS, priceIncludesTax: false };
  const q = { ...picksOf({ ...now, terms: excl }), borneTaxAccount: '64227' };
  t.deepEqual(fctTermsBody(excl, q), {
    party: ALPHA,
    borneTaxAccount: '64227',
  });
  t.deepEqual(
    monthsChanged({ ...now, terms: excl }, q),
    [],
    'the account changes no return'
  );
  t.deepEqual(monthsChanged(now, { ...p, relief: '40' }), ['2026-08']);
  t.equal(firstUndecided({ ...p, securitiesKind: 'securitiesTransfer' }), null);
  t.equal(
    firstUndecided(
      picksOf({ ...now, terms: { ...excl, citLine: 'services' } })
    ),
    'borneTaxAccount'
  );
  for (const relief of ['-1', '1.5', '101', 'x'])
    t.ok(picksProblem({ ...p, relief }), relief);
  t.equal(picksProblem({ ...p, relief: '100' }), null);
  t.equal(fctTermsRefusal(new ApiError(500, 'INTERNAL', 'x')), null);
  t.equal(
    rateWords('cit', 'services', 0.1, 'vi', inLang('vi')),
    '0,1% · Dịch vụ'
  );
  t.deepEqual(returnBack(termsLink(ALPHA, '2026-Q3').query), {
    to: { path: '/vat-return', query: { period: '2026-Q3' } },
    label: 'nav.vatReturn',
    back: 'fctTerms.backToVat',
  });
  // Product/UX vn11 ask 5, S3-5: the contractor tax return's month too.
  t.deepEqual(
    returnBack(termsLink(ALPHA, '2026-08', 'contractor-return').query),
    {
      to: { path: '/contractor-return', query: { period: '2026-08' } },
      label: 'nav.contractorReturn',
      back: 'fctTerms.backToReturn',
    }
  );
  t.equal(returnBack({ from: 'constructor' }), null, 'a name every object has');
  t.equal(returnBack({ from: 'https://example.com' }), null);
  t.deepEqual(returnBack({ from: 'vat-return', period: 'x' })?.to.query, {});
  t.end();
});

test('vn11 12: reinsurance: asked under its CIT rate only, said on the row, kept when the rate comes back (Product/UX ask 7)', async (t) => {
  const p = await page('owner');
  const note = `ctax-notes-${ALPHA}`;
  t.ok(p.text(note).includes(w('fctTerms.note.kind')), 'not decided: counted');
  t.notOk(p.text(`ctax-notes-${BETA}`).includes(w('fctTerms.note.kind')));
  await p.click(`ctax-change-${ALPHA}`);
  t.ok(p.one('fct-kind'));
  t.ok(p.text('fct-kind').includes(w('fctTerms.f.kindHelp')));
  await pick(p, 'fct-kind-reinsurance');
  t.ok(p.one('fct-months'), 'its returns change');
  const rate = (value: string) =>
    fire(p, 'fct-cit', 'onChange', { target: { value } });
  await rate('services');
  t.notOk(p.one('fct-kind'), 'another rate: not asked');
  await rate('securitiesReinsurance');
  answer = () => saved(ALPHA);
  await submit(p);
  t.deepEqual(
    posts.map((b) => b.foreignContractorTerms),
    [{ party: ALPHA, securitiesKind: 'reinsurance' }],
    'the answer was kept, and only it is sent'
  );
  p.unmount();

  view = () => ({
    foreignContractors: {
      ...VIEW,
      contractors: VIEW.contractors.map((c) => ({
        ...c,
        terms: { ...c.terms, securitiesKind: 'reinsurance' },
      })),
    },
  });
  const q = await page('approver');
  t.ok(q.text(note).includes(w('fctTerms.note.reinsurance')));
  q.unmount();
  view = () => ({ foreignContractors: VIEW });

  const now = { party: ALPHA, terms: TERMS, returnMonths: [] };
  const picks = picksOf(now);
  t.equal(firstUndecided(picks), 'securitiesKind', 'a return’s link goes here');
  t.deepEqual(
    fctTermsBody(
      { ...TERMS, securitiesKind: 'reinsurance' },
      { ...picks, citLine: 'services' }
    ),
    { party: ALPHA, citLine: 'services' },
    'another rate: the server drops the answer'
  );
  t.end();
});

test('vn11 9: the words: every key in each language, none read as a plural', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    /^(fctTerms\.|fct\.contractors\.(set|see)Terms)/.test(k)
  );
  t.ok(keys.length > 80, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[])
    t.deepEqual(
      keys.filter((k) => !words(lang)[k]),
      [],
      `${lang}: none missing`
    );
  t.deepEqual(
    keys.filter((k) => /\.(zero|one|two|few|many|other)$/.test(k)),
    []
  );
  t.end();
});

test('vn11: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});

test('the VAT cut sentence: for 2026, until its last return is due', (t) => {
  t.deepEqual(['2026-12-16', '2027-01-31', '2027-02-01'].map(saysVatCut), [
    true,
    true,
    false,
  ]);
  t.end();
});
