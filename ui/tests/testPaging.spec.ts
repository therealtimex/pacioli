/**
 * G3 S1: a long list, a page at a time (ui/src/lib/paging.ts, used by
 * components/ui/Pager.vue). The page comes from `?page=`; anything that
 * isn't a page of this list is page 1, and moving keeps the filters.
 */
import test from 'tape';
import {
  PAGE_SIZE,
  pageCount,
  pageOf,
  pageQuery,
  pageRows,
  rangeOf,
} from '../src/lib/paging';

test('paging G3 S1: pages, the page asked for, the range, the rows and the address', (t) => {
  t.equal(PAGE_SIZE, 25, '25 rows a page unless the page says otherwise');
  t.deepEqual(
    [0, 1, 25, 26, 86, -3, NaN].map((n) => pageCount(n)),
    [1, 1, 1, 2, 4, 1, 1],
    'pages: at least one; 86 rows are 4 pages'
  );
  t.equal(pageCount(86, 50), 2, 'another page size');

  t.deepEqual(
    [
      undefined,
      null,
      '',
      '2',
      '4',
      '5',
      '0',
      '-1',
      '2.5',
      'abc',
      '02',
      ['3', '1'],
    ].map((q) => pageOf(q as string | null | undefined, 86)),
    [1, 1, 1, 2, 4, 1, 1, 1, 1, 1, 1, 3],
    'a whole page number within the list is kept; missing, junk, 0, a leading 0 or past the end is page 1; a repeated value takes the first'
  );
  t.equal(pageOf('99999999999999', 86), 1, 'an absurd number is page 1');

  t.deepEqual(rangeOf(1, 86), { first: 1, last: 25 }, 'page 1: 1–25');
  t.deepEqual(
    rangeOf(4, 86),
    { first: 76, last: 86 },
    'the last page ends at the total'
  );
  t.deepEqual(
    rangeOf(9, 86),
    { first: 76, last: 86 },
    'past the end: the last page'
  );
  t.deepEqual(rangeOf(1, 0), { first: 0, last: 0 }, 'an empty list');

  const rows = Array.from({ length: 86 }, (_, i) => i + 1);
  t.deepEqual(
    pageRows(rows, 2).slice(0, 2),
    [26, 27],
    'page 2 starts at row 26'
  );
  t.equal(pageRows(rows, 4).length, 11, 'the last page has the rest');
  t.equal(pageRows([], 3).length, 0, 'no rows, no page');

  t.deepEqual(
    pageQuery({ from: '2026-01-01', status: 'approved', page: '2' }, 3),
    { from: '2026-01-01', status: 'approved', page: '3' },
    'another page keeps the filters'
  );
  t.deepEqual(
    pageQuery({ from: '2026-01-01', page: '3' }, 1),
    { from: '2026-01-01' },
    'page 1 is the list’s own address: no page'
  );
  t.end();
});
