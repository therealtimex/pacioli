/**
 * issue 134 (task hh2): the Household page's tax card and the owner's
 * sector-group form, on synthetic samples only (ui/gallery/sample/
 * householdTax.ts; shared rule 9), the server mocked:
 * - the card: heading with its quarter, the summary line, the attention
 *   notice (two cases, by sign-in), the table (the VAT span in the
 *   crossing quarter, an incomplete total said), the notes, the reading
 *   last; the one-line states; VAT only under taxable income; a 2027
 *   quarter refused;
 * - the form: rows named by their line, the allowance only with two PIT
 *   rates, "my own amounts" on today's split, amounts as the reader writes
 *   them, over 1 billion refused here, one POST with the setup;
 * - the page: the quarter in the address, read once more, the card kept;
 *   the tax status set in Settings since task set3 (the page links there);
 * - the words in en, vi and pl, and no "no tax worked out" left.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { amt, dateRange, day } from '../src/lib/format';
import { HOUSEHOLD_S2A } from '../gallery/sample/household';
import {
  TAX_CARD_10BN,
  TAX_CARD_10BN_AFTER,
  TAX_CARD_AGENTS,
  TAX_CARD_CROSSING,
  TAX_CARD_INCOME,
  TAX_CARD_INCOME_Q4,
  TAX_CARD_INCOME_UNDER,
  TAX_CARD_MUST_SWITCH,
  TAX_CARD_MUST_SWITCH_NO_GROUP,
  TAX_CARD_NO_CUT,
  TAX_CARD_OWN,
  TAX_CARD_2027,
  TAX_CARD_REFUSED,
  TAX_CARD_TAKE_BACK,
  TAX_CARD_REVENUE_CUT,
  TAX_CARD_UNDER,
} from '../gallery/sample/householdTax';
import {
  allowanceIsAChoice,
  lowestTaxSplit,
  parseDong,
  pitToPay,
  cardLabel,
  reductionRows,
} from '../src/lib/householdTax';
import type { HouseholdTaxCard, SectorGroup } from '../src/lib/householdTax';
import type { HouseholdView } from '../src/lib/household';
import {
  allNodes,
  forgetCompiled,
  mountPage,
  settle,
  textOf,
} from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/Household.vue');
const CARD = path.join(src, 'components/HouseholdTaxCard.vue');
const FORM = path.join(src, 'components/HouseholdTaxSetupForm.vue');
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

let reads: { name: string; query: Record<string, unknown> }[] = [];
let posts: Any[] = [];
function mocks(answer: (q: Record<string, unknown>) => unknown = () => ({})) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      return answer(query);
    },
    setApprovalSettings: async (_token: string, body: Any) => {
      posts.push(body);
      return { settings: {}, changed: true, actionId: 'APA-0134' };
    },
    bookPdf: async () => ({ bytes: new Uint8Array(), fileName: 'x.pdf' }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}

type CardProps = {
  card: Any;
  status?: string | null;
  canEdit?: boolean;
  open?: boolean;
  saved?: string;
};
const emitted: string[] = [];
async function card(p: CardProps, lang: Lang = 'en') {
  asOwner(lang);
  emitted.length = 0;
  return mountPage(CARD, {
    props: {
      status: p.card.tax?.status ?? null,
      canEdit: true,
      ...p,
      onOpen: () => emitted.push('open'),
      onQuarter: (k: string) => emitted.push(`quarter:${k}`),
    },
    mocks: mocks(),
  });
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

test('issue 134 1: the crossing quarter: summary, attention, VAT span, incomplete total, notes, reading last', async (t) => {
  const c = await card({ card: TAX_CARD_CROSSING });
  t.equal(
    c.text('household-tax-heading'),
    fill(en()['householdTax.title'], { quarter: 'Q3 2026' }),
    'the heading names its quarter and says preview'
  );
  t.equal(
    c.one('household-tax-quarter')?.props.value,
    '2026-Q3',
    'the select is on the quarter'
  );
  const summary = c.text('household-tax-summary');
  t.ok(
    summary.includes(money('21000000.00')) &&
      summary.includes(money('1500000.00')),
    'the summary line: VAT and PIT'
  );
  t.ok(
    c.text('household-tax-summary-incomplete').includes('“Sửa xe”'),
    'the summary says what is left out'
  );
  t.notOk(c.one('household-tax-so-far'), 'a past quarter: no "so far"');
  t.equal(
    c.text('household-tax-no-group'),
    fill(en()['householdTax.noGroupOwner'], { year: '2026', lines: '“Sửa xe”' }),
    'the named line with no group, for the owner'
  );
  t.ok(
    c.before('household-tax-attention', 'household-tax-table'),
    'the notice before the table'
  );
  t.equal(
    c.byTest('household-tax-open').length,
    1,
    'one button, in the notice'
  );
  t.ok(
    c.before('household-tax-open', 'household-tax-table'),
    'the button is the notice’s action'
  );
  t.equal(
    c.text('household-tax-vat-head'),
    fill(en()['householdTax.col.vatSpan'], {
      span: dateRange('2026-01-01', '2026-09-30'),
    }),
    'the VAT heading names its span (01/01–30/09)'
  );
  t.deepEqual(
    c.byTest('household-tax-row').map((r) => r.props['data-group']),
    ['goods', 'production'],
    'a row per group'
  );
  t.deepEqual(
    c.byTest('household-tax-rates').map((r) => flat(r)),
    ['VAT 1% · PIT 0.5%', 'VAT 3% · PIT 1.5%'],
    'the rates on their own muted line, labelled'
  );
  t.equal(
    c.text('household-tax-total-label'),
    fill(en()['householdTax.totalWithout'], { what: '“Sửa xe”' }),
    'never a plain "Total" when something is left out'
  );
  t.deepEqual(
    c.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['catchUp', 'vatCut', 'defaultSpread'],
    'the notes: why VAT covers the year, Pacioli’s spread'
  );
  t.ok(
    c.text('household-tax-went').includes(money('600000000.00')),
    'where the 1 billion went'
  );
  t.ok(
    c.before('household-tax-went', 'household-tax-reading') &&
      c.before('household-tax-table', 'household-tax-reading'),
    'the reading last'
  );
  await c.click('household-tax-open');
  t.deepEqual(emitted, ['open'], 'the button asks to open the form');
  choose(c.one('household-tax-quarter')!, '2026-Q2');
  t.deepEqual(emitted, ['open', 'quarter:2026-Q2'], 'the quarter asked');
  c.unmount();
  t.end();
});

test('issue 134 2: a named approver or a viewer: the facts, no button', async (t) => {
  const c = await card({ card: TAX_CARD_CROSSING, canEdit: false });
  t.equal(
    c.text('household-tax-no-group'),
    fill(en()['householdTax.noGroupOther'], { year: '2026', lines: '“Sửa xe”' }),
    'the owner chooses'
  );
  t.notOk(c.one('household-tax-open'), 'no button');
  c.unmount();
  t.end();
});

test('issue 134 3: under 1 billion; in progress with own amounts; taxable income', async (t) => {
  const u = await card({ card: TAX_CARD_UNDER });
  t.notOk(u.one('household-tax-attention'), 'under: no attention notice');
  t.ok(u.one('household-tax-open'), 'the button stays, at the foot');
  const u2 = await card({
    card: {
      ...TAX_CARD_UNDER,
      tax: {
        ...TAX_CARD_UNDER.tax!,
        unassigned: [
          {
            businessLine: 'Sửa xe',
            revenue: '5000000.00',
            revenueYearToDate: '5000000.00',
          },
        ],
        noLine: { revenue: '1000000.00', revenueYearToDate: '1000000.00' },
      },
    },
  });
  t.notOk(
    u2.one('household-tax-attention'),
    'under 1 bn with a line with no group: still no attention notice'
  );
  u2.unmount();
  t.ok(
    u.before('household-tax-reading', 'household-tax-open'),
    'after the reading'
  );
  t.deepEqual(
    u.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['under'],
    'the under note'
  );
  t.equal(
    u.text('household-tax-total-label'),
    en()['householdTax.total'],
    'complete: "Total"'
  );
  t.equal(
    u.text('household-tax-open'),
    en()['householdTax.change'],
    'groups chosen: "Change"'
  );
  u.unmount();

  const o = await card({
    card: TAX_CARD_OWN,
    saved: en()['householdTax.saved'],
  });
  t.equal(
    o.text('household-tax-so-far'),
    fill(en()['householdTax.soFar'], { date: day('2026-11-20') }),
    'in progress: "so far, to" today'
  );
  t.equal(
    o.one('household-tax-saved')?.props.role,
    'status',
    'the saved line in the card, a status'
  );
  t.ok(o.before('household-tax-saved', 'household-tax-open'), 'by the button');
  t.deepEqual(
    o.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['vatCut', 'chosenSpread'],
    'the owner’s spread'
  );
  o.unmount();
  const words = { en: 'moved (en)', vi: 'moved (vi)', pl: 'moved (pl)' };
  const m = await card({
    card: {
      ...TAX_CARD_OWN,
      tax: {
        ...TAX_CARD_OWN.tax!,
        notes: [...TAX_CARD_OWN.tax!.notes, { key: 'allowanceMoved', words }],
      },
    },
  });
  t.deepEqual(
    m.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['vatCut', 'allowanceMoved', 'chosenSpread'],
    'the allowance-moved note shown, before the spread (verifier v1 S3)'
  );
  m.unmount();

  // issue 136 (task hh4, Product/UX hh4 Q1): taxable income shows the
  // provisional PIT in the same column, both rates on the muted line.
  const i = await card({ card: TAX_CARD_INCOME });
  t.equal(i.byTest('household-tax-pit').length, 2, 'the PIT column');
  t.ok(
    i
      .text('household-tax-summary')
      .includes(en()['householdTax.col.pitProvisional']),
    'the provisional PIT in the summary'
  );
  t.deepEqual(
    i.byTest('household-tax-rates').map((r) => flat(r)),
    ['VAT 1% · PIT 0.5%', 'VAT 3% · PIT 1.5%'],
    'both rates (the provisional uses the PIT rate)'
  );
  t.notOk(i.one('household-tax-went'), 'no allowance line');
  i.unmount();
  t.end();
});

test('issue 134 4: an agent: VAT not confirmed, revenue with no business line, over 3 billion', async (t) => {
  const c = await card({ card: TAX_CARD_AGENTS });
  t.equal(
    c.text('household-tax-vat'),
    TAX_CARD_AGENTS.tax!.groups[0].vatUnconfirmed!.en,
    'the VAT cell says the rate is not confirmed'
  );
  t.equal(
    c.text('household-tax-no-line'),
    fill(en()['householdTax.noLineOwner'], { amount: money('20000000.00') }),
    'revenue with no business line: the agent’s, for the owner'
  );
  t.notOk(c.one('household-tax-no-group'), 'no named line without a group');
  t.ok(
    c.before('household-tax-reading', 'household-tax-open'),
    'the button at the foot (the notice has no form to open)'
  );
  t.ok(
    c
      .text('household-tax-total-label')
      .includes(en()['householdTax.noLineShort']),
    'the total names what it leaves out'
  );
  t.deepEqual(
    c.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['methodUnsure'],
    'over 3 billion: next year’s method unsure (issue 189)'
  );
  c.unmount();
  const v = await card({ card: TAX_CARD_AGENTS, canEdit: false });
  t.equal(
    v.text('household-tax-no-line'),
    fill(en()['householdTax.noLineOther'], { amount: money('20000000.00') }),
    'for others: the fact only'
  );
  v.unmount();
  t.end();
});

test('issue 134 5: one-line states and a year outside the table', async (t) => {
  const n = await card({ card: TAX_CARD_CROSSING, status: null });
  t.equal(
    n.text('household-tax-one-line'),
    en()['householdTax.needsStatus'],
    'no status: one line pointing to it'
  );
  t.notOk(n.one('household-tax-open'), 'no button');
  t.notOk(n.one('household-tax-table'), 'no table');
  n.unmount();
  const s = await card({
    card: { ...TAX_CARD_UNDER, tax: { ...TAX_CARD_UNDER.tax!, notes: [] } },
    status: 'notSubject',
  });
  t.equal(
    s.text('household-tax-one-line'),
    en()['householdTax.notSubject'],
    'not subject: one line'
  );
  t.notOk(s.one('household-tax-open'), 'no button');
  s.unmount();
  const r = await card({ card: TAX_CARD_REFUSED, status: 'revenuePercent' });
  t.equal(
    r.text('household-tax-refused'),
    TAX_CARD_REFUSED.refused!.words.en,
    '2028: the table covers 2026 and 2027, in words'
  );
  t.notOk(r.one('household-tax-table'), 'no figures');
  t.notOk(r.one('household-tax-open'), 'no button');
  r.unmount();
  t.end();
});

test('issue 134 6: the form: rows named by their line, the allowance with two PIT rates, own amounts refused over 1 billion, one POST', async (t) => {
  asOwner();
  posts = [];
  const saved: string[] = [];
  const f = await mountPage(FORM, {
    props: {
      setup: TAX_CARD_CROSSING.setup,
      status: 'revenuePercent',
      onSaved: () => saved.push('saved'),
      onCancel: () => saved.push('cancel'),
    },
    mocks: mocks(),
  });
  const selects = f.byTest('household-tax-line-group');
  t.equal(selects.length, 3, 'a row per business line');
  t.deepEqual(
    f.byTest('household-tax-line').map((r) => r.props['data-line']),
    ['Bán tạp hóa', 'Quán ăn', 'Sửa xe'],
    'the lines'
  );
  t.equal(
    f.where('for', 'household-tax-group-2').map((n) => flat(n))[0],
    'Sửa xe',
    'each select named by its line'
  );
  t.equal(
    selects[0].children.filter((c) => c.tag === 'option').length,
    8,
    'choose a group, and the seven'
  );
  t.ok(
    f.text('household-tax-line-chosen').includes('VAT 1% · PIT 0.5%'),
    'the chosen group’s full name and rates under the select'
  );
  t.ok(f.one('household-tax-groups-help'), 'what each group covers');
  t.ok(f.one('household-tax-allowance'), 'two PIT rates: the allowance part');
  t.equal(
    f.one('household-tax-mode-lowest')?.props.checked,
    true,
    'never saved: lowest tax'
  );
  t.notOk(f.one('household-tax-amount'), 'no amounts under lowest tax');

  await f.click('household-tax-cancel');
  t.deepEqual(saved, ['cancel'], 'cancel asks to close');
  saved.length = 0;

  (f.one('household-tax-mode-own')!.props.onChange as () => void)();
  await settle();
  const amounts = () => f.byTest('household-tax-amount');
  t.deepEqual(
    f.byTest('household-tax-amount-row').map((r) => r.props['data-group']),
    ['production', 'goods'],
    'highest PIT rate first'
  );
  t.deepEqual(
    amounts().map((a) => a.props.value),
    ['400,000,000', '600,000,000'],
    'today’s lowest-tax split, in the reader’s format'
  );
  t.equal(
    f.text('household-tax-placed'),
    fill(en()['householdTax.placed'], {
      placed: money('1000000000'),
      limit: money('1000000000.00'),
    }),
    'placed 1 billion of 1 billion'
  );

  typeInto(amounts()[1], '700,000,000');
  await settle();
  typeInto(f.where('id', 'household-tax-setup-reason')[0], 'theo kế toán');
  await settle();
  const submit = async () => {
    await (
      f.one('household-tax-setup-form')!.props.onSubmit as (
        e: unknown
      ) => unknown
    )({ preventDefault() {} });
    for (let i = 0; i < 6; i++) await settle(2);
  };
  await submit();
  t.deepEqual(posts, [], 'over 1 billion: nothing sent');
  t.ok(
    flat(f.root).includes(
      fill(en()['householdTax.overLimit'], { limit: money('1000000000.00') })
    ),
    'said at the line'
  );
  t.deepEqual(
    amounts().map((a) => a.props['aria-invalid']),
    ['true', 'true'],
    'the fields marked'
  );

  typeInto(amounts()[1], '6x');
  await settle();
  await submit();
  t.deepEqual(posts, [], 'not an amount: nothing sent');

  typeInto(amounts()[0], '300000000');
  typeInto(amounts()[1], '700,000,000');
  choose(selects[2], 'services');
  await settle();
  t.deepEqual(
    f.byTest('household-tax-amount-row').map((r) => r.props['data-group']),
    ['services', 'production', 'goods'],
    'a group chosen joins the amounts'
  );
  t.equal(
    amounts()[0].props.value,
    '35,000,000',
    'on today’s split with the new group (highest PIT rate first)'
  );
  await submit();
  t.deepEqual(posts, [], 'now 1,035,000,000: nothing sent');
  typeInto(amounts()[0], '0');
  await settle();
  await submit();
  t.deepEqual(
    posts,
    [
      {
        householdTaxSetup: {
          year: 2026,
          lines: [
            { businessLine: 'Bán tạp hóa', sectorGroup: 'goods' },
            { businessLine: 'Quán ăn', sectorGroup: 'production' },
            { businessLine: 'Sửa xe', sectorGroup: 'services' },
          ],
          allowanceMode: 'own',
          allowances: [
            { sectorGroup: 'production', amount: '300000000' },
            { sectorGroup: 'goods', amount: '700000000' },
          ],
        },
        approverId: 'Sample Owner',
        approverKind: 'human',
        reason: 'theo kế toán',
      },
    ],
    'one POST: the lines, the mode and the amounts in whole đồng'
  );
  t.deepEqual(saved, ['saved'], 'saved');
  f.unmount();
  t.end();
});

test('vn12 (Product/UX 188b S4-1): with the form open on last year’s groups, the card names only the lines still empty', async (t) => {
  const base = TAX_CARD_CROSSING;
  const names = base.setup!.lines.map((l) => l.businessLine);
  const newYear = (filled: number): HouseholdTaxCard => ({
    ...base,
    tax: {
      ...base.tax!,
      groups: [],
      unassigned: names.map((businessLine) => ({
        ...base.tax!.unassigned[0],
        businessLine,
      })),
    },
    setup: {
      ...base.setup!,
      lastYear: 2025,
      lines: base.setup!.lines.map((l, i) => ({
        ...l,
        sectorGroup: null,
        lastYearGroup: i < filled ? 'goods' : null,
      })),
    },
  });
  const named = async (filled: number, open: boolean) => {
    const c = await card({ card: newYear(filled), open });
    const out = c.one('household-tax-attention')
      ? names.filter((n) => c.text('household-tax-no-group').includes(`“${n}”`))
      : null;
    t.equal(!!c.one('household-tax-last-year'), open, 'the form’s own notice');
    c.unmount();
    return out;
  };
  t.deepEqual(await named(names.length, false), names, 'closed: every line');
  t.equal(await named(names.length, true), null, 'open, all filled: no notice');
  t.deepEqual(
    await named(1, true),
    names.slice(1),
    'open, one filled: the others are still named'
  );
  t.end();
});

test('vn12 follow-up 2: no groups saved for the year: the form opens on last year’s, says so, and sends what is chosen', async (t) => {
  asOwner();
  posts = [];
  const base = TAX_CARD_CROSSING.setup!;
  const f = await mountPage(FORM, {
    props: {
      setup: {
        ...base,
        year: 2027,
        lastYear: 2026,
        allowanceMode: null,
        allowances: [],
        lines: base.lines.map((l, i) => ({
          ...l,
          sectorGroup: null,
          lastYearGroup: i < 2 ? l.sectorGroup : null,
        })),
      },
      status: 'revenuePercent',
    },
    mocks: mocks(),
  });
  t.equal(
    flat(f.one('household-tax-last-year')),
    fill(en()['householdTax.lastYear'], { last: '2026', year: '2027' }),
    'said as last year’s, nothing worked out yet'
  );
  t.deepEqual(
    f.byTest('household-tax-line-group').map((s) => s.props.value),
    [base.lines[0].sectorGroup, base.lines[1].sectorGroup, ''],
    'filled in; a line that had none stays empty'
  );
  typeInto(f.where('id', 'household-tax-setup-reason')[0], 'như năm trước');
  await settle();
  await (
    f.one('household-tax-setup-form')!.props.onSubmit as (e: unknown) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 10; i++) await settle(2);
  t.deepEqual(
    posts.map((x) => [x.householdTaxSetup.year, x.householdTaxSetup.lines]),
    [
      [
        2027,
        base.lines.slice(0, 2).map((l) => ({
          businessLine: l.businessLine,
          sectorGroup: l.sectorGroup,
        })),
      ],
    ],
    'saved for 2027'
  );
  f.unmount();
  const own = await mountPage(FORM, {
    props: { setup: base, status: 'revenuePercent' },
    mocks: mocks(),
  });
  t.notOk(own.one('household-tax-last-year'), 'this year’s own: not said');
  own.unmount();
  t.end();
});

test('issue 134 7: one PIT rate, or taxable income: no allowance choice; lowest tax sends no amounts', async (t) => {
  asOwner('vi');
  posts = [];
  const setup = {
    ...TAX_CARD_AGENTS.setup!,
    lines: [
      ...TAX_CARD_AGENTS.setup!.lines,
      {
        businessLine: 'Cho thuê nhà',
        revenueYearToDate: '100000000.00',
        sectorGroup: 'leasing',
      },
    ],
  };
  const f = await mountPage(FORM, {
    props: { setup, status: 'revenuePercent' },
    mocks: mocks(),
  });
  t.notOk(f.one('household-tax-allowance'), 'agents and leasing: both 5%');
  t.equal(
    f.text('household-tax-allowance-one'),
    words('vi')['householdTax.allowanceOne'],
    'one line: nothing to choose (vi)'
  );
  t.equal(
    f.text('household-tax-form-no-line'),
    fill(words('vi')['householdTax.formNoLine'], {
      amount: money('20000000.00'),
    }),
    'revenue with no business line: read-only, the agent’s'
  );
  typeInto(f.where('id', 'household-tax-setup-reason')[0], 'x');
  await settle();
  await (
    f.one('household-tax-setup-form')!.props.onSubmit as (e: unknown) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 6; i++) await settle(2);
  t.equal(posts[0]?.householdTaxSetup.allowanceMode, 'lowestTax', 'lowest tax');
  t.equal(posts[0]?.householdTaxSetup.allowances, null, 'no amounts');
  f.unmount();

  asOwner();
  const g = await mountPage(FORM, {
    props: { setup: TAX_CARD_INCOME.setup, status: 'taxableIncome' },
    mocks: mocks(),
  });
  t.notOk(g.one('household-tax-allowance'), 'taxable income: groups only');
  t.notOk(g.one('household-tax-allowance-one'), 'and no allowance line');
  t.ok(
    g.text('household-tax-line-chosen').includes('VAT 1%') &&
      !g.text('household-tax-line-chosen').includes('PIT'),
    'VAT rates only'
  );
  g.unmount();
  t.end();
});

test('issue 134 8: the page: the quarter in the address, read once more, the card kept; the status in Settings (task set3)', async (t) => {
  asOwner();
  reads = [];
  const view = (q: Record<string, unknown>): { household: HouseholdView } => ({
    household: {
      ...HOUSEHOLD_S2A,
      taxCard: q.quarter === '2026-Q2' ? TAX_CARD_UNDER : TAX_CARD_CROSSING,
    },
  });
  const page = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31',
    mocks: mocks(view),
  });
  t.deepEqual(
    reads.map((r) => r.query),
    [{ from: '2026-10-01', to: '2026-12-31' }],
    'one read; no quarter in the address: the server’s next due'
  );
  t.ok(page.one('household-tax-card'), 'the card');
  t.ok(
    page.before('household-tax-status', 'household-tax-card') &&
      page.before('household-tax-card', 'household-book'),
    'between the tax status and the book'
  );
  // task set3: the status is set in Settings; the page links there.
  t.ok(page.one('household-tax-status-change'), 'the status: Change');
  t.notOk(page.one('household-tax-setup-form'), 'the groups form closed');

  choose(page.one('household-tax-quarter')!, '2026-Q2');
  for (let i = 0; i < 10; i++) await settle(2);
  t.equal(page.route().query.quarter, '2026-Q2', 'the quarter in the address');
  t.deepEqual(
    reads.map((r) => r.query.quarter ?? null),
    [null, '2026-Q2'],
    'read once more, for the quarter'
  );
  t.equal(
    page.one('household-tax-card')?.props['data-quarter'],
    '2026-Q2',
    'the card on the quarter'
  );

  await page.click('household-tax-open');
  t.ok(page.one('household-tax-setup-form'), 'the groups form open');
  page.unmount();

  reads = [];
  const again = await mountPage(PAGE, {
    route: '/household?from=2026-10-01&to=2026-12-31&quarter=2026-Q2',
    mocks: mocks(view),
  });
  t.equal(
    reads[0]?.query.quarter,
    '2026-Q2',
    'the address’s quarter read (F5 keeps it)'
  );
  again.unmount();
  t.end();
});

test('Product/UX hh2 ask 2 S3-1..S3-4: nothing worked out yet; others told the fact; no rows, no opener; an ignored quarter said; nothing changed', async (t) => {
  const none = {
    ...TAX_CARD_CROSSING,
    tax: {
      ...TAX_CARD_CROSSING.tax!,
      groups: [],
      unassigned: [
        {
          businessLine: 'Bán tạp hóa',
          revenue: '450000000.00',
          revenueYearToDate: '900000000.00',
        },
      ],
      totals: { vat: '0.00', pit: '0.00', complete: false },
      allowance: { ...TAX_CARD_CROSSING.tax!.allowance, used: [] },
    },
  };
  const n = await card({ card: none });
  t.equal(
    n.text('household-tax-summary'),
    fill(en()['householdTax.nothingYet'], {
      date: day('2026-10-31'),
      year: '2026',
    }),
    'S3-1: no bold zeros, nothing worked out yet'
  );
  t.notOk(
    n
      .byTest('household-tax-note')
      .some((x) =>
        ['defaultSpread', 'lowestTaxChosen', 'chosenSpread'].includes(
          String(x.props['data-key'])
        )
      ),
    'S3-1: no spread note with nothing to spread'
  );
  t.ok(n.one('household-tax-attention'), 'the attention notice leads');
  n.unmount();

  const o = await card({
    card: TAX_CARD_CROSSING,
    status: null,
    canEdit: false,
  });
  t.equal(
    o.text('household-tax-one-line'),
    en()['householdTax.needsStatusOther'],
    'S3-3: no status, for others: the fact'
  );
  o.unmount();

  const empty = await card({
    card: {
      ...TAX_CARD_UNDER,
      setup: { ...TAX_CARD_UNDER.setup!, lines: [] },
    },
  });
  t.notOk(
    empty.one('household-tax-open'),
    'S3-2: no business lines, no opener'
  );
  empty.unmount();

  const ign = await card({
    card: { ...TAX_CARD_CROSSING, askedIgnored: '2026-Q9' },
  });
  t.equal(
    ign.text('household-tax-asked-ignored'),
    fill(en()['householdTax.askedIgnored'], { quarter: '2026-Q9' }),
    'S3-4: the address’s quarter, said, the next due shown'
  );
  ign.unmount();

  asOwner();
  const got: boolean[] = [];
  const m = mocks();
  (m['lib/useApi'].api as Any).setApprovalSettings = async () => ({
    settings: {},
    changed: false,
    actionId: null,
    householdTaxSetupRequest: {
      year: 2026,
      allowanceMode: 'lowestTax',
      changed: false,
      actionId: null,
    },
  });
  const f = await mountPage(FORM, {
    props: {
      setup: TAX_CARD_UNDER.setup,
      status: 'revenuePercent',
      onSaved: (c: boolean) => got.push(c),
    },
    mocks: m,
  });
  typeInto(f.where('id', 'household-tax-setup-reason')[0], 'x');
  await settle();
  await (
    f.one('household-tax-setup-form')!.props.onSubmit as (e: unknown) => unknown
  )({ preventDefault() {} });
  for (let i = 0; i < 6; i++) await settle(2);
  t.deepEqual(got, [false], 'S3-2: the form says nothing changed');
  f.unmount();
  t.end();
});

test('issue 134 9: amounts as the reader writes them; the lowest-tax split; when the allowance is a choice', (t) => {
  t.equal(parseDong('600.000.000'), 600000000n, 'vi dots');
  t.equal(parseDong('600,000,000'), 600000000n, 'en commas');
  t.equal(parseDong('600 000 000'), 600000000n, 'pl spaces');
  t.equal(parseDong(''), 0n, 'empty is 0');
  t.equal(parseDong('6x'), null, 'not an amount');
  t.equal(parseDong('-5'), null, 'no minus');
  const pit: Record<string, number> = {
    goods: 0.5,
    production: 1.5,
    services: 2,
    leasing: 5,
  };
  const split = lowestTaxSplit(
    new Map<SectorGroup, bigint>([
      ['goods', 900n],
      ['production', 400n],
      ['services', 100n],
    ]),
    1000n,
    (g) => pit[g] ?? 1
  );
  t.deepEqual(
    [...split],
    [
      ['services', 100n],
      ['production', 400n],
      ['goods', 500n],
    ],
    'highest PIT rate first, each up to its revenue'
  );
  const p = (g: SectorGroup) => pit[g] ?? 1;
  t.equal(
    allowanceIsAChoice('revenuePercent', ['goods', 'production'], p),
    true,
    'two rates'
  );
  t.equal(
    allowanceIsAChoice('revenuePercent', ['goods'], p),
    false,
    'one group'
  );
  t.equal(
    allowanceIsAChoice('taxableIncome', ['goods', 'production'], p),
    false,
    'PIT on income'
  );
  t.end();
});

test('issue 134 10: the words in en, vi and pl; no "no tax worked out" left above the figures', (t) => {
  const keys = Object.keys(en()).filter((k) => k.startsWith('householdTax.'));
  t.ok(keys.length >= 40, 'the card’s and form’s words');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const missing = keys.filter((k) => !words(lang)[k]);
    t.deepEqual(missing, [], `all in ${lang}`);
  }
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const w = words(lang);
    t.notOk('household.noTaxYet' in w, `${lang}: noTaxYet gone`);
    for (const k of [
      'household.preview',
      'household.bookNote.VN-S2a-HKD',
      'household.bookNote.VN-S2b-HKD',
    ])
      t.notOk(
        /68\/2026/.test(w[k]),
        `${lang} ${k}: no "rates not confirmed (Decree 68)"`
      );
  }
  t.end();
});

test('task vn12: the VAT cut, the unsure method and taking a change back (issues 188, 189)', async (t) => {
  const noteKeys = (c: Awaited<ReturnType<typeof card>>) =>
    c.byTest('household-tax-note').map((n) => n.props['data-key']);
  const cut = await card({ card: TAX_CARD_CROSSING });
  t.ok(noteKeys(cut).includes('vatCut'), 'the VAT cut under the table');
  t.notOk(cut.one('household-tax-take-back'), 'nothing to take back');
  cut.unmount();
  const unsure = await card({ card: TAX_CARD_AGENTS });
  t.ok(noteKeys(unsure).includes('methodUnsure'), 'unsure alone: a note');
  unsure.unmount();
  const own = await card({ card: TAX_CARD_TAKE_BACK });
  const said = own.text('household-tax-take-back');
  t.ok(
    /Law 33\/2026/.test(said) && /until 2027-04-30/.test(said),
    'why, and the last day, in one notice'
  );
  t.notOk(noteKeys(own).includes('methodUnsure'), 'not said twice');
  t.ok(own.one('household-tax-take-back-link'), 'the owner’s way to Settings');
  own.unmount();
  const viewer = await card({ card: TAX_CARD_TAKE_BACK, canEdit: false });
  t.ok(viewer.one('household-tax-take-back'), 'a viewer reads it');
  t.notOk(viewer.one('household-tax-take-back-link'), 'without the link');
  viewer.unmount();
  const y27 = await card({ card: TAX_CARD_2027 });
  t.deepEqual(noteKeys(y27), ['under', 'lastYearOver'], 'Q1 2027: no VAT cut');
  y27.unmount();
  const unsure27 = await card({
    card: {
      ...TAX_CARD_2027,
      tax: {
        ...TAX_CARD_2027.tax!,
        notes: [
          ...TAX_CARD_2027.tax!.notes,
          ...TAX_CARD_AGENTS.tax!.notes.filter((n) => n.key === 'methodUnsure'),
        ],
      },
    },
  });
  t.equal(
    noteKeys(unsure27)[0],
    'methodUnsure',
    '2027: the unsure method first (Product/UX ask 1b S3-5)'
  );
  unsure27.unmount();
  t.end();
});

test('issue 136 (task hh4): the provisional PIT, its span, Decree 398’s rows, the 10 billion pay-back, mustSwitch', async (t) => {
  const E = en();
  const rows = (m: Awaited<ReturnType<typeof card>>) =>
    m.byTest('household-tax-reduction').map((r) => ({
      kind: r.props['data-kind'],
      text: tds(r).join(' | '),
    }));
  const tds = (r: TestNode) =>
    r.children.filter((c) => c.kind === 'element').map((c) => flat(c));
  const net = (m: Awaited<ReturnType<typeof card>>) =>
    tds(m.one('household-tax-reduction-net')!).join(' | ');

  // The crossing quarter: the span from 1 January (S2-1), two rows (Q2).
  const a = await card({ card: TAX_CARD_INCOME });
  const span = dateRange('2026-01-01', '2026-09-30');
  t.equal(
    flat(a.one('household-tax-pit-head')),
    fill(E['householdTax.col.pitProvisionalSpan'], { span }),
    'the provisional PIT names its span'
  );
  // Product/UX ask 3 S3-3: the span's dates never break at their hyphens.
  // Task ga8 (issue 169): in the heading by spans, no word joiners.
  const spans = (n: TestNode | null | undefined) =>
    n
      ? allNodes(n)
          .filter((x) =>
            String(x.props.class ?? '')
              .split(/\s+/)
              .includes('whitespace-nowrap')
          )
          .map((x) => textOf(x))
      : [];
  t.deepEqual(
    [a.one('household-tax-pit-head'), a.one('household-tax-vat-head')].map(
      (n) => [/\u2060/.test(textOf(n!)), spans(n)]
    ),
    [
      [false, ['2026-01-01', '2026-09-30']],
      [false, ['2026-01-01', '2026-09-30']],
    ],
    'the headings: each date in its own nowrap span, no word joiner'
  );
  // A card's label is a ::before, which can't hold a span: word joiners
  // there, at an ISO date's hyphens only (cardLabel).
  t.equal(
    cardLabel('PIT (2026-01-01 – 2026-09-30), non-final'),
    'PIT (2026\u2060-\u206001\u2060-\u206001 – 2026\u2060-\u206009\u2060-\u206030), non-final',
    'cardLabel: joiners at the dates’ hyphens, nowhere else'
  );
  t.ok(
    a
      .byTest('household-tax-pit')
      .every(
        (c) =>
          c.props['data-label'] ===
          cardLabel(fill(E['householdTax.col.pitProvisionalSpan'], { span }))
      ),
    'and the cards’ labels'
  );
  t.deepEqual(
    [
      String(a.one('household-tax-vat-head')!.props.class),
      String(a.one('household-tax-pit-head')!.props.class),
    ],
    ['num th-wrap', 'num th-wrap'],
    'Product/UX ask 2 S2-1: span headings wrap from 640 up'
  );
  t.deepEqual(
    rows(a),
    [
      {
        kind: 'off',
        text: `${E['householdTax.reductionOff']} |  |  | ${money(
          '-3150000.00'
        )}`,
      },
    ],
    '30% off, negative, in the PIT column'
  );
  t.equal(
    net(a),
    `${E['householdTax.reductionNet']} |  |  | ${money('7350000.00')}`,
    'the PIT after it, bold'
  );
  const cells = a.one('household-tax-reduction')!.children as TestNode[];
  t.deepEqual(
    cells
      .filter((c) => c.kind === 'element' && c.tag === 'td')
      .map((c) => [String(c.props.class ?? ''), c.props['data-label']]),
    [
      ['', undefined],
      ['cell-none', undefined],
      ['cell-none', undefined],
      ['num hh-tax-fig', undefined],
    ],
    'S3-1: Revenue and VAT empty, no column label on the figure'
  );
  t.ok(
    a.text('household-tax-summary').includes(money('7350000.00')) &&
      !a.text('household-tax-summary').includes(money('10500000.00')),
    'the summary shows only the figure to pay'
  );
  t.ok(a.one('household-tax-income-reading'), 'the income method’s reading');
  t.deepEqual(
    a.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['catchUp', 'provisionalOnIncome', 'reduction398'],
    'its notes'
  );
  a.unmount();

  // A later quarter: its own span, the plain heading.
  const q4 = await card({ card: TAX_CARD_INCOME_Q4 });
  t.equal(
    flat(q4.one('household-tax-pit-head')),
    E['householdTax.col.pitProvisional'],
    'the quarter’s own span: no dates'
  );
  t.deepEqual(
    [
      String(q4.one('household-tax-vat-head')!.props.class),
      String(q4.one('household-tax-pit-head')!.props.class),
    ],
    ['num', 'num'],
    'no span, no wrap: the headings stay one line'
  );
  q4.unmount();

  // (a) at 1 billion or less: 0, its note, no rows (S3-1, S4-2).
  const u = await card({ card: TAX_CARD_INCOME_UNDER });
  t.equal(rows(u).length, 0, 'no reduction rows at 0');
  t.ok(
    u.byTest('household-tax-pit').every((c) => flat(c) === money('0.00')),
    'PIT 0, not a dash'
  );
  t.deepEqual(
    u.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['under', 'underOnIncome'],
    'the under notes'
  );
  u.unmount();

  // (c) the 10 billion crossing: the pay-back once (S2-2), attention.
  const c = await card({ card: TAX_CARD_10BN });
  t.deepEqual(
    rows(c),
    [
      {
        kind: 'payBack',
        text: `${E['householdTax.reductionPayBack']} |  |  | +${money(
          '13500000.00'
        )}`,
      },
    ],
    '30% paid back (form 03), plus'
  );
  t.equal(
    net(c),
    `${E['householdTax.reductionToPay']} |  |  | ${money('23500000.00')}`,
    'the PIT to pay'
  );
  t.ok(c.one('household-tax-reduction-lost'), 'the attention, this period');
  c.unmount();
  const after = await card({ card: TAX_CARD_10BN_AFTER });
  t.equal(rows(after).length, 0, 'the quarter after: no rows');
  t.notOk(after.one('household-tax-reduction-lost'), 'no pay-back said');
  t.deepEqual(
    after.byTest('household-tax-note').map((n) => n.props['data-key']),
    ['vatCut', 'provisionalOnIncome', 'reductionNone10bn'],
    'no 30 %: one plain note'
  );
  after.unmount();
  const none = await card({ card: TAX_CARD_NO_CUT });
  t.equal(rows(none).length, 0, 'no Decree 398 outside 2026–2027');
  none.unmount();

  // (g) PIT on revenue with the two rows.
  const g = await card({ card: TAX_CARD_REVENUE_CUT });
  t.equal(
    flat(g.one('household-tax-pit-head')),
    E['householdTax.col.pit'],
    'PIT on revenue keeps "PIT"'
  );
  t.equal(rows(g).length, 1, 'its 30% row');
  g.unmount();

  // (f) mustSwitch: attention above the no-group one; the owner's link.
  const f = await card({ card: TAX_CARD_MUST_SWITCH_NO_GROUP });
  const attention = f
    .byTest('household-tax-must-switch')
    .concat(f.byTest('household-tax-attention'));
  t.equal(attention.length, 2, 'both attentions');
  t.ok(
    f.before('household-tax-must-switch', 'household-tax-attention'),
    'mustSwitch first'
  );
  t.ok(f.one('household-tax-must-switch-link'), 'the owner’s way to Settings');
  t.notOk(
    f
      .byTest('household-tax-note')
      .some((n) => n.props['data-key'] === 'overLimit'),
    'no overLimit note that year'
  );
  f.unmount();
  const v = await card({ card: TAX_CARD_MUST_SWITCH, canEdit: false });
  t.equal(
    flat(v.one('household-tax-must-switch')),
    TAX_CARD_MUST_SWITCH.tax!.mustSwitch!.factWords.en,
    'a viewer: the fact only'
  );
  v.unmount();

  // The pure helpers.
  t.deepEqual(
    [
      reductionRows(TAX_CARD_INCOME_UNDER.tax!),
      pitToPay(TAX_CARD_NO_CUT.tax!),
      pitToPay(TAX_CARD_10BN.tax!),
    ],
    [null, '3000000.00', '23500000.00'],
    'reductionRows / pitToPay'
  );
  t.end();
});

test('issue 134: teardown', (t) => {
  // A later spec's nav reads the country and type (testNavSections gave
  // Sales the Vietnam-only /einvoices on dtf): leave the session as found.
  const s = ses();
  s.signOut();
  Object.assign(s.session, { company: null, companyView: null, lang: 'en' });
  t.equal(s.session.companyView, null, 'no company view left behind');
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});
