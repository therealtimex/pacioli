/**
 * ui r147 (lead, team/lead/handoffs/ui-r147-followups-books-payroll-r146.md),
 * on synthetic data only, with the API mocked:
 * 1. The Accounting books page (task 108b's follow-ups): a party or an
 *    account the server doesn't know is said at its field, in words, with
 *    the last book kept (Product/UX S3-2); the parties and accounts offered;
 *    an account a book doesn't keep (511 on S12) said at the field without
 *    a read (S3-4); the preview in one line, the layout note behind "How
 *    this book is read" in the reader's language (S3-3); an empty book
 *    without its empty table (S4-2); the reader's name in the choice
 *    (S4-3); one file name for the CSV and the PDF (S4-4); the fixed rows'
 *    words in the reader's language, and the voucher not wrapped
 *    (verifier's S4s).
 * 2. The Payroll taxes page (task 103p, Product/UX v2 S4s): one colon in
 *    the why; focus to the quarter's heading after a past-due link.
 * 3. r146's follow-ups: 03/TNDN marks no field while the question isn't
 *    asked (verifier-2 r104 S3-1, their V7); its Year field doesn't show
 *    2026 under a message about 2019 (Product/UX S4-3); the TT133 refusal
 *    names the company's type (verifier-2 S4-1).
 * 4. The r94 U1 flake guard (milestone v0.4.8 N1), by its source.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';
import {
  PAYROLL_Q3_SEMIWEEKLY,
  PAYROLL_Q2_SWITCH,
} from '../gallery/sample/payrollTaxes';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const BOOKS = path.join(pages, 'AccountingBooks.vue');

let shared: typeof import('../src/lib/session') | null = null;
/**
 * ui r149 (verifier-2 r107 S4-1): what ses() added to the process, so the
 * cleanup test takes back exactly that, and the next spec in the shard
 * (testOwnerPages76) finds neither this spec's store nor its session.
 */
const added = {
  navigator: false,
  window: false,
  localStorage: false,
  sessionStorage: false,
  lang: '',
};
function ses() {
  if (!shared) {
    const g = globalThis as Any;
    if (typeof navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en', clipboard: { writeText: async () => {} } },
      });
      added.navigator = true;
    }
    if (!g.window) {
      g.window = {
        addEventListener() {},
        removeEventListener() {},
        matchMedia: () => ({ matches: false }),
      };
      added.window = true;
    }
    const memory = new Map<string, string>();
    const store = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, String(v)),
      removeItem: (k: string) => void memory.delete(k),
    };
    added.localStorage = !g.window.localStorage;
    added.sessionStorage = !g.window.sessionStorage;
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    added.lang = shared.session.lang;
  }
  return shared;
}
function signedIn(
  lang: Lang,
  view: Record<string, unknown>,
  company: Record<string, unknown>
) {
  const s = ses();
  s.signIn(TOKEN, 'Sample Owner', 'approver', null, 'owner');
  Object.assign(s.session, { lang, company, companyView: view });
  return s.session;
}
const VN = (lang: Lang = 'en', extra: Record<string, unknown> = {}) =>
  signedIn(
    lang,
    {
      companyName: 'Công ty Mẫu (sample)',
      currency: 'VND',
      country: 'Vietnam',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      organizationType: 'tt133',
      ...extra,
    },
    {
      id: 'sample',
      name: 'Công ty Mẫu (sample)',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
      timeZoneSource: 'set',
    }
  );
const US = (lang: Lang = 'en') =>
  signedIn(
    lang,
    {
      companyName: 'Sample Co (sample)',
      currency: 'USD',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    },
    {
      id: 'sample',
      name: 'Sample Co (sample)',
      currency: 'USD',
      timeZone: 'UTC',
      timeZoneSource: 'set',
    }
  );
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function apiMocks(
  api: Record<string, unknown>,
  more: Record<string, Record<string, unknown>> = {}
) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
    ...more,
  };
}
function fill(n: TestNode | null | undefined, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}
function submit(page: { one(id: string): TestNode | null }) {
  const form = page.one('book-narrowing');
  const h = form?.props.onSubmit;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ preventDefault() {} });
}
const options = (root: TestNode, id: string) =>
  allNodes(allNodes(root).find((n) => n.tag === 'select' && n.props.id === id)!)
    .filter((n) => n.tag === 'option')
    .map((n) => ({
      value: n.props.value,
      disabled: !!n.props.disabled,
      text: flat(n),
    }));
const datalist = (root: TestNode, id: string) =>
  allNodes(
    allNodes(root).find((n) => n.tag === 'datalist' && n.props.id === id) ??
      ({ tag: 'none', props: {}, children: [] } as Any)
  )
    .filter((n) => n.tag === 'option')
    .map((n) => String(n.props.value));

/* ------------------------------------------------------------------ */
/* 1. The Accounting books page                                         */
/* ------------------------------------------------------------------ */
const L = (local: string, en: string) => ({ local, en });
const SOURCE = {
  text: 'Phụ lục 4 of a consolidated copy (synthetic)',
  url: 'https://vanban.vcci.com.vn/hm_content/uploads/van-ban/133.2016.TT-BTC.docx',
  kind: 'secondary',
};
const SERVER_NOTE =
  'Layout read from a consolidated copy: secondary (synthetic).';
const NAMES: Record<string, Any> = {
  'VN-S03a-DNN': L('Sổ Nhật ký chung', 'General journal'),
  'VN-S04a-DNN': L('Sổ quỹ tiền mặt', 'Cash book'),
  'VN-S12-DNN': L(
    'Sổ chi tiết thanh toán với người mua (người bán)',
    'Receivables and payables by party'
  ),
  'VN-S99-DNN': L('Sổ thử', 'A book the page doesn’t know'),
};
const READS: Record<string, Any> = {
  'VN-S03a-DNN': { kind: 'journal' },
  'VN-S04a-DNN': { kind: 'accounts', accounts: ['1111'], sectionBy: 'account' },
  'VN-S12-DNN': {
    kind: 'accounts',
    accounts: ['131', '331'],
    sectionBy: 'party',
  },
  'VN-S99-DNN': { kind: 'journal' },
};
const MOVEMENT = L('Số phát sinh', 'Movements');
const BALANCE = L('Số dư', 'Balance');
const VOUCHER = L('Chứng từ', 'Voucher');
const COLUMNS = [
  {
    key: 'postingDate',
    code: 'A',
    label: L('Ngày, tháng ghi sổ', 'Posting date'),
    group: null,
  },
  {
    key: 'voucherNo',
    code: 'B',
    label: L('Số hiệu', 'Number'),
    group: VOUCHER,
  },
  {
    key: 'voucherDate',
    code: 'C',
    label: L('Ngày, tháng', 'Date'),
    group: VOUCHER,
  },
  {
    key: 'description',
    code: 'D',
    label: L('Diễn giải', 'Description'),
    group: null,
  },
  {
    key: 'contraAccount',
    code: 'E',
    label: L('TK đối ứng', 'Contra account'),
    group: null,
  },
  { key: 'debit', code: '2', label: L('Nợ', 'Debit'), group: MOVEMENT },
  { key: 'credit', code: '3', label: L('Có', 'Credit'), group: MOVEMENT },
  { key: 'balanceDebit', code: '4', label: L('Nợ', 'Debit'), group: BALANCE },
  { key: 'balanceCredit', code: '5', label: L('Có', 'Credit'), group: BALANCE },
];
const AMOUNTS = ['debit', 'credit', 'balanceDebit', 'balanceCredit'];
const summary = (id: string) => ({
  id,
  country: 'Vietnam',
  name: NAMES[id],
  basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 4',
  source: SOURCE,
  reads: READS[id],
  columns: COLUMNS.map((c) => ({
    key: c.key,
    code: c.code,
    label: c.label,
    group: c.group,
  })),
  status: 'preview',
  statusNote: SERVER_NOTE,
  applies: true,
});
const LIST = {
  accountingBooks: { count: 4, books: Object.keys(NAMES).map(summary) },
};
const cells = (o: Record<string, string>) =>
  Object.fromEntries(COLUMNS.map((c) => [c.key, o[c.key] ?? '']));
const section = (party: string, code = '131') => ({
  key: `${code}\u0000${party}`,
  account: { name: `${code} - Phải thu của khách hàng`, code },
  party,
  heading: `Tài khoản: ${code} – Phải thu của khách hàng; Đối tượng: ${party}`,
  rows: [
    {
      kind: 'opening',
      cells: cells({ description: '- Số dư đầu kỳ', balanceDebit: '0.00' }),
    },
    {
      kind: 'entry',
      cells: cells({
        postingDate: '2026-03-15',
        voucherNo: 'SINV-1001',
        voucherDate: '2026-03-15',
        description: `Bán hàng ${party}`,
        contraAccount: '5111',
        debit: '1250000000.00',
        balanceDebit: '1250000000.00',
      }),
      reference: { referenceType: 'SalesInvoice', referenceName: 'SINV-1001' },
    },
    {
      kind: 'total',
      cells: cells({
        description: '- Cộng số phát sinh',
        debit: '1250000000.00',
      }),
    },
    {
      kind: 'closing',
      cells: cells({
        description: '- Số dư cuối kỳ',
        balanceDebit: '1250000000.00',
      }),
    },
  ],
  opening: '0.00',
  debit: '1250000000.00',
  credit: '0.00',
  closing: '1250000000.00',
});
function bookOf(
  id: string,
  parties: string[] = ['Khách Mẫu A', 'Khách Mẫu B']
): Any {
  return {
    book: {
      id,
      country: 'Vietnam',
      name: NAMES[id],
      basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 4',
      source: SOURCE,
      status: 'preview',
      statusNote: SERVER_NOTE,
    },
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    currency: 'VND',
    columns: COLUMNS.map((c) => ({ ...c, amount: AMOUNTS.includes(c.key) })),
    filters: { account: null, party: null },
    sections: parties.map((p) => section(p)),
    totals: { debit: '0.00', credit: '0.00' },
    checks: [
      {
        id: 'sections-equal-trial-balance',
        label: L(
          'Số dư = Bảng cân đối tài khoản',
          "Each section = the trial balance's"
        ),
        ties: true,
        differences: [],
      },
    ],
  };
}
/** A mocked API recording each book read; `refuse` answers one query. */
function booksApi(
  refuse: (q: Any) => Error | null = () => null,
  parties?: string[]
) {
  const reads: Any[] = [];
  const pdfs: Any[] = [];
  const api = {
    view: async (_tk: string, name: string, q: Any = {}) => {
      if (name === 'accounting-books') return LIST;
      reads.push({
        book: q.book,
        account: q.account ?? '',
        party: q.party ?? '',
        format: q.format ?? '',
      });
      const r = refuse(q);
      if (r) throw r;
      const b = bookOf(q.book, q.party ? [q.party] : parties);
      return { accountingBook: q.format === 'csv' ? { ...b, csv: 'x\n' } : b };
    },
    bookPdf: async (_tk: string, q: Any) => {
      pdfs.push(q);
      return {
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        mediaType: 'application/pdf',
        fileName: 'VN-S12-DNN-2026-01-01-2026-12-31.pdf',
      };
    },
  };
  return { api, reads, pdfs };
}
const S12 = '/books?book=VN-S12-DNN&from=2026-01-01&to=2026-12-31';
const bookReads = (reads: Any[]) => reads.filter((r) => !r.format);

test('ui r153 5a: the Book choice lists the books in force, not the 25 others; a household’s books not kept this year under their heading (bookkeeper v0.4.10)', async (t) => {
  VN('en');
  const m = words('en');
  const other = (id: string, o: Any = {}) => ({
    ...summary(Object.keys(NAMES)[0]),
    id,
    applies: false,
    ...o,
  });
  const lists: Any[] = [
    {
      accountingBooks: {
        count: 6,
        organizationType: 'tt133',
        books: [
          ...LIST.accountingBooks.books,
          other('VN-S03a-DN'),
          other('VN-S31-DN'),
        ],
      },
    },
    {
      accountingBooks: {
        count: 6,
        organizationType: 'household',
        books: [
          ...LIST.accountingBooks.books,
          other('VN-S1a-HKD', { applies: true, kept: false }),
          other('VN-S2a-HKD', { applies: true, kept: false }),
        ],
      },
    },
  ];
  const ids = (xs: { value: unknown }[]) => xs.map((o) => String(o.value));
  for (const [i, list] of lists.entries()) {
    const { api } = booksApi();
    const page = await mountPage(BOOKS, {
      route: S12,
      mocks: apiMocks({
        ...api,
        view: async (tk: string, name: string, q: Any = {}) =>
          name === 'accounting-books' ? list : api.view(tk, name, q),
      }),
    });
    try {
      await settle(8);
      const opts = options(page.root, 'book-choice');
      const group = page.one('book-choice-others');
      if (i === 0) {
        t.deepEqual(
          [ids(opts), opts.some((o) => o.disabled), !!group],
          [Object.keys(NAMES), false, false],
          'TT133: only its own books; no other circular’s, none disabled, no group'
        );
        t.notOk(
          opts.some((o) => o.text.includes(m['books.notApplies'])),
          'no “Doesn’t apply”'
        );
      } else {
        const inGroup = group
          ? allNodes(group)
              .filter((n) => n.tag === 'option')
              .map((n) => String(n.props.value))
          : [];
        t.deepEqual(
          [inGroup, group?.props.label],
          [
            ['VN-S1a-HKD', 'VN-S2a-HKD'],
            fillIn(m['books.others.household'], { n: '2' }),
          ],
          'household: the books it doesn’t keep this year, choosable, under their heading'
        );
      }
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r147 1a: the books choice says each book in the reader’s language too, not in Vietnamese (Product/UX 108b S4-3)', async (t) => {
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    const { api } = booksApi();
    const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
    try {
      await settle(8);
      const s03a = options(page.root, 'book-choice').find(
        (o) => o.value === 'VN-S03a-DNN'
      )!.text;
      const unknown = options(page.root, 'book-choice').find(
        (o) => o.value === 'VN-S99-DNN'
      )!.text;
      if (lang === 'vi') {
        t.equal(
          s03a,
          'S03a-DNN · Sổ Nhật ký chung',
          'vi: the book’s own name only'
        );
      } else {
        t.equal(
          s03a,
          `S03a-DNN · Sổ Nhật ký chung (${m['books.name.VN-S03a-DNN']})`,
          `${lang}: its own name, then the reader’s`
        );
        t.equal(
          unknown,
          'S99-DNN · Sổ thử (A book the page doesn’t know)',
          `${lang}: a book the page has no words for: the server’s English`
        );
      }
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r147 1b: an account the book doesn’t keep is said at its field, in words, without a read; the book shown stays (Product/UX 108b S3-4)', async (t) => {
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    const { api, reads } = booksApi();
    const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
    try {
      await settle(8);
      t.equal(bookReads(reads).length, 1, `${lang}: the book read once`);
      t.deepEqual(
        datalist(page.root, 'book-account-choices').slice(0, 2),
        ['131', '331'],
        `${lang}: S12’s two accounts offered`
      );
      t.equal(
        page.one('book-account')?.props.placeholder,
        fillIn(m['books.accountHint'], { code: '131' }),
        `${lang}: the hint is one of its own`
      );
      fill(page.one('book-account'), '511');
      submit(page);
      await settle(8);
      t.equal(bookReads(reads).length, 1, `${lang}: 511 isn’t read`);
      const said = page.text('book-account-problem');
      t.ok(
        said.includes('S12-DNN') &&
          said.includes('131') &&
          said.includes('331'),
        `${lang}: said at the field: ${said}`
      );
      t.equal(
        page.one('book-account')?.props['aria-invalid'],
        true,
        `${lang}: the field marked`
      );
      t.ok(page.one('book-sheet'), `${lang}: the book shown stays`);
      t.notOk(
        page.one('book-pdf'),
        `${lang}: no PDF of another book meanwhile`
      );
      // An account under one it keeps (1311), or one by its name: as before.
      fill(page.one('book-account'), '1311');
      submit(page);
      await settle(8);
      t.equal(bookReads(reads).length, 2, `${lang}: 1311 (under 131) is read`);
      t.notOk(page.one('book-account-problem'), `${lang}: and nothing said`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r147 1c: a party or an account the server doesn’t know is said at its field, in words; the last book stays; no raw "NOT_FOUND" (Product/UX 108b S3-2)', async (t) => {
  const party = new ApiError(
    404,
    'NOT_FOUND',
    'party: Party "Hoa Mai" does not exist',
    {
      field: 'party',
      issues: [{ field: 'party', message: 'Party "Hoa Mai" does not exist' }],
    }
  );
  const account = new ApiError(
    404,
    'NOT_FOUND',
    'account: "1319" does not exist (give its name or its code)',
    { field: 'account' }
  );
  const shared = new ApiError(
    422,
    'VALIDATION_ERROR',
    'account: code 1312 matches "a", "b"; give the account name',
    {
      field: 'account',
      matches: ['a', 'b'],
    }
  );
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    const { api, reads } = booksApi((q) =>
      q.party === 'Hoa Mai'
        ? party
        : q.account === '1319'
        ? account
        : q.account === '1312'
        ? shared
        : null
    );
    const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
    try {
      await settle(8);
      t.deepEqual(
        datalist(page.root, 'book-party-choices'),
        ['Khách Mẫu A', 'Khách Mẫu B'],
        `${lang}: the book’s parties offered`
      );
      fill(page.one('book-party'), 'Hoa Mai');
      submit(page);
      await settle(8);
      t.equal(
        page.text('book-party-problem'),
        fillIn(m['books.problem.party'], { party: 'Hoa Mai' }),
        `${lang}: no party "Hoa Mai", at its field`
      );
      t.equal(
        page.one('book-party')?.props['aria-invalid'],
        true,
        `${lang}: marked`
      );
      t.notOk(flat(page.root).includes('NOT_FOUND'), `${lang}: no raw code`);
      t.ok(page.one('book-sheet'), `${lang}: the last book kept`);
      t.deepEqual(
        datalist(page.root, 'book-party-choices'),
        ['Khách Mẫu A', 'Khách Mẫu B'],
        `${lang}: the parties still offered`
      );
      // The same refused party again: read again, and said again.
      const before = bookReads(reads).length;
      submit(page);
      await settle(8);
      t.equal(
        bookReads(reads).length,
        before + 1,
        `${lang}: the same party again: read again`
      );
      t.equal(
        page.text('book-party-problem'),
        fillIn(m['books.problem.party'], { party: 'Hoa Mai' }),
        `${lang}: and still said, not cleared without an answer`
      );
      fill(page.one('book-party'), '');
      fill(page.one('book-account'), '1319');
      submit(page);
      await settle(8);
      t.equal(
        page.text('book-account-problem'),
        fillIn(m['books.problem.account'], { account: '1319' }),
        `${lang}: no account 1319, at its field`
      );
      t.notOk(page.one('book-party-problem'), `${lang}: the party’s cleared`);
      fill(page.one('book-account'), '1312');
      submit(page);
      await settle(8);
      t.equal(
        page.text('book-account-problem'),
        fillIn(m['books.problem.accountMatches'], { account: '1312' }),
        `${lang}: a code several accounts share, said`
      );
      fill(page.one('book-account'), '131');
      submit(page);
      await settle(8);
      t.notOk(
        page.one('book-account-problem'),
        `${lang}: a good one: nothing said`
      );
      t.equal(bookReads(reads).at(-1).account, '131', `${lang}: and read`);
    } finally {
      page.unmount();
    }
  }
  // Another error is the book's failure. Task ga3: StateBlock's error,
  // in words without the server's code, with Try again.
  VN('en');
  const { api } = booksApi(() => new ApiError(500, 'INTERNAL', 'boom'));
  const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
  try {
    await settle(8);
    const failed = page.where('data-state', 'error')[0];
    t.deepEqual(
      [flat(failed).includes('boom'), flat(failed).includes('INTERNAL')],
      [true, false],
      'another error: StateBlock’s, in words without the code'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r147 1c2: while a narrowing is read, the book shown stays (no blank page under the fields)', async (t) => {
  VN('en');
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  const { api } = booksApi();
  const view = api.view;
  api.view = async (tk: string, name: string, q: Any = {}) => {
    if (q.account === '131') await held;
    return view(tk, name, q);
  };
  const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
  try {
    await settle(8);
    fill(page.one('book-account'), '131');
    submit(page);
    await settle(8);
    t.ok(page.one('book-sheet'), 'the last book shown while 131 is read');
    release();
    await settle(8);
    t.ok(page.one('book-sheet'), 'then 131’s');
  } finally {
    release();
    page.unmount();
  }
  t.end();
});

test('ui r147 1d: the preview in one line; how the book is read behind a disclosure, in the reader’s language (Product/UX 108b S3-3)', async (t) => {
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    for (const [id, own] of [
      ['VN-S12-DNN', true],
      ['VN-S99-DNN', false],
    ] as const) {
      const { api } = booksApi();
      const page = await mountPage(BOOKS, {
        route: `/books?book=${id}&from=2026-01-01&to=2026-12-31`,
        mocks: apiMocks(api),
      });
      try {
        await settle(8);
        t.equal(
          page.text('book-preview'),
          m['books.preview'],
          `${lang} ${id}: the preview in one line`
        );
        const layout = page.one('book-layout');
        t.equal(layout?.tag, 'details', `${lang} ${id}: behind a disclosure`);
        t.ok(
          flat(layout).includes(m['books.layoutTitle']),
          `${lang} ${id}: "${m['books.layoutTitle']}"`
        );
        t.equal(
          page.text('book-layout-note'),
          own ? m['books.layout.VN-S12-DNN'] : SERVER_NOTE,
          own
            ? `${lang}: S12’s note in the reader’s language`
            : `${lang}: a book the page doesn’t know: the server’s note`
        );
        t.equal(
          page.one('book-source')?.props.href,
          SOURCE.url,
          `${lang} ${id}: the source linked inside`
        );
        t.ok(
          flat(layout).includes(m['books.sourceSecondary']),
          `${lang} ${id}: said to be secondary`
        );
      } finally {
        page.unmount();
      }
    }
  }
  t.end();
});

test('ui r147 1e: every book the page lists has its layout note in en, vi and pl', async (t) => {
  const ids = [
    'VN-S03a-DNN',
    'VN-S03b-DNN',
    'VN-S04a-DNN',
    'VN-S04b-DNN',
    'VN-S05-DNN',
    'VN-S09-DNN',
    'VN-S12-DNN',
  ];
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      ids.filter((id) => !m[`books.layout.${id}`]),
      [],
      `${lang}: all seven`
    );
  }
  t.end();
});

test('ui r147 1f: an empty book says so, with its checks, and draws no empty table (Product/UX 108b S4-2)', async (t) => {
  VN('en');
  const { api } = booksApi(() => null, []);
  const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
  try {
    await settle(8);
    t.ok(page.one('book-empty'), 'nothing in the book, said');
    t.notOk(page.one('book-table'), 'no table');
    t.ok(page.one('book-checks'), 'its checks');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r147 1g: the CSV and the PDF are named one way: code, narrowing, dates (Product/UX 108b S4-4)', async (t) => {
  VN('en');
  const saved: string[] = [];
  const texts: string[] = [];
  const { api } = booksApi();
  const page = await mountPage(BOOKS, {
    route: `${S12}&account=131&party=Khách Mẫu A`,
    mocks: apiMocks(api, {
      'lib/download': {
        downloadBytes: (_b: unknown, name: string) => void saved.push(name),
        downloadText: (_x: unknown, name: string) => void texts.push(name),
        fileText: (x: string) => x,
      },
    }),
  });
  try {
    await settle(8);
    for (const h of [page.one('csv')?.props.onClick].flat())
      if (typeof h === 'function') await h();
    await settle(4);
    const csvName = texts[0];
    for (const h of [page.one('book-pdf')?.props.onClick].flat())
      if (typeof h === 'function') await h();
    await settle(4);
    t.equal(
      csvName,
      'VN-S12-DNN_131_Khach-Mau-A_2026-01-01_2026-12-31.csv', // ui r180: letters keep their base
      `the CSV: ${csvName}`
    );
    t.deepEqual(
      saved,
      ['VN-S12-DNN_131_Khach-Mau-A_2026-01-01_2026-12-31.pdf'],
      'the PDF: the same, not the server’s'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r147 1h: the fixed rows say their words in the reader’s language under the form’s (en, pl; none in vi); the voucher isn’t wrapped (verifier 108b v2 S4s)', async (t) => {
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    const { api } = booksApi(() => null, ['Khách Mẫu A']);
    const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(api) });
    try {
      await settle(8);
      const said = page.byTest('book-row-words').map((n) => flat(n));
      t.deepEqual(
        said,
        lang === 'vi'
          ? []
          : [
              m['books.row.opening'],
              m['books.row.total'],
              m['books.row.closing'],
            ],
        `${lang}: ${said.join(' | ') || 'none'}`
      );
      const voucher = page
        .byTest('book-row')
        .flatMap((r) => allNodes(r))
        .find((n) => n.tag === 'td' && flat(n) === 'SINV-1001');
      t.ok(
        String(voucher?.props.class ?? '').includes('whitespace-nowrap'),
        `${lang}: SINV-1001 on one line`
      );
    } finally {
      page.unmount();
    }
  }
  for (const lang of LANGS) {
    const m = words(lang);
    t.deepEqual(
      [
        'opening',
        'movements',
        'total',
        'monthTotal',
        'monthClosing',
        'quarterToDate',
        'closing',
      ].filter((k) => !m[`books.row.${k}`]),
      [],
      `${lang}: every fixed row’s words`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 2. The Payroll taxes page                                            */
/* ------------------------------------------------------------------ */
const PAYROLL = path.join(pages, 'PayrollTaxes.vue');
function payrollMocks(focused: string[]) {
  const forQuarter = (q: string) =>
    q === '2'
      ? {
          ...PAYROLL_Q3_SEMIWEEKLY,
          form941: { ...PAYROLL_Q3_SEMIWEEKLY.form941, quarter: 2 },
        }
      : PAYROLL_Q3_SEMIWEEKLY;
  const api = {
    view: async (_tk: string, name: string, q: Record<string, string>) => {
      const s = forQuarter(String(q.quarter ?? '3')) as Any;
      if (name === 'form-941') return { form941: s.form941 };
      if (name === 'deposit-schedule') return { depositSchedule: s.schedule };
      if (name === 'payroll-liabilities')
        return { payrollLiabilities: s.liabilities };
      throw new Error(`unexpected view ${name}`);
    },
  };
  return apiMocks(api, {
    'lib/focusHeading': {
      ...focusHeading,
      focusAfter: async (sel: string) => {
        focused.push(sel);
        return true;
      },
    },
  });
}

test('ui r147 2a: the why says one colon: "Before that, monthly: …", "Later in 2026, taxes reached … (due the next business day), and …" (Product/UX 103p v2 S4-1)', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    t.notOk(
      /:\s*\{why\}/.test(m['payrollTaxes.why.before']),
      `${lang}: "before" takes no colon of its own`
    );
    t.equal(
      (m['payrollTaxes.why.nextDayLater'].match(/:/g) ?? []).length,
      0,
      `${lang}: "later" has no colon`
    );
  }
  US('en');
  const page = await mountPage(PAYROLL, {
    route: '/payroll-taxes?year=2026&quarter=2',
    mocks: apiMocks({
      view: async (_tk: string, name: string) => {
        const s = PAYROLL_Q2_SWITCH as Any;
        if (name === 'form-941') return { form941: s.form941 };
        if (name === 'deposit-schedule') return { depositSchedule: s.schedule };
        return { payrollLiabilities: s.liabilities };
      },
    }),
  });
  try {
    await settle(8);
    const next = page.text('payroll-taxes-next-day');
    t.ok(
      next.startsWith('Before that, monthly: taxes of'),
      `one colon: ${next}`
    );
    t.notOk(/:\s*Monthly:/.test(next), 'never two in a row');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r147 2b: after a past-due quarter’s link, focus goes to that quarter’s heading once it’s shown (Product/UX 103p v2 S4-2)', async (t) => {
  US('en');
  const focused: string[] = [];
  const page = await mountPage(PAYROLL, {
    route: '/payroll-taxes?year=2026&quarter=3',
    mocks: payrollMocks(focused),
  });
  try {
    await settle(8);
    t.deepEqual(focused, [], 'on open: nothing moved');
    const link = page.one('payroll-taxes-past-due-link')!;
    const clickable = [link, ...allNodes(link)].find((n) => n.props.onClick);
    for (const h of [clickable?.props.onClick].flat())
      if (typeof h === 'function') h({ preventDefault() {}, button: 0 });
    await page.push('/payroll-taxes?year=2026&quarter=2');
    await settle(8);
    t.ok(page.text('payroll-taxes-heading').includes('Q2'), 'Q2 shown');
    t.deepEqual(
      focused,
      ['[data-test=payroll-taxes-heading]'],
      'and its heading takes focus, once'
    );
    await page.push('/payroll-taxes?year=2026&quarter=3');
    await settle(8);
    t.equal(focused.length, 1, 'another quarter chosen otherwise: focus stays');
    await page.push('/payroll-taxes?year=2026&quarter=2');
    await settle(8);
    t.equal(
      focused.length,
      1,
      'Q2 again, by the address: focus stays (the link’s ask was used)'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r185 (sweep 384, S4-4): a past-due link that doesn’t navigate here, or whose quarter fails to load, leaves no focus request behind', async (t) => {
  US('en');
  const click = (page: Any, e: Any) => {
    const link = page.one('payroll-taxes-past-due-link')!;
    const clickable = [link, ...allNodes(link)].find(
      (n: Any) => n.props.onClick
    );
    for (const h of [clickable?.props.onClick].flat())
      if (typeof h === 'function') h({ preventDefault() {}, ...e });
  };
  // A new-tab click: nothing asked; Q2 opened later by the address: focus stays.
  {
    const focused: string[] = [];
    const page = await mountPage(PAYROLL, {
      route: '/payroll-taxes?year=2026&quarter=3',
      mocks: payrollMocks(focused),
    });
    try {
      await settle(8);
      click(page, { button: 0, metaKey: true });
      await page.push('/payroll-taxes?year=2026&quarter=2');
      await settle(8);
      t.deepEqual(focused, [], 'a modified click: no focus request');
    } finally {
      page.unmount();
    }
  }
  // Q2 fails once, then loads by the address: focus stays.
  {
    const focused: string[] = [];
    let fail = true;
    const base = payrollMocks(focused) as Any;
    const api = base['lib/useApi'].api;
    const view = api.view;
    api.view = async (tk: string, name: string, q: Any) => {
      if (String(q?.quarter) === '2' && fail)
        throw new Error('synthetic failure');
      return view(tk, name, q);
    };
    const page = await mountPage(PAYROLL, {
      route: '/payroll-taxes?year=2026&quarter=3',
      mocks: base,
    });
    try {
      await settle(8);
      click(page, { button: 0 });
      await page.push('/payroll-taxes?year=2026&quarter=2');
      await settle(8);
      fail = false;
      await page.push('/payroll-taxes?year=2026&quarter=3');
      await settle(8);
      await page.push('/payroll-taxes?year=2026&quarter=2');
      await settle(8);
      t.deepEqual(
        [page.text('payroll-taxes-heading').includes('Q2'), focused],
        [true, []],
        'a failed load: the request dropped; Q2 shown later, focus stays'
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 3. r146's follow-ups                                                 */
/* ------------------------------------------------------------------ */
const CHART = {
  chart: {
    count: 1,
    accounts: [
      { name: 'Chi phí khác', accountNumber: '811', level: 1, isGroup: true },
    ],
  },
  history: null,
};
function returnMocks(calls: Any[]) {
  return apiMocks({
    view: async (_tk: string, name: string, q: Any) => {
      calls.push([name, q]);
      if (name === 'accounts') return CHART;
      if (name === 'cit-return-choices')
        return { citReturnChoices: null, cooperativeRevenueMethodAttested: false };
      const s = await import('../gallery/sample/citReturn');
      return { citReturn: s.CIT_RETURN_PAYABLE };
    },
  });
}

test('ui r147 3a: 03/TNDN marks no field while the question isn’t asked (a year before 2026, a fiscal year from April), however wrong the address’s other values (verifier-2 r104 S3-1)', async (t) => {
  for (const [route, fy] of [
    ['/cit-return?year=2019&rate=0&priorYearInQ1=-5', '2026-01-01'],
    ['/cit-return?year=2026&rate=0&priorYearInQ1=-5', '2026-04-01'],
  ] as const) {
    VN('en', { fiscalYearStart: fy });
    const calls: Any[] = [];
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route,
      mocks: returnMocks(calls),
    });
    try {
      await settle(8);
      t.ok(
        page.one('cit-return-refused'),
        `${route} (FY from ${fy}): the refusal said`
      );
      t.equal(
        calls.filter((c) => c[0] === 'cit-return').length,
        0,
        'nothing read'
      );
      t.deepEqual(
        allNodes(page.root)
          .filter(
            (n) =>
              n.props['aria-invalid'] === true ||
              n.props['aria-invalid'] === 'true'
          )
          .map((n) => n.props.id),
        [],
        'no field marked'
      );
      t.equal(page.byTest('field-error').length, 0, 'nothing said at a field');
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('ui r147 3b: 03/TNDN for a year before 2026: the Year field asks for a year from 2026, not 2026 under a message about 2019 (Product/UX r146 S4-3)', async (t) => {
  for (const lang of LANGS) {
    VN(lang);
    const m = words(lang);
    const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
      route: '/cit-return?year=2019',
      mocks: returnMocks([]),
    });
    try {
      await settle(8);
      const select = allNodes(page.root).find(
        (n) => n.tag === 'select' && n.props.id === 'cit-return-year'
      );
      const first = options(page.root, 'cit-return-year')[0];
      t.deepEqual(
        first,
        {
          value: '2019',
          disabled: true,
          text: fillIn(m['citReturn.chooseYear'], { first: '2026' }),
        },
        `${lang}: "${first.text}", chosen and not choosable`
      );
      t.equal(
        String(select?.props.value ?? ''),
        '2019',
        `${lang}: the field holds the address’s year, not 2026`
      );
    } finally {
      page.unmount();
    }
  }
  VN('en');
  const page = await mountPage(path.join(pages, 'CitReturn.vue'), {
    route: '/cit-return?year=2026',
    mocks: returnMocks([]),
  });
  try {
    await settle(8);
    t.notOk(page.one('cit-return-year-choose'), 'a year offered: no such line');
  } finally {
    page.unmount();
  }
  t.end();
});

test('ui r147 3c: the Circular 133 refusal names the company’s type, as the Circular 99 one does (verifier-2 r104 S4-1)', async (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    t.ok(
      m['forms.otherType.tt133'].includes('{type}'),
      `${lang}: the company’s type in the words`
    );
    t.notOk(
      /99\/2025/.test(m['forms.otherType.tt133']),
      `${lang}: no Circular 99 presumed`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* 4. The r94 U1 flake guard                                            */
/* ------------------------------------------------------------------ */
test('ui r147 4: testApprovalUi’s r94 U1 waits for the heading’s focus after the reload before Menu (milestone v0.4.8 N1)', (t) => {
  const spec = fs.readFileSync(
    path.join(__dirname, 'testApprovalUi.spec.ts'),
    'utf8'
  );
  const at = spec.indexOf("await page.click('[data-test=sidebar-hide]');");
  const block = spec.slice(
    at,
    spec.indexOf("await page.click('[data-test=menu-button]');", at)
  );
  t.ok(
    /page\.reload\(\)[\s\S]*waitForFunction\([\s\S]*document\.activeElement === document\.querySelector\('main h1'\)/.test(
      block
    ),
    'reload, then wait for the heading’s focus, then Menu'
  );
  t.end();
});

test('cleanup: signed out; the globals this spec added taken back (verifier-2 r107 S4-1)', (t) => {
  const g = globalThis as Any;
  if (shared) {
    shared.signOut();
    shared.session.lang = added.lang as Lang;
    t.deepEqual(
      [
        shared.session.token,
        shared.session.company,
        shared.session.companyView,
      ],
      [null, null, null],
      'signed out: no token, company or view'
    );
  }
  if (added.window) delete g.window;
  else if (g.window) {
    if (added.localStorage) delete g.window.localStorage;
    if (added.sessionStorage) delete g.window.sessionStorage;
  }
  if (added.navigator) delete g.navigator;
  t.ok(
    (!added.window || g.window === undefined) &&
      (!added.navigator || typeof navigator === 'undefined') &&
      (added.window ||
        !g.window ||
        ((!added.localStorage || g.window.localStorage === undefined) &&
          (!added.sessionStorage || g.window.sessionStorage === undefined))),
    'window, navigator and the stores: as before this spec'
  );
  t.end();
});

test('task ga3 (G3 area 3): accounting books on the Report template: back to Reports, or with a book to All books; its CSV and PDF in the header; the period in StatementBar', async (t) => {
  const en = words('en');
  VN('en');
  const all = booksApi();
  const list = await mountPage(BOOKS, {
    route: '/books',
    mocks: apiMocks(all.api),
  });
  try {
    await settle(8);
    const back = list.one('page-back');
    t.deepEqual(
      [
        allNodes(list.root).filter((n) => n.tag === 'h1').length,
        flat(back).includes(en['nav.reports']),
        list.where('data-state', 'ready').length,
        !!list.one('book-item'),
      ],
      [1, true, 1, true],
      'the list: one h1, back to Reports, the list in StateBlock'
    );
  } finally {
    list.unmount();
  }
  const one = booksApi();
  const page = await mountPage(BOOKS, { route: S12, mocks: apiMocks(one.api) });
  try {
    await settle(8);
    const header = allNodes(page.root).find(
      (n) => n.props.class === 'ui-page-header'
    );
    const inHeader = (id: string) =>
      !!header && allNodes(header).some((n) => n.props['data-test'] === id);
    t.deepEqual(
      [
        flat(page.one('page-back')).includes(en['books.all']),
        String(page.one('page-back')?.props.href ?? '').startsWith('/books'),
        inHeader('csv'),
        inHeader('book-pdf'),
        !!page.one('statement-bar'),
        !!page.one('book-choice'),
        // Product/UX ga3 ask 4 S3-1: the Book row, the bar and the book
        // stand apart (they touched at 0 px).
        String(page.one('book-chosen')?.props.class)
          .split(' ')
          .includes('space-y-4'),
        allNodes(page.one('book-chosen')!).some(
          (n) => n.props['data-test'] === 'statement-bar'
        ),
      ],
      [true, true, true, true, true, true, true, true],
      'a book: back to All books; CSV and Save as PDF in the header; the period in StatementBar; the book its own row; the three spaced'
    );
  } finally {
    page.unmount();
  }
});
