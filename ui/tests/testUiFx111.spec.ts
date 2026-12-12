/**
 * Task fx111 (#111 follow-up), synthetic data only: the interest cap's
 * words for Pacioli's own exchange differences, left out.
 * 1. The core's en note is the page's, for one entry and for several.
 * 2. Every language has the rows, the note in its plural forms, and the
 *    one-account lines that send only hand entries to the accountant.
 * 3. The view: the left-out rows are known ids; the entry count.
 * The page itself (rows, figures, the note in en/vi/pl) is in
 * testUiR188.spec.ts 4b, with gallery sample INTEREST_CAP_FX.
 */
import test from 'tape';
import type { Lang } from '../src/lib/i18n';
import { LANGUAGES } from '../src/locales';

const LANGS: Lang[] = ['en', 'vi', 'pl'];
const words = (lang: Lang) =>
  LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>;
const plain = (s: string) => s.replace(/[’']/g, "'");
const fillIn = (s: string, p: Record<string, string>) =>
  s.replace(/\{(\w+)\}/g, (x, n: string) => (n in p ? p[n] : x));

test('fx111 1: the left-out note and rows are the core’s en', async (t) => {
  const core = await import('../../agent-tools/tools/interestCap');
  const en = words('en');
  // Task pw1: the page names the entries (": {list}"); the core's note
  // counts them only.
  const counted = (k: string) => en[k].replace(': {list}', '');
  t.equal(
    plain(fillIn(counted('citReturn.cap.exchangeLeftOut.one'), { count: '1' })),
    plain(core.exchangeLeftOutNote(1)),
    'one entry'
  );
  t.equal(
    plain(
      fillIn(counted('citReturn.cap.exchangeLeftOut.other'), { count: '3' })
    ),
    plain(core.exchangeLeftOutNote(3)),
    'several entries'
  );
  t.end();
});

test('fx111 2: every language has the rows, the note and the one-account lines', (t) => {
  for (const lang of LANGS) {
    const m = words(lang);
    for (const id of [
      'interestAccountsTotal',
      'exchangeLosses',
      'interestIncomeAccountsTotal',
      'exchangeGains',
    ])
      t.ok(m[`citReturn.cap.row.${id}`], `${lang}: row ${id}`);
    t.ok(
      m['citReturn.cap.exchangeLeftOut.other']?.includes('{count}'),
      `${lang}: the note counts the entries`
    );
    for (const k of [
      'citReturn.interest.singleInterestAccounts',
      'citReturn.interest.singleInterestIncomeAccounts',
    ]) {
      t.ok(
        m[k].includes('Pacioli'),
        `${lang} ${k}: says Pacioli leaves its own out`
      );
      t.ok(m[k].includes('{code}'), `${lang} ${k}: names the account`);
    }
  }
  const pl = words('pl');
  for (const f of ['one', 'few', 'many', 'other'])
    t.ok(pl[`citReturn.cap.exchangeLeftOut.${f}`], `pl: ${f}`);
  t.end();
});

test('fx111 3: the view knows the left-out rows and counts the entries', async (t) => {
  const c = await import('../src/lib/citReturn');
  const s = await import('../gallery/sample/citReturn');
  const v = c.interestCapView(s.INTEREST_CAP_FX);
  t.deepEqual(
    v.rows.filter((r) => !r.key).map((r) => r.id),
    [],
    'every row has the page’s words'
  );
  t.equal(v.exchangeEntries, 2);
  // Product/UX S3-1: the main rows read as r188's subtraction, each
  // breakdown indented under its own main row.
  t.deepEqual(
    v.rows.map((r) => (r.sub ? `  ${r.id}` : r.id)),
    [
      'profit',
      'interestExpense',
      '  interestAccountsTotal',
      '  exchangeLosses',
      'interestIncome',
      '  interestIncomeAccountsTotal',
      '  exchangeGains',
      'netInterest',
      'depreciation',
      'base',
      'cap',
      'over',
    ]
  );
  const gainsOnly = c.interestCapView({
    ...s.INTEREST_CAP_FX,
    rows: s.INTEREST_CAP_FX.rows!.filter(
      (r) => r.id !== 'interestAccountsTotal' && r.id !== 'exchangeLosses'
    ),
  });
  t.deepEqual(
    gainsOnly.rows.filter((r) => r.sub).map((r) => r.id),
    ['interestIncomeAccountsTotal', 'exchangeGains'],
    'one side only: its breakdown alone'
  );
  t.equal(c.interestCapView(s.INTEREST_CAP_OVER).exchangeEntries, 0);
  t.end();
});
