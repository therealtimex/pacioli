import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { taxesForSide } from '../src/lib/vatReturn';
import {
  parseVatTemplateName,
  VAT_CATEGORIES,
  vatTemplateName,
} from '../../regional/vn';
import { allNodes, mountPage, mountSfc, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r183 (core2 r179; Product/UX words-core2-r179 Q2, the SG4 rule), on
 * synthetic data only, with the API mocked: a Vietnamese invoice's tax
 * picker offers its own side's VAT templates only (VAT-…-OUT on a sale,
 * -IN on a purchase); the server refuses the other side at save
 * (VAT_TEMPLATE_WRONG_SIDE) for the agent and imports.
 * 1. The lib, against regional/vn.ts's own names: every category, both
 *    sides; a name that isn't a VAT template stays; another country's
 *    list is untouched.
 * 2. The page: a sales invoice lists -OUT, a purchase -IN, the rest as
 *    before.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const OUT = VAT_CATEGORIES.map((c) => vatTemplateName(c, 'OUT'));
const IN = VAT_CATEGORIES.map((c) => vatTemplateName(c, 'IN'));
// Interleaved, with a template that isn't a VAT one (synthetic).
const TEMPLATES = [
  ...OUT.flatMap((o, i) => [o, IN[i]]),
  'Sample other tax (synthetic)',
];

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses(), taken back at the end. */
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
function asOwner(lang: Lang, country: string) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Corp (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Corp (sample)',
      currency: 'VND',
      country,
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'tt133',
      accounts: [],
      taxTemplates: TEMPLATES.map((name) => ({ name })),
    },
  });
  return s.session;
}

test('ui r183 1: the lib, against regional/vn.ts: a sale keeps every -OUT, a purchase every -IN; other names stay; another country is untouched', (t) => {
  t.deepEqual(
    TEMPLATES.map((n) => parseVatTemplateName(n)?.side ?? null),
    [...OUT.flatMap(() => ['OUT', 'IN']), null],
    'the fixture: both sides of every category, as the server parses them'
  );
  t.deepEqual(
    taxesForSide(TEMPLATES, 'sales', 'Vietnam'),
    [...OUT, 'Sample other tax (synthetic)'],
    'a sale: -OUT only, every category, in order'
  );
  t.deepEqual(
    taxesForSide(TEMPLATES, 'purchase', 'Vietnam'),
    [...IN, 'Sample other tax (synthetic)'],
    'a purchase: -IN only'
  );
  for (const country of ['Singapore', null])
    t.deepEqual(
      taxesForSide(TEMPLATES, 'sales', country),
      TEMPLATES,
      `${country ?? 'no country'}: as before`
    );
  t.deepEqual(
    taxesForSide(['VAT-12-IN', 'VAT-10-INX'], 'sales', 'Vietnam'),
    ['VAT-12-IN', 'VAT-10-INX'],
    'a name the server doesn’t parse as a VAT template stays'
  );
  t.end();
});

test('ui r185 1 (Product/UX r183 S4): the rates in their order, 10, 8, 5, 0, KCT, KKKNT, not by name; another name after them; another country as given', (t) => {
  // As the company's templates come, by name (verifier-2 r157's live list).
  const byName = [...TEMPLATES].sort();
  t.notDeepEqual(
    byName.filter((n) => n.endsWith('-OUT')),
    OUT,
    'the fixture: by name, the rates are out of order'
  );
  t.deepEqual(
    taxesForSide(byName, 'sales', 'Vietnam'),
    [...OUT, 'Sample other tax (synthetic)'],
    'a sale: VAT_CATEGORIES’ order, then the rest'
  );
  const assets = ['VAT-10-IN-TSCD', 'VAT-8-IN-TSCD'];
  t.deepEqual(
    taxesForSide([...assets, ...byName], 'purchase', 'Vietnam'),
    [...IN, ...assets, 'Sample other tax (synthetic)'],
    'issue 291: fixed assets’ after the everyday ones'
  );
  t.deepEqual(
    taxesForSide(assets, 'sales', 'Vietnam'),
    [],
    'and never on a sale'
  );
  t.deepEqual(
    taxesForSide(
      [
        'Sample other tax (synthetic)',
        ...byName.filter((n) => n.startsWith('VAT-')),
      ],
      'purchase',
      'Vietnam'
    ),
    [...IN, 'Sample other tax (synthetic)'],
    'a purchase: the same, the other name moved after them'
  );
  t.deepEqual(
    taxesForSide(
      ['B other (synthetic)', 'A other (synthetic)'],
      'sales',
      'Vietnam'
    ),
    ['B other (synthetic)', 'A other (synthetic)'],
    'other names keep their order'
  );
  t.deepEqual(
    taxesForSide(byName, 'sales', 'Singapore'),
    byName,
    'another country: as given'
  );
  t.end();
});

test('ui r183 2: the page: a Vietnamese sales invoice lists its -OUT templates, a purchase its -IN', async (t) => {
  for (const side of ['sales', 'purchase'] as const) {
    asOwner('en', 'Vietnam');
    const page = await mountPage(path.join(pages, 'NewInvoice.vue'), {
      route: `/new/${side}-invoice`,
      props: { side },
      mocks: {
        'lib/focusHeading': { ...focusHeading },
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': {
          api: { view: async () => ({}) },
          token: () => TOKEN,
          handleError: (e: unknown) => String(e),
        },
      },
    });
    try {
      await settle(6);
      const select = page.byTest('inv-tax')[0];
      const options = allNodes(select)
        .filter((n) => n.tag === 'option')
        .map((n) => String(n.props.value ?? ''));
      t.deepEqual(
        options,
        ['', ...(side === 'sales' ? OUT : IN), 'Sample other tax (synthetic)'],
        `${side}: no tax, then its side’s templates, then the rest`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

// The last test: signed out, the globals as before this spec.
test('ui r185 2 (Product/UX’s v0.4.16 check, words-r185 W9): a journal entry’s type in the session’s words; en as stored; another value as given', async (t) => {
  const { ENTRY_TYPES, entryTypeKey } = await import('../src/lib/docTypes');
  const { translate } = await import('../src/lib/i18n');
  for (const lang of ['en', 'vi', 'pl'] as Lang[])
    t.deepEqual(
      ENTRY_TYPES.filter((v) => {
        const k = entryTypeKey(v)!;
        const w = translate(lang, k, {});
        return w === k || (lang === 'en' && w !== v);
      }),
      [],
      `${lang}: every stored type has its words${
        lang === 'en' ? ', as stored' : ''
      }`
    );
  t.equal(entryTypeKey('Some Other Entry'), null, 'another value: no key');
  const doc = path.resolve(__dirname, '../src/components/DocumentContent.vue');
  const shown: Record<string, string[]> = {};
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    asOwner(lang, 'Vietnam');
    shown[lang] = [];
    for (const entryType of [
      'Debit Note',
      'Closing Entry',
      'Some Other Entry',
    ]) {
      const m = mountSfc(doc, {
        snapshot: {
          schemaName: 'JournalEntry',
          date: '2026-12-01',
          entryType,
          accounts: [],
        },
      });
      await settle(2);
      const row = allNodes(m.root).find(
        (n) => n.props['data-field'] === 'field.entryType'
      );
      const dd = row ? allNodes(row).find((n) => n.tag === 'dd') : null;
      shown[lang].push(dd ? textOf(dd).replace(/\s+/g, ' ').trim() : '');
      m.unmount();
    }
  }
  t.deepEqual(
    shown,
    {
      en: ['Debit Note', 'Closing Entry', 'Some Other Entry'],
      vi: [
        'Bút toán điều chỉnh tăng',
        'Bút toán kết chuyển',
        'Some Other Entry',
      ],
      pl: ['Nota obciążeniowa', 'Zapis zamknięcia', 'Some Other Entry'],
    },
    'the document shows the type in the session’s words'
  );
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
