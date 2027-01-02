/**
 * Period close and year-end (Spike 08 r3, issue #35).
 *
 * - get_period_close_check (read): what stands between a period and its
 *   close: drafts and open approvals dated in it, unreconciled bank lines,
 *   whether the trial balance balances, the lock, and at a fiscal year's
 *   end, its closing entries.
 * - create_draft_closing_entries (write, drafts only): the year-end closing
 *   entries from the regional pack (models/closing/yearEnd.ts), for
 *   approval like any draft.
 *
 * Agents cannot lock or reopen a period: that is the approver surface
 * (POST /api/approvals/period-lock, models/closing/periodLock.ts).
 */
import { ratesViews } from '../foreignPaidBefore';
import { ratesOfOne } from '../ratesOfOne';
import { vndRateView } from '../vndRate';
import { distributionsNotPosting } from '../approvedDistributions';
import { withOpenControlFindings } from '../controls/findings';
import { costOfSalesTypes } from '../costOfSalesType';
import { equityOutsideEquity } from '../equityOutsideEquity';
import { allocationStates } from 'models/allocations/allocations';
import { sourcesOut, withoutScheduleOut } from './allocations';
import { returnedMonthsOut } from '../returnedMonths';
import { NOT_READY } from '../closeReasons';
import type { NotReady } from '../closeReasons';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  ensureOwnerAccounts,
  isSoleProprietorOn,
  OwnerAccountError,
} from 'models/soleProprietor/accounts';
import {
  foreignAccountsNotRevalued,
  foreignInvoicesNotRevalued,
  lastInvoiceRates,
} from 'models/baseModels/JournalEntry/foreignCurrency';
import { getPeriodLock } from 'models/closing/periodLock';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  closingEntryNames,
  leftAfterClosing,
  closingPack,
  draftClosingEntries,
  isFiscalYearEnd,
  yearStartStates,
  unneededYearStarts,
  OVER_DISTRIBUTED,
  planYearEndClosing,
  planYearStartOnly,
} from 'models/closing/yearEnd';
import type { YearStartPlan } from 'models/closing/yearEnd';
import type { OpenYearStart, YearStartMove } from 'models/closing/yearStarts';
import { calendarDateString } from 'models/posting/postingContent';
import { bookStartOpeningRowsOn } from 'reports/statements/ledger';
import {
  describeApproval,
  listApprovalRecords,
  POSTABLE_SCHEMAS,
} from '../approvals';
import { describeBatch, getBatchItems, listBatches } from '../batches';
import { AgentToolError, fieldError } from '../errors';
import {
  companyCurrency,
  JOURNAL_ENTRY,
  loadDoc,
  serializeJournalEntry,
} from '../helpers';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { openingStock } from 'models/openings/openingStock';
import { goodsAcrossYearEnd } from '../goodsAcrossYearEnd';
import { vatShippedLater } from '../vatShippedLater';
import { stockOffValue } from '../stockOffValue';
import { lateBills } from '../lateBills';
import { heldTaxTotals, heldTaxWrong } from '../heldTaxWrong';
import { foreignPaidTwice } from '../foreignPaidTwice';
import { returnsWithoutGoods } from '../till/returnsWithoutGoods';
import { sentForEachLine } from '../till/sentForEachLine';
import { questionsIn } from '../asking/besideView';
import { ratesAfterReturn } from './vatReturn';
import { openAfterBills } from 'models/inventory/openAfterBills';
import { backBeforeLeft } from '../backBeforeBill';
import { freeGoodsLeft } from '../freeGoodsNote';
import { orderDiscountLeft } from '../orderDiscountNote';
import { orderVatLeft } from '../orderVatNote';
import { priceLists } from '../pricesLeft';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { restsOn } from '../restStays';
import { openAfterReturns } from 'models/inventory/openAfterReturns';
import type { OpenAfterReturn } from 'models/inventory/openAfterReturns';
import { raisedByReturn } from 'models/inventory/raisedByReturn';
import { valuationMethodOf } from 'models/inventory/valuation';
import { waitingNotes } from 'models/inventory/waitingNotes';
import type { WaitingNote } from 'models/inventory/waitingNotes';
import type { Money } from 'pesa';
import { wrongAmountList } from '../wrongAmounts';
import { moneyToString } from '../money';
import { openingStockNote } from '../openings';
import { removedInPeriod } from '../removedBankLines';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, ToolContext, WriteTool } from '../types';
import { customsToday } from '../vat/customs';
import { customsIssues } from '../vat/customsIssues';
import { filedReturns } from '../vat/filedReturns';
import { getTrialBalance, withLedgerSnapshot } from './trialBalance';
import { withNoteApproved } from '../noteApproved';
import { withdrawnAtClose } from '../withdrawnAtClose';
import { statementCompleteness } from './closeStatements';

import {
  SOURCE_DOCUMENTS,
  SOURCE_LINK,
  isKept,
  isStored,
  sourcesDir,
} from '../sources/store';

const LIST_LIMIT = 500;

/* ------------------------------------------------------------------ */
/* The pre-close check                                                 */
/* ------------------------------------------------------------------ */

const checkInput = s.object({
  fromDate: s.date('First day of the period (inclusive).'),
  toDate: s.date('Last day of the period (inclusive).'),
});

type DocRef = { schemaName: string; name: string; date: string };

async function draftsIn(fyo: Fyo, from: string, to: string) {
  const out: (DocRef & { party: string | null })[] = [];
  for (const schemaName of POSTABLE_SCHEMAS) {
    // A stock movement has no party (#18: stock drafts count here too).
    const hasParty = fyo.schemaMap[schemaName]?.fields.some(
      (f) => f.fieldname === 'party'
    );
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', ...(hasParty ? ['party'] : [])],
      filters: { submitted: false, cancelled: false },
    })) as Record<string, unknown>[];
    for (const r of rows) {
      const date = calendarDateString(r.date);
      if (!date || date < from || date > to) continue;
      out.push({
        schemaName,
        name: String(r.name),
        date,
        party: (r.party as string) || null,
      });
    }
  }
  return out.sort((a, b) =>
    a.date === b.date
      ? a.name.localeCompare(b.name)
      : a.date.localeCompare(b.date)
  );
}

async function documentDate(fyo: Fyo, schemaName: string, name: string) {
  if (!(await fyo.db.exists(schemaName, name))) return null;
  const row = (await fyo.db.get(schemaName, name, ['date'])) as {
    date?: unknown;
  };
  return calendarDateString(row.date);
}

/**
 * Approvals and batches still open: an approval pending or approved and not
 * used, unless its effectiveStatus says it is done with (lead r51, agent-dev's
 * r14 review): `unused` (its document posted under another approval, was
 * cancelled or is gone: it authorises nothing), `posted` or `lapsed`. A
 * stale one is open (it needs a new approval or a discard), and so is an
 * `invalid` one (a tampered row someone must look at). A batch's items whose
 * document is still a draft (one posted elsewhere or discarded is not open),
 * in a batch not superseded.
 */
const DONE_WITH = new Set(['unused', 'posted', 'lapsed']);

async function stillDraft(fyo: Fyo, schemaName: string, name: string) {
  if (!(await fyo.db.exists(schemaName, name))) return false;
  const row = (await fyo.db.get(schemaName, name, [
    'submitted',
    'cancelled',
  ])) as { submitted?: unknown; cancelled?: unknown };
  return !Number(row.submitted) && !Number(row.cancelled);
}

async function openApprovalsIn(fyo: Fyo, from: string, to: string) {
  const inPeriod = (d: string | null) => !!d && d >= from && d <= to;
  const singles = [];
  // ga7 (#157): only the statuses that can be open (the same records, in
  // the same order: a rejected or superseded one never was), not every
  // approval the company ever had, each read on its own.
  for (const a of await listApprovalRecords(fyo, {
    statuses: ['pending', 'approved'],
  })) {
    const maybe =
      a.status === 'pending' || (a.status === 'approved' && !a.consumedAt);
    if (!maybe) continue;
    // #53 (lead r109): a purchase order's confirm approval posts nothing,
    // so it never holds a period open (the core's period lock skips it too).
    if (a.action === 'confirm') continue;
    const date = await documentDate(fyo, a.schemaName, a.name);
    if (!inPeriod(date)) continue;
    const { effectiveStatus } = await describeApproval(fyo, a, {
      checkPosting: false,
    });
    if (DONE_WITH.has(effectiveStatus)) continue;
    singles.push({
      id: a.id,
      action: a.action,
      status: a.status,
      effectiveStatus,
      schemaName: a.schemaName,
      name: a.name,
      date,
    });
  }

  const batches = [];
  for (const b of await listBatches(fyo)) {
    if (b.status === 'rejected' || b.supersededBy) continue;
    // verifier-2 r66 note 2, lead r62: a lapsed batch (a draft of it
    // discarded after a refused submit) posts nothing, as a lapsed single;
    // its other drafts still count under drafts.
    const { effectiveStatus } = await describeBatch(fyo, b);
    if (DONE_WITH.has(effectiveStatus)) continue;
    const items = await getBatchItems(fyo, b.id);
    const open = [];
    for (const i of items)
      if (!i.consumedAt && (await stillDraft(fyo, i.schemaName, i.name)))
        open.push(i);
    if (!open.length) continue;
    const dated: DocRef[] = [];
    for (const i of open) {
      const snapshotDate =
        typeof i.snapshot?.date === 'string' ? i.snapshot.date : null;
      if (inPeriod(snapshotDate)) {
        dated.push({
          schemaName: i.schemaName,
          name: i.name,
          date: snapshotDate!,
        });
      }
    }
    if (!dated.length) continue;
    batches.push({
      id: b.id,
      status: b.status,
      openItems: open.length,
      inPeriod: dated.length,
      documents: dated.slice(0, LIST_LIMIT),
    });
  }
  return { singles, batches };
}

async function unreconciledIn(fyo: Fyo, from: string, to: string) {
  const rows = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: [
      'name',
      'account',
      'date',
      'amount',
      'currency',
      'foreignAmount',
      'description',
      'status',
    ],
    filters: { status: ['in', ['Unreconciled', 'Drafted']] } as never,
  })) as Record<string, unknown>[];
  return rows
    .map(
      (r) =>
        ({ ...r, date: calendarDateString(r.date) } as Record<
          string,
          unknown
        > & { date: string | null })
    )
    .filter((r) => !!r.date && r.date >= from && r.date <= to)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((r) => ({
      name: String(r.name),
      account: String(r.account),
      date: r.date as string,
      status: String(r.status),
      amount: moneyToString(fyo.pesa(String(r.amount ?? 0) || '0')),
      currency: (r.currency as string) || companyCurrency(fyo),
      foreignAmount: r.foreignAmount
        ? moneyToString(fyo.pesa(String(r.foreignAmount)))
        : null,
      description: (r.description as string) || null,
    }));
}

/** agent r208 (#100 P4; Product/UX words-r208-p4 S3-2). */
export const PARTNERS_CLOSE_LEAD =
  "The year's result goes to each partner's capital by their shares over the days, as below; the close is a draft for approval. If the year's entries, drawings or the partners' shares change before it posts, it can't post: it's discarded and drafted again.";

/** Issue 439: rates as create_draft_revaluation takes them. */
const ratesInput = (
  fyo: Fyo,
  rates: Awaited<ReturnType<typeof lastInvoiceRates>>
) =>
  Object.entries(rates).map(([currency, given]) => {
    const both = typeof given === 'object';
    const rate = both ? given.receivable : given;
    if (both && given.payable !== rate) return { currency, ...given };
    const { vndRate } = vndRateView(fyo, currency, rate);
    return { currency, ...(vndRate ? { vndRate } : { rate }) };
  });

/** Issue 432: with what rates would say of those that had old payments. */
async function notRevalued(fyo: Fyo, date: string) {
  const all = await foreignInvoicesNotRevalued(fyo, date);
  const of = <T>(list: (T | undefined)[]) =>
    list.filter((x): x is T => x !== undefined);
  const { leftOut, first, byHand } = await ratesViews(fyo, date, {
    leftOut: of(all.map((one) => one.leftOut)),
    first: of(all.map((one) => one.first)),
  });
  const again = all.some((one) => one.changed || one.stillInBooks)
    ? await lastInvoiceRates(fyo, date)
    : {};
  const same =
    (one: { schemaName: string; name: string }) =>
    (x: { schemaName: string; name: string }) =>
      x.schemaName === one.schemaName && x.name === one.name;
  return {
    foreignInvoicesNotRevalued: all.map((one) => ({
      ...one,
      ...(one.leftOut ? { leftOut: leftOut?.find(same(one)) } : {}),
      ...(one.first ? { first: first?.find(same(one)) } : {}),
      ...(one.changed
        ? {
            changed: {
              ...one.changed,
              ...vndRateView(fyo, one.currency, one.changed.rate),
            },
          }
        : {}),
    })),
    ...(byHand ? { foreignRatesByHand: byHand } : {}),
    ...(Object.keys(again).length
      ? { foreignRatesAgain: ratesInput(fyo, again) }
      : {}),
  };
}

/** The setting and the change in force differ (periodLock.ts isUnsure). */
const LOCK_UNSURE =
  'The last change to the closing date may not have taken effect. `lockDate` is what is in force; null means that no period is closed. Ask the Human whether that is intended. Only an approver changes it, or confirms that it is right, on Month end.';

export const getPeriodCloseCheckTool: ReadTool = {
  name: 'get_period_close_check',
  kind: 'read',
  description:
    "Before a period is closed (locked): what is still open in fromDate..toDate (both inclusive). `drafts`: unposted sales and purchase invoices, payments and journal entries dated in it. `openApprovals`: single approvals and approval batches still pending, or approved and not posted yet, for documents dated in it. `distributionsNotPosting` (issue 265), only when there are any: approved income distributions among them that posting would refuse now (name, date, approvalId, and `stale.why`), so each keeps the period not ready. To end one listed here: submit_document (it is refused), then discard_draft (its approval lapses). Never do that with a distribution that isn't listed: it would post. `withdrawnApprovals` (issue 268), only when there are any: approvals that a person withdrew for documents dated in it as they were approved, and what became of each (`state`, `changed`; `instead`: entered since, may stand for one that is gone). It doesn't change `ready`. The first `open` of `rows` have open money and stand in every later period too until a person answers: `unknown`: nobody knows whether it was sent, so don't have it sent or entered again; `sentOther`: enter what the bank statement shows, once the Human tells you; `sent`: it left on `money.on`, and no posted payment with that amount and payee has that date. Never have it sent again. With `money.otherDay` as much is posted on another day, or was before the withdrawal (it can be entered twice): the Human says on that page whether it is this money; don't enter or request anything before. Otherwise the books need it, dated `money.on`: request the draft's approval if it has that date; no tool changes a draft payment or journal entry, so else have a waiting request rejected, discard the draft and enter it again. `money.wrongDay`, not open: a person named these, but their date isn't `money.on`: cancel and enter them again with it. Only who withdrew it, or the owner, answers, on the page of `approval`: give them that link. `unreconciledBankLines`: statement lines dated in it not reconciled yet (Unreconciled or Drafted). `removedBankLines`, only when there are any: lines taken out with remove_bank_line, with who and why; `count` of them keep the period not ready until a person closes it with a reason (`closed: true` once the books are closed up to that day), and `earlier` (`earlierCount`) are from earlier months that aren't closed yet, which closing this one closes too. `linesNotListed` and `earlierNotListed`: how many more there are than are listed; for those, ask again for fewer days, or for the earlier month, and if one day has more than are listed, say that the rest is unchecked. Tell the Human about each. `trialBalance`: whether the ledger balances for the period, as posted (`balanced`), with get_trial_balance's totals as it shows them (an Opening Entry that starts the books on fromDate in the opening, not the period) and, when there is one, `openingEntries`, those entries ({ name, date }); the check and what closing drafts don't depend on that split. `lock`: the books are closed up to `lockDate` (null: not locked), and the last change. When toDate is a fiscal year's last day, `yearEnd` has `closingLeft` (issue 439; absent with none) when closing entries are posted and some income or costs of the year aren't in them: their net (negative: a loss; it can be 0 with both still to close). After any rates that are due, draft them again with create_draft_closing_entries: they take only that, and the first ones stay. It also gives the year (`fiscalYearStart`, `fiscalYearEnd`; `otherLength: true` when it is a first fiscal year that isn't 12 months, named by both dates), its posted closing entries and closing drafts, and `foreignInvoicesNotRevalued`: the open foreign-currency invoices at that day that no revaluation of invoices dated that day has covered yet (schemaName, name, party, currency, owed in its currency), a reminder to run create_draft_revaluation { invoices: true } before the documents dated after it (it does not change `ready`); one with `leftOut` (issue 432: Frappe Books recorded a payment on it without the foreign amount, dated after that day, or `atOne`: it was posted at an exchange rate of 1) those rates leave out: tell the Human its `note`, for their accountant; one with `first` they would count for the first time by what is open, and `foreignRatesByHand` names the entries that can be a gain or loss booked by hand for those (it would count twice): tell the Human both notes before you draft rates; one with `changed` (issue 439) was in rates of that day (`since`, at `rate`, for đồng on other books `vndRate`) and changed after them, as a payment, a credit note or other rates of that day were cancelled: made again they book `gain` on it (negative: a loss); one with `stillInBooks` is paid, but that amount of cancelled rates is still on its account, and rates made again take it away. When the cancelled payment was on a foreign-currency account, that account is in `foreignAccountsNotRevalued` too. Was the cancelled payment on a foreign-currency account, and will it be entered again with a date before that day? Then don't draft rates yet: posting refuses such a date while rates of that day stand on the account. Tell the Human: note the rates, cancel the rates entry that has this account, enter the payment, then draft the same rates again. If that account has another later entry as well, or the cancel is refused, the accountant decides. For both, first ask the Human whether the accountant has booked the difference already (Pacioli can't see that entry here and goes on naming the invoice: then draft nothing, for the other invoices either, as `invoicesOnly` takes every open one and it would count twice; the accountant books the others by hand too). Then, with their go-ahead, call create_draft_revaluation with invoicesOnly: true and `rates` exactly as in `foreignRatesAgain` (each currency's last rates of that day; the rates of `since` alone can be old for another currency). Without `foreignRatesAgain`, or when it lacks a currency that is needed, no rates of that day stand for it: ask the Human for the closing rate. `later` names documents dated after that day that are cancelled first, the last one first, and entered again on their own dates once the rates are posted (undo a bank match first and make it again; when one can't be cancelled, the accountant books the difference: never do both). Once they are posted, draft closing entries again if the year's were posted, and if its corporate income tax is booked already, have it calculated again (the accountant says what part of the difference counts for tax); and, when there are any, `foreignAccountsNotRevalued`: every foreign-currency account (bank, cash, deposit, loan, receivable or payable) with a balance in its currency at that day that isn't at the rate of a revaluation dated that day: account, currency, foreignBalance, bookBalance (debit positive), `liability` (true for a loan or a payable: a negative balance is what is owed), and `changedSince`, the revaluation that covered it when entries dated on or before that day have moved it since. Beside `changedSince`, `ratesAgain` is the rate that the account had there: with the Human's go-ahead draft it again with `accounts` naming only the accounts with that same rate, without invoices, one draft for each rate, so an account at another bank's rate stays as it is (issue 439). When the year is closed or its tax return filed, the Human asks their accountant before that. An account can have 0 in its currency and still an amount in the books, as after a payment on it was cancelled: that draft takes it away. With `changedSince` null, no revaluation was found at that day: say that, not that one is missing, because an account already at the closing rate leaves no entry (create_draft_revaluation drafts nothing when nothing changes), and then there is nothing to do. It doesn't change `ready` either. `ready` is true when nothing is open, the trial balance balances and, in Vietnam, last year's result is right on 4211 on toDate. When it is false, `notReady` names each reason: drafts, approvals, bank (statement lines), trialBalance, yearStart. Issue 329 (Vietnam), `yearStart` beside `missing`: `wrong`, a year start (4212 to 4211) whose posted entries together don't move last year's result: moved, right, stillToMove (negative: for a profit, too much was moved; for a loss, a loss still to move), entries; `ready` is false when 4211 is wrong for it on toDate, and create_draft_closing_entries with yearStartOnly drafts the difference. `onToDate`, with `yearStart` in `notReady`: what was wrong on toDate itself (kind missing or wrong; `off`, by how much; `stillToMove`, what a draft would move today: less than `off` when `evened` of it evened out with another year's start, `own` being what was moved for this start alone, or `by` moved `byMoved` after toDate); with `since` it has been set right after that day, by an entry of the same year (`by`) or a later year start, so draft nothing: tell the Human that only this period's figures of 4211 are off, and to ask the accountant if they need them. Reminders that don't change `ready`: `askAccountant`, entries between 4212 and 4211 that may or may not be last year's result; `alsoMoved`, such entries beside a year start that is right; `evened`, a wrong one that a later year start has set right: leave it. #124: `statementCompleteness` (a company in Vietnam whose own statements apply): the profit statement over the period (VN-B02-DNN on Circular 133, VN-B02-DN on Circular 99) and the position statement at toDate (VN-B01a-DNN, VN-B01-DN) are read, and each account one of them leaves out (its `leftOut`) with a non-zero figure is a warning: form, account, label, amount (debit positive), on B02 `profitEffect` (how much higher B02's profit is than the books' income less expenses, so the B01/B02 gap it explains: 611's purchases not allocated, for one), and `words` (local, English) with the way out (allocate or close the account first). `complete` is false while there is one; `unread` names a statement that couldn't be read for the period. It does not change `ready`: report both, and with ready true and warnings say that nothing is open but the profit can't be relied on yet. A warning clears once the account's figure is resolved. `openingStock` (Vietnam, #116), only while the opening's stock is wrong in the books because it was also received item by item: `state` twice (nothing takes it out yet: create_draft_opening_stock_offset) or waiting (`entries` are drafted and not posted), and the `amount`; or changed (`entries` took out another amount than the opening holds now, so the stock isn't the items' value: `note` gives the figures and the way out). `date` is the day the correcting entry is dated: correct it before that day is closed, or the books must be reopened first. It doesn't change `ready`. Issue 231: `missingSourceFiles`, when there are any: the source files attached to documents dated in the period (not cancelled) that aren't in the company's sources/ folder or no longer match their hash ({ count, files: schemaName, name, date, fileName, sha256 }); opening the company puts one back when a backup kept it. `sourceFilesNotKept`, the same shape: files there that no backup keeps yet (backups/sources/), so the backups alone wouldn't bring them back; the next backup (opening the company) keeps them. Neither changes `ready`. Issue 237: `openControlFindings` ({ count, rules: count per rule }) when the period has open control findings (get_control_findings lists them), or `controlFindingsUnavailable` ('control findings unavailable: <code>') when they could not be read; a reminder, never a block: neither changes `ready`, and the rest of the answer is as without them. Issue 243: `equityOutsideEquity` ({ count, equityGroup, accounts }) when accounts that are equity by name (share capital, reserves and surplus, …) are kept under another root and have a balance at toDate, so the balance sheet counts it as debt or as an asset: each with its balance and a `sentence` giving the way out (a journal entry to an equity account, made by the accountant; with `equityGroup` false the chart has no Equity group yet). A reminder: `ready` is unchanged. `costOfSalesType` ({ count, accounts }) when a chart's cost of sales has no type Cost of Goods Sold (or a loss on selling fixed assets has it) and an amount in the period: the period's stock days and gross margin leave it out (or count it); each with its `sentence` (the way out). A reminder too. Issue 255: `balancesWithoutSchedule` ({ count, accounts }) when an account for costs or income in advance has a balance at toDate that no schedule covers, as get_allocation_schedules lists them in accountsWithoutSchedule (without those a later schedule already explains or covers, unless the balance is on the wrong side): the reason, and words for the owner. It can be right as it is, so tell the owner once; `ready` is unchanged. Issue 319: `billsWithoutSchedule` and `aboveSource`, when there are any, as get_allocation_schedules has them as at toDate: posted bills for costs paid in advance that no schedule spreads, and schedules that together spread more than their bill; `invoicesWithoutSchedule`, the same for invoices with income in advance; `unpaidDeferred` (Vietnam), the part of that income that customers haven't paid by toDate: tell the Human the words, who asks the accountant, and never record a payment or move a line only to make it go away; `returnedMonths`, the schedules with more booked than a return of their invoice or bill left, until that is corrected: tell the Human what its `words` say, and cancel or draft those months only when they ask, each approved as usual; for closed months the accountant decides. `ready` is unchanged. Issue 301 (Vietnam): `lateBills` ({ count, bills }) when a supplier's bill dated in the period, or whose goods left in it, has a part in its own year's costs that belongs to a later year's: each with its `amount`, `state` (open: draft_late_bill_entries drafts what moves it; waiting: drafted, not posted; incomplete: one of the entries was cancelled; olderVersion: an older Pacioli posted one without the goods' value, so cancel them and draft again; accountant: goods Pacioli can't move) and `words` for the owner. Do it before either year is closed or its return is filed; `ready` is unchanged. Issues 405 and 409: `vatCutShippedLater` and `fuelShippedLater` (issues 258, 462; Vietnam, the period with 31/12/2026 in it, absent with none): sales dated by that day at 8% VAT, or without VAT and perhaps fuel, whose goods left after it; { count, invoices: [{ name, lines, shipments }], lines, words }: give the owner `lines` and `words` for their accountant, and change nothing before they answer. One already settled can stay listed. `goodsAcrossYearEnd`, only when toDate is the fiscal year's last day: goods whose cost and revenue aren't both in that year (`lastDay`). A shipment and an invoice belong together only when one was made from the other, or by the same order line. Up to four lists, each { count, cost, revenue, documents, words }: `invoicedLater` (shipments of the year, invoiced after it), `notInvoiced` (shipments of the year without a posted invoice for some or all of it; no `revenue`), `shippedLater` (invoices of the year, shipped after it) and `notShipped` (invoices of the year without a posted shipment; no `cost`; so also goods that left by a material issue, or every invoice of goods where nobody enters shipments: ask once, not for each). A document has name, party, date, its `cost` (these goods', when shipped) and `revenue` (before tax, as income: an invoice of the year on income in advance isn't named; less what was credited, for an invoice of the year by its last day) in the books' `currency`, `others` (the invoices of a shipment or shipments of an invoice, with dates), `cameBack` (the day after the year on which goods came back), `credited` (the day after the year on which the invoice was credited: the year keeps that revenue) `draft` (one that is waiting) and, on `notInvoiced` and `notShipped`, `maybeSame` (at most five of `maybeSameCount` documents of the other of these two lists with the same customer and item: they may be the same goods, not linked, and nothing is missing then) and, on `notInvoiced`, `partly` ({ invoices, goods: [{ item, rest, shipped }] }: invoiced only in part; once the Human says that the customer still pays for the rest, and after the checks below, draft_invoice_from_shipment drafts it); at most 500. `smallNotInvoiced` and `smallNotShipped` { count, amount, documents, words }: less than 1% of an item by weight or measure, usually rounding. Tell the Human each list's `words`. Never give an invoice or a shipment another day to make the year come right, and never draft an entry that moves the revenue or the cost: the accountant says which. For `notInvoiced`: check actual handover and all invoices, including any issued separately. Never issue a second invoice for goods that have one. Is that invoice in Pacioli already, only not linked to the shipment? Then draft nothing: the goods stay listed. Ask the Human whether the VAT return for that period was filed or the VAT method changed. If so, or after year end, have the Human check the dates and VAT with their accountant before you draft or import, for a new invoice and for one that was issued already. Was it issued outside Pacioli? Never issue another one. Give the Human its series, number, issue date and amount. Check for drafts, imports and other entries for the same sale, including revenue, tax and the customer balance: an invoice that isn't in Pacioli doesn't prove that the revenue is missing. Ask the Human to confirm with their accountant what, if anything, is missing and which period to use. If an entry already covers any part, the period is closed, or the tool can't record it as advised, stop and ask how to reconcile it. Keep the original invoice date and identifiers: that isn't backdating. If the accountant confirms that the original sale still needs recording, draft it once for approval. In Vietnam prefer import_sales_invoices for a supported original that matches the sale: it keeps the invoice details but doesn't link the shipment, so the shipment can stay listed. Set `account` to the income account used in these books for the goods sold. In Pacioli's standard chart, 5111 is for goods bought for resale and 5112 for finished products you made. If omitted, the import uses 5113 (services). One account applies to every line in the import, so whole invoices that need different accounts go in separate imports. If a single invoice needs several accounts or you're unsure which to use, stop and ask the accountant before importing. Don't split or duplicate the invoice. If the tool returns `vatOnDirectSale`, tell the Human and follow its steps before requesting approval; never change the income account to get around a tax warning. Don't also draft from the shipment or enter another shipment. If the accountant chooses a draft from the shipment instead, explicitly set `date` to the existing invoice's actual issue date. If that would post to the wrong period, stop and ask how to record it. Keep the series and number with the supporting documents (attach_source puts the invoice's PDF or XML on the draft), compare quantities, totals and tax, and don't import it as well. For a new invoice, once the Human confirms what still needs invoicing and any required check is complete, use draft_invoice_from_shipment only for that part; where another invoice has some of its goods, lower the quantity with update_draft_invoice. Always give `date`: for a new invoice the day it is really issued, for one issued outside Pacioli the date printed on it. Omitting it can backdate the invoice to the shipment date. Keep the shipment's own date. Never backdate or duplicate an invoice or shipment. `ready` is unchanged. Issues 208 and 404: `stockOffValue` { date, currency, ask, … }, when the stock doesn't fit its value or its accounts on toDate. Only when toDate is the fiscal year's last day: `noGoods` and `noGoodsBelow` (no units left but a value, above or below 0), `belowNothing` (units worth less than 0) and `fewerThanNone` (more went out than came in), each { count, amount, rows, words }: `amount` is signed, the words have it without the sign; a row has item, location, batch, quantity, value and `elsewhere` (where more of the same goods are); at most 500. A row's `leftSince` { units, asOf, quantity, value }: units of it left that warehouse after toDate (sold, used, sent back or moved), and what is there now; `leftSinceCount`: how many rows of the list have one; `leftSinceWords`: what to tell the Human about them. `wayOut`: how the first three are put right, only for rows without `leftSince`. `notInAccounts` { difference, explained, count, oneWayMovements, words, steps }: `difference` is the stock less its accounts. In every period when issues with a toLocation or receipts with a fromLocation explain all of it; at the year's end also when they explain a part, cancel each other out, or nothing explains it (a question: it can be on purpose). Tell the Human each `words`, `leftSinceWords` and `ask`, then `wayOut` and `steps`. For `noGoods`, `noGoodsBelow` and `belowNothing` never draft a journal entry alone: the stock keeps the wrong value, and it counts as cost again later. (For `oneWayMovements` the accountant's entry on the stock account is the right one, if the goods really were moved: see get_stock_value_tie.) Never suggest buying or selling goods to make it go away: leaving it, or the two documents, is the accountant's choice. For a row with `leftSince` draft nothing, in no period, whatever price is named: all or part of the wrong value has gone with the units, and the two documents would take it out a second time, without a refusal or a warning. Stop, and give the accountant both balances: the row's own, as of toDate, and its `leftSince`'s, as of `asOf`. What to do about such a row is then the accountant's to decide: draft only an entry they give you account by account and amount by amount, never the two documents. If the two documents were entered already and units left after their day, tell the accountant that too. For the other rows, only once the accountant has said yes and named the price of one unit, call this check again (units may have left meanwhile), then draft two with create_draft_stock_movement, the same item, batch and day: a MaterialReceipt of 1 unit (toLocation the row's location, no fromLocation), then a MaterialIssue of 1 unit (fromLocation the row's location, no toLocation). `account`: the cost account, or the one the accountant names, as for a value from an earlier year. The receipt's rate, with no units left: the price of one unit, and if the value is below 0, that price plus what is missing. With units left on the documents' day (get_stock_balance as of it), at average cost: price x (units left + 1) - value on that day; at first in, first out: price x units left - that value (the units then go out at 0, the last at the whole value: tell the accountant if they won't all be sold in one year). If the goods have serial numbers, stop and tell the accountant. Read the stock balance again after both have posted, as of their day and as of today. In a closed or filed year the accountant comes first: the documents have a date in the open year and the `account` the accountant names. `ready` is unchanged. Issue 403 (Vietnam): `importsOpen`, a reminder, when VAT on declared imports up to toDate is on no VAT return: a list { code, message, amount, declarations, period }, codes as in get_vat_return: tell the person each `message`. Issue 470 (Vietnam, books not in đồng): `ratesAfterReturn`, a reminder, when a document's VND rate changed after the VAT return for its period was recorded, or that change is on two returns: a list { code, message, period }; tell the person each `message`; get_vat_return for that period has the documents. `returnsSentForEachLine` ({ count, returns }, issue 464), a reminder, when returns at the till dated in the period were sent for each line of the same item, as the till's page did until each line had its own box: each `goods` has what was `typed` and what was `recorded`, `total` is what the whole return came to. Ask the person how many the customer really brought: all of both lines came back, or somebody typed half on purpose, and then it is right. If it was too much and it isn't `posted`: while its till session is open, the shop discards the return there and records it again; once the drawer is counted, the approver first rejects the session, the return is discarded, the session is closed again with the same count and posted, and the return is recorded in the next one, without paying again. If it is posted, or its session is approved: enter nothing, and have the accountant look before the tax return is filed; ask whether the shop sold the extra goods again already. `returnsWithoutGoods` ({ count, returns }, issue 468), a reminder, when goods brought back at the till, in the fiscal year up to toDate, never came into stock: the till of v0.4.92 and earlier looked at one delivery only. The credit note and the money are right: enter no second return and pay nothing. Ask the person first: did you correct the stock for these goods already, for example after a count? `entered` names the receipts by hand of these goods since: one can be that correction. If not: is the year closed, or are its accounts or income tax return filed? Then the accountant decides before anything is entered. Otherwise draft_stock_return_for_note { invoiceType: SalesInvoice, note: its `name` } drafts the missing goods, and the person approves them. It keeps the note's date; if only that month is closed, give the first day still open in the same year as `date`. If they did correct it, enter nothing: the goods would come in twice. Goods with `serial` can't be drafted: the accountant enters them. If the year's closing entries are posted, draft them once more afterwards. `ratesOfOne` ({ count, documents }, issue 436), a reminder, when posted invoices or bills in another currency have an exchange rate of 1, still owed on toDate or dated in the period: tell the person each with its `total` in `currency`; it is right only if the two currencies always have the same value, else they show it to the accountant before it is cancelled or paid (the amount to pay is on the supplier's own invoice). Issue 432: `foreignPaidTwice` ({ count, invoices }) when an invoice in another currency that Frappe Books recorded a payment on (`payments`, about `old` in its currency) was paid again in Pacioli (`entries`, `paid`), together `tooMuch` more than its `total` (less `sentBack`, its credit notes): with `rates`, nothing is too much if the rate on the day of `payments` was about `needed`, and not `invoice`; when `payments` paid only a part, it is named only above a tenth of `old`, so none named isn't proof: tell the person to look at the bank statement or ask the other side whether it was paid twice, and to show it to their accountant; never draft an entry for it on your own. Issue 353 (Vietnam): `heldTaxWrong` ({ count, invoices, totals, isVat }) when an invoice's payments, or an entry linked to it, moved another amount than the tax it held until payment; `count` counts invoices, `invoices` has one line for each tax account, by `kind`. `paid`: paid in full: `moved`, `right`, and the entry that puts it right (`amount`, `debit`, `credit`). Tell the person: if a tax return is filed with one of these payments, ask the accountant first; cancel an entry that was made for this without a link to the invoice (if its month is locked, the accountant reverses it with a new one, also without a link); then cancel the last of `settledBy` and enter it again with the same date and amount; only if that isn't possible (the month is locked, the year's statements are filed, the payment is matched to the bank), the accountant's own entry, linked to the invoice (`links`), dated in an open month, one for each line: one for several lines isn't recognised. Draft them, and have them approved in one batch. `totals` are sums, not entries. `open`: not paid in full, but more than the whole tax was moved: the last payment takes `amount` back by itself; no entry. `unknown`: it has a credit note, or an old payment settled it with others, and something doesn't add up: the accountant compares; cancel no payment before that. A reminder: `ready` doesn't change. Issue 312 (Vietnam): `wrongAmounts` ({ count, lines, advice }) when the books have a supplier's bill's VAT that can't be deducted, or its discount, in the wrong place on goods: on the cost of goods sold instead of the stock or the other way round, or on goods received, not yet invoiced (3389), because documents were entered in another order than their dates. It covers the financial year of toDate up to that day: `cost` is this year's (more than 0: too much), `stock` what is left on toDate with its value in the books and the right one, `open` what is off on 3389 by receipt (more than 0: too much on its debit side). `cost` and `open` are what is off now, with the entries in `entries`. Right is by the goods each sale recorded. `state`: open (with `entries` and no amounts: journal entries that name the receipt don't clear 3389 together, or `possible` has one more of the same amount or the exact opposite of one, so make no other before the accountant has looked); cancelled (its bill was cancelled and a sale kept its part: entering the bill again from the receipt at the same price puts it right); price (the bill is at another price than the receipt); amountUnknown and cantTell (no amounts, `reason`; waits: goods at several prices went back and a bill or the debit note is still to come, or the bill has other prices than the receipt, so make no entry on 3389 before that); with `reason` stockAndCost (issue 368) only 3389 was checked: `open` is what the documents and entries left there, none with cantTell means that 3389 is right, and the stock and the cost are for the accountant to check; correctedLater, corrected and correctsEarlier (by the journal entries in `entries`; a year that corrects an earlier one is off the other way round, so never correct only one of them). `maybeReplaced` (issue 476), on a line of any of these: the same goods came in again (`came`) after some went back (`returns`), and no document says whether the supplier replaced them on the same bill. If they did, there may be nothing to correct, and an entry made for the line may be what is wrong. Its amounts are only right if they weren't replaced: ask the user, and draft no journal entry, stock movement or other correction for it before they and their accountant have answered. An entry counts when it is posted, moves 3389, and its reference or remark has the number of the receipt, the bill or the debit note. So does one that names such an entry, and one between the cost accounts with the receipt's number. `possible` (with `text`, its reference and remark) lists those of the same amount without a number that names another document in the books (one that names these goods' return or a cancelled entry is listed), and a later exact opposite of a correction, which may have taken it back: never draft another correction for that receipt before the owner says that it isn't one. Pacioli drafts nothing for it: give the owner `words` and `advice`, and the accountant decides. In a year that is closed already, the closing entries are drafted again after a correction, and the old entry of 1 January (4212 to 4211) is cancelled first. At average cost, what issue 305 describes isn't named. `ready` is unchanged. Lists give at most 500 entries each; the counts are complete. Read-only. Order of the year end: post everything dated in the year, revalue (create_draft_revaluation, with invoices: true for open foreign invoices) before posting documents dated after the year end that settle them, check, close (create_draft_closing_entries), then the approver locks. `openAfterReturns` (issue 358, every country; absent with none): receipts with the same goods at several prices, some of which went back to the supplier; every unit is billed or went back and the debit notes are for just as many (free units need neither), and `amount` is still on goods received, not yet invoiced (`account`). Above 0 it is on the debit side: the goods kept, sold or used cost too little, and an accountant's entry debits `cost` and credits `account`; below 0 the other way round. Only journal entries with the number of the receipt, a bill or a debit note in their remark count, from their date on: a right entry without one, or dated after `toDate`, leaves the receipt listed, so never have it made twice. `freeGoods` (issue 422; absent with none): posted supplier's bills whose goods receipt has units that came free and aren't on the bill, once everything is in as Pacioli counts: `bills` with `units` that no receipt has, `each`, `amount` and `words`. Ask the Human to count the goods first; the way on is a goods receipt of its own for those units, and no bill from it. `otherPrices` (issue 460; absent with none): goods receipts billed at another price, every month until it is put right: `count`, `amount`, `summary`, `todo`, and `receipts` with `amount` and `words`. Show it to the Human for the accountant. The entry that puts it right must name the goods receipt or its bill in its remark or reference; then it isn't listed any more, whatever month the entry is in. `typedBillsLeft` (issue 434): bills typed by themselves that may belong to goods received without a bill: the same supplier, goods and number of units, at another price, or without their VAT or discount in the cost. Nothing links them: ask the Human to compare each pair with the supplier's invoice before anything else, and make no entry, bill or cancellation from this list alone. `smallPricesLeft`: what unit prices rounded to tens left for bills in another currency, with `debit`, `credit` and `net`; it stays until it is put right, and is no reason to make an entry without the accountant. `orderVatLeft` (issue 474; absent with none): the same as `otherPrices`, for VAT that isn't in the cost of the goods, as their goods receipt and bill were both made from the order; its `todo` is for the Human: show it with the list, and start nothing before they say so, as only they know whether a tax return is filed. After their yes, and only where `words` says nothing else: ask for each cancel by itself, payments first, then the bill, and wait for each. Then draft_invoice_from_receipt for each goods receipt, for the billed units only (the draft has all that no bill is for: correct it with update_draft_invoice), with `partOfInvoice` and `partOfInvoiceTotal` for the later parts only. Compare units, total and VAT with the supplier's invoice before request_approval, and stop if they differ. An entry that names none counts only if it is exactly what all of them leave, and not when it can be for more than one of these lists. Stock movements of the same goods on this account count too; `amount` is null when they may have put it right already: have them looked at before anybody corrects anything. `orderDiscountLeft` (issues 379 and 474; absent with none, while something is still to come or to be billed, and for a bill in another currency): the same for a bill's discount, where goods came with a goods receipt made from the order; with VAT that is part of the cost, `amount` is what is left of both. Cancel and draft nothing for it: show the list to the Human for the accountant. If the Human brings the accountant's entry, draft that one, with the number of the goods receipt or the bill in its remark: else it stays listed, and could be made twice. `backBeforeBill` (issue 425; absent with none): posted supplier's bills with goods that went back before them: `bills` with `kind` (`untold`: ask whether the supplier's invoice has them; `short`: the receipt for the rest has `units` too few; `many`: too many), `units` and `words`, which say the way on. `restStays` (issue 440; absent with none): goods went back to a supplier at average cost, and then goods sold before came back too: `lines`, for each item an estimate, where there is one, of how far the cost of goods sold can be off (it can be more), and `words`: tell the Human both. No amount is certain, so never draft an entry for it. `usedStays` (issue 440; absent with none), the same shape: goods were used, or made into others, some of the item then went back to the supplier, and that stock movement was cancelled later. `lines` name the account that can be off: tell the Human them and the `words`, and never draft an entry for it. `madeStays` (issue 480; absent with none), the same shape: a production, or a move of goods it made, was cancelled while a goods return still has a value on the goods made. `words` either end with the one goods return to cancel and enter again, or start with a stop for the accountant: show the Human all of it, do only what `words` say and only after their yes, and never correct this value with a material receipt and a material issue; `stockOffValue` doesn't list it. `worthOutside` (issue 443; absent with none): goods returns from a receipt with several prices, or with free goods, after which the goods left were worth less, or more, than their prices; the same `lines` and `words`, and never an entry or a cancel for it. `returnsWrongWay` (issue 451; absent with none): customers' returns that a version before the repair posted the wrong way round on the stock account, while that account and the value of the goods are apart; the same `lines` and `words`. With an amount only where they are apart by exactly that; then one of the two ways in `words`, never both, and each only with the user's yes. `offAfterCancel` (issue 467; absent with none, and only when toDate ends a fiscal year): items with goods left whose value there is off, where a sale, a stock movement or a goods return was cancelled after such goods had gone out; the same `lines` and `words`, with an amount only where it can be known (never where goods made from it are still there: the difference can be in those), and at most three of the cancelled documents by name; `ready` is unchanged. Never draft a journal entry for it. `notesAfterCancel` (issue 488, Vietnam; absent with none): debit notes that were worked out with an earlier one for the same receipt, which was cancelled since; the same `lines` and `words`, with an amount only where it is proved. Shown to the end of the financial year after the later note's, also after a journal entry that corrected it. Pass it on to the owner's accountant; never draft an entry for it. `openAfterBills` (issue 355, Vietnam, a company that can't deduct the VAT; absent with none): the same shape and the same entry, for receipts with the same goods at several prices whose supplier's bills were each for some of them and posted by an older version, which left their VAT on that account instead of on the goods, or whose prices on the receipt include the VAT, which was then counted twice. Better than an entry, where none was made yet and it can still be done: if goods on one of the bills were sold or used since it was posted, the owner asks the accountant before it is cancelled; if not, with the owner's go-ahead cancel all bills of the receipt with their debit notes and enter again what still holds, first any bill whose price isn't on the receipt (it shows that the receipt's prices include VAT, and the others are then taken so); then the VAT is right. After an entry never cancel the bills: have the entry checked. A receipt whose goods went back is under `openAfterReturns` instead: only the entry. `raisedByReturn` (issue 369, every country; absent with none): receipts whose goods returns an older version posted the wrong way round, so stock in hand is below the stock ledger by `amount`. Best, only where none of these goods were sold or used since (else the cost of those and the value of what is left come out wrong), no entry was made for it yet (`hasEntry` false) and it can still be done: with the owner's go-ahead cancel the goods returns in `returns` and enter them again; they need a new approval. Otherwise the accountant posts `entry` (account, side, amount), with the receipt's number in its remark; never both. Such a receipt isn't in the other lists. `waitingNotes` (issue 379, every country; absent with none; `ready` is unchanged): debit notes whose goods haven't gone back to the supplier in the books by toDate. `documents`: name, date, party, receipt, `goods` (item, units; `left`: how many are in stock, when fewer; `never`: that many were billed and haven't come in, so the note can be for goods that never came), `amount`, what the note left on goods received, not yet invoiced (`account`) and is still open (0 where all of them can be `never`), `later`, goods returns after toDate that take it, and `others`, such goods that went back with no bill for them (`isSame`: at the note's price; if they are the note's goods nothing is missing, so never enter a return again: the note leaves this list once the supplier has billed the rest of the goods; `approved`, by the computer's clock: the `person` who approved the note after those goods had gone back in the books, and when; they may have checked then that these are other goods, so ask them before anything is cancelled. The other questions about the note stay). Goods at the note's own price that go back after it count as its goods, also when they went back without naming it: then the note isn't here, and as many units more are still to be billed (goods received, not yet invoiced, by receipt). Ask the owner what happened: they never came (nothing is wrong and nothing goes back: draft no goods return, and leave the note in the list), they still go back (nothing is wrong), they went back (draft the goods return with the day they left; if one in `others` is really these goods, cancel it with the owner's go-ahead and enter it on the line of the goods that were billed; with `since`, goods left the stock after it: `count` and the first `documents`. Before you cancel anything, ask the owner: a few of them are cancelled first, the last entered first, and entered again at the end on their old dates; with many, an invoice or a closed month the accountant decides, as at most `most` can end in the wrong place), or the supplier only lowered the price (the accountant decides). Never enter one that `later` has. `backsWithoutNote`: goods that went back, were billed, and have no debit note yet; the same shape, with `owed`, the amount with VAT; `isPaid`: nothing of the bill is unpaid, so the supplier owes it; `open`: only so much of it is unpaid, less than `owed`, so the supplier owes the rest. Both are as of today, not toDate. Ask the supplier for their credit note, then draft it as a debit note. Neither list changes `ready`: don't wait for them to lock. Issue 310: `questionsWithoutAnswer`, when there are any: questions to people about documents and bank lines dated in the period, handed out or sent and not answered (`count`; `onPosted` of them about something posted), and `notSentYet`, written and never given out. `answeredAfterPosting` ({ count, answers }): answers that came, or that the owner matched, after the document was posted, and that the owner hasn't read yet, by number (list_questions has the words): the entry may be wrong, so tell the owner what each says. Neither changes `ready`.",
  input: checkInput,
  // ga7 (#157): one ledger read for the check's seven trial balances (its
  // own and the B02/B01 reads behind statementCompleteness).
  run: (ctx, args: InferShape<typeof checkInput.shape>) =>
    withLedgerSnapshot(ctx, () => periodCloseCheck(ctx, args)),
};

/** The check itself; the tool runs it inside its ledger snapshot. */
export async function periodCloseCheck(
  ctx: ToolContext,
  args: InferShape<typeof checkInput.shape>
) {
  const { fyo } = ctx;
  if (args.toDate < args.fromDate) {
    throw fieldError(
      'toDate',
      `must be on or after fromDate (${args.fromDate})`
    );
  }
  const drafts = await draftsIn(fyo, args.fromDate, args.toDate);
  const approvals = await openApprovalsIn(fyo, args.fromDate, args.toDate);
  const lines = await unreconciledIn(fyo, args.fromDate, args.toDate);
  // Directly, not through invokeAgentTool: tool calls run one at a time.
  const tb = {
    result: (await getTrialBalance.run(ctx, {
      bookStartOpening: false,
      fromDate: args.fromDate,
      toDate: args.toDate,
    })) as Record<string, unknown> | null,
  };
  const lock = await getPeriodLock(fyo);
  const removed = await removedInPeriod(
    fyo,
    args.fromDate,
    args.toDate,
    lock.lockDate
  );
  const fiscalYear = await fiscalYearOf(fyo, args.toDate);
  const atYearEnd = await isFiscalYearEnd(fyo, args.toDate);
  const foreignAccounts = atYearEnd
    ? await foreignAccountsNotRevalued(fyo, args.toDate)
    : [];
  const closingLeft = atYearEnd
    ? await leftAfterClosing(fyo, args.toDate)
    : null;
  const yearEnd = atYearEnd
    ? {
        // core2 r164: the year by both dates; otherLength only for a
        // first year that isn't 12 months (the page names it by both).
        fiscalYearStart: fiscalYear.start,
        fiscalYearEnd: args.toDate,
        ...(fiscalYear.otherLength ? { otherLength: true } : {}),
        closingEntries: await closingEntryNames(fyo, { date: args.toDate }),
        closingDrafts: await closingEntryNames(fyo, {
          date: args.toDate,
          drafts: true,
        }),
        // Issue 439: something of the year came after its closing entries.
        ...(closingLeft ? { closingLeft: moneyToString(closingLeft) } : {}),
        // #5 (lead core2-task r4): a reminder, not a block.
        // Issue 432: one that rates leave out, with what to tell of it.
        ...(await notRevalued(fyo, args.toDate)),
        // Issue 186: the accounts too, a reminder in the same way. Absent
        // with none to list: the answer as before, byte for byte.
        ...(foreignAccounts.length
          ? {
              foreignAccountsNotRevalued: foreignAccounts.map(
                ({ again, ...account }) => ({
                  ...account,
                  ...(again ? { ratesAgain: ratesInput(fyo, again) } : {}),
                })
              ),
            }
          : {}),
      }
    : null;
  // core2 r133 item 1 (the lead's 12-10 decision): the check stays as
  // posted (balanced, so ready); what it shows is Trial balance's split,
  // the Opening Entry that starts the books on fromDate in the opening
  // (core2 r132), named. Close computes nothing from it. Where no entry
  // starts the books there the two reads agree: the answer is as before,
  // byte for byte (testVnYearStart), with no openingEntries key.
  const openingEntries = [
    ...new Set(
      (await bookStartOpeningRowsOn(fyo, args.fromDate)).map(
        (r) => r.referenceName
      )
    ),
  ].map((name) => ({ name, date: args.fromDate }));
  const shown =
    tb.result && openingEntries.length
      ? ((await getTrialBalance.run(ctx, {
          fromDate: args.fromDate,
          toDate: args.toDate,
        })) as Record<string, unknown> | null)
      : null;
  const trialBalance = tb.result
    ? {
        balanced: Boolean(tb.result.balanced),
        totals: (shown ?? tb.result).totals,
        ...(openingEntries.length ? { openingEntries } : {}),
      }
    : null;
  // core r100: Vietnam (TT133, TT99) only: closed years with no year start.
  const pack = (await closingPack(fyo)).kind;
  const unneeded = await unneededYearStarts(fyo);
  const starts = await yearStartStates(fyo, args.toDate);
  const ofKind = (kind: OpenYearStart['kind']) =>
    (starts?.open ?? []).filter((o) => o.kind === kind);
  const yearStart =
    pack === 'TT133' || pack === 'TT99'
      ? {
          missing: ofKind('missing').map((m) => ({
            fiscalYearEnd: m.fiscalYearEnd,
            date: m.date,
            amount: moneyToString(m.amount),
          })),
          // Issue 329: moved, not the right amount, and what an accountant
          // has to say; each absent with none.
          ...yearStartFindings(starts),
          // Issue 138: a household's drafts of one, not needed any more.
          ...(unneeded.length ? { notNeeded: unneeded } : {}),
        }
      : null;
  const openCount = approvals.singles.length + approvals.batches.length;
  const holds: Record<NotReady, boolean> = {
    drafts: drafts.length > 0,
    approvals: openCount > 0,
    // Issue 497: or one taken out, until a person closes with a reason.
    bank: lines.length > 0 || !!removed?.count,
    trialBalance: !trialBalance?.balanced,
    // Issue 329: 4211 is wrong on toDate.
    yearStart: !!starts?.wrongOn,
  };
  const notReady = NOT_READY.filter((k) => holds[k]);
  // Issue 265: an approved income distribution posting would refuse now;
  // named, with why, so the owner knows what keeps the period open.
  const notPosting = await distributionsNotPosting(fyo, [
    ...approvals.singles
      .filter(
        (a) =>
          a.schemaName === JOURNAL_ENTRY &&
          a.action === 'submit' &&
          a.effectiveStatus === 'approved'
      )
      .map((a) => ({ approvalId: a.id, name: a.name, date: String(a.date) })),
    ...approvals.batches
      .filter((b) => b.status === 'approved')
      .flatMap((b) =>
        b.documents
          .filter((d) => d.schemaName === JOURNAL_ENTRY)
          .map((d) => ({ approvalId: b.id, name: d.name, date: d.date }))
      ),
  ]);
  // v121 (#124): what the period's statements leave out, apart from
  // `ready` (Vietnam only; absent elsewhere, the answer as before).
  const statements = await statementCompleteness(
    ctx,
    args.fromDate,
    args.toDate
  );
  const stock = await openingStockTwice(fyo, args.toDate);
  const sources = await sourceFilesIn(fyo, args.fromDate, args.toDate);
  const equity = await equityOutsideEquity(fyo, {
    asOf: args.toDate,
    withBalance: true,
  });
  // One with a later schedule isn't repeated here: it isn't without one.
  const states = await allocationStates(fyo, args.toDate);
  const withoutSchedule = states.withoutSchedule.filter(
    (x) => x.reason === 'NO_SCHEDULE' || x.reason === 'WRONG_SIDE'
  );
  const late = await lateBills(fyo, args.fromDate, args.toDate);
  // Inside a year both sides are in the same year's result.
  const across = atYearEnd
    ? await goodsAcrossYearEnd(fyo, args.toDate, LIST_LIMIT)
    : null;
  // Issues 258, 462: by the day the rate ended, whatever the financial year.
  const vatLater = await vatShippedLater(fyo, args, LIST_LIMIT);
  const stockOff = await stockOffValue(fyo, args.toDate, atYearEnd, LIST_LIMIT);
  // Issue 369: its entry has the amount on goods received, not yet invoiced.
  const raised = await raisedByReturn(fyo, args.toDate);
  const named = raised.map((x) => x.receipt);
  // Issue 460: that account is read once for each day, for all lists.
  const readings = new Map<string, ReturnType<typeof receivedNotBilled>>();
  const notBilled: typeof receivedNotBilled = (of, asOf) => {
    const its = readings.get(asOf) ?? receivedNotBilled(of, asOf);
    readings.set(asOf, its);
    return its;
  };
  const byDocuments = new Set<string>();
  const wrong = await wrongAmountList(fyo, args.toDate, {
    ...{ named, notBilled, byDocuments },
  });
  // A receipt that a list above has is said there.
  const isNew = (x: OpenAfterReturn) =>
    !named.includes(x.receipt) &&
    !wrong?.lines.some((l) => l.receipts.includes(x.receipt));
  const openAfter = (await openAfterReturns(fyo, args.toDate)).filter(isNew);
  const afterBills: OpenAfterReturn[] = [];
  for (const { isBack, ...x } of await openAfterBills(fyo, args.toDate))
    if (isNew(x) && !openAfter.some((y) => y.receipt === x.receipt))
      (isBack ? openAfter : afterBills).push(x);
  // Issue 379: not a receipt that a list above gives an amount for.
  // Issue 428: one at another price can't be checked, so for a debit note that
  // waits its amount says nothing.
  const isAbove = (receipt: string) =>
    named.includes(receipt) ||
    [...openAfter, ...afterBills].some((x) => x.receipt === receipt);
  const isSaid = (receipt: string) =>
    isAbove(receipt) ||
    !!wrong?.lines.some(
      (l) =>
        l.state !== 'cantTell' &&
        !['price', 'open'].includes(l.state) &&
        l.receipts.includes(receipt)
    );
  // Goods that went back without a debit note: only an amount for that account
  // can have what the note is for in it, not one for the cost or the stock.
  const isOpenAbove = (receipt: string) =>
    isAbove(receipt) ||
    byDocuments.has(receipt) ||
    !!wrong?.lines.some((l) => l.open.some((x) => x.receipt === receipt));
  const waiting = await waitingNotes(fyo, args.toDate);
  const waitingList = <T extends { receipt: string; amount: Money }>(
    all: T[],
    isHidden: (receipt: string) => boolean
  ) => {
    const list = all.filter((x) => !isHidden(x.receipt));
    return list.length
      ? {
          count: list.length,
          account: String(
            fyo.singles.InventorySettings?.stockReceivedButNotBilled ?? ''
          ),
          documents: list
            .slice(0, LIST_LIMIT)
            .map((x) => ({ ...x, amount: moneyToString(x.amount) })),
        }
      : undefined;
  };
  const waits: (Omit<WaitingNote, 'others'> & { others: object[] })[] = [];
  for (const x of waiting.notes) {
    const others = await withNoteApproved(fyo, x.name, x.others);
    waits.push({
      ...x,
      others: others.map(({ since, ...o }) => ({
        ...o,
        ...(since
          ? {
              since: {
                ...since,
                most: since.most && moneyToString(since.most),
              },
            }
          : {}),
      })),
    });
  }
  const waitingFor = waitingList(waits, isSaid);
  // Issue 452: asked when such a pair came about, and once more at the end of
  // that financial year. In between, and in later years, it says nothing.
  const isFirstIn = valuationMethodOf(fyo) === 'FIFO';
  const matched = (waiting.pairs ?? []).flatMap((x) => {
    const isNew = x.date >= args.fromDate;
    const isLast = args.toDate >= fiscalYear.end && x.date >= fiscalYear.start;
    // One goods return is left to enter, as long as it is.
    if (x.other) return [{ ...x, ...(isFirstIn ? { isFirstIn } : {}) }];
    return isNew || isLast
      ? [{ ...x, ...(isLast ? {} : { again: true }) }]
      : [];
  });
  const withoutNote = waitingList(
    waiting.backs.map(({ open, ...x }) => ({
      ...x,
      owed: moneyToString(x.owed),
      ...(open ? { open: moneyToString(open) } : {}),
    })),
    isOpenAbove
  );
  const asList = (list: OpenAfterReturn[]) => ({
    count: list.length,
    account: String(
      fyo.singles.InventorySettings?.stockReceivedButNotBilled ?? ''
    ),
    cost: String(fyo.singles.InventorySettings?.costOfGoodsSold ?? ''),
    receipts: list
      .slice(0, LIST_LIMIT)
      .map((x) => ({ ...x, amount: moneyToString(x.amount) })),
  });
  const heldWrong = await heldTaxWrong(fyo, args.toDate);
  const paidTwice = await foreignPaidTwice(fyo, args.toDate);
  const atOne = await ratesOfOne(fyo, args);
  const eachLine = await sentForEachLine(fyo, args);
  const ratesMoved = await ratesAfterReturn(fyo, args.toDate);
  const noGoods = await returnsWithoutGoods(fyo, {
    ...{ fromDate: fiscalYear.start, toDate: args.toDate },
  });
  const freeGoods = await freeGoodsLeft(fyo, args.toDate, LIST_LIMIT);
  const listOptions = {
    limit: LIST_LIMIT,
    isYearEnd: atYearEnd,
    // What another price left is in an amount of `wrong` only where that is
    // about the price, or all that the documents left: then it's said there.
    // It can't tell that stock movements put a price right, so it hides no
    // other bill that is still open. Nor are two amounts given for one goods
    // receipt: once the discount in it is put right, this has the rest.
    isSaid: (receipt: string, hasAmount: boolean) =>
      isAbove(receipt) ||
      !!wrong?.lines.some(
        (l) =>
          (l.state === 'price' ||
            (l.state !== 'cantTell' && byDocuments.has(receipt))) &&
          l.receipts.includes(receipt)
      ) ||
      (hasAmount &&
        !!wrong?.lines.some((l) =>
          l.open.some((x) => x.receipt === receipt)
        )) ||
      !!freeGoods?.bills.some((x) => x.receipt === receipt),
    read: notBilled,
  };
  // Issue 434: the same account, with typed bills where they may belong.
  const paired = new Map<string, ReturnType<typeof receivedNotBilled>>();
  const readPaired: typeof receivedNotBilled = (of, asOf) => {
    const its = paired.get(asOf) ?? receivedNotBilled(of, asOf, true);
    paired.set(asOf, its);
    return its;
  };
  const prices = await priceLists(fyo, args.toDate, {
    ...listOptions,
    readPaired,
  });
  const orderVat = await orderVatLeft(fyo, args.toDate, listOptions);
  const orderDiscount = await orderDiscountLeft(fyo, args.toDate, listOptions);
  const rests = await restsOn(fyo, args.toDate);
  const backBefore = await backBeforeLeft(
    fyo,
    args.toDate,
    LIST_LIMIT,
    waiting.before
  );
  const cost = await costOfSalesTypes(fyo, {
    fromDate: args.fromDate,
    toDate: args.toDate,
    withAmount: true,
  });
  // Issue 237: open control findings in the period, a reminder only; read
  // through the wrapper that can't throw.
  const controls = await withOpenControlFindings(
    fyo,
    args.fromDate,
    args.toDate
  );
  const withdrawn = await withdrawnAtClose(
    fyo,
    args.fromDate,
    args.toDate,
    LIST_LIMIT
  );
  return {
    fromDate: args.fromDate,
    toDate: args.toDate,
    currency: companyCurrency(fyo),
    ready: !notReady.length,
    // Issue 349: why not, each by its name; absent when ready.
    ...(notReady.length ? { notReady } : {}),
    drafts: { count: drafts.length, documents: drafts.slice(0, LIST_LIMIT) },
    openApprovals: {
      count: openCount,
      approvals: approvals.singles.slice(0, LIST_LIMIT),
      batches: approvals.batches.slice(0, LIST_LIMIT),
    },
    ...(notPosting.length
      ? { distributionsNotPosting: notPosting.slice(0, LIST_LIMIT) }
      : {}),
    // Issue 268: approvals withdrawn; it informs, `ready` is unchanged.
    ...(withdrawn ? { withdrawnApprovals: withdrawn } : {}),
    unreconciledBankLines: {
      count: lines.length,
      lines: lines.slice(0, LIST_LIMIT),
    },
    ...(removed
      ? {
          removedBankLines: {
            count: removed.count,
            lines: removed.lines.slice(0, LIST_LIMIT),
            earlier: removed.earlier.slice(0, LIST_LIMIT),
            earlierCount: removed.earlier.length,
            // Only when the lists are cut.
            ...(removed.lines.length > LIST_LIMIT
              ? { linesNotListed: removed.lines.length - LIST_LIMIT }
              : {}),
            ...(removed.earlier.length > LIST_LIMIT
              ? { earlierNotListed: removed.earlier.length - LIST_LIMIT }
              : {}),
          },
        }
      : {}),
    trialBalance,
    lock: {
      lockDate: lock.lockDate,
      lastChange: lock.lastChange,
      periodLocked: !!lock.lockDate && args.toDate <= lock.lockDate,
      ...(lock.isUnsure ? { unsure: LOCK_UNSURE } : {}),
    },
    yearEnd,
    ...(yearStart ? { yearStart } : {}),
    ...(statements ? { statementCompleteness: statements } : {}),
    ...(stock ? { openingStock: stock } : {}),
    // Issue 231 part 2: reminders, not blocks; absent with none to list.
    ...(sources.missing.length
      ? {
          missingSourceFiles: {
            count: sources.missing.length,
            files: sources.missing.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    ...(sources.notKept.length
      ? {
          sourceFilesNotKept: {
            count: sources.notKept.length,
            files: sources.notKept.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 243: a reminder, not a block (`ready` is unchanged); absent
    // with none. Equity by name kept under another root, with a balance at
    // toDate: the balance sheet counts it as debt (or an asset).
    ...(equity.accounts.length
      ? {
          equityOutsideEquity: {
            count: equity.accounts.length,
            equityGroup: equity.equityGroup,
            ...(equity.addEquityGroup
              ? { addEquityGroup: equity.addEquityGroup }
              : {}),
            accounts: equity.accounts.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 255: a reminder, not a block; absent with none.
    ...(withoutSchedule.length
      ? {
          balancesWithoutSchedule: {
            count: withoutSchedule.length,
            accounts: withoutScheduleOut(withoutSchedule).slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 319: reminders too; absent with none.
    ...sourcesOut(fyo, {
      billsWithoutSchedule: states.billsWithoutSchedule.slice(0, LIST_LIMIT),
      invoicesWithoutSchedule: states.invoicesWithoutSchedule.slice(
        0,
        LIST_LIMIT
      ),
      unpaidDeferred: states.unpaidDeferred.slice(0, LIST_LIMIT),
      aboveSource: states.aboveSource.slice(0, LIST_LIMIT),
    }),
    ...returnedMonthsOut(states.returned, LIST_LIMIT),
    // Issue 301: a reminder, not a block; absent with none.
    ...(late.length
      ? {
          lateBills: { count: late.length, bills: late.slice(0, LIST_LIMIT) },
        }
      : {}),
    // Issues 405, 409: a reminder, not a block; absent with none.
    ...(across ? { goodsAcrossYearEnd: across } : {}),
    ...vatLater,
    ...(stockOff ? { stockOffValue: stockOff } : {}),
    // Issue 312: receipts whose books have a bill's part in the wrong place.
    ...(wrong
      ? {
          wrongAmounts: { ...wrong, lines: wrong.lines.slice(0, LIST_LIMIT) },
        }
      : {}),
    // Issue 358: receipts whose goods went back, all of it credited, with an
    // amount left on goods received, not yet invoiced; a reminder, absent with
    // none.
    ...(openAfter.length ? { openAfterReturns: asList(openAfter) } : {}),
    // Issue 355: the same where bills for some of a receipt's prices left VAT.
    ...(afterBills.length ? { openAfterBills: asList(afterBills) } : {}),
    // Issue 422: free goods that a bill left out; a reminder, absent with none.
    ...(freeGoods ? { freeGoods } : {}),
    // Issue 460: goods billed at another price, until it is put right.
    ...(prices.otherPrices ? { otherPrices: prices.otherPrices } : {}),
    // Issue 434: bills typed by themselves that may belong to goods without a
    // bill, and what unit prices rounded to tens left; the same.
    ...(prices.typedBillsLeft ? { typedBillsLeft: prices.typedBillsLeft } : {}),
    ...(prices.smallPricesLeft
      ? { smallPricesLeft: prices.smallPricesLeft }
      : {}),
    // Issue 474: VAT that bills made from an order left; the same.
    ...(orderVat ? { orderVatLeft: orderVat } : {}),
    ...(orderDiscount ? { orderDiscountLeft: orderDiscount } : {}),
    // Issues 440 and 443: what can stay on the cost of goods sold, and a stock
    // value outside the prices of the goods; the same.
    ...rests,
    // Issue 425: goods that went back before their bill; the same.
    ...(backBefore ? { backBeforeBill: backBefore } : {}),
    // Issue 379: debit notes whose goods haven't gone back, and the other way
    // round; reminders, absent with none.
    ...(waitingFor ? { waitingNotes: waitingFor } : {}),
    ...(withoutNote ? { backsWithoutNote: withoutNote } : {}),
    // Issue 452: a debit note that counts as that of goods at another price: a
    // question, absent with none.
    ...(matched.length
      ? {
          matchedAtOtherPrice: {
            count: matched.length,
            documents: matched.slice(0, LIST_LIMIT).map(({ amount, ...x }) => ({
              ...x,
              ...(amount ? { amount: moneyToString(amount) } : {}),
            })),
          },
        }
      : {}),
    // Issue 369: goods returns that an earlier version posted the wrong way
    // round; a reminder, absent with none.
    ...(raised.length
      ? {
          raisedByReturn: {
            count: raised.length,
            receipts: raised.slice(0, LIST_LIMIT).map((x) => ({
              ...x,
              amount: moneyToString(x.amount),
              entry: x.entry.map((e) => ({
                account: e.account,
                side: e.amount.isNegative() ? 'credit' : 'debit',
                amount: moneyToString(e.amount.abs()),
              })),
            })),
          },
        }
      : {}),
    // Issues 353 and 420: invoices whose payments moved something else than
    // their held tax; a reminder, absent with none.
    ...(heldWrong.length
      ? {
          heldTaxWrong: {
            // An invoice with two such taxes has two lines.
            count: new Set(heldWrong.map((x) => `${x.schemaName} ${x.name}`))
              .size,
            invoices: heldWrong.slice(0, LIST_LIMIT),
            totals: heldTaxTotals(fyo, heldWrong),
            isVat: isVietnamCompany(fyo),
          },
        }
      : {}),
    // Issue 432: foreign invoices that Frappe Books and Pacioli both paid; a
    // reminder, absent with none.
    ...(paidTwice.length
      ? {
          foreignPaidTwice: {
            count: paidTwice.length,
            invoices: paidTwice.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 464: returns at the till sent for each line of an item; a reminder,
    // absent with none.
    ...(eachLine.length
      ? {
          returnsSentForEachLine: {
            count: eachLine.length,
            returns: eachLine.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 468: returns at the till whose goods aren't in stock again; a
    // reminder, absent with none.
    ...(noGoods.length
      ? {
          returnsWithoutGoods: {
            count: noGoods.length,
            returns: noGoods.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 436: in another currency at a rate of 1; a reminder, absent with none.
    ...(atOne.length
      ? {
          ratesOfOne: {
            count: atOne.length,
            documents: atOne.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 243: cost of sales without its type (or a loss typed so) with
    // an amount in the period; a reminder, absent with none.
    ...(cost.length
      ? {
          costOfSalesType: {
            count: cost.length,
            accounts: cost.slice(0, LIST_LIMIT),
          },
        }
      : {}),
    // Issue 237: a reminder, not a block (`ready` is unchanged); absent
    // with none (or controlFindingsUnavailable when they can't be read).
    // get_control_findings lists them.
    ...controls,
    // Issue 403: VAT on imports that is on no return; a reminder, absent with
    // none.
    ...(await importsOpen(fyo, args.toDate)),
    // Issue 470: a VND rate that changed after a return was recorded; a
    // reminder, absent with none.
    ...(ratesMoved.length ? { ratesAfterReturn: ratesMoved } : {}),
    // Issue 310: reminders too; each absent with none.
    ...(await questionsIn(fyo, args.fromDate, args.toDate)),
  };
}

/** By the declarations, the slips and the returns recorded as filed. */
async function importsOpen(fyo: Fyo, toDate: string) {
  const customs = await customsToday(fyo, (await filedReturns(fyo)).all);
  const issues = customs
    ? customsIssues(customs, { to: toDate, recorded: false })
    : [];
  return issues.length ? { importsOpen: issues } : {};
}

type SourceFileRef = DocRef & { fileName: string; sha256: string };

/**
 * Issue 231 part 2: the source files attached to documents dated in the
 * period (not cancelled), sorted by date, document and file name:
 * `missing`, those not in sources/ or no longer matching their hash, and
 * `notKept`, those there that no backup keeps yet (backups/sources/, local-
 * app/backupSources.js), so the owner knows before relying on the backups
 * (lead, LEAD-OK-231b L-1). Without a data folder (a company in memory),
 * none.
 */
async function sourceFilesIn(fyo: Fyo, from: string, to: string) {
  const out = {
    missing: [] as SourceFileRef[],
    notKept: [] as SourceFileRef[],
  };
  if (!fyo.schemaMap[SOURCE_LINK]) return out;
  const files: SourceFileRef[] = [];
  for (const schemaName of SOURCE_DOCUMENTS) {
    if (!fyo.schemaMap[schemaName]) continue;
    const links = (await fyo.db.getAllRaw(SOURCE_LINK, {
      fields: ['parent', 'fileName', 'sha256'],
      filters: { parentSchemaName: schemaName },
    })) as Record<string, unknown>[];
    if (!links.length) continue;
    const docs = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date'],
      filters: { cancelled: false },
    })) as Record<string, unknown>[];
    const dated = new Map<string, string>();
    for (const d of docs) {
      const date = calendarDateString(d.date);
      if (date && date >= from && date <= to) dated.set(String(d.name), date);
    }
    for (const l of links) {
      const date = dated.get(String(l.parent));
      if (!date) continue;
      files.push({
        schemaName,
        name: String(l.parent),
        date,
        fileName: String(l.fileName),
        sha256: String(l.sha256),
      });
    }
  }
  if (!files.length) return out;
  try {
    sourcesDir(fyo);
  } catch {
    return out;
  }
  files.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.name.localeCompare(b.name) ||
      a.fileName.localeCompare(b.fileName)
  );
  for (const f of files) {
    if (!isStored(fyo, f.sha256)) out.missing.push(f);
    else if (!isKept(fyo, f.sha256)) out.notKept.push(f);
  }
  return out;
}

/**
 * Task vn12 (issue 116): opening stock the books count twice, until the
 * entry that takes it out posts. Vietnam, whose tool drafts that entry.
 */
async function openingStockTwice(fyo: Fyo, toDate: string) {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return null;
  // As posted: what the books hold twice today; then the drafts too, for
  // whether an entry is on its way.
  const posted = await openingStock(fyo, true);
  if (!posted || posted.date > toDate) return null;
  const live = await openingStock(fyo);
  // Taken out, but not what the opening holds now; or a draft that can't
  // post any more while the stock is counted twice.
  const stale =
    posted.state === 'changed'
      ? posted
      : posted.state === 'twice' && live?.state === 'changed'
      ? live
      : null;
  if (stale)
    return {
      state: 'changed' as const,
      date: stale.date,
      amount: null,
      entries: stale.takenOutBy.filter((e) => e.byTool).map((e) => e.name),
      note: openingStockNote(stale),
    };
  if (posted.state !== 'twice') return null;
  const entries = (live?.takenOutBy ?? [])
    .filter((e) => !e.submitted)
    .map((e) => e.name);
  return {
    state: entries.length ? ('waiting' as const) : ('twice' as const),
    date: posted.date,
    amount: moneyToString(posted.twice),
    entries,
  };
}

/* ------------------------------------------------------------------ */
/* Year-end closing entries                                            */
/* ------------------------------------------------------------------ */

const closingInput = s.object({
  ...writeFields,
  toDate: s.date(
    "The fiscal year's last day (e.g. 2026-12-31 for a calendar year): the year closed, and the closing entries' date."
  ),
  retainedEarningsAccount: s.optional(
    s.string({
      max: 200,
      description:
        'Where the result goes: a leaf equity or liability account. Default: 4212 on a TT133 or Circular 99 chart, "Retained Earnings" where the chart has it; otherwise required.',
    })
  ),
  yearStartOnly: s.optional(
    s.boolean(
      "Vietnam (TT133, Circular 99): draft only the year start after the fiscal year ending toDate (4212 → 4211, dated the next day), for a year closed without it, or the difference when what was posted that day isn't last year's result any more (get_period_close_check `yearStart.wrong`). Oldest first: refused while an earlier one is missing (get_period_close_check `yearStart.missing`), when the year isn't closed, or when the day is locked. A household business has no year start: refused."
    )
  ),
  notYearStart: s.optional(
    s.array(s.string({ max: 200 }), {
      min: 1,
      max: 20,
      description:
        "With yearStartOnly, only at the accountant's word: posted entries between 4212 and 4211 in the new year that are NOT last year's result, so the year start is drafted without counting them: of a later day, or with other accounts. One of the first day with those two accounts alone always counts, so it is refused. Its remark names them for the approver.",
    })
  ),
});

type YearStarts = Awaited<ReturnType<typeof yearStartStates>>;

/** Issue 329: month end's findings on the posted year starts. */
function yearStartFindings(starts: YearStarts) {
  if (!starts) return {};
  const entries = (moves: YearStartMove[]) =>
    moves.map((m) => ({
      name: m.name,
      date: m.date,
      amount: moneyToString(m.amount),
    }));
  // Moved with another year's start in it: `own`, for this one alone.
  const own = (o: OpenYearStart) =>
    o.evened.isZero()
      ? {}
      : {
          evened: moneyToString(o.evened),
          own: moneyToString(o.moved.add(o.evened)),
        };
  const wrong = starts.open
    .filter((o) => o.kind === 'wrong')
    .map((o) => ({
      fiscalYearEnd: o.fiscalYearEnd,
      date: o.date,
      moved: moneyToString(o.moved),
      right: moneyToString(o.need),
      stillToMove: moneyToString(o.amount),
      ...own(o),
      entries: entries(o.entries),
    }));
  const ask = starts.open
    .filter((o) => o.kind === 'unsure')
    .map((o) => ({
      fiscalYearEnd: o.fiscalYearEnd,
      date: o.date,
      moved: moneyToString(o.moved),
      stillToMove: moneyToString(o.amount),
      entries: entries(o.others),
    }));
  const also = starts.beside.map((d) => ({
    fiscalYearEnd: d.fiscalYearEnd,
    date: d.date,
    moved: moneyToString(d.moved),
    entries: entries(d.others),
    words: `${d.others
      .map((m) => m.name)
      .join(
        ', '
      )} moves an amount from 4212 to 4211 as well. If that is last year's result too, it is moved twice: ask the accountant.`,
  }));
  const evened = starts.evened.map((d) => ({
    fiscalYearEnd: d.fiscalYearEnd,
    date: d.date,
    moved: moneyToString(d.moved),
    right: moneyToString(d.need),
    entries: entries(d.entries),
  }));
  // Issue 349: as of the period's last day; `since` when nothing is left.
  const onDay = starts.onDay.map((o) => ({
    fiscalYearEnd: o.fiscalYearEnd,
    date: o.date,
    kind: o.kind,
    moved: moneyToString(o.moved),
    right: moneyToString(o.need),
    off: moneyToString(o.amount),
    entries: entries(o.entries),
    ...(o.since
      ? { since: o.since, by: entries(o.by) }
      : {
          stillToMove: moneyToString(o.left),
          ...own(o),
          ...(o.by.length
            ? {
                by: entries(o.by),
                byMoved: moneyToString(
                  o.by.reduce((s, e) => s.add(e.amount), o.left.sub(o.left))
                ),
              }
            : {}),
        }),
  }));
  return {
    ...(onDay.length ? { onToDate: onDay } : {}),
    ...(wrong.length ? { wrong } : {}),
    ...(ask.length ? { askAccountant: ask } : {}),
    ...(also.length ? { alsoMoved: also } : {}),
    ...(evened.length ? { evened } : {}),
  };
}

const FILED_NOTE =
  "If the year's financial statements are filed already, ask your accountant first: the correction may belong in the year the error is found.";

/** What was moved before, the new entry, and the two together. */
function yearStartRest(plan: YearStartPlan, only: boolean) {
  if (!plan.before) return {};
  // The year start is in the books of the year it begins (issue 349).
  const notes = [
    only
      ? FILED_NOTE.replace(
          "the year's financial statements",
          `the financial statements of the year that starts on ${plan.date}`
        )
      : FILED_NOTE,
  ];
  if (plan.overDistributed) notes.unshift(OVER_DISTRIBUTED.en);
  return {
    before: {
      moved: moneyToString(plan.before.amount),
      entries: plan.before.entries,
      together: moneyToString(plan.before.amount.add(plan.amount)),
      // Left as it is: a later year start has set 4211 right for it.
      ...(plan.before.evened.isZero()
        ? {}
        : {
            right: moneyToString(plan.before.right),
            evened: moneyToString(plan.before.evened.abs()),
          }),
    },
    notes,
  };
}

export const createDraftClosingEntriesTool: WriteTool = {
  name: 'create_draft_closing_entries',
  kind: 'write',
  description:
    "Draft the year-end closing entries for the fiscal year ending toDate (journal entries of type \"Closing Entry\", dated toDate), from the regional pack. TT133 (a chart with 911 and 4212): 511, 515 and 711 closed to 911; 632, 635, 642, 811 and 821 closed to 911; then the balance of 911, the year's profit, to 4212 (a loss the other way), three drafts. An income or expense account outside those with a movement in the year (611, 631) is refused (BUSINESS_RULE_VIOLATION, closingCode CLOSING_ACCOUNT_NOT_MAPPED): transfer it first. #110, Circular 99 (organization type tt99, the same 911 and 4212; pack \"TT99\"): the same three drafts, with 521 (revenue deductions) in the first and 641 (selling costs) in the second; a movement on 621, 622, 623 or 627 is refused the same way (transfer it to 154 first). Other charts: every income and expense account closed to retained earnings, one draft. Issue 170, a sole proprietor (organization type sole-proprietor on toDate): the year closes into the owner's capital (Owner's Capital, made on first use with Owner's Draws if missing), never into retained earnings: a retainedEarningsAccount outside the owner's capital (Retained Earnings) is refused (VALIDATION_ERROR, closingCode CLOSING_SOLE_PROPRIETOR_TARGET, details.closesInto); each account classified as the owner's draws (equity capital / distributions) is closed into it at its movement for the year in the same draft, and `draws` gives them and their total (`profit` stays the year's result; the capital moves by profit − draws). Earlier closes into Retained Earnings stay as posted. #90, the US nonprofit chart: rows naming no donor restriction close to 3100 (net assets without donor restrictions); each restriction's rows close to 3200 naming it, in the same draft, so what is left of each restriction doesn't move; `withDonorRestrictions` gives 3200 and the amount per restriction (part of `profit`). A retainedEarningsAccount in net assets with donor restrictions is refused (VALIDATION_ERROR, closingCode CLOSING_RETAINED_EARNINGS_INVALID). Each account's movement for the year (live rows, closing entries already posted for it included) is closed, so after posting, income and expense accounts are at zero for the year and retained earnings has moved by `profit`, which equals get_profit_and_loss for the year. `unclosedBefore` lists income and expense balances (and a sole proprietor's draws) from before the year (an earlier year never closed here); they are not touched. Refused when the year has nothing left to close or closing drafts for it exist (CONFLICT). Posts nothing: request_batch_approval for the drafts, then submit_batch. get_profit_and_loss leaves posted closing entries out unless includeClosingEntries. Do this after everything for the year has posted and the revaluation; then an approver locks the year.",
  input: closingInput,
  async run(ctx, args: InferShape<typeof closingInput.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await fyo.db.exists(JOURNAL_ENTRY, call.reference.name))
    ) {
      // Resumed: the drafts this call made (same date, still drafts), and
      // a VN year start dated the next day (core r100).
      const next = new Date(`${args.toDate}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      const names = [
        ...(args.yearStartOnly
          ? []
          : await closingEntryNames(fyo, {
              date: args.toDate,
              drafts: true,
            })),
        ...(await closingEntryNames(fyo, {
          date: next.toISOString().slice(0, 10),
          drafts: true,
        })),
      ];
      return {
        result: {
          resumed: true,
          toDate: args.toDate,
          drafts: names.map((name) => ({ schemaName: JOURNAL_ENTRY, name })),
        },
        reference: call.reference,
      };
    }

    if (args.notYearStart && !args.yearStartOnly)
      throw fieldError(
        'notYearStart',
        'notYearStart goes with yearStartOnly: true. Nothing was drafted.'
      );
    // Issue 170: a sole proprietor's own accounts on first use, in one
    // transaction with the drafts (a refused close makes none of them).
    const { plan, names } = await withDbTransaction(fyo, async () => {
      if (!args.yearStartOnly && (await isSoleProprietorOn(fyo, args.toDate)))
        await ensureOwnerAccounts(fyo).catch((e) => {
          if (!(e instanceof OwnerAccountError)) throw e;
          throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
            field: 'retainedEarningsAccount',
            reason: `OWNER_${e.code}`,
            ...(e.account ? { account: e.account } : {}),
          });
        });
      const plan = args.yearStartOnly
        ? await planYearStartOnly(fyo, {
            toDate: args.toDate,
            notYearStart: args.notYearStart,
          })
        : await planYearEndClosing(fyo, {
            toDate: args.toDate,
            retainedEarningsAccount: args.retainedEarningsAccount ?? null,
          });
      return { plan, names: await draftClosingEntries(fyo, plan) };
    });
    await call.attach(JOURNAL_ENTRY, names[0]);
    const entries = [];
    for (const [i, name] of names.entries()) {
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
      entries.push({
        purpose: plan.drafts[i].purpose,
        journalEntry: await serializeJournalEntry(fyo, doc),
      });
    }
    return {
      result: {
        fromDate: plan.fromDate,
        toDate: plan.toDate,
        pack: plan.pack,
        currency: companyCurrency(fyo),
        summaryAccount: plan.summaryAccount,
        retainedEarningsAccount: plan.retainedEarningsAccount,
        profit: moneyToString(plan.profit),
        // #90 (US nonprofit pack): the part closed per donor restriction.
        ...(plan.withDonorRestrictions
          ? {
              withDonorRestrictions: {
                account: plan.withDonorRestrictions.account,
                restrictions: plan.withDonorRestrictions.restrictions.map(
                  (r) => ({
                    restriction: r.restriction,
                    amount: moneyToString(r.amount),
                  })
                ),
              },
            }
          : {}),
        entries,
        drafts: names.map((name) => ({ schemaName: JOURNAL_ENTRY, name })),
        alreadyPosted: plan.alreadyPosted,
        unclosedBefore: plan.unclosedBefore.map((u) => ({
          account: u.account,
          balance: moneyToString(u.balance),
        })),
        // Issue 170: a sole proprietor's draws, closed into the capital.
        ...(plan.draws
          ? {
              draws: {
                accounts: plan.draws.accounts.map((d) => ({
                  account: d.account,
                  amount: moneyToString(d.amount),
                })),
                total: moneyToString(plan.draws.total),
              },
            }
          : {}),
        // #100 P2 (core2 r144): a partnership's split into each partner's
        // capital, by days, and their drawings closed to it.
        ...(plan.partners
          ? {
              partners: {
                // agent r208 (#100 P4, Product/UX S3-2): said up front.
                lead: PARTNERS_CLOSE_LEAD,
                ...plan.partners,
                partners: plan.partners.partners.map((p) => ({
                  ...p,
                  amount: moneyToString(p.amount),
                  drawings: moneyToString(p.drawings),
                  capitalChange: moneyToString(p.capitalChange),
                })),
              },
            }
          : {}),
        // core r100: Vietnam only, when 4212 ends the year non-zero.
        ...(plan.yearStart
          ? {
              yearStart: {
                date: plan.yearStart.date,
                amount: moneyToString(
                  plan.yearStart.amount.isNegative()
                    ? plan.yearStart.amount.neg()
                    : plan.yearStart.amount
                ),
                direction: plan.yearStart.direction,
                from: plan.yearStart.from,
                to: plan.yearStart.to,
                ...(plan.yearStart.skipped
                  ? { skipped: plan.yearStart.skipped }
                  : yearStartRest(plan.yearStart, !!args.yearStartOnly)),
              },
            }
          : {}),
      },
      reference: { schemaName: JOURNAL_ENTRY, name: names[0] },
    };
  },
};
