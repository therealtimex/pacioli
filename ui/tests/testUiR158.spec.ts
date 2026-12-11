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
  formSymbol,
  pairFaults,
  readLines,
  savedWords,
} from '../src/lib/einvoiceSettings';
import type { EInvoiceSettings } from '../src/lib/einvoiceSettings';
import {
  EINVOICE_REASONS,
  noSymbolWords,
  reasonWords,
} from '../src/lib/einvoices';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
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

const PAIR: EInvoiceSettings = {
  template: '1',
  series: 'C26TAA',
  symbol: '1C26TAA',
  einvoicing: 'off',
};
const ON: EInvoiceSettings = { ...PAIR, einvoicing: 'on' };
const NONE: EInvoiceSettings = {
  template: null,
  series: null,
  symbol: null,
  einvoicing: 'off',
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
      const template = e.template ?? null;
      const series = e.series ?? null;
      const symbol = formSymbol(template ?? '', series ?? '');
      const changed = !o.unchanged;
      if (changed && now)
        now = { template, series, symbol, einvoicing: now.einvoicing };
      return {
        settings: { requireSecondApprover: false, einvoice: now },
        changed,
        actionId: changed ? 'APA-0031' : null,
        einvoiceRequest: {
          ...now,
          changed,
          words: 'server words',
          auditRecord: changed ? 'APA-0031' : null,
        },
      };
    },
  };
  return {
    sent,
    mocks: {
      'lib/focusHeading': { ...focusHeading },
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

test('ui r158 1: a pair’s faults, the symbol a form prints', (t) => {
  t.deepEqual(
    [
      pairFaults('1', 'C26TAA'),
      pairFaults('1', '1C26TAA'),
      pairFaults('', ''),
      pairFaults('1', ''),
      pairFaults('0', ''),
      pairFaults('', 'C26TAA'),
      pairFaults('1', 'C26TA'),
      pairFaults('2', '1C26TAA'),
      pairFaults('x', 'C26TA'),
    ],
    [
      [],
      [],
      [],
      [],
      [{ kind: 'template', template: '0' }],
      [{ kind: 'templateMissing' }],
      [{ kind: 'seriesLength', series: 'C26TA', n: 5 }],
      [{ kind: 'templateDigit', series: '1C26TAA', digit: '1', template: '2' }],
      [
        { kind: 'template', template: 'x' },
        { kind: 'seriesLength', series: 'C26TA', n: 5 },
      ],
    ],
    'the core’s rule (one digit, six characters, a joined digit), plus a template alone'
  );
  t.deepEqual(
    [
      formSymbol('1', 'C26TAA'),
      formSymbol(' 1 ', ' 1C26TAA '),
      formSymbol('1', ''),
      formSymbol('2', '1C26TAA'),
      formSymbol('12', 'C26TAA'),
    ],
    ['1C26TAA', '1C26TAA', null, null, null],
    'the symbol: joined once, trimmed; none when incomplete or broken'
  );
  t.end();
});

test('ui r158 2: the read lines for each stored pair, in the session’s words', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    const read = (s: Partial<EInvoiceSettings>) =>
      readLines({ ...NONE, ...s }, T as Any);
    t.deepEqual(
      [
        read(NONE),
        read(PAIR),
        read(ON),
        read({ template: '1' }),
        read({ series: 'C26TAA' }),
        read({ template: '2', series: '1C26TAA' }),
        read({ template: '1', series: 'C26TA' }),
        read({ template: '0' }),
        read({ einvoicing: 'on' }),
        read({ template: '1', einvoicing: 'on' }),
      ],
      [
        [T('einvSettings.read.none'), T('einvSettings.read.off')],
        [
          T('einvSettings.read.pair', {
            template: '1',
            series: 'C26TAA',
            symbol: '1C26TAA',
          }),
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.pair', {
            template: '1',
            series: 'C26TAA',
            symbol: '1C26TAA',
          })} ${T('einvSettings.read.on')}`,
        ],
        [
          T('einvSettings.read.templateOnly', { template: '1' }),
          T('einvSettings.read.off'),
        ],
        [
          T('einvSettings.read.seriesOnly', { series: 'C26TAA' }),
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.stored', {
            template: '2',
            series: '1C26TAA',
          })} ${T('einvSettings.fault.templateDigit', {
            series: '1C26TAA',
            digit: '1',
            template: '2',
          })}`,
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.stored', {
            template: '1',
            series: 'C26TA',
          })} ${T('einvSettings.fault.seriesLength', {
            series: 'C26TA',
            n: 5,
          })}`,
          T('einvSettings.read.off'),
        ],
        [
          `${T('einvSettings.read.templateOnly', { template: '0' })} ${T(
            'einvSettings.fault.template',
            { template: '0' }
          )}`,
          T('einvSettings.read.off'),
        ],
        [T('einvSettings.read.none'), T('einvSettings.onNoSymbol')],
        [
          T('einvSettings.read.templateOnly', { template: '1' }),
          T('einvSettings.onNoSymbol'),
        ],
      ],
      `${lang}: none; a pair (off; on, the symbol once); one of the two; a stored pair that breaks the rule; on with no symbol`
    );
  }
  t.end();
});

test('ui r158 3: above Save while e-invoicing is on (Product/UX r158 S2); the notices', (t) => {
  for (const lang of LANGS) {
    const T = tr(lang) as Any;
    t.deepEqual(
      [
        beforeSaveLine(ON, '2', 'C26TBB', T),
        beforeSaveLine(
          { ...ON, template: null, series: null, symbol: null },
          '1',
          'C26TAA',
          T
        ),
        beforeSaveLine(ON, '', '', T),
        beforeSaveLine(ON, '1', '', T),
        beforeSaveLine(ON, '1', 'C26TAA', T),
        beforeSaveLine(ON, '1', '1C26TAA', T),
        beforeSaveLine(ON, '2', 'C26TB', T),
        beforeSaveLine(PAIR, '2', 'C26TBB', T),
      ],
      [
        T('einvSettings.onChange', { next: '2C26TBB', now: '1C26TAA' }),
        T('einvSettings.onChangeFirst', { next: '1C26TAA' }),
        T('einvSettings.onNoSymbol'),
        T('einvSettings.onNoSymbol'),
        '',
        '',
        '',
        '',
      ],
      `${lang}: a new symbol (posted ones keep theirs; approved-not-posted approved again); a first one; cleared or incomplete; unchanged or the same symbol; a broken pair; off`
    );
    const req = (s: Partial<EInvoiceSettings>, changed = true) => ({
      ...NONE,
      ...s,
      changed,
      auditRecord: 'APA-0031',
    });
    t.deepEqual(
      [
        savedWords(
          req({ template: '2', series: 'C26TBB', symbol: '2C26TBB' }),
          'APA-0031',
          T
        ),
        savedWords(
          req({
            template: '2',
            series: 'C26TBB',
            symbol: '2C26TBB',
            einvoicing: 'on',
          }),
          'APA-0031',
          T
        ),
        savedWords(req({}), 'APA-0031', T),
        savedWords(req({ einvoicing: 'on' }), 'APA-0031', T),
        savedWords(req({ template: '1' }), 'APA-0031', T),
        savedWords(req(PAIR, false), '', T),
      ],
      [
        T('einvSettings.saved.off', {
          template: '2',
          series: 'C26TBB',
          symbol: '2C26TBB',
          id: 'APA-0031',
        }),
        T('einvSettings.saved.on', {
          template: '2',
          series: 'C26TBB',
          symbol: '2C26TBB',
          id: 'APA-0031',
        }),
        T('einvSettings.saved.cleared', { id: 'APA-0031' }),
        `${T('einvSettings.saved.cleared', { id: 'APA-0031' })} ${T(
          'einvSettings.onNoSymbol'
        )}`,
        T('einvSettings.saved.templateOnly', { template: '1', id: 'APA-0031' }),
        T('settings.unchanged'),
      ],
      `${lang}: saved (off: print; on: posted from now on); cleared (on: can’t be issued); a template alone; nothing changed`
    );
  }
  t.end();
});

test('ui r158 4: every refusal in the session’s words by details.reason, then “Nothing was saved.” once', (t) => {
  const err = (details: Any) =>
    new ApiError(400, 'VALIDATION_ERROR', 'core English words', details);
  for (const lang of LANGS) {
    const T = tr(lang) as Any;
    const nothing = T('einvSettings.refused.nothing');
    const asked = { template: '2', series: 'C26TA' };
    const said = [
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_MISSING' }),
        { template: null, series: 'C26TAA' },
        T
      ),
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_INVALID' }),
        { template: '0', series: 'C26TAA' },
        T
      ),
      einvoiceRefusal(
        err({ reason: 'EINVOICE_TEMPLATE_DIGIT' }),
        { template: '2', series: '1C26TAA' },
        T
      ),
      einvoiceRefusal(err({ reason: 'EINVOICE_SERIES_LENGTH' }), asked, T),
      einvoiceRefusal(
        err({
          reason: 'EINVOICE_TEMPLATE_INVALID',
          issues: ['EINVOICE_TEMPLATE_INVALID', 'EINVOICE_SERIES_LENGTH'],
        }),
        { template: '0', series: 'C26TA' },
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
        `${T('einvSettings.refused.templateInvalid', {
          template: '0',
        })} ${nothing}`,
        `${T('einvSettings.refused.templateDigit', {
          series: '1C26TAA',
          digit: '1',
          template: '2',
        })} ${nothing}`,
        `${T('einvSettings.refused.seriesLength', {
          series: 'C26TA',
          n: 5,
        })} ${nothing}`,
        `${T('einvSettings.refused.templateInvalid', { template: '0' })} ${T(
          'einvSettings.refused.seriesLength',
          { series: 'C26TA', n: 5 }
        )} ${nothing}`,
        `${T('einvSettings.refused.notAvailable')} ${nothing}`,
        null,
        null,
      ],
      `${lang}: the four codes, two at once, not available; anything else is not ours`
    );
    t.notOk(
      said.some((s) => s && (CODES.test(s) || /core|English/.test(s))),
      `${lang}: no codes, never the core’s words`
    );
  }
  t.end();
});

test('ui r158 5: Settings shows the card for a Vietnamese company only, with its read lines', async (t) => {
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
            `${T('einvSettings.read.pair', {
              template: '1',
              series: 'C26TAA',
              symbol: '1C26TAA',
            })} ${T('einvSettings.read.on')}`,
          ],
        ],
        `${lang}: the card, its title, the pair `
      );
    } finally {
      vn.unmount();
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

test('ui r158 6: the form: behind a button with the stored pair; asked at the fields, nothing sent; the body; the notice, focused', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({ einvoice: PAIR });
    const page = await settingsPage(s.mocks);
    const f = recordFocus();
    f.at.page = page;
    try {
      t.notOk(page.one('einv-settings-form'), `${lang}: no form until asked`);
      page.click('einv-settings-open');
      await settle(4);
      t.deepEqual(
        [
          page.one('einv-settings-template')?.props.value,
          page.one('einv-settings-series')?.props.value,
          flat(page.one('einv-settings-symbol')),
          f.calls.at(-1),
          !!page.one('einv-settings-before'),
        ],
        [
          '1',
          'C26TAA',
          T('einvSettings.form.symbol', { symbol: '1C26TAA' }),
          '#einv-settings-template',
          false,
        ],
        `${lang}: the stored pair, the symbol it prints, focus on the template; off: no line above Save`
      );
      for (const [tp, sr, field, words] of [
        [
          '0',
          'C26TAA',
          'template',
          T('einvSettings.fault.template', { template: '0' }),
        ],
        ['', 'C26TAA', 'template', T('einvSettings.fault.templateMissing')],
        [
          '1',
          'C26TA',
          'series',
          T('einvSettings.fault.seriesLength', { series: 'C26TA', n: 5 }),
        ],
        [
          '2',
          '1C26TAA',
          'series',
          T('einvSettings.fault.templateDigit', {
            series: '1C26TAA',
            digit: '1',
            template: '2',
          }),
        ],
      ]) {
        fill(page.one('einv-settings-template'), tp);
        fill(page.one('einv-settings-series'), sr);
        fill(page.one('einv-settings-reason'), 'Synthetic: from the provider');
        await submit(page, 'einv-settings-form');
        t.deepEqual(
          [
            flat(page.one('einv-settings-form')).includes(words),
            flat(page.one('einv-settings-symbol')),
            f.calls.at(-1),
            s.sent.length,
          ],
          [true, '', `#einv-settings-${field}`, 0],
          `${lang}: ${
            tp || '(none)'
          } / ${sr}: said at the ${field}, no symbol, nothing sent`
        );
      }
      fill(page.one('einv-settings-template'), '2');
      fill(page.one('einv-settings-series'), 'C26TBB');
      fill(page.one('einv-settings-reason'), '');
      await submit(page, 'einv-settings-form');
      t.deepEqual(
        [
          flat(page.one('einv-settings-form')).includes(T('decide.needReason')),
          s.sent.length,
        ],
        [true, 0],
        `${lang}: a reason first`
      );
      fill(
        page.one('einv-settings-reason'),
        'Synthetic: the provider’s new series'
      );
      await submit(page, 'einv-settings-form');
      t.deepEqual(
        s.sent[0],
        {
          einvoice: { template: '2', series: 'C26TBB' },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: the provider’s new series',
        },
        `${lang}: both fields, the owner’s act`
      );
      await settle(6);
      t.deepEqual(
        [
          flat(page.one('einv-settings-notice')),
          f.calls.at(-1),
          !!page.one('einv-settings-form'),
          lines(page)[0],
        ],
        [
          T('einvSettings.saved.off', {
            template: '2',
            series: 'C26TBB',
            symbol: '2C26TBB',
            id: 'APA-0031',
          }),
          '#einv-settings-notice',
          false,
          T('einvSettings.read.pair', {
            template: '2',
            series: 'C26TBB',
            symbol: '2C26TBB',
          }),
        ],
        `${lang}: the notice, focused; the form closed; the card read again`
      );
      page.click('einv-settings-open');
      await settle(4);
      fill(page.one('einv-settings-template'), ' ');
      fill(page.one('einv-settings-series'), '');
      fill(page.one('einv-settings-reason'), 'Synthetic: no e-invoices');
      await submit(page, 'einv-settings-form');
      t.deepEqual(
        [s.sent[1]?.einvoice, flat(page.one('einv-settings-notice'))],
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

test('ui r158 7: while e-invoicing is on, the line above Save; Cancel; a refusal in words, kept at the form', async (t) => {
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
      page.click('einv-settings-open');
      await settle(4);
      fill(page.one('einv-settings-template'), '2');
      fill(page.one('einv-settings-series'), 'C26TBB');
      await settle(2);
      t.equal(
        flat(page.one('einv-settings-before')),
        T('einvSettings.onChange', { next: '2C26TBB', now: '1C26TAA' }),
        `${lang}: on: posted from now on print the new symbol; posted ones keep theirs; approved-not-posted approved again`
      );
      fill(page.one('einv-settings-template'), '');
      fill(page.one('einv-settings-series'), '');
      await settle(2);
      t.equal(
        flat(page.one('einv-settings-before')),
        T('einvSettings.onNoSymbol'),
        `${lang}: on, clearing: can’t be issued`
      );
      fill(page.one('einv-settings-template'), '1');
      fill(page.one('einv-settings-series'), 'C26TAB');
      fill(page.one('einv-settings-reason'), 'Synthetic');
      await submit(page, 'einv-settings-form');
      t.deepEqual(
        [
          flat(page.one('einv-settings-error')),
          f.calls.at(-1),
          !!page.one('einv-settings-form'),
        ],
        [
          `${T('einvSettings.refused.seriesLength', {
            series: 'C26TAB',
            n: 6,
          })} ${T('einvSettings.refused.nothing')}`,
          '#einv-settings-error',
          true,
        ],
        `${lang}: the server’s refusal in words, focused, the form kept`
      );
      page.click('einv-settings-cancel');
      await settle(4);
      t.deepEqual(
        [
          !!page.one('einv-settings-form'),
          f.calls.at(-1),
          !!page.one('einv-settings-error'),
        ],
        [false, '#einv-settings-open', false],
        `${lang}: Cancel closes the form, focus back on its button`
      );
      page.click('einv-settings-open');
      await settle(4);
      t.deepEqual(
        [
          page.one('einv-settings-series')?.props.value,
          !!page.one('einv-settings-error'),
        ],
        ['C26TAA', false],
        `${lang}: reopened: the stored pair again, no old refusal`
      );
    } finally {
      f.restore();
      page.unmount();
    }
  }
  t.end();
});

test('ui r158 8: anyone but the owner reads the card: no button, no form', async (t) => {
  signIn('en');
  const s = server();
  const card = await mountPage(
    path.join(components, 'EInvoiceSettingsCard.vue'),
    {
      props: { settings: PAIR, owner: false },
      mocks: s.mocks,
    }
  );
  await settle(4);
  try {
    t.deepEqual(
      [
        lines(card).length,
        !!card.one('einv-settings-open'),
        !!card.one('einv-settings-form'),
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
    36,
    'thirty-six words (34 einvSettings + 2 on the e-invoice page; Product/UX withdrew the series’ year)'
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

test('ui r158a 10 (tools r156): an invoice approved with no symbol, in the session’s words from symbolIssues; a credit note’s way out; never the server’s English', (t) => {
  t.ok(
    EINVOICE_REASONS.includes('no-symbol' as never),
    'no-symbol is one of the reasons the page words'
  );
  for (const lang of LANGS) {
    // As the page's t: a key with no words reads as the key.
    const T = ((k: string, p?: Record<string, string>) =>
      words(lang)[k] === undefined ? k : tr(lang)(k, p)) as Any;
    const redo = T('einv.noSymbol.redo');
    const redoCn = T('einv.noSymbol.redoCreditNote');
    const stale = T('einv.noSymbol.stale');
    const of = (symbolIssues: string[] | undefined, kind = 'original') =>
      reasonWords(
        {
          reason: 'no-symbol',
          reasonText: 'server English words',
          kind,
          symbolIssues,
        },
        T
      );
    t.deepEqual(
      [
        of(['seriesMissing']),
        of(['templateMissing']),
        of(['templateMissing', 'seriesMissing']),
        of(['templateDigit']),
        of(['template', 'seriesLength']),
        of(undefined),
        of(['seriesMissing'], 'adjusting'),
      ],
      [
        [T('einv.noSymbol.series'), redo, stale].join(' '),
        [T('einv.noSymbol.template'), redo, stale].join(' '),
        [T('einv.noSymbol.both'), redo, stale].join(' '),
        [
          T('einv.noSymbol.pair', {
            faults: T('einv.noSymbol.fault.templateDigit'),
          }),
          redo,
          stale,
        ].join(' '),
        [
          T('einv.noSymbol.pair', {
            faults: `${T('einv.noSymbol.fault.template')}; ${T(
              'einv.noSymbol.fault.seriesLength'
            )}`,
          }),
          redo,
          stale,
        ].join(' '),
        [T('einv.reason.no-symbol'), redo, stale].join(' '),
        [T('einv.noSymbol.series'), redoCn, stale].join(' '),
      ],
      `${lang}: no series; no template; neither; a joined digit; two faults; no codes sent; a credit note`
    );
    t.notOk(
      [of(['seriesMissing']), of(['templateDigit'])].some((x) =>
        /server English|\{|einv\./.test(x)
      ),
      `${lang}: no server English, no placeholders, no keys`
    );
    t.equal(
      noSymbolWords({ kind: 'original', symbolIssues: ['seriesMissing'] }, T),
      of(['seriesMissing']),
      `${lang}: reasonWords hands no-symbol to noSymbolWords`
    );
  }
  const en = words('en');
  const keys = Object.keys(en).filter(
    (k) => k.startsWith('einv.noSymbol.') || k === 'einv.reason.no-symbol'
  );
  t.equal(keys.length, 11, 'eleven words (ui r158a)');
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

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
