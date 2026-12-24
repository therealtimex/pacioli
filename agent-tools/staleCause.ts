/**
 * Issue 354: why a request no longer covers its draft, when the two contents
 * prove it. Two causes used to read as an edit, or as an earlier document
 * that isn't posted: an update of Pacioli after which approvals cover more,
 * and an exchange rate that other entries moved.
 *
 * Only words and the pages read this. Whether an approval covers a draft is
 * `contentMatches` alone, and nothing here is stored, hashed or signed.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { contentMatches, documentContentOf } from './approvals';
import { canonical } from './store';
import type { StaleCause } from './viewTypes';

export type { StaleCause };

type Content = Record<string, unknown>;

const WORDS: Record<StaleCause, string> = {
  ASKED_BEFORE_NUMBERS:
    "It was asked for before v0.4.49. Since then an approval also covers the VAT invoice's series and number, and this one doesn't. Nobody edited the document",
  NUMBERS_NOT_COVERED:
    "The approval doesn't cover the VAT invoice's series and number: it was asked for before v0.4.49, or they were entered afterwards. Nothing else changed",
  ACCOUNT_RATE_MOVED:
    "Nobody edited the document. A line without exchangeRate goes at its account's rate, and entries posted or cancelled since the request changed that rate",
};
/** One or two sentences, without the last full stop. */
export const staleCauseWords = (cause: StaleCause) => WORDS[cause];

/** `current` without the VAT invoice's own key; null when it has none. */
function withoutNumbers(current: Content): Content | null {
  const inner = documentContentOf(current);
  if (!inner?.invoiceSeries && !inner?.invoiceNumber) return null;
  const rest = { ...inner };
  delete rest.invoiceSeries;
  delete rest.invoiceNumber;
  return inner === current ? rest : { ...current, document: rest };
}

/** A line in a currency without a rate of its own: its account's is taken. */
const isRateLess = (l: Content) =>
  !!l.currency && !l.fxAdjustment && !(Number(l.exchangeRate ?? 0) > 0);

/** What an entry's lines without a rate come to. */
const rateLessAmounts = (content: Content) => ({
  amounts: ((content.accounts ?? []) as Content[])
    .filter((l) => !l.isExchangeDifference && isRateLess(l))
    .map((l) => [l.debit, l.credit]),
});

/** An entry's content without what its lines without a rate come to. */
function withoutRateLessAmounts(content: Content): Content {
  const lines = (content.accounts ?? []) as Content[];
  return {
    ...content,
    accounts: lines
      .filter((l) => !l.isExchangeDifference)
      .map((l) => {
        if (!isRateLess(l)) return l;
        const rest = { ...l };
        delete rest.debit;
        delete rest.credit;
        delete rest.transactionAmount;
        return rest;
      }),
  };
}

/**
 * The cause, for content that doesn't match (`contentMatches`), or null when
 * it isn't one of these. `unedited`: the draft's rows are as at the request.
 */
export function staleCause(
  stored: { contentHash: string; snapshot: Content },
  current: Content,
  unedited: boolean
): StaleCause | null {
  const signed = documentContentOf(stored.snapshot ?? {});
  if (!signed) return null;
  if (!signed.invoiceSeries && !signed.invoiceNumber) {
    const before = withoutNumbers(current);
    if (before && contentMatches(stored, before))
      return unedited ? 'ASKED_BEFORE_NUMBERS' : 'NUMBERS_NOT_COVERED';
  }
  if (
    unedited &&
    current.schemaName === ModelNameEnum.JournalEntry &&
    signed.schemaName === ModelNameEnum.JournalEntry &&
    canonical(withoutRateLessAmounts(signed)) ===
      canonical(withoutRateLessAmounts(current)) &&
    // The gain or loss account alone can differ too: no rate moved then.
    canonical(rateLessAmounts(signed)) !== canonical(rateLessAmounts(current))
  )
    return 'ACCOUNT_RATE_MOVED';
  return null;
}

/** Whether a stored document was last saved before `at`, its request. */
export async function savedBefore(
  fyo: Fyo,
  schemaName: string,
  name: string,
  at: string | null | undefined
): Promise<boolean> {
  if (!at) return false;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['modified'],
    filters: { name },
  })) as { modified?: string | null }[];
  const saved = Date.parse(String(row?.modified ?? ''));
  return Number.isFinite(saved) && saved <= Date.parse(at);
}
