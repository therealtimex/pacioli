import path from 'path';
import test from 'tape';

import { ApiError } from '../src/lib/api';
import { COOPERATIVE } from '../src/lib/cooperative';
import { coopRefusalWords } from '../src/lib/coopRefusal';
import * as focusHeading from '../src/lib/focusHeading';
import { day } from '../src/lib/format';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  answerWords,
  blockAmount,
  closedWords,
  lineKey,
  linesByAccount,
  listInForce,
  marksOf,
  noChoice,
  partsBy,
  savedWords,
  shortReason,
  SPLIT_BLOCKS,
  taxSum,
  typedIn,
  typedWhole,
} from '../src/lib/splitQuestions';
import { LANGUAGES } from '../src/locales';
import {
  ANSWERS,
  line,
  LINES,
  MEMBERS,
  NEXT_YEAR,
  QUESTIONS,
  statement,
} from '../gallery/sample/splitQuestions';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Task co1 (issue 265 round 2 step 5), on synthetic data, the API mocked:
 * the Income distribution page asks the owner what a cooperative's split
 * waits for and sends each answer by itself; Month end and the members
 * register point to the same record.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const pages = path.resolve(__dirname, '../src/pages');
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const WHO = { approverId: 'Sample Owner', approverKind: 'human' };

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang, role: 'approver' | 'viewer' = 'approver') {
  if (!shared) {
    before = globalsNow();
    forgetCompiled();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role,
    name: role === 'viewer' ? 'Sample Viewer' : 'Sample Owner',
    credential: role === 'viewer' ? null : 'owner',
    cashier: null,
    lang,
    companyView: {
      organizationType: COOPERATIVE,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      currency: 'VND',
    },
    company: {
      id: 'sample-coop',
      name: 'HTX Mẫu (synthetic)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
  Object.assign(shared.session.decider, {
    kind: 'human',
    humanName: 'Sample Owner',
  });
}

const year = (o: Any = {}): Any => ({
  candidates: [],
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  years: [{ year: '2026', fromDate: '2026-01-01', toDate: '2026-12-31' }],
  inProgress: false,
  currency: 'VND',
  note: '',
  notSeparable: false,
  entries: [],
  distribution: null,
  refusal: { code: 'DISTRIBUTION_NOT_KNOWN', message: 'the server’s English' },
  questions: QUESTIONS,
  interest: null,
  answers: [],
  ...o,
});
/** The finance architect's example: 20 from members, 50 from others. */
const SPLIT = {
  fiscalYear: '2026',
  fromDate: '2026-01-01',
  toDate: '2026-12-31',
  preview: true,
  incomeAfterTax: '70000000',
  fromMembers: '20000000',
  fromOthers: '50000000',
  basis: {
    revenue: '200000000',
    sharedCosts: '0',
    incomeTax: '0',
    beforeTax: { members: '20000000', others: '50000000', fund: '0' },
    afterTax: { members: '20000000', others: '50000000', fund: '0' },
    notSeparable: false,
  },
  funds: [],
  fromMembersLeft: '20000000',
  fromOthersLeft: '50000000',
  fromMembersByUse: '20000000',
  fromMembersByCapital: '0',
  fromOthersByUse: '50000000',
  fromOthersByCapital: '0',
  useShare: 10000,
  externalBasis: 'use',
  useMeasure: 'sales',
  totalUse: '100000000',
  totalCapitalDays: '0',
  members: [],
  words: [],
  notes: [],
  fallbacks: [],
  notCounted: [],
  outsideAgreement: [],
  entriesNotInUse: [],
};
const asks = (o: Any): Any => year({ questions: { ...QUESTIONS, ...o } });

type On = Record<string, ((e: unknown) => unknown) | undefined>;
/** The page, its server answering with `next` after each save. */
async function open(
  first: Any,
  o: {
    lang?: Lang;
    role?: 'approver' | 'viewer';
    next?: Any[];
    fail?: ApiError;
    result?: Any;
  } = {}
) {
  useSession(o.lang ?? 'en', o.role);
  const sent: Any[] = [];
  let row = first;
  const next = [...(o.next ?? [])];
  const page = await mountPage(path.join(pages, 'IncomeDistribution.vue'), {
    route: '/income-distribution?year=2026',
    mocks: {
      'lib/useApi': {
        api: {
          view: async () => ({ incomeDistribution: row }),
          setApprovalSettings: async (_: string, body: Any) => {
            sent.push(body);
            if (o.fail) throw o.fail;
            row = next.shift() ?? row;
            return o.result ?? { settings: {}, changed: true, actionId: 'A-1' };
          },
        },
        token: () => 'synthetic-token',
        handleError: (e: unknown) => String(e),
      },
    },
  });
  await settle(8);
  const nth = (id: string, i: number) => page.byTest(id)[i];
  return {
    page,
    sent,
    async type(id: string, value: string, i = 0) {
      const on = nth(id, i).props as On;
      (on.onChange ?? on.onInput)!({ target: { value } });
      await settle(2);
    },
    async save(id: string, reason = 'Theo kế toán') {
      if (reason) await this.type(`${id}-reason`, reason);
      const on = page.one(`${id}-form`)!.props as On;
      await on.onSubmit!({ preventDefault: () => undefined });
      await settle(8);
    },
    async click(id: string, i = 0) {
      const on = nth(id, i).props as On;
      await on.onClick!({ preventDefault: () => undefined });
      await settle(4);
    },
    /** The question that is open. */
    openBlock: () =>
      page
        .byTest('split-toggle')
        .filter((n) => n.props['aria-expanded'] === 'true')
        .map((n) => String(n.props.id)),
    value: (id: string) => String(page.one(id)?.props.value ?? ''),
  };
}

test('265: every new key in every language, the same placeholders, translated', (t) => {
  const messages = (l: Lang) =>
    LANGUAGES.find((x) => x.code === l)!.messages as Record<string, string>;
  const holes = (v: string) =>
    (v.match(/\{\w+\}/g) ?? []).sort((a, b) => a.localeCompare(b)).join();
  const en = messages('en');
  const keys = Object.keys(en).filter((k) =>
    /^dist\.(q|a|monthEnd)\.|^coop\.members\.agreement$/.test(k)
  );
  t.ok(keys.length > 80, `${keys.length} keys`);
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = messages(lang);
    t.deepEqual(
      keys.filter(
        (k) =>
          !m[k] ||
          m[k] === en[k] ||
          // A name used twice in a sentence may be used once.
          new Set(holes(m[k]).split(',')).size !==
            new Set(holes(en[k]).split(',')).size
      ),
      [],
      `${lang}: complete`
    );
  }
  t.end();
});

test('265: the figures of the questions, exact', (t) => {
  t.equal(blockAmount(QUESTIONS, 'agreements'), '140000000.00');
  t.equal(
    blockAmount(QUESTIONS, 'lines'),
    null,
    'costs and income have no sum'
  );
  t.deepEqual(
    linesByAccount(LINES).map((g) => [g.lines.length, g.amount]),
    [
      [2, '-10500000.00'],
      [1, '2000000.00'],
    ]
  );
  t.deepEqual(partsBy('30000000.00', '100', '250'), {
    members: '12000000.00',
    others: '18000000.00',
  });
  t.deepEqual(partsBy('100', '1', '3'), { members: '33', others: '67' });
  t.equal(partsBy('100', '3', '2'), null, 'more than the whole');
  t.equal(partsBy('100', '0', '0'), null);
  t.deepEqual(taxSum(['4', '12', '0'], '16.00'), { sum: '16', fits: true });
  t.equal(taxSum(['4', null, '12'], '16').fits, false, 'one not given');
  t.equal(taxSum(['18', '-2', '0'], '16').fits, true, 'one below zero');
  t.equal(typedIn('VND', '4.000.000', 'vi'), '4000000');
  t.equal(typedIn('USD', '1,200.50', 'en'), '1200.50');
  t.equal(typedWhole('-5', 'en'), null);
  t.deepEqual(
    marksOf(LINES[2], { side: 'member-services', as: 'household', who: 'A' }),
    [
      {
        documentType: 'JournalEntry',
        document: 'JV-1020',
        line: 'line-3',
        purpose: 'member-services',
        household: 'A',
      },
    ]
  );
  t.deepEqual(
    marksOf(line({ lines: ['a', 'b'] }), { ...noChoice(), side: 'others' }).map(
      (m) => [m.line, m.purpose]
    ),
    [
      ['a', 'others'],
      ['b', 'others'],
    ],
    'an amount of several lines: each of them'
  );
  t.equal(new Set(LINES.map(lineKey)).size, 3);
  t.end();
});

test('265: the summary, one question open, agreements first; the owner’s and a viewer’s', async (t) => {
  for (const lang of LANGS) {
    const { page, openBlock, click } = await open(year(), { lang });
    const w = (k: string, p: Record<string, string | number> = {}) =>
      translate(lang, k, p);
    t.equal(flat(page.one('split-count')), w('dist.q.count', { count: 4 }));
    t.deepEqual(
      page.byTest('split-block').map((n) => n.props['data-block']),
      [...SPLIT_BLOCKS]
    );
    t.deepEqual(openBlock(), ['split-agreements-toggle'], `${lang}: one open`);
    t.equal(page.one('dist-refusal'), null, 'the questions take its place');
    await click('split-toggle', 3);
    t.deepEqual(openBlock(), ['split-tax-toggle'], 'any can be opened');
    t.equal(page.one('split-agreements')?.props.hidden, true);
    page.unmount();
  }
  const { page, sent } = await open(year({ answers: ANSWERS }), {
    role: 'viewer',
  });
  t.equal(
    flat(page.one('split-owner-only')),
    translate('en', 'dist.q.ownerOnly')
  );
  t.equal(page.byTest('split-agreement').length, 2, 'the list is there');
  t.equal(page.byTest('split-line').length, 3);
  t.equal(page.byTest('split-answer').length, 5);
  t.deepEqual(
    allNodes(page.root)
      .filter((n) => ['input', 'textarea', 'form'].includes(n.tag))
      .map((n) => n.props['data-test']),
    [],
    'and no field'
  );
  t.equal(page.one('split-not-separable'), null);
  t.equal(page.one('split-take-back'), null);
  t.equal(sent.length, 0);
  page.unmount();
  t.end();
});

test('265: agreements: nothing chosen for the owner; what each answer sends', async (t) => {
  const one = asks({ agreements: [QUESTIONS.agreements[1]] });
  const p = await open(year(), { next: [one] });
  t.equal(p.page.one('split-agree-0-form'), null, 'nothing to record yet');
  await p.type('split-agreed', 'written');
  await p.type('split-agree-0-reason', 'Theo kế toán');
  await p.save('split-agree-0', '');
  t.equal(p.sent.length, 0, 'no date: nothing sent');
  await p.type('split-began', '2026-01-01');
  await p.type('split-ended', '2025-12-31');
  await p.save('split-agree-0', '');
  t.equal(p.sent.length, 0, 'ended before it began: nothing sent');
  await p.type('split-ended', '');
  // Typed in another question: it stays while this one is recorded.
  await p.click('split-toggle', 3);
  await p.type('split-tax-members', '4000000');
  await p.click('split-toggle', 0);
  await p.save('split-agree-0', '');
  t.deepEqual(p.sent, [
    {
      memberAgreement: {
        party: MEMBERS[0],
        began: '2026-01-01',
        ended: null,
      },
      ...WHO,
      reason: 'Theo kế toán',
    },
  ]);
  t.equal(p.page.byTest('split-agreement').length, 1);
  t.deepEqual(p.openBlock(), ['split-agreements-toggle'], 'it stays open');
  t.equal(p.value('split-tax-members'), '4000000', 'kept');
  t.equal(
    flat(p.page.one('dist-split-notice')),
    translate('en', 'dist.q.recorded')
  );
  await p.type('split-agreed', 'none');
  t.ok(
    flat(p.page.one('split-nothing')).includes(
      translate('en', 'dist.q.agreements.noneWhat', {
        name: MEMBERS[1],
        year: '2026',
      })
    ),
    'what it changes is said first'
  );
  await p.save('split-agree-0');
  t.deepEqual(p.sent[1].noMemberAgreement, {
    party: MEMBERS[1],
    fiscalYear: '2026',
  });
  p.page.unmount();
  t.end();
});

test('265: a sale of another year decides: the member is asked about that year, by itself', async (t) => {
  const both = [QUESTIONS.agreements[1], NEXT_YEAR];
  const p = await open(asks({ open: ['agreements'], agreements: both }));
  const [own, next] = p.page.byTest('split-agreement');
  const name = MEMBERS[1];
  t.ok(flat(own).includes(translate('en', 'dist.q.agreements.kind', { name })));
  t.ok(
    flat(next).includes(
      translate('en', 'dist.q.agreements.kindIn', { name, year: '2027' })
    ),
    'two questions about one member don’t read the same'
  );
  const of = (agreements: typeof both) =>
    blockAmount({ ...QUESTIONS, agreements }, 'agreements');
  t.equal(of(both), '40000000.00', 'sales, not less the cost of goods');
  t.equal(of([NEXT_YEAR]), null, 'a cost alone is no business');
  t.ok(
    flat(next).includes(
      translate('en', 'dist.q.agreements.by', {
        name: 'SINV-1058',
        date: day('2027-01-05'),
      })
    ),
    flat(next)
  );
  await p.type('split-agreed', 'none', 1);
  t.equal(p.page.byTest('split-nothing').length, 1, 'only that one');
  t.equal(
    flat(p.page.one('split-nothing')).startsWith(
      translate('en', 'dist.q.agreements.noneWhat', {
        name: MEMBERS[1],
        year: '2027',
      })
    ),
    true
  );
  await p.save('split-agree-1');
  t.deepEqual(p.sent[0].noMemberAgreement, {
    party: MEMBERS[1],
    fiscalYear: '2027',
  });
  p.page.unmount();
  t.end();
});

test('265: the amounts: only what is offered, who is named, and one answer for an account', async (t) => {
  const p = await open(asks({ open: ['lines', 'tax'] }), {
    next: [asks({ open: ['tax'], lines: [] })],
  });
  await p.save('split-lines');
  t.equal(p.sent.length, 0, 'nothing chosen: nothing sent');
  t.ok(p.page.one('field-error'), 'and it says so');
  await p.type('split-all', 'others');
  t.equal(p.page.one('split-costs'), null, 'costs, not income');
  await p.type('split-side', 'member-services', 2);
  await p.save('split-lines', '');
  t.equal(p.sent.length, 0, 'the member isn’t named yet');
  await p.type('split-as', 'household');
  await p.type('split-who', MEMBERS[1]);
  await p.type('split-lines-reason', 'Theo kế toán');
  await p.save('split-lines', '');
  t.deepEqual(
    p.sent.map((b) => b.cooperativePurposes),
    [
      [
        {
          documentType: 'PurchaseInvoice',
          document: 'PINV-1012',
          line: 'line-1',
          purpose: 'others',
        },
        {
          documentType: 'PurchaseInvoice',
          document: 'PINV-1019',
          line: 'line-2',
          purpose: 'others',
        },
        {
          documentType: 'JournalEntry',
          document: 'JV-1020',
          line: 'line-3',
          purpose: 'member-services',
          household: MEMBERS[1],
        },
      ],
    ]
  );
  t.deepEqual(p.openBlock(), ['split-tax-toggle'], 'the next one opens');
  p.page.unmount();

  // Income given to others: its costs' marks are worth a look.
  const q = await open(asks({ open: ['lines'] }));
  await q.type('split-side', 'others', 2);
  t.equal(flat(q.page.one('split-costs')), translate('en', 'dist.q.costsToo'));
  // An account shared as management costs are: the list in force is kept.
  q.page.unmount();
  const list = statement('cost-list', {
    items: [{ account: '811', entry: '', side: 'others' }],
  });
  const s = await open(
    { ...asks({ open: ['lines'] }), answers: [list] },
    { lang: 'en' }
  );
  t.deepEqual(listInForce([list]), [{ account: '811', side: 'others' }]);
  await s.click('split-share');
  await s.save('split-share-0');
  t.deepEqual(s.sent[0].cooperativeYear, {
    fiscalYear: '2026',
    kind: 'cost-list',
    items: [
      { account: '811', side: 'others' },
      { account: LINES[0].account, side: 'shared' },
    ],
  });
  s.page.unmount();
  // No line to mark: the whole account, and the page says so.
  const whole = await open(
    asks({
      open: ['lines'],
      lines: [line({ lines: [], purposes: [], accountSides: ['others'] })],
    })
  );
  t.ok(
    flat(whole.page.one('split-line')).includes(
      translate('en', 'dist.q.lines.whole', { account: LINES[0].account })
    )
  );
  await whole.type('split-side', 'others');
  await whole.save('split-lines');
  t.deepEqual(whole.sent[0].cooperativeYear.items, [
    { account: LINES[0].account, side: 'others' },
  ]);
  whole.page.unmount();
  t.end();
});

test('265: management costs and income tax: empty at first, whole before they are sent', async (t) => {
  const p = await open(asks({ open: ['management', 'tax'] }), {
    next: [asks({ open: ['tax'] })],
  });
  t.deepEqual(
    ['split-basis-a', 'split-basis-b', 'split-tax-members'].map(p.value),
    ['', '', ''],
    'no default'
  );
  await p.type('split-basis-a', '100000000');
  await p.type('split-basis-b', '250000000');
  t.equal(
    flat(p.page.one('split-shares')),
    translate('en', 'dist.q.management.shares', {
      members: '12,000,000',
      others: '18,000,000',
    }),
    'what members bear'
  );
  await p.save('split-basis');
  t.equal(p.sent.length, 0, 'the basis in words is missing');
  await p.type('split-basis-words', 'theo doanh thu');
  await p.save('split-basis', '');
  t.deepEqual(p.sent[0].cooperativeYear, {
    fiscalYear: '2026',
    kind: 'management-basis',
    basis: {
      numerator: '100000000',
      denominator: '250000000',
      words: 'theo doanh thu',
    },
  });
  await p.type('split-tax-members', '4000000');
  await p.type('split-tax-others', '11000000');
  await p.type('split-tax-fund', '0');
  await p.save('split-tax');
  t.equal(p.sent.length, 1, 'the parts don’t make the tax');
  await p.type('split-tax-others', '12000000');
  await p.save('split-tax', '');
  t.deepEqual(p.sent[1].cooperativeYear.tax, {
    members: '4000000',
    others: '12000000',
    fund: '0',
  });
  p.page.unmount();

  // The books moved: the earlier answer, to look at again.
  const parts = { members: '4000000', others: '12000000', fund: '0' };
  const old = await open({
    ...asks({ open: ['tax'], tax: { amount: '17000000', moved: true } }),
    answers: [statement('tax', parts, true)],
  });
  t.equal(
    flat(old.page.one('split-moved')),
    translate('en', 'dist.q.moved', { date: '2027-01-15' })
  );
  t.equal(old.value('split-tax-others').replace(/\D/g, ''), '12000000');
  await old.save('split-tax');
  t.equal(old.sent.length, 0, 'it no longer adds up');
  old.page.unmount();
  t.end();
});

test('265: the year can’t be separated: said first what it changes, never by one click', async (t) => {
  const p = await open(year(), { next: [asks({ open: ['tax'] })] });
  await p.click('split-not-separable');
  t.equal(p.sent.length, 0);
  t.ok(
    flat(p.page.one('split-not-separable-ask')).includes(
      translate('en', 'dist.q.notSeparable.what')
    )
  );
  await p.click('split-whole-cancel');
  t.equal(p.page.one('split-not-separable-ask'), null);
  await p.click('split-not-separable');
  await p.save('split-whole');
  t.deepEqual(p.sent[0].cooperativeYear, {
    fiscalYear: '2026',
    kind: 'not-separable',
  });
  p.page.unmount();
  t.end();
});

test('265: the answers: each taken back by its own request; none of the year’s own once it is posted', async (t) => {
  const p = await open(year({ answers: ANSWERS }));
  t.equal(p.page.byTest('split-take-back').length, 5);
  await p.click('split-take-back', 4);
  t.equal(p.page.one('split-back-posted'), null, 'nothing posted');
  await p.save('split-back-4');
  t.deepEqual(p.sent[0], {
    ...ANSWERS[4].takeBack,
    ...WHO,
    reason: 'Theo kế toán',
  });
  t.equal(
    flat(p.page.one('dist-split-notice')),
    translate('en', 'dist.q.takenBack')
  );
  p.page.unmount();

  for (const lang of LANGS)
    for (const named of [undefined, { change: 'A', by: 'B', reason: 'C' }]) {
      const entry = {
        name: 'JV-0040',
        date: '2027-01-15',
        status: 'posted',
        approval: null,
        stale: null,
        ...(named ? { named } : {}),
      };
      const c = await open(
        year({ answers: ANSWERS, questions: null, entries: [entry] }),
        { lang }
      );
      t.equal(
        flat(c.page.one('split-closed')),
        translate(
          lang,
          named ? 'dist.q.closed.named' : 'dist.q.closed.posted',
          { year: '2026', entry: 'JV-0040' }
        ),
        `${lang}: ${named ? 'named' : 'posted'}`
      );
      t.equal(c.page.byTest('split-take-back').length, 3, 'the others stay');
      await c.click('split-take-back');
      t.equal(
        flat(c.page.one('split-back-posted')),
        translate(lang, 'dist.a.takeBackPosted', { year: '2026' }),
        'and this page won’t ask again'
      );
      c.page.unmount();
    }
  t.equal(closedWords([{ name: 'D', status: 'draft' }], '2026', String), '');
  t.end();
});

test('265: the last answer: the split comes first, under a short warning', async (t) => {
  for (const lang of LANGS) {
    const last = asks({ open: ['tax'], tax: { amount: '0', moved: false } });
    // Interest holds nothing up, but may still be asked below.
    const interest = lang === 'pl' ? null : { amount: '5000000' };
    const known = { questions: null, refusal: null, distribution: SPLIT };
    const p = await open(last, {
      lang,
      next: [
        year({ ...known, interest }),
        year({ ...known, interest: null, answers: ANSWERS }),
      ],
    });
    t.equal(p.page.one('dist-split-done'), null, 'not while one is left');
    for (const x of ['members', 'others', 'fund'])
      await p.type(`split-tax-${x}`, '0');
    await p.save('split-tax');
    const done = p.page.one('dist-split-done');
    const words = flat(done);
    const at = [
      translate(lang, 'dist.q.done', { year: '2026' }),
      translate(lang, 'dist.check.page'),
      flat(p.page.one('dist-split-done-figures')),
    ].map((w) => words.indexOf(w));
    t.ok(
      at.every((x, i) => x >= 0 && x > (at[i - 1] ?? -1)),
      `${lang}: answered, the warning, the figures`
    );
    t.ok(/20\D000\D000/.test(words) && /50\D000\D000/.test(words), words);
    const all = allNodes(p.page.root);
    t.ok(
      all.indexOf(done!) < all.indexOf(p.page.one('dist-check')!),
      'the whole warning follows'
    );
    t.equal(
      flat(p.page.one('dist-split-done-interest')),
      interest ? translate(lang, 'dist.q.doneInterest') : '',
      'interest: said while it is open'
    );
    t.equal(p.page.byTest('dist-split-notice').length, 0, 'said once');
    if (interest) {
      const on = p.page.one('split-interest-no')!.props as On;
      on.onChange!({});
      await settle(2);
      await p.save('split-interest');
      t.equal(p.page.one('dist-split-done'), null, 'only that once');
      t.equal(
        flat(p.page.one('dist-split-notice')),
        translate(lang, 'dist.q.recorded')
      );
    }
    p.page.unmount();
  }
  t.end();
});

test('265: before Take back: the posted years it reaches, by name; and the last reason, if wanted', async (t) => {
  const p = await open(year({ answers: ANSWERS }));
  await p.click('split-take-back', 2);
  t.equal(
    flat(p.page.one('split-back-reaches')),
    translate('en', 'dist.q.reaches.posted', { year: '2025', entry: 'JV-0901' })
  );
  t.equal(p.sent.length, 0, 'said before it is sent');
  await p.click('split-back-2-cancel');
  t.equal(p.page.one('split-back-reaches'), null);
  t.equal(p.page.byTest('split-take-back').length, 5, 'left as it was');
  await p.click('split-take-back', 3);
  t.equal(p.page.one('split-back-reaches'), null, 'this one reaches none');
  t.equal(p.page.one('split-back-3-last-reason'), null, 'no reason given yet');
  await p.save('split-back-3', 'Kế toán đã xem (thử)');
  await p.click('split-toggle', 3);
  t.equal(p.value('split-tax-reason'), '', 'not filled in by itself');
  t.equal(
    flat(p.page.one('split-tax-last-reason')),
    translate('en', 'dist.q.lastReason', { reason: 'Kế toán đã xem (thử)' })
  );
  await p.click('split-tax-last-reason');
  t.equal(p.value('split-tax-reason'), 'Kế toán đã xem (thử)');
  t.equal(p.page.one('split-tax-last-reason'), null);
  t.equal(shortReason('x'.repeat(100)), `${'x'.repeat(60)}…`);
  p.page.unmount();
  t.end();
});

test('265: interest is asked beside the split, and holds nothing up', async (t) => {
  const p = await open(
    year({ questions: null, interest: { amount: '5000000' } })
  );
  t.ok(p.page.one('split-interest'));
  await p.save('split-interest');
  t.equal(p.sent.length, 0, 'yes or no first');
  const on = p.page.one('split-interest-no')!.props as On;
  on.onChange!({});
  await settle(2);
  await p.save('split-interest', '');
  t.deepEqual(p.sent[0].cooperativeYear, {
    fiscalYear: '2026',
    kind: 'fund-interest',
    answer: 'no',
  });
  p.page.unmount();
  t.end();
});

test('265: after “yes” to interest, the questions it opens don’t take the keyboard', async (t) => {
  const p = await open(
    year({ questions: null, interest: { amount: '5000000' } }),
    { next: [year({ questions: QUESTIONS })] }
  );
  const doc = (globalThis as Any).document;
  const stub = doc.getElementById;
  const focused: string[] = [];
  doc.getElementById = (id: string) => ({ focus: () => focused.push(id) });
  try {
    const on = p.page.one('split-interest-yes')!.props as On;
    on.onChange!({});
    await settle(2);
    await p.save('split-interest');
    t.equal(p.sent[0].cooperativeYear.answer, 'yes');
    t.ok(p.page.one('dist-split-notice'), 'said that it is recorded');
    t.ok(p.page.byTest('split-toggle').length > 0, 'and the questions came');
    t.equal(
      focused[focused.length - 1],
      'dist-split-notice',
      'the keyboard is at what was recorded'
    );
  } finally {
    doc.getElementById = stub;
    p.page.unmount();
  }
  t.end();
});

test('265: what an answer reaches, and a refusal, in the page’s language', async (t) => {
  for (const lang of LANGS) {
    const w = (k: string, p: Record<string, string | number> = {}) =>
      translate(lang, k, p);
    const at = (state: 'posted' | 'named' | 'draft') => ({
      cooperativeSplitRequest: {
        memberAgreement: {
          changed: true,
          reaches: [{ fiscalYear: '2025', state, entry: 'JV-9' }],
        },
      },
    });
    const where = { year: '2025', entry: 'JV-9' };
    for (const state of ['posted', 'named'] as const)
      t.equal(
        savedWords(at(state), false, w),
        `${w('dist.q.recorded')} ${w('dist.q.reaches.posted', where)}`
      );
    t.equal(
      savedWords(at('draft'), true, w),
      `${w('dist.q.takenBack')} ${w('dist.q.reaches.draft', where)}`
    );
    t.equal(
      savedWords(
        { cooperativeSplitRequest: { x: { changed: false } } },
        false,
        w
      ),
      w('dist.q.same')
    );
    for (const [reason, key] of [
      ['DISTRIBUTION_POSTED', 'dist.q.closed.posted'],
      ['DISTRIBUTION_NAMED', 'dist.q.closed.named'],
    ])
      t.equal(
        coopRefusalWords(
          new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'English', {
            reason,
            fiscalYear: '2026',
            entry: 'JV-9',
          }),
          w,
          { day: String, num: String }
        ),
        `${w(key, { year: '2026', entry: 'JV-9' })} ${w(
          'coop.refusal.nothingSaved'
        )}`
      );
    const said = ANSWERS.map((a) =>
      answerWords(a, '2026', { t: w, money: String, day: String })
    );
    t.equal(new Set(said).size, ANSWERS.length);
    t.notOk(
      said.some((x) => /dist\.|\{|undefined/.test(x)),
      `${lang}: whole`
    );
  }
  const p = await open(
    asks({ open: ['tax'], tax: { amount: '0', moved: false } }),
    {
      fail: new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'In English.', {
        reason: 'SOMETHING_ELSE',
      }),
    }
  );
  for (const x of ['members', 'others', 'fund'])
    await p.type(`split-tax-${x}`, '0');
  await p.save('split-tax');
  t.equal(p.page.one('split-tax-error')?.props.lang, 'en');
  t.equal(p.value('split-tax-reason'), 'Theo kế toán', 'the reason is kept');
  p.page.unmount();
  t.end();
});

test('265: Month end says so for the year’s last month only', async (t) => {
  const CHECK = {
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    currency: 'VND',
    ready: true,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    distributionsNotPosting: [],
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: '2026-11-30', lastChange: null, periodLocked: false },
    yearEnd: null,
  };
  const see = async (
    period: string,
    row: Any,
    o: { lang?: Lang; type?: string } = {}
  ) => {
    useSession(o.lang ?? 'en');
    if (o.type) shared!.session.companyView!.organizationType = o.type as Any;
    const read: string[] = [];
    const page = await mountPage(path.join(pages, 'MonthEnd.vue'), {
      route: `/month-end?${period}`,
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/build': { checkBuild: async () => undefined },
        'lib/useApi': {
          api: {
            periodLock: async () => ({
              periodLock: {
                lockDate: '2026-11-30',
                lastChange: null,
                history: [],
              },
            }),
            view: async (_: string, name: string) => {
              read.push(name);
              return name === 'income-distribution'
                ? { incomeDistribution: row }
                : { periodClose: CHECK };
            },
          },
          token: () => 'synthetic-token',
          handleError: (e: unknown) => (e as Error).message,
        },
      },
    });
    await settle(8);
    const out = {
      line: flat(page.one('check-income-distribution')),
      ready: !!page.one('check-ready'),
      asked: read.includes('income-distribution'),
    };
    page.unmount();
    return out;
  };
  const DEC = 'from=2026-12-01&to=2026-12-31';
  for (const lang of LANGS) {
    const v = await see(DEC, year(), { lang });
    t.equal(
      v.line.replace(/^• /, '').replace(/^•/, ''),
      `${translate(lang, 'dist.monthEnd.needs', {
        year: '2026',
        count: 4,
      })} ${translate(lang, 'dist.monthEnd.link')}`,
      `${lang}: with the page’s count`
    );
    t.ok(v.ready, 'the month is still ready to close');
  }
  t.deepEqual(
    await see('from=2026-11-01&to=2026-11-30', year()),
    { line: '', ready: true, asked: false },
    'another month: not even read'
  );
  t.equal((await see(DEC, year({ questions: null }))).line, '', 'all answered');
  t.equal(
    (await see(DEC, year(), { type: 'Company' })).asked,
    false,
    'not a cooperative'
  );
  t.end();
});

test('265: the members register shows the same agreements', async (t) => {
  for (const lang of LANGS) {
    useSession(lang);
    const member = (party: string) => ({
      party,
      kind: 'official',
      kindLabel: 'Official member',
      since: '2025-01-01',
      holdsCapital: true,
      capitalNote: null,
      words: '',
      capital: '1000000.00',
      capitalPercent: '33.33%',
    });
    const page = await mountPage(path.join(pages, 'CoopMembers.vue'), {
      route: '/members',
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({
              coopMembers: {
                asOf: '2027-01-15',
                currency: 'VND',
                members: [...MEMBERS, 'C'].map(member),
                left: [],
                capitalContributed: '3000000.00',
                changes: [],
                accounts: { membersCapital: null, payableToMembers: null },
                notes: { preview: '', noMembers: null },
              },
              agreements: [
                {
                  party: MEMBERS[0],
                  began: '2025-01-01',
                  ended: null,
                  nothingIn: null,
                },
                {
                  party: MEMBERS[1],
                  began: '2026-01-01',
                  ended: '2026-12-31',
                  nothingIn: '2026',
                },
              ],
            }),
          },
          token: () => 'synthetic-token',
          handleError: (e: unknown) => String(e),
        },
      },
    });
    await settle(8);
    const w = (k: string, p: Record<string, string> = {}) =>
      translate(lang, k, p);
    t.deepEqual(
      page.byTest('coop-member-agreement').map(flat),
      [
        w('coop.members.agreement', {
          agreements: w('dist.outsideAgreement.from', { began: '2025-01-01' }),
        }),
        w('coop.members.agreement', {
          agreements: w('dist.outsideAgreement.nothing', { year: '2026' }),
        }),
      ],
      `${lang}: a year with nothing in writing isn’t shown as an agreement`
    );
    page.unmount();
  }
  t.end();
});

test('cleanup: the session and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
