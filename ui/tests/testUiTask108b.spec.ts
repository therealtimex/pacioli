/**
 * Task 108b (issue 108, core2 r122's server half): the Accounting books
 * page, on synthetic data only, with the API mocked (#58 style):
 * 1. the list of TT133's seven books, each with a line saying what it is;
 * 2. a book for a period, its account and party narrowing where it has
 *    one, in its own columns and letters: the Vietnamese headings always,
 *    the reader's language under them (en, pl);
 * 3. its self-check said plainly: ties, or doesn't and why;
 * 4. CSV for everyone, Save as PDF for the owner and an approver, none for
 *    a viewer (the server's PDF is approver-only);
 * 5. one read on open (ui r143), after sign-in and on reload;
 * 6. Statutory forms links to the books, and back; the nav, titles,
 *    widths, a viewer's page, the read log's words, the gallery.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { UNPLACED_WORDS } from 'agent-tools/forms/cashLines';
import { STATUTORY_FORMS } from 'regional/forms';
import { ApiError } from '../src/lib/api';
import * as build from '../src/lib/build';
import * as focusHeading from '../src/lib/focusHeading';
import type { Lang } from '../src/lib/i18n';
import { formatAmount } from '../src/lib/money';
import { hasTrace, sectionLine } from '../src/lib/reports';
import { LANGUAGES } from '../src/locales';
import { allNodes, mountPage, settle, textOf } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const src = path.resolve(__dirname, '../src');
const pages = path.join(src, 'pages');
const TOKEN = 'synthetic-owner-key';
const PAGE = path.join(pages, 'AccountingBooks.vue');

let shared: typeof import('../src/lib/session') | null = null;
/** What was on globalThis before ses() (ui r151, verifier-2 r108 S4-1). */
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
    g.window.localStorage ??= store;
    g.window.sessionStorage ??= store;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  return shared;
}
const COMPANY = {
  id: 'sample',
  name: 'Công ty Mẫu (sample)',
  currency: 'VND',
  timeZone: 'Asia/Ho_Chi_Minh',
  timeZoneSource: 'set',
};
const COMPANY_VIEW = {
  companyName: 'Công ty Mẫu (sample)',
  currency: 'VND',
  country: 'Vietnam',
  fiscalYearStart: '2026-01-01',
  fiscalYearEnd: '2026-12-31',
};
type Who = 'owner' | 'approver' | 'viewer';
function signedIn(lang: Lang = 'en', who: Who = 'owner') {
  const s = ses();
  s.signIn(
    TOKEN,
    'Sample Person',
    who === 'viewer' ? 'viewer' : 'approver',
    null,
    who === 'owner' ? 'owner' : 'APC-0003'
  );
  Object.assign(s.session, {
    lang,
    company: COMPANY,
    companyView: COMPANY_VIEW,
  });
  return s.session;
}
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const handleError = (e: unknown) =>
  e instanceof ApiError ? `${e.code}: ${e.message}` : String(e);
function apiMocks(api: Record<string, unknown>) {
  return {
    'lib/focusHeading': { ...focusHeading },
    'lib/build': { ...build, checkBuild: async () => false },
    'lib/useApi': { api, token: () => TOKEN, handleError },
    'lib/download': {
      downloadBytes() {},
      downloadText() {},
      fileText: (x: string) => x,
    },
  };
}
function fill(n: Any, value: string) {
  const h = n?.props.onInput;
  for (const f of Array.isArray(h) ? h : [h])
    if (typeof f === 'function') f({ target: { value } });
}

/* ------------------------------------------------------------------ */
/* Synthetic books, shaped as list_accounting_books / get_accounting_book */
/* ------------------------------------------------------------------ */

const L = (local: string, en: string) => ({ local, en });
const SOURCE = {
  text: 'Phụ lục 4 of a consolidated copy (synthetic)',
  url: 'https://vanban.vcci.com.vn/hm_content/uploads/van-ban/133.2016.TT-BTC.docx',
  kind: 'secondary',
};
const IDS = [
  'VN-S03a-DNN',
  'VN-S03b-DNN',
  'VN-S04a-DNN',
  'VN-S04b-DNN',
  'VN-S05-DNN',
  'VN-S09-DNN',
  'VN-S12-DNN',
];
const READS: Record<string, Any> = {
  'VN-S03a-DNN': { kind: 'journal' },
  'VN-S03b-DNN': { kind: 'accounts', accounts: [], sectionBy: 'level1' },
  'VN-S04a-DNN': { kind: 'accounts', accounts: ['1111'], sectionBy: 'account' },
  'VN-S04b-DNN': { kind: 'accounts', accounts: ['1111'], sectionBy: 'account' },
  'VN-S05-DNN': { kind: 'accounts', accounts: ['1121'], sectionBy: 'account' },
  'VN-S09-DNN': { kind: 'fixedAssets' },
  'VN-S12-DNN': {
    kind: 'accounts',
    accounts: ['131', '331'],
    sectionBy: 'party',
  },
};
const NAMES: Record<string, Any> = {
  'VN-S03a-DNN': L('Sổ Nhật ký chung', 'General journal'),
  'VN-S03b-DNN': L(
    'Sổ Cái (dùng cho hình thức Nhật ký chung)',
    'General ledger'
  ),
  'VN-S04a-DNN': L('Sổ quỹ tiền mặt', 'Cash book'),
  'VN-S04b-DNN': L(
    'Sổ kế toán chi tiết quỹ tiền mặt',
    'Cash book (accounting detail)'
  ),
  'VN-S05-DNN': L('Sổ tiền gửi ngân hàng', 'Bank book'),
  'VN-S09-DNN': L('Sổ tài sản cố định', 'Fixed asset register'),
  'VN-S12-DNN': L(
    'Sổ chi tiết thanh toán với người mua (người bán)',
    'Receivables and payables by party'
  ),
};
const MOVEMENT = L('Số phát sinh', 'Movements');
const BALANCE = L('Số dư', 'Balance');
const VOUCHER = L('Chứng từ', 'Voucher');
const S12_COLUMNS = [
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
  {
    key: 'discountTerm',
    code: '1',
    label: L('Thời hạn được chiết khấu', 'Discount term'),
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
  columns: (id === 'VN-S12-DNN' ? S12_COLUMNS : S12_COLUMNS.slice(0, 4)).map(
    (c) => ({ key: c.key, code: c.code, label: c.label, group: c.group })
  ),
  status: 'preview',
  statusNote: 'Layout read from a consolidated copy: secondary (synthetic).',
  applies: true,
});
const LIST = { accountingBooks: { count: 7, books: IDS.map(summary) } };

const cells = (o: Record<string, string>) =>
  Object.fromEntries(S12_COLUMNS.map((c) => [c.key, o[c.key] ?? '']));
/** S12-DNN for 2026: one customer on 131, 1.25 billion đồng sold, half paid. */
function s12(ties = true): Any {
  return {
    book: {
      id: 'VN-S12-DNN',
      country: 'Vietnam',
      name: NAMES['VN-S12-DNN'],
      basis: 'Thông tư 133/2016/TT-BTC, Phụ lục 4',
      source: SOURCE,
      status: 'preview',
      statusNote:
        'Layout read from a consolidated copy: secondary (synthetic).',
    },
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    currency: 'VND',
    columns: S12_COLUMNS.map((c) => ({
      ...c,
      amount: AMOUNTS.includes(c.key),
    })),
    filters: { account: null, party: null },
    sections: [
      {
        key: '131 Phải thu của khách hàng\u0000Khách Mẫu A',
        account: { name: 'Phải thu của khách hàng', code: '131' },
        party: 'Khách Mẫu A',
        heading:
          'Tài khoản: 131 Phải thu của khách hàng; Đối tượng: Khách Mẫu A',
        rows: [
          {
            kind: 'opening',
            cells: cells({
              description: '- Số dư đầu kỳ',
              balanceDebit: '0.00',
            }),
          },
          {
            kind: 'movements',
            cells: cells({ description: '- Số phát sinh trong kỳ' }),
          },
          {
            kind: 'entry',
            cells: cells({
              postingDate: '2026-03-15',
              voucherNo: 'SINV-1001',
              voucherDate: '2026-03-15',
              description: 'Bán hàng Khách Mẫu A',
              contraAccount: '5111',
              debit: '1250000000.00',
              balanceDebit: '1250000000.00',
            }),
            reference: {
              referenceType: 'SalesInvoice',
              referenceName: 'SINV-1001',
            },
          },
          {
            kind: 'entry',
            cells: cells({
              postingDate: '2026-04-02',
              voucherNo: 'PAY-1001',
              voucherDate: '2026-04-02',
              description: 'Thanh toán Khách Mẫu A',
              contraAccount: '1121',
              credit: '625000000.00',
              balanceDebit: '625000000.00',
            }),
            reference: { referenceType: 'Payment', referenceName: 'PAY-1001' },
          },
          {
            kind: 'total',
            cells: cells({
              description: '- Cộng số phát sinh',
              debit: '1250000000.00',
              credit: '625000000.00',
            }),
          },
          {
            kind: 'closing',
            cells: cells({
              description: '- Số dư cuối kỳ',
              balanceDebit: '625000000.00',
            }),
          },
        ],
        opening: '0.00',
        debit: '1250000000.00',
        credit: '625000000.00',
        closing: '625000000.00',
      },
    ],
    totals: { debit: '1250000000.00', credit: '625000000.00' },
    checks: [
      {
        id: 'sections-equal-trial-balance',
        label: L(
          'Số dư và số phát sinh = Bảng cân đối tài khoản',
          "Each section's balances and movements = the trial balance's"
        ),
        ties,
        differences: ties
          ? []
          : [
              'Tài khoản: 131; Đối tượng: Khách Mẫu A: book 0.00 | 1250000000.00 | 625000000.00 | 625000000.00, trial balance 0.00 | 1250000000.00 | 600000000.00 | 650000000.00',
            ],
      },
    ],
  };
}

/** A mocked API that records each view read (name, book, account, party). */
function recorder(book = s12()) {
  const reads: Any[] = [];
  const pdfs: Any[] = [];
  const api = {
    view: async (_tk: string, name: string, q: Any = {}) => {
      reads.push([
        name,
        q.book ?? '',
        q.account ?? '',
        q.party ?? '',
        q.format ?? '',
      ]);
      if (name === 'accounting-books') return LIST;
      if (q.format === 'csv')
        return { accountingBook: { ...book, csv: 'S12\n' } };
      return { accountingBook: book };
    },
    bookPdf: async (_tk: string, q: Any) => {
      pdfs.push(q);
      return {
        bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46]),
        mediaType: 'application/pdf',
        fileName: 'S12-DNN.pdf',
      };
    },
  };
  return { api, reads, pdfs };
}
const S12_ROUTE = '/books?book=VN-S12-DNN&from=2026-01-01&to=2026-12-31';

/* ------------------------------------------------------------------ */

test('task 108b 1: the list: the seven books, each with what it is, in en, vi and pl', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang);
    const m = words(lang);
    const { api, reads } = recorder();
    const page = await mountPage(PAGE, {
      route: '/books',
      mocks: apiMocks(api),
    });
    try {
      await settle(8);
      const items = page.byTest('book-item');
      t.deepEqual(
        items.map((n) => n.props['data-book']),
        IDS,
        `${lang}: the seven books, in the circular's order`
      );
      for (const id of IDS) {
        const key = `books.about.${id}`;
        t.ok(m[key], `${lang}: a line for ${id}`);
        const item = page.where('data-book', id)[0];
        t.ok(
          item &&
            textOf(item)
              .replace(/\s+/g, ' ')
              .includes(m[key] ?? '\u0000'),
          `${lang}: ${id} says what it is`
        );
      }
      t.ok(
        page.text('book-list').includes('Sổ Nhật ký chung'),
        `${lang}: the Vietnamese name`
      );
      t.ok(
        page.text('book-list').includes('S03a-DNN'),
        `${lang}: the form's code`
      );
      t.deepEqual(
        reads,
        [['accounting-books', '', '', '', '']],
        `${lang}: one read, the list`
      );
      t.notOk(page.one('book-table'), `${lang}: no book until one is chosen`);
    } finally {
      page.unmount();
    }
  }
  t.end();
});

for (const how of ['sign-in', 'reload'] as const) {
  test(`task 108b 2: one read on open (${how}), one more per change`, async (t) => {
    const s = signedIn('en');
    s.companyView = null;
    if (how === 'reload') s.company = null;
    const { api, reads } = recorder();
    const page = await mountPage(PAGE, {
      route: S12_ROUTE,
      mocks: apiMocks(api),
    });
    try {
      await settle(8);
      if (how === 'reload') {
        s.company = COMPANY as Any;
        await settle(6);
      }
      s.companyView = COMPANY_VIEW as Any;
      await settle(8);
      t.deepEqual(
        reads,
        [
          ['accounting-books', '', '', '', ''],
          ['accounting-book', 'VN-S12-DNN', '', '', ''],
        ],
        'the list, then the book once'
      );
      await page.push('/books?book=VN-S12-DNN&from=2026-01-01&to=2026-06-30');
      await settle(6);
      // ui r149 (112b follow-up 8): a new period's end reads the list
      // again (the books by the type in force then), and the book once.
      t.equal(
        reads.length,
        4,
        'a new period: the list and the book, once each'
      );
      t.deepEqual(
        reads
          .slice(2)
          .map((r: Any) => r.slice(0, 2).join(' '))
          .sort(),
        ['accounting-book VN-S12-DNN', 'accounting-books '],
        'the list, the book'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('task 108b 3: narrowing: account and party where the book has them', async (t) => {
  signedIn('en');
  const { api, reads } = recorder();
  const page = await mountPage(PAGE, {
    route: S12_ROUTE,
    mocks: apiMocks(api),
  });
  try {
    await settle(8);
    t.ok(page.one('book-account'), 'S12: an account');
    t.ok(page.one('book-party'), 'S12: a party');
    fill(page.one('book-account'), '131');
    fill(page.one('book-party'), 'Khách Mẫu A');
    await settle(2);
    await page.click('book-narrow');
    await settle(6);
    t.equal(page.route().query.account, '131', 'the account in the address');
    t.equal(
      page.route().query.party,
      'Khách Mẫu A',
      'the party in the address'
    );
    t.deepEqual(
      reads[reads.length - 1],
      ['accounting-book', 'VN-S12-DNN', '131', 'Khách Mẫu A', ''],
      'read once more, narrowed'
    );
    t.equal(reads.length, 3, 'one read for the narrowing');
    for (const [id, account, party] of [
      ['VN-S03a-DNN', false, false],
      ['VN-S03b-DNN', true, false],
      ['VN-S05-DNN', true, false],
      ['VN-S09-DNN', false, false],
    ] as const) {
      await page.push(`/books?book=${id}&from=2026-01-01&to=2026-12-31`);
      await settle(6);
      t.equal(!!page.one('book-account'), account, `${id}: account ${account}`);
      t.equal(!!page.one('book-party'), party, `${id}: party ${party}`);
      t.notOk(page.route().query.party, `${id}: another book drops the party`);
    }
  } finally {
    page.unmount();
  }
  t.end();
});

test('task 108b 4: the book in its own columns and letters, the Vietnamese headings kept', async (t) => {
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang);
    const m = words(lang);
    const { api } = recorder();
    const page = await mountPage(PAGE, {
      route: S12_ROUTE,
      mocks: apiMocks(api),
    });
    try {
      await settle(8);
      const head = page.text('book-head');
      for (const vi of [
        'Ngày, tháng ghi sổ',
        'Diễn giải',
        'TK đối ứng',
        'Số phát sinh',
        'Số dư',
        'Chứng từ',
      ])
        t.ok(head.includes(vi), `${lang}: "${vi}" shown`);
      t.equal(
        page.byTest('book-letter').length,
        S12_COLUMNS.length,
        `${lang}: a letter per column`
      );
      t.ok(
        /A B C D E 1 2 3 4 5/.test(page.text('book-letters')),
        `${lang}: A B C D E 1 2 3 4 5`
      );
      if (lang !== 'vi') {
        for (const k of [
          'postingDate',
          'description',
          'contraAccount',
          'discountTerm',
        ])
          t.ok(
            head.includes(m[`books.col.${k}`] ?? '\u0000'),
            `${lang}: ${k} in the reader's words`
          );
        t.ok(
          head.includes(m['books.group.movements'] ?? '\u0000'),
          `${lang}: the group in the reader's words`
        );
      }
      t.ok(
        page.text('book-section').includes('Khách Mẫu A'),
        `${lang}: the section's heading`
      );
      const body = page.text('book-table');
      t.ok(
        /1[.,\s  ]250[.,\s  ]000[.,\s  ]000/.test(body),
        `${lang}: 1 250 000 000 đồng, grouped`
      );
      t.notOk(/1250000000/.test(body), `${lang}: never the raw string`);
      t.deepEqual(
        page.byTest('book-row').map((n) => n.props['data-kind']),
        ['opening', 'movements', 'entry', 'entry', 'total', 'closing'],
        `${lang}: the rows, the fixed ones in their places`
      );
      const links = page.byTest('book-doc');
      // The anchor's href (a RouterLink's `to` is its prop, not the a's).
      t.deepEqual(
        links.map((n) => n.props.href),
        ['/doc/SalesInvoice/SINV-1001', '/doc/Payment/PAY-1001'],
        `${lang}: each entry opens its document`
      );
      t.ok(page.one('book-preview'), `${lang}: the preview said`);
      // ui r147 (Product/UX 108b S3-3): the preview in one line; the layout
      // note behind "How this book is read", in the reader's language.
      t.notOk(
        page.text('book-preview').includes('secondary'),
        `${lang}: the preview in one line, without the server's note`
      );
      t.ok(
        page.one('book-layout'),
        `${lang}: the layout note behind a disclosure`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('task vn10: a note’s foreign amount in the reader’s format, an entry’s with its sign', async (t) => {
  const row = (
    kind: string,
    balance: string,
    amount: string,
    note: string
  ) => ({
    kind,
    cells: { description: kind, balance, note },
    foreign: [{ currency: 'USD', amount }],
  });
  const base = s12();
  const book = {
    ...base,
    columns: [
      { key: 'description', code: 'D', label: L('Diễn giải', 'Description') },
      {
        key: 'balance',
        code: '3',
        label: L('Còn lại', 'Balance'),
        amount: true,
      },
      { key: 'note', code: 'F', label: L('Ghi chú', 'Note') },
    ].map((c) => ({ group: null, ...c })),
    sections: [
      {
        ...base.sections[0],
        rows: [
          row('opening', '250000000.00', '10000.00', '10.000,00 USD'),
          row('entry', '150000000.00', '-4000.00', '-4.000,00 USD'),
          row('entry', '175000000.00', '1000.50', '+1.000,50 USD'),
          row('closing', '175000000.00', '7000.50', '7.000,50 USD'),
        ],
      },
    ],
  };
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    signedIn(lang);
    const page = await mountPage(PAGE, {
      route: S12_ROUTE,
      mocks: apiMocks(recorder(book).api),
    });
    try {
      await settle(8);
      const f = (v: string) => `${formatAmount(v, 2, lang)}\u00a0USD`;
      t.deepEqual(
        page.byTest('book-row').map((r: Any) =>
          textOf(
            allNodes(r)
              .filter((n: Any) => n.tag === 'td')
              .pop()!
          ).trim()
        ),
        [f('10000.00'), f('-4000.00'), `+${f('1000.50')}`, f('7000.50')],
        `${lang}: ${f('-4000.00')}`
      );
    } finally {
      page.unmount();
    }
  }
});

test('task 108b 5: the self-check: ties, or doesn’t and why', async (t) => {
  for (const ties of [true, false]) {
    signedIn('en');
    const m = words('en');
    const { api } = recorder(s12(ties));
    const page = await mountPage(PAGE, {
      route: S12_ROUTE,
      mocks: apiMocks(api),
    });
    try {
      await settle(8);
      const checks = page.byTest('book-check');
      t.equal(checks.length, 1, 'one check');
      t.equal(
        checks[0].props['data-ties'],
        ties ? 'yes' : 'no',
        `data-ties ${ties}`
      );
      const text = page.text('book-checks');
      t.ok(
        text.includes(
          m['books.check.sections-equal-trial-balance'] ?? '\u0000'
        ),
        'the check in words'
      );
      t.ok(
        text.includes(ties ? m['books.check.ties'] : m['books.check.differs']),
        ties ? 'says it ties' : 'says it does not'
      );
      if (ties) {
        t.notOk(page.one('book-check-alert'), 'no alert when it ties');
        t.notOk(page.one('book-difference'), 'no differences');
      } else {
        t.ok(page.one('book-check-alert'), 'an alert above the book');
        t.ok(page.before('book-check-alert', 'book-table'), 'before the book');
        t.ok(
          page.text('book-difference').includes('trial balance 0.00'),
          'why, line by line'
        );
        t.ok(
          page
            .text('book-check-alert')
            .includes(m['books.check.why'] ?? '\u0000'),
          'what it means'
        );
      }
    } finally {
      page.unmount();
    }
  }
  t.end();
});

for (const who of ['owner', 'approver', 'viewer'] as Who[]) {
  test(`task 108b 6: CSV for all; Save as PDF ${
    who === 'viewer' ? 'not for a viewer' : `for the ${who}`
  }`, async (t) => {
    signedIn('en', who);
    const { api, reads, pdfs } = recorder();
    const page = await mountPage(PAGE, {
      route: S12_ROUTE,
      mocks: apiMocks(api),
    });
    try {
      await settle(8);
      t.ok(
        page.one('book-table'),
        `${who}: reads the book (a 200: VIEWER_VIEWS, r123)`
      );
      t.ok(page.one('csv'), `${who}: CSV`);
      await page.click('csv');
      await settle(4);
      t.deepEqual(
        reads[reads.length - 1],
        ['accounting-book', 'VN-S12-DNN', '', '', 'csv'],
        `${who}: the CSV is the book's own`
      );
      if (who === 'viewer') {
        t.notOk(
          page.one('book-pdf'),
          'a viewer: no PDF (the server refuses one)'
        );
      } else {
        t.ok(page.one('book-pdf'), `${who}: Save as PDF`);
        await page.click('book-pdf');
        await settle(4);
        t.deepEqual(
          pdfs,
          [{ book: 'VN-S12-DNN', from: '2026-01-01', to: '2026-12-31' }],
          `${who}: the book shown, for its period`
        );
      }
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('task 108b 7: wiring: the nav, the title, the width, a viewer, the read log, the links, the gallery', async (t) => {
  const nav = fs.readFileSync(path.join(src, 'lib/nav.ts'), 'utf8');
  t.ok(
    /to: '\/books',\s+key: 'nav.accountingBooks',\s+vietnam: true/.test(nav),
    'Reports → Vietnam'
  );
  const n = await import('../src/lib/nav');
  t.equal(n.ROUTE_TITLES['accounting-books'], 'books.title', 'title');
  t.equal(n.PAGE_WIDTHS['accounting-books'], 'full', 'full width');
  const c = await import('../src/lib/credentials');
  t.ok(c.VIEWER_PAGES.has('accounting-books'), 'a viewer opens it');
  const router = fs.readFileSync(path.join(src, 'router.ts'), 'utf8');
  t.ok(
    /path: '\/books', name: 'accounting-books', component: AccountingBooks/.test(
      router
    ),
    'routed'
  );
  for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
    const m = words(lang);
    const tr = (k: string, p: Record<string, string | number> = {}) =>
      (m[k] ?? k).replace(/\{(\w+)\}/g, (x, k2: string) =>
        k2 in p ? String(p[k2]) : x
      );
    const read = (route: string, query: Any) =>
      c.readText(tr, { route, path: `/api/view/${route}`, query } as Any);
    t.equal(
      read('accounting-books', {}),
      m['nav.accountingBooks'],
      `${lang}: the list read`
    );
    const q = { book: 'VN-S12-DNN', from: '2026-01-01', to: '2026-12-31' };
    t.equal(
      read('accounting-book', q),
      `${tr('credentials.read.book', {
        book: 'S12-DNN',
      })}, 2026-01-01 – 2026-12-31`,
      `${lang}: a book read`
    );
    t.equal(
      read('accounting-book.pdf', q),
      `${tr('credentials.read.bookPdf', {
        book: 'S12-DNN',
      })}, 2026-01-01 – 2026-12-31`,
      `${lang}: a book's PDF read`
    );
  }
  const forms = fs.readFileSync(path.join(pages, 'StatutoryForms.vue'), 'utf8');
  t.ok(
    /data-test="forms-books-link"/.test(forms) &&
      /name: 'accounting-books'/.test(forms),
    'Statutory forms links to the books'
  );
  const books = fs.readFileSync(PAGE, 'utf8');
  t.ok(
    /data-test="books-forms-link"/.test(books) &&
      /name: 'statutory-forms'/.test(books),
    'the books link back'
  );
  for (const id of ['AccountingBookList', 'AccountingBookSheet'])
    t.ok(
      fs.existsSync(path.resolve(src, `../gallery/entries/${id}.ts`)),
      `a gallery entry: ${id}`
    );
  const routes = fs.readFileSync(
    path.resolve(src, '../gallery/routes.ts'),
    'utf8'
  );
  t.ok(
    /\['\/books', 'accounting-books'\]/.test(routes),
    'the gallery knows the route'
  );
  t.end();
});

test('task 108b 8: Statutory forms shows the books link for a Vietnamese company only', async (t) => {
  for (const country of ['Vietnam', 'United States']) {
    const s = signedIn('en');
    s.companyView = { ...COMPANY_VIEW, country } as Any;
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms',
      mocks: apiMocks({
        view: async () => ({ statutoryForms: { count: 0, forms: [] } }),
      }),
    });
    try {
      await settle(8);
      t.equal(
        !!page.one('forms-books-link'),
        country === 'Vietnam',
        `${country}: link ${country === 'Vietnam'}`
      );
    } finally {
      page.unmount();
    }
  }
  t.end();
});

test('task 108b 9: words in en, vi and pl', (t) => {
  const en = words('en');
  const keys = Object.keys(en).filter((k) =>
    /^(books\.|nav\.accountingBooks|credentials\.read\.book)/.test(k)
  );
  t.ok(keys.length >= 40, `the new words (${keys.length})`);
  for (const lang of ['vi', 'pl'] as const) {
    const m = words(lang);
    t.deepEqual(
      keys.filter((k) => !m[k]),
      [],
      `${lang}: every word`
    );
  }
  for (const k of keys)
    t.notOk(/#[0-9a-f]{3}\b/i.test(en[k]), `${k}: no issue number as a colour`);
  t.end();
});

test('task 108b 10: a re-measure never shows a carded book as a table (verdict v1 S2)', async (t) => {
  // The renderer has no layout: the table is given one. As a table it is
  // 1200 px, as cards 300 px, in a 500 px panel. Every value the sheet
  // writes to data-cards is recorded: a "no" while it should be cards is a
  // frame where the page scrolls sideways (testGallery at 390 and 560).
  const s = signedIn('en');
  const { api } = recorder();
  const page = await mountPage(PAGE, {
    route: S12_ROUTE,
    mocks: apiMocks(api),
  });
  try {
    await settle(8);
    const el = page.one('book-table') as Any;
    t.ok(el, 'the book is shown');
    let stripped = false;
    const carded = () =>
      !stripped &&
      String(el.props.class ?? '')
        .split(/\s+/)
        .includes('book-cards');
    el.classList = {
      contains: (c: string) => (c === 'book-cards' ? carded() : false),
      remove: (c: string) => void (c === 'book-cards' && (stripped = true)),
      add: (c: string) => void (c === 'book-cards' && (stripped = false)),
    };
    Object.defineProperty(el, 'scrollWidth', {
      get: () => (carded() ? 300 : 1200),
    });
    Object.defineProperty(el, 'parentElement', {
      get: () => ({ clientWidth: 500 }),
    });
    const seen: string[] = [];
    el.props = new Proxy(el.props, {
      set(o, k, v) {
        if (k === 'data-cards') seen.push(String(v));
        o[k as string] = v;
        return true;
      },
    });
    s.lang = 'vi';
    await settle(8);
    t.equal(el.props['data-cards'], 'yes', 'too wide for its panel: cards');
    seen.length = 0;
    for (const lang of ['pl', 'en'] as Lang[]) {
      s.lang = lang;
      await settle(8);
    }
    t.deepEqual(
      seen,
      [],
      'two more re-measures (pl, en): never un-carded, not for a tick'
    );
    t.equal(el.props['data-cards'], 'yes', 'still cards');
    t.notOk(stripped, 'the class put back after the read');
  } finally {
    page.unmount();
  }
  t.end();
});

test('task 108b 11: a book is a table where one fits: its headings in their own case (Product/UX S3-1)', (t) => {
  const sheet = fs.readFileSync(
    path.join(src, 'components', 'AccountingBookSheet.vue'),
    'utf8'
  );
  t.ok(
    /\.tbl\.book-table th \{\s*text-transform: none;\s*letter-spacing: normal;/.test(
      sheet
    ),
    'no spaced capitals'
  );
  t.ok(
    /\.book-table \.book-text \{\s*min-width: 9rem;/.test(sheet),
    'the description 9rem, not 12'
  );
  t.end();
});

test('task 108b 12: under 640 px of content a book is cards by CSS, at once on a resize (verdict v1 S2, testGallery 1280 → 560)', (t) => {
  const sheet = fs.readFileSync(
    path.join(src, 'components', 'AccountingBookSheet.vue'),
    'utf8'
  );
  t.ok(
    /class="tbl book-table book-fit"/.test(sheet),
    'the table carries book-fit'
  );
  const style = sheet.slice(sheet.indexOf('<style>'));
  const cardsAt = style.indexOf('.book-cards thead {');
  const fitAt = style.indexOf('@container content (max-width: 639px) {');
  t.ok(cardsAt > 0 && fitAt > cardsAt, 'a content container under 640 px');
  const comment = style.indexOf('\n/*', cardsAt);
  const cardsRules = style
    .slice(cardsAt, comment > 0 ? comment : style.indexOf('</style>'))
    .trim();
  const fitRules =
    fitAt > 0
      ? style
          .slice(fitAt, style.indexOf('</style>'))
          .split('\n')
          .slice(1, -2)
          .map((l) => l.replace(/^ {2}/, ''))
          .join('\n')
          .trim()
      : '';
  t.ok(cardsRules.length > 200, 'the card rules read');
  t.equal(
    fitRules,
    cardsRules.replace(/\.book-cards/g, '.book-fit'),
    'the card rules, word for word'
  );
  t.ok(
    /const CARD_CLASSES = \['book-cards', 'book-fit'\]/.test(sheet),
    'both come off for the width read'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Task vn10 (issues 108, 110): what B03's cash lines can't place        */
/* ------------------------------------------------------------------ */
const REASONS = Object.keys(UNPLACED_WORDS);
const b03 = {
  form: {
    id: 'VN-B03-DNN',
    country: 'Vietnam',
    name: L('Báo cáo lưu chuyển tiền tệ (mẫu)', 'Cash flow statement (sample)'),
    basis: 'Synthetic',
    status: 'reviewed',
    statusNote: null,
    kind: 'period',
  },
  currency: 'VND',
  columns: [
    {
      key: 'current',
      label: L('Năm nay', 'This year'),
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    },
    {
      key: 'comparative',
      label: L('Năm trước', 'Last year'),
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
    },
  ],
  lines: [
    {
      code: '21',
      label: L('Tiền chi mua sắm TSCĐ', 'Purchase of fixed assets'),
      level: 1,
      note: null,
      source: { kind: 'none', reason: 'x' },
      amounts: { current: '-100.00', comparative: '0.00' },
      trace: [],
    },
  ],
  checks: [],
  coverage: { unmapped: [], overlapping: [], oneSided: [] },
  leftOut: [],
  warnings: [
    ...REASONS.map((reason, k) => ({
      column: 'current',
      statement: 'cashFlow',
      code: `CASH_LINES_${reason}`,
      message: `server words ${reason}`,
      entries: [
        {
          referenceType: 'JournalEntry',
          referenceName: `JV-${k}`,
          date: '2026-03-10',
        },
        {
          referenceType: 'Payment',
          referenceName: `PAY-${k}`,
          date: '2026-03-11',
        },
      ],
    })),
    {
      column: 'comparative',
      statement: 'cashFlow',
      code: 'CASH_LINES_advanceBilledLater',
      message: 'server words',
      entries: [1, 2].map((k) => ({
        referenceType: 'JournalEntry',
        referenceName: `ADV-${k}`,
        date: '2025-12-10',
        bill: {
          referenceType: 'PurchaseInvoice',
          referenceName: `BILL-${k}`,
          date: '2026-01-10',
        },
        amount: `${k}25000000`,
      })),
    },
    {
      column: 'comparative',
      statement: 'cashFlow',
      code: 'CASH_LINES_materials',
      message: 'server words',
      entries: [
        {
          referenceType: 'JournalEntry',
          referenceName: 'JV-LAST',
          date: '2025-03-10',
        },
      ],
    },
    {
      // Issue 211: a receipt named with what is still owed for the sale.
      column: 'comparative',
      statement: 'cashFlow',
      code: 'CASH_LINES_saleReceivedUnclear',
      message: 'server words',
      entries: [
        {
          referenceType: 'JournalEntry',
          referenceName: 'JV-SALE',
          date: '2025-09-10',
          amount: '6000000',
        },
      ],
    },
    {
      // Issue 211 (verifier v2): what of a sale was settled without cash.
      column: 'comparative',
      statement: 'cashFlow',
      code: 'CASH_LINES_saleReceivedApart',
      message: 'server words',
      entries: [
        {
          referenceType: 'JournalEntry',
          referenceName: 'JV-SETOFF',
          date: '2025-10-20',
          amount: '2000000',
        },
      ],
    },
  ],
};

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`task vn10: ${lang}: a form's checks stand apart from its lines, and a heading has no source`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const made = (code: string, more: Any) => ({
      ...b03.lines[0],
      code,
      label: { local: code, en: code },
      trace: [{ column: 'current', none: 'words' }],
      ...more,
    });
    const note = {
      ...b03,
      lines: [
        made('HEAD', { source: { kind: 'none', reason: 'Section heading.' } }),
        made('CHECK', { checkOnly: true }),
        made('OWN', { source: { kind: 'none', reason: 'Own words.' } }),
      ],
    };
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B03-DNN&from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'statutory-form'
            ? { statutoryForm: note }
            : name === 'statutory-forms'
            ? {
                statutoryForms: {
                  count: 1,
                  forms: [{ ...b03.form, applies: true }],
                },
              }
            : {},
      }),
    });
    try {
      await settle(10);
      const rows = allNodes(page.root).filter((n: Any) =>
        ['form-line', 'form-checks-heading'].includes(n.props?.['data-test'])
      );
      t.deepEqual(
        rows.map((n: Any) => n.props['data-code'] ?? textOf(n).trim()),
        ['HEAD', 'OWN', words(lang)['forms.checkLines'], 'CHECK'],
        'the form, then the checks under their own heading'
      );
      t.deepEqual(
        rows
          .filter((n: Any) =>
            allNodes(n).some(
              (x: Any) => x.props?.['data-test'] === 'trace-toggle'
            )
          )
          .map((n: Any) => n.props['data-code']),
        ['OWN', 'CHECK'],
        'every line has its source but the heading'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });

/** Vietnam's notes as the server lists and reads them, with no figures. */
const NOTES = STATUTORY_FORMS.filter((f) => f.country === 'Vietnam');
const listed = NOTES.map((f) => ({
  ...b03.form,
  id: f.id,
  name: f.name,
  kind: f.kind,
  applies: !/DNN/.test(f.id),
}));
for (const lang of ['en', 'vi', 'pl'] as const)
  test(`task vn10: ${lang}: the notes are grouped in the list, and say who fills a line`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const m = words(lang);
    /** Every reason a line of these notes is left empty, once each. */
    const reasons = new Map<string, Any>();
    for (const f of NOTES.filter((x) => /^VN-B09-DNN?-/.test(x.id)))
      for (const l of f.lines)
        if (l.fill && !/^See /.test(l.fill.en)) reasons.set(l.fill.en, l);
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B09-DN-V04&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'statutory-form'
            ? {
                statutoryForm: {
                  ...b03,
                  form: listed.find((f) => f.id === 'VN-B09-DN-V04'),
                  warnings: [],
                  lines: [...reasons.values()].map((l, k) => ({
                    ...b03.lines[0],
                    ...l,
                    code: `R${k}`,
                    amounts: { current: null, comparative: null },
                  })),
                },
              }
            : name === 'statutory-forms'
            ? { statutoryForms: { count: listed.length, forms: listed } }
            : {},
      }),
    });
    try {
      await settle(10);
      const of = (root: Any, tag: string) =>
        allNodes(root).filter((n: Any) => n.tag === tag);
      const groups = of(page.one('form-choice'), 'optgroup');
      t.deepEqual(
        groups.map((g: Any) => g.props.label),
        ['B09-DNN', 'B09-DN'].map((form) =>
          m['forms.notesOf'].replace('{form}', form)
        ),
        'one heading for each set of notes'
      );
      const options = of(page.one('form-choice'), 'option');
      t.deepEqual(
        options.map((o: Any) => o.props.value),
        listed.map((f) => f.id),
        'every form once, in the order the server gives'
      );
      const own = of(groups[1], 'option').map((o: Any) => textOf(o).trim());
      t.equal(own.length, 19, 'the outline and 18 tables');
      t.deepEqual(
        own.slice(0, 5),
        [
          'Bản thuyết minh Báo cáo tài chính',
          'V.1: Tiền và các khoản tương đương tiền',
          'V.2: Các khoản đầu tư tài chính',
          'V.3: Phải thu của khách hàng',
          'V.4, V.5: Phải thu khác, tài sản thiếu',
        ],
        'named by section and subject'
      );
      t.deepEqual(
        own.filter((x: string) => x.length > 42),
        [],
        'short enough to read at 390'
      );
      t.ok(
        of(groups[0], 'option').every(
          (o: Any) =>
            o.props.disabled && textOf(o).includes(m['forms.notApplies'])
        ),
        "the other regime's are there, not for this company"
      );
      const text = textOf(page.root);
      const missing = [...reasons.values()].filter(({ fill }) =>
        lang === 'vi' ? !text.includes(fill.local) : text.includes(fill.local)
      );
      t.ok(reasons.size > 18, `${reasons.size} reasons`);
      t.deepEqual(missing, [], 'each in the reader’s language');
      t.notOk(text.includes('forms.'), 'no key shown for want of its words');
      if (lang === 'pl')
        t.deepEqual(
          [...reasons.keys()].filter((en) => text.includes(en)),
          [],
          'none left in English'
        );
    } finally {
      page.unmount();
    }
    t.end();
  });

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`task vn10: ${lang}: why V.6 leaves impairment empty, in the reader’s words`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const own = STATUTORY_FORMS.find((f) => f.id === 'VN-B09-DNN-V06')!;
    const impairment = own.lines.find((l) => l.code === '6b3')!;
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B03-DNN&from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'statutory-form'
            ? {
                statutoryForm: {
                  ...b03,
                  warnings: [],
                  lines: [{ ...b03.lines[0], ...impairment }],
                },
              }
            : name === 'statutory-forms'
            ? {
                statutoryForms: {
                  count: 1,
                  forms: [{ ...b03.form, applies: true }],
                },
              }
            : {},
      }),
    });
    try {
      await settle(10);
      const text = textOf(page.root);
      t.ok(
        text.includes(words(lang)['forms.fill.impairment']),
        'the reason is there'
      );
      t.equal(
        text.includes(impairment.fill!.en),
        lang === 'en',
        'in English for an English reader only'
      );
      t.notOk(text.includes('forms.fill.'), 'and never its key');
    } finally {
      page.unmount();
    }
    t.end();
  });

test('task vn10: an outline link lands on its own section of a shared page (Product/UX ask 4, S3-1)', async (t) => {
  // Every link of both outlines, against the forms themselves.
  const landings = ['VN-B09-DN', 'VN-B09-DNN'].map((id) =>
    NOTES.find((f) => f.id === id)!.lines.flatMap((l) => {
      const to = /^See (\S+?)\.$/.exec(l.fill?.en ?? '')?.[1];
      if (!to) return [];
      const target = NOTES.find((f) => f.id === to);
      t.ok(target, `${l.code} → ${to}`);
      const code = sectionLine(to, l.code, target!.lines);
      const row = target!.lines.find((x) => x.code === code);
      return code ? [[l.code, code, row?.label.en.slice(0, 14)]] : [];
    })
  );
  t.deepEqual(
    landings,
    [
      [
        ['V.5', '5', '5. Shortages a'],
        ['V.8', '8', '8. Long-term a'],
        ['V.10', 'B', 'B. Intangible '],
        ['V.11', 'C', 'C. Finance-lea'],
        ['V.13', 'D', 'D. Investment '],
        ['V.15', '15', '15. Other asse'],
        ['V.20', '20', '20. Accrued ex'],
        ['V.21', '21a', '21. a) Other s'],
        ['V.22', '22', '22. Unearned r'],
        ['V.26', '26a', '26. a) Deferre'],
      ],
      [],
    ],
    'the sections further down a shared page; every other note opens at its top'
  );
  t.equal(
    sectionLine('X', 'V.2', [{ code: '1' }, { code: '20' }, { code: '2a' }]),
    '2a',
    'V.2 is not 20'
  );

  const g = globalThis as Any;
  const saved = g.document;
  let focused: string | null = null;
  const at: string[] = [];
  let moveAway = false;
  const s = signedIn('en');
  s.companyView = COMPANY_VIEW as Any;
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B09-DN&from=2026-01-01&to=2026-12-31',
    mocks: apiMocks({
      view: async (_tk: string, name: string, q: Any) => {
        if (name === 'statutory-forms')
          return { statutoryForms: { count: listed.length, forms: listed } };
        if (name !== 'statutory-form') return {};
        if (moveAway) {
          await new Promise((r) => setTimeout(r, 0));
          focused = 'elsewhere';
        }
        const def = NOTES.find((f) => f.id === q.form)!;
        return {
          statutoryForm: {
            ...b03,
            form: listed.find((f) => f.id === def.id),
            warnings: [],
            lines: def.lines.map((l) => ({
              ...b03.lines[0],
              ...l,
              level: l.level ?? 0,
              trace: [{ column: 'current', none: 'words' }],
            })),
          },
        };
      },
    }),
  });
  g.document = {
    ...saved,
    get activeElement() {
      return focused ? { id: focused } : null;
    },
    getElementById: (id: string) =>
      allNodes(page.root).some((n: Any) => n.props?.id === id)
        ? {
            setAttribute() {},
            scrollIntoView: () => at.push(`scroll ${id}`),
            focus: () => {
              focused = id;
              at.push(id);
            },
          }
        : null,
  };
  try {
    const follow = async (code: string) => {
      at.length = 0;
      await page.push('/forms?form=VN-B09-DN&from=2026-01-01&to=2026-12-31');
      await settle(10);
      const row = allNodes(page.root).find(
        (n: Any) =>
          n.props?.['data-test'] === 'form-line' &&
          n.props['data-code'] === code
      );
      const link = allNodes(row as Any).find(
        (n: Any) => n.props?.['data-test'] === 'form-line-see'
      ) as Any;
      for (const click of [link.props.onClick].flat())
        click({ preventDefault() {}, button: 0 });
      await settle(10);
      return [...at];
    };
    await settle(10);
    t.deepEqual(
      await follow('V.22'),
      ['form-choice', 'scroll line-22', 'line-22'],
      'V.22: its own section, once the note is read'
    );
    at.length = 0;
    focused = 'form-choice';
    await page.push('/forms?form=VN-B09-DN-V18&to=2025-12-31');
    await settle(10);
    t.deepEqual(at, [], 'another date on the same note: focus stays put');
    t.deepEqual(
      await follow('V.18'),
      ['form-choice'],
      'V.18, the first: the top'
    );
    t.deepEqual(
      await follow('V.25'),
      ['form-choice'],
      'a page of its own: the top'
    );
    moveAway = true;
    t.deepEqual(
      await follow('V.22'),
      ['form-choice'],
      'the reader moved on while it loaded: focus stays with them'
    );
  } finally {
    g.document = saved;
    page.unmount();
  }
  const outline = NOTES.find((f) => f.id === 'VN-B09-DN')!;
  t.deepEqual(
    outline.lines
      .map((l) => ({ ...l, trace: [{ column: 'current', none: 'words' }] }))
      .filter((l) => hasTrace(l as Any))
      .map((l) => l.code),
    [],
    'no source link where the words already say who fills it (S4-1)'
  );
  t.end();
});

test('task vn10: a figure left out is said in its column’s name', async (t) => {
  const s = signedIn('en');
  s.companyView = COMPANY_VIEW as Any;
  const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
    route: '/forms?form=VN-B03-DNN&from=2026-01-01&to=2026-12-31',
    mocks: apiMocks({
      view: async (_tk: string, name: string) =>
        name === 'statutory-form'
          ? {
              statutoryForm: {
                ...b03,
                warnings: [],
                leftOut: [
                  { account: '900 - Mẫu', column: 'current', balance: '7.00' },
                ],
              },
            }
          : name === 'statutory-forms'
          ? {
              statutoryForms: {
                count: 1,
                forms: [{ ...b03.form, applies: true }],
              },
            }
          : {},
    }),
  });
  try {
    await settle(10);
    const text = textOf(page.root).replace(/\s+/g, ' ');
    t.ok(/900 - Mẫu · Năm nay \(This year[^)]*\): 7/.test(text), 'this year');
    t.notOk(/· current/.test(text), 'never the key');
  } finally {
    page.unmount();
  }
  t.end();
});

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`task vn10: ${lang}: a note that leaves an account out warns before the form, though no check fails`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const m = words(lang);
    const shown = async (id: string, more: Any) => {
      const own = { ...b03.form, id };
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: `/forms?form=${id}&from=2026-01-01&to=2026-12-31`,
        mocks: apiMocks({
          view: async (_tk: string, name: string) =>
            name === 'statutory-form'
              ? { statutoryForm: { ...b03, form: own, warnings: [], ...more } }
              : name === 'statutory-forms'
              ? {
                  statutoryForms: {
                    count: 1,
                    forms: [{ ...own, applies: true }],
                  },
                }
              : {},
        }),
      });
      try {
        await settle(10);
        return page
          .byTest('form-tie')
          .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim());
      } finally {
        page.unmount();
      }
    };
    const leftOut = [
      { account: '900 - Mẫu', column: 'current', balance: '7.00' },
    ];
    const check = (ties: boolean) => ({
      id: 'k',
      label: L('k', 'k'),
      lines: ['21', '21'],
      ties,
      difference: ties ? '0.00' : '-7.00',
      byColumn: [
        { column: 'current', ties, difference: ties ? '0.00' : '-7.00' },
      ],
    });
    const [none] = await shown('VN-B09-DNN-V08', { leftOut });
    t.ok(
      none?.startsWith(m['forms.tie.missing']) &&
        /900 - Mẫu · Năm nay.*: 7/.test(none),
      `no check: ${none}`
    );
    const [tied] = await shown('VN-B09-DNN-V02', {
      leftOut,
      checks: [check(true)],
    });
    t.ok(
      tied?.startsWith(m['forms.tie.missing']),
      'a check that ties: the same'
    );
    const failed = await shown('VN-B09-DNN-V04', {
      leftOut,
      checks: [check(false)],
    });
    t.deepEqual(
      [failed.length, failed[0]?.startsWith(m['forms.tie.title'])],
      [1, true],
      'a failed check: its own warning only'
    );
    t.deepEqual(
      await shown('VN-B09-DNN-V08', {}),
      [],
      'nothing left out: none'
    );
    t.deepEqual(
      await shown('VN-B03-DNN', { leftOut }),
      [],
      'another form: in its coverage report, as before'
    );
    t.end();
  });

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`task vn10: ${lang}: B03 names the entries it can't place, by column, each linked`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const m = words(lang);
    const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
      route: '/forms?form=VN-B03-DNN&from=2026-01-01&to=2026-12-31',
      mocks: apiMocks({
        view: async (_tk: string, name: string) =>
          name === 'statutory-form'
            ? { statutoryForm: b03 }
            : name === 'statutory-forms'
            ? {
                statutoryForms: {
                  count: 1,
                  forms: [{ ...b03.form, applies: true }],
                },
              }
            : {},
      }),
    });
    try {
      await settle(10);
      const items = allNodes(page.root)
        .filter((n: Any) => n.props?.['data-test'] === 'form-warning')
        .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim());
      t.equal(items.length, REASONS.length + 4, 'one item a reason and column');
      const moved = items[REASONS.length];
      t.ok(
        /Năm trước/.test(moved) &&
          [1, 2].every((k) =>
            new RegExp(
              `ADV-${k} \\([^)]*2025[^)]*\\): ${k}25.000.000.* 21 .*BILL-${k} \\([^)]*2026[^)]*\\)`
            ).test(moved)
          ),
        `the advance, the amount and the bill, each dated: ${moved}`
      );
      REASONS.forEach((reason, k) => {
        const own = m[`forms.cashLines.${reason}`];
        t.ok(
          own && items[k].includes(`: ${own}`) && /Năm nay/.test(items[k]),
          `${reason}: in ${lang}, for this year`
        );
        t.ok(
          items[k].endsWith(`JV-${k}, PAY-${k}`),
          `${reason}: both entries named`
        );
      });
      const lists = allNodes(page.root).filter(
        (n: Any) => n.props?.['data-test'] === 'form-warning-moves'
      );
      t.deepEqual(
        lists.map(
          (l: Any) => allNodes(l).filter((n: Any) => n.tag === 'li').length
        ),
        [2, 1, 1],
        'each advance is its own list item, the receipt and the set-off; other entries stay in a row'
      );
      const owed = items[REASONS.length + 2];
      const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const [before, after] =
        m['forms.cashLines.owedForSale'].split('{amount}');
      t.ok(
        /Năm trước/.test(owed) &&
          new RegExp(
            `JV-SALE \\([^)]*2025[^)]*\\): ${esc(before)}6.000.000${esc(after)}`
          ).test(owed),
        `issue 211: the receipt with what is still owed for the sale: ${owed}`
      );
      const apart = items[REASONS.length + 3];
      const [pre, post] = m['forms.cashLines.settledApart'].split('{amount}');
      t.ok(
        /Năm trước/.test(apart) &&
          new RegExp(
            `JV-SETOFF \\([^)]*2025[^)]*\\): ${esc(pre)}2.000.000${esc(post)}`
          ).test(apart),
        `issue 211: the set-off with what may be for the sale: ${apart}`
      );
      t.ok(
        /Năm trước/.test(items[REASONS.length + 1]) &&
          items[REASONS.length + 1].endsWith('JV-LAST'),
        "last year's says so"
      );
      t.notOk(
        items.some((x) => /server words/.test(x)),
        "none in the server's words"
      );
      t.deepEqual(
        allNodes(page.root)
          .filter((n: Any) => n.props?.['data-test'] === 'form-warning-entry')
          .slice(0, 2)
          .map((n: Any) => String(n.props.href)),
        ['/doc/JournalEntry/JV-0', '/doc/Payment/PAY-0'],
        'each linked as its own kind of document'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`issue 198: ${lang}: the account for loans made is named, with where it is and why`, async (t) => {
    const s = signedIn(lang);
    s.companyView = COMPANY_VIEW as Any;
    const m = words(lang);
    const shown = async (loansMade?: Any[]) => {
      const own = { ...b03.form, id: 'VN-B01a-DNN' };
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: '/forms?form=VN-B01a-DNN&from=2026-01-01&to=2026-12-31',
        mocks: apiMocks({
          view: async (_tk: string, name: string) =>
            name === 'statutory-form'
              ? {
                  statutoryForm: {
                    ...b03,
                    form: own,
                    warnings: [],
                    ...(loansMade ? { loansMade } : {}),
                  },
                }
              : name === 'statutory-forms'
              ? {
                  statutoryForms: {
                    count: 1,
                    forms: [{ ...own, applies: true }],
                  },
                }
              : {},
        }),
      });
      try {
        await settle(10);
        return page
          .byTest('form-loans-made')
          .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim());
      } finally {
        page.unmount();
      }
    };
    const account = '12883 - Cho vay (thử nghiệm)';
    const said = (key: string, line: string) =>
      m[key]
        .replace('{account}', account)
        .replace('{line}', line)
        .replace('{receivables}', '134');
    t.deepEqual(
      await shown([
        { account, counted: true, line: '134', receivables: '134' },
      ]),
      [said('forms.loansMade.counted', '134')],
      'counted'
    );
    t.deepEqual(
      await shown([
        { account, counted: false, line: '122', receivables: '134' },
      ]),
      [said('forms.loansMade.stays', '122')],
      'not counted'
    );
    t.deepEqual(await shown(), [], 'no such account: nothing');
    t.end();
  });

for (const lang of ['en', 'vi', 'pl'] as const)
  test(`issue 205: ${lang}: the owner ticks the accounts that hold loan interest, on the form`, async (t) => {
    const m = words(lang);
    const mount = async (o: {
      who?: Who;
      cap?: boolean;
      ticked?: { code: string; account: string }[];
      unread?: boolean;
      lines?: boolean;
      refuse?: boolean;
      /** Product/UX S4: a chart without 635. */
      no635?: boolean;
      /** Product/UX S4: the save answers when this settles. */
      hold?: Promise<void>;
    }) => {
      const s = signedIn(lang, o.who ?? 'owner');
      s.companyView = COMPANY_VIEW as Any;
      const sent: Any[] = [];
      let reads = 0;
      const own = { ...b03.form, id: 'VN-B03-DNN' };
      const page = await mountPage(path.join(pages, 'StatutoryForms.vue'), {
        route: '/forms?form=VN-B03-DNN&from=2026-01-01&to=2026-12-31',
        mocks: apiMocks({
          view: async (_tk: string, name: string) => {
            if (name === 'statutory-form') {
              reads++;
              return {
                statutoryForm: {
                  ...b03,
                  form: own,
                  warnings: [],
                  ...(o.ticked ? { interest: { accounts: o.ticked } } : {}),
                },
              };
            }
            if (name === 'statutory-forms')
              return {
                statutoryForms: {
                  count: 1,
                  forms: [
                    {
                      ...own,
                      applies: true,
                      ...(o.lines === false
                        ? {}
                        : { loanInterest: { cap: !!o.cap } }),
                    },
                  ],
                },
              };
            if (name === 'accounts' && o.unread)
              throw new ApiError(500, 'INTERNAL', 'not read');
            if (name === 'accounts')
              return {
                chart: {
                  accounts: [
                    ...(o.no635
                      ? []
                      : [
                          ['635', 'Chi phí tài chính', 1],
                          ['6351', '6351 - Lãi vay (mẫu)', 2],
                        ]),
                    ['642', 'Chi phí quản lý', 1],
                  ].map(([accountNumber, n, level]) => ({
                    accountNumber,
                    name: n,
                    level,
                  })),
                },
              };
            return {};
          },
          setApprovalSettings: async (_tk: string, body: Any) => {
            sent.push(body);
            if (o.hold) await o.hold;
            if (o.refuse) throw new ApiError(403, 'NOT_OWNER', 'not yours');
            return {};
          },
        }),
      });
      await settle(10);
      const text = (id: string) =>
        page
          .byTest(id)
          .map((n: Any) => textOf(n).replace(/\s+/g, ' ').trim())
          .join(' | ');
      return {
        page,
        sent,
        text,
        reads: () => reads,
        /** The chart reads from now on. */
        again: () => (o.unread = false),
      };
    };

    const none = await mount({});
    try {
      t.ok(
        none.text('form-interest').startsWith(m['forms.interest.none']),
        'nothing ticked: says why there is no figure'
      );
      (none.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      t.deepEqual(
        none.page
          .byTest('form-interest-account')
          .map((n: Any) => n.props['data-code']),
        ['635', '6351'],
        'only the 635 accounts are offered'
      );
      t.equal(
        none.text('form-interest-cap'),
        m['forms.interest.capToo'],
        'before saving: the interest cap uses the list too'
      );
      const box = allNodes(none.page.byTest('form-interest-account')[1]).find(
        (n: Any) => n.tag === 'input'
      ) as Any;
      box.props.onChange({ target: { checked: true } });
      const before = none.reads();
      (none.page.byTest('form-interest-edit')[0] as Any).props.onSubmit({
        preventDefault() {},
      });
      await settle(10);
      t.deepEqual(
        none.sent.map((b) => [
          b.citReturnChoices.interestAccounts,
          Object.keys(b.citReturnChoices).sort(),
        ]),
        [[['6351'], ['interestAccounts', 'year']]],
        "saved by the CIT page's call, that list only"
      );
      t.equal(none.reads(), before + 1, 'and the form is read again');
      t.equal(none.page.byTest('form-interest-edit').length, 0, 'closed');
    } finally {
      none.page.unmount();
    }

    const refused = await mount({
      cap: true,
      refuse: true,
      ticked: [{ code: '6351', account: '6351 - Lãi vay (mẫu)' }],
    });
    try {
      t.ok(
        refused
          .text('form-interest')
          .startsWith(
            m['forms.interest.counted'].replace(
              '{list}',
              '6351 - Lãi vay (mẫu)'
            )
          ),
        'the accounts counted are named'
      );
      (refused.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      t.equal(
        refused.text('form-interest-cap'),
        m['forms.interest.capMoves'],
        'with a related party: saving moves the cap'
      );
      (refused.page.byTest('form-interest-edit')[0] as Any).props.onSubmit({
        preventDefault() {},
      });
      await settle(10);
      t.ok(
        /not yours/.test(refused.text('form-interest-problem')),
        'refused: says so, and stays open'
      );
    } finally {
      refused.page.unmount();
    }

    const off = await mount({
      ticked: [{ code: '6359', account: '6359 - Lãi vay cũ (mẫu)' }],
    });
    try {
      (off.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      const rows = off.page.byTest('form-interest-account') as Any[];
      t.deepEqual(
        rows.map((n) => n.props['data-code']),
        ['635', '6351', '6359'],
        'a counted account the chart no longer offers is still listed'
      );
      const box = allNodes(rows[2]).find((n: Any) => n.tag === 'input') as Any;
      box.props.onChange({ target: { checked: false } });
      (off.page.byTest('form-interest-edit')[0] as Any).props.onSubmit({
        preventDefault() {},
      });
      await settle(10);
      t.deepEqual(
        off.sent.map((b) => b.citReturnChoices.interestAccounts),
        [[]],
        'so it can be unticked'
      );
    } finally {
      off.page.unmount();
    }

    const unread = await mount({ unread: true });
    try {
      (unread.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      t.deepEqual(
        [
          unread.page.byTest('form-interest-unread').length,
          unread.page.byTest('form-interest-save').length,
          unread.page.byTest('form-interest-cancel').length,
        ],
        [1, 0, 1],
        'the chart not read: no Save, as there is nothing to choose'
      );
      // Product/UX S4-3: try again there, without closing.
      unread.again();
      (unread.page.byTest('form-interest-retry')[0] as Any).props.onClick();
      await settle(10);
      t.deepEqual(
        unread.page
          .byTest('form-interest-account')
          .map((n: Any) => n.props['data-code']),
        ['635', '6351'],
        'Try again reads the chart, and the accounts are there to tick'
      );
    } finally {
      unread.page.unmount();
    }

    // Product/UX S4-1: a ticked account shows the ones it takes, by number.
    const taken = await mount({
      ticked: [{ code: '635', account: 'Chi phí tài chính' }],
    });
    try {
      (taken.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      const boxes = (taken.page.byTest('form-interest-account') as Any[]).map(
        (r) => allNodes(r).find((n: Any) => n.tag === 'input') as Any
      );
      t.deepEqual(
        boxes.map((b) => [
          !!b.props.checked,
          !!b.props.disabled,
          b.props['data-taken-by'] ?? null,
        ]),
        [
          [true, false, null],
          [true, true, '635'],
        ],
        '635 ticked: 6351 shows ticked and can’t be changed'
      );
      boxes[0].props.onChange({ target: { checked: false } });
      await settle(10);
      const again = (taken.page.byTest('form-interest-account') as Any[]).map(
        (r) => allNodes(r).find((n: Any) => n.tag === 'input') as Any
      );
      t.deepEqual(
        again.map((b) => [!!b.props.checked, !!b.props.disabled]),
        [
          [false, false],
          [false, false],
        ],
        '635 unticked: 6351 is free again'
      );
    } finally {
      taken.page.unmount();
    }

    // Product/UX S4-2: no 635 in the chart: said in the note, no button.
    const no635 = await mount({ no635: true });
    try {
      t.deepEqual(
        [
          no635.text('form-interest').startsWith(m['forms.interest.noAccount']),
          no635.page.byTest('form-interest-open').length,
        ],
        [true, 0],
        'no 635 account: the note says so, with no button'
      );
    } finally {
      no635.page.unmount();
    }

    // Product/UX S4-4: no Cancel while saving.
    let answer = () => {};
    const slow = await mount({
      hold: new Promise<void>((r) => (answer = r)),
    });
    try {
      (slow.page.byTest('form-interest-open')[0] as Any).props.onClick();
      await settle(10);
      (slow.page.byTest('form-interest-edit')[0] as Any).props.onSubmit({
        preventDefault() {},
      });
      await settle(10);
      const cancel = slow.page.byTest('form-interest-cancel')[0] as Any;
      t.equal(
        String(cancel.props['aria-disabled']),
        'true',
        'saving: Cancel is off'
      );
      cancel.props.onClick();
      await settle(10);
      t.equal(
        slow.page.byTest('form-interest-edit').length,
        1,
        'and pressing it leaves the list open'
      );
      answer();
      await settle(10);
      t.equal(
        slow.page.byTest('form-interest-edit').length,
        0,
        'the answer back: closed'
      );
    } finally {
      slow.page.unmount();
    }

    const other = await mount({ who: 'approver' });
    try {
      t.ok(
        other.text('form-interest').endsWith(m['forms.interest.ownerOnly']) &&
          !other.page.byTest('form-interest-open').length,
        'not the owner: told who can, with no button'
      );
    } finally {
      other.page.unmount();
    }
    const without = await mount({ lines: false });
    try {
      t.equal(
        without.page.byTest('form-interest').length,
        0,
        'a form with no line for interest: nothing'
      );
    } finally {
      without.page.unmount();
    }
    t.end();
  });

test('cleanup: signed out; the globals this spec added taken back (ui r151, verifier-2 r108 S4-1)', (t) =>
  takeBack(t, before, shared));
