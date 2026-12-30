/**
 * #21, the till's views (lead team-250d18e0), the shapes ui-dev's pages
 * assume (team/ui-dev/till-stub-fields.md), read-only:
 * - `tills`: each till (a POS profile; or the company's one till when none
 *   is set up, `name: null`), its denominations, payment methods, cash
 *   account and balance, weight-barcode fields and open session;
 * - `till-sessions` (list) and `till-sessions/:name` (one, with its sales,
 *   discarded sales, expected cash while open, the batch's stored section
 *   once requested, and the tie once posted);
 * - `till-items` (search or barcode; available = the stock net of the
 *   session's pending shipments);
 * - `till-return-source` (an earlier sale's returnable lines).
 * Amounts are decimal strings at the currency's minor unit.
 */
import { openedWithOf } from '../cashierSignIns';
import { cashOutEntryState } from './cashOutEntry';
import { isSingaporeCompany } from 'regional/sg';
import { Fyo } from 'fyo';
import type { RawValueMap } from 'fyo/core/types';
import type { QueryFilter } from 'utils/db/types';
import { Doc } from 'fyo/model/doc';
import { comesTo } from 'models/baseModels/Invoice/approvedLines';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import type { Money } from 'pesa';
import type { LastClose } from 'models/inventory/Point of Sale/tillSessionCore';
import {
  expectedPerMethod,
  countIsEven,
  lastCloseOf,
  nothingLeftToPost,
  openingOf,
  sessionDocuments,
  tillCashAccount,
  tillDenominations,
  unpostedSessionsOf,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { tillSessionTie } from 'models/inventory/Point of Sale/tillSection';
import { stockBalance } from 'models/inventory/stockReads';
import { ModelNameEnum } from 'models/types';
import { companyToday } from 'models/companyTimeZone';
import {
  describeBatch,
  getBatch,
  getBatchItems,
  needsNewRequest,
  tillSectionOfBatch,
} from '../batches';
import { discardedPointsReturns, outsideBooksOf } from '../redeemedReturn';
import { mustAskAgain } from './askAgain';
import { sessionLogin, sessionOpener } from './tillCashier';
import {
  changedDrafts,
  changedReturnCash,
  countedTaxSales,
  heldPointsReturns,
  heldTaxSales,
  heldWayOut,
  inOrder,
  waitingSales,
} from './heldPointsReturn';
import { batchOfLines } from './returnBatches';
import { salesWithoutRecord } from './salesWithoutRecord';
import { lapseNow } from '../signInEnd';
import { AgentToolError } from '../errors';
import { moneyToString } from '../money';
import type {
  TillLastCloseView,
  TillOpeningView,
  TillSessionOpenedBy,
  TillTakingsView,
  TillView,
  TillWaitingSessionView,
} from '../viewTypes';

/** #73: a till's last close, as the views and the open route give it. */
export function lastCloseView(lc: LastClose | null): TillLastCloseView | null {
  return lc
    ? {
        session: lc.session,
        closingTotal: moneyToString(lc.closingTotal),
        cashOut: moneyToString(lc.cashOut),
        expected: moneyToString(lc.expected),
      }
    : null;
}

/** #73: a stored session's opening, through the core's openingOf. */
function openingView(fyo: Fyo, row: Record<string, unknown>): TillOpeningView {
  const o = openingOf(fyo, row);
  return {
    expectedFrom: o.expectedFrom,
    expectedAtOpen: o.expectedAtOpen ? moneyToString(o.expectedAtOpen) : null,
    openingDifference: o.openingDifference
      ? moneyToString(o.openingDifference)
      : null,
  };
}

type Row = RawValueMap;
type PosSettings = Record<string, unknown> | undefined;

const m = (fyo: Fyo, v: unknown) =>
  moneyToString(fyo.pesa((v as string | number | undefined) ?? 0));
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Who opened `session`, for the cashier `asking` (CL). */
async function openedBy(
  fyo: Fyo,
  session: string,
  asking: string
): Promise<TillSessionOpenedBy> {
  if ((await sessionLogin(fyo, session)) === asking) return 'you';
  return (await sessionOpener(fyo, session, asking))?.kind ?? 'owner';
}

async function balanceOf(fyo: Fyo, account: string) {
  const rows = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  });
  return rows.reduce(
    (a, r) =>
      a
        .add(fyo.pesa((r.debit as string | undefined) ?? 0))
        .sub(fyo.pesa((r.credit as string | undefined) ?? 0)),
    fyo.pesa(0)
  );
}

export async function tillsView(
  fyo: Fyo,
  includeWaitingBatch = false,
  /** The cashier asking (CL): each open session says whose it is. */
  cashier?: string
): Promise<{ tills: TillView[] }> {
  const pos = fyo.singles.POSSettings as PosSettings;
  const profiles = await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
    fields: [
      'name',
      'posCustomer',
      'inventory',
      'canChangeRate',
      'canEditDiscount',
    ],
    orderBy: 'name',
    order: 'asc',
  });
  // Issue 228: the company's one till (no POS profile) stays listed, last,
  // while it holds a session not yet posted, though a till has been named
  // since: that session is reached, counted and posted from Sell (which
  // lands on a named till first: ui tillToShow). Once it posts, only the
  // named tills are listed (a session opened without a till goes to a named
  // one: tillToOpen), so it never offers to open again.
  const list: (Row | null)[] = !profiles.length
    ? [null]
    : (await unpostedSessionsOf(fyo, null)).length
    ? [...profiles, null]
    : profiles;
  const cashAccount = await tillCashAccount(fyo).catch(() => null);
  const methods = (
    await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
      fields: ['name', 'type', 'account'],
      orderBy: 'name',
      order: 'asc',
    })
  ).map((r) => ({
    name: r.name as string,
    type: r.type as string,
    account: r.type === 'Cash' ? cashAccount : (r.account as string) || null,
  }));
  const cashOutAccounts = (
    await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: {
        isGroup: false,
        disabled: false,
        accountType: ['in', ['Bank', 'Cash']],
      },
      orderBy: 'name',
      order: 'asc',
    })
  )
    .map((r) => r.name as string)
    .filter((n) => n !== cashAccount);
  // read-80 note 7: typed, so tsc refuses a key the row type doesn't name.
  const tills: TillView[] = [];
  for (const p of list) {
    const name = (p?.name as string) ?? null;
    const { currency, denominations } = await tillDenominations(fyo, name);
    const unposted = await unpostedSessionsOf(fyo, name);
    const open = unposted.find((s) => s.status === 'open');
    const waiting = unposted.find((s) => s.status !== 'open');
    const batch =
      waiting && includeWaitingBatch
        ? ((await fyo.getValue(
            ModelNameEnum.TillSession,
            waiting.name,
            'batch'
          )) as string) || null
        : null;
    const waitingSession: TillWaitingSessionView | null = waiting
      ? {
          name: waiting.name,
          status: waiting.status as TillWaitingSessionView['status'],
          ...(includeWaitingBatch ? { batch } : {}),
          ...(batch &&
          waiting.status === 'approved' &&
          (await needsRequest(fyo, waiting.name, batch))
            ? { needsRequest: true as const }
            : {}),
        }
      : null;
    tills.push({
      name,
      location: (p?.inventory as string) || (pos?.inventory as string) || null,
      customer: (p?.posCustomer as string) || null,
      cashAccount,
      currency,
      denominations,
      methods,
      canChangeRate: Boolean(p ? p.canChangeRate : pos?.canChangeRate),
      canEditDiscount: Boolean(p ? p.canEditDiscount : pos?.canEditDiscount),
      weightBarcode: pos?.weightEnabledBarcode
        ? {
            prefix: String(pos.weightBarcodePrefix ?? ''),
            itemCodeDigits: Number(pos.itemCodeDigits ?? 0),
            weightDigits: Number(pos.itemWeightDigits ?? 0),
          }
        : null,
      cashBalance: cashAccount
        ? moneyToString(await balanceOf(fyo, cashAccount))
        : null,
      cashOutAccounts,
      openSession: open?.name ?? null,
      ...(open && cashier
        ? { openSessionBy: await openedBy(fyo, open.name, cashier) }
        : {}),
      waitingSession,
      // #73: the till's last close; its `expected` is the cash the next
      // opening count is measured against (null: the till's first).
      lastClose: lastCloseView(await lastCloseOf(fyo, name)),
    });
  }
  return { tills };
}

const SESSION_FIELDS = [
  'name',
  'till',
  'cashier',
  'cashierLogin',
  'closedByLogin',
  'status',
  'location',
  'cashAccount',
  'openedAt',
  'closedAt',
  'closedBy',
  'batch',
  'openingTotal',
  'ledgerAtOpen',
  'openingDifference',
  // #73: read through openingOf (null for a till's first session).
  'expectedFrom',
  'expectedAtOpen',
  'closingTotal',
  'closingEntry',
];

async function salesOf(fyo: Fyo, session: string) {
  const invoices = await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      'name',
      'created',
      'party',
      'grandTotal',
      'returnAgainst',
      'submitted',
      'cancelled',
    ],
    filters: { tillSession: session },
    orderBy: 'created',
    order: 'asc',
  });
  const out = [];
  for (const inv of invoices) {
    if (Number(inv.cancelled)) continue;
    const pays = await fyo.db.getAllRaw('PaymentFor', {
      fields: ['parent'],
      filters: {
        referenceName: String(inv.name),
        referenceType: ModelNameEnum.SalesInvoice,
      },
    });
    const payments = [];
    for (const p of pays) {
      const row = (
        await fyo.db.getAllRaw(ModelNameEnum.Payment, {
          fields: [
            'name',
            'paymentMethod',
            'amount',
            'tillSession',
            'cancelled',
          ],
          filters: { name: String(p.parent) },
        })
      )[0];
      if (row && row.tillSession === session && !Number(row.cancelled))
        payments.push({
          method: row.paymentMethod as string,
          amount: m(fyo, row.amount),
        });
    }
    const shp = (
      await fyo.db.getAllRaw(ModelNameEnum.Shipment, {
        fields: ['name'],
        filters: { tillSession: session, backReference: String(inv.name) },
      })
    )[0];
    out.push({
      invoice: inv.name as string,
      at: iso(inv.created),
      customer: inv.party as string,
      grandTotal: m(fyo, inv.grandTotal),
      isReturn: Boolean(inv.returnAgainst),
      returnAgainst: (inv.returnAgainst as string) || null,
      payments,
      shipment: (shp?.name as string) ?? null,
      discarded: null,
      paperReceipt: null,
      posted: Boolean(Number(inv.submitted)),
    });
  }
  // Discarded sales: the core's TillSaleDiscarded records.
  const records = await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['created', 'before', 'note'],
    filters: {
      targetType: ModelNameEnum.TillSession,
      targetName: session,
      kind: 'TillSaleDiscarded',
    },
    orderBy: 'created',
    order: 'asc',
  });
  for (const r of records) {
    let before: Row[] = [];
    let note: Row = {};
    try {
      before = JSON.parse(String(r.before ?? '[]')) as Row[];
      note = JSON.parse(String(r.note ?? '{}')) as Row;
    } catch {
      // keep what parsed
    }
    const inv = (Array.isArray(before) ? before : []).find(
      (d) => d.schemaName === ModelNameEnum.SalesInvoice
    );
    out.push({
      invoice: (inv?.name as string) ?? null,
      at: iso(r.created),
      customer: (inv?.party as string) ?? null,
      grandTotal: inv?.grandTotal !== undefined ? m(fyo, inv.grandTotal) : null,
      isReturn: false,
      returnAgainst: null,
      payments: [],
      shipment: null,
      discarded: {
        at: iso(r.created),
        by: (note.by as string) ?? null,
        reason: (note.reason as string) ?? null,
      },
      paperReceipt: null,
      posted: false,
    });
  }
  return out;
}

/**
 * #73 (lead r128, S2-9): what the session took per payment method, at
 * every status, in one shape:
 * - `taken`: sales;
 * - `refunded`: returns;
 * - `net`: taken − refunded.
 * `type` is the method's (Cash or Bank; a Card method waits on #74).
 * From the session's payments (expectedPerMethod): drafts while open,
 * posted once the batch has; a discarded sale's are gone. `takingsTotal`
 * is the sum of `net`.
 *
 * `account`: a Cash method's is the session's cash account, where its
 * payments post, even when the method names an account of its own, as the
 * batch section's `byMethod` gives it (verifier-2 r107, r109); any other
 * method's is its own.
 */
async function takingsOf(
  fyo: Fyo,
  session: string,
  cashAccount: string | null
): Promise<TillTakingsView> {
  const rows = (await expectedPerMethod(fyo, session)).map((r) => ({
    method: r.method,
    type: r.type,
    account: r.type === 'Cash' ? cashAccount : r.account,
    taken: moneyToString(r.taken),
    refunded: moneyToString(r.refunded),
    net: moneyToString(r.taken.sub(r.refunded)),
    netMoney: r.taken.sub(r.refunded),
  }));
  const total = rows.reduce((a, r) => a.add(r.netMoney), fyo.pesa(0));
  return {
    takings: rows.map(({ netMoney: _n, ...r }) => r),
    takingsTotal: moneyToString(total),
  };
}

const tieOut = (tie: Awaited<ReturnType<typeof tillSessionTie>>) => ({
  ties: tie.ties,
  posted: tie.posted,
  rows: tie.rows,
});

/**
 * Issue 408: whether an approved session needs a new request, as its own page
 * says (TillSession.vue): not while it holds a draft that has to go first,
 * unless its approval lapsed. Compared as the approvals list compares.
 */
async function needsRequest(fyo: Fyo, session: string, batchId: string) {
  try {
    const batch = await getBatch(fyo, batchId);
    // The key, the sign-in and the rules first: its drafts take longer.
    for (const checkCurrent of [false, 'quick'] as const) {
      const shown = batch && (await describeBatch(fyo, batch, { checkCurrent }));
      if (shown?.effectiveStatus === 'lapsed') return true;
      if (!shown || needsNewRequest(shown))
        return (
          !(await heldPointsReturns(fyo, session)).length &&
          !(await heldTaxSales(fyo, session)).length
        );
    }
    return false;
  } catch {
    // One that can't be read says so on its own page; the list still opens.
    return false;
  }
}

export async function tillSessionsView(
  fyo: Fyo,
  query: { status?: string; till?: string; cashierLogin?: string }
) {
  const filters: QueryFilter = {};
  if (query.status) filters.status = query.status;
  if (query.till) filters.till = query.till;
  // #65 P2: a cashier's own sessions only (set by the view, never asked).
  if (query.cashierLogin) filters.cashierLogin = query.cashierLogin;
  const rows = await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: SESSION_FIELDS,
    filters,
    orderBy: 'openedAt',
    order: 'desc',
  });
  const currency = (fyo.singles.SystemSettings?.currency as string) ?? '';
  const sessions = [];
  for (const s of rows) {
    const sales = (await salesOf(fyo, s.name as string)).filter(
      (x) => !x.discarded
    );
    const kept = sales.filter((x) => !x.isReturn);
    const total = sales.reduce(
      (a, x) => a.add(fyo.pesa(x.grandTotal ?? '0')),
      fyo.pesa(0)
    );
    let ties: boolean | null = null;
    if (s.status === 'posted' || s.status === 'closed')
      ties = (await tillSessionTie(fyo, String(s.name))).ties;
    sessions.push({
      name: s.name as string,
      till: (s.till as string) || null,
      cashier: s.cashier as string,
      // #65 P2: the cashier's sign-in that opened it (null: owner-run).
      cashierLogin: (s.cashierLogin as string) || null,
      // Issue 398: for who approves; a cashier's own list leaves it out.
      ...(query.cashierLogin
        ? {}
        : await openedWithOf(fyo, String(s.name), s)),
      ...(!query.cashierLogin &&
      s.status === 'approved' &&
      s.batch &&
      (await needsRequest(fyo, String(s.name), String(s.batch)))
        ? { needsRequest: true as const }
        : {}),
      status: s.status as string,
      openedAt: iso(s.openedAt),
      closedAt: iso(s.closedAt),
      currency,
      sales: kept.length,
      total: moneyToString(total),
      batch: (s.batch as string) || null,
      ties,
      // #73: per payment method, taken, refunded, net.
      ...(await takingsOf(
        fyo,
        String(s.name),
        (s.cashAccount as string) || null
      )),
    });
  }
  return { sessions };
}

/**
 * Issue 375 (lead, reading-lead-code-1.md point 5): the entry the session's
 * cash-out went into: a draft, asked for, approved, rejected, posted, or
 * gone (cancelled, or no longer there). Rejected or gone: this money has no
 * entry, and the page says so.
 */
async function cashOutLeftView(
  fyo: Fyo,
  left: { account: string; amount: string; entry: string }
) {
  const state = await cashOutEntryState(fyo, left.entry);
  return {
    ...left,
    state,
    ...(state === 'rejected' || state === 'gone' ? { noEntry: true } : {}),
  };
}

export async function tillSessionView(fyo: Fyo, name: string) {
  const s = (
    await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
      fields: SESSION_FIELDS,
      filters: { name },
    })
  )[0];
  if (!s) {
    throw new AgentToolError(
      'NOT_FOUND',
      `Till session "${name}" does not exist`,
      {
        field: 'name',
        reason: 'TILL_SESSION_NOT_FOUND',
      }
    );
  }
  const counts = async (schemaName: string) =>
    (
      await fyo.db.getAllRaw(schemaName, {
        fields: ['denomination', 'count', 'idx'],
        filters: { parent: name, parentSchemaName: ModelNameEnum.TillSession },
        orderBy: 'idx',
        order: 'asc',
      })
    ).map((r) => ({
      denomination: m(fyo, r.denomination),
      count: Number(r.count),
    }));
  const status = s.status as string;
  const batch = s.batch ? await getBatch(fyo, s.batch as string) : null;
  const section =
    batch && status !== 'open'
      ? await tillSectionOfBatch(fyo, batch, status === 'closed')
      : null;
  // Task lp1 (#180): returns of points sales it holds and can't post, and
  // whether each can be discarded now (the discard's own rule).
  const held =
    status === 'posted' || status === 'closed'
      ? []
      : await heldPointsReturns(fyo, name);
  // Issue 261: and its sales on a purchase tax, from before that was refused.
  const taxSales =
    status === 'posted' || status === 'closed'
      ? []
      : await heldTaxSales(fyo, name);
  const wayOf = async (invoice: string) => {
    const way = await heldWayOut(
      fyo,
      { status, batch: (s.batch as string) || null },
      invoice,
      inOrder(held, taxSales)
    );
    return { ...way, canDiscard: way.step === 'discard' };
  };
  const heldReturns = [];
  for (const r of held)
    heldReturns.push({ ...r, ...(await wayOf(r.invoice)) });
  // Named: what the discard leaves waiting for the new approval.
  const waiting = taxSales.length
    ? await waitingSales(fyo, name, inOrder(held, taxSales))
    : [];
  const heldSales = [];
  for (const r of taxSales)
    heldSales.push({ ...r, waiting, ...(await wayOf(r.invoice)) });
  const counted = await countedTaxSales(fyo, name);
  // Task lp1 (#180): asking again would close it, with nothing to approve
  // (closeEmptyTillSession).
  const nothingLeft =
    !!batch &&
    !held.length &&
    !taxSales.length &&
    !section?.cashOut &&
    // Issue 375: nor when cash taken out was entered on its own.
    !section?.cashOutLeft &&
    s.closingTotal != null &&
    (status === 'rejected' ||
      (status === 'approved' && !!(await lapseNow(fyo, batch)))) &&
    (await nothingLeftToPost(fyo, name, s.closingEntry as string | null)) &&
    (await countIsEven(fyo, name, fyo.pesa(s.closingTotal as string)));
  // Task lp1 (#182): said before anyone presses "ask again".
  // Not for an approved session before its batch was tried (Product/UX, ask
  // 3): what will be left to ask for isn't known yet.
  const asksAgain =
    status === 'approved' &&
    (heldReturns.length || heldSales.length) &&
    ![...heldReturns, ...heldSales].some((r) => r.canDiscard)
      ? null
      : await mustAskAgain(fyo, {
          name,
          status,
          closedBy: (s.closedBy as string) || null,
          closingTotal: s.closingTotal,
          closingEntry: (s.closingEntry as string) || null,
          cashOut: Boolean(section?.cashOut || section?.cashOutLeft),
        });
  // Issue 222: a return of the session, paid back at what it was saved at,
  // that gives back another figure now (an earlier return of the same sale
  // in the session was discarded): shown before the close refuses it. An
  // approved session's are held (heldPointsReturns), with their own way out.
  const changedReturns = ['open', 'closingRequested', 'rejected'].includes(
    String(status)
  )
    ? (await changedDrafts(fyo, name))
        .filter((r) => r.isReturn)
        .map((r) => {
          const cash = changedReturnCash(r);
          return {
            invoice: r.invoice,
            returnAgainst: r.returnAgainst,
            paid: moneyToString(r.paid),
            now: moneyToString(cash.now),
            ...(cash.more ? { handOver: moneyToString(cash.more) } : {}),
            ...(cash.less ? { short: moneyToString(cash.less) } : {}),
            ...(r.points ? { points: r.points } : {}),
          };
        })
    : [];
  const outside = await outsideBooksOf(fyo, name);
  // Issue 325: said before anybody changes a price rule.
  const noRecord =
    status === 'posted' || status === 'closed'
      ? []
      : await salesWithoutRecord(fyo, name);
  const gone =
    section && batch
      ? await discardedPointsReturns(
          fyo,
          name,
          (
            await getBatchItems(fyo, batch.id)
          ).filter((i) => status !== 'closed' || i.consumedAt)
        )
      : [];
  return {
    session: {
      ...(heldReturns.length ? { heldPointsReturns: heldReturns } : {}),
      ...(heldSales.length ? { heldTaxSales: heldSales } : {}),
      ...(counted.length ? { countedTaxSales: counted } : {}),
      ...(changedReturns.length ? { changedReturns } : {}),
      ...(asksAgain ? { asksAgain } : {}),
      ...(nothingLeft ? { nothingLeft } : {}),
      // Issue 199: who to ask why. Not the reason: a cashier reads this view,
      // and approvers write it without knowing that (the lead's call).
      ...(status === 'rejected' && batch?.approverId
        ? { rejectedBy: batch.approverId }
        : {}),
      ...(outside.length ? { outsideBooks: outside } : {}),
      ...(noRecord.length ? { salesWithoutRecord: noRecord.length } : {}),
      // Issue 375: cash taken out and entered on its own, and where that
      // entry stands; `noEntry` when nothing records it as it is now.
      ...(section?.cashOutLeft
        ? { cashOutLeft: await cashOutLeftView(fyo, section.cashOutLeft) }
        : {}),
      name,
      till: (s.till as string) || null,
      cashier: s.cashier as string,
      // #65 P2: the sign-ins that opened and closed it (null: the approver).
      cashierLogin: (s.cashierLogin as string) || null,
      status,
      openedAt: iso(s.openedAt),
      closedAt: iso(s.closedAt),
      closedBy: (s.closedBy as string) || null,
      closedByLogin: (s.closedByLogin as string) || null,
      currency: (fyo.singles.SystemSettings?.currency as string) ?? '',
      cashAccount: s.cashAccount as string,
      location: (s.location as string) || null,
      batch: (s.batch as string) || null,
      openingCount: await counts('OpeningCash'),
      openingTotal: m(fyo, s.openingTotal),
      // The cash account's balance at opening, information only (#73).
      ledgerAtOpen: m(fyo, s.ledgerAtOpen),
      // #73: against the till's last close; null for its first session.
      ...openingView(fyo, s),
      closingCount: await counts('ClosingCash'),
      closingTotal: s.closingTotal == null ? null : m(fyo, s.closingTotal),
      closingEntry: (s.closingEntry as string) || null,
      // Counted less expected, from the batch's section (null until closed).
      difference:
        section?.difference == null ? null : m(fyo, section.difference),
      sales: await salesOf(fyo, name),
      expected:
        status === 'open'
          ? (await expectedPerMethod(fyo, name)).map((r) => ({
              method: r.method,
              type: r.type,
              // As takings: a Cash row is the session's cash account
              // (verifier-2 r109 note 2).
              account:
                r.type === 'Cash'
                  ? (s.cashAccount as string) || null
                  : r.account,
              opening: moneyToString(r.opening),
              taken: moneyToString(r.taken),
              refunded: moneyToString(r.refunded),
              expected: moneyToString(r.expected),
            }))
          : null,
      section:
        section && gone.length
          ? {
              ...section,
              // Said once, by the session's own outsideBooks.
              pointsReturns: gone.map(({ outsideDrawer: _, ...r }) => r),
            }
          : section,
      // #73: per payment method, at every status (expected's taken and
      // refunded while open; the same after).
      ...(await takingsOf(fyo, name, (s.cashAccount as string) || null)),
      tie:
        status === 'posted' || status === 'closed'
          ? tieOut(await tillSessionTie(fyo, name))
          : null,
      documents: (await sessionDocuments(fyo, name)).length,
    },
  };
}

export async function tillItemsView(
  fyo: Fyo,
  query: { till?: string; search?: string; barcode?: string }
) {
  const filters: QueryFilter = { for: ['in', ['Sales', 'Both']] };
  const rows = await fyo.db.getAllRaw(ModelNameEnum.Item, {
    fields: [
      'name',
      'barcode',
      'unit',
      'rate',
      'tax',
      'trackItem',
      'hasBatch',
      'hasSerialNumber',
      'itemCode',
    ],
    filters,
    orderBy: 'name',
    order: 'asc',
  });
  const want = (r: Row) => {
    if (query.barcode)
      return (
        r.barcode === query.barcode ||
        r.itemCode === query.barcode ||
        r.name === query.barcode
      );
    if (query.search)
      return String(r.name).toLowerCase().includes(query.search.toLowerCase());
    return true;
  };
  const till = query.till || null;
  const open = (await unpostedSessionsOf(fyo, till)).find(
    (x) => x.status === 'open'
  );
  const location = till
    ? ((await fyo.getValue(
        ModelNameEnum.POSProfile,
        till,
        'inventory'
      )) as string) ||
      ((fyo.singles.POSSettings as PosSettings)?.inventory as string)
    : ((fyo.singles.POSSettings as PosSettings)?.inventory as string);
  const items = [];
  for (const r of rows.filter(want).slice(0, 200)) {
    let available: number | null = null;
    if (Number(r.trackItem)) {
      const bal = await stockBalance(fyo, {
        // #84 (core2 r105): the company's today, as a sale is dated.
        asOf: await companyToday(fyo),
        item: r.name as string,
        ...(location ? { location } : {}),
        ...(open ? { pendingSession: open.name } : {}),
      });
      available = bal.rows.reduce((a, x) => a + Number(x.quantity), 0);
    }
    items.push({
      item: r.name as string,
      itemName: r.name as string,
      barcode: (r.barcode as string) || null,
      unit: (r.unit as string) || null,
      rate: m(fyo, r.rate),
      tax: (r.tax as string) || null,
      stocked: Boolean(Number(r.trackItem)),
      available,
      trackedBy: Number(r.hasBatch)
        ? 'batch'
        : Number(r.hasSerialNumber)
        ? 'serial'
        : null,
    });
  }
  return { items };
}

/**
 * #201 part 2 (verdict v20 S2, lead): an unposted return of a points sale
 * that another till session holds, if any. A till return is paid back on
 * figures that count its own session's earlier returns of the sale (issue
 * 222), not another session's: posted first, that one would move them, so
 * none is taken here until that session posts. A desk draft stops
 * nothing: it paid nothing back, and while a till session holds a return
 * of the sale it can't post (issue 222, validateNoTillReturnWaiting).
 */
export async function pointsReturnInOtherSession(
  fyo: Fyo,
  session: string,
  sale: string
): Promise<{
  pointsReturnInOtherSession?: { invoice: string; session: string };
}> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'tillSession'],
    filters: {
      returnAgainst: sale,
      submitted: false,
      cancelled: false,
    },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; tillSession?: string | null }[];
  const other = rows.find((r) => !!r.tillSession && r.tillSession !== session);
  return other
    ? {
        pointsReturnInOtherSession: {
          invoice: other.name,
          session: String(other.tillSession),
        },
      }
    : {};
}

/**
 * The price a line was sold at. Issue 384: a version up to 0.4.57 may have
 * changed the line since; what it came to is as it posted.
 */
function soldAt(sale: Invoice, line: Doc): Money {
  const [rate, amount] = [line.rate as Money, line.amount as Money];
  const units = Number(line.quantity);
  if (!sale.submitted || !units || !rate || !amount) return rate;
  return comesTo(sale, rate, units, amount) ? rate : amount.div(units);
}

/** What tells two lines of one item at one rate apart. */
function lineDiscount(line: Doc): {
  discountPercent?: string;
  discountAmount?: string;
} {
  const amount = line.itemDiscountAmount as Money | undefined;
  if (line.setItemDiscountAmount)
    return amount && !amount.isZero()
      ? { discountAmount: moneyToString(amount) }
      : {};
  const percent = Number(line.itemDiscountPercent ?? 0);
  return percent ? { discountPercent: String(percent) } : {};
}

export async function tillReturnSourceView(
  fyo: Fyo,
  query: { session: string; invoice: string }
) {
  if (!(await fyo.db.exists(ModelNameEnum.SalesInvoice, query.invoice))) {
    throw new AgentToolError(
      'NOT_FOUND',
      `Sales invoice "${query.invoice}" does not exist`,
      {
        field: 'invoice',
      }
    );
  }
  const inv = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, query.invoice);
  // #66: what is left per line, the core's way (getReturnableByLine: its
  // posted and draft returns, by item, rate, centre and project, in line
  // order). By item, every line of an item had the item's returns taken
  // off it, and a return of 1 took 1 from each line.
  const left = await (inv as Invoice).getReturnableByLine({
    includeDrafts: true,
  });
  const batches = await batchOfLines(
    fyo,
    query.invoice,
    (inv.items as unknown as Record<string, unknown>[]) ?? []
  );
  return {
    source: {
      invoice: query.invoice,
      customer: inv.party as string,
      sameSession: (inv.tillSession as string) === query.session,
      posted: Boolean(inv.submitted) && !inv.cancelled,
      // Task lp1 (#180, #201 part 2): a sale paid with points. In Singapore
      // it can't be returned yet (redeemedPoints); elsewhere its return's
      // figures are asked first (return-preview) and confirmed
      // (pointsSale), and none while another till session holds an
      // unposted one (pointsReturnInOtherSession).
      ...(inv.redeemLoyaltyPoints
        ? isSingaporeCompany(fyo)
          ? { redeemedPoints: true }
          : {
              pointsSale: true,
              ...(await pointsReturnInOtherSession(
                fyo,
                query.session,
                query.invoice
              )),
            }
        : {}),
      lines: ((inv.items as Doc[]) ?? []).map((l, i) => {
        const sold = Number(l.quantity);
        return {
          // What a return names: one item can be on two lines.
          line: i + 1,
          item: l.item as string,
          itemName: l.item as string,
          unit: (l.unit as string) || null,
          ...(batches[i] ? { batch: batches[i] } : {}),
          sold,
          // 0.3 less 0.1 is 0.19999999999999998 in floating point, which no
          // form can read back.
          returnable: Number(Math.max(0, left[i] ?? 0).toFixed(9)),
          rate: moneyToString(soldAt(inv as Invoice, l)),
          ...lineDiscount(l),
        };
      }),
    },
  };
}
