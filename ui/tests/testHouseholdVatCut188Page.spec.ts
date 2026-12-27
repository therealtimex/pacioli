/**
 * issue 188 (task vn12): the Household page's side of the temporary VAT
 * cut, on synthetic samples only (shared rule 9), the server mocked: the
 * tax card's full VAT, cut and what is left; the owner's form (one period,
 * its revenue and rates beside each amount, one POST, someone else's save
 * in between); the page's one open form; Form 01 on the return; the words.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { amt, day } from '../src/lib/format';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import { RETURNS_NEXT } from '../gallery/sample/householdReturns';
import {
  TAX_CARD_2027,
  TAX_CARD_CROSSING,
  TAX_CARD_OWN,
  TAX_CARD_CUT_RETURNED,
  TAX_CARD_VAT_CUT,
  TAX_CARD_VAT_CUT_DROPPED,
  TAX_CARD_VAT_CUT_NONE,
  VAT_CUT_ENTRY,
  VAT_CUT_ENTRY_LATE,
  VAT_CUT_ENTRY_MONTHS,
  VAT_CUT_ENTRY_SAVED,
  VAT_CUT_ENTRY_YEAR,
} from '../gallery/sample/householdTax';
import { vatCutOn, vatCutRows } from '../src/lib/householdTax';
import { forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const CARD = path.join(src, 'components/HouseholdTaxCard.vue');
const FORM = path.join(src, 'components/HouseholdVatCutForm.vue');
const RETURNS = path.join(src, 'components/HouseholdReturnsCard.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
function ses() {
  if (!shared) {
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
  }
  return shared;
}
function asOwner(lang: Lang = 'en') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-hkd',
      name: 'Tạp Hóa Mẫu (sample)',
      currency: 'VND',
    },
    companyView: {
      companyName: 'Tạp Hóa Mẫu',
      currency: 'VND',
      country: 'Vietnam',
      organizationType: 'household',
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const fill = (s: string, v: Record<string, string>) =>
  Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(x), s);
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const money = (v: string) => amt(v, 'VND');
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let posts: Any[] = [];
let answers: (() => unknown)[] = [];
function mocks(view: () => unknown = () => ({})) {
  const api = {
    view: async () => view(),
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      const a = answers.shift();
      return a
        ? a()
        : { householdVatCutRequest: { period: '2026-Q4', changed: true } };
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}

function typeInto(n: TestNode | undefined, value: string) {
  for (const key of ['onInput', 'onUpdate:modelValue']) {
    const h = n?.props[key];
    for (const f of Array.isArray(h) ? h : [h])
      if (typeof f === 'function')
        (f as (x: unknown) => unknown)(
          key === 'onInput' ? { target: { value } } : value
        );
  }
}
function choose(n: TestNode | undefined, value: string) {
  const h = n?.props.onChange;
  if (typeof h !== 'function') throw new Error('no change handler');
  (h as (e: unknown) => void)({ target: { value } });
}

async function card(c: Any, canEdit = true, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(CARD, {
    props: { card: c, status: 'revenuePercent', canEdit },
    mocks: mocks(),
  });
}

test('issue 188 1: the card: the full VAT, the cut, what is left; the summary is what is left', async (t) => {
  const c = await card(TAX_CARD_VAT_CUT);
  t.ok(
    c.text('household-tax-summary').includes(money('790000.00')) &&
      !c.text('household-tax-summary').includes(money('950000.00')),
    'to pay: the VAT after the cut'
  );
  t.deepEqual(
    c.byTest('household-tax-vat').map((n) => flat(n)),
    [money('500000.00'), money('450000.00')],
    'each group at the rate it names'
  );
  t.ok(
    c.text('household-tax-total').includes(money('950000.00')),
    'the total: those added up'
  );
  t.ok(
    c.text('household-tax-vat-cut').includes(money('-160000.00')),
    'less the cut'
  );
  t.ok(
    c.text('household-tax-vat-cut-net').includes(money('790000.00')),
    'what is left'
  );
  t.deepEqual(
    c.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['vatCutEntered', 'chosenSpread'],
    'the note says whose figure it is'
  );
  t.equal(
    c.text('household-vat-cut-open'),
    en()['householdTax.cut.change'],
    'the owner changes it'
  );
  c.unmount();

  const d = await card(TAX_CARD_VAT_CUT_DROPPED);
  t.ok(
    /is 100,000 higher/.test(d.text('household-tax-cut-dropped')),
    'the books changed: how much it went up, as attention'
  );
  t.ok(
    d.before('household-tax-cut-dropped', 'household-tax-table'),
    'above the figures'
  );
  t.equal(
    d.byTest('household-vat-cut-open').length,
    1,
    'one button to change it'
  );
  t.ok(
    d.before('household-vat-cut-open', 'household-tax-table'),
    'in the notice, not below the notes (Product/UX 188a S3-1)'
  );
  t.notOk(d.one('household-tax-vat-cut'), 'no cut counted: no rows for it');
  d.unmount();

  const v = await card(TAX_CARD_VAT_CUT, false);
  t.ok(v.one('household-tax-vat-cut'), 'others see the figures');
  t.notOk(v.one('household-vat-cut-open'), 'and no button');
  v.unmount();
  const vd = await card(TAX_CARD_VAT_CUT_DROPPED, false);
  t.ok(vd.one('household-tax-cut-dropped'), 'others read the notice');
  t.notOk(vd.one('household-vat-cut-open'), 'without its button');
  vd.unmount();
  for (const [name, x] of [
    ['a server without the entry', TAX_CARD_OWN],
    ['2027', TAX_CARD_2027],
  ] as const) {
    const n = await card(x);
    t.notOk(n.one('household-vat-cut-open'), `${name}: nothing to enter`);
    n.unmount();
  }
  t.end();
});

async function form(entry: Any, lang: Lang = 'en') {
  asOwner(lang);
  posts = [];
  answers = [];
  const said: string[] = [];
  const f = await mountPage(FORM, {
    props: {
      entry,
      onSaved: (changed: boolean) => said.push(`saved:${String(changed)}`),
      onCancel: () => said.push('cancel'),
    },
    mocks: mocks(),
  });
  const submit = async () => {
    await (
      f.one('household-vat-cut-form')!.props.onSubmit as (e: unknown) => unknown
    )({ preventDefault() {} });
    for (let i = 0; i < 6; i++) await settle(2);
  };
  const amounts = () => f.byTest('household-vat-cut-amount');
  const because = async () => {
    typeInto(f.where('id', 'household-vat-cut-reason')[0], 'theo hóa đơn');
    await settle();
  };
  return { f, said, submit, amounts, because };
}

test('issue 188 2: the form: the books’ revenue and both rates, the cut live, one POST', async (t) => {
  const { f, said, submit, amounts, because } = await form(VAT_CUT_ENTRY);
  t.ok(
    /doesn’t check which sales can have it/.test(
      f.text('household-vat-cut-intro')
    ),
    'it never says a sale can have the cut'
  );
  t.ok(
    flat(f.byTest('household-vat-cut-row')[1]).includes(
      fill(en()['householdTax.cut.row'], {
        amount: money('15000000.00'),
        full: '3',
        after: '2.4',
      })
    ),
    'the revenue in the books and both rates'
  );
  t.deepEqual(
    amounts().map((a) => a.props.value),
    ['', ''],
    'nothing is filled in for the owner'
  );
  t.notOk(f.one('household-vat-cut-late'), 'not late');
  await submit();
  t.equal(posts.length, 0, 'no reason: nothing sent');
  typeInto(amounts()[1], '10.5x');
  await because();
  await submit();
  t.deepEqual(
    [posts.length, amounts()[1].props['aria-invalid']],
    [0, 'true'],
    'not an amount: nothing sent, the field marked'
  );
  t.deepEqual(
    f.byTest('household-vat-cut-wrong').map((n) => flat(n)),
    [en()['householdTax.amountBad']],
    'and said under it'
  );
  (f.byTest('household-vat-cut-all')[0].props.onClick as () => void)();
  typeInto(amounts()[1], '10.000.000');
  await settle();
  t.equal(amounts()[0].props.value, '50,000,000', '“All of it”');
  t.ok(
    f.text('household-vat-cut-off').includes(money('160000')),
    '50 m × 0.2 % + 10 m × 0.6 %'
  );
  await submit();
  t.deepEqual(
    posts,
    [
      {
        householdVatCut: {
          period: '2026-Q4',
          seen: null,
          lines: [
            { sectorGroup: 'goods', revenue: '50000000' },
            { sectorGroup: 'production', revenue: '10000000' },
          ],
        },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'theo hóa đơn',
      },
    ],
    'one POST'
  );
  t.deepEqual(said, ['saved:true'], 'saved');
  f.unmount();
  t.end();
});

test('issue 188 3: an amount entered before, late, taken back; someone else’s save in between', async (t) => {
  const { f, said, submit, amounts, because } = await form(VAT_CUT_ENTRY_LATE);

  t.equal(
    f.text('household-vat-cut-late'),
    fill(en()['householdTax.cut.late'], {
      period: 'Q4 2026',
      date: day('2027-01-31'),
    }),
    'late: an adjusted return, the invoices first'
  );
  t.deepEqual(
    amounts().map((a) => a.props.value),
    ['50,000,000', '10,000,000'],
    'what was entered'
  );
  t.ok(/Chủ hộ/.test(f.text('household-vat-cut-by')), 'and by whom');
  for (const a of amounts()) typeInto(a, '');
  await because();
  answers = [
    () => {
      throw new ApiError(409, 'CONFLICT', 'entered meanwhile by Bà Thử: 1', {
        reason: 'VAT_CUT_ENTERED_MEANWHILE',
        entered: { name: '0009' },
        words: { en: 'en', vi: 'Bà Thử đã nhập: 1', pl: 'pl' },
      });
    },
    () => ({ householdVatCutRequest: { period: '2026-Q4', changed: false } }),
  ];
  await submit();
  t.equal(
    f.text('household-vat-cut-error'),
    'en',
    'the refusal in the reader’s language, without its code'
  );
  t.deepEqual(said, [], 'not saved, the form stays');
  await submit();
  t.deepEqual(
    posts.map((p) => [p.householdVatCut.seen, p.householdVatCut.lines]),
    [
      ['0007', []],
      ['0009', []],
    ],
    'the next save names the one it was shown; empty takes it back'
  );
  t.deepEqual(said, ['saved:false'], 'nothing changed: said so');
  f.unmount();
  t.end();
});

test('issue 188 4: a household that files by month: one month at a time', async (t) => {
  const { f, submit, amounts, because } = await form(VAT_CUT_ENTRY_MONTHS);
  t.equal(f.one('household-vat-cut-period')?.props.value, '2026-10', 'October');
  typeInto(amounts()[0], '5');
  await settle();
  t.notOk(f.one('household-vat-cut-others'), 'nothing typed elsewhere');
  choose(f.one('household-vat-cut-period')!, '2026-11');
  await settle();
  t.equal(amounts()[0].props.value, '', 'November starts empty');
  typeInto(amounts()[0], '7000000');
  choose(f.one('household-vat-cut-period')!, '2026-10');
  await settle();
  t.equal(amounts()[0].props.value, '5', 'October keeps what was typed');
  choose(f.one('household-vat-cut-period')!, '2026-11');
  await settle();
  t.equal(amounts()[0].props.value, '7000000', 'and so does November');
  t.equal(
    f.text('household-vat-cut-others'),
    fill(en()['householdTax.cut.others'], {
      period: '11/2026',
      others: '10/2026',
    }),
    'Save is for November only, and that is said'
  );
  await because();
  await submit();
  t.deepEqual(
    [posts[0].householdVatCut.period, posts[0].householdVatCut.lines.length],
    ['2026-11', 1],
    'that month only'
  );
  f.unmount();
  const one = await form(VAT_CUT_ENTRY_SAVED);
  t.notOk(one.f.one('household-vat-cut-period'), 'a quarter: no select');
  one.f.unmount();
  t.end();
});

test('issue 188 5: the page: one open form; saved, read again and said', async (t) => {
  asOwner();
  posts = [];
  answers = [];
  let reads = 0;
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31',
    mocks: mocks(() => {
      reads++;
      return {
        household: {
          ...HOUSEHOLD_S2A,
          taxCard: posts.length ? TAX_CARD_VAT_CUT : TAX_CARD_VAT_CUT_NONE,
        },
      };
    }),
  });
  await page.click('household-tax-open');
  t.ok(page.one('household-tax-setup-form'), 'the groups form');
  t.notOk(page.one('household-vat-cut-open'), 'no second opener beside it');
  await page.click('household-tax-cancel');
  await page.click('household-vat-cut-open');
  t.ok(page.one('household-vat-cut-form'), 'the cut’s form');
  t.notOk(page.one('household-tax-setup-form'), 'the groups form closed');
  (page.byTest('household-vat-cut-all')[0].props.onClick as () => void)();
  typeInto(page.where('id', 'household-vat-cut-reason')[0], 'theo hóa đơn');
  await settle();
  await (
    page.one('household-vat-cut-form')!.props.onSubmit as (
      e: unknown
    ) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 10; i++) await settle(2);
  t.equal(reads, 2, 'read again');
  t.equal(
    page.text('household-tax-saved'),
    en()['householdTax.cut.saved'],
    'said'
  );
  t.notOk(page.one('household-vat-cut-form'), 'the form closed');
  t.ok(page.one('household-tax-vat-cut'), 'the cut in the figures');
  page.unmount();
  t.end();
});

test('Product/UX 188a S2-1: from Q3, the page takes Q1’s amount, from before the household was subject to VAT', async (t) => {
  asOwner();
  posts = [];
  answers = [];
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-07-01&to=2026-09-30&quarter=2026-Q3',
    mocks: mocks(() => ({
      household: {
        ...HOUSEHOLD_S2A,
        taxCard: { ...TAX_CARD_CROSSING, vatCut: VAT_CUT_ENTRY_YEAR },
      },
    })),
  });
  await page.click('household-vat-cut-open');
  const select = page.one('household-vat-cut-period')!;
  t.deepEqual(
    select.children.filter((c) => c.tag === 'option').map((c) => flat(c)),
    ['Q1 2026', 'Q2 2026', 'Q3 2026'],
    'every period this VAT covers'
  );
  t.equal(select.props.value, '2026-Q1', 'on the first with nothing entered');
  t.equal(
    page.text('household-vat-cut-before'),
    fill(en()['householdTax.cut.before'], { period: 'Q1 2026' }),
    'whether those sales can have it: the accountant'
  );
  choose(select, '2026-Q3');
  await settle();
  t.notOk(page.one('household-vat-cut-before'), 'Q3: not said');
  choose(page.one('household-vat-cut-period')!, '2026-Q1');
  await settle();
  typeInto(page.byTest('household-vat-cut-amount')[0], '20.000.000');
  typeInto(page.where('id', 'household-vat-cut-reason')[0], 'theo hóa đơn');
  await settle();
  await (
    page.one('household-vat-cut-form')!.props.onSubmit as (
      e: unknown
    ) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 10; i++) await settle(2);
  t.deepEqual(
    posts.map((x) => [x.householdVatCut.period, x.householdVatCut.lines]),
    [['2026-Q1', [{ sectorGroup: 'goods', revenue: '20000000' }]]],
    'Q1’s amount sent'
  );
  page.unmount();
  t.end();
});

test('Product/UX 188a S3-2: the amount the server refused is marked, its sentence under it; a dropped period opens first', async (t) => {
  const { f, submit, amounts, because } = await form(VAT_CUT_ENTRY);
  typeInto(amounts()[0], '900000000');
  typeInto(amounts()[1], '1');
  await because();
  const say = (en: string) => ({ en, vi: en, pl: en });
  answers = [
    () => {
      throw new ApiError(400, 'VALIDATION_ERROR', 'x', {
        reason: 'VAT_CUT_OVER_REVENUE',
        sectorGroup: 'goods',
        words: say('900 is more than 50'),
      });
    },
  ];
  await submit();
  t.deepEqual(
    amounts().map((a) => a.props['aria-invalid']),
    ['true', undefined],
    'that one only'
  );
  t.ok(
    flat(f.byTest('household-vat-cut-row')[0]).includes('900 is more than 50'),
    'the sentence in its row'
  );
  t.notOk(f.one('household-vat-cut-error'), 'not again at the bottom');
  typeInto(amounts()[0], '50000000');
  await settle();
  t.equal(
    amounts()[0].props['aria-invalid'],
    undefined,
    'typed again: cleared'
  );
  f.unmount();
  asOwner();
  const g = await mountPage(FORM, {
    props: { entry: VAT_CUT_ENTRY_YEAR, start: '2026-Q2' },
    mocks: mocks(),
  });
  t.equal(g.one('household-vat-cut-period')?.props.value, '2026-Q2', 'start');
  g.unmount();
  // Verifier v9: from the card, though Q1 and Q3 have nothing entered.
  const drop = TAX_CARD_VAT_CUT_DROPPED as Any;
  const c = await mountPage(CARD, {
    props: {
      card: {
        ...drop,
        vatCut: VAT_CUT_ENTRY_YEAR,
        tax: {
          ...drop.tax,
          vatCut: {
            ...drop.tax.vatCut,
            dropped: [{ ...drop.tax.vatCut.dropped[0], period: '2026-Q2' }],
          },
        },
      },
      status: 'revenuePercent',
      canEdit: true,
      cutOpen: true,
    },
    mocks: mocks(),
  });
  t.equal(
    c.one('household-vat-cut-period')?.props.value,
    '2026-Q2',
    'the card opens the form on the dropped period'
  );
  c.unmount();
  t.end();
});

test('issue 188 6: the return: Form 01 as a preview, [14]’s reading, the dropped entry', async (t) => {
  asOwner();
  const opened = RETURNS_NEXT.opened as Any;
  const toCut: string[] = [];
  const w3 = (x: string) => ({ en: x, vi: x, pl: x });
  const mount = (vatCut: Any, notes: Any[]) =>
    mountPage(RETURNS, {
      route: '/household',
      props: {
        card: { ...RETURNS_NEXT, opened: { ...opened, vatCut, notes } },
        canEdit: true,
        onVatCut: (q: string) => toCut.push(q),
      },
      mocks: mocks(),
    });
  const c = await mount(
    {
      full: '950000.00',
      cut: '160000.00',
      net: '790000.00',
      periods: ['2026-Q4'],
      rows: [
        {
          group: 'goods',
          words: w3('Goods'),
          revenue: '50000000.00',
          percent: '1',
          percentAfter: '0.8',
          cut: '100000.00',
        },
      ],
      totals: { revenue: '50000000.00', cut: '100000.00' },
    },
    [
      { key: 'vatCutColumn', words: w3('the reading of [14]') },
      { key: 'vatCutEntered', words: w3('the owner entered it') },
      { key: 'vatCutDropped', words: w3('went up by 1') },
    ]
  );
  const block = c.text('household-returns-vat-cut');
  t.ok(
    /preview, not a filing/.test(block) && /list each one yourself/.test(block),
    'a preview, and each product or service to list'
  );
  t.ok(
    ['50000000.00', '100000.00'].every((x) =>
      c.text('household-returns-vat-cut-row').includes(money(x))
    ) && /1%.*0\.8%/.test(c.text('household-returns-vat-cut-row')),
    '(3) to (6)'
  );
  t.equal(
    c.text('household-returns-cut-dropped'),
    'went up by 1',
    'dropped: attention'
  );
  await c.click('household-returns-to-cut');
  t.deepEqual(
    toCut,
    ['2026-Q4'],
    'and the way to the tax card, on its quarter'
  );
  t.deepEqual(
    c.byTest('household-returns-note').map((n) => n.props['data-key']),
    ['vatCutColumn', 'vatCutEntered'],
    'the other notes under the table, once'
  );
  c.unmount();
  const none = await mount(null, []);
  t.notOk(none.one('household-returns-vat-cut'), 'nothing entered: no form');
  none.unmount();
  t.end();
});

test('issue 188 7: pure: the cut on an amount; the rows; the words in each language', (t) => {
  t.deepEqual(
    [
      vatCutOn(100_000_000n, '1'),
      vatCutOn(100_000_000n, '3'),
      vatCutOn(333n, '5'),
      vatCutOn(0n, '5'),
    ],
    [200_000n, 600_000n, 3n, 0n],
    '20 % of the rate, whole đồng'
  );
  t.deepEqual(
    vatCutRows({
      vatCut: {
        ...TAX_CARD_VAT_CUT.tax!.vatCut!,
        full: '-11000000.00',
        cut: '-2000000.00',
        net: '-9000000.00',
      },
    }),
    { full: '-11000000.00', off: '2000000.00', net: '-9000000.00' },
    'what comes back: the same rows'
  );
  for (const l of ['en', 'vi', 'pl'] as const)
    t.ok(
      Object.keys(en())
        .filter((k) => /^householdTax\.cut\.|^householdReturns\.cut/.test(k))
        .every((k) => !!words(l)[k]),
      `${l}: every word`
    );
  t.end();
});

test('issue 188: goods sold with the cut that came back', async (t) => {
  const c = await card(TAX_CARD_CUT_RETURNED);
  const x = TAX_CARD_CUT_RETURNED.tax!;
  t.ok(
    c.text('household-tax-vat-stays').includes(`+${money('200000.00')}`),
    'a row for what stays, with its plus sign'
  );
  t.ok(
    c.text('household-tax-vat-cut-net').includes(money(x.totals.vat)),
    'and the VAT with it'
  );
  t.deepEqual(
    vatCutRows(x),
    { full: x.cutReturned!.full, stays: '200000.00', net: x.totals.vat },
    'no row for a cut in 2027'
  );
  const both = vatCutRows({
    vatCut: {
      ...TAX_CARD_VAT_CUT.tax!.vatCut!,
      full: '5000000.00',
      cut: '600000.00',
      net: '4600000.00',
    },
    cutReturned: { full: '5000000.00', amount: '200000.00', net: '4600000.00' },
  });
  t.deepEqual(
    both,
    {
      full: '5000000.00',
      off: '-600000.00',
      stays: '200000.00',
      net: '4600000.00',
    },
    'in 2026 both: 5 − 0.6 + 0.2'
  );
  t.end();
});

test('issue 188: teardown', (t) => {
  // A later spec's nav reads the country and type (testNavSections gave
  // Sales the Vietnam-only /einvoices on dtf): leave the session as found.
  const s = ses();
  s.signOut();
  Object.assign(s.session, { company: null, companyView: null, lang: 'en' });
  t.equal(s.session.companyView, null, 'no company view left behind');
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
