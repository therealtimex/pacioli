/**
 * Task ga1 (G3 area 1, issue 131; Product/UX ga1 as-built S3-3, S3-4): one
 * record page's StateBlock, said the same way on the approval, batch,
 * document, quote, order and e-invoice pages.
 *
 * - A read that failed says it in the person's words, never with the
 *   server's code in front ("UNAVAILABLE: …" → "…"), as the inbox does.
 * - A record that isn't there (NOT_FOUND: an old link, a discarded draft)
 *   is no failure to try again: StateBlock's empty state says so in the
 *   reader's language (`page.notFound`); the back link is the way out.
 * - After Try again loads the page, focus goes to its title (the h1), so a
 *   keyboard user isn't left at the top of the document: StateBlock does it
 *   for every page (G3, ga1 follow-up 3), so the page's `@retry` is its
 *   load.
 */

/** The code `handleError` puts in front of a server's message. */
const CODE = /^[A-Z][A-Z0-9_]*:\s*/;

/** Whether a read failed because the record isn't there. */
export const isNotFound = (error: string) => /^NOT_FOUND:/.test(error);

/**
 * Task ga2 (Product/UX ga2 ask 2, S3-1): a view's refusal of a party it
 * doesn't know (NOT_FOUND on the `party` field, e.g. a typo) is no failure
 * to try again: the page says it at its party field, in the reader's
 * language, and focuses the field.
 */
export function isUnknownParty(err: unknown): boolean {
  const e = err as { code?: unknown; details?: { field?: unknown } } | null;
  return !!e && e.code === 'NOT_FOUND' && e.details?.field === 'party';
}

/** A failure's words without the code in front. */
export const errorWords = (error: string) => error.replace(CODE, '');

/** StateBlock's state for a page that reads one record. */
export function recordState(
  has: boolean,
  error: string
): 'ready' | 'empty' | 'error' | 'loading' {
  if (has) return 'ready';
  if (!error) return 'loading';
  return isNotFound(error) ? 'empty' : 'error';
}
