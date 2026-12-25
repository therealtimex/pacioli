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
 * 4. Issue 123 (p123 follow-up 1): the allocation method on the partners
 *    card: each recorded year, the owner's form, its checks, the write.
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
import {
  allocationIssues,
  allocationWrite,
  allocationYears,
  dueWithExtensions,
  taxYearSpan,
} from '../src/lib/partners';
import type { PartnersSettings } from '../src/lib/api';
import { FORM_1065_HARBOR } from '../gallery/sample/form1065';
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
  fiscalYearStart?: string;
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
      fiscalYearStart: c.fiscalYearStart ?? '2026-01-01',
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
        // Task ga4: StateBlock's empty state: its title, then what it means.
        t.ok(
          flat(page.one('forms-none')) === m('forms.none.title') &&
            flat(page.root).includes(m('forms.none.what')),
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
  test(`issue 261: tax templates in ${lang}: the items a till can’t sell yet`, async (t) => {
    asOwner(lang, { country: 'Vietnam' });
    for (const items of [
      undefined,
      [
        { item: 'Iced Tea', tax: 'Own in', takes: 'VAT-10-OUT', fits: [] },
        { item: 'Cake', tax: 'Own 7', takes: null, fits: [] },
      ],
    ]) {
      const page = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
        route: '/tax-templates',
        mocks: viewMocks(() => ({
          taxTemplates: { templates: [] },
          ...(items ? { tillItems: items } : {}),
        })),
      });
      await settle(6);
      const words = flat(page.one('tax-till-items'));
      if (items)
        t.ok(
          ['Iced Tea', 'VAT-10-OUT', 'Own in', 'Cake', 'Own 7'].every((w) =>
            words.includes(w)
          ) && !/tax\.|till\.|[{}]/.test(words),
          words
        );
      else t.equal(words, '', 'nothing when there are none');
      page.unmount();
    }
    t.end();
  });

for (const lang of LANGS)
  test(`issue 291: tax templates in ${lang}: what 1332's are, while there are none`, async (t) => {
    for (const type of ['tt133', 'micro']) {
      asOwner(lang, { country: 'Vietnam', organizationType: type });
      for (const fixedAssetVat of [true, undefined]) {
        const page = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
          route: '/tax-templates',
          mocks: viewMocks(() => ({
            taxTemplates: {
              templates: [
                {
                  name: 'VAT-8-IN-TSCD',
                  totalRate: 8,
                  details: [{ account: '1332 - Sample', rate: 8 }],
                  usedBy: [],
                  lineCount: 0,
                  defaultFor: [],
                  frozen: false,
                  reserved: true,
                },
              ],
            },
            ...(fixedAssetVat ? { fixedAssetVat } : {}),
          })),
        });
        await settle(6);
        const [offer, name] = ['tax-fixed-assets', 'tax-asset-name'].map((id) =>
          flat(page.one(id))
        );
        if (fixedAssetVat)
          t.ok(
            offer.includes('VAT-10-IN-TSCD') && !/tax\.|[{}]/.test(offer),
            `${type}: ${offer}`
          );
        else t.equal(offer, '', 'nothing once there is one');
        t.ok(name.includes('8%') && !/tax\.|[{}]/.test(name), name);
        if (type === 'micro')
          t.notOk(/133/.test(offer + name), 'no account numbers for the owner');
        page.unmount();
      }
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
      // Task ga6: the empty state is StateBlock's: tax-none is its title,
      // and what to do its description.
      t.deepEqual(
        [
          flat(page.one('tax-none')),
          flat(page.one('state-block')).endsWith(m('tax.none.what')),
        ],
        [m('tax.none.title'), true],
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

for (const lang of LANGS)
  test(`316: a tax's page in ${lang} says how each order stands`, async (t) => {
    asOwner(lang, { country: 'United States' });
    const states = ['draft', 'confirmed', 'closed', 'cancelled'];
    const page = await mountPage(path.join(pages, 'TaxTemplates.vue'), {
      route: '/tax-templates',
      mocks: viewMocks(() => ({
        taxTemplates: {
          templates: [
            {
              name: 'Sample Tax (synthetic)',
              totalRate: 5,
              details: [{ account: 'Sample Tax Payable', rate: 5 }],
              usedBy: states.map((status, i) => ({
                schemaName: i % 2 ? 'PurchaseOrder' : 'SalesOrder',
                name: `ORD-${i}`,
                status,
              })),
              lineCount: 4,
              defaultFor: [],
              frozen: true,
              reserved: false,
            },
          ],
        },
      })),
    });
    try {
      await settle(6);
      await click(page.one('tax-open'));
      await settle(6);
      const text = flat(page.one('tax-details'));
      const said = states.map((s, i) =>
        text.includes(`ORD-${i} (${tr(lang)(`tax.status.${s}`)})`)
      );
      t.deepEqual(said, [true, true, true, true], text);
      t.notOk(/tax\.status/.test(text), 'in words');
      t.deepEqual(
        allNodes(page.root)
          .map((n) => String(n.props?.href ?? ''))
          .filter((h) => h.includes('ORD-')),
        states.map((_, i) => `/orders/ORD-${i}`),
        'each opens the order’s own page'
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
    t.deepEqual(
      [
        at('inv-tax')?.props['aria-describedby'],
        p
          .byTest('field-error')
          .find((n) => n.props['data-field'] === 'items[0].tax')?.props.id,
      ],
      ['inv-tax-0-error', 'inv-tax-0-error'],
      'the error describes the field (S4-3)'
    );
    await setValue(at('inv-tax'), '');
    t.equal(taxError(), 0, '“No tax” chosen: the refusal gone at once');
    t.equal(
      at('inv-tax')?.props['aria-describedby'],
      undefined,
      'nothing to describe'
    );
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

test('task u126 3c (Product/UX SG4 S4-4): after a save, focus goes to the saved notice', async (t) => {
  asOwner('en', { country: 'Singapore', taxTemplates: [{ name: 'ZR' }] });
  const g = globalThis as Any;
  const had = Object.prototype.hasOwnProperty.call(g, 'document');
  const was = g.document;
  const focused: string[] = [];
  const p = await invoicePage();
  try {
    await settle(6);
    const at = (id: string) =>
      allNodes(p.byTest('inv-line')[0]).find((n) => n.props['data-test'] === id);
    await setValue(at('inv-item'), 'Sample Consulting (synthetic)');
    await setValue(at('inv-rate'), '100.00');
    await setValue(p.one('inv-party') ?? undefined, 'Sample Customer (synthetic)');
    g.document = {
      ...(was ?? {}),
      getElementById: (id: string) =>
        id === 'inv-saved' ? { focus: () => focused.push(id) } : null,
      querySelector: () => null,
    };
    const f = allNodes(p.root).find((n) => n.tag === 'form')!;
    await (f.props.onSubmit as (e: unknown) => Promise<void>)({
      preventDefault() {},
    });
    await settle(4);
    const notice = p.one('draft-saved');
    t.deepEqual(
      [notice?.props.id, String(notice?.props.tabindex)],
      ['inv-saved', '-1'],
      'the notice can take focus'
    );
    t.deepEqual(focused, ['inv-saved'], 'focus moved to it');
  } finally {
    if (had) g.document = was;
    else delete g.document;
    p.unmount();
  }
  t.end();
});

/* ---- 4. the allocation method on the partners card ---- */
test('task u126 4a: the allocation method’s years, window and write, as the server judges them', (t) => {
  t.deepEqual(
    taxYearSpan(2026, '2026-01-01'),
    { from: '2026-01-01', to: '2026-12-31' },
    'a calendar year'
  );
  t.deepEqual(
    taxYearSpan(2025, '2026-07-01'),
    { from: '2025-07-01', to: '2026-06-30' },
    'a fiscal year that begins in 2025'
  );
  t.equal(dueWithExtensions('2026-12-31'), '2027-09-15', 'calendar: 15 Sept');
  t.equal(dueWithExtensions('2026-06-30'), '2027-03-15', 'June year end');
  t.deepEqual(
    allocationYears('2026-12-12', '2026-01-01'),
    [2026, 2025],
    'from this year back to Form 1065’s first, 2025'
  );
  t.deepEqual(
    allocationYears('2026-03-01', '2026-07-01'),
    [2025],
    'before the fiscal year starts: the one in progress'
  );
  const f = (x: Partial<Parameters<typeof allocationIssues>[0]>) =>
    allocationIssues(
      {
        taxYear: '2025',
        method: 'proration',
        selectedOn: '2026-02-10',
        why: 'Partners’ consent (synthetic)',
        ...x,
      },
      '2026-01-01'
    ).map((i) => [i.field, i.key, i.params ?? null]);
  t.deepEqual(f({}), [], 'proration, dated in its window, with a reason: none');
  t.deepEqual(
    f({ selectedOn: '' }),
    [['selectedOn', 'partners.alloc.dateMissing', null]],
    'proration without its date'
  );
  t.deepEqual(
    f({ selectedOn: '2026-09-16' }),
    [['selectedOn', 'partners.alloc.dateLate', { year: '2025', due: '2026-09-15' }]],
    'a day after the due date with extensions'
  );
  t.deepEqual(f({ selectedOn: '2026-09-15' }), [], 'on the due date: in time');
  t.deepEqual(
    f({ selectedOn: '2024-12-31' }),
    [['selectedOn', 'partners.alloc.dateEarly', { year: '2025', from: '2025-01-01' }]],
    'before the year starts'
  );
  t.deepEqual(
    f({ method: 'interim-closing', selectedOn: '', why: ' ' }),
    [['why', 'partners.alloc.whyMissing', null]],
    'interim closing: no date needed; a reason always'
  );
  t.deepEqual(
    [
      allocationWrite({
        taxYear: '2025',
        method: 'proration',
        selectedOn: '2026-02-10',
        why: ' Minute book (synthetic) ',
      }),
      allocationWrite({
        taxYear: '2025',
        method: 'interim-closing',
        selectedOn: '2026-02-10',
        why: 'Kept (synthetic)',
      }),
    ],
    [
      {
        taxYear: '2025',
        method: 'proration',
        selectedOn: '2026-02-10',
        why: 'Minute book (synthetic)',
      },
      { taxYear: '2025', method: 'interim-closing', why: 'Kept (synthetic)' },
    ],
    'the write: a date only for proration (the server refuses one otherwise)'
  );
  t.end();
});

/** The partners' first record (2025), then a change of shares in 2026. */
const CHANGES: PartnersSettings['changes'] = [
  {
    change: 'APA-0004',
    effectiveFrom: '2026-07-01',
    words: 'synthetic',
    withdrawable: true,
  },
  {
    change: 'APA-0003',
    effectiveFrom: '2025-01-01',
    words: 'synthetic',
    withdrawable: false,
  },
];
const PARTNERS = (
  allocation: PartnersSettings['allocation'],
  changes: PartnersSettings['changes'] = CHANGES
): PartnersSettings => ({
  asOf: '2026-12-11',
  partners: [
    {
      party: 'Sample Partner A (synthetic)',
      partnerType: 'general',
      profitPercent: '50%',
      lossPercent: '50%',
      since: '2025-01-01',
    },
    {
      party: 'Sample Partner B (synthetic)',
      partnerType: 'limited',
      profitPercent: '50%',
      lossPercent: '50%',
      since: '2025-01-01',
    },
  ],
  left: [],
  changes,
  allocation,
  notes: { accounts: 'synthetic', guaranteedPayments: 'synthetic', split: 'synthetic' },
});
const RECORDED: PartnersSettings['allocation'] = [
  {
    taxYear: '2026',
    method: 'proration',
    recorded: true,
    selectedOn: '2026-02-10',
    why: 'Partners’ consent, minute book (synthetic)',
    recordedBy: 'Sample Owner',
    actionId: 'APA-0001',
    words: 'synthetic',
  },
  {
    taxYear: '2025',
    method: 'interim-closing',
    recorded: true,
    selectedOn: null,
    why: 'Kept (synthetic)',
    recordedBy: 'Sample Owner',
    actionId: 'APA-0002',
    words: 'synthetic',
  },
];
function card(
  partners: PartnersSettings,
  owner: boolean,
  sent: Any[],
  answer: (body: Any) => Any = () => ({
    changed: true,
    actionId: 'APA-0009',
    partnershipAllocationRequest: { changed: true, actionId: 'APA-0009' },
  }),
  openAllocYear?: string,
  // task set5: the allocation is the card's Settings part now.
  part: 'alloc' | 'register' = 'alloc'
) {
  return mountPage(
    path.resolve(__dirname, '../src/components/PartnersCard.vue'),
    {
      route: '/settings',
      props: { part, partners, owner, openAllocYear },
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': {
          api: {
            partyNames: async () => ({ parties: { names: [] } }),
            setApprovalSettings: async (_tk: string, body: Any) => {
              sent.push(body);
              const out = answer(body);
              if (out instanceof Error) throw out;
              return out;
            },
          },
          token: () => TOKEN,
          handleError: (e: unknown) => String(e),
        },
      },
    }
  );
}
/** Today as the card reads it (lib/format's today: a pinned clock too). */
const appToday = () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fmt = require('../src/lib/format') as typeof import('../src/lib/format');
  return fmt.today();
};
/** A date as the card writes it (the session's language). */
const dayOf = (_lang: Lang, iso: string) => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const fmt = require('../src/lib/format') as typeof import('../src/lib/format');
  return fmt.day(iso);
};

for (const lang of LANGS)
  test(`task u126 4b: the partners card in ${lang}: each recorded year, then any other; none: every year; a reader gets no form`, async (t) => {
    asOwner(lang, { country: 'United States', organizationType: 'partnership' });
    const T = (k: string, p?: Any) => translate(lang, k, p);
    let c = await card(PARTNERS(RECORDED), false, []);
    try {
      await settle(4);
      t.notOk(
        // task set5: the part is its Settings row's body; the row's h3
        // names it (partners.alloc.title), so no heading of its own.
        allNodes(c.one('partners-alloc')).some((n) => /^h[1-6]$/.test(n.tag)),
        'no heading of its own: the row names it'
      );
      t.deepEqual(
        c.byTest('partners-alloc-year').map(flat),
        [
          `${T('partners.alloc.year.proration', { year: '2026', date: dayOf(lang, '2026-02-10') })} “Partners’ consent, minute book (synthetic)”`,
          `${T('partners.alloc.year.interim', { year: '2025' })} “Kept (synthetic)”`,
        ],
        'each recorded year, latest first, with where it is kept'
      );
      t.equal(flat(c.one('partners-alloc-others')), T('partners.alloc.others'), 'then any other year');
      t.notOk(c.one('partners-alloc-open'), 'a reader: no button');
    } finally {
      c.unmount();
    }
    c = await card(PARTNERS([]), true, []);
    try {
      await settle(4);
      t.equal(flat(c.one('partners-alloc-none')), T('partners.alloc.none'), 'none recorded: every year');
      t.equal(flat(c.one('partners-alloc-open')), T('partners.alloc.open'), 'the owner: the button');
    } finally {
      c.unmount();
    }
    c = await card({ ...PARTNERS([]), allocation: undefined }, true, []);
    try {
      await settle(4);
      t.ok(c.one('partners-alloc-none'), 'an older server (no allocation): every year');
    } finally {
      c.unmount();
    }
    t.end();
  });

test('task u126 4c: the owner records a method: checked here first, then sent with the reason; the notice; a refusal in the server’s words', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const T = (k: string, p?: Any) => translate('en', k, p);
  const sent: Any[] = [];
  let refuse = false;
  const c = await card(PARTNERS([]), true, sent, (body) =>
    refuse
      ? new ApiError(400, 'VALIDATION_ERROR', 'Synthetic server sentence.', {
          field: 'partnershipAllocation.taxYear',
        })
      : {
          changed: true,
          actionId: 'APA-0009',
          partnershipAllocationRequest: {
            taxYear: body.partnershipAllocation.taxYear,
            method: body.partnershipAllocation.method,
            selectedOn: body.partnershipAllocation.selectedOn ?? null,
            changed: true,
            actionId: 'APA-0009',
            words: 'synthetic',
          },
        }
  );
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    t.ok(c.one('partners-alloc-form'), 'the form opens');
    const years = allNodes(c.one('partners-alloc-taxyear'))
      .filter((n) => n.tag === 'option')
      .map((n) => String(n.props.value));
    t.deepEqual(
      years,
      allocationYears(
        appToday(),
        '2026-01-01'
      ).map(String),
      'the years: this one back to 2025'
    );
    t.notOk(c.one('partners-alloc-date'), 'interim closing (the default): no date field');
    await setValue(c.one('partners-alloc-taxyear') ?? undefined, '2025');
    const radio = c.one('partners-alloc-proration')!;
    (radio.props.onChange as () => void)();
    await settle();
    t.ok(c.one('partners-alloc-date'), 'proration: the date field');
    const helpNode = c.where('id', 'partners-alloc-date-help')[0];
    const help = flat(helpNode);
    t.equal(
      help,
      T('partners.alloc.selectedOnHelp', { due: dayOf('en', '2026-09-15') }),
      'its help: the due date with extensions for 2025, no word joiner in it'
    );
    t.ok(
      allNodes(helpNode).some(
        (n) =>
          String(n.props.class ?? '').split(/\s+/).includes('whitespace-nowrap') &&
          flat(n) === dayOf('en', '2026-09-15')
      ),
      'the date kept whole: one nowrap span (Product/UX ask 2 S4-1; task ga8, spans not joiners)'
    );
    const form = c.one('partners-alloc-form')!;
    await (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
    await settle();
    t.deepEqual(sent, [], 'nothing sent with a field missing');
    t.deepEqual(
      c.byTest('field-error').map((n) => [n.props['data-field'], flat(n)]),
      [
        ['partners-alloc-date', T('partners.alloc.dateMissing')],
        ['partnershipAllocation.why', T('partners.alloc.whyMissing')],
      ],
      'the date and the reason, said at their fields'
    );
    await setValue(c.one('partners-alloc-date') ?? undefined, '2026-02-10');
    await setValue(c.one('partners-alloc-why') ?? undefined, 'Partners’ consent, minute book (synthetic)');
    await (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
    await settle(3);
    t.deepEqual(
      sent,
      [
        {
          partnershipAllocation: {
            taxYear: '2025',
            method: 'proration',
            selectedOn: '2026-02-10',
            why: 'Partners’ consent, minute book (synthetic)',
          },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Partners’ consent, minute book (synthetic)',
        },
      ],
      'sent once: the year, the method, its date, where it is kept (the log’s reason too)'
    );
    t.equal(
      flat(c.one('partners-notice')),
      T('partners.alloc.saved', {
        what: T('partners.alloc.year.proration', { year: '2025', date: dayOf('en', '2026-02-10') }),
        id: 'APA-0009',
      }),
      'the notice, the form closed'
    );
    t.notOk(c.one('partners-alloc-form'), 'closed');
    // A refusal: the server's sentence, in English, at the form.
    refuse = true;
    await click(c.one('partners-alloc-open'));
    await setValue(c.one('partners-alloc-why') ?? undefined, 'Kept (synthetic)');
    const form2 = c.one('partners-alloc-form')!;
    await (form2.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
    await settle(3);
    const err = c.one('partners-alloc-error');
    t.equal(flat(err), 'Synthetic server sentence.', 'the server’s sentence');
    t.equal(err?.props.lang, 'en', 'marked as English');
    t.equal(sent[1].partnershipAllocation.selectedOn, undefined, 'interim closing: no date sent');
  } finally {
    c.unmount();
  }
  t.end();
});

test('task u126 4c2 (verifier v1 S4-1): a save with no id back says only what was recorded', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const c = await card(PARTNERS([]), true, [], () => ({
    changed: true,
    actionId: null,
    partnershipAllocationRequest: { changed: true, actionId: null },
  }));
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    await setValue(c.one('partners-alloc-why') ?? undefined, 'Kept (synthetic)');
    const form = c.one('partners-alloc-form')!;
    await (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
    await settle(3);
    const year = String(allocationYears(appToday(), '2026-01-01').find((y) => y === 2026) ?? 2026);
    t.equal(
      flat(c.one('partners-notice')),
      translate('en', 'partners.alloc.savedNoId', {
        what: translate('en', 'partners.alloc.year.interim', { year }),
      }),
      'no empty id'
    );
  } finally {
    c.unmount();
  }
  t.end();
});

test('task u126 4d: the allocation words: en, vi and pl each their own, every placeholder kept, no plural-category key', (t) => {
  const keys = [
    'title', 'what', 'year.interim', 'year.proration', 'others', 'none',
    'open', 'taxYear', 'method', 'interim', 'proration', 'selectedOn',
    'selectedOnHelp', 'whyProration', 'whyInterim', 'whyHelpProration',
    'whyHelpInterim', 'yearSpan', 'save', 'cancel', 'dateMissing',
    'dateLate', 'dateEarly', 'whyMissing', 'saved', 'savedNoId', 'same',
  ].map((k) => `partners.alloc.${k}`);
  t.equal(keys.length, 27, 'the section’s 27 words');
  const en: Record<string, string> = Object.fromEntries(
    keys.map((k) => [k, translate('en', k)])
  );
  for (const k of keys) {
    t.notEqual(en[k], k, `${k}: en`);
    t.notOk(/\.(zero|one|two|few|many|other)$/.test(k), `${k}: not a plural key`);
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    for (const lang of ['vi', 'pl'] as Lang[]) {
      const w = translate(lang, k);
      // The fiscal year's label is only its year and dates.
      if (k !== 'partners.alloc.yearSpan')
        t.ok(w !== k && w !== en[k], `${k}: ${lang} has its own`);
      else t.notEqual(w, k, `${k}: ${lang}`);
      t.equal(holes(w), holes(en[k]), `${k}: ${lang} keeps the placeholders`);
    }
  }
  t.end();
});

test('task u126 4e (Product/UX u126 Q1, B-S3-4): the section only where it can matter; set5: the register’s page always says the split', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const one = [CHANGES[1]];
  let c = await card(PARTNERS([], one), true, []);
  try {
    await settle(4);
    t.notOk(c.one('partners-alloc'), 'one record, nothing recorded: no section');
  } finally {
    c.unmount();
  }
  c = await card(PARTNERS([RECORDED![1]], one), true, []);
  try {
    await settle(4);
    t.ok(c.one('partners-alloc'), 'a year recorded: the section');
  } finally {
    c.unmount();
  }
  c = await card(PARTNERS([]), true, []);
  try {
    await settle(4);
    t.ok(c.one('partners-alloc'), 'shares changed: the section');
    t.notOk(
      c.one('partners-notes') || c.one('partners-today'),
      'the Settings part: the section alone, not the register'
    );
  } finally {
    c.unmount();
  }
  // task set5: the register's part (its page) has no allocation section,
  // so its notes say how a year is split, changed shares or not.
  for (const changes of [one, undefined]) {
    c = await card(
      PARTNERS([], changes),
      true,
      [],
      undefined,
      undefined,
      'register'
    );
    try {
      await settle(4);
      t.ok(
        !c.one('partners-alloc') && c.where('data-note', 'split').length === 1,
        `the register (${changes ? 'one record' : 'shares changed'}): no section, the split bullet`
      );
    } finally {
      c.unmount();
    }
  }
  t.end();
});

test('task u126 4f (Product/UX u126 B-S2-1, Q3): the form opens on the year with a change, as that year uses it now; another year, its own; the note kept', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const c = await card(PARTNERS(RECORDED), true, []);
  const checked = () =>
    ['interim-closing', 'proration'].filter(
      (m) => c.one(`partners-alloc-${m}`)?.props.checked
    );
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    const year = String(
      allNodes(c.one('partners-alloc-taxyear')).find(
        (n) => n.tag === 'select'
      )?.props.value ??
        c.one('partners-alloc-taxyear')?.props.value
    );
    t.equal(year, '2026', 'the latest year with a change of shares');
    t.deepEqual(checked(), ['proration'], '2026 as it is recorded: proration');
    t.equal(
      String(c.one('partners-alloc-date')?.props.value),
      '2026-02-10',
      'with its date'
    );
    t.equal(String(c.one('partners-alloc-why')?.props.value ?? ''), '', 'the note empty');
    await setValue(c.one('partners-alloc-why') ?? undefined, 'A note (synthetic)');
    await setValue(c.one('partners-alloc-taxyear') ?? undefined, '2025');
    t.deepEqual(checked(), ['interim-closing'], '2025: as recorded, an interim closing');
    t.notOk(c.one('partners-alloc-date'), 'no date');
    t.equal(
      String(c.one('partners-alloc-why')?.props.value),
      'A note (synthetic)',
      'the note kept across the year'
    );
    t.equal(
      flat(c.where('for', 'partners-alloc-why')[0]),
      translate('en', 'partners.alloc.whyInterim'),
      'an interim closing: the note asks why'
    );
  } finally {
    c.unmount();
  }
  t.end();
});

test('task u126 4f2 (Product/UX u126 Q3): the default year is the latest with a change (the partners’ first record isn’t one); a reopened form starts with no note', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const yearOf = (c: Any) => String(c.one('partners-alloc-taxyear')?.props.value);
  const first = (d: string): PartnersSettings['changes'][number] => ({
    change: 'APA-0003',
    effectiveFrom: d,
    words: 'synthetic',
    withdrawable: false,
  });
  // A change in 2025 only: 2025, not this year.
  let c = await card(
    PARTNERS([], [{ ...first('2025-07-01'), change: 'APA-0004' }, first('2025-01-01')]),
    true,
    []
  );
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    t.equal(yearOf(c), '2025', 'a change in 2025: 2025');
    await setValue(c.one('partners-alloc-why') ?? undefined, 'Typed, then cancelled (synthetic)');
    await click(c.one('partners-alloc-cancel'));
    await click(c.one('partners-alloc-open'));
    t.equal(String(c.one('partners-alloc-why')?.props.value ?? ''), '', 'reopened: no note');
  } finally {
    c.unmount();
  }
  // Only the first record (in 2025), a year recorded: no year has a
  // change, so the latest year.
  c = await card(PARTNERS([RECORDED![1]], [first('2025-01-01')]), true, []);
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    t.equal(
      yearOf(c),
      String(allocationYears(appToday(), '2026-01-01')[0]),
      'the first record isn’t a change: the latest year'
    );
  } finally {
    c.unmount();
  }
  t.end();
});

test('task u126 4g (Product/UX u126 B-S3-2): “Nothing changed” keeps the form open, said as a status; the link target opens a year; a fiscal year shows its dates', async (t) => {
  asOwner('en', { country: 'United States', organizationType: 'partnership' });
  const sent: Any[] = [];
  let c = await card(PARTNERS(RECORDED), true, sent, (body) => ({
    changed: false,
    actionId: null,
    partnershipAllocationRequest: {
      taxYear: body.partnershipAllocation.taxYear,
      method: body.partnershipAllocation.method,
      selectedOn: body.partnershipAllocation.selectedOn ?? null,
      changed: false,
      actionId: null,
      words: 'synthetic',
    },
  }));
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    await setValue(c.one('partners-alloc-why') ?? undefined, 'A better note (synthetic)');
    const form = c.one('partners-alloc-form')!;
    await (form.props.onSubmit as (e: unknown) => Promise<void>)({ preventDefault() {} });
    await settle(3);
    t.equal(sent.length, 1, 'sent');
    t.ok(c.one('partners-alloc-form'), 'the form stays open');
    const same = c.one('partners-alloc-same');
    t.equal(
      flat(same),
      translate('en', 'partners.alloc.same', {
        what: translate('en', 'partners.alloc.year.proration', {
          year: '2026',
          date: dayOf('en', '2026-02-10'),
        }),
      }),
      'said under it'
    );
    t.equal(same?.props.role, 'status', 'as a status, not an error');
    t.notOk(c.one('partners-alloc-error'), 'no error');
  } finally {
    c.unmount();
  }
  c = await card(PARTNERS(RECORDED), true, [], undefined, '2025');
  try {
    await settle(4);
    t.ok(c.one('partners-alloc-form'), '?focus=partners-allocation&year=2025: the form open');
    t.deepEqual(
      ['interim-closing', 'proration'].filter(
        (m) => c.one(`partners-alloc-${m}`)?.props.checked
      ),
      ['interim-closing'],
      'on 2025, as recorded'
    );
  } finally {
    c.unmount();
  }
  c = await card(PARTNERS(RECORDED), false, [], undefined, '2025');
  try {
    await settle(4);
    t.notOk(c.one('partners-alloc-form'), 'a reader: no form, even asked');
  } finally {
    c.unmount();
  }
  asOwner('en', {
    country: 'United States',
    organizationType: 'partnership',
    fiscalYearStart: '2025-07-01',
  });
  c = await card(PARTNERS(RECORDED), true, []);
  try {
    await settle(4);
    await click(c.one('partners-alloc-open'));
    const labels = allNodes(c.one('partners-alloc-taxyear'))
      .filter((n) => n.tag === 'option')
      .map((n) => flat(n));
    t.equal(
      labels[labels.length - 1],
      translate('en', 'partners.alloc.yearSpan', {
        year: '2025',
        from: dayOf('en', '2025-07-01'),
        to: dayOf('en', '2026-06-30'),
      }),
      'a fiscal year from July: its dates beside it'
    );
    t.ok(
      flat(c.byTest('partners-alloc-year')[1]).startsWith(
        translate('en', 'partners.alloc.year.interim', {
          year: translate('en', 'partners.alloc.yearSpan', {
            year: '2025',
            from: dayOf('en', '2025-07-01'),
            to: dayOf('en', '2026-06-30'),
          }),
        })
      ),
      'its recorded line names the dates too (Product/UX ask 2 S4-2)'
    );
  } finally {
    c.unmount();
  }
  t.end();
});

test('task u126 4h (Product/UX u126 B-S3-3): Form 1065 says how a year with a change is split, with the owner’s link to change it; one part: nothing', async (t) => {
  const PAGE = path.join(pages, 'Form1065.vue');
  const mount = (allocation: Any, owner = true) => {
    const s = ses();
    asOwner('en', { country: 'United States', organizationType: 'partnership' });
    if (!owner) s.signIn(TOKEN, 'Sample Approver', 'approver', null, 'approver');
    return mountPage(PAGE, {
      route: '/form-1065?taxYear=2025',
      mocks: viewMocks(() => ({
        form1065: { ...FORM_1065_HARBOR, taxYear: '2025', allocation },
      })),
    });
  };
  let p = await mount({
    status: 'prorated',
    method: 'proration',
    selectedOn: '2026-02-10',
    recorded: true,
  });
  try {
    await settle(8);
    const line = p.one('form-1065-allocation');
    t.ok(
      flat(line).startsWith(
        translate('en', 'f1065.alloc.proration', {
          year: '2025',
          date: dayOf('en', '2026-02-10'),
        })
      ),
      'prorated: by days, with the date'
    );
    const link = p.one('form-1065-allocation-change');
    t.equal(flat(link), translate('en', 'f1065.alloc.change'), 'the link');
    t.equal(
      String(link?.props.href),
      '/settings?focus=partners-allocation&year=2025',
      'to the section, on that year'
    );
  } finally {
    p.unmount();
  }
  p = await mount(
    { status: 'split', method: 'interim-closing', selectedOn: null, recorded: false },
    false
  );
  try {
    await settle(8);
    t.equal(
      flat(p.one('form-1065-allocation')),
      translate('en', 'f1065.alloc.interim', { year: '2025' }),
      'split: at each change; not the owner: no link'
    );
  } finally {
    p.unmount();
  }
  p = await mount({ status: 'one-part', method: 'interim-closing', selectedOn: null, recorded: false });
  try {
    await settle(8);
    t.notOk(p.one('form-1065-allocation'), 'one part: nothing said');
  } finally {
    p.unmount();
  }
  t.end();
});

test('task u126 3d (Product/UX u126 A-S3-1): × comes after the pickers in the line’s markup', (t) => {
  const vue = fs.readFileSync(path.join(pages, 'NewInvoice.vue'), 'utf8');
  const tpl = vue.slice(vue.indexOf('<template>'), vue.indexOf('<style>'));
  const at = (x: string) => tpl.indexOf(x);
  t.ok(
    at('data-test="inv-desc"') < at('<LineDimensionPicker') &&
      at('<LineDimensionPicker') < at('<LineRestrictionPicker') &&
      at('<LineRestrictionPicker') < at('class="draft-line-remove"') &&
      at('class="draft-line-remove"') < at('draft-line-issues'),
    'description, pickers, ×, then the line’s issues'
  );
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
