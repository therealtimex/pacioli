/**
 * Issue 204 follow-ups (Product/UX PRODUCTUX-204.md): the rows and sections
 * the book of foreign-currency debts names, on the page.
 * - S3-1 (a): each named row opens its entry, as in the table;
 * - S3-1 (b): a row in the opening balance says so (the opening row names
 *   it in its description, from the server);
 * - S3-1 (c): 0.00 in the currency beside the đồng left;
 * - S3-1 (d): the warning lists each check with its count and a way to it;
 * - S3-2: the reasons and what is left in the reader's language and number
 *   format, not the server's English;
 * - S4: document numbers whole in the description; card labels with a
 *   separator between the group and the column.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

const SHEET = path.join(__dirname, '../src/components/AccountingBookSheet.vue');
const flat = (n: TestNode) => textOf(n).replace(/\s+/g, ' ').trim();
/** Its text with every kind of space as it is (no-break ones kept). */
const raw = (n: TestNode) =>
  textOf(n)
    .replace(/\u202f/g, '\u00a0')
    .trim();

let shared: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function useSession(lang: Lang) {
  if (!shared) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    shared =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = shared.session.lang;
  }
  Object.assign(shared.session, {
    role: 'approver',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: {
      id: 'sample',
      name: 'Mẫu Xuất Khẩu',
      currency: 'VND',
      timeZone: 'Asia/Ho_Chi_Minh',
    },
  });
}
const mount = async () => {
  const s = await import('../gallery/sample/accountingBooks');
  const page = await mountPage(SHEET, {
    props: { book: s.S13_FOREIGN },
    mocks: {
      'lib/useApi': {
        api: {},
        token: () => 'synthetic-token',
        handleError: String,
      },
      'lib/build': { checkBuild: async () => false },
    },
  });
  await settle(4);
  return page;
};

const ZERO: Record<Lang, string> = { en: '0.00', vi: '0,00', pl: '0,00' };
const DONG: Record<Lang, string> = {
  en: '2,560,000',
  vi: '2.560.000',
  pl: '2\u00a0560\u00a0000',
};

for (const lang of ['en', 'vi', 'pl'] as Lang[]) {
  test(`issue 204 follow-up (${lang}): the named rows open their entries, in the reader's words and numbers`, async (t) => {
    useSession(lang);
    const page = await mount();
    try {
      const items = page.byTest('book-item');
      t.deepEqual(
        items.map((n) => [n.props['data-reason'], n.props['data-opening']]),
        [
          ['extraLines', 'yes'],
          ['extraLines', undefined],
          ['zeroForeign', undefined],
        ],
        'two rows (the first in an opening balance) and a section'
      );
      t.deepEqual(
        page.byTest('book-item-doc').map((n) => [n.props.href, flat(n)]),
        [
          ['/doc/JournalEntry/JV-1001', 'JV-1001'],
          ['/doc/JournalEntry/JV-1007', 'JV-1007'],
        ],
        'each named row opens its entry (S3-1 a)'
      );
      const words = page.byTest('book-item-words').map(flat);
      const why = translate(lang, 'books.foreign.missing.extraLines');
      t.deepEqual(
        words.slice(0, 2),
        [`${why}; ${translate(lang, 'books.foreign.inOpening')}`, why],
        'why, in the reader’s words; the opening balance said (S3-1 b, S3-2)'
      );
      if (lang !== 'en')
        t.notOk(
          words.some((w) => /the voucher|left on the/.test(w)),
          'no server English'
        );
      const left = raw(page.byTest('book-item-words')[2]);
      t.ok(
        left.includes(`${DONG[lang]}\u00a0VND`) &&
          !left.includes('2560000') &&
          /0[.,]00\u00a0USD/.test(left),
        `what is left, in the reader’s number format: ${left}`
      );
      t.equal(
        left,
        translate(lang, 'books.foreign.zeroForeign.credit', {
          zero: `${ZERO[lang]}\u00a0USD`,
          amount: `${DONG[lang]}\u00a0VND`,
        }),
        'the sentence, its side in the reader’s words'
      );
      const headings = page.byTest('book-item-heading').map(flat);
      t.ok(
        headings[0].startsWith('(Tài khoản: 131') &&
          headings[0].endsWith('USD):') &&
          headings[2].endsWith('USD:'),
        'the section named in the form’s words'
      );
    } finally {
      page.unmount();
    }
    t.end();
  });
}

test('issue 204 follow-up: the warning lists each check with its count, and goes to it (S3-1 d)', async (t) => {
  useSession('en');
  const page = await mount();
  try {
    const goes = page.byTest('book-notice-go');
    t.deepEqual(
      goes.map((n) => n.props['data-check']),
      ['foreign-amounts-recorded', 'foreign-zero-dong-left'],
      'both checks to look at'
    );
    t.deepEqual(
      page.byTest('book-notice-count').map(flat),
      [
        translate('en', 'books.check.toLookAtCount', { count: 2 }),
        translate('en', 'books.check.toLookAtCount', { count: 1 }),
      ],
      'each with its count'
    );
    t.deepEqual(
      page
        .byTest('book-check')
        .filter((n) => n.props['data-ties'] === 'no')
        .map((n) => [n.props.id, n.props.tabindex]),
      [
        ['book-check-foreign-amounts-recorded', '-1'],
        ['book-check-foreign-zero-dong-left', '-1'],
      ],
      'each check in the card can be gone to'
    );
    const seen: string[] = [];
    const doc = globalThis as unknown as {
      document: { getElementById: (id: string) => unknown };
    };
    const was = doc.document.getElementById;
    doc.document.getElementById = (id: string) => ({
      scrollIntoView: () => seen.push(`scroll ${id}`),
      focus: () => seen.push(`focus ${id}`),
    });
    try {
      (goes[1].props.onClick as () => void)();
    } finally {
      doc.document.getElementById = was;
    }
    t.deepEqual(
      seen,
      [
        'scroll book-check-foreign-zero-dong-left',
        'focus book-check-foreign-zero-dong-left',
      ],
      'the button scrolls to its check and puts the focus there'
    );
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 204 follow-up: 0.00 USD beside the đồng left; the opening row names the row it holds (S3-1 b, c)', async (t) => {
  useSession('en');
  const page = await mount();
  try {
    const rows = page.byTest('book-row');
    const opening = rows.find((r) => r.props['data-kind'] === 'opening');
    t.ok(
      opening && flat(opening).includes('gồm JV-1001'),
      'the opening row names JV-1001'
    );
    const delta = allNodes(page.root).find(
      (n) => n.props['data-section'] === '131|Delta Trading LLC|USD'
    );
    const closing = delta
      ? allNodes(delta).find(
          (n) =>
            n.props['data-test'] === 'book-row' &&
            n.props['data-kind'] === 'closing'
        )
      : undefined;
    const pairs = closing
      ? allNodes(closing)
          .filter((n) => n.props['data-test'] === 'book-pair-foreign')
          .map(flat)
      : [];
    t.ok(pairs.includes('0.00'), `the closing shows 0.00 USD: ${pairs}`);
  } finally {
    page.unmount();
  }
  t.end();
});

test('issue 204 follow-up S4: the description keeps document numbers whole; a card label separates group and column', async (t) => {
  useSession('en');
  const page = await mount();
  try {
    const cell = allNodes(page.root).find(
      (n) =>
        n.props['data-label'] !== undefined && flat(n).includes('SINV-1001')
    );
    const whole = cell
      ? allNodes(cell).filter(
          (n) =>
            n.props.class === 'whitespace-nowrap' && flat(n) === 'SINV-1001'
        )
      : [];
    t.equal(whole.length, 1, 'SINV-1001 in one unbreakable piece');
    const dates = allNodes(page.root).filter(
      (n) =>
        n.tag === 'span' &&
        n.props.class === 'whitespace-nowrap' &&
        /^\d{4}-\d{2}-\d{2}$/.test(flat(n)) &&
        allNodes(page.root).some(
          (td) =>
            /^Ngày/.test(String(td.props['data-label'] ?? '')) &&
            allNodes(td).includes(n)
        )
    );
    t.ok(
      dates.length >= 2,
      `the dates whole too, on cards (Product/UX 204fu S4): ${dates.length}`
    );
    const labels = allNodes(page.root)
      .map((n) => n.props['data-label'])
      .filter((l): l is string => typeof l === 'string');
    t.ok(
      labels.some((l) => /^Số phát sinh Nợ – Ngoại tệ/.test(l)),
      `the group, then the column: ${labels.find((l) =>
        /Số phát sinh/.test(l)
      )}`
    );
    t.notOk(
      labels.some((l) => /Nợ Ngoại tệ|debit Foreign|credit Foreign/.test(l)),
      'never run together'
    );
  } finally {
    page.unmount();
  }
  const sheet = fs.readFileSync(SHEET, 'utf8');
  t.ok(/\.join\(' – '\)/.test(sheet), 'the separator is one place');
  t.end();
});

test('cleanup: signed out; the language and the globals as before this spec', (t) => {
  takeBack(t, before, shared);
});
