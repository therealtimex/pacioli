/**
 * Issue 354: why a request no longer covers its draft, when the two contents
 * prove it. Two causes used to read as an edit, or as an earlier document
 * that isn't posted: an update of Pacioli after which approvals cover more,
 * and an exchange rate that other entries moved. Issue 404: and a goods return
 * that this version posts with a difference that earlier ones didn't have, or
 * (issue 379) at another value.
 *
 * Only words and the pages read this. Whether an approval covers a draft is
 * `contentMatches` alone, and nothing here is stored, hashed or signed.
 */
import type { Fyo } from 'fyo';
import {
  withBatchesOf,
  withoutFieldsSince,
} from 'models/posting/postingContent';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { ModelNameEnum } from 'models/types';
import type { QueryFilter } from 'utils/db/types';
import { contentMatches, documentContentOf, onlyCostMoved } from './approvals';
import { leftCause } from './lessLeft';
import { canonical } from './store';
import type {
  StaleCause,
  StaleCustomer,
  StaleDates,
  StaleExemption,
  StaleLeft,
  StaleRest,
} from './viewTypes';

export type {
  StaleCause,
  StaleCustomer,
  StaleDates,
  StaleExemption,
  StaleLeft,
  StaleRest,
};

type Content = Record<string, unknown>;

/** The date printed on the invoice: `{signed}` in the request, `{now}`. */
const WORDS: Record<StaleCause, string> = {
  ASKED_BEFORE_NUMBERS:
    "It was asked for before v0.4.49. Since then an approval also covers the VAT invoice's series and number, and this one doesn't. Nobody edited the document",
  NUMBERS_NOT_COVERED:
    "The approval doesn't cover the VAT invoice's series and number: it was asked for before v0.4.49, or they were entered afterwards. Nothing else changed",
  ASKED_BEFORE_DATE:
    "It was asked for before v0.4.69. Since then an approval also covers the date printed on the invoice ({now}), and this one doesn't. Nobody edited the document",
  DATE_NOT_COVERED:
    "The approval doesn't cover the date printed on the invoice ({now}): it was asked for before v0.4.69, or the date was entered afterwards. Nothing else changed",
  DATE_CHANGED:
    'The date printed on the invoice was changed after the request, from {signed} to {now}. Nothing else changed',
  DATE_REMOVED:
    'The date printed on the invoice ({signed}) was taken off after the request. Nothing else changed',
  ASKED_BEFORE_GOODS_BATCH:
    "It was asked for before v0.4.90. Since then an approval also covers which batch of the goods each line is for, and this one doesn't. Nobody edited the document",
  ASKED_BEFORE_ORIGIN:
    "It was asked for before v0.4.90. Since then an approval also covers which goods receipt or shipment the document was made from, which batch of the goods each line is for and which lines are free, and this one doesn't. Nobody edited the document",
  ASKED_BEFORE_REMITTANCE:
    "It was asked for before v0.4.90. Since then an approval also covers the year whose profit the entry remits and the day the tax office was notified, and this one doesn't. Nobody edited the entry",
  GOODS_BATCH_NOT_COVERED:
    "The approval doesn't cover which batch of the goods each line is for: it was asked for before v0.4.90, or that batch was entered after the request",
  GOODS_BATCH_CHANGED:
    'The batch of the goods on a line was changed, or taken off, after the request. Nothing else changed',
  EXEMPTION_NOT_COVERED:
    "The approval doesn't cover that the sale counts as exempt from sales tax ({now}): it was asked for before v0.4.71, or the sale came to count so afterwards. Nothing else changed",
  EXEMPTION_CHANGED:
    "The certificate of the customer's sales tax exemption changed after the request, from {signed} to {now}. Nothing else changed",
  EXEMPTION_REMOVED:
    "At the request the sale counted as exempt from sales tax ({signed}), and it doesn't any more. Nothing else changed",
  CUSTOMER_EXEMPTION_CHANGED:
    "The sale still has {sale}, but {customer}'s sales tax exemption has changed, from {before} to {now}",
  EXEMPTION_ASKED_AGAIN:
    "It was asked for again, as {askedAgain}, after {customer}'s sales tax exemption had changed. Only the newer request counts",
  ACCOUNT_RATE_MOVED:
    "Nobody edited the document. A line without exchangeRate goes at its account's rate, and entries posted or cancelled since the request changed that rate",
  RETURN_COST_NEW:
    "Nobody edited the document. It was asked for with an earlier version of Pacioli, and this version posts this goods return differently: the goods stood in the books at another cost than the receipt's price, and that difference now goes to the cost of the goods sold or used. Earlier versions left it in stock or on goods received, not yet invoiced (3389)",
  RETURN_VALUE_NEW:
    'Nobody edited the document. It was asked for with an earlier version of Pacioli, and this version works out the value of the goods that go back differently',
  RETURN_GOODS_MOVED:
    'Nobody edited the document. Since the request, other documents for these goods were posted or cancelled, and what this goods return posts has changed',
  LESS_LEFT_COUNTED:
    'Nobody edited the document. It was approved before v0.4.78, when {before} was shown as open on {invoice}. {by}, which Frappe Books recorded, was not counted then: only about {now} is left, and this pays {pays}',
  LEFT_COUNTED_ANEW:
    'Nobody edited the document. What it settles of {invoice} in the books has changed: this version of Pacioli counts {by}, which Frappe Books recorded on it, or an entry on the invoice was posted or cancelled since',
  LESS_LEFT_POSTED:
    'Nobody edited the document. When it was approved, about {before} was left on {invoice}. Posted since: {by}. Now only about {now} is left, and this pays {pays}',
  REST_COUNTED_SINCE:
    "Nobody edited the document. Goods went back to the supplier since the approval ({by}). By the bill's prices they aren't on it, so still to come: {goods}. Once it is posted, the company file opens only in Pacioli {needs} or later. The page didn't say so when it was approved{same}",
  REST_COUNTED_UPDATED:
    "Nobody edited the document. It was approved in an earlier version of Pacioli. Goods went back to the supplier before this bill. By its prices they aren't on it, so still to come: {goods}. Once it is posted, the company file opens only in Pacioli {needs} or later. The page didn't say so when it was approved{same}",
  REST_COUNTED_MOVED:
    "Nobody edited the document. Other documents for its goods were posted or cancelled since the approval. Goods went back to the supplier before this bill, and by its prices they aren't on it, so still to come: {goods}. Once it is posted, the company file opens only in Pacioli {needs} or later. The page didn't say so when it was approved{same}",
  SHIPPED_AFTER_CUT:
    'Nobody edited the document. After it was approved, its order moved: a shipment, another invoice or the order itself was posted, changed or cancelled. By what the books show now, the 8% VAT rate had ended when some of its goods left',
};
/** Issue 457: the version covers more; whether the money moved is not said. */
export const coversMoreNow = (why: StaleWhy | null): boolean =>
  !!why &&
  [
    'ASKED_BEFORE_GOODS_BATCH',
    'ASKED_BEFORE_ORIGIN',
    'ASKED_BEFORE_REMITTANCE',
  ].includes(why.cause);
/** Issue 258: with the number, the date is new or another one. */
const AND_DATE =
  ". It doesn't cover the date printed on the invoice ({now}) either";
/** In one go, as a name can hold braces. */
const fillWords = (words: string, by: Record<string, string>) =>
  words.replace(/\{(\w+)\}/g, (all, k: string) => by[k] ?? all);
const isNumberCause = (cause: StaleCause) =>
  cause === 'ASKED_BEFORE_NUMBERS' || cause === 'NUMBERS_NOT_COVERED';
const certificateWords = (e: StaleExemption['now'] | undefined) =>
  e?.certificate || 'no certificate recorded';
/** A mark, in a sentence of its own words. */
export const markWords = (e: StaleCustomer['before']) =>
  e
    ? e.certificate
      ? `“${e.certificate}”`
      : 'exempt with no certificate recorded'
    : 'not exempt';
/** One to three sentences, without the last full stop. */
export const staleCauseWords = (
  cause: StaleCause,
  dates?: StaleDates,
  exemption?: StaleExemption,
  customer?: StaleCustomer,
  left?: StaleLeft,
  rest?: StaleRest
) => {
  if (rest)
    return fillWords(WORDS[cause], {
      by: rest.by.join(', '),
      goods: rest.goods.map((g) => `${g.units} × ${g.item}`).join(', '),
      needs: rest.needs,
      same: rest.isSame ? '; nothing else is different' : '',
    });
  if (left) {
    const money = (amount: string) => `${amount} ${left.currency}`;
    return fillWords(WORDS[cause], {
      invoice: left.name,
      before: money(left.before ?? left.now),
      now: money(left.now),
      pays: money(left.pays),
      by: left.by.join(', '),
    });
  }
  if (customer)
    return fillWords(WORDS[cause], {
      customer: customer.customer,
      before: markWords(customer.before),
      now: markWords(customer.now),
      sale: markWords(customer.sale),
      askedAgain: customer.newerRequest ?? '',
    });
  const [signed, now] = exemption
    ? [certificateWords(exemption.signed), certificateWords(exemption.now)]
    : [dates?.signed ?? '', dates?.now ?? ''];
  return `${WORDS[cause]}${isNumberCause(cause) && dates ? AND_DATE : ''}`
    .replace('{signed}', () => signed)
    .replace('{now}', () => now);
};

export interface StaleWhy {
  cause: StaleCause;
  dates?: StaleDates;
  exemption?: StaleExemption;
  customer?: StaleCustomer;
  left?: StaleLeft;
  rest?: StaleRest;
  /** For the posting's refusal only: what the draft's own note says now. */
  note?: string;
}
/** As `staleCauseWords`. */
export const whyWords = (why: StaleWhy) =>
  staleCauseWords(
    why.cause,
    why.dates,
    why.exemption,
    why.customer,
    why.left,
    why.rest
  );

/** For an answer or a page: both only when there is a cause. */
export const whyFields = (
  why: StaleWhy | null
): {
  staleCause?: StaleCause;
  staleDates?: StaleDates;
  staleExemption?: StaleExemption;
  staleCustomer?: StaleCustomer;
  staleLeft?: StaleLeft;
  staleRest?: StaleRest;
} =>
  why
    ? {
        staleCause: why.cause,
        ...(why.dates ? { staleDates: why.dates } : {}),
        ...(why.exemption ? { staleExemption: why.exemption } : {}),
        ...(why.customer ? { staleCustomer: why.customer } : {}),
        ...(why.left ? { staleLeft: why.left } : {}),
        ...(why.rest ? { staleRest: why.rest } : {}),
      }
    : {};

const dateOf = (c: Content | null | undefined) =>
  typeof c?.invoiceDate === 'string' ? c.invoiceDate : null;

/** `current` with the date that was signed, or without one. */
function withSignedDate(current: Content, signed: string | null): Content {
  const inner = documentContentOf(current);
  const rest = { ...inner };
  delete rest.invoiceDate;
  if (signed) rest.invoiceDate = signed;
  return inner === current ? rest : { ...current, document: rest };
}

/** Only the date printed on the invoice differs: how. */
function dateCause(
  stored: { contentHash: string; snapshot: Content },
  current: Content,
  unedited: boolean
): StaleWhy | null {
  const signed = dateOf(documentContentOf(stored.snapshot));
  const now = dateOf(documentContentOf(current));
  if (signed === now) return null;
  if (!contentMatches(stored, withSignedDate(current, signed))) return null;
  const cause = signed
    ? now
      ? 'DATE_CHANGED'
      : 'DATE_REMOVED'
    : unedited
    ? 'ASKED_BEFORE_DATE'
    : 'DATE_NOT_COVERED';
  return { cause, dates: { signed, now } };
}

/** Issue 407: only whether the sale counts as tax-exempt differs: how. */
function exemptionCause(
  stored: { contentHash: string; snapshot: Content },
  current: Content
): StaleWhy | null {
  const inner = documentContentOf(current);
  const signed = exemptionIn(documentContentOf(stored.snapshot));
  const now = exemptionIn(inner);
  if (canonical(signed) === canonical(now)) return null;
  const as: Content = { ...inner };
  delete as.customerTaxExempt;
  delete as.exemptionCertificate;
  if (signed) as.customerTaxExempt = true;
  if (signed?.certificate) as.exemptionCertificate = signed.certificate;
  if (
    !contentMatches(
      stored,
      inner === current ? as : { ...current, document: as }
    )
  )
    return null;
  const cause = !signed
    ? 'EXEMPTION_NOT_COVERED'
    : now
    ? 'EXEMPTION_CHANGED'
    : 'EXEMPTION_REMOVED';
  return { cause, exemption: { signed, now } };
}

/** Issue 457: only which batches of the goods the lines name differs. */
function batchCause(
  stored: { contentHash: string; snapshot: Content },
  current: Content,
  unedited: boolean
): StaleWhy | null {
  const inner = documentContentOf(current);
  const signed = documentContentOf(stored.snapshot);
  const as = withBatchesOf(inner, signed);
  if (!as) return null;
  if (
    !contentMatches(
      stored,
      inner === current ? as : { ...current, document: as }
    )
  )
    return null;
  if ((signed.items as Content[]).some((row) => row.batch))
    return { cause: 'GOODS_BATCH_CHANGED' };
  return {
    cause: unedited ? 'ASKED_BEFORE_GOODS_BATCH' : 'GOODS_BATCH_NOT_COVERED',
  };
}

/**
 * Issue 457: only what approvals cover since v0.4.90 is new, and nobody edited
 * the draft. One that was edited gets no cause of its own: it says so.
 */
function originCause(
  stored: { contentHash: string; snapshot: Content },
  current: Content
): StaleWhy | null {
  const inner = documentContentOf(current);
  const before = withoutFieldsSince(inner, documentContentOf(stored.snapshot));
  if (!before) return null;
  const as = inner === current ? before : { ...current, document: before };
  if (!contentMatches(stored, as)) return null;
  const isEntry = inner.schemaName === ModelNameEnum.JournalEntry;
  return { cause: isEntry ? 'ASKED_BEFORE_REMITTANCE' : 'ASKED_BEFORE_ORIGIN' };
}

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
export const staleCause = (
  ...of: Parameters<typeof whyStale>
): StaleCause | null => whyStale(...of)?.cause ?? null;

/** As `staleCause`, with the dates or the exemption it is about. */
export function whyStale(
  stored: { contentHash: string; snapshot: Content },
  current: Content,
  unedited: boolean
): StaleWhy | null {
  const signed = documentContentOf(stored.snapshot ?? {});
  if (!signed) return null;
  if (!signed.invoiceSeries && !signed.invoiceNumber) {
    // The date can be new, or another one, as well.
    const was = dateOf(signed);
    const now = dateOf(documentContentOf(current));
    const isDateOther = !!now && now !== was;
    const before = withoutNumbers(
      isDateOther ? withSignedDate(current, was) : current
    );
    if (before && contentMatches(stored, before))
      return {
        cause: unedited ? 'ASKED_BEFORE_NUMBERS' : 'NUMBERS_NOT_COVERED',
        ...(isDateOther ? { dates: { signed: was, now } } : {}),
      };
  }
  const date = dateCause(stored, current, unedited);
  if (date) return date;
  const exemption = exemptionCause(stored, current);
  if (exemption) return exemption;
  const batch = batchCause(stored, current, unedited);
  if (batch) return batch;
  const origin = unedited ? originCause(stored, current) : null;
  if (origin) return origin;
  if (
    unedited &&
    current.schemaName === ModelNameEnum.JournalEntry &&
    signed.schemaName === ModelNameEnum.JournalEntry &&
    canonical(withoutRateLessAmounts(signed)) ===
      canonical(withoutRateLessAmounts(current)) &&
    // The gain or loss account alone can differ too: no rate moved then.
    canonical(rateLessAmounts(signed)) !== canonical(rateLessAmounts(current))
  )
    return { cause: 'ACCOUNT_RATE_MOVED' };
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

/** As `whyStale`, for a request and its draft as they are now. */
export async function staleCauseNow(
  fyo: Fyo,
  stored: {
    schemaName: string;
    name: string;
    contentHash: string;
    snapshot: Content;
    requestedAt: string | null;
    id: string;
    status: string;
    decidedAt: string | null;
  },
  current: Content
): Promise<StaleWhy | null> {
  const { schemaName, name, requestedAt } = stored;
  const unedited = await savedBefore(fyo, schemaName, name, requestedAt);
  const why = whyStale(stored, current, unedited);
  if (why || !unedited || !requestedAt) return why;
  const cause = await returnCause(fyo, stored.snapshot, requestedAt, current);
  return cause ? { cause } : leftCause(fyo, stored, current);
}

/**
 * Issue 379: as `staleCauseNow`, for an unedited goods return of a batch.
 * `others`: what else the batch has that isn't posted. One of the same goods is
 * posted first, so the return can post otherwise only because of that.
 */
export async function batchReturnCause(
  fyo: Fyo,
  stored: { snapshot: Content; requestedAt: string | null },
  current: Content,
  others: Content[]
): Promise<StaleWhy | null> {
  const goodsOf = (c: Content) =>
    ((documentContentOf(c)?.items ?? []) as { item?: string }[]).map((l) =>
      String(l.item)
    );
  const mine = new Set(goodsOf(current));
  if (others.some((c) => goodsOf(c).some((g) => mine.has(g)))) return null;
  if (!stored.requestedAt) return null;
  const { snapshot, requestedAt } = stored;
  const cause = await returnCause(fyo, snapshot, requestedAt, current);
  return cause && { cause };
}

/**
 * Issue 404: a goods return to a supplier that nobody edited and that now
 * writes to one more account, the difference to the goods' cost, or (issue 379)
 * other amounts to the same accounts. No document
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
  if (await settingsSavedSince(fyo, goods, requestedAt)) return null;
  if (!(await isUpdatedSince(fyo, requestedAt))) return null;
  return now.size > then.size ? 'RETURN_COST_NEW' : 'RETURN_VALUE_NEW';
}

/** The patch whose run is the update's time (backend/patches/index.ts). */
export const RETURNS_WORKED = 'returnsWorked426';
/** Whether an earlier version asked: this file was updated since. */
async function isUpdatedSince(fyo: Fyo, at: string): Promise<boolean> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.PatchRun, {
    fields: ['created'],
    filters: { name: RETURNS_WORKED },
  })) as { created?: string | null }[];
  return Date.parse(String(row?.created ?? '')) > Date.parse(at);
}

/** Whether what a value also depends on was saved since: then it can be that. */
async function settingsSavedSince(
  fyo: Fyo,
  goods: string[],
  at: string
): Promise<boolean> {
  const modified = ['>=', new Date(at).toISOString()];
  for (const [schemaName, filters] of [
    [ModelNameEnum.Tax, { modified }],
    [ModelNameEnum.Item, { modified, name: ['in', goods] }],
    [
      'SingleValue',
      { modified, parent: ['in', ['InventorySettings', 'AccountingSettings']] },
    ],
  ] as [string, QueryFilter][])
    if (
      (await fyo.db.getAllRaw(schemaName, { fields: ['name'], filters })).length
    )
      return true;
  return false;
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
