/**
 * Issue 354: why posting would refuse a journal entry's lines on an account
 * in another currency now, for the pages that show a request (as
 * `outflowRefusal` for goods, `invoiceRefusal` for an invoice).
 *
 * The rule is the core's and nothing of it is copied: the entry keeps why its
 * lines couldn't be set (issue 342), and these are the checks its save asks
 * first, in its order. They only read. Asking, deciding and posting don't use
 * this: they try the posting itself (postingTrial.ts), and are refused as
 * before.
 */
import type { Doc } from 'fyo/model/doc';
import { BaseError } from 'fyo/utils/errors';
import {
  assertForeignLinesInDateOrder,
  ForeignCurrencyError,
  validateForeignCurrency,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import type { ForeignRefusalFacts } from 'models/baseModels/JournalEntry/foreignCurrency';
import type { JournalEntry } from 'models/baseModels/JournalEntry/JournalEntry';
import { ModelNameEnum } from 'models/types';

export interface EntryRefusal {
  /** The core's code, else ENTRY_LINES_REFUSED. */
  code: string;
  /** The core's words. */
  message: string;
  /** What they say, for the page's own words. */
  facts?: ForeignRefusalFacts;
}

/**
 * `doc` as projectForPosting gives it: its formulas ran as at posting. An
 * error that isn't one of the books' rules says nothing about the entry.
 */
export async function entryRefusal(doc: Doc): Promise<EntryRefusal | null> {
  if (
    doc.schemaName !== ModelNameEnum.JournalEntry ||
    doc.submitted ||
    doc.cancelled
  )
    return null;
  const entry = doc as JournalEntry;
  try {
    await validateForeignCurrency(entry);
    await assertForeignLinesInDateOrder(entry);
    if (entry._linesRefusal) throw entry._linesRefusal.error;
    return null;
  } catch (err) {
    if (!(err instanceof BaseError)) {
      if (err === entry._linesRefusal?.error) return null;
      throw err;
    }
    const own = err instanceof ForeignCurrencyError ? err : null;
    return {
      code: own?.code ?? 'ENTRY_LINES_REFUSED',
      message: err.message,
      ...(own?.facts ? { facts: own.facts } : {}),
    };
  }
}
