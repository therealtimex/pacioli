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
 *   keyboard user isn't left at the top of the document.
 */
import { focusAfter } from './focusHeading';

/** The code `handleError` puts in front of a server's message. */
const CODE = /^[A-Z][A-Z0-9_]*:\s*/;

/** Whether a read failed because the record isn't there. */
export const isNotFound = (error: string) => /^NOT_FOUND:/.test(error);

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

/** Try again: read again, then focus the page's title if it loaded. */
export async function retryThenFocus(
  load: () => Promise<unknown>,
  loaded: () => boolean
): Promise<void> {
  await load();
  if (loaded() && typeof document !== 'undefined') void focusAfter('main h1');
}
