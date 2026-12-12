/**
 * task u126, on synthetic data only, with the API mocked:
 * 1. Issue 126: Reports → Statutory forms only for a company with forms
 *    (Vietnam, India, a US company on the nonprofit pack); the page lists
 *    only the company's own country's forms, with an empty state when none
 *    applies.
 * 2. Issue 127: Tax templates with none: an empty state, in words.
 * 3. The invoice line (Product/UX SG4 S3-1): the invoice's columns beat
 *    the journal entry's; Tax beside Description; × after Description; a
 *    line's tax refusal cleared when its tax changes (S4-1); Select's
 *    invalid border (S4-2).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { formsOffered } from '../src/lib/nav';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';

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
    for (const k of ['localStorage', 'sessionStorage'])
      if (!g.window[k]) g.window[k] = store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
interface Company {
  country: string | null;
  organizationType?: string | null;
  reportingPack?: string | null;
  taxTemplates?: { name: string }[];
}
function asOwner(lang: Lang, c: Company) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Co (synthetic)',
      currency: 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Co (synthetic)',
      currency: 'USD',
      country: c.country,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: c.organizationType ?? null,
      reportingPack: c.reportingPack ?? null,
      accounts: [],
      taxTemplates: c.taxTemplates ?? [],
    },
  });
  return s.session;
}
const tr = (lang: Lang) => (k: string) => translate(lang, k);
const viewMocks = (view: (name: string, q: Any) => unknown) => ({
  'lib/focusHeading': { ...focusHeading },
  'lib/build': { ...build, checkBuild: async () => false },
  'lib/useApi': {
    api: { view: async (_tk: string, name: string, q: Any) => view(name, q) },
    token: () => TOKEN,
    handleError: (e: unknown) => String(e),
  },
});

/** A form summary as list_statutory_forms gives it (synthetic). */
const summary = (id: string, country: string, applies: boolean) => ({
  id,
  country,
  name: { local: id, en: id },
  basis: 'synthetic',
  kind: 'position',
  columns: [],
  status: 'preview',
  statusNote: null,
  applies,
});
const FORMS = [
  summary('VN-B01a-DNN', 'Vietnam', true),
  summary('IN-SCHEDULE-III-BS', 'India', false),
  summary('US-990-PVIII', 'United States', false),
];
const formsList = (applies: Record<string, boolean> = {}) => ({
  statutoryForms: {
    count: FORMS.length,
    forms: FORMS.map((f) => ({ ...f, applies: applies[f.id] ?? f.applies })),
  },
});

test('task u126 1a (issue 126): the Statutory forms link: Vietnam, India, a US nonprofit; not a US C corp, a Singapore company', (t) => {
  const cases: [Company, boolean][] = [
    [{ country: 'Vietnam', organizationType: 'tt133' }, true],
    [{ country: 'India' }, true],
    [{ country: 'United States', reportingPack: 'us-nonprofit' }, true],
    [{ country: 'United States', organizationType: 'c-corp' }, false],
    [{ country: 'United States', reportingPack: 'us-hoa' }, false],
    [{ country: 'Singapore' }, false],
    [{ country: null }, true],
  ];
  for (const [c, want] of cases) {
    asOwner('en', c);
    t.equal(
      formsOffered(),
      want,
      `${c.country ?? 'no country yet'}${
        c.reportingPack ? ` (${c.reportingPack})` : ''
      }${c.organizationType ? ` ${c.organizationType}` : ''}: ${
        want ? 'offered' : 'not offered'
      }`
    );
  }
  // A household business: still the r149 rule (no forms of its own).
  asOwner('en', { country: 'Vietnam', organizationType: 'household' });
  t.equal(formsOffered(), false, 'a Vietnamese household business: as before');
  t.end();
});

for (const lang of LANGS)
  test(`task u126 1b (issue 126): forms in ${lang}: a US C corp or a Singapore company sees an empty state, no form listed or read`, async (t) => {
    const m = tr(lang);
    // The address names another country's form, or the company's own
    // country's that isn't for it (the 990 lines, a C corp).
    for (const [country, form] of [
      ['United States', 'VN-B01a-DNN'],
      ['United States', 'US-990-PVIII'],
      ['Singapore', 'VN-B01a-DNN'],
    ]) {
      asOwner(lang, { country, organizationType: 'c-corp' });
      const calls: string[] = [];
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: `/forms?form=${form}`,
        mocks: viewMocks((name) => {
          calls.push(name);
          return formsList();
        }),
      });
      try {
        await settle(8);
        t.equal(
          flat(page.one('forms-none')),
          `${m('forms.none.title')} ${m('forms.none.what')}`,
          `${country}, ${form}: the empty state, in words`
        );
        t.notOk(page.one('form-choice'), `${country}, ${form}: no form choice`);
        t.deepEqual(calls, ['statutory-forms'], `${country}, ${form}: no form read`);
      } finally {
        page.unmount();
      }
    }
    t.end();
  });

test('task u126 1c (issue 126): a Vietnamese company: its own forms only (India’s and the US’s not listed); a US nonprofit: the 990 lines, no empty state', async (t) => {
  asOwner('en', { country: 'Vietnam', organizationType: 'tt133' });
  const calls: [string, Any][] = [];
  let page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms',
    mocks: viewMocks((name, q) => {
      calls.push([name, q]);
      return name === 'statutory-forms' ? formsList() : { statutoryForm: null };
    }),
  });
  try {
    await settle(8);
    const ids = allNodes(page.one('form-choice'))
      .filter((n) => n.tag === 'option')
      .map((n) => String(n.props.value));
    t.deepEqual(ids, ['VN-B01a-DNN'], 'Vietnam: its own form only');
    t.notOk(page.one('forms-none'), 'no empty state');
    t.equal(
      calls.find((c) => c[0] === 'statutory-form')?.[1].form,
      'VN-B01a-DNN',
      'its form read'
    );
  } finally {
    page.unmount();
  }
  asOwner('en', { country: 'United States', reportingPack: 'us-nonprofit' });
  page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms',
    mocks: viewMocks((name) =>
      name === 'statutory-forms'
        ? formsList({ 'US-990-PVIII': true })
        : { statutoryForm: null }
    ),
  });
  try {
    await settle(8);
    const ids = allNodes(page.one('form-choice'))
      .filter((n) => n.tag === 'option')
      .map((n) => String(n.props.value));
    t.deepEqual(ids, ['US-990-PVIII'], 'a US nonprofit: the 990 lines only');
    t.notOk(page.one('forms-none'), 'no empty state');
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of LANGS)
  test(`task u126 2 (issue 127): tax templates in ${lang}: none yet says so, and how to get one; some: no empty state`, async (t) => {
    const m = tr(lang);
    asOwner(lang, { country: 'United States' });
    let page = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
      route: '/tax-templates',
      mocks: viewMocks(() => ({ taxTemplates: { templates: [] } })),
    });
    try {
      await settle(6);
      t.equal(
        flat(page.one('tax-none')),
        `${m('tax.none.title')} ${m('tax.none.what')}`,
        'the empty state, in words'
      );
    } finally {
      page.unmount();
    }
    page = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
      route: '/tax-templates',
      mocks: viewMocks(() => ({
        taxTemplates: {
          templates: [
            {
              name: 'Sample Tax (synthetic)',
              totalRate: 5,
              details: [{ account: 'Sample Tax Payable', rate: 5 }],
              usedBy: [],
              lineCount: 0,
              defaultFor: [],
              frozen: false,
              reserved: false,
            },
          ],
        },
      })),
    });
    try {
      await settle(6);
      t.notOk(page.one('tax-none'), 'a template: no empty state');
      t.ok(
        page.where('data-template', 'Sample Tax (synthetic)').length,
        'the template’s card'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });

test('task u126 2b: the new words: in en, vi and pl, none left English, no plural-category key', (t) => {
  const keys = [
    'forms.none.title',
    'forms.none.what',
    'tax.none.title',
    'tax.none.what',
  ];
  for (const k of keys) {
    t.notOk(/\.(zero|one|two|few|many|other)$/.test(k), `${k}: not a plural key`);
    const en = translate('en', k);
    t.notEqual(en, k, `${k}: en`);
    for (const lang of ['vi', 'pl'] as Lang[])
      t.ok(
        translate(lang, k) !== k && translate(lang, k) !== en,
        `${k}: ${lang} has its own`
      );
  }
  t.end();
});

/* ---- 3. the invoice line ---- */
let refuseWith: ApiError | null = null;
const invoicePage = () =>
  mountPage(path.join(pages, 'NewInvoice.vue'), {
    route: '/new/sales-invoice',
    props: { side: 'sales' },
    mocks: {
      'lib/focusHeading': { ...focusHeading },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': {
        api: {
          view: async () => ({}),
          createDraft: async (_tk: string, kind: string) => {
            if (refuseWith) throw refuseWith;
            return { kind, replayed: false, draft: { name: 'SINV-1001' } };
          },
        },
        token: () => TOKEN,
        handleError: (e: unknown) => String(e),
      },
    },
  });
const setValue = async (n: TestNode | undefined, v: string) => {
  for (const key of ['onInput', 'onChange']) {
    const h = n?.props[key];
    const fs = (Array.isArray(h) ? h : [h]).filter(
      (f) => typeof f === 'function'
    );
    for (const f of fs) (f as (x: unknown) => unknown)({ target: { value: v } });
    if (fs.length) break;
  }
  await settle();
};

test('task u126 3a: the invoice line’s CSS: two classes beat .draft-line; Tax row 2 column 1, Description beside it, × in row 1; pickers and issues the whole line; Select marked invalid', (t) => {
  const vue = fs.readFileSync(path.join(pages, 'NewInvoice.vue'), 'utf8');
  const css = vue.slice(vue.indexOf('<style>'));
  const rule = (sel: string) => {
    const i = css.indexOf(`${sel} {`);
    return i < 0 ? '' : css.slice(i, css.indexOf('}', i)).replace(/\s+/g, ' ');
  };
  t.ok(
    rule('.draft-line.draft-line-invoice').includes(
      'grid-template-columns: minmax(0, 3fr) minmax(0, 1fr) minmax(0, 1.5fr) auto'
    ),
    'the columns, on .draft-line.draft-line-invoice (beats .draft-line)'
  );
  t.notOk(
    /(^|[^.\w-])\.draft-line-invoice \{/.test(css),
    'no single-class column rule left (the journal entry’s won over it)'
  );
  t.ok(
    rule('.draft-line-invoice > .draft-line-tax').includes('grid-column: 1;') &&
      rule('.draft-line-invoice > .draft-line-tax').includes('grid-row: 2;'),
    'Tax: row 2, column 1'
  );
  t.ok(
    rule('.draft-line-invoice > .draft-line-wide').includes('grid-column: 2 / -1;'),
    'Description: beside Tax'
  );
  t.ok(
    rule('.draft-line-invoice > .draft-line-remove').includes('grid-column: 4;') &&
      rule('.draft-line-invoice > .draft-line-remove').includes('grid-row: 1;'),
    '×: row 1, last column'
  );
  t.ok(
    rule('.draft-line-invoice > .draft-line-span').includes('grid-column: 1 / -1;'),
    'line issues: the whole line'
  );
  const sel = fs.readFileSync(
    path.resolve(__dirname, '../src/components/ui/Select.vue'),
    'utf8'
  );
  t.ok(
    /\.ui-select\[aria-invalid='true'\]\s*\{\s*border-color: var\(--color-status-danger-border\);/.test(
      sel
    ),
    'Select: the invalid border Input has (S4-2)'
  );
  t.end();
});

test('task u126 3b: the invoice line’s order (Tab): item, quantity, price, tax, description, ×; a line’s tax refusal cleared when its tax changes', async (t) => {
  asOwner('en', {
    country: 'Singapore',
    taxTemplates: [{ name: 'SR' }, { name: 'ZR' }],
  });
  const p = await invoicePage();
  try {
    await settle(6);
    await click(p.one('inv-add'));
    const line = p.byTest('inv-line')[0];
    const order = allNodes(line)
      .map((n) => String(n.props['data-test'] ?? ''))
      .filter((x) =>
        ['inv-item', 'inv-qty', 'inv-rate', 'inv-tax', 'inv-desc', 'inv-remove'].includes(x)
      );
    t.deepEqual(
      order,
      ['inv-item', 'inv-qty', 'inv-rate', 'inv-tax', 'inv-desc', 'inv-remove'],
      'the markup’s order: × after Description'
    );
    const at = (id: string) =>
      allNodes(p.byTest('inv-line')[0]).find((n) => n.props['data-test'] === id);
    await click(at('inv-remove'));
    await setValue(at('inv-item'), 'Sample Consulting (synthetic)');
    await setValue(at('inv-rate'), '100.00');
    await setValue(at('inv-tax'), 'SR');
    await setValue(p.one('inv-party') ?? undefined, 'Sample Customer (synthetic)');
    refuseWith = new ApiError(400, 'VALIDATION_ERROR', 'server words', {
      reason: 'SG_GST_NOT_REGISTERED',
      field: 'items[0].tax',
      tax: 'SR',
    });
    const f = allNodes(p.root).find((n) => n.tag === 'form')!;
    await (f.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await settle(4);
    const taxError = () =>
      p
        .byTest('field-error')
        .filter((n) => n.props['data-field'] === 'items[0].tax').length;
    t.equal(taxError(), 1, 'refused: the error at the line’s tax');
    t.equal(
      String(at('inv-tax')?.props['aria-invalid']),
      'true',
      'the tax marked invalid'
    );
    await setValue(at('inv-tax'), '');
    t.equal(taxError(), 0, '“No tax” chosen: the refusal gone at once');
    t.equal(
      String(at('inv-tax')?.props['aria-invalid']),
      'false',
      'no longer marked invalid'
    );
  } finally {
    refuseWith = null;
    p.unmount();
  }
  t.end();
});

async function click(n: TestNode | null | undefined) {
  if (!n) throw new Error('no button');
  const h = n.props.onClick;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') await f({ preventDefault() {} });
  await settle();
}

// The last test: signed out, the globals as before this spec.
test('task u126: signed out, the globals as before', (t) => {
  takeBack(t, before, shared);
});
