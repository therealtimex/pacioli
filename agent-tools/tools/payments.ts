/**
 * create_draft_payment: a DRAFT payment against one submitted invoice.
 *
 * - SalesInvoice → paymentType Receive: money comes in from the customer.
 * - PurchaseInvoice → paymentType Pay: money goes out to the supplier.
 * - Issue 317: a posted credit or debit note that still owes a refund, the
 *   other way round: a credit note pays the customer back, a debit note
 *   receives the money back.
 *
 * The draft posts nothing and does not change the invoice's outstanding
 * amount. Like every other posting it is posted by submit_document after an
 * approver approved it (Spike 02 replaced Spike 01's record_payment, which
 * created and submitted in one step).
 *
 * Issue #5: an invoice in a foreign currency is settled by a DRAFT journal
 * entry instead (a Payment records no foreign amount; core refuses it,
 * FOREIGN_INVOICE_PAYMENT). `amount` is then in the invoice's currency and
 * `exchangeRate` (the payment's rate, required; for an invoice in VND on books
 * in another currency `vndRate`, issue 276) converts it. The entry has
 * the cash or bank line (at amount × rate; a bank account in the invoice's
 * currency takes the foreign amount itself, at its book rate when money goes
 * out) and a line on the invoice's receivable or payable account against the
 * invoice, which the core posts at the invoice's book value; the difference
 * is the exchange gain or loss, on a generated line. The result names the
 * draft in `journalEntry` (`payment` is null); it posts through approval and
 * submit_document like any journal entry.
 *
 * #111 P4 (task p111, a preview): paying a Vietnamese foreign contractor
 * (`foreignContractor` on the party, with its FCT defaults) drafts ONE
 * journal entry holding the payment and the tax withheld (Dr 331 / Cr cash,
 * Cr 3331, Cr 3334; a price excluding the taxes is grossed up and the tax
 * this company bears debited to the party's account): ../fct/fctVoucher.ts.
 * The answer's `fct` says what was drafted, or why the tax wasn't (the
 * payment is then drafted as before). `amount` keeps its meaning: what is
 * settled on the invoice.
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import { Money } from 'pesa';
import { documentHash } from '../approvals';
import { withCashCost } from '../notByBank';
import { withWriteOffOnto } from '../writeOffOnto';
import { requireRoundOffAccount, withCountsAsPaid } from '../countsAsPaid';
import { withForeignPaidBefore } from '../foreignPaidBefore';
import { withHeldTaxNotes } from '../heldTaxNotes';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { paysInFull } from 'models/baseModels/Payment/paidInFull';
import {
  AgentToolError,
  FX_CODES,
  FieldIssue,
  validationError,
} from '../errors';
import {
  JOURNAL_ENTRY,
  PAYMENT,
  PURCHASE_INVOICE,
  SALES_INVOICE,
  serializeJournalEntry,
  ledgerEntriesFor,
  loadDoc,
  loadRaw,
  noteStatus,
} from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import {
  noteAmountIssue,
  noteForeign,
  noteNotPosted,
  noteNothingLeft,
  noteOwes,
  withheldTaxWords,
} from '../noteRefusals';
import { refundChecks, refundWarnings } from '../refunds';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { disabledAccountMessage } from '../imports/accounts';
import { moneyTooPrecise } from '../paymentPrecision';
import {
  foreignInvoicePosition,
  isForeignCurrencyDoc,
  rateString,
} from 'models/baseModels/Invoice/foreignInvoice';
import { leftBesideOldPayments, paidByOld } from 'models/baseModels/Invoice/oldForeignPayments';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import {
  remarkAmount,
  remarkNumber,
  remarkPair,
} from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import {
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero as roundUnits,
} from '../decimal';
import type { Units } from '../decimal';
import { AGENT_TOOL_CALL, CallHandle } from '../store';
import { documentRate, dongOnForeignBooks } from '../vndRate';
import { DraftLine, companyDecimals, createDraftJournalEntry } from './imports';
import {
  FctExchange,
  FctPlan,
  fctAnswer,
  fctLines,
  fctLinesAtRate,
  fctPlanFor,
  fctRemark,
} from '../fct/fctVoucher';
import { undoesNote } from '../undoesRejected';

/** Issue 245: `writeoff`, as the tool's input describes it. */
export const WRITE_OFF_HELP =
  'Issue 245: the part of `amount` settled without money, such as a bank or card fee taken off, or a small balance let go. It is part of `amount`, not added to it: `amount` stays what is settled on the invoice (the invoice\'s outstanding goes down by `amount`), and the money moved is `amount` − `writeoff` (the answer\'s `amountPaid`). E.g. a 1,000.00 invoice paid 971.00 after a 29.00 fee: amount "1000.00", writeoff "29.00". No more decimals than the company currency has (whole đồng for VND; cents for USD): refused otherwise (WRITE_OFF_TOO_PRECISE), never rounded. Must be less than `amount`: to write off the whole of what is owed with no money moving, draft a journal entry against the invoice instead (JOURNAL_RECIPES.md, "Writing off what is owed without a payment"); refused otherwise (WRITE_OFF_WHOLE). Posts to the company\'s writeOffAccount (update_accounting_settings): debited on money received, credited on money paid to a supplier; refused when there is none (WRITE_OFF_ACCOUNT_MISSING). Company-currency payments only: refused with exchangeRate or vndRate, and when the payment is drafted as a foreign contractor\'s FCT voucher (WRITE_OFF_NOT_HERE). Signed with the approval. For a US nonprofit, the donor letter for that gift is held until the owner says on the Donors page what the write-off was (a fee or a forgiven amount).';

const input = s.object({
  ...writeFields,
  invoiceType: s.enum(
    [SALES_INVOICE, PURCHASE_INVOICE] as const,
    'SalesInvoice: money received from a customer, or for a credit note paid back to them. PurchaseInvoice: money paid to a supplier, or for a debit note got back from them.'
  ),
  invoice: s.string({
    max: 200,
    description:
      'Submitted invoice name, e.g. "SINV-1001" or "PINV-1001"; or a posted credit or debit note that still owes a refund (status RefundDue). `amount` is then the refund, above zero, though the note\'s outstandingAmount is below zero in the lists.',
  }),
  amount: s.money({
    positive: true,
    description:
      'Amount, decimal string, > 0 and <= the invoice outstanding amount (use the exact outstandingAmount string to pay in full). Less than the outstanding is a partial payment (requires enablePartialPayment). For an invoice in the company currency, no more decimals than that currency has (whole đồng for VND; cents for USD): refused otherwise (AMOUNT_TOO_PRECISE), never rounded; except that an invoice which already owes a finer amount (from an older file) is paid in full by exactly its outstandingAmount (an exact writeoff may go with it; a finer one is still refused). The refusal names that full settlement (params outstanding) and, only when partial payments are enabled, exact parts of it below the outstanding (params nearestBelow, nearestAbove).',
  }),
  date: s.date('Payment date, YYYY-MM-DD. Required.'),
  cashAccount: s.string({
    max: 200,
    description: 'Cash or Bank account the money moves through (see get_company_context.accounts).',
  }),
  paymentMethod: s.string({
    max: 200,
    description: 'Payment method name, e.g. "Cash", "Bank", "Transfer" (see get_company_context.paymentMethods). Bank-type methods need referenceId and clearanceDate.',
  }),
  referenceId: s.optional(s.string({ max: 200, description: 'Bank/transfer reference.' })),
  exchangeRate: s.optional(
    s.money({
      bookRate: true,
      positive: true,
      description:
        "Only for an invoice in a foreign currency, and then required: the payment's rate, the company-currency amount of one unit of the invoice's currency (from the bank advice). amount is then in the invoice's currency. For an invoice in VND on books kept in another currency, vndRate instead. Pacioli never picks a rate.",
    })
  ),
  clearanceDate: s.optional(s.date('Date the bank cleared the payment.')),
  // Issue 245 (task dw1): the part of `amount` settled without money.
  writeoff: s.optional(
    s.money({
      positive: true,
      description: WRITE_OFF_HELP,
    })
  ),
  vndRate: s.optional(
    s.money({
      positive: true,
      description:
        "#111 piece D: only on books kept in another currency, for a payment from a VND account or (issue 276) of an invoice in VND, and then required (exchangeRate alone is refused for an invoice in VND): đồng per one unit of the books' currency, as the bank advice prints it (\"25400\"). Kept on the entry as given and signed with it. Pacioli never picks a rate.",
    })
  ),
});

type Input = InferShape<typeof input.shape>;

/**
 * Which of a payment's accounts is the cash or bank one. Read from the
 * accounts, not from paymentType: before issue 271 paymentType followed the
 * party's role, so an older receipt from a supplier can be typed Pay while
 * the money came in (core: the posting side decides). When neither or both
 * are Cash/Bank, paymentType decides as before.
 */
async function cashAndPartyAccounts(fyo: Fyo, payment: Doc) {
  const account = payment.account as string;
  const paymentAccount = payment.paymentAccount as string;
  const isCash = async (name: string) =>
    !!name &&
    ['Cash', 'Bank'].includes(
      ((await fyo.getValue('Account', name, 'accountType')) as string) ?? ''
    );
  const [a, p] = [await isCash(account), await isCash(paymentAccount)];
  const cashIsAccount = a !== p ? a : payment.paymentType === 'Pay';
  return cashIsAccount
    ? { cashAccount: account, partyAccount: paymentAccount }
    : { cashAccount: paymentAccount, partyAccount: account };
}

export async function serializePaymentDoc(fyo: Fyo, payment: Doc) {
  const forRow = ((payment.for as Doc[]) ?? [])[0];
  return {
    schemaName: PAYMENT,
    name: payment.name as string,
    status: payment.cancelled ? 'Cancelled' : payment.submitted ? 'Submitted' : 'Draft',
    submitted: Boolean(payment.submitted),
    paymentType: payment.paymentType as string,
    party: payment.party as string,
    date: dateToISO(payment.date),
    amount: moneyToString(payment.amount),
    // Issue 245: only with a write-off: it, and the money moved.
    ...writeOffView(payment),
    paymentMethod: payment.paymentMethod as string,
    ...(await cashAndPartyAccounts(fyo, payment)),
    referenceId: (payment.referenceId as string) || null,
    clearanceDate: dateToISO(payment.clearanceDate),
    invoiceType: (forRow?.referenceType as string) ?? null,
    invoice: (forRow?.referenceName as string) ?? null,
    contentHash: documentHash(payment),
  };
}

/** The invoice a payment settles; null for a payment on account (e.g. drafted from a bank line). */
async function invoiceOf(fyo: Fyo, payment: Doc): Promise<Doc | null> {
  const forRow = ((payment.for as Doc[]) ?? [])[0];
  if (!forRow?.referenceName) {
    return null;
  }
  return loadDoc(fyo, forRow.referenceType as string, forRow.referenceName as string, 'invoice');
}

/** Result of submit_document for a Payment. */
export async function paymentSubmitResult(fyo: Fyo, payment: Doc, outstandingBefore: Money | null) {
  const invoice = await invoiceOf(fyo, payment);
  const posted = {
    ...(await serializePaymentDoc(fyo, payment)),
    ledgerEntries: await ledgerEntriesFor(fyo, PAYMENT, payment.name as string),
  };
  if (!invoice) {
    return { payment: posted, invoice: null };
  }
  const outstandingAfter = invoice.outstandingAmount as Money;
  // Issue 317: a note's outstanding is below zero, so a refund raises it.
  const amount = invoice.returnAgainst
    ? (payment.amount as Money).neg()
    : (payment.amount as Money);
  return {
    payment: posted,
    invoice: {
      schemaName: invoice.schemaName,
      name: invoice.name as string,
      grandTotal: moneyToString(invoice.grandTotal),
      // Without the value read before: a submit lowered the outstanding by
      // the amount, a cancel raised it.
      outstandingBefore: moneyToString(
        outstandingBefore ?? (payment.cancelled ? outstandingAfter.sub(amount) : outstandingAfter.add(amount))
      ),
      outstandingAfter: moneyToString(outstandingAfter),
      status: await noteStatus(fyo, invoice.schemaName, invoice),
    },
  };
}

export async function draftResult(fyo: Fyo, payment: Doc) {
  const invoice = await invoiceOf(fyo, payment);
  if (!invoice) {
    return {
      payment: await serializePaymentDoc(fyo, payment),
      invoice: null,
      postedToLedger: false,
    };
  }
  return {
    payment: await serializePaymentDoc(fyo, payment),
    invoice: {
      schemaName: invoice.schemaName,
      name: invoice.name as string,
      grandTotal: moneyToString(invoice.grandTotal),
      outstandingAmount: moneyToString(invoice.outstandingAmount),
      status: await noteStatus(fyo, invoice.schemaName, invoice),
    },
    // Issue 293: what paying this bill in cash may cost; never a refusal.
    ...(await withCashCost(fyo, {
      schemaName: PAYMENT,
      name: payment.name as string,
    })),
    // Issue 420: what the nearest whole amount leaves to rounding.
    ...(await withCountsAsPaid(fyo, {
      schemaName: PAYMENT,
      name: payment.name as string,
    })),
    // Issue 420: tax that comes back, or that Pacioli can't tell.
    ...(await withHeldTaxNotes(fyo, {
      schemaName: PAYMENT,
      name: payment.name as string,
    })),
    // Issue 245: the account isn't one for costs or income; never a refusal.
    ...(await withWriteOffOnto(fyo, {
      schemaName: PAYMENT,
      name: payment.name as string,
    })),
    // Issue 389: it writes off what a person wanted kept.
    ...(payment.submitted ? {} : await undoesNote(fyo, payment)),
    postedToLedger: false,
  };
}

/** Issue 245: the answer's `writeoff` and `amountPaid`, only with a write-off. */
function writeOffView(payment: Doc) {
  const writeoff = payment.writeoff as Money | undefined;
  if (!writeoff || writeoff.isZero()) return {};
  return {
    writeoff: moneyToString(writeoff),
    amountPaid: moneyToString((payment.amount as Money).sub(writeoff)),
  };
}

function writeOffNotHere(message: string): FieldIssue {
  return { field: 'writeoff', code: 'WRITE_OFF_NOT_HERE', message };
}

/**
 * Issue 245: why `writeoff` can't be drafted, or null. Checked before
 * anything is drafted: a foreign-currency or VND-account payment (drafted
 * as a journal entry), a write-off that is the whole amount, and the
 * company's write-off account (set, a leaf, not disabled).
 */
async function writeOffRefusal(
  fyo: Fyo,
  args: Input,
  invoice: Record<string, unknown>
): Promise<FieldIssue | null> {
  if (isForeignCurrencyDoc(fyo, invoice.currency) || args.exchangeRate)
    return writeOffNotHere(
      `${args.invoice} is settled by a journal entry (its currency is not the company's), which takes no write-off. Pay the amount moved, and write off the rest with a journal entry against the invoice. Nothing was saved.`
    );
  if (args.vndRate)
    return writeOffNotHere(
      'a payment from a VND account on books kept in another currency is drafted as a journal entry, which takes no write-off. Pay the amount moved, and write off the rest with a journal entry against the invoice. Nothing was saved.'
    );
  // Issue 245 round 3: a write-off or amount finer than the currency is
  // refused as such, not by its size; the write-off's after the foreign
  // contractor's voucher is known (a voucher takes none, whatever it is).
  if (
    moneyTooPrecise(fyo, 'writeoff', args.writeoff!) ||
    moneyTooPrecise(
      fyo,
      'amount',
      args.amount,
      invoice.outstandingAmount as Money | null
    )
  )
    return null;
  const writeoff = fyo.pesa(args.writeoff!);
  const amount = fyo.pesa(args.amount);
  if (writeoff.gte(amount))
    return {
      field: 'writeoff',
      code: 'WRITE_OFF_WHOLE',
      message: `a write-off of ${moneyToString(writeoff)} is ${
        writeoff.eq(amount) ? 'the whole' : 'more than the'
      } payment of ${moneyToString(
        amount
      )}, so no money would move. The write-off is part of amount, not added to it. To write off what is owed without a payment, draft a journal entry against the invoice (JOURNAL_RECIPES.md, "Writing off what is owed without a payment"). Nothing was saved.`,
      params: {
        writeoff: moneyToString(writeoff),
        amount: moneyToString(amount),
      },
    };
  const name = fyo.singles.AccountingSettings?.writeOffAccount as
    | string
    | null
    | undefined;
  const row = name ? await loadRaw(fyo, 'Account', name) : null;
  const problem = !name
    ? 'there is no write-off account'
    : !row
    ? `the write-off account "${name}" does not exist`
    : row.isGroup
    ? `the write-off account "${name}" is a group`
    : row.disabled
    ? `the write-off account "${name}" is disabled`
    : null;
  if (!problem) return null;
  return {
    field: 'writeoff',
    code: 'WRITE_OFF_ACCOUNT_MISSING',
    message: `${problem} to post the ${moneyToString(
      writeoff
    )} to. Set one with update_accounting_settings { writeOffAccount } (a leaf expense or income account). Nothing was saved.`,
    params: { writeOffAccount: name ?? null },
  };
}

export const createDraftPayment: WriteTool = {
  name: 'create_draft_payment',
  kind: 'write',
  description:
    'Create a DRAFT payment against one submitted invoice: invoiceType SalesInvoice receives money from the customer, PurchaseInvoice pays the supplier. Issue 317: `invoice` can be a credit or debit note that still owes a refund: a credit note (SalesInvoice) pays the customer back, a debit note (PurchaseInvoice) receives the money back from the supplier; refused when nothing is left (NOTE_NOTHING_LEFT), for more than is left (NOTE_AMOUNT_TOO_HIGH), and for a part while partial payments are off (NOTE_PART_NOT_ALLOWED). If the refund is already posted and names no note, don\'t draft it again: tie it with create_draft_settlement { refund }. `warnings` name every other refund that could be this one (MAYBE_REFUNDED_ALREADY, OTHER_REFUND_ON_ACCOUNT, OTHER_REFUND_NOT_POSTED): tell the owner and ask before request_approval, never decide it yourself. Posts nothing and leaves the outstanding amount unchanged until it is approved and posted with submit_document. Partial amounts need enablePartialPayment. Issue 245: `writeoff` settles part of `amount` without money (a fee taken off, a small balance let go): the invoice is settled by `amount`, the money moved is `amount` − `writeoff` (`amountPaid` in the answer), and the rest posts to the writeOffAccount. Vietnam (#111 P4, preview): paying a supplier marked as a foreign contractor (set_party_foreign_contractor) drafts ONE journal entry holding the payment and the foreign contractor tax withheld (Dr payable `amount` / Cr cash, Cr 3331 VAT, Cr 3334 CIT; a price that excludes the taxes is grossed up, base / (1 − VAT% − CIT%), and the tax this company bears is debited to the party\'s account), so neither posts without the other; `payment` is null, `journalEntry` the voucher, and `fct` the figures with `summary` lines. When the tax can\'t be drafted without guessing (a default missing, books not in VND, paid from a foreign-currency account, a date before the rates, no 3331/3334 account), the payment is drafted alone and `fct.drafted` is false with `reason` and `message`. A foreign invoice\'s tax is in VND at exchangeRate. Issue 389: if a person rejected cancelling the invoice, only a person can approve a payment of it with a `writeoff`: `undoes` in the answer says so ([{ schemaName, name, rejected, at, by, reason, words }]: the document, and the request that was rejected); tell the Human first. Issue 245: `writeOffOnto`, when the write-off posts onto a cash, bank, customer\'s or supplier\'s account: as request_approval describes it. Issue 420: an invoice of an old file that is open by a fraction of a cent (177.87275) is paid in full by the nearest whole amount (177.87); `countsAsPaid`, as request_approval describes it.',
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;

    if (call.reference?.schemaName === PAYMENT && (await loadRaw(fyo, PAYMENT, call.reference.name))) {
      const doc = await loadDoc(fyo, PAYMENT, call.reference.name, 'idempotencyKey');
      const fct = await resumedFct(fyo, args);
      return {
        result: {
          ...(await draftResult(fyo, doc)),
          ...(fct ? { fct } : {}),
          ...(await resumedRefund(fyo, args, call.reference)),
        },
        reference: call.reference,
      };
    }

    if (call.reference?.schemaName === JOURNAL_ENTRY && (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))) {
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, call.reference.name, 'idempotencyKey');
      const fct = await resumedFct(fyo, args, doc);
      return {
        result: {
          ...(await foreignDraftResult(fyo, doc, args)),
          ...(fct ? { fct } : {}),
          ...(await resumedRefund(fyo, args, call.reference)),
        },
        reference: call.reference,
      };
    }

    const issues: FieldIssue[] = [];
    const stored = await loadRaw(fyo, args.invoiceType, args.invoice);
    if (!stored) {
      throw validationError([{ field: 'invoice', message: `${args.invoiceType} "${args.invoice}" does not exist` }]);
    }
    // Issue 317: a credit or debit note. What it owes is stored below zero;
    // from here on it reads above it, as an invoice's does.
    const isNote = Boolean(stored.returnAgainst);
    const invoice = isNote
      ? { ...stored, outstandingAmount: fyo.pesa(formatUnits(noteOwes(moneyToString(stored.outstandingAmount)))) }
      : stored;
    if (isNote) {
      const refusal = await noteRefusal(fyo, args, stored);
      if (refusal) throw validationError([refusal]);
    }

    // Issue 245: a write-off is checked before anything else is drafted.
    if (args.writeoff) {
      const refusal = await writeOffRefusal(fyo, args, invoice);
      if (refusal) throw validationError([refusal]);
    }

    if (isForeignCurrencyDoc(fyo, invoice.currency)) {
      return foreignSettlement(fyo, args, invoice, call);
    }
    if (args.exchangeRate) {
      throw validationError([{ field: 'exchangeRate', message: `${args.invoice} is in the company currency; a payment of it takes no exchangeRate` }]);
    }

    if (!invoice.submitted || invoice.cancelled) {
      issues.push({
        field: 'invoice',
        message: `${args.invoiceType} "${args.invoice}" is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only submitted invoices can be paid`,
      });
    }

    const outstanding = invoice.outstandingAmount as Money;
    const amount = fyo.pesa(args.amount);
    // Issue 420: the nearest whole amount pays an old file's 177.8725 in full.
    const settles = paysInFull(fyo, amount, outstanding) ? outstanding : amount;
    if (!settles.eq(amount)) requireRoundOffAccount(fyo);
    // Issue 245 round 3: finer than the company currency, it would be
    // signed rounded and posted exactly; its size isn't compared then.
    const amountTooPrecise = moneyTooPrecise(
      fyo,
      'amount',
      args.amount,
      outstanding,
      args.invoice
    );
    if (amountTooPrecise) issues.push(amountTooPrecise);
    if (invoice.submitted && !invoice.cancelled) {
      if (!outstanding || outstanding.isZero()) {
        issues.push({ field: 'invoice', message: `${args.invoiceType} "${args.invoice}" has nothing outstanding` });
      } else if (amountTooPrecise) {
        // Named above.
      } else if (isNote) {
        const issue = await noteAmountIssue(
          fyo,
          {
            schemaName: args.invoiceType,
            name: args.invoice,
            party: String(invoice.party),
            owed: parseUnits(moneyToString(outstanding))!,
          },
          parseUnits(moneyToString(settles))!
        );
        if (issue) issues.push(issue);
      } else if (settles.gt(outstanding)) {
        issues.push({
          field: 'amount',
          message: `${args.amount} exceeds the outstanding amount ${moneyToString(outstanding)} of ${args.invoice}`,
        });
      } else if (settles.lt(outstanding) && !fyo.singles.AccountingSettings?.enablePartialPayment) {
        issues.push({
          field: 'amount',
          message: `${args.amount} is less than the outstanding ${moneyToString(outstanding)} (a partial payment) but partial payments are disabled; enable them with update_accounting_settings { enablePartialPayment: true } or pay the full outstanding`,
        });
      }
    }

    const method = await loadRaw(fyo, 'PaymentMethod', args.paymentMethod);
    if (!method) {
      issues.push({ field: 'paymentMethod', message: `PaymentMethod "${args.paymentMethod}" does not exist; see get_company_context.paymentMethods` });
    } else if (method.type === 'Bank') {
      if (!args.referenceId) issues.push({ field: 'referenceId', message: `is required for payment method ${args.paymentMethod} (type Bank)` });
      if (!args.clearanceDate) issues.push({ field: 'clearanceDate', message: `is required for payment method ${args.paymentMethod} (type Bank)` });
    }

    const account = await loadRaw(fyo, 'Account', args.cashAccount);
    if (!account) {
      issues.push({ field: 'cashAccount', message: `Account "${args.cashAccount}" does not exist` });
    } else if (account.isGroup || !['Cash', 'Bank'].includes(account.accountType as string)) {
      issues.push({ field: 'cashAccount', message: `Account "${args.cashAccount}" must be a non-group Cash or Bank account` });
    } else if (account.disabled) {
      issues.push({ field: 'cashAccount', message: disabledAccountMessage(args.cashAccount) });
    }

    const company = companyCurrency(fyo);
    const vndAccount = company !== 'VND' && account?.currency === 'VND';
    if (args.vndRate && account && !vndAccount)
      issues.push(vndRateNotHere(company, args.cashAccount, account.currency));
    if (issues.length) {
      throw validationError(issues);
    }
    // #111 piece D: books in another currency, paid from a VND account at
    // the rate on the bank advice.
    if (vndAccount && args.vndRate)
      return vndAccountSettlement(fyo, args, invoice, account, call);
    // A foreign-currency account takes only journal entries (core refuses the
    // payment at submit): refused here, at draft time, with core's code.
    if (account?.currency && account.currency !== company) {
      throw new AgentToolError(
        FX_CODES.FOREIGN_ACCOUNT_NEEDS_JOURNAL,
        `cashAccount: "${args.cashAccount}" is a ${String(
          account.currency
        )} account. A payment records no ${String(
          account.currency
        )} amount, so only a journal entry can post to it: use create_draft_journal_entry with foreignDebit/foreignCredit and the rate on the bank advice (JOURNAL_RECIPES.md §8).${
          vndAccount
            ? ` Or give vndRate, the đồng per ${company} on the bank advice: the payment is then drafted as that entry.`
            : ''
        }`,
        {
          field: 'cashAccount',
          fxCode: 'FOREIGN_ACCOUNT_NEEDS_JOURNAL',
          currency: account.currency,
        }
      );
    }

    // Receive: account = receivable (from), paymentAccount = cash (to).
    // Pay:     account = cash (from),       paymentAccount = payable (to).
    // Issue 317: a note's refund goes the other way on both sides.
    const pay = paysOut(args, invoice);

    // #111 P4: a foreign contractor's payment and tax, in one voucher.
    const fct = pay && !isNote
      ? await fctPlanFor(fyo, {
          party: invoice.party as string,
          date: args.date,
          pays: { bill: args.invoice, amount: parseUnits(args.amount)! },
          settled: parseUnits(args.amount)!,
          cashAccount: args.cashAccount,
          cashCurrency: (account?.currency as string) || null,
        })
      : null;
    // Issue 245: the voucher is a journal entry, which takes no write-off.
    if (fct?.drafted && args.writeoff)
      throw validationError([
        writeOffNotHere(
          `${String(
            invoice.party
          )} is a foreign contractor, so this payment is drafted as one journal entry with the tax withheld, which takes no write-off. Pay the amount moved, and write off the rest with a journal entry against the invoice. Nothing was saved.`
        ),
      ]);
    // Issue 245 round 3: a write-off finer than the company currency
    // (writeOffRefusal left it for here, after the voucher above).
    const writeOffTooPrecise = args.writeoff
      ? moneyTooPrecise(fyo, 'writeoff', args.writeoff)
      : null;
    if (writeOffTooPrecise) throw validationError([writeOffTooPrecise]);
    if (fct?.drafted) {
      const name = await createDraftJournalEntry(fyo, {
        date: args.date,
        entryType: account!.accountType === 'Cash' ? 'Cash Entry' : 'Bank Entry',
        referenceNumber: args.referenceId ?? null,
        referenceDate: args.clearanceDate ?? null,
        // Task en1: with its English copy.
        ...remarkPair(fyo, (language) =>
          fctRemark(fct, args.invoice, null, null, language)
        ),
        lines: [
          {
            account: invoice.account as string,
            amount: parseUnits(args.amount)!,
            party: invoice.party as string,
            against: { schemaName: args.invoiceType, name: args.invoice },
          },
          ...fctLines(fct, args.cashAccount),
        ],
      });
      await call.attach(JOURNAL_ENTRY, name);
      const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
      return {
        result: { ...(await foreignDraftResult(fyo, doc, args)), fct: fctAnswer(fct) },
        reference: { schemaName: JOURNAL_ENTRY, name },
      };
    }
    const fromAccount = pay ? args.cashAccount : (invoice.account as string);
    const toAccount = pay ? (invoice.account as string) : args.cashAccount;

    const payment = fyo.doc.getNewDoc(PAYMENT, {}, false);
    await payment.set('party', invoice.party as string);
    await payment.set('paymentType', pay ? 'Pay' : 'Receive');
    await payment.set('date', dateFromISO(args.date));
    await payment.set('paymentMethod', args.paymentMethod);
    await payment.set('account', fromAccount);
    await payment.set('paymentAccount', toAccount);
    await payment.set('for', [
      { referenceType: args.invoiceType, referenceName: args.invoice, amount: settles },
    ]);
    await payment.set('amount', amount);
    // Issue 245: part of the amount, after it (an amount set later would
    // not change it, but the model reads them together).
    const writeoff = args.writeoff ? fyo.pesa(args.writeoff) : fyo.pesa(0);
    if (args.writeoff) await payment.set('writeoff', writeoff);
    if (args.referenceId) await payment.set('referenceId', args.referenceId);
    if (args.clearanceDate) await payment.set('clearanceDate', dateFromISO(args.clearanceDate));

    const check = (doc: Doc) => {
      const problems: string[] = [];
      const forRows = (doc.for as Doc[]) ?? [];
      if (doc.paymentType !== (pay ? 'Pay' : 'Receive')) problems.push(`paymentType is ${String(doc.paymentType)}`);
      if (!(doc.amount as Money).eq(amount)) problems.push(`amount is ${moneyToString(doc.amount)}`);
      if (forRows.length !== 1 || !(forRows[0].amount as Money).eq(settles)) problems.push('allocation to the invoice differs from amount');
      if (!((doc.writeoff as Money | undefined) ?? fyo.pesa(0)).eq(writeoff))
        problems.push(`writeoff is ${moneyToString(doc.writeoff)}`);
      if (doc.account !== fromAccount) problems.push(`account is ${String(doc.account)}`);
      if (doc.paymentAccount !== toAccount) problems.push(`paymentAccount is ${String(doc.paymentAccount)}`);
      if (dateToISO(doc.date) !== args.date) problems.push(`date is ${String(dateToISO(doc.date))}`);
      return problems;
    };

    const before = check(payment);
    if (before.length) {
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The core changed the requested payment before saving: ${before.join('; ')}. Nothing was saved.`,
        { problems: before }
      );
    }

    await payment.sync();
    const name = payment.name as string;
    await call.attach(PAYMENT, name);

    const saved = await loadDoc(fyo, PAYMENT, name, 'idempotencyKey');
    const after = check(saved);
    if (after.length) {
      await withDbTransaction(fyo, async () => {
        await recordNumberSeriesDiscard(saved, {
          by: args.agentId,
          reason: 'the core changed the draft after saving',
          source: 'core_changed',
          referenceType: AGENT_TOOL_CALL,
          referenceName: call.key,
        });
        await saved.delete();
      });
      await call.detach();
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The saved payment did not match the request (${after.join('; ')}); the draft was deleted.`,
        { problems: after }
      );
    }

    return {
      result: {
        ...(await draftResult(fyo, saved)),
        ...(fct ? { fct } : {}),
        ...(isNote ? await refundAnswer(fyo, args, invoice, { schemaName: PAYMENT, name }) : {}),
      },
      reference: { schemaName: PAYMENT, name },
    };
  },
};

/**
 * Whether the money goes out: to a supplier for its invoice, and (issue 317)
 * back to a customer for a credit note.
 */
const paysOut = (args: Input, invoice: Record<string, unknown>) =>
  (args.invoiceType === PURCHASE_INVOICE) !== Boolean(invoice.returnAgainst);

/** Issue 317: why a note can't be refunded at all, before the rest is read. */
async function noteRefusal(
  fyo: Fyo,
  args: Input,
  note: Record<string, unknown>
): Promise<FieldIssue | null> {
  const { invoiceType, invoice: name } = args;
  if (isForeignCurrencyDoc(fyo, note.currency)) return noteForeign('invoice', name);
  if (!note.submitted || note.cancelled)
    return noteNotPosted('invoice', invoiceType, name, Boolean(note.cancelled));
  if (!noteOwes(moneyToString(note.outstandingAmount)))
    return noteNothingLeft(fyo, 'invoice', invoiceType, name, String(note.returnAgainst));
  if (!args.writeoff) return null;
  if (invoiceType === SALES_INVOICE)
    return writeOffNotHere(
      `${name} is a credit note: writing off part of what you owe ${String(note.party)} isn't possible here. Refund the amount paid, and ask your accountant about the rest. Nothing was saved.`
    );
  const tax = await withheldTaxWords(fyo, invoiceType, String(note.party));
  return tax ? writeOffNotHere(`${tax} Draft the amount you got back. Nothing was saved.`) : null;
}

/** Issue 317: what a refund's answer adds: its warnings, and the tax left. */
async function refundAnswer(
  fyo: Fyo,
  args: Input,
  note: Record<string, unknown>,
  draft: { schemaName: string; name: string }
) {
  const warnings = refundWarnings(await refundChecks(fyo, draft), companyCurrency(fyo));
  const left = noteOwesAfter(note, args.amount);
  const tax = left ? await withheldTaxWords(fyo, args.invoiceType, String(note.party)) : null;
  if (tax) warnings.push({ code: 'REST_MAY_BE_WITHHELD_TAX', message: tax });
  return warnings.length ? { warnings } : {};
}

const noteOwesAfter = (note: Record<string, unknown>, amount: string) =>
  parseUnits(moneyToString(note.outstandingAmount))! > parseUnits(amount)!;

/** The same for a call sent again; nothing once the draft is posted. */
async function resumedRefund(
  fyo: Fyo,
  args: Input,
  draft: { schemaName: string; name: string }
) {
  const note = await loadRaw(fyo, args.invoiceType, args.invoice);
  if (!note?.returnAgainst) return {};
  if (await fyo.getValue(draft.schemaName, draft.name, 'submitted')) return {};
  const owed = formatUnits(noteOwes(moneyToString(note.outstandingAmount)));
  return refundAnswer(fyo, args, { ...note, outstandingAmount: fyo.pesa(owed) }, draft);
}

/**
 * #111 P4: the `fct` block of a resumed call, from the invoice and the
 * party's defaults as they are now (null for a party that isn't a foreign
 * contractor).
 */
async function resumedFct(fyo: Fyo, args: Input, voucher?: Doc) {
  if (args.invoiceType !== PURCHASE_INVOICE) return null;
  const invoice = await loadRaw(fyo, args.invoiceType, args.invoice);
  const account = await loadRaw(fyo, 'Account', args.cashAccount);
  if (!invoice || !account || invoice.returnAgainst) return null;
  const foreign = isForeignCurrencyDoc(fyo, invoice.currency);
  const inVnd =
    foreign && vndOnForeignBooks(fyo, String(invoice.currency), account.currency);
  const dong = foreign && vndOnForeignBooks(fyo, String(invoice.currency), 'VND');
  // #111 piece D: a company-currency invoice paid from a VND account.
  const fromVndAccount =
    !foreign &&
    !!args.vndRate &&
    companyCurrency(fyo) !== 'VND' &&
    account.currency === 'VND';
  const plan = await fctPlanFor(fyo, {
    party: invoice.party as string,
    date: args.date,
    pays: { bill: args.invoice, amount: parseUnits(args.amount)!, voucher: voucher?.name },
    settled: fromVndAccount
      ? vndRateOf(fyo, args.vndRate!).dong(parseUnits(args.amount)!)
      : dong && args.vndRate && !inVnd
      ? vndRateOf(fyo, args.vndRate).at(parseUnits(args.amount)!)
      : foreign && args.exchangeRate && !inVnd
      ? settledAtRate(fyo, args.amount, args.exchangeRate)
      : parseUnits(args.amount)!,
    cashAccount: args.cashAccount,
    cashCurrency: (account.currency as string) || null,
    inVnd: inVnd || fromVndAccount,
  });
  const given = (dong || fromVndAccount) && args.vndRate ? args.vndRate : null;
  return withVndRate(
    fctBlock(
      plan,
      foreign && !given ? args.exchangeRate : null,
      plan?.drafted && voucher && foreign && !inVnd
        ? fctExchangeOf(fyo, voucher, invoice)
        : null
    ),
    given
  );
}

/**
 * #111 P4 (Product/UX R3 S4): the exchange difference the core put on a
 * foreign voucher (its isExchangeDifference line), with the invoice's rate
 * and the payment's; null when there is none.
 */
function fctExchangeOf(
  fyo: Fyo,
  voucher: Doc,
  invoice: Record<string, unknown>
): FctExchange | null {
  const line = ((voucher.accounts as Doc[]) ?? []).find(
    // Issue 453: its own, not what it takes back of period-end rates.
    (l) => l.isExchangeDifference && !l.fxAdjustment
  );
  if (!line) return null;
  const debit = (line.debit as Money | undefined) ?? fyo.pesa(0);
  const credit = (line.credit as Money | undefined) ?? fyo.pesa(0);
  const gain = credit.gt(debit);
  const amount = parseUnits(moneyToString(gain ? credit.sub(debit) : debit.sub(credit)))!;
  const partyLine = ((voucher.accounts as Doc[]) ?? []).find(
    (l) => l.exchangeRate && l.referenceName === invoice.name
  );
  const paidAt = partyLine?.exchangeRate;
  const book = (partyLine?.debit as Money | undefined) ?? fyo.pesa(0);
  return {
    from: rateString(invoice.exchangeRate),
    to: rateString(paidAt),
    amount,
    account: line.account as string,
    gain,
    book: parseUnits(moneyToString(book))!,
  };
}

/* ---- #111 piece D (task vn11): a payment from a VND account on books
   kept in another currency, at the rate on the bank advice ---- */

/** vndRate as given, and what follows from it. */
function vndRateOf(fyo: Fyo, given: string) {
  const units = parseUnits(given)!;
  const one = parseUnits('1')!;
  const decimals = companyDecimals(fyo);
  return {
    /** The VND lines' rate (books currency per đồng), at full precision. */
    line: String(1 / Number(given)),
    /** Đồng in the books' currency. */
    at: (vnd: Units) => roundUnits((vnd * one) / units, decimals),
    /** The books' currency in whole đồng. */
    dong: (books: Units) => roundUnits((books * units) / one, 0),
  };
}

/** vndRate where it has no place: said by name. */
function vndRateNotHere(
  company: string,
  cashAccount: string,
  currency: unknown
): FieldIssue {
  return {
    field: 'vndRate',
    message:
      company === 'VND'
        ? `is only for books kept in another currency; this company keeps its books in VND`
        : `is only for a payment from a VND account; "${cashAccount}" is ${
            currency ? `a ${String(currency)}` : `a ${company}`
          } account`,
  };
}

/**
 * Both rates given for an invoice in VND: they must be the same rate, to
 * exchangeRate's 6 decimals.
 */
function vndRatesDisagree(
  vndRate: string,
  exchangeRate: string,
  company: string
): FieldIssue | null {
  const fromVnd = 1 / Number(vndRate);
  if (Math.abs(fromVnd - Number(exchangeRate)) <= 0.0000005) return null;
  const back = Math.round(1 / Number(exchangeRate));
  return {
    field: 'vndRate',
    message: `${vndRate} đồng per ${company} and exchangeRate ${exchangeRate} (${company} per đồng, about ${back} đồng per ${company}) are not the same rate. Give one: vndRate, as the bank advice prints it`,
  };
}

/** The `fct` block with the rate as given, when it was. */
function withVndRate<T>(block: T, vndRate: string | null | undefined) {
  return block && vndRate && (block as { drafted?: boolean }).drafted
    ? { ...block, vndRate }
    : block;
}

/**
 * A company-currency invoice paid from a VND account on books kept in
 * another currency: one journal entry, the cash line in VND at 1 / vndRate
 * (amount × vndRate, whole đồng), the payable as entered. A foreign
 * contractor's tax is worked out on those đồng and drafted with it.
 */
async function vndAccountSettlement(
  fyo: Fyo,
  args: Input,
  invoice: Record<string, unknown>,
  account: Record<string, unknown>,
  call: CallHandle
) {
  const company = companyCurrency(fyo);
  const pay = paysOut(args, invoice);
  const isNote = Boolean(invoice.returnAgainst);
  const vnd = vndRateOf(fyo, args.vndRate!);
  const books = parseUnits(args.amount)!;
  const dong = vnd.dong(books);
  const fct = pay && !isNote
    ? await fctPlanFor(fyo, {
        party: invoice.party as string,
        date: args.date,
        pays: { bill: args.invoice, amount: parseUnits(args.amount)! },
        settled: dong,
        cashAccount: args.cashAccount,
        cashCurrency: 'VND',
        inVnd: true,
      })
    : null;
  const partyLine: DraftLine = {
    account: invoice.account as string,
    amount: pay ? books : -books,
    party: invoice.party as string,
    against: { schemaName: args.invoiceType, name: args.invoice },
  };
  const cashLine: DraftLine = {
    account: args.cashAccount,
    amount: pay ? -books : books,
    foreign: dong,
    foreignSide: pay ? 'credit' : 'debit',
    exchangeRate: vnd.line,
  };
  const given = { currency: company, amount: args.amount, rate: args.vndRate! };
  const name = await createDraftJournalEntry(fyo, {
    date: args.date,
    entryType: account.accountType === 'Cash' ? 'Cash Entry' : 'Bank Entry',
    referenceNumber: args.referenceId ?? null,
    referenceDate: args.clearanceDate ?? null,
    ...remarkPair(fyo, (language) =>
      fct?.drafted
        ? fctRemark(fct, args.invoice, given, null, language)
        : language === 'en'
        ? `${pay ? 'Payment of' : 'Receipt for'} ${args.invoice}: ${company} ${args.amount} from a VND account, ${formatUnits(dong, 0)} đồng at ${args.vndRate!} VND per ${company} (${args.paymentMethod})`
        : REMARK_WORDS.foreignSettle[language](
            pay,
            args.invoice,
            remarkAmount(language, args.amount, company, true),
            remarkNumber(language, args.vndRate!),
            args.paymentMethod
          )
    ),
    vndRate: args.vndRate!,
    lines: fct?.drafted
      ? [
          partyLine,
          ...fctLinesAtRate(fct, args.cashAccount, vnd.line, vnd.at, books),
        ]
      : pay
      ? [partyLine, cashLine]
      : [cashLine, partyLine],
  });
  await call.attach(JOURNAL_ENTRY, name);
  const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
  const block = withVndRate(fctBlock(fct, null, null), args.vndRate);
  return {
    result: {
      ...(await foreignDraftResult(fyo, doc, args)),
      vndRate: args.vndRate,
      ...(block ? { fct: block } : {}),
      ...(isNote ? await refundAnswer(fyo, args, invoice, { schemaName: JOURNAL_ENTRY, name }) : {}),
    },
    reference: { schemaName: JOURNAL_ENTRY, name },
  };
}

/**
 * #111 piece D: books kept in another currency, an invoice in VND and a VND
 * cash account: the contractor's tax is worked out on the đồng paid.
 */
function vndOnForeignBooks(fyo: Fyo, invoiceCurrency: string, cashCurrency: unknown) {
  return (
    companyCurrency(fyo) !== 'VND' &&
    invoiceCurrency === 'VND' &&
    cashCurrency === 'VND'
  );
}

/** A foreign amount at the payment's rate, in the company's decimals. */
function settledAtRate(fyo: Fyo, amount: string, rate: string) {
  return roundUnits(
    (parseUnits(amount)! * parseUnits(rate)!) / parseUnits('1')!,
    companyDecimals(fyo)
  );
}

function fctBlock(
  plan: FctPlan | null,
  rate?: string | null,
  exchange?: FctExchange | null
) {
  if (!plan) return null;
  return plan.drafted ? fctAnswer(plan, rate, exchange) : plan;
}

/* ------------------------------------------------------------------ */
/* Issue #5: settling a foreign-currency invoice                       */
/* ------------------------------------------------------------------ */

async function foreignDraftResult(fyo: Fyo, doc: Doc, args: Input) {
  const [invoice] = (await fyo.db.getAllRaw(args.invoiceType, {
    fields: ['name', 'currency', 'exchangeRate', 'grandTotal', 'baseGrandTotal', 'outstandingAmount'],
    filters: { name: args.invoice },
  })) as Record<string, unknown>[];
  const position = await foreignInvoicePosition(fyo, args.invoiceType, args.invoice);
  return {
    payment: null,
    journalEntry: await serializeJournalEntry(fyo, doc),
    drafts: [{ schemaName: JOURNAL_ENTRY, name: doc.name as string }],
    invoice: {
      schemaName: args.invoiceType,
      name: args.invoice,
      currency: String(invoice?.currency ?? ''),
      exchangeRate: invoice?.exchangeRate
        ? rateString(invoice.exchangeRate)
        : '',
      grandTotal: moneyToString(fyo.pesa(String(invoice?.grandTotal ?? 0))),
      baseGrandTotal: moneyToString(fyo.pesa(String(invoice?.baseGrandTotal ?? 0))),
      outstandingAmount: moneyToString(fyo.pesa(String(invoice?.outstandingAmount ?? 0))),
      foreignOutstanding: position ? moneyToString(position.foreign) : null,
    },
    // Issue 432: more than about what is left; never a refusal.
    ...(await withForeignPaidBefore(fyo, { schemaName: JOURNAL_ENTRY, name: doc.name as string })),
    ...(await withHeldTaxNotes(fyo, { schemaName: JOURNAL_ENTRY, name: doc.name as string })),
    postedToLedger: false,
  };
}

async function foreignSettlement(
  fyo: Fyo,
  args: Input,
  invoice: Record<string, unknown>,
  call: CallHandle
) {
  const issues: FieldIssue[] = [];
  const currency = String(invoice.currency);
  const company = companyCurrency(fyo);
  const pay = args.invoiceType === PURCHASE_INVOICE;

  if (!invoice.submitted || invoice.cancelled) {
    issues.push({
      field: 'invoice',
      message: `${args.invoiceType} "${args.invoice}" is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only submitted invoices can be paid`,
    });
  }
  if (!args.vndRate && dongOnForeignBooks(fyo, currency)) {
    // Issue 276: paid at the bank's rate, as the invoice was made. Beside
    // vndRate, exchangeRate may still say the same rate (vndRatesDisagree).
    const { issue } = documentRate(fyo, currency, args, `${args.invoice} is in VND, and so is amount`);
    if (issue) issues.push(issue);
  } else if (!args.exchangeRate && !args.vndRate) {
    issues.push({
      field: 'exchangeRate',
      message: `${args.invoice} is in ${currency}: give exchangeRate, the payment's rate (${company} per ${currency}); amount is in ${currency}. Pacioli never picks a rate`,
    });
  }

  const amount = fyo.pesa(args.amount);
  const minor = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  if (!roundHalfAwayFromZero(amount, minor).eq(amount)) {
    issues.push({ field: 'amount', message: `has more than ${currency}'s ${minor} decimals` });
  }
  const position = await foreignInvoicePosition(fyo, args.invoiceType, args.invoice);
  if (position && invoice.submitted && !invoice.cancelled) {
    // Issue 432: beside a payment from Frappe Books. Paid in full, nothing is
    // owed; paid in part, what is left is an estimate, so it is no limit.
    const old = await leftBesideOldPayments(fyo, args.invoiceType, args.invoice, position);
    const owed = position.old?.before.foreign ?? position.foreign;
    // Issue 436: what is open is probably the amount in the books.
    const atOne =
      Number(invoice.exchangeRate) === 1
        ? `. ${args.invoice} was posted at an exchange rate of 1, which is right only if ${currency} and ${company} always have the same value. Otherwise its amount in ${currency} is wrong: don't pay the full outstanding, don't enable partial payments for it, and show the accountant before it is paid or cancelled`
        : '';
    if (owed.isPositive() && old?.foreign.isZero()) {
      issues.push({ field: 'invoice', message: `${paidByOld(fyo, args.invoice, old)}; nothing is left to pay` });
    } else if (!owed.isPositive()) {
      issues.push({ field: 'invoice', message: `${args.invoiceType} "${args.invoice}" has nothing outstanding` });
    } else if (amount.gt(owed)) {
      issues.push({ field: 'amount', message: `${currency} ${args.amount} exceeds the outstanding ${currency} ${moneyToString(owed)} of ${args.invoice}${atOne}` });
    } else if (amount.lt(old?.foreign ?? owed) && !fyo.singles.AccountingSettings?.enablePartialPayment) {
      issues.push({
        field: 'amount',
        message: `${currency} ${args.amount} is less than the outstanding ${currency} ${moneyToString(old?.foreign ?? owed)} (a partial payment) but partial payments are disabled${atOne || '; enable them with update_accounting_settings { enablePartialPayment: true } or pay the full outstanding'}`,
      });
    }
  }

  const method = await loadRaw(fyo, 'PaymentMethod', args.paymentMethod);
  if (!method) {
    issues.push({ field: 'paymentMethod', message: `PaymentMethod "${args.paymentMethod}" does not exist; see get_company_context.paymentMethods` });
  } else if (method.type === 'Bank') {
    if (!args.referenceId) issues.push({ field: 'referenceId', message: `is required for payment method ${args.paymentMethod} (type Bank)` });
    if (!args.clearanceDate) issues.push({ field: 'clearanceDate', message: `is required for payment method ${args.paymentMethod} (type Bank)` });
  }

  const account = await loadRaw(fyo, 'Account', args.cashAccount);
  if (!account) {
    issues.push({ field: 'cashAccount', message: `Account "${args.cashAccount}" does not exist` });
  } else if (account.isGroup || !['Cash', 'Bank'].includes(account.accountType as string)) {
    issues.push({ field: 'cashAccount', message: `Account "${args.cashAccount}" must be a non-group Cash or Bank account` });
  } else if (account.disabled) {
    issues.push({ field: 'cashAccount', message: disabledAccountMessage(args.cashAccount) });
  } else if (account.currency && account.currency !== company && account.currency !== currency) {
    issues.push({
      field: 'cashAccount',
      message: `"${args.cashAccount}" is a ${String(account.currency)} account; ${args.invoice} is in ${currency}. Pay it from a ${company} account or a ${currency} one`,
    });
  }
  // #111 piece D: an invoice in VND paid from a VND account on books kept
  // in another currency; the rate may be given as vndRate.
  const inVnd = !!account && vndOnForeignBooks(fyo, currency, account.currency);
  // Issue 276: or from an account in the books' currency.
  const dong = vndOnForeignBooks(fyo, currency, 'VND');
  if (args.vndRate && !dong)
    issues.push(
      company === 'VND'
        ? vndRateNotHere(company, args.cashAccount, account?.currency)
        : {
            field: 'vndRate',
            message: `is only for an invoice in VND, or one in ${company} paid from a VND account; ${args.invoice} is in ${currency}: give exchangeRate`,
          }
    );
  if (dong && args.vndRate && args.exchangeRate) {
    const disagree = vndRatesDisagree(args.vndRate, args.exchangeRate, company);
    if (disagree) issues.push(disagree);
  }
  if (issues.length) {
    throw validationError(issues);
  }
  const vnd = dong && args.vndRate ? vndRateOf(fyo, args.vndRate) : null;
  /** The foreign lines' rate: 1 / vndRate for VND, else exchangeRate. */
  const lineRate = vnd ? vnd.line : String(args.exchangeRate);

  const foreign = parseUnits(args.amount)!;
  const atRate = vnd
    ? vnd.at(foreign)
    : settledAtRate(fyo, args.amount, args.exchangeRate!);
  const cashIsForeign = account!.currency === currency;
  // #111 P4: a foreign contractor's tax in VND at the payment's rate.
  const fct = pay
    ? await fctPlanFor(fyo, {
        party: invoice.party as string,
        date: args.date,
        pays: { bill: args.invoice, amount: parseUnits(args.amount)! },
        settled: inVnd ? foreign : atRate,
        cashAccount: args.cashAccount,
        cashCurrency: (account!.currency as string) || null,
        inVnd,
      })
    : null;
  // Receive: Dr cash, Cr receivable against the invoice. Pay: the reverse.
  const cashLine: DraftLine = cashIsForeign
    ? {
        account: args.cashAccount,
        amount: pay ? -atRate : atRate,
        foreign,
        foreignSide: pay ? 'credit' : 'debit',
        exchangeRate: lineRate,
      }
    : { account: args.cashAccount, amount: pay ? -atRate : atRate };
  const partyLine: DraftLine = {
    account: invoice.account as string,
    amount: pay ? atRate : -atRate,
    foreign,
    foreignSide: pay ? 'debit' : 'credit',
    exchangeRate: lineRate,
    party: invoice.party as string,
    against: { schemaName: args.invoiceType, name: args.invoice },
  };
  // Task lr1: the remark in the company's language; en1: and its English
  // copy.
  const settledWords = vnd
    ? `${currency} ${args.amount} at ${args.vndRate!} VND per ${company} (${args.paymentMethod})`
    : `${currency} ${args.amount} at ${String(args.exchangeRate)} (${args.paymentMethod})`;
  const name = await createDraftJournalEntry(fyo, {
    date: args.date,
    entryType: account!.accountType === 'Cash' ? 'Cash Entry' : 'Bank Entry',
    referenceNumber: args.referenceId ?? null,
    referenceDate: args.clearanceDate ?? null,
    ...remarkPair(fyo, (language) =>
      fct?.drafted
        ? fctRemark(
            fct,
            args.invoice,
            // In đồng already: only the rate as given, when given.
            inVnd
              ? vnd
                ? // The đồng are the amount: say what they are in the books.
                  {
                    currency: company,
                    amount: formatUnits(atRate, companyDecimals(fyo)),
                    rate: args.vndRate!,
                  }
                : null
              : {
                  currency,
                  amount: args.amount,
                  rate: String(args.vndRate ?? args.exchangeRate),
                },
            null,
            language
          )
        : language === 'en'
        ? `${pay ? 'Payment of' : 'Receipt for'} ${args.invoice}: ${settledWords}`
        : REMARK_WORDS.foreignSettle[language](
            pay,
            args.invoice,
            remarkAmount(language, args.amount, currency, true),
            remarkNumber(language, String(args.vndRate ?? args.exchangeRate)),
            args.paymentMethod
          )
    ),
    ...(vnd ? { vndRate: args.vndRate! } : {}),
    lines: fct?.drafted
      ? [
          partyLine,
          ...(inVnd
            ? fctLinesAtRate(
                fct,
                args.cashAccount,
                lineRate,
                vnd!.at,
                atRate
              )
            : fctLines(fct, args.cashAccount)),
        ]
      : pay
      ? [partyLine, cashLine]
      : [cashLine, partyLine],
  });
  await call.attach(JOURNAL_ENTRY, name);
  let doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
  // In đồng, the core's exchange line is in the books' currency: the
  // voucher shows it; the remark's sentence is for VND books.
  const exchange =
    fct?.drafted && !inVnd ? fctExchangeOf(fyo, doc, invoice) : null;
  if (fct?.drafted && exchange) {
    // Product/UX PRODUCTUX-2 S3-1: the remark explains the core's exchange
    // line, known once the draft is saved.
    // Task en1: the remark first, then its English copy (a userRemark
    // change clears the copy).
    const remark = remarkPair(fyo, (language) =>
      fctRemark(
        fct,
        args.invoice,
        {
          currency,
          amount: args.amount,
          rate: String(args.vndRate ?? args.exchangeRate),
        },
        exchange,
        language
      )
    );
    await doc.setAndSync({
      userRemark: remark.userRemark,
      ...(remark.remarkEn ? { remarkEn: remark.remarkEn } : {}),
    });
    doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
  }
  const block = withVndRate(
    fctBlock(fct, vnd ? null : args.exchangeRate, exchange),
    vnd ? args.vndRate : null
  );
  return {
    result: {
      ...(await foreignDraftResult(fyo, doc, args)),
      ...(vnd ? { vndRate: args.vndRate } : {}),
      ...(block ? { fct: block } : {}),
    },
    reference: { schemaName: JOURNAL_ENTRY, name },
  };
}
