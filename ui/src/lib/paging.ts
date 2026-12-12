/**
 * G3 S1: a long list, a page at a time, by the route's `?page=`.
 *
 * Paging the rows is the page's own job: it reads the page with `pageOf`
 * and shows `pageRows` (or asks the server for that page). Pager
 * (components/ui/Pager.vue) only says where you are and links to the page
 * either side, keeping the rest of the address (the filters).
 */
import type { LocationQuery, LocationQueryRaw } from 'vue-router';

/** Rows a page shows, unless the page says otherwise. */
export const PAGE_SIZE = 25;

/** How many pages `total` rows make: at least one. */
export function pageCount(total: number, size = PAGE_SIZE): number {
  const n = Number.isFinite(total) && total > 0 ? total : 0;
  const s = Number.isFinite(size) && size >= 1 ? Math.floor(size) : PAGE_SIZE;
  return Math.max(1, Math.ceil(n / s));
}

/**
 * The page `?page=` asks for: a whole number from 1 to the last page.
 * Anything else (missing, junk, 0, past the end) is page 1.
 */
export function pageOf(
  value: LocationQuery[string] | undefined,
  total: number,
  size = PAGE_SIZE
): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== 'string' || !/^[1-9]\d{0,8}$/.test(raw)) return 1;
  const n = Number(raw);
  return n <= pageCount(total, size) ? n : 1;
}

/** The first and last row of `page`, counted from 1 ("26–50 of 86"). */
export function rangeOf(
  page: number,
  total: number,
  size = PAGE_SIZE
): { first: number; last: number } {
  if (!(total > 0)) return { first: 0, last: 0 };
  const p = Math.min(Math.max(1, Math.floor(page)), pageCount(total, size));
  return { first: (p - 1) * size + 1, last: Math.min(total, p * size) };
}

/** The rows `page` shows, for a page that has every row. */
export function pageRows<T>(
  rows: readonly T[],
  page: number,
  size = PAGE_SIZE
): T[] {
  const p = Math.min(
    Math.max(1, Math.floor(page)),
    pageCount(rows.length, size)
  );
  return rows.slice((p - 1) * size, p * size);
}

/**
 * The address's query for `page`, every other value kept. Page 1 has no
 * `page` (the list's own address).
 */
export function pageQuery(
  query: LocationQuery,
  page: number
): LocationQueryRaw {
  const { page: _drop, ...rest } = query;
  void _drop;
  return page > 1 ? { ...rest, page: String(page) } : rest;
}
