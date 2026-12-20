/**
 * ui r188 (issue 111 P3, the page part of core2 r184), on synthetic data
 * only, with the API mocked: the interest cap on the 03/TNDN page.
 * 1. The words pinned to the core's (en), and its row ids.
 * 2. The question: the two lists in the address and back; a refusal at an
 *    account, by its list.
 * 3. The block in the session's words: the prompt, over the cap (a base of
 *    0 or below said first), within it; a row the page doesn't know.
 * 4. The page in en/vi/pl: the lists only for a company with related
 *    parties; ticking sends them; the block's rows, accounts and note; the
 *    view's English never shown; a refusal at its list, the last return
 *    kept; a list of one account says so.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
    if (!g.window)
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
const YEAR = String(new Date().getFullYear());
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'VND',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: `${YEAR}-01-01`,
      fiscalYearEnd: `${YEAR}-12-31`,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
/** Straight and curly apostrophes read the same. */
const plain = (s: string) => s.replace(/[’']/g, "'");

/* ------------------------------------------------------------------ */
/* 1. The core's words and rows                                        */
/* ------------------------------------------------------------------ */

test('ui r188 1: the block’s en words are the core’s (core2 r184), and its row ids', async (t) => {
  const core = await import('../../agent-tools/tools/interestCap');
  const c = await import('../src/lib/citReturn');
  const en = words('en');
  t.deepEqual(
    [
      en['citReturn.cap.title'],
      en['citReturn.cap.why'],
      en['citReturn.cap.help'],
      en['citReturn.cap.prompt'],
    ].map(plain),
    [
      core.INTEREST_CAP_TITLE,
      core.INTEREST_CAP_WHY,
      core.INTEREST_CAP_HELP,
      core.INTEREST_CAP_TICK,
    ].map(plain),
    'title, why, help and prompt as the core says them'
  );
  const source = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/interestCap.ts'),
    'utf8'
  );
  const rows = [...source.matchAll(/id: '(\w+)',\s*label: '([^']+)'/g)].map(
    (m) => [m[1], m[2]]
  );
  t.deepEqual(
    rows.map((r) => r[0]),
    [...c.INTEREST_CAP_ROWS],
    'the rows, in the core’s order'
  );
  for (const [id, label] of rows)
    t.equal(en[`citReturn.cap.row.${id}`], label, `row ${id}: the core’s en`);
  // The core's notes, with its money in {over}.
  const over = /By law, the \$\{money\(\s*over\s*\)\} (.+?)`/s.exec(source);
  t.equal(
    plain(en['citReturn.cap.over']),
    plain(`By law, the {over} ${over?.[1] ?? '(not found)'}`),
    'over the cap: the core’s sentence'
  );
  t.ok(
    plain(source).includes(plain(en['citReturn.cap.baseZero'])),
    'a base of 0 or below: the core’s sentence'
  );
  t.ok(
    plain(source).includes(plain(en['citReturn.cap.within'])),
    'within: the core’s sentence'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The question                                                      */
/* ------------------------------------------------------------------ */

test('ui r188 2: the interest accounts in the address and back; a refusal by its list', async (t) => {
  const c = await import('../src/lib/citReturn');
  const q = (i: Partial<import('../src/lib/citReturn').CitReturnInputs>) =>
    c.citReturnQuery({
      year: '2026',
      rate: '',
      nonDeductibleAccounts: [],
      priorYearInQ1: '',
      interestAccounts: [],
      interestIncomeAccounts: [],
      ...i,
    });
  t.deepEqual(
    q({
      interestAccounts: ['6351', ' 6352 ', '6351', ''],
      interestIncomeAccounts: ['5151'],
    }),
    {
      query: {
        year: '2026',
        interestAccounts: '6351,6352',
        interestIncomeAccounts: '5151',
      },
    },
    'each list once per account, comma-separated'
  );
  t.deepEqual(
    q({ interestIncomeAccounts: ['51,51'] }),
    { problems: { interestIncomeAccounts: 'citReturn.problem.accounts' } },
    'a comma in a code: said at its list'
  );
  t.deepEqual(
    q({ interestAccounts: ['x'.repeat(41)] }),
    { problems: { interestAccounts: 'citReturn.problem.accounts' } },
    'a code too long: said at its list'
  );
  const back = c.citReturnInputsOf({
    year: '2026',
    interestAccounts: '6351, 6352',
    interestIncomeAccounts: '5151',
  });
  t.deepEqual(
    [back.interestAccounts, back.interestIncomeAccounts],
    [['6351', '6352'], ['5151']],
    'the address back into the form'
  );
  const sent = {
    year: '2026',
    nonDeductibleAccounts: '811-01',
    interestAccounts: '6351,6422',
    interestIncomeAccounts: '711',
  };
  const at = (code: string, field: string) =>
    c.citReturnFieldProblem(
      new ApiError(code === 'NOT_FOUND' ? 404 : 400, code, '…', { field }),
      sent
    );
  t.deepEqual(
    [
      at('VALIDATION_ERROR', 'interestAccounts[1]'),
      at('NOT_FOUND', 'interestAccounts[0]'),
      at('VALIDATION_ERROR', 'interestIncomeAccounts[0]'),
      at('VALIDATION_ERROR', 'nonDeductibleAccounts[0]'),
      at('VALIDATION_ERROR', 'somethingElse[0]'),
    ],
    [
      {
        field: 'interestAccounts',
        key: 'citReturn.problem.notUnder635',
        code: '6422',
      },
      {
        field: 'interestAccounts',
        key: 'citReturn.problem.accountMissing',
        code: '6351',
      },
      {
        field: 'interestIncomeAccounts',
        key: 'citReturn.problem.notUnder515',
        code: '711',
      },
      {
        field: 'nonDeductibleAccounts',
        key: 'citReturn.problem.accountNotExpense',
        code: '811-01',
      },
      null,
    ],
    'each refusal at its own list, in its own words'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. The block's words                                                 */
/* ------------------------------------------------------------------ */

test('ui r188 3: the block: the prompt; over (a base of 0 said first); within; an unknown row keeps its label', async (t) => {
  const c = await import('../src/lib/citReturn');
  const s = await import('../gallery/sample/citReturn');
  t.deepEqual(
    c.interestCapView(s.INTEREST_CAP_PROMPT),
    {
      prompt: true,
      rows: [],
      over: null,
      baseNotPositive: false,
      exchangeEntries: 0,
      exchangeEntryNames: [],
    },
    'no account ticked: the prompt, no rows'
  );
  const over = c.interestCapView(s.INTEREST_CAP_OVER);
  t.deepEqual(
    over.rows.map((r) => [r.id, r.key, r.value]),
    // Task fx111: the left-out rows show only when there's a difference.
    s.INTEREST_CAP_OVER.rows!.map((r) => [
      r.id,
      `citReturn.cap.row.${r.id}`,
      r.value,
    ]),
    'every row by its id, with its figure'
  );
  t.deepEqual(
    [over.over, over.baseNotPositive],
    ['17100000.00', false],
    'over the cap, the base above 0'
  );
  const zero = c.interestCapView(s.INTEREST_CAP_BASE_ZERO);
  t.deepEqual(
    [zero.over, zero.baseNotPositive],
    ['200000000.00', true],
    'a base below 0: over, and said'
  );
  const atZero = c.interestCapView({
    ...s.INTEREST_CAP_OVER,
    rows: s.INTEREST_CAP_OVER.rows!.map((r) =>
      r.id === 'base' ? { ...r, value: '0.00' } : r
    ),
  });
  t.equal(atZero.baseNotPositive, true, 'a base of exactly 0: said');
  const within = c.interestCapView(s.INTEREST_CAP_WITHIN);
  t.deepEqual(
    [within.over, within.baseNotPositive],
    [null, false],
    'within: no excess'
  );
  const unknown = c.interestCapView({
    ...s.INTEREST_CAP_WITHIN,
    rows: [{ id: 'later', label: 'A later row', value: '1.00' }],
  });
  t.deepEqual(
    unknown.rows,
    [{ id: 'later', key: null, label: 'A later row', value: '1.00' }],
    'a row the page doesn’t know: the view’s label'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. The page                                                          */
/* ------------------------------------------------------------------ */

const EXPENSES = [
  { name: 'Chi phí', accountNumber: '6', level: 0, isGroup: true },
  {
    name: 'Chi phí tài chính',
    accountNumber: '635',
    level: 1,
    isGroup: true,
  },
  { name: 'Lãi vay', accountNumber: '6351', level: 2 },
  { name: 'Lỗ tỷ giá', accountNumber: '6352', level: 2 },
  { name: 'Chi phí bán hàng', accountNumber: '6421', level: 1 },
  { name: 'Chi phí khác', accountNumber: '811', level: 1 },
];
const INCOME = [
  { name: 'Doanh thu', accountNumber: '5', level: 0, isGroup: true },
  { name: 'Doanh thu bán hàng', accountNumber: '511', level: 1 },
  {
    name: 'Doanh thu hoạt động tài chính',
    accountNumber: '515',
    level: 1,
    isGroup: true,
  },
  { name: 'Lãi tiền gửi', accountNumber: '5151', level: 2 },
  { name: 'Lãi tỷ giá', accountNumber: '5152', level: 2 },
];
const LEAF_EXPENSES = [
  { name: 'Chi phí', accountNumber: '6', level: 0, isGroup: true },
  { name: 'Chi phí tài chính', accountNumber: '635', level: 1 },
  { name: 'Chi phí khác', accountNumber: '811', level: 1 },
];
const LEAF_INCOME = [
  { name: 'Doanh thu', accountNumber: '5', level: 0, isGroup: true },
  { name: 'Doanh thu hoạt động tài chính', accountNumber: '515', level: 1 },
];
const chartOf = (accounts: Any[]) => ({
  chart: { count: accounts.length, accounts },
  history: null,
});

function pageMocks(
  calls: Any[],
  answer: (q: Any) => Any,
  expenses: Any[] = EXPENSES,
  income: Any[] = INCOME
) {
  const api = {
    view: async (_tk: string, name: string, q: Any) => {
      calls.push([name, q]);
      if (name === 'accounts')
        return chartOf(q.rootType === 'Income' ? income : expenses);
      if (name === 'cit-return-choices')
        return { citReturnChoices: null, cooperativeRevenueMethodAttested: false };
      const out = answer(q);
      if (out instanceof Error) throw out;
      return { citReturn: out };
    },
  };
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
  };
}
const reads = (calls: Any[]) => calls.filter((c) => c[0] === 'cit-return');
const chartReads = (calls: Any[], root: string) =>
  calls.filter((c) => c[0] === 'accounts' && c[1].rootType === root);
const ticks = (page: { root: TestNode }, field: string) =>
  allNodes(page.root)
    .filter((n) => n.props['data-test'] === `cit-return-${field}`)
    .flatMap((f) =>
      allNodes(f).filter(
        (n) => n.props['data-test'] === 'cit-return-interest-account'
      )
    );
const box = (label: TestNode) =>
  allNodes(label).find((n) => n.tag === 'input')!;
/** Every word the view sends in English in the block, none on the page. */
const VIEW_ENGLISH = [
  'Interest cap (Decree',
  'Shown because a party',
  'Not for credit institutions',
  'Net profit from business',
  'Over the cap',
  'By law, the',
];

for (const lang of LANGS) {
  test(`ui r188 4a (${lang}): no related party, no lists or block; with one, the lists, the prompt, and a tick sent`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const s = await import('../gallery/sample/citReturn');
    const calls: Any[] = [];
    let withCap = false;
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: pageMocks(calls, (q: Any) =>
        withCap || q.interestAccounts
          ? {
              ...s.CIT_RETURN_PAYABLE,
              interestCap: q.interestAccounts
                ? s.INTEREST_CAP_OVER
                : s.INTEREST_CAP_PROMPT,
            }
          : s.CIT_RETURN_PAYABLE
      ),
    });
    try {
      await settle(8);
      t.notOk(page.one('cit-return-interestAccounts'), 'no 635 list');
      t.notOk(page.one('cit-return-interestIncomeAccounts'), 'no 515 list');
      t.notOk(page.one('cit-return-interest-cap'), 'no block');
      t.equal(chartReads(calls, 'Income').length, 0, 'income chart not read');
      page.unmount();
    } catch (e) {
      page.unmount();
      throw e;
    }

    withCap = true;
    calls.length = 0;
    const p2 = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: pageMocks(calls, (q: Any) =>
        withCap || q.interestAccounts
          ? {
              ...s.CIT_RETURN_PAYABLE,
              interestCap: q.interestAccounts
                ? s.INTEREST_CAP_OVER
                : s.INTEREST_CAP_PROMPT,
            }
          : s.CIT_RETURN_PAYABLE
      ),
    });
    try {
      await settle(10);
      const block = p2.one('cit-return-interest-cap');
      t.ok(block, 'the block');
      t.equal(
        flat(p2.one('cit-return-cap-prompt')),
        m['citReturn.cap.prompt'],
        'the prompt in the reader’s words'
      );
      t.ok(
        flat(block).includes(m['citReturn.cap.title']) &&
          flat(block).includes(m['citReturn.cap.why']) &&
          flat(block).includes(m['citReturn.cap.help']),
        'title, why, help'
      );
      t.notOk(p2.one('cit-return-cap-rows'), 'no rows yet');
      t.notOk(p2.one('cit-return-cap-note'), 'no note yet');
      t.equal(chartReads(calls, 'Income').length, 1, 'income chart read once');
      t.equal(
        flat(
          allNodes(p2.one('cit-return-interestAccounts')!).find(
            (n) => n.tag === 'legend'
          )
        ),
        m['citReturn.interest.interestAccounts'],
        'the 635 list, named'
      );
      t.deepEqual(
        ticks(p2, 'interestAccounts').map((n) => n.props['data-code']),
        ['635', '6351', '6352'],
        '635 and its sub-accounts only'
      );
      t.deepEqual(
        ticks(p2, 'interestIncomeAccounts').map((n) => n.props['data-code']),
        ['515', '5151', '5152'],
        '515 and its sub-accounts only'
      );
      t.ok(
        flat(p2.one('cit-return-interestIncomeAccounts')).includes(
          m['citReturn.interest.interestIncomeAccountsHelp']
        ),
        'the 515 list’s help'
      );
      t.notOk(p2.one('cit-return-interest-single'), 'sub-accounts: no line');
      const pick = (field: string, code: string) => {
        const l = ticks(p2, field).find((n) => n.props['data-code'] === code)!;
        for (const h of [box(l).props.onChange].flat())
          if (typeof h === 'function')
            (h as (e: unknown) => void)({ target: { checked: true } });
      };
      pick('interestAccounts', '6351');
      pick('interestIncomeAccounts', '5151');
      await settle(2);
      await p2.click('cit-return-show');
      await settle(10);
      t.deepEqual(
        reads(calls).at(-1)?.[1],
        {
          year: '2026',
          interestAccounts: '6351',
          interestIncomeAccounts: '5151',
        },
        'Show sends both lists'
      );
      t.ok(p2.one('cit-return-cap-rows'), 'the rows now');
      const text = flat(p2.root);
      for (const w of VIEW_ENGLISH)
        t.equal(
          text.includes(w),
          lang === 'en',
          `${lang}: the view’s “${w}” ${
            lang === 'en' ? 'is ours too' : 'not shown'
          }`
        );
    } finally {
      p2.unmount();
    }
    t.end();
  });

  test(`ui r188 4b (${lang}): the rows, their accounts, and the note: over, a base below 0, within`, async (t) => {
    const session = asOwner(lang);
    const m = words(lang);
    const s = await import('../gallery/sample/citReturn');
    const c = await import('../src/lib/citReturn');
    const { amt } = await import('../src/lib/format');
    for (const [cap, name] of [
      [s.INTEREST_CAP_OVER, 'over'],
      [s.INTEREST_CAP_BASE_ZERO, 'base below 0'],
      [s.INTEREST_CAP_WITHIN, 'within'],
      // Task fx111: Pacioli's own exchange differences left out.
      [s.INTEREST_CAP_FX, 'exchange left out'],
    ] as const) {
      const calls: Any[] = [];
      const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
        route:
          '/cit-return?year=2026&interestAccounts=6351&interestIncomeAccounts=5151',
        mocks: pageMocks(calls, () => ({
          ...s.CIT_RETURN_PAYABLE,
          interestCap: cap,
        })),
      });
      try {
        await settle(10);
        t.equal(session.lang, lang);
        t.deepEqual(
          reads(calls).map((c) => c[1]),
          [
            {
              year: '2026',
              interestAccounts: '6351',
              interestIncomeAccounts: '5151',
            },
          ],
          `${name}: one read, both lists from the address`
        );
        const rows = allNodes(page.one('cit-return-cap-rows')!).filter(
          (n) => n.tag === 'tr'
        );
        // Task fx111 (Product/UX S3-1): a breakdown follows its main row.
        t.deepEqual(
          rows.map((r) => r.props['data-row']),
          c.interestCapView(cap).rows.map((r) => r.id),
          `${name}: every row`
        );
        for (const r of rows) {
          const id = r.props['data-row'] as string;
          const given = cap.rows!.find((x) => x.id === id)!;
          const th = allNodes(r).find((n) => n.tag === 'th')!;
          t.ok(
            flat(th).startsWith(m[`citReturn.cap.row.${id}`]),
            `${name}: ${id} in the reader’s words`
          );
          t.equal(
            flat(allNodes(r).find((n) => n.props['data-test'] === 'value')),
            amt(given.value, 'VND').replace(/\s+/g, ' ').trim(),
            `${name}: ${id}’s figure`
          );
          const acc = allNodes(r).find(
            (n) => n.props['data-test'] === 'accounts'
          );
          t.equal(
            flat(acc),
            given.accounts?.length
              ? fillIn(m['citReturn.b4.accounts'], {
                  list: given.accounts.join(', '),
                })
              : '',
            `${name}: ${id}’s accounts`
          );
        }
        const none = page.one('cit-return-cap-income-none');
        t.equal(
          flat(none),
          cap === s.INTEREST_CAP_BASE_ZERO ? m['citReturn.cap.incomeNone'] : '',
          `${name}: “none ticked” only when no income account was read`
        );
        const note = flat(page.one('cit-return-cap-note'));
        const overWords = fillIn(m['citReturn.cap.over'], {
          over: amt(cap.over!, 'VND').replace(/\s+/g, ' '),
        });
        t.equal(
          note,
          cap === s.INTEREST_CAP_WITHIN
            ? m['citReturn.cap.within']
            : cap === s.INTEREST_CAP_BASE_ZERO
            ? `${m['citReturn.cap.baseZero']} ${overWords}`
            : overWords,
          `${name}: the note`
        );
        if (lang !== 'en' || cap !== s.INTEREST_CAP_WITHIN)
          t.notOk(note.includes(cap.note!), `${name}: not the view’s note`);
        // Task fx111: what was left out, counted in the reader's plural.
        const exchange = flat(page.one('cit-return-cap-exchange'));
        t.equal(
          exchange,
          cap === s.INTEREST_CAP_FX
            ? fillIn(
                m['citReturn.cap.exchangeLeftOut.few'] ??
                  m['citReturn.cap.exchangeLeftOut.other'],
                // Task pw1: each entry named (and linked: testUiPw1 2).
                { count: '2', list: 'JV-0012, JV-0031' }
              )
            : '',
          `${name}: the left-out note only when something was left out`
        );
        t.notOk(
          exchange.includes('Exchange differences Pacioli posted') &&
            lang !== 'en',
          `${name}: not the view’s English`
        );
        t.notOk(page.one('cit-return-cap-prompt'), `${name}: no prompt`);
        // The lists show from the address (and the answer).
        t.ok(page.one('cit-return-interestAccounts'), `${name}: 635 list`);
        const checked = (field: string) =>
          ticks(page, field)
            .filter((l) => box(l).props.checked)
            .map((l) => l.props['data-code']);
        t.deepEqual(
          [checked('interestAccounts'), checked('interestIncomeAccounts')],
          [['6351'], ['5151']],
          `${name}: the address’s accounts ticked`
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });

  test(`ui r188 4c (${lang}): a refusal at its list, the last return kept; one account says so; the lists from the address alone`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const s = await import('../gallery/sample/citReturn');
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026&interestAccounts=635',
      mocks: pageMocks(
        calls,
        (q: Any) =>
          q.interestIncomeAccounts === '511'
            ? new ApiError(400, 'VALIDATION_ERROR', '…', {
                field: 'interestIncomeAccounts[0]',
              })
            : { ...s.CIT_RETURN_PAYABLE, interestCap: s.INTEREST_CAP_OVER },
        LEAF_EXPENSES
      ),
    });
    try {
      await settle(10);
      t.equal(
        flat(page.one('cit-return-interest-single')),
        fillIn(m['citReturn.interest.singleInterestAccounts'], {
          code: '635',
        }),
        '635 alone: all of it counts, said'
      );
      t.ok(page.one('cit-return-interest-cap'), 'the block');
      await page.push(
        '/cit-return?year=2026&interestAccounts=635&interestIncomeAccounts=511'
      );
      await settle(10);
      const problem = page.one('cit-return-interest-problem');
      t.equal(
        flat(problem),
        fillIn(m['citReturn.problem.notUnder515'], { code: '511' }),
        '511 isn’t under 515: said at its list'
      );
      t.equal(
        problem?.props['data-field'],
        'interestIncomeAccounts',
        'at the 515 list'
      );
      t.ok(page.one('cit-return-interest-cap'), 'the last block kept');
      t.ok(
        flat(page.one('cit-return-interest-other')).includes('511'),
        '511, not in the list, named'
      );
    } finally {
      page.unmount();
    }

    // A company whose answer has no block, but an address that names
    // interest accounts: the lists show (the owner can untick them).
    const c2: Any[] = [];
    const p2 = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026&interestIncomeAccounts=5151',
      mocks: pageMocks(c2, () => s.CIT_RETURN_PAYABLE, EXPENSES, LEAF_INCOME),
    });
    try {
      await settle(10);
      t.ok(p2.one('cit-return-interestIncomeAccounts'), 'the lists show');
      t.deepEqual(
        p2.byTest('cit-return-interest-single').map(flat),
        [
          fillIn(m['citReturn.interest.singleInterestIncomeAccounts'], {
            code: '515',
          }),
        ],
        '515 alone: its own line (and none under 635, which has sub-accounts)'
      );
      t.notOk(p2.one('cit-return-interest-cap'), 'no block without one');
    } finally {
      p2.unmount();
    }
    t.end();
  });
}

for (const lang of LANGS)
  test(`ui r188 4d (${lang}): a chart with no 635 or 515 says what that means, per list (Product/UX noAccount S4)`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const s = await import('../gallery/sample/citReturn');
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026',
      mocks: pageMocks(
        calls,
        () => ({ ...s.CIT_RETURN_PAYABLE, interestCap: s.INTEREST_CAP_PROMPT }),
        [{ name: 'Chi phí khác', accountNumber: '811', level: 0 }],
        [{ name: 'Doanh thu bán hàng', accountNumber: '511', level: 0 }]
      ),
    });
    try {
      await settle(10);
      t.deepEqual(
        page.byTest('cit-return-interest-none').map(flat),
        [
          m['citReturn.interest.noAccountInterestAccounts'],
          m['citReturn.interest.noAccountInterestIncomeAccounts'],
        ],
        'each list says what having none means'
      );
      t.equal(page.byTest('cit-return-interest-account').length, 0);
    } finally {
      page.unmount();
    }
    t.end();
  });

test('ui r188 4e: one account points the owner to the accountant, never to the agent (Product/UX r188 S2)', (t) => {
  // On the default chart the agent can't split 635 or 515 once they hold
  // entries, so the line asks the accountant for the interest alone.
  for (const lang of LANGS) {
    const m = words(lang);
    for (const k of [
      'citReturn.interest.singleInterestAccounts',
      'citReturn.interest.singleInterestIncomeAccounts',
    ]) {
      t.ok(m[k].includes('{code}'), `${lang} ${k}: names the account`);
      t.notOk(/agent/i.test(m[k]), `${lang} ${k}: not the agent`);
    }
  }
  const en = words('en');
  t.equal(
    en['citReturn.interest.singleInterestAccounts'],
    // Task fx111: Pacioli now leaves out its own exchange differences; the
    // accountant is asked only about what's entered by hand.
    '{code} has no sub-accounts. Pacioli leaves out the exchange losses it posted itself, on payments, transfers and revaluations. Everything else on it counts, exchange losses entered by hand too: if some of that isn’t loan interest, ask your accountant for the loan interest alone.'
  );
  t.equal(
    en['citReturn.interest.singleInterestIncomeAccounts'],
    '{code} has no sub-accounts. Pacioli leaves out the exchange gains it posted itself, on payments, transfers and revaluations. Everything else on it counts, dividends and exchange gains entered by hand too: if some of that isn’t interest, ask your accountant for the interest alone.'
  );
  t.end();
});

for (const lang of LANGS)
  test(`ui r188 4f (${lang}): a code the list doesn't hold is left out on the page, and the return shows again (Product/UX r188 S3)`, async (t) => {
    asOwner(lang);
    const m = words(lang);
    const s = await import('../gallery/sample/citReturn');
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route:
        '/cit-return?year=2026&interestAccounts=6422&interestIncomeAccounts=515',
      mocks: pageMocks(
        calls,
        (q: Any) =>
          String(q.interestAccounts ?? '').includes('6422')
            ? new ApiError(400, 'VALIDATION_ERROR', '…', {
                field: 'interestAccounts[0]',
              })
            : { ...s.CIT_RETURN_PAYABLE, interestCap: s.INTEREST_CAP_PROMPT },
        LEAF_EXPENSES,
        LEAF_INCOME
      ),
    });
    try {
      await settle(10);
      t.ok(page.one('cit-return-interest-problem'), '6422 refused at its list');
      t.equal(
        flat(page.one('cit-return-leave-out')),
        fillIn(m['citReturn.leaveOut'], { list: '6422' }),
        'the button names the code'
      );
      await page.click('cit-return-leave-out');
      await settle(10);
      t.deepEqual(
        reads(calls).at(-1)?.[1],
        { year: '2026', interestIncomeAccounts: '515' },
        '6422 dropped, 515 kept, the return read again'
      );
      t.notOk(page.one('cit-return-interest-problem'), 'no refusal now');
      t.notOk(page.one('cit-return-interest-other'), 'nothing else named');
      t.notOk(page.one('cit-return-leave-out'), 'no button');
    } finally {
      page.unmount();
    }

    // B4's list: the same way out.
    const c2: Any[] = [];
    const p2 = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2026&nonDeductibleAccounts=811,999',
      mocks: pageMocks(c2, () => s.CIT_RETURN_PAYABLE, LEAF_EXPENSES),
    });
    try {
      await settle(10);
      t.equal(
        flat(p2.one('cit-return-leave-out')),
        fillIn(m['citReturn.leaveOut'], { list: '999' })
      );
      await p2.click('cit-return-leave-out');
      await settle(10);
      t.deepEqual(
        reads(c2).at(-1)?.[1],
        { year: '2026', nonDeductibleAccounts: '811' },
        'B4: 999 dropped, 811 kept'
      );
      t.notOk(p2.one('cit-return-leave-out'), 'B4: no button');
    } finally {
      p2.unmount();
    }
    t.end();
  });

for (const lang of LANGS)
  test(`ui r188 4g (${lang}): after "Leave out", focus goes to the next one, else the cleaned list's first checkbox (Product/UX v111 S3)`, async (t) => {
    asOwner(lang);
    const s = await import('../gallery/sample/citReturn');
    // No DOM in Node: the stub document says which element is asked for
    // and records the focus.
    const doc = (globalThis as Any).document;
    const was = { q: doc.querySelector, a: doc.activeElement };
    const focused: string[] = [];
    let another = false;
    let active: unknown = undefined;
    doc.querySelector = (sel: string) => {
      if (sel === '[data-test=cit-return-leave-out]' && !another) return null;
      return {
        focus: () => {
          focused.push(sel);
        },
      };
    };
    Object.defineProperty(doc, 'activeElement', {
      configurable: true,
      get: () => active,
    });
    const at = async (route: string, list: string) => {
      const calls: Any[] = [];
      const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
        route,
        mocks: pageMocks(
          calls,
          () => ({
            ...s.CIT_RETURN_PAYABLE,
            interestCap: s.INTEREST_CAP_PROMPT,
          }),
          LEAF_EXPENSES,
          LEAF_INCOME
        ),
      });
      try {
        await settle(10);
        focused.length = 0;
        const b = page
          .byTest('cit-return-leave-out')
          .find((n) => flat(n).includes(list))!;
        for (const h of [b.props.onClick].flat())
          if (typeof h === 'function') (h as (e: unknown) => void)({});
        await settle(10);
        return [...focused];
      } finally {
        page.unmount();
      }
    };
    try {
      t.deepEqual(
        await at(
          '/cit-return?year=2026&interestAccounts=635,6422&interestIncomeAccounts=515',
          '6422'
        ),
        ['[data-test=cit-return-interestAccounts] input[type=checkbox]'],
        '635’s list: its first checkbox'
      );
      t.deepEqual(
        await at('/cit-return?year=2026&nonDeductibleAccounts=811,999', '999'),
        ['[data-test=cit-return-accounts] input[type=checkbox]'],
        'B4’s list: its first checkbox'
      );
      another = true;
      t.deepEqual(
        await at(
          '/cit-return?year=2026&interestAccounts=6422&interestIncomeAccounts=5113',
          '6422'
        ),
        ['[data-test=cit-return-leave-out]'],
        'another “Leave out” still there: that one'
      );
      another = false;
      active = { tagName: 'INPUT' };
      t.deepEqual(
        await at('/cit-return?year=2026&nonDeductibleAccounts=811,999', '999'),
        [],
        'focus already on a field (Show refused one): left there'
      );
    } finally {
      doc.querySelector = was.q;
      Object.defineProperty(doc, 'activeElement', {
        configurable: true,
        writable: true,
        value: was.a,
      });
      if (was.a === undefined) delete doc.activeElement;
    }
    t.end();
  });

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
