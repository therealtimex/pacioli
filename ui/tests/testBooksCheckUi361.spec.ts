import fs from 'fs';
import path from 'path';
import { getSchemas } from 'schemas/index';
import test from 'tape';
import { BASIC_KINDS, KINDS } from '../../agent-tools/basicKinds';
import {
  BOOK_SETTINGS,
  BOOK_TABLES,
  heldOf,
} from '../../backend/database/recordTables';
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
 * 4. Accounts, tax rates, customers and settings: what was there and what is
 *    there now, in words; a column more in the record needs its words here.
 * 5. No word in any language promises that the books are safe.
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
  basics: 0,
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
      w['booksCheck.does.look'],
      w['booksCheck.does.backups'],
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

/* ------------------------------ accounts, tax rates, customers, settings */

/**
 * Kept by the record and said as "something else about it": who wrote it, when
 * and with which call; where a row stands; and what a person wouldn't know by
 * any short word. A new column is named, or put here.
 */
const NO_WORDS = new Set(
  `billLine actionId agentId approverId approverKind callKey credential toolCall
  modified modifiedBy setBy setAt recordedBy recordedAt enteredBy decidedBy
  producedBy withdrawnBy withdrawActionId by at
  parent parentSchemaName parentFieldname lft rgt key rowName sourceRow run
  referenceType sourceType targetType targetName documentType backupPath
  sheetSha256 letterSha256 fingerprint snapshot digest
  outstandingAmount hasBatch batchSeries hasSerialNumber serialNumberSeries
  datafromErp hasBalances lineCount fundingSource
  action allocations acknowledged inClosedPeriod component movement mapping
  runLabel columns checks employeeTotals disabledByUsage expiryDuration
  maximumUse used loyaltyProgramTier purchaseAmount corrects
  spreadPrepaid tenantFiles contractAllowance
  selectedOn coopKind externalBasis useMeasure useMeasureItemGroup
  useMeasureAccount interfundAccount operatingInterfundAccount
  longLivedAssets covered evidence recipientStatus relationship
  excess basis outcome code nothingInWriting ofHousehold
  invoicePosted about referencePosted papers other input`.split(/\s+/)
);
const COUNTRIES = ['', 'ch', 'in', 'pl', 'sg', 'us', 'vn', 'de'];
const fieldsOf = new Map<string, Set<string>>();
for (const country of COUNTRIES)
  for (const s of Object.values(getSchemas(country, [])))
    for (const f of s?.fields ?? [])
      if (f.fieldtype !== 'Table' && !f.computed)
        fieldsOf.set(
          s!.name,
          (fieldsOf.get(s!.name) ?? new Set()).add(f.fieldname)
        );

test('361 basics: every table, column and setting in the record has its words', (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const has = (k: string) => !!w[`booksCheck.basic.${k}`];
    for (const kind of KINDS)
      t.deepEqual(
        ['kind', 'moved', 'do'].filter(
          (k) =>
            !has(`${k}.${kind === 'other' ? 'rest' : kind}`) &&
            !(k === 'do' && kind === 'address')
        ),
        [],
        `${lang} ${kind}: what it is, what it can have moved, what to do`
      );
    // One kind of several tables: each has a word of its own, but the lines.
    const lines = new Set(
      Object.values(getSchemas('vn', []))
        .concat(Object.values(getSchemas('us', [])))
        .flatMap((s) => (s?.isChild ? [s.name] : []))
    );
    t.deepEqual(
      BOOK_TABLES.filter(
        (n) =>
          ['decision', 'other', 'asset'].includes(BASIC_KINDS[n]) &&
          !lines.has(n) &&
          !has(`table.${n}`)
      ),
      [],
      `${lang}: tables without a word`
    );
    t.deepEqual(
      BOOK_TABLES.flatMap((table) =>
        table === 'SingleValue'
          ? []
          : [...(fieldsOf.get(table) ?? [])]
              .filter(
                (c) => Object.keys(heldOf(table, [c], ['x'], null)).length
              )
              .filter(
                (c) =>
                  !has(`col.${c}`) &&
                  !has(`col.${table}.${c}`) &&
                  !NO_WORDS.has(c)
              )
              .map((c) => `${table}.${c}`)
      ),
      [],
      `${lang}: columns without words`
    );
    const settings = Object.values(BOOK_SETTINGS).flat();
    t.deepEqual(
      settings.filter((c) => !has(`set.${c}`)),
      [],
      `${lang}: settings without words`
    );
    t.equal(new Set(settings).size, settings.length, 'one name, one setting');
  }
  t.end();
});

type One = BooksCheckPage['documents'][number];
const basic = (
  kind: NonNullable<One['basic']>,
  schemaName: string,
  name: string,
  values?: One['values'],
  more: Partial<One> = {}
): One => ({
  ...doc(name, ''),
  ...{ basic: kind, schemaName, values, rows: ['document'], columns: [] },
  ...more,
});
const changed = (table: string, was: Any, is: Any) => ({
  ...{ table, what: 'changed' as const },
  ...{ was, is },
});

test('361 basics: what was there and what is there now', (t) => {
  signIn('en');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { valueLines, basicName, isGone } =
    require('../src/lib/basicWords') as typeof import('../src/lib/basicWords');
  const lines = (d: One) => valueLines(d);
  t.deepEqual(
    lines(
      basic('account', 'Account', 'A', [
        changed(
          'Account',
          { accountType: 'Cost of Goods Sold', isGroup: 0 },
          { accountType: 'Fixed Asset', isGroup: 1, accountNumber: '9' }
        ),
      ])
    ),
    [
      'Type: was cost of goods sold, now fixed asset',
      'Is a group: was no, now yes',
      'Number: was empty, now 9',
    ]
  );
  t.deepEqual(
    lines(
      basic('tax', 'Tax', 'VAT', [
        changed('TaxDetail', { rate: 10 }, { rate: 8.5 }),
        { table: 'TaxDetail', what: 'missing', was: { rate: 5 }, is: null },
        { table: 'TaxDetail', what: 'added', was: null, is: { rate: 0 } },
      ])
    ),
    [
      'Rate: was 10%, now 8.5%',
      'A line of it is gone: Rate: 5%',
      'A line was added to it: Rate: 0%',
    ],
    'a rate is 10%, not 10'
  );
  const start = (was: Any, is: Any, what: Any = 'changed') =>
    basic('setting', 'AccountingSettings', 'fiscalYearStart', [
      { table: 'SingleValue', what, was, is },
    ]);
  const jan = { value: '2026-01-01T00:00:00.000Z' };
  const feb = { value: '2026-02-01' };
  t.deepEqual(
    [
      lines(start(jan, feb)),
      lines(start(null, { ...feb, parent: 'AccountingSettings' }, 'added')),
      lines(start(jan, null, 'missing')),
      lines(start(null, feb)),
    ].map((l) => l.join('|').replace(/\u00a0/g, ' ')),
    [
      'First day of the fiscal year: was 2026-01-01, now 2026-02-01',
      'First day of the fiscal year: was empty, now 2026-02-01',
      'First day of the fiscal year: was 2026-01-01, now empty',
      'What stood here before isn’t known.',
    ],
    'a day is the same day in every time zone'
  );
  t.deepEqual(
    [
      lines(
        basic('setting', 'AccountingSettings', 'reportingPack', [
          {
            ...{ table: 'SingleValue', what: 'added', was: null },
            is: { value: 'some-code' },
          },
        ])
      ),
      lines(
        basic('tax', 'Tax', 'VAT', [
          { table: 'TaxDetail', what: 'missing', was: {}, is: null },
        ])
      ),
    ],
    Array(2).fill(['Something else about it is different now.']),
    'nor is it left out'
  );
  t.equal(basicName(start(jan, feb)), 'First day of the fiscal year');
  t.notOk(isGone(start(jan, null, 'missing')), 'a setting is empty then');
  t.deepEqual(
    lines(
      basic('decision', 'VatMethod', '1', [
        changed('VatMethod', { actionId: 'a' }, { actionId: 'b' }),
      ])
    ),
    ['Something else about it is different now.'],
    'no column’s name'
  );
  t.deepEqual(
    lines(
      basic('party', 'Party', 'P', [changed('Party', {}, {})], {
        columns: ['Party.image'],
      })
    ),
    ['Something else about it is different now.'],
    'one that isn’t kept with its value'
  );
  t.deepEqual(
    lines(
      basic('bankLine', 'BankStatement', 'B', [
        changed(
          'BankStatementLine',
          { amount: '-1500000.00000000000', status: 'Unreconciled' },
          { amount: '-2500000.50000000000', status: 'Reconciled' }
        ),
      ])
    ),
    [
      'Amount: was −1,500,000, now −2,500,000.5',
      'Status: was not matched, now matched',
    ]
  );
  const method = (is: string) =>
    lines(
      basic('decision', 'VatMethod', '1', [
        changed('VatMethod', { method: 'deduction' }, { method: is }),
      ])
    );
  t.deepEqual(method('direct'), [
    'Method: was deduction method, now direct method',
  ]);
  t.deepEqual(
    method('someCode'),
    ['Something else about it is different now.'],
    'a code without a word isn’t shown'
  );
  const gone = basic('account', 'Account', 'A', [
    { table: 'Account', what: 'missing', was: { rootType: 'Asset' }, is: null },
  ]);
  t.deepEqual([isGone(gone), lines(gone)], [true, ['Kind: asset']]);
  // Changed outside, and then renamed or deleted in Pacioli itself.
  const since = basic('account', 'Account', 'A', [
    {
      ...{ table: 'Account', what: 'changed', is: null, gone: true },
      ...{ was: { rootType: 'Expense', isGroup: 0 }, notKept: ['taxId'] },
    },
  ]);
  t.deepEqual(
    [isGone(since), lines(since)],
    [
      false,
      [
        'It was renamed or deleted in Pacioli since.',
        'Before the change: Kind: expense, Is a group: no. If it was renamed, look under its new name whether that is still right.',
      ],
    ],
    'nothing of it is empty now'
  );
  const line = { table: 'TaxDetail', what: 'changed' as const, is: null };
  t.deepEqual(
    [
      lines(
        basic('tax', 'Tax', 'VAT', [{ ...line, was: { rate: 5 }, gone: true }])
      ),
      lines(basic('tax', 'Tax', 'VAT', [{ ...line, was: { rate: 5 } }])),
      lines(basic('party', 'Party', 'P', [changed('Party', {}, {})])),
    ],
    [
      [
        'One of its lines was changed, and Pacioli has replaced or deleted that line since.',
      ],
      ['Something else about it is different now.'],
      ['Something else about it is different now.'],
    ]
  );
  t.end();
});

const BASICS: BooksCheckPage = {
  ...FOUND,
  count: 3,
  basics: 3,
  undated: true,
  months: [],
  documents: [
    basic('account', 'Account', '1110 - Sample cash', [
      changed('Account', { accountType: 'Cash' }, { accountType: 'Bank' }),
    ]),
    basic('party', 'Party', 'Sample Supplier', [
      changed('Party', { taxId: '010-MARK' }, { taxId: '020-MARK' }),
    ]),
    basic('setting', 'AccountingSettings', 'taxId', [
      changed('SingleValue', { value: '1' }, { value: '2' }),
    ]),
  ],
};

test('361 page: accounts, customers and settings, what they moved and what to do', async (t) => {
  for (const lang of LANGS) {
    const w = words(lang);
    const { page } = await panel([BASICS], undefined, lang);
    for (const [kind, name] of [
      ['account', '1110 - Sample cash'],
      ['party', 'Sample Supplier'],
      ['setting', w['booksCheck.basic.set.taxId']],
    ]) {
      const card = said(page, `basics-changed-${kind}`)!;
      for (const x of [
        name,
        w[`booksCheck.basic.kind.${kind}`],
        w[`booksCheck.basic.moved.${kind}`],
        w[`booksCheck.basic.do.${kind}`],
      ])
        t.ok(card.includes(x), `${lang} ${kind}: ${x}`);
      t.notOk(/accountType|taxId|SingleValue|\{/.test(card), card);
      t.equal(card.includes(w['booksCheck.basic.pay']), kind === 'party');
    }
    const result = said(page, 'books-check-result')!;
    t.ok(result.includes(w['booksCheck.basic.undated']), result);
    t.notOk(result.includes(w['booksCheck.undated']), 'said once');
    t.notOk(page.one('books-check-documents'), 'none of them is a document');
    const todo = said(page, 'books-check-todo')!;
    t.ok(todo.includes(w['booksCheck.basic.filed']), todo);
    t.ok(todo.includes(w['booksCheck.todo.6']), 'one that isn’t filed');
    t.notOk(todo.includes(w['booksCheck.todo.2']), 'nor told as one');
    const setting = said(page, 'basics-changed-setting')!;
    t.equal(
      setting.split(w['booksCheck.basic.set.taxId']).length,
      2,
      `named once: ${setting}`
    );
    await press(page, 'books-check-again');
    const does = said(page, 'books-check-does')!;
    t.ok(
      does.includes(
        `${w['booksCheck.basic.kind.account']} 1110 - Sample cash`
      ) && does.includes(w['booksCheck.basic.set.taxId']),
      does
    );
    t.notOk(does.includes('MARK'), 'by name only');
    page.unmount();
  }
  const both = await panel([
    {
      ...BASICS,
      count: 4,
      documents: [...BASICS.documents, FOUND.documents[0]],
    },
  ]);
  t.match(said(both.page, 'books-check-result')!, /^4 findings: rows were/);
  t.ok(said(both.page, 'books-check-documents')!.includes('JV-1012'));
  t.notOk(said(both.page, 'books-check-documents')!.includes('Sample cash'));
  t.ok(
    said(both.page, 'books-check-todo')!.includes(
      words('en')['booksCheck.todo.2']
    )
  );
  t.notOk(
    said(both.page, 'books-check-todo')!.includes(
      words('en')['booksCheck.todo.7']
    ),
    'of a filed return once'
  );
  both.page.unmount();
});

test('361 page: whom to ask before paying, the lock, and what is gone', async (t) => {
  const w = words('en');
  const shows = async (
    documents: One[],
    country?: string,
    lang: Lang = 'en'
  ) => {
    const { page } = await panel(
      [{ ...BASICS, documents, count: documents.length }],
      undefined,
      lang
    );
    if (country) {
      ses().session.companyView = { country } as Any;
      await settle(3);
    }
    const all = said(page, 'basics-changed')!;
    page.unmount();
    ses().session.companyView = null;
    return all;
  };
  const party = basic('party', 'Party', 'Sample Party', [
    changed('Party', { phone: '1' }, { phone: '2' }),
  ]);
  const pay = w['booksCheck.basic.pay'];
  t.ok((await shows([party])).includes(pay), 'a supplier, or not known');
  const buyer: One = { ...party, customerOnly: true };
  t.notOk((await shows([buyer])).includes(pay), 'nobody pays a customer');
  t.ok((await shows([buyer, party])).includes(pay));

  const lock = basic('setting', 'AccountingSettings', 'lockDate', [
    changed('SingleValue', { value: '2026-01-31' }, { value: '2025-12-31' }),
  ]);
  const locked = await shows([lock]);
  t.ok(locked.includes(w['booksCheck.basic.moved.log']), locked);
  t.notOk(locked.includes(w['booksCheck.basic.moved.setting']), 'no return');
  t.ok(locked.startsWith(w['booksCheck.basic.copyFirst']), 'a copy first');
  const two = await shows([lock, BASICS.documents[2]]);
  t.ok(
    two.includes(w['booksCheck.basic.moved.log']) &&
      two.includes(w['booksCheck.basic.moved.setting'])
  );

  const address = basic('address', 'Address', 'A', [
    changed('Address', { state: 'X' }, { state: 'Y' }),
  ]);
  const gst = w['booksCheck.basic.moved.addressIndia'];
  t.notOk((await shows([address], 'Vietnam')).includes(gst));
  t.ok((await shows([address], 'India')).includes(gst), 'only there');

  // What says who a person is isn't kept: only that it was changed.
  const hidden = await shows([
    basic('party', 'Party', 'Sample Party', [
      {
        ...changed('Party', {}, { taxId: 'NEW-1' }),
        notKept: ['taxId', 'phone'],
      },
    ]),
  ]);
  t.ok(hidden.includes('changed, now NEW-1'), hidden);
  t.ok(hidden.includes('changed, now empty') && !hidden.includes('was empty'));
  t.ok(hidden.includes(w['booksCheck.basic.notKept']), 'and where to look');
  const nobody = await shows([
    {
      ...basic('party', 'Party', 'x', [
        {
          ...{ table: 'Party', what: 'missing', is: null },
          ...{ was: { role: 'Customer' }, notKept: ['taxId'] },
        },
      ]),
      name: null,
    },
  ]);
  t.ok(nobody.includes(w['booksCheck.basic.nameless']), nobody);
  t.ok(
    nobody.includes(
      w['booksCheck.basic.table.Party'] ?? w['booksCheck.basic.kind.party']
    )
  );

  // Ten values: all of what is gone, eight of what was added.
  const row = Object.fromEntries(
    'phone email address currency taxId gstin tin fromLead legalRegistrationNumber form1099'
      .split(' ')
      .map((c, i) => [c, `v${i}`])
  );
  const gone = await shows([
    basic('party', 'Party', 'P', [
      { table: 'Party', what: 'missing', was: row, is: null },
    ]),
  ]);
  t.ok(gone.includes('v9') && !gone.includes('more'), gone);
  t.ok(gone.includes(w['booksCheck.basic.gone']));
  const added = await shows([
    basic('party', 'Party', 'P', [
      { table: 'Party', what: 'added', was: null, is: row },
    ]),
  ]);
  t.ok(added.includes('v7') && !added.includes('v8'), added);
  t.ok(added.includes('and 2 more'));
  const choice = await shows([
    basic('decision', 'TaxFilingChoice', '0001', [
      changed('TaxFilingChoice', { value: 'monthly' }, { value: 'quarterly' }),
    ]),
  ]);
  t.ok(
    choice.includes(`${w['booksCheck.basic.table.TaxFilingChoice']} 0001`),
    `its words first: ${choice}`
  );
  // Issue 403: the owner's record of a filed VAT return.
  const FILED = { period: '2026-08', kind: 'first', filedOn: '2026-09-18' };
  for (const lang of LANGS) {
    const ww = words(lang);
    const filing = (was: Any, is: Any) =>
      shows(
        [
          basic('decision', 'VatReturnFiling', '3', [
            changed('VatReturnFiling', was, is),
          ]),
        ],
        undefined,
        lang
      );
    const figures = await filing(
      { ...FILED, figures: '{"40":"1250000","43":"0"}' },
      { ...FILED, figures: '{"40":"250000","43":"0"}' }
    );
    t.ok(
      /\[40\] 1\D?250\D000, \[43\] 0.*\[40\] 250\D000, \[43\] 0/.test(figures),
      `${lang}: ${figures}`
    );
    t.ok(figures.includes(ww['booksCheck.basic.table.VatReturnFiling']));
    for (const kind of ['resent', 'supplementary', 'corrected', 'undone']) {
      const said = await filing({ kind: 'first' }, { kind });
      for (const k of ['first', kind])
        t.ok(said.includes(ww[`booksCheck.basic.value.kind.${k}`]), said);
    }
    const cut = await filing({ figures: '{"40":"1' }, { figures: '{"40":"2' });
    t.ok(cut.includes(ww['booksCheck.basic.otherwise']), `${lang}: ${cut}`);
  }
});

test('361 notice: accounts and settings stand on every return, without a value', async (t) => {
  const plain = {
    ...BASICS,
    documents: BASICS.documents.map(({ values: _, ...d }) => d),
  };
  for (const lang of LANGS) {
    const w = words(lang);
    for (const upTo of ['2020-01-31', '2026-02-28']) {
      const { page, seen } = await notice(plain, { upTo }, lang, 'viewer');
      const text = said(page, 'books-changed')!;
      t.ok(text.includes(w['booksCheck.basic.undated']), text);
      t.ok(text.includes('1110 - Sample cash'));
      t.ok(text.includes(w['booksCheck.basic.set.taxId']));
      t.notOk(/MARK|taxId/.test(text));
      t.equal(seen[seen.length - 1], 'seen-2', 'and closing names it');
      page.unmount();
    }
  }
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

/** Issue 490: Month end where the setting says `setting`, not `inForce`. */
async function unsurePage(inForce: string | null, setting: string | null) {
  const sent: Any[] = [];
  const now = { isRefused: false, isUnsure: true };
  const change = (action: string, before: string | null) => ({
    ...{ auditRecord: `A-${action}`, action, before, after: inForce },
    ...{ approverId: 'Sample Owner', approverKind: 'human' },
    ...{ reason: 'looked at', at: '2026-03-02T08:00:00.000Z' },
  });
  const history = [change('lock', null)];
  const check = {
    ...{ fromDate: '2026-02-01', toDate: '2026-02-28', currency: 'USD' },
    ...{ ready: true, drafts: { count: 0, documents: [] }, yearEnd: null },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: { balanced: true, totals: {} },
    lock: { lockDate: inForce, lastChange: null, periodLocked: false },
  };
  const page: Any = await mountPage(path.join(src, 'pages/MonthEnd.vue'), {
    route: '/month-end?from=2026-02-01&to=2026-02-28',
    mocks: {
      'lib/build': { checkBuild: async () => undefined },
      'lib/useApi': {
        api: {
          booksChanged: async () => ({ booksCheck: ON }),
          view: async () => ({ periodClose: check }),
          periodLock: async () => ({
            periodLock: {
              ...{ lockDate: inForce, isUnsure: now.isUnsure },
              setting: now.isUnsure ? setting : inForce,
              ...{ lastChange: history[history.length - 1], history },
            },
          }),
          setPeriodLock: async (_t: string, body: Any) => {
            sent.push(body);
            if (now.isRefused)
              throw new ApiError(400, 'VALIDATION_ERROR', 'server words', {
                periodCode: 'PERIOD_CONFIRM_REFUSED',
              });
            now.isUnsure = false;
            history.push(change('confirm', inForce));
            return { changed: true, action: 'confirm', after: inForce };
          },
        },
        token: () => 'synthetic-key',
        handleError: (e: Error) => `unworded: ${e.message}`,
      },
    },
  });
  await settle(8);
  return { page, sent, now };
}

test('490 Month end: the status in force is confirmed, or not', async (t) => {
  const { day } = await import('../src/lib/format');
  for (const lang of LANGS)
    for (const [inForce, setting] of [
      ['2026-01-31', '2026-02-28'],
      [null, '2026-01-31'],
      ['2026-01-31', null],
    ] as [string | null, string | null][]) {
      signIn(lang);
      const w = words(lang);
      const { page, sent, now } = await unsurePage(inForce, setting);
      const at = `${lang}, ${String(inForce)}: `;
      const status = (d: string | null) =>
        d
          ? w['close.status.closed'].replace('{date}', day(d))
          : w['close.status.open'];
      /** The words with the date, or those for "not closed". */
      const dated = (closed: string, open: string) =>
        inForce
          ? w[`close.confirmed.${closed}`].replace('{date}', day(inForce))
          : w[`close.confirmed.${open}`];
      const plain = (x: string | null) => (x ?? '').replace(/\u2060/g, '');
      t.ok(page.one('lock-unsure'), `${at}asked to look`);
      t.equal(
        plain(said(page, 'lock-confirm-both')),
        w['close.status.both']
          .replace('{inForce}', status(inForce))
          .replace('{setting}', status(setting)),
        'both, beside the button'
      );
      await press(page, 'lock-confirm-ask');
      t.equal(sent.length, 0, 'not without a reason');
      t.ok(textOf(page.root).includes(w['close.issue.reason']), 'and says so');
      await type(page, 'close-reason', 'looked at');
      await press(page, 'lock-confirm-ask');
      const asked = plain(textOf(page.one('close-confirm')));
      for (const x of [
        dated('askClosed', 'askOpen'),
        w['close.confirmed.what'],
        w['close.confirmed.send'],
      ])
        t.ok(asked.includes(x), `the question: ${x.slice(0, 40)}`);
      t.notOk(asked.includes(w['close.confirm.closeSend']), 'not a closing');
      now.isRefused = true;
      await press(page, 'close-send');
      t.equal(said(page, 'close-error'), w['close.confirmed.refused']);
      now.isRefused = false;
      await press(page, 'close-send');
      await settle(8);
      t.deepEqual(
        sent[1],
        {
          ...{ lockDate: inForce, confirm: true, reason: 'looked at' },
          ...{ approverId: 'Sample Owner', approverKind: 'human' },
        },
        'what is sent: the status in force'
      );
      const done = dated('closed', 'open');
      t.ok(plain(said(page, 'close-notice')).includes(done), 'said');
      t.ok(plain(said(page, 'lock-history')).includes(done), 'in the history');
      t.notOk(page.one('lock-unsure'), 'the note is gone');
      t.notOk(page.one('lock-confirm'), 'and the button with it');
      page.unmount();
    }
  t.end();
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
    // Product/UX: with it, the note that can't be read says what it adds.
    const note2 = { ...LACKS, kind: 'noteUnreadable' as const, until: null };
    const two = await read(
      ended(ON, { ...LACKS, back: '2026-03-11T08:00:00.000Z' }, note2)
    );
    t.ok(two.result.includes(w['booksCheck.end.noteUnreadableToo']), lang);
    t.notOk(two.result.includes(w['booksCheck.end.noteUnreadable']), lang);
    t.ok(two.result.includes(parts(w['booksCheck.end.back'])[2]), 'and why');
    const later = { ...LACKS, back: '2026-03-11T08:00:00.000Z' };
    const notes = [];
    for (const v of [ended(ON, later), ended(ON, later, LACKS)]) {
      const { page } = await notice(v, { home: true }, lang);
      notes.push(said(page, 'books-changed')!);
      page.unmount();
    }
    for (const [text, isBack] of [
      [back.result, true],
      [notes[0], true],
      [notes[1], false],
      [lacks.result, false],
    ] as const) {
      t.equal(text.includes(w['booksCheck.foundEndBack']), isBack, text);
      t.equal(text.includes(w['booksCheck.foundEnd']), !isBack, 'one heading');
    }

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
