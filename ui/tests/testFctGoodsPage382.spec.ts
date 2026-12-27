/**
 * Issue 382: on the Foreign contractors page, the owner says whether a
 * contractor's goods and services are priced separately; the contractors'
 * return shows a row for each. The server mocked, synthetic data only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { goodsBodies } from '../src/lib/fctGoods';
import type { ContractorGoods } from '../src/lib/fctGoods';
import { rowsOf, tieLines } from '../src/lib/fctReturn';
import type { FctReturnContractor } from '../src/lib/fctReturn';
import type { FctContractor, ForeignContractors } from '../src/lib/fctTerms';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ContractorTax.vue');
const TOKEN = 'synthetic-owner-key-382';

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

const ALPHA = 'Alpha Machines (sample)';
const contractor = (o: Partial<FctContractor> = {}): FctContractor => ({
  party: ALPHA,
  terms: {
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    securitiesKind: null,
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
    borneTaxAccount: null,
  },
  vatPercent: 5,
  citPercent: 5,
  notDecided: [],
  returnMonths: ['2026-08'],
  lastChange: null,
  goods: { apart: null, savedOn: null, bills: 0, unanswered: 1 },
  ...o,
});
const viewOf = (c: FctContractor): ForeignContractors => ({
  contractors: [c],
  others: [],
  paidMonths: [],
  booksCurrency: 'VND',
  vatRates: [{ key: 'services', percent: 5 }],
  citRates: [{ key: 'services', percent: 5 }],
  borneTaxAccounts: [],
});
const line = (name: string, imported = false, named = false) => ({
  name,
  item: `Item ${name}`,
  description: '',
  amount: '1000000.00',
  imported,
  named,
});
const BILLS: ContractorGoods = {
  party: ALPHA,
  more: 2,
  bills: [
    {
      bill: 'B1',
      date: '2026-08-05',
      currency: 'VND',
      total: '3000000.00',
      goods: '1000000.00',
      apart: null,
      lines: [line('a', true), line('b'), line('c')],
    },
    {
      bill: 'B2',
      date: '2026-08-04',
      currency: 'VND',
      total: '1000000.00',
      goods: '0.00',
      apart: null,
      lines: [line('d')],
    },
  ],
};
let who: Any = contractor();
let goods: ContractorGoods = BILLS;
let posts: Any[] = [];
let reads: string[] = [];
let refuse: (body: Any) => unknown = () => null;
const mocks = () => ({
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: {
      setApprovalSettings: async (_token: string, body: Any) => {
        posts.push(body);
        const no = refuse(body.goodsPricedApart);
        if (no) throw no;
        return {
          goodsPricedApartRequest: {
            changed: true,
            actionId: `APA-${posts.length}`,
            words: '',
          },
        };
      },
      view: async (_token: string, name: string, query?: Any) => {
        reads.push(query?.party ? `${name} ${String(query.party)}` : name);
        if (name === 'contractor-goods') return { contractorGoods: goods };
        if (name === 'foreign-contractors')
          return { foreignContractors: viewOf(who) };
        throw new Error(name);
      },
    },
    token: () => TOKEN,
    handleError,
  },
});
async function page(role: Who = 'owner', lang: Lang = 'en') {
  as(role, lang);
  posts = [];
  reads = [];
  return mountPage(PAGE, { mocks: mocks(), route: '/contractor-tax' });
}
type Page = Awaited<ReturnType<typeof page>>;
const fire = async (p: Page, id: string, event: string, e: unknown = {}) => {
  const f = p.one(id)?.props[event];
  if (typeof f !== 'function') throw new Error(`no ${event} on ${id}`);
  await (f as (e: unknown) => unknown)(e);
  await settle(12);
};
const check = (p: Page, id: string, checked = true) =>
  fire(p, id, 'onChange', { target: { checked } });
const save = (p: Page) =>
  fire(p, 'fct-goods', 'onSubmit', { preventDefault() {} });
const start = async (o: Partial<FctContractor> = {}, bills = BILLS) => {
  who = contractor(o);
  goods = bills;
  refuse = () => null;
  const p = await page();
  await fire(p, `ctax-goods-${ALPHA}`, 'onClick');
  return p;
};
const sent = () => posts.map((b) => b.goodsPricedApart);

test('382: the page says what is known, and who may answer', async (t) => {
  const note = `ctax-goods-note-${ALPHA}`;
  for (const [state, words] of [
    [{ apart: null, unanswered: 1, bills: 0 }, w('fctGoods.note.ask')],
    [
      { apart: null, unanswered: 1, bills: 2 },
      `${w('fctGoods.note.ask')} ${w('fctGoods.note.bills.other', {
        count: '2',
      })}`,
    ],
    [{ apart: true, unanswered: 0, bills: 0 }, w('fctGoods.note.yes')],
    [
      { apart: false, unanswered: 0, bills: 1 },
      `${w('fctGoods.note.no')} ${w('fctGoods.note.bills.one', {
        count: '1',
      })}`,
    ],
  ] as const) {
    who = contractor({ goods: { savedOn: null, ...state } });
    const p = await page();
    t.equal(p.text(note), words);
    t.equal(
      p.text(`ctax-goods-${ALPHA}`),
      w(state.unanswered ? 'fctGoods.answer' : 'fctGoods.open'),
      'and the button says what to do'
    );
  }
  who = contractor({
    goods: { apart: null, savedOn: null, bills: 0, unanswered: 0 },
  });
  const quiet = await page();
  t.notOk(quiet.one(note), 'nothing imported and nothing said: no note');
  t.ok(quiet.one(`ctax-goods-${ALPHA}`), 'but it can always be answered');
  who = contractor();
  for (const role of ['approver', 'viewer'] as const) {
    const p = await page(role);
    t.ok(p.one(note), `a ${role} reads that it is open`);
    t.notOk(p.one(`ctax-goods-${ALPHA}`), 'and does not answer it');
  }
  t.end();
});

test('382: for all their bills, and for one', async (t) => {
  const p = await start();
  t.deepEqual(
    reads,
    ['foreign-contractors', `contractor-goods ${ALPHA}`],
    'their bills are read when it opens'
  );
  t.equal(p.one('fct-goods-all-unsaid')?.props.checked, true, 'unsaid');
  t.equal(p.text('fct-goods-more'), w('fctGoods.more', { count: '2' }));
  t.notOk(p.one('fct-goods-months'), 'nothing changed: no months');
  await check(p, 'fct-goods-all-yes');
  t.match(p.text('fct-goods-months') ?? '', /August 2026/, 'which returns');
  await check(p, 'fct-goods-B1-yes');
  const imported = p.one('fct-goods-line-a');
  t.deepEqual(
    [imported?.props.checked, imported?.props.disabled],
    [true, true],
    'imported goods count by themselves'
  );
  await check(p, 'fct-goods-line-b');
  await check(p, 'fct-goods-line-c');
  await check(p, 'fct-goods-line-c', false);
  await check(p, 'fct-goods-B2-no');
  await save(p);
  t.deepEqual(sent(), [
    { party: ALPHA, apart: true },
    { party: ALPHA, bill: 'B1', apart: true, goods: ['b'] },
    { party: ALPHA, bill: 'B2', apart: false },
  ]);
  t.equal(posts[0].approverKind, 'human', 'as the owner');
  t.match(p.text('ctax-notice') ?? '', /APA-3/, 'said, with its record');
  t.notOk(p.one('fct-goods'), 'closed');
  t.equal(reads.pop(), 'foreign-contractors', 'and the page read again');
  t.end();
});

test('382: nothing changed, an answer taken back, and Cancel', async (t) => {
  const said = { apart: true, savedOn: '2026-12-20', bills: 0, unanswered: 0 };
  const p = await start({ goods: said });
  t.equal(p.one('fct-goods-all-yes')?.props.checked, true, 'as it was said');
  await save(p);
  t.deepEqual(sent(), [], 'nothing to send');
  t.match(p.text('ctax-notice') ?? '', /Nothing changed/);
  const back = await start({ goods: said });
  await check(back, 'fct-goods-all-unsaid');
  await save(back);
  t.deepEqual(sent(), [{ party: ALPHA, apart: null }], 'taken back');
  const own = await start(
    {},
    {
      ...BILLS,
      bills: [
        {
          ...BILLS.bills[0],
          apart: true,
          lines: [line('a', true), line('b', false, true), line('c')],
        },
      ],
    }
  );
  await check(own, 'fct-goods-line-c');
  await save(own);
  t.deepEqual(
    sent(),
    [{ party: ALPHA, bill: 'B1', apart: true, goods: ['b', 'c'] }],
    'the same yes with another line is sent'
  );
  const c = await start();
  await check(c, 'fct-goods-all-yes');
  await fire(c, 'fct-goods-cancel', 'onClick');
  t.deepEqual([sent(), !!c.one('fct-goods')], [[], false], 'cancelled');
  t.end();
});

test('382: what the page asks before it sends', async (t) => {
  const p = await start();
  await check(p, 'fct-goods-B2-yes');
  await save(p);
  t.deepEqual(sent(), [], 'a yes for a bill with no goods');
  t.equal(p.text('fct-goods-none'), w('fctGoods.r.noGoods'), 'is asked about');
  await check(p, 'fct-goods-line-d');
  await save(p);
  t.deepEqual(sent(), [
    { party: ALPHA, bill: 'B2', apart: true, goods: ['d'] },
  ]);
  for (const [name, o] of [
    ['VAT 3%', { vatPercent: 3 }],
    ['CIT for goods', { terms: { ...contractor().terms, citLine: 'goods' } }],
  ] as const) {
    const q = await start(o);
    t.notOk(q.one('fct-goods-rates'), `${name}: not without a yes`);
    await check(q, 'fct-goods-all-yes');
    await save(q);
    t.deepEqual(sent(), [], `${name}: first checked`);
    t.equal(q.text('fct-goods-rates-issue'), w('fctGoods.r.rates'));
    await check(q, 'fct-goods-sure');
    await save(q);
    t.deepEqual(
      sent(),
      [{ party: ALPHA, apart: true, ratesAreForServices: true }],
      `${name}: then sent, with that`
    );
  }
  const b = await start({ vatPercent: 3 });
  await check(b, 'fct-goods-B1-yes');
  await save(b);
  t.deepEqual(sent(), [], 'a yes for one bill asks for the rates too');
  t.equal(b.text('fct-goods-rates-issue'), w('fctGoods.r.rates'));
  const u = await start({
    terms: { ...contractor().terms, citLine: 'servicesWithGoodsUnsplit' },
  });
  t.equal(u.one('fct-goods-all-yes')?.props.disabled, true, 'unsplit: no yes');
  t.equal(u.one('fct-goods-B1-yes')?.props.disabled, true, 'nor for a bill');
  t.equal(u.text('fct-goods-unsplit'), w('fctGoods.unsplit'), 'and why');
  t.end();
});

test('382: one refused after another was saved', async (t) => {
  const p = await start();
  await check(p, 'fct-goods-all-yes');
  await check(p, 'fct-goods-B1-no');
  refuse = (b) => (b.bill ? new ApiError(422, 'NO', 'not this one') : null);
  await save(p);
  t.match(p.text('fct-goods-error') ?? '', /Some answers are saved.*not this/);
  refuse = () => null;
  posts = [];
  await save(p);
  t.deepEqual(
    sent(),
    [{ party: ALPHA, bill: 'B1', apart: false }],
    'only the rest is sent again'
  );
  const q = await start();
  await check(q, 'fct-goods-all-yes');
  await check(q, 'fct-goods-B1-no');
  refuse = (b) => (b.bill ? new ApiError(422, 'NO', 'not this one') : null);
  await save(q);
  reads = [];
  await fire(q, 'fct-goods-cancel', 'onClick');
  t.deepEqual(
    reads,
    ['foreign-contractors'],
    'cancelled: what was saved shows'
  );
  t.end();
});

test('382: the return: a row for services and one for goods', (t) => {
  const columns = (v9: string, v13: string) => ({
    '5': '0.00',
    '7': '0.00',
    '8': 0,
    '9': v9,
    '10': '0.00',
    '11': 1,
    '12': '0.00',
    '13': v13,
    '14': '0.00',
  });
  const c = {
    party: ALPHA,
    columns: columns('50000.00', '50000.00'),
    ledger: { vat: '50000.00', cit: '80000.00', ties: true },
  } as FctReturnContractor;
  t.deepEqual(
    rowsOf(c).map((r) => r.part),
    [null],
    'one rate: one row'
  );
  const both = { ...c, goods: { columns: columns('0.00', '30000.00') } };
  t.deepEqual(
    rowsOf(both).map((r) => [r.part, r.columns['13']]),
    [
      ['services', '50000.00'],
      ['goods', '30000.00'],
    ]
  );
  const tie = tieLines(both, 'VND');
  t.deepEqual(
    [tie.vat.expected, tie.cit.expected],
    ['50000.00', '80000.00'],
    'the books are held against both'
  );
  t.end();
});

test('382: the rates are said to be checked only when they were', (t) => {
  const doubtful = contractor({ vatPercent: 3 });
  for (const [sure, more] of [
    [false, {}],
    [true, { ratesAreForServices: true }],
  ] as const)
    t.deepEqual(
      goodsBodies(doubtful, 'yes', [], {}, sure),
      [{ party: ALPHA, apart: true, ...more }],
      sure ? 'ticked' : 'not ticked: the server asks'
    );
  t.deepEqual(
    goodsBodies(contractor(), 'yes', [], {}, true),
    [{ party: ALPHA, apart: true }],
    'nothing to check'
  );
  t.end();
});

test('382: the paper has both rows, each with its own figures', async (t) => {
  as('owner', 'vi');
  const columns = (from: number, percent: number) =>
    Object.fromEntries(
      ['5', '7', '8', '9', '10', '11', '12', '13', '14'].map((k, i) => [
        k,
        k === '8' || k === '11' ? percent : `${from + i}.00`,
      ])
    );
  const ret = {
    period: '2026-08',
    currency: 'VND',
    contractors: [
      {
        party: ALPHA,
        movement: true,
        vatGroup: 'services',
        citLine: 'services',
        columns: columns(1100, 5),
        goods: { columns: columns(2200, 1) },
        payments: [
          { schemaName: 'JournalEntry', name: 'JV-1', date: '2026-08-20' },
        ],
        withholdings: [],
        ledger: { vat: '0.00', cit: '0.00', ties: true },
      },
    ],
    undecided: [],
    otherForm: [],
    declareByMonth: { periods: [], inForce: null },
    issues: [],
    totals: { '9': '1.00', '12': '2.00', '13': '3.00', '14': '4.00' },
    ledger: { unattributed: [] },
  };
  const f = await mountPage(path.join(src, 'components/FctReturnForm.vue'), {
    props: { ret, companyName: 'Sample VN (sample)' },
    mocks: mocks(),
    route: '/contractor-return',
  });
  const cells = f.byTest('fct-form-row').map((r: Any) =>
    r.children
      .filter((x: Any) => x.tag === 'td')
      .slice(5)
      .map((x: Any) => textOf(x).replace(/\D/g, ''))
  );
  const row = (from: number, percent: number) => [
    `${from}`,
    '20260820',
    `${from + 1}`,
    `${percent}`,
    ...[3, 4].map((i) => `${from + i}`),
    `${percent}`,
    ...[6, 7, 8].map((i) => `${from + i}`),
  ];
  t.deepEqual(cells, [row(1100, 5), row(2200, 1)]);
  f.unmount();
  t.end();
});

test('382: what the approver reads beside a waiting payment', async (t) => {
  as('owner');
  const notes = [
    {
      kind: 'changed',
      name: 'JV-1',
      party: ALPHA,
      bill: 'PINV-1',
      drafted: '400000.00',
      now: '130000.00',
      message: '',
    },
    {
      kind: 'ask',
      name: 'JV-2',
      party: ALPHA,
      bill: 'PINV-2',
      drafted: '400000.00',
      less: '270000.00',
      message: '',
    },
    {
      kind: 'unticked',
      name: 'JV-3',
      party: ALPHA,
      bill: 'PINV-3',
      drafted: '400000.00',
      message: '',
    },
  ];
  const n = await mountPage(path.join(src, 'components/FctGoodsNotice.vue'), {
    props: { notes, currency: 'VND' },
    mocks: mocks(),
    route: '/approvals',
  });
  const [changed, ask, unticked] = n
    .byTest('fct-goods-draft-row')
    .map((r: Any) => textOf(r));
  t.match(changed, /withholds .*400,000.* it would be .*130,000/, 'changed');
  t.match(ask, /^\s*JV-2\. PINV-2 has imported goods.*270,000/, 'ask');
  t.match(
    unticked,
    /^\s*JV-3\. .* no line of PINV-3 is ticked as imported goods\. So this whole payment is taxed as services, usually more tax than on goods\./,
    'unticked'
  );
  t.match(unticked, /reject this batch: all of it goes back\./, 'the batch');
  t.deepEqual(
    n.byTest('fct-goods-draft-link').map((l: Any) => textOf(l).trim()),
    [`Answer for ${ALPHA}`, `Foreign contractors: ${ALPHA}`],
    'only who may be asked'
  );
  t.match(changed, /Reject this batch: all of it goes back\./, 'the batch');
  t.match(ask, /reject this batch: all of it goes back\./, 'the batch');
  n.unmount();
  // Alone, and for who may answer: only the owner's sign-in.
  const alone = notes.map(({ name: _, ...x }) => x);
  const s =
    require('../src/lib/session') as typeof import('../src/lib/session');
  const was = { role: s.session.role, credential: s.session.credential };
  for (const [credential, asked, link, tick] of [
    [
      'owner',
      /Answer before you decide\. After a yes, reject this pay/,
      /^Answer for /,
      /nothing to do\. If it has, tick them before .* reject this payment/,
    ],
    [
      'APC-0002',
      /Ask the owner to answer before you decide\./,
      /^Foreign contr/,
      /If it has, ask the owner to tick them before you decide\. After/,
    ],
  ] as [string, RegExp, RegExp, RegExp][]) {
    Object.assign(s.session, { role: 'approver', credential });
    const one = await mountPage(
      path.join(src, 'components/FctGoodsNotice.vue'),
      {
        props: { notes: alone, currency: 'VND' },
        mocks: mocks(),
        route: '/approvals',
      }
    );
    const [first, second, third] = one
      .byTest('fct-goods-draft-row')
      .map((r: Any) => textOf(r));
    t.match(first, /Reject it, then have the payment drafted again/);
    t.notOk(/batch/.test(first + second + third), 'no batch');
    t.match(second, asked, credential);
    t.match(third, tick, credential);
    t.match(textOf(one.byTest('fct-goods-draft-link')[0]).trim(), link);
    one.unmount();
  }
  Object.assign(s.session, was);
  for (const [file, shown] of [
    ['ApprovalDetail', 'approval.fctGoods'],
    ['BatchDetail', 'batch.fctGoods?.length'],
  ]) {
    const text = fs.readFileSync(path.join(src, `pages/${file}.vue`), 'utf8');
    t.ok(text.includes(`<FctGoodsNotice\n`) && text.includes(shown), file);
    const at = text.indexOf("t('fctGoods.draft.above')");
    const box = text.slice(text.lastIndexOf('<NoticeAbove', at), at + 80);
    t.ok(/!(approval|batch)\.decision/.test(box), `${file}: not once decided`);
    t.ok(box.includes('!reader'), `${file}: not for a viewer`);
    t.ok(box.includes('fct-goods-heading'), `${file}: the jump`);
  }
  t.end();
});

test('382: the words in each language', (t) => {
  const keys = Object.keys(words('en')).filter((k) =>
    k.startsWith('fctGoods.')
  );
  t.ok(keys.length > 30, `${keys.length} keys`);
  const plural = /\.(one|few|many|other)$/;
  const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for (const lang of ['vi', 'pl'] as Lang[])
    for (const k of keys.filter((x) => !plural.test(x)))
      if (holes(words(lang)[k] ?? '') !== holes(words('en')[k]))
        t.fail(`${lang} ${k}`);
  t.end();
});

test('382: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
