/**
 * #21, the till's writes (lead team-250d18e0), for the approval UI's till
 * pages (owner-run tills, the approver token; pos decision 3). Agents get
 * read-only till tools only.
 *
 * Every write runs in the tools' serialized queue (invoke.ts), through the
 * same call store (store.ts) under the page's `idempotencyKey`:
 * - the same key with the same body answers what it answered the first
 *   time, with `replayed: true`, concurrent repeats included (they wait in
 *   the queue, then replay);
 * - the same key with another body is refused (IDEMPOTENCY_CONFLICT);
 * - each write is one database transaction: all of it or nothing.
 * `price` and `close-preview` save nothing: they run the real write in a
 * transaction that is rolled back, so what they show is what the write
 * would do.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { isPesa } from 'fyo/utils';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { getSerialNumbers } from 'models/inventory/helpers';
import { allocateToLines } from 'models/inventory/lineAllocation';
import type { KeyedLine } from 'models/inventory/lineAllocation';
import { NOTHING_LEFT } from 'models/inventory/quantities';
import { withDbTransaction } from 'models/dbTransaction';
import {
  CountRow,
  discardTillSale,
  checkTillCashOut,
  discardCashOutEntry,
  draftCashOutEntry,
  draftTillClosingEntry,
  expectedPerMethod,
  openTillSession,
  recordClosingCount,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { takesWords, wrongSidesOf } from 'models/baseModels/Tax/wrongSide';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import { isSingaporeCompany, SgSalesCode } from 'regional/sg';
import {
  describeBatch,
  getBatch,
  requestTillSessionBatch,
  tillSectionOfBatch,
} from '../batches';
import type {
  CashOutBefore,
  CashOutLeft,
} from 'models/inventory/Point of Sale/tillSection';
import type { BatchRecord } from '../batches';
import { cashOutEntryState } from './cashOutEntry';
import { AgentToolError, toAgentToolError, fieldError } from '../errors';
import { principalKey } from '../selfApproval';
import { recordLapses } from '../lapse';
import {
  outsideBooks,
  outsideBooksOf,
  outsideBooksWords,
  returnedGoods,
} from '../redeemedReturn';
import type { OutsideBooks } from '../redeemedReturn';
import { pointsBackOf } from '../pointsBack';
import { tillReceiptModel } from '../print/tillReceiptModel';
import { printLanguage, type PrintLanguage } from '../print/language';
import { sgUncodedSold } from '../print/sgReceipt';
import {
  changedDrafts,
  changedReturnCash,
  changedReturnWords,
  heldPointsReturns,
  heldTaxSales,
  ringAgainWords,
  waitingSales,
  heldWayOut,
  inOrder,
  lapsingBatch,
  paidFor,
} from './heldPointsReturn';
import {
  ReturnChargesError,
  ReturnOverSaleError,
} from 'models/baseModels/Invoice/returnLimit';
import {
  MovedLinesError,
  ReturnNotExactError,
  waitsForLines,
} from 'models/baseModels/Invoice/returnOfMoved';
import {
  lastCloseView,
  pointsReturnInOtherSession,
  tillReturnSourceView,
} from './tillViews';
import { serialized } from '../invoke';
import { couponUsesOf, hasUseLeft } from 'models/couponUses';
import { CouponLimit, couponLimitOf, couponLimitWords } from './couponUses';
import { keepSalePrices } from './salePriced';
import { dateFromISO, moneyToString } from '../money';
import { AgentCallStore, CallHandle, hashRequest } from '../store';
import { vatCutAtTill } from '../vatCut';
import { cashierReturnSource } from './tillCashier';
import type { TillActor } from './tillCashier';
import type {
  TillCustomerRefusalCode,
  TillCustomerRefusalDetails,
} from '../viewTypes';

/** #65 P2: who a write is from in the call log (`till:<who>`). */
const whoOf = (actor: TillActor | undefined, given: unknown) =>
  actor ? `cashier:${actor.login}` : String(given ?? '');
/** #65 P2: the name written for a person (a cashier's fullName). */
const nameOf = (actor: TillActor | undefined, given: unknown) =>
  actor ? actor.fullName : String(given ?? '');

type Money = ReturnType<Fyo['pesa']>;
type Row = Record<string, unknown>;
type TillSection = Awaited<ReturnType<typeof tillSectionOfBatch>>;

/* ------------------------------------------------------------------ */
/* Codes: the core's reasons, by the page's names                      */
/* ------------------------------------------------------------------ */

/** core code or reason → [page code, HTTP status]. */
export const TILL_CODES: Record<string, [string, number]> = {
  CASHIER_REQUIRED: ['CASHIER_REQUIRED', 400],
  TILL_NOT_FOUND: ['TILL_NOT_FOUND', 404],
  TILL_SESSION_NOT_FOUND: ['SESSION_NOT_FOUND', 404],
  TILL_SESSION_OPEN: ['SESSION_OPEN', 409],
  TILL_SESSION_CLOSED: ['SESSION_NOT_OPEN', 409],
  TILL_SESSION_LOCKED: ['SESSION_LOCKED', 409],
  TILL_SESSION_NOT_COUNTED: ['SESSION_NOT_COUNTED', 409],
  TILL_SESSION_POSTED: ['SESSION_POSTED', 409],
  TILL_BATCH_APPROVED: ['BATCH_APPROVED', 409],
  CASH_ACCOUNT_IS_GROUP: ['CASH_ACCOUNT_IS_GROUP', 409],
  TILL_SESSION_DOCUMENTS: ['SESSION_DOCUMENTS', 409],
  TILL_OVER_SHORT_MISMATCH: ['OVER_SHORT_MISMATCH', 409],
  TILL_HUMAN_ONLY: ['HUMAN_ONLY', 403],
  // #65 P2 (lead r121): a cashier in another's session; the approver
  // selling in a cashier's.
  TILL_SESSION_NOT_YOURS: ['SESSION_NOT_YOURS', 403],
  TILL_SESSION_CASHIER_ONLY: ['SESSION_CASHIER_ONLY', 403],
  SUPERSEDED: ['SUPERSEDED', 409],
  TILL_PAYMENT_REFUSED: ['PAYMENT_REFUSED', 409],
  PRICE_CHANGED: ['PRICE_CHANGED', 409],
  SALE_NOT_RECORDED: ['SALE_NOT_RECORDED', 500],
  PAYMENT_MISMATCH: ['PAYMENT_MISMATCH', 400],
  DIFFERENCE_CHANGED: ['DIFFERENCE_CHANGED', 409],
  COUNT_RECORDED: ['COUNT_RECORDED', 409],
  CASH_OUT_RECORDED: ['CASH_OUT_RECORDED', 409],
  // Task w1215 item 1c: a draft that works out at another total than it
  // was saved and paid at (a refund drafted before #158).
  DRAFT_TOTAL_CHANGED: ['DRAFT_TOTAL_CHANGED', 409],
  IDEMPOTENCY_KEY_REUSED: ['IDEMPOTENCY_CONFLICT', 409],
  IDEMPOTENCY_IN_PROGRESS: ['IDEMPOTENCY_IN_PROGRESS', 409],
  CASH_ACCOUNT_MISSING: ['CASH_ACCOUNT_MISSING', 409],
  OVER_SHORT_ACCOUNT_MISSING: ['OVER_SHORT_ACCOUNT_MISSING', 409],
  INVALID_COUNT: ['INVALID_COUNT', 400],
  INVALID_CASH_OUT: ['INVALID_CASH_OUT', 400],
  IN_APPROVAL: ['IN_APPROVAL', 409],
  NOT_IN_SESSION: ['NOT_IN_SESSION', 409],
  PAYMENT_SHARED: ['PAYMENT_SHARED', 409],
  SALE_POSTED: ['SALE_POSTED', 409],
  RETURN_SOURCE_NOT_POSTED: ['RETURN_SOURCE_NOT_POSTED', 409],
  RETURN_EXCEEDS_SOLD: ['RETURN_EXCEEDS_SOLD', 409],
  RETURN_LINE_NEEDED: ['RETURN_LINE_NEEDED', 409],
  RETURN_BATCH_UNKNOWN: ['RETURN_BATCH_UNKNOWN', 409],
  RETURN_OVER_SALE: ['RETURN_OVER_SALE', 409],
  RETURN_LINES_CHANGED: ['RETURN_LINES_CHANGED', 409],
  SESSION_RETURN_WAITS: ['SESSION_RETURN_WAITS', 409],
  RETURN_NOT_EXACT: ['RETURN_NOT_EXACT', 409],
  RETURN_REDEEMED_POINTS: ['RETURN_REDEEMED_POINTS', 409],
  RETURN_POINTS_SALE_TWICE: ['RETURN_POINTS_SALE_TWICE', 409],
  RETURN_PREVIEW_NEEDED: ['RETURN_PREVIEW_NEEDED', 409],
  RETURN_PREVIEW_CHANGED: ['RETURN_PREVIEW_CHANGED', 409],
  SESSION_HOLDS_POINTS_RETURN: ['SESSION_HOLDS_POINTS_RETURN', 409],
  SESSION_HOLDS_TAX_SALE: ['SESSION_HOLDS_TAX_SALE', 409],
  // Core's posting check (8220d3d2): a document of the session, or the
  // closing entry's cash out, posts to a disabled account.
  ACCOUNT_DISABLED: ['ACCOUNT_DISABLED', 409],
  // lead r47: the cash handed over (core-dev-2 r13, Payment.cashTendered).
  CASH_TENDERED_NOT_CASH: ['CASH_TENDERED_NOT_CASH', 400],
  CASH_TENDERED_SHORT: ['CASH_TENDERED_SHORT', 400],
  // lead r160 (#80 follow-up): the customer a sale names, by reason, so
  // the page never keys on the core's message ("Value missing for
  // Account" for both an unknown name and a customer without an account).
  CUSTOMER_REQUIRED: ['CUSTOMER_REQUIRED', 400],
  CUSTOMER_UNKNOWN: ['CUSTOMER_UNKNOWN', 400],
  CUSTOMER_NO_RECEIVABLE: ['CUSTOMER_NO_RECEIVABLE', 409],
  // The same for an item: the core said "Value missing for … Account".
  ITEM_UNKNOWN: ['ITEM_UNKNOWN', 400],
  // #120 L17: a Singapore till sale, price or return with an SRCA-S line.
  TILL_CUSTOMER_ACCOUNTING: ['TILL_CUSTOMER_ACCOUNTING', 409],
  TILL_ITEM_TAX_SIDE: ['TILL_ITEM_TAX_SIDE', 409],
};

/** A till refusal: the page's code, its status, the core's code kept. */
export function tillError(err: unknown): {
  status: number;
  code: string;
  message: string;
  details: Record<string, unknown>;
} {
  const e = toAgentToolError(err);
  const details = e.details ?? {};
  const key =
    (details.reason as string) || (details.coreCode as string) || e.code;
  const mapped = TILL_CODES[key] ?? TILL_CODES[e.code];
  const status = mapped
    ? mapped[1]
    : e.code === 'UNAUTHORIZED' || e.code === 'CASHIER_TOKEN_INVALID'
    ? 401
    : e.code === 'CASHIER_NOT_ALLOWED' // #65: a cashier refused here
    ? 403
    : // #95: a viewer refused here, or a person's sign-in revoked/unknown
    e.code === 'VIEWER_NOT_ALLOWED' || e.code === 'OWNER_ONLY'
    ? 403
    : e.code === 'VIEWER_TOKEN_INVALID' ||
      e.code === 'APPROVER_TOKEN_INVALID' ||
      e.code === 'SIGN_IN_UNVERIFIED'
    ? 401
    : e.code === 'NOT_FOUND'
    ? 404
    : e.code === 'FORBIDDEN'
    ? 403
    : e.code === 'CONFLICT' || e.code.startsWith('APPROVAL_')
    ? 409
    : e.code === 'EXECUTION_ERROR'
    ? 500
    : 400;
  return {
    status,
    code: mapped ? mapped[0] : e.code,
    message: e.message,
    details: { ...details, coreCode: key },
  };
}

const refuse = (code: string, message: string, extra = {}) =>
  new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    reason: code,
    ...extra,
  });

/** Check after sync, when beforeSync has added a pricing rule's free item. */
export function refuseTillFreeItems(inv: Doc): void {
  const row = ((inv.items as Doc[]) ?? []).find((item) => item.isFreeItem);
  if (!row) return;
  throw refuse(
    'PRICING_RULE_FREE_ITEMS',
    `A product-discount rule added the free item ${String(row.item)}. Till sales do not take free-item rules. Disable the rule, then price the sale again. Nothing was recorded.`,
    { field: 'lines', item: String(row.item) }
  );
}

/* ------------------------------------------------------------------ */
/* The idempotent write                                                 */
/* ------------------------------------------------------------------ */

const stores = new WeakMap<Fyo, AgentCallStore>();
const storeOf = (fyo: Fyo) => {
  let s = stores.get(fyo);
  if (!s) {
    s = new AgentCallStore(fyo);
    stores.set(fyo, s);
  }
  return s;
};

/**
 * Runs `fn` once per idempotency key, in the serialized queue: a repeat
 * (even a concurrent one) replays the stored answer with `replayed: true`.
 *
 * #65 P2 (tools-dev's read of 29ad4914, lead r121c): the key's request is
 * hashed with who acts (`cashier:<id>`, or `approver`) and the session in
 * the path, so another cashier, or another session, reusing a key is 409
 * IDEMPOTENCY_CONFLICT, never a replay of someone else's sale (nor a rerun
 * of their failed one as this one). A record stored before (hashed
 * without them, all the approver's) still replays for the approver.
 */
export function idempotentTillWrite(
  fyo: Fyo,
  op: string,
  who: string,
  body: Record<string, unknown>,
  fn: (call: CallHandle) => Promise<{
    result: Record<string, unknown>;
    reference?: { schemaName: string; name: string } | null;
  }>,
  scope: { actor?: TillActor; session: string | null } = { session: null }
): Promise<Record<string, unknown>> {
  const key = body.idempotencyKey;
  if (typeof key !== 'string' || key.length < 8 || key.length > 200) {
    return Promise.reject(
      new AgentToolError(
        'VALIDATION_ERROR',
        'idempotencyKey: required, 8 to 200 characters (made by the page, kept for its retries)',
        { field: 'idempotencyKey' }
      )
    );
  }
  const tool = `till_${op}`;
  return serialized(async () => {
    const store = storeOf(fyo);
    let requestHash = hashRequest(tool, {
      ...body,
      '#who': scope.actor ? `cashier:${scope.actor.login}` : 'approver',
      '#session': scope.session,
    });
    if (!scope.actor) {
      const prior = await store.get(key);
      if (prior && prior.requestHash === hashRequest(tool, body))
        requestHash = prior.requestHash;
    }
    const begun = await store.begin({
      key,
      tool,
      agentId: `till:${who}`,
      reason: `till ${op}`,
      requestHash,
      request: body,
    });
    if (begun.kind === 'replay') {
      return {
        replayed: true,
        ...(begun.record.response as Record<string, unknown>),
      };
    }
    try {
      const out = await fn(begun.handle);
      await store.complete(key, out.result, out.reference ?? null);
      return { replayed: false, ...out.result };
    } catch (err) {
      const e = toAgentToolError(err);
      try {
        await store.fail(key, e);
      } catch {
        // keep the original error
      }
      throw e;
    }
  });
}

class Rollback extends Error {
  constructor(public value: unknown) {
    super('rollback');
  }
}

/** Runs `fn` in a transaction that is always rolled back; returns its value. */
async function dryRun<T>(fyo: Fyo, fn: () => Promise<T>): Promise<T> {
  try {
    await withDbTransaction(fyo, async () => {
      throw new Rollback(await fn());
    });
  } catch (e) {
    if (e instanceof Rollback) return e.value as T;
    throw e;
  }
  throw new Error('unreachable');
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

const money = (fyo: Fyo, v: unknown): Money =>
  isPesa(v) ? v : fyo.pesa((v as string | number | undefined) ?? 0);

async function sessionRow(fyo: Fyo, session: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: [
      'name',
      'till',
      'cashier',
      'cashierLogin',
      'status',
      'location',
      'cashAccount',
      'openedAt',
      'closedAt',
      'batch',
    ],
    filters: { name: session },
  })) as Row[];
  if (!rows[0]) {
    throw refuse(
      'TILL_SESSION_NOT_FOUND',
      `Till session ${session} does not exist.`
    );
  }
  return rows[0];
}

function countRows(v: unknown): CountRow[] {
  return ((v as Record<string, unknown>[]) ?? []).map((r) => ({
    denomination: String(r.denomination),
    count: Number(r.count),
  })) as unknown as CountRow[];
}

/**
 * verifier-2 r64 note 1, lead r55: the till an open that names none opens.
 * With no POS profile, the company's unnamed till (null). With one, that
 * profile: once a profile exists, the unnamed till has no location and the
 * tills view doesn't show it, so a session there could neither sell stock
 * nor be closed from the page. With several, refused: name one.
 */
async function tillToOpen(fyo: Fyo, named: string | null) {
  if (named) return named;
  const profiles = (
    (await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  if (profiles.length <= 1) return profiles[0] ?? null;
  throw new AgentToolError(
    'VALIDATION_ERROR',
    `till: there are ${profiles.length} tills (${profiles.join(
      ', '
    )}); name one`,
    { field: 'till', tills: profiles }
  );
}

export async function openSession(
  fyo: Fyo,
  body: Record<string, unknown>,
  actor?: TillActor
): Promise<Record<string, unknown>> {
  return idempotentTillWrite(
    fyo,
    'open',
    whoOf(actor, body.openedBy),
    body,
    async (call) => {
      const till = await tillToOpen(fyo, (body.till as string) || null);
      const opened = await withDbTransaction(fyo, async () => {
        const o = await openTillSession(fyo, {
          till,
          cashier: nameOf(actor, body.openedBy),
          openingCount: countRows(body.openingCount),
        });
        // #65 P2: the cashier's sign-in that opened it, with the session.
        if (actor) {
          const doc = await fyo.doc.getDoc(
            ModelNameEnum.TillSession,
            o.session,
            {
              skipDocumentCache: true,
            }
          );
          await doc.setAndSync({ cashierLogin: actor.login });
        }
        return o;
      });
      await call.attach(ModelNameEnum.TillSession, opened.session);
      return {
        result: {
          session: {
            name: opened.session,
            cashAccount: opened.cashAccount,
            openingTotal: moneyToString(opened.openingTotal),
            ledgerAtOpen: moneyToString(opened.ledgerAtOpen),
            // #73: null for a till's first session (no earlier count).
            openingDifference: opened.difference
              ? moneyToString(opened.difference)
              : null,
            // #73: what it is measured against, and the close it's from.
            expectedAtOpen: opened.expectedAtOpen
              ? moneyToString(opened.expectedAtOpen)
              : null,
            expectedFrom: opened.lastClose?.session ?? null,
            lastClose: lastCloseView(opened.lastClose),
            message: opened.message,
          },
        },
        reference: {
          schemaName: ModelNameEnum.TillSession,
          name: opened.session,
        },
      };
    },
    { actor, session: null }
  );
}

/* ------------------------------------------------------------------ */
/* A sale                                                              */
/* ------------------------------------------------------------------ */

interface SaleLine {
  item: string;
  quantity: number;
  /** A return: the sale's line that comes back (1 = its first). */
  line?: number;
  rate?: string;
  discountPercent?: number;
}

function saleLines(v: unknown): SaleLine[] {
  const lines = (v as SaleLine[]) ?? [];
  if (!Array.isArray(lines) || !lines.length) {
    throw new AgentToolError('VALIDATION_ERROR', 'lines: at least one line', {
      field: 'lines',
    });
  }
  return lines;
}

/**
 * #84 (lead core2 r105 item 4): the company's today, in its zone, not the
 * machine's: a sale or return at 23:30 company time is dated that day
 * wherever the machine's clock is. Read in the caller's transaction.
 */
const today = (fyo: Fyo) => companyToday(fyo);

/**
 * lead r160 (#80 follow-up): the sale's customer, refused by reason before
 * the core's own message, which is the same ("Value missing for Account")
 * for a name that is no party and for a party without a receivable
 * account. `details`: `field: "customer"`, `customer` (as given) and
 * `tillDefault` (it is the till's default customer). The words are for
 * whoever asks: a cashier is told to ask the owner; the owner (approver)
 * is told what sets it, the agent's tools, as no page does yet.
 */
async function refuseCustomer(
  fyo: Fyo,
  session: Row,
  customer: string,
  actor: TillActor | undefined
): Promise<void> {
  const cashier = Boolean(actor);
  // Typed as the page reads them (viewTypes); tillError adds coreCode.
  const fail = (
    code: TillCustomerRefusalCode,
    words: string,
    details: Omit<TillCustomerRefusalDetails, 'reason' | 'coreCode'>
  ) => refuse(code, words, details);
  const till = (session.till as string) || null;
  const tillCustomer = till
    ? ((await fyo.getValue(ModelNameEnum.POSProfile, till, 'posCustomer')) as
        | string
        | undefined) || null
    : null;
  if (!customer.trim()) {
    throw fail(
      'CUSTOMER_REQUIRED',
      'Choose a customer.' +
        (tillCustomer
          ? ''
          : cashier
          ? ' This till has no default customer; you can ask the owner to set one.'
          : ' This till has no default customer; your agent can set one with set_till_settings (Pacioli has no page for it yet).'),
      { field: 'customer', customer, tillDefault: false }
    );
  }
  const tillDefault = tillCustomer === customer;
  const defaultWords = !tillDefault
    ? ''
    : cashier
    ? " It is this till's default customer: ask the owner to fix it or to set another default."
    : " It is this till's default customer: your agent can set another with set_till_settings (Pacioli has no page for it yet).";
  // As the invoice's account formula reads it (Invoice.ts: the party's
  // defaultAccount); read here, since the party set on a new invoice
  // doesn't run the formula until it syncs.
  const [party] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', 'defaultAccount'],
    filters: { name: customer },
  })) as { name: string; defaultAccount: string | null }[];
  if (!party) {
    throw fail(
      'CUSTOMER_UNKNOWN',
      (cashier
        ? `There is no customer named "${customer}". Check the exact name, or ask the owner to add the customer.`
        : `There is no customer named "${customer}". Check the exact name; your agent adds a customer with create_party.`) +
        defaultWords,
      { field: 'customer', customer, tillDefault }
    );
  }
  if (!party.defaultAccount) {
    throw fail(
      'CUSTOMER_NO_RECEIVABLE',
      (cashier
        ? `"${customer}" can't be sold to at the till yet: it has no receivable account. Ask the owner to set one, or sell to another customer.`
        : `"${customer}" has no receivable account, so the till can't sell to it. Your agent sets one with update_party_account; or sell to another customer.`) +
        defaultWords,
      { field: 'customer', customer, tillDefault }
    );
  }
}

/**
 * #120 L17 (the lead's decision): a Singapore till makes no customer-
 * accounting supply, in either direction. Goods under customer accounting
 * (SRCA-S, regional/sg.ts) need a tax invoice that carries the customer's
 * GST registration number [S15 §11.21; IRAS, GST: Customer Accounting for
 * Prescribed Goods, 6.2], and a till receipt says it isn't a tax invoice.
 * Such a sale is made as a sales invoice, and its refund as a credit note
 * against that invoice, which prints IRAS's statement.
 *
 * The code is recognised as the F5 (sgGstF5.ts), the receipt
 * (sgReceipt.ts) and the tax invoice (sgTaxInvoice.ts) recognise it: the
 * line's template is named SRCA-S, in a Singapore company
 * (`isSingaporeCompany`). Any other company is unchanged, a template it
 * named "SRCA-S" included. Only new writes are refused: a till sale
 * already recorded on SRCA-S stays as it is.
 */
const CUSTOMER_ACCOUNTING: SgSalesCode = 'SRCA-S';

/** The items on SRCA-S lines, once each, in line order; [] outside Singapore. */
function customerAccountingItems(fyo: Fyo, doc: Doc): string[] {
  if (!isSingaporeCompany(fyo)) return [];
  return [
    ...new Set(
      ((doc.items as Doc[] | undefined) ?? [])
        .filter((r) => r.tax === CUSTOMER_ACCOUNTING)
        .map((r) => String(r.item ?? ''))
    ),
  ];
}

/** "A", "A" and "B", "A", "B" and "C". */
const quotedList = (names: string[]) => {
  const q = names.map((x) => `"${x}"`);
  return q.length < 2
    ? q.join('')
    : `${q.slice(0, -1).join(', ')} and ${String(q.at(-1))}`;
};

/**
 * #120 L17: refuses a till sale or return with an SRCA-S line
 * (TILL_CUSTOMER_ACCOUNTING), naming its items (`details.items`). Called on
 * the built document, before its first save: the caller has written
 * nothing yet.
 */
function refuseCustomerAccounting(
  fyo: Fyo,
  doc: Doc,
  way: { sale: true } | { returnAgainst: string }
): void {
  const items = customerAccountingItems(fyo, doc);
  if (!items.length) return;
  const wayOut =
    'sale' in way
      ? 'make this sale as a sales invoice'
      : `make the refund as a credit note against the original invoice, ${way.returnAgainst}`;
  throw refuse(
    'TILL_CUSTOMER_ACCOUNTING',
    `${quotedList(items)} ${
      items.length === 1 ? 'is' : 'are'
    } under customer accounting (GST code SRCA-S). Goods under customer accounting need a tax invoice with the customer's GST registration number, which a till receipt isn't: ${wayOut}. Nothing was recorded.`,
    { field: 'lines', items, code: CUSTOMER_ACCOUNTING }
  );
}

/**
 * Issue 261: an item whose tax is for purchases, before payment is taken. The
 * sale's save refuses it too; this says it for the till, every item at once.
 */
async function refuseTaxSide(inv: Doc): Promise<void> {
  const wrong = await wrongSidesOf(inv);
  if (!wrong.length) return;
  const items = [...new Map(wrong.map((w) => [w.item, w])).values()].map(
    (w) => ({ item: w.item, tax: w.tax, takes: w.takes })
  );
  const one = items.length === 1;
  throw refuse(
    'TILL_ITEM_TAX_SIDE',
    `${quotedList(items.map((i) => i.item))} can't be sold yet: ${
      one ? 'its tax is' : 'their taxes are'
    } for purchases. ${wrong
      .filter((w, i) => wrong.findIndex((x) => x.item === w.item) === i)
      .map((w) => `Set ${w.item}'s tax to ${takesWords(w)}, not ${w.tax}`)
      .join('. ')} (update_item). The rest of the sale can be rung up without ${
      one ? 'it' : 'them'
    }. Nothing was recorded.`,
    { field: 'lines', items }
  );
}

/**
 * The items a price or sale names that don't exist, all at once, before the
 * core's own message, which names only the account it would have taken from
 * them. A line without an item is left to the core, which says so.
 */
async function refuseUnknownItems(
  fyo: Fyo,
  lines: SaleLine[],
  actor: TillActor | undefined
): Promise<void> {
  const unknown: string[] = [];
  for (const item of new Set(lines.map((l) => String(l.item ?? ''))))
    if (item.trim() && !(await fyo.db.exists(ModelNameEnum.Item, item)))
      unknown.push(item);
  if (!unknown.length) return;
  const one = unknown.length === 1;
  throw refuse(
    'ITEM_UNKNOWN',
    `There ${one ? 'is no item' : 'are no items'} named ${quotedList(
      unknown
    )}. ${
      actor
        ? `Check the exact ${one ? 'name' : 'names'}, or ask the owner to add ${
            one ? 'it' : 'them'
          }`
        : // An item added for a mistyped name would take the sale.
          `${
            one
              ? 'Check the spelling: it must be exactly as in the item list. Add it'
              : 'Check the spelling: they must be exactly as in the item list. Add one'
          } with create_item only if the owner says that it is new, with the account and tax they give`
    }. Nothing was recorded.`,
    { field: 'lines', items: unknown }
  );
}

/** The invoice of a sale, built, not saved (in the caller's transaction). */
async function buildSaleInvoice(
  fyo: Fyo,
  session: Row,
  body: Record<string, unknown>,
  actor: TillActor | undefined
): Promise<{ inv: Doc; couponLimit: CouponLimit | null }> {
  const date = body.soldAt
    ? String(body.soldAt).slice(0, 10)
    : await today(fyo);
  const customer = String(body.customer ?? '');
  await refuseCustomer(fyo, session, customer, actor);
  const lines = saleLines(body.lines);
  await refuseUnknownItems(fyo, lines, actor);
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: String(body.customer ?? ''),
    date: dateFromISO(date),
    tillSession: String(session.name),
    isPOS: true,
  });
  await inv.set('party', String(body.customer ?? ''));
  for (const l of lines) {
    // lead r122c (sandbox dogfood): the item is set on the appended row, so
    // the core's rate formula (dependsOn item) fills a rate left out, as
    // till-items shows it: the item's, or its price list's. Appended with
    // the item, the row kept rate 0 unless the quantity changed it (a
    // quantity of 1, the default, priced at 0).
    await inv.append('items', {});
    const row = (inv.items as Doc[]).at(-1)!;
    await row.set('item', l.item);
    await row.set('quantity', Number(l.quantity));
    if (l.rate !== undefined) await row.set('rate', fyo.pesa(l.rate));
    if (l.discountPercent !== undefined)
      await row.set('itemDiscountPercent', Number(l.discountPercent));
  }
  // Issue 327: a row added whole isn't validated, so its uses are counted
  // here, for the price and again for the sale, in its own transaction.
  let couponLimit: CouponLimit | null = null;
  if (body.coupon) {
    const uses = await couponUsesOf(fyo, String(body.coupon), inv.name);
    if (uses && !hasUseLeft(uses)) couponLimit = couponLimitOf(uses);
    else await inv.append('coupons', { coupons: String(body.coupon) });
  }
  if (body.redeemLoyaltyPoints) {
    await inv.set('redeemLoyaltyPoints', true);
    await inv.set('loyaltyPoints', Number(body.redeemLoyaltyPoints));
  }
  return { inv, couponLimit };
}

/**
 * What a sale prices at. The parts add up to the total, as the receipt
 * reads them (lead r46, ui-dev r33 finding 2): netTotal − discountTotal
 * (the invoice's line, rule and invoice discounts) + taxTotal −
 * loyalty.amount (the points at the value they had when it was rung up) =
 * grandTotal. #122: a discount after tax and the points carry their own
 * tax, which comes off taxTotal, so discountTotal and loyalty.amount are
 * as posted, less that tax (getCarvedTotalDiscount,
 * getPostedLoyaltyValue); otherwise the stated amounts, as before.
 */
async function pricedOf(
  fyo: Fyo,
  inv: Doc,
  coupon: unknown,
  couponLimit: CouponLimit | null
) {
  const invoice = inv as Invoice;
  await invoice.loadTaxBase();
  const lines = (inv.items as Doc[]).map((r) => ({
    item: r.item as string,
    quantity: Number(r.quantity),
    rate: moneyToString(r.rate),
    discount: moneyToString(r.itemDiscountAmount ?? fyo.pesa(0)),
    amount: moneyToString(r.amount),
    pricingRule: (r.pricingRule as string) || null,
  }));
  const applied = ((inv.coupons as Doc[]) ?? []).map(
    (c) => c.coupons as string
  );
  return {
    lines,
    netTotal: moneyToString(inv.netTotal),
    discountTotal: moneyToString(invoice.getCarvedTotalDiscount().abs()),
    taxTotal: moneyToString(
      ((inv.taxes as Doc[]) ?? []).reduce(
        (a, t) => a.add(t.amount as Money),
        fyo.pesa(0)
      )
    ),
    coupon: coupon
      ? {
          code: String(coupon),
          applied: applied.includes(String(coupon)),
          message: applied.includes(String(coupon))
            ? null
            : couponLimit
            ? couponLimitWords(couponLimit)
            : 'not applied (its rule, dates or amount)',
          // Issue 327: no use of it is left, as facts for the page.
          ...(couponLimit ? { limit: couponLimit } : {}),
        }
      : null,
    loyalty:
      inv.redeemLoyaltyPoints && inv.loyaltyProgram
        ? {
            points: Number(inv.loyaltyPoints ?? 0),
            amount: moneyToString(await invoice.getPostedLoyaltyValue()),
          }
        : null,
    grandTotal: moneyToString(inv.grandTotal),
    // Issue 258: the items at 8 % after that rate ended, before payment.
    ...(await vatCutAtTill(inv)),
  };
}

/** `price`: what the sale would be, nothing saved. */
export async function priceSale(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  return serialized(async () => {
    const s = await sessionRow(fyo, session);
    const priced = await dryRun(fyo, async () => {
      const { inv, couponLimit } = await buildSaleInvoice(fyo, s, body, actor);
      // #120 L17: refused as the sale would be, so the cashier is stopped
      // before taking payment (the sale's own check stays).
      refuseCustomerAccounting(fyo, inv, { sale: true });
      await refuseTaxSide(inv);
      await inv.sync();
      refuseTillFreeItems(inv);
      return await pricedOf(fyo, inv, body.coupon, couponLimit);
    });
    return { priced };
  });
}

async function methodRow(fyo: Fyo, method: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
    fields: ['name', 'type', 'account'],
    filters: { name: method },
  })) as { name: string; type: string; account: string | null }[];
  if (!rows[0]) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `payments: method "${method}" does not exist`,
      { field: 'payments' }
    );
  }
  return rows[0];
}

/** A Receive (sale) or Pay (refund) payment of the session. */
async function draftTillPayment(
  fyo: Fyo,
  session: Row,
  inv: Doc,
  p: { method: string; amount: string },
  type: 'Receive' | 'Pay',
  i: number,
  cashTendered: Money | null = null
): Promise<Doc> {
  const m = await methodRow(fyo, p.method);
  const till =
    m.type === 'Cash' ? String(session.cashAccount) : String(m.account ?? '');
  const pay = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: inv.party as string,
    date: inv.date as Date,
    paymentType: type,
    paymentMethod: m.name,
    ...(type === 'Receive'
      ? { account: inv.account as string, paymentAccount: till }
      : { account: till, paymentAccount: inv.account as string }),
    amount: fyo.pesa(p.amount),
    tillSession: String(session.name),
    // lead r47 (core-dev-2 r13): the cash handed over, stored, so the
    // change survives a reprint (Payment.cashChange).
    ...(cashTendered ? { cashTendered } : {}),
    ...(m.type === 'Cash'
      ? {}
      : {
          referenceId: `${String(inv.name)}-${i + 1}`,
          clearanceDate: inv.date as Date,
        }),
  });
  await pay.append('for', {
    referenceType: ModelNameEnum.SalesInvoice,
    referenceName: inv.name,
    amount: fyo.pesa(p.amount),
  });
  await pay.sync();
  return pay;
}

/** The session's shipment of a sale's stock lines (none if none). */
async function draftSaleShipment(
  fyo: Fyo,
  session: Row,
  inv: Doc
): Promise<Doc | null> {
  const stocked: Doc[] = [];
  for (const r of inv.items as Doc[]) {
    if (await fyo.getValue(ModelNameEnum.Item, r.item as string, 'trackItem'))
      stocked.push(r);
  }
  if (!stocked.length) return null;
  const shp = fyo.doc.getNewDoc(ModelNameEnum.Shipment, {
    party: inv.party as string,
    date: inv.date as Date,
    backReference: inv.name,
    tillSession: String(session.name),
  });
  for (const r of stocked) {
    // lead r46 (ui-dev r33 finding 1): the invoice line's unit, as #17
    // stores it (stock unit + the unit sold in and its factor); without
    // it a Kg item's shipment line took the default unit and was refused.
    await shp.append('items', {});
    const row = (shp.items as Doc[]).at(-1)!;
    await row.set('item', r.item as string);
    await row.set('location', session.location as string);
    // Sold in another unit (a real conversion: another unit, a factor):
    // that unit and factor; else the stock unit, factor 1. An invoice line
    // can carry the default transferUnit ("Unit") for a Kg item; the
    // shipment refuses that, so it is not copied.
    const factor = Number(r.unitConversionFactor ?? 1) || 1;
    const converted =
      Boolean(r.transferUnit) && r.transferUnit !== r.unit && factor !== 1;
    await row.set(
      'transferUnit',
      converted ? (r.transferUnit as string) : (r.unit as string)
    );
    await row.set('unitConversionFactor', converted ? factor : 1);
    await row.set('transferQuantity', 0);
    await row.set(
      'transferQuantity',
      converted ? Number(r.transferQuantity) : Number(r.quantity)
    );
    if (Number(row.quantity) !== Number(r.quantity))
      await row.set('quantity', Number(r.quantity));
    await row.set('rate', r.rate as Money);
  }
  await shp.sync();
  return shp;
}

const units = (fyo: Fyo, v: string) => fyo.pesa(v);

export async function recordSale(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  return idempotentTillWrite(
    fyo,
    'sale',
    whoOf(actor, body.draftedBy),
    body,
    async (call) => {
      const s = await sessionRow(fyo, session);
      const payments = (
        (body.payments as { method: string; amount: string }[]) ?? []
      ).map((p) => ({ method: String(p.method), amount: String(p.amount) }));
      // The cash handed over: with a cash payment only, and at least it
      // (the change is given from it).
      let cashPaid = fyo.pesa(0);
      for (const p of payments) {
        if ((await methodRow(fyo, p.method)).type === 'Cash')
          cashPaid = cashPaid.add(units(fyo, p.amount));
      }
      const given =
        body.cashTendered === undefined || body.cashTendered === null
          ? null
          : String(body.cashTendered);
      if (
        given !== null &&
        (cashPaid.isZero() || units(fyo, given).lt(cashPaid))
      ) {
        throw refuse(
          cashPaid.isZero() ? 'CASH_TENDERED_NOT_CASH' : 'CASH_TENDERED_SHORT',
          cashPaid.isZero()
            ? 'cashTendered: the sale has no cash payment; cash tendered goes with cash. Nothing was recorded.'
            : `cashTendered: ${given} is less than the ${moneyToString(
                cashPaid
              )} paid in cash. Nothing was recorded.`,
          { field: 'cashTendered' }
        );
      }
      const tendered = given !== null ? units(fyo, given) : cashPaid;
      const change = tendered.sub(cashPaid);
      const out = await withDbTransaction(fyo, async () => {
        const { inv, couponLimit } = await buildSaleInvoice(
          fyo,
          s,
          body,
          actor
        );
        // #120 L17: the lines' codes are known once built, and nothing is
        // saved yet: the invoice's save is the sale's first write.
        // Not caught: a pricing rule's free item, added at save (beforeSync).
        refuseCustomerAccounting(fyo, inv, { sale: true });
        await refuseTaxSide(inv);
        await inv.sync();
        refuseTillFreeItems(inv);
        const total = inv.grandTotal as Money;
        // Issue 327: the last use was taken since the price was shown.
        const code = String(body.coupon);
        const lost = couponLimit && {
          words: ` Coupon ${code} was not applied: ${couponLimitWords(
            couponLimit
          )}`,
          details: { coupon: { code, applied: false, limit: couponLimit } },
        };
        if (
          body.expectedGrandTotal !== undefined &&
          !total.eq(units(fyo, String(body.expectedGrandTotal)))
        ) {
          throw refuse(
            'PRICE_CHANGED',
            `The total is ${moneyToString(total)}, not ${String(
              body.expectedGrandTotal
            )} as shown: price the sale again. Nothing was recorded.${
              lost?.words ?? ''
            }`,
            { grandTotal: moneyToString(total), ...lost?.details }
          );
        }
        const paid = payments.reduce(
          (a, p) => a.add(units(fyo, p.amount)),
          fyo.pesa(0)
        );
        if (!paid.eq(total)) {
          throw refuse(
            'PAYMENT_MISMATCH',
            `The payments add up to ${moneyToString(
              paid
            )}, not the total ${moneyToString(
              total
            )} (cash net of change). Nothing was recorded.${
              lost?.words ?? ''
            }`,
            { field: 'payments', ...lost?.details }
          );
        }
        const shp = await draftSaleShipment(fyo, s, inv);
        const pays: Doc[] = [];
        // The tendered cash on the sale's first cash payment: what was
        // handed over less the other cash payments, so its cashChange is
        // the sale's change (a split tender's card part gives none).
        let tenderedOn: number | null = null;
        if (given !== null)
          for (const [i, p] of payments.entries())
            if ((await methodRow(fyo, p.method)).type === 'Cash') {
              tenderedOn = i;
              break;
            }
        for (const [i, p] of payments.entries())
          pays.push(
            await draftTillPayment(
              fyo,
              s,
              inv,
              p,
              'Receive',
              i,
              i === tenderedOn
                ? tendered.sub(cashPaid.sub(units(fyo, p.amount)))
                : null
            )
          );
        // Issue 325: what it was priced with, for the session's approval.
        await keepSalePrices(fyo, String(s.name), String(inv.name));
        // The receipt in the same transaction: if it can't be made, nothing
        // is recorded.
        const receipt = await receiptFor(fyo, String(inv.name));
        return { inv, shp, pays, receipt, coupon: lost?.details.coupon };
      });
      await call.attach(ModelNameEnum.SalesInvoice, out.inv.name as string);
      const sale = {
        invoice: out.inv.name,
        payments: out.pays.map((p) => ({
          name: p.name,
          method: p.paymentMethod,
          amount: moneyToString(p.amount),
        })),
        shipment: out.shp?.name ?? null,
        change: moneyToString(change),
        // From the stored payments (core's Payment.cashChange).
        cashChange: moneyToString(
          out.pays.reduce(
            (a, p) => a.add((p.cashChange as Money | undefined) ?? fyo.pesa(0)),
            fyo.pesa(0)
          )
        ),
        receipt: out.receipt,
        // Issue 327: sold at the full price, the coupon not applied.
        ...(out.coupon ? { coupon: out.coupon } : {}),
        ...(body.paperReceipt
          ? { paperReceipt: String(body.paperReceipt) }
          : {}),
      };
      return {
        result: { sale },
        reference: {
          schemaName: ModelNameEnum.SalesInvoice,
          name: out.inv.name as string,
        },
      };
    },
    { actor, session }
  );
}

/**
 * The receipt (lead r37): tools-dev's model (one source of truth with the
 * PDF), and the link the page prints. The cash handed over is stored on the
 * sale's cash payment (lead r47, since 8a48ff36), and the receipt reads it
 * from there, so the link carries no cashTendered and every reprint shows
 * the stored change (lead r64; tools-dev's 52ba77b2).
 */
async function receiptFor(fyo: Fyo, invoice: string) {
  return {
    pdf: `/api/view/till-receipt/${encodeURIComponent(invoice)}`,
    ...(await tillReceiptModel(fyo, invoice)),
  };
}

/* ------------------------------------------------------------------ */
/* Discard, return                                                     */
/* ------------------------------------------------------------------ */

export async function discardSale(
  fyo: Fyo,
  session: string,
  invoice: string,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  const by = nameOf(actor, body.discardedBy);
  return idempotentTillWrite(
    fyo,
    'discard',
    whoOf(actor, body.discardedBy),
    { ...body, session, invoice },
    async (call) => {
      let paidOutside: OutsideBooks[] = [];
      let ringAgain = '';
      // Issue 222: a return's sale, to name the later returns of it that
      // counted this one and now give back another figure.
      const ofSale = (await fyo.db.exists(ModelNameEnum.SalesInvoice, invoice))
        ? ((await fyo.getValue(
            ModelNameEnum.SalesInvoice,
            invoice,
            'returnAgainst'
          )) as string | null) || null
        : null;
      const out = await withDbTransaction(fyo, async () => {
        const lapsed = await lapseForRedeemedReturn(
          fyo,
          session,
          invoice,
          { agentId: by, key: call.key },
          actor
        );
        // Said to the owner at the close: the count is short by it.
        const pointsReturn = (await heldPointsReturns(fyo, session)).find(
          (r) => r.invoice === invoice
        );
        paidOutside = pointsReturn ? outsideBooks(pointsReturn) : [];
        // Issue 261: kept, so the page still says why the count is over.
        const taxSale = (await heldTaxSales(fyo, session)).find(
          (r) => r.invoice === invoice
        );
        const counted = !!(await sessionRow(fyo, session)).closedAt;
        if (taxSale) {
          const words = ringAgainWords(taxSale, counted);
          ringAgain = counted ? words : `Now ${words}.`;
        }
        return await discardTillSale(fyo, {
          session,
          invoice,
          by,
          reason: String(body.reason ?? ''),
          ...(lapsed ? { lapsed } : {}),
          ...(taxSale ? { taxSale: { ...taxSale, counted } } : {}),
          ...(pointsReturn
            ? {
                pointsReturn: {
                  ...pointsReturn,
                  ...(pointsReturn.overSale
                    ? {
                        goods: (await returnedGoods(fyo, [invoice])).get(
                          invoice
                        ),
                      }
                    : {}),
                },
              }
            : {}),
        });
      });
      const later = ofSale
        ? (await changedDrafts(fyo, session)).filter(
            (r) => r.isReturn && r.returnAgainst === ofSale
          )
        : [];
      const laterWords = later.map((r) => changedReturnWords(r)).join(' ');
      return {
        result: {
          sale: {
            invoice,
            discarded: {
              at: new Date().toISOString(),
              by,
              reason: String(body.reason ?? ''),
            },
            documents: out.discarded ?? [],
            ...(paidOutside.length
              ? { outsideBooks: paidOutside }
              : {}),
            ...(paidOutside.length || later.length || ringAgain
              ? {
                  message: `${outsideBooksWords(
                    paidOutside
                  )} ${laterWords} ${ringAgain}`.trim(),
                }
              : {}),
            ...(later.length
              ? {
                  laterReturns: later.map((r) => {
                    const cash = changedReturnCash(r);
                    return {
                      invoice: r.invoice,
                      paid: moneyToString(r.paid),
                      now: moneyToString(cash.now),
                      ...(cash.more
                        ? { handOver: moneyToString(cash.more) }
                        : {}),
                      ...(cash.less ? { short: moneyToString(cash.less) } : {}),
                      ...(r.points ? { points: r.points } : {}),
                    };
                  }),
                }
              : {}),
          },
        },
      };
    },
    { actor, session }
  );
}

/** Issue 408: said where the owner has to revoke a sign-in first. */
const SIGN_IN_FIRST = (invoice: string, signIn?: string) =>
  `The session was approved with ${String(
    signIn
  )}'s sign-in. The owner's key hadn't signed it when that was checked, so nothing posts under that approval and ${invoice} can't be discarded yet. The owner revokes that sign-in in Settings; nothing else that ${String(
    signIn
  )} approved and that isn't posted yet will post then either`;

/** Said where the session has no way out yet (heldWayOut). */
const KEY_REPLACED = (invoice: string, overSale = false) =>
  `The key in use now can't check this session's approval${
    overSale ? '' : `, and it can't be told whether the key was replaced`
  }, so its batch can't post, and ${invoice} can't be discarded. This session can't be finished yet.`;

/**
 * Task lp1 (#179, #180): a session still holding such a return can't be
 * closed: no approval may be asked for it. Says which, what was paid back,
 * what of it was too much, and the way out for the session as it stands.
 */
async function refuseHeldPointsReturn(
  fyo: Fyo,
  session: string,
  s: { status: string; batch: string | null }
) {
  const held = await heldPointsReturns(fyo, session);
  const all = held.length
    ? inOrder(held, await heldTaxSales(fyo, session))
    : held;
  for (const r of held) {
    const name = r.invoice;
    const {
      step: way,
      first,
      keyReplaced,
      leavesLocked,
      signIn,
    } = await heldWayOut(fyo, s, name, all);
    const step = {
      reject: `Reject the session's batch, discard ${name}, then close again.`,
      post: `Post the approved batch: it stops at ${name}. Then discard ${name}, and close again for a new approval.`,
      discard: leavesLocked
        ? `The key in use now can't check this session's approval, so it posts nothing. Discarding ${name} ends it, for good, but doesn't open ${leavesLocked}: that can't be discarded, so this session can't be finished yet.`
        : keyReplaced
        ? `The session was approved with an approver key that has been replaced since, so that approval posts nothing. Discard ${name}: that ends it, for good. Then close again for a new approval.`
        : `Discard ${name}, then close.`,
      after: `Discard ${String(first)} first, then ${name}, and close again.`,
      keyReplaced: KEY_REPLACED(name, r.overSale),
      signIn: `${SIGN_IN_FIRST(
        name,
        signIn
      )}. Then discard ${name}, and close again for a new approval.`,
    }[way];
    throw refuse(
      'SESSION_HOLDS_POINTS_RETURN',
      `${name} is a return of ${r.returnAgainst}${
        r.stale
          ? ` that was paid back at another figure: with the sale's other returns as they are now, it gives back ${r.stale.now}, so it can't post as it was approved.`
          : r.positive
          ? ` that was saved with a positive quantity, so its discount and tax go the wrong way and it can't post.`
          : r.overSale
          ? ` that gave back more than was paid for the goods, so it can't post.`
          : `, which was paid with loyalty points, and Pacioli can't post such a return yet.`
      } ${r.paidBack} was paid back for it${
        Number(r.tooMuch) ? `, ${r.tooMuch} of it too much` : ''
      }. ${step} What was paid back in cash will show as a shortage at the count.${outsideBooksWords(
        outsideBooks(r)
      )} Nothing was posted.`,
      {
        document: name,
        ...r,
        status: s.status,
        step: way,
        ...(first ? { first } : {}),
        ...(keyReplaced ? { keyReplaced } : {}),
        ...(leavesLocked ? { leavesLocked } : {}),
        ...(signIn ? { signIn } : {}),
      }
    );
  }
}

/**
 * Issue 384: nor one with a return that paid back what was charged, of a sale
 * whose line says less since: it posts once the owner has put the line back.
 */
async function refuseWaitingForLines(fyo: Fyo, session: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { tillSession: session, submitted: false, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; returnAgainst?: string | null }[];
  for (const { name, returnAgainst } of rows) {
    if (!returnAgainst) continue;
    const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name, {
      skipDocumentCache: true,
    });
    const words = await waitsForLines(doc as Invoice);
    if (words)
      throw refuse(
        'SESSION_RETURN_WAITS',
        `${words} Then close the session again. Nothing was posted.`,
        { invoice: name, returnAgainst }
      );
  }
}

/**
 * Issue 261: nor one holding a sale on a purchase tax, rung up before the till
 * refused it. The customer has paid and left, so it is rung up again as it
 * was: in this session while it is open, else in the next one, since a till
 * that was counted takes no more sales.
 */
async function refuseHeldTaxSale(
  fyo: Fyo,
  session: string,
  s: { status: string; batch: string | null }
) {
  const sales = await heldTaxSales(fyo, session);
  const [sale] = sales;
  if (!sale) return;
  const { invoice, item, tax } = sale;
  const held = inOrder(await heldPointsReturns(fyo, session), sales);
  const { step, first, signIn } = await heldWayOut(fyo, s, invoice, held);
  const takes = takesWords({ ...sale, side: 'sales' });
  const fix = `Set ${item}'s tax to ${takes} (update_item)`;
  const discard = {
    discard: `discard ${invoice}`,
    reject: `reject the session's batch and discard ${invoice}`,
    post: `post the approved batch, which stops at ${invoice}, and discard ${invoice}: that ends the approval`,
    after: `discard ${String(first)} first, then ${invoice}`,
    keyReplaced: '',
    signIn: `discard ${invoice} once the owner has revoked the sign-in of ${String(
      signIn
    )} in Settings (the owner's key hadn't signed it when that was checked, so nothing posts under the session's approval, nor then under anything else they approved)`,
  }[step];
  const way =
    step === 'keyReplaced'
      ? KEY_REPLACED(invoice, true)
      : s.status === 'open'
      ? `${fix}, ${discard}, and ${ringAgainWords(sale, false)}. Then close.`
      : `${fix}, ${discard}, then close again for a new approval. ${ringAgainWords(
          sale,
          true
        )}`;
  throw refuse(
    'SESSION_HOLDS_TAX_SALE',
    `${invoice} can't post: the tax of ${item}, ${tax}, is for purchases. ${way} Nothing was posted.`,
    {
      document: invoice,
      ...sale,
      status: s.status,
      step,
      ...(first ? { first } : {}),
      ...(signIn ? { signIn } : {}),
      waiting: await waitingSales(fyo, session, held),
    }
  );
}

/**
 * Task lp1 (#179, #180): an approved session can hold a return of a sale that
 * redeemed points, recorded before the till refused them. It can't post, so
 * the session would never end. The discard rule of lapse.ts applies as it
 * stands: once the batch's submit of it was refused and recorded, the batch
 * lapses, whole, and the return can be discarded. What is left needs a new
 * batch and a new approval. Returns that batch's id, or undefined for
 * anything else, which stays locked as before.
 *
 * Issue 192: the same for a return that gave back more than was paid, held
 * since before the till refused it; but not where its approver key was
 * replaced (lapsingBatch).
 *
 * Issue 261: the same for a sale on a purchase tax, once posting was refused
 * for that tax.
 *
 * Not for a cashier's sign-in: it would end an owner's approval.
 */
async function lapseForRedeemedReturn(
  fyo: Fyo,
  session: string,
  invoice: string,
  by: { agentId: string; key: string | null },
  actor?: TillActor
): Promise<string | undefined> {
  const s = await sessionRow(fyo, session);
  if (s.status !== 'approved' || !s.batch) return undefined;
  if (!(await fyo.db.exists(ModelNameEnum.SalesInvoice, invoice)))
    return undefined;
  const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice, {
    skipDocumentCache: true,
  });
  if (doc.tillSession !== session || doc.submitted || doc.cancelled)
    return undefined;
  const held = await heldPointsReturns(fyo, session);
  // Issue 192: a return over what was paid too, as it works out now.
  const own = held.find((h) => h.invoice === invoice);
  const sales = await heldTaxSales(fyo, session);
  const sale = sales.find((h) => h.invoice === invoice);
  const draft = own ?? sale;
  if (!draft) return undefined;
  if (actor) {
    throw refuse(
      'TILL_SESSION_LOCKED',
      `Till session ${session} is approved: only the owner, or their agent, can discard ${invoice} now, because that ends the approval. Nothing was discarded.`
    );
  }
  const lapsing = await lapsingBatch(
    fyo,
    String(s.batch),
    draft
  );
  if (!lapsing) {
    const { step, first, signIn } = await heldWayOut(
      fyo,
      { status: 'approved', batch: String(s.batch) },
      invoice,
      inOrder(held, sales)
    );
    if (step === 'after')
      throw refuse(
        'TILL_SESSION_LOCKED',
        `${String(
          first
        )}, in the same approved batch, comes first: its posting stops there. Once ${String(
          first
        )} is discarded, ${invoice} can be discarded too. Nothing was discarded.`
      );
    if (step === 'signIn')
      throw refuse(
        'TILL_SESSION_LOCKED',
        `${SIGN_IN_FIRST(
          invoice,
          signIn
        )}. Then ${invoice} can be discarded. Nothing was discarded.`
      );
    if (step === 'keyReplaced')
      throw refuse(
        'TILL_SESSION_LOCKED',
        `${KEY_REPLACED(
          invoice,
          !own || own.overSale
        )} Nothing was discarded.`
      );
    throw refuse(
      'TILL_SESSION_LOCKED',
      `Till session ${session} is approved, and its batch ${String(
        s.batch
      )} hasn't been refused at ${invoice} yet. Post the batch: it stops at ${invoice}, ${
        !own
          ? `a sale whose tax, ${String(sale?.tax)}, is for purchases`
          : own.stale
          ? `a return paid back at another figure: with the other returns of ${own.returnAgainst} as they are now, it gives back ${own.stale.now}`
          : own.positive
          ? 'a return that was saved with a positive quantity'
          : own.overSale
          ? 'a return that gave back more than was paid'
          : 'a return of a sale paid with loyalty points'
      }, which can't post. Then discard ${invoice}, and close the session again for a new approval. Nothing was discarded.`
    );
  }
  await recordLapses(
    fyo,
    lapsing,
    { schemaName: ModelNameEnum.SalesInvoice, name: invoice },
    by
  );
  return String(s.batch);
}

/** task rsn: a till return's reason when the cashier gives none. */
export const TILL_RETURN_REASON: Record<PrintLanguage, string> = {
  en: 'Returned at the till',
  vi: 'Trả hàng tại quầy',
  pl: 'Zwrot przy kasie',
};

/** The cashier's reason (trimmed, at most 500 characters), else the till's own. */
export function tillReturnReason(fyo: Fyo, given: unknown): string {
  const own = typeof given === 'string' ? given.normalize('NFC').trim() : '';
  if (own.length > 500) {
    throw new AgentToolError(
      'VALIDATION_ERROR',
      'returnReason: must be at most 500 characters',
      { field: 'returnReason' }
    );
  }
  if (own) return own;
  const country = fyo.singles.AccountingSettings?.country;
  return TILL_RETURN_REASON[printLanguage(typeof country === 'string' ? country : null)];
}

/**
 * Issue 464: the goods back on a shipment's rows with a batch or serial
 * numbers (`rows`, of its return document). Each such row had got all that
 * the item's lines asked, so one piece of batch L1 also put one of L2 into
 * stock. Shared by item and batch over what the shipment's returns, posted
 * and draft, left on each row. Where another batch was sent than the
 * sale names, or only some of a row's serial numbers come back, which goods
 * they are isn't known, unless nothing is left to choose: never guessed.
 */
async function batchGoodsBack(
  fyo: Fyo,
  shp: Doc,
  rows: Doc[],
  asked: { item: string; batch: string; q: number }[],
  sold: Doc[],
  source: string
): Promise<Map<Doc, { quantity: number; serialNumber?: string }>> {
  const out = new Map<Doc, { quantity: number; serialNumber?: string }>();
  if (!rows.length) return out;
  const returns = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name'],
    filters: { returnAgainst: shp.name!, cancelled: false },
  })) as { name: string }[];
  const gone = returns.length
    ? ((await fyo.db.getAllRaw(`${ModelNameEnum.Shipment}Item`, {
        fields: ['item', 'batch', 'quantity', 'serialNumber'],
        filters: { parent: ['in', returns.map((d) => d.name)] },
        orderBy: 'idx',
        order: 'asc',
      })) as Record<string, unknown>[])
    : [];
  const refuseUnknown = (item: string) => {
    throw refuse(
      'RETURN_BATCH_UNKNOWN',
      `${source}: Pacioli can't tell which goods of ${item} come back: the sale doesn't say which batch or which serial numbers. Nothing was recorded: pay nothing back yet. All that is left of ${item} can come back in one return here. For a part of it, the accountant makes the credit note, and the goods return with the batch or the serial numbers.`,
      { field: 'lines', item, returnAgainst: source }
    );
  };
  type Line = Doc | Record<string, unknown>;
  const keyOf = (r: Line) =>
    `${String(r.item)}\u0000${String(r.batch ?? '')}`;
  const serialsOf = (r: Line) =>
    getSerialNumbers(String(r.serialNumber ?? ''));
  const sent = ((shp.items as Doc[]) ?? []).filter(
    (r) => r.batch || r.serialNumber
  );
  const back = new Set(gone.flatMap(serialsOf));
  const line = (r: Line) => ({ item: keyOf(r) });
  const room = sent.map((r) => Math.abs(Number(r.quantity ?? 0)));
  const { taken: went } = allocateToLines(
    sent.map(line),
    room,
    gone
      .filter((r) => r.batch || r.serialNumber)
      .map((r) => ({
        line: line(r),
        quantity: Math.abs(Number(r.quantity ?? 0)),
      }))
  );
  const free = room.map((q, i) => q - went[i]);
  const take = sent.map(() => 0);
  const give = (rows: number[], to: KeyedLine[], q: number, item: string) => {
    const { taken } = allocateToLines(
      to,
      rows.map((i) => free[i]),
      [{ line: { item }, quantity: q }]
    );
    rows.forEach((i, k) => {
      take[i] += taken[k];
      free[i] -= taken[k];
    });
  };
  for (const item of new Set(asked.map((a) => a.item))) {
    const mine = sent.flatMap((r, i) => (r.item === item ? [i] : []));
    if (!mine.length) continue;
    const sum = (rows: Line[]) => {
      const by = new Map<string, number>();
      for (const r of rows)
        by.set(keyOf(r), (by.get(keyOf(r)) ?? 0) + Number(r.quantity ?? 0));
      return by;
    };
    const named = sum(sold.filter((r) => r.item === item));
    const lots = sum(mine.map((i) => sent[i]));
    const over = (k: string) =>
      (lots.get(k) ?? 0) - (named.get(k) ?? 0) > NOTHING_LEFT;
    const under = (k: string) =>
      (named.get(k) ?? 0) - (lots.get(k) ?? 0) > NOTHING_LEFT;
    // Sent from a batch that the sale doesn't name: then what it names and
    // wasn't all sent may have been of either.
    const other = [...lots.keys()].some(over);
    const wanted = asked
      .filter((a) => a.item === item)
      .map((a) => ({ key: keyOf({ ...a }), q: a.q }));
    let unclear = 0;
    for (const { key, q } of wanted)
      if (other && under(key)) unclear += q;
      // More than was sent of it: the rest never left, as for other goods.
      else give(mine, mine.map((i) => line(sent[i])), q, key);
    if (unclear > NOTHING_LEFT) {
      const may = mine.filter((i) => {
        const k = keyOf(sent[i]);
        return free[i] > NOTHING_LEFT && (over(k) || under(k));
      });
      if (
        new Set(may.map((i) => keyOf(sent[i]))).size > 1 &&
        unclear < may.reduce((all, i) => all + free[i], 0) - NOTHING_LEFT
      )
        refuseUnknown(item);
      give(may, may.map(() => ({ item })), unclear, item);
    }
    // Which serial numbers come back isn't known, unless all that are left do.
    for (const k of lots.keys()) {
      const its = mine.filter(
        (i) => keyOf(sent[i]) === k && serialsOf(sent[i]).length
      );
      if (
        its.some((i) => take[i] > NOTHING_LEFT) &&
        its.some((i) => free[i] > NOTHING_LEFT)
      )
        refuseUnknown(item);
    }
  }
  // The return document has the shipment's rows in order. Once a part is back,
  // it leaves out a second row of an item's serial numbers: they go with the
  // first.
  const onRow = new Map<Doc, number[]>();
  let last: Doc | undefined;
  let next = 0;
  sent.forEach((r, i) => {
    if (rows[next] && keyOf(rows[next]) === keyOf(r)) last = rows[next++];
    if (last) onRow.set(last, [...(onRow.get(last) ?? []), i]);
  });
  for (const [r, at] of onRow) {
    const taking = at.filter((i) => take[i] > NOTHING_LEFT);
    const serials = taking
      .flatMap((i) => serialsOf(sent[i]))
      .filter((n) => !back.has(n));
    out.set(r, {
      quantity: taking.reduce((sum, i) => sum + take[i], 0),
      ...(serials.length ? { serialNumber: serials.join('\n') } : {}),
    });
  }
  return out;
}

/**
 * #201 part 2: a till return as recordReturn records it (the credit note, the
 * goods back, the refund), saved in the caller's transaction. previewReturn
 * runs it in one rolled back, so the form's figures are the record's.
 */
async function buildTillReturn(
  fyo: Fyo,
  s: Row,
  source: string,
  lines: ReturnType<typeof saleLines>,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  // #65 P2 (lead r122b): a cashier returns a till sale only (any
  // session's); anything else is refused as an unknown name.
  const unknown =
    !(await fyo.db.exists(ModelNameEnum.SalesInvoice, source)) ||
    (actor && !(await cashierReturnSource(fyo, actor.login, source)));
  if (unknown) {
    throw new AgentToolError(
      'NOT_FOUND',
      `returnAgainst: sales invoice ${source} does not exist`,
      { field: 'returnAgainst' }
    );
  }
  const orig = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, source);
  // #201 part 2: read once; every points check of the till's goes by it.
  const pointsSale = Boolean(orig.redeemLoyaltyPoints);
  if (!orig.submitted || orig.cancelled) {
    throw refuse(
      'RETURN_SOURCE_NOT_POSTED',
      `${source} is not posted: a sale of this session is discarded instead, and an unposted one is returned once posted.`,
      { field: 'returnAgainst' }
    );
  }
  // #201 part 2: a return of a sale paid with points is made at the till
  // too. Singapore still refuses them (the core's rule, asked again below
  // once the return is worked out), before anything is written.
  if (pointsSale && isSingaporeCompany(fyo)) {
    throw refuse(
      'RETURN_REDEEMED_POINTS',
      `${source} was paid partly or wholly with loyalty points, and a return of such a sale isn't supported yet. Nothing was recorded: pay nothing back, and ask the owner.`,
      { field: 'returnAgainst', invoice: source }
    );
  }
  // Verdict v20 S2 (lead): none while another till session holds an
  // unposted one. This session's own earlier returns of it are counted
  // (issue 222: Invoice.pendingTillReturnsBefore, valueGivenBefore).
  const elsewhere = pointsSale
    ? (await pointsReturnInOtherSession(fyo, String(s.name), source))
        .pointsReturnInOtherSession
    : undefined;
  if (elsewhere)
    throw refuse(
      'RETURN_POINTS_SALE_TWICE',
      `${source} was paid partly or wholly with loyalty points, and till session ${elsewhere.session} has a return of it (${elsewhere.invoice}) that isn't posted yet. Post that session first, then return the rest here. Nothing was recorded: pay nothing back.`,
      {
        field: 'returnAgainst',
        invoice: source,
        earlier: elsewhere.invoice,
        session: elsewhere.session,
      }
    );
  // verifier-2 r58: no more than is left to return (posted and draft
  // returns counted, as till-return-source shows it), line by line, as the
  // return names them.
  const { source: left } = await tillReturnSourceView(fyo, {
    session: String(s.name),
    invoice: source,
  });
  const want = left.lines.map(() => 0);
  for (const l of lines) {
    const mine = left.lines.filter((x) => x.item === l.item);
    // The page had one box for an item's two lines and sent its quantity for
    // each: twice the goods came back, and twice the money. Which line it is
    // decides the price too, so it is never guessed.
    if ((l.line ?? null) === null && mine.length > 1)
      throw refuse(
        'RETURN_LINE_NEEDED',
        `${l.item} is on ${mine.length} lines of ${source}, and the request doesn't say which one comes back. Nothing was recorded: pay nothing back yet. Load the page again, then enter the return.`,
        {
          field: 'lines',
          item: l.item,
          lines: mine.map((x) => x.line),
        }
      );
    const line =
      (l.line ?? null) === null
        ? mine[0]
        : left.lines.find((x) => x.line === l.line);
    if (line && line.item !== l.item)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `lines: line ${line.line} of ${source} is ${line.item}, not ${l.item}. Nothing was recorded.`,
        { field: 'lines', item: l.item }
      );
    const i = line ? line.line - 1 : -1;
    const q = (want[i] ?? 0) + Math.abs(Number(l.quantity));
    const most = line?.returnable ?? 0;
    if (!line || q > most + NOTHING_LEFT) {
      throw refuse(
        'RETURN_EXCEEDS_SOLD',
        `${source}: ${q} × ${l.item} asked back, ${most} left to return${
          mine.length > 1 && line ? ` on line ${line.line}` : ''
        }. Nothing was recorded.`,
        {
          field: 'lines',
          item: l.item,
          ...(line ? { line: line.line } : {}),
          returnable: most,
        }
      );
    }
    want[i] = q;
  }
  // The goods back are asked of the shipment by item, and by the batch that
  // the sale's line names.
  const asked = new Map<string, { item: string; batch: string; q: number }>();
  left.lines.forEach((l, i) => {
    if (!want[i]) return;
    const batch = String((orig.items as Doc[])[i]?.batch ?? '');
    const k = `${l.item}\u0000${batch}`;
    const had = asked.get(k)?.q ?? 0;
    asked.set(k, { item: l.item, batch, q: had + want[i] });
  });
  const ret = (await (orig as Invoice).getReturnDoc()) as Doc;
  await ret.set('date', dateFromISO(await today(fyo)));
  // The core's return rows are the invoice lines its posted returns
  // left anything on, in line order (getReturnableByLine without
  // drafts > 0).
  const posted = await (orig as Invoice).getReturnableByLine();
  const lineOf = posted
    .map((q, i) => (q > 1e-9 ? i : -1))
    .filter((i) => i >= 0);
  const rows = ret.items as Doc[];
  const invRows = (orig.items as Doc[]) ?? [];
  if (
    rows.length !== lineOf.length ||
    rows.some((r, k) => r.item !== invRows[lineOf[k]]?.item)
  ) {
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${source}: the core's return has ${rows.length} lines for ${lineOf.length} returnable lines. Nothing was recorded.`,
      { field: 'lines' }
    );
  }
  for (let k = rows.length - 1; k >= 0; k--) {
    const q = want[lineOf[k]];
    if (!q) await ret.remove('items', k);
    else await rows[k].set('quantity', -q);
  }
  // #120 L17: the lines returned, with the codes getReturnDoc copied
  // from the sale; nothing is saved yet: the credit note's save below
  // is the return's first write.
  refuseCustomerAccounting(fyo, ret, { returnAgainst: source });
  await ret.set('tillSession', String(s.name));
  await ret.set('isPOS', true);
  // task rsn (lead Q1 = A): a till return states why, as every new
  // note does: the cashier's own reason, else "Returned at the till"
  // in the company's print language.
  await ret.set('returnReason', tillReturnReason(fyo, body.returnReason));
  await ret.sync().catch((err: unknown) => {
    // Issue 196: where the sale's discount isn't shared evenly, one item
    // back alone can come to money the customer owes. Never paid out.
    if (err instanceof ReturnChargesError)
      throw refuse(
        'RETURN_OVER_SALE',
        `These goods alone can't be returned: the return would come to ${
          err.amount
        } that the customer owes. Return everything left of ${source} in one return. Nothing was recorded.`,
        { returnAgainst: source }
      );
    // Issue 384: the owner puts the sale's lines back first.
    if (err instanceof MovedLinesError || err instanceof ReturnNotExactError)
      throw refuse(
        err instanceof MovedLinesError
          ? 'RETURN_LINES_CHANGED'
          : 'RETURN_NOT_EXACT',
        `${err.message} Nothing was recorded.`,
        {
          returnAgainst: source,
          ...(err instanceof MovedLinesError
            ? { canPutBack: err.canPutBack }
            : {}),
        }
      );
    if (!(err instanceof ReturnOverSaleError)) throw err;
    const { gives, most, earlier, after } = err.limit;
    throw refuse('RETURN_OVER_SALE', `${err.message} Nothing was recorded.`, {
      returnAgainst: source,
      gives: moneyToString(gives),
      most: moneyToString(most),
      ...(after?.length ? { after: after.map((r) => r.name) } : {}),
      ...(earlier && !after?.length
        ? {
            earlier: earlier.name,
            gave: moneyToString(earlier.gives),
            paid: moneyToString(earlier.paid),
          }
        : {}),
    });
  });
  // #201 part 2: what the core still refuses of such a return (its points'
  // value not known), said before anything is paid.
  const cant = pointsSale ? (ret as Invoice).redeemedReturnRefusal() : null;
  if (cant)
    throw refuse(
      'RETURN_REDEEMED_POINTS',
      `${cant} Nothing was recorded: pay nothing back.`,
      { field: 'returnAgainst', invoice: source }
    );
  // The goods back: the shipment's return, for the stock lines.
  let back: Doc | null = null;
  const shipped = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
    fields: ['name'],
    // verifier-2 r96: the sale's shipment, not a posted goods return of
    // it (getReturnDoc copies backReference onto the return).
    filters: {
      backReference: source,
      returnAgainst: null,
      submitted: true,
      cancelled: false,
    },
  })) as { name: string }[];
  if (shipped[0]) {
    const shp = await fyo.doc.getDoc(ModelNameEnum.Shipment, shipped[0].name);
    back = (await (shp as StockTransfer).getReturnDoc()) as Doc;
    await back.set('date', dateFromISO(await today(fyo)));
    const br = back.items as Doc[];
    // #66: the goods back per shipment line, as the note: each row has
    // what posted returns left on its line (getReturnDoc), less this
    // session's draft goods returns of the shipment (taken off by the
    // core's allocateToLines); the item's quantity is shared over its
    // rows in line order. Rows with a batch or serial numbers:
    // batchGoodsBack.
    const plain = (r: Doc) => !r.batch && !r.serialNumber;
    const room = br.map((r) =>
      plain(r) ? Math.abs(Number(r.quantity ?? 0)) : 0
    );
    const drafts = (await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
      fields: ['name'],
      filters: {
        returnAgainst: shp.name!,
        submitted: false,
        cancelled: false,
      },
    })) as { name: string }[];
    const draftLines = drafts.length
      ? ((await fyo.db.getAllRaw(`${ModelNameEnum.Shipment}Item`, {
          fields: [
            'item',
            'costCenter',
            'project',
            'quantity',
            'batch',
            'serialNumber',
          ],
          filters: { parent: ['in', drafts.map((d) => d.name)] },
          orderBy: 'idx',
          order: 'asc',
        })) as Record<string, unknown>[])
      : [];
    const keyed = br.map((r) => ({
      item: r.item,
      costCenter: r.costCenter,
      project: r.project,
    }));
    const { taken: inDrafts } = allocateToLines(
      keyed,
      room,
      draftLines
        .filter((r) => !r.batch && !r.serialNumber)
        .map((r) => ({
          line: r,
          quantity: Math.abs(Number(r.quantity ?? 0)),
        }))
    );
    const free = room.map((r, i) => r - inDrafts[i]);
    const { taken } = allocateToLines(
      keyed,
      free,
      [...asked.values()].map(({ item, q }) => ({
        line: { item },
        quantity: q,
      }))
    );
    const lots = await batchGoodsBack(
      fyo,
      shp,
      br.filter((r) => !plain(r)),
      [...asked.values()],
      orig.items as Doc[],
      source
    );
    for (let i = br.length - 1; i >= 0; i--) {
      const lot = lots.get(br[i]);
      const q = plain(br[i]) ? taken[i] : lot?.quantity;
      if (lot?.serialNumber) await br[i].set('serialNumber', lot.serialNumber);
      if (!q || q <= 1e-9) await back.remove('items', i);
      else await br[i].set('quantity', -Math.abs(q));
    }
    await back.set('tillSession', String(s.name));
    // #67 (lead core2-task r87): the goods go back against this
    // return's credit note, as the core's note goods returns do
    // (draftStockReturnForInvoiceReturn), not the sale getReturnDoc
    // copies. Discarding the return then finds them (discardTillSale
    // takes the session's drafts by backReference); a second return
    // of the same sale keeps its own; and at posting they take back
    // what the note has left to return, not the sale's left to ship.
    await back.set('backReference', ret.name);
    if ((back.items as Doc[]).length) await back.sync();
    else back = null;
  }
  // verifier-2 r58: as the core applies a return when it posts
  // (_applyReturnToOriginal), a return first lowers what the sale still
  // owes; only the rest is refunded. What it still owes: its stored
  // outstanding, less what this session's earlier returns of it apply
  // first (they post before this one).
  const value = (ret.grandTotal as Money).abs();
  const stored = (orig.outstandingAmount as Money | undefined) ?? fyo.pesa(0);
  let owed = stored.isNegative() ? fyo.pesa(0) : stored;
  const earlier = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'grandTotal'],
    filters: {
      returnAgainst: source,
      tillSession: String(s.name),
      submitted: false,
      cancelled: false,
    },
    orderBy: 'created',
    order: 'asc',
  })) as Row[];
  for (const e of earlier) {
    if (e.name === ret.name) continue;
    const v = fyo.pesa(e.grandTotal as string).abs();
    owed = owed.sub(owed.lt(v) ? owed : v);
  }
  const refundable = value.sub(owed.lt(value) ? owed : value);
  const refund = refundable.isZero()
    ? null
    : await draftTillPayment(
        fyo,
        s,
        ret,
        {
          method: String(body.refundMethod ?? 'Cash'),
          amount: moneyToString(refundable),
        },
        'Pay',
        0
      );
  const credited = value.sub(refundable);
  const receipt = await receiptFor(fyo, String(ret.name));
  return {
    ret,
    back,
    refund,
    credited,
    receipt,
    redeemed: pointsSale,
  };
}

/** #201 part 2: what a till return comes to, as its form shows it first. */
async function returnFigures(out: Awaited<ReturnType<typeof buildTillReturn>>) {
  const ret = out.ret as Invoice;
  return {
    total: moneyToString((ret.grandTotal as Money).abs()),
    refund: out.refund
      ? {
          method: String(out.refund.paymentMethod),
          amount: moneyToString(out.refund.amount as Money),
        }
      : null,
    creditedToAccount: moneyToString(out.credited),
    // The approval's own figures (pointsBack.ts): the points and what they
    // were worth on the sale.
    pointsBack: await (async () => {
      const back = out.redeemed ? await pointsBackOf(ret.fyo, ret) : null;
      return back ? { points: back.points, value: back.value } : null;
    })(),
  };
}

/**
 * #201 part 2 (lead): the figures the cashier confirmed (previewReturn's),
 * checked against the record; a return of a points sale is never recorded
 * without them, nor on other figures.
 */
async function assertAsPreviewed(
  fyo: Fyo,
  source: string,
  out: Awaited<ReturnType<typeof buildTillReturn>>,
  expected: unknown
) {
  const now = await returnFigures(out);
  if (expected === undefined || expected === null) {
    if (!out.redeemed) return;
    throw refuse(
      'RETURN_PREVIEW_NEEDED',
      `${source} was paid partly or wholly with loyalty points: ask for the return's figures first (return-preview), show them, and send them back as \`expected\`. Nothing was recorded.`,
      { field: 'expected', now }
    );
  }
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const e = expected as Partial<typeof now>;
  if (
    same(e.refund, now.refund) &&
    same(e.pointsBack, now.pointsBack) &&
    same(e.creditedToAccount, now.creditedToAccount)
  )
    return;
  const said = (f: Partial<typeof now>) =>
    `pay back ${
      f.refund?.amount
        ? `${fyo.format(fyo.pesa(f.refund.amount), 'Currency')} (${
            f.refund.method
          })`
        : 'nothing'
    }${f.pointsBack ? `, give back ${f.pointsBack.points} points` : ''}`;
  throw refuse(
    'RETURN_PREVIEW_CHANGED',
    `The return of ${source} now comes to: ${said(
      now
    )}; the form showed: ${said(
      e
    )}. Nothing was recorded: show the new figures and record it again.`,
    { field: 'expected', expected: e, now }
  );
}

/**
 * #201 part 2: what recordReturn would record and pay, worked out by the same
 * code in a transaction rolled back: no document, payment, points entry,
 * number or audit line is kept.
 */
export async function previewReturn(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  return serialized(async () => {
    const s = await sessionRow(fyo, session);
    const source = String(body.returnAgainst ?? '');
    const lines = saleLines(body.lines);
    const preview = await dryRun(fyo, async () =>
      returnFigures(await buildTillReturn(fyo, s, source, lines, body, actor))
    );
    return { preview: { returnAgainst: source, ...preview } };
  });
}
export async function recordReturn(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor
) {
  return idempotentTillWrite(
    fyo,
    'return',
    whoOf(actor, body.draftedBy),
    body,
    async (call) => {
      const s = await sessionRow(fyo, session);
      const source = String(body.returnAgainst ?? '');
      const lines = saleLines(body.lines);
      const out = await withDbTransaction(fyo, async () => {
        const built = await buildTillReturn(fyo, s, source, lines, body, actor);
        await assertAsPreviewed(fyo, source, built, body.expected);
        return built;
      });
      await call.attach(ModelNameEnum.SalesInvoice, out.ret.name as string);
      return {
        result: {
          sale: {
            invoice: out.ret.name,
            isReturn: true,
            returnAgainst: source,
            payments: out.refund
              ? [
                  {
                    name: out.refund.name,
                    method: out.refund.paymentMethod,
                    amount: moneyToString(out.refund.amount),
                  },
                ]
              : [],
            // The part not refunded: it lowers the customer's balance.
            creditedToAccount: moneyToString(out.credited),
            // #201 part 2: the points given back with it, at the close.
            ...(out.redeemed
              ? { pointsBack: (await returnFigures(out)).pointsBack }
              : {}),
            shipment: out.back?.name ?? null,
            receipt: out.receipt,
          },
        },
        reference: {
          schemaName: ModelNameEnum.SalesInvoice,
          name: out.ret.name as string,
        },
      };
    },
    { actor, session }
  );
}

/* ------------------------------------------------------------------ */
/* Closing                                                             */
/* ------------------------------------------------------------------ */

/**
 * Task w1215 item 1c (#158's transition): a draft of the session that works
 * out, today, at another total than the one it was saved and paid at. A
 * partial after-tax refund drafted before #158 was saved at -219.00 and
 * paid out 219.00; after the upgrade it works out at -199.00, so the close
 * posted it at -199.00 and stopped at its payment
 * (PAYMENT_REFERENCE_EXCEEDS_OUTSTANDING), half done. The close (and its
 * preview) refuses it before anything is counted or posted: cancel the
 * draft and record it again. A draft that works out at its saved total,
 * a till sale after a discounting switch-off included (#159: it keeps the
 * discounting it was sold with), is never refused.
 *
 * Task lp1 (#178): one saved at 0.00 with nothing paid, a sale paid wholly in
 * points, is checked too. A till sale keeps the value its points had
 * (Invoice.waitingTillValue), so this stops only one rung up before that was
 * kept whose saved figures don't prove it. In a session already `counted`
 * nothing can be discarded or rung up until its batch is rejected, so the way
 * out there is another.
 */
async function refuseChangedDrafts(
  fyo: Fyo,
  session: string,
  counted: boolean
) {
  for (const doc of await changedDrafts(fyo, session)) {
    const row = { name: doc.invoice };
    const { saved, now, paid } = doc;
    // Issue 222: recorded again in this session, what changes hands.
    const cash = doc.isReturn && !counted ? changedReturnCash(doc) : null;
    const cashEn = !cash
      ? ''
      : cash.more
      ? ` Recorded again, it gives back ${moneyToString(
          cash.now
        )}: the customer already has the ${moneyToString(
          paid
        )}, so hand over only ${moneyToString(cash.more)}.`
      : ` Recorded again, it gives back ${moneyToString(
          cash.now
        )}: hand over nothing. The customer already has ${moneyToString(
          cash.less ?? paid
        )} more, so the count will be short by that.`;
    const cashVi = !cash
      ? ''
      : cash.more
      ? ` Khi ghi lại, phiếu hoàn ${moneyToString(
          cash.now
        )}: khách đã nhận ${moneyToString(
          paid
        )}, nên chỉ đưa thêm ${moneyToString(cash.more)}.`
      : ` Khi ghi lại, phiếu hoàn ${moneyToString(
          cash.now
        )}: đừng đưa thêm tiền. Khách đã nhận thừa ${moneyToString(
          cash.less ?? paid
        )}, nên lần kiểm đếm sẽ thiếu đúng số đó.`;
    const [what, whatVi] = doc.isReturn
      ? ['Refund', 'Phiếu hoàn tiền']
      : ['Sale', 'Hóa đơn bán'];
    // #201 part 2 (verdict v21 S2): a points return whose points moved, its
    // money perhaps the same; its receipt says the saved number.
    const pts = doc.points;
    const onlyPoints = !!pts && now.eq(saved);
    const firstEn = onlyPoints
      ? `${what} ${row.name} was saved giving back ${pts.saved} loyalty points but gives back ${pts.now} now, so its receipt no longer matches the customer's points; its money, ${moneyToString(
          paid
        )}, is the same.`
      : `${what} ${row.name} was saved at ${moneyToString(
          saved
        )} but works out at ${moneyToString(now)} now, so the ${moneyToString(
          paid
        )} ${doc.isReturn ? 'paid out' : 'paid'} no longer matches.${
          pts
            ? ` Its loyalty points too: ${pts.now} now, not the ${pts.saved} on its receipt.`
            : ''
        }`;
    const firstVi = onlyPoints
      ? `${whatVi} ${row.name} được lưu với ${pts.saved} điểm thưởng hoàn lại nhưng nay hoàn ${pts.now} điểm, nên biên nhận không còn khớp với điểm của khách; số tiền ${moneyToString(
          paid
        )} vẫn như cũ.`
      : `${whatVi} ${row.name} được lưu với số ${moneyToString(
          saved
        )} nhưng nay tính ra ${moneyToString(now)}, nên số ${moneyToString(
          paid
        )} đã thanh toán không còn khớp.${
          pts
            ? ` Điểm thưởng cũng vậy: nay ${pts.now} điểm, không phải ${pts.saved} điểm như trên biên nhận.`
            : ''
        }`;
    throw refuse(
      'DRAFT_TOTAL_CHANGED',
      `${firstEn} ${
        counted
          ? 'This session is already counted: reject its batch, discard the draft, close the session again, and record it in the next session.'
          : 'Cancel the draft and record it again, then close the session.'
      }${
        onlyPoints && !counted
          ? ' Recorded again, it pays back the same: hand over nothing.'
          : cashEn
      }${
        // v21 follow-up: only its points moved (an earlier return of the
        // sale was discarded), its money the same: no point's value to set.
        doc.redeemsPoints && !onlyPoints
          ? ' It was paid with loyalty points, which may be worth another amount now: record it with the points or the payment it takes today. Or, if the value of a point was changed, set it back to what it was, and the session posts as it is.'
          : ''
      } Nothing was posted.` +
        ` ${firstVi} ${
          counted
            ? 'Ca này đã kiểm đếm: hãy từ chối lô của ca, hủy bản nháp, đóng ca lại, rồi ghi lại ở ca sau.'
            : 'Hãy hủy bản nháp và ghi lại, rồi đóng ca.'
        }${
          onlyPoints && !counted
            ? ' Khi ghi lại, phiếu hoàn đúng số tiền cũ: đừng đưa thêm tiền.'
            : cashVi
        }${
          doc.redeemsPoints && !onlyPoints
            ? ' Giao dịch này đã dùng điểm thưởng, nay có thể có giá trị khác: hãy ghi lại với số điểm hoặc số tiền cần trả hôm nay. Hoặc, nếu giá trị của điểm đã bị đổi, hãy đặt lại như cũ, và ca sẽ ghi sổ như hiện có.'
            : ''
        } Chưa có gì được ghi sổ.`,
      {
        document: row.name,
        isReturn: !!doc.isReturn,
        ...(counted ? { counted } : {}),
        ...(doc.redeemsPoints ? { points: String(doc.loyaltyPoints) } : {}),
        ...(pts ? { pointsBack: pts } : {}),
        saved: moneyToString(saved),
        now: moneyToString(now),
        paid: moneyToString(paid),
        ...(cash?.more ? { handOver: moneyToString(cash.more) } : {}),
        ...(cash?.less ? { short: moneyToString(cash.less) } : {}),
      }
    );
  }
}

/**
 * Issue 199: an approver's name as their sign-in has it; `shared`: the owner's
 * key, under the name set in Settings. Null: a cashier, or no name set.
 */
export type OwnName = { name: string; shared: boolean } | null;

/**
 * Issue 199: who closes it, or asks again. An approver is recorded under the
 * name they decide with, whatever was typed. The owner's key is shared on a
 * till without cashier sign-ins, so there its name stays the one typed.
 */
const closerName = (
  s: Row,
  body: Record<string, unknown>,
  actor: TillActor | undefined,
  ownName: OwnName
) =>
  !actor && ownName && (s.cashierLogin || !ownName.shared)
    ? ownName.name
    : nameOf(actor, body.closedBy);

/** Count (unless already counted the same), the closing entry, the batch. */
async function closeInTransaction(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  key: string,
  actor?: TillActor,
  /** Issue 199: the approver's own name, when their sign-in says it. */
  ownName: OwnName = null
) {
  const s = await sessionRow(fyo, session);
  await refuseHeldPointsReturn(fyo, session, {
    status: String(s.status),
    batch: (s.batch as string) || null,
  });
  await refuseHeldTaxSale(fyo, session, {
    status: String(s.status),
    batch: (s.batch as string) || null,
  });
  await refuseWaitingForLines(fyo, session);
  await refuseChangedDrafts(fyo, session, !!s.closedAt);
  const count = countRows(body.closingCount);
  const by = closerName(s, body, actor, ownName);
  // Issue 375: the cash taken out, as said now; 0 is none.
  let earlier: BatchRecord | null = null;
  let given: CashOutGiven | null = null;
  if (!s.closedAt) {
    await recordClosingCount(fyo, {
      session,
      closingCount: count,
      by,
      outsideBooks: await outsideBooksOf(fyo, session),
    });
    // #65 P2: the cashier's sign-in that counted and closed it.
    if (actor) {
      const doc = await fyo.doc.getDoc(ModelNameEnum.TillSession, session, {
        skipDocumentCache: true,
      });
      await doc.setAndSync({ closedByLogin: actor.login });
    }
  } else {
    // A re-request (a stale, rejected or stuck batch): the count stands.
    const stored = (await fyo.db.getAllRaw('ClosingCash', {
      fields: ['denomination', 'count'],
      filters: { parent: session, parentSchemaName: 'TillSession' },
    })) as { denomination: unknown; count: unknown }[];
    const same = (rows: { denomination: unknown; count: unknown }[]) =>
      rows
        .filter((r) => Number(r.count))
        .map(
          (r) =>
            `${fyo.pesa(r.denomination as string).float}×${Number(r.count)}`
        )
        .sort()
        .join(',');
    if (same(stored) !== same(count)) {
      throw refuse(
        'COUNT_RECORDED',
        `Till session ${session} was counted already, with another count; the batch is requested again with that count. Nothing was changed.`
      );
    }
    given = await cashOutNow(fyo, session, body.cashOut);
    // Task lp1 (#182): the cash taken out is recorded with that count. Left
    // out, it would vanish, and with nothing else to post the session would
    // close with no approver seeing it.
    earlier = s.batch ? await getBatch(fyo, String(s.batch)) : null;
    const taken = earlier ? await recordedCashOut(fyo, earlier) : null;
    if (taken && !given)
      throw refuse(
        'CASH_OUT_RECORDED',
        `Till session ${session} was counted with ${taken.amount} taken out to ${taken.account}: ask again with that cash-out (cashOut). Nothing was changed.`,
        { cashOut: taken }
      );
  }
  // Issue 375: at the first close, checked once the count is recorded.
  if (!s.closedAt) given = await cashOutNow(fyo, session, body.cashOut);
  const outside = await outsideBooksOf(fyo, session);
  const plan = await cashOutPlan(
    fyo,
    session,
    earlier,
    given,
    s.status === 'posted' || s.status === 'closed'
  );
  const ask = (
    cashOut: CashOutGiven | null,
    cashOutLeft: CashOutLeft | null
  ) =>
    withDbTransaction(fyo, async () => {
      const entry = await draftTillClosingEntry(fyo, { session, cashOut, by });
      // #65 P2 (lead r121 item 3): a cashier's session's batch is drafted by
      // that cashier, whoever closes it; #11's self-approval check reads it.
      const login = (s.cashierLogin as string) || null;
      const out = await requestTillSessionBatch(fyo, {
        session,
        draftedBy: login ? `cashier:${login}` : by,
        closedBy: by,
        askedByLogin: actor?.login ?? null,
        key,
        cashOutLeft,
        cashOutBefore: plan.before,
      });
      return { entry, out, cashOutLeft };
    });
  let asked: Awaited<ReturnType<typeof ask>>;
  if (given && plan.fixed) {
    // Issue 375: its own entry is approved or posted: named, not made anew.
    asked = await ask(null, { ...given, entry: plan.fixed });
  } else {
    try {
      asked = await ask(given, null);
      // The rules allow it with the rest now: one entry again.
      if (plan.entry)
        await discardCashOutEntry(fyo, { session, entry: plan.entry, by });
    } catch (error) {
      if (!given || !nobodyCanApproveAll(error)) throw error;
      // Issue 375 (lead, reading-lead-code-1.md): nobody could approve the
      // session with the cash taken out, as the server works it out. It
      // goes into its own entry, and the session is asked for without it;
      // if nobody can approve that either, or nothing else is left to post,
      // it is refused as before.
      const entry = await draftCashOutEntry(fyo, {
        session,
        cashOut: given,
        before: plan.before,
        entry: plan.entry,
        by,
      });
      try {
        asked = await ask(null, { ...given, entry });
      } catch (again) {
        throw nobodyCanApproveAll(again) ? error : again;
      }
      // A session with nothing but the cash-out is refused NOBODY_CAN_APPROVE
      // before it gets here (rf1's verifier), so no test reaches this; it
      // stays so that a split never closes a session with nothing asked.
      if (!asked.out.batch) throw error;
    }
  }
  const { entry, out, cashOutLeft } = asked;
  const expected = await expectedPerMethod(fyo, session);
  // #120 SG6b-1 (S3-1): a registered Singapore company's items sold with
  // no GST code; null for any other company.
  const sgUncoded = await sgUncodedSold(fyo, session);
  // core-dev-2 r12: an empty session (no documents, counted even, no cash
  // out) closes with nothing to post: no batch.
  // What was counted (verifier-2 r61 note 1: the preview shows it even
  // when there is no batch section).
  const [countRow] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['closingTotal'],
    filters: { name: session },
  })) as Row[];
  const counted = countRow?.closingTotal ?? null;
  if (!out.batch) {
    return {
      entry,
      expected,
      counted,
      batch: null,
      section: null,
      closed: out.closed,
      sgUncoded,
      outside,
      cashOutLeft,
    };
  }
  const batch = (await getBatch(fyo, out.batch.id))!;
  const shown = await describeBatch(fyo, batch);
  return {
    entry,
    expected,
    batch: out.batch,
    section: (shown.summary as { till?: TillSection }).till ?? null,
    counted,
    closed: null,
    sgUncoded,
    outside,
    cashOutLeft,
  };
}

type CashOutGiven = { account: string; amount: string };

/**
 * Issue 375: the cash taken out as given now, checked first, as in 0.4.55
 * (INVALID_CASH_OUT, 0 among them); null when none is given.
 */
async function cashOutNow(
  fyo: Fyo,
  session: string,
  v: unknown
): Promise<CashOutGiven | null> {
  if (!v) return null;
  return checkTillCashOut(fyo, session, v);
}

const nobodyCanApproveAll = (e: unknown) =>
  e instanceof AgentToolError &&
  (e.details as { reason?: unknown } | undefined)?.reason ===
    'NOBODY_CAN_APPROVE_ALL';

/** The cash-out an earlier batch asked for, in it or entered on its own. */
async function recordedCashOut(
  fyo: Fyo,
  batch: BatchRecord
): Promise<CashOutGiven | null> {
  const left = batch.till?.cashOutLeft;
  if (left) return { account: left.account, amount: left.amount };
  return (await tillSectionOfBatch(fyo, batch))?.cashOut ?? null;
}

/**
 * Issue 375 (lead, reading-lead-code-1.md): what a later request does with
 * the cash taken out. `entry`: the session's own cash-out entry while it is
 * a draft; `fixed`: the one approved or posted, named, not made anew.
 * `before`: what was asked for before, signed in the header; another
 * amount or account is refused once something of it is approved or posted.
 */
async function cashOutPlan(
  fyo: Fyo,
  session: string,
  earlier: BatchRecord | null,
  given: CashOutGiven | null,
  /** The session has posted, or closed with nothing to post. */
  done = false
): Promise<{
  entry: string | null;
  fixed: string | null;
  before: CashOutBefore[];
}> {
  const before = [...(earlier?.till?.cashOutBefore ?? [])];
  const was = earlier ? await recordedCashOut(fyo, earlier) : null;
  const named = earlier?.till?.cashOutLeft?.entry ?? null;
  const state = named ? await cashOutEntryState(fyo, named) : 'gone';
  // Still a draft (asked for or rejected too): drafted again if it changes.
  const entry =
    state === 'draft' || state === 'asked' || state === 'rejected'
      ? named
      : null;
  const fixed = state === 'approved' || state === 'posted' ? named : null;
  if (!earlier || !was || !given) return { entry, fixed, before };
  const same =
    was.account === given.account &&
    (() => {
      try {
        return fyo.pesa(was.amount).eq(fyo.pesa(given.amount));
      } catch {
        return false;
      }
    })();
  if (same) return { entry, fixed, before };
  // Another amount or account: never once its own entry is approved or
  // posted (lead's reading 2, S2-2: nothing approved that can still post).
  // An approved batch that can still post is refused further on
  // (TILL_BATCH_APPROVED); one that can't post any more may be corrected,
  // signed in cashOutBefore. A posted session is refused as in 0.4.55
  // (TILL_SESSION_POSTED): `done` only lets that refusal come from
  // requestTillSessionBatch instead of this one.
  if (fixed && !done)
    throw refuse(
      'CASH_OUT_RECORDED',
      `Till session ${session} was asked for with ${was.amount} taken out to ${was.account}, entered as ${fixed}, which is ${state}: another amount or account can't be given now. To give another amount, ${fixed} has to be ${
        state === 'posted' ? '' : 'posted and then '
      }cancelled, which needs its own approval: ask the Human whether to. Or ask again with that cash-out (cashOut). Nothing was changed.`,
      { cashOut: was, given, recordedIn: fixed }
    );
  before.push({
    ...was,
    at: earlier.requestedAt ?? '',
  });
  return { entry, fixed, before };
}

const moneyOrNull = (fyo: Fyo, v: unknown) =>
  v == null ? null : moneyToString(isPesa(v) ? v : fyo.pesa(v as string));

function previewOf(
  fyo: Fyo,
  out: Awaited<ReturnType<typeof closeInTransaction>>
) {
  const section = out.section ?? null;
  return {
    expected: out.expected.map((r) => ({
      method: r.method,
      type: r.type,
      account: r.account,
      opening: moneyToString(r.opening),
      taken: moneyToString(r.taken),
      refunded: moneyToString(r.refunded),
      expected: moneyToString(r.expected),
    })),
    closingTotal: moneyOrNull(fyo, section?.closingTotal ?? out.counted),
    difference: moneyOrNull(fyo, section?.difference ?? out.entry.difference),
    overShort: section?.overShort ?? null,
    // verifier-2 r58 note 2: say it rather than book it as a surplus.
    // Task lp1 (#180): only when there is any.
    ...(out.outside.length ? { outsideBooks: out.outside } : {}),
    warnings: out.expected
      .filter((r) => r.type === 'Cash' && r.expected.isNegative())
      .map(
        (r) =>
          `Expected cash (${r.method}) is ${moneyToString(
            r.expected
          )}, below zero: refunds exceed what was taken plus the float. Check the returns before closing.`
      ),
    section,
    // Issue 375 (lead's reading 1, point 4): said to whoever closes.
    ...(out.cashOutLeft
      ? {
          cashOutLeft: {
            ...out.cashOutLeft,
            message: `The cash taken out (${out.cashOutLeft.amount} to ${out.cashOutLeft.account}) is journal entry ${out.cashOutLeft.entry} of its own, which needs its own approval: nobody could approve the session with it.`,
          },
        }
      : {}),
    // #120 SG6b-1 (S3-1): a registered Singapore company only, [] when
    // none; the page words it.
    ...(out.sgUncoded ? { sgUncoded: out.sgUncoded } : {}),
  };
}

/** `close-preview`: what closing would do, nothing saved. */
export async function previewClose(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor,
  ownName: OwnName = null
) {
  return serialized(async () => {
    const out = await dryRun(fyo, () =>
      closeInTransaction(
        fyo,
        session,
        body,
        `till-preview-${session}`,
        actor,
        ownName
      )
    );
    return { preview: previewOf(fyo, out) };
  });
}

export async function closeSession(
  fyo: Fyo,
  session: string,
  body: Record<string, unknown>,
  actor?: TillActor,
  ownName: OwnName = null
) {
  return idempotentTillWrite(
    fyo,
    'close',
    whoOf(actor, body.closedBy),
    { ...body, session },
    async (call) => {
      const key = String(body.idempotencyKey);
      const out = await withDbTransaction(fyo, async () => {
        // Issue 199: with no name nobody would be recorded for it, and the
        // same person could approve it as if someone else had asked.
        const s = await sessionRow(fyo, session);
        if (!principalKey(closerName(s, body, actor, ownName)))
          throw fieldError(
            'closedBy',
            'it is blank: send the name of the person who counted the till, or who asks again. Nothing was recorded.'
          );
        const o = await closeInTransaction(
          fyo,
          session,
          body,
          key,
          actor,
          ownName
        );
        const difference = o.section?.difference ?? o.entry.difference;
        if (
          body.expectedDifference !== undefined &&
          !money(fyo, difference).eq(
            money(fyo, String(body.expectedDifference))
          )
        ) {
          throw refuse(
            'DIFFERENCE_CHANGED',
            `The difference is ${moneyToString(
              money(fyo, difference)
            )}, not ${String(
              body.expectedDifference
            )} as previewed: preview the closing again. Nothing was recorded.`
          );
        }
        return o;
      });
      await call.attach(ModelNameEnum.TillSession, session);
      const s = await sessionRow(fyo, session);
      return {
        result: {
          session: { name: session, status: s.status, batch: s.batch },
          batch: out.batch ? { id: out.batch.id } : null,
          closingEntry: out.entry.entry,
          // Nothing sold, counted even, no cash out: closed, nothing to post.
          closed: out.closed
            ? {
                closedAt: out.closed.closedAt,
                closedBy: out.closed.closedBy,
                closingTotal: moneyOrNull(fyo, out.closed.closingTotal),
                auditRecord: out.closed.auditRecord,
                // Task lp1 (#180): after a batch, nothing is *left* to post.
                message: `Till session ${session} is closed: ${
                  s.batch
                    ? 'nothing is left to approve or post, and the count is even.'
                    : 'nothing was sold and the count is even, so there is nothing to approve or post.'
                }${outsideBooksWords(out.outside)}`,
              }
            : null,
          preview: previewOf(fyo, out),
        },
        reference: { schemaName: ModelNameEnum.TillSession, name: session },
      };
    },
    { actor, session }
  );
}
