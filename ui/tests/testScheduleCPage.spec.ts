/**
 * issue 99 (task 99): the Schedule C page, on the view
 * `GET /api/view/schedule-c-summary` (get_schedule_c_summary), the server
 * mocked, on synthetic summaries only (ui/gallery/sample/scheduleC.ts,
 * made with the tool itself; shared rule 9: every token a stand-in).
 * - the year in the address, the latest ended year by default; issue 174
 *   (task us6): an old link's 1099 totals (?nec=, ?k=) are ignored and
 *   dropped from the address (the forms are saved now);
 * - Parts I, II and III by line, each with its accounts and why; 24b's
 *   halving; line 30 for the preparer; the tie to the P&L;
 * - the preview sentence on top, always; the refusals in words;
 * - Print (the browser's) and the CSV (the server's);
 * - the link in Reports for a US sole proprietor only; a viewer doesn't
 *   read it (as Form 990's view);
 * - the words, in en, vi and pl.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import type { Lang } from '../src/lib/i18n';
import { typedAmount } from '../src/lib/money';
import { LANGUAGES } from '../src/locales';
import {
  SCHEDULE_C_CONSULTANT,
  SCHEDULE_C_REFUSAL,
  SCHEDULE_C_SHOP,
} from '../gallery/sample/scheduleC';
import { SCHEDULE_SE_TAX } from '../gallery/sample/scheduleSe';
import { allNodes, forgetCompiled, mountPage } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';
import { textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/ScheduleC.vue');
const SHEET = path.join(src, 'components/ScheduleCSheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
/** ui r155: what this spec found, taken back at its end. */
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
function asOwner(
  lang: Lang = 'en',
  country = 'United States',
  organizationType: string | null = 'sole-proprietor'
) {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-us', name: 'Sample US (sample)', currency: 'USD' },
    companyView: {
      companyName: 'Sample US',
      currency: 'USD',
      country,
      organizationType,
    },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

let reads: { name: string; query: Record<string, unknown> }[] = [];
function mocks(answer: (query: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      reads.push({ name, query });
      // issue 177: the self-employment tax section's own read.
      if (name === 'schedule-se-preview')
        return { scheduleSe: SCHEDULE_SE_TAX };
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const refusal = () =>
  new ApiError(
    SCHEDULE_C_REFUSAL.status,
    SCHEDULE_C_REFUSAL.code,
    SCHEDULE_C_REFUSAL.message,
    SCHEDULE_C_REFUSAL.details
  );
const yearRefusal = () =>
  new ApiError(422, 'VALIDATION_ERROR', 'year: not in the table', {
    field: 'year',
  });
/** 2026: the consultant (with 1099s: the shop); another year: refused. */
const answer = (q: Record<string, unknown>) =>
  q.year !== '2026'
    ? yearRefusal()
    : q.format === 'csv'
    ? { scheduleC: { csv: 'key,value,source,note\nstatus,Preview\n' } }
    : { scheduleC: SCHEDULE_C_CONSULTANT };

const row = (root: TestNode, line: string) =>
  allNodes(root).find((n) => n.tag === 'tr' && n.props['data-line'] === line);
const valueOf = (root: TestNode, line: string) =>
  flat(
    allNodes(row(root, line)!).find((n) => n.props['data-test'] === 'value')
  );
async function sheet(sc = SCHEDULE_C_CONSULTANT, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(SHEET, { props: { sc }, mocks: mocks(() => ({})) });
}
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  const { settle } = await import('./sfc');
  await settle(4);
}
/** Typing in an Input, as the browser sends it. */
async function type(root: TestNode, id: string, value: string) {
  const input = allNodes(root).find(
    (n) => n.tag === 'input' && n.props.id === id
  );
  if (!input || typeof input.props.onInput !== 'function')
    throw new Error(`no input #${id}`);
  (input.props.onInput as (e: unknown) => void)({ target: { value } });
  const { settle } = await import('./sfc');
  await settle(2);
}

test('task 99 1: the helpers: the year, the 1099 totals, the refusals, who sees it', async (t) => {
  const l = await import('../src/lib/scheduleC');
  t.deepEqual(
    [
      l.scheduleCYearOf(undefined, '2026-12-09'),
      l.scheduleCYearOf(undefined, '2027-03-01'),
      l.scheduleCYearOf('2025', '2027-03-01'),
      l.scheduleCYearOf('20x5', '2028-01-01'),
      l.scheduleCYears('2027-03-01', '2026'),
    ],
    ['2026', '2026', '2025', '2027', ['2027', '2026']],
    'the latest ended year, never before 2026; the address’s when it is a year'
  );
  t.deepEqual(
    [
      typedAmount('5,000.00'),
      typedAmount(' 300 '),
      typedAmount('5.001'),
      typedAmount('-5'),
      typedAmount(''),
      l.scheduleCQuery('2026'),
    ],
    ['5000.00', '300', null, null, null, { year: '2026' }],
    'a typed amount: a plain amount or nothing; the query is the year only'
  );
  t.deepEqual(
    [
      l.scheduleCRefusalKey(refusal()),
      l.scheduleCRefusalKey(yearRefusal()),
      l.scheduleCRefusalKey(new ApiError(500, 'INTERNAL', 'x', null)),
    ],
    ['scheduleC.refused.notSoleProprietor', 'scheduleC.refused.year', null],
    'the two refusals in words; anything else an error'
  );
  // ui r185 (sweep 470(2), words-r185 W3): off the US, the country is why.
  const typeRefusal = (details: Record<string, unknown>) =>
    l.scheduleCRefusalKey(
      new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
        reason: 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR',
        ...details,
      })
    );
  t.deepEqual(
    [
      typeRefusal({ organizationType: 'tt133', countryCode: 'vn' }),
      typeRefusal({ organizationType: null, countryCode: null }),
      typeRefusal({ organizationType: 'c-corp', countryCode: 'us' }),
      typeRefusal({ organizationType: 'c-corp' }),
    ],
    [
      'scheduleC.refused.notUs',
      'scheduleC.refused.notUs',
      'scheduleC.refused.notSoleProprietor',
      'scheduleC.refused.notSoleProprietor',
    ],
    'off the US (or no country): not a US company; in the US, or an older answer: the type'
  );
  t.deepEqual(
    [
      l.isSoleProprietor({
        country: 'United States',
        organizationType: 'sole-proprietor',
      }),
      l.isSoleProprietor({
        country: 'United States',
        organizationType: 'c-corp',
      }),
      l.isSoleProprietor({ country: 'Vietnam', organizationType: 'tt133' }),
      l.isSoleProprietor(null),
    ],
    [true, false, false, false],
    'a US sole proprietor only'
  );
});

test('task 99 2: the sheet: the lines, their accounts, 24b halved, line 30 for the preparer, the tie', async (t) => {
  const fmt = await import('../src/lib/format');
  const usd = (v: string) => fmt.amt(v, 'USD');
  const s = await sheet();
  t.deepEqual(
    [
      valueOf(s.root, '1'),
      valueOf(s.root, '18'),
      valueOf(s.root, '24b'),
      valueOf(s.root, '28'),
      valueOf(s.root, '31'),
    ],
    [
      usd('96000.00'),
      usd('4200.00'),
      usd('800.00'),
      usd('5000.00'),
      usd('91000.00'),
    ],
    'the issue’s example: 96,000 − 4,200 − 800 = 91,000 on line 31'
  );
  t.equal(
    flat(
      allNodes(row(s.root, '24b')!).find((n) => n.props['data-test'] === 'note')
    ),
    `${usd('1600.00')} of meals at 50%: ${usd('800.00')}`,
    '24b shows the halving'
  );
  const acc = allNodes(row(s.root, '18')!).find(
    (n) => n.props['data-account'] === 'Software Subscriptions'
  );
  t.ok(
    flat(acc).includes(usd('4200.00')) &&
      flat(acc).includes(en()['scheduleC.by.name']),
    'each account on its line, with why it is there'
  );
  t.ok(
    allNodes(row(s.root, '30')!).some((n) => n.props['data-test'] === 'listed'),
    'line 30: for the preparer, no amount'
  );
  t.notOk(
    allNodes(s.root).some((n) => n.props['data-part'] === 'III'),
    'no stock, no cost of goods sold: no Part III'
  );
  t.equal(
    s.text('schedule-c-ties'),
    en()['scheduleC.ties'],
    'the tie: every difference explained'
  );
  t.ok(
    flat(s.one('schedule-c-tie')).includes(usd('90200.00')) &&
      allNodes(s.one('schedule-c-tie')!).some(
        (n) => n.props['data-kind'] === 'meals-not-deductible'
      ),
    'the P&L’s 90,200 and the meals’ other half'
  );
  t.deepEqual(
    allNodes(s.one('schedule-c-preparer')!)
      .filter((n) => n.props['data-item'])
      .map((n) => n.props['data-item']),
    [
      'home-office',
      'vehicle',
      'depreciation',
      'self-employment-tax',
      'meals-80-percent',
    ],
    'the preparer’s items, listed'
  );
  t.ok(s.one('schedule-c-draws'), 'the owner’s draws');
  t.notOk(s.one('schedule-c-unmapped'), 'nothing on no line');
  s.unmount();

  const shop = await sheet(SCHEDULE_C_SHOP);
  t.ok(
    allNodes(shop.root).some((n) => n.props['data-part'] === 'III') &&
      valueOf(shop.root, '35') === usd('5000.00') &&
      valueOf(shop.root, '41') === usd('3000.00'),
    'stock: Part III, the inventory at both ends'
  );
  t.deepEqual(
    [
      allNodes(shop.one('schedule-c-unmapped')!)
        .filter((n) => n.props['data-account'])
        .map((n) => n.props['data-account']),
      allNodes(shop.one('schedule-c-outside')!)
        .filter((n) => n.props['data-account'])
        .map((n) => n.props['data-account']),
      allNodes(shop.one('schedule-c-1099')!)
        .filter((n) => n.props['data-form'])
        .map((n) => n.props['data-form']),
    ],
    [
      ['Gizmo Costs'],
      ['Entertainment Expenses', 'Owner Health Insurance'],
      ['1099-NEC', '1099-K'],
    ],
    'the account on no line, those outside Schedule C, the 1099s received'
  );
  shop.unmount();
});

const fill = (w: string, v: Record<string, string>) =>
  Object.entries(v).reduce((a, [k, x]) => a.split(`{${k}}`).join(x), w);
const byTest = (root: TestNode | null | undefined, id: string) =>
  root ? allNodes(root).find((n) => n.props['data-test'] === id) : undefined;

test('task 99 v2 (Product/UX S2): an account on no line: line 31 and the tie say it isn’t final, with the amount and a link', async (t) => {
  const fmt = await import('../src/lib/format');
  const usd = (v: string) => fmt.amt(v, 'USD');
  const shop = await sheet(SCHEDULE_C_SHOP);
  const words = fill(en()['scheduleC.unplacedHigher'], {
    n: '1',
    amount: usd('700.00'),
  });
  t.equal(
    flat(byTest(shop.root, 'schedule-c-ties')),
    words,
    'the tie’s last line: an expense on no line makes line 31 higher'
  );
  // task usu1 (Refs #177): the sign is said, never shown.
  for (const [amount, key, shown] of [
    ['-500.00', 'scheduleC.unplacedLower', '500.00'],
    ['0.00', 'scheduleC.unplaced', '0.00'],
  ]) {
    const other = await sheet({
      ...SCHEDULE_C_SHOP,
      tie: { ...SCHEDULE_C_SHOP.tie, unplaced: { accounts: 2, amount } },
    });
    t.equal(
      flat(byTest(other.root, 'schedule-c-ties')),
      fill(en()[key], { n: '2', amount: usd(shown) }),
      `${amount}: ${key}`
    );
  }
  t.notOk(
    flat(shop.one('schedule-c-tie')).includes(en()['scheduleC.ties']),
    'never “Every difference is explained.” while an account is on no line'
  );
  const note = byTest(row(shop.root, '31'), 'not-final');
  t.deepEqual(
    [
      flat(note),
      allNodes(note!).some(
        (n) => n.tag === 'button' && typeof n.props.onClick === 'function'
      ),
      shop.one('schedule-c-unmapped')?.props.id,
    ],
    [fill(en()['scheduleC.notFinal'], { n: '1' }), true, 'schedule-c-unmapped'],
    'line 31: “Not final”, linked to the list of accounts on no line'
  );
  t.notOk(
    flat(shop.root).includes('set_account_schedule_c_line'),
    'S3-1: the owner is told to ask the agent, not a tool’s name'
  );
  t.equal(
    flat(byTest(shop.root, 'schedule-c-direction')),
    fill(en()['scheduleC.above'], { amount: usd('4200.00') }),
    'S4-5: which way line 31 differs from the P&L'
  );
  t.notOk(byTest(shop.root, 'over-line-1'), '1099s under line 1: no flag');
  shop.unmount();

  const over = await sheet({
    ...SCHEDULE_C_SHOP,
    received1099: {
      ...SCHEDULE_C_SHOP.received1099,
      total: '54000.00',
      overLine1: true,
    },
  });
  t.equal(
    flat(byTest(over.root, 'over-line-1')),
    fill(en()['scheduleC.overLine1'], { amount: usd('4000.00') }),
    'S3-2: 1099s above line 1 are flagged with the amount'
  );
  over.unmount();

  const c = await sheet(SCHEDULE_C_CONSULTANT);
  t.equal(
    flat(byTest(c.root, 'schedule-c-ties')),
    en()['scheduleC.ties'],
    'every account placed: “Every difference is explained.”'
  );
  t.notOk(byTest(row(c.root, '31'), 'not-final'), 'line 31: no note');
  const meals = allNodes(c.one('schedule-c-preparer')!).find(
    (n) => n.props['data-item'] === 'meals-80-percent'
  );
  t.ok(
    flat(meals).includes(
      fill(en()['scheduleC.mealsBefore'], { amount: usd('1600.00') })
    ) &&
      !flat(meals).includes(
        fill(en()['scheduleC.onLine'], { line: '24b', amount: usd('1600.00') })
      ),
    'S3-3: the 80% item shows the meals before halving, not as line 24b'
  );
  c.unmount();
  t.ok(
    /saved for the year/i.test(en()['scheduleC.received1099Help']),
    'issue 174: the help says the forms are saved for the year'
  );
});

test('task 99 v2 (Product/UX v2 S2): the “Not final” links keep the owner on the page: a click scrolls to the list and focuses it', async (t) => {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) => ({
      scrollIntoView: () => calls.push(`scroll ${id}`),
      focus: () => calls.push(`focus ${id}`),
    }),
  };
  try {
    const shop = await sheet(SCHEDULE_C_SHOP);
    t.notOk(
      allNodes(shop.root).some(
        (n) => n.tag === 'a' && String(n.props.href ?? '').startsWith('#')
      ),
      'no “#” link: the app routes by the “#”, so one leaves the page for Home'
    );
    for (const where of ['not-final', 'schedule-c-ties']) {
      const box =
        where === 'not-final'
          ? byTest(row(shop.root, '31'), where)
          : byTest(shop.root, where);
      const btn = allNodes(box!).find((n) => n.tag === 'button');
      calls.length = 0;
      let prevented = false;
      (btn?.props.onClick as ((e: unknown) => void) | undefined)?.({
        preventDefault: () => (prevented = true),
      });
      t.deepEqual(
        [btn?.props.type, calls, prevented || btn?.props.type === 'button'],
        [
          'button',
          ['scroll schedule-c-unmapped', 'focus schedule-c-unmapped'],
          true,
        ],
        `${where}: a click scrolls to the accounts on no line and focuses them, on the page`
      );
    }
    t.equal(
      String(shop.one('schedule-c-unmapped')?.props.tabindex),
      '-1',
      'the list takes the focus'
    );
    shop.unmount();
  } finally {
    g.document = saved;
  }
});

test('task 99 2b: vi words', async (t) => {
  const vi = await sheet(SCHEDULE_C_CONSULTANT, 'vi');
  t.ok(
    flat(row(vi.root, '24b')).includes('Deductible meals') &&
      flat(row(vi.root, '24b')).includes(words('vi')['scheduleC.line.24b']),
    'vi: the printed label, the words under it'
  );
  vi.unmount();
});

test('task 99 3: the page: the year, the 1099 totals, the preview on top, the refusals in words', async (t) => {
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads,
    [
      { name: 'schedule-c-summary', query: { year: '2026' } },
      { name: 'schedule-se-preview', query: { year: '2026' } },
    ],
    'reads the view for the address’s year, then issue 177’s section its own'
  );
  t.equal(
    page.text('schedule-c-preview'),
    en()['scheduleC.preview'],
    'the preview sentence'
  );
  t.ok(page.before('schedule-c-preview', 'schedule-c-sheet'), 'on top');
  t.ok(page.one('csv') && page.one('schedule-c-print'), 'CSV and Print');

  t.notOk(
    page.one('schedule-c-nec') || page.one('schedule-c-apply'),
    'issue 174: no totals form'
  );
  t.ok(page.one('sc-rcv-empty'), 'the forms received: none saved');
  page.unmount();

  // issue 174 (the lead's OK, point 5): an old link's totals are ignored
  // quietly, and dropped from the address.
  reads = [];
  const old = await mountPage(PAGE, {
    route: '/schedule-c?year=2026&nec=5000.00&k=30000',
    mocks: mocks(answer),
  });
  await (await import('./sfc')).settle(4);
  t.deepEqual(
    [old.route().query, reads.map((r) => r.query)],
    [{ year: '2026' }, [{ year: '2026' }, { year: '2026' }]],
    'an old link: ?nec= and ?k= neither read nor kept'
  );
  t.ok(
    old.one('schedule-c-sheet') && !old.one('schedule-c-refused'),
    'no error'
  );
  old.unmount();
  const yearPage = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(answer),
  });
  const page2 = yearPage;

  await choose(page2.root, 'schedule-c-year', '2027');
  t.equal(
    page2.text('schedule-c-refused'),
    en()['scheduleC.refused.year'],
    'a year not in the table: the refusal in words'
  );
  t.notOk(page2.one('schedule-c-sheet'), 'no summary');
  t.notOk(
    page2.one('csv') || page2.one('schedule-c-print'),
    'nothing to print'
  );
  t.equal(
    page2.text('schedule-c-preview'),
    en()['scheduleC.preview'],
    'and the preview sentence still on top'
  );
  page2.unmount();

  const corp = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(() => refusal()),
  });
  t.equal(
    corp.text('schedule-c-refused'),
    en()['scheduleC.refused.notSoleProprietor'],
    'not a sole proprietor: in words'
  );
  t.notOk(
    corp.text('schedule-c-refused').includes('SCHEDULE_C'),
    'no code in it'
  );
  corp.unmount();

  const failing = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(
      () => new ApiError(500, 'INTERNAL', 'synthetic failure', null)
    ),
  });
  t.ok(
    // Task ga4: StateBlock's error, in words, without the server's code.
    flat(failing.root).includes('synthetic failure') &&
      !flat(failing.root).includes('INTERNAL') &&
      !failing.one('schedule-c-refused'),
    'another error shows as one'
  );
  failing.unmount();
});

test('task 99 4: Print is the browser’s, of the summary only', async (t) => {
  asOwner();
  const g = globalThis as Any;
  let printed = 0;
  const ownWindow = !g.window;
  if (ownWindow) g.window = { addEventListener() {}, removeEventListener() {} };
  const was = g.window.print;
  g.window.print = () => {
    printed++;
  };
  const page = await mountPage(PAGE, {
    route: '/schedule-c?year=2026',
    mocks: mocks(answer),
  });
  const added: string[] = [];
  const classList = g.document.body.classList;
  g.document.body.classList = {
    ...classList,
    add: (c: string) => added.push(c),
    remove() {},
  };
  await page.click('schedule-c-print');
  t.deepEqual(
    [printed, added],
    [1, ['schedule-c-printing']],
    'the print dialog, with the page marked for the print sheet'
  );
  g.document.body.classList = classList;
  g.window.print = was;
  if (ownWindow) delete g.window;
  page.unmount();
  const sheetSrc = fs.readFileSync(SHEET, 'utf8');
  t.ok(
    /@media print \{[^]*body\.schedule-c-printing \* \{\s*visibility: hidden;[^]*body\.schedule-c-printing \.schedule-c-sheet \*/.test(
      sheetSrc
    ) && /schedule-c-print-only[^]*scheduleC\.preview/.test(sheetSrc),
    'the print sheet keeps only the summary, headed by the preview sentence'
  );
});

test('task 99 5: Reports → Schedule C for a US sole proprietor only; a viewer reads it too', async (t) => {
  const navFor = async (country: string, type: string | null) => {
    asOwner('en', country, type);
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page.
      route: '/reports',
      props: { section: 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/schedule-c'
    );
    n.unmount();
    // G3 S6: the link's name; its line on what the page shows follows it.
    const nameOf = (a: TestNode) =>
      allNodes(a).find((x) =>
        String(x.props.class ?? '').includes('section-link-name')
      );
    return link ? flat(nameOf(link)) : null;
  };
  t.deepEqual(
    [
      await navFor('United States', 'sole-proprietor'),
      await navFor('United States', 'c-corp'),
      await navFor('United States', 'nonprofit'),
      await navFor('Vietnam', 'tt133'),
    ],
    [en()['nav.scheduleC'], null, null, null],
    'in Reports for a US sole proprietor only'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [
      cred.viewerMayOpen('schedule-c'),
      nav.ROUTE_TITLES['schedule-c'],
      cred.readText((k) => en()[k] ?? k, {
        id: 'r1',
        credential: 'c1',
        credentialKind: 'approver',
        at: '2026-12-09T00:00:00Z',
        route: 'schedule-c-summary',
        path: '/api/view/schedule-c-summary',
        query: { year: '2026' },
        kind: { view: 'schedule-c-summary', params: {} },
      } as Any),
    ],
    [true, 'scheduleC.title', en()['nav.scheduleC']],
    'a viewer opens it (lead’s decision, v2); the tab’s title; a named approver’s read in words'
  );
});

test('task 99 6: the words, in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('scheduleC.') || k === 'nav.scheduleC'
  );
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    t.deepEqual(
      keys.filter((k) => w[k] === undefined),
      [],
      `${lang}: every word of the page`
    );
    t.deepEqual(
      keys.filter(
        (k) => w[k] && params(w[k]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
  }
  for (const lang of ['en', 'vi', 'pl'] as const)
    t.deepEqual(
      SCHEDULE_C_SHOP.lines
        .map((l) => l.line)
        .filter((l) => !words(lang)[`scheduleC.line.${l}`]),
      [],
      `${lang}: words for every line`
    );
  t.deepEqual(
    SCHEDULE_C_SHOP.lines
      .map((l) => [l.line, l.label])
      .filter(([l, label]) => en()[`scheduleC.line.${l}`] !== label),
    [],
    'en: each line’s words are the label as printed'
  );
  t.ok(
    en()['scheduleC.preview'].startsWith(SCHEDULE_C_CONSULTANT.statusNote),
    'en: the preview sentence starts with the tool’s own'
  );
});

test('task 99: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

// ui r155 (a reversed run, after verifier-2 r115 S3-2): signed out, the
// language and the globals as before, so the next file isn't this
// Vietnamese company's (testNavSections showed its /einvoices).
test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
