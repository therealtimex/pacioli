import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import type { BooksCheckPage, BooksCheckView } from '../src/lib/booksCheck';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import { mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

/**
 * Issue 361: rows that another program changed, as the pages say it. The API
 * is mocked, names are made up:
 * 1. The notice: who sees it, for which period, and when it says nothing.
 * 2. The owner's page: never "nothing found" for "not known", the acts.
 * 3. Month end: what is open is named to the server, and a change found
 *    meanwhile stops the closing until it stands on the page.
 * 4. No word in any language promises that the books are safe.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const src = path.resolve(__dirname, '../src');
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
const memory = new Map<string, string>();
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
function signIn(lang: Lang = 'en', who: 'owner' | 'viewer' = 'owner') {
  const s = ses();
  s.signOut();
  s.signIn('synthetic-key', 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, {
    lang,
    company: { id: 'sample', name: 'Sample Co', timeZone: 'UTC' },
    ...(who === 'viewer' ? { role: 'viewer', credential: 'APC-0001' } : {}),
  });
}
const said = (page: Any, id: string): string | null => {
  const n = page.one(id);
  return n ? textOf(n).replace(/\s+/g, ' ').trim() : null;
};
async function press(page: Any, id: string) {
  for (const f of [page.one(id).props.onClick].flat())
    if (typeof f === 'function') await f({ preventDefault() {} });
  await settle(6);
}
async function type(page: Any, id: string, value: string) {
  const { props } = page.one(id);
  for (const k of ['onUpdate:modelValue', 'onInput'])
    for (const f of [props[k]].flat())
      if (typeof f === 'function')
        await f(k === 'onInput' ? { target: { value } } : value);
  await settle(3);
}

const ON: BooksCheckPage = {
  state: 'on',
  since: '2026-01-03T08:00:00.000Z',
  documentsSince: '2026-01-03T08:00:00.000Z',
  acts: [
    {
      what: 'on',
      at: '2026-01-03T08:00:00.000Z',
      by: 'Sample Owner',
      reason: 'from this year',
      documents: 0,
      named: [],
    },
  ],
  running: false,
  checkedAt: '2026-03-10T08:05:00.000Z',
  failedAt: null,
  lastClean: '2026-03-10T08:05:00.000Z',
  foundAt: null,
  count: 0,
  unnamed: false,
  documents: [],
  months: [],
  undated: false,
  other: [],
  end: { since: null, findings: [] },
  interrupted: false,
  seen: 'seen-0',
  needs: '9.8.7',
  lockDate: null,
};
const doc = (
  name: string,
  date: string,
  closed = false
): BooksCheckPage['documents'][number] => ({
  schemaName: 'JournalEntry',
  name,
  date,
  first: date,
  what: ['changed'],
  rows: ['ledger'],
  since: '2026-03-10T08:05:00.000Z',
  closed,
  outOfBalance: null,
  approval: null,
  batch: null,
});
const FOUND: BooksCheckPage = {
  ...ON,
  lastClean: '2026-03-09T08:12:00.000Z',
  foundAt: '2026-03-10T08:05:00.000Z',
  count: 2,
  documents: [doc('JV-1012', '2026-02-02'), doc('JV-1003', '2026-01-20', true)],
  months: ['2026-01', '2026-02'],
  lockDate: '2026-01-31',
  seen: 'seen-2',
};
const NEVER: BooksCheckPage = {
  ...ON,
  state: 'never',
  since: null,
  acts: [],
  checkedAt: null,
  lastClean: null,
};
const off = (at: string): BooksCheckPage => ({
  ...NEVER,
  state: 'off',
  acts: [
    {
      what: 'off',
      at,
      by: 'Sample Owner',
      reason: 'a new Mac',
      documents: 0,
      named: [],
    },
    ...ON.acts,
  ],
});

/* ---------------------------------------------------------- the notice */

async function notice(
  view: BooksCheckView | Error,
  props: Record<string, unknown> = {},
  lang: Lang = 'en',
  who: 'owner' | 'viewer' = 'owner'
) {
  signIn(lang, who);
  const seen: (string | null)[] = [];
  const page: Any = await mountPage(
    path.join(src, 'components/BooksChangedNotice.vue'),
    {
      route: '/',
      props: { ...props, onSeen: (s: string | null) => seen.push(s) },
      mocks: {
        'lib/useApi': {
          api: {
            booksChanged: async () => {
              if (view instanceof Error) throw view;
              return { booksCheck: view };
            },
          },
          token: () => 'synthetic-key',
          handleError: (e: Error) => e.message,
        },
      },
    }
  );
  await settle(6);
  return { page, seen };
}

test('361 notice: how many, their months, and who can act, in three languages', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const { page, seen } = await notice(FOUND, { home: true }, lang);
    const text = said(page, 'books-changed')!;
    t.ok(text.includes('2'), `${lang}: how many: ${text}`);
    t.ok(text.includes(w['booksCheck.who']), `${lang}: who can have done it`);
    t.ok(said(page, 'books-changed-months')!.includes('2026-01, 2026-02'));
    t.ok(page.one('books-changed-open'), `${lang}: the owner: to the page`);
    t.notOk(text.includes(w['booksCheck.notice.askOwner']));
    t.equal(seen[seen.length - 1], 'seen-2', 'what stands there, for closing');
    page.unmount();
    const other = await notice(FOUND, { home: true }, lang, 'viewer');
    t.ok(
      said(other.page, 'books-changed')!.includes(
        w['booksCheck.notice.askOwner']
      ),
      `${lang}: another sign-in: whom to tell`
    );
    t.notOk(other.page.one('books-changed-open'), 'and no way to a refusal');
    other.page.unmount();
  }
});

test('361 notice: a period names only what is dated by its end', async (t) => {
  const months = async (view: BooksCheckView, upTo?: string) => {
    const { page, seen } = await notice(view, { upTo });
    const out = said(page, 'books-changed-months');
    const all = said(page, 'books-changed');
    const there = !!page.one('books-changed');
    page.unmount();
    const many = /^\d+ \w+/.exec(all ?? '')?.[0] ?? null;
    return { out, many, there, seen: seen[seen.length - 1] };
  };
  const jan = await months(FOUND, '2026-01-31');
  t.ok(jan.out!.includes('2026-01') && !jan.out!.includes('2026-02'), jan.out!);
  t.equal(jan.many, '1 document', 'how many of these days');
  t.equal((await months(FOUND, '2026-02-28')).many, '2 documents');
  const long = { ...FOUND, count: 60 };
  t.equal((await months(long, '2026-01-31')).many, null, 'not all are listed');
  t.equal((await months(long, '2026-02-28')).many, '60 documents');
  t.notOk((await months(long, '2025-12-31')).there);
  t.ok((await months({ ...long, undated: true }, '2025-12-31')).there);

  // Another program moved it: both months are concerned, from the first day.
  const moved: BooksCheckView = {
    ...FOUND,
    count: 1,
    documents: [
      { ...doc('JV-1', '2026-03-15'), now: '2026-01-20', first: '2026-01-20' },
    ],
    months: ['2026-01', '2026-03'],
  };
  t.equal((await months(moved, '2026-01-31')).many, '1 document');
  t.notOk((await months(moved, '2026-01-19')).there, 'not before it');
  const undated: BooksCheckView = {
    ...moved,
    documents: [{ ...doc('JV-1', '2026-03-15'), now: '', first: '' }],
    months: ['2026-03'],
    undated: true,
  };
  const early = await months(undated, '2019-12-31');
  t.deepEqual([early.many, early.out], ['1 document', null], 'every period');
  const last = await months(FOUND, '2025-12-31');
  t.deepEqual(
    last,
    { out: null, many: null, there: false, seen: null },
    'last year: none'
  );
  const gone = { ...FOUND, count: 0, months: [], documents: [] };
  t.ok(
    (await months({ ...gone, other: ['recordGone'] }, '2025-12-31')).there,
    'the record itself taken out: every period may be affected'
  );
  t.notOk((await months(gone, '2026-01-31')).there, 'nothing open: nothing');
  t.notOk((await months(new ApiError(500, 'X', 'x') as Any)).there, 'no read');
});

test('361 notice: rows without a document, and the list for whoever may only look', async (t) => {
  const view: BooksCheckView = {
    ...FOUND,
    count: 4,
    unnamed: true,
    undated: true,
    documents: [
      { ...doc('JV-1', '2026-03-15'), now: '2026-01-20', first: '2026-01-20' },
      { ...doc('JV-2', '2026-03-14'), now: '', first: '' },
      { ...doc('JV-3', '2026-03-13'), what: ['missing'] },
      { ...doc('', '2026-01-12'), schemaName: null, name: null },
    ],
  };
  for (const lang of LANGS) {
    const w = words(lang);
    const { page } = await notice(view, { home: true }, lang, 'viewer');
    const text = said(page, 'books-changed')!;
    const any = (w['booksCheck.foundAny.few'] ?? w['booksCheck.foundAny.other'])
      .split('{count}')
      .pop()!;
    t.ok(text.includes(`4${any}`), `${lang}: findings, not documents: ${text}`);
    t.ok(text.includes(w['booksCheck.undated']));
    const list = said(page, 'books-changed-list')!;
    const [between, end] = w['booksCheck.dateNow']
      .replace('{was}', '')
      .split('{now}');
    t.ok(list.includes(between) && list.includes(end), `${lang}: ${list}`);
    t.ok(list.includes(between + w['booksCheck.withoutDate']), 'no date now');
    for (const n of ['JV-1', 'JV-2', 'JV-3', w['booksCheck.unnamed']])
      t.ok(list.includes(n), n);
    t.ok(list.includes(w['booksCheck.what.missing']), 'what was found');
    const more = w['booksCheck.first50']
      .replace('{count}', '60')
      .replace('{shown}', '4');
    t.notOk(list.includes(more));
    page.unmount();
    const long = await notice({ ...view, count: 60 }, {}, lang, 'viewer');
    t.ok(said(long.page, 'books-changed-list')!.includes(more), 'not all');
    long.page.unmount();
    const owner = await notice(view, { home: true }, lang);
    t.notOk(owner.page.one('books-changed-list'), 'the owner has the page');
    owner.page.unmount();
  }
});

test('361 notice: on every return and statement', async (t) => {
  // Where the page has a period, `up-to` says until when.
  const WITH = `BalanceSheet CashFlow ChangesInEquity CitQuarters CitReturn
    ContractorReturn CooperativeRevenueTax Form1065 Form1099 Form1120
    Form1120S GstF5Return GstRegister Household PayrollTaxes PitReturn ProfitAndLoss
    RevenueTax ScheduleC StatutoryForms TrialBalance Vat VatReturn`.split(
    /\s+/
  );
  for (const p of WITH) {
    const text = fs.readFileSync(path.join(src, `pages/${p}.vue`), 'utf8');
    t.match(text, /<BooksChangedNotice\s[^>]*:up-to="/, p);
  }
  const all = fs.readFileSync(path.join(src, 'pages/PurchaseVat.vue'), 'utf8');
  t.match(all, /<BooksChangedNotice \/>/, 'every open invoice, of any day');
});

test('361 notice: that the record was turned off stands on Home only', async (t) => {
  const recent = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const { page } = await notice(off(recent), { home: true });
  const text = said(page, 'books-record-off')!;
  t.ok(text.includes('Sample Owner') && text.includes('a new Mac'), text);
  page.unmount();
  const elsewhere = await notice(off(recent), { upTo: '2099-12-31' });
  t.notOk(elsewhere.page.one('books-record-off'));
  elsewhere.page.unmount();
  const old = await notice(off('2020-01-01T00:00:00.000Z'), { home: true });
  t.ok(old.page.one('books-record-off'), 'and it doesn’t go with the time');
  old.page.unmount();
  const never = await notice(NEVER, { home: true });
  t.notOk(never.page.one('books-record-off'), 'never on: nothing to say');
  never.page.unmount();
});

test('361 notice: a check that didn’t get to its end stands on Home only', async (t) => {
  const view = { ...ON, failedAt: '2026-03-11T08:05:00.000Z' };
  const { page } = await notice(view, { home: true });
  t.match(said(page, 'books-check-not-ended')!, /isn’t the same as nothing/);
  page.unmount();
  for (const [v, props] of [
    [view, { upTo: '2099-12-31' }],
    [ON, { home: true }],
  ] as const) {
    const other = await notice(v, props);
    t.notOk(other.page.one('books-check-not-ended'));
    other.page.unmount();
  }
});

/* ------------------------------------------------------ the owner's page */

async function panel(
  views: BooksCheckPage[],
  act: (...a: Any[]) => Any = () => undefined,
  lang: Lang = 'en'
) {
  signIn(lang);
  const calls: Any[][] = [];
  const focus: string[] = [];
  let reads = 0;
  const page: Any = await mountPage(
    path.join(src, 'components/BooksCheckPanel.vue'),
    {
      route: '/settings/changes-outside',
      mocks: {
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: async (sel: string) => {
            focus.push(sel);
            return true;
          },
        },
        'lib/useApi': {
          api: {
            booksCheck: async () => ({
              booksCheck: views[Math.min(reads++, views.length - 1)],
            }),
            runBooksCheck: async () => {
              calls.push(['run']);
              return { booksCheck: views[0] };
            },
            booksCheckAct: async (_t: string, ...a: Any[]) => {
              calls.push(a);
              const out = await act(...a);
              if (out instanceof Error) throw out;
              return { booksCheck: out };
            },
          },
          token: () => 'synthetic-key',
          handleError: (e: Error) => `unworded: ${e.message}`,
        },
      },
    }
  );
  await settle(6);
  return { page, calls, focus };
}

test('361 page: "not known" is never said as "nothing found"', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const clean = w['booksCheck.clean']
      .split('{since}')
      .sort((a, b) => b.length - a.length)[0];
    const result = async (v: BooksCheckPage) => {
      const { page } = await panel([v], undefined, lang);
      const text = said(page, 'books-check-result')!;
      page.unmount();
      return text;
    };
    const good = await result(ON);
    t.ok(good.includes(clean), `${lang}: ${good}`);
    t.ok(good.includes(w['booksCheck.notReturnAll']), 'with what it isn’t');
    const every = w['booksCheck.undated'];
    t.notOk((await result(FOUND)).includes(every));
    t.ok((await result({ ...FOUND, undated: true })).includes(every));
    for (const [what, v] of Object.entries({
      never: NEVER,
      off: off('2026-03-20T09:30:00.000Z'),
      failed: { ...ON, failedAt: '2026-03-11T08:05:00.000Z' },
      notYet: { ...ON, checkedAt: null, lastClean: null },
      found: FOUND,
      recordOnly: { ...ON, other: ['recordGone'] } as BooksCheckPage,
    }))
      t.notOk((await result(v)).includes(clean), `${lang}: ${what}`);
  }
});

test('361 page: turning on says what it does before it is confirmed', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const { page, calls, focus } = await panel([NEVER], () => ON, lang);
    await press(page, 'books-check-turn-on');
    const does = said(page, 'books-check-does')!;
    for (const x of [
      w['booksCheck.does.version'].replace('{version}', '9.8.7'),
      w['booksCheck.does.copy'],
      w['booksCheck.does.from'],
    ])
      t.ok(does.includes(x), `${lang}: ${x}`);
    await press(page, 'books-check-send');
    t.equal(calls.length, 0, 'not without a reason');
    t.deepEqual(focus, ['#books-check-reason']);
    await type(page, 'books-check-reason', 'from this year');
    await press(page, 'books-check-send');
    t.equal(calls[0][0], 'on');
    t.equal(calls[0][1].reason, 'from this year');
    t.notOk('seen' in calls[0][1], 'there is nothing to accept');
    t.equal(said(page, 'books-check-done'), w['booksCheck.done.on']);
    t.ok(page.one('books-check-turn-off'), 'and it is on');
    page.unmount();
  }
});

test('361 page: a record without the documents says so, and offers them', async (t) => {
  const OLDER: BooksCheckPage = { ...ON, documentsSince: null };
  for (const lang of LANGS) {
    const w = words(lang);
    const more = { more: 500e6, free: 700e6 };
    const { page, calls } = await panel(
      [{ ...OLDER, space: more }],
      () => ON,
      lang
    );
    const result = said(page, 'books-check-result')!;
    t.ok(result.includes(w['booksCheck.notReturn']), `${lang}: as before`);
    t.notOk(page.one('books-check-clean-documents'), 'not said of them');
    const offer = said(page, 'books-check-offer')!;
    for (const k of ['booksCheck.documents.text', 'booksCheck.does.copy'])
      t.ok(offer.includes(w[k]), `${lang}: ${k}`);
    await press(page, 'books-check-add-documents');
    const does = said(page, 'books-check-does')!;
    for (const x of [
      w['booksCheck.does.version'].replace('{version}', '9.8.7'),
      w['booksCheck.does.copy'],
      w['booksCheck.does.documents'],
      w['booksCheck.does.space'].split('{')[0],
    ])
      t.ok(does.includes(x), `${lang}: ${x}`);
    for (const k of ['offOpen', 'documentsOpen'])
      t.notOk(
        does.includes(w[`booksCheck.does.${k}`]),
        `nothing is open: ${k}`
      );
    await type(page, 'books-check-reason', 'for the return');
    await press(page, 'books-check-send');
    t.equal(calls[0][0], 'documents');
    t.notOk('seen' in calls[0][1], 'it accepts nothing');
    t.equal(said(page, 'books-check-done'), w['booksCheck.done.documents']);
    t.notOk(page.one('books-check-offer'), 'once');
    t.ok(
      said(page, 'books-check-clean-documents')!.includes(
        w['booksCheck.cleanDocuments'].split('{since}')[0]
      )
    );
    page.unmount();
  }
  const w = words('en');
  const open = await panel([{ ...FOUND, documentsSince: null }]);
  await press(open.page, 'books-check-add-documents');
  const does = said(open.page, 'books-check-does')!;
  for (const k of ['offOpen', 'documentsOpen'])
    t.ok(does.includes(w[`booksCheck.does.${k}`]), k);
  t.notOk(does.includes(w['booksCheck.does.space'].split('{')[0]), 'room');
  open.page.unmount();
  for (const [what, v] of Object.entries({
    'has them': ON,
    never: NEVER,
    off: off('2026-03-20T09:30:00.000Z'),
    'the record is gone': { ...OLDER, other: ['recordGone'] },
    'a copy that is only read': { ...OLDER, readOnlyCopy: true },
  } as Record<string, BooksCheckPage>)) {
    const { page } = await panel([v]);
    t.notOk(page.one('books-check-offer'), what);
    page.unmount();
  }
});

test('361 page: a document and its ledger rows that may differ', async (t) => {
  type Rows = BooksCheckPage['documents'][number]['rows'];
  const cases: [Rows, string, boolean][] = [
    [['ledger'], 'SalesInvoice', true],
    [['document'], 'SalesInvoice', true],
    [['lines', 'stock'], 'Shipment', true],
    [['tax', 'ledger'], 'SalesInvoice', false],
    [['document', 'lines', 'ledger'], 'JournalEntry', false],
    [['lines', 'stock'], 'StockMovement', false],
    [['stock'], 'StockMovement', true],
  ];
  const w = words('en');
  const paid = w['booksCheck.rows.pays'];
  for (const [rows, schemaName, differ] of cases) {
    const one = { ...doc('X-1', '2026-02-02'), rows, schemaName };
    const found = { ...FOUND, documents: [one] };
    const { page } = await panel([found]);
    t.equal(
      said(page, 'books-check-differ'),
      differ ? w['booksCheck.differ'] : null,
      `${schemaName}: ${rows.join()}`
    );
    t.notOk(said(page, 'books-check-documents')!.includes(paid));
    page.unmount();
    const older = await panel([{ ...found, documentsSince: null }]);
    t.notOk(older.page.one('books-check-differ'), 'not known then');
    older.page.unmount();
  }
  for (const more of [{ what: ['backAgain'] }, { schemaName: null }]) {
    const one = { ...doc('X-1', '2026-02-02'), ...more } as Any;
    const { page } = await panel([{ ...FOUND, documents: [one] }]);
    t.notOk(page.one('books-check-differ'), JSON.stringify(more));
    page.unmount();
  }
  const payment = {
    ...doc('PAY-1', '2026-02-02'),
    rows: ['lines'] as Rows,
    schemaName: 'Payment',
  };
  const { page } = await panel([{ ...FOUND, documents: [payment] }]);
  t.ok(said(page, 'books-check-documents')!.includes(`(${paid})`), paid);
  page.unmount();
});

test('361 page: before "Turn on", also in Settings: stop and copy first', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const { page } = await panel([NEVER], undefined, lang);
    t.equal(said(page, 'books-check-beforehand'), w['booksCheck.does.copy']);
    page.unmount();
  }
  const { page } = await panel([ON]);
  t.notOk(page.one('books-check-beforehand'), 'not once it is on');
  page.unmount();

  const w = words('en');
  const { SETTINGS_VIEW } = await import('../gallery/sample/settingsView');
  for (const [what, answer, said1] of [
    ['never on', NEVER, 'settingsOff'],
    ['off', off('2026-03-20T09:30:00.000Z'), 'settingsOff'],
    ['on', ON, 'settingsValue'],
    ['can’t be read', null, 'settingsValue'],
  ] as const) {
    signIn();
    const settings: Any = await mountPage(
      path.join(src, 'components/CompanySettings.vue'),
      {
        route: '/settings',
        mocks: {
          'lib/useApi': {
            api: {
              view: async (_: string, route: string) => {
                if (route === 'settings')
                  return { settingsView: SETTINGS_VIEW };
                throw new Error(`no view ${route}`);
              },
              approvalSettings: async () => ({
                settings: { timeZone: 'UTC', timeZoneSource: 'set' },
              }),
              approverActions: async () => ({ count: 0, actions: [] }),
              credentials: async () => ({ credentials: [] }),
              booksChanged: async () => {
                if (!answer) throw new Error('unreachable');
                return { booksCheck: answer };
              },
            },
            token: () => 'synthetic-key',
            handleError: (e: Error) => e.message,
          },
        },
      }
    );
    await settle(8);
    const [row] = settings.where('data-row', 'books-check');
    t.ok(row && textOf(row).includes(w[`booksCheck.${said1}`]), what);
    if (said1 === 'settingsValue')
      t.notOk(row && textOf(row).includes(w['booksCheck.settingsOff']), what);
    settings.unmount();
  }
});

test('361 page: accepting names the documents, and not what was found meanwhile', async (t) => {
  const more: BooksCheckPage = {
    ...FOUND,
    count: 3,
    documents: [doc('JV-1020', '2026-03-01'), ...FOUND.documents],
    seen: 'seen-3',
  };
  let answer: Any = new ApiError(409, 'CONFLICT', 'found more', {
    reason: 'FOUND_MORE',
  });
  const { page, calls } = await panel([FOUND, more], () => answer);
  const w = words('en');
  t.ok(said(page, 'books-check-documents')!.includes('JV-1012'));
  t.ok(said(page, 'books-check-todo')!.includes(w['booksCheck.noRepair']));
  await press(page, 'books-check-again');
  let does = said(page, 'books-check-does')!;
  t.ok(does.includes('JV-1012, JV-1003'), does);
  t.ok(does.includes('2026-01') && !does.includes('2026-02'), 'closed months');
  await type(page, 'books-check-reason', 'explained');
  await press(page, 'books-check-send');
  t.equal(calls[0][1].seen, 'seen-2', 'what stood there');
  t.equal(said(page, 'books-check-refused'), w['booksCheck.refused.more']);
  t.ok(said(page, 'books-check-documents')!.includes('JV-1020'), 'the new one');
  t.notOk(page.one('books-check-done'));
  answer = ON;
  await press(page, 'books-check-again');
  does = said(page, 'books-check-does')!;
  t.ok(does.includes('JV-1020'), 'named too, now');
  await type(page, 'books-check-reason', 'explained');
  await press(page, 'books-check-send');
  t.equal(calls[1][1].seen, 'seen-3');
  t.equal(said(page, 'books-check-done'), w['booksCheck.done.again']);
  t.notOk(page.one('books-check-refused'), 'the refusal went');
  t.notOk(page.one('books-check-documents'));
  page.unmount();
});

test('361 page: turning off says that open changes stay open; other refusals stand in the dialog', async (t) => {
  const { page, calls } = await panel([FOUND], () => new Error('no'));
  const w = words('en');
  await press(page, 'books-check-turn-off');
  const does = said(page, 'books-check-does')!;
  t.ok(does.includes(w['booksCheck.does.offOpen']), does);
  t.ok(does.includes(w['booksCheck.does.offHome']));
  await type(page, 'books-check-reason', 'a new Mac');
  await press(page, 'books-check-send');
  t.equal(calls[0][0], 'off');
  t.equal(said(page, 'books-check-error'), 'unworded: no');
  t.notOk(page.one('books-check-done'));
  page.unmount();
});

test('361 page: turning on again accepts what was open only as it was shown', async (t) => {
  const w = words('en');
  const at = '2026-03-20T09:30:00.000Z';
  const view: BooksCheckPage = {
    ...FOUND,
    ...{ state: 'off', since: null, checkedAt: null },
    count: 2,
    unnamed: true,
    documents: [
      {
        ...doc('JV-1', '2026-02-15', true),
        now: '2026-01-20',
        first: '2026-01-20',
        without: '2026-03-09T08:12:00.000Z',
      },
      { ...doc('', '2026-02-12'), schemaName: null, name: null },
    ],
    acts: [
      { ...off(at).acts[0], documents: 2, named: FOUND.documents },
      { ...ON.acts[0], what: 'again', documents: 0 },
      ...ON.acts,
    ],
  };
  const { page, calls } = await panel([view], () => ON);
  t.match(said(page, 'books-check-result')!, /^2 findings: rows were changed/);
  const list = said(page, 'books-check-documents')!;
  const before = w['booksCheck.without'].split('{at}')[0];
  t.equal(list.split(before).length, 2, 'the check that didn’t find it');
  const acts = said(page, 'books-check-acts')!;
  t.ok(acts.includes('JV-1012') && acts.includes('JV-1003'), 'by name');
  t.ok(acts.includes(w['booksCheck.acts.againElse']), 'not “accepted: 0”');
  await press(page, 'books-check-turn-on');
  const does = said(page, 'books-check-does')!;
  t.ok(does.includes(w['booksCheck.does.gap'].split('{at}')[1]), does);
  t.ok(does.includes('The 2 findings stay'), 'and what it accepts');
  t.ok(
    does.includes(w['booksCheck.does.closed'].replace('{months}', '2026-01')),
    'the closed month that it was moved into'
  );
  await type(page, 'books-check-reason', 'explained');
  await press(page, 'books-check-send');
  t.deepEqual([calls[0][0], calls[0][1].seen], ['on', 'seen-2']);
  page.unmount();
});

test('361 page: an act that compares first says so meanwhile', async (t) => {
  const w = words('en');
  for (const [press1, what] of [
    ['books-check-turn-off', true],
    ['books-check-turn-on', false],
  ] as const) {
    let ends: (v: BooksCheckPage) => void = () => undefined;
    const { page } = await panel(
      [what ? ON : NEVER],
      () => new Promise((done) => (ends = done))
    );
    await press(page, press1);
    await type(page, 'books-check-reason', 'a new Mac');
    t.notOk(page.one('books-check-comparing'));
    const sent = press(page, 'books-check-send');
    await settle(4);
    t.equal(
      said(page, 'books-check-comparing'),
      what ? w['booksCheck.comparing'] : null,
      press1
    );
    ends(ON);
    await sent;
    t.notOk(page.one('books-check-comparing'), 'gone with its end');
    page.unmount();
  }
});

/* ------------------------------------------------------------ Month end */

test('361 Month end: what is open is named; what was found meanwhile stops it once', async (t) => {
  signIn('en');
  const sent: Any[] = [];
  const comparing: (string | null)[] = [];
  let view: BooksCheckView = { ...ON };
  const w = words('en');
  const page: Any = await mountPage(path.join(src, 'pages/MonthEnd.vue'), {
    route: '/month-end?from=2026-02-01&to=2026-02-28',
    mocks: {
      'lib/build': { checkBuild: async () => undefined },
      'lib/useApi': {
        api: {
          booksChanged: async () => ({ booksCheck: view }),
          view: async () => ({
            periodClose: {
              fromDate: '2026-02-01',
              toDate: '2026-02-28',
              currency: 'USD',
              ready: true,
              drafts: { count: 0, documents: [] },
              openApprovals: { count: 0, approvals: [], batches: [] },
              unreconciledBankLines: { count: 0, lines: [] },
              trialBalance: { balanced: true, totals: {} },
              lock: {
                lockDate: '2026-01-31',
                lastChange: null,
                periodLocked: false,
              },
              yearEnd: null,
            },
          }),
          periodLock: async () => ({
            periodLock: {
              lockDate: '2026-01-31',
              lastChange: null,
              history: [
                {
                  auditRecord: 'A-1',
                  action: 'lock',
                  before: null,
                  after: '2026-01-31',
                  approverId: 'Sample Owner',
                  approverKind: 'human',
                  reason: 'January',
                  at: '2026-02-02T08:00:00.000Z',
                  changedOutside: {
                    count: 4,
                    unnamed: false,
                    documents: FOUND.documents,
                    months: ['2026-01'],
                    other: [],
                  },
                },
                ...[
                  { count: 1000, atLeast: true },
                  { count: 0, other: ['recordGone'] },
                ].map((over, i) => ({
                  auditRecord: `A-${i + 2}`,
                  action: 'lock',
                  before: null,
                  after: '2026-01-31',
                  approverId: 'Sample Owner',
                  approverKind: 'human',
                  reason: 'again',
                  at: `2026-02-0${i + 3}T08:00:00.000Z`,
                  changedOutside: {
                    ...{ unnamed: false, documents: [], months: [] },
                    ...{ other: [], ...over },
                  },
                })),
              ],
            },
          }),
          setPeriodLock: async (_t: string, body: Any) => {
            sent.push(body);
            await settle(3);
            comparing.push(said(page, 'close-comparing'));
            if (view.count === 0) {
              view = { ...FOUND };
              throw new ApiError(409, 'CONFLICT', 'changed', {
                reason: 'BOOKS_CHANGED',
              });
            }
            return { changed: true, action: 'lock', after: '2026-02-28' };
          },
        },
        token: () => 'synthetic-key',
        handleError: (e: Error) => `unworded: ${e.message}`,
      },
    },
  });
  await settle(8);
  const over: string[] = page
    .byTest('lock-changed-outside')
    .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim())
    .sort((a: string, b: string) => a.length - b.length);
  t.deepEqual(
    over.slice(0, 2),
    [
      w['booksCheck.close.wasMany'].replace('{count}', '1,000'),
      w['booksCheck.close.wasElse'],
    ],
    'the history: what was open at that closing'
  );
  t.ok(over[2].startsWith(w['booksCheck.close.was'].replace('{count}', '4')));
  t.ok(over[2].includes('JV-1012') && over[2].includes('JV-1003'), 'by name');
  t.ok(over[2].includes(w['booksCheck.what.changed']), 'and what was found');
  t.notOk(page.one('books-changed'), 'nothing open');
  const close = async () => {
    await type(page, 'close-reason', 'February');
    await press(page, 'close-send-ask');
    await press(page, 'close-send');
    await settle(8);
  };
  await close();
  t.notOk('booksSeen' in sent[0], 'nothing was shown');
  t.equal(said(page, 'close-books-refused'), w['booksCheck.close.refused']);
  t.ok(
    said(page, 'books-changed')!.includes(w['booksCheck.close.kept']),
    'it stands on the page now'
  );
  t.notOk(page.one('close-notice'), 'not closed');
  await close();
  t.equal(sent[1]?.booksSeen, 'seen-2', 'then as shown');
  t.notOk(page.one('close-books-refused'));
  t.ok(page.one('close-notice'), 'closed: the owner decides');
  t.deepEqual(comparing, Array(2).fill(w['booksCheck.comparing']));
  page.unmount();
});

/* ------------------------------------------------------------ the words */

/* ------------------------- the file isn't the one Pacioli wrote last */

const LACKS = {
  kind: 'lastMissing' as const,
  from: '2026-01-03T16:40:00.000Z',
  until: '2026-03-09T17:25:00.000Z',
  seen: '2026-03-10T08:05:00.000Z',
};
const ended = (
  of: BooksCheckPage,
  ...findings: BooksCheckPage['end']['findings']
): BooksCheckPage => ({
  ...of,
  other: [...of.other, ...findings.map((f) => f.kind)],
  end: { since: '2026-01-05T07:30:00.000Z', findings },
  seen: 'seen-end',
});
/** The words between the places, as they stand on the page. */
const parts = (text: string) => text.split(/\{\w+\}/);

test('361 end: the notice says it for every period, with both times', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    for (const who of ['owner', 'viewer'] as const) {
      const { page, seen } = await notice(
        ended(ON, LACKS),
        { upTo: '2019-12-31' },
        lang,
        who
      );
      const text = said(page, 'books-changed')!;
      t.ok(text.includes(w['booksCheck.foundEnd']), `${lang}, ${who}: ${text}`);
      for (const x of parts(w['booksCheck.end.lastMissing']))
        t.ok(text.includes(x), x);
      t.equal(text.split('2026').length - 1, 2, 'the year of both times');
      t.notOk(text.includes(w['booksCheck.who']), 'not that rows were changed');
      t.notOk(text.includes(w['booksCheck.foundElse']));
      t.equal(seen[seen.length - 1], 'seen-end', 'for closing');
      page.unmount();
    }
    const both = await notice(ended(FOUND, LACKS), { home: true }, lang);
    const text = said(both.page, 'books-changed')!;
    t.ok(text.includes(w['booksCheck.who']), `${lang}: changed rows as well`);
    t.ok(text.includes(parts(w['booksCheck.end.lastMissing'])[0]));
    both.page.unmount();
  }
});

test('361 end: the page has its eight steps, and accepting comes last', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const read = async (v: BooksCheckPage) => {
      const { page } = await panel([v], undefined, lang);
      const out = {
        result: said(page, 'books-check-result')!,
        older: said(page, 'books-check-older'),
        todo: said(page, 'books-check-todo'),
        again: !!page.one('books-check-again'),
        accept: !!page.one('books-check-accept'),
      };
      page.unmount();
      return out;
    };
    const lacks = await read(ended(ON, LACKS));
    t.ok(lacks.result.includes(w['booksCheck.foundEnd']), lang);
    for (let n = 1; n <= 8; n++) {
      t.ok(lacks.older!.includes(w[`booksCheck.older.${n}.head`]), `${n}`);
      t.ok(lacks.older!.includes(w[`booksCheck.older.${n}.text`]), `${n}`);
    }
    t.notOk(lacks.older!.includes(w['booksCheck.older.changed']));
    t.notOk(lacks.older!.includes(w['booksCheck.older.last']));
    t.deepEqual([lacks.todo, lacks.again, lacks.accept], [null, true, false]);

    const other = await read(ended(ON, { ...LACKS, kind: 'otherWay' }));
    t.ok(other.older!.includes(w['booksCheck.older.changed']), 'or changed');
    t.ok(other.todo!.includes(w['booksCheck.todo.1']), 'those steps are there');

    const never = await read(
      ended(NEVER, { ...LACKS, kind: 'beforeRecord', from: null })
    );
    t.ok(never.older!.includes(w['booksCheck.older.last']), 'an older Pacioli');
    t.deepEqual([never.again, never.accept], [false, true], 'a way out');

    const copy = await read({ ...ended(ON, LACKS), readOnlyCopy: true });
    t.deepEqual([copy.again, copy.accept], [false, true], 'nor in a copy');
    const rows = await read({ ...FOUND, readOnlyCopy: true });
    t.deepEqual([rows.again, rows.accept], [true, false], 'rows by the record');

    const note = await read(
      ended(ON, { ...LACKS, kind: 'noteUnreadable', from: null, until: null })
    );
    t.ok(note.result.includes(w['booksCheck.end.noteUnreadable']));
    t.deepEqual([note.older, note.todo, note.again], [null, null, true]);

    const back = await read(
      ended(ON, { ...LACKS, back: '2026-03-11T08:00:00.000Z' })
    );
    for (const x of parts(w['booksCheck.end.back']))
      t.ok(back.result.includes(x), `is back: ${x}`);
    t.notOk(
      back.result.includes(parts(w['booksCheck.end.lastMissing'])[0]),
      'then nothing of that is lacking'
    );
    t.deepEqual([back.older, back.again], [null, true], 'no steps, one act');

    const both = await read(ended(FOUND, LACKS));
    t.ok(both.older && both.todo, 'both lists of steps');
    const since = await read(ended(ON));
    t.ok(
      since.result.includes(parts(w['booksCheck.end.since'])[1]),
      'since when it is known'
    );
  }
});

test('361 end: what stops with it is said before each act that accepts', async (t) => {
  const OFF = off('2026-03-20T09:30:00.000Z');
  const acts = [
    ['again', ended(ON, LACKS), true],
    ['again', ended(FOUND, LACKS), true],
    ['again', FOUND, false],
    ['accept', ended(OFF, LACKS), true],
    ['turn-on', ended(OFF, LACKS), true],
    ['turn-on', OFF, false],
    ['turn-off', ended(ON, LACKS), false],
  ] as const;
  const { page: both } = await panel([
    { ...ended(FOUND, LACKS), state: 'off' as const },
  ]);
  await press(both, 'books-check-accept');
  t.notOk(
    said(both, 'books-check-does')!.includes('JV-'),
    'changed rows aren’t accepted with the file'
  );
  both.unmount();
  for (const lang of LANGS)
    for (const [act, view, isSaid] of acts) {
      const { page } = await panel([view], undefined, lang);
      await press(page, `books-check-${act}`);
      t.equal(
        said(page, 'books-check-does')!.includes(
          words(lang)['booksCheck.does.endOpen']
        ),
        isSaid,
        `${lang}, ${act}`
      );
      page.unmount();
    }
});

test('361 end: accepted while the record is off', async (t) => {
  const w = words('en');
  const view = ended(off('2026-03-20T09:30:00.000Z'), LACKS);
  const { page, calls } = await panel([view], () => NEVER);
  await press(page, 'books-check-accept');
  t.ok(
    said(page, 'books-check-does')!.includes(w['booksCheck.does.againElse'])
  );
  await type(page, 'books-check-reason', 'all is entered');
  await press(page, 'books-check-send');
  t.deepEqual([calls[0][0], calls[0][1].seen], ['accept', 'seen-end']);
  t.ok(said(page, 'books-check-done')!.includes(w['booksCheck.done.accept']));
  page.unmount();
});

test('361 words: none promises that the books are safe', (t) => {
  const never: Record<string, RegExp> = {
    en: /protect|secur|tamper|guarantee|\bsafe|proof/i,
    vi: /bảo vệ|bảo mật|an toàn|chống giả|đảm bảo|bảo đảm/i,
    pl: /chroni|zabezpiecz|bezpiecz|gwarant|nienarusz/i,
  };
  for (const lang of LANGS) {
    const mine = Object.entries(words(lang)).filter(([k]) =>
      k.startsWith('booksCheck.')
    );
    t.ok(mine.length > 60, `${lang}: ${mine.length} words read`);
    t.deepEqual(
      mine.filter(([, v]) => never[lang].test(v)).map(([k]) => k),
      [],
      lang
    );
  }
  const root = path.resolve(__dirname, '../..');
  const at = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
  const tool = at('agent-tools/tools/booksCheck.ts');
  t.deepEqual(
    tool.match(/protect|secur|tamper-?proof|guarantee|\bsafe/i),
    null,
    'nor the agent’s tool'
  );
  t.end();
});

test('cleanup', (t) => {
  takeBack(t, before, shared);
});
