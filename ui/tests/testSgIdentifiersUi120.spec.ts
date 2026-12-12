import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { sgIdentifierInput, sgWarningWords } from '../src/lib/sgIdentifiers';
import type { SgIdentifiers } from '../src/lib/sgIdentifiers';
import { allNodes, mountedNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * #120 SG5 (words-120 with Product/UX's edits), synthetic data only, the
 * API mocked:
 * 1. The lib: an empty field is sent as null; a warning code in the
 *    session's words (the core's text for a code the page doesn't know).
 * 2. Settings: the card only for a Singapore company.
 * 3. The owner's form: the stored numbers in it, each field's help; a
 *    reason first, nothing sent; the body (empty clears); "Saved." focused;
 *    a stored value's warning at its field, described by it, and no second
 *    notice; the same numbers again; a refusal in words, focused.
 * 4. Anyone but the owner reads the two numbers: no form.
 * 5. Every new word in en, vi and pl ("UEN" is the same in each).
 * The identifiers are the examples ACRA and IRAS print (plan S8, S12).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const pages = path.resolve(__dirname, '../src/pages');
const components = path.resolve(__dirname, '../src/components');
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
async function submit(page: Any, test: string) {
  for (const h of [page.one(test)!.props.onSubmit].flat())
    if (typeof h === 'function')
      await h({ preventDefault() {}, stopPropagation() {} });
  await settle(8);
}
/** Record focus calls (no DOM): ids the page holds, by test name or id. */
function recordFocus() {
  const g = globalThis as Any;
  const saved = g.document;
  const calls: string[] = [];
  const at: { page: Any } = { page: null };
  g.document = {
    ...(saved ?? {}),
    getElementById: (id: string) =>
      at.page &&
      (at.page.one(id) || mountedNodes().some((n) => n.props.id === id))
        ? { focus: () => calls.push(`#${id}`) }
        : null,
  };
  return { calls, at, restore: () => void (g.document = saved) };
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
  } = {}
) {
  const sent: Any[] = [];
  // The page's reads to fail next (a read after a save that fails).
  const ctl = { failReads: 0 };
  let now: SgIdentifiers | null = o.ids === undefined ? SAVED : o.ids;
  const settingsNow = () => ({
    requireSecondApprover: false,
    purchaseOrderApprovalAbove: null,
    timeZone: 'Asia/Singapore',
    timeZoneSource: 'country',
    thisFiscalYearStart: '2026-01-01',
    einvoice: null,
    ...(now ? { sgIdentifiers: now } : {}),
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
    approverActions: async () => ({ actions: [] }),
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
  return {
    sent,
    ctl,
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

test('#120 SG5 2: Settings shows the card for a Singapore company only', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const sg = await settingsPage(server().mocks);
    try {
      t.ok(
        flat(sg.one('sg-ids-card')).startsWith(T('sgIds.title')),
        `${lang}: the card, with its title`
      );
    } finally {
      sg.unmount();
    }
    const other = await settingsPage(server({ ids: null }).mocks);
    try {
      t.notOk(other.one('sg-ids-card'), `${lang}: no sgIdentifiers: no card`);
    } finally {
      other.unmount();
    }
  }
  t.end();
});

test('#120 SG5 3: the owner’s form: the stored numbers, a reason first, the body, the notices and the warning at its field', async (t) => {
  for (const lang of LANGS) {
    const T = tr(lang);
    signIn(lang);
    const s = server({ ids: EMPTY });
    const page = await settingsPage(s.mocks);
    const f = recordFocus();
    f.at.page = page;
    try {
      t.deepEqual(
        [
          page.one('sg-ids-uen')?.props.value,
          page.one('sg-ids-gst')?.props.value,
          flat(page.one('sg-ids-form')).includes(T('sgIds.uenHelp')),
          flat(page.one('sg-ids-form')).includes(T('sgIds.gstHelp')),
          page.one('sg-ids-uen')?.props['aria-describedby'],
          page.one('sg-ids-gst')?.props['aria-describedby'],
        ],
        ['', '', true, true, 'sg-ids-uen-help', 'sg-ids-gst-help'],
        `${lang}: empty fields, each with its help, described by it`
      );
      fill(page.one('sg-ids-uen'), ' 201888888a ');
      fill(page.one('sg-ids-gst'), 'm2-1234567-k');
      await submit(page, 'sg-ids-form');
      t.deepEqual(
        [
          flat(page.one('sg-ids-form')).includes(T('decide.needReason')),
          s.sent.length,
          f.calls.at(-1),
        ],
        [true, 0, '#sg-ids-reason'],
        `${lang}: a reason first, nothing sent, focus on it`
      );
      fill(page.one('sg-ids-reason'), 'Synthetic: from the ACRA record');
      await submit(page, 'sg-ids-form');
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
        [
          flat(page.one('sg-ids-notice')),
          f.calls.at(-1),
          page.one('sg-ids-uen')?.props.value,
          page.one('sg-ids-gst')?.props.value,
          page.byTest('sg-ids-warning').length,
        ],
        [
          T('sgIds.saved').replace('{id}', 'APA-0120'),
          '#sg-ids-notice',
          '201888888A',
          'M21234567K',
          0,
        ],
        `${lang}: "Saved." focused; the fields show what the core stored`
      );

      fill(page.one('sg-ids-uen'), '1234');
      fill(page.one('sg-ids-gst'), '');
      fill(page.one('sg-ids-reason'), 'Synthetic: a typing slip');
      await submit(page, 'sg-ids-form');
      t.deepEqual(
        [
          s.sent.at(-1).sgIdentifiers,
          page.byTest('sg-ids-warning').map(flat),
          page.one('sg-ids-warning')?.props.id,
          page.one('sg-ids-uen')?.props['aria-describedby'],
          page.one('sg-ids-notice'),
        ],
        [
          { uen: '1234', gstRegistrationNumber: null },
          [T('sgIds.warn.SG_UEN_SHAPE')],
          'sg-ids-uen-warning',
          'sg-ids-uen-help sg-ids-uen-warning',
          null,
        ],
        `${lang}: an empty field clears (null); the warning at the UEN, described by it, no second notice`
      );

      t.equal(
        f.calls.at(-1),
        '#sg-ids-uen-warning',
        `${lang}: focus on the new warning`
      );

      // verifier SG5 S3-1: the UEN's warning stays; the GST number changes.
      fill(page.one('sg-ids-gst'), 'M21234567K');
      fill(page.one('sg-ids-reason'), 'Synthetic: the GST letter came');
      await submit(page, 'sg-ids-form');
      t.deepEqual(
        [
          s.sent.at(-1).sgIdentifiers,
          flat(page.one('sg-ids-notice')),
          f.calls.at(-1),
          page.byTest('sg-ids-warning').map(flat),
        ],
        [
          { uen: '1234', gstRegistrationNumber: 'M21234567K' },
          T('sgIds.saved').replace('{id}', 'APA-0120'),
          '#sg-ids-notice',
          [T('sgIds.warn.SG_UEN_SHAPE')],
        ],
        `${lang}: a warning at a field left as it was doesn't hide "Saved." (focused); the warning stays`
      );

      fill(page.one('sg-ids-reason'), 'Synthetic: again');
      await submit(page, 'sg-ids-form');
      t.equal(
        flat(page.one('sg-ids-notice')),
        T('sgIds.unchanged'),
        `${lang}: the same numbers again: nothing changed, said`
      );
    } finally {
      f.restore();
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
  const f = recordFocus();
  f.at.page = page;
  try {
    fill(page.one('sg-ids-reason'), 'Synthetic: a refusal');
    await submit(page, 'sg-ids-form');
    t.deepEqual(
      [
        flat(page.one('sg-ids-error')),
        f.calls.at(-1),
        page.one('sg-ids-notice'),
        page.one('sg-ids-uen')?.props.value,
      ],
      ['VALIDATION_ERROR: server words', '#sg-ids-error', null, '201888888A'],
      'the error, focused; no notice; the field as typed'
    );
  } finally {
    f.restore();
    page.unmount();
  }
  t.end();
});

test('#120 SG5 3c: a focus pending from a save whose read failed is dropped: a later read once the owner moved on, and the next save (verifier SG5 S4)', async (t) => {
  signIn('en');
  const T = tr('en');
  const s = server({ ids: EMPTY });
  const page = await settingsPage(s.mocks);
  const f = recordFocus();
  f.at.page = page;
  const g = globalThis as Any;
  const warned = () => f.calls.filter((c) => c === '#sg-ids-uen-warning').length;
  try {
    // A save whose warning is new; the page's read after it fails.
    g.document.activeElement = 'sg-ids-save';
    fill(page.one('sg-ids-uen'), '1234');
    fill(page.one('sg-ids-reason'), 'Synthetic: a short UEN');
    s.ctl.failReads = 1;
    await submit(page, 'sg-ids-form');
    t.deepEqual(
      [s.sent.length, page.byTest('sg-ids-warning').length, warned()],
      [1, 0, 0],
      'saved; the read failed: no warning shown, focus not moved'
    );
    // The owner moves on: another card's save reads the settings again.
    g.document.activeElement = 'threshold-amount';
    fill(page.one('threshold-amount'), '500');
    fill(page.one('threshold-reason'), 'Synthetic: a threshold');
    await page.click('threshold-set');
    await (page.one('settings-send')?.props.onClick as () => unknown)();
    await settle(8);
    t.deepEqual(
      [s.sent.at(-1)?.purchaseOrderApprovalAbove, page.byTest('sg-ids-warning').length, warned()],
      ['500', 1, 0],
      'the threshold saved and the page read again: the warning shows, focus stays where the owner is'
    );
    // Again: a save whose read fails, then the next save of this card, as it
    // was (nothing changed): its notice has the focus, not the old warning.
    g.document.activeElement = 'sg-ids-save';
    fill(page.one('sg-ids-uen'), '201888888A');
    fill(page.one('sg-ids-reason'), 'Synthetic: the right UEN');
    await submit(page, 'sg-ids-form');
    fill(page.one('sg-ids-uen'), '1234');
    fill(page.one('sg-ids-reason'), 'Synthetic: a short UEN again');
    s.ctl.failReads = 1;
    await submit(page, 'sg-ids-form');
    const before = warned();
    fill(page.one('sg-ids-reason'), 'Synthetic: as it was');
    await submit(page, 'sg-ids-form');
    t.deepEqual(
      [flat(page.one('sg-ids-notice')), f.calls.at(-1), warned() - before],
      [T('sgIds.unchanged'), '#sg-ids-notice', 0],
      'the next save: “Nothing changed”, focused; the old pending focus dropped'
    );
  } finally {
    delete g.document.activeElement;
    f.restore();
    page.unmount();
  }
  t.end();
});

test('#120 SG5 4: anyone but the owner reads the two numbers: no form', async (t) => {
  signIn('en', 'viewer');
  const s = server();
  const card = await mountPage(path.join(components, 'SgIdentifiersCard.vue'), {
    props: {
      settings: { ...SAVED, gstRegistrationNumber: null },
      owner: false,
    },
    mocks: s.mocks,
  });
  await settle(4);
  try {
    t.deepEqual(
      [
        card.byTest('sg-ids-line').map((l: TestNode) =>
          allNodes(l)
            .filter((n) => n.tag === 'dt' || n.tag === 'dd')
            .map(flat)
        ),
        !!card.one('sg-ids-form'),
      ],
      [
        [
          ['UEN', '201888888A'],
          ['GST registration number', 'Not set'],
        ],
        false,
      ],
      'the two lines, each a term and its value (flex items, read apart), an empty one “Not set” (Product/UX S4); no form'
    );
  } finally {
    card.unmount();
  }
  t.end();
});

test('#120 SG5 5: every new word in en, vi and pl; “UEN” is the same in each', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) => k.startsWith('sgIds.'));
  t.equal(keys.length, 11, 'eleven words');
  for (const lang of ['vi', 'pl'] as Lang[]) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k] || (k !== 'sgIds.uen' && m[k] === en[k])),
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
