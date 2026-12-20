/**
 * Pacioli (issue 111 C2, task vn11), on synthetic data only, with the API
 * mocked: the forms page's In VND (Product/UX 18).
 * - Offered on B01-DN, B02-DN and B03-DN to a Vietnamese company on
 *   Circular 99 keeping its books in another currency; the choice is in
 *   the address and kept across the three.
 * - In VND the bar is a choice of fiscal years that have ended; the year's
 *   rates are asked in the form's place until they are complete; then the
 *   form is read with the saved rates, in whole đồng, under the page's own
 *   rates line.
 * - What is typed is read in the page's language, read back, and kept
 *   while the page is open; a refusal is shown at its field; leaving with
 *   rates typed asks first.
 */
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { day } from '../src/lib/format';
import { mountPage, settle } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAGE = path.resolve(__dirname, '../src/pages/StatutoryForms.vue');
const TOKEN = 'synthetic-owner-key';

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
function as(
  lang: Lang,
  o: { currency?: string; type?: string; who?: 'owner' | 'viewer' } = {}
) {
  const s = ses();
  if (o.who === 'viewer')
    s.signIn('pacioli-viewer-synthetic', 'Sample Viewer', 'viewer', null, null);
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  const currency = o.currency ?? 'USD';
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency,
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (sample)',
      currency,
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: o.type ?? 'tt99',
    },
  });
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

/* ---- the server, faked ---- */

const YEARS = [
  { fromDate: '2025-01-01', toDate: '2025-12-31' },
  { fromDate: '2024-01-01', toDate: '2024-12-31' },
];
const NEEDS = [
  { input: 'closingRate', words: 'x', forms: ['VN-B01-DN'] },
  { input: 'averageRate', words: 'x', forms: ['VN-B01-DN', 'VN-B02-DN'] },
  {
    input: 'spotRates',
    words: 'x',
    date: '2025-03-01',
    usd: '10000.00',
    forms: ['VN-B01-DN'],
  },
  {
    input: 'equityAtStart',
    words: 'x',
    account: '41111',
    usd: '5000.00',
    forms: ['VN-B01-DN'],
  },
];
const keyOf = (n: Any) => `${n.input}|${n.date ?? n.account ?? n.key ?? ''}`;
let saved: Map<string, string>;
let posts: Any[];
let views: Any[];
let reads: Any[];
let refuse: Error | null;
/** Issue 111 C3: marks on a value in force (fromStatement, workedOut). */
let marks: Map<string, Any>;
/** Issue 111 C3: the year short of rates that stops the chain. */
let stops: Any = null;
function rates(q: Any) {
  views.push(q);
  const fy = String(q.fiscalYear).slice(0, 4);
  const year = { fromDate: `${fy}-01-01`, toDate: `${fy}-12-31` };
  const missing = NEEDS.filter((n) => !saved.has(keyOf(n))).map((n) =>
    stops && n.input === 'equityAtStart' ? { ...n, chainStops: stops } : n
  );
  return {
    vndStatementRates: {
      fiscalYear: year,
      ended: fy < '2026',
      years: YEARS,
      firstEnds: null,
      booksCurrency: 'USD',
      needs: NEEDS,
      missing,
      complete: missing.length === 0,
      forms: [],
      saved: {
        used: [...saved].map(([k, value]) => {
          const [input, key] = k.split('|');
          const m = marks.get(k) ?? {};
          return {
            input,
            key,
            value,
            savedOn: m.fromStatement ? null : '2026-01-10',
            ...m,
          };
        }),
        savedOn: saved.size ? '2026-01-10' : null,
        replacedOn: null,
        earlier: [],
      },
    },
  };
}
function save(body: Any) {
  posts.push(body.vndStatementRates);
  if (refuse) throw refuse;
  const b = body.vndStatementRates;
  for (const k of ['closingRate', 'averageRate'])
    if (k in b) {
      if (b[k] === null) saved.delete(`${k}|`);
      else saved.set(`${k}|`, b[k]);
    }
  for (const s of b.spotRates ?? []) saved.set(`spotRates|${s.date}`, s.rate);
  for (const e of b.equityAtStart ?? [])
    saved.set(`equityAtStart|${e.account}`, e.amount);
  return {
    settings: {},
    vndStatementRatesRequest: {
      fiscalYear: { fromDate: b.fiscalYear, toDate: '2025-12-31' },
      changed: true,
      actionId: 'APA-0711',
      words: 'synthetic',
    },
  };
}
const summary = (id: string, kind: string) => ({
  id,
  country: 'Vietnam',
  name: { local: `Mẫu ${id}`, en: `Form ${id}` },
  basis: 'Thông tư 99/2025/TT-BTC',
  kind,
  columns: [],
  status: 'preview',
  statusNote: null,
  applies: true,
});
const LIST = {
  statutoryForms: {
    asOf: '2026-06-30',
    organizationType: 'tt99' as string,
    count: 4,
    forms: [
      summary('VN-B01-DN', 'position'),
      summary('VN-B02-DN', 'period'),
      summary('VN-B03-DN', 'period'),
      summary('VN-B09-DN', 'period'),
    ],
  },
};
function form(q: Any) {
  reads.push(q);
  const t = q.translation ? JSON.parse(q.translation) : null;
  return {
    statutoryForm: {
      form: { ...summary(q.form, q.asOf ? 'position' : 'period') },
      currency: t ? 'VND' : 'USD',
      columns: [
        { key: 'current', label: { local: 'Số cuối năm', en: 'Year end' } },
      ],
      lines: [
        {
          code: '110',
          label: { local: 'Tiền', en: 'Cash' },
          level: 1,
          note: null,
          source: { kind: 'accounts', accounts: ['111'] },
          amounts: { current: t ? '393000000.00' : '15000.00' },
          trace: [],
        },
      ],
      checks: [],
      coverage: { unmapped: [], overlapping: [], oneSided: [] },
      leftOut: [],
      warnings: [],
      ...(t
        ? {
            translation: {
              from: 'USD',
              to: 'VND',
              header: 'Presented in VND, translated from the books in USD.',
              rates: 'English only',
              input: {
                closingRate: saved.get('closingRate|'),
                openingRate: saved.get('openingRate|'),
                averageRate: saved.get('averageRate|'),
                spotRates: [
                  {
                    date: '2025-03-01',
                    rate: saved.get('spotRates|2025-03-01'),
                  },
                ],
                equityAtStart: [
                  {
                    account: '41111',
                    amount: saved.get('equityAtStart|41111'),
                  },
                ],
              },
              saved: {
                savedOn: '2026-01-10',
                replacedOn: null,
                used: [...marks].map(([k, m]) => ({
                  ...m,
                  value: saved.get(k),
                })),
              },
            },
          }
        : {}),
      csv: `${q.form},synthetic`,
    },
  };
}
let focused: string[] = [];
let names: string[] = [];
async function open(route: string) {
  posts = [];
  views = [];
  reads = [];
  focused = [];
  names = [];
  const page = await mountPage(PAGE, {
    route,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async (_tk: string, name: string, q: Any) =>
            name === 'statutory-forms'
              ? {
                  statutoryForms: {
                    ...LIST.statutoryForms,
                    organizationType:
                      ses().session.companyView?.organizationType ?? 'tt99',
                  },
                }
              : name === 'vnd-statement-rates'
              ? rates(q)
              : form(q),
          setApprovalSettings: async (_tk: string, body: Any) => save(body),
          formPdf: async () => ({ bytes: new Uint8Array() }),
        },
        token: () => TOKEN,
        handleError: (e: unknown) =>
          e instanceof ApiError ? e.message : String(e),
      },
      'lib/download': {
        downloadBytes: (_b: unknown, name: string) => void names.push(name),
        downloadText: (_x: string, name: string) => void names.push(name),
        fileText: (x: string) => x,
      },
    },
  });
  await settle(12);
  const d = (globalThis as Any).document;
  d.getElementById = (id: string) =>
    id === 'app' ? null : { focus: () => focused.push(id) };
  return page;
}
type Page = Awaited<ReturnType<typeof open>>;
const fire = async (p: Page, id: string, event: string, e: unknown = {}) => {
  const h = p.one(id)?.props[event];
  if (typeof h !== 'function') throw new Error(`no ${event} on ${id}`);
  await (h as (e: unknown) => unknown)(e);
  await settle(12);
};
const type = (p: Page, key: string, value: string) =>
  fire(p, `vnd-input-${key}`, 'onInput', { target: { value } });
const B01_VND = '/forms?form=VN-B01-DN&to=2026-06-30&currency=VND';
const fresh = () => {
  saved = new Map();
  marks = new Map();
  stops = null;
  refuse = null;
};

test('Q1: offered on B01–B03 to Circular 99 books kept in another currency only; in the address', async (t) => {
  fresh();
  as('en');
  let p = await open('/forms?form=VN-B01-DN&to=2026-06-30');
  try {
    t.deepEqual(
      [
        p.text('form-currency-books'),
        p.one('form-currency-books')?.props['aria-pressed'],
        p.text('form-currency-vnd'),
      ],
      ['USD', 'true', 'VND'],
      'the books’ currency pressed'
    );
    await fire(p, 'form-currency-vnd', 'onClick');
    t.equal(p.route().query.currency, 'VND', 'the choice in the address');
    await p.push('/forms?form=VN-B09-DN&to=2026-06-30&currency=VND');
    t.notOk(p.one('form-currency'), 'not on another form');
    t.equal(p.route().query.currency, 'VND', 'hidden, not cleared');
    t.ok(p.one('form-bar'), 'the bar as before there');
  } finally {
    p.unmount();
  }
  for (const [o, why] of [
    [{ currency: 'VND' }, 'books kept in VND'],
    [{ type: 'tt133' }, 'Circular 133'],
  ] as const) {
    as('en', o);
    p = await open('/forms?form=VN-B01-DN&to=2026-06-30');
    t.notOk(p.one('form-currency'), `not offered: ${why}`);
    p.unmount();
  }
  t.end();
});

test('S2-1, Q2: in VND, the ended years; the year’s rates asked in the form’s place, nothing read before they are complete', async (t) => {
  fresh();
  as('en');
  const p = await open(B01_VND);
  try {
    t.notOk(p.one('form-bar'), 'no date bar');
    t.equal(
      p.route().query.year,
      '2025-01-01',
      'the latest ended year (2026 hasn’t)'
    );
    t.equal(p.one('form-vnd-year')?.props.value, '2025-01-01');
    t.deepEqual(
      views.map((v) => v.fiscalYear),
      ['2026-06-30', '2025-01-01'],
      'asked for the bar’s day, then for the year shown'
    );
    t.deepEqual(reads, [], 'the form isn’t read yet');
    t.deepEqual(
      [p.one('csv'), p.one('form-pdf')],
      [null, null],
      'nothing to download yet'
    );
    t.deepEqual(
      [
        'closingRate|',
        'averageRate|',
        'spotRates|2025-03-01',
        'equityAtStart|41111',
      ].map((k) => !!p.one(`vnd-input-${k}`)),
      [true, true, true, true],
      'a field for each of the year’s needs, the three forms’ together'
    );
    t.equal(p.text('vnd-rates-after'), '4 still missing after this save.');
  } finally {
    p.unmount();
  }
  t.end();
});

test('S2-3, Q4, S3-3: typed in Vietnamese, read back; part saved; then all; the form in đồng under the page’s own rates line', async (t) => {
  fresh();
  as('vi');
  const m = words('vi');
  const p = await open(B01_VND);
  try {
    await type(p, 'closingRate|', '26.200');
    t.equal(
      p.text('vnd-read-closingRate|'),
      m['forms.vnd.read.rate']
        .replace('{rate}', '26.200')
        .replace('{usd}', '1.000,00')
        .replace('{from}', 'USD')
        .replace('{dong}', '26.200.000'),
      'read back: 1,000 USD at it'
    );
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(
      posts,
      [{ fiscalYear: '2025-01-01', closingRate: '26200' }],
      'part saved'
    );
    t.deepEqual(reads, [], 'still incomplete: no form');
    t.equal(
      focused.at(-1),
      'vnd-saved-notice',
      'S3-3: the notice, the rest still asked'
    );
    t.notOk(p.one('vnd-input-closingRate|'), 'saved: no longer a field');
    t.ok(p.one('vnd-saved-closingRate|'), 'listed as saved');

    await type(p, 'averageRate|', '25.810,5');
    await type(p, 'spotRates|2025-03-01', '25.080');
    t.equal(
      p.text('vnd-read-spotRates|2025-03-01'),
      m['forms.vnd.read.rate']
        .replace('{rate}', '25.080')
        .replace('{usd}', '10.000,00')
        .replace('{from}', 'USD')
        .replace('{dong}', '250.800.000'),
      'a movement: its own amount'
    );
    await type(p, 'equityAtStart|41111', '125.400.000');
    t.ok(
      p.text('vnd-read-equityAtStart|41111').includes('25.080'),
      'equity: the rate it implies against the books'
    );
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(posts[1], {
      fiscalYear: '2025-01-01',
      averageRate: '25810.5',
      spotRates: [{ date: '2025-03-01', rate: '25080' }],
      equityAtStart: [{ account: '41111', amount: '125400000' }],
    });
    t.deepEqual(
      reads.map((r) => [r.form, r.asOf, r.translation]),
      [['VN-B01-DN', '2025-12-31', '{"saved":true}']],
      'B01-DN at the year’s end, with the saved rates'
    );
    t.equal(focused.at(-1), 'vnd-rates-line', 'S3-3: the rates line');
    t.notOk(p.one('vnd-rates'), 'nothing asked any more');
    const line = p.text('vnd-rates-line');
    t.ok(
      line.includes(m['forms.vnd.header'].replace('{from}', 'USD')),
      'the header in Vietnamese'
    );
    t.notOk(line.includes('English only'), 'never the server’s English');
    t.ok(
      line.includes('26.200') && line.includes('125.400.000'),
      'the rates in the page’s format'
    );
    t.ok(
      line.includes(
        m['forms.vnd.line.saved'].replace('{date}', day('2026-01-10', 'vi'))
      ),
      'when they were saved'
    );
    t.ok(p.text('statutory-forms').includes('393.000.000'), 'S3-6: whole đồng');
    t.notOk(
      p.text('statutory-forms').includes('393.000.000,00'),
      'no decimals'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('S3-8, S2-1: VND in the file names; back to USD shows the year’s dates; B02-DN over the year with nothing asked again', async (t) => {
  fresh();
  for (const [k, v] of [
    ['closingRate|', '26200'],
    ['averageRate|', '25810.5'],
    ['spotRates|2025-03-01', '25080'],
    ['equityAtStart|41111', '125400000'],
  ])
    saved.set(k, v);
  as('en');
  const p = await open(B01_VND);
  try {
    await fire(p, 'csv', 'onClick');
    await fire(p, 'form-pdf', 'onClick');
    t.deepEqual(
      names,
      ['VN-B01-DN_2025-12-31_VND.csv', 'VN-B01-DN_2025-12-31_VND.pdf'],
      'VND in both names'
    );
    await p.push(
      '/forms?form=VN-B02-DN&to=2026-06-30&currency=VND&year=2025-01-01'
    );
    t.deepEqual(
      reads
        .map((r) => [r.form, r.from ?? null, r.to ?? null, r.asOf ?? null])
        .at(-1),
      ['VN-B02-DN', '2025-01-01', '2025-12-31', null],
      'over the year'
    );
    t.notOk(p.one('vnd-rates'), 'nothing asked');
    await fire(p, 'form-currency-books', 'onClick');
    t.deepEqual(
      [
        p.route().query.currency,
        p.route().query.year,
        p.route().query.from,
        p.route().query.to,
      ],
      [undefined, undefined, '2025-01-01', '2025-12-31'],
      'the year’s dates on the bar'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('S3-3: a refused save shows its reason at the field, focused, what was typed kept', async (t) => {
  fresh();
  as('en');
  const p = await open(B01_VND);
  try {
    await type(p, 'spotRates|2025-03-01', '25080');
    refuse = new ApiError(
      400,
      'VALIDATION_ERROR',
      'synthetic refusal. Nothing was saved.',
      {
        field: 'vndStatementRates.spotRates[0]',
      } as Any
    );
    await fire(p, 'vnd-rates-save', 'onClick');
    t.equal(focused.at(-1), 'vnd-spotRates-2025-03-01', 'the refused field');
    t.ok(
      p.text('vnd-field-spotRates|2025-03-01').includes('synthetic refusal'),
      'its reason beside it'
    );
    t.equal(
      p.one('vnd-input-spotRates|2025-03-01')?.props.value,
      '25080',
      'kept'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('S2-3, S3-2: read two ways, or far from the year’s others: not sent until settled', async (t) => {
  fresh();
  saved.set('averageRate|', '25810');
  as('en');
  const p = await open(B01_VND);
  try {
    await type(p, 'spotRates|2025-03-01', '25.080');
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(posts, [], 'two ways in English: nothing sent');
    t.ok(
      p.text('vnd-field-spotRates|2025-03-01').includes('25,080'),
      'both readings offered'
    );
    await type(p, 'spotRates|2025-03-01', '25080');
    await type(p, 'closingRate|', '2620');
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(posts, [], 'a digit missing: nothing sent');
    t.ok(p.one('vnd-doubt-closingRate|'), 'the doubt shown');
    t.equal(focused.at(-1), 'vnd-closingRate-', 'at the field');
    await fire(p, 'vnd-sure-closingRate|', 'onChange', {
      target: { checked: true },
    });
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(
      posts,
      [
        {
          fiscalYear: '2025-01-01',
          closingRate: '2620',
          spotRates: [{ date: '2025-03-01', rate: '25080' }],
        },
      ],
      'sent once said right'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('Q3, S3-9: Change opens every rate as it is saved; untouched changes nothing, emptied clears; Cancel goes back', async (t) => {
  fresh();
  for (const [k, v] of [
    ['closingRate|', '26200'],
    ['averageRate|', '25810.5'],
    ['spotRates|2025-03-01', '25080'],
    ['equityAtStart|41111', '125400000'],
  ])
    saved.set(k, v);
  as('en');
  const p = await open(B01_VND);
  try {
    await fire(p, 'vnd-change', 'onClick');
    t.equal(p.one('vnd-input-closingRate|')?.props.value, '26,200', 'as saved');
    t.ok(
      p.one('vnd-rates-change-note'),
      'the note for statements already printed'
    );
    t.ok(p.one('vnd-rates-line'), 'the form stays below');
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(posts, [], 'nothing changed: nothing sent');
    await type(p, 'averageRate|', '');
    await type(p, 'closingRate|', '26,300');
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(
      posts,
      [{ fiscalYear: '2025-01-01', closingRate: '26300', averageRate: null }],
      'one changed, one cleared'
    );
    t.ok(p.one('vnd-rates'), 'the cleared one asked again');
    await fire(p, 'vnd-change', 'onClick').catch(() => undefined);
  } finally {
    p.unmount();
  }
  t.end();
});

test('S3-4: what is typed stays with its year across the forms; leaving with it asks first', async (t) => {
  fresh();
  as('en');
  const p = await open(B01_VND);
  try {
    await type(p, 'closingRate|', '26200');
    await p.push(
      '/forms?form=VN-B02-DN&to=2026-06-30&currency=VND&year=2025-01-01'
    );
    await p.push(
      '/forms?form=VN-B01-DN&to=2026-06-30&currency=VND&year=2025-01-01'
    );
    t.equal(p.one('vnd-input-closingRate|')?.props.value, '26200', 'kept');
    t.notOk(p.one('vnd-leave'), 'no dialog before');
    await p.push('/reports');
    t.ok(p.one('vnd-leave'), 'asked before leaving');
    t.ok(p.route().path.startsWith('/forms'), 'still here');
  } finally {
    p.unmount();
  }
  t.end();
});

test('verifier v37 S3-1: the opening rate is for the year before’s last day, on screen as on the CSV and PDF', async (t) => {
  fresh();
  NEEDS.push({ input: 'openingRate', words: 'x', forms: ['VN-B01-DN'] });
  as('en');
  let p = await open(B01_VND);
  try {
    const label = p.text('vnd-field-openingRate|');
    t.ok(label.includes('2024-12-31'), label);
    t.notOk(label.includes('2025-01-01'), 'not the year’s first day');
    p.unmount();
    for (const k of [
      'closingRate|',
      'averageRate|',
      'spotRates|2025-03-01',
      'equityAtStart|41111',
    ])
      saved.set(k, '25000');
    saved.set('openingRate|', '24500');
    p = await open(B01_VND);
    const line = p.text('vnd-rates-line');
    t.ok(
      line.includes(
        words('en')
          ['forms.vnd.line.openingRate'].replace('{rate}', '24,500')
          .replace('{date}', '2024-12-31')
      ),
      line
    );
  } finally {
    NEEDS.pop();
    p.unmount();
  }
  t.end();
});

test('S4: anyone but the owner sees what is missing, by name, and no fields', async (t) => {
  fresh();
  as('en', { who: 'viewer' });
  const p = await open(B01_VND);
  try {
    t.ok(p.one('vnd-rates-missing'), 'the list');
    t.notOk(p.one('vnd-input-closingRate|'), 'no field');
    t.notOk(p.one('vnd-rates-save'), 'no Save');
  } finally {
    p.unmount();
  }
  t.end();
});

const ALL_SAVED = (): void => {
  for (const [k, v] of [
    ['closingRate|', '26200'],
    ['averageRate|', '25810.5'],
    ['spotRates|2025-03-01', '25080'],
    ['equityAtStart|41111', '125400000'],
  ])
    saved.set(k, v);
};
const Y24 = { fromDate: '2024-01-01', toDate: '2024-12-31' };

test('issue 111 C3: equity worked out from last year’s statement: listed and marked, said on the rates line; in Change an empty field, untouched sends nothing', async (t) => {
  fresh();
  ALL_SAVED();
  saved.delete('averageRate|');
  marks.set('equityAtStart|41111', { fromStatement: Y24 });
  as('en');
  let p = await open(B01_VND);
  try {
    t.ok(
      p
        .text('vnd-saved-equityAtStart|41111')
        .includes('(from the statement for 2024-01-01 – 2024-12-31)'),
      `part saved: listed, marked: ${p.text('vnd-saved-equityAtStart|41111')}`
    );
    t.notOk(p.one('vnd-input-equityAtStart|41111'), 'not asked');
    p.unmount();
    saved.set('averageRate|', '25810.5');
    p = await open(B01_VND);
    t.ok(
      p
        .text('vnd-rates-saved-on')
        .includes(
          'Equity at the start is worked out from the statement for 2024-01-01 – 2024-12-31.'
        ),
      p.text('vnd-rates-saved-on')
    );
    await fire(p, 'vnd-change', 'onClick');
    t.equal(p.one('vnd-input-equityAtStart|41111')?.props.value, '', 'empty');
    t.ok(
      p
        .text('vnd-chain-equityAtStart|41111')
        .includes('Worked out from the statement for 2024-01-01 – 2024-12-31'),
      p.text('vnd-chain-equityAtStart|41111')
    );
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(posts, [], 'untouched: nothing sent, nothing cleared');
    await type(p, 'equityAtStart|41111', '130,000,000');
    await fire(p, 'vnd-rates-save', 'onClick');
    t.deepEqual(
      posts,
      [
        {
          fiscalYear: '2025-01-01',
          equityAtStart: [{ account: '41111', amount: '130000000' }],
        },
      ],
      'typed: the owner’s own figure'
    );
  } finally {
    p.unmount();
  }
  t.end();
});

test('issue 111 C3 (LEAD-OK-C3): a saved figure that differs from last year’s end says so, listed and on the rates line; one not worked out names the year short of rates', async (t) => {
  fresh();
  ALL_SAVED();
  saved.delete('averageRate|');
  marks.set('equityAtStart|41111', { key: '41111', workedOut: '126000000' });
  as('vi');
  const m = words('vi');
  let p = await open(B01_VND);
  try {
    t.equal(
      p.text('vnd-worked-equityAtStart|41111'),
      m['forms.vnd.workedOutAbove']
        .replace('{worked}', '126.000.000')
        .replace('{gap}', '600.000'),
      'beside it in the list, the gap and its way, nothing refused'
    );
    p.unmount();
    saved.set('averageRate|', '25810.5');
    p = await open(B01_VND);
    t.ok(
      p
        .text('vnd-rates-line')
        .includes(
          m['forms.vnd.line.workedOutAbove']
            .replace('{account}', '41111')
            .replace('{used}', '125.400.000')
            .replace('{worked}', '126.000.000')
            .replace('{gap}', '600.000')
        ),
      'and on the rates line'
    );
    await fire(p, 'vnd-change', 'onClick');
    t.equal(
      p.text('vnd-chain-equityAtStart|41111'),
      m['forms.vnd.workedOutAbove']
        .replace('{worked}', '126.000.000')
        .replace('{gap}', '600.000'),
      'and in Change, under its field'
    );
    p.unmount();
    fresh();
    stops = Y24;
    NEEDS.push({
      input: 'equityAtStart',
      words: 'x',
      account: '4212',
      usd: '900.00',
      forms: ['VN-B01-DN'],
    });
    as('en');
    p = await open(B01_VND);
    t.equal(
      p.text('vnd-chain-equityAtStart|41111'),
      // Sweep 12-19 item 30: with the link to that year after it.
      'Not worked out from last year’s statement: the rates for 2024-01-01 – 2024-12-31 aren’t complete. Open 2024-01-01 – 2024-12-31'
    );
    t.ok(p.one('vnd-input-equityAtStart|4212'), 'two equity fields');
    t.notOk(
      p.one('vnd-chain-equityAtStart|4212'),
      'Product/UX 20 S4: said once, at the first'
    );
    // Sweep 12-19 item 30 (Product/UX 20 S4): the line opens the year it
    // names, by the page's own year choice: same form, still in VND, and
    // the year control focused.
    t.equal(p.byTest('vnd-chain-open').length, 1, 'one link, on the one line');
    t.equal(
      p.text('vnd-chain-open'),
      'Open 2024-01-01 – 2024-12-31',
      'it names the year'
    );
    t.equal(
      p.one('form-vnd-year')?.props.value,
      '2025-01-01',
      'the year shown before: 2025'
    );
    await fire(p, 'vnd-chain-open', 'onClick');
    const q = p.router.currentRoute.value.query;
    t.deepEqual(
      [q.year, q.form, q.currency],
      ['2024-01-01', 'VN-B01-DN', 'VND'],
      'the route asks for 2024, the same form, in VND'
    );
    t.equal(
      p.one('form-vnd-year')?.props.value,
      '2024-01-01',
      'the year choice shows 2024'
    );
    t.equal(focused.at(-1), 'form-vnd-year', 'and the year control has focus');
    p.unmount();
    stops = { fromDate: '2023-01-01', toDate: '2023-12-31' };
    p = await open(B01_VND);
    t.ok(
      p.one('vnd-chain-equityAtStart|41111'),
      'a year the page doesn’t offer'
    );
    t.notOk(p.one('vnd-chain-open'), 'is said, with no link');
  } finally {
    if (NEEDS.at(-1)?.account === '4212') NEEDS.pop();
    p.unmount();
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back', (t) =>
  takeBack(t, before, shared));
