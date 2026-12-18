/**
 * Issue 204, Product/UX S2-1: the books of debts in a foreign currency
 * (S13-DNN, S14-DNN, S32-DN, S33-DN) are tables beside the app's sidebar at
 * 1280. On screen each foreign amount and its đồng share one cell, the đồng
 * on a second line; the PDF and CSV keep the form's fourteen columns.
 */
import test from 'tape';
import { screenColumns } from '../src/lib/accountingBooks';
import type { BookColumn } from '../src/lib/accountingBooks';
import { openGallery, watch } from './galleryPass';

const col = (key: string, code: string, foreign = false): BookColumn => ({
  key,
  code,
  label: { local: key, en: key },
  group: null,
  amount: /ebit|redit/.test(key),
  ...(foreign ? { foreign: true } : {}),
});

test('issue 204: on screen, each foreign amount carries its đồng; other books keep their columns', (t) => {
  const foreign = [
    col('description', 'D'),
    col('exchangeRate', '1'),
    col('foreignDebit', '3', true),
    col('debit', '4'),
    col('foreignCredit', '5', true),
    col('credit', '6'),
    col('foreignBalanceDebit', '7', true),
    col('balanceDebit', '8'),
    col('foreignBalanceCredit', '9', true),
    col('balanceCredit', '10'),
  ];
  t.deepEqual(
    screenColumns(foreign).map((c) => [c.key, c.pair?.key ?? '']),
    [
      ['description', ''],
      ['exchangeRate', ''],
      ['foreignDebit', 'debit'],
      ['foreignCredit', 'credit'],
      ['foreignBalanceDebit', 'balanceDebit'],
      ['foreignBalanceCredit', 'balanceCredit'],
    ],
    'four cells, each with its đồng; the đồng columns not twice'
  );
  const ledger = [
    col('description', 'D'),
    col('debit', '1'),
    col('credit', '2'),
  ];
  t.deepEqual(
    screenColumns(ledger),
    ledger,
    'a book with no foreign amounts: its columns as they are'
  );
  t.end();
});

const WORDS: Record<string, { notice: string; opening: RegExp }> = {
  en: { notice: 'Some rows to look at', opening: /^5,000,000$/ },
  vi: { notice: 'Có dòng cần xem lại', opening: /^5\.000\.000$/ },
  pl: {
    notice: 'Wiersze do sprawdzenia',
    opening: /^5[\s\u00a0\u202f]000[\s\u00a0\u202f]000$/,
  },
};

test('issue 204: beside the sidebar at 1280 (a 974 px box), the book is a table in en, vi and pl, no amount wrapped', async (t) => {
  const gallery = await openGallery(t);
  if (!gallery) return;
  const { browser, base } = gallery;
  try {
    for (const lang of ['en', 'vi', 'pl']) {
      // The page's content box at a 1280 screen, the 256 px sidebar out.
      const ctx = await browser.newContext({
        viewport: { width: 1024, height: 900 },
      });
      await ctx.addInitScript((l) => {
        localStorage.setItem('pacioli.ui.lang', l);
      }, lang);
      const page = await ctx.newPage();
      const { errors } = watch(page, base);
      await page.goto(
        `${base}/index.html?frame=1&page=accounting-book-sheet&scenario=foreign&theme=light&width=1280`
      );
      await page.waitForSelector('[data-test=book-table]');
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
      const m = await page.evaluate(() => {
        const table = document.querySelector(
          '[data-test=book-table]'
        ) as HTMLElement;
        const lines = [
          ...document.querySelectorAll(
            '[data-test=book-pair-foreign],[data-test=book-pair-dong]'
          ),
        ] as HTMLElement[];
        const opening = document.querySelector(
          '[data-test=book-row][data-kind=opening]'
        ) as HTMLElement;
        const text = (e: Element | null | undefined) =>
          (e?.textContent ?? '').trim();
        return {
          cards: table.dataset.cards,
          box: (table.parentElement as HTMLElement).clientWidth,
          wrapped: lines
            .filter(
              (e) =>
                e.getBoundingClientRect().height >
                1.5 * parseFloat(getComputedStyle(e).lineHeight)
            )
            .map(text),
          pairs: lines.length,
          letters: text(document.querySelector('[data-test=book-letters]'))
            .replace(/\s+/g, ' ')
            .trim(),
          notice: text(
            document.querySelector('[data-test=book-check-notice] p')
          ),
          openingForeign: text(
            opening?.querySelector('[data-test=book-pair-foreign]')
          ),
          openingDong: text(
            opening?.querySelector('[data-test=book-pair-dong]')
          ),
        };
      });
      t.equal(m.notice, WORDS[lang].notice, `${lang}: the page in ${lang}`);
      t.ok(
        m.box <= 980,
        `${lang}: the box is the page's at 1280 (${m.box} px)`
      );
      t.equal(m.cards, 'no', `${lang}: a table, not cards`);
      t.ok(m.pairs > 0, `${lang}: amounts in pairs (${m.pairs} lines)`);
      t.deepEqual(m.wrapped, [], `${lang}: no amount wraps`);
      t.ok(
        / 1 2 3\/4 5\/6 7\/8 9\/10$/.test(m.letters),
        `${lang}: each pair its two numbers (${m.letters})`
      );
      t.ok(
        m.openingForeign === '' && WORDS[lang].opening.test(m.openingDong),
        `${lang}: an opening in đồng only keeps it on the đồng line (${JSON.stringify(
          [m.openingForeign, m.openingDong]
        )})`
      );
      t.deepEqual(errors, [], `${lang}: no console error`);
      await ctx.close();
    }
  } finally {
    await gallery.close();
  }
  t.end();
});
