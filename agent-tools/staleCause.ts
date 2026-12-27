/**
 * Issue 354: why a request no longer covers its draft, when the two contents
 * prove it. Two causes used to read as an edit, or as an earlier document
 * that isn't posted: an update of Pacioli after which approvals cover more,
 * and an exchange rate that other entries moved. Issue 404: and a goods return
 * that this version posts with a difference that earlier ones didn't have.
 *
 * Only words and the pages read this. Whether an approval covers a draft is
 * `contentMatches` alone, and nothing here is stored, hashed or signed.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { QueryFilter } from 'utils/db/types';
import { contentMatches, documentContentOf, onlyCostMoved } from './approvals';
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
  RETURN_COST_NEW:
    "Nobody edited the document. It was asked for with an earlier version of Pacioli, and this version posts this goods return differently: the goods stood in the books at another cost than the receipt's price, and that difference now goes to the cost of the goods sold or used. Earlier versions left it in stock or on goods received, not yet invoiced (3389)",
  RETURN_GOODS_MOVED:
    'Nobody edited the document. Since the request, other documents for these goods were posted or cancelled, and what this goods return posts has changed',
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

/** The cause for a request and its draft as they are now, or null. */
export async function staleCauseNow(
  fyo: Fyo,
  stored: {
    schemaName: string;
    name: string;
    contentHash: string;
    snapshot: Content;
    requestedAt: string | null;
  },
  current: Content
): Promise<StaleCause | null> {
  const { schemaName, name, requestedAt } = stored;
  const unedited = await savedBefore(fyo, schemaName, name, requestedAt);
  return (
    staleCause(stored, current, unedited) ??
    (unedited && requestedAt
      ? await returnCause(fyo, stored.snapshot, requestedAt, current)
      : null)
  );
}

/**
 * Issue 404: a goods return to a supplier that nobody edited and that now
 * writes to one more account, the difference to the goods' cost. No document
 * of these goods since the request: then it is the version that asked.
 */
async function returnCause(
  fyo: Fyo,
  signed: Content,
  requestedAt: string,
  current: Content
): Promise<StaleCause | null> {
  if (current.schemaName !== ModelNameEnum.PurchaseReceipt) return null;
  if (!current.isReturn || !onlyCostMoved({ snapshot: signed }, current))
    return null;
  const accounts = (c: Content) =>
    new Set(
      ((c.posting ?? []) as { account?: string }[]).map((l) =>
        String(l.account)
      )
    );
  const [then, now] = [accounts(signed), accounts(current)];
  if (!then.size || [...then].some((a) => !now.has(a))) return null;
  const goods = ((current.items ?? []) as { item?: string }[]).map((l) =>
    String(l.item)
  );
  if (await goodsMovedSince(fyo, goods, requestedAt))
    return 'RETURN_GOODS_MOVED';
  return now.size > then.size ? 'RETURN_COST_NEW' : null;
}

const STOCK = [
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.Shipment,
  ModelNameEnum.StockMovement,
];

/** Whether a stock document or bill of `goods` was posted or cancelled since. */
async function goodsMovedSince(
  fyo: Fyo,
  goods: string[],
  at: string
): Promise<boolean> {
  const since = { created: ['>=', new Date(at).toISOString()] } as QueryFilter;
  const read = async (schemaName: string, field: string, f: QueryFilter) =>
    (
      (await fyo.db.getAllRaw(schemaName, {
        fields: [field],
        filters: f,
      })) as Record<string, string>[]
    ).map((r) => r[field]);
  const its: QueryFilter = { ...since, item: ['in', goods] };
  if ((await read(ModelNameEnum.StockLedgerEntry, 'item', its)).length)
    return true;
  // Issue 301: entries that move a bill's part over the year's end, and any
  // other on the stock account: a cancelled one left no stock entry.
  const stock = fyo.singles.InventorySettings?.stockInHand as string;
  const entries = await read(
    ModelNameEnum.AccountingLedgerEntry,
    'referenceName',
    { ...since, referenceType: ModelNameEnum.JournalEntry, account: stock }
  );
  if (entries.length) return true;
  const of: [string, string[]][] = [];
  // A cancelled one's stock entries are gone: read by when it was cancelled.
  for (const schemaName of STOCK)
    of.push([
      schemaName,
      await read(schemaName, 'name', {
        cancelled: true,
        modified: since.created,
      }),
    ]);
  // A bill, a debit note or its cancelling can change what the goods cost.
  of.push([
    ModelNameEnum.PurchaseInvoice,
    await read(ModelNameEnum.AccountingLedgerEntry, 'referenceName', {
      ...since,
      referenceType: ModelNameEnum.PurchaseInvoice,
    }),
  ]);
  for (const [schemaName, names] of of) {
    const parent = ['in', [...new Set(names)]];
    const mine: QueryFilter = { parent, item: ['in', goods] };
    if (names.length && (await read(`${schemaName}Item`, 'item', mine)).length)
      return true;
  }
  return false;
}
