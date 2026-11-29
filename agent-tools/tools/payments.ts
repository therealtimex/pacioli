/**
 * create_draft_payment: a DRAFT payment against one submitted invoice.
 *
 * - SalesInvoice → paymentType Receive: money comes in from the customer.
 * - PurchaseInvoice → paymentType Pay: money goes out to the supplier.
 *
 * The draft posts nothing and does not change the invoice's outstanding
 * amount. Like every other posting it is posted by submit_document after an
 * approver approved it (Spike 02 replaced Spike 01's record_payment, which
 * created and submitted in one step).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { Money } from 'pesa';
import { documentHash } from '../approvals';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  AgentToolError,
  FX_CODES,
  FieldIssue,
  validationError,
} from '../errors';
import {
  PAYMENT,
  PURCHASE_INVOICE,
  SALES_INVOICE,
  docStatus,
  ledgerEntriesFor,
  loadDoc,
  loadRaw,
} from '../helpers';
import { dateFromISO, dateToISO, moneyToString } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { disabledAccountMessage } from '../imports/accounts';

const input = s.object({
  ...writeFields,
  invoiceType: s.enum(
    [SALES_INVOICE, PURCHASE_INVOICE] as const,
    'SalesInvoice: money received from a customer. PurchaseInvoice: money paid to a supplier.'
  ),
  invoice: s.string({ max: 200, description: 'Submitted invoice name, e.g. "SINV-1001" or "PINV-1001".' }),
  amount: s.money({
    positive: true,
    description:
      'Amount, decimal string, > 0 and <= the invoice outstanding amount (use the exact outstandingAmount string to pay in full). Less than the outstanding is a partial payment (requires enablePartialPayment).',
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
  clearanceDate: s.optional(s.date('Date the bank cleared the payment.')),
});

type Input = InferShape<typeof input.shape>;

/**
 * Which of a payment's accounts is the cash or bank one. Read from the
 * accounts, not from paymentType: upstream resets paymentType from the
 * party's role, so a receipt from a supplier is typed Pay while the money
 * still comes in (core: the posting side decides). When neither or both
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
  const amount = payment.amount as Money;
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
      status: docStatus(invoice),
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
      status: docStatus(invoice),
    },
    postedToLedger: false,
  };
}

export const createDraftPayment: WriteTool = {
  name: 'create_draft_payment',
  kind: 'write',
  description:
    'Create a DRAFT payment against one submitted invoice: invoiceType SalesInvoice receives money from the customer, PurchaseInvoice pays the supplier. Posts nothing and leaves the outstanding amount unchanged until it is approved and posted with submit_document. Partial amounts need enablePartialPayment.',
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;

    if (call.reference?.schemaName === PAYMENT && (await loadRaw(fyo, PAYMENT, call.reference.name))) {
      const doc = await loadDoc(fyo, PAYMENT, call.reference.name, 'idempotencyKey');
      return { result: await draftResult(fyo, doc), reference: call.reference };
    }

    const issues: FieldIssue[] = [];
    const invoice = await loadRaw(fyo, args.invoiceType, args.invoice);
    if (!invoice) {
      throw validationError([{ field: 'invoice', message: `${args.invoiceType} "${args.invoice}" does not exist` }]);
    }

    if (!invoice.submitted || invoice.cancelled) {
      issues.push({
        field: 'invoice',
        message: `${args.invoiceType} "${args.invoice}" is ${invoice.cancelled ? 'cancelled' : 'a draft'}; only submitted invoices can be paid`,
      });
    }

    if (invoice.isReturn || invoice.returnAgainst) {
      issues.push({ field: 'invoice', message: 'return invoices are not supported by create_draft_payment' });
    }

    const outstanding = invoice.outstandingAmount as Money;
    const amount = fyo.pesa(args.amount);
    if (invoice.submitted && !invoice.cancelled) {
      if (!outstanding || outstanding.isZero()) {
        issues.push({ field: 'invoice', message: `${args.invoiceType} "${args.invoice}" has nothing outstanding` });
      } else if (amount.gt(outstanding)) {
        issues.push({
          field: 'amount',
          message: `${args.amount} exceeds the outstanding amount ${moneyToString(outstanding)} of ${args.invoice}`,
        });
      } else if (amount.lt(outstanding) && !fyo.singles.AccountingSettings?.enablePartialPayment) {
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

    if (issues.length) {
      throw validationError(issues);
    }
    // A foreign-currency account takes only journal entries (core refuses the
    // payment at submit): refused here, at draft time, with core's code.
    const company = companyCurrency(fyo);
    if (account?.currency && account.currency !== company) {
      throw new AgentToolError(
        FX_CODES.FOREIGN_ACCOUNT_NEEDS_JOURNAL,
        `cashAccount: "${args.cashAccount}" is a ${String(
          account.currency
        )} account. A payment records no ${String(
          account.currency
        )} amount, so only a journal entry can post to it: use create_draft_journal_entry with foreignDebit/foreignCredit and the rate on the bank advice (JOURNAL_RECIPES.md §8).`,
        {
          field: 'cashAccount',
          fxCode: 'FOREIGN_ACCOUNT_NEEDS_JOURNAL',
          currency: account.currency,
        }
      );
    }

    // Receive: account = receivable (from), paymentAccount = cash (to).
    // Pay:     account = cash (from),       paymentAccount = payable (to).
    const pay = args.invoiceType === PURCHASE_INVOICE;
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
      { referenceType: args.invoiceType, referenceName: args.invoice, amount },
    ]);
    await payment.set('amount', amount);
    if (args.referenceId) await payment.set('referenceId', args.referenceId);
    if (args.clearanceDate) await payment.set('clearanceDate', dateFromISO(args.clearanceDate));

    const check = (doc: Doc) => {
      const problems: string[] = [];
      const forRows = (doc.for as Doc[]) ?? [];
      if (doc.paymentType !== (pay ? 'Pay' : 'Receive')) problems.push(`paymentType is ${String(doc.paymentType)}`);
      if (!(doc.amount as Money).eq(amount)) problems.push(`amount is ${moneyToString(doc.amount)}`);
      if (forRows.length !== 1 || !(forRows[0].amount as Money).eq(amount)) problems.push('allocation to the invoice differs from amount');
      if (doc.writeoff && !(doc.writeoff as Money).isZero()) problems.push(`writeoff is ${moneyToString(doc.writeoff)}`);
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
      await saved.delete();
      await call.detach();
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `The saved payment did not match the request (${after.join('; ')}); the draft was deleted.`,
        { problems: after }
      );
    }

    return { result: await draftResult(fyo, saved), reference: { schemaName: PAYMENT, name } };
  },
};
