import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import { serverIssues } from '../src/lib/draftForm';
import * as focusHeading from '../src/lib/focusHeading';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import {
  SG_PURCHASE_CODES,
  SG_SUPPLY_CODES,
  sgGstLabel,
  sgGstRefusalWords,
} from '../src/lib/sgGst';
import { taxesForSide } from '../src/lib/vatReturn';
import * as server from '../../regional/sg';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * issue 120 SG4 (Product/UX words-120, "SG4: the GST codes"), on synthetic
 * data only, with the API mocked:
 * 1. The page's code lists are regional/sg.ts's.
 * 2. The picker: a sale offers SR, ZR, ES33, ESN33 and OS; a purchase TX,
 *    ZP, EP, OP and NR, in IRAS's order, then any other template as given.
 *    Another country is untouched.
 * 3. Each code reads "{code} - {description}" in en, vi and pl; another
 *    name as given.
 * 4. The server's refusal of a line's code (SG_GST_CODE_OTHER_SIDE,
 *    SG_GST_NOT_REGISTERED; the code in details.tax) is said in the
 *    owner's words; the English is Product/UX's, as the server says it.
 * 5. The page: the options and their words; a refusal at the line's tax.
 * Issue 120 SG9a: SRLVG and SRCA-S come last on a sale, ME last on a
 * purchase (Product/UX S4-1), with the brief's labels in en, vi and pl;
 * the till offers no code.
 * Issue 120 SG9b: TXCA and TXRC-TS follow ME on a purchase, with their
 * labels in en, vi and pl; the purchase refusal lists them; a company
 * without TXRC-TS (setup doesn't make it) isn't offered it; without a GST
 * registration number they are refused in their own words (the buyer
 * accounts for the GST: the verifier's S4-4), TX in SG4's.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const OTHER = 'Sample other tax (synthetic)';
// Scrambled, both sides, with a template that isn't a GST code.
const TEMPLATES = [
  'OS',
  'SRCA-S',
  'TX',
  'TXRC-TS',
  OTHER,
  'NR',
  'ME',
  'SR',
  'EP',
  'ESN33',
  'ZP',
  'TXCA',
  'SRLVG',
  'ZR',
  'OP',
  'ES33',
];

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
function asOwner(lang: Lang) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Trading Pte. Ltd. (sample)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Trading Pte. Ltd. (sample)',
      currency: 'SGD',
      country: 'Singapore',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      accounts: [],
      taxTemplates: TEMPLATES.map((name) => ({ name })),
    },
  });
  return s.session;
}

/** What the next createDraft does: refuse with this, or answer. */
let refuseWith: ApiError | null = null;
const page = (side: 'sales' | 'purchase') =>
  mountPage(path.join(pages, 'NewInvoice.vue'), {
    route: `/new/${side}-invoice`,
    props: { side },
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

test('issue 120 SG4 1: the page’s code lists are regional/sg.ts’s', (t) => {
  t.deepEqual([...SG_SUPPLY_CODES], [...server.SG_GST_SALES_CODES], 'supplies');
  t.deepEqual([...SG_PURCHASE_CODES], [...server.SG_GST_PURCHASE_CODES], 'purchases');
  t.end();
});

test('issue 120 SG4 2: a sale offers the supply codes, a purchase the purchase codes, in IRAS’s order; the rest as given; another country untouched', (t) => {
  t.deepEqual(
    taxesForSide(TEMPLATES, 'sales', 'Singapore'),
    ['SR', 'ZR', 'ES33', 'ESN33', 'OS', 'SRLVG', 'SRCA-S', OTHER],
    'a sale'
  );
  t.deepEqual(
    taxesForSide(TEMPLATES, 'purchase', 'Singapore'),
    ['TX', 'ZP', 'EP', 'OP', 'NR', 'ME', 'TXCA', 'TXRC-TS', OTHER],
    'a purchase'
  );
  t.deepEqual(
    taxesForSide(['B other (synthetic)', 'A other (synthetic)'], 'sales', 'Singapore'),
    ['B other (synthetic)', 'A other (synthetic)'],
    'other names keep their order'
  );
  for (const country of ['United States', 'Vietnam', null])
    t.deepEqual(
      taxesForSide(TEMPLATES, 'sales', country),
      TEMPLATES,
      `${country ?? 'no country'}: as given`
    );
  t.end();
});

test('issue 120 SG4 3: each code reads “{code} - {description}” in en, vi and pl; another name as given', (t) => {
  t.deepEqual(
    [...SG_SUPPLY_CODES, ...SG_PURCHASE_CODES].map((c) =>
      sgGstLabel(c, (k, p) => translate('en', k, p))
    ),
    [
      'SR - Standard-rated supplies (9%)',
      'ZR - Zero-rated supplies',
      'ES33 - Exempt supplies under Regulation 33',
      'ESN33 - Exempt supplies not under Regulation 33',
      'OS - Out-of-scope supplies',
      'SRLVG - Imported low-value goods to customers not registered for GST (9%)',
      'SRCA-S - Goods under customer accounting: the customer accounts for the GST',
      'TX - Standard-rated purchases (9%), for taxable supplies',
      'ZP - Zero-rated purchases from GST-registered suppliers',
      'EP - Exempt purchases',
      'OP - Out-of-scope purchases',
      'NR - Purchases from suppliers not registered for GST',
      'ME - Imports with GST suspended (Major Exporter Scheme or another approved scheme)',
      'TXCA - Goods bought under customer accounting: you account for the GST and claim it back (9%)',
      'TXRC-TS - Imported services and low-value goods under reverse charge: you account for the GST and claim it back (9%)',
    ],
    'en: in IRAS’s sense (TX for taxable supplies, ZP from a registered supplier)'
  );
  for (const lang of LANGS) {
    const tr = (k: string, p?: Record<string, string | number>) =>
      translate(lang, k, p);
    for (const c of [...SG_SUPPLY_CODES, ...SG_PURCHASE_CODES]) {
      const label = sgGstLabel(c, tr);
      t.ok(
        label.startsWith(`${c} - `) &&
          !label.includes('sgGst.') &&
          label.length > c.length + 6,
        `${lang} ${label}`
      );
    }
    t.equal(sgGstLabel(OTHER, tr), OTHER, `${lang}: another name as given`);
  }
  t.end();
});

test('issue 120 SG4 4: the server’s refusal of a line’s code, in the owner’s words', (t) => {
  const en = (r: { key: string; params: Record<string, string> } | null) =>
    r ? translate('en', r.key, r.params) : null;
  t.equal(
    en(sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE', tax: 'TX' })),
    'TX is a code for purchases. On a sale, use SR, ZR, ES33, ESN33, OS, SRLVG or SRCA-S. Nothing was saved.',
    'a purchase code on a sale (the server’s own sentence)'
  );
  t.equal(
    en(sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE', tax: 'SR' })),
    'SR is a code for sales. On a purchase, use TX, ZP, EP, OP, NR, ME, TXCA or TXRC-TS. Nothing was saved.',
    'a supply code on a purchase'
  );
  t.equal(
    en(sgGstRefusalWords({ reason: 'SG_GST_NOT_REGISTERED', tax: 'SR' })),
    'SR charges GST, and this company has no GST registration number in Settings. Leave the line without a GST code, or add the number in Settings if the company is registered. Nothing was saved.',
    'SR with no GST registration number'
  );
  t.deepEqual(
    [
      sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE' }),
      sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE', tax: 'VAT-10-IN' }),
      sgGstRefusalWords({ reason: 'SOMETHING_ELSE', tax: 'SR' }),
    ],
    [null, null, null],
    'anything else: the server’s message stays'
  );
  for (const lang of LANGS)
    for (const [reason, tax] of [
      ['SG_GST_CODE_OTHER_SIDE', 'NR'],
      ['SG_GST_CODE_OTHER_SIDE', 'OS'],
      ['SG_GST_NOT_REGISTERED', 'TX'],
    ]) {
      const r = sgGstRefusalWords({ reason, tax })!;
      const said = translate(lang, r.key, r.params);
      t.ok(said.startsWith(`${tax} `) && !said.includes('{'), `${lang}: ${said}`);
    }
  t.deepEqual(
    serverIssues(
      { field: 'items[1].tax', reason: 'SG_GST_NOT_REGISTERED', tax: 'SR' },
      [0, 2],
      'items',
      'server words'
    ),
    [
      {
        field: 'items[2].tax',
        key: 'sgGst.refuse.notRegistered',
        params: { code: 'SR' },
        message: 'server words',
      },
    ],
    'serverIssues: on the page’s own line, with the words’ key'
  );
  t.end();
});

test('issue 120 SG4 5: the page: each side’s codes in words; a refusal at the line’s tax', async (t) => {
  for (const lang of LANGS)
    for (const side of ['sales', 'purchase'] as const) {
      asOwner(lang);
      const p = await page(side);
      try {
        await settle(6);
        const options = allNodes(p.byTest('inv-tax')[0]).filter(
          (n) => n.tag === 'option'
        );
        const codes = side === 'sales' ? SG_SUPPLY_CODES : SG_PURCHASE_CODES;
        t.deepEqual(
          options.map((n) => String(n.props.value ?? '')),
          ['', ...codes, OTHER],
          `${lang} ${side}: no tax, its side’s codes, then the rest`
        );
        t.deepEqual(
          options.slice(1).map((n) => textOf(n).trim()),
          [
            ...codes.map((c) =>
              translate(lang, 'sgGst.option', {
                code: c,
                desc: translate(lang, `sgGst.desc.${c}`),
              })
            ),
            OTHER,
          ],
          `${lang} ${side}: “{code} - {description}”`
        );
      } finally {
        p.unmount();
      }
    }

  asOwner('en');
  const p = await page('sales');
  try {
    await settle(6);
    const line = p.byTest('inv-line')[0];
    const at = (id: string) =>
      allNodes(line).find((n) => n.props['data-test'] === id);
    await setValue(at('inv-item'), 'Sample Consulting (synthetic)');
    await setValue(at('inv-rate'), '100.00');
    await setValue(at('inv-tax'), 'SR');
    await setValue(p.byTest('inv-party')[0], 'Sample Customer (synthetic)');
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
    const field = p.where('data-field', 'items[0].tax')[0];
    t.ok(
      textOf(field).includes(
        'SR charges GST, and this company has no GST registration number in Settings.'
      ),
      `at the line’s tax: ${textOf(field).replace(/\s+/g, ' ').slice(0, 140)}`
    );
  } finally {
    refuseWith = null;
    p.unmount();
  }
  t.end();
});

test('issue 120 SG9a: SRLVG and SRCA-S last on a sale, ME last on a purchase; the brief’s labels in en, vi and pl; the till offers no code', (t) => {
  t.deepEqual(
    [...SG_SUPPLY_CODES],
    ['SR', 'ZR', 'ES33', 'ESN33', 'OS', 'SRLVG', 'SRCA-S'],
    'sales: SG4’s five in IRAS’s order, then SRLVG and SRCA-S (Product/UX S4-1)'
  );
  t.deepEqual(
    [...SG_PURCHASE_CODES],
    ['TX', 'ZP', 'EP', 'OP', 'NR', 'ME', 'TXCA', 'TXRC-TS'],
    'purchases: SG4’s five, then ME (and SG9b’s TXCA and TXRC-TS)'
  );
  const sale = taxesForSide(TEMPLATES, 'sales', 'Singapore');
  const purchase = taxesForSide(TEMPLATES, 'purchase', 'Singapore');
  t.deepEqual(
    [sale.slice(5, 7), purchase.slice(5, 6)],
    [['SRLVG', 'SRCA-S'], ['ME']],
    'the picker: the new codes after the existing ones, before any other template'
  );
  t.notEqual(sale[sale.indexOf('SR') + 1], 'SRCA-S', 'SRCA-S is never the row under SR');
  t.deepEqual(
    [sale.includes('ME'), purchase.includes('SRLVG'), purchase.includes('SRCA-S')],
    [false, false, false],
    'each new code on its own side only'
  );
  const brief: Record<string, Record<Lang, string>> = {
    SRLVG: {
      en: 'Imported low-value goods to customers not registered for GST (9%)',
      vi: 'Hàng nhập khẩu giá trị thấp bán cho khách hàng chưa đăng ký GST (9%)',
      pl: 'Importowane towary o niskiej wartości dla nabywców niezarejestrowanych jako podatnicy GST (9%)',
    },
    'SRCA-S': {
      en: 'Goods under customer accounting: the customer accounts for the GST',
      vi: 'Hàng thuộc diện bên mua kê khai: bên mua hạch toán GST',
      pl: 'Towary objęte rozliczeniem przez nabywcę: GST rozlicza nabywca',
    },
    ME: {
      en: 'Imports with GST suspended (Major Exporter Scheme or another approved scheme)',
      vi: 'Hàng nhập khẩu được tạm hoãn GST (chương trình MES hoặc chương trình được phê duyệt khác)',
      pl: 'Import z zawieszonym GST (program MES lub inny zatwierdzony program)',
    },
  };
  for (const lang of LANGS)
    for (const [code, words] of Object.entries(brief))
      t.equal(
        sgGstLabel(code, (k, p) => translate(lang, k, p)),
        `${code} - ${words[lang]}`,
        `${lang} ${code}: the key sgGst.desc.${code} holds the hyphen as is`
      );
  for (const lang of LANGS) {
    const r = sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE', tax: 'ME' })!;
    const said = translate(lang, r.key, r.params);
    t.ok(
      said.startsWith('ME ') && said.includes('OS, SRLVG') && said.includes('SRCA-S'),
      `${lang}: ME on a sale, the sale’s codes listed: ${said}`
    );
    const back = sgGstRefusalWords({ reason: 'SG_GST_CODE_OTHER_SIDE', tax: 'SRCA-S' })!;
    t.ok(
      translate(lang, back.key, back.params).includes('NR'),
      `${lang}: SRCA-S on a purchase, the purchase codes listed`
    );
  }
  // The till has no code picker: a till line takes its item's template
  // (agent-tools/till/tillWrites.ts sets only the item, quantity and rate).
  const tillFiles = [
    path.join(pages, 'Till.vue'),
    path.join(pages, 'TillSession.vue'),
    path.join(pages, 'TillClose.vue'),
    ...fs
      .readdirSync(path.resolve(pages, '../components/till'))
      .filter((f) => f.endsWith('.vue'))
      .map((f) => path.resolve(pages, '../components/till', f)),
  ];
  t.deepEqual(
    tillFiles.filter((f) =>
      /sgGst|taxesForSide|inv-tax|SRLVG|SRCA-S|taxTemplates/.test(
        fs.readFileSync(f, 'utf8')
      )
    ),
    [],
    `the till offers no GST code (${tillFiles.length} files read)`
  );
  t.end();
});

test('issue 120 SG9b: TXCA and TXRC-TS after ME on a purchase, never on a sale; their labels in en, vi and pl; the refusal lists them; no TXRC-TS where the company has none', (t) => {
  const purchase = taxesForSide(TEMPLATES, 'purchase', 'Singapore');
  t.deepEqual(
    purchase.slice(4, 8),
    ['NR', 'ME', 'TXCA', 'TXRC-TS'],
    'the picker: …NR, ME, TXCA, TXRC-TS, before any other template'
  );
  const sale = taxesForSide(TEMPLATES, 'sales', 'Singapore');
  t.deepEqual(
    [sale.includes('TXCA'), sale.includes('TXRC-TS')],
    [false, false],
    'a sale offers neither'
  );
  t.deepEqual(
    taxesForSide(
      TEMPLATES.filter((n) => n !== 'TXRC-TS'),
      'purchase',
      'Singapore'
    ).slice(4, 8),
    ['NR', 'ME', 'TXCA', OTHER],
    'a company without the TXRC-TS template (setup doesn’t make it): not offered'
  );
  const words: Record<string, Record<Lang, string>> = {
    TXCA: {
      en: 'Goods bought under customer accounting: you account for the GST and claim it back (9%)',
      vi: 'Hàng mua thuộc diện bên mua kê khai: bạn hạch toán GST rồi khấu trừ lại (9%)',
      pl: 'Towary kupione z rozliczeniem przez nabywcę: rozliczasz GST i odliczasz go (9%)',
    },
    'TXRC-TS': {
      en: 'Imported services and low-value goods under reverse charge: you account for the GST and claim it back (9%)',
      vi: 'Dịch vụ nhập khẩu và hàng giá trị thấp theo cơ chế người mua tự tính thuế: bạn hạch toán GST rồi khấu trừ lại (9%)',
      pl: 'Importowane usługi i towary o niskiej wartości z odwrotnym obciążeniem: rozliczasz GST i odliczasz go (9%)',
    },
  };
  for (const lang of LANGS)
    for (const [code, said] of Object.entries(words))
      t.equal(
        sgGstLabel(code, (k, p) => translate(lang, k, p)),
        `${code} - ${said[lang]}`,
        `${lang} ${code}`
      );
  const notRegistered: Record<Lang, string> = {
    en: '{code} is for a GST-registered business: you account for the GST and claim it back. This company has no GST registration number in Settings: add it first if the company is registered, or leave the line without a GST code. Nothing was saved.',
    vi: '{code} dành cho doanh nghiệp đã đăng ký GST: bạn hạch toán GST rồi khấu trừ lại. Công ty này chưa có số đăng ký GST trong Cài đặt: hãy thêm số trước nếu công ty đã đăng ký GST, hoặc bỏ trống mã GST của dòng này. Chưa lưu gì.',
    pl: '{code} jest dla firmy zarejestrowanej jako podatnik GST: rozliczasz GST i odliczasz go. Ta firma nie ma numeru rejestracji GST w Ustawieniach: najpierw go dodaj, jeśli firma jest zarejestrowana, albo zostaw wiersz bez kodu GST. Nic nie zapisano.',
  };
  t.deepEqual(
    ['TX', 'SR', 'SRLVG', 'TXCA', 'TXRC-TS'].map(
      (tax) => sgGstRefusalWords({ reason: 'SG_GST_NOT_REGISTERED', tax })!.key
    ),
    [
      'sgGst.refuse.notRegistered',
      'sgGst.refuse.notRegistered',
      'sgGst.refuse.notRegistered',
      'sgGst.refuse.notRegisteredTwoSided',
      'sgGst.refuse.notRegisteredTwoSided',
    ],
    'no GST registration number: TX, SR and SRLVG “charge GST”; TXCA and TXRC-TS their own words'
  );
  const purchaseList: Record<Lang, string> = {
    en: 'TX, ZP, EP, OP, NR, ME, TXCA or TXRC-TS',
    vi: 'TX, ZP, EP, OP, NR, ME, TXCA hoặc TXRC-TS',
    pl: 'TX, ZP, EP, OP, NR, ME, TXCA lub TXRC-TS',
  };
  for (const lang of LANGS) {
    const r = sgGstRefusalWords({
      reason: 'SG_GST_CODE_OTHER_SIDE',
      tax: 'SR',
    })!;
    const said = translate(lang, r.key, r.params);
    t.ok(
      said.includes(purchaseList[lang]),
      `${lang}: SR on a purchase: ${said}`
    );
    for (const tax of ['TXCA', 'TXRC-TS']) {
      const back = sgGstRefusalWords({
        reason: 'SG_GST_CODE_OTHER_SIDE',
        tax,
      })!;
      const onSale = translate(lang, back.key, back.params);
      t.ok(
        onSale.startsWith(`${tax} `) && onSale.includes('SRCA-S'),
        `${lang}: ${tax} on a sale, the sale’s codes listed: ${onSale}`
      );
      const not = sgGstRefusalWords({ reason: 'SG_GST_NOT_REGISTERED', tax })!;
      t.equal(
        translate(lang, not.key, not.params),
        notRegistered[lang].replace('{code}', tax),
        `${lang}: ${tax} with no GST registration number, in its own words`
      );
    }
  }
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('issue 120 SG4: signed out, the globals as before', (t) => {
  takeBack(t, before, shared);
});
