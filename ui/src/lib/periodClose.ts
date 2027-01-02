/**
 * #35 month end: the pre-close check (`/api/view/period-close`) and the
 * period lock (`/api/approvals/period-lock`, approver only). No Vue, no
 * DOM (tested in ui/tests/testApprovalUi.spec.ts).
 *
 * The core decides: nothing dated on or before the lock date posts or is
 * cancelled (PERIOD_LOCKED), moving the lock back reopens and needs
 * `reopen: true` and a reason of 10 characters or more. The page says what
 * a change will do before it is sent.
 */
import type {
  DistributionStale,
  GoodsAcrossYearEnd,
  StockOffValue,
  WithdrawnAtClose,
} from '../../../agent-tools/viewTypes';
import type { NotReady } from '../../../agent-tools/closeReasons';
import type { RemovedBankLine } from '../../../agent-tools/removedBankLineTypes';
import type {
  RestStaysView,
  VatShippedLaterView,
} from '../../../agent-tools/viewTypes';
import type { AllocationsView } from './assets';
import type { SaidSentence } from './vatReturn';
import type { ForeignPaidBefore } from './view';
import type {
  FreeGoods,
  OtherPricesLeft,
  LateBill,
  ReturnedMonths,
  WrongAmountList,
} from './view';

export interface PeriodLockChange {
  auditRecord: string;
  action: 'lock' | 'reopen' | 'confirm' | string;
  before: string | null;
  after: string | null;
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
  at: string;
  /** Issue 361: open when it was closed all the same. */
  changedOutside?: import('../../../agent-tools/viewTypes').ChangedAtClosing;
}

export interface PeriodLock {
  lockDate: string | null;
  /** The one saved in the settings. */
  setting?: string | null;
  lastChange: PeriodLockChange | null;
  /** The last change may not have taken effect; absent from an older server. */
  isUnsure?: boolean;
  /** Oldest first, as the core returns it. */
  history: PeriodLockChange[];
}

export interface PeriodCloseCheck {
  fromDate: string;
  toDate: string;
  currency: string;
  /** Nothing open, the trial balance balances, 4211 is right (Vietnam). */
  ready: boolean;
  /** Issue 349: why not, each by its name; absent when ready. */
  notReady?: NotReady[];
  /**
   * Issue 237: the period's open control findings, per rule, when there are
   * any; a reminder that never changes `ready`.
   */
  openControlFindings?: { count: number; rules: Record<string, number> };
  /** Issue 310: reminders too, each absent with none. */
  questionsWithoutAnswer?: {
    count: number;
    onPosted: number;
    notSentYet: number;
  };
  answeredAfterPosting?: { count: number; answers: number[] };
  drafts: {
    count: number;
    documents: {
      schemaName: string;
      name: string;
      date: string;
      party: string | null;
    }[];
  };
  openApprovals: {
    count: number;
    approvals: {
      id: string;
      action: string;
      status: string;
      schemaName: string;
      name: string;
      date: string;
    }[];
    batches: {
      id: string;
      status: string;
      openItems: number;
      inPeriod: number;
      documents: { schemaName: string; name: string; date: string }[];
    }[];
  };
  /**
   * Issue 265: the approved income distributions among them that posting
   * would refuse now, with why; absent when none.
   */
  distributionsNotPosting?: {
    approvalId: string;
    name: string;
    date: string;
    stale: DistributionStale & {
      fiscalYear: string;
      replacedBy?: { entry: string; approvalId: string | null };
    };
  }[];
  unreconciledBankLines: {
    count: number;
    lines: {
      name: string;
      account: string;
      date: string;
      status: string;
      amount: string;
      currency: string;
      foreignAmount: string | null;
      description: string | null;
    }[];
  };
  /** Issue 497: taken out again with remove_bank_line; absent with none. */
  removedBankLines?: {
    /** Those that keep the period from being ready. */
    count: number;
    lines: (RemovedBankLine & { closed: boolean })[];
    /** From earlier months that aren't closed yet. */
    earlier: RemovedBankLine[];
    earlierCount: number;
    /** More than are listed. */
    linesNotListed?: number;
    earlierNotListed?: number;
  };
  trialBalance: {
    balanced: boolean;
    totals: Record<string, string>;
    /**
     * core2 r133: the Opening Entries that start the books on fromDate,
     * in the totals' opening (as Trial balance shows them).
     */
    openingEntries?: { name: string; date: string }[];
  } | null;
  lock: {
    lockDate: string | null;
    lastChange: PeriodLockChange | null;
    periodLocked: boolean;
    /** The last change may not have taken effect: words for an agent. */
    unsure?: string;
  };
  yearEnd: {
    /** core2 r164: the year's first day (every year). */
    fiscalYearStart?: string;
    fiscalYearEnd: string;
    /**
     * core2 r164: present only on a first fiscal year that isn't 12 months;
     * the page never counts the months (ui r164 W2).
     */
    otherLength?: true;
    closingEntries: unknown[];
    closingDrafts: unknown[];
    /** Issue 439: the net of what the posted closing entries didn’t take. */
    closingLeft?: string;
    /** Open invoices in another currency no revaluation that day covers. */
    foreignInvoicesNotRevalued?: {
      schemaName: string;
      name: string;
      party: string;
      currency: string;
      owed: string;
      /** Issue 432: rates leave it out; what to show the accountant. */
      leftOut?: ForeignPaidBefore['leftOut'][number];
      /** Issue 432: rates would have it for the first time. */
      first?: NonNullable<ForeignPaidBefore['first']>[number];
      /** Issue 439: it changed after the rates of that day (`since`). */
      changed?: { since: string; rate: string; gain: string; later: string[] };
      /** Issue 439: paid, but this of cancelled rates is still in the books. */
      stillInBooks?: string;
    }[];
    /** Issue 439: for the agent, each currency's last rates of that day. */
    foreignRatesAgain?: Record<string, unknown>[];
    /** Issue 432: entries that rates of the ones with `first` count twice. */
    foreignRatesByHand?: ForeignPaidBefore['byHand'];
    /** Issue 186: the accounts; changedSince names the revaluation. */
    foreignAccountsNotRevalued?: {
      account: string;
      currency: string;
      foreignBalance: string;
      bookBalance: string;
      /** A loan or a payable: its credit balance is what is owed. */
      liability?: boolean;
      changedSince: string | null;
      /** Issue 439: for the agent, the rate it had there. */
      ratesAgain?: Record<string, unknown>[];
    }[];
  } | null;
  /** Issues 329, 349: Vietnam, last year's result from 4212 to 4211. */
  yearStart?: YearStartCheck;
  /**
   * v121 (issue 124): a company in Vietnam: what the period's statements
   * leave out (B02 over the period, B01 at its end). Apart from `ready`.
   */
  statementCompleteness?: StatementCompleteness;
  /**
   * Issue 243: equity kept under Liabilities or Assets with a balance at
   * toDate, a reminder (ready is unchanged); absent when none.
   */
  equityOutsideEquity?: {
    count: number;
    equityGroup: boolean;
    accounts: { account: string; rootType: string; balance: string }[];
  };
  /**
   * Issue 255: balances in advance no schedule covers at toDate, a reminder
   * (ready is unchanged); absent when none.
   */
  balancesWithoutSchedule?: { count: number; accounts: unknown[] };
  /** Issue 319: reminders too, by name; the words are the check's own. */
  billsWithoutSchedule?: AllocationsView['billsWithoutSchedule'];
  invoicesWithoutSchedule?: AllocationsView['invoicesWithoutSchedule'];
  /** Vietnam: income in advance that the customer hasn't paid. */
  unpaidDeferred?: AllocationsView['unpaidDeferred'];
  /** Issue 319: months still booked for what was returned. */
  returnedMonths?: ReturnedMonths[];
  /** Issue 301: bills with a part in another year's costs; a reminder. */
  lateBills?: { count: number; bills: LateBill[] };
  /** Issues 405, 409: at a year's end; a reminder. */
  goodsAcrossYearEnd?: GoodsAcrossYearEnd;
  /** Issues 258, 462: sales whose goods left after a VAT rate ended. */
  vatCutShippedLater?: VatShippedLaterView;
  fuelShippedLater?: VatShippedLaterView;
  /** Issues 208, 404: stock that doesn't fit its value; a reminder. */
  stockOffValue?: StockOffValue;
  /** Receipts with a bill's part in the wrong place; a reminder. */
  wrongAmounts?: WrongAmountList;
  /** Issue 358: an amount left after goods went back; a reminder. */
  openAfterReturns?: OpenAfterReturns;
  /** Issue 379: debit notes whose goods haven't gone back, and the reverse. */
  waitingNotes?: WaitingNotes;
  /** Issue 268: approvals withdrawn, and open money; it informs. */
  withdrawnApprovals?: WithdrawnAtClose;
  backsWithoutNote?: BacksWithoutNote;
  matchedAtOtherPrice?: MatchedAtOtherPrice;
  /** Issue 355: receipts whose bills left VAT there; a reminder. */
  openAfterBills?: OpenAfterReturns;
  /** Issue 422: free goods that a bill left out; a reminder. */
  freeGoods?: { count: number; bills: FreeGoods[] };
  /** Issue 460: goods billed at another price; a reminder. */
  otherPrices?: OtherPricesLeft;
  /** Issue 434: bills typed by themselves that may belong to goods; the same. */
  typedBillsLeft?: OtherPricesLeft;
  /** Issue 434: what prices rounded to tens left; the same. */
  smallPricesLeft?: OtherPricesLeft;
  /** Issue 474: VAT that bills made from an order left; the same. */
  orderVatLeft?: OtherPricesLeft;
  /** Issue 379: a discount that goods from an order left; the same. */
  orderDiscountLeft?: OtherPricesLeft;
  /** Issue 440: what can stay on the cost of goods sold; a reminder. */
  restStays?: RestStaysView;
  /** The same after goods were used, or made into others. */
  usedStays?: RestStaysView;
  /** Issue 480: a value that a cancelled production left; the same. */
  madeStays?: RestStaysView;
  /** Issue 443: goods returns that left a wrong stock value; the same. */
  worthOutside?: RestStaysView;
  /** Issue 451: customers' returns posted the wrong way round; the same. */
  returnsWrongWay?: RestStaysView;
  /** Issue 467: stock off after a cancel, at the end of a year; the same. */
  offAfterCancel?: RestStaysView;
  /** Issue 488: a debit note stands, and an earlier one was cancelled. */
  notesAfterCancel?: RestStaysView;
  /** Issue 425: goods that went back before their bill; a reminder. */
  backBeforeBill?: { count: number; bills: FreeGoods[] };
  /** Issue 369: returns posted the wrong way round; a reminder. */
  raisedByReturn?: RaisedByReturn;
  /** Issues 353, 420: invoices whose payments moved held tax wrongly. */
  heldTaxWrong?: HeldTaxWrongList;
  /** Issue 432: invoices that Frappe Books and Pacioli both paid. */
  foreignPaidTwice?: ForeignPaidTwiceList;
  /** Issue 464: till returns sent for each line of an item. */
  returnsSentForEachLine?: SentForEachLineList;
  /** Issue 468: goods brought back at the till that aren't in stock again. */
  returnsWithoutGoods?: ReturnsWithoutGoodsList;
  /** Issue 470: a VND rate changed after a VAT return was recorded. */
  ratesAfterReturn?: RatesAfterReturn;
  /** Posted in another currency at a rate of 1 (agent-tools/ratesOfOne.ts). */
  ratesOfOne?: {
    count: number;
    documents: {
      schemaName: string;
      name: string;
      party: string;
      date: string;
      currency: string;
      /** The same number in the books' currency. */
      total: string;
      owed: string;
    }[];
  };
  /**
   * Task vn12 (issue 116): opening stock counted twice, until the entry that
   * takes it out (`entries`, its drafts) posts. Apart from ready.
   */
  openingStock?: {
    state: 'twice' | 'waiting' | 'changed';
    /** The day the correcting entry is dated. */
    date: string;
    /** Null when changed: the entries took out another amount. */
    amount: string | null;
    entries: string[];
  };
}

export interface YearStartEntry {
  name: string;
  date: string;
  /** From 4212 to 4211; negative: a loss, or moved back. */
  amount: string;
}
/** A year start that is missing, or that moved another amount. */
export interface YearStartWrong {
  fiscalYearEnd: string;
  date: string;
  /** `unsure`: with another entry that may belong to it. */
  kind?: 'missing' | 'wrong' | 'unsure';
  moved: string;
  right: string;
  /** What a draft would move today; not there with `since`. */
  stillToMove?: string;
  /** Of the difference, what another year's start has evened out… */
  evened?: string;
  /** …and what was then moved for this start alone. */
  own?: string;
  entries: YearStartEntry[];
  /** Set right after the period: by `by`, or by a later year start. */
  since?: 'entry' | 'laterYearStart';
  /** Entries after the period; without `since` they moved a part, `byMoved`. */
  by?: YearStartEntry[];
  byMoved?: string;
}
export interface YearStartCheck {
  /** What was wrong on the period's last day: why it isn't ready. */
  onToDate?: YearStartWrong[];
  /** As the books stand today, of any year. */
  missing: { fiscalYearEnd: string; date: string; amount: string }[];
  wrong?: YearStartWrong[];
  askAccountant?: { date: string; entries: YearStartEntry[] }[];
  alsoMoved?: { date: string; entries: YearStartEntry[] }[];
}

/**
 * What the page says of the year starts: `blocks`, why the period isn't
 * ready; `notes`, what is still to do or to ask about one to the day after
 * the period, though the period is ready.
 */
export function yearStartNotes(c: PeriodCloseCheck): {
  blocks: YearStartWrong[];
  notes: YearStartWrong[];
  ask: { date: string; entries: YearStartEntry[] }[];
  /** The starts nothing can be drafted for before the accountant's word. */
  unsure: string[];
} {
  const y = c.yearStart;
  if (!y) return { blocks: [], notes: [], ask: [], unsure: [] };
  const last = addDays(c.toDate, 1);
  const blocks = y.onToDate ?? [];
  const said = new Set(blocks.map((b) => b.date));
  const near = <T extends { date: string }>(rows: T[] | undefined) =>
    (rows ?? []).filter((r) => r.date <= last);
  return {
    blocks,
    notes: [
      ...near(y.wrong)
        .filter((r) => !said.has(r.date))
        .map((w) => ({ ...w, kind: 'wrong' as const })),
      ...near(y.missing)
        .filter((r) => !said.has(r.date))
        .map((m) => ({
          fiscalYearEnd: m.fiscalYearEnd,
          date: m.date,
          kind: 'missing' as const,
          moved: '0',
          right: m.amount,
          stillToMove: m.amount,
          entries: [],
        })),
    ].sort((a, b) => a.date.localeCompare(b.date)),
    ask: [
      // Still open: from the day of its first entry on.
      ...(y.askAccountant ?? []).filter(
        (a) => said.has(a.date) || a.entries.some((e) => e.date <= c.toDate)
      ),
      // The start is right all the same: only in the entry's own period.
      ...(y.alsoMoved ?? [])
        .map((a) => ({
          ...a,
          entries: a.entries.filter(
            (e) => e.date >= c.fromDate && e.date <= c.toDate
          ),
        }))
        .filter((a) => a.entries.length > 0),
    ],
    unsure: (y.askAccountant ?? []).map((a) => a.date),
  };
}

/**
 * Ready, with a notice to read first (Product/UX, issue 312): never an all
 * clear, on Month end or on Home.
 */
export function readFirst(c: PeriodCloseCheck): boolean {
  const { notes, ask } = yearStartNotes(c);
  return (
    // Issue 405: goods to invoice, or to ship, before the year ends.
    !!c.goodsAcrossYearEnd ||
    // Issues 258, 462: before the VAT return is filed.
    !!c.vatCutShippedLater ||
    !!c.fuelShippedLater ||
    // Issues 208, 404: it holds nothing up, but it is read first.
    !!c.stockOffValue ||
    !!c.wrongAmounts?.count ||
    !!c.openAfterReturns?.count ||
    !!c.openAfterBills?.count ||
    !!c.freeGoods?.count ||
    !!c.otherPrices?.count ||
    !!c.typedBillsLeft?.count ||
    !!c.smallPricesLeft?.count ||
    !!c.orderVatLeft?.count ||
    !!c.orderDiscountLeft?.count ||
    !!c.restStays ||
    !!c.usedStays ||
    !!c.madeStays ||
    !!c.worthOutside ||
    !!c.returnsWrongWay ||
    !!c.offAfterCancel ||
    !!c.notesAfterCancel ||
    !!c.backBeforeBill?.count ||
    !!c.raisedByReturn?.count ||
    // Issue 452: a question, asked only twice.
    !!c.matchedAtOtherPrice?.count ||
    !!c.heldTaxWrong?.count ||
    !!c.foreignPaidTwice?.count ||
    !!c.returnsSentForEachLine?.count ||
    !!c.returnsWithoutGoods?.count ||
    !!c.ratesOfOne?.count ||
    !!c.ratesAfterReturn?.length ||
    notes.length + ask.length > 0
  );
}

/** models/inventory/openAfterReturns.ts; the amounts as text. */
export interface OpenAfterReturns {
  count: number;
  /** Goods received, not yet invoiced. */
  account: string;
  /** Cost of goods sold. */
  cost: string;
  receipts: {
    receipt: string;
    date: string;
    party: string;
    items: string[];
    documents: { schemaName: string; name: string }[];
    /** Above 0: on its debit side, so the goods cost too little. */
    amount: string;
  }[];
}

/** models/inventory/waitingNotes.ts; the amounts as text. */
interface WaitingDocument {
  name: string;
  date: string;
  party: string;
  receipt: string;
  /**
   * `left`: in stock on the last day, when that is fewer. `never`: as many
   * were billed and haven't come, so the note can be for those.
   */
  goods: { item: string; units: number; left?: number; never?: number }[];
  amount: string;
  /** After the period: what settles some or all of it. */
  later: { name: string; date: string }[];
}
export interface WaitingNotes {
  count: number;
  /** Goods received, not yet invoiced. */
  account: string;
  documents: (WaitingDocument & {
    /** Such goods that went back with no bill for them; at its price? */
    others: {
      name: string;
      item: string;
      units: number;
      rate: number;
      isSame?: true;
      /** Who approved the note after these had gone back, and when. */
      approved?: { person: string; decidedAt: string };
      /** What took the same goods after it; the first 20. */
      since?: {
        count: number;
        /** What can end in the wrong place, at most; not there if unknown. */
        most?: string;
        documents: { schemaName: string; name: string }[];
      };
    }[];
  })[];
}
/** Issue 452: a debit note that counts as that of goods at another price. */
export interface MatchedAtOtherPrice {
  count: number;
  documents: {
    note: string;
    back: string;
    receipt: string;
    party: string;
    date: string;
    backDate: string;
    item: string;
    units: number;
    rate: number;
    price: number;
    /** On the goods' value, with a minus: off it. None if it can't be told. */
    amount?: string;
    /** The debit note at `rate` that came since: one goods return is left. */
    other?: string;
    /** With `other`: first in, first out, so what was sold can keep a part. */
    isFirstIn?: true;
    /** Asked once more in the financial year's last month. */
    again?: true;
  }[];
}
export interface BacksWithoutNote {
  count: number;
  account: string;
  documents: (WaitingDocument & {
    owed: string;
    isPaid: boolean;
    /** What is unpaid of the bill, when that is less than `owed`. */
    open?: string;
    /** The bill has them at several prices: `owed` is an average. */
    isAverage?: true;
    /** Issue 425: only if that bill has them; `backBeforeBill` asks. */
    ifOn?: { item: string; bill: string }[];
  })[];
}

/** models/inventory/raisedByReturn.ts; the amounts as text. */
export interface RaisedByReturn {
  count: number;
  receipts: {
    receipt: string;
    party: string;
    items: string[];
    /** The goods returns, posted the wrong way round. */
    returns: string[];
    /** How much stock in hand is below the stock ledger. */
    amount: string;
    entry: { account: string; side: 'debit' | 'credit'; amount: string }[];
    /** One with the receipt's number is posted already. */
    hasEntry: boolean;
  }[];
}

/** agent-tools/till/sentForEachLine.ts; the total as text. */
export interface SentForEachLineList {
  count: number;
  returns: {
    name: string;
    date: string;
    returnAgainst: string;
    session: string;
    posted: boolean;
    total: string;
    goods: { item: string; typed: number; recorded: number }[];
  }[];
}

/** agent-tools/vat/filedRates.ts: by return, what to say about it. */
export type RatesAfterReturn = { period: string; say: SaidSentence[] }[];

/** agent-tools/till/returnsWithoutGoods.ts. */
export interface ReturnsWithoutGoodsList {
  count: number;
  returns: {
    name: string;
    date: string;
    returnAgainst: string;
    goods: { item: string; missing: number; serial?: true }[];
    /** Receipts by hand of these goods since. */
    entered?: { name: string; date: string }[];
  }[];
}

/** agent-tools/foreignPaidTwice.ts; the amounts as text. */
export interface ForeignPaidTwiceList {
  count: number;
  invoices: {
    schemaName: string;
    name: string;
    party: string;
    currency: string;
    /** Less its credit notes; `sentBack`: what these took off. */
    total: string;
    sentBack?: string;
    payments: string[];
    old: string;
    entries: string[];
    paid: string;
    tooMuch: string;
    exact: boolean;
    /** The rate on the day of `payments` that would make it right. */
    rates?: { invoice: string; needed: string };
  }[];
}

/** agent-tools/heldTaxWrong.ts; the amounts as text. */
export interface HeldTaxWrong {
  /** Paid in full; not yet, and too much was moved; or it can't be read. */
  kind: 'paid' | 'open' | 'unknown';
  schemaName: string;
  name: string;
  hasNote?: true;
  held: string;
  account: string;
  /** Not for `unknown`. */
  moved?: string;
  right?: string;
  amount?: string;
  /** The entry; for `paid` only. */
  debit?: string;
  credit?: string;
  settledBy: { schemaName: string; name: string; date: string }[];
}
export interface HeldTaxWrongList {
  count: number;
  invoices: HeldTaxWrong[];
  /** The paid ones together, too much and too little apart. */
  totals: {
    held: string;
    account: string;
    tooMuch: boolean;
    amount: string;
    count: number;
  }[];
  /** Whether the tax is called VAT there. */
  isVat: boolean;
}

export interface StatementWarning {
  form: string;
  account: string;
  accountNumber: string | null;
  label: string;
  /** Debit positive. */
  amount: string;
  /** B02 only: how much higher (positive) its profit is than the books'. */
  profitEffect?: string;
  words: { local: string; en: string };
}

export interface StatementCompleteness {
  forms: { form: string; fromDate?: string; toDate?: string; asOf?: string }[];
  complete: boolean;
  warnings: StatementWarning[];
  unread?: { form: string; reason: string; message: string }[];
}

/** The account named once: a stored name already starts with its number. */
export function warningAccount(w: StatementWarning): string {
  return w.label === w.account || w.label.startsWith(`${w.account} `)
    ? w.label
    : `${w.account} (${w.label})`;
}

/** The B01 form named beside a B02 warning (the pair the check read). */
export function positionForm(c: StatementCompleteness): string {
  return c.forms.find((f) => f.asOf)?.form ?? '';
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar date `n` days later (UTC arithmetic, no time zone). */
export function addDays(date: string, n: number): string {
  const m = ISO.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
  return d.toISOString().slice(0, 10);
}

/** The last day of the date's month. */
export function monthEnd(date: string): string {
  const m = ISO.exec(date);
  if (!m) return date;
  return new Date(Date.UTC(+m[1], +m[2], 0)).toISOString().slice(0, 10);
}

/**
 * The period month end starts on: the month after the lock (from the day
 * after it, to that month's end), or with no lock the month before today's.
 */
export function closeDefault(
  lockDate: string | null,
  today: string
): { from: string; to: string } {
  if (lockDate && ISO.test(lockDate)) {
    const from = addDays(lockDate, 1);
    return { from, to: monthEnd(from) };
  }
  const m = ISO.exec(today);
  if (!m) return { from: today, to: today };
  const first = `${m[1]}-${m[2]}-01`;
  const lastOfPrevious = addDays(first, -1);
  return { from: `${lastOfPrevious.slice(0, 8)}01`, to: lastOfPrevious };
}

/**
 * What setting the lock to `target` does, from `current`: close (forward,
 * or a first lock), reopen (back, or removed), or nothing.
 */
export type LockChangeKind = 'close' | 'reopen' | 'same';

export function lockChange(
  current: string | null,
  target: string | null
): LockChangeKind {
  if (target === current) return 'same';
  if (target === null) return 'reopen';
  if (current === null || target > current) return 'close';
  return 'reopen';
}

/** The core's minimum for a reopening's reason. */
export const REOPEN_REASON_MIN = 10;

/** The i18n key of what is wrong with the reason, or null. */
export function lockReasonIssue(
  kind: LockChangeKind,
  reason: string
): string | null {
  const r = reason.trim();
  if (!r) return 'close.issue.reason';
  if (kind === 'reopen' && r.length < REOPEN_REASON_MIN)
    return 'close.issue.reopenReason';
  return null;
}

/** The body of `POST /api/approvals/period-lock`, as the Human. */
export function lockBody(
  current: string | null,
  target: string | null,
  approverId: string,
  reason: string
): {
  lockDate: string | null;
  reopen?: true;
  approverId: string;
  approverKind: 'human';
  reason: string;
} {
  return {
    lockDate: target,
    ...(lockChange(current, target) === 'reopen' ? { reopen: true } : {}),
    approverId,
    approverKind: 'human',
    reason: reason.trim(),
  };
}

export type CloseItem = NotReady | 'bankRemoved' | 'unnamed';

/**
 * The check's items, in the order to clear them, with how many are open.
 * Issue 349: when the period isn't ready, one of them is always open. Last
 * year's result is there only when it isn't right; `unnamed` is a reason this
 * page has no name for.
 */
export function checkItems(c: PeriodCloseCheck): {
  key: CloseItem;
  count: number;
  ok: boolean;
}[] {
  const items: { key: CloseItem; count: number; ok: boolean }[] = [
    { key: 'drafts', count: c.drafts.count, ok: c.drafts.count === 0 },
    {
      key: 'approvals',
      count: c.openApprovals.count,
      ok: c.openApprovals.count === 0,
    },
    {
      key: 'bank',
      count: c.unreconciledBankLines.count,
      ok: c.unreconciledBankLines.count === 0,
    },
    {
      key: 'trialBalance',
      count: c.trialBalance?.balanced ? 0 : 1,
      ok: !!c.trialBalance?.balanced,
    },
  ];
  if (c.notReady?.includes('yearStart'))
    items.push({ key: 'yearStart', count: 1, ok: false });
  const open = new Set<string>(items.filter((i) => !i.ok).map((i) => i.key));
  // Issue 497: the server's reason for both is `bank`.
  const removed = c.removedBankLines?.count ?? 0;
  if (removed) {
    const at = items.findIndex((i) => i.key === 'bank') + 1;
    items.splice(at, 0, { key: 'bankRemoved', count: removed, ok: false });
    open.add('bank');
  }
  if (
    c.ready === false &&
    (!open.size || (c.notReady ?? []).some((k) => !open.has(k)))
  )
    items.push({ key: 'unnamed', count: 1, ok: false });
  return items;
}

/**
 * Product/UX (issue 349): the only thing open is a year start that was set
 * right after the period. There is nothing to do in it: it is there to
 * review, and the owner may close.
 */
export function correctedLater(c: PeriodCloseCheck): boolean {
  const open = checkItems(c).filter((i) => !i.ok);
  const { blocks } = yearStartNotes(c);
  return (
    open.length === 1 &&
    open[0].key === 'yearStart' &&
    blocks.length > 0 &&
    blocks.every((b) => !!b.since)
  );
}

/** The lock history newest first, a page at a time (`shown` entries). */
export function historyPage<T>(
  history: T[],
  shown: number
): { rows: T[]; more: boolean } {
  const newest = [...history].reverse();
  return { rows: newest.slice(0, shown), more: newest.length > shown };
}
