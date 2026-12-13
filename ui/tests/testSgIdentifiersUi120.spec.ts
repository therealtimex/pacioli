import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  sgIdentifierBlank,
  sgIdentifierInput,
  sgLogWords,
  sgWarningWords,
} from '../src/lib/sgIdentifiers';
import type { SgIdentifiers } from '../src/lib/sgIdentifiers';
import { mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { fillRowReason, openRow, saveRow } from './settingsRowDriver';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * #120 SG5 (words-120 with Product/UX's edits), synthetic data only, the
 * API mocked:
 * 1. The lib: an empty field is sent as null; a warning code in the
 *    session's words (the core's text for a code the page doesn't know).
 * 2. Settings: the pair, for a Singapore company only (task set1, issue
 *    129: the Company group's tax row, where the card was).
 * 3. The owner's row: the stored numbers in it, each field's help; a
 *    reason first, nothing sent; the body (empty clears); "Saved." with the
 *    warning; a stored value's warning at its field, described by it; the
 *    same numbers again; a refusal in words, focused.
 * 4. Anyone but the owner reads the two numbers: no Change.
 * 5. Every new word in en, vi and pl ("UEN" is the same in each).
 * The identifiers are the examples ACRA and IRAS print (plan S8, S12).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];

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
function signIn(lang: Lang, who: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  if (who === 'viewer')
    s.signIn(TOKEN, 'Sample Viewer', 'viewer', null, 'CRED-0002');
  else s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: {
      id: 'sample-sg',
      name: 'Sample Trading Pte. Ltd. (sample)',
      currency: 'SGD',
      timeZone: 'Asia/Singapore',
      timeZoneSource: 'country',
    },
    companyView: {
      companyName: 'Sample Trading Pte. Ltd. (sample)',
      currency: 'SGD',
      country: 'Singapore',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: null,
    },
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const tr = (lang: Lang) => (k: string) => words(lang)[k];
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
const SAVED: SgIdentifiers = {
  uen: '201888888A',
  gstRegistrationNumber: 'M21234567K',
  warnings: [],
};
const EMPTY: SgIdentifiers = {
  uen: null,
  gstRegistrationNumber: null,
  warnings: [],
};
const UEN_WARNING = {
  field: 'uen' as const,
  code: 'SG_UEN_SHAPE' as const,
  text: 'core words',
};

/**
 * The settings routes, with the core's answer: what it stores (uppercased,
 * a GST number without dashes) and warns about (a UEN of "1234").
 */
function server(
  o: {
    ids?: SgIdentifiers | undefined | null;
    refuse?: { status: number; code: string; details: Any } | null;
    actions?: Any[];
  } = {}
) {
  const sent: Any[] = [];
  // The page's reads to fail next (a read after a save that fails).
  const ctl = { failReads: 0 };
  let now: SgIdentifiers | null = o.ids === undefined ? SAVED : o.ids;
  // Task set1: the Company group's profile, its tax code from the pair
  // (a company without one: Vietnam, its MST).
  const companyNow = () => ({
    name: 'Sample Trading Pte. Ltd. (sample)',
    country: now ? 'Singapore' : 'Vietnam',
    countryCode: now ? 'sg' : 'vn',
    currency: now ? 'SGD' : 'VND',
    fiscalYear: { start: '2026-01-01', end: '2026-12-31' },
    chart: null,
    taxCode: now
      ? {
          label: 'UEN',
          value: now.uen,
          gstRegistrationNumber: now.gstRegistrationNumber,
        }
      : { label: 'MST', value: null, household: false },
    contact: { email: null, phone: null, address: null },
    lapses: { address: 0, taxCode: 0, email: 0, name: 0 },
  });
  const settingsNow = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Singapore',
    timeZoneSource: 'country',
    thisFiscalYearStart: '2026-01-01',
    einvoice: null,
    ...(now ? { sgIdentifiers: now } : {}),
    company: companyNow(),
  });
  const api = {
    view: async (_tk: string, route: string) => {
      if (route === 'card-clearing')
        return { methods: [], method: null, clearing: null };
      throw new Error(`no view ${route}`);
    },
    approvalSettings: async () => {
      if (ctl.failReads > 0) {
        ctl.failReads--;
        throw new ApiError(503, 'UNAVAILABLE', 'server words', {});
      }
      return { settings: settingsNow() };
    },
    approverActions: async () => ({ actions: o.actions ?? [] }),
    setApprovalSettings: async (_tk: string, body: Any) => {
      sent.push(body);
      if (o.refuse) {
        const r = o.refuse;
        o.refuse = null;
        throw new ApiError(r.status, r.code, 'server words', r.details);
      }
      // Another card's save (the threshold): recorded, nothing of SG5's.
      if (!body.sgIdentifiers)
        return { settings: settingsNow(), changed: true, actionId: 'APA-0121' };
      const ids = body.sgIdentifiers;
      const store = (v: string | null, gst: boolean) =>
        v === null ? null : (gst ? v.replace(/-/g, '') : v).toUpperCase();
      const next = {
        uen: store(ids.uen, false),
        gstRegistrationNumber: store(ids.gstRegistrationNumber, true),
      };
      const changed =
        next.uen !== now?.uen ||
        next.gstRegistrationNumber !== now?.gstRegistrationNumber;
      now = {
        ...next,
        warnings: next.uen === '1234' ? [UEN_WARNING] : [],
      };
      return {
        settings: settingsNow(),
        changed,
        actionId: changed ? 'APA-0120' : null,
        sgIdentifiersRequest: {
          ...now,
          changed,
          actionId: changed ? 'APA-0120' : null,
          words: 'server words',
        },
      };
    },
  };
  // Where focus was sent (the page's and the row's focusAfter).
  const focus: string[] = [];
  return {
    sent,
    ctl,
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

test('#120 SG5 1: an empty field is sent as null; a warning in the session’s words, the core’s for a code unknown', (t) => {
  t.deepEqual(
    [sgIdentifierInput(' 201888888A '), sgIdentifierInput('  ')],
    ['201888888A', null],
    'trimmed; empty is null (it clears)'
  );
  for (const lang of LANGS) {
    const T = tr(lang);
    t.equal(
      sgWarningWords(UEN_WARNING, T as Any),
      T('sgIds.warn.SG_UEN_SHAPE'),
      `${lang}: SG_UEN_SHAPE in words`
    );
  }
  const unknown = { ...UEN_WARNING, code: 'SG_SOMETHING_NEW' as Any };
  t.equal(
    sgWarningWords(unknown, (k: string) => k),
    'core words',
    'a code the page doesn’t know: the core’s words'
  );
  t.end();
});

/** Task set1 (issue 129): the pair is the Company group's tax row. */
const ROW = 'company-tax';
const rowOf = (page: Any): TestNode | null =>
  page.where('data-row', ROW)[0] ?? null;
const savedOf = (page: Any) => flat(page.where('id', `${ROW}-saved`)[0]);
const errorOf = (page: Any) => flat(page.where('id', `${ROW}-error`)[0]);
async function saveSg(page: Any, reason: string) {
  fillRowReason(page, ROW, reason);
  await saveRow(page, ROW);
  await settle(8);
}

test('#120 SG5 2: Settings shows the pair in the Company group for a Singapore company only (task set1)', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const sg = await settingsPage(server().mocks);
    try {
      t.ok(
        flat(rowOf(sg)).startsWith(T('company.tax.label.sg')),
        `${lang}: the tax row, named UEN and GST registration number`
      );
      await openRow(sg, ROW);
      t.ok(
        sg.one('sg-ids-uen') && sg.one('sg-ids-gst'),
        `${lang}: open, its two fields`
      );
    } finally {
      sg.unmount();
    }
    const other = await settingsPage(server({ ids: null }).mocks);
    try {
      await openRow(other, ROW);
      t.ok(
        flat(rowOf(other)).startsWith(T('company.tax.label.vn')) &&
          !other.one('sg-ids-uen'),
        `${lang}: no sgIdentifiers: the country’s own tax code, no pair`
      );
    } finally {
      other.unmount();
    }
  }
  t.end();
});

test('#120 SG5 3: the owner’s row: the stored numbers, a reason first, the body, the saved words and the warning at its field', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({ ids: EMPTY });
    const page = await settingsPage(s.mocks);
    try {
      await openRow(page, ROW);
      t.deepEqual(
        [
          page.one('sg-ids-uen')?.props.value,
          page.one('sg-ids-gst')?.props.value,
          flat(rowOf(page)).includes(T('sgIds.uenHelp')),
          flat(rowOf(page)).includes(T('sgIds.gstHelp')),
          page.one('sg-ids-uen')?.props['aria-describedby'],
          page.one('sg-ids-gst')?.props['aria-describedby'],
        ],
        ['', '', true, true, 'sg-ids-uen-help', 'sg-ids-gst-help'],
        `${lang}: empty fields, each with its help, described by it`
      );
      fill(page.one('sg-ids-uen'), ' 201888888a ');
      fill(page.one('sg-ids-gst'), 'm2-1234567-k');
      await saveRow(page, ROW);
      t.deepEqual(
        [s.sent.length, s.focus.at(-1)],
        [0, `#${ROW}-reason`],
        `${lang}: a reason first, nothing sent, focus on it`
      );
      await saveSg(page, 'Synthetic: from the ACRA record');
      t.deepEqual(
        s.sent.at(-1),
        {
          sgIdentifiers: {
            uen: '201888888a',
            gstRegistrationNumber: 'm2-1234567-k',
          },
          approverId: 'Sample Owner',
          approverKind: 'human',
          reason: 'Synthetic: from the ACRA record',
        },
        `${lang}: the body (the browser judges nothing)`
      );
      t.deepEqual(
        [savedOf(page), s.focus.at(-1)],
        [T('sgIds.saved').replace('{id}', 'APA-0120'), `#${ROW}-change`],
        `${lang}: saved, said; the row closes, focus back on Change`
      );
      await openRow(page, ROW);
      t.deepEqual(
        [
          page.one('sg-ids-uen')?.props.value,
          page.one('sg-ids-gst')?.props.value,
          page.byTest('sg-ids-warning').length,
        ],
        ['201888888A', 'M21234567K', 0],
        `${lang}: opened again, the fields show what the core stored`
      );

      fill(page.one('sg-ids-uen'), '1234');
      fill(page.one('sg-ids-gst'), '');
      await saveSg(page, 'Synthetic: a typing slip');
      t.deepEqual(
        [
          s.sent.at(-1).sgIdentifiers,
          savedOf(page),
          page.byTest('sg-ids-stored-warning').map(flat),
          page.byTest('sg-ids-stored-warning').map((n) => n.props.class),
        ],
        [
          { uen: '1234', gstRegistrationNumber: null },
          T('sgIds.saved').replace('{id}', 'APA-0120'),
          [T('sgIds.warn.SG_UEN_SHAPE')],
          ['company-warn'],
        ],
        `${lang}: an empty field clears (null); “Saved.” alone, the warning once, under the row in the warning style (task set1, Product/UX S3-3)`
      );
      await openRow(page, ROW);
      t.deepEqual(
        [
          page.byTest('sg-ids-warning').map(flat),
          page.one('sg-ids-warning')?.props.id,
          page.one('sg-ids-uen')?.props['aria-describedby'],
        ],
        [
          [T('sgIds.warn.SG_UEN_SHAPE')],
          'sg-ids-uen-warning',
          'sg-ids-uen-help sg-ids-uen-warning',
        ],
        `${lang}: open, the warning at the UEN, described by it`
      );

      // verifier SG5 S3-1: the UEN's warning stays; the GST number changes.
      fill(page.one('sg-ids-gst'), 'M21234567K');
      await saveSg(page, 'Synthetic: the GST letter came');
      t.deepEqual(
        [s.sent.at(-1).sgIdentifiers, savedOf(page), s.focus.at(-1)],
        [
          { uen: '1234', gstRegistrationNumber: 'M21234567K' },
          T('sgIds.saved').replace('{id}', 'APA-0120'),
          `#${ROW}-change`,
        ],
        `${lang}: a warning at a field left as it was doesn't hide “Saved.” (said once, under the row)`
      );

      await openRow(page, ROW);
      await saveSg(page, 'Synthetic: again');
      t.equal(
        savedOf(page),
        T('sgIds.unchanged'),
        `${lang}: the same numbers again: nothing changed, said`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#120 SG5 3b: a refusal is said in words, focused, and nothing else changes', async (t) => {
  signIn('en');
  const s = server({
    refuse: {
      status: 400,
      code: 'VALIDATION_ERROR',
      details: { field: 'sgIdentifiers.uen' },
    },
  });
  const page = await settingsPage(s.mocks);
  try {
    await openRow(page, ROW);
    await saveSg(page, 'Synthetic: a refusal');
    t.deepEqual(
      [
        errorOf(page),
        s.focus.at(-1),
        savedOf(page),
        page.one('sg-ids-uen')?.props.value,
      ],
      [
        `${tr('en')('settingsRow.notSaved')}VALIDATION_ERROR: server words`,
        `#${ROW}-error`,
        '',
        '201888888A',
      ],
      'the error, focused; the row stays open; nothing saved; the field as typed'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('#120 SG5 3c: the row waits for the page’s read: if it fails, “Saved.” says so; the warning shows on the next read, never focused (verifier S3 on the sweep)', async (t) => {
  signIn('en');
  const T = tr('en');
  const s = server({ ids: EMPTY });
  const page = await settingsPage(s.mocks);
  const warned = () => s.focus.filter((c) => c.includes('warning')).length;
  try {
    // A save whose warning is new; the page's read after it fails.
    await openRow(page, ROW);
    fill(page.one('sg-ids-uen'), '1234');
    s.ctl.failReads = 1;
    await saveSg(page, 'Synthetic: a short UEN');
    const said = `${T('sgIds.saved').replace('{id}', 'APA-0120')} ${T(
      'sgIds.warn.SG_UEN_SHAPE'
    )}`;
    t.deepEqual(
      [
        s.sent.length,
        page.byTest('sg-ids-stored-warning').length,
        savedOf(page),
        warned(),
      ],
      [1, 0, T('company.savedReadFailed').replace('{saved}', said), 0],
      'saved; the read failed: “Saved.” says so, the page shows the old read'
    );
    // Another card's save reads the settings again: the warning shows
    // under the row, and focus stays where that save put it.
    fill(page.one('threshold-amount'), '500');
    fill(page.one('threshold-reason'), 'Synthetic: a threshold');
    await page.click('threshold-set');
    await (page.one('settings-send')?.props.onClick as () => unknown)();
    await settle(8);
    t.deepEqual(
      [
        s.sent.at(-1)?.purchaseOrderApprovalAbove,
        page.byTest('sg-ids-stored-warning').length,
        warned(),
      ],
      ['500', 1, 0],
      'the threshold saved and the page read again: the warning shows, never focused'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('#120 SG5 6: a field of only dashes or spaces: what to type or how to clear, at its field, focused; nothing sent (Product/UX on the sweep)', async (t) => {
  t.deepEqual(
    ['---', '   ', ' - ', '', '201888888A', ' M2-1234567-K '].map(
      sgIdentifierBlank
    ),
    [true, true, true, false, false, false],
    'only dashes or spaces: blank; empty (it clears) and a number: not'
  );
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server();
    const page = await settingsPage(s.mocks);
    const errors = (): string[][] =>
      page
        .byTest('field-error')
        .map((n: TestNode) => [String(n.props.id), flat(n)]);
    try {
      await openRow(page, ROW);
      fill(page.one('sg-ids-uen'), '   ');
      fill(page.one('sg-ids-gst'), '---');
      await saveSg(page, 'Synthetic: dashes');
      t.deepEqual(
        [
          s.sent.length,
          errors(),
          s.focus.at(-1),
          page.one('sg-ids-uen')?.props['aria-invalid'],
          page.one('sg-ids-gst')?.props['aria-describedby'],
          errorOf(page),
        ],
        [
          0,
          [
            ['sg-ids-uen-blank', T('sgIds.blankUen')],
            ['sg-ids-gst-blank', T('sgIds.blankGst')],
          ],
          '#sg-ids-uen',
          true,
          'sg-ids-gst-help sg-ids-gst-blank',
          '',
        ],
        `${lang}: nothing sent; each field says what to type or how to clear, the first focused, described by its words; no row error over them`
      );
      fill(page.one('sg-ids-uen'), '201888888A');
      await saveRow(page, ROW);
      await settle(8);
      t.deepEqual(
        [s.sent.length, errors().map((e) => e[0]), s.focus.at(-1)],
        [0, ['sg-ids-gst-blank'], '#sg-ids-gst'],
        `${lang}: the UEN typed: the GST field is next`
      );
      fill(page.one('sg-ids-gst'), '');
      await saveRow(page, ROW);
      await settle(8);
      t.deepEqual(
        [s.sent.at(-1)?.sgIdentifiers, errors()],
        [{ uen: '201888888A', gstRegistrationNumber: null }, []],
        `${lang}: an empty field clears, as before`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#120 SG5 7: the Settings log names only what changed (Product/UX on the sweep)', async (t) => {
  // The session's t, with its {params}.
  const T = (k: string, p: Record<string, string> = {}) =>
    Object.entries(p).reduce(
      (w, [a, b]) => w.split(`{${a}}`).join(b),
      words('en')[k]
    );
  const action = (before: Any, after: Any) => ({
    id: 'APA-0120',
    action: 'set_sg_identifiers',
    approverId: 'Sample Owner',
    approverKind: 'human',
    reason: 'Synthetic',
    detail: { before, after },
    at: '2026-12-11T10:00:00.000Z',
  });
  t.deepEqual(
    [
      sgLogWords(
        action(
          { uen: '201888888A', gstRegistrationNumber: 'M21234567K' },
          { uen: '201888888A', gstRegistrationNumber: 'M21234567X' }
        ).detail,
        T as Any
      ),
      sgLogWords(
        action(
          { uen: '201888888A', gstRegistrationNumber: null },
          { uen: '201999999B', gstRegistrationNumber: 'M21234567K' }
        ).detail,
        T as Any
      ),
      sgLogWords(
        action(
          { uen: '201888888A', gstRegistrationNumber: null },
          { uen: '201888888A', gstRegistrationNumber: null }
        ).detail,
        T as Any
      ),
    ],
    [
      'GST registration number: M21234567K → M21234567X',
      'UEN: 201888888A → 201999999B; GST registration number: Not set → M21234567K',
      'UEN and GST registration number: no change',
    ],
    'one changed; both, an empty one “Not set”; none'
  );
  for (const lang of LANGS) {
    const L = tr(lang);
    signIn(lang);
    const s = server({
      actions: [
        action(
          { uen: '201888888A', gstRegistrationNumber: null },
          { uen: '201888888A', gstRegistrationNumber: 'M21234567K' }
        ),
      ],
    });
    const page = await settingsPage(s.mocks);
    try {
      t.ok(
        flat(page.one('actions-table')).includes(
          `${L('sgIds.gst')}: ${L('sgIds.notSet')} → M21234567K`
        ),
        `${lang}: the log row in words, not set_sg_identifiers`
      );
      t.notOk(
        flat(page.one('actions-table')).includes('set_sg_identifiers'),
        `${lang}: no raw action name`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#120 SG5 8: a saved value’s warning shows only while the field holds that value; then the field’s own check speaks (Product/UX S3 on sweep-1)', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({
      ids: {
        uen: '12345',
        gstRegistrationNumber: null,
        warnings: [UEN_WARNING],
      },
    });
    const page = await settingsPage(s.mocks);
    const shown = () => [
      page.byTest('sg-ids-warning').length,
      page.one('sg-ids-uen')?.props['aria-describedby'],
    ];
    try {
      await openRow(page, ROW);
      t.deepEqual(
        shown(),
        [1, 'sg-ids-uen-help sg-ids-uen-warning'],
        `${lang}: the saved value, with its warning`
      );
      fill(page.one('sg-ids-uen'), '---');
      await saveSg(page, 'Synthetic: blanking the bad number');
      t.deepEqual(
        [
          ...shown(),
          page.byTest('field-error').map((n: TestNode) => flat(n)),
          s.sent.length,
        ],
        [0, 'sg-ids-uen-help sg-ids-uen-blank', [T('sgIds.blankUen')], 0],
        `${lang}: dashes typed over it: only the field’s own words, nothing sent`
      );
      fill(page.one('sg-ids-uen'), '201888888A');
      await settle(2);
      t.deepEqual(
        shown(),
        [0, 'sg-ids-uen-help'],
        `${lang}: a valid number typed: no old warning`
      );
      fill(page.one('sg-ids-uen'), '12345');
      await settle(2);
      t.deepEqual(
        shown(),
        [1, 'sg-ids-uen-help sg-ids-uen-warning'],
        `${lang}: the saved value typed back: its warning again`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('#120 SG5 3d (task set1, Product/UX S3-3): open, the stored warning is the field’s Alert only; the closed row’s copy hides', (t) => {
  // The renderer here applies no CSS, so the rule is read from the source:
  // SettingsRow marks an open row data-open, and the closed row's copy
  // (class company-warn) is hidden under it.
  const src = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'components', 'CompanyGroup.vue'),
    'utf8'
  );
  t.ok(
    /\.ui-setting\[data-open\]\s+\.company-warn\s*\{\s*display:\s*none;/.test(
      src
    ),
    'the closed row’s warning is hidden while the row is open'
  );
  t.ok(
    /\.company-warn\s*\{[^}]*color:\s*var\(--color-status-warn-fg\)/.test(src),
    'closed, it is in the warning colour (a theme token)'
  );
  t.end();
});

test('#120 SG5 4: anyone but the owner reads the two numbers: no Change (task set1: the Company group’s row)', async (t) => {
  const T = tr('en');
  signIn('en', 'viewer');
  const s = server({ ids: { ...SAVED, gstRegistrationNumber: null } });
  const page = await settingsPage(s.mocks);
  try {
    t.deepEqual(
      [
        flat(page.where('data-row', ROW)[0]).includes(
          T('company.tax.sgValue')
            .replace('{uen}', '201888888A')
            .replace('{gst}', T('company.notSet'))
        ),
        page.where('id', `${ROW}-change`).length,
        !!page.one('sg-ids-uen'),
      ],
      [true, 0, false],
      'the two numbers in the row’s value, an empty one “Not set”; no Change, no fields'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('#120 SG5 5: every new word in en, vi and pl; “UEN” is the same in each', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('sgIds.'));
  t.equal(keys.length, 15, 'fifteen words');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter(
        (k) =>
          !m[k] ||
          (!['sgIds.uen', 'sgIds.log.change'].includes(k) && m[k] === en[k])
      ),
      [],
      `${lang}: every key, translated`
    );
    t.equal(m['sgIds.uen'], 'UEN', `${lang}: UEN as ACRA writes it`);
  }
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
