/**
 * ui r146 (lead, team/lead/handoffs/ui-r146-tt99-pages-einvoice-fields.md),
 * on synthetic data only, with the API mocked:
 * 1. issue 110-5: a company on Circular 99 (tt99), owner-visible. Setup,
 *    New company and Settings offer it and say what it brings (its chart,
 *    its statements, the TT200 opening through an agent, as a preview);
 *    Statutory forms offer B01-DN, B02-DN and B03-DN to a tt99 company
 *    only, and never Circular 133's to it; an address naming another
 *    type's form is refused in words, without a read; the server's own
 *    refusal (FORM_NOT_FOR_ORGANIZATION_TYPE) reads the same; CSV and PDF
 *    for the three.
 * 2. The E-invoices page (tools r138/r139, Product/UX 114p v2): kind,
 *    adjusts, waitingFor, adjustments, invoiceCancelled; a credit note's
 *    reason in its own words; after a retry, read again while it's queued
 *    or being sent, then say to reload (S3-1); this company's two secrets
 *    named (S3-2); a refused-then-cancelled card says there's nothing to do
 *    (S3-3); a failed read after a retry says "queued" (verifier's S3).
 * 3. r144's next items: an address whose 03/TNDN question isn't valid says
 *    why at its fields and refills the form (verifier-2 r101 S3-1); the two
 *    `lastRet` clears pinned (r103 S3-1); the employee-code rule as agent
 *    r186 gave it; the CIT estimate optional on the quarters page.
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
import { fillRowReason, openRow, rowOpen, saveRow } from './settingsRowDriver';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const root = path.resolve(__dirname, '../..');
const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const components = path.join(src, 'components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
    // Another spec may leave `window` declared but undefined.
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
const COMPANY = (country: string, id = 'sample') => ({
  id,
  name: 'Sample Co (sample)',
  currency: country === 'Vietnam' ? 'VND' : 'USD',
  timeZone: 'UTC',
  timeZoneSource: 'set',
});
const COMPANY_VIEW = (country: string, organizationType: string | null) => ({
  companyName: 'Sample Co (sample)',
  currency: country === 'Vietnam' ? 'VND' : 'USD',
  country,
  fiscalYearStart: `${YEAR}-01-01`,
  fiscalYearEnd: `${YEAR}-12-31`,
  organizationType,
});
function asOwner(
  lang: Lang = 'en',
  opts: { country?: string; type?: string | null; id?: string } = {}
) {
  const country = opts.country ?? 'Vietnam';
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: COMPANY(country, opts.id),
    companyView: COMPANY_VIEW(
      country,
      opts.type === undefined ? 'tt133' : opts.type
    ),
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError
    ? `${e.code}: ${e.message}`
    : e instanceof Error
    ? e.message
    : String(e);
function apiMocks(
  api: Record<string, unknown>,
  more: Record<string, Record<string, unknown>> = {}
) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
    ...more,
  };
}
/** Type into a field as the browser would (its input event). */
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
/** A Select's change, as the browser sends it. */
async function choose(root: TestNode, id: string, value: string) {
  const sel = allNodes(root).find(
    (n) => n.tag === 'select' && n.props.id === id
  );
  if (!sel) throw new Error(`no select #${id}`);
  for (const h of [sel.props.onChange].flat())
    if (typeof h === 'function')
      (h as (e: unknown) => void)({ target: { value } });
  await settle(4);
}
const options = (root: TestNode, id: string) =>
  allNodes(allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)!)
    .filter((n) => n.tag === 'option')
    .map((n) => ({
      value: n.props.value,
      disabled: !!n.props.disabled,
      text: flat(n),
    }));
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));

/* ------------------------------------------------------------------ */
/* 1. issue 110-5: Circular 99 (tt99), owner-visible                    */
/* ------------------------------------------------------------------ */
const TT133 = 'Vietnam - Hệ thống tài khoản TT133';
const TT99 = 'Vietnam - Hệ thống tài khoản TT99';
const type = (
  value: string,
  label: string,
  chart: string | null,
  issue: number | null = null
) => ({
  value,
  label,
  available: chart !== null,
  chartOfAccounts: chart,
  issue,
});
/** Vietnam's types now that tt99's pack is on master (tools r137). */
const VN_TYPES = [
  type('tt133', 'Small or medium enterprise (Circular 133/2016)', TT133),
  type('tt99', 'Enterprise on Circular 99/2025', TT99),
  type('micro', 'Micro-enterprise (Circular 58/2026)', null, 116),
  type('household', 'Household business (Circular 152/2025)', null, 112),
  type('cooperative', 'Cooperative (Circular 71/2024)', null, 113),
];
const VIETNAM = {
  name: 'Vietnam',
  code: 'vn',
  currency: 'VND',
  fiscalYearStart: null,
  dateFormat: 'dd/MM/yyyy',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZones: ['Asia/Ho_Chi_Minh'],
  charts: [TT133, TT99],
  defaultChart: TT133,
  organizationTypes: VN_TYPES,
  defaultOrganizationType: 'tt133',
};

test('ui r146 1a: the server offers tt99 with its own chart (tools r137): the setup list says so', async (t) => {
  const model = fs.readFileSync(
    path.join(root, 'models/organizationType.ts'),
    'utf8'
  );
  t.ok(
    /value: 'tt99',[\s\S]{0,120}chart: VN_TT99,[\s\S]{0,40}issue: null/.test(
      model
    ),
    'tt99: its pack, no issue to wait for'
  );
  t.ok(
    /create_draft_opening_from_tt200/.test(
      fs.readFileSync(
        path.join(root, 'agent-tools/tools/tt200Opening.ts'),
        'utf8'
      )
    ),
    'the agent’s tool for the opening (agent r186)'
  );
  for (const lang of LANGS) {
    const m = words(lang);
    const w = m['orgType.brings.tt99'];
    t.ok(
      w &&
        ['B01-DN', 'B02-DN', 'B03-DN', 'TT200'].every((x) => w.includes(x)) &&
        /200\/2014/.test(w),
      `${lang}: what tt99 brings: its statements, and the TT200 opening through an agent`
    );
    t.notOk(
      /create_draft|_tt200/.test(w),
      `${lang}: how to ask the agent, not the tool’s name (Product/UX r146 S3-1)`
    );
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r146 1b: setup in ${lang}: tt99 can be chosen, and says what it brings; tt133 doesn’t`, async (t) => {
    const m = words(lang);
    const s = asOwner(lang);
    s.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: apiMocks({
        setupStatus: async () => ({ setupNeeded: true, countries: [VIETNAM] }),
      }),
    });
    try {
      await settle(6);
      const tt99 = options(page.root, 'setup-org-type').find(
        (o) => o.value === 'tt99'
      )!;
      t.deepEqual(
        [tt99.disabled, tt99.text],
        [false, m['orgType.tt99']],
        'offered, by its name alone'
      );
      t.notOk(
        page.one('setup-type-brings'),
        'tt133 (the default): nothing more'
      );
      await choose(page.root, 'setup-org-type', 'tt99');
      t.equal(
        flat(page.one('setup-type-brings')),
        m['orgType.brings.tt99'],
        'tt99: its chart, its statements and the TT200 opening'
      );
      t.ok(
        flat(page.one('setup-chart-of-type')).includes(TT99),
        'and its chart named'
      );
      const later = flat(page.one('setup-types-later'));
      t.notOk(later.includes('110'), 'no longer among the types to come');
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('ui r146 1c: New company: tt99 says what it brings', async (t) => {
  const m = words('en');
  asOwner('en');
  const page = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: apiMocks({
      companies: async () => ({
        owner: true,
        companies: [{ id: 'main', name: 'Sample Co (sample)' }],
        broken: [],
        archived: [],
        countries: [VIETNAM],
      }),
    }),
  });
  try {
    await settle(8);
    await choose(page.root, 'companies-country', 'Vietnam');
    t.notOk(page.one('companies-type-brings'), 'tt133: nothing more');
    await choose(page.root, 'companies-org-type', 'tt99');
    t.equal(
      flat(page.one('companies-type-brings')),
      m['orgType.brings.tt99'],
      'tt99: what it brings'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

function settingsMocks(typeNow: string | null, types = VN_TYPES) {
  const settings = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Ho_Chi_Minh',
    timeZoneSource: 'set',
    organizationType: typeNow,
    organizationTypes: types,
  });
  return apiMocks({
    approvalSettings: async () => ({ settings: settings() }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async () => ({
      changed: true,
      actionId: 'APA-0007',
      settings: settings(),
    }),
  });
}

test('ui r146 1d: Settings: a TT133 company may change to tt99, told what it brings; a tt99 company is told under its type', async (t) => {
  const m = words('en');
  asOwner('en');
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks('tt133'),
  });
  try {
    await settle(6);
    await openRow(page, 'org-type');
    t.ok(page.one('org-type-new'), 'a type to change to');
    t.notOk(page.one('org-type-brings'), 'tt133 chosen: nothing more');
    await choose(page.root, 'org-type-new', 'tt99');
    t.equal(
      flat(page.one('org-type-brings')),
      m['orgType.brings.tt99'],
      'tt99 chosen: what it brings'
    );
  } finally {
    page.unmount();
  }
  asOwner('en', { type: 'tt99' });
  const on99 = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks: settingsMocks('tt99'),
  });
  try {
    await settle(6);
    // task set1: the type is a row; its editor says what the type brings.
    await openRow(on99, 'org-type');
    t.equal(
      flat(on99.one('org-type-brings')),
      m['orgType.brings.tt99'],
      'a tt99 company: said under its type'
    );
  } finally {
    on99.unmount();
  }
  t.end();
});

const summary = (
  id: string,
  local: string,
  basis: string,
  kind: 'position' | 'period',
  applies: boolean,
  country = 'Vietnam'
) => ({
  id,
  country,
  name: { local, en: local },
  basis,
  kind,
  columns: [],
  status: 'preview',
  statusNote: null,
  applies,
});
const B133 = 'Thông tư 133/2016/TT-BTC, Phụ lục 1';
const B99 = 'Thông tư 99/2025/TT-BTC, Điều 17 và Phụ lục IV';
/** The list as the server gives it, for a company of this type. */
const formsFor = (t99: boolean) => ({
  statutoryForms: {
    count: 7,
    forms: [
      summary(
        'VN-B01a-DNN',
        'Báo cáo tình hình tài chính',
        B133,
        'position',
        !t99
      ),
      summary(
        'VN-B02-DNN',
        'Báo cáo kết quả hoạt động kinh doanh',
        B133,
        'period',
        !t99
      ),
      summary('VN-F01-DNN', 'Bảng cân đối tài khoản', B133, 'period', !t99),
      summary(
        'VN-B01-DN',
        'Báo cáo tình hình tài chính (B01-DN)',
        B99,
        'position',
        t99
      ),
      summary(
        'VN-B02-DN',
        'Báo cáo kết quả hoạt động kinh doanh (B02-DN)',
        B99,
        'period',
        t99
      ),
      summary(
        'VN-B03-DN',
        'Báo cáo lưu chuyển tiền tệ (B03-DN)',
        B99,
        'period',
        t99
      ),
      summary(
        'IN-SCHEDULE-III-BS',
        'Balance Sheet',
        'Companies Act, 2013, Schedule III',
        'position',
        false,
        'India'
      ),
    ],
  },
});
/** A form as get_statutory_form gives it (one line). */
const formRead = (id: string, kind: 'position' | 'period') => ({
  statutoryForm: {
    form: {
      id,
      country: 'Vietnam',
      name: { local: id, en: id },
      basis: B99,
      kind,
      status: 'preview',
      statusNote: null,
    },
    currency: 'VND',
    columns: [
      {
        key: 'current',
        label: { local: 'Số cuối năm', en: 'End of year' },
        date: `${YEAR}-12-31`,
      },
    ],
    lines: [
      {
        code: '270',
        label: { local: 'Tổng cộng', en: 'Total' },
        level: 1,
        note: null,
        source: { kind: 'none', reason: 'total' },
        amounts: { current: '0.00' },
        trace: [],
      },
    ],
    checks: [],
    coverage: { unmapped: [], overlapping: [], oneSided: [] },
    leftOut: [],
    warnings: [],
    csv: `${id},synthetic`,
  },
});
const TT99_FORMS = ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'];
const TT133_FORMS = ['VN-B01a-DNN', 'VN-B02-DNN', 'VN-F01-DNN'];

test('ui r146 1e: the forms offered: a TT133 company never sees B01-DN, B02-DN or B03-DN; a tt99 company sees them and not Circular 133’s', async (t) => {
  const lib = await import('../src/lib/reports');
  t.deepEqual(
    formsFor(true).statutoryForms.forms.map((f) => lib.formTypeOf(f)),
    ['tt133', 'tt133', 'tt133', 'tt99', 'tt99', 'tt99', null],
    'a form’s type, by the circular it follows'
  );
  for (const t99 of [false, true]) {
    asOwner('en', { type: t99 ? 'tt99' : 'tt133' });
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms',
      mocks: apiMocks({
        view: async (_tk: string, name: string, q: Any) => {
          calls.push([name, q]);
          return name === 'statutory-forms'
            ? formsFor(t99)
            : formRead(q.form, 'position');
        },
      }),
    });
    try {
      await settle(8);
      const offered = options(page.root, 'form-choice').map((o) => o.value);
      const own = t99 ? TT99_FORMS : TT133_FORMS;
      const other = t99 ? TT133_FORMS : TT99_FORMS;
      t.ok(
        own.every((id) => offered.includes(id)),
        `${t99 ? 'tt99' : 'tt133'}: its own forms offered`
      );
      t.notOk(
        other.some((id) => offered.includes(id)),
        `${t99 ? 'tt99' : 'tt133'}: the other circular’s never`
      );
      // Task u126 (issue 126): another country's forms aren't listed.
      t.notOk(
        offered.includes('IN-SCHEDULE-III-BS'),
        'another country’s form: not listed (task u126)'
      );
      t.equal(
        calls.find((c) => c[0] === 'statutory-form')?.[1].form,
        own[0],
        'the first of its own read'
      );
      t.notOk(page.one('forms-other-type'), 'nothing refused');
      t.notOk(page.one('form-choose-one'), 'a form chosen: no placeholder');
    } finally {
      page.unmount();
    }
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r146 1f: forms in ${lang}: an address naming another type’s form is refused in words, without a read`, async (t) => {
    const m = words(lang);
    const cases: [string | null, string, string, string][] = [
      ['tt133', 'VN-B02-DN', 'forms.otherType.tt99', m['orgType.tt133']],
      [null, 'VN-B01-DN', 'forms.otherType.tt99', m['forms.otherType.noType']],
      ['tt99', 'VN-B01a-DNN', 'forms.otherType.tt133', m['orgType.tt99']],
    ];
    for (const [own, id, key, typeWord] of cases) {
      asOwner(lang, { type: own });
      const calls: Any[] = [];
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: `/forms?form=${id}`,
        mocks: apiMocks({
          view: async (_tk: string, name: string, q: Any) => {
            calls.push([name, q]);
            return name === 'statutory-forms'
              ? formsFor(own === 'tt99')
              : formRead(q.form, 'period');
          },
        }),
      });
      try {
        await settle(8);
        const local = formsFor(true).statutoryForms.forms.find(
          (f) => f.id === id
        )!.name.local;
        t.equal(
          flat(page.one('forms-other-type')),
          fillIn(m[key], { form: local, type: typeWord }),
          `${own ?? 'no type'}, ${id}: why, in words`
        );
        t.deepEqual(
          calls.map((c) => c[0]),
          ['statutory-forms'],
          'the list only: the form isn’t read'
        );
        t.notOk(page.one('csv') || page.one('form-pdf'), 'no CSV, no PDF');
        t.equal(
          flat(page.one('form-choose-one')),
          m['forms.chooseOne'],
          'the list asks for a form'
        );
      } finally {
        page.unmount();
      }
    }
    t.end();
  });
}

test('ui r146 1f2, task u126 (issue 126): another country’s company: no Vietnamese form listed or read, even named in the address; a plain empty state', async (t) => {
  asOwner('en', { country: 'United States', type: 'c-corp' });
  const m = words('en');
  const calls: Any[] = [];
  const list = {
    statutoryForms: {
      count: 2,
      forms: formsFor(false).statutoryForms.forms.map((f) => ({
        ...f,
        applies: false,
      })),
    },
  };
  for (const route of ['/forms', `/forms?form=VN-B01a-DNN&to=${YEAR}-12-31`]) {
    calls.length = 0;
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route,
      mocks: apiMocks({
        view: async (_tk: string, name: string, q: Any) => {
          calls.push([name, q]);
          return name === 'statutory-forms'
            ? list
            : formRead(q.form, 'position');
        },
      }),
    });
    try {
      await settle(8);
      t.notOk(page.one('forms-other-type'), `${route}: no refusal`);
      t.deepEqual(
        calls.map((c) => c[0]),
        ['statutory-forms'],
        `${route}: the list only, no form read`
      );
      t.notOk(page.one('form-choice'), `${route}: no form choice`);
      // Task ga4: StateBlock's empty state: its title, then what it means.
      t.ok(
        flat(page.one('forms-none')) === m['forms.none.title'] &&
          flat(page.root).includes(m['forms.none.what']),
        `${route}: the empty state, in words`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r146 1g: the server’s refusal of another type’s form (FORM_NOT_FOR_ORGANIZATION_TYPE): in the same words, for the read, the CSV and the PDF', async (t) => {
  const m = words('en');
  asOwner('en', { type: 'tt133' });
  // The list was read while the company was on tt99; it's tt133 now.
  const refusal = () =>
    new ApiError(
      422,
      'BUSINESS_RULE_VIOLATION',
      'VN-B01-DN: VN-B01-DN is a Circular 99/2025 form …',
      {
        field: 'form',
        reason: 'FORM_NOT_FOR_ORGANIZATION_TYPE',
        form: 'VN-B01-DN',
        organizationType: 'tt133',
      }
    );
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: `/forms?form=VN-B01-DN&to=${YEAR}-12-31`,
    mocks: apiMocks({
      view: async (_tk: string, name: string) => {
        if (name === 'statutory-forms') return formsFor(true);
        throw refusal();
      },
      formPdf: async () => {
        throw refusal();
      },
    }),
  });
  try {
    await settle(8);
    const said = fillIn(m['forms.otherType.tt99'], {
      form: 'Báo cáo tình hình tài chính (B01-DN)',
      type: m['orgType.tt133'],
    });
    const all = flat(page.root);
    t.ok(all.includes(said), 'the read: in words');
    t.notOk(all.includes('BUSINESS_RULE_VIOLATION'), 'no raw error');
    await page.click('form-pdf');
    await settle(4);
    t.equal(flat(page.one('form-pdf-error')), said, 'the PDF: the same words');
    await page.click('csv');
    await settle(4);
    t.equal(
      allNodes(page.root)
        .filter((n) => n.props.role === 'alert')
        .map(flat)
        .filter((x) => x === said).length > 0,
      true,
      'the CSV: the same words'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r146 1h: a tt99 company: CSV and PDF for B01-DN, B02-DN and B03-DN', async (t) => {
  asOwner('en', { type: 'tt99' });
  for (const id of TT99_FORMS) {
    const calls: Any[] = [];
    const pdfs: Any[] = [];
    const saved: Any[] = [];
    const kind = id === 'VN-B01-DN' ? 'position' : 'period';
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: `/forms?form=${id}&from=${YEAR}-01-01&to=${YEAR}-12-31`,
      mocks: apiMocks(
        {
          view: async (_tk: string, name: string, q: Any) => {
            calls.push([name, q]);
            return name === 'statutory-forms'
              ? formsFor(true)
              : formRead(id, kind);
          },
          formPdf: async (_tk: string, q: Any) => {
            pdfs.push(q);
            return {
              bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
              mediaType: 'application/pdf',
              fileName: `${id}.pdf`,
            };
          },
        },
        {
          'lib/download': {
            downloadBytes: (b: Uint8Array, name: string) =>
              saved.push(['pdf', name]),
            downloadText: (_x: string, name: string) =>
              saved.push(['csv', name]),
            fileText: (x: string) => x,
          },
        }
      ),
    });
    try {
      await settle(8);
      t.ok(page.one('form-line'), `${id}: read and shown`);
      await page.click('csv');
      await settle(4);
      const csvRead = calls.find(
        (c) => c[0] === 'statutory-form' && c[1].format === 'csv'
      );
      t.equal(csvRead?.[1].form, id, `${id}: the CSV read for it`);
      await page.click('form-pdf');
      await settle(4);
      t.equal(pdfs[0]?.form, id, `${id}: the PDF asked for it`);
      t.deepEqual(
        saved.map((x) => x[0]),
        ['csv', 'pdf'],
        `${id}: both saved`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The E-invoices page                                               */
/* ------------------------------------------------------------------ */
const ONE_PAGE = path.join(pages, 'EInvoice.vue');
const LIST_PAGE = path.join(pages, 'EInvoices.vue');
const CARD = path.join(components, 'EInvoiceCard.vue');

async function einvPage(
  entry: Any,
  opts: {
    lang?: Lang;
    companyId?: string;
    /** The states the view gives, one per read after the first. */
    after?: (string | Error)[];
  } = {}
) {
  asOwner(opts.lang ?? 'en', { id: opts.companyId ?? 'main' });
  const s = await import('../gallery/sample/einvoices');
  const reads: Any[] = [];
  const retries: Any[] = [];
  const after = [...(opts.after ?? [])];
  let current = entry;
  const page = await mountPage(ONE_PAGE, {
    route: `/einvoices/${entry.invoice}`,
    props: { invoice: entry.invoice },
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        reads.push([name, q]);
        if (name !== 'einvoices') throw new Error(`unexpected read ${name}`);
        if (reads.length > 1 && after.length) {
          const next = after.shift()!;
          if (next instanceof Error) throw next;
          current = { ...entry, state: next };
        }
        return { einvoices: s.one(current) };
      },
      retryEInvoice: async (_tk: string, invoice: string, body: Any) => {
        retries.push([invoice, body]);
        return { issue: {} };
      },
    }),
  });
  await settle(6);
  return { page, reads, retries };
}
async function retry(page: Any) {
  fill(page.one('einvoice-retry-reason'), 'account fixed');
  await settle(2);
  await page.click('einvoice-retry-send');
  await settle(6);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Wait for a condition (a busy machine is slow), up to `ms`. */
async function until(ok: () => boolean, ms = 5000) {
  for (let waited = 0; !ok() && waited < ms; waited += 25) await sleep(25);
  await settle(4);
}

test('ui r146 2a: a credit note’s adjusting e-invoice: the invoice it adjusts, linked; queued behind it, waiting for it; an original lists its credit notes', async (t) => {
  const m = words('en');
  const s = await import('../gallery/sample/einvoices');
  const adjusting = {
    ...s.EINV_QUEUED,
    invoice: 'SINV-1010',
    kind: 'adjusting',
    adjusts: 'SINV-1005',
    waitingFor: 'SINV-1005',
    invoiceCancelled: false,
  };
  const a = await einvPage(adjusting);
  try {
    t.equal(
      flat(a.page.one('einvoice-adjusts')),
      `${m['einv.adjusts']} SINV-1005`,
      'what it adjusts'
    );
    t.equal(
      a.page.one('einvoice-adjusts-link')?.props.href,
      '/einvoices/SINV-1005',
      'linked to that one’s e-invoice'
    );
    t.equal(
      flat(a.page.one('einvoice-waiting')),
      fillIn(m['einv.waitingFor'], { invoice: 'SINV-1005' }),
      'waiting for it'
    );
    t.notOk(
      a.page.one('einvoice-help'),
      'not "within a minute" as well (Product/UX r146 S3-2)'
    );
    t.notOk(a.page.one('einvoice-adjustments'), 'a credit note lists none');
  } finally {
    a.page.unmount();
  }
  const original = {
    ...s.EINV_ISSUED,
    kind: 'original',
    adjusts: null,
    waitingFor: null,
    invoiceCancelled: false,
    adjustments: [
      {
        creditNote: 'SINV-1010',
        date: '2026-10-20',
        state: 'issued',
        series: 'C26TAA',
        number: '0000042',
        total: '-1080000',
      },
      {
        creditNote: 'SINV-1011',
        date: '2026-10-21',
        state: 'queued',
        series: null,
        number: null,
        total: '-540000',
      },
    ],
  };
  const o = await einvPage(original);
  try {
    t.notOk(o.page.one('einvoice-adjusts'), 'an original adjusts nothing');
    t.notOk(o.page.one('einvoice-waiting'), 'and waits for nothing');
    const rows = o.page.byTest('einvoice-adjustment');
    t.deepEqual(
      rows.map((r: TestNode) => r.props['data-state']),
      ['issued', 'queued'],
      'its credit notes, as listed'
    );
    t.ok(
      flat(o.page.one('einvoice-adjustments')).startsWith(m['einv.adjustedBy']),
      'under "Adjusted by"'
    );
    t.deepEqual(
      o.page
        .byTest('einvoice-adjustment-link')
        .map((n: TestNode) => n.props.href),
      ['/einvoices/SINV-1010', '/einvoices/SINV-1011'],
      'each linked'
    );
    t.deepEqual(
      o.page.byTest('einvoice-adjustment-number').map(flat),
      ['C26TAA 0000042'],
      'issued: its series and number'
    );
    t.ok(flat(rows[0]).includes(m['einv.state.issued']), 'its state in words');
  } finally {
    o.page.unmount();
  }
  t.end();
});

test('ui r146 2b: the list: a credit note’s row says what it adjusts and what it waits for', async (t) => {
  const m = words('en');
  const s = await import('../gallery/sample/einvoices');
  asOwner('en');
  const list = {
    ...s.EINV_LIST,
    invoices: [
      { ...s.EINV_ISSUED, kind: 'original', adjusts: null, waitingFor: null },
      {
        ...s.EINV_QUEUED,
        invoice: 'SINV-1010',
        kind: 'adjusting',
        adjusts: 'SINV-1001',
        waitingFor: 'SINV-1001',
      },
    ],
  };
  const page = await mountPage(LIST_PAGE, {
    route: '/einvoices',
    mocks: apiMocks({ view: async () => ({ einvoices: list }) }),
  });
  try {
    await settle(8);
    t.deepEqual(
      page.byTest('einvoice-row-adjusts').map(flat),
      [fillIn(m['einv.list.adjusts'], { invoice: 'SINV-1001' })],
      'the credit note only: what it adjusts'
    );
    t.deepEqual(
      page.byTest('einvoice-row-waiting').map(flat),
      [fillIn(m['einv.list.waiting'], { invoice: 'SINV-1001' })],
      'and what it waits for'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of LANGS) {
  test(`ui r146 2c: in ${lang}: a credit note’s reason in its own words; cancelled from the view; the card’s nothing-to-do; this company’s secrets`, async (t) => {
    const m = words(lang);
    const s = await import('../gallery/sample/einvoices');
    const lib = await import('../src/lib/einvoices');
    const tr = (k: string) => m[k] ?? k;
    t.equal(
      lib.reasonWords(
        { kind: 'adjusting', reason: 'not-signed', reasonText: 'server' },
        tr
      ),
      m['einv.reasonAdjusting.not-signed'],
      'not-signed, a credit note: its own words'
    );
    t.equal(
      lib.reasonWords(
        { kind: 'original', reason: 'not-signed', reasonText: 'server' },
        tr
      ),
      m['einv.reason.not-signed'],
      'not-signed, an invoice: as before'
    );
    t.equal(
      lib.reasonWords(
        {
          kind: 'adjusting',
          reason: 'new-reason',
          reasonText: 'The server’s.',
        },
        tr
      ),
      'The server’s.',
      'a reason the page doesn’t know: the server’s reasonText'
    );

    // invoiceCancelled from the view; no read of the invoice itself.
    const cancelled = await einvPage(
      { ...s.EINV_REFUSED, invoiceCancelled: true },
      { lang }
    );
    try {
      t.deepEqual(
        cancelled.reads.map((r) => r[0]),
        ['einvoices'],
        'one read: the view says it’s cancelled'
      );
      t.equal(
        flat(cancelled.page.one('einvoice-cancelled')),
        m['einv.cancelledNoRetry'],
        'cancelled in the books: said'
      );
      t.notOk(cancelled.page.one('einvoice-retry'), 'nothing to retry');
    } finally {
      cancelled.page.unmount();
    }

    // The card on the invoice's page (S3-3).
    for (const [entry, key] of [
      [s.EINV_REFUSED, 'einv.card.refusedCancelled'],
      [s.EINV_UNKNOWN, 'einv.card.unknownCancelled'],
    ] as const) {
      asOwner(lang);
      const card = await mountPage(CARD, {
        props: { entry: { ...entry, invoiceCancelled: true } },
      });
      try {
        await settle(2);
        t.equal(
          flat(card.one('doc-einvoice-line')),
          m[key],
          `${entry.state}, then cancelled: nothing to do`
        );
      } finally {
        card.unmount();
      }
    }
    const card = await mountPage(CARD, { props: { entry: s.EINV_REFUSED } });
    try {
      await settle(2);
      t.equal(
        flat(card.one('doc-einvoice-line')),
        m['einv.card.refused'],
        'refused, not cancelled: as before'
      );
    } finally {
      card.unmount();
    }

    // S3-2: this company's two secrets, by its id.
    for (const [id, user, password] of [
      ['main', 'PACIOLI_EINVOICE_MAIN_USER', 'PACIOLI_EINVOICE_MAIN_PASSWORD'],
      [
        'shop-2.vn',
        'PACIOLI_EINVOICE_SHOP_2_VN_USER',
        'PACIOLI_EINVOICE_SHOP_2_VN_PASSWORD',
      ],
    ]) {
      const p = await einvPage(s.EINV_NO_CREDENTIALS, { lang, companyId: id });
      try {
        t.equal(
          flat(p.page.one('einvoice-own-code')),
          fillIn(m['einv.code.PACIOLI_NO_CREDENTIALS'], { user, password }),
          `${id}: its own two secrets, exactly`
        );
      } finally {
        p.page.unmount();
      }
    }
    t.notOk(
      /MAIN|\{(?!user|password)/.test(m['einv.code.PACIOLI_NO_CREDENTIALS']),
      'no rule to follow in the words'
    );
    t.end();
  });
}

test('ui r146 2d: the secrets’ names follow the server’s rule (registry.ts)', async (t) => {
  const lib = await import('../src/lib/einvoices');
  const registry = await import('../../agent-tools/einvoice/registry');
  for (const id of ['main', 'shop-2.vn', 'Ab_c 9'])
    t.deepEqual(
      lib.credentialNames(id),
      registry.credentialEnvNames(id),
      `${id}: the same names`
    );
  t.end();
});

test('ui r146 2e: after a retry the page reads again while it’s being sent, then says to reload (Product/UX S3-1)', async (t) => {
  const m = words('en');
  const s = await import('../gallery/sample/einvoices');
  const lib = await import('../src/lib/einvoices');
  const kept = [...lib.RETRY_REREADS_MS];
  lib.RETRY_REREADS_MS.splice(0, kept.length, 400, 800, 1200);
  try {
    t.deepEqual(kept, [3000, 10000, 30000], 'at 3, 10 and 30 s');
    // Never settles: still being sent after the last read.
    const slow = await einvPage(s.EINV_REFUSED, {
      after: ['sending', 'sending', 'sending', 'sending'],
    });
    try {
      await retry(slow.page);
      t.equal(
        flat(slow.page.one('einvoice-retried')),
        m['einv.retry.done.sending'],
        'being sent: said, and it reads again'
      );
      await until(
        () =>
          flat(slow.page.one('einvoice-retried')) === m['einv.retry.done.still']
      );
      t.equal(slow.reads.length, 1 + 1 + 3, 'three more reads, then none');
      t.equal(
        flat(slow.page.one('einvoice-retried')),
        m['einv.retry.done.still'],
        'still being sent: reload to see'
      );
      await sleep(900);
      t.equal(slow.reads.length, 5, 'and it has stopped');
    } finally {
      slow.page.unmount();
    }
    // Issued at the second read: said, and no more reads.
    const done = await einvPage(s.EINV_REFUSED, {
      after: ['queued', 'sending', 'issued', 'issued'],
    });
    try {
      await retry(done.page);
      t.equal(
        flat(done.page.one('einvoice-retried')),
        m['einv.retry.done.queued'],
        'queued again'
      );
      await until(
        () =>
          flat(done.page.one('einvoice-retried')) ===
          m['einv.retry.done.issued']
      );
      t.equal(
        flat(done.page.one('einvoice-retried')),
        m['einv.retry.done.issued'],
        'then issued: said'
      );
      await sleep(900);
      t.equal(
        flat(done.page.one('einvoice-state')),
        m['einv.state.issued'],
        'and its state'
      );
      t.equal(done.reads.length, 1 + 1 + 2, 'no read after it’s issued');
    } finally {
      done.page.unmount();
    }
    // Left before the reads: none after.
    const left = await einvPage(s.EINV_REFUSED, {
      after: ['sending', 'sending', 'sending', 'sending'],
    });
    await retry(left.page);
    left.page.unmount();
    await sleep(1600);
    t.equal(left.reads.length, 2, 'the page left: no more reads');
  } finally {
    lib.RETRY_REREADS_MS.splice(0, 3, ...kept);
  }
  t.end();
});

test('ui r146 2f: a failed read after a retry says "queued", not the state read before it (verifier 114p v2 S3)', async (t) => {
  const m = words('en');
  const s = await import('../gallery/sample/einvoices');
  const p = await einvPage(s.EINV_REFUSED, {
    after: [new ApiError(0, 'NETWORK', 'offline')],
  });
  try {
    await retry(p.page);
    t.equal(
      flat(p.page.one('einvoice-retried')),
      m['einv.retry.done.queued'],
      'queued: the retry was taken'
    );
    t.notOk(
      flat(p.page.root).includes(m['einv.retry.done.refused']),
      'never "refused again"'
    );
  } finally {
    p.page.unmount();
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. r144's next items                                                 */
/* ------------------------------------------------------------------ */
const CHART = {
  chart: {
    count: 2,
    accounts: [
      { name: 'Chi phí khác', accountNumber: '811', level: 1, isGroup: true },
      { name: 'Tiền phạt', accountNumber: '811-01', level: 2 },
    ],
  },
  history: null,
};
function returnMocks(calls: Any[], answer: (q: Any) => Any = () => null) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any) => {
      calls.push([name, q]);
      if (name === 'accounts') return CHART;
      if (name === 'cit-return-choices')
        return {
          citReturnChoices: null,
          cooperativeRevenueMethodAttested: false,
        };
      const out = answer(q);
      if (out instanceof Error) throw out;
      const s = await import('../gallery/sample/citReturn');
      return { citReturn: out ?? s.CIT_RETURN_PAYABLE };
    },
  });
}
const returnReads = (calls: Any[]) =>
  calls.filter((c) => c[0] === 'cit-return');

test('ui r146 3a: 03/TNDN: an address whose question isn’t valid says why at its fields, without a read; the next refills the form (verifier-2 r101 S3-1)', async (t) => {
  const m = words('en');
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026&rate=0',
    mocks: returnMocks(calls),
  });
  try {
    await settle(8);
    t.equal(returnReads(calls).length, 0, 'rate=0: nothing read');
    t.equal(
      page.one('cit-return-rate')?.props['aria-invalid'],
      true,
      'the rate marked'
    );
    t.ok(
      flat(page.root).includes(m['citReturn.problem.rate']),
      'and why, at the field'
    );
    await page.push('/cit-return?year=2026&rate=50.001');
    await settle(8);
    t.equal(
      page.one('cit-return-rate')?.props.value,
      '50.001',
      'the next such address: its rate in the field'
    );
    t.equal(
      page.one('cit-return-rate')?.props['aria-invalid'],
      true,
      'and marked'
    );
    t.equal(returnReads(calls).length, 0, 'still nothing read');
    await page.push('/cit-return?year=2026&rate=22');
    await settle(8);
    t.equal(returnReads(calls).length, 1, 'a valid one: read');
    t.notOk(
      page.one('cit-return-rate')?.props['aria-invalid'],
      'nothing marked'
    );
    t.ok(page.one('cit-return-sheet'), 'its return shown');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r146 3b: 03/TNDN: the last return is kept for a field’s refusal, never past a worded refusal or a question not asked (r103 S3-1)', async (t) => {
  const over = new ApiError(
    422,
    'VALIDATION_ERROR',
    'priorYearInQ1: more than Q1’s set-aside',
    { field: 'priorYearInQ1' }
  );
  const notVietnam = new ApiError(
    422,
    'BUSINESS_RULE_VIOLATION',
    'region: not a Vietnamese company',
    { field: 'region' }
  );
  // The worded refusal clears it: a field's refusal after it shows none.
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: returnMocks(calls, (q) =>
      q.priorYearInQ1 ? over : q.rate === '17' ? notVietnam : null
    ),
  });
  try {
    await settle(8);
    t.ok(page.one('cit-return-sheet'), 'a return');
    await page.push('/cit-return?year=2026&rate=17');
    await settle(8);
    t.notOk(page.one('cit-return-sheet'), 'a worded refusal: no return');
    await page.push('/cit-return?year=2026&rate=17&priorYearInQ1=40000000');
    await settle(8);
    t.equal(
      page.one('cit-return-priorYearInQ1')?.props['aria-invalid'],
      true,
      'then a field’s refusal: marked'
    );
    t.notOk(
      page.one('cit-return-sheet'),
      'and the return before the worded refusal isn’t brought back'
    );
  } finally {
    page.unmount();
  }
  // A question not asked (a year before 2026) clears it too.
  const calls2: Any[] = [];
  const page2 = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: returnMocks(calls2, (q) => (q.priorYearInQ1 ? over : null)),
  });
  try {
    await settle(8);
    t.ok(page2.one('cit-return-sheet'), 'a return');
    await page2.push('/cit-return?year=2025');
    await settle(8);
    t.notOk(page2.one('cit-return-sheet'), '2025, not asked: no return');
    await page2.push('/cit-return?year=2026&priorYearInQ1=40000000');
    await settle(8);
    t.equal(
      page2.one('cit-return-priorYearInQ1')?.props['aria-invalid'],
      true,
      'then a field’s refusal: marked'
    );
    t.notOk(
      page2.one('cit-return-sheet'),
      'and the return before 2025 isn’t brought back'
    );
  } finally {
    page2.unmount();
  }
  t.end();
});

test('ui r146 3c: the employee code: agent r186’s rule (no nine digits, even split by - or _)', async (t) => {
  const lib = await import('../src/lib/pitReturn');
  const server = fs.readFileSync(
    path.join(root, 'agent-tools/payroll/vnPayroll.ts'),
    'utf8'
  );
  t.ok(
    server.includes(lib.EMPLOYEE_CODE.source),
    'the same pattern as the server’s'
  );
  for (const [code, ok] of [
    ['NV-001', true],
    ['A12345678', true],
    ['12-34-56-78', true],
    ['123456789', false],
    ['123-456-789', false],
    ['12_34_56_78_9', false],
    ['0123-4567-89', false],
    ['NV 001', false],
    ['', false],
  ] as const)
    t.equal(lib.EMPLOYEE_CODE.test(code), ok, `${code || '(empty)'}: ${ok}`);
  t.end();
});

test('ui r146 3d: CIT by quarter: the estimate optional; without it the quarters are read and the 80% isn’t measured', async (t) => {
  const m = words('en');
  const c = await import('../src/lib/citQuarters');
  t.deepEqual(
    c.citQuery({
      year: '2026',
      annualEstimate: '',
      annualFinalised: '',
      priorYearInQ1: '',
    }),
    { query: { year: '2026' } },
    'the year alone is a question'
  );
  const sample = await import('../gallery/sample/pitReturn');
  const none = {
    ...sample.CIT_2026_SHORT,
    issues: sample.CIT_2026_SHORT.issues.filter(
      (i) => i.code !== 'CIT_PROVISIONAL_SHORT'
    ),
    yearTotals: {
      ...sample.CIT_2026_SHORT.yearTotals,
      annualEstimate: null,
      annualFinalised: null,
      setAsidePercentOfEstimate: null,
      provisionalPaidPercent: null,
      requiredShare: null,
      meetsShare: null,
    },
  };
  const csv = c.citQuartersCsv(none);
  t.ok(
    csv.includes('\r\nannualEstimate,\r\n') &&
      csv.includes('\r\nrequiredShare,not measured\r\n') &&
      csv.includes('\r\nmeetsShare,\r\n'),
    'the CSV: no estimate, not measured'
  );
  asOwner('en');
  const calls: Any[] = [];
  const page = await mountPage(path.join(pages, 'CitQuarters.vue'), {
    route: '/cit-quarters?year=2026',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        calls.push([name, q]);
        return { citQuarters: q.annualEstimate ? sample.CIT_2026_SHORT : none };
      },
    }),
  });
  try {
    await settle(8);
    t.deepEqual(calls, [['cit-quarters', { year: '2026' }]], 'read, once');
    t.equal(
      flat(page.one('cit-quarters-not-measured')),
      m['citQuarters.notMeasured'],
      'the 80% not measured, said'
    );
    t.notOk(page.one('cit-quarters-meets'), 'no reached or not reached');
    t.notOk(page.one('cit-quarters-estimate'), 'no estimate row');
    t.notOk(/\{\w+\}/.test(flat(page.root)), 'every word filled');
    fill(page.one('cit-quarters-annualEstimate'), '300000000');
    await settle(2);
    await page.click('cit-quarters-show');
    await settle(8);
    t.equal(calls.length, 2, 'with an estimate: read again');
    t.ok(page.one('cit-quarters-meets'), 'measured');
    t.ok(page.one('cit-quarters-estimate'), 'the estimate shown');
    t.notOk(page.one('cit-quarters-not-measured'), 'nothing unmeasured');
  } finally {
    page.unmount();
  }
  t.equal(
    m['citQuarters.estimateHelp'].startsWith('Optional'),
    true,
    'the field says it’s optional'
  );
  t.end();
});

test('ui r146: words in en, vi and pl; no issue number written as a colour', (t) => {
  const keys = [
    'orgType.brings.tt99',
    'forms.otherType.tt99',
    'forms.otherType.tt133',
    'forms.otherType.noType',
    'forms.chooseOne',
    'einv.reasonAdjusting.not-signed',
    'einv.adjusts',
    'einv.waitingFor',
    'einv.adjustedBy',
    'einv.list.adjusts',
    'einv.list.waiting',
    'einv.card.refusedCancelled',
    'einv.card.unknownCancelled',
    'einv.retry.done.sending',
    'einv.retry.done.still',
    'citQuarters.notMeasured',
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k]),
      [],
      `${lang}: every new key`
    );
    t.notOk(
      m['citQuarters.problem.estimate'],
      `${lang}: the estimate isn’t asked for`
    );
    const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
    for (const k of [...keys, 'einv.code.PACIOLI_NO_CREDENTIALS'])
      t.equal(
        params(m[k]),
        params(words('en')[k]),
        `${lang} ${k}: the same placeholders`
      );
  }
  t.end();
});

/*
 * core r102b (Product/UX r102 S2): the United States has organization types
 * (issue 107), so the old chart help never shows there. The nonprofit type
 * says what it brings under the field: the 501(c)(3) chart, and no FUTA. The
 * types are the server's own list.
 */
const US = {
  name: 'United States',
  code: 'us',
  currency: 'USD',
  fiscalYearStart: '01-01',
  dateFormat: 'MM/dd/yyyy',
  timeZone: null,
  timeZones: ['America/New_York'],
  charts: [
    'Standard Chart of Accounts',
    'United States - Nonprofit (net assets)',
  ],
  defaultChart: 'Standard Chart of Accounts',
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  organizationTypes: (
    require('../../models/organizationType') as typeof import('../../models/organizationType')
  ).offeredOrganizationTypes('us'),
  defaultOrganizationType: 'c-corp',
};

for (const lang of LANGS) {
  test(`core r102b: setup in ${lang}: Nonprofit says it is for 501(c)(3) organizations, with no FUTA`, async (t) => {
    const m = words(lang);
    const s = asOwner(lang, { country: 'United States', type: null });
    s.token = '';
    const page = await mountPage(path.join(pages, 'SetupCompany.vue'), {
      route: '/setup',
      mocks: apiMocks({
        setupStatus: async () => ({ setupNeeded: true, countries: [US] }),
      }),
    });
    try {
      await settle(6);
      t.ok(
        options(page.root, 'setup-org-type').some(
          (o) => o.value === 'nonprofit'
        ),
        'the server offers nonprofit'
      );
      await choose(page.root, 'setup-org-type', 'nonprofit');
      const said = flat(page.one('setup-type-brings'));
      t.equal(
        said,
        m['orgType.brings.nonprofit'],
        'what it brings, under the type'
      );
      t.ok(
        said.includes('501(c)(3)') && said.includes('FUTA'),
        '501(c)(3), and FUTA'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('core r102b: New company: Nonprofit says it is for 501(c)(3) organizations', async (t) => {
  const m = words('en');
  asOwner('en', { country: 'United States', type: null });
  const page = await mountPage(path.join(pages, 'Companies.vue'), {
    route: '/companies',
    mocks: apiMocks({
      companies: async () => ({
        owner: true,
        companies: [{ id: 'main', name: 'Sample Co (sample)' }],
        broken: [],
        archived: [],
        countries: [US],
      }),
    }),
  });
  try {
    await settle(8);
    await choose(page.root, 'companies-country', 'United States');
    await choose(page.root, 'companies-org-type', 'nonprofit');
    t.equal(
      flat(page.one('companies-type-brings')),
      m['orgType.brings.nonprofit'],
      'nonprofit: what it brings'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back (ui r151, verifier-2 r108 S4-1)', (t) =>
  takeBack(t, before, shared));

test('Settings: a household or a landlord that becomes a company is told to begin books of its own', async (t) => {
  const own = ['household', 'landlord'].map((value) => ({
    ...VN_TYPES[0],
    value,
    label: value,
    available: true,
    hiddenChart: true,
  }));
  const types = [
    ...VN_TYPES.filter((x) => !own.some((o) => o.value === x.value)).map(
      (x) => ({ ...x, available: true })
    ),
    ...own,
  ];
  for (const lang of LANGS)
    for (const [now, next, said] of [
      ['household', 'tt133', true],
      ['landlord', 'tt133', true],
      ['household', 'micro', true],
      ['household', 'landlord', false],
      ['tt133', 'household', false],
    ] as const) {
      asOwner(lang, { type: now });
      const page = await mountPage(path.join(pages, 'Settings.vue'), {
        route: '/settings',
        mocks: settingsMocks(now, types),
      });
      try {
        await settle(6);
        await openRow(page, 'org-type');
        t.notOk(page.one('org-type-own-books'), 'not before another is chosen');
        await choose(page.root, 'org-type-new', next);
        const notice = page.one('org-type-own-books');
        const m = words(lang);
        t.deepEqual(
          ['title', 'what', 'vat', 'open'].map(
            (k) =>
              !!notice &&
              flat(notice).includes(m[`settings.orgType.ownBooks.${k}`])
          ),
          // A change to micro waits for a fiscal year's start.
          [said, said, said && next !== 'micro', said],
          `${lang}: ${now} to ${next}`
        );
        t.equal(!!page.one('org-type-own-books-open'), said, 'the way there');
      } finally {
        page.unmount();
      }
    }
  t.end();
});
