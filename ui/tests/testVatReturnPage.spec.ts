/**
 * ui r141 (lead, team/lead/handoffs/ui-r141-vat-return-page.md), #109 part
 * 1: Vietnam's VAT return 01/GTGT page, on the view `GET /api/view/vat-return`
 * (agent r182), the server mocked, on synthetic returns only
 * (ui/gallery/sample/vatReturn.ts; shared rule 9: every token a stand-in).
 * - the period: a month or a quarter (the declares choice), in the address;
 *   before 2026-07 the view's refusal said in words;
 * - the form's indicators in its own order, numbers and printed labels
 *   (en/pl words under them, vi the label alone);
 * - [32]/[33] marked when from a secondary source; what isn't filled;
 * - the ledger tie, each difference named with its entry;
 * - the preview sentence on top, always (a refusal and an error too);
 * - Print (the browser's) and the CSV, plain, in the form's order;
 * - the link in Reports for a Vietnamese company only; a viewer reads it.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as terms from '../src/lib/fctChoices';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  VAT_RETURN_CHANGED,
  VAT_RETURN_TOO_LITTLE,
  VAT_RETURN_NOTHING,
  VAT_RETURN_USD_FCT,
  VAT_RETURN_OCTOBER,
  VAT_RETURN_ORDER,
  VAT_RETURN_Q3,
  VAT_RETURN_REFUSAL,
} from '../gallery/sample/vatReturn';
import { FILED_NONE, FILED_UNSAID } from '../gallery/sample/vatFiled';
import { NUMBERS_GIVEN, NUMBERS_PREVIEW } from '../gallery/sample/vatNumbers';
import { UNCLEAR } from '../gallery/sample/vatUnclear427';
import { allNodes, forgetCompiled, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const PAGE = path.join(src, 'pages/VatReturn.vue');
const SHEET = path.join(src, 'components/VatReturnSheet.vue');
const OWNER_TOKEN = 'synthetic-owner-key';

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses() (ui r151, verifier-2 r108 S4-1). */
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
function asOwner(lang: Lang = 'en', country = 'Vietnam') {
  const s = ses();
  s.signIn(OWNER_TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample-vn', name: 'Sample VN (sample)', currency: 'VND' },
    companyView: { companyName: 'Sample VN', currency: 'VND', country },
  });
}

const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const en = () => words('en');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);

/** The view, mocked: what each read asked for, and what it answers. */
let reads: { name: string; query: Record<string, unknown> }[] = [];
let filingReads = 0;
/** issue 235 round 4: the saved frequency the page reads; none by default. */
let filing: () => unknown = () => ({
  choice: 'vatFrequency',
  stretches: [],
  savedOn: null,
  actionId: null,
  fyEndMonth: null,
  today: '2026-12-02',
});
function mocks(answer: (query: Record<string, unknown>) => unknown) {
  const api = {
    view: async (_token: string, name: string, query: Any = {}) => {
      // issue 235 round 4: how often the tax is filed, read on opening
      // (its own list: the return's reads are pinned below).
      if (name === 'tax-filing') {
        filingReads++;
        return { taxFiling: filing() };
      }
      reads.push({ name, query });
      const out = answer(query);
      if (out instanceof Error) throw out;
      return out;
    },
    // Issue 419: the card for the numbers, once they are given.
    vatNumbers: async (_token: string, choice?: Any) => ({
      settings: choice
        ? { vatNumbersPreview: NUMBERS_PREVIEW }
        : { vatNumbers: NUMBERS_GIVEN },
    }),
    setApprovalSettings: async () => ({ changed: true }),
  };
  return {
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => OWNER_TOKEN, handleError },
  };
}
const refusal = () =>
  new ApiError(
    VAT_RETURN_REFUSAL.status,
    VAT_RETURN_REFUSAL.code,
    VAT_RETURN_REFUSAL.message,
    VAT_RETURN_REFUSAL.details
  );
/** The October return for a month, the Q3 one for a quarter. */
const answer = (q: Record<string, unknown>) =>
  String(q.period).includes('Q')
    ? { vatReturn: VAT_RETURN_Q3 }
    : String(q.period) < '2026-07'
    ? refusal()
    : { vatReturn: VAT_RETURN_OCTOBER };

async function sheet(ret = VAT_RETURN_OCTOBER, lang: Lang = 'en') {
  asOwner(lang);
  return mountPage(SHEET, { props: { ret }, mocks: mocks(() => ({})) });
}
const rows = (root: TestNode) =>
  allNodes(root).filter(
    (n) => n.tag === 'tr' && n.props['data-indicator'] !== undefined
  );
const row = (root: TestNode, id: string) =>
  rows(root).find((n) => n.props['data-indicator'] === id);
const valueOf = (root: TestNode, id: string) =>
  flat(allNodes(row(root, id)!).find((n) => n.props['data-test'] === 'value'));
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel || typeof sel.props.onChange !== 'function')
    throw new Error(`no select #${id}`);
  (sel.props.onChange as (e: unknown) => void)({ target: { value } });
  await settle(4);
}

test('issue 455: a link to [37] and [38] is followed once, and leaves the address', async (t) => {
  const focused: Any[] = [];
  const open = async (more: string) => {
    asOwner();
    focused.length = 0;
    const m = await mountPage(PAGE, {
      route: `/vat-return?period=2026-10${more}`,
      mocks: {
        ...mocks((q) => ({ ...(answer(q) as Any), vatFiledPage: FILED_NONE })),
        'lib/fctChoices': {
          ...terms,
          focusTarget: (n: Any) => focused.push(n?.props?.id),
        },
      },
    });
    await settle(8);
    const { query } = m.router.currentRoute.value;
    m.unmount();
    return query;
  };
  t.deepEqual(await open('&to=lines'), { period: '2026-10' }, 'the address');
  t.deepEqual(focused, ['vat-stated-title'], 'the heading, once');
  await open('');
  t.deepEqual(focused, [], 'not without the link');
  t.end();
});

test('ui r141 1: the period: a month or a quarter, the one just ended by default', async (t) => {
  const v = await import('../src/lib/vatReturn');
  t.deepEqual(
    [
      v.lastPeriod('2026-12-09', 'monthly'),
      v.lastPeriod('2026-12-09', 'quarterly'),
      v.lastPeriod('2027-01-15', 'monthly'),
      v.lastPeriod('2027-02-01', 'quarterly'),
    ],
    ['2026-11', '2026-Q3', '2026-12', '2026-Q4'],
    'the month or quarter just ended (across a new year too)'
  );
  t.deepEqual(
    [
      v.switchDeclares('2026-10', 'quarterly'),
      v.switchDeclares('2026-Q3', 'monthly'),
      v.switchDeclares('2026-10', 'monthly'),
    ],
    ['2026-Q4', '2026-09', '2026-10'],
    'switching keeps the time: a month’s quarter, a quarter’s last month'
  );
  t.deepEqual(
    [
      v.vatPeriodOf('2026-10'),
      v.vatPeriodOf('2026-Q4'),
      v.vatPeriodOf('2026-13'),
      v.vatPeriodOf('2026-Q5'),
      v.vatPeriodOf(['2026-10']),
    ],
    ['2026-10', '2026-Q4', null, null, null],
    'the address’s period, or none'
  );
  t.deepEqual(
    [
      v.periodFrom('monthly', '2026', '7'),
      v.periodFrom('quarterly', '2027', '1'),
      v.periodFrom('monthly', '2026', '13'),
    ],
    ['2026-07', '2027-Q1', null],
    'a period from its year and month or quarter'
  );
  t.deepEqual(
    [
      v.vatReturnRefusalKey(refusal()),
      v.vatReturnRefusalKey(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'x', {
          reason: 'VAT_RETURN_NOT_VIETNAM_TT133',
        })
      ),
      v.vatReturnRefusalKey(new ApiError(500, 'INTERNAL', 'x', null)),
    ],
    ['vatReturn.refused.beforeForm', 'vatReturn.refused.notVietnam', null],
    'the view’s refusals, by details.reason, in words; another error is an error'
  );
});

test('ui r141 2: the CSV: plain, in the form’s order', async (t) => {
  const v = await import('../src/lib/vatReturn');
  /** RFC 4180, enough for these: quoted cells, "" inside, CRLF rows. */
  const parse = (csv: string) =>
    csv
      .trimEnd()
      .split('\r\n')
      .map((line) => {
        const cells: string[] = [];
        let cell = '';
        let quoted = false;
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (quoted && c === '"' && line[i + 1] === '"') {
            cell += '"';
            i++;
          } else if (c === '"') quoted = !quoted;
          else if (c === ',' && !quoted) {
            cells.push(cell);
            cell = '';
          } else cell += c;
        }
        return [...cells, cell];
      });
  const oct = parse(v.vatReturnCsv(VAT_RETURN_OCTOBER));
  const head = oct.findIndex((r) => r[0] === 'indicator');
  const body = oct.slice(head + 1);
  t.deepEqual(
    body.map((r) => r[0]),
    VAT_RETURN_ORDER.map((id) => `[${id}]`),
    'every indicator, in the form’s order, by its number'
  );
  t.deepEqual(
    body.find((r) => r[0] === '[26]'),
    ['[26]', 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT', '2000000.00', ''],
    'the printed label (a comma in it, quoted) and the plain value'
  );
  t.deepEqual(
    body.filter((r) => r[3] === 'secondary').map((r) => r[0]),
    ['[32]', '[33]'],
    '[32]/[33] marked secondary'
  );
  t.deepEqual(
    oct.slice(0, 5).map((r) => r[0] + '=' + r[1]),
    [
      'form=01/GTGT',
      'period=2026-10',
      'periodLabel=Tháng 10 năm 2026',
      'currency=VND',
      `preview=${VAT_RETURN_OCTOBER.preview}`,
    ],
    'the form, the period and the preview sentence above'
  );
  const q3 = v.vatReturnCsv(VAT_RETURN_Q3);
  t.ok(
    q3.includes('[36],Thuế GTGT phát sinh trong kỳ,-800000.00,'),
    '[36] negative: "-800000.00", plain'
  );
  t.notOk(/−/.test(q3), 'never the screen’s true minus');
  t.equal(
    parse(v.vatReturnCsv(VAT_RETURN_NOTHING)).find((r) => r[0] === '[21]')?.[2],
    'x',
    '[21] ticked: "x"'
  );
  t.equal(body.find((r) => r[0] === '[21]')?.[2], '', 'not ticked: empty');
  t.equal(
    v.vatReturnFileName(VAT_RETURN_OCTOBER),
    '01GTGT-2026-10.csv',
    'its file name'
  );
});

test('ui r141 3: the sheet: the form’s order, numbers, printed labels and words', async (t) => {
  const s = await sheet();
  t.deepEqual(
    rows(s.root).map((n) => n.props['data-indicator']),
    VAT_RETURN_ORDER,
    'the indicators in the form’s order, [21] to [43]'
  );
  const idCell = (id: string) =>
    allNodes(row(s.root, id)!).find((n) => n.tag === 'th');
  t.deepEqual(
    [flat(idCell('32a')), String(idCell('32a')?.props.class)],
    ['[32a]', 'vat-return-id whitespace-nowrap font-semibold'],
    'live check: [32a] as printed (its own class keeps the table’s capitals off)'
  );
  t.ok(
    /\.vat-return-sheet th\.vat-return-id \{\s*text-transform: none;/.test(
      fs.readFileSync(SHEET, 'utf8')
    ),
    'that class undoes .tbl th’s uppercase'
  );
  const r26 = flat(row(s.root, '26'));
  t.ok(r26.startsWith('[26]'), 'its number, bracketed');
  t.ok(
    r26.includes('Hàng hóa, dịch vụ bán ra không chịu thuế GTGT'),
    'the printed Vietnamese label'
  );
  t.ok(
    r26.includes(en()['vatReturn.line.26']),
    'and its English words under it'
  );
  t.ok(
    allNodes(row(s.root, '26')!).some(
      (n) => n.props.lang === 'vi' && flat(n).startsWith('Hàng hóa')
    ),
    'the printed label marked lang="vi"'
  );
  t.deepEqual(
    [valueOf(s.root, '40a'), valueOf(s.root, '28'), valueOf(s.root, '21')],
    ['3,900,000', '10,100,000', en()['vatReturn.notTicked']],
    'đồng without decimals; [21] not ticked'
  );
  t.ok(
    flat(row(s.root, '27')).includes('[29]+[30]+[32]+[32a]-[32b]'),
    'a computed line shows its printed formula'
  );
  t.ok(
    flat(row(s.root, '22')).includes(en()['vatReturn.source.ledger']),
    '[22] says it is from the ledger'
  );

  // Secondary.
  t.deepEqual(
    rows(s.root)
      .filter((n) => n.props['data-secondary'] === 'true')
      .map((n) => n.props['data-indicator']),
    ['32', '33'],
    '[32]/[33] marked: 8% sales in them'
  );
  const badges = s.byTest('secondary');
  t.deepEqual(
    [badges.length, badges[0]?.props['data-variant'], flat(badges[0])],
    [2, 'warning', en()['vatReturn.secondary']],
    'each with a "Secondary source" badge'
  );
  t.ok(
    s.text('vat-return-secondary').includes('[32], [33]') &&
      s.text('vat-return-secondary').includes('20,000,000') &&
      s.text('vat-return-secondary').includes('1,600,000'),
    'and why: which lines, the 8% net and VAT'
  );

  // Not filled.
  t.deepEqual(
    allNodes(s.one('vat-return-not-filled')!)
      .filter((n) => n.tag === 'li')
      .map((n) => n.props['data-ids']),
    ['23a 24a', '32b', '34a', '37', '38', '39a', '40b'],
    'what the books don’t tell, listed'
  );
  t.ok(
    s
      .text('vat-return-not-filled')
      .includes(`[23a], [24a] ${en()['vatReturn.notFilled.23a']}`),
    'each by its numbers, in the session’s words'
  );

  // The tie.
  const ties = s.one('vat-return-ties');
  t.deepEqual(
    [ties?.props['data-variant'], flat(ties)],
    ['warning', en()['vatReturn.differs']],
    'it differs from the ledger'
  );
  t.deepEqual(
    allNodes(s.one('vat-return-tie')!)
      .filter((n) => n.tag === 'th' && n.props.scope === 'col')
      .map((n) => flat(n))
      .slice(1),
    ['33311 · [28]', '1331 · [24]'],
    'live check: the tie’s columns by account code (fits 390)'
  );
  t.equal(
    s.text('vat-return-accounts'),
    '33311 - Thuế GTGT đầu ra · 1331 - Thuế GTGT được khấu trừ của hàng hóa, dịch vụ',
    'Product/UX S4 3: their names in one line under the table, not on hover only'
  );
  t.deepEqual(
    allNodes(s.one('vat-return-tie')!).filter(
      (n) => n.props.title !== undefined
    ),
    [],
    'nothing said on hover only'
  );
  t.ok(
    s.text('vat-return-tie').includes('33311 · [28]') &&
      s.text('vat-return-tie').includes('10,400,000') &&
      s.text('vat-return-tie').includes('300,000'),
    '33311 against [28], the difference'
  );
  const entries = s.byTest('vat-return-entry');
  t.deepEqual(
    entries.map((n) => [n.props.href, flat(n)]),
    [
      ['/doc/JournalEntry/JV-2026-10-0007', 'JV-2026-10-0007'],
      ['/doc/Payment/PAY-2026-10-0003', 'PAY-2026-10-0003'],
    ],
    'the difference named with its entry (a link), and the settlement left out'
  );
  t.ok(
    s.text('vat-return-differences').includes('33311 300,000, 1331 0'),
    'what it moved on each account'
  );
  t.ok(
    s
      .text('vat-return-settlements')
      .includes(en()['vatReturn.settlement.payment']),
    'the payment, left out'
  );
  t.ok(
    s.text('vat-return-issues').includes('SINV-1042') &&
      s
        .text('vat-return-issues')
        .includes(en()['vatReturn.issue.ledgerDiffers']),
    'what to look at, in words'
  );
  s.unmount();

  const q3 = await sheet(VAT_RETURN_Q3);
  t.deepEqual(
    [
      valueOf(q3.root, '36'),
      valueOf(q3.root, '43'),
      q3.one('vat-return-ties')?.props['data-variant'],
      flat(q3.one('vat-return-ties')),
      q3.byTest('secondary').length,
      q3.one('vat-return-secondary'),
      q3.one('vat-return-differences'),
      q3.one('vat-return-issues'),
    ],
    [
      '−800,000',
      '800,000',
      'success',
      en()['vatReturn.ties'],
      0,
      null,
      null,
      null,
    ],
    'a quarter that ties: the true minus on screen, nothing marked or to look at'
  );
  q3.unmount();

  const nothing = await sheet(VAT_RETURN_NOTHING);
  t.equal(
    valueOf(nothing.root, '21'),
    en()['vatReturn.ticked'],
    '[21] ticked: nothing bought or sold'
  );
  nothing.unmount();

  const vi = await sheet(VAT_RETURN_OCTOBER, 'vi');
  const vi26 = allNodes(row(vi.root, '26')!).filter(
    (n) => n.tag === 'td' || n.tag === 'th'
  );
  t.deepEqual(
    vi26.map((n) => flat(n)),
    ['[26]', 'Hàng hóa, dịch vụ bán ra không chịu thuế GTGT', '2.000.000'],
    'vi: the printed label alone'
  );
  vi.unmount();
  const pl = await sheet(VAT_RETURN_OCTOBER, 'pl');
  t.ok(
    flat(row(pl.root, '26')).includes(words('pl')['vatReturn.line.26']),
    'pl: its Polish words under the label'
  );
  pl.unmount();
});

test('ui r141 4: the page: the view, the preview always on top, the refusal in words', async (t) => {
  asOwner();
  reads = [];
  const page = await mountPage(PAGE, {
    route: '/vat-return?period=2026-10',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads,
    [{ name: 'vat-return', query: { period: '2026-10' } }],
    'reads the vat-return view for the address’s period'
  );
  t.equal(
    page.text('vat-return-preview'),
    en()['vatReturn.preview'],
    'the preview sentence'
  );
  t.ok(page.before('vat-return-preview', 'vat-return-sheet'), 'on top');
  t.ok(page.one('vat-return-sheet'), 'the return');
  t.ok(page.one('csv') && page.one('vat-return-print'), 'CSV and Print');

  // The declares choice.
  await choose(page.root, 'vat-return-declares', 'quarterly');
  t.equal(page.route().query.period, '2026-Q4', 'quarterly: October’s quarter');
  t.deepEqual(
    reads[reads.length - 1],
    { name: 'vat-return', query: { period: '2026-Q4' } },
    'read for the quarter'
  );
  await choose(page.root, 'vat-return-part', '3');
  t.equal(page.route().query.period, '2026-Q3', 'another quarter');
  await choose(page.root, 'vat-return-declares', 'monthly');
  t.equal(page.route().query.period, '2026-09', 'monthly: its last month');

  // Before July 2026.
  await choose(page.root, 'vat-return-part', '06');
  t.equal(page.route().query.period, '2026-06', 'June 2026');
  t.equal(
    page.text('vat-return-refused'),
    en()['vatReturn.refused.beforeForm'],
    'the refusal in words'
  );
  t.notOk(
    page.text('vat-return-refused').includes('VAT_RETURN'),
    'no code in it'
  );
  t.notOk(page.one('vat-return-sheet'), 'no return');
  t.notOk(page.one('csv') || page.one('vat-return-print'), 'nothing to print');
  t.equal(
    page.text('vat-return-preview'),
    en()['vatReturn.preview'],
    'and the preview sentence still on top'
  );
  t.notOk(
    allNodes(page.root).some(
      (n) => n.props.tone === 'error' || n.props['data-tone'] === 'error'
    ) && flat(page.root).includes('BUSINESS_RULE_VIOLATION'),
    'not shown as an error'
  );
  page.unmount();

  // Another error: an error, with the preview.
  reads = [];
  const failing = await mountPage(PAGE, {
    route: '/vat-return?period=2026-10',
    mocks: mocks(
      () => new ApiError(500, 'INTERNAL', 'synthetic failure', null)
    ),
  });
  t.ok(
    // Task ga4: StateBlock's error, in words, without the server's code.
    flat(failing.root).includes('synthetic failure') &&
      !flat(failing.root).includes('INTERNAL'),
    'another error shows as one'
  );
  t.notOk(failing.one('vat-return-refused'), 'not as a refusal');
  t.equal(
    failing.text('vat-return-preview'),
    en()['vatReturn.preview'],
    'the preview sentence there too'
  );
  failing.unmount();

  // ui r185 (core2 r175, words-r185 W7): books kept in another currency:
  // the refusal in words, with the company's currency.
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang);
    const session = ses().session as Any;
    session.companyView = { ...session.companyView, currency: 'USD' };
    const notVnd = await mountPage(PAGE, {
      route: '/vat-return?period=2026-10',
      mocks: mocks(
        () =>
          new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server words', {
            reason: 'VND_RATE_MISSING',
            documents: [{ referenceName: 'SINV-SAMPLE' }],
            count: 1,
          })
      ),
    });
    t.ok(
      notVnd
        .text('vat-return-refused')
        .includes(words(lang)['vatReturn.missingRates.owner']),
      `${lang}: owner asks their agent`
    );
    t.ok(
      notVnd.text('vat-return-refused').includes('SINV-SAMPLE'),
      `${lang}: document named`
    );
    t.notOk(
      notVnd.text('vat-return-refused').includes('set_vnd_rates'),
      `${lang}: no tool name in the reader flow`
    );
    t.notOk(notVnd.one('vat-return-sheet'), `${lang}: no return`);
    notVnd.unmount();
  }
  asOwner();

  // Issue 419: with the card for the numbers only where the server says so.
  const card = async (out: () => unknown) => {
    const shown = await mountPage(PAGE, {
      route: '/vat-return?period=2026-10',
      mocks: mocks(out),
    });
    const there = !!shown.one('vat-numbers');
    shown.unmount();
    return there;
  };
  const noAccounts = (more: object) => () =>
    new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'server words', {
      reason: 'VAT_RETURN_NOT_VIETNAM_TT133',
      ...more,
    });
  t.ok(await card(noAccounts({ numbersMissing: true })), 'refused, with it');
  t.notOk(await card(noAccounts({})), 'refused elsewhere, without');
  const october = { vatReturn: VAT_RETURN_OCTOBER };
  t.ok(
    await card(() => ({ ...october, vatNumbersGiven: true })),
    'given here: they can be taken back'
  );
  t.notOk(await card(() => october), 'any other company');
  const given = await mountPage(PAGE, {
    route: '/vat-return?period=2026-10',
    mocks: mocks(() => ({ ...october, vatNumbersGiven: true })),
  });
  const press = async (id: string) => {
    await (given.one(id) as Any).props.onClick({});
    await settle(6);
  };
  await settle(6);
  await press('vat-numbers-take-back');
  const was = [filingReads, reads.length];
  await press('vat-numbers-save');
  t.deepEqual(
    [filingReads, reads.length],
    was.map((n) => n + 1),
    'all of the page is read again, so nothing on it counts as old'
  );
  given.unmount();

  // No period in the address: the month just ended.
  reads = [];
  const fmt = await import('../src/lib/format');
  const v = await import('../src/lib/vatReturn');
  const plain = await mountPage(PAGE, {
    route: '/vat-return',
    mocks: mocks(answer),
  });
  t.deepEqual(
    reads.map((r) => r.query.period),
    [v.lastPeriod(fmt.today(), 'monthly')],
    'no period: the month just ended'
  );
  plain.unmount();

  // issue 235 round 4 (Product/UX r4 S3-1): a saved quarterly frequency:
  // the last quarter that has ended, read after the frequency, once.
  const tf = await import('../src/lib/taxFiling');
  const stretches = [{ from: '2026-01', months: 3 as const }];
  filing = () => ({
    choice: 'vatFrequency',
    stretches,
    savedOn: '2026-01-05',
    actionId: 'APA-1',
    fyEndMonth: null,
    today: fmt.today(),
  });
  reads = [];
  filingReads = 0;
  const saved = await mountPage(PAGE, {
    route: '/vat-return',
    mocks: mocks(answer),
  });
  const want = tf.lastEndedPeriod(stretches, fmt.today());
  t.deepEqual(
    [reads.map((r) => r.query.period), filingReads],
    [[want ? tf.vatPeriodKey(want) : v.lastPeriod(fmt.today(), 'monthly')], 1],
    'issue 235 r4: a saved frequency: its last ended period, one read of the return'
  );
  t.ok(saved.one('tax-filing'), 'the card under the return');
  t.ok(
    saved.before('vat-return-period', 'tax-filing'),
    'under the period, after the return'
  );
  saved.unmount();
  filing = () => ({
    choice: 'vatFrequency',
    stretches: [],
    savedOn: null,
    actionId: null,
    fyEndMonth: null,
    today: '2026-12-02',
  });
});

test('ui r141 5: Print is the browser’s, of the form only', async (t) => {
  asOwner();
  const g = globalThis as Any;
  let printed = 0;
  // Another spec may have taken its window away: one of our own, then.
  const ownWindow = !g.window;
  if (ownWindow) g.window = { addEventListener() {}, removeEventListener() {} };
  const was = g.window.print;
  g.window.print = () => {
    printed++;
  };
  const page = await mountPage(PAGE, {
    route: '/vat-return?period=2026-10',
    mocks: mocks(answer),
  });
  const added: string[] = [];
  const classList = g.document.body.classList;
  g.document.body.classList = {
    ...classList,
    add: (c: string) => added.push(c),
    remove() {},
  };
  await page.click('vat-return-print');
  t.deepEqual(
    [printed, added],
    [1, ['vat-return-printing']],
    'the print dialog, with the page marked for the print sheet'
  );
  g.document.body.classList = classList;
  g.window.print = was;
  if (ownWindow) delete g.window;
  page.unmount();
  const sheetSrc = fs.readFileSync(SHEET, 'utf8');
  t.ok(
    /@media print \{[^]*body\.vat-return-printing \* \{\s*visibility: hidden;[^]*body\.vat-return-printing \.vat-return-sheet \*/.test(
      sheetSrc
    ),
    'the print sheet keeps only the form'
  );
  t.ok(
    /vat-return-print-only[^]*vatReturn\.preview/.test(sheetSrc),
    'and heads it with the preview sentence'
  );
});

test('ui r141 6: Reports → the VAT return, for a Vietnamese company only; a viewer reads it', async (t) => {
  const navFor = async (country: string) => {
    asOwner('en', country);
    const n = await mountPage(path.join(src, 'components/SectionPage.vue'), {
      // G3 S6: Reports' links are on its own page.
      route: '/reports',
      props: { section: 'nav.reports' },
      mocks: mocks(() => ({})),
    });
    const link = allNodes(n.root).find(
      (x) => x.tag === 'a' && x.props.href === '/vat-return'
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
      await navFor('Vietnam'),
      await navFor('United States'),
      await navFor('India'),
    ],
    [en()['nav.vatReturn'], null, null],
    'in Reports for a Vietnamese company only'
  );
  const cred = await import('../src/lib/credentials');
  const nav = await import('../src/lib/nav');
  t.deepEqual(
    [cred.viewerMayOpen('vat-return'), nav.ROUTE_TITLES['vat-return']],
    [true, 'vatReturn.title'],
    'a viewer opens it; the tab says its title'
  );
});

test('ui r141 8: Product/UX on r141: the order, [41] in words, what to look at, the names, a period not over', async (t) => {
  // S3: the samples in the form's order, as the tool lists its lines.
  const tool = fs.readFileSync(
    path.resolve(__dirname, '../../agent-tools/tools/vatReturn.ts'),
    'utf8'
  );
  const list = tool.slice(
    tool.indexOf('const indicators = ['),
    tool.indexOf('];', tool.indexOf('const indicators = ['))
  );
  const ids = [...list.matchAll(/line\(\s*'(\w+)'/g)].map((m) => m[1]);
  // Issue 403: only with customs declarations, each right after its line.
  t.deepEqual(
    ['23a', '24a'].map((id) => ids[ids.indexOf(id) - 1]),
    ['23', '24']
  );
  t.deepEqual(
    VAT_RETURN_ORDER,
    ids.filter((id) => !['23a', '24a'].includes(id)),
    'S3: the samples (and the gallery) in the form’s order: [32a] after [33], [39a]–[40b] before [40]'
  );
  t.deepEqual(
    VAT_RETURN_ORDER.slice(12, 15),
    ['33', '32a', '34'],
    'by hand: [32a] between [33] and [34]'
  );

  // S4 1: [41]'s formula in the session's words.
  for (const lang of ['vi', 'pl'] as const) {
    const s = await sheet(VAT_RETURN_Q3, lang);
    const f = flat(
      allNodes(row(s.root, '41')!).find(
        (n) => n.props['data-test'] === 'formula'
      )
    );
    t.ok(
      f.startsWith('([36]-[22]+[37]-[38]-[39a]) ≤ 0') &&
        !/given as a positive amount/.test(f) &&
        f.includes(words(lang)['vatReturn.formula.positive']),
      `S4 1: ${lang}: [41]'s formula in ${lang} (${f})`
    );
    s.unmount();
  }
  const odd = {
    ...VAT_RETURN_Q3,
    indicators: VAT_RETURN_Q3.indicators.map((i) =>
      i.id === '41' ? { ...i, formula: '[36] new words' } : i
    ),
  };
  const oddSheet = await sheet(odd, 'vi');
  t.equal(
    flat(
      allNodes(row(oddSheet.root, '41')!).find(
        (n) => n.props['data-test'] === 'formula'
      )
    ),
    '[36] new words',
    'a formula the page doesn’t know: the server’s, as given'
  );
  oddSheet.unmount();

  // S4 2: each invoice a link; ask your accountant.
  const oct = await sheet();
  const issue = allNodes(oct.one('vat-return-issues')!).find(
    (n) => n.props['data-code'] === 'SALES_WITHOUT_VAT_CATEGORY'
  )!;
  t.deepEqual(
    allNodes(issue)
      .filter((n) => n.tag === 'a')
      .map((n) => [n.props.href, flat(n)]),
    [['/doc/SalesInvoice/SINV-1042', 'SINV-1042']],
    'S4 2: each invoice a link to it'
  );
  t.ok(
    flat(issue).includes('ask your accountant which line it belongs on') &&
      !flat(issue).includes('say which line'),
    'and "or ask your accountant which line it belongs on"'
  );
  t.notOk(oct.one('vat-return-not-over'), 'October, over: nothing said');
  oct.unmount();

  // S4 4: a period not over yet says so.
  const open = await sheet({
    ...VAT_RETURN_Q3,
    period: '2099-Q4',
    fromDate: '2099-10-01',
    toDate: '2099-12-31',
  });
  t.equal(
    open.text('vat-return-not-over'),
    'This period ends 2099-12-31; figures can still change.',
    'S4 4: "This period ends …; figures can still change."'
  );
  open.unmount();
});

test('ui r141 7: the words, in en, vi and pl', async (t) => {
  const keys = Object.keys(en()).filter(
    (k) => k.startsWith('vatReturn.') || k === 'nav.vatReturn'
  );
  const params = (s: string) =>
    [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const lang of ['vi', 'pl'] as const) {
    const w = words(lang);
    // Vietnamese uses only "other"; the complete locale-form contract is
    // checked by testApprovalUi, rather than requiring English's "one" key.
    const localizedKey = (key: string) =>
      lang === 'vi' && key.endsWith('.one') ? key.slice(0, -4) + '.other' : key;
    t.deepEqual(
      keys.filter((k) => w[localizedKey(k)] === undefined),
      [],
      `${lang}: every word of the page`
    );
    t.deepEqual(
      keys.filter(
        (k) =>
          w[localizedKey(k)] &&
          params(w[localizedKey(k)]).join() !== params(en()[k]).join()
      ),
      [],
      `${lang}: the same placeholders`
    );
  }
  for (const lang of ['en', 'pl'] as const)
    t.deepEqual(
      [...VAT_RETURN_ORDER, '23a', '24a'].filter(
        (id) => !words(lang)[`vatReturn.line.${id}`]
      ),
      [],
      `${lang}: words for every printed label`
    );
  t.equal(
    en()['vatReturn.preview'],
    VAT_RETURN_OCTOBER.preview,
    'en: the preview sentence is the tool’s own'
  );
});

test('ui r142 5: verifier-2’s r98 S4s: a " in a cell doubled; a period ending today not over', async (t) => {
  const v = await import('../src/lib/vatReturn');
  const quoted = {
    ...VAT_RETURN_OCTOBER,
    indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
      i.id === '22' ? { ...i, label: 'Thuế "kỳ trước", chuyển sang' } : i
    ),
  };
  const csv = v.vatReturnCsv(quoted);
  t.ok(
    csv.includes('"Thuế ""kỳ trước"", chuyển sang"'),
    'a " inside a quoted cell is doubled (RFC 4180)'
  );
  const fmt = await import('../src/lib/format');
  const end = fmt.today();
  const lastDay = await sheet({
    ...VAT_RETURN_Q3,
    period: `${end.slice(0, 7)}`,
    fromDate: `${end.slice(0, 8)}01`,
    toDate: end,
  });
  t.equal(
    flat(lastDay.one('vat-return-not-over')),
    en()['vatReturn.notOver'].replace('{date}', end),
    'a period whose last day is today is not over yet'
  );
  lastDay.unmount();
});

test('v128: USD ledger stays labelled apart from the VND form and changed rates name the document', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang);
    const ret = {
      ...VAT_RETURN_OCTOBER,
      ledger: { ...VAT_RETURN_OCTOBER.ledger, currency: 'USD' },
      vndFrom: {
        asEntered: 1,
        converted: 1,
        documents: [
          {
            referenceType: 'SalesInvoice',
            referenceName: 'SINV-SAMPLE-USD',
            rate: '25555.5',
            source: 'Sample bank current',
            history: [
              { rate: '25000', source: 'Sample bank original' },
              { rate: '25555.5', source: 'Sample bank current' },
            ],
          },
        ],
      },
    };
    const page = await mountPage(SHEET, {
      props: { ret },
      mocks: mocks(() => ({})),
    });
    t.ok(
      page.text('vat-return-vnd-from').includes('VND'),
      `${lang}: VND basis visible`
    );
    t.ok(
      page.text('vat-return-ledger-currency').includes('USD'),
      `${lang}: ledger currency visible`
    );
    const changed = page.text('vat-return-rate-changed').replace(/\s/g, '');
    t.ok(
      changed.includes('SINV-SAMPLE-USD') &&
        changed.includes(
          (await import('../src/lib/format')).num('25000').replace(/\s/g, '')
        ) &&
        changed.includes(
          (await import('../src/lib/format')).num('25555.5').replace(/\s/g, '')
        ) &&
        changed.includes('Samplebankoriginal'),
      `${lang}: changed rate and source named`
    );
    t.ok(
      flat(page.root).includes(words(lang)['vatReturn.col.postedInvoices']),
      `${lang}: tie compares posted invoices`
    );
    const issue = page.one('vat-return-issues');
    t.ok(
      flat(issue).includes('VND'),
      `${lang}: the uncategorised sales figure is marked VND beside the USD check`
    );
    t.notOk(
      words(lang)['vatReturn.notFilled.22'].startsWith('[22]'),
      `${lang}: the carry-forward note does not repeat its printed id`
    );
    const declared = allNodes(page.root).find(
      (n) => n.props['data-row'] === 'declared'
    );
    const fmt = await import('../src/lib/format');
    t.ok(
      flat(declared).includes(
        fmt.amt(ret.ledger.outputVat.declared28, 'USD').replace(/\s+/g, ' ')
      ),
      `${lang}: posted invoice VAT keeps USD cents`
    );
    t.equal(
      allNodes(page.root).filter(
        (n) =>
          n.props['data-test'] === 'source' &&
          flat(n).includes('carriedForwardIn')
      ).length,
      0,
      'no duplicate field-name instruction'
    );
    page.unmount();
  }
  asOwner();
});

test('v128: one bounded missing-rate list, owner asks agent and viewer sees facts only', async (t) => {
  const documents = Array.from({ length: 50 }, (_, i) => ({
    referenceType: i < 35 ? 'SalesInvoice' : 'PurchaseInvoice',
    referenceName: `${i < 35 ? 'SINV' : 'PINV'}-${1001 + i}`,
  }));
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    for (const role of ['approver', 'viewer'] as const) {
      asOwner(lang);
      ses().session.role = role;
      const page = await mountPage(PAGE, {
        route: '/vat-return?period=2026-10',
        mocks: mocks(
          () =>
            new ApiError(400, 'VALIDATION_ERROR', 'agent words', {
              reason: 'VND_RATE_MISSING',
              documents,
              count: 52,
            })
        ),
      });
      const refusal = page.text('vat-return-refused');
      t.ok(refusal.includes('52'), `${lang}/${role}: total count`);
      t.ok(
        page.text('vat-return-more-missing').includes('42'),
        `${lang}/${role}: 42 more after ten`
      );
      t.equal(
        allNodes(page.one('vat-return-missing-documents')!).filter(
          (n: Any) => n.tag === 'li'
        ).length,
        10,
        `${lang}/${role}: ten names`
      );
      t.equal(
        !!page.one('vat-return-rate-action'),
        role === 'approver',
        `${lang}/${role}: only owner gets the way out`
      );
      t.notOk(
        refusal.includes('set_vnd_rates'),
        `${lang}/${role}: no implementation tool name`
      );
      t.notOk(page.one('vat-return-sheet'), 'no partial return');
      page.unmount();
    }
  }
  asOwner();
});

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`ui v128: contractor VND deduction beside USD ledger in ${lang}`, async (t) => {
    const page = await sheet(VAT_RETURN_USD_FCT, lang);
    try {
      const said = textOf(page.root).replace(/\s+/g, ' ');
      t.ok(said.includes('USD'), 'books check says USD');
      t.ok(said.includes('VND'), 'contractor deduction explicitly says VND');
      t.ok(said.includes('JV-FCT-SAMPLE-A'), 'changed payment document linked');
      t.notOk(
        said.includes('Synthetic source deduction differs'),
        'server fallback replaced with session language'
      );
      t.notOk(/\{\w+\}/.test(said), 'localized parameters filled');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r141: teardown', (t) => {
  t.ok(forgetCompiled() > 0, 'compiled SFCs forgotten');
  t.end();
});

test('issue 258: 8% invoices dated after the rate ended: to check, and the sales kept at 8%', async (t) => {
  const invoice = (schemaName: string, name: string, ended: boolean) => ({
    schemaName,
    name,
    party: 'Sample party',
    invoiceDate: '2027-01-05',
    ended,
  });
  let p = await sheet();
  t.equal(p.one('vat-return-cut'), null, 'none: no section');
  p.unmount();
  p = await sheet({
    ...VAT_RETURN_OCTOBER,
    vatCut: {
      invoices: [
        invoice('PurchaseInvoice', 'PINV-1', true),
        invoice('SalesInvoice', 'SINV-1', false),
      ],
    },
  });
  t.ok(p.text('vat-return-cut').includes(en()['vatReturn.cutWhy']));
  t.ok(p.text('vat-return-cut').includes(en()['vatReturn.cutKept']));
  t.match(p.text('vat-return-cut-ended'), /PINV-1/);
  t.doesNotMatch(p.text('vat-return-cut-ended'), /SINV-1/);
  t.match(p.text('vat-return-cut-kept'), /SINV-1/);
  p.unmount();
  t.end();
});

test('issues 289, 291: what changed since earlier versions', async (t) => {
  const changedLines = (p: Awaited<ReturnType<typeof sheet>>) =>
    allNodes(p.one('vat-return-changes-lines')!)
      .filter((n) => n.props['data-line'])
      .map((n) => n.props['data-line']);
  let p = await sheet();
  t.equal(p.one('vat-return-changes'), null, 'nothing differs: no block');
  t.equal(p.one('earlier-period-changed'), null);
  p.unmount();

  p = await sheet(VAT_RETURN_TOO_LITTLE);
  const all = flat(p.root);
  t.ok(
    all.indexOf('have changed') < all.indexOf('Giá trị hàng hóa'),
    'before the form'
  );
  t.equal(changedLines(p).length, 9, 'nine lines: all of them');
  t.equal(p.one('vat-return-changes-count'), null);
  t.match(p.text('vat-return-changes'), /The figures for October 2026/);
  t.match(p.text('vat-return-changes'), /version 0\.4\.42 would have shown/);
  t.match(
    p.text('vat-return-changes-now'),
    /1,000,000.* too little VAT was declared for October 2026/
  );
  t.equal(valueOf(p.root, '40'), '3,900,000', 'the form: the new figure alone');
  t.match(
    String(p.one('vat-return-changes')!.props.class),
    /vat-return-no-print/,
    'not on paper'
  );
  p.unmount();

  p = await sheet(VAT_RETURN_CHANGED);
  t.deepEqual(
    changedLines(p),
    ['22', '24', '25', '32', '33', '40'],
    'twelve lines: the key ones, and a changed [22]'
  );
  t.match(p.text('vat-return-changes-count'), /6 of 12 changed lines/);
  p.click('vat-return-changes-all');
  await settle(4);
  t.equal(changedLines(p).length, 12, 'Show all');
  t.match(p.text('vat-return-changes-earlier'), /note under it/);
  t.match(p.text('vat-return-changes-now'), /corrected in different returns/);
  t.match(
    flat(row(p.root, '22')),
    /use \[43\] of the return for the period just before this one, as you first filed it/,
    'the note is under [22]'
  );
  t.match(p.text('vat-return-issues'), /An earlier period has changed/);
  t.match(p.text('vat-return-changes-why'), /All invoices: 12/, 'a fold');
  p.unmount();

  // The accounts behind [22] and the tie, when there are more than 1331.
  const { inputVat } = VAT_RETURN_OCTOBER.ledger;
  p = await sheet({
    ...VAT_RETURN_OCTOBER,
    indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
      i.id === '22'
        ? { ...i, source: 'ledger', otherAccounts: ['1332 - X', '1388 - Y'] }
        : i
    ),
    ledger: {
      ...VAT_RETURN_OCTOBER.ledger,
      inputVat: { ...inputVat, otherAccounts: ['1332 - X'] },
    },
  });
  t.match(
    flat(row(p.root, '22')),
    /From the ledger \(1331 \+ 1332 \+ 1388 less 33311/
  );
  t.match(p.text('vat-return-tie'), /1331 \+ 1332 · \[24\]/);
  t.match(p.text('vat-return-accounts'), /· 1331 - .* · 1332 - X/);
  p.unmount();

  // Issue 296: and the account that holds sales VAT for 33311.
  const { outputVat } = VAT_RETURN_OCTOBER.ledger;
  p = await sheet({
    ...VAT_RETURN_OCTOBER,
    indicators: VAT_RETURN_OCTOBER.indicators.map((i) =>
      i.id === '22'
        ? { ...i, source: 'ledger', heldOutputAccounts: ['3388 - Z'] }
        : i
    ),
    ledger: {
      ...VAT_RETURN_OCTOBER.ledger,
      outputVat: { ...outputVat, otherAccounts: ['3388 - Z'] },
    },
  });
  t.match(
    flat(row(p.root, '22')),
    /From the ledger \(1331 less 33311 \+ 3388 the day before/
  );
  t.match(p.text('vat-return-tie'), /33311 \+ 3388 · \[28\]/);
  t.match(p.text('vat-return-accounts'), /3388 - Z · 1331 - /);
  p.unmount();

  // Issue 299: what earlier versions counted for these sales, and what it is.
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    p = await sheet(
      {
        ...VAT_RETURN_TOO_LITTLE,
        issues: [
          {
            code: 'SALES_BESIDE_CHARGE',
            documents: ['SINV-1201'],
            netBefore: '10666667.00',
            vatBefore: '-1000000.00',
            net: '10000000.00',
            vat: '1000001.00',
            message: 'from the server',
          },
        ],
        changes: {
          ...VAT_RETURN_TOO_LITTLE.changes!,
          causes: [{ why: 'besideCharge', documents: ['SINV-1201'] }],
        },
      },
      lang
    );
    const said = flat(p.root).replace(/[.,\s\u00a0\u202f]/g, '');
    t.ok(
      ['10666667', '1000000', '10000000', '1000001'].every((n) =>
        said.includes(n)
      ),
      `${lang}: the value before and now, and the VAT now`
    );
    t.doesNotMatch(flat(p.root), /from the server|[{}]|vatReturn\./, lang);
    t.match(flat(p.root), /SINV-1201/, 'linked');
    p.unmount();
    p = await sheet(
      {
        ...VAT_RETURN_TOO_LITTLE,
        issues: [
          {
            code: 'SALES_BESIDE_CHARGE',
            documents: ['SINV-1201'],
            net: '123456789.00',
            vat: '10500000.00',
            linesOnly: true,
            message: 'from the server',
          },
        ],
      },
      lang
    );
    t.equal(
      flat(p.root)
        .replace(/[.,\s\u00a0\u202f]/g, '')
        .split('123456789').length,
      2,
      `${lang}: the same total is said once`
    );
    t.doesNotMatch(flat(p.root), /from the server|[{}]|vatReturn\./, lang);
    p.unmount();
  }

  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    for (const effect of [
      'tooLittle',
      'tooMuch',
      'tooMuchSales',
      'carried',
      'both',
      'selfPaid',
    ] as const) {
      p = await sheet(
        {
          ...VAT_RETURN_TOO_LITTLE,
          changes: {
            ...VAT_RETURN_TOO_LITTLE.changes!,
            effect,
            ...(effect === 'selfPaid' ? { otherChanges: true as const } : {}),
            ...(effect === 'both' ? { paidMonthToo: true as const } : {}),
            carried: { before: '1.00', now: '2.00' },
          },
        },
        lang
      );
      t.doesNotMatch(
        p.text('vat-return-changes'),
        /[{}]|vatReturn\./,
        `${lang} ${effect}: whole words`
      );
      // Issue 296: the month the customer paid, only when it was held.
      t.equal(!!p.text('vat-return-changes-paid'), effect === 'both');
      p.unmount();
    }
  }
  // The return where the difference begins, with a link to it.
  p = await sheet({
    ...VAT_RETURN_OCTOBER,
    issues: [
      {
        code: 'FILED_WITH_OLDER_22',
        period: '2026-08',
        before: '4100000.00',
        now: '1100000.00',
        reasons: [{ why: 'twice', amount: '3000000.00' }],
        message: 'from the server',
      },
    ],
  });
  t.match(p.text('vat-return-issue-open'), /Open the return for August 2026/);
  t.match(
    JSON.stringify(p.one('vat-return-issue-open')!.props),
    /vat-return.*2026-08/,
    'to its page'
  );
  p.unmount();

  // Recorded as filed with other figures: the record is said, no version.
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    for (const as of ['before', 'other'] as const) {
      p = await sheet(
        {
          ...VAT_RETURN_TOO_LITTLE,
          changes: {
            ...VAT_RETURN_TOO_LITTLE.changes!,
            recorded: {
              as,
              filed: { 40: '1234567.00', 43: '0.00' },
              now: { 40: '7654321.00', 43: '0.00' },
            },
          },
        },
        lang
      );
      const said = p.text('vat-return-changes');
      t.match(
        said,
        /1[.,\s]234[.,\s]567.*7[.,\s]654[.,\s]321/s,
        `${lang} ${as}`
      );
      t.doesNotMatch(
        said,
        /0\.4\.42|[{}]|vatReturn\./,
        'no version, whole words'
      );
      t.equal(p.one('vat-return-changes-lines'), null, 'no lines of a version');
      const now = p.text('vat-return-changes-now');
      if (lang === 'en')
        t.match(now, as === 'other' ? /Compare these/ : /too little VAT/);
      t.ok(now, 'what to do');
      p.unmount();
    }
  const v = await import('../src/lib/vatReturn');
  t.equal(
    v.vatReturnCsv(VAT_RETURN_CHANGED),
    v.vatReturnCsv(VAT_RETURN_OCTOBER),
    'the CSV: only the new figures'
  );
  t.equal(
    v.vatPeriodWords('2026-Q4', 'en', (n, y) => `Quarter ${n}/${y}`),
    'Quarter 4/2026'
  );

  asOwner();
  for (const [ret, shown] of [
    [VAT_RETURN_OCTOBER, false],
    [VAT_RETURN_CHANGED, true],
  ] as const) {
    const page = await mountPage(PAGE, {
      mocks: mocks(() => ({ vatReturn: ret })),
      route: { name: 'vat-return', query: { period: '2026-10' } },
    } as Any);
    await settle(6);
    t.equal(!!page.one('vat-return-changed-cue'), shown, 'beside the export');
    page.unmount();
  }
  t.end();
});

test('issue 427 ui: what can’t be told of old returns, month by month', async (t) => {
  const { unclear, wrong, papers } = UNCLEAR as Any;
  const months = (p: Any) =>
    allNodes(p.root).filter(
      (n) => n.props['data-test'] === 'vat-unclear-month'
    );
  const linkOf = (n: TestNode) =>
    allNodes(n).find((x) => x.props['data-test'] === 'vat-unclear-open');
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const p = await sheet({ ...VAT_RETURN_OCTOBER, issues: unclear }, lang);
    const all = months(p);
    t.deepEqual(
      all.map((n) => n.props['data-period']),
      ['2026-07', '2026-08', '2026-09', '2026-08'],
      `${lang}: each month its own item`
    );
    t.doesNotMatch(flat(p.root), /[{}]|vatReturn\.unclear/, 'whole words');
    t.equal(
      all.filter((n) => allNodes(n).some((x) => x.tag === 'details')).length,
      4,
      'with several, the long text is folded'
    );
    const short = allNodes(all[0]).find(
      (n) => n.props['data-test'] === 'vat-unclear-short'
    );
    t.match(flat(short), /90[.,\s]000[.,\s]000/, 'the amount is in sight');
    p.unmount();
  }
  let p = await sheet({ ...VAT_RETURN_OCTOBER, issues: unclear });
  const links = months(p).map((n) => linkOf(n));
  t.match(flat(links[0]), /Open the return for July 2026/);
  t.match(flat(links[1]), /Say of each sale for August 2026/);
  t.match(flat(links[3]), /Say which \[22\] was filed for August 2026/);
  t.match(JSON.stringify(links[3]!.props), /period=2026-08&(amp;)?ask=22/);
  p.unmount();

  p = await sheet({ ...VAT_RETURN_OCTOBER, issues: [unclear[1]] });
  t.notOk(allNodes(p.root).some((n) => 'data-print-open' in n.props));
  t.match(flat(months(p)[0]), /Look at \[22\] on the return you filed/);
  p.unmount();
  p = await sheet({ ...VAT_RETURN_OCTOBER, issues: wrong });
  t.notOk(linkOf(months(p)[0]), 'no page before July 2026');
  t.ok(linkOf(months(p)[1]));
  p.unmount();
  // Papers one by one: by name, never an amount, nor 0.
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    p = await sheet({ ...VAT_RETURN_OCTOBER, issues: papers }, lang);
    const all = months(p);
    t.equal(all.length, 7, `${lang}: papers, bills, and a wrong [22]`);
    for (const n of all) {
      const short = allNodes(n).find(
        (x) => x.props['data-test'] === 'vat-unclear-short'
      );
      t.doesNotMatch(flat(short), /[{}]|vatReturn\.unclear|\b0\b/, 'whole');
    }
    t.match(flat(all[2]), /SINV-1003, SINV-1004/);
    p.unmount();
  }
  p = await sheet({ ...VAT_RETURN_OCTOBER, issues: papers });
  const ways = months(p).map((n) => linkOf(n));
  t.notOk(ways[0], 'papers before July 2026: no page');
  t.match(flat(ways[1]), /Open the return for July 2026/);
  t.match(flat(ways[2]), /Say of each sale for August 2026/);
  t.match(flat(ways[3]), /Open the return for October 2026/, 'the missing one');
  t.match(JSON.stringify(ways[3]!.props), /period=2026-10/);
  t.match(flat(ways[4]), /Open the return for October 2026/, 'nothing to say');
  const stays = allNodes(months(p)[4]).find(
    (x) => x.props['data-test'] === 'vat-unclear-short'
  );
  t.match(flat(stays), /so this notice stays/, 'without opening the details');
  t.match(flat(months(p)[4]), /This notice stays/);
  t.match(flat(months(p)[4]), /: PINV-1001\./, 'its bills in the details');
  t.match(flat(ways[5]), /Open the return for November 2026/);
  t.match(
    flat(months(p)[5]),
    /Bills or debit notes entered or cancelled after the first return: compare/
  );
  t.match(flat(months(p)[5]), /: PINV-1002\./, 'nothing but bills');
  t.deepEqual(
    months(p).map((n) =>
      allNodes(n).some((x) => x.props['data-test'] === 'vat-unclear-bills')
    ),
    [false, false, false, false, true, false, false],
    'its own short line where another one comes first'
  );
  p.unmount();
  // More on credit notes: never as if tax were missing.
  const two = (whys: string[], vat: string) =>
    whys.map((why) => ({
      ...{ code: 'SALES_VAT_MAYBE_NOT_FILED', message: '' },
      say: [{ words: { en: 'x', vi: 'x', pl: 'x' }, amounts: {} }],
      periods: [{ period: '2026-Q2', vat, why }],
    }));
  for (const [vat, words] of [
    ['50000.00', [/50,000 on accounts.*isn’t on/, /of VAT on sales/]],
    ['-50000.00', [/Credit notes with 50,000/, /Credit notes took 50,000/]],
  ] as const) {
    p = await sheet({
      ...VAT_RETURN_OCTOBER,
      issues: two(['said', 'before'], vat),
    });
    const [said, before] = months(p).map((n) => flat(n));
    t.match(said, words[0]);
    t.match(before, words[1]);
    t.match(before, /up to the end of .*Q?2.*2026/, 'by its name');
    p.unmount();
  }
  // Words that this page can't divide by month are shown as they are.
  p = await sheet({
    ...VAT_RETURN_OCTOBER,
    issues: [{ ...unclear[0], periods: [] }],
  });
  t.equal(months(p).length, 0);
  t.match(flat(p.root), /Pacioli can’t tell whether it was on the return/);
  p.unmount();
});

test('issue 444 ui: papers that a corrected return may lack', async (t) => {
  asOwner();
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const issues = UNCLEAR.late as Any;
    const p = await sheet({ ...VAT_RETURN_OCTOBER, issues }, lang);
    const of = (name: string) =>
      allNodes(p.root).filter((n) => n.props['data-test'] === name);
    const [first, second] = of('vat-unclear-month').map((n) => flat(n));
    t.match(first, /SINV-1006, PINV-1003/, `${lang}: by name`);
    t.match(second, /SINV-1007/);
    const short = of('vat-unclear-short').map((n) => flat(n));
    t.equal(short.length, 2, `${lang}: a short line each`);
    t.doesNotMatch(short.join(), /[{}]|vatReturn\.unclear/, 'whole words');
    t.equal(of('vat-unclear-open').length, 2, 'and the way to that return');
    p.unmount();
    // Alone it is open: what it is, what to do, why, and when it ends.
    const [all] = issues;
    const alone = {
      ...all,
      ...{ periods: all.periods.slice(0, 1), say: all.say.slice(0, 4) },
    };
    const q = await sheet({ ...VAT_RETURN_OCTOBER, issues: [alone] }, lang);
    const lines = allNodes(q.root)
      .filter((n) => n.props['data-test'] === 'vat-unclear-full')
      .map((n) => flat(n));
    t.equal(lines.length, 4, `${lang}: a paragraph each`);
    t.match(lines[0], /SINV-1006/, 'the facts first');
    q.unmount();
  }
});

test('issue 427 ui: from the notice to the question', async (t) => {
  asOwner();
  const its = {
    ...{ of: 'in22/2026-10', period: '2026-10', way: 'against', beside: 1 },
    ...{ most: '90000.00', left: '90000.00', on: [] },
    in22: { shown: '320000.00', filed: '230000.00' },
    places: { can: ['own', 'none'], unrecorded: [] },
  };
  const base = JSON.parse(JSON.stringify(FILED_UNSAID)) as Any;
  const p = await mountPage(PAGE, {
    route: '/vat-return?period=2026-11',
    mocks: mocks((q) => ({
      vatReturn: VAT_RETURN_OCTOBER,
      vatFiledPage: {
        ...{ ...base, period: q.period },
        now: { ...base.now, canBe: q.period === '2026-10' ? [its] : [] },
      },
    })),
  });
  await settle(8);
  const form = () =>
    allNodes(p.root).filter(
      (n) => n.props['data-test'] === 'vat-filed-place-save'
    ).length;
  t.equal(form(), 0);
  await p.push('/vat-return?period=2026-10&ask=22');
  await settle(12);
  t.equal(form(), 1, 'the form is open there');
  t.deepEqual(p.route().query, { period: '2026-10' }, 'and only once');
  const select = () =>
    allNodes(p.root).find(
      (n) => n.props['data-test'] === 'vat-filed-place-at'
    )!;
  (select().props.onChange as (e: unknown) => void)({
    target: { value: 'none' },
  });
  await settle(4);
  const value = () => select().props.value;
  t.equal(value(), 'none');
  await p.push('/vat-return?period=2026-10&ask=22');
  await settle(12);
  t.equal(value(), 'none', 'the link again: what was chosen stays');
  t.deepEqual(p.route().query, { period: '2026-10' });
  await p.push('/vat-return?period=2026-11');
  await settle(8);
  t.equal(form(), 0, 'not on another month');
  p.unmount();
});

test('cleanup: signed out; the globals this spec added taken back (ui r151, verifier-2 r108 S4-1)', (t) =>
  takeBack(t, before, shared));
