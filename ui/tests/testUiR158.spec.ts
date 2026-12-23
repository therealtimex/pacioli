import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  beforeSaveLine,
  einvoiceRefusal,
  issueWords,
  previewLine,
  previewOnOpen,
  previewRefuses,
  readLines,
  refusedField,
  savedWords,
} from '../src/lib/einvoiceSettings';
import type {
  EInvoicePreview,
  EInvoiceSettings,
  EInvoiceSettingsRequest,
} from '../src/lib/einvoiceSettings';
import {
  EINVOICE_REASONS,
  noSymbolLinkParts,
  noSymbolWords,
  reasonWords,
} from '../src/lib/einvoices';
import {
  fillRowReason,
  openRow,
  rowHasChange,
  rowOpen,
  rowReasonField,
  saveRow,
} from './settingsRowDriver';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { pageTimers } from './pageTimers';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * ui r158 (issue 114, agent r205; words in team/ui-dev/words-r158.md with
 * Product/UX's answer), synthetic data only, the API mocked:
 * 1. The lib: a pair's faults (the core's rule, and a template alone), the
 *    symbol a form would print, the line above Save while
 *    e-invoicing is on (Product/UX S2), the notices, the refusals by
 *    details.reason (en/vi/pl, no codes).
 * 2. Settings: the card only for a Vietnamese company; each read case.
 * 3. The form: behind a button, the stored pair in it; asked at the fields,
 *    nothing sent; the body; the notice, focused; Cancel; a refusal.
 * 4. Anyone but the owner reads the card: no button.
 * 5. Every new word in en, vi and pl with the same placeholders.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
/** A link's address (a router-link renders an <a>). */
const hrefOf = (n: TestNode | null | undefined) =>
  n
    ? String([n, ...allNodes(n)].find((x) => x.props.href)?.props.href ?? '')
    : '';
const CODES =
  /[A-Z]{3,}_[A-Z_]{3,}|VALIDATION_ERROR|BUSINESS_RULE|einvSettings\.|EINVOICE_|auditRecord/;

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
function signIn(
  lang: Lang,
  o: { who?: 'owner' | 'viewer'; zone?: string; type?: string } = {}
) {
  const s = ses();
  if (o.who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'CRED-0002');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample',
      name: 'Sample Trading Co (sample)',
      currency: 'VND',
      timeZone: o.zone ?? 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    },
    companyView: {
      companyName: 'Sample Trading Co (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: o.type ?? null,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const fillIn = (
  m: Record<string, string>,
  k: string,
  p: Record<string, string>
) => m[k].replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const tr = (lang: Lang) => (k: string, p?: Record<string, string | number>) =>
  fillIn(
    words(lang),
    k,
    Object.fromEntries(Object.entries(p ?? {}).map(([a, b]) => [a, String(b)]))
  );
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
async function submit(page: Any, test: string) {
  for (const h of [page.one(test)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}

/** core r113b's answer: the series without its year, today's symbol. */
const PAIR: EInvoiceSettings = {
  template: '1',
  series: 'CTAA',
  symbol: '1C26TAA',
  symbolYear: 2026,
  symbolIssues: [],
  einvoicing: 'off',
  seriesNote: null,
};
const ON: EInvoiceSettings = { ...PAIR, einvoicing: 'on' };
const NONE: EInvoiceSettings = {
  template: null,
  series: null,
  symbol: null,
  symbolYear: null,
  symbolIssues: [],
  einvoicing: 'off',
  seriesNote: null,
};

/**
 * The core's answers to the pairs the specs save (fixed data: the browser
 * keeps no symbol rule, ui r158b): what it stores and prints in 2026.
 */
const CORE: Record<
  string,
  { now: Partial<EInvoiceSettings>; storedAs?: string }
> = {
  '2|CTBB': {
    now: { template: '2', series: 'CTBB', symbol: '2C26TBB', symbolYear: 2026 },
  },
  '2|1C26TBC': {
    now: { template: '2', series: 'CTBC', symbol: '2C26TBC', symbolYear: 2026 },
    storedAs: 'CTBC',
  },
  '|': { now: {} },
};

/** The settings routes, with the e-invoice pair as agent r205 answers it. */
function server(
  o: {
    einvoice?: EInvoiceSettings | null;
    refuse?: { status: number; code: string; details: Any } | null;
    unchanged?: boolean;
  } = {}
) {
  const sent: Any[] = [];
  let now = o.einvoice === undefined ? PAIR : o.einvoice;
  const api = {
    view: async (_tk: string, route: string) => {
      if (route === 'card-clearing')
        return { methods: [], method: null, clearing: null };
      throw new Error(`no view ${route}`);
    },
    approvalSettings: async () => ({
      settings: {
        requireSecondApprover: false,
        purchaseOrderApprovalAbove: null,
        timeZone: 'Asia/Ho_Chi_Minh',
        timeZoneSource: 'set',
        thisFiscalYearStart: '2026-01-01',
        einvoice: now,
      },
    }),
    approverActions: async () => ({ actions: [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(r.status, r.code, 'server words', r.details);
      }
      const e = body.einvoice;
      const answer = CORE[`${e.template ?? ''}|${e.series ?? ''}`];
      if (!answer) throw new Error(`no core answer for ${JSON.stringify(e)}`);
      const changed = !o.unchanged;
      if (changed && now)
        now = { ...NONE, ...answer.now, einvoicing: now.einvoicing };
      return {
        settings: { requireSecondApprover: false, einvoice: now },
        changed,
        actionId: changed ? 'APA-0031' : null,
        einvoiceRequest: {
          ...now,
          seriesStoredAs: answer.storedAs ?? null,
          changed,
          words: 'server words',
          auditRecord: changed ? 'APA-0031' : null,
        },
      };
    },
  };
  // task set3 P3b: the e-invoice row moves focus with focusAfter (the
  // SettingsRow's), recorded here by selector.
  const focus: string[] = [];
  return {
    sent,
    focus,
    mocks: {
      'lib/focusHeading': {
        ...focusHeading,
        focusAfter: async (sel: string) => {
          focus.push(sel);
          return true;
        },
      },
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  };
}
async function settingsPage(mocks: Any) {
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings',
    mocks,
  });
  await settle(8);
  return page;
}
const lines = (page: Any) => page.byTest('einv-settings-line').map(flat);
/** task set3 P3b: the row's saved line. */
const savedLine = (page: Any) =>
  flat(page.where('id', 'einv-settings-saved')[0]);
/** task set3 P3b v2 (Product/UX P3b S3-1): a refusal said at its field. */
const fieldErr = (page: Any, f: 'template' | 'series') =>
  flat(page.where('id', `einv-settings-${f}-error`)[0]);
/** The row's refusal, without its "Not saved" title. */
const errorWords = (page: Any) => {
  const n = page.where('id', 'einv-settings-error')[0];
  const ps = n ? allNodes(n).filter((x: Any) => x.tag === 'p') : [];
  return ps.length ? flat(ps[ps.length - 1]) : '';
};
/** Record focus calls (no DOM): ids the page holds. */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) =>
      at.page && at.page.one(id) ? { focus: () => calls.push(`#${id}`) } : null,
  };
  return { calls, at, restore: () => void (g.document = saved) };
}

test('ui r158b 1: the core’s issue codes in the session’s words; the field a refusal is about', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang) as Any;
    const pair = { template: '2', series: '1CTAA' };
    t.deepEqual(
      [
        issueWords(
          'EINVOICE_TEMPLATE_INVALID',
          { template: 'x', series: null },
          T
        ),
        issueWords('EINVOICE_TEMPLATE_DIGIT', pair, T),
        issueWords(
          'EINVOICE_SERIES_LENGTH',
          { template: '1', series: 'CABTAA' },
          T
        ),
        issueWords('EINVOICE_TEMPLATE_MISSING', pair, T),
        issueWords('EINVOICE_SERIES_MISSING', pair, T),
        issueWords('EINVOICE_SOMETHING_NEW', pair, T),
      ],
      [
        T('einvSettings.fault.template', { template: 'x' }),
        T('einvSettings.fault.templateDigit', {
          series: '1CTAA',
          digit: '1',
          template: '2',
        }),
        T('einvSettings.fault.seriesLength', { series: 'CABTAA' }),
        '',
        '',
        '',
      ],
      `${lang}: a fault of a pair that is there, with its values; a missing one or an unknown code: nothing (the read cases say those)`
    );
  }
  const err = (details: Any) =>
    new ApiError(400, 'VALIDATION_ERROR', 'server words', details);
  t.deepEqual(
    [
      refusedField(err({ reason: 'EINVOICE_TEMPLATE_INVALID' })),
      refusedField(err({ reason: 'EINVOICE_SERIES_LENGTH' })),
      refusedField(err({ reason: 'EINVOICE_SERIES_MISSING' })),
      refusedField(
        err({
          reason: 'EINVOICE_SERIES_LENGTH',
          issues: ['EINVOICE_TEMPLATE_MISSING', 'EINVOICE_SERIES_LENGTH'],
        })
      ),
      refusedField(err({ reason: 'EINVOICE_NOT_AVAILABLE' })),
      refusedField(new Error('network')),
    ],
    ['template', 'series', 'series', 'template', null, null],
    'the field: the first issue’s (the template’s before the series’); none for a refusal about neither'
  );
  t.end();
});

test('ui r158b 2: the read lines from the core’s symbol, year and issue codes, in the session’s words', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    const read = (s: Partial<EInvoiceSettings>) =>
      readLines({ ...NONE, ...s }, T as Any);
    const pairYear = (series = 'CTAA') =>
      T('einvSettings.read.pairYear', {
        template: '1',
        series,
        year: 2026,
        symbol: '1C26TAA',
      });
    const NOTE = { code: 'EINVOICE_SERIES_HAS_YEAR', text: 'server words' };
    t.deepEqual(
      [
        read(NONE),
        read(PAIR),
        read(ON),
        read({ template: '1' }),
        read({ series: 'CTAA' }),
        read({
          template: '2',
          series: '1CTAA',
          symbolIssues: ['EINVOICE_TEMPLATE_DIGIT'],
        }),
        read({
          template: '1',
          series: 'CABTAA',
          symbolIssues: ['EINVOICE_SERIES_LENGTH'],
        }),
        read({ template: '0', symbolIssues: ['EINVOICE_TEMPLATE_INVALID'] }),
        read({ ...PAIR, symbolYear: null }),
        read({ ...PAIR, symbolNext: '1C27TAA' }),
        read({ ...PAIR, series: 'C26TAA', seriesNote: NOTE }),
        read({
          ...PAIR,
          series: 'C26TAA',
          seriesNote: NOTE,
          seriesRead: 'CTAA',
        }),
        read({ series: 'C26TAA', seriesNote: NOTE }),
        read({ template: '1', series: 'CTAA', symbolIssues: ['EINVOICE_NEW'] }),
      ],
      [
        [T('einvSettings.read.none'), T('einvSettings.read.off')],
        [pairYear(), T('einvSettings.read.off')],
        [`${pairYear()} ${T('einvSettings.read.on')}`],
        [
          T('einvSettings.read.templateOnly', { template: '1' }),
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.seriesOnly', { series: 'CTAA' }),
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.stored', {
            template: '2',
            series: '1CTAA',
          })} ${T('einvSettings.fault.templateDigit', {
            series: '1CTAA',
            digit: '1',
            template: '2',
          })}`,
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.stored', {
            template: '1',
            series: 'CABTAA',
          })} ${T('einvSettings.fault.seriesLength', { series: 'CABTAA' })}`,
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.templateOnly', { template: '0' })} ${T(
            'einvSettings.fault.template',
            { template: '0' }
          )}`,
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.pair', {
            template: '1',
            series: 'CTAA',
            symbol: '1C26TAA',
          }),
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.pairYearNext', {
            template: '1',
            series: 'CTAA',
            year: 2026,
            symbol: '1C26TAA',
            next: '1C27TAA',
          }),
          T('einvSettings.read.off'),
        ],
        [
          pairYear('C26TAA'),
          T('einvSettings.read.hasYearPlain', { stored: 'C26TAA' }),
          T('einvSettings.read.off'),
        ],
        [
          // ui r160b (Product/UX r160 S4-2): the pair as read; the note
          // quotes the stored text.
          pairYear('CTAA'),
          T('einvSettings.read.hasYearRead', {
            stored: 'C26TAA',
            read: 'CTAA',
          }),
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.seriesOnly', { series: 'C26TAA' }),
          T('einvSettings.read.hasYearPlain', { stored: 'C26TAA' }),
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.stored', { template: '1', series: 'CTAA' }),
          T('einvSettings.read.off'),
        ],
      ],
      `${lang}: none; a pair with its year (off; on, the symbol once); one of the two; the core’s faults; no year (an older core); December’s next symbol; a series stored with its year (as read when the core says; no symbol); an unknown code: no symbol said`
    );
    const on = (s: Partial<EInvoiceSettings>) =>
      read({ einvoicing: 'on', ...s });
    t.deepEqual(
      [
        on({
          symbolIssues: [
            'EINVOICE_TEMPLATE_MISSING',
            'EINVOICE_SERIES_MISSING',
          ],
        }),
        on({ template: '1', symbolIssues: ['EINVOICE_SERIES_MISSING'] }),
        on({ series: 'CTAA', symbolIssues: ['EINVOICE_TEMPLATE_MISSING'] }),
        on({
          template: '2',
          series: '1CTAA',
          symbolIssues: ['EINVOICE_TEMPLATE_DIGIT'],
        }),
        on({
          template: '2',
          series: '1C26TAA',
          symbolIssues: ['EINVOICE_TEMPLATE_DIGIT'],
          seriesRead: 'CTAA',
          seriesNote: { code: 'EINVOICE_SERIES_HAS_YEAR', text: 'core words' },
        }),
      ],
      [
        [T('einvSettings.read.noneOn')],
        [T('einvSettings.read.templateOnlyOn', { template: '1' })],
        [T('einvSettings.read.seriesOnlyOn', { series: 'CTAA' })],
        [
          `${T('einvSettings.read.stored', {
            template: '2',
            series: '1CTAA',
          })} ${T('einvSettings.fault.templateDigit', {
            series: '1CTAA',
            digit: '1',
            template: '2',
          })} ${T('einvSettings.read.onBroken')}`,
        ],
        [
          `${T('einvSettings.read.stored', {
            template: '2',
            series: '1C26TAA',
          })} ${T('einvSettings.fault.templateDigit', {
            series: '1C26TAA',
            digit: '1',
            template: '2',
          })} ${T('einvSettings.read.onBroken')}`,
          T('einvSettings.read.hasYearRead', {
            stored: '1C26TAA',
            read: 'CTAA',
          }),
        ],
      ],
      `${lang}: on with no symbol: what is missing, said once (Product/UX r158 S4-1/S4-2); a broken pair “until … corrected” (S3-1); with a series stored with its year, the note after it (verifier-2 r124 S4-1)`
    );
  }
  t.end();
});

test('ui r158b 3: above Save while e-invoicing is on (Product/UX r158 S2, S3-3; no new symbol worked out here); the notices from the core’s answer', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang) as Any;
    t.deepEqual(
      [
        beforeSaveLine(ON, '2', 'CTBB', T),
        beforeSaveLine(
          { ...ON, template: null, series: null, symbol: null },
          '1',
          'CTAA',
          T
        ),
        beforeSaveLine(ON, '', '', T),
        beforeSaveLine(ON, '1', '', T),
        beforeSaveLine(ON, '', 'CTAA', T),
        beforeSaveLine(ON, '1', 'CTAA', T),
        beforeSaveLine(ON, ' 1 ', ' CTAA ', T),
        beforeSaveLine(PAIR, '2', 'CTBB', T),
      ],
      [
        T('einvSettings.onChange', { now: '1C26TAA' }),
        `${T('einvSettings.onChangeFirst')} ${T('einvSettings.heldStay')}`,
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      `${lang}: a change (posted ones keep theirs; approved-not-posted approved again); a first symbol (held ones stay held); cleared or half-filled (the core refuses); unchanged; off`
    );
    const req = (s: Partial<EInvoiceSettingsRequest>, changed = true) => ({
      ...NONE,
      ...s,
      changed,
      auditRecord: 'APA-0031',
    });
    const TBB = {
      template: '2',
      series: 'CTBB',
      symbol: '2C26TBB',
      symbolYear: 2026,
    };
    t.deepEqual(
      [
        savedWords(req(TBB), 'APA-0031', T),
        savedWords(req({ ...TBB, einvoicing: 'on' }), 'APA-0031', T),
        savedWords(req({ ...TBB, seriesStoredAs: 'CTBB' }), 'APA-0031', T),
        savedWords(req({}), 'APA-0031', T),
        savedWords(req({ einvoicing: 'on' }), 'APA-0031', T),
        savedWords(req({ template: '1' }), 'APA-0031', T),
        savedWords(req({ series: 'CTAA' }), 'APA-0031', T),
        savedWords(req(PAIR, false), '', T),
      ],
      [
        T('einvSettings.saved.off', {
          template: '2',
          series: 'CTBB',
          year: 2026,
          symbol: '2C26TBB',
          id: 'APA-0031',
        }),
        T('einvSettings.saved.on', {
          template: '2',
          series: 'CTBB',
          year: 2026,
          symbol: '2C26TBB',
          id: 'APA-0031',
        }),
        T('einvSettings.saved.storedAs', {
          template: '2',
          stored: 'CTBB',
          year: 2026,
          symbol: '2C26TBB',
          id: 'APA-0031',
        }),
        T('einvSettings.saved.cleared', { id: 'APA-0031' }),
        T('einvSettings.saved.cleared', { id: 'APA-0031' }),
        T('einvSettings.saved.templateOnly', { template: '1', id: 'APA-0031' }),
        T('einvSettings.saved.seriesOnly', { series: 'CTAA', id: 'APA-0031' }),
        T('settings.unchanged'),
      ],
      `${lang}: saved (off: invoices dated in the year print; on: posted from now on); typed with its year: stored as (the core’s seriesStoredAs); cleared (the on-line in the read part only, S4-3); one of the two; nothing changed`
    );
  }
  t.end();
});

test('ui r158b 4: every refusal in the session’s words by details.reason and issues, then “Nothing was saved.” once', (t) => {
  const err = (details: Any) =>
    new ApiError(400, 'VALIDATION_ERROR', 'core English words', details);
  for (const lang of LANGS) {
    const T = tr(lang) as Any;
    const nothing = T('einvSettings.refused.nothing');
    const asked = { template: '1', series: 'CABTAA' };
    const said = [
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_MISSING' }),
        { template: null, series: 'CTAA' },
        T
      ),
      einvoiceRefusal(
        err({ reason: 'EINVOICE_SERIES_MISSING' }),
        { template: '1', series: null },
        T
      ),
      einvoiceRefusal(
        err({
          reason: 'EINVOICE_TEMPLATE_MISSING',
          issues: ['EINVOICE_TEMPLATE_MISSING', 'EINVOICE_SERIES_MISSING'],
        }),
        { template: null, series: null },
        T
      ),
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_INVALID' }),
        { template: '0', series: 'CTAA' },
        T
      ),
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_DIGIT' }),
        { template: '2', series: '1CTAA' },
        T
      ),
      einvoiceRefusal(err({ reason: 'EINVOICE_SERIES_LENGTH' }), asked, T),
      einvoiceRefusal(
        err({
          reason: 'EINVOICE_TEMPLATE_INVALID',
          issues: ['EINVOICE_TEMPLATE_INVALID', 'EINVOICE_SERIES_LENGTH'],
        }),
        { template: '0', series: 'CABTAA' },
        T
      ),
      einvoiceRefusal(
        new ApiError(422, 'BUSINESS_RULE_VIOLATION', 'core words', {
          reason: 'EINVOICE_NOT_AVAILABLE',
        }),
        asked,
        T
      ),
      einvoiceRefusal(err({ reason: 'SOMETHING_ELSE' }), asked, T),
      einvoiceRefusal(new Error('network'), asked, T),
    ];
    t.deepEqual(
      said,
      [
        `${T('einvSettings.refused.templateMissing')} ${nothing}`,
        `${T('einvSettings.refused.seriesMissing')} ${nothing}`,
        `${T('einvSettings.refused.bothMissing')} ${nothing}`,
        `${T('einvSettings.refused.templateInvalid', {
          template: '0',
        })} ${nothing}`,
        `${T('einvSettings.refused.templateDigit', {
          series: '1CTAA',
          digit: '1',
          template: '2',
        })} ${nothing}`,
        `${T('einvSettings.refused.seriesLength', {
          series: 'CABTAA',
        })} ${nothing}`,
        `${T('einvSettings.refused.templateInvalid', { template: '0' })} ${T(
          'einvSettings.refused.seriesLength',
          { series: 'CABTAA' }
        )} ${nothing}`,
        `${T('einvSettings.refused.notAvailable')} ${nothing}`,
        null,
        null,
      ],
      `${lang}: each code (core r113b’s series missing new; both missing in one sentence), two at once, not available; anything else is not ours`
    );
    t.notOk(
      said.some((s) => s && (CODES.test(s) || /core|English/.test(s))),
      `${lang}: no codes, never the core’s words`
    );
  }
  t.end();
});

test('ui r158b 5: Settings shows the card for a Vietnamese company only, with its read lines; a series stored with its year opens as the core reads it', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const vn = await settingsPage(server({ einvoice: ON }).mocks);
    try {
      t.deepEqual(
        [
          flat(vn.one('einv-settings-card')).startsWith(
            T('einvSettings.title')
          ),
          lines(vn),
        ],
        [
          true,
          [
            `${T('einvSettings.read.pairYear', {
              template: '1',
              series: 'CTAA',
              year: 2026,
              symbol: '1C26TAA',
            })} ${T('einvSettings.read.on')}`,
          ],
        ],
        `${lang}: the card, its title, the pair with the year`
      );
    } finally {
      vn.unmount();
    }
    const old = await settingsPage(
      server({
        einvoice: {
          ...PAIR,
          series: 'C26TAA',
          seriesRead: 'CTAA',
          seriesNote: { code: 'EINVOICE_SERIES_HAS_YEAR', text: 'core words' },
        },
      }).mocks
    );
    try {
      await openRow(old, 'einv-settings');
      await settle(4);
      t.deepEqual(
        [lines(old)[1], old.one('einv-settings-series')?.props.value],
        [
          T('einvSettings.read.hasYearRead', {
            stored: 'C26TAA',
            read: 'CTAA',
          }),
          'CTAA',
        ],
        `${lang}: stored with its year: said; the form opens with the series as read`
      );
    } finally {
      old.unmount();
    }
    const us = await settingsPage(server({ einvoice: null }).mocks);
    try {
      t.notOk(
        us.one('einv-settings-card'),
        `${lang}: no e-invoice settings: no card`
      );
    } finally {
      us.unmount();
    }
  }
  t.end();
});

test('ui r158b 6: the form: behind a button with the stored pair; the browser judges nothing, the core’s refusal at its field; the body; the notices, focused', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({
      einvoice: PAIR,
      refuse: {
        status: 400,
        code: 'VALIDATION_ERROR',
        details: {
          reason: 'EINVOICE_TEMPLATE_INVALID',
          issues: ['EINVOICE_TEMPLATE_INVALID'],
        },
      },
    });
    const page = await settingsPage(s.mocks);
    const f = recordFocus();
    f.at.page = page;
    try {
      t.notOk(rowOpen(page, 'einv-settings'), `${lang}: no form until asked`);
      await openRow(page, 'einv-settings');
      await settle(4);
      t.deepEqual(
        [
          page.one('einv-settings-template')?.props.value,
          page.one('einv-settings-series')?.props.value,
          !!page.one('einv-settings-symbol'),
          s.focus.at(-1),
          !!page.one('einv-settings-before'),
          flat(page.one('einv-settings-series-help')),
        ],
        [
          '1',
          'CTAA',
          false,
          // The row's first field: the template.
          '#einv-settings-edit :is(input, select, textarea, button)',
          false,
          `${T('einvSettings.form.seriesHelp')} ${T(
            'einvSettings.form.clearOff'
          )}`,
        ],
        `${lang}: the stored pair, no symbol worked out here (Product/UX Q1), focus on the template; off: clearing in the help, no line above Save`
      );
      fill(page.one('einv-settings-template'), '0');
      fill(page.one('einv-settings-series'), 'CTAA');
      fill(rowReasonField(page, 'einv-settings'), '');
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        [
          flat(page.where('id', 'einv-settings-edit')[0]).includes(
            T('decide.needReason')
          ),
          s.sent.length,
        ],
        [true, 0],
        `${lang}: a reason first`
      );
      fill(
        rowReasonField(page, 'einv-settings'),
        'Synthetic: from the provider'
      );
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        [
          s.sent.length,
          fieldErr(page, 'template'),
          s.focus.at(-1),
          page.one('einv-settings-template')?.props['aria-invalid'],
          page.one('einv-settings-series')?.props['aria-invalid'],
        ],
        [
          1,
          `${T('einvSettings.refused.templateInvalid', {
            template: '0',
          })} ${T('einvSettings.refused.nothing')}`,
          '#einv-settings-template',
          true,
          false,
        ],
        `${lang}: a template of 0 is sent (the core judges it); its refusal in words under the template, focused there (Product/UX P3b S3-1)`
      );
      t.deepEqual(
        [
          page.one('einv-settings-template')?.props['aria-describedby'],
          page.one('einv-settings-series')?.props['aria-describedby'],
        ],
        [
          'einv-settings-template-help einv-settings-template-error',
          'einv-settings-series-help einv-settings-preview',
        ],
        `${lang}: the refused field points to its own refusal as well as its help (Product/UX r158b S4-2, P3b S3-1)`
      );
      fill(page.one('einv-settings-template'), '2');
      fill(page.one('einv-settings-series'), 'CTBB');
      fill(
        rowReasonField(page, 'einv-settings'),
        'Synthetic: the provider’s new series'
      );
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        s.sent[1],
        {
          einvoice: { template: '2', series: 'CTBB' },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: the provider’s new series',
        },
        `${lang}: both fields, the owner’s act`
      );
      await settle(6);
      t.deepEqual(
        [
          savedLine(page),
          s.focus.at(-1),
          rowOpen(page, 'einv-settings'),
          lines(page)[0],
        ],
        [
          T('einvSettings.saved.off', {
            template: '2',
            series: 'CTBB',
            year: 2026,
            symbol: '2C26TBB',
            id: 'APA-0031',
          }),
          // The row closes on its saved line; focus back on Change.
          '#einv-settings-change',
          false,
          T('einvSettings.read.pairYear', {
            template: '2',
            series: 'CTBB',
            year: 2026,
            symbol: '2C26TBB',
          }),
        ],
        `${lang}: the notice from the core’s answer, focused; the form closed; the card read again`
      );
      await openRow(page, 'einv-settings');
      await settle(4);
      fill(page.one('einv-settings-series'), '1C26TBC');
      fill(
        rowReasonField(page, 'einv-settings'),
        'Synthetic: typed with its year'
      );
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        [s.sent[2]?.einvoice, savedLine(page)],
        [
          { template: '2', series: '1C26TBC' },
          T('einvSettings.saved.storedAs', {
            template: '2',
            stored: 'CTBC',
            year: 2026,
            symbol: '2C26TBC',
            id: 'APA-0031',
          }),
        ],
        `${lang}: typed with its year, sent as typed: the core’s seriesStoredAs said`
      );
      await openRow(page, 'einv-settings');
      await settle(4);
      fill(page.one('einv-settings-template'), ' ');
      fill(page.one('einv-settings-series'), '');
      fill(rowReasonField(page, 'einv-settings'), 'Synthetic: no e-invoices');
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        [s.sent[3]?.einvoice, savedLine(page)],
        [
          { template: null, series: null },
          T('einvSettings.saved.cleared', { id: 'APA-0031' }),
        ],
        `${lang}: both empty: cleared (null, null)`
      );
    } finally {
      f.restore();
      page.unmount();
    }
  }
  t.end();
});

test('ui r158b 7: while e-invoicing is on, the help and the line above Save; a refusal in words at its field, kept at the form; Cancel', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({
      einvoice: ON,
      refuse: {
        status: 400,
        code: 'VALIDATION_ERROR',
        details: {
          field: 'series',
          reason: 'EINVOICE_SERIES_LENGTH',
          issues: ['EINVOICE_SERIES_LENGTH'],
        },
      },
    });
    const page = await settingsPage(s.mocks);
    const f = recordFocus();
    f.at.page = page;
    try {
      await openRow(page, 'einv-settings');
      await settle(4);
      t.equal(
        flat(page.one('einv-settings-series-help')),
        `${T('einvSettings.form.seriesHelp')} ${T(
          'einvSettings.form.bothNeededOn'
        )}`,
        `${lang}: on: both needed, not “leave both empty” (Product/UX words-r158b S3-1)`
      );
      fill(page.one('einv-settings-template'), '2');
      fill(page.one('einv-settings-series'), 'CTBB');
      await settle(2);
      t.equal(
        flat(page.one('einv-settings-before')),
        T('einvSettings.onChange', { now: '1C26TAA' }),
        `${lang}: on: posted from now on print the new pair; posted ones keep theirs; approved-not-posted approved again`
      );
      fill(page.one('einv-settings-template'), '');
      fill(page.one('einv-settings-series'), '');
      await settle(2);
      t.notOk(
        page.one('einv-settings-before'),
        `${lang}: on, clearing: nothing above Save (the core refuses, and says why)`
      );
      fill(page.one('einv-settings-template'), '1');
      fill(page.one('einv-settings-series'), 'CABTAA');
      fill(rowReasonField(page, 'einv-settings'), 'Synthetic');
      await saveRow(page, 'einv-settings');
      t.deepEqual(
        [
          fieldErr(page, 'series'),
          s.focus.at(-1),
          rowOpen(page, 'einv-settings'),
          page.one('einv-settings-series')?.props['aria-invalid'],
          page.one('einv-settings-template')?.props['aria-invalid'],
        ],
        [
          `${T('einvSettings.refused.seriesLength', {
            series: 'CABTAA',
          })} ${T('einvSettings.refused.nothing')}`,
          '#einv-settings-series',
          true,
          true,
          false,
        ],
        `${lang}: the core’s refusal in words under the series, focused there, the form kept, the series marked`
      );
      t.deepEqual(
        [
          page.one('einv-settings-series')?.props['aria-describedby'],
          page.one('einv-settings-template')?.props['aria-describedby'],
        ],
        [
          'einv-settings-series-help einv-settings-series-error',
          'einv-settings-template-help einv-settings-preview',
        ],
        `${lang}: the series points to its own refusal (S4-2, P3b S3-1)`
      );
      page.click('setting-cancel');
      await settle(4);
      t.deepEqual(
        [
          rowOpen(page, 'einv-settings'),
          s.focus.at(-1),
          !!page.where('id', 'einv-settings-error')[0],
        ],
        [false, '#einv-settings-change', false],
        `${lang}: Cancel closes the form, focus back on its button`
      );
      await openRow(page, 'einv-settings');
      await settle(4);
      t.deepEqual(
        [
          page.one('einv-settings-series')?.props.value,
          !!page.where('id', 'einv-settings-error')[0],
          page.one('einv-settings-series')?.props['aria-invalid'],
        ],
        ['CTAA', false, false],
        `${lang}: reopened: the stored pair again, no old refusal, nothing marked`
      );
      t.equal(
        page.one('einv-settings-series')?.props['aria-describedby'],
        'einv-settings-series-help einv-settings-preview',
        `${lang}: reopened: the help only`
      );
    } finally {
      f.restore();
      page.unmount();
    }
  }
  t.end();
});

test('set3 P3b (e-invoices as a change row): the e-invoice page’s link, /settings?focus=einvoice, opens the row with focus on the template', async (t) => {
  signIn('en');
  const s = server({ einvoice: PAIR });
  const page = await mountPage(path.join(pages, 'Settings.vue'), {
    route: '/settings?focus=einvoice',
    mocks: s.mocks,
  });
  await settle(10);
  try {
    t.deepEqual(
      [rowOpen(page, 'einv-settings'), s.focus.at(-1)],
      [true, '#einv-settings-edit :is(input, select, textarea, button)'],
      'open, focus on its first field (the template)'
    );
    t.equal(
      page.one('einv-settings-template')?.props.value,
      '1',
      'the stored pair in the fields'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r158 8: anyone but the owner reads the card: no button, no form', async (t) => {
  signIn('en');
  const s = server();
  const card = await mountPage(path.join(components, 'EInvoiceRow.vue'), {
    props: { settings: PAIR, owner: false, reload: () => undefined },
    mocks: s.mocks,
  });
  await settle(4);
  try {
    t.deepEqual(
      [
        lines(card).length,
        rowHasChange(card, 'einv-settings'),
        rowOpen(card, 'einv-settings'),
      ],
      [2, false, false],
      'the read lines only'
    );
  } finally {
    card.unmount();
  }
  t.end();
});

test('ui r158 9: every new word in en, vi and pl, with the same placeholders', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter(
    (k) => k.startsWith('einvSettings.') || /^einv\.symbolCheckOwner/.test(k)
  );
  t.equal(
    keys.length,
    66,
    'sixty-six words (64 einvSettings + 2 on the e-invoice page; ui r158c: the stored-with-year note says no symbol; ui r160: the preview line’s 9; ui r160b: saved otherwise than read, and core r116c’s letters: 8 sentence parts and where to copy the series from)'
  );
  const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || ph(m[k]) !== ph(en[k]) || m[k] === en[k]),
      [],
      `${lang}: every key, the same placeholders, translated`
    );
  }
  for (const lang of LANGS)
    t.notOk(
      /no page here changes them yet|żadna strona tutaj|hiện ch/.test(
        words(lang)['einv.symbolCheck']
      ),
      `${lang}: the e-invoice page no longer says no page sets the pair`
    );
  t.end();
});

test('ui r158b 10 (tools r156/r156c): an invoice approved with no symbol, in the session’s words; seriesYear with no Settings step; a code the page doesn’t know reads as the server’s words; the owner’s link in the way out', (t) => {
  t.ok(
    EINVOICE_REASONS.includes('no-symbol' as never),
    'no-symbol is one of the reasons the page words'
  );
  for (const lang of LANGS) {
    // As the page's t: a key with no words reads as the key.
    const T = ((k: string, p?: Record<string, string>) =>
      words(lang)[k] === undefined ? k : tr(lang)(k, p)) as Any;
    const rule = T('einv.noSymbol.rule');
    const redo = T('einv.noSymbol.redo');
    const redoCn = T('einv.noSymbol.redoCreditNote');
    const stale = T('einv.noSymbol.stale');
    const inSettings = T('einv.noSymbol.inSettings');
    const wayOut = (c: string, r = redo) =>
      T('einv.noSymbol.wayOut', {
        fix: T(`einv.noSymbol.fix.${c}`),
        settings: inSettings,
        redo: r,
      });
    const entry = (
      symbolIssues: string[] | undefined,
      o: Record<string, unknown> = {}
    ) => ({
      reason: 'no-symbol',
      reasonText: 'server English words',
      kind: 'original',
      date: '2026-06-12',
      symbolIssues,
      ...o,
    });
    const of = (
      symbolIssues: string[] | undefined,
      o: Record<string, unknown> = {}
    ) => reasonWords(entry(symbolIssues, o) as Any, T);
    const Y = {
      heldSeries: 'C25TAA',
      heldSeriesYear: 2025,
      nextSymbol: '1C26TAA',
    };
    t.deepEqual(
      [
        of(['seriesMissing']),
        of(['templateMissing']),
        of(['templateMissing', 'seriesMissing']),
        of(['templateDigit']),
        of(['templateDigit'], { heldTemplate: '2', heldSeries: '1C26TAA' }),
        of(['template', 'seriesLength']),
        of(undefined),
        of(['seriesMissing'], { kind: 'adjusting' }),
      ],
      [
        [T('einv.noSymbol.series', { rule }), wayOut('series'), stale].join(
          ' '
        ),
        [T('einv.noSymbol.template', { rule }), wayOut('template'), stale].join(
          ' '
        ),
        [T('einv.noSymbol.both', { rule }), wayOut('both'), stale].join(' '),
        [
          T('einv.noSymbol.pair', {
            rule,
            faults: T('einv.noSymbol.fault.templateDigit'),
          }),
          wayOut('pair'),
          stale,
        ].join(' '),
        [
          T('einv.noSymbol.pairNamed', {
            template: '2',
            series: '1C26TAA',
            rule,
            faults: T('einv.noSymbol.fault.templateDigit'),
          }),
          wayOut('pair'),
          stale,
        ].join(' '),
        [
          T('einv.noSymbol.pair', {
            rule,
            faults: `${T('einv.noSymbol.fault.template')}; ${T(
              'einv.noSymbol.fault.seriesLength'
            )}`,
          }),
          wayOut('pair'),
          stale,
        ].join(' '),
        T('einv.reason.no-symbol'),
        [
          T('einv.noSymbol.series', { rule }),
          wayOut('series', redoCn),
          stale,
        ].join(' '),
      ],
      `${lang}: no series; no template; neither; a joined digit (with the signed pair when the entry has it, Product/UX r158a S3-2); two faults; no codes sent; a credit note — each “To issue the sale:”, then the stale sentence`
    );
    t.deepEqual(
      [
        of(['seriesYear'], Y),
        of(['seriesYear'], { ...Y, kind: 'adjusting', nextSymbol: '2C26TAB' }),
        of(['seriesYear']),
        of(['somethingNew']),
        of(['somethingNew'], { reasonText: null }),
        of(['seriesMissing', 'somethingNew']),
      ],
      [
        [
          T('einv.noSymbol.seriesYear', {
            series: 'C25TAA',
            named: '2025',
            year: '2026',
            rule,
          }),
          T('einv.noSymbol.wayOutNoSettings', { redo }),
          T('einv.noSymbol.next', { symbol: '1C26TAA', year: '2026' }),
        ].join(' '),
        [
          T('einv.noSymbol.seriesYear', {
            series: 'C25TAA',
            named: '2025',
            year: '2026',
            rule,
          }),
          T('einv.noSymbol.wayOutNoSettings', { redo: redoCn }),
          T('einv.noSymbol.nextCreditNote', {
            symbol: '2C26TAB',
            year: '2026',
          }),
        ].join(' '),
        [
          T('einv.noSymbol.seriesYearPlain', { rule }),
          T('einv.noSymbol.wayOutNoSettings', { redo }),
        ].join(' '),
        'server English words',
        T('einv.reason.no-symbol'),
        'server English words',
      ],
      `${lang}: seriesYear (tools r156c): the signed series, its year and the invoice’s, no Settings step, no stale sentence, the new one’s symbol from Settings as they are now; a credit note; without the values; an unknown code: the server’s reasonText (Product/UX words-r156c S2)`
    );
    for (const x of [of(['seriesYear'], Y), of(['seriesYear'])])
      t.notOk(
        x.includes(stale) || x.includes(inSettings + ';'),
        `${lang}: seriesYear: no stale sentence, no Settings step`
      );
    t.notOk(
      [
        of(['seriesMissing']),
        of(['templateDigit']),
        of(['seriesYear'], Y),
      ].some((x) => /server English|\{|einv\./.test(x)),
      `${lang}: no server English, no placeholders, no keys`
    );
    // ui r158c (Product/UX r158b S3): Settings' pair as it is now makes a
    // symbol: say so; no Settings step, no stale sentence, no link.
    const NOW = {
      einvoicing: {
        on: true,
        provider: 'fake',
        providerInstalled: true,
        environment: 'sandbox',
        template: '1',
        series: 'CTAA',
        symbol: '1C26TAA',
        symbolYear: 2026,
        symbolIssues: [],
        from: '2026-04-01',
      },
    };
    const NONE_NOW = {
      einvoicing: {
        ...NOW.einvoicing,
        series: null,
        symbol: null,
        symbolYear: null,
      },
    };
    const setNow = (c: string) =>
      T(`einv.noSymbol.now.${c}`, { year: '2026', symbol: '1C26TAA' });
    const noSettings = (r = redo) =>
      T('einv.noSymbol.wayOutNoSettings', { redo: r });
    t.deepEqual(
      [
        of(['seriesMissing'], NOW),
        of(['templateMissing'], NOW),
        of(['templateMissing', 'seriesMissing'], NOW),
        of(['templateDigit'], {
          ...NOW,
          heldTemplate: '2',
          heldSeries: '1C26TAA',
        }),
        of(['seriesMissing'], { ...NOW, kind: 'adjusting' }),
        of(['seriesMissing'], NONE_NOW),
        of(['seriesMissing'], { einvoicing: { on: false } }),
      ],
      [
        // ui r185 (Product/UX r158c S4, words-r185 W6): set by now: the
        // series' sentence in the past tense.
        [
          T('einv.noSymbol.seriesSince', { rule }),
          setNow('series'),
          noSettings(),
        ].join(' '),
        [
          T('einv.noSymbol.template', { rule }),
          setNow('template'),
          noSettings(),
        ].join(' '),
        [T('einv.noSymbol.both', { rule }), setNow('both'), noSettings()].join(
          ' '
        ),
        [
          T('einv.noSymbol.pairNamed', {
            template: '2',
            series: '1C26TAA',
            rule,
            faults: T('einv.noSymbol.fault.templateDigit'),
          }),
          setNow('pair'),
          noSettings(),
        ].join(' '),
        [
          T('einv.noSymbol.seriesSince', { rule }),
          setNow('series'),
          noSettings(redoCn),
        ].join(' '),
        [T('einv.noSymbol.series', { rule }), wayOut('series'), stale].join(
          ' '
        ),
        [T('einv.noSymbol.series', { rule }), wayOut('series'), stale].join(
          ' '
        ),
      ],
      `${lang}: Settings make a symbol now: said, with no Settings step and no stale sentence, for each case and a credit note (Product/UX r158b S3); Settings make none, or e-invoicing is off: the Settings step as before`
    );
    t.deepEqual(
      [
        noSymbolLinkParts(entry(['seriesMissing'], NOW) as Any, T),
        !!noSymbolLinkParts(entry(['seriesMissing'], NONE_NOW) as Any, T),
      ],
      [null, true],
      `${lang}: the owner’s link only while Settings make no symbol`
    );
    const parts = noSymbolLinkParts(entry(['seriesMissing']) as Any, T);
    t.deepEqual(
      [
        parts && [parts.before, parts.link, parts.after].join(' '),
        parts?.link,
        noSymbolLinkParts(entry(['seriesYear'], Y) as Any, T),
        noSymbolLinkParts(entry(['somethingNew']) as Any, T),
        noSymbolLinkParts(entry(undefined) as Any, T),
      ],
      [of(['seriesMissing']), `${inSettings};`, null, null, null],
      `${lang}: the way out split around “in Settings” for the owner’s link (Product/UX words-r158b S4-2), its punctuation with it, spaced; none without a Settings step`
    );
    t.equal(
      noSymbolWords(entry(['seriesMissing']) as Any, T),
      of(['seriesMissing']),
      `${lang}: reasonWords hands no-symbol to noSymbolWords`
    );
  }
  const en = words('en');
  const keys = Object.keys(en).filter(
    (k) => k.startsWith('einv.noSymbol.') || k === 'einv.reason.no-symbol'
  );
  t.equal(
    keys.length,
    33,
    'thirty-three words (ui r158a’s 11, r158b’s way-out pieces, signed pair and seriesYear, r158c’s four “set now”, ui r160b’s three letter faults, ui r164’s pairSigned, ui r185’s seriesSince)'
  );
  const ph = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort().join(',');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || ph(m[k]) !== ph(en[k]) || m[k] === en[k]),
      [],
      `${lang}: every key, the same placeholders, translated`
    );
  }
  t.end();
});

/* ---- ui r160 (core r116, words-r160 with Product/UX's answer) ---- */

/** core r116's preview, as GET /api/approvals/settings answers it. */
const pv = (o: Partial<EInvoicePreview> = {}): EInvoicePreview => ({
  template: '1',
  series: 'CTAA',
  seriesStoredAs: null,
  seriesRead: 'CTAA',
  symbol: '1C26TAA',
  symbolYear: 2026,
  symbolNext: null,
  symbolIssues: [],
  sameAsSaved: false,
  words: 'server words',
  ...o,
});

test('ui r164 1 (Product/UX r118 S3, S4): a held invoice approved with a symbol today’s checks refuse is said by that symbol; the way out says “To issue it”', (t) => {
  for (const lang of LANGS) {
    const T = ((k: string, p?: Record<string, string>) =>
      words(lang)[k] === undefined ? k : tr(lang)(k, p)) as Any;
    const of = (o: Record<string, unknown>) =>
      reasonWords(
        {
          reason: 'no-symbol',
          reasonText: 'server English words',
          kind: 'original',
          date: '2026-06-12',
          symbolIssues: ['seriesFirst'],
          ...o,
        } as Any,
        T
      );
    const faults = T('einv.noSymbol.fault.seriesFirst');
    const wayOut = T('einv.noSymbol.wayOut', {
      fix: T('einv.noSymbol.fix.pair'),
      settings: T('einv.noSymbol.inSettings'),
      redo: T('einv.noSymbol.redo'),
    });
    t.deepEqual(
      [
        of({ heldSymbol: '1X26TAA', heldTemplate: '1', heldSeries: 'X26TAA' }),
        of({ heldSymbol: null, heldTemplate: '1', heldSeries: 'X26TAA' }),
      ],
      [
        [
          T('einv.noSymbol.pairSigned', { symbol: '1X26TAA', faults }),
          wayOut,
          T('einv.noSymbol.stale'),
        ].join(' '),
        [
          T('einv.noSymbol.pairNamed', {
            template: '1',
            series: 'X26TAA',
            rule: T('einv.noSymbol.rule'),
            faults,
          }),
          wayOut,
          T('einv.noSymbol.stale'),
        ].join(' '),
      ],
      `${lang}: with heldSymbol, by the symbol it was approved with; without, as before`
    );
  }
  t.deepEqual(
    [
      words('en')['einv.noSymbol.pairSigned'],
      words('en')['einv.noSymbol.wayOutNoSettings'],
    ],
    [
      'Not issued: it was approved with the symbol {symbol}, and today’s checks refuse its series: {faults}. It won’t be sent with that symbol.',
      'To issue it: {redo}.',
    ],
    'Product/UX’s words, and “To issue it” for an invoice or a credit note'
  );
  t.end();
});

test('ui r160 1: the preview line in the session’s words, from the core’s fields; the core’s English only for a code the card doesn’t know', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    const typed = (template: string, series: string) => ({ template, series });
    t.equal(
      previewLine(
        pv({ seriesStoredAs: 'CTAA', sameAsSaved: true }),
        typed('1', 'C26TAA'),
        T
      ),
      `${T('einvSettings.preview.storedAsYear', { stored: 'CTAA' })} ${T(
        'einvSettings.preview.same',
        { template: '1', series: 'CTAA' }
      )}`,
      `${lang}: C26TAA over a saved CTAA: stored without the year, the same pair; nothing about “not saved yet”`
    );
    t.equal(
      previewLine(pv({ seriesStoredAs: 'CTAA' }), typed('1', ' ctaa '), T),
      `${T('einvSettings.preview.storedAs', { stored: 'CTAA' })} ${T(
        'einvSettings.preview.symbol',
        { year: 2026, symbol: '1C26TAA' }
      )} ${T('einvSettings.preview.nothingYet')}`,
      `${lang}: " ctaa ": stored as CTAA, no “without the year” (Product/UX S4), 1C26TAA`
    );
    t.equal(
      previewLine(
        pv({
          template: '2',
          series: 'CTBB',
          seriesStoredAs: 'CTBB',
          symbol: '2C26TBB',
          symbolNext: '2C27TBB',
        }),
        typed('2', '2C26TBB'),
        T
      ),
      `${T('einvSettings.preview.storedAsYear', { stored: 'CTBB' })} ${T(
        'einvSettings.preview.symbolNext',
        { year: 2026, symbol: '2C26TBB', next: '2C27TBB' }
      )} ${T('einvSettings.preview.nothingYet')}`,
      `${lang}: the template in front and the year: without the year; December: next year’s too`
    );
    t.equal(
      previewLine(
        pv({
          series: 'CT',
          symbol: null,
          symbolYear: null,
          symbolIssues: ['EINVOICE_SERIES_LENGTH'],
        }),
        typed('1', 'CT'),
        T
      ),
      `${T('einvSettings.preview.refused')} ${T(
        'einvSettings.refused.seriesLength',
        { series: 'CT' }
      )} ${T('einvSettings.preview.nothingYet')}`,
      `${lang}: a refusal: “would be refused.”, then Save’s own sentence, then not saved yet`
    );
    t.equal(
      previewLine(
        pv({
          template: null,
          series: null,
          symbol: null,
          symbolIssues: [
            'EINVOICE_TEMPLATE_MISSING',
            'EINVOICE_SERIES_MISSING',
          ],
        }),
        typed('', ''),
        T
      ),
      `${T('einvSettings.preview.refused')} ${T(
        'einvSettings.refused.bothMissing'
      )} ${T('einvSettings.preview.nothingYet')}`,
      `${lang}: both empty while on: one sentence`
    );
    t.deepEqual(
      [
        previewLine(pv({ series: null, symbol: null }), typed('1', ''), T),
        previewLine(pv({ template: null, symbol: null }), typed('', 'CTAA'), T),
      ],
      [
        `${T('einvSettings.preview.noSeries')} ${T(
          'einvSettings.preview.nothingYet'
        )}`,
        `${T('einvSettings.preview.noTemplate')} ${T(
          'einvSettings.preview.nothingYet'
        )}`,
      ],
      `${lang}: off, one part empty: no symbol until it is set`
    );
    t.equal(
      previewLine(
        pv({ symbol: null, symbolIssues: ['EINVOICE_SOMETHING_NEW'] }),
        typed('1', 'CTAA'),
        T
      ),
      'server words',
      `${lang}: a code the card doesn’t know: the core’s words, whole`
    );
  }
  t.deepEqual(
    [
      previewRefuses(pv()),
      previewRefuses(pv({ symbolIssues: ['EINVOICE_SERIES_LENGTH'] })),
      previewRefuses(null),
      previewOnOpen(PAIR),
      previewOnOpen({ ...PAIR, series: 'ctaa', seriesRead: 'CTAA' }),
      previewOnOpen({ ...PAIR, symbolIssues: ['EINVOICE_SERIES_LENGTH'] }),
      previewOnOpen({ ...PAIR, seriesRead: 'CTAA' }),
    ],
    [false, true, false, false, true, true, false],
    'a refusal; on open only for a saved pair with an issue or read otherwise than stored (Product/UX Q2)'
  );
  const T = tr('en');
  t.deepEqual(
    [
      beforeSaveLine(ON, '1', 'C26TAA', T),
      beforeSaveLine(ON, '1', 'C26TAA', T, true),
      beforeSaveLine(ON, '1', 'CTAA', T, false),
      beforeSaveLine(ON, '1', 'CTAA', T),
    ],
    [
      T('einvSettings.onChange', { now: '1C26TAA' }),
      '',
      T('einvSettings.onChange', { now: '1C26TAA' }),
      '',
    ],
    'above Save: the core’s sameAsSaved once it has answered (C26TAA over CTAA is the same pair); the typed text until then'
  );
  t.end();
});

/** The card alone, with the preview read answered by `answer`. */
async function previewCard(
  settings: EInvoiceSettings,
  answer: (pair: { template: string; series: string }) => Promise<unknown>,
  owner = true
) {
  timers.start();
  const reads: { template: string; series: string }[] = [];
  const api = {
    einvoicePreview: async (
      _tk: string,
      pair: { template: string; series: string }
    ) => {
      reads.push(pair);
      return answer(pair);
    },
    setApprovalSettings: async () => {
      throw new Error('not in these specs');
    },
  };
  const card = await mountPage(path.join(components, 'EInvoiceRow.vue'), {
    props: { settings, owner, reload: () => undefined },
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api, token: () => TOKEN, handleError },
    },
  });
  await settle(4);
  return { card, reads };
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Past the card's pause (300 ms), however long it takes, then the answer. */
const timers = pageTimers();
const paused = () => timers.past();
/** Nothing is asked: well above the pause, as there is no read to wait for. */
const quiet = async () => {
  await wait(900);
  await paused();
};
const answered = (p: EInvoicePreview) => async () => ({
  settings: { requireSecondApprover: false, einvoicePreview: p },
});
const blur = async (n: TestNode | null | undefined) => {
  for (const f of [n?.props.onBlur].flat()) if (typeof f === 'function') f({});
  await settle(6);
};

test('ui r160 2: the card reads the preview after the owner’s first change, after a pause; the line under the series; above Save from sameAsSaved', async (t) => {
  signIn('en');
  const T = tr('en');
  const answers: Record<string, EInvoicePreview> = {
    '1|C26TAA': pv({ seriesStoredAs: 'CTAA', sameAsSaved: true }),
    '1|CTBB': pv({ series: 'CTBB', seriesRead: 'CTBB', symbol: '1C26TBB' }),
  };
  const { card, reads } = await previewCard(ON, (p) =>
    answered(answers[`${p.template}|${p.series}`])()
  );
  try {
    await openRow(card, 'einv-settings');
    await settle(4);
    await quiet();
    t.deepEqual(
      [reads.length, flat(card.one('einv-settings-preview'))],
      [0, ''],
      'a saved pair that is fine: no read and no line on open (Q2)'
    );
    t.deepEqual(
      [
        card.one('einv-settings-preview')?.props.role,
        String(card.one('einv-settings-series')?.props['aria-describedby']),
        String(card.one('einv-settings-template')?.props['aria-describedby']),
      ],
      [
        'status',
        'einv-settings-series-help einv-settings-preview',
        'einv-settings-template-help einv-settings-preview',
      ],
      'a status line, which both fields point to (Product/UX S4)'
    );
    fill(card.one('einv-settings-series'), 'C2');
    fill(card.one('einv-settings-series'), 'C26');
    fill(card.one('einv-settings-series'), 'C26TAA');
    await settle(2);
    t.equal(reads.length, 0, 'nothing asked while typing');
    await paused();
    t.deepEqual(
      [
        reads,
        flat(card.one('einv-settings-preview')),
        !!card.one('einv-settings-before'),
      ],
      [
        [{ template: '1', series: 'C26TAA' }],
        `${T('einvSettings.preview.storedAsYear', { stored: 'CTAA' })} ${T(
          'einvSettings.preview.same',
          { template: '1', series: 'CTAA' }
        )}`,
        false,
      ],
      'one read after the pause; the line; C26TAA over CTAA: no warning above Save (r158b’s gap)'
    );
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    t.deepEqual(
      [
        flat(card.one('einv-settings-preview')),
        flat(card.one('einv-settings-before')),
      ],
      [
        `${T('einvSettings.preview.symbol', {
          year: 2026,
          symbol: '1C26TBB',
        })} ${T('einvSettings.preview.nothingYet')}`,
        T('einvSettings.onChange', { now: '1C26TAA' }),
      ],
      'another series: its symbol, live; the warning above Save'
    );
  } finally {
    card.unmount();
  }
});

test('ui r160 3 (Product/UX S3-1): a refusal waits until the owner leaves the field; a series that becomes valid replaces it live', async (t) => {
  signIn('en');
  const T = tr('en');
  const ct = pv({
    series: 'CT',
    seriesRead: null,
    symbol: null,
    symbolYear: null,
    symbolIssues: ['EINVOICE_SERIES_LENGTH'],
  });
  const ctbb = pv({ series: 'CTBB', seriesRead: 'CTBB', symbol: '1C26TBB' });
  const { card } = await previewCard(ON, (p) =>
    answered(p.series === 'CTBB' ? ctbb : ct)()
  );
  try {
    await openRow(card, 'einv-settings');
    await settle(4);
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    const good = flat(card.one('einv-settings-preview'));
    t.ok(good.includes('1C26TBB'), 'a valid series: its symbol, live');
    const warnedWhenGood = !!card.one('einv-settings-before');
    const invalid = () => [
      card.one('einv-settings-series').props['aria-invalid'],
      card.one('einv-settings-template').props['aria-invalid'],
    ];
    const whenGood = invalid();
    fill(card.one('einv-settings-series'), 'CT');
    await paused();
    t.equal(
      flat(card.one('einv-settings-preview')),
      '',
      'ui r160b (Product/UX r160 S3-1): typing “CT”: no refusal at a pause, and the good line for CTBB is dropped'
    );
    t.deepEqual(
      [warnedWhenGood, !!card.one('einv-settings-before')],
      [true, false],
      'ui r180 (verifier-2 r130 S4-1): the change warning shows for a good pair, but not while the latest answer refuses, even before the refusal is said'
    );
    await blur(card.one('einv-settings-series'));
    const refusal = `${T('einvSettings.preview.refused')} ${T(
      'einvSettings.refused.seriesLength',
      { series: 'CT' }
    )} ${T('einvSettings.preview.nothingYet')}`;
    t.equal(
      flat(card.one('einv-settings-preview')),
      refusal,
      'leaving the field: the refusal'
    );
    t.notOk(
      card.one('einv-settings-before'),
      'ui r160b (Product/UX r160 S4-1): no change warning beside the refusal'
    );
    t.deepEqual(
      [whenGood, invalid()],
      [
        [false, false],
        [true, false],
      ],
      'ui r175 (the bookkeeper’s v0.4.15 note): the series is aria-invalid while the line says it would be refused; the template isn’t; not while the line is good'
    );
    fill(card.one('einv-settings-series'), 'CTB');
    await paused();
    t.equal(
      flat(card.one('einv-settings-preview')),
      refusal,
      'back in the field: the last line stays, no new refusal'
    );
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    t.ok(
      flat(card.one('einv-settings-preview')).includes('1C26TBB'),
      'valid again: replaced live'
    );
    t.deepEqual(invalid(), [false, false], 'ui r175: valid again: not invalid');
  } finally {
    card.unmount();
  }
});

test('ui r185 (verifier-2 r154 S4-1): only the answer for the pair as typed hides the change warning: a refused pair, then a good one, warns before the new answer comes', async (t) => {
  signIn('en');
  const ct = pv({
    series: 'CT',
    seriesRead: null,
    symbol: null,
    symbolYear: null,
    symbolIssues: ['EINVOICE_SERIES_LENGTH'],
  });
  let release: (() => void) | null = null;
  const { card, reads } = await previewCard(ON, (p) =>
    p.series === 'CT'
      ? answered(ct)()
      : new Promise((done) => {
          release = () =>
            done({
              settings: {
                requireSecondApprover: false,
                einvoicePreview: pv({
                  series: 'CTBB',
                  seriesRead: 'CTBB',
                  symbol: '1C26TBB',
                }),
              },
            });
        })
  );
  try {
    await openRow(card, 'einv-settings');
    await settle(4);
    fill(card.one('einv-settings-series'), 'CT');
    await paused();
    const whileRefused = !!card.one('einv-settings-before');
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    t.deepEqual(
      [
        whileRefused,
        reads.map((r) => r.series),
        !!release,
        !!card.one('einv-settings-before'),
      ],
      [false, ['CT', 'CTBB'], true, true],
      'CT refused: no warning; CTBB asked and not yet answered: the warning, since the refusal was for CT'
    );
    (release as unknown as () => void)();
    await settle(6);
    t.ok(
      card.one('einv-settings-before') &&
        flat(card.one('einv-settings-preview')).includes('1C26TBB'),
      'CTBB answered: its symbol, and the warning stays'
    );
  } finally {
    card.unmount();
  }
});

test('ui r175: previewIssueFields: the fields the preview’s issues are about', async (t) => {
  const l = await import('../src/lib/einvoiceSettings');
  const p = (symbolIssues: string[]) => ({ symbolIssues } as never);
  t.deepEqual(
    [
      l.previewIssueFields(null),
      l.previewIssueFields(p([])),
      l.previewIssueFields(p(['EINVOICE_SERIES_KIND'])),
      l.previewIssueFields(p(['EINVOICE_TEMPLATE_DIGIT'])),
      l.previewIssueFields(
        p(['EINVOICE_TEMPLATE_INVALID', 'EINVOICE_SERIES_LENGTH'])
      ),
    ],
    [[], [], ['series'], ['template'], ['template', 'series']]
  );
});

test('ui r160b 1 (core r116c, words-r116c): the series’ letters in the session’s words, the series quoted, the shape cited once: on a read, at Save (then where to copy it from), in the preview, on a held invoice', async (t) => {
  const l = await import('../src/lib/einvoiceSettings');
  const e = await import('../src/lib/einvoices');
  t.deepEqual(
    [
      l.seriesLetters('1x26taa'),
      l.seriesLetters('CT1A'),
      l.seriesLetters('CT'),
      l.seriesLetters('C26T'),
    ],
    [
      { shown: 'X26TAA', first: 'X', kind: 'T', last: 'AA' },
      { shown: 'CT1A', first: 'C', kind: 'T', last: '1A' },
      null,
      null,
    ],
    'quoted as the core does: capitals, less a template digit in front; the letters’ places with or without the year'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signIn(lang);
    const T = tr(lang);
    const cite = T('einvSettings.series.cite');
    const three = [
      'EINVOICE_SERIES_FIRST',
      'EINVOICE_SERIES_KIND',
      'EINVOICE_SERIES_LETTERS',
    ];
    const said = [
      `${T('einvSettings.series.first')} ${T('einvSettings.series.firstIs', {
        series: 'X26Q1A',
        letter: 'X',
      })}`,
      `${T('einvSettings.series.kind')} ${T('einvSettings.series.kindIs', {
        series: 'X26Q1A',
        letter: 'Q',
      })}`,
      `${T('einvSettings.series.letters')} ${T(
        'einvSettings.series.lettersIs',
        { series: 'X26Q1A', letter: '1A' }
      ).replace(/\.$/, '')} ${cite}.`,
    ];
    t.deepEqual(
      l.letterSentences(three, 'x26q1a', T),
      said,
      `${lang}: one sentence each, the citation ending the last`
    );
    t.equal(
      l.einvoiceRefusal(
        new ApiError(400, 'VALIDATION_ERROR', 'server words', {
          reason: 'EINVOICE_SERIES_FIRST',
          issues: ['EINVOICE_TEMPLATE_INVALID', ...three],
        }),
        { template: '0', series: 'x26q1a' },
        T
      ),
      [
        T('einvSettings.refused.templateInvalid', { template: '0' }),
        ...said,
        T('einvSettings.refused.copySeries'),
        T('einvSettings.refused.nothing'),
      ].join(' '),
      `${lang}: at Save, the template first, then the letters, where to copy the series from, “Nothing was saved” once`
    );
    t.equal(
      l.previewLine(
        pv({
          series: 'X26Q1A',
          seriesRead: null,
          symbol: null,
          symbolYear: null,
          symbolIssues: three,
        }),
        { template: '1', series: 'x26q1a' },
        T
      ),
      [
        T('einvSettings.preview.refused'),
        ...said,
        T('einvSettings.preview.nothingYet'),
      ].join(' '),
      `${lang}: the preview: would be refused, the letters, “Nothing is saved yet”, never “Nothing was saved”`
    );
    const lines = l.readLines(
      {
        ...ON,
        series: 'CT1A',
        seriesRead: 'CT1A',
        symbol: null,
        symbolYear: null,
        symbolIssues: ['EINVOICE_SERIES_LETTERS'],
      },
      T
    );
    t.ok(
      lines[0].includes(
        `${T('einvSettings.series.letters')} ${T(
          'einvSettings.series.lettersIs',
          { series: 'CT1A', letter: '1A' }
        ).replace(/\.$/, '')} ${cite}.`
      ) && !lines.join(' ').includes('Server'),
      `${lang}: the card’s summary words a saved letter fault`
    );
    t.ok(
      e
        .noSymbolWords(
          {
            kind: 'sales-invoice',
            symbolIssues: ['seriesKind'],
            heldTemplate: '1',
            heldSeries: 'CQAA',
            reasonText: 'Server words.',
          } as Any,
          T
        )
        .includes(T('einv.noSymbol.fault.seriesKind')),
      `${lang}: a held invoice names the letter fault in words, not the server’s`
    );
    t.equal(
      l.letterSentences(['seriesKind'], 'cqaa', T)[0],
      `${T('einvSettings.series.kind')} ${T(
        'einvSettings.series.kindIsSecond',
        { series: 'CQAA', letter: 'Q' }
      ).replace(/\.$/, '')} ${cite}.`,
      `${lang}: quoted without its year, the kind letter is “its second letter” (Product/UX words-r160b part 2 S4)`
    );
  }
  signIn('en');
  t.ok(
    words('en')['einv.symbolIssue.seriesLength'].endsWith(
      '(Circular 91/2026 Art. 4 and Appendix I).'
    ),
    'the series’ shape cites Art. 4 and Appendix I (core r116c)'
  );
});

test('ui r160b 3 (Product/UX r160 S3-2): the saved pair as read: only the same template and the series as read; before an answer, the typed series against the saved one as read', async (t) => {
  const l = await import('../src/lib/einvoiceSettings');
  const T = tr('en');
  const saved = { ...ON, series: 'ctaa', seriesRead: 'CTAA' };
  const asRead = pv({ seriesStoredAs: null });
  t.deepEqual(
    [
      l.readSame(saved, asRead),
      l.readSame(saved, { ...asRead, template: '2' }),
      l.readSame(saved, { ...asRead, series: 'CTBB' }),
      l.readSame({ ...saved, seriesRead: 'ctaa' }, asRead),
      l.readSame(saved, { ...asRead, sameAsSaved: true }),
    ],
    [true, false, false, false, false],
    'the saved pair as read; not another template, another series, a series read as stored, nor the core’s own sameness'
  );
  t.deepEqual(
    [
      l.beforeSaveLine(saved, '1', 'CTAA', T),
      l.beforeSaveLine(saved, '1', 'CTBB', T),
    ],
    ['', T('einvSettings.onChange', { now: '1C26TAA' })],
    'before an answer: CTAA over a saved ctaa changes nothing printed; CTBB does'
  );
});

test('ui r160b 2 (verifier-2 r128 S4-1..3): typing back to the opened pair reads again; the warning ignores an answer for another pair; a language switch re-says the line', async (t) => {
  signIn('en');
  const { setLang } = await import('../src/lib/session');
  const answers: Record<string, EInvoicePreview> = {
    '1|CTAA': pv({ sameAsSaved: true, seriesStoredAs: null }),
    '1|CTBB': pv({ series: 'CTBB', seriesRead: 'CTBB', symbol: '1C26TBB' }),
    '1|C26TAA': pv({ seriesStoredAs: 'CTAA', sameAsSaved: true }),
  };
  const { card, reads } = await previewCard(ON, (p) =>
    answered(answers[`${p.template}|${p.series}`])()
  );
  try {
    await openRow(card, 'einv-settings');
    await settle(4);
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    fill(card.one('einv-settings-series'), 'CTAA');
    await paused();
    t.deepEqual(
      [reads.map((r) => r.series), flat(card.one('einv-settings-preview'))],
      [
        ['CTBB', 'CTAA'],
        tr('en')('einvSettings.preview.same', {
          template: '1',
          series: 'CTAA',
        }),
      ],
      'S4-1: back to the opened pair after a change: read again, “already saved”'
    );
    fill(card.one('einv-settings-series'), 'C26TAA');
    await paused();
    t.notOk(card.one('einv-settings-before'), 'C26TAA: the same pair');
    fill(card.one('einv-settings-series'), 'CTDD');
    await settle(4);
    t.ok(
      card.one('einv-settings-before'),
      'S4-2: CTDD before its answer: the warning, not C26TAA’s sameness'
    );
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    const en = flat(card.one('einv-settings-preview'));
    setLang('vi');
    await settle(6);
    t.deepEqual(
      [
        flat(card.one('einv-settings-preview')) !== en,
        flat(card.one('einv-settings-preview')),
      ],
      [
        true,
        `${tr('vi')('einvSettings.preview.symbol', {
          year: 2026,
          symbol: '1C26TBB',
        })} ${tr('vi')('einvSettings.preview.nothingYet')}`,
      ],
      'S4-3: a language switch re-says the line'
    );
  } finally {
    card.unmount();
    signIn('en');
  }
});

test('ui r160 4: a late answer for an older pair is dropped; a failed read: no line; a saved pair read otherwise: the line on open; anyone else: no read', async (t) => {
  signIn('en');
  const T = tr('en');
  const gates: Record<string, () => void> = {};
  const { card } = await previewCard(
    PAIR,
    (p) =>
      new Promise((res) => {
        gates[p.series] = () =>
          res({
            settings: {
              requireSecondApprover: false,
              einvoicePreview: pv({
                series: p.series,
                seriesRead: p.series,
                symbol: `1C26${p.series.slice(1)}`,
              }),
            },
          });
      })
  );
  try {
    await openRow(card, 'einv-settings');
    await settle(4);
    fill(card.one('einv-settings-series'), 'CTBB');
    await paused();
    fill(card.one('einv-settings-series'), 'CTCC');
    await paused();
    gates.CTCC();
    await settle(6);
    gates.CTBB();
    await settle(6);
    t.ok(
      flat(card.one('einv-settings-preview')).includes('1C26TCC') &&
        !flat(card.one('einv-settings-preview')).includes('1C26TBB'),
      'the older pair’s answer, arriving last, is dropped'
    );
  } finally {
    card.unmount();
  }

  const failing = await previewCard(PAIR, async (p) => {
    if (p.series === 'CTBB')
      return answered(
        pv({ series: 'CTBB', seriesRead: 'CTBB', symbol: '1C26TBB' })
      )();
    throw new ApiError(500, 'INTERNAL', 'synthetic', null);
  });
  try {
    await openRow(failing.card, 'einv-settings');
    await settle(4);
    fill(failing.card.one('einv-settings-series'), 'CTBB');
    await paused();
    t.ok(
      flat(failing.card.one('einv-settings-preview')).includes('1C26TBB'),
      'a line first'
    );
    fill(failing.card.one('einv-settings-series'), 'CTCC');
    await paused();
    t.deepEqual(
      [
        flat(failing.card.one('einv-settings-preview')),
        !!failing.card.where('id', 'einv-settings-error')[0],
      ],
      ['', false],
      'then a failed read: no line (not the last pair’s), no error (Save still asks the core)'
    );
  } finally {
    failing.card.unmount();
  }

  // e-invoicing on: a change warning could show (mutant B4).
  const old = await previewCard(
    { ...ON, series: 'ctaa', seriesRead: 'CTAA' },
    answered(pv({ seriesStoredAs: null }))
  );
  try {
    await openRow(old.card, 'einv-settings');
    await settle(4);
    await paused();
    t.deepEqual(
      [
        old.reads.length,
        flat(old.card.one('einv-settings-preview')),
        !!old.card.one('einv-settings-before'),
      ],
      [
        1,
        `${T('einvSettings.preview.readSame', {
          stored: 'ctaa',
          read: 'CTAA',
          symbol: '1C26TAA',
        })} ${T('einvSettings.preview.nothingYet')}`,
        false,
      ],
      'books from before core r116 holding “ctaa”: read on open (Q2); ui r160b (Product/UX r160 S3-2): why the line is there, and no change warning: what prints stays 1C26TAA'
    );
    const said = lines(old.card).join(' ');
    t.ok(
      said.includes('CTAA') && !said.includes('ctaa'),
      'ui r160b (Product/UX r160 S4-2): the summary says the series as read'
    );
  } finally {
    old.card.unmount();
  }

  const viewer = await previewCard(PAIR, answered(pv()), false);
  try {
    await quiet();
    t.deepEqual(
      [viewer.reads.length, !!viewer.card.one('einv-settings-preview')],
      [0, false],
      'anyone but the owner: no form, no read'
    );
  } finally {
    viewer.card.unmount();
  }
});

test('set3 P3b v2 (Product/UX P3b S3-1): a refused field’s words are said once, under it (the preview line quiet); changing that field clears them and the mark, and the preview speaks again; a refusal about no field is the row’s', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const mount = async (refusal: Error) => {
      timers.start();
      const api = {
        einvoicePreview: async (
          _tk: string,
          pair: { template: string; series: string }
        ) =>
          answered(
            pair.template === '0'
              ? pv({
                  template: '0',
                  symbol: null,
                  symbolIssues: ['EINVOICE_TEMPLATE_INVALID'],
                })
              : pv({ template: pair.template, symbol: '2C26TAA' })
          )(),
        setApprovalSettings: async () => {
          throw refusal;
        },
      };
      const row = await mountPage(path.join(components, 'EInvoiceRow.vue'), {
        props: { settings: PAIR, owner: true, reload: () => undefined },
        mocks: {
          'lib/build': { ...build, checkBuild: async () => false },
          'lib/useApi': { api, token: () => TOKEN, handleError },
        },
      });
      await settle(4);
      return row;
    };
    const row = await mount(
      new ApiError(400, 'VALIDATION_ERROR', 'server words', {
        reason: 'EINVOICE_TEMPLATE_INVALID',
        issues: ['EINVOICE_TEMPLATE_INVALID'],
      })
    );
    try {
      await openRow(row, 'einv-settings');
      fill(row.one('einv-settings-template'), '0');
      await paused();
      await blur(row.one('einv-settings-template'));
      t.ok(
        flat(row.one('einv-settings-preview')) !== '',
        `${lang}: before Save, the preview says it would be refused`
      );
      fillRowReason(row, 'einv-settings', 'Synthetic: from the provider');
      await saveRow(row, 'einv-settings');
      await settle(6);
      t.deepEqual(
        [
          fieldErr(row, 'template'),
          flat(row.one('einv-settings-preview')),
          !!row.where('id', 'einv-settings-error')[0],
          row.one('einv-settings-template')?.props['aria-invalid'],
          rowOpen(row, 'einv-settings'),
        ],
        [
          `${T('einvSettings.refused.templateInvalid', {
            template: '0',
          })} ${T('einvSettings.refused.nothing')}`,
          '',
          false,
          true,
          true,
        ],
        `${lang}: refused: said once, under the template; the preview quiet; no row box; marked; open`
      );
      fill(row.one('einv-settings-template'), '2');
      await settle(2);
      t.deepEqual(
        [
          fieldErr(row, 'template'),
          row.one('einv-settings-template')?.props['aria-invalid'],
          row.one('einv-settings-template')?.props['aria-describedby'],
        ],
        ['', false, 'einv-settings-template-help einv-settings-preview'],
        `${lang}: the template changed: its refusal and its mark go at once`
      );
      await paused();
      t.ok(
        flat(row.one('einv-settings-preview')) !== '',
        `${lang}: and the preview speaks again, for the new pair`
      );
    } finally {
      row.unmount();
    }
    // A refusal about no field: the row's box, no field marked.
    const other = await mount(new Error('offline'));
    try {
      await openRow(other, 'einv-settings');
      fill(other.one('einv-settings-template'), '2');
      await paused();
      fillRowReason(other, 'einv-settings', 'Synthetic');
      await saveRow(other, 'einv-settings');
      await settle(6);
      t.deepEqual(
        [
          errorWords(other) !== '',
          fieldErr(other, 'template'),
          fieldErr(other, 'series'),
          other.one('einv-settings-template')?.props['aria-invalid'],
        ],
        [true, '', '', false],
        `${lang}: about no field: in the row’s box, no field marked`
      );
    } finally {
      other.unmount();
    }
  }
  signIn('en');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  timers.stop();
  takeBack(t, before, shared);
});
