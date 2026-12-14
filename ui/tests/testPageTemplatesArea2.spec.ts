/**
 * Task ga2 (G3 area 2, issue 144): the sales and purchases lists, Overdue,
 * a party's statement, contacts and a lead's page on their templates
 * (docs/design.md, Page templates).
 *
 * - A statement pages by 50, as the Report template's ledger: each page
 *   after the first opens with Brought forward, the view's running balance
 *   on the line before it; each page before the last ends with Carried
 *   forward, the view's balance on its own last line; the last page ends
 *   with the view's closing balance (lead's OK on Q1). Nothing is added up
 *   in the page.
 * - A period with nothing in it says so; one with a balance keeps its table.
 * - A lead's page is a place to go back to, named by the lead.
 *
 * Synthetic only: no server, the API stubbed.
 */
import test from 'tape';
import {
  STATEMENT_PAGE_SIZE,
  statementIsEmpty,
  statementPage,
} from '../src/lib/statement';
import type { StatementLine } from '../src/lib/statement';
import { PAGE_WIDTHS } from '../src/lib/nav';

/** n synthetic lines, each +10.00 on an opening of 5.00. */
function lines(n: number): StatementLine[] {
  return Array.from({ length: n }, (_, i) => ({
    date: '2026-11-01',
    schemaName: 'SalesInvoice',
    name: `SINV-${1001 + i}`,
    kind: 'Invoice',
    against: null,
    amount: '10.00',
    balance: `${5 + 10 * (i + 1)}.00`,
    foreign: null,
  }));
}

test('task ga2 (Q1): a statement pages by 50, each page carried and brought forward at the view’s own balances', (t) => {
  t.equal(STATEMENT_PAGE_SIZE, 50, '50 lines a page (the Report template)');
  const all = lines(120);
  const s = { opening: '5.00', closing: '1205.00', lines: all };
  const p1 = statementPage(s, 1);
  const p2 = statementPage(s, 2);
  const p3 = statementPage(s, 3);
  t.deepEqual(
    [
      p1.opening,
      p1.broughtForward,
      p1.lines.length,
      p1.carriedForward,
      p1.closing,
    ],
    ['5.00', null, 50, all[49].balance, null],
    'page 1: the opening balance, 50 lines, carried forward at line 50’s balance'
  );
  t.deepEqual(
    [
      p2.opening,
      p2.broughtForward,
      p2.start,
      p2.lines[0].name,
      p2.carriedForward,
      p2.closing,
    ],
    [null, all[49].balance, 50, 'SINV-1051', all[99].balance, null],
    'page 2: brought forward at the balance of the line before it, carried forward at its own last'
  );
  t.deepEqual(
    [p3.broughtForward, p3.lines.length, p3.carriedForward, p3.closing],
    [all[99].balance, 20, null, '1205.00'],
    'the last page: brought forward, its 20 lines, then the view’s closing balance'
  );
  t.equal(
    p2.broughtForward,
    p1.carriedForward,
    'each page’s brought forward is the page before’s carried forward'
  );
  t.deepEqual(
    [
      statementPage(s, 9).start,
      statementPage(s, 0).start,
      statementPage(s, NaN).start,
    ],
    [100, 0, 0],
    'a page past the end is the last; junk is page 1'
  );
  t.end();
});

test('task ga2 (Q1): one page or none: opening, the lines, closing, nothing carried', (t) => {
  const one = statementPage(
    { opening: '5.00', closing: '35.00', lines: lines(3) },
    1
  );
  t.deepEqual(
    [
      one.opening,
      one.broughtForward,
      one.lines.length,
      one.carriedForward,
      one.closing,
    ],
    ['5.00', null, 3, null, '35.00']
  );
  const exactly = statementPage(
    { opening: '5.00', closing: '505.00', lines: lines(50) },
    1
  );
  t.deepEqual(
    [exactly.carriedForward, exactly.closing],
    [null, '505.00'],
    '50 lines exactly: one page, ending at the closing balance'
  );
  const none = statementPage(
    { opening: '7.00', closing: '7.00', lines: [] },
    1
  );
  t.deepEqual(
    [none.opening, none.lines.length, none.closing],
    ['7.00', 0, '7.00'],
    'no lines: the opening and closing balances'
  );
  t.end();
});

test('task ga2: a period with nothing in it is empty; a balance with no lines is not', (t) => {
  t.deepEqual(
    [
      statementIsEmpty({ opening: '0.00', closing: '0.00', lines: [] }),
      statementIsEmpty({ opening: '0.00', closing: '0.00' }),
      statementIsEmpty({ opening: '7.00', closing: '7.00', lines: [] }),
      statementIsEmpty({ opening: '0.00', closing: '0.00', lines: lines(1) }),
    ],
    [true, true, false, false]
  );
  t.end();
});

test('task ga2: a lead’s page is 72 rem (the Document template)', (t) => {
  t.equal(PAGE_WIDTHS.lead, '72');
  t.end();
});

test('task ga2: a contact opened from a lead’s page goes back to the lead, by its name', async (t) => {
  if (typeof navigator === 'undefined')
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { language: 'en' },
    });
  const { createMemoryHistory, createRouter } = await import('vue-router');
  const { openedFrom } = await import('../src/lib/backLink');
  const page = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/leads/:name', name: 'lead', component: page },
      { path: '/contacts', name: 'contacts', component: page },
    ],
  });
  const lead = 'Nguyễn Thị Lan (sample lead)';
  await router.push({ name: 'contacts', query: { party: 'Lan Sample' } });
  // The app's hash history keeps the previous address as `back`; the
  // tests' memory history keeps no state, so it is set as the hash history
  // would (as task ga1's spec does).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (router.options.history as any).state = {
    back: `/leads/${encodeURIComponent(lead)}`,
  };
  const back = openedFrom(router, router.currentRoute.value.fullPath);
  t.deepEqual(
    back && [router.resolve(back.to).name, back.label],
    ['lead', lead],
    'back to the lead’s page, named by the lead'
  );
  t.end();
});
